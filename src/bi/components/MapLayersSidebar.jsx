import { buildEoWmtsCatalog, defaultGibsUtcDate } from "@/lib/cmems-gibs-catalog";
import { mapLayersHelp } from "../i18n/mapLayersHelp";
import { SAFETY_DEPTHS_M } from "./map/safetyIsobathSpec";
import { rankForJourneyContext } from "../lib/journeyRelevance";
import { useExpeditionRoute } from "../lib/expeditionRoute";

const WMS_LAYERS = [
  { id: "bathymetry", labelKey: "scienceWmsBathymetry" },
  { id: "substrate", labelKey: "scienceWmsSubstrate" },
  { id: "cables", labelKey: "scienceWmsCables" },
];

import { TSUNAMI_LEGEND } from "./mapLayersShared";

const RECOMMENDED_BADGE_EN = "Recommended here";
const RECOMMENDED_BADGE_FR = "Recommandé ici";
const APPLY_JOURNEY_LAYERS_EN = "Apply journey layers";
const APPLY_JOURNEY_LAYERS_FR = "Activer les couches de l'étape";

function LegendMark({ mark, color }) {
  if (mark === "circle")
    return (
      <span
        className="size-2.5 rounded-full border"
        style={{ borderColor: color, background: `color-mix(in srgb, ${color} 45%, transparent)` }}
      />
    );
  if (mark === "diamond")
    return (
      <span
        className="size-2 rotate-45 border"
        style={{ borderColor: color, background: `color-mix(in srgb, ${color} 35%, transparent)` }}
      />
    );
  if (mark === "ring")
    return <span className="size-2.5 rounded-full border-2" style={{ borderColor: color }} />;
  if (mark === "line")
    return <span className="w-3 h-0 border-t-[1.5px]" style={{ borderColor: color }} />;
  return (
    <span
      className="w-0 h-0 border-x-[5px] border-x-transparent border-b-[9px]"
      style={{ borderBottomColor: color }}
    />
  );
}

const ROW =
  "flex min-w-0 items-center gap-2 py-0.5 text-xs leading-tight text-m-fg2 hover:text-m-fg cursor-pointer";
const BOX = "size-3.5 shrink-0 accent-[rgb(var(--m-accent))]";
const HEADING = "mb-0.5 text-xs leading-4 font-medium text-m-fg3";

/**
 * Map layers, in two groups: what Blue Intelligence draws itself, then the
 * EMODnet seabed layers (with what they cover). Shown in the layers panel.
 */
export default function MapLayersSidebar({
  t,
  lang = "en",
  eoLayerIds = [],
  onToggleEoLayer,
  eoDateUtc = defaultGibsUtcDate(),
  overlayOn,
  onToggleOverlay,
  scienceWms,
  onToggleWms,
  safetyM,
  onSafetyM,
  noaaAidsOn = false,
  onToggleNoaaAids,
  showNoaa = false,
  tsunamiOn = false,
  onToggleTsunami,
  overlayNotice = null,
  noaaEmpty = false,
  // Journey relevance context (optional)
  place = null,
  preset = "world",
  month = 6,
  opsView = "science",
  vesselDraftM,
  signalStates = {},
}) {
  const eoCatalog = buildEoWmtsCatalog(eoDateUtc);
  const help = mapLayersHelp(lang);
  const { route: expeditionRoute } = useExpeditionRoute();

  // Compute journey relevance ranking for layer recommendations
  const ranking = place
    ? rankForJourneyContext({
        lat: place.lat,
        lon: place.lon,
        stopId: place.stopId,
        placeType: place.type,
        month,
        opsView,
        vesselDraftM,
        signalStates,
        routeGeoJson: expeditionRoute,
      })
    : null;

  // Get primary tier source/module IDs for badge display
  const primaryIds = new Set();
  if (ranking) {
    ranking.modules.filter((m) => m.tier === "primary").forEach((m) => primaryIds.add(m.id));
    ranking.sources.filter((s) => s.tier === "primary").forEach((s) => primaryIds.add(s.id));
  }

  // Map layer IDs to relevance catalog IDs for badge matching
  const layerToCatalogId = {
    // BI overlay
    "bi-overlay": "copernicus-cmems-cdse",
    // Safety isobath / Bathymetry
    "safety-isobath": ["emodnet-bathy", "etopo-2022", "noaa-dart-slab2", "copernicus-cmems-cdse"],
    // Tsunami hazard
    "tsunami-hazard": ["noaa-dart-slab2", "neamthm18", "copernicus-cmems-cdse"],
    // NOAA Aids
    "noaa-aids": "cbp-poe",
    // EMODnet WMS
    bathymetry: "emodnet-bathy",
    substrate: "emodnet-bathy",
    cables: "copernicus-cmems-cdse",
    // Copernicus Marine / NASA GIBS layers
    // These are dynamic from eoCatalog, we check by provider
  };

  // Helper to check if a layer (or its providers) has primary relevance
  const isLayerRecommended = (layerId, provider) => {
    const catalogIds = layerToCatalogId[layerId];
    if (!catalogIds) {
      // For dynamic EO layers, check by provider
      if (provider === "cmems") return primaryIds.has("copernicus-cmems-cdse");
      if (provider === "nasa-gibs")
        return primaryIds.has("nasa-aeronet-cams") || primaryIds.has("noaa-aoml-afai");
      return false;
    }
    const ids = Array.isArray(catalogIds) ? catalogIds : [catalogIds];
    return ids.some((id) => primaryIds.has(id));
  };
  // Only while the box is ticked: an unticked switch has nothing to explain.
  const overlayCopy = !overlayOn
    ? null
    : overlayNotice === "zoom"
      ? help.biOverlayZoom
      : overlayNotice === "unavailable"
        ? help.biOverlayUnavailable
        : null;

  // Journey layers toggle handler
  const applyJourneyLayers = () => {
    if (!ranking || !onToggleOverlay || !onToggleWms || !onToggleEoLayer || !onToggleTsunami)
      return;

    // Enable BI overlay
    onToggleOverlay(true);

    // Enable primary-tier EMODnet WMS layers
    WMS_LAYERS.forEach((layer) => {
      if (isLayerRecommended(layer.id)) {
        onToggleWms(layer.id, true);
      }
    });

    // Enable primary-tier EO layers
    eoCatalog.forEach((layer) => {
      if (isLayerRecommended(layer.id, layer.provider)) {
        onToggleEoLayer(layer.id, true);
      }
    });

    // Enable tsunami if primary
    if (isLayerRecommended("tsunami-hazard")) {
      onToggleTsunami(true);
    }

    // Enable NOAA aids if primary (and visible)
    if (showNoaa && onToggleNoaaAids && isLayerRecommended("noaa-aids")) {
      onToggleNoaaAids(true);
    }
  };

  return (
    <section data-testid="map-layers-sidebar" className="space-y-2">
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <h4 className={HEADING}>{t("mapLayersOnMap")}</h4>
          {ranking && (
            <button
              type="button"
              data-testid="apply-journey-layers-btn"
              className="bi-chip h-7 px-2 text-xs leading-7 border border-m-line rounded-md transition-colors text-m-fg2 hover:text-m-fg hover:bg-m-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
              onClick={applyJourneyLayers}
              aria-label={lang === "fr" ? APPLY_JOURNEY_LAYERS_FR : APPLY_JOURNEY_LAYERS_EN}
            >
              {lang === "fr" ? APPLY_JOURNEY_LAYERS_FR : APPLY_JOURNEY_LAYERS_EN}
            </button>
          )}
        </div>
        <label className={ROW}>
          <input
            type="checkbox"
            data-testid="overlay-bi-toggle"
            className={BOX}
            checked={!!overlayOn}
            onChange={(e) => onToggleOverlay && onToggleOverlay(e.target.checked)}
          />
          <span className="flex items-center gap-1.5">
            {t("overlayBiToggle")}
            {ranking && isLayerRecommended("bi-overlay") && (
              <span
                data-testid="layer-recommended-badge"
                className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400"
              >
                {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
              </span>
            )}
          </span>
        </label>
        {overlayCopy ? (
          <p
            data-testid="overlay-bi-notice"
            className="mb-0.5 ml-[22px] text-[11px] leading-[14px] text-m-fg3"
          >
            {overlayCopy}
          </p>
        ) : null}
        <label className={`${ROW} justify-between`}>
          <span className="flex items-center gap-1.5">
            {t("safetyIsobath")}
            {ranking && isLayerRecommended("safety-isobath") && (
              <span
                data-testid="layer-recommended-badge"
                className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400"
              >
                {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
              </span>
            )}
          </span>
          <select
            data-testid="safety-isobath"
            value={safetyM}
            onChange={(e) => onSafetyM && onSafetyM(Number(e.target.value))}
            className="h-6 shrink-0 bg-m-raised border border-m-line-strong text-m-fg text-xs rounded-md px-1.5 tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
          >
            {SAFETY_DEPTHS_M.map((m) => (
              <option key={m} value={m}>
                {m} m
              </option>
            ))}
          </select>
        </label>
        <label className={ROW}>
          <input
            type="checkbox"
            data-testid="tsunami-hazard-toggle"
            className={BOX}
            checked={!!tsunamiOn}
            onChange={(e) => onToggleTsunami && onToggleTsunami(e.target.checked)}
          />
          <span className="flex items-center gap-1.5">
            {t("tsunamiHazardToggle")}
            {ranking && isLayerRecommended("tsunami-hazard") && (
              <span
                data-testid="layer-recommended-badge"
                className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400"
              >
                {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
              </span>
            )}
          </span>
        </label>
        {tsunamiOn && (
          <ul className="mb-1 ml-[22px] mt-0.5" data-testid="tsunami-legend">
            {TSUNAMI_LEGEND.map(({ key, mark, color }) => {
              const label = t(key);
              return (
                <li
                  key={key}
                  className="flex items-center gap-1.5 text-[11px] leading-[14px] text-m-fg3"
                >
                  <span
                    className="w-3 flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <LegendMark mark={mark} color={color} />
                  </span>
                  <span className="truncate" title={label}>
                    {label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {showNoaa ? (
          <>
            <label className={ROW}>
              <input
                type="checkbox"
                data-testid="noaa-aids-toggle"
                className={BOX}
                checked={!!noaaAidsOn}
                onChange={(e) => onToggleNoaaAids && onToggleNoaaAids(e.target.checked)}
              />
              <span className="flex items-center gap-1.5">
                {t("noaaAidsToggle")}
                {ranking && isLayerRecommended("noaa-aids") && (
                  <span
                    data-testid="layer-recommended-badge"
                    className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400"
                  >
                    {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
                  </span>
                )}
              </span>
            </label>
            <p
              data-testid="noaa-aids-us-only"
              className="mb-0.5 ml-[22px] text-[11px] leading-[14px] text-m-fg3"
            >
              {help.noaaUsOnly}
            </p>
            {noaaAidsOn && noaaEmpty ? (
              <p
                data-testid="noaa-aids-empty"
                className="mb-0.5 ml-[22px] text-[11px] leading-[14px] text-m-fg3"
              >
                {help.noaaEmptyView}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
      <div data-testid="emodnet-wms-box">
        <h4 className={HEADING}>{t("scienceWmsTitle")}</h4>
        <p data-testid="emodnet-wms-hint" className="mb-1 text-[11px] leading-[14px] text-m-fg3">
          {t("scienceWmsHint")}
        </p>
        {WMS_LAYERS.map((layer) => {
          const on = !!(scienceWms && scienceWms[layer.id]);
          const recommended = ranking && isLayerRecommended(layer.id);
          return (
            <label key={layer.id} className={ROW}>
              <input
                type="checkbox"
                data-testid={`map-wms-${layer.id}`}
                className={BOX}
                checked={on}
                onChange={(e) => onToggleWms && onToggleWms(layer.id, e.target.checked)}
              />
              <span className="flex items-center gap-1.5 truncate">
                {t(layer.labelKey)}
                {recommended && (
                  <span
                    data-testid="layer-recommended-badge"
                    className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400 shrink-0"
                  >
                    {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {Object.entries({ cmems: "Copernicus Marine", "nasa-gibs": "NASA GIBS" }).map(
        ([provider, title]) => (
          <fieldset key={provider} className="min-w-0">
            <legend className={`${HEADING} w-full`}>
              <span className="flex items-baseline justify-between gap-2">
                {title}
                {provider === "nasa-gibs" && (
                  <time dateTime={eoDateUtc} className="whitespace-nowrap tabular-nums">
                    ({eoDateUtc} UTC)
                  </time>
                )}
              </span>
            </legend>
            {eoCatalog
              .filter((layer) => layer.provider === provider)
              .map((layer) => {
                const label = lang === "fr" ? layer.labelFr : layer.labelEn;
                const recommended = ranking && isLayerRecommended(layer.id, layer.provider);
                return (
                  <label key={layer.id} className={ROW}>
                    <input
                      type="checkbox"
                      className={BOX}
                      checked={eoLayerIds.includes(layer.id)}
                      onChange={(e) => onToggleEoLayer?.(layer.id, e.target.checked)}
                    />
                    <span className="flex items-center gap-1.5 truncate">
                      {label}
                      {recommended && (
                        <span
                          data-testid="layer-recommended-badge"
                          className="inline-flex items-center px-1.5 py-0.5 text-[10px] leading-4 font-medium rounded bg-emerald-400/10 border border-emerald-400/30 text-emerald-400 shrink-0"
                        >
                          {lang === "fr" ? RECOMMENDED_BADGE_FR : RECOMMENDED_BADGE_EN}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
          </fieldset>
        ),
      )}
    </section>
  );
}
