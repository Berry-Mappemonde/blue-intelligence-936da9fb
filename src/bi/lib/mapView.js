/**
 * The map's visible area, as list panels need it: the real Leaflet bounds
 * plus the zoom, sent up from MapView on `moveend` only.
 *
 * Kept as a short string in React state ("w,s,e,n,z"), so a moveend that
 * lands on the same view does not re-render the app.
 */

const round = (n, digits) => Number(n.toFixed(digits));

/** Leaflet map → "w,s,e,n,z", or null when the map has no usable bounds yet. */
export function mapViewKey(map) {
  if (!map || typeof map.getBounds !== "function") return null;
  const b = map.getBounds();
  const zoom = map.getZoom();
  const parts = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth(), zoom];
  if (!parts.every(Number.isFinite)) return null;
  return [...parts.slice(0, 4).map((n) => round(n, 4)), round(zoom, 2)].join(",");
}

/** "w,s,e,n,z" → { west, south, east, north, zoom }, or null. */
export function parseMapView(key) {
  if (typeof key !== "string" || !key) return null;
  const parts = key.split(",").map((part) => (part.trim() ? Number(part) : NaN));
  if (parts.length !== 5 || !parts.every(Number.isFinite)) return null;
  const [west, south, east, north, zoom] = parts;
  return { west, south, east, north, zoom };
}

const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** True when the point is inside the view's bounds (antimeridian-safe). */
export function viewContains(view, lat, lon) {
  if (!view || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < view.south || lat > view.north) return false;
  if (view.east - view.west >= 360) return true;
  const west = wrapLon(view.west);
  const east = wrapLon(view.east);
  const x = wrapLon(lon);
  return west <= east ? x >= west && x <= east : x >= west || x <= east;
}
