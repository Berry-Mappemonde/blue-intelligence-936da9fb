/**
 * Agreement for the marina subset line. French treats 0 and 1 as singular.
 * The sentence skeleton stays in i18n.jsx (`marinaSubset`).
 */
const RULES = {
  en: new Intl.PluralRules("en"),
  fr: new Intl.PluralRules("fr"),
};

const SHOWN = {
  en: { one: "shown", other: "shown" },
  fr: { one: "affichée", other: "affichées" },
};

const MATCH = {
  en: { one: "match", other: "matches" },
  fr: { one: "résultat", other: "résultats" },
};

function category(lang, count) {
  return RULES[lang].select(count) === "one" ? "one" : "other";
}

export function marinaSubsetLine(template, lang, { shown, matched, total, format }) {
  const locale = lang === "fr" ? "fr" : "en";
  const fmt = typeof format === "function" ? format : (value) => String(value);
  const shownWord = SHOWN[locale][category(locale, shown)];
  const matchWord = MATCH[locale][category(locale, matched)];
  return template
    .replaceAll("{shownWord}", shownWord)
    .replaceAll("{matchWord}", matchWord)
    .replaceAll("{shown}", fmt(shown))
    .replaceAll("{matched}", fmt(matched))
    .replaceAll("{total}", fmt(total));
}
