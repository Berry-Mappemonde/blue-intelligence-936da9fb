import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matlabFileIsSafe } from "./release-gate-audit";
import { scienceModuleById } from "@/bi/registry/scienceModules";
import { convertWaterValue } from "./usgs-water";
import {
  adcpSpeedMps,
  anchorSwingRadiusM,
  angleDeltaDeg,
  cercLongshoreM3PerS,
  currentSpeedMps,
  parseMeasuredNumber,
  placeSedimentCsv,
  relativeSupplyIndex,
  runSedimentBalance,
  sedimentFluxTonnesPerDay,
  sedimentWaveBalanceCsv,
  sedimentWaveBalanceMatlab,
  speedRatio,
  turbidityDischargeProxy,
  waveEnergyFluxKwPerM,
  waveEnergyFluxWPerM,
} from "./sediment-budget";
import {
  buildGauges,
  coastalFromSiteType,
  ndccCell,
  parseLocationNames,
  parseNdccLatest,
  parseOpenMeteoMarine,
  parseUsgsContinuous,
  readNdccFiles,
  selectSedimentStation,
  turbidityRegion,
} from "./sediment-sources";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const json = (name: string) => JSON.parse(read(name)) as unknown;

describe("sediment formulas", () => {
  it("computes the canonical deep-water flux near 4.9 kW/m", () => {
    const kilowatts = waveEnergyFluxKwPerM(1, 10);
    expect(kilowatts).toBeCloseTo(4.9, 1);
    expect(kilowatts?.toFixed(6)).toBe("4.906051");
    expect(waveEnergyFluxWPerM(1, 10)?.toFixed(6)).toBe("4906.050717");
  });

  it("keeps sentinels null and does not interpolate MM", () => {
    expect(parseMeasuredNumber("MM")).toEqual({ value: null, reason: "ndbc-missing", raw: "MM" });
    expect(parseMeasuredNumber("-999").value).toBeNull();
    expect(parseMeasuredNumber(-999).reason).toBe("sentinel");
    expect(parseMeasuredNumber("").reason).toBe("empty");
    expect(parseMeasuredNumber("NaN").reason).toBe("nan");
    expect(parseMeasuredNumber("VERY_STEEP").reason).toBe("non-numeric");
    const table = parseNdccLatest(read("ndbc-44065-realtime2.txt"));
    const height = ndccCell(table, "WVHT");
    expect(height).toEqual({ value: null, reason: "ndbc-missing", raw: "MM" });
    expect(table.time).toBe("2026-12-04T02:10:00.000Z");
    expect(read("ndbc-44065-realtime2.txt")).toContain("0.8");
  });

  it("does not convert turbidity into SSC", () => {
    expect(sedimentFluxTonnesPerDay(1, null)).toBeNull();
    expect(sedimentFluxTonnesPerDay(1, 1)).toBeCloseTo(0.0864, 10);
    expect(turbidityDischargeProxy(2, 3)).toBe(6);
    const source =
      readFileSync("src/lib/sediment-budget.ts", "utf8") +
      readFileSync("src/lib/sediment-sources.ts", "utf8");
    expect(source).not.toMatch(/turbidityToSsc|sscFromTurbidity/);
  });

  it("leaves a missing hour null instead of interpolating", () => {
    const canonical = waveEnergyFluxKwPerM(1, 10);
    const result = runSedimentBalance({
      hours: [
        { time: "a", hsM: 1, periodS: 10 },
        { time: "b", hsM: null, periodS: 10 },
        { time: "c", hsM: 1, periodS: 10 },
      ],
      ndbc: { hsM: null, periodS: 10 },
      marineCurrent: { hsM: 1, periodS: 10 },
      sites: [{ siteId: "probe", proxy: 2, fluxTPerDay: null }],
      cerc: null,
    });
    expect(result.hourlyPowerKwPerM).toEqual([canonical, null, canonical]);
    expect(result.ndbcPowerKwPerM).toBeNull();
    expect(result.marinePowerKwPerM).toBe(canonical);
    expect(result.sites[0]?.relativeIndexMarine).toBe(relativeSupplyIndex(2, canonical));
    expect(result.shorelineChangeM).toBeNull();
    expect(result.periodSlot).toBe("source-period-used-as-Te");
  });

  it("keeps CERC parametric and null until a breaker angle is supplied", () => {
    const power = waveEnergyFluxWPerM(1, 10);
    expect(cercLongshoreM3PerS({ powerWPerM: power, breakerAngleDeg: null, k: 0.39 }).reason).toBe(
      "breaker-angle-user-input-missing",
    );
    const zero = cercLongshoreM3PerS({ powerWPerM: power, breakerAngleDeg: 0, k: 0.39 });
    expect(zero.qvM3PerS).toBe(0);
    expect(zero.parametric).toBe(true);
    const at45 = cercLongshoreM3PerS({ powerWPerM: power, breakerAngleDeg: 45, k: 0.39 });
    const expected =
      (0.39 * (power ?? 0) * Math.sin(Math.PI / 4) * Math.cos(Math.PI / 4)) /
      ((2650 - 1025) * 9.81 * (1 - 0.4));
    expect(at45.qvM3PerS).toBeCloseTo(expected, 8);
  });

  it("converts current units only when the declared unit matches", () => {
    expect(currentSpeedMps(0.4, "km/h").value).toBeCloseTo(0.4 / 3.6, 8);
    expect(currentSpeedMps(0.4, "m/s").value).toBe(0.4);
    expect(currentSpeedMps(0.4, "kn").reason).toBe("current-unit-unsupported");
    expect(adcpSpeedMps(14, "cm/s").value).toBe(0.14);
    expect(angleDeltaDeg(350, 10)).toBe(20);
    expect(speedRatio(8, 0)).toBeNull();
    expect(anchorSwingRadiusM(null)).toBeNull();
    expect(anchorSwingRadiusM(30)).toBe(30);
  });
});

describe("recorded sediment fixtures", () => {
  it("reads the latest NDBC row only and keeps spec swell separate from WVHT", () => {
    const report = readNdccFiles({
      txt: read("ndbc-41053-realtime2.txt"),
      spec: read("ndbc-41053-spec.txt"),
      adcp: read("ndbc-41053-adcp.txt"),
      ocean: read("ndbc-41053-ocean.txt"),
    });
    expect(report.latest?.waveHeightM.raw).toBe("MM");
    expect(report.latest?.waveHeightM.value).toBeNull();
    expect(report.latest?.windSpeedMps.value).toBe(10);
    expect(report.swell?.heightM.value).toBeNull();
    expect(report.swell?.heightM.reason).toBe("ndbc-missing");
    expect(report.swell?.significantHeightM.value).toBe(1.3);
    expect(report.swell?.significantHeightM.reason).toBeNull();
    expect(report.swell?.steepness.reason).toBe("non-numeric");
    expect(report.swell?.steepness.raw).toBe("VERY_STEEP");
    const spec = parseNdccLatest(read("ndbc-41053-spec.txt"));
    expect(ndccCell(spec, "WVHT").value).toBe(1.3);
    expect(ndccCell(spec, "SwH").value).toBeNull();
    expect(report.adcp?.speedMps).toBe(0.14);
    expect(report.adcp?.speedRaw.value).toBe(14);
    expect(report.adcp?.directionDeg.value).toBe(310);
    expect(report.buoyTurbidity?.turbidity.value).toBeNull();
    expect(report.buoyTurbidity?.turbidity.raw).toBe("MM");
    expect(ndccCell(parseNdccLatest(read("ndbc-41053-ocean.txt")), "SAL").value).toBe(36.04);
  });

  it("parses Open-Meteo marine without filling hourly nulls or treating km/h as m/s", () => {
    const payload = json("open-meteo-marine-44065.json");
    const parsed = parseOpenMeteoMarine(payload);
    expect(parsed.sampled).toEqual({ lat: 40.375, lon: -73.70833 });
    expect(parsed.current?.time).toBe("2026-12-04T02:30:00Z");
    expect(parsed.current?.currentSpeedUnit).toBe("km/h");
    expect(parsed.current?.currentSpeedRaw.value).toBe(0.4);
    expect(parsed.current?.currentSpeedMps).toBeCloseTo(0.4 / 3.6, 8);
    expect(parsed.hourly.waveHeightM[0]).toBe(0.58);
    expect(parsed.hourly.wavePeriodS[0]).toBe(4.35);
    const withNull = parseOpenMeteoMarine({
      latitude: 1,
      longitude: 2,
      utc_offset_seconds: 0,
      current: null,
      hourly: {
        time: ["2026-12-04T00:00", "2026-12-04T01:00"],
        wave_height: [1, null],
        wave_period: [10, 10],
      },
    });
    expect(withNull.hourly.waveHeightM).toEqual([1, null]);
  });

  it("pairs only an unambiguous latest turbidity and discharge, and never invents SSC", () => {
    const parsed = parseUsgsContinuous(json("usgs-nyc-turbidity-latest.json"));
    const names = parseLocationNames(json("usgs-turbidity-location-names.json"));
    const gauges = buildGauges(parsed.observations, names, { lat: 40.544, lon: -74.133 });
    expect(parsed.partial).toBe(false);
    expect(parsed.observations.some((row) => row.parameter === "80154")).toBe(false);
    const bronx = gauges.find((gauge) => gauge.siteId === "USGS-01302020");
    const bronxName = names.find((site) => site.id === "USGS-01302020");
    expect(bronx?.name).toBe(bronxName?.name ?? null);
    expect(bronx?.coastal).toBe(false);
    expect(bronx?.siteType).toBe("ST");
    const turb = bronx?.turbidity.find((row) => row.value != null);
    const discharge = bronx?.discharge.find((row) => row.value != null);
    const converted = convertWaterValue("00060", discharge?.value, discharge?.rawUnit ?? "");
    expect(bronx?.proxy).toBeCloseTo((turb?.value ?? 0) * (converted.value ?? 0), 8);
    expect(bronx?.fluxTPerDay).toBeNull();
    expect(bronx?.fluxReason).toBe("ssc-not-in-realtime");
    expect(bronx?.sscMgPerL).toBeNull();
    expect(bronx?.turbidityReason).toBeNull();
    expect(bronx?.dischargeReason).toBeNull();
    const ambiguous = gauges.find((gauge) => gauge.siteId === "USGS-01389005");
    expect(ambiguous?.proxy).toBeNull();
    expect(ambiguous?.proxyReason).toBe("ambiguous-turbidity");
    expect(ambiguous?.turbidity.map((row) => row.value).sort()).toEqual([4.1, 6.8, 7.1]);
    const stopped = gauges.find((gauge) => gauge.siteId === "USGS-01311875");
    expect(stopped?.proxy).toBeNull();
    expect(stopped?.proxyReason).toBe("discontinued");
    expect(stopped?.turbidity.some((row) => row.value === 2.3)).toBe(true);
    expect(stopped?.discharge.some((row) => row.qualifiers.includes("DISCONTINUED"))).toBe(true);
    const channel = gauges.find((gauge) => gauge.siteId === "USGS-01310740");
    expect(channel?.turbidityValue).toBe(3.4);
    expect(channel?.turbidity.some((row) => row.value === 4)).toBe(true);
    expect(channel?.proxyReason).toBe("discharge-not-measured");
    expect(channel?.dischargeReason).toBe("discharge-not-measured");
    expect(channel?.turbidityReason).toBeNull();
    const catalog = json("usgs-ny-63680-sitefile.json") as {
      count: number;
      sites: { id: string }[];
    };
    expect(catalog.count).toBe(138);
    const catalogIds = new Set(catalog.sites.map((site) => site.id));
    const absent = gauges.filter((gauge) => !catalogIds.has(gauge.siteId));
    expect(absent.length).toBeGreaterThan(0);
    expect(gauges.some((gauge) => gauge.siteId === "USGS-01389005")).toBe(true);
    const csv = placeSedimentCsv({
      ndbcPowerKwPerM: null,
      marinePowerKwPerM: null,
      gauges: gauges.map((gauge) => ({
        siteId: gauge.siteId,
        turbidity: gauge.turbidityValue,
        turbidityReason: gauge.proxyReason,
        dischargeM3s: gauge.dischargeM3s,
        sscMgPerL: gauge.sscMgPerL,
        sscReason: gauge.fluxReason,
        proxy: gauge.proxy,
        proxyReason: gauge.proxyReason,
        fluxTPerDay: gauge.fluxTPerDay,
        fluxReason: gauge.fluxReason,
        relativeIndexMarine: null,
        relativeIndexNdnc: null,
      })),
    });
    const bronxRow = csv.split("\n").find((line) => line.startsWith("USGS-01302020"));
    const cells = bronxRow?.split(",") ?? [];
    expect(cells[4]).toBe("");
    expect(cells[1]).not.toBe("");
    expect(cells[4]).not.toBe(cells[1]);
  });

  it("uses a measured SSC only when the unit is mg/L", () => {
    const feature = (parameter: string, value: string, unit: string) => ({
      type: "Feature",
      properties: {
        monitoring_location_id: "USGS-00000001",
        parameter_code: parameter,
        time_series_id: parameter,
        time: "2026-12-04T00:00:00Z",
        value,
        unit_of_measure: unit,
        approval_status: "Approved",
        qualifier: null,
      },
      geometry: { type: "Point", coordinates: [0, 0] },
    });
    const parsed = parseUsgsContinuous({
      type: "FeatureCollection",
      features: [
        feature("63680", "2", "_FNU"),
        feature("00060", "10", "ft^3/s"),
        feature("80154", "5", "mg/L"),
      ],
      links: [],
      numberReturned: 3,
    });
    const [gauge] = buildGauges(parsed.observations, [], { lat: 0, lon: 0 });
    const discharge = convertWaterValue("00060", 10, "ft^3/s").value;
    expect(gauge?.name).toBeNull();
    expect(gauge?.fluxTPerDay).toBeCloseTo((discharge ?? 0) * 5 * 0.0864, 8);
    expect(gauge?.sscMgPerL).toBe(5);
    expect(gauge?.turbidityValue).not.toBe(gauge?.sscMgPerL);
    const wrongUnit = parseUsgsContinuous({
      type: "FeatureCollection",
      features: [
        feature("63680", "2", "_FNU"),
        feature("00060", "10", "ft^3/s"),
        feature("80154", "5", "FNU"),
      ],
      links: [],
    });
    expect(buildGauges(wrongUnit.observations, [], { lat: 0, lon: 0 })[0]?.fluxReason).toBe(
      "ssc-unit-unsupported",
    );
  });

  it("selects the nearest allowlisted buoy and the turbidity region from the point", () => {
    expect(selectSedimentStation(18.4655, -66.1057)?.id).toBe("41053");
    expect(selectSedimentStation(18.458, -66.095)?.id).toBe("41053");
    expect(selectSedimentStation(40.544, -74.133)?.id).toBe("44065");
    expect(selectSedimentStation(21.083, -64.853)?.id).toBe("41043");
    expect(selectSedimentStation(21.083, -64.853)?.distanceKm).toBe(0);
    expect(selectSedimentStation(48.856, 2.352)).toBeNull();
    expect(turbidityRegion(40.544, -74.133)).toBe("nyc-bbox");
    expect(turbidityRegion(18.4655, -66.1057)).toBe("pr-lake");
    expect(turbidityRegion(21.083, -64.853)).toBe("none");
    expect(coastalFromSiteType("ES")).toBe(true);
    expect(coastalFromSiteType("LK")).toBe(false);
    expect(coastalFromSiteType("ZZ")).toBeNull();
  });
});

describe("sediment export and registry", () => {
  it("matches the MATLAB script and CSV byte for byte and stays free of network calls", () => {
    const script = sedimentWaveBalanceMatlab();
    const csv = sedimentWaveBalanceCsv();
    expect(readFileSync("matlab/sediment_wave_balance.m", "utf8")).toBe(script);
    expect(readFileSync("matlab/sediment_wave_balance.csv", "utf8")).toBe(csv);
    expect(matlabFileIsSafe(script)).toBe(true);
    expect(script).not.toMatch(/https?:\/\//);
    expect(csv).toContain("4.906051");
    expect(
      csv
        .split("\n")[2]
        ?.split(",")
        .slice(1, 9)
        .every((cell) => cell === ""),
    ).toBe(true);
  });

  it("registers the sediment accordion without a captain view file", () => {
    expect(scienceModuleById("sediment")).toMatchObject({
      order: 47,
      defaultOpen: false,
      testId: "place-section-sediment",
    });
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain('lazy(() => import("./SedimentBudget"))');
    expect(shell).toContain('testId="place-section-sediment"');
    expect(shell).toContain("defaultOpen={false}");
    // main ships CaptainView v1 (de5faaa); the sediment panel must not be wired into it.
    expect(readFileSync("src/bi/components/ops/CaptainView.jsx", "utf8")).not.toContain(
      "SedimentBudget",
    );
    expect(readFileSync("src/bi/workers/sedimentBalance.worker.ts", "utf8")).toContain(
      "runSedimentBalance",
    );
  });
});
