import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { createRequestBudget } from "./relay-budget";
import {
  SALT_RELAY_TIMEOUT_MS,
  assertSaltIntrusionUpstream,
  saltCoopsDatumsUrl,
  saltCoopsStationsUrl,
  saltCoopsWaterLevelUrl,
  saltFieldMeasurementUrl,
  saltIvWellsUrl,
  saltLatestContinuousUrl,
  saltMonitoringLocationsUrl,
} from "./bi-relay-policy";
import { createSaltIntrusionRelay } from "./salt-intrusion-relay.server";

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
});
