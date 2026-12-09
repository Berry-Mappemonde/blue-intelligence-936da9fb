import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { buildEoWmtsCatalog, defaultGibsUtcDate } from "@/lib/cmems-gibs-catalog";
import { mapLayersHelp } from "../i18n/mapLayersHelp";
import { SAFETY_DEPTHS_M } from "./map/safetyIsobathSpec";

const WMS_LAYERS = [
  { id: "bathymetry", labelKey: "scienceWmsBathymetry" },
  { id: "substrate", labelKey: "scienceWmsSubstrate" },
  { id: "cables", labelKey: "scienceWmsCables" },
];

import { TSUNAMI_LEGEND } from "./mapLayersShared";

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
}) {
  const eoCatalog = buildEoWmtsCatalog(eoDateUtc);
  const help = mapLayersHelp(lang);
  const overlayCopy =
    overlayNotice === "zoom"
      ? help.biOverlayZoom
      : overlayNotice === "unavailable"
        ? help.biOverlayUnavailable
        : null;
  return (
    <section data-testid="map-layers-sidebar" className="space-y-2">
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
        {overlayCopy ? (
          <p
            data-testid="overlay-bi-notice"
            className="mb-0.5 ml-[22px] text-[11px] leading-[14px] text-m-fg3"
          >
            {overlayCopy}
          </p>
        ) : null}
        <label className={`${ROW} justify-between`}>
          <span>{t("safetyIsobath")}</span>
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
          <span>{t("tsunamiHazardToggle")}</span>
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
              <span>{t("noaaAidsToggle")}</span>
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
        <div className={`${HEADING} flex items-center gap-1.5`}>
          <h4>{t("scienceWmsTitle")}</h4>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label={t("scienceWmsInfo")}
                className="rounded-sm hover:text-m-fg"
              >
                <Info size={14} aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent
                side="bottom"
                className="z-[1300] max-w-64 border border-m-line bg-m-shell text-m-fg"
              >
                {t("scienceWmsHint")}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <p data-testid="emodnet-wms-hint" className="mb-1 text-[11px] leading-[14px] text-m-fg3">
          {t("scienceWmsHint")}
        </p>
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
                return (
                  <label key={layer.id} className={ROW}>
                    <input
                      type="checkbox"
                      className={BOX}
                      checked={eoLayerIds.includes(layer.id)}
                      onChange={(e) => onToggleEoLayer?.(layer.id, e.target.checked)}
                    />
                    <span className="truncate" title={label}>
                      {label}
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
