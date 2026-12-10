// Ledger facts for Clearance, EMODnet depth and climatology.
// Every numeric or textual value is copied from the caller payload.
// A source that returns nothing becomes "no data from <source>", never a filler number.
import type { LandfallFactKind, LandfallFactSource, LedgerFact } from "./landfall-ledger";
import { provenanceKind, publishedField } from "./bi-certified";

export const EMODNET_SOURCE_URL = "https://emodnet.ec.europa.eu/";
export const COPERNICUS_MARINE_SOURCE_URL = "https://marine.copernicus.eu/";
export const IBTRACS_SOURCE_URL =
  "https://www.ncei.noaa.gov/products/international-best-track-archive";

const CANONICAL_SOURCE_URLS = new Set<string>([
  EMODNET_SOURCE_URL,
  COPERNICUS_MARINE_SOURCE_URL,
  IBTRACS_SOURCE_URL,
]);

const CERTIFIED_ROOTS = ["official_evidence", "clearance_points", "formalities_details"] as const;

export interface ClearanceLedgerInput {
  portUrls: readonly string[];
  /** Zone sheet still in flight: do not claim that entry rules are missing. */
  entryState: "loading" | "ok" | "error" | "absent";
  entryUrls: readonly string[];
  extractedAt: unknown;
  properties: unknown;
}

export interface DepthLedgerInput {
  depthStatus: "loading" | "ok" | "error";
  depth: unknown;
  placeLat: number;
  placeLon: number;
  cmemsRequested: boolean;
  cmemsStatus: "idle" | "loading" | "ok" | "error";
  cmems: unknown;
}

function record(value: unknown): Record<string, unknown> | null {
  return !!value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

function sourceOf(id: string, labelEn: string, labelFr: string, url?: string): LandfallFactSource {
  const source: LandfallFactSource = { id, labelEn, labelFr };
  if (url) source.url = url;
  return source;
}

const emodnetSource = () =>
  sourceOf("emodnet-bathymetry", "EMODnet", "EMODnet", EMODNET_SOURCE_URL);
const copernicusSource = () =>
  sourceOf(
    "copernicus-marine",
    "Copernicus Marine",
    "Copernicus Marine",
    COPERNICUS_MARINE_SOURCE_URL,
  );
const ibtracsSource = () =>
  sourceOf("ibtracs-noaa-ncei", "IBTrACS NOAA NCEI", "IBTrACS NOAA NCEI", IBTRACS_SOURCE_URL);
const portSource = () =>
  sourceOf("port-official-sources", "Port official sources", "Sources officielles du port");
const entrySource = () =>
  sourceOf(
    "country-entry-requirements",
    "Country entry requirements",
    "Conditions d’entrée du pays",
  );

interface FactDraft {
  moduleId: string;
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string;
  unit: string | null;
  kind: LandfallFactKind;
  source: LandfallFactSource;
  doi?: string;
  uncertainty?: number;
  timestampUtc?: string;
  caveatEn?: string;
  caveatFr?: string;
}

function makeFact(draft: FactDraft): LedgerFact {
  const fact: LedgerFact = {
    moduleId: draft.moduleId,
    factId: draft.factId,
    labelEn: draft.labelEn,
    labelFr: draft.labelFr,
    value: draft.value,
    unit: draft.unit,
    kind: draft.kind,
    source: draft.source,
  };
  if (draft.doi !== undefined) fact.doi = draft.doi;
  if (draft.uncertainty !== undefined) fact.uncertainty = draft.uncertainty;
  if (draft.timestampUtc !== undefined) fact.timestampUtc = draft.timestampUtc;
  if (draft.caveatEn !== undefined) fact.caveatEn = draft.caveatEn;
  if (draft.caveatFr !== undefined) fact.caveatFr = draft.caveatFr;
  return fact;
}

/** The one unavailable reason allowed besides "no data from <source>": EMODnet answered, the point is on land. */
export const DEPTH_ON_LAND_VALUE = "on land: no water depth at this point";

export const DEPTH_ON_LAND_CAVEAT = {
  en: "EMODnet answered: this point is on land, so there is no water depth.",
  fr: "EMODnet a répondu : ce point est à terre, il n’y a donc pas de profondeur d’eau.",
} as const;

function noData(
  moduleId: string,
  factId: string,
  labelEn: string,
  labelFr: string,
  source: LandfallFactSource,
  value = `no data from ${source.labelEn}`,
  caveat?: { en: string; fr: string },
): LedgerFact {
  return makeFact({
    moduleId,
    factId,
    labelEn,
    labelFr,
    value,
    unit: null,
    kind: "unavailable",
    source,
    ...(caveat ? { caveatEn: caveat.en, caveatFr: caveat.fr } : {}),
  });
}

function uniqueHttpUrls(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const value of values) {
    const url = httpUrl(value);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

function urlFacts(
  prefix: string,
  labelEn: string,
  labelFr: string,
  urls: readonly string[],
  base: LandfallFactSource,
): LedgerFact[] {
  const clean = uniqueHttpUrls(urls);
  if (clean.length === 0) return [noData("clearance", `${prefix}:none`, labelEn, labelFr, base)];
  return clean.map((url, index) =>
    makeFact({
      moduleId: "clearance",
      factId: `${prefix}:${index}`,
      labelEn,
      labelFr,
      value: url,
      unit: null,
      kind: "measured",
      source: sourceOf(base.id, base.labelEn, base.labelFr, url),
    }),
  );
}

function kindFor(properties: unknown, path: string): LandfallFactKind | undefined {
  let node: unknown = record(properties)?.["value_provenance"];
  let found = provenanceKind(node);
  for (const key of path.split(".")) {
    const rec = record(node);
    if (!rec || !Object.hasOwn(rec, key)) return found;
    node = rec[key];
    const next = provenanceKind(node);
    if (next) found = next;
  }
  return found;
}

function certifiedFacts(properties: unknown): LedgerFact[] {
  const facts: LedgerFact[] = [];
  const walk = (path: string) => {
    const value = publishedField(properties, path);
    if (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) {
      if (typeof value === "string" && value.trim() === "") return;
      const kind = kindFor(properties, path);
      if (!kind || kind === "unavailable") return;
      const url = typeof value === "string" ? httpUrl(value) : null;
      facts.push(
        makeFact({
          moduleId: "clearance",
          factId: `clearance:field:${path
            .replace(/[^a-zA-Z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .toLowerCase()}`,
          labelEn: path,
          labelFr: path,
          value,
          unit: null,
          kind,
          source: sourceOf("port-certified-field", path, path, url ?? undefined),
        }),
      );
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((_, index) => walk(`${path}.${index}`));
      return;
    }
    const obj = record(value);
    if (!obj) return;
    for (const key of Object.keys(obj)) walk(`${path}.${key}`);
  };
  for (const root of CERTIFIED_ROOTS) walk(root);
  return facts;
}

/** Official links, the record's check time, and certified leaves that publish a provenance kind. */
export function clearanceLedgerFacts(input: ClearanceLedgerInput): LedgerFact[] {
  const facts = [
    ...urlFacts(
      "clearance:port",
      "Official port source",
      "Source officielle du port",
      input.portUrls,
      portSource(),
    ),
    ...certifiedFacts(input.properties),
  ];
  if (
    typeof input.extractedAt === "string" &&
    input.extractedAt.trim() !== "" &&
    Number.isFinite(Date.parse(input.extractedAt))
  ) {
    facts.push(
      makeFact({
        moduleId: "clearance",
        factId: "clearance:checked",
        labelEn: "Clearance record checked",
        labelFr: "Vérification de la fiche de formalités",
        value: input.extractedAt,
        unit: null,
        kind: "measured",
        source: sourceOf(
          "port-extracted-at",
          "Port record, date checked",
          "Fiche du port, date de vérification",
        ),
        timestampUtc: input.extractedAt,
      }),
    );
  }
  if (input.entryState !== "loading") {
    const urls = input.entryState === "ok" ? input.entryUrls : [];
    facts.push(
      ...urlFacts(
        "clearance:entry",
        "Official entry source",
        "Source officielle d’entrée",
        urls,
        entrySource(),
      ),
    );
  }
  return facts;
}

function productNote(
  point: Record<string, unknown>,
  keys: readonly string[],
): { caveatEn?: string; doi?: string } {
  const products = record(point["products"]);
  const provenance = record(point["provenance"]);
  const dois = record(point["doi"]);
  for (const key of keys) {
    const product = record(products?.[key]);
    const note = text(product?.["provenance"]) ?? text(provenance?.[key]);
    const doi = text(product?.["doi"]) ?? text(dois?.[key]);
    const extra: { caveatEn?: string; doi?: string } = {};
    if (note) extra.caveatEn = note;
    if (doi && doi.startsWith("10.")) extra.doi = doi;
    if (extra.caveatEn || extra.doi) return extra;
  }
  return {};
}

interface NumericSlot {
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | null;
  unit: string | null;
}

function addProduct(
  facts: LedgerFact[],
  source: LandfallFactSource,
  slots: readonly NumericSlot[],
  absent: { factId: string; labelEn: string; labelFr: string },
  note: { caveatEn?: string; doi?: string },
) {
  const present = slots.filter((slot) => slot.value !== null);
  if (present.length === 0) {
    facts.push(noData("climatology", absent.factId, absent.labelEn, absent.labelFr, source));
    return;
  }
  for (const slot of present) {
    if (slot.value === null) continue;
    facts.push(
      makeFact({
        moduleId: "climatology",
        factId: slot.factId,
        labelEn: slot.labelEn,
        labelFr: slot.labelFr,
        value: slot.value,
        unit: slot.unit,
        kind: "measured",
        source,
        ...note,
      }),
    );
  }
}

function absentClimate(): LedgerFact[] {
  return [
    noData("climatology", "climatology:wind", "Wind", "Vent", copernicusSource()),
    noData("climatology", "climatology:wave", "Wave", "Vague", copernicusSource()),
    noData(
      "climatology",
      "climatology:current",
      "Surface current",
      "Courant de surface",
      copernicusSource(),
    ),
    noData(
      "climatology",
      "climatology:cyclone",
      "IBTrACS tracks",
      "Trajectoires IBTrACS",
      ibtracsSource(),
    ),
  ];
}

/** Copernicus wind, wave and current, plus IBTrACS track counts. Null products stay explicit gaps. */
export function climatologyLedgerFacts(
  status: "loading" | "ok" | "error",
  point: unknown,
): LedgerFact[] | null {
  if (status === "loading") return null;
  const body = record(point);
  if (status === "error" || !body) return absentClimate();
  const facts: LedgerFact[] = [];
  const wind = record(body["wind_atlas"]);
  const most = record(wind?.["most_likely"]);
  const mean = record(wind?.["vector_mean"]);
  const windKey = wind?.["stat"] === "average" ? "wind_average" : "wind";
  addProduct(
    facts,
    copernicusSource(),
    [
      {
        factId: "climatology:wind-speed",
        labelEn: "Most likely wind speed",
        labelFr: "Vitesse du vent la plus probable",
        value: finite(most?.["speed_knots"]),
        unit: "kn",
      },
      {
        factId: "climatology:wind-direction",
        labelEn: "Most likely wind direction",
        labelFr: "Direction du vent la plus probable",
        value: finite(most?.["dir_deg"]),
        unit: "deg",
      },
      {
        factId: "climatology:wind-mean-speed",
        labelEn: "Mean wind speed",
        labelFr: "Vitesse moyenne du vent",
        value: finite(mean?.["speed_knots"]),
        unit: "kn",
      },
      {
        factId: "climatology:wind-mean-direction",
        labelEn: "Mean wind direction",
        labelFr: "Direction moyenne du vent",
        value: finite(mean?.["dir_deg"]),
        unit: "deg",
      },
      {
        factId: "climatology:wind-calm-pct",
        labelEn: "Wind calm percent",
        labelFr: "Pourcentage de calme",
        value: finite(wind?.["calm_pct"]),
        unit: "%",
      },
      {
        factId: "climatology:wind-gale-pct",
        labelEn: "Wind gale percent",
        labelFr: "Pourcentage de coup de vent",
        value: finite(wind?.["gale_pct"]),
        unit: "%",
      },
      {
        factId: "climatology:wind-samples",
        labelEn: "Wind sample count",
        labelFr: "Nombre d’échantillons de vent",
        value: finite(wind?.["sample_count"]),
        unit: null,
      },
    ],
    { factId: "climatology:wind", labelEn: "Wind", labelFr: "Vent" },
    productNote(body, [windKey]),
  );

  const wave = record(body["wave"]);
  addProduct(
    facts,
    copernicusSource(),
    [
      {
        factId: "climatology:wave-hs-p50",
        labelEn: "Wave height median",
        labelFr: "Hauteur de vague médiane",
        value: finite(wave?.["hs_p50_m"]),
        unit: "m",
      },
      {
        factId: "climatology:wave-hs-p90",
        labelEn: "Wave height high percentile",
        labelFr: "Hauteur de vague, percentile haut",
        value: finite(wave?.["hs_p90_m"]),
        unit: "m",
      },
      {
        factId: "climatology:wave-hs-mean",
        labelEn: "Wave height mean",
        labelFr: "Hauteur de vague moyenne",
        value: finite(wave?.["hs_mean_m"]),
        unit: "m",
      },
      {
        factId: "climatology:wave-period",
        labelEn: "Wave period",
        labelFr: "Période de vague",
        value: finite(wave?.["period_s"]),
        unit: "s",
      },
      {
        factId: "climatology:wave-direction",
        labelEn: "Wave direction",
        labelFr: "Direction de vague",
        value: finite(wave?.["dir_deg"]),
        unit: "deg",
      },
    ],
    { factId: "climatology:wave", labelEn: "Wave", labelFr: "Vague" },
    productNote(body, ["wave"]),
  );

  const current = record(body["current"]);
  addProduct(
    facts,
    copernicusSource(),
    [
      {
        factId: "climatology:current-speed",
        labelEn: "Surface current speed",
        labelFr: "Vitesse du courant de surface",
        value: finite(current?.["speed_knots"]),
        unit: "kn",
      },
      {
        factId: "climatology:current-direction",
        labelEn: "Surface current direction",
        labelFr: "Direction du courant de surface",
        value: finite(current?.["direction_to_deg"]),
        unit: "deg",
      },
    ],
    { factId: "climatology:current", labelEn: "Surface current", labelFr: "Courant de surface" },
    productNote(body, ["current"]),
  );

  const cyclone = record(body["cyclone"]);
  const crossings = record(cyclone?.["crossings_if_leg"]);
  addProduct(
    facts,
    ibtracsSource(),
    [
      {
        factId: "climatology:cyclone-tracks",
        labelEn: "IBTrACS tracks in month",
        labelFr: "Trajectoires IBTrACS dans le mois",
        value: finite(cyclone?.["tracks_in_month"]),
        unit: null,
      },
      {
        factId: "climatology:cyclone-crossings",
        labelEn: "IBTrACS crossings on the leg",
        labelFr: "Traversées IBTrACS sur l’étape",
        value: finite(crossings?.["count"]),
        unit: null,
      },
    ],
    { factId: "climatology:cyclone", labelEn: "IBTrACS tracks", labelFr: "Trajectoires IBTrACS" },
    productNote(body, ["cyclone", "cyclones"]),
  );

  const sampled = record(record(body["relay"])?.["sampled"]);
  const sampleLat = finite(sampled?.["lat"]);
  const sampleLon = finite(sampled?.["lon"]);
  if (sampleLat !== null) {
    facts.push(
      makeFact({
        moduleId: "climatology",
        factId: "climatology:sample-latitude",
        labelEn: "Climatology sample latitude",
        labelFr: "Latitude de l’échantillon climatologique",
        value: sampleLat,
        unit: "deg",
        kind: "measured",
        source: copernicusSource(),
      }),
    );
  }
  if (sampleLon !== null) {
    facts.push(
      makeFact({
        moduleId: "climatology",
        factId: "climatology:sample-longitude",
        labelEn: "Climatology sample longitude",
        labelFr: "Longitude de l’échantillon climatologique",
        value: sampleLon,
        unit: "deg",
        kind: "measured",
        source: copernicusSource(),
      }),
    );
  }
  return facts;
}

function emodnetFact(input: DepthLedgerInput): LedgerFact {
  const source = emodnetSource();
  const absent = () =>
    noData("depth", "depth:emodnet", "EMODnet depth", "Profondeur EMODnet", source);
  if (input.depthStatus !== "ok") return absent();
  const data = record(input.depth);
  // EMODnet answered, and the point is on land: say that, not "no data".
  if (data && data["on_land"] === true) {
    return noData(
      "depth",
      "depth:emodnet",
      "EMODnet depth",
      "Profondeur EMODnet",
      source,
      DEPTH_ON_LAND_VALUE,
      DEPTH_ON_LAND_CAVEAT,
    );
  }
  if (!data || data["reason"] === "outside_europe_coverage" || data["on_land"] !== false)
    return absent();
  const depth = finite(data["depth_m"]);
  if (depth === null) return absent();
  return makeFact({
    moduleId: "depth",
    factId: "depth:emodnet",
    labelEn: "EMODnet depth",
    labelFr: "Profondeur EMODnet",
    value: depth,
    unit: "m",
    kind: "measured",
    source,
  });
}

function sdbFact(input: DepthLedgerInput): LedgerFact {
  const source = copernicusSource();
  const absent = () =>
    noData(
      "depth",
      "depth:cmems-sdb",
      "Copernicus Marine indicative depth",
      "Profondeur indicative Copernicus Marine",
      source,
    );
  if (input.cmemsStatus !== "ok") return absent();
  const body = record(input.cmems);
  if (
    !body ||
    body["status"] !== "ok" ||
    body["lat"] !== input.placeLat ||
    body["lon"] !== input.placeLon
  )
    return absent();
  const sdb = record(body["sdb100m"]);
  if (!sdb || sdb["notForNavigation"] !== true) return absent();
  const depth = finite(sdb["depthMslMeters"]);
  if (depth === null) return absent();
  const uncertainty = finite(sdb["uncertaintyMeters"]);
  const caveat = text(sdb["inversionMethod"]) ?? text(sdb["datasetId"]) ?? undefined;
  return makeFact({
    moduleId: "depth",
    factId: "depth:cmems-sdb",
    labelEn: "Copernicus Marine indicative depth",
    labelFr: "Profondeur indicative Copernicus Marine",
    value: depth,
    unit: "m",
    kind: "computed",
    source,
    ...(uncertainty === null ? {} : { uncertainty }),
    ...(caveat ? { caveatEn: caveat, caveatFr: caveat } : {}),
  });
}

/**
 * EMODnet water depth, and the Copernicus coastal bathymetry point when the
 * place is outside EMODnet coverage and that relay has settled.
 * Returns null while the depth relay is still loading.
 */
export function depthLedgerFacts(input: DepthLedgerInput): LedgerFact[] | null {
  if (input.depthStatus === "loading") return null;
  const facts = [emodnetFact(input)];
  if (input.cmemsRequested && input.cmemsStatus !== "loading" && input.cmemsStatus !== "idle")
    facts.push(sdbFact(input));
  return facts;
}

function collectLeaves(value: unknown, numbers: Set<number>, strings: Set<string>) {
  if (typeof value === "number" && Number.isFinite(value)) numbers.add(value);
  else if (typeof value === "string") strings.add(value);
  else if (Array.isArray(value)) value.forEach((item) => collectLeaves(item, numbers, strings));
  else {
    const rec = record(value);
    if (rec) Object.values(rec).forEach((item) => collectLeaves(item, numbers, strings));
  }
}

/** Empty when every fact value, uncertainty, time, doi and caveat is copied from `payload` or is an explicit no-data line. */
export function sourcedLedgerProblems(facts: readonly LedgerFact[], payload: unknown): string[] {
  const numbers = new Set<number>();
  const strings = new Set<string>();
  collectLeaves(payload, numbers, strings);
  const problems: string[] = [];
  for (const fact of facts) {
    const id = fact?.factId || "(missing id)";
    if (!fact?.source?.id || !fact.source.labelEn || !fact.source.labelFr)
      problems.push(`${id}: missing source`);
    if (fact?.kind === "unavailable") {
      const onLand = id === "depth:emodnet" && fact.value === DEPTH_ON_LAND_VALUE;
      if (fact.value !== `no data from ${fact.source?.labelEn ?? ""}` && !onLand)
        problems.push(`${id}: expected an explicit no-data value`);
      if (fact.unit !== null) problems.push(`${id}: no-data entry must not carry a unit`);
    } else if (
      fact?.kind === "measured" ||
      fact?.kind === "computed" ||
      fact?.kind === "user_input"
    ) {
      if (typeof fact.value === "number") {
        if (!numbers.has(fact.value)) problems.push(`${id}: invented number ${fact.value}`);
      } else if (typeof fact.value === "string") {
        if (!strings.has(fact.value)) problems.push(`${id}: invented string ${fact.value}`);
      } else problems.push(`${id}: missing value`);
    } else problems.push(`${id}: unknown kind`);
    if (typeof fact?.uncertainty === "number" && !numbers.has(fact.uncertainty))
      problems.push(`${id}: invented uncertainty`);
    if (typeof fact?.timestampUtc === "string" && !strings.has(fact.timestampUtc))
      problems.push(`${id}: invented timestamp`);
    if (typeof fact?.doi === "string" && !strings.has(fact.doi))
      problems.push(`${id}: invented doi`);
    // The on-land note is fixed text tied to on_land === true, not a copied value.
    const onLandNote = id === "depth:emodnet" && fact?.value === DEPTH_ON_LAND_VALUE;
    if (
      typeof fact?.caveatEn === "string" &&
      !strings.has(fact.caveatEn) &&
      !(onLandNote && fact.caveatEn === DEPTH_ON_LAND_CAVEAT.en)
    )
      problems.push(`${id}: invented caveat`);
    if (
      typeof fact?.caveatFr === "string" &&
      !strings.has(fact.caveatFr) &&
      !(onLandNote && fact.caveatFr === DEPTH_ON_LAND_CAVEAT.fr)
    )
      problems.push(`${id}: invented French caveat`);
    const url = fact?.source?.url;
    if (typeof url === "string" && !strings.has(url) && !CANONICAL_SOURCE_URLS.has(url))
      problems.push(`${id}: invented source url`);
  }
  return problems;
}
