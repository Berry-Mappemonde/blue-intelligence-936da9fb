import { useEffect, useState } from "react";
import { RefreshCw, Droplets, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  WATER_PARAMETERS,
  WATER_LABELS,
  waterBbox,
  mapObservation,
  selectWaterSites,
  observationFreshness,
} from "@/lib/usgs-water";
import { readSourceCache, writeSourceCache } from "../lib/sourceCache";
import { SOURCE_TIMEOUT_MS, withDeadline } from "../lib/sourceLoad";

const LOCATIONS_TIMEOUT_MS = 8_000;
const usgsKey = (lat, lon) => `usgs:${lat},${lon}`;
const emptyUsgs = { sites: null, water: null, siteError: null, waterError: null };
const strings = {
  en: {
    title: "USGS water",
    loading: "Loading…",
    empty: "No data",
    retry: "Retry",
    stale: "Stale",
    unknown: "Unknown",
    observed: "Observed",
    fetched: "Fetched",
    local: "local",
    partial: "Partial search",
    cached: "Stale cached data",
    fresh: "Available",
    Provisional: "Provisional",
    Approved: "Approved",
    Unknown: "Unknown",
  },
  fr: {
    title: "Eau USGS",
    loading: "Chargement…",
    empty: "Aucune donnée",
    retry: "Réessayer",
    stale: "Ancienne",
    unknown: "Inconnue",
    observed: "Observée",
    fetched: "Récupérée",
    local: "locale",
    partial: "Recherche partielle",
    cached: "Données en cache anciennes",
    fresh: "Disponible",
    Provisional: "Provisoire",
    Approved: "Approuvée",
    Unknown: "Inconnu",
  },
};
const errors = {
  en: {
    RATE_LIMIT: "USGS rate limit reached",
    TIMEOUT: "USGS timed out",
    UPSTREAM_OUTAGE: "USGS unavailable",
    PARSE_FAILURE: "Invalid USGS response",
    CACHE_UNAVAILABLE: "Cache unavailable",
    UPSTREAM_REDIRECT: "USGS redirect rejected",
  },
  fr: {
    RATE_LIMIT: "Limite USGS atteinte",
    TIMEOUT: "Délai USGS dépassé",
    UPSTREAM_OUTAGE: "USGS indisponible",
    PARSE_FAILURE: "Réponse USGS invalide",
    CACHE_UNAVAILABLE: "Cache indisponible",
    UPSTREAM_REDIRECT: "Redirection USGS refusée",
  },
};
export default function UsgsWater({ place, lang, inAccordion = false }) {
  const s = strings[lang] ?? strings.en;
  const [revision, setRevision] = useState(0),
    [state, setState] = useState(() => readSourceCache(usgsKey(place.lat, place.lon)) ?? emptyUsgs);
  useEffect(() => {
    const key = usgsKey(place.lat, place.lon);
    const hit = revision === 0 ? readSourceCache(key) : undefined;
    const controller = new AbortController();
    const waterBound = withDeadline(controller.signal, SOURCE_TIMEOUT_MS);
    const sitesController = new AbortController();
    const sitesTimer = setTimeout(() => sitesController.abort(), LOCATIONS_TIMEOUT_MS);
    if (revision > 0) setState(emptyUsgs);
    else if (hit) setState(hit);
    const publish = (patch) => {
      if (controller.signal.aborted) return;
      setState((prev) => {
        const next = { ...prev, ...patch };
        if (next.water || next.waterError) writeSourceCache(key, next);
        return next;
      });
    };
    const bbox = waterBbox(place.lat, place.lon).join(",");
    const load = (kind, collection, signal, timedOut) => {
      const params = new URLSearchParams({
        collection,
        bbox,
        limit: "100",
        pages: "2",
        ...(kind === "water" ? { parameter_code: WATER_PARAMETERS.join(",") } : {}),
      });
      fetch(`/api/usgs-proxy?${params}`, { signal })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
          return d;
        })
        .then((data) => {
          if (!controller.signal.aborted) publish({ [kind]: data });
        })
        .catch((e) => {
          if (controller.signal.aborted) return;
          const code = timedOut()
            ? "TIMEOUT"
            : e?.message in errors.en
              ? e.message
              : "UPSTREAM_OUTAGE";
          publish({ [`${kind === "sites" ? "site" : "water"}Error`]: code });
        });
    };
    load(
      "sites",
      "monitoring-locations",
      sitesController.signal,
      () => sitesController.signal.aborted,
    );
    load("water", "latest-continuous", waterBound.signal, () => waterBound.signal.aborted);
    return () => {
      controller.abort();
      waterBound.clear();
      clearTimeout(sitesTimer);
      sitesController.abort();
    };
  }, [place.lat, place.lon, revision]);
  const sites = selectWaterSites(
    state.sites?.features ?? [],
    state.water?.features ?? [],
    place.lat,
    place.lon,
  );
  const observations = state.water
    ? state.water.features.map((f) => mapObservation(f, state.water.fetchedAt)).filter(Boolean)
    : [];
  // A monitoring-locations timeout must not hide continuous measurements.
  const error = state.water ? null : state.waterError;
  const loading = !state.water && !state.waterError;
  const cached = state.sites?.cache?.stale || state.water?.cache?.stale;
  const status = error
    ? "error"
    : loading
      ? "loading"
      : cached
        ? "stale"
        : sites.length &&
            observations.some((o) => sites.some((site) => site.id === o.siteId) && o.value !== null)
          ? "ok"
          : "no-data";
  const retry = (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setRevision((v) => v + 1)}
      aria-label={`${s.retry} ${s.title}`}
      title={s.retry}
      className="text-m-fg shrink-0"
    >
      <RefreshCw />
    </Button>
  );
  return (
    <section
      className="py-4 space-y-3"
      data-testid="place-section-water"
      data-state={status}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        {!inAccordion && (
          <h3 className="text-sm font-medium flex items-center gap-2">
            <Droplets className="size-4 text-m-accent-fg" />
            {s.title}
          </h3>
        )}
        <span className="text-xs text-m-fg2">
          {status === "ok"
            ? s.fresh
            : status === "no-data"
              ? s.empty
              : status === "stale"
                ? s.cached
                : status === "loading"
                  ? s.loading
                  : ""}
        </span>
        {(error || cached) && retry}
      </div>
      {error && (
        <p role="alert" className="text-xs text-m-danger-fg">
          {errors[lang]?.[error] ?? errors.en.UPSTREAM_OUTAGE}
        </p>
      )}
      {cached && (
        <p className="text-xs text-amberx">
          {s.cached} ·{" "}
          {errors[lang]?.[state.water?.warning?.code ?? state.sites?.warning?.code] ?? ""}
        </p>
      )}
      {(state.sites?.partial || state.water?.partial) && (
        <p className="text-xs text-amberx">{s.partial}</p>
      )}
      {sites.map((site) => (
        <div
          key={site.id}
          data-testid={`water-site-${site.id}`}
          className="space-y-2 border-t border-m-line-soft pt-3"
        >
          <a
            href={site.url}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-m-accent-fg flex items-start gap-1 break-words"
          >
            <span>
              {site.name}
              <br />
              <span className="font-mono">
                {site.id} · {site.type}
              </span>
            </span>
            <ExternalLink className="size-3 shrink-0 mt-1" />
          </a>
          {observations
            .filter((o) => o.siteId === site.id)
            .map((o) => {
              const freshness = observationFreshness(o.observedAt);
              return (
                <div key={o.sourceId} className="text-xs space-y-1">
                  <div className="flex justify-between items-start gap-2">
                    <a href={o.sourceUrl} target="_blank" rel="noreferrer" className="text-m-fg2">
                      {WATER_LABELS[o.parameter]?.[lang]} · {o.parameter}
                    </a>
                    <span
                      className="font-mono text-m-fg text-right"
                      tabIndex={0}
                      title={`${String(o.rawValue ?? s.empty)} ${o.rawUnit}`}
                    >
                      {o.value === null
                        ? s.empty
                        : `${new Intl.NumberFormat(lang, { maximumSignificantDigits: 6 }).format(o.value)} ${o.unit}`}
                    </span>
                  </div>
                  <p className="text-m-fg2">
                    {s[o.approval]}
                    <span
                      data-freshness={freshness}
                      className={freshness === "stale" ? "text-amberx ml-2" : "text-m-fg2 ml-2"}
                    >
                      {freshness === "fresh"
                        ? lang === "fr"
                          ? "Récente"
                          : "Fresh"
                        : freshness === "stale"
                          ? s.stale
                          : s.unknown}
                    </span>
                    {o.qualifiers.length ? ` · ${o.qualifiers.join(", ")}` : ""}
                  </p>
                  <p className="text-m-fg2 break-words">
                    {s.observed}: {o.observedAt ?? s.unknown}{" "}
                    {o.observedAt && (
                      <>
                        <br />
                        <LocalTime date={o.observedAt} lang={lang} /> · {s.local}
                      </>
                    )}
                  </p>
                  <p className="text-m-fg3 break-words">
                    {s.fetched}: {o.fetchedAt} · UTC
                  </p>
                </div>
              );
            })}
          {!observations.some((o) => o.siteId === site.id) && (
            <p className="text-xs text-m-fg2">
              {state.water ? s.empty : state.waterError ? "" : s.loading}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
function LocalTime({ date, lang }) {
  return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(date),
  );
}
