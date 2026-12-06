/** EN/FR chrome for the Shore Watchroom. Fact values come from the Landfall Ledger. */
import { SHORE_GAP, SHORE_INTRO } from "@/lib/shore-watchroom";

export const SHORE_I18N = {
  en: {
    title: "Shore watchroom",
    intro: SHORE_INTRO.en,
    loading: "Loading sourced facts…",
    empty: "No sourced fact is available for this section yet.",
    notAPort: "Clearance facts are recorded for ports of entry. This place is not a port of entry.",
    clearanceTitle: "Clearance",
    depthTitle: "Depth",
    climatologyTitle: "Climatology",
    kindMeasured: "Measured",
    kindComputed: "Computed",
    kindUserInput: "User input",
    kindUnavailable: "Unavailable",
    time: "Time",
    gap: SHORE_GAP.en,
  },
  fr: {
    title: "PC Terre",
    intro: SHORE_INTRO.fr,
    loading: "Chargement des faits sourcés…",
    empty: "Aucun fait sourcé n’est encore disponible pour cette section.",
    notAPort:
      "Les faits de formalités sont enregistrés pour les ports d’entrée. Ce lieu n’est pas un port d’entrée.",
    clearanceTitle: "Formalités",
    depthTitle: "Profondeur",
    climatologyTitle: "Climatologie",
    kindMeasured: "Mesuré",
    kindComputed: "Calculé",
    kindUserInput: "Saisie utilisateur",
    kindUnavailable: "Indisponible",
    time: "Heure",
    gap: SHORE_GAP.fr,
  },
};
