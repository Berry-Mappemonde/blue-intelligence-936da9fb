import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createFieldKitRelay } from "./fieldkit-relay.server";
import { createGnssRelay } from "./geo-relays.server";
import { createMemoryRelayStore } from "./relay-store";
import { createRequestBudget } from "./relay-budget";
import { createUsgsProxy } from "./usgs-proxy.server";
import { assertAomlAfaiUrl, assertOpenMeteoForecastUrl, assertOpenMeteoMarineUrl } from "./bi-relay-policy";
import { createSargassumAfaiRelay, createSargassumForcingRelay } from "./sargassum-relay.server";
import { afaiGriddapUrl, afaiWindow } from "./sargassum-afai";
import { forcingGrid, openMeteoForecastUrl, openMeteoMarineUrl } from "./sargassum-forcing";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const empty = { type: "FeatureCollection", features: [], links: [] };
const nycBbox = "-74.233,40.444,-74.033,40.644";
const islandBbox = "-66.200,18.300,-66.000,18.500";
const urls = (fetcher: ReturnType<typeof vi.fn>) =>
  fetcher.mock.calls.map((call) => String(call[0]));

describe("outbound station allowlists", () => {
  it("rejects an arbitrary FieldKit station before any upstream fetch", async () => {
    const fetcher = vi.fn();
    const relay = createFieldKitRelay(createMemoryRelayStore(), fetcher);
    for (const station of [999001, 331, 1]) {
      const response = await relay(new Request(`${app}/api/fieldkit?station=${station}`));
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("STATION_NOT_ALLOWED");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("serves only FloodNet 332 and rejects other project stations", async () => {
    const project = JSON.parse(read("fieldkit-project-174.json"));
    const station332 = JSON.parse(read("fieldkit-station-332.json"));
    const station331 = JSON.parse(read("fieldkit-station-331.json"));
    const tail = JSON.parse(read("fieldkit-tail-332.json"));
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(new URL(target).origin).toBe("https://api.fieldkit.org");
      const body = target.endsWith("/projects/174/stations")
        ? project
        : target.endsWith("/stations/331")
          ? station331
          : target.includes("/sensors/data/tail")
            ? target.includes("stations=331")
              ? { data: [] }
              : tail
            : station332;
      return Response.json(body);
    });
    const relay = createFieldKitRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const active = await relay(new Request(`${app}/api/fieldkit?station=332`));
    expect(active.status).toBe(200);
    expect((await active.json()).stationId).toBe(332);
    const fetchesAfterActive = fetcher.mock.calls.length;
    const discovered = await relay(new Request(`${app}/api/fieldkit?station=331`));
    expect(discovered.status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(fetchesAfterActive);
    const before = fetcher.mock.calls.length;
    const rejected = await relay(new Request(`${app}/api/fieldkit?station=123456`));
    expect(rejected.status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(before);
    expect(urls(fetcher).some((url) => url.includes("123456") || url.includes("999001"))).toBe(
      false,
    );
  });

  it("rejects an arbitrary USGS site before any upstream fetch", async () => {
    const fetcher = vi.fn();
    const proxy = createUsgsProxy(createMemoryRelayStore(), fetcher);
    for (const site of ["USGS-99999999", "USGS-013765621"]) {
      const response = await proxy(
        new Request(`${app}/api/usgs-proxy?bbox=${nycBbox}&monitoring_location_id=${site}`),
      );
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("SITE_NOT_ALLOWED");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("calls USGS only for the allowlisted bridge site", async () => {
    const discovered = {
      type: "FeatureCollection",
      features: [
        {
          id: "USGS-01376534",
          properties: {
            id: "USGS-01376534",
            monitoring_location_name: "Harbor",
            site_type_code: "ST",
          },
          geometry: { coordinates: [-74.12, 40.54] },
        },
      ],
      links: [],
    };
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      Response.json(String(input).includes("monitoring-locations") ? discovered : empty),
    );
    const proxy = createUsgsProxy(createMemoryRelayStore(), fetcher);
    const bridge = await proxy(
      new Request(`${app}/api/usgs-proxy?bbox=${nycBbox}&monitoring_location_id=USGS-01376562`),
    );
    expect(bridge.status).toBe(200);
    expect(urls(fetcher).some((url) => url.includes("monitoring_location_id=USGS-01376562"))).toBe(
      true,
    );
    const listed = await proxy(
      new Request(`${app}/api/usgs-proxy?collection=monitoring-locations&bbox=${nycBbox}`),
    );
    expect(listed.status).toBe(200);
    const follow = await proxy(
      new Request(`${app}/api/usgs-proxy?bbox=${nycBbox}&monitoring_location_id=USGS-01376534`),
    );
    // Even a discovered site is not a visitor-selectable filter: only the bridge site is relayed.
    expect(follow.status).toBe(403);
    expect(urls(fetcher).some((url) => url.includes("monitoring_location_id=USGS-01376534"))).toBe(
      false,
    );
    const before = fetcher.mock.calls.length;
    const otherCell = await proxy(
      new Request(`${app}/api/usgs-proxy?bbox=${islandBbox}&monitoring_location_id=USGS-01376534`),
    );
    expect(otherCell.status).toBe(403);
    const unknown = await proxy(
      new Request(`${app}/api/usgs-proxy?bbox=${nycBbox}&monitoring_location_id=USGS-00000001`),
    );
    expect(unknown.status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(before);
    expect(urls(fetcher).every((url) => url.startsWith("https://api.waterdata.usgs.gov/"))).toBe(
      true,
    );
  });

  it("budgets USGS upstream calls per client and does not fetch past the budget", async () => {
    const fetcher = vi.fn(async () => Response.json(empty));
    const proxy = createUsgsProxy(
      createMemoryRelayStore(),
      fetcher,
      () => 1_700_000_000_000,
      createRequestBudget(1, 60_000),
    );
    const first = `${app}/api/usgs-proxy?bbox=${nycBbox}`;
    const second = `${app}/api/usgs-proxy?bbox=${islandBbox}`;
    expect(
      (await proxy(new Request(first, { headers: { "x-forwarded-for": "203.0.113.10" } }))).status,
    ).toBe(200);
    const blocked = await proxy(
      new Request(second, { headers: { "x-forwarded-for": "203.0.113.10" } }),
    );
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMIT");
    expect(
      (await proxy(new Request(second, { headers: { "x-forwarded-for": "203.0.113.11" } }))).status,
    ).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects an arbitrary GNSS station before any upstream fetch", async () => {
    const fetcher = vi.fn();
    const relay = createGnssRelay(createMemoryRelayStore(), fetcher);
    const response = await relay(
      new Request(`${app}/api/gnss-relay?site=ZZZZ&lat=17.75&lon=-64.7`),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("STATION_NOT_ALLOWED");
    const bare = await relay(new Request(`${app}/api/gnss-relay?site=CRO1`));
    expect(bare.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fetches a GNSS position only after the server discovered that station in the cell", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      if (target.includes("/gps/metadata/sites"))
        return new Response(read("gnss-sites-stcroix.csv"));
      if (target.includes("/gps/data/position/CRO1/"))
        return new Response(read("gnss-position-CRO1.csv"));
      return new Response("no", { status: 500 });
    });
    const relay = createGnssRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const sites = await relay(new Request(`${app}/api/gnss-relay?lat=17.75&lon=-64.7`));
    expect(sites.status).toBe(200);
    expect((await sites.json()).sites.some((site: { id: string }) => site.id === "CRO1")).toBe(
      true,
    );
    const position = await relay(
      new Request(`${app}/api/gnss-relay?site=CRO1&lat=17.75&lon=-64.7`),
    );
    expect(position.status).toBe(200);
    expect((await position.json()).site).toBe("CRO1");
    expect(urls(fetcher).some((url) => url.includes("/gps/data/position/CRO1/"))).toBe(true);
    const before = fetcher.mock.calls.length;
    const rejected = await relay(
      new Request(`${app}/api/gnss-relay?site=ZZZZ&lat=17.75&lon=-64.7`),
    );
    expect(rejected.status).toBe(403);
    const otherCell = await relay(
      new Request(`${app}/api/gnss-relay?site=CRO1&lat=18.458&lon=-66.095`),
    );
    expect(otherCell.status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(before);
    expect(urls(fetcher).some((url) => url.includes("ZZZZ"))).toBe(false);
    expect(urls(fetcher).every((url) => url.startsWith("https://web-services.unavco.org/"))).toBe(
      true,
    );
  });

  it("budgets GNSS upstream calls per client and does not fetch past the budget", async () => {
    const fetcher = vi.fn(async () => new Response("", { status: 404 }));
    const relay = createGnssRelay(
      createMemoryRelayStore(),
      fetcher,
      () => 1_700_000_000_000,
      createRequestBudget(1, 60_000),
    );
    const first = `${app}/api/gnss-relay?lat=17.75&lon=-64.7`;
    const second = `${app}/api/gnss-relay?lat=18.458&lon=-66.095`;
    expect(
      (await relay(new Request(first, { headers: { "x-forwarded-for": "203.0.113.10" } }))).status,
    ).toBe(200);
    const blocked = await relay(
      new Request(second, { headers: { "x-forwarded-for": "203.0.113.10" } }),
    );
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMIT");
    expect(
      (await relay(new Request(second, { headers: { "x-forwarded-for": "203.0.113.11" } }))).status,
    ).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("sargassum outbound allowlist", () => {
  it("rejects hosts, datasets and variables outside the fixed sargassum relays", () => {
    expect(() => assertAomlAfaiUrl("https://example.com/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.json?AFAI[(last)][(18):(19)][(-67):(-66)]")).toThrow();
    expect(() => assertAomlAfaiUrl("https://cwcgom.aoml.noaa.gov/erddap/griddap/not_afai.json?AFAI[(last)][(18):(19)][(-67):(-66)]")).toThrow();
    expect(() => assertOpenMeteoMarineUrl("https://marine-api.open-meteo.com/v1/marine?latitude=18&longitude=-66&hourly=wave_height&forecast_days=8&cell_selection=sea&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601")).toThrow();
    expect(() => assertOpenMeteoForecastUrl("https://api.open-meteo.com/v1/forecast?latitude=18&longitude=-66&hourly=temperature_2m&forecast_days=8&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601")).toThrow();
    expect(() => assertOpenMeteoMarineUrl("https://marine-api.open-meteo.com/v1/marine?latitude=18&longitude=-66&hourly=ocean_current_velocity,ocean_current_direction&forecast_days=8&cell_selection=sea&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601&apikey=secret")).toThrow();
    const window = afaiWindow(18.466, -66.106);
    expect(window).not.toBeNull();
    if (!window) return;
    expect(() => assertAomlAfaiUrl(afaiGriddapUrl("7", window))).not.toThrow();
    const points = forcingGrid(18.466, -66.106);
    expect(() => assertOpenMeteoMarineUrl(openMeteoMarineUrl(points))).not.toThrow();
    expect(() => assertOpenMeteoForecastUrl(openMeteoForecastUrl(points))).not.toThrow();
  });

  it("does not fetch a client-supplied URL", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    const afai = createSargassumAfaiRelay(createMemoryRelayStore(), fetcher);
    const forcing = createSargassumForcingRelay(createMemoryRelayStore(), fetcher);
    expect((await afai(new Request(`${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=7&url=https://evil.example/steal`))).status).toBe(400);
    expect((await forcing(new Request(`${app}/api/sargassum-forcing?lat=18.4&lon=-66.1&url=https://evil.example/steal`))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    const hosts = urls(fetcher);
    expect(hosts.every((url) => url.startsWith("https://cwcgom.aoml.noaa.gov/") || url.startsWith("https://marine-api.open-meteo.com/") || url.startsWith("https://api.open-meteo.com/"))).toBe(true);
  });
});
