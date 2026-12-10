import type { MarinaV3Fields, PoeV3Fields } from "./bi-certified";

export type PlaceType = "port" | "marina" | "mpa";
export type Bbox = [number, number, number, number];
export interface Place {
  id: string;
  type: PlaceType;
  name: string;
  lat: number;
  lon: number;
  bbox: Bbox;
  selectionSource: "map" | "list" | "deep-link";
}
export const PRESETS = {
  "pr-usvi": {
    bbox: [-68.5, 17, -62.5, 19.5] as Bbox,
    en: "Puerto Rico + US Virgin Islands",
    fr: "Porto Rico + Îles Vierges américaines",
  },
  nyc: {
    bbox: [-74.35, 40.35, -73.55, 41.05] as Bbox,
    en: "New York / FloodNet",
    fr: "New York / FloodNet",
  },
  world: { bbox: [-180, -85, 180, 85] as Bbox, en: "World", fr: "Monde" },
};
export type PresetId = keyof typeof PRESETS;
export const resolvePreset = (value: string | undefined): PresetId => {
  if (value === "ny-floodnet") return "nyc";
  return value === "pr-usvi" || value === "nyc" ? value : "world";
};
export const PLACE_MODE = { port: "formalities", marina: "marinas", mpa: "amp" };
export function parsePlaceLink(value: string | undefined): { type: PlaceType; id: string } | null {
  if (!value) return null;
  const match = /^(port|marina|mpa):(.{1,160})$/.exec(value);
  const type = match?.[1],
    id = match?.[2];
  return id && (type === "port" || type === "marina" || type === "mpa") ? { type, id } : null;
}
export function containsPoint(bbox: Bbox, lon: number, lat: number) {
  const [w, s, e, n] = bbox;
  return lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
}

/**
 * Normalize a place name for use as a search keyword in HydroShare / SciX.
 * Removes segments after "/", "Jetty", "Port of", "Harbor", "Marina" etc.,
 * and keeps the core locality/territory name.
 * Example: "Road Town Jetty / Port of Road Town" → "Road Town"
 * Example: "Pier 25 Marina" → "Pier 25"
 * Example: "La Rochelle Port" → "La Rochelle"
 */
export function normalizePlaceKeyword(name: string): string {
  if (!name || typeof name !== "string") return "";
  // Split on "/" and take the first segment (most specific local name)
  const segments = name.split("/");
  const primary = (segments[0] ?? "").trim();
  // Remove common port/harbor/marina suffixes (case-insensitive, whole words)
  // But keep "Pier" when followed by a number (e.g. "Pier 25")
  // Keep "Port" at the start (e.g. "Portland") but remove at the end (e.g. "La Rochelle Port")
  const cleaned = primary
    .replace(/\b(jetty|dock|wharf|quay|terminal|port\s+of|harbor|harbour|marina)\b/gi, "")
    .replace(/\bpier\s+(?!\d)/gi, "")
    .replace(/\bport\b(?=\s*$)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  // If cleaning removed everything, fall back to the primary segment
  return cleaned || primary;
}

export interface PlaceFeature {
  type: "Feature";
  id?: string | number;
  geometry: { type: string; coordinates: unknown };
  properties: Record<string, unknown> & (PoeV3Fields | MarinaV3Fields);
}
function positions(value: unknown): [number, number][] {
  if (!Array.isArray(value)) return [];
  const [lon, lat] = value;
  if (typeof lon === "number" && typeof lat === "number") return [[lon, lat]];
  return value.flatMap(positions);
}
export function createPlace(
  feature: PlaceFeature,
  type: PlaceType,
  selectionSource: Place["selectionSource"],
  clicked?: { lat: number; lon: number },
): Place | null {
  const p = feature.properties || {};
  const id = p["id"] ?? p["site_id"] ?? p["osm_id"] ?? feature.id;
  if (id == null) return null;
  const points = positions(feature.geometry?.coordinates);
  const first = points[0];
  // Preserve source anchors exactly; a polygon without one uses the exact clicked position.
  const lat =
    typeof p["lat"] === "number"
      ? p["lat"]
      : feature.geometry.type === "Point"
        ? first?.[1]
        : (clicked?.lat ?? first?.[1]);
  const lon =
    typeof p["lon"] === "number"
      ? p["lon"]
      : feature.geometry.type === "Point"
        ? first?.[0]
        : (clicked?.lon ?? first?.[0]);
  if (
    lat == null ||
    lon == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    return null;
  const sourceBbox = p["source_bbox"];
  const bbox: Bbox =
    Array.isArray(sourceBbox) &&
    sourceBbox.length === 4 &&
    sourceBbox.every((v) => typeof v === "number" && Number.isFinite(v))
      ? [sourceBbox[0], sourceBbox[1], sourceBbox[2], sourceBbox[3]]
      : points.length
        ? [
            Math.min(...points.map((c) => c[0])),
            Math.min(...points.map((c) => c[1])),
            Math.max(...points.map((c) => c[0])),
            Math.max(...points.map((c) => c[1])),
          ]
        : [lon, lat, lon, lat];
  return {
    id: String(id),
    type,
    name: String(p["name"] || p["site_id"] || id),
    lat,
    lon,
    bbox,
    selectionSource,
  };
}
export const SECTION_IDS = ["water", "seismic", "tsunami", "floods", "datasets", "papers"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export type SectionState = {
  status: "loading" | "ok" | "no-data" | "error";
  data: unknown[];
  error: string | null;
  requestId: number;
};
export type SectionEvent =
  | { type: "load"; requestId: number }
  | { type: "success"; requestId: number; data: unknown[] }
  | { type: "error"; requestId: number; error: string };
export const emptySection = (): SectionState => ({
  status: "no-data",
  data: [],
  error: null,
  requestId: 0,
});
export function sectionTransition(state: SectionState, event: SectionEvent): SectionState {
  if (event.type === "load")
    return { status: "loading", data: [], error: null, requestId: event.requestId };
  if (state.status !== "loading" || event.requestId !== state.requestId) return state;
  return event.type === "error"
    ? { ...state, status: "error", error: event.error }
    : { ...state, status: event.data.length ? "ok" : "no-data", data: event.data, error: null };
}
