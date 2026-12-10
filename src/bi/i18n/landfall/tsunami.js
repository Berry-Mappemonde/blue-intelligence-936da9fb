/** EN/FR copy for the tsunami panel notes added on top of the screening strings. */
export const TSUNAMI_I18N = {
  en: {
    neamTitle: "NEAMTHM18 probabilistic tsunami hazard (Europe/Mediterranean)",
    neamOutside: "This place is outside that coverage.",
    runupsSlow: "Observed run-ups are taking longer than usual.",
    retry: "Retry",
  },
  fr: {
    neamTitle: "Aléa tsunami probabiliste NEAMTHM18 (Europe/Méditerranée)",
    neamOutside: "Ce lieu est hors de cette couverture.",
    runupsSlow: "Les run-ups observés prennent plus de temps que d'habitude.",
    retry: "Réessayer",
  },
};

export function tsunamiCopy(lang) {
  return lang === "fr" ? TSUNAMI_I18N.fr : TSUNAMI_I18N.en;
}
