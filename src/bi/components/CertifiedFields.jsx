import { provenanceKind, publishedField, publishedHttpUrl } from "@/lib/bi-certified";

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
    lat: "Latitude",
    lon: "Longitude",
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
    lat: "Latitude",
    lon: "Longitude",
    yes: "Oui",
    no: "Non",
    not_hydrographic_chart:
      "Ceci n’est pas une carte hydrographique. Ne pas utiliser pour la navigation.",
  },
};

const copy = (lang) => labels[lang] ?? labels.en;

function fieldLabel(lang, key) {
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

const confidenceLevels = {
  port: /^C[0-4]$/,
  office: /^O[0-2]$/,
  marina: /^M[0-2]$/,
  project: /^P[0-2]$/,
};

export function CertificationBadge({ properties, kind, lang }) {
  const level = publishedField(properties, "confidence_level");
  if (typeof level !== "string" || !confidenceLevels[kind].test(level)) return null;
  const label = copy(lang).confidence_level;
  return (
    <span
      className="inline-block rounded border border-m-line px-1.5 py-0.5 text-[11px] leading-4 text-m-accent-fg"
      aria-label={`${label} ${level}`}
      title={label}
    >
      BI V3 · {level}
    </span>
  );
}

function provenanceEntries(value, path = []) {
  const kind = provenanceKind(value);
  if (kind) return [{ path, kind }];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, entry]) => provenanceEntries(entry, [...path, key]));
}

export function ValueProvenance({ properties, lang }) {
  const entries = provenanceEntries(properties?.value_provenance);
  if (entries.length === 0) return null;
  return (
    <details className="text-xs text-m-fg2">
      <summary className="cursor-pointer">{copy(lang).value_provenance}</summary>
      <ul className="mt-1 space-y-0.5">
        {entries.map(({ path, kind }) => (
          <li key={path.join(".")}>
            {path.length > 0 && <>{path.map((key) => fieldLabel(lang, key)).join(" / ")} · </>}
            <span className="font-mono">{kind}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Field({ properties, path, lang, link = false }) {
  const text = publishedText(properties, path, lang);
  const url = link && publishedHttpUrl(publishedField(properties, path));
  if (text === null) return null;
  return (
    <p className="break-words">
      <span className="font-medium">{fieldLabel(lang, path.split(".").at(-1))}</span>
      {" · "}
      {url ? (
        <a className="text-m-accent-fg underline" href={url} target="_blank" rel="noreferrer">
          {text}
        </a>
      ) : (
        text
      )}
    </p>
  );
}

export function CertifiedClearance({ properties, lang }) {
  const evidence = (key) => publishedText(properties, `official_evidence.${key}`, lang);
  const url = publishedHttpUrl(publishedField(properties, "official_evidence.url"));
  const quote = evidence("quote");
  const title = evidence("act_title");
  const verified = evidence("verified_at");
  const points = publishedField(properties, "clearance_points");
  const pointFields = ["lat", "lon", "coord_source", "opening_hours", "quote", "source"];
  const pointPaths = Array.isArray(points)
    ? points.flatMap((_, index) => {
        const path = `clearance_points.${index}`;
        return pointFields.some((key) => publishedText(properties, `${path}.${key}`, lang) !== null)
          ? [path]
          : [];
      })
    : [];
  return (
    <>
      <CertificationBadge properties={properties} kind="port" lang={lang} />
      {(url || quote || title || verified) && (
        <div className="space-y-1 text-xs" data-testid="certified-official-evidence">
          <h4 className="font-medium">{copy(lang).official_evidence}</h4>
          {url ? (
            <a
              className="break-words text-m-accent-fg underline"
              href={url}
              target="_blank"
              rel="noreferrer"
            >
              {title || url}
            </a>
          ) : (
            title && <p>{title}</p>
          )}
          {quote && (
            <blockquote className="border-l border-m-line pl-2 whitespace-pre-line">
              {quote}
            </blockquote>
          )}
          {verified && (
            <p>
              {copy(lang).verified_at} · {verified}
            </p>
          )}
        </div>
      )}
      {pointPaths.length > 0 && (
        <div className="space-y-1 text-xs">
          <h4 className="font-medium">{copy(lang).clearance_points}</h4>
          <ul className="space-y-2">
            {pointPaths.map((path) => (
              <li className="border-l border-m-line pl-2" key={path}>
                {pointFields.map((key) => (
                  <Field
                    key={key}
                    properties={properties}
                    path={`${path}.${key}`}
                    lang={lang}
                    link={key === "source" || key === "coord_source"}
                  />
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {["documents", "fees", "opening_hours", "last_checked"].map((key) => (
        <Field key={key} properties={properties} path={`formalities_details.${key}`} lang={lang} />
      ))}
      <ValueProvenance properties={properties} lang={lang} />
    </>
  );
}

export function OfficeDetails({ properties, lang, showContact = false }) {
  return (
    <>
      <CertificationBadge properties={properties} kind="office" lang={lang} />
      {showContact && (
        <>
          <Field properties={properties} path="telephone" lang={lang} />
          <Field properties={properties} path="canal_vhf" lang={lang} />
        </>
      )}
      <Field properties={properties} path="opening_hours" lang={lang} />
      <Field properties={properties} path="has_clearance_desk" lang={lang} />
      <Field properties={properties} path="official_site" lang={lang} link />
      <ValueProvenance properties={properties} lang={lang} />
    </>
  );
}

export function MarinaDraftWarning({ disclaimer, lang }) {
  const text = typeof disclaimer === "string" && disclaimer.trim() ? disclaimer : null;
  const warning = copy(lang).not_hydrographic_chart;
  return (
    <p className="mt-0.5 text-amberx" role="note" data-testid="not-hydrographic-chart">
      {warning}
      {text && text !== warning && <> {text}</>}
    </p>
  );
}

export function MarinaDetails({ properties, lang }) {
  const draft = publishedField(properties, "tirant_eau_max_metres");
  const hasDraft =
    typeof draft === "number"
      ? Number.isFinite(draft) && draft >= 0
      : typeof draft === "string" && /^\d+(?:[.,]\d+)?$/.test(draft.trim());
  const disclaimer = publishedField(properties, "not_hydrographic_chart");
  const fields = ["canal_vhf", "places_visiteurs", "services_disponibles"];
  const badge = CertificationBadge({ properties, kind: "marina", lang });
  if (
    !badge &&
    !hasDraft &&
    disclaimer !== true &&
    !(typeof disclaimer === "string" && disclaimer.trim()) &&
    !fields.some((key) => publishedText(properties, key, lang) !== null) &&
    provenanceEntries(properties?.value_provenance).length === 0
  )
    return null;
  return (
    <section
      className="space-y-1 rounded-md border border-m-line p-3 text-xs"
      data-testid="certified-marina"
    >
      {badge}
      {fields.map((key) => (
        <Field key={key} properties={properties} path={key} lang={lang} />
      ))}
      {hasDraft && (
        <p className="font-medium">
          {copy(lang).tirant_eau_max_metres} · {draft} m
        </p>
      )}
      {(hasDraft ||
        disclaimer === true ||
        (typeof disclaimer === "string" && disclaimer.trim())) && (
        <MarinaDraftWarning disclaimer={disclaimer} lang={lang} />
      )}
      <ValueProvenance properties={properties} lang={lang} />
    </section>
  );
}

export function ProjectDetails({ properties, lang }) {
  const sites = publishedField(properties, "sites");
  const items = Array.isArray(sites)
    ? sites.flatMap((_, index) => {
        const text = publishedText(properties, `sites.${index}`, lang);
        return text ? [{ index, text }] : [];
      })
    : [];
  const badge = CertificationBadge({ properties, kind: "project", lang });
  if (
    !badge &&
    items.length === 0 &&
    publishedText(properties, "period", lang) === null &&
    provenanceEntries(properties?.value_provenance).length === 0
  )
    return null;
  return (
    <div className="space-y-1 px-4 pb-2.5 text-xs text-m-fg2">
      {badge}
      <Field properties={properties} path="period" lang={lang} />
      {items.length > 0 && (
        <div>
          <h4 className="font-medium">{copy(lang).sites}</h4>
          <ul className="ml-4 list-disc break-words">
            {items.map(({ index, text }) => (
              <li key={index}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <ValueProvenance properties={properties} lang={lang} />
    </div>
  );
}

export function PublishedAiDisclosure({ properties, lang }) {
  if (publishedText(properties, "ai_disclosure", lang) === null) return null;
  return (
    <div className="text-xs text-m-fg2">
      <Field properties={properties} path="ai_disclosure" lang={lang} link />
    </div>
  );
}
