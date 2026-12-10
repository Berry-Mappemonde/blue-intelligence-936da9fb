// Browser-safe SciX / NASA ADS parsing and place keywords. No network access and no token.
import { PartnerError } from "./geo-seismic";
import { scixTitlePlain } from "./scix-title";

export const SCIX_KEYWORDS = { "pr-usvi": "Puerto Rico", nyc: "New York" } as const;
export const SCIX_ROWS = 20;
export const SCIX_PREVIEW = 5;
export const SCIX_TTL_SECONDS = 7 * 86400;
export const SCIX_SORTS = {
  relevance: "score desc",
  newest: "date desc",
  cited: "citation_count desc",
} as const;
export type SciXSort = keyof typeof SCIX_SORTS;
export const SCIX_SORT = SCIX_SORTS.relevance;
export const SCIX_THEMES = ["all", "ocean", "tides", "sediments", "biodiversity"] as const;
export type SciXTheme = (typeof SCIX_THEMES)[number];
export const SCIX_SCOPES = ["exact", "region"] as const;
export type SciXScope = (typeof SCIX_SCOPES)[number];
/** `auto` keeps the exact query, then widens to the coast only when that query is empty. */
export type SciXScopeMode = SciXScope | "auto";
const MARINE_TERMS = [
  "marine",
  "coastal",
  "ocean",
  "oceanography",
  "hydrology",
  "estuary",
  "tidal",
  "bathymetry",
  "shoreline",
  "harbor",
  "harbour",
  "sea level",
];
const THEME_CLAUSES: Record<Exclude<SciXTheme, "all">, string> = {
  ocean: '(ocean OR marine OR "sea surface" OR climate OR coastal)',
  tides: '(tide OR tidal OR "storm surge" OR hurricane OR wave)',
  sediments: '(sediment OR pollution OR contaminant OR "water quality" OR microplastic)',
  biodiversity: '(biodiversity OR "marine protected" OR habitat OR ecosystem OR fisheries)',
};
const KEYWORD = /^[\p{L}\p{N} .,'()-]{2,60}$/u;
const BIBCODE = /^[0-9]{4}[A-Za-z0-9.&]{15}$/;
const SCIX_PARAMS = ["preset", "q", "lat", "lon", "sort", "theme", "scope", "keyword"];

export interface SciXQuery {
  preset: "pr-usvi" | "nyc" | "world";
  keyword: string;
  userKeyword: string | null;
  scope: SciXScopeMode;
  theme: SciXTheme;
  sort: SciXSort;
  searchUrl: string;
  key: string;
  lat?: number;
  lon?: number;
}
interface MarineRegion {
  phrases: string[];
  latMin: number;
  latMax: number;
  lonMin: number;
  lonMax: number;
  names: RegExp;
}
const MARINE_REGIONS: MarineRegion[] = [
  {
    phrases: ["New York", "New York Harbor", "Hudson River"],
    latMin: 40.4,
    latMax: 41.0,
    lonMin: -74.3,
    lonMax: -73.6,
    names: /\b(?:new york|pier\s*25|hudson|manhattan)\b/i,
  },
  {
    phrases: ["La Rochelle", "Bay of Biscay", "Golfe de Gascogne"],
    latMin: 45.9,
    latMax: 46.5,
    lonMin: -1.6,
    lonMax: -0.9,
    names: /\b(?:la rochelle|rochelle|charente|biscay|gascogne)\b/i,
  },
  {
    phrases: ["San Juan", "Puerto Rico", "Caribbean Sea"],
    latMin: 17.8,
    latMax: 18.6,
    lonMin: -67.3,
    lonMax: -65.2,
    names: /\b(?:san juan|puerto rico|caribbean)\b/i,
  },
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
export function scixPlaceQuery(
  phrases: string[],
  extra?: { userKeyword?: string | null; theme?: SciXTheme },
): string {
  const unique = [
    ...new Set(phrases.map((phrase) => phrase.trim()).filter((phrase) => phrase.length >= 2)),
  ];
  const places = unique.map(placeClause).join(" OR ");
  const parts = [`database:earthscience AND (${places}) AND ${marineClause()}`];
  const theme = extra?.theme ?? "all";
  if (theme !== "all") parts.push(THEME_CLAUSES[theme]);
  if (extra?.userKeyword) parts.push(placeClause(extra.userKeyword));
  return parts.join(" AND ");
}
function marineRegionFor(keyword: string, lat?: number, lon?: number): MarineRegion | undefined {
  if (typeof lat === "number" && typeof lon === "number") {
    const byBox = MARINE_REGIONS.find(
      (region) =>
        lat >= region.latMin &&
        lat <= region.latMax &&
        lon >= region.lonMin &&
        lon <= region.lonMax,
    );
    if (byBox) return byBox;
  }
  return MARINE_REGIONS.find((region) => region.names.test(keyword));
}
/** Place-scoped Earth/marine queries. `auto` widens an empty exact name to its coast and never drops the domain filter. */
export function buildScixAdsPlan(input: {
  keyword: string;
  lat?: number;
  lon?: number;
  scope?: SciXScopeMode;
  theme?: SciXTheme;
  userKeyword?: string | null;
}): string[] {
  const keyword = input.keyword.trim();
  if (keyword.length < 2) return [];
  const extra = { theme: input.theme ?? ("all" as const), userKeyword: input.userKeyword ?? null };
  const primary = scixPlaceQuery([keyword], extra);
  const region = marineRegionFor(keyword, input.lat, input.lon);
  const broader = region ? scixPlaceQuery(region.phrases, extra) : null;
  const widened = broader && broader !== primary ? broader : null;
  const scope = input.scope ?? "auto";
  if (scope === "exact") return [primary];
  if (scope === "region") return [widened ?? primary];
  const plan = [primary];
  if (widened) plan.push(widened);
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
function choice<T extends string>(
  value: string | null,
  allowed: readonly T[],
  fallback: T,
  label: string,
): T {
  if (value == null || value.trim() === "") return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new PartnerError("INVALID_INPUT", 400, `${label} is not supported`);
}
function optionalKeyword(value: string | null): string | null {
  if (value == null) return null;
  const text = value.trim();
  if (!text) return null;
  if (!KEYWORD.test(text))
    throw new PartnerError("INVALID_INPUT", 400, "keyword must be 2-60 plain characters");
  return text;
}
function finishSciX(query: Omit<SciXQuery, "searchUrl" | "key">): SciXQuery {
  const plan = buildScixAdsPlan(query);
  const where =
    query.preset === "world" && typeof query.lat === "number" && typeof query.lon === "number"
      ? `:${Math.round(query.lat * 4) / 4},${Math.round(query.lon * 4) / 4}`
      : "";
  return {
    ...query,
    searchUrl: scixSearchUrl(plan[0] ?? query.keyword),
    key: `scix:v3:${query.preset}:${query.scope}:${query.theme}:${query.sort}:${query.keyword.toLowerCase()}:${(query.userKeyword ?? "").toLowerCase()}${where}`,
  };
}
export function normalizeSciXRequest(request: Request): SciXQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/scix")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const key of url.searchParams.keys())
    if (!SCIX_PARAMS.includes(key))
      throw new PartnerError("INVALID_INPUT", 400, `Unknown parameter ${key}`);
  const sort = choice(
    url.searchParams.get("sort"),
    ["relevance", "newest", "cited"] as const,
    "relevance",
    "sort",
  );
  const theme = choice(url.searchParams.get("theme"), SCIX_THEMES, "all", "theme");
  const scope = choice(
    url.searchParams.get("scope"),
    ["exact", "region", "auto"] as const,
    "auto",
    "scope",
  );
  const userKeyword = optionalKeyword(url.searchParams.get("keyword"));
  const preset = url.searchParams.get("preset");
  if (preset === "pr-usvi" || preset === "nyc") {
    if (url.searchParams.has("q") || url.searchParams.has("lat") || url.searchParams.has("lon"))
      throw new PartnerError("INVALID_INPUT", 400, "Preset searches take no q/lat/lon");
    return finishSciX({
      preset,
      keyword: SCIX_KEYWORDS[preset],
      userKeyword,
      scope,
      theme,
      sort,
    });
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
  return finishSciX({ preset: "world", keyword, userKeyword, scope, theme, sort, lat, lon });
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

export function scixUserKeyword(value: string): string | null {
  const text = sanitizePlaceKeyword(value);
  return KEYWORD.test(text) ? text : null;
}

/** Same-origin panel request. `q` stays the place; `keyword` is the optional submitted term. */
export function scixBrowserPath(input: {
  placeName: string;
  lat: number;
  lon: number;
  scope: SciXScope;
  theme: SciXTheme;
  sort: SciXSort;
  userKeyword?: string;
}): string {
  const name = sanitizePlaceKeyword(input.placeName);
  const params = new URLSearchParams({
    preset: "world",
    q: name.length >= 2 ? name : "coast",
    lat: String(input.lat),
    lon: String(input.lon),
    scope: input.scope,
    theme: input.theme,
    sort: input.sort,
  });
  if (input.userKeyword) params.set("keyword", input.userKeyword);
  return `/api/scix?${params}`;
}

export function filterSciXPapers<
  T extends Pick<SciXPaper, "title" | "authors" | "bibcode" | "year">,
>(papers: T[], raw: string): T[] {
  const needle = raw.trim().toLowerCase();
  if (!needle) return papers;
  return papers.filter((paper) => {
    const haystack = [
      paper.title,
      paper.bibcode,
      paper.year == null ? "" : String(paper.year),
      ...paper.authors,
    ]
      .join("\n")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function sortSciXPapersByTitle<T extends Pick<SciXPaper, "title">>(papers: T[]): T[] {
  return [...papers].sort((a, b) =>
    scixTitlePlain(a.title).localeCompare(scixTitlePlain(b.title), "en", {
      sensitivity: "base",
      numeric: true,
    }),
  );
}

export function formatSciXCitation(
  paper: Pick<SciXPaper, "authors" | "year" | "title" | "doi" | "bibcode">,
): string {
  const authors = paper.authors.length ? paper.authors.join(", ") : "";
  const year = paper.year == null ? "" : String(paper.year);
  const who = [authors, year && `(${year})`].filter(Boolean).join(" ");
  const locator = paper.doi ? `https://doi.org/${paper.doi}` : paper.bibcode;
  return [who && `${who}.`, `${scixTitlePlain(paper.title)}.`, locator].filter(Boolean).join(" ");
}
