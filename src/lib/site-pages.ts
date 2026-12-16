// English-default copy for the public Blue Intelligence pages. French is the toggle.
import { CLIMATOLOGY_TTL_SECONDS } from "./bi-relay-policy";
import { GNSS_CENTER, GNSS_FRAME, MIN_EPOCHS, MIN_SPAN_YEARS } from "./geo-seismic";
import {
  AI_BRIEF_CACHE_SECONDS,
  AI_BRIEF_MAX_TOKENS,
  AI_BRIEF_MODEL_ID,
  AI_GATEWAY_URL,
  NVIDIA_NIM_MODEL_ID,
  NVIDIA_NIM_URL,
} from "./ai-brief";
import { FT3S_TO_M3S, FT_TO_M, MATLAB_ONLINE_URL } from "./matlab-export";
import { methodDetails, type MethodAnchor } from "./methods-math";
import { OG_IMAGE_PATH, SITE_ORIGIN } from "./site-config";

export const FULL_CATALOGUE_COUNT = 4463;
export const LANDFALL_LEDGER_EDITION = {
  en: "Landfall Ledger",
  fr: "Landfall Ledger",
  taglineEn:
    "Blue Intelligence — Landfall Ledger edition: every displayed value is measured, computed from a stated formula, labelled user input, or marked unavailable.",
  taglineFr:
    "Blue Intelligence — édition Landfall Ledger : chaque valeur affichée est mesurée, calculée avec une formule explicite, une entrée utilisateur étiquetée, ou marquée indisponible.",
} as const;
export const PUBLIC_PATHS = [
  "/",
  "/about",
  "/methods",
  "/data-licences",
  "/ai-disclosure",
] as const;
export type PageId = "about" | "methods" | "data-licences" | "ai-disclosure";
export interface PageSection {
  heading: string;
  paragraphs: string[];
  anchor?: MethodAnchor | "copernicus-eo" | "nasa-eo" | "journey-relevance-order" | "journey-weights";
  formula?: ReturnType<typeof methodDetails>["formula"];
  links?: { href: string; label: string }[];
}
export interface PageCopy {
  documentTitle: string;
  description: string;
  title: string;
  sections: PageSection[];
}
export interface SitePage {
  id: PageId;
  path: `/${PageId}`;
  en: PageCopy;
  fr: PageCopy;
}

const cacheSeconds = String(CLIMATOLOGY_TTL_SECONDS);
const cacheDays = String(CLIMATOLOGY_TTL_SECONDS / 86_400);
const briefCacheHours = String(AI_BRIEF_CACHE_SECONDS / 3600);

const aboutEn: PageCopy = {
  documentTitle: "About — Blue Intelligence",
  description:
    "Blue Intelligence is an open maritime map by Clément Filisetti and Association Berry-Mappemonde, built with Lovable, with no external funding.",
  title: "About",
  sections: [
    {
      heading: "Who builds Blue Intelligence",
      paragraphs: [
        "Blue Intelligence is developed by Clément Filisetti for Association Berry-Mappemonde.",
        "Contact: clementfilisetti@berrymappemonde.org.",
        "Funding: No external funding.",
        "The source is released under the MIT open-source licence.",
      ],
      links: [
        {
          href: "mailto:clementfilisetti@berrymappemonde.org",
          label: "clementfilisetti@berrymappemonde.org",
        },
        { href: "https://berrymappemonde.org/fr/", label: "Association Berry-Mappemonde" },
      ],
    },
    {
      heading: "How it is built",
      paragraphs: [
        "Blue Intelligence is built with Lovable.",
        "When a port of entry includes a Blue Intelligence V3 AI disclosure, its place brief displays the published disclosure alongside the brief’s own AI policy.",
        `The optional place brief calls the pinned model ${AI_BRIEF_MODEL_ID} through the Lovable AI Gateway first. If that gateway cannot answer, the server may call NVIDIA NIM (Nemotron) with the same fail-closed grounding checks.`,
        "Not for navigation. The map and the exported MATLAB script are decision-support views of sourced observations, not a chart.",
      ],
      links: [
        { href: "https://lovable.dev", label: "Lovable" },
        { href: "/ai-disclosure", label: "AI disclosure" },
        { href: MATLAB_ONLINE_URL, label: "Open in MATLAB Online" },
      ],
    },
  ],
};
const aboutFr: PageCopy = {
  documentTitle: "À propos — Blue Intelligence",
  description:
    "Blue Intelligence est une carte maritime ouverte de Clément Filisetti et de l’Association Berry-Mappemonde, construite avec Lovable, sans financement extérieur.",
  title: "À propos",
  sections: [
    {
      heading: "Qui construit Blue Intelligence",
      paragraphs: [
        "Blue Intelligence est développé par Clément Filisetti pour l’Association Berry-Mappemonde.",
        "Contact : clementfilisetti@berrymappemonde.org.",
        "Financement : aucun financement extérieur.",
        "Le code source est publié sous la licence open source MIT.",
      ],
      links: aboutEn.sections[0]?.links ?? [],
    },
    {
      heading: "Comment c’est construit",
      paragraphs: [
        "Blue Intelligence est construit avec Lovable.",
        "Lorsqu’un port d’entrée comporte une déclaration IA de Blue Intelligence V3, son résumé de lieu affiche la déclaration publiée à côté de la politique IA du résumé.",
        `Le résumé de lieu, optionnel, appelle d’abord le modèle épinglé ${AI_BRIEF_MODEL_ID} via la passerelle IA de Lovable. Si cette passerelle ne peut pas répondre, le serveur peut appeler NVIDIA NIM (Nemotron) avec les mêmes contrôles de grounding, fermés en cas d’échec.`,
        "Ce n’est pas fait pour naviguer. La carte et le script MATLAB exporté sont des vues d’observations sourcées, pas une carte marine.",
      ],
      links: [
        { href: "https://lovable.dev", label: "Lovable" },
        { href: "/ai-disclosure", label: "Déclaration IA" },
        { href: MATLAB_ONLINE_URL, label: "Ouvrir dans MATLAB Online" },
      ],
    },
  ],
};

const methodsEn: PageCopy = {
  documentTitle: "Methods — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} Methods detail: 0.25 degree climatology rounding, 30-day cache, unit conversions, the 7-day freshness rule, GNSS regression, EMODnet limits and the 4,463-project catalogue.`,
  title: "Methods",
  sections: [
    {
      heading: "Spatial rounding",
      paragraphs: [
        "Climatology point requests are rounded to the nearest 0.25 degree before the upstream read. The place card still shows the exact selected latitude and longitude beside the sampled cell.",
        `EMODnet depth uses the same ${cacheDays}-day cache (${cacheSeconds} seconds) but keeps 4 decimal degrees. Rounding depth to 0.25 degree would sample a different seabed, so that rounding is not used on /api/depth.`,
      ],
    },
    {
      heading: "Cache and freshness",
      paragraphs: [
        `Successful climatology and depth responses are cached for ${cacheSeconds} seconds, which is ${cacheDays} days. Partner relays keep a validated success and, after an upstream failure, may show it for 7 days with a stale label.`,
        "USGS latest-continuous responses are cached for 600 seconds. USGS site metadata is cached for 86400 seconds.",
        "An observation is fresh when its age is at most 7 days (7 × 86400 seconds) and stale when it is older. A missing time is unknown, not fresh.",
      ],
    },
    {
      heading: "Unit conversions",
      paragraphs: [
        `USGS discharge (parameter 00060) in cubic feet per second is multiplied by ${FT3S_TO_M3S} to show cubic metres per second. The raw value and raw unit stay available.`,
        `USGS gage height (00065) and tidal elevation (62620) in feet are multiplied by ${FT_TO_M} to show metres. Other parameters keep the unit reported by USGS.`,
        "The AI brief is not allowed to convert units. It can only repeat a value with the unit already stored on that fact.",
      ],
    },
    {
      heading: "GNSS vertical motion",
      paragraphs: [
        `Vertical velocity is an ordinary least-squares line fitted to the Up component. It is computed only when the series spans at least ${MIN_SPAN_YEARS} years and contains at least ${MIN_EPOCHS} epochs. Otherwise the card shows metadata only.`,
        `The reference frame is ${GNSS_FRAME} and the analysis centre is ${GNSS_CENTER}. The line has no seasonal model and no offsets. The one-sigma value is a white-noise formal uncertainty, so the true uncertainty is larger. FDSN station metadata is not a source of GNSS positions.`,
      ],
    },
    {
      heading: "Climatology periods",
      paragraphs: [
        "Each climatology product keeps its own period from the relayed metadata. A missing product period is left unknown. It is not replaced by one global label.",
        "The audited product periods are wind 1994–2020, waves 1993–2019, currents 1993–2016, and IBTrACS cyclones 1980–present.",
      ],
    },
    {
      heading: "EMODnet depth",
      paragraphs: [
        "EMODnet depth is shown only when the relay returns on_land = false. It is reliable mainly in Europe. On land the place card says so and shows no depth. It is not for navigation.",
      ],
    },
    {
      heading: "Project catalogue",
      paragraphs: [
        `The default map loads the full live project catalogue, and the organisation filter uses that same catalogue. The audited full catalogue contains 4,463 (${FULL_CATALOGUE_COUNT}) projects. A run chosen in the selector loads only that run and is not the full catalogue.`,
      ],
    },
  ],
};
const methodsFr: PageCopy = {
  documentTitle: "Méthodes — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Détail des méthodes : arrondi climatologique à 0,25 degré, cache de 30 jours, conversions d’unités, règle de fraîcheur de 7 jours, régression GNSS, limites EMODnet et catalogue de 4 463 projets.`,
  title: "Méthodes",
  sections: [
    {
      heading: "Arrondi spatial",
      paragraphs: [
        "Les requêtes climatologiques ponctuelles sont arrondies au 0,25 degré le plus proche avant la lecture amont. La fiche montre toujours la latitude et la longitude exactes à côté de la cellule échantillonnée.",
        `La profondeur EMODnet utilise le même cache de ${cacheDays} jours (${cacheSeconds} secondes) mais conserve 4 décimales. Un arrondi de la profondeur à 0,25 degré échantillonnerait un autre fond, donc /api/depth ne l’applique pas.`,
      ],
    },
    {
      heading: "Cache et fraîcheur",
      paragraphs: [
        `Les réponses réussies de climatologie et de profondeur sont conservées ${cacheSeconds} secondes, soit ${cacheDays} jours. Après une panne amont, un relais partenaire peut réafficher un succès validé pendant 7 jours avec une étiquette d’ancienneté.`,
        "Les réponses USGS latest-continuous sont conservées 600 secondes. Les métadonnées de sites USGS sont conservées 86400 secondes.",
        "Une observation est fraîche jusqu’à 7 jours (7 × 86400 secondes) et ancienne au-delà. Une heure absente est inconnue, pas fraîche.",
      ],
    },
    {
      heading: "Conversions d’unités",
      paragraphs: [
        `Le débit USGS (paramètre 00060) en pieds cubes par seconde est multiplié par ${FT3S_TO_M3S} pour afficher des mètres cubes par seconde. La valeur brute et l’unité brute restent disponibles.`,
        `La hauteur limnimétrique USGS (00065) et l’élévation de marée (62620) en pieds sont multipliées par ${FT_TO_M} pour afficher des mètres. Les autres paramètres gardent l’unité USGS.`,
        "Le résumé IA n’a pas le droit de convertir les unités. Il ne peut répéter une valeur qu’avec l’unité déjà portée par ce fait.",
      ],
    },
    {
      heading: "Mouvement vertical GNSS",
      paragraphs: [
        `La vitesse verticale est une droite des moindres carrés sur la composante Up. Elle n’est calculée que si la série couvre au moins ${MIN_SPAN_YEARS} ans et contient au moins ${MIN_EPOCHS} époques. Sinon la fiche ne montre que les métadonnées.`,
        `Le référentiel est ${GNSS_FRAME} et le centre d’analyse est ${GNSS_CENTER}. La droite n’a pas de modèle saisonnier ni de sauts. Le un-sigma est une incertitude formelle de bruit blanc, donc l’incertitude réelle est plus grande. Les métadonnées de stations FDSN ne sont pas une source de positions GNSS.`,
      ],
    },
    {
      heading: "Périodes climatologiques",
      paragraphs: [
        "Chaque produit climatologique garde sa propre période, lue dans les métadonnées relayées. Une période manquante reste inconnue. Elle n’est pas remplacée par une étiquette globale.",
        "Les périodes auditées sont : vent 1994–2020, vagues 1993–2019, courants 1993–2016, et cyclones IBTrACS 1980–aujourd’hui.",
      ],
    },
    {
      heading: "Profondeur EMODnet",
      paragraphs: [
        "La profondeur EMODnet n’est affichée que si le relais renvoie on_land = false. Elle est fiable surtout en Europe. À terre, la fiche l’indique et n’affiche aucune profondeur. Ce n’est pas fait pour naviguer.",
      ],
    },
    {
      heading: "Catalogue de projets",
      paragraphs: [
        `La carte par défaut charge le catalogue vivant complet, et le filtre d’organisation utilise ce même catalogue. Le catalogue complet audité contient 4 463 (${FULL_CATALOGUE_COUNT}) projets. Une exécution choisie dans le sélecteur ne charge que cette exécution et n’est pas le catalogue complet.`,
      ],
    },
  ],
};

const dataEn: PageCopy = {
  documentTitle: "Data & licences — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} Data sources and licences: USGS public domain, Copernicus Marine, IBTrACS v04r01 NOAA NCEI, EarthScope, FloodNet, HydroShare, SciX and EMODnet.`,
  title: "Data & licences",
  sections: [
    {
      heading: "USGS",
      paragraphs: [
        "USGS water and USGS earthquake data are United States government works in the public domain. Blue Intelligence reads them through its own read-only relay. The optional USGS_API_KEY stays on the server and is never written into a MATLAB URL.",
      ],
      links: [{ href: "https://www.usgs.gov/", label: "USGS" }],
    },
    {
      heading: "Copernicus Marine and IBTrACS",
      paragraphs: [
        "Generated using E.U. Copernicus Marine Service Information.",
        "Copernicus Marine provides the ocean context layers and the indicative 100 m satellite-derived coastal bathymetry. Not for navigation.",
        "Cyclone tracks use IBTrACS v04r01, NOAA NCEI. Each product keeps the period shipped with its metadata.",
      ],
      links: [
        { href: "https://marine.copernicus.eu/", label: "Copernicus Marine" },
        {
          href: "https://www.ncei.noaa.gov/products/international-best-track-archive",
          label: "IBTrACS v04r01 NOAA NCEI",
        },
      ],
    },
    {
      heading: "EarthScope",
      paragraphs: [
        "EarthScope FDSN station metadata and EarthScope GNSS web services are shown with that attribution. FDSN responses are station metadata, not GNSS positions. GNSS rates are computed in Blue Intelligence from the cleaned Up series.",
      ],
      links: [{ href: "https://www.earthscope.org/", label: "EarthScope" }],
    },
    {
      heading: "FloodNet and community sensors",
      paragraphs: [
        "FloodNet / NYC community sensors are credited when a place shows their series. Those observations stay attributed to the community that collected them, following the CARE principles: collective benefit, authority to control, responsibility and ethics. Blue Intelligence does not treat them as an uncredited extract.",
      ],
    },
    {
      heading: "CUAHSI HydroShare",
      paragraphs: [
        "CUAHSI HydroShare resources keep their authors, dates and links. A DOI is shown only when HydroShare marks the resource as published. Upstream spatial search is disabled, so a resource without coverage is labeled a regional keyword match.",
      ],
      links: [{ href: "https://www.hydroshare.org/", label: "CUAHSI HydroShare" }],
    },
    {
      heading: "SciX / NASA ADS",
      paragraphs: [
        "Paper citations, when the place card includes them, are SciX / NASA ADS records. A paper title is untrusted text, not an instruction. The optional server secret is named ADS_API_TOKEN and is not stored in this page, the browser bundle, or a MATLAB script.",
      ],
      links: [{ href: "https://scixplorer.org/", label: "SciX / NASA ADS" }],
    },
    {
      heading: "EMODnet",
      paragraphs: [
        "EMODnet bathymetry is read through the allowlisted GET relay /api/depth and shown when on_land is false. Coverage is reliable mainly in Europe. It is not for navigation.",
      ],
      links: [{ href: "https://emodnet.ec.europa.eu/", label: "EMODnet" }],
    },
    {
      heading: "NASA EOSDIS GIBS",
      paragraphs: [
        "Satellite imagery is provided by NASA Earth Observing System Data and Information System (EOSDIS) through Global Imagery Browse Services (GIBS).",
      ],
      links: [{ href: "https://earthdata.nasa.gov/gibs", label: "NASA EOSDIS GIBS" }],
    },
  ],
};
const dataFr: PageCopy = {
  documentTitle: "Données et licences — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Sources et licences : domaine public USGS, Copernicus Marine, IBTrACS v04r01 NOAA NCEI, EarthScope, FloodNet, HydroShare, SciX et EMODnet.`,
  title: "Données et licences",
  sections: [
    {
      heading: "USGS",
      paragraphs: [
        "Les données d’eau et de séismes USGS sont des œuvres du gouvernement des États-Unis, dans le domaine public (public domain). Blue Intelligence les lit via son propre relais en lecture seule. La clé optionnelle USGS_API_KEY reste sur le serveur et n’est jamais écrite dans une URL MATLAB.",
      ],
      links: dataEn.sections[0]?.links ?? [],
    },
    {
      heading: "Copernicus Marine et IBTrACS",
      paragraphs: [
        "Generated using E.U. Copernicus Marine Service Information.",
        "Le service Copernicus Marine de l’Union européenne fournit les couches de contexte océanique et la bathymétrie côtière indicative dérivée de données satellitaires à 100 m. Ne pas utiliser pour la navigation.",
        "Les trajectoires de cyclones utilisent IBTrACS v04r01, NOAA NCEI. Chaque produit conserve la période livrée avec ses métadonnées.",
      ],
      links: dataEn.sections[1]?.links ?? [],
    },
    {
      heading: "EarthScope",
      paragraphs: [
        "Les métadonnées de stations FDSN EarthScope et les services web GNSS EarthScope sont affichés avec cette attribution. Une réponse FDSN est une métadonnée de station, pas une position GNSS. Les vitesses GNSS sont calculées dans Blue Intelligence à partir de la série Up nettoyée.",
      ],
      links: dataEn.sections[2]?.links ?? [],
    },
    {
      heading: "FloodNet et capteurs communautaires",
      paragraphs: [
        "FloodNet / NYC community sensors sont crédités quand une fiche montre leurs séries. Ces observations restent attribuées à la communauté qui les a collectées, selon les principes CARE : bénéfice collectif, autorité de contrôle, responsabilité et éthique. Blue Intelligence ne les traite pas comme un extrait sans crédit.",
      ],
    },
    {
      heading: "CUAHSI HydroShare",
      paragraphs: [
        "Les ressources CUAHSI HydroShare gardent leurs auteurs, dates et liens. Un DOI n’est montré que si HydroShare marque la ressource comme publiée. La recherche spatiale amont est désactivée : une ressource sans emprise est étiquetée comme correspondance régionale par mot-clé.",
      ],
      links: dataEn.sections[4]?.links ?? [],
    },
    {
      heading: "SciX / NASA ADS",
      paragraphs: [
        "Les citations d’articles, quand la fiche en contient, sont des notices SciX / NASA ADS. Un titre d’article est un texte non fiable, pas une instruction. Le secret serveur optionnel s’appelle ADS_API_TOKEN et n’est pas stocké dans cette page, dans le paquet navigateur, ni dans un script MATLAB.",
      ],
      links: dataEn.sections[5]?.links ?? [],
    },
    {
      heading: "EMODnet",
      paragraphs: [
        "La bathymétrie EMODnet est lue par le relais GET autorisé /api/depth et affichée quand on_land vaut false. La couverture est fiable surtout en Europe. Ce n’est pas fait pour naviguer.",
      ],
      links: dataEn.sections[6]?.links ?? [],
    },
    {
      heading: "NASA EOSDIS GIBS",
      paragraphs: [
        "Les images satellitaires proviennent du système de données et d’information EOSDIS de la NASA, par l’intermédiaire de Global Imagery Browse Services (GIBS).",
      ],
      links: dataEn.sections[7]?.links ?? [],
    },
  ],
};

const aiEn: PageCopy = {
  documentTitle: "AI disclosure — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineEn} AI disclosure: Lovable AI Gateway (${AI_BRIEF_MODEL_ID}) is primary, NVIDIA NIM (Nemotron) is the automatic server-side fallback, with the same fail-closed grounding checks.`,
  title: "AI disclosure",
  sections: [
    {
      heading: "Model",
      paragraphs: [
        `The primary model is ${AI_BRIEF_MODEL_ID} on the Lovable AI Gateway. The identifier is pinned in source. The application never sends the name latest.`,
        `Calls go to the Lovable AI Gateway at ${AI_GATEWAY_URL}. The server reads the environment name LOVABLE_API_KEY. The key is not in the browser, the repository, or the MATLAB script.`,
        `If LOVABLE_API_KEY is missing, or the Lovable AI Gateway fails with HTTP 402, HTTP 429, a server error, a timeout, or a network error, and NVIDIA_API_KEY is configured, Blue Intelligence automatically calls NVIDIA NIM (Nemotron) at ${NVIDIA_NIM_URL}. The model is the optional environment name NVIDIA_NIM_MODEL, otherwise ${NVIDIA_NIM_MODEL_ID}. That call stays on the server. The same fail-closed grounding validator checks the NVIDIA NIM draft, including one repair retry when the draft does not match the ledger.`,
        "The brief response names the provider and the model that produced it. The place card shows that model. Lovable’s builder is separate from these runtime models and is not called when a place card opens.",
      ],
    },
    {
      heading: "Guardrails",
      paragraphs: [
        "The model receives only a validated ledger: structured place facts with explicit source ids, plus upstream strings marked as untrusted data.",
        "A server-side validator rejects an invented number, an altered unit, an altered status, an unknown source id, or an instruction-shaped payload. Rejection returns no brief. The rest of the place card stays usable. NVIDIA NIM uses this same validator.",
        "Accepted sentences are rendered from the ledger, not from free model prose. Paper titles are never copied into the brief.",
        `A validated selection may be cached for ${AI_BRIEF_CACHE_SECONDS} seconds (${briefCacheHours} hours), separately for each provider and model. A rejection is not cached. If neither LOVABLE_API_KEY nor NVIDIA_API_KEY is configured, nothing is called and no cached brief is served.`,
      ],
    },
    {
      heading: "Weaknesses and biases",
      paragraphs: [
        "The brief can still be wrong if the ledger itself is incomplete. It is not peer-reviewed and it is not for navigation.",
        "English bias: the model and the fact labels are stronger in English. The French rendering is a fixed template around those labels.",
        "Unit conversion risk: the guardrail blocks a swapped unit, but a reader can still misread metres and feet. The card’s raw value remains the check.",
        `Source coverage is uneven. EMODnet depth is reliable mainly in Europe. GNSS vertical velocity is computed only when the series spans at least ${MIN_SPAN_YEARS} years and contains at least ${MIN_EPOCHS} epochs; the one-sigma value is a white-noise formal uncertainty of a linear fit with no seasonal model and no offsets, so the true uncertainty is larger. Upstream spatial search is disabled for CUAHSI HydroShare, so a resource without coverage is labeled a regional keyword match, and a DOI is shown only when HydroShare marks the resource as published.`,
      ],
    },
    {
      heading: "Energy and compute",
      paragraphs: [
        `One provider call is a single short completion, capped at ${AI_BRIEF_MAX_TOKENS} output tokens. A rejected draft may be repaired once. A fallback to NVIDIA NIM, when it happens, is another server call with the same cap. Blue Intelligence does not train or host a model.`,
        "Opening the map, loading place data, and downloading MATLAB do not call a model provider. No request is sent until the AI brief button is clicked. If neither key is configured, the handler returns before any network call, so no model compute is used.",
      ],
    },
  ],
};
const aiFr: PageCopy = {
  documentTitle: "Déclaration IA — Blue Intelligence",
  description: `${LANDFALL_LEDGER_EDITION.taglineFr} Déclaration IA : Lovable AI Gateway (${AI_BRIEF_MODEL_ID}) est le fournisseur principal, NVIDIA NIM (Nemotron) est le repli automatique côté serveur, avec la même validation de grounding fermée en cas d’échec.`,
  title: "Déclaration IA",
  sections: [
    {
      heading: "Modèle",
      paragraphs: [
        `Le modèle principal est ${AI_BRIEF_MODEL_ID} sur la passerelle IA de Lovable. L’identifiant est épinglé dans le code. L’application n’envoie jamais le nom latest.`,
        `Les appels vont vers la passerelle IA de Lovable à ${AI_GATEWAY_URL}. Le serveur lit le nom d’environnement LOVABLE_API_KEY. La clé n’est ni dans le navigateur, ni dans le dépôt, ni dans le script MATLAB.`,
        `Si LOVABLE_API_KEY manque, ou si la passerelle IA de Lovable échoue avec HTTP 402, HTTP 429, une erreur serveur, un délai dépassé ou une erreur réseau, et que NVIDIA_API_KEY est configurée, Blue Intelligence appelle automatiquement NVIDIA NIM (Nemotron) à ${NVIDIA_NIM_URL}. Le modèle est le nom d’environnement optionnel NVIDIA_NIM_MODEL, sinon ${NVIDIA_NIM_MODEL_ID}. Cet appel reste sur le serveur. Le même validateur de grounding, fermé en cas d’échec, contrôle le brouillon NVIDIA NIM, y compris un seul essai de réparation si le brouillon ne correspond pas au registre.`,
        "La réponse du résumé nomme le fournisseur et le modèle qui l’ont produit. La fiche affiche ce modèle. Le constructeur Lovable est distinct de ces modèles d’exécution et n’est pas appelé à l’ouverture d’une fiche.",
      ],
    },
    {
      heading: "Garde-fous",
      paragraphs: [
        "Le modèle ne reçoit qu’un registre validé : des faits structurés avec des identifiants de source explicites, plus des chaînes amont marquées comme données non fiables.",
        "Un validateur côté serveur rejette un nombre inventé, une unité altérée, un statut altéré, un identifiant de source inconnu, ou une charge qui ressemble à une instruction. Le rejet ne renvoie aucun résumé. Le reste de la fiche reste utilisable. NVIDIA NIM utilise ce même validateur.",
        "Les phrases acceptées sont rendues depuis le registre, pas depuis une prose libre du modèle. Les titres d’articles ne sont jamais copiés dans le résumé.",
        `Une sélection validée peut être mise en cache ${AI_BRIEF_CACHE_SECONDS} secondes (${briefCacheHours} heures), séparément pour chaque fournisseur et chaque modèle. Un rejet n’est pas mis en cache. Si ni LOVABLE_API_KEY ni NVIDIA_API_KEY n’est configurée, aucun appel n’est fait et aucun résumé en cache n’est servi.`,
      ],
    },
    {
      heading: "Faiblesses et biais",
      paragraphs: [
        "Le résumé peut rester faux si le registre lui-même est incomplet. Il n’est pas relu par des pairs et ce n’est pas fait pour naviguer.",
        "Biais anglais : le modèle et les libellés de faits sont plus solides en anglais. Le rendu français est un modèle de phrase fixe autour de ces libellés.",
        "Risque de conversion d’unités : le garde-fou bloque une unité échangée, mais une lecture peut encore confondre mètres et pieds. La valeur brute de la fiche reste la vérification.",
        `La couverture des sources est inégale. La profondeur EMODnet est fiable surtout en Europe. La vitesse verticale GNSS n’est calculée que si la série couvre au moins ${MIN_SPAN_YEARS} ans et contient au moins ${MIN_EPOCHS} époques ; le un-sigma est une incertitude formelle de bruit blanc d’une droite sans modèle saisonnier ni sauts, donc l’incertitude réelle est plus grande. La recherche spatiale amont est désactivée pour CUAHSI HydroShare : une ressource sans emprise est étiquetée comme correspondance régionale par mot-clé, et un DOI n’est montré que si HydroShare marque la ressource comme publiée.`,
      ],
    },
    {
      heading: "Énergie et calcul",
      paragraphs: [
        `Un appel de fournisseur est une seule complétion courte, plafonnée à ${AI_BRIEF_MAX_TOKENS} jetons de sortie. Un brouillon rejeté peut être réparé une fois. Un repli vers NVIDIA NIM, lorsqu’il a lieu, est un autre appel serveur avec le même plafond. Blue Intelligence n’entraîne ni n’héberge de modèle.`,
        "Ouvrir la carte, charger les données d’un lieu et télécharger MATLAB n’appelle pas de fournisseur de modèle. Aucune requête n’est envoyée avant le clic sur le résumé IA. Si aucune des deux clés n’est configurée, le serveur répond avant tout appel réseau, donc aucun calcul de modèle n’est utilisé.",
      ],
    },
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
  return [
    page.documentTitle,
    page.description,
    page.title,
    ...page.sections.flatMap(({ heading, paragraphs, formula, links }) => [
      heading,
      ...paragraphs,
      ...(formula
        ? [
            ...formula.equations,
            formula.parameters,
            formula.limits,
            ...(formula.manifest ?? []),
            ...(links ?? []).map(({ label, href }) => `${label} — ${href}`),
          ]
        : []),
    ]),
  ].join("\n");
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
  {
    ...methodDetails("tsunami", "en"),
    heading: "Tsunami hazard screening",
    paragraphs: [
      "Screening indicator, not an official warning and not for navigation. Official tsunami products are NOAA NTWC / PTWC (tsunami.gov), NWS alerts and UNESCO IOC CARIBE-EWS.",
      "Seafloor deformation uses the Okada (1985) rectangular dislocation in an elastic half-space with ν = 0.25. The TypeScript code is validated against Okada (1985) Table 2 case 2 in the test suite, and the exported MATLAB okada85.m is checked against the same table.",
      "The fault follows the USGS Slab2 interface geometry (strike, dip, depth). Its depth is measured below the seafloor: the NOAA ETOPO 2022 water depth is removed from the Slab2 depth where available. Rupture length and width come from Wells & Coppersmith (1994) or Blaser et al. (2010); slip uses M0 = 10^(1.5 Mw + 9.1) N·m and μ = 30 GPa.",
      "The peak uplift is taken as the initial sea-surface height (no Kajiura filter). Travel time is a shortest path with c = √(gh) on the ETOPO 2022 2-arc-minute grid. Green’s law (h_from/h_to)^1/4 to a 10 m or 50 m reference depth, plus cylindrical spreading, gives an offshore estimate.",
      "Limits: no inundation or run-up modelling, no landslide, volcanic or “tsunami earthquake” sources, no dispersion and no nonlinearity.",
      "Probabilistic curve: a Gutenberg–Richter (Aki–Utsu) fit on USGS ComCat, sources sampled from Slab2 (1 node in 16), and P = 1 − exp(−λT) for 50 and 100 years. It is a first-order screening, not a full PTHA. It is compared with the NOAA NCEI empirical record, which for Puerto Rico / USVI has only one usable post-1900 event (1918 Mona Passage).",
      "NCEI event validity codes run from −1 to 4: −1 erroneous, 0 seiche or inland river/lake disturbance only, 1 very doubtful, 2 questionable, 3 probable, 4 definite.",
    ],
  },
  {
    heading: "Live tsunami information",
    paragraphs: [
      "tsunami.gov NTWC / PTWC Atom and CAP feeds and NWS alerts are shown verbatim, as issued, with a link to the issuer. Blue Intelligence never rephrases them and never mixes them with the screening model.",
      "NOAA DART modes: T = 1 is the 15-minute standard mode, T = 2 the 1-minute event mode and T = 3 the 15-second event mode. A record older than 12 hours is labelled stale.",
      "NEAMTHM18 gives the maximum inundation height (MIH) by probability of exceedance in 50 years, not per year. The MIH at a POI is the mean along the coast behind that POI; local maxima may be 3–4 times higher.",
    ],
  },
);
methodsFr.sections.push(
  {
    ...methodDetails("tsunami", "fr"),
    heading: "Criblage de l’aléa tsunami",
    paragraphs: [
      "Indicateur de criblage, pas une alerte officielle et pas fait pour naviguer. Les produits officiels sont NOAA NTWC / PTWC (tsunami.gov), les alertes NWS et UNESCO COI CARIBE-EWS.",
      "La déformation du fond utilise la dislocation rectangulaire d’Okada (1985) dans un demi-espace élastique avec ν = 0,25. Le code TypeScript est validé contre le tableau 2, cas 2 (Table 2 case 2) d’Okada (1985) dans la suite de tests, et le fichier MATLAB okada85.m exporté est vérifié contre le même tableau.",
      "La faille suit la géométrie d’interface USGS Slab2 (azimut, pendage, profondeur). Sa profondeur est mesurée sous le fond marin : la profondeur d’eau NOAA ETOPO 2022 est retirée de la profondeur Slab2 lorsqu’elle est disponible. Longueur et largeur de rupture viennent de Wells & Coppersmith (1994) ou de Blaser et al. (2010) ; le glissement utilise M0 = 10^(1,5 Mw + 9,1) N·m et μ = 30 GPa.",
      "Le soulèvement maximal est pris comme hauteur initiale de la surface (sans filtre de Kajiura). Le temps de trajet est un plus court chemin avec c = √(gh) sur la grille ETOPO 2022 à 2 minutes d’arc. La loi de Green (h_from/h_to)^1/4 vers une profondeur de référence de 10 m ou 50 m, plus l’étalement cylindrique, donne une estimation au large.",
      "Limites : pas de modélisation de l’inondation ni du run-up, pas de sources glissement de terrain, volcaniques ou « séisme tsunamigène lent », pas de dispersion ni de non-linéarité.",
      "Courbe probabiliste : ajustement de Gutenberg–Richter (Aki–Utsu) sur USGS ComCat, sources échantillonnées dans Slab2 (1 nœud sur 16), et P = 1 − exp(−λT) pour 50 et 100 ans. C’est un criblage de premier ordre, pas une PTHA complète. Elle est comparée au registre empirique NOAA NCEI, qui pour Porto Rico / USVI ne contient qu’un seul événement exploitable après 1900 (1918, passage de Mona).",
      "Les codes de validité NCEI vont de −1 à 4 : −1 erroné, 0 seiche ou perturbation fluviale/lacustre seulement, 1 très douteux, 2 discutable, 3 probable, 4 certain.",
    ],
  },
  {
    heading: "Informations tsunami en direct",
    paragraphs: [
      "Les flux Atom et CAP NTWC / PTWC de tsunami.gov et les alertes NWS sont affichés tels qu’émis, avec un lien vers l’émetteur. Blue Intelligence ne les reformule jamais et ne les mélange jamais au modèle de criblage.",
      "Modes des bouées NOAA DART : T = 1 est le mode standard de 15 minutes, T = 2 le mode événement à 1 minute et T = 3 le mode événement à 15 secondes. Un relevé de plus de 12 heures est marqué ancien.",
      "NEAMTHM18 donne la hauteur maximale d’inondation (MIH) par probabilité de dépassement en 50 ans, pas par an. La MIH d’un POI est la moyenne le long de la côte derrière ce POI ; les maxima locaux peuvent être 3 à 4 fois plus élevés.",
    ],
  },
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
dataEn.sections.push({
  heading: "Tsunami screening sources",
  paragraphs: [
    "USGS Slab2, Hayes et al. (2018), doi:10.5066/F7PV6JNV (public domain).",
    "NOAA ETOPO 2022, doi:10.25921/fd45-gt74 (public domain).",
    "NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7 (public domain).",
    "USGS ComCat / ANSS earthquake catalogue (public domain).",
    "NOAA NTWC / PTWC (tsunami.gov) and the NWS API (public domain). Their products are shown as issued; Blue Intelligence is not an official warning.",
    "NOAA NDBC DART buoys (public domain).",
    "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0, Europe/Mediterranean only.",
  ],
  links: tsunamiDataLinks,
});
dataFr.sections.push({
  heading: "Sources du criblage tsunami",
  paragraphs: [
    "USGS Slab2, Hayes et al. (2018), doi:10.5066/F7PV6JNV (domaine public, public domain).",
    "NOAA ETOPO 2022, doi:10.25921/fd45-gt74 (domaine public).",
    "Base NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7 (domaine public).",
    "Catalogue de séismes USGS ComCat / ANSS (domaine public).",
    "NOAA NTWC / PTWC (tsunami.gov) et l’API NWS (domaine public). Leurs produits sont affichés tels qu’émis ; Blue Intelligence n’est pas une alerte officielle.",
    "Bouées NOAA NDBC DART (domaine public).",
    "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0, Europe/Méditerranée uniquement.",
  ],
  links: tsunamiDataLinks,
});
aiEn.sections.push({
  heading: "Tsunami module and AI",
  paragraphs: [
    "The AI brief only selects and copies facts from the numeric ledger, tsunami facts included, and fails closed otherwise. Any brief with warning or evacuation wording falls back to the sourced fact list.",
    "No AI is used in any physical computation: Okada, travel time, Green’s law and probabilities are deterministic TypeScript, checked by independent numeric tests.",
    "The AI never generates or rephrases official warnings. Official bulletin text is kept as untrusted data and shown only as issued. Every tsunami brief ends with: not an official warning.",
    "Development was assisted by AI tools; the results are verified by tests.",
  ],
});
aiFr.sections.push({
  heading: "Module tsunami et IA",
  paragraphs: [
    "Le résumé IA ne fait que sélectionner et recopier des faits du registre numérique, faits tsunami compris, et échoue de façon fermée sinon. Tout résumé contenant une formulation d’alerte ou d’évacuation est remplacé par la liste de faits sourcés.",
    "Aucune IA n’intervient dans un calcul physique : Okada, temps de trajet, loi de Green et probabilités sont du TypeScript déterministe, vérifié par des tests numériques indépendants.",
    "L’IA ne génère ni ne reformule jamais d’alerte officielle. Le texte des bulletins officiels reste une donnée non fiable et n’est affiché que tel qu’émis. Chaque résumé tsunami se termine par : pas une alerte officielle.",
    "Le développement a été assisté par des outils d’IA ; les résultats sont vérifiés par des tests.",
  ],
});

methodsEn.sections.push(
  {
    ...methodDetails("m1", "en"),
    heading: "M1 · Compound flooding",
    paragraphs: [
      "NOAA CO-OPS tide gauges, EarthScope velocities and IPCC projections describe distinct contributions to relative water levels.",
    ],
  },
  {
    ...methodDetails("m2", "en"),
    heading: "M2 · Storm surge",
    paragraphs: [
      "A HURDAT2 track and an ETOPO shelf profile give an order-of-magnitude estimate at the reference coast.",
    ],
  },
  {
    ...methodDetails("m3", "en"),
    heading: "M3 · Marine heatwaves and coral heat stress",
    paragraphs: [
      "NOAA CoralTemp supplies the seasonal sea-surface temperature series. Regional Coral Reef Watch stations supply the daily HotSpot observations.",
    ],
  },
  {
    ...methodDetails("m4", "en"),
    heading: "M4 · Sargassum drift",
    paragraphs: [
      "NOAA AOML satellite pixels above the AFAI threshold seed trajectories driven by Open-Meteo currents and winds.",
    ],
  },
  {
    ...methodDetails("m5", "en"),
    heading: "M5 · River plumes",
    paragraphs: [
      "Pair USGS discharge peaks with NOAA CoastWatch optical observations to screen conditions favourable to harmful algal blooms.",
    ],
  },
  {
    ...methodDetails("m6", "en"),
    heading: "M6 · Multi-hazard synthesis",
    paragraphs: [
      "Each hazard retains its original fact, source, unit and timestamp in the Landfall Ledger.",
    ],
  },
  {
    ...methodDetails("m7", "en"),
    heading: "M7 · Saltwater intrusion",
    paragraphs: [
      "Use USGS specific conductance to estimate practical salinity and well observations to screen groundwater head.",
    ],
  },
  {
    ...methodDetails("m8", "en"),
    heading: "M8 · Sediment budget",
    paragraphs: [
      "NOAA NDBC observations and Open-Meteo wave estimates remain separate inputs to the coastal sediment budget.",
    ],
  },
  {
    ...methodDetails("m9", "en"),
    heading: "M9 · Coastal hypoxia",
    paragraphs: [
      "USGS sensors measure dissolved oxygen locally. NDBC observations provide offshore context.",
    ],
  },
  {
    ...methodDetails("m10", "en"),
    heading: "M10 · Saharan dust",
    paragraphs: [
      "AERONET observations identify dust-like optical conditions. CAMS supplies modelled airborne dust concentration.",
    ],
  },
  {
    ...methodDetails("m11", "en"),
    heading: "M11 · Port resilience",
    paragraphs: ["Compare quay elevation and projected water level on the same vertical datum."],
  },
  {
    ...methodDetails("m12", "en"),
    heading: "M12 · FAIR export",
    paragraphs: [
      "The archive contains the selected ledger facts, their provenance and uncertainty, source licences and reproducible MATLAB scripts.",
    ],
  },
  {
    heading: "Operational views",
    paragraphs: [
      "Captain. NOAA CO-OPS predictions and same-time observations give the tide window and set-down, max(0, predicted − observed). Clearance is chart sounding + tide − draft − margin − set-down, using user chart sounding and vessel inputs. ETOPO is excluded. The additional cards show wave power and local observations separately from clearance. Not for navigation.",
      "Expedition Lead. Rank public port and marina positions by great-circle distance within the chosen radius. List USGS conductance-derived salinity against a user threshold and show FloodNet depth where covered. Missing module data stay unavailable. Proximity cannot establish harbour safety or drinking-water quality. Not for navigation.",
      "Shore Watchroom. Lists clearance, depth and climatology facts copied into the Landfall Ledger from those sections. A missing source stays visible as a gap. No under-keel clearance is computed from ETOPO. This watch is not an official warning product.",
      "Story Mode. Fixed templates cite ledger fact identifiers for depth, trench distance, discharge, quake magnitude and coral heat stress when available. The discharge illustration divides a day’s equivalent volume by 2,500 m³ per pool. It adds no observations and uses no language model.",
      "Port Call. Relayed OpenStreetMap points are sorted by great-circle distance. An MPA point-in-polygon test supplies local protected-area context. Macrostrat, Wikipedia, OBIS and iNaturalist add shore context. The metronome interval uses the measured dominant wave period Tp in seconds where available. Sites, opening hours and records may be incomplete; this view makes no berth or navigation assessment.",
    ],
  },
);
methodsFr.sections.push(
  {
    ...methodDetails("m1", "fr"),
    heading: "M1 · Submersion composée",
    paragraphs: [
      "Les marégraphes NOAA CO-OPS, les vitesses EarthScope et les projections du GIEC décrivent différentes contributions au niveau relatif de la mer.",
    ],
  },
  {
    ...methodDetails("m2", "fr"),
    heading: "M2 · Surcote",
    paragraphs: [
      "Une trajectoire HURDAT2 et un profil du plateau ETOPO donnent un ordre de grandeur pour la côte de référence.",
    ],
  },
  {
    ...methodDetails("m3", "fr"),
    heading: "M3 · Canicules marines et stress thermique corallien",
    paragraphs: [
      "NOAA CoralTemp fournit la série saisonnière de température de surface. Les stations régionales de Coral Reef Watch fournissent les observations quotidiennes de HotSpot.",
    ],
  },
  {
    ...methodDetails("m4", "fr"),
    heading: "M4 · Dérive des sargasses",
    paragraphs: [
      "Les pixels satellitaires NOAA AOML dépassant le seuil AFAI initialisent les trajectoires soumises aux courants et vents Open-Meteo.",
    ],
  },
  {
    ...methodDetails("m5", "fr"),
    heading: "M5 · Panaches fluviaux",
    paragraphs: [
      "Associer les pics de débit USGS aux observations optiques NOAA CoastWatch pour évaluer les conditions favorables aux efflorescences algales nuisibles.",
    ],
  },
  {
    ...methodDetails("m6", "fr"),
    heading: "M6 · Synthèse multialéas",
    paragraphs: [
      "Chaque aléa conserve dans Landfall Ledger son fait d’origine, sa source, son unité et son horodatage.",
    ],
  },
  {
    ...methodDetails("m7", "fr"),
    heading: "M7 · Intrusion saline",
    paragraphs: [
      "La conductivité spécifique USGS permet d’estimer la salinité pratique et les relevés de puits renseignent la charge de la nappe.",
    ],
  },
  {
    ...methodDetails("m8", "fr"),
    heading: "M8 · Bilan sédimentaire",
    paragraphs: [
      "Les observations NOAA NDBC et les estimations de vagues Open-Meteo alimentent séparément le bilan sédimentaire côtier.",
    ],
  },
  {
    ...methodDetails("m9", "fr"),
    heading: "M9 · Hypoxie côtière",
    paragraphs: [
      "Les capteurs USGS mesurent localement l’oxygène dissous. Les observations NDBC renseignent les conditions au large.",
    ],
  },
  {
    ...methodDetails("m10", "fr"),
    heading: "M10 · Poussière saharienne",
    paragraphs: [
      "Les observations AERONET détectent une signature optique compatible avec les poussières. CAMS en modélise la concentration atmosphérique.",
    ],
  },
  {
    ...methodDetails("m11", "fr"),
    heading: "M11 · Résilience portuaire",
    paragraphs: [
      "Comparer la cote du quai et la projection du niveau d’eau sur le même référentiel vertical.",
    ],
  },
  {
    ...methodDetails("m12", "fr"),
    heading: "M12 · Export FAIR",
    paragraphs: [
      "L’archive réunit les faits sélectionnés du registre, leur provenance, leurs incertitudes, les licences des sources et les scripts MATLAB permettant de reproduire les calculs.",
    ],
  },
  {
    heading: "Vues opérationnelles",
    paragraphs: [
      "Capitaine (Captain). Les prévisions NOAA CO-OPS et les observations de même horodatage donnent la fenêtre de marée et la décote, max(0, prévision − observation). La marge sous quille vaut sonde de carte + marée − tirant d’eau − marge − décote, à partir d’une sonde et de paramètres navire saisis. ETOPO est exclu. Les cartes supplémentaires présentent la puissance des vagues et les observations locales séparément de la marge. Ne pas utiliser pour la navigation.",
      "Responsable d’expédition (Expedition Lead). Classer les ports et marinas publics selon la distance orthodromique dans le rayon choisi. Comparer la salinité dérivée de la conductance USGS à un seuil saisi et afficher la hauteur d’eau FloodNet là où elle est couverte. Les résultats manquants restent indisponibles. La proximité n’établit ni la sécurité d’un port ni la potabilité. Ne pas utiliser pour la navigation.",
      "PC Terre (Shore Watchroom). Liste les faits de formalités, de profondeur et de climatologie recopiés dans le registre Landfall depuis ces sections. Une source absente reste visible comme une lacune. Aucune marge sous quille n’est calculée à partir d’ETOPO. Cette veille n’est pas un produit d’alerte officiel.",
      "Mode récit (Story Mode). Des gabarits fixes citent les identifiants du registre pour la profondeur, la distance à la fosse, le débit, la magnitude d’un séisme et le stress thermique corallien lorsque ces faits sont disponibles. L’illustration de débit divise le volume équivalent d’une journée par 2 500 m³ par bassin. Elle n’ajoute aucune observation et n’utilise aucun modèle de langage.",
      "Escale (Port Call). Les points OpenStreetMap relayés sont triés par distance orthodromique. Un test point-polygone indique la présence dans une aire marine protégée. Macrostrat, Wikipédia, OBIS et iNaturalist documentent le contexte à terre. L’intervalle du métronome reprend la période dominante Tp mesurée en secondes, lorsqu’elle est disponible. Les lieux, horaires et relevés peuvent être incomplets. La vue n’évalue ni l’accostage ni la navigation.",
    ],
  },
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
  {
    href: "https://atmosphere.copernicus.eu/",
    label: "Copernicus Atmosphere Monitoring Service (CAMS)",
  },
  { href: "https://aeronet.gsfc.nasa.gov/new_web/data_usage.html", label: "AERONET" },
  { href: "https://www.openstreetmap.org/copyright", label: "OpenStreetMap" },
  { href: "https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use", label: "Wikimedia" },
  { href: "https://www.macrostrat.org/about", label: "Macrostrat" },
  { href: "https://manual.obis.org/policy.html", label: "OBIS" },
  { href: "https://www.inaturalist.org/pages/terms", label: "iNaturalist" },
];
dataEn.sections.push({
  heading: "Landfall Ledger sources",
  paragraphs: [
    "U.S. government data from NOAA and USGS are public domain. The NOAA sources include CO-OPS tides and datums, NHC active products and HURDAT2 tracks, NDBC buoy observations, Coral Reef Watch and CoastWatch CoralTemp and VIIRS (chlorophyll and Kd490), and AOML AFAI. USGS water observations come from Water Data for the Nation and NWIS. Credit the agency and product. AR6 projections cite the IPCC AR6 / FACTS archive.",
    "Open-Meteo marine and weather forecast data and the air-quality API output use CC BY 4.0. Credit Open-Meteo and the underlying Copernicus Atmosphere Monitoring Service (CAMS) for the dust data. The free API also has non-commercial use and request limits.",
    "NASA / International AERONET Federation data are public domain. Follow AERONET’s citation policy: cite the relevant AERONET papers and site publications, credit site investigators and consult them where practical.",
    "OpenStreetMap contributors supply points via Overpass under the Open Database License (ODbL). The English and French Wikipedia extracts use CC BY-SA 4.0, with a link back to the article for attribution. Images can have different terms. Macrostrat map data use CC BY 4.0. Credit Macrostrat and the original map source.",
    "Ocean Biodiversity Information System (OBIS) occurrences retain the licence reported for their dataset or record, including CC0, CC BY and CC BY-NC. Cite OBIS and the relevant datasets. iNaturalist supplies nearby plant species counts and contributor photos. Photo rights vary by item; use the reported credit and licence wherever supplied.",
  ],
  links: landfallDataLinks,
});
dataFr.sections.push({
  heading: "Sources de Landfall Ledger",
  paragraphs: [
    "Les données du gouvernement des États-Unis produites par la NOAA et l’USGS relèvent du domaine public. Les sources NOAA incluent les marées et références CO-OPS, les produits actifs et trajectoires HURDAT2 du NHC, les bouées NDBC, Coral Reef Watch, CoralTemp et VIIRS de CoastWatch (chlorophylle et Kd490), et l’AFAI d’AOML. Les observations hydrologiques USGS proviennent de Water Data for the Nation et de NWIS. Citer l’agence et le produit. Les projections AR6 citent l’archive GIEC AR6 / FACTS.",
    "Les prévisions marines et météorologiques Open-Meteo et les résultats de l’API de qualité de l’air sont sous CC BY 4.0. Citer Open-Meteo et le service Copernicus de surveillance de l’atmosphère (CAMS) pour les poussières. L’API gratuite est aussi soumise à un usage non commercial et à des limites de requêtes.",
    "Les données de la NASA et de la fédération internationale AERONET relèvent du domaine public. Suivre la politique de citation AERONET en citant les articles pertinents du réseau et des stations, en créditant les responsables des sites et en les consultant si possible.",
    "Les contributeurs OpenStreetMap fournissent les points via Overpass sous licence Open Database License (ODbL). Les extraits Wikipédia en anglais et en français sont sous CC BY-SA 4.0, avec un lien vers l’article pour l’attribution. Les images peuvent avoir des conditions différentes. Les données cartographiques Macrostrat sont sous CC BY 4.0. Citer Macrostrat et la source d’origine de la carte.",
    "Les occurrences de l’Ocean Biodiversity Information System (OBIS) conservent la licence déclarée par jeu de données ou par relevé, dont CC0, CC BY et CC BY-NC. Citer OBIS et les jeux concernés. iNaturalist fournit les décomptes d’espèces végétales proches et les photos des contributeurs. Les droits des photos varient selon l’élément. Reprendre le crédit et la licence indiqués lorsqu’ils sont fournis.",
  ],
  links: landfallDataLinks,
});

aiEn.sections.push({
  heading: "Landfall Ledger templates and inputs",
  paragraphs: [
    "Watch Briefing and Story Mode render deterministic templates from ledger facts. Neither makes an LLM call. Facts tagged user_input, including the Leopard 46 example and operator assumptions, are never cited as measurements.",
    "The optional AI brief selects and copies facts from its validated ledger only. It fails closed when grounding fails, leaving sourced facts available on the place card.",
  ],
});
aiFr.sections.push({
  heading: "Gabarits et entrées de Landfall Ledger",
  paragraphs: [
    "Le bulletin de veille (Watch Briefing) et le mode récit (Story Mode) appliquent des gabarits déterministes aux faits du registre sans appel à un modèle de langage (LLM). Les faits étiquetés user_input, dont l’exemple Leopard 46 et les hypothèses saisies, ne sont jamais cités comme des mesures.",
    "Le résumé IA optionnel sélectionne et recopie uniquement les faits de son registre validé. Si la validation échoue, aucun résumé n’est publié et les faits sourcés restent visibles sur la fiche.",
  ],
});

methodsEn.sections.push(
  {
    anchor: "journey-relevance-order",
    heading: "Journey relevance order",
    paragraphs: [
      "The place card, the expedition list and Apply journey layers order sources with a fixed rule. The order is a display choice. It is not a measurement and it does not say how accurate a source is. The weights are choices recorded in the source relevance catalogue.",
      "A place is given a coastal regime only when it is within 100 km of a Berry-Mappemonde route stop or of the sailed track. Otherwise the interface says the place is off the expedition route and the regime contribution is 0. There is no latitude fallback. The Mediterranean extent stops at the Strait of Gibraltar, excludes the Bay of Biscay, and excludes the Black Sea.",
      "Coverage contributes a factor of 1 inside a source's declared region, 0.75 for a global source outside that region, and 0 outside a regional-only source. Regime affinity contributes 0 to 40. The operational view contributes 0 to 35. Land Safety Watch uses the Shore Watchroom view weights, because that view had none of its own. A vessel draft of at least 1.8 m adds the catalogue draft bonus on the Captain and Port Call views for the sources that declare one.",
      "A loaded or pending signal changes the order number only for a module wired to a live read: approach depth and climatology on the place card, salinity and FloodNet on the expedition view. Other modules do not show a signal line. Sections stay in coverage, regime and view order, so a late response does not move them. Visitor labels are Most relevant here, Also relevant, and Outside usual coverage. The numeric order is not shown. A missing month is not replaced by June.",
    ],
  },
  {
    anchor: "journey-weights",
    heading: "Journey relevance weight reasoning",
    paragraphs: [
      "Coverage (domain factor): 1.0 inside declared regional extent, 0.75 for global sources outside their region, 0 for regional-only sources outside their extent. This reflects that a source with local infrastructure (e.g., EMODnet in Europe) is more directly usable there than a global model.",
      "Regime affinity (0–40): Higher where the physical process is most active or best observed. Depth gets 38 on temperate shelf (dense EMODnet coverage, complex bathymetry) vs 25 in open ocean (ETOPO only, lower resolution). Marine heatwaves get 40 in Indo-Pacific reefs (coral bleaching risk) and 38 in Mediterranean (Medicanes, high DHW). Sargassum gets 40 in Caribbean trade-wind regime (AFAI domain core) and 25 in open ocean (drift only). Tsunami hazard gets 40 in Indo-Pacific reef/atoll (subduction zones) and 38 in Mediterranean (NEAMTHM18 zone). Saltwater intrusion gets 38 in river estuaries (direct groundwater–sea interaction). Compound flooding gets 40 in river estuaries (river + surge interaction). Storm surge gets 40 in Caribbean (hurricane frequency). Coastal hypoxia gets 35 in river estuaries and temperate shelf (stratification + nutrients). Seismic/GNSS gets 35 in temperate shelf, Caribbean, Indo-Pacific (plate boundaries). FloodNet gets 40 in river estuary (urban flooding) and 30 in cold NW Atlantic (nor'easters). USGS water gets 40 in river estuaries (dense gauge networks). SAL dust gets 40 in Caribbean trade-wind (SAL corridor). Port resilience gets 35 on Captain/Port Call views (operational need). Multi-hazard synthesis gets 35–38 across regimes (integrated view).",
      "Operational view (0–35): Science view prioritizes all science modules (35). Captain view prioritizes depth, storm surge, tsunami, port resilience (35). Expedition view prioritizes seismic, tsunami, storm surge, depth (35). Shore Watchroom prioritizes depth, climatology, tsunami, seismic, USGS water (30–35). Story Mode prioritizes papers, exports, climatology (30). Port Call view prioritizes depth, port resilience, harbour offices, storm surge (35). Land Safety Watch mirrors Shore Watchroom.",
      "Draft bonus (+3 to +5): Applies on Captain and Port Call views for bathymetric sources (EMODnet, ETOPO, DART/SLAB2, CMEMS, Open-Meteo, harbour offices) when vessel draft ≥ 1.8 m, because under-keel clearance is safety-critical.",
      "Signal state (0–25, not used for tier): Measured/computed = 25, pending/unknown = 12, empty/unavailable = 0. Only shown for modules wired to live reads (depth, climatology on place card; salinity, FloodNet on expedition view). Does not change the visitor tier, only the display order within the tier.",
    ],
  },
  {
    anchor: "copernicus-eo",
    heading: "Copernicus coastal Earth observation",
    paragraphs: [
      "Sentinel-2 L2A optical screening uses NDTI (red minus green, normalized), NDCI (red edge minus red, normalized), and FAI (near-infrared relative to the red–SWIR baseline). A valid clear-water pixel has dataMask = 1 and SCL = 6. If fewer than 20% of sampled pixels pass that mask, the indices remain null with cloud_cover. Catalogue cloud percentage is separate metadata.",
      "Sentinel-1 SAR supplies all-weather surface context. Sentinel-3 OLCI, Sentinel-5P TROPOMI and CEMS GloFAS provide product context. GloFAS discharge is modeled and cannot replace gauge observations.",
    ],
  },
  {
    anchor: "nasa-eo",
    heading: "NASA coastal Earth observation",
    paragraphs: [
      "The Earthdata catalogue includes SWOT coastal sea surface height, PACE OCI ocean colour and aerosols, OPERA DISP-S1 displacement and DSWx surface-water extent, CYGNSS winds, and TEMPO hourly air-quality observations over North America.",
      "ICESat-2 ATL24 is experimental coastal bathymetry constrained by track spacing, water clarity and bottom detection. ICESAT2_FORBIDDEN excludes it from channel and berth depth, safe passage and under-keel clearance.",
      "NASA POWER supplies gridded solar and wind context. The Wahl et al. (2015) pathway requires a storm-surge fact and a measured GPM IMERG daily precipitation fact. IMERG is a satellite-derived gridded estimate for a UTC day. The pathway produces neither a composite score nor a flood depth.",
    ],
    links: [{ href: "https://doi.org/10.1038/nclimate2736", label: "Wahl et al. (2015)" }],
  },
);

methodsFr.sections.push(
  {
    anchor: "journey-relevance-order",
    heading: "Ordre de pertinence du parcours",
    paragraphs: [
      "La fiche, la liste d'expédition et Activer les couches de l'étape classent les sources avec une règle fixe. Cet ordre est un choix d'affichage. Ce n'est pas une mesure et il ne dit rien de l'exactitude d'une source. Les poids sont des choix inscrits dans le catalogue de pertinence des sources.",
      "Un lieu reçoit un régime côtier seulement s'il est à 100 km ou moins d'une escale Berry-Mappemonde ou de la trace naviguée. Sinon l'interface indique que le lieu est hors de la route de l'expédition et la contribution du régime est 0. Il n'y a pas de repli par la latitude. L'emprise méditerranéenne s'arrête au détroit de Gibraltar, exclut le golfe de Gascogne et exclut la mer Noire.",
      "La couverture contribue un facteur 1 dans la région déclarée d'une source, 0,75 pour une source mondiale hors de cette région, et 0 hors d'une source seulement régionale. L'affinité au régime contribue de 0 à 40. La vue opérationnelle contribue de 0 à 35. PC Sécurité Terre reprend les poids de vue de PC Terre, parce que cette vue n'en avait pas. Un tirant d'eau d'au moins 1,8 m ajoute le bonus de tirant d'eau du catalogue sur les vues Capitaine et Escale, pour les sources qui le déclarent.",
      "Un signal chargé ou en attente ne change le nombre d'ordre que pour un module branché sur une lecture en direct : profondeur d'approche et climatologie sur la fiche, salinité et FloodNet sur la vue expédition. Les autres modules n'affichent pas de ligne de signal. Les sections restent dans l'ordre couverture, régime et vue, donc une réponse tardive ne les déplace pas. Les libellés visibles sont Très pertinent ici, Également pertinent, et Hors couverture habituelle. L'ordre numérique n'est pas affiché. Un mois absent n'est pas remplacé par juin.",
    ],
  },
  {
    anchor: "journey-weights",
    heading: "Justification des poids de pertinence du parcours",
    paragraphs: [
      "Couverture (facteur de domaine) : 1,0 dans l'emprise régionale déclarée, 0,75 pour une source mondiale hors de sa région, 0 pour une source seulement régionale hors de son emprise. Cela reflète qu'une source avec une infrastructure locale (ex. EMODnet en Europe) est plus directement utilisable là qu'un modèle global.",
      "Affinité au régime (0–40) : Plus élevée là où le processus physique est le plus actif ou le mieux observé. La profondeur obtient 38 sur plateau tempéré (couverture EMODnet dense, bathymétrie complexe) contre 25 en haute mer (ETOPO seulement, résolution moindre). Les canicules marines obtiennent 40 sur les récifs Indo-Pacifique (risque de blanchiment) et 38 en Méditerranée (médicanes, DHW élevé). Les sargasses obtiennent 40 aux alizés caraïbes (cœur du domaine AFAI) et 25 en haute mer (dérive seulement). Le risque tsunami obtient 40 sur les récifs/atolls Indo-Pacifique (zones de subduction) et 38 en Méditerranée (zone NEAMTHM18). L'intrusion saline obtient 38 en estuaire (interaction nappe–mer directe). La submersion composée obtient 40 en estuaire (interaction fleuve + surcote). La surcote cyclonique obtient 40 aux Caraïbes (fréquence ouragans). L'hypoxie côtière obtient 35 en estuaire et plateau tempéré (stratification + nutriments). Sismicité/GNSS obtient 35 sur plateau tempéré, Caraïbes, Indo-Pacifique (frontières de plaques). FloodNet obtient 40 en estuaire (inondation urbaine) et 30 dans l'Atlantique NW froid (tempêtes nordiques). L'eau USGS obtient 40 en estuaires (réseaux de jauge denses). La poussière SAL obtient 40 aux alizés caraïbes (couloir SAL). La résilience portuaire obtient 35 sur les vues Capitaine/Escale (besoin opérationnel). La synthèse multi-aléas obtient 35–38 selon les régimes (vue intégrée).",
      "Vue opérationnelle (0–35) : La vue Science privilégie tous les modules scientifiques (35). La vue Capitaine privilégie profondeur, surcote, tsunami, résilience portuaire (35). La vue Expédition privilégie sismicité, tsunami, surcote, profondeur (35). PC Terre privilégie profondeur, climatologie, tsunami, sismicité, eau USGS (30–35). Carnet d'Étape privilégie publications, exports, climatologie (30). Vue Escale privilégie profondeur, résilience portuaire, capitaineries, surcote (35). PC Sécurité Terre reprend PC Terre.",
      "Bonus tirant d'eau (+3 à +5) : S'applique sur les vues Capitaine et Escale pour les sources bathymétriques (EMODnet, ETOPO, DART/SLAB2, CMEMS, Open-Meteo, capitaineries) quand le tirant d'eau ≥ 1,8 m, car la marge sous quille est critique pour la sécurité.",
      "État du signal (0–25, non utilisé pour le niveau) : Mesuré/calculé = 25, en attente/inconnu = 12, vide/indisponible = 0. Affiché seulement pour les modules branchés sur une lecture en direct (profondeur, climatologie sur la fiche ; salinité, FloodNet sur la vue expédition). Ne change pas le niveau visiteur, seulement l'ordre d'affichage à l'intérieur du niveau.",
    ],
  },
  {
    anchor: "copernicus-eo",
    heading: "Observation côtière Copernicus",
    paragraphs: [
      "Le criblage optique Sentinel-2 L2A utilise le NDTI (rouge moins vert, normalisé), le NDCI (bord du rouge moins rouge, normalisé) et le FAI (proche infrarouge par rapport à la ligne de base rouge–SWIR). Un pixel d’eau claire valide a dataMask = 1 et SCL = 6. Sous le seuil de 20 % de pixels valides, les indices restent nuls avec le motif cloud_cover. La couverture nuageuse du catalogue est une métadonnée distincte.",
      "Le radar Sentinel-1 fournit un contexte de surface par tous les temps. Sentinel-3 OLCI, Sentinel-5P TROPOMI et CEMS GloFAS apportent un contexte complémentaire. Le débit GloFAS est modélisé et ne remplace pas les mesures des stations.",
    ],
  },
  {
    anchor: "nasa-eo",
    heading: "Observation côtière de la NASA",
    paragraphs: [
      "Le catalogue Earthdata couvre la hauteur de mer côtière SWOT, la couleur de l’océan et les aérosols PACE OCI, le déplacement OPERA DISP-S1, l’étendue des eaux OPERA DSWx, les vents CYGNSS et la qualité de l’air horaire TEMPO sur l’Amérique du Nord.",
      "La bathymétrie expérimentale ICESat-2 ATL24 dépend de l’espacement des traces, de la clarté de l’eau et de la détection du fond. ICESAT2_FORBIDDEN l’exclut des profondeurs de chenal et de poste, du passage sûr et du calcul de la marge sous quille.",
      "NASA POWER fournit le contexte solaire et éolien maillé. La voie de Wahl et al. (2015) exige un fait de surcote et un fait mesuré de précipitations quotidiennes GPM IMERG. IMERG fournit une estimation satellitaire maillée sur une journée UTC. La voie ne calcule ni score composite ni hauteur d’inondation.",
    ],
    links: [{ href: "https://doi.org/10.1038/nclimate2736", label: "Wahl et al. (2015)" }],
  },
);

const copernicusTerms = [
  {
    href: "https://dataspace.copernicus.eu/terms-and-conditions",
    label: "Copernicus Data Space Ecosystem",
  },
  {
    href: "https://marine.copernicus.eu/user-corner/service-commitments-and-licence",
    label: "Copernicus Marine Service",
  },
];
const nasaTerms = [
  { href: "https://www.earthdata.nasa.gov/data/use-data/data-use-policy", label: "NASA Earthdata" },
];

dataEn.sections.push(
  {
    anchor: "copernicus-eo",
    heading: "Copernicus Sentinel and CMEMS",
    paragraphs: [
      "Credit the European Union Copernicus programme, the Sentinel mission and product, and the Copernicus Marine Service for CMEMS data. Follow the applicable product terms.",
    ],
    links: copernicusTerms,
  },
  {
    anchor: "nasa-eo",
    heading: "NASA EOSDIS and NASA POWER",
    paragraphs: [
      "NASA-produced U.S. government data are public domain (US-PD). Credit NASA EOSDIS, the mission, the distributing DAAC and NASA POWER where applicable. Check collection-specific terms for third-party material.",
    ],
    links: nasaTerms,
  },
);

dataFr.sections.push(
  {
    anchor: "copernicus-eo",
    heading: "Copernicus Sentinel et CMEMS",
    paragraphs: [
      "Citer le programme Copernicus de l’Union européenne, la mission et le produit Sentinel, ainsi que le Copernicus Marine Service pour les données CMEMS. Respecter les conditions de chaque produit.",
    ],
    links: copernicusTerms,
  },
  {
    anchor: "nasa-eo",
    heading: "NASA EOSDIS et NASA POWER",
    paragraphs: [
      "Les données produites par la NASA en tant qu’agence du gouvernement des États-Unis relèvent du domaine public (US-PD). Citer NASA EOSDIS, la mission, le DAAC distributeur et NASA POWER selon le produit. Vérifier les conditions de chaque collection pour les contenus de tiers.",
    ],
    links: nasaTerms,
  },
);
