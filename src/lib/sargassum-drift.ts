// 2-D Lagrangian advection: dx/dt = u_current + alpha * U10, RK2 (midpoint), hourly steps.
// Pure functions. A uniform velocity integrates exactly. Null samples are not filled.

import type { SeedParticle } from "./sargassum-afai";
import { SMOC_GRID_DEG, type ForcingField, type Vec2 } from "./sargassum-forcing";

export type { Vec2 };

export const EARTH_RADIUS_M = 6_371_008.8;
export const DRIFT_HOURS = 168;
export const DRIFT_DT_SECONDS = 3600;
export const RISK_DAYS = [3, 5, 7] as const;
export const WINDAGE_MAX = 0.05;
export const DRIFT_SCHEME = "rk2-midpoint-hourly" as const;

export type RiskDay = (typeof RISK_DAYS)[number];

export interface DriftParticle {
  id: string;
  lat: number;
  lon: number;
}

export interface CoastalTarget {
  id: string;
  name: string;
  kind: "place" | "marina" | "anchorage";
  lat: number;
  lon: number;
}

export interface DriftTrackPoint {
  hour: number;
  lat: number;
  lon: number;
  status: "ok" | "unresolved" | "arrived";
  eastMs: number | null;
  northMs: number | null;
}

export interface DriftRisk {
  day: RiskDay;
  hour: number;
  arrived: number;
  seeded: number;
  fraction: number | null;
  reason: string | null;
}

export interface DriftResult {
  seeded: number;
  risks: DriftRisk[];
  perTarget: {
    id: string;
    name: string;
    kind: CoastalTarget["kind"];
    byDay: { day: RiskDay; arrived: number; fraction: number | null }[];
  }[];
  counts: { unresolved: number; offshore: number; arrivedByHour168: number; startedInside: number };
  tracks: { id: string; points: DriftTrackPoint[]; arrivedHour: number | null }[];
  scheme: typeof DRIFT_SCHEME;
  alpha: number;
  dtSeconds: number;
  hours: number;
}

export function metersPerDegree(latDeg: number): { lat: number; lon: number } {
  const lat = (Math.PI / 180) * EARTH_RADIUS_M;
  const lon = lat * Math.cos((latDeg * Math.PI) / 180);
  return { lat, lon };
}

export function driftDegreesPerSecond(
  latDeg: number,
  eastMs: number,
  northMs: number,
): Vec2 | null {
  if (!Number.isFinite(latDeg) || Math.abs(latDeg) > 89.5) return null;
  const scale = metersPerDegree(latDeg);
  if (!(scale.lon > 0) || !(scale.lat > 0)) return null;
  return { x: eastMs / scale.lon, y: northMs / scale.lat };
}

/** Midpoint RK2. A velocity that does not depend on time or position integrates exactly. */
export function rk2Step(
  pos: Vec2,
  t: number,
  dt: number,
  velocity: (time: number, at: Vec2) => Vec2 | null,
): Vec2 | null {
  const k1 = velocity(t, pos);
  if (!k1) return null;
  const mid = { x: pos.x + 0.5 * dt * k1.x, y: pos.y + 0.5 * dt * k1.y };
  const k2 = velocity(t + 0.5 * dt, mid);
  if (!k2) return null;
  return { x: pos.x + dt * k2.x, y: pos.y + dt * k2.y };
}

export function composeDrift(current: Vec2 | null, wind: Vec2 | null, alpha: number): Vec2 | null {
  if (!current || !Number.isFinite(alpha)) return null;
  if (alpha === 0) return current;
  if (!wind) return null;
  return { x: current.x + alpha * wind.x, y: current.y + alpha * wind.y };
}

export function advectConstantMs(input: {
  lat: number;
  lon: number;
  eastMs: number;
  northMs: number;
  windEastMs: number;
  windNorthMs: number;
  alpha: number;
  steps: number;
  dtSeconds: number;
}): { lat: number; lon: number } {
  const drift = composeDrift(
    { x: input.eastMs, y: input.northMs },
    input.alpha === 0 ? null : { x: input.windEastMs, y: input.windNorthMs },
    input.alpha,
  );
  if (!drift) throw new Error("UNRESOLVED");
  let lon = input.lon;
  let lat = input.lat;
  for (let step = 0; step < input.steps; step += 1) {
    const next = rk2Step({ x: lon, y: lat }, step * input.dtSeconds, input.dtSeconds, (_time, at) =>
      driftDegreesPerSecond(at.y, drift.x, drift.y),
    );
    if (!next) throw new Error("UNRESOLVED");
    lon = next.x;
    lat = next.y;
  }
  return { lat, lon };
}

export function reachesCoastalCell(
  lat: number,
  lon: number,
  target: { lat: number; lon: number },
  cellDeg = SMOC_GRID_DEG,
): boolean {
  return Math.abs(lat - target.lat) <= cellDeg / 2 && Math.abs(lon - target.lon) <= cellDeg / 2;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radiusKm = EARTH_RADIUS_M / 1000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.min(1, Math.sqrt(a)));
}

function finiteCoord(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 180
    ? value
    : null;
}

export function coastalTargetsFromFeatures(
  features: unknown,
  kind: "marina" | "anchorage",
  place: { lat: number; lon: number },
  limit: number,
): CoastalTarget[] {
  if (!Array.isArray(features)) return [];
  const targets: CoastalTarget[] = [];
  for (const feature of features) {
    if (!feature || typeof feature !== "object") continue;
    const geometry = (feature as { geometry?: { type?: unknown; coordinates?: unknown } }).geometry;
    const properties =
      (feature as { properties?: Record<string, unknown> | null }).properties ?? {};
    if (!geometry || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) continue;
    const lon = finiteCoord(geometry.coordinates[0]);
    const lat = finiteCoord(geometry.coordinates[1]);
    if (lat == null || lon == null || Math.abs(lat) > 90) continue;
    const rawId = properties["id"] ?? (feature as { id?: unknown }).id;
    if (rawId == null) continue;
    const name =
      typeof properties["name"] === "string" && properties["name"].trim()
        ? properties["name"].trim()
        : String(rawId);
    targets.push({ id: `${kind}:${String(rawId)}`, name, kind, lat, lon });
  }
  targets.sort(
    (a, b) =>
      haversineKm(place.lat, place.lon, a.lat, a.lon) -
        haversineKm(place.lat, place.lon, b.lat, b.lon) || a.id.localeCompare(b.id),
  );
  return targets.slice(0, limit);
}

interface PreparedField {
  timesMs: number[];
  lats: number[];
  lons: number[];
  grids: (Vec2 | null)[][][];
}

function prepareField(field: ForcingField): PreparedField {
  const latKeys: number[] = [];
  const lonKeys: number[] = [];
  const seenLat = new Set<number>();
  const seenLon = new Set<number>();
  for (const node of field.nodes) {
    const lat = Number(node.lat.toFixed(4));
    const lon = Number(node.lon.toFixed(4));
    if (!seenLat.has(lat)) {
      seenLat.add(lat);
      latKeys.push(lat);
    }
    if (!seenLon.has(lon)) {
      seenLon.add(lon);
      lonKeys.push(lon);
    }
  }
  latKeys.sort((a, b) => a - b);
  lonKeys.sort((a, b) => a - b);
  const latIndex = new Map(latKeys.map((lat, index) => [lat, index]));
  const lonIndex = new Map(lonKeys.map((lon, index) => [lon, index]));
  const timesMs = field.times.map((stamp) => Date.parse(stamp));
  if (timesMs.some((stamp) => !Number.isFinite(stamp))) throw new Error("PARSE_FAILURE");
  const grids: (Vec2 | null)[][][] = [];
  for (let timeIndex = 0; timeIndex < timesMs.length; timeIndex += 1) {
    const grid: (Vec2 | null)[][] = latKeys.map(() => lonKeys.map(() => null));
    const filled: boolean[][] = latKeys.map(() => lonKeys.map(() => false));
    for (const node of field.nodes) {
      const row = latIndex.get(Number(node.lat.toFixed(4)));
      const col = lonIndex.get(Number(node.lon.toFixed(4)));
      if (row == null || col == null) continue;
      if (filled[row]?.[col]) continue;
      const east = node.eastMs[timeIndex];
      const north = node.northMs[timeIndex];
      const rowFill = filled[row];
      const rowGrid = grid[row];
      if (!rowFill || !rowGrid) continue;
      rowFill[col] = true;
      rowGrid[col] = east == null || north == null ? null : { x: east, y: north };
    }
    grids.push(grid);
  }
  return { timesMs, lats: latKeys, lons: lonKeys, grids };
}

function bracket(axis: readonly number[], value: number): [number, number] | null {
  const count = axis.length;
  if (count === 0) return null;
  const first = axis[0];
  const last = axis[count - 1];
  if (first == null || last == null || value < first || value > last) return null;
  if (count === 1) return [0, 0];
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const at = axis[mid];
    if (at != null && at <= value) lo = mid;
    else hi = mid;
  }
  return [lo, hi];
}

function lerpCell(a: Vec2 | null, b: Vec2 | null, fraction: number): Vec2 | null {
  if (fraction <= 1e-12) return a;
  if (fraction >= 1 - 1e-12) return b;
  if (!a || !b) return null;
  return { x: a.x + fraction * (b.x - a.x), y: a.y + fraction * (b.y - a.y) };
}

function gridAtTime(field: PreparedField, timeMs: number): (Vec2 | null)[][] | null {
  const times = field.timesMs;
  const first = times[0];
  const last = times[times.length - 1];
  if (first == null || last == null || timeMs < first || timeMs > last) return null;
  const span = bracket(times, timeMs);
  if (!span) return null;
  const [lo, hi] = span;
  const t0 = times[lo];
  const t1 = times[hi];
  const lower = field.grids[lo];
  const upper = field.grids[hi];
  if (t0 == null || t1 == null || !lower || !upper) return null;
  const fraction = t1 === t0 ? 0 : (timeMs - t0) / (t1 - t0);
  return lower.map((row, rowIndex) =>
    row.map((cell, colIndex) => lerpCell(cell, upper[rowIndex]?.[colIndex] ?? null, fraction)),
  );
}

function bilinear(
  grid: readonly (readonly (Vec2 | null)[])[],
  lats: readonly number[],
  lons: readonly number[],
  lat: number,
  lon: number,
): Vec2 | null {
  const rowSpan = bracket(lats, lat);
  const colSpan = bracket(lons, lon);
  if (!rowSpan || !colSpan) return null;
  const [i0, i1] = rowSpan;
  const [j0, j1] = colSpan;
  const lat0 = lats[i0];
  const lat1 = lats[i1];
  const lon0 = lons[j0];
  const lon1 = lons[j1];
  if (lat0 == null || lat1 == null || lon0 == null || lon1 == null) return null;
  if (i0 === i1 && Math.abs(lat - lat0) > SMOC_GRID_DEG / 2) return null;
  if (j0 === j1 && Math.abs(lon - lon0) > SMOC_GRID_DEG / 2) return null;
  const ty = lat1 === lat0 ? 0 : (lat - lat0) / (lat1 - lat0);
  const tx = lon1 === lon0 ? 0 : (lon - lon0) / (lon1 - lon0);
  const c00 = grid[i0]?.[j0] ?? null;
  const c10 = grid[i0]?.[j1] ?? null;
  const c01 = grid[i1]?.[j0] ?? null;
  const c11 = grid[i1]?.[j1] ?? null;
  const parts: [Vec2 | null, number][] = [
    [c00, (1 - tx) * (1 - ty)],
    [c10, tx * (1 - ty)],
    [c01, (1 - tx) * ty],
    [c11, tx * ty],
  ];
  let east = 0;
  let north = 0;
  for (const [cell, weight] of parts) {
    if (weight <= 1e-12) continue;
    if (!cell) return null;
    east += weight * cell.x;
    north += weight * cell.y;
  }
  return { x: east, y: north };
}

function sampleField(
  field: PreparedField,
  cache: Map<number, (Vec2 | null)[][] | null>,
  timeMs: number,
  lat: number,
  lon: number,
): Vec2 | null {
  let grid = cache.get(timeMs);
  if (grid === undefined) {
    grid = gridAtTime(field, timeMs);
    cache.set(timeMs, grid);
  }
  if (!grid) return null;
  return bilinear(grid, field.lats, field.lons, lat, lon);
}

export interface DriftInput {
  particles: DriftParticle[];
  currents: ForcingField;
  wind: ForcingField | null;
  alpha: number;
  targets: CoastalTarget[];
}

function insideAny(lat: number, lon: number, targets: readonly CoastalTarget[]): boolean {
  return targets.some((target) => reachesCoastalCell(lat, lon, target));
}

export function runDrift(input: DriftInput): DriftResult {
  if (!Number.isFinite(input.alpha) || input.alpha < 0 || input.alpha > WINDAGE_MAX)
    throw new Error("INVALID_WINDAGE");
  if (input.particles.length > 250) throw new Error("TOO_MANY_PARTICLES");
  if (input.alpha > 0 && !input.wind) throw new Error("WIND_REQUIRED");
  const seeded = input.particles.length;
  const currents = prepareField(input.currents);
  const wind = input.wind ? prepareField(input.wind) : null;
  const currentCache = new Map<number, (Vec2 | null)[][] | null>();
  const windCache = new Map<number, (Vec2 | null)[][] | null>();
  const origin = currents.timesMs[0];
  if (origin == null) throw new Error("PARSE_FAILURE");
  const noParticles = seeded === 0;
  const tracks = input.particles.map((particle) => {
    let lat = particle.lat;
    let lon = particle.lon;
    let arrivedHour: number | null = insideAny(lat, lon, input.targets) ? 0 : null;
    const points: DriftTrackPoint[] = [];
    const push = (hour: number, east: number | null, north: number | null, unresolved: boolean) => {
      const arrived = arrivedHour != null;
      points.push({
        hour,
        lat,
        lon,
        status: arrived ? "arrived" : unresolved ? "unresolved" : "ok",
        eastMs: east,
        northMs: north,
      });
    };
    push(0, null, null, false);
    for (let step = 0; step < DRIFT_HOURS; step += 1) {
      // Forecast time is seconds from the first sample. RK2's midpoint is half a step later.
      const timeSeconds = step * DRIFT_DT_SECONDS;
      const timeMs = origin + timeSeconds * 1000;
      const currentNow = sampleField(currents, currentCache, timeMs, lat, lon);
      const windNow =
        input.alpha === 0 || !wind ? null : sampleField(wind, windCache, timeMs, lat, lon);
      const driftNow = composeDrift(currentNow, windNow, input.alpha);
      const next = rk2Step({ x: lon, y: lat }, timeSeconds, DRIFT_DT_SECONDS, (time, at) => {
        const sampleMs = origin + time * 1000;
        const current = sampleField(currents, currentCache, sampleMs, at.y, at.x);
        const windVec =
          input.alpha === 0 || !wind ? null : sampleField(wind, windCache, sampleMs, at.y, at.x);
        const drift = composeDrift(current, windVec, input.alpha);
        if (!drift) return null;
        return driftDegreesPerSecond(at.y, drift.x, drift.y);
      });
      const unresolved =
        !next || !Number.isFinite(next.x) || !Number.isFinite(next.y) || Math.abs(next.y) > 90;
      if (!unresolved && next) {
        lon = next.x;
        lat = next.y;
      }
      if (arrivedHour == null && insideAny(lat, lon, input.targets)) arrivedHour = step + 1;
      push(step + 1, driftNow?.x ?? null, driftNow?.y ?? null, unresolved);
    }
    return { id: particle.id, points, arrivedHour };
  });
  const risks: DriftRisk[] = RISK_DAYS.map((day) => {
    const hour = day * 24;
    if (noParticles)
      return { day, hour, arrived: 0, seeded: 0, fraction: null, reason: "no_particles" };
    const arrived = tracks.filter(
      (track) => track.arrivedHour != null && track.arrivedHour <= hour,
    ).length;
    return { day, hour, arrived, seeded, fraction: arrived / seeded, reason: null };
  });
  const perTarget = input.targets.map((target) => ({
    id: target.id,
    name: target.name,
    kind: target.kind,
    byDay: RISK_DAYS.map((day) => {
      const hour = day * 24;
      if (noParticles) return { day, arrived: 0, fraction: null };
      const arrived = tracks.filter((track) =>
        track.points.some(
          (point) => point.hour <= hour && reachesCoastalCell(point.lat, point.lon, target),
        ),
      ).length;
      return { day, arrived, fraction: arrived / seeded };
    }),
  }));
  let unresolved = 0;
  let offshore = 0;
  let arrivedByHour168 = 0;
  let startedInside = 0;
  for (const track of tracks) {
    if (track.arrivedHour === 0) startedInside += 1;
    if (track.arrivedHour != null) arrivedByHour168 += 1;
    else if (track.points[track.points.length - 1]?.status === "unresolved") unresolved += 1;
    else offshore += 1;
  }
  return {
    seeded,
    risks,
    perTarget,
    counts: { unresolved, offshore, arrivedByHour168, startedInside },
    tracks,
    scheme: DRIFT_SCHEME,
    alpha: input.alpha,
    dtSeconds: DRIFT_DT_SECONDS,
    hours: DRIFT_HOURS,
  };
}

function csvCell(value: string): string {
  if (/[",\n\r]/u.test(value)) return `"${value.replace(/"/gu, '""')}"`;
  return value;
}

export function particlesCsv(result: DriftResult): string {
  const lines = ["id,hour,latitude,longitude,status,arrived_hour,east_ms,north_ms"];
  for (const track of result.tracks) {
    for (const point of track.points) {
      lines.push(
        [
          csvCell(track.id),
          String(point.hour),
          String(point.lat),
          String(point.lon),
          point.status,
          track.arrivedHour == null ? "" : String(track.arrivedHour),
          point.eastMs == null ? "" : String(point.eastMs),
          point.northMs == null ? "" : String(point.northMs),
        ].join(","),
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

export function particlesFromSeeds(particles: readonly SeedParticle[]): DriftParticle[] {
  return particles.map((particle) => ({ id: particle.id, lat: particle.lat, lon: particle.lon }));
}
