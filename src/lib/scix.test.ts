import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createMemoryRelayStore } from "./relay-store";
import { createSciXRelay, scixAdsUrl, scixUpstreamUrl } from "./scix-relay.server";
import {
  SCIX_PREVIEW,
  SCIX_ROWS,
  SCIX_SORT,
  SCIX_TTL_SECONDS,
  buildScixAdsPlan,
  filterSciXPapers,
  formatSciXCitation,
  normalizeSciXRequest,
  parseSciX,
  sanitizePlaceKeyword,
  scixAbsUrl,
  scixBrowserPath,
  scixSearchUrl,
  sortSciXPapersByTitle,
} from "./scix";
import { normalizePlaceKeyword } from "./places";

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
const bibcode = (index: number) => `2020NatGe..13.${String(index).padStart(4, "0")}A`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SciX parsing", () => {
  it("keeps twenty papers, real fields, and does not invent a missing citation or DOI", () => {
    const docs = [
      paper("not a bibcode"),
      ...Array.from({ length: 21 }, (_, index) =>
        paper(
          bibcode(index),
          index === 20
            ? { citation_count: undefined, doi: undefined, title: "Overflow paper" }
            : {},
        ),
      ),
    ];
    const parsed = parseSciX(ads(docs, 40));
    expect(SCIX_ROWS).toBe(20);
    expect(SCIX_PREVIEW).toBe(5);
    expect(parsed.papers).toHaveLength(SCIX_ROWS);
    expect(parsed.papers.map((item) => item.bibcode)).not.toContain(bibcode(20));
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

function expectMarineQuery(query: string, place: string) {
  expect(query).toContain("database:earthscience");
  expect(query).toContain(place);
  expect(query).toMatch(/marine|coastal|ocean/);
  expect(query).not.toMatch(/database:(?:astronomy|physics|general)/);
  expect(query).not.toContain("citation_count");
}

describe("SciX place queries", () => {
  it("scopes Pier 25, La Rochelle and San Juan to earth and marine science", () => {
    const pier = buildScixAdsPlan({ keyword: "Pier 25 Marina", lat: 40.72, lon: -74.01 });
    const rochelle = buildScixAdsPlan({ keyword: "La Rochelle", lat: 46.16, lon: -1.15 });
    const sanJuan = buildScixAdsPlan({ keyword: "San Juan Harbor", lat: 18.4655, lon: -66.1057 });
    expect(pier.length).toBeGreaterThan(1);
    expectMarineQuery(pier[0]!, "Pier 25 Marina");
    expectMarineQuery(pier[1]!, "New York");
    expect(pier[1]).toContain("New York Harbor");
    expectMarineQuery(rochelle[0]!, "La Rochelle");
    expectMarineQuery(rochelle[1]!, "Bay of Biscay");
    expectMarineQuery(sanJuan[0]!, "San Juan Harbor");
    expectMarineQuery(sanJuan[1]!, "Puerto Rico");
    for (const query of [...pier, ...rochelle, ...sanJuan]) {
      const url = new URL(scixAdsUrl(query));
      expect(url.searchParams.get("sort")).toBe(SCIX_SORT);
      expect(url.searchParams.get("rows")).toBe("20");
      expect(url.searchParams.get("q")).toBe(query);
      expect(url.toString()).not.toContain("citation_count+desc");
      expect(url.toString()).not.toContain("citation_count desc");
    }
    expect(new URL(scixUpstreamUrl("New York")).searchParams.get("sort")).toBe("score desc");
    expect(buildScixAdsPlan({ keyword: "Brest", lat: 48.39, lon: -4.49 })).toHaveLength(1);
  });
  it("keeps exact, coastal, theme and cited sorts inside earthscience", () => {
    const exact = buildScixAdsPlan({
      keyword: "Pier 25 Marina",
      lat: 40.72,
      lon: -74.01,
      scope: "exact",
    });
    expect(exact).toHaveLength(1);
    expectMarineQuery(exact[0]!, "Pier 25 Marina");
    expect(exact[0]).not.toContain("New York Harbor");
    const region = buildScixAdsPlan({
      keyword: "Pier 25 Marina",
      lat: 40.72,
      lon: -74.01,
      scope: "region",
      theme: "tides",
      userKeyword: "microplastic",
    });
    expect(region).toHaveLength(1);
    expectMarineQuery(region[0]!, "New York");
    expect(region[0]).toContain("New York Harbor");
    expect(region[0]).toContain("tide");
    expect(region[0]).toContain('"microplastic"');
    expect(region[0]).not.toContain("Pier 25");
    const cited = new URL(scixAdsUrl(region[0]!, "cited"));
    expect(cited.searchParams.get("rows")).toBe("20");
    expect(cited.searchParams.get("sort")).toBe("citation_count desc");
    expect(cited.searchParams.get("q")).toContain("database:earthscience");
    expect(cited.searchParams.get("q")).not.toMatch(/database:(?:astronomy|physics|general)/);
    expect(new URL(scixAdsUrl(exact[0]!, "newest")).searchParams.get("sort")).toBe("date desc");
    const trapped = buildScixAdsPlan({
      keyword: "Brest",
      lat: 48.39,
      lon: -4.49,
      scope: "exact",
      userKeyword: "a) OR (astronomy",
    })[0]!;
    expect(trapped).toContain('title:"a) OR (astronomy"');
    expect(trapped.startsWith("database:earthscience AND")).toBe(true);
    expect(trapped).toContain("Brest");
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
    expect(body.searchUrl).toBe(scixSearchUrl(buildScixAdsPlan({ keyword: "New York" })[0]!));
    expect(new URL(body.searchUrl).searchParams.get("q")).toContain("database:earthscience");
    expect(JSON.stringify(body)).not.toContain("ADS_API_TOKEN");
    expect(fetcher).not.toHaveBeenCalled();
    expect(normalizeSciXRequest(request("/api/scix?preset=pr-usvi")).keyword).toBe("Puerto Rico");
  });
  it("distinguishes token rejection, rate limit, and a cached empty match", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new URL(String(url)).origin).toBe("https://api.adsabs.harvard.edu");
      expect(new URL(String(url)).pathname).toBe("/v1/search/query");
      expect(new URL(String(url)).searchParams.get("rows")).toBe("20");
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
    expect(limitedBody.searchUrl).toBe(
      scixSearchUrl(buildScixAdsPlan({ keyword: "Puerto Rico" })[0]!),
    );
    const empty = await relay(request("/api/scix?preset=world&q=Brest&lat=48.39&lon=-4.49"));
    const emptyBody = await empty.json();
    expect(empty.status).toBe(200);
    expect(emptyBody.outcome).toBe("empty");
    expect(emptyBody.papers).toEqual([]);
    expect(emptyBody.numFound).toBe(0);
    expect(emptyBody.cache.ttlSeconds).toBe(SCIX_TTL_SECONDS);
    expect(emptyBody.searchUrl).toBe(
      scixSearchUrl(buildScixAdsPlan({ keyword: "Brest", lat: 48.39, lon: -4.49 })[0]!),
    );
    await relay(request("/api/scix?preset=world&q=Brest&lat=48.39&lon=-4.49"));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it("returns twenty deep links and never echoes the token", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const docs = Array.from({ length: 21 }, (_, index) => paper(bibcode(index)));
    const fetcher = vi.fn(async () => Response.json(ads(docs, 11)));
    const body = await (
      await createSciXRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
      )(request("/api/scix?preset=nyc"))
    ).json();
    expect(body.outcome).toBe("ok");
    expect(body.papers).toHaveLength(20);
    expect(body.papers.map((item: { bibcode: string }) => item.bibcode)).not.toContain(bibcode(20));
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
  it("widens a small marina to its coast and never sorts by citation count", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      urls.push(String(url));
      const params = new URL(String(url)).searchParams;
      const q = params.get("q") ?? "";
      expect(params.get("sort")).toBe("score desc");
      expect(q).toContain("database:earthscience");
      expect(q).toMatch(/marine|coastal|ocean/);
      expect(q).not.toMatch(/database:(?:astronomy|physics)/);
      if (q.includes("Pier 25")) return Response.json(ads([], 0));
      expect(q).toContain("New York");
      return Response.json(ads([paper("2020NatGe..13..123A")], 1));
    });
    const response = await createSciXRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    )(request("/api/scix?preset=world&q=Pier%2025%20Marina&lat=40.72&lon=-74.01"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.outcome).toBe("ok");
    expect(body.papers).toHaveLength(1);
    expect(urls).toHaveLength(2);
    expect(urls.join("\n")).not.toContain("citation_count+desc");
    expect(urls.join("\n")).not.toContain("citation_count desc");
  });
  it("cites and filters only inside the earthscience place query", async () => {
    vi.stubEnv("ADS_API_TOKEN", TOKEN);
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      urls.push(String(url));
      return Response.json(ads([], 0));
    });
    const relay = createSciXRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const cited = await relay(
      request(
        "/api/scix?preset=world&q=Pier%2025%20Marina&lat=40.72&lon=-74.01&scope=exact&sort=cited&theme=sediments&keyword=microplastic",
      ),
    );
    expect(cited.status).toBe(200);
    expect(urls).toHaveLength(1);
    const params = new URL(urls[0]!).searchParams;
    const q = params.get("q") ?? "";
    expect(params.get("rows")).toBe("20");
    expect(params.get("sort")).toBe("citation_count desc");
    expect(q).toContain("database:earthscience");
    expect(q).toContain("Pier 25 Marina");
    expect(q).toContain("sediment");
    expect(q).toContain('"microplastic"');
    expect(q).toMatch(/marine|coastal|ocean/);
    expect(q).not.toMatch(/database:(?:astronomy|physics|general)/);
    expect(q).not.toContain("New York Harbor");
    const newest = await relay(
      request(
        "/api/scix?preset=world&q=La%20Rochelle&lat=46.16&lon=-1.15&scope=region&sort=newest",
      ),
    );
    expect(newest.status).toBe(200);
    const coast = new URL(urls[1]!).searchParams;
    expect(coast.get("sort")).toBe("date desc");
    expect(coast.get("q")).toContain("database:earthscience");
    expect(coast.get("q")).toContain("Bay of Biscay");
    expect(coast.get("q")).toContain("Golfe de Gascogne");
    expect((await relay(request("/api/scix?preset=nyc&keyword=a"))).status).toBe(400);
    expect((await relay(request("/api/scix?preset=nyc&sort=title"))).status).toBe(400);
    expect((await relay(request("/api/scix?preset=nyc&keyword=%22astronomy%22"))).status).toBe(400);
    expect(normalizeSciXRequest(request("/api/scix?preset=nyc&keyword=tidal")).userKeyword).toBe(
      "tidal",
    );
    expect(normalizeSciXRequest(request("/api/scix?preset=nyc&keyword=tidal")).keyword).toBe(
      "New York",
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
      if (path === "src/lib/site-pages.ts")
        return /ADS_API_TOKEN\s*[:=]\s*["'][^"']+["']/.test(text);
      return text.includes("ADS_API_TOKEN");
    });
    expect(leaked).toEqual([]);
    expect(readFileSync("src/bi/components/SciX.jsx", "utf8")).toContain("/api/scix?");
    expect(readFileSync("src/routes/api/scix.ts", "utf8")).toContain("await import");
  });
});

describe("SciX panel helpers", () => {
  const papers = [
    {
      bibcode: "2020NatGe..13..123A",
      title: "Zebra tides",
      authors: ["Rivera, A."],
      year: 2020,
      doi: "10.1038/s41561-020-1234-5",
      citation_count: 4,
      url: "https://scixplorer.org/abs/2020NatGe..13..123A",
    },
    {
      bibcode: "2021JGRC..126..456B",
      title: "Alpha harbor",
      authors: ["Chen, B."],
      year: 2019,
      doi: null,
      citation_count: null,
      url: "https://scixplorer.org/abs/2021JGRC..126..456B",
    },
  ];
  it("filters loaded titles, authors, bibcodes and years on the client", () => {
    expect(filterSciXPapers(papers, "  ")).toHaveLength(2);
    expect(filterSciXPapers(papers, "zebra").map((item) => item.bibcode)).toEqual([
      "2020NatGe..13..123A",
    ]);
    expect(filterSciXPapers(papers, "chen").map((item) => item.title)).toEqual(["Alpha harbor"]);
    expect(filterSciXPapers(papers, "2021JGRC").map((item) => item.year)).toEqual([2019]);
    expect(filterSciXPapers(papers, "2019").map((item) => item.title)).toEqual(["Alpha harbor"]);
    expect(filterSciXPapers(papers, "nope")).toEqual([]);
  });
  it("sorts titles alphabetically without a server request", () => {
    expect(sortSciXPapersByTitle(papers).map((item) => item.title)).toEqual([
      "Alpha harbor",
      "Zebra tides",
    ]);
    expect(papers.map((item) => item.title)).toEqual(["Zebra tides", "Alpha harbor"]);
    const tagged = [{ title: "<SUB>Zebra</SUB> tides" }, { title: "Alpha harbor" }];
    expect(sortSciXPapersByTitle(tagged).map((item) => item.title)).toEqual([
      "Alpha harbor",
      "<SUB>Zebra</SUB> tides",
    ]);
  });
  it("formats a copyable citation from authors, year, title and DOI or bibcode", () => {
    expect(formatSciXCitation(papers[0]!)).toBe(
      "Rivera, A. (2020). Zebra tides. https://doi.org/10.1038/s41561-020-1234-5",
    );
    expect(formatSciXCitation(papers[1]!)).toBe(
      "Chen, B. (2019). Alpha harbor. 2021JGRC..126..456B",
    );
    expect(
      formatSciXCitation({
        authors: ["Ada, A."],
        year: 2020,
        title: "PM <SUB>2.5</SUB> over the harbor",
        doi: null,
        bibcode: "2020NatGe..13..123A",
      }),
    ).toBe("Ada, A. (2020). PM 2.5 over the harbor. 2020NatGe..13..123A");
  });
  it("builds a same-origin query that keeps the place in q", () => {
    const path = scixBrowserPath({
      placeName: "Great Kills Harbor",
      lat: 40.58,
      lon: -74.1,
      scope: "region",
      theme: "biodiversity",
      sort: "newest",
      userKeyword: "eelgrass",
    });
    expect(path.startsWith("/api/scix?")).toBe(true);
    const params = new URLSearchParams(path.slice(path.indexOf("?")));
    expect(params.get("preset")).toBe("world");
    expect(params.get("q")).toBe("Great Kills Harbor");
    expect(params.get("keyword")).toBe("eelgrass");
    expect(params.get("scope")).toBe("region");
    expect(params.get("theme")).toBe("biodiversity");
    expect(params.get("sort")).toBe("newest");
    expect(path).not.toContain("adsabs");
  });
});
describe("SciX place keyword normalization", () => {
  it("normalizes compound port names via sanitizePlaceKeyword + normalizePlaceKeyword", () => {
    const normalize = (name: string) => sanitizePlaceKeyword(normalizePlaceKeyword(name));
    expect(normalize("Road Town Jetty / Port of Road Town")).toBe("Road Town");
    expect(normalize("Pier 25 Marina")).toBe("Pier 25");
    expect(normalize("La Rochelle Port")).toBe("La Rochelle");
    expect(normalize("San Juan Harbor")).toBe("San Juan");
  });
  it("falls back to preset keyword when normalized name is too short", () => {
    const normalize = (name: string) => sanitizePlaceKeyword(normalizePlaceKeyword(name));
    expect(normalize("A / B")).toBe("A");
  });
});
