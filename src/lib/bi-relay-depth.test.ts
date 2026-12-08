import { describe, expect, it, vi } from "vitest";
import { createBiRelay } from "./upstream-proxy.server";
import {
  CLIMATOLOGY_TTL_SECONDS,
  DEPTH_CACHE_GENERATION,
  EMODNET_NO_DATA_TTL_SECONDS,
  RELAY_VERSION,
  emodnetCovers,
  emodnetEuropeCovers,
  isEmodnetNoData,
  normalizeRelayRequest,
} from "./bi-relay-policy";
import { createMemoryRelayStore } from "./relay-store";

const depthReq = (q: string, method = "GET") =>
  new Request(`https://app.test/api/depth?${q}`, { method });
const depthFetch = (body: unknown = { depth_m: 4.2, on_land: false }) =>
  vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body));

describe("EMODnet depth relay", () => {
  it("allows GET /api/depth with lat/lon and keeps 4-decimal precision (no 0.25° rounding)", async () => {
    const fetcher = depthFetch();
    const res = await createBiRelay(fetcher)(depthReq("lat=43.123456&lon=5.987654"));
    expect(res.status).toBe(200);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      "https://blueintelligence.online/api/depth?lat=43.1235&lon=5.9877",
    );
  });
  it.each([
    "lat=43&lon=5&month=1",
    "lat=43&lon=5&bbox=0,0,1,1",
    "lat=43",
    "lat=91&lon=5",
    "lat=43&lon=181",
    "lat=x&lon=5",
    "lat=43&lat=44&lon=5",
  ])("rejects %s without fetching", async (q) => {
    const fetcher = depthFetch();
    expect((await createBiRelay(fetcher)(depthReq(q))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["POST", "PUT", "DELETE"])("rejects %s without fetching", async (method) => {
    const fetcher = depthFetch();
    expect((await createBiRelay(fetcher)(depthReq("lat=43&lon=5", method))).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("cache key is the 4-decimal point and TTL is 2,592,000 s", async () => {
    const a = normalizeRelayRequest(depthReq("lon=5.00001&lat=43.00001"));
    const b = normalizeRelayRequest(depthReq("lat=43&lon=5"));
    const c = normalizeRelayRequest(depthReq("lat=43.0001&lon=5"));
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
    let time = 0;
    const fetcher = depthFetch();
    const relay = createBiRelay(fetcher, () => time);
    const first = await relay(depthReq("lat=43&lon=5"));
    expect(first.headers.get("X-BI-Cache-TTL")).toBe(String(CLIMATOLOGY_TTL_SECONDS));
    time = CLIMATOLOGY_TTL_SECONDS * 1000 - 1;
    expect((await relay(depthReq("lat=43&lon=5"))).headers.get("X-BI-Cache")).toBe("hit");
    time = CLIMATOLOGY_TTL_SECONDS * 1000 + 1;
    await relay(depthReq("lat=43&lon=5"));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("returns outside-Europe coverage without calling upstream", async () => {
    const fetcher = depthFetch();
    const relay = createBiRelay(fetcher);
    const pier = await relay(depthReq("lat=40.72&lon=-74.01"));
    expect(pier.status).toBe(200);
    expect(await pier.json()).toEqual({
      available: false,
      reason: "outside_europe_coverage",
      depth_m: null,
    });
    const again = await relay(depthReq("lat=40.72001&lon=-74.01001"));
    expect(again.status).toBe(200);
    expect(again.headers.get("X-BI-Cache")).toBe("hit");
    expect(fetcher).not.toHaveBeenCalled();
    expect(emodnetEuropeCovers(40.72, -74.01)).toBe(false);
    expect(emodnetEuropeCovers(46.16, -1.15)).toBe(true);
    expect(emodnetEuropeCovers(15, -36)).toBe(true);
    expect(emodnetEuropeCovers(82, 43)).toBe(true);
    expect(emodnetEuropeCovers(14.9, 0)).toBe(false);
  });
  it("still reads EMODnet on the European coverage edge", async () => {
    const fetcher = depthFetch();
    const res = await createBiRelay(fetcher)(depthReq("lat=15&lon=-36"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ depth_m: 4.2, on_land: false });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      "https://blueintelligence.online/api/depth?lat=15&lon=-36",
    );
    const outside = depthFetch();
    expect((await createBiRelay(outside)(depthReq("lat=14.9&lon=5"))).status).toBe(200);
    expect(outside).not.toHaveBeenCalled();
  });
  it("does not cache invalid depth results", async () => {
    const fetcher = depthFetch({ unexpected: true });
    const relay = createBiRelay(fetcher);
    expect((await relay(depthReq("lat=43&lon=5"))).status).toBe(502);
    await relay(depthReq("lat=43&lon=5"));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

// Upstream answers recorded from blueintelligence.online/api/depth on 6 Dec 2026.
const ROAD_TOWN = {
  lat: 18.421,
  lon: -64.623,
  depth_m: 68.8,
  on_land: false,
  source: "emodnet-bathymetry",
  cached: false,
};
const NO_CELL = {
  lat: 12.0,
  lon: -66.0,
  depth_m: null,
  on_land: null,
  source: "emodnet-bathymetry",
  cached: false,
  error: "JSONDecodeError: Expecting value: line 1 column 1 (char 0)",
};
const RATE_LIMITED = {
  lat: 14.01,
  lon: -61.0,
  depth_m: null,
  on_land: null,
  source: "emodnet-bathymetry",
  cached: false,
  error: "HTTPStatusError: Client error '429 Too Many Requests' for url",
};

describe("EMODnet depth in the eastern Caribbean", () => {
  it("asks EMODnet for Road Town and shows its depth", async () => {
    const fetcher = depthFetch(ROAD_TOWN);
    const res = await createBiRelay(fetcher)(depthReq("lat=18.421&lon=-64.623"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ depth_m: 68.8, on_land: false });
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      "https://blueintelligence.online/api/depth?lat=18.421&lon=-64.623",
    );
  });
  it("answers no_emodnet_data where EMODnet has no cell, for 6 hours only", async () => {
    let time = 0;
    const fetcher = depthFetch(NO_CELL);
    const relay = createBiRelay(fetcher, () => time);
    const first = await relay(depthReq("lat=12&lon=-66"));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      available: false,
      reason: "no_emodnet_data",
      depth_m: null,
    });
    expect(first.headers.get("X-BI-Cache-TTL")).toBe(String(EMODNET_NO_DATA_TTL_SECONDS));
    time = EMODNET_NO_DATA_TTL_SECONDS * 1000 - 1;
    expect((await relay(depthReq("lat=12&lon=-66"))).headers.get("X-BI-Cache")).toBe("hit");
    time = EMODNET_NO_DATA_TTL_SECONDS * 1000 + 1;
    await relay(depthReq("lat=12&lon=-66"));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("treats an empty-body answer in Europe the same short-lived way", async () => {
    const fetcher = depthFetch({ ...NO_CELL, lat: 43, lon: 5 });
    const res = await createBiRelay(fetcher)(depthReq("lat=43&lon=5"));
    expect(await res.json()).toEqual({
      available: false,
      reason: "no_emodnet_data",
      depth_m: null,
    });
    expect(res.headers.get("X-BI-Cache-TTL")).toBe(String(EMODNET_NO_DATA_TTL_SECONDS));
  });
  it("asks again for a Caribbean point cached as outside Europe before this change", async () => {
    const store = createMemoryRelayStore();
    const key = normalizeRelayRequest(depthReq("lat=18.421&lon=-64.623")).key;
    await store.set(key, {
      text: JSON.stringify({ available: false, reason: "outside_europe_coverage", depth_m: null }),
      status: 200,
      headers: [["Content-Type", "application/json"]],
      expires: 10 ** 12,
    });
    const fetcher = depthFetch(ROAD_TOWN);
    const res = await createBiRelay(fetcher, () => 0, store)(depthReq("lat=18.421&lon=-64.623"));
    expect(await res.json()).toMatchObject({ depth_m: 68.8, on_land: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("keeps a rate limit as a temporary error and never caches it", async () => {
    const fetcher = depthFetch(RATE_LIMITED);
    const relay = createBiRelay(fetcher);
    expect((await relay(depthReq("lat=14.01&lon=-61"))).status).toBe(502);
    expect((await relay(depthReq("lat=14.01&lon=-61"))).status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("still answers outside coverage for Jamaica without calling upstream", async () => {
    const fetcher = depthFetch();
    const relay = createBiRelay(fetcher);
    expect(await (await relay(depthReq("lat=17.96&lon=-76.79"))).json()).toEqual({
      available: false,
      reason: "outside_europe_coverage",
      depth_m: null,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("covers the eastern Caribbean box edges and nothing west of it", () => {
    expect(emodnetCovers(10, -69.5)).toBe(true);
    expect(emodnetCovers(19.5, -59)).toBe(true);
    expect(emodnetCovers(18.42, -64.62)).toBe(true);
    expect(emodnetCovers(19.6, -64)).toBe(false);
    expect(emodnetCovers(17.96, -76.79)).toBe(false);
    expect(emodnetCovers(40.72, -74.01)).toBe(false);
    expect(emodnetCovers(46.16, -1.15)).toBe(true);
  });
  it("tells a missing EMODnet cell apart from other upstream errors", () => {
    expect(isEmodnetNoData(NO_CELL)).toBe(true);
    expect(isEmodnetNoData(RATE_LIMITED)).toBe(false);
    expect(isEmodnetNoData(ROAD_TOWN)).toBe(false);
    expect(isEmodnetNoData(null)).toBe(false);
  });
});

describe("depth cache generation", () => {
  it("puts only depth keys in their own generation, so a bump drops old depths and nothing else", () => {
    const depth = normalizeRelayRequest(depthReq("lat=18.4258&lon=-64.6231"));
    expect(depth.key.startsWith(`${RELAY_VERSION}:${DEPTH_CACHE_GENERATION}:/api/depth?`)).toBe(
      true,
    );
    const ports = normalizeRelayRequest(new Request("https://app.test/api/poe/ports"));
    expect(ports.key).toBe(`${RELAY_VERSION}:/api/poe/ports?`);
  });
  it("does not serve a depth cached under the previous key", async () => {
    const store = createMemoryRelayStore();
    await store.set(`${RELAY_VERSION}:/api/depth?lat=18.4258&lon=-64.6231`, {
      text: JSON.stringify({ depth_m: 13.4, on_land: false }),
      status: 200,
      headers: [["Content-Type", "application/json"]],
      expires: 10 ** 12,
    });
    const fetcher = depthFetch({
      lat: 18.4258,
      lon: -64.6231,
      depth_m: null,
      on_land: true,
      source: "emodnet-bathymetry",
      cached: false,
    });
    const res = await createBiRelay(fetcher, () => 0, store)(depthReq("lat=18.4258&lon=-64.6231"));
    expect(await res.json()).toMatchObject({ depth_m: null, on_land: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
