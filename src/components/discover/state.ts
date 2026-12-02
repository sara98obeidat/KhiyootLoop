import { PRODUCTS } from "@/config/catalog";
import {
  CURRENT_VERSION,
  DISCOVER_PRODUCT_IDS,
  INACTIVITY_MINUTES,
  getVersion,
  type ChoiceId,
  type DiscoverProductId,
  type PurposeId,
} from "@/config/experiment";
import { defaultConfiguration } from "@/lib/configuration";
import type { OptionValue } from "@/lib/research/types";
import { randomId, shuffled } from "@/lib/research/client";
import { deviceClass, readUtm, referrerHost, sourceFromUtm, type SourceLabel } from "@/lib/research/source";

export type Step =
  | "intro"
  | "eligibility"
  | "ineligible"
  | "choose"
  | "none_feedback"
  | "purpose"
  | "price"
  | "stop_reason"
  | "customize"
  | "questions"
  | "about"
  | "final"
  | "save_finish"
  | "done";

export type BagScarf = "bag" | "scarf";
export type OptionField = "size" | "stitch" | "material" | "color" | "tag";

export interface ExposureRecord {
  exposureId: string;
  product: string;
  size: string;
  context: "first_price_view" | "after_switch" | "repeat_view";
  sequence: number;
  shownAt: string;
}

export interface BagScarfState {
  opts: Partial<Record<OptionField, OptionValue>>;
  tagText: string;
  confirmed: boolean;
}

export interface JourneyState {
  v: 1;
  sessionId: string;
  version: string;
  startedAt: string;
  lastActivityAt: string;
  cardOrder: DiscoverProductId[];
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null };
  referrerHost: string | null;
  deviceClass: "phone" | "tablet" | "desktop" | "unknown";
  sessionSource: SourceLabel;
  adult: boolean | null;
  measured: boolean | null;
  visitorId: string | null;
  originalSource: string;
  step: Step;
  history: Step[];
  chooseMode: "initial" | "change";
  firstChoice: ChoiceId | null;
  secondChoice: ChoiceId | null;
  otherText: string;
  initial: { first: ChoiceId; second: ChoiceId | null } | null;
  purpose: PurposeId | null;
  currentProduct: ChoiceId | null;
  productsPriced: string[];
  exposures: ExposureRecord[];
  priceAction: "continue" | "switch" | "finish" | null;
  stopReasons: string[];
  stopOtherText: string;
  noneFeedback: string;
  bagScarf: Record<BagScarf, BagScarfState>;
  readyDesigned: boolean | null;
  concept: Record<string, { answers: Record<string, string>; features: string }>;
  previewShownFor: string[];
  previewHelp: string[];
  previewUnclear: string;
  wait: string | null;
  priorities: string[];
  prioritiesOther: string;
  gender: string | null;
  genderSelf: string;
  age: string | null;
  email: string;
  permission: boolean;
  quoteKey: string | null;
  quoteKeyFor: string | null;
  saveKind: "finished_none" | "finished_early" | null;
  result: { kind: "quote" | "saved"; reference?: string; at: string; priceText?: string } | null;
  once: string[];
}

/** Defaults come from the existing configurator, but are marked as defaults. */
export function initialBagScarf(product: BagScarf): BagScarfState {
  const d = defaultConfiguration(product);
  return {
    opts: {
      stitch: { value: d.stitch, source: "default" },
      material: { value: d.material, source: "default" },
      color: { value: d.color, source: "default" },
      tag: { value: "none", source: "default" },
    },
    tagText: "",
    confirmed: false,
  };
}

export function newJourney(now = new Date()): JourneyState {
  const utm = typeof window !== "undefined" ? readUtm(window.location.search) : { utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null };
  const ownHost = typeof window !== "undefined" ? window.location.hostname : undefined;
  const ref = typeof document !== "undefined" ? referrerHost(document.referrer, ownHost) : null;
  const sessionSource = sourceFromUtm(utm.utm_source);
  return {
    v: 1,
    sessionId: randomId(),
    version: CURRENT_VERSION,
    startedAt: now.toISOString(),
    lastActivityAt: now.toISOString(),
    cardOrder: shuffled(DISCOVER_PRODUCT_IDS),
    utm: { source: utm.utm_source, medium: utm.utm_medium, campaign: utm.utm_campaign, content: utm.utm_content },
    referrerHost: ref,
    deviceClass: deviceClass(typeof window !== "undefined" ? window.innerWidth : undefined),
    sessionSource,
    adult: null,
    measured: null,
    visitorId: null,
    originalSource: sessionSource,
    step: "intro",
    history: [],
    chooseMode: "initial",
    firstChoice: null,
    secondChoice: null,
    otherText: "",
    initial: null,
    purpose: null,
    currentProduct: null,
    productsPriced: [],
    exposures: [],
    priceAction: null,
    stopReasons: [],
    stopOtherText: "",
    noneFeedback: "",
    bagScarf: { bag: initialBagScarf("bag"), scarf: initialBagScarf("scarf") },
    readyDesigned: null,
    concept: {},
    previewShownFor: [],
    previewHelp: [],
    previewUnclear: "",
    wait: null,
    priorities: [],
    prioritiesOther: "",
    gender: null,
    genderSelf: "",
    age: null,
    email: "",
    permission: false,
    quoteKey: null,
    quoteKeyFor: null,
    saveKind: null,
    result: null,
    once: [],
  };
}

/** Whether a saved journey can be resumed (same tab, recent activity, known version). */
export function resumable(s: JourneyState | null, now = Date.now()): s is JourneyState {
  if (!s || s.v !== 1 || !getVersion(s.version)) return false;
  if (!Array.isArray(s.cardOrder) || s.cardOrder.length !== 6) return false;
  if (s.result) return true;
  return now - Date.parse(s.lastActivityAt) < INACTIVITY_MINUTES * 60 * 1000;
}

const nz = (s: string) => (s.trim() ? s.trim() : null);

/** Answers in the shape the server validates (see src/lib/research/validation.ts). */
export function responseFromState(s: JourneyState): Record<string, unknown> {
  const cur = s.currentProduct;
  const isBS = cur === "bag" || cur === "scarf";
  const bs = isBS ? s.bagScarf[cur as BagScarf] : null;
  const conceptEntry = cur && !isBS && cur !== "none" ? s.concept[cur] : undefined;
  const tagOn = bs?.opts.tag && bs.opts.tag.value !== "none";
  return {
    initialFirstChoice: s.initial?.first ?? null,
    initialSecondChoice: s.initial?.second ?? null,
    otherText: s.initial?.first === "other" || s.initial?.second === "other" || cur === "other" ? nz(s.otherText) : null,
    buyingPurpose: s.purpose,
    currentProduct: cur,
    finalSize: isBS ? (bs?.opts.size?.value ?? null) : null,
    productsPriced: s.productsPriced,
    priceAction: s.priceAction,
    stopReasons: s.stopReasons,
    stopOtherText: s.stopReasons.includes("other") ? nz(s.stopOtherText) : null,
    noneFeedbackText: nz(s.noneFeedback),
    readyDesigned: isBS ? s.readyDesigned : null,
    options: isBS && !s.readyDesigned ? bs!.opts : null,
    optionsConfirmed: isBS && !s.readyDesigned ? bs!.confirmed : false,
    tagText: isBS && !s.readyDesigned && tagOn ? nz(bs!.tagText) : null,
    conceptAnswers: conceptEntry && Object.keys(conceptEntry.answers).length ? conceptEntry.answers : null,
    conceptFeaturesText: conceptEntry ? nz(conceptEntry.features) : null,
    previewShown: s.previewShownFor.length > 0,
    previewHelp: s.previewShownFor.length > 0 ? s.previewHelp : [],
    previewUnclearText: s.previewShownFor.length > 0 ? nz(s.previewUnclear) : null,
    waitTime: s.wait,
    priorities: s.priorities,
    prioritiesOtherText: s.priorities.includes("other") ? nz(s.prioritiesOther) : null,
    gender: s.gender,
    genderSelfText: s.gender === "self_describe" ? nz(s.genderSelf) : null,
    ageGroup: s.age,
  };
}

export function catalogSizeLabel(product: BagScarf, size: string | undefined) {
  const id = size === "large" ? "regular" : size;
  return PRODUCTS[product].sizes.find((x) => x.id === id) ?? null;
}
