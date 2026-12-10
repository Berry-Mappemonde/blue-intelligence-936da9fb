import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, RefreshCw, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ERR, statusOf, useRelay } from "./seismicShared";
import { sourceErrorText } from "../lib/sourceErrorText";
import { labelValidity, empiricalExceedance } from "@/lib/ncei-tsunami";
import {
  studyBox,
  boxQuery,
  inRegionalCoverage,
  coverageBox,
  insideBox,
  runupSummary,
  nearestRunups,
} from "@/lib/tsunami-coverage";
import {
  faultFromSlab2,
  faultFromMomentTensor,
  faultFromCustom,
  sampleSlab2,
  sampleDepth,
} from "@/lib/tsunami-physics";
import { runScenario } from "@/lib/tsunami-scenario";
import {
  buildTsunamiMatlabScript,
  downloadMatlabScript,
  OKADA85_MATLAB_ONLINE_URL,
  tsunamiMatlabDownloadName,
} from "@/lib/matlab-export";
import { setTsunamiPanelState } from "@/lib/tsunami-export-state";
import { tsunamiCopy } from "../i18n/landfall/tsunami";
import { DartBuoys, Neamthm18, OfficialBulletins } from "./TsunamiLive";
import { showsNeamthm18 } from "./tsunamiLiveShared";
import { loadSidecarsOnce, loadGridsOnce, startScreening } from "../tsunamiAssets";
import { parseDraftNumber } from "../lib/useDraftNumber";

import { THRESHOLDS_M } from "./tsunamiThresholds";
function readTypedNumber(raw, parse) {
  return typeof raw === "string" && raw.includes(",") ? parseDraftNumber(raw) : parse(raw);
}

const PERIODS = [50, 100];
const SOURCE_STEP = 16;
const CATALOGUE_START = "1900-01-01";
/** Same wait as the expedition sources: then a sentence and Retry, while the request keeps going. */
export const RUNUP_WAIT_MS = 15_000;
const READABLE_BUTTON =
  "m-btn m-btn-secondary text-m-fg hover:bg-m-selected hover:text-m-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-m-accent";

const S = {
  en: {
    disclaimer:
      "Not an official warning (official products: NOAA NTWC/PTWC & NWS / CARIBE-EWS — https://www.tsunami.gov). Not for navigation. Screening indicator, not a full PTHA; Okada gives seafloor displacement, not coastal run-up; landslides and tsunami earthquakes are out of scope.",
    history: "NCEI/WDS tsunami history (study box ±2.5°)",
    criteria:
      "Ranked automatically: validity 4 only, then observed run-up count, then magnitude, then max water height (NOAA NCEI/WDS).",
    noConfirmed: "No confirmed (validity 4) tsunami in the NCEI/WDS record for this area.",
    outside:
      "Outside the regional Slab2/ETOPO 2022 coverage of this screening (currently Puerto Rico / Virgin Islands / Lesser Antilles).",
    loading: "Loading…",
    error: "Unavailable",
    retry: "Retry",
    noData: "no data",
    rank: "Rank",
    runups: "run-ups",
    maxH: "max water height",
    validity: "validity",
    pick: "Pick any event",
    pickNcei: "NOAA NCEI/WDS events (any validity)",
    pickUsgs: "USGS ComCat M≥6 since 1900",
    auto: "rank 1 (automatic)",
    hindcast: "Hindcast for the selected event",
    model: "Model (Okada + Green)",
    observed: "NCEI observed run-ups",
    eta0: "Peak seafloor uplift η0",
    subs: "Max subsidence",
    travel: "First arrival at this place",
    noPath: "no ocean path",
    min: "min",
    shoal: "Green shoaling factor (h_source/h_ref)^¼",
    amp: (h) => `Offshore amplitude at ${h} m reference depth`,
    spreadL: "cylindrical spreading",
    srcDepth: "source water depth",
    count: "Count",
    maxRunup: "Max run-up",
    nearest: "Nearest observed run-ups to this place",
    noRunups: "No NCEI run-up records for this event.",
    runupsUsgs: "No NCEI event is linked to a USGS ComCat pick, so no observed run-ups are shown.",
    compare:
      "Model = offshore amplitude at the reference depth; NCEI = observed coastal run-up/water height. They are different quantities: run-up is typically larger and depends on local topography — compare orders of magnitude only.",
    noMag: "This NCEI event has no earthquake magnitude, so it cannot be hindcast.",
    noGeom: "Source geometry unavailable for this event",
    noPos: "This NCEI event has no epicentre.",
    geomMt: (n) => `USGS moment tensor, nodal plane ${n} (closest to the local Slab2 dip)`,
    geomSlab: "assumed plate-interface thrust (Slab2)",
    geomUser: "user-defined scenario",
    fault: "Fault used",
    strike: "strike",
    dip: "dip",
    rake: "rake",
    depth: "centroid depth",
    belowSeafloor: "below seafloor",
    asGiven: "as published (no water-depth correction)",
    L: "L",
    W: "W",
    slip: "slip",
    relation: "scaling",
    adjusted: "moved down so the rupture top stays at or below the seafloor",
    water: "water depth removed",
    whatif: "What-if scenario",
    mw: "Magnitude Mw",
    lat: "Source latitude",
    lon: "Source longitude",
    geometry: "Geometry",
    slabGeom: "Local Slab2 interface",
    custom: "Custom",
    depthIn: "Centroid depth below seafloor (km)",
    blaser: "Blaser 2010 (subduction)",
    wells: "Wells & Coppersmith 1994 (reverse)",
    posHint:
      "Click empty sea on the map (layer “Seismic & tsunami hazard”) or enter coordinates inside coverage.",
    posOutside: "Source position outside the Slab2/ETOPO 2022 coverage.",
    customMissing: "Enter strike, dip (0–90°), rake and depth.",
    curve: "First-order probabilistic curve (50 / 100 yr)",
    compute: "Compute curve",
    cancel: "Cancel",
    computing: (s) => `Computing in the background… ${s} s`,
    cancelled: "Computation cancelled.",
    computeFailed: "Computation failed.",
    mc: "Completeness magnitude Mc",
    href: "Reference depth h_ref",
    threshold: "η > x",
    modelP: (t) => `Model P ${t} yr`,
    empP: (t) => `NCEI P ${t} yr`,
    hrefNote:
      "Green's law is a long-wave shoaling approximation and over-amplifies in very shallow water, so the curve is given at an offshore reference depth, not at the shoreline.",
    exportMatlab: "Export MATLAB (okada85.m)",
    exportHint:
      "Compute a hindcast or what-if scenario first: the export copies its exact engine numbers.",
    openOkada: "Open okada85.m in MATLAB Online",
    empLabel:
      "Historical record (NCEI, validity ≥ 3, since 1900): coastal water heights, incomplete before instrumental times — a reality check, not the same quantity as the model",
    above:
      "Model above the historical record at this threshold — screening assumptions are conservative (uniform interface rates, every M≥Mc event on Slab2, no Kajiura filter).",
    below:
      "Model below the historical record at this threshold — screening assumptions may miss sources (uniform interface rates, only M≥Mc events on Slab2, no Kajiura filter).",
    assumptions: "Assumptions",
    catalogue: (n, y, d) =>
      `Catalogue: USGS ComCat M≥6 since 1900-01-01 in the study box, depth ≤ ${d} km — N = ${n} events over ${y} years`,
    step: `Source spacing: 1 in ${SOURCE_STEP} eligible Slab2 nodes (interface depth ≤ 50 km)`,
    noCatalogue: "The USGS catalogue must load before the curve can be computed.",
    noCurve: "No curve: the catalogue does not constrain a Gutenberg–Richter fit above Mc.",
    events: "events",
    partial: "Limited to the first NCEI pages",
    fetched: "Fetched",
    source: "Source",
    assetError: "Slab2/ETOPO assets unavailable",
    sources:
      "Sources: USGS Slab2 (doi:10.5066/F7PV6JNV) · NOAA ETOPO 2022 (doi:10.25921/fd45-gt74) · NOAA NCEI/WDS (doi:10.7289/V5PN93H7) · USGS ComCat",
  },
  fr: {
    disclaimer:
      "Pas une alerte officielle (produits officiels : NOAA NTWC/PTWC et NWS / CARIBE-EWS — https://www.tsunami.gov). Ne pas utiliser pour la navigation. Indicateur de criblage, pas une PTHA complète ; Okada donne le déplacement du fond marin, pas le run-up côtier ; les glissements de terrain et les séismes tsunamigènes lents sont hors du champ.",
    history: "Historique des tsunamis NCEI/WDS (zone d’étude ±2,5°)",
    criteria:
      "Classement automatique : validité 4 uniquement, puis nombre de run-ups observés, puis magnitude, puis hauteur d’eau maximale (NOAA NCEI/WDS).",
    noConfirmed: "Aucun tsunami confirmé (validité 4) dans le registre NCEI/WDS pour cette zone.",
    outside:
      "Hors de la couverture régionale Slab2/ETOPO 2022 de ce criblage (actuellement Porto Rico / îles Vierges / Petites Antilles).",
    loading: "Chargement…",
    error: "Indisponible",
    retry: "Réessayer",
    noData: "aucune donnée",
    rank: "Rang",
    runups: "run-ups",
    maxH: "hauteur d’eau max.",
    validity: "validité",
    pick: "Choisir un événement",
    pickNcei: "Événements NOAA NCEI/WDS (toute validité)",
    pickUsgs: "USGS ComCat M≥6 depuis 1900",
    auto: "rang 1 (automatique)",
    hindcast: "Simulation rétrospective de l’événement choisi",
    model: "Modèle (Okada + Green)",
    observed: "Run-ups observés NCEI",
    eta0: "Soulèvement maximal du fond η0",
    subs: "Subsidence maximale",
    travel: "Première arrivée à ce lieu",
    noPath: "aucun trajet océanique",
    min: "min",
    shoal: "Facteur de shoaling de Green (h_source/h_ref)^¼",
    amp: (h) => `Amplitude au large à ${h} m de profondeur de référence`,
    spreadL: "étalement cylindrique",
    srcDepth: "profondeur d’eau à la source",
    count: "Nombre",
    maxRunup: "Run-up max.",
    nearest: "Run-ups observés les plus proches de ce lieu",
    noRunups: "Aucun run-up NCEI pour cet événement.",
    runupsUsgs:
      "Aucun événement NCEI n’est relié à un choix USGS ComCat : aucun run-up observé n’est affiché.",
    compare:
      "Modèle = amplitude au large à la profondeur de référence ; NCEI = run-up / hauteur d’eau côtière observés. Ce sont des grandeurs différentes : le run-up est généralement plus grand et dépend de la topographie locale — ne comparer que les ordres de grandeur.",
    noMag: "Cet événement NCEI n’a pas de magnitude sismique : simulation impossible.",
    noGeom: "Géométrie de la source indisponible pour cet événement",
    noPos: "Cet événement NCEI n’a pas d’épicentre.",
    geomMt: (n) =>
      `Tenseur des moments USGS, plan nodal ${n} (le plus proche du pendage Slab2 local)`,
    geomSlab: "chevauchement supposé sur l’interface de plaques (Slab2)",
    geomUser: "scénario défini par l’utilisateur",
    fault: "Faille utilisée",
    strike: "azimut",
    dip: "pendage",
    rake: "glissement",
    depth: "profondeur du centroïde",
    belowSeafloor: "sous le fond marin",
    asGiven: "telle que publiée (sans correction de profondeur d’eau)",
    L: "L",
    W: "W",
    slip: "glissement",
    relation: "loi d’échelle",
    adjusted: "abaissé pour que le sommet de la rupture reste sous le fond marin",
    water: "profondeur d’eau retirée",
    whatif: "Scénario « et si »",
    mw: "Magnitude Mw",
    lat: "Latitude de la source",
    lon: "Longitude de la source",
    geometry: "Géométrie",
    slabGeom: "Interface Slab2 locale",
    custom: "Personnalisée",
    depthIn: "Profondeur du centroïde sous le fond (km)",
    blaser: "Blaser 2010 (subduction)",
    wells: "Wells & Coppersmith 1994 (inverse)",
    posHint:
      "Cliquez sur la mer sur la carte (couche « Aléa sismique et tsunami ») ou saisissez des coordonnées dans la couverture.",
    posOutside: "Position de la source hors couverture Slab2/ETOPO 2022.",
    customMissing: "Saisissez azimut, pendage (0–90°), glissement et profondeur.",
    curve: "Courbe probabiliste de premier ordre (50 / 100 ans)",
    compute: "Calculer la courbe",
    cancel: "Annuler",
    computing: (s) => `Calcul en arrière-plan… ${s} s`,
    cancelled: "Calcul annulé.",
    computeFailed: "Échec du calcul.",
    mc: "Magnitude de complétude Mc",
    href: "Profondeur de référence h_ref",
    threshold: "η > x",
    modelP: (t) => `Modèle P ${t} ans`,
    empP: (t) => `NCEI P ${t} ans`,
    hrefNote:
      "La loi de Green est une approximation de shoaling en ondes longues qui surestime l’amplification en eau très peu profonde : la courbe est donnée à une profondeur de référence au large, pas au rivage.",
    exportMatlab: "Exporter MATLAB (okada85.m)",
    exportHint:
      "Calculez d’abord une simulation rétrospective ou un scénario : l’export recopie ses valeurs exactes.",
    openOkada: "Ouvrir okada85.m dans MATLAB Online",
    empLabel:
      "Registre historique (NCEI, validité ≥ 3, depuis 1900) : hauteurs d’eau côtières, incomplètes avant l’ère instrumentale — un contrôle de réalité, pas la même grandeur que le modèle",
    above:
      "Modèle au-dessus du registre historique à ce seuil — les hypothèses de criblage sont conservatrices (taux uniformes sur l’interface, chaque séisme M≥Mc sur Slab2, sans filtre de Kajiura).",
    below:
      "Modèle en dessous du registre historique à ce seuil — les hypothèses de criblage peuvent omettre des sources (taux uniformes sur l’interface, seuls les séismes M≥Mc sur Slab2, sans filtre de Kajiura).",
    assumptions: "Hypothèses",
    catalogue: (n, y, d) =>
      `Catalogue : USGS ComCat M≥6 depuis 1900-01-01 dans la zone d’étude, profondeur ≤ ${d} km — N = ${n} événements sur ${y} ans`,
    step: `Espacement des sources : 1 sur ${SOURCE_STEP} nœuds Slab2 éligibles (interface ≤ 50 km)`,
    noCatalogue: "Le catalogue USGS doit être chargé avant de calculer la courbe.",
    noCurve:
      "Pas de courbe : le catalogue ne contraint pas d’ajustement Gutenberg–Richter au-dessus de Mc.",
    events: "événements",
    partial: "Limité aux premières pages NCEI",
    fetched: "Récupéré",
    source: "Source",
    assetError: "Données Slab2/ETOPO indisponibles",
    sources:
      "Sources : USGS Slab2 (doi:10.5066/F7PV6JNV) · NOAA ETOPO 2022 (doi:10.25921/fd45-gt74) · NOAA NCEI/WDS (doi:10.7289/V5PN93H7) · USGS ComCat",
  },
};

const fmt = (lang, v, d = 2) =>
  v == null || !Number.isFinite(v)
    ? null
    : new Intl.NumberFormat(lang, { maximumFractionDigits: d, minimumFractionDigits: 0 }).format(v);
const pct = (lang, p) =>
  p == null
    ? null
    : new Intl.NumberFormat(lang, {
        style: "percent",
        maximumFractionDigits: p < 0.01 ? 2 : 1,
      }).format(p);

function usePromise(factory, key) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    if (key == null) {
      setState({ data: null, error: null });
      return undefined;
    }
    let live = true;
    factory().then(
      (data) => live && setState({ data, error: null }),
      () => live && setState({ data: null, error: "ASSET_UNAVAILABLE" }),
    );
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [key, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}
function useScenario(fault, site, etopo, hRef) {
  const [state, setState] = useState(null);
  const key = fault && etopo ? JSON.stringify([fault, site.lat, site.lon, hRef]) : null;
  useEffect(() => {
    if (!key) {
      setState(null);
      return undefined;
    }
    setState(null);
    const id = setTimeout(() => {
      try {
        setState({ result: runScenario(fault, site, etopo, hRef) });
      } catch {
        setState({ error: true });
      }
    }, 0);
    return () => clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

function Row({ label, value, testId }) {
  return (
    <p className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" data-testid={testId}>
      <span className="min-w-0 break-words text-m-fg2">{label}</span>
      <span className="font-mono text-right text-m-fg">{value}</span>
    </p>
  );
}
function geometryLabel(s, fault) {
  return fault.source === "moment-tensor"
    ? s.geomMt(fault.selectedNodalPlane)
    : fault.source === "slab2"
      ? s.geomSlab
      : s.geomUser;
}
function FaultUsed({ fault, s, lang }) {
  return (
    <div className="text-[11px] space-y-0.5 text-m-fg2" data-testid="tsunami-fault">
      <p className="text-m-fg">
        {s.fault}: {geometryLabel(s, fault)}
      </p>
      <p className="font-mono break-words">
        {s.strike} {fmt(lang, fault.strikeDeg, 1)}° · {s.dip} {fmt(lang, fault.dipDeg, 1)}° ·{" "}
        {s.rake} {fmt(lang, fault.rakeDeg, 0)}° · {s.depth} {fmt(lang, fault.centroidDepthKm, 1)} km
        ({fault.depthReference === "seafloor" ? s.belowSeafloor : s.asGiven}) · {s.L}{" "}
        {fmt(lang, fault.lengthKm, 0)} km · {s.W} {fmt(lang, fault.widthKm, 0)} km · {s.slip}{" "}
        {fmt(lang, fault.slipM, 2)} m · {s.relation}{" "}
        {fault.relation === "blaser" ? s.blaser : s.wells}
      </p>
      {fault.waterDepthM != null && (
        <p className="font-mono">
          {s.water}: {fmt(lang, fault.waterDepthM, 0)} m
        </p>
      )}
      {fault.depthAdjustedKm > 0 && (
        <p className="text-amberx">
          {s.depth} {s.adjusted}: +{fmt(lang, fault.depthAdjustedKm, 1)} km
        </p>
      )}
    </div>
  );
}
function ModelCard({ state, fault, s, lang, testId }) {
  if (!state) return <p className="text-xs text-m-fg2">{s.loading}</p>;
  if (state.error)
    return (
      <p className="text-xs text-m-danger-fg" role="alert">
        {s.computeFailed}
      </p>
    );
  const r = state.result;
  return (
    <div
      className="text-xs space-y-1"
      data-testid={testId}
      data-eta0={r.eta0M}
      data-travel={r.travelMinutes ?? ""}
    >
      <Row label={s.eta0} value={`${fmt(lang, r.eta0M, 2)} m`} />
      <Row label={s.subs} value={`${fmt(lang, r.maxSubsidenceM, 2)} m`} />
      <Row
        label={s.travel}
        value={r.travelMinutes == null ? s.noPath : `${fmt(lang, r.travelMinutes, 0)} ${s.min}`}
      />
      <Row
        label={s.shoal}
        value={
          r.shoalingFactor == null
            ? s.noData
            : `×${fmt(lang, r.shoalingFactor, 2)} (${s.srcDepth} ${fmt(lang, r.sourceDepthM, 0)} m)`
        }
      />
      <Row
        label={s.amp(r.hRefM)}
        value={r.offshoreAmplitudeM == null ? s.noData : `${fmt(lang, r.offshoreAmplitudeM, 2)} m`}
      />
      <p className="text-[11px] text-m-fg3 font-mono">
        {s.spreadL} ×{fmt(lang, r.spreadingFactor, 3)} · {fmt(lang, r.distanceKm, 0)} km
      </p>
      {fault && <FaultUsed fault={fault} s={s} lang={lang} />}
    </div>
  );
}
function Runups({ id, place, s, lang }) {
  const r = useRelay(id != null ? `/api/ncei-tsunamis?runupsFor=${id}` : null);
  const copy = tsunamiCopy(lang);
  const [attempt, setAttempt] = useState(0);
  const [waitFor, setWaitFor] = useState(null);
  const line = useRef(null);
  // The shared relay's 15 s notice means the read is still open; a TIMEOUT answer means it ended.
  const stillWaiting = r.waiting && !r.data;
  useEffect(() => {
    if (id == null || r.data || (r.error && !stillWaiting)) return undefined;
    const timer = setTimeout(() => setWaitFor({ id, attempt }), RUNUP_WAIT_MS);
    return () => clearTimeout(timer);
  }, [id, attempt, r.data, r.error, stillWaiting]);
  const waiting =
    !r.data && (stillWaiting || (waitFor?.id === id && waitFor?.attempt === attempt && !r.error));
  const retry = () => {
    line.current?.focus();
    setAttempt((n) => n + 1);
    r.retry();
  };
  if (id == null) return <p className="text-xs text-m-fg2">{s.runupsUsgs}</p>;
  if (!r.data)
    return (
      <div
        ref={line}
        tabIndex={-1}
        role="status"
        className={
          r.error && !stillWaiting
            ? "text-xs text-m-danger-fg"
            : "flex flex-wrap items-center gap-2 text-xs text-m-fg2"
        }
        data-testid={
          r.error && !stillWaiting
            ? "tsunami-runups-error"
            : waiting
              ? "tsunami-runups-status"
              : "tsunami-runups-loading"
        }
      >
        {r.error && !stillWaiting ? (
          <>
            {r.error === "TIMEOUT"
              ? sourceErrorText(r.error, lang)
              : (ERR[lang]?.[r.error] ?? ERR.en.UPSTREAM_OUTAGE)}{" "}
            <Button variant="ghost" size="sm" onClick={retry} className="text-m-fg text-xs h-7">
              <RefreshCw />
              {s.retry}
            </Button>
          </>
        ) : waiting ? (
          <>
            <p>{copy.runupsSlow}</p>
            <button
              type="button"
              className={`${READABLE_BUTTON} m-btn-sm`}
              onClick={retry}
              data-testid="tsunami-runups-retry"
            >
              {copy.retry}
            </button>
          </>
        ) : (
          s.loading
        )}
      </div>
    );
  const runups = r.data.runups ?? [];
  if (!runups.length)
    return (
      <p className="text-xs text-m-fg2" data-testid="tsunami-runups">
        {s.noRunups}
      </p>
    );
  const sum = runupSummary(runups),
    near = nearestRunups(runups, place.lat, place.lon, 3);
  return (
    <div className="text-xs space-y-1" data-testid="tsunami-runups" data-count={sum.count}>
      <Row label={s.count} value={sum.count} />
      <Row
        label={s.maxRunup}
        value={sum.maxRunupM == null ? s.noData : `${fmt(lang, sum.maxRunupM, 2)} m`}
      />
      <p className="text-m-fg2 pt-1">{s.nearest}</p>
      <ul className="space-y-0.5">
        {near.map(({ runup, distanceKm }) => (
          <li key={runup.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
            <span className="min-w-0 break-words">{runup.locationName ?? runup.id}</span>
            <span className="min-w-0 break-words text-right font-mono">
              {runup.runupHt == null ? s.noData : `${fmt(lang, runup.runupHt, 2)} m`} ·{" "}
              {fmt(lang, distanceKm, 0)} km
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-m-fg3">{r.data.attribution}</p>
    </div>
  );
}

function StepChart({ model, empirical }) {
  const W = 280,
    H = 120,
    pad = 22,
    n = THRESHOLDS_M.length;
  const x = (i) => pad + ((W - pad - 6) * i) / (n - 1),
    y = (p) => H - pad - (H - pad - 6) * p;
  const path = (ps) => ps.map((p, i) => (i ? `H${x(i)} V${y(p)}` : `M${x(0)} ${y(p)}`)).join(" ");
  const lines = [
    ...PERIODS.map((T, k) => ({
      d: path(
        THRESHOLDS_M.map(
          (t) => model.find((p) => p.years === T && p.thresholdM === t)?.probability ?? 0,
        ),
      ),
      stroke: k ? "#39ff14" : "#00f0ff",
      dash: "",
    })),
    ...(empirical
      ? PERIODS.map((T, k) => ({
          d: path(
            empirical.rows.map(
              (row) => row.probabilities.find((p) => p.years === T)?.probability ?? 0,
            ),
          ),
          stroke: k ? "#39ff14" : "#00f0ff",
          dash: "4 3",
        }))
      : []),
  ];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full max-w-[320px]"
      role="img"
      aria-label="P(η > x)"
      data-testid="tsunami-chart"
    >
      <line x1={pad} y1={H - pad} x2={W - 6} y2={H - pad} stroke="currentColor" opacity="0.3" />
      <line x1={pad} y1={6} x2={pad} y2={H - pad} stroke="currentColor" opacity="0.3" />
      {THRESHOLDS_M.map((t, i) => (
        <text
          key={t}
          x={x(i)}
          y={H - 8}
          fontSize="8"
          textAnchor="middle"
          fill="currentColor"
          opacity="0.6"
        >
          {t}
        </text>
      ))}
      <text x={4} y={10} fontSize="8" fill="currentColor" opacity="0.6">
        1
      </text>
      <text x={4} y={H - pad} fontSize="8" fill="currentColor" opacity="0.6">
        0
      </text>
      {lines.map((l, i) => (
        <path
          key={i}
          d={l.d}
          fill="none"
          stroke={l.stroke}
          strokeWidth="1.5"
          strokeDasharray={l.dash}
        />
      ))}
    </svg>
  );
}

function matlabTsunami(mode, fault, result, Mw, place, benchmark, usgsEventId) {
  if (!fault || !result || !Number.isFinite(Mw)) return null;
  return {
    mode,
    Mw,
    relation: fault.relation,
    fault: {
      lat: fault.lat,
      lon: fault.lon,
      strikeDeg: fault.strikeDeg,
      dipDeg: fault.dipDeg,
      rakeDeg: fault.rakeDeg,
      centroidDepthKm: fault.centroidDepthKm,
      lengthKm: fault.lengthKm,
      widthKm: fault.widthKm,
      slipM: fault.slipM,
      momentNm: fault.momentNm,
      waterDepthM: fault.waterDepthM,
      source: fault.source,
    },
    site: { lat: place.lat, lon: place.lon },
    result,
    benchmark,
    usgsEventId,
  };
}
function NeamOutside({ lang }) {
  const copy = tsunamiCopy(lang);
  return (
    <div
      className="space-y-1 border-t border-m-line-soft pt-3"
      data-testid="tsunami-neam"
      data-state="outside"
    >
      <h4 className="text-xs font-medium">{copy.neamTitle}</h4>
      <p className="text-xs text-m-fg2">{copy.neamOutside}</p>
    </div>
  );
}

function MatlabExport({ input, place, s, testId }) {
  const [failed, setFailed] = useState(false);
  const run = () => {
    try {
      downloadMatlabScript(
        buildTsunamiMatlabScript({
          place: { id: place.id, name: place.name, lat: place.lat, lon: place.lon },
          generatedAt: new Date().toISOString(),
          tsunami: input,
        }),
        tsunamiMatlabDownloadName(place),
      );
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1" data-testid={testId}>
      <button
        type="button"
        onClick={run}
        disabled={!input}
        className={READABLE_BUTTON}
        aria-describedby={input ? undefined : `${testId}-hint`}
      >
        {s.exportMatlab}
      </button>
      <a
        className="text-xs text-m-accent-fg hover:underline inline-flex items-center gap-0.5"
        href={OKADA85_MATLAB_ONLINE_URL}
        target="_blank"
        rel="noreferrer"
      >
        {s.openOkada}
        <ExternalLink className="size-3" />
      </a>
      {!input && (
        <p id={`${testId}-hint`} className="w-full text-[11px] text-m-fg3">
          {s.exportHint}
        </p>
      )}
      {failed && (
        <p role="alert" className="w-full text-xs text-m-danger-fg">
          {s.computeFailed}
        </p>
      )}
    </div>
  );
}

function Curve({ box, place, usgs, nceiEvents, relation, hRef, setHRef, s, lang, onResult }) {
  const [mc, setMc] = useState(6.0);
  const [run, setRun] = useState({ status: "idle" });
  const [elapsed, setElapsed] = useState(0);
  const job = useRef(null);
  useEffect(() => () => job.current?.cancel(), []);
  useEffect(() => {
    if (run.status !== "running") return undefined;
    const t0 = Date.now(),
      id = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [run.status]);
  const events = usgs.data?.events ?? null;
  const years = (Date.now() - Date.parse(`${CATALOGUE_START}T00:00:00Z`)) / (365.25 * 86400000);
  const endYear = new Date().getUTCFullYear();
  const empirical = useMemo(
    () =>
      nceiEvents ? empiricalExceedance(nceiEvents, THRESHOLDS_M, 1900, endYear, PERIODS) : null,
    [nceiEvents, endYear],
  );
  const compute = () => {
    job.current?.cancel();
    setElapsed(0);
    setRun({ status: "running" });
    const j = startScreening({
      site: { lat: place.lat, lon: place.lon },
      catalogue: { events: events.map((e) => ({ mag: e.mag })), bbox: box, years },
      Mc: mc,
      relation,
      sourceStep: SOURCE_STEP,
      hCoast: hRef,
      thresholds: THRESHOLDS_M,
      years: PERIODS,
    });
    job.current = j;
    j.promise.then(
      (result) => {
        if (job.current === j) {
          setRun({ status: "done", result, inputs: { mc, hRef, relation, n: events.length } });
          onResult?.(result.curve);
        }
      },
      (e) => {
        if (job.current === j)
          setRun({ status: e.message === "CANCELLED" ? "cancelled" : "error" });
      },
    );
  };
  const cancel = () => {
    const j = job.current;
    job.current = null;
    j?.cancel();
    setRun({ status: "cancelled" });
  };
  const res = run.status === "done" ? run.result : null;
  const modelAt = (T, t) =>
    res?.curve.find((p) => p.years === T && p.thresholdM === t)?.probability ?? null;
  const empAt = (T, t) =>
    empirical?.rows.find((r) => r.thresholdM === t)?.probabilities.find((p) => p.years === T)
      ?.probability ?? null;
  let verdict = null;
  if (res?.curve.length && empirical) {
    const m = modelAt(50, 1),
      e = empAt(50, 1);
    if (m != null && e != null && (m > 0 || e > 0))
      verdict = e === 0 || m > 3 * e ? "above" : m === 0 || m * 3 < e ? "below" : null;
  }
  return (
    <div className="space-y-2 pt-3" data-testid="tsunami-curve" data-state={run.status}>
      <h4 className="text-xs font-medium">{s.curve}</h4>
      <div className="flex flex-wrap gap-3 text-xs">
        <label className="flex items-center gap-1 text-m-fg2">
          {s.mc}
          <select
            value={mc}
            onChange={(e) => setMc(Number(e.target.value))}
            className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
          >
            {[6.0, 6.5].map((v) => (
              <option key={v} value={v}>
                {v.toFixed(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-m-fg2">
          {s.href}
          <select
            value={hRef}
            onChange={(e) => setHRef(Number(e.target.value))}
            className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
          >
            {[10, 50].map((v) => (
              <option key={v} value={v}>
                {v} m
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-[11px] text-m-fg2">{s.hrefNote}</p>
      {!events ? (
        <p className="text-xs text-m-fg2">{usgs.error ? s.noCatalogue : s.loading}</p>
      ) : run.status === "running" ? (
        <div className="flex items-center gap-2 text-xs" aria-live="polite">
          <span>{s.computing(elapsed)}</span>
          <Button variant="ghost" size="sm" onClick={cancel} className="text-m-fg h-7 text-xs">
            {s.cancel}
          </Button>
        </div>
      ) : (
        <button type="button" onClick={compute} className={READABLE_BUTTON}>
          {s.compute}
        </button>
      )}
      {run.status === "cancelled" && <p className="text-xs text-m-fg2">{s.cancelled}</p>}
      {run.status === "error" && (
        <p className="text-xs text-m-danger-fg" role="alert">
          {s.computeFailed}
        </p>
      )}
      {res && !res.curve.length && <p className="text-xs text-m-fg2">{s.noCurve}</p>}
      {res && res.curve.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table
              className="text-[11px] font-mono w-full whitespace-nowrap"
              data-testid="tsunami-curve-table"
            >
              <thead>
                <tr className="text-m-fg2">
                  <th className="text-left font-normal">{s.threshold}</th>
                  {PERIODS.map((T) => (
                    <th key={`m${T}`} className="font-normal text-right">
                      {s.modelP(T)}
                    </th>
                  ))}
                  {PERIODS.map((T) => (
                    <th key={`e${T}`} className="font-normal text-right">
                      {s.empP(T)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {THRESHOLDS_M.map((t) => (
                  <tr key={t}>
                    <td>{t} m</td>
                    {PERIODS.map((T) => (
                      <td key={`m${T}`} className="text-right">
                        {pct(lang, modelAt(T, t)) ?? s.noData}
                      </td>
                    ))}
                    {PERIODS.map((T) => (
                      <td key={`e${T}`} className="text-right">
                        {pct(lang, empAt(T, t)) ?? s.noData}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <StepChart model={res.curve} empirical={empirical} />
          <p className="text-[11px] text-m-fg2">
            {s.empLabel}
            {empirical
              ? ` · ${empirical.eligible} ${s.events}, ${empirical.startYear}–${empirical.endYear}`
              : ""}
          </p>
          {verdict && (
            <p className="text-xs text-amberx" data-testid="tsunami-verdict">
              {s[verdict]}
            </p>
          )}
          <details className="text-[11px] text-m-fg2">
            <summary className="cursor-pointer">{s.assumptions}</summary>
            <ul className="list-disc pl-4 space-y-0.5 font-mono break-words">
              <li>
                {s.catalogue(
                  run.inputs.n,
                  fmt(lang, years, 1),
                  usgs.data?.query?.maxDepthKm ?? s.noData,
                )}
              </li>
              <li>{s.step}</li>
              <li>
                {s.href}: {run.inputs.hRef} m
              </li>
              {res.assumptions.map((a) => (
                <li key={a.id}>
                  {a.id}:{" "}
                  {Array.isArray(a.value)
                    ? a.value.join("; ")
                    : typeof a.value === "number"
                      ? fmt(lang, a.value, 3)
                      : a.value}
                </li>
              ))}
              <li>
                sources: {res.sourceCount} · evaluated: {res.evaluatedSourceMagnitudes} ·
                skippedNoData: {res.skippedNoData}
              </li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

export default function TsunamiScreening({ place, lang, title, inAccordion = false }) {
  const s = S[lang] ?? S.en;
  const box = useMemo(() => studyBox(place.lat, place.lon), [place.lat, place.lon]);
  const q = boxQuery(box);
  const sidecars = usePromise(loadSidecarsOnce, "sidecars");
  const covered = sidecars.data
    ? inRegionalCoverage(place.lat, place.lon, sidecars.data.slab2, sidecars.data.etopo)
    : null;
  const cover = sidecars.data ? coverageBox(sidecars.data.slab2, sidecars.data.etopo) : null;
  const ncei = useRelay(`/api/ncei-tsunamis?${q}`);
  const usgs = useRelay(
    covered ? `/api/usgs-quakes-hazard?${q}&minMag=6&start=${CATALOGUE_START}` : null,
  );
  const grids = usePromise(loadGridsOnce, covered ? "grids" : null);
  const [pick, setPick] = useState(null);
  const [relation, setRelation] = useState("blaser");
  const [hRef, setHRef] = useState(10);
  const [what, setWhat] = useState({
    Mw: 8.0,
    lat: "",
    lon: "",
    geometry: "slab2",
    strike: "",
    dip: "",
    rake: "",
    depth: "",
  });
  const gridsRef = useRef(null);
  gridsRef.current = grids.data;
  const coverRef = useRef(null);
  coverRef.current = cover;

  useEffect(() => {
    const onSelect = (e) => {
      const d = e.detail;
      if ((d?.kind === "ncei" || d?.kind === "usgs") && d.id != null)
        setPick({ kind: d.kind, id: d.id });
    };
    const onPos = (e) => {
      const d = e.detail,
        g = gridsRef.current,
        c = coverRef.current;
      if (
        !g ||
        !c ||
        !Number.isFinite(d?.lat) ||
        !Number.isFinite(d?.lon) ||
        !insideBox(c, d.lat, d.lon) ||
        sampleDepth(g.etopo, d.lat, d.lon) == null
      )
        return;
      setWhat((w) => ({ ...w, lat: d.lat.toFixed(3), lon: d.lon.toFixed(3) }));
    };
    window.addEventListener("bi:tsunami-select", onSelect);
    window.addEventListener("bi:tsunami-whatif", onPos);
    return () => {
      window.removeEventListener("bi:tsunami-select", onSelect);
      window.removeEventListener("bi:tsunami-whatif", onPos);
    };
  }, []);

  const events = ncei.data?.events ?? null,
    benchmarks = ncei.data?.benchmarks ?? null;
  const selected =
    pick ?? (benchmarks?.[0] ? { kind: "ncei", id: benchmarks[0].id, auto: true } : null);
  const nceiEvent =
    selected?.kind === "ncei" ? (events?.find((e) => e.id === selected.id) ?? null) : null;
  const usgsEvent =
    selected?.kind === "usgs"
      ? (usgs.data?.events?.find((e) => e.id === selected.id) ?? null)
      : null;
  const detail = useRelay(
    covered && usgsEvent ? `/api/usgs-quake?eventid=${encodeURIComponent(usgsEvent.id)}` : null,
  );

  const hasSelected = selected != null;
  const hind = useMemo(() => {
    if (!covered || !grids.data || !hasSelected) return null;
    const { slab2, etopo } = grids.data;
    if (nceiEvent) {
      if (nceiEvent.latitude == null || nceiEvent.longitude == null) return { reason: s.noPos };
      if (nceiEvent.eqMagnitude == null) return { reason: s.noMag };
      const fault = faultFromSlab2(
        nceiEvent.latitude,
        nceiEvent.longitude,
        nceiEvent.eqMagnitude,
        relation,
        slab2,
        etopo,
      );
      return fault ? { fault } : { reason: s.noGeom };
    }
    if (usgsEvent) {
      if (!detail.data && !detail.error) return { pending: true };
      const mt = detail.data?.event
        ? faultFromMomentTensor(detail.data.event, usgsEvent.mag, slab2, relation)
        : null;
      const fault =
        mt ?? faultFromSlab2(usgsEvent.lat, usgsEvent.lon, usgsEvent.mag, relation, slab2, etopo);
      return fault ? { fault } : { reason: s.noGeom };
    }
    return null;
  }, [
    covered,
    grids.data,
    hasSelected,
    nceiEvent,
    usgsEvent,
    detail.data,
    detail.error,
    relation,
    s,
  ]);
  const hindState = useScenario(hind?.fault ?? null, place, grids.data?.etopo, hRef);

  // What-if: default position follows the selected event until the user enters one.
  const evPoint =
    nceiEvent?.latitude != null && nceiEvent?.longitude != null
      ? { lat: nceiEvent.latitude, lon: nceiEvent.longitude }
      : usgsEvent
        ? { lat: usgsEvent.lat, lon: usgsEvent.lon }
        : null;
  const wLat = what.lat === "" ? (evPoint?.lat ?? null) : readTypedNumber(what.lat, Number),
    wLon = what.lon === "" ? (evPoint?.lon ?? null) : readTypedNumber(what.lon, Number);
  const dWhat = useDebounced({ ...what, wLat, wLon, relation }, 250);
  const whatFault = useMemo(() => {
    if (!grids.data || !cover || dWhat.wLat == null || dWhat.wLon == null)
      return { reason: s.posHint };
    if (!insideBox(cover, dWhat.wLat, dWhat.wLon)) return { reason: s.posOutside };
    if (dWhat.geometry === "custom") {
      const f = faultFromCustom(dWhat.wLat, dWhat.wLon, dWhat.Mw, dWhat.relation, {
        strikeDeg: readTypedNumber(dWhat.strike, parseFloat),
        dipDeg: readTypedNumber(dWhat.dip, parseFloat),
        rakeDeg: readTypedNumber(dWhat.rake, parseFloat),
        depthKm: readTypedNumber(dWhat.depth, parseFloat),
      });
      return f ? { fault: f } : { reason: s.customMissing };
    }
    const f = faultFromSlab2(
      dWhat.wLat,
      dWhat.wLon,
      dWhat.Mw,
      dWhat.relation,
      grids.data.slab2,
      grids.data.etopo,
    );
    return f ? { fault: f } : { reason: s.noGeom };
  }, [dWhat, grids.data, cover, s]);
  const whatState = useScenario(whatFault.fault ?? null, place, grids.data?.etopo, hRef);
  const [curvePoints, setCurvePoints] = useState(null);
  useEffect(() => {
    setCurvePoints(null);
  }, [place.id, hRef, relation]);
  const benchmarkInfo = nceiEvent
    ? {
        id: nceiEvent.id,
        year: nceiEvent.year,
        month: nceiEvent.month,
        day: nceiEvent.day,
        validity: nceiEvent.eventValidity,
        maxRunupM: nceiEvent.maxWaterHeight,
      }
    : null;
  const hindMatlab = matlabTsunami(
    "hindcast",
    hind?.fault,
    hindState?.result,
    nceiEvent ? nceiEvent.eqMagnitude : usgsEvent?.mag,
    place,
    benchmarkInfo,
    usgsEvent?.id ?? null,
  );
  const whatMatlab = matlabTsunami(
    "what-if",
    whatFault.fault,
    whatState?.result,
    dWhat.Mw,
    place,
    null,
    null,
  );
  useEffect(() => {
    const active = hindMatlab
      ? {
          mode: "hindcast",
          result: hindState.result,
          benchmarkId: benchmarkInfo?.id ?? null,
          matlab: hindMatlab,
        }
      : whatMatlab
        ? { mode: "what-if", result: whatState.result, benchmarkId: null, matlab: whatMatlab }
        : null;
    setTsunamiPanelState({
      placeId: place.id,
      covered,
      hRefM: hRef,
      scenario: active
        ? { mode: active.mode, result: active.result, benchmarkId: active.benchmarkId }
        : null,
      curve: curvePoints,
      matlab: active?.matlab ?? null,
    });
  }); // publishes the exact values shown; cheap map write on each render
  const setGeometry = (g) =>
    setWhat((w) => {
      if (g !== "custom" || !grids.data || wLat == null || wLon == null)
        return { ...w, geometry: g };
      const node = sampleSlab2(grids.data.slab2, wLat, wLon);
      return {
        ...w,
        geometry: g,
        ...(node && w.strike === ""
          ? {
              strike: String(node.strikeDeg),
              dip: String(node.dipDeg),
              rake: "90",
              depth: String(Math.abs(node.depthKm)),
            }
          : {}),
      };
    });

  const nStatus = statusOf(ncei, (d) => !d.events.length);
  const field = "bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8 w-24 font-mono";
  return (
    <section
      className="py-4 space-y-3"
      data-testid="place-section-tsunami"
      data-coverage={covered == null ? "loading" : covered ? "inside" : "outside"}
    >
      {inAccordion ? (
        <h3 className="sr-only">{title}</h3>
      ) : (
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Waves className="size-4 text-m-accent-fg shrink-0" />
          {title}
        </h3>
      )}
      <p className="text-[11px] text-amberx flex gap-1.5" data-testid="tsunami-disclaimer">
        <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
        <span>{s.disclaimer}</span>
      </p>
      <OfficialBulletins lang={lang} />

      <div className="space-y-2" data-testid="tsunami-history" data-state={nStatus}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-medium">{s.history}</h4>
          {ncei.error && (
            <Button
              variant="ghost"
              size="icon"
              onClick={ncei.retry}
              aria-label={s.retry}
              title={s.retry}
              className="text-m-fg"
            >
              <RefreshCw />
            </Button>
          )}
        </div>
        <p className="text-[11px] text-m-fg2" data-testid="tsunami-criteria">
          {s.criteria}
        </p>
        {ncei.error ? (
          <p role="alert" className="text-xs text-m-danger-fg">
            {ERR[lang]?.[ncei.error] ?? ERR.en.UPSTREAM_OUTAGE}
          </p>
        ) : !ncei.data ? (
          <p className="text-xs text-m-fg2">{s.loading}</p>
        ) : (
          <>
            {!benchmarks.length ? (
              <p className="text-xs text-m-fg2" data-testid="tsunami-no-confirmed">
                {s.noConfirmed}
              </p>
            ) : (
              <ol className="text-xs space-y-1 max-h-56 overflow-y-auto">
                {benchmarks.map((e, i) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => setPick({ kind: "ncei", id: e.id })}
                      aria-pressed={selected?.kind === "ncei" && selected.id === e.id}
                      data-testid={`tsunami-rank-${i + 1}`}
                      data-event-id={e.id}
                      className={`w-full text-left grid grid-cols-[auto_minmax(0,1fr)] gap-2 rounded px-1 py-0.5 ${selected?.kind === "ncei" && selected.id === e.id ? "bg-m-selected" : ""}`}
                    >
                      <span className="font-mono text-m-fg">#{i + 1}</span>
                      <span className="min-w-0 break-words">
                        <span className="text-m-fg">
                          {e.year ?? s.noData} · {e.locationName ?? s.noData}
                        </span>
                        <br />
                        <span className="font-mono text-m-fg3">
                          {e.numRunups ?? s.noData} {s.runups} · M{e.eqMagnitude ?? ` ${s.noData}`}{" "}
                          · {s.maxH}{" "}
                          {e.maxWaterHeight != null
                            ? `${fmt(lang, e.maxWaterHeight, 2)} m`
                            : s.noData}{" "}
                          · {s.validity} {e.eventValidity} ({labelValidity(e.eventValidity)})
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {ncei.data.truncated && <p className="text-xs text-amberx">{s.partial}</p>}
            <p className="text-[11px] text-m-fg3 break-words">
              {s.fetched}: {ncei.data.fetchedAt} UTC ·{" "}
              {ncei.data.source && (
                <a
                  href={ncei.data.source}
                  target="_blank"
                  rel="noreferrer"
                  className="text-m-accent-fg"
                >
                  {s.source}
                  <ExternalLink className="inline size-3 ml-0.5" />
                </a>
              )}{" "}
              · {ncei.data.attribution}
            </p>
          </>
        )}
      </div>

      {sidecars.error && (
        <p role="alert" className="text-xs text-m-danger-fg">
          {s.assetError}
        </p>
      )}
      <DartBuoys place={place} lang={lang} />
      {showsNeamthm18(place) ? (
        <Neamthm18 place={place} lang={lang} />
      ) : (
        <NeamOutside lang={lang} />
      )}
      {covered === false && !showsNeamthm18(place) && (
        <p
          className="text-xs text-m-fg2 border-t border-m-line-soft pt-3"
          data-testid="tsunami-outside"
        >
          {s.outside}
        </p>
      )}
      {covered && (
        <>
          <div className="space-y-2 border-t border-m-line-soft pt-3">
            <label className="text-xs text-m-fg2 flex flex-col gap-1">
              {s.pick}
              <select
                value={selected ? `${selected.kind}:${selected.id}` : ""}
                onChange={(e) => {
                  const [kind, ...rest] = e.target.value.split(":");
                  const id = rest.join(":");
                  if (kind) setPick({ kind, id: kind === "ncei" ? Number(id) : id });
                }}
                className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-9 text-xs"
                data-testid="tsunami-pick"
              >
                {!selected && <option value="">—</option>}
                {events?.length > 0 && (
                  <optgroup label={s.pickNcei}>
                    {events.map((e) => (
                      <option key={e.id} value={`ncei:${e.id}`}>
                        {e.year ?? "?"} · {e.locationName ?? e.id} · {s.validity} {e.eventValidity}{" "}
                        ({labelValidity(e.eventValidity)})
                        {benchmarks?.[0]?.id === e.id ? ` · ${s.auto}` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {usgs.data?.events?.length > 0 && (
                  <optgroup label={s.pickUsgs}>
                    {usgs.data.events.map((e) => (
                      <option key={e.id} value={`usgs:${e.id}`}>
                        {e.time.slice(0, 10)} · M{e.mag} · {e.id}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="text-xs text-m-fg2 flex items-center gap-2">
              {s.relation}
              <select
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8 text-xs"
              >
                <option value="blaser">{s.blaser}</option>
                <option value="wells-coppersmith">{s.wells}</option>
              </select>
            </label>
          </div>
          {grids.error ? (
            <p role="alert" className="text-xs text-m-danger-fg">
              {s.assetError}
            </p>
          ) : (
            selected && (
              <div className="space-y-2" data-testid="tsunami-hindcast-block">
                <h4 className="text-xs font-medium">{s.hindcast}</h4>
                <div className="grid min-w-0 gap-3" data-testid="tsunami-hindcast-columns">
                  <div className="min-w-0 space-y-1">
                    <p className="text-[11px] text-m-fg2 uppercase tracking-wide">{s.model}</p>
                    {!grids.data || hind?.pending ? (
                      <p className="text-xs text-m-fg2">{s.loading}</p>
                    ) : hind?.reason ? (
                      <p className="text-xs text-m-fg2" data-testid="tsunami-hindcast-unavailable">
                        {hind.reason}
                      </p>
                    ) : (
                      <>
                        <ModelCard
                          state={hindState}
                          fault={hind?.fault}
                          s={s}
                          lang={lang}
                          testId="tsunami-hindcast"
                        />
                        <MatlabExport
                          input={hindMatlab}
                          place={place}
                          s={s}
                          testId="tsunami-matlab-hindcast"
                        />
                      </>
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-[11px] text-m-fg2 uppercase tracking-wide">{s.observed}</p>
                    <Runups
                      id={selected.kind === "ncei" ? selected.id : null}
                      place={place}
                      s={s}
                      lang={lang}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-m-fg2">{s.compare}</p>
              </div>
            )
          )}

          <div className="space-y-2 border-t border-m-line-soft pt-3" data-testid="tsunami-whatif">
            <h4 className="text-xs font-medium">{s.whatif}</h4>
            <label className="text-xs text-m-fg2 flex items-center gap-2">
              {s.mw}
              <input
                type="range"
                min="6"
                max="9"
                step="0.1"
                value={what.Mw}
                onChange={(e) => setWhat((w) => ({ ...w, Mw: Number(e.target.value) }))}
                className="flex-1 accent-[#00f0ff]"
                aria-label={s.mw}
              />
              <span className="font-mono text-m-fg w-8">{what.Mw.toFixed(1)}</span>
            </label>
            <div className="flex flex-wrap gap-2 text-xs text-m-fg2">
              <label className="flex flex-col gap-0.5">
                {s.lat}
                <input
                  className={field}
                  inputMode="decimal"
                  value={what.lat === "" && wLat != null ? String(wLat) : what.lat}
                  onChange={(e) => setWhat((w) => ({ ...w, lat: e.target.value }))}
                />
              </label>
              <label className="flex flex-col gap-0.5">
                {s.lon}
                <input
                  className={field}
                  inputMode="decimal"
                  value={what.lon === "" && wLon != null ? String(wLon) : what.lon}
                  onChange={(e) => setWhat((w) => ({ ...w, lon: e.target.value }))}
                />
              </label>
              <label className="flex flex-col gap-0.5">
                {s.geometry}
                <select
                  value={what.geometry}
                  onChange={(e) => setGeometry(e.target.value)}
                  className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
                >
                  <option value="slab2">{s.slabGeom}</option>
                  <option value="custom">{s.custom}</option>
                </select>
              </label>
            </div>
            {what.geometry === "custom" && (
              <div className="flex flex-wrap gap-2 text-xs text-m-fg2">
                {[
                  ["strike", s.strike],
                  ["dip", s.dip],
                  ["rake", s.rake],
                  ["depth", s.depthIn],
                ].map(([k, label]) => (
                  <label key={k} className="flex flex-col gap-0.5">
                    {label}
                    <input
                      className={field}
                      inputMode="decimal"
                      value={what[k]}
                      onChange={(e) => setWhat((w) => ({ ...w, [k]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            )}
            <p className="text-[11px] text-m-fg3">{s.posHint}</p>
            {whatFault.reason ? (
              <p className="text-xs text-m-fg2">{whatFault.reason}</p>
            ) : (
              <>
                <ModelCard
                  state={whatState}
                  fault={whatFault.fault}
                  s={s}
                  lang={lang}
                  testId="tsunami-whatif-result"
                />
                <MatlabExport
                  input={whatMatlab}
                  place={place}
                  s={s}
                  testId="tsunami-matlab-whatif"
                />
              </>
            )}
          </div>

          <Curve
            box={box}
            place={place}
            usgs={usgs}
            nceiEvents={events}
            relation={relation}
            hRef={hRef}
            setHRef={setHRef}
            s={s}
            lang={lang}
            onResult={setCurvePoints}
          />
          {usgs.error && (
            <p role="alert" className="text-xs text-m-danger-fg">
              USGS ComCat: {ERR[lang]?.[usgs.error] ?? ERR.en.UPSTREAM_OUTAGE}{" "}
              <Button
                variant="ghost"
                size="sm"
                onClick={usgs.retry}
                className="text-m-fg text-xs h-7"
              >
                <RefreshCw />
                {s.retry}
              </Button>
            </p>
          )}
          <p className="text-[11px] text-m-fg3">{s.sources}</p>
        </>
      )}
    </section>
  );
}
