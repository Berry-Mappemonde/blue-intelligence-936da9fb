import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OPEN_METEO_BACKOFF_HEADER,
  OPEN_METEO_BACKOFF_MS,
  createOpenMeteoGate,
  retryAfterMs,
} from "./open-meteo-gate.server";

const marine = "https://marine-api.open-meteo.com/v1/marine?latitude=18.4&longitude=-66.1";
const forecast = "https://api.open-meteo.com/v1/forecast?latitude=18.4&longitude=-66.1";
const limited = (headers: Record<string, string> = {}) =>
  new Response("Minutely API request limit exceeded", { status: 429, headers });

afterEach(() => {
  vi.useRealTimers();
});

describe("Open-Meteo gate", () => {
  it("reads Retry-After as seconds or an HTTP date", () => {
    expect(retryAfterMs("3", 0)).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null, 0)).toBeNull();
    expect(retryAfterMs("soon", 0)).toBeNull();
  });

  it("retries a 429 once after Retry-After plus jitter, then returns the answer", async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(limited({ "Retry-After": "2" }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const gate = createOpenMeteoGate({ random: () => 0.5 });
    const pending = gate.wrap(fetcher)(marine);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(250);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("caps Retry-After at 5 s: a longer wait is not retried and starts the back-off", async () => {
    const clock = 1_000_000;
    const fetcher = vi.fn().mockResolvedValue(limited({ "Retry-After": "30" }));
    const gate = createOpenMeteoGate({ now: () => clock });
    const response = await gate.wrap(fetcher)(marine);
    expect(response.status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(gate.backoffUntil("https://marine-api.open-meteo.com")).toBe(
      clock + OPEN_METEO_BACKOFF_MS,
    );
  });

  it("negative-caches a second 429 for 60 s per origin, then tries again", async () => {
    vi.useFakeTimers();
    let clock = 1_000_000;
    const fetcher = vi.fn(async (url: string) =>
      String(url).startsWith("https://marine-api") ? limited() : Response.json({ ok: true }),
    );
    const gate = createOpenMeteoGate({ now: () => clock, random: () => 0 });
    const call = gate.wrap(fetcher as unknown as typeof fetch);
    const first = call(marine);
    await vi.advanceTimersByTimeAsync(1_000);
    const response = await first;
    expect(response.status).toBe(429);
    expect(response.headers.get(OPEN_METEO_BACKOFF_HEADER)).toBe(
      new Date(clock + OPEN_METEO_BACKOFF_MS).toISOString(),
    );
    expect(fetcher).toHaveBeenCalledTimes(2);

    clock += 30_000;
    expect((await call(marine)).status).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(2);
    // Another Open-Meteo host is not blocked by the marine back-off.
    expect((await call(forecast)).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);

    clock += 30_001;
    const retry = call(marine);
    await vi.advanceTimersByTimeAsync(1_000);
    await retry;
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it("limits concurrent upstream calls and starts queued ones as slots free", async () => {
    const releases: (() => void)[] = [];
    let inFlight = 0;
    let peak = 0;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          releases.push(() => {
            inFlight -= 1;
            resolve(Response.json({ ok: true }));
          });
        }),
    );
    const gate = createOpenMeteoGate({ maxConcurrent: 2 });
    const call = gate.wrap(fetcher as unknown as typeof fetch);
    const calls = Array.from({ length: 5 }, () => call(forecast));
    await Promise.resolve();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(gate.queued).toBe(3);
    while (releases.length) {
      releases.shift()!();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const responses = await Promise.all(calls);
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(peak).toBe(2);
    expect(gate.active).toBe(0);
  });

  it("drops a queued call when its request is aborted", async () => {
    let release: (() => void) | undefined;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(Response.json({ ok: true }));
        }),
    );
    const gate = createOpenMeteoGate({ maxConcurrent: 1 });
    const call = gate.wrap(fetcher as unknown as typeof fetch);
    const first = call(forecast);
    const controller = new AbortController();
    const second = call(forecast, { signal: controller.signal });
    expect(gate.queued).toBe(1);
    controller.abort();
    await expect(second).rejects.toBeDefined();
    expect(gate.queued).toBe(0);
    release?.();
    expect((await first).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(gate.active).toBe(0);
  });
});
