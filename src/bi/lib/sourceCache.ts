/**
 * Last resolved source answer, keyed by place or request.
 * A remount reads it synchronously so a section does not return to "Loading…".
 * Tests call resetSourceCache() so one file cannot leak into the next.
 */
const MAX_ENTRIES = 64;
const cache = new Map<string, unknown>();

export function readSourceCache(key: string | null | undefined): unknown {
  if (key == null || key === "") return undefined;
  return cache.get(key);
}

export function writeSourceCache(key: string | null | undefined, value: unknown): void {
  if (key == null || key === "") return;
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
}

export function resetSourceCache(): void {
  cache.clear();
}
