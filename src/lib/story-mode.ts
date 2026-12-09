// Deterministic logbook sentences. No network and no language-model call.
import { DEPTH_ON_LAND_VALUE } from "./section-ledger";
import { formatCheckedDate, sourceLinkLabel } from "./source-label";

export const OLYMPIC_POOL_M3 = 2500;
export const FT3S_TO_M3S = 0.0283168;
const SECONDS_PER_DAY = 86_400;

export interface StoryFact {
  factId: string;
  value: number | string | null;
  unit?: string | null;
  kind?: string;
  uncertainty?: number | null;
  /** Name of the value. Used only to see whether the sentence already names it. */
  labelEn?: string;
  labelFr?: string;
  /** Name of the source, from the ledger (`source.labelEn` / `source.labelFr`). */
  sourceEn?: string;
  sourceFr?: string;
}

/** A piece of a sentence: plain text, or a link whose href is a fact value. */
export type StoryPart =
  { type: "text"; text: string } | { type: "link"; href: string; label: string; factId: string };

export interface StorySentence {
  /** The whole sentence as plain text (link parts appear as their labels). */
  text: string;
  factIds: string[];
  /** Present only when the sentence carries links; joined, it reads exactly as `text`. */
  parts?: StoryPart[];
}

type Lang = "en" | "fr";

const CATEGORY: Record<number, { en: string; fr: string }> = {
  1: { en: "Moderate", fr: "Modérée" },
  2: { en: "Strong", fr: "Forte" },
  3: { en: "Severe", fr: "Sévère" },
  4: { en: "Extreme", fr: "Extrême" },
};

export function renderStory(facts: StoryFact[], lang: Lang): StorySentence[] {
  const byId = new Map<string, StoryFact>();
  for (const fact of facts) {
    if (fact.kind !== "user_input") byId.set(fact.factId, fact);
  }
  // Port logbook first (clearance, depth, climatology), then the science facts.
  const sentences: StorySentence[] = [
    ...clearanceSentences(byId, lang),
    ...depthSentences(byId, lang),
    ...climatologySentences(byId, lang),
  ];
  const depth = byId.get("fact:etopo-depth");
  const trench = byId.get("fact:pr-trench-distance");
  const discharge = byId.get("fact:discharge") ?? byId.get("fact:discharge-raw");
  const quake = byId.has("fact:quake-latest")
    ? byId.get("fact:quake-latest")
    : byId.get("fact:quake-magnitude");
  const dhw = byId.get("fact:m3-dhw");
  const heatwave = byId.get("fact:m3-mhw-category");
  if (depth)
    sentences.push(measurement(depth, lang, "ETOPO depth is", "La profondeur ETOPO est de"));
  if (trench)
    sentences.push(
      measurement(
        trench,
        lang,
        "Distance to the Puerto Rico Trench is",
        "La distance à la fosse de Porto Rico est de",
      ),
    );
  if (discharge) sentences.push(dischargeSentence(discharge, lang));
  if (quake)
    sentences.push(
      measurement(
        quake,
        lang,
        "The latest earthquake magnitude is",
        "La magnitude du dernier séisme est de",
      ),
    );
  if (dhw)
    sentences.push(
      measurement(
        dhw,
        lang,
        "Coral Reef Watch degree heating weeks are",
        "Les Degree Heating Weeks de Coral Reef Watch sont de",
      ),
    );
  if (heatwave) sentences.push(heatwaveSentence(heatwave, lang));
  return sentences;
}

function measurement(fact: StoryFact, lang: Lang, enLead: string, frLead: string): StorySentence {
  if (!hasValue(fact))
    return cite(
      lang === "fr" ? `${unavailableFrench(frLead)}.` : `${enLead} unavailable.`,
      fact,
      lang,
    );
  const unit = fact.unit ? ` ${fact.unit}` : "";
  const exact = formatExact(fact.value);
  return cite(
    lang === "fr" ? `${frLead} ${exact}${unit}.` : `${enLead} ${exact}${unit}.`,
    fact,
    lang,
  );
}

function dischargeSentence(fact: StoryFact, lang: Lang): StorySentence {
  if (!hasValue(fact) || typeof fact.value !== "number") {
    return cite(
      lang === "fr"
        ? "Le débit fluvial USGS est indisponible."
        : "USGS river discharge is unavailable.",
      fact,
      lang,
    );
  }
  const exact = formatExact(fact.value);
  const unit = fact.unit ? ` ${fact.unit}` : "";
  const pools = poolCount(fact.value, fact.unit ?? null);
  if (pools === null) {
    return cite(
      lang === "fr"
        ? `Le débit fluvial USGS est de ${exact}${unit}. L’analogie d’une piscine olympique de 2,500 m³ (2 500 m³) n’est pas calculée pour cette unité.`
        : `USGS river discharge is ${exact}${unit}. The Olympic swimming pool analogy of 2,500 m³ is not calculated for this unit.`,
      fact,
      lang,
    );
  }
  return cite(
    lang === "fr"
      ? `Le débit fluvial USGS est de ${exact}${unit}, environ ${pools} piscines olympiques de 2,500 m³ (2 500 m³) par jour.`
      : `USGS river discharge is ${exact}${unit}, about ${pools} Olympic swimming pools of 2,500 m³ per day.`,
    fact,
    lang,
  );
}

function heatwaveSentence(fact: StoryFact, lang: Lang): StorySentence {
  if (!hasValue(fact)) {
    return cite(
      lang === "fr"
        ? "L’état de canicule marine est indisponible."
        : "Marine heatwave status is unavailable.",
      fact,
      lang,
    );
  }
  const exact = formatExact(fact.value);
  const named = typeof fact.value === "number" ? CATEGORY[fact.value] : undefined;
  if (!named) {
    return cite(
      lang === "fr"
        ? `L’état de canicule marine est ${exact}.`
        : `Marine heatwave status is ${exact}.`,
      fact,
      lang,
    );
  }
  return cite(
    lang === "fr"
      ? `L’état de canicule marine est ${named.fr} (catégorie ${exact}).`
      : `Marine heatwave status is ${named.en} (category ${exact}).`,
    fact,
    lang,
  );
}

function unavailableFrench(lead: string): string {
  if (lead.endsWith(" sont de")) return `${lead.slice(0, -" sont de".length)} sont indisponibles`;
  if (lead.endsWith(" est de")) return `${lead.slice(0, -" est de".length)} est indisponible`;
  return `${lead} indisponible`;
}

function names(text: string, label: string | undefined): boolean {
  const needle = label?.trim().toLowerCase() ?? "";
  return needle.length > 1 && text.toLowerCase().includes(needle);
}

/** Source names from the ledger. Left off when the sentence already names that source. */
function sourceTag(facts: StoryFact[], lang: Lang, text: string): string {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const fact of facts) {
    const source = (lang === "fr" ? fact.sourceFr : fact.sourceEn)?.trim() ?? "";
    if (!source || seen.has(source)) continue;
    const factLabel = lang === "fr" ? fact.labelFr : fact.labelEn;
    if (names(text, source) || names(text, factLabel)) continue;
    seen.add(source);
    labels.push(source);
  }
  if (labels.length === 0) return "";
  const word = labels.length === 1 ? "Source" : "Sources";
  const sep = lang === "fr" ? " : " : ": ";
  return `${word}${sep}${labels.join(", ")}.`;
}

function cite(text: string, fact: StoryFact, lang: Lang): StorySentence {
  const tag = sourceTag([fact], lang, text);
  return { text: tag ? `${text} ${tag}` : text, factIds: [fact.factId] };
}

function hasValue(fact: StoryFact): boolean {
  if (fact.value === null || fact.value === "") return false;
  if (fact.kind === "unavailable" || fact.kind === "absent") return false;
  return true;
}

export function formatExact(value: number | string | null): string {
  if (value === null) return "";
  return String(value);
}

export function poolCount(value: number, unit: string | null): string | null {
  const m3s = toCubicMetresPerSecond(value, unit);
  if (m3s === null) return null;
  return ((m3s * SECONDS_PER_DAY) / OLYMPIC_POOL_M3).toFixed(3);
}

function toCubicMetresPerSecond(value: number, unit: string | null): number | null {
  if (unit === "m³/s" || unit === "m3/s") return value;
  if (unit === "ft³/s" || unit === "ft3/s") return value * FT3S_TO_M3S;
  return null;
}

// ---------------------------------------------------------------------------
// Port logbook: clearance, depth and climatology facts written by the place card
// (src/lib/section-ledger.ts). Values are copied verbatim; gaps stay gaps.
// ---------------------------------------------------------------------------

interface Segment {
  fact: StoryFact;
  en: string;
  fr: string;
}

function valueWithUnit(fact: StoryFact): string {
  const unit = fact.unit ? ` ${fact.unit}` : "";
  const uncertainty =
    typeof fact.uncertainty === "number" ? ` ± ${formatExact(fact.uncertainty)}` : "";
  return `${formatExact(fact.value)}${unit}${uncertainty}`;
}

function citeAll(text: string, facts: StoryFact[], lang: Lang): StorySentence {
  const tag = sourceTag(facts, lang, text);
  return {
    text: tag ? `${text} ${tag}` : text,
    factIds: facts.map((fact) => fact.factId),
  };
}

function segment(fact: StoryFact | undefined, en: string, fr: string): Segment | null {
  if (!fact || !hasValue(fact)) return null;
  const value = valueWithUnit(fact);
  return { fact, en: `${en} ${value}`, fr: `${fr} ${value}` };
}

function segmentSentence(
  segments: (Segment | null)[],
  lang: Lang,
  leadEn: string,
  leadFr: string,
): StorySentence | null {
  const present = segments.filter((item): item is Segment => item !== null);
  if (present.length === 0) return null;
  const body = present
    .map((item) => (lang === "fr" ? item.fr : item.en))
    .join(lang === "fr" ? " ; " : "; ");
  return citeAll(
    lang === "fr" ? `${leadFr} : ${body}.` : `${leadEn}: ${body}.`,
    present.map((item) => item.fact),
    lang,
  );
}

function gap(
  fact: StoryFact | undefined,
  lang: Lang,
  en: string,
  fr: string,
): StorySentence | null {
  if (!fact || hasValue(fact)) return null;
  return cite(lang === "fr" ? fr : en, fact, lang);
}

function indexedFacts(facts: StoryFact[], prefix: string): StoryFact[] {
  const pattern = new RegExp(`^${prefix}:(\\d+)$`);
  return facts
    .map((fact) => ({ fact, match: pattern.exec(fact.factId) }))
    .filter(
      (item) => item.match !== null && hasValue(item.fact) && typeof item.fact.value === "string",
    )
    .sort((a, b) => Number(a.match?.[1]) - Number(b.match?.[1]))
    .map((item) => item.fact);
}

function linkSentence(
  links: StoryFact[],
  lang: Lang,
  one: { en: string; fr: string },
  many: { en: string; fr: string },
): StorySentence | null {
  if (links.length === 0) return null;
  const lead = links.length === 1 ? one : many;
  const parts: StoryPart[] = [
    { type: "text", text: lang === "fr" ? `${lead.fr} : ` : `${lead.en}: ` },
  ];
  links.forEach((fact, index) => {
    if (index > 0) parts.push({ type: "text", text: ", " });
    const url = formatExact(fact.value);
    // Display only: the href is the fact value untouched, the label is read from it.
    parts.push(
      /^https?:\/\//i.test(url)
        ? { type: "link", href: url, label: sourceLinkLabel(url, lang), factId: fact.factId }
        : { type: "text", text: url },
    );
  });
  const factIds = links.map((fact) => fact.factId);
  const body = parts.map((part) => (part.type === "link" ? part.label : part.text)).join("");
  const tag = sourceTag(links, lang, body);
  parts.push({ type: "text", text: tag ? `. ${tag}` : "." });
  const text = parts.map((part) => (part.type === "link" ? part.label : part.text)).join("");
  return { text, factIds, parts };
}

function clearanceSentences(byId: Map<string, StoryFact>, lang: Lang): StorySentence[] {
  const facts = [...byId.values()];
  const out: (StorySentence | null)[] = [];
  const checked = byId.get("clearance:checked");
  if (checked && hasValue(checked)) {
    // Display only: "26 Aug 2026" / "26 août 2026" read from the stored UTC timestamp.
    const at = formatCheckedDate(checked.value, lang) ?? formatExact(checked.value);
    out.push(
      cite(
        lang === "fr"
          ? `La fiche de formalités a été vérifiée pour la dernière fois le ${at}.`
          : `The clearance record was last checked on ${at}.`,
        checked,
        lang,
      ),
    );
  }
  out.push(
    linkSentence(
      indexedFacts(facts, "clearance:port"),
      lang,
      { en: "Official port source", fr: "Source officielle du port" },
      { en: "Official port sources", fr: "Sources officielles du port" },
    ) ??
      gap(
        byId.get("clearance:port:none"),
        lang,
        "Official port sources: no data from the source.",
        "Sources officielles du port : aucune donnée de la source.",
      ),
  );
  out.push(
    linkSentence(
      indexedFacts(facts, "clearance:entry"),
      lang,
      { en: "Official entry source", fr: "Source officielle d’entrée" },
      { en: "Official entry sources", fr: "Sources officielles d’entrée" },
    ) ??
      gap(
        byId.get("clearance:entry:none"),
        lang,
        "Official entry sources: no data from the source.",
        "Sources officielles d’entrée : aucune donnée de la source.",
      ),
  );
  return out.filter((item): item is StorySentence => item !== null);
}

function depthSentences(byId: Map<string, StoryFact>, lang: Lang): StorySentence[] {
  const out: (StorySentence | null)[] = [];
  const emodnet = byId.get("depth:emodnet");
  if (emodnet && hasValue(emodnet)) {
    const value = valueWithUnit(emodnet);
    out.push(
      cite(
        lang === "fr"
          ? `La profondeur d’eau EMODnet est de ${value}.`
          : `EMODnet water depth is ${value}.`,
        emodnet,
        lang,
      ),
    );
  } else if (emodnet && emodnet.value === DEPTH_ON_LAND_VALUE) {
    out.push(
      cite(
        lang === "fr"
          ? "Pas de profondeur d’eau ici : selon EMODnet, le point est à terre."
          : "No water depth here: EMODnet says the point is on land.",
        emodnet,
        lang,
      ),
    );
  } else {
    out.push(
      gap(
        emodnet,
        lang,
        "No water depth from EMODnet here.",
        "Aucune profondeur d’eau EMODnet ici.",
      ),
    );
  }
  const sdb = byId.get("depth:cmems-sdb");
  if (sdb && hasValue(sdb)) {
    const value = valueWithUnit(sdb);
    out.push(
      cite(
        lang === "fr"
          ? `La profondeur indicative Copernicus Marine est de ${value}, à ne pas utiliser pour la navigation.`
          : `Copernicus Marine indicative depth is ${value}, not for navigation.`,
        sdb,
        lang,
      ),
    );
  } else {
    out.push(
      gap(
        sdb,
        lang,
        "No indicative depth from Copernicus Marine here.",
        "Aucune profondeur indicative Copernicus Marine ici.",
      ),
    );
  }
  return out.filter((item): item is StorySentence => item !== null);
}

function countSegment(
  fact: StoryFact | undefined,
  en: [string, string],
  fr: [string, string],
): Segment | null {
  if (!fact || !hasValue(fact)) return null;
  const value = formatExact(fact.value);
  const one = fact.value === 1;
  // French uses the singular for 0 and 1 ("0 trajectoire").
  const frOne = typeof fact.value === "number" && fact.value >= 0 && fact.value < 2;
  return { fact, en: `${value} ${one ? en[0] : en[1]}`, fr: `${value} ${frOne ? fr[0] : fr[1]}` };
}

function climatologySentences(byId: Map<string, StoryFact>, lang: Lang): StorySentence[] {
  const out: (StorySentence | null)[] = [];
  const mostLikely = [
    segment(byId.get("climatology:wind-speed"), "most likely speed", "vitesse la plus probable"),
    segment(
      byId.get("climatology:wind-direction"),
      "most likely direction",
      "direction la plus probable",
    ),
  ];
  const windHeadline = mostLikely.some((item) => item !== null)
    ? mostLikely
    : [
        segment(byId.get("climatology:wind-mean-speed"), "mean speed", "vitesse moyenne"),
        segment(byId.get("climatology:wind-mean-direction"), "mean direction", "direction moyenne"),
      ];
  out.push(
    segmentSentence(
      [
        ...windHeadline,
        segment(byId.get("climatology:wind-calm-pct"), "calm", "calme"),
        segment(byId.get("climatology:wind-gale-pct"), "gale", "coup de vent"),
      ],
      lang,
      "Wind climatology (Copernicus Marine)",
      "Climatologie du vent (Copernicus Marine)",
    ) ??
      gap(
        byId.get("climatology:wind"),
        lang,
        "No wind climatology from Copernicus Marine here.",
        "Aucune climatologie du vent Copernicus Marine ici.",
      ),
  );
  out.push(
    segmentSentence(
      [
        segment(byId.get("climatology:wave-hs-p50"), "median height", "hauteur médiane"),
        segment(
          byId.get("climatology:wave-hs-p90"),
          "high-percentile height",
          "hauteur au percentile haut",
        ),
        segment(byId.get("climatology:wave-hs-mean"), "mean height", "hauteur moyenne"),
        segment(byId.get("climatology:wave-period"), "period", "période"),
        segment(byId.get("climatology:wave-direction"), "direction", "direction"),
      ],
      lang,
      "Wave climatology (Copernicus Marine)",
      "Climatologie des vagues (Copernicus Marine)",
    ) ??
      gap(
        byId.get("climatology:wave"),
        lang,
        "No wave climatology from Copernicus Marine here.",
        "Aucune climatologie des vagues Copernicus Marine ici.",
      ),
  );
  out.push(
    segmentSentence(
      [
        segment(byId.get("climatology:current-speed"), "speed", "vitesse"),
        segment(byId.get("climatology:current-direction"), "towards", "vers"),
      ],
      lang,
      "Surface current (Copernicus Marine)",
      "Courant de surface (Copernicus Marine)",
    ) ??
      gap(
        byId.get("climatology:current"),
        lang,
        "No surface current climatology from Copernicus Marine here.",
        "Aucune climatologie du courant de surface Copernicus Marine ici.",
      ),
  );
  out.push(
    segmentSentence(
      [
        countSegment(
          byId.get("climatology:cyclone-tracks"),
          ["track in the month", "tracks in the month"],
          ["trajectoire dans le mois", "trajectoires dans le mois"],
        ),
        countSegment(
          byId.get("climatology:cyclone-crossings"),
          ["crossing on the leg", "crossings on the leg"],
          ["traversée sur l’étape", "traversées sur l’étape"],
        ),
      ],
      lang,
      "Cyclone tracks (IBTrACS NOAA NCEI)",
      "Trajectoires de cyclones (IBTrACS NOAA NCEI)",
    ) ??
      gap(
        byId.get("climatology:cyclone"),
        lang,
        "No IBTrACS cyclone track count here.",
        "Aucun décompte de trajectoires de cyclones IBTrACS ici.",
      ),
  );
  return out.filter((item): item is StorySentence => item !== null);
}
