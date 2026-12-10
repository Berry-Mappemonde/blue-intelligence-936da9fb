import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createMemoryRelayStore } from "./relay-store";
import { createHydroShareRelay } from "./hydroshare-relay.server";
import {
  coverageMatch,
  normalizeHydroShareRequest,
  parseHydroSharePage,
  selectResources,
  HS_MAX_PAGES,
  HS_PAGE_SIZE,
} from "./hydroshare";
import { PRESETS } from "./places";
import { normalizePlaceKeyword } from "./places";

const fx = (n: string) => JSON.parse(readFileSync(`src/lib/fixtures/${n}`, "utf8"));
const PR = fx("hydroshare-puerto-rico-p1.json"),
  NY = fx("hydroshare-new-york-p1.json"),
  JB = fx("hydroshare-jamaica-bay-p1.json");
const app = "https://app.test";
const page = (results: unknown[], next = false) =>
  new Response(
    JSON.stringify({
      count: results.length,
      next: next ? "https://evil.test/next" : null,
      previous: null,
      results,
    }),
  );

describe("HydroShare parsing and coverage filter (recorded fixtures)", () => {
  it("PR page parses, keeps only in-area coverage or labeled regional items, ≤10", () => {
    const p = parseHydroSharePage(PR);
    expect(p.results.length).toBe(50);
    expect(p.hasNext).toBe(true);
    const r = selectResources(p.results, PRESETS["pr-usvi"].bbox);
    expect(r.items.length + r.regional.length).toBeLessThanOrEqual(10);
    expect(r.coverageTotal).toBeGreaterThan(0);
    expect(r.items.every((i) => i.match === "coverage" && i.coverage)).toBe(true);
    expect(r.regional.every((i) => i.match === "regional" && i.coverage === null)).toBe(true);
    expect(coverageMatch(p.results[0]!["coverages"], PRESETS["pr-usvi"].bbox).kind).toBe("in");
    expect(
      r.items.every((i) => i.authors.length > 0 && /^\d{4}-\d\d-\d\d$/.test(i.date ?? "")),
    ).toBe(true);
  });
  it("NYC page: box/point coverage outside the NYC bbox is excluded", () => {
    const r = selectResources(parseHydroSharePage(NY).results, PRESETS.nyc.bbox);
    expect(r.outsideTotal).toBeGreaterThan(0);
    expect(r.coverageTotal + r.regionalTotal + r.outsideTotal).toBeLessThanOrEqual(50);
  });
  it("coverage geometry rules", () => {
    const b = PRESETS.nyc.bbox;
    expect(coverageMatch([{ type: "point", value: { north: 40.7, east: -74 } }], b).kind).toBe(
      "in",
    );
    expect(
      coverageMatch([{ type: "point", value: { north: 40.716, east: -72.2692 } }], b).kind,
    ).toBe("out");
    expect(
      coverageMatch(
        [
          {
            type: "box",
            value: { northlimit: 42, southlimit: 40.9, eastlimit: -73, westlimit: -75 },
          },
        ],
        b,
      ).kind,
    ).toBe("in");
    expect(coverageMatch([{ type: "period", value: {} }], b).kind).toBe("none");
    expect(coverageMatch([], b).kind).toBe("none");
  });
  it("DOI only for published or upstream DOI; link from the validated id", () => {
    const base = {
      resource_title: "T",
      authors: ["A"],
      coverages: [],
      date_created: "2020-01-02T00:00:00Z",
    };
    const r = selectResources(
      [
        { ...base, resource_id: "a".repeat(32), published: true, doi: null },
        { ...base, resource_id: "b".repeat(32), published: false, doi: null },
        { ...base, resource_id: "../x", published: true },
      ],
      PRESETS.nyc.bbox,
    );
    const all = [...r.items, ...r.regional];
    expect(all.map((i) => [i.doi, i.url])).toEqual([
      [`10.4211/hs.${"a".repeat(32)}`, `https://www.hydroshare.org/resource/${"a".repeat(32)}/`],
      [null, `https://www.hydroshare.org/resource/${"b".repeat(32)}/`],
    ]);
  });
  it("zero-result fixture is valid no-data", () => {
    expect(JB.count).toBe(0);
    expect(selectResources(parseHydroSharePage(JB).results, PRESETS.nyc.bbox)).toMatchObject({
      items: [],
      regional: [],
      coverageTotal: 0,
    });
    expect(() => parseHydroSharePage({ detail: "x" })).toThrow();
  });
});

describe("HydroShare relay", () => {
  it("validates params and rejects method/path without upstream fetch", async () => {
    const f = vi.fn();
    const relay = createHydroShareRelay(createMemoryRelayStore(), f as unknown as typeof fetch);
    for (const [url, method, status] of [
      ["/api/hydroshare?preset=nyc", "POST", 405],
      ["/api/hydroshare/x?preset=nyc", "GET", 404],
      ["/api/hydroshare?preset=mars", "GET", 400],
      ["/api/hydroshare?preset=nyc&q=x", "GET", 400],
      ["/api/hydroshare?preset=world&q=a", "GET", 400],
      ["/api/hydroshare?preset=world&q=Brest", "GET", 400],
      ["/api/hydroshare?preset=nyc&page=9", "GET", 400],
    ] as const)
      expect((await relay(new Request(app + url, { method }))).status).toBe(status);
    expect(f).not.toHaveBeenCalled();
    expect(
      normalizeHydroShareRequest(
        new Request(`${app}/api/hydroshare?preset=world&q=Brest&lat=48.38&lon=-4.49`),
      ).bbox,
    ).toEqual([-5.5, 47.5, -3.5, 49.5]);
  });
  it("normalizes compound port names for world preset queries (Road Town Jetty / Port of Road Town → Road Town)", () => {
    expect(normalizePlaceKeyword("Road Town Jetty / Port of Road Town")).toBe("Road Town");
    expect(normalizePlaceKeyword("Pier 25 Marina")).toBe("Pier 25");
    expect(normalizePlaceKeyword("La Rochelle Port")).toBe("La Rochelle");
    expect(normalizePlaceKeyword("San Juan Harbor")).toBe("San Juan");
  });
  it("bounded explicit paging: ≤3 pages of ≤50, never follows upstream next URLs, caches 24 h", async () => {
    const urls: string[] = [];
    const f = vi.fn(async (u: string) => {
      urls.push(u);
      return page(PR.results, true);
    });
    const relay = createHydroShareRelay(
      createMemoryRelayStore(),
      f as unknown as typeof fetch,
      () => 0,
    );
    const d = await (await relay(new Request(`${app}/api/hydroshare?preset=pr-usvi`))).json();
    expect(urls.length).toBe(HS_MAX_PAGES);
    expect(d.truncated).toBe(true);
    expect(d.pagesFetched).toBe(3);
    expect(
      urls.every(
        (u) =>
          u.startsWith("https://www.hydroshare.org/hsapi/resource/?") &&
          new URL(u).searchParams.get("count") === String(HS_PAGE_SIZE),
      ),
    ).toBe(true);
    expect(urls.map((u) => new URL(u).searchParams.get("page"))).toEqual(["1", "2", "3"]);
    expect(d.cache.ttlSeconds).toBe(86400);
    await relay(new Request(`${app}/api/hydroshare?preset=pr-usvi`));
    expect(urls.length).toBe(3);
  });
  it("zero results across NYC keywords returns no-data with a search link", async () => {
    const f = vi.fn(async () => page([]));
    const d = await (
      await createHydroShareRelay(
        createMemoryRelayStore(),
        f as unknown as typeof fetch,
      )(new Request(`${app}/api/hydroshare?preset=nyc`))
    ).json();
    expect(f).toHaveBeenCalledTimes(3);
    expect(d.items).toEqual([]);
    expect(d.searchUrl).toBe("https://www.hydroshare.org/search/?q=New+York");
  });
  it("no browser-direct HydroShare call in the app bundle sources", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`],
      );
    const offenders = walk("src/bi").filter(
      (p) =>
        /\.(jsx?|tsx?)$/.test(p) &&
        !p.includes("__tests__") &&
        /fetch\([^)]*hydroshare\.org/.test(readFileSync(p, "utf8")),
    );
    expect(offenders).toEqual([]);
    expect(readFileSync("src/bi/components/HydroShare.jsx", "utf8")).toContain("/api/hydroshare?");
  });
});
