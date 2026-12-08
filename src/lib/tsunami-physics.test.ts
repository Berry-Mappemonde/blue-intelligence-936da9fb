import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BLASER_2010_SUBDUCTION_REVERSE,
  DEFAULT_COASTAL_DEPTH_M,
  GRAVITY_MPS2,
  SHEAR_MODULUS_PA,
  catalogueMmax,
  exceedanceProbability,
  faultFromMomentTensor,
  faultFromSlab2,
  greenAmplify,
  grFit,
  loadEtopo,
  loadSlab2,
  okada85,
  peakUpliftM,
  ruptureDimensions,
  sampleDepth,
  sampleEtopoElevation,
  sampleSlab2,
  screeningHazard,
  seismicMomentNm,
  spread,
  travelTimeMinutes,
  uniformSlipM,
  upliftField,
  type EtopoGrid,
} from "./tsunami-physics";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const slabSidecar = json("public/data/slab2/car_slab2.json");
const etopoSidecar = json("public/data/etopo/etopo2022-pr-usvi-2arcmin.json");
const slabLayer = (name: string) => readFileSync(`public/data/slab2/car_slab2_${name}.i16`);
const slab2 = loadSlab2({
  sidecar: slabSidecar,
  layers: {
    dep: slabLayer("dep"),
    dip: slabLayer("dip"),
    str: slabLayer("str"),
    unc: slabLayer("unc"),
  },
});
const etopo = loadEtopo({
  sidecar: etopoSidecar,
  data: readFileSync("public/data/etopo/etopo2022-pr-usvi-2arcmin.i16"),
});

describe("Okada 1985 closed-form solution", () => {
  it("matches all nine Table 2 case-2 components from the recorded reference", () => {
    const fixture = json("src/lib/fixtures/okada85-table2.json");
    const input = fixture.inputs;
    const cases = [
      ["strike_slip_U1", 1, 0, 0],
      ["dip_slip_U2", 0, 1, 0],
      ["tensile_U3", 0, 0, 1],
    ] as const;
    for (const [name, u1, u2, u3] of cases) {
      const actual = okada85(
        input.x,
        input.y,
        input.d,
        input.dip_deg,
        input.L,
        input.W,
        u1,
        u2,
        u3,
        input.nu,
      );
      for (const component of ["ux", "uy", "uz"] as const) {
        const expected = fixture.expected[name][component];
        expect(Math.abs(actual[component] - expected), `${name} ${component}`).toBeLessThanOrEqual(
          Math.max(1e-6, Math.abs(expected) * 5e-4),
        );
      }
    }
  });

  it("has zero along-strike ux by symmetry for pure dip slip on a vertical fault", () => {
    expect(okada85(3 / 2, 3, 4, 90, 3, 2, 0, 1).ux).toBeCloseTo(0, 12);
  });
});

describe("published scaling relations and real grid assets", () => {
  it("reproduces the Blaser/Mulia published Mw 7.8 check dimensions", () => {
    const dimensions = ruptureDimensions(7.8, "blaser");
    expect(dimensions.lengthKm).toBeCloseTo(102, 0);
    expect(dimensions.widthKm).toBeCloseTo(51, 0);
    expect(dimensions.lengthKm).toBeCloseTo(10 ** (-2.28 + 0.55 * 7.8), 12);
    expect(dimensions.widthKm).toBeCloseTo(10 ** (-1.8 + 0.45 * 7.8), 12);
    expect(BLASER_2010_SUBDUCTION_REVERSE.citation).toContain("Blaser");
  });

  it("uses Wells & Coppersmith reverse coefficients and documented rigidity", () => {
    const dimensions = ruptureDimensions(7, "wells-coppersmith");
    expect(dimensions).toEqual({
      lengthKm: 10 ** (-2.42 + 0.58 * 7),
      widthKm: 10 ** (-1.61 + 0.41 * 7),
    });
    expect(seismicMomentNm(7)).toBe(10 ** (1.5 * 7 + 9.1));
    expect(uniformSlipM(7, dimensions.lengthKm, dimensions.widthKm)).toBeCloseTo(
      seismicMomentNm(7) /
        (SHEAR_MODULUS_PA * dimensions.lengthKm * 1000 * dimensions.widthKm * 1000),
      12,
    );
  });

  it("reads every stored Slab2 sample exactly from the int16 LE assets", () => {
    const samples = json("src/lib/fixtures/tsunami-asset-samples.json").slab2;
    for (const sample of Object.values(samples) as {
      lat: number;
      lon: number;
      dep: number;
      dip: number;
      str: number;
      unc: number;
    }[]) {
      expect(sampleSlab2(slab2, sample.lat, sample.lon)).toEqual({
        depthKm: sample.dep,
        dipDeg: sample.dip,
        strikeDeg: sample.str,
        uncKm: sample.unc,
      });
    }
    expect(sampleSlab2(slab2, 0, 0)).toBeNull();
  });

  it("reads every stored ETOPO sample exactly and returns no depth on land", () => {
    const samples = json("src/lib/fixtures/tsunami-asset-samples.json").etopo;
    for (const sample of Object.values(samples) as { lat: number; lon: number; z: number }[]) {
      expect(sampleEtopoElevation(etopo, sample.lat, sample.lon)).toBe(sample.z);
      expect(sampleDepth(etopo, sample.lat, sample.lon)).toBe(-sample.z);
    }
    expect(sampleDepth(etopo, 18.2208, -66.5901)).toBeNull();
  });

  it("builds a Slab2-centred reverse fault without replacing missing nodes", () => {
    const fault = faultFromSlab2(19, -66, 7.8, "blaser", slab2);
    expect(fault).toMatchObject({
      lat: 19,
      lon: -66,
      centroidDepthKm: 36.9,
      dipDeg: 27.09,
      strikeDeg: 91.96,
      rakeDeg: 90,
      source: "slab2",
    });
    expect(faultFromSlab2(0, 0, 7.8, "blaser", slab2)).toBeNull();
  });

  it("selects and names the USGS nodal plane closer to the local Slab2 dip", () => {
    const detail = awaitDetail();
    const slabDip = sampleSlab2(slab2, detail.lat, detail.lon)!.dipDeg;
    const expected =
      Math.abs(detail.momentTensor!.nodalPlanes[0].dip - slabDip) <=
      Math.abs(detail.momentTensor!.nodalPlanes[1].dip - slabDip)
        ? 1
        : 2;
    const fault = faultFromMomentTensor(detail, 6.4, slab2);
    expect(fault?.selectedNodalPlane).toBe(expected);
    expect(fault?.dipDeg).toBe(detail.momentTensor!.nodalPlanes[expected - 1]!.dip);
    expect(fault?.centroidDepthKm).toBe(21.5);
  });
});
function awaitDetail() {
  const raw = json("src/lib/fixtures/usgs-quake-usc000m1w9.json");
  const product = raw.properties.products["moment-tensor"][0];
  const p = product.properties;
  return {
    lat: raw.geometry.coordinates[1],
    lon: raw.geometry.coordinates[0],
    depthKm: raw.geometry.coordinates[2],
    momentTensor: {
      derivedDepthKm: Number(p["derived-depth"]),
      nodalPlanes: [
        {
          strike: Number(p["nodal-plane-1-strike"]),
          dip: Number(p["nodal-plane-1-dip"]),
          rake: Number(p["nodal-plane-1-rake"]),
        },
        {
          strike: Number(p["nodal-plane-2-strike"]),
          dip: Number(p["nodal-plane-2-dip"]),
          rake: Number(p["nodal-plane-2-rake"]),
        },
      ] as [
        { strike: number; dip: number; rake: number },
        { strike: number; dip: number; rake: number },
      ],
    },
  };
}

describe("uplift, propagation, and travel time", () => {
  it("returns the vertical field and explicitly identifies its screening approximations", () => {
    const fault = faultFromSlab2(19, -66, 7, "blaser", slab2)!;
    const field = upliftField(fault, { eastKm: [-50, 0, 50], northKm: [-50, 0, 50] });
    expect(field.uz).toHaveLength(9);
    expect(field.initialAmplitudeM).toBe(Math.max(0, field.maxUzM));
    expect(field.maxUpliftM).toBeGreaterThanOrEqual(0);
    expect(field.maxSubsidenceM).toBeGreaterThanOrEqual(0);
    expect(field.assumptions).toEqual(
      expect.arrayContaining(["no Kajiura filter", "no horizontal-displacement contribution"]),
    );
  });

  it("honours the deep-water speed on a straight path through a real ETOPO slice", () => {
    // Rows 54–56 and columns 193–203 of the real asset; depths on row 55 are 3800–4200 m.
    const row0 = 54,
      col0 = 193,
      nrows = 3,
      ncols = 11;
    const elevationM = new Float64Array(nrows * ncols);
    for (let row = 0; row < nrows; row += 1)
      for (let col = 0; col < ncols; col += 1)
        elevationM[row * ncols + col] =
          etopo.elevationM[(row0 + row) * etopoSidecar.ncols + col0 + col]!;
    const slice: EtopoGrid = {
      sidecar: {
        ...etopoSidecar,
        nrows,
        ncols,
        lat0: etopoSidecar.lat0 + row0 * etopoSidecar.dlat,
        lon0: etopoSidecar.lon0 + col0 * etopoSidecar.dlon,
      },
      elevationM,
    };
    const point = (col: number) => ({
      lat: slice.sidecar.lat0 + slice.sidecar.dlat,
      lon: slice.sidecar.lon0 + col * slice.sidecar.dlon,
    });
    const times = travelTimeMinutes(slice, point(0), [point(3), point(6), point(10)]);
    expect(times.every((time) => time != null)).toBe(true);
    expect(times[0]!).toBeLessThan(times[1]!);
    expect(times[1]!).toBeLessThan(times[2]!);
    const distanceM =
      ((10 * slice.sidecar.dlon * Math.PI) / 180) *
      6371.0088 *
      Math.cos((point(0).lat * Math.PI) / 180) *
      1000;
    const speed = distanceM / (times[2]! * 60);
    const reference = Math.sqrt(GRAVITY_MPS2 * 4000);
    expect(reference).toBeCloseTo(198, 0);
    expect(Math.abs(speed - reference) / reference).toBeLessThan(0.05);
    expect(travelTimeMinutes(slice, { lat: 0, lon: 0 }, [point(1)])[0]).toBeNull();
  });

  it("evaluates Green law, cylindrical spreading, and Poisson exceedance exactly", () => {
    expect(greenAmplify(2, 4000, 1)).toBe(2 * 4000 ** 0.25);
    expect(greenAmplify(2, 4000, DEFAULT_COASTAL_DEPTH_M)).toBe(2 * 4000 ** 0.25);
    expect(spread(25, 100)).toBe(1);
    expect(spread(200, 100)).toBe(Math.sqrt(50 / 200));
    expect(exceedanceProbability(0.02, 50)).toBe(1 - Math.exp(-1));
  });
});

describe("Gutenberg–Richter and first-order screening", () => {
  const hazardFixture = json("src/lib/fixtures/usgs-quakes-hazard-pr-usvi.json");
  const mags = hazardFixture.features.map(
    (feature: { properties: { mag: number } }) => feature.properties.mag,
  );

  it("fits only real catalogue events at or above Mc", () => {
    const years =
      (hazardFixture.metadata.generated - Date.parse("1900-01-01T00:00:00Z")) / (365.25 * 86400000);
    const fit = grFit(mags, 6, 0.1, years);
    expect(fit.b).not.toBeNull();
    expect(Number.isFinite(fit.b)).toBe(true);
    expect(fit.b!).toBeGreaterThan(0);
    expect(fit.n).toBe(mags.filter((mag: number) => mag >= 6).length);
    expect(fit.years).toBe(years);
    expect(catalogueMmax(mags)).toBe(Math.max(...mags));
  });

  it("matches a hand-computed Aki/Utsu value on a tiny explicit array", () => {
    const values = [6.0, 6.1, 6.5, 7.0],
      mean = values.reduce((a, b) => a + b, 0) / values.length;
    const expectedB = Math.log10(Math.E) / (mean - (6 - 0.1 / 2));
    const fit = grFit(values, 6, 0.1, 10);
    expect(fit).toEqual({ b: expectedB, bStdErr: expectedB / 2, aAnnual: 0.4, n: 4, years: 10 });
    expect(grFit(values, 7.1).n).toBe(0);
    expect(grFit(values, 7.1).b).toBeNull();
  });

  it("keeps screening probabilities monotone and equal to 1-exp(-lambda*T)", () => {
    // Two real fixture events, the real catalogue bbox/duration, and real Slab2/ETOPO grids.
    const query = new URL(hazardFixture.metadata.url).searchParams;
    const years =
      (hazardFixture.metadata.generated - Date.parse("1900-01-01T00:00:00Z")) / (365.25 * 86400000);
    const result = screeningHazard({
      site: { lat: 18.508333333333326, lon: -66.09166666666667 },
      catalogue: {
        events: hazardFixture.features
          .slice(0, 2)
          .map((feature: { properties: { mag: number } }) => ({ mag: feature.properties.mag })),
        bbox: {
          minLat: Number(query.get("minlatitude")),
          maxLat: Number(query.get("maxlatitude")),
          minLon: Number(query.get("minlongitude")),
          maxLon: Number(query.get("maxlongitude")),
        },
        years,
      },
      slab2,
      etopo,
      Mc: 6,
      Mmax: 6.1,
      years: [50, 100],
      thresholds: [0.1, 1],
      relation: "blaser",
      sourceStep: 1000,
    });
    for (const period of [50, 100]) {
      const curve = result.curve.filter((point) => point.years === period);
      expect(curve[1]!.probability).toBeLessThanOrEqual(curve[0]!.probability);
      for (const point of curve)
        expect(point.probability).toBe(1 - Math.exp(-point.annualRate * period));
    }
    for (let index = 0; index < result.curve.length / 2; index += 1)
      expect(result.curve[index + result.curve.length / 2]!.probability).toBeGreaterThanOrEqual(
        result.curve[index]!.probability,
      );
    expect(result.assumptions.map((assumption) => assumption.id)).toEqual(
      expect.arrayContaining([
        "Mc",
        "Mmax",
        "b",
        "rigidityPa",
        "scalingRelation",
        "hCoastM",
        "sourceSpacing",
        "limitations",
      ]),
    );
    expect(result.assumptions.find((assumption) => assumption.id === "limitations")?.value).toEqual(
      ["not a full PTHA", "not an official warning", "not run-up"],
    );
  });
});

describe("Okada placement on the real Slab2 / ETOPO 2022 grids", () => {
  const halfHeight = (fault: { dipDeg: number; widthKm: number }) =>
    (Math.sin((fault.dipDeg * Math.PI) / 180) * fault.widthKm) / 2;

  it("removes the ETOPO water depth from the Slab2 sea-level depth (Okada surface = seafloor)", () => {
    const node = sampleSlab2(slab2, 19.6, -66)!,
      water = sampleDepth(etopo, 19.6, -66)!;
    const fault = faultFromSlab2(19.6, -66, 7, "blaser", slab2, etopo)!;
    expect(fault.depthReference).toBe("seafloor");
    expect(fault.waterDepthM).toBe(water);
    expect(fault.depthAdjustedKm).toBe(0);
    expect(fault.centroidDepthKm).toBeCloseTo(Math.abs(node.depthKm) - water / 1000, 10);
    expect(faultFromSlab2(19.6, -66, 7, "blaser", slab2)?.depthReference).toBe("as-given");
  });

  it("never lets the rupture top rise above the seafloor and reports the shift", () => {
    const fault = faultFromSlab2(19.6, -66, 8.5, "blaser", slab2, etopo)!;
    expect(fault.centroidDepthKm - halfHeight(fault)).toBeGreaterThanOrEqual(-1e-12);
    expect(fault.depthAdjustedKm).toBeGreaterThan(0);
    const R =
      (1.5 * Math.max(fault.lengthKm, fault.widthKm * Math.cos((fault.dipDeg * Math.PI) / 180))) /
      2;
    const axis = Array.from({ length: 25 }, (_, i) => -R + (2 * R * i) / 24);
    expect(
      Number.isFinite(upliftField(fault, { eastKm: axis, northKm: axis.slice() }).maxUpliftM),
    ).toBe(true);
  });

  it("screening peak uplift agrees within 3 % with a much denser fault-aligned search (incl. the up-dip edge limit)", () => {
    for (const [lat, lon, Mw] of [
      [19.6, -66, 8],
      [19.5, -66.5, 8],
      [19, -66, 7.5],
      [19.6, -66, 8.5],
    ] as const) {
      const fault = faultFromSlab2(lat, lon, Mw, "blaser", slab2, etopo)!;
      const dip = (fault.dipDeg * Math.PI) / 180,
        w = fault.widthKm * Math.cos(dip),
        bottom = fault.centroidDepthKm + (Math.sin(dip) * fault.widthKm) / 2;
      let dense = 0;
      const ys = [
        ...Array.from({ length: 1201 }, (_, j) => -w + (3 * w * j) / 1200),
        ...[2, 3, 4, 5, 6, 7].map((k) => w * (1 - 10 ** -k)),
      ];
      for (let i = 0; i <= 32; i += 1)
        for (const y of ys) {
          const uz = okada85(
            (fault.lengthKm * i) / 32,
            y,
            bottom,
            fault.dipDeg,
            fault.lengthKm,
            fault.widthKm,
            0,
            fault.slipM,
          ).uz;
          if (Number.isFinite(uz)) dense = Math.max(dense, uz);
        }
      expect(Math.abs(peakUpliftM(fault) - dense) / dense).toBeLessThan(0.03);
    }
  });

  it("uses the exact uz(x) = uz(L - x) symmetry of pure dip-slip (rake 90)", () => {
    const fault = faultFromSlab2(19.5, -66.5, 8, "blaser", slab2, etopo)!;
    const dip = (fault.dipDeg * Math.PI) / 180,
      w = fault.widthKm * Math.cos(dip),
      bottom = fault.centroidDepthKm + (Math.sin(dip) * fault.widthKm) / 2;
    for (const f of [0, 0.125, 0.3])
      for (const g of [-0.5, 0.2, 0.9, 0.999]) {
        const a = okada85(
          fault.lengthKm * f,
          w * g,
          bottom,
          fault.dipDeg,
          fault.lengthKm,
          fault.widthKm,
          0,
          fault.slipM,
        ).uz;
        const b = okada85(
          fault.lengthKm * (1 - f),
          w * g,
          bottom,
          fault.dipDeg,
          fault.lengthKm,
          fault.widthKm,
          0,
          fault.slipM,
        ).uz;
        expect(a).toBeCloseTo(b, 9);
      }
  });
});
