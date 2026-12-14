import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import PlaceCard from "../PlaceShell";
import { journeyRelevanceCopy } from "../../i18n/ops/journey-relevance";
import api from "../../api";

const apiGet = vi.hoisted(() => vi.fn());
const journeyRoute = vi.hoisted(() => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "Road Town", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-64.6155, 18.4239] },
    },
    {
      type: "Feature",
      properties: { name: "Fort-de-France", point_type: "escale" },
      geometry: { type: "Point", coordinates: [-61.07, 14.6] },
    },
    {
      type: "Feature",
      properties: { from: "Road Town", to: "Fort-de-France", type: "maritime" },
      geometry: {
        type: "LineString",
        coordinates: [
          [-64.6155, 18.4239],
          [-61.07, 14.6],
        ],
      },
    },
  ],
}));
vi.mock("../../api", () => ({ default: { get: (...args) => apiGet(...args) } }));
vi.mock("../../lib/expeditionRoute", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    expeditionRoute: journeyRoute,
    useExpeditionRoute: () => ({
      route: journeyRoute,
      stops: [
        { id: "road-town", name: "Road Town", fullName: "Road Town", lat: 18.4239, lon: -64.6155 },
        {
          id: "fort-de-france",
          name: "Fort-de-France",
          fullName: "Fort-de-France",
          lat: 14.6,
          lon: -61.07,
        },
      ],
    }),
  };
});

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const NOW = Date.parse("2026-12-02T12:02:00.000Z");
const FETCHED = "2026-12-02T12:00:00.000Z";

function meta(extra = {}) {
  return {
    fetchedAt: FETCHED,
    cache: { stale: false, hit: false, scope: "memory", expiresAt: "2026-12-03T12:00:00.000Z" },
    source: "https://example.test/source",
    attribution: "Blue Intelligence relay",
    ...extra,
  };
}

function place(fields) {
  return {
    id: fields.id,
    type: fields.type ?? "port",
    name: fields.name,
    lat: fields.lat,
    lon: fields.lon,
    bbox: fields.bbox ?? [fields.lon, fields.lat, fields.lon, fields.lat],
    selectionSource: "map",
    stopId: fields.stopId,
  };
}

function climate(where, land) {
  return {
    kind: "climatology",
    coordinates: {
      latitude: where.lat,
      longitude: where.lon,
      cell_selection: land ? "land" : "sea",
    },
    relay: {
      requested: { lat: where.lat, lon: where.lon },
      sampled: { lat: Math.round(where.lat * 4) / 4, lon: Math.round(where.lon * 4) / 4 },
    },
    wind_atlas: land
      ? null
      : {
          stat: "rose",
          most_likely: { speed_knots: 12, dir_deg: 90 },
          calm_pct: 4,
          gale_pct: 1,
          sample_count: 100,
        },
    wave: land ? null : { stat: "mean", hs_p50_m: 1.1, hs_mean_m: 1.4, period_s: 8, dir_deg: 80 },
    current: land ? null : { speed_knots: 0.4, direction_to_deg: 200 },
    cyclone: { tracks_in_month: land ? null : 1 },
    provenance: { wind: "Copernicus Marine" },
    products: {
      wind: { period: "1994–2020" },
      wave: { period: "1993–2019" },
      current: { period: "1993–2016" },
      cyclone: { period: "1980–present" },
    },
  };
}

function gauge(
  id,
  name,
  lon,
  lat,
  {
    parameter = "00060",
    value = 12,
    unit = "ft3/s",
    time = "2026-12-02T09:00:00Z",
    qualifiers = [],
    stale = false,
    siteType = "ST",
  } = {},
) {
  return {
    sites: {
      features: [
        {
          type: "Feature",
          properties: { id, monitoring_location_name: name, site_type_code: siteType },
          geometry: { type: "Point", coordinates: [lon, lat] },
        },
      ],
      cache: { stale },
    },
    water: {
      features: [
        {
          type: "Feature",
          properties: {
            monitoring_location_id: id,
            parameter_code: parameter,
            time,
            value,
            unit_of_measure: unit,
            approval_status: "Approved",
            qualifier: qualifiers,
            time_series_id: `${id}-${parameter}`,
          },
          geometry: { type: "Point", coordinates: [lon, lat] },
        },
      ],
      fetchedAt: FETCHED,
      cache: { stale },
    },
  };
}

const emptyPartners = () => ({
  stations: meta({ stations: [], query: { radiusKm: 100 }, truncated: false, total: 0 }),
  gnss: meta({ sites: [], query: { radiusKm: 50 } }),
  velocity: meta({
    velocity: null,
    reason: "NO_SERIES",
    frame: "NAM14",
    analysisCenter: "cwu",
    firstEpoch: null,
    lastEpoch: null,
    spanYears: null,
    epochs: 0,
  }),
  quakes: meta({ events: [], query: { radiusKm: 200 }, truncated: false }),
  hydro: meta({
    items: [],
    regional: [],
    coverageTotal: 0,
    regionalTotal: 0,
    pagesFetched: 1,
    truncated: false,
    searchUrl: "https://www.hydroshare.org/search/?q=coast",
  }),
  scix: {
    outcome: "empty",
    papers: [],
    searchUrl: "https://scixplorer.org/search?q=coast",
    fetchedAt: FETCHED,
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  },
  fieldkit: null,
  tide: null,
  fail: [],
  land: false,
  depth: { depth_m: 18.2, on_land: false },
});

function respond(url, scenario) {
  const pathname = new URL(url, "https://example.com").pathname;
  if (pathname.startsWith("/data/")) return new Response(readFileSync(`public${pathname}`));
  if (scenario.fail.some((part) => url.includes(part))) {
    return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
      status: 502,
      headers: { "content-type": "application/json" },
    });
  }
  if (url.includes("/api/fieldkit")) return Response.json(scenario.fieldkit);
  if (url.includes("/api/usgs-proxy") && url.includes("monitoring_location_id="))
    return Response.json(scenario.tide ?? scenario.water);
  if (url.includes("/api/usgs-proxy") && url.includes("monitoring-locations"))
    return Response.json(scenario.sites);
  if (url.includes("/api/usgs-proxy")) return Response.json(scenario.water);
  if (url.includes("/api/earthscope-stations")) return Response.json(scenario.stations);
  if (url.includes("/api/gnss-relay") && url.includes("site="))
    return Response.json(scenario.velocity);
  if (url.includes("/api/gnss-relay")) return Response.json(scenario.gnss);
  if (url.includes("/api/usgs-quakes")) return Response.json(scenario.quakes);
  if (url.includes("/api/hydroshare")) return Response.json(scenario.hydro);
  if (url.includes("/api/scix")) return Response.json(scenario.scix);
  if (url.includes("/api/nasa-summary")) return Response.json(scenario.nasa);
  if (url.includes("/api/cdse-summary")) return Response.json(scenario.cdse);
  if (url.includes("/api/cmems-point")) return Response.json(scenario.cmems);
  return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
    status: 502,
    headers: { "content-type": "application/json" },
  });
}

async function renderPlace(scenario) {
  const calls = [];
  apiGet.mockImplementation(async (path) => {
    if (String(path).includes("depth")) return { data: scenario.depth };
    if (String(path).includes("climatology"))
      return { data: climate(scenario.place, scenario.land) };
    throw new Error(`unexpected api ${path}`);
  });
  const lang = scenario.lang ?? "en";
  const view = render(
    <PlaceCard
      place={scenario.place}
      preset={scenario.preset}
      lang={lang}
      t={makeT(lang)}
      onClose={() => undefined}
      month={scenario.month ?? 6}
      onMonth={() => undefined}
      routeGeoJson={journeyRoute}
    />,
  );
  await waitFor(() => {
    expect(view.getByTestId("place-section-water").getAttribute("data-state")).not.toBe("loading");
    expect(view.getByTestId("place-section-datasets").getAttribute("data-state")).not.toBe(
      "loading",
    );
    expect(view.getByTestId("place-section-papers").getAttribute("data-state")).not.toBe("loading");
    expect(view.getByTestId("seismic-stations").getAttribute("data-state")).not.toBe("loading");
    expect(view.getByTestId("seismic-quakes-30").getAttribute("data-state")).not.toBe("loading");
  });
  expect(calls.every((url) => url.startsWith("/api/") || url.startsWith("/data/"))).toBe(true);
  expect(calls.some((url) => /https?:\/\//.test(url))).toBe(false);
  return { view, calls };
}

const roadTown = place({
  id: "road-town",
  name: "Road Town",
  lat: 18.4239,
  lon: -64.6155,
  stopId: "road-town",
});
const fortDeFrance = place({
  id: "fort-de-france",
  name: "Fort-de-France",
  lat: 14.6,
  lon: -61.07,
  stopId: "fort-de-france",
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  apiGet.mockReset();
  localStorage.clear();
  document.documentElement.lang = "en";
});

describe("JourneyRelevanceBar — Caribbean stop (Road Town / Fort-de-France)", () => {
  const water = gauge("USGS-50136400", "ROAD TOWN", roadTown.lon, roadTown.lat);
  const baseScenario = {
    ...emptyPartners(),
    ...water,
    place: roadTown,
    preset: "pr-usvi",
    month: 6, // June: sargassum season
  };

  it("shows the journey relevance bar in Science view with detected regime and lens", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const bar = view.getByTestId("journey-relevance-bar");
    expect(bar).toBeInTheDocument();
    expect(bar.textContent).toContain("Detected context for this place");
    expect(bar.textContent).toContain("Caribbean trade-wind regime");
    expect(bar.textContent).toContain("Science view");
  });

  it("displays the regime label in French", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "fr" });
    const bar = view.getByTestId("journey-relevance-bar");
    expect(bar.textContent).toContain("Contexte détecté pour ce lieu");
    expect(bar.textContent).toContain("Régime alizés caraïbes");
    expect(bar.textContent).toContain("Vue Science");
  });

  it("shows Smart Atlas / All sources toggle with correct labels in EN", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    expect(view.getByTestId("journey-mode-smart")).toHaveTextContent(
      "Smart Atlas (Journey-weighted)",
    );
    expect(view.getByTestId("journey-mode-all")).toHaveTextContent("All sources");
    expect(view.getByTestId("journey-mode-smart")).toHaveAttribute("aria-pressed", "true");
    expect(view.getByTestId("journey-mode-all")).toHaveAttribute("aria-pressed", "false");
  });

  it("shows Atlas adaptatif / Toutes les sources toggle with correct labels in FR", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "fr" });
    expect(view.getByTestId("journey-mode-smart")).toHaveTextContent(
      "Atlas adaptatif (selon l'étape)",
    );
    expect(view.getByTestId("journey-mode-all")).toHaveTextContent("Toutes les sources");
  });

  it("shows summary with primary sources count", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const summary = view.getByTestId("journey-relevance-summary");
    expect(summary.textContent).toMatch(/most relevant/);
  });

  it("marks Sargassum (sargassum module) as primary in Caribbean in June", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    // Find the sargassum accordion and check its badge
    const sargassumAccordion = view.getByTestId("accordion-sargassum");
    const badge = sargassumAccordion.querySelector("[data-testid^='journey-relevance-badge-']");
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toContain("Most relevant here");
  });

  it("marks Slab2 (noaa-dart-slab2 source) as primary", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    // The tsunami accordion should have Slab2 as primary source
    const tsunamiAccordion = view.getByTestId("accordion-tsunami");
    const badge = tsunamiAccordion.querySelector("[data-testid^='journey-relevance-badge-']");
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toContain("Most relevant here");
  });

  it("marks FloodNet (floodnet-nyc) as out of coverage in Caribbean", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const floodsAccordion = view.getByTestId("accordion-floods");
    const badge = floodsAccordion.querySelector("[data-testid^='journey-relevance-badge-']");
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toContain("Outside usual coverage");
  });

  it("marks FloodNet as hors couverture in French", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "fr" });
    const floodsAccordion = view.getByTestId("accordion-floods");
    const badge = floodsAccordion.querySelector("[data-testid^='journey-relevance-badge-']");
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toContain("Hors couverture");
  });

  it("toggles between Smart Atlas and All sources and persists to localStorage", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const allButton = view.getByTestId("journey-mode-all");
    fireEvent.click(allButton);
    expect(view.getByTestId("journey-mode-all")).toHaveAttribute("aria-pressed", "true");
    expect(view.getByTestId("journey-mode-smart")).toHaveAttribute("aria-pressed", "false");
    expect(localStorage.getItem("bi:journey-relevance-mode")).toBe("all");
  });

  it.each(["en", "fr"])(
    "keeps the pinned panels and folds uncovered modules in %s",
    async (lang) => {
      const { view } = await renderPlace({ ...baseScenario, lang });
      const coords = view.getByTestId("accordion-coords");
      const exports = view.getByTestId("accordion-exports");
      const drawer = view.getByTestId("journey-out-of-coverage");
      const floods = view.getByTestId("accordion-floods");
      const modules = [...coords.parentElement.querySelectorAll("section > h3, section > div > h3")]
        .map((heading) => heading.closest("section"))
        .filter((section) => section.id || section.dataset.testid?.startsWith("accordion-"));
      expect(modules.at(0)).toBe(coords);
      expect(modules.at(-1)).toBe(exports);
      expect(drawer).not.toHaveAttribute("open");
      expect(drawer).toContainElement(floods);
      expect(view.container.querySelector("button button")).toBeNull();
      expect(view.getByTestId("journey-relevance-bar").textContent).not.toMatch(
        /\b[a-z]+(?:_[a-z]+)+\b/i,
      );
      expect(apiGet.mock.calls.some(([url]) => url === "/route")).toBe(false);

      fireEvent.click(view.getByTestId("journey-mode-all"));
      expect(view.queryByTestId("journey-out-of-coverage")).toBeNull();
      expect(view.getByTestId("accordion-floods").parentElement).toBe(coords.parentElement);
      fireEvent.click(view.getByTestId("journey-mode-smart"));
      expect(view.getByTestId("journey-out-of-coverage")).not.toHaveAttribute("open");
    },
  );

  it("expands details on chevron click and shows reason bullets", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const toggle = view.getByTestId("journey-relevance-toggle");
    fireEvent.click(toggle);
    const details = view.container.querySelector("#journey-relevance-details");
    expect(details).toBeInTheDocument();
    expect(details).toHaveAttribute("open");
    expect(details.textContent).toContain("Why this ranking");
    expect(details.textContent).toContain("says nothing about how accurate a source is");
  });
});

describe("JourneyRelevanceBadge — shows tier and reveals reasons on click", () => {
  const water = gauge("USGS-50136400", "ROAD TOWN", roadTown.lon, roadTown.lat);
  const baseScenario = {
    ...emptyPartners(),
    ...water,
    place: roadTown,
    preset: "pr-usvi",
    month: 6,
  };

  it("shows Primary badge for sargassum module in Caribbean", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const sargassumAccordion = view.getByTestId("accordion-sargassum");
    const badgeTrigger = sargassumAccordion.querySelector(
      "[data-testid^='journey-badge-trigger-']",
    );
    expect(badgeTrigger).toHaveTextContent("Most relevant here");
    expect(badgeTrigger).toHaveAttribute("aria-expanded", "false");
  });

  it("reveals reason bullets on click in EN", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const sargassumAccordion = view.getByTestId("accordion-sargassum");
    const badgeTrigger = sargassumAccordion.querySelector(
      "[data-testid^='journey-badge-trigger-']",
    );
    fireEvent.click(badgeTrigger);
    await waitFor(() => {
      const reasons = sargassumAccordion.querySelector("[data-testid^='journey-badge-reasons-']");
      expect(reasons).toBeInTheDocument();
      expect(reasons.textContent).toContain("In regional coverage");
      expect(reasons.textContent).toContain("Strong affinity for Caribbean trade-wind regime");
      expect(reasons.textContent).toContain("High priority in Science view");
      expect(reasons.textContent).not.toContain("Data pending or status unknown");
      expect(reasons.textContent).toContain("says nothing about how accurate a source is");
    });
  });

  it("reveals reason bullets in French", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "fr" });
    const sargassumAccordion = view.getByTestId("accordion-sargassum");
    const badgeTrigger = sargassumAccordion.querySelector(
      "[data-testid^='journey-badge-trigger-']",
    );
    fireEvent.click(badgeTrigger);
    await waitFor(() => {
      const reasons = sargassumAccordion.querySelector("[data-testid^='journey-badge-reasons-']");
      expect(reasons).toBeInTheDocument();
      expect(reasons.textContent).toContain("Dans la couverture régionale");
      expect(reasons.textContent).toContain("Forte affinité pour Régime alizés caraïbes");
      expect(reasons.textContent).toContain("Priorité haute en Vue Science");
      expect(reasons.textContent).not.toContain("Données en attente ou statut inconnu");
      expect(reasons.textContent).toContain("ne dit rien de l'exactitude d'une source");
    });
  });

  it("shows Out of coverage badge for FloodNet in Caribbean", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    const floodsAccordion = view.getByTestId("accordion-floods");
    const badgeTrigger = floodsAccordion.querySelector("[data-testid^='journey-badge-trigger-']");
    expect(badgeTrigger).toHaveTextContent("Outside usual coverage");
    fireEvent.click(badgeTrigger);
    await waitFor(() => {
      const reasons = floodsAccordion.querySelector("[data-testid^='journey-badge-reasons-']");
      expect(reasons).toBeInTheDocument();
      expect(reasons.textContent).toContain("Out of coverage");
      expect(reasons.textContent).toContain("Low affinity for Caribbean trade-wind regime");
    });
  });
});

describe("ExpeditionLeadView — Top sources for this leg section", () => {
  const water = gauge("USGS-50136400", "ROAD TOWN", roadTown.lon, roadTown.lat);
  const baseScenario = {
    ...emptyPartners(),
    ...water,
    place: roadTown,
    preset: "pr-usvi",
  };

  it("renders the Top sources for this leg section in Expedition view", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "en" });
    // Switch to expedition view
    const expeditionTab = view.getByTestId("place-view-expedition");
    fireEvent.click(expeditionTab);
    await waitFor(() => {
      expect(view.getByTestId("expedition-lead")).toBeInTheDocument();
    });
    const topSourcesSection = view.getByTestId("top-sources-leg");
    expect(topSourcesSection).toBeInTheDocument();
    expect(topSourcesSection.textContent).toContain("Top sources for this leg");
    expect(topSourcesSection.textContent).not.toContain("Score:");
    expect(topSourcesSection.textContent).not.toContain("Coordinates");
    const items = topSourcesSection.querySelectorAll("li");
    expect(items.length).toBeLessThanOrEqual(4);
  });

  it("renders Sources clés pour ce tronçon in French", async () => {
    const { view } = await renderPlace({ ...baseScenario, lang: "fr" });
    const expeditionTab = view.getByTestId("place-view-expedition");
    fireEvent.click(expeditionTab);
    await waitFor(() => {
      expect(view.getByTestId("expedition-lead")).toBeInTheDocument();
    });
    const topSourcesSection = view.getByTestId("top-sources-leg");
    expect(topSourcesSection.textContent).toContain("Sources clés pour ce tronçon");
    expect(topSourcesSection.textContent).not.toContain("Score:");
    expect(topSourcesSection.textContent).not.toContain("Coordonnées");
  });
});

describe("journeyRelevanceCopy — EN/FR parity", () => {
  it("has matching keys in EN and FR", () => {
    const en = journeyRelevanceCopy("en");
    const fr = journeyRelevanceCopy("fr");
    expect(Object.keys(en.bar).sort()).toEqual(Object.keys(fr.bar).sort());
    expect(Object.keys(en.badge).sort()).toEqual(Object.keys(fr.badge).sort());
    expect(Object.keys(en.regimeLabels).sort()).toEqual(Object.keys(fr.regimeLabels).sort());
    expect(Object.keys(en.opsViewLabels).sort()).toEqual(Object.keys(fr.opsViewLabels).sort());
  });

  it("has no empty strings in EN", () => {
    const en = journeyRelevanceCopy("en");
    const check = (obj, path) => {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === "string") {
          expect(value.trim(), `${path}.${key}`).not.toBe("");
        } else if (typeof value === "object" && value !== null) {
          check(value, `${path}.${key}`);
        }
      }
    };
    check(en, "journeyRelevance");
  });

  it("has no empty strings in FR", () => {
    const fr = journeyRelevanceCopy("fr");
    const check = (obj, path) => {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === "string") {
          expect(value.trim(), `${path}.${key}`).not.toBe("");
        } else if (typeof value === "object" && value !== null) {
          check(value, `${path}.${key}`);
        }
      }
    };
    check(fr, "journeyRelevance");
  });
});
