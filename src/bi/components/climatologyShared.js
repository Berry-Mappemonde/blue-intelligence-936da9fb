// Four decimals (~11 m) is the precision the relay keeps; raw floats printed 15.
export const fmtCoord = (v) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? (Math.round(n * 1e4) / 1e4 + 0).toFixed(4) : v;
};
