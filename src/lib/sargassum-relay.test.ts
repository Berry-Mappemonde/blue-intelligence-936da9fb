import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { SARGASSUM_RELAY_TIMEOUT_MS } from "./bi-relay-policy";
import { queryPoint } from "./sargassum-afai";
import { recordedDemoForcing } from "./sargassum-demo-forcing.server";
import {
  SARGASSUM_FORCING_STALE_WINDOW_MS,
  SARGASSUM_FORCING_TTL_SECONDS,
  createSargassumAfaiRelay,
  createSargassumForcingRelay,
} from "./sargassum-relay.server";
import { createOpenMeteoGate } from "./open-meteo-gate.server";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

describe("sargassum relays", () => {
  it("uses an 8 second timeout", () => {
    expect(SARGASSUM_RELAY_TIMEOUT_MS).toBe(8000);
  });

  it("rejects a client URL, a bad product and POST before any fetch", async () => {
    const fetcher = vi.fn();
    const relay = createSargassumAfaiRelay(createMemoryRelayStore(), fetcher);
    const injected = await relay(
      new Request(
        `${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=7&url=https://evil.example/secret`,
      ),
    );
    expect(injected.status).toBe(400);
    const product = await relay(
      new Request(`${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=9`),
    );
    expect(product.status).toBe(400);
    const posted = await relay(
      new Request(`${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=7`, { method: "POST" }),
    );
    expect(posted.status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not fetch outside the AFAI domain", async () => {
    const fetcher = vi.fn();
    const relay = createSargassumAfaiRelay(createMemoryRelayStore(), fetcher);
    const response = await relay(
      new Request(`${app}/api/sargassum-afai?lat=40.7&lon=-74&product=7`),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.coverage).toBe(false);
    expect(body.reason).toBe("outside_afai_domain");
    expect(body.pixels).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("fetches only the allowlisted AOML dataset and parses the recorded grid", async () => {
    const fetcher = vi.fn(async (url: string) => {
      expect(
        String(url).startsWith(
          "https://cwcgom.aoml.noaa.gov/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.json?AFAI[(last)]",
        ),
      ).toBe(true);
      return new Response(read("sargassum-afai-7d-high.json"), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const relay = createSargassumAfaiRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
    );
    const first = await relay(
      new Request(`${app}/api/sargassum-afai?lat=14.942&lon=-51.53&product=7`),
    );
    expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.coverage).toBe(true);
    expect(body.datasetId).toBe("noaa_aoml_atlantic_oceanwatch_AFAI_7D");
    expect(body.pixels.some((pixel: { afai: number | null }) => pixel.afai === 0.001243)).toBe(
      true,
    );
    expect(body.reference).toContain("10.1016/j.rse.2016.04.019");
    const second = await relay(
      new Request(`${app}/api/sargassum-afai?lat=14.942&lon=-51.53&product=7`),
    );
    expect(second.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).not.toContain("evil.example");
  });

  it("fetches marine currents and 10 m wind only from the fixed Open-Meteo hosts", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      if (target.startsWith("https://marine-api.open-meteo.com/v1/marine?")) {
        expect(target).toContain("hourly=ocean_current_velocity,ocean_current_direction");
        expect(target).not.toContain("apikey");
        return new Response(read("sargassum-open-meteo-marine.json"), { status: 200 });
      }
      if (target.startsWith("https://api.open-meteo.com/v1/forecast?")) {
        expect(target).toContain("hourly=wind_speed_10m,wind_direction_10m");
        return new Response(read("sargassum-open-meteo-wind.json"), { status: 200 });
      }
      throw new Error(`unexpected ${target}`);
    });
    const relay = createSargassumForcingRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const response = await relay(
      new Request(`${app}/api/sargassum-forcing?lat=18.466&lon=-66.106`),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.coverage).toBe(true);
    expect(body.currents.speedUnit).toBe("m/s");
    expect(body.wind.directionSense).toBe("from");
    expect(body.currents.nodes[0].eastMs[0]).toBeCloseTo(-0.05, 10);
    expect(body.grid.requestedPoints).toBe(121);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const hosts = fetcher.mock.calls.map((call) => new URL(String(call[0])).origin);
    expect(hosts.sort()).toEqual([
      "https://api.open-meteo.com",
      "https://marine-api.open-meteo.com",
    ]);
  });

  it("aborts an upstream read at 8 seconds", async () => {
    vi.useFakeTimers();
    try {
      const fetcher: typeof fetch = (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const relay = createSargassumAfaiRelay(createMemoryRelayStore(), fetcher);
      const pending = relay(new Request(`${app}/api/sargassum-afai?lat=18.4&lon=-66.1&product=1`));
      await vi.advanceTimersByTimeAsync(8_000);
      const response = await pending;
      expect(response.status).toBe(504);
      expect((await response.json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries an Open-Meteo 429 once, then backs off for 60 s instead of hammering it", async () => {
    vi.useFakeTimers();
    try {
      let clock = Date.parse("2026-12-09T12:00:00Z");
      const fetcher = vi.fn(async (url: string) => {
        const target = String(url);
        if (target.startsWith("https://marine-api.open-meteo.com/"))
          return new Response("Minutely API request limit exceeded", { status: 429 });
        return new Response(read("sargassum-open-meteo-wind.json"), { status: 200 });
      });
      const gate = createOpenMeteoGate({ now: () => clock, random: () => 0 });
      const relay = createSargassumForcingRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
        () => clock,
        gate,
      );
      const marineCalls = () =>
        fetcher.mock.calls.filter((call) => String(call[0]).includes("marine-api")).length;
      const first = relay(new Request(`${app}/api/sargassum-forcing?lat=18.466&lon=-66.106`));
      await vi.advanceTimersByTimeAsync(1_000);
      const response = await first;
      expect(response.status).toBe(429);
      expect((await response.json()).error.code).toBe("RATE_LIMIT");
      expect(marineCalls()).toBe(2);

      clock += 10_000;
      const calls = fetcher.mock.calls.length;
      const burst = await relay(new Request(`${app}/api/sargassum-forcing?lat=17.75&lon=-64.7`));
      expect(burst.status).toBe(429);
      // Neither the marine nor the 121-point wind request goes out during the back-off.
      expect(fetcher).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fits the 429 retry inside the 8 s relay budget when each upstream call takes 1.6 s", async () => {
    vi.useFakeTimers();
    try {
      let marineCount = 0;
      const slow = (body: string, status = 200) =>
        new Promise<Response>((resolve) =>
          setTimeout(() => resolve(new Response(body, { status })), 1_600),
        );
      const fetcher = vi.fn(async (url: string) => {
        const target = String(url);
        if (target.startsWith("https://marine-api.open-meteo.com/")) {
          marineCount += 1;
          return marineCount === 1
            ? slow("Minutely API request limit exceeded", 429)
            : slow(read("sargassum-open-meteo-marine.json"));
        }
        return slow(read("sargassum-open-meteo-wind.json"));
      });
      const relay = createSargassumForcingRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
        undefined,
        createOpenMeteoGate({ random: () => 1 }),
      );
      const pending = relay(new Request(`${app}/api/sargassum-forcing?lat=18.466&lon=-66.106`));
      await vi.advanceTimersByTimeAsync(SARGASSUM_RELAY_TIMEOUT_MS - 1);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(marineCount).toBe(2);

      // Retry-After: 5 would overrun the budget: answer RATE_LIMIT at once and record the back-off.
      const gate = createOpenMeteoGate();
      const limitedFetch = vi.fn(async (url: string) =>
        String(url).startsWith("https://marine-api.open-meteo.com/")
          ? new Promise<Response>((resolve) =>
              setTimeout(
                () =>
                  resolve(new Response("limit", { status: 429, headers: { "Retry-After": "5" } })),
                1_600,
              ),
            )
          : slow(read("sargassum-open-meteo-wind.json")),
      );
      const limitedRelay = createSargassumForcingRelay(
        createMemoryRelayStore(),
        limitedFetch as unknown as typeof fetch,
        undefined,
        gate,
      );
      const second = limitedRelay(
        new Request(`${app}/api/sargassum-forcing?lat=18.466&lon=-66.106`),
      );
      await vi.advanceTimersByTimeAsync(1_600);
      const rateLimited = await second;
      expect(rateLimited.status).toBe(429);
      expect((await rateLimited.json()).error.code).toBe("RATE_LIMIT");
      expect(gate.backoffUntil("https://api.open-meteo.com")).toBeGreaterThan(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });

  function openMeteoFetcher(limited: () => boolean = () => false) {
    return vi.fn(async (url: string) => {
      if (limited()) return new Response("limit", { status: 429 });
      const target = String(url);
      if (target.startsWith("https://marine-api.open-meteo.com/v1/marine?"))
        return new Response(read("sargassum-open-meteo-marine.json"), { status: 200 });
      if (target.startsWith("https://api.open-meteo.com/v1/forecast?"))
        return new Response(read("sargassum-open-meteo-wind.json"), { status: 200 });
      throw new Error(`unexpected ${target}`);
    });
  }

  it("reuses one stored forcing field for a rounded point in the same forecast slot", async () => {
    const fetcher = openMeteoFetcher();
    const relay = createSargassumForcingRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-09T12:00:00Z"),
      createOpenMeteoGate({ random: () => 0 }),
    );
    const first = await relay(new Request(`${app}/api/sargassum-forcing?lat=18.4256&lon=-64.6231`));
    expect(first.status).toBe(200);
    const stored = await first.json();
    expect(stored.cache.hit).toBe(false);
    expect(stored.cache.stale).toBe(false);
    expect(stored.modelRun).toBeUndefined();
    expect(stored.grid.requestedPoints).toBe(121);
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const call of fetcher.mock.calls) {
      const latitudes = new URL(String(call[0])).searchParams.get("latitude") ?? "";
      expect(latitudes.split(",")).toHaveLength(121);
    }
    const second = await relay(
      new Request(`${app}/api/sargassum-forcing?lat=18.425766&lon=-64.6230914`),
    );
    expect(second.status).toBe(200);
    const hit = await second.json();
    expect(hit.cache.hit).toBe(true);
    expect(hit.cache.stale).toBe(false);
    expect(hit.fetchedAt).toBe(stored.fetchedAt);
    expect(hit.currents.nodes[0].eastMs[0]).toBeCloseTo(stored.currents.nodes[0].eastMs[0], 10);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("coalesces concurrent forcing reads into one Open-Meteo pair", async () => {
    let release: (() => void) | undefined;
    const blocker = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetcher = vi.fn(async (url: string) => {
      await blocker;
      const target = String(url);
      if (target.startsWith("https://marine-api.open-meteo.com/v1/marine?"))
        return new Response(read("sargassum-open-meteo-marine.json"), { status: 200 });
      if (target.startsWith("https://api.open-meteo.com/v1/forecast?"))
        return new Response(read("sargassum-open-meteo-wind.json"), { status: 200 });
      throw new Error(`unexpected ${target}`);
    });
    const relay = createSargassumForcingRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => Date.parse("2026-12-09T12:00:00Z"),
      createOpenMeteoGate({ random: () => 0 }),
    );
    const pending = Promise.all([
      relay(new Request(`${app}/api/sargassum-forcing?lat=18.466&lon=-66.106`)),
      relay(new Request(`${app}/api/sargassum-forcing?lat=18.4664&lon=-66.1064`)),
    ]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    release?.();
    const [left, right] = await pending;
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((await left.json()).fetchedAt).toBe((await right.json()).fetchedAt);
  });

  it("serves the stored forcing field when a later forecast slot is rate limited", async () => {
    vi.useFakeTimers();
    try {
      let clock = Date.parse("2026-12-09T12:00:00Z");
      let limited = false;
      const fetcher = openMeteoFetcher(() => limited);
      const relay = createSargassumForcingRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
        () => clock,
        createOpenMeteoGate({ now: () => clock, random: () => 0 }),
      );
      const first = await relay(
        new Request(`${app}/api/sargassum-forcing?lat=18.4256&lon=-64.6231`),
      );
      expect(first.status).toBe(200);
      const stored = await first.json();
      expect(fetcher).toHaveBeenCalledTimes(2);

      limited = true;
      clock += SARGASSUM_FORCING_TTL_SECONDS * 1000;
      const pending = relay(
        new Request(`${app}/api/sargassum-forcing?lat=18.425766&lon=-64.6230914`),
      );
      await vi.advanceTimersByTimeAsync(1_000);
      const stale = await pending;
      expect(stale.status).toBe(200);
      const body = await stale.json();
      expect(body.cache.stale).toBe(true);
      expect(body.warning.code).toBe("RATE_LIMIT");
      expect(body.fetchedAt).toBe(stored.fetchedAt);
      expect(body.modelRun).toBeUndefined();
      expect(body.currents.nodes[0].eastMs[0]).toBeCloseTo(stored.currents.nodes[0].eastMs[0], 10);
      expect(body.grid.requestedPoints).toBe(121);
      const callsAfterLimit = fetcher.mock.calls.length;
      expect(callsAfterLimit).toBeGreaterThan(2);

      const again = await relay(
        new Request(`${app}/api/sargassum-forcing?lat=18.4259&lon=-64.6234`),
      );
      expect(again.status).toBe(200);
      expect((await again.json()).cache.stale).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(callsAfterLimit);

      const other = await relay(new Request(`${app}/api/sargassum-forcing?lat=14.94&lon=-51.53`));
      expect(other.status).toBe(429);
      expect((await other.json()).error.code).toBe("RATE_LIMIT");
      expect(fetcher).toHaveBeenCalledTimes(callsAfterLimit);

      // The stored row is now past its 24 h window. It must not block the recorded field.
      clock += SARGASSUM_FORCING_STALE_WINDOW_MS + 1;
      const expired = relay(new Request(`${app}/api/sargassum-forcing?lat=18.4256&lon=-64.6231`));
      await vi.advanceTimersByTimeAsync(1_000);
      const recorded = await expired;
      expect(recorded.status).toBe(200);
      const recordedBody = await recorded.json();
      expect(recordedBody.cache.scope).toBe("recorded-demo");
      expect(recordedBody.fetchedAt).toBe("2026-12-10T04:31:48.000Z");
      expect(recordedBody.fetchedAt).not.toBe(stored.fetchedAt);
    } finally {
      vi.useRealTimers();
    }
  });

  const ROAD_TOWN = `${app}/api/sargassum-forcing?lat=18.425766&lon=-64.6230914`;
  const PORT_ZANTE = `${app}/api/sargassum-forcing?lat=17.2925949&lon=-62.7246007`;

  async function limitedRelayAt(at: number, url: string, status = 429) {
    const fetcher = vi.fn(async (_url: string) => new Response("limit", { status }));
    const relay = createSargassumForcingRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => at,
      createOpenMeteoGate({ now: () => at, random: () => 0 }),
    );
    const pending = relay(new Request(url));
    await vi.advanceTimersByTimeAsync(9_000);
    return { response: await pending, fetcher };
  }

  it("serves the recorded demo field when the first visit is rate limited and nothing is stored", async () => {
    vi.useFakeTimers();
    try {
      const road = queryPoint(18.425766, -64.6230914);
      const zante = queryPoint(17.2925949, -62.7246007);
      expect(road).toEqual({ lat: 18.426, lon: -64.623 });
      expect(zante).toEqual({ lat: 17.293, lon: -62.725 });
      const at = Date.parse("2026-12-10T12:00:00Z");
      const roadLookup = await recordedDemoForcing(road.lat, road.lon, at);
      const zanteLookup = await recordedDemoForcing(zante.lat, zante.lon, at);
      if (roadLookup.status !== "ok" || zanteLookup.status !== "ok") throw new Error("no record");
      const roadRecord = roadLookup.record;
      const zanteRecord = zanteLookup.record;
      expect(roadRecord.fetchedAt).toBe("2026-12-10T04:31:48.000Z");
      expect(roadRecord.fieldStart).toBe("2026-12-10T00:00:00.000Z");
      expect(zanteRecord.fetchedAt).toBe("2026-12-10T04:31:48.000Z");
      expect(roadLookup.usableUntil).toBe("2026-12-12T00:00:00.000Z");

      let clock = at;
      const fetcher = vi.fn(async (_url: string) => new Response("limit", { status: 429 }));
      const relay = createSargassumForcingRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
        () => clock,
        createOpenMeteoGate({ now: () => clock, random: () => 0 }),
      );
      const marineCalls = () =>
        fetcher.mock.calls.filter((call) => String(call[0]).includes("marine-api")).length;

      const pending = relay(new Request(ROAD_TOWN));
      await vi.advanceTimersByTimeAsync(1_000);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Relay-Cache-Scope")).toBe("recorded-demo");
      const body = await response.json();
      expect(body.cache).toMatchObject({ scope: "recorded-demo", hit: false, stale: true });
      expect(body.recorded).toMatchObject({
        fetchedAt: "2026-12-10T04:31:48.000Z",
        fieldStart: "2026-12-10T00:00:00.000Z",
        usableUntil: "2026-12-12T00:00:00.000Z",
        maxAgeHours: 48,
        licence: "Open-Meteo data, CC BY 4.0",
      });
      expect(body.warning.code).toBe("RATE_LIMIT");
      expect(body.fetchedAt).toBe(roadRecord.fetchedAt);
      expect(body.grid).toEqual(roadRecord.body["grid"]);
      expect(body.currents).toEqual(roadRecord.body["currents"]);
      expect(body.wind).toEqual(roadRecord.body["wind"]);
      expect(body.grid.requestedPoints).toBe(121);
      expect(marineCalls()).toBe(2);

      const callsAfterFirst = fetcher.mock.calls.length;
      clock += 10_000;
      const duringBackoff = await relay(
        new Request(`${app}/api/sargassum-forcing?lat=18.4256&lon=-64.6231`),
      );
      expect(duringBackoff.status).toBe(200);
      expect((await duringBackoff.json()).fetchedAt).toBe(roadRecord.fetchedAt);
      expect(fetcher).toHaveBeenCalledTimes(callsAfterFirst);

      const elsewhere = relay(new Request(`${app}/api/sargassum-forcing?lat=14.94&lon=-51.53`));
      await vi.advanceTimersByTimeAsync(1_000);
      const other = await elsewhere;
      expect(other.status).toBe(429);
      const otherBody = await other.json();
      expect(otherBody.error.code).toBe("RATE_LIMIT");
      expect(otherBody.recordedField).toBeUndefined();

      const zanteResult = await limitedRelayAt(clock, PORT_ZANTE);
      expect(zanteResult.response.status).toBe(200);
      const zanteBody = await zanteResult.response.json();
      expect(zanteBody.fetchedAt).toBe(zanteRecord.fetchedAt);
      expect(zanteBody.currents.nodes[0].eastMs[0]).toBe(
        (zanteRecord.body["currents"] as { nodes: { eastMs: number[] }[] }).nodes[0]?.eastMs[0],
      );
      expect(zanteBody.currents.nodes[0].eastMs[0]).not.toBe(
        (roadRecord.body["currents"] as { nodes: { eastMs: number[] }[] }).nodes[0]?.eastMs[0],
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("serves the recorded field through judging on 11 Dec and refuses it 48 h after its first hour", async () => {
    vi.useFakeTimers();
    try {
      for (const at of ["2026-12-11T13:30:00Z", "2026-12-11T15:00:00Z", "2026-12-12T00:00:00Z"]) {
        const { response } = await limitedRelayAt(Date.parse(at), ROAD_TOWN);
        expect(response.status, at).toBe(200);
        expect((await response.json()).cache.scope).toBe("recorded-demo");
      }
      for (const url of [ROAD_TOWN, PORT_ZANTE]) {
        const { response } = await limitedRelayAt(Date.parse("2026-12-12T00:00:01Z"), url);
        expect(response.status).toBe(429);
        const body = await response.json();
        expect(body.error.code).toBe("RATE_LIMIT");
        expect(body.currents).toBeUndefined();
        expect(body.recordedField).toEqual({
          available: false,
          reason: "too_old",
          fetchedAt: "2026-12-10T04:31:48.000Z",
          fieldStart: "2026-12-10T00:00:00.000Z",
          usableUntil: "2026-12-12T00:00:00.000Z",
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("serves the recorded field on an Open-Meteo outage, not only on a rate limit", async () => {
    vi.useFakeTimers();
    try {
      const { response } = await limitedRelayAt(Date.parse("2026-12-10T12:00:00Z"), ROAD_TOWN, 503);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.cache.scope).toBe("recorded-demo");
      expect(body.warning.code).toBe("UPSTREAM_OUTAGE");
    } finally {
      vi.useRealTimers();
    }
  });

  it("loads the recorded fields lazily, not in the relay's static imports", () => {
    const source = readFileSync("src/lib/sargassum-demo-forcing.server.ts", "utf8");
    expect(source).not.toMatch(/^import[^;]*\?raw/mu);
    expect(source).toMatch(/import\("\.\/fixtures\/sargassum-demo-road-town\.json\?raw"\)/u);
    const record = JSON.parse(read("sargassum-demo-road-town.json"));
    expect(record.source.licence).toContain("CC BY 4.0");
    expect(record.source.marineUrl).toContain("cell_selection=sea");
  });
});
