import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertHypoxiaUpstreamUrl,
  HYPOXIA_NDBC_ORIGIN,
  HYPOXIA_RELAY_TIMEOUT_MS,
  HYPOXIA_USGS_ORIGIN,
} from "./bi-relay-policy";
import { createHypoxiaRelay, hypoxiaSearchBoxes } from "./hypoxia-relay.server";
import { createRequestBudget } from "./relay-budget";
import { createMemoryRelayStore } from "./relay-store";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function recordedFetcher() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const target = String(url);
    assertHypoxiaUpstreamUrl(target);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-api-key")).toBeNull();
    expect((init?.method ?? "GET").toUpperCase()).toBe("GET");
    expect(init?.redirect).toBe("manual");
    if (target.includes("/nwis/site/")) {
      const box = new URL(target).searchParams.get("bBox") ?? "";
      const south = Number(box.split(",")[1]);
      return new Response(
        read(south < 30 ? "hypoxia-nwis-sites-pr.rdb" : "hypoxia-nwis-sites-ny.rdb"),
        { status: 200 },
      );
    }
    if (target.includes("/nwis/iv/")) {
      const sites = new URL(target).searchParams.get("sites") ?? "";
      return new Response(
        read(sites.includes("50048565") ? "hypoxia-nwis-iv-pr.json" : "hypoxia-nwis-iv-ny.json"),
        { status: 200 },
      );
    }
    return new Response(read("hypoxia-ndbc-latest-obs.txt"), { status: 200 });
  });
}

describe("coastal hypoxia relay", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses an 8 s timeout", () => {
    expect(HYPOXIA_RELAY_TIMEOUT_MS).toBe(8000);
  });

  it("splits a search box across the antimeridian", () => {
    const boxes = hypoxiaSearchBoxes(0, 179.9);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]?.[2]).toBe(180);
    expect(boxes[1]?.[0]).toBe(-180);
  });

  it("rejects anything except one lat and one lon before fetching", async () => {
    const fetcher = vi.fn();
    const relay = createHypoxiaRelay(createMemoryRelayStore(), fetcher);
    const post = await relay(
      new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`, { method: "POST" }),
    );
    expect(post.status).toBe(405);
    for (const query of [
      "lat=91&lon=0",
      "lon=0",
      "lat=1&lat=2&lon=0",
      "lat=1&lon=2&url=https://evil.test/nwis/iv/",
      "lat=1&lon=2&period=P7D",
      "lat=1&lon=2&sites=01302020",
      "lat=1&lon=2&station=SJNP4",
    ]) {
      const response = await relay(new Request(`${app}/api/hypoxia?${query}`));
      expect(response.status).toBe(400);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads the recorded Puerto Rico window from the fixed hosts only", async () => {
    const fetcher = recordedFetcher();
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-04T03:00:00.000Z"),
    );
    const response = await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`));
    expect(response.status).toBe(200);
    const body = await response.json();
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      const parsed = assertHypoxiaUpstreamUrl(url);
      expect([HYPOXIA_USGS_ORIGIN, HYPOXIA_NDBC_ORIGIN]).toContain(parsed.origin);
      expect(url.startsWith("https://")).toBe(true);
    }
    const usgs = urls.filter((url) => url.startsWith(HYPOXIA_USGS_ORIGIN));
    expect(usgs.length).toBeGreaterThan(0);
    for (const url of usgs) {
      const params = new URL(url).searchParams;
      expect(params.get("parameterCd")).toBe("00010,00300,00400");
      expect(params.get("parameterCd")).not.toContain("00301");
    }
    const iv = usgs.find((url) => url.includes("/nwis/iv/"));
    expect(iv).toBeTruthy();
    const ivParams = new URL(iv ?? "").searchParams;
    expect(ivParams.get("period")).toBe("P1D");
    expect(
      ivParams
        .get("sites")
        ?.split(",")
        .every((site) => /^\d{8,15}$/.test(site)),
    ).toBe(true);
    expect(
      body.usgs.sites.some((site: { siteId: string }) => site.siteId === "USGS-50048580"),
    ).toBe(true);
    expect(
      body.usgs.observations.some(
        (row: { siteId: string; parameterCode: string; value: number }) =>
          row.siteId === "USGS-50048580" && row.parameterCode === "00300" && row.value === 0.3,
      ),
    ).toBe(true);
    const stations = body.ndbc.stations as Array<{
      id: string;
      waterTemperatureC: number | null;
      nullReason: string | null;
      distanceKm: number;
    }>;
    expect(stations.map((station) => station.id)).toContain("SJNP4");
    expect(stations.find((station) => station.id === "SJNP4")?.waterTemperatureC).toBe(29.3);
    expect(stations[0]?.id).toBe("41053");
    expect(stations[0]?.waterTemperatureC).toBeNull();
    expect(stations[0]?.nullReason).toBe("ndbc-sentinel-mm");
    expect(stations.map((station) => station.distanceKm)).toEqual(
      [...stations].map((station) => station.distanceKm).sort((a, b) => a - b),
    );
    expect(body.postFlood).toEqual({ moduleId: "M5", status: "not-available-yet", value: null });
    expect(body.limits.declaresDeadZone).toBe(false);
    expect(body.limits.bedMeasured).toBe(false);
    expect(body.limits.stratificationMeasured).toBe(false);
    expect(body.query.period).toBe("P1D");
    expect(body.query.boxDegrees).toBe(0.25);
    expect(JSON.stringify(body)).not.toContain("dead zone");
  });

  it("does not follow an upstream redirect", async () => {
    const fetcher = vi.fn(
      async (_url: string) =>
        new Response("", { status: 302, headers: { Location: "https://evil.test/steal" } }),
    );
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-04T03:00:00.000Z"),
    );
    const response = await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`));
    expect(response.status).toBe(502);
    const urls = fetcher.mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("evil.test"))).toBe(false);
    expect(
      urls.every(
        (url) => url.startsWith(HYPOXIA_USGS_ORIGIN) || url.startsWith(HYPOXIA_NDBC_ORIGIN),
      ),
    ).toBe(true);
  });

  it("stops at the request budget and still serves another client", async () => {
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
    const headers = { "x-forwarded-for": "203.0.113.10" };
    expect(
      (await relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`, { headers }))).status,
    ).toBe(200);
    const calls = fetcher.mock.calls.length;
    const blocked = await relay(new Request(`${app}/api/hypoxia?lat=40.7&lon=-74.02`, { headers }));
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMIT");
    expect(fetcher).toHaveBeenCalledTimes(calls);
    expect(
      (
        await relay(
          new Request(`${app}/api/hypoxia?lat=40.7&lon=-74.02`, {
            headers: { "x-forwarded-for": "203.0.113.11" },
          }),
        )
      ).status,
    ).toBe(200);
  });

  it("returns 504 when the upstream does not answer within 8 s", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
    );
    const relay = createHypoxiaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
      createRequestBudget(5, 60_000),
    );
    const pending = relay(new Request(`${app}/api/hypoxia?lat=18.465&lon=-66.105`));
    await vi.advanceTimersByTimeAsync(8000);
    const response = await pending;
    expect(response.status).toBe(504);
    expect((await response.json()).error.code).toBe("TIMEOUT");
  });
});
