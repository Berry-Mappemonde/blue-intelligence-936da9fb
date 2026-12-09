import { useEffect, useRef } from "react";
import {
  Anchor,
  ClipboardCheck,
  Compass,
  Eye,
  FlaskConical,
  Heart,
  Map as MapIcon,
  Radar,
  Radio,
  ScrollText,
  Layers,
  Shield,
  UserPlus,
  Wind,
} from "lucide-react";
import RunSelector from "./RunSelector";
import { reviewToggleClass, reviewToggleLabelClass } from "./headerState";
import { HELLOASSO_MEMBERSHIP_URL } from "../config/helloasso";
import BasemapMenu from "./BasemapMenu";
import { phoneChromeFor } from "../i18n/phone-chrome";

// Seven data modes: projects / marinas / capitaineries / formalities / amp / science / climatology.
// Explicit test ids (the backend source checks look for the literals).
const MODES = [
  { id: "projects", testId: "mode-toggle-projects", Icon: Compass, labelKey: "modeProjects" },
  { id: "marinas", testId: "mode-toggle-marinas", Icon: Anchor, labelKey: "modeMarinas" },
  {
    id: "capitaineries",
    testId: "mode-toggle-capitaineries",
    Icon: Radio,
    labelKey: "modeCapitaineries",
  },
  {
    id: "formalities",
    testId: "mode-toggle-formalities",
    Icon: ScrollText,
    labelKey: "modeFormalities",
  },
  { id: "amp", testId: "mode-toggle-amp", Icon: Shield, labelKey: "modeAmp" },
  { id: "science", testId: "mode-toggle-science", Icon: FlaskConical, labelKey: "modeScience" },
  { id: "climatology", testId: "mode-toggle-climatology", Icon: Wind, labelKey: "modeClimatology" },
];

const ICON = { size: 14, strokeWidth: 1.75 };

export default function Header({
  lang,
  setLang,
  view,
  setView,
  showSettings,
  setShowSettings,
  status,
  t,
  basemap,
  setBasemap,
  mode,
  setMode,
  mapRun,
  onSelectMapRun,
  isAdmin = false,
  showReview = false,
  onToggleShowReview,
}) {
  const chrome = phoneChromeFor(lang);
  const modeSwitchRef = useRef(null);
  useEffect(() => {
    const active = modeSwitchRef.current?.querySelector('[aria-current="true"]');
    const phone =
      typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
    if (phone && typeof active?.scrollIntoView === "function") {
      active.scrollIntoView({ inline: "nearest", block: "nearest" });
    }
    const scroller = modeSwitchRef.current?.closest(".bi-controls");
    if (scroller) scroller.dataset.scrolled = scroller.scrollLeft > 8 ? "true" : "false";
  }, [mode, lang]);
  return (
    <header className="bi-header shrink-0 flex items-center gap-2 px-4 py-2 border-b border-m-line bg-m-shell z-[1200] font-ui text-[13px]">
      <p id="bi-header-scroll-hint" className="sr-only">
        {chrome.moreModes}
      </p>
      <div className="brand flex shrink-0 flex-col items-start justify-center">
        {/* Wordmark only (no invented logo): the two attribution lines stack beside
            the title and stay whole on the left. */}
        <h1
          className="m-0 flex shrink-0 items-center gap-0.5 whitespace-nowrap"
          title={t("subtitle")}
        >
          <span className="shrink-0 text-[14px] leading-7 font-semibold text-m-fg">
            Blue Intelligence
          </span>
          <span className="brand-sub inline-flex flex-col justify-center items-start gap-0 m-0 p-0 shrink-0 overflow-visible whitespace-nowrap text-[10px] leading-[11px] text-m-fg3">
            <span className="whitespace-nowrap shrink-0 overflow-visible">{t("brandBy")}</span>
            <span
              className="whitespace-nowrap shrink-0 overflow-visible"
              data-testid="landfall-ledger-edition"
            >
              {t("brandLedger")}
            </span>
          </span>
        </h1>
        {status?.running && (
          <span
            className="ml-1 inline-flex items-center gap-2 h-6 px-2 border border-line rounded-md text-[12px] text-m-fg2"
            data-testid="swarm-running"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-bio animate-pulse" aria-hidden="true" />
            {t("runningStatus")}
          </span>
        )}
      </div>
      <div
        className="bi-controls flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2"
        aria-describedby="bi-header-scroll-hint"
        onScroll={(event) => {
          const el = event.currentTarget;
          const scrolled = el.scrollLeft > 8;
          if ((el.dataset.scrolled === "true") !== scrolled) {
            el.dataset.scrolled = scrolled ? "true" : "false";
          }
        }}
      >
        <nav
          className="bi-nav flex flex-wrap items-center justify-center gap-2 min-w-0"
          aria-label={t("modeSwitchTitle")}
        >
          {/* "Runs ›" — the run shown on the map, Projects only. Always rendered, in
            its own group, so the header keeps the same width on every tab:
            outside Projects it is invisible and inert (no empty box, no focus). */}
          <span
            data-testid="run-selector-slot"
            className={mode === "projects" ? "nav-group" : "nav-group invisible max-md:hidden"}
            aria-hidden={mode === "projects" ? undefined : true}
            inert={mode === "projects" ? undefined : true}
          >
            <RunSelector
              mode={mode}
              enabled={mode === "projects"}
              mapRun={mapRun}
              t={t}
              onSelect={(run) => {
                onSelectMapRun(run);
                setView("map");
              }}
            />
          </span>
          {/* Seven-mode switch — projects / marinas / capitaineries / formalities / amp / science / climatology */}
          <div
            ref={modeSwitchRef}
            className="nav-group"
            title={t("modeSwitchTitle")}
            data-testid="mode-switch"
          >
            {MODES.map(({ id, testId, Icon, labelKey }) => (
              <button
                key={id}
                type="button"
                data-testid={testId}
                onClick={() => setMode(id)}
                className="nav-tab"
                aria-current={mode === id ? "true" : undefined}
                aria-label={t(id === "climatology" ? "modeClimatologyFull" : labelKey)}
                title={id === "climatology" ? t("modeClimatologyFull") : t(labelKey)}
              >
                <Icon {...ICON} />{" "}
                <span className={mode === id ? "inline" : "hidden lg:inline"}>
                  {t(id === "climatology" ? "modeClimatologyFull" : labelKey)}
                </span>
              </button>
            ))}
          </div>
          {/* Visitors only ever have the map: the one-tab group shows for admins,
            who can switch to the review view. */}
          <div className={isAdmin ? "nav-group" : "nav-group hidden"}>
            <button
              type="button"
              data-testid="view-toggle-map"
              onClick={() => setView("map")}
              className="nav-tab"
              aria-current={view === "map" ? "true" : undefined}
            >
              <MapIcon {...ICON} /> {t("map")}
            </button>
          </div>
        </nav>
        <div className="bi-tools flex flex-wrap items-center justify-center gap-2">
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
            <span className="hidden min-[1280px]:inline">{t("membershipCtaShort")}</span>
          </a>
          {/* AGU26 showcase vote — external, opens in a new tab. Icon only below
            sm: so the header never wraps; icon + label from sm: up. */}
          <a
            href="https://hackagu26.lovable.app/showcase"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="agu26-like-link"
            title={t("agu26LikeTooltip")}
            aria-label={t("agu26Like")}
            className="nav-tab bi-agu26-link border border-line rounded-md"
          >
            <Heart {...ICON} aria-hidden="true" />
            <span className="hidden min-[1440px]:inline">{t("agu26Like")}</span>
          </a>
          <div className="nav-group m-num" role="group" aria-label="Language">
            <button
              type="button"
              data-testid="lang-toggle-en"
              onClick={() => setLang("en")}
              className="nav-tab !px-2"
              aria-pressed={lang === "en"}
              lang="en"
            >
              EN
            </button>
            <button
              type="button"
              data-testid="lang-toggle-fr"
              onClick={() => setLang("fr")}
              className="nav-tab !px-2"
              aria-pressed={lang === "fr"}
              lang="fr"
            >
              FR
            </button>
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
          <BasemapMenu basemap={basemap} setBasemap={setBasemap} t={t} iconProps={ICON} />
          <button
            type="button"
            id="bi-map-layers-toggle"
            data-testid="settings-toggle-btn"
            onClick={() => setShowSettings(!showSettings)}
            className="nav-icon-btn bi-layers-toggle"
            aria-expanded={showSettings}
            aria-controls={showSettings ? "bi-map-layers" : undefined}
            title={t("mapLayersTitle")}
            aria-label={t("mapLayersTitle")}
          >
            <Layers {...ICON} aria-hidden="true" />
            <span className="hidden sm:inline">{t("mapLayersTitle")}</span>
          </button>
        </div>
      </div>
      <span className="bi-phone-scroll-hint" aria-hidden="true" data-testid="header-scroll-hint" />
    </header>
  );
}
