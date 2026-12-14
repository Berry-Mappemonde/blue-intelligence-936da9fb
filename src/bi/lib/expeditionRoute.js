import { useEffect, useMemo, useState } from "react";
import api from "../api";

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
