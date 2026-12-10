import type { OfficeV3Fields } from "./bi-certified";
import { officeName, officePhone, officeVhf } from "./office-contact";

/** English fallback for an office the source left unnamed; matches the map bubble's text. */
export const UNNAMED_OFFICE_EN = "Harbour office (unnamed)";

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface HarbormasterRecord extends OfficeV3Fields {
  id?: string | number;
  name?: string;
  lat: number;
  lon: number;
  vhf?: string | number | null;
  phone?: string | null;
  source?: string | null;
}

export interface NearestHarbormasterMatch {
  record: HarbormasterRecord;
  name: string;
  unnamed: boolean;
  distanceKm: number;
  vhf: string | null;
  phone: string | null;
  source: string;
  lat: number;
  lon: number;
}

const EARTH_RADIUS_KM = 6371.0088;

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  if (
    !Number.isFinite(a.lat) ||
    !Number.isFinite(a.lon) ||
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lon)
  ) {
    return Number.POSITIVE_INFINITY;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function findNearestHarbormaster(
  target: GeoPoint | null | undefined,
  records: HarbormasterRecord[] | null | undefined,
  maxRadiusKm = 5,
): NearestHarbormasterMatch | null {
  if (!target || !Array.isArray(records) || records.length === 0) return null;
  let best: NearestHarbormasterMatch | null = null;
  for (const rec of records) {
    if (!rec || !Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) continue;
    const dist = haversineDistanceKm(target, { lat: rec.lat, lon: rec.lon });
    if (dist <= maxRadiusKm && (!best || dist < best.distanceKm)) {
      const props = rec as unknown as Record<string, unknown>;
      const name = officeName(props);
      best = {
        record: rec,
        name: name ?? UNNAMED_OFFICE_EN,
        unnamed: name === null,
        distanceKm: Number(dist.toFixed(2)),
        // V3 records carry canal_vhf / telephone; vhf / phone are legacy.
        vhf: officeVhf(props) ?? officeVhf({ canal_vhf: rec.vhf }),
        phone: officePhone(props) ?? officePhone({ telephone: rec.phone }),
        source: (rec.source && String(rec.source).trim()) || "OSM",
        lat: rec.lat,
        lon: rec.lon,
      };
    }
  }
  return best;
}

export type BridgeSourceKind =
  "capitainerie" | "anchorage" | "science" | "climo" | "eez-port" | "mpa";

export interface BridgedPlaceInput {
  kind: BridgeSourceKind;
  id?: string | number;
  name?: string;
  lat: number;
  lon: number;
  source?: string;
  country?: string;
  vhf?: string | null;
  phone?: string | null;
  /** Translated name to show when the source has none (e.g. "Capitainerie (sans nom)"). */
  fallbackName?: string;
  /** ProtectedSeas fishing-restriction level. Read only for kind "mpa". */
  lfp?: unknown;
  designation?: string | null;
  managing_authority?: string | null;
  /**
   * Navigator link for an MPA. Omit it to use the public catalogue.
   * Null means this record has no ProtectedSeas link.
   */
  sourceUrl?: string | null;
}

/** Public ProtectedSeas Navigator catalogue. */
export const PROTECTED_SEAS_NAVIGATOR_URL = "https://navigatormap.org";

export type MpaFishingLevel = 1 | 2 | 3 | 4 | 5;

export interface MpaCardFields {
  lfp: MpaFishingLevel | null;
  designation: string | null;
  managing_authority: string | null;
  sourceUrl: string | null;
}

function readMpaText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text : null;
}

/** Published levels are 1–5. Zero, a blank, or a non-integer is missing. */
function readMpaLevel(value: unknown): MpaFishingLevel | null {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 1 || value > 5) return null;
    return value as MpaFishingLevel;
  }
  if (typeof value === "string" && /^[1-5]$/.test(value.trim())) {
    return Number(value.trim()) as MpaFishingLevel;
  }
  return null;
}

function isNavigatorUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return (
    host === "navigatormap.org" ||
    host === "www.navigatormap.org" ||
    host === "map.navigatormap.org" ||
    host === "protectedseas.net" ||
    host === "www.protectedseas.net"
  );
}

function readNavigatorLink(record: Record<string, unknown>): string | null {
  if ("sourceUrl" in record || "source_url" in record) {
    const raw = "sourceUrl" in record ? record["sourceUrl"] : record["source_url"];
    const text = readMpaText(raw);
    return text && isNavigatorUrl(text) ? text : null;
  }
  const source = readMpaText(record["source"]);
  if (source && isNavigatorUrl(source)) return source;
  return PROTECTED_SEAS_NAVIGATOR_URL;
}

/** Level, designation, authority and Navigator link for a protected-area card. */
export function mpaCardFields(record: Record<string, unknown> | null | undefined): MpaCardFields {
  const src = record && typeof record === "object" && !Array.isArray(record) ? record : {};
  return {
    lfp: readMpaLevel(src["lfp"]),
    designation: readMpaText(src["designation"]),
    managing_authority: readMpaText(src["managing_authority"]),
    sourceUrl: readNavigatorLink(src),
  };
}

/**
 * MPA card fields on the place the visitor already opened.
 * `toBridgedPlace` is the one call that reads the record. The original id stays.
 */
export function placeWithMpaCard<T extends Record<string, unknown>>(
  place: T,
  properties?: Record<string, unknown> | null,
): T & MpaCardFields {
  const props =
    properties && typeof properties === "object" && !Array.isArray(properties) ? properties : {};
  const merged: Record<string, unknown> = { ...props };
  for (const key of ["lfp", "designation", "managing_authority", "sourceUrl", "source_url"]) {
    if (place[key] !== undefined) merged[key] = place[key];
  }
  const hasSource = "sourceUrl" in merged || "source_url" in merged;
  const bridged = toBridgedPlace({
    kind: "mpa",
    ...(place["id"] != null ? { id: place["id"] as string | number } : {}),
    ...(typeof place["name"] === "string" ? { name: place["name"] } : {}),
    lat: Number(place["lat"]),
    lon: Number(place["lon"]),
    lfp: merged["lfp"],
    designation: typeof merged["designation"] === "string" ? merged["designation"] : null,
    managing_authority:
      typeof merged["managing_authority"] === "string" ? merged["managing_authority"] : null,
    ...(hasSource
      ? {
          sourceUrl: (merged["sourceUrl"] !== undefined
            ? merged["sourceUrl"]
            : merged["source_url"]) as string | null,
        }
      : {}),
  });
  const fields: MpaCardFields = {
    lfp: bridged?.lfp ?? null,
    designation: bridged?.designation ?? null,
    managing_authority: bridged?.managing_authority ?? null,
    sourceUrl: bridged?.sourceUrl ?? null,
  };
  return { ...place, ...fields };
}

export function toBridgedPlace(input: BridgedPlaceInput) {
  const lat = Number(input.lat);
  const lon = Number(input.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const safeId =
    input.id != null && String(input.id).trim() !== ""
      ? String(input.id).trim()
      : `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const fallbackNames: Record<BridgeSourceKind, string> = {
    capitainerie: UNNAMED_OFFICE_EN,
    anchorage: "Anchorage",
    science: "Oceanographic station",
    climo: `Coastal cell (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
    "eez-port": "Port of entry",
    mpa: "Marine protected area",
  };
  const placeType =
    input.kind === "mpa"
      ? "mpa"
      : input.kind === "eez-port"
        ? "port"
        : input.kind === "capitainerie" || input.kind === "anchorage"
          ? "marina"
          : "port";
  const mpa =
    input.kind === "mpa"
      ? mpaCardFields({
          lfp: input.lfp,
          designation: input.designation,
          managing_authority: input.managing_authority,
          ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
          ...(input.source !== undefined ? { source: input.source } : {}),
        })
      : null;
  const name = input.name && String(input.name).trim();
  return {
    id: `${input.kind}:${safeId}`,
    type: placeType,
    bridgeKind: input.kind,
    name: name || input.fallbackName?.trim() || fallbackNames[input.kind],
    unnamed: !name,
    lat,
    lon,
    source: input.kind === "mpa" ? "ProtectedSeas" : input.source || "Blue Intelligence",
    country: input.country || null,
    vhf: input.vhf || null,
    phone: input.phone || null,
    ...(mpa ?? {}),
  };
}

/**
 * Place card for a harbour office opened from the Offices list or map. Reads the
 * fields V3 publishes (canal_vhf, telephone), never invented ones.
 */
export function toBridgedOffice(
  office: Record<string, unknown> | null | undefined,
  at: { id?: string | number; lat: number | string; lon: number | string },
  fallbackName?: string,
) {
  const name = officeName(office);
  const source = office?.["source"];
  return toBridgedPlace({
    kind: "capitainerie",
    lat: Number(at.lat),
    lon: Number(at.lon),
    vhf: officeVhf(office),
    phone: officePhone(office),
    ...(at.id != null ? { id: at.id } : {}),
    ...(name ? { name } : {}),
    ...(fallbackName ? { fallbackName } : {}),
    ...(typeof source === "string" && source.trim() ? { source } : {}),
  });
}

export function buildWorldMarinasQueryUrl(params: {
  bbox?: [number, number, number, number] | null;
  q?: string;
  limit?: number;
}): string {
  const sp = new URLSearchParams();
  sp.set("limit", String(Math.min(250, Math.max(1, params.limit ?? 250))));
  if (params.bbox && params.bbox.length === 4 && params.bbox.every(Number.isFinite)) {
    sp.set("bbox", params.bbox.map((n) => n.toFixed(4)).join(","));
  }
  if (params.q && params.q.trim() !== "") {
    sp.set("q", params.q.trim());
  }
  return `/api/marinas?${sp.toString()}`;
}
