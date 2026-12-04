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

// --- Saharan dust / SAL (M10). Additive allowlists only. Do not relax the guards above. ---

/** Per-request ceiling for the AERONET and Open-Meteo air-quality relays. */
export const SAL_DUST_TIMEOUT_MS = 8_000;

export const AERONET_ORIGIN = "https://aeronet.gsfc.nasa.gov";
export const AERONET_DAILY_PATH = "/cgi-bin/print_web_data_v3";
export const CAMS_AQ_ORIGIN = "https://air-quality-api.open-meteo.com";
export const CAMS_AQ_PATH = "/v1/air-quality";

/** Primary Caribbean sites plus the nearby names the place card may list. */
export const AERONET_SITES = ["Cape_San_Juan", "La_Parguera", "Ragged_Point", "Barbados"] as const;
export type AeronetSiteId = (typeof AERONET_SITES)[number];
export const AERONET_LEVELS = ["1.5", "2.0"] as const;
export type AeronetLevelId = (typeof AERONET_LEVELS)[number];

/** Fixed seasons. The client cannot supply a free date range or a URL. */
export const AERONET_SEASONS = {
  "2026-nd": { year: 2026, month: 11, day: 1, year2: 2026, month2: 12, day2: 31 },
  "2020-06": { year: 2020, month: 6, day: 1, year2: 2020, month2: 6, day2: 30 },
} as const;
export type AeronetSeasonId = keyof typeof AERONET_SEASONS;

export const CAMS_HOURLY_VARIABLES = "dust,pm2_5,pm10,aerosol_optical_depth";
export const CAMS_PAST_HOURS = "36";
export const CAMS_FORECAST_HOURS = "6";

const AERONET_QUERY_KEYS = ["site", "year", "month", "day", "year2", "month2", "day2", "AOD15", "AOD20", "AVG", "if_no_html"] as const;
const CAMS_QUERY_KEYS = ["latitude", "longitude", "hourly", "timezone", "past_hours", "forecast_hours", "domains", "cell_selection"] as const;

function assertHttpsAllowlist(raw: string, origin: string, pathname: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} URL is not absolute`);
  }
  if (url.protocol !== "https:" || url.origin !== origin) throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} origin is not allowlisted`);
  if (url.pathname !== pathname) throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} path is not allowlisted`);
  if (url.username || url.password || url.hash) throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} URL must not carry credentials or a fragment`);
  return url;
}

function assertExactKeys(url: URL, allowed: readonly string[], label: string) {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} parameter is not allowlisted: ${key}`);
    }
  }
}

export function isAeronetSite(value: string): value is AeronetSiteId {
  return (AERONET_SITES as readonly string[]).includes(value);
}

export function isAeronetLevel(value: string): value is AeronetLevelId {
  return (AERONET_LEVELS as readonly string[]).includes(value);
}

export function isAeronetSeason(value: string): value is AeronetSeasonId {
  return Object.prototype.hasOwnProperty.call(AERONET_SEASONS, value);
}

/** Daily-mean (AVG=20) direct-sun URL. Host, path, site, level and season are fixed. */
export function buildAeronetDailyUrl(site: AeronetSiteId, level: AeronetLevelId, season: AeronetSeasonId): string {
  if (!isAeronetSite(site) || !isAeronetLevel(level) || !isAeronetSeason(season)) {
    throw new RelayError("INVALID_INPUT", 400, "AERONET site, level or season is not allowlisted");
  }
  const window = AERONET_SEASONS[season];
  const params = new URLSearchParams({
    site,
    year: String(window.year),
    month: String(window.month),
    day: String(window.day),
    year2: String(window.year2),
    month2: String(window.month2),
    day2: String(window.day2),
    AVG: "20",
    if_no_html: "1",
  });
  params.set(level === "1.5" ? "AOD15" : "AOD20", "1");
  const url = `${AERONET_ORIGIN}${AERONET_DAILY_PATH}?${params.toString()}`;
  assertAeronetUpstream(url);
  return url;
}

/** Reject any AERONET URL that is not one of the fixed daily-mean downloads. */
export function assertAeronetUpstream(raw: string): URL {
  const url = assertHttpsAllowlist(raw, AERONET_ORIGIN, AERONET_DAILY_PATH, "AERONET");
  assertExactKeys(url, AERONET_QUERY_KEYS, "AERONET");
  const site = url.searchParams.get("site");
  if (!site || !isAeronetSite(site)) throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET site is not allowlisted");
  if (url.searchParams.get("AVG") !== "20") throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET daily means only (AVG=20)");
  if (url.searchParams.get("if_no_html") !== "1") throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET if_no_html must be 1");
  const level15 = url.searchParams.get("AOD15") === "1" && url.searchParams.get("AOD20") == null;
  const level20 = url.searchParams.get("AOD20") === "1" && url.searchParams.get("AOD15") == null;
  if (!level15 && !level20) throw new RelayError("PATH_NOT_ALLOWED", 403, "Choose exactly one AERONET AOD level");
  const seasonOk = (Object.keys(AERONET_SEASONS) as AeronetSeasonId[]).some((id) => {
    const season = AERONET_SEASONS[id];
    return url.searchParams.get("year") === String(season.year)
      && url.searchParams.get("month") === String(season.month)
      && url.searchParams.get("day") === String(season.day)
      && url.searchParams.get("year2") === String(season.year2)
      && url.searchParams.get("month2") === String(season.month2)
      && url.searchParams.get("day2") === String(season.day2);
  });
  if (!seasonOk) throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET season is not allowlisted");
  return url;
}

export function canonicalDegree(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 180) throw new RelayError("INVALID_INPUT", 400, "Invalid coordinate");
  const text = value.toFixed(4);
  return text === "-0.0000" ? "0.0000" : text;
}

/**
 * CAMS global hourly dust, PM2.5, PM10 and AOD at 550 nm.
 * `domains=cams_global` is required: the European CAMS domain does not cover Puerto Rico.
 * Coordinates are sent at 4 decimal degrees. That is request precision, not a 0.25° sample.
 */
export function buildCamsAirQualityUrl(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
    throw new RelayError("INVALID_INPUT", 400, "Invalid coordinates");
  }
  const params = new URLSearchParams({
    latitude: canonicalDegree(lat),
    longitude: canonicalDegree(lon),
    hourly: CAMS_HOURLY_VARIABLES,
    timezone: "UTC",
    past_hours: CAMS_PAST_HOURS,
    forecast_hours: CAMS_FORECAST_HOURS,
    domains: "cams_global",
    cell_selection: "nearest",
  });
  const url = `${CAMS_AQ_ORIGIN}${CAMS_AQ_PATH}?${params.toString()}`;
  assertCamsAirQualityUpstream(url);
  return url;
}

/** Reject any air-quality URL that is not the fixed CAMS-global hourly request. */
export function assertCamsAirQualityUpstream(raw: string): URL {
  const url = assertHttpsAllowlist(raw, CAMS_AQ_ORIGIN, CAMS_AQ_PATH, "CAMS");
  assertExactKeys(url, CAMS_QUERY_KEYS, "CAMS");
  if (url.searchParams.get("hourly") !== CAMS_HOURLY_VARIABLES) throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS hourly variables are fixed");
  if (url.searchParams.get("timezone") !== "UTC") throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS timezone must be UTC");
  if (url.searchParams.get("past_hours") !== CAMS_PAST_HOURS) throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS past_hours is fixed");
  if (url.searchParams.get("forecast_hours") !== CAMS_FORECAST_HOURS) throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS forecast_hours is fixed");
  if (url.searchParams.get("domains") !== "cams_global") throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS domain must be cams_global");
  if (url.searchParams.get("cell_selection") !== "nearest") throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS cell_selection must be nearest");
  const lat = Number(url.searchParams.get("latitude"));
  const lon = Number(url.searchParams.get("longitude"));
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || url.searchParams.get("latitude") !== canonicalDegree(lat)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS latitude is not canonical");
  }
  if (!Number.isFinite(lon) || Math.abs(lon) > 180 || url.searchParams.get("longitude") !== canonicalDegree(lon)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS longitude is not canonical");
  }
  return url;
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
