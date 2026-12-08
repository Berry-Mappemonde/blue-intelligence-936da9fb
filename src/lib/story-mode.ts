// Deterministic logbook sentences. No network and no language-model call.

export const OLYMPIC_POOL_M3 = 2500;
export const FT3S_TO_M3S = 0.0283168;
const SECONDS_PER_DAY = 86_400;

export interface StoryFact {
  factId: string;
  value: number | string | null;
  unit?: string | null;
  kind?: string;
}

export interface StorySentence {
  text: string;
  factIds: string[];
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
  const sentences: StorySentence[] = [];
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
      fact.factId,
    );
  const unit = fact.unit ? ` ${fact.unit}` : "";
  const exact = formatExact(fact.value);
  return cite(
    lang === "fr" ? `${frLead} ${exact}${unit}.` : `${enLead} ${exact}${unit}.`,
    fact.factId,
  );
}

function dischargeSentence(fact: StoryFact, lang: Lang): StorySentence {
  if (!hasValue(fact) || typeof fact.value !== "number") {
    return cite(
      lang === "fr"
        ? "Le débit fluvial USGS est indisponible."
        : "USGS river discharge is unavailable.",
      fact.factId,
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
      fact.factId,
    );
  }
  return cite(
    lang === "fr"
      ? `Le débit fluvial USGS est de ${exact}${unit}, environ ${pools} piscines olympiques de 2,500 m³ (2 500 m³) par jour.`
      : `USGS river discharge is ${exact}${unit}, about ${pools} Olympic swimming pools of 2,500 m³ per day.`,
    fact.factId,
  );
}

function heatwaveSentence(fact: StoryFact, lang: Lang): StorySentence {
  if (!hasValue(fact)) {
    return cite(
      lang === "fr"
        ? "L’état de canicule marine est indisponible."
        : "Marine heatwave status is unavailable.",
      fact.factId,
    );
  }
  const exact = formatExact(fact.value);
  const named = typeof fact.value === "number" ? CATEGORY[fact.value] : undefined;
  if (!named) {
    return cite(
      lang === "fr"
        ? `L’état de canicule marine est ${exact}.`
        : `Marine heatwave status is ${exact}.`,
      fact.factId,
    );
  }
  return cite(
    lang === "fr"
      ? `L’état de canicule marine est ${named.fr} (catégorie ${exact}).`
      : `Marine heatwave status is ${named.en} (category ${exact}).`,
    fact.factId,
  );
}

function unavailableFrench(lead: string): string {
  if (lead.endsWith(" sont de")) return `${lead.slice(0, -" sont de".length)} sont indisponibles`;
  if (lead.endsWith(" est de")) return `${lead.slice(0, -" est de".length)} est indisponible`;
  return `${lead} indisponible`;
}

function cite(text: string, factId: string): StorySentence {
  return { text: `${text} [${factId}]`, factIds: [factId] };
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
