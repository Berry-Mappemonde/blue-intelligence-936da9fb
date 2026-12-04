import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Globe2, MapPin, RefreshCw, X, Anchor, Shield, Waves, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PRESETS } from "@/lib/places";
import api from "../api";
import { PointCard } from "./ClimatologyPanel";
import UsgsWater from "./UsgsWater";
import SeismicGeodesy from "./SeismicGeodesy";
import TsunamiScreening from "./TsunamiScreening";
import FloodNet from "./FloodNet";
import HydroShare from "./HydroShare";
import SciX from "./SciX";
import PlaceExports from "./PlaceExports";
import AccordionSection from "../AccordionSection";
import NotForNavigationBanner from "./NotForNavigationBanner";

const CoastalHypoxia = lazy(() => import("./CoastalHypoxia"));
const SedimentBudget = lazy(() => import("./SedimentBudget"));
import { DEFAULT_OPS_VIEW, OPS_VIEWS } from "../registry/opsViews";
import { orderedScienceModules } from "../registry/scienceModules";
import { LandfallLedgerProvider } from "@/lib/landfall-ledger";
import StoryModeView from "./ops/StoryModeView";

const MarineHeatwave = lazy(() => import("./landfall/MarineHeatwave.jsx"));
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { sargassumCopy } from "../i18n/landfall/sargassum";

const SargassumDrift = lazy(() => import("./SargassumDrift"));

const SaltIntrusion = lazy(() => import("./SaltIntrusion"));
const ExpeditionLeadView = lazy(() => import("./ops/ExpeditionLeadView"));
import { plumeStrings } from "../i18n/landfall/plumes";

const RiverPlumes = lazy(() => import("./RiverPlumes"));

const StormSurge = lazy(() => import("./landfall/StormSurge"));
const FairBundle = lazy(() => import("./landfall/FairBundle"));
const SalDust = lazy(() => import("./SalDust"));
const CompoundFlood = lazy(() => import("./landfall/CompoundFlood"));
const CaptainView = lazy(() => import("./ops/CaptainView"));
const PortResilience = lazy(() => import("./landfall/PortResilience"));
const MultiHazard = lazy(() => import("./landfall/MultiHazard"));
const LandSafetyWatch = lazy(() => import("./ops/LandSafetyWatch"));
const PortCallView = lazy(() => import("./ops/PortCallView.jsx"));

export const PLACE_STRINGS = {
  en: { port: "Port of entry", marina: "Marina", mpa: "Marine protected area", exact: "Exact location", sampled: "Climatology sample · nearest 0.25°", snapshot: "Snapshot", bundledSnapshot: "Bundled snapshot", subset: "partial", shownOf: "{shown} of {total} shown", placesCount: "{total} places", placeCount: "1 place", savedCopy: "saved copy {date}", loading: "Loading…", ok: "Available", "no-data": "No data", error: "Unavailable", retry: "Retry", close: "Close place", water: "USGS water", seismic: "Seismic & GNSS", tsunami: "Tsunami hazard screening", floods: "Floods (FloodNet)", datasets: "Datasets", papers: "Papers", context: "Climatology", local: "Temporary draft storage", unavailable: "Place unavailable in this preset", search: "Search places", month: "Month", placeView: "Place view", exports: "Exports & brief" },
  fr: { port: "Port d’entrée", marina: "Marina", mpa: "Aire marine protégée", exact: "Position exacte", sampled: "Échantillon climatologique · 0,25° le plus proche", snapshot: "Instantané", bundledSnapshot: "Instantané intégré", subset: "partiel", shownOf: "{shown} sur {total} visibles", placesCount: "{total} lieux", placeCount: "1 lieu", savedCopy: "copie enregistrée du {date}", loading: "Chargement…", ok: "Disponible", "no-data": "Aucune donnée", error: "Indisponible", retry: "Réessayer", close: "Fermer le lieu", water: "Eau USGS", seismic: "Sismicité et GNSS", tsunami: "Criblage de l’aléa tsunami", floods: "Inondations (FloodNet)", datasets: "Jeux de données", papers: "Publications", context: "Climatologie", local: "Stockage temporaire du brouillon", unavailable: "Lieu indisponible dans cette région", search: "Rechercher un lieu", month: "Mois", placeView: "Vue du lieu", exports: "Exports et résumé" },
};
const icons = { port: Anchor, marina: MapPin, mpa: Shield };
export function PresetBar({ shell, lang }) {
  const s = PLACE_STRINGS[lang];
  const hasBundledSnapshot = Object.values(shell.snapshots).some(d => d.snapshot?.storageScope === "bundled");
  return <div className="bi-preset-bar border-b border-m-line bg-m-shell text-m-fg font-ui">
    <div className="flex flex-wrap items-center gap-1">
      <Globe2 className="size-4 text-m-fg2 shrink-0" aria-hidden="true" />
      {Object.entries(PRESETS).map(([id, preset]) => <Button key={id} variant="ghost" aria-pressed={shell.preset === id} onClick={() => shell.choosePreset(id)} className={`min-h-10 h-auto whitespace-normal text-left text-xs ${shell.preset === id ? "bg-m-selected text-m-fg" : "text-m-fg2"}`}>{preset[lang]}</Button>)}
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-m-fg2" aria-live="polite">
      {Object.entries(shell.snapshots).map(([type, data]) => <span key={type} data-testid={`snapshot-${type}`} title={data.snapshot ? snapshotDetails(data.snapshot, s) : undefined}>
        {s[type]} · {data.snapshot ? snapshotSummary(data.snapshot, s) : s[shell.states[type]]}
      </span>)}
      {Object.values(shell.snapshots).some(d => d.snapshot?.storageScope?.startsWith("process-local")) && <span className="text-amberx">{s.local}</span>}
      {(hasBundledSnapshot || shell.placeError || Object.values(shell.states).includes("error")) && <Button variant="ghost" size="icon" onClick={shell.retry} aria-label={s.retry} title={s.retry} className="text-m-fg"><RefreshCw /></Button>}
      {shell.placeError && <span role="alert" className="text-m-danger-fg">{s.unavailable}</span>}
    </div>
  </div>;
}
/** Visitor-facing count; the pipeline details stay available as a tooltip. */
export function snapshotSummary(snapshot, s) {
  const count = (template) => template.replace("{shown}", String(snapshot.returned)).replace("{total}", String(snapshot.total));
  const size = snapshot.truncated ? `${count(s.shownOf)} · ${s.subset}` : count(snapshot.total === 1 ? s.placeCount : s.placesCount);
  // A bundled file is the fallback when the live relay failed: say so visibly, with its date.
  return snapshot.storageScope === "bundled" ? `${size} · ${s.savedCopy.replace("{date}", snapshot.generatedAt.slice(0, 10))}` : size;
}
export function snapshotDetails(snapshot, s) {
  return `${snapshot.storageScope === "bundled" ? s.bundledSnapshot : s.snapshot} ${snapshot.generatedAt.slice(0, 10)} · ${snapshot.version} · ${snapshot.returned}/${snapshot.total}`;
}
const byName = (lang) => (a, b) => String(a.properties.name ?? "").localeCompare(String(b.properties.name ?? ""), lang, { sensitivity: "base" });
export function PortPlaceList({ data, status, onSelect, onRetry, lang }) {
  const [query, setQuery] = useState("");
  const s = PLACE_STRINGS[lang];
  const ports = useMemo(() => [...data.features].sort(byName(lang)), [data.features, lang]);
  return <aside className="w-[360px] max-w-full flex flex-col min-h-0 border-r border-m-line bg-m-shell text-m-fg font-ui">
    <div className="p-4 border-b border-m-line"><h2 className="font-medium mb-3">{s.port}</h2><input className="m-field" value={query} onChange={e => setQuery(e.target.value)} aria-label={s.search} placeholder={s.search} /></div>
    <div className="flex-1 min-h-0 overflow-auto">
      {status !== "ok" && <div className="p-4 text-sm text-m-fg2">{s[status]}{status === "error" && <Button variant="ghost" onClick={onRetry} className="text-m-fg">{s.retry}</Button>}</div>}
      {ports.filter(f => String(f.properties.name).toLowerCase().includes(query.toLowerCase())).map(f => <Button variant="ghost" key={f.properties.id} onClick={() => onSelect(f)} className="w-full h-auto min-h-12 justify-start rounded-none border-b border-m-line-soft text-m-fg whitespace-normal text-left px-4 py-3"><Anchor className="text-amberx" />{f.properties.name}</Button>)}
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
export function OpsViewShell({ viewId, lang }) {
  const def = OPS_VIEWS.find((v) => v.id === viewId) ?? OPS_VIEWS[0];
  const copy = sargassumCopy(lang);
  const operational = viewId === "captain" || viewId === "expedition";
  return <div className="rounded-md border border-m-line bg-m-raised/30 p-4 space-y-2" data-testid={`ops-view-${viewId}`}>
    {operational && <NotForNavigationBanner lang={lang} emphasis />}
    <h3 className="text-sm font-medium">{lang === "fr" ? def.shellTitleFr : def.shellTitleEn}</h3>
    {operational && <p data-testid={`ops-demo-vessel-${viewId}`} className="text-xs text-m-fg2">{copy.vesselPresetCaption} {lang === "fr" ? DEMO_VESSEL_LABEL.fr : DEMO_VESSEL_LABEL.en}</p>}
    <p className="text-xs text-m-fg2 leading-5">{lang === "fr" ? def.shellBodyFr : def.shellBodyEn}</p>
  </div>;
}

function PlaceViewToggle({ lang, view, onView }) {
  const s = PLACE_STRINGS[lang];
  return <div className="min-w-0 px-4 py-2.5 border-b border-m-line bg-m-shell/80" data-testid="place-view-toggle">
    <p className="text-[10px] uppercase tracking-wide text-m-fg3 mb-1.5">{s.placeView}</p>
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={s.placeView}>
      {OPS_VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={view === v.id}
          data-testid={`place-view-${v.id}`}
          className={`min-h-8 max-w-full text-[11px] px-2 py-1 rounded border ${view === v.id ? "border-m-accent-fg bg-m-selected text-m-fg" : "border-m-line-soft text-m-fg2"}`}
          onClick={() => onView(v.id)}
        >
          {lang === "fr" ? v.labelFr : v.labelEn}
        </button>
      ))}
    </div>
  </div>;
}

function PlaceCardBody({ place, preset, lang, t, onClose, month, onMonth }) {
  const s = PLACE_STRINGS[lang];
  const [opsView, setOpsView] = useState(DEFAULT_OPS_VIEW);
  const [revisions, setRevisions] = useState({ depth: 0, climate: 0 });
  const depth = useContextRow("/depth", place, month, revisions.depth);
  const climate = useContextRow("/climatology/point", place, month, revisions.climate);
  const Icon = icons[place.type];
  const scienceModules = orderedScienceModules();
  const moduleOpen = (id) => scienceModules.find((m) => m.id === id)?.defaultOpen !== false;

  return <aside className="bi-place-card bg-m-shell text-m-fg border-l border-m-line font-ui" aria-label={place.name} data-testid="place-card">
    <div className="bi-sheet-handle" aria-hidden="true" />
    <header className="p-4 border-b border-m-line flex items-start gap-3">
      <Icon className="size-5 text-m-accent-fg mt-1 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="text-xs text-m-fg2 mb-1">{s[place.type]} · {PRESETS[preset][lang]}</p><h2 className="font-heading font-semibold text-lg leading-6 break-words">{place.name}</h2></div>
      <Button variant="ghost" size="icon" onClick={onClose} aria-label={s.close} title={s.close} className="text-m-fg shrink-0"><X /></Button>
    </header>
    <PlaceViewToggle lang={lang} view={opsView} onView={setOpsView} />
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      {opsView === "science" ? <>
        <AccordionSection
          id="science-coords"
          title={scienceModules.find((m) => m.id === "coords")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("coords")}
          testId="accordion-coords"
        >
          <div className="text-xs space-y-2 text-m-fg2 pt-2">
            <p>{s.exact}<br /><span className="font-mono text-m-fg" data-testid="place-exact">{place.lat}°, {place.lon}°</span></p>
            {climate.data?.relay && <p>{s.sampled}<br /><span className="font-mono text-m-fg" data-testid="place-sampled">{climate.data.relay.sampled.lat}°, {climate.data.relay.sampled.lon}°</span></p>}
          </div>
        </AccordionSection>
        {(depth.status !== "ok" || depth.data?.on_land === false || depth.data?.reason === "outside_europe_coverage") && (
          <AccordionSection
            id="science-depth"
            title={scienceModules.find((m) => m.id === "depth")?.[lang === "fr" ? "titleFr" : "titleEn"]}
            lang={lang}
            defaultOpen={moduleOpen("depth")}
            sourceBadge="EMODnet"
            testId="accordion-depth"
          >
            <section className="text-xs space-y-1 pt-2" data-testid="place-depth">
              {depth.data?.reason === "outside_europe_coverage" ? <><p className="font-medium">{t("marinasApproachDepth")} · EMODnet</p><p className="text-m-fg2" data-testid="place-depth-outside">{t("marinasDepthOutside")}</p></> : <p className="font-medium flex justify-between gap-2">{t("marinasApproachDepth")} · EMODnet <span className="font-mono">{depth.status === "ok" ? depth.data.depth_m != null && Number.isFinite(Number(depth.data.depth_m)) ? `≈ ${Number(depth.data.depth_m).toFixed(1)} m` : s["no-data"] : s[depth.status]}</span></p>}
              <p className="text-m-fg2">{t("marinasDepthCaveat")}</p>
              {depth.status === "error" && <Button variant="ghost" onClick={() => setRevisions((p) => ({ ...p, depth: p.depth + 1 }))} className="text-m-fg text-xs"><RefreshCw />{s.retry}</Button>}
            </section>
          </AccordionSection>
        )}
        <AccordionSection
          id="science-climatology"
          title={scienceModules.find((m) => m.id === "climatology")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("climatology")}
          sourceBadge="Copernicus Marine"
          testId="accordion-climatology"
        >
          <section className="pt-2" data-testid="place-climatology">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h4 className="text-sm font-medium flex gap-2 items-center"><Waves className="size-4 text-m-accent-fg" />{s.context}</h4>
              <label className="flex items-center gap-2 text-xs text-m-fg2">{s.month}<select value={month} onChange={(e) => onMonth(Number(e.target.value))} className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8" aria-label={s.month}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Intl.DateTimeFormat(lang, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, i, 1)))}</option>)}</select></label>
            </div>
            {climate.status === "ok" ? <PointCard t={t} point={climate.data} showCoordinates={false} /> : <p className="text-xs text-m-fg2">{s[climate.status]}{climate.status === "error" && <Button variant="ghost" onClick={() => setRevisions((p) => ({ ...p, climate: p.climate + 1 }))} className="text-m-fg text-xs"><RefreshCw />{s.retry}</Button>}</p>}
            <p className="text-xs text-m-fg2 mt-3">{t("climoDisclaimer")}</p>
          </section>
        </AccordionSection>
        <AccordionSection
          id="science-mhw"
          title={scienceModules.find((m) => m.id === "mhw")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("mhw")}
          sourceBadge="NOAA CRW"
          testId="accordion-mhw"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <MarineHeatwave place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection id="science-water" title={s.water} lang={lang} defaultOpen sourceBadge="USGS" testId="accordion-water">
          <UsgsWater place={place} lang={lang} inAccordion />
        </AccordionSection>
        <AccordionSection
          id="science-salt"
          title={scienceModules.find((m) => m.id === "salt")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("salt")}
          sourceBadge="USGS / CO-OPS"
          testId="accordion-salt"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <SaltIntrusion place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-hypoxia"
          title={scienceModules.find((m) => m.id === "hypoxia")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("hypoxia")}
          sourceBadge="USGS / NDBC"
          testId="accordion-hypoxia"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <CoastalHypoxia place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-sediment"
          title={scienceModules.find((m) => m.id === "sediment")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={false}
          sourceBadge="USGS / NDBC / Open-Meteo"
          testId="place-section-sediment"
        >
          <Suspense fallback={null}>
            <SedimentBudget place={place} preset={preset} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection id="science-seismic" title={s.seismic} lang={lang} defaultOpen sourceBadge="EarthScope / USGS" testId="accordion-seismic">
          <SeismicGeodesy place={place} lang={lang} title={s.seismic} inAccordion />
        </AccordionSection>
        <AccordionSection id="science-tsunami" title={s.tsunami} lang={lang} defaultOpen sourceBadge="Slab2 / NCEI" testId="accordion-tsunami">
          <TsunamiScreening place={place} lang={lang} title={s.tsunami} inAccordion />
        </AccordionSection>
        <AccordionSection
          id="science-m1"
          title={scienceModules.find((m) => m.id === "m1")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("m1")}
          sourceBadge="NOAA CO-OPS"
          testId="accordion-m1"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <CompoundFlood place={place} preset={preset} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-storm-surge"
          title={scienceModules.find((m) => m.id === "storm-surge")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("storm-surge")}
          sourceBadge="NHC · ETOPO"
          testId="accordion-storm-surge"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <StormSurge place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-sargassum"
          title={scienceModules.find((m) => m.id === "sargassum")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("sargassum")}
          sourceBadge="AOML AFAI"
          testId="accordion-sargassum"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <SargassumDrift place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-sal-dust"
          title={scienceModules.find((m) => m.id === "sal-dust")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("sal-dust")}
          sourceBadge="AERONET / CAMS"
          testId="accordion-sal-dust"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <SalDust place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-m11"
          title={scienceModules.find((m) => m.id === "m11")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("m11")}
          sourceBadge="CO-OPS · AR6"
          testId="accordion-m11"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <PortResilience place={place} preset={preset} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection
          id="science-m6"
          title={scienceModules.find((m) => m.id === "m6")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("m6")}
          sourceBadge="Landfall Ledger"
          testId="accordion-m6"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <MultiHazard lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection id="science-floods" title={s.floods} lang={lang} defaultOpen sourceBadge="FloodNet" testId="accordion-floods">
          <FloodNet place={place} preset={preset} lang={lang} title={s.floods} inAccordion />
        </AccordionSection>
        <AccordionSection
          id="science-plumes"
          title={scienceModules.find((m) => m.id === "plumes")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("plumes")}
          sourceBadge="CoastWatch / USGS"
          testId="accordion-plumes"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{plumeStrings(lang).loading}</p>}>
            <RiverPlumes place={place} preset={preset} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection id="science-datasets" title={s.datasets} lang={lang} defaultOpen sourceBadge="HydroShare" testId="accordion-datasets">
          <HydroShare place={place} preset={preset} lang={lang} inAccordion />
        </AccordionSection>
        <AccordionSection id="science-papers" title={s.papers} lang={lang} defaultOpen sourceBadge="SciX" testId="accordion-papers">
          <SciX place={place} preset={preset} lang={lang} title={s.papers} inAccordion />
        </AccordionSection>
        <AccordionSection
          id="science-m12"
          title={scienceModules.find((m) => m.id === "m12")?.[lang === "fr" ? "titleFr" : "titleEn"]}
          lang={lang}
          defaultOpen={moduleOpen("m12")}
          sourceBadge="FAIR"
          testId="accordion-m12"
        >
          <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <FairBundle place={place} lang={lang} />
          </Suspense>
        </AccordionSection>
        <AccordionSection id="science-exports" title={s.exports} lang={lang} testId="accordion-exports">
          <div className="pt-2"><PlaceExports place={place} preset={preset} lang={lang} month={month} /></div>
        </AccordionSection>
      </> : opsView === "story" ? <StoryModeView lang={lang} /> : opsView === "expedition" ? <Suspense key="expedition" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}><ExpeditionLeadView place={place} preset={preset} lang={lang} /></Suspense> : opsView === "captain" ? <Suspense key="captain" fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
        <CaptainView place={place} preset={preset} lang={lang} />
      </Suspense> : opsView === "land-watch" ? <Suspense key="land-watch" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}><LandSafetyWatch lang={lang} /></Suspense> : opsView === "portcall" ? <Suspense key="portcall" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}><PortCallView place={place} lang={lang} /></Suspense> : <OpsViewShell viewId={opsView} lang={lang} />}
    </div>
    <footer className="px-4 py-3 border-t border-m-line text-xs flex items-center gap-2 text-amberx"><AlertTriangle className="size-4 shrink-0" />{t("notForNavTitle")}</footer>
  </aside>;
}

export default function PlaceCard(props) {
  const { place } = props;
  return <LandfallLedgerProvider place={place}>
    <PlaceCardBody {...props} />
  </LandfallLedgerProvider>;
}
