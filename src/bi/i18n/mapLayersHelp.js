/** Visible help next to map-layer controls. EN and FR stay key-aligned. */
export const MAP_LAYERS_HELP = {
  en: {
    biOverlayUnavailable:
      "The weekly place file is unavailable, so this switch does not change the map.",
    biOverlayZoom: "These places are not drawn at this zoom.",
    noaaUsOnly: "US waters only",
    noaaEmptyView: "No lights or buoys in this view.",
    scienceLayersNote:
      "Bathymetry, Seabed and Subsea cables switch map layers on or off. They do not filter this list.",
  },
  fr: {
    biOverlayUnavailable:
      "Le fichier hebdomadaire des lieux est indisponible, donc cet interrupteur ne change pas la carte.",
    biOverlayZoom: "Ces lieux ne sont pas dessinés à ce niveau de zoom.",
    noaaUsOnly: "Eaux américaines seulement",
    noaaEmptyView: "Aucun feu ni aucune bouée dans cette vue.",
    scienceLayersNote:
      "Bathymétrie, Fonds marins et Câbles sous-marins affichent ou masquent des couches de la carte. Ils ne filtrent pas cette liste.",
  },
};

export function mapLayersHelp(lang) {
  return lang === "fr" ? MAP_LAYERS_HELP.fr : MAP_LAYERS_HELP.en;
}
