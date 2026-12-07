/**
 * A coordinate for display: rounded to 5 decimals (~1 m), trailing zeros
 * dropped, so "18.34830093383789" reads "18.3483". Display only: stored and
 * requested values keep their full precision. Returns the input unchanged
 * when it is not a number.
 */
export function formatDegrees(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return v;
  return String(Math.round(n * 1e5) / 1e5 + 0);
}
