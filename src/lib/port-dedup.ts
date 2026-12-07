import { createPlace, type PlaceFeature } from "./places";

export function normalizePortLabel(name: unknown): string {
  return String(name ?? "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

/** Same place label at the same 4-decimal point — typical when two catalogues share a Marine Regions row. */
export function portDedupKey(feature: PlaceFeature): string | null {
  const place = createPlace(feature, "port", "list");
  if (!place) return null;
  const name = normalizePortLabel(place.name);
  if (!name) return null;
  const lon = Math.round(place.lon * 10_000) / 10_000;
  const lat = Math.round(place.lat * 10_000) / 10_000;
  return `${name}\t${lon}\t${lat}`;
}

function portKeepScore(feature: PlaceFeature): number {
  const id = String(feature.properties["id"] ?? "");
  const properties = feature.properties;
  let score = 0;
  if (id.startsWith("cbp-101-3:")) score += 1_000;
  if (properties["validated"] === true) score += 100;
  if (Array.isArray(properties["source_urls"])) score += properties["source_urls"].length;
  if (properties["geocode_note"]) score += 1;
  return score;
}

export function dedupePortFeatures(features: PlaceFeature[]): PlaceFeature[] {
  const chosen = new Map<string, PlaceFeature>();
  for (const feature of features) {
    const key = portDedupKey(feature);
    if (!key) {
      chosen.set(`__missing:${chosen.size}`, feature);
      continue;
    }
    const current = chosen.get(key);
    if (!current) {
      chosen.set(key, feature);
      continue;
    }
    const nextScore = portKeepScore(feature);
    const currentScore = portKeepScore(current);
    const nextId = String(feature.properties["id"] ?? "");
    const currentId = String(current.properties["id"] ?? "");
    if (nextScore > currentScore || (nextScore === currentScore && nextId.localeCompare(currentId) < 0)) {
      chosen.set(key, feature);
    }
  }
  return [...chosen.values()];
}