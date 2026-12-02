import { z } from "zod";
import { PRODUCTS, isColorAvailable } from "@/config/catalog";
import {
  DISCOVER_PRODUCT_IDS,
  getVersion,
  productEntry,
  type ExperimentVersionConfig,
} from "@/config/experiment";
import { validateTagText } from "@/lib/tagText";
import { isSourceLabel, sourceFromUtm } from "./source";

export const EVENT_NAMES = [
  "experiment_view",
  "step_viewed",
  "product_cards_viewed",
  "initial_preference_saved",
  "product_changed_before_price",
  "buying_purpose_saved",
  "price_viewed",
  "price_continue",
  "product_changed_after_price",
  "finish_for_now",
  "customization_started",
  "option_changed",
  "options_confirmed",
  "ready_designed_selected",
  "preview_viewed",
  "preview_error",
  "review_opened",
  "preferences_saved",
  "quote_request_clicked",
  "quote_request_saved",
  "feedback_saved",
  "submission_error",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const CHOICE_IDS = [...DISCOVER_PRODUCT_IDS, "other", "none"] as const;
const choice = z.enum(CHOICE_IDS);
const productOrOther = z.enum([...DISCOVER_PRODUCT_IDS, "other"] as const);
const token = z.string().regex(/^[a-z0-9_]{1,40}$/);
const utm = z.string().regex(/^[a-z0-9_.-]{1,64}$/).nullable();

/** Strips control characters, normalises and trims visitor-typed text. */
export function cleanText(max: number) {
  return z
    .string()
    .max(max * 2)
    .transform((s) => s.normalize("NFC").replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "").trim())
    .pipe(z.string().max(max))
    .transform((s) => (s.length ? s : null));
}

export const SessionSchema = z
  .object({
    sessionId: z.uuid(),
    visitorId: z.uuid().nullable(),
    version: z.string().regex(/^V[0-9]{1,3}$/),
    measured: z.boolean(),
    originalSource: z.string().max(30),
    utm: z.object({ source: utm, medium: utm, campaign: utm, content: utm }).strict(),
    referrerHost: z.string().regex(/^[a-z0-9.-]{1,120}$/).nullable(),
    deviceClass: z.enum(["phone", "tablet", "desktop", "unknown"]),
    cardOrder: z.array(z.enum(DISCOVER_PRODUCT_IDS as [string, ...string[]])).length(6),
  })
  .strict()
  .refine((s) => new Set(s.cardOrder).size === 6, { message: "Card order must list each product once." })
  .refine((s) => isSourceLabel(s.originalSource), { message: "Unknown source label." });
export type SessionInput = z.infer<typeof SessionSchema>;

// Event properties: short machine tokens only. No spaces, no "@", no free text.
const propToken = z.string().regex(/^[A-Za-z0-9_.:-]{0,80}$/);
const propValue = z.union([propToken, z.number().finite(), z.boolean(), z.null(), z.array(propToken).max(12)]);

export const EventSchema = z
  .object({
    eventId: z.uuid(),
    name: z.enum(EVENT_NAMES),
    step: token.optional(),
    product: z.string().regex(/^[a-z_]{1,20}$/).optional(),
    size: z.string().regex(/^[a-z_]{1,20}$/).optional(),
    priceExposureId: z.uuid().optional(),
    props: z
      .record(z.string().regex(/^[a-z_]{1,40}$/), propValue)
      .refine((r) => Object.keys(r).length <= 12, { message: "Too many properties." })
      .optional(),
    at: z.iso.datetime().optional(),
  })
  .strict();
export type EventInput = z.infer<typeof EventSchema>;

export const ExposureSchema = z
  .object({
    exposureId: z.uuid(),
    product: productOrOther,
    size: z.string().regex(/^[a-z_]{1,20}$/),
    context: z.enum(["first_price_view", "after_switch", "repeat_view"]),
    sequence: z.number().int().min(1).max(200),
    shownAt: z.iso.datetime().optional(),
  })
  .strict();
export type ExposureInput = z.infer<typeof ExposureSchema>;

const optionValue = z.object({ value: z.string().regex(/^[a-z0-9_]{1,40}$/), source: z.enum(["default", "selected"]) }).strict();

export const ResponseSchema = z
  .object({
    initialFirstChoice: choice.nullable(),
    initialSecondChoice: choice.nullable(),
    otherText: cleanText(200).nullable(),
    buyingPurpose: z.enum(["myself", "gift", "exploring"]).nullable(),
    currentProduct: choice.nullable(),
    finalSize: z.string().regex(/^[a-z_]{1,20}$/).nullable(),
    productsPriced: z.array(productOrOther).max(10),
    priceAction: z.enum(["continue", "switch", "finish"]).nullable(),
    stopReasons: z.array(token).max(9),
    stopOtherText: cleanText(300).nullable(),
    noneFeedbackText: cleanText(500).nullable(),
    readyDesigned: z.boolean().nullable(),
    options: z
      .object({ size: optionValue, stitch: optionValue, material: optionValue, color: optionValue, tag: optionValue })
      .partial()
      .strict()
      .nullable(),
    optionsConfirmed: z.boolean(),
    tagText: z.string().max(64).nullable(),
    conceptAnswers: z.record(token, token).nullable(),
    conceptFeaturesText: cleanText(500).nullable(),
    previewShown: z.boolean(),
    previewHelp: z.array(token).max(6),
    previewUnclearText: cleanText(500).nullable(),
    waitTime: token.nullable(),
    priorities: z.array(token).max(2),
    prioritiesOtherText: cleanText(200).nullable(),
    gender: z.enum(["male", "female", "self_describe", "prefer_not"]).nullable(),
    genderSelfText: cleanText(60).nullable(),
    ageGroup: z.enum(["18_24", "25_34", "35_44", "45_54", "55_plus", "prefer_not"]).nullable(),
  })
  .partial()
  .strict();
export type ResponseInput = z.infer<typeof ResponseSchema>;

const ids = (list: { id: string }[]) => new Set(list.map((o) => o.id));

/**
 * Checks answers against the version's configuration. Returns a list of
 * problems (empty = valid). Unknown option ids are never stored.
 */
export function checkResponse(r: ResponseInput, cfg: ExperimentVersionConfig): string[] {
  const errors: string[] = [];
  if (r.initialFirstChoice === "none" && r.initialSecondChoice) errors.push("No second choice is possible with 'None of these'.");
  if (r.initialSecondChoice === "none") errors.push("'None of these' cannot be a second choice.");
  if (r.initialSecondChoice && r.initialSecondChoice === r.initialFirstChoice) errors.push("The second choice must differ from the first.");
  if (r.initialSecondChoice && !r.initialFirstChoice) errors.push("A second choice needs a first choice.");
  if (r.stopReasons) {
    const ok = ids(cfg.stopReasons);
    if (r.stopReasons.some((x) => !ok.has(x))) errors.push("Unknown stop reason.");
  }
  if (r.previewHelp && r.previewHelp.length) {
    const ok = ids(cfg.previewHelpOptions);
    if (r.previewHelp.some((x) => !ok.has(x))) errors.push("Unknown preview answer.");
    const exclusive = new Set(cfg.previewHelpOptions.filter((o) => o.exclusive).map((o) => o.id));
    if (r.previewHelp.some((x) => exclusive.has(x)) && r.previewHelp.length > 1) {
      errors.push("'It did not help' and 'I am not sure' cannot be combined with other answers.");
    }
    if (r.previewShown === false) errors.push("Preview feedback needs a displayed preview.");
  }
  if (r.waitTime && !ids(cfg.waitOptions).has(r.waitTime)) errors.push("Unknown waiting time.");
  if (r.priorities) {
    const ok = ids(cfg.priorityOptions);
    if (r.priorities.some((x) => !ok.has(x))) errors.push("Unknown priority.");
    if (r.priorities.length > cfg.maxPriorities) errors.push(`Choose at most ${cfg.maxPriorities} priorities.`);
    if (new Set(r.priorities).size !== r.priorities.length) errors.push("Duplicate priority.");
  }
  const product = r.currentProduct ? productEntry(cfg, r.currentProduct) : null;
  if (r.finalSize) {
    if (!product || !product.prices.some((p) => p.size === r.finalSize)) errors.push("Unknown size.");
  }
  if (r.options) {
    if (!product || product.kind !== "configurator") errors.push("Options are only recorded for bags and scarves.");
    else {
      const def = PRODUCTS[product.id as "bag" | "scarf"];
      const o = r.options;
      if (o.size && !product.prices.some((p) => p.size === o.size!.value)) errors.push("Unknown size option.");
      if (o.stitch && !def.stitches.some((s) => s.id === o.stitch!.value)) errors.push("Unknown stitch.");
      if (o.material && !def.materials.some((m) => m.id === o.material!.value)) errors.push("Unknown material.");
      if (o.color) {
        if (!def.colors.some((c) => c.id === o.color!.value)) errors.push("Unknown colour.");
        else if (o.material && !isColorAvailable(def.id, o.material.value, o.color.value)) errors.push("Colour not available in this material.");
      }
      if (o.tag && !(product.tagOptions as string[]).includes(o.tag.value)) errors.push("Unknown tag option.");
    }
  }
  if (r.tagText) {
    const t = validateTagText(r.tagText);
    if (!t.ok) errors.push("Tag text is not valid.");
  }
  if (r.conceptAnswers) {
    const qs =
      product && product.kind === "concept"
        ? cfg.conceptQuestions[product.id as keyof ExperimentVersionConfig["conceptQuestions"]]
        : r.currentProduct === "other"
          ? []
          : null;
    if (!qs) errors.push("Concept answers do not match the product.");
    else {
      for (const [q, a] of Object.entries(r.conceptAnswers)) {
        if (q === "tag") {
          const allowed = [...(product?.tagOptions ?? []), "not_sure"] as string[];
          if (!allowed.includes(a)) errors.push("Unknown tag preference.");
          continue;
        }
        const question = qs.find((x) => x.id === q);
        if (!question || !question.options.some((o) => o.id === a)) errors.push(`Unknown answer for ${q}.`);
      }
    }
  }
  if (r.genderSelfText && r.gender !== "self_describe") errors.push("Self-description needs 'Prefer to self-describe'.");
  return errors;
}

export function resolveVersion(version: string) {
  return getVersion(version);
}

export function sessionSourceOf(s: SessionInput) {
  return sourceFromUtm(s.utm.source);
}
