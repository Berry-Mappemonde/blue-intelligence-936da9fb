import { useEffect, useState } from "react";
import { Globe2, MapPin, RefreshCw, X, Anchor, Shield, Waves, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PRESETS, SECTION_IDS, emptySection, sectionTransition } from "@/lib/places";
import api from "../api";
import { PointCard } from "./ClimatologyPanel";
import UsgsWater from "./UsgsWater";
import SeismicGeodesy from "./SeismicGeodesy";
import HydroShare from "./HydroShare";
import PlaceExports from "./PlaceExports";

export const PLACE_STRINGS = {
  en: { port: "Port of entry", marina: "Marina", mpa: "Marine protected area", exact: "Exact location", sampled: "Climatology sample · nearest 0.25°", snapshot: "Snapshot", subset: "subset", loading: "Loading…", ok: "Available", "no-data": "No data", error: "Unavailable", retry: "Retry", close: "Close place", water: "USGS water", seismic: "Seismic & GNSS", floods: "Floods (FloodNet)", datasets: "Datasets", papers: "Papers", context: "Climatology", local: "Temporary draft storage", unavailable: "Place unavailable in this preset", search: "Search places", month: "Month" },
  fr: { port: "Port d’entrée", marina: "Marina", mpa: "Aire marine protégée", exact: "Position exacte", sampled: "Échantillon climatologique · 0,25° le plus proche", snapshot: "Instantané", subset: "sélection partielle", loading: "Chargement…", ok: "Disponible", "no-data": "Aucune donnée", error: "Indisponible", retry: "Réessayer", close: "Fermer le lieu", water: "Eau USGS", seismic: "Sismicité et GNSS", floods: "Inondations (FloodNet)", datasets: "Jeux de données", papers: "Publications", context: "Climatologie", local: "Stockage temporaire du brouillon", unavailable: "Lieu indisponible dans cette région", search: "Rechercher un lieu", month: "Mois" },
};
const icons = { port: Anchor, marina: MapPin, mpa: Shield };
export function PresetBar({ shell, lang }) {
  const s = PLACE_STRINGS[lang];
  return <div className="bi-preset-bar border-b border-m-line bg-m-shell text-m-fg font-ui">
    <div className="flex flex-wrap items-center gap-1">
      <Globe2 className="size-4 text-m-fg2 shrink-0" aria-hidden="true" />
      {Object.entries(PRESETS).map(([id, preset]) => <Button key={id} variant="ghost" aria-pressed={shell.preset === id} onClick={() => shell.choosePreset(id)} className={`min-h-10 h-auto whitespace-normal text-left text-xs ${shell.preset === id ? "bg-m-selected text-m-fg" : "text-m-fg2"}`}>{preset[lang]}</Button>)}
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-m-fg2" aria-live="polite">
      {Object.entries(shell.snapshots).map(([type, data]) => <span key={type} data-testid={`snapshot-${type}`}>
        {s[type]} · {data.snapshot ? `${s.snapshot} ${data.snapshot.generatedAt.slice(0, 10)} · ${data.snapshot.version} · ${data.snapshot.returned}/${data.snapshot.total}${data.snapshot.truncated ? ` · ${s.subset}` : ""}` : s[shell.states[type]]}
      </span>)}
      {Object.values(shell.snapshots).some(d => d.snapshot?.storageScope?.startsWith("process-local")) && <span className="text-amberx">{s.local}</span>}
      {Object.values(shell.states).includes("error") && <Button variant="ghost" size="icon" onClick={shell.retry} aria-label={s.retry} title={s.retry} className="text-m-fg"><RefreshCw /></Button>}
      {shell.placeError && <span role="alert" className="text-m-danger-fg">{s.unavailable}</span>}
    </div>
  </div>;
}
export function PortPlaceList({ data, status, onSelect, onRetry, lang }) {
  const [query, setQuery] = useState("");
  const s = PLACE_STRINGS[lang];
  return <aside className="w-[360px] max-w-full flex flex-col min-h-0 border-r border-m-line bg-m-shell text-m-fg font-ui">
    <div className="p-4 border-b border-m-line"><h2 className="font-medium mb-3">{s.port}</h2><input className="m-field" value={query} onChange={e => setQuery(e.target.value)} aria-label={s.search} placeholder={s.search} /></div>
    <div className="flex-1 min-h-0 overflow-auto">
      {status !== "ok" && <div className="p-4 text-sm text-m-fg2">{s[status]}{status === "error" && <Button variant="ghost" onClick={onRetry} className="text-m-fg">{s.retry}</Button>}</div>}
      {data.features.filter(f => String(f.properties.name).toLowerCase().includes(query.toLowerCase())).map(f => <Button variant="ghost" key={f.properties.id} onClick={() => onSelect(f)} className="w-full h-auto min-h-12 justify-start rounded-none border-b border-m-line-soft text-m-fg whitespace-normal text-left px-4 py-3"><Anchor className="text-amberx" />{f.properties.name}</Button>)}
    </div>
  </aside>;
}
function useContextRow(endpoint, place, month, revision) {
  const [state, setState] = useState({ status: "loading", data: null });
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading", data: null });
    api.get(endpoint, { params: { lat: place.lat, lon: place.lon, ...(endpoint.includes("climatology") ? { month } : {}) }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setState({ status: "ok", data }); })
      .catch(() => { if (!controller.signal.aborted) setState({ status: "error", data: null }); });
    return () => controller.abort();
  }, [endpoint, place.lat, place.lon, month, revision]);
  return state;
}
export default function PlaceCard({ place, preset, lang, t, onClose, month, onMonth }) {
  const s = PLACE_STRINGS[lang];
  const [revisions, setRevisions] = useState({ depth: 0, climate: 0 });
  const depth = useContextRow("/depth", place, month, revisions.depth);
  const climate = useContextRow("/climatology/point", place, month, revisions.climate);
  const [sections, setSections] = useState(() => Object.fromEntries(SECTION_IDS.map(id => [id, emptySection()])));
  useEffect(() => {
    // No partner calls in Step 2. Each slot completes independently with an honest empty result.
    const requestId = Date.now();
    setSections(Object.fromEntries(SECTION_IDS.map(id => [id, sectionTransition(emptySection(), { type: "load", requestId })])));
    const timers = SECTION_IDS.map(id => setTimeout(() => setSections(prev => ({ ...prev, [id]: sectionTransition(prev[id], { type: "success", requestId, data: [] }) })), 0));
    return () => timers.forEach(clearTimeout);
  }, [place.id, place.type]);
  const Icon = icons[place.type];
  const retry = id => {
    const requestId = Date.now();
    setSections(prev => ({ ...prev, [id]: sectionTransition(prev[id], { type: "load", requestId }) }));
    Promise.resolve([]).then(data => setSections(prev => ({ ...prev, [id]: sectionTransition(prev[id], { type: "success", requestId, data }) })));
  };
  return <aside className="bi-place-card bg-m-shell text-m-fg border-l border-m-line font-ui" aria-label={place.name} data-testid="place-card">
    <div className="bi-sheet-handle" aria-hidden="true" />
    <header className="p-4 border-b border-m-line flex items-start gap-3">
      <Icon className="size-5 text-m-accent-fg mt-1 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="text-xs text-m-fg2 mb-1">{s[place.type]} · {PRESETS[preset][lang]}</p><h2 className="font-heading font-semibold text-lg leading-6 break-words">{place.name}</h2></div>
      <Button variant="ghost" size="icon" onClick={onClose} aria-label={s.close} title={s.close} className="text-m-fg shrink-0"><X /></Button>
    </header>
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
      <div className="text-xs space-y-2 text-m-fg2"><p>{s.exact}<br /><span className="font-mono text-m-fg" data-testid="place-exact">{place.lat}°, {place.lon}°</span></p>
        {climate.data?.relay && <p>{s.sampled}<br /><span className="font-mono text-m-fg" data-testid="place-sampled">{climate.data.relay.sampled.lat}°, {climate.data.relay.sampled.lon}°</span></p>}
      </div>
      {(depth.status !== "ok" || depth.data?.on_land === false) && <section className="text-xs space-y-1" data-testid="place-depth">
        <p className="font-medium flex justify-between gap-2">{t("marinasApproachDepth")} · EMODnet <span className="font-mono">{depth.status === "ok" ? depth.data.depth_m != null && Number.isFinite(Number(depth.data.depth_m)) ? `≈ ${Number(depth.data.depth_m).toFixed(1)} m` : s['no-data'] : s[depth.status]}</span></p>
        <p className="text-m-fg2">{t("marinasDepthCaveat")}</p>
        {depth.status === "error" && <Button variant="ghost" onClick={() => setRevisions(p => ({ ...p, depth: p.depth + 1 }))} className="text-m-fg text-xs"><RefreshCw />{s.retry}</Button>}
      </section>}
      <section className="border-t border-m-line pt-4" data-testid="place-climatology">
        <div className="flex items-center justify-between gap-2 mb-3"><h3 className="text-sm font-medium flex gap-2 items-center"><Waves className="size-4 text-m-accent-fg" />{s.context}</h3><label className="flex items-center gap-2 text-xs text-m-fg2">{s.month}<select value={month} onChange={e => onMonth(Number(e.target.value))} className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8" aria-label={s.month}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, i, 1)))}</option>)}</select></label></div>
        {climate.status === "ok" ? <PointCard t={t} point={climate.data} showCoordinates={false} /> : <p className="text-xs text-m-fg2">{s[climate.status]}{climate.status === "error" && <Button variant="ghost" onClick={() => setRevisions(p => ({ ...p, climate: p.climate + 1 }))} className="text-m-fg text-xs"><RefreshCw />{s.retry}</Button>}</p>}
        <p className="text-xs text-m-fg2 mt-3">{t("climoDisclaimer")}</p>
      </section>
      <div className="divide-y divide-m-line border-y border-m-line"><UsgsWater place={place} lang={lang} /><SeismicGeodesy place={place} lang={lang} title={s.seismic} /><HydroShare place={place} preset={preset} lang={lang} />{SECTION_IDS.filter(id => id !== "water" && id !== "seismic" && id !== "datasets").map(id => <section key={id} className="py-3 flex items-center justify-between gap-3" data-testid={`place-section-${id}`} data-state={sections[id].status} aria-live="polite"><h3 className="text-sm font-medium">{s[id]}</h3><span className="text-xs text-m-fg2">{s[sections[id].status]}</span>{sections[id].status === "error" && <Button variant="ghost" size="icon" onClick={() => retry(id)} aria-label={`${s.retry} ${s[id]}`} title={s.retry} className="text-m-fg"><RefreshCw /></Button>}</section>)}</div>
      <PlaceExports place={place} preset={preset} lang={lang} month={month} />
    </div>
    <footer className="px-4 py-3 border-t border-m-line text-xs flex items-center gap-2 text-amberx"><AlertTriangle className="size-4 shrink-0" />{t("notForNavTitle")}</footer>
  </aside>;
}