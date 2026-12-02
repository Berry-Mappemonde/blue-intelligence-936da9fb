import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createMemoryRelayStore } from "./relay-store";
import { createSciXRelay, scixUpstreamUrl } from "./scix-relay.server";
import {
  SCIX_ROWS,
  SCIX_TTL_SECONDS,
  normalizeSciXRequest,
  parseSciX,
  scixAbsUrl,
  scixSearchUrl,
} from "./scix";

const app = "https://app.test";
const TOKEN = "test-token-not-real";
const paper = (bibcode: string, extra: Record<string, unknown> = {}) => ({
  bibcode,
  title: [`Paper ${bibcode}`],
  author: ["Rivera, A.", "Chen, B."],
  year: "2020",
  doi: ["10.1038/s41561-020-1234-5"],
  citation_count: 4,
  ...extra,
});
const ads = (docs: unknown[], numFound = docs.length) => ({ response: { numFound, docs } });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SciX parsing", () => {
  it("keeps five papers, real fields, and does not invent a missing citation or DOI", () => {
    const docs = [
      paper("not a bibcode"),
      ...Array.from({ length: 6 }, (_, index) =>
        paper(
          `2020NatGe..13..12${index}A`,
          index === 5 ? { citation_count: undefined, doi: undefined, title: "Sixth paper" } : {},
        ),
      ),
    ];
    const parsed = parseSciX(ads(docs, 40));
    expect(parsed.papers).toHaveLength(SCIX_ROWS);
    expect(parsed.papers.map((item) => item.bibcode)).not.toContain("2020NatGe..13..125A");
    expect(parsed.papers[0]).toMatchObject({
      year: 2020,
      doi: "10.1038/s41561-020-1234-5",
      citation_count: 4,
      authors: ["Rivera, A.", "Chen, B."],
    });
    expect(parsed.papers[0]?.url).toBe(scixAbsUrl(parsed.papers[0]!.bibcode));
    expect(parsed.papers[0]?.url.startsWith("https://scixplorer.org/abs/")).toBe(true);
    const bare = parseSciX(
      ads([paper("2020NatGe..13..123A", { citation_count: undefined, doi: undefined })]),
    );
    expect(bare.papers[0]).toMatchObject({ citation_count: null, doi: null });
  });
  it("treats zero matches as an empty result", () => {
    expect(parseSciX(ads([], 0))).toEqual({ numFound: 0, papers: [] });
    expect(() => parseSciX({ message: "nope" })).toThrow();
    expect(() => parseSciX(ads([{ title: "missing bibcode" }], 3))).toThrow();
  });
});

describe("SciX relay", () => {
  const request = (path: string, method = "GET") => new Request(app + path, { method });
  it("rejects bad requests and a missing token without calling upstream", async () => {
    vi.stubEnv("ADS_API_TOKEN", "");
    const fetcher = vi.fn();
    const relay = createSciXRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    expect((await relay(request("/api/scix?preset=nyc", "POST"))).status).toBe(405);
    expect((await relay(request("/api/scix?preset=mars"))).status).toBe(400);
    expect((await relay(request("/api/scix?preset=nyc&q=secret"))).status).toBe(400);
    const missing = await relay(request("/api/scix?preset=nyc"));
    expect(missing.status).toBe(401);
    const body = await missing.json();
    expect(body.error.code).toBe("AUTH_UNCONFIGURED");
    expect(body.searchUrl).toBe(scixSearchUrl("New York"));
    expect(JSON.stringify(body)).not.toContain("ADS_API_TOKEN");
    expect(fetcher).not.toHaveBeenCalled();
    expect(normalizeSciXRequest(request("/api/scix?preset=pr-usvi")).keyword).toBe("Puerto Rico");
  });
  it("distinguishes token rejection, rate limit, and a cached empty match", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new URL(String(url)).origin).toBe("https://api.adsabs.harvard.edu");
      expect(new URL(String(url)).pathname).toBe("/v1/search/query");
      expect(new URL(String(url)).searchParams.get("rows")).toBe("5");
      expect(init?.method).toBe("GET");
      expect(init?.redirect).toBe("manual");
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
      expect(new Headers(init?.headers).get("User-Agent")).toMatch(/^Blue-Intelligence\/1\.0 /);
      const mode = new URL(String(url)).searchParams.get("q");
      if (mode?.includes("New York"))
        return new Response(JSON.stringify({ message: "nope" }), { status: 401 });
      if (mode?.includes("Puerto Rico")) return new Response("slow", { status: 429 });
      return Response.json(ads([], 0));
    });
    const relay = createSciXRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 0,
    );
    const denied = await relay(request("/api/scix?preset=nyc"));
    expect(denied.status).toBe(401);
    expect((await denied.json()).error.code).toBe("UPSTREAM_AUTH");
    await relay(request("/api/scix?preset=nyc"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    const limited = await relay(request("/api/scix?preset=pr-usvi"));
    expect(limited.status).toBe(429);
    const limitedBody = await limited.json();
    expect(limitedBody.error.code).toBe("RATE_LIMIT");
    expect(limitedBody.searchUrl).toBe("https://scixplorer.org/search?q=Puerto+Rico");
    const empty = await relay(request("/api/scix?preset=world&q=Brest&lat=48.39&lon=-4.49"));
    const emptyBody = await empty.json();
    expect(empty.status).toBe(200);
    expect(emptyBody.outcome).toBe("empty");
    expect(emptyBody.papers).toEqual([]);
    expect(emptyBody.numFound).toBe(0);
    expect(emptyBody.cache.ttlSeconds).toBe(SCIX_TTL_SECONDS);
    expect(emptyBody.searchUrl).toBe(scixSearchUrl("Brest"));
    await relay(request("/api/scix?preset=world&q=Brest&lat=48.39&lon=-4.49"));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it("returns five deep links and never echoes the token", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const docs = Array.from({ length: 6 }, (_, index) => paper(`2020NatGe..13..12${index}A`));
    const fetcher = vi.fn(async () => Response.json(ads(docs, 11)));
    const body = await (
      await createSciXRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
      )(request("/api/scix?preset=nyc"))
    ).json();
    expect(body.outcome).toBe("ok");
    expect(body.papers).toHaveLength(5);
    expect(
      body.papers.every(
        (item: { url: string; bibcode: string }) =>
          item.url === `https://scixplorer.org/abs/${item.bibcode}`,
      ),
    ).toBe(true);
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    const leaked = vi.fn(async () =>
      Response.json({
        response: { numFound: 1, docs: [paper("2020NatGe..13..123A")] },
        echo: TOKEN,
      }),
    );
    const unsafe = await createSciXRelay(
      createMemoryRelayStore(),
      leaked as unknown as typeof fetch,
    )(request("/api/scix?preset=nyc"));
    expect(unsafe.status).toBe(502);
    expect(await unsafe.text()).not.toContain(TOKEN);
    expect(scixUpstreamUrl("New York")).toContain(
      "https://api.adsabs.harvard.edu/v1/search/query?",
    );
  });
  it("does not follow redirects", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const fetcher = vi.fn(
      async () =>
        new Response("", { status: 302, headers: { Location: "https://evil.example/token" } }),
    );
    const response = await createSciXRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    )(request("/api/scix?preset=nyc"));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("UPSTREAM_REDIRECT");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("keeps the token read on the server and SciX links same-origin in the browser", () => {
    const server = readFileSync("src/lib/scix-relay.server.ts", "utf8");
    expect(server).toContain('process.env["ADS_API_TOKEN"]');
    expect(server).not.toMatch(/console\.(log|debug|info|warn|error)/);
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
      );
    const client = [...walk("src/bi"), ...walk("src/lib")].filter(
      (path) =>
        !path.endsWith(".server.ts") &&
        !path.includes("/fixtures/") &&
        !path.includes(".test.") &&
        !path.includes("__tests__"),
    );
    const leaked = client.filter((path) => {
      const text = readFileSync(path, "utf8");
      if (/api\.adsabs\.harvard\.edu|api\.scixplorer\.org/.test(text)) return true;
      if (path === "src/lib/site-pages.ts") return /ADS_API_TOKEN\s*[:=]\s*["'][^"']+["']/.test(text);
      return text.includes("ADS_API_TOKEN");
    });
    expect(leaked).toEqual([]);
    expect(readFileSync("src/bi/components/SciX.jsx", "utf8")).toContain("/api/scix?");
    expect(readFileSync("src/routes/api/scix.ts", "utf8")).toContain("await import");
  });
});
