import { Anchor, ClipboardCheck, Compass, Eye, FlaskConical, Map as MapIcon, Moon, Radar, Radio, ScrollText, Settings, Shield, Ship, Sun, UserPlus, Wind } from "lucide-react";
import RunSelector from "./RunSelector";
import { reviewToggleClass, reviewToggleLabelClass } from "./headerState";
import { HELLOASSO_MEMBERSHIP_URL } from "../config/helloasso";
import { nextBasemap } from "./map/basemaps";
import { SiteMenu } from "@/components/SiteMenu";

// Icon and label of the NEXT basemap (the button announces its destination).
const BASEMAP_NEXT_UI = {
  dark: { Icon: Moon, titleKey: "darkMap" },
  light: { Icon: Sun, titleKey: "lightMap" },
  sea: { Icon: Ship, titleKey: "seaMap" },
};

// Seven data modes: projects / marinas / capitaineries / formalities / amp / science / climatology.
// Explicit test ids (the backend source checks look for the literals).
const MODES = [
  { id: "projects", testId: "mode-toggle-projects", Icon: Compass, labelKey: "modeProjects" },
  { id: "marinas", testId: "mode-toggle-marinas", Icon: Anchor, labelKey: "modeMarinas" },
  { id: "capitaineries", testId: "mode-toggle-capitaineries", Icon: Radio, labelKey: "modeCapitaineries" },
  { id: "formalities", testId: "mode-toggle-formalities", Icon: ScrollText, labelKey: "modeFormalities" },
  { id: "amp", testId: "mode-toggle-amp", Icon: Shield, labelKey: "modeAmp" },
  { id: "science", testId: "mode-toggle-science", Icon: FlaskConical, labelKey: "modeScience" },
  { id: "climatology", testId: "mode-toggle-climatology", Icon: Wind, labelKey: "modeClimatology" },
];

const ICON = { size: 14, strokeWidth: 1.75 };

export default function Header({
  lang, setLang, view, setView, showSettings, setShowSettings,
  status, t, basemap, setBasemap,
  mode, setMode,
  mapRun, onSelectMapRun,
  isAdmin = false,
  showReview = false,
  onToggleShowReview,
}) {
  const next = nextBasemap(basemap);
  const { Icon: BasemapIcon, titleKey } = BASEMAP_NEXT_UI[next] || BASEMAP_NEXT_UI.dark;
  return (
    <header className="bi-header shrink-0 grid grid-cols-[minmax(0,1fr)] items-center gap-2 px-4 py-2 border-b border-m-line bg-m-shell z-[1200] font-ui text-[13px] whitespace-nowrap">
      <div className="brand flex flex-col items-start justify-center min-w-0 flex-1">
        {/* Wordmark only (no invented logo): title and attribution on one baseline.
            The block shrinks before the nav does: the title never gives way, the
            attribution truncates when the row is short (Show review label expanded). */}
        {/* One line for the wordmark and edition, one short line for the info pages:
            the header no longer spends a full row on four links. */}
        <h1 className="m-0 flex items-baseline gap-2 min-w-0 max-w-full whitespace-nowrap" title={t("subtitle")}>
          <span className="shrink-0 text-[14px] leading-7 font-semibold text-m-fg">Blue Intelligence</span>
          <span className="brand-sub min-w-0 truncate text-[12px] leading-7 text-m-fg3">by Berry-Mappemonde</span>
          <span className="brand-sub min-w-0 truncate text-[11px] leading-7 text-m-fg3" data-testid="landfall-ledger-edition">
            {lang === "fr" ? "· Édition Landfall Ledger" : "· Landfall Ledger edition"}
          </span>
        </h1>
        <SiteMenu lang={lang === "fr" ? "fr" : "en"} placement="header" compact />
        {status?.running && (
          <span className="ml-1 inline-flex items-center gap-2 h-6 px-2 border border-line rounded-md text-[12px] text-m-fg2" data-testid="swarm-running">
            <span className="w-1.5 h-1.5 rounded-full bg-bio animate-pulse" aria-hidden="true" />
            {t("runningStatus")}
          </span>
        )}
      </div>
      <nav className="bi-nav flex items-center gap-1.5 min-w-0" aria-label={t("modeSwitchTitle")}>
        {/* Seven-mode switch — projects / marinas / capitaineries / formalities / amp / science / climatology */}
        <div className="nav-group" title={t("modeSwitchTitle")} data-testid="mode-switch">
          {MODES.map(({ id, testId, Icon, labelKey }) => (
            <button
              key={id}
              type="button"
              data-testid={testId}
              onClick={() => setMode(id)}
              className="nav-tab"
              aria-current={mode === id ? "true" : undefined}
              aria-label={t(labelKey)}
              title={id === "climatology" ? t("modeClimatologyFull") : t(labelKey)}
            >
              {/* Below 1480 px only the active mode keeps its label; every tab keeps its title. */}
              <Icon {...ICON} /> <span className={mode === id ? "inline" : "hidden min-[1480px]:inline"}>{t(labelKey)}</span>
            </button>
          ))}
        </div>
        <div className="nav-group">
          <button
            type="button"
            data-testid="view-toggle-map"
            onClick={() => setView("map")}
            className="nav-tab"
            aria-current={view === "map" ? "true" : undefined}
          >
            <MapIcon {...ICON} /> {t("map")}
          </button>
          {/* "Runs ›" — selector for the run shown on the map (per mode).
              Hidden in Science mode: the harvest writes the live map
              directly (no per-run geojson). */}
          {/* Always rendered so the header keeps the same width on every tab;
              outside Projects it is invisible and inert, so it cannot be
              focused or clicked. */}
          <span
            data-testid="run-selector-slot"
            className={mode === "projects" ? "contents" : "invisible max-md:hidden"}
            aria-hidden={mode === "projects" ? undefined : true}
            inert={mode === "projects" ? undefined : true}
          >
            <RunSelector
              mode={mode}
              enabled={mode === "projects"}
              mapRun={mapRun}
              t={t}
              onSelect={(run) => { onSelectMapRun(run); setView("map"); }}
            />
          </span>
        </div>
        <a
          href={HELLOASSO_MEMBERSHIP_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="membership-cta"
          title={t("membershipCtaTooltip")}
          aria-label={t("membershipCta")}
          className="nav-tab border border-line rounded-md text-bio hover:text-bio"
        >
          <UserPlus {...ICON} />
          <span className="hidden 2xl:inline">{t("membershipCta")}</span>
        </a>
        <div className="nav-group m-num" role="group" aria-label="Language">
          <button
            type="button"
            data-testid="lang-toggle-en"
            onClick={() => setLang("en")}
            className="nav-tab !px-2"
            aria-pressed={lang === "en"}
            lang="en"
          >EN</button>
          <button
            type="button"
            data-testid="lang-toggle-fr"
            onClick={() => setLang("fr")}
            className="nav-tab !px-2"
            aria-pressed={lang === "fr"}
            lang="fr"
          >FR</button>
        </div>
        {isAdmin && mode !== "science" && mode !== "climatology" && (
          <button
            type="button"
            data-testid="map-show-review"
            onClick={() => onToggleShowReview && onToggleShowReview(!showReview)}
            className={reviewToggleClass(showReview)}
            aria-pressed={showReview}
            title={t("reviewShowReview")}
          >
            <Eye {...ICON} />
            <span className={reviewToggleLabelClass(showReview)}>{t("reviewShowReview")}</span>
          </button>
        )}
        <button
          type="button"
          data-testid="basemap-toggle-btn"
          onClick={() => setBasemap(next)}
          className="nav-icon-btn"
          title={t(titleKey)}
          aria-label={t(titleKey)}
        >
          <BasemapIcon {...ICON} />
        </button>
        <button
          type="button"
          data-testid="settings-toggle-btn"
          onClick={() => setShowSettings(!showSettings)}
          className="nav-icon-btn"
          aria-pressed={showSettings}
          title={t("settings")}
          aria-label={t("settings")}
        >
          <Settings {...ICON} />
        </button>
      </nav>
    </header>
  );
}
