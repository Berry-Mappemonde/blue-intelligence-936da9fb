import { useEffect, useRef } from "react";
import L from "leaflet";
import api from "../../api";
import { POPUP_OPTS } from "./points";
import { cycloneLatLngCopies, groupCycloneFeatures } from "./cycloneTracks";

const COLOR = "#2dd4bf";

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function roseSvg(p) {
  const ml = Number(p.wind_direction_from_deg) || 0;
  const kn = Number(p.wind_speed_knots) || 0;
  const calm = Number(p.calm_pct) || 0;
  const gale = Number(p.gale_pct) || 0;
  const centre = gale >= 8 ? "#ef4444" : calm >= 20 ? "#38bdf8" : COLOR;
  const petals = (p.directions_from || []).map((d) => {
    const rad = ((Number(d.dir_deg) || 0) * Math.PI) / 180;
    const len = Math.max(4, Math.min(14, (Number(d.pct) || 0) * 0.28));
    const x2 = 16 + Math.sin(rad) * len;
    const y2 = 16 - Math.cos(rad) * len;
    return `<line x1="16" y1="16" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${COLOR}" stroke-width="1.4" stroke-opacity="0.85" />`;
  });
  if (!petals.length) {
    const len = Math.max(6, Math.min(18, kn));
    const rad = (ml * Math.PI) / 180;
    const x2 = 16 + Math.sin(rad) * len;
    const y2 = 16 - Math.cos(rad) * len;
    petals.push(
      `<line x1="16" y1="16" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${COLOR}" stroke-width="1.6" />`,
    );
  }
  return `<svg width="32" height="32" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    ${petals.join("")}
    <circle cx="16" cy="16" r="3.2" fill="${centre}" />
  </svg>`;
}

/** Shaft length in SVG units. The head stays put; a faster current grows the tail. */
export function currentShaft(speedKnots) {
  const speed = Number.isFinite(Number(speedKnots)) ? Number(speedKnots) : 0;
  return Math.max(8, Math.min(16, 6 + speed * 5));
}

function currentIcon(p) {
  const to = Number(p.direction_to_deg);
  const kn = Number(p.speed_knots);
  const deg = Number.isFinite(to) ? to : 0;
  const width = 28;
  const headBase = 12;
  const tail = headBase + currentShaft(kn);
  const height = Math.ceil(tail + 4);
  const html = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:block;transform:rotate(${deg}deg);overflow:visible" aria-hidden="true"><line x1="14" y1="${headBase}" x2="14" y2="${tail}" stroke="#f8fafc" stroke-width="4" stroke-linecap="round"/><line x1="14" y1="${headBase}" x2="14" y2="${tail}" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/><polygon points="14,3 19.5,${headBase} 8.5,${headBase}" fill="${COLOR}" stroke="#0f172a" stroke-width="1" stroke-linejoin="round"/></svg>`;
  return L.divIcon({
    className: "bi-climo-arrow",
    html,
    iconSize: [width, height],
    iconAnchor: [width / 2, height / 2],
  });
}

/**
 * Radius of one swell disk. The atlas is spaced 4°. At world zoom that cell
 * is about 11 px, so a 3.5 px disk disappears into the sea chart. A radius
 * of at least 6 px lets neighbouring disks meet and the Hs colour read as a field.
 */
export function swellRadius(zoom) {
  const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 2;
  const cellPx = (4 * 256 * 2 ** z) / 360;
  return Math.max(6, Math.min(11, cellPx * 0.46));
}

function swellMarkerOptions(properties, zoom) {
  const raw = properties?.hs_m;
  if (raw == null || raw === "") return null;
  const hs = Number(raw);
  if (!Number.isFinite(hs)) return null;
  const fill = waveColor(hs, properties?.stat);
  return {
    pane: "climatology-raster",
    radius: swellRadius(zoom),
    color: "#f8fafc",
    weight: 1,
    opacity: 0.95,
    fillColor: fill,
    fillOpacity: 0.92,
    interactive: false,
  };
}

export function waveColor(hs, stat) {
  if (stat === "p90") {
    if (hs >= 4) return "#7f1d1d";
    if (hs >= 2.5) return "#b45309";
    return "#0f766e";
  }
  if (hs >= 3) return "#155e75";
  if (hs >= 1.5) return "#0d9488";
  return "#5eead4";
}

function popupHtml(kind, p, t) {
  const rows = [];
  if (kind === "wind") {
    if (p.stat === "average" || !p.directions_from?.length) {
      rows.push(
        `${esc(t("climoAverage"))}: ${esc(p.vector_mean_knots ?? p.wind_speed_knots)} kn / ${esc(p.vector_mean_from_deg ?? p.wind_direction_from_deg)}°`,
      );
      rows.push(esc(t("climoWindAverageHint")));
    } else {
      rows.push(
        `${esc(t("climoMostLikely"))}: ${esc(p.wind_speed_knots)} kn / ${esc(p.wind_direction_from_deg)}°`,
      );
      rows.push(
        `${esc(t("climoAverage"))}: ${esc(p.vector_mean_knots)} kn / ${esc(p.vector_mean_from_deg)}°`,
      );
      rows.push(`calm ${esc(p.calm_pct)}% · gale ${esc(p.gale_pct)}% · n=${esc(p.sample_count)}`);
    }
  } else if (kind === "wave") {
    rows.push(`Hs ${esc(p.stat)}: ${esc(p.hs_m)} m`);
    if (p.period_s != null) rows.push(`T ${esc(p.period_s)} s`);
    if (p.dir_deg != null) rows.push(`dir ${esc(p.dir_deg)}°`);
    if (p.stat === "p50") rows.push(esc(t("climoWaveP50Hint")));
    if (p.stat === "p90") rows.push(esc(t("climoWaveP90Hint")));
    if (p.stat === "mean") rows.push(esc(t("climoWaveMeanHint")));
  } else if (kind === "current") {
    rows.push(`${esc(p.speed_knots)} kn → ${esc(p.direction_to_deg)}°`);
    if (p.below_threshold) rows.push("below_threshold");
  } else if (kind === "cyclones") {
    rows.push(`${esc(p.name || p.sid)} · ${esc(p.season)} · ${esc(p.basin)}`);
    rows.push(`max ${esc(p.max_wind_kn)} kn · ${esc(p.wind_source || "")}`);
  }
  return `<div style="min-width:200px;max-width:280px;" data-testid="climatology-popup">
    <div style="font-weight:700;color:#fff;font-size:12px;">${esc(t("modeClimatologyFull"))}</div>
    <div style="font-size:10px;color:${COLOR};margin:4px 0;">${esc(t("climoMonth"))} ${esc(p.month)}</div>
    ${rows.map((r) => `<div style="font-size:11px;color:#e2e8f0;margin-top:3px;">${r}</div>`).join("")}
    <div style="font-size:10px;color:#94a3b8;margin-top:8px;">${esc(t("climoDisclaimer"))}</div>
  </div>`;
}

/**
 * 7th-mode layers only. pointer-events none on the panes:
 * a map click queries /point (not an overlay on other modes).
 */
export default function useClimatologyLayer({
  mapObj,
  mode,
  month,
  filters,
  waveStat,
  tRef,
  onPoint,
  onCoverage,
  reloadKey = 0,
}) {
  const layersRef = useRef({ wind: null, wave: null, current: null, cyclones: null });
  const clickRef = useRef(null);

  useEffect(() => {
    const map = mapObj.current;
    if (!map) return undefined;
    const on = mode === "climatology";
    Object.values(layersRef.current).forEach((lyr) => {
      if (lyr && map.hasLayer(lyr)) map.removeLayer(lyr);
    });
    if (!on) {
      if (onCoverage) onCoverage({ wind: "off", wave: "off", current: "off", cyclones: "off" });
      return undefined;
    }

    let cancelled = false;
    let drawnWaveStat = waveStat;
    const waveMarkers = [];
    const popupOpts = { ...POPUP_OPTS, maxWidth: 300 };
    const onZoomEnd = () => {
      const radius = swellRadius(map.getZoom());
      waveMarkers.forEach((marker) => {
        if (typeof marker.setRadius === "function") marker.setRadius(radius);
      });
    };
    map.on("zoomend", onZoomEnd);

    const loadSafe = (name, fn) =>
      fn().catch((err) => {
        console.error(`[climatology] ${name} layer failed`, err);
        return "error";
      });

    const loadWind = async () => {
      const { data } = await api.get("/climatology/wind.geojson", {
        params: { month, spacing_deg: 4 },
      });
      if (cancelled) return 0;
      const group = L.layerGroup();
      let drawn = 0;
      (data.features || []).forEach((f) => {
        const [lon, lat] = f.geometry?.coordinates || [];
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const p = f.properties || {};
        const icon = L.divIcon({
          className: "bi-climo-rose",
          html: roseSvg(p),
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        const m = L.marker([lat, lon], { icon, pane: "climatology-vector", interactive: false });
        m.bindPopup(() => popupHtml("wind", p, tRef.current), popupOpts);
        group.addLayer(m);
        drawn += 1;
      });
      layersRef.current.wind = group;
      group.addTo(map);
      return drawn;
    };

    const loadWave = async () => {
      const fetchWave = (stat) =>
        api.get("/climatology/wave.geojson", {
          params: { month, stat, spacing_deg: 4 },
        });
      let { data } = await fetchWave(waveStat);
      drawnWaveStat = waveStat;
      // A p50/p90 month has no hs_mean — a leftover "mean"
      // request paints nothing. Retry P90 so Hs is visible before meta flips.
      if (!(data.features || []).length && waveStat === "mean") {
        ({ data } = await fetchWave("p90"));
        drawnWaveStat = "p90";
      }
      if (cancelled) return 0;
      const group = L.layerGroup();
      const zoom = typeof map.getZoom === "function" ? map.getZoom() : 2;
      let drawn = 0;
      (data.features || []).forEach((f) => {
        const [lon, lat] = f.geometry?.coordinates || [];
        const p = f.properties || {};
        const options = swellMarkerOptions(p, zoom);
        if (!options || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const c = L.circleMarker([lat, lon], options);
        c.bindPopup(() => popupHtml("wave", p, tRef.current), popupOpts);
        waveMarkers.push(c);
        group.addLayer(c);
        drawn += 1;
      });
      layersRef.current.wave = group;
      group.addTo(map);
      return drawn;
    };

    const loadCurrent = async () => {
      const { data } = await api.get("/climatology/current.geojson", {
        params: { month, spacing_deg: 4 },
      });
      if (cancelled) return 0;
      const group = L.layerGroup();
      let drawn = 0;
      (data.features || []).forEach((f) => {
        const [lon, lat] = f.geometry?.coordinates || [];
        const p = f.properties || {};
        if (p.below_threshold) return;
        if (p.speed_knots == null || p.speed_knots === "") return;
        if (p.direction_to_deg == null || p.direction_to_deg === "") return;
        if (!Number.isFinite(Number(p.speed_knots)) || !Number.isFinite(Number(p.direction_to_deg)))
          return;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const m = L.marker([lat, lon], {
          icon: currentIcon(p),
          pane: "climatology-vector",
          interactive: false,
        });
        m.bindPopup(() => popupHtml("current", p, tRef.current), popupOpts);
        group.addLayer(m);
        drawn += 1;
      });
      layersRef.current.current = group;
      group.addTo(map);
      return drawn;
    };

    const loadCyclones = async () => {
      const { data } = await api.get("/climatology/cyclones.geojson", { params: { month } });
      if (cancelled) return 0;
      const group = L.layerGroup();
      let drawn = 0;
      groupCycloneFeatures(data.features || []).forEach((storm) => {
        const copies = cycloneLatLngCopies(storm.coords);
        const p = storm.properties || {};
        copies.forEach((latlngs) => {
          if (latlngs.length < 2) return;
          const line = L.polyline(latlngs, {
            pane: "climatology-vector",
            color: p.color || COLOR,
            weight: 1.6,
            opacity: 0.75,
            interactive: false,
          });
          line.bindPopup(() => popupHtml("cyclones", p, tRef.current), popupOpts);
          group.addLayer(line);
          drawn += 1;
        });
      });
      layersRef.current.cyclones = group;
      group.addTo(map);
      return drawn;
    };

    const load = async () => {
      const status = { wind: "off", wave: "off", current: "off", cyclones: "off" };
      const settle = (key, job) =>
        loadSafe(key, job).then((result) => {
          if (cancelled) return;
          status[key] = result === "error" ? "error" : result > 0 ? "drawn" : "empty";
          if (key === "wave") status.waveDrawn = drawnWaveStat;
          if (onCoverage) onCoverage({ ...status });
        });
      const jobs = [];
      if (filters && filters.wind) jobs.push(settle("wind", loadWind));
      if (filters && filters.wave) jobs.push(settle("wave", loadWave));
      if (filters && filters.current) jobs.push(settle("current", loadCurrent));
      if (filters && filters.cyclones) jobs.push(settle("cyclones", loadCyclones));
      await Promise.all(jobs);
      if (!cancelled && onCoverage) onCoverage(status);
    };
    load();

    const onClick = (ev) => {
      const { lat, lng } = ev.latlng || {};
      if (lat == null) return;
      api
        .get("/climatology/point", { params: { lat, lon: lng, month } })
        .then(({ data }) => {
          if (onPoint) onPoint(data);
          const html = `<div data-testid="climatology-map-popup" style="min-width:210px;">
            <div style="font-weight:700;color:#fff;">${esc(tRef.current("modeClimatologyFull"))}</div>
            <div style="font-family:monospace;font-size:9px;color:${COLOR};margin:4px 0;">kind: ${esc(data.kind)} · month ${esc(data.month)}</div>
            <div style="font-size:11px;color:#e2e8f0;">${esc(data.coordinates?.cell_selection)}</div>
            <div style="font-size:10px;color:#fde68a;margin-top:8px;">${esc(tRef.current("climoDisclaimer"))}</div>
          </div>`;
          L.popup({ ...popupOpts, className: "bi-climatology-popup" })
            .setLatLng(ev.latlng)
            .setContent(html)
            .openOn(map);
        })
        .catch(() => {
          if (onPoint) onPoint({ error: true });
        });
    };
    clickRef.current = onClick;
    map.on("click", onClick);

    return () => {
      cancelled = true;
      map.off("zoomend", onZoomEnd);
      map.off("click", onClick);
      Object.values(layersRef.current).forEach((lyr) => {
        if (lyr && map.hasLayer(lyr)) map.removeLayer(lyr);
      });
      layersRef.current = { wind: null, wave: null, current: null, cyclones: null };
    };
  }, [mapObj, mode, month, filters, waveStat, tRef, onPoint, onCoverage, reloadKey]);
}
