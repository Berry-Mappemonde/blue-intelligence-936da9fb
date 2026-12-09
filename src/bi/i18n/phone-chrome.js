/** Visitor copy for the sideways header row and the place-tab row. */
export const phoneChrome = {
  en: {
    moreModes: "This row slides sideways to show every choice.",
    moreViews: "This row slides sideways to show every place view.",
  },
  fr: {
    moreModes: "Cette ligne glisse de côté pour montrer chaque choix.",
    moreViews: "Cette ligne glisse de côté pour montrer chaque vue du lieu.",
  },
};

export function phoneChromeFor(lang) {
  return lang === "fr" ? phoneChrome.fr : phoneChrome.en;
}
