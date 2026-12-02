// Browser-safe SciX / NASA ADS parsing and place keywords. No network access and no token.
import { PartnerError } from "./geo-seismic";

export const SCIX_KEYWORDS = { "pr-usvi": "Puerto Rico", nyc: "New York" } as const;
export const SCIX_ROWS = 5;
export const SCIX_TTL_SECONDS = 7 * 86400;
export const SCIX_SORT = "score desc";
const MARINE_TERMS = ["marine", "coastal", "ocean", "oceanography", "hydrology", "estuary", "tidal", "bathymetry", "shoreline", "harbor", "harbour", "sea level"];
const KEYWORD = /^[\p{L}\p{N} .,'()-]{2,60}$/u;
const BIBCODE = /^[0-9]{4}[A-Za-z0-9.&]{15}$/;

export interface SciXQuery {
  preset: "pr-usvi" | "nyc" | "world";
  keyword: string;
  searchUrl: string;
  key: string;
  lat?: number;
  lon?: number;
}
interface MarineRegion { phrases: string[]; latMin: number; latMax: number; lonMin: number; lonMax: number; names: RegExp }
const MARINE_REGIONS: MarineRegion[] = [
  { phrases: ["New York", "New York Harbor", "Hudson River"], latMin: 40.4, latMax: 41.0, lonMin: -74.3, lonMax: -73.6, names: /\b(?:new york|pier\s*25|hudson|manhattan)\b/i },
  { phrases: ["La Rochelle", "Bay of Biscay", "Golfe de Gascogne"], latMin: 45.9, latMax: 46.5, lonMin: -1.6, lonMax: -0.9, names: /\b(?:la rochelle|rochelle|charente|biscay|gascogne)\b/i },
  { phrases: ["San Juan", "Puerto Rico", "Caribbean Sea"], latMin: 17.8, latMax: 18.6, lonMin: -67.3, lonMax: -65.2, names: /\b(?:san juan|puerto rico|caribbean)\b/i },
];
function quotePhrase(value: string): string {
  return `"${value.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim()}"`;
}
function placeClause(phrase: string): string {
  const quoted = quotePhrase(phrase);
  return `(title:${quoted} OR abs:${quoted} OR keyword:${quoted})`;
}
function marineClause(): string {
  return `(${MARINE_TERMS.map((term) => (term.includes(" ") ? quotePhrase(term) : term)).join(" OR ")})`;
}
export function scixPlaceQuery(phrases: string[]): string {
  const unique = [...new Set(phrases.map((phrase) => phrase.trim()).filter((phrase) => phrase.length >= 2))];
  const places = unique.map(placeClause).join(" OR ");
  return `database:earthscience AND (${places}) AND ${marineClause()}`;
}
function marineRegionFor(keyword: string, lat?: number, lon?: number): MarineRegion | undefined {
  if (typeof lat === "number" && typeof lon === "number") {
    const byBox = MARINE_REGIONS.find((region) => lat >= region.latMin && lat <= region.latMax && lon >= region.lonMin && lon <= region.lonMax);
    if (byBox) return byBox;
  }
  return MARINE_REGIONS.find((region) => region.names.test(keyword));
}
/** Place-scoped Earth/marine queries. The second entry, when present, widens a small name to its coast and never drops the domain filter. */
export function buildScixAdsPlan(input: { keyword: string; lat?: number; lon?: number }): string[] {
  const keyword = input.keyword.trim();
  if (keyword.length < 2) return [];
  const primary = scixPlaceQuery([keyword]);
  const region = marineRegionFor(keyword, input.lat, input.lon);
  const plan = [primary];
  if (region) {
    const broader = scixPlaceQuery(region.phrases);
    if (broader !== primary) plan.push(broader);
  }
  return plan;
}
export function scixSearchUrl(keyword: string) {
  return `https://scixplorer.org/search?${new URLSearchParams({ q: keyword })}`;
}
export function scixAbsUrl(bibcode: string) {
  return `https://scixplorer.org/abs/${encodeURIComponent(bibcode)}`;
}
export function sanitizePlaceKeyword(name: string) {
  return name
    .replace(/[^\p{L}\p{N} .,'()-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}
export function normalizeSciXRequest(request: Request): SciXQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/scix")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const key of url.searchParams.keys())
    if (!["preset", "q", "lat", "lon"].includes(key))
      throw new PartnerError("INVALID_INPUT", 400, `Unknown parameter ${key}`);
  const preset = url.searchParams.get("preset");
  if (preset === "pr-usvi" || preset === "nyc") {
    if (url.searchParams.has("q") || url.searchParams.has("lat") || url.searchParams.has("lon"))
      throw new PartnerError("INVALID_INPUT", 400, "Preset searches take no q/lat/lon");
    const keyword = SCIX_KEYWORDS[preset];
    return { preset, keyword, searchUrl: scixSearchUrl(keyword), key: `scix:v2:${preset}` };
  }
  if (preset !== "world")
    throw new PartnerError("INVALID_INPUT", 400, "preset must be pr-usvi, nyc or world");
  const keyword = (url.searchParams.get("q") ?? "").trim();
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!KEYWORD.test(keyword))
    throw new PartnerError("INVALID_INPUT", 400, "q must be 2-60 plain characters");
  if (
    !url.searchParams.get("lat") ||
    !url.searchParams.get("lon") ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    throw new PartnerError("INVALID_INPUT", 400, "lat/lon required");
  const la = Math.round(lat * 4) / 4,
    lo = Math.round(lon * 4) / 4;
  return {
    preset: "world",
    keyword,
    lat,
    lon,
    searchUrl: scixSearchUrl(keyword),
    key: `scix:v2:world:${keyword.toLowerCase()}:${la},${lo}`,
  };
}

export interface SciXPaper {
  bibcode: string;
  title: string;
  authors: string[];
  year: number | null;
  doi: string | null;
  citation_count: number | null;
  url: string;
}
function textOf(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const text = raw.replace(/\s+/g, " ").trim();
  return text || null;
}
function yearOf(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const year =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d{4}$/.test(raw)
        ? Number(raw)
        : NaN;
  return Number.isInteger(year) && year >= 1600 && year <= 2200 ? year : null;
}
function doiOf(value: unknown): string | null {
  const text = textOf(value);
  if (!text) return null;
  const doi = text.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null;
}
function authorsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  const authors: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!name) continue;
    authors.push(name);
    if (authors.length === 30) break;
  }
  return authors;
}
function paperOf(doc: unknown): SciXPaper | null {
  if (!doc || typeof doc !== "object") return null;
  const row = doc as Record<string, unknown>;
  const bibcode = textOf(row["bibcode"]);
  const title = textOf(row["title"]);
  if (!bibcode || !BIBCODE.test(bibcode) || !title) return null;
  const citations = row["citation_count"];
  return {
    bibcode,
    title,
    authors: authorsOf(row["author"]),
    year: yearOf(row["year"]),
    doi: doiOf(row["doi"]),
    citation_count:
      typeof citations === "number" && Number.isFinite(citations) && citations >= 0
        ? Math.round(citations)
        : null,
    url: scixAbsUrl(bibcode),
  };
}
export function parseSciX(body: unknown): { numFound: number; papers: SciXPaper[] } {
  if (!body || typeof body !== "object")
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response");
  const response = (body as { response?: unknown }).response;
  if (!response || typeof response !== "object")
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response");
  const page = response as { numFound?: unknown; docs?: unknown };
  if (
    typeof page.numFound !== "number" ||
    !Number.isInteger(page.numFound) ||
    page.numFound < 0 ||
    !Array.isArray(page.docs)
  )
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response");
  const papers: SciXPaper[] = [];
  for (const doc of page.docs) {
    const paper = paperOf(doc);
    if (!paper) continue;
    papers.push(paper);
    if (papers.length === SCIX_ROWS) break;
  }
  if (page.numFound > 0 && papers.length === 0)
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response");
  return { numFound: page.numFound, papers };
}
