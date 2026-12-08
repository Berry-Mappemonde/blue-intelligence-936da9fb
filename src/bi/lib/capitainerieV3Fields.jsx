import curatedData from "./curatedCapitaineries.json";

/**
 * Client-side loader for V3 Capitaineries data.
 * Merges live `/api/capitaineries` response with the 18 curated Caribbean/expedition offices.
 * Deduplicates by `_id` / `id` — curated entries only fill gaps where live coverage is empty/sparse.
 */
export async function loadCapitaineriesV3(liveFeatures = []) {
  const liveById = new Map();
  for (const f of liveFeatures) {
    const p = f.properties || {};
    const id = p._id || p.id || p.osm_id || p.shom_id || p.noaa_id;
    if (id) liveById.set(String(id), f);
  }

  // Curated entries are authoritative for their _id; they only apply when no live entry exists.
  const curatedFeatures = curatedData.map((c) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [c.lon, c.lat] },
    properties: {
      ...c,
      id: c._id,
      kind: "capitainerie",
      source: "curated",
      curated: true,
      not_for_navigation: true,
    },
  }));

  // Merge: live entries take precedence; curated entries fill gaps.
  const merged = [...liveFeatures];
  for (const curated of curatedFeatures) {
    const id = curated.properties._id;
    if (!liveById.has(id)) {
      merged.push(curated);
    }
  }

  return { type: "FeatureCollection", features: merged };
}

/**
 * Format confidence level for display (EN/FR).
 */
export function formatConfidenceLevel(level, t) {
  if (!level) return null;
  const key = `capitainerieConfidence${level}`;
  return t(key) || level;
}

/**
 * Format official_evidence for display (EN/FR).
 * Returns an array of { label, value } pairs for non-null fields.
 */
export function formatOfficialEvidence(evidence, t) {
  if (!evidence || typeof evidence !== "object") return [];
  const out = [];
  if (evidence.quote)
    out.push({ label: t("capitainerieOfficialEvidenceQuote"), value: evidence.quote });
  if (evidence.url) out.push({ label: t("capitainerieOfficialEvidenceUrl"), value: evidence.url });
  if (evidence.act_title)
    out.push({ label: t("capitainerieOfficialEvidenceAct"), value: evidence.act_title });
  if (evidence.verified_at)
    out.push({ label: t("capitainerieOfficialEvidenceVerified"), value: evidence.verified_at });
  return out;
}

/**
 * Format has_clearance_desk for display (EN/FR).
 */
export function formatHasClearanceDesk(value, t) {
  if (value === true) return t("yes") || "Yes";
  if (value === false) return t("no") || "No";
  return null;
}
