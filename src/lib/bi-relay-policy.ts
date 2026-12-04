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
 * Port Call relays (View 5). Additions only: the guards above, including f2e6531, are unchanged.
 * Callers never supply an upstream URL. Each assert checks a fixed origin, path and parameter set.
 */
export const PORT_CALL_USER_AGENT = "BlueIntelligence-LandfallLedger/1.0";
export const PORT_CALL_TIMEOUT_MS = 8_000;
export const OVERPASS_TIMEOUT_MS = 25_000;
export const OVERPASS_PRIMARY_TIMEOUT_MS = 12_000;
export const PORT_CALL_CACHE_TTL_SECONDS = 86_400;

export const MACROSTRAT_ORIGIN = "https://macrostrat.org";
export const MACROSTRAT_MAP_PATH = "/api/v2/geologic_units/map";

export const WIKIPEDIA_ORIGINS = {
  en: "https://en.wikipedia.org",
  fr: "https://fr.wikipedia.org",
} as const;
export type WikiLang = keyof typeof WIKIPEDIA_ORIGINS;

export const OVERPASS_ORIGINS = {
  primary: "https://overpass-api.de",
  fallback: "https://overpass.openstreetmap.fr",
} as const;
export const OVERPASS_INTERPRETER_PATH = "/api/interpreter";
export const OVERPASS_RADIUS_M = 5000;

export const OVERPASS_FAMILIES = [
  "marketplace",
  "food-shop",
  "spa-shop",
  "soap-maker",
  "lighthouse",
  "historic",
  "tourism",
] as const;
export type OverpassFamily = (typeof OVERPASS_FAMILIES)[number];

export const OVERPASS_GROUPS = {
  food: ["marketplace", "food-shop"],
  spa: ["spa-shop", "soap-maker"],
  sights: ["lighthouse", "historic", "tourism"],
} as const;
export type OverpassGroup = keyof typeof OVERPASS_GROUPS;

export const OBIS_ORIGIN = "https://api.obis.org";
export const OBIS_CHECKLIST_PATH = "/v3/checklist";
export const OBIS_OCCURRENCE_PATH = "/v3/occurrence";
export const OBIS_HALF_DEGREE = 0.045;
export const OBIS_CHECKLIST_SIZE = "50";
export const OBIS_OCCURRENCE_SIZE = "20";

export const INATURALIST_ORIGIN = "https://api.inaturalist.org";
export const INATURALIST_SPECIES_COUNTS_PATH = "/v1/observations/species_counts";
/** iNaturalist iconic taxon Plantae. Fixed; the client cannot choose another taxon. */
export const INATURALIST_PLANTAE_TAXON_ID = "47126";
export const INATURALIST_RADIUS_KM = "5";
export const INATURALIST_PER_PAGE = "10";

const OVERPASS_FILTER: Record<OverpassFamily, string> = {
  marketplace: '["amenity"="marketplace"]',
  "food-shop": '["shop"~"^(seafood|fishmonger|farm|greengrocer|organic)$"]',
  "spa-shop": '["shop"~"^(cosmetics|herbalist)$"]',
  "soap-maker": '["craft"="soap_maker"]',
  lighthouse: '["man_made"="lighthouse"]',
  historic: '["historic"~"^(fort|castle|monument)$"]',
  tourism: '["tourism"~"^(viewpoint|museum|attraction)$"]',
};

export function roundPortCallDegree(value: number): number {
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function assertHttpsFixed(url: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} URL is not allowlisted`);
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "" || parsed.hash !== "") {
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} URL is not allowlisted`);
  }
  return parsed;
}

export function overpassQuery(family: OverpassFamily, lat: number, lon: number): string {
  const filter = OVERPASS_FILTER[family];
  const around = `(around:${OVERPASS_RADIUS_M},${lat.toFixed(4)},${lon.toFixed(4)})`;
  return `[out:json][timeout:25];(node${filter}${around};way${filter}${around};);out center tags;`;
}

export function isAllowlistedOverpassQuery(data: string): boolean {
  const match = /\(around:5000,(-?\d{1,3}\.\d{4}),(-?\d{1,3}\.\d{4})\)/.exec(data);
  if (!match) return false;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  return OVERPASS_FAMILIES.some((family) => data === overpassQuery(family, lat, lon));
}

export function overpassInterpreterUrl(origin: string, family: OverpassFamily, lat: number, lon: number): string {
  if (origin !== OVERPASS_ORIGINS.primary && origin !== OVERPASS_ORIGINS.fallback) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Overpass origin is not allowlisted");
  }
  const url = new URL(OVERPASS_INTERPRETER_PATH, origin);
  url.searchParams.set("data", overpassQuery(family, lat, lon));
  assertOverpassUpstream(url.toString());
  return url.toString();
}

export function assertOverpassUpstream(url: string): void {
  const parsed = assertHttpsFixed(url, "Overpass");
  if (parsed.origin !== OVERPASS_ORIGINS.primary && parsed.origin !== OVERPASS_ORIGINS.fallback) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Overpass origin is not allowlisted");
  }
  if (parsed.pathname !== OVERPASS_INTERPRETER_PATH) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Overpass path is not allowlisted");
  }
  const keys = [...parsed.searchParams.keys()];
  if (keys.length !== 1 || keys[0] !== "data" || parsed.searchParams.getAll("data").length !== 1) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Overpass query is not allowlisted");
  }
  if (!isAllowlistedOverpassQuery(parsed.searchParams.get("data") ?? "")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Overpass query is not allowlisted");
  }
}

export function macrostratMapUrl(lat: number, lon: number): string {
  const url = new URL(MACROSTRAT_MAP_PATH, MACROSTRAT_ORIGIN);
  url.searchParams.set("lat", lat.toFixed(4));
  url.searchParams.set("lng", lon.toFixed(4));
  assertMacrostratUpstream(url.toString());
  return url.toString();
}

export function assertMacrostratUpstream(url: string): void {
  const parsed = assertHttpsFixed(url, "Macrostrat");
  if (parsed.origin !== MACROSTRAT_ORIGIN || parsed.pathname !== MACROSTRAT_MAP_PATH) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Macrostrat URL is not allowlisted");
  }
  const keys = [...parsed.searchParams.keys()];
  if (keys.length !== 2 || !keys.includes("lat") || !keys.includes("lng")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Macrostrat parameters are not allowlisted");
  }
  if (parsed.searchParams.getAll("lat").length !== 1 || parsed.searchParams.getAll("lng").length !== 1) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Macrostrat parameters are not allowlisted");
  }
  for (const key of ["lat", "lng"]) {
    if (!/^-?\d{1,3}\.\d{4}$/.test(parsed.searchParams.get(key) ?? "")) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "Macrostrat coordinates are not allowlisted");
    }
  }
}

export function wikipediaGeoSearchUrl(lang: WikiLang, lat: number, lon: number): string {
  const url = new URL("/w/api.php", WIKIPEDIA_ORIGINS[lang]);
  url.searchParams.set("action", "query");
  url.searchParams.set("list", "geosearch");
  url.searchParams.set("gscoord", `${lat.toFixed(4)}|${lon.toFixed(4)}`);
  url.searchParams.set("gsradius", "5000");
  url.searchParams.set("gslimit", "8");
  url.searchParams.set("format", "json");
  assertWikipediaUpstream(url.toString());
  return url.toString();
}

export function wikipediaTitleSegment(title: string): string {
  const trimmed = title.trim();
  if (!/^[^/?#%\\\u0000-\u001f]{1,180}$/.test(trimmed) || trimmed.includes("..")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia title is not allowlisted");
  }
  return encodeURIComponent(trimmed.replace(/ /g, "_"));
}

export function wikipediaSummaryUrl(lang: WikiLang, title: string): string {
  const url = `${WIKIPEDIA_ORIGINS[lang]}/api/rest_v1/page/summary/${wikipediaTitleSegment(title)}`;
  assertWikipediaUpstream(url);
  return url;
}

export function assertWikipediaUpstream(url: string): void {
  const parsed = assertHttpsFixed(url, "Wikipedia");
  const origins = Object.values(WIKIPEDIA_ORIGINS) as string[];
  if (!origins.includes(parsed.origin)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia origin is not allowlisted");
  }
  if (parsed.pathname === "/w/api.php") {
    const expected = ["action", "format", "gscoord", "gslimit", "gsradius", "list"];
    const keys = [...parsed.searchParams.keys()].sort();
    if (keys.join(",") !== expected.join(",")) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia GeoSearch parameters are not allowlisted");
    }
    if (parsed.searchParams.get("action") !== "query" || parsed.searchParams.get("list") !== "geosearch") {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia GeoSearch parameters are not allowlisted");
    }
    if (parsed.searchParams.get("format") !== "json" || parsed.searchParams.get("gsradius") !== "5000" || parsed.searchParams.get("gslimit") !== "8") {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia GeoSearch parameters are not allowlisted");
    }
    if (!/^-?\d{1,3}\.\d{4}\|-?\d{1,3}\.\d{4}$/.test(parsed.searchParams.get("gscoord") ?? "")) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia GeoSearch coordinates are not allowlisted");
    }
    return;
  }
  if (!parsed.pathname.startsWith("/api/rest_v1/page/summary/")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia path is not allowlisted");
  }
  if (parsed.search !== "") throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia summary URL must not carry a query");
  let segment = parsed.pathname.slice("/api/rest_v1/page/summary/".length);
  try {
    segment = decodeURIComponent(segment);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia title is not allowlisted");
  }
  if (!segment || segment.includes("/") || segment.includes("..") || !/^[^/?#%\\\u0000-\u001f]{1,180}$/.test(segment)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia title is not allowlisted");
  }
}

export function obisBbox(lat: number, lon: number): [number, number, number, number] {
  const south = Number((lat - OBIS_HALF_DEGREE).toFixed(2));
  const north = Number((lat + OBIS_HALF_DEGREE).toFixed(2));
  const west = Number((lon - OBIS_HALF_DEGREE).toFixed(2));
  const east = Number((lon + OBIS_HALF_DEGREE).toFixed(2));
  return [west, south, east, north];
}

export function obisGeometry(lat: number, lon: number): string {
  const [west, south, east, north] = obisBbox(lat, lon);
  return `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`;
}

function obisUrl(path: string, lat: number, lon: number, redlist: boolean, size: string): string {
  const url = new URL(path, OBIS_ORIGIN);
  url.searchParams.set("geometry", obisGeometry(lat, lon));
  if (redlist) url.searchParams.set("redlist", "true");
  url.searchParams.set("size", size);
  assertObisUpstream(url.toString());
  return url.toString();
}

export function obisChecklistUrl(lat: number, lon: number): string {
  return obisUrl(OBIS_CHECKLIST_PATH, lat, lon, false, OBIS_CHECKLIST_SIZE);
}

export function obisRedlistUrl(lat: number, lon: number): string {
  return obisUrl(OBIS_CHECKLIST_PATH, lat, lon, true, OBIS_CHECKLIST_SIZE);
}

export function obisOccurrenceUrl(lat: number, lon: number): string {
  return obisUrl(OBIS_OCCURRENCE_PATH, lat, lon, true, OBIS_OCCURRENCE_SIZE);
}

export function assertObisUpstream(url: string): void {
  const parsed = assertHttpsFixed(url, "OBIS");
  if (parsed.origin !== OBIS_ORIGIN) throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS origin is not allowlisted");
  if (parsed.pathname !== OBIS_CHECKLIST_PATH && parsed.pathname !== OBIS_OCCURRENCE_PATH) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS path is not allowlisted");
  }
  const keys = [...parsed.searchParams.keys()].sort();
  const redlist = keys.includes("redlist");
  const expected = redlist ? ["geometry", "redlist", "size"] : ["geometry", "size"];
  if (keys.join(",") !== expected.join(",")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS parameters are not allowlisted");
  }
  if (redlist && parsed.searchParams.get("redlist") !== "true") {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS redlist flag is not allowlisted");
  }
  const size = parsed.searchParams.get("size");
  const sizeOk = parsed.pathname === OBIS_OCCURRENCE_PATH ? size === OBIS_OCCURRENCE_SIZE : size === OBIS_CHECKLIST_SIZE;
  if (!sizeOk) throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS page size is not allowlisted");
  assertObisGeometry(parsed.searchParams.get("geometry") ?? "");
}

function assertObisGeometry(geometry: string): void {
  const match = /^POLYGON\(\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)\)$/.exec(geometry);
  if (!match) throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS geometry is not allowlisted");
  const nums = match.slice(1).map(Number);
  if (nums.length !== 10 || nums.some((n) => !Number.isFinite(n))) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS geometry is not allowlisted");
  }
  const west = nums[0] ?? Number.NaN;
  const south = nums[1] ?? Number.NaN;
  const east = nums[2] ?? Number.NaN;
  const south2 = nums[3] ?? Number.NaN;
  const east2 = nums[4] ?? Number.NaN;
  const north = nums[5] ?? Number.NaN;
  const west2 = nums[6] ?? Number.NaN;
  const north2 = nums[7] ?? Number.NaN;
  const west3 = nums[8] ?? Number.NaN;
  const south3 = nums[9] ?? Number.NaN;
  if (south !== south2 || south !== south3 || east !== east2 || west !== west2 || west !== west3 || north !== north2 || south > north || west > east) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS geometry is not allowlisted");
  }
  const latSpan = Number((north - south).toFixed(2));
  const lonSpan = Number((east - west).toFixed(2));
  if (latSpan <= 0 || latSpan > 0.1 || lonSpan <= 0 || lonSpan > 0.1 || south < -90 || north > 90 || west < -180 || east > 180) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS geometry is not a small bbox");
  }
}

export function inaturalistSpeciesCountsUrl(lang: WikiLang, lat: number, lon: number): string {
  const url = new URL(INATURALIST_SPECIES_COUNTS_PATH, INATURALIST_ORIGIN);
  url.searchParams.set("taxon_id", INATURALIST_PLANTAE_TAXON_ID);
  url.searchParams.set("lat", lat.toFixed(4));
  url.searchParams.set("lng", lon.toFixed(4));
  url.searchParams.set("radius", INATURALIST_RADIUS_KM);
  url.searchParams.set("per_page", INATURALIST_PER_PAGE);
  url.searchParams.set("locale", lang);
  assertInaturalistUpstream(url.toString());
  return url.toString();
}

export function assertInaturalistUpstream(url: string): void {
  const parsed = assertHttpsFixed(url, "iNaturalist");
  if (parsed.origin !== INATURALIST_ORIGIN || parsed.pathname !== INATURALIST_SPECIES_COUNTS_PATH) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist URL is not allowlisted");
  }
  const keys = [...parsed.searchParams.keys()].sort();
  if (keys.join(",") !== ["lat", "lng", "locale", "per_page", "radius", "taxon_id"].join(",")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist parameters are not allowlisted");
  }
  if (parsed.searchParams.get("taxon_id") !== INATURALIST_PLANTAE_TAXON_ID) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist taxon is not allowlisted");
  }
  if (parsed.searchParams.get("radius") !== INATURALIST_RADIUS_KM || parsed.searchParams.get("per_page") !== INATURALIST_PER_PAGE) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist radius is not allowlisted");
  }
  if (parsed.searchParams.get("locale") !== "en" && parsed.searchParams.get("locale") !== "fr") {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist locale is not allowlisted");
  }
  for (const key of ["lat", "lng"]) {
    if (!/^-?\d{1,3}\.\d{4}$/.test(parsed.searchParams.get(key) ?? "")) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "iNaturalist coordinates are not allowlisted");
    }
  }
}
