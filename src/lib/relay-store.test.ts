import { afterEach, describe, expect, it, vi } from "vitest";
import { createCloudRelayStore } from "./relay-store.server";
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
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (_url, init) => {
        if (fail) return Response.json({ code: "unavailable" }, { status: 503 });
        if (init?.method === "POST") return new Response(null, { status: 201 });
        return Response.json([{ body: entry }]);
      }),
    );
    const store = createCloudRelayStore();
    await store.set("climo", entry);
    expect(store.scope).toBe("process-local-fallback");
    fail = false;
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
});
