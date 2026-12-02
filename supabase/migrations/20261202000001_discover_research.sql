-- /discover customer-validation experiment ("collection_discovery").
-- Run this in the Supabase SQL editor AFTER the two earlier migrations.
--
-- Everything lives in NEW tables with a research_ prefix. It does not read,
-- change or delete anything in public.orders, so existing order records,
-- classroom test prices and the founder login are untouched.
--
-- Separation (as required):
--   * anonymous research data  -> research_sessions, research_events,
--                                 research_price_exposures, research_responses
--   * contact + quote requests -> research_quote_requests (emails live ONLY here)
--   * operational errors       -> research_errors
--   * founder notes            -> research_experiment_log
--   * frozen copy of each published version -> research_experiment_versions
--
-- Access: public visitors get NO direct access. The website's server writes
-- validated data with the service-role key. Only the one founder account
-- (public.is_founder(), from the first migration) can read, and it can change
-- only the internal-test flags, quote follow-up status and the experiment log.

-- ---------------------------------------------------------------------------
-- Published versions: an immutable snapshot of what visitors were shown.
-- ---------------------------------------------------------------------------
create table public.research_experiment_versions (
  experiment_id text not null check (experiment_id ~ '^[a-z0-9_]{1,60}$'),
  version text not null check (version ~ '^V[0-9]{1,3}$'),
  config_hash text not null,
  config_snapshot jsonb not null,
  first_published_at timestamptz not null default now(),
  primary key (experiment_id, version)
);

create or replace function public.research_versions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Published experiment versions cannot be changed or deleted. Create a new version (V2, V3, ...) instead.';
end;
$$;

create trigger research_versions_no_update
before update or delete on public.research_experiment_versions
for each row execute function public.research_versions_immutable();

-- ---------------------------------------------------------------------------
-- Sessions: one row per browser session (anonymous random ids, no fingerprinting).
-- visitor_id is a random id kept in the browser ONLY when the visitor agreed
-- to step-by-step measurement ("measured"). Otherwise it is null.
-- ---------------------------------------------------------------------------
create table public.research_sessions (
  session_id uuid primary key,
  visitor_id uuid,
  experiment_id text not null,
  version text not null,
  measured boolean not null default false,
  constraint research_sessions_visitor_only_if_measured check (measured or visitor_id is null),
  original_source text not null check (original_source ~ '^[a-z0-9_]{1,30}$'),
  session_source text not null check (session_source ~ '^[a-z0-9_]{1,30}$'),
  utm_source text check (utm_source ~ '^[a-z0-9_.\-]{1,64}$'),
  utm_medium text check (utm_medium ~ '^[a-z0-9_.\-]{1,64}$'),
  utm_campaign text check (utm_campaign ~ '^[a-z0-9_.\-]{1,64}$'),
  utm_content text check (utm_content ~ '^[a-z0-9_.\-]{1,64}$'),
  referrer_host text check (referrer_host ~ '^[a-z0-9.\-]{1,120}$'),
  device_class text not null default 'unknown' check (device_class in ('phone', 'tablet', 'desktop', 'unknown')),
  card_order text[] not null check (cardinality(card_order) = 6),
  app_version text check (char_length(app_version) <= 40),
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  is_internal_test boolean not null default false,
  internal_marked_at timestamptz,
  foreign key (experiment_id, version) references public.research_experiment_versions (experiment_id, version)
);

create index research_sessions_started_idx on public.research_sessions (started_at);
create index research_sessions_visitor_idx on public.research_sessions (visitor_id);

-- Keeps first-recorded facts (version, source, card order, start time) fixed
-- when the server records later activity for the same session.
create or replace function public.research_sessions_preserve()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.experiment_id := old.experiment_id;
  new.version := old.version;
  new.original_source := old.original_source;
  new.session_source := old.session_source;
  new.utm_source := old.utm_source;
  new.utm_medium := old.utm_medium;
  new.utm_campaign := old.utm_campaign;
  new.utm_content := old.utm_content;
  new.referrer_host := old.referrer_host;
  new.card_order := old.card_order;
  new.started_at := old.started_at;
  new.device_class := old.device_class;
  new.visitor_id := coalesce(old.visitor_id, new.visitor_id);
  new.measured := old.measured or new.measured;
  new.last_activity_at := greatest(old.last_activity_at, new.last_activity_at);
  if new.is_internal_test is distinct from old.is_internal_test then
    new.internal_marked_at := now();
  end if;
  return new;
end;
$$;

create trigger research_sessions_preserve
before update on public.research_sessions
for each row execute function public.research_sessions_preserve();

-- ---------------------------------------------------------------------------
-- Events: best-effort, deduplicated by event_id. Structured properties only:
-- the server rejects free text, emails and long values in event properties.
-- ---------------------------------------------------------------------------
create table public.research_events (
  event_id uuid primary key,
  session_id uuid not null references public.research_sessions (session_id) on delete cascade,
  visitor_id uuid,
  experiment_id text not null,
  version text not null,
  event_name text not null check (event_name in (
    'experiment_view', 'step_viewed', 'product_cards_viewed', 'initial_preference_saved',
    'product_changed_before_price', 'buying_purpose_saved', 'price_viewed', 'price_continue',
    'product_changed_after_price', 'finish_for_now', 'customization_started', 'option_changed',
    'options_confirmed', 'ready_designed_selected', 'preview_viewed', 'preview_error', 'review_opened',
    'preferences_saved', 'quote_request_clicked', 'quote_request_saved', 'feedback_saved',
    'submission_error'
  )),
  step text check (step ~ '^[a-z_]{1,40}$'),
  route text check (char_length(route) <= 60),
  product text check (product ~ '^[a-z_]{1,20}$'),
  size text check (size ~ '^[a-z_]{1,20}$'),
  price_exposure_id uuid,
  properties jsonb not null default '{}'::jsonb check (pg_column_size(properties) <= 4000),
  session_source text,
  client_sent_at timestamptz,
  server_ts timestamptz not null default now(),
  app_version text check (char_length(app_version) <= 40)
);

create index research_events_session_idx on public.research_events (session_id);
create index research_events_ts_idx on public.research_events (server_ts);

-- ---------------------------------------------------------------------------
-- Price exposures: exactly which estimate was shown. Prices are written by
-- the server from the versioned configuration, never taken from the browser.
-- ---------------------------------------------------------------------------
create table public.research_price_exposures (
  exposure_id uuid primary key,
  session_id uuid not null references public.research_sessions (session_id) on delete cascade,
  visitor_id uuid,
  experiment_id text not null,
  version text not null,
  product text not null check (product ~ '^[a-z_]{1,20}$'),
  size text not null check (size ~ '^[a-z_]{1,20}$'),
  size_label text not null,
  min_price numeric(10, 3),
  max_price numeric(10, 3),
  currency text not null check (currency = 'JOD'),
  price_text text not null,
  disclosure_version text not null,
  disclosure_text text not null,
  production_estimate_shown text,
  context text not null check (context in ('first_price_view', 'after_switch', 'repeat_view')),
  sequence integer not null check (sequence between 1 and 200),
  client_shown_at timestamptz,
  recorded_at timestamptz not null default now()
);

create index research_price_exposures_session_idx on public.research_price_exposures (session_id);

-- ---------------------------------------------------------------------------
-- Responses: one row per session. Free text lives here (protected), never in
-- events. Initial first/second choices are frozen once recorded.
-- ---------------------------------------------------------------------------
create table public.research_responses (
  session_id uuid primary key references public.research_sessions (session_id) on delete cascade,
  visitor_id uuid,
  experiment_id text not null,
  version text not null,
  measured boolean not null default false,
  initial_first_choice text check (initial_first_choice ~ '^[a-z_]{1,20}$'),
  initial_second_choice text check (initial_second_choice ~ '^[a-z_]{1,20}$'),
  constraint research_responses_second_differs check (initial_second_choice is null or initial_second_choice <> initial_first_choice),
  initial_recorded_at timestamptz,
  other_text text check (char_length(other_text) <= 200),
  buying_purpose text check (buying_purpose in ('myself', 'gift', 'exploring')),
  current_product text check (current_product ~ '^[a-z_]{1,20}$'),
  final_size text check (final_size ~ '^[a-z_]{1,20}$'),
  products_priced text[] not null default '{}',
  price_action text check (price_action in ('continue', 'switch', 'finish')),
  stop_reasons text[] not null default '{}',
  stop_other_text text check (char_length(stop_other_text) <= 300),
  none_feedback_text text check (char_length(none_feedback_text) <= 500),
  ready_designed boolean,
  options jsonb,
  options_confirmed boolean not null default false,
  tag_text text check (char_length(tag_text) <= 48),
  concept_answers jsonb,
  concept_features_text text check (char_length(concept_features_text) <= 500),
  preview_shown boolean not null default false,
  preview_help text[] not null default '{}',
  preview_unclear_text text check (char_length(preview_unclear_text) <= 500),
  wait_time text check (char_length(wait_time) <= 20),
  priorities text[] not null default '{}' check (cardinality(priorities) <= 2),
  priorities_other_text text check (char_length(priorities_other_text) <= 200),
  gender text check (gender in ('male', 'female', 'self_describe', 'prefer_not')),
  gender_self_text text check (char_length(gender_self_text) <= 60),
  age_group text check (age_group in ('18_24', '25_34', '35_44', '45_54', '55_plus', 'prefer_not')),
  outcome text not null default 'in_progress' check (outcome in (
    'in_progress', 'finished_none', 'finished_early', 'preferences_saved', 'quote_requested'
  )),
  saved_explicitly boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.research_outcome_rank(p text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p
    when 'quote_requested' then 4
    when 'preferences_saved' then 3
    when 'finished_early' then 2
    when 'finished_none' then 2
    else 1
  end;
$$;

create or replace function public.research_responses_preserve()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Initial preferences are recorded once and never overwritten.
  if old.initial_first_choice is not null then
    new.initial_first_choice := old.initial_first_choice;
    new.initial_second_choice := old.initial_second_choice;
    new.initial_recorded_at := old.initial_recorded_at;
  end if;
  new.experiment_id := old.experiment_id;
  new.version := old.version;
  new.created_at := old.created_at;
  new.visitor_id := coalesce(old.visitor_id, new.visitor_id);
  new.measured := old.measured or new.measured;
  new.saved_explicitly := old.saved_explicitly or new.saved_explicitly;
  new.preview_shown := old.preview_shown or new.preview_shown;
  -- A saved quote request is never downgraded by a later save.
  if public.research_outcome_rank(new.outcome) < public.research_outcome_rank(old.outcome) then
    new.outcome := old.outcome;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger research_responses_preserve
before update on public.research_responses
for each row execute function public.research_responses_preserve();

-- ---------------------------------------------------------------------------
-- Quote requests (contact details). Separate from anonymous research data and
-- from public.orders. Email is stored only with explicit permission.
-- ---------------------------------------------------------------------------
create table public.research_quote_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^KLQ-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  idempotency_key uuid not null unique,
  request_hash text not null,
  session_id uuid references public.research_sessions (session_id) on delete set null,
  visitor_id uuid,
  measured boolean not null default false,
  experiment_id text not null,
  version text not null,
  product text not null check (product ~ '^[a-z_]{1,20}$'),
  size text check (size ~ '^[a-z_]{1,20}$'),
  price_exposure_id uuid,
  price_min numeric(10, 3),
  price_max numeric(10, 3),
  currency text not null check (currency = 'JOD'),
  price_text text not null,
  selection jsonb not null,
  email text not null check (char_length(email) between 3 and 254),
  contact_permission boolean not null check (contact_permission),
  permission_text text not null,
  privacy_notice_version text not null,
  follow_up_status text not null default 'new' check (follow_up_status in ('new', 'contacted', 'quoted', 'closed')),
  is_internal_test boolean not null default false,
  created_at timestamptz not null default now()
);

create index research_quote_requests_created_idx on public.research_quote_requests (created_at);

-- ---------------------------------------------------------------------------
-- Operational errors (no personal data: codes and short technical messages).
-- ---------------------------------------------------------------------------
create table public.research_errors (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  session_id uuid,
  experiment_id text,
  version text,
  origin text not null check (origin in ('browser', 'server')),
  code text not null check (code ~ '^[a-z0-9_]{1,60}$'),
  step text check (step ~ '^[a-z_]{1,40}$'),
  detail text check (char_length(detail) <= 300)
);

create index research_errors_occurred_idx on public.research_errors (occurred_at);

-- ---------------------------------------------------------------------------
-- Founder experiment log (entered by hand; nothing is filled in automatically).
-- ---------------------------------------------------------------------------
create table public.research_experiment_log (
  id uuid primary key default gen_random_uuid(),
  experiment_id text not null default 'collection_discovery',
  version text not null check (version ~ '^V[0-9]{1,3}$'),
  hypothesis text check (char_length(hypothesis) <= 2000),
  planned_audience text check (char_length(planned_audience) <= 2000),
  metric text check (char_length(metric) <= 1000),
  denominator text check (char_length(denominator) <= 1000),
  success_criterion text check (char_length(success_criterion) <= 1000),
  criterion_recorded_at timestamptz,
  start_date date,
  end_date date,
  results_notes text check (char_length(results_notes) <= 4000),
  learning text check (char_length(learning) <= 4000),
  decision text check (char_length(decision) <= 2000),
  next_changes text check (char_length(next_changes) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.research_log_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.success_criterion is not null and btrim(new.success_criterion) <> '' then
      new.criterion_recorded_at := now();
    else
      new.criterion_recorded_at := null;
    end if;
  elsif new.success_criterion is distinct from old.success_criterion then
    -- Every change of the criterion is time-stamped, so the dashboard can show
    -- whether it was written before or after the test started.
    new.criterion_recorded_at := case when coalesce(btrim(new.success_criterion), '') = '' then null else now() end;
  else
    new.criterion_recorded_at := old.criterion_recorded_at;
  end if;
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger research_log_touch
before insert or update on public.research_experiment_log
for each row execute function public.research_log_touch();

-- ---------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------
alter table public.research_experiment_versions enable row level security;
alter table public.research_experiment_versions force row level security;
alter table public.research_sessions enable row level security;
alter table public.research_sessions force row level security;
alter table public.research_events enable row level security;
alter table public.research_events force row level security;
alter table public.research_price_exposures enable row level security;
alter table public.research_price_exposures force row level security;
alter table public.research_responses enable row level security;
alter table public.research_responses force row level security;
alter table public.research_quote_requests enable row level security;
alter table public.research_quote_requests force row level security;
alter table public.research_errors enable row level security;
alter table public.research_errors force row level security;
alter table public.research_experiment_log enable row level security;
alter table public.research_experiment_log force row level security;

revoke all on public.research_experiment_versions, public.research_sessions, public.research_events,
  public.research_price_exposures, public.research_responses, public.research_quote_requests,
  public.research_errors, public.research_experiment_log
  from public, anon, authenticated;

grant select on public.research_experiment_versions, public.research_sessions, public.research_events,
  public.research_price_exposures, public.research_responses, public.research_quote_requests,
  public.research_errors, public.research_experiment_log
  to authenticated;
grant update (is_internal_test) on public.research_sessions to authenticated;
grant update (is_internal_test, follow_up_status) on public.research_quote_requests to authenticated;
grant insert, update, delete on public.research_experiment_log to authenticated;

create policy "Founder reads versions" on public.research_experiment_versions
  for select to authenticated using ((select public.is_founder()));
create policy "Founder reads sessions" on public.research_sessions
  for select to authenticated using ((select public.is_founder()));
create policy "Founder flags internal sessions" on public.research_sessions
  for update to authenticated using ((select public.is_founder())) with check ((select public.is_founder()));
create policy "Founder reads events" on public.research_events
  for select to authenticated using ((select public.is_founder()));
create policy "Founder reads price exposures" on public.research_price_exposures
  for select to authenticated using ((select public.is_founder()));
create policy "Founder reads responses" on public.research_responses
  for select to authenticated using ((select public.is_founder()));
create policy "Founder reads quote requests" on public.research_quote_requests
  for select to authenticated using ((select public.is_founder()));
create policy "Founder updates quote follow-up" on public.research_quote_requests
  for update to authenticated using ((select public.is_founder())) with check ((select public.is_founder()));
create policy "Founder reads errors" on public.research_errors
  for select to authenticated using ((select public.is_founder()));
create policy "Founder manages experiment log" on public.research_experiment_log
  for all to authenticated using ((select public.is_founder())) with check ((select public.is_founder()));

grant all on public.research_experiment_versions, public.research_sessions, public.research_events,
  public.research_price_exposures, public.research_responses, public.research_quote_requests,
  public.research_errors, public.research_experiment_log
  to service_role;

revoke all on function public.research_outcome_rank(text) from public, anon;
grant execute on function public.research_outcome_rank(text) to service_role;

-- Ask the Supabase data API to see the new tables straight away.
notify pgrst, 'reload schema';
