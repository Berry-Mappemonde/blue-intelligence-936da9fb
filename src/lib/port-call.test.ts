import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { haversineKm } from "./geo-seismic";
import {
  OVERPASS_TIMEOUT_MS,
  PORT_CALL_TIMEOUT_MS,
  PORT_CALL_USER_AGENT,
  assertInaturalistUpstream,
  assertMacrostratUpstream,
  assertObisUpstream,
  assertOverpassUpstream,
  assertWikipediaUpstream,
  obisBbox,
  wikipediaSummaryUrl,
} from "./bi-relay-policy";
import { createMemoryRelayStore } from "./relay-store";
import { createInaturalistRelay } from "./inaturalist-relay.server";
import { createMacrostratRelay } from "./macrostrat-relay.server";
import { createObisRelay } from "./obis-relay.server";
import { createOverpassRelay } from "./overpass-relay.server";
import { createWikipediaRelay } from "./wikipedia-relay.server";
import {
  assemblePortCall,
  buildPortCallCsv,
  buildPortCallMatlab,
  buildSpeciesFacts,
  interpretOverpass,
  mergeWikipedia,
  metronomeFromLedger,
  parseInaturalistSpeciesCounts,
  parseMacrostrat,
  parseObisChecklist,
  parseObisOccurrences,
  parseWikipediaGeoSearch,
  parseWikipediaSummary,
  pointInMpa,
  mpaRingsFromCollection,
  type TpFactInput,
} from "./port-call";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const sanJuan = { lat: 18.4655, lon: -66.1057 };
const measured = (
  factId: string,
  value: number | string | null,
  kind = "measured",
  unit: string | null = "s",
): TpFactInput => ({
  factId,
  moduleId: "m8",
  value,
  unit,
  kind,
  source: { id: "open-meteo-marine", url: "https://open-meteo.com/" },
});

describe("port call metronome", () => {
  it("refuses a null Tp and never substitutes a default period", () => {
    expect(metronomeFromLedger([]).intervalS).toBeNull();
    expect(metronomeFromLedger([]).reason).toBe("tp_not_in_ledger");
    const absent = metronomeFromLedger([measured("m8:wave-period-s", null)]);
    expect(absent.intervalS).toBeNull();
    expect(absent.reason).toBe("empty");
    expect(metronomeFromLedger([measured("m8:wave-period-s", -999)]).reason).toBe("sentinel");
    expect(metronomeFromLedger([measured("m8:wave-period-s", "MM")]).reason).toBe("missing");
    expect(metronomeFromLedger([measured("m8:wave-period-s", "NaN")]).reason).toBe("not_a_number");
    expect(metronomeFromLedger([measured("m8:wave-period-s", 4.4, "computed")]).reason).toBe(
      "tp_not_measured",
    );
    const paced = metronomeFromLedger([measured("m8:wave-period-s", 4.4)]);
    expect(paced.intervalS).toBe(4.4);
    expect(paced.reason).toBeNull();
    expect(paced.openMeteo).toBe(true);
    expect(buildPortCallMatlab(null)).toContain("Tp = NaN");
    expect(buildPortCallMatlab(null)).not.toMatch(/Tp = \d/);
    expect(buildPortCallMatlab(4.4)).toContain("Tp = 4.4");
    expect(readFileSync("matlab/port_call_metronome.m", "utf8")).toContain("interval_s = Tp");
    expect(readFileSync("matlab/port_call_metronome.m", "utf8")).toContain("interval_s = NaN");
    expect(readFileSync("matlab/port_call_distance_km.m", "utf8")).toContain("6371.0088");
  });
});

describe("port call Overpass San Juan food", () => {
  const marketplace = interpretOverpass(200, read("overpass-sanjuan-marketplace.json"));
  const shops = interpretOverpass(200, read("overpass-sanjuan-food-shop.json"));

  it("reads 8 recorded food elements and drops the unnamed shop instead of naming it", () => {
    expect(marketplace.available).toBe(true);
    expect(shops.available).toBe(true);
    const elements = [...(marketplace.elements ?? []), ...(shops.elements ?? [])];
    expect(elements).toHaveLength(8);
    const unnamed = elements.find((element) => element.id === 3074181005);
    expect(unnamed?.name).toBeNull();
    expect(unnamed?.nameReason).toBe("empty");
    const model = assemblePortCall({
      ...sanJuan,
      families: [
        { family: "marketplace", available: true, reason: null, elements: marketplace.elements },
        { family: "food-shop", available: true, reason: null, elements: shops.elements },
      ],
      lithology: [],
      wiki: [],
      plants: [],
      redlist: [],
      occurrences: [],
      mpa: { type: "FeatureCollection", features: [] },
      mpaUnavailable: false,
      tpFacts: [],
      macrostratUrl: null,
    });
    expect(model.food).toHaveLength(7);
    expect(model.food.some((poi) => poi.name === "Unnamed" || poi.name === "shop")).toBe(false);
    const luna = model.food.find(
      (poi) => poi.factId === "portcall:food-shop:node:10573614423" || poi.name.includes("Yabisi"),
    );
    const market = model.food.find((poi) => poi.factId === "portcall:marketplace:node:13109174858");
    expect(market?.osmUrl).toBe("https://www.openstreetmap.org/node/13109174858");
    expect(market?.distanceKm).toBeCloseTo(
      haversineKm(sanJuan.lat, sanJuan.lon, 18.4664852, -66.1155041),
      6,
    );
    expect(market?.distanceKm).toBeCloseTo(1.039823762838, 6);
    expect(luna?.name).toContain("Yabisi");
    const soap = interpretOverpass(200, read("overpass-sanjuan-soap-maker.json"));
    expect(soap.available).toBe(true);
    expect(soap.elements).toEqual([]);
  });

  it("falls back after a primary 502 and treats HTTP 200 HTML as unavailable", async () => {
    const html = read("overpass-html-200.html");
    expect(interpretOverpass(200, html)).toEqual({
      available: false,
      reason: "html_200",
      elements: null,
    });
    expect(interpretOverpass(200, '{"remark":"runtime error"}')).toEqual({
      available: false,
      reason: "missing_elements",
      elements: null,
    });
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.method).toBe("GET");
      expect(init.redirect).toBe("manual");
      expect((init.headers as Record<string, string>)["User-Agent"]).toBe(PORT_CALL_USER_AGENT);
      const target = String(url);
      expect(
        target.startsWith("https://overpass-api.de/") ||
          target.startsWith("https://overpass.openstreetmap.fr/"),
      ).toBe(true);
      if (target.startsWith("https://overpass-api.de/"))
        return new Response("busy", { status: 502 });
      if (target.includes("amenity"))
        return new Response(read("overpass-sanjuan-marketplace.json"));
      if (target.includes("seafood")) return new Response(read("overpass-sanjuan-food-shop.json"));
      return new Response("no", { status: 500 });
    });
    const relay = createOverpassRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const response = await relay(
      new Request(`${app}/api/overpass?lat=18.4655&lon=-66.1057&group=food`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-BI-Timeout-Ms")).toBe(String(OVERPASS_TIMEOUT_MS));
    const body = await response.json();
    const elements = body.families.flatMap((family: { elements: unknown[] }) => family.elements);
    expect(elements).toHaveLength(8);
    expect(
      body.families.every(
        (family: { fallback: boolean; host: string }) =>
          family.fallback && family.host === "overpass.openstreetmap.fr",
      ),
    ).toBe(true);
    const calls = fetcher.mock.calls.length;
    const cached = await relay(
      new Request(`${app}/api/overpass?lat=18.46554&lon=-66.10574&group=food`),
    );
    expect((await cached.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(calls);

    const htmlFetcher = vi.fn(
      async () => new Response(html, { status: 200, headers: { "content-type": "text/html" } }),
    );
    const htmlRelay = createOverpassRelay(
      createMemoryRelayStore(),
      htmlFetcher as unknown as typeof fetch,
    );
    const htmlBody = await (
      await htmlRelay(new Request(`${app}/api/overpass?lat=18.4655&lon=-66.1057&group=spa`))
    ).json();
    expect(
      htmlBody.families.every(
        (family: { available: boolean; reason: string; elements: unknown }) =>
          family.available === false && family.reason === "html_200" && family.elements === null,
      ),
    ).toBe(true);

    const blocked = vi.fn();
    const closed = createOverpassRelay(createMemoryRelayStore(), blocked);
    expect(
      (
        await closed(
          new Request(
            `${app}/api/overpass?lat=18.4655&lon=-66.1057&group=food&url=https://evil.example`,
          ),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await closed(
          new Request(`${app}/api/overpass?lat=18.4655&lon=-66.1057&group=food`, {
            method: "POST",
          }),
        )
      ).status,
    ).toBe(405);
    expect(blocked).not.toHaveBeenCalled();
  });
});

describe("port call Macrostrat", () => {
  it("resolves source_id through success.refs and leaves empty lithology empty", async () => {
    const parsed = parseMacrostrat(JSON.parse(read("macrostrat-sanjuan.json")));
    expect(parsed.available).toBe(true);
    const fill = parsed.units[0];
    expect(fill?.name).toBe("Artificial fill");
    expect(fill?.sourceId).toBe("29");
    expect(fill?.lith).toBeNull();
    expect(fill?.lithReason).toBe("empty");
    expect(fill?.stratName).toBeNull();
    expect(fill?.stratReason).toBe("empty");
    expect(fill?.citation).toBe(
      "Bawiec, W.J. (editor). Geology of Puerto Rico. USGS Open-File Report 98-38. ",
    );
    expect(parsed.units[1]?.lith).toContain("boulders");
    expect(fill?.lith).not.toBe(parsed.units[1]?.lith);

    const fetcher = vi.fn(async (url: string) => {
      expect(String(url)).toBe(
        "https://macrostrat.org/api/v2/geologic_units/map?lat=18.4655&lng=-66.1057",
      );
      return new Response(read("macrostrat-sanjuan.json"));
    });
    const relay = createMacrostratRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const body = await (
      await relay(new Request(`${app}/api/macrostrat?lat=18.4655&lon=-66.1057`))
    ).json();
    expect(body.available).toBe(true);
    expect(body.units[0].name).toBe("Artificial fill");
    expect(body.units[0].lith).toBeNull();
    expect(
      (await relay(new Request(`${app}/api/macrostrat?lat=18.4655&lon=-66.1057`))).headers.get(
        "X-BI-Timeout-Ms",
      ),
    ).toBe(String(PORT_CALL_TIMEOUT_MS));
  });
});

describe("port call Wikipedia", () => {
  it("keeps the EN and FR GeoSearch shape and the desktop content URL", () => {
    const en = parseWikipediaGeoSearch(JSON.parse(read("wikipedia-en-geosearch-sanjuan.json")));
    const fr = parseWikipediaGeoSearch(JSON.parse(read("wikipedia-fr-geosearch-sanjuan.json")));
    expect(en.hits).toHaveLength(8);
    expect(fr.hits).toHaveLength(8);
    expect(en.hits[1]?.title).toBe("Capitol of Puerto Rico");
    const capitol = parseWikipediaSummary(JSON.parse(read("wikipedia-en-summary-capitol.json")));
    const fort = parseWikipediaSummary(JSON.parse(read("wikipedia-fr-summary-fort.json")));
    expect(capitol?.pageUrl).toBe("https://en.wikipedia.org/wiki/Capitol_of_Puerto_Rico");
    expect(fort?.pageUrl).toBe("https://fr.wikipedia.org/wiki/Fort_San_Crist%C3%B3bal");
    expect(capitol?.extract.startsWith("The Capitol of Puerto Rico")).toBe(true);
    const merged = mergeWikipedia(en.hits, new Map([["Capitol of Puerto Rico", capitol]]));
    expect(merged).toHaveLength(1);
    expect(merged[0]?.pageUrl).toBe("https://en.wikipedia.org/wiki/Capitol_of_Puerto_Rico");
    expect(
      parseWikipediaSummary({
        title: "Nope",
        extract: "",
        content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Nope" } },
      }),
    ).toBeNull();
  });

  it("requests only the fixed Wikipedia hosts", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(target.startsWith("https://en.wikipedia.org/")).toBe(true);
      if (target.includes("/w/api.php"))
        return new Response(read("wikipedia-en-geosearch-sanjuan.json"));
      if (target.endsWith("/Capitol_of_Puerto_Rico"))
        return new Response(read("wikipedia-en-summary-capitol.json"));
      return new Response("missing", { status: 404 });
    });
    const relay = createWikipediaRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    );
    const body = await (
      await relay(new Request(`${app}/api/wikipedia?lat=18.4655&lon=-66.1057&lang=en`))
    ).json();
    expect(body.available).toBe(true);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].pageUrl).toBe("https://en.wikipedia.org/wiki/Capitol_of_Puerto_Rico");
    expect(body.dropped).toBe(7);
    expect(wikipediaSummaryUrl("fr", "Fort San Cristóbal")).toBe(
      "https://fr.wikipedia.org/api/rest_v1/page/summary/Fort_San_Crist%C3%B3bal",
    );
  });
});

describe("port call OBIS and iNaturalist", () => {
  it("keeps the Chelonia mydas EN category and copies the CC BY-NC licence", () => {
    const checklist = parseObisChecklist(JSON.parse(read("obis-checklist-sanjuan.json")), false);
    const redlist = parseObisChecklist(JSON.parse(read("obis-redlist-sanjuan.json")), true);
    const occurrences = parseObisOccurrences(JSON.parse(read("obis-occurrence-chelonia.json")));
    expect(checklist.total).toBe(791);
    expect(checklist.results).toHaveLength(3);
    const turtle = redlist.results.find((row) => row.scientificName === "Chelonia mydas");
    expect(turtle?.category).toBe("EN");
    expect(turtle?.records).toBe(16);
    expect(turtle?.taxonId).toBe(137206);
    expect(occurrences.results).toHaveLength(2);
    expect(
      occurrences.results.every(
        (row) =>
          row.license === "https://creativecommons.org/licenses/by-nc/4.0/" &&
          row.category === "EN",
      ),
    ).toBe(true);
    const reserve = mpaRingsFromCollection({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { site_id: "sj-reserve", name: "San Juan reserve" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-66.12, 18.46],
                [-66.09, 18.46],
                [-66.09, 18.47],
                [-66.12, 18.47],
                [-66.12, 18.46],
              ],
            ],
          },
        },
      ],
    });
    expect(pointInMpa(sanJuan.lat, sanJuan.lon, reserve).inside).toBe(true);
    const inside = buildSpeciesFacts({
      anchorageLat: sanJuan.lat,
      anchorageLon: sanJuan.lon,
      redlist: redlist.results,
      occurrences: occurrences.results,
      areas: reserve,
      mpaUnavailable: false,
    });
    const facts = inside.filter((fact) => fact.scientificName === "Chelonia mydas");
    expect(facts).toHaveLength(2);
    expect(
      facts.every(
        (fact) =>
          fact.category === "EN" &&
          fact.license === "https://creativecommons.org/licenses/by-nc/4.0/" &&
          fact.fishingSuggestion === null &&
          fact.fishingReason === "inside_mpa",
      ),
    ).toBe(true);
    const outside = buildSpeciesFacts({
      anchorageLat: 0,
      anchorageLon: 0,
      redlist: [turtle!],
      occurrences: [],
      areas: reserve,
      mpaUnavailable: false,
    });
    expect(outside[0]?.fishingReason).toBe("checklist_only");
    expect(outside[0]?.fishingSuggestion).toBeNull();
    const csv = buildPortCallCsv([
      {
        factId: facts[0]!.factId,
        kind: "measured",
        labelEn: "Chelonia mydas",
        labelFr: "Chelonia mydas",
        value: "EN",
        unit: null,
        sourceUrl: facts[0]!.sourceUrl,
        license: facts[0]!.license,
        caveatEn: null,
        caveatFr: null,
      },
    ]);
    expect(csv).toContain("https://creativecommons.org/licenses/by-nc/4.0/");
    expect(csv).toContain("https://obis.org/taxon/137206");
  });

  it("neutralises spreadsheet formulas in exported text but keeps negative numbers", () => {
    const base = {
      factId: "f",
      kind: "measured",
      labelFr: "x",
      unit: null,
      sourceUrl: "https://osm.org",
      license: "ODbL",
      caveatEn: null,
      caveatFr: null,
    };
    const csv = buildPortCallCsv([
      { ...base, labelEn: '=HYPERLINK("http://x")', value: -3 },
      { ...base, labelEn: "@SUM(A1)", value: "+1" },
    ] as never);
    const rows = csv.trim().split("\n").slice(1);
    expect(rows[0]).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(rows[0]).toContain(",-3,");
    // labelEn "@SUM(A1)" is neutralised; value "+1" is a valid number and stays numeric
    expect(rows[1]).toContain(",'@SUM(A1),+1,");
  });

  it("relays the redlist flag on the fixed OBIS host and Plantae counts from iNaturalist", async () => {
    const fetcher = vi.fn(async (url: string) => {
      const target = String(url);
      expect(new URL(target).origin).toBe("https://api.obis.org");
      if (target.includes("/occurrence"))
        return new Response(read("obis-occurrence-chelonia.json"));
      if (target.includes("redlist=true")) return new Response(read("obis-redlist-sanjuan.json"));
      return new Response(read("obis-checklist-sanjuan.json"));
    });
    const relay = createObisRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    const body = await (
      await relay(new Request(`${app}/api/obis?lat=18.4655&lon=-66.1057`))
    ).json();
    expect(
      body.redlist.results.find(
        (row: { scientificName: string }) => row.scientificName === "Chelonia mydas",
      ).category,
    ).toBe("EN");
    expect(body.occurrences.results[0].license).toBe(
      "https://creativecommons.org/licenses/by-nc/4.0/",
    );
    expect(body.bbox).toEqual([...obisBbox(18.4655, -66.1057)]);
    expect(
      fetcher.mock.calls
        .map((call) => String(call[0]))
        .every((url) => url.startsWith("https://api.obis.org/v3/")),
    ).toBe(true);

    const plants = parseInaturalistSpeciesCounts(
      JSON.parse(read("inaturalist-plantae-sanjuan.json")),
    );
    expect(plants.total).toBe(898);
    expect(plants.results[0]?.name).toBe("Coccoloba uvifera");
    expect(plants.results[0]?.count).toBe(540);
    expect(plants.results[0]?.iconicTaxon).toBe("Plantae");
    expect(plants.results[0]?.photoLicense).toBeNull();
    expect(plants.results.every((row) => row.iconicTaxon === "Plantae")).toBe(true);
    const inat = vi.fn(async (url: string) => {
      expect(String(url)).toContain("taxon_id=47126");
      expect(String(url)).toContain("radius=5");
      expect(new URL(String(url)).origin).toBe("https://api.inaturalist.org");
      return new Response(read("inaturalist-plantae-sanjuan.json"));
    });
    const inatRelay = createInaturalistRelay(
      createMemoryRelayStore(),
      inat as unknown as typeof fetch,
    );
    const inatBody = await (
      await inatRelay(new Request(`${app}/api/inaturalist?lat=18.4655&lon=-66.1057&lang=fr`))
    ).json();
    expect(inatBody.results[0].count).toBe(540);
    expect(inatBody.partial).toBe(true);
    const blocked = vi.fn();
    expect(
      (
        await createInaturalistRelay(
          createMemoryRelayStore(),
          blocked,
        )(new Request(`${app}/api/inaturalist?lat=1&lon=2&lang=en&url=https://evil.example`))
      ).status,
    ).toBe(400);
    expect(blocked).not.toHaveBeenCalled();
  });
});

describe("port call upstream asserts", () => {
  it("rejects client-shaped URLs for every new host", () => {
    expect(() =>
      assertOverpassUpstream("https://overpass.kumi.systems/api/interpreter?data=x"),
    ).toThrow();
    expect(() =>
      assertOverpassUpstream(
        "https://overpass-api.de/api/interpreter?data=[out:json];node(1);out;",
      ),
    ).toThrow();
    expect(() =>
      assertMacrostratUpstream("https://macrostrat.org/api/v2/units?lat=1&lng=2"),
    ).toThrow();
    expect(() =>
      assertWikipediaUpstream("https://de.wikipedia.org/w/api.php?action=query"),
    ).toThrow();
    expect(() =>
      assertObisUpstream(
        "https://api.obis.org/v3/checklist?geometry=POLYGON((0 0,40 0,40 40,0 40,0 0))&size=50",
      ),
    ).toThrow();
    expect(() =>
      assertInaturalistUpstream("https://api.inaturalist.org/v1/observations?taxon_id=47126"),
    ).toThrow();
    expect(() =>
      assertInaturalistUpstream(
        "https://api.inaturalist.org/v1/observations/species_counts?taxon_id=1&lat=18.4655&lng=-66.1057&radius=5&per_page=10&locale=en",
      ),
    ).toThrow();
  });
});
