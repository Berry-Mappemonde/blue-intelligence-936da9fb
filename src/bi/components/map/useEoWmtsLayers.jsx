import { useEffect, useRef } from "react";
import L from "leaflet";
import { buildEoWmtsCatalog, TRANSPARENT_1X1_PNG } from "../../../lib/cmems-gibs-catalog";

export function useEoWmtsLayers(map, activeLayerIds = [], dateUtc) {
  const layersRef = useRef(new Map());
  const key = JSON.stringify(activeLayerIds);

  useEffect(() => {
    const layers = layersRef.current;
    if (!map) return undefined;
    const parsed = JSON.parse(key);
    const catalog = buildEoWmtsCatalog(dateUtc);
    const wanted = new Set(Array.isArray(parsed) ? parsed : []);

    for (const [id, tileLayer] of layers.entries()) {
      if (!wanted.has(id)) {
        try {
          map.removeLayer(tileLayer);
        } catch {
          // Layer may have been removed; ignore
        }
        layers.delete(id);
      }
    }

    for (const spec of catalog) {
      if (!wanted.has(spec.id) || layers.has(spec.id)) continue;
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
      layers.set(spec.id, layer);
    }

    return () => {
      for (const tileLayer of layers.values()) {
        try {
          map.removeLayer(tileLayer);
        } catch {
          // Layer may have been removed; ignore
        }
      }
      layers.clear();
    };
  }, [map, key, dateUtc]);
}
