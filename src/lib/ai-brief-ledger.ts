// Builds a place ledger from same-origin relay JSON. No network and no secrets.
import {
  observationFreshness,
  selectWaterSites,
  mapObservation,
  waterBbox,
  WATER_PARAMETERS,
  type UsFeature,
  type WaterObservation,
} from "./usgs-water";
import { containsPoint, PRESETS, type Place } from "./places";
import { sanitizePlaceKeyword } from "./scix";
import { buildTsunamiFacts, tsunamiRelayPaths, type TsunamiBodies } from "./tsunami-ledger";
import { getTsunamiPanelState } from "./tsunami-export-state";
import {
  GENERIC_FACT_CAP,
  TSUNAMI_FACT_CAP,
  LEDGER_SCHEMA,
  labelFrFor,
  normalizeFactValue,
  type FactUnit,
  type LedgerFact,
  type PlaceLedger,
  type SourceId,
  type UntrustedText,
  FACT_UNITS,
} from "./ai-brief";

const WATER_FACT: Record<string, string> = {
  "00060": "fact:discharge",
  "00065": "fact:gage-height",
  "62620": "fact:tidal-elevation",
  "00010": "fact:water-temperature",
  "00095": "fact:conductance",
  "63680": "fact:turbidity",
  "00480": "fact:salinity",
};
const FRESH: Record<string, string> = { fresh: "fresh", stale: "stale", unknown: "unknown" };

export interface RelayBodies {
  depth?: unknown;
  climate?: unknown;
  water?: unknown;
  sites?: unknown;
  stations?: unknown;
  gnssSites?: unknown;
  gnssPositions?: unknown[];
  quakes30?: unknown;
  quakes365?: unknown;
  hydroshare?: unknown;
  scix?: unknown;
  fieldkit?: unknown;
  tsunami?: TsunamiBodies;
}

const FIELDKIT_STATION = 332;

export function fieldkitRelayPath(
  place: Pick<Place, "lat" | "lon">,
  preset: string,
): string | null {
  const covered = preset === "nyc" || containsPoint(PRESETS.nyc.bbox, place.lon, place.lat);
  return covered ? `/api/fieldkit?station=${FIELDKIT_STATION}` : null;
}

export function scixRelayPath(place: Pick<Place, "lat" | "lon" | "name">, preset: string): string {
  const keyword = sanitizePlaceKeyword(place.name);
  const fallback = preset === "nyc" ? "New York" : preset === "pr-usvi" ? "Puerto Rico" : "coast";
  const q = keyword.length >= 2 ? keyword : fallback;
  return `/api/scix?${new URLSearchParams({ preset: "world", q, lat: String(place.lat), lon: String(place.lon) })}`;
}

export function placeRelayPaths(
  place: Pick<Place, "lat" | "lon" | "name">,
  preset: string,
  month: number,
): string[] {
  const point = new URLSearchParams({ lat: String(place.lat), lon: String(place.lon) });
  const bbox = waterBbox(place.lat, place.lon).join(",");
  const water = new URLSearchParams({
    collection: "latest-continuous",
    bbox,
    limit: "100",
    pages: "2",
    parameter_code: WATER_PARAMETERS.join(","),
  });
  const sites = new URLSearchParams({
    collection: "monitoring-locations",
    bbox,
    limit: "100",
    pages: "2",
  });
  const keyword =
    place.name
      .replace(/[^\p{L}\p{N} .,'()-]/gu, " ")
      .trim()
      .slice(0, 60) || "coast";
  const hydro =
    preset === "pr-usvi" || preset === "nyc"
      ? new URLSearchParams({ preset })
      : new URLSearchParams({
          preset: "world",
          q: keyword,
          lat: String(place.lat),
          lon: String(place.lon),
        });
  const safeMonth = Number.isInteger(month) && month >= 1 && month <= 12 ? String(month) : "1";
  const fieldkit = fieldkitRelayPath(place, preset);
  return [
    `/api/depth?${point}`,
    `/api/climatology/point?${point}&month=${safeMonth}`,
    `/api/usgs-proxy?${water}`,
    `/api/usgs-proxy?${sites}`,
    `/api/earthscope-stations?${point}`,
    `/api/gnss-relay?${point}`,
    `/api/usgs-quakes?${point}&days=30`,
    `/api/usgs-quakes?${point}&days=365`,
    `/api/hydroshare?${hydro}`,
    scixRelayPath(place, preset),
    ...(fieldkit ? [fieldkit] : []),
  ];
}

function record(value: unknown): Record<string, unknown> | null {
  return !!value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? normalizeFactValue(value) : null;
}
function featuresOf(value: unknown): UsFeature[] {
  const features = record(value)?.["features"];
  if (!Array.isArray(features)) return [];
  return features.flatMap((item) => {
    const feature = record(item);
    return feature && record(feature["properties"]) ? [feature as UsFeature] : [];
  });
}

export function buildLedger(
  place: Place,
  bodies: RelayBodies,
): { ledger: PlaceLedger; onLand: boolean | null } {
  const facts: LedgerFact[] = [];
  const untrustedText: UntrustedText[] = [];
  const ids = new Set<string>();
  const add = (fact: Omit<LedgerFact, "value"> & { value: number | null }) => {
    if (
      facts.length >= GENERIC_FACT_CAP ||
      ids.has(fact.id) ||
      (fact.unit && !(FACT_UNITS as readonly string[]).includes(fact.unit))
    )
      return;
    ids.add(fact.id);
    const labelFr = fact.labelFr?.trim() || labelFrFor(fact.label);
    facts.push(labelFr ? { ...fact, labelFr } : fact);
  };
  const addText = (id: string, sourceId: SourceId, text: string) => {
    const clean = text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
    if (!clean || untrustedText.length >= 8) return;
    untrustedText.push({ id, sourceId, role: "untrusted-data", text: clean });
  };
  add({
    id: "fact:latitude",
    sourceId: "place",
    label: "Exact latitude",
    value: normalizeFactValue(place.lat),
    unit: "deg",
    status: "observed",
  });
  add({
    id: "fact:longitude",
    sourceId: "place",
    label: "Exact longitude",
    value: normalizeFactValue(place.lon),
    unit: "deg",
    status: "observed",
  });

  const depth = record(bodies.depth);
  const onLand = typeof depth?.["on_land"] === "boolean" ? depth["on_land"] : null;
  if (onLand === false && num(depth?.["depth_m"]) !== null)
    add({
      id: "fact:depth",
      sourceId: "emodnet-bathymetry",
      label: "EMODnet depth",
      value: num(depth?.["depth_m"]),
      unit: "m",
      status: "observed",
    });
  else if (onLand === true)
    add({
      id: "fact:depth",
      sourceId: "emodnet-bathymetry",
      label: "EMODnet depth",
      value: null,
      unit: null,
      status: "on-land",
    });

  const climate = record(bodies.climate);
  const sampled = record(record(climate?.["relay"])?.["sampled"]);
  const sampleLat = num(sampled?.["lat"]);
  const sampleLon = num(sampled?.["lon"]);
  if (sampleLat !== null)
    add({
      id: "fact:sample-latitude",
      sourceId: "copernicus-marine",
      label: "Climatology sample latitude",
      value: sampleLat,
      unit: "deg",
      status: "observed",
    });
  if (sampleLon !== null)
    add({
      id: "fact:sample-longitude",
      sourceId: "copernicus-marine",
      label: "Climatology sample longitude",
      value: sampleLon,
      unit: "deg",
      status: "observed",
    });
  const wave = record(climate?.["wave"]);
  const wind = record(climate?.["wind_atlas"]);
  const current = record(climate?.["current"]);
  const cyclone = record(climate?.["cyclone"]);
  const most = record(wind?.["most_likely"]) ?? record(wind?.["vector_mean"]);
  addClimate(add, "fact:wave-hs-p50", "Wave height median", num(wave?.["hs_p50_m"]), "m");
  addClimate(add, "fact:wave-hs-p90", "Wave height high percentile", num(wave?.["hs_p90_m"]), "m");
  addClimate(add, "fact:wave-hs-mean", "Wave height mean", num(wave?.["hs_mean_m"]), "m");
  addClimate(add, "fact:wave-period", "Wave period", num(wave?.["period_s"]), "s");
  addClimate(add, "fact:wind-speed", "Wind speed", num(most?.["speed_knots"]), "kn");
  addClimate(
    add,
    "fact:current-speed",
    "Surface current speed",
    num(current?.["speed_knots"]),
    "kn",
  );
  addClimate(
    add,
    "fact:cyclone-tracks",
    "IBTrACS tracks in month",
    num(cyclone?.["tracks_in_month"]),
    null,
    "ibtracs-noaa-ncei",
  );

  const waterFeatures = featuresOf(bodies.water);
  const fetchedAt =
    typeof record(bodies.water)?.["fetchedAt"] === "string"
      ? String(record(bodies.water)?.["fetchedAt"])
      : new Date(0).toISOString();
  const selected = new Set(
    selectWaterSites(featuresOf(bodies.sites), waterFeatures, place.lat, place.lon).map(
      (site) => site.id,
    ),
  );
  const observations = waterFeatures
    .map((feature) => mapObservation(feature, fetchedAt))
    .filter(
      (item): item is WaterObservation & { value: number } =>
        !!item && item.value !== null && (selected.size === 0 || selected.has(item.siteId)),
    );
  const used = new Set<string>();
  for (const observation of observations) {
    if (facts.length >= GENERIC_FACT_CAP) break;
    const base = WATER_FACT[observation.parameter];
    if (!base) continue;
    let id = base;
    if (used.has(id)) id = `${base}-extra`;
    if (used.has(id)) continue;
    used.add(id);
    const names: Record<string, string> = {
      "00060": "Discharge",
      "00065": "Gage height",
      "62620": "Tidal elevation",
      "00010": "Water temperature",
      "00095": "Specific conductance",
      "63680": "Turbidity",
      "00480": "Salinity",
    };
    const label = `${names[observation.parameter] ?? "USGS water"}, ${FRESH[observationFreshness(observation.observedAt)] ?? "unknown"}`;
    const unit = observation.unit;
    if (!(FACT_UNITS as readonly string[]).includes(unit)) continue;
    add({
      id,
      sourceId: "usgs-water",
      label,
      value: normalizeFactValue(observation.value),
      unit: unit as FactUnit,
      status: observation.approval,
    });
  }

  const stations = record(bodies.stations);
  const nearest = Array.isArray(stations?.["stations"]) ? record(stations["stations"][0]) : null;
  const distance = num(nearest?.["distanceKm"]);
  if (distance !== null)
    add({
      id: "fact:station-distance",
      sourceId: "earthscope-fdsn",
      label: "Nearest EarthScope station distance",
      value: distance,
      unit: "km",
      status: "observed",
    });

  const positions = Array.isArray(bodies.gnssPositions) ? bodies.gnssPositions : [];
  const velocity = positions
    .map(record)
    .find((item) => num(record(item?.["velocity"])?.["mmPerYr"]) !== null);
  const fit = record(velocity?.["velocity"]);
  const rate = num(fit?.["mmPerYr"]);
  const sigma = num(fit?.["sigmaMmPerYr"]);
  if (rate !== null)
    add({
      id: "fact:gnss-velocity",
      sourceId: "unavco-gnss",
      label: "GNSS vertical velocity",
      value: rate,
      unit: "mm/yr",
      status: "linear-fit",
    });
  if (sigma !== null)
    add({
      id: "fact:gnss-sigma",
      sourceId: "unavco-gnss",
      label: "GNSS formal one-sigma",
      value: sigma,
      unit: "mm/yr",
      status: "linear-fit",
    });

  addQuakes(
    add,
    addText,
    bodies.quakes30,
    "fact:quakes-month",
    "text:quake-month",
    "USGS earthquakes in thirty days",
  );
  addQuakes(
    add,
    addText,
    bodies.quakes365,
    "fact:quakes-year",
    "text:quake-year",
    "USGS earthquakes in one year",
  );
  const monthEvents = eventsOf(bodies.quakes30);
  const largest = monthEvents.reduce<number | null>((best, event) => {
    const magnitude = num(event["magnitude"]);
    return magnitude === null ? best : best === null || magnitude > best ? magnitude : best;
  }, null);
  if (largest !== null)
    add({
      id: "fact:quake-magnitude",
      sourceId: "usgs-earthquake",
      label: "Largest USGS magnitude in thirty days",
      value: largest,
      unit: "M",
      status: "observed",
    });

  const hydro = record(bodies.hydroshare);
  const coverage = Array.isArray(hydro?.["items"]) ? hydro["items"].length : null;
  if (coverage !== null)
    add({
      id: "fact:hydroshare-coverage",
      sourceId: "hydroshare",
      label: "HydroShare resources with coverage",
      value: coverage,
      unit: null,
      status: "coverage",
    });
  for (const [index, item] of [
    ...(Array.isArray(hydro?.["items"]) ? hydro["items"] : []),
    ...(Array.isArray(hydro?.["regional"]) ? hydro["regional"] : []),
  ]
    .slice(0, 3)
    .entries()) {
    const title = record(item)?.["title"];
    if (typeof title === "string")
      addText(
        index === 0 ? "text:hydro-title" : `text:hydro-title-${"abc"[index]}`,
        "hydroshare",
        title,
      );
  }

  const scix = record(bodies.scix);
  const papers = Array.isArray(scix?.["papers"]) ? scix["papers"] : [];
  const matches = num(scix?.["numFound"]);
  if (matches !== null)
    add({
      id: "fact:scix-matches",
      sourceId: "scix",
      label: "SciX matches",
      value: matches,
      unit: null,
      status: matches ? "observed" : "no-data",
    });
  papers.slice(0, 3).forEach((item, index) => {
    const title = record(item)?.["title"];
    if (typeof title === "string")
      addText(index === 0 ? "text:scix-title" : `text:scix-title-${"abc"[index]}`, "scix", title);
  });

  const fieldkit = record(bodies.fieldkit);
  const depthReading = record(fieldkit?.["depth"]);
  const floodValue = num(depthReading?.["value"]);
  const floodUnit = depthReading?.["unit"];
  if (
    fieldkit &&
    floodValue !== null &&
    typeof floodUnit === "string" &&
    (FACT_UNITS as readonly string[]).includes(floodUnit)
  ) {
    const freshness =
      FRESH[
        observationFreshness(
          typeof depthReading?.["observedAt"] === "string" ? depthReading["observedAt"] : null,
        )
      ] ?? "unknown";
    add({
      id: "fact:floodnet-depth",
      sourceId: "floodnet",
      label: `FloodNet depth, ${freshness}`,
      value: floodValue,
      unit: floodUnit as FactUnit,
      status: "observed",
    });
  } else if (fieldkit) {
    add({
      id: "fact:floodnet-depth",
      sourceId: "floodnet",
      label: "FloodNet depth",
      value: null,
      unit: null,
      status: "no-data",
    });
  }

  // Reserved tsunami slots: generic facts never crowd them out.
  if (bodies.tsunami) {
    const tsunami = buildTsunamiFacts(bodies.tsunami);
    for (const fact of tsunami.facts.slice(0, TSUNAMI_FACT_CAP))
      if (!ids.has(fact.id)) {
        ids.add(fact.id);
        const labelFr = fact.labelFr?.trim() || labelFrFor(fact.label);
        facts.push(labelFr ? { ...fact, labelFr } : fact);
      }
    for (const text of tsunami.texts) addText(text.id, text.sourceId, text.text);
  }

  return {
    onLand,
    ledger: {
      schema: LEDGER_SCHEMA,
      place: { id: place.id, type: place.type, name: place.name, lat: place.lat, lon: place.lon },
      facts,
      untrustedText,
    },
  };
}

function addClimate(
  add: (fact: LedgerFact) => void,
  id: string,
  label: string,
  value: number | null,
  unit: FactUnit | null,
  sourceId: SourceId = "copernicus-marine",
) {
  if (value !== null) add({ id, sourceId, label, value, unit, status: "observed" });
}
function eventsOf(value: unknown): Record<string, unknown>[] {
  const events = record(value)?.["events"];
  return Array.isArray(events)
    ? events.flatMap((item) => {
        const row = record(item);
        return row ? [row] : [];
      })
    : [];
}
function addQuakes(
  add: (fact: LedgerFact) => void,
  addText: (id: string, sourceId: SourceId, text: string) => void,
  value: unknown,
  factId: string,
  textId: string,
  label: string,
) {
  const events = eventsOf(value);
  if (!record(value)) return;
  add({
    id: factId,
    sourceId: "usgs-earthquake",
    label,
    value: events.length,
    unit: null,
    status: events.length ? "observed" : "no-data",
  });
  const placeName = events.find((event) => typeof event["place"] === "string")?.["place"];
  if (typeof placeName === "string") addText(textId, "usgs-earthquake", placeName);
}

export async function collectPlaceLedger(
  place: Place,
  preset: string,
  month: number,
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<{ ledger: PlaceLedger; onLand: boolean | null }> {
  const paths = [...placeRelayPaths(place, preset, month), ...tsunamiRelayPaths(place)];
  const byKey: RelayBodies = {};
  const tsunami: TsunamiBodies = { panel: getTsunamiPanelState(place.id) };
  byKey.tsunami = tsunami;
  const requestInit = (extra: AbortSignal | undefined): RequestInit =>
    extra
      ? { method: "GET", signal: extra, headers: { Accept: "application/json" } }
      : { method: "GET", headers: { Accept: "application/json" } };
  await Promise.all(
    paths.map(async (path) => {
      let response: Response;
      try {
        response = await fetcher(path, requestInit(signal));
      } catch {
        return;
      }
      if (!response.ok) return;
      const body: unknown = await response.json();
      if (path.startsWith("/api/ncei-tsunamis")) tsunami.ncei = body;
      else if (path.startsWith("/api/tsunami-bulletins")) tsunami.bulletins = body;
      else if (path.startsWith("/api/dart-buoys")) tsunami.dart = body;
      else if (path.startsWith("/api/neamthm18")) tsunami.neam = body;
      else if (path.startsWith("/api/depth")) byKey.depth = body;
      else if (path.startsWith("/api/climatology/point")) byKey.climate = body;
      else if (path.includes("latest-continuous")) byKey.water = body;
      else if (path.includes("monitoring-locations")) byKey.sites = body;
      else if (path.startsWith("/api/earthscope-stations")) byKey.stations = body;
      else if (path.startsWith("/api/gnss-relay?")) byKey.gnssSites = body;
      else if (path.includes("days=30")) byKey.quakes30 = body;
      else if (path.includes("days=365")) byKey.quakes365 = body;
      else if (path.startsWith("/api/hydroshare")) byKey.hydroshare = body;
      else if (path.startsWith("/api/scix")) byKey.scix = body;
      else if (path.startsWith("/api/fieldkit")) byKey.fieldkit = body;
    }),
  );
  const sites = Array.isArray(record(byKey.gnssSites)?.["sites"])
    ? (record(byKey.gnssSites)?.["sites"] as unknown[])
    : [];
  const positions: unknown[] = [];
  for (const site of sites.slice(0, 3)) {
    const id = record(site)?.["id"];
    if (typeof id !== "string" || !/^[A-Za-z0-9]{4}$/.test(id)) continue;
    try {
      const response = await fetcher(
        `/api/gnss-relay?${new URLSearchParams({ site: id, lat: String(place.lat), lon: String(place.lon) })}`,
        requestInit(signal),
      );
      if (response.ok) positions.push(await response.json());
    } catch {
      /* this site has no position series */
    }
  }
  byKey.gnssPositions = positions;
  return buildLedger(place, byKey);
}
