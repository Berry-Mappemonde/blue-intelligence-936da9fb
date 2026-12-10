/** EN/FR copy for the marinas-panel anchorage control. Both languages define the same keys. */
export const ANCHORAGE_COPY = {
  en: {
    label: "Anchorages",
    empty: "No anchorages published yet",
    emptyArea: "No anchorages published in this area",
    retry: "Retry",
    loading: "Loading anchorages…",
    countOne: "1 anchorage",
    countMany: "{n} anchorages",
    legend: "Anchorage",
  },
  fr: {
    label: "Mouillages",
    empty: "Aucun mouillage publié pour le moment",
    emptyArea: "Aucun mouillage publié dans cette zone",
    retry: "Réessayer",
    loading: "Chargement des mouillages…",
    countOne: "1 mouillage",
    countMany: "{n} mouillages",
    legend: "Mouillage",
  },
};

export function anchorageText(lang) {
  return lang === "fr" ? ANCHORAGE_COPY.fr : ANCHORAGE_COPY.en;
}

export function anchorageCount(lang, n) {
  const copy = anchorageText(lang);
  const value = Number(n);
  if (value === 1) return copy.countOne;
  const formatted = Number.isFinite(value)
    ? value.toLocaleString(lang === "fr" ? "fr-FR" : "en-GB")
    : String(n);
  return copy.countMany.replace("{n}", formatted);
}
