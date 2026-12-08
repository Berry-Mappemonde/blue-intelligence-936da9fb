import { PRESETS, type Bbox, type PresetId } from "./places";

export const PORT_COVERAGE_PAD_DEG = 0.05;

/**
 * Union of the New York / FloodNet preset and the plotted 19 CFR 101.3
 * New York ports, padded by PORT_COVERAGE_PAD_DEG. The preset box itself
 * stays the FloodNet city box.
 */
export const NYC_PORT_COVERAGE_BBOX: Bbox = [
  -78.92837205890785, 40.300000000000004, -73.39652665437842, 45.04144153720481,
];

export function portCoverageBbox(preset: PresetId): Bbox {
  return preset === "nyc" ? NYC_PORT_COVERAGE_BBOX : PRESETS[preset].bbox;
}

export function presetCameraBounds(preset: PresetId): { fit: Bbox; max: Bbox } {
  return { fit: PRESETS[preset].bbox, max: portCoverageBbox(preset) };
}
