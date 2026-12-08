import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import {
  createBulletinsRelay,
  createDartRelay,
  createNeamRelay,
  LIVE_ORIGINS,
  PARTNER_UA,
} from "./tsunami-live-relays.server";
import {
  nearestDart,
  parseActiveStations,
  parseAtomLatest,
  parseCap,
  parseDartFile,
  NEAMTHM18_ATTRIBUTION,
} from "./tsunami-live";
import { haversineKm } from "./tsunami-physics";

const app = "https://app.test";
const read = (n: string) => readFileSync(`src/lib/fixtures/${n}`, "utf8");
const NOW = Date.parse("2026-12-03T23:10:00Z");
const SJ = { lat: 18.4655, lon: -66.1057 };
type Route = (url: string) => Response | Promise<Response>;
const fetcherFor = (route: Route) =>
  vi.fn(async (u: RequestInfo | URL) => route(String(u))) as unknown as typeof fetch &
    ReturnType<typeof vi.fn>;
const calls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => String(c[0]));

export function bulletinRoute(opts: { nws?: string; failNtwc?: boolean } = {}): Route {
  return (url) => {
    if (opts.failNtwc && url.includes("/PAAQ")) return new Response("down", { status: 500 });
    if (url.endsWith("/events/xml/PAAQAtom.xml"))
      return new Response(read("tsunami-gov-PAAQAtom.xml"));
    if (url.endsWith("/events/xml/PHEBAtom.xml"))
      return new Response(read("tsunami-gov-PHEBAtom.xml"));
    if (url.endsWith("/events/xml/PAAQCAP.xml"))
      return new Response(read("tsunami-gov-PAAQCAP.xml"));
    if (url.endsWith("/events/xml/PHEBCAP.xml"))
      return new Response(read("tsunami-gov-PHEBCAP.xml"));
    if (url.startsWith("https://api.weather.gov/alerts/active"))
      return new Response(opts.nws ?? read("nws-alerts-active-tsunami-empty.json"));
    return new Response("nope", { status: 404 });
  };
}

describe("tsunami.gov and NWS parsing", () => {
  it("reads the latest NTWC Atom entry and CAP fields verbatim", () => {
    const atom = parseAtomLatest(read("tsunami-gov-PAAQAtom.xml"))!;
    expect(atom.title).toBe("110 miles NW of San Diego, California");
    expect(atom.updated).toBe("2026-12-03T20:11:49.000Z");
    expect(atom.category).toBe("Information");
    expect(atom.bulletinUrl).toBe(
      "https://www.tsunami.gov/events/PAAQ/2026/12/03/tphjtp/1/WEAK53/WEAK53.txt",
    );
    expect(atom.capUrl).toBe(
      "https://www.tsunami.gov/events/PAAQ/2026/12/03/tphjtp/1/WEAK53/PAAQCAP.xml",
    );
    expect([atom.lat, atom.lon]).toEqual([33.8, -118.5]);
    const cap = parseCap(read("tsunami-gov-PAAQCAP.xml"));
    expect(cap).toMatchObject({
      identifier: "PAAQ-1-tphjtp",
      status: "Actual",
      msgType: "Alert",
      event: "Tsunami Information",
      severity: "Minor",
      urgency: "Unknown",
      certainty: "Unlikely",
      headline: "This is a Tsunami Information Statement.",
    });
    expect(cap.web).toBe(
      "http://www.tsunami.gov/events/PAAQ/2026/12/03/tphjtp/1/WEAK53/WEAK53.txt",
    );
  });
  it("quiet day: no threat, both centres ok, NWS empty, UA sent", async () => {
    const f = fetcherFor(bulletinRoute());
    const r = await createBulletinsRelay(
      createMemoryRelayStore(),
      f,
      () => NOW,
    )(new Request(`${app}/api/tsunami-bulletins`));
    const d = await r.json();
    expect(r.status).toBe(200);
    expect(d.activeThreat).toBe(false);
    expect(d.centres.map((c: { id: string; status: string }) => `${c.id}:${c.status}`)).toEqual([
      "NTWC:ok",
      "PTWC:ok",
    ]);
    expect(d.nws).toMatchObject({ status: "ok", alerts: [] });
    expect(d.cache.ttlSeconds).toBe(60);
    for (const [, init] of f.mock.calls) {
      expect(new Headers((init as RequestInit).headers).get("User-Agent")).toBe(PARTNER_UA);
      expect((init as RequestInit).redirect).toBe("manual");
    }
    expect(calls(f).find((u) => u.includes("weather.gov"))).toBe(
      "https://api.weather.gov/alerts/active?event=Tsunami%20Warning%2CTsunami%20Advisory%2CTsunami%20Watch%2CTsunami%20Statement",
    );
  });
  it("a real (historical) NWS warning fed as active sets activeThreat and keeps fields verbatim", async () => {
    const raw = JSON.parse(read("nws-alerts-tsunami-warning-2026-11-29.json"));
    const r = await createBulletinsRelay(
      createMemoryRelayStore(),
      fetcherFor(bulletinRoute({ nws: JSON.stringify(raw) })),
      () => NOW,
    )(new Request(`${app}/api/tsunami-bulletins`));
    const d = await r.json();
    expect(d.activeThreat).toBe(true);
    expect(d.nws.alerts[0]).toMatchObject({
      event: raw.features[0].properties.event,
      areaDesc: raw.features[0].properties.areaDesc,
      sent: raw.features[0].properties.sent,
    });
  });
  it("NTWC outage is reported per source without hiding PTWC or NWS", async () => {
    const d = await (
      await createBulletinsRelay(
        createMemoryRelayStore(),
        fetcherFor(bulletinRoute({ failNtwc: true })),
        () => NOW,
      )(new Request(`${app}/api/tsunami-bulletins`))
    ).json();
    expect(d.centres[0]).toMatchObject({ id: "NTWC", status: "error", error: "UPSTREAM_OUTAGE" });
    expect(d.centres[1].status).toBe("ok");
    expect(d.nws.status).toBe("ok");
  });
});

describe("NDBC DART", () => {
  const stations = parseActiveStations(read("ndbc-activestations-dart.xml"));
  it('keeps only type="dart" stations with valid ids', () => {
    const lines = read("ndbc-activestations-dart.xml").match(/<station\b[^>]*type="dart"[^>]*>/g)!;
    expect(stations).toHaveLength(lines.length);
    expect(stations.every((s) => /^\d{5,7}$/.test(s.id))).toBe(true);
  });
  it("nearest realtime stations to San Juan follow computed great-circle distance", () => {
    const expected = stations
      .filter((s) => s.realtime)
      .map((s) => ({ id: s.id, d: haversineKm(SJ.lat, SJ.lon, s.lat, s.lon) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map((s) => s.id);
    expect(nearestDart(stations, SJ.lat, SJ.lon, 3).map((s) => s.id)).toEqual(expected);
  });
  it("parses the latest record, standard mode and a 24 h series; flags staleness", () => {
    const text = read("ndbc-41421.dart"),
      first = text
        .split("\n")
        .find((l) => l && !l.startsWith("#"))!
        .trim()
        .split(/\s+/);
    const s = parseDartFile(text, NOW);
    expect(s.latest!.heightM).toBe(Number(first[7]));
    expect(s.latest!.time).toBe(
      new Date(
        Date.UTC(+first[0]!, +first[1]! - 1, +first[2]!, +first[3]!, +first[4]!, +first[5]!),
      ).toISOString(),
    );
    expect(s.mode).toBe("standard");
    expect(s.series24h.length).toBeGreaterThan(0);
    expect(s.stale).toBe(false);
    expect(parseDartFile(text, NOW + 48 * 3600000).stale).toBe(true);
  });
  it("detects event mode when a recent record has T = 2", () => {
    // Test construct: the real file with its newest record's T column switched to 2.
    const text = read("ndbc-42407.dart").replace(/^(\d{4} \d\d \d\d \d\d \d\d \d\d) 1 /m, "$1 2 ");
    expect(parseDartFile(text, NOW).mode).toBe("event");
  });
  it("relay: nearest stations, realtime file, 404 -> no-realtime-file", async () => {
    const near = nearestDart(stations, SJ.lat, SJ.lon, 3).map((s) => s.id);
    const f = fetcherFor((u) => {
      if (u.endsWith("/activestations.xml"))
        return new Response(read("ndbc-activestations-dart.xml"));
      if (u.endsWith(`/${near[0]}.dart`)) return new Response(read("ndbc-41421.dart"));
      return new Response(read("ndbc-41424-404.txt"), { status: 404 });
    });
    const d = await (
      await createDartRelay(
        createMemoryRelayStore(),
        f,
        () => NOW,
      )(new Request(`${app}/api/dart-buoys?lat=${SJ.lat}&lon=${SJ.lon}`))
    ).json();
    expect(d.stations.map((s: { id: string }) => s.id)).toEqual(near);
    expect(d.stations[0].status).toBe("ok");
    expect(d.stations[1].status).toBe("no-realtime-file");
    expect(d.stations[0].page).toBe(
      `https://www.ndbc.noaa.gov/station_page.php?station=${near[0]}`,
    );
  });
});

describe("NEAMTHM18", () => {
  const relay = (f: typeof fetch) => createNeamRelay(createMemoryRelayStore(), f, () => NOW);
  it.each([
    ["marseille", 43.2965, 5.3698],
    ["lisbon", 38.7, -9.14],
  ])("%s: nearest POI values read back exactly, -9.9 -> null", async (name, lat, lon) => {
    const raw = JSON.parse(read(`neamthm18-${name}.json`));
    const f = fetcherFor(() => new Response(JSON.stringify(raw)));
    const d = await (
      await relay(f)(new Request(`${app}/api/neamthm18?lat=${lat}&lon=${lon}`))
    ).json();
    const best = raw.features
      .map((x: { properties: Record<string, number> }) => x.properties)
      .sort(
        (a: Record<string, number>, b: Record<string, number>) =>
          haversineKm(lat, lon, a["lat"]!, a["lon"]!) - haversineKm(lat, lon, b["lat"]!, b["lon"]!),
      )[0];
    expect(d.status).toBe("ok");
    expect(d.poi.poi).toBe(best.poi);
    const v = (k: string) => (best[k] === -9.9 ? null : best[k]);
    expect(d.poi.table.map((r: { meanM: number | null }) => r.meanM)).toEqual([
      v("p1e_01avg"),
      v("p5e_02avg"),
      v("p2e_02avg"),
      v("p1e_02avg"),
      v("p5e_03avg"),
      v("p2e_03avg"),
      v("p1e_03avg"),
    ]);
    expect(d.poi.table.map((r: { p84M: number | null }) => r.p84M)).toEqual([
      v("p1e_01p84"),
      v("p5e_02p84"),
      v("p2e_02p84"),
      v("p1e_02p84"),
      v("p5e_03p84"),
      v("p2e_03p84"),
      v("p1e_03p84"),
    ]);
    expect(d.poi.table.map((r: { arpYears: number }) => r.arpYears)).toEqual([
      475, 975, 2475, 4975, 9975, 24975, 49975,
    ]);
    expect(d.attribution).toBe(NEAMTHM18_ATTRIBUTION);
    const url = new URL(calls(f)[0]!);
    expect(url.origin).toBe("https://services.tsunamidata.org");
    expect(url.searchParams.get("bbox")).toBe(
      [lon - 0.5, lat - 0.5, lon + 0.5, lat + 0.5].map((x) => Math.round(x * 1e3) / 1e3).join(","),
    );
  });
  it("empty WFS answer -> no-poi", async () => {
    const d = await (
      await relay(fetcherFor(() => new Response(read("neamthm18-sanjuan-empty.json"))))(
        new Request(`${app}/api/neamthm18?lat=40&lon=10`),
      )
    ).json();
    expect(d.status).toBe("no-poi");
  });
  it("San Juan is out of coverage without any fetch", async () => {
    const f = fetcherFor(() => new Response("x"));
    const d = await (
      await relay(f)(new Request(`${app}/api/neamthm18?lat=${SJ.lat}&lon=${SJ.lon}`))
    ).json();
    expect(d.status).toBe("out-of-coverage");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("live relay allowlist", () => {
  const all = () => {
    const f = fetcherFor((u) => {
      if (u.includes("ndbc"))
        return u.endsWith(".xml")
          ? new Response(read("ndbc-activestations-dart.xml"))
          : new Response(read("ndbc-41421.dart"));
      if (u.includes("tsunamidata")) return new Response(read("neamthm18-lisbon.json"));
      return bulletinRoute()(u);
    });
    return {
      f,
      b: createBulletinsRelay(createMemoryRelayStore(), f, () => NOW),
      d: createDartRelay(createMemoryRelayStore(), f, () => NOW),
      n: createNeamRelay(createMemoryRelayStore(), f, () => NOW),
    };
  };
  it("only fetches the four fixed origins", async () => {
    const { f, b, d, n } = all();
    await b(new Request(`${app}/api/tsunami-bulletins`));
    await d(new Request(`${app}/api/dart-buoys?lat=18.4&lon=-66.1&n=5`));
    await n(new Request(`${app}/api/neamthm18?lat=38.7&lon=-9.14`));
    expect(calls(f).length).toBeGreaterThan(0);
    for (const u of calls(f))
      expect(LIVE_ORIGINS as readonly string[]).toContain(new URL(u).origin);
  });
  it.each([
    ["b", "/api/tsunami-bulletins?x=1"],
    ["d", "/api/dart-buoys?lat=91&lon=0"],
    ["d", "/api/dart-buoys?lat=1&lon=1&n=6"],
    ["d", "/api/dart-buoys?lat=1"],
    ["n", "/api/neamthm18?lat=abc&lon=1"],
    ["n", "/api/neamthm18?lat=1&lon=1&url=https://evil.test"],
  ])("%s %s -> 400 before fetch", async (k, path) => {
    const r = all(),
      relay = r[k as "b" | "d" | "n"];
    expect((await relay(new Request(`${app}${path}`))).status).toBe(400);
    expect(r.f).not.toHaveBeenCalled();
  });
  it("non-GET -> 405", async () => {
    const { b, d, n, f } = all();
    for (const [relay, path] of [
      [b, "/api/tsunami-bulletins"],
      [d, "/api/dart-buoys?lat=1&lon=1"],
      [n, "/api/neamthm18?lat=40&lon=10"],
    ] as const)
      expect((await relay(new Request(`${app}${path}`, { method: "POST" }))).status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });
  it("redirects are not followed and upstream 500 is a typed error per source", async () => {
    const redirect = fetcherFor(
      () => new Response(null, { status: 302, headers: { Location: "https://evil.test" } }),
    );
    const n = await createNeamRelay(
      createMemoryRelayStore(),
      redirect,
      () => NOW,
    )(new Request(`${app}/api/neamthm18?lat=40&lon=10`));
    expect(n.status).toBe(502);
    expect((await n.json()).error.code).toBe("UPSTREAM_REDIRECT");
    const down = fetcherFor(() => new Response("x", { status: 500 }));
    const b = await createBulletinsRelay(
      createMemoryRelayStore(),
      down,
      () => NOW,
    )(new Request(`${app}/api/tsunami-bulletins`));
    expect(b.status).toBe(502);
    expect((await b.json()).error.code).toBe("UPSTREAM_OUTAGE");
    const d = await (
      await createDartRelay(
        createMemoryRelayStore(),
        fetcherFor((u) =>
          u.endsWith(".xml")
            ? new Response(read("ndbc-activestations-dart.xml"))
            : new Response("x", { status: 500 }),
        ),
        () => NOW,
      )(new Request(`${app}/api/dart-buoys?lat=18&lon=-66`))
    ).json();
    expect(
      d.stations.every(
        (s: { status: string; error: string }) =>
          s.status === "error" && s.error === "UPSTREAM_OUTAGE",
      ),
    ).toBe(true);
  });
});
