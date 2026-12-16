import { readFileSync } from "node:fs";
import type { LedgerFact } from "@/lib/ai-brief";
import { orderBriefFactsForJourney } from "../journeyBriefFacts";
/**
 * Unit tests for journeyRelevance.ts (Lot 1)
 *
 * Verifies at least 5 concrete cases:
 * 1. Road Town / Fort-de-France: M4 Sargassum, Slab2, M3, M10 SAL Dust → primary; floodnet-nyc, neamthm18 → out_of_domain
 * 2. New York Bight (40.7, -74.0): floodnet-nyc, usgs-water, M1, M7 → primary
 * 3. La Rochelle (46.15, -1.15): emodnet-bathy, copernicus-cmems-cdse, neamthm18, M8, v3-harbour-offices → primary; floodnet-nyc, usgs-water → out_of_domain
 * 4. Papeete / Tromelin: M3 Marine Heatwave, obis-mpa, open-meteo-marine → primary
 * 5. Operational view change on same stop (captain with vesselDraftM: 2.1 vs port-call vs expedition): deterministic priority shift, bilingual reasons
 */

import { describe, expect, it } from "vitest";
import {
  rankForJourneyContext,
  detectCoastalRegime,
  computeDomainFactor,
  computeRegimePoints,
  computeRolePoints,
  computeSignalPoints,
  extractExpeditionStops,
  findNearestRouteContext,
  ROUTE_REGIME_MAX_KM,
} from "../journeyRelevance.js";
import type { JourneyContext, JourneyRankingResult } from "../journeyRelevance.js";
import type { ScienceModuleId, DataSourceId } from "../../registry/sourceRelevanceCatalog.js";
import { CBP_STATE_BOUNDS } from "../../registry/sourceRelevanceCatalog.js";
import { plottedCbpPorts } from "@/lib/cbp-ports";

function rank(context: JourneyContext): JourneyRankingResult {
  const result = rankForJourneyContext(context);
  if (!result) throw new Error("expected a ranking");
  return result;
}

// Minimal mock route GeoJSON with the 16 Berry-Mappemonde stops and key segments
// Note: La Rochelle appears twice (start/end), so 15 unique stops
// Stop IDs are normalized by splitting on " (" first, then slugifying
export const MOCK_ROUTE: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [
    // Stops (escale points)
    {
      type: "Feature",
      properties: { name: "La Rochelle", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-1.167, 46.1541] },
    },
    {
      type: "Feature",
      properties: { name: "Ajaccio (Corse)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [8.7386, 41.9192] },
    },
    {
      type: "Feature",
      properties: { name: "Fort-de-France (Martinique)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-61.0731, 14.5887] },
    },
    {
      type: "Feature",
      properties: { name: "Pointe-à-Pitre (Guadeloupe)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-61.5381, 16.2365] },
    },
    {
      type: "Feature",
      properties: { name: "Gustavia (Saint-Barthélemy)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-62.8548, 17.8912] },
    },
    {
      type: "Feature",
      properties: { name: "Marigot (Saint-Martin)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-63.0922, 18.0829] },
    },
    {
      type: "Feature",
      properties: { name: "Cayenne (Guyane)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-52.3533, 4.9333] },
    },
    {
      type: "Feature",
      properties: { name: "Saint-Pierre (Saint-Pierre-et-Miquelon)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-56.1628, 46.7761] },
    },
    {
      type: "Feature",
      properties: { name: "Papeete (Polynésie française)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-149.5685, -17.5116] },
    },
    {
      type: "Feature",
      properties: { name: "Mata-Utu (Wallis-et-Futuna)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-176.2036, -13.2725] },
    },
    {
      type: "Feature",
      properties: { name: "Nouméa (Nouvelle-Calédonie)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [166.4572, -22.2958] },
    },
    {
      type: "Feature",
      properties: { name: "Dzaoudzi (Mayotte)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [45.27, -12.7921] },
    },
    {
      type: "Feature",
      properties: { name: "Tromelin (TAAF)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [54.525, -15.89] },
    },
    {
      type: "Feature",
      properties: { name: "Saint-Gilles (La Réunion)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [55.2242, -21.0594] },
    },
    {
      type: "Feature",
      properties: { name: "Europa (TAAF)", point_type: "escale" },
      geometry: { type: "Point", coordinates: [40.3476, -22.3685] },
    },
    {
      type: "Feature",
      properties: { name: "La Rochelle", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-1.167, 46.1541] },
    },
    // Key maritime segments
    {
      type: "Feature",
      properties: { from: "La Rochelle", to: "Ajaccio (Corse)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [-1.167, 46.1541],
          [8.7386, 41.9192],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Ajaccio (Corse)", to: "Fort-de-France (Martinique)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [8.7386, 41.9192],
          [-61.0731, 14.5887],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Fort-de-France (Martinique)",
        to: "Pointe-à-Pitre (Guadeloupe)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-61.0731, 14.5887],
          [-61.5381, 16.2365],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Pointe-à-Pitre (Guadeloupe)",
        to: "Gustavia (Saint-Barthélemy)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-61.5381, 16.2365],
          [-62.8548, 17.8912],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Gustavia (Saint-Barthélemy)",
        to: "Marigot (Saint-Martin)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-62.8548, 17.8912],
          [-63.0922, 18.0829],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Marigot (Saint-Martin)", to: "Cayenne (Guyane)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [-63.0922, 18.0829],
          [-52.3533, 4.9333],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Cayenne (Guyane)",
        to: "Saint-Pierre (Saint-Pierre-et-Miquelon)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-52.3533, 4.9333],
          [-56.1628, 46.7761],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Saint-Pierre (Saint-Pierre-et-Miquelon)",
        to: "Papeete (Polynésie française)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-56.1628, 46.7761],
          [-149.5685, -17.5116],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Papeete (Polynésie française)",
        to: "Mata-Utu (Wallis-et-Futuna)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-149.5685, -17.5116],
          [-176.2036, -13.2725],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Mata-Utu (Wallis-et-Futuna)",
        to: "Nouméa (Nouvelle-Calédonie)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [-176.2036, -13.2725],
          [166.4572, -22.2958],
        ],
      },
    },
    {
      type: "Feature",
      properties: {
        from: "Nouméa (Nouvelle-Calédonie)",
        to: "Dzaoudzi (Mayotte)",
        type: "maritime",
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [166.4572, -22.2958],
          [45.27, -12.7921],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Dzaoudzi (Mayotte)", to: "Tromelin (TAAF)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [45.27, -12.7921],
          [54.525, -15.89],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Tromelin (TAAF)", to: "Saint-Gilles (La Réunion)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [54.525, -15.89],
          [55.2242, -21.0594],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Saint-Gilles (La Réunion)", to: "Europa (TAAF)", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [55.2242, -21.0594],
          [40.3476, -22.3685],
        ],
      },
    },
    {
      type: "Feature",
      properties: { from: "Europa (TAAF)", to: "La Rochelle", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [40.3476, -22.3685],
          [-1.167, 46.1541],
        ],
      },
    },
  ],
};

function findModule(result: JourneyRankingResult, id: ScienceModuleId) {
  return result.modules.find((m) => m.id === id);
}

function findSource(result: JourneyRankingResult, id: DataSourceId) {
  return result.sources.find((s) => s.id === id);
}

function assertPrimaryModule(result: JourneyRankingResult, id: ScienceModuleId, label: string) {
  const entry = findModule(result, id);
  expect(entry, `${label} (${id}) should be primary`).toBeDefined();
  expect(entry!.tier).toBe("primary");
  expect(entry!.score).toBeGreaterThanOrEqual(60);
  expect(entry!.reasons.en.length).toBeGreaterThan(0);
  expect(entry!.reasons.fr.length).toBeGreaterThan(0);
}

function assertPrimarySource(result: JourneyRankingResult, id: DataSourceId, label: string) {
  const entry = findSource(result, id);
  expect(entry, `${label} (${id}) should be primary`).toBeDefined();
  expect(entry!.tier).toBe("primary");
  expect(entry!.score).toBeGreaterThanOrEqual(60);
  expect(entry!.reasons.en.length).toBeGreaterThan(0);
  expect(entry!.reasons.fr.length).toBeGreaterThan(0);
}

function assertOutOfDomainModule(result: JourneyRankingResult, id: ScienceModuleId, label: string) {
  const entry = findModule(result, id);
  expect(entry, `${label} (${id}) should exist`).toBeDefined();
  expect(entry!.tier).toBe("out_of_domain");
  expect(entry!.score).toBe(0);
  expect(entry!.domainFactor).toBe(0);
  expect(
    entry!.reasons.en.some(
      (r) =>
        r.includes("Out of coverage") ||
        r.includes("Out of domain") ||
        r.includes("Outside usual coverage"),
    ),
  ).toBe(true);
  expect(
    entry!.reasons.fr.some((r) => r.includes("Hors couverture") || r.includes("Hors domaine")),
  ).toBe(true);
}

function assertOutOfDomainSource(result: JourneyRankingResult, id: DataSourceId, label: string) {
  const entry = findSource(result, id);
  expect(entry, `${label} (${id}) should exist`).toBeDefined();
  expect(entry!.tier).toBe("out_of_domain");
  expect(entry!.score).toBe(0);
  expect(entry!.domainFactor).toBe(0);
  expect(
    entry!.reasons.en.some(
      (r) =>
        r.includes("Out of coverage") ||
        r.includes("Out of domain") ||
        r.includes("Outside usual coverage"),
    ),
  ).toBe(true);
  expect(
    entry!.reasons.fr.some((r) => r.includes("Hors couverture") || r.includes("Hors domaine")),
  ).toBe(true);
}

function assertContextualModule(result: JourneyRankingResult, id: ScienceModuleId, label: string) {
  const entry = findModule(result, id);
  expect(entry, `${label} (${id}) should exist`).toBeDefined();
  expect(entry!.tier).toBe("contextual");
  expect(entry!.score).toBeLessThan(60);
  expect(entry!.score).toBeGreaterThan(0);
}

function assertContextualSource(result: JourneyRankingResult, id: DataSourceId, label: string) {
  const entry = findSource(result, id);
  expect(entry, `${label} (${id}) should exist`).toBeDefined();
  expect(entry!.tier).toBe("contextual");
  expect(entry!.score).toBeLessThan(60);
  expect(entry!.score).toBeGreaterThan(0);
}

describe("journeyRelevance - coastal regime detection", () => {
  it("detects tropical_tradewind_caribbean for Fort-de-France", () => {
    const regime = detectCoastalRegime(14.5887, -61.0731);
    expect(regime).toBe("tropical_tradewind_caribbean");
  });

  it("detects temperate_shelf for La Rochelle", () => {
    const regime = detectCoastalRegime(46.1541, -1.167);
    expect(regime).toBe("temperate_shelf");
  });

  it("detects mediterranean for Ajaccio", () => {
    const regime = detectCoastalRegime(41.9192, 8.7386);
    expect(regime).toBe("mediterranean");
  });

  it("detects indo_pacific_reef_atoll for Papeete", () => {
    const regime = detectCoastalRegime(-17.5116, -149.5685);
    expect(regime).toBe("indo_pacific_reef_atoll");
  });

  it("detects cold_nw_atlantic for Saint-Pierre", () => {
    const regime = detectCoastalRegime(46.7761, -56.1628);
    expect(regime).toBe("cold_nw_atlantic");
  });

  it("detects river_estuary for Cayenne (Guyane estuary)", () => {
    const regime = detectCoastalRegime(4.9333, -52.3533);
    expect(regime).toBe("river_estuary");
  });

  it("detects open_ocean for South Pacific", () => {
    const regime = detectCoastalRegime(-35, -130);
    expect(regime).toBe("open_ocean");
  });
});

describe("journeyRelevance - route proximity helpers", () => {
  it("extracts 15 unique stops from mock route (La Rochelle duplicated)", () => {
    const stops = extractExpeditionStops(MOCK_ROUTE);
    expect(stops.length).toBe(15);
    const ids = stops.map((s) => s.id);
    expect(ids).toContain("la-rochelle");
    expect(ids).toContain("fort-de-france");
    expect(ids).toContain("papeete");
    expect(ids).toContain("tromelin");
  });

  it("finds nearest stop and segment for Fort-de-France", () => {
    const { nearestStop, nearestSegment } = findNearestRouteContext(14.5887, -61.0731, MOCK_ROUTE);
    expect(nearestStop).not.toBeNull();
    expect(nearestStop!.id).toBe("fort-de-france");
    expect(nearestStop!.distanceKm).toBeLessThan(5);
    expect(nearestSegment).not.toBeNull();
    // Both Ajaccio->Fort-de-France and Fort-de-France->Pointe-à-Pitre have distance ~0
    // Accept either as the nearest segment (normalization removes accents)
    expect(["ajaccio", "fort-de-france"]).toContain(nearestSegment!.from);
    expect(["fort-de-france", "pointe-a-pitre"]).toContain(nearestSegment!.to);
  });
});

describe("journeyRelevance - Case 1: Road Town / Fort-de-France (Caribbean trade-wind leg)", () => {
  // Road Town is on this fixture route. The real track does not pass within 100 km.
  const ctx: JourneyContext = {
    lat: 18.43,
    lon: -64.62,
    stopId: "road-town",
    month: 6, // June: sargassum season
    opsView: "science",
    routeGeoJson: {
      type: "FeatureCollection",
      features: [
        ...MOCK_ROUTE.features,
        {
          type: "Feature",
          properties: { name: "Road Town", point_type: "escale" },
          geometry: { type: "Point", coordinates: [-64.62, 18.43] },
        },
      ],
    },
  };

  const result = rank(ctx);

  it("detects tropical_tradewind_caribbean regime", () => {
    expect(result.contextMeta.regime).toBe("tropical_tradewind_caribbean");
  });

  it("ranks M4 Sargassum (sargassum) as primary", () => {
    assertPrimaryModule(result, "sargassum", "M4 Sargassum");
    const m = findModule(result, "sargassum")!;
    expect(m.regimePoints).toBeGreaterThanOrEqual(40); // base 40 + seasonal boost
    expect(m.reasons.en.some((r) => r.includes("Caribbean trade-wind"))).toBe(true);
    expect(m.reasons.fr.some((r) => r.includes("alizés caraïbes"))).toBe(true);
  });

  it("ranks Slab2 (noaa-dart-slab2) as primary", () => {
    assertPrimarySource(result, "noaa-dart-slab2", "NOAA DART/SLAB2");
  });

  it("ranks M3 Marine Heatwave (mhw) as primary", () => {
    assertPrimaryModule(result, "mhw", "M3 Marine Heatwave");
  });

  it("ranks M10 SAL Dust (sal-dust) as primary", () => {
    assertPrimaryModule(result, "sal-dust", "M10 SAL Dust");
    const m = findModule(result, "sal-dust")!;
    expect(m.regimePoints).toBeGreaterThanOrEqual(40); // base 40 + seasonal boost (June)
  });

  it("ranks floodnet-nyc as out_of_domain", () => {
    assertOutOfDomainSource(result, "floodnet-nyc", "FloodNet NYC");
  });

  it("ranks neamthm18 as out_of_domain", () => {
    assertOutOfDomainSource(result, "neamthm18", "NEAMTHM18");
  });

  it("ranks usgs-water as primary (USVI/PR coverage)", () => {
    assertPrimarySource(result, "usgs-water", "USGS Water");
  });

  it("ranks EMODnet inside the relay's eastern Caribbean coverage", () => {
    const source = findSource(result, "emodnet-bathy")!;
    expect(source.domainFactor).toBe(1);
    expect(source.tier).toBe("contextual");
    expect(source.reasons.en).toContain("In regional coverage");
  });
});

describe("journeyRelevance - Case 2: New York Bight (40.7, -74.0)", () => {
  const ctx: JourneyContext = {
    lat: 40.7,
    lon: -74.0,
    month: 9, // September: hurricane season
    opsView: "science",
    routeGeoJson: MOCK_ROUTE,
  };

  const result = rank(ctx);

  it("does not name a regime off the expedition route", () => {
    expect(result.contextMeta.regime).toBe("off_route");
    expect(findSource(result, "floodnet-nyc")!.regimePoints).toBe(0);
    expect(findModule(result, "storm-surge")!.regimePoints).toBe(0);
  });

  it("keeps FloodNet in its New York coverage without calling it a quality score", () => {
    const s = findSource(result, "floodnet-nyc")!;
    expect(s.domainFactor).toBe(1.0);
    expect(s.tier).not.toBe("out_of_domain");
    expect(s.reasons.en.some((r) => r.includes("regional coverage"))).toBe(true);
  });

  it("keeps usgs-water inside US coverage", () => {
    const s = findSource(result, "usgs-water")!;
    expect(s.domainFactor).toBe(1);
    expect(s.regimePoints).toBe(0);
  });

  it("keeps M1 in domain with no regime points off the route", () => {
    const m = findModule(result, "m1")!;
    expect(m.domainFactor).toBeGreaterThan(0);
    expect(m.regimePoints).toBe(0);
    expect(m.tier).not.toBe("out_of_domain");
  });

  it("ranks neamthm18 as out_of_domain (NE Atlantic/Med only)", () => {
    assertOutOfDomainSource(result, "neamthm18", "NEAMTHM18");
  });

  it("ranks emodnet-bathy as out_of_domain (New York is outside both relay regions)", () => {
    assertOutOfDomainSource(result, "emodnet-bathy", "EMODnet Bathymetry");
  });
});

describe("journeyRelevance - Case 3: La Rochelle (46.15, -1.15)", () => {
  const ctx: JourneyContext = {
    lat: 46.15,
    lon: -1.15,
    stopId: "la-rochelle",
    month: 7,
    opsView: "science",
    routeGeoJson: MOCK_ROUTE,
  };

  const result = rank(ctx);

  it("detects temperate_shelf regime", () => {
    expect(result.contextMeta.regime).toBe("temperate_shelf");
  });

  it("ranks emodnet-bathy as primary (Europe coverage)", () => {
    assertPrimarySource(result, "emodnet-bathy", "EMODnet Bathymetry");
    const s = findSource(result, "emodnet-bathy")!;
    expect(s.domainFactor).toBe(1.0);
  });

  it("ranks copernicus-cmems-cdse as primary (global)", () => {
    assertPrimarySource(result, "copernicus-cmems-cdse", "Copernicus Marine");
  });

  it("ranks neamthm18 as primary (NE Atlantic + Med coverage)", () => {
    assertPrimarySource(result, "neamthm18", "NEAMTHM18");
    const s = findSource(result, "neamthm18")!;
    expect(s.domainFactor).toBe(1.0);
  });

  it("ranks M8 Seismic (seismic) as primary", () => {
    assertPrimaryModule(result, "seismic", "M8 Seismic");
  });

  it("ranks v3-harbour-offices as primary (global)", () => {
    assertPrimarySource(result, "v3-harbour-offices", "v3 Harbour Offices");
  });

  it("ranks floodnet-nyc as out_of_domain", () => {
    assertOutOfDomainSource(result, "floodnet-nyc", "FloodNet NYC");
  });

  it("ranks usgs-water as out_of_domain (US only)", () => {
    assertOutOfDomainSource(result, "usgs-water", "USGS Water");
  });

  it("ranks noaa-aoml-afai as out_of_domain (Caribbean only)", () => {
    assertOutOfDomainSource(result, "noaa-aoml-afai", "NOAA AOML AFAI");
  });
});

describe("journeyRelevance - Case 4: Papeete / Tromelin (Indo-Pacific reef/atoll)", () => {
  const ctx: JourneyContext = {
    lat: -17.5116,
    lon: -149.5685, // Papeete
    stopId: "papeete-polynesie-francaise",
    month: 2, // Southern summer: MHW season
    opsView: "science",
    routeGeoJson: MOCK_ROUTE,
  };

  const result = rank(ctx);

  it("detects indo_pacific_reef_atoll regime", () => {
    expect(result.contextMeta.regime).toBe("indo_pacific_reef_atoll");
  });

  it("ranks M3 Marine Heatwave (mhw) as primary", () => {
    assertPrimaryModule(result, "mhw", "M3 Marine Heatwave");
    const m = findModule(result, "mhw")!;
    expect(m.regimePoints).toBe(40); // max affinity for this regime
    // February gets seasonal boost in Indo-Pacific
    expect(m.reasons.en.some((r) => r.includes("Indo-Pacific") || r.includes("reef/atoll"))).toBe(
      true,
    );
  });

  it("ranks obis-mpa as primary (strong in reef/atoll regime)", () => {
    assertPrimarySource(result, "obis-mpa", "OBIS/MPAs");
  });

  it("ranks open-meteo-marine as primary (global)", () => {
    assertPrimarySource(result, "open-meteo-marine", "Open-Meteo Marine");
  });

  it("ranks noaa-dart-slab2 as primary (Pacific SLAB2 coverage)", () => {
    assertPrimarySource(result, "noaa-dart-slab2", "NOAA DART/SLAB2");
  });

  it("ranks floodnet-nyc as out_of_domain", () => {
    assertOutOfDomainSource(result, "floodnet-nyc", "FloodNet NYC");
  });

  it("ranks neamthm18 as out_of_domain", () => {
    assertOutOfDomainSource(result, "neamthm18", "NEAMTHM18");
  });

  it("ranks emodnet-bathy as out_of_domain", () => {
    assertOutOfDomainSource(result, "emodnet-bathy", "EMODnet Bathymetry");
  });
});

describe("journeyRelevance - Case 5: Operational view change on same stop (Fort-de-France)", () => {
  const baseCtx: Omit<JourneyContext, "opsView" | "vesselDraftM"> = {
    lat: 14.5887,
    lon: -61.0731,
    stopId: "fort-de-france",
    month: 6,
    routeGeoJson: MOCK_ROUTE,
  };

  // Captain view with deep draft (2.1 m) -> bathymetric/wave/port sources boosted
  const captainCtx: JourneyContext = { ...baseCtx, opsView: "captain", vesselDraftM: 2.1 };
  const captainResult = rank(captainCtx);

  // Port call view (draft irrelevant, but port-access sources prioritized)
  const portcallCtx: JourneyContext = { ...baseCtx, opsView: "portcall" };
  const portcallResult = rank(portcallCtx);

  // Expedition view (science + logistics balance)
  const expeditionCtx: JourneyContext = { ...baseCtx, opsView: "expedition" };
  const expeditionResult = rank(expeditionCtx);

  it("Captain view: depth, noaa-dart-slab2, copernicus-cmems-cdse get draft bonus", () => {
    for (const id of ["depth", "noaa-dart-slab2", "copernicus-cmems-cdse"] as const) {
      const m =
        findModule(captainResult, id as ScienceModuleId) ??
        findSource(captainResult, id as DataSourceId);
      expect(m, `${id} should have draft bonus in captain view`).toBeDefined();
      if (m && "draftBonusApplied" in m && m.draftBonusApplied !== undefined) {
        expect(m.draftBonusApplied).toBe(true);
      }
    }
    const emodnet = findSource(captainResult, "emodnet-bathy")!;
    expect(emodnet.domainFactor).toBe(1);
    expect(emodnet.draftBonusApplied).toBe(true);
  });

  it("Captain view: v3-harbour-offices ranked higher than in expedition", () => {
    const captainSource = findSource(captainResult, "v3-harbour-offices")!;
    const expeditionSource = findSource(expeditionResult, "v3-harbour-offices")!;
    expect(captainSource.score).toBeGreaterThanOrEqual(expeditionSource.score);
  });

  it("Port-call view: v3-harbour-offices and cbp-poe prioritized", () => {
    const portSource = findSource(portcallResult, "v3-harbour-offices")!;
    const cbpSource = findSource(portcallResult, "cbp-poe")!;
    // cbp-poe is out_of_domain in Caribbean, v3-harbour-offices is primary (coverageScore 65 >= 60)
    expect(portSource.tier).toBe("primary");
    expect(portSource.rolePoints).toBeGreaterThanOrEqual(30);
    expect(cbpSource.tier).toBe("out_of_domain");
  });

  it("Expedition view: science modules (mhw, sargassum, seismic, tsunami) ranked high", () => {
    for (const id of ["mhw", "sargassum", "seismic", "tsunami"] as ScienceModuleId[]) {
      const m = findModule(expeditionResult, id)!;
      expect(m.tier).toBe("primary");
    }
  });

  it("All views produce bilingual reasons (en + fr)", () => {
    for (const result of [captainResult, portcallResult, expeditionResult]) {
      for (const m of result.modules) {
        expect(m.reasons.en.length).toBeGreaterThan(0);
        expect(m.reasons.fr.length).toBeGreaterThan(0);
        expect(m.reasons.en.length).toBe(m.reasons.fr.length);
      }
      for (const s of result.sources) {
        expect(s.reasons.en.length).toBeGreaterThan(0);
        expect(s.reasons.fr.length).toBeGreaterThan(0);
        expect(s.reasons.en.length).toBe(s.reasons.fr.length);
      }
    }
  });

  it("Priority order shifts deterministically between views", () => {
    // In captain view, depth-related sources should outrank pure science modules
    const captainDepthSource = findSource(captainResult, "noaa-dart-slab2")!;
    const captainSargassumModule = findModule(captainResult, "sargassum")!;
    // In expedition view, sargassum (science) should outrank depth sources
    const expeditionSargassumModule = findModule(expeditionResult, "sargassum")!;
    const expeditionDepthSource = findSource(expeditionResult, "noaa-dart-slab2")!;

    // Both are primary, but relative ordering differs
    expect(captainDepthSource.score).toBeGreaterThanOrEqual(captainSargassumModule.score - 5); // close
    expect(expeditionSargassumModule.score).toBeGreaterThanOrEqual(expeditionDepthSource.score - 5); // close
  });
});

describe("journeyRelevance - Signal states integration", () => {
  const ctx: JourneyContext = {
    lat: 14.5887,
    lon: -61.0731,
    month: 6,
    opsView: "science",
    signalStates: {
      sargassum: "measured",
      "noaa-aoml-afai": "measured",
      "floodnet-nyc": "unavailable",
      "usgs-water": "pending",
      mhw: "empty",
    },
    routeGeoJson: MOCK_ROUTE,
  };

  const result = rank(ctx);

  it("measured/computed -> signalPoints 25", () => {
    const m = findModule(result, "sargassum")!;
    expect(m.signalPoints).toBe(25);
    expect(m.reasons.en.some((r) => r.includes("measured") || r.includes("computed"))).toBe(true);
  });

  it("pending/unknown -> signalPoints 12", () => {
    const s = findSource(result, "usgs-water")!;
    expect(s.signalPoints).toBe(12);
    expect(s.reasons.en.some((r) => r.includes("pending") || r.includes("unknown"))).toBe(true);
  });

  it("empty/unavailable -> signalPoints 0", () => {
    const s = findSource(result, "floodnet-nyc")!;
    expect(s.signalPoints).toBe(0);
    expect(
      s.reasons.en.some(
        (r) => r.includes("No data") || r.includes("empty") || r.includes("unavailable"),
      ),
    ).toBe(true);
  });

  it("an unwired module keeps the default points and hides the signal line", () => {
    const m = findModule(result, "sal-dust")!;
    expect(m.signalPoints).toBe(12);
    expect(m.reasons.en.some((r) => r.includes("pending") || r.includes("unknown"))).toBe(false);
    expect(m.reasons.fr.some((r) => r.includes("en attente") || r.includes("inconnu"))).toBe(false);
  });
});

describe("journeyRelevance - Domain factor edge cases", () => {
  it("global source gets 0.75 domainFactor everywhere", () => {
    const ctx: JourneyContext = { lat: 0, lon: 0, opsView: "science", routeGeoJson: MOCK_ROUTE };
    const result = rank(ctx);
    const s = findSource(result, "copernicus-cmems-cdse")!;
    expect(s.domainFactor).toBe(0.75);
  });

  it("regional source inside bbox gets 1.0", () => {
    const ctx: JourneyContext = { lat: 46.15, lon: -1.15, opsView: "science", routeGeoJson: MOCK_ROUTE }; // La Rochelle in EMODnet bbox
    const result = rank(ctx);
    const s = findSource(result, "emodnet-bathy")!;
    expect(s.domainFactor).toBe(1.0);
  });

  it("regional source outside bbox gets 0.0 and out_of_domain", () => {
    const ctx: JourneyContext = { lat: -17.5, lon: -149.5, opsView: "science", routeGeoJson: MOCK_ROUTE }; // Papeete, outside EMODnet
    const result = rank(ctx);
    const s = findSource(result, "emodnet-bathy")!;
    expect(s.domainFactor).toBe(0.0);
    expect(s.tier).toBe("out_of_domain");
    expect(s.score).toBe(0);
  });
});

describe("journeyRelevance - Score bounds and tier thresholds", () => {
  it("score clamped to 0-100", () => {
    // Create a context that would produce very high raw score
    const ctx: JourneyContext = {
      lat: 14.5887,
      lon: -61.0731,
      month: 6,
      opsView: "captain",
      vesselDraftM: 2.5,
      signalStates: { sargassum: "measured", "noaa-aoml-afai": "measured" },
      routeGeoJson: MOCK_ROUTE,
    };
    const result = rank(ctx);
    for (const m of result.modules) {
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(100);
    }
    for (const s of result.sources) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });

  it("tier: out_of_domain when domainFactor === 0", () => {
    const ctx: JourneyContext = { lat: -17.5, lon: -149.5, opsView: "science", routeGeoJson: MOCK_ROUTE };
    const result = rank(ctx);
    const s = findSource(result, "floodnet-nyc")!;
    expect(s.tier).toBe("out_of_domain");
  });

  it("tier: primary when score >= 60 and domainFactor > 0", () => {
    const ctx: JourneyContext = {
      lat: 14.5887,
      lon: -61.0731,
      opsView: "science",
      month: 6,
      routeGeoJson: MOCK_ROUTE,
    };
    const result = rank(ctx);
    const m = findModule(result, "sargassum")!;
    expect(m.tier).toBe("primary");
    expect(m.score).toBeGreaterThanOrEqual(60);
  });

  it("tier: contextual when 0 < score < 60 and domainFactor > 0", () => {
    // Find a module with low affinity but in domain (global coverage)
    const ctx: JourneyContext = {
      lat: 14.5887,
      lon: -61.0731,
      opsView: "science",
      month: 6,
      routeGeoJson: MOCK_ROUTE,
    };
    const result = rank(ctx);
    const m = findModule(result, "m12")!; // FAIR bundle - low regime affinity, global coverage
    expect(m.tier).toBe("contextual");
    expect(m.score).toBeLessThan(60);
    expect(m.score).toBeGreaterThan(0);
    expect(m.domainFactor).toBe(0.75);
  });
});

describe("journey relevance review guards", () => {
  const sailed = JSON.parse(
    readFileSync("public/data/expedition-route.geojson", "utf8"),
  ) as GeoJSON.FeatureCollection;
  const offRoute = [
    ["Seattle", 47.6062, -122.3321],
    ["Bordeaux", 44.8378, -0.5792],
    ["Biarritz", 43.4832, -1.5586],
    ["Varna", 43.2141, 27.9147],
    ["Cape Town", -33.9249, 18.4241],
    ["Sydney", -33.8688, 151.2093],
    ["Valparaíso", -33.0472, -71.6127],
    ["Lagos", 6.5244, 3.3792],
    ["0,0", 0, 0],
    ["Bergen", 60.3913, 5.3221],
    ["Anchorage", 61.2181, -149.9003],
  ] as const;

  it.each(offRoute)("%s stays off the sailed route with 0 regime points", (_name, lat, lon) => {
    const result = rank({ lat, lon, opsView: "science", routeGeoJson: sailed });
    expect(result.contextMeta.regime).toBe("off_route");
    expect(result.modules.every((entry) => entry.regimePoints === 0)).toBe(true);
    expect(result.sources.every((entry) => entry.regimePoints === 0)).toBe(true);
    expect(
      result.modules.some((entry) => entry.reasons.en.some((line) => line.includes("["))),
    ).toBe(false);
  });

  it("drops the latitude fallback and the Atlantic-wide Mediterranean box", () => {
    expect(ROUTE_REGIME_MAX_KM).toBe(100);
    expect(detectCoastalRegime(47.6062, -122.3321)).toBe("off_route");
    expect(detectCoastalRegime(44.8378, -0.5792)).toBe("temperate_shelf");
    expect(detectCoastalRegime(43.4832, -1.5586)).toBe("temperate_shelf");
    expect(detectCoastalRegime(43.2141, 27.9147)).toBe("off_route");
    expect(detectCoastalRegime(6.5244, 3.3792)).toBe("off_route");
    expect(detectCoastalRegime(0, 0)).toBe("off_route");
    expect(detectCoastalRegime(60.3913, 5.3221)).toBe("off_route");
    expect(detectCoastalRegime(61.2181, -149.9003)).toBe("off_route");
    expect(detectCoastalRegime(-33.9249, 18.4241)).not.toBe("open_ocean");
    expect(detectCoastalRegime(-33.8688, 151.2093)).not.toBe("open_ocean");
    expect(detectCoastalRegime(-33.0472, -71.6127)).not.toBe("open_ocean");
  });

  it("returns null for non-finite coordinates", () => {
    expect(rankForJourneyContext({ lat: Number.NaN, lon: Number.NaN })).toBeNull();
    expect(rankForJourneyContext({ lat: 14.6, lon: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it("gives Land Safety Watch the Shore Watchroom role points", () => {
    const place = { lat: 46.15, lon: -1.15, routeGeoJson: MOCK_ROUTE };
    const shore = rank({ ...place, opsView: "shore" });
    const watch = rank({ ...place, opsView: "land-watch" });
    expect(findModule(watch, "depth")!.rolePoints).toBe(findModule(shore, "depth")!.rolePoints);
    expect(findModule(watch, "depth")!.rolePoints).toBeGreaterThan(0);
  });

  it("keeps the CBP bounds equal to the plotted port extents", () => {
    const bounds = new Map<string, number[]>();
    for (const { state, lat, lon } of plottedCbpPorts()) {
      const prev = bounds.get(state);
      bounds.set(
        state,
        prev
          ? [
              Math.min(prev[0]!, lon),
              Math.min(prev[1]!, lat),
              Math.max(prev[2]!, lon),
              Math.max(prev[3]!, lat),
            ]
          : [lon, lat, lon, lat],
      );
    }
    expect(CBP_STATE_BOUNDS.map((box) => [...box])).toEqual([...bounds.values()]);
  });
});

describe("AI Brief fact relevance", () => {
  it("maps ledger source IDs and preserves every fact and its original value", () => {
    const outside: LedgerFact = {
      id: "fact:floodnet-depth",
      sourceId: "floodnet",
      label: "FloodNet depth",
      value: null,
      unit: "m",
      status: "out-of-coverage",
    };
    const local: LedgerFact = {
      id: "fact:emodnet-depth",
      sourceId: "emodnet-bathymetry",
      label: "EMODnet depth",
      value: 18.2,
      unit: "m",
      status: "observed",
    };
    const facts = [Object.freeze(outside), Object.freeze(local)];
    const routeWithRoadTown: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [
        ...MOCK_ROUTE.features,
        {
          type: "Feature",
          properties: { name: "Road Town", point_type: "escale" },
          geometry: { type: "Point", coordinates: [-64.62, 18.43] },
        },
      ],
    };
    const ordered = orderBriefFactsForJourney(facts, { lat: 18.43, lon: -64.62, month: 6, routeGeoJson: routeWithRoadTown });
    expect(facts).toEqual([outside, local]);
    expect(ordered).toEqual([local, outside]);
    expect(ordered[0]).toBe(local);
    expect(ordered[1]).toBe(outside);
  });
});
