import { RefreshCw, Database, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ERR, statusOf, useRelay } from "./seismicShared";
import { normalizePlaceKeyword } from "@/lib/places";

const S = {
  en: {
    title: "HydroShare resources",
    loading: "Loading…",
    ok: "Available",
    "no-data": "No data",
    error: "Unavailable",
    stale: "Stale cached data",
    retry: "Retry",
    fetched: "Fetched",
    source: "Source",
    search: "Search HydroShare",
    none: "No HydroShare resource with coverage in this area.",
    regional: "Regional keyword match (no spatial coverage recorded)",
    inArea: "Coverage overlaps this area",
    pages: (n) => `${n} keyword page(s) read; spatial search is disabled upstream`,
    partial: "Page limit reached: results may be incomplete",
    counts: (c, r) => `${c} with coverage · ${r} keyword-only`,
  },
  fr: {
    title: "Ressources HydroShare",
    loading: "Chargement…",
    ok: "Disponible",
    "no-data": "Aucune donnée",
    error: "Indisponible",
    stale: "Données en cache anciennes",
    retry: "Réessayer",
    fetched: "Récupérée",
    source: "Source",
    search: "Rechercher sur HydroShare",
    none: "Aucune ressource HydroShare couvrant cette zone.",
    regional: "Correspondance régionale par mot-clé (sans emprise spatiale)",
    inArea: "Emprise recoupant cette zone",
    pages: (n) => `${n} page(s) lue(s) par mot-clé ; la recherche spatiale est désactivée en amont`,
    partial: "Limite de pages atteinte : résultats possiblement incomplets",
    counts: (c, r) => `${c} avec emprise · ${r} par mot-clé seul`,
  },
};
const Item = ({ x }) => (
  <li className="text-xs space-y-0.5" data-testid="hydroshare-item" data-match={x.match}>
    <a href={x.url} target="_blank" rel="noreferrer" className="text-m-accent-fg break-words">
      {x.title}
      <ExternalLink className="inline size-3 ml-0.5" />
    </a>
    <p className="text-m-fg2 break-words">
      {x.authors.join(", ") || "—"} · {x.date ?? "—"}
      {x.doi && (
        <>
          {" "}
          · DOI{" "}
          <a
            href={`https://doi.org/${x.doi}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-m-accent-fg"
          >
            {x.doi}
          </a>
        </>
      )}
    </p>
  </li>
);

export default function HydroShare({ place, preset, lang, inAccordion = false }) {
  const s = S[lang] ?? S.en;
  const qs =
    preset === "world"
      ? new URLSearchParams({
          preset,
          q:
            normalizePlaceKeyword(place.name)
              .replace(/[^\p{L}\p{N} .,'()-]/gu, " ")
              .trim()
              .slice(0, 60) || "coast",
          lat: place.lat,
          lon: place.lon,
        })
      : new URLSearchParams({ preset });
  const r = useRelay(`/api/hydroshare?${qs}`),
    st = statusOf(r, (d) => !d.items.length && !d.regional.length),
    d = r.data;
  return (
    <section
      className="py-4 space-y-2"
      data-testid="place-section-datasets"
      data-state={st}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        {!inAccordion && (
          <h3 className="text-sm font-medium flex items-center gap-2 min-w-0">
            <Database className="size-4 text-m-accent-fg shrink-0" />
            <span className="truncate">{s.title}</span>
          </h3>
        )}
        <span className="flex items-center gap-1 shrink-0">
          <span className={`text-xs ${st === "stale" ? "text-amberx" : "text-m-fg2"}`}>
            {s[st]}
          </span>
          {(st === "error" || st === "stale") && (
            <Button
              variant="ghost"
              size="icon"
              onClick={r.retry}
              aria-label={`${s.retry} ${s.title}`}
              title={s.retry}
              className="text-m-fg"
            >
              <RefreshCw />
            </Button>
          )}
        </span>
      </div>
      {r.error && (
        <p role="alert" className="text-xs text-m-danger-fg">
          {ERR[lang]?.[r.error] ?? ERR.en.UPSTREAM_OUTAGE}
        </p>
      )}
      {d && (
        <>
          <p className="text-[11px] text-m-fg3">
            {s.counts(d.coverageTotal, d.regionalTotal)} · {s.pages(d.pagesFetched)}
          </p>
          {d.truncated && <p className="text-xs text-amberx">{s.partial}</p>}
          {d.items.length ? (
            <>
              <p className="text-[11px] text-m-fg2">{s.inArea}</p>
              <ul className="space-y-2">
                {d.items.map((x) => (
                  <Item key={x.id} x={x} />
                ))}
              </ul>
            </>
          ) : (
            <p className="text-xs text-m-fg2">{s.none}</p>
          )}
          {d.regional.length > 0 && (
            <>
              <p className="text-[11px] text-amberx">{s.regional}</p>
              <ul className="space-y-2">
                {d.regional.map((x) => (
                  <Item key={x.id} x={x} />
                ))}
              </ul>
            </>
          )}
          <a
            href={d.searchUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-m-accent-fg inline-flex items-center"
          >
            {s.search}
            <ExternalLink className="size-3 ml-0.5" />
          </a>
          <p className="text-[11px] text-m-fg3 break-words">
            {s.fetched}: {d.fetchedAt} UTC ·{" "}
            <a href={d.source} target="_blank" rel="noreferrer" className="text-m-accent-fg">
              {s.source}
            </a>
          </p>
        </>
      )}
    </section>
  );
}
