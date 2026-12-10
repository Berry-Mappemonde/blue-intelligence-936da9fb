// In-memory hand-off of module CSV text from a mounted panel to place exports.
import { useEffect } from "react";
import type { PlaceCsvModuleId } from "./place-csv-bundle";

const slots = new Map<string, Map<PlaceCsvModuleId, string | null>>();

export function placeCsvScope(
  place: { id?: string; type?: string; lat?: number; lon?: number } | null | undefined,
): string {
  if (!place) return "";
  const type = typeof place.type === "string" ? place.type.trim() : "";
  const id = typeof place.id === "string" ? place.id.trim() : "";
  if (type && id) return `${type}:${id}`;
  if (id) return id;
  const { lat, lon } = place;
  if (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon)
  ) {
    return `${lat},${lon}`;
  }
  return "";
}

/** `null` means the panel reported and had no measurement. A missing key means not loaded. */
export function setPlaceModuleCsv(scope: string, id: PlaceCsvModuleId, csv: string | null): void {
  if (!scope) return;
  let bucket = slots.get(scope);
  if (!bucket) {
    bucket = new Map();
    slots.set(scope, bucket);
  }
  bucket.set(id, csv);
}

export function readPlaceModuleCsvs(
  scope: string,
): Partial<Record<PlaceCsvModuleId, string | null>> {
  const bucket = slots.get(scope);
  if (!bucket) return {};
  const out: Partial<Record<PlaceCsvModuleId, string | null>> = {};
  for (const [id, csv] of bucket) out[id] = csv;
  return out;
}

export function clearPlaceModuleCsv(scope: string, id: PlaceCsvModuleId): void {
  const bucket = slots.get(scope);
  if (!bucket) return;
  bucket.delete(id);
  if (bucket.size === 0) slots.delete(scope);
}

/** Drop this module's report for the previous place. The current place is left as it is. */
export function noteModuleScope(
  previous: { current: string },
  scope: string,
  id: PlaceCsvModuleId,
): void {
  if (previous.current && previous.current !== scope) clearPlaceModuleCsv(previous.current, id);
  previous.current = scope;
}

export function clearPlaceModuleCsvs(): void {
  slots.clear();
}

/** Drop every place's reports except this one. An empty scope drops them all. */
export function keepOnlyPlaceModuleCsvs(scope: string): void {
  for (const key of [...slots.keys()]) {
    if (key !== scope) slots.delete(key);
  }
}

/**
 * Reports live only while the place card is open: other places' reports are dropped when the
 * card's place changes, and all of them when the card closes, so a later visit never exports
 * an earlier visit's CSV.
 */
export function usePlaceModuleCsvScope(
  place: { id?: string; type?: string; lat?: number; lon?: number } | null | undefined,
): void {
  const scope = placeCsvScope(place);
  useEffect(() => {
    keepOnlyPlaceModuleCsvs(scope);
  }, [scope]);
  useEffect(() => () => clearPlaceModuleCsvs(), []);
}
