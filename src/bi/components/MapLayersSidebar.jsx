import { buildEoWmtsCatalog } from "@/lib/cmems-gibs-catalog";
import { SAFETY_DEPTHS_M } from "./map/safetyIsobathSpec";

const WMS_LAYERS = [
  { id: "bathymetry", labelKey: "scienceWmsBathymetry" },
  { id: "substrate", labelKey: "scienceWmsSubstrate" },
  { id: "cables", labelKey: "scienceWmsCables" },
];

export const DEFAULT_SCIENCE_WMS = {
  bathymetry: false,
  cables: false,
  substrate: false,
};

/**
 * Map layers (BI data, isobath, EMODnet).
 * Shown in the Settings panel (gear icon).
 */
/**
 * One line per mark the hazard layer draws, so the shapes are never a puzzle.
 * The hazard colours are scoped to the map; the fallbacks are the light-map values.
 */
export const TSUNAMI_LEGEND = [
  { key: "tsunamiLegendPast", mark: "circle", color: "var(--bi-hazard-alert, #b82b3c)" },
  { key: "tsunamiLegendQuake", mark: "diamond", color: "var(--bi-hazard-amber, #925508)" },
  { key: "tsunamiLegendSlab", mark: "line", color: "var(--bi-hazard-sonar, #007081)" },
  { key: "tsunamiLegendDart", mark: "triangle", color: "var(--bi-hazard-sonar, #007081)" },
  { key: "tsunamiLegendNeam", mark: "ring", color: "var(--bi-hazard-green, #246b36)" },
];

function LegendMark({ mark, color }) {
  if (mark === "circle") return <span className="size-2.5 rounded-full border" style={{ borderColor: color, background: `color-mix(in srgb, ${color} 45%, transparent)` }} />;
  if (mark === "diamond") return <span className="size-2 rotate-45 border" style={{ borderColor: color, background: `color-mix(in srgb, ${color} 35%, transparent)` }} />;
  if (mark === "ring") return <span className="size-2.5 rounded-full border-2" style={{ borderColor: color }} />;
  if (mark === "line") return <span className="w-3 h-0 border-t-[1.5px]" style={{ borderColor: color }} />;
  return <span className="w-0 h-0 border-x-[5px] border-x-transparent border-b-[9px]" style={{ borderBottomColor: color }} />;
}

const ROW = "flex items-center gap-2.5 min-h-8 text-[13px] leading-5 text-m-fg2 hover:text-m-fg cursor-pointer";
const BOX = "size-4 shrink-0 accent-[rgb(var(--m-accent))]";
const HEADING = "text-[12px] leading-4 font-medium text-m-fg3 mb-1";

/**
 * Map layers, in two groups: what Blue Intelligence draws itself, then the
 * EMODnet seabed layers (with what they cover). Shown in the layers panel.
 */
export default function MapLayersSidebar({
  t,
  lang = "en",
  eoLayerIds = [],
  onToggleEoLayer,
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
}) {
  const eoCatalog = buildEoWmtsCatalog();
  return (
    <section data-testid="map-layers-sidebar" className="space-y-5">
      <div>
        <h4 className={HEADING}>{t("mapLayersOnMap")}</h4>
        <label className={ROW}>
          <input
            type="checkbox"
            data-testid="overlay-bi-toggle"
            className={BOX}
            checked={!!overlayOn}
            onChange={(e) => onToggleOverlay && onToggleOverlay(e.target.checked)}
          />
          <span>{t("overlayBiToggle")}</span>
        </label>
        <label className="flex items-center justify-between gap-2 min-h-8 text-[13px] leading-5 text-m-fg2">
          <span>{t("safetyIsobath")}</span>
          <select
            data-testid="safety-isobath"
            value={safetyM}
            onChange={(e) => onSafetyM && onSafetyM(Number(e.target.value))}
            className="h-8 bg-m-raised border border-m-line-strong text-m-fg text-[13px] rounded-md px-2 tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-m-accent"
          >
            {SAFETY_DEPTHS_M.map((m) => (
              <option key={m} value={m}>{m} m</option>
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
          <span>{t("tsunamiHazardToggle")}</span>
        </label>
        {tsunamiOn && (
          <ul className="ml-[26px] mt-1 mb-1 space-y-1" data-testid="tsunami-legend">
            {TSUNAMI_LEGEND.map(({ key, mark, color }) => (
              <li key={key} className="flex items-center gap-2 text-[12px] leading-4 text-m-fg3">
                <span className="w-3 flex items-center justify-center shrink-0" aria-hidden="true"><LegendMark mark={mark} color={color} /></span>
                {t(key)}
              </li>
            ))}
          </ul>
        )}
        {showNoaa ? (
          <label className={ROW}>
            <input
              type="checkbox"
              data-testid="noaa-aids-toggle"
              className={BOX}
              checked={!!noaaAidsOn}
              onChange={(e) => onToggleNoaaAids && onToggleNoaaAids(e.target.checked)}
            />
            <span>{t("noaaAidsToggle")}</span>
          </label>
        ) : null}
      </div>
      <div data-testid="emodnet-wms-box">
        <h4 className={HEADING}>{t("scienceWmsTitle")}</h4>
        <p className="text-[12px] leading-4 text-m-fg3 mb-2">{t("scienceWmsHint")}</p>
        {WMS_LAYERS.map((layer) => {
          const on = !!(scienceWms && scienceWms[layer.id]);
          return (
            <label key={layer.id} className={ROW}>
              <input
                type="checkbox"
                data-testid={`map-wms-${layer.id}`}
                className={BOX}
                checked={on}
                onChange={(e) => onToggleWms && onToggleWms(layer.id, e.target.checked)}
              />
              <span>{t(layer.labelKey)}</span>
            </label>
          );
        })}
      </div>
      {Object.entries({ cmems: "Copernicus Marine", "nasa-gibs": "NASA GIBS" }).map(([provider, title]) => (
        <fieldset key={provider}>
          <legend className={HEADING}>{title}</legend>
          {eoCatalog.filter((layer) => layer.provider === provider).map((layer) => (
            <label key={layer.id} className={ROW}>
              <input
                type="checkbox"
                className={BOX}
                checked={eoLayerIds.includes(layer.id)}
                onChange={(e) => onToggleEoLayer?.(layer.id, e.target.checked)}
              />
              <span>{lang === "fr" ? layer.labelFr : layer.labelEn}</span>
            </label>
          ))}
          <p className="text-[12px] leading-4 text-m-fg3">
            {lang === "fr" ? "Ne pas utiliser pour la navigation" : "Not for navigation"}
          </p>
        </fieldset>
      ))}
    </section>
  );
}
