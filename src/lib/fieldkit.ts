// Browser-safe FieldKit / FloodNet parsing. No network access.
import { PartnerError } from "./geo-seismic";
import { observationFreshness } from "./usgs-water";

export const FIELDKIT_ORIGIN = "https://api.fieldkit.org";
export const FIELDKIT_PROJECT_ID = 174 as const;
export const FIELDKIT_DEPTH_SENSOR = 44 as const;
export const FIELDKIT_GAUGE = "01376562";
export const FIELDKIT_ACTIVE_STATION = 332;
/** Project 174 membership cached by the server. Not a visitor-supplied station list. */
export const fieldKitProjectCacheKey = `fieldkit:v1:project:${FIELDKIT_PROJECT_ID}`;
export const TIDAL_ATTRIBUTE = "Tidal Data Source";
export const FIELDKIT_TAIL_TTL = 600;
export const FIELDKIT_META_TTL = 86400;
const GAUGE_PATTERN = new RegExp(`(?:^|[^0-9])${FIELDKIT_GAUGE}(?:[^0-9]|$)`);

export const fieldKitProjectUrl = () =>
  `${FIELDKIT_ORIGIN}/projects/${FIELDKIT_PROJECT_ID}/stations`;
export const fieldKitStationUrl = (id: number) => `${FIELDKIT_ORIGIN}/stations/${id}`;
export const fieldKitTailUrl = (id: number) =>
  `${FIELDKIT_ORIGIN}/sensors/data/tail?${new URLSearchParams({ stations: String(id) })}`;

export interface FieldKitQuery {
  station: number;
  key: string;
}
export function normalizeFieldKitRequest(request: Request): FieldKitQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/fieldkit")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const key of url.searchParams.keys())
    if (key !== "station") throw new PartnerError("INVALID_INPUT", 400, `Unknown parameter ${key}`);
  const raw = url.searchParams.get("station") ?? "";
  if (!/^[1-9]\d{0,8}$/.test(raw))
    throw new PartnerError("INVALID_INPUT", 400, "station must be a positive integer");
  const station = Number(raw);
  // Server-chosen allowlist: only the FloodNet station the app displays is relayed.
  if (station !== FIELDKIT_ACTIVE_STATION)
    throw new PartnerError(
      "STATION_NOT_ALLOWED",
      403,
      "FieldKit station is not relayed by Blue Intelligence",
    );
  return { station, key: `fieldkit:v1:card:${station}` };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** FieldKit timestamps are epoch milliseconds. Seconds and blank values stay unknown. */
export function fieldKitTime(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1e12 || value > 2e13)
    return null;
  return new Date(value).toISOString();
}

export function attributeValue(body: unknown, name: string): string | null {
  const list = record(record(body)?.["attributes"])?.["attributes"];
  if (!Array.isArray(list)) return null;
  for (const item of list) {
    const row = record(item);
    if (!row || row["name"] !== name) continue;
    const value = row["stringValue"];
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

export function gaugeConfirmed(label: string): boolean {
  return GAUGE_PATTERN.test(label);
}

export interface TidalBridge {
  siteId: "USGS-01376562";
  siteNumber: "01376562";
  parameter: "62620";
  label: string;
}
/** Link only when this station's own "Tidal Data Source" names gauge 01376562. */
export function tidalGaugeLink(station: unknown): TidalBridge | null {
  const label = attributeValue(station, TIDAL_ATTRIBUTE);
  if (label == null || !gaugeConfirmed(label)) return null;
  return { siteId: "USGS-01376562", siteNumber: "01376562", parameter: "62620", label };
}

export function depthUnit(body: unknown): string | null {
  const configs = record(record(body)?.["configurations"])?.["all"];
  if (!Array.isArray(configs)) return null;
  for (const config of configs) {
    const modules = record(config)?.["modules"];
    if (!Array.isArray(modules)) continue;
    for (const module of modules) {
      const sensors = record(module)?.["sensors"];
      if (!Array.isArray(sensors)) continue;
      for (const sensor of sensors) {
        const row = record(sensor);
        if (!row || (row["key"] !== "depth" && row["name"] !== "depth")) continue;
        const unit = row["unitOfMeasure"];
        if (typeof unit !== "string") return null;
        const trimmed = unit.trim();
        return trimmed ? trimmed : null;
      }
    }
  }
  return null;
}

export interface ProjectedStation {
  id: number;
  name: string;
  status: string;
  lastReadingAt: string | null;
  updatedAt: string | null;
  lat: number | null;
  lon: number | null;
  borough: string | null;
  neighborhood: string | null;
  tidalLabel: string | null;
  depthUnit: string | null;
}
export function projectStation(body: unknown): ProjectedStation {
  const root = record(body);
  const id = root?.["id"];
  if (!root || typeof id !== "number" || !Number.isInteger(id) || id < 1)
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit station");
  const precise = record(root["location"])?.["precise"];
  const lonRaw = Array.isArray(precise) ? precise[0] : undefined;
  const latRaw = Array.isArray(precise) ? precise[1] : undefined;
  let lat: number | null = null;
  let lon: number | null = null;
  if (
    typeof lonRaw === "number" &&
    typeof latRaw === "number" &&
    Number.isFinite(lonRaw) &&
    Number.isFinite(latRaw) &&
    Math.abs(latRaw) <= 90 &&
    Math.abs(lonRaw) <= 180
  ) {
    lon = lonRaw;
    lat = latRaw;
  }
  const name = root["name"];
  const status = root["status"];
  return {
    id,
    name: typeof name === "string" && name.trim() ? name.trim() : `Station ${id}`,
    status: typeof status === "string" ? status : "",
    lastReadingAt: fieldKitTime(root["lastReadingAt"]),
    updatedAt: fieldKitTime(root["updatedAt"]),
    lat,
    lon,
    borough: attributeValue(body, "Borough"),
    neighborhood: attributeValue(body, "Neighborhood"),
    tidalLabel: attributeValue(body, TIDAL_ATTRIBUTE),
    depthUnit: depthUnit(body),
  };
}

export function projectStationIds(body: unknown): number[] {
  const stations = record(body)?.["stations"];
  if (!Array.isArray(stations))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit project response");
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const station of stations) {
    const id = record(station)?.["id"];
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export interface ProjectedTail {
  sensorId: 44;
  value: number | null;
  observedAt: string | null;
}
export interface FieldKitDepth extends ProjectedTail {
  unit: string | null;
}
export function projectTail(body: unknown): ProjectedTail {
  const data = record(body)?.["data"];
  if (!Array.isArray(data))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit sensor tail");
  let best = -Infinity;
  let value: number | null = null;
  let observedAt: string | null = null;
  for (const row of data) {
    const item = record(row);
    if (!item || item["sensorId"] !== FIELDKIT_DEPTH_SENSOR || typeof item["time"] !== "number")
      continue;
    if (item["time"] < best) continue;
    const time = fieldKitTime(item["time"]);
    if (!time) continue;
    best = item["time"];
    observedAt = time;
    const last = item["last"];
    value = typeof last === "number" && Number.isFinite(last) ? last : null;
  }
  return { sensorId: 44, value, observedAt };
}

export type StationActivity = "active" | "stale" | "inactive";
export function stationActivity(
  status: string,
  lastAt: string | null,
  now = Date.now(),
): StationActivity {
  if (status !== "up") return "inactive";
  return observationFreshness(lastAt, now) === "fresh" ? "active" : "stale";
}

export function utcDay(iso: string | null): string | null {
  if (!iso || !Number.isFinite(Date.parse(iso))) return null;
  return new Date(iso).toISOString().slice(0, 10);
}

export interface FieldKitView {
  stationId: number;
  name: string;
  status: string;
  projectId: typeof FIELDKIT_PROJECT_ID;
  projectMember: boolean;
  borough: string | null;
  neighborhood: string | null;
  lat: number | null;
  lon: number | null;
  lastMeasurementAt: string | null;
  lastMeasurementDate: string | null;
  lastMeasurementKind: "sensor" | "station" | "record" | null;
  activity: StationActivity;
  depth: FieldKitDepth;
  bridge: TidalBridge | null;
}
export function assembleFieldKit(
  station: ProjectedStation,
  tail: ProjectedTail,
  projectIds: readonly number[],
  now = Date.now(),
): FieldKitView {
  const stamps: { at: string; kind: "sensor" | "station" | "record"; rank: number }[] = [];
  if (tail.observedAt) stamps.push({ at: tail.observedAt, kind: "sensor", rank: 0 });
  if (station.lastReadingAt) stamps.push({ at: station.lastReadingAt, kind: "station", rank: 1 });
  if (station.updatedAt) stamps.push({ at: station.updatedAt, kind: "record", rank: 2 });
  stamps.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.rank - b.rank);
  const last = stamps[0] ?? null;
  const bridge =
    station.tidalLabel == null
      ? null
      : tidalGaugeLink({
          attributes: { attributes: [{ name: TIDAL_ATTRIBUTE, stringValue: station.tidalLabel }] },
        });
  return {
    stationId: station.id,
    name: station.name,
    status: station.status,
    projectId: FIELDKIT_PROJECT_ID,
    projectMember: projectIds.includes(station.id),
    borough: station.borough,
    neighborhood: station.neighborhood,
    lat: station.lat,
    lon: station.lon,
    lastMeasurementAt: last?.at ?? null,
    lastMeasurementDate: utcDay(last?.at ?? null),
    lastMeasurementKind: last?.kind ?? null,
    activity: stationActivity(station.status, last?.at ?? null, now),
    depth: {
      sensorId: 44,
      value: tail.value,
      unit: station.depthUnit,
      observedAt: tail.observedAt,
    },
    bridge,
  };
}
