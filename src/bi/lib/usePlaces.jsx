import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { createPlace, parsePlaceLink, resolvePreset, PLACE_MODE } from "@/lib/places";
import {
  BUNDLED_AFTER_MS,
  readBundledPlaceSnapshot,
  requestPlaceSnapshot,
} from "./placeSnapshotRequests";

const route = getRouteApi("/");
const empty = { type: "FeatureCollection", features: [] };
const emptySnapshots = { port: empty, marina: empty, mpa: empty };
const loadingStates = { port: "loading", marina: "loading", mpa: "loading" };
const typesByMode = { formalities: "port", marinas: "marina", amp: "mpa" };
export { BUNDLED_AFTER_MS };

export default function usePlaces(setMode, mode, projectsSettled) {
  const search = route.useSearch();
  const navigate = useNavigate({ from: "/" });
  const preset = resolvePreset(search.preset);
  const [revision, setRevision] = useState(0);
  // Bumped on every preset click, including the active one, so the map
  // re-fits the preset even when the URL does not change.
  const [presetFitKey, setPresetFitKey] = useState(0);
  const [stopFitKey, setStopFitKey] = useState(0);
  // The carousel click must know the stop before the URL search commits.
  const [pendingStopId, setPendingStopId] = useState(null);
  const urlStopId = /^escale:([a-z0-9-]+)$/.exec(search.place)?.[1] ?? null;
  const stopId = pendingStopId ?? urlStopId;
  const requestKey = `${preset}:${revision}`;
  const [result, setResult] = useState(null);
  const snapshots = result?.key === requestKey ? result.snapshots : emptySnapshots;
  const states = result?.key === requestKey ? result.states : loadingStates;
  const requests = useRef(null);
  const [place, setPlace] = useState(null);
  const [placeError, setPlaceError] = useState(false);
  const selection = useMemo(() => parsePlaceLink(search.place), [search.place]);
  const selectedSnapshot = selection && snapshots[selection.type];
  const selectedState = selection && states[selection.type];
  const visibleType = typesByMode[mode];
  const selectedType = selection?.type;

  useEffect(() => {
    const controller = new AbortController();
    requests.current = { controller, started: new Set() };
    setResult({ key: requestKey, snapshots: emptySnapshots, states: loadingStates });
    return () => controller.abort();
  }, [requestKey]);

  const loadSnapshot = useCallback(
    (type) => {
      const { controller, started } = requests.current;
      if (!type || started.has(type)) return;
      started.add(type);
      const { signal } = controller;
      const show = (data) => {
        if (signal.aborted) return;
        const status = data.features.length ? "ok" : "no-data";
        setResult((prev) => ({
          ...prev,
          snapshots: { ...prev.snapshots, [type]: data },
          states: { ...prev.states, [type]: status },
        }));
      };
      let bundled = null;
      const readBundled = () => (bundled ??= readBundledPlaceSnapshot(preset, type, signal));
      let liveSettled = false;
      const timer = setTimeout(() => {
        // liveLoading hides Retry: retrying now would only cancel the live request.
        readBundled().then(
          (data) => {
            if (!liveSettled) show({ ...data, snapshot: { ...data.snapshot, liveLoading: true } });
          },
          () => {},
        );
      }, BUNDLED_AFTER_MS);
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      requestPlaceSnapshot({ preset, type }, signal)
        .then(
          (data) => {
            liveSettled = true;
            clearTimeout(timer);
            show(data);
          },
          () => {
            liveSettled = true;
            clearTimeout(timer);
            signal.throwIfAborted();
            return readBundled().then(show);
          },
        )
        .catch(() => {
          if (!signal.aborted) {
            setResult((prev) => ({ ...prev, states: { ...prev.states, [type]: "error" } }));
          }
        });
    },
    [preset],
  );

  // Direct entry and a tab opened before prefetch get the same request immediately.
  useEffect(() => {
    loadSnapshot(visibleType);
    loadSnapshot(selectedType);
  }, [visibleType, selectedType, loadSnapshot, requestKey]);

  useEffect(() => {
    if (!projectsSettled) return undefined;
    const prefetch = () => {
      loadSnapshot("port");
      loadSnapshot("marina");
      loadSnapshot("mpa");
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(prefetch, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(prefetch, 400);
    return () => window.clearTimeout(id);
  }, [projectsSettled, loadSnapshot, requestKey]);

  useEffect(() => {
    if (pendingStopId && urlStopId === pendingStopId) setPendingStopId(null);
  }, [pendingStopId, urlStopId]);

  useEffect(() => {
    setPlaceError(false);
    if (!selection) {
      setPlace(null);
      return undefined;
    }
    const { type, id } = selection;
    const feature = selectedSnapshot.features.find(
      (f) => createPlace(f, type, "deep-link")?.id === id,
    );
    if (feature) {
      setPlace((prev) =>
        prev?.id === id && prev.type === type ? prev : createPlace(feature, type, "deep-link"),
      );
      setMode(PLACE_MODE[type]);
      return undefined;
    }
    if (selectedState === "loading") return undefined;
    const controller = new AbortController();
    setPlace(null);
    requestPlaceSnapshot({ preset, type, place: id }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const selected = data.features[0] ? createPlace(data.features[0], type, "deep-link") : null;
        setPlace(selected);
        setPlaceError(!selected);
        if (selected) {
          setMode(PLACE_MODE[type]);
          if (selectedSnapshot.snapshot?.storageScope !== "bundled") {
            setResult((prev) => ({
              ...prev,
              snapshots: {
                ...prev.snapshots,
                [type]: {
                  ...selectedSnapshot,
                  features: [...selectedSnapshot.features, data.features[0]],
                },
              },
            }));
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlaceError(true);
      });
    return () => controller.abort();
  }, [selection, selectedSnapshot, selectedState, preset, setMode]);
  const select = useCallback(
    (feature, type, source = "map", clicked) => {
      const next = createPlace(feature, type, source, clicked);
      if (!next) return;
      setPendingStopId(null);
      setPlace(next);
      setPlaceError(false);
      navigate({
        search: (prev) => ({ ...prev, preset, place: `${type}:${next.id}` }),
        replace: false,
      });
    },
    [navigate, preset],
  );
  const choosePreset = useCallback(
    (value) => {
      setPendingStopId(null);
      setPlace(null);
      setPresetFitKey((k) => k + 1);
      navigate({ search: (prev) => ({ ...prev, preset: value, place: "" }), replace: false });
    },
    [navigate],
  );
  const chooseStop = useCallback(
    (id) => {
      setPendingStopId(id);
      setPlace(null);
      if (urlStopId === id) setStopFitKey((k) => k + 1);
      navigate({
        search: (prev) => ({ ...prev, preset: "world", place: `escale:${id}` }),
        replace: false,
      });
    },
    [navigate, urlStopId],
  );
  const chooseBasemap = useCallback(
    (basemap) => {
      navigate({ search: (prev) => ({ ...prev, basemap }), replace: true });
    },
    [navigate],
  );
  const close = useCallback(() => {
    setPendingStopId(null);
    navigate({ search: (prev) => ({ ...prev, place: "" }) });
  }, [navigate]);
  return {
    preset,
    presetFitKey,
    stopId,
    stopFitKey,
    basemap: search.basemap,
    snapshots,
    states,
    place,
    placeError,
    select,
    choosePreset,
    chooseStop,
    chooseBasemap,
    close,
    retry: () => setRevision((v) => v + 1),
  };
}
