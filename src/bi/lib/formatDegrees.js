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

/**
 * A rounded position with hemispheres, for a place the source gave no
 * address for: "46.144° N, 1.167° W" (EN), "46,144° N, 1,167° O" (FR).
 * Three decimals (~100 m), so it never reads as an exact fix.
 */
export function formatApproxPosition(lat, lon, lang = "en") {
  const la = Number(lat);
  const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return "";
  const fr = lang === "fr";
  const num = (n) => {
    const s = Math.abs(n).toFixed(3);
    return fr ? s.replace(".", ",") : s;
  };
  const ns = la < 0 ? "S" : "N";
  const ew = lo < 0 ? (fr ? "O" : "W") : "E";
  return `${num(la)}° ${ns}, ${num(lo)}° ${ew}`;
}
