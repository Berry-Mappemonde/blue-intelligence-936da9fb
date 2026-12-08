import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createMemoryRelayStore } from "./relay-store";
import { createGnssRelay, createQuakeRelay, createStationRelay } from "./geo-relays.server";
import {
  parseFdsnStationText,
  parseGnssSites,
  parseGeoCsvPositions,
  parseQuakes,
  verticalVelocity,
  gnssSitesCacheKey,
  normalizeGnssRequest,
  normalizeQuakeRequest,
  normalizeStationRequest,
  haversineKm,
} from "./geo-seismic";

const fx = (n: string) => readFileSync(`src/lib/fixtures/${n}`, "utf8");
const SJ = { lat: 18.458, lon: -66.095 },
  STX = { lat: 17.75, lon: -64.7 },
  NYC = { lat: 40.544, lon: -74.133 };
const app = "https://app.test";
const text =
  (body: string, status = 200) =>
  async () =>
    new Response(body, { status });
const GNSS = { lat: 17.75, lon: -64.7 };
const gnssPosition = (site: string) =>
  `${app}/api/gnss-relay?site=${site}&lat=${GNSS.lat}&lon=${GNSS.lon}`;
async function allowGnss(store: ReturnType<typeof createMemoryRelayStore>, ids: string[]) {
  await store.set(gnssSitesCacheKey(GNSS.lat, GNSS.lon), {
    text: JSON.stringify({ kind: "sites", sites: ids.map((id) => ({ id })) }),
    status: 200,
    headers: [["Content-Type", "application/json"]],
    expires: Date.now() + 86_400_000,
  });
}

describe("EarthScope FDSN station parsing (recorded live fixtures)", () => {
  it("San Juan: rows sorted by distance, within 100 km, capped at 25", () => {
    const r = parseFdsnStationText(fx("earthscope-stations-sanjuan.txt"), SJ.lat, SJ.lon);
    expect(r.stations.length).toBeLessThanOrEqual(25);
    expect(r.stations.length).toBeGreaterThan(0);
    for (let i = 1; i < r.stations.length; i++)
      expect(r.stations[i]!.distanceKm).toBeGreaterThanOrEqual(r.stations[i - 1]!.distanceKm);
    expect(r.stations.every((s) => s.distanceKm <= 100 && s.network && s.station)).toBe(true);
  });
  it("open or future end time is operating", () => {
    const r = parseFdsnStationText(
      "#Network | Station | Latitude | Longitude | Elevation | SiteName | StartTime | EndTime\nPR|AAA|18.4|-66.1|10|X|2000-01-01T00:00:00|\nPR|BBB|18.4|-66.1|10|Y|2000-01-01T00:00:00|2001-01-01T00:00:00",
      18.4,
      -66.1,
      Date.parse("2026-01-01"),
    );
    expect(r.stations.map((s) => [s.station, s.operating])).toEqual([
      ["AAA", true],
      ["BBB", false],
    ]);
  });
  it("St. Croix and NYC fixtures parse", () => {
    expect(
      parseFdsnStationText(fx("earthscope-stations-stcroix.txt"), STX.lat, STX.lon).stations.length,
    ).toBeGreaterThan(0);
    expect(
      parseFdsnStationText(fx("earthscope-stations-nyc.txt"), NYC.lat, NYC.lon).stations.length,
    ).toBeGreaterThan(0);
  });
  it("drops synthetic SY stations from the recorded fixtures before counting", () => {
    for (const [file, at] of [
      ["earthscope-stations-sanjuan.txt", SJ],
      ["earthscope-stations-stcroix.txt", STX],
      ["earthscope-stations-nyc.txt", NYC],
    ] as const) {
      const raw = fx(file);
      expect(
        raw.split("\n").some((l) => l.startsWith("SY|")),
        file,
      ).toBe(true);
      const r = parseFdsnStationText(raw, at.lat, at.lon);
      expect(
        r.stations.some((s) => s.network === "SY" || /synthetic/i.test(s.name)),
        file,
      ).toBe(false);
      expect(
        r.stations.some((s) => s.start?.startsWith("1900-01-01")),
        file,
      ).toBe(false);
    }
  });
  it("drops a station named synthetic on any network, and keeps real ones", () => {
    const r = parseFdsnStationText(
      "#Network | Station | Latitude | Longitude | Elevation | SiteName | StartTime | EndTime\nSY|AAA|18.4|-66.1|10|AAA synthetic|1900-01-01T00:00:00|\nXX|BBB|18.4|-66.1|10|BBB Synthetic|1900-01-01T00:00:00|\nPR|CCC|18.4|-66.1|10|Synthesis Hill|2000-01-01T00:00:00|",
      18.4,
      -66.1,
    );
    expect(r.stations.map((s) => s.station)).toEqual(["CCC"]);
    expect(r.total).toBe(1);
  });
  it("rejects non-FDSN text", () => expect(() => parseFdsnStationText("<html>", 0, 0)).toThrow());
});

describe("GNSS metadata and vertical velocity", () => {
  it("dedupes sessions into sites; St. Croix includes CRO1", () => {
    const r = parseGnssSites(fx("gnss-sites-stcroix.csv"), STX.lat, STX.lon);
    expect(r.sites.map((s) => s.id)).toContain("CRO1");
    expect(new Set(r.sites.map((s) => s.id)).size).toBe(r.sites.length);
  });
  it("CRO1 slope equals an independent recomputation from the fixture", () => {
    const raw = fx("gnss-position-CRO1.csv");
    const { frame, epochs } = parseGeoCsvPositions(raw);
    expect(frame).toBe("NAM14");
    const v = verticalVelocity(epochs);
    // Independent recomputation: normal equations on raw rows (years since 1970, Up in mm).
    const rows = raw
      .split("\n")
      .filter((l) => /^\d{4}-/.test(l))
      .map((l) => l.split(","))
      .filter((p) => p[3]!.trim() !== "NULL");
    const x = rows.map((p) => Date.parse(p[0]!) / 864e5 / 365.25),
      y = rows.map((p) => Number(p[3]) * 1000);
    const n = x.length,
      sx = x.reduce((a, b) => a + b, 0),
      sy = y.reduce((a, b) => a + b, 0);
    const sxx = x.reduce((a, b) => a + b * b, 0),
      sxy = x.reduce((a, b, i) => a + b * y[i]!, 0);
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    expect(v.epochs).toBe(n);
    expect(v.velocity).not.toBeNull();
    expect(v.velocity!.mmPerYr).toBeCloseTo(slope, 6);
    expect(v.velocity!.ci95MmPerYr[0]).toBeLessThan(v.velocity!.mmPerYr);
    expect(v.spanYears).toBeGreaterThanOrEqual(3);
  });
  it.each(["gnss-position-ECRG.csv", "gnss-position-SKIG.csv"])(
    "%s (<3 years) gives metadata only with a reason",
    (f) => {
      const v = verticalVelocity(parseGeoCsvPositions(fx(f)).epochs);
      expect(v.velocity).toBeNull();
      expect(v.reason).toBe("SPAN_UNDER_3_YEARS");
    },
  );
  it("NULL rows are skipped rather than read as zero", () => {
    const { epochs } = parseGeoCsvPositions(fx("gnss-position-SKIG.csv"));
    expect(epochs.every((e) => Number.isFinite(e.up))).toBe(true);
  });
  it("enough span but too few epochs gives no velocity", () => {
    const v = verticalVelocity([
      { t: 0, up: 0 },
      { t: 4 * 365.25 * 864e5, up: 0.01 },
    ]);
    expect(v.reason).toBe("TOO_FEW_EPOCHS");
  });
  it("NYC area: only sites within 100 km", () => {
    const r = parseGnssSites(fx("gnss-sites-nyc.csv"), NYC.lat, NYC.lon);
    expect(r.sites.every((s) => s.distanceKm <= 100)).toBe(true);
  });
});

describe("USGS earthquakes", () => {
  it("San Juan 30-day fixture maps time/mag/place/depth/event url", () => {
    const q = parseQuakes(JSON.parse(fx("usgs-quakes-sanjuan-30d.json")));
    expect(q.length).toBeGreaterThan(0);
    expect(
      q.every(
        (e) =>
          e.url.startsWith("https://earthquake.usgs.gov/earthquakes/eventpage/") &&
          e.magnitude >= 2.5 &&
          e.time.endsWith("Z"),
      ),
    ).toBe(true);
  });
  it("NYC 365-day fixture is an honest empty result", () =>
    expect(parseQuakes(JSON.parse(fx("usgs-quakes-nyc-365d.json")))).toEqual([]));
  it("rejects malformed collections", () =>
    expect(() => parseQuakes({ type: "Feature" })).toThrow());
});

describe("request validation without upstream fetch", () => {
  it.each([
    `${app}/api/earthscope-stations?lat=91&lon=0`,
    `${app}/api/earthscope-stations?lat=1&lon=0&radiuskm=101`,
    `${app}/api/earthscope-stations?lat=1&lon=0&url=x`,
    `${app}/api/gnss-relay?site=CRO`,
    `${app}/api/gnss-relay?site=../x`,
    `${app}/api/gnss-relay?site=CRO1`,
    `${app}/api/gnss-relay?site=CRO1&lat=1`,
    `${app}/api/gnss-relay?lat=1&lon=1&lat=2`,
    `${app}/api/usgs-quakes?lat=1&lon=1&radiuskm=151`,
    `${app}/api/usgs-quakes?lat=1&lon=1&days=7`,
    `${app}/api/usgs-quakes?lat=x&lon=1`,
  ])("rejects %s", async (url) => {
    const f = vi.fn();
    const relay = url.includes("stations")
      ? createStationRelay(createMemoryRelayStore(), f)
      : url.includes("gnss")
        ? createGnssRelay(createMemoryRelayStore(), f)
        : createQuakeRelay(createMemoryRelayStore(), f);
    const r = await relay(new Request(url));
    expect(r.status).toBe(400);
    expect((await r.json()).error.code).toBe("INVALID_INPUT");
    expect(f).not.toHaveBeenCalled();
  });
  it.each(["POST", "PUT", "DELETE", "HEAD"])("rejects %s", async (method) => {
    const f = vi.fn();
    const r = await createQuakeRelay(
      createMemoryRelayStore(),
      f,
    )(new Request(`${app}/api/usgs-quakes?lat=1&lon=1`, { method }));
    expect(r.status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });
  it("rejects other paths", async () => {
    const f = vi.fn();
    expect(
      (
        await createStationRelay(
          createMemoryRelayStore(),
          f,
        )(new Request(`${app}/api/other?lat=1&lon=1`))
      ).status,
    ).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });
  it("normalizes ids, radius and windows", () => {
    expect(
      normalizeGnssRequest(new Request(`${app}/api/gnss-relay?site=cro1&lat=17.7569&lon=-64.5843`)),
    ).toMatchObject({ site: "CRO1", lat: 17.757, lon: -64.584 });
    expect(
      normalizeStationRequest(
        new Request(`${app}/api/earthscope-stations?lat=18.4581&lon=-66.0951`),
      ),
    ).toMatchObject({ lat: 18.458, radiusKm: 100 });
    expect(
      normalizeQuakeRequest(new Request(`${app}/api/usgs-quakes?lat=1&lon=1&days=365`)),
    ).toMatchObject({ days: 365, radiusKm: 150 });
  });
});

describe("relay behaviour", () => {
  it("nodata=404 is a cached valid no-data state with fixed origin, GET, manual redirect and UA", async () => {
    const store = createMemoryRelayStore(),
      f = vi.fn<typeof fetch>(text("", 404));
    const relay = createStationRelay(store, f);
    const d = await (
      await relay(new Request(`${app}/api/earthscope-stations?lat=-50&lon=-120`))
    ).json();
    expect(d.stations).toEqual([]);
    expect(d.cache.hit).toBe(false);
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toMatch(
      /^https:\/\/service\.earthscope\.org\/fdsnws\/station\/1\/query\?.*nodata=404/,
    );
    expect(init).toMatchObject({ method: "GET", redirect: "manual" });
    expect(new Headers(init!.headers).get("User-Agent")).toMatch(
      /^Blue-Intelligence\/1\.0 \(read-only .*lovable\.blueintelligence\.online\)$/,
    );
    expect(
      (await (await relay(new Request(`${app}/api/earthscope-stations?lat=-50&lon=-120`))).json())
        .cache.hit,
    ).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("zero earthquakes is an explicit empty list", async () => {
    const d = await (
      await createQuakeRelay(
        createMemoryRelayStore(),
        text(fx("usgs-quakes-nyc-365d.json")),
      )(new Request(`${app}/api/usgs-quakes?lat=40.544&lon=-74.133&days=365`))
    ).json();
    expect(d.events).toEqual([]);
    expect(d.query).toMatchObject({ radiusKm: 150, days: 365, minMagnitude: 2.5 });
    expect(d.source).toMatch(/^https:\/\/earthquake\.usgs\.gov\/fdsnws\/event\/1\/query/);
  });
  it("GNSS velocity relay returns a summary, never the raw series", async () => {
    const store = createMemoryRelayStore();
    await allowGnss(store, ["CRO1"]);
    const d = await (
      await createGnssRelay(
        store,
        text(fx("gnss-position-CRO1.csv")),
      )(new Request(gnssPosition("CRO1")))
    ).json();
    expect(d).toMatchObject({
      frame: "NAM14",
      component: "Up",
      method: "linear fit, no seasonal model",
    });
    expect(JSON.stringify(d).length).toBeLessThan(3000);
  });
  it("GNSS site with no series is metadata-only", async () => {
    const store = createMemoryRelayStore();
    await allowGnss(store, ["SA22"]);
    const d = await (
      await createGnssRelay(store, text("{}", 404))(new Request(gnssPosition("SA22")))
    ).json();
    expect(d).toMatchObject({ velocity: null, reason: "NO_SERIES" });
  });
  it.each([
    [429, "RATE_LIMIT", 429],
    [503, "UPSTREAM_OUTAGE", 502],
    [301, "UPSTREAM_REDIRECT", 502],
  ] as const)("HTTP %s -> %s, not cached", async (status, code, out) => {
    const store = createMemoryRelayStore(),
      set = vi.spyOn(store, "set");
    const r = await createQuakeRelay(
      store,
      text("", status),
    )(new Request(`${app}/api/usgs-quakes?lat=1&lon=1`));
    expect(r.status).toBe(out);
    expect((await r.json()).error.code).toBe(code);
    expect(set).not.toHaveBeenCalled();
  });
  it("parse failure is typed", async () => {
    const store = createMemoryRelayStore();
    await allowGnss(store, ["CRO1"]);
    const r = await createGnssRelay(store, text("garbage"))(new Request(gnssPosition("CRO1")));
    expect((await r.json()).error.code).toBe("PARSE_FAILURE");
  });
  it("timeout is typed, not no-data", async () => {
    vi.useFakeTimers();
    try {
      const f: typeof fetch = async (_u, init) =>
        new Promise((_r, reject) =>
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      const p = createQuakeRelay(
        createMemoryRelayStore(),
        f,
      )(new Request(`${app}/api/usgs-quakes?lat=1&lon=1`));
      await vi.advanceTimersByTimeAsync(15001);
      expect((await (await p).json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
  });
  it("labeled stale fallback after expiry when upstream fails; requests coalesce", async () => {
    let time = 0,
      fail = false;
    const f = vi.fn<typeof fetch>(async () =>
      fail ? new Response("", { status: 500 }) : new Response(fx("usgs-quakes-nyc-365d.json")),
    );
    const relay = createQuakeRelay(createMemoryRelayStore(), f, () => time),
      req = () => new Request(`${app}/api/usgs-quakes?lat=1&lon=1`);
    await Promise.all([relay(req()), relay(req())]);
    expect(f).toHaveBeenCalledTimes(1);
    time = 600_001;
    fail = true;
    const d = await (await relay(req())).json();
    expect(d.cache.stale).toBe(true);
    expect(d.warning.code).toBe("UPSTREAM_OUTAGE");
  });
  it("haversine sanity", () => expect(haversineKm(0, 0, 1, 0)).toBeCloseTo(111.19, 1));
});

describe("browser never calls partners directly", () => {
  const hosts = [
    "service.earthscope.org",
    "web-services.unavco.org",
    "earthquake.usgs.gov/fdsnws",
    "api.waterdata.usgs.gov",
  ];
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory()
        ? n === "__tests__"
          ? []
          : walk(p)
        : /\.(jsx?|tsx?)$/.test(n) && !/\.test\./.test(n)
          ? [p]
          : [];
    });
  it.each(["src/bi", "src/components", "src/routes"])("%s has no partner API host", (dir) => {
    for (const file of walk(dir)) {
      const src = readFileSync(file, "utf8");
      for (const h of hosts) expect(src.includes(h), `${file} contains ${h}`).toBe(false);
    }
  });
});
