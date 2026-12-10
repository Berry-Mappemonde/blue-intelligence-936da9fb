/**
 * Dark map fallback chain: CARTO -> OpenFreeMap -> Esri dark raster.
 *
 * A style moves on when its style.json fails or when its tiles keep failing
 * after the style loaded (a refused key, a rate limit). The sea chart keeps
 * waiting for the navigation warning and never uses this chain.
 */
import { renderHook, waitFor } from "@testing-library/react";
import L from "leaflet";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BASEMAPS,
  DARK_FALLBACK_STYLE_URL,
  DARK_STYLE_URL,
  RASTER_TILE_OPTIONS,
  SEAMAP_STYLE_URL,
  rasterSpecFor,
} from "../basemaps";
import useNauticalBasemap, {
  DARK_TILE_ERROR_LIMIT,
  DARK_TILE_WINDOW,
  resetMapStyleCache,
} from "../useNauticalBasemap";

vi.mock("maplibre-gl", () => ({ default: { setWorkerUrl: () => {}, addProtocol: () => {} } }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("pmtiles", () => ({
  Protocol: class {
    tile() {}
  },
}));
vi.mock("@maplibre/maplibre-gl-leaflet", () => ({}));
vi.mock("../maplibreWorker", () => ({ maplibreWorkerUrl: () => "/maplibre/worker.js" }));

function fakeGlMap() {
  const handlers = {};
  return {
    on(type, fn) {
      (handlers[type] ||= []).push(fn);
    },
    off(type, fn) {
      handlers[type] = (handlers[type] || []).filter((h) => h !== fn);
    },
    fire(type, event) {
      (handlers[type] || []).slice().forEach((h) => h(event));
    },
    listeners: (type) => (handlers[type] || []).length,
  };
}

const FakeGlLayer = L.Layer.extend({
  initialize(options) {
    L.setOptions(this, options);
    this._gl = fakeGlMap();
    this._div = document.createElement("div");
  },
  onAdd(map) {
    map.getPane(this.options.pane).appendChild(this._div);
  },
  onRemove() {
    this._div.remove();
  },
  getMaplibreMap() {
    return this._gl;
  },
  getContainer() {
    return this._div;
  },
});

const STYLE = { version: 8, sources: {}, layers: [] };
let styleStatus;
let glLayers;
let map;
let tiles;
let container;

function installFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const status = styleStatus[String(url)] ?? 404;
      return new Response(JSON.stringify(STYLE), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
}

function setupMap(basemap) {
  container = document.createElement("div");
  document.body.appendChild(container);
  map = L.map(container, { center: [0, 0], zoom: 2 });
  map.createPane("basemap-gl");
  const raster = rasterSpecFor(basemap);
  tiles = L.tileLayer(raster.url, {
    ...RASTER_TILE_OPTIONS,
    maxNativeZoom: raster.maxNativeZoom,
    attribution: raster.attribution,
    ...(raster.errorTileUrl ? { errorTileUrl: raster.errorTileUrl } : {}),
  }).addTo(map);
}

function mount(basemap, enabled = true) {
  setupMap(basemap);
  const onGlMap = vi.fn();
  const mapObj = { current: map };
  const tileRef = { current: tiles };
  return renderHook(
    (props) =>
      useNauticalBasemap({
        mapObj,
        tileRef,
        onGlMap,
        ...props,
      }),
    { initialProps: { basemap, enabled } },
  );
}

const credit = () => map.attributionControl.getContainer().innerHTML;
const current = () => glLayers[glLayers.length - 1];
const tileError = (layer, status = 403) =>
  layer._gl.fire("error", {
    error: Object.assign(new Error(`AJAXError: Forbidden (${status})`), { status }),
    sourceId: "carto",
    tile: {},
  });

beforeEach(() => {
  resetMapStyleCache();
  glLayers = [];
  L.maplibreGL = vi.fn((options) => {
    const layer = new FakeGlLayer(options);
    glLayers.push(layer);
    return layer;
  });
  styleStatus = {
    [DARK_STYLE_URL]: 200,
    [DARK_FALLBACK_STYLE_URL]: 200,
    [SEAMAP_STYLE_URL]: 200,
  };
  installFetch();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  map?.remove();
  container?.remove();
  delete L.maplibreGL;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("dark map fallback chain", () => {
  it("shows CARTO with its credit and takes the Esri underlay off the map", async () => {
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    expect(current().options.attributionControl.customAttribution).toBe(BASEMAPS.dark.attribution);
    expect(map.hasLayer(current())).toBe(true);
    expect(map.hasLayer(tiles)).toBe(false);
    expect(credit()).not.toContain("Esri");
  });

  it("CARTO style.json refused: OpenFreeMap with its own credit", async () => {
    styleStatus[DARK_STYLE_URL] = 403;
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual([
      DARK_STYLE_URL,
      DARK_FALLBACK_STYLE_URL,
    ]);
    expect(current().options.attributionControl.customAttribution).toBe(
      BASEMAPS.dark.fallbackAttribution,
    );
    expect(map.hasLayer(tiles)).toBe(false);
  });

  it("CARTO tiles fail after the style loads: OpenFreeMap, then the Esri dark raster", async () => {
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    const carto = current();
    // A sprite or glyph error has no source: not a tile failure.
    carto._gl.fire("error", { error: new Error("sprite 403") });
    for (let i = 0; i < DARK_TILE_ERROR_LIMIT - 1; i += 1) tileError(carto);
    expect(L.maplibreGL).toHaveBeenCalledTimes(1);
    tileError(carto);

    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(2));
    const openFreeMap = current();
    expect(openFreeMap.options.attributionControl.customAttribution).toBe(
      BASEMAPS.dark.fallbackAttribution,
    );
    expect(map.hasLayer(carto)).toBe(false);
    expect(carto._gl.listeners("error")).toBe(0);
    expect(map.hasLayer(tiles)).toBe(false);

    for (let i = 0; i < DARK_TILE_ERROR_LIMIT; i += 1) tileError(openFreeMap, 429);
    await waitFor(() => expect(map.hasLayer(tiles)).toBe(true));
    expect(map.hasLayer(openFreeMap)).toBe(false);
    expect(L.maplibreGL).toHaveBeenCalledTimes(2);
    expect(tiles._url).toBe(BASEMAPS.dark.rasterUnderlay.url);
    expect(tiles.options.maxNativeZoom).toBe(BASEMAPS.dark.rasterUnderlay.maxNativeZoom);
    expect(credit()).toContain("Esri");
  });

  it("tiles that start failing after many loaded ones still switch the map", async () => {
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    const carto = current();
    for (let i = 0; i < 200; i += 1) carto._gl.fire("sourcedata", { sourceId: "carto", tile: {} });
    for (let i = 0; i < DARK_TILE_WINDOW; i += 1) tileError(carto, 429);
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(2));
    expect(map.hasLayer(carto)).toBe(false);
  });

  it("a few failed tiles among loaded ones do not switch the map", async () => {
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    const carto = current();
    for (let i = 0; i < 10; i += 1) carto._gl.fire("sourcedata", { sourceId: "carto", tile: {} });
    for (let i = 0; i < DARK_TILE_ERROR_LIMIT; i += 1) tileError(carto, 503);
    await new Promise((r) => setTimeout(r, 20));
    expect(L.maplibreGL).toHaveBeenCalledTimes(1);
    expect(map.hasLayer(carto)).toBe(true);
  });

  it("both style.json requests fail: the Esri dark raster stays with its credit", async () => {
    styleStatus[DARK_STYLE_URL] = 403;
    styleStatus[DARK_FALLBACK_STYLE_URL] = 503;
    mount("dark");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(L.maplibreGL).not.toHaveBeenCalled();
    expect(map.hasLayer(tiles)).toBe(true);
    expect(tiles._url).toBe(BASEMAPS.dark.rasterUnderlay.url);
    expect(credit()).toContain("Esri");
  });

  it("a WebGL failure goes straight to the raster: no other vector style can draw", async () => {
    mount("dark");
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    current()._gl.fire("error", { error: new Error("Failed to initialize WebGL") });
    await waitFor(() => expect(map.hasLayer(tiles)).toBe(true));
    expect(L.maplibreGL).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual([DARK_STYLE_URL]);
  });

  it("switching to light puts the light raster back on the map", async () => {
    const hook = mount("dark");
    await waitFor(() => expect(map.hasLayer(tiles)).toBe(false));
    hook.rerender({ basemap: "light", enabled: true });
    expect(map.hasLayer(tiles)).toBe(true);
    expect(tiles._url).toBe(BASEMAPS.light.url);
    expect(glLayers.every((layer) => !map.hasLayer(layer))).toBe(true);
    expect(credit()).toContain("Esri");
  });
});

describe("sea chart is unchanged", () => {
  it("waits for the navigation warning, then mounts Open Waters; tile errors do not switch it", async () => {
    const hook = mount("sea", false);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).not.toHaveBeenCalled();
    expect(L.maplibreGL).not.toHaveBeenCalled();
    expect(map.hasLayer(tiles)).toBe(true);

    hook.rerender({ basemap: "sea", enabled: true });
    await waitFor(() => expect(L.maplibreGL).toHaveBeenCalledTimes(1));
    expect(String(fetch.mock.calls[0][0])).toBe(SEAMAP_STYLE_URL);
    await waitFor(() => expect(hook.result.current).toBe(true));
    for (let i = 0; i < DARK_TILE_ERROR_LIMIT + 2; i += 1) tileError(current());
    await new Promise((r) => setTimeout(r, 20));
    expect(L.maplibreGL).toHaveBeenCalledTimes(1);
    expect(map.hasLayer(current())).toBe(true);
    // The light raster stays under the sea chart.
    expect(map.hasLayer(tiles)).toBe(true);
  });
});
