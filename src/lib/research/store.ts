import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ErrorRow,
  EventRow,
  ExposureRow,
  LogInput,
  LogRow,
  NewError,
  NewEvent,
  NewExposure,
  NewQuote,
  NewSession,
  QuoteRow,
  ResearchData,
  ResponsePatch,
  ResponseRow,
  SessionRow,
  VersionRow,
} from "./types";

export type QuoteInsertResult =
  | { kind: "created"; quote: QuoteRow }
  | { kind: "duplicate"; quote: QuoteRow }
  | { kind: "reference_collision" };

/** Server-side writer used by the public /discover endpoints (service role). */
export interface ResearchWriter {
  /** Saves the frozen version snapshot once. Returns "mismatch" if a different snapshot already exists. */
  ensureVersion(experimentId: string, version: string, hash: string, snapshot: unknown): Promise<"ok" | "mismatch">;
  upsertSession(s: NewSession): Promise<void>;
  insertEvents(rows: NewEvent[]): Promise<void>;
  insertExposures(rows: NewExposure[]): Promise<void>;
  upsertResponse(patch: ResponsePatch): Promise<void>;
  insertQuote(q: NewQuote & { reference: string }): Promise<QuoteInsertResult>;
  getQuoteByIdempotencyKey(key: string): Promise<QuoteRow | null>;
  logError(e: NewError): Promise<void>;
}

export interface ResearchFilterWindow {
  /** ISO timestamps (inclusive from, exclusive to). */
  from?: string;
  to?: string;
  experimentId: string;
  version: string;
}

/** Founder-only reader/editor. The Supabase version runs AS the founder, under row-level security. */
export interface ResearchReader {
  load(window: ResearchFilterWindow): Promise<ResearchData>;
  setSessionsInternal(sessionIds: string[], flag: boolean): Promise<number>;
  setVisitorInternal(visitorId: string, flag: boolean): Promise<number>;
  setQuoteInternal(id: string, flag: boolean): Promise<boolean>;
  setQuoteFollowUp(id: string, status: QuoteRow["follow_up_status"]): Promise<boolean>;
  listLog(): Promise<LogRow[]>;
  saveLog(entry: LogInput): Promise<LogRow>;
  deleteLog(id: string): Promise<boolean>;
}

const OUTCOME_RANK: Record<ResponseRow["outcome"], number> = {
  in_progress: 1,
  finished_none: 2,
  finished_early: 2,
  preferences_saved: 3,
  quote_requested: 4,
};

/**
 * Same rules as the database triggers: first-recorded facts stay fixed,
 * initial preferences are never overwritten, and outcomes never go backwards.
 */
export function mergeResponse(old: ResponseRow | undefined, patch: ResponsePatch, now = new Date().toISOString()): ResponseRow {
  const base: ResponseRow = old ?? {
    session_id: patch.session_id,
    visitor_id: null,
    experiment_id: patch.experiment_id,
    version: patch.version,
    measured: false,
    initial_first_choice: null,
    initial_second_choice: null,
    initial_recorded_at: null,
    other_text: null,
    buying_purpose: null,
    current_product: null,
    final_size: null,
    products_priced: [],
    price_action: null,
    stop_reasons: [],
    stop_other_text: null,
    none_feedback_text: null,
    ready_designed: null,
    options: null,
    options_confirmed: false,
    tag_text: null,
    concept_answers: null,
    concept_features_text: null,
    preview_shown: false,
    preview_help: [],
    preview_unclear_text: null,
    wait_time: null,
    priorities: [],
    priorities_other_text: null,
    gender: null,
    gender_self_text: null,
    age_group: null,
    outcome: "in_progress",
    saved_explicitly: false,
    created_at: now,
    updated_at: now,
  };
  const next: ResponseRow = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;
  }
  if (old) {
    if (old.initial_first_choice !== null) {
      next.initial_first_choice = old.initial_first_choice;
      next.initial_second_choice = old.initial_second_choice;
      next.initial_recorded_at = old.initial_recorded_at;
    }
    next.experiment_id = old.experiment_id;
    next.version = old.version;
    next.created_at = old.created_at;
    next.visitor_id = old.visitor_id ?? next.visitor_id;
    next.measured = old.measured || next.measured;
    next.saved_explicitly = old.saved_explicitly || next.saved_explicitly;
    next.preview_shown = old.preview_shown || next.preview_shown;
    if (OUTCOME_RANK[next.outcome] < OUTCOME_RANK[old.outcome]) next.outcome = old.outcome;
  }
  next.updated_at = now;
  return next;
}

export function mergeSession(old: SessionRow | undefined, s: NewSession, now = new Date().toISOString()): SessionRow {
  if (!old) {
    return { ...s, started_at: s.started_at ?? now, is_internal_test: false, internal_marked_at: null };
  }
  return {
    ...old,
    visitor_id: old.visitor_id ?? s.visitor_id,
    measured: old.measured || s.measured,
    app_version: s.app_version ?? old.app_version,
    last_activity_at: old.last_activity_at > s.last_activity_at ? old.last_activity_at : s.last_activity_at,
  };
}

// ---------------------------------------------------------------------------
// In-memory store: AUTOMATED TESTS and local development only.
// ---------------------------------------------------------------------------
export class MemoryResearchStore implements ResearchWriter, ResearchReader {
  versions: VersionRow[] = [];
  sessions: SessionRow[] = [];
  events: EventRow[] = [];
  exposures: ExposureRow[] = [];
  responses: ResponseRow[] = [];
  quotes: QuoteRow[] = [];
  errors: ErrorRow[] = [];
  log: LogRow[] = [];
  /** Test hook: make the next N quote/response writes fail as if the database were down. */
  failNextWrites = 0;

  private maybeFail() {
    if (this.failNextWrites > 0) {
      this.failNextWrites--;
      throw new Error("Simulated database outage");
    }
  }

  async ensureVersion(experimentId: string, version: string, hash: string, snapshot: unknown) {
    const v = this.versions.find((x) => x.experiment_id === experimentId && x.version === version);
    if (!v) {
      this.versions.push({ experiment_id: experimentId, version, config_hash: hash, config_snapshot: snapshot, first_published_at: new Date().toISOString() });
      return "ok" as const;
    }
    return v.config_hash === hash ? ("ok" as const) : ("mismatch" as const);
  }

  async upsertSession(s: NewSession) {
    const i = this.sessions.findIndex((x) => x.session_id === s.session_id);
    const merged = mergeSession(i >= 0 ? this.sessions[i] : undefined, s);
    if (i >= 0) this.sessions[i] = merged;
    else this.sessions.push(merged);
  }

  async insertEvents(rows: NewEvent[]) {
    const now = new Date().toISOString();
    for (const r of rows) {
      if (!this.events.some((e) => e.event_id === r.event_id)) this.events.push({ ...r, server_ts: now });
    }
  }

  async insertExposures(rows: NewExposure[]) {
    const now = new Date().toISOString();
    for (const r of rows) {
      if (!this.exposures.some((e) => e.exposure_id === r.exposure_id)) this.exposures.push({ ...r, recorded_at: now });
    }
  }

  async upsertResponse(patch: ResponsePatch) {
    this.maybeFail();
    const i = this.responses.findIndex((x) => x.session_id === patch.session_id);
    const merged = mergeResponse(i >= 0 ? this.responses[i] : undefined, patch);
    if (i >= 0) this.responses[i] = merged;
    else this.responses.push(merged);
  }

  async insertQuote(q: NewQuote & { reference: string }): Promise<QuoteInsertResult> {
    this.maybeFail();
    const dup = this.quotes.find((x) => x.idempotency_key === q.idempotency_key);
    if (dup) return { kind: "duplicate", quote: dup };
    if (this.quotes.some((x) => x.reference === q.reference)) return { kind: "reference_collision" };
    const row: QuoteRow = { ...q, id: randomUUID(), created_at: new Date().toISOString(), follow_up_status: "new", is_internal_test: false };
    this.quotes.push(row);
    return { kind: "created", quote: row };
  }

  async getQuoteByIdempotencyKey(key: string) {
    return this.quotes.find((x) => x.idempotency_key === key) ?? null;
  }

  async logError(e: NewError) {
    this.errors.push({ ...e, id: randomUUID(), occurred_at: new Date().toISOString() });
  }

  async load(w: ResearchFilterWindow): Promise<ResearchData> {
    const inWin = (ts: string) => (!w.from || ts >= w.from) && (!w.to || ts < w.to);
    const ver = (r: { experiment_id: string | null; version: string | null }) => r.experiment_id === w.experimentId && r.version === w.version;
    const sessions = this.sessions.filter((s) => ver(s) && inWin(s.started_at));
    const ids = new Set(sessions.map((s) => s.session_id));
    return structuredClone({
      versions: this.versions,
      sessions,
      events: this.events.filter((e) => ids.has(e.session_id)),
      exposures: this.exposures.filter((e) => ids.has(e.session_id)),
      responses: this.responses.filter((r) => ids.has(r.session_id)),
      quotes: this.quotes.filter((q) => ver(q) && inWin(q.created_at)),
      errors: this.errors.filter((e) => (e.version === null || ver(e)) && inWin(e.occurred_at)),
      log: this.log,
    });
  }

  async setSessionsInternal(sessionIds: string[], flag: boolean) {
    let n = 0;
    for (const s of this.sessions) {
      if (sessionIds.includes(s.session_id)) {
        s.is_internal_test = flag;
        s.internal_marked_at = new Date().toISOString();
        n++;
      }
    }
    return n;
  }

  async setVisitorInternal(visitorId: string, flag: boolean) {
    const ids = this.sessions.filter((s) => s.visitor_id === visitorId).map((s) => s.session_id);
    const n = await this.setSessionsInternal(ids, flag);
    for (const q of this.quotes) if (q.visitor_id === visitorId) q.is_internal_test = flag;
    return n;
  }

  async setQuoteInternal(id: string, flag: boolean) {
    const q = this.quotes.find((x) => x.id === id);
    if (!q) return false;
    q.is_internal_test = flag;
    return true;
  }

  async setQuoteFollowUp(id: string, status: QuoteRow["follow_up_status"]) {
    const q = this.quotes.find((x) => x.id === id);
    if (!q) return false;
    q.follow_up_status = status;
    return true;
  }

  async listLog() {
    return [...this.log].sort((a, b) => a.version.localeCompare(b.version) || a.created_at.localeCompare(b.created_at));
  }

  async saveLog(entry: LogInput) {
    const now = new Date().toISOString();
    const existing = entry.id ? this.log.find((x) => x.id === entry.id) : undefined;
    const criterion = entry.success_criterion?.trim() ? entry.success_criterion : null;
    if (existing) {
      const changed = (existing.success_criterion ?? null) !== criterion;
      Object.assign(existing, { ...entry, success_criterion: criterion, updated_at: now });
      if (changed) existing.criterion_recorded_at = criterion ? now : null;
      return existing;
    }
    const row: LogRow = {
      ...entry,
      success_criterion: criterion,
      id: randomUUID(),
      experiment_id: "collection_discovery",
      criterion_recorded_at: criterion ? now : null,
      created_at: now,
      updated_at: now,
    };
    this.log.push(row);
    return row;
  }

  async deleteLog(id: string) {
    const n = this.log.length;
    this.log = this.log.filter((x) => x.id !== id);
    return this.log.length < n;
  }
}

// ---------------------------------------------------------------------------
// Supabase implementations
// ---------------------------------------------------------------------------
function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

/** Writer using the SERVICE-ROLE client (server code only, after validation). */
export class SupabaseResearchWriter implements ResearchWriter {
  constructor(private readonly db: SupabaseClient) {}

  async ensureVersion(experimentId: string, version: string, hash: string, snapshot: unknown) {
    const ins = await this.db
      .from("research_experiment_versions")
      .upsert(
        { experiment_id: experimentId, version, config_hash: hash, config_snapshot: snapshot },
        { onConflict: "experiment_id,version", ignoreDuplicates: true },
      );
    check(ins.error, "Could not record experiment version");
    const { data, error } = await this.db
      .from("research_experiment_versions")
      .select("config_hash")
      .eq("experiment_id", experimentId)
      .eq("version", version)
      .single();
    check(error, "Could not read experiment version");
    return (data as { config_hash: string }).config_hash === hash ? ("ok" as const) : ("mismatch" as const);
  }

  async upsertSession(s: NewSession) {
    const { error } = await this.db.from("research_sessions").upsert(s, { onConflict: "session_id" });
    check(error, "Could not save session");
  }

  async insertEvents(rows: NewEvent[]) {
    if (!rows.length) return;
    const { error } = await this.db.from("research_events").upsert(rows, { onConflict: "event_id", ignoreDuplicates: true });
    check(error, "Could not save events");
  }

  async insertExposures(rows: NewExposure[]) {
    if (!rows.length) return;
    const { error } = await this.db
      .from("research_price_exposures")
      .upsert(rows, { onConflict: "exposure_id", ignoreDuplicates: true });
    check(error, "Could not save price exposures");
  }

  async upsertResponse(patch: ResponsePatch) {
    const { error } = await this.db.from("research_responses").upsert(patch, { onConflict: "session_id" });
    check(error, "Could not save responses");
  }

  async insertQuote(q: NewQuote & { reference: string }): Promise<QuoteInsertResult> {
    const { data, error } = await this.db.from("research_quote_requests").insert(q).select("*").single();
    if (!error && data) return { kind: "created", quote: data as QuoteRow };
    if (error?.code === "23505") {
      const text = `${error.message} ${error.details ?? ""}`;
      if (text.includes("idempotency_key")) {
        const existing = await this.getQuoteByIdempotencyKey(q.idempotency_key);
        if (existing) return { kind: "duplicate", quote: existing };
      }
      if (text.includes("reference")) return { kind: "reference_collision" };
    }
    throw new Error(`Could not save quote request: ${error?.message ?? "unknown error"}`);
  }

  async getQuoteByIdempotencyKey(key: string) {
    const { data, error } = await this.db.from("research_quote_requests").select("*").eq("idempotency_key", key).maybeSingle();
    check(error, "Could not read quote request");
    return (data as QuoteRow | null) ?? null;
  }

  async logError(e: NewError) {
    const { error } = await this.db.from("research_errors").insert(e);
    if (error) console.error("[discover] could not record error:", error.message);
  }
}

const PAGE = 1000;

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page < 200; page++) {
    const { data, error } = await build(page * PAGE, page * PAGE + PAGE - 1);
    check(error, `Could not load ${what}`);
    const rows = (data as T[]) ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Founder reader: runs as the signed-in founder, so row-level security applies. */
export class SupabaseResearchReader implements ResearchReader {
  constructor(private readonly db: SupabaseClient) {}

  async load(w: ResearchFilterWindow): Promise<ResearchData> {
    const db = this.db;
    const sessions = await fetchAll<SessionRow>((a, b) => {
      let q = db.from("research_sessions").select("*").eq("experiment_id", w.experimentId).eq("version", w.version);
      if (w.from) q = q.gte("started_at", w.from);
      if (w.to) q = q.lt("started_at", w.to);
      return q.order("started_at").range(a, b);
    }, "sessions");
    const ids = sessions.map((s) => s.session_id);
    const bySession = async <T>(table: string, order: string) => {
      const out: T[] = [];
      for (const part of chunks(ids, 150)) {
        out.push(...(await fetchAll<T>((a, b) => db.from(table).select("*").in("session_id", part).order(order).range(a, b), table)));
      }
      return out;
    };
    const [events, exposures, responses] = await Promise.all([
      bySession<EventRow>("research_events", "server_ts"),
      bySession<ExposureRow>("research_price_exposures", "recorded_at"),
      bySession<ResponseRow>("research_responses", "created_at"),
    ]);
    const quotes = await fetchAll<QuoteRow>((a, b) => {
      let q = db.from("research_quote_requests").select("*").eq("experiment_id", w.experimentId).eq("version", w.version);
      if (w.from) q = q.gte("created_at", w.from);
      if (w.to) q = q.lt("created_at", w.to);
      return q.order("created_at").range(a, b);
    }, "quote requests");
    const errors = await fetchAll<ErrorRow>((a, b) => {
      let q = db.from("research_errors").select("*").or(`version.is.null,version.eq.${w.version}`);
      if (w.from) q = q.gte("occurred_at", w.from);
      if (w.to) q = q.lt("occurred_at", w.to);
      return q.order("occurred_at").range(a, b);
    }, "errors");
    const versions = await fetchAll<VersionRow>((a, b) => db.from("research_experiment_versions").select("*").order("version").range(a, b), "versions");
    const log = await this.listLog();
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return {
      versions,
      sessions,
      events,
      exposures: exposures.map((e) => ({ ...e, min_price: num(e.min_price), max_price: num(e.max_price) })),
      responses,
      quotes: quotes.map((q) => ({ ...q, price_min: num(q.price_min), price_max: num(q.price_max) })),
      errors,
      log,
    };
  }

  async setSessionsInternal(sessionIds: string[], flag: boolean) {
    if (!sessionIds.length) return 0;
    const { data, error } = await this.db.from("research_sessions").update({ is_internal_test: flag }).in("session_id", sessionIds).select("session_id");
    check(error, "Could not update sessions");
    return (data ?? []).length;
  }

  async setVisitorInternal(visitorId: string, flag: boolean) {
    const { data, error } = await this.db.from("research_sessions").update({ is_internal_test: flag }).eq("visitor_id", visitorId).select("session_id");
    check(error, "Could not update sessions");
    const q = await this.db.from("research_quote_requests").update({ is_internal_test: flag }).eq("visitor_id", visitorId);
    check(q.error, "Could not update quote requests");
    return (data ?? []).length;
  }

  async setQuoteInternal(id: string, flag: boolean) {
    const { data, error } = await this.db.from("research_quote_requests").update({ is_internal_test: flag }).eq("id", id).select("id");
    check(error, "Could not update quote request");
    return (data ?? []).length > 0;
  }

  async setQuoteFollowUp(id: string, status: QuoteRow["follow_up_status"]) {
    const { data, error } = await this.db.from("research_quote_requests").update({ follow_up_status: status }).eq("id", id).select("id");
    check(error, "Could not update quote request");
    return (data ?? []).length > 0;
  }

  async listLog() {
    const { data, error } = await this.db.from("research_experiment_log").select("*").order("version").order("created_at");
    check(error, "Could not load experiment log");
    return (data as LogRow[]) ?? [];
  }

  async saveLog(entry: LogInput) {
    const { id, ...fields } = entry;
    const payload = { ...fields, success_criterion: fields.success_criterion?.trim() ? fields.success_criterion : null };
    const res = id
      ? await this.db.from("research_experiment_log").update(payload).eq("id", id).select("*").single()
      : await this.db.from("research_experiment_log").insert(payload).select("*").single();
    check(res.error, "Could not save experiment log");
    return res.data as LogRow;
  }

  async deleteLog(id: string) {
    const { data, error } = await this.db.from("research_experiment_log").delete().eq("id", id).select("id");
    check(error, "Could not delete log entry");
    return (data ?? []).length > 0;
  }
}
