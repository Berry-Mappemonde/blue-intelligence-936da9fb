import { useEffect, useState } from "react";
import { ExternalLink, RadioTower, RefreshCw, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ERR } from "./SeismicGeodesy";
import { inNeamthm18 } from "@/lib/tsunami-live";

const S = {
  en: {
    official: "Official NOAA / NWS tsunami bulletins",
    quiet: (t) => `No active official tsunami bulletins (NTWC, PTWC, NWS) — checked ${t} UTC`,
    active: "Active official tsunami products (shown as issued)",
    info: "Latest information statement (no threat implied)",
    read: "Read the official bulletin",
    down: (s) => `${s} unavailable — check https://www.tsunami.gov directly`,
    sent: "Sent",
    expires: "Expires",
    area: "Area",
    issued: "Issued",
    severity: "Severity",
    loading: "Loading…",
    retry: "Retry",
    stale: (m) => `Cached copy, ${m} min old — live check failed`,
    cap: "CAP",
    dart: "Nearest NOAA DART deep-ocean buoys",
    dartNote:
      "Water-column height at the sea floor (≈ several km); a tsunami appears as a few-cm anomaly — this is not a coastal wave height.",
    event: "event mode",
    standard: "standard mode",
    eventExpl: "event mode = the buoy detected a pressure anomaly and switched to rapid reporting",
    batch: "Standard-mode data arrive in batches and are typically several hours old.",
    staleTag: "stale",
    noFile: "No realtime file published by NDBC",
    dartErr: "Data unavailable",
    age: (h) => `${h} h old`,
    noStations: "No DART station with realtime data listed by NDBC.",
    km: "km",
    neam: "NEAMTHM18 probabilistic tsunami hazard (Europe/Mediterranean)",
    poi: "POI",
    depth: "depth",
    dist: "distance",
    poe: "Probability in 50 yr",
    arp: "ARP",
    mean: "MIH mean",
    range: "16–84 %",
    noValue: "not reported (−9.9)",
    curves: "Hazard curves",
    neamOfficial:
      "Official regional PTHA (INGV/TSUMAPS-NEAM, 50-yr exposure, MIH). Not comparable one-to-one with the Caribbean first-order screening of this app (different method and metric).",
    noPoi: "No NEAMTHM18 point of interest within ±0.5° of this place.",
  },
  fr: {
    official: "Bulletins officiels NOAA / NWS",
    quiet: (t) => `Aucun bulletin officiel de tsunami actif (NTWC, PTWC, NWS) — vérifié à ${t} UTC`,
    active: "Produits officiels de tsunami actifs (tels qu’émis)",
    info: "Dernier message d’information (aucune menace implicite)",
    read: "Lire le bulletin officiel",
    down: (s) => `${s} indisponible — consultez directement https://www.tsunami.gov`,
    sent: "Émis",
    expires: "Expire",
    area: "Zone",
    issued: "Publié",
    severity: "Gravité",
    loading: "Chargement…",
    retry: "Réessayer",
    stale: (m) => `Copie en cache de ${m} min — échec de la vérification`,
    cap: "CAP",
    dart: "Bouées DART NOAA les plus proches",
    dartNote:
      "Hauteur de la colonne d’eau au fond (≈ plusieurs km) ; un tsunami y apparaît comme une anomalie de quelques cm — ce n’est pas une hauteur de vague côtière.",
    event: "mode événement",
    standard: "mode standard",
    eventExpl:
      "mode événement = la bouée a détecté une anomalie de pression et est passée en transmission rapide",
    batch: "Les données en mode standard arrivent par lots et ont souvent plusieurs heures.",
    staleTag: "ancienne",
    noFile: "Aucun fichier temps réel publié par le NDBC",
    dartErr: "Données indisponibles",
    age: (h) => `il y a ${h} h`,
    noStations: "Aucune station DART avec données temps réel listée par le NDBC.",
    km: "km",
    neam: "Aléa tsunami probabiliste NEAMTHM18 (Europe/Méditerranée)",
    poi: "POI",
    depth: "profondeur",
    dist: "distance",
    poe: "Probabilité sur 50 ans",
    arp: "Période de retour",
    mean: "MIH moyenne",
    range: "16–84 %",
    noValue: "non fourni (−9,9)",
    curves: "Courbes d’aléa",
    neamOfficial:
      "PTHA régionale officielle (INGV/TSUMAPS-NEAM, exposition 50 ans, MIH). Non comparable terme à terme avec le criblage caribéen de premier ordre de cette application (méthode et grandeur différentes).",
    noPoi: "Aucun point d’intérêt NEAMTHM18 à ±0,5° de ce lieu.",
  },
};
const fmt = (lang, v, d = 2) =>
  v == null ? null : new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(v);
const local = (lang, t) => {
  const d = new Date(t);
  return Number.isFinite(d.getTime()) ? d.toLocaleString(lang, { timeZoneName: "short" }) : t;
};
const utc = (t) => {
  const d = new Date(t);
  return Number.isFinite(d.getTime()) ? d.toISOString().replace(".000Z", "Z") : t;
};
const A = ({ href, children }) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" className="text-m-accent-fg">
      {children}
      <ExternalLink className="inline size-3 ml-0.5" />
    </a>
  ) : null;

/** Fetches a same-origin relay; keeps the previous answer while refreshing. */
export function useLiveRelay(url, refreshMs = 0) {
  const [rev, setRev] = useState(0),
    [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    setState({ data: null, error: null });
  }, [url]);
  useEffect(() => {
    if (!url) return undefined;
    const c = new AbortController();
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => !c.signal.aborted && setState({ data, error: null }))
      .catch(
        (e) =>
          !c.signal.aborted &&
          setState((p) => ({
            data: p.data,
            error: e.message in ERR.en ? e.message : "UPSTREAM_OUTAGE",
          })),
      );
    const id = refreshMs ? setTimeout(() => setRev((v) => v + 1), refreshMs) : null;
    return () => {
      c.abort();
      if (id) clearTimeout(id);
    };
  }, [url, rev, refreshMs]);
  return { ...state, retry: () => setRev((v) => v + 1) };
}
function Badge({ children }) {
  return (
    <span className="inline-block rounded border border-m-line px-1 font-mono text-[10px] text-m-fg">
      {children}
    </span>
  );
}
function ErrorLine({ r, s, lang }) {
  return (
    <p role="alert" className="text-xs text-m-danger-fg">
      {ERR[lang]?.[r.error] ?? ERR.en.UPSTREAM_OUTAGE}{" "}
      <Button variant="ghost" size="sm" onClick={r.retry} className="text-m-fg text-xs h-7">
        <RefreshCw />
        {s.retry}
      </Button>
    </p>
  );
}

export function OfficialBulletins({ lang }) {
  const s = S[lang] ?? S.en,
    r = useLiveRelay("/api/tsunami-bulletins", 60000),
    d = r.data;
  const threatCaps = d
    ? d.centres.filter(
        (c) =>
          c.cap &&
          ["Tsunami Warning", "Tsunami Advisory", "Tsunami Watch"].includes(c.cap.event) &&
          c.cap.status === "Actual" &&
          (!c.cap.expires || Date.parse(c.cap.expires) > Date.now()),
      )
    : [];
  return (
    <div
      className="rounded border border-m-line p-3 space-y-2 bg-m-raised/40"
      data-testid="tsunami-official"
      data-state={!d ? (r.error ? "error" : "loading") : d.activeThreat ? "active" : "quiet"}
    >
      <h4 className="text-xs font-medium flex items-center gap-2">
        <RadioTower className="size-4 text-m-accent-fg shrink-0" />
        {s.official} <Badge>NTWC</Badge>
        <Badge>PTWC</Badge>
        <Badge>NWS</Badge>
      </h4>
      {!d ? (
        r.error ? (
          <>
            <ErrorLine r={r} s={s} lang={lang} />
            <p className="text-xs">{s.down("NTWC / PTWC / NWS")}</p>
          </>
        ) : (
          <p className="text-xs text-m-fg2">{s.loading}</p>
        )
      ) : (
        <>
          {d.cache?.stale && (
            <p className="text-xs text-amberx" data-testid="tsunami-official-stale">
              {s.stale(Math.round((Date.now() - Date.parse(d.fetchedAt)) / 60000))}
            </p>
          )}
          {d.activeThreat ? (
            <div className="space-y-2">
              <p className="text-xs font-medium text-m-danger-fg">{s.active}</p>
              <ul className="space-y-2 text-xs">
                {d.nws.alerts.map((a) => (
                  <li
                    key={a.id}
                    className="border-l-2 border-m-danger-fg pl-2 space-y-0.5"
                    data-testid="tsunami-nws-alert"
                  >
                    <p>
                      <Badge>NWS</Badge> <span className="font-medium">{a.event}</span>
                      {a.senderName ? ` · ${a.senderName}` : ""}
                    </p>
                    {a.headline && <p>{a.headline}</p>}
                    {a.areaDesc && (
                      <p>
                        <span className="text-m-fg2">{s.area}:</span> {a.areaDesc}
                      </p>
                    )}
                    <p className="font-mono text-[11px]">
                      <span className="text-m-fg2">{s.sent}:</span> {a.sent} ({local(lang, a.sent)})
                      {a.expires ? (
                        <>
                          {" "}
                          · <span className="text-m-fg2">{s.expires}:</span> {a.expires}
                        </>
                      ) : null}
                      {a.severity ? ` · ${s.severity}: ${a.severity}` : ""}
                    </p>
                    {a.instruction && (
                      <p className="whitespace-pre-line text-m-fg2">{a.instruction}</p>
                    )}
                    <A href={a.link}>{s.read}</A>
                  </li>
                ))}
                {threatCaps.map((c) => (
                  <li key={c.id} className="border-l-2 border-m-danger-fg pl-2 space-y-0.5">
                    <p>
                      <Badge>{c.id}</Badge> <span className="font-medium">{c.cap.event}</span>
                    </p>
                    {c.cap.headline && <p>{c.cap.headline}</p>}
                    <p className="font-mono text-[11px]">
                      {s.sent}: {utc(c.cap.sent)} ({local(lang, c.cap.sent)})
                      {c.cap.expires ? ` · ${s.expires}: ${utc(c.cap.expires)}` : ""}
                    </p>
                    {c.cap.instruction && (
                      <p className="whitespace-pre-line text-m-fg2">{c.cap.instruction}</p>
                    )}
                    <A href={c.latest?.bulletinUrl ?? c.cap.web}>{s.read}</A>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs" data-testid="tsunami-official-quiet">
              {s.quiet(utc(d.checkedAt))}
            </p>
          )}
          {d.nws.status === "error" && (
            <p className="text-xs text-amberx" data-testid="tsunami-down-NWS">
              {s.down("NWS")}
            </p>
          )}
          <ul className="space-y-1.5 text-xs">
            {d.centres.map((c) =>
              c.status === "error" ? (
                <li key={c.id} className="text-amberx" data-testid={`tsunami-down-${c.id}`}>
                  {s.down(c.id)}
                </li>
              ) : (
                <li key={c.id} className="space-y-0.5" data-testid={`tsunami-centre-${c.id}`}>
                  <p>
                    <Badge>{c.id}</Badge> <span className="text-m-fg2">{s.info}</span>
                  </p>
                  {c.cap?.event && (
                    <p className="font-medium">
                      {c.cap.event}
                      {c.latest?.category ? ` · ${c.latest.category}` : ""}
                    </p>
                  )}
                  {c.latest?.title && <p>{c.latest.title}</p>}
                  {c.cap?.headline && <p className="text-m-fg2">{c.cap.headline}</p>}
                  {c.cap?.instruction && (
                    <p className="text-m-fg2 whitespace-pre-line">{c.cap.instruction.trim()}</p>
                  )}
                  <p className="font-mono text-[11px] text-m-fg3">
                    {s.issued}: {utc(c.latest?.updated ?? c.cap?.sent)} (
                    {local(lang, c.latest?.updated ?? c.cap?.sent)})
                    {c.cap?.identifier ? ` · ${s.cap} ${c.cap.identifier}` : ""}
                  </p>
                  <A href={c.latest?.bulletinUrl ?? c.cap?.web}>{s.read}</A>
                </li>
              ),
            )}
          </ul>
          <p className="text-[11px] text-m-fg3">
            <A href={d.links.tsunamiGov}>https://www.tsunami.gov</A> ·{" "}
            <A href={d.links.nws}>alerts.weather.gov</A> · {d.attribution}
          </p>
        </>
      )}
    </div>
  );
}

function Spark({ series }) {
  if (!series || series.length < 2) return null;
  const hs = series.map((p) => p.heightM),
    lo = Math.min(...hs),
    hi = Math.max(...hs),
    W = 120,
    H = 24;
  const t0 = Date.parse(series[0].time),
    t1 = Date.parse(series[series.length - 1].time) || t0 + 1;
  const pts = series
    .map(
      (p) =>
        `${(((Date.parse(p.time) - t0) / (t1 - t0 || 1)) * W).toFixed(1)},${(H - (hi === lo ? H / 2 : ((p.heightM - lo) / (hi - lo)) * H)).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-28 h-6 shrink-0" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="#00f0ff" strokeWidth="1" />
    </svg>
  );
}
export function DartBuoys({ place, lang }) {
  const s = S[lang] ?? S.en,
    r = useLiveRelay(`/api/dart-buoys?lat=${place.lat}&lon=${place.lon}&n=3`),
    d = r.data;
  return (
    <div
      className="space-y-2 pt-3 border-t border-m-line-soft"
      data-testid="tsunami-dart"
      data-state={!d ? (r.error ? "error" : "loading") : d.stations.length ? "ok" : "no-data"}
    >
      <h4 className="text-xs font-medium flex items-center gap-2">
        <Waves className="size-4 text-m-accent-fg shrink-0" />
        {s.dart}
      </h4>
      {!d ? (
        r.error ? (
          <ErrorLine r={r} s={s} lang={lang} />
        ) : (
          <p className="text-xs text-m-fg2">{s.loading}</p>
        )
      ) : !d.stations.length ? (
        <p className="text-xs text-m-fg2">{s.noStations}</p>
      ) : (
        <ul className="space-y-2 text-xs">
          {d.stations.map((b) => (
            <li
              key={b.id}
              data-testid={`dart-${b.id}`}
              data-status={b.status}
              data-mode={b.mode ?? ""}
              data-stale={b.stale ? "yes" : "no"}
              className={`space-y-0.5 ${b.mode === "event" ? "border-l-2 border-amberx pl-2" : ""}`}
            >
              <p className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <span className="min-w-0 break-words">
                  <A href={b.page}>{b.id}</A> <span className="text-m-fg2">{b.name}</span>
                </span>
                <span className="font-mono text-m-fg2">
                  {fmt(lang, b.distanceKm, 0)} {s.km}
                </span>
              </p>
              {b.status === "no-realtime-file" ? (
                <p className="text-m-fg2">{s.noFile}</p>
              ) : b.status === "error" ? (
                <p className="text-m-danger-fg">{s.dartErr}</p>
              ) : b.latest ? (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                  <p className="font-mono min-w-0 break-words">
                    {fmt(lang, b.latest.heightM, 3)} m · {utc(b.latest.time)} ·{" "}
                    {s.age(fmt(lang, b.ageHours, 1))} ·{" "}
                    <span className={b.mode === "event" ? "text-amberx font-medium" : ""}>
                      {b.mode === "event" ? s.event : s.standard}
                    </span>
                    {b.stale && <span className="text-amberx"> · {s.staleTag}</span>}
                  </p>
                  <Spark series={b.series24h} />
                </div>
              ) : (
                <p className="text-m-fg2">{s.dartErr}</p>
              )}
              {b.mode === "event" && <p className="text-amberx text-[11px]">{s.eventExpl}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-m-fg2">
        {s.dartNote} {s.batch}
      </p>
      {d && <p className="text-[11px] text-m-fg3">{d.attribution}</p>}
    </div>
  );
}

export const showsNeamthm18 = (place) => inNeamthm18(place.lat, place.lon);
export function Neamthm18({ place, lang }) {
  const s = S[lang] ?? S.en,
    r = useLiveRelay(`/api/neamthm18?lat=${place.lat}&lon=${place.lon}`),
    d = r.data,
    p = d?.poi;
  return (
    <div
      className="space-y-2 pt-3 border-t border-m-line-soft"
      data-testid="tsunami-neam"
      data-state={!d ? (r.error ? "error" : "loading") : d.status}
    >
      <h4 className="text-xs font-medium">{s.neam}</h4>
      {!d ? (
        r.error ? (
          <ErrorLine r={r} s={s} lang={lang} />
        ) : (
          <p className="text-xs text-m-fg2">{s.loading}</p>
        )
      ) : !p ? (
        <p className="text-xs text-m-fg2">{s.noPoi}</p>
      ) : (
        <>
          <p className="text-xs font-mono">
            {s.poi} {p.poi}
            {p.region ? ` (${p.region})` : ""} · {s.dist} {fmt(lang, p.distanceKm, 1)} km ·{" "}
            {s.depth} {p.depthM != null ? `${fmt(lang, p.depthM, 1)} m` : s.noValue}
          </p>
          <div className="overflow-x-auto">
            <table
              className="text-[11px] font-mono w-full whitespace-nowrap"
              data-testid="neam-table"
            >
              <thead>
                <tr className="text-m-fg2">
                  <th className="text-left font-normal">{s.poe}</th>
                  <th className="text-right font-normal">{s.arp}</th>
                  <th className="text-right font-normal">{s.mean}</th>
                  <th className="text-right font-normal">{s.range}</th>
                </tr>
              </thead>
              <tbody>
                {p.table.map((row) => (
                  <tr key={row.poe50} data-testid={`neam-row-${row.arpYears}`}>
                    <td>{fmt(lang, row.poe50 * 100, 1)} %</td>
                    <td className="text-right">{row.arpYears} yr</td>
                    <td className="text-right" data-testid={`neam-mean-${row.arpYears}`}>
                      {row.meanM == null ? s.noValue : `${row.meanM} m`}
                    </td>
                    <td className="text-right">
                      {row.p16M == null && row.p84M == null
                        ? s.noValue
                        : `${row.p16M ?? "—"}–${row.p84M ?? "—"} m`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px]">
            <A href={p.hcLink}>{s.curves}</A>
          </p>
        </>
      )}
      {d && (
        <>
          <p className="text-[11px] text-m-fg2">{s.neamOfficial}</p>
          <p className="text-[11px] text-m-fg2">{d.note}</p>
          <p className="text-[11px] text-m-fg3">{d.attribution}</p>
        </>
      )}
    </div>
  );
}
