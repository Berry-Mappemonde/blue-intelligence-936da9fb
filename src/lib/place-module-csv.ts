// In-memory hand-off of module CSV text from a mounted panel to place exports.
import type { PlaceCsvModuleId } from "./place-csv-bundle";

const slots = new Map<string, Map<PlaceCsvModuleId, string>>();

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

export function setPlaceModuleCsv(scope: string, id: PlaceCsvModuleId, csv: string | null): void {
  if (!scope) return;
  let bucket = slots.get(scope);
  if (csv == null) {
    if (!bucket) return;
    bucket.delete(id);
    if (bucket.size === 0) slots.delete(scope);
    return;
  }
  if (!bucket) {
    bucket = new Map();
    slots.set(scope, bucket);
  }
  bucket.set(id, csv);
}

export function readPlaceModuleCsvs(scope: string): Partial<Record<PlaceCsvModuleId, string>> {
  const bucket = slots.get(scope);
  if (!bucket) return {};
  const out: Partial<Record<PlaceCsvModuleId, string>> = {};
  for (const [id, csv] of bucket) out[id] = csv;
  return out;
}

export function clearPlaceModuleCsv(scope: string, id: PlaceCsvModuleId): void {
  setPlaceModuleCsv(scope, id, null);
}

export function clearPlaceModuleCsvs(): void {
  slots.clear();
}
