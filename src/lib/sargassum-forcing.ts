// Browser-safe Open-Meteo marine current and 10 m wind parsing. No network.

import { parseObservation } from "./sargassum-afai";

/** Documented MeteoFrance SMOC spacing on Open-Meteo Marine (0.08°, described there as ~8 km). */
export const SMOC_GRID_DEG = 0.08;
export const SMOC_DOI = "10.48670/moi-00016";
export const FORCING_STEP_DEG = 0.3;
export const FORCING_HALF_STEPS = 5;
export const FORCING_FORECAST_DAYS = 8;
export const OPEN_METEO_MARINE_ATTRIBUTION =
  "Open-Meteo Marine, MeteoFrance SMOC currents (Copernicus Marine Service, doi:10.48670/moi-00016)";
export const OPEN_METEO_WIND_ATTRIBUTION = "Open-Meteo Forecast, 10 m wind";

export interface Vec2 {
  x: number;
  y: number;
}

export interface ForcingNode {
  lat: number;
  lon: number;
  eastMs: (number | null)[];
  northMs: (number | null)[];
}

export interface ForcingField {
  times: string[];
  nodes: ForcingNode[];
  speedUnit: string;
  directionSense: "to" | "from";
  missingSamples: number;
}

export function forcingGrid(lat: number, lon: number): { lat: number; lon: number }[] {
  const points: { lat: number; lon: number }[] = [];
  for (let i = -FORCING_HALF_STEPS; i <= FORCING_HALF_STEPS; i += 1) {
    for (let j = -FORCING_HALF_STEPS; j <= FORCING_HALF_STEPS; j += 1) {
      const pointLat = Number((lat + i * FORCING_STEP_DEG).toFixed(4));
      const pointLon = Number((lon + j * FORCING_STEP_DEG).toFixed(4));
      if (pointLat < -90 || pointLat > 90 || pointLon < -180 || pointLon > 180) continue;
      points.push({ lat: pointLat, lon: pointLon });
    }
  }
  return points;
}

export function openMeteoMarineUrl(points: readonly { lat: number; lon: number }[]): string {
  const lat = points.map((point) => point.lat).join(",");
  const lon = points.map((point) => point.lon).join(",");
  return `https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&hourly=ocean_current_velocity,ocean_current_direction&forecast_days=${FORCING_FORECAST_DAYS}&cell_selection=sea&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601`;
}

export function openMeteoForecastUrl(points: readonly { lat: number; lon: number }[]): string {
  const lat = points.map((point) => point.lat).join(",");
  const lon = points.map((point) => point.lon).join(",");
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=wind_speed_10m,wind_direction_10m&forecast_days=${FORCING_FORECAST_DAYS}&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601`;
}

export function toMetersPerSecond(
  value: number,
  unit: string,
): { ms: number | null; reason: string | null } {
  const normalized = unit.trim().toLowerCase();
  if (normalized === "m/s" || normalized === "ms") return { ms: value, reason: null };
  if (normalized === "km/h" || normalized === "kmh") return { ms: value / 3.6, reason: null };
  if (
    normalized === "kn" ||
    normalized === "kt" ||
    normalized === "knots" ||
    normalized === "knot"
  ) {
    return { ms: value * (1852 / 3600), reason: null };
  }
  if (normalized === "mph") return { ms: value * (1609.344 / 3600), reason: null };
  return { ms: null, reason: "unrecognized_unit" };
}

/** 0° is north. `to` follows the flow; `from` is the meteorological direction the wind comes from. */
export function directionToComponents(
  speedMs: number,
  directionDeg: number,
  sense: "to" | "from",
): Vec2 {
  const toward = sense === "from" ? directionDeg + 180 : directionDeg;
  const radians = (toward * Math.PI) / 180;
  return { x: speedMs * Math.sin(radians), y: speedMs * Math.cos(radians) };
}

function toUtcIso(stamp: string, offsetSeconds: number): string {
  if (/Z$/u.test(stamp) || /[+-]\d{2}:\d{2}$/u.test(stamp)) {
    const parsed = Date.parse(stamp);
    if (!Number.isFinite(parsed)) throw new Error("PARSE_FAILURE");
    return new Date(parsed).toISOString();
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(stamp)) throw new Error("PARSE_FAILURE");
  const parsed = Date.parse(`${stamp}Z`);
  if (!Number.isFinite(parsed)) throw new Error("PARSE_FAILURE");
  return new Date(parsed - offsetSeconds * 1000).toISOString();
}

interface OpenMeteoPoint {
  latitude?: unknown;
  longitude?: unknown;
  utc_offset_seconds?: unknown;
  hourly_units?: unknown;
  hourly?: unknown;
  error?: unknown;
}

function asPoints(payload: unknown): OpenMeteoPoint[] {
  if (Array.isArray(payload))
    return payload.filter((item): item is OpenMeteoPoint => !!item && typeof item === "object");
  if (!payload || typeof payload !== "object") throw new Error("PARSE_FAILURE");
  if ((payload as OpenMeteoPoint).error === true) throw new Error("PARSE_FAILURE");
  return [payload as OpenMeteoPoint];
}

function numberArray(value: unknown, length: number): unknown[] {
  if (!Array.isArray(value) || value.length !== length) throw new Error("PARSE_FAILURE");
  return value;
}

export function parseOpenMeteoVectors(
  payload: unknown,
  speedKey: string,
  directionKey: string,
  sense: "to" | "from",
): ForcingField {
  const points = asPoints(payload);
  if (!points.length) throw new Error("PARSE_FAILURE");
  let times: string[] | null = null;
  let speedUnit: string | null = null;
  const nodes: ForcingNode[] = [];
  let missingSamples = 0;
  for (const point of points) {
    const lat = point.latitude;
    const lon = point.longitude;
    if (
      typeof lat !== "number" ||
      typeof lon !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      throw new Error("PARSE_FAILURE");
    }
    const offset = point.utc_offset_seconds;
    if (typeof offset !== "number" || !Number.isFinite(offset)) throw new Error("PARSE_FAILURE");
    const units = point.hourly_units;
    const hourly = point.hourly;
    if (!units || typeof units !== "object" || !hourly || typeof hourly !== "object")
      throw new Error("PARSE_FAILURE");
    const unit = (units as Record<string, unknown>)[speedKey];
    const directionUnit = (units as Record<string, unknown>)[directionKey];
    if (typeof unit !== "string") throw new Error("PARSE_FAILURE");
    if (
      directionUnit != null &&
      directionUnit !== "°" &&
      directionUnit !== "deg" &&
      directionUnit !== "degrees"
    ) {
      throw new Error("PARSE_FAILURE");
    }
    if (speedUnit == null) speedUnit = unit;
    else if (speedUnit !== unit) throw new Error("PARSE_FAILURE");
    const hourlyRecord = hourly as Record<string, unknown>;
    const rawTimes = hourlyRecord["time"];
    if (!Array.isArray(rawTimes) || rawTimes.some((stamp) => typeof stamp !== "string"))
      throw new Error("PARSE_FAILURE");
    const isoTimes = rawTimes.map((stamp) => toUtcIso(stamp as string, offset));
    if (times == null) times = isoTimes;
    else if (
      times.length !== isoTimes.length ||
      times.some((stamp, index) => stamp !== isoTimes[index])
    )
      throw new Error("PARSE_FAILURE");
    const speeds = numberArray(hourlyRecord[speedKey], isoTimes.length);
    const directions = numberArray(hourlyRecord[directionKey], isoTimes.length);
    const eastMs: (number | null)[] = [];
    const northMs: (number | null)[] = [];
    for (let index = 0; index < isoTimes.length; index += 1) {
      const speed = parseObservation(speeds[index]);
      const direction = parseObservation(directions[index]);
      if (speed.value == null || direction.value == null) {
        eastMs.push(null);
        northMs.push(null);
        missingSamples += 1;
        continue;
      }
      const converted = toMetersPerSecond(speed.value, unit);
      if (converted.ms == null) {
        eastMs.push(null);
        northMs.push(null);
        missingSamples += 1;
        continue;
      }
      const components = directionToComponents(converted.ms, direction.value, sense);
      eastMs.push(components.x);
      northMs.push(components.y);
    }
    nodes.push({ lat, lon, eastMs, northMs });
  }
  if (!times || !speedUnit) throw new Error("PARSE_FAILURE");
  return { times, nodes, speedUnit, directionSense: sense, missingSamples };
}

export function dedupeForcingNodes(field: ForcingField): {
  field: ForcingField;
  collapsed: number;
} {
  const seen = new Set<string>();
  const nodes: ForcingNode[] = [];
  let collapsed = 0;
  for (const node of field.nodes) {
    const key = `${node.lat.toFixed(4)},${node.lon.toFixed(4)}`;
    if (seen.has(key)) {
      collapsed += 1;
      continue;
    }
    seen.add(key);
    nodes.push(node);
  }
  return { field: { ...field, nodes }, collapsed };
}
