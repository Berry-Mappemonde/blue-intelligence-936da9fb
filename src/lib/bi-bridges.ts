import type { OfficeV3Fields } from "./bi-certified";
import { officeName, officePhone, officeVhf, officeHasContact } from "./office-contact";

/** English fallback for an office the source left unnamed; matches the map bubble's text. */
export const UNNAMED_OFFICE_EN = "Harbour office (unnamed)";

/**
 * Rank for harbormaster selection: named (especially curated with contact) first,
 * then unnamed with contact, then the rest. Lower is better.
 */
function harbormasterRank(props: Record<string, unknown>): number {
  const name = officeName(props);
  const hasContact = officeHasContact(props);
  const isCurated = String(props?.["source"] || "").includes("curated");
  if (name && isCurated && hasContact) return 0;
  if (name && isCurated) return 1;
  if (name && hasContact) return 2;
  if (name) return 3;
  if (hasContact) return 4;
  return 5;
}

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
  let bestRank = Number.POSITIVE_INFINITY;
  let bestDist = Number.POSITIVE_INFINITY; // raw, not the 2-decimal distanceKm
  for (const rec of records) {
    if (!rec || !Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) continue;
    const dist = haversineDistanceKm(target, { lat: rec.lat, lon: rec.lon });
    if (dist > maxRadiusKm) continue;
    const props = rec as unknown as Record<string, unknown>;
    const rank = harbormasterRank(props);
    const name = officeName(props);
    if (!best || rank < bestRank || (rank === bestRank && dist < bestDist)) {
      bestRank = rank;
      bestDist = dist;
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

/**
 * A catalogue record whose bounding box spans more than this (in degrees of
 * latitude or longitude) describes an area, not a point. Its map position is
 * only the centre of that box, so it must not open a coastal card there.
 */
export const SCIENCE_POINT_MAX_SPAN_DEG = 1;

export interface ScienceArea {
  south: number;
  north: number;
  west: number;
  east: number;
}

/**
 * The area a science record covers, when its bbox ([west, south, east, north])
 * is wider or taller than SCIENCE_POINT_MAX_SPAN_DEG. Null for a true point or a
 * small box. Example: the Azur Buoy record sends [7.83, -90, 180, 90], so its
 * centre (0°, 93.915°) is on the equator, nowhere near the buoy.
 */
export function scienceWideArea(props: { bbox?: unknown } | null | undefined): ScienceArea | null {
  const bbox = props?.bbox;
  if (!Array.isArray(bbox) || bbox.length !== 4) return null;
  const west = Number(bbox[0]);
  const south = Number(bbox[1]);
  const east = Number(bbox[2]);
  const north = Number(bbox[3]);
  if (![west, south, east, north].every(Number.isFinite)) return null;
  const tall = Math.abs(north - south) > SCIENCE_POINT_MAX_SPAN_DEG;
  const wide = Math.abs(east - west) > SCIENCE_POINT_MAX_SPAN_DEG;
  return tall || wide ? { south, north, west, east } : null;
}

/**
 * Boxes wider or taller than this are ocean- or globe-scale (e.g. the Azur Buoy
 * record's [7.83, -90, 180, 90]): their centre says nothing about where the data
 * is, so the map draws no dot for them. Smaller boxes keep their dot, which the
 * list and card label as the approximate centre of the dataset area.
 */
export const SCIENCE_MAP_HIDE_SPAN_DEG = 45;

/** True when a record's box is too large for its centre to be drawn as a map dot. */
export function scienceHidesMapDot(props: { bbox?: unknown } | null | undefined): boolean {
  const area = scienceWideArea(props);
  if (!area) return false;
  return (
    Math.abs(area.north - area.south) > SCIENCE_MAP_HIDE_SPAN_DEG ||
    Math.abs(area.east - area.west) > SCIENCE_MAP_HIDE_SPAN_DEG
  );
}

/**
 * True when a science record's bbox has any extent (west != east or south !=
 * north): its lat/lon is then the centre of a dataset area, not a measured point.
 */
export function scienceHasBox(props: { bbox?: unknown } | null | undefined): boolean {
  const bbox = props?.bbox;
  if (!Array.isArray(bbox) || bbox.length !== 4) return false;
  if (bbox.some((v) => v == null || v === "")) return false;
  const [west, south, east, north] = bbox.map(Number);
  if (![west, south, east, north].every(Number.isFinite)) return false;
  return west !== east || south !== north;
}

/**
 * "lat -90 to 90, lon 7.83 to 180" (FR: "lat -90 à 90, lon 7,83 à 180"): the area
 * a wide record covers, from its bbox.
 */
export function formatScienceArea(area: ScienceArea, lang: string = "en"): string {
  const fr = lang === "fr";
  const n = (v: number) => {
    const text = String(Number(v.toFixed(2)));
    return fr ? text.replace(".", ",") : text;
  };
  const to = fr ? "à" : "to";
  return `lat ${n(area.south)} ${to} ${n(area.north)}, lon ${n(area.west)} ${to} ${n(area.east)}`;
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
  /** The lat/lon is the centre of a dataset's area, not a measured point. */
  areaCentre?: boolean;
}

/** Public ProtectedSeas Navigator catalogue. */
export const PROTECTED_SEAS_NAVIGATOR_URL = "https://navigatormap.org";

export type MpaFishingLevel = 0 | 1 | 2 | 3 | 4 | 5;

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

/** Integer 0–5 only. A blank or a non-integer is missing, never level 0. */
function readMpaLevel(value: unknown): MpaFishingLevel | null {
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 0 || value > 5) return null;
    return value as MpaFishingLevel;
  }
  if (typeof value === "string" && /^[0-5]$/.test(value.trim())) {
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
    ...(input.areaCentre ? { areaCentre: true } : {}),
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
