import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { SARGASSUM_RELAY_TIMEOUT_MS } from "./bi-relay-policy";
import { createSargassumAfaiRelay, createSargassumForcingRelay } from "./sargassum-relay.server";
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
});
