/**
 * Visitor copy for the protected-area place card.
 * The level phrase and the five level names stay in the shared dictionary
 * (ampLfpOf, lfp1–lfp5). A level of 0 is missing. These lines only name
 * a field or say that the source left it out.
 */
export const MPA_CARD_I18N = {
  en: {
    designation: "Designation",
    authority: "Managing authority",
    source: "Source",
    sourceName: "ProtectedSeas Navigator",
    levelMissing: "The source does not give a fishing-restriction level.",
    designationMissing: "The source does not give a designation.",
    authorityMissing: "The source does not give a managing authority.",
    sourceMissing: "The source does not give a ProtectedSeas link.",
  },
  fr: {
    designation: "Désignation",
    authority: "Autorité de gestion",
    source: "Source",
    sourceName: "ProtectedSeas Navigator",
    levelMissing: "La source ne donne pas le niveau de restriction de pêche.",
    designationMissing: "La source ne donne pas la désignation.",
    authorityMissing: "La source ne donne pas l’autorité de gestion.",
    sourceMissing: "La source ne donne pas de lien ProtectedSeas.",
  },
};

export function mpaCardCopy(lang) {
  return MPA_CARD_I18N[lang === "fr" ? "fr" : "en"];
}
