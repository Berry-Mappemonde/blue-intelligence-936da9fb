import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  CRW_UPSTREAM_HOSTS,
  isCrwUpstreamHost,
  normalizeRelayRequest,
  OVERPASS_ORIGINS,
  PORT_CALL_TIMEOUT_MS,
  PORT_CALL_USER_AGENT,
  assertInaturalistUpstream,
  assertMacrostratUpstream,
  assertObisUpstream,
  assertOverpassUpstream,
  assertWikipediaUpstream,
  macrostratMapUrl,
  obisRedlistUrl,
  overpassInterpreterUrl,
} from "./bi-relay-policy";
import {
  COOPS_TIMEOUT_MS,
  EO_UPSTREAM_HOSTS,
  assertCmemsPointUpstream,
  isAllowlistedCoopsHost,
  isAllowlistedEoHost,
} from "./bi-relay-policy";
import { buildEoWmtsCatalog } from "./cmems-gibs-catalog";
import { createCmemsPointRelay } from "./cmems-point-route.server";
import { CDSE_TOKEN_URL, EARTHDATA_URS_TOKENS_URL } from "./eo-credentials.server";
import { createCoopsRelay } from "./coops-relay.server";
import {
  assertHypoxiaUpstreamUrl,
  HYPOXIA_NDBC_ORIGIN,
  HYPOXIA_USGS_ORIGIN,
} from "./bi-relay-policy";
import { createCoastWatchChlRelay } from "./coastwatch-chl-relay.server";
import { COASTWATCH_RELAY_TIMEOUT_MS } from "./bi-relay-policy";
import { createFieldKitRelay } from "./fieldkit-relay.server";
import { createGnssRelay } from "./geo-relays.server";
import { createHypoxiaRelay } from "./hypoxia-relay.server";
import { createMemoryRelayStore } from "./relay-store";
import { createRequestBudget } from "./relay-budget";
import { createUsgsProxy } from "./usgs-proxy.server";
import {
  assertAomlAfaiUrl,
  assertOpenMeteoForecastUrl,
  assertOpenMeteoMarineUrl,
} from "./bi-relay-policy";
import { createSargassumAfaiRelay, createSargassumForcingRelay } from "./sargassum-relay.server";
import { afaiGriddapUrl, afaiWindow } from "./sargassum-afai";
import { forcingGrid, openMeteoForecastUrl, openMeteoMarineUrl } from "./sargassum-forcing";
import { assertSaltIntrusionUpstream } from "./bi-relay-policy";
import { createSaltIntrusionRelay } from "./salt-intrusion-relay.server";
import {
  SAL_DUST_TIMEOUT_MS,
  assertAeronetUpstream,
  assertCamsAirQualityUpstream,
  buildAeronetDailyUrl,
  buildCamsAirQualityUrl,
} from "./bi-relay-policy";
import { createSedimentRelay } from "./sediment-relay.server";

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

  it("calls NOAA CO-OPS only on the allowlisted host and chooses the station itself", async () => {
    expect(COOPS_TIMEOUT_MS).toBe(8_000);
    expect(isAllowlistedCoopsHost("api.tidesandcurrents.noaa.gov")).toBe(true);
    expect(isAllowlistedCoopsHost("API.TIDESANDCURRENTS.NOAA.GOV")).toBe(true);
    expect(isAllowlistedCoopsHost("tidesandcurrents.noaa.gov")).toBe(false);
    expect(isAllowlistedCoopsHost("api.tidesandcurrents.noaa.gov.evil.test")).toBe(false);
    const blocked = vi.fn();
    const relay = createCoopsRelay(createMemoryRelayStore(), blocked);
    for (const url of [
      `${app}/api/coops?lat=18.46&lon=-66.11&url=https://example.test/stations.json`,
      `${app}/api/coops?lat=18.46&lon=-66.11&station=8518750`,
      `${app}/api/coops?lat=18.46&lon=-66.11&station=9755371`,
    ]) {
      const response = await relay(new Request(url));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("INVALID_INPUT");
    }
    expect(
      (await relay(new Request(`${app}/api/coops?lat=18.46&lon=-66.11`, { method: "POST" })))
        .status,
    ).toBe(405);
    expect(blocked).not.toHaveBeenCalled();

    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(new URL(target).origin).toBe("https://api.tidesandcurrents.noaa.gov");
      if (target.includes("/stations.json")) return new Response(read("coops-stations.json"));
      if (target.includes("/datums.json")) return new Response(read("coops-datums-9755371.json"));
      if (target.includes("sealvltrends.json"))
        return new Response(read("coops-sealvltrends-9755371.json"));
      if (target.includes("product=water_level"))
        return new Response(read("coops-water-level-sentinels.json"));
      if (target.includes("product=predictions"))
        return new Response(read("coops-predictions-9755371.json"));
      return new Response("no", { status: 500 });
    });
    const live = createCoopsRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-04T03:00:00Z"),
    );
    const response = await live(new Request(`${app}/api/coops?lat=18.46&lon=-66.11`));
    expect(response.status).toBe(200);
    expect(response.headers.get("X-BI-Timeout-Ms")).toBe("8000");
    const body = await response.json();
    expect(body.sampled).toEqual({ lat: 18.5, lon: -66.1 });
    expect(body.station.id).toBe("9755371");
    expect(body.waterLevel.valueM).toBeNull();
    expect(body.waterLevel.valueReason).toBe("sentinel");
    expect(body.datums.gtM).toBeCloseTo(0.481);
    expect(body.trend.mmPerYr).toBeCloseTo(0.85 * 2.54);
    expect(body.trend.reason).toBe("converted_inches_per_decade");
    const called = urls(fetcher);
    expect(called.every((url) => url.startsWith("https://api.tidesandcurrents.noaa.gov/"))).toBe(
      true,
    );
    expect(called.some((url) => url.includes("/stations/9755371/datums.json"))).toBe(true);
    expect(
      called.some((url) => url.includes("product=water_level") && url.includes("station=9755371")),
    ).toBe(true);
    expect(
      called.some((url) => url.includes("product=predictions") && url.includes("interval=hilo")),
    ).toBe(true);
    expect(
      called.some((url) => url.endsWith("/8518750.json") || url.includes("station=8518750")),
    ).toBe(false);
    const calls = fetcher.mock.calls.length;
    const cached = await live(new Request(`${app}/api/coops?lat=18.51&lon=-66.09`));
    expect(cached.status).toBe(200);
    expect((await cached.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(calls);

    const emptyFetcher = vi.fn(async () => Response.json({ count: 0, stations: [] }));
    const empty = createCoopsRelay(
      createMemoryRelayStore(),
      emptyFetcher as unknown as typeof fetch,
    );
    const none = await empty(new Request(`${app}/api/coops?lat=0&lon=0`));
    expect(none.status).toBe(200);
    expect((await none.json()).stationReason).toBe("NO_STATION");
    expect(emptyFetcher).toHaveBeenCalledTimes(1);
    expect(urls(emptyFetcher)[0]).toContain("/stations.json");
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

  it("allowlists only the fixed hypoxia USGS and NDBC reads", () => {
    expect(assertHypoxiaUpstreamUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/iv/?format=json`).pathname).toBe(
      "/nwis/iv/",
    );
    expect(assertHypoxiaUpstreamUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/site/?format=rdb`).pathname).toBe(
      "/nwis/site/",
    );
    expect(
      assertHypoxiaUpstreamUrl(`${HYPOXIA_NDBC_ORIGIN}/data/latest_obs/latest_obs.txt`).pathname,
    ).toBe("/data/latest_obs/latest_obs.txt");
    for (const raw of [
      "https://evil.test/nwis/iv/",
      "http://waterservices.usgs.gov/nwis/iv/",
      "https://waterservices.usgs.gov/nwis/stat/",
      "https://www.ndbc.noaa.gov/data/realtime2/SJNP4.txt",
      "https://api.waterdata.usgs.gov/ogcapi/v0/collections",
    ]) {
      expect(() => assertHypoxiaUpstreamUrl(raw)).toThrow();
    }
  });

  it("does not fetch a client-supplied hypoxia URL", async () => {
    const fetcher = vi.fn();
    const relay = createHypoxiaRelay(createMemoryRelayStore(), fetcher);
    const response = await relay(
      new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105&url=https://evil.test/nwis/iv/`),
    );
    expect(response.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("calls hypoxia upstreams only on the allowlisted paths", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      assertHypoxiaUpstreamUrl(target);
      if (target.includes("/nwis/site/")) return new Response(read("hypoxia-nwis-sites-pr.rdb"));
      if (target.includes("/nwis/iv/")) return new Response(read("hypoxia-nwis-iv-pr.json"));
      return new Response(read("hypoxia-ndbc-latest-obs.txt"));
    });
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-04T03:00:00.000Z"),
    );
    const response = await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`));
    expect(response.status).toBe(200);
    const called = urls(fetcher);
    expect(called.length).toBeGreaterThan(0);
    expect(
      called.every(
        (url) => url.startsWith(HYPOXIA_USGS_ORIGIN) || url.startsWith(HYPOXIA_NDBC_ORIGIN),
      ),
    ).toBe(true);
    expect(called.some((url) => url.includes("00301"))).toBe(false);
    expect((await response.json()).limits.declaresDeadZone).toBe(false);
  });

  it("budgets hypoxia upstream calls per client", async () => {
    const emptyRdb =
      "agency_cd\tsite_no\tstation_nm\tsite_tp_cd\tdec_lat_va\tdec_long_va\n5s\t15s\t50s\t7s\t16s\t16s\n";
    const emptyNdbc = "#STN LAT LON YYYY MM DD hh mm WTMP\n#text deg deg yr mo d h m degC\n";
    const fetcher = vi.fn(
      async (url: string) =>
        new Response(String(url).includes("latest_obs") ? emptyNdbc : emptyRdb),
    );
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
      createRequestBudget(1, 60_000),
    );
    expect(
      (
        await relay(
          new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`, {
            headers: { "x-forwarded-for": "203.0.113.10" },
          }),
        )
      ).status,
    ).toBe(200);
    const calls = fetcher.mock.calls.length;
    const blocked = await relay(
      new Request(`${app}/api/hypoxia?lat=40.700&lon=-74.020`, {
        headers: { "x-forwarded-for": "203.0.113.10" },
      }),
    );
    expect(blocked.status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect(
      (
        await relay(
          new Request(`${app}/api/hypoxia?lat=40.700&lon=-74.020`, {
            headers: { "x-forwarded-for": "203.0.113.11" },
          }),
        )
      ).status,
    ).toBe(200);
  });

  it("rejects a CoastWatch client URL before any upstream fetch", async () => {
    const lines = read("coastwatch-chl-sanjuan-harbor.csv").trim().split(/\r?\n/);
    const lastOnly = `${lines[0]}\n${lines[1]}\n${lines[lines.length - 1]}\n`;
    const fetcher = vi.fn(async (url: string) => {
      expect(String(url).startsWith("https://coastwatch.noaa.gov/")).toBe(true);
      expect(String(url)).not.toContain("pfeg");
      expect(String(url)).not.toContain("pacioos");
      return new Response(
        String(url).includes("(last)") ? lastOnly : read("coastwatch-chl-sanjuan-harbor.csv"),
        { status: 200 },
      );
    });
    const relay = createCoastWatchChlRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const response = await relay(
      new Request(
        `${app}/api/coastwatch-chl?lat=18.4655&lon=-66.1057&url=https://coastwatch.pfeg.noaa.gov/erddap`,
      ),
    );
    expect(response.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    expect(COASTWATCH_RELAY_TIMEOUT_MS).toBe(8_000);
    const allowed = await relay(new Request(`${app}/api/coastwatch-chl?lat=90&lon=0`));
    expect(allowed.status).toBe(200);
    expect(urls(fetcher).every((url) => url.startsWith("https://coastwatch.noaa.gov/"))).toBe(true);
    expect(urls(fetcher).some((url) => url.includes("pfeg") || url.includes("pacioos"))).toBe(
      false,
    );
  });

  it("rejects a sediment client URL before any upstream fetch", async () => {
    const fetcher = vi.fn();
    const relay = createSedimentRelay(createMemoryRelayStore(), fetcher);
    const response = await relay(
      new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133&url=https://example.com`),
    );
    expect(response.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fetches sediment sources only from the fixed hosts", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes("marine-api.open-meteo.com"))
        return new Response(read("open-meteo-marine-44065.json"), {
          headers: { "content-type": "application/json" },
        });
      if (target.includes("latest-continuous"))
        return new Response(read("usgs-nyc-turbidity-latest.json"), {
          headers: { "content-type": "application/json" },
        });
      if (target.includes("monitoring-locations"))
        return new Response(read("usgs-turbidity-location-names.json"), {
          headers: { "content-type": "application/json" },
        });
      if (target.endsWith("44065.txt"))
        return new Response(read("ndbc-44065-realtime2.txt"), {
          headers: { "content-type": "text/plain" },
        });
      return new Response("missing", { status: 404 });
    });
    const relay = createSedimentRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const response = await relay(new Request(`${app}/api/sediment-budget?lat=40.544&lon=-74.133`));
    expect(response.status).toBe(200);
    expect(
      urls(fetcher).every(
        (url) =>
          url.startsWith("https://www.ndbc.noaa.gov/data/realtime2/") ||
          url.startsWith("https://marine-api.open-meteo.com/v1/marine?") ||
          url.startsWith("https://api.waterdata.usgs.gov/ogcapi/v0/collections/"),
      ),
    ).toBe(true);
    expect(urls(fetcher).some((url) => url.includes("44065.txt"))).toBe(true);
  });
});

describe("sargassum outbound allowlist", () => {
  it("rejects hosts, datasets and variables outside the fixed sargassum relays", () => {
    expect(() =>
      assertAomlAfaiUrl(
        "https://example.com/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.json?AFAI[(last)][(18):(19)][(-67):(-66)]",
      ),
    ).toThrow();
    expect(() =>
      assertAomlAfaiUrl(
        "https://cwcgom.aoml.noaa.gov/erddap/griddap/not_afai.json?AFAI[(last)][(18):(19)][(-67):(-66)]",
      ),
    ).toThrow();
    expect(() =>
      assertOpenMeteoMarineUrl(
        "https://marine-api.open-meteo.com/v1/marine?latitude=18&longitude=-66&hourly=wave_height&forecast_days=8&cell_selection=sea&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601",
      ),
    ).toThrow();
    expect(() =>
      assertOpenMeteoForecastUrl(
        "https://api.open-meteo.com/v1/forecast?latitude=18&longitude=-66&hourly=temperature_2m&forecast_days=8&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601",
      ),
    ).toThrow();
    expect(() =>
      assertOpenMeteoMarineUrl(
        "https://marine-api.open-meteo.com/v1/marine?latitude=18&longitude=-66&hourly=ocean_current_velocity,ocean_current_direction&forecast_days=8&cell_selection=sea&timezone=GMT&wind_speed_unit=ms&timeformat=iso8601&apikey=secret",
      ),
    ).toThrow();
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
    expect(
      (
        await afai(
          new Request(
            `${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=7&url=https://evil.example/steal`,
          ),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await forcing(
          new Request(
            `${app}/api/sargassum-forcing?lat=18.4&lon=-66.1&url=https://evil.example/steal`,
          ),
        )
      ).status,
    ).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    const hosts = urls(fetcher);
    expect(
      hosts.every(
        (url) =>
          url.startsWith("https://cwcgom.aoml.noaa.gov/") ||
          url.startsWith("https://marine-api.open-meteo.com/") ||
          url.startsWith("https://api.open-meteo.com/"),
      ),
    ).toBe(true);
  });
});

describe("saltwater outbound allowlist", () => {
  const sanJuan = `${app}/api/salt-intrusion?lat=18.4655&lon=-66.1057`;
  const allowed = new Set([
    "api.waterdata.usgs.gov",
    "waterservices.usgs.gov",
    "api.tidesandcurrents.noaa.gov",
  ]);

  it("rejects a client URL, a non-GET, and excluded feeds before any fetch", async () => {
    const fetcher = vi.fn();
    const relay = createSaltIntrusionRelay(
      createMemoryRelayStore(),
      fetcher,
      () => 1_700_000_000_000,
    );
    expect((await relay(new Request(sanJuan, { method: "POST" }))).status).toBe(405);
    expect((await relay(new Request(`${sanJuan}&url=https://evil.example`))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    for (const target of [
      "https://evil.example/nwis/iv/",
      "https://waterservices.usgs.gov/nwis/gwlevels/?format=json",
      "https://waterservices.usgs.gov/nwis/iv/?format=json&parameterCd=90410",
      "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=salinity&station=8518750",
    ]) {
      expect(() => assertSaltIntrusionUpstream(target)).toThrow();
    }
  });

  it("fetches only the fixed USGS and CO-OPS hosts", async () => {
    const fetcher = vi.fn(async () => Response.json({}));
    const relay = createSaltIntrusionRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
    );
    expect((await relay(new Request(sanJuan))).status).toBe(200);
    const called = urls(fetcher);
    expect(called.length).toBeGreaterThan(0);
    expect(called.every((url) => allowed.has(new URL(url).hostname))).toBe(true);
    expect(called.some((url) => /gwlevels|90410|product=salinity/i.test(url))).toBe(false);
  });
});

describe("Saharan dust / SAL outbound allowlist", () => {
  it("accepts only the fixed AERONET daily-mean URLs", () => {
    for (const site of ["Cape_San_Juan", "La_Parguera", "Ragged_Point", "Barbados"] as const) {
      for (const level of ["1.5", "2.0"] as const) {
        const url = buildAeronetDailyUrl(site, level, "2026-nd");
        expect(assertAeronetUpstream(url).origin).toBe("https://aeronet.gsfc.nasa.gov");
        expect(url).toContain("AVG=20");
        expect(url).toContain(level === "1.5" ? "AOD15=1" : "AOD20=1");
        expect(url).not.toContain(level === "1.5" ? "AOD20=" : "AOD15=");
      }
    }
    expect(buildAeronetDailyUrl("Ragged_Point", "2.0", "2020-06")).toContain("year=2020");
  });

  it("rejects a client-supplied AERONET host, path, site or URL before any fetch", () => {
    expect(() =>
      assertAeronetUpstream(
        "https://evil.example/cgi-bin/print_web_data_v3?site=Cape_San_Juan&AVG=20&AOD15=1&if_no_html=1&year=2026&month=11&day=1&year2=2026&month2=12&day2=31",
      ),
    ).toThrow(/origin/i);
    expect(() =>
      assertAeronetUpstream("https://aeronet.gsfc.nasa.gov/cgi-bin/other?site=Cape_San_Juan"),
    ).toThrow(/path/i);
    expect(() =>
      assertAeronetUpstream(
        `${buildAeronetDailyUrl("Cape_San_Juan", "1.5", "2026-nd")}&url=https://evil.example`,
      ),
    ).toThrow(/parameter/i);
    expect(() => buildAeronetDailyUrl("Evil_Site" as "Cape_San_Juan", "1.5", "2026-nd")).toThrow();
    const allPoints = buildAeronetDailyUrl("Cape_San_Juan", "1.5", "2026-nd").replace(
      "AVG=20",
      "AVG=10",
    );
    expect(() => assertAeronetUpstream(allPoints)).toThrow(/AVG=20/);
    expect(SAL_DUST_TIMEOUT_MS).toBe(8_000);
  });

  it("accepts only the fixed CAMS global hourly URL and rejects Europe, keys and extra variables", () => {
    const url = buildCamsAirQualityUrl(18.4655, -66.1057);
    const parsed = assertCamsAirQualityUpstream(url);
    expect(parsed.origin).toBe("https://air-quality-api.open-meteo.com");
    expect(parsed.searchParams.get("domains")).toBe("cams_global");
    expect(parsed.searchParams.get("hourly")).toBe("dust,pm2_5,pm10,aerosol_optical_depth");
    expect(parsed.searchParams.get("latitude")).toBe("18.4655");
    expect(parsed.searchParams.get("longitude")).toBe("-66.1057");
    expect(parsed.searchParams.get("past_hours")).toBe("36");
    expect(() =>
      assertCamsAirQualityUpstream(url.replace("domains=cams_global", "domains=cams_europe")),
    ).toThrow(/cams_global/);
    expect(() => assertCamsAirQualityUpstream(`${url}&apikey=secret`)).toThrow(/parameter/i);
    expect(() =>
      assertCamsAirQualityUpstream(
        url.replace("hourly=dust%2Cpm2_5%2Cpm10%2Caerosol_optical_depth", "hourly=ozone"),
      ),
    ).toThrow(/hourly/i);
    expect(() => buildCamsAirQualityUrl(91, 0)).toThrow();
  });
});

describe("CRW upstream hosts", () => {
  it("allowlists only coralreefwatch.noaa.gov and coastwatch.noaa.gov", () => {
    expect([...CRW_UPSTREAM_HOSTS]).toEqual(["coralreefwatch.noaa.gov", "coastwatch.noaa.gov"]);
    expect(isCrwUpstreamHost("coralreefwatch.noaa.gov")).toBe(true);
    expect(isCrwUpstreamHost("coastwatch.noaa.gov")).toBe(true);
    expect(isCrwUpstreamHost("CORALREEFWATCH.NOAA.GOV.")).toBe(true);
    expect(isCrwUpstreamHost("coralreefwatch.noaa.gov.evil.com")).toBe(false);
    expect(isCrwUpstreamHost("coastwatch.pfeg.noaa.gov")).toBe(false);
    expect(isCrwUpstreamHost("example.com")).toBe(false);
  });

  it("keeps /api/crw off the published Blue Intelligence proxy", () => {
    expect(() => normalizeRelayRequest(new Request(`${app}/api/crw`))).toThrow(/not published/);
  });
});

describe("NHC upstream allowlist", () => {
  it("allows only the fixed www.nhc.noaa.gov storm products", async () => {
    const { NHC_UPSTREAM_ORIGIN, NHC_UPSTREAM_PATHS, assertNhcUpstream, RelayError } =
      await import("./bi-relay-policy");
    expect(NHC_UPSTREAM_ORIGIN).toBe("https://www.nhc.noaa.gov");
    expect([...NHC_UPSTREAM_PATHS]).toEqual(["/CurrentStorms.json", "/index-at.xml"]);
    expect(() => assertNhcUpstream("https://www.nhc.noaa.gov/CurrentStorms.json")).not.toThrow();
    expect(() => assertNhcUpstream("https://www.nhc.noaa.gov/index-at.xml")).not.toThrow();
    for (const url of [
      "https://nhc.noaa.gov/CurrentStorms.json",
      "https://evil.example/CurrentStorms.json",
      "https://www.nhc.noaa.gov/other.json",
      "https://www.nhc.noaa.gov/CurrentStorms.json?url=https://evil.example",
      "http://www.nhc.noaa.gov/CurrentStorms.json",
      "not a url",
    ]) {
      expect(() => assertNhcUpstream(url)).toThrow(RelayError);
    }
  });
});

describe("port call upstream allowlist", () => {
  it("adds fixed hosts without publishing them on the Blue Intelligence proxy", () => {
    expect(PORT_CALL_TIMEOUT_MS).toBe(8_000);
    expect(PORT_CALL_USER_AGENT).toBe("BlueIntelligence-LandfallLedger/1.0");
    expect(OVERPASS_ORIGINS.primary).toBe("https://overpass-api.de");
    expect(OVERPASS_ORIGINS.fallback).toBe("https://overpass.openstreetmap.fr");
    expect(() =>
      normalizeRelayRequest(new Request(`${app}/api/overpass?lat=18.4655&lon=-66.1057`)),
    ).toThrow(/not published/);
    expect(() => normalizeRelayRequest(new Request(`${app}/api/macrostrat`))).toThrow(
      /not published/,
    );
    expect(() => normalizeRelayRequest(new Request(`${app}/api/wikipedia`))).toThrow(
      /not published/,
    );
    expect(() => normalizeRelayRequest(new Request(`${app}/api/obis`))).toThrow(/not published/);
    expect(() => normalizeRelayRequest(new Request(`${app}/api/inaturalist`))).toThrow(
      /not published/,
    );
    expect(() =>
      assertOverpassUpstream(
        overpassInterpreterUrl(OVERPASS_ORIGINS.primary, "marketplace", 18.4655, -66.1057),
      ),
    ).not.toThrow();
    expect(() =>
      assertOverpassUpstream("https://overpass-api.de/api/interpreter?data=out;"),
    ).toThrow();
    expect(() => assertMacrostratUpstream(macrostratMapUrl(18.4655, -66.1057))).not.toThrow();
    expect(() =>
      assertMacrostratUpstream(
        "https://evil.example/api/v2/geologic_units/map?lat=18.4655&lng=-66.1057",
      ),
    ).toThrow();
    expect(() =>
      assertWikipediaUpstream(
        "https://en.wikipedia.org/api/rest_v1/page/summary/Capitol_of_Puerto_Rico",
      ),
    ).not.toThrow();
    expect(() =>
      assertWikipediaUpstream(
        "https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=18.4655|-66.1057&gsradius=5000&gslimit=8&format=json&url=https://evil.example",
      ),
    ).toThrow();
    expect(() => assertObisUpstream(obisRedlistUrl(18.4655, -66.1057))).not.toThrow();
    expect(() =>
      assertObisUpstream("https://api.obis.org/v3/occurrence?scientificname=Chelonia%20mydas"),
    ).toThrow();
    expect(() =>
      assertInaturalistUpstream(
        "https://api.inaturalist.org/v1/observations/species_counts?lat=18.4655&lng=-66.1057&locale=en&per_page=10&radius=5&taxon_id=47126",
      ),
    ).not.toThrow();
    expect(() =>
      assertInaturalistUpstream(
        "https://api.inaturalist.org/v1/observations/species_counts?lat=18.4655&lng=-66.1057&locale=en&per_page=10&radius=50&taxon_id=47126",
      ),
    ).toThrow();
  });
});

describe("Earth observation outbound allowlist", () => {
  it("matches only the configured Earth observation hosts", () => {
    const targets = [
      CDSE_TOKEN_URL,
      EARTHDATA_URS_TOKENS_URL,
      ...buildEoWmtsCatalog().map((layer) => layer.urlTemplate),
    ];
    for (const target of targets) {
      expect(isAllowlistedEoHost(new URL(target).hostname)).toBe(true);
    }
    expect(EO_UPSTREAM_HOSTS).toEqual([
      "wmts.marine.copernicus.eu",
      "gibs.earthdata.nasa.gov",
      "identity.dataspace.copernicus.eu",
      "urs.earthdata.nasa.gov",
      "sh.dataspace.copernicus.eu",
      "catalogue.dataspace.copernicus.eu",
      "stac.dataspace.copernicus.eu",
      "cmr.earthdata.nasa.gov",
      "eonet.gsfc.nasa.gov",
      "power.larc.nasa.gov",
      "api.nasa.gov",
      "firms.modaps.eosdis.nasa.gov",
      "openveda.cloud",
      "harmony.earthdata.nasa.gov",
      "seabass.gsfc.nasa.gov",
      "gpm1.gesdisc.eosdis.nasa.gov",
    ]);
    for (const host of EO_UPSTREAM_HOSTS) {
      expect(isAllowlistedEoHost(host.toUpperCase())).toBe(true);
      expect(isAllowlistedEoHost(`${host}.example.org`)).toBe(false);
    }
  });

  it("rejects non-GET and invalid coordinates and caches validated point reads for 24 hours", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ features: [{ properties: { value: -4.8, uncertainty: 0.9 } }] }),
      );
    const relay = createCmemsPointRelay(createMemoryRelayStore(), fetcher);
    const url = `${app}/api/cmems-point?lat=18.4598&lon=-66.0876`;
    const post = await relay(new Request(url, { method: "POST" }));
    expect(post.status).toBe(405);
    expect(post.headers.get("Allow")).toBe("GET");
    expect((await relay(new Request(`${url}&lat=0`))).status).toBe(400);
    expect((await relay(new Request(`${app}/api/cmems-point?lat=18.4598`))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();

    const first = await relay(new Request(url));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      status: "ok",
      provenanceMode: "live",
      sdb100m: { depthMslMeters: 4.8, uncertaintyMeters: 0.9, notForNavigation: true },
      cache: { ttlSeconds: 86_400, hit: false },
    });
    const upstream = String(fetcher.mock.calls[0]?.[0]);
    expect(assertCmemsPointUpstream(upstream).searchParams.get("REQUEST")).toBe("GetFeatureInfo");
    expect(() => assertCmemsPointUpstream(`${upstream}&REQUEST=GetCapabilities`)).toThrow();
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "GET", redirect: "manual" });
    const second = await relay(new Request(url));
    expect(await second.json()).toMatchObject({ cache: { hit: true } });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
