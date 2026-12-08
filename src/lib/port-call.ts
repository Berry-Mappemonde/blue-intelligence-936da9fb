// Port Call domain logic. Pure: no network. Every number is parsed from a source payload,
// derived from those coordinates, or left null with a reason. Sentinels are never interpolated.
import { haversineKm } from "./geo-seismic";
import type { LedgerFact } from "./landfall-ledger";
import type { OverpassFamily } from "./bi-relay-policy";

export const EARTH_RADIUS_KM = 6371.0088;

/** Fact ids M8 may publish for a measured wave period, in preference order. M8 is not on this branch. */
export const MEASURED_TP_FACT_IDS = [
  "m8:wave-period-s",
  "m8:open-meteo-wave-period-s",
  "m8:tp-s",
  "m8:ndbc-dominant-period-s",
] as const;

export interface ParsedText {
  value: string | null;
  reason: string | null;
}

export interface ParsedNumber {
  value: number | null;
  reason: string | null;
}

/** -999, MM, NaN and blank become null with an explicit reason. Finite numbers pass through. */
export function parsePublicNumber(raw: unknown): ParsedNumber {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, reason: "not_a_number" };
    if (raw === -999) return { value: null, reason: "sentinel" };
    return { value: raw, reason: null };
  }
  if (typeof raw !== "string") return { value: null, reason: "not_a_number" };
  const text = raw.trim();
  if (text === "") return { value: null, reason: "empty" };
  if (text.toUpperCase() === "MM") return { value: null, reason: "missing" };
  if (text.toLowerCase() === "nan") return { value: null, reason: "not_a_number" };
  if (text === "-999" || text === "-999.0" || text === "-999.00")
    return { value: null, reason: "sentinel" };
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return { value: null, reason: "not_a_number" };
  if (parsed === -999) return { value: null, reason: "sentinel" };
  return { value: parsed, reason: null };
}

export function parsePublicText(raw: unknown): ParsedText {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw !== "string") return { value: null, reason: "not_a_string" };
  const text = raw.trim();
  if (text === "") return { value: null, reason: "empty" };
  if (text.toUpperCase() === "MM" || text.toLowerCase() === "nan" || text === "-999") {
    return { value: null, reason: "sentinel" };
  }
  return { value: text, reason: null };
}

/** Citation strings keep the source characters, including a trailing space. Blank and sentinels stay null. */
function parseSourceText(raw: unknown): ParsedText {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw !== "string") return { value: null, reason: "not_a_string" };
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null, reason: "empty" };
  if (trimmed.toUpperCase() === "MM" || trimmed.toLowerCase() === "nan" || trimmed === "-999") {
    return { value: null, reason: "sentinel" };
  }
  return { value: raw, reason: null };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function httpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export interface OverpassPoi {
  type: "node" | "way" | "relation";
  id: number;
  lat: number | null;
  lon: number | null;
  coordinateReason: string | null;
  name: string | null;
  nameReason: string | null;
  tag: string | null;
  openingHours: string | null;
  website: string | null;
  osmUrl: string;
}

export interface OverpassRead {
  available: boolean;
  reason: string | null;
  elements: OverpassPoi[] | null;
}

const OSM_TYPES = new Set(["node", "way", "relation"]);
const TAG_KEYS = ["amenity", "shop", "craft", "man_made", "historic", "tourism"] as const;

export function interpretOverpass(status: number, text: string): OverpassRead {
  const trimmed = text.trim();
  const head = trimmed.slice(0, 120).toLowerCase();
  if (
    head.startsWith("<!doctype") ||
    head.startsWith("<html") ||
    head.startsWith("<?xml") ||
    head.includes("<html")
  ) {
    return { available: false, reason: status === 200 ? "html_200" : "html_body", elements: null };
  }
  if (status !== 200) return { available: false, reason: `http_${status}`, elements: null };
  let body: unknown;
  try {
    body = JSON.parse(trimmed);
  } catch {
    return { available: false, reason: "not_json", elements: null };
  }
  const elements = record(body)?.["elements"];
  if (!Array.isArray(elements))
    return { available: false, reason: "missing_elements", elements: null };
  const pois: OverpassPoi[] = [];
  for (const item of elements) {
    const poi = parseOverpassElement(item);
    if (poi) pois.push(poi);
  }
  return { available: true, reason: null, elements: pois };
}

function parseOverpassElement(item: unknown): OverpassPoi | null {
  const row = record(item);
  if (!row) return null;
  const type = row["type"];
  const id = parsePublicNumber(row["id"]);
  if (
    typeof type !== "string" ||
    !OSM_TYPES.has(type) ||
    id.value == null ||
    !Number.isInteger(id.value)
  )
    return null;
  const tags = record(row["tags"]) ?? {};
  const center = record(row["center"]);
  const lat = parsePublicNumber(row["lat"] ?? center?.["lat"]);
  const lon = parsePublicNumber(row["lon"] ?? center?.["lon"]);
  const coordsOk =
    lat.value != null &&
    lon.value != null &&
    Math.abs(lat.value) <= 90 &&
    Math.abs(lon.value) <= 180;
  const name = parsePublicText(tags["name"]);
  let tag: string | null = null;
  for (const key of TAG_KEYS) {
    const value = parsePublicText(tags[key]);
    if (value.value) {
      tag = `${key}=${value.value}`;
      break;
    }
  }
  const opening = parsePublicText(tags["opening_hours"]);
  return {
    type: type as OverpassPoi["type"],
    id: id.value,
    lat: coordsOk ? lat.value : null,
    lon: coordsOk ? lon.value : null,
    coordinateReason: coordsOk ? null : (lat.reason ?? lon.reason ?? "missing_coordinates"),
    name: name.value,
    nameReason: name.reason,
    tag,
    openingHours: opening.value,
    website: httpUrl(tags["website"]),
    osmUrl: `https://www.openstreetmap.org/${type}/${id.value}`,
  };
}

export interface LithologyUnit {
  mapId: number | null;
  sourceId: string | null;
  name: string | null;
  nameReason: string | null;
  lith: string | null;
  lithReason: string | null;
  stratName: string | null;
  stratReason: string | null;
  citation: string | null;
  citationReason: string | null;
  scale: string | null;
}

export interface MacrostratRead {
  available: boolean;
  reason: string | null;
  units: LithologyUnit[];
}

/** Resolves source_id through success.refs. Empty lith and strat_name stay empty. */
export function parseMacrostrat(body: unknown): MacrostratRead {
  const success = record(record(body)?.["success"]);
  if (!success) return { available: false, reason: "missing_success", units: [] };
  const data = success["data"];
  if (!Array.isArray(data)) return { available: false, reason: "missing_data", units: [] };
  const refs = record(success["refs"]);
  const units = data.map((item) => parseLithologyUnit(item, refs));
  return { available: true, reason: null, units };
}

function parseLithologyUnit(item: unknown, refs: Record<string, unknown> | null): LithologyUnit {
  const row = record(item) ?? {};
  const mapId = parsePublicNumber(row["map_id"]);
  const source = parsePublicNumber(row["source_id"]);
  const sourceId = source.value == null ? null : String(source.value);
  const name = parsePublicText(row["name"]);
  const lith = parsePublicText(row["lith"]);
  const strat = parsePublicText(row["strat_name"]);
  const scale = parsePublicText(row["scale"]);
  let citation: ParsedText = { value: null, reason: sourceId ? "source_id_not_in_refs" : "empty" };
  if (sourceId && refs && Object.prototype.hasOwnProperty.call(refs, sourceId)) {
    citation = parseSourceText(refs[sourceId]);
    if (citation.reason === "not_a_string") citation = { value: null, reason: "ref_not_a_string" };
  }
  return {
    mapId: mapId.value != null && Number.isInteger(mapId.value) ? mapId.value : null,
    sourceId,
    name: name.value,
    nameReason: name.reason,
    lith: lith.value,
    lithReason: lith.reason,
    stratName: strat.value,
    stratReason: strat.reason,
    citation: citation.value,
    citationReason: citation.reason,
    scale: scale.value,
  };
}

export interface WikiHit {
  title: string;
  pageId: number;
  lat: number;
  lon: number;
  distM: number | null;
  distReason: string | null;
}

export function parseWikipediaGeoSearch(body: unknown): {
  available: boolean;
  reason: string | null;
  hits: WikiHit[];
} {
  const pages = record(record(body)?.["query"])?.["geosearch"];
  if (!Array.isArray(pages)) return { available: false, reason: "missing_geosearch", hits: [] };
  const hits: WikiHit[] = [];
  for (const item of pages) {
    const row = record(item);
    if (!row) continue;
    const title = parsePublicText(row["title"]);
    const pageId = parsePublicNumber(row["pageid"]);
    const lat = parsePublicNumber(row["lat"]);
    const lon = parsePublicNumber(row["lon"]);
    const dist = parsePublicNumber(row["dist"]);
    if (!title.value || pageId.value == null || lat.value == null || lon.value == null) continue;
    if (Math.abs(lat.value) > 90 || Math.abs(lon.value) > 180) continue;
    hits.push({
      title: title.value,
      pageId: pageId.value,
      lat: lat.value,
      lon: lon.value,
      distM: dist.value,
      distReason: dist.reason,
    });
  }
  return { available: true, reason: null, hits };
}

export interface WikiSummary {
  title: string;
  extract: string;
  pageUrl: string;
  lat: number | null;
  lon: number | null;
}

/** Keeps content_urls.desktop.page only. A summary without that link is dropped. */
export function parseWikipediaSummary(body: unknown): WikiSummary | null {
  const row = record(body);
  if (!row) return null;
  const title = parsePublicText(row["title"]);
  const extract = parsePublicText(row["extract"]);
  const desktop = record(record(row["content_urls"])?.["desktop"]);
  const pageUrl = httpUrl(desktop?.["page"]);
  if (!title.value || !extract.value || !pageUrl || !pageUrl.includes("wikipedia.org/wiki/"))
    return null;
  const coordinates = record(row["coordinates"]);
  const lat = parsePublicNumber(coordinates?.["lat"]);
  const lon = parsePublicNumber(coordinates?.["lon"]);
  return {
    title: title.value,
    extract: extract.value,
    pageUrl,
    lat: lat.value,
    lon: lon.value,
  };
}

export interface WikiItem {
  title: string;
  pageId: number;
  lat: number;
  lon: number;
  extract: string;
  pageUrl: string;
  distM: number | null;
}

/** Drops a geosearch hit that has no coordinates or no summary with a desktop page link. */
export function mergeWikipedia(
  hits: readonly WikiHit[],
  summaries: ReadonlyMap<string, WikiSummary | null>,
): WikiItem[] {
  const items: WikiItem[] = [];
  for (const hit of hits) {
    const summary = summaries.get(hit.title) ?? null;
    if (!summary) continue;
    const lat = hit.lat;
    const lon = hit.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    items.push({
      title: hit.title,
      pageId: hit.pageId,
      lat,
      lon,
      extract: summary.extract,
      pageUrl: summary.pageUrl,
      distM: hit.distM,
    });
  }
  return items;
}

export interface ObisTaxon {
  scientificName: string;
  taxonId: number | null;
  records: number | null;
  recordsReason: string | null;
  category: string | null;
  categoryReason: string | null;
}

export interface ObisChecklistRead {
  available: boolean;
  reason: string | null;
  total: number | null;
  results: ObisTaxon[];
}

export function parseObisChecklist(body: unknown, redlist: boolean): ObisChecklistRead {
  const row = record(body);
  if (!row || !Array.isArray(row["results"]))
    return { available: false, reason: "missing_results", total: null, results: [] };
  const total = parsePublicNumber(row["total"]);
  const results: ObisTaxon[] = [];
  for (const item of row["results"]) {
    const taxon = record(item);
    if (!taxon) continue;
    const name = parsePublicText(taxon["scientificName"]);
    if (!name.value) continue;
    const taxonId = parsePublicNumber(taxon["taxonID"]);
    const records = parsePublicNumber(taxon["records"]);
    const category = redlist ? parsePublicText(taxon["category"]) : { value: null, reason: null };
    results.push({
      scientificName: name.value,
      taxonId: taxonId.value != null && Number.isInteger(taxonId.value) ? taxonId.value : null,
      records: records.value,
      recordsReason: records.reason,
      category: category.value,
      categoryReason: redlist ? category.reason : null,
    });
  }
  return { available: true, reason: null, total: total.value, results };
}

export interface ObisOccurrence {
  id: string;
  scientificName: string;
  taxonId: number | null;
  category: string | null;
  categoryReason: string | null;
  license: string | null;
  licenseReason: string | null;
  lat: number | null;
  lon: number | null;
  datasetName: string | null;
}

export function parseObisOccurrences(body: unknown): {
  available: boolean;
  reason: string | null;
  total: number | null;
  results: ObisOccurrence[];
} {
  const row = record(body);
  if (!row || !Array.isArray(row["results"]))
    return { available: false, reason: "missing_results", total: null, results: [] };
  const total = parsePublicNumber(row["total"]);
  const results: ObisOccurrence[] = [];
  for (const item of row["results"]) {
    const rec = record(item);
    if (!rec) continue;
    const name = parsePublicText(rec["scientificName"]);
    const id = parsePublicText(rec["id"]);
    if (!name.value || !id.value) continue;
    const taxonId = parsePublicNumber(rec["aphiaID"] ?? rec["taxonID"]);
    const category = parsePublicText(rec["category"]);
    const license = parsePublicText(rec["license"]);
    const lat = parsePublicNumber(rec["decimalLatitude"]);
    const lon = parsePublicNumber(rec["decimalLongitude"]);
    const dataset = parsePublicText(rec["datasetName"]);
    const coordsOk =
      lat.value != null &&
      lon.value != null &&
      Math.abs(lat.value) <= 90 &&
      Math.abs(lon.value) <= 180;
    results.push({
      id: id.value,
      scientificName: name.value,
      taxonId: taxonId.value != null && Number.isInteger(taxonId.value) ? taxonId.value : null,
      category: category.value,
      categoryReason: category.reason,
      license: license.value,
      licenseReason: license.reason,
      lat: coordsOk ? lat.value : null,
      lon: coordsOk ? lon.value : null,
      datasetName: dataset.value,
    });
  }
  return { available: true, reason: null, total: total.value, results };
}

export interface PlantCount {
  taxonId: number;
  name: string;
  commonName: string | null;
  count: number | null;
  countReason: string | null;
  wikipediaUrl: string | null;
  iconicTaxon: string;
  photoLicense: string | null;
  photoLicenseReason: string | null;
  photoAttribution: string | null;
}

export function parseInaturalistSpeciesCounts(body: unknown): {
  available: boolean;
  reason: string | null;
  total: number | null;
  results: PlantCount[];
} {
  const row = record(body);
  if (!row || !Array.isArray(row["results"]))
    return { available: false, reason: "missing_results", total: null, results: [] };
  const total = parsePublicNumber(row["total_results"]);
  const results: PlantCount[] = [];
  for (const item of row["results"]) {
    const wrapper = record(item);
    const taxon = record(wrapper?.["taxon"]);
    if (!wrapper || !taxon) continue;
    if (taxon["iconic_taxon_name"] !== "Plantae") continue;
    const taxonId = parsePublicNumber(taxon["id"]);
    const name = parsePublicText(taxon["name"]);
    if (taxonId.value == null || !Number.isInteger(taxonId.value) || !name.value) continue;
    const common = parsePublicText(taxon["preferred_common_name"]);
    const count = parsePublicNumber(wrapper["count"]);
    const photo = record(taxon["default_photo"]);
    const license = parsePublicText(photo?.["license_code"]);
    const attribution = parsePublicText(photo?.["attribution"]);
    results.push({
      taxonId: taxonId.value,
      name: name.value,
      commonName: common.value,
      count: count.value,
      countReason: count.reason,
      wikipediaUrl: httpUrl(taxon["wikipedia_url"]),
      iconicTaxon: "Plantae",
      photoLicense: license.value,
      photoLicenseReason: photo ? license.reason : "no_photo",
      photoAttribution: attribution.value,
    });
  }
  return { available: true, reason: null, total: total.value, results };
}

export interface MpaRing {
  id: string;
  name: string | null;
  polygons: number[][][][];
}

export function mpaRingsFromCollection(body: unknown): MpaRing[] {
  const features = record(body)?.["features"];
  if (!Array.isArray(features)) return [];
  const rings: MpaRing[] = [];
  for (const feature of features) {
    const row = record(feature);
    const geometry = record(row?.["geometry"]);
    const properties = record(row?.["properties"]) ?? {};
    if (!geometry) continue;
    const idRaw = properties["site_id"] ?? properties["id"] ?? row?.["id"];
    const id = idRaw == null ? "" : String(idRaw);
    if (!id) continue;
    const name = parsePublicText(properties["name"]);
    const type = geometry["type"];
    const coordinates = geometry["coordinates"];
    const polygons =
      type === "Polygon"
        ? [asPolygon(coordinates)]
        : type === "MultiPolygon" && Array.isArray(coordinates)
          ? coordinates.map((polygon) => asPolygon(polygon))
          : [];
    const kept = polygons.filter((polygon) => polygon.length > 0);
    if (!kept.length) continue;
    rings.push({ id, name: name.value, polygons: kept });
  }
  return rings;
}

function asPolygon(value: unknown): number[][][] {
  if (!Array.isArray(value)) return [];
  const rings: number[][][] = [];
  for (const ring of value) {
    if (!Array.isArray(ring)) continue;
    const positions: number[][] = [];
    for (const position of ring) {
      if (!Array.isArray(position) || position.length < 2) continue;
      const lon = position[0];
      const lat = position[1];
      if (
        typeof lon !== "number" ||
        typeof lat !== "number" ||
        !Number.isFinite(lon) ||
        !Number.isFinite(lat)
      )
        continue;
      positions.push([lon, lat]);
    }
    if (positions.length >= 3) rings.push(positions);
  }
  return rings;
}

function ringContains(lon: number, lat: number, ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const current = ring[i];
    const previous = ring[j];
    if (!current || !previous) continue;
    const xi = current[0] ?? 0;
    const yi = current[1] ?? 0;
    const xj = previous[0] ?? 0;
    const yj = previous[1] ?? 0;
    const crosses = yi > lat !== yj > lat;
    if (!crosses) continue;
    const x = ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (lon < x) inside = !inside;
  }
  return inside;
}

export function pointInMpa(
  lat: number,
  lon: number,
  areas: readonly MpaRing[],
): { inside: boolean; id: string | null; name: string | null } {
  for (const area of areas) {
    for (const polygon of area.polygons) {
      const outer = polygon[0];
      if (!outer || !ringContains(lon, lat, outer)) continue;
      const inHole = polygon.slice(1).some((hole) => ringContains(lon, lat, hole));
      if (!inHole) return { inside: true, id: area.id, name: area.name };
    }
  }
  return { inside: false, id: null, name: null };
}

export interface TpFactInput {
  factId: string;
  moduleId?: string;
  value: number | string | null;
  unit?: string | null;
  kind: string;
  source?: { id?: string; url?: string | null } | null;
  caveatEn?: string | null;
  caveatFr?: string | null;
}

export interface Metronome {
  intervalS: number | null;
  reason: string | null;
  factId: string | null;
  sourceId: string | null;
  sourceUrl: string | null;
  openMeteo: boolean;
}

function isTpFact(fact: TpFactInput): boolean {
  if ((MEASURED_TP_FACT_IDS as readonly string[]).includes(fact.factId)) return true;
  if (fact.moduleId !== "m8") return false;
  return /(^|:)(tp|wave-period|wave_period|dominant-period)(-s)?$/i.test(fact.factId);
}

/** The metronome interval is the measured Tp, or it is absent. No default period. */
export function metronomeFromLedger(facts: readonly TpFactInput[]): Metronome {
  const matches = facts.filter(isTpFact);
  if (!matches.length) {
    return {
      intervalS: null,
      reason: "tp_not_in_ledger",
      factId: null,
      sourceId: null,
      sourceUrl: null,
      openMeteo: false,
    };
  }
  const ranked = [...matches].sort((a, b) => {
    const ai = MEASURED_TP_FACT_IDS.indexOf(a.factId as (typeof MEASURED_TP_FACT_IDS)[number]);
    const bi = MEASURED_TP_FACT_IDS.indexOf(b.factId as (typeof MEASURED_TP_FACT_IDS)[number]);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const fact = ranked[0];
  if (!fact) {
    return {
      intervalS: null,
      reason: "tp_not_in_ledger",
      factId: null,
      sourceId: null,
      sourceUrl: null,
      openMeteo: false,
    };
  }
  const sourceId = fact.source?.id ?? null;
  const sourceUrl = fact.source?.url ?? null;
  const openMeteo = /open-?meteo/i.test(`${fact.factId} ${sourceId ?? ""} ${sourceUrl ?? ""}`);
  if (fact.kind !== "measured") {
    return {
      intervalS: null,
      reason: "tp_not_measured",
      factId: fact.factId,
      sourceId,
      sourceUrl,
      openMeteo,
    };
  }
  const parsed = parsePublicNumber(fact.value);
  if (parsed.value == null || parsed.value <= 0) {
    return {
      intervalS: null,
      reason: parsed.reason ?? "tp_null",
      factId: fact.factId,
      sourceId,
      sourceUrl,
      openMeteo,
    };
  }
  if (fact.unit != null && fact.unit !== "s") {
    return {
      intervalS: null,
      reason: "tp_unit",
      factId: fact.factId,
      sourceId,
      sourceUrl,
      openMeteo,
    };
  }
  return {
    intervalS: parsed.value,
    reason: null,
    factId: fact.factId,
    sourceId,
    sourceUrl,
    openMeteo,
  };
}

export interface DisplayPoi {
  factId: string;
  name: string;
  distanceKm: number;
  lat: number;
  lon: number;
  osmUrl: string;
  tag: string | null;
  openingHours: string | null;
  website: string | null;
  family: OverpassFamily;
}

export function displayPois(
  lat: number,
  lon: number,
  family: OverpassFamily,
  elements: readonly OverpassPoi[] | null,
): DisplayPoi[] {
  if (!elements) return [];
  const rows: DisplayPoi[] = [];
  for (const element of elements) {
    if (element.lat == null || element.lon == null || !element.name) continue;
    rows.push({
      factId: `portcall:${family}:${element.type}:${element.id}`,
      name: element.name,
      distanceKm: haversineKm(lat, lon, element.lat, element.lon),
      lat: element.lat,
      lon: element.lon,
      osmUrl: element.osmUrl,
      tag: element.tag,
      openingHours: element.openingHours,
      website: element.website,
      family,
    });
  }
  rows.sort((a, b) => a.distanceKm - b.distanceKm || a.factId.localeCompare(b.factId));
  return rows;
}

export type FishingReason = "inside_mpa" | "checklist_only" | "mpa_unchecked";

export interface SpeciesFact {
  factId: string;
  scientificName: string;
  taxonId: number | null;
  category: string | null;
  records: number | null;
  license: string | null;
  licenseReason: string | null;
  sourceUrl: string;
  lat: number | null;
  lon: number | null;
  insideMpa: boolean | null;
  mpaId: string | null;
  mpaName: string | null;
  fishingSuggestion: null;
  fishingReason: FishingReason;
}

export function obisTaxonUrl(taxonId: number): string {
  return `https://obis.org/taxon/${taxonId}`;
}

export function buildSpeciesFacts(input: {
  anchorageLat: number;
  anchorageLon: number;
  redlist: readonly ObisTaxon[];
  occurrences: readonly ObisOccurrence[];
  areas: readonly MpaRing[];
  mpaUnavailable: boolean;
}): SpeciesFact[] {
  const byName = new Map<string, ObisTaxon>();
  for (const taxon of input.redlist) byName.set(taxon.scientificName, taxon);
  const anchorage = input.mpaUnavailable
    ? null
    : pointInMpa(input.anchorageLat, input.anchorageLon, input.areas);
  const facts: SpeciesFact[] = [];
  const seenOccurrence = new Set<string>();
  for (const occurrence of input.occurrences) {
    seenOccurrence.add(occurrence.scientificName);
    const checklist = byName.get(occurrence.scientificName);
    const point =
      occurrence.lat != null && occurrence.lon != null
        ? pointInMpa(occurrence.lat, occurrence.lon, input.areas)
        : null;
    const inside = input.mpaUnavailable ? null : Boolean(anchorage?.inside || point?.inside);
    const hit = point?.inside ? point : anchorage?.inside ? anchorage : null;
    facts.push({
      factId: `portcall:obis:${occurrence.taxonId ?? checklist?.taxonId ?? "na"}:${occurrence.id}`,
      scientificName: occurrence.scientificName,
      taxonId: occurrence.taxonId ?? checklist?.taxonId ?? null,
      category: occurrence.category ?? checklist?.category ?? null,
      records: checklist?.records ?? null,
      license: occurrence.license,
      licenseReason: occurrence.licenseReason,
      sourceUrl:
        (occurrence.taxonId ?? checklist?.taxonId) != null
          ? obisTaxonUrl((occurrence.taxonId ?? checklist?.taxonId) as number)
          : "https://api.obis.org/v3/occurrence",
      lat: occurrence.lat,
      lon: occurrence.lon,
      insideMpa: inside,
      mpaId: hit?.id ?? null,
      mpaName: hit?.name ?? null,
      fishingSuggestion: null,
      fishingReason: input.mpaUnavailable
        ? "mpa_unchecked"
        : inside
          ? "inside_mpa"
          : "checklist_only",
    });
  }
  for (const taxon of input.redlist) {
    if (seenOccurrence.has(taxon.scientificName)) continue;
    const inside = input.mpaUnavailable ? null : Boolean(anchorage?.inside);
    facts.push({
      factId: `portcall:obis-redlist:${taxon.taxonId ?? taxon.scientificName}`,
      scientificName: taxon.scientificName,
      taxonId: taxon.taxonId,
      category: taxon.category,
      records: taxon.records,
      license: null,
      licenseReason: "not_in_bounded_occurrence_page",
      sourceUrl:
        taxon.taxonId != null ? obisTaxonUrl(taxon.taxonId) : "https://api.obis.org/v3/checklist",
      lat: null,
      lon: null,
      insideMpa: inside,
      mpaId: anchorage?.inside ? anchorage.id : null,
      mpaName: anchorage?.inside ? anchorage.name : null,
      fishingSuggestion: null,
      fishingReason: input.mpaUnavailable
        ? "mpa_unchecked"
        : inside
          ? "inside_mpa"
          : "checklist_only",
    });
  }
  return facts;
}

export interface SightItem {
  factId: string;
  title: string;
  summary: string;
  lat: number;
  lon: number;
  distanceKm: number;
  url: string;
  source: "wikipedia" | "openstreetmap";
}

export function buildSights(
  lat: number,
  lon: number,
  wiki: readonly WikiItem[],
  pois: readonly DisplayPoi[],
): SightItem[] {
  const items: SightItem[] = [];
  for (const page of wiki) {
    if (!page.extract || !page.pageUrl) continue;
    items.push({
      factId: `portcall:wiki:${page.pageId}`,
      title: page.title,
      summary: page.extract,
      lat: page.lat,
      lon: page.lon,
      distanceKm:
        page.distM != null ? page.distM / 1000 : haversineKm(lat, lon, page.lat, page.lon),
      url: page.pageUrl,
      source: "wikipedia",
    });
  }
  for (const poi of pois) {
    items.push({
      factId: poi.factId,
      title: poi.name,
      summary: poi.name,
      lat: poi.lat,
      lon: poi.lon,
      distanceKm: poi.distanceKm,
      url: poi.osmUrl,
      source: "openstreetmap",
    });
  }
  items.sort((a, b) => a.distanceKm - b.distanceKm || a.factId.localeCompare(b.factId));
  return items;
}

export type PortCallKind = "measured" | "derived" | "absent";

export interface PortCallFact {
  factId: string;
  kind: PortCallKind;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  sourceUrl: string | null;
  license: string | null;
  caveatEn: string | null;
  caveatFr: string | null;
}

export function portCallFactToLedger(fact: PortCallFact): LedgerFact {
  const ledger: LedgerFact = {
    moduleId: "portcall",
    factId: fact.factId,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    value: fact.value,
    unit: fact.unit,
    kind:
      fact.kind === "measured" ? "measured" : fact.kind === "derived" ? "computed" : "unavailable",
    source: {
      id: "portcall",
      labelEn: "Port call sources",
      labelFr: "Sources de l’escale",
      ...(fact.sourceUrl ? { url: fact.sourceUrl } : {}),
    },
    caveatEn: fact.caveatEn,
    caveatFr: fact.caveatFr,
  };
  return ledger;
}

export interface PortCallModel {
  food: DisplayPoi[];
  spaPois: DisplayPoi[];
  plants: PlantCount[];
  lithology: LithologyUnit[];
  sights: SightItem[];
  species: SpeciesFact[];
  metronome: Metronome;
  facts: PortCallFact[];
}

export interface OverpassFamilyPayload {
  family: OverpassFamily;
  available: boolean;
  reason: string | null;
  elements: OverpassPoi[] | null;
}

export interface PortCallAssembleInput {
  lat: number;
  lon: number;
  families: readonly OverpassFamilyPayload[];
  lithology: readonly LithologyUnit[];
  wiki: readonly WikiItem[];
  plants: readonly PlantCount[];
  redlist: readonly ObisTaxon[];
  occurrences: readonly ObisOccurrence[];
  mpa: unknown;
  mpaUnavailable: boolean;
  tpFacts: readonly TpFactInput[];
  macrostratUrl: string | null;
}

export function assemblePortCall(input: PortCallAssembleInput): PortCallModel {
  const areas = input.mpaUnavailable ? [] : mpaRingsFromCollection(input.mpa);
  const foodFamilies: OverpassFamily[] = ["marketplace", "food-shop"];
  const spaFamilies: OverpassFamily[] = ["spa-shop", "soap-maker"];
  const sightFamilies: OverpassFamily[] = ["lighthouse", "historic", "tourism"];
  const pois = (families: readonly OverpassFamily[]) =>
    families.flatMap((family) => {
      const payload = input.families.find((item) => item.family === family);
      if (!payload?.available) return [];
      return displayPois(input.lat, input.lon, family, payload.elements);
    });
  const food = pois(foodFamilies);
  const spaPois = pois(spaFamilies);
  const sightPois = pois(sightFamilies);
  const sights = buildSights(input.lat, input.lon, input.wiki, sightPois);
  const species = buildSpeciesFacts({
    anchorageLat: input.lat,
    anchorageLon: input.lon,
    redlist: input.redlist,
    occurrences: input.occurrences,
    areas,
    mpaUnavailable: input.mpaUnavailable,
  });
  const metronome = metronomeFromLedger(input.tpFacts);
  const facts: PortCallFact[] = [];
  for (const poi of [...food, ...spaPois, ...sightPois]) {
    facts.push({
      factId: poi.factId,
      kind: "derived",
      labelEn: poi.name,
      labelFr: poi.name,
      value: poi.distanceKm,
      unit: "km",
      sourceUrl: poi.osmUrl,
      license: null,
      caveatEn:
        "Distance is the haversine on a sphere of radius 6371.0088 km from the place to the OpenStreetMap coordinate.",
      caveatFr:
        "La distance est l’haversine sur une sphère de rayon 6371,0088 km, du lieu à la coordonnée OpenStreetMap.",
    });
  }
  for (const unit of input.lithology) {
    facts.push({
      factId: `portcall:lith:${unit.mapId ?? unit.sourceId ?? "unknown"}`,
      kind: unit.name ? "measured" : "absent",
      labelEn: unit.name ?? "Lithology",
      labelFr: unit.name ?? "Lithologie",
      value: unit.lith,
      unit: null,
      sourceUrl: input.macrostratUrl,
      license: null,
      caveatEn: unit.citation,
      caveatFr: unit.citation,
    });
  }
  for (const plant of input.plants) {
    facts.push({
      factId: `portcall:plantae:${plant.taxonId}`,
      kind: plant.count == null ? "absent" : "measured",
      labelEn: plant.name,
      labelFr: plant.commonName ?? plant.name,
      value: plant.count,
      unit: "observations",
      sourceUrl: plant.wikipediaUrl ?? `https://www.inaturalist.org/taxa/${plant.taxonId}`,
      license: plant.photoLicense,
      caveatEn: plant.photoAttribution,
      caveatFr: plant.photoAttribution,
    });
  }
  for (const item of species) {
    facts.push({
      factId: item.factId,
      kind: "measured",
      labelEn: item.scientificName,
      labelFr: item.scientificName,
      value: item.category,
      unit: null,
      sourceUrl: item.sourceUrl,
      license: item.license,
      caveatEn: item.license ? `Licence: ${item.license}` : item.licenseReason,
      caveatFr: item.license ? `Licence : ${item.license}` : item.licenseReason,
    });
  }
  for (const sight of sights.filter((item) => item.source === "wikipedia")) {
    facts.push({
      factId: sight.factId,
      kind: "measured",
      labelEn: sight.title,
      labelFr: sight.title,
      value: sight.distanceKm,
      unit: "km",
      sourceUrl: sight.url,
      license: null,
      caveatEn: "Wikipedia GeoSearch distance when the source sent dist, otherwise the haversine.",
      caveatFr: "Distance GeoSearch Wikipédia lorsque la source a envoyé dist, sinon l’haversine.",
    });
  }
  facts.push({
    factId: "portcall:metronome:interval-s",
    kind: metronome.intervalS == null ? "absent" : "derived",
    labelEn: "Breathing metronome interval",
    labelFr: "Intervalle du métronome respiratoire",
    value: metronome.intervalS,
    unit: "s",
    sourceUrl: metronome.sourceUrl,
    license: null,
    caveatEn:
      metronome.intervalS == null
        ? metronome.reason
        : "The interval equals the measured wave period Tp. It is not medical advice and it is not a default.",
    caveatFr:
      metronome.intervalS == null
        ? metronome.reason
        : "L’intervalle est égal à la période de vague mesurée Tp. Ce n’est pas un avis médical et ce n’est pas une valeur par défaut.",
  });
  return {
    food,
    spaPois,
    plants: [...input.plants],
    lithology: [...input.lithology],
    sights,
    species,
    metronome,
    facts,
  };
}

function csvCell(value: number | string | null): string {
  if (value == null) return "";
  // Neutralise spreadsheet formulas in external text (e.g. OpenStreetMap names); numbers stay numeric.
  const text =
    typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildPortCallCsv(facts: readonly PortCallFact[]): string {
  const lines = ["fact_id,kind,label_en,value,unit,source_url,licence"];
  for (const fact of facts) {
    lines.push(
      [
        csvCell(fact.factId),
        csvCell(fact.kind),
        csvCell(fact.labelEn),
        csvCell(fact.value),
        csvCell(fact.unit),
        csvCell(fact.sourceUrl),
        csvCell(fact.license),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Generated script. A missing Tp is NaN. No default period is written. */
export function buildPortCallMatlab(tp: number | null): string {
  const finite = tp != null && Number.isFinite(tp) && tp > 0;
  const literal = finite ? String(tp) : "NaN";
  return `% port_call_export.m
% Breathing metronome interval equals measured Tp in seconds.
% NaN means the metronome is absent. No default period is substituted.
% Distance uses port_call_distance_km (sphere radius ${EARTH_RADIUS_KM} km).
Tp = ${literal};
interval_s = port_call_metronome(Tp);
if isnan(interval_s)
  fprintf('metronome_absent\\n');
else
  fprintf('interval_s %.6f\\n', interval_s);
end
`;
}
