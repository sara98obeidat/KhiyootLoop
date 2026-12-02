/**
 * Row shapes for the /discover research tables (snake_case, same as the
 * database columns in supabase/migrations/20261202000001_discover_research.sql).
 */

export interface VersionRow {
  experiment_id: string;
  version: string;
  config_hash: string;
  config_snapshot: unknown;
  first_published_at: string;
}

export interface SessionRow {
  session_id: string;
  visitor_id: string | null;
  experiment_id: string;
  version: string;
  measured: boolean;
  original_source: string;
  session_source: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  referrer_host: string | null;
  device_class: "phone" | "tablet" | "desktop" | "unknown";
  card_order: string[];
  app_version: string | null;
  started_at: string;
  last_activity_at: string;
  is_internal_test: boolean;
  internal_marked_at: string | null;
}

export type EventProps = Record<string, string | number | boolean | null | string[]>;

export interface EventRow {
  event_id: string;
  session_id: string;
  visitor_id: string | null;
  experiment_id: string;
  version: string;
  event_name: string;
  step: string | null;
  route: string | null;
  product: string | null;
  size: string | null;
  price_exposure_id: string | null;
  properties: EventProps;
  session_source: string | null;
  client_sent_at: string | null;
  server_ts: string;
  app_version: string | null;
}

export interface ExposureRow {
  exposure_id: string;
  session_id: string;
  visitor_id: string | null;
  experiment_id: string;
  version: string;
  product: string;
  size: string;
  size_label: string;
  min_price: number | null;
  max_price: number | null;
  currency: "JOD";
  price_text: string;
  disclosure_version: string;
  disclosure_text: string;
  production_estimate_shown: string | null;
  context: "first_price_view" | "after_switch" | "repeat_view";
  sequence: number;
  client_shown_at: string | null;
  recorded_at: string;
}

export interface OptionValue {
  value: string;
  /** "default" = pre-selected and never changed; "selected" = the visitor chose it. */
  source: "default" | "selected";
}

export interface ResponseRow {
  session_id: string;
  visitor_id: string | null;
  experiment_id: string;
  version: string;
  measured: boolean;
  initial_first_choice: string | null;
  initial_second_choice: string | null;
  initial_recorded_at: string | null;
  other_text: string | null;
  buying_purpose: string | null;
  current_product: string | null;
  final_size: string | null;
  products_priced: string[];
  price_action: "continue" | "switch" | "finish" | null;
  stop_reasons: string[];
  stop_other_text: string | null;
  none_feedback_text: string | null;
  ready_designed: boolean | null;
  options: Record<string, OptionValue> | null;
  options_confirmed: boolean;
  tag_text: string | null;
  concept_answers: Record<string, string> | null;
  concept_features_text: string | null;
  preview_shown: boolean;
  preview_help: string[];
  preview_unclear_text: string | null;
  wait_time: string | null;
  priorities: string[];
  priorities_other_text: string | null;
  gender: string | null;
  gender_self_text: string | null;
  age_group: string | null;
  outcome: "in_progress" | "finished_none" | "finished_early" | "preferences_saved" | "quote_requested";
  saved_explicitly: boolean;
  created_at: string;
  updated_at: string;
}

export interface QuoteRow {
  id: string;
  reference: string;
  idempotency_key: string;
  request_hash: string;
  session_id: string | null;
  visitor_id: string | null;
  measured: boolean;
  experiment_id: string;
  version: string;
  product: string;
  size: string | null;
  price_exposure_id: string | null;
  price_min: number | null;
  price_max: number | null;
  currency: "JOD";
  price_text: string;
  selection: Record<string, unknown>;
  email: string;
  contact_permission: boolean;
  permission_text: string;
  privacy_notice_version: string;
  follow_up_status: "new" | "contacted" | "quoted" | "closed";
  is_internal_test: boolean;
  created_at: string;
}

export interface ErrorRow {
  id: string;
  occurred_at: string;
  session_id: string | null;
  experiment_id: string | null;
  version: string | null;
  origin: "browser" | "server";
  code: string;
  step: string | null;
  detail: string | null;
}

export interface LogRow {
  id: string;
  experiment_id: string;
  version: string;
  hypothesis: string | null;
  planned_audience: string | null;
  metric: string | null;
  denominator: string | null;
  success_criterion: string | null;
  criterion_recorded_at: string | null;
  start_date: string | null;
  end_date: string | null;
  results_notes: string | null;
  learning: string | null;
  decision: string | null;
  next_changes: string | null;
  created_at: string;
  updated_at: string;
}

/** Everything the founder dashboard and exports work from. */
export interface ResearchData {
  versions: VersionRow[];
  sessions: SessionRow[];
  events: EventRow[];
  exposures: ExposureRow[];
  responses: ResponseRow[];
  quotes: QuoteRow[];
  errors: ErrorRow[];
  log: LogRow[];
}

export type NewSession = Omit<SessionRow, "is_internal_test" | "internal_marked_at" | "started_at"> & { started_at?: string };
export type NewEvent = Omit<EventRow, "server_ts">;
export type NewExposure = Omit<ExposureRow, "recorded_at">;
export type ResponsePatch = Partial<Omit<ResponseRow, "created_at" | "updated_at">> &
  Pick<ResponseRow, "session_id" | "experiment_id" | "version" | "measured">;
export type NewQuote = Omit<QuoteRow, "id" | "created_at" | "follow_up_status" | "is_internal_test">;
export type NewError = Omit<ErrorRow, "id" | "occurred_at">;
export type LogInput = Omit<LogRow, "id" | "created_at" | "updated_at" | "criterion_recorded_at" | "experiment_id"> & {
  id?: string;
};
