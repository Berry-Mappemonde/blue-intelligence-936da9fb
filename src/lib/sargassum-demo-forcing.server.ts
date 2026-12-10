// Recorded Open-Meteo fields for the two featured ports (Road Town, Port Zante).
// Data: Open-Meteo (https://open-meteo.com), CC BY 4.0. Marine currents are MeteoFrance SMOC via
// Open-Meteo Marine; 10 m wind is Open-Meteo Forecast. Change made: speed + direction were converted
// to east/north m/s by parseOpenMeteoVectors and duplicate nodes collapsed by dedupeForcingNodes,
// exactly as the live relay does. Exact request URLs and fetch time are in each file's `source`
// block; see fixtures/SARGASSUM_RECORDED_FIELDS.md. Nothing here is filled in or invented.
// Re-record with: npx tsx scripts/record-sargassum-fields.ts
//
// Served only when the live read fails (rate limit, timeout, outage) and the relay store has no
// field it may serve, and only while the field is at most SARGASSUM_RECORDED_FORCING_MAX_AGE_MS
// past its first hour. The ~1.8 MB files are loaded lazily on that path only, one port at a time,
// so ordinary requests do not pay for them.

import { FORCING_HALF_STEPS } from "./sargassum-forcing";

export const SARGASSUM_DEMO_FORCING_SCOPE = "recorded-demo";
const RECORDED_POINTS = (FORCING_HALF_STEPS * 2 + 1) ** 2;

/**
 * Arrival days (3, 5, 7) count from the field's first hour, not from the visit. 48 h after that
 * first hour the shortest window (3 days) still ends 24 h in the future, so no risk line is
 * already over. Open-Meteo fields start at 00:00 UTC on the day they are fetched, so a field
 * recorded on 10 Dec (first hour 10 Dec 00:00 UTC) is served until 12 Dec 00:00 UTC: all of
 * 11 Dec in UTC, including judging (11 Dec 13:30–15:00 UTC). Re-recording on 11 Dec moves the
 * limit to 13 Dec 00:00 UTC.
 */
export const SARGASSUM_RECORDED_FORCING_MAX_AGE_MS = 48 * 3600 * 1000;

interface DemoForcingPort {
  id: string;
  lat: number;
  lon: number;
  load: () => Promise<{ default: string }>;
}

/** Query points (already rounded by queryPoint) with a recorded field. Nothing else is loaded. */
export const DEMO_FORCING_PORTS: readonly DemoForcingPort[] = [
  {
    id: "road-town",
    lat: 18.426,
    lon: -64.623,
    load: () => import("./fixtures/sargassum-demo-road-town.json?raw"),
  },
  {
    id: "port-zante",
    lat: 17.293,
    lon: -62.725,
    load: () => import("./fixtures/sargassum-demo-port-zante.json?raw"),
  },
];

export interface DemoForcingRecord {
  id: string;
  label: string;
  lat: number;
  lon: number;
  fetchedAt: string;
  /** First hour of the field (ISO). Arrival days count from here. */
  fieldStart: string;
  body: Record<string, unknown>;
}

export type RecordedForcingLookup =
  | { status: "none" }
  | { status: "too_old"; record: DemoForcingRecord; usableUntil: string }
  | { status: "ok"; record: DemoForcingRecord; usableUntil: string };

function stringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => typeof item === "string" && item.length > 0)
  );
}

function hasFiniteSample(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  for (const item of value) {
    if (typeof item === "number" && Number.isFinite(item)) return true;
  }
  return false;
}

function fieldIsUsable(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const field = value as Record<string, unknown>;
  if (!stringList(field["times"]) || !Array.isArray(field["nodes"]) || field["nodes"].length === 0)
    return false;
  if (!Number.isFinite(Date.parse(field["times"][0] ?? ""))) return false;
  for (const node of field["nodes"]) {
    if (!node || typeof node !== "object") continue;
    const samples = node as Record<string, unknown>;
    if (hasFiniteSample(samples["eastMs"]) || hasFiniteSample(samples["northMs"])) return true;
  }
  return false;
}

function firstHour(field: unknown): number {
  return Date.parse(((field as { times: string[] }).times[0] ?? "") as string);
}

export function acceptDemoForcing(value: unknown): DemoForcingRecord | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = record["id"];
  const label = record["label"];
  const lat = record["lat"];
  const lon = record["lon"];
  const fetchedAt = record["fetchedAt"];
  const body = record["body"];
  if (typeof id !== "string" || typeof label !== "string") return null;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (typeof fetchedAt !== "string" || !Number.isFinite(Date.parse(fetchedAt))) return null;
  if (!body || typeof body !== "object") return null;
  const payload = body as Record<string, unknown>;
  if (payload["coverage"] !== true) return null;
  const grid = payload["grid"];
  if (!grid || typeof grid !== "object") return null;
  if ((grid as Record<string, unknown>)["requestedPoints"] !== RECORDED_POINTS) return null;
  if (!fieldIsUsable(payload["currents"]) || !fieldIsUsable(payload["wind"])) return null;
  // The earlier first hour of the two fields; the drift itself starts at the currents' first hour.
  const start = Math.min(firstHour(payload["currents"]), firstHour(payload["wind"]));
  return {
    id,
    label,
    lat,
    lon,
    fetchedAt,
    fieldStart: new Date(start).toISOString(),
    body: payload,
  };
}

const loaded = new Map<string, Promise<DemoForcingRecord | null>>();

function loadPort(port: DemoForcingPort): Promise<DemoForcingRecord | null> {
  let pending = loaded.get(port.id);
  if (!pending) {
    pending = port
      .load()
      .then((module) => {
        const accepted = acceptDemoForcing(JSON.parse(module.default));
        return accepted && accepted.lat === port.lat && accepted.lon === port.lon ? accepted : null;
      })
      // A missing or broken file is skipped. The live error stands; no field is invented.
      .catch(() => null);
    loaded.set(port.id, pending);
  }
  return pending;
}

/** The recorded field for this already-rounded query point, judged against its age limit. */
export async function recordedDemoForcing(
  lat: number,
  lon: number,
  nowMs: number,
): Promise<RecordedForcingLookup> {
  const port = DEMO_FORCING_PORTS.find((entry) => entry.lat === lat && entry.lon === lon);
  if (!port) return { status: "none" };
  const record = await loadPort(port);
  if (!record) return { status: "none" };
  const usableUntilMs = Date.parse(record.fieldStart) + SARGASSUM_RECORDED_FORCING_MAX_AGE_MS;
  const usableUntil = new Date(usableUntilMs).toISOString();
  return nowMs > usableUntilMs
    ? { status: "too_old", record, usableUntil }
    : { status: "ok", record, usableUntil };
}
