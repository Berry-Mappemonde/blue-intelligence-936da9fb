import { useEffect, useState } from "react";
import { RefreshCw, Activity, ExternalLink, Radio, MoveVertical } from "lucide-react";
import { Button } from "@/components/ui/button";

const S = {
  en: {
    stations: "EarthScope seismic stations",
    gnss: "GNSS vertical motion",
    quakes: "USGS earthquakes",
    loading: "Loading…",
    ok: "Available",
    "no-data": "No data",
    error: "Unavailable",
    stale: "Stale cached data",
    retry: "Retry",
    fetched: "Fetched",
    cache: "Cache",
    hit: "hit",
    miss: "fresh fetch",
    expires: "expires",
    source: "Source",
    operating: "operating",
    km: "km",
    elev: "elev.",
    noStations: (r) => `No EarthScope FDSN stations within ${r} km`,
    noGnss: (r) => `No EarthScope-archived GNSS sites within ${r} km`,
    noQuakes: (r, d) => `No M≥2.5 earthquakes within ${r} km in the last ${d} days`,
    days: (d) => `Last ${d} days`,
    more: (n) => `${n} more not shown`,
    showAll: (n) => `Show all (${n})`,
    showFewer: "Show the 10 nearest",
    frame: "Frame",
    span: "Span",
    epochs: "epochs",
    velocity: "Vertical velocity (Up)",
    sigma: "1σ formal",
    ci: "95% interval",
    fit: "linear fit, no seasonal model",
    caveat: "Formal uncertainty assumes white noise and no offsets; true uncertainty is larger.",
    reasons: {
      SPAN_UNDER_3_YEARS: "Metadata only: series shorter than 3 years",
      TOO_FEW_EPOCHS: "Metadata only: too few epochs",
      NO_SERIES: "Metadata only: no cleaned position series published for this frame",
    },
    notFdsn: "Positions come from EarthScope GNSS web services, not FDSN.",
    sessions: "sessions",
    depth: "depth",
    partial: "Limited to 100 events",
  },
  fr: {
    stations: "Stations sismiques EarthScope",
    gnss: "Mouvement vertical GNSS",
    quakes: "Séismes USGS",
    loading: "Chargement…",
    ok: "Disponible",
    "no-data": "Aucune donnée",
    error: "Indisponible",
    stale: "Données en cache anciennes",
    retry: "Réessayer",
    fetched: "Récupérée",
    cache: "Cache",
    hit: "en cache",
    miss: "requête directe",
    expires: "expire",
    source: "Source",
    operating: "en service",
    km: "km",
    elev: "alt.",
    noStations: (r) => `Aucune station FDSN EarthScope à moins de ${r} km`,
    noGnss: (r) => `Aucun site GNSS archivé par EarthScope à moins de ${r} km`,
    noQuakes: (r, d) => `Aucun séisme M≥2,5 à moins de ${r} km ces ${d} derniers jours`,
    days: (d) => `${d} derniers jours`,
    more: (n) => `${n} autres non affichées`,
    showAll: (n) => `Tout afficher (${n})`,
    showFewer: "Afficher les 10 plus proches",
    frame: "Référentiel",
    span: "Période",
    epochs: "époques",
    velocity: "Vitesse verticale (Up)",
    sigma: "1σ formel",
    ci: "intervalle à 95 %",
    fit: "ajustement linéaire, sans modèle saisonnier",
    caveat:
      "L’incertitude formelle suppose un bruit blanc sans sauts ; l’incertitude réelle est plus grande.",
    reasons: {
      SPAN_UNDER_3_YEARS: "Métadonnées seules : série de moins de 3 ans",
      TOO_FEW_EPOCHS: "Métadonnées seules : trop peu d’époques",
      NO_SERIES: "Métadonnées seules : aucune série nettoyée publiée pour ce référentiel",
    },
    notFdsn: "Les positions proviennent des services web GNSS EarthScope, pas de FDSN.",
    sessions: "sessions",
    depth: "prof.",
    partial: "Limité à 100 événements",
  },
};
export const ERR = {
  en: {
    RATE_LIMIT: "Rate limit reached",
    TIMEOUT: "Timed out",
    UPSTREAM_OUTAGE: "Service unavailable",
    PARSE_FAILURE: "Invalid response",
    CACHE_UNAVAILABLE: "Cache unavailable",
    UPSTREAM_REDIRECT: "Redirect rejected",
  },
  fr: {
    RATE_LIMIT: "Limite atteinte",
    TIMEOUT: "Délai dépassé",
    UPSTREAM_OUTAGE: "Service indisponible",
    PARSE_FAILURE: "Réponse invalide",
    CACHE_UNAVAILABLE: "Cache indisponible",
    UPSTREAM_REDIRECT: "Redirection refusée",
  },
};

export function useRelay(url) {
  const [rev, setRev] = useState(0),
    [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    if (!url) {
      setState({ data: null, error: null });
      return;
    }
    const c = new AbortController();
    setState({ data: null, error: null });
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => {
        if (!c.signal.aborted) setState({ data, error: null });
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setState({ data: null, error: e.message in ERR.en ? e.message : "UPSTREAM_OUTAGE" });
      });
    return () => c.abort();
  }, [url, rev]);
  return { ...state, retry: () => setRev((v) => v + 1) };
}
export const statusOf = (r, empty) =>
  r.error
    ? "error"
    : !r.data
      ? "loading"
      : r.data.cache?.stale
        ? "stale"
        : empty(r.data)
          ? "no-data"
          : "ok";
const fmt = (lang, v, d = 1) =>
  new Intl.NumberFormat(lang, { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);

function Block({ id, icon: Icon, title, status, r, s, lang, children }) {
  return (
    <div
      className="space-y-2 pt-3 first:pt-0"
      data-testid={`seismic-${id}`}
      data-state={status}
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-medium flex items-center gap-2 min-w-0">
          <Icon className="size-4 text-m-accent-fg shrink-0" />
          <span className="truncate">{title}</span>
        </h4>
        <span className="flex items-center gap-1 shrink-0">
          <span className={`text-xs ${status === "stale" ? "text-amberx" : "text-m-fg2"}`}>
            {s[status]}
          </span>
          {(status === "error" || status === "stale") && (
            <Button
              variant="ghost"
              size="icon"
              onClick={r.retry}
              aria-label={`${s.retry} ${title}`}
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
      {r.data?.warning && (
        <p className="text-xs text-amberx">
          {s.stale} · {ERR[lang]?.[r.data.warning.code] ?? ""}
        </p>
      )}
      {r.data && children()}
      {r.data && <Meta d={r.data} s={s} />}
    </div>
  );
}
function Meta({ d, s }) {
  return (
    <p className="text-[11px] text-m-fg3 break-words">
      {s.fetched}: {d.fetchedAt} UTC · {s.cache}: {d.cache?.hit ? s.hit : s.miss} ({d.cache?.scope}
      ), {s.expires} {d.cache?.expiresAt} ·{" "}
      <a href={d.source} target="_blank" rel="noreferrer" className="text-m-accent-fg">
        {s.source}
        <ExternalLink className="inline size-3 ml-0.5" />
      </a>
      <br />
      {d.attribution}
    </p>
  );
}

// The relay returns up to 25 stations, nearest first; the card opens on the nearest few.
export const STATIONS_VISIBLE = 10;
function Stations({ place, s, lang }) {
  const r = useRelay(`/api/earthscope-stations?lat=${place.lat}&lon=${place.lon}`),
    st = statusOf(r, (d) => !d.stations.length);
  const [all, setAll] = useState(false);
  return (
    <Block id="stations" icon={Radio} title={s.stations} status={st} r={r} s={s} lang={lang}>
      {() => (
        <>
          {!r.data.stations.length ? (
            <p className="text-xs text-m-fg2">{s.noStations(r.data.query.radiusKm)}</p>
          ) : (
            <ul className="text-xs space-y-1.5" data-testid="seismic-station-list">
              {(all ? r.data.stations : r.data.stations.slice(0, STATIONS_VISIBLE)).map((x) => (
                <li
                  key={`${x.network}.${x.station}.${x.start}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"
                >
                  <span className="min-w-0 break-words">
                    <span className="font-mono text-m-fg">
                      {x.network}.{x.station}
                    </span>{" "}
                    <span className="text-m-fg2">{x.name}</span>
                    <br />
                    <span className="text-m-fg3 font-mono">
                      {x.lat.toFixed(4)}, {x.lon.toFixed(4)} · {s.elev} {x.elevationM ?? "—"} m ·{" "}
                      {x.start?.slice(0, 10)} → {x.operating ? s.operating : x.end?.slice(0, 10)}
                    </span>
                  </span>
                  <span className="font-mono text-m-fg2">
                    {fmt(lang, x.distanceKm)} {s.km}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {r.data.stations.length > STATIONS_VISIBLE && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAll((v) => !v)}
              aria-expanded={all}
              className="text-m-accent-fg text-xs h-7 px-2"
              data-testid="seismic-stations-toggle"
            >
              {all ? s.showFewer : s.showAll(r.data.stations.length)}
            </Button>
          )}
          {all && r.data.truncated && (
            <p className="text-xs text-m-fg2">{s.more(r.data.total - r.data.stations.length)}</p>
          )}
        </>
      )}
    </Block>
  );
}

function Velocity({ site, place, s, lang }) {
  const r = useRelay(`/api/gnss-relay?site=${site.id}&lat=${place.lat}&lon=${place.lon}`);
  if (r.error)
    return (
      <p className="text-xs text-m-danger-fg" role="alert">
        {ERR[lang]?.[r.error]}{" "}
        <Button variant="ghost" size="sm" onClick={r.retry} className="text-m-fg text-xs h-7">
          <RefreshCw />
          {s.retry}
        </Button>
      </p>
    );
  if (!r.data) return <p className="text-xs text-m-fg2">{s.loading}</p>;
  const d = r.data,
    v = d.velocity;
  return (
    <div
      className="text-xs space-y-1"
      data-testid={`gnss-velocity-${site.id}`}
      data-has-velocity={v ? "yes" : "no"}
    >
      {v ? (
        <>
          <p className="flex justify-between gap-2">
            <span className="text-m-fg2">{s.velocity}</span>
            <span className="font-mono text-m-fg">
              {v.mmPerYr >= 0 ? "+" : ""}
              {fmt(lang, v.mmPerYr, 2)} mm/yr
            </span>
          </p>
          <p className="text-m-fg2 font-mono">
            {s.sigma} ±{fmt(lang, v.sigmaMmPerYr, 2)} · {s.ci} [{fmt(lang, v.ci95MmPerYr[0], 2)},{" "}
            {fmt(lang, v.ci95MmPerYr[1], 2)}]
          </p>
          <p className="text-m-fg2">
            {s.fit}. {s.caveat}
          </p>
        </>
      ) : (
        <p className="text-amberx">{s.reasons[d.reason] ?? d.reason}</p>
      )}
      <p className="text-m-fg3 font-mono break-words">
        {s.frame} {d.frame} ({d.analysisCenter}) · {s.span} {d.firstEpoch?.slice(0, 10) ?? "—"} →{" "}
        {d.lastEpoch?.slice(0, 10) ?? "—"}
        {d.spanYears != null ? ` (${fmt(lang, d.spanYears, 1)} yr)` : ""} · N={d.epochs} {s.epochs}
      </p>
      {d.cache?.stale && <p className="text-amberx">{s.stale}</p>}
      <p className="text-[11px] text-m-fg3">
        {s.fetched}: {d.fetchedAt} UTC · {s.cache}: {d.cache?.hit ? s.hit : s.miss} ·{" "}
        <a href={d.source} target="_blank" rel="noreferrer" className="text-m-accent-fg">
          {s.source}
          <ExternalLink className="inline size-3 ml-0.5" />
        </a>
      </p>
    </div>
  );
}
function Gnss({ place, s, lang }) {
  const r = useRelay(`/api/gnss-relay?lat=${place.lat}&lon=${place.lon}`),
    st = statusOf(r, (d) => !d.sites.length);
  return (
    <Block id="gnss" icon={MoveVertical} title={s.gnss} status={st} r={r} s={s} lang={lang}>
      {() => (
        <>
          {!r.data.sites.length ? (
            <p className="text-xs text-m-fg2">{s.noGnss(r.data.query.radiusKm)}</p>
          ) : (
            <ul className="space-y-3">
              {r.data.sites.map((x, i) => (
                <li key={x.id} className="space-y-1" data-testid={`gnss-site-${x.id}`}>
                  <p className="text-xs grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <span className="min-w-0 break-words">
                      <a
                        href={`https://www.unavco.org/instrumentation/networks/status/nota/overview/${x.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-m-accent-fg"
                      >
                        {x.id}
                      </a>{" "}
                      <span className="text-m-fg2">{x.name}</span>
                      <br />
                      <span className="text-m-fg3 font-mono">
                        {x.lat.toFixed(4)}, {x.lon.toFixed(4)} · {s.sessions}{" "}
                        {x.firstSession?.slice(0, 10)} → {x.lastSession?.slice(0, 10)}
                      </span>
                    </span>
                    <span className="font-mono text-m-fg2">
                      {fmt(lang, x.distanceKm)} {s.km}
                    </span>
                  </p>
                  {i < 3 && <Velocity site={x} place={place} s={s} lang={lang} />}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-m-fg3">{s.notFdsn}</p>
        </>
      )}
    </Block>
  );
}
function QuakeWindow({ place, days, s, lang }) {
  const r = useRelay(`/api/usgs-quakes?lat=${place.lat}&lon=${place.lon}&days=${days}`),
    st = statusOf(r, (d) => !d.events.length);
  return (
    <Block
      id={`quakes-${days}`}
      icon={Activity}
      title={`${s.quakes} · ${s.days(days)}`}
      status={st}
      r={r}
      s={s}
      lang={lang}
    >
      {() => (
        <>
          {!r.data.events.length ? (
            <p className="text-xs text-m-fg2">{s.noQuakes(r.data.query.radiusKm, days)}</p>
          ) : (
            <ul className="text-xs space-y-1.5 max-h-64 overflow-y-auto">
              {r.data.events.map((e) => (
                <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                  <span className="font-mono text-m-fg">M{fmt(lang, e.magnitude)}</span>
                  <a
                    href={e.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 break-words text-m-fg2 hover:text-m-accent-fg"
                  >
                    {e.place ?? e.id}
                    <br />
                    <span className="font-mono text-m-fg3">
                      {e.time.replace(".000Z", "Z")} · {s.depth}{" "}
                      {e.depthKm != null ? `${fmt(lang, e.depthKm)} km` : "—"}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {r.data.truncated && <p className="text-xs text-amberx">{s.partial}</p>}
        </>
      )}
    </Block>
  );
}
export default function SeismicGeodesy({ place, lang, title, inAccordion = false }) {
  const s = S[lang] ?? S.en;
  return (
    <section
      className="py-4 space-y-3 divide-y divide-m-line-soft"
      data-testid="place-section-seismic"
    >
      {!inAccordion && <h3 className="text-sm font-medium">{title}</h3>}
      <Stations place={place} s={s} lang={lang} />
      <Gnss place={place} s={s} lang={lang} />
      <QuakeWindow place={place} days={30} s={s} lang={lang} />
      <QuakeWindow place={place} days={365} s={s} lang={lang} />
    </section>
  );
}
