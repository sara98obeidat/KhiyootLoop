"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import logo from "../../../public/brand/khiyootloop-logo.png";
import { PRODUCTS, TAG_MATERIALS, availableColors, findOption } from "@/config/catalog";
import {
  CURRENT_VERSION,
  OTHER_PRICE_TEXT,
  formatPriceRange,
  getVersion,
  productEntry,
  type ChoiceId,
  type ExperimentVersionConfig,
  type PurposeId,
} from "@/config/experiment";
import { PrintButton } from "@/components/PrintButton";
import { STATE_KEY, Tracker, VISITOR_KEY, randomId, readJson, writeJson, type SessionPayload, type VisitorRecord } from "@/lib/research/client";
import type { ExposureInput } from "@/lib/research/validation";
import { BagScarfCustomizer } from "./BagScarfCustomizer";
import { ConceptForm } from "./ConceptForm";
import { ProductIcon } from "./ProductIcon";
import {
  newJourney,
  responseFromState,
  resumable,
  type BagScarf,
  type ExposureRecord,
  type JourneyState,
  type OptionField,
  type Step,
} from "./state";

const SECTION: Partial<Record<Step, string>> = {
  eligibility: "Before you start",
  choose: "Choose a product",
  none_feedback: "Your feedback",
  purpose: "Who it is for",
  price: "Estimated prices",
  stop_reason: "Your feedback",
  customize: "Options",
  questions: "A few quick questions",
  about: "About you",
  final: "Review",
  save_finish: "Finish",
};

function sessionPayload(s: JourneyState | null): SessionPayload | null {
  if (!s || s.adult !== true || s.measured === null) return null;
  return {
    sessionId: s.sessionId,
    visitorId: s.measured ? s.visitorId : null,
    version: s.version,
    measured: s.measured,
    originalSource: s.measured ? s.originalSource : s.sessionSource,
    utm: s.utm,
    referrerHost: s.referrerHost,
    deviceClass: s.deviceClass,
    cardOrder: s.cardOrder,
  };
}

function exposureInput(e: ExposureRecord) {
  return { exposureId: e.exposureId, product: e.product as ExposureInput["product"], size: e.size, context: e.context, sequence: e.sequence, shownAt: e.shownAt };
}

function choiceLabel(cfg: ExperimentVersionConfig, id: ChoiceId | null): string {
  if (!id) return "";
  if (id === "other") return "Other";
  if (id === "none") return cfg.noneLabel;
  return productEntry(cfg, id)?.label ?? id;
}

// One experiment per page: the latest journey state, read by event handlers and the tracker.
const live: { current: JourneyState | null } = { current: null };
const tracker = new Tracker(() => sessionPayload(live.current));

export function DiscoverExperiment() {
  const [s, setS] = useState<JourneyState | null>(null);
  const [resumed, setResumed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cfg: ExperimentVersionConfig = getVersion(s?.version ?? CURRENT_VERSION) ?? getVersion(CURRENT_VERSION)!;

  // Load (or start) the session in the browser only.
  /* eslint-disable react-hooks/set-state-in-effect -- browser storage can only be read after hydration */
  useEffect(() => {
    const saved = readJson<JourneyState>("session", STATE_KEY);
    const next = resumable(saved) ? saved : newJourney();
    live.current = next;
    setS(next);
    setResumed(Boolean(resumable(saved) && saved.step !== "intro" && saved.step !== "done"));
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!s) return;
    // Under-18 visitors: nothing is kept, not even in this browser.
    writeJson("session", STATE_KEY, s.adult === false ? null : s);
  }, [s]);

  useEffect(() => {
    const flush = () => void tracker.flush(true);
    const onVis = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const step = s?.step ?? "intro";
  useEffect(() => {
    if (step === "intro") return;
    headingRef.current?.focus();
    window.scrollTo({ top: 0 });
  }, [step]);

  /** Applies a change to a copy of the state and records activity time. */
  const mut = (fn: (d: JourneyState) => void): JourneyState => {
    const d = structuredClone(live.current ?? newJourney());
    fn(d);
    d.lastActivityAt = new Date().toISOString();
    live.current = d;
    setS(d);
    return d;
  };

  const track = 
    (name: string, extra: { product?: string | null; size?: string | null; priceExposureId?: string; props?: Record<string, string | number | boolean | null | string[]> } = {}) => {
      const d = live.current;
      if (!d) return;
      tracker.event({
        name,
        step: d.step,
        product: extra.product ?? undefined,
        size: extra.size ?? undefined,
        priceExposureId: extra.priceExposureId,
        props: extra.props,
      });
    };

  const syncAnswers = () => {
    if (live.current?.measured) tracker.response(responseFromState(live.current));
  };

  const go = 
    (to: Step, opts: { fn?: (d: JourneyState) => void; noHistory?: boolean } = {}) => {
      mut((d) => {
        opts.fn?.(d);
        if (!opts.noHistory && d.step !== to) d.history.push(d.step);
        d.step = to;
      });
      track("step_viewed", { props: { to } });
      syncAnswers();
    };

  const back = () => {
    const d = live.current;
    if (!d || !d.history.length) return;
    const prev = d.history[d.history.length - 1];
    mut((x) => {
      x.history.pop();
      x.step = prev;
      if (prev === "choose" && x.initial) x.chooseMode = "change";
    });
    track("step_viewed", { props: { to: prev, back: true } });
  };

  /** Records the exact estimates shown, then shows the price step. */
  const goPrice = 
    (product: ChoiceId) => {
      const d0 = live.current!;
      const context: ExposureRecord["context"] = d0.productsPriced.includes(product)
        ? "repeat_view"
        : d0.productsPriced.length
          ? "after_switch"
          : "first_price_view";
      const entry = productEntry(cfg, product);
      const sizes = entry ? entry.prices.map((p) => p.size) : ["to_discuss"];
      const now = new Date().toISOString();
      const records: ExposureRecord[] = sizes.map((size, i) => ({
        exposureId: randomId(),
        product,
        size,
        context,
        sequence: d0.exposures.length + i + 1,
        shownAt: now,
      }));
      go("price", {
        fn: (d) => {
          d.exposures.push(...records);
          if (!d.productsPriced.includes(product)) d.productsPriced.push(product);
        },
      });
      for (const r of records) {
        tracker.exposure(exposureInput(r));
        track("price_viewed", { product, size: r.size, priceExposureId: r.exposureId, props: { context, sequence: r.sequence } });
      }
    };

  if (!s || step === "intro") {
    return (
      <Intro
        cfg={cfg}
        onStart={() => {
          if (!live.current) live.current = newJourney();
          go("eligibility");
        }}
      />
    );
  }

  const heading = (text: string) => (
    <h1 ref={headingRef} tabIndex={-1} className="step-title">
      {text}
    </h1>
  );

  const backButton = s.history.length > 0 && step !== "done" && step !== "ineligible" && (
    <button type="button" className="btn btn-quiet btn-small no-print" onClick={back}>
      ← Back
    </button>
  );

  return (
    <div className="discover">
      <div className="discover-top no-print">
        {backButton}
        {SECTION[step] && <p className="discover-section">{SECTION[step]}</p>}
      </div>
      {resumed && step !== "done" && (
        <p className="notice notice-info small" role="status">
          Welcome back. We kept the answers you gave in this browser tab.{" "}
          <button type="button" className="link-button" onClick={() => setResumed(false)}>
            Dismiss
          </button>
        </p>
      )}
      {step === "eligibility" && (
        <EligibilityStep
          cfg={cfg}
          heading={heading}
          onDone={(adult, measured) => {
            if (!adult) {
              writeJson("session", STATE_KEY, null);
              mut((d) => {
                d.adult = false;
                d.step = "ineligible";
                d.history = [];
              });
              return;
            }
            let visitor: VisitorRecord | null = null;
            if (measured) {
              visitor = readJson<VisitorRecord>("local", VISITOR_KEY);
              if (!visitor || typeof visitor.visitorId !== "string") {
                visitor = { visitorId: randomId(), originalSource: live.current!.sessionSource, firstSeenAt: new Date().toISOString() };
                writeJson("local", VISITOR_KEY, visitor);
              }
            }
            mut((d) => {
              d.adult = true;
              d.measured = measured;
              d.visitorId = visitor?.visitorId ?? null;
              d.originalSource = visitor?.originalSource ?? d.sessionSource;
            });
            if (measured && !live.current!.once.includes("view")) {
              mut((d) => void d.once.push("view"));
              track("experiment_view", { props: { device: live.current!.deviceClass } });
            }
            go("choose", { fn: (d) => void (d.chooseMode = d.initial ? "change" : "initial") });
            if (!live.current!.once.includes("cards")) {
              mut((d) => void d.once.push("cards"));
              track("product_cards_viewed", { props: { card_order: live.current!.cardOrder } });
            }
          }}
        />
      )}
      {step === "ineligible" && (
        <div className="card discover-card">
          {heading("Thank you for your interest")}
          <p>This study is only for adults aged 18 and above, so we have not recorded any of your answers.</p>
          <p>You are welcome to follow KhiyootLoop for future collections.</p>
        </div>
      )}
      {step === "choose" && (
        <ChooseStep
          key={s.chooseMode}
          cfg={cfg}
          s={s}
          heading={heading}
          onChangeWorking={(fn) => mut(fn)}
          onSubmitInitial={(first, second) => {
            mut((d) => {
              d.initial = { first, second };
              d.currentProduct = first;
            });
            track("initial_preference_saved", {
              product: first,
              props: { first_choice: first, second_choice: second, card_order: live.current!.cardOrder },
            });
            if (first === "none") go("none_feedback");
            else go("purpose");
          }}
          onSubmitChange={(next) => {
            const d0 = live.current!;
            const from = d0.currentProduct;
            if (from !== next) {
              track(d0.productsPriced.length ? "product_changed_after_price" : "product_changed_before_price", {
                product: next,
                props: { from_product: from, to_product: next },
              });
            }
            mut((d) => {
              d.currentProduct = next;
              d.readyDesigned = null;
            });
            if (next === "none") go("none_feedback");
            else if (!live.current!.purpose) go("purpose");
            else goPrice(next);
          }}
        />
      )}
      {step === "purpose" && (
        <PurposeStep
          cfg={cfg}
          value={s.purpose}
          heading={heading}
          onSubmit={(p) => {
            mut((d) => void (d.purpose = p));
            track("buying_purpose_saved", { props: { purpose: p } });
            goPrice(live.current!.currentProduct!);
          }}
        />
      )}
      {step === "price" && s.currentProduct && s.currentProduct !== "none" && (
        <PriceStep
          cfg={cfg}
          product={s.currentProduct}
          otherText={s.otherText}
          heading={heading}
          onContinue={() => {
            const product = live.current!.currentProduct!;
            track("price_continue", { product });
            go("customize", { fn: (d) => void (d.priceAction = "continue") });
            if (!live.current!.once.includes(`custom:${product}`)) {
              mut((d) => void d.once.push(`custom:${product}`));
              const entry = productEntry(cfg, product);
              track("customization_started", { product, props: { kind: entry?.kind ?? "other" } });
            }
          }}
          onSwitch={() => go("choose", { fn: (d) => void ((d.priceAction = "switch"), (d.chooseMode = "change")) })}
          onFinish={() => {
            track("finish_for_now", { product: live.current!.currentProduct });
            go("stop_reason", { fn: (d) => void (d.priceAction = "finish") });
          }}
        />
      )}
      {step === "stop_reason" && (
        <StopReasonStep
          cfg={cfg}
          s={s}
          heading={heading}
          onChange={(fn) => mut(fn)}
          onContinue={() => go("about", { fn: (d) => void (d.saveKind = "finished_early") })}
        />
      )}
      {step === "none_feedback" && (
        <div className="card discover-card">
          {heading("Thank you, that is useful to know")}
          <p>You do not need to continue. If you like, tell us what would interest you instead.</p>
          <div className="form-row">
            <label className="field" htmlFor="none-feedback">
              What kind of product or design would interest you? <span className="optional">(optional)</span>
            </label>
            <textarea
              id="none-feedback"
              rows={4}
              maxLength={500}
              dir="auto"
              value={s.noneFeedback}
              onChange={(e) => mut((d) => void (d.noneFeedback = e.target.value))}
            />
            <p className="hint">Up to 500 characters. Please do not include personal details.</p>
          </div>
          <div className="cta-row">
            <button type="button" className="btn btn-primary btn-block" onClick={() => go("about", { fn: (d) => void (d.saveKind = "finished_none") })}>
              Continue to finish
            </button>
          </div>
        </div>
      )}
      {step === "customize" && s.currentProduct && (
        <CustomizeStep
          cfg={cfg}
          s={s}
          heading={heading}
          mut={mut}
          track={track}
          onDone={(readyDesigned) => {
            const product = live.current!.currentProduct!;
            if (readyDesigned) {
              track("ready_designed_selected", { product });
            } else if (product === "bag" || product === "scarf") {
              const bs = live.current!.bagScarf[product];
              const props: Record<string, string | boolean | null> = { kind: "configurator", has_tag_text: bs.tagText.trim().length > 0 };
              for (const f of ["size", "stitch", "material", "color", "tag"] as OptionField[]) {
                props[f] = bs.opts[f]?.value ?? null;
                props[`${f}_source`] = bs.opts[f]?.source ?? null;
              }
              track("options_confirmed", { product, size: bs.opts.size?.value, props });
            } else {
              const c = live.current!.concept[product];
              const props: Record<string, string | boolean | null> = { kind: product === "other" ? "other" : "concept", has_features_text: Boolean(c?.features.trim()) };
              for (const [k, v] of Object.entries(c?.answers ?? {})) props[k] = v;
              track("options_confirmed", { product, props });
            }
            go("questions", {
              fn: (d) => {
                d.readyDesigned = product === "bag" || product === "scarf" ? readyDesigned : null;
                if (!readyDesigned && (product === "bag" || product === "scarf")) d.bagScarf[product].confirmed = true;
              },
            });
          }}
        />
      )}
      {step === "questions" && (
        <QuestionsStep
          cfg={cfg}
          s={s}
          heading={heading}
          onChange={(fn) => mut(fn)}
          onContinue={() => go("about", { fn: (d) => void (d.saveKind = null) })}
        />
      )}
      {step === "about" && (
        <AboutStep
          cfg={cfg}
          s={s}
          heading={heading}
          onChange={(fn) => mut(fn)}
          onContinue={() => {
            const kind = live.current!.saveKind;
            go(kind ? "save_finish" : "final");
            if (!kind) track("review_opened", { product: live.current!.currentProduct });
          }}
        />
      )}
      {(step === "final" || step === "save_finish") && (
        <FinishStep
          cfg={cfg}
          s={s}
          heading={heading}
          quoteMode={step === "final"}
          onChange={(fn) => mut(fn)}
          track={track}
          flush={() => void tracker.flush()}
          onSaved={(result) => {
            go("done", {
              noHistory: true,
              fn: (d) => {
                d.result = result;
                d.history = [];
              },
            });
          }}
        />
      )}
      {step === "done" && s.result && (
        <DoneStep
          cfg={cfg}
          s={s}
          heading={heading}
          onRestart={() => {
            writeJson("session", STATE_KEY, null);
            const fresh = newJourney();
            live.current = fresh;
            setS(fresh);
            setResumed(false);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

type Heading = (text: string) => React.ReactNode;
type Mutate = (fn: (d: JourneyState) => void) => void;

function Intro({ cfg, onStart }: { cfg: ExperimentVersionConfig; onStart: () => void }) {
  return (
    <section className="discover-hero" aria-labelledby="discover-title">
      <div className="discover-hero-logo">
        <Image src={logo} alt="KhiyootLoop logo" priority className="hero-logo" />
      </div>
      <div>
        <h1 id="discover-title">{cfg.headline}</h1>
        <p className="lead">{cfg.supportingText}</p>
        <button type="button" className="btn btn-primary" onClick={onStart}>
          {cfg.primaryCta}
        </button>
        <p className="small muted" style={{ marginTop: 16 }}>{cfg.testingNote}</p>
      </div>
    </section>
  );
}

function EligibilityStep({
  cfg,
  heading,
  onDone,
}: {
  cfg: ExperimentVersionConfig;
  heading: Heading;
  onDone: (adult: boolean, measured: boolean) => void;
}) {
  const [adult, setAdult] = useState<"yes" | "no" | null>(null);
  const [measure, setMeasure] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="card discover-card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!adult) return setError("Please answer whether you are 18 or older.");
        if (adult === "no") return onDone(false, false);
        if (!measure) return setError("Please choose whether we may save your answers as you go.");
        onDone(true, measure === "yes");
      }}
    >
      {heading("Before you start")}
      <p>{cfg.researchNotice}</p>
      <fieldset>
        <legend>Are you 18 or older?</legend>
        <div className="chips">
          <label className="chip">
            <input type="radio" name="adult" checked={adult === "yes"} onChange={() => (setAdult("yes"), setError(null))} />
            <span>Yes, I am 18 or older</span>
          </label>
          <label className="chip">
            <input type="radio" name="adult" checked={adult === "no"} onChange={() => (setAdult("no"), setError(null))} />
            <span>No, I am under 18</span>
          </label>
        </div>
      </fieldset>
      {adult !== "no" && (
        <fieldset>
          <legend>Saving your answers</legend>
          <p className="small">{cfg.measurementChoiceText}</p>
          <div className="options">
            <label className="option">
              <input type="radio" name="measure" checked={measure === "yes"} onChange={() => (setMeasure("yes"), setError(null))} />
              <span>
                <span className="opt-label">Yes, save my answers as I go</span>
                <span className="opt-desc">Anonymous. Includes which steps you view.</span>
              </span>
            </label>
            <label className="option">
              <input type="radio" name="measure" checked={measure === "no"} onChange={() => (setMeasure("no"), setError(null))} />
              <span>
                <span className="opt-label">No, only save if I press a save button</span>
                <span className="opt-desc">You can still use every part of this page.</span>
              </span>
            </label>
          </div>
        </fieldset>
      )}
      <details className="small">
        <summary>Privacy notice</summary>
        <p style={{ marginTop: 8 }}>{cfg.privacyNotice}</p>
      </details>
      <div aria-live="assertive">{error && <p className="field-error" role="alert">{error}</p>}</div>
      <div className="cta-row">
        <button type="submit" className="btn btn-primary btn-block">
          Continue
        </button>
      </div>
    </form>
  );
}

function ChooseStep({
  cfg,
  s,
  heading,
  onChangeWorking,
  onSubmitInitial,
  onSubmitChange,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  onChangeWorking: Mutate;
  onSubmitInitial: (first: ChoiceId, second: ChoiceId | null) => void;
  onSubmitChange: (next: ChoiceId) => void;
}) {
  const change = s.chooseMode === "change" && s.initial !== null;
  const [pick, setPick] = useState<ChoiceId | null>(change ? s.currentProduct : s.firstChoice);
  const [error, setError] = useState<string | null>(null);
  const second = s.secondChoice;
  const cards: { id: ChoiceId; label: string; blurb?: string }[] = [
    ...s.cardOrder.map((id) => {
      const e = productEntry(cfg, id)!;
      return { id: id as ChoiceId, label: e.label, blurb: e.blurb };
    }),
    { id: "other", label: cfg.otherLabel },
    { id: "none", label: cfg.noneLabel },
  ];
  const secondOptions = cards.filter((c) => c.id !== "none" && c.id !== pick);

  function select(id: ChoiceId) {
    setError(null);
    setPick(id);
    if (!change) {
      onChangeWorking((d) => {
        d.firstChoice = id;
        if (d.secondChoice === id || id === "none") d.secondChoice = null;
      });
    }
  }

  return (
    <form
      className="discover-card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!pick) {
          setError("Please choose one option to continue.");
          document.getElementById(`card-${cards[0].id}`)?.focus();
          return;
        }
        if (change) onSubmitChange(pick);
        else onSubmitInitial(pick, pick === "none" ? null : second);
      }}
    >
      {heading(change ? "Explore a different product" : cfg.productQuestion)}
      {change ? (
        <p className="muted">Your first answer is already saved. Choose any product to see its estimated prices.</p>
      ) : (
        <p className="muted">Choose one to continue. You will see estimated prices after this step.</p>
      )}
      <fieldset>
        <legend className="visually-hidden">{change ? "Product to explore" : "First choice (required)"}</legend>
        <div className="product-grid">
          {cards.map((c) => (
            <label key={c.id} className={`product-choice${c.id === "other" || c.id === "none" ? " product-choice-extra" : ""}`}>
              <input id={`card-${c.id}`} type="radio" name="first" value={c.id} checked={pick === c.id} onChange={() => select(c.id)} />
              <span className="product-choice-icon"><ProductIcon id={c.id} /></span>
              <span className="product-choice-label">{c.label}</span>
              {c.blurb && <span className="product-choice-blurb">{c.blurb}</span>}
            </label>
          ))}
        </div>
      </fieldset>
      {pick === "other" && (
        <div className="form-row">
          <label className="field" htmlFor="other-text">
            Which product? <span className="optional">(optional)</span>
          </label>
          <input
            id="other-text"
            type="text"
            maxLength={200}
            dir="auto"
            value={s.otherText}
            onChange={(e) => onChangeWorking((d) => void (d.otherText = e.target.value))}
          />
        </div>
      )}
      {!change && pick && pick !== "none" && (
        <fieldset>
          <legend>
            Second choice <span className="optional">(optional)</span>
          </legend>
          <div className="chips">
            <label className="chip">
              <input type="radio" name="second" checked={second === null} onChange={() => onChangeWorking((d) => void (d.secondChoice = null))} />
              <span>No second choice</span>
            </label>
            {secondOptions.map((c) => (
              <label key={c.id} className="chip">
                <input type="radio" name="second" checked={second === c.id} onChange={() => onChangeWorking((d) => void (d.secondChoice = c.id))} />
                <span>{c.id === "other" ? "Other" : c.label}</span>
              </label>
            ))}
          </div>
          {second === "other" && pick !== "other" && (
            <div className="form-row" style={{ marginTop: 12 }}>
              <label className="field" htmlFor="other-text-2">
                Which product? <span className="optional">(optional)</span>
              </label>
              <input
                id="other-text-2"
                type="text"
                maxLength={200}
                dir="auto"
                value={s.otherText}
                onChange={(e) => onChangeWorking((d) => void (d.otherText = e.target.value))}
              />
            </div>
          )}
        </fieldset>
      )}
      <div aria-live="assertive">{error && <p className="field-error" role="alert">{error}</p>}</div>
      <div className="cta-row">
        <button type="submit" className="btn btn-primary btn-block">
          Continue
        </button>
      </div>
    </form>
  );
}

function PurposeStep({
  cfg,
  value,
  heading,
  onSubmit,
}: {
  cfg: ExperimentVersionConfig;
  value: PurposeId | null;
  heading: Heading;
  onSubmit: (p: PurposeId) => void;
}) {
  const [pick, setPick] = useState<PurposeId | null>(value);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="card discover-card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!pick) return setError("Please choose one option to continue.");
        onSubmit(pick);
      }}
    >
      {heading(cfg.purposeQuestion)}
      <fieldset>
        <legend className="visually-hidden">{cfg.purposeQuestion}</legend>
        <div className="options">
          {cfg.purposes.map((p) => (
            <label key={p.id} className="option">
              <input type="radio" name="purpose" checked={pick === p.id} onChange={() => (setPick(p.id), setError(null))} />
              <span className="opt-label">{p.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-live="assertive">{error && <p className="field-error" role="alert">{error}</p>}</div>
      <div className="cta-row">
        <button type="submit" className="btn btn-primary btn-block">
          Continue
        </button>
      </div>
    </form>
  );
}

function PriceStep({
  cfg,
  product,
  otherText,
  heading,
  onContinue,
  onSwitch,
  onFinish,
}: {
  cfg: ExperimentVersionConfig;
  product: ChoiceId;
  otherText: string;
  heading: Heading;
  onContinue: () => void;
  onSwitch: () => void;
  onFinish: () => void;
}) {
  const entry = productEntry(cfg, product);
  return (
    <div className="card discover-card">
      {heading(entry ? `${entry.label}: estimated prices` : "Other: price to be discussed")}
      {entry?.kind === "concept" && (
        <p>
          <span className="badge concept-badge">{cfg.conceptLabel}</span>
        </p>
      )}
      {entry ? (
        <table className="spec price-table">
          <caption className="visually-hidden">Estimated prices for {entry.label.toLowerCase()}</caption>
          <tbody>
            {entry.prices.map((p) => (
              <tr key={p.size}>
                <th scope="row">
                  {p.sizeLabel}
                  {p.dimensionsLabel && <span className="opt-desc">{p.dimensionsLabel}</span>}
                </th>
                <td className="price-cell">{formatPriceRange(p, cfg.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          {otherText.trim() && (
            <p>
              You mentioned: <q dir="auto">{otherText.trim()}</q>
            </p>
          )}
          <p className="price">{OTHER_PRICE_TEXT}</p>
        </>
      )}
      <p className="notice notice-info small">{cfg.priceDisclosure}</p>
      <div className="stack-buttons">
        <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>
          Continue with this product
        </button>
        <button type="button" className="btn btn-secondary btn-block" onClick={onSwitch}>
          Explore a different product
        </button>
        <button type="button" className="btn btn-quiet btn-block" onClick={onFinish}>
          Finish for now
        </button>
      </div>
    </div>
  );
}

function StopReasonStep({
  cfg,
  s,
  heading,
  onChange,
  onContinue,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  onChange: Mutate;
  onContinue: () => void;
}) {
  return (
    <div className="card discover-card">
      {heading("Thank you for exploring")}
      <fieldset>
        <legend>
          What stopped you from continuing? <span className="optional">(optional, choose any)</span>
        </legend>
        <div className="chips">
          {cfg.stopReasons.map((r) => (
            <label key={r.id} className="chip">
              <input
                type="checkbox"
                checked={s.stopReasons.includes(r.id)}
                onChange={(e) =>
                  onChange((d) => {
                    const on = e.target.checked;
                    if (r.id === "prefer_not") d.stopReasons = on ? ["prefer_not"] : [];
                    else {
                      d.stopReasons = d.stopReasons.filter((x) => x !== "prefer_not" && x !== r.id);
                      if (on) d.stopReasons.push(r.id);
                    }
                  })
                }
              />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {s.stopReasons.includes("other") && (
        <div className="form-row">
          <label className="field" htmlFor="stop-other">
            Please specify <span className="optional">(optional)</span>
          </label>
          <input id="stop-other" type="text" maxLength={300} dir="auto" value={s.stopOtherText} onChange={(e) => onChange((d) => void (d.stopOtherText = e.target.value))} />
        </div>
      )}
      <div className="cta-row">
        <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>
          Continue to finish
        </button>
      </div>
    </div>
  );
}

function CustomizeStep({
  cfg,
  s,
  heading,
  mut,
  track,
  onDone,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  mut: (fn: (d: JourneyState) => void) => JourneyState;
  track: (name: string, extra?: { product?: string | null; size?: string | null; props?: Record<string, string | number | boolean | null | string[]> }) => void;
  onDone: (readyDesigned: boolean) => void;
}) {
  const product = s.currentProduct!;
  const entry = productEntry(cfg, product);
  const previewStatus = (status: "ready" | "error" | "missing", baseId: string | null) => {
    const key = `preview:${status}:${product}:${baseId ?? "none"}`;
    const before = s.once.includes(key);
    const firstReady = status === "ready" && !s.previewShownFor.includes(product);
    if (before && !firstReady) return;
    mut((x) => {
      if (status === "ready" && !x.previewShownFor.includes(product)) x.previewShownFor.push(product);
      if (!x.once.includes(key)) x.once.push(key);
    });
    // Count each product's first successful, visible preview; record each distinct failure once.
    if (firstReady) track("preview_viewed", { product, props: { base_id: baseId } });
    if (status !== "ready" && !before) {
      track("preview_error", { product, props: { reason: status === "missing" ? "no_base_image" : "render_failed", base_id: baseId } });
    }
  };

  if (entry?.kind === "configurator") {
    const p = product as BagScarf;
    const bs = s.bagScarf[p];
    return (
      <div className="discover-card">
        <div className="visually-hidden">{heading(`Choose your ${PRODUCTS[p].name.toLowerCase()} options`)}</div>
        <BagScarfCustomizer
          cfg={cfg}
          entry={entry}
          state={bs}
          onOption={(field, value) => {
            mut((d) => {
              const st = d.bagScarf[p];
              st.opts[field] = { value, source: "selected" };
              st.confirmed = false;
              if (field === "material") {
                const avail = availableColors(p, value);
                if (st.opts.color && !avail.some((c) => c.id === st.opts.color!.value) && avail[0]) {
                  st.opts.color = { value: avail[0].id, source: "default" };
                }
              }
            });
            track("option_changed", { product, props: { field, value } });
          }}
          onTagText={(t) => mut((d) => void ((d.bagScarf[p].tagText = t), (d.bagScarf[p].confirmed = false)))}
          onConfirm={() => onDone(false)}
          onReadyDesigned={() => onDone(true)}
          onPreview={previewStatus}
        />
      </div>
    );
  }

  const c = s.concept[product] ?? { answers: {}, features: "" };
  return (
    <div>
      <div className="visually-hidden">{heading(entry ? `Your preferences for ${entry.label.toLowerCase()}` : "Tell us about the piece you have in mind")}</div>
      <ConceptForm
        cfg={cfg}
        entry={entry}
        otherText={s.otherText.trim()}
        answers={c.answers}
        features={c.features}
        onAnswer={(q, a) => {
          mut((d) => {
            const cur = d.concept[product] ?? { answers: {}, features: "" };
            if (a === null) delete cur.answers[q];
            else cur.answers[q] = a;
            d.concept[product] = cur;
          });
          track("option_changed", { product, props: { field: q, value: a } });
        }}
        onFeatures={(t) =>
          mut((d) => {
            const cur = d.concept[product] ?? { answers: {}, features: "" };
            cur.features = t;
            d.concept[product] = cur;
          })
        }
        onContinue={() => onDone(false)}
      />
    </div>
  );
}

function QuestionsStep({
  cfg,
  s,
  heading,
  onChange,
  onContinue,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  onChange: Mutate;
  onContinue: () => void;
}) {
  const showPreviewQ = s.currentProduct !== null && s.previewShownFor.includes(s.currentProduct) && s.readyDesigned !== true;
  const exclusive = new Set(cfg.previewHelpOptions.filter((o) => o.exclusive).map((o) => o.id));
  return (
    <div className="card discover-card">
      {heading("A few quick questions")}
      <p className="muted">All questions on this page are optional.</p>
      {showPreviewQ && (
        <>
          <fieldset>
            <legend>
              What, if anything, did this preview help you decide? <span className="optional">(optional, choose any)</span>
            </legend>
            <div className="chips">
              {cfg.previewHelpOptions.map((o) => (
                <label key={o.id} className="chip">
                  <input
                    type="checkbox"
                    checked={s.previewHelp.includes(o.id)}
                    onChange={(e) =>
                      onChange((d) => {
                        const on = e.target.checked;
                        if (!on) d.previewHelp = d.previewHelp.filter((x) => x !== o.id);
                        else if (exclusive.has(o.id)) d.previewHelp = [o.id];
                        else d.previewHelp = [...d.previewHelp.filter((x) => !exclusive.has(x)), o.id];
                      })
                    }
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <p className="hint">&ldquo;It did not help me decide&rdquo; and &ldquo;I am not sure&rdquo; replace any other answer here.</p>
          </fieldset>
          <div className="form-row">
            <label className="field" htmlFor="unclear">
              What is still unclear about the finished product? <span className="optional">(optional)</span>
            </label>
            <textarea id="unclear" rows={3} maxLength={500} dir="auto" value={s.previewUnclear} onChange={(e) => onChange((d) => void (d.previewUnclear = e.target.value))} />
          </div>
        </>
      )}
      <fieldset>
        <legend>
          What is the longest you would be willing to wait for production, excluding delivery? <span className="optional">(optional)</span>
        </legend>
        <p className="hint" style={{ marginTop: -4, marginBottom: 8 }}>This is a preference question, not a promised production time.</p>
        <div className="chips">
          {cfg.waitOptions.map((o) => (
            <label key={o.id} className="chip">
              <input type="radio" name="wait" checked={s.wait === o.id} onChange={() => onChange((d) => void (d.wait = o.id))} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
        {s.wait && (
          <button type="button" className="link-button small" onClick={() => onChange((d) => void (d.wait = null))}>
            Clear this answer
          </button>
        )}
      </fieldset>
      <fieldset>
        <legend>
          Which TWO factors would matter most when choosing a crochet product? <span className="optional">(optional, up to {cfg.maxPriorities})</span>
        </legend>
        <div className="chips">
          {cfg.priorityOptions.map((o) => {
            const checked = s.priorities.includes(o.id);
            const full = !checked && s.priorities.length >= cfg.maxPriorities;
            return (
              <label key={o.id} className={`chip${full ? " chip-disabled" : ""}`}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={full}
                  onChange={(e) =>
                    onChange((d) => {
                      d.priorities = e.target.checked ? [...d.priorities, o.id].slice(0, cfg.maxPriorities) : d.priorities.filter((x) => x !== o.id);
                    })
                  }
                />
                <span>{o.label}</span>
              </label>
            );
          })}
        </div>
        <p className="hint" aria-live="polite">
          {s.priorities.length} of {cfg.maxPriorities} chosen.{s.priorities.length >= cfg.maxPriorities ? " Untick one to choose another." : ""}
        </p>
        {s.priorities.includes("other") && (
          <div className="form-row">
            <label className="field" htmlFor="prio-other">
              Please specify <span className="optional">(optional)</span>
            </label>
            <input id="prio-other" type="text" maxLength={200} dir="auto" value={s.prioritiesOther} onChange={(e) => onChange((d) => void (d.prioritiesOther = e.target.value))} />
          </div>
        )}
      </fieldset>
      <div className="cta-row">
        <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}

function AboutStep({
  cfg,
  s,
  heading,
  onChange,
  onContinue,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  onChange: Mutate;
  onContinue: () => void;
}) {
  return (
    <div className="card discover-card">
      {heading("About you (optional)")}
      <p className="muted">These questions describe you, not a gift recipient. You can skip them.</p>
      <fieldset>
        <legend>
          Gender <span className="optional">(optional)</span>
        </legend>
        <div className="chips">
          {cfg.genderOptions.map((o) => (
            <label key={o.id} className="chip">
              <input type="radio" name="gender" checked={s.gender === o.id} onChange={() => onChange((d) => void (d.gender = o.id))} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
        {s.gender && (
          <button type="button" className="link-button small" onClick={() => onChange((d) => void ((d.gender = null), (d.genderSelf = "")))}>
            Clear this answer
          </button>
        )}
        {s.gender === "self_describe" && (
          <div className="form-row" style={{ marginTop: 8 }}>
            <label className="field" htmlFor="gender-self">
              Self-description <span className="optional">(optional)</span>
            </label>
            <input id="gender-self" type="text" maxLength={60} dir="auto" value={s.genderSelf} onChange={(e) => onChange((d) => void (d.genderSelf = e.target.value))} />
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend>
          Age group <span className="optional">(optional)</span>
        </legend>
        <div className="chips">
          {cfg.ageOptions.map((o) => (
            <label key={o.id} className="chip">
              <input type="radio" name="age" checked={s.age === o.id} onChange={() => onChange((d) => void (d.age = o.id))} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
        {s.age && (
          <button type="button" className="link-button small" onClick={() => onChange((d) => void (d.age = null))}>
            Clear this answer
          </button>
        )}
      </fieldset>
      <div className="cta-row">
        <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}

/** Plain-language summary of the current selection (no ids). */
function SelectionSummary({ cfg, s }: { cfg: ExperimentVersionConfig; s: JourneyState }) {
  const product = s.currentProduct;
  const entry = productEntry(cfg, product);
  const rows: [string, React.ReactNode][] = [];
  rows.push(["Product", product === "other" ? `Other${s.otherText.trim() ? `: ${s.otherText.trim()}` : ""}` : choiceLabel(cfg, product)]);
  if (entry?.kind === "concept") rows.push(["Status", cfg.conceptLabel]);
  if ((product === "bag" || product === "scarf") && entry) {
    const bs = s.bagScarf[product];
    if (s.readyDesigned) rows.push(["Design", "I would prefer a ready-designed piece"]);
    else {
      const def = PRODUCTS[product];
      const size = entry.prices.find((p) => p.size === bs.opts.size?.value);
      if (size) rows.push(["Size", `${size.sizeLabel}${size.dimensionsLabel ? ` (${size.dimensionsLabel})` : ""}`]);
      rows.push(["Stitch", findOption(def.stitches, bs.opts.stitch?.value)?.label ?? "—"]);
      rows.push(["Yarn", findOption(def.materials, bs.opts.material?.value)?.label ?? "—"]);
      rows.push(["Colour", findOption(def.colors, bs.opts.color?.value)?.label ?? "—"]);
      const tag = bs.opts.tag?.value ?? "none";
      rows.push(["Tag", tag === "none" ? "No tag" : (findOption(TAG_MATERIALS, tag)?.label ?? tag)]);
      if (tag !== "none" && bs.tagText.trim()) rows.push(["Tag text", <span key="t" className="tag-exact" dir="auto">{bs.tagText.trim()}</span>]);
    }
  }
  if (entry?.kind === "concept" || product === "other") {
    const c = s.concept[product!];
    const qs = entry ? cfg.conceptQuestions[entry.id as keyof ExperimentVersionConfig["conceptQuestions"]] : [];
    for (const q of qs) {
      const a = c?.answers[q.id];
      if (a) rows.push([q.label, q.options.find((o) => o.id === a)?.label ?? a]);
    }
    const tag = c?.answers.tag;
    if (tag) rows.push(["Tag", tag === "none" ? "No tag" : tag === "not_sure" ? "Not sure" : (findOption(TAG_MATERIALS, tag)?.label ?? tag)]);
    if (c?.features.trim()) rows.push(["Features you described", <span key="f" dir="auto">{c.features.trim()}</span>]);
  }
  rows.push(["Estimated price", priceText(cfg, s)]);
  return (
    <table className="spec">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k}>
            <th scope="row">{k}</th>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function priceText(cfg: ExperimentVersionConfig, s: JourneyState): string {
  const product = s.currentProduct;
  const entry = productEntry(cfg, product);
  if (!entry) return OTHER_PRICE_TEXT;
  if (entry.kind === "configurator" && !s.readyDesigned) {
    const size = entry.prices.find((p) => p.size === s.bagScarf[entry.id as BagScarf].opts.size?.value);
    if (size) return `${formatPriceRange(size, cfg.currency)} (estimate)`;
  }
  return `${entry.prices.map((p) => (entry.prices.length > 1 ? `${p.sizeLabel}: ` : "") + formatPriceRange(p, cfg.currency)).join("; ")} (estimate)`;
}

function FinishStep({
  cfg,
  s,
  heading,
  quoteMode,
  onChange,
  track,
  flush,
  onSaved,
}: {
  cfg: ExperimentVersionConfig;
  s: JourneyState;
  heading: Heading;
  quoteMode: boolean;
  onChange: Mutate;
  track: (name: string, extra?: { product?: string | null; size?: string | null; props?: Record<string, string | number | boolean | null | string[]> }) => void;
  flush: () => void;
  onSaved: (r: NonNullable<JourneyState["result"]>) => void;
}) {
  const [busy, setBusy] = useState<null | "quote" | "save">(null);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const hpRef = useRef<HTMLInputElement>(null);
  const product = s.currentProduct;
  const entry = productEntry(cfg, product);
  const size = entry?.kind === "configurator" && !s.readyDesigned ? (s.bagScarf[entry.id as BagScarf].opts.size?.value ?? null) : entry?.prices.length === 1 ? entry.prices[0].size : null;
  const exposure = [...s.exposures].reverse().find((e) => e.product === product && (size ? e.size === size : true));

  async function send(kind: "quote" | "save") {
    if (busyRef.current) return;
    const d = s;
    const session = sessionPayload(d);
    if (!session) return;
    setError(null);
    if (kind === "quote") {
      const fe: Record<string, string> = {};
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email.trim())) fe.email = "Please enter a valid email address.";
      if (!d.permission) fe.permission = "Please tick the box so we may contact you about this request.";
      setFieldErrors(fe);
      if (Object.keys(fe).length) {
        document.getElementById(fe.email ? "q-email" : "q-permission")?.focus();
        return;
      }
    }
    busyRef.current = true;
    setBusy(kind);
    let quoteKey = d.quoteKey;
    if (kind === "quote") {
      const fingerprint = JSON.stringify([product, size, d.email.trim().toLowerCase(), responseFromState(d)]);
      if (!quoteKey || d.quoteKeyFor !== fingerprint) {
        quoteKey = randomId();
        onChange((x) => void ((x.quoteKey = quoteKey), (x.quoteKeyFor = fingerprint)));
      }
      track("quote_request_clicked", { product, size });
    }
    flush();
    const body: Record<string, unknown> = {
      session,
      exposures: d.exposures.map(exposureInput),
      response: responseFromState(d),
      website: hpRef.current?.value ?? "",
    };
    if (kind === "quote") {
      body.quote = {
        idempotencyKey: quoteKey,
        email: d.email.trim(),
        permission: d.permission,
        product,
        size: entry?.kind === "configurator" ? size : entry ? (entry.prices.length === 1 ? entry.prices[0].size : null) : null,
        priceExposureId: exposure?.exposureId ?? null,
      };
    } else {
      body.outcome = quoteMode ? "preferences_saved" : (d.saveKind ?? "preferences_saved");
    }
    try {
      const res = await fetch(kind === "quote" ? "/api/discover/quote" : "/api/discover/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        if (kind === "quote") {
          track("quote_request_saved", { product, size, props: { duplicate: Boolean(data.duplicate) } });
          onSaved({ kind: "quote", reference: data.quote.reference, at: data.quote.createdAt, priceText: data.quote.priceText });
        } else {
          track("preferences_saved", { product, props: { outcome: String(body.outcome) } });
          if (d.saveKind && (d.stopReasons.length || d.noneFeedback.trim())) track("feedback_saved", { props: { kind: d.saveKind } });
          onSaved({ kind: "saved", at: data.savedAt });
        }
        flush();
        return;
      }
      track("submission_error", { props: { endpoint: kind, status: res.status, code: typeof data?.code === "string" ? data.code.slice(0, 40) : "unknown" } });
      if (data?.fieldErrors) {
        setFieldErrors({ email: data.fieldErrors["quote.email"] ?? data.fieldErrors.email ?? "", permission: data.fieldErrors["quote.permission"] ?? "" });
      }
      setError(
        `${data?.message ?? "Something went wrong."} ${res.status >= 500 || res.status === 429 ? "Nothing has been confirmed yet." : ""}`.trim(),
      );
    } catch {
      track("submission_error", { props: { endpoint: kind, status: 0, code: "network" } });
      setError("We could not reach the server, so nothing has been confirmed yet. Please check your connection and try again. Trying again will not create a duplicate.");
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  if (!quoteMode) {
    return (
      <div className="card discover-card">
        {heading("Save your answers")}
        <p>
          Press the button to save your answers for our product research. We save your product choices, the estimated
          prices you were shown and your optional answers. No contact details are collected.
        </p>
        <input ref={hpRef} className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" defaultValue="" />
        <div aria-live="assertive">
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="cta-row">
          <button type="button" className="btn btn-primary btn-block" disabled={busy !== null} onClick={() => send("save")}>
            {busy ? "Saving…" : error ? "Try again" : "Save and finish"}
          </button>
        </div>
        <p className="small muted">If you close this page without saving{s.measured ? ", the answers you already gave are kept as an unfinished visit" : ", nothing is kept"}.</p>
      </div>
    );
  }

  return (
    <div className="discover-card">
      {heading("Review your selection")}
      <div className="card">
        <SelectionSummary cfg={cfg} s={s} />
        <p className="small muted" style={{ marginTop: 10 }}>{cfg.priceDisclosure}</p>
      </div>
      <form
        className="card"
        style={{ marginTop: 16 }}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send("quote");
        }}
      >
        <h2>{cfg.quoteCta}</h2>
        <p>{cfg.quoteSupportingText}</p>
        <div className="form-row">
          <label className="field" htmlFor="q-email">
            Email (needed only for a quote request)
          </label>
          <input
            id="q-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={s.email}
            onChange={(e) => onChange((d) => void (d.email = e.target.value))}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby="q-email-error"
          />
          <p id="q-email-error" className="field-error">{fieldErrors.email ?? ""}</p>
        </div>
        <div className="form-row">
          <label className="check" htmlFor="q-permission">
            <input
              id="q-permission"
              type="checkbox"
              checked={s.permission}
              onChange={(e) => onChange((d) => void (d.permission = e.target.checked))}
              aria-invalid={Boolean(fieldErrors.permission)}
              aria-describedby="q-permission-error"
            />
            <span>{cfg.contactPermissionText}</span>
          </label>
          <p id="q-permission-error" className="field-error">{fieldErrors.permission ?? ""}</p>
        </div>
        <details className="small">
          <summary>Privacy notice</summary>
          <p style={{ marginTop: 8 }}>{cfg.privacyNotice}</p>
        </details>
        <p className="small muted">We reply by hand. You will not receive an automatic confirmation email.</p>
        <input ref={hpRef} className="hp-field" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" defaultValue="" />
        <div aria-live="assertive">
          {error && (
            <p className="notice notice-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="stack-buttons">
          <button type="submit" className="btn btn-primary btn-block" disabled={busy !== null}>
            {busy === "quote" ? "Sending…" : cfg.quoteCta}
          </button>
          <button type="button" className="btn btn-quiet btn-block" disabled={busy !== null} onClick={() => send("save")}>
            {busy === "save" ? "Saving…" : cfg.finishWithoutQuoteCta}
          </button>
        </div>
      </form>
    </div>
  );
}

function DoneStep({ cfg, s, heading, onRestart }: { cfg: ExperimentVersionConfig; s: JourneyState; heading: Heading; onRestart: () => void }) {
  const r = s.result!;
  const when = new Date(r.at).toLocaleString("en-GB", { timeZone: "Asia/Amman", dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="discover-card">
      <div className="card">
        {r.kind === "quote" ? (
          <>
            {heading("Your request has been saved")}
            <p className="notice notice-ok">
              Request reference: <strong className="reference">{r.reference}</strong>
            </p>
            <p>
              Saved on {when} (Amman time). This is a request for availability and a quote, not a paid order or a production
              commitment. We will reply by hand to the email you gave. No automatic confirmation email is sent.
            </p>
          </>
        ) : (
          <>
            {heading("Thank you. Your answers have been saved")}
            <p>Saved on {when} (Amman time). Your answers help shape what KhiyootLoop offers. No contact details were collected.</p>
          </>
        )}
        {s.currentProduct && s.currentProduct !== "none" && s.saveKind === null && (
          <>
            <h2>Your selection</h2>
            <SelectionSummary cfg={cfg} s={s} />
          </>
        )}
      </div>
      <div className="cta-row no-print">
        {r.kind === "quote" && <PrintButton />}
        <button type="button" className="btn btn-quiet" onClick={onRestart}>
          Start again
        </button>
      </div>
    </div>
  );
}
