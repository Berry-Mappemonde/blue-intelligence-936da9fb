/**
 * List order for the published marina catalogue.
 *
 * Real place names come first, then rows whose OpenStreetMap name is only the
 * word "Marina", then descriptive labels (the 434 groups from the 9 Dec 2026
 * review), then unnamed rows. Nothing is dropped. The id lists below are the
 * rows that review read one by one; the patterns are the same rules.
 */

const DESCRIPTION_IDS = new Set([
  "node/10197695318",
  "node/11681491669",
  "node/11681491769",
  "node/13277105069",
  "node/2351835484",
  "way/923200388",
  "node/2436724587",
  "node/11056469706",
  "node/13432479957",
  "node/7023849134",
  "way/638242068",
  "node/2697029044",
  "node/481952994",
  "node/1260046777",
  "node/12583307296",
  "node/976076698",
]);

const RENTAL_IDS = new Set([
  "node/1544447432",
  "node/1941559608",
  "node/3076228993",
  "way/507680398",
  "node/11445893369",
  "way/190262361",
  "way/401851754",
  "way/363832564",
  "node/11543241835",
  "node/13203819722",
  "node/2507267529",
  "relation/12493226",
  "node/1109369361",
  "way/120479803",
  "node/2328315254",
]);

/** Names a keyword would mis-file. They stay with place names. */
const PLACE_NAME_IDS = new Set(["node/11872805198", "way/924848107", "node/7845241936"]);

const MOORING = /\banchorage|\bmouillage|\bmooring\b|\bbuoys?\b/;
const MOORING_KEEP = /marina|yacht|club|harbour|harbor|havn|\bport\b|яхт/;
const FERRY =
  /\bferry\b|\bf[aä]hre\b|\bf[aä]hrhafen\b|\bf[aä]hrhaus\b|penyebrangan|ข้ามฟาก|embarcad[eè]re pour/;
const FERRY_KEEP = /marina|yacht|\bmarine\b|harbour|harbor|dockominium/;
const YARD =
  /boatyard|boat\s*yard|dry\s*dock|drydock|slipway|aire de car[eé]nage|\bcar[eé]nage\b|\bcareenage\b|chantier\s+naval|cale\s+de\s+halage/;
const YARD_KEEP = /marina|yacht/;
const LANDING = /anlegestelle|anleger|bootsanleg/;
const GENERIC =
  /^(?:the |le |la |el |der |die |das )?(?:pier|jetty|pontoon|quay|quai|wharf|dock|docks|steg|landing|anleger|anlegestelle|bootsanlegestelle|schiffsanlegestelle|sportbootanlegestelle|embarcad[eè]re|d[eé]barcad[eè]re|debarcader|embarcadero|embarcadouro|atracadouro|ponton|slip|slipway|mooring|moorings|anchorage|liegeplatz|bootsliegeplatz|muelle|molo|hafen|harbour|harbor|port|porto|puerto|öffentlicher anleger|kanuanlegestelle)(?:\s*(?:n[o°.]?\s*)?\d+|\s*[a-z])?$/;
const GENERIC_EXTRA = /^(?:\d+|причал(?:\s+\d+)?|пристань|码头|ponton(?:\s+\d+|\s+[a-z])?)$/;
const MARINA_WORD = /^(?:the |le |la )?marina(?:\s*(?:no\.?\s*)?\d+|\s*[a-z])?$/;

/** 0 place name, 1 the word Marina alone, 2 descriptive label, 3 unnamed. */
export function marinaListTier(name: unknown, id: unknown): 0 | 1 | 2 | 3 {
  const osmId = String(id ?? "");
  const text = String(name ?? "").trim();
  if (PLACE_NAME_IDS.has(osmId)) return 0;
  if (!text) return 3;
  if (DESCRIPTION_IDS.has(osmId) || RENTAL_IDS.has(osmId)) return 2;
  const folded = text.toLocaleLowerCase("und");
  if (MOORING.test(folded) && !MOORING_KEEP.test(folded)) return 2;
  if (FERRY.test(folded) && !FERRY_KEEP.test(folded)) return 2;
  if (YARD.test(folded) && !YARD_KEEP.test(folded)) return 2;
  if (LANDING.test(folded)) return 2;
  if (
    /^\d+$/.test(folded) ||
    GENERIC_EXTRA.test(folded) ||
    (GENERIC.test(folded) && !MARINA_WORD.test(folded))
  )
    return 2;
  if (MARINA_WORD.test(folded)) return 1;
  return 0;
}

function featureFields(feature: unknown): { name: unknown; id: unknown } {
  if (!feature || typeof feature !== "object" || !("properties" in feature)) {
    return { name: "", id: "" };
  }
  const properties = (feature as { properties?: unknown }).properties;
  if (!properties || typeof properties !== "object") return { name: "", id: "" };
  const record = properties as { name?: unknown; id?: unknown; osm_id?: unknown };
  return { name: record.name, id: record.osm_id ?? record.id };
}

const featureId = (feature: unknown) => String(featureFields(feature).id ?? "");

const featureName = (feature: unknown) => String(featureFields(feature).name ?? "").trim();

export function byMarinaListOrder(a: unknown, b: unknown) {
  const tier =
    marinaListTier(featureName(a), featureId(a)) - marinaListTier(featureName(b), featureId(b));
  if (tier) return tier;
  return featureName(a).localeCompare(featureName(b), undefined, { sensitivity: "base" });
}
