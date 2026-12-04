import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CRW_UPSTREAM_HOSTS, isCrwUpstreamHost, normalizeRelayRequest } from "./bi-relay-policy";
import { COOPS_TIMEOUT_MS, isAllowlistedCoopsHost } from "./bi-relay-policy";
import { createCoopsRelay } from "./coops-relay.server";
import { assertHypoxiaUpstreamUrl, HYPOXIA_NDBC_ORIGIN, HYPOXIA_USGS_ORIGIN } from "./bi-relay-policy";
import { createFieldKitRelay } from "./fieldkit-relay.server";
import { createGnssRelay } from "./geo-relays.server";
import { createHypoxiaRelay } from "./hypoxia-relay.server";
import { createMemoryRelayStore } from "./relay-store";
import { createRequestBudget } from "./relay-budget";
import { createUsgsProxy } from "./usgs-proxy.server";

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
    expect((await relay(new Request(`${app}/api/coops?lat=18.46&lon=-66.11`, { method: "POST" }))).status).toBe(405);
    expect(blocked).not.toHaveBeenCalled();

    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(new URL(target).origin).toBe("https://api.tidesandcurrents.noaa.gov");
      if (target.includes("/stations.json")) return new Response(read("coops-stations.json"));
      if (target.includes("/datums.json")) return new Response(read("coops-datums-9755371.json"));
      if (target.includes("sealvltrends.json")) return new Response(read("coops-sealvltrends-9755371.json"));
      if (target.includes("product=water_level")) return new Response(read("coops-water-level-sentinels.json"));
      if (target.includes("product=predictions")) return new Response(read("coops-predictions-9755371.json"));
      return new Response("no", { status: 500 });
    });
    const live = createCoopsRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch, () => Date.parse("2026-12-04T03:00:00Z"));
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
    expect(called.every((url) => url.startsWith("https://api.tidesandcurrents.noaa.gov/"))).toBe(true);
    expect(called.some((url) => url.includes("/stations/9755371/datums.json"))).toBe(true);
    expect(called.some((url) => url.includes("product=water_level") && url.includes("station=9755371"))).toBe(true);
    expect(called.some((url) => url.includes("product=predictions") && url.includes("interval=hilo"))).toBe(true);
    expect(called.some((url) => url.endsWith("/8518750.json") || url.includes("station=8518750"))).toBe(false);
    const calls = fetcher.mock.calls.length;
    const cached = await live(new Request(`${app}/api/coops?lat=18.51&lon=-66.09`));
    expect(cached.status).toBe(200);
    expect((await cached.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(calls);

    const emptyFetcher = vi.fn(async () => Response.json({ count: 0, stations: [] }));
    const empty = createCoopsRelay(createMemoryRelayStore(), emptyFetcher as unknown as typeof fetch);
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
    expect(assertHypoxiaUpstreamUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/iv/?format=json`).pathname).toBe("/nwis/iv/");
    expect(assertHypoxiaUpstreamUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/site/?format=rdb`).pathname).toBe("/nwis/site/");
    expect(assertHypoxiaUpstreamUrl(`${HYPOXIA_NDBC_ORIGIN}/data/latest_obs/latest_obs.txt`).pathname).toBe(
      "/data/latest_obs/latest_obs.txt",
    );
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
    const response = await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105&url=https://evil.test/nwis/iv/`));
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
    expect(called.every((url) => url.startsWith(HYPOXIA_USGS_ORIGIN) || url.startsWith(HYPOXIA_NDBC_ORIGIN))).toBe(true);
    expect(called.some((url) => url.includes("00301"))).toBe(false);
    expect((await response.json()).limits.declaresDeadZone).toBe(false);
  });

  it("budgets hypoxia upstream calls per client", async () => {
    const emptyRdb = "agency_cd\tsite_no\tstation_nm\tsite_tp_cd\tdec_lat_va\tdec_long_va\n5s\t15s\t50s\t7s\t16s\t16s\n";
    const emptyNdbc = "#STN LAT LON YYYY MM DD hh mm WTMP\n#text deg deg yr mo d h m degC\n";
    const fetcher = vi.fn(async (url: string) => new Response(String(url).includes("latest_obs") ? emptyNdbc : emptyRdb));
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
      createRequestBudget(1, 60_000),
    );
    expect((await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`, { headers: { "x-forwarded-for": "203.0.113.10" } }))).status).toBe(200);
    const calls = fetcher.mock.calls.length;
    const blocked = await relay(new Request(`${app}/api/hypoxia?lat=40.700&lon=-74.020`, { headers: { "x-forwarded-for": "203.0.113.10" } }));
    expect(blocked.status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect((await relay(new Request(`${app}/api/hypoxia?lat=40.700&lon=-74.020`, { headers: { "x-forwarded-for": "203.0.113.11" } }))).status).toBe(200);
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
    const { NHC_UPSTREAM_ORIGIN, NHC_UPSTREAM_PATHS, assertNhcUpstream, RelayError } = await import("./bi-relay-policy");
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
