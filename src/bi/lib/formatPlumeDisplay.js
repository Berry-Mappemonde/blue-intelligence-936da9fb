/**
 * Display only. Below 1000, three significant digits. From 1000, a whole number
 * with locale grouping. Stored sample text and exports keep full precision.
 */
export function formatPlumeDisplay(lang, value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const locale = lang === "fr" ? "fr" : "en";
  if (Math.abs(n) >= 1000) {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
  }
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 }).format(n);
}
