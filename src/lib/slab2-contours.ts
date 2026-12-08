// Pure marching-squares contours over a regular grid (no smoothing, no interpolation beyond edges).
import type { Slab2Grid } from "./tsunami-physics";

export interface ContourGrid {
  nrows: number;
  ncols: number;
  lat0: number;
  lon0: number;
  dlat: number;
  dlon: number;
  values: ArrayLike<number>;
}
/** A vertex on the grid edge between nodes `a` and `b` (row-major indices) where the level is crossed. */
export interface ContourVertex {
  lat: number;
  lon: number;
  a: number;
  b: number;
}
export type ContourSegment = [ContourVertex, ContourVertex];
export const SLAB2_CONTOUR_LEVELS_KM = [20, 40, 60, 80, 100] as const;

export function contourSegments(grid: ContourGrid, level: number): ContourSegment[] {
  const { nrows, ncols, lat0, lon0, dlat, dlon, values } = grid,
    out: ContourSegment[] = [];
  const vertex = (a: number, b: number): ContourVertex => {
    const va = values[a]!,
      vb = values[b]!,
      t = va === vb ? 0.5 : (level - va) / (vb - va);
    const ra = Math.floor(a / ncols),
      ca = a % ncols,
      rb = Math.floor(b / ncols),
      cb = b % ncols;
    return {
      lat: lat0 + (ra + t * (rb - ra)) * dlat,
      lon: lon0 + (ca + t * (cb - ca)) * dlon,
      a,
      b,
    };
  };
  for (let r = 0; r < nrows - 1; r += 1)
    for (let c = 0; c < ncols - 1; c += 1) {
      const sw = r * ncols + c,
        corners = [sw, sw + 1, sw + ncols + 1, sw + ncols]; // SW, SE, NE, NW
      const v = corners.map((i) => values[i]!);
      if (!v.every(Number.isFinite)) continue;
      const high = v.map((x) => x >= level);
      const edges: number[] = [];
      for (let e = 0; e < 4; e += 1) if (high[e] !== high[(e + 1) % 4]) edges.push(e);
      const edgeVertex = (e: number) => vertex(corners[e]!, corners[(e + 1) % 4]!);
      if (edges.length === 2) out.push([edgeVertex(edges[0]!), edgeVertex(edges[1]!)]);
      else if (edges.length === 4) {
        // Saddle: the cell centre (mean of corners) decides which corners are cut off.
        const centreHigh = (v[0]! + v[1]! + v[2]! + v[3]!) / 4 >= level;
        for (let k = 0; k < 4; k += 1)
          if (high[k] !== centreHigh) out.push([edgeVertex((k + 3) % 4), edgeVertex(k)]);
      }
    }
  return out;
}

/** Slab2 depth is negative below sea level; contours are drawn on the positive depth in km. */
export function slab2DepthContours(
  slab2: Slab2Grid,
  levels: readonly number[] = SLAB2_CONTOUR_LEVELS_KM,
): { levelKm: number; segments: ContourSegment[] }[] {
  const spec = slab2.sidecar,
    values = new Float64Array(slab2.depthKm.length);
  for (let i = 0; i < values.length; i += 1) values[i] = -slab2.depthKm[i]!;
  const grid = {
    nrows: spec.nrows,
    ncols: spec.ncols,
    lat0: spec.lat0,
    lon0: spec.lon0,
    dlat: spec.dlat,
    dlon: spec.dlon,
    values,
  };
  return levels.map((levelKm) => ({ levelKm, segments: contourSegments(grid, levelKm) }));
}
