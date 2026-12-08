import { clearanceLedgerFacts } from "@/lib/section-ledger";
import { hostOf } from "./hostOf";

export const CLEARANCE_STRINGS = {
  en: {
    title: "Clearance",
    official: "Official port of entry",
    portSources: "Official sources for this port",
    entrySources: (country) => `Entry requirements for ${country}`,
    checked: (date) => `Last checked ${date}`,
    note: "Procedures, documents and fees are on these official pages. Check them before you arrive.",
    noSources: "No official source is recorded for this port yet.",
    loading: "Loading entry requirements…",
    error: "Entry requirements for this country could not be loaded.",
    hidden: (n) =>
      `${n} other ${n === 1 ? "link" : "links"} hidden: not an official page about arriving.`,
    newsNotice: "news notice",
    webPage: "web page",
  },
  fr: {
    title: "Formalités",
    official: "Port d’entrée officiel",
    portSources: "Sources officielles pour ce port",
    entrySources: (country) => `Conditions d’entrée : ${country}`,
    checked: (date) => `Vérifié le ${date}`,
    note: "Les procédures, documents et frais figurent sur ces pages officielles. Consultez-les avant d’arriver.",
    noSources: "Aucune source officielle n’est encore enregistrée pour ce port.",
    loading: "Chargement des conditions d’entrée…",
    error: "Les conditions d’entrée de ce pays n’ont pas pu être chargées.",
    hidden: (n) =>
      n === 1
        ? "1 autre lien masqué : pas une page officielle sur l’arrivée."
        : `${n} autres liens masqués : pas des pages officielles sur l’arrivée.`,
    newsNotice: "communiqué",
    webPage: "page web",
  },
};

const DOC_EXT = /\.(pdf|docx?|xlsx?|csv|odt|rtf)$/i;
const NEWS_PATH =
  /(^|[/_-])(news|press|media-centre|media-center|notices?|announcements?|actualites?|communiques?|noticias)([/_-]|$)|\/\d{4}\/\d{1,2}\//i;
const SHORT_SLUG = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+){0,3}$/i;

/** The source's own title when the data has one, else null. Never built from the URL. */
export function realTitleOf(rec) {
  const t = typeof rec?.title === "string" ? rec.title.trim() : "";
  return t || null;
}

/**
 * The link's title. A real title from the data wins. Otherwise the host plus
 * a short label taken from the address, never an invented title:
 * "gov.kn · DECLARATION-FOR-YACHTS-FORM.pdf" for a document,
 * "gov.vg · news notice" for a news item (its slug is usually a cut-off
 * headline), "gov.uk · entry requirements" for a short page name,
 * "gov.vg · web page" for anything longer, and the bare host for a home page.
 */
export function titleOf(rec, lang = "en") {
  const real = realTitleOf(rec);
  if (real) return real;
  const c = CLEARANCE_STRINGS[lang] || CLEARANCE_STRINGS.en;
  const host = hostOf(rec?.url);
  let path;
  try {
    path = decodeURIComponent(new URL(rec.url).pathname);
  } catch (_) {
    return host;
  }
  const leaf = path.split("/").filter(Boolean).pop() || "";
  if (!leaf) return host;
  let label;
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

export function formatCheckedDate(iso, lang) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(t));
}

/** Port sources from the snapshot: plain URLs or {url, title} records, http(s) only, no duplicates. */
export function portSources(props) {
  const seen = new Set();
  return (props?.source_urls || [])
    .map((u) => (typeof u === "string" ? { url: u } : u))
    .filter((rec) => {
      if (!rec?.url || !/^https?:\/\//i.test(rec.url) || seen.has(rec.url)) return false;
      seen.add(rec.url);
      return true;
    });
}

export function entrySources(fiche, exclude = [], limit = 4) {
  const skip = new Set(exclude);
  const list = (fiche?.sources_td || []).filter((rec) => rec?.url && /^https?:\/\//i.test(rec.url));
  const fallback = fiche?.url_td?.url ? [fiche.url_td] : [];
  return (list.length ? list : fallback).filter((rec) => !skip.has(rec.url)).slice(0, limit);
}

// ── Which collected links count as "official" ─────────────────────────────
// The engine's source lists mix real government pages with noise (a
// dictionary entry, a budget annex, a news story). The section is called
// "official sources", so it only shows a link that is (1) on a government
// host, (2) about arriving (customs, immigration, entry, ports, yachts) and
// (3) about this country: its own domain (.kn) or its name in the address
// (gov.uk/…/anguilla/entry-requirements). Everything else is counted and
// hidden, never silently dropped.

const GOV_LABELS = new Set(["gov", "gouv", "gob", "govt", "gv", "go", "gub", "admin"]);
const GOV_SUFFIXES = [".gov", ".mil", ".int", ".europa.eu", ".service-public.fr"];

/** True for hosts like gov.kn, eservices.gov.vg, douane.gouv.fr, cbp.gov, gob.mx, govt.nz. */
export function isGovernmentHost(url) {
  const host = hostOf(url).toLowerCase();
  if (!host || !host.includes(".")) return false;
  if (GOV_SUFFIXES.some((sfx) => host === sfx.slice(1) || host.endsWith(sfx))) return true;
  // The government label sits just before the TLD or a second-level domain
  // (gov.kn, sknis.gov.kn, gov.uk), never as the site's own name (gov-news.com).
  const labels = host.split(".");
  return labels.slice(0, -1).some((label, i) => GOV_LABELS.has(label) && i >= labels.length - 3);
}

const TOPIC_WORDS = new Set([
  "entry",
  "enter",
  "entering",
  "customs",
  "immigration",
  "clearance",
  "clearing",
  "border",
  "borders",
  "visa",
  "visas",
  "port",
  "ports",
  "harbour",
  "harbor",
  "harbours",
  "harbors",
  "marina",
  "marinas",
  "yacht",
  "yachts",
  "yachting",
  "vessel",
  "vessels",
  "boat",
  "boats",
  "ship",
  "ships",
  "shipping",
  "maritime",
  "sailing",
  "cruising",
  "pleasure",
  "craft",
  "douane",
  "douanes",
  "entree",
  "arrivee",
  "navire",
  "navires",
  "plaisance",
  "bateau",
  "bateaux",
  "frontiere",
  "escale",
  "aduana",
  "aduanas",
  "migracion",
  "embarcacion",
  "embarcaciones",
  "puerto",
  "puertos",
  "capitania",
]);
const TOPIC_STEMS = ["arriv", "formalit", "immigra", "declar", "navig", "permit", "cabotage"];

const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const wordsOf = (text) =>
  plain(text)
    .split(/[^a-z]+/)
    .filter(Boolean);

/** True when the link's title or address is about arriving by sea (EN, FR, ES). */
export function isAboutArrival(rec) {
  return wordsOf(`${rec?.title || ""} ${rec?.url || ""}`).some(
    (w) => TOPIC_WORDS.has(w) || TOPIC_STEMS.some((stem) => w.startsWith(stem)),
  );
}

/**
 * True when the link is about this country: its host is on the country's own
 * domain (iso2 "KN" → *.kn), or its address names the country ("anguilla",
 * "british-virgin-islands", "st-kitts-and-nevis").
 */
export function isAboutCountry(rec, { iso2, country } = {}) {
  const code = String(iso2 || "")
    .trim()
    .toLowerCase();
  if (/^[a-z]{2}$/.test(code) && hostOf(rec?.url).toLowerCase().endsWith(`.${code}`)) return true;
  const name = wordsOf(country).filter((w) => w !== "and" && w !== "et" && w !== "the");
  if (!name.length) return false;
  const text = ` ${wordsOf(`${rec?.title || ""} ${rec?.url || ""}`)
    .filter((w) => w !== "and" && w !== "et" && w !== "the")
    .join(" ")} `;
  const variants = [name, name.map((w) => (w === "saint" ? "st" : w))];
  return variants.some((v) => text.includes(` ${v.join(" ")} `));
}

/** Official = government host, about arriving, about this country. */
export function isOfficialArrivalSource(rec, where = {}) {
  return (
    !!rec?.url && isGovernmentHost(rec.url) && isAboutArrival(rec) && isAboutCountry(rec, where)
  );
}

/** Same official-link selection the clearance section shows, ready for the ledger. */
export function clearanceLedgerModel(props, fiche) {
  const country = props?.zone_name || "";
  const where = { iso2: fiche?.data?.iso2, country };
  const allPorts = portSources(props);
  // The port's own links were collected for this port, so they skip the
  // country test (and show before the zone sheet loads).
  const ports = allPorts.filter((rec) => isGovernmentHost(rec.url) && isAboutArrival(rec));
  // Country sources are only shown under the country's name. The zone's main
  // formalities link (url_td, the fallback) only needs a government host: the
  // engine already picked it as the page about clearing in.
  const allEntry = country
    ? entrySources(
        fiche?.data,
        allPorts.map((p) => p.url),
        Infinity,
      )
    : [];
  const usedFallback = !(fiche?.data?.sources_td || []).some((rec) => rec?.url);
  const keepEntry = (rec) =>
    usedFallback
      ? isGovernmentHost(rec.url) && isAboutCountry(rec, where)
      : isOfficialArrivalSource(rec, where);
  const entry = allEntry.filter(keepEntry).slice(0, 4);
  // Links left out for not being official pages about arriving (not the ones
  // past the four-link cap): said in one line so nothing disappears silently.
  const hidden = allPorts.length - ports.length + allEntry.filter((rec) => !keepEntry(rec)).length;
  return {
    country,
    ports,
    entry,
    hidden,
    ledgerFacts: clearanceLedgerFacts({
      portUrls: ports.map((rec) => rec.url),
      entryState: fiche?.status === "none" ? "absent" : fiche?.status,
      entryUrls: entry.map((rec) => rec.url),
      extractedAt: props?.extracted_at,
      properties: props,
    }),
  };
}
