// Pure M3 marine-heatwave and Coral Reef Watch calculations. No network and no secrets.
import type { LedgerFact } from "./landfall-ledger";
import { isCrwUpstreamHost } from "./bi-relay-policy";
import { PartnerError, haversineKm } from "./geo-seismic";
import { escapeCsvValue } from "./csv-escape";

export const SCIENTIFIC_LIMIT = {
  en: "Scientific limit: 5 km satellite skin SST; coral bleaching is not coral mortality.",
  fr: "Limite scientifique : SST de peau satellitaire à 5 km ; le blanchissement corallien n’est pas la mortalité corallienne.",
} as const;

export const HOBDAY_CLIMATOLOGY_YEARS = 40;
export const HOBDAY_WINDOW_DAYS = 11;
export const HOBDAY_MIN_DURATION_DAYS = 5;
export const HOBDAY_MAX_GAP_DAYS = 2;
export const HOBDAY_PERCENTILE = 90;
export const DHW_WINDOW_DAYS = 84;
export const DHW_ALERT_LEVEL_1_C_WEEKS = 4;
export const DHW_ALERT_LEVEL_2_C_WEEKS = 8;
export const DHW_ALERT_LEVEL_3_C_WEEKS = 12;
export const DHW_ALERT_LEVEL_4_C_WEEKS = 16;
export const DHW_ALERT_LEVEL_5_C_WEEKS = 20;
/** CRW publishes the Bleaching Alert Area as a 7-day maximum of single-day levels. */
export const BAA_WINDOW_DAYS = 7;
/**
 * NOAA Coral Reef Watch v3.1 Bleaching Alert Area levels, indexed by the published
 * BAA code 0-7 (https://coralreefwatch.noaa.gov/product/5km/methodology.php).
 */
export const CRW_BAA_LEVELS = [
  "no-stress",
  "bleaching-watch",
  "bleaching-warning",
  "alert-level-1",
  "alert-level-2",
  "alert-level-3",
  "alert-level-4",
  "alert-level-5",
] as const;
export type CrwBaaLevel = (typeof CRW_BAA_LEVELS)[number];
export const CRW_COVERAGE_KM = 250;
export const CRW_TTL_SECONDS = 6 * 60 * 60;
export const CRW_TIMEOUT_MS = 8_000;
export const CRW_ORIGIN = "https://coralreefwatch.noaa.gov";
export const COASTWATCH_ORIGIN = "https://coastwatch.noaa.gov";
/** CoralTemp on coastwatch.noaa.gov. That ERDDAP does not publish Reynolds OISST (ncdcOisst21Agg). */
export const CORALTEMP_DATASET = "noaacrwsstDaily";
export const CORALTEMP_VARIABLE = "analysed_sst";
export const CORALTEMP_FILL_VALUE = -327.68;
export const HOBDAY_2016_DOI = "10.1016/j.pocean.2015.12.014";
export const HOBDAY_2018_DOI = "10.5670/oceanog.2018.205";
const DAY_MS = 86_400_000;

export const CRW_STATION_IDS = ["puerto_rico", "usvi"] as const;
export type CrwStationId = (typeof CRW_STATION_IDS)[number];

export interface CrwStation {
  id: CrwStationId;
  name: string;
  fileName: string;
  /** Regional virtual-station polygon middle, from the NOAA header. */
  lat: number;
  lon: number;
  /** Fixed ocean CoralTemp cell. The polygon middle can fall on land and return NaN. */
  pixelLat: number;
  pixelLon: number;
}

export const CRW_STATIONS: Record<CrwStationId, CrwStation> = {
  puerto_rico: {
    id: "puerto_rico",
    name: "Puerto Rico",
    fileName: "puerto_rico.txt",
    lat: 18.2,
    lon: -66.625,
    pixelLat: 17.975,
    pixelLon: -66.625,
  },
  usvi: {
    id: "usvi",
    name: "Virgin Islands",
    fileName: "usvi.txt",
    lat: 18.2,
    lon: -64.55,
    pixelLat: 18.175,
    pixelLon: -64.725,
  },
};

export const M3_FACT_IDS = {
  sst: "fact:m3-sst",
  hotspot: "fact:m3-hotspot",
  dhw: "fact:m3-dhw",
  dhwRecomputed: "fact:m3-dhw-recomputed",
  alert: "fact:m3-alert",
  mhwCategory: "fact:m3-mhw-category",
  mhwStart: "fact:m3-mhw-start",
  mhwEnd: "fact:m3-mhw-end",
  mhwDuration: "fact:m3-mhw-duration",
  coralTemp: "fact:m3-coraltemp-sst",
  mmm: "fact:m3-mmm",
} as const;

export type M3FactKind = "measured" | "derived" | "absent";
export type HobdayCategory = 1 | 2 | 3 | 4;

export interface M3Fact {
  factId: string;
  kind: M3FactKind;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  uncertainty: number | null;
  uncertaintyNoteEn: string;
  uncertaintyNoteFr: string;
  timestampUtc: string | null;
  provenance: { id: string; labelEn: string; labelFr: string; url?: string };
  doi?: string;
  caveatEn: string;
  caveatFr: string;
  absentReason: string | null;
}

export interface CrwNull {
  field: string;
  reason: string;
}

export interface CrwRow {
  date: string;
  sstMin: number | null;
  sstMax: number | null;
  sst90: number | null;
  ssta90: number | null;
  hotspot: number | null;
  dhw: number | null;
  baa: number | null;
  nulls: CrwNull[];
}

export interface CrwMetadata {
  name: string | null;
  polygonLat: number | null;
  polygonLon: number | null;
  mmm: number | null;
  firstValidDhw: string | null;
  firstValidBaa: string | null;
}

export interface ParsedCrw {
  metadata: CrwMetadata;
  rows: CrwRow[];
}

export interface SstSample {
  date: string;
  sst: number | null;
}

export interface MhwEvent {
  start: string;
  end: string;
  peak: string;
  durationDays: number;
  category: HobdayCategory | null;
  maxIntensityC: number;
  meanIntensityC: number;
  cumulativeIntensityC: number;
}

export interface HobdayResult {
  climatologyStartYear: number | null;
  climatologyEndYear: number | null;
  climatologyYearCount: number;
  requestedYears: number;
  events: MhwEvent[];
}

export interface CoralTempPoint {
  time: string | null;
  lat: number | null;
  lon: number | null;
  sst: number | null;
  reason: string | null;
}

export interface M3BuildInput {
  stationId: CrwStationId | null;
  rows: CrwRow[];
  coralTemp: CoralTempPoint | null;
  mmm: number | null;
  fetchedAt: string | null;
  available?: boolean;
  reason?: string | null;
}

export type M3AlertSource = "recomputed" | "published" | "hotspot";

export interface M3DhwSummary {
  date: string | null;
  published: number | null;
  recomputed: number | null;
  alert: CrwBaaLevel | null;
  /**
   * What the app's own level used: recomputed DHW, published DHW when no 84-day window,
   * or HotSpot only (No Stress and Watch do not depend on DHW).
   */
  alertSource: M3AlertSource | null;
  hotspot: number | null;
  /** CRW BAA_7day_max code and its level, from the same row and date as `published`. */
  publishedBaa: number | null;
  publishedBaaLevel: CrwBaaLevel | null;
}

export interface M3Analysis {
  facts: M3Fact[];
  hobday: HobdayResult;
  dhw: M3DhwSummary | null;
}

export interface CrwQuery {
  key: string;
  stationId: CrwStationId | null;
  lat: number | null;
  lon: number | null;
  distanceKm: number | null;
  reason: "ok" | "outside-coverage";
}

const MEASURED_NOTE = {
  en: "The NOAA text file does not publish a per-day standard error, so uncertainty is null rather than an assumed sigma.",
  fr: "Le fichier texte NOAA ne publie pas d’écart-type quotidien ; l’incertitude reste nulle plutôt qu’un sigma supposé.",
};
const DHW_NOTE = {
  en: "Recomputed as (1/7) times the sum of HotSpot values at least 1 °C over the 84 days ending that day. Days below 1 °C contribute nothing. A missing day makes the result null.",
  fr: "Recalcul : (1/7) fois la somme des HotSpot d’au moins 1 °C sur les 84 jours finissant ce jour. Un jour manquant rend le résultat nul.",
};

export function isCrwStationId(value: string): value is CrwStationId {
  return (CRW_STATION_IDS as readonly string[]).includes(value);
}

export function crwStationFileUrl(stationId: CrwStationId): string {
  return `${CRW_ORIGIN}/product/vs/data/${CRW_STATIONS[stationId].fileName}`;
}

export function coralTempLatestUrl(stationId: CrwStationId): string {
  const station = CRW_STATIONS[stationId];
  const raw = `${CORALTEMP_VARIABLE}[(last)][(${station.pixelLat})][(${station.pixelLon})]`;
  const query = raw.replaceAll("[", "%5B").replaceAll("]", "%5D");
  return `${COASTWATCH_ORIGIN}/erddap/griddap/${CORALTEMP_DATASET}.csv?${query}`;
}

export function assertCrwUpstreamUrl(url: string): void {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    !isCrwUpstreamHost(parsed.hostname)
  ) {
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream origin not allowlisted");
  }
}

export function selectCrwStation(
  lat: number,
  lon: number,
): { stationId: CrwStationId | null; distanceKm: number } {
  let bestId: CrwStationId = "puerto_rico";
  let best = Number.POSITIVE_INFINITY;
  for (const id of CRW_STATION_IDS) {
    const station = CRW_STATIONS[id];
    const distanceKm = haversineKm(lat, lon, station.lat, station.lon);
    if (distanceKm < best) {
      best = distanceKm;
      bestId = id;
    }
  }
  return { stationId: best <= CRW_COVERAGE_KM ? bestId : null, distanceKm: best };
}

export function normalizeCrwRequest(request: Request): CrwQuery {
  if (request.method !== "GET" && request.method !== "HEAD") {
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET and HEAD are allowed");
  }
  const url = new URL(request.url);
  if (url.pathname !== "/api/crw") throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  const allowed = new Set(["lat", "lon", "station"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  const stationRaw = url.searchParams.get("station");
  const latRaw = url.searchParams.get("lat");
  const lonRaw = url.searchParams.get("lon");
  if ((latRaw == null) !== (lonRaw == null))
    throw new PartnerError("INVALID_INPUT", 400, "lat and lon are required together");
  let stationId: CrwStationId | null = null;
  if (stationRaw != null) {
    if (!isCrwStationId(stationRaw))
      throw new PartnerError(
        "STATION_NOT_ALLOWED",
        403,
        "CRW station is not on the server allowlist",
      );
    stationId = stationRaw;
  }
  if (latRaw == null || lonRaw == null) {
    if (!stationId)
      throw new PartnerError(
        "INVALID_INPUT",
        400,
        "lat, lon or an allowlisted station is required",
      );
    return {
      key: `crw:v1:${stationId}`,
      stationId,
      lat: null,
      lon: null,
      distanceKm: null,
      reason: "ok",
    };
  }
  const lat = coordinate(latRaw, -90, 90);
  const lon = coordinate(lonRaw, -180, 180);
  const selected = selectCrwStation(lat, lon);
  if (!selected.stationId) {
    return {
      key: `crw:v1:outside:${lat.toFixed(4)},${lon.toFixed(4)}`,
      stationId: null,
      lat,
      lon,
      distanceKm: selected.distanceKm,
      reason: "outside-coverage",
    };
  }
  if (stationId && stationId !== selected.stationId) {
    throw new PartnerError(
      "STATION_NOT_ALLOWED",
      403,
      "Station does not match the server-selected virtual station",
    );
  }
  return {
    key: `crw:v1:${selected.stationId}`,
    stationId: selected.stationId,
    lat,
    lon,
    distanceKm: selected.distanceKm,
    reason: "ok",
  };
}

function coordinate(raw: string, min: number, max: number): number {
  if (!/^-?\d+(?:\.\d+)?$/.test(raw.trim()))
    throw new PartnerError("INVALID_INPUT", 400, "Invalid coordinate");
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max)
    throw new PartnerError("INVALID_INPUT", 400, "Invalid coordinate");
  return value;
}

export type CrwNumericField = "sst" | "anomaly" | "hotspot" | "dhw" | "count";

/** Map NOAA sentinels to null plus a reason. Does not substitute a value. */
export function parseCrwNumber(
  raw: string,
  field: CrwNumericField = "anomaly",
): { value: number | null; reason: string | null } {
  const text = raw.trim();
  if (text === "") return { value: null, reason: "empty" };
  const token = text.toLowerCase();
  if (token === "mm") return { value: null, reason: "MM" };
  if (token === "nan") return { value: null, reason: "NaN" };
  if (token === "na" || token === "null" || token === "none")
    return { value: null, reason: "empty" };
  if (token === "-999" || token === "-999.0" || token === "-999.00" || token === "-999.000")
    return { value: null, reason: "-999" };
  const value = Number(text);
  if (!Number.isFinite(value)) return { value: null, reason: "NaN" };
  if (value === CORALTEMP_FILL_VALUE) return { value: null, reason: "fill-value" };
  if (value <= -900) return { value: null, reason: "-999" };
  if (field === "sst" && (value < -2 || value > 50)) return { value: null, reason: "out-of-range" };
  if ((field === "hotspot" || field === "dhw" || field === "count") && value < 0)
    return { value: null, reason: "out-of-range" };
  return { value, reason: null };
}

export function parseCrwText(text: string): ParsedCrw {
  const lines = text.split(/\r?\n/);
  const headerEnd = lines.findIndex((line) => line.startsWith("YYYY MM DD"));
  if (headerEnd < 0)
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CRW virtual station file");
  const metadata = parseCrwHeader(lines.slice(0, headerEnd));
  const rows: CrwRow[] = [];
  for (const line of lines.slice(headerEnd + 1)) {
    const row = parseCrwDataLine(line);
    if (row) rows.push(row);
  }
  return { metadata, rows };
}

function parseCrwHeader(lines: string[]): CrwMetadata {
  const values = new Map<string, string>();
  let label: string | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (trimmed.endsWith(":")) {
      label = trimmed.slice(0, -1).trim();
      continue;
    }
    if (label) {
      values.set(label, trimmed);
      label = null;
    }
  }
  const lon = parseCrwNumber(values.get("Polygon Middle Longitude") ?? "");
  const lat = parseCrwNumber(values.get("Polygon Middle Latitude") ?? "");
  const mmm = parseCrwNumber(values.get("Averaged Maximum Monthly Mean") ?? "", "sst");
  return {
    name: values.get("Name") ?? null,
    polygonLat: lat.value,
    polygonLon: lon.value,
    mmm: mmm.value,
    firstValidDhw: values.get("First Valid DHW Date") ?? null,
    firstValidBaa: values.get("First Valid BAA Date") ?? null,
  };
}

function parseCrwDataLine(line: string): CrwRow | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 10 || !/^\d{4}$/.test(parts[0] ?? "")) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const date = isoDate(year, month, day);
  if (!date) return null;
  const fields: {
    key: keyof Omit<CrwRow, "date" | "nulls">;
    field: CrwNumericField;
    token: string;
  }[] = [
    { key: "sstMin", field: "sst", token: parts[3] ?? "" },
    { key: "sstMax", field: "sst", token: parts[4] ?? "" },
    { key: "sst90", field: "sst", token: parts[5] ?? "" },
    { key: "ssta90", field: "anomaly", token: parts[6] ?? "" },
    { key: "hotspot", field: "hotspot", token: parts[7] ?? "" },
    { key: "dhw", field: "dhw", token: parts[8] ?? "" },
    { key: "baa", field: "count", token: parts[9] ?? "" },
  ];
  const row: CrwRow = {
    date,
    sstMin: null,
    sstMax: null,
    sst90: null,
    ssta90: null,
    hotspot: null,
    dhw: null,
    baa: null,
    nulls: [],
  };
  for (const field of fields) {
    const parsed = parseCrwNumber(field.token, field.field);
    row[field.key] = parsed.value;
    if (parsed.reason) row.nulls.push({ field: field.key, reason: parsed.reason });
  }
  return row;
}

function isoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseCoralTempCsv(text: string): CoralTempPoint {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const data = rows.filter((line) => /^\d{4}-\d{2}-\d{2}T/.test(line));
  const last = data[data.length - 1];
  if (!last) return { time: null, lat: null, lon: null, sst: null, reason: "empty" };
  const cols = last.split(",");
  const lat = Number(cols[1]);
  const lon = Number(cols[2]);
  const sst = parseCrwNumber(cols[3] ?? "", "sst");
  return {
    time: cols[0] ?? null,
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    sst: sst.value,
    reason: sst.reason,
  };
}

export function utcDay(iso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** NOAA CRW degree heating weeks for the row at `index`, using that row and the previous 83 days. */
export function dhwAt(rows: CrwRow[], index: number): number | null {
  if (index < DHW_WINDOW_DAYS - 1 || index >= rows.length) return null;
  const start = index - (DHW_WINDOW_DAYS - 1);
  let sum = 0;
  for (let i = start; i <= index; i += 1) {
    const row = rows[i];
    if (!row || row.hotspot === null || !Number.isFinite(utcDay(row.date))) return null;
    if (i > start) {
      const prev = rows[i - 1];
      if (!prev || utcDay(row.date) - utcDay(prev.date) !== DAY_MS) return null;
    }
    if (row.hotspot >= 1) sum += row.hotspot;
  }
  return sum / 7;
}

/** Published CRW BAA code (0-7) to its level. Any other value is not a documented code. */
export function crwBaaLevel(code: number | null | undefined): CrwBaaLevel | null {
  if (code === null || code === undefined || !Number.isInteger(code)) return null;
  return CRW_BAA_LEVELS[code] ?? null;
}

/**
 * Single-day CRW v3.1 stress level. Bleaching Warning and Alert Levels 1-5 all need
 * HotSpot >= 1 °C; below that the level is Watch (0 < HotSpot < 1) or No Stress.
 */
export function dhwAlert(dhw: number | null, hotspot: number | null): CrwBaaLevel | null {
  if (hotspot === null || !Number.isFinite(hotspot)) return null;
  if (hotspot <= 0) return "no-stress";
  if (hotspot < 1) return "bleaching-watch";
  if (dhw === null || !Number.isFinite(dhw)) return null;
  // Absorb float noise from the (sum / 7) recomputation without moving a real boundary.
  const weeks = Math.round(dhw * 1e6) / 1e6;
  if (weeks >= DHW_ALERT_LEVEL_5_C_WEEKS) return "alert-level-5";
  if (weeks >= DHW_ALERT_LEVEL_4_C_WEEKS) return "alert-level-4";
  if (weeks >= DHW_ALERT_LEVEL_3_C_WEEKS) return "alert-level-3";
  if (weeks >= DHW_ALERT_LEVEL_2_C_WEEKS) return "alert-level-2";
  if (weeks >= DHW_ALERT_LEVEL_1_C_WEEKS) return "alert-level-1";
  return "bleaching-warning";
}

/**
 * 7-day maximum of single-day levels ending at `index`, the same window as CRW's
 * BAA_7day_max column. Null when any of the 7 consecutive days cannot be classified.
 */
export function baa7DayMaxAt(
  rows: CrwRow[],
  index: number,
  dhwFor: (i: number) => number | null,
): CrwBaaLevel | null {
  if (index < BAA_WINDOW_DAYS - 1 || index >= rows.length) return null;
  let best = -1;
  for (let i = index - (BAA_WINDOW_DAYS - 1); i <= index; i += 1) {
    const row = rows[i];
    if (!row || !Number.isFinite(utcDay(row.date))) return null;
    if (i > index - (BAA_WINDOW_DAYS - 1)) {
      const prev = rows[i - 1];
      if (!prev || utcDay(row.date) - utcDay(prev.date) !== DAY_MS) return null;
    }
    const level = dhwAlert(dhwFor(i), row.hotspot);
    if (level === null) return null;
    best = Math.max(best, CRW_BAA_LEVELS.indexOf(level));
  }
  return CRW_BAA_LEVELS[best] ?? null;
}

/** Level boundaries a displayed value must not be rounded up onto. */
export const DHW_DISPLAY_THRESHOLDS = [
  DHW_ALERT_LEVEL_1_C_WEEKS,
  DHW_ALERT_LEVEL_2_C_WEEKS,
  DHW_ALERT_LEVEL_3_C_WEEKS,
  DHW_ALERT_LEVEL_4_C_WEEKS,
  DHW_ALERT_LEVEL_5_C_WEEKS,
] as const;
export const HOTSPOT_DISPLAY_THRESHOLDS = [0, 1] as const;

/**
 * Display-only rounding (max 2 decimals, EN/FR). A value just below a level boundary is
 * rounded down instead (3.996 shows as 3.99, not 4). Facts, ledger and exports keep raw values.
 */
export function formatM3Number(
  value: number,
  lang: string = "en",
  thresholds: readonly number[] = [],
): string {
  let shown = Math.round(value * 100) / 100;
  if (thresholds.some((limit) => value < limit && shown >= limit))
    shown = Math.floor(value * 100) / 100;
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    maximumFractionDigits: 2,
  }).format(shown);
}

export function percentileLinear(values: number[], percentile: number): number | null {
  if (values.length === 0 || percentile < 0 || percentile > 100) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0] ?? null;
  const rank = ((sorted.length - 1) * percentile) / 100;
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const lower = sorted[lo];
  const upper = sorted[hi];
  if (lower === undefined || upper === undefined) return null;
  return lower * (1 - (rank - lo)) + upper * (rank - lo);
}

/** Day-of-year on a 366-day climatology. 1 March is day 61 in leap and non-leap years. */
export function doy366(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isoDate(year, month, day)) return null;
  const leap = isLeap(year);
  const lengths = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let doy = day;
  for (let cursor = 1; cursor < month; cursor += 1) doy += lengths[cursor] ?? 0;
  if (!leap && doy >= 60) doy += 1;
  return doy;
}

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function doyDistance(left: number, right: number): number {
  const raw = Math.abs(left - right);
  return Math.min(raw, 366 - raw);
}

export function detectMarineHeatwaves(
  samples: SstSample[],
  requestedYears = HOBDAY_CLIMATOLOGY_YEARS,
): HobdayResult {
  const finite = samples
    .filter(
      (sample): sample is { date: string; sst: number } =>
        sample.sst !== null && Number.isFinite(sample.sst) && Number.isFinite(utcDay(sample.date)),
    )
    .sort((a, b) => utcDay(a.date) - utcDay(b.date));
  const years: number[] = [];
  for (const sample of finite) {
    const year = Number(sample.date.slice(0, 4));
    if (!years.includes(year)) years.push(year);
  }
  years.sort((a, b) => a - b);
  const startYear = years[0] ?? null;
  const endYear = startYear === null ? null : startYear + requestedYears - 1;
  const climatology = finite.filter((sample) => {
    const year = Number(sample.date.slice(0, 4));
    return startYear !== null && endYear !== null && year >= startYear && year <= endYear;
  });
  const yearCount = new Set(climatology.map((sample) => sample.date.slice(0, 4))).size;
  const byDoy: number[][] = Array.from({ length: 367 }, () => []);
  for (const sample of climatology) {
    const doy = doy366(sample.date);
    if (doy !== null) byDoy[doy]?.push(sample.sst);
  }
  const climByDoy: { mean: number; p90: number }[] = Array.from({ length: 367 }, () => ({
    mean: Number.NaN,
    p90: Number.NaN,
  }));
  for (let doy = 1; doy <= 366; doy += 1) {
    const pool: number[] = [];
    for (let offset = -5; offset <= 5; offset += 1) {
      const neighbor = ((((doy - 1 + offset) % 366) + 366) % 366) + 1;
      pool.push(...(byDoy[neighbor] ?? []));
    }
    if (pool.length === 0) continue;
    const mean = pool.reduce((sum, value) => sum + value, 0) / pool.length;
    const p90 = percentileLinear(pool, HOBDAY_PERCENTILE);
    if (p90 !== null) climByDoy[doy] = { mean, p90 };
  }
  const days = finite.flatMap((sample) => {
    const doy = doy366(sample.date);
    const clim = doy === null ? undefined : climByDoy[doy];
    if (!clim || !Number.isFinite(clim.mean) || !Number.isFinite(clim.p90)) return [];
    const category = hobdayCategory(sample.sst, clim.mean, clim.p90);
    return [
      {
        date: sample.date,
        time: utcDay(sample.date),
        sst: sample.sst,
        clim: clim.mean,
        p90: clim.p90,
        hot: sample.sst > clim.p90,
        category,
      },
    ];
  });
  const runs: { start: number; end: number }[] = [];
  for (let index = 0; index < days.length; index += 1) {
    const day = days[index];
    if (!day?.hot) continue;
    let end = index;
    while (
      end + 1 < days.length &&
      days[end + 1]?.hot &&
      (days[end + 1]?.time ?? 0) - (days[end]?.time ?? 0) === DAY_MS
    )
      end += 1;
    runs.push({ start: index, end });
    index = end;
  }
  const merged: { start: number; end: number }[] = [];
  for (const run of runs) {
    const previous = merged[merged.length - 1];
    if (!previous) {
      merged.push({ ...run });
      continue;
    }
    const gapDays = ((days[run.start]?.time ?? 0) - (days[previous.end]?.time ?? 0)) / DAY_MS - 1;
    if (
      gapDays >= 1 &&
      gapDays <= HOBDAY_MAX_GAP_DAYS &&
      gapIsComplete(days, previous.end, run.start, gapDays)
    ) {
      previous.end = run.end;
    } else {
      merged.push({ ...run });
    }
  }
  const events: MhwEvent[] = [];
  for (const run of merged) {
    const first = days[run.start];
    const last = days[run.end];
    if (!first || !last) continue;
    const durationDays = Math.round((last.time - first.time) / DAY_MS) + 1;
    if (durationDays < HOBDAY_MIN_DURATION_DAYS) continue;
    let maxIntensity = Number.NEGATIVE_INFINITY;
    let sumIntensity = 0;
    let count = 0;
    let peak = first.date;
    let category: HobdayCategory | null = null;
    for (let index = run.start; index <= run.end; index += 1) {
      const day = days[index];
      if (!day) continue;
      const intensity = day.sst - day.clim;
      sumIntensity += intensity;
      count += 1;
      if (intensity > maxIntensity) {
        maxIntensity = intensity;
        peak = day.date;
      }
      if (day.category !== null && (category === null || day.category > category))
        category = day.category;
    }
    events.push({
      start: first.date,
      end: last.date,
      peak,
      durationDays,
      category,
      maxIntensityC: maxIntensity,
      meanIntensityC: count ? sumIntensity / count : Number.NaN,
      cumulativeIntensityC: sumIntensity,
    });
  }
  return {
    climatologyStartYear: startYear,
    climatologyEndYear: endYear,
    climatologyYearCount: yearCount,
    requestedYears,
    events,
  };
}

function gapIsComplete(
  days: { time: number; hot: boolean }[],
  left: number,
  right: number,
  gapDays: number,
): boolean {
  if (right - left - 1 !== gapDays) return false;
  for (let index = left + 1; index < right; index += 1) {
    const day = days[index];
    const prev = days[index - 1];
    if (!day || !prev || day.hot || day.time - prev.time !== DAY_MS) return false;
  }
  return true;
}

/** Hobday et al. (2018) categories from multiples of (P90 - climatological mean). */
export function hobdayCategory(sst: number, clim: number, p90: number): HobdayCategory | null {
  const delta = p90 - clim;
  if (!(delta > 0) || !(sst > p90)) return null;
  const multiple = (sst - clim) / delta;
  if (multiple >= 4) return 4;
  if (multiple >= 3) return 3;
  if (multiple >= 2) return 2;
  return 1;
}

export function buildM3Analysis(input: M3BuildInput): M3Analysis {
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const latest = rows[rows.length - 1] ?? null;
  const hobday = detectMarineHeatwaves(rows.map((row) => ({ date: row.date, sst: row.sst90 })));
  const recomputed = latest ? dhwAt(rows, rows.length - 1) : null;
  const published = latest?.dhw ?? null;
  const hotspot = latest?.hotspot ?? null;
  const last = rows.length - 1;
  const recomputedAlert = latest ? baa7DayMaxAt(rows, last, (i) => dhwAt(rows, i)) : null;
  const publishedDhwAlert =
    latest && recomputedAlert === null
      ? baa7DayMaxAt(rows, last, (i) => rows[i]?.dhw ?? null)
      : null;
  const alert = recomputedAlert ?? publishedDhwAlert;
  const alertSource: M3AlertSource | null =
    alert === "no-stress" || alert === "bleaching-watch"
      ? "hotspot"
      : recomputedAlert !== null
        ? "recomputed"
        : publishedDhwAlert !== null
          ? "published"
          : null;
  const publishedBaa = latest?.baa ?? null;
  const recent = hobday.events[hobday.events.length - 1] ?? null;
  const observedAt = latest ? `${latest.date}T12:00:00.000Z` : input.fetchedAt;
  const station = input.stationId ? CRW_STATIONS[input.stationId] : null;
  const fileUrl = input.stationId ? crwStationFileUrl(input.stationId) : undefined;
  const crw = provenance("noaa-crw", "NOAA Coral Reef Watch", "NOAA Coral Reef Watch", fileUrl);
  const coral = provenance(
    "noaa-coraltemp",
    "NOAA CoralTemp via CoastWatch ERDDAP",
    "NOAA CoralTemp via ERDDAP CoastWatch",
    input.stationId ? coralTempLatestUrl(input.stationId) : undefined,
  );
  const facts: M3Fact[] = [
    numericFact(
      M3_FACT_IDS.mmm,
      "measured",
      "Regional maximum monthly mean",
      "Moyenne mensuelle maximale régionale",
      input.mmm,
      "°C",
      observedAt,
      crw,
      null,
      MEASURED_NOTE.en,
      MEASURED_NOTE.fr,
      input.mmm === null ? "no-data" : null,
    ),
    numericFact(
      M3_FACT_IDS.sst,
      "measured",
      "SST at the 90th-percentile HotSpot",
      "SST au HotSpot du 90e centile",
      latest?.sst90 ?? null,
      "°C",
      observedAt,
      crw,
      null,
      MEASURED_NOTE.en,
      MEASURED_NOTE.fr,
      latest?.sst90 == null ? nullReason(latest, "sst90") : null,
    ),
    numericFact(
      M3_FACT_IDS.hotspot,
      "measured",
      "90th-percentile HotSpot",
      "HotSpot du 90e centile",
      hotspot,
      "°C",
      observedAt,
      crw,
      null,
      MEASURED_NOTE.en,
      MEASURED_NOTE.fr,
      hotspot == null ? nullReason(latest, "hotspot") : null,
    ),
    numericFact(
      M3_FACT_IDS.dhw,
      "measured",
      "CRW degree heating weeks",
      "Degree Heating Weeks CRW",
      published,
      "°C-weeks",
      observedAt,
      crw,
      null,
      MEASURED_NOTE.en,
      MEASURED_NOTE.fr,
      published == null ? nullReason(latest, "dhw") : null,
    ),
    numericFact(
      M3_FACT_IDS.dhwRecomputed,
      recomputed === null ? "absent" : "derived",
      "Recomputed degree heating weeks",
      "Degree Heating Weeks recalculés",
      recomputed,
      "°C-weeks",
      observedAt,
      crw,
      null,
      DHW_NOTE.en,
      DHW_NOTE.fr,
      recomputed === null ? "insufficient-window" : null,
    ),
    stringFact(
      M3_FACT_IDS.alert,
      alert === null ? "absent" : "derived",
      "Bleaching alert class",
      "Classe d’alerte de blanchissement",
      alert,
      observedAt,
      crw,
      null,
      alertNote(alertSource),
      alert === null ? "no-data" : null,
    ),
    numericFact(
      M3_FACT_IDS.coralTemp,
      input.coralTemp?.sst == null ? "absent" : "measured",
      "CoralTemp 5 km skin SST",
      "SST de peau CoralTemp à 5 km",
      input.coralTemp?.sst ?? null,
      "°C",
      input.coralTemp?.time ?? observedAt,
      coral,
      null,
      coralTempNote().en,
      coralTempNote().fr,
      input.coralTemp?.sst == null ? (input.coralTemp?.reason ?? "no-data") : null,
    ),
    ...eventFacts(recent, hobday, observedAt, station),
  ];
  return {
    facts,
    hobday,
    dhw:
      latest || published !== null || recomputed !== null
        ? {
            date: latest?.date ?? null,
            published,
            recomputed,
            alert,
            alertSource,
            hotspot,
            publishedBaa,
            publishedBaaLevel: crwBaaLevel(publishedBaa),
          }
        : null,
  };
}

export function coralTempNote(): { en: string; fr: string } {
  return {
    en: "Single fixed ocean cell from CoastWatch ERDDAP dataset noaacrwsstDaily. This host does not publish 0.25° Reynolds OISST. CoralTemp is the 5 km night-only skin SST Coral Reef Watch uses. It is not the regional 90th-percentile virtual-station value.",
    fr: "Cellule océanique fixe du jeu CoastWatch ERDDAP noaacrwsstDaily. Cet hôte ne publie pas l’OISST Reynolds à 0,25°. CoralTemp est la SST de peau nocturne à 5 km utilisée par Coral Reef Watch, pas la valeur régionale au 90e centile.",
  };
}

function alertNote(source: M3AlertSource | null): { en: string; fr: string } {
  const en =
    source === "recomputed"
      ? "recomputed DHW"
      : source === "published"
        ? "published DHW"
        : "no DHW (not needed below a HotSpot of 1 °C)";
  const fr =
    source === "recomputed"
      ? "du DHW recalculé"
      : source === "published"
        ? "du DHW publié"
        : "sans DHW (inutile sous un HotSpot de 1 °C)";
  return {
    en: `NOAA CRW v3.1 scale, 7-day maximum of daily levels from the daily HotSpot and the ${en}: No Stress (HotSpot ≤ 0), Bleaching Watch (0 < HotSpot < 1), then with HotSpot ≥ 1: Bleaching Warning (DHW < 4), Alert Level 1 (4–8), 2 (8–12), 3 (12–16), 4 (16–20), 5 (≥ 20 °C-weeks). The published BAA code is kept as NOAA published it.`,
    fr: `Échelle NOAA CRW v3.1, maximum sur 7 jours des niveaux quotidiens, à partir du HotSpot quotidien et ${fr} : pas de stress (HotSpot ≤ 0), veille (0 < HotSpot < 1), puis avec HotSpot ≥ 1 : avertissement (DHW < 4), alerte de niveau 1 (4–8), 2 (8–12), 3 (12–16), 4 (16–20), 5 (≥ 20 °C-semaines). Le code BAA publié est conservé tel que la NOAA l’a publié.`,
  };
}

function nullReason(row: CrwRow | null, field: string): string {
  if (!row) return "no-data";
  return row.nulls.find((item) => item.field === field)?.reason ?? "no-data";
}

function eventFacts(
  event: MhwEvent | null,
  hobday: HobdayResult,
  observedAt: string | null,
  station: CrwStation | null,
): M3Fact[] {
  const note = hobdayNote(hobday);
  const source = provenance(
    "hobday-2016-2018",
    "Hobday et al. (2016, 2018)",
    "Hobday et al. (2016, 2018)",
    station ? crwStationFileUrl(station.id) : undefined,
  );
  const absent = event === null ? "no-event" : null;
  return [
    numericFact(
      M3_FACT_IDS.mhwCategory,
      event?.category == null ? "absent" : "derived",
      "Marine heatwave category",
      "Catégorie de canicule marine",
      event?.category ?? null,
      null,
      observedAt,
      source,
      HOBDAY_2018_DOI,
      note.en,
      note.fr,
      event?.category == null ? (absent ?? "undefined-category") : null,
    ),
    stringFact(
      M3_FACT_IDS.mhwStart,
      event ? "derived" : "absent",
      "Marine heatwave start",
      "Début de canicule marine",
      event?.start ?? null,
      observedAt,
      source,
      HOBDAY_2016_DOI,
      note,
      absent,
    ),
    stringFact(
      M3_FACT_IDS.mhwEnd,
      event ? "derived" : "absent",
      "Marine heatwave end",
      "Fin de canicule marine",
      event?.end ?? null,
      observedAt,
      source,
      HOBDAY_2016_DOI,
      note,
      absent,
    ),
    numericFact(
      M3_FACT_IDS.mhwDuration,
      event ? "derived" : "absent",
      "Marine heatwave duration",
      "Durée de canicule marine",
      event?.durationDays ?? null,
      "d",
      observedAt,
      source,
      HOBDAY_2016_DOI,
      note.en,
      note.fr,
      absent,
    ),
  ];
}

function hobdayNote(hobday: HobdayResult): { en: string; fr: string } {
  const span =
    hobday.climatologyStartYear === null
      ? "no years"
      : `${hobday.climatologyStartYear}–${hobday.climatologyEndYear}`;
  return {
    en: `Linear P90 on an 11-day window. Climatology years with SST: ${hobday.climatologyYearCount} of ${hobday.requestedYears} requested (${span}). Events need at least 5 days and absorb gaps of at most 2 days. No bootstrap interval is invented.`,
    fr: `P90 linéaire sur une fenêtre de 11 jours. Années de climatologie avec SST : ${hobday.climatologyYearCount} sur ${hobday.requestedYears} demandées (${span}). Les événements durent au moins 5 jours et absorbent un écart d’au plus 2 jours. Aucun intervalle bootstrap n’est inventé.`,
  };
}

function provenance(
  id: string,
  labelEn: string,
  labelFr: string,
  url?: string,
): M3Fact["provenance"] {
  const source: M3Fact["provenance"] = { id, labelEn, labelFr };
  if (url) source.url = url;
  return source;
}

function numericFact(
  factId: string,
  kind: M3FactKind,
  labelEn: string,
  labelFr: string,
  value: number | null,
  unit: string | null,
  timestampUtc: string | null,
  source: M3Fact["provenance"],
  doi: string | null,
  noteEn: string,
  noteFr: string,
  absentReason: string | null,
): M3Fact {
  return finishFact(
    {
      factId,
      kind: value === null && kind !== "absent" ? "absent" : kind,
      labelEn,
      labelFr,
      value,
      unit,
      timestampUtc,
      provenance: source,
      uncertaintyNoteEn: noteEn,
      uncertaintyNoteFr: noteFr,
      absentReason: value === null ? (absentReason ?? "no-data") : null,
    },
    doi,
  );
}

function stringFact(
  factId: string,
  kind: M3FactKind,
  labelEn: string,
  labelFr: string,
  value: string | null,
  timestampUtc: string | null,
  source: M3Fact["provenance"],
  doi: string | null,
  note: { en: string; fr: string },
  absentReason: string | null,
): M3Fact {
  return finishFact(
    {
      factId,
      kind,
      labelEn,
      labelFr,
      value,
      unit: null,
      timestampUtc,
      provenance: source,
      uncertaintyNoteEn: note.en,
      uncertaintyNoteFr: note.fr,
      absentReason: value === null ? (absentReason ?? "no-data") : null,
    },
    doi,
  );
}

function finishFact(
  spec: Omit<M3Fact, "uncertainty" | "caveatEn" | "caveatFr" | "doi">,
  doi: string | null,
): M3Fact {
  const fact: M3Fact = {
    ...spec,
    uncertainty: null,
    caveatEn: `${SCIENTIFIC_LIMIT.en} ${spec.uncertaintyNoteEn}`,
    caveatFr: `${SCIENTIFIC_LIMIT.fr} ${spec.uncertaintyNoteFr}`,
  };
  if (doi) fact.doi = doi;
  return fact;
}

export function buildM3Facts(input: M3BuildInput): M3Fact[] {
  return buildM3Analysis(input).facts;
}

export function m3FactToLedger(fact: M3Fact): LedgerFact {
  const ledger: LedgerFact = {
    moduleId: "mhw",
    factId: fact.factId,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    value: fact.value,
    unit: fact.unit,
    kind:
      fact.kind === "measured" ? "measured" : fact.kind === "derived" ? "computed" : "unavailable",
    source: fact.provenance,
    uncertainty: fact.uncertainty,
    timestampUtc: fact.timestampUtc,
    caveatEn: fact.caveatEn,
    caveatFr: fact.caveatFr,
  };
  if (fact.doi) ledger.doi = fact.doi;
  return ledger;
}

/** Missing or non-finite values stay empty, never "NaN" and never an error. */
function csvCell(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "" : escapeCsvValue(value);
}
export function buildCrwCsv(rows: CrwRow[]): string {
  const lines = [
    "date,sst_min_c,sst_max_c,sst_90th_c,ssta_90th_c,hotspot_c,dhw_published_c_weeks,dhw_recomputed_c_weeks,baa_7day_max",
  ];
  rows.forEach((row, index) => {
    lines.push(
      [
        row.date,
        csvCell(row.sstMin),
        csvCell(row.sstMax),
        csvCell(row.sst90),
        csvCell(row.ssta90),
        csvCell(row.hotspot),
        csvCell(row.dhw),
        csvCell(dhwAt(rows, index)),
        csvCell(row.baa),
      ].join(","),
    );
  });
  return `${lines.join("\n")}\n`;
}

export function buildMhwDhwMatlab(rows: CrwRow[]): string {
  const year: string[] = [];
  const month: string[] = [];
  const day: string[] = [];
  const sst: string[] = [];
  const hs: string[] = [];
  for (const row of rows) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(row.date);
    if (!match) continue;
    year.push(match[1] ?? "NaN");
    month.push(String(Number(match[2])));
    day.push(String(Number(match[3])));
    sst.push(matlabNumber(row.sst90));
    hs.push(matlabNumber(row.hotspot));
  }
  const vector = (name: string, values: string[]) => `${name} = [${values.join(" ")}];`;
  return `% mhw_dhw.m
% Standalone base MATLAB. No external toolboxes.
% Hobday et al. (2016) doi:${HOBDAY_2016_DOI}
% Hobday et al. (2018) doi:${HOBDAY_2018_DOI}
% NOAA Coral Reef Watch DHW = (1/7) * sum(HotSpot >= 1 C over 84 days).
% ${SCIENTIFIC_LIMIT.en}
${vector("year", year)}
${vector("month", month)}
${vector("day", day)}
${vector("sst", sst)}
${vector("hs", hs)}
n = numel(sst);
dhw = nan(1, n);
for i = 1:n
  if i < ${DHW_WINDOW_DAYS}
    continue;
  end
  acc = 0;
  complete = true;
  for k = (i - ${DHW_WINDOW_DAYS - 1}):i
    if isnan(hs(k))
      complete = false;
      break;
    end
    if hs(k) >= 1
      acc = acc + hs(k);
    end
  end
  if complete
    dhw(i) = acc / 7;
  end
end
if n >= 1
  fprintf('latest_dhw_c_weeks %.6f\\n', dhw(n));
end
events = bi_hobday_events(year, month, day, sst, ${HOBDAY_CLIMATOLOGY_YEARS});
disp(events);

function events = bi_hobday_events(year, month, day, sst, requestedYears)
  n = numel(sst);
  doy = zeros(1, n);
  for i = 1:n
    doy(i) = bi_doy366(year(i), month(i), day(i));
  end
  finite = find(~isnan(sst));
  if isempty(finite)
    events = struct('start', {}, 'stop', {}, 'category', {}, 'duration', {});
    return;
  end
  startYear = min(year(finite));
  clim = finite(year(finite) >= startYear & year(finite) <= startYear + requestedYears - 1);
  pools = cell(1, 366);
  for i = 1:numel(clim)
    pools{doy(clim(i))}(end + 1) = sst(clim(i)); %#ok<AGROW>
  end
  climMean = nan(1, 366);
  climP90 = nan(1, 366);
  for target = 1:366
    sample = [];
    for offset = -5:5
      neighbor = mod(target - 1 + offset, 366) + 1;
      sample = [sample, pools{neighbor}]; %#ok<AGROW>
    end
    if ~isempty(sample)
      climMean(target) = mean(sample);
      climP90(target) = bi_percentile_linear(sample, ${HOBDAY_PERCENTILE});
    end
  end
  hot = false(1, n);
  category = nan(1, n);
  for i = finite
    delta = climP90(doy(i)) - climMean(doy(i));
    if sst(i) > climP90(doy(i))
      hot(i) = true;
      if delta > 0
        multiple = (sst(i) - climMean(doy(i))) / delta;
        if multiple >= 4
          category(i) = 4;
        elseif multiple >= 3
          category(i) = 3;
        elseif multiple >= 2
          category(i) = 2;
        else
          category(i) = 1;
        end
      end
    end
  end
  events = struct('start', {}, 'stop', {}, 'category', {}, 'duration', {});
  i = 1;
  while i <= n
    if ~hot(i)
      i = i + 1;
      continue;
    end
    j = i;
    while j < n && hot(j + 1) && bi_gap_days(year, month, day, j, j + 1) == 1
      j = j + 1;
    end
    if isempty(events)
      events(1).start = i; %#ok<AGROW>
      events(1).stop = j;
      events(1).category = max(category(i:j));
      events(1).duration = bi_gap_days(year, month, day, i, j) + 1;
    else
      gap = bi_gap_days(year, month, day, events(end).stop, i) - 1;
      if gap >= 1 && gap <= ${HOBDAY_MAX_GAP_DAYS}
        events(end).stop = j;
        events(end).category = max(category(events(end).start:j));
        events(end).duration = bi_gap_days(year, month, day, events(end).start, j) + 1;
      else
        events(end + 1).start = i; %#ok<AGROW>
        events(end).stop = j;
        events(end).category = max(category(i:j));
        events(end).duration = bi_gap_days(year, month, day, i, j) + 1;
      end
    end
    i = j + 1;
  end
  keep = arrayfun(@(event) event.duration >= ${HOBDAY_MIN_DURATION_DAYS}, events);
  events = events(keep);
end

function gap = bi_gap_days(year, month, day, left, right)
  gap = datenum(year(right), month(right), day(right)) - datenum(year(left), month(left), day(left));
end

function d = bi_doy366(y, m, d0)
  md = [31 28 31 30 31 30 31 31 30 31 30 31];
  leap = (mod(y, 4) == 0 && mod(y, 100) ~= 0) || (mod(y, 400) == 0);
  if leap
    md(2) = 29;
  end
  d = d0;
  for cursor = 1:(m - 1)
    d = d + md(cursor);
  end
  if ~leap && d >= 60
    d = d + 1;
  end
end

function value = bi_percentile_linear(samples, pct)
  ordered = sort(samples(:));
  count = numel(ordered);
  if count == 0
    value = NaN;
    return;
  end
  if count == 1
    value = ordered(1);
    return;
  end
  rank = (count - 1) * (pct / 100);
  lo = floor(rank) + 1;
  hi = ceil(rank) + 1;
  frac = rank - floor(rank);
  value = ordered(lo) * (1 - frac) + ordered(hi) * frac;
end
`;
}

function matlabNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "NaN";
  const text = String(value);
  return text === "-0" ? "0" : text;
}
