import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRelayStore } from "./relay-store";
import { EARTH_RADIUS_KM, loadEtopo, type EtopoGrid } from "./tsunami-physics";
import { ETOPO_REGIONS } from "./tsunami-assets";
import { orderedScienceModules } from "@/bi/registry/scienceModules";
import {
  AMBIENT_PRESSURE_HPA,
  CATEGORY_DELTA_P_HPA,
  CLOSEST_APPROACH_UNCERTAINTY_KM,
  HOLLAND_B,
  M2_DISCLAIMER_EN,
  M2_DISCLAIMER_FR,
  RHO_AIR_KG_M3,
  RHO_SEAWATER_KG_M3,
  STANDARD_GRAVITY_M_S2,
  SHELF_ANCHORS,
  anchorForStorm,
  buildM2Facts,
  closestApproach,
  destinationKm,
  evaluateSurge,
  findStorm,
  hollandCyclostrophicWindMs,
  inverseBarometerMetres,
  m2FactToLedger,
  parseHurdatSubset,
  resolveRmaxKm,
  runStormSurge,
  type HurdatStorm,
  type M2Fact,
} from "./storm-surge";
import {
  NHC_TIMEOUT_MS,
  NHC_TTL_SECONDS,
  createNhcRelay,
  parseAtlanticIndex,
  parseCurrentStorms,
  sanitizeNhcNumber,
} from "./nhc-relay.server";

const subset = parseHurdatSubset(JSON.parse(readFileSync("src/data/hurdat2-subset.json", "utf8")));
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function loadRegion(id: "pr-usvi" | "ny-bight") {
  const sidecar = JSON.parse(
    readFileSync(`public/data/etopo/etopo2022-${id}-2arcmin.json`, "utf8"),
  );
  return loadEtopo({
    sidecar,
    data: readFileSync(`public/data/etopo/etopo2022-${id}-2arcmin.i16`),
  });
}

const grids = {
  "pr-usvi": loadRegion("pr-usvi"),
  "ny-bight": loadRegion("ny-bight"),
};

function fact(facts: M2Fact[], id: string): M2Fact {
  const found = facts.find((item) => item.factId === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
}

function flatShelf(): EtopoGrid {
  const nrows = 12;
  const ncols = 3;
  const elevationM = new Float64Array(nrows * ncols);
  for (let row = 0; row < nrows; row += 1) {
    const depth = 8 + row * 6;
    for (let col = 0; col < ncols; col += 1) elevationM[row * ncols + col] = -depth;
  }
  return {
    sidecar: { nrows, ncols, lat0: 40, lon0: -74.1, dlat: 0.036, dlon: 0.036, nodata: -32768 },
    elevationM,
  };
}

describe("Holland (1980) and the inverse barometer", () => {
  it("peaks at r = Rmax for the cyclostrophic profile", () => {
    for (const rmax of [15_000, 40_000, 80_000]) {
      for (const b of [0.8, HOLLAND_B, 2.2]) {
        const deltaP = 5_000;
        const peak = hollandCyclostrophicWindMs(rmax, rmax, b, deltaP);
        expect(peak).toBeCloseTo(Math.sqrt((b * deltaP) / (RHO_AIR_KG_M3 * Math.E)), 6);
        expect(peak).toBeGreaterThan(hollandCyclostrophicWindMs(rmax * 0.8, rmax, b, deltaP));
        expect(peak).toBeGreaterThan(hollandCyclostrophicWindMs(rmax * 1.25, rmax, b, deltaP));
        let best = 0;
        let bestWind = -1;
        const steps = 5_000;
        for (let index = 1; index <= steps; index += 1) {
          const radius = (index / steps) * 5 * rmax;
          const wind = hollandCyclostrophicWindMs(radius, rmax, b, deltaP);
          if (wind > bestWind) {
            bestWind = wind;
            best = radius;
          }
        }
        expect(Math.abs(best - rmax) / rmax).toBeLessThan(0.002);
      }
    }
  });

  it("converts 1 hPa to about 0.99 cm", () => {
    const centimetres = inverseBarometerMetres(100) * 100;
    expect(centimetres).toBeCloseTo((100 / (RHO_SEAWATER_KG_M3 * STANDARD_GRAVITY_M_S2)) * 100, 8);
    expect(centimetres).toBeCloseTo(0.99, 2);
    expect(centimetres).toBeGreaterThan(0.98);
    expect(centimetres).toBeLessThan(1);
  });

  it("moves a point one degree due north", () => {
    const moved = destinationKm(0, 0, 0, (Math.PI / 180) * EARTH_RADIUS_KM);
    expect(moved.lat).toBeCloseTo(1, 6);
    expect(moved.lon).toBeCloseTo(0, 6);
  });
});

describe("HURDAT2 retro-simulations", () => {
  const cases = [
    { name: "MARIA", year: 2017, region: "pr-usvi" as const },
    { name: "IRMA", year: 2017, region: "pr-usvi" as const },
    { name: "SANDY", year: 2012, region: "ny-bight" as const },
  ];

  it("builds finite, sourced ledger facts without inventing pressure, RMW or CO-OPS peaks", () => {
    expect(anchorForStorm(findStorm(subset, "MARIA", 2017)!).id).toBe("pr-usvi");
    expect(anchorForStorm(findStorm(subset, "IRMA", 2017)!).id).toBe("pr-usvi");
    expect(anchorForStorm(findStorm(subset, "SANDY", 2012)!).id).toBe("ny-bight");
    for (const spec of cases) {
      const storm = findStorm(subset, spec.name, spec.year);
      expect(storm).not.toBeNull();
      const anchor = SHELF_ANCHORS[spec.region];
      const input = {
        storm: storm!,
        sourceUrl: subset.sourceUrl,
        grid: grids[spec.region],
        anchor,
        whatIf: { trackOffsetKm: 0 },
      };
      const facts = buildM2Facts(input);
      const scenario = runStormSurge(input);
      expect(facts.map((item) => item.factId)).toEqual(scenario.facts.map((item) => item.factId));
      expect(
        facts.every(
          (item) => item.tag === "measured" || item.tag === "derived" || item.tag === "absent",
        ),
      ).toBe(true);
      for (const item of facts) {
        expect(item.provenanceEn.length).toBeGreaterThan(8);
        expect(item.provenanceFr.length).toBeGreaterThan(8);
        if (item.tag === "absent") {
          expect(item.value).toBeNull();
          expect(item.reasonEn).toBeTruthy();
        } else if (typeof item.value === "number") {
          expect(Number.isFinite(item.value)).toBe(true);
        }
      }
      const approach = closestApproach(storm!, anchor);
      expect(fact(facts, "m2:approach-wind-kt").value).toBe(approach.point?.windKt);
      expect(fact(facts, "m2:approach-wind-kt").tag).toBe("measured");
      expect(fact(facts, "m2:lifetime-peak-wind-kt").value).toBe(storm!.peakWindKt);
      expect(fact(facts, "m2:rmax-km").tag).toBe("derived");
      expect(fact(facts, "m2:rmax-km").assumptionEn).toMatch(/Assumption/);
      expect(fact(facts, "m2:central-pressure-hpa").tag).toBe("absent");
      expect(fact(facts, "m2:coops-peak-m").tag).toBe("absent");
      expect(fact(facts, "m2:residual-m").tag).toBe("absent");
      expect(fact(facts, "m2:delta-p-hpa").tag).toBe("derived");
      expect(typeof fact(facts, "m2:eta-total-m").value).toBe("number");
      expect(fact(facts, "m2:eta-total-m").assumptionEn).toMatch(/neither SLOSH nor ADCIRC/);
      expect(fact(facts, "m2:transect-ocean-cells").value).toBeGreaterThanOrEqual(2);
      expect(m2FactToLedger(fact(facts, "m2:rmax-km")).kind).toBe("computed");
      expect(m2FactToLedger(fact(facts, "m2:approach-wind-kt")).kind).toBe("measured");
      expect(m2FactToLedger(fact(facts, "m2:coops-peak-m")).kind).toBe("unavailable");
      expect(scenario.matlab).toContain(M2_DISCLAIMER_EN);
      expect(scenario.matlab).toContain("function V = holland_wind");
      expect(scenario.matlab).toContain("1025");
      expect(scenario.matlab).toContain("9.80665");
      expect(scenario.matlab).not.toMatch(
        /\bncread\b|\bwebread\b|\baddpath\b|\btoolbox\b|\bsystem\s*\(/,
      );
      expect(scenario.trackCsv.split("\n")[0]).toBe(
        "date,time_utc,status,lat_deg,lon_deg,wind_kt,rmw_nmi,pressure_hpa,source_url",
      );
      expect(scenario.transectCsv).toContain("10.25921/fd45-gt74");
      expect(scenario.trackCsv).toContain(String(approach.point?.windKt));
    }
  });

  it("keeps a supplied RMW measured and treats a category deficit as an assumption", () => {
    const anchor = { ...SHELF_ANCHORS["ny-bight"], lat: 40, lon: -74.064, offshoreBearingDeg: 0 };
    const storm: HurdatStorm = {
      id: "ALTEST",
      name: "TEST",
      year: 2012,
      peakWindKt: 80,
      peakWindFromFile: true,
      track: [
        {
          date: "20121029",
          time: "1800",
          status: "HU",
          lat: 40.45,
          lon: -74.064,
          windKt: 80,
          rmwNm: 20,
        },
      ],
    };
    const base = {
      storm,
      sourceUrl: "https://www.nhc.noaa.gov/data/hurdat/",
      grid: flatShelf(),
      anchor,
      whatIf: { trackOffsetKm: 0 },
    };
    const measured = buildM2Facts(base);
    expect(resolveRmaxKm(storm.track[0]!).tag).toBe("measured");
    expect(fact(measured, "m2:rmax-km").tag).toBe("measured");
    expect(fact(measured, "m2:rmax-km").value).toBeCloseTo(20 * 1.852, 6);
    expect(fact(measured, "m2:rmax-km").assumptionEn).toBeNull();
    expect(fact(measured, "m2:eta-wind-m").tag).toBe("derived");
    expect(Number(fact(measured, "m2:eta-wind-m").value)).toBeGreaterThan(0);
    const farther = buildM2Facts({ ...base, whatIf: { trackOffsetKm: 100 } });
    expect(Number(fact(farther, "m2:coastal-wind-ms").value)).toBeLessThan(
      Number(fact(measured, "m2:coastal-wind-ms").value),
    );
    const category = buildM2Facts({ ...base, whatIf: { trackOffsetKm: 0, category: "5" } });
    expect(fact(category, "m2:delta-p-hpa").value).toBe(CATEGORY_DELTA_P_HPA["5"]);
    expect(fact(category, "m2:delta-p-hpa").assumptionEn).toMatch(/category 5/);
    const withPeak = buildM2Facts({
      ...base,
      observedPeakM: 2.5,
      observedProvenanceEn: "Fixture peak for the residual arithmetic only.",
      observedProvenanceFr: "Pic de jeu d’essai pour le seul calcul du résidu.",
    });
    expect(fact(withPeak, "m2:coops-peak-m").tag).toBe("measured");
    expect(fact(withPeak, "m2:coops-peak-m").value).toBe(2.5);
    expect(fact(withPeak, "m2:residual-m").value).toBeCloseTo(
      Number(fact(withPeak, "m2:eta-total-m").value) - 2.5,
      8,
    );
    expect(fact(withPeak, "m2:central-pressure-hpa").tag).toBe("absent");
  });

  it("uses a measured central pressure when the fix carries one", () => {
    const point = {
      date: "20121029",
      time: "1800",
      status: "HU",
      lat: 40.45,
      lon: -74.064,
      windKt: 80,
      pressureHpa: 940,
    };
    const storm: HurdatStorm = {
      id: "ALTEST",
      name: "TEST",
      year: 2012,
      peakWindKt: 80,
      peakWindFromFile: true,
      track: [point],
    };
    const anchor = { ...SHELF_ANCHORS["ny-bight"], lat: 40, lon: -74.064, offshoreBearingDeg: 0 };
    const facts = buildM2Facts({
      storm,
      sourceUrl: subset.sourceUrl,
      grid: flatShelf(),
      anchor,
      whatIf: { trackOffsetKm: 0 },
    });
    expect(fact(facts, "m2:central-pressure-hpa").tag).toBe("measured");
    expect(fact(facts, "m2:central-pressure-hpa").value).toBe(940);
    expect(fact(facts, "m2:delta-p-hpa").value).toBeCloseTo(AMBIENT_PRESSURE_HPA - 940, 6);
  });
});

describe("shelf geometry", () => {
  it("raises water on a shallow shelf when the center is offshore", () => {
    const anchor = { ...SHELF_ANCHORS["ny-bight"], lat: 40, lon: -74.064, offshoreBearingDeg: 0 };
    const surge = evaluateSurge({
      transect: [
        { lat: 40, lon: -74.064, elevationM: -8, depthM: 8, offshoreKm: 0 },
        { lat: 40.2, lon: -74.064, elevationM: -20, depthM: 20, offshoreKm: 22 },
        { lat: 40.4, lon: -74.064, elevationM: -40, depthM: 40, offshoreKm: 44 },
      ],
      anchor,
      rCoastKm: 50,
      rmaxKm: 37,
      b: HOLLAND_B,
      deltaPPa: 4000,
    });
    expect(surge.etaWindM).not.toBeNull();
    expect(surge.etaWindM!).toBeGreaterThan(0);
    expect(Number.isFinite(surge.etaIbCoastM)).toBe(true);
  });

  it("documents the committed New York Bight tile without touching the binary", () => {
    const bytes = readFileSync("public/data/etopo/etopo2022-ny-bight-2arcmin.i16");
    const meta = JSON.parse(
      readFileSync("public/data/etopo/etopo2022-ny-bight-2arcmin.json", "utf8"),
    ) as { sha256: string; name: string };
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(meta.sha256);
    expect(meta.name).toContain("2 arc-minute");
    expect(ETOPO_REGIONS["ny-bight"].labelEn).toContain("committed");
    expect(ETOPO_REGIONS["ny-bight"].labelFr.length).toBeGreaterThan(10);
    expect(CLOSEST_APPROACH_UNCERTAINTY_KM).toBeGreaterThan(5);
    expect(CLOSEST_APPROACH_UNCERTAINTY_KM).toBeLessThan(6);
  });
});

describe("NHC relay", () => {
  it("turns sentinels into null and drops off-origin links", () => {
    expect(sanitizeNhcNumber("-999")).toEqual({ value: null, reason: "sentinel:-999" });
    expect(sanitizeNhcNumber("MM")).toEqual({ value: null, reason: "sentinel:MM" });
    expect(sanitizeNhcNumber("NaN")).toEqual({ value: null, reason: "NaN" });
    expect(sanitizeNhcNumber("")).toEqual({ value: null, reason: "empty" });
    expect(sanitizeNhcNumber(-999)).toEqual({ value: null, reason: "sentinel:-999" });
    expect(sanitizeNhcNumber("120")).toEqual({ value: 120, reason: "" });
    const storms = parseCurrentStorms(JSON.parse(read("nhc-sentinels.json")));
    expect(storms[0]?.intensityKt).toBeNull();
    expect(storms[0]?.pressureHpa).toBeNull();
    expect(storms[0]?.lat).toBeNull();
    expect(storms[0]?.lon).toBeNull();
    expect(storms[0]?.advisoryUrl).toBeNull();
    expect(storms[0]?.missing.map((item) => item.reason)).toEqual(
      expect.arrayContaining(["sentinel:-999", "sentinel:MM", "NaN", "empty", "off-origin"]),
    );
    const erin = parseCurrentStorms(JSON.parse(read("nhc-current-storms-erin.json")));
    expect(erin[0]).toMatchObject({
      id: "al052025",
      name: "Erin",
      intensityKt: 120,
      pressureHpa: 937,
      lat: 24,
      lon: -71.3,
    });
    expect(erin[0]?.advisoryUrl).toBe("https://www.nhc.noaa.gov/text/MIATCPAT5.shtml");
    const index = parseAtlanticIndex(read("nhc-index-at.xml"));
    expect(index.channelTitle).toBe("NHC Atlantic");
    expect(index.items[0]?.title).toContain("Atlantic hurricane season");
    expect(index.items[0]?.link).toBe("https://www.nhc.noaa.gov/");
  });

  it("fetches only the fixed NHC products, caches them, and rejects client URLs", async () => {
    expect(NHC_TIMEOUT_MS).toBe(8_000);
    expect(NHC_TTL_SECONDS).toBe(600);
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) => {
      const target = String(url);
      expect(target.startsWith("https://www.nhc.noaa.gov/")).toBe(true);
      if (target.endsWith("/index-at.xml")) return new Response(read("nhc-index-at.xml"));
      if (target.endsWith("/CurrentStorms.json"))
        return new Response(read("nhc-current-storms-empty.json"));
      return new Response("no", { status: 404 });
    });
    const relay = createNhcRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => 1_700_000_000_000,
    );
    const first = await relay(new Request("https://app.test/api/nhc?product=current-storms"));
    expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.storms).toEqual([]);
    expect(body.cache.ttlSeconds).toBe(600);
    expect(body.cache.hit).toBe(false);
    const second = await relay(new Request("https://app.test/api/nhc?product=current-storms"));
    expect((await second.json()).cache.hit).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe("https://www.nhc.noaa.gov/CurrentStorms.json");
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "GET", redirect: "manual" });
    const index = await relay(new Request("https://app.test/api/nhc?product=atlantic-index"));
    expect((await index.json()).channelTitle).toBe("NHC Atlantic");
    expect(fetcher).toHaveBeenCalledTimes(2);
    const before = fetcher.mock.calls.length;
    expect(
      (
        await relay(
          new Request("https://app.test/api/nhc?url=https://evil.example/CurrentStorms.json"),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await relay(
          new Request("https://app.test/api/nhc?product=https://evil.example/CurrentStorms.json"),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await relay(
          new Request("https://app.test/api/nhc?product=current-storms", { method: "POST" }),
        )
      ).status,
    ).toBe(405);
    expect(fetcher).toHaveBeenCalledTimes(before);
    const redirect = vi.fn(
      async (url: string) =>
        new Response(null, {
          status: 302,
          headers: { Location: "https://evil.example/CurrentStorms.json" },
          statusText: url,
        }),
    );
    const redirected = await createNhcRelay(
      createMemoryRelayStore(),
      redirect as unknown as typeof fetch,
    )(new Request("https://app.test/api/nhc"));
    expect(redirected.status).toBe(502);
    expect(String(redirect.mock.calls[0]?.[0])).toBe("https://www.nhc.noaa.gov/CurrentStorms.json");
  });

  it("aborts an unanswered NHC fetch after 8 seconds and rejects a malformed document", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          }),
      );
      const pending = createNhcRelay(
        createMemoryRelayStore(),
        fetcher as unknown as typeof fetch,
      )(new Request("https://app.test/api/nhc"));
      await vi.advanceTimersByTimeAsync(NHC_TIMEOUT_MS);
      const timedOut = await pending;
      expect(timedOut.status).toBe(504);
      expect((await timedOut.json()).error.code).toBe("TIMEOUT");
    } finally {
      vi.useRealTimers();
    }
    const malformed = vi.fn(async () => new Response('{"nope":true}'));
    const response = await createNhcRelay(
      createMemoryRelayStore(),
      malformed as unknown as typeof fetch,
    )(new Request("https://app.test/api/nhc?product=current-storms"));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe("PARSE_FAILURE");
    expect(malformed).toHaveBeenCalledTimes(1);
  });

  it("sanitizes a live-shaped storm body before caching it", async () => {
    const fetcher = vi.fn(async () => new Response(read("nhc-sentinels.json")));
    const response = await createNhcRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
    )(new Request("https://app.test/api/nhc?product=current-storms"));
    const body = await response.json();
    expect(body.storms[0].intensityKt).toBeNull();
    expect(body.storms[0].advisoryUrl).toBeNull();
    expect(body.origin).toBe("https://www.nhc.noaa.gov");
  });
});

describe("M2 registration and copy", () => {
  it("registers the storm-surge module between tsunami and floods and locks the disclaimer", () => {
    const ids = orderedScienceModules().map((item) => item.id);
    expect(ids.indexOf("storm-surge")).toBeGreaterThan(ids.indexOf("tsunami"));
    expect(ids.indexOf("storm-surge")).toBeLessThan(ids.indexOf("floods"));
    const copy = readFileSync("src/bi/i18n/landfall/m2.js", "utf8");
    expect(copy).toContain(M2_DISCLAIMER_EN);
    expect(copy).toContain(M2_DISCLAIMER_FR);
    expect(copy).toContain("ni SLOSH ni ADCIRC");
    expect(copy).toContain("aucune carte d'inondation");
    expect(copy).toContain("déferlement");
    const panel = readFileSync("src/bi/components/landfall/StormSurge.jsx", "utf8");
    expect(panel).toContain("storm-surge-disclaimer");
    expect(panel).toContain("/api/nhc?product=current-storms");
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain("landfall/StormSurge");
    expect(shell).toContain("accordion-storm-surge");
  });
});
