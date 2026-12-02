"use client";

import { TAG_MATERIALS, findOption } from "@/config/catalog";
import { formatPriceRange, type ExperimentVersionConfig, type ProductConfigEntry } from "@/config/experiment";

/**
 * Short preference form for products that are only concepts (gloves,
 * headbands, keychains, dolls) and for "Other". Every question is optional
 * and offers "Not sure" or "No preference". Nothing here claims that a
 * material, size or production method is available.
 */
export function ConceptForm({
  cfg,
  entry,
  otherText,
  answers,
  features,
  onAnswer,
  onFeatures,
  onContinue,
}: {
  cfg: ExperimentVersionConfig;
  /** null = "Other". */
  entry: ProductConfigEntry | null;
  otherText: string;
  answers: Record<string, string>;
  features: string;
  onAnswer: (q: string, a: string | null) => void;
  onFeatures: (text: string) => void;
  onContinue: () => void;
}) {
  const questions = entry ? cfg.conceptQuestions[entry.id as keyof ExperimentVersionConfig["conceptQuestions"]] ?? [] : [];
  const name = entry ? entry.label : "Your idea";
  const tagChoices = entry ? [...entry.tagOptions, "not_sure"] : [];
  return (
    <div className="card discover-card">
      <p>
        <span className="badge concept-badge">{cfg.conceptLabel}</span>
      </p>
      <h2 className="step-title">{entry ? `Your preferences for ${name.toLowerCase()}` : "Tell us about the piece you have in mind"}</h2>
      <p className="muted">{entry ? cfg.conceptNote : "Products outside our list have no specification or estimate yet. Your answers help us understand what people want."}</p>
      {!entry && otherText && (
        <p className="small">
          You described: <q dir="auto">{otherText}</q>
        </p>
      )}
      {entry && (
        <p className="small">
          Estimated price for this concept test: <strong>{entry.prices.map((p) => formatPriceRange(p, cfg.currency)).join(", ")}</strong>.{" "}
          {cfg.priceDisclosure}
        </p>
      )}
      <div className="concept-placeholder" role="note">
        <strong>No preview image for this concept yet.</strong> We will add a clearly labelled concept image or photo once a
        sample exists.
      </div>

      {questions.map((q) => (
        <fieldset key={q.id}>
          <legend>
            {q.label} <span className="optional">(optional)</span>
          </legend>
          <div className="chips">
            {q.options.map((o) => (
              <label key={o.id} className="chip">
                <input
                  type="radio"
                  name={`cq-${q.id}`}
                  checked={answers[q.id] === o.id}
                  onChange={() => onAnswer(q.id, o.id)}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {answers[q.id] && (
            <button type="button" className="link-button small" onClick={() => onAnswer(q.id, null)}>
              Clear this answer
            </button>
          )}
        </fieldset>
      ))}

      {entry && (
        <fieldset>
          <legend>
            Tag <span className="optional">(optional)</span>
          </legend>
          <div className="chips">
            {tagChoices.map((t) => (
              <label key={t} className="chip">
                <input type="radio" name="cq-tag" checked={answers.tag === t} onChange={() => onAnswer("tag", t)} />
                <span>{t === "none" ? "No tag" : t === "not_sure" ? "Not sure" : (findOption(TAG_MATERIALS, t)?.label ?? t)}</span>
              </label>
            ))}
          </div>
          <p className="hint">{cfg.tagNote}</p>
        </fieldset>
      )}

      <div className="form-row">
        <label className="field" htmlFor="cq-features">
          {entry ? "Any features you would like?" : "Describe what you would like"} <span className="optional">(optional)</span>
        </label>
        <textarea
          id="cq-features"
          rows={3}
          maxLength={500}
          dir="auto"
          value={features}
          onChange={(e) => onFeatures(e.target.value)}
          aria-describedby="cq-features-hint"
        />
        <p id="cq-features-hint" className="hint">Up to 500 characters. Please do not include personal details.</p>
      </div>

      <div className="cta-row">
        <button type="button" className="btn btn-primary btn-block" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
