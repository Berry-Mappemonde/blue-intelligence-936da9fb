// Composes the existing tsunami-physics functions for one source; no new physics here.
import {
  greenAmplify,
  haversineKm,
  peakUpliftM,
  sampleDepth,
  spread,
  travelTimeMinutes,
  upliftField,
  type EtopoGrid,
  type Fault,
  type GeoPoint,
} from "./tsunami-physics";

export interface ScenarioResult {
  eta0M: number;
  maxSubsidenceM: number;
  travelMinutes: number | null;
  sourceDepthM: number | null;
  hRefM: number;
  shoalingFactor: number | null;
  distanceKm: number;
  spreadingFactor: number;
  offshoreAmplitudeM: number | null;
}
export const UPLIFT_GRID_POINTS = 41;

export function runScenario(
  fault: Fault,
  site: GeoPoint,
  etopo: EtopoGrid,
  hRefM: number,
): ScenarioResult {
  const eta0M = peakUpliftM(fault);
  const half = Math.max(fault.lengthKm, fault.widthKm),
    axis = Array.from(
      { length: UPLIFT_GRID_POINTS },
      (_, i) => -half + (2 * half * i) / (UPLIFT_GRID_POINTS - 1),
    );
  const field = upliftField(fault, { eastKm: axis, northKm: axis });
  const travelMinutes =
    travelTimeMinutes(etopo, { lat: fault.lat, lon: fault.lon }, [site])[0] ?? null;
  const sourceDepthM = sampleDepth(etopo, fault.lat, fault.lon);
  const distanceKm = haversineKm(fault.lat, fault.lon, site.lat, site.lon),
    spreadingFactor = spread(distanceKm, fault.lengthKm);
  const shoalingFactor = sourceDepthM != null ? greenAmplify(1, sourceDepthM, hRefM) : null;
  return {
    eta0M,
    maxSubsidenceM: field.maxSubsidenceM,
    travelMinutes,
    sourceDepthM,
    hRefM,
    shoalingFactor,
    distanceKm,
    spreadingFactor,
    offshoreAmplitudeM:
      sourceDepthM != null ? spreadingFactor * greenAmplify(eta0M, sourceDepthM, hRefM) : null,
  };
}
