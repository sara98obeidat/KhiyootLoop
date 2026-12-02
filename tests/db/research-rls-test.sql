\set ON_ERROR_STOP 1
-- /discover research tables: access control and data-integrity rules.
-- Runs after rls-test.sql (founder and stranger users already exist).

create function pg_temp.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    raise notice 'PASS: % (blocked: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: % was allowed', label;
end $$;

create function pg_temp.expect(cond boolean, label text) returns void language plpgsql as $$
begin
  if not cond then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;

-- The server (service role) records a version, a session, an event, a price, answers and a quote.
set role service_role;
insert into research_experiment_versions (experiment_id, version, config_hash, config_snapshot)
values ('collection_discovery', 'V1', 'h1', '{}');
insert into research_sessions (session_id, visitor_id, experiment_id, version, measured, original_source, session_source, utm_source, card_order)
values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', true,
  'instagram', 'instagram', 'instagram', '{doll,bag,keychain,scarf,gloves,headband}');
insert into research_events (event_id, session_id, visitor_id, experiment_id, version, event_name, properties)
values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
  'collection_discovery', 'V1', 'experiment_view', '{}');
insert into research_price_exposures (exposure_id, session_id, experiment_id, version, product, size, size_label, min_price, max_price,
  currency, price_text, disclosure_version, disclosure_text, context, sequence)
values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', 'bag', 'small',
  'Small', 40, 50, 'JOD', '40–50 JOD', 'd1', 'text', 'first_price_view', 1);
insert into research_responses (session_id, experiment_id, version, measured, initial_first_choice, initial_second_choice, current_product)
values ('10000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', true, 'bag', 'doll', 'bag');
insert into research_quote_requests (reference, idempotency_key, request_hash, session_id, experiment_id, version, product, size,
  currency, price_text, selection, email, contact_permission, permission_text, privacy_notice_version)
values ('KLQ-AB23-CD45', '50000000-0000-0000-0000-000000000001', 'h', '10000000-0000-0000-0000-000000000001', 'collection_discovery',
  'V1', 'bag', 'small', 'JOD', '40–50 JOD', '{}', 'v@example.com', true, 'p', 'v1');

-- Integrity rules
update research_responses set initial_first_choice = 'scarf', initial_second_choice = null, current_product = 'scarf'
 where session_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect((select initial_first_choice = 'bag' and initial_second_choice = 'doll' and current_product = 'scarf'
  from research_responses), 'initial choices stay frozen; later product change is kept separately');
update research_responses set outcome = 'quote_requested' where session_id = '10000000-0000-0000-0000-000000000001';
update research_responses set outcome = 'preferences_saved' where session_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect((select outcome = 'quote_requested' from research_responses), 'a saved quote outcome is never downgraded');
update research_sessions set session_source = 'whatsapp', version = 'V1', card_order = '{bag,doll,keychain,scarf,gloves,headband}'
 where session_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect((select session_source = 'instagram' and card_order[1] = 'doll' from research_sessions), 'session source and card order stay as first recorded');
select pg_temp.expect_error($$update research_experiment_versions set config_hash = 'changed'$$, 'published version snapshot cannot be edited');
select pg_temp.expect_error($$delete from research_experiment_versions$$, 'published version snapshot cannot be deleted');
select pg_temp.expect_error($$insert into research_quote_requests (reference, idempotency_key, request_hash, experiment_id, version, product,
  currency, price_text, selection, email, contact_permission, permission_text, privacy_notice_version)
  values ('KLQ-ZZ23-ZZ45', '50000000-0000-0000-0000-000000000001', 'h', 'collection_discovery', 'V1', 'bag', 'JOD', 'x', '{}', 'a@b.co', true, 'p', 'v1')$$,
  'same idempotency key cannot create a second request');
select pg_temp.expect_error($$insert into research_quote_requests (reference, idempotency_key, request_hash, experiment_id, version, product,
  currency, price_text, selection, email, contact_permission, permission_text, privacy_notice_version)
  values ('KLQ-ZZ23-ZZ46', '50000000-0000-0000-0000-000000000009', 'h', 'collection_discovery', 'V1', 'bag', 'JOD', 'x', '{}', 'a@b.co', false, 'p', 'v1')$$,
  'quote request without contact permission is refused');
select pg_temp.expect_error($$insert into research_responses (session_id, experiment_id, version, initial_first_choice, initial_second_choice)
  values ('10000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', 'bag', 'bag')$$, 'second choice must differ from the first');
select pg_temp.expect_error($$insert into research_sessions (session_id, visitor_id, experiment_id, version, measured, original_source, session_source, card_order)
  values ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'collection_discovery', 'V1', false, 'unknown', 'unknown',
  '{doll,bag,keychain,scarf,gloves,headband}')$$, 'no visitor ID is stored when measurement was declined');
select pg_temp.expect_error($$insert into research_events (event_id, session_id, experiment_id, version, event_name)
  values ('30000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', 'keystroke')$$,
  'unknown event names are refused');
reset role;

-- Anonymous visitors: no access at all.
set role anon;
select pg_temp.expect_error('select * from research_sessions', 'anon cannot read sessions');
select pg_temp.expect_error('select * from research_responses', 'anon cannot read responses');
select pg_temp.expect_error('select * from research_quote_requests', 'anon cannot read quote requests');
select pg_temp.expect_error($$insert into research_events (event_id, session_id, experiment_id, version, event_name)
  values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'collection_discovery', 'V1', 'experiment_view')$$, 'anon cannot insert events directly');
reset role;

-- Another signed-in user: sees nothing, changes nothing.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000a002';
select pg_temp.expect((select count(*) from research_sessions) = 0, 'other user sees no sessions');
select pg_temp.expect((select count(*) from research_quote_requests) = 0, 'other user sees no quote requests (emails)');
select pg_temp.expect((select count(*) from research_experiment_log) = 0, 'other user sees no experiment log');
select pg_temp.expect_error($$insert into research_experiment_log (version, hypothesis) values ('V1', 'x')$$, 'other user cannot write the experiment log');
reset role;

-- Founder: reads everything, may change only flags, follow-up status and the log.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000f001';
select pg_temp.expect((select count(*) from research_sessions) = 1, 'founder reads sessions');
select pg_temp.expect((select count(*) from research_quote_requests) = 1, 'founder reads quote requests');
update research_sessions set is_internal_test = true where session_id = '10000000-0000-0000-0000-000000000001';
select pg_temp.expect((select is_internal_test and internal_marked_at is not null from research_sessions), 'founder can mark an internal test');
update research_quote_requests set follow_up_status = 'contacted';
select pg_temp.expect((select follow_up_status = 'contacted' from research_quote_requests), 'founder can set follow-up status');
select pg_temp.expect_error($$update research_quote_requests set email = 'x@y.z'$$, 'founder cannot change a stored email');
select pg_temp.expect_error($$update research_responses set initial_first_choice = 'doll'$$, 'founder cannot change answers');
select pg_temp.expect_error($$update research_price_exposures set min_price = 1$$, 'founder cannot change recorded prices');
select pg_temp.expect_error($$delete from research_events$$, 'founder cannot delete events');
insert into research_experiment_log (version, hypothesis, success_criterion) values ('V1', 'h', 'at least ...');
select pg_temp.expect((select criterion_recorded_at is not null from research_experiment_log), 'success criterion gets a recorded time');
reset role;

-- Existing orders are untouched by the research migration.
select pg_temp.expect((select count(*) from public.orders) >= 1, 'existing order records are still there');
