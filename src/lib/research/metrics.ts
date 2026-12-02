import { INACTIVITY_MINUTES, type ExperimentVersionConfig } from "@/config/experiment";
import type { EventRow, ExposureRow, QuoteRow, ResearchData, ResponseRow, SessionRow } from "./types";

/**
 * Founder dashboard and export calculations. Everything here is a plain count
 * with its denominator. Nothing is inferred: a missing answer stays missing,
 * and leaving a page is never treated as a reason.
 */

export interface DashboardFilter {
  /** Asia/Amman calendar dates, YYYY-MM-DD (inclusive). */
  from?: string;
  to?: string;
  version: string;
  source?: string;
  product?: string;
  purpose?: string;
  includeInternal: boolean;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Jordan has used UTC+3 all year since 2022. */
export const AMMAN_OFFSET = "+03:00";

export function filterWindow(f: Pick<DashboardFilter, "from" | "to">): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (f.from && DATE.test(f.from)) out.from = new Date(`${f.from}T00:00:00${AMMAN_OFFSET}`).toISOString();
  if (f.to && DATE.test(f.to)) out.to = new Date(new Date(`${f.to}T00:00:00${AMMAN_OFFSET}`).getTime() + 86400000).toISOString();
  return out;
}

export function ammanTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(",", "");
}

export type JourneyStatus = "completed" | "active_or_recent" | "apparently_unfinished";

export interface Journey {
  session: SessionRow;
  response: ResponseRow | null;
  events: EventRow[];
  exposures: ExposureRow[];
  quotes: QuoteRow[];
  firstActivity: string;
  lastActivity: string;
  stepsReached: string[];
  furthestStep: string;
  customizationStarted: string[];
  previewViewed: boolean;
  previewErrors: number;
  outcome: ResponseRow["outcome"];
  status: JourneyStatus;
}

const STEP_ORDER = ["eligibility", "choose", "purpose", "none_feedback", "price", "stop_reason", "customize", "questions", "about", "final", "save_finish", "done"];

export function buildJourneys(data: ResearchData, now = new Date()): Journey[] {
  const ev = groupBy(data.events, (e) => e.session_id);
  const ex = groupBy(data.exposures, (e) => e.session_id);
  const qs = groupBy(data.quotes.filter((q) => q.session_id), (q) => q.session_id!);
  const rs = new Map(data.responses.map((r) => [r.session_id, r]));
  return data.sessions.map((s) => {
    const events = (ev.get(s.session_id) ?? []).sort((a, b) => a.server_ts.localeCompare(b.server_ts));
    const exposures = (ex.get(s.session_id) ?? []).sort((a, b) => a.sequence - b.sequence);
    const quotes = qs.get(s.session_id) ?? [];
    const response = rs.get(s.session_id) ?? null;
    const times = [s.started_at, s.last_activity_at, ...events.map((e) => e.server_ts), ...(response ? [response.updated_at] : []), ...quotes.map((q) => q.created_at)];
    const firstActivity = times.reduce((a, b) => (a < b ? a : b));
    const lastActivity = times.reduce((a, b) => (a > b ? a : b));
    const steps = new Set<string>();
    for (const e of events) {
      if (e.event_name === "step_viewed" && typeof e.properties.to === "string") steps.add(e.properties.to);
    }
    if (response?.saved_explicitly || quotes.length) steps.add("done");
    const stepsReached = STEP_ORDER.filter((x) => steps.has(x));
    const outcome: ResponseRow["outcome"] = quotes.length ? "quote_requested" : (response?.outcome ?? "in_progress");
    const completed = outcome !== "in_progress";
    const idleMs = now.getTime() - Date.parse(lastActivity);
    return {
      session: s,
      response,
      events,
      exposures,
      quotes,
      firstActivity,
      lastActivity,
      stepsReached,
      furthestStep: stepsReached[stepsReached.length - 1] ?? "",
      customizationStarted: uniq(events.filter((e) => e.event_name === "customization_started").map((e) => e.product ?? "")).filter(Boolean),
      previewViewed: Boolean(response?.preview_shown) || events.some((e) => e.event_name === "preview_viewed"),
      previewErrors: events.filter((e) => e.event_name === "preview_error").length,
      outcome,
      status: completed ? "completed" : idleMs > INACTIVITY_MINUTES * 60000 ? "apparently_unfinished" : "active_or_recent",
    };
  });
}

/** Applies the dashboard filters. Internal checks are excluded unless asked for. */
export function filterJourneys(js: Journey[], f: DashboardFilter): Journey[] {
  return js.filter((j) => {
    if (!f.includeInternal && j.session.is_internal_test) return false;
    if (f.source && j.session.session_source !== f.source) return false;
    if (f.purpose && j.response?.buying_purpose !== f.purpose) return false;
    if (f.product && j.response?.initial_first_choice !== f.product && j.response?.current_product !== f.product) return false;
    return true;
  });
}

/**
 * Quote requests in the filtered cohort. With a source or buying-purpose
 * filter, only requests whose session matches are kept (a request cannot be
 * attributed otherwise). With a product filter, the requested product must match.
 */
export function filterQuotes(quotes: QuoteRow[], journeys: Journey[], sessionsById: Map<string, SessionRow>, f: DashboardFilter): QuoteRow[] {
  const kept = new Set(journeys.map((j) => j.session.session_id));
  return quotes.filter((q) => {
    const s = q.session_id ? sessionsById.get(q.session_id) : undefined;
    if (!f.includeInternal && (q.is_internal_test || s?.is_internal_test)) return false;
    if ((f.source || f.purpose) && !(q.session_id && kept.has(q.session_id))) return false;
    if (f.product && q.product !== f.product) return false;
    return true;
  });
}

export interface Rate {
  label: string;
  numerator: number;
  denominator: number;
  definition: string;
}

export interface Row {
  label: string;
  count: number;
  denominator: number;
  note?: string;
}

export interface Table {
  title: string;
  description?: string;
  columns: string[];
  rows: (string | number)[][];
}

export interface Dashboard {
  filter: DashboardFilter;
  generatedAt: string;
  totals: { sessions: number; measuredSessions: number; unmeasuredSavedSessions: number; uniqueVisitors: number; eligibleMeasuredVisitors: number; savedResponses: number; quoteRequests: number; quoteRequestsUnlinked: number; internalExcluded: number };
  rates: Rate[];
  firstChoice: Row[];
  secondChoice: Row[];
  otherNone: Row[];
  purpose: Row[];
  priceExposures: Table;
  priceActions: Table;
  bagScarfFunnel: Row[];
  conceptFlow: Table;
  quotesByProduct: Table;
  optionPreferences: Table;
  conceptPreferences: Table;
  previewFeedback: Row[];
  waitTime: Row[];
  priorities: Row[];
  stopReasons: Row[];
  gender: Row[];
  age: Row[];
  statuses: Row[];
  unfinishedByStep: Row[];
  errors: Table;
  sources: Table;
  versionInfo: { version: string; firstPublishedAt: string | null; snapshotHash: string | null; configChangedWarning: boolean };
}

function groupBy<T>(list: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return m;
}

function uniq<T>(list: T[]): T[] {
  return Array.from(new Set(list));
}

function countBy(values: (string | null | undefined)[], order: { id: string; label: string }[], blankLabel = "Not answered"): Row[] {
  const den = values.length;
  const rows = order.map((o) => ({ label: o.label, count: values.filter((v) => v === o.id).length, denominator: den }));
  const known = new Set(order.map((o) => o.id));
  const unknown = values.filter((v) => v && !known.has(v));
  if (unknown.length) rows.push({ label: "Other recorded value", count: unknown.length, denominator: den });
  rows.push({ label: blankLabel, count: values.filter((v) => !v).length, denominator: den });
  return rows;
}

function multiCount(lists: string[][], order: { id: string; label: string }[], denominatorLabel: string): Row[] {
  const den = lists.length;
  const rows: Row[] = order.map((o) => ({ label: o.label, count: lists.filter((l) => l.includes(o.id)).length, denominator: den, note: denominatorLabel }));
  rows.push({ label: "Not answered", count: lists.filter((l) => l.length === 0).length, denominator: den, note: denominatorLabel });
  return rows;
}

export function choiceOptions(cfg: ExperimentVersionConfig) {
  return [...cfg.products.map((p) => ({ id: p.id, label: p.label })), { id: "other", label: "Other" }, { id: "none", label: cfg.noneLabel }];
}

export function computeDashboard(data: ResearchData, cfg: ExperimentVersionConfig, f: DashboardFilter, now = new Date()): Dashboard {
  const all = buildJourneys(data, now);
  const js = filterJourneys(all, f);
  const sessionsById = new Map(data.sessions.map((s) => [s.session_id, s]));
  const quotes = filterQuotes(data.quotes, js, sessionsById, f);
  const measured = js.filter((j) => j.session.measured && j.session.visitor_id);
  const eligible = measured.filter((j) => j.events.some((e) => e.event_name === "experiment_view"));
  const eligibleVisitors = new Set(eligible.map((j) => j.session.visitor_id!));
  const byVisitor = groupBy(eligible, (j) => j.session.visitor_id!);
  const visitorsWhere = (pred: (j: Journey) => boolean) => new Set([...byVisitor.entries()].filter(([, list]) => list.some(pred)).map(([v]) => v));

  const startVisitors = visitorsWhere((j) => j.customizationStarted.length > 0);
  const quoteVisitors = visitorsWhere((j) => j.quotes.some((q) => quotes.includes(q)));
  const bsStart = visitorsWhere((j) => j.customizationStarted.some((p) => p === "bag" || p === "scarf"));
  const bsComplete = visitorsWhere((j) =>
    j.quotes.some((q) => quotes.includes(q) && (q.product === "bag" || q.product === "scarf") && j.customizationStarted.includes(q.product)),
  );

  const rates: Rate[] = [
    {
      label: "Customization start rate",
      numerator: startVisitors.size,
      denominator: eligibleVisitors.size,
      definition: "Unique measured visitors (browser IDs) who started customization / eligible measured landing visitors.",
    },
    {
      label: "Quote request rate",
      numerator: quoteVisitors.size,
      denominator: eligibleVisitors.size,
      definition: "Unique measured visitors with a successfully saved quote request / eligible measured landing visitors in the same filtered cohort.",
    },
    {
      label: "Bag/scarf completion rate",
      numerator: [...bsComplete].filter((v) => bsStart.has(v)).length,
      denominator: bsStart.size,
      definition: "Unique measured visitors with a saved bag/scarf quote request after starting that customization / unique measured visitors starting bag or scarf customization.",
    },
  ];

  const responses = js.map((j) => j.response).filter((r): r is ResponseRow => r !== null);
  const withFirst = responses.filter((r) => r.initial_first_choice);
  const options = choiceOptions(cfg);
  const firstChoice = countBy(withFirst.map((r) => r.initial_first_choice), options).filter((r) => r.label !== "Not answered");
  const secondBase = withFirst.filter((r) => r.initial_first_choice !== "none");
  const secondChoice = countBy(
    secondBase.map((r) => r.initial_second_choice),
    options.filter((o) => o.id !== "none"),
    "No second choice",
  );
  const otherNone: Row[] = [
    { label: "First choice 'Other'", count: withFirst.filter((r) => r.initial_first_choice === "other").length, denominator: withFirst.length },
    { label: "Second choice 'Other'", count: secondBase.filter((r) => r.initial_second_choice === "other").length, denominator: secondBase.length },
    { label: "'Other' with a description (text in restricted export)", count: withFirst.filter((r) => r.other_text).length, denominator: withFirst.length },
    { label: "'None of these'", count: withFirst.filter((r) => r.initial_first_choice === "none").length, denominator: withFirst.length },
    { label: "'None' with feedback text (text in restricted export)", count: withFirst.filter((r) => r.initial_first_choice === "none" && r.none_feedback_text).length, denominator: withFirst.filter((r) => r.initial_first_choice === "none").length },
  ];
  const purposeBase = withFirst.filter((r) => r.initial_first_choice !== "none");
  const purpose = countBy(purposeBase.map((r) => r.buying_purpose), cfg.purposes);

  // Price exposures (all sessions in the cohort, measured or saved).
  const exposures = js.flatMap((j) => j.exposures);
  const expKey = (e: ExposureRow) => `${e.product}|${e.size}|${e.price_text}`;
  const expGroups = groupBy(exposures, expKey);
  const priceExposures: Table = {
    title: "Price exposures",
    description: "Exactly what was shown, recorded by the server from the versioned configuration. A session can see the same product more than once.",
    columns: ["Product", "Size", "Price shown", "Currency", "Exposures", "Unique sessions", "First view", "After a switch", "Repeat view"],
    rows: [...expGroups.entries()].map(([, list]) => {
      const e = list[0];
      return [
        labelOf(cfg, e.product),
        e.size_label,
        e.price_text,
        e.currency,
        list.length,
        new Set(list.map((x) => x.session_id)).size,
        list.filter((x) => x.context === "first_price_view").length,
        list.filter((x) => x.context === "after_switch").length,
        list.filter((x) => x.context === "repeat_view").length,
      ];
    }),
  };

  const evs = measured.flatMap((j) => j.events);
  const productIds = [...cfg.products.map((p) => p.id), "other"];
  const priceActions: Table = {
    title: "Actions after seeing prices (measured sessions)",
    description: "Counts of sessions. Leaving without pressing a button is shown separately and is NOT a confirmed rejection.",
    columns: ["Product", "Sessions shown prices", "Continued", "Explored a different product", "Finished for now", "No action recorded"],
    rows: productIds.map((p) => {
      const shown = measured.filter((j) => j.exposures.some((e) => e.product === p));
      const has = (j: Journey, pred: (e: EventRow) => boolean) => j.events.some(pred);
      const cont = shown.filter((j) => has(j, (e) => e.event_name === "price_continue" && e.product === p)).length;
      const sw = shown.filter((j) => has(j, (e) => e.event_name === "product_changed_after_price" && e.properties.from_product === p)).length;
      const fin = shown.filter((j) => has(j, (e) => e.event_name === "finish_for_now" && e.product === p)).length;
      const none = shown.filter(
        (j) =>
          !has(j, (e) => (e.event_name === "price_continue" && e.product === p) || (e.event_name === "finish_for_now" && e.product === p) || (e.event_name === "product_changed_after_price" && e.properties.from_product === p)),
      ).length;
      return [labelOf(cfg, p), shown.length, cont, sw, fin, none];
    }),
  };

  const bsVisitors = (pred: (j: Journey) => boolean) => visitorsWhere(pred).size;
  const bsDen = bsVisitors((j) => j.exposures.some((e) => e.product === "bag" || e.product === "scarf"));
  const isBS = (p: string | null | undefined) => p === "bag" || p === "scarf";
  const bagScarfFunnel: Row[] = [
    { label: "Saw bag or scarf prices", count: bsDen, denominator: eligibleVisitors.size },
    { label: "Continued with bag or scarf", count: bsVisitors((j) => j.events.some((e) => e.event_name === "price_continue" && isBS(e.product))), denominator: bsDen },
    { label: "Started customization", count: bsStart.size, denominator: bsDen },
    { label: "Saw a preview (rendered and visible)", count: bsVisitors((j) => j.events.some((e) => e.event_name === "preview_viewed" && isBS(e.product))), denominator: bsStart.size },
    { label: "Confirmed options", count: bsVisitors((j) => j.events.some((e) => e.event_name === "options_confirmed" && isBS(e.product))), denominator: bsStart.size },
    { label: "Preferred a ready-designed piece", count: bsVisitors((j) => j.events.some((e) => e.event_name === "ready_designed_selected" && isBS(e.product))), denominator: bsStart.size },
    { label: "Opened the review step", count: bsVisitors((j) => j.events.some((e) => e.event_name === "review_opened" && isBS(e.product))), denominator: bsStart.size },
    { label: "Saved a bag/scarf quote request", count: [...bsComplete].filter((v) => bsStart.has(v)).length, denominator: bsStart.size },
  ].map((r) => ({ ...r, note: "unique measured visitors" }));

  const conceptIds = [...cfg.products.filter((p) => p.kind === "concept").map((p) => p.id), "other"];
  const conceptFlow: Table = {
    title: "Concept products and 'Other' (unique measured visitors)",
    description: "Kept separate from the bag/scarf funnel because these products have no finished specification.",
    columns: ["Product", "Saw estimate", "Continued", "Answered preferences", "Saved quote request"],
    rows: conceptIds.map((p) => [
      labelOf(cfg, p),
      bsVisitors((j) => j.exposures.some((e) => e.product === p)),
      bsVisitors((j) => j.events.some((e) => e.event_name === "price_continue" && e.product === p)),
      bsVisitors((j) => j.events.some((e) => e.event_name === "options_confirmed" && e.product === p)),
      bsVisitors((j) => j.quotes.some((q) => quotes.includes(q) && q.product === p)),
    ]),
  };

  const quotesByProduct: Table = {
    title: "Quote requests by product (all saved requests)",
    description: "Includes requests from visitors who declined step tracking. These are interest signals, not sales.",
    columns: ["Product", "Saved requests", "Linked to a measured visitor", "Not linked (tracking declined)"],
    rows: productIds.map((p) => {
      const list = quotes.filter((q) => q.product === p);
      return [labelOf(cfg, p), list.length, list.filter((q) => q.measured).length, list.filter((q) => !q.measured).length];
    }),
  };

  const optionRows: (string | number)[][] = [];
  for (const p of ["bag", "scarf"]) {
    const rs = responses.filter((r) => r.current_product === p && r.options && !r.ready_designed);
    const fields = ["size", "stitch", "material", "color", "tag"];
    for (const field of fields) {
      const values = uniq(rs.map((r) => r.options?.[field]?.value).filter((v): v is string => Boolean(v)));
      for (const v of values) {
        const sel = rs.filter((r) => r.options?.[field]?.value === v && r.options?.[field]?.source === "selected").length;
        const def = rs.filter((r) => r.options?.[field]?.value === v && r.options?.[field]?.source === "default").length;
        const conf = rs.filter((r) => r.options?.[field]?.value === v && r.options_confirmed).length;
        optionRows.push([labelOf(cfg, p), field, v, sel, def, conf, rs.length]);
      }
    }
  }
  const optionPreferences: Table = {
    title: "Bag and scarf option preferences",
    description: "'Actively selected' = the visitor changed it. 'Left as pre-selected' = the default was never changed. 'Confirmed' = the visitor pressed Confirm with this value.",
    columns: ["Product", "Option", "Value", "Actively selected", "Left as pre-selected", "Confirmed", "Sessions with options"],
    rows: optionRows,
  };

  const conceptRows: (string | number)[][] = [];
  for (const p of conceptIds) {
    const rs = responses.filter((r) => r.current_product === p && r.concept_answers);
    const qs = p === "other" ? [] : (cfg.conceptQuestions[p as keyof ExperimentVersionConfig["conceptQuestions"]] ?? []);
    for (const q of [...qs, { id: "tag", label: "Tag", options: [] as { id: string; label: string }[] }]) {
      const answers = uniq(rs.map((r) => r.concept_answers?.[q.id]).filter((v): v is string => Boolean(v)));
      for (const a of answers) {
        conceptRows.push([labelOf(cfg, p), q.label, q.options.find((o) => o.id === a)?.label ?? a, rs.filter((r) => r.concept_answers?.[q.id] === a).length, rs.length]);
      }
      const blank = rs.filter((r) => !r.concept_answers?.[q.id]).length;
      if (rs.length) conceptRows.push([labelOf(cfg, p), q.label, "Not answered", blank, rs.length]);
    }
  }
  const conceptPreferences: Table = {
    title: "Concept product preferences",
    description: "'Not sure' / 'No preference' are answers; 'Not answered' means the question was skipped.",
    columns: ["Product", "Question", "Answer", "Sessions", "Sessions answering this product's form"],
    rows: conceptRows,
  };

  const shown = responses.filter((r) => r.preview_shown);
  const previewFeedback = multiCount(shown.map((r) => r.preview_help), cfg.previewHelpOptions, "sessions actually shown a preview");
  const reachedQuestions = js.filter((j) => j.stepsReached.includes("questions") || j.response?.saved_explicitly).map((j) => j.response).filter((r): r is ResponseRow => Boolean(r) && r!.outcome !== "finished_none" && r!.outcome !== "finished_early");
  const waitTime = countBy(reachedQuestions.map((r) => r.wait_time), cfg.waitOptions);
  const priorities = multiCount(reachedQuestions.map((r) => r.priorities), cfg.priorityOptions, "sessions that reached the questions (multi-select, up to 2)");
  const stopBase = responses.filter((r) => r.price_action === "finish" || r.outcome === "finished_early");
  const stopReasons = multiCount(stopBase.map((r) => r.stop_reasons), cfg.stopReasons, "sessions that chose 'Finish for now' (multi-select)");
  const gender = countBy(responses.map((r) => r.gender), cfg.genderOptions);
  const age = countBy(responses.map((r) => r.age_group), cfg.ageOptions);

  const statuses: Row[] = (["completed", "active_or_recent", "apparently_unfinished"] as JourneyStatus[]).map((st) => ({
    label: st === "completed" ? "Completed (saved answers or quote)" : st === "active_or_recent" ? `Active or recent (activity in the last ${INACTIVITY_MINUTES} minutes)` : `Apparently unfinished (no activity for ${INACTIVITY_MINUTES}+ minutes)`,
    count: js.filter((j) => j.status === st).length,
    denominator: js.length,
  }));
  const unfinished = js.filter((j) => j.status === "apparently_unfinished");
  const unfinishedByStep: Row[] = uniq(unfinished.map((j) => j.furthestStep || "(no step recorded)")).map((st) => ({
    label: st,
    count: unfinished.filter((j) => (j.furthestStep || "(no step recorded)") === st).length,
    denominator: unfinished.length,
    note: "last step reached; not a reason for leaving",
  }));

  const errRows = groupBy(data.errors, (e) => `${e.origin}|${e.code}`);
  const browserErr = groupBy(
    evs.filter((e) => e.event_name === "preview_error" || e.event_name === "submission_error"),
    (e) => `browser|${e.event_name}:${String(e.properties.reason ?? e.properties.code ?? "")}`,
  );
  const errors: Table = {
    title: "Errors",
    description: "Server errors are recorded for every visitor; browser errors only for measured sessions.",
    columns: ["Where", "Code", "Count", "Latest"],
    rows: [
      ...[...errRows.entries()].map(([k, list]) => [k.split("|")[0], k.split("|")[1], list.length, ammanTime(list.map((e) => e.occurred_at).sort().pop())]),
      ...[...browserErr.entries()].map(([k, list]) => ["browser", k.split("|")[1], list.length, ammanTime(list.map((e) => e.server_ts).sort().pop())]),
    ],
  };

  const srcs = uniq(js.map((j) => j.session.session_source));
  const sources: Table = {
    title: "Recruitment source",
    description: "From the link's utm_source only. 'unknown' = no source in the link (never guessed).",
    columns: ["Session source", "Sessions", "Measured sessions", "Unique measured visitors", "Saved responses", "Quote requests"],
    rows: srcs.map((src) => {
      const list = js.filter((j) => j.session.session_source === src);
      return [
        src,
        list.length,
        list.filter((j) => j.session.measured).length,
        new Set(list.filter((j) => j.session.visitor_id).map((j) => j.session.visitor_id)).size,
        list.filter((j) => j.response?.saved_explicitly).length,
        list.filter((j) => j.quotes.some((q) => quotes.includes(q))).length,
      ];
    }),
  };

  const versionRow = data.versions.find((v) => v.version === f.version);
  return {
    filter: f,
    generatedAt: now.toISOString(),
    totals: {
      sessions: js.length,
      measuredSessions: measured.length,
      unmeasuredSavedSessions: js.filter((j) => !j.session.measured && (j.response?.saved_explicitly || j.quotes.length)).length,
      uniqueVisitors: new Set(measured.map((j) => j.session.visitor_id)).size,
      eligibleMeasuredVisitors: eligibleVisitors.size,
      savedResponses: responses.filter((r) => r.saved_explicitly).length,
      quoteRequests: quotes.length,
      quoteRequestsUnlinked: quotes.filter((q) => !q.measured).length,
      internalExcluded: f.includeInternal ? 0 : all.filter((j) => j.session.is_internal_test).length,
    },
    rates,
    firstChoice,
    secondChoice,
    otherNone,
    purpose,
    priceExposures,
    priceActions,
    bagScarfFunnel,
    conceptFlow,
    quotesByProduct,
    optionPreferences,
    conceptPreferences,
    previewFeedback,
    waitTime,
    priorities,
    stopReasons,
    gender,
    age,
    statuses,
    unfinishedByStep,
    errors,
    sources,
    versionInfo: {
      version: f.version,
      firstPublishedAt: versionRow?.first_published_at ?? null,
      snapshotHash: versionRow?.config_hash ?? null,
      configChangedWarning: data.errors.some((e) => e.code === "published_version_changed" && e.version === f.version),
    },
  };
}

export function labelOf(cfg: ExperimentVersionConfig, id: string | null | undefined): string {
  if (!id) return "";
  if (id === "other") return "Other";
  if (id === "none") return cfg.noneLabel;
  return cfg.products.find((p) => p.id === id)?.label ?? id;
}

export function pct(n: number, d: number): string {
  if (!d) return "—";
  return `${((n / d) * 100).toFixed(1)}%`;
}

/** Below this many in the denominator the dashboard warns that percentages are unstable. */
export const SMALL_SAMPLE = 30;
