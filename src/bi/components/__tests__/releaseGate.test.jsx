import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import PlaceCard, { PresetBar } from "../PlaceShell";
import Header from "../Header";
import RiverPlumes from "../RiverPlumes";
import LandSafetyWatch from "../ops/LandSafetyWatch";
import SargassumDrift from "../SargassumDrift";
import { makeT } from "../../i18n";
import { InfoPage } from "@/components/InfoPage";
import { waterBbox } from "@/lib/usgs-water";
import { tsunamiFetch } from "./tsunamiFetch";
import { assembleFieldKit, projectStation, projectStationIds, projectTail } from "@/lib/fieldkit";
import { renderStory } from "@/lib/story-mode";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const NOW = Date.parse("2026-12-02T12:02:00.000Z");
const FETCHED = "2026-12-02T12:00:00.000Z";
const meta = (extra = {}) => ({
  fetchedAt: FETCHED,
  cache: { stale: false, hit: false, scope: "memory", expiresAt: "2026-12-03T12:00:00.000Z" },
  source: "https://example.test/source",
  attribution: "Blue Intelligence relay",
  ...extra,
});

function place(fields) {
  return {
    id: fields.id,
    type: fields.type ?? "port",
    name: fields.name,
    lat: fields.lat,
    lon: fields.lon,
    bbox: fields.bbox ?? [fields.lon, fields.lat, fields.lon, fields.lat],
    selectionSource: "map",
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

function floodnetPayload() {
  const view = assembleFieldKit(
    projectStation(read("fieldkit-station-332.json")),
    projectTail(read("fieldkit-tail-332.json")),
    projectStationIds(read("fieldkit-project-174.json")),
    NOW,
  );
  return {
    ...view,
    fetchedAt: "2026-12-02T12:02:00.000Z",
    cache: { stale: false },
    source: `https://api.fieldkit.org/stations/${view.stationId}`,
    projectUrl: "https://www.floodnet.nyc/",
    attribution: "FloodNet / NYC community sensors via FieldKit",
    principles: "CARE",
  };
}
const tide = {
  features: [
    {
      properties: {
        monitoring_location_id: "USGS-01376562",
        parameter_code: "62620",
        time: "2026-12-02T09:00:00Z",
        value: 2,
        unit_of_measure: "ft",
        approval_status: "Provisional",
        time_series_id: "tide-1",
      },
    },
  ],
  fetchedAt: FETCHED,
  cache: { stale: false },
};

function respond(url, scenario) {
  if (url.startsWith("/data/")) return new Response(readFileSync(`public${url}`));
  if (
    scenario.tsunami &&
    /^\/api\/(ncei-tsunamis|usgs-quakes-hazard|usgs-quake\?|tsunami-bulletins|dart-buoys|neamthm18)/.test(
      url,
    )
  )
    return scenario.tsunami(url);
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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      calls.push(target);
      if (!target.startsWith("/api/") && !target.startsWith("/data/"))
        throw new Error(`direct ${target}`);
      return respond(target, scenario);
    }),
  );
  const lang = scenario.lang ?? "en";
  const view = render(
    <PlaceCard
      place={scenario.place}
      preset={scenario.preset}
      lang={lang}
      t={makeT(lang)}
      onClose={() => undefined}
      month={1}
      onMonth={() => undefined}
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

const sanJuan = place({ id: "sju", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 });
const charlotte = place({ id: "cha", name: "Charlotte Amalie", lat: 18.3419, lon: -64.9307 });
const greatKills = place({ id: "gk", name: "Great Kills", lat: 40.54, lon: -74.13 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  apiGet.mockReset();
  localStorage.clear();
  document.documentElement.lang = "en";
});

describe("Landfall Ledger release gate", () => {
  it("keeps the EN/FR dictionary keys and non-empty copy aligned", () => {
    const modules = import.meta.glob(["../../i18n/landfall/*.js", "../../i18n/ops/*.js"], {
      eager: true,
    });
    function checkPair(en, fr, path) {
      expect(Object.keys(fr).sort(), path).toEqual(Object.keys(en).sort());
      for (const [key, value] of Object.entries(en)) {
        const label = `${path}.${key}`;
        expect(typeof fr[key], label).toBe(typeof value);
        if (typeof value === "object") checkPair(value, fr[key], label);
        if (typeof value === "string") {
          expect(value.trim(), label).not.toBe("");
          expect(fr[key].trim(), label).not.toBe("");
        }
        if (typeof value === "function") {
          expect(value(1, 2).trim(), label).not.toBe("");
          expect(fr[key](1, 2).trim(), label).not.toBe("");
        }
      }
    }
    for (const [path, module] of Object.entries(modules)) {
      const dictionaries = Object.values(module).filter((value) => value?.en && value?.fr);
      expect(dictionaries.length, path).toBeGreaterThan(0);
      for (const { en, fr } of dictionaries) checkPair(en, fr, path);
    }
  });

  it.each([
    ["en", "Age: 2 d", "This watch is not an official warning product."],
    ["fr", "Âge : 2 j", "Cette veille n’est pas un produit d’alerte officiel."],
  ])("renders satellite ages and the Shore Watchroom warning in %s", async (lang, age, warning) => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    vi.stubGlobal("Worker", undefined);
    const time = "2026-11-30T12:00:00Z";
    const sample = { time, value: 0.25, text: "0.25", reason: null };
    const product = { dataset: "test-product", samples: [sample], sampled: {} };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) =>
        Response.json(
          String(url).startsWith("/api/coastwatch-chl")
            ? {
                chlorophyll: { ...product, units: "mg m^-3" },
                kd490: { ...product, units: "m^-1" },
              }
            : {},
        ),
      ),
    );
    const view = render(
      <>
        <RiverPlumes place={sanJuan} preset="pr-usvi" lang={lang} />
        <LandSafetyWatch lang={lang} />
      </>,
    );
    for (const id of ["chl-sample", "kd-sample", "chl-sample-latest", "kd-sample-latest"]) {
      const row = await view.findByTestId(id);
      expect(row.querySelector("time")).toHaveAttribute("datetime", time);
      expect(row.textContent).toContain(age);
    }
    expect(view.getByTestId("m6-not-for-nav").textContent).toContain(warning);
  });

  it("keeps an uncovered Marseille drift estimate empty", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const marseille = place({ id: "marseille", name: "Marseille", lat: 43.2965, lon: 5.3698 });
    const view = render(<SargassumDrift place={marseille} lang="en" />);
    expect(view.getByTestId("sargassum-outside").textContent).toMatch(
      /Outside the AOML AFAI domain/,
    );
    expect(view.queryByTestId("sargassum-risk-3")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps FloodNet depth empty outside New York at St. Croix", async () => {
    vi.stubGlobal("Worker", undefined);
    const fetcher = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetcher);
    const stCroix = place({ id: "st-croix", name: "St. Croix", lat: 17.7466, lon: -64.7049 });
    const view = render(<RiverPlumes place={stCroix} preset="pr-usvi" lang="fr" />);
    expect(view.getByTestId("plume-fieldkit")).toHaveTextContent(
      "Ce lieu est en dehors de cette couverture.",
    );
    expect(view.getByTestId("plume-fieldkit")).not.toHaveTextContent(/mesuré|\d+ m/i);
    await waitFor(() => expect(view.getByTestId("plume-hydroshare")).toHaveTextContent("mot-clé"));
    expect(fetcher.mock.calls.every(([url]) => !String(url).includes("/api/fieldkit"))).toBe(true);
  });

  it("omits user input from Story Mode even if it has a supported fact ID", () => {
    expect(
      renderStory([{ factId: "fact:etopo-depth", kind: "user_input", value: 42, unit: "m" }], "en"),
    ).toEqual([]);
  });
});

describe("ten-location release gate", () => {
  it("Puerto Rico trench port renders the tsunami section without breaking the others", async () => {
    const water = gauge("USGS-50136400", "SAN JUAN", sanJuan.lon, sanJuan.lat);
    const { view } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: sanJuan,
      preset: "pr-usvi",
      tsunami: tsunamiFetch(),
    });
    await waitFor(() => expect(view.getByTestId("tsunami-rank-1")).toBeTruthy());
    expect(view.getByTestId("place-section-tsunami").textContent).toContain(
      "Tsunami hazard screening",
    );
    const modulePanels = [
      "tsunami",
      "m1",
      "storm-surge",
      "mhw",
      "sargassum",
      "plumes",
      "m6",
      "salt",
      "sediment",
      "hypoxia",
      "sal-dust",
      "m11",
      "m12",
    ];
    for (const [i, panel] of modulePanels.entries()) {
      const link = view.container.querySelector(`#science-${panel}-panel a[href^="/methods#"]`);
      expect(link).toHaveAttribute("href", `/methods#${i === 0 ? "tsunami" : `m${i}`}`);
    }
    expect(view.getByTestId("tsunami-disclaimer")).toBeTruthy();
    await waitFor(() =>
      expect(view.getByTestId("tsunami-official").getAttribute("data-state")).toBe("quiet"),
    );
    await waitFor(() =>
      expect(view.getByTestId("tsunami-dart").getAttribute("data-state")).not.toBe("loading"),
    );
    expect(view.getByTestId("tsunami-neam").getAttribute("data-state")).toBe("outside");
    expect(view.getByTestId("tsunami-neam").textContent).toContain(
      "This place is outside that coverage.",
    );
    expect(view.getByTestId("water-site-USGS-50136400")).toBeTruthy();
    expect(view.getByTestId("place-section-floods")).toBeTruthy();
    expect(view.getByTestId("place-section-papers")).toBeTruthy();
  }, 20000);

  it("1. Puerto Rico keeps the exact place and a same-origin gauge", async () => {
    const water = gauge("USGS-50136400", "SAN JUAN", sanJuan.lon, sanJuan.lat);
    const { view, calls } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: sanJuan,
      preset: "pr-usvi",
    });
    expect(view.getByTestId("place-exact").textContent).toBe("18.4655°, -66.1057°");
    expect(view.getByTestId("place-depth").textContent).toContain("≈ 18.2 m");
    expect(view.getByTestId("water-site-USGS-50136400").textContent).toContain("SAN JUAN");
    expect(view.getByTestId("place-section-floods").textContent).toMatch(/outside that coverage/);
    expect(calls.some((url) => url.includes("lat=18.4655") && url.includes("lon=-66.1057"))).toBe(
      true,
    );
  });

  it("2. US Virgin Islands is a distinct place in the same preset", async () => {
    const water = gauge("USGS-50270000", "CHARLOTTE AMALIE", charlotte.lon, charlotte.lat);
    const { view } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: charlotte,
      preset: "pr-usvi",
    });
    expect(view.getByTestId("place-exact").textContent).toBe("18.3419°, -64.9307°");
    expect(view.container.querySelector("header p").textContent).toContain(
      "Puerto Rico + US Virgin Islands",
    );
    expect(view.getByTestId("water-site-USGS-50270000")).toBeTruthy();
    expect(view.getByTestId("place-section-floods").getAttribute("data-state")).toBe("no-data");
  });

  it("3. New York FloodNet links station 332 to USGS 01376562 and shows the CARE note", async () => {
    const { view, calls } = await renderPlace({
      ...emptyPartners(),
      ...gauge("USGS-01376562", "GREAT KILLS HARBOR", greatKills.lon, greatKills.lat, {
        parameter: "62620",
        value: null,
        unit: "ft",
        qualifiers: ["EQUIP"],
        siteType: "ES",
      }),
      place: greatKills,
      preset: "nyc",
      fieldkit: floodnetPayload(),
      tide,
    });
    await waitFor(() => expect(view.getByTestId("usgs-62620")).toBeTruthy());
    expect(view.getByTestId("floodnet-care").textContent).toContain("CARE");
    expect(view.getByTestId("floodnet-credit").textContent).toContain(
      "FloodNet / NYC community sensors",
    );
    expect(view.getByTestId("usgs-62620").textContent).toContain("USGS-01376562");
    expect(view.getByTestId("usgs-62620").textContent).toContain("0.6096 m");
    expect(calls.some((url) => url.startsWith("/api/fieldkit?station=332"))).toBe(true);
    expect(
      calls.some(
        (url) =>
          url.includes("monitoring_location_id=USGS-01376562") &&
          url.includes("parameter_code=62620"),
      ),
    ).toBe(true);
  });

  it("4. a stale gauge stays visible and is labeled stale", async () => {
    const where = place({ id: "stale", name: "Stale harbor", lat: 41.5, lon: -70.8 });
    const water = gauge("USGS-01105700", "STALE HARBOR", where.lon, where.lat, {
      parameter: "00065",
      value: 3.2,
      unit: "ft",
      time: "2020-01-01T00:00:00Z",
      stale: true,
    });
    const { view } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: where,
      preset: "world",
    });
    expect(view.getByTestId("place-section-water").getAttribute("data-state")).toBe("stale");
    expect(view.getByTestId("water-site-USGS-01105700").textContent).toMatch(/Stale/);
    expect(
      view.getByTestId("water-site-USGS-01105700").querySelector("[data-freshness='stale']"),
    ).toBeTruthy();
  });

  it("5. a no-data coast shows the site and does not invent a measurement", async () => {
    const where = place({ id: "empty-coast", name: "Quiet coast", lat: 44.3, lon: -68.2 });
    const water = gauge("USGS-01049300", "QUIET COAST", where.lon, where.lat, {
      parameter: "62620",
      value: null,
      unit: "ft",
      qualifiers: ["EQUIP"],
      siteType: "ES",
    });
    const { view } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: where,
      preset: "world",
    });
    expect(view.getByTestId("place-section-water").getAttribute("data-state")).toBe("no-data");
    expect(view.getByTestId("water-site-USGS-01049300").textContent).toContain("QUIET COAST");
    expect(view.getByTestId("water-site-USGS-01049300").textContent).toContain("No data");
    expect(view.getByTestId("water-site-USGS-01049300").textContent).not.toMatch(/\d+\.\d+ m/);
  });

  it("6. land climatology has no reading, and EMODnet depth follows on_land", async () => {
    const inland = place({ id: "inland", name: "Interior sample", lat: 18.22, lon: -66.6 });
    const hidden = await renderPlace({
      ...emptyPartners(),
      place: inland,
      preset: "pr-usvi",
      land: true,
      depth: { depth_m: 4, on_land: true },
    });
    const climate = hidden.view.getByTestId("place-climatology").textContent ?? "";
    expect(climate).toContain("Wind, swell and current have no reading on land.");
    expect(climate).toContain("No number for this block.");
    expect(climate).toContain("Not for navigation.");
    expect(climate).not.toMatch(/\b(?:null|NaN|snapshot)\b/i);
    // On land the depth row stays, saying why there is no water depth, and never shows the 4 m.
    expect(hidden.view.getByTestId("place-depth-onland").textContent).toBe(
      "Not available here: this point is on land, so there is no water depth",
    );
    expect(hidden.view.getByTestId("place-depth").textContent).not.toMatch(/4(\.0)? m/);
    cleanup();

    const sea = place({ id: "sea", name: "Seabed sample", lat: 18.5, lon: -66.2 });
    const shown = await renderPlace({
      ...emptyPartners(),
      place: sea,
      preset: "pr-usvi",
      land: false,
      depth: { depth_m: 18.2, on_land: false },
    });
    expect(shown.view.getByTestId("place-depth").textContent).toContain("≈ 18.2 m");
    expect(shown.view.getByTestId("place-depth").textContent).toContain("EMODnet");
  });

  it("labels EMODnet depth outside Europe in English and French", async () => {
    const pier = place({
      id: "pier-25",
      type: "marina",
      name: "Pier 25 Marina",
      lat: 40.72,
      lon: -74.01,
    });
    const outside = { available: false, reason: "outside_europe_coverage", depth_m: null };
    const english = await renderPlace({
      ...emptyPartners(),
      place: pier,
      preset: "world",
      depth: outside,
    });
    expect(english.view.getByTestId("place-depth").textContent).toContain(
      "Not available here: EMODnet covers European waters only",
    );
    expect(english.view.getByTestId("place-depth").textContent).not.toMatch(/Unavailable/);
    cleanup();
    const french = await renderPlace({
      ...emptyPartners(),
      place: pier,
      preset: "world",
      lang: "fr",
      depth: outside,
    });
    expect(french.view.getByTestId("place-depth").textContent).toContain(
      "Non disponible ici : EMODnet couvre uniquement les eaux européennes",
    );
    expect(french.view.getByTestId("place-depth").textContent).not.toMatch(/Indisponible/);
  });

  it("says EMODnet has no depth for a covered-area point without a cell", async () => {
    const reef = place({ id: "reef", name: "Open water south of Curaçao", lat: 12, lon: -66 });
    const noData = { available: false, reason: "no_emodnet_data", depth_m: null };
    const shown = await renderPlace({
      ...emptyPartners(),
      place: reef,
      preset: "world",
      depth: noData,
    });
    expect(shown.view.getByTestId("place-depth-nodata").textContent).toBe(
      "Not available here: EMODnet has no depth for this point",
    );
    expect(shown.view.getByTestId("place-depth").textContent).not.toMatch(
      /Unavailable|European waters only/,
    );
  });

  it("7. an earthquake area lists USGS events from the relay", async () => {
    const where = place({ id: "mona", name: "Mona Passage", lat: 19, lon: -67 });
    const { view, calls } = await renderPlace({
      ...emptyPartners(),
      place: where,
      preset: "world",
      quakes: meta({
        events: [
          {
            id: "us1000test",
            magnitude: 4.2,
            place: "Mona Passage",
            url: "https://earthquake.usgs.gov/earthquakes/eventpage/us1000test",
            time: "2026-11-20T00:00:00.000Z",
            depthKm: 12,
          },
        ],
        query: { radiusKm: 200 },
        truncated: false,
      }),
    });
    expect(view.getByTestId("seismic-quakes-30").textContent).toContain("M4.2");
    expect(view.getByTestId("seismic-quakes-30").textContent).toContain("Mona Passage");
    expect(calls.some((url) => url.includes("/api/usgs-quakes") && url.includes("days=30"))).toBe(
      true,
    );
    expect(calls.some((url) => url.includes("/api/usgs-quakes") && url.includes("days=365"))).toBe(
      true,
    );
  });

  it("8. a GNSS area shows EarthScope stations and a labeled vertical velocity", async () => {
    const where = place({ id: "gnss", name: "San Juan GNSS", lat: 18.46, lon: -66.1 });
    const { view } = await renderPlace({
      ...emptyPartners(),
      place: where,
      preset: "world",
      stations: meta({
        stations: [
          {
            network: "PR",
            station: "SJG",
            name: "San Juan",
            lat: 18.46,
            lon: -66.1,
            elevationM: 10,
            start: "2000-01-01T00:00:00Z",
            operating: true,
            end: null,
            distanceKm: 3.2,
          },
        ],
        query: { radiusKm: 100 },
        truncated: false,
        total: 1,
      }),
      gnss: meta({
        sites: [
          {
            id: "SJG1",
            name: "San Juan GNSS",
            lat: 18.46,
            lon: -66.1,
            firstSession: "2010-01-01",
            lastSession: "2026-01-01",
            distanceKm: 2.4,
          },
        ],
        query: { radiusKm: 50 },
      }),
      velocity: meta({
        velocity: { mmPerYr: 1.25, sigmaMmPerYr: 0.4, ci95MmPerYr: [0.47, 2.03] },
        frame: "NAM14",
        analysisCenter: "cwu",
        firstEpoch: "2010-01-01T00:00:00Z",
        lastEpoch: "2026-01-01T00:00:00Z",
        spanYears: 16,
        epochs: 4000,
      }),
    });
    await waitFor(() =>
      expect(view.getByTestId("gnss-velocity-SJG1").textContent).toContain("+1.25 mm/yr"),
    );
    expect(view.getByTestId("seismic-stations").textContent).toContain("PR.SJG");
    expect(view.getByTestId("gnss-velocity-SJG1").textContent).toContain("+1.25 mm/yr");
    expect(view.getByTestId("gnss-velocity-SJG1").textContent).toContain("NAM14");
    expect(view.getByTestId("gnss-velocity-SJG1").textContent).toContain("white noise");
  });

  it("9. a HydroShare area keeps coverage matches, DOIs, and regional keyword labels", async () => {
    const where = place({ id: "mayaguez", name: "Mayagüez", lat: 18.22, lon: -67.15 });
    const { view, calls } = await renderPlace({
      ...emptyPartners(),
      place: where,
      preset: "world",
      hydro: meta({
        items: [
          {
            id: "hs1",
            title: "Mayagüez reef survey",
            authors: ["Rivera, A."],
            date: "2020-05-01",
            doi: "10.4211/hs.abcdef",
            url: "https://www.hydroshare.org/resource/abcdef/",
            match: "coverage",
          },
        ],
        regional: [
          {
            id: "hs2",
            title: "Island keyword note",
            authors: ["Chen, B."],
            date: "2019-01-01",
            doi: null,
            url: "https://www.hydroshare.org/resource/bbbbbb/",
            match: "regional",
          },
        ],
        coverageTotal: 1,
        regionalTotal: 1,
        pagesFetched: 1,
        truncated: false,
        searchUrl: "https://www.hydroshare.org/search/?q=Mayagüez",
      }),
    });
    expect(view.getByText("Mayagüez reef survey")).toBeTruthy();
    expect(view.getByText("10.4211/hs.abcdef").getAttribute("href")).toBe(
      "https://doi.org/10.4211/hs.abcdef",
    );
    expect(view.getByText(/Regional keyword match/)).toBeTruthy();
    expect(
      calls.some(
        (url) =>
          url.includes("/api/hydroshare") && url.includes("preset=world") && url.includes("Mayag"),
      ),
    ).toBe(true);
  });

  it("10. World / antimeridian keeps the exact longitude and asks for a wrapped bbox", async () => {
    const where = place({
      id: "rotuma",
      name: "Rotuma",
      lat: -12.5,
      lon: 179.95,
      bbox: [179.9, -12.6, -179.9, -12.4],
    });
    const { view, calls } = await renderPlace({
      ...emptyPartners(),
      place: where,
      preset: "world",
    });
    expect(view.container.querySelector("header p").textContent).toContain("World");
    expect(view.getByTestId("place-exact").textContent).toBe("-12.5°, 179.95°");
    const waterCall = calls.find(
      (url) => url.includes("/api/usgs-proxy") && url.includes("latest-continuous"),
    );
    expect(new URL(waterCall, "https://app.test").searchParams.get("bbox")).toBe(
      waterBbox(where.lat, where.lon).join(","),
    );
    expect(waterBbox(where.lat, where.lon)[0]).toBeGreaterThan(waterBbox(where.lat, where.lon)[2]);
  });

  it("one partner failure leaves the rest of the place card usable", async () => {
    const water = gauge("USGS-50136400", "SAN JUAN", sanJuan.lon, sanJuan.lat);
    const { view } = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: sanJuan,
      preset: "pr-usvi",
      fail: ["/api/hydroshare", "/api/scix", "/api/earthscope-stations"],
      quakes: meta({
        events: [
          {
            id: "pr1",
            magnitude: 3.1,
            place: "Puerto Rico region",
            url: "https://earthquake.usgs.gov/earthquakes/eventpage/pr1",
            time: "2026-11-01T00:00:00.000Z",
            depthKm: 8,
          },
        ],
        query: { radiusKm: 200 },
        truncated: false,
      }),
    });
    expect(view.getByRole("heading", { name: "San Juan Harbor" })).toBeTruthy();
    expect(view.getByTestId("place-depth").textContent).toContain("≈ 18.2 m");
    expect(view.getByTestId("water-site-USGS-50136400")).toBeTruthy();
    expect(view.getByTestId("seismic-quakes-30").textContent).toContain("M3.1");
    expect(view.getByTestId("seismic-stations").getAttribute("data-state")).toBe("error");
    expect(view.getByTestId("place-section-datasets").getAttribute("data-state")).toBe("error");
    expect(view.getByTestId("place-section-papers").getAttribute("data-state")).toBe("error");
    expect(view.getByTestId("place-section-floods")).toBeTruthy();
    expect(view.getByTestId("place-climatology")).toBeTruthy();
  });
});

describe("phone, desktop, and EN/FR release gate", () => {
  it("phone and desktop rules keep the place card and header controls reachable", async () => {
    const css = readFileSync("src/bi/bi.css", "utf8");
    const phoneAt = css.indexOf("@media (max-width: 767px)");
    const desktopAt = css.indexOf("@media (min-width: 1200px)");
    const phone = css.slice(phoneAt, phoneAt + 2200);
    const desktop = css.slice(desktopAt, desktopAt + 500);
    expect(phone).toContain("width: 100%");
    expect(phone).toContain("max-width: 100%");
    expect(phone).toContain("min-height: 44px");
    expect(phone).toContain("min-width: 44px");
    expect(phone).not.toContain("lang-toggle");
    expect(desktop).toMatch(/\.bi-nav\s*\{\s*overflow:\s*visible\s*;\s*\}/);

    const water = gauge("USGS-50136400", "SAN JUAN", sanJuan.lon, sanJuan.lat);
    for (const width of [390, 1280]) {
      const view = render(
        <div data-viewport={width} style={{ width }}>
          <Header
            lang="en"
            setLang={() => undefined}
            view="map"
            setView={() => undefined}
            showSettings={false}
            setShowSettings={() => undefined}
            status={{}}
            t={makeT("en")}
            basemap="dark"
            setBasemap={() => undefined}
            mode="projects"
            setMode={() => undefined}
            mapRun={null}
            onSelectMapRun={() => undefined}
          />
          <PresetBar
            shell={{
              preset: "world",
              choosePreset: () => undefined,
              snapshots: { port: {}, marina: {}, mpa: {} },
              states: { port: "ok", marina: "ok", mpa: "ok" },
              retry: () => undefined,
              placeError: null,
            }}
            lang="en"
          />
        </div>,
      );
      expect(view.getByTestId("lang-toggle-en").hidden).toBe(false);
      expect(view.getByTestId("lang-toggle-fr").hidden).toBe(false);
      expect(view.getByTestId("lang-toggle-en").className).not.toContain("hidden");
      for (const id of [
        "mode-toggle-projects",
        "mode-toggle-marinas",
        "settings-toggle-btn",
        "basemap-toggle-btn",
      ]) {
        const control = view.getByTestId(id);
        expect(control.hidden).toBe(false);
        expect(control.getAttribute("aria-label") || control.textContent).toBeTruthy();
      }
      expect(view.queryByRole("button", { name: "Puerto Rico + US Virgin Islands" })).toBeNull();
      expect(view.queryByRole("button", { name: "New York / FloodNet" })).toBeNull();
      expect(view.getByRole("button", { name: "World" })).toBeTruthy();
      cleanup();
    }

    const card = await renderPlace({
      ...emptyPartners(),
      ...water,
      place: sanJuan,
      preset: "pr-usvi",
    });
    const close = card.view.getByRole("button", { name: "Close place" });
    const month = card.view.getByRole("combobox", { name: "Month" });
    expect(close.hidden).toBe(false);
    expect(month.hidden).toBe(false);
    expect(card.view.getByRole("heading", { name: "San Juan Harbor" }).className).toContain(
      "break-words",
    );
  });

  it("defaults to English and switches the place card, header, and public pages to French", async () => {
    localStorage.clear();
    function Harness() {
      const [lang, setLang] = useState("en");
      return (
        <div>
          <Header
            lang={lang}
            setLang={setLang}
            view="map"
            setView={() => undefined}
            showSettings={false}
            setShowSettings={() => undefined}
            status={{}}
            t={makeT(lang)}
            basemap="dark"
            setBasemap={() => undefined}
            mode="projects"
            setMode={() => undefined}
            mapRun={null}
            onSelectMapRun={() => undefined}
          />
          <p data-testid="lang-now">{lang}</p>
        </div>
      );
    }
    const header = render(<Harness />);
    expect(header.getByTestId("lang-now").textContent).toBe("en");
    expect(header.getByTestId("lang-toggle-en")).toHaveAttribute("aria-pressed", "true");
    expect(header.getByRole("button", { name: "Map" })).toBeTruthy();
    fireEvent.click(header.getByTestId("lang-toggle-fr"));
    expect(header.getByTestId("lang-now").textContent).toBe("fr");
    expect(header.getByRole("button", { name: "Carte" })).toBeTruthy();
    cleanup();

    const french = await renderPlace({
      ...emptyPartners(),
      ...gauge("USGS-01376562", "GREAT KILLS HARBOR", greatKills.lon, greatKills.lat, {
        siteType: "ES",
      }),
      place: greatKills,
      preset: "nyc",
      lang: "fr",
      fieldkit: floodnetPayload(),
      tide,
    });
    expect(french.view.getByTestId("accordion-floods")).toHaveTextContent("Inondations (FloodNet)");
    expect(french.view.getByTestId("floodnet-care").textContent).toContain("CARE");
    expect(french.view.getByRole("button", { name: "Fermer le lieu" })).toBeTruthy();
    expect(french.view.getByText(makeT("fr")("notForNavTitle"))).toBeTruthy();
    cleanup();

    for (const [pageId, english, frenchTitle] of [
      ["about", "About", "À propos"],
      ["methods", "Methods", "Méthodes"],
      ["data-licences", "Data & licences", "Données et licences"],
      ["ai-disclosure", "AI disclosure", "Déclaration IA"],
    ]) {
      localStorage.clear();
      const page = render(<InfoPage pageId={pageId} />);
      expect(document.documentElement.lang).toBe("en");
      expect(page.getByRole("heading", { level: 1 }).textContent).toBe(english);
      expect(document.title).toContain("Blue Intelligence");
      fireEvent.click(page.getByRole("button", { name: "fr" }));
      expect(document.documentElement.lang).toBe("fr");
      expect(page.getByRole("heading", { level: 1 }).textContent).toBe(frenchTitle);
      cleanup();
    }
  });
});
