/** EN/FR copy for the place CSV archive and the MATLAB Online link. */
export interface PlaceExportCopy {
  notForNavigation: string;
  allCsv: string;
  allCsvHint: string;
  matlabOnline: string;
  matlabSignIn: string;
  m8Csv: string;
  m8Nothing: string;
  zipFailed: string;
  placeLabel: string;
  present: string;
  absent: string;
  notLoaded: string;
  utf8Note: string;
  moduleM1: string;
  moduleM6: string;
  moduleM8: string;
  moduleM11: string;
  modulePortCall: string;
}

export const placeExportStrings: { en: PlaceExportCopy; fr: PlaceExportCopy } = {
  en: {
    notForNavigation: "Not for navigation",
    allCsv: "All CSVs for this place",
    allCsvHint:
      "The ZIP includes a CSV for each module that has measurements. A module that reported no measurement is named absent. A module that has not been opened is named not loaded.",
    matlabOnline:
      "Open the generic demo script from the GitHub repository in MATLAB Online.",
    matlabSignIn: "MathWorks asks for sign-in.",
    m8Csv: "Download M8 CSV",
    m8Nothing: "Nothing was computed for this place.",
    zipFailed: "The CSV archive could not be prepared. The place data on this card is unchanged.",
    placeLabel: "Place:",
    present: "present",
    absent: "absent",
    notLoaded: "not loaded (open the module, then export again)",
    utf8Note: "CSV files are UTF-8.",
    moduleM1: "M1",
    moduleM6: "M6",
    moduleM8: "M8",
    moduleM11: "M11",
    modulePortCall: "Port Call",
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
    allCsv: "Tous les CSV de ce lieu",
    allCsvHint:
      "L’archive ZIP contient un CSV pour chaque module qui a des mesures. Un module qui n’a signalé aucune mesure est nommé absent. Un module qui n’a pas été ouvert est nommé non chargé.",
    matlabOnline:
      "Ouvrir le script de démonstration générique du dépôt GitHub dans MATLAB Online.",
    matlabSignIn: "MathWorks demande une connexion.",
    m8Csv: "Télécharger le CSV M8",
    m8Nothing: "Rien n’a été calculé pour ce lieu.",
    zipFailed:
      "L’archive CSV n’a pas pu être préparée. Les données du lieu sur cette fiche sont inchangées.",
    placeLabel: "Lieu :",
    present: "présent",
    absent: "absent",
    notLoaded: "non chargé (ouvrez le module, puis exportez à nouveau)",
    utf8Note: "Les fichiers CSV sont en UTF-8.",
    moduleM1: "M1",
    moduleM6: "M6",
    moduleM8: "M8",
    moduleM11: "M11",
    modulePortCall: "Escale",
  },
};

export function placeExportCopy(lang: string | null | undefined): PlaceExportCopy {
  return lang === "fr" ? placeExportStrings.fr : placeExportStrings.en;
}
