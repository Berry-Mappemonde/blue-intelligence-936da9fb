import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AR6_BASELINE_CENTER_YEAR,
  MINOR_HTF_FORMULA,
  RSL_FORMULA,
  ar6Slice,
  buildCompoundFloodCsv,
  buildCompoundFloodMatlab,
  buildM1Facts,
  fitGevMle,
  gevLogLikelihood,
  gevReturnLevel,
  gumbelReturnLevel,
  m1FactToLedger,
  minorHighTideFloodAboveMhhwM,
  relativeSeaLevelM,
} from "./compound-flood";
import {
  parseCoopsNumber,
  parseDatums,
  parseTrendForStation,
  parseWaterLevelRows,
} from "./coops-relay.server";

const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function gumbelQuantile(mu: number, sigma: number, probability: number): number {
  return mu - sigma * Math.log(-Math.log(probability));
}

describe("GEV maximum likelihood", () => {
  it("matches the analytical Gumbel return level when xi is 0", () => {
    const mu = 1.2;
    const sigma = 0.35;
    for (const period of [2, 10, 50, 100, 500]) {
      expect(gevReturnLevel(mu, sigma, 0, period)).toBeCloseTo(
        gumbelReturnLevel(mu, sigma, period),
        10,
      );
      expect(gevReturnLevel(mu, sigma, 1e-10, period)).toBeCloseTo(
        gumbelReturnLevel(mu, sigma, period),
        6,
      );
    }
    const data = Array.from({ length: 60 }, (_, index) =>
      gumbelQuantile(mu, sigma, (index + 0.5) / 60),
    );
    const fit = fitGevMle(data, { shape: "gumbel", returnPeriods: [100] });
    expect(fit.ok).toBe(true);
    if (!fit.ok) return;
    expect(fit.xi).toBe(0);
    expect(fit.returnLevels[0]?.levelM).toBeCloseTo(gumbelReturnLevel(fit.mu, fit.sigma, 100), 8);
    expect(fit.returnLevels[0]?.levelM).toBeCloseTo(gumbelReturnLevel(mu, sigma, 100), 1);
    const score = (shift: number) => -gevLogLikelihood(data, fit.mu + shift, fit.sigma, 0);
    const gradient = (score(1e-5) - score(-1e-5)) / 2e-5;
    expect(Math.abs(gradient)).toBeLessThan(1e-2);
  });

  it("refuses a series shorter than 30 years and invents no return level", async () => {
    const fit = fitGevMle(Array.from({ length: 29 }, (_, index) => index / 10));
    expect(fit.ok).toBe(false);
    if (fit.ok) return;
    expect(fit.code).toBe("SERIES_TOO_SHORT");
    expect(fit.n).toBe(29);
    expect(fit.messageEn).toBe("series too short");
    expect(fit.messageFr).toBe("série trop courte");
    expect(fit.returnLevels).toBeNull();
    expect(fit.mu).toBeNull();
    expect(JSON.stringify(fit)).not.toContain("levelM");
    const { handleGevMessage } = await import("../bi/workers/gev.worker.ts");
    const reply = handleGevMessage({ annualMaxima: [1, 2, 3] });
    expect(reply?.ok).toBe(false);
    expect(reply?.result?.returnLevels).toBeNull();
    expect(reply?.result && "messageEn" in reply.result ? reply.result.messageEn : null).toBe(
      "series too short",
    );
    expect(handleGevMessage({ annualMaxima: "not-a-series" })).toBeNull();
    const facts = buildM1Facts({ coops: null, gnss: null, usgs: null, floodnet: null, gev: fit });
    const gev = facts.find((entry) => entry.factId === "m1:gev");
    expect(gev?.tag).toBe("absent");
    expect(gev?.value).toBeNull();
    expect(gev?.provenanceEn).toBe("series too short");
    expect(gev?.provenanceFr).toBe("série trop courte");
  });
});

describe("compound coastal flooding facts", () => {
  const coops = {
    station: { id: "9755371", name: "San Juan", lat: 18.458944, lon: -66.11642, distanceKm: 4.2 },
    stationReason: null,
    waterLevelM: null,
    waterLevelReason: "sentinel",
    mhhwM: 1.512,
    mllwM: 1.032,
    gtM: 0.481,
    datumReason: null,
    trendMmPerYr: 0.85 * 2.54,
    trendUncertaintyMmPerYr: 0.06 * 2.54,
    trendReason: "converted_inches_per_decade",
  };

  it("recomputes the Sweet minor threshold and the RSL formula", () => {
    expect(MINOR_HTF_FORMULA).toContain("0.04 * GT + 0.50");
    expect(minorHighTideFloodAboveMhhwM(0.481)).toBeCloseTo(0.04 * 0.481 + 0.5, 12);
    const slice = ar6Slice("9755371", "SSP2-4.5", 2050);
    expect(slice).not.toBeNull();
    if (!slice) return;
    const dt = 2050 - AR6_BASELINE_CENTER_YEAR;
    expect(RSL_FORMULA).toContain("2005");
    expect(relativeSeaLevelM(slice.medianM, 1.25, 2050)).toBeCloseTo(
      slice.medianM - (1.25 / 1000) * dt,
      12,
    );
    const facts = buildM1Facts({
      coops,
      gnss: { vUpMmPerYr: 1.25, sigmaMmPerYr: 0.2 },
      usgs: { available: true, parameter: "00060", valueM: 12, unit: "m³/s" },
      floodnet: { covered: false, depthM: 1, unit: "m" },
      gev: null,
    });
    expect(facts.find((entry) => entry.factId === "m1:minor-htf-above-mhhw")).toMatchObject({
      tag: "derived",
      value: expect.closeTo(0.04 * 0.481 + 0.5, 10),
      unit: "m",
    });
    const rsl = facts.find((entry) => entry.factId === "m1:rsl:SSP2-4.5:2050");
    expect(rsl?.tag).toBe("derived");
    expect(rsl?.value).toBeCloseTo(slice.medianM - (1.25 / 1000) * dt, 10);
    expect(facts.find((entry) => entry.factId === "m1:water-level")).toMatchObject({
      tag: "absent",
      value: null,
    });
    expect(facts.find((entry) => entry.factId === "m1:usgs-water")?.tag).toBe("absent");
    expect(facts.find((entry) => entry.factId === "m1:floodnet-depth")).toMatchObject({
      tag: "absent",
      value: null,
    });
    expect(facts.find((entry) => entry.factId === "m1:floodnet-depth")?.provenanceEn).toMatch(
      /Outside FloodNet/,
    );
    const ledger = m1FactToLedger(
      facts.find((entry) => entry.factId === "m1:minor-htf-above-mhhw")!,
    );
    expect(ledger.kind).toBe("computed");
    expect(m1FactToLedger(facts.find((entry) => entry.factId === "m1:water-level")!).kind).toBe(
      "unavailable",
    );
    expect(facts.some((entry) => entry.tag === "absent" && entry.value !== null)).toBe(false);
  });

  it("keeps AR6 and withholds RSL when GNSS v_up is absent", () => {
    const facts = buildM1Facts({
      coops,
      gnss: null,
      usgs: null,
      floodnet: { covered: true, depthM: 0.4, unit: "" },
      gev: null,
    });
    expect(facts.find((entry) => entry.factId === "m1:ar6:SSP5-8.5:2100:median")?.tag).toBe(
      "derived",
    );
    expect(facts.find((entry) => entry.factId === "m1:rsl:SSP5-8.5:2100")).toMatchObject({
      tag: "absent",
      value: null,
    });
    expect(facts.find((entry) => entry.factId === "m1:floodnet-depth")?.value).toBeNull();
    expect(facts.find((entry) => entry.factId === "m1:gnss-v-up")?.tag).toBe("absent");
  });

  it("exports a toolbox-free MATLAB script and a CSV without invented return levels", () => {
    const script = buildCompoundFloodMatlab({
      placeName: "San Juan",
      generatedAt: "2026-12-04T00:00:00.000Z",
      annualMaximaM: [1, 2, 3],
      gtM: 0.481,
      vUpMmPerYr: null,
      projections: [],
    });
    expect(script).toContain("series too short");
    expect(script).toContain("série trop courte");
    expect(script).toContain("fminsearch");
    expect(script).toContain("0.04 * gtM + 0.50");
    expect(script).toContain("Not for navigation.");
    expect(script).toContain("ETOPO is not used.");
    expect(script.indexOf("fprintf('series too short")).toBeLessThan(
      script.indexOf("theta = fminsearch"),
    );
    expect(script).not.toMatch(/gevfit|webread|etopo2022/);
    const csv = buildCompoundFloodCsv(
      buildM1Facts({
        coops: null,
        gnss: null,
        usgs: null,
        floodnet: null,
        gev: fitGevMle([1, 2]),
      }),
    );
    expect(csv.split("\n")[0]).toBe(
      "fact_id,tag,value,unit,uncertainty,provenance_en,provenance_fr",
    );
    expect(csv).toContain("m1:gev,absent,");
    expect(csv).toContain("série trop courte");
  });
});

describe("CO-OPS sentinel parsing", () => {
  it("turns -999, MM, NaN and blank into null with a reason", () => {
    expect(parseCoopsNumber(-999)).toEqual({ value: null, reason: "sentinel" });
    expect(parseCoopsNumber("-999")).toEqual({ value: null, reason: "sentinel" });
    expect(parseCoopsNumber("-999.0")).toEqual({ value: null, reason: "sentinel" });
    expect(parseCoopsNumber("MM")).toEqual({ value: null, reason: "missing" });
    expect(parseCoopsNumber("NaN")).toEqual({ value: null, reason: "not_a_number" });
    expect(parseCoopsNumber(Number.NaN)).toEqual({ value: null, reason: "not_a_number" });
    expect(parseCoopsNumber("")).toEqual({ value: null, reason: "empty" });
    expect(parseCoopsNumber("  ")).toEqual({ value: null, reason: "empty" });
    expect(parseCoopsNumber("0.201")).toEqual({ value: 0.201, reason: null });
    const rows = parseWaterLevelRows(
      JSON.parse(read("coops-water-level-sentinels.json")) as unknown,
    );
    expect(rows.map((row) => row.valueReason)).toEqual([
      "empty",
      "missing",
      "not_a_number",
      "sentinel",
      null,
      "sentinel",
    ]);
    expect(rows[4]?.valueM).toBeCloseTo(0.201);
    expect(rows.at(-1)?.valueM).toBeNull();
    const live = parseWaterLevelRows(JSON.parse(read("coops-water-level-9755371.json")) as unknown);
    expect(live[0]?.valueM).toBeCloseTo(0.201);
    const datums = parseDatums(JSON.parse(read("coops-datums-9755371.json")) as unknown);
    expect(datums.gtM).toBeCloseTo(0.481);
    expect(datums.mhhwM).toBeCloseTo(1.512);
    const trend = parseTrendForStation(
      JSON.parse(read("coops-sealvltrends-9755371.json")) as unknown,
      "9755371",
    );
    expect(trend.mmPerYr).toBeCloseTo(0.85 * 2.54);
    expect(trend.reason).toBe("converted_inches_per_decade");
    expect(trend.uncertaintyMmPerYr).toBeCloseTo(0.06 * 2.54);
  });
});
