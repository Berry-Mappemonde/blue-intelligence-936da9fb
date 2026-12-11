import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { createRequestBudget } from "./relay-budget";
import {
  SALT_RELAY_TIMEOUT_MS,
  SALT_SOURCE_TIMEOUT_MS,
  assertSaltIntrusionUpstream,
  saltCoopsDatumsUrl,
  saltCoopsStationsUrl,
  saltCoopsWaterLevelUrl,
  saltFieldMeasurementUrl,
  saltIvWellsUrl,
  saltLatestContinuousUrl,
  saltMonitoringLocationsUrl,
} from "./bi-relay-policy";
import { SALT_PARTIAL_TTL_SECONDS, createSaltIntrusionRelay } from "./salt-intrusion-relay.server";

const app = "https://app.test";
const read = (name: string) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const sanJuan = `${app}/api/salt-intrusion?lat=18.4655&lon=-66.1057`;
const hosts = new Set([
  "api.waterdata.usgs.gov",
  "waterservices.usgs.gov",
  "api.tidesandcurrents.noaa.gov",
]);

function fixtureFor(target: string): unknown {
  const url = new URL(target);
  if (url.pathname.endsWith("/latest-continuous/items"))
    return read("salt-ogc-sanjuan-continuous.json");
  if (url.pathname.endsWith("/field-measurements/items"))
    return read("salt-field-measurement-72019.json");
  if (url.pathname.endsWith("/monitoring-locations/items"))
    return read("salt-monitoring-jbnerr-east1.json");
  if (url.hostname === "waterservices.usgs.gov") return read("salt-iv-72019-jbnerr.json");
  if (url.pathname.endsWith("/stations.json")) return read("salt-coops-stations-excerpt.json");
  if (url.pathname.endsWith("/9755371/datums.json")) return read("salt-coops-datums-9755371.json");
  if (url.pathname.endsWith("/datagetter")) return read("salt-coops-water-level-9755371.json");
  throw new Error(`unexpected upstream ${target}`);
}

function relayWith(fetcher: ReturnType<typeof vi.fn>, budget = createRequestBudget(30, 60_000)) {
  return createSaltIntrusionRelay(
    createMemoryRelayStore(),
    fetcher as unknown as typeof fetch,
    () => 1_700_000_000_000,
    budget,
  );
}

describe("saltwater intrusion relay", () => {
  it("is GET-only, ignores a client URL, and times out at 8 seconds", async () => {
    expect(SALT_RELAY_TIMEOUT_MS).toBe(8000);
    const fetcher = vi.fn();
    const relay = relayWith(fetcher);
    expect((await relay(new Request(sanJuan, { method: "POST" }))).status).toBe(405);
    expect((await relay(new Request(`${sanJuan}&url=https://evil.example/steal`))).status).toBe(
      400,
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(() =>
      assertSaltIntrusionUpstream("https://waterservices.usgs.gov/nwis/gwlevels/?format=json"),
    ).toThrow();
    expect(() =>
      assertSaltIntrusionUpstream(
        "https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=90410",
      ),
    ).toThrow();
    expect(() =>
      assertSaltIntrusionUpstream(
        "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=salinity&station=8518750",
      ),
    ).toThrow();
    expect(() =>
      assertSaltIntrusionUpstream(
        "https://evil.example/ogcapi/v0/collections/latest-continuous/items",
      ),
    ).toThrow();
  });

  it("calls only the fixed USGS and CO-OPS URLs for the San Juan window", async () => {
    const built = [
      saltLatestContinuousUrl(18.4655, -66.1057),
      saltFieldMeasurementUrl(18.4655, -66.1057),
      saltIvWellsUrl(18.4655, -66.1057),
      saltMonitoringLocationsUrl(18.4655, -66.1057),
      saltCoopsStationsUrl(),
      saltCoopsDatumsUrl("9755371"),
      saltCoopsWaterLevelUrl("9755371"),
    ];
    for (const target of built)
      expect(assertSaltIntrusionUpstream(target).href).toBe(new URL(target).href);
    const fetcher = vi.fn(async (target: string) => Response.json(fixtureFor(String(target))));
    const response = await relayWith(fetcher)(new Request(sanJuan));
    expect(response.status).toBe(200);
    const body = await response.json();
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(urls.every((url) => hosts.has(new URL(url).hostname))).toBe(true);
    expect(
      urls.some(
        (url) =>
          url.includes("gwlevels") ||
          url.includes("90410") ||
          url.toLowerCase().includes("product=salinity"),
      ),
    ).toBe(false);
    expect(urls.some((url) => url.includes("/stations/9755371/datums.json"))).toBe(true);
    expect(urls.some((url) => url.includes("datagetter") && url.includes("station=9755371"))).toBe(
      true,
    );
    expect(urls.some((url) => url.includes("station=8518750"))).toBe(false);
    expect(body.coops.station.id).toBe("9755371");
    expect(body.coops.waterLevelM).toBe(-0.044);
    expect(
      body.readings.some(
        (reading: { siteId: string; value: number }) =>
          reading.siteId === "USGS-50048565" && reading.value === 416,
      ),
    ).toBe(true);
  });

  it("does not request datums when the nearest station is beyond 50 km", async () => {
    const fetcher = vi.fn(async (target: string) => Response.json(fixtureFor(String(target))));
    const response = await relayWith(fetcher)(
      new Request(`${app}/api/salt-intrusion?lat=17.951022&lon=-66.242861`),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(body.coops.used).toBe(false);
    expect(body.coops.reason).toBe("beyond_search_radius");
    expect(urls.some((url) => url.includes("datums.json") || url.includes("datagetter"))).toBe(
      false,
    );
  });
  it("returns structured 200 for La Rochelle (outside USGS/CO-OPS coverage)", async () => {
    const laRochelle = `${app}/api/salt-intrusion?lat=46.1574929&lon=-1.2044388`;
    const fetcher = vi.fn(async (target: string) => {
      const url = new URL(String(target));
      // All upstream calls return empty/not found for non-US coordinates
      if (url.pathname.endsWith("/latest-continuous/items")) return Response.json({ features: [] });
      if (url.pathname.endsWith("/field-measurements/items"))
        return Response.json({ features: [] });
      if (url.pathname.endsWith("/monitoring-locations/items"))
        return Response.json({ features: [] });
      // waterservices IV answers 404 "No sites found" outside its coverage.
      if (url.hostname === "waterservices.usgs.gov")
        return new Response("No sites found matching all criteria", { status: 404 });
      if (url.pathname.endsWith("/stations.json")) return Response.json({ stations: [] });
      return Response.json({});
    });
    const response = await relayWith(fetcher)(new Request(laRochelle));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.coops.used).toBe(false);
    expect(body.coops.reason).toBe("no_data");
    expect(body.readings).toEqual([]);
    expect(body.sourceStatus.latestContinuous).toBe("ok");
    expect(body.sourceStatus.coopsStations).toBe("ok");
    expect(body.sourceStatus.ivWells).toBe("ok");
    expect(body.incomplete).toBe(false);
  });

  it("reads a USGS IV 404 as no sites (200, no data), not as an outage", async () => {
    const fetcher = vi.fn(async (target: string) =>
      new URL(String(target)).hostname === "waterservices.usgs.gov"
        ? new Response("No sites found matching all criteria", { status: 404 })
        : Response.json(fixtureFor(String(target))),
    );
    const response = await relayWith(fetcher)(new Request(sanJuan));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sourceStatus.ivWells).toBe("ok");
    expect(body.sourceStatus.ivSeries).not.toBe("error");
    expect(body.incomplete).toBe(false);
    expect(body.cache.ttlSeconds).toBe(600);
  });

  it("keeps a 404 from the USGS OGC collections or CO-OPS as a source error", async () => {
    const fetcher = vi.fn(async (target: string) => {
      const url = new URL(String(target));
      if (
        url.pathname.endsWith("/field-measurements/items") ||
        url.pathname.endsWith("/datagetter")
      )
        return new Response("not found", { status: 404 });
      return Response.json(fixtureFor(String(target)));
    });
    const response = await relayWith(fetcher)(new Request(sanJuan));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sourceStatus.fieldMeasurements).toBe("error");
    expect(body.sourceStatus.coopsWaterLevel).toBe("error");
    expect(body.incomplete).toBe(true);
  });

  it("answers 502 when every source returns 5xx and does not cache it", async () => {
    const down = vi.fn(async () => new Response("down", { status: 503 }));
    const relay = relayWith(down);
    const first = await relay(new Request(sanJuan));
    expect(first.status).toBe(502);
    expect((await first.json()).error.code).toBe("UPSTREAM_OUTAGE");
    const calls = down.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    const second = await relay(new Request(sanJuan));
    expect(second.status).toBe(502);
    expect(down.mock.calls.length).toBe(calls * 2);
  });

  it("returns 429 once the request budget is spent and 504 when the fan-out hangs", async () => {
    const fetcher = vi.fn(async (target: string) => Response.json(fixtureFor(String(target))));
    const budget = createRequestBudget(1, 60_000);
    const relay = relayWith(fetcher, budget);
    expect(
      (await relay(new Request(sanJuan, { headers: { "x-forwarded-for": "203.0.113.20" } })))
        .status,
    ).toBe(200);
    const calls = fetcher.mock.calls.length;
    const blocked = await relay(
      new Request(`${app}/api/salt-intrusion?lat=40.7&lon=-74.014`, {
        headers: { "x-forwarded-for": "203.0.113.20" },
      }),
    );
    expect(blocked.status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(calls);

    vi.useFakeTimers();
    const hanging = vi.fn(
      (_target: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    const slow = createSaltIntrusionRelay(
      createMemoryRelayStore(),
      hanging as unknown as typeof fetch,
      () => 1_700_000_000_000,
    );
    const pending = slow(new Request(sanJuan));
    await vi.advanceTimersByTimeAsync(8000);
    await expect(pending.then((response) => response.status)).resolves.toBe(504);
    vi.useRealTimers();
  });

  it("keeps the other sources when one hangs and marks that source as timed out", async () => {
    vi.useFakeTimers();
    try {
      // The field-measurement call never settles and ignores the abort signal.
      const fetcher = vi.fn((target: string) =>
        String(target).includes("/field-measurements/")
          ? new Promise<Response>(() => undefined)
          : Promise.resolve(Response.json(fixtureFor(String(target)))),
      );
      const pending = relayWith(fetcher)(new Request(sanJuan));
      let settled = false;
      void pending.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(SALT_SOURCE_TIMEOUT_MS);
      expect(settled).toBe(true);
      expect(SALT_SOURCE_TIMEOUT_MS).toBeLessThan(SALT_RELAY_TIMEOUT_MS);
      const response = await pending;
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.sourceStatus.fieldMeasurements).toBe("timeout");
      expect(body.sourceErrors.fieldMeasurements).toBe("TIMEOUT");
      expect(body.sourceStatus.latestContinuous).toBe("ok");
      expect(body.sourceStatus.coopsWaterLevel).toBe("ok");
      expect(body.incomplete).toBe(true);
      expect(body.coops.waterLevelM).toBe(-0.044);
      expect(
        body.readings.some(
          (reading: { siteId: string; value: number }) =>
            reading.siteId === "USGS-50048565" && reading.value === 416,
        ),
      ).toBe(true);
      expect(body.cache.ttlSeconds).toBe(SALT_PARTIAL_TTL_SECONDS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops a hanging second-stage source at the 8 s ceiling and keeps the first stage", async () => {
    vi.useFakeTimers();
    try {
      // Stage 1 answers after 3.5 s, so the 5 s water-level limit would end past 8 s.
      const fetcher = vi.fn((target: string) => {
        if (String(target).includes("datagetter")) return new Promise<Response>(() => undefined);
        return new Promise<Response>((resolve) =>
          setTimeout(() => resolve(Response.json(fixtureFor(String(target)))), 3_500),
        );
      });
      const pending = relayWith(fetcher)(new Request(sanJuan));
      let settled = false;
      void pending.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(SALT_RELAY_TIMEOUT_MS);
      expect(settled).toBe(true);
      const body = await (await pending).json();
      expect(body.sourceStatus.coopsWaterLevel).toBe("timeout");
      expect(body.sourceStatus.coopsDatums).toBe("ok");
      expect(body.coops.station.id).toBe("9755371");
      expect(body.incomplete).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns a clear error when every source fails", async () => {
    const down = vi.fn(async () => new Response("down", { status: 503 }));
    const outage = await relayWith(down)(new Request(sanJuan));
    expect(outage.status).toBe(502);
    expect((await outage.json()).error).toMatchObject({
      code: "UPSTREAM_OUTAGE",
      source: "Saltwater intrusion",
      retryable: true,
    });

    vi.useFakeTimers();
    try {
      const hanging = vi.fn(() => new Promise<Response>(() => undefined));
      const pending = relayWith(hanging)(new Request(sanJuan));
      await vi.advanceTimersByTimeAsync(SALT_RELAY_TIMEOUT_MS);
      const timeout = await pending;
      expect(timeout.status).toBe(504);
      expect((await timeout.json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the 10 minute TTL for a source error and reports it", async () => {
    let clock = 1_700_000_000_000;
    const fetcher = vi.fn(async (target: string) =>
      String(target).includes("/field-measurements/")
        ? new Response("down", { status: 503 })
        : Response.json(fixtureFor(String(target))),
    );
    const relay = createSaltIntrusionRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => clock,
      createRequestBudget(30, 60_000),
    );
    const first = await (await relay(new Request(sanJuan))).json();
    expect(first.incomplete).toBe(true);
    expect(first.sourceStatus.fieldMeasurements).toBe("error");
    expect(first.cache.ttlSeconds).toBe(600);
    const calls = fetcher.mock.calls.length;
    clock += 300_000;
    expect((await (await relay(new Request(sanJuan))).json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(calls);
  });

  it("caches a timed-out result for 60 s under its own key, never over the complete entry", async () => {
    vi.useFakeTimers();
    try {
      let clock = 1_700_000_000_000;
      let fieldHangs = false;
      const fetcher = vi.fn((target: string) =>
        fieldHangs && String(target).includes("/field-measurements/")
          ? new Promise<Response>(() => undefined)
          : Promise.resolve(Response.json(fixtureFor(String(target)))),
      );
      const store = createMemoryRelayStore();
      const relay = createSaltIntrusionRelay(
        store,
        fetcher as unknown as typeof fetch,
        () => clock,
        createRequestBudget(30, 60_000),
      );
      const full = await (await relay(new Request(sanJuan))).json();
      expect(full.incomplete).toBe(false);
      expect(full.cache.ttlSeconds).toBe(600);

      fieldHangs = true;
      clock += 601_000;
      const pending = relay(new Request(sanJuan));
      await vi.advanceTimersByTimeAsync(SALT_SOURCE_TIMEOUT_MS);
      const partial = await (await pending).json();
      expect(partial.sourceStatus.fieldMeasurements).toBe("timeout");
      expect(partial.cache.hit).toBe(false);
      expect(partial.cache.ttlSeconds).toBe(SALT_PARTIAL_TTL_SECONDS);
      const kept = await store.get("salt:v1:18.4655,-66.1057");
      expect(kept && JSON.parse(kept.text).incomplete).toBe(false);

      // Within 60 s the partial answer is served from cache.
      const calls = fetcher.mock.calls.length;
      clock += 30_000;
      const cached = await (await relay(new Request(sanJuan))).json();
      expect(cached.cache.hit).toBe(true);
      expect(cached.cache.ttlSeconds).toBe(SALT_PARTIAL_TTL_SECONDS);
      expect(fetcher).toHaveBeenCalledTimes(calls);

      // After 60 s it is retried; a complete answer goes back under the main key.
      fieldHangs = false;
      clock += 31_000;
      const again = await (await relay(new Request(sanJuan))).json();
      expect(again.cache.hit).toBe(false);
      expect(again.incomplete).toBe(false);
      expect(again.cache.ttlSeconds).toBe(600);
    } finally {
      vi.useRealTimers();
    }
  });
});
