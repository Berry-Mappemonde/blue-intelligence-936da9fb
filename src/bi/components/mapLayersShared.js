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
