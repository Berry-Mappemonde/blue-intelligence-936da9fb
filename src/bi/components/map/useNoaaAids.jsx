import { useEffect, useRef } from "react";
import L from "leaflet";
import api from "../../api";
import { circleOpts } from "./points";

const COLOR = "#fbbf24";

function parseBbox(map) {
  const b = map.getBounds();
  return [
    Math.max(-180, b.getWest()),
    Math.max(-85, b.getSouth()),
    Math.min(180, b.getEast()),
    Math.min(85, b.getNorth()),
  ]
    .map((n) => n.toFixed(4))
    .join(",");
}

/**
 * NOAA ENC Direct lights / buoys — US waters only (the backend filters).
 * An empty feature list is a view with nothing to draw. A failed read is not.
 */
export function isNoaaAidsViewEmpty(features) {
  if (!Array.isArray(features)) return false;
  return !features.some((feature) => feature?.geometry?.type === "Point");
}

export default function useNoaaAids({ mapObj, enabled, onEmpty }) {
  const groupRef = useRef(null);
  const timerRef = useRef(null);
  const lastKey = useRef("");
  const onEmptyRef = useRef(onEmpty);
  onEmptyRef.current = onEmpty;

  useEffect(() => {
    const map = mapObj.current;
    if (!map) return undefined;
    if (!groupRef.current) groupRef.current = L.layerGroup();
    const group = groupRef.current;

    if (!enabled) {
      if (map.hasLayer(group)) map.removeLayer(group);
      group.clearLayers();
      lastKey.current = "";
      onEmptyRef.current?.(false);
      return undefined;
    }
    if (!map.hasLayer(group)) group.addTo(map);

    const load = async () => {
      const bbox = parseBbox(map);
      if (bbox === lastKey.current) return;
      lastKey.current = bbox;
      onEmptyRef.current?.(false);
      try {
        const { data } = await api.get("/noaa/aids", { params: { bbox } });
        if (bbox !== lastKey.current) return;
        group.clearLayers();
        const features = data?.features;
        const zoom = map.getZoom();
        for (const f of features || []) {
          if (f.geometry?.type !== "Point") continue;
          const [lon, lat] = f.geometry.coordinates;
          const p = f.properties || {};
          const m = L.circleMarker([lat, lon], circleOpts(COLOR, { zoom, fillOpacity: 0.85 }));
          m.bindPopup(
            `<strong>${p.name || p.kind || "NOAA"}</strong>` +
              `<div style="font-size:11px;color:#94a3b8">${p.kind || ""} · ${p.service || ""}</div>` +
              `<p style="font-size:10px;color:#64748b;margin:6px 0 0">ENC Direct — not for navigation</p>`,
          );
          group.addLayer(m);
        }
        onEmptyRef.current?.(isNoaaAidsViewEmpty(features));
      } catch (_) {
        if (bbox !== lastKey.current) return;
        lastKey.current = "";
        onEmptyRef.current?.(false);
      }
    };

    const schedule = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (parseBbox(map) !== lastKey.current) onEmptyRef.current?.(false);
      timerRef.current = setTimeout(load, 420);
    };
    load();
    map.on("moveend", schedule);
    return () => {
      map.off("moveend", schedule);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [mapObj, enabled]);
}
