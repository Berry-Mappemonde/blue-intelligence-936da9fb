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
 * M5 addition. NOAA CoastWatch ERDDAP on coastwatch.noaa.gov only.
 * coastwatch.pfeg.noaa.gov and PacIOOS are not allowlisted.
 * The client never supplies the URL, the dataset id, or the time window.
 */
export const COASTWATCH_ERDDAP_ORIGIN = "https://coastwatch.noaa.gov";
export const COASTWATCH_CHL_DATASET = "noaacwN20VIIRSchlaDaily";
export const COASTWATCH_CHL_VARIABLE = "chlor_a";
export const COASTWATCH_KD_VARIABLE = "kd_490";
export const COASTWATCH_RELAY_TIMEOUT_MS = 8_000;
/** Inclusive lookback used by the relay is 44 days, which stays inside this cap. */
export const COASTWATCH_MAX_WINDOW_MS = 45 * 86_400_000;
export const COASTWATCH_KD_DATASETS = [
  "noaacwNPPVIIRSkd490SectorUWDaily",
  "noaacwNPPVIIRSkd490SectorUXDaily",
  "noaacwNPPVIIRSkd490SectorUYDaily",
  "noaacwNPPVIIRSkd490SectorUZDaily",
  "noaacwNPPVIIRSkd490SectorVWDaily",
  "noaacwNPPVIIRSkd490SectorVXDaily",
  "noaacwNPPVIIRSkd490SectorVYDaily",
  "noaacwNPPVIIRSkd490SectorVZDaily",
  "noaacwNPPVIIRSkd490SectorWUDaily",
  "noaacwNPPVIIRSkd490SectorWXDaily",
  "noaacwNPPVIIRSkd490SectorWYDaily",
  "noaacwNPPVIIRSkd490SectorWZDaily",
  "noaacwNPPVIIRSkd490SectorXWDaily",
  "noaacwNPPVIIRSkd490SectorXXDaily",
  "noaacwNPPVIIRSkd490SectorXYDaily",
  "noaacwNPPVIIRSkd490SectorXZDaily",
  "noaacwNPPVIIRSkd490SectorYWDaily",
  "noaacwNPPVIIRSkd490SectorYXDaily",
  "noaacwNPPVIIRSkd490SectorYYDaily",
  "noaacwNPPVIIRSkd490SectorYZDaily",
  "noaacwNPPVIIRSkd490SectorZWDaily",
  "noaacwNPPVIIRSkd490SectorZXDaily",
  "noaacwNPPVIIRSkd490SectorZYDaily",
  "noaacwNPPVIIRSkd490SectorZZDaily",
] as const;

const COASTWATCH_KD_DATASET_SET = new Set<string>(COASTWATCH_KD_DATASETS);

export interface CoastWatchUrlParts {
  dataset: string;
  variable: typeof COASTWATCH_CHL_VARIABLE | typeof COASTWATCH_KD_VARIABLE;
}

function coastWatchCoord(text: string, min: number, max: number): void {
  if (!/^[-+]?\d+\.\d{4}$/.test(text)) throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch coordinate is not allowlisted");
  const value = Number(text);
  const canonical = Object.is(value, -0) ? "0.0000" : value.toFixed(4);
  if (!Number.isFinite(value) || value < min || value > max || canonical !== text) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch coordinate is not allowlisted");
  }
}

/** Accept only a point CSV constraint on an allowlisted dataset. Rejects every other host and path. */
export function assertCoastWatchErddapUrl(url: string): CoastWatchUrlParts {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch URL is not allowlisted");
  }
  if (parsed.origin !== COASTWATCH_ERDDAP_ORIGIN || parsed.username || parsed.password || parsed.hash) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch host is not allowlisted");
  }
  const path = /^\/erddap\/griddap\/([A-Za-z0-9]+)\.csv$/.exec(parsed.pathname);
  const dataset = path?.[1];
  if (!dataset) throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch path is not allowlisted");
  const variable = dataset === COASTWATCH_CHL_DATASET
    ? COASTWATCH_CHL_VARIABLE
    : COASTWATCH_KD_DATASET_SET.has(dataset)
      ? COASTWATCH_KD_VARIABLE
      : null;
  if (!variable) throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch dataset is not allowlisted");
  let query = "";
  try {
    query = decodeURIComponent(parsed.search.startsWith("?") ? parsed.search.slice(1) : parsed.search);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch query is not allowlisted");
  }
  if (query.includes("&") || query.includes("://")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch query is not allowlisted");
  }
  const constraint = new RegExp(
    `^${variable}\\[((?:\\(last\\))|(?:\\(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z\\):1:\\(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z\\)))\\]\\[\\(0\\.0\\)\\]\\[\\(([-+]?\\d+\\.\\d{4})\\)\\]\\[\\(([-+]?\\d+\\.\\d{4})\\)\\]$`,
  ).exec(query);
  const time = constraint?.[1];
  const lat = constraint?.[2];
  const lon = constraint?.[3];
  if (!time || !lat || !lon) throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch query is not allowlisted");
  coastWatchCoord(lat, -90, 90);
  coastWatchCoord(lon, -180, 180);
  if (time !== "(last)") {
    const range = /^\((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\):1:\((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\)$/.exec(time);
    const start = range?.[1];
    const end = range?.[2];
    const startMs = start ? Date.parse(start) : Number.NaN;
    const endMs = end ? Date.parse(end) : Number.NaN;
    if (!start || !end || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || endMs - startMs > COASTWATCH_MAX_WINDOW_MS) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch time window is not allowlisted");
    }
  }
  return { dataset, variable };
}
