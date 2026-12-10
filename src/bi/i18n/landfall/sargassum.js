/** EN/FR copy for the sargassum drift module. Both languages define the same keys. */
export const sargassumStrings = {
  en: {
    notForNavigation: "Not for navigation",
    vesselPresetCaption: "Vessel preset (not used for depth or drift):",
    title: "Sargassum drift",
    intro:
      "Forward arrival risk from the latest AOML AFAI composite, advected with Open-Meteo currents and 10 m wind.",
    limits:
      "This is an arrival risk, not a beached mass. Cloudy or missing AFAI pixels stay empty and are never interpolated. There is no separate Stokes drift. Currents are model fields (MeteoFrance SMOC via Open-Meteo, documented spacing 0.08°, about 8 km), sampled on a server-chosen 0.3° grid and bilinearly interpolated only between finite nodes.",
    sources:
      "Sources: NOAA AOML / USF AFAI (1-, 3- and 7-day composites, doi:10.1016/j.rse.2015.05.022) and Open-Meteo Marine currents plus Forecast 10 m wind (SMOC doi:10.48670/moi-00016). No API key.",
    thresholdLabel: "AFAI seed threshold (slider)",
    thresholdHint:
      "Particles are seeded only on pixels strictly above this value. The cited default is Wang & Hu (2016) T0 = 1.79×10⁻⁴ (doi:10.1016/j.rse.2016.04.019), used here as a cutoff on the AOML field, not re-derived.",
    windageLabel: "Windage α (assumption slider)",
    windageHint:
      "User assumption, not a measurement. dx/dt = u_current + α·U₁₀. Zero uses currents only.",
    productLabel: "AFAI composite",
    product1: "1-day",
    product3: "3-day cumulative",
    product7: "7-day cumulative",
    run: "Run 7-day drift",
    running: "Running the particle cloud…",
    cancel: "Cancel",
    loading: "Loading…",
    error: "Unavailable",
    forcingRateLimit:
      "Currents are not available: too many requests right now. The 7-day drift stays off until a current field arrives. Try again in a minute.",
    retry: "Retry",
    outside:
      "Outside the AOML AFAI domain (0–38°N, 98–38°W). No field is requested and no risk is computed.",
    noParticles:
      "No particles: no finite AFAI pixel is above the threshold. Risk is not reported as zero.",
    arrivalNotMass: "Arrival risk, not a beached mass.",
    noStokes: "No separate Stokes drift.",
    cloudyRule: "Missing AFAI (null / NaN fill) is left empty. It is not interpolated.",
    derived: "derived",
    userAssumption: "user assumption",
    citedThreshold: "cited default (Wang & Hu 2016)",
    resetCited: "Reset threshold to 1.79×10⁻⁴",
    resetWindage: "Reset windage to 0",
    seededLabel: "Seeded particles",
    qualifyingLabel: "Pixels above threshold",
    truncatedSeeds: "Seed list is a deterministic subsample of the qualifying pixels (cap 250).",
    unresolvedLabel:
      "Unresolved (left the finite current grid or hit a missing sample; not counted as arrivals)",
    offshoreLabel: "Still offshore inside the grid",
    arrivedLabel: "Reached a coastal cell by day 7",
    startedInside: "Started inside a coastal cell",
    coastalCell:
      "A coastal cell is the documented SMOC cell (0.08°) centered on this place or on a marina/anchorage from the bounded snapshot. Reaching it is an arrival, not a beached mass.",
    targetHeading: "By coastal cell",
    noTargets:
      "No marina or anchorage in the bounded snapshot. The selected place is still a coastal cell.",
    placeKind: "Selected place",
    marinaKind: "Marina",
    anchorageKind: "Anchorage",
    exportMatlab: "Download sargassum_drift.m",
    exportAfai: "Download AFAI CSV",
    exportParticles: "Download particle CSV",
    afaiTime: "AFAI composite time",
    pixelCount: "AFAI pixels read",
    finiteCount: "Finite AFAI pixels",
    missingCount: "Missing AFAI pixels",
    clipped: "The request window was clipped to the AFAI domain.",
    timeBases:
      "The seed is the latest AFAI composite. Advection uses the Open-Meteo hourly forecast from its first hour, not a reanalysis of the composite window.",
    bilinearNote:
      "Between finite current or wind nodes the velocity is a bilinear sample (derived). A missing corner is not filled. Outside the node box the velocity is null.",
    workerFailed: "Drift computation failed.",
    cancelled: "Computation cancelled.",
    smocCell: "SMOC cell 0.08° (Open-Meteo documentation: about 8 km)",
    dayLabel: (day) => `${day}-day arrival`,
    coverageWindow: (half) =>
      `AFAI read: ±${half}° around the place on the native grid (server-chosen, no interpolation).`,
    forcingWindow: (step, halfSteps) =>
      `Current and wind nodes: ±${step * halfSteps}° at ${step}° spacing (server-chosen).`,
    forcingAsOf: (when, age) =>
      `Open-Meteo is busy. Showing the field fetched ${when} UTC (${age}).`,
    forecastStart: (when) =>
      `Arrival days count from ${when} UTC, the first hour of this field, not from now.`,
    recordedAsOf: (when, age) =>
      `Live Open-Meteo currents are not available right now. Showing the recorded Open-Meteo field fetched ${when} UTC (${age}), shipped with the app.`,
    recordedTooOld:
      "Currents are not available: the live Open-Meteo source is busy and no recent recorded field is available (the recorded field is more than 48 h past its first hour). The 7-day drift stays off. Try again in a minute.",
    dayLabelBy: (day, when) => `${day}-day arrival (by ${when} UTC)`,
  },
  fr: {
    notForNavigation: "Ne pas utiliser pour la navigation",
    vesselPresetCaption: "Exemple de navire (non utilisé pour un tirant d’eau ni pour la dérive) :",
    title: "Dérive des sargasses",
    intro:
      "Risque d’arrivée vers l’avant à partir du dernier composite AFAI de l’AOML, advecté avec les courants Open-Meteo et le vent à 10 m.",
    limits:
      "C’est un risque d’arrivée, pas une masse échouée. Les pixels AFAI nuageux ou manquants restent vides et ne sont jamais interpolés. Il n’y a pas de dérive de Stokes séparée. Les courants sont des champs de modèle (MeteoFrance SMOC via Open-Meteo, espacement documenté 0,08°, environ 8 km), échantillonnés sur une grille de 0,3° choisie par le serveur et interpolés de façon bilinéaire seulement entre des nœuds finis.",
    sources:
      "Sources : AFAI NOAA AOML / USF (composites 1, 3 et 7 jours, doi:10.1016/j.rse.2015.05.022) et courants Open-Meteo Marine plus vent à 10 m Forecast (SMOC doi:10.48670/moi-00016). Pas de clé d’API.",
    thresholdLabel: "Seuil de semis AFAI (curseur)",
    thresholdHint:
      "Les particules ne sont semées que sur les pixels strictement au-dessus de cette valeur. La valeur citée par défaut est le T0 de Wang et Hu (2016), 1,79×10⁻⁴ (doi:10.1016/j.rse.2016.04.019), utilisée ici comme seuil sur le champ AOML, sans être recalculée.",
    windageLabel: "Windage α (curseur d’hypothèse)",
    windageHint:
      "Hypothèse de l’utilisateur, pas une mesure. dx/dt = u_courant + α·U₁₀. Zéro n’utilise que les courants.",
    productLabel: "Composite AFAI",
    product1: "1 jour",
    product3: "Cumul 3 jours",
    product7: "Cumul 7 jours",
    run: "Lancer la dérive sur 7 jours",
    running: "Calcul du nuage de particules…",
    cancel: "Annuler",
    loading: "Chargement…",
    error: "Indisponible",
    forcingRateLimit:
      "Les courants ne sont pas disponibles : trop de demandes en ce moment. La dérive sur 7 jours reste arrêtée tant qu’aucun champ n’est arrivé. Réessayez dans une minute.",
    retry: "Réessayer",
    outside:
      "Hors du domaine AFAI de l’AOML (0–38°N, 98–38°O). Aucun champ n’est demandé et aucun risque n’est calculé.",
    noParticles:
      "Aucune particule : aucun pixel AFAI fini n’est au-dessus du seuil. Le risque n’est pas affiché comme nul.",
    arrivalNotMass: "Risque d’arrivée, pas une masse échouée.",
    noStokes: "Pas de dérive de Stokes séparée.",
    cloudyRule: "Un AFAI manquant (valeur nulle / NaN) reste vide. Il n’est pas interpolé.",
    derived: "dérivé",
    userAssumption: "hypothèse utilisateur",
    citedThreshold: "valeur citée (Wang et Hu 2016)",
    resetCited: "Réinitialiser le seuil à 1,79×10⁻⁴",
    resetWindage: "Réinitialiser le windage à 0",
    seededLabel: "Particules semées",
    qualifyingLabel: "Pixels au-dessus du seuil",
    truncatedSeeds:
      "La liste semée est un sous-échantillon déterministe des pixels au-dessus du seuil (plafond 250).",
    unresolvedLabel:
      "Non résolues (sortie de la grille de courant finie ou échantillon manquant ; non comptées comme des arrivées)",
    offshoreLabel: "Encore au large dans la grille",
    arrivedLabel: "Cellule côtière atteinte au jour 7",
    startedInside: "Départ déjà dans une cellule côtière",
    coastalCell:
      "Une cellule côtière est la cellule SMOC documentée (0,08°) centrée sur ce lieu ou sur une marina / un mouillage de l’instantané borné. L’atteindre est une arrivée, pas une masse échouée.",
    targetHeading: "Par cellule côtière",
    noTargets:
      "Aucune marina ni aucun mouillage dans l’instantané borné. Le lieu sélectionné reste une cellule côtière.",
    placeKind: "Lieu sélectionné",
    marinaKind: "Marina",
    anchorageKind: "Mouillage",
    exportMatlab: "Télécharger sargassum_drift.m",
    exportAfai: "Télécharger le CSV AFAI",
    exportParticles: "Télécharger le CSV des particules",
    afaiTime: "Heure du composite AFAI",
    pixelCount: "Pixels AFAI lus",
    finiteCount: "Pixels AFAI finis",
    missingCount: "Pixels AFAI manquants",
    clipped: "La fenêtre demandée a été rognée au domaine AFAI.",
    timeBases:
      "Le semis est le dernier composite AFAI. L’advection utilise la prévision horaire Open-Meteo depuis sa première heure, pas une réanalyse de la fenêtre du composite.",
    bilinearNote:
      "Entre des nœuds de courant ou de vent finis, la vitesse est un échantillon bilinéaire (dérivé). Un coin manquant n’est pas comblé. Hors du cadre des nœuds, la vitesse est nulle.",
    workerFailed: "Le calcul de dérive a échoué.",
    cancelled: "Calcul annulé.",
    smocCell: "Cellule SMOC 0,08° (documentation Open-Meteo : environ 8 km)",
    dayLabel: (day) => `Arrivée à ${day} jours`,
    coverageWindow: (half) =>
      `Lecture AFAI : ±${half}° autour du lieu sur la grille native (choisie par le serveur, sans interpolation).`,
    forcingWindow: (step, halfSteps) =>
      `Nœuds de courant et de vent : ±${step * halfSteps}° au pas de ${step}° (choisi par le serveur).`,
    forcingAsOf: (when, age) => `Open-Meteo est saturé. Champ récupéré le ${when} UTC (${age}).`,
    forecastStart: (when) =>
      `Les jours d'arrivée sont comptés depuis le ${when} UTC, première heure de ce champ, et non à partir de maintenant.`,
    recordedAsOf: (when, age) =>
      `Les courants Open-Meteo en direct ne sont pas disponibles pour le moment. Affichage du champ Open-Meteo enregistré, récupéré le ${when} UTC (${age}) et fourni avec l’application.`,
    recordedTooOld:
      "Les courants ne sont pas disponibles : la source Open-Meteo en direct est saturée et aucun champ enregistré récent n’est disponible (le champ enregistré a plus de 48 h depuis sa première heure). La dérive sur 7 jours reste arrêtée. Réessayez dans une minute.",
    dayLabelBy: (day, when) => `Arrivée à ${day} jours (d’ici le ${when} UTC)`,
  },
};

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTHS_FR = [
  "janv.",
  "févr.",
  "mars",
  "avr.",
  "mai",
  "juin",
  "juil.",
  "août",
  "sept.",
  "oct.",
  "nov.",
  "déc.",
];

export function formatForcingWhen(iso, lang) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.getUTCDate();
  const month = (lang === "fr" ? MONTHS_FR : MONTHS_EN)[date.getUTCMonth()];
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return lang === "fr" ? `${day} ${month} à ${hh}:${mm}` : `${day} ${month} ${hh}:${mm}`;
}

export function formatForcingAge(iso, nowMs, lang) {
  const fetched = Date.parse(iso);
  if (!Number.isFinite(fetched)) return "";
  const minutes = Math.max(0, Math.round((nowMs - fetched) / 60000));
  if (minutes < 60) return lang === "fr" ? `il y a ${minutes} min` : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return lang === "fr" ? `il y a ${hours} h` : `${hours} h ago`;
  const days = Math.round(hours / 24);
  return lang === "fr" ? `il y a ${days} j` : `${days} d ago`;
}

export function sargassumCopy(lang) {
  return lang === "fr" ? sargassumStrings.fr : sargassumStrings.en;
}
