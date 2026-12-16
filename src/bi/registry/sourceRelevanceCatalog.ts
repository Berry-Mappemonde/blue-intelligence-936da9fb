/**
 * Adaptive Journey Atlas — Source Relevance Catalog (Lot 1)
 *
 * Deterministic, typed catalogue covering the 13 science modules (from scienceModules.ts)
 * and the ledger/layer data sources. All weights, bboxes, and affinities are declared
 * explicitly so that the ranking engine in journeyRelevance.ts remains a pure function.
 *
 * Coverage describes where a source can be consulted. Availability still comes from the relay.
 */

import { EMODNET_EASTERN_CARIBBEAN, EMODNET_EUROPE } from "@/lib/bi-relay-policy";
import { PRESETS } from "@/lib/places";
import { AFAI_DOMAIN } from "@/lib/sargassum-afai";
import { NEAMTHM18_EXTENT } from "@/lib/tsunami-live";
import type { ScienceModuleId } from "./scienceModules.js";
import type { OpsViewId } from "./opsViews.js";

export type { ScienceModuleId } from "./scienceModules.js";
export type { OpsViewId } from "./opsViews.js";

/** Coastal regimes used by the Berry-Mappemonde expedition. */
export type CoastalRegime =
  | "river_estuary"
  | "temperate_shelf"
  | "mediterranean"
  | "tropical_tradewind_caribbean"
  | "cold_nw_atlantic"
  | "indo_pacific_reef_atoll"
  | "open_ocean"
  | "off_route"
  | "on_route_no_profile";

/** Data source identifiers (ledger + layer keys). */
export type DataSourceId =
  | "usgs-water"
  | "floodnet-nyc"
  | "cuahsi-hydroshare"
  | "earthscope"
  | "nasa-scix"
  | "nasa-aeronet-cams"
  | "noaa-aoml-afai"
  | "noaa-dart-slab2"
  | "neamthm18"
  | "copernicus-cmems-cdse"
  | "emodnet-bathy"
  | "etopo-2022"
  | "open-meteo-marine"
  | "osm-overpass"
  | "obis-mpa"
  | "cbp-poe"
  | "v3-harbour-offices";

/** Bounding box: [west, south, east, north] in decimal degrees (WGS84). */
export type Bbox = [number, number, number, number];

/** Coverage descriptor for a source or module. */
export interface CoverageDef {
  /** Global sources fall back to 0.75 outside regional extents. Regional-only sources fall back to 0. */
  scope: "global" | "regional";
  /** Query or catalog extents with full regional weight. */
  bboxes: readonly Bbox[];
  /** Visitor name of the extent. Raw boxes are not shown. */
  labelEn?: string;
  labelFr?: string;
  /** Relevance envelope: the visitor text says "outside usual coverage", not a hard gap. */
  envelope?: boolean;
}

/** Affinity weights per coastal regime (0–40). */
export type RegimeWeights = Partial<Record<CoastalRegime, number>>;

/** Affinity weights per operational view (0–35). */
export type OpsViewWeights = Partial<Record<OpsViewId, number>>;

/** Bonus for deep-draft vessels (vesselDraftM >= 1.8) on bathymetric/wave/port-access sources. */
export interface DraftBonusDef {
  /** Minimum draft in metres to trigger the bonus. */
  minDraftM: number;
  /** Extra points added to rolePoints when the bonus applies. */
  bonusPoints: number;
  /** Operational views where the bonus is meaningful. */
  appliesToViews: readonly OpsViewId[];
}

/** Complete relevance entry for a science module or data source. */
export interface RelevanceEntry<TId extends string> {
  id: TId;
  /** Human-readable label (used in reasons). */
  labelEn: string;
  labelFr: string;
  /** Geographic coverage. */
  coverage: CoverageDef;
  /** Regime affinities (0–40). Missing keys = 0. */
  regimeWeights: RegimeWeights;
  /** Operational view affinities (0–35). Missing keys = 0. */
  opsViewWeights: OpsViewWeights;
  /** Optional draft bonus for bathymetric/wave/port-access sources. */
  draftBonus?: DraftBonusDef;
  /** For modules: which data sources primarily feed them (informational). */
  primarySources?: readonly DataSourceId[];
  /** For sources: which modules they primarily feed (informational). */
  feedsModules?: readonly ScienceModuleId[];
}

/** Union of all catalogue entries (modules + sources). */
export type AnyRelevanceEntry = RelevanceEntry<ScienceModuleId> | RelevanceEntry<DataSourceId>;

/** Helper to create a regional coverage with one or more bboxes. */
function regional(labelEn: string, labelFr: string, ...bboxes: Bbox[]): CoverageDef {
  return { scope: "regional", bboxes, labelEn, labelFr };
}

/** Helper to create a global coverage. */
function globalCoverage(...bboxes: Bbox[]): CoverageDef {
  return { scope: "global", bboxes };
}

const AFAI_COVERAGE = regional("NOAA AOML AFAI domain", "Domaine AFAI NOAA AOML", [
  AFAI_DOMAIN.lonMin,
  AFAI_DOMAIN.latMin,
  AFAI_DOMAIN.lonMax,
  AFAI_DOMAIN.latMax,
]);
const FLOODNET_COVERAGE = regional("New York / FloodNet", "New York / FloodNet", PRESETS.nyc.bbox);
// USGS publishes monitoring sites across US jurisdictions. The relay can query any
// valid window, so these are relevance envelopes and do not guarantee a station.
const USGS_WATER_COVERAGE: CoverageDef = {
  scope: "regional",
  envelope: true,
  labelEn: "USGS water sites",
  labelFr: "Sites hydrologiques USGS",
  bboxes: [
    [-125, 24, -66, 50], // Contiguous US
    PRESETS["pr-usvi"].bbox,
    [-161, 18, -154, 23], // Main Hawaiian islands
    [172, 51, -129, 72], // Alaska, including the Aleutians across the antimeridian
  ],
};
const EMODNET_COVERAGE = regional(
  "EMODnet Europe and eastern Caribbean",
  "EMODnet Europe et Caraïbe orientale",
  ...[EMODNET_EUROPE, EMODNET_EASTERN_CARIBBEAN].map(({ lonMin, latMin, lonMax, latMax }): Bbox => [
    lonMin,
    latMin,
    lonMax,
    latMax,
  ]),
);

/**
 * State extents of the plotted CBP ports (first-seen order in the committed list).
 * Constants keep the port catalogue out of the journey-relevance chunk.
 */
export const CBP_STATE_BOUNDS: readonly Bbox[] = [
  [-67.16458333333334, 17.9521922606916, -65.6311111, 18.45894444444445],
  [-64.9258056, 17.7133, -64.69838888888889, 18.34830093383789],
  [-78.87837205890786, 40.69, -73.44652665437842, 44.991441537204814],
];

/** ---------------------------------------------------------------------------
 * SCIENCE MODULE ENTRIES (13 modules from scienceModules.ts, order-preserving)
 * --------------------------------------------------------------------------- */

const SCIENCE_MODULE_ENTRIES: readonly RelevanceEntry<ScienceModuleId>[] = [
  {
    id: "coords",
    labelEn: "Coordinates",
    labelFr: "Coordonnées",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 40,
      mediterranean: 40,
      tropical_tradewind_caribbean: 40,
      cold_nw_atlantic: 40,
      indo_pacific_reef_atoll: 40,
      open_ocean: 40,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 35,
      shore: 35,
      story: 30,
      portcall: 35,
    },
    primarySources: [],
  },
  {
    id: "depth",
    labelEn: "Approach depth",
    labelFr: "Profondeur d'approche",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 35,
      temperate_shelf: 38,
      mediterranean: 35,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 38,
      indo_pacific_reef_atoll: 35,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 30,
      captain: 35,
      expedition: 30,
      shore: 25,
      story: 20,
      portcall: 35,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    primarySources: ["emodnet-bathy", "etopo-2022", "copernicus-cmems-cdse", "noaa-dart-slab2"],
  },
  {
    id: "climatology",
    labelEn: "Climatology",
    labelFr: "Climatologie",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 35,
      mediterranean: 35,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 35,
      open_ocean: 30,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 30,
      shore: 30,
      story: 25,
      portcall: 20,
    },
    primarySources: ["copernicus-cmems-cdse", "open-meteo-marine", "nasa-aeronet-cams"],
  },
  {
    id: "mhw",
    labelEn: "Marine heatwaves & DHW",
    labelFr: "Canicules marines et DHW",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 20,
      temperate_shelf: 35,
      mediterranean: 38,
      tropical_tradewind_caribbean: 38,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 40,
      open_ocean: 30,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 30,
      shore: 25,
      story: 20,
      portcall: 15,
    },
    primarySources: ["copernicus-cmems-cdse", "nasa-aeronet-cams", "noaa-aoml-afai"],
  },
  {
    id: "water",
    labelEn: "USGS water",
    labelFr: "Eau USGS",
    coverage: USGS_WATER_COVERAGE,
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 10,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 5,
      open_ocean: 0,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 30,
      story: 20,
      portcall: 15,
    },
    primarySources: ["usgs-water"],
  },
  {
    id: "salt",
    labelEn: "Saltwater intrusion",
    labelFr: "Intrusion saline",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 38,
      temperate_shelf: 25,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 20,
      open_ocean: 5,
    },
    opsViewWeights: {
      science: 30,
      captain: 20,
      expedition: 25,
      shore: 25,
      story: 15,
      portcall: 15,
    },
    primarySources: ["usgs-water", "copernicus-cmems-cdse"],
  },
  {
    id: "hypoxia",
    labelEn: "Coastal hypoxia",
    labelFr: "Hypoxie côtière",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 35,
      temperate_shelf: 35,
      mediterranean: 25,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 20,
      open_ocean: 10,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 25,
      shore: 25,
      story: 15,
      portcall: 10,
    },
    primarySources: ["usgs-water", "copernicus-cmems-cdse", "cuahsi-hydroshare"],
  },
  {
    id: "sediment",
    labelEn: "Sediment budget",
    labelFr: "Bilan sédimentaire",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 25,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 10,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 20,
      story: 15,
      portcall: 20,
    },
    primarySources: ["usgs-water", "copernicus-cmems-cdse", "nasa-scix", "cuahsi-hydroshare"],
  },
  {
    id: "seismic",
    labelEn: "Seismic & GNSS",
    labelFr: "Sismicité et GNSS",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 15,
      temperate_shelf: 35,
      mediterranean: 30,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 35,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 35,
      shore: 30,
      story: 25,
      portcall: 20,
    },
    primarySources: ["earthscope", "noaa-dart-slab2"],
  },
  {
    id: "tsunami",
    labelEn: "Tsunami hazard screening",
    labelFr: "Criblage de l'aléa tsunami",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 10,
      temperate_shelf: 30,
      mediterranean: 38,
      tropical_tradewind_caribbean: 38,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 40,
      open_ocean: 35,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 30,
      shore: 35,
      story: 25,
      portcall: 30,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    primarySources: ["noaa-dart-slab2", "neamthm18", "copernicus-cmems-cdse"],
  },
  {
    id: "m1",
    labelEn: "Compound coastal flooding",
    labelFr: "Submersion côtière composée",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 35,
      mediterranean: 30,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 25,
      open_ocean: 5,
    },
    opsViewWeights: {
      science: 35,
      captain: 30,
      expedition: 25,
      shore: 30,
      story: 20,
      portcall: 25,
    },
    primarySources: ["usgs-water", "floodnet-nyc", "copernicus-cmems-cdse", "open-meteo-marine"],
  },
  {
    id: "storm-surge",
    labelEn: "Storm surge & cyclonic setup",
    labelFr: "Surcote et setup cyclonique",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 35,
      mediterranean: 25,
      tropical_tradewind_caribbean: 40,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 35,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 30,
      shore: 30,
      story: 20,
      portcall: 25,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    primarySources: ["copernicus-cmems-cdse", "open-meteo-marine", "noaa-dart-slab2"],
  },
  {
    id: "sargassum",
    labelEn: "Sargassum drift",
    labelFr: "Dérive des sargasses",
    coverage: AFAI_COVERAGE,
    regimeWeights: {
      river_estuary: 10,
      temperate_shelf: 10,
      mediterranean: 5,
      tropical_tradewind_caribbean: 40,
      cold_nw_atlantic: 15,
      indo_pacific_reef_atoll: 5,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 30,
      shore: 25,
      story: 25,
      portcall: 20,
    },
    primarySources: ["noaa-aoml-afai", "nasa-scix", "copernicus-cmems-cdse"],
  },
  {
    id: "sal-dust",
    labelEn: "Saharan dust (SAL)",
    labelFr: "Poussière saharienne (SAL)",
    // CAMS queries use its global domain. SAL affinity is weighted by regime and season.
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 5,
      temperate_shelf: 15,
      mediterranean: 20,
      tropical_tradewind_caribbean: 40,
      cold_nw_atlantic: 15,
      indo_pacific_reef_atoll: 5,
      open_ocean: 30,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 20,
      story: 20,
      portcall: 15,
    },
    primarySources: ["nasa-aeronet-cams", "nasa-scix", "copernicus-cmems-cdse"],
  },
  {
    id: "m11",
    labelEn: "Port resilience",
    labelFr: "Résilience portuaire",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 30,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 30,
      open_ocean: 10,
    },
    opsViewWeights: {
      science: 25,
      captain: 35,
      expedition: 30,
      shore: 25,
      story: 20,
      portcall: 35,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    primarySources: ["v3-harbour-offices", "osm-overpass", "copernicus-cmems-cdse"],
  },
  {
    id: "m6",
    labelEn: "Multi-hazard synthesis",
    labelFr: "Synthèse multi-aléas",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 35,
      temperate_shelf: 35,
      mediterranean: 35,
      tropical_tradewind_caribbean: 38,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 35,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 35,
      captain: 30,
      expedition: 35,
      shore: 35,
      story: 30,
      portcall: 30,
    },
    primarySources: [
      "usgs-water",
      "copernicus-cmems-cdse",
      "noaa-dart-slab2",
      "earthscope",
      "floodnet-nyc",
    ],
  },
  {
    id: "floods",
    labelEn: "Floods (FloodNet)",
    labelFr: "Inondations (FloodNet)",
    coverage: FLOODNET_COVERAGE,
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 5,
      tropical_tradewind_caribbean: 5,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 5,
      open_ocean: 0,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 20,
      shore: 30,
      story: 25,
      portcall: 20,
    },
    primarySources: ["floodnet-nyc"],
  },
  {
    id: "plumes",
    labelEn: "River plumes, turbidity and HAB conditions",
    labelFr: "Panaches fluviaux, turbidité et conditions d'HAB",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 25,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 10,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 20,
      story: 15,
      portcall: 15,
    },
    primarySources: ["copernicus-cmems-cdse", "nasa-scix", "cuahsi-hydroshare", "usgs-water"],
  },
  {
    id: "datasets",
    labelEn: "Datasets",
    labelFr: "Jeux de données",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 25,
      mediterranean: 25,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 25,
      shore: 20,
      story: 20,
      portcall: 15,
    },
    primarySources: ["cuahsi-hydroshare", "nasa-scix", "osm-overpass", "obis-mpa"],
  },
  {
    id: "papers",
    labelEn: "Papers",
    labelFr: "Publications",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 25,
      mediterranean: 25,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 25,
      shore: 20,
      story: 30,
      portcall: 15,
    },
    primarySources: ["cuahsi-hydroshare", "nasa-scix"],
  },
  {
    id: "m12",
    labelEn: "FAIR data paper bundle",
    labelFr: "Paquet FAIR (article de données)",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 20,
      temperate_shelf: 20,
      mediterranean: 20,
      tropical_tradewind_caribbean: 20,
      cold_nw_atlantic: 20,
      indo_pacific_reef_atoll: 20,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 30,
      captain: 10,
      expedition: 20,
      shore: 15,
      story: 25,
      portcall: 10,
    },
    primarySources: ["cuahsi-hydroshare", "nasa-scix"],
  },
  {
    id: "exports",
    labelEn: "Exports & brief",
    labelFr: "Exports et résumé",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 30,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 30,
      open_ocean: 30,
    },
    opsViewWeights: {
      science: 30,
      captain: 30,
      expedition: 35,
      shore: 30,
      story: 35,
      portcall: 30,
    },
    primarySources: [],
  },
] as const;

/** ---------------------------------------------------------------------------
 * DATA SOURCE ENTRIES (ledger + layer sources)
 * --------------------------------------------------------------------------- */

const DATA_SOURCE_ENTRIES: readonly RelevanceEntry<DataSourceId>[] = [
  {
    id: "usgs-water",
    labelEn: "USGS Water Services (NWIS)",
    labelFr: "USGS Water Services (NWIS)",
    coverage: USGS_WATER_COVERAGE,
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 5,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 5,
      open_ocean: 0,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 30,
      story: 20,
      portcall: 15,
    },
    feedsModules: ["water", "salt", "hypoxia", "sediment", "m1", "m6"],
  },
  {
    id: "floodnet-nyc",
    labelEn: "FloodNet NYC",
    labelFr: "FloodNet NYC",
    coverage: FLOODNET_COVERAGE,
    regimeWeights: {
      river_estuary: 40,
      temperate_shelf: 30,
      mediterranean: 0,
      tropical_tradewind_caribbean: 0,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 0,
      open_ocean: 0,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 20,
      shore: 30,
      story: 25,
      portcall: 20,
    },
    feedsModules: ["floods", "m1", "m6"],
  },
  {
    id: "cuahsi-hydroshare",
    labelEn: "CUAHSI HydroShare",
    labelFr: "CUAHSI HydroShare",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 25,
      mediterranean: 25,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 25,
      shore: 20,
      story: 25,
      portcall: 10,
    },
    feedsModules: ["datasets", "papers", "m12", "hypoxia", "sediment", "plumes"],
  },
  {
    id: "earthscope",
    labelEn: "EarthScope / GAGE / SAGE",
    labelFr: "EarthScope / GAGE / SAGE",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 10,
      temperate_shelf: 20,
      mediterranean: 30,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 20,
      indo_pacific_reef_atoll: 35,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 30,
      shore: 30,
      story: 25,
      portcall: 20,
    },
    feedsModules: ["seismic", "m6", "tsunami"],
  },
  {
    id: "nasa-scix",
    labelEn: "NASA SciX / Earthdata",
    labelFr: "NASA SciX / Earthdata",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 30,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 30,
      open_ocean: 25,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 25,
      shore: 20,
      story: 30,
      portcall: 10,
    },
    feedsModules: ["datasets", "papers", "m12", "sargassum", "sal-dust", "plumes", "sediment"],
  },
  {
    id: "nasa-aeronet-cams",
    labelEn: "NASA AERONET / CAMS",
    labelFr: "NASA AERONET / CAMS",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 20,
      temperate_shelf: 25,
      mediterranean: 30,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 20,
      indo_pacific_reef_atoll: 25,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 20,
      expedition: 25,
      shore: 25,
      story: 20,
      portcall: 15,
    },
    feedsModules: ["climatology", "mhw", "sal-dust", "storm-surge"],
  },
  {
    id: "noaa-aoml-afai",
    labelEn: "NOAA AOML AFAI (Sargassum)",
    labelFr: "NOAA AOML AFAI (Sargasses)",
    coverage: AFAI_COVERAGE,
    regimeWeights: {
      river_estuary: 5,
      temperate_shelf: 5,
      mediterranean: 0,
      tropical_tradewind_caribbean: 40,
      cold_nw_atlantic: 10,
      indo_pacific_reef_atoll: 0,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 25,
      expedition: 30,
      shore: 25,
      story: 25,
      portcall: 20,
    },
    feedsModules: ["sargassum", "m6"],
  },
  {
    id: "noaa-dart-slab2",
    labelEn: "NOAA DART / SLAB2",
    labelFr: "NOAA DART / SLAB2",
    // DART is queried worldwide. The regional extent is from public/data/slab2/car_slab2.json.
    coverage: globalCoverage([-70.95, 10.1, -57.45, 20.1]),
    regimeWeights: {
      river_estuary: 10,
      temperate_shelf: 30,
      mediterranean: 35,
      tropical_tradewind_caribbean: 38,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 40,
      open_ocean: 35,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 30,
      shore: 35,
      story: 25,
      portcall: 30,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    feedsModules: ["depth", "seismic", "tsunami", "storm-surge", "m6"],
  },
  {
    id: "neamthm18",
    labelEn: "NEAMTHM18 (NE Atlantic & Med tsunami)",
    labelFr: "NEAMTHM18 (Tsunami Atlantique NE + Méditerranée)",
    coverage: regional(
      "Northeast Atlantic and Mediterranean",
      "Atlantique nord-est et Méditerranée",
      [
        NEAMTHM18_EXTENT.minLon,
        NEAMTHM18_EXTENT.minLat,
        NEAMTHM18_EXTENT.maxLon,
        NEAMTHM18_EXTENT.maxLat,
      ],
    ),
    regimeWeights: {
      river_estuary: 5,
      temperate_shelf: 30,
      mediterranean: 40,
      tropical_tradewind_caribbean: 0,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 0,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 30,
      expedition: 25,
      shore: 35,
      story: 20,
      portcall: 25,
    },
    feedsModules: ["tsunami", "m6"],
  },
  {
    id: "copernicus-cmems-cdse",
    labelEn: "Copernicus Marine (CMEMS/CDSE)",
    labelFr: "Copernicus Marine (CMEMS/CDSE)",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 38,
      mediterranean: 38,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 38,
      indo_pacific_reef_atoll: 35,
      open_ocean: 35,
    },
    opsViewWeights: {
      science: 35,
      captain: 30,
      expedition: 30,
      shore: 30,
      story: 25,
      portcall: 25,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    feedsModules: [
      "depth",
      "climatology",
      "mhw",
      "salt",
      "hypoxia",
      "sediment",
      "tsunami",
      "m1",
      "storm-surge",
      "plumes",
      "m6",
      "m11",
    ],
  },
  {
    id: "emodnet-bathy",
    labelEn: "EMODnet Bathymetry",
    labelFr: "EMODnet Bathymétrie",
    coverage: EMODNET_COVERAGE,
    regimeWeights: {
      river_estuary: 35,
      temperate_shelf: 40,
      mediterranean: 38,
      tropical_tradewind_caribbean: 5,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 5,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 30,
      shore: 25,
      story: 20,
      portcall: 30,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    feedsModules: ["depth", "m11"],
  },
  {
    id: "etopo-2022",
    labelEn: "ETOPO 2022 (NOAA)",
    labelFr: "ETOPO 2022 (NOAA)",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 30,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 30,
      open_ocean: 35,
    },
    opsViewWeights: {
      science: 30,
      captain: 30,
      expedition: 25,
      shore: 25,
      story: 20,
      portcall: 25,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 3, appliesToViews: ["captain", "portcall"] },
    feedsModules: ["depth", "tsunami", "storm-surge"],
  },
  {
    id: "open-meteo-marine",
    labelEn: "Open-Meteo Marine",
    labelFr: "Open-Meteo Marine",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 35,
      mediterranean: 35,
      tropical_tradewind_caribbean: 35,
      cold_nw_atlantic: 35,
      indo_pacific_reef_atoll: 35,
      open_ocean: 35,
    },
    opsViewWeights: {
      science: 35,
      captain: 30,
      expedition: 30,
      shore: 30,
      story: 25,
      portcall: 25,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 3, appliesToViews: ["captain", "portcall"] },
    feedsModules: ["climatology", "mhw", "m1", "storm-surge", "m6"],
  },
  {
    id: "osm-overpass",
    labelEn: "OSM Overpass API",
    labelFr: "OSM Overpass API",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 25,
      temperate_shelf: 25,
      mediterranean: 25,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 25,
      indo_pacific_reef_atoll: 25,
      open_ocean: 15,
    },
    opsViewWeights: {
      science: 30,
      captain: 25,
      expedition: 25,
      shore: 20,
      story: 20,
      portcall: 30,
    },
    feedsModules: ["datasets", "m11", "exports"],
  },
  {
    id: "obis-mpa",
    labelEn: "OBIS / MPAs",
    labelFr: "OBIS / AMP",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 15,
      temperate_shelf: 25,
      mediterranean: 25,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 20,
      indo_pacific_reef_atoll: 35,
      open_ocean: 20,
    },
    opsViewWeights: {
      science: 35,
      captain: 15,
      expedition: 30,
      shore: 20,
      story: 25,
      portcall: 10,
    },
    feedsModules: ["datasets", "papers", "m12"],
  },
  {
    id: "cbp-poe",
    labelEn: "CBP ports of entry",
    labelFr: "Ports d’entrée du CBP",
    coverage: regional("CBP ports of entry", "Ports d'entrée du CBP", ...CBP_STATE_BOUNDS),
    regimeWeights: {
      river_estuary: 38,
      temperate_shelf: 30,
      mediterranean: 5,
      tropical_tradewind_caribbean: 25,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 5,
      open_ocean: 5,
    },
    opsViewWeights: {
      science: 30,
      captain: 30,
      expedition: 25,
      shore: 25,
      story: 20,
      portcall: 35,
    },
    feedsModules: ["exports", "m11", "water", "m1"],
  },
  {
    id: "v3-harbour-offices",
    labelEn: "v3 Harbour Offices (Capitaineries)",
    labelFr: "v3 Capitaineries",
    coverage: globalCoverage(),
    regimeWeights: {
      river_estuary: 30,
      temperate_shelf: 40,
      mediterranean: 30,
      tropical_tradewind_caribbean: 30,
      cold_nw_atlantic: 30,
      indo_pacific_reef_atoll: 30,
      open_ocean: 10,
    },
    opsViewWeights: {
      science: 35,
      captain: 35,
      expedition: 35,
      shore: 25,
      story: 20,
      portcall: 35,
    },
    draftBonus: { minDraftM: 1.8, bonusPoints: 5, appliesToViews: ["captain", "portcall"] },
    feedsModules: ["exports", "m11", "depth"],
  },
] as const;

/** ---------------------------------------------------------------------------
 * EXPORTS
 * --------------------------------------------------------------------------- */

export const SCIENCE_MODULE_CATALOG: ReadonlyMap<
  ScienceModuleId,
  RelevanceEntry<ScienceModuleId>
> = new Map(SCIENCE_MODULE_ENTRIES.map((e) => [e.id, e]));

export const DATA_SOURCE_CATALOG: ReadonlyMap<DataSourceId, RelevanceEntry<DataSourceId>> = new Map(
  DATA_SOURCE_ENTRIES.map((e) => [e.id, e]),
);

/** All catalogue entries combined (modules first, then sources). */
export const FULL_CATALOG: ReadonlyMap<string, AnyRelevanceEntry> = new Map<
  string,
  AnyRelevanceEntry
>([
  ...SCIENCE_MODULE_ENTRIES.map((e) => [e.id, e] as [string, AnyRelevanceEntry]),
  ...DATA_SOURCE_ENTRIES.map((e) => [e.id, e] as [string, AnyRelevanceEntry]),
]);

/** Type guard to distinguish modules from sources. */
export function isScienceModuleEntry(
  entry: AnyRelevanceEntry,
): entry is RelevanceEntry<ScienceModuleId> {
  return SCIENCE_MODULE_CATALOG.has(entry.id as ScienceModuleId);
}

export function isDataSourceEntry(entry: AnyRelevanceEntry): entry is RelevanceEntry<DataSourceId> {
  return DATA_SOURCE_CATALOG.has(entry.id as DataSourceId);
}

/** Retrieve a module entry by ID (undefined if not found). */
export function getModuleEntry(id: ScienceModuleId): RelevanceEntry<ScienceModuleId> | undefined {
  return SCIENCE_MODULE_CATALOG.get(id);
}

/** Retrieve a source entry by ID (undefined if not found). */
export function getSourceEntry(id: DataSourceId): RelevanceEntry<DataSourceId> | undefined {
  return DATA_SOURCE_CATALOG.get(id);
}

/** Get all module IDs in catalogue order. */
export function getAllModuleIds(): readonly ScienceModuleId[] {
  return SCIENCE_MODULE_ENTRIES.map((e) => e.id);
}

/** Get all source IDs in catalogue order. */
export function getAllSourceIds(): readonly DataSourceId[] {
  return DATA_SOURCE_ENTRIES.map((e) => e.id);
}
