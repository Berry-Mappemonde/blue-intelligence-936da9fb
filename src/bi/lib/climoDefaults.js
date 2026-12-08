/**
 * Climatology layers on first open. All four at once (wind arrows, swell dots,
 * currents, cyclone tracks) bury each other, especially where cyclone tracks
 * are dense, so a first visit shows wind only and the others are one click away.
 * A ?climo= link or the visitor's saved choice still wins.
 */
export const CLIMO_STORAGE_KEY = "bi.climoFilters.v2";
export const DEFAULT_CLIMO_FILTERS = Object.freeze({
  wind: true,
  wave: false,
  current: false,
  cyclones: false,
});

export function readInitialClimoFilters(search, storage) {
  try {
    const only = new URLSearchParams(search || "").get("climo");
    if (only) {
      const parts = only.toLowerCase().split(/[,+\s]+/);
      return {
        wind: parts.includes("wind"),
        wave: parts.includes("wave"),
        current: parts.includes("current"),
        cyclones: parts.includes("cyclones"),
      };
    }
    const raw = storage?.getItem(CLIMO_STORAGE_KEY);
    if (raw) return { ...DEFAULT_CLIMO_FILTERS, ...JSON.parse(raw) };
  } catch (_) {
    /* ignore */
  }
  return { ...DEFAULT_CLIMO_FILTERS };
}
