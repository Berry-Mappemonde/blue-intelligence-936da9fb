import { useCallback, useEffect, useMemo, useState } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import api from "../api";
import { createPlace, parsePlaceLink, resolvePreset, PLACE_MODE } from "@/lib/places";

const route = getRouteApi("/");
const empty = { type: "FeatureCollection", features: [] };
export default function usePlaces(setMode) {
  const search = route.useSearch();
  const navigate = useNavigate({ from: "/" });
  const preset = resolvePreset(search.preset);
  const [snapshots, setSnapshots] = useState({ port: empty, marina: empty, mpa: empty });
  const [states, setStates] = useState({ port: "loading", marina: "loading", mpa: "loading" });
  const [revision, setRevision] = useState(0);
  const [place, setPlace] = useState(null);
  const [placeError, setPlaceError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setSnapshots({ port: empty, marina: empty, mpa: empty });
    setStates({ port: "loading", marina: "loading", mpa: "loading" });
    for (const type of ["port", "marina", "mpa"]) {
      api.get("/place-snapshot", { params: { preset, type }, signal: controller.signal, timeout: 75000 })
        .then(({ data }) => {
          if (controller.signal.aborted) return;
          setSnapshots(prev => ({ ...prev, [type]: data }));
          setStates(prev => ({ ...prev, [type]: data.features.length ? "ok" : "no-data" }));
        }).catch(() => { if (!controller.signal.aborted) setStates(prev => ({ ...prev, [type]: "error" })); });
    }
    return () => controller.abort();
  }, [preset, revision]);
  const selection = useMemo(() => parsePlaceLink(search.place), [search.place]);
  useEffect(() => {
    setPlaceError(false);
    if (!selection) { setPlace(null); return undefined; }
    const { type, id } = selection;
    const feature = snapshots[type].features.find(f => createPlace(f, type, "deep-link")?.id === id);
    if (feature) {
      setPlace(prev => prev?.id === id && prev.type === type ? prev : createPlace(feature, type, "deep-link"));
      setMode(PLACE_MODE[type]);
      return undefined;
    }
    if (states[type] === "loading") return undefined;
    const controller = new AbortController();
    setPlace(null);
    api.get("/place-snapshot", { params: { preset, type, place: id }, signal: controller.signal, timeout: 75000 }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const selected = data.features[0] ? createPlace(data.features[0], type, "deep-link") : null;
      setPlace(selected); setPlaceError(!selected);
      if (selected) {
        setMode(PLACE_MODE[type]);
        setSnapshots(prev => ({ ...prev, [type]: { ...prev[type], features: [...prev[type].features, data.features[0]] } }));
      }
    }).catch(() => { if (!controller.signal.aborted) setPlaceError(true); });
    return () => controller.abort();
  }, [selection, snapshots, states, preset, setMode]);
  const select = useCallback((feature, type, source = "map", clicked) => {
    const next = createPlace(feature, type, source, clicked);
    if (!next) return;
    setPlace(next); setPlaceError(false);
    navigate({ search: prev => ({ ...prev, preset, place: `${type}:${next.id}` }), replace: false });
  }, [navigate, preset]);
  const choosePreset = useCallback(value => {
    setPlace(null);
    navigate({ search: prev => ({ ...prev, preset: value, place: "" }), replace: false });
  }, [navigate]);
  const close = useCallback(() => navigate({ search: prev => ({ ...prev, place: "" }) }), [navigate]);
  return { preset, snapshots, states, place, placeError, select, choosePreset, close, retry: () => setRevision(v => v + 1) };
}