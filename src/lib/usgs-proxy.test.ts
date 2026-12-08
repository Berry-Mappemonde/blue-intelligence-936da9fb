import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createUsgsProxy } from "./usgs-proxy.server";
import { createMemoryRelayStore } from "./relay-store";
import { validateWaterBbox, normalizeUsgsRequest } from "./usgs-policy";
const url = "https://app.test/api/usgs-proxy?bbox=-74.233,40.444,-74.033,40.644";
const empty = { type: "FeatureCollection", features: [], links: [] };
afterEach(() => vi.unstubAllEnvs());
describe("USGS relay contracts", () => {
  it("fixed site filter includes all coastal and fallback types without accepting arbitrary CQL", () => {
    const q = normalizeUsgsRequest(new Request(`${url}&collection=monitoring-locations`));
    expect(q.params.get("filter")).toBe("site_type_code IN ('ES','OC','OC-CO','ST-TS','ST','LK')");
    expect(q.params.get("filter-lang")).toBe("cql2-text");
  });
  it("cache survives a new relay instance through the shared store", async () => {
    const store = createMemoryRelayStore(),
      f = vi.fn<typeof fetch>(async () => Response.json(empty));
    await createUsgsProxy(store, f)(new Request(url));
    const d = await (await createUsgsProxy(store, f)(new Request(url))).json();
    expect(d.cache.hit).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it.each(["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])(
    "rejects %s before any storage/upstream fetch",
    async (method) => {
      const fetcher = vi.fn();
      const store = createMemoryRelayStore();
      const get = vi.spyOn(store, "get");
      const r = await createUsgsProxy(store, fetcher)(new Request(url, { method }));
      expect(r.status).toBe(405);
      expect(fetcher).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );
  it("rejects arbitrary paths without fetch", async () => {
    const f = vi.fn();
    expect(
      (
        await createUsgsProxy(
          createMemoryRelayStore(),
          f,
        )(new Request(url.replace("usgs-proxy", "other")))
      ).status,
    ).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });
  it.each([
    "collection=evil",
    "limit=101",
    "pages=4",
    "parameter_code=62619",
    "url=https://evil.test",
    "bbox=0,0,2,2",
    "limit=1&limit=2",
    "monitoring_location_id=evil",
  ])("rejects invalid %s without fetch", async (query) => {
    const f = vi.fn();
    const q = query.startsWith("bbox=")
      ? `https://app.test/api/usgs-proxy?${query}`
      : `${url}&${query}`;
    expect((await createUsgsProxy(createMemoryRelayStore(), f)(new Request(q))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  it.each(["0,0,1.001,1", "0,0,1,1.001", "180,0,-178,1", "0,1,1,0", "NaN,0,1,1", ",0,1,1"])(
    "rejects bbox %s",
    (b) => expect(() => validateWaterBbox(b)).toThrow(),
  );
  it("accepts a one-degree bbox", () => expect(validateWaterBbox("0,0,1,1")).toEqual([0, 0, 1, 1]));
  it("splits antimeridian bbox into bounded fixed-origin requests", async () => {
    const f = vi.fn<typeof fetch>(async () => Response.json(empty));
    await createUsgsProxy(
      createMemoryRelayStore(),
      f,
    )(new Request("https://app.test/api/usgs-proxy?bbox=179.9,0,-179.9,0.2"));
    expect(f).toHaveBeenCalledTimes(2);
    expect(String(f.mock.calls[0]?.[0])).toContain("bbox=179.9%2C0%2C180%2C0.2");
  });
  it("returns honest no-data and coalesces concurrent keyless calls", async () => {
    vi.stubEnv("USGS_API_KEY", "");
    const f = vi.fn<typeof fetch>(async () => Response.json(empty));
    const proxy = createUsgsProxy(createMemoryRelayStore(), f);
    const responses = await Promise.all([proxy(new Request(url)), proxy(new Request(url))]);
    expect(f).toHaveBeenCalledTimes(1);
    const body0 = await responses[0]?.json();
    expect(body0?.features).toEqual([]);
    const opts = f.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(opts).toBeDefined();
    if (opts) {
      expect(new Headers(opts.headers).has("X-Api-Key")).toBe(false);
      expect(opts.redirect).toBe("manual");
      expect(new Headers(opts.headers).get("User-Agent")).toBe(
        "Blue-Intelligence/1.0 (read-only USGS water; lovable.blueintelligence.online)",
      );
    }
  });
  it.each([
    ["latest-continuous", 600],
    ["monitoring-locations", 86400],
    ["time-series-metadata", 86400],
  ] as const)("caches %s for exact %s seconds", async (collection, ttl) => {
    let time = 0;
    const f = vi.fn<typeof fetch>(async () => Response.json(empty));
    const proxy = createUsgsProxy(createMemoryRelayStore(), f, () => time);
    await proxy(new Request(`${url}&collection=${collection}`));
    time = ttl * 1000 - 1;
    expect(
      (await (await proxy(new Request(`${url}&collection=${collection}`))).json()).cache.hit,
    ).toBe(true);
    time++;
    await proxy(new Request(`${url}&collection=${collection}`));
    expect(f).toHaveBeenCalledTimes(2);
  });
  it.each([
    [429, "RATE_LIMIT"],
    [500, "UPSTREAM_OUTAGE"],
    [302, "UPSTREAM_REDIRECT"],
  ] as const)("distinguishes HTTP %s as %s and never caches errors", async (status, code) => {
    const f = vi.fn<typeof fetch>(async () => new Response("", { status }));
    const proxy = createUsgsProxy(createMemoryRelayStore(), f);
    for (let i = 0; i < 2; i++) {
      const r = await proxy(new Request(url));
      expect((await r.json()).error.code).toBe(code);
    }
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("distinguishes parse failure", async () => {
    const r = await createUsgsProxy(
      createMemoryRelayStore(),
      async () => new Response("broken"),
    )(new Request(url));
    expect((await r.json()).error.code).toBe("PARSE_FAILURE");
  });
  it("never stores a failure disguised as an empty success collection", async () => {
    const store = createMemoryRelayStore(),
      set = vi.spyOn(store, "set");
    const f = vi.fn<typeof fetch>(async () =>
      Response.json({
        type: "FeatureCollection",
        features: [],
        error: { code: "UPSTREAM_OUTAGE" },
      }),
    );
    const proxy = createUsgsProxy(store, f);
    expect((await proxy(new Request(url))).status).toBe(502);
    await proxy(new Request(url));
    expect(set).not.toHaveBeenCalled();
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("timeout is not no-data", async () => {
    vi.useFakeTimers();
    try {
      const f: typeof fetch = async (_u, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      const promise = createUsgsProxy(createMemoryRelayStore(), f)(new Request(url));
      await vi.advanceTimersByTimeAsync(4501);
      expect((await (await promise).json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([429, 500])("serves labeled stale fallback for %s", async (status) => {
    let time = 0,
      fail = false;
    const f = vi.fn<typeof fetch>(async () =>
      fail ? new Response("", { status }) : Response.json(empty),
    );
    const proxy = createUsgsProxy(createMemoryRelayStore(), f, () => time);
    await proxy(new Request(url));
    time = 600001;
    fail = true;
    const d = await (await proxy(new Request(url))).json();
    expect(d.cache.stale).toBe(true);
    expect(d.fetchedAt).toBe("1970-01-01T00:00:00.000Z");
    expect(d.warning.code).toBe(status === 429 ? "RATE_LIMIT" : "UPSTREAM_OUTAGE");
  });
  it("bounds pagination and labels partial coverage", async () => {
    const f = vi.fn<typeof fetch>(async () =>
      Response.json({
        ...empty,
        links: [
          {
            rel: "next",
            href: "https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items?cursor=abc",
          },
        ],
      }),
    );
    const d = await (await createUsgsProxy(createMemoryRelayStore(), f)(new Request(url))).json();
    expect(f).toHaveBeenCalledTimes(2);
    expect(d.partial).toBe(true);
  });
  it("rejects foreign next URLs without following them", async () => {
    const f = vi.fn<typeof fetch>(async () =>
      Response.json({ ...empty, links: [{ rel: "next", href: "https://evil.test/?cursor=abc" }] }),
    );
    const r = await createUsgsProxy(createMemoryRelayStore(), f)(new Request(url));
    expect((await r.json()).error.code).toBe("PARSE_FAILURE");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("private optional key stays in server header, never response or logs", async () => {
    const sentinel = "private-test-sentinel";
    vi.stubEnv("USGS_API_KEY", sentinel);
    const log = vi.spyOn(console, "log");
    const error = vi.spyOn(console, "error");
    const f = vi.fn<typeof fetch>(async () => Response.json(empty));
    const r = await createUsgsProxy(createMemoryRelayStore(), f)(new Request(url));
    expect(
      new Headers((f.mock.calls[0]?.[1] as RequestInit | undefined)?.headers).get("X-Api-Key"),
    ).toBe(sentinel);
    expect(await r.text()).not.toContain(sentinel);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    log.mockRestore();
    error.mockRestore();
  });
  it("rejects an upstream response echoing the key rather than serializing it", async () => {
    vi.stubEnv("USGS_API_KEY", "private-test-sentinel");
    const r = await createUsgsProxy(createMemoryRelayStore(), async () =>
      Response.json({ ...empty, echo: "private-test-sentinel" }),
    )(new Request(url));
    expect(await r.text()).not.toContain("private-test-sentinel");
    expect(r.status).toBe(502);
  });
  it("key env reads exist only in server module, never browser modules", () => {
    const source = readFileSync("src/lib/usgs-proxy.server.ts", "utf8");
    expect(source).toContain('process.env["USGS_API_KEY"]');
    for (const path of [
      "src/lib/usgs-water.ts",
      "src/lib/usgs-policy.ts",
      "src/bi/components/UsgsWater.jsx",
      "src/routes/api/usgs-proxy.ts",
    ])
      expect(readFileSync(path, "utf8")).not.toContain("USGS_API_KEY");
    expect(source).not.toMatch(/console\.(log|error|warn)/);
    expect(readFileSync("src/routes/api/usgs-proxy.ts", "utf8")).toContain("await import");
  });
  it.each([401, 403])("maps rejected key %s to typed error, not no-data", async (st) => {
    vi.stubEnv("USGS_API_KEY", "private-test-sentinel");
    const r = await createUsgsProxy(
      createMemoryRelayStore(),
      async () => new Response("{}", { status: st }),
    )(new Request(url));
    const b = await r.json();
    expect(r.status).toBe(502);
    expect(b.error.code).toBe("UPSTREAM_KEY_REJECTED");
    expect(b.features).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain("private-test-sentinel");
  });
  it("keyless 403 is a typed auth error", async () => {
    vi.stubEnv("USGS_API_KEY", "");
    const r = await createUsgsProxy(
      createMemoryRelayStore(),
      async () => new Response("{}", { status: 403 }),
    )(new Request(url));
    expect((await r.json()).error.code).toBe("UPSTREAM_AUTH");
  });
});
