import { describe, expect, it, vi } from "vitest";
import { createBiRelay } from "./upstream-proxy.server";
import { CLIMATOLOGY_TTL_SECONDS, emodnetEuropeCovers, normalizeRelayRequest } from "./bi-relay-policy";

const depthReq = (q: string, method = "GET") => new Request(`https://app.test/api/depth?${q}`, { method });
const depthFetch = (body: unknown = { depth_m: 4.2, on_land: false }) =>
  vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body));

describe("EMODnet depth relay", () => {
  it("allows GET /api/depth with lat/lon and keeps 4-decimal precision (no 0.25° rounding)", async () => {
    const fetcher = depthFetch();
    const res = await createBiRelay(fetcher)(depthReq("lat=43.123456&lon=5.987654"));
    expect(res.status).toBe(200);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe("https://blueintelligence.online/api/depth?lat=43.1235&lon=5.9877");
  });
  it.each(["lat=43&lon=5&month=1", "lat=43&lon=5&bbox=0,0,1,1", "lat=43", "lat=91&lon=5", "lat=43&lon=181", "lat=x&lon=5", "lat=43&lat=44&lon=5"])("rejects %s without fetching", async (q) => {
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
    let time = 0; const fetcher = depthFetch(); const relay = createBiRelay(fetcher, () => time);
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
    expect(await pier.json()).toEqual({ available: false, reason: "outside_europe_coverage", depth_m: null });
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
    expect(String(fetcher.mock.calls[0]?.[0])).toBe("https://blueintelligence.online/api/depth?lat=15&lon=-36");
    const outside = depthFetch();
    expect((await createBiRelay(outside)(depthReq("lat=14.9&lon=5"))).status).toBe(200);
    expect(outside).not.toHaveBeenCalled();
  });
  it("does not cache invalid depth results", async () => {
    const fetcher = depthFetch({ unexpected: true }); const relay = createBiRelay(fetcher);
    expect((await relay(depthReq("lat=43&lon=5"))).status).toBe(502);
    await relay(depthReq("lat=43&lon=5"));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
