// Demonstration nautical preset — user-input values, explicitly labelled (not measured).

export const DEMO_VESSEL_PRESET_ID = "leopard-46-demo";

export const DEMO_VESSEL_LABEL = {
  en: "Demo user input — Leopard 46",
  fr: "Entrée utilisateur de démo — Leopard 46",
} as const;

export interface DemoVesselPreset {
  id: typeof DEMO_VESSEL_PRESET_ID;
  vesselName: string;
  vesselTypeEn: string;
  vesselTypeFr: string;
  draftM: number;
  safetyMarginM: number;
  chartSoundingM: number;
  dockHeightAboveMllwM: number;
  kind: "user_input";
  labelEn: typeof DEMO_VESSEL_LABEL.en;
  labelFr: typeof DEMO_VESSEL_LABEL.fr;
}

export const LEOPARD_46_DEMO_PRESET: DemoVesselPreset = {
  id: DEMO_VESSEL_PRESET_ID,
  vesselName: "Leopard 46",
  vesselTypeEn: "Catamaran",
  vesselTypeFr: "Catamaran",
  draftM: 1.35,
  safetyMarginM: 0.6,
  chartSoundingM: 2.5,
  dockHeightAboveMllwM: 2.2,
  kind: "user_input",
  labelEn: DEMO_VESSEL_LABEL.en,
  labelFr: DEMO_VESSEL_LABEL.fr,
};

export type DemoVesselInput = Pick<
  DemoVesselPreset,
  "draftM" | "safetyMarginM" | "chartSoundingM" | "dockHeightAboveMllwM"
>;

export interface DemoVesselValidation {
  ok: boolean;
  errors: string[];
}

const LIMITS = {
  draftM: { min: 0.5, max: 4 },
  safetyMarginM: { min: 0, max: 3 },
  chartSoundingM: { min: 0, max: 30 },
  dockHeightAboveMllwM: { min: 0, max: 10 },
} as const;

function checkRange(name: string, value: unknown, min: number, max: number, errors: string[]) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`${name} must be a finite number`);
    return;
  }
  if (value < min || value > max) errors.push(`${name} must be between ${min} and ${max} m`);
}

export function validateDemoVessel(input: Partial<DemoVesselInput>): DemoVesselValidation {
  const errors: string[] = [];
  checkRange("draftM", input.draftM, LIMITS.draftM.min, LIMITS.draftM.max, errors);
  checkRange(
    "safetyMarginM",
    input.safetyMarginM,
    LIMITS.safetyMarginM.min,
    LIMITS.safetyMarginM.max,
    errors,
  );
  checkRange(
    "chartSoundingM",
    input.chartSoundingM,
    LIMITS.chartSoundingM.min,
    LIMITS.chartSoundingM.max,
    errors,
  );
  checkRange(
    "dockHeightAboveMllwM",
    input.dockHeightAboveMllwM,
    LIMITS.dockHeightAboveMllwM.min,
    LIMITS.dockHeightAboveMllwM.max,
    errors,
  );
  return { ok: errors.length === 0, errors };
}

export function emptyDemoVessel(): DemoVesselInput {
  return {
    draftM: NaN,
    safetyMarginM: NaN,
    chartSoundingM: NaN,
    dockHeightAboveMllwM: NaN,
  };
}

export function demoVesselFromPreset(
  preset: DemoVesselPreset = LEOPARD_46_DEMO_PRESET,
): DemoVesselInput {
  return {
    draftM: preset.draftM,
    safetyMarginM: preset.safetyMarginM,
    chartSoundingM: preset.chartSoundingM,
    dockHeightAboveMllwM: preset.dockHeightAboveMllwM,
  };
}

export function requiredUkct(input: DemoVesselInput): number | null {
  const need = input.draftM + input.safetyMarginM;
  return Number.isFinite(need) ? need : null;
}
