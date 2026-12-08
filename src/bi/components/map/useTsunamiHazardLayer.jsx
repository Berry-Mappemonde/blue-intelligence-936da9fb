import { useEffect } from "react";
import L from "leaflet";
import { boxQuery, coverageBox, insideBox } from "@/lib/tsunami-coverage";
import { labelValidity } from "@/lib/ncei-tsunami";
import { inNeamthm18 } from "@/lib/tsunami-live";
import { sampleDepth } from "@/lib/tsunami-physics";
import { slab2DepthContours } from "@/lib/slab2-contours";
import { loadGridsOnce, loadSidecarsOnce } from "../../tsunamiAssets";

export const TSUNAMI_LAYER_ATTRIBUTION =
  "USGS Slab2 (doi:10.5066/F7PV6JNV) · NOAA NCEI/WDS (doi:10.7289/V5PN93H7) · USGS ComCat · NOAA NDBC DART · NEAMTHM18 (INGV, CC BY 4.0)";
const SONAR = "var(--bi-hazard-sonar)",
  ALERT = "var(--bi-hazard-alert)",
  AMBER = "var(--bi-hazard-amber)";
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const select = (kind, id) =>
  window.dispatchEvent(new CustomEvent("bi:tsunami-select", { detail: { kind, id } }));
const note = (t, text) =>
  `<p style="font-size:10px;color:#64748b;margin:6px 0 0">${esc(text)}<br/>${esc(t("tsunamiSelectHint"))}</p>`;

/** Slab2 depth contours, NCEI tsunami events and USGS M≥6 events inside the regional coverage. */
export default function useTsunamiHazardLayer({ mapObj, enabled, tRef }) {
  useEffect(() => {
    const map = mapObj.current;
    if (!map || !enabled) return undefined;
    const t = (k) => tRef.current?.(k) ?? k;
    const group = L.layerGroup().addTo(map),
      controller = new AbortController();
    let live = true,
      cover = null,
      etopo = null;
    map.attributionControl?.addAttribution(TSUNAMI_LAYER_ATTRIBUTION);
    const json = (url) =>
      fetch(url, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    loadSidecarsOnce()
      .then(async (side) => {
        if (!live) return;
        cover = coverageBox(side.slab2, side.etopo);
        if (!cover) return;
        const q = boxQuery(cover);
        loadGridsOnce()
          .then(({ slab2, etopo: grid }) => {
            if (!live) return;
            etopo = grid;
            for (const { levelKm, segments } of slab2DepthContours(slab2)) {
              if (!segments.length) continue;
              L.polyline(
                segments.map((seg) => seg.map((v) => [v.lat, v.lon])),
                { color: SONAR, weight: 1.25, opacity: 0.8, bubblingMouseEvents: false },
              )
                .bindPopup(
                  `<strong>${esc(t("tsunamiSlab2Depth"))} ${levelKm} km</strong><p style="font-size:10px;color:#64748b;margin:6px 0 0">USGS Slab2 (doi:10.5066/F7PV6JNV)</p>`,
                )
                .addTo(group);
            }
          })
          .catch(() => {});
        const [ncei, usgs] = await Promise.all([
          json(`/api/ncei-tsunamis?${q}`),
          json(`/api/usgs-quakes-hazard?${q}&minMag=6&start=1900-01-01`),
        ]);
        if (!live) return;
        for (const e of ncei?.events ?? []) {
          if (e.latitude == null || e.longitude == null) continue;
          const h = e.maxWaterHeight,
            m = L.circleMarker(
              [e.latitude, e.longitude],
              h != null
                ? {
                    radius: 3 + 3 * Math.sqrt(h),
                    color: ALERT,
                    weight: 1,
                    fillColor: ALERT,
                    fillOpacity: 0.45,
                    bubblingMouseEvents: false,
                  }
                : {
                    radius: 4,
                    color: ALERT,
                    weight: 1.5,
                    fillOpacity: 0,
                    bubblingMouseEvents: false,
                  },
            );
          m.bindPopup(
            `<strong>${esc(e.year ?? "")} · ${esc(e.locationName ?? e.id)}</strong><div style="font-size:11px;color:#94a3b8">${esc(t("tsunamiMaxWaterHeight"))}: ${h != null ? `${esc(h)} m` : esc(t("tsunamiHeightNotReported"))} · ${esc(t("tsunamiValidity"))} ${esc(e.eventValidity)} (${esc(labelValidity(e.eventValidity))})${e.eqMagnitude != null ? ` · M${esc(e.eqMagnitude)}` : ""}</div>${note(t, ncei.attribution)}`,
          );
          m.on("click", () => select("ncei", e.id));
          group.addLayer(m);
        }
        for (const e of usgs?.events ?? []) {
          const size = Math.round(6 + (e.mag - 6) * 5);
          const m = L.marker([e.lat, e.lon], {
            bubblingMouseEvents: false,
            icon: L.divIcon({
              className: "",
              iconSize: [size, size],
              html: `<div style="width:${size}px;height:${size}px;transform:rotate(45deg);border:1px solid ${AMBER};background:color-mix(in srgb, ${AMBER} 35%, transparent)"></div>`,
            }),
          });
          m.bindPopup(
            `<strong>M${esc(e.mag)} · ${esc(e.time.slice(0, 10))}</strong><div style="font-size:11px;color:#94a3b8">${esc(e.id)} · ${esc(e.depthKm)} km</div>${note(t, usgs.attribution)}`,
          );
          m.on("click", () => select("usgs", e.id));
          group.addLayer(m);
        }
      })
      .catch(() => {});
    const onClick = (ev) => {
      const { lat, lng } = ev.latlng;
      if (cover && etopo && insideBox(cover, lat, lng) && sampleDepth(etopo, lat, lng) != null)
        window.dispatchEvent(new CustomEvent("bi:tsunami-whatif", { detail: { lat, lon: lng } }));
    };
    map.on("click", onClick);
    // DART buoys (nearest 5 to the viewport centre) and the nearest NEAMTHM18 POI, refreshed on move.
    const live2 = L.layerGroup().addTo(map);
    let timer = null,
      lastKey = "";
    const refresh = async () => {
      const c = map.getCenter(),
        lat = Math.round(c.lat * 10) / 10,
        lon = Math.round((((c.lng + 540) % 360) - 180) * 10) / 10,
        key = `${lat},${lon}`;
      if (key === lastKey) return;
      lastKey = key;
      const [dart, neam] = await Promise.all([
        json(`/api/dart-buoys?lat=${lat}&lon=${lon}&n=5`),
        inNeamthm18(lat, lon) ? json(`/api/neamthm18?lat=${lat}&lon=${lon}`) : null,
      ]);
      if (!live) return;
      live2.clearLayers();
      for (const b of dart?.stations ?? []) {
        const ev = b.mode === "event",
          color = ev ? AMBER : SONAR;
        const m = L.marker([b.lat, b.lon], {
          icon: L.divIcon({
            className: "",
            iconSize: [12, 11],
            html: `<div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:11px solid ${color};${ev ? "filter:drop-shadow(0 0 3px #fbbf24)" : ""}"></div>`,
          }),
        });
        const latest = b.latest
          ? `${esc(b.latest.heightM)} m · ${esc(b.latest.time)} · ${esc(b.mode)}${b.stale ? " · stale" : ""}`
          : esc(b.status);
        m.bindPopup(
          `<strong>DART ${esc(b.id)}</strong><div style="font-size:11px;color:#94a3b8">${esc(b.name)}<br/>${latest}</div><p style="font-size:10px;margin:6px 0 0"><a href="${esc(b.page)}" target="_blank" rel="noreferrer">NDBC station page</a> · ${esc(dart.attribution)}</p>`,
        );
        live2.addLayer(m);
      }
      const poi = neam?.poi;
      if (poi)
        live2.addLayer(
          L.circleMarker([poi.lat, poi.lon], {
            radius: 6,
            color: "var(--bi-hazard-green)",
            weight: 2,
            fillOpacity: 0.2,
            bubblingMouseEvents: false,
          }).bindPopup(
            `<strong>NEAMTHM18 ${esc(poi.poi)}</strong><div style="font-size:11px;color:#94a3b8">${poi.table.map((r) => `${r.arpYears} yr: ${r.meanM ?? "—"} m`).join("<br/>")}</div><p style="font-size:10px;margin:6px 0 0"><a href="${esc(poi.hcLink)}" target="_blank" rel="noreferrer">Hazard curves</a> · ${esc(neam.attribution)}</p>`,
          ),
        );
    };
    const onMove = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 500);
    };
    refresh();
    map.on("moveend", onMove);
    return () => {
      clearTimeout(timer);
      map.off("moveend", onMove);
      map.removeLayer(live2);
      live = false;
      controller.abort();
      map.off("click", onClick);
      map.removeLayer(group);
      map.attributionControl?.removeAttribution(TSUNAMI_LAYER_ATTRIBUTION);
    };
  }, [mapObj, enabled, tRef]);
}
