import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matlabFileIsSafe } from "./release-gate-audit";
import { SCIENCE_MODULES } from "../bi/registry/scienceModules";
import {
  DEPOSITION_UNCERTAINTY,
  DUST_EPISODE_THRESHOLDS,
  IRON_MASS_FRACTION,
  absentDaysInWindow,
  classifyDustDay,
  dryDepositionFlux,
  ironFromDustMass,
  parseAeronetDaily,
  parseCams,
  parseNumeric,
  screenSalDust,
} from "./sal-dust";
import { buildAeronetCsv, buildCamsCsv, buildSalDustMatlab } from "./sal-dust-export";

const ND = { start: "2026-11-01", end: "2026-12-31" };
const JUNE = { start: "2020-06-01", end: "2020-06-30" };
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

interface ProvenanceFile {
  sourceUrl: string;
  windowStart?: string;
  windowEnd?: string;
}

function provenanceFile(key: string): ProvenanceFile {
  const body = JSON.parse(read("sal-dust-provenance.json")) as {
    retrievedAt: string;
    files: Record<string, ProvenanceFile>;
  };
  const file = body.files[key];
  if (!file) throw new Error(`missing provenance ${key}`);
  return file;
}

function retrievedAt(): string {
  const body = JSON.parse(read("sal-dust-provenance.json")) as { retrievedAt: string };
  return body.retrievedAt;
}

describe("Saharan dust formulas", () => {
  it("uses the Kim et al. 2011 inclusive AOD and Ångström thresholds", () => {
    expect(DUST_EPISODE_THRESHOLDS.minAod440).toBe(0.4);
    expect(DUST_EPISODE_THRESHOLDS.maxAngstrom440_870).toBe(0.2);
    expect(DUST_EPISODE_THRESHOLDS.doi).toBe("10.5194/acp-11-10733-2011");
    expect(classifyDustDay(0.4, 0.2)).toEqual({ episode: true, reason: null });
    expect(classifyDustDay(0.4, 0.2000001).episode).toBe(false);
    expect(classifyDustDay(0.3999999, 0.2).episode).toBe(false);
    expect(classifyDustDay(1.5, 0.05)).toEqual({ episode: true, reason: null });
    expect(classifyDustDay(0.9, 0.21).episode).toBe(false);
    expect(classifyDustDay(null, 0.1)).toEqual({ episode: null, reason: "aod_missing" });
    expect(classifyDustDay(0.5, null)).toEqual({ episode: null, reason: "angstrom_missing" });
    expect(classifyDustDay(null, null)).toEqual({
      episode: null,
      reason: "aod_and_angstrom_missing",
    });
  });

  it("keeps dry deposition proportional to v_d and does not apply the factor-of-ten caveat", () => {
    const once = dryDepositionFlux(4, 0.5);
    const twice = dryDepositionFlux(4, 1);
    expect(once).toEqual({ fluxUgM2S: 2, reason: null });
    expect(twice).toEqual({ fluxUgM2S: 4, reason: null });
    expect(twice.fluxUgM2S).toBe(2 * (once.fluxUgM2S ?? 0));
    expect(dryDepositionFlux(0, 0.02).fluxUgM2S).toBe(0);
    expect(dryDepositionFlux(0, 0.04).fluxUgM2S).toBe(0);
    expect(dryDepositionFlux(7.7, null)).toEqual({
      fluxUgM2S: null,
      reason: "vd_assumption_unset",
    });
    expect(dryDepositionFlux(7.7, Number.NaN).reason).toBe("vd_invalid");
    expect(dryDepositionFlux(7.7, -0.01).reason).toBe("vd_invalid");
    expect(dryDepositionFlux(null, 0.02).reason).toBe("concentration_missing");
    expect(DEPOSITION_UNCERTAINTY.appliedToFlux).toBe(false);
    expect(DEPOSITION_UNCERTAINTY.doi).toBe("10.1126/science.1105959");
    const screened = screenSalDust({
      series: [],
      hours: [{ id: "unit", timeUtc: null, dustUgM3: 4 }],
      vdMPerS: 1,
    });
    expect(screened.hours[0]?.fluxUgM2S).toBe(4);
    expect(screened.depositionUncertaintyApplied).toBe(false);
  });

  it("labels iron as 3.5 percent of dust mass", () => {
    const iron = ironFromDustMass(1000);
    expect(iron.ironMass).toBeCloseTo(35, 10);
    expect(iron.fraction).toBe(0.035);
    expect(iron.assumption).toBe(true);
    expect(iron.doi).toBe("10.4319/lo.1991.36.8.1715");
    expect(IRON_MASS_FRACTION.fraction).toBe(0.035);
    expect(ironFromDustMass(null)).toMatchObject({
      ironMass: null,
      assumption: true,
      reason: "dust_mass_missing",
    });
    expect(ironFromDustMass(0)).toMatchObject({
      ironMass: 0,
      assumption: true,
      fraction: 0.035,
      reason: null,
    });
  });

  it("turns sentinels into null and leaves a slightly negative Ångström alone", () => {
    expect(parseNumeric(null)).toEqual({ value: null, reason: "empty" });
    expect(parseNumeric(undefined)).toEqual({ value: null, reason: "empty" });
    expect(parseNumeric("  ")).toEqual({ value: null, reason: "empty" });
    expect(parseNumeric("MM").reason).toBe("sentinel_mm");
    expect(parseNumeric("mm").reason).toBe("sentinel_mm");
    expect(parseNumeric("NaN").reason).toBe("sentinel_nan_token");
    expect(parseNumeric("-999")).toEqual({ value: null, reason: "sentinel_minus_999" });
    expect(parseNumeric("-999.")).toEqual({ value: null, reason: "sentinel_minus_999" });
    expect(parseNumeric("-999.0")).toEqual({ value: null, reason: "sentinel_minus_999" });
    expect(parseNumeric(-999).reason).toBe("sentinel_minus_999");
    expect(parseNumeric(-1000).reason).toBe("sentinel_minus_999");
    expect(parseNumeric("abc")).toEqual({ value: null, reason: "non_finite" });
    expect(parseNumeric(Number.NaN).reason).toBe("non_finite");
    expect(parseNumeric("-0.05")).toEqual({ value: -0.05, reason: null });
    const synthetic = [
      "AERONET Data Download (Version 3 Direct Sun)",
      "AERONET_Site,Date(dd:mm:yyyy),Time(hh:mm:ss),AOD_440nm,440-870_Angstrom_Exponent,Site_Latitude(Degrees),Site_Longitude(Degrees),Site_Elevation(m),Data_Quality_Level",
      "Cape_San_Juan,01:11:2026,12:00:00,0.100000,0.500000,18.384500,-65.619900,15.000000,lev15",
      "Cape_San_Juan,02:11:2026,12:00:00,-999.,-999.,18.384500,-65.619900,15.000000,lev15",
      "Cape_San_Juan,03:11:2026,12:00:00,0.200000,0.400000,18.384500,-65.619900,15.000000,lev15",
    ].join("\n");
    const parsed = parseAeronetDaily(synthetic, ND);
    expect(parsed.rows.map((row) => row.aod440)).toEqual([0.1, null, 0.2]);
    expect(parsed.rows[1]?.aod440Reason).toBe("sentinel_minus_999");
    expect(parsed.rows[0]?.aod440).toBe(0.1);
    expect(parsed.rows[2]?.aod440).toBe(0.2);
  });
});

describe("recorded AERONET and CAMS snapshots", () => {
  const cape = parseAeronetDaily(read("aeronet-cape-san-juan-2026-nd-l15.txt"), ND);
  const capeScreen = screenSalDust({
    series: [
      {
        id: "cape",
        site: "Cape_San_Juan",
        windowStart: ND.start,
        windowEnd: ND.end,
        days: cape.rows.map((row) => ({
          date: row.date,
          aod440: row.aod440,
          angstrom440_870: row.angstrom440_870,
        })),
      },
    ],
    hours: [],
    vdMPerS: null,
  }).series[0];

  it("shows Cape San Juan Level 1.5 December values below the episode threshold, with gaps left empty", () => {
    expect(cape.status).toBe("ok");
    expect(cape.rows).toHaveLength(31);
    expect(cape.rejectedRows).toBe(0);
    expect(cape.rows[0]).toMatchObject({
      date: "2026-10-31",
      rawDate: "31:10:2026",
      nominalTime: "12:00:00",
      aod440: 0.043029,
      outsideRequestedWindow: true,
      latitude: Number("18.384500"),
      longitude: Number("-65.619900"),
      elevationM: 15,
    });
    expect(cape.rows.at(-1)?.date).toBe("2026-12-03");
    expect(Math.max(...cape.rows.map((row) => row.aod440 ?? 0))).toBe(0.182719);
    expect(cape.rows.every((row) => row.aod440 == null || row.aod440 < 0.4)).toBe(true);
    expect(capeScreen?.episodeCount).toBe(0);
    expect(capeScreen?.notEpisodeCount).toBe(31);
    expect(read("aeronet-cape-san-juan-2026-nd-l15.txt")).toContain("-999.");
    expect(cape.rows.some((row) => row.aod440 != null && row.aod440 <= -999)).toBe(false);
    for (const day of ["2026-11-01", "2026-11-19", "2026-11-22", "2026-12-04"]) {
      expect(cape.rows.some((row) => row.date === day)).toBe(false);
      expect(capeScreen?.absentDays).toContain(day);
    }
    expect(cape.contact).toContain("Olga_Mayol-Bracero");
    expect(cape.rows[0]?.date.endsWith("Z")).toBe(false);
  });

  it("treats an empty Level 2.0 banner as no table, not zero AOD", () => {
    const level20 = parseAeronetDaily(read("aeronet-cape-san-juan-2026-nd-l20.txt"), ND);
    const parguera20 = parseAeronetDaily(read("aeronet-la-parguera-2026-nd-l20.txt"), ND);
    expect(level20).toMatchObject({ status: "no-data", reason: "no_table", rows: [] });
    expect(parguera20).toMatchObject({ status: "no-data", reason: "no_table", rows: [] });
    expect(read("aeronet-cape-san-juan-2026-nd-l20.txt")).not.toContain("AOD_440nm");
  });

  it("detects the June 2020 Ragged Point retrospective and leaves 3 June unclassified as an episode", () => {
    const retro = parseAeronetDaily(read("aeronet-ragged-point-2020-06-l20.txt"), JUNE);
    const screen = screenSalDust({
      series: [
        {
          id: "retro",
          site: "Ragged_Point",
          windowStart: JUNE.start,
          windowEnd: JUNE.end,
          days: retro.rows.map((row) => ({
            date: row.date,
            aod440: row.aod440,
            angstrom440_870: row.angstrom440_870,
          })),
        },
      ],
      hours: [],
      vdMPerS: null,
    }).series[0];
    const day = (date: string) => screen?.days.find((row) => row.date === date);
    expect(retro.rows[0]).toMatchObject({
      latitude: Number("13.165018"),
      longitude: Number("-59.432035"),
      elevationM: 40,
    });
    expect(day("2020-06-21")).toMatchObject({
      aod440: 1.549895,
      angstrom440_870: 0.078111,
      episode: true,
      reason: null,
    });
    expect(day("2020-06-03")).toMatchObject({
      aod440: 0.273932,
      angstrom440_870: 0.126295,
      episode: false,
    });
    expect(day("2020-06-19")?.episode).toBe(true);
    expect(screen?.episodeCount).toBeGreaterThan(0);
    expect(retro.rows.filter((row) => row.outsideRequestedWindow).map((row) => row.date)).toEqual([
      "2020-07-01",
    ]);
    expect(
      retro.rows
        .filter((row) => !row.outsideRequestedWindow)
        .every((row) => row.date.startsWith("2020-06")),
    ).toBe(true);
  });

  it("keeps the recorded San Juan CAMS hour at the returned low values", () => {
    const cams = parseCams(JSON.parse(read("cams-aq-sanjuan-2026-12-04.json")), null);
    const hour = cams.hours.find((row) => row.rawTime === "2026-12-04T00:00");
    expect(cams.status).toBe("ok");
    expect(cams.cell).toEqual({ latitude: 18.5, longitude: -66.1, elevationM: 8 });
    expect(cams.units.aerosol_optical_depth).toBe("");
    expect(cams.units.dust).toBe("μg/m³");
    expect(hour).toMatchObject({
      dustUgM3: 0,
      pm2_5UgM3: 7.7,
      pm10UgM3: 12.9,
      aod550: 0.1,
      role: "unlabelled",
      timeUtc: "2026-12-04T00:00:00.000Z",
    });
    expect(cams.hours.every((row) => row.dustUgM3 === 0)).toBe(true);
    expect(cams.hours.every((row) => (row.aod550 ?? 1) < 0.4)).toBe(true);
    const labelled = parseCams(
      JSON.parse(read("cams-aq-sanjuan-2026-12-04.json")),
      "2026-12-04T02:47:15.000Z",
    );
    expect(labelled.hours.find((row) => row.rawTime === "2026-12-04T00:00")?.role).toBe(
      "at_or_before_fetch",
    );
    expect(labelled.hours.find((row) => row.rawTime === "2026-12-04T07:00")?.role).toBe("forecast");
  });

  it("does not invent a gap list for a window longer than 400 days", () => {
    expect(absentDaysInWindow([], { start: "2020-01-01", end: "2021-02-05" })).toBeNull();
  });

  it("lists the short Barbados request as an empty table and keeps Ragged Point 2026 rows", () => {
    const barbados = parseAeronetDaily(read("aeronet-barbados-2026-1101-1204-l15.txt"), {
      start: "2026-11-01",
      end: "2026-12-04",
    });
    const ragged = parseAeronetDaily(read("aeronet-ragged-point-2026-1101-1204-l15.txt"), {
      start: "2026-11-01",
      end: "2026-12-04",
    });
    expect(barbados).toMatchObject({ status: "no-data", reason: "no_table", rows: [] });
    expect(ragged.status).toBe("ok");
    expect(ragged.rows.length).toBeGreaterThan(0);
    expect(ragged.rows.every((row) => row.site === "Ragged_Point")).toBe(true);
    expect(provenanceFile("ragged2026").sourceUrl).toContain("day2=4");
    expect(provenanceFile("barbados2026").sourceUrl).toContain("day2=4");
    expect(provenanceFile("capeL15").sourceUrl).toContain("day2=31");
  });
});

describe("SAL export artifacts", () => {
  it("matches the committed MATLAB script and CSV files and stays relay-safe", () => {
    const script = buildSalDustMatlab();
    expect(readFileSync("matlab/sal_dust.m", "utf8")).toBe(script);
    expect(matlabFileIsSafe(script)).toBe(true);
    expect(script).toContain("Not for navigation.");
    expect(script).toContain("Ne pas utiliser pour la navigation.");
    expect(script).toContain("v_d = NaN;");
    expect(script).toContain("0.035");
    expect(script).toContain("lovable.blueintelligence.online");
    expect(script).toContain("/api/aeronet?site=Cape_San_Juan&level=1.5&season=2026-nd");
    expect(script).toContain("/api/cams-aq?lat=18.4655&lon=-66.1057");
    expect(script).not.toMatch(/https?:\/\//);
    expect(script).not.toContain("getenv");
    expect(script).not.toContain("webread");
    expect(script).not.toContain("interp1");
    expect(script).not.toContain("fillmissing");
    expect(script.toLowerCase()).not.toContain("etopo");

    const stamp = retrievedAt();
    const cape = parseAeronetDaily(read("aeronet-cape-san-juan-2026-nd-l15.txt"), ND);
    const parguera = parseAeronetDaily(read("aeronet-la-parguera-2026-nd-l15.txt"), ND);
    const retro = parseAeronetDaily(read("aeronet-ragged-point-2020-06-l20.txt"), JUNE);
    const cams = parseCams(JSON.parse(read("cams-aq-sanjuan-2026-12-04.json")), null);
    const capeCsv = buildAeronetCsv(cape.rows, {
      sourceUrl: provenanceFile("capeL15").sourceUrl,
      retrievedAt: stamp,
    });
    const parCsv = buildAeronetCsv(parguera.rows, {
      sourceUrl: provenanceFile("pargueraL15").sourceUrl,
      retrievedAt: stamp,
    });
    const combined = `${capeCsv.trimEnd()}\n${parCsv.trimEnd().split("\n").slice(1).join("\n")}\n`;
    const camsCsv = buildCamsCsv(
      cams.hours,
      { sourceUrl: provenanceFile("camsSanJuan").sourceUrl, retrievedAt: stamp },
      cams.units,
    );
    const retroCsv = buildAeronetCsv(retro.rows, {
      sourceUrl: provenanceFile("ragged2020").sourceUrl,
      retrievedAt: stamp,
    });
    expect(readFileSync("matlab/sal_aeronet_daily.csv", "utf8")).toBe(combined);
    expect(readFileSync("matlab/sal_cams_hourly.csv", "utf8")).toBe(camsCsv);
    expect(readFileSync("matlab/sal_aeronet_ragged_point_2020-06_l20.csv", "utf8")).toBe(retroCsv);
    expect(camsCsv).toContain("2026-12-04T00:00:00.000Z,2026-12-04T00:00,0,,7.7,,12.9,,0.1,");
    expect(retroCsv).toContain("2020-06-21");
    expect(retroCsv).toContain("1.549895");
    expect(capeCsv).not.toContain("2026-11-19");
    expect(capeCsv).not.toContain("-999");
    expect(combined).toContain("La_Parguera");
  });
});

describe("SAL registration and client boundary", () => {
  it("registers a closed Layer-1 module and keeps upstream hosts off the client modules", () => {
    const module = SCIENCE_MODULES.find((entry) => entry.id === "sal-dust");
    expect(module).toMatchObject({
      titleEn: "Saharan dust (SAL)",
      titleFr: "Poussière saharienne (SAL)",
      order: 68,
      defaultOpen: false,
      testId: "place-section-sal-dust",
    });
    const clientFiles = [
      "src/bi/components/SalDust.jsx",
      "src/bi/salDustJob.js",
      "src/bi/workers/salDust.worker.ts",
      "src/bi/i18n/landfall/sal-dust.js",
      "src/bi/components/PlaceShell.jsx",
    ];
    for (const file of clientFiles) {
      const text = readFileSync(file, "utf8");
      expect(text.includes("aeronet.gsfc.nasa.gov"), file).toBe(false);
      expect(text.includes("air-quality-api.open-meteo.com"), file).toBe(false);
      expect(text).not.toMatch(/fetch\(\s*["'`]https?:/);
    }
    const worker = readFileSync("src/bi/workers/salDust.worker.ts", "utf8");
    expect(worker).toContain("screenSalDust");
    expect(worker).toContain("postMessage");
    expect(worker).not.toContain("fetch(");
    const domain = readFileSync("src/lib/sal-dust.ts", "utf8").toLowerCase();
    expect(domain).not.toContain("etopo");
    expect(domain).not.toContain("under-keel");
    expect(domain).not.toContain("underkeel");
  });
});
