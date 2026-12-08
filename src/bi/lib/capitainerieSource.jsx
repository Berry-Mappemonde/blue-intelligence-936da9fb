/** OSM / SHOM / NOAA / Curated source label (possibly combined). */
export function formatCapitainerieSource(source, t) {
  const raw = String(source || "openstreetmap");
  const parts = raw === "openstreetmap" ? ["osm"] : raw.replace(/openstreetmap/g, "osm").split("+");
  const label = (part) => {
    if (part === "osm") return t("marinasSourceOSM");
    if (part === "shom") return t("marinasSourceSHOM");
    if (part === "noaa") return t("marinasSourceNOAA");
    if (part === "curated") return t("marinasSourceCurated");
    return part;
  };
  return parts.map(label).join(" + ");
}
