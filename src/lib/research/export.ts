import ExcelJS from "exceljs";
import { INACTIVITY_MINUTES, type ExperimentVersionConfig } from "@/config/experiment";
import { hmacHex } from "@/lib/security";
import {
  AMMAN_OFFSET,
  ammanTime,
  buildJourneys,
  computeDashboard,
  filterJourneys,
  filterQuotes,
  labelOf,
  pct,
  type Dashboard,
  type DashboardFilter,
  type Journey,
  type Row,
} from "./metrics";
import type { QuoteRow, ResearchData } from "./types";

/**
 * Excel (.xlsx) workbooks for the founder. Three kinds:
 *  - "academic": anonymised, the default for an assignment. No emails, no
 *    request references, no typed text. IDs are pseudonyms derived with a
 *    secret so they cannot be matched to the contact export.
 *  - "contact": founder-only. Emails, permission records, follow-up status.
 *  - "freetext": founder-only review sheet with everything visitors typed,
 *    so the founder can decide what (if anything) to quote after redaction.
 */
export type ExportKind = "academic" | "contact" | "freetext";

interface Col<T> {
  header: string;
  width: number;
  description: string;
  get: (row: T) => string | number | boolean | null | undefined;
  multi?: boolean;
}

/** Cells that start with these characters could run as formulas in a spreadsheet. */
const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;

export function safeCell(v: string | number | boolean | null | undefined): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return v;
  const clean = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, 32000);
  return FORMULA_START.test(clean) ? `'${clean}` : clean;
}

/** True when the success criterion was written before the start date began in Amman. */
export function criterionBeforeStart(recordedAt: string, startDate: string): boolean {
  return Date.parse(recordedAt) < Date.parse(`${startDate}T00:00:00${AMMAN_OFFSET}`);
}

const yes = (b: boolean | null | undefined) => (b === null || b === undefined ? "" : b ? "yes" : "no");
const multi = (list: string[] | null | undefined) => (list && list.length ? list.join("; ") : "");

interface Ctx {
  cfg: ExperimentVersionConfig;
  data: ResearchData;
  filter: DashboardFilter;
  journeys: Journey[];
  quotes: QuoteRow[];
  dashboard: Dashboard;
  secret: string;
  now: Date;
}

function pseudo(ctx: Ctx, prefix: string, id: string | null | undefined): string {
  if (!id) return "";
  return `${prefix}-${hmacHex(ctx.secret, `research-export:${prefix}:${id}`).slice(0, 12)}`;
}

function addSheet<T>(wb: ExcelJS.Workbook, name: string, cols: Col<T>[], rows: T[], dictionary: (string | number)[][]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c, i) => ({ header: c.multi ? `${c.header} [multi-select]` : c.header, key: `c${i}`, width: c.width }));
  for (const r of rows) ws.addRow(cols.map((c) => safeCell(c.get(r))));
  styleHeader(ws, cols.length);
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  for (const c of cols) dictionary.push([name, c.multi ? `${c.header} [multi-select]` : c.header, c.description]);
  return ws;
}

function styleHeader(ws: ExcelJS.Worksheet, n: number) {
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: "FFFFFFFF" } };
  h.alignment = { vertical: "middle", wrapText: true };
  for (let i = 1; i <= n; i++) {
    h.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0C5B60" } };
  }
}

function addKeyValueSheet(wb: ExcelJS.Workbook, name: string, rows: (string | number)[][], widths = [42, 110]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = widths.map((w, i) => ({ key: `c${i}`, width: w }));
  for (const r of rows) {
    const row = ws.addRow(r.map((v) => safeCell(v)));
    row.alignment = { wrapText: true, vertical: "top" };
  }
  styleHeader(ws, widths.length);
  return ws;
}

function filterText(f: DashboardFilter): string {
  return [
    `Version: ${f.version}`,
    `Dates (Asia/Amman): ${f.from ?? "any"} to ${f.to ?? "any"}`,
    `Recruitment source: ${f.source ?? "all"}`,
    `Product: ${f.product ?? "all"}`,
    `Buying purpose: ${f.purpose ?? "all"}`,
    `Internal test records: ${f.includeInternal ? "INCLUDED (founder chose to include them)" : "excluded"}`,
  ].join("\n");
}

function readMe(ctx: Ctx, kind: ExportKind, counts: [string, number][]): (string | number)[][] {
  const { cfg, dashboard: d } = ctx;
  const rows: (string | number)[][] = [["Item", "Details"]];
  const title =
    kind === "academic"
      ? "Anonymised research workbook (suitable for academic submission after your own review)"
      : kind === "contact"
        ? "CONFIDENTIAL founder-only contact export: contains email addresses. Do not share or submit."
        : "CONFIDENTIAL founder-only free-text review: contains everything visitors typed. Review and redact before quoting anything.";
  rows.push(["Workbook", title]);
  rows.push(["Exported at (UTC)", ctx.now.toISOString()]);
  rows.push(["Exported at (Asia/Amman)", ammanTime(ctx.now.toISOString())]);
  rows.push(["Filters", filterText(ctx.filter)]);
  rows.push(["Experiment", `${cfg.experimentId}, version ${cfg.version}. First published: ${d.versionInfo.firstPublishedAt ? ammanTime(d.versionInfo.firstPublishedAt) + " (Amman)" : "no data recorded yet"}. Snapshot hash: ${d.versionInfo.snapshotHash ?? "n/a"}.`]);
  if (d.versionInfo.configChangedWarning) {
    rows.push(["WARNING", `The ${cfg.version} configuration was changed after it was first published. Compare the snapshot stored in the database; later visitors may have seen different content under the same version label.`]);
  }
  rows.push(["Headline shown", cfg.headline]);
  rows.push(["Test prices shown", cfg.products.map((p) => `${p.label}: ${p.prices.map((r) => `${r.sizeLabel} ${r.min === r.max ? r.min : `${r.min}–${r.max}`} ${cfg.currency}`).join(", ")}`).join("; ") + "; Other: price to be discussed"]);
  rows.push(["Price disclosure shown", cfg.priceDisclosure]);
  rows.push(["Production estimate shown", cfg.productionEstimate ? `${cfg.productionEstimate.text} (basis: ${cfg.productionEstimate.basis})` : "None shown in this version."]);
  rows.push(["Record counts", counts.map(([k, v]) => `${k}: ${v}`).join("\n")]);
  rows.push(["Measured population", "Visitors who confirmed they are 18+ and agreed to step-by-step measurement. Visitor counts are unique random browser IDs, not guaranteed unique people (one person on two devices or browsers counts twice; clearing storage creates a new ID)."]);
  rows.push(["Unmeasured visitors", "Visitors who declined measurement are recorded only if they pressed a save or quote-request button. Their records have no visitor ID and are excluded from visitor-based rates."]);
  rows.push(["Under-18 visitors", "No answers or contact details are recorded for visitors who say they are under 18."]);
  for (const r of d.rates) rows.push([`Metric: ${r.label}`, `${r.definition} Current value: ${r.numerator} / ${r.denominator} (${pct(r.numerator, r.denominator)}).`]);
  rows.push(["Distributions", "Product, purpose, option and answer counts are per session (one response record per session) unless a column says 'unique measured visitors'. Blank, 'Not sure', 'Prefer not to say' and 'No preference' are kept as separate values."]);
  rows.push(["Inactivity rule", `A session with no recorded activity for ${INACTIVITY_MINUTES} minutes and no saved answers, saved finish or saved quote request is 'apparently unfinished'. Newer sessions are 'active or recent'. The last step reached is NOT a reason for leaving; leaving a page is never counted as rejecting a price.`]);
  rows.push(["Interest, not sales", "Product selections and quote requests are interest signals. No payment was taken and nothing was ordered."]);
  rows.push(["Sample size", "Small samples cannot show statistical significance or demand. No significance testing is done in this workbook."]);
  rows.push(["Tracking limitations", "Step events are best-effort (sent in the background and deduplicated); some may be missing if a visitor closes the page quickly or is offline. Saved answers and quote requests are confirmed by the server before the visitor sees a success message. Browser storage is used only to resume a visit in the same tab."]);
  rows.push(["Recruitment source", "Taken only from the link's utm_source (instagram, whatsapp, classmates, direct; other values = 'other'; none = 'unknown'). It is a recruitment label, not a classification of the visitor. original_source = first source seen for that browser ID; session_source = this visit's link."]);
  rows.push(["Times", "Each time column is given in UTC (ISO 8601) and in Asia/Amman local time (UTC+3 all year)."]);
  rows.push(["Multi-select fields", "Columns marked [multi-select] list several answers separated by '; '."]);
  rows.push(["Formula safety", "Any text starting with = + - @ is prefixed with an apostrophe so spreadsheet programs show it as text."]);
  if (kind === "academic") {
    rows.push(["Anonymisation", "IDs are pseudonyms (S- session, V- visitor, Q- request) created with a secret key, so they are stable across exports but cannot be matched to the contact export. Emails, request references and all free text are excluded; text fields are shown only as 'has text: yes/no'."]);
  }
  rows.push(["Internal checks", "Records the founder marked as internal tests are excluded unless the filter above says they are included."]);
  return rows;
}

function summarySheet(ctx: Ctx): (string | number)[][] {
  const d = ctx.dashboard;
  const out: (string | number)[][] = [["Section", "Measure", "Count", "Denominator", "Percent", "Note"]];
  const t = d.totals;
  out.push(["Totals", "Sessions in filter", t.sessions, "", "", ""]);
  out.push(["Totals", "Measured sessions", t.measuredSessions, "", "", ""]);
  out.push(["Totals", "Unique measured visitors (browser IDs)", t.uniqueVisitors, "", "", "Not guaranteed unique people"]);
  out.push(["Totals", "Eligible measured landing visitors", t.eligibleMeasuredVisitors, "", "", "Denominator for visitor-based rates"]);
  out.push(["Totals", "Sessions with saved answers", t.savedResponses, "", "", ""]);
  out.push(["Totals", "Saved quote requests (all)", t.quoteRequests, "", "", "Includes requests without a measured visitor"]);
  out.push(["Totals", "Saved quote requests not linked to a measured visitor", t.quoteRequestsUnlinked, "", "", "Not used in conversion rates"]);
  out.push(["Totals", "Internal test sessions excluded", t.internalExcluded, "", "", ""]);
  for (const r of d.rates) out.push(["Rates", r.label, r.numerator, r.denominator, pct(r.numerator, r.denominator), r.definition]);
  const rowsOf = (section: string, rows: Row[]) => rows.forEach((r) => out.push([section, r.label, r.count, r.denominator, pct(r.count, r.denominator), r.note ?? ""]));
  rowsOf("First choice (initial, before prices)", d.firstChoice);
  rowsOf("Second choice (initial, optional)", d.secondChoice);
  rowsOf("Other and None", d.otherNone);
  rowsOf("Buying purpose", d.purpose);
  rowsOf("Bag/scarf funnel", d.bagScarfFunnel);
  rowsOf("Preview feedback (only visitors shown a preview)", d.previewFeedback);
  rowsOf("Production waiting time (preference)", d.waitTime);
  rowsOf("Purchase priorities", d.priorities);
  rowsOf("Stop reasons (Finish for now)", d.stopReasons);
  rowsOf("Gender (optional)", d.gender);
  rowsOf("Age group (optional)", d.age);
  rowsOf("Session status", d.statuses);
  rowsOf("Apparently unfinished: last step reached", d.unfinishedByStep);
  for (const table of [d.priceActions, d.conceptFlow, d.quotesByProduct, d.sources]) {
    out.push([table.title, table.columns.join(" | "), "", "", "", table.description ?? ""]);
    for (const r of table.rows) out.push([table.title, r.join(" | "), "", "", "", ""]);
  }
  return out;
}

export function buildContext(data: ResearchData, cfg: ExperimentVersionConfig, filter: DashboardFilter, secret: string, now = new Date()): Ctx {
  const journeys = filterJourneys(buildJourneys(data, now), filter);
  const sessionsById = new Map(data.sessions.map((s) => [s.session_id, s]));
  const quotes = filterQuotes(data.quotes, journeys, sessionsById, filter);
  return { cfg, data, filter, journeys, quotes, dashboard: computeDashboard(data, cfg, filter, now), secret, now };
}

export async function buildWorkbook(kind: ExportKind, ctx: Ctx): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KhiyootLoop research export";
  wb.created = ctx.now;
  const dict: (string | number)[][] = [["Sheet", "Column", "Meaning"]];
  const { cfg } = ctx;
  const S = (id: string | null | undefined) => (kind === "academic" ? pseudo(ctx, "S", id) : (id ?? ""));
  const V = (id: string | null | undefined) => (kind === "academic" ? pseudo(ctx, "V", id) : (id ?? ""));
  const sheetsAfterReadMe: (() => [string, number])[] = [];
  const readMeSheet = wb.addWorksheet("Read_Me");

  if (kind === "contact") {
    sheetsAfterReadMe.push(() => {
      const rows = ctx.quotes;
      addSheet<QuoteRow>(wb, "Contact_Requests", [
        { header: "Request reference", width: 18, description: "Reference shown to the visitor.", get: (q) => q.reference },
        { header: "Saved at (UTC)", width: 24, description: "Server time the request was saved.", get: (q) => q.created_at },
        { header: "Saved at (Asia/Amman)", width: 20, description: "Same time in Amman.", get: (q) => ammanTime(q.created_at) },
        { header: "Email", width: 30, description: "Email the visitor typed for this request only.", get: (q) => q.email },
        { header: "Permission given", width: 12, description: "Visitor ticked the (unticked by default) permission box.", get: (q) => yes(q.contact_permission) },
        { header: "Permission text", width: 60, description: "Exact permission wording shown.", get: (q) => q.permission_text },
        { header: "Privacy notice version", width: 20, description: "Privacy notice version shown.", get: (q) => q.privacy_notice_version },
        { header: "Product", width: 14, description: "Requested product.", get: (q) => labelOf(cfg, q.product) },
        { header: "Size", width: 10, description: "Requested size id (blank if none).", get: (q) => q.size },
        { header: "Estimate shown", width: 24, description: "Estimated price text shown with the request.", get: (q) => q.price_text },
        { header: "Selected design", width: 80, description: "Design summary built by the server (includes tag text and typed descriptions).", get: (q) => JSON.stringify(q.selection) },
        { header: "Follow-up status", width: 14, description: "new / contacted / quoted / closed (set by the founder).", get: (q) => q.follow_up_status },
        { header: "Internal test", width: 10, description: "Marked by the founder as an internal check.", get: (q) => yes(q.is_internal_test) },
        { header: "Version", width: 8, description: "Experiment version shown.", get: (q) => q.version },
      ], rows, dict);
      return ["Contact_Requests", rows.length];
    });
  } else if (kind === "freetext") {
    sheetsAfterReadMe.push(() => {
      type T = { session: string; product: string; field: string; text: string; at: string };
      const rows: T[] = [];
      for (const j of ctx.journeys) {
        const r = j.response;
        if (!r) continue;
        const push = (field: string, text: string | null) => text && rows.push({ session: pseudo(ctx, "S", j.session.session_id), product: labelOf(cfg, r.current_product), field, text, at: r.updated_at });
        push("'Other' product description", r.other_text);
        push("'None of these' feedback", r.none_feedback_text);
        push("Stop reason: other", r.stop_other_text);
        push("Desired features (concept/other)", r.concept_features_text);
        push("Still unclear about finished product", r.preview_unclear_text);
        push("Priority: other", r.priorities_other_text);
        push("Gender self-description", r.gender_self_text);
        push("Tag text", r.tag_text);
      }
      addSheet<T>(wb, "Free_Text_Review", [
        { header: "Session (pseudonym)", width: 18, description: "Same pseudonym as in the anonymised workbook.", get: (t) => t.session },
        { header: "Product", width: 14, description: "Product being explored.", get: (t) => t.product },
        { header: "Field", width: 34, description: "Which question the text answers.", get: (t) => t.field },
        { header: "Text as typed", width: 80, description: "Exactly what the visitor typed. May contain personal details: review and redact before sharing.", get: (t) => t.text },
        { header: "Redacted version to share", width: 60, description: "Left empty for you to fill in after review.", get: () => "" },
        { header: "Approved to quote (yes/no)", width: 16, description: "Left empty for you to fill in.", get: () => "" },
        { header: "Saved at (Asia/Amman)", width: 20, description: "Last update of this response (Amman).", get: (t) => ammanTime(t.at) },
      ], rows, dict);
      return ["Free_Text_Review", rows.length];
    });
  } else {
    sheetsAfterReadMe.push(() => {
      const log = ctx.data.log.filter((l) => l.version === cfg.version || ctx.filter.version === l.version);
      addSheet(wb, "Experiment_Log", [
        { header: "Version", width: 8, description: "Experiment version.", get: (l) => l.version },
        { header: "Hypothesis", width: 50, description: "Entered by the founder.", get: (l) => l.hypothesis },
        { header: "Planned audience / recruitment", width: 40, description: "Entered by the founder.", get: (l) => l.planned_audience },
        { header: "Metric", width: 30, description: "Entered by the founder.", get: (l) => l.metric },
        { header: "Denominator", width: 30, description: "Entered by the founder.", get: (l) => l.denominator },
        { header: "Success criterion", width: 40, description: "Entered by the founder; never filled in automatically.", get: (l) => l.success_criterion },
        { header: "Criterion recorded at (Amman)", width: 22, description: "When the criterion was last written (server time).", get: (l) => ammanTime(l.criterion_recorded_at) },
        { header: "Criterion recorded before start date", width: 18, description: "yes / no / blank if dates are missing.", get: (l) => (l.criterion_recorded_at && l.start_date ? yes(criterionBeforeStart(l.criterion_recorded_at, l.start_date)) : "") },
        { header: "Start date", width: 12, description: "Entered by the founder.", get: (l) => l.start_date },
        { header: "End date", width: 12, description: "Entered by the founder.", get: (l) => l.end_date },
        { header: "Results notes", width: 50, description: "Entered by the founder.", get: (l) => l.results_notes },
        { header: "Learning", width: 50, description: "Entered by the founder.", get: (l) => l.learning },
        { header: "Decision", width: 40, description: "Entered by the founder.", get: (l) => l.decision },
        { header: "Changes for next version", width: 50, description: "Entered by the founder.", get: (l) => l.next_changes },
      ], log, dict);
      return ["Experiment_Log", log.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = summarySheet(ctx);
      addKeyValueSheet(wb, "Summary", rows, [36, 60, 10, 12, 10, 60]);
      dict.push(["Summary", "All columns", "Counts with denominators and percentages; see Read_Me for definitions."]);
      return ["Summary", rows.length - 1];
    });
    sheetsAfterReadMe.push(() => {
      addSheet<Journey>(wb, "Visitor_Journeys", [
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym (one row per session).", get: (j) => S(j.session.session_id) },
        { header: "Visitor ID", width: 18, description: "Anonymous browser pseudonym; blank if measurement was declined.", get: (j) => V(j.session.visitor_id) },
        { header: "Version", width: 8, description: "Experiment version shown.", get: (j) => j.session.version },
        { header: "Measured", width: 10, description: "Visitor agreed to step-by-step measurement.", get: (j) => yes(j.session.measured) },
        { header: "Original source", width: 12, description: "First recruitment label for this browser ID.", get: (j) => j.session.original_source },
        { header: "Session source", width: 12, description: "Recruitment label from this visit's link.", get: (j) => j.session.session_source },
        { header: "UTM campaign", width: 16, description: "utm_campaign (validated).", get: (j) => j.session.utm_campaign },
        { header: "UTM medium", width: 12, description: "utm_medium (validated).", get: (j) => j.session.utm_medium },
        { header: "Referrer host", width: 20, description: "Referring site host only (no path).", get: (j) => j.session.referrer_host },
        { header: "Device class", width: 10, description: "phone / tablet / desktop from screen width only.", get: (j) => j.session.device_class },
        { header: "First activity (UTC)", width: 24, description: "Earliest recorded time.", get: (j) => j.firstActivity },
        { header: "First activity (Amman)", width: 20, description: "Same in Amman time.", get: (j) => ammanTime(j.firstActivity) },
        { header: "Last activity (UTC)", width: 24, description: "Latest recorded time.", get: (j) => j.lastActivity },
        { header: "Last activity (Amman)", width: 20, description: "Same in Amman time.", get: (j) => ammanTime(j.lastActivity) },
        { header: "Steps reached", width: 40, description: "Steps recorded (measured sessions only).", get: (j) => multi(j.stepsReached), multi: true },
        { header: "Last step reached", width: 14, description: "Furthest step recorded.", get: (j) => j.furthestStep },
        { header: "Status", width: 22, description: `completed / active_or_recent / apparently_unfinished (${INACTIVITY_MINUTES}-minute rule).`, get: (j) => j.status },
        { header: "Initial first choice", width: 14, description: "Frozen choice before any price was shown.", get: (j) => labelOf(cfg, j.response?.initial_first_choice) },
        { header: "Initial second choice", width: 14, description: "Optional, frozen.", get: (j) => labelOf(cfg, j.response?.initial_second_choice) },
        { header: "Buying purpose", width: 12, description: "myself / gift / exploring.", get: (j) => j.response?.buying_purpose },
        { header: "Products priced", width: 30, description: "Products whose estimates were shown, in order.", get: (j) => multi(j.response?.products_priced?.map((p) => labelOf(cfg, p))), multi: true },
        { header: "Last price action", width: 12, description: "continue / switch / finish (latest).", get: (j) => j.response?.price_action },
        { header: "Final product", width: 14, description: "Product being explored at the end.", get: (j) => labelOf(cfg, j.response?.current_product) },
        { header: "Final size", width: 10, description: "Size id for bag/scarf.", get: (j) => j.response?.final_size },
        { header: "Customization started", width: 24, description: "Products where customization started.", get: (j) => multi(j.customizationStarted.map((p) => labelOf(cfg, p))), multi: true },
        { header: "Preferred ready-designed", width: 12, description: "Chose 'I would prefer a ready-designed piece'.", get: (j) => yes(j.response?.ready_designed) },
        { header: "Options confirmed", width: 12, description: "Pressed Confirm on bag/scarf options.", get: (j) => yes(j.response?.options_confirmed) },
        { header: "Preview viewed", width: 10, description: "A preview rendered and was visible.", get: (j) => yes(j.previewViewed) },
        { header: "Preview errors", width: 10, description: "Preview failures recorded.", get: (j) => j.previewErrors },
        { header: "Outcome", width: 18, description: "in_progress / finished_none / finished_early / preferences_saved / quote_requested.", get: (j) => j.outcome },
        { header: "Saved quote request", width: 10, description: "A quote request was saved in this session.", get: (j) => yes(j.quotes.length > 0) },
        { header: "Internal test", width: 10, description: "Marked by the founder as an internal check.", get: (j) => yes(j.session.is_internal_test) },
      ], ctx.journeys, dict);
      return ["Visitor_Journeys", ctx.journeys.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = ctx.journeys.filter((j) => j.response);
      addSheet<Journey>(wb, "Product_Preferences", [
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (j) => S(j.session.session_id) },
        { header: "Version", width: 8, description: "Experiment version.", get: (j) => j.session.version },
        { header: "Card order shown", width: 44, description: "Randomised order of the six named products (Other and None always last).", get: (j) => multi(j.session.card_order.map((p) => labelOf(cfg, p))), multi: true },
        { header: "Position of first choice", width: 10, description: "1–6 in the card order; 7 = Other; 8 = None.", get: (j) => { const f = j.response!.initial_first_choice; if (!f) return ""; if (f === "other") return 7; if (f === "none") return 8; return j.session.card_order.indexOf(f) + 1; } },
        { header: "Initial first choice", width: 14, description: "Before prices; frozen.", get: (j) => labelOf(cfg, j.response!.initial_first_choice) },
        { header: "Initial second choice", width: 14, description: "Optional; blank = no second choice.", get: (j) => labelOf(cfg, j.response!.initial_second_choice) },
        { header: "Initial recorded at (UTC)", width: 24, description: "When the initial choice was first saved.", get: (j) => j.response!.initial_recorded_at },
        { header: "'Other' has description", width: 12, description: "Text is only in the restricted free-text export.", get: (j) => yes(Boolean(j.response!.other_text)) },
        { header: "'None' has feedback", width: 12, description: "Text is only in the restricted free-text export.", get: (j) => yes(Boolean(j.response!.none_feedback_text)) },
        { header: "Buying purpose", width: 12, description: "myself / gift / exploring / blank.", get: (j) => j.response!.buying_purpose },
        { header: "Products priced (in order)", width: 30, description: "After the initial choice.", get: (j) => multi(j.response!.products_priced.map((p) => labelOf(cfg, p))), multi: true },
        { header: "Product after prices", width: 14, description: "Final product explored.", get: (j) => labelOf(cfg, j.response!.current_product) },
        { header: "Changed product after prices", width: 12, description: "Final product differs from the initial first choice.", get: (j) => yes(Boolean(j.response!.initial_first_choice && j.response!.current_product && j.response!.initial_first_choice !== j.response!.current_product)) },
      ], rows, dict);
      return ["Product_Preferences", rows.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = ctx.journeys.flatMap((j) => j.exposures.map((e) => ({ j, e })));
      addSheet(wb, "Price_Exposures", [
        { header: "Exposure ID", width: 38, description: "Random ID of this price display.", get: (x) => x.e.exposure_id },
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (x) => S(x.j.session.session_id) },
        { header: "Version", width: 8, description: "Experiment version.", get: (x) => x.e.version },
        { header: "Order in session", width: 8, description: "1 = first price shown in this session.", get: (x) => x.e.sequence },
        { header: "Context", width: 16, description: "first_price_view / after_switch / repeat_view.", get: (x) => x.e.context },
        { header: "Product", width: 12, description: "Product.", get: (x) => labelOf(cfg, x.e.product) },
        { header: "Size", width: 10, description: "Size label shown.", get: (x) => x.e.size_label },
        { header: "Minimum price", width: 10, description: "Lower bound shown (blank = to be discussed).", get: (x) => x.e.min_price },
        { header: "Maximum price", width: 10, description: "Upper bound shown.", get: (x) => x.e.max_price },
        { header: "Currency", width: 8, description: "Always JOD.", get: (x) => x.e.currency },
        { header: "Price text shown", width: 20, description: "Exact text.", get: (x) => x.e.price_text },
        { header: "Disclosure version", width: 18, description: "Disclosure text version.", get: (x) => x.e.disclosure_version },
        { header: "Production estimate shown", width: 20, description: "Blank = none shown.", get: (x) => x.e.production_estimate_shown },
        { header: "Recorded at (UTC)", width: 24, description: "Server time.", get: (x) => x.e.recorded_at },
        { header: "Recorded at (Amman)", width: 20, description: "Amman time.", get: (x) => ammanTime(x.e.recorded_at) },
      ], rows, dict);
      return ["Price_Exposures", rows.length];
    });
    sheetsAfterReadMe.push(() => {
      type O = { j: Journey; kind: string; field: string; value: string; source: string; confirmed: string };
      const rows: O[] = [];
      for (const j of ctx.journeys) {
        const r = j.response;
        if (!r) continue;
        if (r.options && !r.ready_designed) {
          for (const [field, v] of Object.entries(r.options)) rows.push({ j, kind: "bag/scarf option", field, value: v.value, source: v.source, confirmed: yes(r.options_confirmed) });
          if (r.tag_text) rows.push({ j, kind: "bag/scarf option", field: "tag_text", value: "(text entered; see restricted export)", source: "selected", confirmed: yes(r.options_confirmed) });
        }
        if (r.ready_designed) rows.push({ j, kind: "bag/scarf option", field: "ready_designed", value: "prefers a ready-designed piece", source: "selected", confirmed: "" });
        if (r.concept_answers) for (const [q, a] of Object.entries(r.concept_answers)) rows.push({ j, kind: "concept preference", field: q, value: a, source: "selected", confirmed: "" });
        if (r.concept_features_text) rows.push({ j, kind: "concept preference", field: "desired_features", value: "(text entered; see restricted export)", source: "selected", confirmed: "" });
      }
      addSheet<O>(wb, "Option_Selections", [
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (o) => S(o.j.session.session_id) },
        { header: "Version", width: 8, description: "Experiment version.", get: (o) => o.j.session.version },
        { header: "Product", width: 12, description: "Product the options belong to.", get: (o) => labelOf(cfg, o.j.response?.current_product) },
        { header: "Kind", width: 18, description: "bag/scarf option or concept preference.", get: (o) => o.kind },
        { header: "Option", width: 14, description: "Option or question id.", get: (o) => o.field },
        { header: "Value", width: 30, description: "Selected value id.", get: (o) => o.value },
        { header: "Source", width: 10, description: "selected = changed by the visitor; default = pre-selected and never changed.", get: (o) => o.source },
        { header: "Options confirmed", width: 10, description: "Visitor pressed Confirm (bag/scarf).", get: (o) => o.confirmed },
      ], rows, dict);
      return ["Option_Selections", rows.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = ctx.journeys.filter((j) => j.response);
      addSheet<Journey>(wb, "Feedback_Demographics", [
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (j) => S(j.session.session_id) },
        { header: "Version", width: 8, description: "Experiment version.", get: (j) => j.session.version },
        { header: "Preview shown", width: 10, description: "A preview was actually displayed.", get: (j) => yes(j.response!.preview_shown) },
        { header: "Preview helped decide", width: 34, description: "Only asked when a preview was shown.", get: (j) => multi(j.response!.preview_help), multi: true },
        { header: "Unclear text given", width: 10, description: "Text only in restricted export.", get: (j) => yes(Boolean(j.response!.preview_unclear_text)) },
        { header: "Longest acceptable production wait", width: 14, description: "Preference, not a promise. Blank = not answered.", get: (j) => j.response!.wait_time },
        { header: "Top priorities", width: 30, description: "Up to two.", get: (j) => multi(j.response!.priorities), multi: true },
        { header: "Priority 'other' text given", width: 10, description: "Text only in restricted export.", get: (j) => yes(Boolean(j.response!.priorities_other_text)) },
        { header: "Stop reasons", width: 34, description: "Only after 'Finish for now'.", get: (j) => multi(j.response!.stop_reasons), multi: true },
        { header: "Stop 'other' text given", width: 10, description: "Text only in restricted export.", get: (j) => yes(Boolean(j.response!.stop_other_text)) },
        { header: "Gender", width: 14, description: "Optional. Blank = not answered (distinct from prefer_not).", get: (j) => j.response!.gender },
        { header: "Self-description given", width: 10, description: "Text only in restricted export.", get: (j) => yes(Boolean(j.response!.gender_self_text)) },
        { header: "Age group", width: 10, description: "Optional. Blank = not answered.", get: (j) => j.response!.age_group },
        { header: "Outcome", width: 18, description: "See Visitor_Journeys.", get: (j) => j.response!.outcome },
      ], rows, dict);
      return ["Feedback_Demographics", rows.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = ctx.journeys.flatMap((j) => j.events);
      addSheet(wb, "Events", [
        { header: "Event ID", width: 38, description: "Random ID used for deduplication.", get: (e) => e.event_id },
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (e) => S(e.session_id) },
        { header: "Visitor ID", width: 18, description: "Anonymous browser pseudonym.", get: (e) => V(e.visitor_id) },
        { header: "Version", width: 8, description: "Experiment version.", get: (e) => e.version },
        { header: "Event", width: 26, description: "Event name.", get: (e) => e.event_name },
        { header: "Step", width: 14, description: "Step on screen when it happened.", get: (e) => e.step },
        { header: "Product", width: 10, description: "Product id.", get: (e) => e.product },
        { header: "Size", width: 8, description: "Size id.", get: (e) => e.size },
        { header: "Price exposure ID", width: 38, description: "Links to Price_Exposures.", get: (e) => e.price_exposure_id },
        { header: "Properties", width: 60, description: "Structured details (ids and flags only).", get: (e) => JSON.stringify(e.properties) },
        { header: "Session source", width: 12, description: "Recruitment label.", get: (e) => e.session_source },
        { header: "Server time (UTC)", width: 24, description: "When the server stored it.", get: (e) => e.server_ts },
        { header: "Server time (Amman)", width: 20, description: "Amman time.", get: (e) => ammanTime(e.server_ts) },
        { header: "App version", width: 14, description: "Build that recorded it.", get: (e) => e.app_version },
      ], rows, dict);
      return ["Events", rows.length];
    });
    sheetsAfterReadMe.push(() => {
      const rows = ctx.quotes;
      const sel = (q: QuoteRow) => {
        const { tagText, desiredFeatures, otherDescription, ...rest } = q.selection as Record<string, unknown>;
        return JSON.stringify({ ...rest, tagTextGiven: Boolean(tagText), desiredFeaturesGiven: Boolean(desiredFeatures), otherDescriptionGiven: Boolean(otherDescription) });
      };
      addSheet<QuoteRow>(wb, "Quote_Requests", [
        { header: "Request ID", width: 18, description: "Pseudonym (not the reference shown to the visitor).", get: (q) => pseudo(ctx, "Q", q.id) },
        { header: "Session ID", width: 18, description: "Anonymous session pseudonym.", get: (q) => S(q.session_id) },
        { header: "Visitor ID", width: 18, description: "Blank when measurement was declined.", get: (q) => V(q.visitor_id) },
        { header: "Linked to measured visitor", width: 12, description: "Counts toward visitor-based rates only if yes.", get: (q) => yes(q.measured) },
        { header: "Version", width: 8, description: "Experiment version.", get: (q) => q.version },
        { header: "Product", width: 12, description: "Requested product.", get: (q) => labelOf(cfg, q.product) },
        { header: "Size", width: 10, description: "Size id.", get: (q) => q.size },
        { header: "Estimate shown", width: 22, description: "Estimated price text.", get: (q) => q.price_text },
        { header: "Minimum price", width: 10, description: "Lower bound.", get: (q) => q.price_min },
        { header: "Maximum price", width: 10, description: "Upper bound.", get: (q) => q.price_max },
        { header: "Currency", width: 8, description: "JOD.", get: (q) => q.currency },
        { header: "Selection (no free text)", width: 70, description: "Selected options; typed text replaced by yes/no flags.", get: sel },
        { header: "Saved at (UTC)", width: 24, description: "Server time.", get: (q) => q.created_at },
        { header: "Saved at (Amman)", width: 20, description: "Amman time.", get: (q) => ammanTime(q.created_at) },
        { header: "Internal test", width: 10, description: "Founder-marked internal check.", get: (q) => yes(q.is_internal_test) },
      ], rows, dict);
      return ["Quote_Requests", rows.length];
    });
  }

  const counts: [string, number][] = sheetsAfterReadMe.map((f) => f());
  // Read_Me first (already created), Data_Dictionary last.
  const rm = readMe(ctx, kind, counts);
  readMeSheet.columns = [{ key: "a", width: 34 }, { key: "b", width: 120 }];
  for (const r of rm) readMeSheet.addRow(r.map((v) => safeCell(v))).alignment = { wrapText: true, vertical: "top" };
  styleHeader(readMeSheet, 2);
  readMeSheet.views = [{ state: "frozen", ySplit: 1 }];
  addKeyValueSheet(wb, "Data_Dictionary", dict, [24, 34, 90]);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf as ArrayBuffer);
}

export function exportFileName(kind: ExportKind, filter: DashboardFilter, now: Date): string {
  const stamp = ammanTime(now.toISOString()).replace(/[/: ]/g, "").slice(0, 12);
  const label = kind === "academic" ? "anonymised" : kind === "contact" ? "CONTACTS-confidential" : "FREE-TEXT-confidential";
  return `khiyootloop-discover-${filter.version}-${label}-${stamp}.xlsx`;
}
