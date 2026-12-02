"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PRODUCTS, TAG_MATERIALS, availableColors, findOption } from "@/config/catalog";
import { CATALOG_SIZE_FOR, formatPriceRange, type ExperimentVersionConfig, type ProductConfigEntry } from "@/config/experiment";
import { RecolorPreview } from "@/components/preview/RecolorPreview";
import { DimensionDiagram } from "@/components/preview/DimensionDiagram";
import { TAG_MAX_VISIBLE_CHARS, tagTextErrorMessage, validateTagText } from "@/lib/tagText";
import type { BagScarf, BagScarfState, OptionField } from "./state";

/**
 * Bag/scarf options for /discover. Reuses the existing catalog (stitches,
 * yarns, colours, verified dimensions), the recoloured preview and the tag
 * rules, but shows ONLY the experiment's test price ranges.
 */
export function BagScarfCustomizer({
  cfg,
  entry,
  state,
  onOption,
  onTagText,
  onConfirm,
  onReadyDesigned,
  onPreview,
}: {
  cfg: ExperimentVersionConfig;
  entry: ProductConfigEntry;
  state: BagScarfState;
  onOption: (field: OptionField, value: string) => void;
  onTagText: (text: string) => void;
  onConfirm: () => void;
  onReadyDesigned: () => void;
  onPreview: (status: "ready" | "error" | "missing", baseId: string | null) => void;
}) {
  const productId = entry.id as BagScarf;
  const product = PRODUCTS[productId];
  const o = state.opts;
  const colors = availableColors(productId, o.material?.value ?? product.materials[0].id);
  const tag = o.tag?.value ?? "none";
  const tagCheck = validateTagText(state.tagText);
  const [tagTouched, setTagTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tagError = tag !== "none" && state.tagText.length > 0 && !tagCheck.ok ? tagTextErrorMessage(tagCheck) : null;
  const sizeRow = entry.prices.find((p) => p.size === o.size?.value) ?? null;

  // Preview counts as "viewed" only once it has been drawn AND is on screen.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  const [drawn, setDrawn] = useState<{ status: "ready" | "error" | "missing"; baseId: string | null } | null>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setOnScreen(true);
      return;
    }
    const io = new IntersectionObserver((entries) => setOnScreen(entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.4)), {
      threshold: [0, 0.4, 1],
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const onPreviewRef = useRef(onPreview);
  useEffect(() => {
    onPreviewRef.current = onPreview;
  });
  useEffect(() => {
    if (!drawn) return;
    if (drawn.status !== "ready" || onScreen) onPreviewRef.current(drawn.status, drawn.baseId);
  }, [drawn, onScreen]);
  const handleStatus = useCallback((status: "ready" | "error" | "missing", baseId: string | null) => setDrawn({ status, baseId }), []);

  const previewConfig = {
    product: productId,
    size: CATALOG_SIZE_FOR[o.size?.value ?? "small"] ?? "small",
    stitch: o.stitch?.value ?? product.stitches[0].id,
    material: o.material?.value ?? product.materials[0].id,
    color: o.color?.value ?? colors[0]?.id ?? product.colors[0].id,
    tagMaterial: tag === "none" ? "leather" : tag,
    tagText: state.tagText,
  };

  const badge = (f: OptionField) =>
    o[f]?.source === "default" ? (
      <span className="badge badge-neutral" title="Pre-selected. Change it if you prefer something else.">Pre-selected</span>
    ) : null;

  function confirm() {
    if (!o.size) {
      setError("Please choose a size first.");
      document.getElementById("ds-size-small")?.focus();
      return;
    }
    if (tag !== "none" && state.tagText.length > 0 && !tagCheck.ok) {
      setTagTouched(true);
      setError("Please check the tag text, or leave it empty.");
      document.getElementById("ds-tag-text")?.focus();
      return;
    }
    setError(null);
    onConfirm();
  }

  return (
    <div className="configurator discover-config">
      <div className="preview-panel" ref={wrapRef}>
        <figure className="card" style={{ margin: 0 }}>
          <RecolorPreview
            config={previewConfig}
            idPrefix={`ds-${productId}`}
            compact
            showTag={tag !== "none"}
            label={cfg.previewDisclosure}
            onStatus={handleStatus}
          />
          {sizeRow && <DimensionDiagram product={productId} size={previewConfig.size} chosenLabel={sizeRow.sizeLabel} />}
        </figure>
      </div>

      <div>
        <h2 className="step-title">Choose your {product.name.toLowerCase()} options</h2>
        <p className="muted">
          Options marked <span className="badge badge-neutral">Pre-selected</span> were chosen for you so the preview can be
          shown. Change anything you like, then confirm. Customizing is optional.
        </p>
        <p>
          <button type="button" className="btn btn-quiet" onClick={onReadyDesigned}>
            I would prefer a ready-designed piece
          </button>
        </p>

        <fieldset>
          <legend>Size</legend>
          <div className="options two">
            {entry.prices.map((p) => (
              <label key={p.size} className="option">
                <input
                  id={`ds-size-${p.size}`}
                  type="radio"
                  name="ds-size"
                  checked={o.size?.value === p.size}
                  onChange={() => onOption("size", p.size)}
                />
                <span>
                  <span className="opt-label">{p.sizeLabel}</span>
                  {p.dimensionsLabel && <span className="opt-desc">{p.dimensionsLabel}</span>}
                  <span className="opt-desc">Estimated {formatPriceRange(p, cfg.currency)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Stitch {badge("stitch")}</legend>
          <div className="options two">
            {product.stitches.map((s) => (
              <label key={s.id} className="option">
                <input type="radio" name="ds-stitch" checked={o.stitch?.value === s.id} onChange={() => onOption("stitch", s.id)} />
                <span>
                  <span className="opt-label">{s.label}</span>
                  <span className="opt-desc">{s.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Yarn {badge("material")}</legend>
          <div className="options">
            {product.materials.map((m) => (
              <label key={m.id} className="option">
                <input type="radio" name="ds-material" checked={o.material?.value === m.id} onChange={() => onOption("material", m.id)} />
                <span>
                  <span className="opt-label">{m.label}</span>
                  <span className="opt-desc">{m.description}</span>
                </span>
              </label>
            ))}
          </div>
          {findOption(product.materials, o.material?.value)?.containsWool && (
            <p className="hint"><strong>Contains wool.</strong> Choose the other yarn if you avoid wool or animal fibres.</p>
          )}
        </fieldset>

        <fieldset>
          <legend>Colour {badge("color")}</legend>
          <p className="hint" style={{ marginTop: -4, marginBottom: 8 }}>Screen colours are approximate.</p>
          <div className="swatches">
            {colors.map((c) => (
              <label key={c.id} className="swatch">
                <input type="radio" name="ds-color" checked={o.color?.value === c.id} onChange={() => onOption("color", c.id)} />
                <span className="dot" style={{ background: c.hex }} aria-hidden="true" />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>Tag {badge("tag")}</legend>
          <div className="options">
            {entry.tagOptions.map((t) => {
              const label = t === "none" ? "No tag" : (findOption(TAG_MATERIALS, t)?.label ?? t);
              return (
                <label key={t} className="option">
                  <input type="radio" name="ds-tag" checked={tag === t} onChange={() => onOption("tag", t)} />
                  <span>
                    <span className="opt-label">{label}</span>
                    {t !== "none" && <span className="opt-desc">{findOption(TAG_MATERIALS, t)?.description}</span>}
                  </span>
                </label>
              );
            })}
          </div>
          {tag !== "none" && (
            <div className="form-row" style={{ marginTop: 12 }}>
              <label className="field" htmlFor="ds-tag-text">
                Tag text <span className="optional">(optional)</span>
              </label>
              <input
                id="ds-tag-text"
                type="text"
                dir="auto"
                autoComplete="off"
                spellCheck={false}
                value={state.tagText}
                onChange={(e) => onTagText(e.target.value.slice(0, 64))}
                onBlur={() => setTagTouched(true)}
                aria-invalid={Boolean(tagTouched && tagError)}
                aria-describedby="ds-tag-hint ds-tag-count ds-tag-error"
              />
              <p id="ds-tag-count" className={`counter${tagCheck.visibleLength > TAG_MAX_VISIBLE_CHARS ? " over" : ""}`} aria-live="polite">
                {tagCheck.visibleLength} / {TAG_MAX_VISIBLE_CHARS} characters (spaces count)
              </p>
              <p id="ds-tag-hint" className="hint">
                Arabic or English letters, numbers, spaces and . - &apos; &amp; only. {cfg.tagNote}
              </p>
              <p id="ds-tag-error" className="field-error">{tagTouched && tagError ? tagError : ""}</p>
            </div>
          )}
        </fieldset>

        <div className="price-box" aria-live="polite">
          {sizeRow ? (
            <p className="price" style={{ margin: 0 }}>
              {sizeRow.sizeLabel}: estimated {formatPriceRange(sizeRow, cfg.currency)}
            </p>
          ) : (
            <p style={{ margin: 0 }}>Choose a size to see its estimated price.</p>
          )}
          <p className="small" style={{ margin: "6px 0 0" }}>{cfg.priceDisclosure}</p>
        </div>

        <div aria-live="assertive">{error && <p className="field-error" role="alert">{error}</p>}</div>
        <div className="cta-row">
          <button type="button" className="btn btn-primary btn-block" onClick={confirm}>
            Confirm these options
          </button>
        </div>
      </div>
    </div>
  );
}
