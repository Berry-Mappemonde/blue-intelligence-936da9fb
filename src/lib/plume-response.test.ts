import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analysePlume,
  anomalyWindow,
  detectFloodEvents,
  laggedCorrelation,
  laggedCorrelations,
  median,
  parseSentinel,
  percentile90,
  plumeWaterSeries,
  type PlumeSample,
} from "./plume-response";
import type { UsFeature } from "./usgs-water";

const formula = JSON.parse(readFileSync("src/lib/fixtures/plume-formula-series.json", "utf8")) as {
  discharge: { time: string; value: number }[];
  chlorophyll: { time: string; value: number | null; reason: string | null }[];
  kd490: { time: string; value: number | null; reason: string | null }[];
  correlation: {
    discharge: { time: string; value: number }[];
    response: { time: string; value: number }[];
    tooSmall: { time: string; value: number }[];
  };
};

function samples(
  rows: { time: string; value: number | null; reason?: string | null }[],
  unit: string | null = null,
): PlumeSample[] {
  return rows.map((row) => ({
    time: row.time,
    value: row.value,
    text: row.value == null ? null : String(row.value),
    unit,
    rawText: row.value == null ? null : String(row.value),
    rawUnit: unit,
    reason: row.value == null ? (row.reason ?? "empty") : null,
  }));
}

describe("plume sentinels", () => {
  it("turns empty, MM, NaN and -999 into null reasons and does not invent a number", () => {
    expect(parseSentinel("")).toEqual({ value: null, reason: "empty" });
    expect(parseSentinel("  ")).toEqual({ value: null, reason: "empty" });
    expect(parseSentinel(null)).toEqual({ value: null, reason: "empty" });
    expect(parseSentinel("MM")).toEqual({ value: null, reason: "sentinel_mm" });
    expect(parseSentinel("mm")).toEqual({ value: null, reason: "sentinel_mm" });
    expect(parseSentinel("NaN")).toEqual({ value: null, reason: "sentinel_nan" });
    expect(parseSentinel(Number.NaN)).toEqual({ value: null, reason: "sentinel_nan" });
    expect(parseSentinel(-999)).toEqual({ value: null, reason: "sentinel_fill" });
    expect(parseSentinel("-999999")).toEqual({ value: null, reason: "sentinel_fill" });
    expect(parseSentinel("Ice")).toEqual({ value: null, reason: "non_numeric" });
    expect(parseSentinel(-32.768001556396484, [-32.768001556396484])).toEqual({
      value: null,
      reason: "sentinel_fill",
    });
    expect(parseSentinel(0.21836194)).toEqual({ value: 0.21836194, reason: null });
  });
});

describe("flood events on the formula fixture", () => {
  const discharge = samples(formula.discharge);

  it("computes type-7 P90 and flags only Q strictly above it", () => {
    const threshold = percentile90(
      discharge.flatMap((sample) => (sample.value == null ? [] : [sample.value])),
    );
    expect(threshold.n).toBe(10);
    expect(threshold.reason).toBeNull();
    expect(threshold.p90).toBeCloseTo(17.5, 9);
    const events = detectFloodEvents(discharge, threshold.p90 ?? Number.NaN);
    expect(events).toEqual([
      {
        start: "2024-01-10T12:00:00Z",
        end: "2024-01-10T12:00:00Z",
        peakTime: "2024-01-10T12:00:00Z",
        peakValue: 40,
        n: 1,
      },
    ]);
  });

  it("refuses P90 when the series has fewer than 10 finite values", () => {
    expect(percentile90([1, 2, 3])).toEqual({ n: 3, p90: null, reason: "series_too_short" });
    expect(detectFloodEvents(discharge, Number.NaN)).toEqual([]);
  });

  it("splits exceedances when a sentinel sits between them", () => {
    const lows = Array.from({ length: 18 }, (_, index) => ({
      time: `2024-03-${String(index + 1).padStart(2, "0")}T00:00:00Z`,
      value: 1,
    }));
    const rows = samples([
      ...lows,
      { time: "2024-03-19T00:00:00Z", value: 10 },
      { time: "2024-03-20T00:00:00Z", value: null, reason: "sentinel_nan" },
      { time: "2024-03-21T00:00:00Z", value: 12 },
    ]);
    const threshold = percentile90(
      rows.flatMap((sample) => (sample.value == null ? [] : [sample.value])),
    );
    expect(threshold.p90).toBeCloseTo(1.9, 9);
    const events = detectFloodEvents(rows, threshold.p90 ?? Number.NaN);
    expect(events.map((event) => event.peakValue)).toEqual([10, 12]);
    expect(events).toHaveLength(2);
  });
});

describe("chlorophyll and Kd490 anomaly window", () => {
  const discharge = samples(formula.discharge);
  const chlorophyll = samples(formula.chlorophyll, "mg m^-3");
  const kd490 = samples(formula.kd490, "m^-1");
  const analysis = analysePlume({ discharge, chlorophyll, kd490 });

  it("keeps the closed 0–10 day window and leaves the gap null", () => {
    expect(analysis.peak).toEqual({ time: "2024-01-10T12:00:00Z", value: 40 });
    expect(analysis.chlorophyll.baselineN).toBe(3);
    expect(analysis.chlorophyll.baselineMean).toBeCloseTo(0.3, 12);
    expect(
      analysis.chlorophyll.rows.map((row) => [row.time, row.value, row.anomaly, row.reason]),
    ).toEqual([
      ["2024-01-10T12:00:00Z", 0.5, expect.closeTo(0.2, 12), null],
      ["2024-01-12T12:00:00Z", null, null, "sentinel_nan"],
      ["2024-01-13T12:00:00Z", 0.6, expect.closeTo(0.3, 12), null],
      ["2024-01-20T12:00:00Z", 0.4, expect.closeTo(0.1, 12), null],
    ]);
    expect(analysis.chlorophyll.rows.some((row) => row.time === "2024-01-21T12:00:00Z")).toBe(
      false,
    );
    expect(analysis.kd490.baselineMean).toBeCloseTo(0.2, 12);
    expect(analysis.kd490.rows.map((row) => row.anomaly)).toEqual([
      expect.closeTo(0.2, 12),
      expect.closeTo(0.3, 12),
      expect.closeTo(0.4, 12),
    ]);
    expect(analysis.chlorophyll.medianAnomaly).toBeCloseTo(0.2, 12);
    expect(median([0.2, 0.3, 0.1])).toBeCloseTo(0.2, 12);
    expect(analysis.hab).toEqual({ state: "favourable", reason: null });
  });

  it("does not invent an anomaly without a peak or a baseline", () => {
    expect(anomalyWindow(chlorophyll, null).reason).toBe("no_flood_peak");
    expect(
      anomalyWindow(samples(formula.chlorophyll.slice(0, 1)), "2024-01-10T12:00:00Z").reason,
    ).toBe("baseline_too_short");
  });
});

describe("lagged correlation", () => {
  const discharge = samples(formula.correlation.discharge);
  const response = samples(formula.correlation.response);

  it("reports n and a Fisher 95% interval", () => {
    const row = laggedCorrelation(discharge, response, 0);
    expect(row.status).toBe("ok");
    expect(row.n).toBe(4);
    expect(row.r).toBeCloseTo(0.9827076298239908, 12);
    expect(row.ci?.[0]).toBeCloseTo(0.3893321871705172, 12);
    expect(row.ci?.[1]).toBeCloseTo(0.9996539430279581, 12);
    expect(laggedCorrelations(discharge, response)).toHaveLength(11);
  });

  it("refuses when n is too small and does not return an interval", () => {
    const small = samples(formula.correlation.tooSmall);
    const row = laggedCorrelation(small, small, 0);
    expect(row).toEqual({
      lagDays: 0,
      n: 3,
      status: "refused",
      reason: "n_too_small",
      r: null,
      ci: null,
    });
  });

  it("uses the lag that lines the days up and skips a day with two values", () => {
    const shifted = samples([
      { time: "2024-06-03T00:00:00Z", value: 1 },
      { time: "2024-06-04T00:00:00Z", value: 2 },
      { time: "2024-06-05T00:00:00Z", value: 3 },
      { time: "2024-06-06T00:00:00Z", value: 5 },
    ]);
    const aligned = laggedCorrelation(discharge, shifted, 2);
    expect(aligned.n).toBe(4);
    expect(aligned.r).toBeCloseTo(0.9827076298239908, 12);
    expect(laggedCorrelation(discharge, shifted, 0).reason).toBe("n_too_small");
    const doubled = samples([
      ...formula.correlation.discharge,
      { time: "2024-06-01T06:00:00Z", value: 9 },
    ]);
    expect(laggedCorrelation(doubled, response, 0).n).toBe(3);
  });
});

describe("USGS series for the plume model", () => {
  it("does not convert a -999 sentinel and does not pool a second site", () => {
    const features: UsFeature[] = [
      feature("USGS-50049100", "00060", "2024-01-01T00:00:00Z", "-999", "ft^3/s", [-66.1, 18.46]),
      feature("USGS-50049100", "00060", "2024-01-02T00:00:00Z", "10", "ft^3/s", [-66.1, 18.46]),
      feature("USGS-50049310", "00060", "2024-01-02T00:00:00Z", "80", "ft^3/s", [-65.5, 18.1]),
    ];
    const series = plumeWaterSeries(features, "00060", "2026-12-04T00:00:00.000Z", {
      lat: 18.4655,
      lon: -66.1057,
    });
    expect(series.siteId).toBe("USGS-50049100");
    expect(series.samples.map((sample) => sample.value)).toEqual([null, 10 * 0.0283168]);
    expect(series.samples[0]?.reason).toBe("sentinel_fill");
    expect(
      series.samples.some((sample) => sample.value === 80 || sample.value === 80 * 0.0283168),
    ).toBe(false);
  });
});

function feature(
  site: string,
  parameter: string,
  time: string,
  value: string,
  unit: string,
  coordinates: number[],
): UsFeature {
  return {
    properties: {
      monitoring_location_id: site,
      parameter_code: parameter,
      time,
      value,
      unit_of_measure: unit,
      approval_status: "Approved",
      time_series_id: `${site}-${time}`,
    },
    geometry: { coordinates },
  };
}
