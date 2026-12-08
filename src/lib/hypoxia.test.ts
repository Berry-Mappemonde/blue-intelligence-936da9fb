import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_VESSEL_LABEL } from "./demo-vessel";
import { matlabFileIsSafe } from "./release-gate-audit";
import { HYPOXIA_MATLAB } from "./hypoxia-matlab";
import { parseNdbcLatestObs, parseNwisIv, parseNwisSitesRdb } from "./hypoxia-parse";
import {
  bensonKrauseOxygenMgL,
  computeHypoxia,
  continuousDuration,
  observationsToCsv,
  parseMeasuredToken,
  roundMgL,
  sensorRisk,
  worstRisk,
  type HypoxiaObservation,
} from "./hypoxia-physics";
import { scienceModuleById } from "@/bi/registry/scienceModules";

const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function copySection(source: string, lang: "en" | "fr"): string {
  const start = source.indexOf(`${lang}: {`);
  const end = lang === "en" ? source.indexOf("fr: {", start) : source.indexOf("};", start);
  return source.slice(start, end);
}

function copyKeys(section: string): string[] {
  return [...section.matchAll(/^ {4}([A-Za-z0-9]+):/gm)]
    .map((match) => match[1] ?? "")
    .filter(Boolean)
    .sort();
}

function copyValue(section: string, key: string): string {
  // Match both single-line: key: "value" and multi-line: key:\n      "value"
  const singleLine = section.match(new RegExp(`^ {4}${key}: "([^"]*)"`, "m"));
  if (singleLine) return singleLine[1] ?? "";
  const multiLine = section.match(new RegExp(`^ {4}${key}:\\s*\n {6}"([^"]*)"`, "m"));
  return multiLine?.[1] ?? "";
}

function observation(
  partial: Partial<HypoxiaObservation> &
    Pick<HypoxiaObservation, "siteId" | "parameterCode" | "value">,
): HypoxiaObservation {
  return {
    source: "usgs-nwis-iv",
    siteName: null,
    observedAt: "2026-12-04T00:00:00.000Z",
    timeMs: 0,
    unit: "mg/l",
    nullReason: null,
    qualifiers: [],
    approval: "Unknown",
    latitude: 0,
    longitude: 0,
    sourceUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-00000000/",
    ...partial,
  };
}

describe("Benson & Krause 1984 oxygen saturation", () => {
  it("is 9.09 mg/L at 20 C, salinity 0, and 1 atm", () => {
    const result = bensonKrauseOxygenMgL(20, 0, 1);
    expect(result.kind).toBe("derived");
    expect(result.formula).toBe("benson-krause-1984");
    expect(result.mgL).toBeCloseTo(9.092426, 6);
    expect(result.pressureFactor).toBeCloseTo(1, 12);
    expect(roundMgL(result.mgL ?? Number.NaN)).toBe(9.09);
  });

  it("matches the pressure and salinity checks and refuses extrapolation", () => {
    expect(bensonKrauseOxygenMgL(0, 0, 1).mgL).toBeCloseTo(14.620834, 6);
    expect(bensonKrauseOxygenMgL(20, 35, 1).mgL).toBeCloseTo(7.39606, 6);
    expect(bensonKrauseOxygenMgL(20, 0, 0.9).mgL).toBeCloseTo(8.162292, 6);
    expect(bensonKrauseOxygenMgL(41, 0, 1).mgL).toBeNull();
    expect(bensonKrauseOxygenMgL(20, -1, 1).mgL).toBeNull();
    expect(bensonKrauseOxygenMgL(20, 0, 0.4).reason).toBe("outside-validity-range");
  });
});

describe("measured tokens and durations", () => {
  it("turns sentinels into null and keeps other finite numbers", () => {
    expect(parseMeasuredToken("-999")).toEqual({ value: null, reason: "usgs-sentinel" });
    expect(parseMeasuredToken("-9999")).toEqual({ value: null, reason: "usgs-sentinel" });
    expect(parseMeasuredToken("-999.0")).toEqual({ value: null, reason: "usgs-sentinel" });
    expect(parseMeasuredToken(-999999)).toEqual({ value: null, reason: "usgs-sentinel" });
    expect(parseMeasuredToken("MM")).toEqual({ value: null, reason: "ndbc-sentinel-mm" });
    expect(parseMeasuredToken("NaN")).toEqual({ value: null, reason: "nan" });
    expect(parseMeasuredToken("")).toEqual({ value: null, reason: "empty" });
    expect(parseMeasuredToken(null)).toEqual({ value: null, reason: "empty" });
    expect(parseMeasuredToken(999)).toEqual({ value: 999, reason: null });
    expect(parseMeasuredToken("2.5")).toEqual({ value: 2.5, reason: null });
  });

  it("measures a continuous run and does not bridge a null or a long gap", () => {
    const quarter = continuousDuration(
      [
        { timeMs: 0, value: 1 },
        { timeMs: 15 * 60 * 1000, value: 1 },
        { timeMs: 30 * 60 * 1000, value: 1 },
      ],
      2,
    );
    expect(quarter.longest.durationHours).toBeCloseTo(0.5, 6);
    expect(quarter.longest.samples).toBe(3);
    expect(quarter.current.samples).toBe(3);

    const broken = continuousDuration(
      [
        { timeMs: 0, value: 1 },
        { timeMs: 15 * 60 * 1000, value: null },
        { timeMs: 30 * 60 * 1000, value: 1 },
      ],
      2,
    );
    expect(broken.longest.samples).toBe(1);
    expect(broken.longest.durationHours).toBe(0);

    const split = continuousDuration(
      [
        { timeMs: 0, value: 1 },
        { timeMs: 15 * 60 * 1000, value: 1 },
        { timeMs: 30 * 60 * 1000, value: 1 },
        { timeMs: 90 * 60 * 1000, value: 1 },
        { timeMs: 105 * 60 * 1000, value: 1 },
      ],
      2,
    );
    expect(split.longest.durationHours).toBeCloseTo(0.5, 6);
    expect(split.longest.samples).toBe(3);
    expect(split.gapBreakMs).toBe(30 * 60 * 1000);

    expect(
      continuousDuration(
        [
          { timeMs: 0, value: 2 },
          { timeMs: 60 * 1000, value: 2 },
        ],
        2,
      ).longest.samples,
    ).toBe(0);
    expect(
      continuousDuration(
        [
          { timeMs: 0, value: 3 },
          { timeMs: 60 * 1000, value: 3 },
        ],
        3,
      ).longest.samples,
    ).toBe(0);
  });

  it("names sensor risk only and never a dead zone", () => {
    expect(sensorRisk([1.9])).toBe("hypoxia-risk-at-sensor");
    expect(sensorRisk([2])).toBe("oxygen-stress-at-sensor");
    expect(sensorRisk([2.5])).toBe("oxygen-stress-at-sensor");
    expect(sensorRisk([3])).toBe("no-threshold-crossing-at-sensor");
    expect(sensorRisk([null])).toBe("unavailable");
    const risks = [
      sensorRisk([]),
      sensorRisk([1]),
      sensorRisk([2.2]),
      sensorRisk([4]),
      worstRisk(["unavailable", "hypoxia-risk-at-sensor"]),
    ];
    expect(risks).not.toContain("dead-zone");
    expect(
      worstRisk(["unavailable", "oxygen-stress-at-sensor", "no-threshold-crossing-at-sensor"]),
    ).toBe("oxygen-stress-at-sensor");
  });

  it("does not treat a water temperature as dissolved oxygen", () => {
    const result = computeHypoxia({
      siteIds: ["SJNP4"],
      salinityPpt: null,
      pressureAtm: 1,
      observations: [
        observation({
          source: "ndbc-latest-obs",
          siteId: "SJNP4",
          parameterCode: "WTMP",
          value: 29.3,
          unit: "deg C",
        }),
      ],
    });
    expect(result.overallRisk).toBe("unavailable");
    expect(result.saturations[0]?.mgL).toBeNull();
    expect(result.saturations[0]?.reason).toBe("salinity-not-provided");
    expect(result.assumptions.salinity).toBe("not-provided");
    expect(result.assumptions.pressureKind).toBe("assumption");
  });

  it("leaves a sentinel cell empty in the CSV", () => {
    const csv = observationsToCsv([
      observation({
        siteId: "USGS-50048580",
        parameterCode: "00300",
        value: null,
        nullReason: "usgs-sentinel",
        qualifiers: ["P"],
        approval: "Provisional",
      }),
    ]);
    expect(
      csv.startsWith(
        "source,site_id,parameter_code,observed_at,value,unit,qualifiers,null_reason\n",
      ),
    ).toBe(true);
    expect(csv).toContain(",00300,2026-12-04T00:00:00.000Z,,mg/l,P,usgs-sentinel");
    expect(csv).not.toContain("-999");
  });
});

describe("recorded hypoxia fixtures", () => {
  const prSites = parseNwisSitesRdb(read("hypoxia-nwis-sites-pr.rdb"));
  const prObs = parseNwisIv(read("hypoxia-nwis-iv-pr.json"), prSites);
  const pr = computeHypoxia({
    siteIds: prSites.map((site) => site.siteId),
    observations: prObs,
    salinityPpt: null,
    pressureAtm: 1,
  });

  it("keeps the recorded Puerto Rico dissolved-oxygen series", () => {
    const series = (siteId: string) =>
      prObs
        .filter(
          (row) => row.siteId === siteId && row.parameterCode === "00300" && row.value != null,
        )
        .map((row) => row.value as number);
    const dated = (siteId: string) =>
      prObs
        .filter(
          (row) => row.siteId === siteId && row.parameterCode === "00300" && row.timeMs != null,
        )
        .sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
    const creek = series("USGS-50048580");
    const creekTimes = dated("USGS-50048580");
    expect(creek).toHaveLength(93);
    expect(creek[0]).toBe(0.3);
    expect(creek[creek.length - 1]).toBe(0.3);
    expect(Math.min(...creek)).toBe(0.3);
    expect(Math.max(...creek)).toBe(0.4);
    const creekRun = pr.sites.find((site) => site.siteId === "USGS-50048580");
    expect(creekRun?.risk).toBe("hypoxia-risk-at-sensor");
    expect(creekRun?.hypoxia.longest.samples).toBe(93);
    expect(creekRun?.hypoxia.longest.durationHours).toBeCloseTo(
      ((creekTimes.at(-1)?.timeMs ?? 0) - (creekTimes[0]?.timeMs ?? 0)) / 3_600_000,
      6,
    );

    const catalina = series("USGS-50048565");
    expect(Math.min(...catalina)).toBe(2.5);
    expect(catalina.every((value) => value >= 2)).toBe(true);
    expect(catalina.some((value) => value < 3)).toBe(true);
    expect(pr.sites.find((site) => site.siteId === "USGS-50048565")?.risk).toBe(
      "oxygen-stress-at-sensor",
    );

    const lake = series("USGS-50048570");
    expect(Math.max(...lake)).toBe(6.3);
    expect(lake.some((value) => value < 2)).toBe(true);
    const lakeRun = pr.sites.find((site) => site.siteId === "USGS-50048570");
    expect(lakeRun?.risk).toBe("hypoxia-risk-at-sensor");
    expect(lakeRun?.hypoxia.longest.samples).toBeLessThan(lake.length);
    expect(pr.overallRisk).toBe("hypoxia-risk-at-sensor");
    expect(prObs.some((row) => row.approval === "Provisional")).toBe(true);
    expect(prObs.every((row) => row.sourceUrl.startsWith("https://waterdata.usgs.gov/"))).toBe(
      true,
    );
    expect(read("hypoxia-nwis-iv-pr.json")).toContain("http://");
    expect(JSON.stringify(pr)).not.toContain("dead-zone");
    expect(JSON.stringify(pr)).not.toContain("dead zone");
  });

  it("keeps the recorded New York series without inventing an empty temperature", () => {
    const sites = parseNwisSitesRdb(read("hypoxia-nwis-sites-ny.rdb"));
    const observations = parseNwisIv(read("hypoxia-nwis-iv-ny.json"), sites);
    const result = computeHypoxia({
      siteIds: sites.map((site) => site.siteId),
      observations,
      salinityPpt: null,
      pressureAtm: 1,
    });
    const bronx = observations
      .filter(
        (row) =>
          row.siteId === "USGS-01302020" && row.parameterCode === "00300" && row.timeMs != null,
      )
      .sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
    expect(bronx.at(-1)?.value).toBe(10.4);
    expect(bronx.every((row) => row.value != null && row.value >= 3)).toBe(true);
    expect(
      observations.filter((row) => row.siteId === "USGS-01311875" && row.parameterCode === "00010"),
    ).toHaveLength(0);
    expect(result.sites.find((site) => site.siteId === "USGS-01302020")?.risk).toBe(
      "no-threshold-crossing-at-sensor",
    );
    expect(result.overallRisk).toBe("no-threshold-crossing-at-sensor");
  });

  it("reads NDBC WTMP and keeps MM as null", () => {
    const stations = parseNdbcLatestObs(read("hypoxia-ndbc-latest-obs.txt"));
    expect(stations.find((station) => station.id === "SJNP4")?.waterTemperatureC).toBe(29.3);
    const missing = stations.find((station) => station.id === "41053");
    expect(missing?.waterTemperatureC).toBeNull();
    expect(missing?.nullReason).toBe("ndbc-sentinel-mm");
    expect(stations.find((station) => station.id === "BATN6")?.waterTemperatureC).toBe(11.1);
  });
});

describe("hypoxia copy, registry, and export", () => {
  it("has complete English and French copy and the navigation banner", () => {
    const hypoxia = readFileSync("src/bi/i18n/landfall/hypoxia.js", "utf8");
    const navigation = readFileSync("src/bi/i18n/landfall/navigation.js", "utf8");
    const english = copySection(hypoxia, "en");
    const french = copySection(hypoxia, "fr");
    expect(copyKeys(english)).toEqual(copyKeys(french));
    for (const key of copyKeys(french))
      expect(copyValue(french, key).trim().length).toBeGreaterThan(0);
    expect(copyValue(english, "riskHypoxia")).toBe("Hypoxia risk at the sensor");
    expect(copyValue(french, "riskHypoxia")).toBe("Risque d’hypoxie au capteur");
    expect(copyValue(english, "postFloodStatus")).toBe("Not available yet");
    expect(copyValue(french, "postFloodStatus")).toBe("Pas encore disponible");
    expect(copyValue(english, "limitation")).toMatch(/does not declare a dead zone/i);
    expect(copyValue(french, "limitation")).toMatch(/ne déclare pas de zone morte/);
    for (const key of ["riskHypoxia", "riskStress", "riskNone", "riskUnavailable"]) {
      expect(copyValue(english, key).toLowerCase()).not.toContain("dead zone");
      expect(copyValue(french, key).toLowerCase()).not.toContain("zone morte");
    }
    expect(copyValue(english, "window")).toContain("P1D");
    expect(copyValue(english, "window")).toContain("0.25");
    expect(copyValue(french, "window")).toContain("P1D");
    expect(copyValue(english, "durationHypoxia")).toContain("2 mg/L");
    expect(copyValue(english, "durationStress")).toContain("3 mg/L");
    expect(copyValue(french, "durationHypoxia")).toContain("2 mg/L");
    expect(copyValue(french, "durationStress")).toContain("3 mg/L");
    expect(copyValue(english, "gapRule")).toContain("2");
    expect(navigation).toContain('notForNavigation: "Not for navigation"');
    expect(navigation).toContain('notForNavigation: "Ne pas utiliser pour la navigation"');
    expect(DEMO_VESSEL_LABEL.en).toBe("Demo user input — Leopard 46");
    expect(DEMO_VESSEL_LABEL.fr).toBe("Entrée utilisateur de démo — Leopard 46");
  });

  it("registers a closed hypoxia accordion and a pure MATLAB export", () => {
    expect(scienceModuleById("hypoxia")?.order).toBe(46);
    expect(scienceModuleById("hypoxia")?.defaultOpen).toBe(false);
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain('lazy(() => import("./CoastalHypoxia"))');
    expect(shell).toContain('viewId === "captain" || viewId === "expedition"');
    expect(shell).toContain("NotForNavigationBanner");
    const matlab = readFileSync("matlab/hypoxia.m", "utf8");
    expect(matlab).toBe(HYPOXIA_MATLAB);
    expect(matlabFileIsSafe(matlab)).toBe(true);
    expect(matlab).toContain("-139.34411");
    expect(matlab).toContain("0.017674");
    expect(matlab).toContain("9.09");
    expect(matlab).toContain("hypoxia risk at the sensor");
    expect(matlab).toContain("does not declare a dead zone");
    expect(matlab).not.toMatch(/https?:\/\//);
    expect(matlab).not.toContain("webread");
  });
});
