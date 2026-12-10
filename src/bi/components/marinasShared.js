const nameOf = (f) => String(f?.properties?.name ?? "").trim();
export function byNamedFirst(a, b) {
  const na = nameOf(a),
    nb = nameOf(b);
  if (!na !== !nb) return na ? -1 : 1;
  return na.localeCompare(nb, undefined, { sensitivity: "base" });
}

/** Same-name entries closer than this are one marina listed twice by the source. */
export const DEDUPE_DISTANCE_KM = 0.5;

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Name used to spot duplicates: case, spacing, quotes and punctuation ignored. "" when unnamed. */
export function normalizeMarinaName(name) {
  return String(name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[.,;:!?()[\]{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Kind of place when the source says it; entries of different kinds are never merged. */
const kindOf = (p) => String(p.kind ?? p.type ?? p.leisure ?? p.seamark_type ?? "");

/**
 * How much an entry tells the visitor. Only fields the marina snapshot keeps
 * (src/lib/marina-snapshot.ts) can score.
 */
export function marinaRichness(p = {}) {
  let score = 0;
  if (p.has_google_place) score += 8;
  if (p.website) score += 4;
  if (p.maps_place_url) score += 2;
  if (Array.isArray(p.svc) ? p.svc.length : p.svc) score += 2;
  for (const key of [
    "confidence_level",
    "canal_vhf",
    "tirant_eau_max_metres",
    "places_visiteurs",
    "services_disponibles",
  ]) {
    if (p[key] != null && p[key] !== "") score += 1;
  }
  return score;
}

/**
 * One row per marina when the source lists the same one twice: entries merge
 * only when both have the same real, non-empty normalised name (and the same
 * kind), within 500 m. Unnamed entries are always kept: a shared position is
 * not proof they are the same place. The richest entry of a group is kept, in
 * its original place in the list.
 */
export function dedupeNamedMarinas(features) {
  if (!Array.isArray(features) || features.length < 2) return features || [];
  const groupsByName = new Map(); // "kind|name" → [{ lat, lon, best, richness }]
  const groups = [];
  for (const f of features) {
    const p = f?.properties || {};
    const name = normalizeMarinaName(p.name);
    const [lon, lat] = f?.geometry?.coordinates || [];
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      groups.push({ best: f });
      continue;
    }
    const key = `${kindOf(p)}|${name}`;
    const candidates = groupsByName.get(key) || [];
    const richness = marinaRichness(p);
    const near = candidates.find((g) => haversineKm(lat, lon, g.lat, g.lon) <= DEDUPE_DISTANCE_KM);
    if (near) {
      if (richness > near.richness) {
        near.best = f;
        near.richness = richness;
      }
      continue;
    }
    const group = { lat, lon, best: f, richness };
    candidates.push(group);
    groupsByName.set(key, candidates);
    groups.push(group);
  }
  if (groups.length === features.length) return features;
  return groups.map((g) => g.best);
}

/** "2 duplicate entries hidden from this list (same name within 500 m)", EN or FR. */
export function duplicatesHiddenText(lang, n, format = String) {
  const count = format(n);
  if (lang === "fr") {
    return n === 1
      ? `${count} doublon masqué dans cette liste (même nom à moins de 500 m)`
      : `${count} doublons masqués dans cette liste (même nom à moins de 500 m)`;
  }
  return n === 1
    ? `${count} duplicate entry hidden from this list (same name within 500 m)`
    : `${count} duplicate entries hidden from this list (same name within 500 m)`;
}
