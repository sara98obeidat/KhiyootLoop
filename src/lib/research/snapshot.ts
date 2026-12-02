import { CATALOG_VERSION, PRODUCTS, TAG_MATERIALS, AVAILABILITY } from "@/config/catalog";
import type { ExperimentVersionConfig } from "@/config/experiment";
import { TAG_MAX_VISIBLE_CHARS } from "@/lib/tagText";
import { canonicalJson, sha256Hex } from "@/lib/security";

/**
 * Everything a visitor of this version could see: the experiment copy, prices
 * and questions, plus the bag/scarf options it reuses from the catalog.
 * Stored once per version in research_experiment_versions.
 */
export function versionSnapshot(cfg: ExperimentVersionConfig) {
  return {
    experiment: cfg,
    catalog: {
      version: CATALOG_VERSION,
      bag: PRODUCTS.bag,
      scarf: PRODUCTS.scarf,
      availability: AVAILABILITY,
      tagMaterials: TAG_MATERIALS,
      tagMaxVisibleChars: TAG_MAX_VISIBLE_CHARS,
    },
  };
}

export function versionHash(cfg: ExperimentVersionConfig): string {
  return sha256Hex(canonicalJson(versionSnapshot(cfg)));
}
