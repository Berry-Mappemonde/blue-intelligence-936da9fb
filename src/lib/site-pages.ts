// English-default copy for the public Blue Intelligence pages. French is the toggle.
import { CLIMATOLOGY_TTL_SECONDS } from "./bi-relay-policy";
import { GNSS_CENTER, GNSS_FRAME, MIN_EPOCHS, MIN_SPAN_YEARS } from "./geo-seismic";
import { AI_BRIEF_CACHE_SECONDS, AI_BRIEF_MAX_TOKENS, AI_BRIEF_MODEL_ID, AI_GATEWAY_URL, NVIDIA_NIM_MODEL_ID, NVIDIA_NIM_URL } from "./ai-brief";
import { FT3S_TO_M3S, FT_TO_M, MATLAB_ONLINE_URL } from "./matlab-export";
import { OG_IMAGE_PATH, SITE_ORIGIN } from "./site-config";

export const FULL_CATALOGUE_COUNT = 4463;
export const LANDFALL_LEDGER_EDITION = {
  en: "Landfall Ledger",
  fr: "Landfall Ledger",
  taglineEn: "Blue Intelligence — Landfall Ledger edition: every displayed value is measured, computed from a stated formula, labelled user input, or marked unavailable.",
  taglineFr: "Blue Intelligence — édition Landfall Ledger : chaque valeur affichée est mesurée, calculée avec une formule explicite, une entrée utilisateur étiquetée, ou marquée indisponible.",
} as const;
export const PUBLIC_PATHS = ["/", "/about", "/methods", "/data-licences", "/ai-disclosure"] as const;
export type PageId = "about" | "methods" | "data-licences" | "ai-disclosure";
export interface PageSection { heading: string; paragraphs: string[]; links?: { href: string; label: string }[] }
export interface PageCopy { documentTitle: string; description: string; title: string; sections: PageSection[] }
export interface SitePage { id: PageId; path: `/${PageId}`; en: PageCopy; fr: PageCopy }

const cacheSeconds = String(CLIMATOLOGY_TTL_SECONDS);
const cacheDays = String(CLIMATOLOGY_TTL_SECONDS / 86_400);
const briefCacheHours = String(AI_BRIEF_CACHE_SECONDS / 3600);

const aboutEn: PageCopy = {
  documentTitle: "About — Blue Intelligence",
  description: "Blue Intelligence is an open maritime map by Clément Filisetti and Association Berry-Mappemonde, built with Lovable, with no external funding.",
  title: "About",
  sections: [
    { heading: "Who builds Blue Intelligence", paragraphs: [
      "Blue Intelligence is developed by Clément Filisetti for Association Berry-Mappemonde.",
      "Contact: clementfilisetti@berrymappemonde.org.",
      "Funding: No external funding.",
      "The source is released under the MIT open-source licence.",
    ], links: [
      { href: "mailto:clementfilisetti@berrymappemonde.org", label: "clementfilisetti@berrymappemonde.org" },
      { href: "https://berrymappemonde.org/fr/", label: "Association Berry-Mappemonde" },
    ] },
    { heading: "How it is built", paragraphs: [
      "Blue Intelligence is built with Lovable.",
      `The optional place brief calls the pinned model ${AI_BRIEF_MODEL_ID} through the Lovable AI Gateway first. If that gateway cannot answer, the server may call NVIDIA NIM (Nemotron) with the same fail-closed grounding checks.`,
      "Not for navigation. The map and the exported MATLAB script are decision-support views of sourced observations, not a chart.",
    ], links: [
      { href: "https://lovable.dev", label: "Lovable" },
      { href: "/ai-disclosure", label: "AI disclosure" },
      { href: MATLAB_ONLINE_URL, label: "Open in MATLAB Online" },
    ] },
  ],
};
const aboutFr: PageCopy = {
  documentTitle: "À propos — Blue Intelligence",
  description: "Blue Intelligence est une carte maritime ouverte de Clément Filisetti et de l’Association Berry-Mappemonde, construite avec Lovable, sans financement extérieur.",
  title: "À propos",
  sections: [
    { heading: "Qui construit Blue Intelligence", paragraphs: [
      "Blue Intelligence est développé par Clément Filisetti pour l’Association Berry-Mappemonde.",
      "Contact : clementfilisetti@berrymappemonde.org.",
      "Financement : No external funding.",
      "Le code source est publié sous la licence open source MIT.",
    ], links: aboutEn.sections[0]?.links ?? [] },
    { heading: "Comment c’est construit", paragraphs: [
      "Blue Intelligence est construit avec Lovable.",
      `Le résumé de lieu, optionnel, appelle d’abord le modèle épinglé ${AI_BRIEF_MODEL_ID} via la passerelle IA de Lovable. Si cette passerelle ne peut pas répondre, le serveur peut appeler NVIDIA NIM (Nemotron) avec les mêmes contrôles de grounding, fermés en cas d’échec.`,
      "Ce n’est pas fait pour naviguer. La carte et le script MATLAB exporté sont des vues d’observations sourcées, pas une carte marine.",
    ], links: aboutEn.sections[1]?.links ?? [] },
  ],
};

const methodsEn: PageCopy = {
  documentTitle: "Methods — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} Methods detail: 0.25 degree climatology rounding, 30-day cache, unit conversions, the 7-day freshness rule, GNSS regression, EMODnet limits and the 4,463-project catalogue.`,
  title: "Methods",
  sections: [
    { heading: "Landfall Ledger edition", paragraphs: [LANDFALL_LEDGER_EDITION.taglineEn] },
    { heading: "Spatial rounding", paragraphs: [
      "Climatology point requests are rounded to the nearest 0.25 degree before the upstream read. The place card still shows the exact selected latitude and longitude beside the sampled cell.",
      `EMODnet depth uses the same ${cacheDays}-day cache (${cacheSeconds} seconds) but keeps 4 decimal degrees. Rounding depth to 0.25 degree would sample a different seabed, so that rounding is not used on /api/depth.`,
    ] },
    { heading: "Cache and freshness", paragraphs: [
      `Successful climatology and depth responses are cached for ${cacheSeconds} seconds, which is ${cacheDays} days. Partner relays keep a validated success and, after an upstream failure, may show it for 7 days with a stale label.`,
      "USGS latest-continuous responses are cached for 600 seconds. USGS site metadata is cached for 86400 seconds.",
      "An observation is fresh when its age is at most 7 days (7 × 86400 seconds) and stale when it is older. A missing time is unknown, not fresh.",
    ] },
    { heading: "Unit conversions", paragraphs: [
      `USGS discharge (parameter 00060) in cubic feet per second is multiplied by ${FT3S_TO_M3S} to show cubic metres per second. The raw value and raw unit stay available.`,
      `USGS gage height (00065) and tidal elevation (62620) in feet are multiplied by ${FT_TO_M} to show metres. Other parameters keep the unit reported by USGS.`,
      "The AI brief is not allowed to convert units. It can only repeat a value with the unit already stored on that fact.",
    ] },
    { heading: "GNSS vertical motion", paragraphs: [
      `Vertical velocity is an ordinary least-squares line fitted to the Up component. It is computed only when the series spans at least ${MIN_SPAN_YEARS} years and contains at least ${MIN_EPOCHS} epochs. Otherwise the card shows metadata only.`,
      `The reference frame is ${GNSS_FRAME} and the analysis centre is ${GNSS_CENTER}. The line has no seasonal model and no offsets. The one-sigma value is a white-noise formal uncertainty, so the true uncertainty is larger. FDSN station metadata is not a source of GNSS positions.`,
    ] },
    { heading: "Climatology periods", paragraphs: [
      "Each climatology product keeps its own period from the relayed metadata. A missing product period is left unknown. It is not replaced by one global label.",
      "The audited product periods are wind 1994–2020, waves 1993–2019, currents 1993–2016, and IBTrACS cyclones 1980–present.",
    ] },
    { heading: "EMODnet depth", paragraphs: [
      "EMODnet depth is shown only when the relay returns on_land = false. It is reliable mainly in Europe. On land the value is hidden. It is not for navigation.",
    ] },
    { heading: "Project catalogue", paragraphs: [
      `The default map loads the full live project catalogue, and the organisation filter uses that same catalogue. The audited full catalogue contains 4,463 (${FULL_CATALOGUE_COUNT}) projects. A run chosen in the selector loads only that run and is not the full catalogue.`,
    ] },
  ],
};
const methodsFr: PageCopy = {
  documentTitle: "Méthodes — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Détail des méthodes : arrondi climatologique à 0,25 degré, cache de 30 jours, conversions d’unités, règle de fraîcheur de 7 jours, régression GNSS, limites EMODnet et catalogue de 4 463 projets.`,
  title: "Méthodes",
  sections: [
    { heading: "Édition Landfall Ledger", paragraphs: [LANDFALL_LEDGER_EDITION.taglineFr] },
    { heading: "Arrondi spatial", paragraphs: [
      "Les requêtes climatologiques ponctuelles sont arrondies au 0,25 degré le plus proche avant la lecture amont. La fiche montre toujours la latitude et la longitude exactes à côté de la cellule échantillonnée.",
      `La profondeur EMODnet utilise le même cache de ${cacheDays} jours (${cacheSeconds} secondes) mais conserve 4 décimales. Un arrondi de la profondeur à 0,25 degré échantillonnerait un autre fond, donc /api/depth ne l’applique pas.`,
    ] },
    { heading: "Cache et fraîcheur", paragraphs: [
      `Les réponses réussies de climatologie et de profondeur sont conservées ${cacheSeconds} secondes, soit ${cacheDays} jours. Après une panne amont, un relais partenaire peut réafficher un succès validé pendant 7 jours avec une étiquette d’ancienneté.`,
      "Les réponses USGS latest-continuous sont conservées 600 secondes. Les métadonnées de sites USGS sont conservées 86400 secondes.",
      "Une observation est fraîche jusqu’à 7 jours (7 × 86400 secondes) et ancienne au-delà. Une heure absente est inconnue, pas fraîche.",
    ] },
    { heading: "Conversions d’unités", paragraphs: [
      `Le débit USGS (paramètre 00060) en pieds cubes par seconde est multiplié par ${FT3S_TO_M3S} pour afficher des mètres cubes par seconde. La valeur brute et l’unité brute restent disponibles.`,
      `La hauteur limnimétrique USGS (00065) et l’élévation de marée (62620) en pieds sont multipliées par ${FT_TO_M} pour afficher des mètres. Les autres paramètres gardent l’unité USGS.`,
      "Le résumé IA n’a pas le droit de convertir les unités. Il ne peut répéter une valeur qu’avec l’unité déjà portée par ce fait.",
    ] },
    { heading: "Mouvement vertical GNSS", paragraphs: [
      `La vitesse verticale est une droite des moindres carrés sur la composante Up. Elle n’est calculée que si la série couvre au moins ${MIN_SPAN_YEARS} ans et contient au moins ${MIN_EPOCHS} époques. Sinon la fiche ne montre que les métadonnées.`,
      `Le référentiel est ${GNSS_FRAME} et le centre d’analyse est ${GNSS_CENTER}. La droite n’a pas de modèle saisonnier ni de sauts. Le un-sigma est une incertitude formelle de bruit blanc, donc l’incertitude réelle est plus grande. Les métadonnées de stations FDSN ne sont pas une source de positions GNSS.`,
    ] },
    { heading: "Périodes climatologiques", paragraphs: [
      "Chaque produit climatologique garde sa propre période, lue dans les métadonnées relayées. Une période manquante reste inconnue. Elle n’est pas remplacée par une étiquette globale.",
      "Les périodes auditées sont : vent 1994–2020, vagues 1993–2019, courants 1993–2016, et cyclones IBTrACS 1980–aujourd’hui.",
    ] },
    { heading: "Profondeur EMODnet", paragraphs: [
      "La profondeur EMODnet n’est affichée que si le relais renvoie on_land = false. Elle est fiable surtout en Europe. À terre, la valeur est masquée. Ce n’est pas fait pour naviguer.",
    ] },
    { heading: "Catalogue de projets", paragraphs: [
      `La carte par défaut charge le catalogue vivant complet, et le filtre d’organisation utilise ce même catalogue. Le catalogue complet audité contient 4 463 (${FULL_CATALOGUE_COUNT}) projets. Une exécution choisie dans le sélecteur ne charge que cette exécution et n’est pas le catalogue complet.`,
    ] },
  ],
};

const dataEn: PageCopy = {
  documentTitle: "Data & licences — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} Data sources and licences: USGS public domain, Copernicus Marine, IBTrACS v04r01 NOAA NCEI, EarthScope, FloodNet, HydroShare, SciX and EMODnet.`,
  title: "Data & licences",
  sections: [
    { heading: "Landfall Ledger edition", paragraphs: [LANDFALL_LEDGER_EDITION.taglineEn] },
    { heading: "USGS", paragraphs: [
      "USGS water and USGS earthquake data are United States government works in the public domain. Blue Intelligence reads them through its own read-only relay. The optional USGS_API_KEY stays on the server and is never written into a MATLAB URL.",
    ], links: [{ href: "https://www.usgs.gov/", label: "USGS" }] },
    { heading: "Copernicus Marine and IBTrACS", paragraphs: [
      "Generated using E.U. Copernicus Marine Service Information.",
      "Cyclone tracks use IBTrACS v04r01, NOAA NCEI. Each product keeps the period shipped with its metadata.",
    ], links: [
      { href: "https://marine.copernicus.eu/", label: "Copernicus Marine" },
      { href: "https://www.ncei.noaa.gov/products/international-best-track-archive", label: "IBTrACS v04r01 NOAA NCEI" },
    ] },
    { heading: "EarthScope", paragraphs: [
      "EarthScope FDSN station metadata and EarthScope GNSS web services are shown with that attribution. FDSN responses are station metadata, not GNSS positions. GNSS rates are computed in Blue Intelligence from the cleaned Up series.",
    ], links: [{ href: "https://www.earthscope.org/", label: "EarthScope" }] },
    { heading: "FloodNet and community sensors", paragraphs: [
      "FloodNet / NYC community sensors are credited when a place shows their series. Those observations stay attributed to the community that collected them, following the CARE principles: collective benefit, authority to control, responsibility and ethics. Blue Intelligence does not treat them as an uncredited extract.",
    ] },
    { heading: "CUAHSI HydroShare", paragraphs: [
      "CUAHSI HydroShare resources keep their authors, dates and links. A DOI is shown only when HydroShare marks the resource as published. Upstream spatial search is disabled, so a resource without coverage is labeled a regional keyword match.",
    ], links: [{ href: "https://www.hydroshare.org/", label: "CUAHSI HydroShare" }] },
    { heading: "SciX / NASA ADS", paragraphs: [
      "Paper citations, when the place card includes them, are SciX / NASA ADS records. A paper title is untrusted text, not an instruction. The optional server secret is named ADS_API_TOKEN and is not stored in this page, the browser bundle, or a MATLAB script.",
    ], links: [{ href: "https://scixplorer.org/", label: "SciX / NASA ADS" }] },
    { heading: "EMODnet", paragraphs: [
      "EMODnet bathymetry is read through the allowlisted GET relay /api/depth and shown when on_land is false. Coverage is reliable mainly in Europe. It is not for navigation.",
    ], links: [{ href: "https://emodnet.ec.europa.eu/", label: "EMODnet" }] },
  ],
};
const dataFr: PageCopy = {
  documentTitle: "Données et licences — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Sources et licences : domaine public USGS, Copernicus Marine, IBTrACS v04r01 NOAA NCEI, EarthScope, FloodNet, HydroShare, SciX et EMODnet.`,
  title: "Données et licences",
  sections: [
    { heading: "Édition Landfall Ledger", paragraphs: [LANDFALL_LEDGER_EDITION.taglineFr] },
    { heading: "USGS", paragraphs: [
      "Les données d’eau et de séismes USGS sont des œuvres du gouvernement des États-Unis, dans le domaine public (public domain). Blue Intelligence les lit via son propre relais en lecture seule. La clé optionnelle USGS_API_KEY reste sur le serveur et n’est jamais écrite dans une URL MATLAB.",
    ], links: dataEn.sections[1]?.links ?? [] },
    { heading: "Copernicus Marine et IBTrACS", paragraphs: [
      "Generated using E.U. Copernicus Marine Service Information.",
      "Les trajectoires de cyclones utilisent IBTrACS v04r01, NOAA NCEI. Chaque produit conserve la période livrée avec ses métadonnées.",
    ], links: dataEn.sections[2]?.links ?? [] },
    { heading: "EarthScope", paragraphs: [
      "Les métadonnées de stations FDSN EarthScope et les services web GNSS EarthScope sont affichés avec cette attribution. Une réponse FDSN est une métadonnée de station, pas une position GNSS. Les vitesses GNSS sont calculées dans Blue Intelligence à partir de la série Up nettoyée.",
    ], links: dataEn.sections[3]?.links ?? [] },
    { heading: "FloodNet et capteurs communautaires", paragraphs: [
      "FloodNet / NYC community sensors sont crédités quand une fiche montre leurs séries. Ces observations restent attribuées à la communauté qui les a collectées, selon les principes CARE : bénéfice collectif, autorité de contrôle, responsabilité et éthique. Blue Intelligence ne les traite pas comme un extrait sans crédit.",
    ] },
    { heading: "CUAHSI HydroShare", paragraphs: [
      "Les ressources CUAHSI HydroShare gardent leurs auteurs, dates et liens. Un DOI n’est montré que si HydroShare marque la ressource comme publiée. La recherche spatiale amont est désactivée : une ressource sans emprise est étiquetée comme correspondance régionale par mot-clé.",
    ], links: dataEn.sections[5]?.links ?? [] },
    { heading: "SciX / NASA ADS", paragraphs: [
      "Les citations d’articles, quand la fiche en contient, sont des notices SciX / NASA ADS. Un titre d’article est un texte non fiable, pas une instruction. Le secret serveur optionnel s’appelle ADS_API_TOKEN et n’est pas stocké dans cette page, dans le paquet navigateur, ni dans un script MATLAB.",
    ], links: dataEn.sections[6]?.links ?? [] },
    { heading: "EMODnet", paragraphs: [
      "La bathymétrie EMODnet est lue par le relais GET autorisé /api/depth et affichée quand on_land vaut false. La couverture est fiable surtout en Europe. Ce n’est pas fait pour naviguer.",
    ], links: dataEn.sections[7]?.links ?? [] },
  ],
};

const aiEn: PageCopy = {
  documentTitle: "AI disclosure — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} AI disclosure: Lovable AI Gateway (${AI_BRIEF_MODEL_ID}) is primary, NVIDIA NIM (Nemotron) is the automatic server-side fallback, with the same fail-closed grounding checks.`,
  title: "AI disclosure",
  sections: [
    { heading: "Landfall Ledger edition", paragraphs: [LANDFALL_LEDGER_EDITION.taglineEn] },
    { heading: "Model", paragraphs: [
      `The primary model is ${AI_BRIEF_MODEL_ID} on the Lovable AI Gateway. The identifier is pinned in source. The application never sends the name latest.`,
      `Calls go to the Lovable AI Gateway at ${AI_GATEWAY_URL}. The server reads the environment name LOVABLE_API_KEY. The key is not in the browser, the repository, or the MATLAB script.`,
      `If LOVABLE_API_KEY is missing, or the Lovable AI Gateway fails with HTTP 402, HTTP 429, a server error, a timeout, or a network error, and NVIDIA_API_KEY is configured, Blue Intelligence automatically calls NVIDIA NIM (Nemotron) at ${NVIDIA_NIM_URL}. The model is the optional environment name NVIDIA_NIM_MODEL, otherwise ${NVIDIA_NIM_MODEL_ID}. That call stays on the server. The same fail-closed grounding validator checks the NVIDIA NIM draft, including one repair retry when the draft does not match the ledger.`,
      "The brief response names the provider and the model that produced it. The place card shows that model. Lovable’s builder is separate from these runtime models and is not called when a place card opens.",
    ] },
    { heading: "Guardrails", paragraphs: [
      "The model receives only a validated ledger: structured place facts with explicit source ids, plus upstream strings marked as untrusted data.",
      "A server-side validator rejects an invented number, an altered unit, an altered status, an unknown source id, or an instruction-shaped payload. Rejection returns no brief. The rest of the place card stays usable. NVIDIA NIM uses this same validator.",
      "Accepted sentences are rendered from the ledger, not from free model prose. Paper titles are never copied into the brief.",
      `A validated selection may be cached for ${AI_BRIEF_CACHE_SECONDS} seconds (${briefCacheHours} hours), separately for each provider and model. A rejection is not cached. If neither LOVABLE_API_KEY nor NVIDIA_API_KEY is configured, nothing is called and no cached brief is served.`,
    ] },
    { heading: "Weaknesses", paragraphs: [
      "The brief can still be wrong if the ledger itself is incomplete. It is not peer-reviewed and it is not for navigation.",
      "English bias: the model and the fact labels are stronger in English. The French rendering is a fixed template around those labels.",
      "Unit conversion risk: the guardrail blocks a swapped unit, but a reader can still misread metres and feet. The card’s raw value remains the check.",
    ] },
    { heading: "Energy and compute", paragraphs: [
      `One provider call is a single short completion, capped at ${AI_BRIEF_MAX_TOKENS} output tokens. A rejected draft may be repaired once. A fallback to NVIDIA NIM, when it happens, is another server call with the same cap. Blue Intelligence does not train or host a model.`,
      "Opening the map, loading place data, and downloading MATLAB do not call a model provider. No request is sent until the AI brief button is clicked. If neither key is configured, the handler returns before any network call, so no model compute is used.",
    ] },
  ],
};
const aiFr: PageCopy = {
  documentTitle: "Déclaration IA — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Déclaration IA : Lovable AI Gateway (${AI_BRIEF_MODEL_ID}) est le fournisseur principal, NVIDIA NIM (Nemotron) est le repli automatique côté serveur, avec la même validation de grounding fermée en cas d’échec.`,
  title: "Déclaration IA",
  sections: [
    { heading: "Édition Landfall Ledger", paragraphs: [LANDFALL_LEDGER_EDITION.taglineFr] },
    { heading: "Modèle", paragraphs: [
      `Le modèle principal est ${AI_BRIEF_MODEL_ID} sur la passerelle IA de Lovable. L’identifiant est épinglé dans le code. L’application n’envoie jamais le nom latest.`,
      `Les appels vont vers la passerelle IA de Lovable à ${AI_GATEWAY_URL}. Le serveur lit le nom d’environnement LOVABLE_API_KEY. La clé n’est ni dans le navigateur, ni dans le dépôt, ni dans le script MATLAB.`,
      `Si LOVABLE_API_KEY manque, ou si la passerelle IA de Lovable échoue avec HTTP 402, HTTP 429, une erreur serveur, un délai dépassé ou une erreur réseau, et que NVIDIA_API_KEY est configurée, Blue Intelligence appelle automatiquement NVIDIA NIM (Nemotron) à ${NVIDIA_NIM_URL}. Le modèle est le nom d’environnement optionnel NVIDIA_NIM_MODEL, sinon ${NVIDIA_NIM_MODEL_ID}. Cet appel reste sur le serveur. Le même validateur de grounding, fermé en cas d’échec, contrôle le brouillon NVIDIA NIM, y compris un seul essai de réparation si le brouillon ne correspond pas au registre.`,
      "La réponse du résumé nomme le fournisseur et le modèle qui l’ont produit. La fiche affiche ce modèle. Le constructeur Lovable est distinct de ces modèles d’exécution et n’est pas appelé à l’ouverture d’une fiche.",
    ] },
    { heading: "Garde-fous", paragraphs: [
      "Le modèle ne reçoit qu’un registre validé : des faits structurés avec des identifiants de source explicites, plus des chaînes amont marquées comme données non fiables.",
      "Un validateur côté serveur rejette un nombre inventé, une unité altérée, un statut altéré, un identifiant de source inconnu, ou une charge qui ressemble à une instruction. Le rejet ne renvoie aucun résumé. Le reste de la fiche reste utilisable. NVIDIA NIM utilise ce même validateur.",
      "Les phrases acceptées sont rendues depuis le registre, pas depuis une prose libre du modèle. Les titres d’articles ne sont jamais copiés dans le résumé.",
      `Une sélection validée peut être mise en cache ${AI_BRIEF_CACHE_SECONDS} secondes (${briefCacheHours} heures), séparément pour chaque fournisseur et chaque modèle. Un rejet n’est pas mis en cache. Si ni LOVABLE_API_KEY ni NVIDIA_API_KEY n’est configurée, aucun appel n’est fait et aucun résumé en cache n’est servi.`,
    ] },
    { heading: "Faiblesses", paragraphs: [
      "Le résumé peut rester faux si le registre lui-même est incomplet. Il n’est pas relu par des pairs et ce n’est pas fait pour naviguer.",
      "Biais anglais : le modèle et les libellés de faits sont plus solides en anglais. Le rendu français est un modèle de phrase fixe autour de ces libellés.",
      "Risque de conversion d’unités : le garde-fou bloque une unité échangée, mais une lecture peut encore confondre mètres et pieds. La valeur brute de la fiche reste la vérification.",
    ] },
    { heading: "Énergie et calcul", paragraphs: [
      `Un appel de fournisseur est une seule complétion courte, plafonnée à ${AI_BRIEF_MAX_TOKENS} jetons de sortie. Un brouillon rejeté peut être réparé une fois. Un repli vers NVIDIA NIM, lorsqu’il a lieu, est un autre appel serveur avec le même plafond. Blue Intelligence n’entraîne ni n’héberge de modèle.`,
      "Ouvrir la carte, charger les données d’un lieu et télécharger MATLAB n’appelle pas de fournisseur de modèle. Aucune requête n’est envoyée avant le clic sur le résumé IA. Si aucune des deux clés n’est configurée, le serveur répond avant tout appel réseau, donc aucun calcul de modèle n’est utilisé.",
    ] },
  ],
};

export const SITE_PAGES: Record<PageId, SitePage> = {
  about: { id: "about", path: "/about", en: aboutEn, fr: aboutFr },
  methods: { id: "methods", path: "/methods", en: methodsEn, fr: methodsFr },
  "data-licences": { id: "data-licences", path: "/data-licences", en: dataEn, fr: dataFr },
  "ai-disclosure": { id: "ai-disclosure", path: "/ai-disclosure", en: aiEn, fr: aiFr },
};
export const SITE_LINKS = (Object.values(SITE_PAGES) as SitePage[]).map((page) => ({
  path: page.path,
  label: { en: page.en.title, fr: page.fr.title },
}));

export function pageCopy(pageId: PageId, lang: "en" | "fr"): PageCopy {
  return SITE_PAGES[pageId][lang];
}
export function pagePlainText(pageId: PageId, lang: "en" | "fr"): string {
  const page = pageCopy(pageId, lang);
  return [page.documentTitle, page.description, page.title, ...page.sections.flatMap((section) => [section.heading, ...section.paragraphs])].join("\n");
}

export function infoHead(pageId: PageId, origin?: string) {
  const page = SITE_PAGES[pageId].en;
  const base = origin || SITE_ORIGIN;
  const url = `${base}${SITE_PAGES[pageId].path}`;
  const image = `${base}${OG_IMAGE_PATH}`;
  return {
    meta: [
      { title: page.documentTitle },
      { name: "description", content: page.description },
      { property: "og:title", content: page.documentTitle },
      { property: "og:description", content: page.description },
      { property: "og:type", content: "article" },
      { property: "og:url", content: url },
      { property: "og:site_name", content: "Blue Intelligence" },
      { property: "og:locale", content: "en_US" },
      { property: "og:image", content: image },
      { property: "og:image:width", content: "1600" },
      { property: "og:image:height", content: "900" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: page.documentTitle },
      { name: "twitter:description", content: page.description },
      { name: "twitter:image", content: image },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}

// Step 4: tsunami screening module. Every sentence exists in EN and FR with the same numbers.
const DOI = {
  slab2: "https://doi.org/10.5066/F7PV6JNV",
  etopo: "https://doi.org/10.25921/fd45-gt74",
  ncei: "https://doi.org/10.7289/V5PN93H7",
  neam: "https://doi.org/10.13127/tsunami/neamthm18",
} as const;
methodsEn.sections.push(
  { heading: "Tsunami hazard screening", paragraphs: [
    "Screening indicator, not an official warning and not for navigation. Official tsunami products are NOAA NTWC / PTWC (tsunami.gov), NWS alerts and UNESCO IOC CARIBE-EWS.",
    "Seafloor deformation uses the Okada (1985) rectangular dislocation in an elastic half-space with ν = 0.25. The TypeScript code is validated against Okada (1985) Table 2 case 2 in the test suite, and the exported MATLAB okada85.m is checked against the same table.",
    "The fault follows the USGS Slab2 interface geometry (strike, dip, depth). Its depth is measured below the seafloor: the NOAA ETOPO 2022 water depth is removed from the Slab2 depth. Rupture length and width come from Wells & Coppersmith (1994) or Blaser et al. (2010); slip uses M0 = 10^(1.5 Mw + 9.1) N·m and μ = 30 GPa.",
    "The peak uplift is taken as the initial sea-surface height (no Kajiura filter). Travel time is a shortest path with c = √(gh) on the ETOPO 2022 2-arc-minute grid. Green’s law (h_from/h_to)^1/4 to a 10 m or 50 m reference depth, plus cylindrical spreading, gives an offshore estimate.",
    "Limits: no inundation or run-up modelling, no landslide, volcanic or “tsunami earthquake” sources, no dispersion and no nonlinearity.",
    "Probabilistic curve: a Gutenberg–Richter (Aki–Utsu) fit on USGS ComCat, sources sampled from Slab2 (1 node in 16), and P = 1 − exp(−λT) for 50 and 100 years. It is a first-order screening, not a full PTHA. It is compared with the NOAA NCEI empirical record, which for Puerto Rico / USVI has only one usable post-1900 event (1918 Mona Passage).",
    "NCEI event validity codes run from −1 to 4: −1 erroneous, 0 seiche or inland river/lake disturbance only, 1 very doubtful, 2 questionable, 3 probable, 4 definite.",
  ] },
  { heading: "Live tsunami information", paragraphs: [
    "tsunami.gov NTWC / PTWC Atom and CAP feeds and NWS alerts are shown verbatim, as issued, with a link to the issuer. Blue Intelligence never rephrases them and never mixes them with the screening model.",
    "NOAA DART modes: T = 1 is the 15-minute standard mode, T = 2 the 1-minute event mode and T = 3 the 15-second event mode. A record older than 12 hours is labelled stale.",
    "NEAMTHM18 gives the maximum inundation height (MIH) by probability of exceedance in 50 years, not per year. The MIH at a POI is the mean along the coast behind that POI; local maxima may be 3–4 times higher.",
  ] },
);
methodsFr.sections.push(
  { heading: "Criblage de l’aléa tsunami", paragraphs: [
    "Indicateur de criblage, pas une alerte officielle et pas fait pour naviguer. Les produits officiels sont NOAA NTWC / PTWC (tsunami.gov), les alertes NWS et UNESCO COI CARIBE-EWS.",
    "La déformation du fond utilise la dislocation rectangulaire d’Okada (1985) dans un demi-espace élastique avec ν = 0,25. Le code TypeScript est validé contre le tableau 2, cas 2 (Table 2 case 2) d’Okada (1985) dans la suite de tests, et le fichier MATLAB okada85.m exporté est vérifié contre le même tableau.",
    "La faille suit la géométrie d’interface USGS Slab2 (azimut, pendage, profondeur). Sa profondeur est mesurée sous le fond marin : la profondeur d’eau NOAA ETOPO 2022 est retirée de la profondeur Slab2. Longueur et largeur de rupture viennent de Wells & Coppersmith (1994) ou de Blaser et al. (2010) ; le glissement utilise M0 = 10^(1,5 Mw + 9,1) N·m et μ = 30 GPa.",
    "Le soulèvement maximal est pris comme hauteur initiale de la surface (sans filtre de Kajiura). Le temps de trajet est un plus court chemin avec c = √(gh) sur la grille ETOPO 2022 à 2 minutes d’arc. La loi de Green (h_from/h_to)^1/4 vers une profondeur de référence de 10 m ou 50 m, plus l’étalement cylindrique, donne une estimation au large.",
    "Limites : pas de modélisation de l’inondation ni du run-up, pas de sources glissement de terrain, volcaniques ou « séisme tsunamigène lent », pas de dispersion ni de non-linéarité.",
    "Courbe probabiliste : ajustement de Gutenberg–Richter (Aki–Utsu) sur USGS ComCat, sources échantillonnées dans Slab2 (1 nœud sur 16), et P = 1 − exp(−λT) pour 50 et 100 ans. C’est un criblage de premier ordre, pas une PTHA complète. Elle est comparée au registre empirique NOAA NCEI, qui pour Porto Rico / USVI ne contient qu’un seul événement exploitable après 1900 (1918, passage de Mona).",
    "Les codes de validité NCEI vont de −1 à 4 : −1 erroné, 0 seiche ou perturbation fluviale/lacustre seulement, 1 très douteux, 2 discutable, 3 probable, 4 certain.",
  ] },
  { heading: "Informations tsunami en direct", paragraphs: [
    "Les flux Atom et CAP NTWC / PTWC de tsunami.gov et les alertes NWS sont affichés tels qu’émis, avec un lien vers l’émetteur. Blue Intelligence ne les reformule jamais et ne les mélange jamais au modèle de criblage.",
    "Modes des bouées NOAA DART : T = 1 est le mode standard de 15 minutes, T = 2 le mode événement à 1 minute et T = 3 le mode événement à 15 secondes. Un relevé de plus de 12 heures est marqué ancien.",
    "NEAMTHM18 donne la hauteur maximale d’inondation (MIH) par probabilité de dépassement en 50 ans, pas par an. La MIH d’un POI est la moyenne le long de la côte derrière ce POI ; les maxima locaux peuvent être 3 à 4 fois plus élevés.",
  ] },
);
const tsunamiDataLinks = [
  { href: DOI.slab2, label: "USGS Slab2 doi:10.5066/F7PV6JNV" },
  { href: DOI.etopo, label: "NOAA ETOPO 2022 doi:10.25921/fd45-gt74" },
  { href: DOI.ncei, label: "NOAA NCEI tsunami database doi:10.7289/V5PN93H7" },
  { href: "https://earthquake.usgs.gov/data/comcat/", label: "USGS ComCat / ANSS" },
  { href: "https://www.tsunami.gov", label: "tsunami.gov (NOAA NTWC/PTWC)" },
  { href: "https://www.weather.gov/documentation/services-web-api", label: "NWS API" },
  { href: "https://www.ndbc.noaa.gov/dart/dart.shtml", label: "NOAA NDBC DART" },
  { href: DOI.neam, label: "NEAMTHM18 doi:10.13127/tsunami/neamthm18" },
];
dataEn.sections.push({ heading: "Tsunami screening sources", paragraphs: [
  "USGS Slab2, Hayes et al. (2018), doi:10.5066/F7PV6JNV (public domain).",
  "NOAA ETOPO 2022, doi:10.25921/fd45-gt74 (public domain).",
  "NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7 (public domain).",
  "USGS ComCat / ANSS earthquake catalogue (public domain).",
  "NOAA NTWC / PTWC (tsunami.gov) and the NWS API (public domain). Their products are shown as issued; Blue Intelligence is not an official warning.",
  "NOAA NDBC DART buoys (public domain).",
  "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0, Europe/Mediterranean only.",
], links: tsunamiDataLinks });
dataFr.sections.push({ heading: "Sources du criblage tsunami", paragraphs: [
  "USGS Slab2, Hayes et al. (2018), doi:10.5066/F7PV6JNV (domaine public, public domain).",
  "NOAA ETOPO 2022, doi:10.25921/fd45-gt74 (domaine public).",
  "Base NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7 (domaine public).",
  "Catalogue de séismes USGS ComCat / ANSS (domaine public).",
  "NOAA NTWC / PTWC (tsunami.gov) et l’API NWS (domaine public). Leurs produits sont affichés tels qu’émis ; Blue Intelligence n’est pas une alerte officielle.",
  "Bouées NOAA NDBC DART (domaine public).",
  "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0, Europe/Méditerranée uniquement.",
], links: tsunamiDataLinks });
aiEn.sections.push({ heading: "Tsunami module and AI", paragraphs: [
  "The AI brief only selects and copies facts from the numeric ledger, tsunami facts included, and fails closed otherwise. Any brief with warning or evacuation wording falls back to the sourced fact list.",
  "No AI is used in any physical computation: Okada, travel time, Green’s law and probabilities are deterministic TypeScript, checked by independent numeric tests.",
  "The AI never generates or rephrases official warnings. Official bulletin text is kept as untrusted data and shown only as issued. Every tsunami brief ends with: not an official warning.",
  "Development was assisted by AI tools; the results are verified by tests.",
] });
aiFr.sections.push({ heading: "Module tsunami et IA", paragraphs: [
  "Le résumé IA ne fait que sélectionner et recopier des faits du registre numérique, faits tsunami compris, et échoue de façon fermée sinon. Tout résumé contenant une formulation d’alerte ou d’évacuation est remplacé par la liste de faits sourcés.",
  "Aucune IA n’intervient dans un calcul physique : Okada, temps de trajet, loi de Green et probabilités sont du TypeScript déterministe, vérifié par des tests numériques indépendants.",
  "L’IA ne génère ni ne reformule jamais d’alerte officielle. Le texte des bulletins officiels reste une donnée non fiable et n’est affiché que tel qu’émis. Chaque résumé tsunami se termine par : pas une alerte officielle.",
  "Le développement a été assisté par des outils d’IA ; les résultats sont vérifiés par des tests.",
] });

methodsEn.sections.push(
  { heading: "Landfall Ledger science modules", paragraphs: [
    "M1 · Compound flooding. RSL(t) = AR6(t) − (v_up / 1000) × (t − 2005), using the IPCC AR6 station slices and GNSS Up in mm/year. NOAA CO-OPS provides tide datums and the water-level record. The minor flood threshold is 0.04 × GT + 0.50 m above MHHW. GEV/Gumbel return levels need at least 30 annual maxima. Missing projections or inputs stay unavailable. ETOPO is excluded.",
    "M2 · Storm surge. NHC HURDAT2 supplies track fixes; NOAA ETOPO 2022 supplies the shelf transect. The Holland cyclostrophic model uses V² = (B/ρₐ) × x × Δp × exp(−x), with x = (Rmax/r)^B. Coastal inverse-barometer rise Δp/(ρw g) is added to 1-D bathystrophic wind setup. This is an order-of-magnitude sensitivity screen for the reference shelf. The model excludes breaking-wave setup and inundation.",
    "M3 · Marine heatwaves and coral heat stress. NOAA Coral Reef Watch and CoastWatch CoralTemp supply regional data. The Hobday calculation requires at least five days above the local 90th-percentile climatology, merging gaps of at most two days. Recomputed degree heating weeks sum HotSpot values ≥ 1 °C over 84 consecutive days and divide by seven. The 5 km satellite skin temperature cannot establish coral mortality. Station coverage is regional.",
    "M4 · Sargassum drift. Seed particles from NOAA AOML AFAI pixels above the threshold. Integrate dx/dt = u_current + α U10 with hourly midpoint steps over seven days using the Open-Meteo current and wind forecasts. Arrival is the fraction of seeds reaching a coastal target by day 3, 5 or 7. Missing forcing leaves tracks unresolved. AFAI is a satellite index; the simulation gives neither biomass nor a beaching forecast.",
    "M5 · River plumes. Screen USGS discharge above the one-site P90 using at least 10 finite values. For NOAA CoastWatch chlorophyll and Kd490, subtract the mean of at least three pre-peak samples and assess days 0–10. Lagged Pearson r uses paired UTC days and a Fisher interval with at least four pairs. Positive medians for both products indicate conditions favourable to HAB. Each pass shows its date and age. The indicator cannot identify toxins, and gaps are left empty.",
    "M6 · Multi-hazard synthesis. Read Landfall Ledger facts and their provenance. Show cited pathways when both hazards are present and rank comparable measured values within the same unit. Missing facts stay absent. The synthesis has no weighted or composite score and issues no forecast.",
    "M7 · Saltwater intrusion. Convert USGS specific conductance at 25 °C with PSS-78. Estimate an ideal hydrostatic interface as z = ρf/(ρs − ρf) × h only with positive freshwater head on a common marine datum from USGS well metadata and NOAA CO-OPS. A front needs same-estuary gauges with known along-channel positions and salinities that bracket the selected threshold. This screens observations, without calibrating an estuary or predicting the front.",
    "M8 · Sediment budget. NOAA NDBC and Open-Meteo supply separate wave inputs, and USGS supplies discharge and sediment observations where available. Deep-water wave power per metre is ρg²Hs²Te/(64π). Suspended sediment load is derived in tonnes/day as 0.0864 × Q × SSC, using measured discharge and concentration. Turbidity × Q stays a proxy. CERC longshore transport uses a user-supplied breaker angle and is parametric. The panel provides no navigable depth.",
    "M9 · Coastal hypoxia. Screen USGS dissolved oxygen at the sensor (below 2 mg/L for hypoxia, below 3 mg/L for stress). Benson–Krause saturation uses temperature, salinity and pressure, with a labelled 1 atm assumption in the panel. NOAA NDBC ocean observations give context. Missing values or intervals longer than twice the median spacing break low-oxygen runs. Surface and river sensors cannot establish bottom conditions or stratification.",
    "M10 · Saharan dust. Screen AERONET AOD440 ≥ 0.4 and Ångström exponent 440–870 ≤ 0.2. CAMS via Open-Meteo supplies modelled dust concentration C. Conditional dry deposition uses F = C × v_d with an assumed velocity, and the iron fraction is a labelled 3.5% assumption. Missing data remain unavailable. Deposition and iron are estimates, with no measured flux.",
    "M11 · Port resilience. Quay freeboard is F = Z_quay − (HAT + η_T + ΔSLR(t) − v_up × Δt) on one station datum; GNSS Up is converted to m/year. Inputs are user-supplied quay elevation, NOAA CO-OPS HAT where documented, a tide-free ledger anomaly, GNSS and AR6. Missing or incompatible inputs leave freeboard unavailable. The result gives no channel depth or clearance.",
    "M12 · FAIR export. Package ledger facts, provenance, uncertainty and stated licences with CSV, metadata and toolbox-free MATLAB scripts. Unavailable values remain empty and user inputs are labelled. The ZIP registers no DOI and adds no physical result.",
  ] },
  { heading: "Operational views", paragraphs: [
    "Captain. NOAA CO-OPS predictions and same-time observations give the tide window and set-down, max(0, predicted − observed). Clearance is chart sounding + tide − draft − margin − set-down, using user chart sounding and vessel inputs. ETOPO is excluded. The additional cards show wave power and local observations separately from clearance. Not for navigation.",
    "Expedition Lead. Rank public port and marina positions by great-circle distance within the chosen radius. List USGS conductance-derived salinity against a user threshold and show FloodNet depth where covered. Missing module data stay unavailable. Proximity cannot establish harbour safety or drinking-water quality. Not for navigation.",
    "Shore Watchroom (Land Safety Watch). Use the M6 ledger, its within-unit ranks and cited pathways, and a deterministic Watch Briefing. Missing sources stay visible as gaps. This watch is not an official warning product.",
    "Story Mode. Fixed templates cite ledger fact identifiers for depth, trench distance, discharge, quake magnitude and coral heat stress when available. The discharge illustration divides a day’s equivalent volume by 2,500 m³ per pool. It adds no observations and uses no language model.",
    "Port Call. Relayed OpenStreetMap points are sorted by great-circle distance. An MPA point-in-polygon test supplies local protected-area context. Macrostrat, Wikipedia, OBIS and iNaturalist add shore context. The metronome interval uses the measured dominant wave period Tp in seconds where available. Sites, opening hours and records may be incomplete; this view makes no berth or navigation assessment.",
  ] },
);
methodsFr.sections.push(
  { heading: "Modules scientifiques de Landfall Ledger", paragraphs: [
    "M1 · Submersion composée. RSL(t) = AR6(t) − (v_up / 1000) × (t − 2005), à partir des projections par station du GIEC AR6 et de la composante verticale GNSS en mm/an. NOAA CO-OPS fournit les références de marée et les niveaux d’eau. Le seuil de submersion mineure est 0,04 × GT + 0,50 m au-dessus de MHHW. Les niveaux de retour GEV/Gumbel exigent au moins 30 maxima annuels. Les projections ou entrées manquantes restent indisponibles. ETOPO est exclu.",
    "M2 · Surcote. HURDAT2 du NHC fournit les points de trajectoire, et NOAA ETOPO 2022 le profil du plateau. Le modèle cyclostrophique de Holland emploie V² = (B/ρₐ) × x × Δp × exp(−x), avec x = (Rmax/r)^B. L’élévation barométrique côtière Δp/(ρw g) s’ajoute à la surcote bathystrophique du vent en 1D. Ce criblage donne un ordre de grandeur et sa sensibilité pour le plateau de référence. Il exclut le déferlement et l’inondation.",
    "M3 · Canicules marines et stress thermique corallien. NOAA Coral Reef Watch et CoastWatch CoralTemp fournissent les données régionales. Le calcul de Hobday exige au moins cinq jours au-dessus du 90e percentile climatologique local et regroupe les écarts de deux jours au plus. Les degrés-semaines de chauffage recalculés somment les HotSpots ≥ 1 °C sur 84 jours consécutifs et divisent par sept. La température de peau mesurée par satellite à 5 km ne permet pas d’établir la mortalité du corail. La couverture des stations est régionale.",
    "M4 · Dérive des sargasses. Les particules partent des pixels AFAI de NOAA AOML au-dessus du seuil. Le modèle intègre dx/dt = u_current + α U10 par la méthode du point milieu, à pas horaire pendant sept jours, avec les prévisions de courant et de vent Open-Meteo. La fraction d’arrivée compte les particules qui atteignent une cible côtière aux jours 3, 5 ou 7. Une lacune de forçage laisse la trajectoire indéterminée. L’AFAI est un indice satellite. La simulation ne donne ni biomasse ni prévision d’échouage.",
    "M5 · Panaches fluviaux. Le criblage retient le débit USGS au-dessus du P90 d’un seul site, calculé sur au moins 10 valeurs finies. Pour la chlorophylle et le Kd490 de NOAA CoastWatch, soustraire la moyenne d’au moins trois échantillons antérieurs au pic et examiner les jours 0 à 10. Le r de Pearson décalé utilise des jours UTC appariés et un intervalle de Fisher à partir de quatre paires. Deux médianes positives indiquent des conditions favorables aux HAB. Chaque passage affiche sa date et son âge. L’indicateur ne détecte pas les toxines et les lacunes restent vides.",
    "M6 · Synthèse multialéas. Lire les faits de Landfall Ledger et leur provenance. Afficher les voies documentées lorsque les deux aléas sont présents et classer les mesures comparables dans une même unité. Les faits manquants restent absents. La synthèse ne produit ni score pondéré ou composite ni prévision.",
    "M7 · Intrusion saline. Convertir la conductance spécifique USGS à 25 °C avec PSS-78. Estimer l’interface hydrostatique idéale z = ρf/(ρs − ρf) × h seulement pour une charge d’eau douce positive sur un référentiel marin commun établi à partir des métadonnées de puits USGS et de NOAA CO-OPS. Un front exige des stations du même estuaire dont les positions le long du chenal sont connues et dont les salinités encadrent le seuil choisi. Ce criblage n’étalonne pas l’estuaire et ne prévoit pas le front.",
    "M8 · Bilan sédimentaire. NOAA NDBC et Open-Meteo fournissent des données de vagues distinctes. L’USGS fournit le débit et les observations sédimentaires disponibles. La puissance des vagues en eau profonde par mètre vaut ρg²Hs²Te/(64π). La charge en suspension est calculée en tonnes/jour par 0,0864 × Q × SSC, à partir du débit et de la concentration mesurés. Turbidité × Q reste un indicateur indirect. Le transport littoral CERC utilise un angle de déferlement saisi par l’utilisateur et reste paramétrique. Ce volet ne fournit aucune profondeur navigable.",
    "M9 · Hypoxie côtière. Examiner l’oxygène dissous USGS au capteur (hypoxie sous 2 mg/L, stress sous 3 mg/L). La saturation de Benson–Krause utilise la température, la salinité et la pression, avec une hypothèse signalée de 1 atm dans le panneau. Les observations océaniques NOAA NDBC donnent du contexte. Une valeur manquante ou un intervalle supérieur au double du pas médian interrompt une séquence. Les capteurs de surface et de rivière ne caractérisent ni le fond ni la stratification.",
    "M10 · Poussière saharienne. Le criblage AERONET retient AOD440 ≥ 0,4 et un exposant d’Ångström 440–870 ≤ 0,2. CAMS via Open-Meteo fournit la concentration de poussière modélisée C. Le dépôt sec conditionnel suit F = C × v_d avec une vitesse supposée. La fraction massique de fer de 3,5 % est une hypothèse. Les lacunes restent indisponibles. Le dépôt et le fer sont des estimations sans flux mesuré.",
    "M11 · Résilience portuaire. Le franc-bord du quai vaut F = Z_quay − (HAT + η_T + ΔSLR(t) − v_up × Δt) sur un même référentiel de station. La vitesse verticale GNSS est convertie en m/an. Les entrées sont la cote de quai saisie, HAT de NOAA CO-OPS lorsqu’elle est documentée, une anomalie de niveau hors marée du registre, le GNSS et AR6. Toute entrée absente ou incompatible laisse le résultat indisponible. Le calcul ne donne ni profondeur du chenal ni marge sous quille.",
    "M12 · Export FAIR. Archiver les faits du registre, leur provenance, leurs incertitudes et les licences déclarées, avec des CSV, des métadonnées et des scripts MATLAB sans boîte à outils. Les valeurs indisponibles restent vides et les entrées utilisateur sont identifiées. Le ZIP n’enregistre aucun DOI et n’ajoute aucun résultat physique.",
  ] },
  { heading: "Vues opérationnelles", paragraphs: [
    "Capitaine (Captain). Les prévisions NOAA CO-OPS et les observations de même horodatage donnent la fenêtre de marée et la décote, max(0, prévision − observation). La marge sous quille vaut sonde de carte + marée − tirant d’eau − marge − décote, à partir d’une sonde et de paramètres navire saisis. ETOPO est exclu. Les cartes supplémentaires présentent la puissance des vagues et les observations locales séparément de la marge. Ne pas utiliser pour la navigation.",
    "Responsable d’expédition (Expedition Lead). Classer les ports et marinas publics selon la distance orthodromique dans le rayon choisi. Comparer la salinité dérivée de la conductance USGS à un seuil saisi et afficher la hauteur d’eau FloodNet là où elle est couverte. Les résultats manquants restent indisponibles. La proximité n’établit ni la sécurité d’un port ni la potabilité. Ne pas utiliser pour la navigation.",
    "PC Sécurité Terre (Shore Watchroom). Utiliser le registre M6, ses classements par unité et ses voies documentées, et produire un bulletin de veille déterministe. Les lacunes restent visibles. Cette veille n’est pas un produit d’alerte officiel.",
    "Mode récit (Story Mode). Des gabarits fixes citent les identifiants du registre pour la profondeur, la distance à la fosse, le débit, la magnitude d’un séisme et le stress thermique corallien lorsque ces faits sont disponibles. L’illustration de débit divise le volume équivalent d’une journée par 2 500 m³ par bassin. Elle n’ajoute aucune observation et n’utilise aucun modèle de langage.",
    "Escale (Port Call). Les points OpenStreetMap relayés sont triés par distance orthodromique. Un test point-polygone indique la présence dans une aire marine protégée. Macrostrat, Wikipédia, OBIS et iNaturalist documentent le contexte à terre. L’intervalle du métronome reprend la période dominante Tp mesurée en secondes, lorsqu’elle est disponible. Les lieux, horaires et relevés peuvent être incomplets. La vue n’évalue ni l’accostage ni la navigation.",
  ] },
);

const landfallDataLinks = [
  { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA CO-OPS" },
  { href: "https://www.nhc.noaa.gov/data/", label: "NOAA NHC / HURDAT2" },
  { href: "https://www.ndbc.noaa.gov/", label: "NOAA NDBC" },
  { href: "https://coralreefwatch.noaa.gov/", label: "NOAA Coral Reef Watch" },
  { href: "https://coastwatch.noaa.gov/", label: "NOAA CoastWatch" },
  { href: "https://cwcgom.aoml.noaa.gov/", label: "NOAA AOML" },
  { href: "https://doi.org/10.5281/zenodo.6382554", label: "IPCC AR6 / FACTS" },
  { href: "https://open-meteo.com/en/terms", label: "Open-Meteo" },
  { href: "https://atmosphere.copernicus.eu/", label: "Copernicus Atmosphere Monitoring Service (CAMS)" },
  { href: "https://aeronet.gsfc.nasa.gov/new_web/data_usage.html", label: "AERONET" },
  { href: "https://www.openstreetmap.org/copyright", label: "OpenStreetMap" },
  { href: "https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use", label: "Wikimedia" },
  { href: "https://www.macrostrat.org/about", label: "Macrostrat" },
  { href: "https://manual.obis.org/policy.html", label: "OBIS" },
  { href: "https://www.inaturalist.org/pages/terms", label: "iNaturalist" },
];
dataEn.sections.push({ heading: "Landfall Ledger sources", paragraphs: [
  "U.S. government data from NOAA and USGS are public domain. The NOAA sources include CO-OPS tides and datums, NHC active products and HURDAT2 tracks, NDBC buoy observations, Coral Reef Watch and CoastWatch CoralTemp and VIIRS (chlorophyll and Kd490), and AOML AFAI. USGS water observations come from Water Data for the Nation and NWIS. Credit the agency and product. AR6 projections cite the IPCC AR6 / FACTS archive.",
  "Open-Meteo marine and weather forecast data and the air-quality API output use CC BY 4.0. Credit Open-Meteo and the underlying Copernicus Atmosphere Monitoring Service (CAMS) for the dust data. The free API also has non-commercial use and request limits.",
  "NASA / International AERONET Federation data are public domain. Follow AERONET’s citation policy: cite the relevant AERONET papers and site publications, credit site investigators and consult them where practical.",
  "OpenStreetMap contributors supply points via Overpass under the Open Database License (ODbL). The English and French Wikipedia extracts use CC BY-SA 4.0, with a link back to the article for attribution. Images can have different terms. Macrostrat map data use CC BY 4.0. Credit Macrostrat and the original map source.",
  "Ocean Biodiversity Information System (OBIS) occurrences retain the licence reported for their dataset or record, including CC0, CC BY and CC BY-NC. Cite OBIS and the relevant datasets. iNaturalist supplies nearby plant species counts and contributor photos. Photo rights vary by item; use the reported credit and licence wherever supplied.",
], links: landfallDataLinks });
dataFr.sections.push({ heading: "Sources de Landfall Ledger", paragraphs: [
  "Les données du gouvernement des États-Unis produites par la NOAA et l’USGS relèvent du domaine public. Les sources NOAA incluent les marées et références CO-OPS, les produits actifs et trajectoires HURDAT2 du NHC, les bouées NDBC, Coral Reef Watch, CoralTemp et VIIRS de CoastWatch (chlorophylle et Kd490), et l’AFAI d’AOML. Les observations hydrologiques USGS proviennent de Water Data for the Nation et de NWIS. Citer l’agence et le produit. Les projections AR6 citent l’archive GIEC AR6 / FACTS.",
  "Les prévisions marines et météorologiques Open-Meteo et les résultats de l’API de qualité de l’air sont sous CC BY 4.0. Citer Open-Meteo et le service Copernicus de surveillance de l’atmosphère (CAMS) pour les poussières. L’API gratuite est aussi soumise à un usage non commercial et à des limites de requêtes.",
  "Les données de la NASA et de la fédération internationale AERONET relèvent du domaine public. Suivre la politique de citation AERONET en citant les articles pertinents du réseau et des stations, en créditant les responsables des sites et en les consultant si possible.",
  "Les contributeurs OpenStreetMap fournissent les points via Overpass sous licence Open Database License (ODbL). Les extraits Wikipédia en anglais et en français sont sous CC BY-SA 4.0, avec un lien vers l’article pour l’attribution. Les images peuvent avoir des conditions différentes. Les données cartographiques Macrostrat sont sous CC BY 4.0. Citer Macrostrat et la source d’origine de la carte.",
  "Les occurrences de l’Ocean Biodiversity Information System (OBIS) conservent la licence déclarée par jeu de données ou par relevé, dont CC0, CC BY et CC BY-NC. Citer OBIS et les jeux concernés. iNaturalist fournit les décomptes d’espèces végétales proches et les photos des contributeurs. Les droits des photos varient selon l’élément. Reprendre le crédit et la licence indiqués lorsqu’ils sont fournis.",
], links: landfallDataLinks });

aiEn.sections.push({ heading: "Landfall Ledger templates and inputs", paragraphs: [
  "Watch Briefing and Story Mode render deterministic templates from ledger facts. Neither makes an LLM call. Facts tagged user_input, including the Leopard 46 example and operator assumptions, are never cited as measurements.",
  "The optional AI brief selects and copies facts from its validated ledger only. It fails closed when grounding fails, leaving sourced facts available on the place card.",
] });
aiFr.sections.push({ heading: "Gabarits et entrées de Landfall Ledger", paragraphs: [
  "Le bulletin de veille (Watch Briefing) et le mode récit (Story Mode) appliquent des gabarits déterministes aux faits du registre sans appel à un modèle de langage (LLM). Les faits étiquetés user_input, dont l’exemple Leopard 46 et les hypothèses saisies, ne sont jamais cités comme des mesures.",
  "Le résumé IA optionnel sélectionne et recopie uniquement les faits de son registre validé. Si la validation échoue, aucun résumé n’est publié et les faits sourcés restent visibles sur la fiche.",
] });
