// Browser-safe study-box, coverage and run-up helpers for the tsunami screening panel.
import { haversineKm, type GridSidecar } from "./tsunami-physics";
import type { NceiRunup } from "./ncei-tsunami";

export interface Box {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}
export const STUDY_HALF_DEG = 2.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export function studyBox(lat: number, lon: number, half = STUDY_HALF_DEG): Box {
  return {
    minLat: r4(clamp(lat - half, -90, 90)),
    maxLat: r4(clamp(lat + half, -90, 90)),
    minLon: r4(clamp(lon - half, -180, 180)),
    maxLon: r4(clamp(lon + half, -180, 180)),
  };
}
export const boxQuery = (box: Box) =>
  `minLat=${box.minLat}&maxLat=${box.maxLat}&minLon=${box.minLon}&maxLon=${box.maxLon}`;
export function sidecarExtent(spec: GridSidecar): Box {
  return {
    minLat: spec.lat0,
    maxLat: spec.lat0 + (spec.nrows - 1) * spec.dlat,
    minLon: spec.lon0,
    maxLon: spec.lon0 + (spec.ncols - 1) * spec.dlon,
  };
}
export const insideBox = (box: Box, lat: number, lon: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  lat >= box.minLat &&
  lat <= box.maxLat &&
  lon >= box.minLon &&
  lon <= box.maxLon;
export function intersectBoxes(a: Box, b: Box): Box | null {
  const box = {
    minLat: Math.max(a.minLat, b.minLat),
    maxLat: Math.min(a.maxLat, b.maxLat),
    minLon: Math.max(a.minLon, b.minLon),
    maxLon: Math.min(a.maxLon, b.maxLon),
  };
  return box.minLat < box.maxLat && box.minLon < box.maxLon ? box : null;
}
/** Regional model coverage: inside both the Slab2 and the ETOPO sidecar extents. */
export function coverageBox(slab2: GridSidecar, etopo: GridSidecar): Box | null {
  return intersectBoxes(sidecarExtent(slab2), sidecarExtent(etopo));
}
export function inRegionalCoverage(
  lat: number,
  lon: number,
  slab2: GridSidecar,
  etopo: GridSidecar,
): boolean {
  return insideBox(sidecarExtent(slab2), lat, lon) && insideBox(sidecarExtent(etopo), lat, lon);
}
export function runupSummary(runups: NceiRunup[]): { count: number; maxRunupM: number | null } {
  const heights = runups.map((r) => r.runupHt).filter((h): h is number => h != null);
  return { count: runups.length, maxRunupM: heights.length ? Math.max(...heights) : null };
}
export function nearestRunups(
  runups: NceiRunup[],
  lat: number,
  lon: number,
  n = 3,
): { runup: NceiRunup; distanceKm: number }[] {
  return runups
    .filter((r) => r.latitude != null && r.longitude != null)
    .map((runup) => ({
      runup,
      distanceKm: haversineKm(lat, lon, runup.latitude!, runup.longitude!),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.runup.id - b.runup.id)
    .slice(0, n);
}
