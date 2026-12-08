import { useEffect } from "react";

export default function useMarinaViewport(mapObj, onViewport) {
  useEffect(() => {
    const map = mapObj.current;
    if (!map || !onViewport) return undefined;
    const update = () => {
      const b = map.getBounds();
      const wrap = (n) => Math.max(-180, Math.min(180, n));
      onViewport(
        [
          wrap(b.getWest()),
          Math.max(-90, b.getSouth()),
          wrap(b.getEast()),
          Math.min(90, b.getNorth()),
        ]
          .map((n) => n.toFixed(3))
          .join(","),
      );
    };
    update();
    map.on("moveend", update);
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => {
      map.off("moveend", update);
      observer.disconnect();
    };
  }, [mapObj, onViewport]);
}
