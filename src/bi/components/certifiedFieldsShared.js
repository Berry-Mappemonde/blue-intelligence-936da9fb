import { publishedField } from "@/lib/bi-certified";

const labels = {
  en: {
    confidence_level: "BI V3 certification level",
    official_evidence: "Official evidence",
    verified_at: "Verified",
    clearance_points: "Clearance points",
    coord_source: "Coordinate source",
    opening_hours: "Opening hours",
    quote: "Quote",
    source: "Source",
    documents: "Documents",
    fees: "Fees",
    last_checked: "Last checked",
    telephone: "Phone",
    canal_vhf: "VHF",
    has_clearance_desk: "Clearance desk",
    official_site: "Official website",
    tirant_eau_max_metres: "Published max draft",
    places_visiteurs: "Visitor berths",
    services_disponibles: "Available services",
    sites: "Project sites",
    period: "Period",
    funder: "Funder",
    ai_disclosure: "Blue Intelligence AI disclosure",
    value_provenance: "Value provenance",
    name: "Name",
    location: "Location",
    lat: "Latitude",
    lon: "Longitude",
    latitude: "Latitude",
    longitude: "Longitude",
    yes: "Yes",
    no: "No",
    not_hydrographic_chart: "This is not a hydrographic chart. Do not use for navigation.",
  },
  fr: {
    confidence_level: "Niveau de certification BI V3",
    official_evidence: "Référence officielle",
    verified_at: "Vérifié",
    clearance_points: "Points de passage des formalités",
    coord_source: "Source des coordonnées",
    opening_hours: "Horaires",
    quote: "Citation",
    source: "Source",
    documents: "Documents",
    fees: "Frais",
    last_checked: "Dernière vérification",
    telephone: "Téléphone",
    canal_vhf: "VHF",
    has_clearance_desk: "Bureau des formalités",
    official_site: "Site officiel",
    tirant_eau_max_metres: "Tirant d’eau maximal publié",
    places_visiteurs: "Places visiteurs",
    services_disponibles: "Services disponibles",
    sites: "Sites du projet",
    period: "Période",
    funder: "Financeur",
    ai_disclosure: "Déclaration IA de Blue Intelligence",
    value_provenance: "Provenance des valeurs",
    name: "Nom",
    location: "Lieu",
    lat: "Latitude",
    lon: "Longitude",
    latitude: "Latitude",
    longitude: "Longitude",
    yes: "Oui",
    no: "Non",
    not_hydrographic_chart:
      "Ceci n’est pas une carte hydrographique. Ne pas utiliser pour la navigation.",
  },
};

export const copy = (lang) => labels[lang] ?? labels.en;

export function fieldLabel(lang, key) {
  return Object.hasOwn(copy(lang), key) ? copy(lang)[key] : key.replaceAll("_", " ");
}

export function publishedText(properties, path, lang) {
  const value = publishedField(properties, path);
  if (typeof value === "string") return value.trim() ? value : null;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "boolean") return copy(lang)[value ? "yes" : "no"];
  if (Array.isArray(value)) {
    return (
      value
        .map((_, index) => publishedText(properties, `${path}.${index}`, lang))
        .filter(Boolean)
        .join(" · ") || null
    );
  }
  if (value && typeof value === "object") {
    return (
      Object.keys(value)
        .flatMap((key) => {
          const text = publishedText(properties, `${path}.${key}`, lang);
          return text === null ? [] : [`${fieldLabel(lang, key)} — ${text}`];
        })
        .join(" · ") || null
    );
  }
  return null;
}

/**
 * Internal review/QA keys that V3 publishes on each project site. They stay in the data but
 * are never printed on the public card. Every other site key (name, location, lat/lon,
 * description, link, country, ...) is still shown. Keys are compared case-insensitively with
 * spaces and hyphens read as underscores, so "geo source" and "geo-source" match too.
 */
export const INTERNAL_SITE_KEYS = [
  "verdict",
  "geo_source",
  "evidence",
  "site_ok",
  "site_id",
  "id",
  "review",
  "review_status",
  "reviewer",
];

const internalSiteKey = (key) =>
  INTERNAL_SITE_KEYS.includes(
    key
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );

export function publishedSiteText(properties, path, lang) {
  const site = publishedField(properties, path);
  if (!site || typeof site !== "object" || Array.isArray(site))
    return publishedText(properties, path, lang);
  return (
    Object.keys(site)
      .filter((key) => !internalSiteKey(key))
      .flatMap((key) => {
        const text = publishedText(properties, `${path}.${key}`, lang);
        return text === null ? [] : [`${fieldLabel(lang, key)} — ${text}`];
      })
      .join(" · ") || null
  );
}
