import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { assertSedimentUpstream, NDBC_SEDIMENT_MAX_KM } from "./bi-relay-policy";
import { createSedimentRelay } from "./sediment-relay.server";
import {
  ndbcRealtimeUrl,
  openMeteoMarineUrl,
  usgsLakeTurbidityUrl,
  usgsLocationNamesUrl,
  usgsNycTurbidityUrl,
} from "./sediment-urls";
import { haversineKm } from "./geo-seismic";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const jsonText = (name: string) =>
  new Response(read(name), { headers: { "content-type": "application/json" } });

function recordedFetch(calls: string[]) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.redirect).toBe("manual");
    const url = String(input);
    calls.push(url);
    assertSedimentUpstream(url);
    if (url.startsWith("https://marine-api.open-meteo.com/"))
      return jsonText("open-meteo-marine-44065.json");
    if (url.includes("/latest-continuous/")) {
      return jsonText(
        url.includes("USGS-50048570")
          ? "usgs-lascasas-turbidity-latest.json"
          : "usgs-nyc-turbidity-latest.json",
      );
    }
    if (url.includes("/monitoring-locations/")) {
      const payload = JSON.parse(
        read(
          url.includes("50048570")
            ? "usgs-pr-monitoring-locations.json"
            : "usgs-turbidity-location-names.json",
        ),
      ) as { response?: unknown };
      return Response.json(payload.response ?? payload);
    }
    const station = /realtime2\/(\d{5})\.(txt|spec|adcp|ocean)$/.exec(new URL(url).pathname);
    const id = station?.[1];
    const suffix = station?.[2];
    const file = `ndbc-${id}-${suffix === "txt" ? "realtime2" : suffix}.txt`;
    if (id && suffix && existsSync(`src/lib/fixtures/${file}`))
      return new Response(read(file), { headers: { "content-type": "text/plain" } });
    return new Response("not published", { status: 404 });
  };
}

function relay(fetcher: typeof fetch, timeoutMs = 8_000) {
  return createSedimentRelay(
    createMemoryRelayStore(),
    fetcher,
    () => Date.parse("2026-12-04T03:00:00Z"),
    timeoutMs,
  );
}

async function bodyOf(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

describe("sediment relay", () => {
  it("allowlists only the fixed sediment upstreams", () => {
    expect(() => assertSedimentUpstream(ndbcRealtimeUrl("44065", "txt"))).not.toThrow();
    expect(() => assertSedimentUpstream(openMeteoMarineUrl(40.544, -74.133))).not.toThrow();
    expect(() => assertSedimentUpstream(usgsNycTurbidityUrl())).not.toThrow();
    expect(() => assertSedimentUpstream(usgsLakeTurbidityUrl())).not.toThrow();
    const names = usgsLocationNamesUrl(["USGS-01302020", "USGS-50048570"]);
    expect(names).toBeTruthy();
    expect(() => assertSedimentUpstream(names ?? "")).not.toThrow();
    const rejected = [
      "http://www.ndbc.noaa.gov/data/realtime2/44065.txt",
      "https://user:pass@www.ndbc.noaa.gov/data/realtime2/44065.txt",
      "https://evil.example/data/realtime2/44065.txt",
      "https://www.ndbc.noaa.gov/data/realtime2/41052.txt",
      "https://www.ndbc.noaa.gov/activestations.xml",
      "https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&parameter_code=00060,63680,80154&monitoring_location_id=USGS-01376562&limit=20",
      "https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&parameter_code=00060,63680,80154&bbox=-74,40,-73,41&limit=100",
      openMeteoMarineUrl(40.544, -74.133).replace("forecast_days=2", "forecast_days=1"),
    ];
    for (const url of rejected)
      expect(() => assertSedimentUpstream(url)).toThrow(/allowlisted|not allowlisted|Sediment/);
    expect(NDBC_SEDIMENT_MAX_KM).toBe(250);
  });

  it("rejects a client upstream before any fetch", async () => {
    const fetcher = vi.fn();
    const api = relay(fetcher);
    for (const target of [
      `${app}/api/sediment-budget?lat=40.544&lon=-74.133&url=https://example.com`,
      `${app}/api/sediment-budget?lat=40.544&lon=-74.133&station=44065`,
      `${app}/api/sediment-budget?lat=nope&lon=-74.133`,
      `${app}/api/sediment-budget?lat=40.544&lon=-74.133&lat=1`,
    ]) {
      const response = await api(new Request(target));
      expect(response.status).toBe(400);
    }
    const posted = await api(
      new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133`, { method: "POST" }),
    );
    expect(posted.status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("serves the NYC bbox and buoy 44065, with MM left null", async () => {
    const calls: string[] = [];
    const api = relay(recordedFetch(calls) as typeof fetch);
    const response = await api(
      new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133&preset=world`),
    );
    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    const ndbc = body["ndbc"] as {
      station: { id: string; distanceKm: number };
      latest: { waveHeightM: { value: number | null; raw: string } };
    };
    const usgs = body["usgs"] as {
      region: string;
      gauges: {
        siteId: string;
        proxy: number | null;
        fluxTPerDay: number | null;
        name: string | null;
      }[];
      partial: boolean;
    };
    const marine = body["marine"] as {
      sampled: { lat: number; lon: number };
      current: { currentSpeedMps: number; time: string };
    };
    expect(body["query"]).toMatchObject({ preset: "world" });
    expect(ndbc.station.id).toBe("44065");
    expect(ndbc.latest.waveHeightM).toMatchObject({ value: null, raw: "MM" });
    expect(usgs.region).toBe("nyc-bbox");
    expect(usgs.partial).toBe(false);
    const bronx = usgs.gauges.find((gauge) => gauge.siteId === "USGS-01302020");
    expect(bronx?.name).toContain("BRONX RIVER");
    expect(bronx?.proxy).not.toBeNull();
    expect(bronx?.fluxTPerDay).toBeNull();
    expect(marine.sampled.lat).toBe(40.375);
    expect(marine.current.time.endsWith("Z")).toBe(true);
    expect(marine.current.currentSpeedMps).toBeCloseTo(0.4 / 3.6, 8);
    expect(body["etopoUsed"]).toBe(false);
    expect(body["navigableDepthFromEtopo"]).toBeNull();
    expect(body["turbidityConvertedToSsc"]).toBe(false);
    expect(calls.some((url) => url.includes("44065"))).toBe(true);
    expect(calls.some((url) => url.includes("41053") || url.includes("41043"))).toBe(false);
    expect(calls.some((url) => url.includes("USGS-50048570"))).toBe(false);
    expect(calls.some((url) => url.includes("bbox=-74.35"))).toBe(true);
    expect(usgs.gauges).not.toHaveLength(138);
    expect(JSON.stringify(body)).not.toContain("70 series");
    const fetched = calls.length;
    const again = await api(
      new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133&preset=nyc`),
    );
    expect((await again.json()).cache.hit).toBe(true);
    expect(calls).toHaveLength(fetched);
  });

  it("uses buoy 41053 and the lake site for San Juan, not a farther buoy", async () => {
    const calls: string[] = [];
    const api = relay(recordedFetch(calls) as typeof fetch);
    const response = await api(
      new Request(`${app}/api/sediment-budget?lat=18.4655&lon=-66.1057&preset=pr-usvi`),
    );
    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    const ndbc = body["ndbc"] as {
      station: { id: string };
      adcp: { speedMps: number | null };
      swell: { heightM: { value: number | null } };
      buoyTurbidity: { turbidity: { value: number | null; raw: string } };
    };
    const usgs = body["usgs"] as {
      region: string;
      limitation: string;
      gauges: {
        siteId: string;
        name: string | null;
        coastal: boolean | null;
        turbidityValue: number | null;
        proxy: number | null;
        fluxReason: string | null;
        proxyReason: string | null;
      }[];
    };
    const locations = JSON.parse(read("usgs-pr-monitoring-locations.json")) as {
      response: { features: { properties: { id: string; monitoring_location_name: string } }[] };
    };
    const recordedName = locations.response.features.find(
      (feature) => feature.properties.id === "USGS-50048570",
    )?.properties.monitoring_location_name;
    expect(ndbc.station.id).toBe("41053");
    expect(ndbc.adcp.speedMps).toBe(0.14);
    expect(ndbc.swell.heightM.value).toBeNull();
    expect(ndbc.buoyTurbidity.turbidity).toMatchObject({ value: null, raw: "MM" });
    expect(usgs.region).toBe("pr-lake");
    expect(usgs.limitation).toBe("pr-lake-not-coastal");
    expect(usgs.gauges).toHaveLength(1);
    expect(usgs.gauges[0]).toMatchObject({
      siteId: "USGS-50048570",
      name: recordedName,
      coastal: false,
      turbidityValue: 28.8,
      proxy: null,
      proxyReason: "discharge-not-measured",
      fluxReason: "ssc-not-in-realtime",
    });
    expect(calls.some((url) => url.includes("44065") || url.includes("41043."))).toBe(false);
    expect(calls.some((url) => url.includes("monitoring_location_id=USGS-50048570"))).toBe(true);
    const station = JSON.parse(read("ndbc-sediment-stations.json")) as {
      stations: { id: string; lat: number; lon: number }[];
    };
    const buoy = station.stations.find((item) => item.id === "41053");
    expect(ndbc.station.id).toBe("41053");
    expect(haversineKm(18.4655, -66.1057, buoy?.lat ?? 0, buoy?.lon ?? 0)).toBeLessThan(
      haversineKm(18.4655, -66.1057, 21.083, -64.853),
    );
  });

  it("does not fetch a buoy or a turbidity preset for Paris", async () => {
    const calls: string[] = [];
    const api = relay(recordedFetch(calls) as typeof fetch);
    const response = await api(new Request(`${app}/api/sediment-budget?lat=48.856&lon=2.352`));
    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    expect((body["ndbc"] as { reason: string }).reason).toBe("no-station-within-range");
    expect((body["usgs"] as { region: string; gauges: unknown[] }).region).toBe("none");
    expect((body["usgs"] as { gauges: unknown[] }).gauges).toEqual([]);
    expect(calls.every((url) => url.startsWith("https://marine-api.open-meteo.com/"))).toBe(true);
  });

  it("returns structured 200 for La Rochelle (outside NDBC/USGS coverage) with marine data", async () => {
    const calls: string[] = [];
    const api = relay(recordedFetch(calls) as typeof fetch);
    const response = await api(
      new Request(`${app}/api/sediment-budget?lat=46.1574929&lon=-1.2044388&preset=world`),
    );
    expect(response.status).toBe(200);
    const body = await bodyOf(response);
    expect((body["ndbc"] as { reason: string }).reason).toBe("no-station-within-range");
    expect((body["usgs"] as { region: string; gauges: unknown[] }).region).toBe("none");
    expect((body["usgs"] as { gauges: unknown[] }).gauges).toEqual([]);
    // Marine (Open-Meteo) should still work globally
    expect((body["marine"] as { ok: boolean }).ok).toBe(true);
    expect(calls.every((url) => url.startsWith("https://marine-api.open-meteo.com/"))).toBe(true);
  });

  it("does not follow a redirect and does not cache a total outage", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("marine-api"))
        return new Response(null, {
          status: 302,
          headers: { location: "https://evil.example/next" },
        });
      return recordedFetch([])(input, init);
    });
    const api = relay(fetcher as unknown as typeof fetch);
    const partial = await api(new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133`));
    expect(partial.status).toBe(200);
    const partialBody = await bodyOf(partial);
    expect((partialBody["marine"] as { ok: boolean; code: string }).ok).toBe(false);
    expect((partialBody["marine"] as { code: string }).code).toBe("UPSTREAM_REDIRECT");
    expect(calls.filter((url) => url.includes("marine-api"))).toHaveLength(1);
    const failing = vi.fn(async () => new Response("no", { status: 500 }));
    const down = relay(failing as unknown as typeof fetch);
    const outage = await down(new Request(`${app}/api/sediment-budget?lat=48.856&lon=2.352`));
    expect(outage.status).toBe(502);
    expect((await outage.json()).error.code).toBe("UPSTREAM_OUTAGE");
    // One call plus the single 5xx retry.
    expect(failing).toHaveBeenCalledTimes(2);
    await down(new Request(`${app}/api/sediment-budget?lat=48.856&lon=2.352`));
    // Not cached: the second visitor goes upstream again.
    expect(failing).toHaveBeenCalledTimes(4);
  });

  it("answers 502 when every scoped source returns 5xx at La Rochelle, and caches nothing", async () => {
    const failing = vi.fn(async () => new Response("down", { status: 503 }));
    const api = relay(failing as unknown as typeof fetch);
    const url = `${app}/api/sediment-budget?lat=46.1574929&lon=-1.2044388&preset=world`;
    const first = await api(new Request(url));
    expect(first.status).toBe(502);
    expect((await first.json()).error.code).toBe("UPSTREAM_OUTAGE");
    const calls = failing.mock.calls.length;
    const second = await api(new Request(url));
    expect(second.status).toBe(502);
    expect(failing.mock.calls.length).toBe(calls * 2);
  });

  it("answers 429 when the only scoped source is rate limited", async () => {
    const limited = vi.fn(async () => new Response("slow down", { status: 429 }));
    const passThrough = {
      wrap: (f: typeof fetch) => f,
      backoffUntil: () => 0,
      active: 0,
      queued: 0,
    };
    const api = createSedimentRelay(
      createMemoryRelayStore(),
      limited as unknown as typeof fetch,
      () => Date.parse("2026-12-04T03:00:00Z"),
      8_000,
      passThrough,
    );
    const response = await api(new Request(`${app}/api/sediment-budget?lat=48.856&lon=2.352`));
    expect(response.status).toBe(429);
    expect((await response.json()).error.code).toBe("RATE_LIMIT");
  });

  it("serves the stale entry with a warning during a total outage instead of overwriting it", async () => {
    let clock = Date.parse("2026-12-04T03:00:00Z");
    let down = false;
    const calls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      down ? new Response("down", { status: 500 }) : recordedFetch(calls)(input, init),
    );
    const api = createSedimentRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => clock,
      8_000,
    );
    const url = `${app}/api/sediment-budget?lat=48.856&lon=2.352`;
    const fresh = await api(new Request(url));
    expect(fresh.status).toBe(200);
    expect(((await bodyOf(fresh))["marine"] as { ok: boolean }).ok).toBe(true);
    down = true;
    clock += 601_000;
    const stale = await api(new Request(url));
    expect(stale.status).toBe(200);
    const body = await bodyOf(stale);
    expect((body["marine"] as { ok: boolean }).ok).toBe(true);
    expect((body["cache"] as { stale: boolean }).stale).toBe(true);
    expect((body["warning"] as { code: string }).code).toBe("UPSTREAM_OUTAGE");
  });

  it("times out instead of waiting on a hung upstream", async () => {
    const fetcher = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const api = relay(fetcher as unknown as typeof fetch, 20);
    const response = await api(new Request(`${app}/api/sediment-budget?lat=48.856&lon=2.352`));
    expect(response.status).toBe(504);
    expect((await response.json()).error.code).toBe("TIMEOUT");
  });
});
