// Reader-facing labels for official source links and their "last checked" date.
// Shared by the Clearance section and Story Mode. Display only: every label is
// taken from the URL itself and every date from the stored timestamp; nothing
// is invented, and the stored values are never changed.

type Lang = "en" | "fr";

const LABELS: Record<Lang, { newsNotice: string; webPage: string }> = {
  en: { newsNotice: "news notice", webPage: "web page" },
  fr: { newsNotice: "communiqué", webPage: "page web" },
};

const DOC_EXT = /\.(pdf|docx?|xlsx?|csv|odt|rtf)$/i;
const NEWS_PATH =
  /(^|[/_-])(news|press|media-centre|media-center|notices?|announcements?|actualites?|communiques?|noticias)([/_-]|$)|\/\d{4}\/\d{1,2}\//i;
const SHORT_SLUG = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+){0,3}$/i;

/** Hostname without a leading www. Invalid URLs: "string" → String(url), "empty" → url || "". */
export function hostOf(url: unknown, invalid: "string" | "empty" = "string"): string {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, "");
  } catch (_) {
    return invalid === "empty" ? String(url || "") : String(url);
  }
}

function langOf(lang: unknown): Lang {
  return lang === "fr" ? "fr" : "en";
}

/**
 * A short label for a link, built only from its address: the host plus
 * "DECLARATION-FOR-YACHTS-FORM.pdf" for a document, "news notice" for a news
 * item (its slug is usually a cut-off headline), "entry requirements" for a
 * short page name, "web page" for anything longer, and the bare host for a
 * home page. Example: "gov.vg · news notice".
 */
export function sourceLinkLabel(url: unknown, lang: unknown = "en"): string {
  const c = LABELS[langOf(lang)];
  const host = hostOf(url);
  let path: string;
  try {
    path = decodeURIComponent(new URL(String(url)).pathname);
  } catch (_) {
    return host;
  }
  const leaf = path.split("/").filter(Boolean).pop() || "";
  if (!leaf) return host;
  let label: string;
  if (DOC_EXT.test(leaf)) label = leaf;
  else if (NEWS_PATH.test(path)) label = c.newsNotice;
  else {
    const slug = leaf.replace(/\.\w+$/, "");
    label =
      SHORT_SLUG.test(slug) && slug.length <= 40
        ? slug.replace(/[-_]+/g, " ").toLowerCase()
        : c.webPage;
  }
  return `${host} · ${label}`;
}

/** "26 Aug 2026" (en-GB) or "26 août 2026" (fr-FR), read in UTC. Null when unparseable. */
export function formatCheckedDate(iso: unknown, lang: unknown = "en"): string | null {
  // Only ISO dates: Date.parse also accepts loose text ("port 5" → 2001), which would invent a date.
  if (
    typeof iso !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(iso.trim())
  )
    return null;
  const t = Date.parse(iso.trim());
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat(langOf(lang) === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(t));
}
