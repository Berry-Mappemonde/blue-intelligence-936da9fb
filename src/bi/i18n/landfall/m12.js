/** UI copy for the M12 FAIR / ESSD bundle. Ledger fact labels stay on the facts. */
import { DEMO_VESSEL_LABEL } from "../../../lib/demo-vessel";
export const M12_I18N = {
  en: {
    title: "FAIR data paper bundle",
    notForNavigation: "Not for navigation",
    doiNote:
      "A bundle is not a DOI mint. This ZIP does not register a DOI and is not a peer-reviewed Earth System Science Data article.",
    intro:
      "ESSD-style FAIR bundle built only from Landfall Ledger facts present now. Absent facts keep their reason and are not filled.",
    notNavigableDepth:
      "No navigable depth is computed from ETOPO. Under-keel clearance is not computed in this bundle.",
    factsHeading: "Ledger facts",
    rowCountLabel: "Ledger rows",
    absentCountLabel: "Absent rows",
    noFacts:
      "The ledger has no facts yet. The bundle still lists every section and does not fill missing values.",
    absentHeading: "Absent facts",
    noAbsent: "No fact is absent.",
    reason: "Reason",
    kindMeasured: "measured",
    kindComputed: "derived",
    kindUserInput: "user input",
    kindUnavailable: "absent",
    demoUserInput: DEMO_VESSEL_LABEL.en,
    download: "Download FAIR bundle (.zip)",
    builtAt: "Bundle file",
    reproducibility: "The same ledger and the same timestamp produce a byte-identical ZIP.",
    error: "The bundle could not be built.",
    licence: "Licence",
    licenceUnstated: "Licence not stated on this fact",
    uncertainty: "Uncertainty",
    uncertaintyUnstated: "Uncertainty not reported",
    sources:
      "ODbL for OpenStreetMap, CC BY 4.0, United States public domain, and any dataset licence copied from a fact.",
    outsideLedger: "The Landfall Ledger is not available on this screen.",
    sentinelRemoved: "Sentinel removed",
  },
  fr: {
    title: "Paquet FAIR (article de données)",
    notForNavigation: "Ne pas utiliser pour la navigation",
    doiNote:
      "Un paquet n'est pas une attribution de DOI. Cette archive ZIP n'enregistre pas de DOI et n'est pas un article Earth System Science Data relu par des pairs.",
    intro:
      "Paquet FAIR au plan ESSD, construit seulement avec les faits du registre Landfall présents maintenant. Les faits absents gardent leur motif et ne sont pas complétés.",
    notNavigableDepth:
      "Aucune profondeur navigable n'est calculée depuis ETOPO. Le tirant d'eau sous quille n'est pas calculé dans ce paquet.",
    factsHeading: "Faits du registre",
    rowCountLabel: "Lignes du registre",
    absentCountLabel: "Lignes absentes",
    noFacts:
      "Le registre n'a encore aucun fait. Le paquet liste quand même chaque section et ne complète pas les valeurs manquantes.",
    absentHeading: "Faits absents",
    noAbsent: "Aucun fait n'est absent.",
    reason: "Motif",
    kindMeasured: "mesuré",
    kindComputed: "dérivé",
    kindUserInput: "entrée utilisateur",
    kindUnavailable: "absent",
    demoUserInput: DEMO_VESSEL_LABEL.fr,
    download: "Télécharger le paquet FAIR (.zip)",
    builtAt: "Fichier du paquet",
    reproducibility:
      "Le même registre et le même horodatage produisent un ZIP identique octet par octet.",
    error: "Le paquet n'a pas pu être construit.",
    licence: "Licence",
    licenceUnstated: "Licence non indiquée sur ce fait",
    uncertainty: "Incertitude",
    uncertaintyUnstated: "Incertitude non indiquée",
    sources:
      "ODbL pour OpenStreetMap, CC BY 4.0, domaine public des États-Unis, et toute licence de jeu de données copiée depuis un fait.",
    outsideLedger: "Le registre Landfall n'est pas disponible sur cet écran.",
    sentinelRemoved: "Sentinelle retirée",
  },
};

export function m12Copy(lang) {
  return lang === "fr" ? M12_I18N.fr : M12_I18N.en;
}
