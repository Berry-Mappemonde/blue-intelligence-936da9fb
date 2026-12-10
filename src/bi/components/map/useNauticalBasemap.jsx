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

/** Test helper: forget cached style documents. */
export function resetMapStyleCache() {
  styleLoaders.clear();
}

/**
 * The dark map gives up on a vector style once this many of its tiles have
 * failed (MapLibre reports 401/403/429/5xx, not 404) and failures outnumber
 * the tiles that loaded. A refused key or a rate limit fails every tile; one
 * dropped tile on a busy network does not switch the map.
 */
export const DARK_TILE_ERROR_LIMIT = 3;
/** How many recent tile results the fallback looks at. */
export const DARK_TILE_WINDOW = 12;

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
    // The dark vector style is opaque: while it is mounted the Esri underlay is
    // taken off the map, so its tiles are not downloaded unseen and its credit
    // goes with it. It is put back whenever the raster is what is on screen.
    const restoreUnderlay = () => {
      applyRasterLayer(map, tiles, spec);
      if (!map.hasLayer(tiles) && map.getPane(tiles.options.pane || "tilePane")) {
        tiles.addTo(map);
      }
    };
    restoreUnderlay();
    setNauticalActive(false);
    onGlMap(null);
    if (!wantsGl) return undefined;

    let cancelled = false;
    let chartLayer = null;
    let seamarks = null;
    let glMap = null;
    let detachGl = null;
    const removeChart = () => {
      let credit = "";
      try {
        credit = chartLayer?.getAttribution?.() || "";
      } catch {
        credit = "";
      }
      if (credit) map.attributionControl?.removeAttribution?.(credit);
      detachGl?.();
      detachGl = null;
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
      console.warn("[dark map] vector styles unavailable; showing the Esri dark canvas", error);
      removeChart();
      restoreUnderlay();
      setNauticalActive(false);
      onGlMap(null);
    };
    function mountGl(style, attribution, onFail) {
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
      const gl = layer.getMaplibreMap();
      glMap = gl;
      // Recent tile outcomes only (true = failed), so a provider that starts
      // refusing mid-session still trips the fallback after many good tiles.
      const recentTiles = [];
      const noteTile = (failed) => {
        recentTiles.push(failed);
        if (recentTiles.length > DARK_TILE_WINDOW) recentTiles.shift();
      };
      const onError = (event) => {
        const error = event?.error || event;
        if (isWebGlFailure(error)) {
          setNauticalActive(false);
          onFail(error, true);
          return;
        }
        // Sprite and glyph errors carry no source: they leave the map usable.
        if (conf.notForNavigation || !(event?.sourceId || event?.tile)) return;
        noteTile(true);
        const tileErrors = recentTiles.filter(Boolean).length;
        if (tileErrors >= DARK_TILE_ERROR_LIMIT && tileErrors > recentTiles.length - tileErrors) {
          onFail(error || new Error("tiles failed"), false);
        }
      };
      const onData = (event) => {
        if (event?.tile) noteTile(false);
      };
      gl.on("error", onError);
      gl.on("sourcedata", onData);
      detachGl = () => {
        gl.off("error", onError);
        gl.off("sourcedata", onData);
      };
      if (conf.notForNavigation) {
        setNauticalActive(true);
        onGlMap(gl);
        return;
      }
      if (map.hasLayer(tiles)) map.removeLayer(tiles);
      setNauticalActive(false);
      onGlMap(null);
    }

    if (conf.notForNavigation) {
      // Sea chart: Open Waters, else OpenSeaMap seamarks over the light canvas.
      Promise.all([loadGl(), loadMapStyle(conf.styleUrl, configureSeaStyle)])
        .then(([, style]) => {
          try {
            mountGl(style, conf.attribution, showSeamarks);
          } catch (error) {
            showSeamarks(error);
          }
        })
        .catch(showSeamarks);
    } else {
      // Dark map: CARTO, then OpenFreeMap, then the Esri dark raster. A style
      // moves on when its style.json fails, when MapLibre cannot mount it, or
      // when its tiles fail (DARK_TILE_ERROR_LIMIT). WebGL failures skip
      // straight to the raster, since no other vector style can draw either.
      const chain = [{ url: conf.styleUrl, attribution: conf.attribution }];
      if (conf.fallbackStyleUrl) {
        chain.push({
          url: conf.fallbackStyleUrl,
          attribution: conf.fallbackAttribution || conf.attribution,
        });
      }
      const tryDark = (index, lastError) => {
        if (cancelled) return;
        if (index >= chain.length) {
          showDarkRaster(lastError);
          return;
        }
        const step = chain[index];
        let done = false;
        const onFail = (error, webGl) => {
          if (done || cancelled) return;
          done = true;
          if (webGl) {
            showDarkRaster(error);
            return;
          }
          console.warn(`[dark map] ${step.url} failed; trying the next basemap`, error);
          removeChart();
          tryDark(index + 1, error);
        };
        Promise.all([loadGl(), loadMapStyle(step.url)])
          .then(([, style]) => {
            try {
              mountGl(style, step.attribution, onFail);
            } catch (error) {
              onFail(error, isWebGlFailure(error));
            }
          })
          .catch((error) => onFail(error, false));
      };
      tryDark(0);
    }

    return () => {
      cancelled = true;
      removeChart();
      seamarks?.remove();
    };
  }, [mapObj, tileRef, basemap, enabled, onGlMap]);

  return nauticalActive;
}
