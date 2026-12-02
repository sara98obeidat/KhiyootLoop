/**
 * /discover customer-validation experiment: the ONE place that defines what a
 * visitor sees in each published version.
 *
 * HOW TO MAKE A NEW VERSION (founder or developer)
 *  1. Copy the latest entry in `VERSIONS` (e.g. V1) to a new key (V2).
 *  2. Change the copy only. NEVER edit a version that has already been shown
 *     to visitors: the server keeps a frozen snapshot of every version and
 *     refuses to save data if a published version's content changes.
 *  3. Set `CURRENT_VERSION` to the new key. New sessions get the new version;
 *     sessions that already started keep the version they started with.
 *  4. Add a row for the new version in the founder experiment log.
 *
 * These prices are TEST ESTIMATES for this concept test only. They are kept
 * apart from the classroom order prices in src/config/pricing.ts, which this
 * experiment never reads.
 */

export const EXPERIMENT_ID = "collection_discovery" as const;

export type DiscoverProductId = "bag" | "scarf" | "gloves" | "headband" | "keychain" | "doll";
export type ChoiceId = DiscoverProductId | "other" | "none";
export type PurposeId = "myself" | "gift" | "exploring";

export interface PriceRow {
  /** Size id used in records ("small", "large" or "one_size"). */
  size: string;
  sizeLabel: string;
  /** Dimensions shown with the size, only when verified in the catalog. */
  dimensionsLabel?: string;
  /** null for both = price to be discussed (no estimate shown). */
  min: number | null;
  max: number | null;
}

export interface ProductConfigEntry {
  id: DiscoverProductId;
  label: string;
  /** Short neutral description for the comparable product cards. */
  blurb: string;
  /** "configurator" = bag/scarf with preview; "concept" = under consideration. */
  kind: "configurator" | "concept";
  prices: PriceRow[];
  /** Tag options suitable for this product ("none" is always first). */
  tagOptions: ("none" | "leather" | "metal")[];
}

export interface ExperimentVersionConfig {
  experimentId: typeof EXPERIMENT_ID;
  version: string;
  headline: string;
  supportingText: string;
  primaryCta: string;
  testingNote: string;
  productQuestion: string;
  purposeQuestion: string;
  purposes: { id: PurposeId; label: string }[];
  products: ProductConfigEntry[];
  otherLabel: string;
  noneLabel: string;
  currency: "JOD";
  priceDisclosureVersion: string;
  priceDisclosure: string;
  /** null = no production estimate is shown anywhere in this version. */
  productionEstimate: { text: string; basis: string } | null;
  previewDisclosure: string;
  conceptLabel: string;
  stopReasons: { id: string; label: string }[];
  previewHelpOptions: { id: string; label: string; exclusive?: boolean }[];
  waitOptions: { id: string; label: string }[];
  priorityOptions: { id: string; label: string }[];
  maxPriorities: number;
  genderOptions: { id: string; label: string }[];
  ageOptions: { id: string; label: string }[];
  quoteCta: string;
  quoteSupportingText: string;
  finishWithoutQuoteCta: string;
  contactPermissionText: string;
  privacyNoticeVersion: string;
  privacyNotice: string;
  researchNotice: string;
  measurementChoiceText: string;
  /** Short preference forms for concept products (no finished specification exists). */
  conceptQuestions: Record<"gloves" | "headband" | "keychain" | "doll", ConceptQuestion[]>;
  conceptNote: string;
  tagNote: string;
  /** Catalog version whose bag/scarf options and dimensions this version reuses. */
  catalogVersion: string;
}

export interface ConceptQuestion {
  id: string;
  label: string;
  options: { id: string; label: string }[];
}

const COLOR_FAMILY: ConceptQuestion = {
  id: "color_family",
  label: "Colour family",
  options: [
    { id: "neutral", label: "Neutral (cream, beige, grey)" },
    { id: "dark", label: "Dark (black, navy, burgundy)" },
    { id: "bright", label: "Bright" },
    { id: "pastel", label: "Pastel" },
    { id: "no_preference", label: "No preference" },
  ],
};
const FEEL: ConceptQuestion = {
  id: "feel",
  label: "Preferred feel of the yarn",
  options: [
    { id: "warm_soft", label: "Warm and soft" },
    { id: "light_breathable", label: "Light and breathable" },
    { id: "no_preference", label: "No preference" },
  ],
};
const PERSONAL_TEXT: ConceptQuestion = {
  id: "personal_text",
  label: "Would you want a short name or initials on it?",
  options: [
    { id: "yes", label: "Yes" },
    { id: "no", label: "No" },
    { id: "not_sure", label: "Not sure" },
  ],
};

const V1: ExperimentVersionConfig = {
  experimentId: EXPERIMENT_ID,
  version: "V1",
  headline: "Your crochet piece, your choices.",
  supportingText:
    "Explore handmade crochet pieces for yourself or as a gift. Choose a product, explore your preferences, and request availability and a quote.",
  primaryCta: "Explore the collection",
  testingNote: "We are testing our first collection. Your choices will help shape what we offer.",
  productQuestion: "Which crochet product would you be most interested in exploring?",
  purposeQuestion: "Who would this product be for?",
  purposes: [
    { id: "myself", label: "For myself" },
    { id: "gift", label: "For a gift" },
    { id: "exploring", label: "Just exploring" },
  ],
  products: [
    {
      id: "bag",
      label: "Bags",
      blurb: "A handmade crochet bag.",
      kind: "configurator",
      prices: [
        { size: "small", sizeLabel: "Small", dimensionsLabel: "20 × 15 × 5 cm (width × height × depth)", min: 40, max: 50 },
        { size: "large", sizeLabel: "Large", dimensionsLabel: "25 × 20 × 6 cm (width × height × depth)", min: 60, max: 80 },
      ],
      tagOptions: ["none", "leather", "metal"],
    },
    {
      id: "scarf",
      label: "Scarves",
      blurb: "A handmade crochet scarf.",
      kind: "configurator",
      prices: [
        { size: "small", sizeLabel: "Small", dimensionsLabel: "150 × 18 cm (length × width)", min: 20, max: 25 },
        { size: "large", sizeLabel: "Large", dimensionsLabel: "180 × 22 cm (length × width)", min: 30, max: 35 },
      ],
      tagOptions: ["none", "leather", "metal"],
    },
    {
      id: "gloves",
      label: "Gloves",
      blurb: "Handmade crochet gloves.",
      kind: "concept",
      prices: [{ size: "one_size", sizeLabel: "Gloves", min: 10, max: 10 }],
      tagOptions: ["none", "leather"],
    },
    {
      id: "headband",
      label: "Headbands",
      blurb: "A handmade crochet headband.",
      kind: "concept",
      prices: [{ size: "one_size", sizeLabel: "Headband", min: 10, max: 15 }],
      tagOptions: ["none", "leather"],
    },
    {
      id: "keychain",
      label: "Keychains",
      blurb: "A small handmade crochet keychain.",
      kind: "concept",
      prices: [{ size: "one_size", sizeLabel: "Keychain", min: 5, max: 5 }],
      tagOptions: ["none", "leather", "metal"],
    },
    {
      id: "doll",
      label: "Dolls",
      blurb: "A handmade crochet doll.",
      kind: "concept",
      prices: [{ size: "one_size", sizeLabel: "Doll", min: 20, max: 30 }],
      tagOptions: ["none", "leather"],
    },
  ],
  otherLabel: "Other — please specify",
  noneLabel: "None of these",
  currency: "JOD",
  priceDisclosureVersion: "price-disclosure-v1",
  priceDisclosure:
    "These are estimated prices for this concept test. Final pricing and availability will be confirmed individually. No payment is required.",
  productionEstimate: null,
  previewDisclosure:
    "AI-generated concept preview. Final texture, color, and handmade details require confirmation through a physical sample.",
  conceptLabel: "Concept under consideration",
  stopReasons: [
    { id: "price", label: "Price" },
    { id: "design", label: "Product design" },
    { id: "material_info", label: "Not enough material information" },
    { id: "finished_uncertainty", label: "Uncertainty about the finished product" },
    { id: "waiting_time", label: "Waiting time" },
    { id: "no_need", label: "No current need" },
    { id: "technical", label: "Technical difficulty" },
    { id: "other", label: "Other — please specify" },
    { id: "prefer_not", label: "Prefer not to answer" },
  ],
  previewHelpOptions: [
    { id: "color", label: "Color" },
    { id: "stitch", label: "Stitch or texture appearance" },
    { id: "design", label: "Overall design" },
    { id: "personalization", label: "Personalization placement" },
    { id: "did_not_help", label: "It did not help me decide", exclusive: true },
    { id: "not_sure", label: "I am not sure", exclusive: true },
  ],
  waitOptions: [
    { id: "3d", label: "Up to 3 days" },
    { id: "7d", label: "Up to 7 days" },
    { id: "14d", label: "Up to 14 days" },
    { id: "21d", label: "Up to 21 days" },
    { id: "over21d", label: "More than 21 days" },
    { id: "not_sure", label: "Not sure" },
  ],
  priorityOptions: [
    { id: "price", label: "Price" },
    { id: "design", label: "Appearance and design" },
    { id: "durability", label: "Durability" },
    { id: "customize", label: "Ability to customize" },
    { id: "handmade", label: "Handmade production" },
    { id: "materials", label: "Verified recycled or lower-impact materials" },
    { id: "time", label: "Production and delivery time" },
    { id: "comfort", label: "Comfort and feel" },
    { id: "other", label: "Other — please specify" },
  ],
  maxPriorities: 2,
  genderOptions: [
    { id: "male", label: "Male" },
    { id: "female", label: "Female" },
    { id: "self_describe", label: "Prefer to self-describe" },
    { id: "prefer_not", label: "Prefer not to say" },
  ],
  ageOptions: [
    { id: "18_24", label: "18–24" },
    { id: "25_34", label: "25–34" },
    { id: "35_44", label: "35–44" },
    { id: "45_54", label: "45–54" },
    { id: "55_plus", label: "55+" },
    { id: "prefer_not", label: "Prefer not to say" },
  ],
  quoteCta: "Request availability and a quote",
  quoteSupportingText:
    "Leave your email if you would like us to contact you about your selected design, availability, and a confirmed quote. This is not a paid order or a production commitment.",
  finishWithoutQuoteCta: "Finish without requesting a quote",
  contactPermissionText: "I agree that KhiyootLoop may contact me by email about this request only.",
  privacyNoticeVersion: "discover-privacy-v1",
  privacyNotice:
    "We use your answers for product research for this small Jordanian startup and a related university assignment. If you request a quote, we use your email only to reply to that request, by hand. We do not add you to a mailing list or send marketing messages. Research results are shared only as anonymous summaries.",
  researchNotice:
    "This short study is for adults aged 18 and above. Questions marked optional can be skipped. No payment is taken and nothing is ordered.",
  measurementChoiceText:
    "May we save your answers as you go and note which steps you view? This uses a random ID stored in this browser, not your name, and helps us learn even if you stop early. If you say no, nothing is saved unless you press a save or request button at the end.",
  conceptQuestions: {
    gloves: [
      { id: "style", label: "Style", options: [
        { id: "full_finger", label: "Full-finger" },
        { id: "fingerless", label: "Fingerless" },
        { id: "not_sure", label: "Not sure" },
      ] },
      { id: "size", label: "Size", options: [
        { id: "small", label: "Small" },
        { id: "medium", label: "Medium" },
        { id: "large", label: "Large" },
        { id: "not_sure", label: "Not sure" },
      ] },
      COLOR_FAMILY,
      FEEL,
      PERSONAL_TEXT,
    ],
    headband: [
      { id: "width", label: "Width", options: [
        { id: "narrow", label: "Narrow" },
        { id: "wide", label: "Wide" },
        { id: "not_sure", label: "Not sure" },
      ] },
      COLOR_FAMILY,
      FEEL,
      PERSONAL_TEXT,
    ],
    keychain: [
      { id: "shape", label: "Shape or theme", options: [
        { id: "flower", label: "Flower" },
        { id: "heart", label: "Heart" },
        { id: "animal", label: "Small animal" },
        { id: "letter", label: "Letter or initial" },
        { id: "not_sure", label: "Not sure" },
      ] },
      COLOR_FAMILY,
      PERSONAL_TEXT,
    ],
    doll: [
      { id: "theme", label: "Theme", options: [
        { id: "animal", label: "Animal" },
        { id: "person", label: "Person-like doll" },
        { id: "own_idea", label: "Based on my own idea" },
        { id: "not_sure", label: "Not sure" },
      ] },
      { id: "size", label: "Size", options: [
        { id: "palm", label: "Small (fits in a hand)" },
        { id: "medium", label: "Medium" },
        { id: "large", label: "Large" },
        { id: "not_sure", label: "Not sure" },
      ] },
      COLOR_FAMILY,
      PERSONAL_TEXT,
    ],
  },
  conceptNote:
    "This product is a concept under consideration. We have not yet confirmed its materials, sizes or production. Your answers are preferences, not an order specification.",
  tagNote:
    "Engraving feasibility (especially Arabic lettering) needs confirmation with our engraver before any quote.",
  catalogVersion: "catalog-2026-11-24-v1",
};

export const VERSIONS: Record<string, ExperimentVersionConfig> = { V1 };

/** Version given to NEW sessions. */
export const CURRENT_VERSION = "V1";

export const DISCOVER_PRODUCT_IDS: DiscoverProductId[] = ["bag", "scarf", "gloves", "headband", "keychain", "doll"];

export function getVersion(version: string | undefined | null): ExperimentVersionConfig | null {
  if (!version) return null;
  return Object.prototype.hasOwnProperty.call(VERSIONS, version) ? VERSIONS[version] : null;
}

export function currentVersion(): ExperimentVersionConfig {
  return VERSIONS[CURRENT_VERSION];
}

export function productEntry(cfg: ExperimentVersionConfig, id: string | null | undefined): ProductConfigEntry | null {
  return cfg.products.find((p) => p.id === id) ?? null;
}

export function priceRow(cfg: ExperimentVersionConfig, product: string, size: string): PriceRow | null {
  return productEntry(cfg, product)?.prices.find((p) => p.size === size) ?? null;
}

export function formatPriceRange(row: Pick<PriceRow, "min" | "max">, currency = "JOD"): string {
  if (row.min === null || row.max === null) return "Price to be discussed";
  if (row.min === row.max) return `${row.min} ${currency}`;
  return `${row.min}–${row.max} ${currency}`;
}

/** Labels for "Other" (no estimate is invented). */
export const OTHER_PRICE_TEXT = "Price to be discussed.";

/** Map experiment size ids to the existing catalog sizes (verified dimensions). */
export const CATALOG_SIZE_FOR: Record<string, string> = { small: "small", large: "regular" };

/**
 * Inactivity rule (also printed in the dashboard and the Excel Read_Me):
 * a session with no recorded activity for this many minutes, and without a
 * saved preference, saved quote request or saved finish, counts as
 * "apparently unfinished". Newer sessions count as "active or recent".
 */
export const INACTIVITY_MINUTES = 30;
