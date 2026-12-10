/**
 * Basemap registry.
 *
 * `raster` = classic L.tileLayer (Esri light canvas). `gl` = a MapLibre style
 * loaded on demand via maplibre-gl-leaflet (ISC; maplibre-gl BSD-3-Clause).
 * The sea chart is Open Waters: Seamap (we do NOT depend on the
 * @openwaters/seamap npm package, GPL-3.0 — we consume the served style,
 * CC-BY 4.0; pmtiles BSD-3-Clause). The dark map is CARTO Dark Matter
 * without labels (vector, no API key); OpenFreeMap is its fallback style and
 * the Esri dark raster the last resort.
 */
import { TILE_URLS } from "./constants";

export const SEAMAP_STYLE_URL = "https://tiles.openwaters.io/seamap/style.json";
/**
 * CARTO vector style. Raster CARTO tiles require a key; this style does not,
 * for now. CARTO's basemap FAQ (https://docs.carto.com/faqs/carto-basemaps)
 * says the key requirement may be extended to vector styles. If CARTO starts
 * refusing the style or its tiles, useNauticalBasemap falls back to
 * OpenFreeMap, then to the Esri dark raster.
 */
export const DARK_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json";
/**
 * Free, no key, no signup. Used only if the CARTO style or its tiles fail.
 * OpenFreeMap gives no uptime guarantee and may end without notice, so it is
 * a fallback only, with the Esri dark raster behind it.
 */
export const DARK_FALLBACK_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
/**
 * Esri World Dark Gray Base is cached for the whole world through this zoom.
 * From zoom 11 the service answers HTTP 200 with a light JPEG that reads
 * "Map data not yet available" (southern high latitudes, much of the Pacific,
 * and scattered land). The reference layer is labels only and does not fill
 * those tiles. {z}/{y}/{x} is the correct Esri order. The visible dark map
 * is the vector style; this zoom cap is only the raster underlay, so Leaflet
 * scales the last global tiles instead of painting the placeholder.
 */
export const ESRI_DARK_GLOBAL_MAX_ZOOM = 10;
/** 1×1 #232227, same as the dark map pane, so a missed underlay tile stays dark. */
export const DARK_FALLBACK_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNQVlIHAADYAG1HFxQ1AAAAAElFTkSuQmCC";
export const DEFAULT_BASEMAP = "sea";
export const FALLBACK_RASTER_BASEMAP = "light";
export const MAP_MAX_ZOOM = 19;
export const RASTER_TILE_OPTIONS = {
  maxNativeZoom: 16,
  maxZoom: MAP_MAX_ZOOM,
  keepBuffer: 4,
  updateWhenZooming: false,
  className: "bi-basemap-tiles",
};

const NAUTICAL_NATIVE_ZOOM = 15;
export const OPEN_SEA_MAP = {
  url: "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png",
  options: {
    attribution:
      '&copy; <a href="https://www.openseamap.org/">OpenSeaMap</a> &copy; OpenStreetMap contributors',
    maxNativeZoom: NAUTICAL_NATIVE_ZOOM,
    maxZoom: MAP_MAX_ZOOM,
    errorTileUrl:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  },
};

const ESRI_ATTR = "&copy; Esri &copy; OpenStreetMap contributors";

/** Raster drawn under the dark vector style, and left visible if that style fails. */
export const DARK_RASTER_UNDERLAY = {
  url: TILE_URLS.dark,
  attribution: ESRI_ATTR,
  maxNativeZoom: ESRI_DARK_GLOBAL_MAX_ZOOM,
  errorTileUrl: DARK_FALLBACK_PIXEL,
};

export const BASEMAPS = {
  dark: {
    kind: "gl",
    styleUrl: DARK_STYLE_URL,
    fallbackStyleUrl: DARK_FALLBACK_STYLE_URL,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/about-carto/">CARTO</a>',
    fallbackAttribution:
      '&copy; <a href="https://openfreemap.org/">OpenFreeMap</a> &copy; OpenMapTiles &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    rasterUnderlay: DARK_RASTER_UNDERLAY,
  },
  light: {
    kind: "raster",
    url: TILE_URLS.light,
    attribution: ESRI_ATTR,
  },
  sea: {
    kind: "gl",
    styleUrl: SEAMAP_STYLE_URL,
    attribution:
      '© <a href="https://openwaters.io/charts/seamap" target="_blank" rel="noreferrer">Open Waters: Seamap</a> (CC-BY 4.0) ' +
      "· © OpenStreetMap contributors · © Mapterhorn · Seascape",
    notForNavigation: true,
  },
};

export const BASEMAP_CYCLE = ["dark", "light", "sea"];

export function nextBasemap(current) {
  const idx = BASEMAP_CYCLE.indexOf(current);
  return BASEMAP_CYCLE[(idx + 1) % BASEMAP_CYCLE.length];
}

/** Pane tone for `.leaflet-container[data-raster-basemap]`. Dark stays dark under the vector style. */
export function canvasTone(basemapId) {
  if (basemapId === "dark") return "dark";
  const conf = BASEMAPS[basemapId];
  if (conf?.kind === "raster") return basemapId;
  return FALLBACK_RASTER_BASEMAP;
}

/** Tile layer under the current basemap. Vector styles keep a raster underneath. */
export function rasterSpecFor(basemapId) {
  const conf = BASEMAPS[basemapId] || BASEMAPS[DEFAULT_BASEMAP];
  if (conf.kind === "raster") {
    return {
      url: conf.url,
      attribution: conf.attribution,
      maxNativeZoom: RASTER_TILE_OPTIONS.maxNativeZoom,
    };
  }
  if (conf.rasterUnderlay) return { ...conf.rasterUnderlay };
  return rasterSpecFor(FALLBACK_RASTER_BASEMAP);
}

/**
 * Point an existing raster layer at `spec`. Attribution is swapped on the
 * control: Leaflet only reads it when the layer is added.
 */
export function applyRasterLayer(map, layer, spec) {
  const prevAttr = layer.options.attribution || "";
  const nextAttr = spec.attribution || "";
  const nextZoom = spec.maxNativeZoom ?? RASTER_TILE_OPTIONS.maxNativeZoom;
  const zoomChanged = layer.options.maxNativeZoom !== nextZoom;
  layer.options.maxNativeZoom = nextZoom;
  layer.options.maxZoom = MAP_MAX_ZOOM;
  layer.options.errorTileUrl = spec.errorTileUrl || "";
  if (prevAttr !== nextAttr) {
    const control = map?.attributionControl;
    // Off the map, Leaflet already dropped the old credit when the layer was removed.
    const onMap = Boolean(map?.hasLayer?.(layer));
    if (control?.removeAttribution && prevAttr && onMap) control.removeAttribution(prevAttr);
    layer.options.attribution = nextAttr;
    if (control?.addAttribution && nextAttr && onMap) {
      control.addAttribution(nextAttr);
    }
  }
  if (typeof layer.setUrl === "function" && layer._url !== spec.url) layer.setUrl(spec.url);
  else if (zoomChanged && typeof layer.redraw === "function") layer.redraw();
}

/**
 * The Seamap style references an `elevation` source (Versatiles hillshade)
 * that is often missing: each 404 tile pollutes the console and draws nothing.
 * We drop source + layers; the rest of the style is unchanged.
 */
export const SEAMAP_OPTIONAL_SOURCES = ["elevation"];

export function stripUnavailableSources(style, drop = SEAMAP_OPTIONAL_SOURCES) {
  if (!style || typeof style !== "object") return style;
  const skip = new Set(drop);
  const next = { ...style };
  if (style.sources) {
    next.sources = { ...style.sources };
    skip.forEach((id) => {
      delete next.sources[id];
    });
  }
  if (Array.isArray(style.layers)) {
    next.layers = style.layers.filter((l) => !skip.has(l.source));
  }
  return next;
}

export function configureSeaStyle(style) {
  const result = stripUnavailableSources(style);
  if (!result?.sources) throw new Error("Missing Open Waters chart sources");
  for (const [id, source] of Object.entries(result.sources)) {
    // MapLibre overzooms tiled sources above maxzoom and leaves missing tiles unpainted.
    if (source.type === "vector" || source.type === "raster") {
      result.sources[id] = {
        ...source,
        maxzoom: Math.min(source.maxzoom ?? NAUTICAL_NATIVE_ZOOM, NAUTICAL_NATIVE_ZOOM),
      };
    }
  }
  return result;
}
