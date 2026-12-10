// Browser-safe, pure parsing and statistics for EarthScope stations, GNSS and USGS earthquakes.
// Shared by the server relays and tests; never performs network requests.
export class PartnerError extends Error {
  readonly searchUrl?: string;
  /** HTTP status of the upstream answer behind this error, when there was one (drives the 5xx retry). */
  upstreamStatus?: number;
  constructor(
    public code: string,
    public status: number,
    message: string,
    searchUrl?: string,
  ) {
    super(message);
    if (searchUrl !== undefined) this.searchUrl = searchUrl;
  }
}

export const STATION_MAX_KM = 100,
  STATION_MAX_ROWS = 25;
export const GNSS_MAX_KM = 100,
  GNSS_MAX_SITES = 10,
  GNSS_VELOCITY_SITES = 3;
export const QUAKE_MAX_KM = 150,
  QUAKE_WINDOWS = [30, 365] as const,
  QUAKE_LIMIT = 100,
  QUAKE_MIN_MAG = 2.5;
export const MIN_SPAN_YEARS = 3,
  MIN_EPOCHS = 100,
  DAYS_PER_YEAR = 365.25;
export const GNSS_FRAME = "NAM14",
  GNSS_CENTER = "cwu";

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = Math.PI / 180,
    dLat = (lat2 - lat1) * r,
    dLon = (lon2 - lon1) * r;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}
const num = (v: string | undefined) => {
  if (v == null || !v.trim() || v.trim() === "NULL") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const iso = (v: string | undefined) => {
  const t = v?.trim();
  if (!t) return null;
  const d = new Date(/Z$|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * EarthScope lists synthetic stations (network SY, site name "... synthetic",
 * start 1900-01-01) that mirror real stations for seismogram synthesis. They
 * are not instruments, so they are dropped before counting or capping.
 */
export const isSyntheticStation = (network: string, name: string) =>
  network.toUpperCase() === "SY" || /\bsynthetic\b/i.test(name);

export interface StationRow {
  network: string;
  station: string;
  name: string;
  lat: number;
  lon: number;
  elevationM: number | null;
  start: string | null;
  end: string | null;
  operating: boolean;
  distanceKm: number;
}
export function parseFdsnStationText(text: string, lat: number, lon: number, now = Date.now()) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length || !/^#\s*Network\s*\|\s*Station\s*\|/i.test(lines[0]!))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid FDSN station text");
  const rows: StationRow[] = [];
  for (const line of lines.slice(1)) {
    if (line.startsWith("#")) continue;
    const p = line.split("|");
    if (p.length < 8) throw new PartnerError("PARSE_FAILURE", 502, "Invalid FDSN station row");
    const la = num(p[2]),
      lo = num(p[3]);
    if (la == null || lo == null)
      throw new PartnerError("PARSE_FAILURE", 502, "Invalid FDSN coordinates");
    if (isSyntheticStation(p[0]!.trim(), p[5]!.trim())) continue;
    const end = iso(p[7]);
    rows.push({
      network: p[0]!.trim(),
      station: p[1]!.trim(),
      lat: la,
      lon: lo,
      elevationM: num(p[4]),
      name: p[5]!.trim(),
      start: iso(p[6]),
      end,
      operating: !end || Date.parse(end) > now,
      distanceKm: Math.round(haversineKm(lat, lon, la, lo) * 10) / 10,
    });
  }
  rows.sort(
    (a, b) =>
      a.distanceKm - b.distanceKm ||
      a.network.localeCompare(b.network) ||
      a.station.localeCompare(b.station),
  );
  const within = rows.filter((r) => r.distanceKm <= STATION_MAX_KM);
  return {
    total: within.length,
    stations: within.slice(0, STATION_MAX_ROWS),
    truncated: within.length > STATION_MAX_ROWS,
  };
}

export interface GnssSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  firstSession: string | null;
  lastSession: string | null;
  networks: string[];
  distanceKm: number;
}
export function parseGnssSites(text: string, lat: number, lon: number) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = lines.find((l) => l.startsWith("#fields="));
  if (!header) throw new PartnerError("PARSE_FAILURE", 502, "Invalid GNSS metadata");
  const names = header
    .slice(8)
    .split(",")
    .map((f) => f.replace(/\[.*$/, "").trim());
  const col = (n: string) => {
    const i = names.indexOf(n);
    if (i < 0) throw new PartnerError("PARSE_FAILURE", 502, `GNSS metadata lacks ${n}`);
    return i;
  };
  const [cId, cName, cLat, cLon, cStart, cStop] = [
    "ID",
    "station_name",
    "latitude",
    "longitude",
    "session_start_time",
    "session_stop_time",
  ].map(col) as number[];
  const cNet = names.indexOf("networks");
  const sites = new Map<string, GnssSite>();
  for (const line of lines) {
    if (line.startsWith("#")) continue;
    const p = line.split(","),
      id = p[cId!]?.trim() ?? "",
      la = num(p[cLat!]),
      lo = num(p[cLon!]);
    if (!/^[A-Z0-9]{4}$/.test(id) || la == null || lo == null) continue;
    const s = sites.get(id) ?? {
      id,
      name: p[cName!]?.trim() ?? id,
      lat: la,
      lon: lo,
      firstSession: null,
      lastSession: null,
      networks: [],
      distanceKm: Math.round(haversineKm(lat, lon, la, lo) * 10) / 10,
    };
    const a = iso(p[cStart!]),
      b = iso(p[cStop!]);
    if (a && (!s.firstSession || a < s.firstSession)) s.firstSession = a;
    if (b && (!s.lastSession || b > s.lastSession)) s.lastSession = b;
    if (cNet >= 0)
      for (const n of (p[cNet] ?? "")
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        if (!s.networks.includes(n)) s.networks.push(n);
    sites.set(id, s);
  }
  const within = [...sites.values()]
    .filter((s) => s.distanceKm <= GNSS_MAX_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id));
  return { total: within.length, sites: within.slice(0, GNSS_MAX_SITES) };
}

export interface Epoch {
  t: number;
  up: number;
}
export function parseGeoCsvPositions(text: string) {
  const lines = text.split(/\r?\n/);
  if (!/^#\s*dataset:\s*GeoCSV 2\.0/.test(lines[0] ?? ""))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid GeoCSV");
  const frameLine = lines.find((l) => /^#\s*Reference Coordinate\s*\(/i.test(l));
  const frame = frameLine?.match(/\(([^)]+)\)/)?.[1]?.toUpperCase() ?? null;
  const hi = lines.findIndex((l) => l && !l.startsWith("#"));
  const cols = (lines[hi] ?? "").split(",").map((c) => c.trim());
  const ct = cols.indexOf("Datetime"),
    cu = cols.indexOf("delta U");
  if (hi < 0 || ct < 0 || cu < 0)
    throw new PartnerError("PARSE_FAILURE", 502, "GeoCSV lacks Datetime or delta U");
  const epochs: Epoch[] = [];
  for (const line of lines.slice(hi + 1)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const p = line.split(","),
      t = Date.parse(p[ct] ?? ""),
      up = num(p[cu]);
    if (Number.isFinite(t) && up != null) epochs.push({ t, up });
  }
  epochs.sort((a, b) => a.t - b.t);
  return { frame, epochs };
}

export interface VelocityFit {
  mmPerYr: number;
  sigmaMmPerYr: number;
  ci95MmPerYr: [number, number];
}
/** Ordinary least squares of Up (m) against time (years). Formal 1-sigma assumes white noise. */
export function olsSlope(epochs: Epoch[]): VelocityFit {
  const n = epochs.length,
    t0 = epochs[0]!.t;
  const xs = epochs.map((e) => (e.t - t0) / 86400000 / DAYS_PER_YEAR),
    ys = epochs.map((e) => e.up);
  const mx = xs.reduce((a, b) => a + b, 0) / n,
    my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const b = sxy / sxx,
    a = my - b * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i]! - a - b * xs[i]!) ** 2;
  const se = Math.sqrt(sse / (n - 2) / sxx);
  const mm = b * 1000,
    sm = se * 1000;
  return { mmPerYr: mm, sigmaMmPerYr: sm, ci95MmPerYr: [mm - 1.96 * sm, mm + 1.96 * sm] };
}
export function verticalVelocity(epochs: Epoch[]) {
  const first = epochs[0]?.t,
    last = epochs.at(-1)?.t;
  const spanDays = first != null && last != null ? (last - first) / 86400000 : 0;
  const base = {
    epochs: epochs.length,
    firstEpoch: first != null ? new Date(first).toISOString() : null,
    lastEpoch: last != null ? new Date(last).toISOString() : null,
    spanDays: Math.round(spanDays),
    spanYears: Math.round((spanDays / DAYS_PER_YEAR) * 100) / 100,
  };
  if (spanDays < MIN_SPAN_YEARS * DAYS_PER_YEAR)
    return { ...base, velocity: null, reason: "SPAN_UNDER_3_YEARS" as const };
  if (epochs.length < MIN_EPOCHS)
    return { ...base, velocity: null, reason: "TOO_FEW_EPOCHS" as const };
  return {
    ...base,
    velocity: olsSlope(epochs),
    reason: null,
    method: "linear fit, no seasonal model" as const,
  };
}

export interface Quake {
  id: string;
  time: string;
  magnitude: number;
  magType: string | null;
  place: string | null;
  depthKm: number | null;
  lat: number;
  lon: number;
  url: string;
}
export function parseQuakes(value: unknown): Quake[] {
  if (
    !value ||
    typeof value !== "object" ||
    (value as { type?: unknown }).type !== "FeatureCollection" ||
    !Array.isArray((value as { features?: unknown }).features)
  )
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid earthquake collection");
  const features = (value as { features: unknown[] }).features;
  if (features.length > QUAKE_LIMIT)
    throw new PartnerError("PARSE_FAILURE", 502, "Earthquake collection exceeds limit");
  return features.map((f) => {
    const g = f as {
      id?: unknown;
      properties?: Record<string, unknown>;
      geometry?: { coordinates?: unknown };
    };
    const p = g.properties ?? {},
      c = Array.isArray(g.geometry?.coordinates) ? (g.geometry.coordinates as unknown[]) : [];
    const url =
      typeof p["url"] === "string" && p["url"].startsWith("https://earthquake.usgs.gov/")
        ? p["url"]
        : null;
    if (
      typeof g.id !== "string" ||
      typeof p["time"] !== "number" ||
      typeof p["mag"] !== "number" ||
      typeof c[0] !== "number" ||
      typeof c[1] !== "number" ||
      !url
    )
      throw new PartnerError("PARSE_FAILURE", 502, "Invalid earthquake feature");
    return {
      id: g.id,
      time: new Date(p["time"]).toISOString(),
      magnitude: p["mag"],
      magType: typeof p["magType"] === "string" ? p["magType"] : null,
      place: typeof p["place"] === "string" ? p["place"] : null,
      depthKm: typeof c[2] === "number" ? c[2] : null,
      lat: c[1],
      lon: c[0],
      url,
    };
  });
}

// ---- request validation (shared by relays) ----
function strictParams(u: URL, allowed: string[]) {
  for (const k of u.searchParams.keys())
    if (!allowed.includes(k) || u.searchParams.getAll(k).length !== 1)
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
}
function point(u: URL) {
  const raw = [u.searchParams.get("lat"), u.searchParams.get("lon")];
  if (raw.some((v) => v == null || !/^-?\d{1,3}(\.\d+)?$/.test(v)))
    throw new PartnerError("INVALID_INPUT", 400, "lat and lon are required decimal degrees");
  const [lat, lon] = raw.map(Number) as [number, number];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw new PartnerError("INVALID_INPUT", 400, "Coordinates out of range");
  // ~110 m precision keeps cache keys shared without moving the query point meaningfully.
  return { lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000 };
}
function radius(u: URL, max: number) {
  const v = u.searchParams.get("radiuskm");
  if (v == null) return max;
  const r = Number(v);
  if (!/^\d+(\.\d+)?$/.test(v) || r <= 0 || r > max)
    throw new PartnerError("INVALID_INPUT", 400, `radiuskm must be in (0, ${max}]`);
  return r;
}
function guard(request: Request, path: string) {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const u = new URL(request.url);
  if (u.pathname !== path) throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  return u;
}
export function normalizeStationRequest(request: Request) {
  const u = guard(request, "/api/earthscope-stations");
  strictParams(u, ["lat", "lon", "radiuskm"]);
  const p = point(u),
    r = radius(u, STATION_MAX_KM);
  return { ...p, radiusKm: r, key: `earthscope:stations:v2:${p.lat},${p.lon},${r}` };
}
export function gnssBbox(lat: number, lon: number, km = GNSS_MAX_KM) {
  const dLat = km / 111.0,
    dLon = Math.min(180, km / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180))));
  const f = (v: number) => Math.round(v * 1000) / 1000;
  return {
    minlatitude: f(Math.max(-90, lat - dLat)),
    maxlatitude: f(Math.min(90, lat + dLat)),
    minlongitude: f(Math.max(-180, lon - dLon)),
    maxlongitude: f(Math.min(180, lon + dLon)),
  };
}
export function gnssSitesCacheKey(lat: number, lon: number) {
  return `gnss:sites:v1:${lat},${lon}`;
}
export function normalizeGnssRequest(request: Request) {
  const u = guard(request, "/api/gnss-relay");
  if (u.searchParams.has("site")) {
    strictParams(u, ["site", "lat", "lon"]);
    const id = u.searchParams.get("site")!;
    if (!/^[A-Za-z0-9]{4}$/.test(id))
      throw new PartnerError(
        "INVALID_INPUT",
        400,
        "GNSS site ID must be 4 alphanumeric characters",
      );
    const site = id.toUpperCase();
    const p = point(u);
    return {
      kind: "position" as const,
      site,
      ...p,
      key: `gnss:position:v1:${site}:${GNSS_CENTER}:${GNSS_FRAME}`,
    };
  }
  strictParams(u, ["lat", "lon"]);
  const p = point(u);
  return {
    kind: "sites" as const,
    ...p,
    bbox: gnssBbox(p.lat, p.lon),
    key: gnssSitesCacheKey(p.lat, p.lon),
  };
}
export function normalizeQuakeRequest(request: Request) {
  const u = guard(request, "/api/usgs-quakes");
  strictParams(u, ["lat", "lon", "radiuskm", "days"]);
  const p = point(u),
    r = radius(u, QUAKE_MAX_KM),
    days = Number(u.searchParams.get("days") ?? 30);
  if (!QUAKE_WINDOWS.some((w) => w === days) || !/^\d+$/.test(u.searchParams.get("days") ?? "30"))
    throw new PartnerError("INVALID_INPUT", 400, "days must be 30 or 365");
  return { ...p, radiusKm: r, days, key: `usgs:quakes:v1:${p.lat},${p.lon},${r},${days}` };
}
