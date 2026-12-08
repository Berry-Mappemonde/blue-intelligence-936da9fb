import { afterEach, expect, it, vi } from "vitest";
import { createBiRelay } from "./upstream-proxy.server";
import { createMemoryRelayStore, type RelayEntry } from "./relay-store";
import { createCloudRelayStore } from "./relay-store.server";
import {
  CATALOGUE_TIMEOUT_MS,
  normalizeRelayRequest,
  RELAY_TIMEOUT_MS,
  relayReadTimeoutMs,
} from "./bi-relay-policy";
const url = "https://app.test/api/projects";
const data = {
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: { id: "p1" }, geometry: null }],
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("full catalogue is allowlisted and rejects writes before fetch", async () => {
  expect(normalizeRelayRequest(new Request(url)).path).toBe("/api/projects");
  const f = vi.fn();
  expect((await createBiRelay(f)(new Request(url, { method: "POST" }))).status).toBe(405);
  expect(f).not.toHaveBeenCalled();
});
it("catalogue coalesces and stays cached across relay instances for exactly ten minutes", async () => {
  const f = vi.fn<typeof fetch>(async () => Response.json(data)),
    store = createMemoryRelayStore();
  const relay = createBiRelay(f, () => 0, store);
  const responses = await Promise.all([relay(new Request(url)), relay(new Request(url))]);
  expect(f).toHaveBeenCalledTimes(1);
  expect(responses[0]?.headers.get("X-BI-Cache-TTL")).toBe("600");
  expect(
    (await createBiRelay(f, () => 599999, store)(new Request(url))).headers.get("X-BI-Cache"),
  ).toBe("hit");
  await createBiRelay(f, () => 600000, store)(new Request(url));
  expect(f).toHaveBeenCalledTimes(2);
});
it.each([
  { error: "broken" },
  { type: "FeatureCollection", features: "broken" },
  { type: "FeatureCollection", features: [null] },
])("does not cache invalid catalogue successes: %j", async (payload) => {
  const f = vi.fn<typeof fetch>(async () => Response.json(payload)),
    relay = createBiRelay(f);
  expect((await relay(new Request(url))).status).toBe(502);
  await relay(new Request(url));
  expect(f).toHaveBeenCalledTimes(2);
});
it("supports valid empty catalogue without disguising an outage as empty data", async () => {
  const f = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ type: "FeatureCollection", features: [] }));
  const relay = createBiRelay(f);
  expect((await relay(new Request(url))).status).toBe(502);
  expect((await (await relay(new Request(url))).json()).features).toEqual([]);
});
it("returns the 4463-project catalogue as identity JSON even when Chrome accepts gzip", async () => {
  const large = {
    type: "FeatureCollection",
    features: Array.from({ length: 4463 }, (_, id) => ({
      type: "Feature",
      properties: {
        id,
        description: "x".repeat(800),
        title: `Project ${id}`,
        funder: "Org",
        category_group: "coast",
        url: "https://example.test/p",
        location: "Coast",
      },
      geometry: { type: "Point", coordinates: [-66.1, 18.46] },
    })),
  };
  const expected = JSON.stringify(large);
  expect(expected.length).toBeGreaterThan(3500000);
  const relay = createBiRelay(
    async () =>
      new Response(expected, {
        headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" },
      }),
  );
  const response = await relay(
    new Request(url, { headers: { "Accept-Encoding": "gzip, deflate, br, zstd" } }),
  );
  expect(response.headers.get("Content-Encoding")).toBeNull();
  expect(response.headers.get("Vary")).toBeNull();
  const bytes = new Uint8Array(await response.clone().arrayBuffer());
  expect(bytes[0]).not.toBe(0x1f);
  expect(bytes[1]).not.toBe(0x8b);
  const parsed = await response.json();
  expect(parsed.features).toHaveLength(4463);
  expect(parsed.features[0].properties).toMatchObject({
    title: "Project 0",
    funder: "Org",
    category_group: "coast",
  });
  expect(parsed.features[4462].properties.id).toBe(4462);
  expect(JSON.stringify(parsed)).toBe(expected);
});
it("keeps the catalogue request open past the 25s point-read limit and aborts at 60s", async () => {
  expect(relayReadTimeoutMs("/api/projects")).toBe(CATALOGUE_TIMEOUT_MS);
  expect(relayReadTimeoutMs("/api/depth")).toBe(RELAY_TIMEOUT_MS);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    let aborted = false;
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("The operation was aborted", "AbortError"));
          });
        }),
    );
    const pending = createBiRelay(fetcher)(
      new Request(url, { headers: { "Accept-Encoding": "gzip, deflate, br" } }),
    );
    await vi.advanceTimersByTimeAsync(RELAY_TIMEOUT_MS);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(CATALOGUE_TIMEOUT_MS - RELAY_TIMEOUT_MS);
    const response = await pending;
    expect(aborted).toBe(true);
    expect(response.status).toBe(504);
    expect((await response.json()).error.code).toBe("UPSTREAM_TIMEOUT");
    expect(response.headers.get("Content-Encoding")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("Cloud adapter writes and reads the complete 3.5 MB cache envelope without truncation", async () => {
  vi.stubEnv("SUPABASE_URL", "https://cloud.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test-fixture");
  const entry: RelayEntry = {
    text: JSON.stringify({ description: "x".repeat(3500000) }),
    headers: [["Content-Type", "application/json"]],
    status: 200,
    expires: 600000,
  };
  let saved: RelayEntry | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.method === "POST") {
        saved = JSON.parse(String(init.body)).body as RelayEntry;
        return new Response(null, { status: 201 });
      }
      return Response.json(saved ? [{ body: saved }] : []);
    }),
  );
  const store = createCloudRelayStore();
  await store.set("catalogue", entry);
  expect((await store.get("catalogue"))?.text).toBe(entry.text);
  expect(store.scope).toBe("cloud");
});
