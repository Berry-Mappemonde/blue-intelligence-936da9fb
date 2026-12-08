// Captain tide window and under-keel clearance.
// clearance = chart_sounding + tide - draft - margin - negative_surge
// All terms are meters. ETOPO is rejected: a ~450 m grid must never enter under-keel clearance.
import {
  ICESAT2_FORBIDDEN,
  mentionsIcesat2,
  mentionsSatelliteDerivedBathymetry,
  SDB_FORBIDDEN,
} from "./bathymetry-source";
import type { DemoVesselInput } from "./demo-vessel";
import { DEMO_VESSEL_LABEL } from "./demo-vessel";
import type { LandfallFactKind, LedgerFact } from "./landfall-ledger";

export const UKC_FORMULA = "chart_sounding + tide - draft - margin - negative_surge";
export const ETOPO_FORBIDDEN_FOR_UKC = "ETOPO_FORBIDDEN_FOR_UKC";

export interface UnderKeelInput {
  chartSoundingM: number;
  tideM: number;
  draftM: number;
  marginM: number;
  /** Non-negative set-down (meters). Positive surge does not reduce clearance and is passed as 0. */
  negativeSurgeM: number;
  etopoDepthM?: number | null;
  sdbDepthM?: number | null;
  source?: string;
}

export interface UnderKeelResult {
  clearanceM: number | null;
  ok: boolean;
  code:
    | "OK"
    | typeof ETOPO_FORBIDDEN_FOR_UKC
    | typeof SDB_FORBIDDEN
    | typeof ICESAT2_FORBIDDEN
    | "INVALID_INPUT";
  formula: typeof UKC_FORMULA;
}

export interface TideSample {
  timeUtc: string | null;
  heightM: number | null;
  kind: "H" | "L" | null;
}

export interface ClearanceEvent {
  timeUtc: string;
  tideM: number;
  negativeSurgeM: number;
  observedM: number;
}

export type CaptainTag = "measured" | "derived" | "absent" | "user_input";

export interface CaptainFact {
  moduleId: "captain";
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  tag: CaptainTag;
  provenanceEn: string;
  provenanceFr: string;
  uncertainty: number | null;
  source: { id: string; labelEn: string; labelFr: string };
}

const FORMULA_EN =
  "Under-keel clearance uses chart sounding, tide, draft, safety margin and negative surge. ETOPO is forbidden.";
const FORMULA_FR =
  "Le tirant d’eau sous quille utilise la sonde de la carte, la marée, le tirant d’eau, la marge et la décote. ETOPO est interdit.";
const USER_SOURCE = {
  id: "user-input",
  labelEn: DEMO_VESSEL_LABEL.en,
  labelFr: DEMO_VESSEL_LABEL.fr,
} as const;
const TIDE_SOURCE = {
  id: "noaa-coops",
  labelEn: "NOAA CO-OPS",
  labelFr: "NOAA CO-OPS",
} as const;

function etopoKey(input: object): boolean {
  return Object.keys(input).some((key) => /etopo/i.test(key));
}

/** Rejects any ETOPO depth field. A forbidden input never produces a clearance number. */
export function underKeelClearance(input: UnderKeelInput): UnderKeelResult {
  if (etopoKey(input)) {
    return { clearanceM: null, ok: false, code: ETOPO_FORBIDDEN_FOR_UKC, formula: UKC_FORMULA };
  }
  if (mentionsIcesat2(input)) {
    return { clearanceM: null, ok: false, code: ICESAT2_FORBIDDEN, formula: UKC_FORMULA };
  }
  if (mentionsSatelliteDerivedBathymetry(input)) {
    return { clearanceM: null, ok: false, code: SDB_FORBIDDEN, formula: UKC_FORMULA };
  }
  const { chartSoundingM, tideM, draftM, marginM, negativeSurgeM } = input;
  const terms = [chartSoundingM, tideM, draftM, marginM, negativeSurgeM];
  if (terms.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    return { clearanceM: null, ok: false, code: "INVALID_INPUT", formula: UKC_FORMULA };
  }
  if (chartSoundingM < 0 || draftM < 0 || marginM < 0 || negativeSurgeM < 0) {
    return { clearanceM: null, ok: false, code: "INVALID_INPUT", formula: UKC_FORMULA };
  }
  return {
    clearanceM: chartSoundingM + tideM - draftM - marginM - negativeSurgeM,
    ok: true,
    code: "OK",
    formula: UKC_FORMULA,
  };
}

/**
 * Set-down at a shared timestamp. Residual = observed − predicted.
 * A negative residual is a set-down; a non-negative residual has negative surge 0.
 * No timestamp match returns null — the gap is not filled with zero.
 */
export function clearanceEvent(
  water: { timeUtc: string | null; valueM: number | null },
  predictions: readonly TideSample[],
): ClearanceEvent | null {
  if (water.timeUtc == null || water.valueM == null || !Number.isFinite(water.valueM)) return null;
  for (let index = predictions.length - 1; index >= 0; index -= 1) {
    const sample = predictions[index];
    if (
      !sample ||
      sample.timeUtc !== water.timeUtc ||
      sample.heightM == null ||
      !Number.isFinite(sample.heightM)
    )
      continue;
    const residual = water.valueM - sample.heightM;
    return {
      timeUtc: sample.timeUtc,
      tideM: sample.heightM,
      negativeSurgeM: residual < 0 ? -residual : 0,
      observedM: water.valueM,
    };
  }
  return null;
}

export function nextTide(predictions: readonly TideSample[], kind: "H" | "L"): TideSample | null {
  return (
    predictions.find(
      (sample) => sample.kind === kind && sample.heightM != null && sample.timeUtc != null,
    ) ?? null
  );
}

function captainKind(tag: CaptainTag): LandfallFactKind {
  if (tag === "user_input") return "user_input";
  if (tag === "measured") return "measured";
  if (tag === "derived") return "computed";
  return "unavailable";
}

export function captainFactToLedger(entry: CaptainFact): LedgerFact {
  return {
    moduleId: entry.moduleId,
    factId: entry.factId,
    labelEn: entry.labelEn,
    labelFr: entry.labelFr,
    value: entry.tag === "absent" ? null : entry.value,
    unit: entry.unit,
    kind: captainKind(entry.tag),
    source: entry.source,
    uncertainty: entry.uncertainty,
    caveatEn: entry.provenanceEn,
    caveatFr: entry.provenanceFr,
  };
}

function userFact(
  factId: string,
  labelEn: string,
  labelFr: string,
  value: number,
  noteEn: string,
  noteFr: string,
): CaptainFact {
  return {
    moduleId: "captain",
    factId,
    labelEn,
    labelFr,
    value,
    unit: "m",
    tag: "user_input",
    provenanceEn: noteEn,
    provenanceFr: noteFr,
    uncertainty: null,
    source: USER_SOURCE,
  };
}

function absent(
  factId: string,
  labelEn: string,
  labelFr: string,
  provenanceEn: string,
  provenanceFr: string,
): CaptainFact {
  return {
    moduleId: "captain",
    factId,
    labelEn,
    labelFr,
    value: null,
    unit: "m",
    tag: "absent",
    provenanceEn,
    provenanceFr,
    uncertainty: null,
    source: TIDE_SOURCE,
  };
}

export function buildCaptainFacts(input: {
  vessel: DemoVesselInput;
  event: ClearanceEvent | null;
  tideReason: string | null;
}): CaptainFact[] {
  const vesselNoteEn = `${DEMO_VESSEL_LABEL.en}. Not a measurement.`;
  const vesselNoteFr = `${DEMO_VESSEL_LABEL.fr}. Ce n’est pas une mesure.`;
  const facts: CaptainFact[] = [
    userFact(
      "captain:draft",
      "Draft",
      "Tirant d’eau",
      input.vessel.draftM,
      vesselNoteEn,
      vesselNoteFr,
    ),
    userFact(
      "captain:margin",
      "Safety margin",
      "Marge de sécurité",
      input.vessel.safetyMarginM,
      vesselNoteEn,
      vesselNoteFr,
    ),
    userFact(
      "captain:chart-sounding",
      "Chart sounding",
      "Sonde de la carte",
      input.vessel.chartSoundingM,
      `${vesselNoteEn} Chart sounding is user entry, never ETOPO.`,
      `${vesselNoteFr} La sonde est une saisie utilisateur, jamais ETOPO.`,
    ),
    userFact(
      "captain:dock-height",
      "Dock height above MLLW",
      "Hauteur du quai au-dessus de MLLW",
      input.vessel.dockHeightAboveMllwM,
      `${vesselNoteEn} Not an under-keel term.`,
      `${vesselNoteFr} N’entre pas dans le tirant sous quille.`,
    ),
  ];
  if (!input.event) {
    facts.push(
      absent(
        "captain:tide",
        "Tide at clearance time",
        "Marée à l’instant du tirant",
        input.tideReason ??
          "No CO-OPS prediction shares a timestamp with the observed water level.",
        input.tideReason ?? "Aucune prédiction CO-OPS ne partage l’horodatage du niveau observé.",
      ),
    );
    facts.push(
      absent(
        "captain:negative-surge",
        "Negative surge",
        "Décote",
        "Negative surge is absent until an observed level and a prediction share a timestamp.",
        "La décote est absente tant qu’un niveau observé et une prédiction ne partagent pas un horodatage.",
      ),
    );
    facts.push(
      absent(
        "captain:ukc",
        "Under-keel clearance",
        "Tirant d’eau sous quille",
        "Clearance is not computed while tide or negative surge is absent.",
        "Le tirant sous quille n’est pas calculé tant que la marée ou la décote est absente.",
      ),
    );
    return facts;
  }
  facts.push({
    moduleId: "captain",
    factId: "captain:tide",
    labelEn: "Tide at clearance time",
    labelFr: "Marée à l’instant du tirant",
    value: input.event.tideM,
    unit: "m",
    tag: "measured",
    provenanceEn: `NOAA CO-OPS prediction at ${input.event.timeUtc}.`,
    provenanceFr: `Prédiction NOAA CO-OPS à ${input.event.timeUtc}.`,
    uncertainty: null,
    source: TIDE_SOURCE,
  });
  facts.push({
    moduleId: "captain",
    factId: "captain:negative-surge",
    labelEn: "Negative surge",
    labelFr: "Décote",
    value: input.event.negativeSurgeM,
    unit: "m",
    tag: "derived",
    provenanceEn:
      "max(0, predicted − observed) at the shared timestamp. A higher-than-predicted level contributes 0, not a made-up set-down.",
    provenanceFr:
      "max(0, prévu − observé) à l’horodatage commun. Un niveau plus haut que la prédiction contribue 0, pas une décote inventée.",
    uncertainty: null,
    source: TIDE_SOURCE,
  });
  const clearance = underKeelClearance({
    chartSoundingM: input.vessel.chartSoundingM,
    tideM: input.event.tideM,
    draftM: input.vessel.draftM,
    marginM: input.vessel.safetyMarginM,
    negativeSurgeM: input.event.negativeSurgeM,
  });
  if (!clearance.ok || clearance.clearanceM == null) {
    facts.push(
      absent(
        "captain:ukc",
        "Under-keel clearance",
        "Tirant d’eau sous quille",
        clearance.code,
        clearance.code,
      ),
    );
    return facts;
  }
  facts.push({
    moduleId: "captain",
    factId: "captain:ukc",
    labelEn: "Under-keel clearance",
    labelFr: "Tirant d’eau sous quille",
    value: clearance.clearanceM,
    unit: "m",
    tag: "derived",
    provenanceEn: `${FORMULA_EN} Formula: ${UKC_FORMULA}.`,
    provenanceFr: `${FORMULA_FR} Formule : ${UKC_FORMULA}.`,
    uncertainty: null,
    source: TIDE_SOURCE,
  });
  return facts;
}
