/**
 * Recruitment-source rules for /discover (shared by the browser and the server).
 *
 * Sources are RECRUITMENT LABELS taken only from the link the visitor used
 * (utm_source). They never classify a visitor in any other way.
 *  - utm_source=instagram | whatsapp | classmates | direct -> that label
 *  - any other valid utm_source                            -> "other"
 *  - no (valid) utm_source                                 -> "unknown"
 * A missing source is recorded as "unknown", never guessed from the referrer.
 * The referrer HOST (no path or query) is kept separately for context only.
 */

export const KNOWN_SOURCES = ["instagram", "whatsapp", "classmates", "direct"] as const;
export type SourceLabel = (typeof KNOWN_SOURCES)[number] | "other" | "unknown";
export const SOURCE_LABELS: SourceLabel[] = [...KNOWN_SOURCES, "other", "unknown"];

const UTM_VALUE = /^[a-z0-9_.-]{1,64}$/;

export interface UtmFields {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
}

export function cleanUtm(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return UTM_VALUE.test(v) ? v : null;
}

export function readUtm(search: string): UtmFields {
  const p = new URLSearchParams(search);
  return {
    utm_source: cleanUtm(p.get("utm_source")),
    utm_medium: cleanUtm(p.get("utm_medium")),
    utm_campaign: cleanUtm(p.get("utm_campaign")),
    utm_content: cleanUtm(p.get("utm_content")),
  };
}

export function sourceFromUtm(utmSource: string | null): SourceLabel {
  if (!utmSource) return "unknown";
  return (KNOWN_SOURCES as readonly string[]).includes(utmSource) ? (utmSource as SourceLabel) : "other";
}

export function isSourceLabel(v: unknown): v is SourceLabel {
  return typeof v === "string" && (SOURCE_LABELS as string[]).includes(v);
}

/** Host only (e.g. "l.instagram.com"); null for same-site, missing or invalid referrers. */
export function referrerHost(referrer: string | null | undefined, ownHost?: string): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    if (!host || host === ownHost) return null;
    return /^[a-z0-9.-]{1,120}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

export function deviceClass(width: number | undefined): "phone" | "tablet" | "desktop" | "unknown" {
  if (!width || !Number.isFinite(width)) return "unknown";
  if (width < 600) return "phone";
  if (width < 1024) return "tablet";
  return "desktop";
}
