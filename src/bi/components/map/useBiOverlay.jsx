import { useEffect, useRef } from "react";
import L from "leaflet";

import { loadGl } from "./useNauticalBasemap";
import {
  absoluteOverlayUrl,
  checkPmtilesArchive,
  overlayPmtilesHref,
  overlayStyle,
  overlayUrlFromEnv,
} from "./overlaySpec";

/**
 * Weekly tippecanoe overlay — second GL context on the
 * `bi-overlay` pane (270), under the Leaflet route.
 */
/** Weekly GL overlay hides the 7th-mode atlas if left on. */
export function shouldShowBiOverlay({ overlayOn, nauticalAllowed, mode }) {
  return Boolean(overlayOn && nauticalAllowed && mode !== "climatology");
}

export default function useBiOverlay({ mapObj, enabled, url }) {
  const glRef = useRef(null);

  useEffect(() => {
    const map = mapObj.current;
    if (!map) return undefined;
    let cancelled = false;

    if (!enabled) {
      dropOverlay(map, glRef);
      return undefined;
    }

    const raw = url || overlayUrlFromEnv();
    const abs = absoluteOverlayUrl(raw);
    const href = overlayPmtilesHref(raw);

    checkPmtilesArchive(abs)
      .then((ok) => (ok ? loadGl().then(() => true) : false))
      .then((ok) => {
        if (!ok || cancelled || !mapObj.current) return;
        const m = mapObj.current;
        if (!glRef.current) {
          glRef.current = L.maplibreGL({
            style: overlayStyle(href),
            pane: "bi-overlay",
            attribution: "© Blue Intelligence — overlay hebdomadaire",
            // No background layer: an opaque GL clear hid Esri/Carto in every mode.
            canvasContextAttributes: { alpha: true },
          });
        }
        try {
          if (!m.hasLayer(glRef.current)) glRef.current.addTo(m);
        } catch (err) {
          console.error("[overlay BI] chargement impossible :", err);
          dropOverlay(m, glRef);
        }
      })
      .catch((err) => {
        console.error("[overlay BI] MapLibre indisponible :", err);
        dropOverlay(mapObj.current, glRef);
      });

    return () => {
      cancelled = true;
    };
  }, [mapObj, enabled, url]);
}

function dropOverlay(map, glRef) {
  if (!glRef.current) return;
  try {
    if (map && map.hasLayer(glRef.current)) map.removeLayer(glRef.current);
  } catch (_) {
    /* already destroyed */
  }
  glRef.current = null;
}
