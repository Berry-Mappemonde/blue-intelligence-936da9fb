import { createPlace } from "@/lib/places";

/** Official port of entry must sit inside this coastal radius to count as the stop. */
export const STOPOVER_POE_RADIUS_KM = 8;

function foldName(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Whole-word phrase match, so "Europa" does not claim "European Harbour". */
function namesCorrespond(stopName, portName) {
  const stop = foldName(stopName);
  const port = foldName(portName);
  if (stop.length < 4 || !port) return false;
  if (port === stop) return true;
  const stopWords = stop.split(" ");
  const portWords = port.split(" ");
  for (let i = 0; i <= portWords.length - stopWords.length; i += 1) {
    if (stopWords.every((word, index) => portWords[i + index] === word)) return true;
  }
  return false;
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const radius = 6371;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Berry-Mappemonde stopover card. Coordinates are the route point, unchanged. */
export function expeditionPlace(stop) {
  return {
    id: `escale:${stop.id}`,
    type: "expedition",
    bridgeKind: "expedition",
    name: stop.name,
    lat: stop.lat,
    lon: stop.lon,
    bbox: [stop.lon, stop.lat, stop.lon, stop.lat],
    selectionSource: "list",
  };
}

/**
 * Official port already in memory, within 8 km, whose normalized name contains
 * the stop as a phrase. Closest name match wins. No network read.
 */
export function matchStopoverPort(stop, features) {
  if (!stop || !Array.isArray(features)) return null;
  let best = null;
  for (const feature of features) {
    const place = createPlace(feature, "port", "list");
    if (!place || !namesCorrespond(stop.name, place.name)) continue;
    const km = distanceKm(stop.lat, stop.lon, place.lat, place.lon);
    if (km > STOPOVER_POE_RADIUS_KM) continue;
    if (!best || km < best.km) best = { place, feature, km };
  }
  return best;
}

export function placeForStopover(stop, portFeatures) {
  const matched = matchStopoverPort(stop, portFeatures);
  if (!matched) return { place: expeditionPlace(stop), properties: null };
  return { place: matched.place, properties: matched.feature?.properties ?? null };
}
