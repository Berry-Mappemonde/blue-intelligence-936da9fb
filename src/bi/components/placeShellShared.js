import { DICT } from "../i18n";

export const PLACE_STRINGS = {
  en: {
    port: "Port of entry",
    expedition: "Berry-Mappemonde stopover",
    marina: "Marina",
    capitainerie: "Harbour office",
    science: "Science dataset point",
    climo: "Climatology cell",
    mpa: "Marine protected area",
    exact: "Exact location",
    areaCentre: "Centre of the dataset area (approximate)",
    sampled: "Climatology sample · nearest 0.25°",
    snapshot: "Snapshot",
    bundledSnapshot: "Bundled snapshot",
    locale: "en-GB",
    subset: "partial",
    partialHint: "Zoom in or search to see more.",
    // What the source sent, not the rows in the list ("Showing 250 of …" below it).
    shownOf: "Loaded {shown} of {total}",
    placesCount: "{total} places",
    placeCount: "1 place",
    savedCopy: "Offline copy ({date})",
    offlineHint:
      "The live list is still loading or unavailable. This is the copy shipped with the app.",
    loading: "Loading…",
    ok: "Available",
    "no-data": "No data",
    error: "Unavailable",
    retry: "Retry",
    close: "Close place",
    water: "USGS water",
    seismic: "Seismic & GNSS",
    tsunami: "Tsunami hazard screening",
    floods: "Floods (FloodNet)",
    datasets: "Datasets",
    papers: "Papers",
    context: "Climatology",
    local: "Temporary draft storage",
    unavailable: "Place unavailable in this preset",
    search: "Search places",
    portsSearchNoMatch:
      "No port of entry with this name in Blue Intelligence’s catalogue. The catalogue may be incomplete, so a port missing here can still be a port of entry. Check the country’s official sources.",
    portsSearchNoMatchPartial:
      "No matching port of entry in the ports loaded here, which are only part of Blue Intelligence’s catalogue. Clear the search, or try the EEZ Zones tab, or Anchorages in Marinas.",
    portsSearchClear: "Clear search",
    month: "Month",
    placeView: "Place view",
    ports: "Ports of entry",
    portsCount: "{n} ports",
    portsTagline: "Every number has a source. If we don’t know, we say so.",
    startHere: "Start here:",
    exports: "Exports & brief",
    unnamed: {
      port: "Unnamed port",
      marina: "Unnamed marina",
      mpa: "Unnamed protected area",
      // Same text as the map bubble for an office without a name.
      capitainerie: DICT.en.capitaineriesUnnamed,
    },
  },
  fr: {
    port: "Port d’entrée",
    expedition: "Escale Berry-Mappemonde",
    marina: "Marina",
    capitainerie: "Capitainerie",
    science: "Point d’un jeu de données scientifique",
    climo: "Cellule climatologique",
    mpa: "Aire marine protégée",
    exact: "Position exacte",
    areaCentre: "Centre de la zone du jeu de données (approximatif)",
    sampled: "Échantillon climatologique · 0,25° le plus proche",
    snapshot: "Instantané",
    bundledSnapshot: "Instantané intégré",
    locale: "fr-FR",
    subset: "partiel",
    partialHint: "Zoomez ou cherchez pour en voir plus.",
    // "Données" keeps the agreement right for marinas, aires and ports alike.
    shownOf: "Données chargées : {shown} sur {total}",
    placesCount: "{total} lieux",
    placeCount: "1 lieu",
    savedCopy: "Copie hors ligne ({date})",
    offlineHint:
      "La liste en direct est en cours de chargement ou indisponible. Voici la copie fournie avec l’application.",
    loading: "Chargement…",
    ok: "Disponible",
    "no-data": "Aucune donnée",
    error: "Indisponible",
    retry: "Réessayer",
    close: "Fermer le lieu",
    water: "Eau USGS",
    seismic: "Sismicité et GNSS",
    tsunami: "Criblage de l’aléa tsunami",
    floods: "Inondations (FloodNet)",
    datasets: "Jeux de données",
    papers: "Publications",
    context: "Climatologie",
    local: "Stockage temporaire du brouillon",
    unavailable: "Lieu indisponible dans cette région",
    search: "Rechercher un lieu",
    portsSearchNoMatch:
      "Aucun port d’entrée de ce nom dans le catalogue de Blue Intelligence. Ce catalogue peut être incomplet : un port absent ici peut quand même être un port d’entrée. Vérifiez auprès des sources officielles du pays.",
    portsSearchNoMatchPartial:
      "Aucun port d’entrée correspondant dans les ports chargés ici, qui ne sont qu’une partie du catalogue de Blue Intelligence. Effacez la recherche, ou essayez l’onglet Zones ZEE, ou Mouillages dans Marinas.",
    portsSearchClear: "Effacer la recherche",
    month: "Mois",
    placeView: "Vue du lieu",
    ports: "Ports d’entrée",
    portsCount: "{n} ports",
    portsTagline: "Chaque chiffre a une source. Quand on ne sait pas, on le dit.",
    startHere: "Commencer ici :",
    exports: "Exports et résumé",
    unnamed: {
      port: "Port sans nom",
      marina: "Marina sans nom",
      mpa: "Aire protégée sans nom",
      capitainerie: DICT.fr.capitaineriesUnnamed,
    },
  },
};

/** Visitor-facing count; the pipeline details stay available as a tooltip. */
export function snapshotSummary(snapshot, s) {
  const n = (value) => Number(value).toLocaleString(s.locale);
  const count = (template) =>
    template.replace("{shown}", n(snapshot.returned)).replace("{total}", n(snapshot.total));
  // "Loaded X of Y" already says the list is cut; the how-to sits in the tooltip.
  const size = snapshot.truncated
    ? count(s.shownOf)
    : count(snapshot.total === 1 ? s.placeCount : s.placesCount);
  // A bundled file is the fallback when the live relay failed: say so visibly, with its date.
  if (snapshot.storageScope !== "bundled") return size;
  const day = new Date(snapshot.generatedAt);
  const date = Number.isNaN(day.getTime())
    ? snapshot.generatedAt.slice(0, 10)
    : day.toLocaleDateString(s.locale, { day: "numeric", month: "short", timeZone: "UTC" });
  return `${size} · ${s.savedCopy.replace("{date}", date)}`;
}
/** Plain-language explanation shown on hover, followed by the pipeline details. */
export function snapshotTooltip(snapshot, s) {
  return [
    snapshot.storageScope === "bundled" ? s.offlineHint : null,
    snapshot.truncated ? s.partialHint : null,
    snapshotDetails(snapshot, s),
  ]
    .filter(Boolean)
    .join("\n");
}
export function snapshotDetails(snapshot, s) {
  return `${snapshot.storageScope === "bundled" ? s.bundledSnapshot : s.snapshot} ${snapshot.generatedAt.slice(0, 10)} · ${snapshot.version} · ${snapshot.returned}/${snapshot.total}`;
}

/**
 * A complete list says the name is not in Blue Intelligence's catalogue, which may be
 * incomplete. A partial list, or a list with no snapshot, says only part of it is loaded.
 */
export function portsSearchEmptyMessage(snapshot, s) {
  if (snapshot && snapshot.truncated === false) return s.portsSearchNoMatch;
  return s.portsSearchNoMatchPartial;
}

/**
 * Card type label: a harbour office opened from the Offices tab says so, not
 * "Marina"; a card opened from a Science item or a Climatology cell is not a
 * "Port of entry".
 */
export const placeTypeLabel = (place, s) => {
  if (place.bridgeKind === "capitainerie") return s.capitainerie;
  if (place.bridgeKind === "science") return s.science;
  if (place.bridgeKind === "climo") return s.climo;
  if (place.type === "expedition" || place.bridgeKind === "expedition") return s.expedition;
  return s[place.type];
};

/**
 * A port-type card that is an actual port, so it has an official clearance
 * section. toBridgedPlace gives every other bridged kind (Science, Climatology)
 * the "port" type too, so only plain ports and ports of entry count.
 */
/** Label over the card's coordinates: a dataset-area centre is not an exact place. */
export const placeCoordsLabel = (place, s) => (place?.areaCentre ? s.areaCentre : s.exact);

export const isOfficialPortCard = (place) =>
  place?.type === "port" && (!place.bridgeKind || place.bridgeKind === "eez-port");

/** Card title: the source's name, or the translated "unnamed" fallback for its kind. */
export function placeTitle(place, s) {
  if (place.bridgeKind === "capitainerie")
    return place.unnamed ? s.unnamed.capitainerie : place.name;
  return isUnnamed(place) ? s.unnamed[place.type] : place.name;
}

/** The source had no name, so the place's name fell back to its OpenStreetMap id ("way/525035692"). */
export const isUnnamed = (place) =>
  place.name === place.id && /^(node|way|relation)\//.test(place.id);

/**
 * Demo ports offered above the list. Matched by id first (stable across the
 * bundled and live lists), then by name, so a renamed or re-keyed port still shows.
 */
export const FEATURED_PORTS = [
  { label: "Road Town", id: "eaae5788-f777-4041-90bb-370360eefaa4", match: /^road town\b/i },
  { label: "Port Zante", id: "be435370-311d-4be6-b5c3-b72a19aeb70c", match: /^port zante\b/i },
];

/** The featured ports present in this list, in FEATURED_PORTS order; missing ones are skipped. */
export function featuredPorts(features) {
  const out = [];
  const used = new Set();
  for (const { label, id, match } of FEATURED_PORTS) {
    const f =
      features.find((x) => String(x?.properties?.id) === id) ??
      features.find((x) => match.test(String(x?.properties?.name ?? "")));
    if (f && !used.has(f)) {
      used.add(f);
      out.push({ label, feature: f });
    }
  }
  return out;
}
