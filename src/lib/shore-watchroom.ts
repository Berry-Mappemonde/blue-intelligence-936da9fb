// Shore Watchroom reads clearance, depth and climatology facts already on the ledger.
// Display only: values are copied from those facts.
import type { LedgerFact } from "./landfall-ledger";
import { DEPTH_ON_LAND_CAVEAT, DEPTH_ON_LAND_VALUE } from "./section-ledger";

export const SHORE_MODULES = ["clearance", "depth", "climatology"] as const;
export type ShoreModuleId = (typeof SHORE_MODULES)[number];
export type ShoreLang = "en" | "fr";

export const SHORE_GAP = {
  en: "no data from",
  fr: "aucune donnée de",
} as const;

export const SHORE_INTRO = {
  en: "Clearance, depth and climatology facts copied from the Landfall Ledger. A missing source stays visible as a gap. This watch is not an official warning product.",
  fr: "Faits de formalités, de profondeur et de climatologie recopiés depuis le registre Landfall. Une source absente reste visible comme une lacune. Cette veille n’est pas un produit d’alerte officiel.",
} as const;

const KINDS = new Set(["measured", "computed", "user_input", "unavailable"]);

export function isShoreModule(moduleId: string): moduleId is ShoreModuleId {
  return (SHORE_MODULES as readonly string[]).includes(moduleId);
}

export function isShoreFact(
  fact: LedgerFact | null | undefined,
): fact is LedgerFact & { moduleId: ShoreModuleId } {
  return (
    !!fact &&
    isShoreModule(fact.moduleId) &&
    KINDS.has(fact.kind) &&
    !!fact.source?.id &&
    !!fact.source.labelEn &&
    !!fact.source.labelFr
  );
}

export function shoreFactsByModule(
  facts: readonly LedgerFact[],
): Record<ShoreModuleId, LedgerFact[]> {
  const grouped: Record<ShoreModuleId, LedgerFact[]> = {
    clearance: [],
    depth: [],
    climatology: [],
  };
  for (const fact of facts) {
    if (!isShoreFact(fact)) continue;
    grouped[fact.moduleId].push(fact);
  }
  for (const moduleId of SHORE_MODULES) {
    grouped[moduleId].sort((a, b) => a.factId.localeCompare(b.factId));
  }
  return grouped;
}

/** Visible text for one fact. Unavailable facts name the source already on the fact. */
export function shoreValueText(fact: LedgerFact, lang: ShoreLang): string {
  const language: ShoreLang = lang === "fr" ? "fr" : "en";
  if (
    fact.kind === "unavailable" &&
    fact.factId === "depth:emodnet" &&
    fact.value === DEPTH_ON_LAND_VALUE
  ) {
    return DEPTH_ON_LAND_CAVEAT[language];
  }
  if (fact.kind === "unavailable" || fact.value === null || fact.value === undefined) {
    const label = language === "fr" ? fact.source.labelFr : fact.source.labelEn;
    return `${SHORE_GAP[language]} ${label}`;
  }
  const base = typeof fact.value === "number" ? String(fact.value) : fact.value;
  const unit = fact.unit ? ` ${fact.unit}` : "";
  const uncertainty = typeof fact.uncertainty === "number" ? ` ± ${String(fact.uncertainty)}` : "";
  return `${base}${unit}${uncertainty}`;
}

export type ShoreSectionState = "facts" | "loading" | "empty" | "not-a-port";

export function shoreSectionState(
  moduleId: ShoreModuleId,
  facts: readonly LedgerFact[],
  input: { placeType?: string | null; depthStatus?: string | null; climateStatus?: string | null },
): ShoreSectionState {
  if (facts.length > 0) return "facts";
  if (moduleId === "clearance") return input.placeType === "port" ? "loading" : "not-a-port";
  const status = moduleId === "depth" ? input.depthStatus : input.climateStatus;
  if (status === "loading" || status === "idle" || status == null || status === "")
    return "loading";
  return "empty";
}
