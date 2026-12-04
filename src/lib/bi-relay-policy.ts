import { PRESETS } from "./places";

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

/**
 * Sediment-budget relay (M8). Additions only: fixed hosts, paths and query shapes.
 * Existing USGS / NDBC / climatology guards above are unchanged.
 * The whole sediment relay attempt is bounded by SEDIMENT_RELAY_TIMEOUT_MS.
 */
export const SEDIMENT_RELAY_TIMEOUT_MS = 8_000;
export const NDBC_SEDIMENT_MAX_KM = 250;
export const NDBC_SEDIMENT_STATION_IDS = ["41043", "41053", "44065"] as const;
export const NDBC_SEDIMENT_SUFFIXES = ["txt", "spec", "adcp", "ocean"] as const;
export const SEDIMENT_USGS_PARAMETERS = "00060,63680,80154";
export const SEDIMENT_PR_LAKE_SITE = "USGS-50048570";
export const SEDIMENT_NYC_BBOX = PRESETS.nyc.bbox.join(",");
export const OPEN_METEO_MARINE_HOURLY = "wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,ocean_current_velocity,ocean_current_direction";
export const OPEN_METEO_MARINE_CURRENT = "wave_height,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction";

const NDBC_SEDIMENT_HOST = "www.ndbc.noaa.gov";
const OPEN_METEO_MARINE_HOST = "marine-api.open-meteo.com";
const USGS_WATERDATA_HOST = "api.waterdata.usgs.gov";
const USGS_CONTINUOUS_PATH = "/ogcapi/v0/collections/latest-continuous/items";
const USGS_LOCATIONS_PATH = "/ogcapi/v0/collections/monitoring-locations/items";
const NDBC_ID_SET = new Set<string>(NDBC_SEDIMENT_STATION_IDS);
const NDBC_SUFFIX_SET = new Set<string>(NDBC_SEDIMENT_SUFFIXES);

function rejectSediment(message = "Sediment upstream URL is not allowlisted"): never {
  throw new RelayError("PATH_NOT_ALLOWED", 403, message);
}

function singleQuery(url: URL, key: string): string {
  const values = url.searchParams.getAll(key);
  if (values.length !== 1) rejectSediment();
  return values[0] ?? "";
}

/** Fixed-host allowlist for the sediment relay. Rejects any other origin, path or query shape. */
export function assertSedimentUpstream(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    rejectSediment();
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) rejectSediment();
  if (parsed.host === NDBC_SEDIMENT_HOST) {
    const match = /^\/data\/realtime2\/(\d{5})\.(txt|spec|adcp|ocean)$/.exec(parsed.pathname);
    if (!match || parsed.search) rejectSediment();
    if (!NDBC_ID_SET.has(match[1] ?? "") || !NDBC_SUFFIX_SET.has(match[2] ?? "")) rejectSediment();
    return;
  }
  if (parsed.host === OPEN_METEO_MARINE_HOST) {
    if (parsed.pathname !== "/v1/marine") rejectSediment();
    const allowed = ["latitude", "longitude", "hourly", "current", "timezone", "forecast_days", "cell_selection"];
    for (const key of parsed.searchParams.keys()) {
      if (!allowed.includes(key) || parsed.searchParams.getAll(key).length !== 1) rejectSediment();
    }
    for (const key of allowed) if (!parsed.searchParams.get(key)) rejectSediment();
    const lat = singleQuery(parsed, "latitude");
    const lon = singleQuery(parsed, "longitude");
    if (!/^-?\d{1,3}\.\d{3}$/.test(lat) || !/^-?\d{1,3}\.\d{3}$/.test(lon)) rejectSediment();
    const latN = Number(lat);
    const lonN = Number(lon);
    if (latN < -90 || latN > 90 || lonN < -180 || lonN > 180) rejectSediment();
    if (singleQuery(parsed, "hourly") !== OPEN_METEO_MARINE_HOURLY) rejectSediment();
    if (singleQuery(parsed, "current") !== OPEN_METEO_MARINE_CURRENT) rejectSediment();
    if (singleQuery(parsed, "timezone") !== "UTC") rejectSediment();
    if (singleQuery(parsed, "forecast_days") !== "2") rejectSediment();
    if (singleQuery(parsed, "cell_selection") !== "sea") rejectSediment();
    return;
  }
  if (parsed.host === USGS_WATERDATA_HOST) {
    if (parsed.pathname === USGS_CONTINUOUS_PATH) {
      const bbox = parsed.searchParams.get("bbox");
      const site = parsed.searchParams.get("monitoring_location_id");
      if (Boolean(bbox) === Boolean(site)) rejectSediment();
      if (singleQuery(parsed, "f") !== "json") rejectSediment();
      if (singleQuery(parsed, "parameter_code") !== SEDIMENT_USGS_PARAMETERS) rejectSediment();
      const allowed = new Set(["f", "parameter_code", "limit", bbox ? "bbox" : "monitoring_location_id"]);
      for (const key of parsed.searchParams.keys()) {
        if (!allowed.has(key) || parsed.searchParams.getAll(key).length !== 1) rejectSediment();
      }
      if (bbox) {
        if (bbox !== SEDIMENT_NYC_BBOX || singleQuery(parsed, "limit") !== "100") rejectSediment();
      } else if (site !== SEDIMENT_PR_LAKE_SITE || singleQuery(parsed, "limit") !== "20") {
        rejectSediment();
      }
      return;
    }
    if (parsed.pathname === USGS_LOCATIONS_PATH) {
      const allowed = new Set(["f", "limit", "filter", "filter-lang"]);
      for (const key of parsed.searchParams.keys()) {
        if (!allowed.has(key) || parsed.searchParams.getAll(key).length !== 1) rejectSediment();
      }
      if (singleQuery(parsed, "f") !== "json") rejectSediment();
      if (singleQuery(parsed, "limit") !== "20") rejectSediment();
      if (singleQuery(parsed, "filter-lang") !== "cql2-text") rejectSediment();
      const filter = singleQuery(parsed, "filter");
      if (!/^id IN \('USGS-\d{1,20}'(?:,'USGS-\d{1,20}'){0,19}\)$/.test(filter)) rejectSediment();
      return;
    }
  }
  rejectSediment();
}
