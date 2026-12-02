import { CURRENT_VERSION, VERSIONS } from "@/config/experiment";
import type { DashboardFilter } from "./metrics";
import { SOURCE_LABELS } from "./source";

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(p: Params, k: string): string | undefined {
  const v = p instanceof URLSearchParams ? p.get(k) : p[k];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length <= 40 ? s : undefined;
}

/** Reads dashboard/export filters from a query string, accepting only known values. */
export function parseFilter(p: Params): DashboardFilter {
  const date = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const version = get(p, "version");
  const source = get(p, "source");
  const product = get(p, "product");
  const purpose = get(p, "purpose");
  return {
    version: version && Object.prototype.hasOwnProperty.call(VERSIONS, version) ? version : CURRENT_VERSION,
    from: date(get(p, "from")),
    to: date(get(p, "to")),
    source: source && (SOURCE_LABELS as string[]).includes(source) ? source : undefined,
    product: product && /^(bag|scarf|gloves|headband|keychain|doll|other|none)$/.test(product) ? product : undefined,
    purpose: purpose && /^(myself|gift|exploring)$/.test(purpose) ? purpose : undefined,
    includeInternal: get(p, "internal") === "1",
  };
}

export function filterQuery(f: DashboardFilter, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  q.set("version", f.version);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (f.source) q.set("source", f.source);
  if (f.product) q.set("product", f.product);
  if (f.purpose) q.set("purpose", f.purpose);
  if (f.includeInternal) q.set("internal", "1");
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}
