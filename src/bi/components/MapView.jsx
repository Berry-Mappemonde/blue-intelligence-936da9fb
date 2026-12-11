import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";

import {
  FALLBACK_COLORS,
  ROUTE_CASING_COLOR,
  ROUTE_CASING_WEIGHT,
  ROUTE_MAIN_COLOR,
  ROUTE_MAIN_WEIGHT,
  ampStyle,
  zoneStyle,
} from "./map/constants";
import {
  DEFAULT_BASEMAP,
  MAP_MAX_ZOOM,
  RASTER_TILE_OPTIONS,
  canvasTone,
  rasterSpecFor,
} from "./map/basemaps";
import { createPanes } from "./map/layerOrder";
import { useEoWmtsLayers } from "./map/useEoWmtsLayers";
import { installAttributionDedupe } from "./map/attribution";
import { attachPopupDismissal } from "./map/popupDismiss";
import { zonePopupHtml } from "./map/zonePopup";
import useAmpLayer, { popupHtml as ampPopupHtml, ampPointToLayer } from "./map/useAmpLayer";
import useAnchoragesLayer from "./map/useAnchoragesLayer";
import useCapitaineriesLayer from "./map/useCapitaineriesLayer";
import useFormalitiesLayers from "./map/useFormalitiesLayers";
import useMarinasLayer from "./map/useMarinasLayer";
import useMarinaViewport from "./map/useMarinaViewport";
import useMapView from "./map/useMapView";
import { attachDepthOnPopup } from "./map/depthRow";
import useNauticalBasemap from "./map/useNauticalBasemap";
import useProjectsLayer from "./map/useProjectsLayer";
import useRouteLayer from "./map/useRouteLayer";
import useScienceLayer from "./map/useScienceLayer";
import useScienceWms, { ensureWmsPanes } from "./map/useScienceWms";
import useBiOverlay, { shouldShowBiOverlay } from "./map/useBiOverlay";
import useSafetyIsobath from "./map/useSafetyIsobath";
import useNoaaAids from "./map/useNoaaAids";
import useTsunamiHazardLayer from "./map/useTsunamiHazardLayer";
import useClimatologyLayer from "./map/useClimatologyLayer";
import { DEFAULT_SAFETY_M } from "./map/safetyIsobathSpec";
import { presetCameraBounds } from "@/lib/cbp-coverage";
import { projectFlyZoom } from "./map/flyZoom";

import { applyPenRadii, makePointGroup, POPUP_OPTS } from "./map/points";
import { DEFAULT_CLIMO_FILTERS } from "../lib/climoDefaults";
import { dataFitBounds } from "./map/dataFit";

const DATA_FIT_MAX_ZOOM = 9;

/**
 * MapView — persistent Leaflet map, canvas dots, no clustering.
 */
export default function MapView({
  mode = "projects",
  preset = "world",
  presetFitKey = 0,
  fitKind = null,
  fitData = null,
  fitReady = true,
  selectedPlace,
  onSelectPlace,
  ampData,
  expeditionRoute,
  onOpenStopover,
  selectedStop,
  stopFitKey,
  projects,
  marinas,
  capitaineries,
  flyToCapitainerie,
  science,
  flyToScience,
  scienceWms,
  eoLayerIds,
  eoDateUtc,
  overlayOn = true,
  nauticalAllowed = true,
  safetyM = DEFAULT_SAFETY_M,
  noaaAidsOn = false,
  tsunamiOn = false,
  scienceSourceFilter = "all",
  climoMonth = 1,
  climoFilters = DEFAULT_CLIMO_FILTERS,
  climoWaveStat = "mean",
  onClimoPoint,
  onClimoCoverage,
  climoReload = 0,
  onMarinaViewport,
  onMapView,
  ampLfpFilter = "All",
  anchorages,
  showAnchorages = true,
  poeZones,
  poePorts,
  selectedZone = null,
  lang = "en",
  route,
  onSelectZone,
  flyToMarina,
  flyToZone,
  flyToPoe,
  flyToAmp,
  flyToProject,
  fitRunBounds,
  ampRunId,
  onAmpSites,
  zoneFiche,
  funderFilter,
  searchQuery,
  t,
  minZoom,
  basemap = DEFAULT_BASEMAP,
  categories,
  categoryFilter,
  mapVisible = true,
  layoutKey,
  mapRun = null,
  showReview = false,
  onOverlayNotice,
  onNoaaEmpty,
}) {
  const mapRef = useRef(null);
  const mapObj = useRef(null);
  const clusterRef = useRef(null);
  const marinaClusterRef = useRef(null);
  const capitainerieClusterRef = useRef(null);
  const capitainerieMarkersById = useRef(new Map());
  const scienceClusterRef = useRef(null);
  const scienceTracksRef = useRef(null);
  const scienceMarkersById = useRef(new Map());
  const anchorClusterRef = useRef(null);
  const formalitiesClusterRef = useRef(null);
  const ampLayerRef = useRef(null);
  const ampLayersById = useRef(new Map());
  const marinaMarkersById = useRef(new Map());
  const projectMarkersById = useRef(new Map());
  const tileRef = useRef(null);
  const zoomingRef = useRef(false);
  const pendingRef = useRef(null);
  const eezLayerRef = useRef(null);
  const eezLayersByMrgid = useRef(new Map());
  const zoneItemsRef = useRef(new Map());
  const poeClusterRef = useRef(null);
  const poeMarkersById = useRef(new Map());
  const poePortsRef = useRef(poePorts);
  poePortsRef.current = poePorts;
  const zoneFicheRef = useRef(zoneFiche);
  zoneFicheRef.current = zoneFiche;
  const selectedZoneRef = useRef(selectedZone);
  selectedZoneRef.current = selectedZone;
  const langRef = useRef(lang);
  langRef.current = lang;
  const basemapRef = useRef(basemap);
  basemapRef.current = basemap;
  const rasterBasemap = canvasTone(basemap);

  const tRef = useRef(t);
  const onSelectPlaceRef = useRef(onSelectPlace);
  onSelectPlaceRef.current = onSelectPlace;
  tRef.current = t;
  const onSelectZoneRef = useRef(onSelectZone);
  onSelectZoneRef.current = onSelectZone;

  const colorMap = {};
  (categories || []).forEach((c) => {
    colorMap[c.name] = c.color;
  });
  const colorOf = (g) => colorMap[g] || FALLBACK_COLORS[g] || "#00f0ff";

  useEffect(() => {
    if (mapObj.current) return;
    const WORLD = [
      [-85, -180],
      [85, 180],
    ];
    const recette = (() => {
      try {
        const q = new URLSearchParams(window.location.search);
        const lat = Number(q.get("clat"));
        const lon = Number(q.get("clon"));
        const z = Number(q.get("z"));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return { lat, lon, z: Number.isFinite(z) ? z : 2 };
      } catch {
        return null;
      }
    })();
    const map = L.map(mapRef.current, {
      center: recette ? [recette.lat, recette.lon] : [22, 5],
      zoom: recette ? recette.z : 2,
      zoomSnap: 0.25,
      minZoom: minZoom || 2,
      maxZoom: MAP_MAX_ZOOM,
      zoomControl: true,
      maxBounds: WORLD,
      maxBoundsViscosity: 1.0,
    });
    // Presentation only: each provider once in the attribution bar.
    installAttributionDedupe(map.attributionControl);
    // Keep the Leaflet credit, without the flag icon Leaflet adds by default.
    map.attributionControl?.setPrefix?.(
      '<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>',
    );
    // Dragging the map, clicking elsewhere, and Escape close an open popup.
    attachPopupDismissal(map);
    const raster = rasterSpecFor(basemapRef.current);
    tileRef.current = L.tileLayer(raster.url, {
      ...RASTER_TILE_OPTIONS,
      maxNativeZoom: raster.maxNativeZoom,
      attribution: raster.attribution,
      ...(raster.errorTileUrl ? { errorTileUrl: raster.errorTileUrl } : {}),
      noWrap: true,
      bounds: WORLD,
    }).addTo(map);
    const fitMinZoom = () => {
      const mz = Math.max(minZoom || 2, map.getBoundsZoom(WORLD, true));
      // Zoom in first, without animation: setMinZoom alone starts an animated
      // zoom whose end lands after (and undoes) the preset fit, which left
      // regional presets showing their places as two dots at world zoom.
      if (map.getZoom() < mz) map.setZoom(mz, { animate: false });
      map.setMinZoom(mz);
    };
    fitMinZoom();
    map.on("resize", fitMinZoom);

    createPanes(map);
    ensureWmsPanes(map);
    map.createPane("science-tracks");
    map.getPane("science-tracks").style.zIndex = 450;

    const cluster = makePointGroup();
    const marinaCluster = makePointGroup();
    marinaClusterRef.current = marinaCluster;
    const capitainerieCluster = makePointGroup();
    capitainerieClusterRef.current = capitainerieCluster;
    const scienceCluster = makePointGroup();
    scienceClusterRef.current = scienceCluster;
    const scienceTracks = L.layerGroup();
    scienceTracksRef.current = scienceTracks;
    const anchorCluster = makePointGroup();
    anchorClusterRef.current = anchorCluster;
    const poeCluster = makePointGroup({ pane: "poe-ports", svg: true });
    poeClusterRef.current = poeCluster;
    const eezLayer = L.geoJSON(null, {
      style: (feat) =>
        zoneStyle(
          zoneItemsRef.current.get(feat?.properties?.mrgid)?.status,
          selectedZoneRef.current != null &&
            Number(selectedZoneRef.current) === Number(feat?.properties?.mrgid),
        ),
      onEachFeature: (feat, lyr) => {
        const mrgid = feat.properties?.mrgid;
        eezLayersByMrgid.current.set(mrgid, lyr);
        lyr.bindPopup(
          () =>
            zonePopupHtml(mrgid, feat.properties, {
              tRef,
              zoneItemsRef,
              zoneFicheRef,
              poePortsRef,
            }),
          {
            ...POPUP_OPTS,
            maxWidth: 360,
            minWidth: 260,
            maxHeight: 460,
            className: "bi-formalities-popup",
          },
        );
        lyr.on("click", () => {
          const cb = onSelectZoneRef.current;
          if (typeof cb === "function") {
            const z = zoneItemsRef.current.get(mrgid);
            const zoneName = z ? z.label || z.name || z.geoname || "" : "";
            // Same as a row click: the map fits the zone so its whole outline is visible.
            cb(
              mrgid,
              zoneName,
              Array.isArray(z?.bbox) && z.bbox.length === 4 ? z.bbox : null,
              z?.anchor || null,
            );
          }
        });
        const isSelected = () =>
          selectedZoneRef.current != null && Number(selectedZoneRef.current) === Number(mrgid);
        // The selected zone's outline is its exterior-ring line, so hover never strokes it.
        lyr.on("mouseover", () => {
          if (isSelected()) return;
          try {
            lyr.setStyle({ weight: 2, opacity: 0.95 });
          } catch {
            // Layer may have been removed; ignore
          }
        });
        lyr.on("mouseout", () => {
          try {
            lyr.setStyle(
              zoneStyle(zoneItemsRef.current.get(mrgid)?.status, isSelected(), map.getZoom()),
            );
          } catch {
            // Layer may have been removed; ignore
          }
        });
      },
    });
    eezLayerRef.current = eezLayer;
    const formalitiesGroup = L.layerGroup([eezLayer, poeCluster]);
    formalitiesClusterRef.current = formalitiesGroup;
    const ampLayer = L.geoJSON(null, {
      pane: "amp",
      style: (feat) => ampStyle(feat?.properties?.lfp),
      pointToLayer: (feat, latlng) => ampPointToLayer(feat, latlng, map.getZoom()),
      onEachFeature: (feat, lyr) => {
        const id = feat.properties?.site_id || feat.properties?.id;
        lyr.on("click", (e) => onSelectPlaceRef.current?.(feat, "mpa", "map", e.latlng));
        if (id) ampLayersById.current.set(id, lyr);
        lyr.bindPopup(() => ampPopupHtml(feat.properties || {}, tRef.current), {
          ...POPUP_OPTS,
          maxWidth: 340,
          minWidth: 240,
          maxHeight: 420,
          className: "bi-amp-popup",
        });
        lyr.on("mouseover", () => {
          try {
            lyr.setStyle({ weight: 2.4, opacity: 1 });
          } catch {
            // Layer may have been removed; ignore
          }
        });
        lyr.on("mouseout", () => {
          try {
            lyr.setStyle(ampStyle(feat?.properties?.lfp));
          } catch {
            // Layer may have been removed; ignore
          }
        });
      },
    });
    ampLayerRef.current = ampLayer;
    if (mode === "marinas") map.addLayer(marinaCluster);
    else if (mode === "capitaineries") map.addLayer(capitainerieCluster);
    else if (mode === "formalities") map.addLayer(formalitiesGroup);
    else if (mode === "amp") map.addLayer(ampLayer);
    else if (mode === "science") {
      map.addLayer(scienceCluster);
      map.addLayer(scienceTracks);
    } else if (mode !== "climatology") map.addLayer(cluster);

    const allGroups = () => [
      cluster,
      marinaCluster,
      capitainerieCluster,
      scienceCluster,
      anchorCluster,
      poeCluster,
    ];
    map.on("zoomstart", () => {
      zoomingRef.current = true;
    });
    map.on("zoomend", () => {
      zoomingRef.current = false;
      const z = map.getZoom();
      allGroups().forEach((g) => applyPenRadii(g, z));
      if (pendingRef.current) {
        const fn = pendingRef.current;
        pendingRef.current = null;
        fn();
      }
    });
    attachDepthOnPopup(map, tRef);
    mapObj.current = map;
    setEoMap(map);
    clusterRef.current = cluster;
    if (typeof window !== "undefined") {
      window.__biDebug = {
        map,
        projects: cluster,
        marinas: marinaCluster,
        capitaineries: capitainerieCluster,
        science: scienceCluster,
        scienceTracks,
        anchorages: anchorCluster,
        formalities: formalitiesGroup,
        eez: eezLayer,
        poe: poeCluster,
        amp: ampLayer,
      };
    }
    // eslint-disable-next-line
  }, [minZoom]);

  const [eoMap, setEoMap] = useState(null);
  useEoWmtsLayers(eoMap, eoLayerIds, eoDateUtc);
  const [glMap, setGlMap] = useState(null);
  const nauticalActive = useNauticalBasemap({
    mapObj,
    tileRef,
    basemap,
    enabled: nauticalAllowed,
    onGlMap: setGlMap,
  });
  useBiOverlay({
    mapObj,
    enabled: shouldShowBiOverlay({ overlayOn, nauticalAllowed, mode }),
    onNotice: onOverlayNotice,
  });
  useSafetyIsobath({ glMap, enabled: nauticalActive && nauticalAllowed, meters: safetyM });

  useEffect(() => {
    if (!mapVisible || !mapObj.current) return;
    const id = setTimeout(() => {
      try {
        mapObj.current.invalidateSize({ pan: false });
      } catch (_) {
        /* noop */
      }
    }, 80);
    return () => clearTimeout(id);
  }, [mapVisible, layoutKey]);

  useMarinaViewport(mapObj, onMarinaViewport);
  useMapView(mapObj, onMapView);
  useRouteLayer(mapObj, tRef, expeditionRoute, onOpenStopover);
  useMarinasLayer({ mapObj, marinaClusterRef, marinaMarkersById, marinas, tRef, onSelectPlaceRef });
  useCapitaineriesLayer({
    mapObj,
    clusterRef: capitainerieClusterRef,
    markersById: capitainerieMarkersById,
    capitaineries,
    tRef,
  });
  useAnchoragesLayer({ mapObj, anchorClusterRef, anchorages, tRef });
  useScienceLayer({
    mapObj,
    clusterRef: scienceClusterRef,
    tracksLayerRef: scienceTracksRef,
    markersById: scienceMarkersById,
    science,
    tRef,
    sourceFilter: scienceSourceFilter,
  });
  useScienceWms({ mapObj, enabled: nauticalAllowed ? scienceWms : {} });
  useNoaaAids({
    mapObj,
    enabled: nauticalAllowed && noaaAidsOn && mode === "capitaineries",
    onEmpty: onNoaaEmpty,
  });
  useTsunamiHazardLayer({ mapObj, enabled: tsunamiOn, tRef });
  useClimatologyLayer({
    mapObj,
    mode,
    month: climoMonth,
    filters: climoFilters,
    waveStat: climoWaveStat,
    tRef,
    onPoint: onClimoPoint,
    onCoverage: onClimoCoverage,
    reloadKey: climoReload,
  });
  useFormalitiesLayers({
    mapObj,
    eezLayerRef,
    eezLayersByMrgid,
    zoneItemsRef,
    poeClusterRef,
    poeMarkersById,
    mode,
    poeZones,
    poePorts,
    flyToZone,
    tRef,
    zoneFicheRef,
    selectedZone,
    selectedZoneRef,
    langRef,
    onSelectPlaceRef,
  });
  useProjectsLayer({
    mapObj,
    clusterRef,
    zoomingRef,
    pendingRef,
    markersById: projectMarkersById,
    projects,
    funderFilter,
    categoryFilter,
    searchQuery,
    colorOf,
    tRef,
    lang,
  });
  useAmpLayer({
    mapObj,
    ampLayerRef,
    ampLayersById,
    mode,
    tRef,
    onSites: onAmpSites,
    flyToAmp,
    runId: ampRunId,
    lfpFilter: ampLfpFilter,
    visible: showReview,
    data: ampData,
  });

  // Each preset pick fits the preset box, then frames the places of the tab
  // in view once they load: a few ports should not be two dots in a box drawn
  // wide enough for every place. Switching to another place tab frames that
  // tab's places too, but only while the visitor has not moved the map since
  // the pick, and never over a place that is already open.
  const dataFit = useRef({
    done: new Set(),
    userMoved: false,
    fitting: false,
    listening: false,
    selected: false,
    last: null,
  });
  const hasSelectedStop = !!selectedStop;
  // Moves the app makes for the visitor (a list row, a zone, a project, a run)
  // count as taking over the view, so neither a late data fit nor a resize
  // snaps the map back. Declared before the preset effect, which resets it.
  useEffect(() => {
    dataFit.current.userMoved = true;
  }, [
    flyToProject,
    flyToMarina,
    flyToCapitainerie,
    flyToScience,
    flyToPoe,
    flyToZone,
    flyToAmp,
    fitRunBounds,
    selectedPlace,
  ]);
  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    const fit = dataFit.current;
    if (!fit.listening) {
      // Only the visitor's own input counts as moving the map: Leaflet also
      // pans by itself (max-bounds nudges, resizes), which must not block framing.
      const moved = () => {
        dataFit.current.userMoved = true;
      };
      const el = map.getContainer();
      ["pointerdown", "wheel", "keydown"].forEach((type) =>
        el.addEventListener(type, moved, { passive: true }),
      );
      // A fit made before the map had its final size (first paint, sidebar
      // opening) is redone at the real size, until the visitor takes over.
      map.on("resize", () => {
        const f = dataFit.current;
        if (f.userMoved || f.fitting || f.selected || !f.last) return;
        f.fitting = true;
        try {
          map.fitBounds(f.last.bounds, { ...f.last.options, animate: false });
        } finally {
          f.fitting = false;
        }
      });
      // Leaflet only notices size changes on window resize; the container
      // also grows when the layout settles or a sidebar opens.
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
        ro.observe(el);
        map.once("unload", () => ro.disconnect());
      }
      fit.listening = true;
    }
    const camera = presetCameraBounds(preset);
    const [w, s, e, n] = camera.max;
    const [fw, fs, fe, fn] = camera.fit;
    const maxBounds = L.latLngBounds([s, w], [n, e]);
    const fitBounds = L.latLngBounds([fs, fw], [fn, fe]);
    fit.done = new Set();
    fit.fitting = true;
    try {
      // Measure the container first: fitting against a stale (often zero) size
      // is what left regional presets at world zoom.
      map.stop();
      map.invalidateSize({ pan: false });
      // Some room past the box, so places on its edge can still be centred.
      // New York keeps the FloodNet box as the opening view. maxBounds is the
      // wider port frame so upstate CBP ports are not clipped once dataFit runs.
      map.setMaxBounds(preset === "world" ? maxBounds : maxBounds.pad(0.25));
      map.fitBounds(fitBounds, { padding: [16, 16], animate: false });
    } finally {
      fit.fitting = false;
    }
    fit.last = { bounds: fitBounds, options: { padding: [16, 16] } };
    // An explicit World reset takes precedence over fitting the current dataset.
    fit.userMoved = preset === "world" && presetFitKey > 0;
  }, [preset, presetFitKey, hasSelectedStop]);
  useEffect(() => {
    const map = mapObj.current;
    const fit = dataFit.current;
    fit.selected = !!selectedPlace || hasSelectedStop;
    if (!map || !fitKind || !fitReady || fit.done.has(fitKind)) return;
    fit.done.add(fitKind);
    if (fit.userMoved || fit.selected) return;
    const corners = dataFitBounds(fitData, preset);
    if (!corners) return;
    const bounds = L.latLngBounds(corners);
    const options = { padding: [48, 48], maxZoom: DATA_FIT_MAX_ZOOM };
    fit.fitting = true;
    try {
      map.invalidateSize({ pan: false });
      map.fitBounds(bounds, { ...options, animate: false });
    } finally {
      fit.fitting = false;
    }
    fit.last = { bounds, options };
  }, [preset, presetFitKey, fitKind, fitData, fitReady, selectedPlace, hasSelectedStop]);
  useEffect(() => {
    const map = mapObj.current;
    if (!map || !selectedStop) return;
    map.stop();
    map.invalidateSize({ pan: false });
    map.flyTo([selectedStop.lat, selectedStop.lon], 11, {
      animate: !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
      duration: 0.9,
    });
  }, [selectedStop, stopFitKey]);
  useEffect(() => {
    const map = mapObj.current;
    if (!map || !selectedPlace || selectedPlace.selectionSource === "map") return;
    const timer = setTimeout(() => {
      map.invalidateSize({ pan: false });
      map.setView(
        [selectedPlace.lat, selectedPlace.lon],
        selectedPlace.type === "marina" ? 12 : 10,
        { animate: false },
      );
    }, 180);
    return () => clearTimeout(timer);
  }, [selectedPlace]);

  useEffect(() => {
    const map = mapObj.current;
    const proj = clusterRef.current;
    const mar = marinaClusterRef.current;
    const cap = capitainerieClusterRef.current;
    const sci = scienceClusterRef.current;
    const sciTracks = scienceTracksRef.current;
    const anch = anchorClusterRef.current;
    const formCluster = formalitiesClusterRef.current;
    const amp = ampLayerRef.current;
    if (!map || !proj || !mar || !formCluster) return;
    if (map.hasLayer(proj)) map.removeLayer(proj);
    if (map.hasLayer(mar)) map.removeLayer(mar);
    if (cap && map.hasLayer(cap)) map.removeLayer(cap);
    if (sci && map.hasLayer(sci)) map.removeLayer(sci);
    if (sciTracks && map.hasLayer(sciTracks)) map.removeLayer(sciTracks);
    if (anch && map.hasLayer(anch)) map.removeLayer(anch);
    if (map.hasLayer(formCluster)) map.removeLayer(formCluster);
    if (amp && map.hasLayer(amp)) map.removeLayer(amp);
    if (mode === "marinas") {
      map.addLayer(mar);
      if (anch && showAnchorages) map.addLayer(anch);
    } else if (mode === "capitaineries") {
      if (cap) map.addLayer(cap);
    } else if (mode === "science") {
      if (sci) map.addLayer(sci);
      if (sciTracks) map.addLayer(sciTracks);
    } else if (mode === "climatology") {
      /* roses / raster / pistes via useClimatologyLayer */
    } else if (mode === "formalities") {
      map.addLayer(formCluster);
    } else if (mode === "amp") {
      if (amp) map.addLayer(amp);
    } else {
      map.addLayer(proj);
    }
    map.closePopup();
  }, [mode, showAnchorages]);

  useEffect(() => {
    if (!flyToMarina) return;
    const map = mapObj.current;
    if (!map) return;
    const m = marinaMarkersById.current.get(flyToMarina.id);
    // Wait for the phone sheet resize; invalidateSize would otherwise cancel
    // an in-flight fly animation and leave the selection in world view.
    const timer = setTimeout(() => {
      map.stop();
      map.setView([flyToMarina.lat, flyToMarina.lon], Math.max(map.getZoom(), 14), {
        animate: false,
      });
      if (m) m.openPopup();
    }, 180);
    return () => clearTimeout(timer);
  }, [flyToMarina]);

  useEffect(() => {
    if (!flyToCapitainerie) return;
    const map = mapObj.current;
    if (!map) return;
    const m = capitainerieMarkersById.current.get(flyToCapitainerie.id);
    map.flyTo([flyToCapitainerie.lat, flyToCapitainerie.lon], Math.max(map.getZoom(), 10), {
      duration: 1.0,
    });
    setTimeout(() => {
      if (m) m.openPopup();
    }, 1100);
  }, [flyToCapitainerie]);

  useEffect(() => {
    if (!flyToScience) return;
    const map = mapObj.current;
    if (!map || flyToScience.lat == null || flyToScience.lon == null) return;
    // A wide-area record has no dot: show its whole box, never zoom into its centre.
    const area = flyToScience.area;
    if (area) {
      const east = area.east < area.west ? area.east + 360 : area.east;
      try {
        map.fitBounds(
          [
            [Math.max(area.south, -85), area.west],
            [Math.min(area.north, 85), east],
          ],
          { padding: [48, 48], maxZoom: 8, duration: 1.0 },
        );
      } catch (_) {
        /* keep the current view */
      }
      return;
    }
    const m = scienceMarkersById.current.get(flyToScience.id);
    if (m && typeof m.getBounds === "function") {
      try {
        map.fitBounds(m.getBounds(), { padding: [48, 48], maxZoom: 8, duration: 1.0 });
      } catch (_) {
        map.flyTo([flyToScience.lat, flyToScience.lon], Math.max(map.getZoom(), 7), {
          duration: 1.0,
        });
      }
    } else {
      map.flyTo([flyToScience.lat, flyToScience.lon], Math.max(map.getZoom(), 10), {
        duration: 1.0,
      });
    }
    setTimeout(() => {
      if (m) m.openPopup();
    }, 1100);
  }, [flyToScience]);

  useEffect(() => {
    if (!flyToPoe) return;
    const map = mapObj.current;
    if (!map || flyToPoe.lat == null || flyToPoe.lon == null) return;
    const m = poeMarkersById.current.get(flyToPoe.id);
    map.flyTo([flyToPoe.lat, flyToPoe.lon], Math.max(map.getZoom(), 9), { duration: 0.8 });
    setTimeout(() => {
      if (m) m.openPopup();
    }, 900);
  }, [flyToPoe]);

  useEffect(() => {
    if (!flyToProject) return;
    const map = mapObj.current;
    if (!map || flyToProject.lat == null || flyToProject.lon == null) return;
    const m = projectMarkersById.current.get(flyToProject.id);
    map.flyTo([flyToProject.lat, flyToProject.lon], projectFlyZoom(map.getZoom()), {
      duration: 0.7,
    });
    setTimeout(() => {
      if (m) m.openPopup();
    }, 800);
  }, [flyToProject]);

  useEffect(() => {
    if (!fitRunBounds?.points?.length) return;
    const map = mapObj.current;
    if (!map) return;
    try {
      if (fitRunBounds.points.length === 1) {
        map.setView(fitRunBounds.points[0], 11, { animate: true });
        return;
      }
      const b = L.latLngBounds(fitRunBounds.points);
      if (b.isValid()) {
        map.fitBounds(b, { padding: [48, 48], maxZoom: 12, animate: true });
      }
    } catch (_) {
      /* bounds vides */
    }
  }, [fitRunBounds]);

  // ---------- Lang change → refresh any currently open popup ----------
  // When the user toggles FR ↔ EN, `popup.update()` re-invokes the
  // bindPopup(fn) content function, which reads tRef.current — the popup is
  // re-rendered in the new language with zero marker rebuild.
  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    const popup = map._popup;
    if (popup && typeof popup.update === "function") {
      try {
        popup.update();
      } catch (_) {
        /* map/popup detached — noop */
      }
    }
  }, [t, zoneFiche]);

  const emptyCount = (() => {
    if (!mapRun) return 0;
    if (mode === "projects") return projects?.features?.length || 0;
    if (mode === "marinas") return marinas?.features?.length || 0;
    if (mode === "capitaineries") return capitaineries?.features?.length || 0;
    if (mode === "formalities") return poePorts?.features?.length || 0;
    if (mode === "science") return science?.features?.length || 0;
    if (mode === "climatology") return -1;
    return -1;
  })();

  return (
    <div className="w-full h-full relative">
      <div
        ref={mapRef}
        data-testid="map-container"
        data-raster-basemap={rasterBasemap}
        className="w-full h-full"
      />
      <MapDock t={t} />
      {mapRun && emptyCount === 0 ? (
        <div
          data-testid="map-run-empty"
          className="absolute z-[1000] top-3 left-1/2 -translate-x-1/2 max-w-md px-3 py-2 text-[11px] leading-snug bg-surface/95 border border-amber-400/50 text-amber-100 rounded-sm shadow-md"
        >
          {t("mapRunEmpty")}
        </div>
      ) : null}
    </div>
  );
}

const ROUTE_SWATCH = (
  <svg width="18" height="6" viewBox="0 0 18 6" aria-hidden="true" className="shrink-0">
    <line
      x1="1"
      y1="3"
      x2="17"
      y2="3"
      stroke={ROUTE_CASING_COLOR}
      strokeOpacity="0.35"
      strokeWidth={ROUTE_CASING_WEIGHT}
      strokeLinecap="round"
    />
    <line
      x1="1"
      y1="3"
      x2="17"
      y2="3"
      stroke={ROUTE_MAIN_COLOR}
      strokeWidth={ROUTE_MAIN_WEIGHT}
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Bottom-right dock: four fixed pills and one shared detail line above them.
 * At most one item is open; the credits item reveals Leaflet's own attribution
 * control (always mounted, shown via the .bi-dock-credits class on the map wrapper).
 */
function MapDock({ t }) {
  const [active, setActive] = useState(null);
  const dockRef = useRef(null);
  const timer = useRef(null);
  const cancelClose = useCallback(() => {
    clearTimeout(timer.current);
  }, []);
  const scheduleClose = useCallback(() => {
    cancelClose();
    timer.current = setTimeout(() => setActive(null), 150);
  }, [cancelClose]);
  const open = (item) => {
    cancelClose();
    setActive(item);
  };
  const toggle = (item) => {
    cancelClose();
    setActive((cur) => (cur === item ? null : item));
  };

  useEffect(() => {
    const wrap = dockRef.current?.parentElement;
    if (!wrap) return undefined;
    wrap.classList.toggle("bi-dock-credits", active === "credits");
    const attrib = wrap.querySelector(".leaflet-control-attribution");
    attrib?.addEventListener("mouseenter", cancelClose);
    attrib?.addEventListener("mouseleave", scheduleClose);
    return () => {
      attrib?.removeEventListener("mouseenter", cancelClose);
      attrib?.removeEventListener("mouseleave", scheduleClose);
    };
  }, [active, cancelClose, scheduleClose]);

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setActive(null);
    };
    const onDoc = (e) => {
      const wrap = dockRef.current?.parentElement;
      if (dockRef.current?.contains(e.target)) return;
      if (wrap?.querySelector(".leaflet-control-attribution")?.contains(e.target)) return;
      setActive(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDoc);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDoc);
    };
  }, [active]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const pill = (item) => ({
    onMouseEnter: () => open(item),
    onFocus: () => open(item),
    onClick: (e) => {
      if (item === "bm" && active !== "bm") e.preventDefault();
      toggle(item);
    },
    "data-active": active === item ? "true" : undefined,
    "aria-expanded": active === item,
  });

  let detail = null;
  if (active === "bm")
    detail = (
      <>
        Association Berry-Mappemonde ·{" "}
        <a
          href="https://berrymappemonde.org"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#93c5fd] hover:underline"
        >
          berrymappemonde.org ↗
        </a>
      </>
    );
  if (active === "route")
    detail = (
      <span className="inline-flex items-center gap-2">
        {ROUTE_SWATCH}
        {t("routeKey")}
      </span>
    );
  if (active === "nav") detail = t("seaMapDisclaimerBody");

  return (
    <div
      ref={dockRef}
      className="bi-map-dock-wrap"
      onMouseEnter={cancelClose}
      onMouseLeave={scheduleClose}
    >
      {detail ? (
        <div className="bi-dock-detail" data-testid="map-dock-detail">
          {detail}
        </div>
      ) : null}
      {active ? <div className="bi-dock-bridge" aria-hidden="true" /> : null}
      <div className="bi-map-dock" data-testid="map-dock">
        <button
          type="button"
          className="bi-dock-pill bi-dock-round"
          aria-label="Map credits and licences"
          {...pill("credits")}
        >
          ⓘ
        </button>
        <a
          href="https://berrymappemonde.org"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="berry-mappemonde-footer-link"
          className="bi-dock-pill px-2"
          {...pill("bm")}
        >
          <img
            src="/berry-mappemonde-logo.jpg"
            alt="Association Berry-Mappemonde"
            className="h-4 w-auto rounded-[2px] object-cover block"
          />
        </a>
        <button
          type="button"
          data-testid="route-key"
          className="bi-dock-pill bi-dock-round"
          aria-label={t("routeKey")}
          {...pill("route")}
        >
          {ROUTE_SWATCH}
        </button>
        <button
          type="button"
          data-testid="nautical-disclaimer"
          role="note"
          className="bi-dock-pill px-2.5 text-[11px] whitespace-nowrap"
          {...pill("nav")}
        >
          {t("seaMapDisclaimerTitle")}
        </button>
      </div>
    </div>
  );
}
