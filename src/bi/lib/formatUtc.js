/**
 * "Fri 4 Dec, 02:56 UTC" from "2026-12-04T02:56:00.000Z". Stays in UTC (tide
 * predictions are published in UTC here), so the reader never has to decode
 * an ISO string. Returns the input unchanged when it is not a date.
 */
export function formatUtc(iso, lang = "en") {
  if (typeof iso !== "string" || !iso) return iso ?? "—";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const d = new Date(t);
  const locale = lang === "fr" ? "fr-FR" : "en-GB";
  const day = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
  const time = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(d);
  return `${day}, ${time} UTC`;
}
