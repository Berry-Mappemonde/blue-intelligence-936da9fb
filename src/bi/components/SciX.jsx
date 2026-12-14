import { useEffect, useRef, useState } from "react";
import { BookOpen, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SCIX_PREVIEW,
  SCIX_THEMES,
  filterSciXPapers,
  formatSciXCitation,
  sanitizePlaceKeyword,
  scixBrowserPath,
  scixSearchUrl,
  scixUserKeyword,
  sortSciXPapersByTitle,
} from "@/lib/scix";
import { scixTitlePieces } from "@/lib/scix-title";
import { makeT } from "../i18n";
import { readSourceCache, writeSourceCache } from "../lib/sourceCache";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";
import { ERR } from "./seismicShared";
import { normalizePlaceKeyword } from "@/lib/places";

const S = {
  en: {
    loading: "Loading…",
    ok: "Available",
    stale: "Stale cached data",
    retry: "Retry",
    fetched: "Fetched",
    source: "Source",
    unconfigured:
      "SciX credentials are not configured on the server. The search link still opens this place.",
    unauthorized: "SciX rejected the server credentials.",
    rate: "SciX rate limit reached.",
    empty: "No SciX papers matched this place.",
    error: "SciX is unavailable.",
    citations: (n) => (n == null ? "citations: —" : `citations: ${n}`),
    more: "et al.",
  },
  fr: {
    loading: "Chargement…",
    ok: "Disponible",
    stale: "Données en cache anciennes",
    retry: "Réessayer",
    fetched: "Récupérée",
    source: "Source",
    unconfigured:
      "Les identifiants SciX ne sont pas configurés sur le serveur. Le lien de recherche ouvre quand même ce lieu.",
    unauthorized: "SciX a refusé les identifiants du serveur.",
    rate: "Limite de débit SciX atteinte.",
    empty: "Aucune publication SciX ne correspond à ce lieu.",
    error: "SciX est indisponible.",
    citations: (n) => (n == null ? "citations : —" : `citations : ${n}`),
    more: "et al.",
  },
};
const THEME_KEY = {
  all: "scixThemeAll",
  ocean: "scixThemeOcean",
  tides: "scixThemeTides",
  sediments: "scixThemeSediments",
  biodiversity: "scixThemeBiodiversity",
};
const CODES = new Set([
  "AUTH_UNCONFIGURED",
  "UPSTREAM_AUTH",
  "RATE_LIMIT",
  "TIMEOUT",
  "UPSTREAM_OUTAGE",
  "PARSE_FAILURE",
  "CACHE_UNAVAILABLE",
  "UPSTREAM_REDIRECT",
]);
function ScixTitle({ title }) {
  return scixTitlePieces(title).map((piece, index) => {
    const key = `${piece.mark}:${index}`;
    if (piece.mark === "sub") return <sub key={key}>{piece.text}</sub>;
    if (piece.mark === "sup") return <sup key={key}>{piece.text}</sup>;
    return <span key={key}>{piece.text}</span>;
  });
}

function keywordFor(preset, place) {
  const keyword = sanitizePlaceKeyword(normalizePlaceKeyword(place?.name ?? ""));
  if (keyword.length >= 2) return keyword;
  if (preset === "nyc" || preset === "pr-usvi")
    return preset === "nyc" ? "New York" : "Puerto Rico";
  return "coast";
}
function useScix(url, fallback) {
  const [rev, setRev] = useState(0);
  const cacheKey = `scix:${url}`;
  const [state, setState] = useState(
    () => readSourceCache(cacheKey) ?? { data: null, error: null, searchUrl: fallback },
  );
  useEffect(() => {
    const controller = new AbortController();
    const bounded = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const hit = rev === 0 ? readSourceCache(cacheKey) : undefined;
    if (rev > 0) setState({ data: null, error: null, searchUrl: fallback });
    else if (hit) setState(hit);
    const publish = (next) => {
      if (next.data || next.error) writeSourceCache(cacheKey, next);
      setState(next);
    };
    fetch(url, { signal: bounded.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const error = new Error(
            CODES.has(body.error?.code) ? body.error.code : "UPSTREAM_OUTAGE",
          );
          error.searchUrl = body.searchUrl || fallback;
          throw error;
        }
        return body;
      })
      .then((data) => {
        if (!controller.signal.aborted)
          publish({ data, error: null, searchUrl: data.searchUrl || fallback });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const previous = readSourceCache(cacheKey);
        if (previous?.data && bounded.signal.aborted) return;
        publish({
          data: null,
          error: bounded.signal.aborted
            ? "TIMEOUT"
            : CODES.has(error.message)
              ? error.message
              : "UPSTREAM_OUTAGE",
          searchUrl: error.searchUrl || fallback,
        });
      })
      .finally(() => bounded.clear());
    return () => {
      controller.abort();
      bounded.clear();
    };
  }, [url, fallback, rev, cacheKey]);
  return { ...state, retry: () => setRev((value) => value + 1) };
}
const chip = (on) =>
  `min-h-8 px-2 rounded border text-xs ${on ? "bg-m-selected text-m-fg border-m-line" : "bg-transparent text-m-fg2 border-m-line"}`;

export default function SciX({ place, preset, lang, title, inAccordion = false }) {
  const s = S[lang] ?? S.en;
  const t = makeT(lang === "fr" ? "fr" : "en");
  const keyword = keywordFor(preset, place);
  const [scope, setScope] = useState("exact");
  const [theme, setTheme] = useState("all");
  const [sort, setSort] = useState("relevance");
  const [serverSort, setServerSort] = useState("relevance");
  const [draft, setDraft] = useState("");
  const [userKeyword, setUserKeyword] = useState("");
  const [keywordError, setKeywordError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState("");
  const copyTimer = useRef(0);
  const path = scixBrowserPath({
    placeName: keyword,
    lat: place.lat,
    lon: place.lon,
    scope,
    theme,
    sort: serverSort,
    ...(userKeyword ? { userKeyword } : {}),
  });
  if (!path.startsWith("/api/scix?")) throw new Error("SciX stays on the same-origin relay");
  const fallback = scixSearchUrl(keyword);
  const result = useScix(path, fallback);
  useEffect(() => {
    setExpanded(false);
  }, [path]);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);
  const chooseSort = (next) => {
    setSort(next);
    if (next !== "title") setServerSort(next);
  };
  const submitSearch = (event) => {
    event.preventDefault();
    if (!draft.trim()) {
      setKeywordError(false);
      setUserKeyword("");
      return;
    }
    const cleaned = scixUserKeyword(draft);
    if (!cleaned) {
      setKeywordError(true);
      return;
    }
    setKeywordError(false);
    setUserKeyword(cleaned);
  };
  const copyCitation = async (paper) => {
    try {
      await navigator.clipboard.writeText(formatSciXCitation(paper));
      setCopied(paper.bibcode);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(
        () => setCopied((current) => (current === paper.bibcode ? "" : current)),
        2000,
      );
    } catch {
      setCopied("");
    }
  };
  const outcome =
    result.error === "AUTH_UNCONFIGURED"
      ? "unconfigured"
      : result.error === "UPSTREAM_AUTH"
        ? "unauthorized"
        : result.error === "RATE_LIMIT"
          ? "rate-limit"
          : result.error
            ? "error"
            : !result.data
              ? "loading"
              : result.data.cache?.stale
                ? "stale"
                : result.data.outcome === "empty" || !result.data.papers?.length
                  ? "empty"
                  : "ok";
  const state =
    outcome === "empty"
      ? "no-data"
      : outcome === "rate-limit"
        ? "error"
        : outcome === "unauthorized"
          ? "unauthorized"
          : outcome;
  const notice =
    outcome === "unconfigured"
      ? s.unconfigured
      : outcome === "unauthorized"
        ? s.unauthorized
        : outcome === "rate-limit"
          ? s.rate
          : outcome === "error"
            ? (ERR[lang]?.[result.error] ?? s.error)
            : null;
  const loaded = Array.isArray(result.data?.papers) ? result.data.papers : [];
  const filtered = filterSciXPapers(loaded, draft);
  const ordered = sort === "title" ? sortSciXPapersByTitle(filtered) : filtered;
  const visible = expanded ? ordered : ordered.slice(0, SCIX_PREVIEW);
  return (
    <section
      className="py-4 space-y-2"
      data-testid="place-section-papers"
      data-state={state}
      data-outcome={outcome}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        {!inAccordion && (
          <h3 className="text-sm font-medium flex items-center gap-2 min-w-0">
            <BookOpen className="size-4 text-m-accent-fg shrink-0" />
            <span className="truncate">{title}</span>
          </h3>
        )}
        <span className="flex items-center gap-1 shrink-0">
          <span
            className={`text-xs ${outcome === "stale" || outcome === "rate-limit" ? "text-amberx" : "text-m-fg2"}`}
          >
            {outcome === "loading"
              ? s.loading
              : outcome === "ok"
                ? s.ok
                : outcome === "stale"
                  ? s.stale
                  : outcome === "empty"
                    ? s.empty
                    : s.error}
          </span>
          {(outcome === "error" ||
            outcome === "rate-limit" ||
            outcome === "stale" ||
            outcome === "unauthorized") && (
            <Button
              variant="ghost"
              size="icon"
              onClick={result.retry}
              aria-label={`${s.retry} ${title}`}
              title={s.retry}
              className="text-m-fg"
            >
              <RefreshCw />
            </Button>
          )}
        </span>
      </div>
      <div className="space-y-2" data-testid="scix-controls">
        <form role="search" className="flex gap-1" onSubmit={submitSearch}>
          <input
            className="m-field min-w-0"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label={t("scixSearchLabel")}
            placeholder={t("scixSearchPlaceholder")}
            data-testid="scix-search-input"
          />
          <button
            type="submit"
            className="m-btn m-btn-secondary m-btn-sm shrink-0"
            data-testid="scix-search-submit"
          >
            {t("scixSearchSubmit")}
          </button>
        </form>
        {keywordError && (
          <p role="alert" className="text-xs text-m-fg2" data-testid="scix-keyword-hint">
            {t("scixKeywordInvalid")}
          </p>
        )}
        <div role="radiogroup" aria-label={t("scixScopeLabel")} className="flex flex-wrap gap-1">
          <button
            type="button"
            role="radio"
            aria-checked={scope === "exact"}
            className={chip(scope === "exact")}
            data-testid="scix-scope-exact"
            onClick={() => setScope("exact")}
          >
            {t("scixExact")}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={scope === "region"}
            className={chip(scope === "region")}
            data-testid="scix-scope-region"
            onClick={() => setScope("region")}
          >
            {t("scixRegion")}
          </button>
        </div>
        <div role="group" aria-label={t("scixThemeLabel")} className="flex flex-wrap gap-1">
          {SCIX_THEMES.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={theme === id}
              className={chip(theme === id)}
              data-testid={`scix-theme-${id}`}
              onClick={() => setTheme(id)}
            >
              {t(THEME_KEY[id])}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-m-fg2">
          {t("scixSortLabel")}
          <select
            className="m-field m-select max-w-48"
            data-testid="scix-sort"
            aria-label={t("scixSortLabel")}
            value={sort}
            onChange={(event) => chooseSort(event.target.value)}
          >
            <option value="relevance">{t("scixSortRelevance")}</option>
            <option value="newest">{t("scixSortNewest")}</option>
            <option value="cited">{t("scixSortCited")}</option>
            <option value="title">{t("scixSortTitle")}</option>
          </select>
        </label>
      </div>
      {notice && (
        <p role="alert" className="text-xs text-m-fg2">
          {notice}
        </p>
      )}
      {loaded.length > 0 &&
        outcome !== "empty" &&
        (ordered.length === 0 ? (
          <p className="text-xs text-m-fg2" data-testid="scix-no-match">
            {t("scixNoMatch")}
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {visible.map((paper) => {
                const authors = paper.authors.slice(0, 3).join(", ");
                const copiedNow = copied === paper.bibcode;
                return (
                  <li key={paper.bibcode} className="text-xs space-y-0.5" data-testid="scix-paper">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={paper.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-m-accent-fg break-words"
                      >
                        <ScixTitle title={paper.title} />
                        <ExternalLink className="inline size-3 ml-0.5" />
                      </a>
                      <button
                        type="button"
                        className="shrink-0 inline-flex items-center gap-1 min-h-8 px-2 text-xs text-m-accent-fg"
                        data-testid="scix-copy"
                        aria-label={copiedNow ? t("scixCopied") : t("scixCopy")}
                        onClick={() => {
                          void copyCitation(paper);
                        }}
                      >
                        <Copy className="size-3" />
                        {copiedNow ? t("scixCopied") : t("scixCopy")}
                      </button>
                    </div>
                    <p className="text-m-fg2 break-words">
                      {authors || "—"}
                      {paper.authors.length > 3 ? ` ${s.more}` : ""} · {paper.year ?? "—"} ·{" "}
                      {s.citations(paper.citation_count)}
                    </p>
                    <p className="font-mono text-m-fg3 break-words">
                      {paper.bibcode}
                      {paper.doi && (
                        <>
                          {" "}
                          · DOI{" "}
                          <a
                            href={`https://doi.org/${paper.doi}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-m-accent-fg"
                          >
                            {paper.doi}
                          </a>
                        </>
                      )}
                    </p>
                  </li>
                );
              })}
            </ul>
            {ordered.length > SCIX_PREVIEW && (
              <button
                type="button"
                className="text-xs text-m-accent-fg min-h-8"
                data-testid="scix-toggle"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? t("scixShowFewer") : `${t("scixShowAll")} (${ordered.length})`}
              </button>
            )}
          </>
        ))}
      <a
        href={result.searchUrl || fallback}
        target="_blank"
        rel="noreferrer"
        data-testid="scix-search"
        className="text-xs text-m-accent-fg inline-flex items-center"
      >
        {t("scixOpen")}
        <ExternalLink className="size-3 ml-0.5" />
      </a>
      {result.data?.fetchedAt && (
        <p className="text-[11px] text-m-fg3 break-words">
          {s.fetched}: {result.data.fetchedAt} UTC ·{" "}
          <a
            href="https://scixplorer.org"
            target="_blank"
            rel="noreferrer"
            className="text-m-accent-fg"
            data-testid="scix-source"
          >
            {s.source}
          </a>{" "}
          · {result.data.attribution}
        </p>
      )}
    </section>
  );
}
