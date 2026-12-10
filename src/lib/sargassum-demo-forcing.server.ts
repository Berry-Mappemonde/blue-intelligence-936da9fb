// Recorded Open-Meteo fields for the two featured ports (Road Town, Port Zante).
// Fetched 2026-12-10T04:31:48Z from marine-api.open-meteo.com and api.open-meteo.com,
// then parsed with parseOpenMeteoVectors and dedupeForcingNodes. Nothing here is filled in.
// Served only when a first visit is rate-limited and the relay store has no field at all.

import roadTownRaw from "./fixtures/sargassum-demo-road-town.json?raw";
import portZanteRaw from "./fixtures/sargassum-demo-port-zante.json?raw";
import { FORCING_HALF_STEPS } from "./sargassum-forcing";

export const SARGASSUM_DEMO_FORCING_SCOPE = "recorded-demo";
const RECORDED_POINTS = (FORCING_HALF_STEPS * 2 + 1) ** 2;

export interface DemoForcingRecord {
  id: string;
  label: string;
  lat: number;
  lon: number;
  fetchedAt: string;
  body: Record<string, unknown>;
}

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
  for (const node of field["nodes"]) {
    if (!node || typeof node !== "object") continue;
    const samples = node as Record<string, unknown>;
    if (hasFiniteSample(samples["eastMs"]) || hasFiniteSample(samples["northMs"])) return true;
  }
  return false;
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
  return { id, label, lat, lon, fetchedAt, body: payload };
}

function loadRecords(): DemoForcingRecord[] {
  const records: DemoForcingRecord[] = [];
  for (const raw of [roadTownRaw, portZanteRaw]) {
    try {
      const accepted = acceptDemoForcing(JSON.parse(raw));
      if (accepted) records.push(accepted);
    } catch {
      // A broken file is skipped. The live error stands; no field is invented.
    }
  }
  return records;
}

let records: DemoForcingRecord[] | undefined;
function demoRecords(): DemoForcingRecord[] {
  return (records ??= loadRecords());
}

/** The recorded field for this already-rounded query point, or null. */
export function recordedDemoForcing(lat: number, lon: number): DemoForcingRecord | null {
  return demoRecords().find((record) => record.lat === lat && record.lon === lon) ?? null;
}
