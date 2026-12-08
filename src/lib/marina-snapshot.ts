import { MARINA_LIMIT, parseBbox } from "./bi-relay-policy";

import { MARINA_V3_KEYS, type MarinaV3Fields } from "./bi-certified";
import { isHarbourOfficeMarinaName } from "./marina-eligibility";

const propertyKeys = [
  "id",
  "osm_id",
  "name",
  "website",
  "maps_url",
  "maps_place_url",
  "has_google_place",
  "svc",
  ...MARINA_V3_KEYS,
];

export interface MarinaFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: Record<string, unknown> & MarinaV3Fields;
}

export function projectMarinas(data: unknown): MarinaFeature[] {
  if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features))
    return [];
  return data.features.flatMap((f: unknown) => {
    if (!f || typeof f !== "object" || !("geometry" in f) || !("properties" in f)) return [];
    const g = f.geometry as { type?: string; coordinates?: unknown[] } | null;
    const p = f.properties as Record<string, unknown> | null;
    const lon = g?.coordinates?.[0],
      lat = g?.coordinates?.[1];
    if (g?.type !== "Point" || typeof lon !== "number" || typeof lat !== "number" || !p) return [];
    if (isHarbourOfficeMarinaName(p["name"])) return [];
    const properties: Record<string, unknown> = {};
    for (const key of propertyKeys) {
      if (p[key] != null) properties[key] = p[key];
    }
    return [
      {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [lon, lat] as [number, number] },
        properties,
      },
    ];
  });
}

const marinaName = (f: MarinaFeature) => String(f.properties["name"] ?? "").trim();
/** Named marinas first (A–Z), unnamed OpenStreetMap entries after, so the capped slice leads with names. */
export function byNamedFirst(a: MarinaFeature, b: MarinaFeature) {
  const na = marinaName(a),
    nb = marinaName(b);
  if (!na !== !nb) return na ? -1 : 1;
  return na.localeCompare(nb, undefined, { sensitivity: "base" });
}

export function selectMarinas(features: MarinaFeature[], params: URLSearchParams) {
  const bbox = params.has("bbox") ? parseBbox(params.get("bbox") || "") : undefined;
  const q = (params.get("q") || "").trim().toLocaleLowerCase();
  const limit = Math.min(MARINA_LIMIT, Number(params.get("limit") || MARINA_LIMIT));
  const matches = features
    .filter((f) => {
      const [lon, lat] = f.geometry.coordinates;
      // Search can find a marina outside the current viewport, then fly to it.
      if (q)
        return `${f.properties["name"] || ""} ${f.properties["osm_id"] || ""}`
          .toLocaleLowerCase()
          .includes(q);
      if (!bbox) return true;
      const [w, s, e, n] = bbox;
      return lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
    })
    .sort(byNamedFirst);
  return {
    type: "FeatureCollection",
    features: matches.slice(0, limit),
    total: features.length,
    matched: matches.length,
    returned: Math.min(matches.length, limit),
    limit,
    attribution: "© OpenStreetMap contributors (ODbL)",
    source: "Blue Intelligence published marina snapshot",
  };
}
