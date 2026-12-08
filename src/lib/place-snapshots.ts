import {
  containsPoint,
  createPlace,
  PRESETS,
  type PlaceFeature,
  type PlaceType,
  type PresetId,
} from "./places";
import { MARINA_V3_KEYS, POE_V3_KEYS } from "./bi-certified";
import { bviOfficialSourceUrls } from "./bvi-port-sources";
import { portCoverageBbox } from "./cbp-coverage";
import { isHarbourOfficeMarinaName } from "./marina-eligibility";
import { applyPortCoordinateFix } from "./port-coordinates";
import { dedupePortFeatures } from "./port-dedup";

export const SNAPSHOT_VERSION = "places-v1";
export const SNAPSHOT_MAX_BYTES = 500_000;
/** World ports are listed in full. This cap only stops a runaway collection. */
export const PORT_SNAPSHOT_MAX_BYTES = 2_000_000;
export const SNAPSHOT_TTL_SECONDS = 86_400;
export const SNAPSHOT_STALE_SECONDS = 604_800;
/**
 * Bumped so the next place-snapshot GET misses durable bi_snapshots rows.
 * Clients also send it as `gen`, so the browser/CDN URL changes with it.
 * Not part of /data/places-v1/.
 */
export const SNAPSHOT_CACHE_GEN = "20261207b";
export const SNAPSHOT_PATHS = { port: "/api/poe/ports", marina: "/api/marinas", mpa: "/api/amp" };
export interface PlaceSnapshot {
  type: "FeatureCollection";
  features: PlaceFeature[];
  snapshot: {
    version: string;
    generatedAt: string;
    source: string;
    preset: PresetId;
    placeType: PlaceType;
    total: number;
    returned: number;
    truncated: boolean;
    bytes: number;
    storageScope?: string;
  };
}
const propertyKeys = [
  "id",
  "site_id",
  "osm_id",
  "name",
  "lat",
  "lon",
  "mrgid",
  "zone_name",
  "city",
  "validated",
  "confidence",
  "source_urls",
  "extracted_at",
  "website",
  "maps_url",
  "maps_place_url",
  "has_google_place",
  "svc",
  "lfp",
  "designation",
  "country",
  "managing_authority",
  "manager_url",
  "visit_url",
  "geocode_source",
  "geocode_note",
  "limits",
  "drawback_office",
  "cbp_list",
  "licence",
];
export function buildPlaceSnapshot(
  data: unknown,
  type: PlaceType,
  preset: PresetId,
  generatedAt: string,
): PlaceSnapshot {
  if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features))
    throw new Error("Invalid source feature collection");
  const v3Keys = type === "port" ? POE_V3_KEYS : type === "marina" ? MARINA_V3_KEYS : [];
  const keys = [...propertyKeys, ...v3Keys];
  const projected = (data.features as PlaceFeature[]).flatMap((feature) => {
    const f = type === "port" ? applyPortCoordinateFix(feature) : feature;
    if (!f?.geometry || !f.properties) return [];
    if (type === "marina" && isHarbourOfficeMarinaName(f.properties["name"])) return [];
    const place = createPlace(f, type, "list");
    const bbox = type === "port" ? portCoverageBbox(preset) : PRESETS[preset].bbox;
    if (!place || !containsPoint(bbox, place.lon, place.lat)) return [];
    const properties: Record<string, unknown> = { id: place.id, lat: place.lat, lon: place.lon };
    const cbp = place.id.startsWith("cbp-101-3:");
    for (const key of keys) {
      // Published ports stay on the strict snapshot schema: numeric mrgid, no licence, no geocode_source.
      if (!cbp && key === "geocode_source") continue;
      if (f.properties[key] != null) properties[key] = f.properties[key];
    }
    const bviSources =
      type === "port" ? bviOfficialSourceUrls(properties["name"], properties["zone_name"]) : null;
    if (
      bviSources &&
      (!Array.isArray(properties["source_urls"]) || properties["source_urls"].length === 0)
    )
      properties["source_urls"] = bviSources;
    // Light MPA snapshots carry exact source anchors rather than expensive polygon rings.
    properties["source_bbox"] = place.bbox;
    return [
      {
        type: "Feature" as const,
        geometry: { type: "Point", coordinates: [place.lon, place.lat] },
        properties,
      },
    ];
  });
  const normalized = type === "port" ? dedupePortFeatures(projected) : projected;
  normalized.sort((a, b) => {
    const left = String(a.properties["id"]);
    const right = String(b.properties["id"]);
    const rank = (id: string) => (id.startsWith("cbp-101-3:") ? 0 : 1);
    return rank(left) - rank(right) || left.localeCompare(right);
  });
  const result: PlaceSnapshot = {
    type: "FeatureCollection",
    features: [],
    snapshot: {
      version: SNAPSHOT_VERSION,
      generatedAt,
      source: "Blue Intelligence published data",
      preset,
      placeType: type,
      total: normalized.length,
      returned: 0,
      truncated: false,
      bytes: 0,
    },
  };
  // Marina and protected-area snapshots stay inside SNAPSHOT_MAX_BYTES and say so when partial.
  // Port snapshots keep every port: the list renders snapshot.features and has no second page.
  const byteCap = type === "port" ? PORT_SNAPSHOT_MAX_BYTES : SNAPSHOT_MAX_BYTES;
  let size = new TextEncoder().encode(JSON.stringify(result)).length + 600;
  for (const f of normalized) {
    const next = new TextEncoder().encode(JSON.stringify(f)).length + 1;
    if (size + next > byteCap) break;
    result.features.push(f);
    size += next;
  }
  result.snapshot.returned = result.features.length;
  result.snapshot.truncated = result.features.length < normalized.length;
  for (let i = 0; i < 3; i++)
    result.snapshot.bytes = new TextEncoder().encode(JSON.stringify(result)).length;
  return result;
}
