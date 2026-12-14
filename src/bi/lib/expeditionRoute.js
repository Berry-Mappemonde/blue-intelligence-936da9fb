import { useEffect, useMemo, useState } from "react";
import api from "../api";

/** Load the expedition route GeoJSON (for use in pure functions). */
export async function loadExpeditionRoute() {
  try {
    const { data } = await api.get("/route");
    if (!Array.isArray(data?.features) || !data.features.length) return null;
    return data;
  } catch {
    try {
      const response = await fetch("/data/expedition-route.geojson");
      if (!response.ok) return null;
      return response.json();
    } catch {
      return null;
    }
  }
}

/** Synchronous version using the preloaded GeoJSON from the public folder (for SSR/test). */
export function getExpeditionRouteSync() {
  if (typeof window === "undefined") return null;
  try {
    // This is a fallback - in practice the route is loaded via loadExpeditionRoute
    // For pure functions, pass the route explicitly via context.
    return null;
  } catch {
    return null;
  }
}

export function expeditionStopId(name) {
  return String(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
}

export function expeditionStops(route) {
  const stops = new Map();
  for (const { properties, geometry } of route?.features ?? []) {
    if (properties?.point_type !== "escale" || geometry?.type !== "Point") continue;
    const [lon, lat] = geometry.coordinates;
    const name = properties.name?.split(" (")[0];
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const id = expeditionStopId(name);
    // The GeoJSON repeats La Rochelle at the end to close the route.
    if (!stops.has(id)) stops.set(id, { id, name, fullName: properties.name, lat, lon });
  }
  return [...stops.values()];
}

export function useExpeditionRoute() {
  const [route, setRoute] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api
      .get("/route", { signal })
      .then(({ data }) => {
        if (!Array.isArray(data?.features) || !data.features.length)
          throw new Error("Missing expedition route");
        return data;
      })
      .catch(async () => {
        signal.throwIfAborted();
        const response = await fetch("/data/expedition-route.geojson", { signal });
        if (!response.ok) throw new Error("Expedition route unavailable");
        return response.json();
      })
      .then((data) => {
        if (!signal.aborted) setRoute(data);
      })
      .catch(() => {
        /* The map and other layers remain available. */
      });
    return () => controller.abort();
  }, []);
  const stops = useMemo(() => expeditionStops(route), [route]);
  return { route, stops };
}
