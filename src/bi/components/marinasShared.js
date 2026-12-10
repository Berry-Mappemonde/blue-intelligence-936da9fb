import { byMarinaListOrder, marinaListTier } from "@/lib/marina-name-rank";

export function byNamedFirst(a, b) {
  return byMarinaListOrder(a, b);
}

/** Place names stay as written. Descriptive labels get one plain title. Unnamed stay unnamed. */
export function marinaRowTitle(feature, t) {
  const properties = feature?.properties || {};
  const tier = marinaListTier(properties.name, properties.osm_id ?? properties.id);
  if (tier === 3) return t("marinasUnnamed");
  if (tier === 2) return t("marinasOtherMooring");
  const name = String(properties.name ?? "").trim();
  return name || t("marinasUnnamed");
}
