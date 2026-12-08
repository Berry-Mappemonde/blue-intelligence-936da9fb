/** EN/FR copy for the Expedition Lead view. */
export const expeditionStrings = {
  en: {
    notForNavigation: "Not for navigation",
    title: "Expedition lead",
    intro:
      "Planning, refuge context and coastal logistics from sourced ports, marinas, saltwater observations and FloodNet. This is not a navigational recommendation.",
    safeHavenTitle: "Safe Haven Finder",
    safeHavenBody:
      "Nearby Blue Intelligence ports and marinas, ordered by derived distance. There is no safety score.",
    radius: "Search radius (km, your input)",
    noHarbours: "No port or marina from the Blue Intelligence catalogue is inside this radius.",
    loading: "Loading…",
    harbourError: "The port and marina catalogue is unavailable.",
    truncated: "The catalogue snapshot is labelled partial.",
    distance: "Derived distance",
    coordinates: "Catalogue coordinates",
    port: "Port",
    marina: "Marina",
    watermakerTitle: "Freshwater / watermaker audit",
    watermakerBody:
      "Compares a measured specific conductance, when one exists, with thresholds you set. Product-water quality is not invented.",
    intakeThreshold: "Intake salinity minimum (assumption slider)",
    productThreshold: "Product-water conductance maximum (assumption slider)",
    noConductance: "No specific conductance at this place.",
    atOrAbove: "The derived salinity is at or above the user assumption.",
    below: "The derived salinity is below the user assumption.",
    thresholdUnset: "Set the assumption slider to compare.",
    fieldkitTitle: "FieldKit / FloodNet",
    fieldkitOutside:
      "This place is outside the New York FloodNet coverage used by Blue Intelligence.",
    fieldkitDepth: "FloodNet depth",
    fieldkitEmpty: "FloodNet returned no depth.",
    m2Title: "Storm surge (M2)",
    m8Title: "M8",
    notAvailableYet: "Not available yet",
    vesselTitle: "Vessel preset",
    saltError: "Saltwater observations are unavailable.",
    saltLoading: "Saltwater observations are loading.",
    derived: "Derived",
    measured: "Measured",
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
    title: "Direction d’expédition",
    intro:
      "Planification, contexte de refuge et logistique côtière à partir des ports, marinas, observations d’intrusion saline et de FloodNet. Ce n’est pas une recommandation de navigation.",
    safeHavenTitle: "Recherche de refuge",
    safeHavenBody:
      "Ports et marinas Blue Intelligence à proximité, classés par distance dérivée. Il n’y a pas de note de sécurité.",
    radius: "Rayon de recherche (km, votre saisie)",
    noHarbours: "Aucun port ni marina du catalogue Blue Intelligence n’est dans ce rayon.",
    loading: "Chargement…",
    harbourError: "Le catalogue des ports et marinas est indisponible.",
    truncated: "L’instantané du catalogue est indiqué comme partiel.",
    distance: "Distance dérivée",
    coordinates: "Coordonnées du catalogue",
    port: "Port",
    marina: "Marina",
    watermakerTitle: "Audit eau douce / dessalinisateur",
    watermakerBody:
      "Compare une conductivité spécifique mesurée, lorsqu’elle existe, aux seuils que vous fixez. La qualité de l’eau produite n’est pas inventée.",
    intakeThreshold: "Salinité minimale d’admission (curseur d’hypothèse)",
    productThreshold: "Conductivité maximale de l’eau produite (curseur d’hypothèse)",
    noConductance: "Pas de conductivité spécifique en ce lieu.",
    atOrAbove: "La salinité dérivée est au moins égale à l’hypothèse saisie.",
    below: "La salinité dérivée est inférieure à l’hypothèse saisie.",
    thresholdUnset: "Réglez le curseur d’hypothèse pour comparer.",
    fieldkitTitle: "FieldKit / FloodNet",
    fieldkitOutside:
      "Ce lieu est hors de la couverture FloodNet de New York utilisée par Blue Intelligence.",
    fieldkitDepth: "Hauteur FloodNet",
    fieldkitEmpty: "FloodNet n’a pas renvoyé de hauteur.",
    m2Title: "Surcote de tempête (M2)",
    m8Title: "M8",
    notAvailableYet: "Pas encore disponible",
    vesselTitle: "Exemple de bateau",
    saltError: "Les observations d’intrusion saline sont indisponibles.",
    saltLoading: "Les observations d’intrusion saline se chargent.",
    derived: "Dérivé",
    measured: "Mesuré",
  },
};

export function expeditionCopy(lang) {
  return expeditionStrings[lang] ?? expeditionStrings.en;
}
