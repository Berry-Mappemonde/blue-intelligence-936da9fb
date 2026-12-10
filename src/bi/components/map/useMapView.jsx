import { useEffect } from "react";
import { mapViewKey } from "../../lib/mapView";

/**
 * Send the visible bounds and zoom up on `moveend` only, debounced, so a
 * fly-to or a burst of wheel zooms costs one update, never one per frame.
 */
export default function useMapView(mapObj, onMapView, delayMs = 150) {
  useEffect(() => {
    const map = mapObj.current;
    if (!map || !onMapView) return undefined;
    let timer = null;
    const send = () => {
      const key = mapViewKey(map);
      if (key) onMapView(key);
    };
    const onMoveEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(send, delayMs);
    };
    send();
    map.on("moveend", onMoveEnd);
    return () => {
      clearTimeout(timer);
      map.off("moveend", onMoveEnd);
    };
  }, [mapObj, onMapView, delayMs]);
}
