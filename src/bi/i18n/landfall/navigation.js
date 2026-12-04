/** Single EN/FR sentence rendered by NotForNavigationBanner. */
export const navigationCopy = {
  en: {
    notForNavigation: "Not for navigation",
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
  },
};

export function navigationText(lang) {
  return lang === "fr" ? navigationCopy.fr : navigationCopy.en;
}
