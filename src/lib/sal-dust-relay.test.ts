import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  SAL_DUST_TIMEOUT_MS,
  buildAeronetDailyUrl,
  buildCamsAirQualityUrl,
} from "./bi-relay-policy";
import { createMemoryRelayStore } from "./relay-store";
import { createAeronetRelay, createCamsAqRelay } from "./sal-dust-relay.server";
import { createOpenMeteoGate } from "./open-meteo-gate.server";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

describe("AERONET and CAMS relays", () => {
  it("is GET-only and never fetches a client-supplied URL or an unknown site", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const relay = createAeronetRelay(createMemoryRelayStore(), fetcher);
    for (const method of ["POST", "HEAD", "PUT"] as const) {
      const response = await relay(
        new Request(`${app}/api/aeronet?site=Cape_San_Juan`, { method }),
      );
      expect(response.status).toBe(405);
      expect((await response.json()).error.code).toBe("METHOD_NOT_ALLOWED");
    }
    const injected = await relay(
      new Request(`${app}/api/aeronet?site=Cape_San_Juan&url=https://evil.example/secret`),
    );
    expect(injected.status).toBe(400);
    const unknown = await relay(new Request(`${app}/api/aeronet?site=https://evil.example`));
    expect(unknown.status).toBe(403);
    expect((await unknown.json()).error.code).toBe("STATION_NOT_ALLOWED");
    const wrongPath = await relay(new Request(`${app}/api/aeronet/extra?site=Cape_San_Juan`));
    expect(wrongPath.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
    expect(SAL_DUST_TIMEOUT_MS).toBe(8_000);
  });

  it("fetches only the fixed AERONET daily URL and caches a validated table", async () => {
    const text = read("aeronet-cape-san-juan-2026-nd-l15.txt");
    const expected = buildAeronetDailyUrl("Cape_San_Juan", "1.5", "2026-nd");
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe(expected);
      expect(init?.method).toBe("GET");
      expect(init?.redirect).toBe("manual");
      return new Response(text, { status: 200 });
    });
    const relay = createAeronetRelay(createMemoryRelayStore(), fetcher);
    const first = await relay(
      new Request(`${app}/api/aeronet?site=Cape_San_Juan&level=1.5&season=2026-nd`),
    );
    const body = await first.json();
    expect(first.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.rows).toHaveLength(31);
    expect(body.rows[0].aod440).toBe(0.043029);
    expect(body.cache.hit).toBe(false);
    const second = await relay(new Request(`${app}/api/aeronet?site=Cape_San_Juan`));
    expect((await second.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("returns an empty Level 2.0 table as no-data and does not follow a redirect", async () => {
    const empty = read("aeronet-cape-san-juan-2026-nd-l20.txt");
    const fetcher = vi.fn<typeof fetch>(async () => new Response(empty, { status: 200 }));
    const stored = createMemoryRelayStore();
    const relay = createAeronetRelay(stored, fetcher);
    const body = await (
      await relay(new Request(`${app}/api/aeronet?site=Cape_San_Juan&level=2.0&season=2026-nd`))
    ).json();
    expect(body.status).toBe("no-data");
    expect(body.reason).toBe("no_table");
    expect(body.rows).toEqual([]);
    expect(body.levelNote).toMatch(/not a zero AOD/);

    const redirectFetcher = vi.fn<typeof fetch>(
      async () =>
        new Response("", { status: 302, headers: { Location: "https://evil.example/next" } }),
    );
    const store = createMemoryRelayStore();
    const set = vi.spyOn(store, "set");
    const redirected = await createAeronetRelay(
      store,
      redirectFetcher,
    )(new Request(`${app}/api/aeronet?site=La_Parguera&level=1.5&season=2026-nd`));
    expect(redirected.status).toBe(502);
    expect((await redirected.json()).error.code).toBe("UPSTREAM_REDIRECT");
    expect(set).not.toHaveBeenCalled();
    expect(String(redirectFetcher.mock.calls[0]?.[0])).toBe(
      buildAeronetDailyUrl("La_Parguera", "1.5", "2026-nd"),
    );
  });

  it("aborts the upstream read at 8 seconds", async () => {
    vi.useFakeTimers();
    try {
      const fetcher: typeof fetch = (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const pending = createAeronetRelay(
        createMemoryRelayStore(),
        fetcher,
      )(new Request(`${app}/api/aeronet?site=Ragged_Point&level=2.0&season=2020-06`));
      await vi.advanceTimersByTimeAsync(8_001);
      expect((await (await pending).json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
  });

  it("builds the CAMS global request from lat and lon and refuses extra parameters", async () => {
    const json = read("cams-aq-sanjuan-2026-12-04.json");
    const expected = buildCamsAirQualityUrl(18.4655, -66.1057);
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      expect(String(input)).toBe(expected);
      expect(new URL(String(input)).searchParams.get("domains")).toBe("cams_global");
      expect(init?.method).toBe("GET");
      return new Response(json, { status: 200, headers: { "content-type": "application/json" } });
    });
    const now = () => Date.parse("2026-12-04T02:47:15.000Z");
    const relay = createCamsAqRelay(createMemoryRelayStore(), fetcher, now);
    const blocked = createCamsAqRelay(createMemoryRelayStore(), fetcher, now);
    const extra = await blocked(
      new Request(`${app}/api/cams-aq?lat=18.4655&lon=-66.1057&apikey=secret`),
    );
    expect(extra.status).toBe(400);
    const missing = await blocked(new Request(`${app}/api/cams-aq?lat=18.4655`));
    expect(missing.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();

    const response = await relay(new Request(`${app}/api/cams-aq?lat=18.4655&lon=-66.1057`));
    const body = await response.json();
    const hour = body.hours.find((row: { rawTime: string }) => row.rawTime === "2026-12-04T00:00");
    expect(response.status).toBe(200);
    expect(hour).toMatchObject({
      dustUgM3: 0,
      pm2_5UgM3: 7.7,
      pm10UgM3: 12.9,
      aod550: 0.1,
      role: "at_or_before_fetch",
    });
    expect(body.cell).toMatchObject({ latitude: 18.5, longitude: -66.1, elevationM: 8 });
    expect(body.queried).toEqual({ lat: "18.4655", lon: "-66.1057" });
    expect(body.requested).toEqual({ lat: 18.4655, lon: -66.1057 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const again = await relay(new Request(`${app}/api/cams-aq?lat=18.465500&lon=-66.105700`));
    expect((await again.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries a CAMS (Open-Meteo) 429 once and returns the data when the retry succeeds", async () => {
    vi.useFakeTimers();
    try {
      const json = read("cams-aq-sanjuan-2026-12-04.json");
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response("limit", { status: 429, headers: { "Retry-After": "1" } }),
        )
        .mockResolvedValueOnce(new Response(json, { status: 200 }));
      const now = () => Date.parse("2026-12-04T02:47:15.000Z");
      const relay = createCamsAqRelay(
        createMemoryRelayStore(),
        fetcher,
        now,
        createOpenMeteoGate({ now, random: () => 0 }),
      );
      const pending = relay(new Request(`${app}/api/cams-aq?lat=18.4655&lon=-66.1057`));
      await vi.advanceTimersByTimeAsync(1_000);
      const response = await pending;
      expect(response.status).toBe(200);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
