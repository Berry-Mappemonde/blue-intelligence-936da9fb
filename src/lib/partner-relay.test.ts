import { describe, expect, it, vi } from "vitest";
import { PartnerError } from "./geo-seismic";
import { UPSTREAM_RETRY_DELAY_MS, upstreamGet } from "./partner-relay.server";

const url = "https://upstream.example/data.json";
const opts = (signal: AbortSignal) => ({
  origin: "https://upstream.example",
  accept: "application/json",
  maxBytes: 10_000,
  signal,
  source: "Test source",
});

describe("upstreamGet 5xx retry", () => {
  it("retries a 503 once and returns the 200 that follows", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));
    const result = await upstreamGet(
      fetcher as unknown as typeof fetch,
      url,
      opts(new AbortController().signal),
    );
    expect(result).toEqual({ status: 200, text: '{"ok":true}' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("gives up after one retry when the 5xx persists", async () => {
    const fetcher = vi.fn(async () => new Response("down", { status: 500 }));
    await expect(
      upstreamGet(fetcher as unknown as typeof fetch, url, opts(new AbortController().signal)),
    ).rejects.toMatchObject({ code: "UPSTREAM_OUTAGE", status: 502 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("stops during the wait when the caller aborts, without a second call", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async () => new Response("busy", { status: 503 }));
      const controller = new AbortController();
      const pending = upstreamGet(fetcher as unknown as typeof fetch, url, opts(controller.signal));
      const settled = pending.catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(UPSTREAM_RETRY_DELAY_MS / 2);
      controller.abort();
      const error = await settled;
      expect(error).toBeInstanceOf(PartnerError);
      expect((error as PartnerError).code).toBe("TIMEOUT");
      await vi.advanceTimersByTimeAsync(UPSTREAM_RETRY_DELAY_MS * 4);
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not retry a 4xx, a 429 or a status listed in allow", async () => {
    const notFound = vi.fn(async () => new Response("gone", { status: 404 }));
    await expect(
      upstreamGet(notFound as unknown as typeof fetch, url, opts(new AbortController().signal)),
    ).rejects.toMatchObject({ code: "UPSTREAM_OUTAGE" });
    expect(notFound).toHaveBeenCalledTimes(1);

    const limited = vi.fn(async () => new Response("slow", { status: 429 }));
    await expect(
      upstreamGet(limited as unknown as typeof fetch, url, opts(new AbortController().signal)),
    ).rejects.toMatchObject({ code: "RATE_LIMIT" });
    expect(limited).toHaveBeenCalledTimes(1);

    const allowed = vi.fn(async () => new Response("none", { status: 404 }));
    const result = await upstreamGet(allowed as unknown as typeof fetch, url, {
      ...opts(new AbortController().signal),
      allow: [404],
    });
    expect(result.status).toBe(404);
    expect(allowed).toHaveBeenCalledTimes(1);
  });
});
