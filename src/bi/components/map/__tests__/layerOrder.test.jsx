/**
 * Lock on layer order and the basemap registry.
 *
 * Inspired by Open Waters: Seamap (`style/index.test.ts`): draw order is
 * payload — an accidental reshuffle must break this test, never slip
 * through review unnoticed.
 */
import { LEAFLET_BUILTIN_PANES, PANES, createPanes } from "../layerOrder";
import { SCIENCE_WMS_PANES } from "../useScienceWms";
import {
  BASEMAPS,
  BASEMAP_CYCLE,
  DEFAULT_BASEMAP,
  FALLBACK_RASTER_BASEMAP,
  MAP_MAX_ZOOM,
  OPEN_SEA_MAP,
  RASTER_TILE_OPTIONS,
  configureSeaStyle,
  nextBasemap,
  stripUnavailableSources,
} from "../basemaps";
import { maplibreWorkerUrl } from "../maplibreWorker";

describe("pane order (locked)", () => {
  test("the exact pane list cannot change without breaking this test", () => {
    expect(PANES.map((p) => `${p.name}@${p.zIndex}`)).toEqual([
      "basemap-gl@210",
      "bi-overlay@250",
      "climatology-raster@280",
      "climatology-vector@290",
      "route@380",
      "poe-ports@410",
      "amp@420",
      "formalities-escales@500",
    ]);
  });

  test("strictly increasing stack, consistent with Leaflet panes", () => {
    const zs = PANES.map((p) => p.zIndex);
    const sorted = [...zs].sort((a, b) => a - b);
    expect(zs).toEqual(sorted);
    expect(new Set(zs).size).toBe(zs.length);

    const z = Object.fromEntries(PANES.map((p) => [p.name, p.zIndex]));
    // The sea chart paints over the raster fallback and below WMS and data overlays.
    expect(z["basemap-gl"]).toBeGreaterThan(LEAFLET_BUILTIN_PANES.tilePane);
    expect(z["basemap-gl"]).toBeLessThan(SCIENCE_WMS_PANES["science-wms-bathy"]);
    // NAVIGUIDE route above tiles, under overlayPane.
    expect(z.route).toBeGreaterThan(LEAFLET_BUILTIN_PANES.tilePane);
    expect(z.route).toBeLessThan(LEAFLET_BUILTIN_PANES.overlayPane);
    // PoE markers above the EEZ polygons (overlayPane), under MPAs.
    expect(z["poe-ports"]).toBeGreaterThan(LEAFLET_BUILTIN_PANES.overlayPane);
    expect(z["poe-ports"]).toBeLessThan(z.amp);
    // MPA above overlayPane, stopovers above MPAs.
    expect(z.amp).toBeGreaterThan(LEAFLET_BUILTIN_PANES.overlayPane);
    expect(z["formalities-escales"]).toBeGreaterThan(z.amp);
    // Everything stays under markers (and therefore under popups).
    PANES.forEach((p) => {
      expect(p.zIndex).toBeLessThan(LEAFLET_BUILTIN_PANES.markerPane);
    });
  });

  test("createPanes applies zIndex values on the map", () => {
    const panes = {};
    const fakeMap = {
      createPane: (name) => {
        panes[name] = { style: {} };
      },
      getPane: (name) => panes[name],
    };
    createPanes(fakeMap);
    PANES.forEach((p) => {
      expect(panes[p.name].style.zIndex).toBe(String(p.zIndex));
      if (p.pointerEvents) {
        expect(panes[p.name].style.pointerEvents).toBe(p.pointerEvents);
      }
    });
    expect(PANES.find((p) => p.name === "climatology-raster").pointerEvents).toBe("none");
    expect(PANES.find((p) => p.name === "climatology-vector").pointerEvents).toBe("none");
    expect(PANES.find((p) => p.name === "bi-overlay").pointerEvents).toBe("none");
  });

  test("EMODnet bathy stays under the climatology atlas", () => {
    expect(SCIENCE_WMS_PANES["science-wms-bathy"]).toBe(240);
    expect(SCIENCE_WMS_PANES["science-wms-bathy"]).toBeLessThan(
      PANES.find((p) => p.name === "climatology-raster").zIndex,
    );
  });

  test("weekly overlay stays under Hs raster and cyclone tracks", () => {
    const z = Object.fromEntries(PANES.map((p) => [p.name, p.zIndex]));
    expect(z["bi-overlay"]).toBeLessThan(z["climatology-raster"]);
    expect(z["climatology-raster"]).toBeLessThan(z["climatology-vector"]);
  });
});

describe("basemap registry (locked)", () => {
  test("defaults to Seamap and keeps light Esri fallback tiles through zoom 19", () => {
    expect(DEFAULT_BASEMAP).toBe("sea");
    expect(BASEMAPS[DEFAULT_BASEMAP].kind).toBe("gl");
    expect(BASEMAPS[FALLBACK_RASTER_BASEMAP].url).toContain("World_Light_Gray_Base");
    expect(BASEMAPS[FALLBACK_RASTER_BASEMAP].attribution).toContain("Esri");
    expect(RASTER_TILE_OPTIONS).toMatchObject({
      maxNativeZoom: 16,
      maxZoom: 19,
      keepBuffer: 4,
      updateWhenZooming: false,
    });
    expect(MAP_MAX_ZOOM).toBe(19);
  });

  test("overzooms OpenSeaMap tiles and replaces missing tiles with transparent pixels", () => {
    expect(OPEN_SEA_MAP.options).toMatchObject({ maxNativeZoom: 15, maxZoom: 19 });
    expect(OPEN_SEA_MAP.options.errorTileUrl).toMatch(/^data:image\/png;base64,/);
    expect(OPEN_SEA_MAP.options.attribution).toContain("OpenSeaMap");
  });

  test("caps Open Waters tile requests at 15 without raising lower source limits", () => {
    const style = {
      sources: {
        chart: { type: "vector", url: "pmtiles://chart" },
        raster: { type: "raster", maxzoom: 19 },
        lower: { type: "vector", maxzoom: 12 },
        elevation: { type: "raster-dem" },
      },
    };
    const { sources } = configureSeaStyle(style);
    expect(sources.chart.maxzoom).toBe(15);
    expect(sources.raster.maxzoom).toBe(15);
    expect(sources.lower.maxzoom).toBe(12);
    expect(sources.elevation).toBeUndefined();
    expect(style.sources.raster.maxzoom).toBe(19);
  });
  test("exactly three basemaps: dark, light, sea", () => {
    expect(Object.keys(BASEMAPS)).toEqual(["dark", "light", "sea"]);
    expect(BASEMAP_CYCLE).toEqual(["dark", "light", "sea"]);
  });

  test("the light basemap is an https raster; dark is the vector style", () => {
    expect(BASEMAPS.light.kind).toBe("raster");
    expect(BASEMAPS.light.url).toMatch(/^https:\/\//);
    expect(BASEMAPS.dark.kind).toBe("gl");
    expect(BASEMAPS.dark.styleUrl).toMatch(/^https:\/\//);
  });

  test("the sea chart is a GL style with attribution and a warning", () => {
    const sea = BASEMAPS.sea;
    expect(sea.kind).toBe("gl");
    expect(sea.styleUrl).toMatch(/^https:\/\/.*style\.json$/);
    expect(sea.notForNavigation).toBe(true);
    expect(sea.attribution).toContain("Open Waters: Seamap");
    expect(sea.attribution).toContain("CC-BY 4.0");
    expect(sea.attribution).toContain("OpenStreetMap");
  });

  test("the basemap cycle returns to its starting point", () => {
    expect(nextBasemap("dark")).toBe("light");
    expect(nextBasemap("light")).toBe("sea");
    expect(nextBasemap("sea")).toBe("dark");
    // unknown value → first basemap in the cycle (never undefined)
    expect(nextBasemap("banana")).toBe("dark");
  });

  test("stripUnavailableSources drops elevation without touching other sources", () => {
    const style = {
      sources: { seamap: { type: "vector" }, elevation: { type: "raster-dem" } },
      layers: [
        { id: "sea", source: "seamap" },
        { id: "hill", source: "elevation" },
      ],
    };
    const out = stripUnavailableSources(style);
    expect(out.sources.elevation).toBeUndefined();
    expect(out.sources.seamap).toEqual({ type: "vector" });
    expect(out.layers.map((l) => l.id)).toEqual(["sea"]);
    expect(style.sources.elevation).toBeDefined();
  });

  test("the MapLibre worker is served as a static file, not via the webpack chunk", () => {
    expect(maplibreWorkerUrl("")).toBe("/maplibre/maplibre-gl-worker.mjs");
    expect(maplibreWorkerUrl("/app")).toBe("/app/maplibre/maplibre-gl-worker.mjs");
    expect(maplibreWorkerUrl("/app/")).toBe("/app/maplibre/maplibre-gl-worker.mjs");
  });
});
