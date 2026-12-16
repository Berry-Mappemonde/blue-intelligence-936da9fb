import {
  buildCopernicusCdseNotebookJson,
  buildNasaEarthaccessNotebookJson,
} from "./eo-repro-notebooks";
// Client-side FAIR / ESSD-style bundle. No network, no new numbers.
// Every exported value is a Landfall Ledger fact, a selected-place coordinate
// labelled as operator context, a row count, or a constant already printed by
// an existing MATLAB exporter. Absent facts stay empty. Sentinels become null.
import { buildCompoundFloodMatlab } from "./compound-flood";
import { escapeCsvCell as csvCell } from "./csv-escape";
import { FAIR_BUNDLE_PATHS } from "./fair-bundle-paths";
import { DEMO_VESSEL_LABEL } from "./demo-vessel";
import type { LandfallFactKind, LedgerFact } from "./landfall-ledger";
import { OKADA85_MATLAB } from "./okada85-matlab";
import { buildHollandSurgeMatlab } from "./storm-surge";
import { buildStoredZip, parseStoredZip } from "./zip-store";
import type { JourneyRankingResult, RankedEntry } from "../bi/lib/journeyRelevance";
import type { ScienceModuleId, DataSourceId } from "../bi/registry/sourceRelevanceCatalog";

export { FAIR_BUNDLE_PATHS };

export const NOT_FOR_NAV_EN = "Not for navigation";
export const NOT_FOR_NAV_FR = "Ne pas utiliser pour la navigation";
export const FAIR_DOI_NOTE_EN =
  "A bundle is not a DOI mint. This ZIP does not register a DOI and is not a peer-reviewed Earth System Science Data article.";
export const FAIR_DOI_NOTE_FR =
  "Un paquet n'est pas une attribution de DOI. Cette archive ZIP n'enregistre pas de DOI et n'est pas un article Earth System Science Data relu par des pairs.";
export const NAVIGABLE_DEPTH_EN =
  "No navigable depth is computed from ETOPO. Under-keel clearance is not computed in this bundle.";
export const NAVIGABLE_DEPTH_FR =
  "Aucune profondeur navigable n'est calculée depuis ETOPO. Le tirant d'eau sous quille n'est pas calculé dans ce paquet.";
/** Same wording as the Captain view (LL-F3). */
export const DEMO_USER_INPUT_EN = DEMO_VESSEL_LABEL.en;
export const DEMO_USER_INPUT_FR = DEMO_VESSEL_LABEL.fr;

const MIT_URL = "https://opensource.org/license/mit";
const GENERATED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

const LICENCE_US_PD = {
  name: "US-PD",
  text: "United States government work (public domain)",
  url: "https://www.usa.gov/government-works",
  file: "us-public-domain",
} as const;
const LICENCE_CC_BY = {
  name: "CC-BY-4.0",
  text: "CC BY 4.0",
  url: "https://creativecommons.org/licenses/by/4.0/",
  file: "cc-by-4.0",
} as const;
const LICENCE_ODBL = {
  name: "ODbL-1.0",
  text: "ODbL",
  url: "https://opendatacommons.org/licenses/odbl/1.0/",
  file: "odbl",
} as const;

type LicenceClass = typeof LICENCE_US_PD | typeof LICENCE_CC_BY | typeof LICENCE_ODBL;
type LicenceFile = LicenceClass["file"] | "stated-licence" | "licence-unstated" | "user-input";
type LicenceBasis = "copied-from-fact" | "source-catalogue" | "not-stated" | "user-input";
type Sentinel = "" | "-999" | "MM" | "NaN" | "empty" | "nonfinite";
type UncertaintyState = "reported" | "not-reported" | "sentinel";

/** Sources whose licence is stated on the Blue Intelligence data-licences page or marina attribution. */
const SOURCE_LICENCE: Record<string, { licence: LicenceClass; en: string; fr: string }> = {
  "usgs-water": {
    licence: LICENCE_US_PD,
    en: "USGS water data are United States government works in the public domain.",
    fr: "Les données d'eau USGS sont des œuvres du gouvernement des États-Unis, dans le domaine public.",
  },
  "usgs-earthquake": {
    licence: LICENCE_US_PD,
    en: "USGS earthquake data are United States government works in the public domain.",
    fr: "Les données de séismes USGS sont des œuvres du gouvernement des États-Unis, dans le domaine public.",
  },
  slab2: {
    licence: LICENCE_US_PD,
    en: "USGS Slab2 is named public domain on the Blue Intelligence data-licences page.",
    fr: "USGS Slab2 est indiqué dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  "etopo-2022": {
    licence: LICENCE_US_PD,
    en: "NOAA ETOPO 2022 is named public domain on the Blue Intelligence data-licences page.",
    fr: "NOAA ETOPO 2022 est indiqué dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  "ncei-tsunami": {
    licence: LICENCE_US_PD,
    en: "The NOAA NCEI tsunami database is named public domain on the Blue Intelligence data-licences page.",
    fr: "La base tsunami NOAA NCEI est indiquée dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  "ntwc-ptwc": {
    licence: LICENCE_US_PD,
    en: "NOAA NTWC / PTWC products are named public domain on the Blue Intelligence data-licences page.",
    fr: "Les produits NOAA NTWC / PTWC sont indiqués dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  "nws-alerts": {
    licence: LICENCE_US_PD,
    en: "The NWS API is named public domain on the Blue Intelligence data-licences page.",
    fr: "L'API NWS est indiquée dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  "ndbc-dart": {
    licence: LICENCE_US_PD,
    en: "NOAA NDBC DART buoys are named public domain on the Blue Intelligence data-licences page.",
    fr: "Les bouées NOAA NDBC DART sont indiquées dans le domaine public sur la page données et licences de Blue Intelligence.",
  },
  neamthm18: {
    licence: LICENCE_CC_BY,
    en: "NEAMTHM18 is named CC BY 4.0 on the Blue Intelligence data-licences page.",
    fr: "NEAMTHM18 est indiqué CC BY 4.0 sur la page données et licences de Blue Intelligence.",
  },
  openstreetmap: {
    licence: LICENCE_ODBL,
    en: "OpenStreetMap contributors are named under the ODbL in Blue Intelligence.",
    fr: "Les contributeurs OpenStreetMap sont nommés sous l'ODbL dans Blue Intelligence.",
  },
  osm: {
    licence: LICENCE_ODBL,
    en: "OpenStreetMap contributors are named under the ODbL in Blue Intelligence.",
    fr: "Les contributeurs OpenStreetMap sont nommés sous l'ODbL dans Blue Intelligence.",
  },
};

const FACT_COLUMNS = [
  "fact_id",
  "module_id",
  "label_en",
  "label_fr",
  "kind",
  "value",
  "unit",
  "absent",
  "reason_en",
  "reason_fr",
  "provenance_en",
  "provenance_fr",
  "uncertainty",
  "uncertainty_state",
  "uncertainty_reason_en",
  "uncertainty_reason_fr",
  "source_id",
  "source_label_en",
  "source_label_fr",
  "source_url",
  "doi",
  "timestamp_utc",
  "licence",
  "licence_basis",
  "licence_reason_en",
  "licence_reason_fr",
  "demo_user_input",
  "sentinel",
] as const;

const UNCERTAINTY_COLUMNS = [
  "fact_id",
  "value",
  "unit",
  "absent",
  "absent_reason_en",
  "absent_reason_fr",
  "uncertainty",
  "uncertainty_state",
  "uncertainty_reason_en",
  "uncertainty_reason_fr",
] as const;

export interface FairPlace {
  id: string;
  type: string;
  name: string;
  lat: number;
  lon: number;
}

export interface FairFact extends LedgerFact {
  licence?: string | null;
  license?: string | null;
}

export interface FairBundleInput {
  place: FairPlace;
  facts: readonly FairFact[];
  /** UTC timestamp. The same facts and the same string rebuild a byte-identical ZIP. */
  generatedAt: string;
  /** Optional journey relevance ranking for the place (deterministic, no LLM). */
  journeyRelevance?: JourneyRankingResult | null;
}

export interface FairFactView {
  factId: string;
  moduleId: string;
  labelEn: string;
  labelFr: string;
  kind: LandfallFactKind;
  value: number | string | null;
  unit: string | null;
  absent: boolean;
  reasonEn: string;
  reasonFr: string;
  licenceText: string;
  licenceBasis: LicenceBasis;
  licenceReasonEn: string;
  licenceReasonFr: string;
  uncertainty: number | null;
  uncertaintyState: UncertaintyState;
  uncertaintyReasonEn: string;
  uncertaintyReasonFr: string;
  demoUserInput: boolean;
  sentinel: Sentinel;
}

export interface FairTextFile {
  path: string;
  text: string;
}

export interface FairBundleBuilt {
  filename: string;
  generatedAt: string;
  zip: Uint8Array;
  files: readonly FairTextFile[];
}

interface NormFact {
  moduleId: string;
  factId: string;
  labelEn: string;
  labelFr: string;
  kind: LandfallFactKind;
  value: number | string | null;
  unit: string | null;
  absent: boolean;
  reasonEn: string;
  reasonFr: string;
  provenanceEn: string;
  provenanceFr: string;
  uncertainty: number | null;
  uncertaintyState: UncertaintyState;
  uncertaintyReasonEn: string;
  uncertaintyReasonFr: string;
  sourceId: string;
  sourceLabelEn: string;
  sourceLabelFr: string;
  sourceUrl: string;
  doi: string;
  timestampUtc: string;
  licenceName: string;
  licenceText: string;
  licenceUrl: string;
  licenceBasis: LicenceBasis;
  licenceReasonEn: string;
  licenceReasonFr: string;
  licenceFile: LicenceFile;
  demoUserInput: boolean;
  sentinel: Sentinel;
}

/** Transect series are not ledger facts, so the existing exporter stays on its absent-input path. */
export const HOLLAND_BUNDLE_INPUT = {
  stormId: "UNKNOWN",
  anchorName: "",
  ready: false,
  rmaxM: Number.NaN,
  b: Number.NaN,
  deltaPPa: Number.NaN,
  rCoastM: Number.NaN,
  latDeg: Number.NaN,
  offshoreM: [] as number[],
  depthM: [] as number[],
};

export function assertFairGeneratedAt(value: string): void {
  if (!GENERATED_AT.test(value)) throw new Error("generatedAt must be a UTC ISO-8601 timestamp");
  if (!Number.isFinite(new Date(value).getTime()))
    throw new Error("generatedAt is not a real timestamp");
}

export function fairBundleFilename(placeName: string, generatedAt: string): string {
  assertFairGeneratedAt(generatedAt);
  const slug = placeSlug(placeName) || "place";
  const stamp = generatedAt.replace(/\.\d{3}(?=Z$)/, "").replace(/[-:]/g, "");
  return `landfall-fair-${slug}-${stamp}.zip`;
}

export function fairFactViews(facts: readonly FairFact[]): FairFactView[] {
  return normalizeFacts(facts).map(toView);
}

export function buildFairBundle(input: FairBundleInput): FairBundleBuilt {
  assertPlace(input.place);
  assertFairGeneratedAt(input.generatedAt);
  const facts = normalizeFacts(input.facts);
  const filename = fairBundleFilename(input.place.name, input.generatedAt);
  const files = bundleFiles(
    input.place,
    input.generatedAt,
    filename,
    facts,
    input.journeyRelevance,
  );
  const paths = files.map((file) => file.path);
  if (paths.join("\n") !== [...FAIR_BUNDLE_PATHS].join("\n")) {
    throw new Error("FAIR bundle paths drifted from FAIR_BUNDLE_PATHS");
  }
  for (const file of files) {
    if (file.text.includes("\r")) throw new Error(`Carriage return in ${file.path}`);
    if (!file.text.endsWith("\n")) throw new Error(`Missing trailing newline in ${file.path}`);
  }
  const zip = buildStoredZip(
    files.map((file) => ({ path: file.path, data: new TextEncoder().encode(file.text) })),
    new Date(input.generatedAt),
  );
  const parsed = parseStoredZip(zip);
  if (parsed.entries.length !== files.length) throw new Error("ZIP entry count mismatch");
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const entry = parsed.entries[index];
    if (!file || !entry || entry.path !== file.path) throw new Error("ZIP path mismatch");
    if (entry.method !== 0 || entry.compressedSize !== entry.uncompressedSize) {
      throw new Error(`ZIP entry is not stored: ${entry.path}`);
    }
    if (new TextDecoder().decode(entry.data) !== file.text)
      throw new Error(`ZIP bytes mismatch for ${file.path}`);
  }
  return { filename, generatedAt: input.generatedAt, zip, files };
}

function bundleFiles(
  place: FairPlace,
  generatedAt: string,
  filename: string,
  facts: NormFact[],
  journeyRelevance?: JourneyRankingResult | null,
): FairTextFile[] {
  const notebook = {
    placeName: place.name,
    lat: place.lat,
    lon: place.lon,
    generatedAtUtc: generatedAt,
  };
  const byFile = (file: LicenceFile) => facts.filter((fact) => fact.licenceFile === file);
  const texts = new Map<string, string>([
    [
      "metadata.jsonld",
      stableJson(buildJsonLd(place, generatedAt, filename, facts, journeyRelevance)),
    ],
    ["datapackage.json", stableJson(buildDataPackage(place, generatedAt, facts))],
    ["paper.qmd", buildPaper(place, generatedAt, filename, facts)],
    ["PROVENANCE.md", buildProvenance(place, generatedAt, filename, facts)],
    ["LICENSES.md", buildLicenses()],
    ["copernicus_cdse_repro.ipynb", buildCopernicusCdseNotebookJson(notebook)],
    ["nasa_earthaccess_repro.ipynb", buildNasaEarthaccessNotebookJson(notebook)],
    ["uncertainty.csv", uncertaintyCsv(facts)],
    ["data/facts.csv", factsCsv(facts)],
    ["data/us-public-domain.csv", factsCsv(byFile("us-public-domain"))],
    ["data/cc-by-4.0.csv", factsCsv(byFile("cc-by-4.0"))],
    ["data/odbl.csv", factsCsv(byFile("odbl"))],
    ["data/stated-licence.csv", factsCsv(byFile("stated-licence"))],
    ["data/licence-unstated.csv", factsCsv(byFile("licence-unstated"))],
    ["data/user-input.csv", factsCsv(byFile("user-input"))],
    ["scripts/ledger_facts.m", ledgerScript(place, generatedAt, facts)],
    [
      "scripts/compound_flood.m",
      ensureNewline(buildCompoundFloodMatlab(compoundInput(place, generatedAt, facts))),
    ],
    ["scripts/holland_surge.m", ensureNewline(buildHollandSurgeMatlab(HOLLAND_BUNDLE_INPUT))],
    ["scripts/okada85.m", ensureNewline(OKADA85_MATLAB)],
  ]);
  return [...FAIR_BUNDLE_PATHS].map((path) => {
    const text = texts.get(path);
    if (text === undefined) throw new Error(`Missing bundle file ${path}`);
    return { path, text };
  });
}

function compoundInput(place: FairPlace, generatedAt: string, facts: NormFact[]) {
  const annualMaximaM = facts
    .filter((fact) => fact.factId.startsWith("m1:annual-max:") && typeof fact.value === "number")
    .map((fact) => fact.value as number);
  const gt = facts.find((fact) => fact.factId === "m1:gt" && typeof fact.value === "number");
  const vUp = facts.find(
    (fact) => fact.factId === "m1:gnss-v-up" && typeof fact.value === "number",
  );
  return {
    placeName: place.name,
    generatedAt,
    annualMaximaM,
    gtM: typeof gt?.value === "number" ? gt.value : null,
    vUpMmPerYr: typeof vUp?.value === "number" ? vUp.value : null,
    projections: [] as {
      scenario: string;
      year: number;
      medianM: number;
      p17M: number;
      p83M: number;
    }[],
  };
}

function normalizeFacts(facts: readonly FairFact[]): NormFact[] {
  return facts
    .map((fact, index) => ({ fact, index }))
    .sort((a, b) => {
      const byModule = a.fact.moduleId.localeCompare(b.fact.moduleId);
      if (byModule !== 0) return byModule;
      const byId = a.fact.factId.localeCompare(b.fact.factId);
      if (byId !== 0) return byId;
      return a.index - b.index;
    })
    .map(({ fact }) => normalizeFact(fact));
}

function normalizeFact(fact: FairFact): NormFact {
  if (!fact || typeof fact.factId !== "string" || !fact.factId)
    throw new Error("Fact id is missing");
  if (typeof fact.moduleId !== "string" || !fact.moduleId)
    throw new Error(`Fact ${fact.factId} is missing moduleId`);
  if (typeof fact.labelEn !== "string" || typeof fact.labelFr !== "string") {
    throw new Error(`Fact ${fact.factId} is missing a label`);
  }
  if (!fact.source || typeof fact.source.id !== "string")
    throw new Error(`Fact ${fact.factId} is missing a source`);
  if (fact.value === undefined) throw new Error(`Fact ${fact.factId} is missing value`);
  if (fact.value !== null && typeof fact.value !== "number" && typeof fact.value !== "string") {
    throw new Error(`Fact ${fact.factId} has a value that is not a number, string, or null`);
  }
  const kinds: readonly LandfallFactKind[] = ["measured", "computed", "user_input", "unavailable"];
  if (!kinds.includes(fact.kind)) throw new Error(`Fact ${fact.factId} has an unknown kind`);
  const provenanceEn = text(fact.caveatEn);
  const provenanceFr = text(fact.caveatFr);
  const scrubbed = scrubValue(fact.value);
  let value = scrubbed.value;
  let sentinel = scrubbed.sentinel;
  let absent = value === null;
  let reasonEn = "";
  let reasonFr = "";
  if (sentinel) {
    reasonEn = provenanceEn ? `${scrubbed.en} ${provenanceEn}` : scrubbed.en;
    reasonFr = provenanceFr ? `${scrubbed.fr} ${provenanceFr}` : scrubbed.fr;
  } else if (fact.kind === "unavailable" && value !== null) {
    value = null;
    absent = true;
    sentinel = "";
    const en = provenanceEn || "Marked unavailable.";
    const fr = provenanceFr || "Marqué indisponible.";
    reasonEn = `${en} Value not exported.`;
    reasonFr = `${fr} Valeur non exportée.`;
  } else if (value === null) {
    reasonEn = provenanceEn || "Absent: no reason was recorded on the fact.";
    reasonFr = provenanceFr || "Absent : aucun motif n'est enregistré sur le fait.";
  }
  const uncertainty = scrubUncertainty(fact.uncertainty);
  const demoUserInput = isDemoVessel(fact);
  const licence = resolveLicence(fact, demoUserInput);
  const kind: LandfallFactKind = absent ? "unavailable" : fact.kind;
  return {
    moduleId: fact.moduleId,
    factId: fact.factId,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    kind,
    value,
    unit: fact.unit ?? null,
    absent,
    reasonEn,
    reasonFr,
    provenanceEn,
    provenanceFr,
    uncertainty: uncertainty.uncertainty,
    uncertaintyState: uncertainty.state,
    uncertaintyReasonEn: uncertainty.en,
    uncertaintyReasonFr: uncertainty.fr,
    sourceId: fact.source.id,
    sourceLabelEn: fact.source.labelEn,
    sourceLabelFr: fact.source.labelFr,
    sourceUrl: text(fact.source.url),
    doi: text(fact.doi),
    timestampUtc: text(fact.timestampUtc),
    licenceName: licence.name,
    licenceText: licence.text,
    licenceUrl: licence.url,
    licenceBasis: licence.basis,
    licenceReasonEn: licence.reasonEn,
    licenceReasonFr: licence.reasonFr,
    licenceFile: licence.file,
    demoUserInput,
    sentinel,
  };
}

function resolveLicence(
  fact: FairFact,
  demoUserInput: boolean,
): {
  name: string;
  text: string;
  url: string;
  basis: LicenceBasis;
  reasonEn: string;
  reasonFr: string;
  file: LicenceFile;
} {
  if (fact.kind === "user_input") {
    const text = demoUserInput ? DEMO_USER_INPUT_EN : "user input";
    return {
      name: "user-input",
      text,
      url: "",
      basis: "user-input",
      reasonEn: demoUserInput
        ? `${DEMO_USER_INPUT_EN}. User input is not a dataset licence.`
        : "User input is not a dataset licence.",
      reasonFr: demoUserInput
        ? `${DEMO_USER_INPUT_FR}. Une entrée utilisateur n'est pas une licence de jeu de données.`
        : "Une entrée utilisateur n'est pas une licence de jeu de données.",
      file: "user-input",
    };
  }
  const explicit = statedLicence(fact);
  if (explicit) {
    const matched = matchClass(explicit);
    if (matched) {
      return {
        name: matched.name,
        text: matched.text,
        url: matched.url,
        basis: "copied-from-fact",
        reasonEn: `Copied from the fact: ${explicit}`,
        reasonFr: `Copié depuis le fait : ${explicit}`,
        file: matched.file,
      };
    }
    return {
      name: "stated",
      text: explicit,
      url: "",
      basis: "copied-from-fact",
      reasonEn: `Copied from the fact: ${explicit}`,
      reasonFr: `Copié depuis le fait : ${explicit}`,
      file: "stated-licence",
    };
  }
  const prose = matchClass(`${text(fact.caveatEn)}\n${text(fact.caveatFr)}`);
  if (prose) {
    return {
      name: prose.name,
      text: prose.text,
      url: prose.url,
      basis: "copied-from-fact",
      reasonEn: `Copied from the fact: ${prose.text}`,
      reasonFr: `Copié depuis le fait : ${prose.text}`,
      file: prose.file,
    };
  }
  const catalogued = SOURCE_LICENCE[fact.source.id.trim().toLowerCase()];
  if (catalogued) {
    return {
      name: catalogued.licence.name,
      text: catalogued.licence.text,
      url: catalogued.licence.url,
      basis: "source-catalogue",
      reasonEn: catalogued.en,
      reasonFr: catalogued.fr,
      file: catalogued.licence.file,
    };
  }
  return {
    name: "",
    text: "",
    url: "",
    basis: "not-stated",
    reasonEn:
      "The fact does not state a licence, and this source is not in the Blue Intelligence licence list used by this bundle.",
    reasonFr:
      "Le fait n'indique pas de licence, et cette source n'est pas dans la liste de licences Blue Intelligence utilisée par ce paquet.",
    file: "licence-unstated",
  };
}

function statedLicence(fact: FairFact): string | null {
  const raw = fact.licence ?? fact.license ?? null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function matchClass(value: string): LicenceClass | null {
  if (/CC\s*BY\s*-(?:NC|ND|SA)/i.test(value)) return null;
  if (/CC\s*BY\s*4\.0/i.test(value)) return LICENCE_CC_BY;
  if (/\bODbL\b/i.test(value)) return LICENCE_ODBL;
  if (
    /public domain|domaine public/i.test(value) &&
    /United States|U\.S\.|USGS|NOAA|États-Unis/i.test(value) &&
    !/not\s+public\s+domain|n'est pas.{0,40}domaine public/i.test(value)
  ) {
    return LICENCE_US_PD;
  }
  return null;
}

function isDemoVessel(fact: FairFact): boolean {
  const blob = [
    fact.labelEn,
    fact.labelFr,
    fact.source.labelEn,
    fact.source.labelFr,
    fact.source.id,
    text(fact.caveatEn),
    text(fact.caveatFr),
  ].join("\n");
  return (
    /leopard\s*46/i.test(blob) ||
    fact.source.labelEn === DEMO_VESSEL_LABEL.en ||
    fact.source.labelFr === DEMO_VESSEL_LABEL.fr
  );
}

function scrubValue(value: number | string | null): {
  value: number | string | null;
  sentinel: Sentinel;
  en: string;
  fr: string;
} {
  if (value === null) return { value: null, sentinel: "", en: "", fr: "" };
  if (typeof value === "number") {
    if (Number.isNaN(value)) {
      return {
        value: null,
        sentinel: "NaN",
        en: "Sentinel NaN; not interpolated.",
        fr: "Sentinelle NaN ; non interpolée.",
      };
    }
    if (!Number.isFinite(value)) {
      return {
        value: null,
        sentinel: "nonfinite",
        en: "Non-finite value; not interpolated.",
        fr: "Valeur non finie ; non interpolée.",
      };
    }
    if (value === -999) {
      return {
        value: null,
        sentinel: "-999",
        en: "Sentinel -999; not interpolated.",
        fr: "Sentinelle -999 ; non interpolée.",
      };
    }
    return { value, sentinel: "", en: "", fr: "" };
  }
  const trimmed = value.trim();
  if (trimmed === "")
    return {
      value: null,
      sentinel: "empty",
      en: "Empty sentinel; not interpolated.",
      fr: "Sentinelle vide ; non interpolée.",
    };
  if (trimmed === "MM")
    return {
      value: null,
      sentinel: "MM",
      en: "Sentinel MM; not interpolated.",
      fr: "Sentinelle MM ; non interpolée.",
    };
  if (trimmed === "NaN" || trimmed === "nan" || trimmed === "NAN") {
    return {
      value: null,
      sentinel: "NaN",
      en: "Sentinel NaN; not interpolated.",
      fr: "Sentinelle NaN ; non interpolée.",
    };
  }
  if (/^-999(?:\.0+)?$/.test(trimmed)) {
    return {
      value: null,
      sentinel: "-999",
      en: "Sentinel -999; not interpolated.",
      fr: "Sentinelle -999 ; non interpolée.",
    };
  }
  return { value, sentinel: "", en: "", fr: "" };
}

function scrubUncertainty(value: number | null | undefined): {
  uncertainty: number | null;
  state: UncertaintyState;
  en: string;
  fr: string;
} {
  if (value === null || value === undefined) {
    return {
      uncertainty: null,
      state: "not-reported",
      en: "Uncertainty was not reported on this fact.",
      fr: "L'incertitude n'est pas indiquée sur ce fait.",
    };
  }
  const scrubbed = scrubValue(value);
  if (scrubbed.sentinel || scrubbed.value === null) {
    return { uncertainty: null, state: "sentinel", en: scrubbed.en, fr: scrubbed.fr };
  }
  return { uncertainty: value, state: "reported", en: "", fr: "" };
}

function toView(fact: NormFact): FairFactView {
  return {
    factId: fact.factId,
    moduleId: fact.moduleId,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    kind: fact.kind,
    value: fact.value,
    unit: fact.unit,
    absent: fact.absent,
    reasonEn: fact.reasonEn,
    reasonFr: fact.reasonFr,
    licenceText: fact.licenceText,
    licenceBasis: fact.licenceBasis,
    licenceReasonEn: fact.licenceReasonEn,
    licenceReasonFr: fact.licenceReasonFr,
    uncertainty: fact.uncertainty,
    uncertaintyState: fact.uncertaintyState,
    uncertaintyReasonEn: fact.uncertaintyReasonEn,
    uncertaintyReasonFr: fact.uncertaintyReasonFr,
    demoUserInput: fact.demoUserInput,
    sentinel: fact.sentinel,
  };
}

function factsCsv(facts: readonly NormFact[]): string {
  return table(FACT_COLUMNS, facts.map(factCells));
}

function factCells(fact: NormFact): string[] {
  return [
    fact.factId,
    fact.moduleId,
    fact.labelEn,
    fact.labelFr,
    fact.kind,
    formatCell(fact.value),
    fact.unit ?? "",
    fact.absent ? "yes" : "no",
    fact.reasonEn,
    fact.reasonFr,
    fact.provenanceEn,
    fact.provenanceFr,
    fact.uncertainty === null ? "" : formatNumber(fact.uncertainty),
    fact.uncertaintyState,
    fact.uncertaintyReasonEn,
    fact.uncertaintyReasonFr,
    fact.sourceId,
    fact.sourceLabelEn,
    fact.sourceLabelFr,
    fact.sourceUrl,
    fact.doi,
    fact.timestampUtc,
    fact.licenceText,
    fact.licenceBasis,
    fact.licenceReasonEn,
    fact.licenceReasonFr,
    fact.demoUserInput ? "yes" : "no",
    fact.sentinel,
  ];
}

function uncertaintyCsv(facts: readonly NormFact[]): string {
  return table(
    UNCERTAINTY_COLUMNS,
    facts.map((fact) => [
      fact.factId,
      formatCell(fact.value),
      fact.unit ?? "",
      fact.absent ? "yes" : "no",
      fact.absent ? fact.reasonEn : "",
      fact.absent ? fact.reasonFr : "",
      fact.uncertainty === null ? "" : formatNumber(fact.uncertainty),
      fact.uncertaintyState,
      fact.uncertaintyReasonEn,
      fact.uncertaintyReasonFr,
    ]),
  );
}

function table(header: readonly string[], rows: string[][]): string {
  return [header.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n") + "\n";
}

function ledgerScript(place: FairPlace, generatedAt: string, facts: NormFact[]): string {
  const lines = [
    "function ledger_facts()",
    "% Blue Intelligence Landfall Ledger FAIR bundle",
    `% Generated: ${generatedAt}`,
    "% Not for navigation.",
    "% Ne pas utiliser pour la navigation.",
    "% A bundle is not a DOI mint.",
    "% Un paquet n'est pas une attribution de DOI.",
    "% Values are copied from the ledger. NaN means absent or a scrubbed sentinel. Nothing is interpolated.",
    "% Selected place (operator context), not a new measurement.",
    "% Lieu sélectionné (contexte de l'opérateur), pas une nouvelle mesure.",
    `place_name = ${matlabString(place.name)};`,
    `place_id = ${matlabString(place.id)};`,
    `place_type = ${matlabString(place.type)};`,
    `place_lat = ${formatNumber(place.lat)};`,
    `place_lon = ${formatNumber(place.lon)};`,
    "place_lat_role = 'selected place (operator context), not a new measurement';",
    "place_lon_role = 'selected place (operator context), not a new measurement';",
  ];
  facts.forEach((fact, index) => {
    const slot = String(index + 1);
    const value =
      fact.value === null
        ? "NaN"
        : typeof fact.value === "number"
          ? formatNumber(fact.value)
          : matlabString(fact.value);
    lines.push(
      `facts(${slot}).fact_id = ${matlabString(fact.factId)};`,
      `facts(${slot}).value = ${value};`,
      `facts(${slot}).unit = ${matlabString(fact.unit ?? "")};`,
      `facts(${slot}).absent = ${fact.absent ? "true" : "false"};`,
      `facts(${slot}).reason_en = ${matlabString(fact.reasonEn)};`,
      `facts(${slot}).reason_fr = ${matlabString(fact.reasonFr)};`,
      `facts(${slot}).demo_user_input = ${fact.demoUserInput ? "true" : "false"};`,
    );
  });
  if (facts.length === 0) lines.push("% No ledger facts were present.");
  lines.push("end", "");
  return lines.join("\n");
}

function buildJsonLd(
  place: FairPlace,
  generatedAt: string,
  filename: string,
  facts: NormFact[],
  journeyRelevance?: JourneyRankingResult | null,
): Record<string, unknown> {
  const variableMeasured = facts.map((fact) => {
    const entry: Record<string, unknown> = {
      "@type": "PropertyValue",
      name: fact.labelEn,
      propertyID: fact.factId,
      description: fact.demoUserInput
        ? DEMO_USER_INPUT_EN
        : fact.absent
          ? fact.reasonEn
          : fact.kind,
    };
    if (fact.unit) entry["unitText"] = fact.unit;
    if (fact.value !== null) entry["value"] = fact.value;
    return entry;
  });
  const citation: Record<string, unknown>[] = [
    {
      "@type": "SoftwareSourceCode",
      name: "Blue Intelligence",
      license: MIT_URL,
      description: FAIR_DOI_NOTE_EN,
    },
  ];
  const seenDoi = new Set<string>();
  for (const fact of facts) {
    if (!fact.doi || seenDoi.has(fact.doi)) continue;
    seenDoi.add(fact.doi);
    citation.push({
      "@type": "ScholarlyArticle",
      identifier: fact.doi,
      url: doiUrl(fact.doi),
      name: fact.sourceLabelEn,
    });
  }

  // Build journey_relevance metadata if available
  let journeyRelevanceMetadata: Record<string, unknown> | undefined;
  if (journeyRelevance) {
    const { contextMeta, modules, sources } = journeyRelevance;
    const primaryModules = modules
      .filter((m) => m.tier === "primary")
      .map((m: RankedEntry<ScienceModuleId>) => ({
        id: m.id,
        labelEn: m.labelEn,
        labelFr: m.labelFr,
        score: m.score,
        reasonsEn: m.reasons.en,
        reasonsFr: m.reasons.fr,
      }));
    const contextualModules = modules
      .filter((m) => m.tier === "contextual")
      .map((m: RankedEntry<ScienceModuleId>) => ({
        id: m.id,
        labelEn: m.labelEn,
        labelFr: m.labelFr,
        score: m.score,
      }));
    const outOfDomainModules = modules
      .filter((m) => m.tier === "out_of_domain")
      .map((m: RankedEntry<ScienceModuleId>) => ({
        id: m.id,
        labelEn: m.labelEn,
        labelFr: m.labelFr,
        score: m.score,
      }));
    const primarySources = sources
      .filter((s) => s.tier === "primary")
      .map((s: RankedEntry<DataSourceId>) => ({
        id: s.id,
        labelEn: s.labelEn,
        labelFr: s.labelFr,
        score: s.score,
        reasonsEn: s.reasons.en,
        reasonsFr: s.reasons.fr,
      }));
    const contextualSources = sources
      .filter((s) => s.tier === "contextual")
      .map((s: RankedEntry<DataSourceId>) => ({
        id: s.id,
        labelEn: s.labelEn,
        labelFr: s.labelFr,
        score: s.score,
      }));
    const outOfDomainSources = sources
      .filter((s) => s.tier === "out_of_domain")
      .map((s: RankedEntry<DataSourceId>) => ({
        id: s.id,
        labelEn: s.labelEn,
        labelFr: s.labelFr,
        score: s.score,
      }));

    journeyRelevanceMetadata = {
      context: {
        regime: contextMeta.regime,
        opsView: contextMeta.opsView,
        nearestStop: contextMeta.nearestStop
          ? {
              id: contextMeta.nearestStop.id,
              name: contextMeta.nearestStop.name,
              distanceKm: Math.round(contextMeta.nearestStop.distanceKm * 10) / 10,
            }
          : null,
        nearestSegment: contextMeta.nearestSegment
          ? {
              from: contextMeta.nearestSegment.from,
              to: contextMeta.nearestSegment.to,
              distanceKm: Math.round(contextMeta.nearestSegment.distanceKm * 10) / 10,
            }
          : null,
        vesselDraftM: contextMeta.vesselDraftM,
        month: contextMeta.month,
      },
      modules: {
        primary: primaryModules,
        contextual: contextualModules,
        out_of_domain: outOfDomainModules,
      },
      sources: {
        primary: primarySources,
        contextual: contextualSources,
        out_of_domain: outOfDomainSources,
      },
      description:
        "Display order used by the Blue Intelligence interface; not a measurement or quality score.",
      descriptionFr:
        "Ordre d'affichage utilisé par l'interface Blue Intelligence ; ce n'est ni une mesure ni un score de qualité.",
      formula:
        "score = round(domainFactor × (regimePoints + rolePoints + signalPoints)) clamped 0–100; tier: primary ≥60, contextual 1–59, out_of_domain when domainFactor=0",
      noLlmUsed: true,
    };
  }

  const result: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `Blue Intelligence Landfall Ledger FAIR bundle — ${place.name}`,
    description: `${FAIR_DOI_NOTE_EN} ${NOT_FOR_NAV_EN}. ${FAIR_DOI_NOTE_FR} ${NOT_FOR_NAV_FR}. ${NAVIGABLE_DEPTH_EN}`,
    creator: { "@type": "Organization", name: "Association Berry-Mappemonde" },
    dateModified: generatedAt,
    isAccessibleForFree: true,
    identifier: filename,
    license: jsonLicences(facts),
    citation,
    variableMeasured,
    spatialCoverage: {
      "@type": "Place",
      name: place.name,
      description: "Selected place (operator context), not a new measurement.",
      geo: { "@type": "GeoCoordinates", latitude: place.lat, longitude: place.lon },
    },
    distribution: { "@type": "DataDownload", encodingFormat: "application/zip", name: filename },
  };

  if (journeyRelevanceMetadata) {
    result["journey_relevance"] = journeyRelevanceMetadata;
  }

  return result;
}

function jsonLicences(facts: NormFact[]): Record<string, unknown>[] {
  const list: Record<string, unknown>[] = [LICENCE_ODBL, LICENCE_CC_BY, LICENCE_US_PD].map(
    (licence) => ({
      "@type": "CreativeWork",
      name: licence.text,
      url: licence.url,
    }),
  );
  list.push({ "@type": "CreativeWork", name: "MIT", url: MIT_URL });
  const seen = new Set<string>();
  for (const fact of facts) {
    if (fact.licenceFile !== "stated-licence" || !fact.licenceText || seen.has(fact.licenceText))
      continue;
    seen.add(fact.licenceText);
    list.push({ "@type": "CreativeWork", name: fact.licenceText });
  }
  return list;
}

function buildDataPackage(
  place: FairPlace,
  generatedAt: string,
  facts: NormFact[],
): Record<string, unknown> {
  const resources = FAIR_BUNDLE_PATHS.map((path) => resourceFor(path, facts));
  return {
    profile: "data-package",
    name: "blue-intelligence-landfall-fair",
    title: `Blue Intelligence Landfall Ledger FAIR bundle — ${place.name}`,
    description: `${FAIR_DOI_NOTE_EN} ${NOT_FOR_NAV_EN}. ${NAVIGABLE_DEPTH_EN}`,
    created: generatedAt,
    licenses: packageLicences(facts),
    resources,
  };
}

function resourceFor(path: string, facts: NormFact[]): Record<string, unknown> {
  const format = path.split(".").pop() ?? "txt";
  const resource: Record<string, unknown> = {
    name: path
      .replace(/[/.]/g, "-")
      .replace(/[^a-z0-9_-]/gi, "")
      .toLowerCase(),
    path,
    encoding: "utf-8",
    format,
    mediatype: mediaType(path),
    licenses: resourceLicences(path, facts),
  };
  if (path.endsWith(".csv")) {
    const header = path === "uncertainty.csv" ? UNCERTAINTY_COLUMNS : FACT_COLUMNS;
    resource["profile"] = "tabular-data-resource";
    resource["schema"] = {
      fields: header.map((name) => ({ name, type: "string" })),
      missingValues: [""],
    };
  }
  return resource;
}

function resourceLicences(path: string, facts: NormFact[]): Record<string, unknown>[] {
  if (path === "data/odbl.csv") return [packLicence(LICENCE_ODBL)];
  if (path === "data/cc-by-4.0.csv") return [packLicence(LICENCE_CC_BY)];
  if (path === "data/us-public-domain.csv") return [packLicence(LICENCE_US_PD)];
  if (path === "data/user-input.csv") {
    return [
      packNamed(
        "user-input",
        `${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}. Not a dataset licence.`,
        "",
      ),
    ];
  }
  if (path === "data/stated-licence.csv") {
    const stated = packageLicences(facts).filter((licence) => licence.name === "stated");
    return stated.length > 0
      ? stated
      : [packNamed("stated", "No fact stated an extra licence at export time.", "")];
  }
  if (path === "data/licence-unstated.csv") {
    return [packNamed("not-stated", "No licence was stated on these facts.", "")];
  }
  if (path.endsWith(".csv"))
    return [packNamed("heterogeneous", "Per-row licence column. See LICENSES.md.", "")];
  if (path === "scripts/okada85.m") {
    return [
      packNamed(
        "MIT",
        "MIT licence for the Blue Intelligence transcription. The file cites Okada (1985). A bundle is not a DOI mint.",
        MIT_URL,
      ),
    ];
  }
  return [
    packNamed(
      "MIT",
      "MIT licence for Blue Intelligence text. Data rows keep their own licences. A bundle is not a DOI mint.",
      MIT_URL,
    ),
  ];
}

function packageLicences(facts: NormFact[]): { name: string; title: string; path?: string }[] {
  const list = [
    packLicence(LICENCE_ODBL),
    packLicence(LICENCE_CC_BY),
    packLicence(LICENCE_US_PD),
    packNamed(
      "MIT",
      "MIT licence for Blue Intelligence text. A bundle is not a DOI mint.",
      MIT_URL,
    ),
  ];
  const seen = new Set<string>();
  for (const fact of facts) {
    if (fact.licenceFile !== "stated-licence" || !fact.licenceText || seen.has(fact.licenceText))
      continue;
    seen.add(fact.licenceText);
    list.push(packNamed("stated", fact.licenceText, ""));
  }
  return list;
}

function packLicence(licence: LicenceClass): { name: string; title: string; path: string } {
  return { name: licence.name, title: licence.text, path: licence.url };
}

function packNamed(
  name: string,
  title: string,
  url: string,
): { name: string; title: string; path?: string } {
  const packed: { name: string; title: string; path?: string } = { name, title };
  if (url) packed.path = url;
  return packed;
}

function buildPaper(
  place: FairPlace,
  generatedAt: string,
  filename: string,
  facts: NormFact[],
): string {
  const absent = facts.filter((fact) => fact.absent);
  const demos = facts.filter((fact) => fact.demoUserInput);
  const title = `Blue Intelligence Landfall Ledger FAIR bundle — ${oneLine(place.name)}`;
  const factTable = [
    "| fact_id | value | unit | absent | reason_en | reason_fr | licence |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...facts.map(
      (fact) =>
        `| ${md(fact.factId)} | ${md(formatCell(fact.value))} | ${md(fact.unit ?? "")} | ${fact.absent ? "yes" : "no"} | ${md(fact.reasonEn)} | ${md(fact.reasonFr)} | ${md(fact.licenceText)} |`,
    ),
  ].join("\n");
  const absentList = absent.length
    ? absent
        .map((fact) => `- ${fact.factId}: ${oneLine(fact.reasonEn)} / ${oneLine(fact.reasonFr)}`)
        .join("\n")
    : "- None. No absent value was filled.";
  const demoList = demos.length
    ? demos
        .map((fact) =>
          `- ${fact.factId}: ${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR} — ${formatCell(fact.value) || "absent"} ${fact.unit ?? ""}`.trim(),
        )
        .join("\n")
    : `- No ${DEMO_USER_INPUT_EN} fact was in the ledger. / Aucun fait « ${DEMO_USER_INPUT_FR} » n'est dans le registre.`;
  const dois = [...new Set(facts.map((fact) => fact.doi).filter((doi) => doi.length > 0))];
  const references = dois.length
    ? dois
        .map((doi) => `- ${doi} (copied from a ledger fact; this bundle does not mint a DOI)`)
        .join("\n")
    : "- No DOI is recorded on the ledger facts. This bundle does not mint one.";
  return `---
title: ${JSON.stringify(title)}
author: "Blue Intelligence, Association Berry-Mappemonde"
date: ${JSON.stringify(generatedAt)}
lang: en
keywords:
  - Landfall Ledger
  - FAIR
  - ESSD
license: "See LICENSES.md. This file does not mint a DOI."
---

# Abstract

${bilingual(
  `${FAIR_DOI_NOTE_EN} ${NOT_FOR_NAV_EN}. ${NAVIGABLE_DEPTH_EN} This Quarto file follows the section outline of an Earth System Science Data data paper. It is a client-side export of Landfall Ledger facts present at ${generatedAt}. Row count: ${facts.length}. Absent row count: ${absent.length}.`,
  `${FAIR_DOI_NOTE_FR} ${NOT_FOR_NAV_FR}. ${NAVIGABLE_DEPTH_FR} Ce fichier Quarto suit le plan d'un article de données Earth System Science Data. C'est un export côté client des faits du registre Landfall présents à ${generatedAt}. Nombre de lignes : ${facts.length}. Nombre de lignes absentes : ${absent.length}.`,
)}

# 1 Introduction

${bilingual(
  `Selected place (operator context), not a new measurement. Name: ${oneLine(place.name)}. Id: ${oneLine(place.id)}. Type: ${oneLine(place.type)}. Latitude: ${formatNumber(place.lat)}. Longitude: ${formatNumber(place.lon)}.`,
  `Lieu sélectionné (contexte de l'opérateur), pas une nouvelle mesure. Nom : ${oneLine(place.name)}. Identifiant : ${oneLine(place.id)}. Type : ${oneLine(place.type)}. Latitude : ${formatNumber(place.lat)}. Longitude : ${formatNumber(place.lon)}.`,
)}

# 2 Data acquisition and processing

${bilingual(
  "Each number in this paper is copied from a Landfall Ledger fact or is the selected-place coordinate above. Sentinels (-999, MM, NaN, empty) are null and are not interpolated. Absent facts are listed with their reason and are not filled. scripts/compound_flood.m and scripts/holland_surge.m are the existing module exporters. Constants inside those scripts (including 0.04, 0.50, 2005, 1025 and 9.80665) are the exporters' method text, not measurements added by this bundle. AR6 rows are not ledger facts, so the compound-flood script keeps an empty cell. The ETOPO transect is not a ledger fact, so the Holland script takes the exporter's absent-input path and embeds no depth series.",
  "Chaque nombre de cet article est copié d'un fait du registre Landfall ou est la coordonnée du lieu sélectionné ci-dessus. Les sentinelles (-999, MM, NaN, vide) deviennent nulles et ne sont pas interpolées. Les faits absents sont listés avec leur motif et ne sont pas complétés. scripts/compound_flood.m et scripts/holland_surge.m sont les exportateurs déjà présents. Les constantes de ces scripts (dont 0.04, 0.50, 2005, 1025 et 9.80665) sont le texte de méthode des exportateurs, pas des mesures ajoutées par ce paquet. Les lignes AR6 ne sont pas des faits du registre, donc le script de submersion composée garde une cellule vide. Le transect ETOPO n'est pas un fait du registre, donc le script de Holland prend le chemin « entrées absentes » de l'exportateur et n'inclut aucune série de profondeur.",
)}

${factTable}

# 3 Data records

${bilingual(`Files in ${filename}:`, `Fichiers dans ${filename} :`)}

${FAIR_BUNDLE_PATHS.map((path) => `- ${path}`).join("\n")}

${bilingual(
  "data/facts.csv is the full table. The other CSV files repeat rows by licence: ODbL for OpenStreetMap, CC BY 4.0, United States public domain, a licence copied from the fact, an unstated licence, or user input. An empty CSV still has its header. Zero rows means no fact carried that licence at export time.",
  "data/facts.csv est la table complète. Les autres CSV répètent les lignes par licence : ODbL pour OpenStreetMap, CC BY 4.0, domaine public des États-Unis, une licence copiée depuis le fait, une licence non indiquée, ou une entrée utilisateur. Un CSV vide garde son en-tête. Zéro ligne signifie qu'aucun fait ne portait cette licence au moment de l'export.",
)}

# 4 Technical validation

${bilingual(
  `Uncertainty reported: ${facts.filter((fact) => fact.uncertaintyState === "reported").length}. Uncertainty not reported: ${facts.filter((fact) => fact.uncertaintyState === "not-reported").length}. Uncertainty sentinel: ${facts.filter((fact) => fact.uncertaintyState === "sentinel").length}. No confidence interval is invented. Sentinel row count: ${facts.filter((fact) => fact.sentinel).length}.`,
  `Incertitude indiquée : ${facts.filter((fact) => fact.uncertaintyState === "reported").length}. Incertitude non indiquée : ${facts.filter((fact) => fact.uncertaintyState === "not-reported").length}. Sentinelle d'incertitude : ${facts.filter((fact) => fact.uncertaintyState === "sentinel").length}. Aucun intervalle de confiance n'est inventé. Nombre de lignes sentinelles : ${facts.filter((fact) => fact.sentinel).length}.`,
)}

${absentList}

# 5 Data and code availability

${bilingual(
  `${FAIR_DOI_NOTE_EN} The ZIP is built in the browser from the ledger. The same facts and the same generatedAt string (${generatedAt}) produce a byte-identical file when metadata.jsonld has no journey_relevance block, or when that block is rebuilt from the same month, operational view, vessel draft, route and signal states. The block is a display order, not a measurement. scripts/okada85.m is the shipped Okada (1985) function and is not evaluated here. scripts/ledger_facts.m copies every normalized fact; NaN means absent or a scrubbed sentinel.`,
  `${FAIR_DOI_NOTE_FR} Le ZIP est construit dans le navigateur à partir du registre. Les mêmes faits et la même chaîne generatedAt (${generatedAt}) produisent un fichier identique octet par octet lorsque metadata.jsonld n'a pas de bloc journey_relevance, ou lorsque ce bloc est reconstruit avec le même mois, la même vue opérationnelle, le même tirant d'eau, la même route et les mêmes états de signal. Ce bloc est un ordre d'affichage, pas une mesure. scripts/okada85.m est la fonction Okada (1985) livrée et n'est pas évaluée ici. scripts/ledger_facts.m copie chaque fait normalisé ; NaN signifie absent ou sentinelle retirée.`,
)}

# Competing interests

${bilingual(
  "The Blue Intelligence about page states that there is no external funding. This export adds no further declaration.",
  "La page À propos de Blue Intelligence indique qu'il n'y a pas de financement externe. Cet export n'ajoute pas d'autre déclaration.",
)}

# Disclaimer

${bilingual(
  `${NOT_FOR_NAV_EN}. ${NAVIGABLE_DEPTH_EN} ${FAIR_DOI_NOTE_EN}`,
  `${NOT_FOR_NAV_FR}. ${NAVIGABLE_DEPTH_FR} ${FAIR_DOI_NOTE_FR}`,
)}

${demoList}

# Acknowledgements

${bilingual(
  `Source labels copied from facts present at export time: ${sourceList(facts, "en")}.`,
  `Libellés de source copiés des faits présents à l'export : ${sourceList(facts, "fr")}.`,
)}

# References

${references}

- Okada, Y. (1985) Bull. Seismol. Soc. Am. 75(4):1135-1154, cited in the header of scripts/okada85.m. Method code only; this bundle does not compute a displacement.
- ${FAIR_DOI_NOTE_EN}
- ${FAIR_DOI_NOTE_FR}
`;
}

function buildProvenance(
  place: FairPlace,
  generatedAt: string,
  filename: string,
  facts: NormFact[],
): string {
  const absent = facts.filter((fact) => fact.absent);
  const sentinels = facts.filter((fact) => fact.sentinel);
  return `# Provenance

${NOT_FOR_NAV_EN}

${NOT_FOR_NAV_FR}

${FAIR_DOI_NOTE_EN}

${FAIR_DOI_NOTE_FR}

${NAVIGABLE_DEPTH_EN}

${NAVIGABLE_DEPTH_FR}

Filename: ${filename}

generatedAt: ${generatedAt}

Selected place (operator context), not a new measurement: ${oneLine(place.name)} (${oneLine(place.type)}:${oneLine(place.id)}) latitude ${formatNumber(place.lat)} longitude ${formatNumber(place.lon)}.

Ledger rows: ${facts.length}. Absent rows: ${absent.length}. Sentinel rows: ${sentinels.length}. These are row counts of this export.

The same ledger facts and the same generatedAt string produce a byte-identical ZIP when metadata.jsonld has no journey_relevance block, or when that block is rebuilt from the same month, operational view, vessel draft, route and signal states. That block is a display order, not a measurement. Les mêmes faits et la même chaîne generatedAt produisent un ZIP identique octet par octet dans les mêmes conditions. DOS timestamps use the UTC clock of generatedAt, with seconds floored to the 2-second DOS step. JSON object keys are sorted. Each CSV record is one line.

Absent facts:

${absent.length ? absent.map((fact) => `- ${fact.factId}: ${oneLine(fact.reasonEn)} / ${oneLine(fact.reasonFr)}`).join("\n") : "- None. No absent value was filled."}

Sentinels removed (not interpolated):

${sentinels.length ? sentinels.map((fact) => `- ${fact.factId}: ${fact.sentinel}: ${oneLine(fact.reasonEn)}`).join("\n") : "- None."}

scripts/compound_flood.m is buildCompoundFloodMatlab. Annual maxima, great diurnal range and the GNSS vertical rate are copied only when a ledger fact carries them. AR6 projection rows are not ledger facts, so the script keeps an empty cell and this bundle does not look up a median.

scripts/holland_surge.m is buildHollandSurgeMatlab on the absent-input path. The ETOPO transect is not a ledger fact, so no depth series is embedded and no navigable depth is computed. Scalar storm facts stay in the CSV.

scripts/okada85.m is the shipped OKADA85_MATLAB text. It is method code and is not evaluated.

scripts/ledger_facts.m copies every normalized fact. NaN means absent or a scrubbed sentinel.

The two notebooks reproduce discovery queries for Copernicus CDSE Sentinel and NASA Earthdata/EOSDIS at the export location. They ship with empty outputs. Credit Copernicus Sentinel data and the Copernicus Marine Service (CMEMS) for their respective products, and NASA EOSDIS, the mission and distributing DAAC for NASA products.

matlab/blue_intelligence_demo.m is not included. It is a fixed San Juan sample, not this ledger.

Vessel preset Leopard 46, when a fact carries it, is ${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}. It is not a measurement.
`;
}

function buildLicenses(): string {
  return `# Licences

${NOT_FOR_NAV_EN}

${NOT_FOR_NAV_FR}

${FAIR_DOI_NOTE_EN}

${FAIR_DOI_NOTE_FR}

${NAVIGABLE_DEPTH_EN}

${NAVIGABLE_DEPTH_FR}

Licences are per file and per row. A licence is copied from the fact when the fact states one. Otherwise it is taken only from the Blue Intelligence data-licences page or the OpenStreetMap attribution already in the app. A source that page does not classify stays unstated. Nothing here is a DOI.

| File | Licence |
| --- | --- |
| data/odbl.csv | ODbL. OpenStreetMap contributors, as named in Blue Intelligence (© OpenStreetMap contributors (ODbL)). Zero rows means no OpenStreetMap fact was in the ledger. |
| data/cc-by-4.0.csv | CC BY 4.0. NEAMTHM18 is named CC BY 4.0 on the data-licences page. A fact that states CC BY 4.0 is copied here. CC BY-NC, CC BY-ND and CC BY-SA stay in data/stated-licence.csv. |
| data/us-public-domain.csv | United States government work (public domain). The data-licences page says this for USGS water, USGS earthquakes, USGS Slab2, NOAA ETOPO 2022, the NOAA NCEI tsunami database, NOAA NTWC / PTWC, the NWS API and NOAA NDBC DART. |
| data/stated-licence.csv | Dataset licence copied from the fact when it is not one of the three classes above. |
| data/licence-unstated.csv | The fact states no licence and the source is not in the list above. NOAA CO-OPS, NHC, Copernicus Marine, EMODnet, HydroShare, EarthScope, FloodNet and SciX are not given a blanket licence by this bundle. |
| data/user-input.csv | Not a dataset licence. A Leopard 46 vessel preset is ${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}. |
| data/facts.csv | Heterogeneous. Read the licence column of each row. |
| uncertainty.csv | Same facts as data/facts.csv. No separate licence and no invented uncertainty. |
| scripts/okada85.m | MIT for the Blue Intelligence transcription. The file cites Okada (1985). The paper is not relicensed by MIT. |
| Copernicus Sentinel data / Copernicus Marine Service (CMEMS) | Credit the European Union Copernicus programme and acknowledge the product and provider. Follow the applicable [Copernicus data terms](https://dataspace.copernicus.eu/terms-and-conditions) and [Copernicus Marine licence](https://marine.copernicus.eu/user-corner/service-commitments-and-licence). |
| NASA EOSDIS | NASA-produced U.S. government data are US-PD. Credit NASA EOSDIS, the mission and distributing DAAC. Check the collection for any specific terms on third-party material. |
| paper.qmd, PROVENANCE.md, LICENSES.md, metadata.jsonld, datapackage.json, scripts/ledger_facts.m, scripts/compound_flood.m, scripts/holland_surge.m, copernicus_cdse_repro.ipynb, nasa_earthaccess_repro.ipynb | MIT for the Blue Intelligence text, as the about page states for the source. Underlying rows keep their own licences. |

The about page states: "The source is released under the MIT open-source licence."
`;
}

function sourceList(facts: readonly NormFact[], lang: "en" | "fr"): string {
  const labels = [
    ...new Set(
      facts
        .map((fact) => (lang === "fr" ? fact.sourceLabelFr : fact.sourceLabelEn))
        .filter((label) => label.length > 0),
    ),
  ];
  return labels.length > 0 ? labels.join("; ") : lang === "fr" ? "aucune" : "none";
}

function doiUrl(doi: string): string {
  if (/^https?:\/\//i.test(doi)) return doi;
  return `https://doi.org/${doi.replace(/^doi:/i, "")}`;
}

function mediaType(path: string): string {
  if (path.endsWith(".csv")) return "text/csv";
  if (path.endsWith(".jsonld")) return "application/ld+json";
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".ipynb")) return "application/x-ipynb+json";
  if (path.endsWith(".m")) return "text/x-matlab";
  return "text/markdown";
}

function stableJson(value: unknown): string {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const inner = record[key];
      if (inner !== undefined) out[key] = canonicalize(inner);
    }
    return out;
  }
  return value;
}

function oneLine(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, " ");
}

function md(value: string): string {
  return oneLine(value).replace(/\|/g, "/");
}

function bilingual(en: string, fr: string): string {
  return `${en}\n\n${fr}`;
}

/** Plain text for a fact value. Not CSV-escaped: table() escapes each cell once; README lines stay plain. */
function formatCell(value: number | string | null): string {
  if (value === null) return "";
  return typeof value === "number" ? formatNumber(value) : value;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error("Refusing to format a non-finite number");
  const text = JSON.stringify(value);
  return text === "-0" ? "0" : text;
}

function matlabString(value: string): string {
  return `'${oneLine(value).replace(/'/g, "''")}'`;
}

function text(value: string | null | undefined): string {
  return typeof value === "string" ? value : "";
}

function ensureNewline(value: string): string {
  const lf = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return lf.endsWith("\n") ? lf : `${lf}\n`;
}

function assertPlace(place: FairPlace): void {
  if (!place || typeof place.name !== "string" || !place.name.trim())
    throw new Error("Place name is empty");
  if (typeof place.id !== "string" || typeof place.type !== "string")
    throw new Error("Place id and type are required");
  if (!Number.isFinite(place.lat) || place.lat < -90 || place.lat > 90)
    throw new Error("Invalid place latitude");
  if (!Number.isFinite(place.lon) || place.lon < -180 || place.lon > 180)
    throw new Error("Invalid place longitude");
}

function placeSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}
