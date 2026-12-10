import { useEffect, useRef } from "react";
import L from "leaflet";
import { publishedText } from "../certifiedFieldsShared";
import { organizationKey } from "../../lib/organizationKey";
import { circleOpts, POPUP_OPTS } from "./points";
import { projectPopupHtml } from "./projectPopup";

/**
 * Projects layer: filtered canvas dots, no cap and no clustering.
 */
export default function useProjectsLayer({
  mapObj,
  clusterRef,
  zoomingRef,
  pendingRef,
  markersById,
  projects,
  funderFilter,
  categoryFilter,
  searchQuery,
  colorOf,
  tRef,
  lang = "en",
}) {
  const sigRef = useRef("");

  useEffect(() => {
    const cluster = clusterRef.current;
    const map = mapObj.current;
    if (!cluster || !map) return;
    const q = (searchQuery || "").toLowerCase();
    const wantedFunder = organizationKey(funderFilter);
    const features = (projects.features || []).filter(
      (f) =>
        (funderFilter === "All" ||
          (wantedFunder !== "" &&
            organizationKey(publishedText(f.properties, "funder", lang)) === wantedFunder)) &&
        (categoryFilter === "All" || f.properties.category_group === categoryFilter) &&
        (!q ||
          `${f.properties.title} ${f.properties.description} ${f.properties.funder} ${f.properties.location || ""}`
            .toLowerCase()
            .includes(q)),
    );
    const sig = `${features.length}|${funderFilter}|${categoryFilter}|${q}|${features.map((f) => f.properties.id).join(",")}`;
    if (sig === sigRef.current) return;
    sigRef.current = sig;

    const apply = () => {
      map.closePopup();
      cluster.clearLayers();
      if (markersById?.current) markersById.current.clear();
      const renderer = cluster._biRenderer;
      const zoom = map.getZoom();
      const markers = features.map((f) => {
        const [lon, lat] = f.geometry.coordinates;
        const p = f.properties;
        const col = colorOf(p.category_group);
        const marker = L.circleMarker([lat, lon], {
          ...circleOpts(col, { zoom, renderer, weight: 0.75, fillOpacity: 0.95 }),
          color: "#24364a",
        });
        marker.bindPopup(() => projectPopupHtml(p, tRef.current, col), POPUP_OPTS);
        if (markersById?.current && p.id) markersById.current.set(p.id, marker);
        return marker;
      });
      cluster.addLayers(markers);
    };

    if (zoomingRef.current) {
      pendingRef.current = apply;
    } else {
      apply();
    }
  }, [projects, funderFilter, categoryFilter, searchQuery, lang]); // eslint-disable-line
}
