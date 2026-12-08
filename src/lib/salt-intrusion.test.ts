import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EARTH_RADIUS_KM } from "./tsunami-physics";
import { FT3S_TO_M3S, FT_TO_M } from "./matlab-export";
import { SALT_INTRUSION_MATLAB } from "./salt-intrusion-matlab";
import {
  CUBIC_FOOT_TO_M3,
  GHYBEN_HERZBERG_ASSUMPTION,
  INTERNATIONAL_FOOT_M,
  PSS78_A,
  PSS78_B,
  SALT_EARTH_RADIUS_KM,
  assessSaltFront,
  conductanceCsv,
  dischargeCsv,
  emptySaltErrors,
  freshwaterHeadAboveMarineDatum,
  ghybenHerzbergInterfaceDepthM,
  hansenRattrayFramework,
  headCsv,
  logLogConductanceDischargeFit,
  parseObservedNumber,
  practicalSalinityPss78,
  projectSaltReport,
  runSaltIntrusionCompute,
  salinityFromSpecificConductance,
} from "./salt-intrusion";

const read = (name: string) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const text = (name: string) => readFileSync(name, "utf8");
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const SAN_JUAN = { requestedLat: 18.4655, requestedLon: -66.1057, lat: 18.4655, lon: -66.1057 };

describe("PSS-78 practical salinity", () => {
  it("matches the UNESCO 1983 reference conductivity at 15 C and 0 dbar", () => {
    const salinity = practicalSalinityPss78(42.914, 15, 0);
    expect(salinity.practicalSalinity).toBeCloseTo(35, 5);
    expect(salinity.practicalSalinity?.toFixed(3)).toBe("35.000");
    expect(salinity.kind).toBe("derived");
    expect(sum(PSS78_A)).toBeCloseTo(35, 10);
    expect(sum(PSS78_B)).toBeCloseTo(0, 10);
  });

  it("evaluates USGS 00095 at 25 C and 0 dbar, including the recorded 416 uS/cm sample", () => {
    const doc = read("salt-ogc-sanjuan-continuous.json");
    const feature = doc.features.find(
      (row: { properties: { monitoring_location_id: string; parameter_code: string } }) =>
        row.properties.monitoring_location_id === "USGS-50048565" &&
        row.properties.parameter_code === "00095",
    );
    const microsiemens = Number(feature.properties.value);
    expect(microsiemens).toBe(416);
    const derived = salinityFromSpecificConductance(microsiemens);
    expect(derived.practicalSalinity).toBe(
      practicalSalinityPss78(microsiemens / 1000, 25, 0).practicalSalinity,
    );
    expect(derived.temperatureC).toBe(25);
    expect(derived.pressureDbar).toBe(0);
    expect(derived.withinPss78Range).toBe(false);
    expect(derived.practicalSalinity?.toFixed(3)).toBe("0.201");
  });

  it("turns sentinels into null with a reason", () => {
    const fixture = read("salt-sentinel-tokens.json");
    expect(parseObservedNumber(fixture.tokens[0])).toMatchObject({
      value: null,
      reason: "sentinel",
    });
    expect(parseObservedNumber(fixture.tokens[1])).toMatchObject({
      value: null,
      reason: "missing_code",
    });
    expect(parseObservedNumber(fixture.tokens[2])).toMatchObject({ value: null, reason: "nan" });
    expect(parseObservedNumber(fixture.tokens[3])).toMatchObject({ value: null, reason: "empty" });
    expect(
      parseObservedNumber(fixture.usgsDeclaredNoDataValue, fixture.usgsDeclaredNoDataValue),
    ).toMatchObject({ value: null, reason: "sentinel" });
    expect(parseObservedNumber("2.40", fixture.usgsDeclaredNoDataValue).value).toBe(2.4);
  });
});

describe("Ghyben-Herzberg and freshwater head", () => {
  it("gives an interface depth of 40 m for a 1 m head", () => {
    const face = ghybenHerzbergInterfaceDepthM(1);
    expect(face.depthM).toBe(40);
    expect(face.ratio).toBe(
      GHYBEN_HERZBERG_ASSUMPTION.freshDensityKgM3 /
        (GHYBEN_HERZBERG_ASSUMPTION.saltDensityKgM3 - GHYBEN_HERZBERG_ASSUMPTION.freshDensityKgM3),
    );
    expect(ghybenHerzbergInterfaceDepthM(0)).toMatchObject({
      depthM: null,
      reason: "head_not_above_datum",
    });
    expect(ghybenHerzbergInterfaceDepthM(-0.2).depthM).toBeNull();
  });

  it("refers a depth to the marine datum only when the altitude unit is explicit", () => {
    const monitoring = read("salt-monitoring-jbnerr-east1.json");
    const wells = read("salt-iv-72019-jbnerr.json");
    const datums = read("salt-coops-datums-9755371.json");
    const altitude = monitoring.features[0].properties.altitude;
    const depthFt = Number(wells.value.timeSeries[0].values[0].value[0].value);
    const sheet = datums.datums
      .filter((row: { name: string }) => row.name === "MSL" || row.name === "PRVD02")
      .map((row: { name: string; value: number }) => ({ name: row.name, valueM: row.value }));
    expect(altitude).toBe(5.42);
    expect(depthFt).toBe(2.4);
    expect(
      monitoring.features[0].properties.altitude_units ??
        monitoring.features[0].properties.altitude_unit ??
        null,
    ).toBeNull();
    const formula = freshwaterHeadAboveMarineDatum(
      {
        levelKind: "depth_below_land_surface",
        value: depthFt,
        unit: "ft",
        altitude,
        altitudeUnit: "m",
        altitudeDatum: "PRVD02",
      },
      sheet,
    );
    expect(formula.headM).toBeCloseTo(altitude - depthFt * INTERNATIONAL_FOOT_M, 10);
    expect(ghybenHerzbergInterfaceDepthM(formula.headM ?? Number.NaN).depthM).toBeCloseTo(
      40 * (formula.headM ?? Number.NaN),
      8,
    );
    const recorded = freshwaterHeadAboveMarineDatum(
      {
        levelKind: "depth_below_land_surface",
        value: depthFt,
        unit: "ft",
        altitude,
        altitudeUnit: null,
        altitudeDatum: "PRVD02",
      },
      sheet,
    );
    expect(recorded).toMatchObject({ headM: null, reason: "altitude_unit_not_provided" });
  });
});

describe("log-log fit, salt front and Hansen & Rattray", () => {
  const formula = read("salt-formula-checks.json");

  it("fits the algebraic conductance-discharge pairs", () => {
    const fit = logLogConductanceDischargeFit(formula.logLogPairs);
    expect(fit).toMatchObject({ slope: 1, intercept: 1, r2: 1, n: 3, kind: "derived" });
    expect(logLogConductanceDischargeFit(formula.logLogPairs.slice(0, 2)).reason).toBe(
      "insufficient_pairs",
    );
    expect(
      logLogConductanceDischargeFit([
        { conductanceMicroSiemens: 100, dischargeM3s: 10 },
        { conductanceMicroSiemens: 200, dischargeM3s: 10 },
        { conductanceMicroSiemens: 300, dischargeM3s: 10 },
      ]).reason,
    ).toBe("degenerate_discharge");
  });

  it("interpolates a salt front only with an estuary, river kilometres and a threshold", () => {
    const front = assessSaltFront(formula.saltFrontGauges, formula.saltFrontThresholdPsu);
    expect(front.distanceKm).toBe(formula.expectedFrontRiverKm);
    expect(front.kind).toBe("derived");
    expect(assessSaltFront(formula.saltFrontGauges, null)).toMatchObject({
      distanceKm: null,
      reason: "threshold_not_set",
    });
    expect(assessSaltFront(formula.saltFrontGauges.slice(0, 1), 15).reason).toBe(
      "fewer_than_two_estuary_gauges",
    );
    expect(
      assessSaltFront(
        formula.saltFrontGauges.map((gauge: { estuaryId: string; salinity: number }) => ({
          ...gauge,
          riverKm: null,
        })),
        15,
      ).reason,
    ).toBe("no_estuary_channel_geometry");
    expect(hansenRattrayFramework()).toMatchObject({
      calibrated: false,
      value: null,
      reason: "no_estuary_geometry",
    });
  });
});

describe("recorded San Juan and JBNERR projection", () => {
  const report = projectSaltReport(
    {
      latestContinuous: read("salt-ogc-sanjuan-continuous.json"),
      fieldMeasurements: read("salt-field-measurement-72019.json"),
      ivWells: read("salt-iv-72019-jbnerr.json"),
      ivSeries: null,
      monitoringLocations: read("salt-monitoring-jbnerr-east1.json"),
      coopsStations: read("salt-coops-stations-excerpt.json"),
      coopsDatums: read("salt-coops-datums-9755371.json"),
      coopsWaterLevel: read("salt-coops-water-level-9755371.json"),
    },
    SAN_JUAN,
    "2026-12-04T02:34:00.000Z",
    emptySaltErrors(),
  );

  it("keeps the conductance, the frozen well and the San Juan datum sheet", () => {
    const conductance = report.readings.find(
      (reading) => reading.siteId === "USGS-50048565" && reading.parameter === "00095",
    );
    const well = report.readings.find(
      (reading) => reading.siteId === "USGS-175711066143600" && reading.parameter === "72019",
    );
    expect(conductance).toMatchObject({ value: 416, unit: "uS/cm" });
    expect(well).toMatchObject({
      value: 2.4,
      unit: "ft",
      altitude: 5.42,
      altitudeUnit: null,
      altitudeDatum: "PRVD02",
      levelKind: "depth_below_land_surface",
    });
    expect(report.coops.station?.id).toBe("9755371");
    expect(report.coops.used).toBe(true);
    expect(report.coops.datums.find((row) => row.name === "MSL")?.valueM).toBe(1.266);
    expect(report.coops.orthometricDatum).toBe("PRVD02");
    expect(report.coops.waterLevelM).toBe(-0.044);
    expect(report.coops.waterLevelObservedAt).toBe("2026-12-04T02:30:00.000Z");
    expect(report.pairs).toEqual([]);
    const derived = runSaltIntrusionCompute(report, null);
    const salinity = derived.salinities.find((row) => row.siteId === "USGS-50048565");
    const derivedWell = derived.wells.find((row) => row.siteId === "USGS-175711066143600");
    expect(salinity?.practicalSalinity?.toFixed(3)).toBe("0.201");
    expect(salinity?.withinPss78Range).toBe(false);
    expect(derivedWell).toMatchObject({
      headM: null,
      headReason: "altitude_unit_not_provided",
      interfaceDepthM: null,
    });
    expect(derived.fit.reason).toBe("insufficient_pairs");
    expect(derived.saltFront.reason).toBe("threshold_not_set");
    expect(derived.hansenRattray.calibrated).toBe(false);
    expect(report.excludedFeeds.map((feed) => feed.id)).toEqual([
      "nwis-gwlevels",
      "parameter-90410",
      "coops-salinity",
    ]);
  });

  it("writes empty cells instead of sentinels", () => {
    expect(
      conductanceCsv(report).startsWith(
        "site_id,time_utc,parameter_code,value,unit,null_reason,source\n",
      ),
    ).toBe(true);
    expect(
      dischargeCsv(report).startsWith(
        "site_id,time_utc,parameter_code,value_m3_s,raw_value,raw_unit,null_reason,source\n",
      ),
    ).toBe(true);
    expect(headCsv(report, runSaltIntrusionCompute(report, null).wells)).toContain(
      "USGS-175711066143600",
    );
    expect(headCsv(report, runSaltIntrusionCompute(report, null).wells)).not.toContain("-999999");
    expect(text("matlab/conductance.csv")).toBe(
      "site_id,time_utc,parameter_code,value,unit,null_reason,source\n",
    );
    expect(text("matlab/discharge.csv")).toBe(
      "site_id,time_utc,parameter_code,value_m3_s,raw_value,raw_unit,null_reason,source\n",
    );
    expect(text("matlab/head.csv")).toBe(
      "site_id,time_utc,depth_raw,depth_unit,head_m,null_reason,altitude_datum,source\n",
    );
  });
});

describe("shared constants, copy and the MATLAB script", () => {
  it("reuses the existing Earth radius and unit factors", () => {
    expect(SALT_EARTH_RADIUS_KM).toBe(EARTH_RADIUS_KM);
    expect(CUBIC_FOOT_TO_M3).toBe(FT3S_TO_M3S);
    expect(INTERNATIONAL_FOOT_M).toBe(FT_TO_M);
  });

  it("ships salt_intrusion.m byte-identical to the TypeScript constant", () => {
    const script = text("matlab/salt_intrusion.m");
    expect(SALT_INTRUSION_MATLAB).toBe(script);
    expect(script).toContain("Not for navigation.");
    expect(script.toLowerCase()).not.toContain("etopo");
    expect(script.toLowerCase()).not.toContain("under-keel");
    expect(script.toLowerCase()).not.toContain("gwlevels");
    expect(script).not.toContain("https://");
  });
});
