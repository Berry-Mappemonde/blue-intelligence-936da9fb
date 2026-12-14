import { PRESETS } from "./places";

export const CLIMATOLOGY_TTL_SECONDS = 2_592_000;
export const MARINA_LIMIT = 250;
export const RELAY_TIMEOUT_MS = 25_000;
/** Full /api/projects catalogue. Larger than a point read and slower on a cold miss. */
export const CATALOGUE_TIMEOUT_MS = 60_000;
export const RELAY_VERSION = "bi-relay-v1";
/**
 * Bump to drop every cached /api/depth answer. d2: Blue Intelligence read
 * EMODnet's sign the wrong way round, so land altitude was cached as depth
 * (Blue-Intelligence-V3 #113). Merge only once that fix is live.
 */
export const DEPTH_CACHE_GENERATION = "d2";

export function relayReadTimeoutMs(path: string): number {
  return path === "/api/projects" ? CATALOGUE_TIMEOUT_MS : RELAY_TIMEOUT_MS;
}

export class RelayError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const published = new Set([
  "/api/place-snapshot",
  "/api/funders",
  "/api/categories",
  "/api/projects",
  "/api/marinas",
  "/api/anchorages",
  "/api/capitaineries",
  "/api/science",
  "/api/science/count",
  "/api/poe/zones",
  "/api/poe/zones/geojson",
  "/api/poe/ports",
  "/api/amp",
  "/api/route",
  "/api/noaa/aids",
  "/api/depth",
  "/api/climatology/meta",
  "/api/climatology/point",
  "/api/climatology/crossings",
  "/api/climatology/wind.geojson",
  "/api/climatology/wave.geojson",
  "/api/climatology/current.geojson",
  "/api/climatology/cyclones.geojson",
  "/tiles/bi-overlay/current.pmtiles",
]);
const runList = /^\/api\/(projects|marinas|capitaineries|amp|poe)\/runs$/;
const runData =
  /^\/api\/(projects|marinas|capitaineries|amp|poe)\/runs\/[a-zA-Z0-9_-]{1,96}\/(geojson|ports)$/;
const zoneData = /^\/api\/poe\/zones\/\d{1,10}$/;
const climateTile =
  /^\/api\/climatology\/(wind|wave|current|cyclones)\/tiles\/(\d{1,2})\/(\d{1,10})\/(\d{1,10})\.json$/;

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
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= EMODNET_EUROPE.latMin &&
    lat <= EMODNET_EUROPE.latMax &&
    lon >= EMODNET_EUROPE.lonMin &&
    lon <= EMODNET_EUROPE.lonMax
  );
}

/**
 * EMODnet also covers the eastern Caribbean (French Antilles and neighbouring
 * islands). Checked against blueintelligence.online/api/depth on 6 Dec 2026:
 * EMODnet answered (water or land) for Road Town, Anegada, Charlotte Amalie,
 * San Juan, Ponce, The Valley, Port Zante, Pointe-à-Pitre, Fort-de-France,
 * Bridgetown and Willemstad; Kingston, Havana, Nassau, Miami, Puerto Plata and
 * Cartagena had no data. Inside this box, points without data are answered as
 * no_emodnet_data.
 */
export const EMODNET_EASTERN_CARIBBEAN = {
  latMin: 10,
  latMax: 19.5,
  lonMin: -69.5,
  lonMax: -59,
} as const;

/** True where the relay should ask EMODnet at all (Europe or the eastern Caribbean). */
export function emodnetCovers(lat: number, lon: number): boolean {
  return (
    emodnetEuropeCovers(lat, lon) ||
    (Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= EMODNET_EASTERN_CARIBBEAN.latMin &&
      lat <= EMODNET_EASTERN_CARIBBEAN.latMax &&
      lon >= EMODNET_EASTERN_CARIBBEAN.lonMin &&
      lon <= EMODNET_EASTERN_CARIBBEAN.lonMax)
  );
}

/**
 * Blue Intelligence answers 200 with an `error` string when EMODnet has no
 * cell for the point: EMODnet returns an empty body, so the parse fails.
 * That is a stable "no data here", unlike a rate limit (429) or timeout,
 * which must stay a temporary error and never be cached.
 */
/**
 * How long a no_emodnet_data answer is kept. Short on purpose: an EMODnet
 * outage that returns an empty body or an HTML page produces the same parse
 * error, and must not mark a point as having no depth for 30 days.
 */
export const EMODNET_NO_DATA_TTL_SECONDS = 21_600;

export function isEmodnetNoData(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const record = data as Record<string, unknown>;
  const error = record["error"];
  return (
    typeof error === "string" &&
    error.startsWith("JSONDecodeError") &&
    record["depth_m"] == null &&
    record["on_land"] == null
  );
}

function numberParam(
  params: URLSearchParams,
  key: string,
  min: number,
  max: number,
  integer = false,
) {
  const raw = params.get(key);
  if (raw == null) return undefined;
  if (!raw.trim() || !Number.isFinite(Number(raw)))
    throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  const n = Number(raw);
  if (n < min || n > max || (integer && !Number.isInteger(n)))
    throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  params.set(key, String(n));
  return n;
}

export function parseBbox(raw: string): [number, number, number, number] {
  const values = raw.split(",");
  if (values.length !== 4 || values.some((v) => !v.trim()))
    throw new RelayError("INVALID_INPUT", 400, "Invalid bbox");
  const [west, south, east, north] = values.map(Number);
  if (
    west == null ||
    south == null ||
    east == null ||
    north == null ||
    ![west, south, east, north].every(Number.isFinite) ||
    west < -180 ||
    west > 180 ||
    east < -180 ||
    east > 180 ||
    south < -90 ||
    north > 90 ||
    south > north
  )
    throw new RelayError("INVALID_INPUT", 400, "Invalid bbox");
  // west > east is a valid antimeridian-crossing viewport.
  return [west, south, east, north];
}

export function normalizeRelayRequest(request: Request) {
  if (!["GET", "HEAD"].includes(request.method))
    throw new RelayError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET and HEAD only");
  const url = new URL(request.url);
  const path = url.pathname;
  if (
    !published.has(path) &&
    !runList.test(path) &&
    !runData.test(path) &&
    !zoneData.test(path) &&
    !climateTile.test(path)
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "This path is not published data");
  }
  if (/^\/api\/marinas\/runs\//.test(path))
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Use the bounded published marina snapshot");
  const tile = path.match(climateTile);
  if (tile) {
    const z = Number(tile[2]),
      x = Number(tile[3]),
      y = Number(tile[4]);
    if (z > 14 || x >= 2 ** z || y >= 2 ** z)
      throw new RelayError("INVALID_INPUT", 400, "Invalid tile coordinates");
  }
  const params = new URLSearchParams(url.search);
  let allowed: string[] = [];
  if (path.startsWith("/api/climatology/")) {
    allowed = ["month", "product", "version", "stat", "spacing_deg"];
    if (path.endsWith("/point")) allowed.push("lat", "lon");
    if (path.endsWith("/crossings")) allowed.push("lat1", "lon1", "lat2", "lon2");
  } else if (path === "/api/place-snapshot") allowed = ["preset", "type", "place", "gen"];
  else if (path === "/api/depth") allowed = ["lat", "lon"];
  else if (path === "/api/marinas") allowed = ["bbox", "limit", "q"];
  else if (path === "/api/amp" || path === "/api/noaa/aids") allowed = ["bbox"];
  else if (path === "/api/capitaineries") allowed = ["visible"];
  else if (path === "/api/projects" || path === "/api/funders") allowed = ["visible"];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1)
      throw new RelayError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
  }
  const month = numberParam(params, "month", 1, 12, true);
  if (
    path === "/api/place-snapshot" &&
    (!["pr-usvi", "nyc", "world"].includes(params.get("preset") || "") ||
      !["port", "marina", "mpa"].includes(params.get("type") || "") ||
      // eslint-disable-next-line no-control-regex
      (params.has("place") && !/^[^\x00-\x1f]{1,160}$/.test(params.get("place") || "")))
  ) {
    throw new RelayError("INVALID_INPUT", 400, "Invalid place snapshot parameters");
  }
  // Cache-buster only. Storage still uses the server's SNAPSHOT_CACHE_GEN, not this value.
  if (
    path === "/api/place-snapshot" &&
    params.has("gen") &&
    !/^[A-Za-z0-9._-]{1,64}$/.test(params.get("gen") || "")
  ) {
    throw new RelayError("INVALID_INPUT", 400, "Invalid place snapshot parameters");
  }
  numberParam(params, "spacing_deg", 0.25, 30);
  numberParam(params, "limit", 1, MARINA_LIMIT, true);
  if (params.has("bbox")) parseBbox(params.get("bbox") || "");
  if (path === "/api/noaa/aids" && !params.has("bbox"))
    throw new RelayError("INVALID_INPUT", 400, "bbox required");
  // Review mode asks ?visible=true. The public relay only has published offices,
  // so that flag is dropped instead of rejecting the catalogue with 400.
  if (path === "/api/capitaineries" && params.get("visible") === "true") params.delete("visible");
  if (params.has("visible") && params.get("visible") !== "false")
    throw new RelayError("INVALID_INPUT", 400, "Only published records are available");
  if (
    params.has("stat") &&
    !["mean", "p50", "p90", "average", "rose"].includes(params.get("stat") || "")
  )
    throw new RelayError("INVALID_INPUT", 400, "Invalid statistic");
  for (const key of ["product", "version"]) {
    if (params.has(key) && !/^[a-zA-Z0-9_.-]{1,80}$/.test(params.get(key) || ""))
      throw new RelayError("INVALID_INPUT", 400, `Invalid ${key}`);
  }
  if ((params.get("q") || "").length > 120)
    throw new RelayError("INVALID_INPUT", 400, "Search is too long");
  let requested: { lat: number; lon: number } | undefined;
  let sampled: { lat: number; lon: number } | undefined;
  if (path.endsWith("/climatology/point")) {
    const lat = numberParam(params, "lat", -90, 90),
      lon = numberParam(params, "lon", -180, 180);
    if (lat == null || lon == null || month == null)
      throw new RelayError("INVALID_INPUT", 400, "lat, lon and month required");
    requested = { lat, lon };
    sampled = { lat: roundQuarterDegree(lat), lon: roundQuarterDegree(lon) };
    params.set("lat", String(sampled.lat));
    params.set("lon", String(sampled.lon));
  }
  if (path.endsWith("/climatology/crossings")) {
    for (const key of ["lat1", "lon1", "lat2", "lon2"]) {
      const value = numberParam(
        params,
        key,
        key.startsWith("lat") ? -90 : -180,
        key.startsWith("lat") ? 90 : 180,
      );
      if (value == null) throw new RelayError("INVALID_INPUT", 400, "Leg coordinates required");
      params.set(key, String(roundQuarterDegree(value)));
    }
  }
  const depth = path === "/api/depth";
  if (depth) {
    // Depth keeps the upstream's own 4-decimal precision: quarter-degree
    // rounding would sample a different seabed point.
    const lat = numberParam(params, "lat", -90, 90),
      lon = numberParam(params, "lon", -180, 180);
    if (lat == null || lon == null)
      throw new RelayError("INVALID_INPUT", 400, "lat and lon required");
    params.set("lat", String(Number(lat.toFixed(4))));
    params.set("lon", String(Number(lon.toFixed(4))));
  }
  params.sort();
  return {
    path,
    params,
    requested,
    sampled,
    depth,
    climatology: path.startsWith("/api/climatology/"),
    key: depth
      ? `${RELAY_VERSION}:${DEPTH_CACHE_GENERATION}:${path}?${params.toString()}`
      : `${RELAY_VERSION}:${path}?${params.toString()}`,
  };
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
  if (parts.length < 1 || parts.length > OPEN_METEO_MAX_POINTS)
    rejectRelayUrl("Invalid coordinate list", 400);
  return parts.map((part) => {
    if (!/^-?\d+(?:\.\d+)?$/.test(part)) rejectRelayUrl("Invalid coordinate list", 400);
    const value = Number(part);
    if (!Number.isFinite(value) || value < min || value > max)
      rejectRelayUrl("Invalid coordinate list", 400);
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
  const match =
    /^AFAI\[\(last\)\]\[\(([0-9]+(?:\.[0-9]+)?)\):\(([0-9]+(?:\.[0-9]+)?)\)\]\[\((-?[0-9]+(?:\.[0-9]+)?)\):\((-?[0-9]+(?:\.[0-9]+)?)\)\]$/.exec(
      query,
    );
  if (!match) rejectRelayUrl("AFAI query is not the fixed last-step window");
  const south = Number(match[1]);
  const north = Number(match[2]);
  const west = Number(match[3]);
  const east = Number(match[4]);
  if (!(south < north) || !(west < east) || north - south > 1 || east - west > 1) {
    rejectRelayUrl("AFAI window is too large", 400);
  }
  if (south < 0 || north > 38 || west < -98 || east > -38)
    rejectRelayUrl("AFAI window is outside the dataset", 400);
}

function assertOpenMeteoCommon(url: URL, hourly: string) {
  if (url.searchParams.get("hourly") !== hourly)
    rejectRelayUrl("Open-Meteo variables are not allowlisted");
  if (url.searchParams.get("forecast_days") !== "8")
    rejectRelayUrl("Open-Meteo forecast length is not allowlisted");
  if (url.searchParams.get("timezone") !== "GMT")
    rejectRelayUrl("Open-Meteo timezone is not allowlisted");
  if (url.searchParams.get("wind_speed_unit") !== "ms")
    rejectRelayUrl("Open-Meteo speed unit is not allowlisted");
  if (url.searchParams.get("timeformat") !== "iso8601")
    rejectRelayUrl("Open-Meteo time format is not allowlisted");
  const lat = parseCoordList(url.searchParams.get("latitude"), -90, 90);
  const lon = parseCoordList(url.searchParams.get("longitude"), -180, 180);
  if (lat.length !== lon.length) rejectRelayUrl("Open-Meteo coordinate lists do not match", 400);
}

/** Fixed Open-Meteo Marine current request. No API key and no client-supplied URL. */
export function assertOpenMeteoMarineUrl(raw: string): void {
  const url = parseFixedHttps(raw);
  if (url.origin !== OPEN_METEO_MARINE_ORIGIN || url.pathname !== "/v1/marine")
    rejectRelayUrl("Marine host is not allowlisted");
  assertExactParams(url, [
    "latitude",
    "longitude",
    "hourly",
    "forecast_days",
    "cell_selection",
    "timezone",
    "wind_speed_unit",
    "timeformat",
  ]);
  if (url.searchParams.get("cell_selection") !== "sea")
    rejectRelayUrl("Marine cell selection is not allowlisted");
  assertOpenMeteoCommon(url, OPEN_METEO_MARINE_HOURLY);
}

/** Fixed Open-Meteo Forecast 10 m wind request. No API key and no client-supplied URL. */
export function assertOpenMeteoForecastUrl(raw: string): void {
  const url = parseFixedHttps(raw);
  if (url.origin !== OPEN_METEO_FORECAST_ORIGIN || url.pathname !== "/v1/forecast")
    rejectRelayUrl("Forecast host is not allowlisted");
  assertExactParams(url, [
    "latitude",
    "longitude",
    "hourly",
    "forecast_days",
    "timezone",
    "wind_speed_unit",
    "timeformat",
  ]);
  assertOpenMeteoCommon(url, OPEN_METEO_FORECAST_HOURLY);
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

const AERONET_QUERY_KEYS = [
  "site",
  "year",
  "month",
  "day",
  "year2",
  "month2",
  "day2",
  "AOD15",
  "AOD20",
  "AVG",
  "if_no_html",
] as const;
const CAMS_QUERY_KEYS = [
  "latitude",
  "longitude",
  "hourly",
  "timezone",
  "past_hours",
  "forecast_hours",
  "domains",
  "cell_selection",
] as const;

function assertHttpsAllowlist(raw: string, origin: string, pathname: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} URL is not absolute`);
  }
  if (url.protocol !== "https:" || url.origin !== origin)
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} origin is not allowlisted`);
  if (url.pathname !== pathname)
    throw new RelayError("PATH_NOT_ALLOWED", 403, `${label} path is not allowlisted`);
  if (url.username || url.password || url.hash)
    throw new RelayError(
      "PATH_NOT_ALLOWED",
      403,
      `${label} URL must not carry credentials or a fragment`,
    );
  return url;
}

export const CMEMS_WMTS_ORIGIN = "https://wmts.marine.copernicus.eu";
/** Coastal SDB composite, dataset revision 202511, variable height. The earlier /elevation identifier is not in the catalogue. */
export const CMEMS_COASTAL_SDB_LAYER =
  "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001/cmems_obs-sdb_glo_phy_comp_my_100m-l4-s2_static_202511/height";
export const EO_UPSTREAM_HOSTS = [
  new URL(CMEMS_WMTS_ORIGIN).hostname,
  "gibs.earthdata.nasa.gov",
  "identity.dataspace.copernicus.eu",
  "urs.earthdata.nasa.gov",
  "sh.dataspace.copernicus.eu",
  "catalogue.dataspace.copernicus.eu",
  "stac.dataspace.copernicus.eu",
  "cmr.earthdata.nasa.gov",
  "eonet.gsfc.nasa.gov",
  "power.larc.nasa.gov",
  "api.nasa.gov",
  "firms.modaps.eosdis.nasa.gov",
  "openveda.cloud",
  "harmony.earthdata.nasa.gov",
  "seabass.gsfc.nasa.gov",
  "gpm1.gesdisc.eosdis.nasa.gov",
] as const;

export function isAllowlistedEoHost(hostname: string): boolean {
  return EO_UPSTREAM_HOSTS.some((host) => host === hostname.toLowerCase());
}

export function assertCmemsPointUpstream(raw: string): URL {
  const url = assertHttpsAllowlist(raw, CMEMS_WMTS_ORIGIN, "/teroWmts", "CMEMS WMTS");
  const keys = [
    "SERVICE",
    "REQUEST",
    "VERSION",
    "LAYER",
    "TILEMATRIXSET",
    "TILEMATRIX",
    "TILEROW",
    "TILECOL",
    "I",
    "J",
    "INFOFORMAT",
  ];
  assertExactKeys(url, keys, "CMEMS WMTS");
  if (
    keys.some((key) => !url.searchParams.has(key)) ||
    url.searchParams.get("SERVICE") !== "WMTS" ||
    url.searchParams.get("REQUEST") !== "GetFeatureInfo" ||
    url.searchParams.get("VERSION") !== "1.0.0" ||
    url.searchParams.get("TILEMATRIXSET") !== "EPSG:3857" ||
    url.searchParams.get("INFOFORMAT") !== "application/json" ||
    url.searchParams.get("LAYER") !== CMEMS_COASTAL_SDB_LAYER
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CMEMS point query is not allowlisted");
  }
  return url;
}

export function cmemsPointCoordinates(url: URL): { lat: number; lon: number } {
  const maxLat = 85.05112877;
  assertExactKeys(url, ["lat", "lon"], "CMEMS point");
  const lat = numberParam(url.searchParams, "lat", -maxLat, maxLat);
  const lon = numberParam(url.searchParams, "lon", -180, 180);
  if (lat === undefined || lon === undefined)
    throw new RelayError("INVALID_INPUT", 400, "Latitude and longitude are required");
  return { lat, lon };
}

function assertExactKeys(url: URL, allowed: readonly string[], label: string) {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        `${label} parameter is not allowlisted: ${key}`,
      );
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
export function buildAeronetDailyUrl(
  site: AeronetSiteId,
  level: AeronetLevelId,
  season: AeronetSeasonId,
): string {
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
  if (!site || !isAeronetSite(site))
    throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET site is not allowlisted");
  if (url.searchParams.get("AVG") !== "20")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET daily means only (AVG=20)");
  if (url.searchParams.get("if_no_html") !== "1")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET if_no_html must be 1");
  const level15 = url.searchParams.get("AOD15") === "1" && url.searchParams.get("AOD20") == null;
  const level20 = url.searchParams.get("AOD20") === "1" && url.searchParams.get("AOD15") == null;
  if (!level15 && !level20)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Choose exactly one AERONET AOD level");
  const seasonOk = (Object.keys(AERONET_SEASONS) as AeronetSeasonId[]).some((id) => {
    const season = AERONET_SEASONS[id];
    return (
      url.searchParams.get("year") === String(season.year) &&
      url.searchParams.get("month") === String(season.month) &&
      url.searchParams.get("day") === String(season.day) &&
      url.searchParams.get("year2") === String(season.year2) &&
      url.searchParams.get("month2") === String(season.month2) &&
      url.searchParams.get("day2") === String(season.day2)
    );
  });
  if (!seasonOk) throw new RelayError("PATH_NOT_ALLOWED", 403, "AERONET season is not allowlisted");
  return url;
}

export function canonicalDegree(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 180)
    throw new RelayError("INVALID_INPUT", 400, "Invalid coordinate");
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
  if (url.searchParams.get("hourly") !== CAMS_HOURLY_VARIABLES)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS hourly variables are fixed");
  if (url.searchParams.get("timezone") !== "UTC")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS timezone must be UTC");
  if (url.searchParams.get("past_hours") !== CAMS_PAST_HOURS)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS past_hours is fixed");
  if (url.searchParams.get("forecast_hours") !== CAMS_FORECAST_HOURS)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS forecast_hours is fixed");
  if (url.searchParams.get("domains") !== "cams_global")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS domain must be cams_global");
  if (url.searchParams.get("cell_selection") !== "nearest")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS cell_selection must be nearest");
  const lat = Number(url.searchParams.get("latitude"));
  const lon = Number(url.searchParams.get("longitude"));
  if (
    !Number.isFinite(lat) ||
    Math.abs(lat) > 90 ||
    url.searchParams.get("latitude") !== canonicalDegree(lat)
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS latitude is not canonical");
  }
  if (
    !Number.isFinite(lon) ||
    Math.abs(lon) > 180 ||
    url.searchParams.get("longitude") !== canonicalDegree(lon)
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CAMS longitude is not canonical");
  }
  return url;
}

/**
 * M7 saltwater intrusion.
 * Additions only: existing relay guards in this file are unchanged.
 * Fixed hosts and paths. The relay never accepts a client-supplied URL.
 */
export const SALT_RELAY_TIMEOUT_MS = 8_000;
/** Per-source limit inside the 8 s ceiling: one slow source no longer discards the others. */
export const SALT_SOURCE_TIMEOUT_MS = 5_000;
export const SALT_USGS_OGC_ORIGIN = "https://api.waterdata.usgs.gov";
export const SALT_USGS_IV_ORIGIN = "https://waterservices.usgs.gov";
export const SALT_COOPS_ORIGIN = "https://api.tidesandcurrents.noaa.gov";
export const SALT_OGC_LATEST_CONTINUOUS_PATH = "/ogcapi/v0/collections/latest-continuous/items";
export const SALT_OGC_FIELD_MEASUREMENTS_PATH = "/ogcapi/v0/collections/field-measurements/items";
export const SALT_OGC_MONITORING_LOCATIONS_PATH =
  "/ogcapi/v0/collections/monitoring-locations/items";
export const SALT_IV_PATH = "/nwis/iv/";
export const SALT_COOPS_STATIONS_PATH = "/mdapi/prod/webapi/stations.json";
export const SALT_COOPS_DATAGETTER_PATH = "/api/prod/datagetter";
export const SALT_PARAMETERS = ["00010", "00060", "00095", "72019"] as const;
export const SALT_EXCLUDED_PARAMETERS = ["90410"] as const;
export const SALT_WINDOW_DEG = 0.1;
export const COOPS_SEARCH_RADIUS_KM = 50;

const SALT_PARAMETER_SET = new Set<string>(SALT_PARAMETERS);
const SALT_HOSTS = new Set([
  "api.waterdata.usgs.gov",
  "waterservices.usgs.gov",
  "api.tidesandcurrents.noaa.gov",
]);
const SALT_DATUMS_PATH = /^\/mdapi\/prod\/webapi\/stations\/\d{7}\/datums\.json$/;

export function saltWindow(
  lat: number,
  lon: number,
): { bbox: string; west: string; south: string; east: string; north: string } {
  const west = (lon - SALT_WINDOW_DEG).toFixed(4);
  const south = (lat - SALT_WINDOW_DEG).toFixed(4);
  const east = (lon + SALT_WINDOW_DEG).toFixed(4);
  const north = (lat + SALT_WINDOW_DEG).toFixed(4);
  return { west, south, east, north, bbox: `${west},${south},${east},${north}` };
}

export function saltLatestContinuousUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({
    f: "json",
    bbox: window.bbox,
    limit: "100",
    parameter_code: "00010,00060,00095",
  });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_LATEST_CONTINUOUS_PATH}?${params}`;
}

export function saltFieldMeasurementUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({
    f: "json",
    bbox: window.bbox,
    limit: "50",
    parameter_code: "72019",
  });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_FIELD_MEASUREMENTS_PATH}?${params}`;
}

export function saltMonitoringLocationsUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({ f: "json", bbox: window.bbox, limit: "100" });
  return `${SALT_USGS_OGC_ORIGIN}${SALT_OGC_MONITORING_LOCATIONS_PATH}?${params}`;
}

export function saltIvWellsUrl(lat: number, lon: number): string {
  const window = saltWindow(lat, lon);
  const params = new URLSearchParams({
    format: "json",
    bBox: window.bbox,
    parameterCd: "72019",
    siteStatus: "all",
  });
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
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !SALT_HOSTS.has(url.hostname) ||
    href.includes("gwlevels") ||
    href.includes("90410") ||
    href.includes("product=salinity")
  ) {
    throw new RelayError(
      "PATH_NOT_ALLOWED",
      403,
      "Saltwater relay host, legacy gwlevels, parameter 90410, or CO-OPS salinity is not allowlisted",
    );
  }
  const path = url.pathname;
  if (url.hostname === "api.waterdata.usgs.gov") {
    const allowed: readonly string[] = [
      SALT_OGC_LATEST_CONTINUOUS_PATH,
      SALT_OGC_FIELD_MEASUREMENTS_PATH,
      SALT_OGC_MONITORING_LOCATIONS_PATH,
    ];
    if (!allowed.includes(path))
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "USGS OGC path is not allowlisted for saltwater intrusion",
      );
    const parameter = url.searchParams.get("parameter_code");
    if (parameter && parameter.split(",").some((code) => !SALT_PARAMETER_SET.has(code))) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "USGS parameter is not allowlisted for saltwater intrusion",
      );
    }
  } else if (url.hostname === "waterservices.usgs.gov") {
    if (path !== "/nwis/iv/" && path !== "/nwis/iv")
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV path is not allowlisted");
    const parameter = url.searchParams.get("parameterCd") ?? "";
    if (!parameter || parameter.split(",").some((code) => !SALT_PARAMETER_SET.has(code))) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV parameter is not allowlisted");
    }
    const sites = url.searchParams.get("sites");
    if (sites != null && !/^\d{8,15}(,\d{8,15}){0,2}$/.test(sites)) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "USGS IV site list is not allowlisted");
    }
  } else if (path === SALT_COOPS_STATIONS_PATH) {
    if (url.searchParams.get("type") !== "waterlevels")
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "CO-OPS station catalog type is not allowlisted",
      );
  } else if (SALT_DATUMS_PATH.test(path)) {
    if (url.searchParams.get("units") !== "metric")
      throw new RelayError("PATH_NOT_ALLOWED", 403, "CO-OPS datums units are fixed to metric");
  } else if (path === SALT_COOPS_DATAGETTER_PATH) {
    if (
      url.searchParams.get("product") !== "water_level" ||
      url.searchParams.get("datum") !== "MSL" ||
      url.searchParams.get("time_zone") !== "gmt" ||
      url.searchParams.get("units") !== "metric" ||
      url.searchParams.get("format") !== "json" ||
      url.searchParams.get("date") !== "latest" ||
      !/^\d{7}$/.test(url.searchParams.get("station") ?? "")
    ) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "CO-OPS water_level query is not the fixed request",
      );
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
  if (raw == null || !raw.trim() || !Number.isFinite(Number(raw)))
    throw new RelayError("INVALID_INPUT", 400, `Invalid ${name}`);
  const n = Number(raw);
  if (n < min || n > max) throw new RelayError("INVALID_INPUT", 400, `Invalid ${name}`);
  return n;
}

export function normalizeSaltIntrusionRequest(request: Request): SaltIntrusionQuery {
  if (request.method !== "GET")
    throw new RelayError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET only");
  const url = new URL(request.url);
  if (url.pathname !== "/api/salt-intrusion")
    throw new RelayError("PATH_NOT_ALLOWED", 404, "Unknown saltwater route");
  for (const key of url.searchParams.keys()) {
    if ((key !== "lat" && key !== "lon") || url.searchParams.getAll(key).length !== 1) {
      throw new RelayError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  const requestedLat = readSaltCoord(url.searchParams.get("lat"), -90, 90, "lat");
  const requestedLon = readSaltCoord(url.searchParams.get("lon"), -180, 180, "lon");
  if (
    requestedLat > 89.9 ||
    requestedLat < -89.9 ||
    requestedLon > 179.9 ||
    requestedLon < -179.9
  ) {
    throw new RelayError(
      "INVALID_INPUT",
      400,
      "Saltwater window must stay inside ±89.9° and off the antimeridian",
    );
  }
  const lat = Number(requestedLat.toFixed(4));
  const lon = Number(requestedLon.toFixed(4));
  return {
    requestedLat,
    requestedLon,
    lat,
    lon,
    key: `salt:v1:${lat.toFixed(4)},${lon.toFixed(4)}`,
  };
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
  if (parsed.origin !== NHC_UPSTREAM_ORIGIN)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC origin is not allowlisted");
  if (!(NHC_UPSTREAM_PATHS as readonly string[]).includes(parsed.pathname)) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "NHC path is not allowlisted");
  }
  if (
    parsed.search !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.hash !== ""
  ) {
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
  if (!/^[-+]?\d+\.\d{4}$/.test(text))
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch coordinate is not allowlisted");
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
  if (
    parsed.origin !== COASTWATCH_ERDDAP_ORIGIN ||
    parsed.username ||
    parsed.password ||
    parsed.hash
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch host is not allowlisted");
  }
  const path = /^\/erddap\/griddap\/([A-Za-z0-9]+)\.csv$/.exec(parsed.pathname);
  const dataset = path?.[1];
  if (!dataset) throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch path is not allowlisted");
  const variable =
    dataset === COASTWATCH_CHL_DATASET
      ? COASTWATCH_CHL_VARIABLE
      : COASTWATCH_KD_DATASET_SET.has(dataset)
        ? COASTWATCH_KD_VARIABLE
        : null;
  if (!variable)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch dataset is not allowlisted");
  let query = "";
  try {
    query = decodeURIComponent(
      parsed.search.startsWith("?") ? parsed.search.slice(1) : parsed.search,
    );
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
  if (!time || !lat || !lon)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch query is not allowlisted");
  coastWatchCoord(lat, -90, 90);
  coastWatchCoord(lon, -180, 180);
  if (time !== "(last)") {
    const range =
      /^\((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\):1:\((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\)$/.exec(
        time,
      );
    const start = range?.[1];
    const end = range?.[2];
    const startMs = start ? Date.parse(start) : Number.NaN;
    const endMs = end ? Date.parse(end) : Number.NaN;
    if (
      !start ||
      !end ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs < startMs ||
      endMs - startMs > COASTWATCH_MAX_WINDOW_MS
    ) {
      throw new RelayError("PATH_NOT_ALLOWED", 403, "CoastWatch time window is not allowlisted");
    }
  }
  return { dataset, variable };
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
export const OPEN_METEO_SEDIMENT_MARINE_HOURLY =
  "wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period,wind_wave_height,wind_wave_direction,wind_wave_period,ocean_current_velocity,ocean_current_direction";
export const OPEN_METEO_MARINE_CURRENT =
  "wave_height,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction";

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
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash)
    rejectSediment();
  if (parsed.host === NDBC_SEDIMENT_HOST) {
    const match = /^\/data\/realtime2\/(\d{5})\.(txt|spec|adcp|ocean)$/.exec(parsed.pathname);
    if (!match || parsed.search) rejectSediment();
    if (!NDBC_ID_SET.has(match[1] ?? "") || !NDBC_SUFFIX_SET.has(match[2] ?? "")) rejectSediment();
    return;
  }
  if (parsed.host === OPEN_METEO_MARINE_HOST) {
    if (parsed.pathname !== "/v1/marine") rejectSediment();
    const allowed = [
      "latitude",
      "longitude",
      "hourly",
      "current",
      "timezone",
      "forecast_days",
      "cell_selection",
    ];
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
    if (singleQuery(parsed, "hourly") !== OPEN_METEO_SEDIMENT_MARINE_HOURLY) rejectSediment();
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
      const allowed = new Set([
        "f",
        "parameter_code",
        "limit",
        bbox ? "bbox" : "monitoring_location_id",
      ]);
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
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.hash !== ""
  ) {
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
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return false;
  return OVERPASS_FAMILIES.some((family) => data === overpassQuery(family, lat, lon));
}

export function overpassInterpreterUrl(
  origin: string,
  family: OverpassFamily,
  lat: number,
  lon: number,
): string {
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
  if (
    parsed.searchParams.getAll("lat").length !== 1 ||
    parsed.searchParams.getAll("lng").length !== 1
  ) {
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
  // eslint-disable-next-line no-control-regex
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
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "Wikipedia GeoSearch parameters are not allowlisted",
      );
    }
    if (
      parsed.searchParams.get("action") !== "query" ||
      parsed.searchParams.get("list") !== "geosearch"
    ) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "Wikipedia GeoSearch parameters are not allowlisted",
      );
    }
    if (
      parsed.searchParams.get("format") !== "json" ||
      parsed.searchParams.get("gsradius") !== "5000" ||
      parsed.searchParams.get("gslimit") !== "8"
    ) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "Wikipedia GeoSearch parameters are not allowlisted",
      );
    }
    if (!/^-?\d{1,3}\.\d{4}\|-?\d{1,3}\.\d{4}$/.test(parsed.searchParams.get("gscoord") ?? "")) {
      throw new RelayError(
        "PATH_NOT_ALLOWED",
        403,
        "Wikipedia GeoSearch coordinates are not allowlisted",
      );
    }
    return;
  }
  if (!parsed.pathname.startsWith("/api/rest_v1/page/summary/")) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia path is not allowlisted");
  }
  if (parsed.search !== "")
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia summary URL must not carry a query");
  let segment = parsed.pathname.slice("/api/rest_v1/page/summary/".length);
  try {
    segment = decodeURIComponent(segment);
  } catch {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "Wikipedia title is not allowlisted");
  }
  if (
    !segment ||
    segment.includes("/") ||
    segment.includes("..") ||
    // eslint-disable-next-line no-control-regex
    !/^[^/?#%\\\u0000-\u001f]{1,180}$/.test(segment)
  ) {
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
  if (parsed.origin !== OBIS_ORIGIN)
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS origin is not allowlisted");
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
  const sizeOk =
    parsed.pathname === OBIS_OCCURRENCE_PATH
      ? size === OBIS_OCCURRENCE_SIZE
      : size === OBIS_CHECKLIST_SIZE;
  if (!sizeOk) throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS page size is not allowlisted");
  assertObisGeometry(parsed.searchParams.get("geometry") ?? "");
}

function assertObisGeometry(geometry: string): void {
  const match =
    /^POLYGON\(\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)\)$/.exec(
      geometry,
    );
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
  if (
    south !== south2 ||
    south !== south3 ||
    east !== east2 ||
    west !== west2 ||
    west !== west3 ||
    north !== north2 ||
    south > north ||
    west > east
  ) {
    throw new RelayError("PATH_NOT_ALLOWED", 403, "OBIS geometry is not allowlisted");
  }
  const latSpan = Number((north - south).toFixed(2));
  const lonSpan = Number((east - west).toFixed(2));
  if (
    latSpan <= 0 ||
    latSpan > 0.1 ||
    lonSpan <= 0 ||
    lonSpan > 0.1 ||
    south < -90 ||
    north > 90 ||
    west < -180 ||
    east > 180
  ) {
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
  if (
    parsed.searchParams.get("radius") !== INATURALIST_RADIUS_KM ||
    parsed.searchParams.get("per_page") !== INATURALIST_PER_PAGE
  ) {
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
