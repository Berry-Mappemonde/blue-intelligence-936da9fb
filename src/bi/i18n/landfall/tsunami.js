/** EN/FR copy for the tsunami panel notes added on top of the screening strings. */
export const TSUNAMI_I18N = {
  en: {
    neamTitle: "NEAMTHM18 probabilistic tsunami hazard (Europe/Mediterranean)",
    neamOutside: "This place is outside that coverage.",
    runupsUnavailable: "Observed run-ups are unavailable right now.",
    retry: "Retry",
  },
  fr: {
    neamTitle: "Aléa tsunami probabiliste NEAMTHM18 (Europe/Méditerranée)",
    neamOutside: "Ce lieu est hors de cette couverture.",
    runupsUnavailable: "Les run-ups observés sont indisponibles pour le moment.",
    retry: "Réessayer",
  },
};

export function tsunamiCopy(lang) {
  return lang === "fr" ? TSUNAMI_I18N.fr : TSUNAMI_I18N.en;
}
