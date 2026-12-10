import { useEffect, useRef } from "react";
import L from "leaflet";
import { publishedText } from "../certifiedFieldsShared";
import { organizationKey } from "../../lib/organizationKey";
import { circleOpts, POPUP_OPTS } from "./points";
import {
  resolveProjectPhotoUrl,
  fetchProjectPhotoUrl,
  clearProjectPhotoCache,
} from "../../lib/projectPhoto";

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
  // Track in-flight photo fetches per projectId for cleanup
  const fetchControllersRef = useRef(new Map());
  // Cache of resolved photo URLs to avoid re-fetching
  const photoCacheRef = useRef(new Map());

  // Clear fetch cache when language changes (popups will re-render)
  useEffect(() => {
    clearProjectPhotoCache();
    photoCacheRef.current.clear();
  }, [lang]);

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

        // Resolve photo URL from catalogue data first
        const photoUrl = resolveProjectPhotoUrl(f);
        const projectId = p.id;

        // Build initial popup content
        const buildPopupContent = (imgHtml) => {
          const t = tRef.current;
          const snapped = p.snapped
            ? `<span style="font-family:'JetBrains Mono',monospace;font-size:9px;color:#fbbf24;border:1px solid #fbbf2455;padding:1px 5px;border-radius:2px;margin-left:6px;">${t("snappedBadge")}</span>`
            : "";
          const cat = p.category_group
            ? `<span style="font-family:'JetBrains Mono',monospace;font-size:9px;color:${col};border:1px solid ${col}55;padding:1px 5px;border-radius:2px;">${t("cat_" + p.category_group)}</span>`
            : "";
          return `
          <div style="min-width:220px;max-width:270px;">
            ${imgHtml}
            <div style="font-family:'IBM Plex Sans',sans-serif;font-weight:700;font-size:13px;color:#fff;line-height:1.3;">${p.title}</div>
            <div style="font-family:'JetBrains Mono',monospace;font-size:10px;color:#c084fc;margin:4px 0;">${p.funder}${snapped}</div>
            <div style="margin:2px 0 6px;">${cat}</div>
            <div style="font-size:11px;color:#94a3b8;line-height:1.45;margin-bottom:6px;">${p.description || ""}</div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;">
              <a href="${p.url}" target="_blank" rel="noreferrer" style="font-size:11px;color:#00f0ff;font-weight:600;text-decoration:none;">${t("viewProject")} →</a>
              ${p.s_ocean != null ? `<span style="font-size:10px;color:#39ff14;">${t("oceanScore")} ${p.s_ocean}</span>` : ""}
            </div>
          </div>
        `;
        };

        const imgHtml = photoUrl
          ? `<img src="${photoUrl}" referrerpolicy="no-referrer" loading="lazy" alt="" style="width:100%;max-height:132px;object-fit:cover;border-radius:4px;margin-bottom:8px;display:block;" onerror="this.style.display='none'" />`
          : "";

        const popup = L.popup(POPUP_OPTS);
        popup.setContent(buildPopupContent(imgHtml));

        // If no photo in catalogue, try to fetch detail on popup open
        if (!photoUrl && projectId) {
          popup.on("open", () => {
            // Avoid duplicate fetches
            if (photoCacheRef.current.has(projectId) || fetchControllersRef.current.has(projectId))
              return;

            const controller = new AbortController();
            fetchControllersRef.current.set(projectId, controller);

            fetchProjectPhotoUrl(projectId, controller.signal)
              .then((fetchedUrl) => {
                fetchControllersRef.current.delete(projectId);
                if (!fetchedUrl) {
                  photoCacheRef.current.set(projectId, null);
                  return;
                }
                photoCacheRef.current.set(projectId, fetchedUrl);

                // Update popup content if still open
                if (map.getPopup() === popup) {
                  const newImgHtml = `<img src="${fetchedUrl}" referrerpolicy="no-referrer" loading="lazy" alt="" style="width:100%;max-height:132px;object-fit:cover;border-radius:4px;margin-bottom:8px;display:block;" onerror="this.style.display='none'" />`;
                  popup.setContent(buildPopupContent(newImgHtml));
                  // Trigger Leaflet to recalculate popup size/position
                  popup.update();
                }
              })
              .catch(() => {
                fetchControllersRef.current.delete(projectId);
                photoCacheRef.current.set(projectId, null);
              });
          });

          popup.on("close", () => {
            // Abort in-flight fetch when popup closes
            const controller = fetchControllersRef.current.get(projectId);
            if (controller) {
              controller.abort();
              fetchControllersRef.current.delete(projectId);
            }
          });
        }

        marker.bindPopup(popup);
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

    // Cleanup on effect re-run or unmount
    return () => {
      for (const controller of fetchControllersRef.current.values()) {
        controller.abort();
      }
      fetchControllersRef.current.clear();
    };
  }, [projects, funderFilter, categoryFilter, searchQuery, lang]); // eslint-disable-line
}
