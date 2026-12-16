import { Children, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  Globe2,
  MapPin,
  RefreshCw,
  X,
  Anchor,
  Shield,
  Waves,
  AlertTriangle,
  Search,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PRESETS } from "@/lib/places";
import api from "../api";
import { SourceLine } from "../lib/SourceLine";
import { noticeIfStillWaiting, relayErrorCode, useSource } from "../lib/sourceLoad";
import { sourceErrorText } from "../lib/sourceErrorText";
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
import ClearanceSection, { ClearanceLedgerSync } from "./ClearanceSection";
import { ClimatologyLedgerSync, DepthLedgerSync } from "./sectionLedger";
import { MarinaDetails, OfficeDetails } from "./CertifiedFields";
import {
  PLACE_STRINGS,
  featuredPorts,
  placeCoordsLabel,
  isUnnamed,
  placeTitle,
  placeTypeLabel,
  isOfficialPortCard,
  portsSearchEmptyMessage,
  snapshotDetails,
  snapshotSummary,
  snapshotTooltip,
} from "./placeShellShared";
import { LFP_COLORS } from "./map/constants";
import { mpaCardFields } from "../../lib/bi-bridges";
import { mpaCardCopy } from "../i18n/mpaCard";
import { foldSearchText, portSearchHaystack } from "../lib/searchText";
import JourneyRelevanceBar from "./JourneyRelevanceBar";
import { climatologyLedgerFacts } from "@/lib/section-ledger";
import { journeyRelevanceCopy } from "../i18n/ops/journey-relevance";
import { rankForJourneyContext } from "../lib/journeyRelevance";

const CoastalHypoxia = lazy(() => import("./CoastalHypoxia"));
const SedimentBudget = lazy(() => import("./SedimentBudget"));
import { DEFAULT_OPS_VIEW, OPS_VIEWS, VISIBLE_OPS_VIEWS } from "../registry/opsViews";
import { orderedScienceModules } from "../registry/scienceModules";
import { NASA_IMERG_FACT_ID, NASA_IMERG_MODULE_ID } from "@/lib/eo-coastal";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import StoryModeView from "./ops/StoryModeView";
import ShoreWatchroom from "./ops/ShoreWatchroom";

const MarineHeatwave = lazy(() => import("./landfall/MarineHeatwave.jsx"));
import { usePlaceModuleCsvScope } from "@/lib/place-module-csv";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { sargassumCopy } from "../i18n/landfall/sargassum";

const SargassumDrift = lazy(() => import("./SargassumDrift"));

const SaltIntrusion = lazy(() => import("./SaltIntrusion"));
const ExpeditionLeadView = lazy(() => import("./ops/ExpeditionLeadView"));
import { plumeStrings } from "../i18n/landfall/plumes";
import { formatDegrees } from "../lib/formatDegrees";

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

const icons = { port: Anchor, marina: MapPin, mpa: Shield };
const ESCALE_CARD = 132;
const ESCALE_GAP = 8;
const ESCALE_STEP = ESCALE_CARD + ESCALE_GAP;

function signedOffset(index, center, count) {
  let delta = (index - center) % count;
  if (delta > count / 2) delta -= count;
  if (delta < -count / 2) delta += count;
  return delta;
}

function useFlagMedia(query) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(query);
    const apply = () => setOn(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [query]);
  return on;
}

export function PresetBar({ shell, lang, t, stops = [], onWorld, onStop }) {
  const s = PLACE_STRINGS[lang];
  const chip = (active) =>
    `bi-chip shrink-0 h-7 w-[132px] justify-center overflow-hidden border border-m-line px-2 text-xs leading-7 ${active ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:text-m-fg hover:bg-m-raised"}`;
  const worldActive = shell.preset === "world" && !shell.stopId;
  const narrow = useFlagMedia("(max-width: 767px)");
  const mid = useFlagMedia("(max-width: 1199px)");
  const visible = narrow ? 3 : mid ? 5 : 7;
  const [center, setCenter] = useState(0);
  // Choosing a stop card holds the carousel on it; the arrows only browse.
  const [held, setHeld] = useState(false);
  const stopsRef = useRef(stops);
  stopsRef.current = stops;
  const stopKey = stops.map((stop) => stop.id).join("|");
  useEffect(() => {
    const index = stopsRef.current.findIndex((stop) => stop.id === shell.stopId);
    if (index >= 0) setCenter(index);
  }, [shell.stopId, stopKey]);
  const count = stops.length;
  const trackWidth = visible * ESCALE_CARD + Math.max(0, visible - 1) * ESCALE_GAP;
  const step = (direction) => {
    if (!count) return;
    setCenter((index) => (index + direction + count) % count);
  };
  return (
    <div
      className="bi-preset-bar flex shrink-0 items-center gap-1.5 border-b border-m-line bg-m-shell px-4 py-1 font-ui"
      role="group"
      aria-label={t?.("routeLayer")}
    >
      <Button
        variant="ghost"
        aria-pressed={worldActive}
        onClick={onWorld ?? (() => shell.choosePreset("world"))}
        className={`bi-chip shrink-0 h-7 whitespace-nowrap px-2 text-xs ${worldActive ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:text-m-fg hover:bg-m-raised"}`}
      >
        <Globe2 className="size-4" aria-hidden="true" />
        {PRESETS.world[lang]}
      </Button>
      <div className="bi-escale-carousel flex min-w-0 flex-1 items-center justify-center gap-1.5">
        <button
          type="button"
          className="nav-icon-btn shrink-0"
          aria-label={t?.("routePrevStop") ?? "Previous stop"}
          onClick={() => step(-1)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <div className="bi-escale-track" style={{ width: trackWidth }}>
          {stops.map((stop, index) => {
            const active = shell.stopId === stop.id;
            const offset = count ? signedOffset(index, center, count) : 0;
            return (
              <Button
                key={stop.id}
                variant="ghost"
                aria-pressed={active}
                onClick={() => {
                  setHeld(true);
                  setCenter(index);
                  onStop(stop.id);
                }}
                className={`bi-escale-card absolute top-0 left-1/2 ${chip(active)}`}
                style={{ transform: `translateX(calc(-50% + ${offset * ESCALE_STEP}px))` }}
                title={stop.fullName}
              >
                <span className="block truncate">{stop.name}</span>
              </Button>
            );
          })}
          <div className="bi-escale-window" aria-hidden="true" />
        </div>
        <button
          type="button"
          className="nav-icon-btn shrink-0"
          aria-label={t?.("routeNextStop") ?? "Next stop"}
          onClick={() => step(1)}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>
      {shell.placeError && (
        <span
          role="alert"
          className="inline-flex shrink-0 items-center gap-1.5 text-xs text-m-danger-fg"
        >
          {s.unavailable}
          <Button
            variant="ghost"
            size="icon"
            onClick={shell.retry}
            aria-label={s.retry}
            title={s.retry}
          >
            <RefreshCw />
          </Button>
        </span>
      )}
    </div>
  );
}

export function PlaceSnapshotNotice({ snapshot, lang, onRetry }) {
  if (!snapshot || (!snapshot.truncated && snapshot.storageScope !== "bundled")) return null;
  const s = PLACE_STRINGS[lang];
  return (
    <div className="mb-2 flex items-center gap-2 text-xs text-m-fg3">
      <span title={snapshotTooltip(snapshot, s)}>{snapshotSummary(snapshot, s)}</span>
      {snapshot.storageScope === "bundled" && !snapshot.liveLoading && onRetry && (
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          onClick={onRetry}
          aria-label={s.retry}
          title={s.retry}
        >
          <RefreshCw />
        </Button>
      )}
    </div>
  );
}
const byName = (lang) => (a, b) =>
  String(a.properties.name ?? "").localeCompare(String(b.properties.name ?? ""), lang, {
    sensitivity: "base",
  });
export function PortPlaceList({ data, status, onSelect, onRetry, lang, selectedId = null }) {
  const [query, setQuery] = useState("");
  const s = PLACE_STRINGS[lang];
  const ports = useMemo(() => [...data.features].sort(byName(lang)), [data.features, lang]);
  const featured = useMemo(() => featuredPorts(data.features), [data.features]);
  const needle = foldSearchText(query).trim();
  const matched = useMemo(() => {
    if (!needle) return ports;
    return ports.filter((feature) => foldSearchText(portSearchHaystack(feature)).includes(needle));
  }, [ports, needle]);
  return (
    <aside className="w-[360px] max-w-full flex flex-col min-h-0 border-r border-m-line bg-m-shell text-m-fg font-ui">
      <div className="px-4 pt-4 pb-3 border-b border-m-line">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h2 className="text-[15px] leading-5 font-medium">{s.ports}</h2>
          {status === "ok" && (
            <span
              className="text-[12px] leading-4 text-m-fg3 tabular-nums"
              data-testid="ports-count"
            >
              {s.portsCount.replace(
                "{n}",
                ports.length.toLocaleString(lang === "fr" ? "fr-FR" : "en-GB"),
              )}
            </span>
          )}
        </div>
        <p
          className="mb-2 text-[13px] leading-5 text-m-fg2 [text-wrap:balance]"
          data-testid="ports-tagline"
        >
          {s.portsTagline}
        </p>
        {status === "ok" && featured.length > 0 && (
          <p className="mb-3 flex flex-wrap items-baseline gap-x-2 text-[12px] leading-4 text-m-fg3">
            <span>{s.startHere}</span>
            {featured.map(({ label, feature }, i) => (
              <span key={label} className="inline-flex items-baseline gap-x-2">
                {i > 0 && <span aria-hidden="true">·</span>}
                <button
                  type="button"
                  onClick={() => onSelect(feature)}
                  className="font-medium text-m-fg underline underline-offset-2 decoration-m-fg3 hover:decoration-current rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
                >
                  {label}
                </button>
              </span>
            ))}
          </p>
        )}
        <PlaceSnapshotNotice snapshot={data.snapshot} lang={lang} onRetry={onRetry} />
        <div className="relative">
          <Search
            size={14}
            strokeWidth={1.75}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-m-fg3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            data-testid="ports-search-input"
            className="m-field !pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={s.search}
            placeholder={s.search}
          />
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {status !== "ok" && (
          <div className="p-4 text-sm text-m-fg2">
            {s[status]}
            {status === "error" && (
              <Button variant="ghost" onClick={onRetry} className="text-m-fg">
                {s.retry}
              </Button>
            )}
          </div>
        )}
        {status === "ok" && needle && matched.length === 0 && (
          <div
            className="p-6 text-center text-[13px] leading-[18px] text-m-fg3"
            data-testid="ports-search-empty"
            role="status"
          >
            <p>{portsSearchEmptyMessage(data.snapshot, s)}</p>
            <button
              type="button"
              data-testid="ports-search-clear"
              onClick={() => setQuery("")}
              className="mt-3 min-h-7 px-2 text-[12px] leading-4 border border-m-line rounded-md text-m-fg2 hover:text-m-fg hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
            >
              {s.portsSearchClear}
            </button>
          </div>
        )}
        {matched.map((f) => (
          <Button
            variant="ghost"
            key={f.properties.id}
            onClick={() => onSelect(f)}
            aria-current={String(selectedId) === String(f.properties.id) ? "true" : undefined}
            className={`w-full h-auto min-h-11 justify-start gap-3 rounded-none border-b border-m-line-soft whitespace-normal text-left px-4 py-3 text-[13px] font-medium hover:bg-m-raised hover:text-m-fg focus-visible:bg-m-raised ${String(selectedId) === String(f.properties.id) ? "bg-m-selected text-m-fg shadow-[inset_2px_0_0_rgb(var(--m-accent))]" : "text-m-fg"}`}
          >
            <Anchor className="text-amberx size-4" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block">{f.properties.name}</span>
              {(f.properties.city || f.properties.zone_name) && (
                <span className="block text-[12px] font-normal text-m-fg3">
                  {[f.properties.city, f.properties.zone_name].filter(Boolean).join(", ")}
                </span>
              )}
            </span>
          </Button>
        ))}
      </div>
    </aside>
  );
}
function useContextRow(endpoint, place, month, revision, enabled = true) {
  const args = useRef({ endpoint, place, month });
  args.current = { endpoint, place, month };
  const key = enabled
    ? [endpoint, place.id, place.lat, place.lon, month ?? "", revision].join("|")
    : null;
  const [state, retry] = useSource(key, (signal, show) => {
    const { endpoint: path, place: here, month: selectedMonth } = args.current;
    let settled = false;
    const stopNotice = noticeIfStillWaiting(signal, () => {
      if (!settled) show({ status: "error", data: null, error: "TIMEOUT" });
    });
    api
      .get(path, {
        params: {
          lat: here.lat,
          lon: here.lon,
          ...(path.includes("climatology") ? { month: selectedMonth } : {}),
        },
        signal,
      })
      .then(({ data }) => {
        if (signal.aborted) return;
        settled = true;
        show({ status: "ok", data });
      })
      .catch((error) => {
        if (signal.aborted) return;
        settled = true;
        show({ status: "error", data: null, error: relayErrorCode(error) });
      })
      .finally(stopNotice);
  });
  return { ...state, retry };
}

export function OpsViewShell({ viewId, lang }) {
  const def = OPS_VIEWS.find((v) => v.id === viewId) ?? OPS_VIEWS[0];
  const copy = sargassumCopy(lang);
  const operational = viewId === "captain" || viewId === "expedition";
  return (
    <div
      className="rounded-md border border-m-line bg-m-raised/30 p-4 space-y-2"
      data-testid={`ops-view-${viewId}`}
    >
      {operational && <NotForNavigationBanner lang={lang} emphasis />}
      <h3 className="text-sm font-medium">{lang === "fr" ? def.shellTitleFr : def.shellTitleEn}</h3>
      {operational && (
        <p data-testid={`ops-demo-vessel-${viewId}`} className="text-xs text-m-fg2">
          {copy.vesselPresetCaption} {lang === "fr" ? DEMO_VESSEL_LABEL.fr : DEMO_VESSEL_LABEL.en}
        </p>
      )}
      <p className="text-xs text-m-fg2 leading-5">
        {lang === "fr" ? def.shellBodyFr : def.shellBodyEn}
      </p>
    </div>
  );
}

export function PlaceViewToggle({ lang, view, onView }) {
  const s = PLACE_STRINGS[lang];
  return (
    <div
      className="place-view-toggle min-w-0 px-4 py-2 border-b border-m-line bg-m-shell"
      data-testid="place-view-toggle"
    >
      <div className="place-view-tabs" role="tablist" aria-label={s.placeView}>
        {VISIBLE_OPS_VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            data-testid={`place-view-${v.id}`}
            className={`px-2 font-medium rounded-md transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-m-accent ${view === v.id ? "bg-m-selected text-m-fg" : "text-m-fg2 hover:bg-m-raised hover:text-m-fg"}`}
            onClick={() => onView(v.id)}
          >
            {lang === "fr" ? v.labelFr : v.labelEn}
          </button>
        ))}
      </div>
    </div>
  );
}

const EO_REASONS = {
  credentials_not_configured: ["Server credentials are missing.", "Identifiants serveur absents."],
  upstream_auth_failed: [
    "Provider authentication failed.",
    "Échec de l’authentification auprès du fournisseur.",
  ],
  upstream_error: ["Provider data unavailable.", "Données du fournisseur indisponibles."],
  no_scene: ["No recent Sentinel-2 scene.", "Aucune scène Sentinel-2 récente."],
  cloud_cover: [
    "Less than 20% clear-water pixels. Optical statistics withheld.",
    "Moins de 20 % de pixels d’eau claire. Statistiques optiques masquées.",
  ],
};

function SatelliteProvenance({ cdse, nasa, lang }) {
  const fr = lang === "fr";
  const optical = cdse.data?.sentinel2Optical;
  const sar = cdse.data?.sentinel1Sar;
  const imerg = nasa.data?.powerAndPrecip;
  const format = new Intl.NumberFormat(fr ? "fr" : "en", { maximumFractionDigits: 4 });
  const providerStatus = (state) => {
    const reason = EO_REASONS[state.data?.reason];
    if (reason) return reason[fr ? 1 : 0];
    if (state.status === "loading") return PLACE_STRINGS[lang].loading;
    if (!state.data || state.data.status === "unavailable") return PLACE_STRINGS[lang].unavailable;
    return fr ? "Données en direct" : "Live data";
  };
  const indices = [
    ["NDTI P50", optical?.ndtiP50],
    ["NDCI P50", optical?.ndciP50],
    ["FAI P90", optical?.faiP90],
  ].filter(([, value]) => Number.isFinite(value));
  return (
    <AccordionSection
      id="science-satellite-eo"
      title={
        fr
          ? "Satellites et observation de la Terre (Copernicus + NASA)"
          : "Satellite & Multi-Agency EO (Copernicus + NASA)"
      }
      lang={lang}
      sourceBadge="CDSE / EOSDIS"
    >
      <div className="text-xs text-m-fg2 space-y-2 pt-2">
        {cdse.status === "ok" ? (
          <p>
            <strong>Copernicus CDSE</strong> · {providerStatus(cdse)}
          </p>
        ) : (
          <div className="space-y-1">
            <p>
              <strong>Copernicus CDSE</strong>
            </p>
            <SourceLine
              text={
                cdse.status === "error"
                  ? sourceErrorText(cdse.error || "TIMEOUT", lang)
                  : PLACE_STRINGS[lang].loading
              }
              retryLabel={PLACE_STRINGS[lang].retry}
              onRetry={cdse.status === "error" ? cdse.retry : undefined}
              testId="cdse-status"
            />
          </div>
        )}
        {optical?.sceneId && (
          <p className="break-words">
            Sentinel-2 · {optical.sceneId} · {optical.observedAtUtc}
          </p>
        )}
        {Number.isFinite(optical?.validWaterFraction) && (
          <p>
            {fr ? "Pixels d’eau claire" : "Clear-water pixels"} ·{" "}
            {format.format(optical.validWaterFraction * 100)} %
          </p>
        )}
        {indices.length > 0 && (
          <p>{indices.map(([label, value]) => `${label} ${format.format(value)}`).join(" · ")}</p>
        )}
        {sar?.sceneId && (
          <p className="break-words">
            Sentinel-1 ·{" "}
            {[sar.sceneId, sar.observedAtUtc, sar.polarization].filter(Boolean).join(" · ")}
          </p>
        )}
        {nasa.status === "ok" ? (
          <p>
            <strong>NASA EOSDIS</strong> · {providerStatus(nasa)}
          </p>
        ) : (
          <div className="space-y-1">
            <p>
              <strong>NASA EOSDIS</strong>
            </p>
            <SourceLine
              text={
                nasa.status === "error"
                  ? sourceErrorText(nasa.error || "TIMEOUT", lang)
                  : PLACE_STRINGS[lang].loading
              }
              retryLabel={PLACE_STRINGS[lang].retry}
              onRetry={nasa.status === "error" ? nasa.retry : undefined}
              testId="nasa-status"
            />
          </div>
        )}
        {nasa.data && nasa.data.status !== "unavailable" && (
          <p>
            {Number.isFinite(imerg?.precip24hMm)
              ? `GPM IMERG · ${format.format(imerg.precip24hMm)} mm / 24 h · ${imerg.observedDateUtc}`
              : fr
                ? "Précipitations IMERG indisponibles"
                : "IMERG precipitation unavailable"}
          </p>
        )}
        {nasa.data?.cmrGranules?.length > 0 && (
          <ul className="list-disc pl-4">
            {nasa.data.cmrGranules.map((granule, index) => (
              <li className="break-words" key={`${granule.granuleId}-${index}`}>
                {granule.family} · {granule.daac} · {granule.timeStartUtc}
              </li>
            ))}
          </ul>
        )}
      </div>
    </AccordionSection>
  );
}

const MPA_FIELD_KEYS = ["lfp", "designation", "managing_authority", "sourceUrl", "source_url"];

function mpaRecord(place, placeProps) {
  const record =
    placeProps && typeof placeProps === "object" && !Array.isArray(placeProps)
      ? { ...placeProps }
      : {};
  for (const key of MPA_FIELD_KEYS) {
    if (place?.[key] !== undefined) record[key] = place[key];
  }
  return record;
}

function MpaCardFacts({ place, placeProps, lang, t }) {
  const fields = mpaCardFields(mpaRecord(place, placeProps));
  const copy = mpaCardCopy(lang);
  const level = fields.lfp;
  const color = level === null ? undefined : LFP_COLORS[level];
  return (
    <div className="mt-2 space-y-1 text-[12px] leading-4" data-testid="mpa-card-facts">
      {level === null ? (
        <p data-testid="mpa-card-level" className="text-m-fg2">
          {copy.levelMissing}
        </p>
      ) : (
        <p data-testid="mpa-card-level" className="flex items-center gap-1.5" style={{ color }}>
          <span
            className="inline-block w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ background: color }}
            data-testid="mpa-card-level-swatch"
            aria-hidden="true"
          />
          <span>
            {t("ampLfpOf").replace("{n}", String(level))}
            {" · "}
            {t(`lfp${level}`)}
          </span>
        </p>
      )}
      <p
        data-testid="mpa-card-designation"
        className={`break-words ${fields.designation ? "text-m-fg" : "text-m-fg2"}`}
      >
        {fields.designation
          ? `${copy.designation} · ${fields.designation}`
          : copy.designationMissing}
      </p>
      <p
        data-testid="mpa-card-authority"
        className={`break-words ${fields.managing_authority ? "text-m-fg" : "text-m-fg2"}`}
      >
        {fields.managing_authority
          ? `${copy.authority} · ${fields.managing_authority}`
          : copy.authorityMissing}
      </p>
      <p data-testid="mpa-card-source" className="text-m-fg">
        {fields.sourceUrl ? (
          <>
            {copy.source}
            {" · "}
            <a
              href={fields.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="underline text-m-accent-fg"
              data-testid="mpa-source-link"
            >
              {copy.sourceName}
            </a>
          </>
        ) : (
          <span className="text-m-fg2">{copy.sourceMissing}</span>
        )}
      </p>
      <p data-testid="mpa-card-disclaimer" className="text-m-fg2">
        {t("mpaDisclaimer")}
      </p>
    </div>
  );
}

const JOURNEY_MODE_KEY = "bi:journey-relevance-mode";

function readJourneyMode() {
  try {
    return globalThis.localStorage?.getItem(JOURNEY_MODE_KEY) === "all" ? "all" : "smart";
  } catch {
    return "smart";
  }
}

function JourneyScienceModules({ mode, lang, children }) {
  const sections = Children.toArray(children);
  if (mode === "all") return sections;

  const coordsIndex = sections.findIndex((section) => section.props.rankingEntry?.id === "coords");
  const exportsIndex = sections.findIndex(
    (section) => section.props.rankingEntry?.id === "exports",
  );
  const visible = [];
  const outside = [];
  const unranked = [];
  for (const section of sections.slice(coordsIndex + 1, exportsIndex)) {
    const rank = section.props.rankingEntry;
    if (!rank) unranked.push(section);
    else if (rank.tier === "out_of_domain") outside.push(section);
    else visible.push(section);
  }
  if (coordsIndex < 0 || exportsIndex < 0) return sections;
  visible.sort((a, b) => {
    const first = a.props.rankingEntry;
    const second = b.props.rankingEntry;
    // Coverage, regime and view only. A live signal must not move a section.
    return (
      second.domainFactor - first.domainFactor ||
      second.regimePoints - first.regimePoints ||
      second.rolePoints - first.rolePoints ||
      String(first.id).localeCompare(String(second.id))
    );
  });

  return [
    ...sections.slice(0, coordsIndex + 1),
    ...visible,
    outside.length > 0 && (
      <details
        key="outside"
        className="rounded-md border border-m-line p-2"
        data-testid="journey-out-of-coverage"
      >
        <summary className="cursor-pointer px-1 py-2 text-sm text-m-fg2">
          {journeyRelevanceCopy(lang).bar.outsideModules} ({outside.length})
        </summary>
        <div className="space-y-3 pt-2">{outside}</div>
      </details>
    ),
    ...unranked,
    ...sections.slice(exportsIndex),
  ];
}

function PlaceCardBody({
  place,
  placeProps = null,
  preset,
  lang,
  t,
  onClose,
  month,
  onMonth,
  routeGeoJson,
}) {
  const s = PLACE_STRINGS[lang];
  const [opsView, setOpsView] = useState(DEFAULT_OPS_VIEW);
  const [revisions, setRevisions] = useState({ depth: 0, climate: 0 });
  const depth = useContextRow("/depth", place, month, revisions.depth);
  const depthUnavailableHere =
    depth.status === "ok" &&
    (depth.data?.reason === "outside_europe_coverage" || depth.data?.reason === "no_emodnet_data");
  const depthOnLand = depth.status === "ok" && depth.data?.on_land === true;
  const outsideEurope = depthUnavailableHere;
  const cmems = useContextRow(
    "/cmems-point",
    place,
    null,
    revisions.depth,
    outsideEurope && opsView === "science",
  );
  const sdb =
    cmems.data?.status === "ok" && cmems.data.lat === place.lat && cmems.data.lon === place.lon
      ? cmems.data.sdb100m
      : null;
  const climate = useContextRow("/climatology/point", place, month, revisions.climate);
  const cdse = useContextRow("/cdse-summary", place, null, 0);
  const nasa = useContextRow("/nasa-summary", place, null, 0);
  const { upsertFact, removeFact } = useLandfallLedger();
  useEffect(() => {
    const data = nasa.data;
    const rain = data?.powerAndPrecip;
    if (
      data?.provenanceMode !== "live" ||
      rain?.kind !== "measured" ||
      rain.precipSource !== "GPM_IMERG_DAILY" ||
      !Number.isFinite(rain.precip24hMm) ||
      rain.precip24hMm < 0 ||
      !rain.observedDateUtc
    )
      return;
    upsertFact({
      moduleId: NASA_IMERG_MODULE_ID,
      factId: NASA_IMERG_FACT_ID,
      labelEn: "NASA GPM IMERG 24 h precipitation",
      labelFr: "Précipitations sur 24 h NASA GPM IMERG",
      value: rain.precip24hMm,
      unit: "mm",
      kind: "measured",
      timestampUtc: `${rain.observedDateUtc}T00:00:00Z`,
      source: {
        id: "nasa-imerg",
        labelEn: "NASA GES DISC GPM IMERG Early Daily",
        labelFr: "NASA GES DISC GPM IMERG Early Daily",
        url: "https://disc.gsfc.nasa.gov/datasets/GPM_3IMERGDE_07/summary",
      },
      licence: "US-PD",
      caveatEn: "Satellite-derived gridded precipitation estimate at 0.1°, over a UTC day.",
      caveatFr:
        "Estimation de précipitations par satellite sur une maille de 0,1° et sur une journée UTC.",
    });
    return () => removeFact(NASA_IMERG_FACT_ID);
  }, [nasa.data, removeFact, upsertFact]);
  const Icon = icons[place.type] ?? MapPin;
  const scienceModules = orderedScienceModules();
  const moduleOpen = (id) => scienceModules.find((m) => m.id === id)?.defaultOpen !== false;
  const [journeyMode, setJourneyMode] = useState(readJourneyMode);
  function chooseJourneyMode(next) {
    setJourneyMode(next);
    try {
      globalThis.localStorage?.setItem(JOURNEY_MODE_KEY, next);
    } catch {
      // Keep the selection for this card when storage is unavailable.
    }
  }

  // Journey relevance ranking for the current place and view
  const journeyRanking = useMemo(() => {
    const depthSignal =
      depth.status === "ok"
        ? depth.data?.on_land === false && Number.isFinite(depth.data?.depth_m)
          ? "measured"
          : "empty"
        : depth.status === "error"
          ? "unavailable"
          : "pending";
    const climateFacts = climatologyLedgerFacts(climate.status, climate.data);
    const climateSignal = climateFacts?.some(
      (fact) => fact.kind === "measured" && fact.source.id === "copernicus-marine",
    )
      ? "measured"
      : climate.status === "ok"
        ? "empty"
        : climate.status === "error"
          ? "unavailable"
          : "pending";
    const signalStates = {
      depth: depthSignal,
      "emodnet-bathy": depthSignal,
      climatology: climateSignal,
      "copernicus-cmems-cdse": climateSignal,
    };
    return rankForJourneyContext({
      lat: place.lat,
      lon: place.lon,
      stopId: place.stopId,
      placeType: place.type,
      month,
      opsView,
      signalStates,
      routeGeoJson,
    });
  }, [
    place.lat,
    place.lon,
    place.stopId,
    place.type,
    month,
    opsView,
    depth.status,
    depth.data,
    climate.status,
    climate.data,
    routeGeoJson,
  ]);

  const moduleRankingMap = useMemo(() => {
    const map = new Map();
    journeyRanking?.modules.forEach((m) => map.set(m.id, m));
    return map;
  }, [journeyRanking]);

  return (
    <aside
      className="bi-place-card bg-m-shell text-m-fg border-l border-m-line font-ui"
      aria-label={placeTitle(place, s)}
      data-testid="place-card"
    >
      <DepthLedgerSync
        depthStatus={depth.status}
        depth={depth.data}
        placeLat={place.lat}
        placeLon={place.lon}
        cmemsRequested={outsideEurope}
        cmemsStatus={outsideEurope ? cmems.status : "idle"}
        cmems={cmems.data}
      />
      <ClimatologyLedgerSync status={climate.status} point={climate.data} />
      {isOfficialPortCard(place) && opsView !== "science" ? (
        <ClearanceLedgerSync props={placeProps} />
      ) : null}
      <div className="bi-sheet-handle" aria-hidden="true" />
      <header className="p-4 border-b border-m-line flex items-start gap-3">
        <Icon className="size-5 text-m-accent-fg mt-1 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] leading-4 text-m-fg3 mb-1">
            {placeTypeLabel(place, s)} · {PRESETS[preset][lang]}
          </p>
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.01em] break-words">
            {placeTitle(place, s)}
          </h2>
          {isUnnamed(place) && (
            <p className="text-[11px] text-m-fg3 font-mono mt-0.5" data-testid="place-source-id">
              {place.name}
            </p>
          )}
          {place.type === "mpa" ? (
            <MpaCardFacts place={place} placeProps={placeProps} lang={lang} t={t} />
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={s.close}
          title={s.close}
          className="text-m-fg shrink-0"
        >
          <X />
        </Button>
      </header>
      <PlaceViewToggle lang={lang} view={opsView} onView={setOpsView} />
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {opsView === "science" ? (
          <JourneyScienceModules mode={journeyMode} lang={lang}>
            {journeyRanking ? (
              <JourneyRelevanceBar
                ranking={journeyRanking}
                mode={journeyMode}
                lang={lang}
                onModeChange={chooseJourneyMode}
              />
            ) : null}
            {isOfficialPortCard(place) && <ClearanceSection props={placeProps} lang={lang} />}
            {place.bridgeKind === "capitainerie" ? (
              <OfficeDetails properties={placeProps} lang={lang} showContact />
            ) : (
              place.type === "marina" && <MarinaDetails properties={placeProps} lang={lang} />
            )}
            <AccordionSection
              id="science-coords"
              title={
                scienceModules.find((m) => m.id === "coords")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("coords")}
              testId="accordion-coords"
              rankingEntry={moduleRankingMap.get("coords")}
            >
              <div className="text-xs space-y-2 text-m-fg2 pt-2">
                <p>
                  {placeCoordsLabel(place, s)}
                  <br />
                  <span className="tabular-nums text-m-fg" data-testid="place-exact">
                    {formatDegrees(place.lat)}°, {formatDegrees(place.lon)}°
                  </span>
                </p>
                {climate.data?.relay && (
                  <p>
                    {s.sampled}
                    <br />
                    <span className="tabular-nums text-m-fg" data-testid="place-sampled">
                      {formatDegrees(climate.data.relay.sampled.lat)}°,{" "}
                      {formatDegrees(climate.data.relay.sampled.lon)}°
                    </span>
                  </p>
                )}
              </div>
            </AccordionSection>
            {(depth.status !== "ok" ||
              depth.data?.on_land === false ||
              depthUnavailableHere ||
              depthOnLand) && (
              <AccordionSection
                id="science-depth"
                title={
                  scienceModules.find((m) => m.id === "depth")?.[
                    lang === "fr" ? "titleFr" : "titleEn"
                  ]
                }
                lang={lang}
                defaultOpen={moduleOpen("depth")}
                sourceBadge="EMODnet"
                testId="accordion-depth"
                rankingEntry={moduleRankingMap.get("depth")}
              >
                <section className="text-xs space-y-1 pt-2" data-testid="place-depth">
                  {depth.data?.reason === "outside_europe_coverage" ? (
                    <p className="text-m-fg" data-testid="place-depth-outside">
                      {t("marinasDepthOutside")}
                    </p>
                  ) : depth.data?.reason === "no_emodnet_data" ? (
                    <p className="text-m-fg" data-testid="place-depth-nodata">
                      {t("marinasDepthNoData")}
                    </p>
                  ) : depthOnLand ? (
                    <p className="text-m-fg" data-testid="place-depth-onland">
                      {t("marinasDepthOnLand")}
                    </p>
                  ) : (
                    <p className="font-medium flex justify-between gap-2">
                      {t("marinasApproachDepth")} · EMODnet{" "}
                      <span className="font-mono">
                        {depth.status === "ok"
                          ? depth.data.depth_m != null &&
                            Number.isFinite(Number(depth.data.depth_m))
                            ? `≈ ${Number(depth.data.depth_m).toFixed(1)} m`
                            : s["no-data"]
                          : s[depth.status]}
                      </span>
                    </p>
                  )}
                  <p className="text-m-fg2">{t("marinasDepthCaveat")}</p>
                  {outsideEurope &&
                    sdb?.notForNavigation &&
                    Number.isFinite(sdb.depthMslMeters) && (
                      <div
                        className="space-y-1 border-t border-m-line pt-2"
                        data-testid="place-depth-sdb"
                      >
                        <p className="font-medium">
                          {lang === "fr"
                            ? "Profondeur indicative (niveau moyen de la mer)"
                            : "Indicative depth (mean sea level)"}
                          {" · "}
                          <span className="font-mono">
                            {sdb.depthMslMeters.toFixed(2)} m
                            {Number.isFinite(sdb.uncertaintyMeters) &&
                              ` ± ${sdb.uncertaintyMeters.toFixed(2)} m`}
                          </span>
                        </p>
                        {sdb.inversionMethod && <p>{sdb.inversionMethod}</p>}
                        <p className="font-medium">
                          {lang === "fr"
                            ? "Bathymétrie côtière dérivée de données satellitaires (100 m) — Ne pas utiliser pour la navigation"
                            : "Satellite-derived coastal bathymetry (100 m) — Not for navigation"}
                        </p>
                      </div>
                    )}
                  {depth.status === "error" && (
                    <Button
                      variant="ghost"
                      onClick={() => setRevisions((p) => ({ ...p, depth: p.depth + 1 }))}
                      className="text-m-fg text-xs"
                    >
                      <RefreshCw />
                      {s.retry}
                    </Button>
                  )}
                </section>
              </AccordionSection>
            )}
            <AccordionSection
              id="science-climatology"
              title={
                scienceModules.find((m) => m.id === "climatology")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("climatology")}
              sourceBadge="Copernicus Marine"
              testId="accordion-climatology"
              rankingEntry={moduleRankingMap.get("climatology")}
            >
              <section className="pt-2" data-testid="place-climatology">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h4 className="text-sm font-medium flex gap-2 items-center">
                    <Waves className="size-4 text-m-accent-fg" />
                    {s.context}
                  </h4>
                  <label className="flex items-center gap-2 text-xs text-m-fg2">
                    {s.month}
                    <select
                      value={month}
                      onChange={(e) => onMonth(Number(e.target.value))}
                      className="bg-m-raised text-m-fg border border-m-line rounded px-1 min-h-8"
                      aria-label={s.month}
                    >
                      {Array.from({ length: 12 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {new Intl.DateTimeFormat(lang, {
                            month: "short",
                            timeZone: "UTC",
                          }).format(new Date(Date.UTC(2026, i, 1)))}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {climate.status === "ok" ? (
                  <PointCard t={t} point={climate.data} showCoordinates={false} />
                ) : (
                  <SourceLine
                    text={
                      climate.status === "error"
                        ? sourceErrorText(climate.error || "TIMEOUT", lang)
                        : s.loading
                    }
                    retryLabel={s.retry}
                    onRetry={
                      climate.status === "error"
                        ? () => setRevisions((p) => ({ ...p, climate: p.climate + 1 }))
                        : undefined
                    }
                    testId="climatology-status"
                  />
                )}
                <p className="text-xs text-m-fg2 mt-3">{t("climoDisclaimer")}</p>
              </section>
            </AccordionSection>
            <AccordionSection
              id="science-mhw"
              methodAnchor="m3"
              title={
                scienceModules.find((m) => m.id === "mhw")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("mhw")}
              sourceBadge="NOAA CRW"
              testId="accordion-mhw"
              rankingEntry={moduleRankingMap.get("mhw")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <MarineHeatwave place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-water"
              title={s.water}
              lang={lang}
              defaultOpen
              sourceBadge="USGS"
              testId="accordion-water"
              rankingEntry={moduleRankingMap.get("water")}
            >
              <UsgsWater place={place} lang={lang} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-salt"
              methodAnchor="m7"
              title={
                scienceModules.find((m) => m.id === "salt")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("salt")}
              sourceBadge="USGS / CO-OPS"
              testId="accordion-salt"
              rankingEntry={moduleRankingMap.get("salt")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <SaltIntrusion place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-hypoxia"
              methodAnchor="m9"
              title={
                scienceModules.find((m) => m.id === "hypoxia")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("hypoxia")}
              sourceBadge="USGS / NDBC"
              testId="accordion-hypoxia"
              rankingEntry={moduleRankingMap.get("hypoxia")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <CoastalHypoxia place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-sediment"
              methodAnchor="m8"
              title={
                scienceModules.find((m) => m.id === "sediment")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={false}
              sourceBadge="USGS / NDBC / Open-Meteo"
              testId="place-section-sediment"
              rankingEntry={moduleRankingMap.get("sediment")}
            >
              <Suspense fallback={null}>
                <SedimentBudget place={place} preset={preset} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-seismic"
              title={s.seismic}
              lang={lang}
              defaultOpen
              sourceBadge="EarthScope / USGS"
              testId="accordion-seismic"
              rankingEntry={moduleRankingMap.get("seismic")}
            >
              <SeismicGeodesy place={place} lang={lang} title={s.seismic} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-tsunami"
              methodAnchor="tsunami"
              title={s.tsunami}
              lang={lang}
              defaultOpen
              sourceBadge="Slab2 / NCEI"
              testId="accordion-tsunami"
              rankingEntry={moduleRankingMap.get("tsunami")}
            >
              <TsunamiScreening place={place} lang={lang} title={s.tsunami} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-m1"
              methodAnchor="m1"
              title={
                scienceModules.find((m) => m.id === "m1")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("m1")}
              sourceBadge="NOAA CO-OPS"
              testId="accordion-m1"
              rankingEntry={moduleRankingMap.get("m1")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <CompoundFlood place={place} preset={preset} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-storm-surge"
              methodAnchor="m2"
              title={
                scienceModules.find((m) => m.id === "storm-surge")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("storm-surge")}
              sourceBadge="NHC · ETOPO"
              testId="accordion-storm-surge"
              rankingEntry={moduleRankingMap.get("storm-surge")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <StormSurge place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-sargassum"
              methodAnchor="m4"
              title={
                scienceModules.find((m) => m.id === "sargassum")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("sargassum")}
              sourceBadge="AOML AFAI"
              testId="accordion-sargassum"
              rankingEntry={moduleRankingMap.get("sargassum")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <SargassumDrift place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-sal-dust"
              methodAnchor="m10"
              title={
                scienceModules.find((m) => m.id === "sal-dust")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("sal-dust")}
              sourceBadge="AERONET / CAMS"
              testId="accordion-sal-dust"
              rankingEntry={moduleRankingMap.get("sal-dust")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <SalDust place={place} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-m11"
              methodAnchor="m11"
              title={
                scienceModules.find((m) => m.id === "m11")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("m11")}
              sourceBadge="CO-OPS · AR6"
              testId="accordion-m11"
              rankingEntry={moduleRankingMap.get("m11")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <PortResilience place={place} preset={preset} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-m6"
              methodAnchor="m6"
              title={
                scienceModules.find((m) => m.id === "m6")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("m6")}
              sourceBadge="Landfall Ledger"
              testId="accordion-m6"
              rankingEntry={moduleRankingMap.get("m6")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <MultiHazard lang={lang} place={place} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-floods"
              title={s.floods}
              lang={lang}
              defaultOpen
              sourceBadge="FloodNet"
              testId="accordion-floods"
              rankingEntry={moduleRankingMap.get("floods")}
            >
              <FloodNet place={place} preset={preset} lang={lang} title={s.floods} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-plumes"
              methodAnchor="m5"
              title={
                scienceModules.find((m) => m.id === "plumes")?.[
                  lang === "fr" ? "titleFr" : "titleEn"
                ]
              }
              lang={lang}
              defaultOpen={moduleOpen("plumes")}
              sourceBadge="CoastWatch / USGS"
              testId="accordion-plumes"
              rankingEntry={moduleRankingMap.get("plumes")}
            >
              <Suspense
                fallback={<p className="text-xs text-m-fg2 pt-2">{plumeStrings(lang).loading}</p>}
              >
                <RiverPlumes place={place} preset={preset} lang={lang} />
              </Suspense>
            </AccordionSection>
            <AccordionSection
              id="science-datasets"
              title={s.datasets}
              lang={lang}
              defaultOpen
              sourceBadge="HydroShare"
              testId="accordion-datasets"
              rankingEntry={moduleRankingMap.get("datasets")}
            >
              <HydroShare place={place} preset={preset} lang={lang} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-papers"
              title={s.papers}
              lang={lang}
              defaultOpen
              sourceBadge="SciX"
              testId="accordion-papers"
              rankingEntry={moduleRankingMap.get("papers")}
            >
              <SciX place={place} preset={preset} lang={lang} title={s.papers} inAccordion />
            </AccordionSection>
            <AccordionSection
              id="science-m12"
              methodAnchor="m12"
              title={
                scienceModules.find((m) => m.id === "m12")?.[lang === "fr" ? "titleFr" : "titleEn"]
              }
              lang={lang}
              defaultOpen={moduleOpen("m12")}
              sourceBadge="FAIR"
              testId="accordion-m12"
              rankingEntry={moduleRankingMap.get("m12")}
            >
              <Suspense fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
                <FairBundle place={place} lang={lang} journeyRelevance={journeyRanking} />
              </Suspense>
            </AccordionSection>
            <SatelliteProvenance cdse={cdse} nasa={nasa} lang={lang} />
            <AccordionSection
              id="science-exports"
              title={s.exports}
              lang={lang}
              testId="accordion-exports"
              rankingEntry={moduleRankingMap.get("exports")}
            >
              <div className="pt-2">
                <PlaceExports
                  place={place}
                  placeProps={isOfficialPortCard(place) ? placeProps : null}
                  preset={preset}
                  lang={lang}
                  month={month}
                  routeGeoJson={routeGeoJson}
                />
              </div>
            </AccordionSection>
          </JourneyScienceModules>
        ) : opsView === "story" ? (
          <StoryModeView lang={lang} />
        ) : opsView === "expedition" ? (
          <Suspense key="expedition" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}>
            <ExpeditionLeadView
              place={place}
              preset={preset}
              lang={lang}
              month={month}
              routeGeoJson={routeGeoJson}
            />
          </Suspense>
        ) : opsView === "captain" ? (
          <Suspense key="captain" fallback={<p className="text-xs text-m-fg2 pt-2">{s.loading}</p>}>
            <CaptainView place={place} placeProps={placeProps} preset={preset} lang={lang} />
          </Suspense>
        ) : opsView === "land-watch" ? (
          <Suspense key="land-watch" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}>
            <LandSafetyWatch lang={lang} nasa={nasa} />
          </Suspense>
        ) : opsView === "portcall" ? (
          <Suspense key="portcall" fallback={<p className="text-xs text-m-fg2">{s.loading}</p>}>
            <PortCallView place={place} placeProps={placeProps} lang={lang} />
          </Suspense>
        ) : opsView === "shore" ? (
          <ShoreWatchroom
            lang={lang}
            place={place}
            depthStatus={depth.status}
            climateStatus={climate.status}
          />
        ) : (
          <OpsViewShell viewId={opsView} lang={lang} />
        )}
      </div>
      <footer className="px-4 py-2.5 border-t border-m-line text-[12px] flex items-center gap-2 text-m-fg2">
        <AlertTriangle className="size-4 shrink-0 text-amberx" aria-hidden="true" />
        {t("notForNavTitle")}
      </footer>
    </aside>
  );
}

export default function PlaceCard(props) {
  const { place } = props;
  usePlaceModuleCsvScope(place);
  return (
    <LandfallLedgerProvider place={place}>
      <PlaceCardBody {...props} />
    </LandfallLedgerProvider>
  );
}
