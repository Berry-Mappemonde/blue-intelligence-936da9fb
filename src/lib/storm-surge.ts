// M2 storm-surge screening. Pure functions: no network, no invented observations.
//
// Holland (1980) cyclostrophic wind (Coriolis omitted, so the maximum is exactly at r = Rmax):
//   V(r) = sqrt( (B / ρ_a) * (Rmax / r)^B * Δp * exp(-(Rmax / r)^B) )
//   At r = Rmax, V = sqrt( B * Δp / (ρ_a * e) ).
// Inverse barometer: η_ib = Δp / (ρ_w * g).
//   ρ_w = 1025 kg m^-3, g = 9.80665 m s^-2.
//   1 hPa = 100 Pa → 100 / (1025 * 9.80665) = 0.009948 m ≈ 0.9948 cm.
// 1-D bathystrophic setup along an ETOPO shelf ray (Northern Hemisphere):
//   alongshore quadratic drag closes the depth-mean current,
//   cross-shore slope is f*v/g plus the shore-normal wind stress.
//   On the aligned ray the cyclonic wind is alongshore, so the direct stress term is zero.
import type { LedgerFact } from "./landfall-ledger";
import {
  EARTH_RADIUS_KM,
  haversineKm,
  sampleEtopoElevation,
  type EtopoGrid,
} from "./tsunami-physics";

export const M2_MODULE_ID = "storm-surge";
export const RHO_AIR_KG_M3 = 1.15;
export const RHO_SEAWATER_KG_M3 = 1025;
export const STANDARD_GRAVITY_M_S2 = 9.80665;
export const AMBIENT_PRESSURE_HPA = 1013.25;
export const HOLLAND_B = 1.5;
export const HOLLAND_B_MIN = 1;
export const HOLLAND_B_MAX = 2.5;
export const OMEGA_RAD_S = 7.292115e-5;
export const KT_TO_MS = 1852 / 3600;
export const NMI_TO_KM = 1.852;
export const BOTTOM_DRAG = 0.0025;
export const DRAG_CAP = 0.0025;
export const MIN_DEPTH_M = 1;
export const TRACK_OFFSET_LIMIT_KM = 300;
export const HURDAT_POSITION_QUANTUM_DEG = 0.1;
export const M2_DISCLAIMER_EN =
  "Order-of-magnitude screening only. This 1-D analytical model is neither SLOSH nor ADCIRC. It produces no flood inundation map and excludes breaking-wave setup. Not a forecast and not for navigation.";
export const M2_DISCLAIMER_FR =
  "Ordre de grandeur seulement. Ce modèle analytique 1D n'est ni SLOSH ni ADCIRC. Il ne produit aucune carte d'inondation et exclut le setup de déferlement. Ce n'est pas une prévision et ce n'est pas pour la navigation.";

/** Half of the 0.1° rounding quantum of the committed HURDAT2 subset, along a meridian. */
export const CLOSEST_APPROACH_UNCERTAINTY_KM =
  0.5 * HURDAT_POSITION_QUANTUM_DEG * (Math.PI / 180) * EARTH_RADIUS_KM;

/**
 * Screening central-pressure deficits (hPa) used only when the operator picks a category.
 * Not a Saffir–Simpson definition: NHC does not define the scale by pressure.
 */
export const CATEGORY_DELTA_P_HPA = {
  TS: 20,
  "1": 30,
  "2": 45,
  "3": 60,
  "4": 80,
  "5": 100,
} as const;

export type SaffirCategory = keyof typeof CATEGORY_DELTA_P_HPA;
export type M2Tag = "measured" | "derived" | "absent";
export type PressureMode = "what-if" | "category" | "measured-pressure" | "closure";

export interface M2Source {
  id: string;
  labelEn: string;
  labelFr: string;
  url?: string;
  doi?: string;
}

export interface M2Fact {
  moduleId: typeof M2_MODULE_ID;
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  tag: M2Tag;
  kind: "measured" | "computed" | "unavailable";
  source: M2Source;
  uncertainty: number | null;
  provenanceEn: string;
  provenanceFr: string;
  assumptionEn: string | null;
  assumptionFr: string | null;
  reasonEn: string | null;
  reasonFr: string | null;
}

export interface TrackPoint {
  date: string;
  time: string;
  status: string;
  lat: number;
  lon: number;
  windKt: number | null;
  rmwNm?: number;
  pressureHpa?: number;
}

export interface HurdatStorm {
  id: string;
  name: string;
  year: number;
  peakWindKt: number | null;
  peakWindFromFile: boolean;
  track: TrackPoint[];
}

export interface HurdatSubset {
  sourceUrl: string;
  storms: HurdatStorm[];
}

export interface ShelfAnchor {
  id: "pr-usvi" | "ny-bight";
  lat: number;
  lon: number;
  offshoreBearingDeg: number;
  nameEn: string;
  nameFr: string;
}

export interface M2WhatIf {
  trackOffsetKm: number;
  deltaPHpa?: number;
  category?: SaffirCategory;
}

export interface TransectPoint {
  lat: number;
  lon: number;
  elevationM: number;
  depthM: number;
  offshoreKm: number;
}

export interface M2RunInput {
  storm: HurdatStorm;
  sourceUrl: string;
  grid: EtopoGrid;
  anchor: ShelfAnchor;
  whatIf: M2WhatIf;
  place?: { lat: number; lon: number };
  observedPeakM?: number;
  observedProvenanceEn?: string;
  observedProvenanceFr?: string;
}

export interface M2Scenario {
  facts: M2Fact[];
  anchor: ShelfAnchor;
  storm: HurdatStorm;
  approach: TrackPoint | null;
  transect: TransectPoint[];
  profile: { rKm: number; windMs: number }[];
  matlab: string;
  trackCsv: string;
  transectCsv: string;
}

export const SHELF_ANCHORS: Record<ShelfAnchor["id"], ShelfAnchor> = {
  "pr-usvi": {
    id: "pr-usvi",
    lat: 18.465,
    lon: -66.106,
    offshoreBearingDeg: 0,
    nameEn: "San Juan north shelf",
    nameFr: "Plateau nord de San Juan",
  },
  "ny-bight": {
    id: "ny-bight",
    lat: 40.47,
    lon: -74,
    offshoreBearingDeg: 135,
    nameEn: "Sandy Hook shelf",
    nameFr: "Plateau de Sandy Hook",
  },
};

export const ETOPO_REGION_BOUNDS = {
  "pr-usvi": {
    south: 10.008333333333326,
    north: 23.008333333333326,
    west: -71.99166666666667,
    east: -57.991666666666674,
  },
  "ny-bight": {
    south: 38.008333333333326,
    north: 42.508333333333326,
    west: -75.49166666666667,
    east: -70.99166666666667,
  },
} as const;

const HURDAT_SOURCE_ID = "hurdat2-nhc";
const ETOPO_SOURCE: M2Source = {
  id: "etopo-2022",
  labelEn: "NOAA ETOPO 2022",
  labelFr: "NOAA ETOPO 2022",
  doi: "10.25921/fd45-gt74",
};
const HOLLAND_SOURCE: M2Source = {
  id: "holland-1980",
  labelEn: "Holland (1980) cyclostrophic profile",
  labelFr: "Profil cyclostrophique de Holland (1980)",
};
const MODEL_SOURCE: M2Source = {
  id: "m2-bathystrophic",
  labelEn: "1-D bathystrophic screening model",
  labelFr: "Modèle de criblage bathystrophique 1D",
};
const COOPS_SOURCE: M2Source = {
  id: "co-ops",
  labelEn: "NOAA CO-OPS peak water level",
  labelFr: "Niveau d’eau maximal NOAA CO-OPS",
};

const RMAX_ASSUMPTION_EN =
  "Assumption: the committed HURDAT2 subset has no RMW column. Screening Rmax is 25 km at and above 96 kt, 40 km from 64 to 95 kt, and 60 km below 64 kt. This is not a measured radius and is a poor description of large hybrid storms.";
const RMAX_ASSUMPTION_FR =
  "Hypothèse : le sous-ensemble HURDAT2 inclus n’a pas de colonne RMW. Le Rmax de criblage est 25 km à partir de 96 kt, 40 km de 64 à 95 kt, et 60 km en dessous de 64 kt. Ce n’est pas un rayon mesuré, et il décrit mal les tempêtes hybrides étendues.";
const B_ASSUMPTION_EN =
  "Assumption: Holland B = 1.5, inside the 1–2.5 range discussed by Holland (1980), not fitted to this storm.";
const B_ASSUMPTION_FR =
  "Hypothèse : B de Holland = 1,5, dans la plage 1–2,5 discutée par Holland (1980), non ajusté à cette tempête.";
const SUBSET_COLUMNS_EN =
  "The committed HURDAT2 subset stores date, time, status, latitude, longitude and wind in knots only. Minimum pressure and RMW were not retained.";
const SUBSET_COLUMNS_FR =
  "Le sous-ensemble HURDAT2 inclus ne conserve que la date, l’heure, le statut, la latitude, la longitude et le vent en nœuds. La pression minimale et le RMW n’ont pas été retenus.";
const SCREENING_LIMIT_EN =
  "1-D analytical screening, neither SLOSH nor ADCIRC, no flood inundation map, breaking-wave setup excluded.";
const SCREENING_LIMIT_FR =
  "Criblage analytique 1D, ni SLOSH ni ADCIRC, pas de carte d’inondation, setup de déferlement exclu.";

function finiteIn(value: unknown, min: number, max: number): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value === -999 ||
    value < min ||
    value > max
  )
    return null;
  return value;
}

function hurdatSource(url: string): M2Source {
  const source: M2Source = {
    id: HURDAT_SOURCE_ID,
    labelEn: "NOAA NHC HURDAT2 Atlantic subset",
    labelFr: "Sous-ensemble HURDAT2 Atlantique NOAA NHC",
  };
  if (url.startsWith("https://")) source.url = url;
  return source;
}

function makeFact(draft: {
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  tag: M2Tag;
  source: M2Source;
  uncertainty?: number | null;
  provenanceEn: string;
  provenanceFr: string;
  assumptionEn?: string | null;
  assumptionFr?: string | null;
  reasonEn?: string | null;
  reasonFr?: string | null;
}): M2Fact {
  return {
    moduleId: M2_MODULE_ID,
    factId: draft.factId,
    labelEn: draft.labelEn,
    labelFr: draft.labelFr,
    value: draft.tag === "absent" ? null : draft.value,
    unit: draft.unit,
    tag: draft.tag,
    kind:
      draft.tag === "measured" ? "measured" : draft.tag === "derived" ? "computed" : "unavailable",
    source: draft.source,
    uncertainty: draft.uncertainty ?? null,
    provenanceEn: draft.provenanceEn,
    provenanceFr: draft.provenanceFr,
    assumptionEn: draft.assumptionEn ?? null,
    assumptionFr: draft.assumptionFr ?? null,
    reasonEn: draft.reasonEn ?? null,
    reasonFr: draft.reasonFr ?? null,
  };
}

export function m2FactToLedger(fact: M2Fact): LedgerFact {
  const join = (parts: Array<string | null>) =>
    parts.filter((part): part is string => Boolean(part)).join(" ");
  const source: LedgerFact["source"] = {
    id: fact.source.id,
    labelEn: fact.source.labelEn,
    labelFr: fact.source.labelFr,
    ...(fact.source.url ? { url: fact.source.url } : {}),
    ...(fact.source.doi ? { doi: fact.source.doi } : {}),
  };
  return {
    moduleId: fact.moduleId,
    factId: fact.factId,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    value: fact.value,
    unit: fact.unit,
    kind: fact.kind,
    source,
    uncertainty: fact.uncertainty,
    caveatEn: join([fact.provenanceEn, fact.assumptionEn, fact.reasonEn]) || null,
    caveatFr: join([fact.provenanceFr, fact.assumptionFr, fact.reasonFr]) || null,
  };
}

/** Wu (1982) linear drag, capped so the breeze-to-gale fit is not extrapolated without limit. */
export function wuDrag(speedMs: number): number {
  const speed = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
  return Math.min(DRAG_CAP, (0.8 + 0.065 * speed) * 1e-3);
}

export function inverseBarometerMetres(deltaPascals: number): number {
  if (!Number.isFinite(deltaPascals) || deltaPascals < 0) return Number.NaN;
  return deltaPascals / (RHO_SEAWATER_KG_M3 * STANDARD_GRAVITY_M_S2);
}

function positivePow(base: number, exponent: number): number {
  if (!(base > 0) || !Number.isFinite(exponent)) return Number.NaN;
  const value = Math.exp(exponent * Math.log(base));
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

/** Holland (1980) cyclostrophic wind. The maximum is at r = Rmax. */
export function hollandCyclostrophicWindMs(
  rM: number,
  rmaxM: number,
  b: number,
  deltaPPa: number,
  rhoAir: number = RHO_AIR_KG_M3,
): number {
  if (!(rM > 0) || !(rmaxM > 0) || !(b > 0) || !(deltaPPa >= 0) || !(rhoAir > 0)) return Number.NaN;
  if (deltaPPa === 0) return 0;
  const x = positivePow(rmaxM / rM, b);
  if (!Number.isFinite(x)) return 0;
  const v2 = (b / rhoAir) * x * deltaPPa * Math.exp(-x);
  if (!Number.isFinite(v2) || v2 <= 0) return 0;
  return Math.sqrt(v2);
}

/** Local surface-pressure deficit pn − p(r) from the Holland (1980) radial pressure profile. */
export function hollandPressureDeficitPa(
  rM: number,
  rmaxM: number,
  b: number,
  deltaPCentralPa: number,
): number {
  if (!(rM > 0) || !(rmaxM > 0) || !(b > 0) || !(deltaPCentralPa >= 0)) return Number.NaN;
  const x = positivePow(rmaxM / rM, b);
  if (!Number.isFinite(x)) return deltaPCentralPa;
  return deltaPCentralPa * (1 - Math.exp(-x));
}

export function saffirSimpson(windKt: number): "TD" | SaffirCategory {
  if (windKt >= 137) return "5";
  if (windKt >= 113) return "4";
  if (windKt >= 96) return "3";
  if (windKt >= 83) return "2";
  if (windKt >= 64) return "1";
  if (windKt >= 34) return "TS";
  return "TD";
}

export function assumedRmaxKm(windKt: number): number {
  if (windKt >= 96) return 25;
  if (windKt >= 64) return 40;
  return 60;
}

export function clampOffsetKm(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(TRACK_OFFSET_LIMIT_KM, Math.max(-TRACK_OFFSET_LIMIT_KM, value));
}

export function destinationKm(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceKm: number,
): { lat: number; lon: number } {
  const delta = distanceKm / EARTH_RADIUS_KM;
  const theta = (bearingDeg * Math.PI) / 180;
  const phi1 = (lat * Math.PI) / 180;
  const lambda1 = (lon * Math.PI) / 180;
  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta),
  );
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
    );
  return { lat: (phi2 * 180) / Math.PI, lon: (((lambda2 * 180) / Math.PI + 540) % 360) - 180 };
}

export function regionForPlace(lat: number, lon: number): ShelfAnchor["id"] | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  for (const id of ["ny-bight", "pr-usvi"] as const) {
    const box = ETOPO_REGION_BOUNDS[id];
    if (lat >= box.south && lat <= box.north && lon >= box.west && lon <= box.east) return id;
  }
  return null;
}

function parseTrackPoint(row: unknown): TrackPoint | null {
  if (Array.isArray(row)) {
    if (row.length < 6) return null;
    const lat = finiteIn(row[3], -90, 90);
    const lon = finiteIn(row[4], -180, 180);
    if (lat == null || lon == null) return null;
    const wind = finiteIn(row[5], 0, 250);
    return {
      date: String(row[0] ?? ""),
      time: String(row[1] ?? ""),
      status: String(row[2] ?? ""),
      lat,
      lon,
      windKt: wind,
    };
  }
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const lat = finiteIn(record["lat"], -90, 90);
  const lon = finiteIn(record["lon"], -180, 180);
  if (lat == null || lon == null) return null;
  const point: TrackPoint = {
    date: String(record["date"] ?? ""),
    time: String(record["time"] ?? ""),
    status: String(record["status"] ?? ""),
    lat,
    lon,
    windKt: finiteIn(record["windKt"], 0, 250),
  };
  const rmwNm = finiteIn(record["rmwNm"], 0.1, 500);
  const pressureHpa = finiteIn(record["pressureHpa"], 800, 1050);
  if (rmwNm != null) point.rmwNm = rmwNm;
  if (pressureHpa != null) point.pressureHpa = pressureHpa;
  return point;
}

function parseStorm(item: unknown): HurdatStorm | null {
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  if (
    typeof record["id"] !== "string" ||
    typeof record["name"] !== "string" ||
    !Array.isArray(record["track"])
  )
    return null;
  const year = finiteIn(record["year"], 1851, 2100);
  if (year == null) return null;
  const track = record["track"]
    .map(parseTrackPoint)
    .filter((point): point is TrackPoint => point != null);
  if (!track.length) return null;
  const fromFile = finiteIn(record["peakWindKt"], 0, 250);
  const trackMax = track.reduce((max, point) => Math.max(max, point.windKt ?? -1), -1);
  return {
    id: record["id"],
    name: record["name"].trim(),
    year,
    peakWindKt: fromFile ?? (trackMax >= 0 ? trackMax : null),
    peakWindFromFile: fromFile != null,
    track,
  };
}

export function parseHurdatSubset(value: unknown): HurdatSubset {
  if (!value || typeof value !== "object") throw new Error("Invalid HURDAT2 subset");
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root["storms"])) throw new Error("Invalid HURDAT2 subset");
  const source = root["source"];
  const sourceUrl =
    source &&
    typeof source === "object" &&
    typeof (source as Record<string, unknown>)["url"] === "string"
      ? String((source as Record<string, unknown>)["url"])
      : "https://www.nhc.noaa.gov/data/hurdat/";
  return {
    sourceUrl,
    storms: root["storms"].map(parseStorm).filter((storm): storm is HurdatStorm => storm != null),
  };
}

export function findStorm(subset: HurdatSubset, name: string, year: number): HurdatStorm | null {
  const key = name.trim().toUpperCase();
  return (
    subset.storms.find((storm) => storm.name.trim().toUpperCase() === key && storm.year === year) ??
    null
  );
}

export interface ApproachFix {
  point: TrackPoint | null;
  distanceKm: number;
}

export function closestApproach(
  storm: HurdatStorm,
  anchor: Pick<ShelfAnchor, "lat" | "lon">,
): ApproachFix {
  let best: TrackPoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const point of storm.track) {
    if (point.windKt == null) continue;
    const distanceKm = haversineKm(anchor.lat, anchor.lon, point.lat, point.lon);
    const closer = distanceKm < bestDistance - 1e-9;
    const tie = Math.abs(distanceKm - bestDistance) <= 1e-9 && point.windKt > (best?.windKt ?? -1);
    if (closer || tie) {
      best = point;
      bestDistance = distanceKm;
    }
  }
  return { point: best, distanceKm: best ? bestDistance : Number.POSITIVE_INFINITY };
}

export function anchorForStorm(storm: HurdatStorm): ShelfAnchor {
  let best = SHELF_ANCHORS["pr-usvi"];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const anchor of [SHELF_ANCHORS["pr-usvi"], SHELF_ANCHORS["ny-bight"]]) {
    const distanceKm = closestApproach(storm, anchor).distanceKm;
    if (distanceKm < bestDistance) {
      best = anchor;
      bestDistance = distanceKm;
    }
  }
  return best;
}

const REQUIRED_STORMS: Record<ShelfAnchor["id"], ReadonlyArray<readonly [string, number]>> = {
  "pr-usvi": [
    ["MARIA", 2017],
    ["IRMA", 2017],
  ],
  "ny-bight": [["SANDY", 2012]],
};

export function stormChoices(subset: HurdatSubset, anchor: ShelfAnchor): HurdatStorm[] {
  const picked: HurdatStorm[] = [];
  const seen = new Set<string>();
  const add = (storm: HurdatStorm | null) => {
    if (!storm || seen.has(storm.id)) return;
    seen.add(storm.id);
    picked.push(storm);
  };
  for (const [name, year] of REQUIRED_STORMS[anchor.id]) add(findStorm(subset, name, year));
  const ranked = subset.storms
    .map((storm) => ({ storm, distanceKm: closestApproach(storm, anchor).distanceKm }))
    .filter((row) => row.distanceKm < 500)
    .sort((a, b) => a.distanceKm - b.distanceKm || b.storm.year - a.storm.year);
  for (const row of ranked) {
    if (picked.length >= 12) break;
    add(row.storm);
  }
  return picked;
}

export function defaultStormId(subset: HurdatSubset, anchor: ShelfAnchor): string {
  const preferred =
    anchor.id === "ny-bight" ? (["SANDY", 2012] as const) : (["MARIA", 2017] as const);
  return (
    findStorm(subset, preferred[0], preferred[1])?.id ?? stormChoices(subset, anchor)[0]?.id ?? ""
  );
}

export function resolveRmaxKm(point: TrackPoint): {
  km: number;
  tag: "measured" | "derived";
  uncertaintyKm: number | null;
  assumptionEn: string | null;
  assumptionFr: string | null;
} {
  if (point.rmwNm != null) {
    return {
      km: point.rmwNm * NMI_TO_KM,
      tag: "measured",
      uncertaintyKm: null,
      assumptionEn: null,
      assumptionFr: null,
    };
  }
  const km = assumedRmaxKm(point.windKt ?? 0);
  return {
    km,
    tag: "derived",
    uncertaintyKm: 0.5 * km,
    assumptionEn: RMAX_ASSUMPTION_EN,
    assumptionFr: RMAX_ASSUMPTION_FR,
  };
}

export function hurdatTimestamp(point: TrackPoint): string {
  if (/^\d{8}$/.test(point.date) && /^\d{4}$/.test(point.time)) {
    return `${point.date.slice(0, 4)}-${point.date.slice(4, 6)}-${point.date.slice(6, 8)}T${point.time.slice(0, 2)}:${point.time.slice(2, 4)}:00Z`;
  }
  return `${point.date} ${point.time}`.trim();
}

export function buildShelfTransect(grid: EtopoGrid, anchor: ShelfAnchor): TransectPoint[] {
  const spec = grid.sidecar;
  const points: TransectPoint[] = [];
  let previousCell = -1;
  for (let step = 0; step < 55; step += 1) {
    const pos =
      step === 0
        ? { lat: anchor.lat, lon: anchor.lon }
        : destinationKm(anchor.lat, anchor.lon, anchor.offshoreBearingDeg, step * 3.7);
    const elevation = sampleEtopoElevation(grid, pos.lat, pos.lon);
    if (elevation == null) break;
    if (elevation >= 0) {
      if (points.length > 0) break;
      continue;
    }
    const row = Math.round((pos.lat - spec.lat0) / spec.dlat);
    const col = Math.round((pos.lon - spec.lon0) / spec.dlon);
    const cell = row * spec.ncols + col;
    if (cell === previousCell) continue;
    previousCell = cell;
    const lat = spec.lat0 + row * spec.dlat;
    const lon = spec.lon0 + col * spec.dlon;
    const depthM = -elevation;
    points.push({
      lat,
      lon,
      elevationM: elevation,
      depthM,
      offshoreKm: haversineKm(anchor.lat, anchor.lon, lat, lon),
    });
    if (depthM >= 2000 && points.length >= 3) break;
  }
  points.sort((a, b) => a.offshoreKm - b.offshoreKm);
  return points;
}

interface SurgeInputs {
  transect: TransectPoint[];
  anchor: ShelfAnchor;
  rCoastKm: number;
  rmaxKm: number;
  b: number;
  deltaPPa: number;
}

interface SurgeNumbers {
  etaWindM: number | null;
  etaIbCoastM: number;
  etaIbCoreM: number;
  coastalWindMs: number;
}

function enu(bearingDeg: number): { e: number; n: number } {
  const theta = (bearingDeg * Math.PI) / 180;
  return { e: Math.sin(theta), n: Math.cos(theta) };
}

export function evaluateSurge(input: SurgeInputs): SurgeNumbers {
  const rmaxM = input.rmaxKm * 1000;
  const rCoastM = Math.max(500, input.rCoastKm * 1000);
  const coastalWindMs = hollandCyclostrophicWindMs(rCoastM, rmaxM, input.b, input.deltaPPa);
  const etaIbCoreM = inverseBarometerMetres(input.deltaPPa);
  const etaIbCoastM = inverseBarometerMetres(
    hollandPressureDeficitPa(rCoastM, rmaxM, input.b, input.deltaPPa),
  );
  if (input.anchor.lat < 0 || input.transect.length < 2) {
    return { etaWindM: null, etaIbCoastM, etaIbCoreM, coastalWindMs };
  }
  const offshore = enu(input.anchor.offshoreBearingDeg);
  const shoreward = { e: -offshore.e, n: -offshore.n };
  const alongshore = { e: -shoreward.n, n: shoreward.e };
  let eta = 0;
  for (let index = input.transect.length - 1; index > 0; index -= 1) {
    const outer = input.transect[index];
    const inner = input.transect[index - 1];
    if (!outer || !inner) continue;
    const dx = haversineKm(outer.lat, outer.lon, inner.lat, inner.lon) * 1000;
    if (!(dx >= 100)) continue;
    const dMidKm = 0.5 * (outer.offshoreKm + inner.offshoreKm);
    const depth = Math.max(MIN_DEPTH_M, 0.5 * (outer.depthM + inner.depthM));
    const radiusM = Math.max(500, Math.abs(input.rCoastKm - dMidKm) * 1000);
    const speed = hollandCyclostrophicWindMs(radiusM, rmaxM, input.b, input.deltaPPa);
    const radialOut = dMidKm <= input.rCoastKm ? shoreward : offshore;
    const wind = { e: -radialOut.n, n: radialOut.e };
    const vShore = speed * (wind.e * shoreward.e + wind.n * shoreward.n);
    const vAlong = speed * (wind.e * alongshore.e + wind.n * alongshore.n);
    const drag = wuDrag(speed);
    const tauAlong = RHO_AIR_KG_M3 * drag * speed * vAlong;
    const tauShore = RHO_AIR_KG_M3 * drag * speed * vShore;
    const current =
      tauAlong === 0
        ? 0
        : Math.sign(tauAlong) * Math.sqrt(Math.abs(tauAlong) / (RHO_SEAWATER_KG_M3 * BOTTOM_DRAG));
    const latitude = 0.5 * (outer.lat + inner.lat);
    const coriolis = 2 * OMEGA_RAD_S * Math.sin((latitude * Math.PI) / 180);
    const depthEff = Math.max(MIN_DEPTH_M, depth + eta);
    const slope =
      (coriolis * current) / STANDARD_GRAVITY_M_S2 +
      tauShore / (RHO_SEAWATER_KG_M3 * STANDARD_GRAVITY_M_S2 * depthEff);
    eta += slope * dx;
  }
  return { etaWindM: eta, etaIbCoastM, etaIbCoreM, coastalWindMs };
}

function deltaPascals(mode: PressureMode, b: number, fixedPa: number, vMaxMs: number): number {
  if (mode === "closure") return (vMaxMs * vMaxMs * RHO_AIR_KG_M3 * Math.E) / b;
  return fixedPa;
}

function csvCell(value: string | number | null): string {
  if (value == null || value === "") return "";
  const text = typeof value === "number" ? String(value) : value;
  if (typeof value === "string" && /^[=+\-@\t]/.test(text))
    return `"${`'${text}`.replace(/"/g, '""')}"`;
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function hurdatTrackCsv(storm: HurdatStorm, sourceUrl: string): string {
  const header = "date,time_utc,status,lat_deg,lon_deg,wind_kt,rmw_nmi,pressure_hpa,source_url";
  const rows = storm.track.map((point) =>
    [
      csvCell(point.date),
      csvCell(hurdatTimestamp(point)),
      csvCell(point.status),
      csvCell(point.lat),
      csvCell(point.lon),
      csvCell(point.windKt),
      csvCell(point.rmwNm ?? null),
      csvCell(point.pressureHpa ?? null),
      csvCell(sourceUrl),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}

export function etopoTransectCsv(transect: TransectPoint[]): string {
  const header = "lat_deg,lon_deg,elevation_m,depth_m,offshore_km,source_doi";
  const rows = transect.map((point) =>
    [
      csvCell(Number(point.lat.toFixed(5))),
      csvCell(Number(point.lon.toFixed(5))),
      csvCell(Math.round(point.elevationM)),
      csvCell(Number(point.depthM.toFixed(1))),
      csvCell(Number(point.offshoreKm.toFixed(3))),
      csvCell("10.25921/fd45-gt74"),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}

function matlabNumber(value: number): string {
  if (!Number.isFinite(value)) return "NaN";
  const text = String(Number(value.toPrecision(10)));
  return text === "-0" ? "0" : text;
}

function matlabComment(value: string): string {
  return value
    .replace(/[^\w .,:+/()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildHollandSurgeMatlab(input: {
  stormId: string;
  anchorName: string;
  ready: boolean;
  rmaxM: number;
  b: number;
  deltaPPa: number;
  rCoastM: number;
  latDeg: number;
  offshoreM: number[];
  depthM: number[];
}): string {
  const id = /^[A-Za-z0-9]+$/.test(input.stormId) ? input.stormId : "UNKNOWN";
  const anchor = matlabComment(input.anchorName) || "reference shelf";
  const header = [
    "function holland_surge()",
    "% Blue Intelligence M2 storm-surge screening. Standalone core MATLAB, no toolboxes.",
    `% ${M2_DISCLAIMER_EN}`,
    "% Holland, G. J., 1980: An analytic model of the wind and pressure profiles in hurricanes.",
    "% Mon. Wea. Rev., 108, 1212-1218. Cyclostrophic form (Coriolis omitted): maximum at r = Rmax.",
    "% Inverse barometer: eta_ib = dp / (rho_w * g), rho_w = 1025 kg/m^3, g = 9.80665 m/s^2.",
    "% 1 hPa -> 100/(1025*9.80665) m = 0.9948 cm.",
    `% Storm ${id}. Anchor ${anchor}.`,
    "% The storm center lies on the offshore ray. Northern-hemisphere cyclonic wind is alongshore there.",
    "% Breaking-wave setup is not included. This is neither SLOSH nor ADCIRC.",
  ];
  const functions = [
    "",
    "function V = holland_wind(r_m, Rmax_m, B, dP_Pa, rho_a)",
    "x = (Rmax_m ./ r_m) .^ B;",
    "V = sqrt(max(0, (B ./ rho_a) .* x .* dP_Pa .* exp(-x)));",
    "end",
    "",
    "function metres = inverse_barometer_m(dP_Pa)",
    "metres = dP_Pa / (1025 * 9.80665);",
    "end",
  ];
  if (
    !input.ready ||
    input.offshoreM.length < 2 ||
    input.depthM.length !== input.offshoreM.length
  ) {
    return [...header, "error('Storm surge inputs are absent');", "end", ...functions, ""].join(
      "\n",
    );
  }
  const body = [
    `rho_a = ${matlabNumber(RHO_AIR_KG_M3)};`,
    `rho_w = ${matlabNumber(RHO_SEAWATER_KG_M3)};`,
    `g = ${matlabNumber(STANDARD_GRAVITY_M_S2)};`,
    `B = ${matlabNumber(input.b)};`,
    `Rmax_m = ${matlabNumber(input.rmaxM)};`,
    `dP_Pa = ${matlabNumber(input.deltaPPa)};`,
    `r_coast_m = ${matlabNumber(input.rCoastM)};`,
    `lat_deg = ${matlabNumber(input.latDeg)};`,
    "omega = 7.292115e-5;",
    "Cb = 0.0025;",
    "f = 2 * omega * sin(lat_deg * pi / 180);",
    `offshore_m = [${input.offshoreM.map(matlabNumber).join("; ")}];`,
    `depth_m = [${input.depthM.map(matlabNumber).join("; ")}];`,
    "if any(depth_m <= 0), error('Transect depth must stay positive'); end",
    "rs = linspace(0.2 * Rmax_m, 3 * Rmax_m, 2000);",
    "Vs = holland_wind(rs, Rmax_m, B, dP_Pa, rho_a);",
    "[~, ix] = max(Vs);",
    "if abs(rs(ix) - Rmax_m) / Rmax_m > 0.02",
    "  error('Holland wind maximum is not at Rmax');",
    "end",
    "eta = 0;",
    "for i = numel(depth_m):-1:2",
    "  dx = abs(offshore_m(i-1) - offshore_m(i));",
    "  if dx < 100, continue; end",
    "  d_mid = 0.5 * (offshore_m(i) + offshore_m(i-1));",
    "  r_m = max(500, abs(r_coast_m - d_mid));",
    "  V = holland_wind(r_m, Rmax_m, B, dP_Pa, rho_a);",
    "  along = V;",
    "  if d_mid > r_coast_m, along = -V; end",
    "  Cd = min(0.0025, (0.8 + 0.065 * V) * 1e-3);",
    "  tau_along = rho_a * Cd * V * along;",
    "  if tau_along == 0",
    "    current = 0;",
    "  else",
    "    current = sign(tau_along) * sqrt(abs(tau_along) / (rho_w * Cb));",
    "  end",
    "  slope = (f * current) / g;",
    "  eta = eta + slope * dx;",
    "end",
    "eta_ib_core_m = inverse_barometer_m(dP_Pa);",
    "x = (Rmax_m / max(r_coast_m, 500)) ^ B;",
    "eta_ib_coast_m = inverse_barometer_m(dP_Pa * (1 - exp(-x)));",
    "eta_total_m = eta_ib_coast_m + eta;",
    "fprintf('eta_wind_m %.6f\\n', eta);",
    "fprintf('eta_ib_coast_m %.6f\\n', eta_ib_coast_m);",
    "fprintf('eta_total_m %.6f\\n', eta_total_m);",
    "fprintf('one_hpa_cm %.4f\\n', 100 / (rho_w * g) * 100);",
    "end",
  ];
  return [...header, ...body, ...functions, ""].join("\n");
}

function absent(
  factId: string,
  labelEn: string,
  labelFr: string,
  unit: string | null,
  source: M2Source,
  provenanceEn: string,
  provenanceFr: string,
  reasonEn: string,
  reasonFr: string,
): M2Fact {
  return makeFact({
    factId,
    labelEn,
    labelFr,
    value: null,
    unit,
    tag: "absent",
    source,
    provenanceEn,
    provenanceFr,
    reasonEn,
    reasonFr,
  });
}

export function runStormSurge(input: M2RunInput): M2Scenario {
  const source = hurdatSource(input.sourceUrl);
  const anchor = input.anchor;
  const approachFix = closestApproach(input.storm, anchor);
  const point = approachFix.point;
  const offsetKm = clampOffsetKm(input.whatIf.trackOffsetKm);
  const offsetClamped =
    Number.isFinite(input.whatIf.trackOffsetKm) && offsetKm !== input.whatIf.trackOffsetKm;
  const transect = buildShelfTransect(input.grid, anchor);
  const windKt = point?.windKt ?? null;
  const vMaxMs = windKt == null ? null : windKt * KT_TO_MS;
  const custom = input.whatIf.deltaPHpa;
  const customOk = custom != null && custom > 0 && custom <= 200;
  const category = input.whatIf.category;
  const categoryPa = category ? CATEGORY_DELTA_P_HPA[category] * 100 : null;
  let mode: PressureMode | null = null;
  let fixedPa = 0;
  let pressureNoteEn = "";
  let pressureNoteFr = "";
  if (customOk && custom != null) {
    mode = "what-if";
    fixedPa = custom * 100;
    pressureNoteEn =
      "Assumption: operator what-if central pressure deficit. Not a measured pressure.";
    pressureNoteFr =
      "Hypothèse : déficit de pression centrale saisi par l’opérateur. Ce n’est pas une pression mesurée.";
  } else if (category && categoryPa != null) {
    mode = "category";
    fixedPa = categoryPa;
    pressureNoteEn = `Assumption: what-if central pressure deficit for category ${category} from the screening table (${CATEGORY_DELTA_P_HPA[category]} hPa). Not a Saffir–Simpson pressure.`;
    pressureNoteFr = `Hypothèse : déficit de pression pour la catégorie ${category} selon la table de criblage (${CATEGORY_DELTA_P_HPA[category]} hPa). Ce n’est pas une pression de l’échelle Saffir–Simpson.`;
  } else if (point?.pressureHpa != null) {
    mode = "measured-pressure";
    fixedPa = Math.max(0, AMBIENT_PRESSURE_HPA - point.pressureHpa) * 100;
    pressureNoteEn = `Derived from the measured central pressure and a standard-atmosphere ambient of ${AMBIENT_PRESSURE_HPA} hPa. The ambient pressure is not in the subset.`;
    pressureNoteFr = `Dérivé de la pression centrale mesurée et d’une pression ambiante d’atmosphère standard de ${AMBIENT_PRESSURE_HPA} hPa. La pression ambiante n’est pas dans le sous-ensemble.`;
  } else if (vMaxMs != null && vMaxMs > 0) {
    mode = "closure";
    fixedPa = deltaPascals("closure", HOLLAND_B, 0, vMaxMs);
    pressureNoteEn =
      "Derived from the cyclostrophic Holland (1980) relation at r = Rmax, V^2 = B Δp / (ρ_a e), using the measured 1-minute wind as V and the assumed B. Not a HURDAT2 pressure. The subset has no pressure column.";
    pressureNoteFr =
      "Dérivé de la relation cyclostrophique de Holland (1980) à r = Rmax, V^2 = B Δp / (ρ_a e), en prenant le vent mesuré sur 1 minute comme V et le B supposé. Ce n’est pas une pression HURDAT2. Le sous-ensemble n’a pas de colonne de pression.";
  }
  const ready = mode != null && point != null && vMaxMs != null;
  const rmax = point ? resolveRmaxKm(point) : null;
  const rCoastKm = point ? Math.max(1, approachFix.distanceKm + offsetKm) : null;
  const nominal =
    ready && rmax && rCoastKm != null && mode
      ? evaluateSurge({
          transect,
          anchor,
          rCoastKm,
          rmaxKm: rmax.km,
          b: HOLLAND_B,
          deltaPPa: deltaPascals(mode, HOLLAND_B, fixedPa, vMaxMs ?? 0),
        })
      : null;
  const variants: number[] = [];
  if (nominal && rmax && rCoastKm != null && mode && vMaxMs != null) {
    const radii = rmax.tag === "derived" ? [rmax.km * 0.5, rmax.km * 1.5] : [rmax.km];
    for (const b of [HOLLAND_B_MIN, HOLLAND_B_MAX]) {
      const surge = evaluateSurge({
        transect,
        anchor,
        rCoastKm,
        rmaxKm: rmax.km,
        b,
        deltaPPa: deltaPascals(mode, b, fixedPa, vMaxMs),
      });
      if (surge.etaWindM != null && Number.isFinite(surge.etaIbCoastM))
        variants.push(surge.etaIbCoastM + surge.etaWindM);
    }
    for (const radius of radii) {
      const surge = evaluateSurge({
        transect,
        anchor,
        rCoastKm,
        rmaxKm: Math.min(120, Math.max(8, radius)),
        b: HOLLAND_B,
        deltaPPa: deltaPascals(mode, HOLLAND_B, fixedPa, vMaxMs),
      });
      if (surge.etaWindM != null && Number.isFinite(surge.etaIbCoastM))
        variants.push(surge.etaIbCoastM + surge.etaWindM);
    }
  }
  const etaTotal =
    nominal && nominal.etaWindM != null && Number.isFinite(nominal.etaIbCoastM)
      ? nominal.etaIbCoastM + nominal.etaWindM
      : null;
  const etaUncertainty =
    etaTotal == null
      ? null
      : variants.reduce((max, value) => Math.max(max, Math.abs(value - etaTotal)), 0);
  const profile: { rKm: number; windMs: number }[] = [];
  if (nominal && rmax && mode && vMaxMs != null) {
    const deltaPPa = deltaPascals(mode, HOLLAND_B, fixedPa, vMaxMs);
    for (const factor of [0.5, 1, 1.5, 2, 3]) {
      const rKm = factor * rmax.km;
      profile.push({
        rKm,
        windMs: hollandCyclostrophicWindMs(rKm * 1000, rmax.km * 1000, HOLLAND_B, deltaPPa),
      });
    }
    if (rCoastKm != null) profile.push({ rKm: rCoastKm, windMs: nominal.coastalWindMs });
  }
  const observed = input.observedPeakM;
  const observedEn = input.observedProvenanceEn?.trim() ?? "";
  const observedFr = input.observedProvenanceFr?.trim() ?? "";
  const observedOk =
    observed != null &&
    observed >= 0 &&
    observed < 30 &&
    observedEn.length > 0 &&
    observedFr.length > 0;
  const noCoopsEn =
    "No CO-OPS peak water level is present in the committed HURDAT2 subset or the NHC fixtures.";
  const noCoopsFr =
    "Aucun pic de niveau d’eau CO-OPS n’est présent dans le sous-ensemble HURDAT2 inclus ni dans les jeux NHC.";
  const badCoopsEn =
    "A CO-OPS peak was supplied without a finite value in 0–30 m and bilingual provenance, so it is not used.";
  const badCoopsFr =
    "Un pic CO-OPS a été fourni sans valeur finie entre 0 et 30 m et sans provenance bilingue : il n’est pas utilisé.";
  const coopsReasonEn = observed == null ? noCoopsEn : observedOk ? "" : badCoopsEn;
  const coopsReasonFr = observed == null ? noCoopsFr : observedOk ? "" : badCoopsFr;
  const facts: M2Fact[] = [];
  const push = (fact: M2Fact) => {
    facts.push(fact);
  };
  if (!point || windKt == null) {
    push(
      absent(
        "m2:approach-wind-kt",
        "Wind at closest approach",
        "Vent au plus près",
        "kt",
        source,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        "No track fix with a finite wind is available.",
        "Aucun point de trajectoire n’a de vent fini.",
      ),
    );
  } else {
    push(
      makeFact({
        factId: "m2:approach-time",
        labelEn: "Approach time",
        labelFr: "Heure du point le plus proche",
        value: hurdatTimestamp(point),
        unit: null,
        tag: "measured",
        source,
        provenanceEn: "Timestamp of the HURDAT2 fix closest to the reference anchor.",
        provenanceFr: "Horodatage du point HURDAT2 le plus proche de l’ancre de référence.",
      }),
    );
    push(
      makeFact({
        factId: "m2:approach-status",
        labelEn: "Fix status",
        labelFr: "Statut du point",
        value: point.status || "unknown",
        unit: null,
        tag: "measured",
        source,
        provenanceEn: "HURDAT2 status code at the closest fix.",
        provenanceFr: "Code de statut HURDAT2 au point le plus proche.",
      }),
    );
    push(
      makeFact({
        factId: "m2:approach-lat",
        labelEn: "Approach latitude",
        labelFr: "Latitude du point le plus proche",
        value: point.lat,
        unit: "deg",
        tag: "measured",
        source,
        uncertainty: HURDAT_POSITION_QUANTUM_DEG / 2,
        provenanceEn: "Latitude of the closest fix. Subset positions are rounded to 0.1 degree.",
        provenanceFr:
          "Latitude du point le plus proche. Les positions du sous-ensemble sont arrondies au dixième de degré.",
      }),
    );
    push(
      makeFact({
        factId: "m2:approach-lon",
        labelEn: "Approach longitude",
        labelFr: "Longitude du point le plus proche",
        value: point.lon,
        unit: "deg",
        tag: "measured",
        source,
        uncertainty: HURDAT_POSITION_QUANTUM_DEG / 2,
        provenanceEn: "Longitude of the closest fix. Subset positions are rounded to 0.1 degree.",
        provenanceFr:
          "Longitude du point le plus proche. Les positions du sous-ensemble sont arrondies au dixième de degré.",
      }),
    );
    push(
      makeFact({
        factId: "m2:approach-wind-kt",
        labelEn: "Wind at closest approach",
        labelFr: "Vent au plus près",
        value: windKt,
        unit: "kt",
        tag: "measured",
        source,
        provenanceEn:
          "HURDAT2 1-minute wind at the closest fix that has a wind speed. No formal error is stored in the subset.",
        provenanceFr:
          "Vent HURDAT2 sur 1 minute au point le plus proche qui a un vent. Le sous-ensemble ne contient pas d’erreur formelle.",
      }),
    );
  }
  if (input.storm.peakWindKt == null) {
    push(
      absent(
        "m2:lifetime-peak-wind-kt",
        "Lifetime peak wind",
        "Vent maximal sur la vie du cyclone",
        "kt",
        source,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        "The subset has no peak wind for this storm.",
        "Le sous-ensemble n’a pas de vent maximal pour cette tempête.",
      ),
    );
  } else {
    push(
      makeFact({
        factId: "m2:lifetime-peak-wind-kt",
        labelEn: "Lifetime peak wind",
        labelFr: "Vent maximal sur la vie du cyclone",
        value: input.storm.peakWindKt,
        unit: "kt",
        tag: input.storm.peakWindFromFile ? "measured" : "derived",
        source,
        provenanceEn: input.storm.peakWindFromFile
          ? "peakWindKt recorded on the storm in the committed subset."
          : "Maximum of the wind values retained on this track.",
        provenanceFr: input.storm.peakWindFromFile
          ? "peakWindKt enregistré sur la tempête dans le sous-ensemble inclus."
          : "Maximum des vents conservés sur cette trajectoire.",
      }),
    );
  }
  if (point && Number.isFinite(approachFix.distanceKm)) {
    push(
      makeFact({
        factId: "m2:closest-approach-km",
        labelEn: "Closest approach",
        labelFr: "Distance minimale d’approche",
        value: approachFix.distanceKm,
        unit: "km",
        tag: "derived",
        source,
        uncertainty: CLOSEST_APPROACH_UNCERTAINTY_KM,
        provenanceEn: `Great-circle distance from the ${anchor.nameEn} anchor to the closest fix, using the same Earth radius as the rest of the app (${EARTH_RADIUS_KM} km).`,
        provenanceFr: `Distance orthodromique de l’ancre ${anchor.nameFr} au point le plus proche, avec le même rayon terrestre que le reste de l’application (${EARTH_RADIUS_KM} km).`,
      }),
    );
    push(
      makeFact({
        factId: "m2:saffir-simpson",
        labelEn: "Saffir–Simpson class of the approach wind",
        labelFr: "Classe Saffir–Simpson du vent d’approche",
        value: saffirSimpson(windKt ?? 0),
        unit: null,
        tag: "derived",
        source,
        provenanceEn:
          "NHC 1-minute thresholds applied to the measured approach wind. This is a classification, not an extra observation.",
        provenanceFr:
          "Seuils NHC sur 1 minute appliqués au vent d’approche mesuré. C’est une classification, pas une observation supplémentaire.",
      }),
    );
  }
  if (rmax) {
    push(
      makeFact({
        factId: "m2:rmax-km",
        labelEn: "Radius of maximum winds",
        labelFr: "Rayon des vents maximaux",
        value: rmax.km,
        unit: "km",
        tag: rmax.tag,
        source: rmax.tag === "measured" ? source : HOLLAND_SOURCE,
        uncertainty: rmax.uncertaintyKm,
        provenanceEn:
          rmax.tag === "measured"
            ? "RMW on the closest fix, converted as 1 nmi = 1.852 km."
            : SUBSET_COLUMNS_EN,
        provenanceFr:
          rmax.tag === "measured"
            ? "RMW du point le plus proche, converti avec 1 M = 1,852 km."
            : SUBSET_COLUMNS_FR,
        assumptionEn: rmax.assumptionEn,
        assumptionFr: rmax.assumptionFr,
      }),
    );
  } else {
    push(
      absent(
        "m2:rmax-km",
        "Radius of maximum winds",
        "Rayon des vents maximaux",
        "km",
        source,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        "No approach fix is available, so Rmax is not estimated.",
        "Aucun point d’approche : le Rmax n’est pas estimé.",
      ),
    );
  }
  push(
    makeFact({
      factId: "m2:holland-b",
      labelEn: "Holland B",
      labelFr: "Paramètre B de Holland",
      value: HOLLAND_B,
      unit: null,
      tag: "derived",
      source: HOLLAND_SOURCE,
      uncertainty: 0.5,
      provenanceEn: "Screening parameter, not fitted.",
      provenanceFr: "Paramètre de criblage, non ajusté.",
      assumptionEn: B_ASSUMPTION_EN,
      assumptionFr: B_ASSUMPTION_FR,
    }),
  );
  if (point?.pressureHpa != null) {
    push(
      makeFact({
        factId: "m2:central-pressure-hpa",
        labelEn: "Central pressure",
        labelFr: "Pression centrale",
        value: point.pressureHpa,
        unit: "hPa",
        tag: "measured",
        source,
        provenanceEn: "Central pressure on the closest fix.",
        provenanceFr: "Pression centrale du point le plus proche.",
      }),
    );
  } else {
    push(
      absent(
        "m2:central-pressure-hpa",
        "Central pressure",
        "Pression centrale",
        "hPa",
        source,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        "The committed subset does not retain minimum central pressure, so none is reported as measured.",
        "Le sous-ensemble inclus ne conserve pas la pression centrale minimale : aucune valeur n’est rapportée comme mesurée.",
      ),
    );
  }
  if (
    mode &&
    nominal &&
    Number.isFinite(nominal.coastalWindMs) &&
    Number.isFinite(nominal.etaIbCoreM) &&
    Number.isFinite(nominal.etaIbCoastM)
  ) {
    const deltaHpa = deltaPascals(mode, HOLLAND_B, fixedPa, vMaxMs ?? 0) / 100;
    const dpUncertainty = mode === "closure" ? 0.5 * deltaHpa : null;
    push(
      makeFact({
        factId: "m2:delta-p-hpa",
        labelEn: "Central pressure deficit",
        labelFr: "Déficit de pression centrale",
        value: deltaHpa,
        unit: "hPa",
        tag: "derived",
        source: HOLLAND_SOURCE,
        uncertainty: dpUncertainty,
        provenanceEn: pressureNoteEn,
        provenanceFr: pressureNoteFr,
        assumptionEn: pressureNoteEn,
        assumptionFr: pressureNoteFr,
      }),
    );
    push(
      makeFact({
        factId: "m2:eta-ib-core-m",
        labelEn: "Inverse barometer under the core",
        labelFr: "Baromètre inverse sous le cœur",
        value: nominal.etaIbCoreM,
        unit: "m",
        tag: "derived",
        source: HOLLAND_SOURCE,
        uncertainty: dpUncertainty == null ? null : inverseBarometerMetres(dpUncertainty * 100),
        provenanceEn: `η_ib = Δp / (ρ_w g) with ρ_w = ${RHO_SEAWATER_KG_M3} kg m^-3 and g = ${STANDARD_GRAVITY_M_S2} m s^-2. This is the core value, not the value at the anchor.`,
        provenanceFr: `η_ib = Δp / (ρ_w g) avec ρ_w = ${RHO_SEAWATER_KG_M3} kg m^-3 et g = ${STANDARD_GRAVITY_M_S2} m s^-2. C’est la valeur sous le cœur, pas à l’ancre.`,
      }),
    );
    push(
      makeFact({
        factId: "m2:eta-ib-coast-m",
        labelEn: "Inverse barometer at the anchor",
        labelFr: "Baromètre inverse à l’ancre",
        value: nominal.etaIbCoastM,
        unit: "m",
        tag: "derived",
        source: HOLLAND_SOURCE,
        provenanceEn:
          "Holland radial pressure deficit at the anchor radius, converted by the inverse barometer.",
        provenanceFr:
          "Déficit de pression radial de Holland au rayon de l’ancre, converti par le baromètre inverse.",
      }),
    );
    push(
      makeFact({
        factId: "m2:coastal-wind-ms",
        labelEn: "Holland wind at the anchor",
        labelFr: "Vent de Holland à l’ancre",
        value: nominal.coastalWindMs,
        unit: "m/s",
        tag: "derived",
        source: HOLLAND_SOURCE,
        provenanceEn:
          "Cyclostrophic Holland wind at the distance from the model center to the anchor. The 1-minute HURDAT2 wind is used as the profile amplitude when Δp is closed from that wind; a what-if Δp replaces that amplitude.",
        provenanceFr:
          "Vent cyclostrophique de Holland à la distance du centre modèle à l’ancre. Le vent HURDAT2 sur 1 minute sert d’amplitude quand Δp est fermé sur ce vent ; un Δp d’hypothèse remplace cette amplitude.",
      }),
    );
  } else {
    const whyEn =
      "Pressure deficit cannot be formed: there is no approach wind and no what-if deficit.";
    const whyFr =
      "Le déficit de pression ne peut pas être formé : il n’y a ni vent d’approche ni déficit d’hypothèse.";
    push(
      absent(
        "m2:delta-p-hpa",
        "Central pressure deficit",
        "Déficit de pression centrale",
        "hPa",
        HOLLAND_SOURCE,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        whyEn,
        whyFr,
      ),
    );
    push(
      absent(
        "m2:eta-ib-core-m",
        "Inverse barometer under the core",
        "Baromètre inverse sous le cœur",
        "m",
        HOLLAND_SOURCE,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        whyEn,
        whyFr,
      ),
    );
    push(
      absent(
        "m2:eta-ib-coast-m",
        "Inverse barometer at the anchor",
        "Baromètre inverse à l’ancre",
        "m",
        HOLLAND_SOURCE,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        whyEn,
        whyFr,
      ),
    );
    push(
      absent(
        "m2:coastal-wind-ms",
        "Holland wind at the anchor",
        "Vent de Holland à l’ancre",
        "m/s",
        HOLLAND_SOURCE,
        SUBSET_COLUMNS_EN,
        SUBSET_COLUMNS_FR,
        whyEn,
        whyFr,
      ),
    );
  }
  if (nominal?.etaWindM != null && Number.isFinite(nominal.etaWindM)) {
    push(
      makeFact({
        factId: "m2:eta-wind-m",
        labelEn: "Bathystrophic wind setup",
        labelFr: "Setup bathystrophique dû au vent",
        value: nominal.etaWindM,
        unit: "m",
        tag: "derived",
        source: MODEL_SOURCE,
        uncertainty: etaUncertainty,
        provenanceEn: `Integrated on the ${anchor.nameEn} ETOPO 2022 transect (${transect.length} ocean cells). Alongshore stress uses Wu (1982) drag capped at ${DRAG_CAP}; bottom drag is ${BOTTOM_DRAG}. The center is placed on the offshore ray.`,
        provenanceFr: `Intégré sur le transect ETOPO 2022 ${anchor.nameFr} (${transect.length} mailles océaniques). La tension longitudinale utilise la traînée de Wu (1982) plafonnée à ${DRAG_CAP} ; la traînée de fond est ${BOTTOM_DRAG}. Le centre est placé sur le rayon vers le large.`,
        assumptionEn:
          "Northern Hemisphere cyclonic wind. On this ray the wind is alongshore, so the shore-normal stress is zero and the setup is the Coriolis term. Breaking waves are excluded.",
        assumptionFr:
          "Vent cyclonique de l’hémisphère nord. Sur ce rayon le vent est longitudinal, donc la tension normale à la côte est nulle et le setup est le terme de Coriolis. Le déferlement est exclu.",
      }),
    );
  } else {
    push(
      absent(
        "m2:eta-wind-m",
        "Bathystrophic wind setup",
        "Setup bathystrophique dû au vent",
        "m",
        MODEL_SOURCE,
        `ETOPO 2022 ${anchor.nameEn}.`,
        `ETOPO 2022 ${anchor.nameFr}.`,
        "Fewer than two ocean cells, a southern-hemisphere anchor, or no wind profile, so the integral is not reported.",
        "Moins de deux mailles océaniques, une ancre dans l’hémisphère sud, ou pas de profil de vent : l’intégrale n’est pas rapportée.",
      ),
    );
  }
  if (etaTotal != null) {
    push(
      makeFact({
        factId: "m2:eta-total-m",
        labelEn: "Screening water level",
        labelFr: "Niveau d’eau de criblage",
        value: etaTotal,
        unit: "m",
        tag: "derived",
        source: MODEL_SOURCE,
        uncertainty: etaUncertainty,
        provenanceEn:
          "Sum of the coastal inverse barometer and the bathystrophic wind setup. The uncertainty is the largest absolute change when B is 1 or 2.5 and, if Rmax is assumed, when Rmax is scaled by 0.5 and 1.5. It is a sensitivity envelope, not a standard error.",
        provenanceFr:
          "Somme du baromètre inverse côtier et du setup bathystrophique. L’incertitude est le plus grand écart absolu quand B vaut 1 ou 2,5 et, si le Rmax est supposé, quand il est multiplié par 0,5 et 1,5. C’est une enveloppe de sensibilité, pas un écart-type.",
        assumptionEn: SCREENING_LIMIT_EN,
        assumptionFr: SCREENING_LIMIT_FR,
      }),
    );
  } else {
    push(
      absent(
        "m2:eta-total-m",
        "Screening water level",
        "Niveau d’eau de criblage",
        "m",
        MODEL_SOURCE,
        SCREENING_LIMIT_EN,
        SCREENING_LIMIT_FR,
        "The total is absent because the wind setup integral is absent.",
        "Le total est absent parce que l’intégrale de setup est absente.",
      ),
    );
  }
  if (observedOk && observed != null) {
    push(
      makeFact({
        factId: "m2:coops-peak-m",
        labelEn: "Observed CO-OPS peak",
        labelFr: "Pic CO-OPS observé",
        value: observed,
        unit: "m",
        tag: "measured",
        source: COOPS_SOURCE,
        provenanceEn: observedEn,
        provenanceFr: observedFr,
      }),
    );
    if (etaTotal != null) {
      push(
        makeFact({
          factId: "m2:residual-m",
          labelEn: "Model minus CO-OPS peak",
          labelFr: "Modèle moins pic CO-OPS",
          value: etaTotal - observed,
          unit: "m",
          tag: "derived",
          source: MODEL_SOURCE,
          uncertainty: etaUncertainty,
          provenanceEn:
            "Screening water level minus the supplied CO-OPS peak. Positive means the model is higher. The quantities are not the same as a tide-gauge residual in a SLOSH hindcast.",
          provenanceFr:
            "Niveau de criblage moins le pic CO-OPS fourni. Un écart positif signifie que le modèle est plus haut. Ce n’est pas le résidu d’un marégraphe dans une relecture SLOSH.",
        }),
      );
    } else {
      push(
        absent(
          "m2:residual-m",
          "Model minus CO-OPS peak",
          "Modèle moins pic CO-OPS",
          "m",
          MODEL_SOURCE,
          observedEn,
          observedFr,
          "The model water level is absent, so the residual is absent.",
          "Le niveau modèle est absent, donc le résidu est absent.",
        ),
      );
    }
  } else {
    push(
      absent(
        "m2:coops-peak-m",
        "Observed CO-OPS peak",
        "Pic CO-OPS observé",
        "m",
        COOPS_SOURCE,
        noCoopsEn,
        noCoopsFr,
        coopsReasonEn,
        coopsReasonFr,
      ),
    );
    push(
      absent(
        "m2:residual-m",
        "Model minus CO-OPS peak",
        "Modèle moins pic CO-OPS",
        "m",
        MODEL_SOURCE,
        noCoopsEn,
        noCoopsFr,
        "No sourced CO-OPS peak is available, so the residual is absent rather than invented.",
        "Aucun pic CO-OPS sourcé n’est disponible : le résidu est absent plutôt qu’inventé.",
      ),
    );
  }
  push(
    makeFact({
      factId: "m2:track-offset-km",
      labelEn: "Track offset",
      labelFr: "Décalage de trajectoire",
      value: offsetKm,
      unit: "km",
      tag: "derived",
      source: MODEL_SOURCE,
      provenanceEn:
        "Operator control. Positive moves the model center farther offshore along the transect.",
      provenanceFr:
        "Réglage de l’opérateur. Une valeur positive éloigne le centre modèle vers le large le long du transect.",
      assumptionEn: offsetClamped
        ? `The requested offset was clamped to ±${TRACK_OFFSET_LIMIT_KM} km.`
        : "No extra meteorological observation is introduced by an offset of zero.",
      assumptionFr: offsetClamped
        ? `Le décalage demandé a été ramené à ±${TRACK_OFFSET_LIMIT_KM} km.`
        : "Un décalage nul n’introduit pas d’observation météorologique supplémentaire.",
    }),
  );
  if (rCoastKm != null) {
    push(
      makeFact({
        factId: "m2:r-coast-km",
        labelEn: "Distance from anchor to the model center",
        labelFr: "Distance de l’ancre au centre du modèle",
        value: rCoastKm,
        unit: "km",
        tag: "derived",
        source: MODEL_SOURCE,
        provenanceEn:
          "Closest-approach distance plus the track offset, floored at 1 km so the center stays offshore.",
        provenanceFr:
          "Distance minimale d’approche plus le décalage de trajectoire, avec un plancher de 1 km pour garder le centre au large.",
      }),
    );
  }
  push(
    makeFact({
      factId: "m2:transect-ocean-cells",
      labelEn: "ETOPO ocean cells on the transect",
      labelFr: "Mailles océaniques ETOPO du transect",
      value: transect.length,
      unit: null,
      tag: "derived",
      source: ETOPO_SOURCE,
      provenanceEn: `Count of ocean samples on the ${anchor.nameEn} ray. Elevation is the committed ETOPO 2022 integer-metre subset; depth is minus elevation.`,
      provenanceFr: `Nombre de mailles océaniques sur le rayon ${anchor.nameFr}. L’élévation est le sous-ensemble ETOPO 2022 en mètres entiers ; la profondeur est l’opposé de l’élévation.`,
    }),
  );
  if (input.place && Number.isFinite(input.place.lat) && Number.isFinite(input.place.lon)) {
    push(
      makeFact({
        factId: "m2:place-to-anchor-km",
        labelEn: "Distance from this place to the reference anchor",
        labelFr: "Distance de ce lieu à l’ancre de référence",
        value: haversineKm(input.place.lat, input.place.lon, anchor.lat, anchor.lon),
        unit: "km",
        tag: "derived",
        source: ETOPO_SOURCE,
        provenanceEn: `The 1-D model uses the ${anchor.nameEn} anchor, not a flood path through the selected place.`,
        provenanceFr: `Le modèle 1D utilise l’ancre ${anchor.nameFr}, pas un tracé d’inondation passant par le lieu sélectionné.`,
      }),
    );
  }
  const matlab = buildHollandSurgeMatlab({
    stormId: input.storm.id,
    anchorName: anchor.nameEn,
    ready: Boolean(
      nominal &&
      nominal.etaWindM != null &&
      Number.isFinite(nominal.etaWindM) &&
      rmax &&
      rCoastKm != null &&
      mode,
    ),
    rmaxM: (rmax?.km ?? 0) * 1000,
    b: HOLLAND_B,
    deltaPPa: mode ? deltaPascals(mode, HOLLAND_B, fixedPa, vMaxMs ?? 0) : Number.NaN,
    rCoastM: (rCoastKm ?? 0) * 1000,
    latDeg: anchor.lat,
    offshoreM: transect.map((item) => item.offshoreKm * 1000),
    depthM: transect.map((item) => item.depthM),
  });
  return {
    facts,
    anchor,
    storm: input.storm,
    approach: point,
    transect,
    profile,
    matlab,
    trackCsv: hurdatTrackCsv(input.storm, input.sourceUrl),
    transectCsv: etopoTransectCsv(transect),
  };
}

export function buildM2Facts(input: M2RunInput): M2Fact[] {
  return runStormSurge(input).facts;
}
