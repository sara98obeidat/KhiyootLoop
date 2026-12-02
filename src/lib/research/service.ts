import { z } from "zod";
import { PRODUCTS, TAG_MATERIALS, findOption } from "@/config/catalog";
import {
  EXPERIMENT_ID,
  OTHER_PRICE_TEXT,
  formatPriceRange,
  productEntry,
  priceRow,
  type ExperimentVersionConfig,
} from "@/config/experiment";
import { canonicalJson, sha256Hex } from "@/lib/security";
import { versionHash, versionSnapshot } from "./snapshot";
import type { ResearchWriter } from "./store";
import type { NewExposure, NewSession, QuoteRow, ResponsePatch } from "./types";
import {
  EventSchema,
  ExposureSchema,
  ResponseSchema,
  SessionSchema,
  checkResponse,
  resolveVersion,
  sessionSourceOf,
  type ExposureInput,
  type ResponseInput,
  type SessionInput,
} from "./validation";

export const DISCOVER_RATE_LIMITS = {
  track: { windowSeconds: 600, max: 400 },
  submit: { windowSeconds: 600, max: 40 },
  quote: { windowSeconds: 600, max: 12 },
  quoteGlobal: { windowSeconds: 3600, max: 300 },
};

export interface DiscoverDeps {
  writer: ResearchWriter;
  rateLimit: (bucket: string, windowSeconds: number, max: number) => Promise<boolean>;
  /** Anonymised client key for rate limiting (never stored with research data). */
  clientKey: string;
  appVersion: string | null;
  now?: () => Date;
}

export type DiscoverResult = { status: number; body: Record<string, unknown> & { ok: boolean } };

const ok = (status: number, body: Record<string, unknown> = {}): DiscoverResult => ({ status, body: { ok: true, ...body } });
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): DiscoverResult => ({
  status,
  body: { ok: false, code, message, ...extra },
});

const verified = new Map<string, "ok" | "mismatch">();

/** Records the version snapshot once per server process; logs (but does not block) a changed published version. */
async function ensureVersion(cfg: ExperimentVersionConfig, deps: DiscoverDeps, sessionId: string) {
  const key = `${cfg.experimentId}|${cfg.version}`;
  if (verified.get(key) === "ok") return;
  const hash = versionHash(cfg);
  const result = await deps.writer.ensureVersion(cfg.experimentId, cfg.version, hash, versionSnapshot(cfg));
  verified.set(key, result);
  if (result === "mismatch") {
    await deps.writer.logError({
      session_id: sessionId,
      experiment_id: cfg.experimentId,
      version: cfg.version,
      origin: "server",
      code: "published_version_changed",
      step: null,
      detail: `The ${cfg.version} configuration differs from its first published snapshot. Create a new version instead of editing ${cfg.version}.`,
    });
  }
}

/** For tests. */
export function resetVersionCache() {
  verified.clear();
}

function sessionRow(s: SessionInput, cfg: ExperimentVersionConfig, deps: DiscoverDeps): NewSession {
  const now = (deps.now?.() ?? new Date()).toISOString();
  return {
    session_id: s.sessionId,
    visitor_id: s.measured ? s.visitorId : null,
    experiment_id: cfg.experimentId,
    version: cfg.version,
    measured: s.measured,
    original_source: s.originalSource,
    session_source: sessionSourceOf(s),
    utm_source: s.utm.source,
    utm_medium: s.utm.medium,
    utm_campaign: s.utm.campaign,
    utm_content: s.utm.content,
    referrer_host: s.referrerHost,
    device_class: s.deviceClass,
    card_order: s.cardOrder,
    app_version: deps.appVersion,
    last_activity_at: now,
  };
}

/** The price shown is always computed here from the versioned configuration. */
export function exposureRow(e: ExposureInput, s: SessionInput, cfg: ExperimentVersionConfig): NewExposure | null {
  let sizeLabel: string;
  let min: number | null = null;
  let max: number | null = null;
  let text: string;
  if (e.product === "other") {
    if (e.size !== "to_discuss") return null;
    sizeLabel = "Other";
    text = OTHER_PRICE_TEXT;
  } else {
    const row = priceRow(cfg, e.product, e.size);
    if (!row) return null;
    sizeLabel = row.sizeLabel;
    min = row.min;
    max = row.max;
    text = formatPriceRange(row, cfg.currency);
  }
  return {
    exposure_id: e.exposureId,
    session_id: s.sessionId,
    visitor_id: s.measured ? s.visitorId : null,
    experiment_id: cfg.experimentId,
    version: cfg.version,
    product: e.product,
    size: e.size,
    size_label: sizeLabel,
    min_price: min,
    max_price: max,
    currency: cfg.currency,
    price_text: text,
    disclosure_version: cfg.priceDisclosureVersion,
    disclosure_text: cfg.priceDisclosure,
    production_estimate_shown: cfg.productionEstimate ? `${cfg.productionEstimate.text} (basis: ${cfg.productionEstimate.basis})` : null,
    context: e.context,
    sequence: e.sequence,
    client_shown_at: e.shownAt ?? null,
  };
}

export function responsePatch(r: ResponseInput, s: SessionInput, cfg: ExperimentVersionConfig, now: string): ResponsePatch {
  const p: ResponsePatch = {
    session_id: s.sessionId,
    experiment_id: cfg.experimentId,
    version: cfg.version,
    measured: s.measured,
    visitor_id: s.measured ? s.visitorId : null,
  };
  const set = <K extends keyof ResponsePatch>(k: K, v: ResponsePatch[K] | undefined) => {
    if (v !== undefined) p[k] = v;
  };
  if (r.initialFirstChoice !== undefined) {
    set("initial_first_choice", r.initialFirstChoice);
    set("initial_second_choice", r.initialSecondChoice ?? null);
    if (r.initialFirstChoice) set("initial_recorded_at", now);
  }
  set("other_text", r.otherText);
  set("buying_purpose", r.buyingPurpose);
  set("current_product", r.currentProduct);
  set("final_size", r.finalSize);
  set("products_priced", r.productsPriced);
  set("price_action", r.priceAction);
  set("stop_reasons", r.stopReasons);
  set("stop_other_text", r.stopOtherText);
  set("none_feedback_text", r.noneFeedbackText);
  set("ready_designed", r.readyDesigned);
  set("options", r.options as ResponsePatch["options"]);
  set("options_confirmed", r.optionsConfirmed);
  if (r.tagText !== undefined) set("tag_text", r.tagText ? r.tagText.normalize("NFC") : null);
  set("concept_answers", r.conceptAnswers);
  set("concept_features_text", r.conceptFeaturesText);
  set("preview_shown", r.previewShown);
  set("preview_help", r.previewHelp);
  set("preview_unclear_text", r.previewUnclearText);
  set("wait_time", r.waitTime);
  set("priorities", r.priorities);
  set("priorities_other_text", r.prioritiesOtherText);
  set("gender", r.gender);
  set("gender_self_text", r.gender === "self_describe" ? r.genderSelfText : r.gender !== undefined ? null : undefined);
  set("age_group", r.ageGroup);
  return p;
}

function firstIssue(e: z.ZodError) {
  const i = e.issues[0];
  return i ? `${i.path.join(".") || "request"}: ${i.message}` : "invalid";
}

interface Common {
  session: SessionInput;
  cfg: ExperimentVersionConfig;
  exposures: NewExposure[];
  response?: ResponseInput;
}

function parseCommon(body: Record<string, unknown>): { ok: true; value: Common } | { ok: false; result: DiscoverResult } {
  const s = SessionSchema.safeParse(body.session);
  if (!s.success) return { ok: false, result: fail(400, "invalid_session", "The page session is invalid. Please reload the page.", { detail: firstIssue(s.error) }) };
  const cfg = resolveVersion(s.data.version);
  if (!cfg || cfg.experimentId !== EXPERIMENT_ID) {
    return { ok: false, result: fail(409, "version_unknown", "This version of the page is no longer available. Please reload the page.") };
  }
  const ex = z.array(ExposureSchema).max(40).safeParse(body.exposures ?? []);
  if (!ex.success) return { ok: false, result: fail(400, "invalid_exposures", "Invalid price records.", { detail: firstIssue(ex.error) }) };
  const exposures: NewExposure[] = [];
  for (const e of ex.data) {
    const row = exposureRow(e, s.data, cfg);
    if (!row) return { ok: false, result: fail(400, "invalid_exposures", "Unknown product or size in price records.") };
    exposures.push(row);
  }
  let response: ResponseInput | undefined;
  if (body.response !== undefined && body.response !== null) {
    const r = ResponseSchema.safeParse(body.response);
    if (!r.success) return { ok: false, result: fail(400, "invalid_answers", "Some answers are invalid.", { detail: firstIssue(r.error) }) };
    const problems = checkResponse(r.data, cfg);
    if (problems.length) return { ok: false, result: fail(422, "invalid_answers", problems[0], { problems }) };
    response = r.data;
  }
  return { ok: true, value: { session: s.data, cfg, exposures, response } };
}

async function limited(deps: DiscoverDeps, kind: keyof typeof DISCOVER_RATE_LIMITS) {
  const l = DISCOVER_RATE_LIMITS[kind];
  return !(await deps.rateLimit(`discover-${kind}:${deps.clientKey}`, l.windowSeconds, l.max));
}

/**
 * Best-effort step tracking. Only accepted when the visitor agreed to
 * measurement; otherwise nothing is stored.
 */
export async function handleTrack(raw: unknown, deps: DiscoverDeps): Promise<DiscoverResult> {
  if (typeof raw !== "object" || raw === null) return fail(400, "bad_request", "Invalid request.");
  const body = raw as Record<string, unknown>;
  const common = parseCommon(body);
  if (!common.ok) return common.result;
  const { session, cfg, exposures, response } = common.value;
  if (!session.measured || !session.visitorId) return fail(403, "not_measured", "Step tracking is off for this visit.");
  const events = z.array(EventSchema).max(40).safeParse(body.events ?? []);
  if (!events.success) return fail(400, "invalid_events", "Invalid events.", { detail: firstIssue(events.error) });
  if (await limited(deps, "track")) return fail(429, "rate_limited", "Too many requests.");

  await ensureVersion(cfg, deps, session.sessionId);
  const now = (deps.now?.() ?? new Date()).toISOString();
  await deps.writer.upsertSession(sessionRow(session, cfg, deps));
  await deps.writer.insertExposures(exposures);
  await deps.writer.insertEvents(
    events.data.map((e) => ({
      event_id: e.eventId,
      session_id: session.sessionId,
      visitor_id: session.visitorId,
      experiment_id: cfg.experimentId,
      version: cfg.version,
      event_name: e.name,
      step: e.step ?? null,
      route: "/discover",
      product: e.product ?? null,
      size: e.size ?? null,
      price_exposure_id: e.priceExposureId ?? null,
      properties: e.props ?? {},
      session_source: sessionSourceOf(session),
      client_sent_at: e.at ?? null,
      app_version: deps.appVersion,
    })),
  );
  if (response) await deps.writer.upsertResponse(responsePatch(response, session, cfg, now));
  return ok(200, { accepted: events.data.length });
}

const SubmitSchema = z.object({
  outcome: z.enum(["preferences_saved", "finished_early", "finished_none"]),
  website: z.string().max(200).optional(),
});

/** Explicit "save my answers" (with or without measurement consent). */
export async function handleSubmit(raw: unknown, deps: DiscoverDeps): Promise<DiscoverResult> {
  if (typeof raw !== "object" || raw === null) return fail(400, "bad_request", "Invalid request.");
  const body = raw as Record<string, unknown>;
  const extra = SubmitSchema.safeParse({ outcome: body.outcome, website: body.website });
  if (!extra.success) return fail(400, "bad_request", "Invalid request.");
  if (extra.data.website) return fail(400, "rejected", "This submission could not be accepted.");
  const common = parseCommon(body);
  if (!common.ok) return common.result;
  const { session, cfg, exposures, response } = common.value;
  if (!response) return fail(400, "invalid_answers", "Answers are missing.");
  if (await limited(deps, "submit")) return fail(429, "rate_limited", "Too many requests. Please wait a few minutes and try again.");

  await ensureVersion(cfg, deps, session.sessionId);
  const now = (deps.now?.() ?? new Date()).toISOString();
  await deps.writer.upsertSession(sessionRow(session, cfg, deps));
  await deps.writer.insertExposures(exposures);
  await deps.writer.upsertResponse({
    ...responsePatch(response, session, cfg, now),
    outcome: extra.data.outcome,
    saved_explicitly: true,
  });
  return ok(200, { savedAt: now });
}

const QuoteSchema = z
  .object({
    idempotencyKey: z.uuid(),
    email: z.string().trim().max(254).pipe(z.email("Please enter a valid email address.")),
    permission: z.literal(true, { message: "Please tick the box to allow us to contact you about this request." }),
    product: z.enum(["bag", "scarf", "gloves", "headband", "keychain", "doll", "other"]),
    size: z.string().regex(/^[a-z_]{1,20}$/).nullable(),
    priceExposureId: z.uuid().nullable(),
  })
  .strict();

const REF_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function quoteReference(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += REF_ALPHABET[Math.floor(rand() * REF_ALPHABET.length)];
  return `KLQ-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Human-readable summary of the selected design, built on the server from validated ids. */
export function selectionSummary(r: ResponseInput, cfg: ExperimentVersionConfig): Record<string, unknown> {
  const product = r.currentProduct ? productEntry(cfg, r.currentProduct) : null;
  const out: Record<string, unknown> = {
    product: product?.label ?? (r.currentProduct === "other" ? "Other" : r.currentProduct),
    readyDesignedPreferred: r.readyDesigned ?? null,
  };
  if (product?.kind === "configurator" && r.options && !r.readyDesigned) {
    const def = PRODUCTS[product.id as "bag" | "scarf"];
    const o = r.options;
    out.size = o.size ? `${product.prices.find((p) => p.size === o.size!.value)?.sizeLabel ?? o.size.value} (${o.size.source})` : null;
    out.stitch = o.stitch ? `${findOption(def.stitches, o.stitch.value)?.label ?? o.stitch.value} (${o.stitch.source})` : null;
    out.material = o.material ? `${findOption(def.materials, o.material.value)?.label ?? o.material.value} (${o.material.source})` : null;
    out.colour = o.color ? `${findOption(def.colors, o.color.value)?.label ?? o.color.value} (${o.color.source})` : null;
    out.tag = o.tag ? `${o.tag.value === "none" ? "No tag" : (findOption(TAG_MATERIALS, o.tag.value)?.label ?? o.tag.value)} (${o.tag.source})` : null;
    out.tagText = o.tag && o.tag.value !== "none" ? (r.tagText ?? null) : null;
    out.optionsConfirmed = r.optionsConfirmed ?? false;
  }
  if ((product?.kind === "concept" || r.currentProduct === "other") && r.conceptAnswers) {
    out.preferences = r.conceptAnswers;
  }
  if (r.conceptFeaturesText) out.desiredFeatures = r.conceptFeaturesText;
  if (r.currentProduct === "other" && r.otherText) out.otherDescription = r.otherText;
  return out;
}

/** Saves a quote request exactly once per idempotency key. */
export async function handleQuote(raw: unknown, deps: DiscoverDeps): Promise<DiscoverResult> {
  if (typeof raw !== "object" || raw === null) return fail(400, "bad_request", "Invalid request.");
  const body = raw as Record<string, unknown>;
  if (typeof body.website === "string" && body.website.length > 0) return fail(400, "rejected", "This submission could not be accepted.");
  const q = QuoteSchema.safeParse(body.quote);
  if (!q.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of q.error.issues) fieldErrors[issue.path.join(".")] ??= issue.message;
    return fail(400, "invalid_request", "Please check the highlighted details.", { fieldErrors });
  }
  const common = parseCommon(body);
  if (!common.ok) return common.result;
  const { session, cfg, exposures, response } = common.value;
  if (!response) return fail(400, "invalid_answers", "Answers are missing.");
  const quote = q.data;
  if (response.currentProduct !== quote.product) return fail(422, "product_mismatch", "The selected product changed. Please review your selection.");

  let min: number | null = null;
  let max: number | null = null;
  let priceText = OTHER_PRICE_TEXT;
  if (quote.product !== "other") {
    const entry = productEntry(cfg, quote.product)!;
    const size = quote.size ?? (entry.prices.length === 1 ? entry.prices[0].size : null);
    const row = size ? priceRow(cfg, quote.product, size) : null;
    if (size && !row) return fail(422, "invalid_size", "Unknown size.");
    if (row) {
      min = row.min;
      max = row.max;
      priceText = formatPriceRange(row, cfg.currency);
    } else {
      priceText = entry.prices.map((p) => `${p.sizeLabel}: ${formatPriceRange(p, cfg.currency)}`).join("; ");
    }
  }

  const email = quote.email.toLowerCase();
  const selection = selectionSummary(response, cfg);
  const requestHash = sha256Hex(canonicalJson({ product: quote.product, size: quote.size, selection, email }));

  const existing = await deps.writer.getQuoteByIdempotencyKey(quote.idempotencyKey);
  if (existing) {
    if (existing.request_hash !== requestHash) {
      return fail(409, "idempotency_conflict", "This request was already sent with different details. Please review and send it again.");
    }
    return ok(200, { duplicate: true, quote: publicQuote(existing) });
  }
  if ((await limited(deps, "quote")) || !(await deps.rateLimit("discover-quote:global", DISCOVER_RATE_LIMITS.quoteGlobal.windowSeconds, DISCOVER_RATE_LIMITS.quoteGlobal.max))) {
    return fail(429, "rate_limited", "Too many requests. Please wait a few minutes and try again.");
  }

  await ensureVersion(cfg, deps, session.sessionId);
  const now = (deps.now?.() ?? new Date()).toISOString();
  await deps.writer.upsertSession(sessionRow(session, cfg, deps));

  let saved: QuoteRow | null = null;
  let duplicate = false;
  for (let attempt = 0; attempt < 5 && !saved; attempt++) {
    const res = await deps.writer.insertQuote({
      reference: quoteReference(),
      idempotency_key: quote.idempotencyKey,
      request_hash: requestHash,
      session_id: session.sessionId,
      visitor_id: session.measured ? session.visitorId : null,
      measured: session.measured,
      experiment_id: cfg.experimentId,
      version: cfg.version,
      product: quote.product,
      size: quote.size,
      price_exposure_id: quote.priceExposureId,
      price_min: min,
      price_max: max,
      currency: cfg.currency,
      price_text: priceText,
      selection,
      email,
      contact_permission: true,
      permission_text: cfg.contactPermissionText,
      privacy_notice_version: cfg.privacyNoticeVersion,
    });
    if (res.kind === "created") saved = res.quote;
    else if (res.kind === "duplicate") {
      if (res.quote.request_hash !== requestHash) {
        return fail(409, "idempotency_conflict", "This request was already sent with different details. Please review and send it again.");
      }
      saved = res.quote;
      duplicate = true;
    }
  }
  if (!saved) throw new Error("Could not generate a unique request reference");

  // The quote request is saved. Answers and price records are saved next;
  // if that fails, the request still stands and the problem is logged.
  try {
    await deps.writer.insertExposures(exposures);
    await deps.writer.upsertResponse({
      ...responsePatch(response, session, cfg, now),
      outcome: "quote_requested",
      saved_explicitly: true,
    });
  } catch (e) {
    await deps.writer.logError({
      session_id: session.sessionId,
      experiment_id: cfg.experimentId,
      version: cfg.version,
      origin: "server",
      code: "answers_not_saved_after_quote",
      step: "final",
      detail: (e instanceof Error ? e.message : "unknown").slice(0, 300),
    });
  }
  return ok(duplicate ? 200 : 201, { duplicate, quote: publicQuote(saved) });
}

function publicQuote(q: QuoteRow) {
  return { reference: q.reference, createdAt: q.created_at, product: q.product, size: q.size, priceText: q.price_text };
}
