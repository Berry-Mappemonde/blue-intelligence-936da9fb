/** EN/FR lines for the climatology map: empty month, swell colours, current arrows. */
export const climatologyMapCopy = {
  en: {
    noDataThisMonth: "No data for this month",
    legendWave: "Swell colour is significant wave height (Hs).",
    waveP50Low: "Hs under 1.5 m",
    waveP50Mid: "Hs from 1.5 m to under 3 m",
    waveP50High: "Hs 3 m and above",
    waveP90Low: "Hs under 2.5 m",
    waveP90Mid: "Hs from 2.5 m to under 4 m",
    waveP90High: "Hs 4 m and above",
    legendCurrent:
      "Each arrow points where the surface current goes. A longer arrow is a faster current. A current under the source threshold is left off the map.",
  },
  fr: {
    noDataThisMonth: "Pas de données pour ce mois",
    legendWave: "La couleur de la houle est la hauteur significative (Hs).",
    waveP50Low: "Hs de moins de 1,5 m",
    waveP50Mid: "Hs de 1,5 m à moins de 3 m",
    waveP50High: "Hs de 3 m et plus",
    waveP90Low: "Hs de moins de 2,5 m",
    waveP90Mid: "Hs de 2,5 m à moins de 4 m",
    waveP90High: "Hs de 4 m et plus",
    legendCurrent:
      "Chaque flèche montre vers où porte le courant de surface. Une flèche plus longue est un courant plus rapide. Un courant sous le seuil de la source n’est pas dessiné.",
  },
};

export function climatologyMapText(lang) {
  return lang === "fr" ? climatologyMapCopy.fr : climatologyMapCopy.en;
}
