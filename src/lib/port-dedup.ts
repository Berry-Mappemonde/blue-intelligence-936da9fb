import { createPlace, type PlaceFeature } from "./places";

/**
 * Same facility entered twice under a different label. The name is one of the
 * published names, not a new label. Ids are the published catalogue ids.
 */
export const PORT_ALIAS_GROUPS: { ids: readonly string[]; name: string }[] = [
  {
    ids: ["5cf24c1f-0dbf-4fa0-826d-11171e2b1049", "4bd4d277-a27a-467d-b5ff-c9104d28f716"],
    name: "Porto de São Tomé (Baía de Ana Chaves)",
  },
  {
    ids: ["134cf67f-c331-4384-ad96-5628c779bc5a", "27d8036c-89e2-4a54-89f3-774b9a3d1f5a"],
    name: "Old Doha Port (Mina District Marina)",
  },
  {
    ids: ["a11e1625-a9e9-4bdc-b229-8a40bbd672ce", "c117bb1f-19ba-4e2c-b734-a9648e2660ad"],
    name: "Guanaja (Bonacca / El Cayo)",
  },
];

const aliasById = new Map<string, { key: string; name: string }>();
PORT_ALIAS_GROUPS.forEach((group, index) => {
  for (const id of group.ids) aliasById.set(id, { key: `alias:${index}`, name: group.name });
});

export function normalizePortLabel(name: unknown): string {
  return String(name ?? "")
    .trim()
    .toLocaleLowerCase()
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, "-")
    .replace(/\s+/g, " ");
}

/** Same place label at the same 4-decimal point, or a known alias of one facility. */
export function portDedupKey(feature: PlaceFeature): string | null {
  const id = String(feature.properties?.["id"] ?? "");
  const alias = aliasById.get(id);
  if (alias) return alias.key;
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

function unionUrls(left: PlaceFeature, right: PlaceFeature): string[] {
  const urls = [left, right].flatMap((feature) => {
    const value = feature.properties["source_urls"];
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string" && item.length > 0)
      : [];
  });
  return [...new Set(urls)];
}

/** Keeps the richer record and copies source URLs plus the alias's published name. */
function mergePorts(primary: PlaceFeature, secondary: PlaceFeature): PlaceFeature {
  const alias =
    aliasById.get(String(primary.properties["id"])) ??
    aliasById.get(String(secondary.properties["id"]));
  const sourceUrls = unionUrls(primary, secondary);
  const properties: Record<string, unknown> = { ...primary.properties };
  if (sourceUrls.length > 0) properties["source_urls"] = sourceUrls;
  if (alias) properties["name"] = alias.name;
  return { ...primary, properties };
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
    const featureWins =
      nextScore > currentScore ||
      (nextScore === currentScore && nextId.localeCompare(currentId) < 0);
    chosen.set(key, featureWins ? mergePorts(feature, current) : mergePorts(current, feature));
  }
  return [...chosen.values()];
}
