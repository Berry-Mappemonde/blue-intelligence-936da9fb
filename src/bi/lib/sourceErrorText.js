/**
 * Plain-language EN/FR text for the error codes the relays send (TIMEOUT, RATE_LIMIT,
 * http_502 and so on). Display only: exports, the ledger and logs keep the raw code.
 */
const TEXT = {
  en: {
    timeout: "The source took too long to answer. Try again in a minute.",
    rateLimit: "The source is getting too many requests right now. Try again in a minute.",
    outage: "The source is not answering right now. Try again later.",
    unreadable: "The source sent data that could not be read, so nothing is shown.",
    cache: "The saved copy of this data could not be read. Try again in a minute.",
    redirect: "The source tried to send the request elsewhere, which is not followed for safety.",
    auth: "The access key for this source is missing or was refused, so nothing is shown.",
    invalidInput: "This place could not be sent to the source as a valid request.",
    notAllowed: "This request is not on the list of sources the app may ask.",
    tooLarge: "The source sent more data than the app can use here.",
    notFound: "The source has no data for this request.",
    refused: "The source refused the request.",
    network: "The connection failed. Check your connection and try again.",
    unknown: "The source could not be reached. Try again later.",
  },
  fr: {
    timeout: "La source a mis trop de temps à répondre. Réessayez dans une minute.",
    rateLimit: "La source reçoit trop de demandes en ce moment. Réessayez dans une minute.",
    outage: "La source ne répond pas en ce moment. Réessayez plus tard.",
    unreadable: "La source a envoyé des données illisibles, donc rien n’est affiché.",
    cache: "La copie enregistrée de ces données n’a pas pu être lue. Réessayez dans une minute.",
    redirect:
      "La source a tenté de renvoyer la demande ailleurs, ce qui n’est pas suivi par sécurité.",
    auth: "La clé d’accès à cette source manque ou a été refusée, donc rien n’est affiché.",
    invalidInput: "Ce lieu n’a pas pu être envoyé à la source sous forme de demande valide.",
    notAllowed: "Cette demande ne figure pas dans la liste des sources autorisées.",
    tooLarge: "La source a envoyé plus de données que l’application ne peut en utiliser ici.",
    notFound: "La source n’a pas de données pour cette demande.",
    refused: "La source a refusé la demande.",
    network: "La connexion a échoué. Vérifiez votre connexion et réessayez.",
    unknown: "La source n’a pas pu être jointe. Réessayez plus tard.",
  },
};

/** Every code the relays are known to emit, mapped to one plain-language message. */
const KIND = {
  TIMEOUT: "timeout",
  UPSTREAM_TIMEOUT: "timeout",
  RATE_LIMIT: "rateLimit",
  UPSTREAM_OUTAGE: "outage",
  UPSTREAM_UNAVAILABLE: "outage",
  UPSTREAM_ERROR: "outage",
  UPSTREAM_HTTP_ERROR: "outage",
  GATEWAY_UNAVAILABLE: "outage",
  UPSTREAM: "outage",
  PARSE_FAILURE: "unreadable",
  INVALID_UPSTREAM_DATA: "unreadable",
  CACHE_UNAVAILABLE: "cache",
  UPSTREAM_REDIRECT: "redirect",
  UPSTREAM_AUTH: "auth",
  AUTH_UNCONFIGURED: "auth",
  UPSTREAM_AUTH_FAILED: "auth",
  UPSTREAM_KEY_REJECTED: "auth",
  CREDENTIALS_NOT_CONFIGURED: "auth",
  INVALID_INPUT: "invalidInput",
  PATH_NOT_ALLOWED: "notAllowed",
  METHOD_NOT_ALLOWED: "notAllowed",
  STATION_NOT_ALLOWED: "notAllowed",
  SITE_NOT_ALLOWED: "notAllowed",
  EVENT_NOT_ALLOWED: "notAllowed",
  TOO_LARGE: "tooLarge",
  NO_DATA: "notFound",
  NETWORK: "network",
};

function kindOf(code) {
  if (typeof code !== "string" || !code.trim()) return "unknown";
  const key = code.trim().toUpperCase();
  if (KIND[key]) return KIND[key];
  const http = /^HTTP_(\d{3})$/.exec(key);
  if (!http) return "unknown";
  const status = Number(http[1]);
  if (status === 429) return "rateLimit";
  if (status === 404 || status === 204) return "notFound";
  if (status === 408 || status === 504) return "timeout";
  if (status === 401 || status === 403) return "auth";
  if (status >= 300 && status < 400) return "redirect";
  if (status >= 500) return "outage";
  if (status >= 400) return "refused";
  return "unknown";
}

/** One plain sentence for a relay error code. Unknown codes get a generic sentence, never the code. */
export function sourceErrorText(code, lang) {
  const copy = TEXT[lang] ?? TEXT.en;
  return copy[kindOf(code)];
}

export const SOURCE_ERROR_TEXT = TEXT;
export const SOURCE_ERROR_CODES = Object.keys(KIND);
