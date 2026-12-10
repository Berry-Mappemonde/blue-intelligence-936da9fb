import { useEffect, useRef } from "react";
import L from "leaflet";

import { loadGl } from "./useNauticalBasemap";
import {
  absoluteOverlayUrl,
  inspectPmtilesArchive,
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

/**
 * Why weekly places are missing.
 * `zoom` is the Leaflet zoom. maplibre-gl-leaflet draws at that zoom minus 1,
 * so a Leaflet zoom equal to the archive minimum still has no tiles.
 * Both sentences are published only while this layer is enabled. `null`
 * when the layer is off, or the archive can draw at this zoom.
 */
export function biOverlayNotice({ ok, minZoom, zoom, enabled }) {
  // Off (unticked, no nautical consent, or climatology): nothing to warn about.
  if (!enabled) return null;
  if (!ok) return "unavailable";
  if (!Number.isInteger(minZoom) || !Number.isFinite(zoom)) return null;
  if (Math.floor(zoom) - 1 < minZoom) return "zoom";
  return null;
}

export default function useBiOverlay({ mapObj, enabled, url, onNotice }) {
  const glRef = useRef(null);
  const archiveRef = useRef(null);
  const onNoticeRef = useRef(onNotice);
  onNoticeRef.current = onNotice;

  useEffect(() => {
    const map = mapObj.current;
    if (!map) return undefined;
    let cancelled = false;
    archiveRef.current = null;

    if (!enabled) dropOverlay(map, glRef);

    let abs;
    let href;
    try {
      const raw = url || overlayUrlFromEnv();
      abs = absoluteOverlayUrl(raw);
      href = overlayPmtilesHref(raw);
    } catch (err) {
      console.error("[overlay BI] chargement impossible :", err);
      onNoticeRef.current?.(enabled ? "unavailable" : null);
      dropOverlay(map, glRef);
      return undefined;
    }

    const publish = (archive) => {
      if (cancelled) return;
      onNoticeRef.current?.(
        biOverlayNotice({
          ok: archive.ok,
          minZoom: archive.minZoom,
          zoom: map.getZoom(),
          enabled,
        }),
      );
    };

    inspectPmtilesArchive(abs)
      .then((archive) => (archive.ok && enabled ? loadGl().then(() => archive) : archive))
      .then((archive) => {
        if (cancelled || !mapObj.current) return;
        archiveRef.current = archive;
        publish(archive);
        if (!archive.ok || !enabled) {
          dropOverlay(mapObj.current, glRef);
          return;
        }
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
          onNoticeRef.current?.("unavailable");
        }
      })
      .catch((err) => {
        console.error("[overlay BI] MapLibre indisponible :", err);
        dropOverlay(mapObj.current, glRef);
        if (!cancelled) onNoticeRef.current?.(enabled ? "unavailable" : null);
      });

    const onZoomEnd = () => {
      if (archiveRef.current) publish(archiveRef.current);
    };
    map.on("zoomend", onZoomEnd);

    return () => {
      cancelled = true;
      map.off("zoomend", onZoomEnd);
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
