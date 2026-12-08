/** EN/FR copy for the Saharan dust / SAL module. Keys match in both languages. */
export const SAL_DUST_COPY = {
  en: {
    notForNavigation: "Not for navigation",
    limitsHeading: "Limits",
    uncertainty:
      "Literature treats mineral-dust deposition as uncertain by about a factor of ten (Jickells et al., 2005, doi:10.1126/science.1105959). That factor is not applied as an error bar on F.",
    turbidity:
      "A link with water turbidity would be an association, not a cause. This module does not compute turbidity or a dust–turbidity correlation.",
    salSeasonNote:
      "Published descriptions of Caribbean African dust emphasize the summer transport season (Prospero & Mayol-Bracero, 2013, doi:10.1175/BAMS-D-12-00142.1). December values below are the returned observations, including when they are low.",
    lowDecember:
      "Low dust, PM and AOD values are shown as returned. They are not raised to a seasonal normal.",
    aodProductsDiffer:
      "AERONET AOD is the daily mean at 440 nm. CAMS AOD is the model optical depth at 550 nm. They are not substituted for each other.",
    recordedHeading: "Recorded public snapshots",
    recordedNote:
      "Numbers in this block are parsed from responses recorded from the public sources. They are not a live reading of this moment.",
    retrieved: "Recorded",
    liveHeading: "Live relay",
    liveNote:
      "Same-origin read-only relay. If the upstream does not answer, no value is filled in.",
    loading: "Loading…",
    unavailable: "Unavailable",
    noData: "No data",
    retry: "Retry",
    dust: "Dust",
    pm25: "PM2.5",
    pm10: "PM10",
    aod440: "AOD at 440 nm",
    aod550: "AOD at 550 nm",
    angstrom: "Ångström exponent (440–870 nm)",
    unitMissing: "Unit field empty in the source response",
    featuredHour: "Recorded CAMS hour 2026-12-04T00:00Z for the San Juan request",
    derivedLocal: "Derived local time (America/Puerto_Rico)",
    episodeHeading: "Dust episodes",
    episodeRule:
      "A day is a dust episode only when AOD at 440 nm is at least 0.4 and the 440–870 nm Ångström exponent is at most 0.2 (Kim et al., 2011, doi:10.5194/acp-11-10733-2011). Otherwise it is not an episode. If either value is missing, the day is unclassified.",
    episodeYes: "Dust episode",
    episodeNo: "Not an episode",
    episodeUnknown: "Unclassified",
    episodeCount: "Episode days",
    notEpisodeCount: "Days that are not episodes",
    unclassifiedCount: "Unclassified days",
    gaps: "Days in the requested window with no daily mean (not interpolated)",
    gapsNone: "Every day in the requested window has a row.",
    level15: "Level 1.5",
    level20: "Level 2.0",
    level20Empty:
      "Level 2.0 returned no table. That is a normal delay before the quality-assured release, not a zero AOD.",
    nearbyHeading: "Nearby AERONET sites",
    nearbyNote:
      "Barbados and Ragged_Point are listed as nearby sites. A name without a table is not given coordinates or optical depths.",
    loadSite: "Load this site",
    retrospectiveHeading: "Historical retrospective",
    retrospectiveNote:
      "AERONET Version 3 Level 2.0 daily means at Ragged_Point for June 2020, from the recorded public download. This is not the December 2026 series, and it has no dust mass for deposition.",
    depositionHeading: "Dry deposition",
    depositionFormula: "F = C · v_d",
    vdLabel: "Dry deposition velocity v_d (m/s)",
    vdAssumption: "Assumption slider. v_d is not measured here. Leave it empty and F stays empty.",
    vdInvalid: "v_d must be a finite number greater than or equal to 0.",
    fluxLabel: "Dry deposition flux F",
    fluxUnset: "F is not computed until you set v_d.",
    ironHeading: "Iron",
    ironAssumption:
      "Assumption: iron is 3.5% (0.035) of dust mass (Duce & Tindale, 1991, doi:10.4319/lo.1991.36.8.1715). This is not an iron measurement.",
    ironLabel: "Iron from dust mass",
    camsCell: "CAMS grid cell",
    requested: "Requested coordinates",
    queried: "Coordinates sent upstream (4 decimal degrees)",
    forecast: "Forecast hour",
    modelHour: "Model hour at or before the fetch",
    unlabelledHour: "Hour as returned (role not labelled on this recording)",
    source: "Source",
    contact: "File contact line",
    quality: "Data quality level",
    outsideWindow: "Returned outside the requested window",
    exportMatlab: "Download sal_dust.m",
    exportAeronet: "Download AERONET CSV",
    exportCams: "Download CAMS CSV",
    exportRetro: "Download June 2020 retrospective CSV",
    sitesHeading: "AERONET sites",
    referenceNotPlace:
      "AERONET rows are that site’s observations, not a sample at the selected coordinates.",
    citationKim:
      "Kim, D. et al. (2011), Atmos. Chem. Phys., 11, 10733–10741, doi:10.5194/acp-11-10733-2011.",
    citationIron:
      "Duce, R. A. & Tindale, N. W. (1991), Limnol. Oceanogr., 36(8), 1715–1726, doi:10.4319/lo.1991.36.8.1715.",
    citationJickells:
      "Jickells, T. D. et al. (2005), Science, 308, 67–71, doi:10.1126/science.1105959.",
    citationProspero:
      "Prospero, J. M. & Mayol-Bracero, O. L. (2013), Bull. Amer. Meteor. Soc., 94, 1329–1337, doi:10.1175/BAMS-D-12-00142.1.",
    citationOpenMeteo:
      "Open-Meteo Air Quality API, CAMS global domain: dust, PM2.5, PM10 and aerosol optical depth.",
    citationAeronet: "NASA AERONET Version 3 direct-sun daily means (AVG=20).",
    unitCmHint: "1 cm/s = 0.01 m/s. This is a unit conversion, not a recommended velocity.",
    workerFailed: "The worker did not return a result. No episode flag was guessed.",
    missing: "Missing",
    derivedDistance: "Derived distance",
    roundedDistance: "rounded to 0.1 km",
    dustZero:
      "Dust concentration is 0 in this hour, so the derived flux is 0 for any v_d you set. Zero is not a missing value.",
    measured: "Measured",
    derived: "Derived",
    userAssumption: "User assumption",
    livePlace: "CAMS at the selected place",
    reason_sentinel_minus_999: "Missing sentinel (−999)",
    reason_empty: "Empty",
    reason_non_finite: "Not a finite number",
    reason_sentinel_mm: "Missing sentinel (MM)",
    reason_sentinel_nan_token: "Missing sentinel (NaN)",
    reason_aod_missing: "AOD missing",
    reason_angstrom_missing: "Ångström exponent missing",
    reason_aod_and_angstrom_missing: "AOD and Ångström exponent missing",
    reason_vd_assumption_unset: "v_d assumption is not set",
    reason_vd_invalid: "v_d is not a usable assumption",
    reason_concentration_missing: "Concentration missing",
    reason_dust_mass_missing: "Dust mass missing",
    reason_no_table: "No data table",
    reason_bad_date: "Date could not be read",
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
    limitsHeading: "Limites",
    uncertainty:
      "La littérature tient le dépôt de poussière minérale pour incertain d’environ un facteur dix (Jickells et al., 2005, doi:10.1126/science.1105959). Ce facteur n’est pas appliqué comme barre d’erreur sur F.",
    turbidity:
      "Un lien avec la turbidité de l’eau serait une association, pas une cause. Ce module ne calcule ni la turbidité ni une corrélation poussière–turbidité.",
    salSeasonNote:
      "Les descriptions publiées de la poussière africaine aux Caraïbes insistent sur la saison de transport estivale (Prospero et Mayol-Bracero, 2013, doi:10.1175/BAMS-D-12-00142.1). Les valeurs de décembre ci-dessous sont les observations renvoyées, y compris lorsqu’elles sont basses.",
    lowDecember:
      "Les valeurs basses de poussière, de PM et d’AOD sont affichées telles qu’elles sont renvoyées. Elles ne sont pas relevées vers une normale saisonnière.",
    aodProductsDiffer:
      "L’AOD AERONET est la moyenne journalière à 440 nm. L’AOD CAMS est l’épaisseur optique du modèle à 550 nm. L’une ne remplace pas l’autre.",
    recordedHeading: "Instantanés publics enregistrés",
    recordedNote:
      "Les nombres de ce bloc sont lus dans des réponses enregistrées depuis les sources publiques. Ce n’est pas une lecture en direct de cet instant.",
    retrieved: "Enregistré",
    liveHeading: "Relais en direct",
    liveNote:
      "Relais en lecture seule sur la même origine. Si l’amont ne répond pas, aucune valeur n’est complétée.",
    loading: "Chargement…",
    unavailable: "Indisponible",
    noData: "Aucune donnée",
    retry: "Réessayer",
    dust: "Poussière",
    pm25: "PM2,5",
    pm10: "PM10",
    aod440: "AOD à 440 nm",
    aod550: "AOD à 550 nm",
    angstrom: "Exposant d’Ångström (440–870 nm)",
    unitMissing: "Champ d’unité vide dans la réponse source",
    featuredHour: "Heure CAMS enregistrée 2026-12-04T00:00Z pour la requête de San Juan",
    derivedLocal: "Heure locale dérivée (America/Puerto_Rico)",
    episodeHeading: "Épisodes de poussière",
    episodeRule:
      "Un jour est un épisode de poussière seulement si l’AOD à 440 nm vaut au moins 0.4 et si l’exposant d’Ångström 440–870 nm vaut au plus 0.2 (Kim et al., 2011, doi:10.5194/acp-11-10733-2011). Sinon ce n’est pas un épisode. Si l’une des deux valeurs manque, le jour n’est pas classé.",
    episodeYes: "Épisode de poussière",
    episodeNo: "Pas un épisode",
    episodeUnknown: "Non classé",
    episodeCount: "Jours d’épisode",
    notEpisodeCount: "Jours qui ne sont pas des épisodes",
    unclassifiedCount: "Jours non classés",
    gaps: "Jours de la fenêtre demandée sans moyenne journalière (non interpolés)",
    gapsNone: "Chaque jour de la fenêtre demandée a une ligne.",
    level15: "Niveau 1.5",
    level20: "Niveau 2.0",
    level20Empty:
      "Le niveau 2.0 n’a pas renvoyé de tableau. C’est un délai habituel avant la version qualifiée, pas une AOD nulle.",
    nearbyHeading: "Sites AERONET voisins",
    nearbyNote:
      "Barbados et Ragged_Point sont listés comme sites voisins. Un nom sans tableau n’a ni coordonnées ni épaisseurs optiques.",
    loadSite: "Charger ce site",
    retrospectiveHeading: "Rétrospective historique",
    retrospectiveNote:
      "Moyennes journalières AERONET version 3 niveau 2.0 à Ragged_Point pour juin 2020, depuis le téléchargement public enregistré. Ce n’est pas la série de décembre 2026, et elle ne contient pas de masse de poussière pour le dépôt.",
    depositionHeading: "Dépôt sec",
    depositionFormula: "F = C · v_d",
    vdLabel: "Vitesse de dépôt sec v_d (m/s)",
    vdAssumption:
      "Curseur d’hypothèse. v_d n’est pas mesuré ici. Laissez le champ vide et F reste vide.",
    vdInvalid: "v_d doit être un nombre fini supérieur ou égal à 0.",
    fluxLabel: "Flux de dépôt sec F",
    fluxUnset: "F n’est pas calculé tant que vous n’avez pas fixé v_d.",
    ironHeading: "Fer",
    ironAssumption:
      "Hypothèse : le fer représente 3,5 % (0,035) de la masse de poussière (Duce et Tindale, 1991, doi:10.4319/lo.1991.36.8.1715). Ce n’est pas une mesure du fer.",
    ironLabel: "Fer déduit de la masse de poussière",
    camsCell: "Maille CAMS",
    requested: "Coordonnées demandées",
    queried: "Coordonnées envoyées en amont (4 décimales)",
    forecast: "Heure de prévision",
    modelHour: "Heure de modèle à l’instant du relevé ou avant",
    unlabelledHour: "Heure telle que renvoyée (rôle non étiqueté sur cet enregistrement)",
    source: "Source",
    contact: "Ligne de contact du fichier",
    quality: "Niveau de qualité",
    outsideWindow: "Renvoyé hors de la fenêtre demandée",
    exportMatlab: "Télécharger sal_dust.m",
    exportAeronet: "Télécharger le CSV AERONET",
    exportCams: "Télécharger le CSV CAMS",
    exportRetro: "Télécharger le CSV rétrospectif de juin 2020",
    sitesHeading: "Sites AERONET",
    referenceNotPlace:
      "Les lignes AERONET sont les observations de ce site, pas un échantillon aux coordonnées sélectionnées.",
    citationKim:
      "Kim, D. et al. (2011), Atmos. Chem. Phys., 11, 10733–10741, doi:10.5194/acp-11-10733-2011.",
    citationIron:
      "Duce, R. A. et Tindale, N. W. (1991), Limnol. Oceanogr., 36(8), 1715–1726, doi:10.4319/lo.1991.36.8.1715.",
    citationJickells:
      "Jickells, T. D. et al. (2005), Science, 308, 67–71, doi:10.1126/science.1105959.",
    citationProspero:
      "Prospero, J. M. et Mayol-Bracero, O. L. (2013), Bull. Amer. Meteor. Soc., 94, 1329–1337, doi:10.1175/BAMS-D-12-00142.1.",
    citationOpenMeteo:
      "API Air Quality Open-Meteo, domaine global CAMS : poussière, PM2,5, PM10 et épaisseur optique des aérosols.",
    citationAeronet:
      "Moyennes journalières du soleil direct AERONET version 3 de la NASA (AVG=20).",
    unitCmHint: "1 cm/s = 0,01 m/s. C’est une conversion d’unités, pas une vitesse recommandée.",
    workerFailed: "Le worker n’a pas renvoyé de résultat. Aucun épisode n’a été deviné.",
    missing: "Manquant",
    derivedDistance: "Distance dérivée",
    roundedDistance: "arrondie au 0,1 km",
    dustZero:
      "La concentration de poussière est 0 pour cette heure, donc le flux dérivé est 0 pour toute v_d que vous fixez. Zéro n’est pas une valeur manquante.",
    measured: "Mesuré",
    derived: "Dérivé",
    userAssumption: "Hypothèse de l’utilisateur",
    livePlace: "CAMS au lieu sélectionné",
    reason_sentinel_minus_999: "Sentinelle manquante (−999)",
    reason_empty: "Vide",
    reason_non_finite: "Nombre non fini",
    reason_sentinel_mm: "Sentinelle manquante (MM)",
    reason_sentinel_nan_token: "Sentinelle manquante (NaN)",
    reason_aod_missing: "AOD manquante",
    reason_angstrom_missing: "Exposant d’Ångström manquant",
    reason_aod_and_angstrom_missing: "AOD et exposant d’Ångström manquants",
    reason_vd_assumption_unset: "L’hypothèse v_d n’est pas fixée",
    reason_vd_invalid: "v_d n’est pas une hypothèse utilisable",
    reason_concentration_missing: "Concentration manquante",
    reason_dust_mass_missing: "Masse de poussière manquante",
    reason_no_table: "Pas de tableau de données",
    reason_bad_date: "Date illisible",
  },
};

export function salDustCopy(lang) {
  return lang === "fr" ? SAL_DUST_COPY.fr : SAL_DUST_COPY.en;
}
