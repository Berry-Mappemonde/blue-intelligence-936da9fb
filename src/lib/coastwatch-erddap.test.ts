import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RelayError, assertCoastWatchErddapUrl } from "./bi-relay-policy";
import { KD490_SECTOR_RECORDS, selectKd490Sector } from "./coastwatch-sectors";
import { coastWatchPointUrl, parseCoastWatchCsv } from "./coastwatch-erddap";

const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

describe("recorded CoastWatch chlorophyll", () => {
  it("keeps the harbor nearest-cell value and pass date", () => {
    const grid = parseCoastWatchCsv(read("coastwatch-chl-sanjuan-harbor.csv"), "chlor_a");
    const last = grid.samples[grid.samples.length - 1];
    expect(last?.time).toBe("2026-11-18T12:00:00Z");
    expect(last?.text).toBe("0.6205483");
    expect(last?.value).toBeCloseTo(0.6205483, 7);
    expect(grid.units).toBe("mg m^-3");
    expect(grid.sampled.latitude).toBe("18.468749999999996");
    const gaps = grid.samples.filter((sample) => sample.reason === "sentinel_nan");
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.every((sample) => sample.value === null)).toBe(true);
    expect(grid.samples).toHaveLength(
      read("coastwatch-chl-sanjuan-harbor.csv").trim().split(/\r?\n/).length - 2,
    );
  });

  it("records the offshore cell that rounds to 0.218 mg m^-3", () => {
    const grid = parseCoastWatchCsv(
      read("coastwatch-chl-sanjuan-offshore-2026-11-18.csv"),
      "chlor_a",
    );
    expect(grid.samples).toHaveLength(1);
    expect(grid.samples[0]?.time).toBe("2026-11-18T12:00:00Z");
    expect(grid.samples[0]?.text).toBe("0.21836194");
    expect(Number(grid.samples[0]?.text).toFixed(3)).toBe("0.218");
    expect(grid.sampled.latitude).toBe("18.506249999999998");
  });
});

describe("recorded CoastWatch Kd490", () => {
  it("keeps pass times and does not replace NaN", () => {
    const grid = parseCoastWatchCsv(read("coastwatch-kd490-sanjuan-harbor.csv"), "kd_490");
    const numeric = grid.samples.filter((sample) => sample.value != null);
    expect(numeric).toEqual([
      expect.objectContaining({
        time: "2026-11-12T19:44:34Z",
        text: "0.1480000070296228",
      }),
    ]);
    expect(
      grid.samples.some(
        (sample) =>
          sample.time === "2026-11-19T19:14:31Z" &&
          sample.value === null &&
          sample.reason === "sentinel_nan",
      ),
    ).toBe(true);
    expect(grid.units).toBe("m^-1");
  });

  it("treats the dataset fill as a sentinel", () => {
    const csv = [
      "time,altitude,latitude,longitude,kd_490",
      "UTC,m,degrees_north,degrees_east,m^-1",
      "2026-11-12T19:44:34Z,0.0,18.46875,-66.10875,-32.768001556396484",
    ].join("\n");
    expect(parseCoastWatchCsv(csv, "kd_490").samples[0]).toMatchObject({
      value: null,
      reason: "sentinel_fill",
    });
  });
});

describe("Kd490 sector selection", () => {
  it("matches the recorded bounds and chooses San Juan and New York sector VY", () => {
    const recorded = JSON.parse(read("coastwatch-kd490-sectors.json")) as {
      sectors: typeof KD490_SECTOR_RECORDS;
    };
    expect(recorded.sectors).toEqual(KD490_SECTOR_RECORDS);
    expect(selectKd490Sector(18.4655, -66.1057)?.dataset).toBe("noaacwNPPVIIRSkd490SectorVYDaily");
    expect(selectKd490Sector(40.7128, -74.006)?.dataset).toBe("noaacwNPPVIIRSkd490SectorVYDaily");
    expect(selectKd490Sector(90, 0)).toBeNull();
  });
});

describe("CoastWatch URL allowlist", () => {
  it("builds a point URL and rejects other hosts", () => {
    const url = coastWatchPointUrl("noaacwN20VIIRSchlaDaily", "chlor_a", 18.4655, -66.1057, {
      kind: "last",
    });
    expect(
      url.startsWith("https://coastwatch.noaa.gov/erddap/griddap/noaacwN20VIIRSchlaDaily.csv?"),
    ).toBe(true);
    expect(url).toContain("chlor_a[(last)][(0.0)][(18.4655)][(-66.1057)]");
    expect(() =>
      coastWatchPointUrl("noaacwN20VIIRSchlaDaily", "chlor_a", 18.4655, -66.1057, {
        kind: "range",
        start: "2026-10-05T12:00:00Z",
        end: "2026-11-18T12:00:00Z",
      }),
    ).not.toThrow();
    expect(() =>
      coastWatchPointUrl("not-a-dataset", "chlor_a", 18.4655, -66.1057, { kind: "last" }),
    ).toThrow(/not allowlisted/);
    expect(selectKd490Sector(0, 0)?.dataset).toBe("noaacwNPPVIIRSkd490SectorWXDaily");
    for (const blocked of [
      "https://coastwatch.pfeg.noaa.gov/erddap/griddap/noaacwN20VIIRSchlaDaily.csv?chlor_a[(last)][(0.0)][(18.4655)][(-66.1057)]",
      "https://pacioos.org/erddap/griddap/noaacwN20VIIRSchlaDaily.csv?chlor_a[(last)][(0.0)][(18.4655)][(-66.1057)]",
      "https://coastwatch.noaa.gov/erddap/griddap/noaacwN20VIIRSchlaDaily.json?chlor_a[(last)][(0.0)][(18.4655)][(-66.1057)]",
      "https://coastwatch.noaa.gov/erddap/griddap/noaacwN20VIIRSchlaDaily.csv?chlor_a[(last)][(0.0)][(18.4655)][(-66.1057)]&url=https://evil.test",
      "https://coastwatch.noaa.gov/erddap/griddap/noaacwN20VIIRSchlaDaily.csv?chlor_a[(2020-01-01T00:00:00Z):1:(2026-11-18T12:00:00Z)][(0.0)][(18.4655)][(-66.1057)]",
    ]) {
      expect(() => assertCoastWatchErddapUrl(blocked)).toThrow(RelayError);
    }
  });
});
