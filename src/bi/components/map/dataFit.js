/**
 * Bounds to frame a region's places instead of its whole preset box.
 *
 * A preset box is drawn wide on purpose (it must take in every place), so a
 * handful of ports can end up as two dots in the middle of the screen. When a
 * regional preset is chosen, the map first fits the box, then this frames the
 * points that actually loaded. World is never refitted: its box is the planet.
 *
 * Returns Leaflet-style [[south, west], [north, east]], or null when there is
 * nothing sensible to frame (no points, or the preset is World).
 */
export const MIN_SPAN_DEG = 0.05; // ≈ 5 km: a single port still gets context around it

export function dataFitBounds(collection, preset) {
  if (preset === "world") return null;
  const features = Array.isArray(collection?.features) ? collection.features : [];
  let s = Infinity,
    w = Infinity,
    n = -Infinity,
    e = -Infinity,
    count = 0;
  for (const f of features) {
    const c = f?.geometry?.type === "Point" ? f.geometry.coordinates : null;
    const lon = Number(c?.[0]),
      lat = Number(c?.[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      continue;
    s = Math.min(s, lat);
    n = Math.max(n, lat);
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    count++;
  }
  if (!count) return null;
  const padLat = Math.max(0, (MIN_SPAN_DEG - (n - s)) / 2);
  const padLon = Math.max(0, (MIN_SPAN_DEG - (e - w)) / 2);
  return [
    [s - padLat, w - padLon],
    [n + padLat, e + padLon],
  ];
}

/** Places each tab draws from its region snapshot. */
export const FIT_TYPE_BY_MODE = { formalities: "port", marinas: "marina", amp: "mpa" };
