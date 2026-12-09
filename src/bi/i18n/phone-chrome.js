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

/** Marks a sideways row: already slid, and slid all the way to the end. */
export function markHorizontalScroll(el) {
  if (!el) return;
  const scrolled = el.scrollLeft > 8;
  const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
  if ((el.dataset.scrolled === "true") !== scrolled) {
    el.dataset.scrolled = scrolled ? "true" : "false";
  }
  if ((el.dataset.atEnd === "true") !== atEnd) {
    el.dataset.atEnd = atEnd ? "true" : "false";
  }
}
