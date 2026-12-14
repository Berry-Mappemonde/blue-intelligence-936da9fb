import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "./api";
import { loadCapitaineriesV3 } from "./lib/capitainerieV3Fields";
import { buildWorldMarinasQueryUrl, mpaCardFields, toBridgedOffice } from "@/lib/bi-bridges";
import { MARINA_V3_KEYS } from "@/lib/bi-certified";
import { defaultGibsUtcDate } from "@/lib/cmems-gibs-catalog";
import { readStoredLang } from "./lib/initialLang";
import usePlaces from "./lib/usePlaces";
import { useExpeditionRoute } from "./lib/expeditionRoute";
import { placeForStopover } from "./lib/stopoverPlace";
import PlaceCard, { PresetBar, PortPlaceList } from "./components/PlaceShell";
import { createPlace, parsePlaceLink, PLACE_MODE, PRESETS, containsPoint } from "@/lib/places";
import { projectsErrorCode } from "./lib/projectsState";
import { SourceLine } from "./lib/SourceLine";
import { SOURCE_TIMEOUT_MS, withDeadline } from "./lib/sourceLoad";
import { sourceErrorText } from "./lib/sourceErrorText";
import { loadProjectCatalogue } from "./lib/projectCatalogue";
import { Button } from "@/components/ui/button";
import { SlidersHorizontal, X } from "lucide-react";
import { makeT } from "./i18n";
import { CLIMO_STORAGE_KEY, readInitialClimoFilters } from "./lib/climoDefaults";
import { applyDocumentLang, installDisclosureToggles, installInputModality } from "./lib/a11y";
import Header from "./components/Header";
import SwarmPanel from "./components/SwarmPanel";
import MarinasPanel from "./components/MarinasPanel";
import CapitaineriesPanel from "./components/CapitaineriesPanel";
import FormalitiesPanel from "./components/FormalitiesPanel";
import ZoneFiche from "./components/ZoneFiche";
import AmpPanel from "./components/AmpPanel";
import SciencePanel from "./components/SciencePanel";
import ClimatologyPanel from "./components/ClimatologyPanel";
import MapView from "./components/MapView";
import AuditView from "./components/AuditView";
import ReviewView from "./components/ReviewView";
import SettingsPanel from "./components/SettingsPanel";
import NotForNavModal from "./components/map/NotForNavModal";
import { FIT_TYPE_BY_MODE } from "./components/map/dataFit";
import { DEFAULT_SCIENCE_WMS } from "./components/mapLayersShared";
import { BASEMAP_CYCLE, DEFAULT_BASEMAP } from "./components/map/basemaps";
import { DEFAULT_SAFETY_M } from "./components/map/safetyIsobathSpec";
import { parseMapView } from "./lib/mapView";
import {
  notForNavAcceptanceText,
  readNotForNavAccepted,
  siteEntryNeedsAccept,
  writeNotForNavAccepted,
} from "./components/map/notForNav";

// Acceptance covers every UI language, so switching EN/FR never re-asks.
const NOT_FOR_NAV_TEXT = notForNavAcceptanceText(makeT);

function latLngsFromFc(fc) {
  const pts = [];
  const pushPos = (c) => {
    if (Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number") {
      pts.push([c[1], c[0]]);
      return;
    }
    if (Array.isArray(c)) c.forEach(pushPos);
  };
  for (const f of fc?.features || []) {
    if (f?.geometry?.coordinates) pushPos(f.geometry.coordinates);
  }
  return pts;
}

// Heavy datasets displayed only by one mode — fetched when that mode opens.
const MODE_DATASETS = {
  marinas: ["anchorages"],
  capitaineries: ["capitaineries"],
  formalities: ["poeZones", "poePorts"],
  science: ["science"],
};

const EMPTY_ZONES = [];
const EMPTY_FC = { type: "FeatureCollection", features: [] };
const marinaId = (feature) => createPlace(feature, "marina", "list")?.id;
const MODES = [
  "projects",
  "marinas",
  "capitaineries",
  "formalities",
  "amp",
  "science",
  "climatology",
];

// Read the persisted mode on boot. Default = "projects". (7 modes)
const readInitialMode = () => {
  try {
    const place = parsePlaceLink(
      new URLSearchParams(window.location.search).get("place") || undefined,
    );
    if (place) return PLACE_MODE[place.type];
    const fromUrl = new URLSearchParams(window.location.search).get("mode");
    if (MODES.includes(fromUrl)) return fromUrl;
    const v = localStorage.getItem("bi.mode");
    if (MODES.includes(v)) return v;
  } catch (_) {
    /* localStorage disabled */
  }
  return "projects";
};

const readInitialLang = () => readStoredLang();

const readInitialBasemap = () => {
  try {
    const v = localStorage.getItem("bi.basemap");
    if (BASEMAP_CYCLE.includes(v)) return v;
  } catch (_) {
    /* disabled */
  }
  return DEFAULT_BASEMAP;
};

export default function App() {
  const [lang, setLangRaw] = useState(readInitialLang);
  const setLang = useCallback((l) => {
    setLangRaw(l);
    try {
      localStorage.setItem("bi.lang", l);
    } catch (_) {
      /* ignore */
    }
  }, []);
  const [view, setView] = useState("map");
  // Admin mode — déterminé par GET /admin/check (ouvert par défaut en local sans ADMIN_KEY).
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecked, setAdminChecked] = useState(false);
  const [mode, setModeRaw] = useState(readInitialMode()); // 7 modes incl. climatology
  const [showSettings, setShowSettings] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [marinaQuery, setMarinaQuery] = useState("");
  const [marinaBbox, setMarinaBbox] = useState(null);
  // Visible bounds + zoom ("w,s,e,n,z"), sent on moveend only while the Offices list needs it.
  const [mapViewKey, setMapViewKey] = useState(null);
  const [worldMarinas, setWorldMarinas] = useState(null);
  const [openPlace, setOpenPlace] = useState(null);
  const [status, setStatus] = useState(null);
  const [projects, setProjects] = useState({ type: "FeatureCollection", features: [] });
  const [funders, setFunders] = useState({ total: 0, funders: [] });
  // "loading" until the first successful response; "error" keeps the typed code.
  const [projectsState, setProjectsState] = useState({ status: "loading", error: null });
  const [funderFilter, setFunderFilter] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [storedBasemap, setStoredBasemap] = useState(readInitialBasemap);
  const [scienceSourceFilter, setScienceSourceFilter] = useState("all");
  const [overlayOn, setOverlayOn] = useState(false);
  const [overlayNotice, setOverlayNotice] = useState(null);
  const [noaaEmpty, setNoaaEmpty] = useState(false);
  const [showReview, setShowReviewRaw] = useState(false);
  const showReviewRef = useRef(false);
  const setShowReview = useCallback((v) => {
    const on = !!v;
    showReviewRef.current = on;
    setShowReviewRaw(on);
  }, []);
  const [notForNavOk, setNotForNavOk] = useState(() =>
    readNotForNavAccepted(undefined, NOT_FOR_NAV_TEXT.title, NOT_FOR_NAV_TEXT.body),
  );
  const [ampLfpFilter, setAmpLfpFilter] = useState("All");
  const [flyToProject, setFlyToProject] = useState(null);
  const [settings, setSettings] = useState(null);
  const [categories, setCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [capitaineries, setCapitaineries] = useState({ type: "FeatureCollection", features: [] });
  const [capitaineriesLoaded, setCapitaineriesLoaded] = useState(false);
  const [capitaineriesInFlight, setCapitaineriesInFlight] = useState(false);
  const [capitaineriesError, setCapitaineriesError] = useState(false);
  const [flyToCapitainerie, setFlyToCapitainerie] = useState(null);
  // Science mode — ocean catalogues + Argo floats
  const [science, setScience] = useState({ type: "FeatureCollection", features: [] });
  const [scienceLoaded, setScienceLoaded] = useState(false);
  const [scienceError, setScienceError] = useState(false);
  const [flyToScience, setFlyToScience] = useState(null);
  const [scienceWms, setScienceWms] = useState(() => ({ ...DEFAULT_SCIENCE_WMS }));
  const toggleScienceWms = useCallback((id, on) => {
    setScienceWms((prev) => ({ ...prev, [id]: !!on }));
  }, []);
  const [eoLayerIds, setEoLayerIds] = useState([]);
  const [eoDateUtc] = useState(defaultGibsUtcDate);
  const toggleEoLayer = useCallback((id, on) => {
    setEoLayerIds((ids) =>
      on ? [...new Set([...ids, id])] : ids.filter((activeId) => activeId !== id),
    );
  }, []);
  const [safetyM, setSafetyM] = useState(DEFAULT_SAFETY_M);
  const [noaaAidsOn, setNoaaAidsOn] = useState(false);
  const [tsunamiOn, setTsunamiOn] = useState(false);
  const [climoMonth, setClimoMonth] = useState(() => new Date().getMonth() + 1);
  const [climoFilters, setClimoFilters] = useState(() => {
    let storage = null;
    try {
      storage = localStorage;
    } catch (_) {
      /* private mode */
    }
    return readInitialClimoFilters(window.location.search, storage);
  });
  const toggleClimoFilter = useCallback((id, on) => {
    setClimoFilters((prev) => {
      const next = { ...prev, [id]: !!on };
      try {
        localStorage.setItem(CLIMO_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [climoWaveStat, setClimoWaveStat] = useState("mean");
  const [climoMeta, setClimoMeta] = useState(null);
  const [climoPoint, setClimoPoint] = useState(null);
  const [climoCoverage, setClimoCoverage] = useState(null);
  const [climoReload, setClimoReload] = useState(0);
  // Phase 8 — Anchorages (mouillages) layer
  const [anchorages, setAnchorages] = useState(EMPTY_FC);
  const [anchoragesStatus, setAnchoragesStatus] = useState("loading");
  const [anchoragesErrorCode, setAnchoragesErrorCode] = useState(null);
  const [showAnchorages, setShowAnchoragesRaw] = useState(() => {
    try {
      return localStorage.getItem("bi.showAnchorages") !== "0";
    } catch (_) {
      return true;
    }
  });
  const setShowAnchorages = useCallback((v) => {
    setShowAnchoragesRaw(v);
    try {
      localStorage.setItem("bi.showAnchorages", v ? "1" : "0");
    } catch (_) {
      /* ignore */
    }
  }, []);
  // Refactor 2026-06 — Formalities mode = world [EEZ -> Ports of Entry]
  const [poeZones, setPoeZones] = useState({ count: 0, summary: null, items: [] });
  const [poeZonesLoading, setPoeZonesLoading] = useState(true);
  const [poeZonesError, setPoeZonesError] = useState(null);
  const [poePorts, setPoePorts] = useState({ type: "FeatureCollection", features: [] });
  const [selectedZone, setSelectedZone] = useState(null); // mrgid
  const [formalitiesTab, setFormalitiesTab] = useState("ports");
  const [flyToZone, setFlyToZone] = useState(null); // {mrgid, bbox, ts}
  const [zoneFiche, setZoneFiche] = useState(null);
  // Current selection, readable from the stable handleSelectZone callback.
  const selectedZoneRef = useRef(null);
  const zoneFicheRef = useRef(null);
  selectedZoneRef.current = selectedZone;
  zoneFicheRef.current = zoneFiche;
  const zoneRequestRef = useRef(null);
  const [ficheLoading, setFicheLoading] = useState(false);
  const [ficheError, setFicheError] = useState(null);
  const [mapEpoch, setMapEpoch] = useState(0);
  const [ampSites, setAmpSites] = useState({ type: "FeatureCollection", features: [] });
  const [flyToAmp, setFlyToAmp] = useState(null);
  // Run selector (">" button on the Map tab) — { [mode]: {id,label} | null }.
  // When a run is selected, the map shows that run's data instead of live.
  const [mapRuns, setMapRuns] = useState({});
  const mapRunsRef = useRef(mapRuns);
  mapRunsRef.current = mapRuns;
  const lastFitKeyRef = useRef("");
  const [fitRunBounds, setFitRunBounds] = useState(null);
  // Phase 7bis stabilisation — memoise `t` so its reference stays stable
  // across selection setStates. Otherwise every `handleSelectEscale` call
  // creates a fresh `t` → MapView props change → the formalities marker
  // rebuild useEffect re-fires and the DOM briefly drops to 0 markers.
  const t = useMemo(() => makeT(lang), [lang]);
  const nauticalAllowed = notForNavOk;
  const notForNavOpen = siteEntryNeedsAccept(notForNavOk);
  const projectsRequestRef = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  // This public draft is deliberately read-only. No upstream admin checks.
  useEffect(() => {
    setIsAdmin(false);
    setAdminChecked(true);
  }, []);

  // Without admin rights, Console (audit) and Review views are unreachable.
  useEffect(() => {
    if (!isAdmin && (view === "audit" || view === "review")) setView("map");
  }, [isAdmin, view, adminChecked]);

  // Persist mode + reflect on <html> for CSS var switching
  const setMode = useCallback((m) => {
    lastFitKeyRef.current = "";
    setModeRaw(m);
    setOpenPlace(null);
    try {
      localStorage.setItem("bi.mode", m);
    } catch (_) {
      /* ignore */
    }
    if ((m === "science" || m === "climatology") && viewRef.current === "review") setView("map");
  }, []);

  const shell = usePlaces(setMode, mode, projectsState.status !== "loading");
  const basemap = BASEMAP_CYCLE.includes(shell.basemap) ? shell.basemap : storedBasemap;
  const setBasemap = (value) => {
    setStoredBasemap(value);
    try {
      localStorage.setItem("bi.basemap", value);
    } catch (_) {
      /* ignore */
    }
    shell.chooseBasemap(value);
  };
  const { route, stops } = useExpeditionRoute();
  const selectedStop = stops.find((stop) => stop.id === shell.stopId);
  const chooseVoyageView = (select) => {
    setOpenPlace(null);
    setPanelOpen(false);
    setView("map");
    select();
  };
  const mapView = useMemo(() => parseMapView(mapViewKey), [mapViewKey]);
  const presetMarinas = shell.snapshots.marina;
  const presetPorts = shell.snapshots.port;
  const presetMpas = shell.snapshots.mpa;
  const selectStop = (id) => {
    const stop = stops.find((item) => item.id === id);
    chooseVoyageView(() => shell.chooseStop(id));
    if (!stop) return;
    const next = placeForStopover(stop, presetPorts?.features ?? []);
    setShowSettings(false);
    setOpenPlace({
      place: next.place,
      properties: next.properties,
      mode,
      preset: "world",
      stopId: stop.id,
      basePlace: null,
    });
  };
  const fitType = FIT_TYPE_BY_MODE[mode];
  const q = marinaQuery.trim();
  const bbox =
    typeof marinaBbox === "string"
      ? marinaBbox.split(",").map((part) => (part.trim() ? Number(part) : NaN))
      : marinaBbox;
  const hasViewport = bbox?.length === 4 && bbox.every(Number.isFinite);
  const worldMarinaUrl =
    mode === "marinas" && shell.preset === "world" && (q.length >= 2 || hasViewport)
      ? buildWorldMarinasQueryUrl({ bbox, q: q.length >= 2 ? q : undefined })
      : null;
  const liveMarinas =
    worldMarinaUrl && worldMarinas?.url === worldMarinaUrl ? worldMarinas.data : null;
  const snapshotMarinaIds = useMemo(
    () => new Set(presetMarinas.features.map(marinaId)),
    [presetMarinas],
  );
  const marinas = useMemo(
    () =>
      liveMarinas
        ? {
            ...presetMarinas,
            features: [
              ...liveMarinas.features,
              ...presetMarinas.features.filter((f) => !liveMarinas.ids.has(marinaId(f))),
            ],
          }
        : presetMarinas,
    [liveMarinas, presetMarinas],
  );
  const localPlace =
    openPlace?.mode === mode &&
    (openPlace.stopId
      ? openPlace.stopId === shell.stopId
      : openPlace.preset === shell.preset && openPlace.basePlace === shell.place)
      ? openPlace
      : null;
  const activePlace = localPlace?.place ?? (shell.stopId ? null : shell.place);
  const harbormasters = useMemo(
    () =>
      (capitaineries?.features || []).flatMap((feature) => {
        const [lon, lat] =
          feature.geometry?.type === "Point" ? (feature.geometry.coordinates ?? []) : [];
        return Number.isFinite(lat) && Number.isFinite(lon)
          ? [{ ...feature.properties, lat, lon }]
          : [];
      }),
    [capitaineries],
  );
  // A selected run or the review filter is not the public map, so the captain
  // view must not say that the public map has no office nearby.
  const officesPartial = Boolean(showReview || mapRuns.capitaineries?.id);
  // The place card forwards its Place to CaptainView.
  const cardPlace = useMemo(
    () =>
      activePlace && {
        ...activePlace,
        capitaineries: harbormasters,
        officesLoaded: capitaineriesLoaded && !officesPartial,
        officesFailed: capitaineriesError && !capitaineries?.features?.length,
      },
    [
      activePlace,
      harbormasters,
      capitaineriesLoaded,
      capitaineriesError,
      capitaineries,
      officesPartial,
    ],
  );
  const onOpenPlaceAt = useCallback(
    (place, properties = place) => {
      if (!place) return;
      setOpenPlace({ place, properties, mode, preset: shell.preset, basePlace: shell.place });
      setPanelOpen(false);
    },
    [mode, shell.preset, shell.place],
  );
  const selectPlace = shell.select;
  const selectMapPlace = useCallback(
    (feature, type, source) => {
      setOpenPlace(null);
      if (type === "marina" && liveMarinas && !snapshotMarinaIds.has(marinaId(feature))) {
        const place = createPlace(feature, type, source);
        if (place) onOpenPlaceAt(place, feature.properties);
        return;
      }
      selectPlace(feature, type, source);
    },
    [liveMarinas, onOpenPlaceAt, selectPlace, snapshotMarinaIds],
  );
  const closePlace = () => {
    setOpenPlace(null);
    if (shell.place) shell.close();
  };
  const zonesActive = mode === "formalities" && formalitiesTab === "zones";
  // Source properties of the open place (a port's country, sources and check date) for the Clearance section.
  const placeSourceProps = useMemo(() => {
    const place = shell.place;
    if (!place) return null;
    const list = shell.snapshots[place.type]?.features || [];
    const properties = list.find(
      (f) =>
        String(f.properties?.id ?? f.properties?.site_id ?? f.properties?.osm_id ?? f.id) ===
        String(place.id),
    )?.properties;
    const liveProperties =
      place.type === "marina"
        ? liveMarinas?.features.find((f) => marinaId(f) === place.id)?.properties
        : null;
    if (!liveProperties) return properties ?? null;
    // Keep certified values and their provenance from the same published record.
    const liveCertified = Object.fromEntries(
      MARINA_V3_KEYS.map((key) => [key, liveProperties[key]]),
    );
    return { ...properties, ...liveProperties, ...liveCertified };
  }, [shell.place, shell.snapshots, liveMarinas]);
  const shownPlace = useMemo(() => {
    if (!cardPlace || cardPlace.type !== "mpa") return cardPlace;
    return {
      ...cardPlace,
      ...mpaCardFields(localPlace?.properties ?? placeSourceProps),
    };
  }, [cardPlace, localPlace, placeSourceProps]);
  const boundedFc = (fc) => ({
    ...fc,
    features: (fc?.features || []).filter((f) => {
      const c = f.geometry?.coordinates;
      return (
        f.geometry?.type !== "Point" ||
        (Array.isArray(c) && containsPoint(PRESETS[shell.preset].bbox, c[0], c[1]))
      );
    }),
  });
  const selectListFeature = (feature, type) => {
    selectMapPlace(feature, type, "list");
    setPanelOpen(false);
  };

  useEffect(() => {
    // Set data-mode on <html> so [data-mode="..."] CSS vars kick in globally
    document.documentElement.setAttribute("data-mode", mode);
    applyDocumentLang(document, lang);
  }, [mode, lang]);
  useEffect(() => installInputModality(document), []);
  useEffect(() => installDisclosureToggles(document), []);

  const fetchStatus = useCallback(async () => {}, []);

  const fetchProjects = useCallback(async (force = false) => {
    const requestId = ++projectsRequestRef.current;
    const run = mapRunsRef.current.projects;
    setProjectsState((prev) =>
      force || prev.status !== "ready" ? { status: "loading", error: null } : prev,
    );
    try {
      const result = await loadProjectCatalogue(api, run);
      // A delayed previous selection must never replace the currently selected data.
      if (
        requestId !== projectsRequestRef.current ||
        (run?.id || null) !== (mapRunsRef.current.projects?.id || null)
      )
        return;
      setProjects(result.projects);
      setFunders(result.funders);
      if (run?.id) {
        const n = result.projects.features.length;
        const key = `projects:${run.id}:${n}`;
        if (n && lastFitKeyRef.current !== key) {
          lastFitKeyRef.current = key;
          const points = latLngsFromFc(result.projects);
          if (points.length) setFitRunBounds({ ts: Date.now(), points });
        }
      }
      setProjectsState({ status: "ready", error: null });
    } catch (e) {
      if (requestId === projectsRequestRef.current)
        setProjectsState({ status: "error", error: projectsErrorCode(e) });
    }
  }, []);

  const fetchSettings = useCallback(async () => {}, []);

  const fetchCategories = useCallback(async () => {
    try {
      const { data } = await api.get("/categories");
      setCategories(data.groups);
    } catch (e) {
      /* transient */
    }
  }, []);

  useEffect(() => {
    if (!worldMarinaUrl) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(worldMarinaUrl, { signal: controller.signal });
        if (!response.ok) throw new Error("Marina request failed");
        const data = await response.json();
        if (!Array.isArray(data?.features)) throw new Error("Invalid marina collection");
        const featuresById = new Map();
        for (const feature of data.features) {
          const id = marinaId(feature);
          if (id != null) featuresById.set(id, feature);
        }
        if (!controller.signal.aborted) {
          setWorldMarinas({
            url: worldMarinaUrl,
            data: {
              ...data,
              features: [...featuresById.values()],
              ids: new Set(featuresById.keys()),
            },
          });
        }
      } catch {
        if (!controller.signal.aborted) setWorldMarinas(null);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [worldMarinaUrl]);

  const capitaineriesRef = useRef(capitaineries);
  capitaineriesRef.current = capitaineries;

  const fetchCapitaineries = useCallback(async (force = false) => {
    const run = mapRunsRef.current.capitaineries;
    if (!force && !run?.id && (capitaineriesRef.current?.features?.length || 0) > 0) return;
    setCapitaineriesInFlight(true);
    try {
      const { data } = showReviewRef.current
        ? await api.get("/capitaineries", { params: { visible: true } })
        : run?.id
          ? await api.get(`/capitaineries/runs/${run.id}/geojson`)
          : await api.get("/capitaineries");
      // Merge curated Caribbean/expedition offices when live coverage is empty or sparse
      const merged = await loadCapitaineriesV3(data?.features || []);
      setCapitaineries(merged);
      setCapitaineriesError(false);
      if (run?.id) {
        const n = merged?.features?.length || 0;
        const key = `capitaineries:${run.id}:${n}`;
        if (n && lastFitKeyRef.current !== key) {
          lastFitKeyRef.current = key;
          const points = latLngsFromFc(merged);
          if (points.length) setFitRunBounds({ ts: Date.now(), points });
        }
      }
    } catch {
      // Keep offices already shown. The panel says the load failed only when the list is empty.
      setCapitaineriesError(true);
    } finally {
      setCapitaineriesInFlight(false);
      setCapitaineriesLoaded(true);
    }
  }, []);

  // A failed refresh keeps a collection already on screen.
  const anchoragesRequestRef = useRef(0);
  const failAnchorages = useCallback((code) => {
    setAnchoragesErrorCode(code);
    setAnchoragesStatus((current) =>
      current === "ready" || current === "empty" ? current : "error",
    );
  }, []);
  const fetchAnchorages = useCallback(async () => {
    const request = ++anchoragesRequestRef.current;
    setAnchoragesStatus((current) =>
      current === "ready" || current === "empty" ? current : "loading",
    );
    try {
      const { data } = await api.get("/anchorages");
      if (request !== anchoragesRequestRef.current) return;
      const features =
        data?.type === "FeatureCollection" && Array.isArray(data.features) ? data.features : null;
      if (!features) {
        failAnchorages("INVALID_UPSTREAM_DATA");
        return;
      }
      setAnchorages({ type: "FeatureCollection", features });
      setAnchoragesErrorCode(null);
      setAnchoragesStatus(features.length === 0 ? "empty" : "ready");
    } catch (error) {
      if (request !== anchoragesRequestRef.current) return;
      failAnchorages(projectsErrorCode(error));
    }
  }, [failAnchorages]);

  // Science mode — GeoJSON comes from the live science_items collection
  // (non-destructive harvest); no per-run variant and no review filter.
  const fetchScience = useCallback(async () => {
    try {
      const { data } = await api.get("/science");
      setScience(data);
      setScienceError(false);
    } catch (e) {
      // Keep any data already shown; the panel only reports the failure when it has nothing to show.
      setScienceError(true);
    } finally {
      setScienceLoaded(true);
    }
  }, []);

  const fetchClimoMeta = useCallback(async (month, signal) => {
    try {
      const { data } = await api.get("/climatology/meta", { params: { month }, signal });
      if (signal.aborted) return;
      setClimoMeta(data);
      const st = data?.snapshot?.wave_stat;
      if (st === "mean") setClimoWaveStat("mean");
      else if (st === "p50_p90") {
        setClimoWaveStat((prev) => (prev === "mean" ? "p90" : prev));
      }
    } catch (e) {
      /* transient */
    }
  }, []);

  const zonesRequestRef = useRef(null);
  const fetchPoeZones = useCallback(async () => {
    zonesRequestRef.current?.abort();
    const controller = new AbortController();
    zonesRequestRef.current = controller;
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    setPoeZonesLoading(true);
    setPoeZonesError(null);
    try {
      const { data } = await api.get("/poe/zones", {
        params: showReviewRef.current ? { visible: true } : {},
        signal: bounded.signal,
      });
      if (!controller.signal.aborted) setPoeZones(data);
    } catch {
      if (!controller.signal.aborted)
        setPoeZonesError(bounded.signal.aborted ? "TIMEOUT" : "UPSTREAM_OUTAGE");
    } finally {
      bounded.clear();
      if (zonesRequestRef.current === controller) zonesRequestRef.current = null;
      if (!controller.signal.aborted) setPoeZonesLoading(false);
    }
  }, []);

  const fetchPoePorts = useCallback(
    async (force = false) => {
      setPoePorts(presetPorts);
    },
    [presetPorts],
  );
  useEffect(() => {
    setPoePorts(presetPorts);
    setAmpSites(presetMpas);
  }, [presetPorts, presetMpas]);

  // Lazy per-mode datasets (perf 2026-10): a dataset is "wanted" once
  // loaded, or when the current mode displays it.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const loadedRef = useRef(new Set());
  const isWanted = useCallback((key) => {
    if (loadedRef.current.has(key)) return true;
    return (MODE_DATASETS[modeRef.current] || []).includes(key);
  }, []);

  const refreshMapData = useCallback(() => {
    fetchProjects(true);
    // Only datasets already loaded (or shown by the current mode) — see
    // the lazy per-mode loading below.
    if (isWanted("capitaineries")) fetchCapitaineries(true);
    if (isWanted("poeZones")) fetchPoeZones();
    if (isWanted("poePorts")) fetchPoePorts(true);
    setMapEpoch((n) => n + 1);
  }, [fetchProjects, fetchCapitaineries, fetchPoeZones, fetchPoePorts, isWanted]);

  // Perf 2026-10 (Lighthouse mobile) — heavy per-mode datasets (marinas
  // ~15 MB, science ~8 MB, PoE ports ~0.8 MB, capitaineries, anchorages)
  // are fetched only when their mode is opened (or once loaded, refreshed by
  // the polls). Before, every visit parsed ~27 MB of GeoJSON and built every
  // Leaflet cluster at boot even though only the active mode is displayed.
  const DATASET_FETCHERS = useMemo(
    () => ({
      anchorages: fetchAnchorages,
      capitaineries: fetchCapitaineries,
      poeZones: fetchPoeZones,
      poePorts: fetchPoePorts,
      science: fetchScience,
    }),
    [fetchAnchorages, fetchCapitaineries, fetchPoeZones, fetchPoePorts, fetchScience],
  );

  useEffect(() => {
    for (const key of MODE_DATASETS[mode] || []) {
      if (loadedRef.current.has(key)) continue;
      loadedRef.current.add(key);
      DATASET_FETCHERS[key]();
    }
  }, [mode, DATASET_FETCHERS]);

  const hasPlace = Boolean(activePlace);
  useEffect(() => {
    if (!hasPlace || loadedRef.current.has("capitaineries")) return;
    loadedRef.current.add("capitaineries");
    fetchCapitaineries();
  }, [hasPlace, fetchCapitaineries]);

  // Admin console shows the anchorages count.
  useEffect(() => {
    if (view !== "audit" || loadedRef.current.has("anchorages")) return;
    loadedRef.current.add("anchorages");
    fetchAnchorages();
  }, [view, fetchAnchorages]);

  // Start the full catalogue asynchronously; the map and loading skeleton paint immediately.
  useEffect(() => {
    fetchStatus();
    fetchProjects();
    fetchSettings();
    // Tiny payload, drives the projects legend: no longer delayed now that
    // the heavy per-mode dumps are not fetched at boot.
    fetchCategories();
  }, [fetchStatus, fetchProjects, fetchSettings, fetchCategories]);

  useEffect(() => {
    const unlessReview = (fn) => () => {
      if (viewRef.current === "review") return;
      fn();
    };
    const ifWanted = (key, fn) => () => {
      if (!isWanted(key)) return;
      fn();
    };
    // Staggered polls (keep the UI fluid): full GeoJSON payloads are heavy;
    // panels force a targeted refresh as soon as a build finishes.
    const s = setInterval(fetchStatus, 4000);
    const p = setInterval(
      unlessReview(() => fetchProjects()),
      30000,
    );
    const c = setInterval(fetchCategories, 60000);
    const cap = setInterval(
      unlessReview(ifWanted("capitaineries", () => fetchCapitaineries())),
      60000,
    );
    const a = setInterval(unlessReview(ifWanted("anchorages", fetchAnchorages)), 120000);
    const sci = setInterval(unlessReview(ifWanted("science", fetchScience)), 180000);
    const z = setInterval(unlessReview(ifWanted("poeZones", fetchPoeZones)), 60000);
    const pp = setInterval(unlessReview(ifWanted("poePorts", () => fetchPoePorts())), 60000);
    return () => {
      clearInterval(s);
      clearInterval(p);
      clearInterval(c);
      clearInterval(cap);
      clearInterval(a);
      clearInterval(sci);
      clearInterval(z);
      clearInterval(pp);
    };
  }, [
    fetchStatus,
    fetchProjects,
    fetchCategories,
    fetchCapitaineries,
    fetchAnchorages,
    fetchScience,
    fetchPoeZones,
    fetchPoePorts,
    isWanted,
  ]);

  // Select a run to display (null = live map) for the current mode.
  const handleSelectMapRun = useCallback(
    (run) => {
      lastFitKeyRef.current = "";
      const next = { ...mapRunsRef.current, [mode]: run || null };
      mapRunsRef.current = next;
      setMapRuns(next);
    },
    [mode],
  );

  useEffect(() => {
    const run = mapRuns.amp;
    if (!run?.id) return;
    const n = ampSites?.features?.length || 0;
    const key = `amp:${run.id}:${n}`;
    if (n && lastFitKeyRef.current !== key) {
      lastFitKeyRef.current = key;
      const points = latLngsFromFc(ampSites);
      if (points.length) setFitRunBounds({ ts: Date.now(), points });
    }
  }, [ampSites, mapRuns]);

  // Selected run changed => immediately re-fetch the affected dataset.
  const prevMapRunsRef = useRef({});
  useEffect(() => {
    const prev = prevMapRunsRef.current;
    const next = mapRuns;
    prevMapRunsRef.current = next;
    const changed = Object.keys({ ...prev, ...next }).filter(
      (k) => (prev[k]?.id || null) !== (next[k]?.id || null),
    );
    if (!changed.length) return;
    if (changed.includes("projects")) fetchProjects(true);
    if (changed.includes("capitaineries")) fetchCapitaineries(true);
    if (changed.includes("formalities")) fetchPoePorts(true);
    if (changed.includes("amp")) setMapEpoch((n) => n + 1);
  }, [mapRuns, fetchProjects, fetchCapitaineries, fetchPoePorts]);

  const handleOpenCapitainerie = (id, lat, lon) => {
    if (lat == null || lat === "" || lon == null || lon === "") return;
    const office =
      harbormasters.find((item) => id != null && String(item.id) === String(id)) ??
      harbormasters.find((item) => item.lat === Number(lat) && item.lon === Number(lon));
    const place = toBridgedOffice(office, { id, lat, lon }, t("capitaineriesUnnamed"));
    onOpenPlaceAt(place, office ?? place);
    setFlyToCapitainerie({ id, lat, lon, ts: Date.now() });
  };

  const handleFlyToScience = useCallback((id, lat, lon, area = null) => {
    setFlyToScience({ id, lat, lon, area, ts: Date.now() });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchClimoMeta(climoMonth, controller.signal);
    return () => controller.abort();
  }, [climoMonth, fetchClimoMeta]);

  const changeClimoMonth = (month) => {
    if (month === climoMonth) return;
    setClimoMonth(month);
    setClimoPoint(null);
    setClimoMeta(null);
  };

  const handleSelectZone = useCallback(async (mrgid, _zoneName, bbox, anchor) => {
    if (mrgid != null && bbox?.length === 4) {
      setFlyToZone({ mrgid, bbox, anchor: anchor || null, ts: Date.now() });
    }
    if (
      mrgid != null &&
      Number(selectedZoneRef.current) === Number(mrgid) &&
      (zoneRequestRef.current || Number(zoneFicheRef.current?.mrgid) === Number(mrgid))
    )
      return;

    zoneRequestRef.current?.abort();
    zoneRequestRef.current = null;
    selectedZoneRef.current = mrgid ?? null;
    setSelectedZone(mrgid ?? null);
    setZoneFiche(null);
    setFicheError(null);
    setFicheLoading(mrgid != null);
    if (mrgid == null) {
      setFlyToZone(null);
      return;
    }

    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    zoneRequestRef.current = controller;
    try {
      const { data } = await api.get(`/poe/zones/${encodeURIComponent(mrgid)}`, {
        signal: bounded.signal,
      });
      if (!controller.signal.aborted) setZoneFiche(data);
    } catch {
      if (!controller.signal.aborted)
        setFicheError(bounded.signal.aborted ? "TIMEOUT" : "UPSTREAM_OUTAGE");
    } finally {
      bounded.clear();
      if (!controller.signal.aborted) {
        zoneRequestRef.current = null;
        setFicheLoading(false);
      }
    }
  }, []);

  useEffect(() => () => zoneRequestRef.current?.abort(), []);

  const handleFlyToAmp = useCallback(
    (id, lat, lon) => {
      if (lat == null || lon == null) return;
      const feature = presetMpas.features.find(
        (f) => createPlace(f, "mpa", "list")?.id === String(id),
      );
      if (feature) selectPlace(feature, "mpa", "list");
      setPanelOpen(false);
    },
    [presetMpas, selectPlace],
  );

  const anchoragesInArea = boundedFc(anchorages);
  const anchorageView =
    anchoragesStatus === "ready"
      ? anchoragesInArea.features.length > 0
        ? "ready"
        : "outside"
      : anchoragesStatus;
  const shownAnchorages = anchorageView === "ready" ? anchoragesInArea : EMPTY_FC;

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-abyss" data-mode={mode}>
      <Header
        lang={lang}
        setLang={setLang}
        view={view}
        setView={setView}
        showSettings={showSettings}
        setShowSettings={setShowSettings}
        status={status}
        t={t}
        basemap={basemap}
        setBasemap={setBasemap}
        mode={mode}
        setMode={setMode}
        mapRun={mapRuns[mode] || null}
        onSelectMapRun={handleSelectMapRun}
        isAdmin={isAdmin}
        showReview={showReview}
        onToggleShowReview={(on) => {
          setShowReview(on);
          refreshMapData();
        }}
      />
      <PresetBar
        shell={shell}
        lang={lang}
        t={t}
        stops={stops}
        onWorld={() => chooseVoyageView(() => shell.choosePreset("world"))}
        onStop={selectStop}
      />
      <div
        className="bi-workspace relative flex flex-1 min-h-0"
        data-panel-open={panelOpen}
        data-place-open={hasPlace}
      >
        <Button
          variant="ghost"
          className="bi-panel-toggle text-m-fg bg-m-shell"
          aria-expanded={panelOpen}
          aria-controls="bi-sidebar"
          onClick={() => setPanelOpen(!panelOpen)}
        >
          {panelOpen ? <X aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
          {t(panelOpen ? "hidePanel" : "showPanel")}
        </Button>
        <div id="bi-sidebar" className="bi-sidebar">
          {view !== "review" && mode === "projects" && (
            <SwarmPanel
              t={t}
              lang={lang}
              projects={projects}
              funders={funders}
              projectsState={projectsState}
              onRetryProjects={() => fetchProjects(true)}
              projectsRun={mapRuns.projects || null}
              funderFilter={funderFilter}
              setFunderFilter={setFunderFilter}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              categories={categories}
              categoryFilter={categoryFilter}
              setCategoryFilter={setCategoryFilter}
              onFlyTo={(id, lat, lon) => setFlyToProject({ id, lat, lon, ts: Date.now() })}
            />
          )}
          {view !== "review" && mode === "marinas" && (
            <MarinasPanel
              t={t}
              lang={lang}
              marinas={marinas}
              liveMarinas={liveMarinas}
              showAnchorages={showAnchorages}
              onToggleAnchorages={setShowAnchorages}
              anchoragesStatus={anchorageView}
              anchoragesCount={anchoragesInArea.features.length}
              anchoragesErrorCode={anchoragesErrorCode}
              onRetryAnchorages={fetchAnchorages}
              query={marinaQuery}
              onQuery={setMarinaQuery}
              isLoading={!liveMarinas && shell.states.marina === "loading"}
              error={!liveMarinas && shell.states.marina === "error"}
              onFlyTo={(_id, _lat, _lon, feature) => selectListFeature(feature, "marina")}
              onRefresh={shell.retry}
            />
          )}
          {view !== "review" && mode === "capitaineries" && (
            <CapitaineriesPanel
              t={t}
              lang={lang}
              capitaineries={capitaineries}
              onFlyTo={handleOpenCapitainerie}
              onRefresh={fetchCapitaineries}
              loading={capitaineriesInFlight || !capitaineriesLoaded}
              error={capitaineriesError}
              mapView={mapView}
            />
          )}
          {view !== "review" && mode === "formalities" && (
            <aside className="w-[360px] max-w-full min-h-0 shrink-0 flex flex-col bg-m-shell border-r border-m-line">
              <div className="shrink-0 px-4 py-2 border-b border-m-line">
                <div className="nav-group w-fit" role="group" aria-label={t("modeFormalities")}>
                  <button
                    type="button"
                    className="nav-tab"
                    aria-pressed={!zonesActive}
                    onClick={() => {
                      setFormalitiesTab("ports");
                      handleSelectZone(null);
                    }}
                  >
                    Ports
                  </button>
                  <button
                    type="button"
                    className="nav-tab"
                    aria-pressed={zonesActive}
                    onClick={() => setFormalitiesTab("zones")}
                  >
                    {lang === "fr" ? "Zones ZEE" : "EEZ Zones"}
                  </button>
                </div>
              </div>
              {!zonesActive ? (
                <PortPlaceList
                  data={presetPorts}
                  status={shell.states.port}
                  onSelect={(f) => selectListFeature(f, "port")}
                  onRetry={shell.retry}
                  lang={lang}
                  selectedId={activePlace?.type === "port" ? activePlace.id : null}
                />
              ) : selectedZone == null ? (
                <FormalitiesPanel
                  t={t}
                  lang={lang}
                  zones={poeZones}
                  zonesLoading={poeZonesLoading}
                  zonesError={poeZonesError}
                  onRetryZones={fetchPoeZones}
                  onSelectZone={handleSelectZone}
                />
              ) : (
                <div className="min-h-0 overflow-y-auto">
                  <button
                    type="button"
                    className="m-link mx-4 mt-2 min-h-7 text-xs"
                    onClick={() => handleSelectZone(null)}
                  >
                    {lang === "fr" ? "Toutes les zones ZEE" : "All EEZ zones"}
                  </button>
                  {!ficheLoading && !zoneFiche ? (
                    <div className="px-4 py-3">
                      <SourceLine
                        text={sourceErrorText(ficheError || "UPSTREAM_OUTAGE", lang)}
                        retryLabel={t("retry")}
                        onRetry={() => handleSelectZone(selectedZone)}
                        testId="poe-fiche-status"
                      />
                    </div>
                  ) : (
                    <ZoneFiche
                      t={t}
                      lang={lang}
                      fiche={zoneFiche}
                      loading={ficheLoading}
                      onSelectPlace={onOpenPlaceAt}
                    />
                  )}
                </div>
              )}
            </aside>
          )}
          {view !== "review" && mode === "amp" && (
            <AmpPanel
              t={t}
              lang={lang}
              sites={presetMpas}
              sitesLoading={shell.states.mpa === "loading"}
              sitesError={shell.states.mpa === "error"}
              onRetry={shell.retry}
              lfpFilter={ampLfpFilter}
              onLfpFilter={setAmpLfpFilter}
              onFlyTo={handleFlyToAmp}
            />
          )}
          {view !== "review" && mode === "science" && (
            <SciencePanel
              t={t}
              lang={lang}
              science={science}
              scienceWms={scienceWms}
              onToggleWms={toggleScienceWms}
              onOpenPlaceAt={onOpenPlaceAt}
              onFlyTo={handleFlyToScience}
              onRefresh={fetchScience}
              loading={!scienceLoaded}
              error={scienceError}
              sourceFilter={scienceSourceFilter}
              onSourceFilter={setScienceSourceFilter}
              viewport={marinaBbox}
            />
          )}
          {view !== "review" && mode === "climatology" && (
            <ClimatologyPanel
              t={t}
              lang={lang}
              month={climoMonth}
              onMonth={changeClimoMonth}
              filters={climoFilters}
              onToggleFilter={toggleClimoFilter}
              waveStat={climoWaveStat}
              onWaveStat={setClimoWaveStat}
              meta={climoMeta}
              point={climoPoint}
              coverage={climoCoverage}
              onRetry={() => setClimoReload((n) => n + 1)}
              onOpenPlaceAt={onOpenPlaceAt}
            />
          )}
        </div>
        <main className="flex-1 relative min-w-0">
          <div
            className={
              view === "map" ? "absolute inset-0" : "absolute inset-0 invisible pointer-events-none"
            }
            aria-hidden={view !== "map"}
          >
            <MapView
              mode={mode}
              preset={shell.preset}
              presetFitKey={shell.presetFitKey}
              expeditionRoute={route}
              onOpenStopover={selectStop}
              selectedStop={selectedStop}
              stopFitKey={shell.stopFitKey}
              fitKind={fitType || null}
              fitData={fitType ? shell.snapshots[fitType] : null}
              fitReady={!fitType || ["ok", "no-data"].includes(shell.states[fitType])}
              selectedPlace={activePlace}
              onSelectPlace={selectMapPlace}
              ampData={presetMpas}
              projects={projects}
              marinas={marinas}
              capitaineries={capitaineries}
              flyToCapitainerie={flyToCapitainerie}
              science={science}
              flyToScience={flyToScience}
              scienceWms={scienceWms}
              eoLayerIds={eoLayerIds}
              eoDateUtc={eoDateUtc}
              overlayOn={overlayOn}
              onOverlayNotice={setOverlayNotice}
              onNoaaEmpty={setNoaaEmpty}
              nauticalAllowed={nauticalAllowed}
              safetyM={safetyM}
              noaaAidsOn={noaaAidsOn}
              tsunamiOn={tsunamiOn}
              showReview={showReview}
              scienceSourceFilter={scienceSourceFilter}
              climoMonth={climoMonth}
              climoFilters={climoFilters}
              climoWaveStat={climoWaveStat}
              onClimoPoint={setClimoPoint}
              onClimoCoverage={setClimoCoverage}
              climoReload={climoReload}
              onMarinaViewport={setMarinaBbox}
              onMapView={mode === "capitaineries" ? setMapViewKey : undefined}
              ampLfpFilter={ampLfpFilter}
              anchorages={shownAnchorages}
              showAnchorages={anchorageView === "ready" && showAnchorages}
              poeZones={zonesActive ? poeZones.items : EMPTY_ZONES}
              poePorts={presetPorts}
              selectedZone={zonesActive ? selectedZone : null}
              lang={lang}
              onSelectZone={zonesActive ? handleSelectZone : undefined}
              flyToZone={zonesActive ? flyToZone : null}
              flyToAmp={flyToAmp}
              flyToProject={flyToProject}
              fitRunBounds={fitRunBounds}
              ampRunId={showReview ? null : mapRuns.amp?.id || null}
              onAmpSites={setAmpSites}
              zoneFiche={zonesActive ? zoneFiche : null}
              funderFilter={funderFilter}
              searchQuery={searchQuery}
              t={t}
              basemap={basemap}
              categories={categories}
              categoryFilter={categoryFilter}
              minZoom={settings?.min_zoom || 2}
              mapVisible={view === "map"}
              layoutKey={`${panelOpen}:${hasPlace}:${showSettings}`}
              mapRun={mapRuns[mode] || null}
            />
          </div>
          {view === "audit" ? (
            <AuditView
              t={t}
              lang={lang}
              mode={mode}
              status={status}
              refresh={() => {
                fetchStatus();
                fetchProjects();
              }}
              settings={settings}
              onSettingsSaved={fetchSettings}
              onPoeRefresh={() => {
                fetchPoeZones();
                fetchPoePorts(true);
              }}
              showAnchorages={showAnchorages}
              setShowAnchorages={setShowAnchorages}
              anchoragesCount={anchorages?.features?.length || 0}
            />
          ) : view === "review" ? (
            mode === "science" || mode === "climatology" ? (
              <div
                className="h-full flex items-center justify-center p-8"
                data-testid={
                  mode === "science"
                    ? "review-science-placeholder"
                    : "review-climatology-placeholder"
                }
              >
                <p className="max-w-md text-center text-sm text-slate-400 leading-relaxed">
                  {t(
                    mode === "science"
                      ? "reviewScienceUnavailable"
                      : "reviewClimatologyUnavailable",
                  )}
                </p>
              </div>
            ) : (
              <ReviewView t={t} lang={lang} mode={mode} onMapDirty={refreshMapData} />
            )
          ) : null}
        </main>
        {shownPlace && view === "map" && (
          <PlaceCard
            key={`${shownPlace.type}:${shownPlace.id}`}
            place={shownPlace}
            placeProps={localPlace?.properties ?? placeSourceProps}
            preset={shell.preset}
            lang={lang}
            t={t}
            onClose={closePlace}
            month={climoMonth}
            onMonth={changeClimoMonth}
            routeGeoJson={route}
          />
        )}
        {showSettings && (
          <SettingsPanel
            t={t}
            lang={lang}
            mode={mode}
            settings={settings}
            isAdmin={isAdmin}
            overlayOn={overlayOn}
            onToggleOverlay={setOverlayOn}
            scienceWms={scienceWms}
            onToggleWms={toggleScienceWms}
            eoLayerIds={eoLayerIds}
            eoDateUtc={eoDateUtc}
            onToggleEoLayer={toggleEoLayer}
            safetyM={safetyM}
            onSafetyM={setSafetyM}
            noaaAidsOn={noaaAidsOn}
            onToggleNoaaAids={setNoaaAidsOn}
            tsunamiOn={tsunamiOn}
            onToggleTsunami={setTsunamiOn}
            showNoaa={mode === "capitaineries"}
            overlayNotice={overlayNotice}
            noaaEmpty={noaaEmpty}
            onSaved={fetchSettings}
            // 2026-08-24 bug-fix — import router-callback receives the mode
            // that was actually imported so we only refresh the affected
            // dataset (never both, to avoid unnecessary re-fetches).
            onImported={(importedMode) => {
              if (importedMode === "marinas") shell.retry();
              else if (importedMode === "capitaineries") fetchCapitaineries(true);
              else if (importedMode === "science") fetchScience();
              else fetchProjects(true);
            }}
            onProjectsCleared={() => fetchProjects(true)}
            onClose={() => {
              setShowSettings(false);
              document.getElementById("bi-map-layers-toggle")?.focus();
            }}
            place={shownPlace ?? selectedStop}
            month={climoMonth}
            routeGeoJson={route}
            nauticalAllowed={nauticalAllowed}
          />
        )}
      </div>
      <NotForNavModal
        t={t}
        open={notForNavOpen}
        onAccept={() => {
          writeNotForNavAccepted(undefined, NOT_FOR_NAV_TEXT.title, NOT_FOR_NAV_TEXT.body);
          setNotForNavOk(true);
        }}
      />
    </div>
  );
}
