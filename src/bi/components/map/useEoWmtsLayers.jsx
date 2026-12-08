import { useEffect, useRef } from "react";
import L from "leaflet";
import { buildEoWmtsCatalog, TRANSPARENT_1X1_PNG } from "../../../lib/cmems-gibs-catalog";

export function useEoWmtsLayers(map, activeLayerIds = [], dateUtc) {
  const layersRef = useRef(new Map());

  useEffect(() => {
    if (!map) return undefined;
    const catalog = buildEoWmtsCatalog(dateUtc);
    const wanted = new Set(Array.isArray(activeLayerIds) ? activeLayerIds : []);

    for (const [id, tileLayer] of layersRef.current.entries()) {
      if (!wanted.has(id)) {
        try {
          map.removeLayer(tileLayer);
        } catch {
          // Layer may have been removed; ignore
        }
        layersRef.current.delete(id);
      }
    }

    for (const spec of catalog) {
      if (!wanted.has(spec.id) || layersRef.current.has(spec.id)) continue;
      const layer = L.tileLayer(spec.urlTemplate, {
        maxNativeZoom: spec.maxNativeZoom,
        maxZoom: spec.maxZoom,
        opacity: spec.opacity,
        attribution: spec.attribution,
        errorTileUrl: TRANSPARENT_1X1_PNG,
        updateWhenZooming: false,
        keepBuffer: 4,
      });
      layer.addTo(map);
      layersRef.current.set(spec.id, layer);
    }

    return () => {
      for (const tileLayer of layersRef.current.values()) {
        try {
          map.removeLayer(tileLayer);
        } catch {
          // Layer may have been removed; ignore
        }
      }
      layersRef.current.clear();
    };
  }, [map, JSON.stringify(activeLayerIds), dateUtc]);
}
