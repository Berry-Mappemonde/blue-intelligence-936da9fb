// M7 saltwater intrusion. Pure functions: no network, no invented observations.
// Every numeric result is either a parsed source value, a unit conversion, or a labelled derivation.

import { COOPS_SEARCH_RADIUS_KM, SALT_WINDOW_DEG } from "./bi-relay-policy";

export const PSS78_CITATION =
  "UNESCO (1983) Algorithms for computation of fundamental properties of seawater. UNESCO technical papers in marine science 44. Practical Salinity Scale 1978.";
export const PSS78_STANDARD_CONDUCTIVITY_MS_CM = 42.914;
export const PSS78_REFERENCE = {
  conductivityMilliSiemensPerCm: 42.914,
  temperatureC: 15,
  pressureDbar: 0,
  practicalSalinity: 35,
} as const;
export const PSS78_A = [0.008, -0.1692, 25.3851, 14.0941, -7.0261, 2.7081] as const;
export const PSS78_B = [0.0005, -0.0056, -0.0066, -0.0375, 0.0636, -0.0144] as const;
export const PSS78_C = [0.6766097, 2.00564e-2, 1.104259e-4, -6.9698e-7, 1.0031e-9] as const;
export const PSS78_K = 0.0162;
export const INTERNATIONAL_FOOT_M = 0.3048;
export const CUBIC_FOOT_TO_M3 = 0.0283168;
export const STATUTE_MILE_TO_KM = 1.609344;
/** Same mean Earth radius as tsunami-physics EARTH_RADIUS_KM. Distances that use it are derived. */
export const SALT_EARTH_RADIUS_KM = 6371.0088;

export const GHYBEN_HERZBERG_ASSUMPTION = {
  freshDensityKgM3: 1000,
  saltDensityKgM3: 1025,
  kind: "assumption",
  citation:
    "Badon-Ghyben (1888) and Herzberg (1901), sharp hydrostatic interface z = ρ_f / (ρ_s − ρ_f) · h.",
} as const;

export const HANSEN_RATTRAY_CITATION = {
  citation:
    "Hansen, D. V. & Rattray, M. (1966) New dimensions in estuary classification. Limnology and Oceanography 11(3):319-326.",
  doi: "10.4319/lo.1966.11.3.0319",
  calibrated: false,
  value: null,
  reason: "no_estuary_geometry",
} as const;

export const SALT_EXCLUDED_FEEDS = [
  { id: "nwis-gwlevels", detail: "Legacy NWIS gwlevels is excluded." },
  { id: "parameter-90410", detail: "Real-time USGS parameter 90410 is not requested." },
  {
    id: "coops-salinity",
    detail: "CO-OPS salinity is not requested; water level and datums only.",
  },
] as const;

export const SALT_REASON_CODES = [
  "empty",
  "nan",
  "sentinel",
  "missing_code",
  "equipment",
  "non_numeric",
  "non_finite",
  "non_positive_conductivity",
  "unit_unrecognized",
  "insufficient_pairs",
  "degenerate_discharge",
  "fewer_than_two_estuary_gauges",
  "no_estuary_channel_geometry",
  "threshold_not_set",
  "threshold_not_bracketed",
  "no_estuary_geometry",
  "framework_not_calibrated",
  "altitude_unit_not_provided",
  "land_surface_elevation_missing",
  "altitude_datum_missing",
  "altitude_datum_not_on_coops_sheet",
  "head_not_above_datum",
  "level_datum_unspecified",
  "missing_marine_datum",
  "beyond_search_radius",
  "invalid_density_assumption",
  "no_data",
] as const;

export type SaltReason = (typeof SALT_REASON_CODES)[number];

const NUMERIC_SENTINELS = new Set([-999, -9999, -99999, -999999, -9999999]);

export interface ParsedNumber {
  value: number | null;
  raw: string | null;
  reason: SaltReason | null;
}

export function parseObservedNumber(raw: unknown, declaredNoData?: number | null): ParsedNumber {
  if (raw == null) return { value: null, raw: null, reason: "empty" };
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null, raw: "", reason: "empty" };
    const token = trimmed.toLowerCase();
    if (token === "nan") return { value: null, raw: trimmed, reason: "nan" };
    if (token === "mm" || token === "m" || token === "***" || token === "--")
      return { value: null, raw: trimmed, reason: "missing_code" };
    if (token === "eqp" || token === "equip")
      return { value: null, raw: trimmed, reason: "equipment" };
    if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(trimmed))
      return { value: null, raw: trimmed, reason: "non_numeric" };
    return { ...parseObservedNumber(Number(trimmed), declaredNoData), raw: trimmed };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, raw: String(raw), reason: "nan" };
    if (
      NUMERIC_SENTINELS.has(raw) ||
      (declaredNoData != null && Number.isFinite(declaredNoData) && raw === declaredNoData)
    ) {
      return { value: null, raw: String(raw), reason: "sentinel" };
    }
    return { value: raw, raw: String(raw), reason: null };
  }
  return { value: null, raw: null, reason: "non_numeric" };
}

export interface Pss78Result {
  practicalSalinity: number | null;
  reason: SaltReason | null;
  withinPss78Range: boolean | null;
  conductivityMilliSiemensPerCm: number | null;
  temperatureC: number;
  pressureDbar: number;
  method: "PSS-78";
  citation: typeof PSS78_CITATION;
  kind: "derived";
}

function pss78Result(input: Omit<Pss78Result, "method" | "citation" | "kind">): Pss78Result {
  return { method: "PSS-78", citation: PSS78_CITATION, kind: "derived", ...input };
}

/** Practical salinity, PSS-78, on the IPTS-68 temperature of UNESCO (1983). Inputs are conductivity (mS/cm), temperature (°C) and pressure (dbar). */
export function practicalSalinityPss78(
  conductivityMilliSiemensPerCm: number,
  temperatureC: number,
  pressureDbar: number,
): Pss78Result {
  const unavailable = (reason: SaltReason, conductivity: number | null = null): Pss78Result =>
    pss78Result({
      temperatureC,
      pressureDbar,
      conductivityMilliSiemensPerCm: conductivity,
      practicalSalinity: null,
      withinPss78Range: null,
      reason,
    });
  if (
    !Number.isFinite(conductivityMilliSiemensPerCm) ||
    !Number.isFinite(temperatureC) ||
    !Number.isFinite(pressureDbar)
  ) {
    return unavailable("non_finite");
  }
  if (conductivityMilliSiemensPerCm <= 0)
    return unavailable("non_positive_conductivity", conductivityMilliSiemensPerCm);
  const ratio = conductivityMilliSiemensPerCm / PSS78_STANDARD_CONDUCTIVITY_MS_CM;
  const denominator =
    1 +
    3.426e-2 * temperatureC +
    4.464e-4 * temperatureC * temperatureC +
    (4.215e-1 + -3.107e-3 * temperatureC) * ratio;
  if (denominator === 0) return unavailable("non_finite", conductivityMilliSiemensPerCm);
  const pressureFactor =
    1 +
    (pressureDbar * (2.07e-5 + pressureDbar * (-6.37e-10 + pressureDbar * 3.989e-15))) /
      denominator;
  const c0 = PSS78_C[0],
    c1 = PSS78_C[1],
    c2 = PSS78_C[2],
    c3 = PSS78_C[3],
    c4 = PSS78_C[4];
  const temperatureFactor =
    c0 + temperatureC * (c1 + temperatureC * (c2 + temperatureC * (c3 + temperatureC * c4)));
  if (pressureFactor === 0 || temperatureFactor === 0)
    return unavailable("non_finite", conductivityMilliSiemensPerCm);
  const rt = ratio / (pressureFactor * temperatureFactor);
  const root = Math.sqrt(Math.abs(rt));
  let salinity = 0;
  let correction = 0;
  let power = 1;
  for (let i = 0; i < 6; i += 1) {
    salinity += PSS78_A[i]! * power;
    correction += PSS78_B[i]! * power;
    power *= root;
  }
  const dt = temperatureC - 15;
  const scale = 1 + PSS78_K * dt;
  if (scale === 0 || !Number.isFinite(salinity))
    return unavailable("non_finite", conductivityMilliSiemensPerCm);
  salinity += (dt / scale) * correction;
  return pss78Result({
    temperatureC,
    pressureDbar,
    conductivityMilliSiemensPerCm,
    practicalSalinity: salinity,
    withinPss78Range: salinity >= 2 && salinity <= 42,
    reason: null,
  });
}

/** USGS 00095 is specific conductance at 25°C. PSS-78 is evaluated at that reference temperature and 0 dbar. */
export function salinityFromSpecificConductance(microsiemensPerCm: number): Pss78Result {
  return practicalSalinityPss78(microsiemensPerCm / 1000, 25, 0);
}

export function specificConductanceMicrosiemens(
  value: number,
  unit: string,
): { microsiemens: number | null; reason: SaltReason | null } {
  const normalized = unit
    .trim()
    .toLowerCase()
    .replaceAll("µ", "u")
    .replaceAll("μ", "u")
    .replaceAll(" ", "");
  if (normalized.startsWith("us/cm")) return { microsiemens: value, reason: null };
  if (normalized.startsWith("ms/cm")) return { microsiemens: value * 1000, reason: null };
  return { microsiemens: null, reason: "unit_unrecognized" };
}

export interface InterfaceResult {
  depthM: number | null;
  ratio: number | null;
  reason: SaltReason | null;
  kind: "derived";
  densityKind: "assumption";
}

export function ghybenHerzbergInterfaceDepthM(
  headAboveDatumM: number,
  densities: { fresh: number; salt: number } = {
    fresh: GHYBEN_HERZBERG_ASSUMPTION.freshDensityKgM3,
    salt: GHYBEN_HERZBERG_ASSUMPTION.saltDensityKgM3,
  },
): InterfaceResult {
  if (!Number.isFinite(headAboveDatumM))
    return {
      depthM: null,
      ratio: null,
      reason: "non_finite",
      kind: "derived",
      densityKind: "assumption",
    };
  if (!(densities.salt > densities.fresh) || densities.fresh <= 0) {
    return {
      depthM: null,
      ratio: null,
      reason: "invalid_density_assumption",
      kind: "derived",
      densityKind: "assumption",
    };
  }
  const ratio = densities.fresh / (densities.salt - densities.fresh);
  if (headAboveDatumM <= 0)
    return {
      depthM: null,
      ratio,
      reason: "head_not_above_datum",
      kind: "derived",
      densityKind: "assumption",
    };
  return {
    depthM: ratio * headAboveDatumM,
    ratio,
    reason: null,
    kind: "derived",
    densityKind: "assumption",
  };
}

export type WellLevelKind = "depth_below_land_surface" | "elevation" | "unspecified";

export function classifyWellLevel(description: string | null): WellLevelKind {
  const text = (description ?? "").toLowerCase();
  if (text.includes("below land surface")) return "depth_below_land_surface";
  if (text.includes("elevation")) return "elevation";
  return "unspecified";
}

export interface DatumRow {
  name: string;
  valueM: number;
}

export interface HeadResult {
  headM: number | null;
  waterTableM: number | null;
  reason: SaltReason | null;
  kind: "derived" | "unavailable";
}

function toMeters(value: number, unit: string | null): number | null {
  if (!unit) return null;
  const normalized = unit.trim().toLowerCase();
  if (normalized === "m" || normalized === "meter" || normalized === "meters") return value;
  if (normalized === "ft" || normalized === "feet" || normalized === "foot")
    return value * INTERNATIONAL_FOOT_M;
  return null;
}

export function freshwaterHeadAboveMarineDatum(
  input: {
    levelKind: WellLevelKind;
    value: number | null;
    unit: string | null;
    altitude: number | null;
    altitudeUnit: string | null;
    altitudeDatum: string | null;
  },
  datums: readonly DatumRow[] | null,
  marineDatum = "MSL",
): HeadResult {
  const unavailable = (reason: SaltReason): HeadResult => ({
    headM: null,
    waterTableM: null,
    reason,
    kind: "unavailable",
  });
  if (!datums || datums.length === 0) return unavailable("missing_marine_datum");
  const msl = datums.find((row) => row.name === marineDatum);
  if (!msl) return unavailable("missing_marine_datum");
  if (input.value == null) return unavailable("empty");
  if (input.levelKind === "unspecified") return unavailable("level_datum_unspecified");
  const readingM = toMeters(input.value, input.unit);
  if (readingM == null) return unavailable("unit_unrecognized");
  if (input.levelKind === "elevation") {
    if (!input.altitudeDatum) return unavailable("altitude_datum_missing");
    const sheet = datums.find((row) => row.name === input.altitudeDatum);
    if (!sheet) return unavailable("altitude_datum_not_on_coops_sheet");
    const headM = readingM + sheet.valueM - msl.valueM;
    return { headM, waterTableM: readingM, reason: null, kind: "derived" };
  }
  if (input.altitude == null) return unavailable("land_surface_elevation_missing");
  if (!input.altitudeUnit) return unavailable("altitude_unit_not_provided");
  if (!input.altitudeDatum) return unavailable("altitude_datum_missing");
  const sheet = datums.find((row) => row.name === input.altitudeDatum);
  if (!sheet) return unavailable("altitude_datum_not_on_coops_sheet");
  const altitudeM = toMeters(input.altitude, input.altitudeUnit);
  if (altitudeM == null) return unavailable("unit_unrecognized");
  const waterTableM = altitudeM - readingM;
  return {
    headM: waterTableM + sheet.valueM - msl.valueM,
    waterTableM,
    reason: null,
    kind: "derived",
  };
}

export interface LogLogFit {
  slope: number | null;
  intercept: number | null;
  r2: number | null;
  n: number;
  reason: SaltReason | null;
  conductanceUnit: "uS/cm";
  dischargeUnit: "m3/s";
  kind: "derived" | "unavailable";
}

export function logLogConductanceDischargeFit(
  pairs: readonly { conductanceMicroSiemens: number; dischargeM3s: number }[],
): LogLogFit {
  const usable = pairs.filter(
    (pair) =>
      pair.conductanceMicroSiemens > 0 &&
      pair.dischargeM3s > 0 &&
      Number.isFinite(pair.conductanceMicroSiemens) &&
      Number.isFinite(pair.dischargeM3s),
  );
  const base = {
    slope: null,
    intercept: null,
    r2: null,
    n: usable.length,
    conductanceUnit: "uS/cm" as const,
    dischargeUnit: "m3/s" as const,
  };
  if (usable.length < 3) return { ...base, reason: "insufficient_pairs", kind: "unavailable" };
  const xs = usable.map((pair) => Math.log10(pair.dischargeM3s));
  const ys = usable.map((pair) => Math.log10(pair.conductanceMicroSiemens));
  const n = xs.length;
  let sx = 0,
    sy = 0,
    sxx = 0,
    syy = 0,
    sxy = 0;
  for (let i = 0; i < n; i += 1) {
    const x = xs[i]!,
      y = ys[i]!;
    sx += x;
    sy += y;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  if (denom === 0) return { ...base, reason: "degenerate_discharge", kind: "unavailable" };
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  const mean = sy / n;
  let ssTot = 0,
    ssRes = 0;
  for (let i = 0; i < n; i += 1) {
    const fit = intercept + slope * xs[i]!;
    ssTot += (ys[i]! - mean) ** 2;
    ssRes += (ys[i]! - fit) ** 2;
  }
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return {
    slope,
    intercept,
    r2,
    n,
    reason: null,
    conductanceUnit: "uS/cm",
    dischargeUnit: "m3/s",
    kind: "derived",
  };
}

export interface SaltFrontGauge {
  estuaryId: string | null;
  riverKm: number | null;
  salinity: number | null;
}

export interface SaltFrontResult {
  distanceKm: number | null;
  reason: SaltReason | null;
  estuaryId: string | null;
  kind: "derived" | "unavailable";
  thresholdKind: "assumption" | "unset";
}

export function assessSaltFront(
  gauges: readonly SaltFrontGauge[],
  thresholdPsu: number | null,
): SaltFrontResult {
  if (thresholdPsu == null || !Number.isFinite(thresholdPsu)) {
    return {
      distanceKm: null,
      reason: "threshold_not_set",
      estuaryId: null,
      kind: "unavailable",
      thresholdKind: "unset",
    };
  }
  const groups = new Map<string, SaltFrontGauge[]>();
  for (const gauge of gauges) {
    if (gauge.salinity == null || !Number.isFinite(gauge.salinity) || !gauge.estuaryId) continue;
    const list = groups.get(gauge.estuaryId) ?? [];
    list.push(gauge);
    groups.set(gauge.estuaryId, list);
  }
  const sameEstuary = [...groups.entries()].filter(([, list]) => list.length >= 2);
  if (sameEstuary.length === 0) {
    return {
      distanceKm: null,
      reason: "fewer_than_two_estuary_gauges",
      estuaryId: null,
      kind: "unavailable",
      thresholdKind: "assumption",
    };
  }
  const [estuaryId, group] = sameEstuary.sort((a, b) => b[1].length - a[1].length)[0]!;
  if (group.some((gauge) => gauge.riverKm == null || !Number.isFinite(gauge.riverKm))) {
    return {
      distanceKm: null,
      reason: "no_estuary_channel_geometry",
      estuaryId,
      kind: "unavailable",
      thresholdKind: "assumption",
    };
  }
  const ordered = group
    .map((gauge) => ({ riverKm: gauge.riverKm as number, salinity: gauge.salinity as number }))
    .sort((a, b) => a.riverKm - b.riverKm);
  const exact = ordered.find((gauge) => gauge.salinity === thresholdPsu);
  if (exact)
    return {
      distanceKm: exact.riverKm,
      reason: null,
      estuaryId,
      kind: "derived",
      thresholdKind: "assumption",
    };
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const left = ordered[i]!,
      right = ordered[i + 1]!;
    const spans = (left.salinity - thresholdPsu) * (right.salinity - thresholdPsu) < 0;
    if (!spans || left.salinity === right.salinity) continue;
    const fraction = (left.salinity - thresholdPsu) / (left.salinity - right.salinity);
    return {
      distanceKm: left.riverKm + fraction * (right.riverKm - left.riverKm),
      reason: null,
      estuaryId,
      kind: "derived",
      thresholdKind: "assumption",
    };
  }
  return {
    distanceKm: null,
    reason: "threshold_not_bracketed",
    estuaryId,
    kind: "unavailable",
    thresholdKind: "assumption",
  };
}

export function hansenRattrayFramework(): typeof HANSEN_RATTRAY_CITATION {
  return HANSEN_RATTRAY_CITATION;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad,
    dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * SALT_EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function dischargeToM3s(
  value: number,
  unit: string,
): { value: number | null; reason: SaltReason | null } {
  const normalized = unit.trim().toLowerCase().replaceAll("³", "3").replaceAll("^", "");
  if (normalized === "m3/s" || normalized === "m^3/s") return { value, reason: null };
  if (normalized === "ft3/s" || normalized === "ft^3/s")
    return { value: value * CUBIC_FOOT_TO_M3, reason: null };
  return { value: null, reason: "unit_unrecognized" };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
export function usgsSiteId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (/^USGS-\d{8,15}$/.test(raw)) return raw;
  if (/^\d{8,15}$/.test(raw)) return `USGS-${raw}`;
  return null;
}
export function parseTimestamp(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}
function qualifiersOf(value: unknown): string[] {
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}
function coordinatesOf(value: unknown): { lat: number | null; lon: number | null } {
  const geometry = record(value);
  const coordinates = geometry?.["coordinates"];
  if (
    !Array.isArray(coordinates) ||
    typeof coordinates[0] !== "number" ||
    typeof coordinates[1] !== "number"
  )
    return { lat: null, lon: null };
  return { lon: coordinates[0], lat: coordinates[1] };
}

export interface QuantityReading {
  siteId: string;
  siteName: string | null;
  lat: number | null;
  lon: number | null;
  parameter: "00010" | "00060" | "00095" | "72019";
  value: number | null;
  raw: string | null;
  unit: string | null;
  reason: SaltReason | null;
  observedAt: string | null;
  approval: string | null;
  qualifiers: string[];
  source: "usgs-ogc-latest-continuous" | "usgs-ogc-field-measurements" | "usgs-iv";
  variableDescription: string | null;
  levelKind: WellLevelKind | null;
  verticalDatum: string | null;
  altitude: number | null;
  altitudeUnit: string | null;
  altitudeAccuracy: number | null;
  altitudeDatum: string | null;
  hydrologicUnit: string | null;
  riverKm: number | null;
}

export interface ConductanceDischargePair {
  siteId: string;
  observedAt: string;
  conductanceMicroSiemens: number;
  dischargeM3s: number;
}

export interface CoopsStation {
  id: string;
  name: string | null;
  lat: number;
  lon: number;
  state: string | null;
}

export interface CoopsSelection {
  station: CoopsStation | null;
  distanceKm: number | null;
  used: boolean;
  reason: SaltReason | null;
  searchRadiusKm: typeof COOPS_SEARCH_RADIUS_KM;
}

export interface SaltReport {
  requested: { lat: number; lon: number };
  bbox: { west: string; south: string; east: string; north: string };
  fetchedAt: string;
  windowDeg: typeof SALT_WINDOW_DEG;
  excludedFeeds: typeof SALT_EXCLUDED_FEEDS;
  readings: QuantityReading[];
  pairs: ConductanceDischargePair[];
  partial: boolean;
  coops: CoopsSelection & {
    epoch: string | null;
    units: string | null;
    orthometricDatum: string | null;
    datums: { name: string; description: string | null; valueM: number }[];
    datumsReason: SaltReason | null;
    extremes: { name: string; valueM: number | null; date: string | null; time: string | null }[];
    waterLevelM: number | null;
    waterLevelSigmaM: number | null;
    waterLevelObservedAt: string | null;
    waterLevelRaw: string | null;
    waterLevelReason: SaltReason | null;
    waterLevelQualifier: string | null;
  };
  sourceErrors: SaltSourceErrors;
  /** Added by the relay: per-source outcome so the card can show what did arrive. */
  sourceStatus?: Record<keyof SaltSourceErrors, SaltSourceStatus>;
  /** Added by the relay: true when any source timed out or failed (cached briefly). */
  incomplete?: boolean;
}

/** `skipped` means the source was not needed (e.g. no paired site, station beyond 50 km). */
export type SaltSourceStatus = "ok" | "timeout" | "error" | "skipped";

export interface SaltSourceErrors {
  latestContinuous: string | null;
  fieldMeasurements: string | null;
  ivWells: string | null;
  ivSeries: string | null;
  monitoringLocations: string | null;
  coopsStations: string | null;
  coopsDatums: string | null;
  coopsWaterLevel: string | null;
}

export function emptySaltErrors(): SaltSourceErrors {
  return {
    latestContinuous: null,
    fieldMeasurements: null,
    ivWells: null,
    ivSeries: null,
    monitoringLocations: null,
    coopsStations: null,
    coopsDatums: null,
    coopsWaterLevel: null,
  };
}

export interface SaltSourceDocs {
  latestContinuous: unknown | null;
  fieldMeasurements: unknown | null;
  ivWells: unknown | null;
  ivSeries: unknown | null;
  monitoringLocations: unknown | null;
  coopsStations: unknown | null;
  coopsDatums: unknown | null;
  coopsWaterLevel: unknown | null;
}

function ogcFeatures(doc: unknown): Record<string, unknown>[] {
  const root = record(doc);
  const features = root?.["features"];
  if (!Array.isArray(features)) return [];
  return features.flatMap((feature) => {
    const row = record(feature);
    return row ? [row] : [];
  });
}

export function ogcHasNext(doc: unknown): boolean {
  const links = record(doc)?.["links"];
  if (!Array.isArray(links)) return false;
  return links.some((link) => record(link)?.["rel"] === "next");
}

function pushReading(target: QuantityReading[], reading: QuantityReading) {
  target.push(reading);
}

function readingFromOgc(
  feature: Record<string, unknown>,
  source: QuantityReading["source"],
  allowed: readonly string[],
): QuantityReading | null {
  const props = record(feature["properties"]);
  if (!props) return null;
  const parameter = text(props["parameter_code"]);
  const siteId = usgsSiteId(props["monitoring_location_id"]);
  if (!parameter || !allowed.includes(parameter) || !siteId) return null;
  const parsed = parseObservedNumber(props["value"]);
  const position = coordinatesOf(feature["geometry"]);
  const description = text(props["observing_procedure"]) ?? text(props["parameter_name"]);
  return {
    siteId,
    siteName: text(props["monitoring_location_name"]),
    lat: position.lat,
    lon: position.lon,
    parameter: parameter as QuantityReading["parameter"],
    value: parsed.value,
    raw: parsed.raw,
    unit: text(props["unit_of_measure"]),
    reason: parsed.reason,
    observedAt: parseTimestamp(props["time"]),
    approval: text(props["approval_status"]),
    qualifiers: qualifiersOf(props["qualifier"]),
    source,
    variableDescription: description,
    levelKind: parameter === "72019" ? classifyWellLevel(description) : null,
    verticalDatum: text(props["vertical_datum"]),
    altitude: null,
    altitudeUnit: null,
    altitudeAccuracy: null,
    altitudeDatum: null,
    hydrologicUnit: text(props["hydrologic_unit_code"]),
    riverKm: riverKmFrom(props),
  };
}

function riverKmFrom(props: Record<string, unknown>): number | null {
  const km = finite(props["river_km"]);
  if (km != null) return km;
  const miles = finite(props["river_mile"]) ?? finite(props["stream_mile"]);
  return miles == null ? null : miles * STATUTE_MILE_TO_KM;
}

function ivDocuments(doc: unknown): Record<string, unknown>[] {
  const series = record(record(doc)?.["value"])?.["timeSeries"];
  if (!Array.isArray(series)) return [];
  return series.flatMap((item) => {
    const row = record(item);
    return row ? [row] : [];
  });
}

function readingsFromIv(doc: unknown, allowed: readonly string[]): QuantityReading[] {
  const readings: QuantityReading[] = [];
  for (const series of ivDocuments(doc)) {
    const sourceInfo = record(series["sourceInfo"]);
    const variable = record(series["variable"]);
    const siteCode = Array.isArray(sourceInfo?.["siteCode"])
      ? record(sourceInfo["siteCode"][0])
      : null;
    const variableCode = Array.isArray(variable?.["variableCode"])
      ? record(variable["variableCode"][0])
      : null;
    const siteId = usgsSiteId(text(siteCode?.["value"]));
    const parameter = text(variableCode?.["value"]);
    if (!siteId || !parameter || !allowed.includes(parameter)) continue;
    const geog = record(record(sourceInfo?.["geoLocation"])?.["geogLocation"]);
    const unit = text(record(variable?.["unit"])?.["unitCode"]);
    const description = text(variable?.["variableDescription"]) ?? text(variable?.["variableName"]);
    const noData = finite(variable?.["noDataValue"]);
    const properties = Array.isArray(sourceInfo?.["siteProperty"])
      ? sourceInfo["siteProperty"]
      : [];
    let hydrologicUnit: string | null = null;
    for (const property of properties) {
      const row = record(property);
      if (row?.["name"] === "hucCd") hydrologicUnit = text(row["value"]);
    }
    const blocks = Array.isArray(series["values"]) ? series["values"] : [];
    for (const block of blocks) {
      const values = Array.isArray(record(block)?.["value"])
        ? (record(block)?.["value"] as unknown[])
        : [];
      for (const sample of values) {
        const row = record(sample);
        if (!row) continue;
        const parsed = parseObservedNumber(row["value"], noData);
        pushReading(readings, {
          siteId,
          siteName: text(sourceInfo?.["siteName"]),
          lat: finite(geog?.["latitude"]),
          lon: finite(geog?.["longitude"]),
          parameter: parameter as QuantityReading["parameter"],
          value: parsed.value,
          raw: parsed.raw,
          unit,
          reason: parsed.reason,
          observedAt: parseTimestamp(row["dateTime"]),
          approval: null,
          qualifiers: qualifiersOf(row["qualifiers"]),
          source: "usgs-iv",
          variableDescription: description,
          levelKind: parameter === "72019" ? classifyWellLevel(description) : null,
          verticalDatum: null,
          altitude: null,
          altitudeUnit: null,
          altitudeAccuracy: null,
          altitudeDatum: null,
          hydrologicUnit,
          riverKm: null,
        });
      }
    }
  }
  return readings;
}

interface LocationFacts {
  name: string | null;
  lat: number | null;
  lon: number | null;
  altitude: number | null;
  altitudeUnit: string | null;
  altitudeAccuracy: number | null;
  altitudeDatum: string | null;
  hydrologicUnit: string | null;
}

function monitoringLocations(doc: unknown): Map<string, LocationFacts> {
  const map = new Map<string, LocationFacts>();
  for (const feature of ogcFeatures(doc)) {
    const props = record(feature["properties"]);
    if (!props) continue;
    const siteId = usgsSiteId(props["id"]) ?? usgsSiteId(props["monitoring_location_id"]);
    if (!siteId) continue;
    const position = coordinatesOf(feature["geometry"]);
    map.set(siteId, {
      name: text(props["monitoring_location_name"]),
      lat: position.lat,
      lon: position.lon,
      altitude: finite(props["altitude"]),
      altitudeUnit: text(props["altitude_units"]) ?? text(props["altitude_unit"]),
      altitudeAccuracy: finite(props["altitude_accuracy"]),
      altitudeDatum: text(props["vertical_datum"]),
      hydrologicUnit: text(props["hydrologic_unit_code"]),
    });
  }
  return map;
}

function applyLocations(readings: QuantityReading[], locations: Map<string, LocationFacts>) {
  for (const reading of readings) {
    const location = locations.get(reading.siteId);
    if (!location) continue;
    reading.siteName = reading.siteName ?? location.name;
    reading.lat = reading.lat ?? location.lat;
    reading.lon = reading.lon ?? location.lon;
    reading.altitude = location.altitude;
    reading.altitudeUnit = location.altitudeUnit;
    reading.altitudeAccuracy = location.altitudeAccuracy;
    reading.altitudeDatum = location.altitudeDatum ?? reading.verticalDatum;
    reading.hydrologicUnit = reading.hydrologicUnit ?? location.hydrologicUnit;
  }
}

export function projectCoopsStations(doc: unknown): CoopsStation[] {
  const stations = record(doc)?.["stations"];
  if (!Array.isArray(stations)) return [];
  const projected: CoopsStation[] = [];
  for (const station of stations) {
    const row = record(station);
    const id = text(row?.["id"]);
    const lat = finite(row?.["lat"]);
    const lon = finite(row?.["lng"]) ?? finite(row?.["lon"]);
    if (!row || !id || !/^\d{7}$/.test(id) || lat == null || lon == null) continue;
    projected.push({ id, name: text(row["name"]), lat, lon, state: text(row["state"]) });
  }
  return projected;
}

export function selectCoopsStation(
  stations: readonly CoopsStation[],
  lat: number,
  lon: number,
): CoopsSelection {
  let best: { station: CoopsStation; distanceKm: number } | null = null;
  for (const station of stations) {
    const distanceKm = haversineKm(lat, lon, station.lat, station.lon);
    if (!best || distanceKm < best.distanceKm) best = { station, distanceKm };
  }
  if (!best)
    return {
      station: null,
      distanceKm: null,
      used: false,
      reason: "no_data",
      searchRadiusKm: COOPS_SEARCH_RADIUS_KM,
    };
  if (best.distanceKm > COOPS_SEARCH_RADIUS_KM) {
    return {
      station: best.station,
      distanceKm: best.distanceKm,
      used: false,
      reason: "beyond_search_radius",
      searchRadiusKm: COOPS_SEARCH_RADIUS_KM,
    };
  }
  return {
    station: best.station,
    distanceKm: best.distanceKm,
    used: true,
    reason: null,
    searchRadiusKm: COOPS_SEARCH_RADIUS_KM,
  };
}

function isCelsius(unit: string | null): boolean {
  if (!unit) return false;
  const normalized = unit.toLowerCase().replaceAll("°", "deg").replaceAll(" ", "");
  return normalized === "degc" || normalized === "celsius" || normalized.endsWith("degc");
}

function datumsFrom(
  doc: unknown,
  stationId: string | null,
): {
  epoch: string | null;
  units: string | null;
  orthometricDatum: string | null;
  datums: SaltReport["coops"]["datums"];
  extremes: SaltReport["coops"]["extremes"];
  datumsReason: SaltReason | null;
} {
  const root = record(doc);
  const self = text(root?.["self"]);
  const selfId = self?.match(/stations\/(\d{7})\/datums\.json/)?.[1] ?? null;
  if (!root || (stationId && selfId && selfId !== stationId)) {
    return {
      epoch: null,
      units: null,
      orthometricDatum: null,
      datums: [],
      extremes: [],
      datumsReason: "missing_marine_datum",
    };
  }
  const units = text(root["units"]);
  const rows = Array.isArray(root["datums"]) ? root["datums"] : [];
  const datums: SaltReport["coops"]["datums"] = [];
  if (units != null && units.toLowerCase() !== "meters" && units.toLowerCase() !== "metric") {
    return {
      epoch: text(root["epoch"]),
      units,
      orthometricDatum: text(root["OrthometricDatum"]),
      datums: [],
      extremes: [],
      datumsReason: "unit_unrecognized",
    };
  }
  for (const item of rows) {
    const row = record(item);
    const name = text(row?.["name"]);
    const value = finite(row?.["value"]);
    if (!name || value == null) continue;
    datums.push({ name, description: text(row?.["description"]), valueM: value });
  }
  const extremes = ["LAT", "HAT", "min", "max"]
    .map((name) => ({
      name,
      valueM: finite(root[name]),
      date: text(root[`${name}date`]),
      time: text(root[`${name}time`]),
    }))
    .filter((row) => row.valueM != null || row.date != null);
  return {
    epoch: text(root["epoch"]),
    units,
    orthometricDatum: text(root["OrthometricDatum"]),
    datums,
    extremes,
    datumsReason: datums.length ? null : "no_data",
  };
}

function waterLevelFrom(
  doc: unknown,
  stationId: string | null,
): Pick<
  SaltReport["coops"],
  | "waterLevelM"
  | "waterLevelSigmaM"
  | "waterLevelObservedAt"
  | "waterLevelRaw"
  | "waterLevelReason"
  | "waterLevelQualifier"
> {
  const root = record(doc);
  const empty = {
    waterLevelM: null,
    waterLevelSigmaM: null,
    waterLevelObservedAt: null,
    waterLevelRaw: null,
    waterLevelReason: "no_data" as SaltReason,
    waterLevelQualifier: null,
  };
  if (!root) return empty;
  if (record(root["error"])) return { ...empty, waterLevelReason: "no_data" };
  const metadata = record(root["metadata"]);
  const id = text(metadata?.["id"]);
  if (stationId && id && id !== stationId)
    return { ...empty, waterLevelReason: "missing_marine_datum" };
  const data = Array.isArray(root["data"]) ? root["data"] : [];
  const latest = record(data[data.length - 1]);
  if (!latest) return empty;
  const parsed = parseObservedNumber(latest["v"]);
  const sigma = parseObservedNumber(latest["s"]);
  const stamp = text(latest["t"]);
  const observedAt =
    stamp && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(stamp)
      ? `${stamp.replace(" ", "T")}:00.000Z`
      : parseTimestamp(stamp);
  return {
    waterLevelM: parsed.value,
    waterLevelSigmaM: sigma.value,
    waterLevelObservedAt: observedAt,
    waterLevelRaw: parsed.raw,
    waterLevelReason: parsed.reason,
    waterLevelQualifier: text(latest["q"]),
  };
}

function pairsFrom(readings: readonly QuantityReading[]): ConductanceDischargePair[] {
  const index = new Map<string, { conductance?: QuantityReading; discharge?: QuantityReading }>();
  for (const reading of readings) {
    if (reading.source !== "usgs-iv" || !reading.observedAt || reading.value == null) continue;
    const key = `${reading.siteId}|${reading.observedAt}`;
    const slot = index.get(key) ?? {};
    if (reading.parameter === "00095") slot.conductance = reading;
    if (reading.parameter === "00060") slot.discharge = reading;
    index.set(key, slot);
  }
  const pairs: ConductanceDischargePair[] = [];
  for (const [key, slot] of index) {
    if (
      !slot.conductance ||
      !slot.discharge ||
      slot.conductance.unit == null ||
      slot.discharge.unit == null
    )
      continue;
    const conductance = specificConductanceMicrosiemens(
      slot.conductance.value!,
      slot.conductance.unit,
    );
    const discharge = dischargeToM3s(slot.discharge.value!, slot.discharge.unit);
    if (
      conductance.microsiemens == null ||
      conductance.microsiemens <= 0 ||
      discharge.value == null ||
      discharge.value <= 0
    )
      continue;
    const observedAt = key.split("|")[1];
    if (!observedAt) continue;
    pairs.push({
      siteId: slot.conductance.siteId,
      observedAt,
      conductanceMicroSiemens: conductance.microsiemens,
      dischargeM3s: discharge.value,
    });
  }
  return pairs;
}

export function pairedIvSiteNumbers(doc: unknown): string[] {
  const counts = new Map<string, Set<string>>();
  for (const feature of ogcFeatures(doc)) {
    const props = record(feature["properties"]);
    const siteId = usgsSiteId(props?.["monitoring_location_id"]);
    const parameter = text(props?.["parameter_code"]);
    const parsed = parseObservedNumber(props?.["value"]);
    if (
      !siteId ||
      (parameter !== "00060" && parameter !== "00095") ||
      parsed.value == null ||
      parsed.value <= 0
    )
      continue;
    const set = counts.get(siteId) ?? new Set<string>();
    set.add(parameter);
    counts.set(siteId, set);
  }
  const numbers: string[] = [];
  for (const [siteId, parameters] of counts) {
    if (!parameters.has("00060") || !parameters.has("00095")) continue;
    numbers.push(siteId.slice("USGS-".length));
    if (numbers.length === 2) break;
  }
  return numbers;
}

export function projectSaltReport(
  docs: SaltSourceDocs,
  place: { requestedLat: number; requestedLon: number; lat: number; lon: number },
  fetchedAt: string,
  errors: SaltSourceErrors,
): SaltReport {
  const window = {
    west: (place.lon - SALT_WINDOW_DEG).toFixed(4),
    south: (place.lat - SALT_WINDOW_DEG).toFixed(4),
    east: (place.lon + SALT_WINDOW_DEG).toFixed(4),
    north: (place.lat + SALT_WINDOW_DEG).toFixed(4),
  };
  const readings: QuantityReading[] = [];
  for (const feature of ogcFeatures(docs.latestContinuous)) {
    const reading = readingFromOgc(feature, "usgs-ogc-latest-continuous", [
      "00010",
      "00060",
      "00095",
    ]);
    if (reading) readings.push(reading);
  }
  for (const feature of ogcFeatures(docs.fieldMeasurements)) {
    const reading = readingFromOgc(feature, "usgs-ogc-field-measurements", ["72019"]);
    if (reading) readings.push(reading);
  }
  readings.push(...readingsFromIv(docs.ivWells, ["72019"]));
  readings.push(...readingsFromIv(docs.ivSeries, ["00010", "00060", "00095"]));
  applyLocations(readings, monitoringLocations(docs.monitoringLocations));
  const stations = projectCoopsStations(docs.coopsStations);
  const selection = selectCoopsStation(stations, place.lat, place.lon);
  const stationId = selection.used ? (selection.station?.id ?? null) : null;
  const datums = stationId
    ? datumsFrom(docs.coopsDatums, stationId)
    : {
        epoch: null,
        units: null,
        orthometricDatum: null,
        datums: [],
        extremes: [],
        datumsReason: selection.reason,
      };
  const water = stationId
    ? waterLevelFrom(docs.coopsWaterLevel, stationId)
    : {
        waterLevelM: null,
        waterLevelSigmaM: null,
        waterLevelObservedAt: null,
        waterLevelRaw: null,
        waterLevelReason: selection.reason,
        waterLevelQualifier: null,
      };
  return {
    requested: { lat: place.requestedLat, lon: place.requestedLon },
    bbox: window,
    fetchedAt,
    windowDeg: SALT_WINDOW_DEG,
    excludedFeeds: SALT_EXCLUDED_FEEDS,
    readings,
    pairs: pairsFrom(readings),
    partial:
      ogcHasNext(docs.latestContinuous) ||
      ogcHasNext(docs.fieldMeasurements) ||
      ogcHasNext(docs.monitoringLocations),
    coops: { ...selection, ...datums, ...water },
    sourceErrors: errors,
  };
}

export interface DerivedSalinity {
  siteId: string;
  observedAt: string | null;
  practicalSalinity: number | null;
  reason: SaltReason | null;
  withinPss78Range: boolean | null;
  evaluationTemperatureC: 25;
  evaluationPressureDbar: 0;
  inSituTemperatureC: number | null;
  inSituObservedAt: string | null;
  simultaneous: boolean;
  kind: "derived" | "unavailable";
}

export interface DerivedWell {
  siteId: string;
  observedAt: string | null;
  headM: number | null;
  headReason: SaltReason | null;
  interfaceDepthM: number | null;
  interfaceReason: SaltReason | null;
  ratio: number | null;
}

export interface SaltComputeResult {
  salinities: DerivedSalinity[];
  fit: LogLogFit;
  wells: DerivedWell[];
  saltFront: SaltFrontResult;
  hansenRattray: typeof HANSEN_RATTRAY_CITATION;
}

function latestReading(
  readings: readonly QuantityReading[],
  siteId: string,
  parameter: QuantityReading["parameter"],
  observedAt: string | null,
): QuantityReading | null {
  const rows = readings.filter(
    (reading) =>
      reading.siteId === siteId && reading.parameter === parameter && reading.value != null,
  );
  const exact = observedAt ? rows.find((reading) => reading.observedAt === observedAt) : undefined;
  if (exact) return exact;
  return rows.reduce<QuantityReading | null>((best, reading) => {
    const time = reading.observedAt ? Date.parse(reading.observedAt) : NaN;
    const bestTime = best?.observedAt ? Date.parse(best.observedAt) : NaN;
    if (!Number.isFinite(time)) return best;
    if (!best || !Number.isFinite(bestTime) || time > bestTime) return reading;
    return best;
  }, null);
}

export function runSaltIntrusionCompute(
  report: SaltReport,
  thresholdPsu: number | null,
): SaltComputeResult {
  const conductance = report.readings.filter((reading) => reading.parameter === "00095");
  const latestSites = new Map<string, QuantityReading>();
  for (const reading of conductance) {
    const current = latestSites.get(reading.siteId);
    const time = reading.observedAt ? Date.parse(reading.observedAt) : NaN;
    const currentTime = current?.observedAt ? Date.parse(current.observedAt) : NaN;
    if (
      !current ||
      (Number.isFinite(time) && (!Number.isFinite(currentTime) || time > currentTime))
    )
      latestSites.set(reading.siteId, reading);
  }
  const salinities: DerivedSalinity[] = [];
  for (const reading of latestSites.values()) {
    const temperature = latestReading(report.readings, reading.siteId, "00010", reading.observedAt);
    if (reading.value == null || reading.reason || reading.unit == null) {
      salinities.push({
        siteId: reading.siteId,
        observedAt: reading.observedAt,
        practicalSalinity: null,
        reason: reading.reason ?? "empty",
        withinPss78Range: null,
        evaluationTemperatureC: 25,
        evaluationPressureDbar: 0,
        inSituTemperatureC: temperature && isCelsius(temperature.unit) ? temperature.value : null,
        inSituObservedAt: temperature?.observedAt ?? null,
        simultaneous:
          temperature?.observedAt != null && temperature.observedAt === reading.observedAt,
        kind: "unavailable",
      });
      continue;
    }
    const microsiemens = specificConductanceMicrosiemens(reading.value, reading.unit);
    const salinity =
      microsiemens.microsiemens == null
        ? null
        : salinityFromSpecificConductance(microsiemens.microsiemens);
    salinities.push({
      siteId: reading.siteId,
      observedAt: reading.observedAt,
      practicalSalinity: salinity?.practicalSalinity ?? null,
      reason: microsiemens.reason ?? salinity?.reason ?? null,
      withinPss78Range: salinity?.withinPss78Range ?? null,
      evaluationTemperatureC: 25,
      evaluationPressureDbar: 0,
      inSituTemperatureC: temperature && isCelsius(temperature.unit) ? temperature.value : null,
      inSituObservedAt: temperature?.observedAt ?? null,
      simultaneous:
        temperature?.observedAt != null && temperature.observedAt === reading.observedAt,
      kind: salinity?.practicalSalinity == null ? "unavailable" : "derived",
    });
  }
  const datumRows = report.coops.used
    ? report.coops.datums.map((row) => ({ name: row.name, valueM: row.valueM }))
    : [];
  const wells: DerivedWell[] = report.readings
    .filter((reading) => reading.parameter === "72019")
    .map((reading) => {
      const head = freshwaterHeadAboveMarineDatum(
        {
          levelKind: reading.levelKind ?? "unspecified",
          value: reading.value,
          unit: reading.unit,
          altitude: reading.altitude,
          altitudeUnit: reading.altitudeUnit,
          altitudeDatum: reading.altitudeDatum ?? reading.verticalDatum,
        },
        report.coops.used ? datumRows : null,
      );
      const face =
        head.headM == null
          ? { depthM: null, ratio: null, reason: head.reason }
          : ghybenHerzbergInterfaceDepthM(head.headM);
      return {
        siteId: reading.siteId,
        observedAt: reading.observedAt,
        headM: head.headM,
        headReason: head.reason,
        interfaceDepthM: face.depthM,
        interfaceReason: face.reason,
        ratio: face.ratio,
      };
    });
  const gauges: SaltFrontGauge[] = salinities.map((salinity) => {
    const reading = latestSites.get(salinity.siteId);
    return {
      estuaryId: reading?.hydrologicUnit ?? null,
      riverKm: reading?.riverKm ?? null,
      salinity: salinity.practicalSalinity,
    };
  });
  return {
    salinities,
    fit: logLogConductanceDischargeFit(report.pairs),
    wells,
    saltFront: assessSaltFront(gauges, thresholdPsu),
    hansenRattray: hansenRattrayFramework(),
  };
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
function csvLine(cells: readonly string[]): string {
  return cells.map(csvCell).join(",");
}

export function conductanceCsv(report: SaltReport): string {
  const lines = ["site_id,time_utc,parameter_code,value,unit,null_reason,source"];
  for (const reading of report.readings) {
    if (reading.parameter !== "00095") continue;
    lines.push(
      csvLine([
        reading.siteId,
        reading.observedAt ?? "",
        reading.parameter,
        reading.reason ? "" : (reading.raw ?? ""),
        reading.unit ?? "",
        reading.reason ?? "",
        reading.source,
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function dischargeCsv(report: SaltReport): string {
  const lines = [
    "site_id,time_utc,parameter_code,value_m3_s,raw_value,raw_unit,null_reason,source",
  ];
  for (const reading of report.readings) {
    if (reading.parameter !== "00060") continue;
    const converted =
      reading.value != null && reading.unit
        ? dischargeToM3s(reading.value, reading.unit)
        : { value: null, reason: reading.reason ?? ("empty" as SaltReason) };
    lines.push(
      csvLine([
        reading.siteId,
        reading.observedAt ?? "",
        reading.parameter,
        converted.value == null ? "" : String(converted.value),
        reading.raw ?? "",
        reading.unit ?? "",
        converted.reason ?? reading.reason ?? "",
        reading.source,
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function headCsv(report: SaltReport, derived: readonly DerivedWell[]): string {
  const lines = ["site_id,time_utc,depth_raw,depth_unit,head_m,null_reason,altitude_datum,source"];
  const byKey = new Map(derived.map((well) => [`${well.siteId}|${well.observedAt ?? ""}`, well]));
  for (const reading of report.readings) {
    if (reading.parameter !== "72019") continue;
    const well = byKey.get(`${reading.siteId}|${reading.observedAt ?? ""}`);
    lines.push(
      csvLine([
        reading.siteId,
        reading.observedAt ?? "",
        reading.raw ?? "",
        reading.unit ?? "",
        well?.headM == null ? "" : String(well.headM),
        well?.headReason ?? reading.reason ?? "",
        reading.altitudeDatum ?? reading.verticalDatum ?? "",
        reading.source,
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

export interface HarbourFeature {
  id: string;
  name: string;
  type: "port" | "marina";
  lat: number;
  lon: number;
}

export function harbourRows(
  place: { lat: number; lon: number },
  features: readonly HarbourFeature[],
  radiusKm: number,
): (HarbourFeature & { distanceKm: number })[] {
  return features
    .map((feature) => ({
      ...feature,
      distanceKm: haversineKm(place.lat, place.lon, feature.lat, feature.lon),
    }))
    .filter((feature) => feature.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}
