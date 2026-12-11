// M6 multi-hazard synthesis. Reads Landfall Ledger facts only.
// No network, no score, no weights, no bathymetry grid, no under-keel clearance.
//
// Hazard module ids match the modules that publish ledger facts:
// tsunami, m1, storm-surge (M2), mhw (M3), sargassum (M4), plumes (M5),
// salt (M7), hypoxia (M9), sal-dust (M10).
// M8 and M11 have no open branch yet, so their ids are reserved as "m8" and "m11".
// A module with no usable fact is absent. Its value is null. It is not estimated.

import type { LandfallFactKind, LedgerFact } from "./landfall-ledger";
import { SCIENCE_MODULES } from "../bi/registry/scienceModules";
import {
  NASA_IMERG_FACT_ID,
  NASA_IMERG_MODULE_ID,
  WAHL_2015_CASCADE_SPEC,
  shouldUnlockWahl2015Cascade,
} from "./eo-coastal";
import { M6_MATLAB_HELPERS } from "./multi-hazard-matlab";
import { escapeCsvCell as csvCell } from "./csv-escape";

export { M6_MATLAB_HELPERS };

export const M6_MODULE_ID = "m6";
export const M6_BRIEFING_BYTE_LIMIT = 1500;
export const M6_STALE_MS = 7 * 24 * 60 * 60 * 1000;

export const M6_NOT_FOR_NAVIGATION = {
  en: "Not for navigation",
  fr: "Ne pas utiliser pour la navigation",
} as const;

export const M6_ABSENT_REASON = {
  en: "Module registered, no value in the ledger yet",
  fr: "Module inscrit, aucune valeur dans le registre pour l’instant",
} as const;

export const M6_LICENCE_REASON = {
  en: "Licence is not stated on the ledger fact.",
  fr: "La licence n’est pas indiquée sur le fait du registre.",
} as const;

export const M6_HEADLINE_RULE = {
  en: "The headline is the finite measured number with the smallest fact id. If none, the finite computed number with the smallest fact id. If none, the finite user-input number with the smallest fact id. If none, the same order is applied to text values. Sentinels (-999, MM, NaN, empty) are null and are not interpolated. No score and no weights.",
  fr: "Le titre est le nombre mesuré fini dont l’identifiant de fait est le plus petit. Sinon, le nombre calculé fini au plus petit identifiant. Sinon, le nombre saisi fini au plus petit identifiant. Sinon, le même ordre s’applique aux textes. Les sentinelles (-999, MM, NaN, vide) deviennent nulles et ne sont pas interpolées. Pas de score et pas de poids.",
} as const;

export const M6_RANK_RULE = {
  en: "Ordinal rank is the descending order of measured headline values that share a unit. Ties share the earlier rank. Computed values, user inputs, and different units are not ranked. No weights.",
  fr: "Le rang ordinal est l’ordre décroissant des valeurs mesurées affichées qui partagent une unité. Les ex æquo partagent le rang précédent. Les valeurs calculées, les saisies et les unités différentes ne sont pas classées. Pas de pondération.",
} as const;

export const M6_STALE_REASON = {
  en: "Timestamp is more than 7 days before the synthesis clock.",
  fr: "L’horodatage précède l’horloge de la synthèse de plus de 7 jours.",
} as const;

export type M6Lang = "en" | "fr";
export type M6Status = "present" | "absent" | "stale";
export type M6SentinelReason = "-999" | "MM" | "NaN" | "empty" | "unavailable";

export interface M6HazardDef {
  slot: "tsunami" | "m1" | "m2" | "m3" | "m4" | "m5" | "m7" | "m8" | "m9" | "m10" | "m11";
  moduleId: string;
  labelEn: string;
  labelFr: string;
}

export const M6_HAZARDS: readonly M6HazardDef[] = [
  { slot: "tsunami", moduleId: "tsunami", labelEn: "Tsunami", labelFr: "Tsunami" },
  { slot: "m1", moduleId: "m1", labelEn: "Compound flooding", labelFr: "Submersion composée" },
  { slot: "m2", moduleId: "storm-surge", labelEn: "Storm surge", labelFr: "Surcote" },
  { slot: "m3", moduleId: "mhw", labelEn: "Marine heatwaves", labelFr: "Canicules marines" },
  {
    slot: "m4",
    moduleId: "sargassum",
    labelEn: "Sargassum drift",
    labelFr: "Dérive des sargasses",
  },
  { slot: "m5", moduleId: "plumes", labelEn: "River plumes", labelFr: "Panaches fluviaux" },
  { slot: "m7", moduleId: "salt", labelEn: "Saltwater intrusion", labelFr: "Intrusion saline" },
  { slot: "m8", moduleId: "m8", labelEn: "Module M8", labelFr: "Module M8" },
  { slot: "m9", moduleId: "hypoxia", labelEn: "Coastal hypoxia", labelFr: "Hypoxie côtière" },
  { slot: "m10", moduleId: "sal-dust", labelEn: "Saharan dust", labelFr: "Poussière saharienne" },
  { slot: "m11", moduleId: "m11", labelEn: "Module M11", labelFr: "Module M11" },
];

export interface M6CascadeRule {
  id: string;
  leftModuleId: string;
  rightModuleId: string;
  consequenceEn: string;
  consequenceFr: string;
  reasonEn: string;
  reasonFr: string;
  citation: string;
  doi: string;
}

export const M6_CASCADE_RULES: readonly M6CascadeRule[] = [
  {
    id: "surge-river-compound",
    leftModuleId: "storm-surge",
    rightModuleId: "plumes",
    consequenceEn: "Compound flooding pathway (coastal water level and river flow)",
    consequenceFr: "Voie de submersion composée (niveau marin côtier et débit fluvial)",
    reasonEn:
      "Moftakhari et al. (2017, doi:10.1073/pnas.1620325114) describe compound flooding when a coastal water level and river flow co-occur. Wahl et al. (2015, doi:10.1038/nclimate2736) describe surge plus rainfall; the rainfall pathway has its own evidence gate. This line does not add the values and does not compute a flood depth.",
    reasonFr:
      "Moftakhari et al. (2017, doi:10.1073/pnas.1620325114) décrivent la submersion composée quand un niveau marin côtier et un débit fluvial se produisent ensemble. Wahl et al. (2015, doi:10.1038/nclimate2736) décrivent la surcote plus la pluie ; cette voie a ses propres conditions de validation. Cette ligne n’additionne pas les valeurs et ne calcule pas une hauteur d’inondation.",
    citation: "Moftakhari et al. 2017",
    doi: "10.1073/pnas.1620325114",
  },
  {
    id: "heat-hypoxia",
    leftModuleId: "mhw",
    rightModuleId: "hypoxia",
    consequenceEn: "Heat and oxygen pathway",
    consequenceFr: "Voie chaleur et oxygène",
    reasonEn:
      "Breitburg et al. (2018, doi:10.1126/science.aam7240) report that warming lowers oxygen solubility and can raise metabolic demand. No oxygen value is inferred from temperature.",
    reasonFr:
      "Breitburg et al. (2018, doi:10.1126/science.aam7240) indiquent que le réchauffement diminue la solubilité de l’oxygène et peut augmenter la demande métabolique. Aucune valeur d’oxygène n’est déduite de la température.",
    citation: "Breitburg et al. 2018",
    doi: "10.1126/science.aam7240",
  },
  {
    id: "plume-hypoxia",
    leftModuleId: "plumes",
    rightModuleId: "hypoxia",
    consequenceEn: "River load and hypoxia pathway",
    consequenceFr: "Voie apport fluvial et hypoxie",
    reasonEn:
      "Rabalais et al. (2010, doi:10.5194/bg-7-585-2010) describe river nutrient loads that can support coastal hypoxia. No oxygen value is inferred from discharge, turbidity, or chlorophyll.",
    reasonFr:
      "Rabalais et al. (2010, doi:10.5194/bg-7-585-2010) décrivent des apports fluviaux de nutriments qui peuvent favoriser l’hypoxie côtière. Aucune valeur d’oxygène n’est déduite du débit, de la turbidité ou de la chlorophylle.",
    citation: "Rabalais et al. 2010",
    doi: "10.5194/bg-7-585-2010",
  },
  {
    id: "sargassum-hypoxia",
    leftModuleId: "sargassum",
    rightModuleId: "hypoxia",
    consequenceEn: "Sargassum decay and hypoxia pathway",
    consequenceFr: "Voie décomposition des sargasses et hypoxie",
    reasonEn:
      "van Tussenbroek et al. (2017, doi:10.1016/j.marpolbul.2017.06.057) measured local hypoxia where decaying Sargassum accumulated. No oxygen value is inferred from an arrival risk.",
    reasonFr:
      "van Tussenbroek et al. (2017, doi:10.1016/j.marpolbul.2017.06.057) ont mesuré une hypoxie locale là où des sargasses en décomposition s’accumulaient. Aucune valeur d’oxygène n’est déduite d’un risque d’arrivée.",
    citation: "van Tussenbroek et al. 2017",
    doi: "10.1016/j.marpolbul.2017.06.057",
  },
  {
    id: "surge-salt",
    leftModuleId: "storm-surge",
    rightModuleId: "salt",
    consequenceEn: "Surge and saltwater-intrusion pathway",
    consequenceFr: "Voie surcote et intrusion saline",
    reasonEn:
      "Barlow and Reichard (2010, doi:10.1007/s10040-009-0514-3) list storm surge among the coastal drivers of saltwater intrusion. No salinity is inferred from surge height.",
    reasonFr:
      "Barlow et Reichard (2010, doi:10.1007/s10040-009-0514-3) citent la surcote parmi les moteurs côtiers de l’intrusion saline. Aucune salinité n’est déduite de la hauteur de surcote.",
    citation: "Barlow and Reichard 2010",
    doi: "10.1007/s10040-009-0514-3",
  },
  {
    id: WAHL_2015_CASCADE_SPEC.id,
    leftModuleId: "storm-surge",
    rightModuleId: NASA_IMERG_MODULE_ID,
    consequenceEn: WAHL_2015_CASCADE_SPEC.titleEn,
    consequenceFr: WAHL_2015_CASCADE_SPEC.titleFr,
    reasonEn:
      "Wahl et al. (2015) describe compound flooding from storm surge and heavy rainfall. The ledger lists both inputs as context. Flood depth remains unavailable.",
    reasonFr:
      "Wahl et al. (2015) décrivent la submersion composée liée à la surcote et aux fortes pluies. Le registre présente ces deux entrées comme contexte. La hauteur d’inondation reste indisponible.",
    citation: WAHL_2015_CASCADE_SPEC.citation,
    doi: WAHL_2015_CASCADE_SPEC.doi.replace("https://doi.org/", ""),
  },
];

export interface M6Rejection {
  factId: string;
  reason: M6SentinelReason;
}

export interface M6HazardRow {
  moduleId: string;
  slot: string;
  labelEn: string;
  labelFr: string;
  inRegistry: boolean;
  status: M6Status;
  factId: string | null;
  value: number | string | null;
  unit: string | null;
  kind: "measured" | "computed" | "user_input" | null;
  sourceId: string | null;
  sourceLabelEn: string | null;
  sourceLabelFr: string | null;
  sourceUrl: string | null;
  sourceDoi: string | null;
  timestampUtc: string | null;
  licence: string | null;
  licenceReasonEn: string | null;
  licenceReasonFr: string | null;
  reasonEn: string | null;
  reasonFr: string | null;
  rejections: M6Rejection[];
  rank: number | null;
  rankUnit: string | null;
}

export interface M6RankEntry {
  moduleId: string;
  rank: number;
  value: number;
}

export interface M6RankGroup {
  unit: string;
  ruleEn: string;
  ruleFr: string;
  entries: M6RankEntry[];
}

export interface M6Cascade {
  id: string;
  leftModuleId: string;
  rightModuleId: string;
  consequenceEn: string;
  consequenceFr: string;
  reasonEn: string;
  reasonFr: string;
  citation: string;
  doi: string;
}

export interface M6Synthesis {
  moduleId: typeof M6_MODULE_ID;
  asOfUtc: string | null;
  staleEvaluated: boolean;
  headlineRuleEn: string;
  headlineRuleFr: string;
  rankRuleEn: string;
  rankRuleFr: string;
  rows: M6HazardRow[];
  cascades: M6Cascade[];
  ranks: M6RankGroup[];
  absentModuleIds: string[];
}

export interface M6LedgerInput {
  facts: readonly LedgerFact[];
}

interface UsableFact {
  fact: LedgerFact;
  value: number | string;
  kind: "measured" | "computed" | "user_input";
  numeric: boolean;
}

const KIND_PRIORITY: Record<"measured" | "computed" | "user_input", number> = {
  measured: 0,
  computed: 1,
  user_input: 2,
};

const FULL_RULES: Record<M6Lang, readonly string[]> = {
  en: [
    "No score. Headline=min factId: measured, else computed, else user input.",
    "Rank=descending measured values that share a unit; ties share the earlier rank. No weights.",
    "Stale if the timestamp is more than 7 days before the clock. A missing time is not stale.",
    "Licence is not stated on the ledger fact.",
  ],
  fr: [
    "Pas de score. Titre=min factId : mesuré, sinon calculé, sinon saisie.",
    "Rang=valeurs mesurées décroissantes de même unité ; ex æquo au même rang. Pas de poids.",
    "Périmé si l’horodatage précède l’horloge de plus de 7 jours. Une heure absente n’est pas périmée.",
    "La licence n’est pas indiquée sur le fait.",
  ],
};

const SHORT_RULES: Record<M6Lang, readonly string[]> = {
  en: ["No score. Stale if age > 7 days. A missing time is not stale. Licence is not on the fact."],
  fr: [
    "Pas de score. Périmé si l’âge dépasse 7 jours. Une heure absente n’est pas périmée. Licence absente du fait.",
  ],
};

const NOTES: Record<M6Lang, { sources: string; times: string; units: string; values: string }> = {
  en: {
    sources: "Sources that do not fit are in the table.",
    times: "Timestamps that do not fit are in the table.",
    units: "Units that do not fit are in the table.",
    values: "Text values that do not fit are in the table.",
  },
  fr: {
    sources: "Les sources qui ne tiennent pas sont dans le tableau.",
    times: "Les horodatages qui ne tiennent pas sont dans le tableau.",
    units: "Les unités qui ne tiennent pas sont dans le tableau.",
    values: "Les textes qui ne tiennent pas sont dans le tableau.",
  },
};

const STATUS_WORD: Record<M6Lang, Record<M6Status, string>> = {
  en: { present: "present", absent: "absent", stale: "stale" },
  fr: { present: "présent", absent: "absent", stale: "périmé" },
};

const KIND_WORD: Record<M6Lang, Record<"measured" | "computed" | "user_input", string>> = {
  en: { measured: "measured", computed: "computed", user_input: "user-input" },
  fr: { measured: "mesuré", computed: "calculé", user_input: "saisie" },
};

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function asLang(lang: M6Lang): M6Lang {
  if (lang !== "en" && lang !== "fr") throw new Error("lang must be en or fr");
  return lang;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function formatLedgerNumber(value: number | string): string {
  if (typeof value === "number") {
    if (Object.is(value, -0)) return "0";
    return value.toString();
  }
  return value;
}

export function rejectSentinel(
  value: number | string | null,
): { ok: true; value: number | string } | { ok: false; reason: M6SentinelReason } {
  if (value === null) return { ok: false, reason: "empty" };
  if (typeof value === "number") {
    if (Object.is(value, -0)) return { ok: true, value: 0 };
    if (!Number.isFinite(value)) return { ok: false, reason: "NaN" };
    if (value === -999) return { ok: false, reason: "-999" };
    return { ok: true, value };
  }
  const trimmed = value.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };
  if (/^mm$/i.test(trimmed)) return { ok: false, reason: "MM" };
  if (/^nan$/i.test(trimmed)) return { ok: false, reason: "NaN" };
  if (/^-999(?:\.0+)?$/.test(trimmed)) return { ok: false, reason: "-999" };
  return { ok: true, value };
}

function usableKind(kind: LandfallFactKind): "measured" | "computed" | "user_input" | null {
  if (kind === "measured" || kind === "computed" || kind === "user_input") return kind;
  return null;
}

function statedLicence(fact: LedgerFact): string | null {
  const record = fact.source as unknown as Record<string, unknown>;
  const value = record["licence"] ?? record["license"];
  if (typeof value !== "string") return null;
  return value.trim() ? value : null;
}

function nonEmpty(value: string | undefined): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function parseClock(asOfUtc: string | null): number | null {
  if (!asOfUtc) return null;
  const parsed = Date.parse(asOfUtc);
  return Number.isFinite(parsed) ? parsed : null;
}

function headlineOf(facts: readonly LedgerFact[]): {
  headline: UsableFact | null;
  rejections: M6Rejection[];
} {
  const rejections: M6Rejection[] = [];
  const usable: UsableFact[] = [];
  const ordered = [...facts].sort((left, right) => compareText(left.factId, right.factId));
  for (const fact of ordered) {
    const kind = usableKind(fact.kind);
    if (!kind) {
      rejections.push({ factId: fact.factId, reason: "unavailable" });
      continue;
    }
    const checked = rejectSentinel(fact.value);
    if (!checked.ok) {
      rejections.push({ factId: fact.factId, reason: checked.reason });
      continue;
    }
    usable.push({ fact, value: checked.value, kind, numeric: typeof checked.value === "number" });
  }
  const pick = (numeric: boolean): UsableFact | null => {
    const pool = usable.filter((entry) => entry.numeric === numeric);
    pool.sort(
      (left, right) =>
        KIND_PRIORITY[left.kind] - KIND_PRIORITY[right.kind] ||
        compareText(left.fact.factId, right.fact.factId),
    );
    return pool[0] ?? null;
  };
  return { headline: pick(true) ?? pick(false), rejections };
}

function labelsFor(def: M6HazardDef): { en: string; fr: string; inRegistry: boolean } {
  const found = SCIENCE_MODULES.find((item) => item.id === def.moduleId);
  if (!found) return { en: def.labelEn, fr: def.labelFr, inRegistry: false };
  return { en: found.titleEn, fr: found.titleFr, inRegistry: true };
}

function blankRow(
  def: M6HazardDef,
  labels: { en: string; fr: string; inRegistry: boolean },
  rejections: M6Rejection[],
): M6HazardRow {
  return {
    moduleId: def.moduleId,
    slot: def.slot,
    labelEn: labels.en,
    labelFr: labels.fr,
    inRegistry: labels.inRegistry,
    status: "absent",
    factId: null,
    value: null,
    unit: null,
    kind: null,
    sourceId: null,
    sourceLabelEn: null,
    sourceLabelFr: null,
    sourceUrl: null,
    sourceDoi: null,
    timestampUtc: null,
    licence: null,
    licenceReasonEn: M6_LICENCE_REASON.en,
    licenceReasonFr: M6_LICENCE_REASON.fr,
    reasonEn: M6_ABSENT_REASON.en,
    reasonFr: M6_ABSENT_REASON.fr,
    rejections,
    rank: null,
    rankUnit: null,
  };
}

function competitionRanks(entries: readonly { moduleId: string; value: number }[]): M6RankEntry[] {
  const sorted = [...entries].sort(
    (left, right) => right.value - left.value || compareText(left.moduleId, right.moduleId),
  );
  let lastValue: number | null = null;
  let lastRank = 0;
  return sorted.map((entry, index) => {
    const rank = lastValue !== null && entry.value === lastValue ? lastRank : index + 1;
    lastValue = entry.value;
    lastRank = rank;
    return { moduleId: entry.moduleId, rank, value: entry.value };
  });
}

export function buildM6Synthesis(
  ledger: M6LedgerInput,
  options?: { asOfUtc?: string | null },
): M6Synthesis {
  if (!ledger || !Array.isArray(ledger.facts)) {
    throw new Error("buildM6Synthesis requires a ledger with a facts array");
  }
  const asOfUtc = options?.asOfUtc ?? null;
  const clock = parseClock(asOfUtc);
  const staleEvaluated = clock !== null;
  const byModule = new Map<string, LedgerFact[]>();
  for (const fact of ledger.facts) {
    if (!fact || typeof fact.moduleId !== "string" || typeof fact.factId !== "string") continue;
    if (fact.moduleId === M6_MODULE_ID) continue;
    const list = byModule.get(fact.moduleId) ?? [];
    list.push(fact);
    byModule.set(fact.moduleId, list);
  }

  const rows: M6HazardRow[] = M6_HAZARDS.map((def) => {
    const labels = labelsFor(def);
    const facts = byModule.get(def.moduleId) ?? [];
    const { headline, rejections } = headlineOf(facts);
    if (!headline) return blankRow(def, labels, rejections);
    const licence = statedLicence(headline.fact);
    const timestampUtc =
      typeof headline.fact.timestampUtc === "string" ? headline.fact.timestampUtc : null;
    let status: M6Status = "present";
    let reasonEn: string | null = null;
    let reasonFr: string | null = null;
    if (staleEvaluated && timestampUtc && clock !== null) {
      const stamp = Date.parse(timestampUtc);
      if (!Number.isFinite(stamp)) {
        reasonEn = "Timestamp could not be read, so it was not marked stale.";
        reasonFr = "L’horodatage est illisible, donc il n’est pas marqué périmé.";
      } else if (clock - stamp > M6_STALE_MS) {
        status = "stale";
        reasonEn = M6_STALE_REASON.en;
        reasonFr = M6_STALE_REASON.fr;
      }
    }
    return {
      moduleId: def.moduleId,
      slot: def.slot,
      labelEn: labels.en,
      labelFr: labels.fr,
      inRegistry: labels.inRegistry,
      status,
      factId: headline.fact.factId,
      value: headline.value,
      unit: headline.fact.unit,
      kind: headline.kind,
      sourceId: nonEmpty(headline.fact.source?.id),
      sourceLabelEn: nonEmpty(headline.fact.source?.labelEn),
      sourceLabelFr: nonEmpty(headline.fact.source?.labelFr),
      sourceUrl: nonEmpty(headline.fact.source?.url),
      sourceDoi: nonEmpty(headline.fact.source?.doi),
      timestampUtc,
      licence,
      licenceReasonEn: licence ? null : M6_LICENCE_REASON.en,
      licenceReasonFr: licence ? null : M6_LICENCE_REASON.fr,
      reasonEn,
      reasonFr,
      rejections,
      rank: null,
      rankUnit: null,
    };
  });

  const groups = new Map<string, { moduleId: string; value: number }[]>();
  for (const row of rows) {
    if (row.kind !== "measured" || typeof row.value !== "number" || !row.unit) continue;
    const list = groups.get(row.unit) ?? [];
    list.push({ moduleId: row.moduleId, value: row.value });
    groups.set(row.unit, list);
  }
  const ranks: M6RankGroup[] = [...groups.entries()]
    .filter((entry) => entry[1].length >= 2)
    .sort((left, right) => compareText(left[0], right[0]))
    .map(([unit, entries]) => ({
      unit,
      ruleEn: M6_RANK_RULE.en,
      ruleFr: M6_RANK_RULE.fr,
      entries: competitionRanks(entries),
    }));
  const rankByModule = new Map<string, { rank: number; unit: string }>();
  for (const group of ranks) {
    for (const entry of group.entries)
      rankByModule.set(entry.moduleId, { rank: entry.rank, unit: group.unit });
  }
  const rankedRows = rows.map((row) => {
    const rank = rankByModule.get(row.moduleId);
    if (!rank) return row;
    return { ...row, rank: rank.rank, rankUnit: rank.unit };
  });

  const statusByModule = new Map(rankedRows.map((row) => [row.moduleId, row.status]));
  const measuredRain = ledger.facts.find((fact) => {
    if (
      fact?.factId !== NASA_IMERG_FACT_ID ||
      fact.kind !== "measured" ||
      typeof fact.value !== "number" ||
      !Number.isFinite(fact.value) ||
      fact.value < 0
    )
      return false;
    const timestamp = parseClock(fact.timestampUtc ?? null);
    return clock === null || timestamp === null || clock - timestamp <= M6_STALE_MS;
  });
  const cascades: M6Cascade[] = M6_CASCADE_RULES.filter((rule) => {
    if (rule.id === WAHL_2015_CASCADE_SPEC.id) {
      return shouldUnlockWahl2015Cascade({
        hasStormSurgeFact: statusByModule.get(rule.leftModuleId) === "present",
        measuredPrecip24hMm: typeof measuredRain?.value === "number" ? measuredRain.value : null,
      });
    }
    return (
      statusByModule.get(rule.leftModuleId) === "present" &&
      statusByModule.get(rule.rightModuleId) === "present"
    );
  }).map((rule) => ({
    id: rule.id,
    leftModuleId: rule.leftModuleId,
    rightModuleId: rule.rightModuleId,
    consequenceEn: rule.consequenceEn,
    consequenceFr: rule.consequenceFr,
    reasonEn: rule.reasonEn,
    reasonFr: rule.reasonFr,
    citation: rule.citation,
    doi: rule.doi,
  }));

  return {
    moduleId: M6_MODULE_ID,
    asOfUtc,
    staleEvaluated,
    headlineRuleEn: M6_HEADLINE_RULE.en,
    headlineRuleFr: M6_HEADLINE_RULE.fr,
    rankRuleEn: M6_RANK_RULE.en,
    rankRuleFr: M6_RANK_RULE.fr,
    rows: rankedRows,
    cascades,
    ranks,
    absentModuleIds: rankedRows.filter((row) => row.status === "absent").map((row) => row.moduleId),
  };
}

function briefToken(value: string | null, max: number): { text: string; omitted: boolean } {
  if (!value) return { text: "_", omitted: false };
  if (value.includes("\n") || value.includes("\r") || value.includes('"') || value.length > max) {
    return { text: "_", omitted: true };
  }
  if (/\s/.test(value)) return { text: `"${value}"`, omitted: false };
  return { text: value, omitted: false };
}

function formatBriefValue(value: number | string | null): { text: string; omitted: boolean } {
  if (value === null) return { text: "_", omitted: false };
  if (typeof value === "number") return { text: formatLedgerNumber(value), omitted: false };
  return briefToken(value, 32);
}

interface BriefingFlags {
  header: "full" | "short";
  sources: boolean;
  times: boolean;
  ranks: boolean;
  cascades: boolean;
}

function renderBriefing(
  synthesis: M6Synthesis,
  lang: M6Lang,
  flags: BriefingFlags,
): { text: string; notes: string[] } {
  const notes: string[] = [];
  let omittedSource = false;
  let omittedTime = false;
  let omittedUnit = false;
  let omittedValue = false;
  const lines: string[] = [M6_NOT_FOR_NAVIGATION[lang]];
  const clock = briefToken(synthesis.asOfUtc, 40);
  lines.push(clock.omitted || !synthesis.asOfUtc ? "clock=none" : `clock=${clock.text}`);
  lines.push(...(flags.header === "full" ? FULL_RULES[lang] : SHORT_RULES[lang]));
  for (const row of synthesis.rows) {
    if (row.status === "absent") {
      lines.push(`${row.moduleId} ${STATUS_WORD[lang].absent} ${M6_ABSENT_REASON[lang]}`);
      continue;
    }
    const value = formatBriefValue(row.value);
    if (value.omitted) omittedValue = true;
    const unit = briefToken(row.unit, 16);
    if (unit.omitted) omittedUnit = true;
    const source = flags.sources ? briefToken(row.sourceId, 40) : { text: "_", omitted: false };
    if (flags.sources && source.omitted) omittedSource = true;
    const time = flags.times ? briefToken(row.timestampUtc, 40) : { text: "_", omitted: false };
    if (flags.times && time.omitted) omittedTime = true;
    const kind = row.kind ? KIND_WORD[lang][row.kind] : "_";
    lines.push(
      `${row.moduleId} ${STATUS_WORD[lang][row.status]} ${value.text} ${unit.text} ${source.text} ${time.text} ${kind}`,
    );
  }
  if (flags.ranks) {
    for (const group of synthesis.ranks) {
      const unit = briefToken(group.unit, 16);
      const parts = group.entries.map((entry) => `${entry.moduleId}=${entry.rank}`);
      lines.push(`${lang === "fr" ? "rang" : "rank"} ${unit.text} ${parts.join(" ")}`);
    }
  }
  if (flags.cascades) {
    for (const link of synthesis.cascades) {
      lines.push(
        `${lang === "fr" ? "lien" : "link"} ${link.leftModuleId}+${link.rightModuleId} ${link.doi}`,
      );
    }
  }
  if (!flags.sources) notes.push(NOTES[lang].sources);
  else if (omittedSource) notes.push(NOTES[lang].sources);
  if (!flags.times) notes.push(NOTES[lang].times);
  else if (omittedTime) notes.push(NOTES[lang].times);
  if (omittedUnit) notes.push(NOTES[lang].units);
  if (omittedValue) notes.push(NOTES[lang].values);
  if (notes.length) lines.push(...notes);
  return { text: `${lines.join("\n")}\n`, notes };
}

const BRIEFING_VARIANTS: readonly BriefingFlags[] = [
  { header: "full", sources: true, times: true, ranks: true, cascades: true },
  { header: "short", sources: true, times: true, ranks: true, cascades: true },
  { header: "short", sources: false, times: true, ranks: true, cascades: true },
  { header: "short", sources: false, times: false, ranks: true, cascades: true },
  { header: "short", sources: false, times: false, ranks: false, cascades: true },
  { header: "short", sources: false, times: false, ranks: false, cascades: false },
];

export function renderWatchBriefing(
  facts: readonly LedgerFact[],
  lang: M6Lang,
  asOfUtc?: string | null,
): string {
  const language = asLang(lang);
  const synthesis = buildM6Synthesis({ facts }, asOfUtc === undefined ? undefined : { asOfUtc });
  for (const flags of BRIEFING_VARIANTS) {
    const rendered = renderBriefing(synthesis, language, flags);
    if (utf8ByteLength(rendered.text) <= M6_BRIEFING_BYTE_LIMIT) return rendered.text;
  }
  const fallback = renderBriefing(
    synthesis,
    language,
    BRIEFING_VARIANTS[BRIEFING_VARIANTS.length - 1] ?? BRIEFING_VARIANTS[0]!,
  );
  return `BRIEFING_TRUNCATED\n${fallback.text}`;
}

/** Plain text for a value; buildM6Csv escapes every cell once with csvCell. */
function csvValue(value: number | string | null): string {
  if (value === null) return "";
  return formatLedgerNumber(value);
}

export function buildM6Csv(synthesis: M6Synthesis): string {
  const header = [
    "record",
    "module_id",
    "slot",
    "status",
    "fact_id",
    "value",
    "unit",
    "kind",
    "source_id",
    "source_doi",
    "timestamp_utc",
    "licence",
    "reason_en",
    "reason_fr",
    "rank",
  ];
  const lines = [header.join(",")];
  for (const row of synthesis.rows) {
    lines.push(
      [
        "hazard",
        row.moduleId,
        row.slot,
        row.status,
        row.factId ?? "",
        csvValue(row.value),
        row.unit ?? "",
        row.kind ?? "",
        row.sourceId ?? "",
        row.sourceDoi ?? "",
        row.timestampUtc ?? "",
        row.licence ?? "",
        row.reasonEn ?? "",
        row.reasonFr ?? "",
        row.rank === null ? "" : String(row.rank),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  for (const link of synthesis.cascades) {
    lines.push(
      [
        "cascade",
        `${link.leftModuleId}+${link.rightModuleId}`,
        "",
        "present",
        link.id,
        "",
        "",
        "",
        "",
        link.doi,
        "",
        "",
        link.reasonEn,
        link.reasonFr,
        "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

function matlabString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function matlabNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "NaN";
  const text = Object.is(value, -0) ? "0" : value.toString();
  return text === "-0" ? "0" : text;
}

export function buildM6Matlab(synthesis: M6Synthesis): string {
  const moduleIds = synthesis.rows.map((row) => matlabString(row.moduleId));
  const statuses = synthesis.rows.map((row) => matlabString(row.status));
  const values = synthesis.rows.map((row) =>
    matlabNumber(typeof row.value === "number" ? row.value : null),
  );
  const units = synthesis.rows.map((row) => matlabString(row.unit ?? ""));
  const kinds = synthesis.rows.map((row) => matlabString(row.kind ?? ""));
  const ordinaryRules = M6_CASCADE_RULES.filter((rule) => rule.id !== WAHL_2015_CASCADE_SPEC.id);
  const links = ordinaryRules.map(
    (rule) =>
      `if cascade_ok(status_of(${matlabString(rule.leftModuleId)}, module_id, status), status_of(${matlabString(rule.rightModuleId)}, module_id, status))\n    fprintf('link %s+%s %s\\n', ${matlabString(rule.leftModuleId)}, ${matlabString(rule.rightModuleId)}, ${matlabString(rule.doi)});\nend`,
  );
  const rainfall = synthesis.cascades.find((link) => link.id === WAHL_2015_CASCADE_SPEC.id);
  if (rainfall) {
    links.push(
      `if cascade_ok(status_of(${matlabString(rainfall.leftModuleId)}, module_id, status), 'present')\n    fprintf('link %s+%s %s\\n', ${matlabString(rainfall.leftModuleId)}, ${matlabString(rainfall.rightModuleId)}, ${matlabString(rainfall.doi)});\nend`,
    );
  }
  const body = [
    "function multi_hazard_synthesis()",
    "% Blue Intelligence M6 multi-hazard synthesis.",
    "% Standalone core MATLAB. No toolbox, no network, no score, no weights.",
    "% Not for navigation.",
    "% Ne pas utiliser pour la navigation.",
    "% Rows are copied from the ledger. NaN means the headline is absent or not numeric.",
    "% A cascade line is printed only when both endpoint statuses are present.",
    `% clock = ${matlabString(synthesis.asOfUtc ?? "")};`,
    `module_id = {${moduleIds.join("; ")}};`,
    `status = {${statuses.join("; ")}};`,
    `value = [${values.join("; ")}];`,
    `unit = {${units.join("; ")}};`,
    `kind = {${kinds.join("; ")}};`,
    "fprintf('Not for navigation.\\n');",
    "fprintf('Ne pas utiliser pour la navigation.\\n');",
    "for k = 1:numel(module_id)",
    "    fprintf('%s %s %g %s\\n', module_id{k}, status{k}, value(k), unit{k});",
    "end",
    ...links,
    "end",
    "",
    "function status = status_of(name, module_id, status_list)",
    "status = 'absent';",
    "for k = 1:numel(module_id)",
    "    if strcmp(module_id{k}, name)",
    "        status = status_list{k};",
    "        return;",
    "    end",
    "end",
    "end",
    "",
    M6_MATLAB_HELPERS.trimEnd(),
    "",
  ];
  return body.join("\n");
}
