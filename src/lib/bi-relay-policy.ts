export const CLIMATOLOGY_TTL_SECONDS = 2_592_000;
export const MARINA_LIMIT = 250;
export const RELAY_TIMEOUT_MS = 25_000;
/** Full /api/projects catalogue. Larger than a point read and slower on a cold miss. */
export const CATALOGUE_TIMEOUT_MS = 60_000;
export const RELAY_VERSION = "bi-relay-v1";

export function relayReadTimeoutMs(path: string): number {
  return path === "/api/projects" ? CATALOGUE_TIMEOUT_MS : RELAY_TIMEOUT_MS;
}

export class RelayError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message);
  }
}

const published = new Set([
  "/api/place-snapshot", "/api/funders", "/api/categories", "/api/projects", "/api/marinas",
  "/api/anchorages", "/api/capitaineries", "/api/science", "/api/science/count",
  "/api/poe/zones", "/api/poe/zones/geojson", "/api/poe/ports", "/api/amp", "/api/route",
  "/api/noaa/aids", "/api/depth", "/api/climatology/meta", "/api/climatology/point",
  "/api/climatology/crossings", "/api/climatology/wind.geojson",
  "/api/climatology/wave.geojson", "/api/climatology/current.geojson",
  "/api/climatology/cyclones.geojson", "/tiles/bi-overlay/current.pmtiles",
]);
const runList = /^\/api\/(projects|marinas|capitaineries|amp|poe)\/runs$/;
const runData = /^\/api\/(projects|marinas|capitaineries|amp|poe)\/runs\/[a-zA-Z0-9_-]{1,96}\/(geojson|ports)$/;
const zoneData = /^\/api\/poe\/zones\/\d{1,10}$/;
const climateTile = /^\/api\/climatology\/(wind|wave|current|cyclones)\/tiles\/(\d{1,2})\/(\d{1,10})\/(\d{1,10})\.json$/;

export const roundQuarterDegree = (value: number) => Math.round(value * 4) / 4 || 0;

/** NOAA CO-OPS station search uses 0.1° so nearby places share one server-chosen gauge. */
export function roundTenthDegree(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Tide relay upstream. Client requests never supply this host or a station URL.
 * Other partner relays keep the origin checks added in f2e6531; this list only adds CO-OPS.
 */
export const COOPS_HOST = "api.tidesandcurrents.noaa.gov";
export const COOPS_ORIGIN = "https://api.tidesandcurrents.noaa.gov";
export const COOPS_TIMEOUT_MS = 8_000;
export const COOPS_UPSTREAM_HOSTS = [COOPS_HOST] as const;

export function isAllowlistedCoopsHost(hostname: string): boolean {
  return COOPS_UPSTREAM_HOSTS.some((host) => host === hostname.toLowerCase());
}

/** EMODnet Bathymetry covers European seas, roughly 15°N–82°N and 36°W–43°E. */
export const EMODNET_EUROPE = { latMin: 15, latMax: 82, lonMin: -36, lonMax: 43 } as const;

export function emodnetEuropeCovers(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= EMODNET_EUROPE.latMin && lat <= EMODNET_EUROPE.latMax
    && lon >= EMODNET_EUROPE.lonMin && lon <= EMODNET_EUROPE.lonMax;
}

function numberParam(params: URLSearchParams, key: string, min: number, max: number, integer = false) {
  const raw = params.get(key);
  if (raw == null) return undefined;
  if (!raw.trim() || !Number.isFinite(Number(raw))) throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  const n = Number(raw);
  if (n < min || n > max || (integer && !Number.isInteger(n))) throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  params.set(key, String(n));
  return n;
}

export function parseBbox(raw: string): [number, number, number, number] {
  const values = raw.split(",");
  if (values.length !== 4 || values.some((v) => !v.trim())) throw new RelayError("INVALID_INPUT", 400, "Invalid bbox");
  const [west, south, east, north] = values.map(Number);
  if (west == null || south == null || east == null || north == null ||
      ![west, south, east, north].every(Number.isFinite) ||
      west < -180 || west > 180 || east < -180 || east > 180 ||
      south < -90 || north > 90 || south > north) throw new RelayError("INVALID_INPUT", 400, "Invalid bbox");
  // west > east is a valid antimeridian-crossing viewport.
  return [west, south, east, north];
}

export function normalizeRelayRequest(request: Request) {
  if (!['GET', 'HEAD'].includes(request.method)) throw new RelayError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET and HEAD only");
  const url = new URL(request.url);
  const path = url.pathname;
  if (!published.has(path) && !runList.test(path) && !runData.test(path) && !zoneData.test(path) && !climateTile.test(path)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "This path is not published data");
  }
  if (/^\/api\/marinas\/runs\//.test(path)) throw new RelayError("PATH_NOT_ALLOWED", 403, "Use the bounded published marina snapshot");
  const tile = path.match(climateTile);
  if (tile) {
    const z = Number(tile[2]), x = Number(tile[3]), y = Number(tile[4]);
    if (z > 14 || x >= 2 ** z || y >= 2 ** z) throw new RelayError("INVALID_INPUT", 400, "Invalid tile coordinates");
  }
  const params = new URLSearchParams(url.search);
  let allowed: string[] = [];
  if (path.startsWith("/api/climatology/")) {
    allowed = ["month", "product", "version", "stat", "spacing_deg"];
    if (path.endsWith("/point")) allowed.push("lat", "lon");
    if (path.endsWith("/crossings")) allowed.push("lat1", "lon1", "lat2", "lon2");
  } else if (path === "/api/place-snapshot") allowed = ["preset", "type", "place"];
  else if (path === "/api/depth") allowed = ["lat", "lon"];
  else if (path === "/api/marinas") allowed = ["bbox", "limit", "q"];
  else if (path === "/api/amp" || path === "/api/noaa/aids") allowed = ["bbox"];
  else if (path === "/api/projects" || path === "/api/funders") allowed = ["visible"];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) throw new RelayError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
  }
  const month = numberParam(params, "month", 1, 12, true);
  if (path === "/api/place-snapshot" &&
      (!["pr-usvi", "nyc", "world"].includes(params.get("preset") || "") ||
       !["port", "marina", "mpa"].includes(params.get("type") || "") ||
       (params.has("place") && !/^[^\x00-\x1f]{1,160}$/.test(params.get("place") || "")))) {
    throw new RelayError("INVALID_INPUT", 400, "Invalid place snapshot parameters");
  }
  numberParam(params, "spacing_deg", 0.25, 30);
  numberParam(params, "limit", 1, MARINA_LIMIT, true);
  if (params.has("bbox")) parseBbox(params.get("bbox") || "");
  if (path === "/api/noaa/aids" && !params.has("bbox")) throw new RelayError("INVALID_INPUT", 400, "bbox required");
  if (params.has("visible") && params.get("visible") !== "false") throw new RelayError("INVALID_INPUT", 400, "Only published records are available");
  if (params.has("stat") && !["mean", "p50", "p90", "average", "rose"].includes(params.get("stat") || "")) throw new RelayError("INVALID_INPUT", 400, "Invalid statistic");
  for (const key of ["product", "version"]) {
    if (params.has(key) && !/^[a-zA-Z0-9_.-]{1,80}$/.test(params.get(key) || "")) throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  }
  if ((params.get("q") || "").length > 120) throw new RelayError("INVALID_INPUT", 400, "Search is too long");
  let requested: { lat: number; lon: number } | undefined;
  let sampled: { lat: number; lon: number } | undefined;
  if (path.endsWith("/climatology/point")) {
    const lat = numberParam(params, "lat", -90, 90), lon = numberParam(params, "lon", -180, 180);
    if (lat == null || lon == null || month == null) throw new RelayError("INVALID_INPUT", 400, "lat, lon and month required");
    requested = { lat, lon };
    sampled = { lat: roundQuarterDegree(lat), lon: roundQuarterDegree(lon) };
    params.set("lat", String(sampled.lat)); params.set("lon", String(sampled.lon));
  }
  if (path.endsWith("/climatology/crossings")) {
    for (const key of ["lat1", "lon1", "lat2", "lon2"]) {
      const value = numberParam(params, key, key.startsWith("lat") ? -90 : -180, key.startsWith("lat") ? 90 : 180);
      if (value == null) throw new RelayError("INVALID_INPUT", 400, "Leg coordinates required");
      params.set(key, String(roundQuarterDegree(value)));
    }
  }
  const depth = path === "/api/depth";
  if (depth) {
    // Depth keeps the upstream's own 4-decimal precision: quarter-degree
    // rounding would sample a different seabed point.
    const lat = numberParam(params, "lat", -90, 90), lon = numberParam(params, "lon", -180, 180);
    if (lat == null || lon == null) throw new RelayError("INVALID_INPUT", 400, "lat and lon required");
    params.set("lat", String(Number(lat.toFixed(4)))); params.set("lon", String(Number(lon.toFixed(4))));
  }
  params.sort();
  return { path, params, requested, sampled, depth, climatology: path.startsWith("/api/climatology/"),
    key: `${RELAY_VERSION}:${path}?${params.toString()}` };
}

/** Sargassum relays (AOML AFAI + Open-Meteo). Additions only — existing guards above are unchanged. */
export const SARGASSUM_RELAY_TIMEOUT_MS = 8_000;

export const AOML_AFAI_ORIGIN = "https://cwcgom.aoml.noaa.gov";
export const AOML_AFAI_DATASETS = [
  "noaa_aoml_atlantic_oceanwatch_AFAI_1D",
  "noaa_aoml_atlantic_oceanwatch_AFAI_3D",
  "noaa_aoml_atlantic_oceanwatch_AFAI_7D",
] as const;

export const OPEN_METEO_MARINE_ORIGIN = "https://marine-api.open-meteo.com";
export const OPEN_METEO_FORECAST_ORIGIN = "https://api.open-meteo.com";
export const OPEN_METEO_MARINE_HOURLY = "ocean_current_velocity,ocean_current_direction";
export const OPEN_METEO_FORECAST_HOURLY = "wind_speed_10m,wind_direction_10m";
const OPEN_METEO_MAX_POINTS = 121;

const AFAI_DATASET_IDS = new Set<string>(AOML_AFAI_DATASETS);

function rejectRelayUrl(message: string, status = 403): never {
  throw new RelayError(status === 400 ? "INVALID_INPUT" : "PATH_NOT_ALLOWED", status, message);
}

function parseFixedHttps(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    rejectRelayUrl("Invalid relay URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) {
    rejectRelayUrl("Relay URL must be fixed-origin HTTPS");
  }
  return url;
}

function assertExactParams(url: URL, allowed: readonly string[]) {
  const keys = [...url.searchParams.keys()];
  if (keys.length !== allowed.length || allowed.some((key) => !keys.includes(key))) {
    rejectRelayUrl("Unexpected relay parameter");
  }
  for (const key of keys) {
    if (url.searchParams.getAll(key).length !== 1) rejectRelayUrl("Repeated relay parameter", 400);
  }
}

function parseCoordList(raw: string | null, min: number, max: number): number[] {
  if (raw == null) rejectRelayUrl("Coordinates are required", 400);
  const parts = raw.split(",");
  if (parts.length < 1 || parts.length > OPEN_METEO_MAX_POINTS) rejectRelayUrl("Invalid coordinate list", 400);
  return parts.map((part) => {
    if (!/^-?\d+(?:\.\d+)?$/.test(part)) rejectRelayUrl("Invalid coordinate list", 400);
    const value = Number(part);
    if (!Number.isFinite(value) || value < min || value > max) rejectRelayUrl("Invalid coordinate list", 400);
    return value;
  });
}

/** Fixed AOML ERDDAP griddap URL: last time step, bounded lat/lon window, no client path. */
export function assertAomlAfaiUrl(raw: string): void {
  const url = parseFixedHttps(raw);
  if (url.origin !== AOML_AFAI_ORIGIN) rejectRelayUrl("AFAI host is not allowlisted");
  const dataset = /^\/erddap\/griddap\/([A-Za-z0-9_]+)\.json$/.exec(url.pathname)?.[1];
  if (!dataset || !AFAI_DATASET_IDS.has(dataset)) rejectRelayUrl("AFAI dataset is not allowlisted");
  const encoded = url.search.startsWith("?") ? url.search.slice(1) : url.search;
  let query: string;
  try {
    query = decodeURIComponent(encoded);
  } catch {
    rejectRelayUrl("AFAI query is not the fixed last-step window");
  }
  const match = /^AFAI\[\(last\)\]\[\(([0-9]+(?:\.[0-9]+)?)\)\:\(([0-9]+(?:\.[0-9]+)?)\)\]\[\((-?[0-9]+(?:\.[0-9]+)?)\)\:\((-?[0-9]+(?:\.[0-9]+)?)\)\]$/.exec(query);
  if (!match) rejectRelayUrl("AFAI query is not the fixed last-step window");
  const south = Number(match[1]);
  const north = Number(match[2]);
  const west = Number(match[3]);
  const east = Number(match[4]);
  if (!(south < north) || !(west < east) || north - south > 1 || east - west > 1) {
    rejectRelayUrl("AFAI window is too large", 400);
  }
  if (south < 0 || north > 38 || west < -98 || east > -38) rejectRelayUrl("AFAI window is outside the dataset", 400);
}

function assertOpenMeteoCommon(url: URL, hourly: string) {
  if (url.searchParams.get("hourly") !== hourly) rejectRelayUrl("Open-Meteo variables are not allowlisted");
  if (url.searchParams.get("forecast_days") !== "8") rejectRelayUrl("Open-Meteo forecast length is not allowlisted");
  if (url.searchParams.get("timezone") !== "GMT") rejectRelayUrl("Open-Meteo timezone is not allowlisted");
  if (url.searchParams.get("wind_speed_unit") !== "ms") rejectRelayUrl("Open-Meteo speed unit is not allowlisted");
  if (url.searchParams.get("timeformat") !== "iso8601") rejectRelayUrl("Open-Meteo time format is not allowlisted");
  const lat = parseCoordList(url.searchParams.get("latitude"), -90, 90);
  const lon = parseCoordList(url.searchParams.get("longitude"), -180, 180);
  if (lat.length !== lon.length) rejectRelayUrl("Open-Meteo coordinate lists do not match", 400);
}

/** Fixed Open-Meteo Marine current request. No API key and no client-supplied URL. */
export function assertOpenMeteoMarineUrl(raw: string): void {
  const url = parseFixedHttps(raw);
  if (url.origin !== OPEN_METEO_MARINE_ORIGIN || url.pathname !== "/v1/marine") rejectRelayUrl("Marine host is not allowlisted");
  assertExactParams(url, ["latitude", "longitude", "hourly", "forecast_days", "cell_selection", "timezone", "wind_speed_unit", "timeformat"]);
  if (url.searchParams.get("cell_selection") !== "sea") rejectRelayUrl("Marine cell selection is not allowlisted");
  assertOpenMeteoCommon(url, OPEN_METEO_MARINE_HOURLY);
}

/** Fixed Open-Meteo Forecast 10 m wind request. No API key and no client-supplied URL. */
export function assertOpenMeteoForecastUrl(raw: string): void {
  const url = parseFixedHttps(raw);
  if (url.origin !== OPEN_METEO_FORECAST_ORIGIN || url.pathname !== "/v1/forecast") rejectRelayUrl("Forecast host is not allowlisted");
  assertExactParams(url, ["latitude", "longitude", "hourly", "forecast_days", "timezone", "wind_speed_unit", "timeformat"]);
  assertOpenMeteoCommon(url, OPEN_METEO_FORECAST_HOURLY);
}

/**
 * M7 saltwater intrusion.
 * Additions only: existing relay guards in this file are unchanged.
 * Fixed hosts and paths. The relay never accepts a client-supplied URL.
 */
export const SALT_RELAY_TIMEOUT_MS = 8_000;
export const SALT_USGS_OGC_ORIGIN = "https://api.waterdata.usgs.gov";
export const SALT_USGS_IV_ORIGIN = "https://waterservices.usgs.gov";
export const SALT_COOPS_ORIGIN = "https://api.tidesandcurrents.noaa.gov";
export const SALT_OGC_LATEST_CONTINUOUS_PATH = "/ogcapi/v0/collections/latest-continuous/items";
export const SALT_OGC_FIELD_MEASUREMENTS_PATH = "/ogcapi/v0/collections/field-measurements/items";
export const SALT_OGC_MONITORING_LOCATIONS_PATH = "/ogcapi/v0/collections/monitoring-locations/items";
export const SALT_IV_PATH = "/nwis/iv/";
export const SALT_COOPS_STATIONS_PATH = "/mdapi/prod/webapi/stations.json";
export const SALT_COOPS_DATAGETTER_PATH = "/api/prod/datagetter";
export const SALT_PARAMETERS = ["00010", "00060", "00095", "72019"] as const;
export const SALT_EXCLUDED_PARAMETERS = ["90410"] as const;
export const SALT_WINDOW_DEG = 0.1;
export const COOPS_SEARCH_RADIUS_KM = 50;

const SALT_PARAMETER_SET = new Set<string>(SALT_PARAMETERS);
const SALT_HOSTS = new Set(["api.waterdata.usgs.gov", "waterservices.usgs.gov", "api.tidesandcurrents.noaa.gov"]);
const SALT_DATUMS_PATH = /^\/mdapi\/prod\/webapi\/stations\/\d{7}\/datums\.json$/;

export function saltWindow(lat: number, lon: number): { bbox: string; west: string; south: string; east: string; north: string } {
  const west = (lon - SALT_WINDOW_DEG).toFixed(4);
  const south = (lat - SALT_WINDOW_DEG).toFixed(4);
  const east = (lon + SALT_WINDOW_DEG).toFixed(4);
  const north = (lat + SALT_WINDOW_DEG).toFixed(4);
  return { west, south, east, north, bbox: `${west},${south},${east},${north}` };
}

export function saltLatestContinuousUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({ f: "json", bbox: window.bbox, limit: "100", parameter_code: "00010,00060,00095" });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_LATEST_CONTINUOUS_PATH}?${params}`;
}

export function saltFieldMeasurementUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({ f: "json", bbox: window.bbox, limit: "50", parameter_code: "72019" });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_FIELD_MEASUREMENTS_PATH}?${params}`;
}

export function saltMonitoringLocationsUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({ f: "json", bbox: window.bbox, limit: "100" });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_MONITORING_LOCATIONS_PATH}?${params}`;
}

export function saltIvWellsUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({ format: "json", bBox: window.bbox, parameterCd: "72019", siteStatus: "all" });
  return `${SALT_USGS_IV_ORIGIN}${SALT_IV_PATH}?${params}`;
}

export function saltIvSeriesUrl(siteNumbers: readonly string[]): string {
  const params = new URLSearchParams({
    format: "json",
    sites: siteNumbers.join(","),
    parameterCd: "00010,00060,00095",
    period: "PT24H",
    siteStatus: "all",
  });
  return `${SALT_USGS_IV_ORIGIN}${SALT_IV_PATH}?${params}`;
}

export function saltCoopsStationsUrl(): string {
  return `${SALT_COOPS_ORIGIN}${SALT_COOPS_STATIONS_PATH}?type=waterlevels`;
}

export function saltCoopsDatumsUrl(stationId: string): string {
  return `${SALT_COOPS_ORIGIN}/mdapi/prod/webapi/stations/${stationId}/datums.json?units=metric`;
}

export function saltCoopsWaterLevelUrl(stationId: string): string {
  const params = new URLSearchParams({
    date: "latest",
    station: stationId,
    product: "water_level",
    datum: "MSL",
    time_zone: "gmt",
    units: "metric",
    format: "json",
  });
  return `${SALT_COOPS_ORIGIN}${SALT_COOPS_DATAGETTER_PATH}?${params}`;
}

/** Rejects any URL that is not one of the fixed saltwater feeds. */
export function assertSaltIntrusionUpstream(target: string): URL {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 400, "Saltwater relay URL is not absolute");
  }
  const href = url.href.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || !SALT_HOSTS.has(url.hostname) || href.includes("gwlevels") || href.includes("90410") || href.includes("product=salinity")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Saltwater relay host, legacy gwlevels, parameter 90410, or CO-OPS salinity is not allowlisted");
  }
  const path = url.pathname;
  if (url.hostname === "api.waterdata.usgs.gov") {
    const allowed: readonly string[] = [SALT_OGC_LATEST_CONTINUOUS_PATH, SALT_OGC_FIELD_MEASUREMENTS_PATH, SALT_OGC_MONITORING_LOCATIONS_PATH];
    if (!allowed.includes(path)) throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS OGC path is not allowlisted for saltwater intrusion");
    const parameter = url.searchParams.get("parameter_code");
    if (parameter && parameter.split(",").some((code) => !SALT_PARAMETER_SET.has(code))) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS parameter is not allowlisted for saltwater intrusion");
    }
  } else if (url.hostname === "waterservices.usgs.gov") {
    if (path !== "/nwis/iv/" && path !== "/nwis/iv") throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV path is not allowlisted");
    const parameter = url.searchParams.get("parameterCd") ?? "";
    if (!parameter || parameter.split(",").some((code) => !SALT_PARAMETER_SET.has(code))) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV parameter is not allowlisted");
    }
    const sites = url.searchParams.get("sites");
    if (sites != null && !/^\d{8,15}(,\d{8,15}){0,2}$/.test(sites)) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV site list is not allowlisted");
    }
  } else if (path === SALT_COOPS_STATIONS_PATH) {
    if (url.searchParams.get("type") !== "waterlevels") throw new RelayError("PATH_NOT_ALLOWED", 403, "CO-OPS station catalog type is not allowlisted");
  } else if (SALT_DATUMS_PATH.test(path)) {
    if (url.searchParams.get("units") !== "metric") throw new RelayError("PATH_NOT_ALLOWED", 403, "CO-OPS datums units are fixed to metric");
  } else if (path === SALT_COOPS_DATAGETTER_PATH) {
    if (url.searchParams.get("product") !== "water_level" || url.searchParams.get("datum") !== "MSL" || url.searchParams.get("time_zone") !== "gmt" || url.searchParams.get("units") !== "metric" || url.searchParams.get("format") !== "json" || url.searchParams.get("date") !== "latest" || !/^\d{7}$/.test(url.searchParams.get("station") ?? "")) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "CO-OPS water_level query is not the fixed request");
    }
  } else {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CO-OPS path is not allowlisted");
  }
  return url;
}

export interface SaltIntrusionQuery {
  requestedLat: number;
  requestedLon: number;
  lat: number;
  lon: number;
  key: string;
}

function readSaltCoord(raw: string | null, min: number, max: number, name: string): number {
  if (raw == null || !raw.trim() || !Number.isFinite(Number(raw))) throw new RelayError("INVALID_INPUT", 400, `Invalid ${name}`);
  const n = Number(raw);
  if (n < min || n > max) throw new RelayError("INVALID_INPUT", 400, `Invalid ${name}`);
  return n;
}

export function normalizeSaltIntrusionRequest(request: Request): SaltIntrusionQuery {
  if (request.method !== "GET") throw new RelayError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET only");
  const url = new URL(request.url);
  if (url.pathname !== "/api/salt-intrusion") throw new RelayError("PATH_NOT_ALLOWED", 404, "Unknown saltwater route");
  for (const key of url.searchParams.keys()) {
    if ((key !== "lat" && key !== "lon") || url.searchParams.getAll(key).length !== 1) {
      throw new RelayError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  const requestedLat = readSaltCoord(url.searchParams.get("lat"), -90, 90, "lat");
  const requestedLon = readSaltCoord(url.searchParams.get("lon"), -180, 180, "lon");
  if (requestedLat > 89.9 || requestedLat < -89.9 || requestedLon > 179.9 || requestedLon < -179.9) {
    throw new RelayError("INVALID_INPUT", 400, "Saltwater window must stay inside ±89.9° and off the antimeridian");
  }
  const lat = Number(requestedLat.toFixed(4));
  const lon = Number(requestedLon.toFixed(4));
  return { requestedLat, requestedLon, lat, lon, key: `salt:v1:${lat.toFixed(4)},${lon.toFixed(4)}` };
}

/**
 * Coastal hypoxia (M9) upstream allowlist.
 * Additive only: this does not change normalizeRelayRequest or any older guard.
 * Callers must pass a URL they built themselves. A client-supplied URL is never valid input.
 */
export const HYPOXIA_RELAY_TIMEOUT_MS = 8_000;
export const HYPOXIA_USGS_ORIGIN = "https://waterservices.usgs.gov";
export const HYPOXIA_NDBC_ORIGIN = "https://www.ndbc.noaa.gov";

const HYPOXIA_USGS_PATHS = new Set(["/nwis/iv/", "/nwis/site/"]);
const HYPOXIA_NDBC_PATH = "/data/latest_obs/latest_obs.txt";

export function assertHypoxiaUpstreamUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Hypoxia upstream URL is not allowlisted");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Hypoxia upstream URL is not allowlisted");
  }
  if (url.origin === HYPOXIA_USGS_ORIGIN && HYPOXIA_USGS_PATHS.has(url.pathname)) return url;
  if (url.origin === HYPOXIA_NDBC_ORIGIN && url.pathname === HYPOXIA_NDBC_PATH) return url;
  throw new RelayError("PATH_NOT_ALLOWED", 403, "Hypoxia upstream URL is not allowlisted");
}

/**
 * Fixed NOAA hosts for the M3 Coral Reef Watch relay.
 * This list does not widen `published` paths or the FieldKit / USGS / GNSS station guards.
 * `/api/crw` stays off the Blue Intelligence upstream proxy; only the CRW relay may call these hosts.
 */
export const CRW_UPSTREAM_HOSTS = ["coralreefwatch.noaa.gov", "coastwatch.noaa.gov"] as const;

export function isCrwUpstreamHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  return (CRW_UPSTREAM_HOSTS as readonly string[]).includes(host);
}

/**
 * Fixed NHC origin for the storm-surge relay.
 * Added beside the f2e6531 request guards above; those guards are unchanged.
 * Callers may not supply an upstream URL. Only these two product paths are valid.
 */
export const NHC_UPSTREAM_ORIGIN = "https://www.nhc.noaa.gov";
export const NHC_UPSTREAM_PATHS = ["/CurrentStorms.json", "/index-at.xml"] as const;

export function assertNhcUpstream(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC URL is not allowlisted");
  }
  if (parsed.origin !== NHC_UPSTREAM_ORIGIN) throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC origin is not allowlisted");
  if (!(NHC_UPSTREAM_PATHS as readonly string[]).includes(parsed.pathname)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC path is not allowlisted");
  }
  if (parsed.search !== "" || parsed.username !== "" || parsed.password !== "" || parsed.hash !== "") {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC URL must be a fixed product");
  }
}
