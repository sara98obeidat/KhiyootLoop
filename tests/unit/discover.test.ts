import { beforeEach, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { CURRENT_VERSION, DISCOVER_PRODUCT_IDS, VERSIONS, formatPriceRange, getVersion } from "@/config/experiment";
import { DEMONSTRATION_PRICES } from "@/config/pricing";
import { shuffled } from "@/lib/research/client";
import { readUtm, referrerHost, sourceFromUtm } from "@/lib/research/source";
import { MemoryResearchStore } from "@/lib/research/store";
import { handleQuote, handleSubmit, handleTrack, quoteReference, resetVersionCache, type DiscoverDeps } from "@/lib/research/service";
import { versionHash } from "@/lib/research/snapshot";
import { computeDashboard } from "@/lib/research/metrics";
import { buildContext, buildWorkbook, safeCell } from "@/lib/research/export";
import { parseFilter } from "@/lib/research/filters";
import { newJourney, responseFromState } from "@/components/discover/state";

const cfg = getVersion("V1")!;
const uuid = () => crypto.randomUUID();

let store: MemoryResearchStore;
let deps: DiscoverDeps;

function session(over: Partial<Record<string, unknown>> = {}) {
  return {
    sessionId: uuid(),
    visitorId: uuid(),
    version: "V1",
    measured: true,
    originalSource: "instagram",
    utm: { source: "instagram", medium: null, campaign: "collection_v1", content: null },
    referrerHost: null,
    deviceClass: "phone",
    cardOrder: ["doll", "bag", "keychain", "scarf", "gloves", "headband"],
    ...over,
  };
}

function exposure(product: string, size: string, sequence = 1) {
  return { exposureId: uuid(), product, size, context: "first_price_view", sequence };
}

beforeEach(() => {
  store = new MemoryResearchStore();
  resetVersionCache();
  deps = { writer: store, rateLimit: async () => true, clientKey: "test", appVersion: "test-build" };
});

describe("experiment configuration", () => {
  it("shows exactly the requested test prices", () => {
    const p = (id: string) => cfg.products.find((x) => x.id === id)!.prices.map((r) => `${r.sizeLabel}:${formatPriceRange(r)}`);
    expect(p("bag")).toEqual(["Small:40–50 JOD", "Large:60–80 JOD"]);
    expect(p("scarf")).toEqual(["Small:20–25 JOD", "Large:30–35 JOD"]);
    expect(p("gloves")).toEqual(["Gloves:10 JOD"]);
    expect(p("headband")).toEqual(["Headband:10–15 JOD"]);
    expect(p("keychain")).toEqual(["Keychain:5 JOD"]);
    expect(p("doll")).toEqual(["Doll:20–30 JOD"]);
  });

  it("keeps the classroom order prices untouched and separate", () => {
    expect(DEMONSTRATION_PRICES).toEqual({ bag: 63, scarf: 56 });
  });

  it("reuses only verified catalog dimensions for bag and scarf", () => {
    const bag = cfg.products.find((x) => x.id === "bag")!;
    expect(bag.prices.map((r) => r.dimensionsLabel)).toEqual(["20 × 15 × 5 cm (width × height × depth)", "25 × 20 × 6 cm (width × height × depth)"]);
    for (const id of ["gloves", "headband", "keychain", "doll"]) {
      expect(cfg.products.find((x) => x.id === id)!.prices.every((r) => !r.dimensionsLabel)).toBe(true);
    }
  });

  it("V1 is frozen: its snapshot hash must not change (create V2 instead)", () => {
    // If this fails, you edited V1. Copy it to V2 in src/config/experiment.ts and edit the copy.
    expect(versionHash(VERSIONS.V1)).toBe(PINNED_V1_HASH);
    expect(CURRENT_VERSION in VERSIONS).toBe(true);
  });

  it("contains no classroom-versus-voluntary classification", () => {
    const text = JSON.stringify(VERSIONS).toLowerCase();
    expect(text).not.toMatch(/voluntary|classroom test|participant type/);
  });
});

describe("recruitment source", () => {
  it("records known labels, other and unknown without guessing", () => {
    expect(sourceFromUtm(readUtm("?utm_source=instagram&utm_campaign=collection_v1").utm_source)).toBe("instagram");
    expect(sourceFromUtm(readUtm("?utm_source=WhatsApp").utm_source)).toBe("whatsapp");
    expect(sourceFromUtm(readUtm("?utm_source=classmates").utm_source)).toBe("classmates");
    expect(sourceFromUtm(readUtm("?utm_source=tiktok").utm_source)).toBe("other");
    expect(sourceFromUtm(readUtm("").utm_source)).toBe("unknown");
    expect(readUtm("?utm_source=%3Cscript%3E").utm_source).toBeNull();
    expect(referrerHost("https://l.instagram.com/some/path?x=secret", "khiyoot-loop.vercel.app")).toBe("l.instagram.com");
    expect(referrerHost("https://khiyoot-loop.vercel.app/discover", "khiyoot-loop.vercel.app")).toBeNull();
  });
});

describe("card order", () => {
  it("is a permutation of the six products and Other/None are never shuffled", () => {
    for (let i = 0; i < 50; i++) {
      const o = shuffled(DISCOVER_PRODUCT_IDS);
      expect([...o].sort()).toEqual([...DISCOVER_PRODUCT_IDS].sort());
      expect(o).not.toContain("other");
    }
  });
  it("a journey keeps the order it started with", () => {
    const j = newJourney();
    const saved = JSON.parse(JSON.stringify(j));
    expect(saved.cardOrder).toEqual(j.cardOrder);
  });
});

describe("tracking endpoint", () => {
  it("stores nothing when the visitor declined measurement", async () => {
    const r = await handleTrack({ session: session({ measured: false, visitorId: null }), events: [{ eventId: uuid(), name: "experiment_view" }] }, deps);
    expect(r.status).toBe(403);
    expect(store.sessions).toHaveLength(0);
    expect(store.events).toHaveLength(0);
  });

  it("deduplicates events by id and computes prices on the server", async () => {
    const s = session();
    const e = { eventId: uuid(), name: "experiment_view" };
    const ex = exposure("bag", "large");
    await handleTrack({ session: s, events: [e], exposures: [ex] }, deps);
    await handleTrack({ session: s, events: [e], exposures: [ex] }, deps);
    expect(store.events).toHaveLength(1);
    expect(store.exposures).toHaveLength(1);
    expect(store.exposures[0]).toMatchObject({ product: "bag", size: "large", min_price: 60, max_price: 80, currency: "JOD", price_text: "60–80 JOD", disclosure_version: "price-disclosure-v1" });
    expect(store.sessions).toHaveLength(1);
    expect(store.sessions[0]).toMatchObject({ session_source: "instagram", utm_campaign: "collection_v1", version: "V1" });
    expect(store.versions).toHaveLength(1);
  });

  it("rejects a price sent by the browser and unknown sizes", async () => {
    const bad = await handleTrack({ session: session(), exposures: [{ ...exposure("bag", "small"), min: 1 }] }, deps);
    expect(bad.status).toBe(400);
    const bad2 = await handleTrack({ session: session(), exposures: [exposure("bag", "medium")] }, deps);
    expect(bad2.status).toBe(400);
  });

  it("refuses free text or emails in event properties", async () => {
    for (const v of ["someone@example.com", "I like red bags", "a".repeat(100)]) {
      const r = await handleTrack({ session: session(), events: [{ eventId: uuid(), name: "option_changed", props: { value: v } }] }, deps);
      expect(r.status).toBe(400);
    }
    expect(store.events).toHaveLength(0);
  });

  it("records 'Other' with no invented price", async () => {
    await handleTrack({ session: session(), exposures: [exposure("other", "to_discuss")] }, deps);
    expect(store.exposures[0]).toMatchObject({ product: "other", min_price: null, max_price: null, price_text: "Price to be discussed." });
  });
});

describe("answers", () => {
  it("freezes the initial choices; later product changes are kept separately", async () => {
    const s = session();
    await handleTrack({ session: s, response: { initialFirstChoice: "bag", initialSecondChoice: "doll", currentProduct: "bag" } }, deps);
    await handleSubmit({ session: s, outcome: "preferences_saved", response: { initialFirstChoice: "scarf", initialSecondChoice: null, currentProduct: "scarf", productsPriced: ["bag", "scarf"], priceAction: "continue" } }, deps);
    const r = store.responses[0];
    expect(r.initial_first_choice).toBe("bag");
    expect(r.initial_second_choice).toBe("doll");
    expect(r.current_product).toBe("scarf");
    expect(r.products_priced).toEqual(["bag", "scarf"]);
    expect(r.outcome).toBe("preferences_saved");
  });

  it("prevents a duplicate second choice and 'None' as second choice", async () => {
    const dup = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { initialFirstChoice: "bag", initialSecondChoice: "bag" } }, deps);
    expect(dup.status).toBe(422);
    const none = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { initialFirstChoice: "bag", initialSecondChoice: "none" } }, deps);
    expect(none.status).toBe(422);
  });

  it("saves preferences without any contact details (also for unmeasured visitors)", async () => {
    const s = session({ measured: false, visitorId: null, originalSource: "unknown", utm: { source: null, medium: null, campaign: null, content: null } });
    const r = await handleSubmit({ session: s, outcome: "finished_none", exposures: [], response: { initialFirstChoice: "none", noneFeedbackText: "  Something for kids  " } }, deps);
    expect(r.status).toBe(200);
    expect(store.sessions[0]).toMatchObject({ measured: false, visitor_id: null, session_source: "unknown" });
    expect(store.responses[0]).toMatchObject({ none_feedback_text: "Something for kids", outcome: "finished_none", saved_explicitly: true });
    expect(store.quotes).toHaveLength(0);
  });

  it("keeps 'did not help' and 'not sure' exclusive and requires a displayed preview", async () => {
    const mixed = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { previewShown: true, previewHelp: ["color", "not_sure"] } }, deps);
    expect(mixed.status).toBe(422);
    const noPreview = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { previewShown: false, previewHelp: ["color"] } }, deps);
    expect(noPreview.status).toBe(422);
    const ok = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { previewShown: true, previewHelp: ["color", "design"] } }, deps);
    expect(ok.status).toBe(200);
  });

  it("allows at most two priorities and rejects bag hardware on other products", async () => {
    const three = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { priorities: ["price", "design", "comfort"] } }, deps);
    expect(three.status).toBe(400);
    const metalHeadband = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { currentProduct: "headband", conceptAnswers: { tag: "metal" } } }, deps);
    expect(metalHeadband.status).toBe(422);
    const bagOptsOnGloves = await handleSubmit({ session: session(), outcome: "preferences_saved", response: { currentProduct: "gloves", options: { size: { value: "small", source: "selected" } } } }, deps);
    expect(bagOptsOnGloves.status).toBe(422);
  });
});

describe("quote requests", () => {
  const response = {
    initialFirstChoice: "bag",
    initialSecondChoice: null,
    currentProduct: "bag",
    finalSize: "small",
    options: {
      size: { value: "small", source: "selected" },
      stitch: { value: "single_crochet", source: "default" },
      material: { value: "cotton_cord_3mm", source: "default" },
      color: { value: "teal", source: "selected" },
      tag: { value: "metal", source: "selected" },
    },
    optionsConfirmed: true,
    tagText: "سارة",
  };
  const quote = (over: Record<string, unknown> = {}) => ({ idempotencyKey: uuid(), email: "Visitor@Example.com", permission: true, product: "bag", size: "small", priceExposureId: null, ...over });

  it("needs an email and the permission tick", async () => {
    const s = session();
    expect((await handleQuote({ session: s, response, quote: quote({ email: "" }) }, deps)).status).toBe(400);
    expect((await handleQuote({ session: s, response, quote: quote({ permission: false }) }, deps)).status).toBe(400);
    expect(store.quotes).toHaveLength(0);
  });

  it("saves once per key, with the server's price and a reference", async () => {
    const s = session();
    const q = quote();
    const first = await handleQuote({ session: s, response, quote: q, exposures: [exposure("bag", "small")] }, deps);
    const again = await handleQuote({ session: s, response, quote: q }, deps);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
    expect(store.quotes).toHaveLength(1);
    const saved = store.quotes[0];
    expect(saved.reference).toMatch(/^KLQ-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(saved).toMatchObject({ email: "visitor@example.com", price_min: 40, price_max: 50, price_text: "40–50 JOD", contact_permission: true, measured: true });
    expect(saved.selection).toMatchObject({ tagText: "سارة", colour: "Teal (selected)", stitch: "Single crochet (default)" });
    expect(store.responses[0].outcome).toBe("quote_requested");
    // Simultaneous double click
    const k = quote();
    const results = await Promise.all([1, 2, 3].map(() => handleQuote({ session: s, response, quote: k }, deps)));
    expect(results.every((r) => r.body.ok)).toBe(true);
    expect(store.quotes).toHaveLength(2);
  });

  it("refuses the same key with different details", async () => {
    const s = session();
    const q = quote();
    await handleQuote({ session: s, response, quote: q }, deps);
    const r = await handleQuote({ session: s, response, quote: { ...q, email: "other@example.com" } }, deps);
    expect(r.status).toBe(409);
  });

  it("reports failure honestly and a retry saves exactly once", async () => {
    const s = session();
    const q = quote();
    store.failNextWrites = 1;
    await expect(handleQuote({ session: s, response, quote: q }, deps)).rejects.toThrow();
    expect(store.quotes).toHaveLength(0);
    const retry = await handleQuote({ session: s, response, quote: q }, deps);
    expect(retry.status).toBe(201);
    expect(store.quotes).toHaveLength(1);
  });

  it("gives concept products and Other a quote option", async () => {
    const s = session();
    const g = await handleQuote({ session: s, response: { currentProduct: "gloves", conceptAnswers: { style: "fingerless", tag: "not_sure" } }, quote: quote({ product: "gloves", size: null }) }, deps);
    expect(g.status).toBe(201);
    expect(store.quotes[0]).toMatchObject({ product: "gloves", price_text: "10 JOD" });
    const o = await handleQuote({ session: session(), response: { currentProduct: "other", otherText: "A pencil case" }, quote: quote({ product: "other", size: null }) }, deps);
    expect(o.status).toBe(201);
    expect(store.quotes[1]).toMatchObject({ product: "other", price_min: null, price_text: "Price to be discussed." });
  });

  it("generates well-formed references", () => {
    for (let i = 0; i < 20; i++) expect(quoteReference()).toMatch(/^KLQ-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  });
});

describe("dashboard and Excel export", () => {
  async function seed() {
    // Measured visitor A: bag, customizes, quote.
    const a = session();
    const ev = (name: string, extra: Record<string, unknown> = {}) => ({ eventId: uuid(), name, ...extra });
    await handleTrack({ session: a, events: [ev("experiment_view"), ev("customization_started", { product: "bag" })], exposures: [exposure("bag", "small"), exposure("bag", "large", 2)] }, deps);
    await handleQuote(
      { session: a, response: { initialFirstChoice: "bag", currentProduct: "bag", options: { size: { value: "small", source: "selected" } } }, quote: { idempotencyKey: uuid(), email: "a@example.com", permission: true, product: "bag", size: "small", priceExposureId: null } },
      deps,
    );
    // Measured visitor B: none of these.
    const b = session({ originalSource: "whatsapp", utm: { source: "whatsapp", medium: null, campaign: "collection_v1", content: null } });
    await handleTrack({ session: b, events: [ev("experiment_view")] }, deps);
    await handleSubmit({ session: b, outcome: "finished_none", response: { initialFirstChoice: "none", noneFeedbackText: "=HYPERLINK(\"http://x\")" } }, deps);
    // Unmeasured visitor C: quote for a doll, not linked to analytics.
    const c = session({ measured: false, visitorId: null, originalSource: "unknown", utm: { source: null, medium: null, campaign: null, content: null } });
    await handleQuote({ session: c, response: { initialFirstChoice: "doll", currentProduct: "doll" }, quote: { idempotencyKey: uuid(), email: "c@example.com", permission: true, product: "doll", size: null, priceExposureId: null } }, deps);
    // Internal check D.
    const d = session();
    await handleTrack({ session: d, events: [ev("experiment_view")] }, deps);
    await store.setSessionsInternal([d.sessionId], true);
    return { a, b, c, d };
  }

  it("uses unique measured visitors with clear denominators and keeps unmatched requests out of rates", async () => {
    await seed();
    const data = await store.load({ experimentId: "collection_discovery", version: "V1" });
    const dash = computeDashboard(data, cfg, parseFilter({}));
    expect(dash.totals.eligibleMeasuredVisitors).toBe(2);
    expect(dash.totals.internalExcluded).toBe(1);
    expect(dash.totals.quoteRequests).toBe(2);
    expect(dash.totals.quoteRequestsUnlinked).toBe(1);
    const rate = (l: string) => dash.rates.find((r) => r.label === l)!;
    expect([rate("Quote request rate").numerator, rate("Quote request rate").denominator]).toEqual([1, 2]);
    expect([rate("Customization start rate").numerator, rate("Customization start rate").denominator]).toEqual([1, 2]);
    expect([rate("Bag/scarf completion rate").numerator, rate("Bag/scarf completion rate").denominator]).toEqual([1, 1]);
    const withInternal = computeDashboard(data, cfg, { ...parseFilter({}), includeInternal: true });
    expect(withInternal.totals.eligibleMeasuredVisitors).toBe(3);
  });

  it("writes a real .xlsx with all sheets, safe text and no emails in the academic file", async () => {
    await seed();
    const data = await store.load({ experimentId: "collection_discovery", version: "V1" });
    const ctx = buildContext(data, cfg, parseFilter({}), "x".repeat(40));
    const buf = await buildWorkbook("academic", ctx);
    expect(buf.subarray(0, 2).toString()).toBe("PK"); // zip container = genuine xlsx
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      "Read_Me",
      "Experiment_Log",
      "Summary",
      "Visitor_Journeys",
      "Product_Preferences",
      "Price_Exposures",
      "Option_Selections",
      "Feedback_Demographics",
      "Events",
      "Quote_Requests",
      "Data_Dictionary",
    ]);
    expect(wb.getWorksheet("Visitor_Journeys")!.rowCount - 1).toBe(3); // internal excluded
    expect(wb.getWorksheet("Quote_Requests")!.rowCount - 1).toBe(2);
    expect(wb.getWorksheet("Visitor_Journeys")!.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    const all: string[] = [];
    wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => all.push(String(c.value)))));
    const text = all.join("\n");
    expect(text).not.toMatch(/@example\.com/);
    expect(text).not.toMatch(/KLQ-/);
    expect(text).not.toMatch(/HYPERLINK/);
    expect(text).toContain("Measured population");

    const contact = new ExcelJS.Workbook();
    await contact.xlsx.load((await buildWorkbook("contact", ctx)) as unknown as ArrayBuffer);
    const emails: string[] = [];
    contact.getWorksheet("Contact_Requests")!.eachRow((r) => emails.push(String(r.getCell(4).value)));
    expect(emails.slice(1).sort()).toEqual(["a@example.com", "c@example.com"]);

    const ft = new ExcelJS.Workbook();
    await ft.xlsx.load((await buildWorkbook("freetext", ctx)) as unknown as ArrayBuffer);
    const cells: string[] = [];
    ft.getWorksheet("Free_Text_Review")!.eachRow((r) => cells.push(String(r.getCell(4).value)));
    expect(cells).toContain("'=HYPERLINK(\"http://x\")");
  });

  it("neutralises spreadsheet formulas in every text cell", () => {
    for (const v of ["=1+1", "+cmd", "-2+3", "@SUM(A1)", "\tx", "＝1"]) expect(String(safeCell(v)).startsWith("'")).toBe(true);
    expect(safeCell("Hello")).toBe("Hello");
    expect(safeCell(-5)).toBe(-5);
  });
});

describe("browser answer builder", () => {
  it("sends free text only where it belongs and never the email", () => {
    const j = newJourney();
    j.initial = { first: "bag", second: null };
    j.currentProduct = "bag";
    j.otherText = "should not be sent";
    j.email = "x@example.com";
    j.bagScarf.bag.tagText = "Loop";
    const r = responseFromState(j);
    expect(r.otherText).toBeNull();
    expect(r.tagText).toBeNull(); // tag defaults to "No tag"
    expect(JSON.stringify(r)).not.toContain("x@example.com");
    expect(r.options).toMatchObject({ stitch: { source: "default" }, tag: { value: "none", source: "default" } });
  });
});

const PINNED_V1_HASH = "aedbabd3a49730aae1052dca9e80ee5844cf425bcaaf89846f5267a232d3258b";
