import { useEffect, useState } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";
import api from "../api";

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
  },
};

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch (_) { return String(url); }
}

/** A readable title from the URL path when the source has none: "entry-requirements". */
export function titleOf(rec) {
  if (rec?.title) return rec.title;
  try {
    const leaf = decodeURIComponent(new URL(rec.url).pathname).split("/").filter(Boolean).pop() || "";
    return leaf.replace(/[-_]+/g, " ").replace(/\.\w+$/, "").trim() || hostOf(rec.url);
  } catch (_) { return hostOf(rec?.url); }
}

export function formatCheckedDate(iso, lang) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(t));
}

/** Port sources from the snapshot: plain URLs or {url, title} records, http(s) only, no duplicates. */
export function portSources(props) {
  const seen = new Set();
  return (props?.source_urls || []).map((u) => (typeof u === "string" ? { url: u } : u)).filter((rec) => {
    if (!rec?.url || !/^https?:\/\//i.test(rec.url) || seen.has(rec.url)) return false;
    seen.add(rec.url);
    return true;
  });
}

export function entrySources(fiche, exclude = []) {
  const skip = new Set(exclude);
  const list = (fiche?.sources_td || []).filter((rec) => rec?.url && /^https?:\/\//i.test(rec.url));
  const fallback = fiche?.url_td?.url ? [fiche.url_td] : [];
  return (list.length ? list : fallback).filter((rec) => !skip.has(rec.url)).slice(0, 4);
}

function SourceList({ items, testId }) {
  return <ul className="space-y-0.5" data-testid={testId}>
    {items.map((rec) => (
      <li key={rec.url}>
        <a href={rec.url} target="_blank" rel="noreferrer" className="group flex items-start gap-2 rounded-md px-2 py-1 -mx-2 hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent">
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] leading-5 text-m-fg first-letter:uppercase truncate">{titleOf(rec)}</span>
            <span className="block text-[12px] leading-4 text-m-fg3 truncate">{hostOf(rec.url)}</span>
          </span>
          <ExternalLink className="size-3.5 mt-1 shrink-0 text-m-fg3 group-hover:text-m-fg2" aria-hidden="true" />
        </a>
      </li>
    ))}
  </ul>;
}

/**
 * The first section of a port of entry's card: what we know about clearing in
 * here, with the official sources and when they were checked. Nothing is
 * paraphrased or invented; procedures stay on the official pages.
 */
export default function ClearanceSection({ props, lang = "en" }) {
  const c = CLEARANCE_STRINGS[lang] || CLEARANCE_STRINGS.en;
  const mrgid = Number(props?.mrgid);
  const [fiche, setFiche] = useState({ status: Number.isInteger(mrgid) && mrgid > 0 ? "loading" : "none", data: null });

  useEffect(() => {
    if (!(Number.isInteger(mrgid) && mrgid > 0)) return undefined;
    let alive = true;
    setFiche({ status: "loading", data: null });
    api.get(`/poe/zones/${mrgid}`)
      .then(({ data }) => { if (alive) setFiche({ status: "ok", data }); })
      .catch(() => { if (alive) setFiche({ status: "error", data: null }); });
    return () => { alive = false; };
  }, [mrgid]);

  const ports = portSources(props);
  const country = props?.zone_name || "";
  // Country sources are only shown under the country's name.
  const entry = country ? entrySources(fiche.data, ports.map((p) => p.url)) : [];
  const checked = formatCheckedDate(props?.extracted_at, lang);
  const where = [props?.city, country].filter(Boolean).join(", ");

  return <section className="rounded-lg border border-m-line bg-m-panel p-4 space-y-4" data-testid="place-clearance" aria-labelledby="clearance-title">
    <div className="flex items-start gap-3">
      <ShieldCheck className="size-5 mt-0.5 shrink-0 text-m-accent-fg" aria-hidden="true" />
      <div className="min-w-0">
        <h3 id="clearance-title" className="text-[15px] leading-5 font-semibold text-m-fg">{c.title}</h3>
        <p className="text-[13px] leading-5 text-m-fg2">{c.official}{where ? ` · ${where}` : ""}</p>
        {checked && <p className="text-[12px] leading-4 text-m-fg3 mt-0.5 tabular-nums" data-testid="clearance-checked">{c.checked(checked)}</p>}
      </div>
    </div>
    {ports.length > 0 && <div className="space-y-1">
      <h4 className="text-[12px] leading-4 font-medium text-m-fg3">{c.portSources}</h4>
      <SourceList items={ports} testId="clearance-port-sources" />
    </div>}
    {ports.length === 0 && entry.length === 0 && fiche.status !== "loading" && <p className="text-[13px] text-m-fg2" data-testid="clearance-none">{c.noSources}</p>}
    {fiche.status === "loading" && <p className="text-[12px] text-m-fg3" role="status">{c.loading}</p>}
    {fiche.status === "error" && <p className="text-[12px] text-m-fg3" data-testid="clearance-error">{c.error}</p>}
    {entry.length > 0 && <div className="space-y-1">
      <h4 className="text-[12px] leading-4 font-medium text-m-fg3">{c.entrySources(country)}</h4>
      <SourceList items={entry} testId="clearance-entry-sources" />
    </div>}
    {(ports.length > 0 || entry.length > 0) && <p className="text-[12px] leading-4 text-m-fg3">{c.note}</p>}
  </section>;
}
