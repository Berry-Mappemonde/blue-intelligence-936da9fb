/**
 * Adaptive Journey Atlas — Journey Relevance Engine (Lot 1)
 *
 * Pure, synchronous ranking function: rankForJourneyContext(context)
 * No side effects, no I/O, no randomness. All weights come from sourceRelevanceCatalog.ts.
 *
 * The engine:
 * 1. Names a coastal regime only within 100 km of a route stop or sailed segment.
 *    Elsewhere the regime is off_route and regime points are 0. No latitude fallback.
 * 2. Computes for each module and source:
 *    - domainFactor (0 outside regional bboxes, 0.75 global, 1.0 regional in coverage)
 *    - regimePoints (0–40, modulated by month for seasonal factors)
 *    - rolePoints (0–35 per opsView + vesselDraftM bonus)
 *    - signalPoints (0–25 from signalStates)
 *    - score = round(domainFactor * (regimePoints + rolePoints + signalPoints)) clamped 0–100
 *    - tier: 'out_of_domain' | 'primary' | 'contextual'
 *    - reasons: bilingual bullet points { en: string[], fr: string[] }
 */

import type {
  ScienceModuleId,
  DataSourceId,
  CoastalRegime,
  OpsViewId,
  RelevanceEntry,
  CoverageDef,
  Bbox,
  AnyRelevanceEntry,
} from "../registry/sourceRelevanceCatalog.js";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";
import {
  SCIENCE_MODULE_CATALOG,
  DATA_SOURCE_CATALOG,
  getAllModuleIds,
  getAllSourceIds,
  isScienceModuleEntry,
  isDataSourceEntry,
} from "../registry/sourceRelevanceCatalog.js";
import { expeditionStopId } from "./expeditionRouteUtils.js";

/** Input context for ranking. */
export interface JourneyContext {
  /** Latitude in decimal degrees (WGS84). */
  lat: number;
  /** Longitude in decimal degrees (WGS84). */
  lon: number;
  /** Optional stop ID from the expedition route (e.g., "la-rochelle"). */
  stopId?: string;
  /** Optional place type: "port" | "marina" | "mpa". */
  placeType?: "port" | "marina" | "mpa";
  /** Month 1–12 (used for seasonal modulation). */
  month?: number;
  /** Operational view ID. */
  opsView?: OpsViewId;
  /** Vessel draft in metres (triggers bathymetric bonus when >= 1.8). */
  vesselDraftM?: number;
  /** Signal availability states per source/module ID: "measured" | "computed" | "pending" | "unknown" | "empty" | "unavailable". */
  signalStates?: Record<
    string,
    "measured" | "computed" | "pending" | "unknown" | "empty" | "unavailable"
  >;
  /** Optional expedition route GeoJSON (for segment proximity). */
  routeGeoJson?: FeatureCollection<Geometry, GeoJsonProperties>;
}

/** Output for a single ranked entry (module or source). */
export interface RankedEntry<TId extends string> {
  id: TId;
  labelEn: string;
  labelFr: string;
  domainFactor: number; // 0 | 0.75 | 1.0
  regimePoints: number; // 0–40
  rolePoints: number; // 0–35 (+ bonus)
  signalPoints: number; // 0–25
  score: number; // 0–100
  tier: "out_of_domain" | "primary" | "contextual";
  reasons: { en: string[]; fr: string[] };
  /** Coastal regime used for regimePoints. off_route means the place is not near the route. */
  regime: CoastalRegime;
  /** Operational view used for rolePoints. */
  opsView: OpsViewId;
  /** Whether vessel draft bonus applied. */
  draftBonusApplied: boolean;
}

/** Complete ranking result. */
export interface JourneyRankingResult {
  modules: RankedEntry<ScienceModuleId>[];
  sources: RankedEntry<DataSourceId>[];
  /** Detected context metadata. */
  contextMeta: {
    regime: CoastalRegime;
    opsView: OpsViewId;
    nearestStop: { id: string; name: string; lat: number; lon: number; distanceKm: number } | null;
    nearestSegment: { from: string; to: string; distanceKm: number } | null;
    vesselDraftM: number | undefined;
    month: number | undefined;
    /** Stop id declared by the caller, when the place carries one. */
    stopId: string | null;
    /** Place kind declared by the caller. It does not change the weights. */
    placeType: JourneyContext["placeType"] | null;
  };
}

/** ---------------------------------------------------------------------------
 * EXPEDITION ROUTE HELPERS (pure, no React deps)
 * --------------------------------------------------------------------------- */

interface ExpeditionStop {
  id: string;
  name: string;
  fullName: string;
  lat: number;
  lon: number;
}

/** Extract stops from expedition route GeoJSON (pure function). */
export function extractExpeditionStops(
  route: FeatureCollection<Geometry, GeoJsonProperties> | null | undefined,
): ExpeditionStop[] {
  if (!route || !Array.isArray(route.features)) return [];
  const stops = new Map<string, ExpeditionStop>();
  for (const feature of route.features) {
    const props = feature.properties ?? {};
    if (props["point_type"] !== "escale") continue;
    const geom = feature.geometry;
    if (!geom || geom.type !== "Point") continue;
    const coords = geom.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = coords[0] as number;
    const lat = coords[1] as number;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const name = String(props["name"] ?? "").split(" (")[0];
    if (!name) continue;
    const id = expeditionStopId(name);
    if (!stops.has(id)) {
      stops.set(id, { id, name, fullName: String(props["name"]), lat, lon });
    }
  }
  return [...stops.values()];
}

/** Haversine distance in km. */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Distance from point to line segment (lat/lon, returns km). */
function distanceToSegmentKm(
  lat: number,
  lon: number,
  segLat1: number,
  segLon1: number,
  segLat2: number,
  segLon2: number,
): number {
  // Project to local equirectangular approximation for short segments (< 500 km)
  const R = 6371.0088;
  const latMid = ((segLat1 + segLat2) / 2) * (Math.PI / 180);
  const x1 = segLon1 * (Math.PI / 180) * Math.cos(latMid);
  const y1 = segLat1 * (Math.PI / 180);
  const x2 = segLon2 * (Math.PI / 180) * Math.cos(latMid);
  const y2 = segLat2 * (Math.PI / 180);
  const x = lon * (Math.PI / 180) * Math.cos(latMid);
  const y = lat * (Math.PI / 180);

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return haversineKm(lat, lon, segLat1, segLon1);

  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const dLat = (projY - y) * (180 / Math.PI);
  const dLon = ((projX - x) / Math.cos(latMid)) * (180 / Math.PI);
  return haversineKm(lat, lon, lat + dLat, lon + dLon);
}

/** Find nearest stop and segment from route GeoJSON. */
export function findNearestRouteContext(
  lat: number,
  lon: number,
  route: FeatureCollection<Geometry, GeoJsonProperties> | null | undefined,
): {
  nearestStop: { id: string; name: string; lat: number; lon: number; distanceKm: number } | null;
  nearestSegment: { from: string; to: string; distanceKm: number } | null;
} {
  const stops = extractExpeditionStops(route);
  let nearestStop: {
    id: string;
    name: string;
    lat: number;
    lon: number;
    distanceKm: number;
  } | null = null;
  let minStopDist = Infinity;

  for (const stop of stops) {
    const d = haversineKm(lat, lon, stop.lat, stop.lon);
    if (d < minStopDist) {
      minStopDist = d;
      nearestStop = { ...stop, distanceKm: d };
    }
  }

  // Find nearest maritime segment
  let nearestSegment: { from: string; to: string; distanceKm: number } | null = null;
  let minSegDist = Infinity;

  if (route && Array.isArray(route.features)) {
    for (const feature of route.features) {
      const props = feature.properties ?? {};
      if (props["type"] !== "maritime") continue;
      const geom = feature.geometry;
      if (!geom || geom.type !== "LineString") continue;
      const coords = geom.coordinates;
      if (!Array.isArray(coords)) continue;
      const fromName = String(props["from"] ?? "").split(" (")[0] ?? "";
      const toName = String(props["to"] ?? "").split(" (")[0] ?? "";
      const fromId = expeditionStopId(fromName);
      const toId = expeditionStopId(toName);

      for (let i = 0; i < coords.length - 1; i++) {
        const coord1 = coords[i];
        const coord2 = coords[i + 1];
        if (
          !Array.isArray(coord1) ||
          !Array.isArray(coord2) ||
          coord1.length < 2 ||
          coord2.length < 2
        )
          continue;
        const lon1 = coord1[0] as number;
        const lat1 = coord1[1] as number;
        const lon2 = coord2[0] as number;
        const lat2 = coord2[1] as number;
        if (
          !Number.isFinite(lon1) ||
          !Number.isFinite(lat1) ||
          !Number.isFinite(lon2) ||
          !Number.isFinite(lat2)
        )
          continue;
        const d = distanceToSegmentKm(lat, lon, lat1, lon1, lat2, lon2);
        if (d < minSegDist) {
          minSegDist = d;
          nearestSegment = { from: fromId, to: toId, distanceKm: d };
        }
      }
    }
  }

  return { nearestStop, nearestSegment };
}

/** ---------------------------------------------------------------------------
 * COASTAL REGIME DETECTION
 * --------------------------------------------------------------------------- */

/** Open ocean bboxes (used for true open ocean detection before latitude fallback). */
const OPEN_OCEAN_BBOXES: readonly Bbox[] = [
  [-130, -5, -110, 5], // Central Pacific (equatorial) - true open ocean
  [-180, -60, -100, -30], // South Pacific (open ocean)
  [100, -60, 130, -30], // South Indian Ocean (open ocean)
];

const REGIME_BBOXES: ReadonlyArray<{ regime: CoastalRegime; bboxes: readonly Bbox[] }> = [
  {
    regime: "open_ocean",
    bboxes: OPEN_OCEAN_BBOXES,
  },
  {
    regime: "river_estuary",
    bboxes: [
      // Major estuarine systems (representative) - checked FIRST for priority
      [-77, 36, -75, 40], // Chesapeake Bay
      [-74.5, 40.3, -73.5, 41.2], // Hudson/Raritan (NYC)
      [-66.5, 17.9, -65.5, 18.6], // San Juan Bay, PR (tighter - excludes BVI)
      [-55, 5, -50, 10], // Oyapock / Maroni (Guyana/Suriname/French Guiana) - includes Cayenne
      [-53, 4.5, -51, 6], // Amazon (approximate mouth region)
      [100, 0, 110, 10], // Mekong (approx)
      [120, 13, 122, 15], // Manila Bay
    ],
  },
  {
    regime: "tropical_tradewind_caribbean",
    bboxes: [
      [-100, 5, -55, 30], // Caribbean / Gulf of Mexico / Tropical NW Atlantic (excludes river_estuary bboxes)
      [-65, -5, -30, 15], // Equatorial Atlantic
    ],
  },
  {
    regime: "mediterranean",
    // Gibraltar is the Atlantic boundary. North of 42.2° and west of 0° is the Bay of Biscay.
    // East of 20° and north of 42.2° is the Black Sea, not the Mediterranean.
    bboxes: [
      [-5.6, 30, 36, 42.2],
      [0, 42.2, 20, 45.8],
    ],
  },
  {
    regime: "cold_nw_atlantic",
    bboxes: [
      [-75, 40, -50, 60], // NW Atlantic (Nova Scotia, Newfoundland, Gulf of Maine)
      [-60, 46, -50, 52], // Gulf of St. Lawrence
    ],
  },
  {
    regime: "indo_pacific_reef_atoll",
    bboxes: [
      [30, -35, 100, 10], // Western Indian Ocean (Seychelles, Maldives, Chagos)
      [40, -25, 55, -10], // Mascarenes / Réunion / Mauritius
      [120, -10, 180, 30], // Coral Triangle / Western Pacific (Philippines, Indonesia, PNG, Palau, FSM, Marshalls)
      [150, -25, -150, 10], // Central Pacific atolls (Line Islands, Phoenix, Kiribati, Tuvalu)
      [-155, -28, -130, -10], // French Polynesia / Cook Islands / Australs (tighter)
    ],
  },
  {
    regime: "temperate_shelf",
    bboxes: [
      [-10, 43, 10, 52], // Bay of Biscay / Celtic Sea / English Channel
      [-5, 50, 10, 58], // North Sea
      [-125, 32, -114, 42], // US West Coast shelf
      [135, 30, 145, 45], // Japan shelf / East China Sea
    ],
  },
];

/** A place farther than this from the route is not given a coastal regime name. */
export const ROUTE_REGIME_MAX_KM = 100;

/** Determine coastal regime from lat/lon. A stop or segment hint limits the name to the route. */
export function detectCoastalRegime(
  lat: number,
  lon: number,
  nearestStop: { id: string; name: string; distanceKm?: number } | null = null,
  nearestSegment: { from: string; to: string; distanceKm?: number } | null = null,
): CoastalRegime {
  const hinted = nearestStop != null || nearestSegment != null;
  if (hinted) {
    const nearStop =
      typeof nearestStop?.distanceKm === "number" && nearestStop.distanceKm <= ROUTE_REGIME_MAX_KM;
    const nearSegment =
      typeof nearestSegment?.distanceKm === "number" &&
      nearestSegment.distanceKm <= ROUTE_REGIME_MAX_KM;
    if (!nearStop && !nearSegment) return "off_route";
  }

  for (const { regime, bboxes } of REGIME_BBOXES) {
    for (const [w, s, e, n] of bboxes) {
      const inLon = w <= e ? lon >= w && lon <= e : lon >= w || lon <= e;
      if (lat >= s && lat <= n && inLon) return regime;
    }
  }

  // If hinted (near the route) but no regional profile matches -> on_route_no_profile
  // Otherwise (no route hint) -> off_route
  return hinted ? "on_route_no_profile" : "off_route";
}

/** ---------------------------------------------------------------------------
 * DOMAIN FACTOR (coverage check)
 * --------------------------------------------------------------------------- */

/** Check if a point is inside any of the bboxes. */
function pointInBboxes(lat: number, lon: number, bboxes: readonly Bbox[]): boolean {
  for (const [w, s, e, n] of bboxes) {
    const inLon = w <= e ? lon >= w && lon <= e : lon >= w || lon <= e;
    if (lat >= s && lat <= n && inLon) return true;
  }
  return false;
}

/** Compute domain factor for an entry at a given location. */
export function computeDomainFactor(entry: AnyRelevanceEntry, lat: number, lon: number): number {
  const { scope, bboxes } = entry.coverage;
  if (pointInBboxes(lat, lon, bboxes)) return 1;
  return scope === "global" ? 0.75 : 0;
}

/** ---------------------------------------------------------------------------
 * REGIME POINTS (with seasonal modulation)
 * --------------------------------------------------------------------------- */

const SEASONAL_MODULATORS: ReadonlyArray<{
  regime: CoastalRegime;
  moduleId: ScienceModuleId;
  months: readonly number[];
  delta: number; // added to regimePoints (can be negative)
}> = [
  // Sargassum: peak Apr–Aug in Caribbean
  {
    regime: "tropical_tradewind_caribbean",
    moduleId: "sargassum",
    months: [4, 5, 6, 7, 8],
    delta: 5,
  },
  {
    regime: "tropical_tradewind_caribbean",
    moduleId: "sargassum",
    months: [11, 12, 1, 2, 3],
    delta: -10,
  },
  // SAL Dust: peak Jun–Aug
  { regime: "tropical_tradewind_caribbean", moduleId: "sal-dust", months: [6, 7, 8], delta: 5 },
  {
    regime: "tropical_tradewind_caribbean",
    moduleId: "sal-dust",
    months: [11, 12, 1, 2, 3, 4],
    delta: -10,
  },
  // Storm surge / cyclones: Jun–Nov in tropical Atlantic
  {
    regime: "tropical_tradewind_caribbean",
    moduleId: "storm-surge",
    months: [6, 7, 8, 9, 10, 11],
    delta: 5,
  },
  { regime: "mediterranean", moduleId: "storm-surge", months: [9, 10, 11, 12, 1], delta: 3 }, // Medicanes autumn/winter
  { regime: "river_estuary", moduleId: "storm-surge", months: [6, 7, 8, 9, 10, 11], delta: 5 }, // Hurricane season affects estuaries too
  { regime: "cold_nw_atlantic", moduleId: "storm-surge", months: [6, 7, 8, 9, 10, 11], delta: 5 },
  { regime: "temperate_shelf", moduleId: "storm-surge", months: [6, 7, 8, 9, 10, 11], delta: 3 },
  // MHW: summer months in each hemisphere
  { regime: "mediterranean", moduleId: "mhw", months: [6, 7, 8, 9], delta: 3 },
  { regime: "tropical_tradewind_caribbean", moduleId: "mhw", months: [8, 9, 10], delta: 3 },
  { regime: "indo_pacific_reef_atoll", moduleId: "mhw", months: [1, 2, 3, 4], delta: 3 },
  // Hypoxia: summer stratification
  { regime: "temperate_shelf", moduleId: "hypoxia", months: [6, 7, 8, 9], delta: 3 },
  { regime: "river_estuary", moduleId: "hypoxia", months: [6, 7, 8, 9], delta: 3 },
  // Saltwater intrusion: dry season / low flow
  { regime: "river_estuary", moduleId: "salt", months: [6, 7, 8, 9], delta: 3 },
  { regime: "mediterranean", moduleId: "salt", months: [6, 7, 8, 9], delta: 3 },
];

/** Compute regime points for an entry, with optional monthly modulation. */
export function computeRegimePoints(
  entry: AnyRelevanceEntry,
  regime: CoastalRegime,
  month?: number,
): number {
  let points = entry.regimeWeights[regime] ?? 0;

  if (month && isScienceModuleEntry(entry)) {
    for (const mod of SEASONAL_MODULATORS) {
      if (mod.regime === regime && mod.moduleId === entry.id && mod.months.includes(month)) {
        points = Math.max(0, Math.min(40, points + mod.delta));
        break; // Only one modulator per module/regime/month
      }
    }
  }

  return Math.max(0, Math.min(40, points));
}

/** ---------------------------------------------------------------------------
 * ROLE POINTS (opsView + vesselDraftM bonus)
 * --------------------------------------------------------------------------- */

export function computeRolePoints(
  entry: AnyRelevanceEntry,
  opsView: OpsViewId,
  vesselDraftM?: number,
): { points: number; bonusApplied: boolean } {
  // Land Safety Watch had no weights of its own, so every role contribution was 0.
  // It uses the Shore Watchroom weights: both are coastal-watch views.
  const roleView: OpsViewId =
    opsView === "land-watch" && entry.opsViewWeights["land-watch"] == null ? "shore" : opsView;
  let points = entry.opsViewWeights[roleView] ?? 0;
  let bonusApplied = false;

  if (vesselDraftM !== undefined && vesselDraftM >= 1.8 && entry.draftBonus) {
    const { appliesToViews, bonusPoints } = entry.draftBonus;
    if (appliesToViews.includes(opsView)) {
      points += bonusPoints;
      bonusApplied = true;
    }
  }

  return { points: Math.max(0, Math.min(40, points)), bonusApplied }; // Cap at 40 to be safe
}

/** ---------------------------------------------------------------------------
 * SIGNAL POINTS (from signalStates)
 * --------------------------------------------------------------------------- */

export function computeSignalPoints(
  entryId: string,
  signalStates:
    | Record<string, "measured" | "computed" | "pending" | "unknown" | "empty" | "unavailable">
    | undefined,
): number {
  if (!signalStates) return 12; // Default: unknown/pending -> 12
  const state = signalStates[entryId];
  if (!state) return 12;
  switch (state) {
    case "measured":
    case "computed":
      return 25;
    case "pending":
    case "unknown":
      return 12;
    case "empty":
    case "unavailable":
    default:
      return 0;
  }
}

/** ---------------------------------------------------------------------------
 * REASON GENERATION (bilingual)
 * --------------------------------------------------------------------------- */

const REGIME_LABELS: Record<CoastalRegime, { en: string; fr: string }> = {
  river_estuary: { en: "River/estuary regime", fr: "Régime estuarien/fluvial" },
  temperate_shelf: { en: "Temperate shelf regime", fr: "Régime plateau tempéré" },
  mediterranean: { en: "Mediterranean regime", fr: "Régime méditerranéen" },
  tropical_tradewind_caribbean: { en: "Caribbean trade-wind regime", fr: "Régime alizés caraïbes" },
  cold_nw_atlantic: { en: "Cold NW Atlantic regime", fr: "Régime Atlantique NW froid" },
  indo_pacific_reef_atoll: {
    en: "Indo-Pacific reef/atoll regime",
    fr: "Régime récifs/atolls Indo-Pacifique",
  },
  open_ocean: { en: "Open ocean regime", fr: "Régime haute mer" },
  off_route: { en: "Off the expedition route", fr: "Hors de la route de l'expédition" },
  on_route_no_profile: { en: "On the route, no regional profile", fr: "Sur la route, sans profil régional" },
};

const OPSVIEW_LABELS: Record<OpsViewId, { en: string; fr: string }> = {
  science: { en: "Science view", fr: "Vue Science" },
  captain: { en: "Captain view", fr: "Vue Capitaine" },
  expedition: { en: "Expedition view", fr: "Vue Expédition" },
  shore: { en: "Shore Watchroom", fr: "PC Terre" },
  story: { en: "Story Mode", fr: "Carnet d'Étape" },
  portcall: { en: "Port Call view", fr: "Vue Escale" },
  "land-watch": { en: "Land Safety Watch", fr: "PC Sécurité Terre" },
};

export function generateReasons(
  entry: AnyRelevanceEntry,
  domainFactor: number,
  regime: CoastalRegime,
  opsView: OpsViewId,
  vesselDraftM: number | undefined,
  regimePoints: number,
  rolePoints: number,
  signalPoints: number,
  bonusApplied: boolean,
  signalWired: boolean,
): { en: string[]; fr: string[] } {
  const reasonsEn: string[] = [];
  const reasonsFr: string[] = [];

  // Domain / coverage. Region names only; raw boxes are not visitor text.
  if (domainFactor === 0) {
    if (entry.coverage.envelope) {
      reasonsEn.push("Outside usual coverage");
      reasonsFr.push("Hors couverture habituelle");
    } else if (entry.coverage.labelEn && entry.coverage.labelFr) {
      reasonsEn.push(`Out of coverage (${entry.coverage.labelEn})`);
      reasonsFr.push(`Hors couverture (${entry.coverage.labelFr})`);
    } else {
      reasonsEn.push("Out of coverage");
      reasonsFr.push("Hors couverture");
    }
  } else if (domainFactor === 1.0) {
    reasonsEn.push("In regional coverage");
    reasonsFr.push("Dans la couverture régionale");
  } else {
    reasonsEn.push("Global coverage (reduced weight)");
    reasonsFr.push("Couverture globale (poids réduit)");
  }

  // Regime affinity
  const regimeLabel = REGIME_LABELS[regime];
  if (regimePoints >= 30) {
    reasonsEn.push(`Strong affinity for ${regimeLabel.en}`);
    reasonsFr.push(`Forte affinité pour ${regimeLabel.fr}`);
  } else if (regimePoints >= 15) {
    reasonsEn.push(`Moderate affinity for ${regimeLabel.en}`);
    reasonsFr.push(`Affinité modérée pour ${regimeLabel.fr}`);
  } else if (regimePoints > 0) {
    reasonsEn.push(`Low affinity for ${regimeLabel.en}`);
    reasonsFr.push(`Faible affinité pour ${regimeLabel.fr}`);
  } else {
    reasonsEn.push(`No affinity for ${regimeLabel.en}`);
    reasonsFr.push(`Aucune affinité pour ${regimeLabel.fr}`);
  }

  // Operational view
  const viewLabel = OPSVIEW_LABELS[opsView];
  if (rolePoints >= 30) {
    reasonsEn.push(`High priority in ${viewLabel.en}`);
    reasonsFr.push(`Priorité haute en ${viewLabel.fr}`);
  } else if (rolePoints >= 20) {
    reasonsEn.push(`Relevant in ${viewLabel.en}`);
    reasonsFr.push(`Pertinent en ${viewLabel.fr}`);
  } else if (rolePoints > 0) {
    reasonsEn.push(`Low priority in ${viewLabel.en}`);
    reasonsFr.push(`Priorité faible en ${viewLabel.fr}`);
  }

  // Draft bonus
  if (bonusApplied) {
    reasonsEn.push(`Deep-draft bonus (vessel ≥ 1.8 m)`);
    reasonsFr.push(`Bonus tirant d'eau (navire ≥ 1,8 m)`);
  }

  // Signal line only for a module the caller actually wired to a live read.
  if (signalWired && signalPoints === 25) {
    reasonsEn.push("Measured or computed data loaded");
    reasonsFr.push("Données mesurées ou calculées chargées");
  } else if (signalWired && signalPoints === 12) {
    reasonsEn.push("Data pending or status unknown");
    reasonsFr.push("Données en attente ou statut inconnu");
  } else if (signalWired) {
    reasonsEn.push("No data available (empty/unavailable)");
    reasonsFr.push("Aucune donnée disponible (vide/indisponible)");
  }

  return { en: reasonsEn, fr: reasonsFr };
}

/** ---------------------------------------------------------------------------
 * MAIN RANKING FUNCTION
 * --------------------------------------------------------------------------- */

const DEFAULT_OPS_VIEW: OpsViewId = "science";

export function rankForJourneyContext(context: JourneyContext): JourneyRankingResult | null {
  const {
    lat,
    lon,
    stopId,
    placeType,
    month,
    opsView = DEFAULT_OPS_VIEW,
    vesselDraftM,
    signalStates,
    routeGeoJson,
  } = context;

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  // If route is not loaded yet, return null so the bar and badges stay hidden
  if (routeGeoJson == null) return null;

  // 1. Resolve nearest stop/segment from route
  const { nearestStop, nearestSegment } = findNearestRouteContext(lat, lon, routeGeoJson);
  const declaredStop = stopId
    ? extractExpeditionStops(routeGeoJson).find((stop) => stop.id === stopId)
    : undefined;
  const declaredKm = declaredStop
    ? haversineKm(lat, lon, declaredStop.lat, declaredStop.lon)
    : Infinity;
  const onRoute =
    (declaredKm <= ROUTE_REGIME_MAX_KM ||
      (nearestStop?.distanceKm ?? Infinity) <= ROUTE_REGIME_MAX_KM ||
      (nearestSegment?.distanceKm ?? Infinity) <= ROUTE_REGIME_MAX_KM);

  // 2. Name a regime only on the route. Coverage still uses the real coordinates.
  const regime = onRoute ? detectCoastalRegime(lat, lon, nearestStop, nearestSegment) : "off_route";

  // 3. Rank all modules
  const modules: RankedEntry<ScienceModuleId>[] = [];
  for (const id of getAllModuleIds()) {
    const entry = SCIENCE_MODULE_CATALOG.get(id);
    if (!entry) continue;

    const domainFactor = computeDomainFactor(entry, lat, lon);
    const regimePoints = computeRegimePoints(entry, regime, month);
    const { points: rolePoints, bonusApplied } = computeRolePoints(entry, opsView, vesselDraftM);
    const signalPoints = computeSignalPoints(id, signalStates);
    const signalWired =
      signalStates != null && Object.prototype.hasOwnProperty.call(signalStates, id);

    // Coverage score (regime + view) without domainFactor, used for tier threshold
    const coverageScore = regimePoints + rolePoints;
    // Base score with domainFactor, used for display score and sorting stability
    const baseRawScore = domainFactor * coverageScore;
    const baseScore = Math.max(0, Math.min(100, Math.round(baseRawScore)));
    // Full score with signal points, used for display order within tier
    const rawScore = domainFactor * (coverageScore + signalPoints);
    const score = Math.max(0, Math.min(100, Math.round(rawScore)));

    let tier: "out_of_domain" | "primary" | "contextual";
    if (domainFactor === 0) {
      tier = "out_of_domain";
    } else if (regime === "off_route") {
      // Off the route: use coverage for tier. Regional source in its coverage = primary.
      tier = domainFactor === 1.0 ? "primary" : "contextual";
    } else if (coverageScore >= 60) {
      tier = "primary";
    } else {
      tier = "contextual";
    }

    const reasons = generateReasons(
      entry,
      domainFactor,
      regime,
      opsView,
      vesselDraftM,
      regimePoints,
      rolePoints,
      signalPoints,
      bonusApplied,
      signalWired,
    );

    modules.push({
      id,
      labelEn: entry.labelEn,
      labelFr: entry.labelFr,
      domainFactor,
      regimePoints,
      rolePoints,
      signalPoints,
      score,
      tier,
      reasons,
      regime,
      opsView,
      draftBonusApplied: bonusApplied,
    });
  }

  // 4. Rank all sources
  const sources: RankedEntry<DataSourceId>[] = [];
  for (const id of getAllSourceIds()) {
    const entry = DATA_SOURCE_CATALOG.get(id);
    if (!entry) continue;

    const domainFactor = computeDomainFactor(entry, lat, lon);
    const regimePoints = computeRegimePoints(entry, regime, month);
    const { points: rolePoints, bonusApplied } = computeRolePoints(entry, opsView, vesselDraftM);
    const signalPoints = computeSignalPoints(id, signalStates);
    const signalWired =
      signalStates != null && Object.prototype.hasOwnProperty.call(signalStates, id);

    // Coverage score (regime + view) without domainFactor, used for tier threshold
    const coverageScore = regimePoints + rolePoints;
    // Base score with domainFactor, used for display score and sorting stability
    const baseRawScore = domainFactor * coverageScore;
    const baseScore = Math.max(0, Math.min(100, Math.round(baseRawScore)));
    // Full score with signal points, used for display order within tier
    const rawScore = domainFactor * (coverageScore + signalPoints);
    const score = Math.max(0, Math.min(100, Math.round(rawScore)));

    let tier: "out_of_domain" | "primary" | "contextual";
    if (domainFactor === 0) {
      tier = "out_of_domain";
    } else if (regime === "off_route") {
      // Off the route: use coverage for tier. Regional source in its coverage = primary.
      tier = domainFactor === 1.0 ? "primary" : "contextual";
    } else if (coverageScore >= 60) {
      tier = "primary";
    } else {
      tier = "contextual";
    }

    const reasons = generateReasons(
      entry,
      domainFactor,
      regime,
      opsView,
      vesselDraftM,
      regimePoints,
      rolePoints,
      signalPoints,
      bonusApplied,
      signalWired,
    );

    sources.push({
      id,
      labelEn: entry.labelEn,
      labelFr: entry.labelFr,
      domainFactor,
      regimePoints,
      rolePoints,
      signalPoints,
      score,
      tier,
      reasons,
      regime,
      opsView,
      draftBonusApplied: bonusApplied,
    });
  }

  // Sort: primary first, then contextual, then out_of_domain; within tier, by coverage, regime, view (stable, no signal)
  const tierOrder = { primary: 0, contextual: 1, out_of_domain: 2 };
  modules.sort(
    (a, b) =>
      tierOrder[a.tier] - tierOrder[b.tier] ||
      b.domainFactor - a.domainFactor ||
      b.regimePoints - a.regimePoints ||
      b.rolePoints - a.rolePoints ||
      String(a.id).localeCompare(String(b.id)),
  );
  sources.sort(
    (a, b) =>
      tierOrder[a.tier] - tierOrder[b.tier] ||
      b.domainFactor - a.domainFactor ||
      b.regimePoints - a.regimePoints ||
      b.rolePoints - a.rolePoints ||
      String(a.id).localeCompare(String(b.id)),
  );

  return {
    modules,
    sources,
    contextMeta: {
      regime,
      opsView,
      nearestStop,
      nearestSegment,
      vesselDraftM,
      month,
      stopId: stopId ?? null,
      placeType: placeType ?? null,
    },
  };
}

/** ---------------------------------------------------------------------------
 * CONVENIENCE: Rank only modules or only sources
 * --------------------------------------------------------------------------- */

export function rankModulesForJourney(context: JourneyContext): RankedEntry<ScienceModuleId>[] {
  return rankForJourneyContext(context)?.modules ?? [];
}

export function rankSourcesForJourney(context: JourneyContext): RankedEntry<DataSourceId>[] {
  return rankForJourneyContext(context)?.sources ?? [];
}
