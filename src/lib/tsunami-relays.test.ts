import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { PARTNER_UA } from "./partner-relay.server";
import {
  createHazardQuakeRelay,
  createNceiTsunamiRelay,
  createQuakeDetailRelay,
} from "./tsunami-relays.server";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const nceiFixture = read("ncei-tsunamis-pr-usvi.json");
const runupFixture = read("ncei-runups-1458.json");
const hazardFixture = read("usgs-quakes-hazard-pr-usvi.json");
const detailFixture = read("usgs-quake-usc000m1w9.json");
const bbox = "minLat=14&maxLat=23&minLon=-72&maxLon=-58";
const eventUrl = `${app}/api/ncei-tsunamis?${bbox}`;
const hazardUrl = `${app}/api/usgs-quakes-hazard?${bbox}&minMag=6&start=1900-01-01`;
const detailUrl = `${app}/api/usgs-quake?eventid=usc000m1w9`;
const fetcher = (body: string, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(status === 204 ? null : body, { status }));

describe("tsunami relay parsing and fixed origins", () => {
  it("returns NCEI events, objective benchmarks, attribution, and 24 h cache metadata", async () => {
    const f = fetcher(nceiFixture);
    const response = await createNceiTsunamiRelay(
      createMemoryRelayStore(),
      f,
    )(new Request(eventUrl));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.events).toHaveLength(7);
    expect(data.benchmarks.slice(0, 2).map((event: { id: number }) => event.id)).toEqual([
      966, 1458,
    ]);
    expect(data.attribution).toBe(
      "NOAA NCEI/WDS Global Historical Tsunami Database, doi:10.7289/V5PN93H7",
    );
    expect(data.cache.ttlSeconds).toBe(86400);
    const [url, init] = f.mock.calls[0]!;
    expect(new URL(String(url)).origin).toBe("https://www.ngdc.noaa.gov");
    expect(new URL(String(url)).pathname).toBe("/hazel/hazard-service/api/v1/tsunamis/events");
    expect(init).toMatchObject({ method: "GET", redirect: "manual" });
    expect(new Headers(init?.headers).get("User-Agent")).toBe(PARTNER_UA);
  });

  it("refuses run-ups for NCEI events no place query returned, without fetching", async () => {
    const f = fetcher(runupFixture);
    const response = await createNceiTsunamiRelay(
      createMemoryRelayStore(),
      f,
    )(new Request(`${app}/api/ncei-tsunamis?runupsFor=999999`));
    expect(response.status).toBe(403);
    expect(f).not.toHaveBeenCalled();
  });

  it("returns real run-up records for the requested NCEI event", async () => {
    const f = fetcher(runupFixture);
    const store = createMemoryRelayStore();
    await store.set("ncei:known-event:v1:1458", {
      text: "1",
      status: 200,
      headers: [],
      expires: Date.now() + 60_000,
    });
    const response = await createNceiTsunamiRelay(
      store,
      f,
    )(new Request(`${app}/api/ncei-tsunamis?runupsFor=1458`));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.runups).toHaveLength(21);
    expect(
      data.runups.every((runup: { tsunamiEventId: number }) => runup.tsunamiEventId === 1458),
    ).toBe(true);
    expect(new URL(String(f.mock.calls[0]![0])).searchParams.get("tsunamiEventId")).toBe("1458");
  });

  it("follows totalPages but stops after five bounded NCEI pages", async () => {
    const original = JSON.parse(nceiFixture) as Record<string, unknown>;
    const f = vi.fn<typeof fetch>(async (input) => {
      const page = Number(new URL(String(input)).searchParams.get("page"));
      return Response.json({ ...original, page, totalPages: 7 });
    });
    const data = await (
      await createNceiTsunamiRelay(createMemoryRelayStore(), f)(new Request(eventUrl))
    ).json();
    expect(f).toHaveBeenCalledTimes(5);
    expect(data.events).toHaveLength(35);
    expect(data.totalPages).toBe(7);
    expect(data.truncated).toBe(true);
  });

  it("compacts the real USGS catalogue and preserves its source fields", async () => {
    const f = fetcher(hazardFixture);
    const response = await createHazardQuakeRelay(
      createMemoryRelayStore(),
      f,
    )(new Request(hazardUrl));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.events).toHaveLength(63);
    expect(data.events[0]).toEqual({
      id: "iscgem898498",
      time: "1946-08-04T17:51:10.320Z",
      lat: 19.124,
      lon: -69.103,
      depthKm: 15,
      mag: 7.76,
      magType: "mw",
    });
    const url = new URL(String(f.mock.calls[0]![0]));
    expect(url.origin).toBe("https://earthquake.usgs.gov");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      orderby: "time-asc",
      limit: "20000",
      maxdepth: "100",
      minmagnitude: "6",
      starttime: "1900-01-01",
    });
    expect(data.cache.ttlSeconds).toBe(86400);
  });

  it("treats USGS 204 as an empty catalogue", async () => {
    const response = await createHazardQuakeRelay(
      createMemoryRelayStore(),
      fetcher("", 204),
    )(new Request(hazardUrl));
    expect(response.status).toBe(200);
    expect((await response.json()).events).toEqual([]);
  });

  it("refuses earthquake detail for events no place query returned, without fetching", async () => {
    const f = fetcher(detailFixture);
    const response = await createQuakeDetailRelay(
      createMemoryRelayStore(),
      f,
    )(new Request(detailUrl));
    expect(response.status).toBe(403);
    expect(f).not.toHaveBeenCalled();
  });

  it("allows earthquake detail once a hazard place query returned that event", async () => {
    const shared = createMemoryRelayStore();
    await createHazardQuakeRelay(shared, fetcher(hazardFixture))(new Request(hazardUrl));
    const response = await createQuakeDetailRelay(
      shared,
      fetcher(detailFixture),
    )(new Request(detailUrl));
    expect(response.status).toBe(200);
  });

  it("extracts the first USGS moment-tensor product without raw product payloads", async () => {
    const f = fetcher(detailFixture);
    const response = await createQuakeDetailRelay(knownQuakeStore(), f)(new Request(detailUrl));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.event).toMatchObject({
      id: "usc000m1w9",
      lat: 19.0428,
      lon: -66.8096,
      depthKm: 20,
      mag: 6.4,
      magType: "mww",
    });
    expect(data.event.momentTensor).toEqual({
      source: "us",
      scalarMomentNm: 4.27e18,
      derivedDepthKm: 21.5,
      nodalPlanes: [
        { strike: 333, dip: 82, rake: 107 },
        { strike: 86, dip: 18, rake: 25 },
      ],
    });
    expect(data.cache.ttlSeconds).toBe(604800);
    expect(JSON.stringify(data).length).toBeLessThan(5000);
  });
});

describe("tsunami relay validation and failures", () => {
  const invalid = [
    `${app}/api/ncei-tsunamis`,
    `${app}/api/ncei-tsunamis?minLat=-50&maxLat=50&minLon=0&maxLon=1`,
    `${app}/api/ncei-tsunamis?minLat=2&maxLat=1&minLon=0&maxLon=1`,
    `${app}/api/ncei-tsunamis?minLat=1&maxLat=2&minLon=0&maxLon=41`,
    `${app}/api/ncei-tsunamis?runupsFor=1.5`,
    `${app}/api/ncei-tsunamis?runupsFor=abc`,
    `${app}/api/ncei-tsunamis?runupsFor=1458&minLat=1`,
    `${app}/api/usgs-quakes-hazard?${bbox}&start=1899-12-31`,
    `${app}/api/usgs-quakes-hazard?${bbox}&start=2020-02-31`,
    `${app}/api/usgs-quakes-hazard?minLat=0&maxLat=1&minLon=0`,
    `${app}/api/usgs-quake?eventid=USC000M1W9`,
    `${app}/api/usgs-quake?eventid=../../etc`,
    `${app}/api/usgs-quake?eventid=x`,
  ];
  it.each(invalid)("rejects %s before any fetch", async (url) => {
    const f = vi.fn<typeof fetch>();
    const relay = url.includes("ncei-tsunamis")
      ? createNceiTsunamiRelay(createMemoryRelayStore(), f)
      : url.includes("quakes-hazard")
        ? createHazardQuakeRelay(createMemoryRelayStore(), f)
        : createQuakeDetailRelay(createMemoryRelayStore(), f);
    const response = await relay(new Request(url));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_INPUT");
    expect(f).not.toHaveBeenCalled();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])(
    "rejects %s with 405 and no fetch",
    async (method) => {
      const f = vi.fn<typeof fetch>();
      const response = await createNceiTsunamiRelay(
        createMemoryRelayStore(),
        f,
      )(new Request(eventUrl, { method }));
      expect(response.status).toBe(405);
      expect(response.headers.get("Allow")).toBe("GET");
      expect(f).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["ncei", nceiFixture, eventUrl],
    ["hazard", hazardFixture, hazardUrl],
    ["detail", detailFixture, detailUrl],
  ] as const)("%s upstream 500 is a typed error and is not cached", async (kind, body, url) => {
    const store = kind === "detail" ? knownQuakeStore() : createMemoryRelayStore(),
      set = vi.spyOn(store, "set"),
      f = fetcher(body, 500);
    const relay =
      kind === "ncei"
        ? createNceiTsunamiRelay(store, f)
        : kind === "hazard"
          ? createHazardQuakeRelay(store, f)
          : createQuakeDetailRelay(store, f);
    const response = await relay(new Request(url));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatchObject({
      code: "UPSTREAM_OUTAGE",
      retryable: true,
    });
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    ["ncei", nceiFixture, eventUrl],
    ["hazard", hazardFixture, hazardUrl],
    ["detail", detailFixture, detailUrl],
  ] as const)("%s redirect is not followed", async (kind, body, url) => {
    const f = fetcher(body, 302);
    const relay =
      kind === "ncei"
        ? createNceiTsunamiRelay(store(), f)
        : kind === "hazard"
          ? createHazardQuakeRelay(store(), f)
          : createQuakeDetailRelay(knownQuakeStore(), f);
    const response = await relay(new Request(url));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("UPSTREAM_REDIRECT");
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![1]).toMatchObject({ redirect: "manual" });
  });

  it("clamps minMag and validates a real ISO start date", async () => {
    const f = fetcher(hazardFixture);
    const relay = createHazardQuakeRelay(createMemoryRelayStore(), f);
    const low = await (
      await relay(new Request(`${app}/api/usgs-quakes-hazard?${bbox}&minMag=1`))
    ).json();
    const high = await (
      await relay(new Request(`${app}/api/usgs-quakes-hazard?${bbox}&minMag=99&start=2020-02-29`))
    ).json();
    expect(low.query.minMag).toBe(4.5);
    expect(high.query.minMag).toBe(9.5);
    expect(high.query.start).toBe("2020-02-29");
  });
});
function store() {
  return createMemoryRelayStore();
}
function knownQuakeStore() {
  const s = createMemoryRelayStore();
  void s.set("usgs:known-quake:v1:usc000m1w9", {
    text: "1",
    status: 200,
    headers: [],
    expires: Date.now() + 60_000,
  });
  return s;
}
