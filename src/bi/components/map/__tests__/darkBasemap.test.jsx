/**
 * Dark basemap config.
 *
 * Esri World_Dark_Gray_Base is global only through zoom 10. Above that the
 * service returns HTTP 200 "Map data not yet available" tiles, so the visible
 * style must not be that raster at native zoom 16, and it must not need a key.
 */
import { TILE_URLS } from "../constants";
import {
  BASEMAPS,
  DARK_FALLBACK_STYLE_URL,
  DARK_RASTER_UNDERLAY,
  DARK_STYLE_URL,
  ESRI_DARK_GLOBAL_MAX_ZOOM,
  MAP_MAX_ZOOM,
  RASTER_TILE_OPTIONS,
  applyRasterLayer,
  canvasTone,
  rasterSpecFor,
} from "../basemaps";

const KEY_PARAM = /[?&](key|api_key|access_token|token)=/i;

describe("dark basemap config", () => {
  test("the visible style is CARTO Dark Matter without labels, with an OpenFreeMap fallback", () => {
    const dark = BASEMAPS.dark;
    expect(dark.kind).toBe("gl");
    expect(dark.styleUrl).toBe(DARK_STYLE_URL);
    expect(dark.styleUrl).toBe(
      "https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json",
    );
    expect(dark.fallbackStyleUrl).toBe(DARK_FALLBACK_STYLE_URL);
    expect(dark.fallbackStyleUrl).toBe("https://tiles.openfreemap.org/styles/dark");
    expect(dark.attribution).toContain("OpenStreetMap");
    expect(dark.attribution).toContain("CARTO");
    expect(dark.fallbackAttribution).toContain("OpenFreeMap");
    expect(dark.fallbackAttribution).toContain("OpenMapTiles");
    expect(dark.fallbackAttribution).toContain("OpenStreetMap");
    [dark.styleUrl, dark.fallbackStyleUrl, dark.attribution, dark.fallbackAttribution].forEach(
      (value) => {
        expect(value).not.toMatch(KEY_PARAM);
      },
    );
  });

  test("the Esri underlay stops at the last zoom that covers the world", () => {
    expect(ESRI_DARK_GLOBAL_MAX_ZOOM).toBe(10);
    expect(ESRI_DARK_GLOBAL_MAX_ZOOM).toBeLessThan(11);
    const underlay = rasterSpecFor("dark");
    expect(underlay).toMatchObject(DARK_RASTER_UNDERLAY);
    expect(underlay.url).toBe(TILE_URLS.dark);
    expect(underlay.url).toBe(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    );
    expect(underlay.maxNativeZoom).toBe(ESRI_DARK_GLOBAL_MAX_ZOOM);
    expect(underlay.maxNativeZoom).toBeLessThan(RASTER_TILE_OPTIONS.maxNativeZoom);
    expect(underlay.attribution).toContain("Esri");
    expect(underlay.errorTileUrl).toMatch(/^data:image\/png;base64,/);
    expect(underlay.url).not.toMatch(KEY_PARAM);
  });

  test("light and the sea chart keep the shared raster zoom; the dark pane stays dark", () => {
    expect(rasterSpecFor("light")).toMatchObject({
      url: TILE_URLS.light,
      maxNativeZoom: RASTER_TILE_OPTIONS.maxNativeZoom,
    });
    expect(rasterSpecFor("sea").url).toContain("World_Light_Gray_Base");
    expect(rasterSpecFor("sea").maxNativeZoom).toBe(16);
    expect(MAP_MAX_ZOOM).toBe(19);
    expect(canvasTone("dark")).toBe("dark");
    expect(canvasTone("light")).toBe("light");
    expect(canvasTone("sea")).toBe("light");
  });

  test("applyRasterLayer caps zoom and swaps the credit when the vector style takes over", () => {
    const calls = [];
    const map = {
      hasLayer: () => true,
      attributionControl: {
        addAttribution: (text) => calls.push(["add", text]),
        removeAttribution: (text) => calls.push(["remove", text]),
      },
    };
    const layer = {
      options: { attribution: "&copy; Esri &copy; OpenStreetMap contributors", maxNativeZoom: 16 },
      _url: TILE_URLS.dark,
      setUrl(url) {
        this._url = url;
      },
      redraw() {
        calls.push(["redraw"]);
      },
    };
    applyRasterLayer(map, layer, { ...rasterSpecFor("dark"), attribution: "" });
    expect(layer.options.maxNativeZoom).toBe(10);
    expect(layer.options.attribution).toBe("");
    expect(layer._url).toBe(TILE_URLS.dark);
    expect(calls).toEqual([
      ["remove", "&copy; Esri &copy; OpenStreetMap contributors"],
      ["redraw"],
    ]);

    applyRasterLayer(map, layer, rasterSpecFor("light"));
    expect(layer.options.maxNativeZoom).toBe(16);
    expect(layer._url).toContain("World_Light_Gray_Base");
    expect(calls).toContainEqual(["add", rasterSpecFor("light").attribution]);
  });
});
