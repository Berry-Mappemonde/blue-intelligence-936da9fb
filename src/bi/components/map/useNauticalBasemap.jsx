import { useEffect, useState } from "react";
import L from "leaflet";

import {
  BASEMAPS,
  DEFAULT_BASEMAP,
  OPEN_SEA_MAP,
  applyRasterLayer,
  configureSeaStyle,
  rasterSpecFor,
} from "./basemaps";
import { maplibreWorkerUrl } from "./maplibreWorker";

/**
 * Load MapLibre GL + the pmtiles:// protocol once, on demand
 * (~800 KB: nothing is paid while the user stays on raster basemaps).
 * pmtiles:// reads the self-hosted archive by byte ranges — no tile
 * server needed; static nginx is enough.
 */
let glLoader = null;
export function loadGl() {
  if (!glLoader) {
    glLoader = (async () => {
      // A single Promise.all: sequential imports would queue behind
      // API requests (6 HTTP/1.1 connections per origin).
      const [maplibreModule, , pmtilesModule] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
        import("pmtiles"),
        import("@maplibre/maplibre-gl-leaflet"),
      ]);
      // maplibre-gl v6 is an ESM module with named exports, no default.
      const maplibregl = maplibreModule.default ?? maplibreModule;
      // Before the first Map: the worker is not in the webpack chunk.
      if (typeof maplibregl.setWorkerUrl === "function") {
        maplibregl.setWorkerUrl(maplibreWorkerUrl());
      }
      const protocol = new pmtilesModule.Protocol();
      maplibregl.addProtocol("pmtiles", protocol.tile);
      return maplibregl;
    })();
    // A failure must not stay cached: the next pass will retry.
    glLoader.catch(() => {
      glLoader = null;
    });
  }
  return glLoader;
}

const styleLoaders = new Map();

/** One fetch per style URL. `transform` is part of the cache key (Seamap caps zoom). */
export function loadMapStyle(styleUrl, transform) {
  const key = transform ? `${styleUrl}#${transform.name || "transform"}` : styleUrl;
  let pending = styleLoaders.get(key);
  if (!pending) {
    pending = fetch(styleUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`style ${r.status}`);
        return r.json();
      })
      .then((style) => (transform ? transform(style) : style))
      .catch((err) => {
        styleLoaders.delete(key);
        throw err;
      });
    styleLoaders.set(key, pending);
  }
  return pending;
}

function isWebGlFailure(err) {
  const msg = String(err?.message || err || "");
  return /WebGL|GPUInitialization|Failed to initialize/i.test(msg);
}

/** Switch the raster underlay and, for vector basemaps, the MapLibre style. */
export default function useNauticalBasemap({ mapObj, tileRef, basemap, enabled, onGlMap }) {
  const [nauticalActive, setNauticalActive] = useState(false);

  useEffect(() => {
    const map = mapObj.current;
    const tiles = tileRef.current;
    if (!map || !tiles) return undefined;

    const conf = BASEMAPS[basemap] || BASEMAPS[DEFAULT_BASEMAP];
    const spec = rasterSpecFor(basemap);
    // The sea chart waits for the navigation warning. The dark map is not a chart.
    const wantsGl = conf.kind === "gl" && (!conf.notForNavigation || enabled);
    applyRasterLayer(map, tiles, spec);
    setNauticalActive(false);
    onGlMap(null);
    if (!wantsGl) return undefined;

    let cancelled = false;
    let chartLayer = null;
    let seamarks = null;
    let glMap = null;
    const removeChart = () => {
      let credit = "";
      try {
        credit = chartLayer?.getAttribution?.() || "";
      } catch {
        credit = "";
      }
      if (credit) map.attributionControl?.removeAttribution?.(credit);
      glMap?.off("error", onChartError);
      chartLayer?.remove();
      chartLayer = null;
      glMap = null;
    };
    const showSeamarks = (error) => {
      if (cancelled) return;
      console.warn("[sea chart] Open Waters unavailable; showing OpenSeaMap", error);
      removeChart();
      seamarks ??= L.tileLayer(OPEN_SEA_MAP.url, {
        ...OPEN_SEA_MAP.options,
        pane: "basemap-gl",
        noWrap: true,
      }).addTo(map);
      onGlMap(null);
    };
    const showDarkRaster = (error) => {
      if (cancelled) return;
      console.warn("[dark map] vector style unavailable; showing the Esri dark canvas", error);
      removeChart();
      applyRasterLayer(map, tiles, spec);
      setNauticalActive(false);
      onGlMap(null);
    };
    function onChartError(event) {
      const error = event?.error || event;
      if (!isWebGlFailure(error)) return;
      setNauticalActive(false);
      if (conf.notForNavigation) showSeamarks(error);
      else showDarkRaster(error);
    }
    function mountGl(style, attribution) {
      if (cancelled) return;
      removeChart();
      const layer = L.maplibreGL({
        style,
        pane: "basemap-gl",
        attributionControl: { customAttribution: attribution },
      });
      // WebGL can throw after the plugin appends its container but before it creates a map.
      const onRemove = layer.onRemove.bind(layer);
      layer.onRemove = (owner) => {
        if (layer.getMaplibreMap()) onRemove(owner);
        else layer.getContainer()?.remove();
      };
      chartLayer = layer;
      layer.addTo(map);
      glMap = layer.getMaplibreMap();
      glMap.on("error", onChartError);
      if (conf.notForNavigation) {
        setNauticalActive(true);
        onGlMap(glMap);
        return;
      }
      // The vector style is what's on screen. Don't also credit the hidden Esri underlay.
      applyRasterLayer(map, tiles, { ...spec, attribution: "" });
      setNauticalActive(false);
      onGlMap(null);
    }
    function failStyle(error) {
      if (cancelled) return;
      if (conf.notForNavigation) {
        showSeamarks(error);
        return;
      }
      if (isWebGlFailure(error) || !conf.fallbackStyleUrl) {
        showDarkRaster(error);
        return;
      }
      loadMapStyle(conf.fallbackStyleUrl)
        .then((style) => mountGl(style, conf.fallbackAttribution || conf.attribution))
        .catch(showDarkRaster);
    }

    const transform = conf.notForNavigation ? configureSeaStyle : undefined;
    Promise.all([loadGl(), loadMapStyle(conf.styleUrl, transform)])
      .then(([, style]) => {
        try {
          mountGl(style, conf.attribution);
        } catch (error) {
          failStyle(error);
        }
      })
      .catch(failStyle);

    return () => {
      cancelled = true;
      removeChart();
      seamarks?.remove();
    };
  }, [mapObj, tileRef, basemap, enabled, onGlMap]);

  return nauticalActive;
}
