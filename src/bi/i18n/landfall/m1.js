/** M1 compound coastal flooding copy. Keys are shared by the science panel. */
export const M1_STRINGS = {
  en: {
    notForNavigation: "Not for navigation",
    loading: "Loading…",
    retry: "Retry",
    unavailable: "NOAA CO-OPS is unavailable for this place.",
    sampled: "Query cell (0.1°)",
    station: "Tide station",
    noStation: "No CO-OPS station in range",
    tagMeasured: "Measured",
    tagDerived: "Derived",
    tagAbsent: "Absent",
    uncertainty: "Uncertainty",
    provenance: "Provenance",
    gevTitle: "Extreme-value fit",
    gevRule:
      "A GEV fit is refused below 30 annual maxima (“series too short” / “série trop courte”). No return level is invented.",
    gevNoSeries: "This CO-OPS bundle has no annual-maxima series, so the fit is not run.",
    downloadMatlab: "Download compound_flood.m",
    downloadCsv: "Download CSV",
    formula: "RSL(t) = AR6(t) − v_up × dt, with v_up in m/yr and dt measured from 2005.",
    threshold:
      "Minor high-tide flood threshold = 0.04 × GT + 0.50 m above MHHW (Sweet et al. 2018).",
    etopo: "ETOPO is not used for this panel or for under-keel clearance.",
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
    loading: "Chargement…",
    retry: "Réessayer",
    unavailable: "NOAA CO-OPS est indisponible pour ce lieu.",
    sampled: "Cellule de requête (0,1°)",
    station: "Station marégraphique",
    noStation: "Aucune station CO-OPS à portée",
    tagMeasured: "Mesuré",
    tagDerived: "Dérivé",
    tagAbsent: "Absent",
    uncertainty: "Incertitude",
    provenance: "Provenance",
    gevTitle: "Ajustement des extrêmes",
    gevRule:
      "Un ajustement GEV est refusé sous 30 maxima annuels (« series too short » / « série trop courte »). Aucun niveau de retour n’est inventé.",
    gevNoSeries:
      "Ce flux CO-OPS ne contient pas de série de maxima annuels : l’ajustement n’est pas lancé.",
    downloadMatlab: "Télécharger compound_flood.m",
    downloadCsv: "Télécharger le CSV",
    formula: "RSL(t) = AR6(t) − v_up × dt, avec v_up en m/an et dt compté depuis 2005.",
    threshold:
      "Seuil de submersion de pleine mer mineure = 0,04 × GT + 0,50 m au-dessus de MHHW (Sweet et al. 2018).",
    etopo: "ETOPO n’est pas utilisé pour ce panneau ni pour le tirant d’eau sous quille.",
  },
};
