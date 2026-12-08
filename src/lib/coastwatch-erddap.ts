// Browser-safe CoastWatch ERDDAP URL builder and CSV parser. No network.
import { PartnerError } from "./geo-seismic";
import {
  COASTWATCH_CHL_DATASET,
  COASTWATCH_CHL_VARIABLE,
  COASTWATCH_ERDDAP_ORIGIN,
  COASTWATCH_KD_VARIABLE,
  RelayError,
  assertCoastWatchErddapUrl,
} from "./bi-relay-policy";
import { selectKd490Sector } from "./coastwatch-sectors";

export const COASTWATCH_LOOKBACK_MS = 44 * 86_400_000;
export const COASTWATCH_SERIES_ROW_CAP = 80;
/** ERDDAP kd_490 _FillValue on the sector datasets. Chlorophyll uses NaN. */
export const COASTWATCH_KD490_FILL = -32.768001556396484;

export interface CoastWatchQuery {
  requested: { lat: number; lon: number };
  lat: number;
  lon: number;
  sector: string | null;
  key: string;
}

export interface CoastWatchSample {
  time: string;
  value: number | null;
  text: string | null;
  reason: string | null;
}

export interface CoastWatchGrid {
  variable: typeof COASTWATCH_CHL_VARIABLE | typeof COASTWATCH_KD_VARIABLE;
  units: string;
  sampled: { latitude: string; longitude: string; altitude: string };
  samples: CoastWatchSample[];
}

const NUMERIC = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export function formatCoastWatchCoord(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 180)
    throw new PartnerError("INVALID_INPUT", 400, "Invalid coordinate");
  const text = value.toFixed(4);
  return text === "-0.0000" ? "0.0000" : text;
}

export function coastWatchIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Server-built point URL. The assert rejects anything that is not an allowlisted constraint. */
export function coastWatchPointUrl(
  dataset: string,
  variable: typeof COASTWATCH_CHL_VARIABLE | typeof COASTWATCH_KD_VARIABLE,
  lat: number,
  lon: number,
  time: { kind: "last" } | { kind: "range"; start: string; end: string },
): string {
  const when = time.kind === "last" ? "(last)" : `(${time.start}):1:(${time.end})`;
  const url = `${COASTWATCH_ERDDAP_ORIGIN}/erddap/griddap/${dataset}.csv?${variable}[${when}][(0.0)][(${formatCoastWatchCoord(lat)})][(${formatCoastWatchCoord(lon)})]`;
  try {
    const parts = assertCoastWatchErddapUrl(url);
    if (parts.dataset !== dataset || parts.variable !== variable) {
      throw new PartnerError(
        "PATH_NOT_ALLOWED",
        500,
        "CoastWatch URL did not match the server dataset",
      );
    }
  } catch (error) {
    if (error instanceof RelayError)
      throw new PartnerError(error.code, error.status, error.message);
    throw error;
  }
  return url;
}

export function normalizeCoastWatchRequest(request: Request): CoastWatchQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/coastwatch-chl")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown CoastWatch route");
  const allowed = new Set(["lat", "lon"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  const lat = readCoord(url.searchParams.get("lat"), -90, 90, "lat");
  const lon = readCoord(url.searchParams.get("lon"), -180, 180, "lon");
  const queryLat = Number(formatCoastWatchCoord(lat));
  const queryLon = Number(formatCoastWatchCoord(lon));
  const sector = selectKd490Sector(queryLat, queryLon);
  return {
    requested: { lat, lon },
    lat: queryLat,
    lon: queryLon,
    sector: sector?.dataset ?? null,
    key: `coastwatch:v1:${formatCoastWatchCoord(queryLat)}:${formatCoastWatchCoord(queryLon)}`,
  };
}

function readCoord(raw: string | null, min: number, max: number, name: string): number {
  if (raw == null || !/^[-+]?\d+(\.\d+)?$/.test(raw) || raw.length > 32) {
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max)
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  return value;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quoted = false;
      } else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  return cells;
}

function sentinelToken(
  token: string,
  fills: readonly number[],
): { value: number | null; text: string | null; reason: string | null } {
  const trimmed = token.trim();
  if (!trimmed) return { value: null, text: null, reason: "empty" };
  if (/^mm$/i.test(trimmed)) return { value: null, text: null, reason: "sentinel_mm" };
  if (/^nan$/i.test(trimmed)) return { value: null, text: null, reason: "sentinel_nan" };
  if (!NUMERIC.test(trimmed)) return { value: null, text: null, reason: "non_numeric" };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { value: null, text: null, reason: "sentinel_nan" };
  if (fills.some((fill) => Math.abs(value - fill) <= 1e-6))
    return { value: null, text: null, reason: "sentinel_fill" };
  if ([-999, -9999, -99999, -999999, -9999999].some((fill) => value === fill)) {
    return { value: null, text: null, reason: "sentinel_fill" };
  }
  return { value, text: trimmed, reason: null };
}

/** Parse one ERDDAP point CSV. Rows keep their pass time. NaN and fill values become null and are not replaced. */
export function parseCoastWatchCsv(
  text: string,
  variable: typeof COASTWATCH_CHL_VARIABLE | typeof COASTWATCH_KD_VARIABLE,
): CoastWatchGrid {
  if (/<!doctype html/i.test(text) || /<html/i.test(text)) {
    throw new PartnerError("PARSE_FAILURE", 502, "CoastWatch ERDDAP returned HTML");
  }
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const header = lines[0] ? splitCsvLine(lines[0]) : [];
  const units = lines[1] ? splitCsvLine(lines[1]) : [];
  if (header.join(",") !== `time,altitude,latitude,longitude,${variable}` || units.length < 5) {
    throw new PartnerError("PARSE_FAILURE", 502, "Unexpected CoastWatch CSV header");
  }
  const unit = units[4]?.trim() ?? "";
  const fills = variable === COASTWATCH_KD_VARIABLE ? [COASTWATCH_KD490_FILL, -32.768] : [];
  const samples: CoastWatchSample[] = [];
  let latitude = "";
  let longitude = "";
  let altitude = "";
  const data = lines.slice(2);
  if (data.length > COASTWATCH_SERIES_ROW_CAP) {
    throw new PartnerError("PARSE_FAILURE", 502, "CoastWatch point series exceeded the row cap");
  }
  for (const line of data) {
    const cells = splitCsvLine(line);
    const time = cells[0]?.trim() ?? "";
    const alt = cells[1]?.trim() ?? "";
    const lat = cells[2]?.trim() ?? "";
    const lon = cells[3]?.trim() ?? "";
    const raw = cells[4] ?? "";
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(time)) {
      throw new PartnerError("PARSE_FAILURE", 502, "CoastWatch sample is missing a pass time");
    }
    if (!latitude) {
      latitude = lat;
      longitude = lon;
      altitude = alt;
    } else if (lat !== latitude || lon !== longitude || alt !== altitude) {
      throw new PartnerError(
        "PARSE_FAILURE",
        502,
        "CoastWatch response was not a single grid cell",
      );
    }
    const parsed = sentinelToken(raw, fills);
    samples.push({ time, value: parsed.value, text: parsed.text, reason: parsed.reason });
  }
  samples.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return {
    variable,
    units: unit,
    sampled: { latitude, longitude, altitude },
    samples,
  };
}

export function coastWatchDatasetPage(dataset: string): string {
  if (dataset !== COASTWATCH_CHL_DATASET && !dataset.startsWith("noaacwNPPVIIRSkd490Sector")) {
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Unknown CoastWatch dataset page");
  }
  return `${COASTWATCH_ERDDAP_ORIGIN}/erddap/griddap/${dataset}.html`;
}
