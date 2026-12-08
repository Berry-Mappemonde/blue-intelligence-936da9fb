const nameOf = (f) => String(f?.properties?.name ?? "").trim();
export function byNamedFirst(a, b) {
  const na = nameOf(a),
    nb = nameOf(b);
  if (!na !== !nb) return na ? -1 : 1;
  return na.localeCompare(nb, undefined, { sensitivity: "base" });
}
