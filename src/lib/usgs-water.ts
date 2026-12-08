import type { Bbox } from "./places";
export const WATER_PARAMETERS = [
  "00060",
  "00065",
  "62620",
  "00010",
  "00095",
  "63680",
  "00480",
] as const;
export type WaterParameter = (typeof WATER_PARAMETERS)[number];
export const WATER_LABELS: Record<string, { en: string; fr: string }> = {
  "00060": { en: "Discharge", fr: "Débit" },
  "00065": { en: "Gage height", fr: "Hauteur limnimétrique" },
  "62620": { en: "Tidal elevation · NAVD88", fr: "Élévation de marée · NAVD88" },
  "00010": { en: "Water temperature", fr: "Température de l’eau" },
  "00095": { en: "Specific conductance", fr: "Conductivité spécifique" },
  "63680": { en: "Turbidity", fr: "Turbidité" },
  "00480": { en: "Salinity", fr: "Salinité" },
};
export function convertWaterValue(code: string, raw: unknown, unit: string) {
  const value =
    typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  if (!Number.isFinite(value)) return { value: null, unit, rawValue: raw, rawUnit: unit };
  const feet = unit === "ft";
  const cubicFeet = ["ft3/s", "ft^3/s", "ft³/s"].includes(unit);
  return {
    value:
      code === "00060" && cubicFeet
        ? value * 0.0283168
        : (code === "00065" || code === "62620") && feet
          ? value * 0.3048
          : value,
    unit:
      code === "00060" && cubicFeet
        ? "m³/s"
        : (code === "00065" || code === "62620") && feet
          ? "m"
          : unit,
    rawValue: raw,
    rawUnit: unit,
  };
}
export function observationFreshness(
  date: string | null,
  now = Date.now(),
): "fresh" | "stale" | "unknown" {
  if (!date || !Number.isFinite(Date.parse(date))) return "unknown";
  return now - Date.parse(date) > 7 * 86400000 ? "stale" : "fresh";
}
export function waterBbox(lat: number, lon: number): Bbox {
  const wrap = (n: number) => ((((n + 180) % 360) + 360) % 360) - 180;
  return [wrap(lon - 0.1), Math.max(-90, lat - 0.1), wrap(lon + 0.1), Math.min(90, lat + 0.1)];
}
export interface WaterSite {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  url: string;
}
export interface WaterObservation {
  siteId: string;
  parameter: string;
  value: number | null;
  unit: string;
  rawValue: unknown;
  rawUnit: string;
  observedAt: string | null;
  fetchedAt: string;
  approval: "Provisional" | "Approved" | "Unknown";
  qualifiers: string[];
  sourceId: string;
  sourceUrl: string;
}
export type UsFeature = {
  id?: unknown;
  properties: Record<string, unknown>;
  geometry?: { coordinates?: unknown };
};
export function mapObservation(f: UsFeature, fetchedAt: string): WaterObservation | null {
  const p = f.properties,
    parameter = String(p["parameter_code"] ?? ""),
    siteId = String(p["monitoring_location_id"] ?? "");
  if (!WATER_PARAMETERS.some((c) => c === parameter) || !/^USGS-\d{1,20}$/.test(siteId))
    return null;
  const time =
    typeof p["time"] === "string" && Number.isFinite(Date.parse(p["time"]))
      ? new Date(p["time"]).toISOString()
      : null;
  return {
    siteId,
    parameter,
    ...convertWaterValue(parameter, p["value"], String(p["unit_of_measure"] ?? "unknown")),
    observedAt: time,
    fetchedAt,
    approval:
      p["approval_status"] === "Provisional" || p["approval_status"] === "Approved"
        ? p["approval_status"]
        : "Unknown",
    qualifiers: Array.isArray(p["qualifier"])
      ? p["qualifier"].filter((q): q is string => typeof q === "string")
      : [],
    sourceId: String(p["time_series_id"] ?? f.id ?? siteId),
    sourceUrl: `https://waterdata.usgs.gov/monitoring-location/${siteId}/`,
  };
}
export function nearestWaterSites(
  features: UsFeature[],
  lat: number,
  lon: number,
  limit = 3,
): WaterSite[] {
  const sites: WaterSite[] = features.flatMap((f) => {
    const p = f.properties,
      id = String(p["id"] ?? f.id ?? ""),
      c = f.geometry?.coordinates;
    if (
      !/^USGS-\d{1,20}$/.test(id) ||
      !Array.isArray(c) ||
      typeof c[0] !== "number" ||
      typeof c[1] !== "number"
    )
      return [];
    return [
      {
        id,
        name: String(p["monitoring_location_name"] ?? id),
        type: String(p["site_type_code"] ?? ""),
        lon: c[0],
        lat: c[1],
        url: `https://waterdata.usgs.gov/monitoring-location/${id}/`,
      },
    ];
  });
  const coastal = sites.filter((s) => ["ES", "OC", "OC-CO", "ST-TS"].includes(s.type));
  const chosen = coastal.length ? coastal : sites.filter((s) => ["ST", "LK"].includes(s.type));
  const distance = (s: WaterSite) => {
    const dx = ((s.lon - lon + 540) % 360) - 180;
    return (dx * Math.cos((lat * Math.PI) / 180)) ** 2 + (s.lat - lat) ** 2;
  };
  return chosen.sort((a, b) => distance(a) - distance(b)).slice(0, limit);
}

// Retain nearby coastal context, but do not hide available measurements at
// stream/lake or other observed sites just because a closer estuary is silent.
export function selectWaterSites(
  metadata: UsFeature[],
  water: UsFeature[],
  lat: number,
  lon: number,
): WaterSite[] {
  const coastal = nearestWaterSites(metadata, lat, lon);
  const byId = new Map(metadata.map((f) => [String(f.properties["id"] ?? f.id ?? ""), f]));
  const available = new Map<string, UsFeature>();
  for (const f of water) {
    const observation = mapObservation(f, "");
    if (!observation || observation.value === null) continue;
    const source = byId.get(observation.siteId) ?? f;
    available.set(observation.siteId, {
      ...source,
      id: observation.siteId,
      properties: { ...source.properties, id: observation.siteId },
    });
  }
  const nearby = [...available.values()].flatMap((f) => {
    const p = f.properties,
      c = f.geometry?.coordinates;
    if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return [];
    const id = String(p["id"]);
    return [
      {
        id,
        name: String(p["monitoring_location_name"] ?? id),
        type: String(p["site_type_code"] ?? ""),
        lon: c[0],
        lat: c[1],
        url: `https://waterdata.usgs.gov/monitoring-location/${id}/`,
      },
    ];
  });
  const distance = (s: WaterSite) => {
    const dx = ((s.lon - lon + 540) % 360) - 180;
    return (dx * Math.cos((lat * Math.PI) / 180)) ** 2 + (s.lat - lat) ** 2;
  };
  nearby.sort((a, b) => distance(a) - distance(b));
  const selected = new Map(coastal.map((s) => [s.id, s]));
  for (const s of nearby.filter((s) => !selected.has(s.id)).slice(0, 3)) selected.set(s.id, s);
  return [...selected.values()];
}
