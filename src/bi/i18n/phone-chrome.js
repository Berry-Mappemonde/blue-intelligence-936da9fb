/** Visitor copy for the sideways header row. */
export const phoneChrome = {
  en: {
    moreModes: "This row slides sideways to show every choice.",
  },
  fr: {
    moreModes: "Cette ligne glisse de côté pour montrer chaque choix.",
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
