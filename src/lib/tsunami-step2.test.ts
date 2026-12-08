import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { empiricalExceedance, parseNceiEventPage } from "./ncei-tsunami";
import { contourSegments, slab2DepthContours, SLAB2_CONTOUR_LEVELS_KM } from "./slab2-contours";
import { faultFromCustom, loadSlab2, ruptureDimensions, type GridSidecar } from "./tsunami-physics";
import { inRegionalCoverage, studyBox } from "./tsunami-coverage";

const events = parseNceiEventPage(
  JSON.parse(readFileSync("src/lib/fixtures/ncei-tsunamis-pr-usvi.json", "utf8")),
).items;
const buf = (name: string) => readFileSync(`public/data/slab2/${name}`);
const slabSide = JSON.parse(
  readFileSync("public/data/slab2/car_slab2.json", "utf8"),
) as GridSidecar;
const etopoSide = JSON.parse(
  readFileSync("public/data/etopo/etopo2022-pr-usvi-2arcmin.json", "utf8"),
) as GridSidecar;
const slab2 = loadSlab2({
  sidecar: slabSide,
  layers: {
    dep: buf("car_slab2_dep.i16"),
    dip: buf("car_slab2_dip.i16"),
    str: buf("car_slab2_str.i16"),
    unc: buf("car_slab2_unc.i16"),
  },
});
const thresholds = [0.1, 0.3, 0.5, 1, 2, 3, 5];

describe("empiricalExceedance on the real NCEI fixture", () => {
  const end = 2026,
    result = empiricalExceedance(events, thresholds, 1900, end)!;
  const eligible = events.filter(
    (e) =>
      (e.eventValidity ?? -9) >= 3 &&
      (e.year ?? 0) >= 1900 &&
      (e.year ?? 9999) <= end &&
      e.maxWaterHeight != null,
  );
  it("keeps validity >= 3, year >= 1900 and reported heights only", () =>
    expect(result.eligible).toBe(eligible.length));
  it.each(thresholds)("rate and probabilities at %s m follow lambda = count / span", (x) => {
    const row = result.rows.find((r) => r.thresholdM === x)!,
      count = eligible.filter((e) => e.maxWaterHeight! > x).length;
    expect(row.count).toBe(count);
    expect(row.annualRate).toBeCloseTo(count / (end - 1900), 12);
    for (const T of [50, 100])
      expect(row.probabilities.find((p) => p.years === T)!.probability).toBeCloseTo(
        1 - Math.exp(-(count / (end - 1900)) * T),
        12,
      );
  });
  it("rejects an empty time span", () =>
    expect(empiricalExceedance(events, thresholds, 1900, 1900)).toBeNull());
});

describe("Slab2 marching-squares contours on the real asset", () => {
  const depth = (i: number) => -slab2.depthKm[i]!;
  const contours = slab2DepthContours(slab2);
  it("produces the five requested levels with segments", () => {
    expect(contours.map((c) => c.levelKm)).toEqual([...SLAB2_CONTOUR_LEVELS_KM]);
    for (const c of contours) expect(c.segments.length).toBeGreaterThan(0);
  });
  it("every vertex interpolates between two adjacent real nodes bracketing the level", () => {
    const { ncols, lat0, lon0, dlat, dlon } = slabSide;
    for (const { levelKm, segments } of contours)
      for (const segment of segments)
        for (const v of segment) {
          const va = depth(v.a),
            vb = depth(v.b);
          expect(Number.isFinite(va) && Number.isFinite(vb)).toBe(true);
          expect(Math.min(va, vb)).toBeLessThanOrEqual(levelKm);
          expect(Math.max(va, vb)).toBeGreaterThanOrEqual(levelKm);
          const ra = Math.floor(v.a / ncols),
            ca = v.a % ncols,
            rb = Math.floor(v.b / ncols),
            cb = v.b % ncols;
          expect(Math.abs(ra - rb) + Math.abs(ca - cb)).toBe(1);
          const tt = va === vb ? 0.5 : (levelKm - va) / (vb - va);
          expect(v.lat).toBeCloseTo(lat0 + (ra + tt * (rb - ra)) * dlat, 9);
          expect(v.lon).toBeCloseTo(lon0 + (ca + tt * (cb - ca)) * dlon, 9);
        }
  });
  it("skips cells with a missing node", () => {
    expect(
      contourSegments(
        {
          nrows: 2,
          ncols: 2,
          lat0: 0,
          lon0: 0,
          dlat: 1,
          dlon: 1,
          values: [10, 30, Number.NaN, 30],
        },
        20,
      ),
    ).toEqual([]);
  });
});

describe("what-if and coverage helpers", () => {
  it("builds a user-defined fault from the scaling relation and keeps the top below the seafloor", () => {
    const f = faultFromCustom(18.5, -66, 8, "blaser", {
      strikeDeg: 100,
      dipDeg: 20,
      rakeDeg: 90,
      depthKm: 1,
    })!;
    const dims = ruptureDimensions(8, "blaser");
    expect(f.source).toBe("user-defined");
    expect(f.lengthKm).toBeCloseTo(dims.lengthKm, 12);
    expect(f.centroidDepthKm).toBeCloseTo((Math.sin((20 * Math.PI) / 180) * dims.widthKm) / 2, 12);
    expect(f.depthAdjustedKm).toBeCloseTo(f.centroidDepthKm - 1, 12);
    expect(
      faultFromCustom(18.5, -66, 8, "blaser", {
        strikeDeg: 100,
        dipDeg: 0,
        rakeDeg: 90,
        depthKm: 10,
      }),
    ).toBeNull();
  });
  it("clips the study box and reads coverage from both sidecars", () => {
    expect(studyBox(89, 179)).toEqual({ minLat: 86.5, maxLat: 90, minLon: 176.5, maxLon: 180 });
    expect(inRegionalCoverage(18.4655, -66.1057, slabSide, etopoSide)).toBe(true);
    expect(inRegionalCoverage(40.54, -74.13, slabSide, etopoSide)).toBe(false);
    expect(inRegionalCoverage(21.5, -66, slabSide, etopoSide)).toBe(false); // inside ETOPO, north of Slab2
  });
});
