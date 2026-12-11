import { describe, expect, it, vi } from "vitest";
import { createBiRelay } from "./upstream-proxy.server";
import {
  CLIMATOLOGY_TTL_SECONDS,
  normalizeRelayRequest,
  roundQuarterDegree,
} from "./bi-relay-policy";
import { projectMarinas, selectMarinas } from "./marina-snapshot";

const point = (lat = 18.41, lon = -66.11, month = 1) =>
  new Request(`https://app.test/api/climatology/point?lat=${lat}&lon=${lon}&month=${month}`);
const jsonFetch = () =>
  vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ kind: "climatology", wind_atlas: null }));

describe("read-only BI relay", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "rejects %s without any upstream fetch",
    async (method) => {
      const fetcher = jsonFetch();
      const relay = createBiRelay(fetcher);
      expect((await relay(new Request("https://app.test/api/route", { method }))).status).toBe(405);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it.each([
    "/api/admin/check",
    "/api/marinas/build",
    "/api/marinas/runs/a/geojson",
    "/api/marinas/enrich-batch/status",
    "/api/settings",
    "/api/import/geojson",
    "/api/poe/zones/123/generate",
    "/api/https://other.test",
  ])("rejects unpublished %s without fetching", async (path) => {
    const fetcher = jsonFetch();
    expect((await createBiRelay(fetcher)(new Request(`https://app.test${path}`))).status).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("uses fixed origin, GET, descriptive User-Agent and no redirects or admin forwarding", async () => {
    const fetcher = jsonFetch();
    const response = await createBiRelay(fetcher)(
      new Request("https://app.test/api/route", { headers: { "X-Admin-Key": "test-only-value" } }),
    );
    expect(response.status).toBe(200);
    expect(fetcher).toHaveBeenCalledWith(
      "https://blueintelligence.online/api/route",
      expect.objectContaining({ method: "GET", redirect: "manual" }),
    );
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("User-Agent")).toBe(
      "Blue-Intelligence/1.0 (read-only scientific relay; lovable.blueintelligence.online)",
    );
    expect(headers.has("X-Admin-Key")).toBe(false);
  });
  it("rounds sample to 0.25° while retaining each exact place", async () => {
    expect(roundQuarterDegree(18.41)).toBe(18.5);
    expect(roundQuarterDegree(-66.11)).toBe(-66);
    const fetcher = jsonFetch();
    const result = await (await createBiRelay(fetcher)(point())).json();
    expect(result.relay.requested).toEqual({ lat: 18.41, lon: -66.11 });
    expect(result.relay.sampled).toEqual({ lat: 18.5, lon: -66 });
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("lat=18.5&lon=-66&month=1");
  });
  it("TTL is exactly 2,592,000 seconds", () => expect(CLIMATOLOGY_TTL_SECONDS).toBe(2_592_000));
  it("same cell hits without mixing exact locations", async () => {
    const fetcher = jsonFetch();
    const relay = createBiRelay(fetcher);
    await relay(point());
    const second = await relay(point(18.42, -66.1));
    expect(second.headers.get("X-BI-Cache")).toBe("hit");
    expect((await second.json()).relay.requested.lat).toBe(18.42);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("different month is a cache miss", async () => {
    const fetcher = jsonFetch();
    const relay = createBiRelay(fetcher);
    await relay(point());
    await relay(point(18.41, -66.11, 2));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("expires at exactly 30 days", async () => {
    let time = 0;
    const fetcher = jsonFetch();
    const relay = createBiRelay(fetcher, () => time);
    await relay(point());
    time = CLIMATOLOGY_TTL_SECONDS * 1000 - 1;
    await relay(point());
    expect(fetcher).toHaveBeenCalledTimes(1);
    time++;
    await relay(point());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("keys include endpoint, product, version, statistic and normalized parameters", () => {
    const a = normalizeRelayRequest(
      new Request(
        "https://app.test/api/climatology/wave.geojson?month=1&stat=p50&product=WAVERYS&version=1",
      ),
    );
    expect(a.key.startsWith("bi-relay-v1:")).toBe(true);
    for (const query of [
      "month=2&stat=p50&product=WAVERYS&version=1",
      "month=1&stat=p90&product=WAVERYS&version=1",
      "month=1&stat=p50&product=WAVERYS&version=2",
      "month=1&stat=p50&product=other&version=1",
    ]) {
      expect(
        normalizeRelayRequest(new Request(`https://app.test/api/climatology/wave.geojson?${query}`))
          .key,
      ).not.toBe(a.key);
    }
  });
  it("coalesces concurrent requests", async () => {
    const fetcher = jsonFetch();
    const relay = createBiRelay(fetcher);
    await Promise.all([relay(point()), relay(point())]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("remembers an upstream 429 in memory for 90 seconds", async () => {
    let time = 0;
    const fetcher = vi.fn<typeof fetch>(async () => new Response("slow", { status: 429 }));
    const relay = createBiRelay(fetcher, () => time);
    expect((await relay(point())).status).toBe(429);
    time = 89_999;
    expect((await relay(point())).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(1);
    time = 90_000;
    expect((await relay(point())).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("does not cache errors or malformed success", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("broken", { status: 200 }))
      .mockImplementation(async () => Response.json({ kind: "climatology" }));
    const relay = createBiRelay(fetcher);
    expect((await relay(point())).status).toBe(502);
    expect((await relay(point())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("does not follow upstream redirects", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(
        async () =>
          new Response(null, { status: 302, headers: { Location: "https://other.test" } }),
      );
    expect((await createBiRelay(fetcher)(point())).status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    "lat=91&lon=0&month=1",
    "lat=0&lon=181&month=1",
    "lat=0&lon=0&month=13",
    "lat=0&lon=0&month=1&url=https://other.test",
    "lat=0&lon=0&month=1&month=2",
  ])("validates input %s before fetching", async (query) => {
    const fetcher = jsonFetch();
    expect(
      (await createBiRelay(fetcher)(new Request(`https://app.test/api/climatology/point?${query}`)))
        .status,
    ).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("HEAD reads published data without returning a body", async () => {
    const response = await createBiRelay(jsonFetch())(
      new Request("https://app.test/api/route", { method: "HEAD" }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });
  it("preserves tile byte ranges and 206", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(
      async () =>
        new Response("tile", {
          status: 206,
          headers: { "Content-Range": "bytes 0-3/100", "Accept-Ranges": "bytes" },
        }),
    );
    const response = await createBiRelay(fetcher)(
      new Request("https://app.test/tiles/bi-overlay/current.pmtiles", {
        headers: { Range: "bytes=0-3" },
      }),
    );
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 0-3/100");
    expect(await response.text()).toBe("tile");
  });
  it("coalesces marina snapshot reads and only sends 250 rows to the browser", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
      Response.json({
        features: Array.from({ length: 500 }, (_, i) => ({
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { id: String(i) },
        })),
      }),
    );
    const relay = createBiRelay(fetcher);
    const responses = await Promise.all([
      relay(new Request("https://app.test/api/marinas?limit=250")),
      relay(new Request("https://app.test/api/marinas?limit=250")),
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const body0 = await responses[0]?.json();
    expect(body0?.features).toHaveLength(250);
  });
});

describe("bounded marina snapshot", () => {
  const fc = {
    features: Array.from({ length: 300 }, (_, i) => ({
      geometry: { type: "Point", coordinates: [i % 2 ? 179 : -66, 18] },
      properties: { id: String(i), name: `Marina ${i}`, unnecessary: "discard" },
    })),
  };
  it("returns at most 250 while preserving the total count", () => {
    const result = selectMarinas(projectMarinas(fc), new URLSearchParams());
    expect(result.features).toHaveLength(250);
    expect(result.total).toBe(300);
    expect(result.features[0]?.properties["unnecessary"]).toBeUndefined();
  });
  it("viewport and search only return matching features", () => {
    const features = projectMarinas(fc);
    expect(
      selectMarinas(features, new URLSearchParams("bbox=-67,17,-65,19")).features,
    ).toHaveLength(150);
    expect(
      selectMarinas(features, new URLSearchParams("q=Marina+299")).features[0]?.properties["id"],
    ).toBe("299");
  });
  it("accepts an antimeridian viewport", () => {
    expect(
      selectMarinas(projectMarinas(fc), new URLSearchParams("bbox=170,17,-170,19")).features,
    ).toHaveLength(150);
  });
});
