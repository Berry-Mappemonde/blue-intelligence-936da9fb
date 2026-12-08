import { useEffect, useState } from "react";
import L from "leaflet";

import {
  BASEMAPS,
  DEFAULT_BASEMAP,
  FALLBACK_RASTER_BASEMAP,
  OPEN_SEA_MAP,
  configureSeaStyle,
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

let seaStyleLoader = null;
function loadSeaStyle(styleUrl) {
  if (!seaStyleLoader) {
    seaStyleLoader = fetch(styleUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`style ${r.status}`);
        return r.json();
      })
      .then(configureSeaStyle)
      .catch((err) => {
        seaStyleLoader = null;
        throw err;
      });
  }
  return seaStyleLoader;
}

function isWebGlFailure(err) {
  const msg = String(err?.message || err || "");
  return /WebGL|GPUInitialization|Failed to initialize/i.test(msg);
}

/** Switch between the raster basemap and the optional Open Waters chart. */
export default function useNauticalBasemap({ mapObj, tileRef, basemap, enabled, onGlMap }) {
  const [nauticalActive, setNauticalActive] = useState(false);

  useEffect(() => {
    const map = mapObj.current;
    const tiles = tileRef.current;
    if (!map || !tiles) return undefined;

    const conf = BASEMAPS[basemap] || BASEMAPS[DEFAULT_BASEMAP];
    const raster = conf.kind === "raster" ? conf : BASEMAPS[FALLBACK_RASTER_BASEMAP];
    tiles.setUrl(raster.url);
    setNauticalActive(false);
    onGlMap(null);
    if (conf.kind !== "gl" || !enabled) return undefined;

    let cancelled = false;
    let chartLayer = null;
    let seamarks = null;
    let glMap = null;
    const removeChart = () => {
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
    function onChartError(event) {
      const error = event?.error || event;
      if (isWebGlFailure(error)) {
        showSeamarks(error);
        setNauticalActive(false);
      }
    }

    Promise.all([loadGl(), loadSeaStyle(conf.styleUrl)])
      .then(([, style]) => {
        if (cancelled) return;
        const layer = L.maplibreGL({
          style,
          pane: "basemap-gl",
          attributionControl: { customAttribution: conf.attribution },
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
        setNauticalActive(true);
        onGlMap(glMap);
      })
      .catch(showSeamarks);

    return () => {
      cancelled = true;
      removeChart();
      seamarks?.remove();
    };
  }, [mapObj, tileRef, basemap, enabled, onGlMap]);

  return nauticalActive;
}
