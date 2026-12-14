import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createCloudRelayStore,
  DB_BREAKER_MS,
  DB_TIMEOUT_MS,
  RELAY_PURGE_GRACE_MS,
} from "./relay-store.server";
import { createMemoryRelayStore, type RelayEntry } from "./relay-store";
import { createBiRelay } from "./upstream-proxy.server";
const entry: RelayEntry = {
  text: '{"kind":"climatology"}',
  headers: [["Content-Type", "application/json"]],
  status: 200,
  expires: 2_592_000_000,
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("Cloud cache boundary", () => {
  const configure = () => {
    vi.stubEnv("SUPABASE_URL", "https://cloud.test");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test-fixture");
  };
  it("reads a narrow cache row and writes only from the server adapter", async () => {
    configure();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ body: entry }]))
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetcher);
    const store = createCloudRelayStore();
    expect(await store.get("climo")).toEqual(entry);
    await store.set("climo", entry);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain(
      "/bi_relay_entries?cache_key=eq.climo&select=body&order=expires_at.desc&limit=1",
    );
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).has("Authorization")).toBe(false);
    const init = fetcher.mock.calls[1]?.[1];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      cache_key: "climo",
      expires_at: "1970-01-31T00:00:00.000Z",
    });
    expect(store.scope).toBe("cloud");
  });
  it("stores snapshot versions separately from the ordinary cache", async () => {
    configure();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetcher);
    await createCloudRelayStore().set("places-v1:world:mpa", entry, "snapshot");
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("/bi_snapshots?");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({
      id: "places-v1:world:mpa:2592000000",
      snapshot_key: "places-v1:world:mpa",
    });
  });
  it("labels only missing-schema fallback as process-local", async () => {
    configure();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockImplementation(async () => Response.json({ code: "PGRST205" }, { status: 404 })),
    );
    const store = createCloudRelayStore();
    await store.set("climo", entry);
    expect(await store.get("climo")).toEqual(entry);
    expect(store.scope).toBe("process-local-schema-pending");
  });
  it("keeps a Cloud outage off the durable scope and still round-trips in memory", async () => {
    configure();
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockImplementation(async () => Response.json({ code: "unavailable" }, { status: 503 })),
    );
    const store = createCloudRelayStore();
    await store.set("climo", entry);
    expect(await store.get("climo")).toEqual(entry);
    expect(store.scope).toBe("process-local-fallback");
  });
  it("treats a Cloud timeout as the same labeled memory fallback", async () => {
    configure();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new DOMException("timed out", "TimeoutError")),
    );
    const store = createCloudRelayStore();
    await store.set("climo", entry);
    expect(await store.get("climo")).toEqual(entry);
    expect(store.scope).toBe("process-local-fallback");
  });
  it.each(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const)(
    "uses memory and skips storage when %s is unset",
    async (name) => {
      configure();
      vi.stubEnv(name, "");
      const fetcher = vi.fn<typeof fetch>();
      vi.stubGlobal("fetch", fetcher);
      const store = createCloudRelayStore();
      await store.set("climo", entry);
      expect(await store.get("climo")).toEqual(entry);
      expect(store.scope).toBe("process-local-fallback");
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it("returns to cloud after storage recovers", async () => {
    configure();
    let fail = true;
    let clock = 1_700_000_000_000;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (_url, init) => {
        if (fail) return Response.json({ code: "unavailable" }, { status: 503 });
        if (init?.method === "POST") return new Response(null, { status: 201 });
        return Response.json([{ body: entry }]);
      }),
    );
    const store = createCloudRelayStore(undefined, { now: () => clock });
    await store.set("climo", entry);
    expect(store.scope).toBe("process-local-fallback");
    fail = false;
    // A Postgres failure holds the breaker open; the next read uses Cloud once it closes.
    clock += DB_BREAKER_MS;
    expect(await store.get("climo")).toEqual(entry);
    expect(store.scope).toBe("cloud");
  });
  it.each([
    "climatology/point?lat=18.412345&lon=-66.123456&month=12",
    "depth?lat=48.390123&lon=-4.486123",
  ])("%s survives relay recreation with exactly 2,592,000 seconds", async (path) => {
    const store = createMemoryRelayStore();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json(
          path.startsWith("depth") ? { depth_m: 5, on_land: false } : { kind: "climatology" },
        ),
      );
    const request = new Request(`https://app.test/api/${path}`);
    await createBiRelay(fetcher, () => 0, store)(request);
    const hit = await createBiRelay(fetcher, () => 2_592_000_000 - 1, store)(request);
    expect(hit.headers.get("X-BI-Cache")).toBe("hit");
    expect(hit.headers.get("X-BI-Cache-TTL")).toBe("2592000");
    await createBiRelay(fetcher, () => 2_592_000_000, store)(request);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  describe("Disk IO savings", () => {
    const NOW = 1_800_000_000_000;
    const fresh = (text = '{"kind":"places"}', ttlMs = 3_600_000): RelayEntry => ({
      text,
      headers: [["Content-Type", "application/json"]],
      status: 200,
      expires: NOW + ttlMs,
    });
    const cloud = (rows: () => unknown = () => []) => {
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
        if (init?.method === "POST") return new Response(null, { status: 201 });
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return Response.json(rows());
      });
      vi.stubGlobal("fetch", fetcher);
      return fetcher;
    };
    const calls = (fetcher: ReturnType<typeof cloud>, method: string) =>
      fetcher.mock.calls.filter((c) => (c[1]?.method ?? "GET") === method);

    it("reads a fresh row from Cloud once per worker, then from the warm copy", async () => {
      configure();
      const row = fresh();
      const fetcher = cloud(() => [{ body: row }]);
      let clock = NOW;
      const store = createCloudRelayStore(undefined, { now: () => clock });
      expect(await store.get("places")).toEqual(row);
      expect(await store.get("places")).toEqual(row);
      expect(await store.get("places", "snapshot")).toEqual(row);
      // cache and snapshot are separate tables, so each is read once
      expect(calls(fetcher, "GET")).toHaveLength(2);
      clock = row.expires;
      await store.get("places");
      expect(calls(fetcher, "GET")).toHaveLength(3);
      expect(store.scope).toBe("cloud");
    });

    it("does not keep an expired row, an oversized row, or a missing row warm", async () => {
      configure();
      let body: RelayEntry | undefined = { ...fresh(), expires: NOW - 1 };
      const fetcher = cloud(() => (body ? [{ body }] : []));
      const store = createCloudRelayStore(undefined, { now: () => NOW, memoEntryMaxChars: 10 });
      await store.get("old");
      await store.get("old");
      body = fresh("x".repeat(11));
      await store.get("big");
      await store.get("big");
      body = undefined;
      await store.get("none");
      await store.get("none");
      expect(calls(fetcher, "GET")).toHaveLength(6);
    });

    it("drops the oldest warm rows when the size budget is full", async () => {
      configure();
      let text = "a".repeat(6);
      const fetcher = cloud(() => [{ body: fresh(text) }]);
      const store = createCloudRelayStore(undefined, { now: () => NOW, memoMaxChars: 10 });
      await store.get("first");
      text = "b".repeat(6);
      await store.get("second");
      await store.get("second");
      expect(calls(fetcher, "GET")).toHaveLength(2);
      await store.get("first");
      expect(calls(fetcher, "GET")).toHaveLength(3);
    });

    it("serves this worker's own write warm and skips an identical rewrite", async () => {
      configure();
      const fetcher = cloud();
      const store = createCloudRelayStore(undefined, { now: () => NOW });
      const row = fresh();
      await store.set("climo", row);
      expect(await store.get("climo")).toEqual(row);
      await store.set("climo", { ...row });
      expect(calls(fetcher, "POST")).toHaveLength(1);
      expect(calls(fetcher, "GET")).toHaveLength(0);
      await store.set("climo", fresh('{"kind":"changed"}'));
      expect(calls(fetcher, "POST")).toHaveLength(2);
    });

    it("rewrites an identical body when the stored row is close to expiring", async () => {
      configure();
      const fetcher = cloud();
      let clock = NOW;
      const store = createCloudRelayStore(undefined, { now: () => clock });
      await store.set("climo", fresh());
      clock = NOW + 3_000_000;
      await store.set("climo", { ...fresh(), expires: clock + 3_600_000 });
      expect(calls(fetcher, "POST")).toHaveLength(2);
    });

    it("does not keep a failed write warm", async () => {
      configure();
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async () => Response.json({ code: "unavailable" }, { status: 503 })),
      );
      const store = createCloudRelayStore(undefined, { now: () => NOW });
      await store.set("climo", fresh());
      const fetcher = vi.fn<typeof fetch>(async () => Response.json([]));
      vi.stubGlobal("fetch", fetcher);
      // The failed Cloud write is not a Cloud hit. The fresh local copy is served
      // without another Postgres read.
      expect(await store.get("climo")).toEqual(fresh());
      expect(fetcher).not.toHaveBeenCalled();
      expect(store.scope).toBe("process-local-fallback");
    });

    it("returns a fresh memory hit without querying Postgres", async () => {
      configure();
      const fetcher = cloud();
      const store = createCloudRelayStore(undefined, { now: () => NOW });
      const row = fresh();
      await store.set("places", row);
      fetcher.mockClear();
      const start = performance.now();
      expect(await store.get("places")).toEqual(row);
      expect(performance.now() - start).toBeLessThan(5);
      expect(calls(fetcher, "GET")).toHaveLength(0);
      expect(calls(fetcher, "POST")).toHaveLength(0);
    });

    it("opens the Postgres breaker after a 1.5 s timeout and then skips the database", async () => {
      configure();
      vi.useFakeTimers();
      try {
        const fetcher = vi.fn<typeof fetch>(
          (_url, init) =>
            new Promise((_resolve, reject) => {
              const signal = init?.signal;
              if (signal?.aborted) {
                reject(new DOMException("timed out", "TimeoutError"));
                return;
              }
              signal?.addEventListener("abort", () =>
                reject(new DOMException("timed out", "TimeoutError")),
              );
            }),
        );
        vi.stubGlobal("fetch", fetcher);
        let clock = NOW;
        const store = createCloudRelayStore(undefined, { now: () => clock });
        const pending = store.get("places");
        await vi.advanceTimersByTimeAsync(DB_TIMEOUT_MS);
        expect(await pending).toBeUndefined();
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(store.scope).toBe("process-local-fallback");
        fetcher.mockClear();
        expect(await store.get("places")).toBeUndefined();
        await store.set("places", fresh());
        expect(fetcher).not.toHaveBeenCalled();
        expect(await store.get("places")).toEqual(fresh());
        clock += DB_BREAKER_MS;
        const again = store.get("other");
        await vi.advanceTimersByTimeAsync(DB_TIMEOUT_MS);
        expect(await again).toBeUndefined();
        expect(fetcher).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("purges only rows expired longer ago than every stale window, at most every 15 minutes", async () => {
      configure();
      const fetcher = cloud();
      let clock = NOW;
      const store = createCloudRelayStore(undefined, { now: () => clock });
      await store.set("a", fresh('{"a":1}'));
      await store.set("b", fresh('{"b":1}'));
      await store.set("s", fresh('{"s":1}'), "snapshot");
      const deletes = calls(fetcher, "DELETE");
      expect(deletes.map((c) => String(c[0]))).toEqual([
        `https://cloud.test/rest/v1/bi_relay_entries?expires_at=lt.${encodeURIComponent(new Date(NOW - RELAY_PURGE_GRACE_MS).toISOString())}`,
        `https://cloud.test/rest/v1/bi_snapshots?expires_at=lt.${encodeURIComponent(new Date(NOW - RELAY_PURGE_GRACE_MS).toISOString())}`,
      ]);
      expect(RELAY_PURGE_GRACE_MS).toBeGreaterThan(7 * 86_400_000);
      clock = NOW + 15 * 60_000;
      await store.set("c", fresh('{"c":1}', 3_600_000 * 2));
      expect(calls(fetcher, "DELETE")).toHaveLength(3);
    });

    it("keeps the Cloud scope and the write when a purge fails", async () => {
      configure();
      vi.stubGlobal(
        "fetch",
        vi.fn<typeof fetch>(async (_url, init) => {
          if (init?.method === "DELETE") throw new DOMException("timed out", "TimeoutError");
          return new Response(null, { status: 201 });
        }),
      );
      const store = createCloudRelayStore(undefined, { now: () => NOW });
      await store.set("climo", fresh());
      expect(store.scope).toBe("cloud");
      expect(await store.get("climo")).toEqual(fresh());
    });
  });
});
