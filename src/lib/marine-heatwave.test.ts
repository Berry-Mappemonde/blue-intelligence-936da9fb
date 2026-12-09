import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { createCrwRelay } from "./crw-relay.server";
import { PartnerError } from "./geo-seismic";
import {
  CRW_BAA_LEVELS,
  CRW_TIMEOUT_MS,
  DHW_WINDOW_DAYS,
  HOBDAY_2016_DOI,
  HOBDAY_2018_DOI,
  M3_FACT_IDS,
  SCIENTIFIC_LIMIT,
  assertCrwUpstreamUrl,
  buildCrwCsv,
  buildM3Analysis,
  buildM3Facts,
  buildMhwDhwMatlab,
  DHW_DISPLAY_THRESHOLDS,
  HOTSPOT_DISPLAY_THRESHOLDS,
  coralTempLatestUrl,
  crwBaaLevel,
  crwStationFileUrl,
  detectMarineHeatwaves,
  dhwAlert,
  dhwAt,
  doy366,
  doyDistance,
  formatM3Number,
  hobdayCategory,
  m3FactToLedger,
  normalizeCrwRequest,
  parseCoralTempCsv,
  parseCrwNumber,
  parseCrwText,
  percentileLinear,
  selectCrwStation,
  type CrwRow,
  type SstSample,
} from "./marine-heatwave";

const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const app = "https://app.test";

function languageKeys(source: string): { en: string[]; fr: string[] } {
  const match = source.match(/en:\s*\{([\s\S]*?)\n {2}\},\n {2}fr:\s*\{([\s\S]*?)\n {2}\},/);
  const keys = (body: string) =>
    [...body.matchAll(/\n {4}([A-Za-z][A-Za-z0-9]*):/g)].map((item) => item[1] ?? "");
  return { en: keys(match?.[1] ?? ""), fr: keys(match?.[2] ?? "") };
}

function daysOf(year: number): string[] {
  const dates: string[] = [];
  for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += 86_400_000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

function override(start: string, end: string, sst: number, into: Map<string, number>) {
  for (
    let time = Date.parse(`${start}T00:00:00Z`);
    time <= Date.parse(`${end}T00:00:00Z`);
    time += 86_400_000
  ) {
    into.set(new Date(time).toISOString().slice(0, 10), sst);
  }
}

function syntheticHeatwaves(): SstSample[] {
  const hot = new Map<string, number>();
  override("2025-08-01", "2025-08-04", 23, hot);
  override("2025-08-05", "2025-08-06", 14, hot);
  override("2025-08-07", "2025-08-10", 32, hot);
  override("2025-09-01", "2025-09-03", 36, hot);
  override("2025-10-01", "2025-10-06", 22, hot);
  override("2025-11-01", "2025-11-04", 28, hot);
  override("2025-11-08", "2025-11-12", 36, hot);
  const samples: SstSample[] = [];
  for (let year = 1985; year <= 2025; year += 1) {
    const baseline = year <= 2004 ? 10 : year <= 2024 ? 20 : 16;
    for (const date of daysOf(year)) samples.push({ date, sst: hot.get(date) ?? baseline });
  }
  return samples;
}

function crwFetcher(fileName: string, coralName: string, coralStatus = 200) {
  return vi.fn<typeof fetch>(async (input) => {
    const target = String(input);
    if (target.startsWith("https://coralreefwatch.noaa.gov/"))
      return new Response(read(fileName), { status: 200 });
    if (target.startsWith("https://coastwatch.noaa.gov/")) {
      return new Response(coralStatus === 200 ? read(coralName) : "", { status: coralStatus });
    }
    throw new Error(`unexpected upstream ${target}`);
  });
}

describe("CRW parsing and sentinels", () => {
  it("turns -999, MM, NaN and empty tokens into null plus a reason", () => {
    expect(parseCrwNumber("-999", "sst")).toEqual({ value: null, reason: "-999" });
    expect(parseCrwNumber("MM", "dhw")).toEqual({ value: null, reason: "MM" });
    expect(parseCrwNumber("NaN", "sst")).toEqual({ value: null, reason: "NaN" });
    expect(parseCrwNumber("", "hotspot")).toEqual({ value: null, reason: "empty" });
    expect(parseCrwNumber("-327.68", "sst")).toEqual({ value: null, reason: "fill-value" });
    const parsed = parseCrwText(read("crw-sentinels.txt"));
    expect(parsed.rows[0]?.sstMin).toBeNull();
    expect(parsed.rows[0]?.sst90).toBeNull();
    expect(parsed.rows[0]?.dhw).toBeNull();
    expect(parsed.rows[0]?.nulls).toEqual(
      expect.arrayContaining([
        { field: "sstMin", reason: "-999" },
        { field: "sstMax", reason: "MM" },
        { field: "sst90", reason: "NaN" },
        { field: "hotspot", reason: "-999" },
        { field: "dhw", reason: "MM" },
      ]),
    );
    expect(parsed.rows[1]?.sst90).toBe(26.5);
    expect(parsed.rows[1]?.dhw).toBe(4);
    expect(() => parseCrwText("not a station file")).toThrow(PartnerError);
  });

  it("reads the Puerto Rico and USVI virtual-station headers", () => {
    const puertoRico = parseCrwText(read("crw-puerto-rico.txt"));
    const usvi = parseCrwText(read("crw-usvi.txt"));
    expect(puertoRico.metadata).toMatchObject({
      name: "Puerto Rico",
      polygonLat: 18.2,
      polygonLon: -66.625,
      mmm: 28.6163,
      firstValidDhw: "1985 25 03",
    });
    expect(usvi.metadata.name).toBe("Virgin Islands");
    expect(puertoRico.rows.at(-1)?.date).toBe("2026-12-02");
    expect(usvi.rows.at(-1)?.dhw).toBeCloseTo(14.9629, 4);
    expect(parseCoralTempCsv(read("crw-coraltemp-puerto-rico.txt")).sst).toBeCloseTo(29.02, 2);
    expect(parseCoralTempCsv("time,latitude,longitude,analysed_sst\n").reason).toBe("empty");
  });
});

describe("degree heating weeks", () => {
  it("recomputes the 3 Dec 2026 Puerto Rico publication near 13.9 C-weeks", () => {
    const parsed = parseCrwText(read("crw-puerto-rico.txt"));
    const index = parsed.rows.findIndex((row) => row.date === "2026-12-01");
    const published = parsed.rows[index]?.dhw;
    const recomputed = dhwAt(parsed.rows, index);
    expect(published).toBeCloseTo(13.9029, 4);
    expect(recomputed).toBeCloseTo(13.9029, 4);
    expect(Math.abs((recomputed ?? 0) - 13.9)).toBeLessThan(0.05);
    expect(DHW_WINDOW_DAYS).toBe(84);
  });

  it("recomputes the 3 Dec 2026 USVI publication near 15 C-weeks", () => {
    const parsed = parseCrwText(read("crw-usvi.txt"));
    const index = parsed.rows.findIndex((row) => row.date === "2026-12-01");
    const recomputed = dhwAt(parsed.rows, index);
    expect(parsed.rows[index]?.dhw).toBeCloseTo(15.1429, 4);
    expect(recomputed).toBeCloseTo(15.1429, 4);
    expect(Math.abs((recomputed ?? 0) - 15)).toBeLessThan(0.2);
  });
});

describe("Hobday marine heatwaves", () => {
  it("uses a 366-day year and a linear percentile", () => {
    expect(doy366("2024-02-29")).toBe(60);
    expect(doy366("2024-03-01")).toBe(61);
    expect(doy366("2025-03-01")).toBe(61);
    expect(doy366("2025-08-01")).toBe(214);
    expect(doy366("2025-12-31")).toBe(366);
    expect(doyDistance(1, 362)).toBe(5);
    expect(doyDistance(1, 361)).toBe(6);
    expect(percentileLinear([...Array(220).fill(10), ...Array(220).fill(20)], 90)).toBe(20);
    expect(hobdayCategory(20, 15, 20)).toBeNull();
    expect(hobdayCategory(25, 15, 20)).toBe(2);
    expect(hobdayCategory(30, 15, 20)).toBe(3);
    expect(hobdayCategory(35, 15, 20)).toBe(4);
    expect(hobdayCategory(24, 15, 20)).toBe(1);
  });

  it("detects event dates, merges a gap of at most 2 days, and classifies Hobday 2018 categories", () => {
    const result = detectMarineHeatwaves(syntheticHeatwaves());
    expect(result.climatologyStartYear).toBe(1985);
    expect(result.climatologyEndYear).toBe(2024);
    expect(result.climatologyYearCount).toBe(40);
    expect(result.events.map((event) => event.start)).toEqual([
      "2025-08-01",
      "2025-10-01",
      "2025-11-08",
    ]);
    const august = result.events[0];
    const october = result.events[1];
    const november = result.events[2];
    expect(august).toMatchObject({
      end: "2025-08-10",
      peak: "2025-08-07",
      durationDays: 10,
      category: 3,
      maxIntensityC: 17,
      cumulativeIntensityC: 98,
    });
    expect(august?.meanIntensityC).toBeCloseTo(9.8, 6);
    expect(october).toMatchObject({
      end: "2025-10-06",
      durationDays: 6,
      category: 1,
      meanIntensityC: 7,
    });
    expect(november).toMatchObject({
      end: "2025-11-12",
      durationDays: 5,
      category: 4,
      maxIntensityC: 21,
    });
    expect(
      result.events.some((event) => event.start === "2025-09-01" || event.start === "2025-11-01"),
    ).toBe(false);
  });
});

describe("M3 facts, exports and ledger", () => {
  it("tags every fact and exports MATLAB plus CSV without a toolbox call", () => {
    const parsed = parseCrwText(read("crw-puerto-rico.txt"));
    const coral = parseCoralTempCsv(read("crw-coraltemp-puerto-rico.txt"));
    const facts = buildM3Facts({
      stationId: "puerto_rico",
      rows: parsed.rows,
      coralTemp: coral,
      mmm: parsed.metadata.mmm,
      fetchedAt: "2026-12-03T20:49:08.000Z",
    });
    expect(facts.map((fact) => fact.factId)).toEqual([
      M3_FACT_IDS.mmm,
      M3_FACT_IDS.sst,
      M3_FACT_IDS.hotspot,
      M3_FACT_IDS.dhw,
      M3_FACT_IDS.dhwRecomputed,
      M3_FACT_IDS.alert,
      M3_FACT_IDS.coralTemp,
      M3_FACT_IDS.mhwCategory,
      M3_FACT_IDS.mhwStart,
      M3_FACT_IDS.mhwEnd,
      M3_FACT_IDS.mhwDuration,
    ]);
    for (const fact of facts) {
      expect(["measured", "derived", "absent"]).toContain(fact.kind);
      expect(fact.provenance.id).toBeTruthy();
      expect(fact.uncertainty).toBeNull();
      expect(fact.uncertaintyNoteEn.length).toBeGreaterThan(0);
      expect(fact.caveatEn).toContain(SCIENTIFIC_LIMIT.en);
      expect(fact.caveatFr).toContain(SCIENTIFIC_LIMIT.fr);
      const ledger = m3FactToLedger(fact);
      expect(ledger.moduleId).toBe("mhw");
      expect(ledger.kind).toBe(
        fact.kind === "measured"
          ? "measured"
          : fact.kind === "derived"
            ? "computed"
            : "unavailable",
      );
    }
    expect(facts.find((fact) => fact.factId === M3_FACT_IDS.dhw)?.kind).toBe("measured");
    expect(facts.find((fact) => fact.factId === M3_FACT_IDS.dhwRecomputed)?.kind).toBe("derived");
    // 26 Nov - 2 Dec 2026: every 90th-percentile HotSpot is below 1, so CRW v3.1 says Watch
    // (NOAA published BAA code 1 for 2 Dec), even with about 13.7 °C-weeks of DHW.
    expect(facts.find((fact) => fact.factId === M3_FACT_IDS.alert)?.value).toBe("bleaching-watch");
    expect(facts.find((fact) => fact.factId === M3_FACT_IDS.mhwCategory)?.doi).toBe(
      HOBDAY_2018_DOI,
    );
    expect(facts.find((fact) => fact.factId === M3_FACT_IDS.mhwDuration)?.doi).toBe(
      HOBDAY_2016_DOI,
    );
    const script = buildMhwDhwMatlab(parsed.rows);
    expect(script).toContain("function value = bi_percentile_linear");
    expect(script).toContain("acc / 7");
    expect(script).toContain("Hobday");
    expect(script).toContain(SCIENTIFIC_LIMIT.en);
    expect(script).not.toContain("prctile");
    expect(script).not.toContain("webread");
    const csv = buildCrwCsv(parsed.rows);
    expect(
      csv.startsWith(
        "date,sst_min_c,sst_max_c,sst_90th_c,ssta_90th_c,hotspot_c,dhw_published_c_weeks,dhw_recomputed_c_weeks,baa_7day_max\n",
      ),
    ).toBe(true);
    expect(csv).toContain("2026-12-01");
    expect(csv).toContain("13.9029");
  });

  it("keeps EN and FR M3 strings aligned with the scientific limit", () => {
    const source = readFileSync("src/bi/i18n/landfall/m3.js", "utf8");
    const keys = languageKeys(source);
    expect(keys.en.length).toBeGreaterThan(10);
    expect(keys.en).toEqual(keys.fr);
    expect(source).toContain(SCIENTIFIC_LIMIT.en);
    expect(source).toContain(SCIENTIFIC_LIMIT.fr);
    expect(source).toContain("coral mortality");
    expect(source).toContain("mortalité corallienne");
  });
});

describe("CRW relay", () => {
  it("selects the station on the server and never forwards a client URL", async () => {
    expect(selectCrwStation(18.4655, -66.1057).stationId).toBe("puerto_rico");
    expect(selectCrwStation(18.3419, -64.9307).stationId).toBe("usvi");
    expect(selectCrwStation(40.54, -74.13).stationId).toBeNull();
    const blocked = vi.fn<typeof fetch>();
    const relay = createCrwRelay(createMemoryRelayStore(), blocked);
    expect(
      (await relay(new Request(`${app}/api/crw?url=https://example.invalid/secret`))).status,
    ).toBe(400);
    expect((await relay(new Request(`${app}/api/crw?station=atlantic`))).status).toBe(403);
    expect(
      (await relay(new Request(`${app}/api/crw?lat=18.4655&lon=-66.1057&station=usvi`))).status,
    ).toBe(403);
    expect((await relay(new Request(`${app}/api/crw`, { method: "POST" }))).status).toBe(405);
    expect(blocked).not.toHaveBeenCalled();
    expect(() =>
      assertCrwUpstreamUrl(
        "https://user:pass@coralreefwatch.noaa.gov/product/vs/data/puerto_rico.txt",
      ),
    ).toThrow(PartnerError);
    expect(() =>
      assertCrwUpstreamUrl(
        "https://coralreefwatch.noaa.gov.evil.com/product/vs/data/puerto_rico.txt",
      ),
    ).toThrow(PartnerError);
    expect(normalizeCrwRequest(new Request(`${app}/api/crw?station=puerto_rico`)).key).toBe(
      "crw:v1:puerto_rico",
    );
  });

  it("fetches the fixed NOAA hosts, caches them, and drops client coordinates from the upstream URL", async () => {
    const fetcher = crwFetcher("crw-puerto-rico.txt", "crw-coraltemp-puerto-rico.txt");
    const relay = createCrwRelay(createMemoryRelayStore(), fetcher);
    const first = await relay(new Request(`${app}/api/crw?lat=18.4655&lon=-66.1057`));
    const body = await first.json();
    expect(first.status).toBe(200);
    expect(body.station.id).toBe("puerto_rico");
    expect(body.series.at(-1).dhw).toBeCloseTo(13.7429, 4);
    expect(body.coralTemp.sst).toBeCloseTo(29.02, 2);
    expect(body.coralTemp.datasetId).toBe("noaacrwsstDaily");
    expect(body.scientificLimit).toEqual(SCIENTIFIC_LIMIT);
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual([crwStationFileUrl("puerto_rico"), coralTempLatestUrl("puerto_rico")]);
    expect(urls.join(" ")).not.toContain("18.4655");
    expect(
      urls.every((url) =>
        ["coralreefwatch.noaa.gov", "coastwatch.noaa.gov"].includes(new URL(url).hostname),
      ),
    ).toBe(true);
    await relay(new Request(`${app}/api/crw?lat=18.4&lon=-66.2`));
    expect(fetcher).toHaveBeenCalledTimes(2);
    const outsideFetcher = vi.fn<typeof fetch>();
    const outside = await createCrwRelay(
      createMemoryRelayStore(),
      outsideFetcher,
    )(new Request(`${app}/api/crw?lat=40.54&lon=-74.13`));
    expect(outside.status).toBe(200);
    expect((await outside.json()).reason).toBe("outside-coverage");
    expect(outsideFetcher).not.toHaveBeenCalled();
  });

  it("keeps a valid virtual station when CoralTemp fails and does not cache a parse failure", async () => {
    const fetcher = crwFetcher("crw-usvi.txt", "crw-coraltemp-usvi.txt", 500);
    const body = await (
      await createCrwRelay(
        createMemoryRelayStore(),
        fetcher,
      )(new Request(`${app}/api/crw?station=usvi`))
    ).json();
    expect(body.available).toBe(true);
    expect(body.station.id).toBe("usvi");
    expect(body.coralTemp.sst).toBeNull();
    expect(body.coralTemp.reason).toBe("UPSTREAM_OUTAGE");
    const store = createMemoryRelayStore();
    const set = vi.spyOn(store, "set");
    const broken = vi.fn<typeof fetch>(
      async (input) =>
        new Response(String(input).includes("coastwatch") ? "" : "garbage", { status: 200 }),
    );
    const failed = await createCrwRelay(
      store,
      broken,
    )(new Request(`${app}/api/crw?station=puerto_rico`));
    expect((await failed.json()).error.code).toBe("PARSE_FAILURE");
    expect(set).not.toHaveBeenCalled();
  });

  it("times out at 8 seconds", async () => {
    vi.useFakeTimers();
    try {
      const fetcher: typeof fetch = async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const pending = createCrwRelay(
        createMemoryRelayStore(),
        fetcher,
      )(new Request(`${app}/api/crw?station=puerto_rico`));
      await vi.advanceTimersByTimeAsync(CRW_TIMEOUT_MS);
      expect((await (await pending).json()).error.code).toBe("TIMEOUT");
      expect(CRW_TIMEOUT_MS).toBe(8000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers the Hobday worker message with the same analysis", async () => {
    const posted: unknown[] = [];
    await import("../bi/workers/hobday.worker.ts");
    const handler = globalThis.onmessage;
    const original = globalThis.postMessage.bind(globalThis);
    Object.defineProperty(globalThis, "postMessage", {
      configurable: true,
      writable: true,
      value: (message: unknown) => {
        posted.push(message);
      },
    });
    try {
      if (handler)
        handler.call(window, {
          data: { stationId: null, rows: [], coralTemp: null, mmm: null, fetchedAt: null },
        } as MessageEvent);
      expect(posted[0]).toMatchObject({ ok: true });
      const message = posted[0] as { result?: { facts?: { factId: string }[] } };
      expect(message.result?.facts?.some((fact) => fact.factId === M3_FACT_IDS.dhw)).toBe(true);
    } finally {
      globalThis.postMessage = original;
      globalThis.onmessage = null;
    }
  });
});

function roadTownRows(lastHotspot = 0.8, baa = 1): CrwRow[] {
  // 90 consecutive days ending 2026-12-07. In the 84-day window ending on the last day,
  // 59 days at 1.7 °C give 100.3 / 7 = 14.3286 °C-weeks; the last 7 days stay below 1 °C.
  const start = Date.UTC(2026, 8, 9);
  return Array.from({ length: 90 }, (_, index) => {
    const hotspot = index >= 83 ? (index === 89 ? lastHotspot : 0.8) : index >= 24 ? 1.7 : 0.5;
    return {
      date: new Date(start + index * 86_400_000).toISOString().slice(0, 10),
      sstMin: 28.9,
      sstMax: 29.4,
      sst90: 29.3,
      ssta90: 1.9,
      hotspot,
      dhw: index === 89 ? 14.3286 : null,
      baa: index === 89 ? baa : null,
      nulls: [],
    };
  });
}

describe("NOAA CRW v3.1 bleaching alert levels", () => {
  it("classifies the DHW boundaries only when HotSpot is at least 1 °C", () => {
    const cases: [number, string][] = [
      [0.5, "bleaching-warning"],
      [3.99, "bleaching-warning"],
      [4, "alert-level-1"],
      [7.99, "alert-level-1"],
      [8, "alert-level-2"],
      [11.99, "alert-level-2"],
      [12, "alert-level-3"],
      [14.33, "alert-level-3"],
      [15.99, "alert-level-3"],
      [16, "alert-level-4"],
      [19.99, "alert-level-4"],
      [20, "alert-level-5"],
      [31, "alert-level-5"],
    ];
    for (const [dhw, level] of cases) expect(dhwAlert(dhw, 1)).toBe(level);
    // (sum / 7) float noise must not drop a value that is really 4 °C-weeks.
    expect(dhwAlert(27.999999999999996 / 7, 1.2)).toBe("alert-level-1");
  });

  it("uses HotSpot for No Stress and Watch, whatever the DHW", () => {
    expect(dhwAlert(14.33, 0)).toBe("no-stress");
    expect(dhwAlert(14.33, -0.3)).toBe("no-stress");
    expect(dhwAlert(14.33, 0.5)).toBe("bleaching-watch");
    expect(dhwAlert(null, 0.5)).toBe("bleaching-watch");
    expect(dhwAlert(14.33, 0.99)).toBe("bleaching-watch");
    expect(dhwAlert(14.33, 1)).toBe("alert-level-3");
    expect(dhwAlert(null, 1)).toBeNull();
    expect(dhwAlert(14.33, null)).toBeNull();
  });

  it("names every published BAA code 0-7 and rejects anything else", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((code) => crwBaaLevel(code))).toEqual([
      "no-stress",
      "bleaching-watch",
      "bleaching-warning",
      "alert-level-1",
      "alert-level-2",
      "alert-level-3",
      "alert-level-4",
      "alert-level-5",
    ]);
    expect(CRW_BAA_LEVELS).toHaveLength(8);
    for (const code of [8, -1, 1.5, null, undefined]) expect(crwBaaLevel(code)).toBeNull();
  });

  it("rounds displayed numbers to 2 decimals in EN and FR", () => {
    expect(formatM3Number(14.328571428571427, "en")).toBe("14.33");
    expect(formatM3Number(14.3286, "en")).toBe("14.33");
    expect(formatM3Number(14.328571428571427, "fr")).toBe("14,33");
    expect(formatM3Number(0.5, "en")).toBe("0.5");
    expect(formatM3Number(29, "fr")).toBe("29");
  });

  it("never rounds a displayed value up onto a level boundary", () => {
    expect(formatM3Number(3.996, "en")).toBe("4");
    expect(formatM3Number(3.996, "en", DHW_DISPLAY_THRESHOLDS)).toBe("3.99");
    expect(formatM3Number(7.999, "fr", DHW_DISPLAY_THRESHOLDS)).toBe("7,99");
    expect(formatM3Number(19.995, "en", DHW_DISPLAY_THRESHOLDS)).toBe("19.99");
    expect(formatM3Number(4.004, "en", DHW_DISPLAY_THRESHOLDS)).toBe("4");
    expect(formatM3Number(14.3286, "en", DHW_DISPLAY_THRESHOLDS)).toBe("14.33");
    expect(formatM3Number(0.996, "en", HOTSPOT_DISPLAY_THRESHOLDS)).toBe("0.99");
    expect(formatM3Number(1.004, "en", HOTSPOT_DISPLAY_THRESHOLDS)).toBe("1");
  });

  it("Road Town: recomputed 14.33 °C-weeks with HotSpot below 1 is Watch, as NOAA published", () => {
    const rows = roadTownRows();
    const analysis = buildM3Analysis({
      stationId: "usvi",
      rows,
      coralTemp: null,
      mmm: null,
      fetchedAt: null,
    });
    expect(analysis.dhw?.recomputed).toBeCloseTo(14.328571428571427, 12);
    expect(analysis.dhw?.published).toBe(14.3286);
    expect(analysis.dhw?.date).toBe("2026-12-07");
    expect(analysis.dhw?.publishedBaa).toBe(1);
    expect(analysis.dhw?.publishedBaaLevel).toBe("bleaching-watch");
    expect(analysis.dhw?.alert).toBe("bleaching-watch");
    // Watch depends on HotSpot only; DHW is not part of the decision below 1 °C.
    expect(analysis.dhw?.alertSource).toBe("hotspot");
    // Raw values stay untouched in facts and exports.
    const dhwFact = analysis.facts.find((fact) => fact.factId === M3_FACT_IDS.dhwRecomputed);
    expect(dhwFact?.value).toBe(analysis.dhw?.recomputed);
    expect(m3FactToLedger(dhwFact!).value).toBe(analysis.dhw?.recomputed);
    expect(buildCrwCsv(rows)).toContain(`14.3286,${String(analysis.dhw?.recomputed)},1`);
  });

  it("Road Town: the same DHW with HotSpot of at least 1 °C is Alert Level 3", () => {
    const analysis = buildM3Analysis({
      stationId: "usvi",
      rows: roadTownRows(1.2, 5),
      coralTemp: null,
      mmm: null,
      fetchedAt: null,
    });
    expect(analysis.dhw?.recomputed).toBeCloseTo((100.3 + 1.2) / 7, 10);
    expect(analysis.dhw?.alert).toBe("alert-level-3");
    expect(analysis.dhw?.alertSource).toBe("recomputed");
    expect(analysis.dhw?.publishedBaaLevel).toBe("alert-level-3");
  });

  it("labels a level from HotSpot alone when a short series has no DHW", () => {
    const analysis = buildM3Analysis({
      stationId: null,
      rows: roadTownRows().slice(-10),
      coralTemp: null,
      mmm: null,
      fetchedAt: null,
    });
    expect(analysis.dhw?.recomputed).toBeNull();
    expect(analysis.dhw?.alert).toBe("bleaching-watch");
    expect(analysis.dhw?.alertSource).toBe("hotspot");
  });

  it("matches the BAA codes NOAA published in the fixture files", () => {
    for (const [name, code, level] of [
      ["crw-puerto-rico.txt", 1, "bleaching-watch"],
      ["crw-usvi.txt", 6, "alert-level-4"],
    ] as const) {
      const parsed = parseCrwText(read(name));
      const analysis = buildM3Analysis({
        stationId: null,
        rows: parsed.rows,
        coralTemp: null,
        mmm: null,
        fetchedAt: null,
      });
      expect(analysis.dhw?.publishedBaa).toBe(code);
      expect(analysis.dhw?.publishedBaaLevel).toBe(level);
      expect(analysis.dhw?.alert).toBe(level);
    }
  });

  it("falls back to the published DHW only when no 84-day window exists", () => {
    const rows = roadTownRows(1.2, 5).slice(-10);
    rows.forEach((row, index) => (row.dhw = 14 + index * 0.05));
    const analysis = buildM3Analysis({
      stationId: null,
      rows,
      coralTemp: null,
      mmm: null,
      fetchedAt: null,
    });
    expect(analysis.dhw?.recomputed).toBeNull();
    expect(analysis.dhw?.alertSource).toBe("published");
    expect(analysis.dhw?.alert).toBe("alert-level-3");
  });
});
