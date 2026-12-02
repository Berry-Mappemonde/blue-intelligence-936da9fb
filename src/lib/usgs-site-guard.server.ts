import type { Bbox } from "./places";
import type { RelayEntry, RelayStore } from "./relay-store";
import { UsgsError } from "./usgs-policy";
import type { UsFeature } from "./usgs-water";

/** FloodNet's tide gauge. The only site id the server may call without a prior discovery. */
export const USGS_BRIDGE_SITE = "USGS-01376562";

export function usgsDiscoveryCell(bbox: Bbox): string {
  const [west, south, east, north] = bbox;
  const lat = Math.round(((south + north) / 2) * 10) / 10;
  const span = west <= east ? east - west : 360 - west + east;
  const mid = west + span / 2;
  const wrapped = ((((mid + 180) % 360) + 360) % 360) - 180;
  const lon = Math.round(wrapped * 10) / 10;
  return `${lat.toFixed(1)},${lon.toFixed(1)}`;
}

export function usgsDiscoveredKey(cell: string) {
  return `usgs:v2:discovered:${cell}`;
}

function siteIdOf(feature: UsFeature): string | null {
  const raw =
    feature.properties["id"] ?? feature.properties["monitoring_location_id"] ?? feature.id;
  const id = typeof raw === "string" ? raw : "";
  return /^USGS-\d{1,20}$/.test(id) ? id : null;
}

/** Returns the server-held site id, or null when the visitor's id is not selected. */
export async function resolveUsgsSite(
  store: RelayStore,
  site: string,
  cell: string,
  now: number,
): Promise<string | null> {
  if (site === USGS_BRIDGE_SITE) return USGS_BRIDGE_SITE;
  let entry: RelayEntry | undefined;
  try {
    entry = await store.get(usgsDiscoveredKey(cell));
  } catch {
    throw new UsgsError("CACHE_UNAVAILABLE", 503, "USGS cache is unavailable");
  }
  if (!entry || entry.expires <= now) return null;
  let ids: unknown;
  try {
    ids = JSON.parse(entry.text);
  } catch {
    return null;
  }
  if (!Array.isArray(ids)) return null;
  const match = ids.find((id) => id === site);
  return typeof match === "string" && /^USGS-\d{1,20}$/.test(match) ? match : null;
}

export async function rememberUsgsSites(
  store: RelayStore,
  cell: string,
  features: UsFeature[],
  expires: number,
) {
  const ids = [
    ...new Set(
      features.flatMap((feature) => {
        const id = siteIdOf(feature);
        return id ? [id] : [];
      }),
    ),
  ].sort();
  const entry: RelayEntry = {
    text: JSON.stringify(ids),
    status: 200,
    headers: [["Content-Type", "application/json"]],
    expires,
  };
  try {
    await store.set(usgsDiscoveredKey(cell), entry);
  } catch {
    throw new UsgsError("CACHE_UNAVAILABLE", 503, "USGS cache is unavailable");
  }
}
