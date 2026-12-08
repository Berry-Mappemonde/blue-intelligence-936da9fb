// Browser-safe HydroShare parsing, coverage filter and query plan. No network access.
import { PartnerError } from "./geo-seismic";
import { PRESETS, type Bbox } from "./places";

export const HS_ORIGIN = "https://www.hydroshare.org";
export const HS_PAGE_SIZE = 50,
  HS_MAX_PAGES = 3,
  HS_MAX_ITEMS = 10,
  HS_TTL_SECONDS = 86400;
export const HS_KEYWORDS: Record<"pr-usvi" | "nyc", string[]> = {
  "pr-usvi": ["Puerto Rico", "Virgin Islands"],
  nyc: ["New York", "Jamaica Bay", "Staten Island"],
};

export interface HsQuery {
  preset: "pr-usvi" | "nyc" | "world";
  keywords: string[];
  bbox: Bbox;
  key: string;
}
const KW = /^[\p{L}\p{N} .,'()-]{2,60}$/u;
export function normalizeHydroShareRequest(request: Request): HsQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const u = new URL(request.url);
  if (u.pathname !== "/api/hydroshare")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const k of u.searchParams.keys())
    if (!["preset", "q", "lat", "lon"].includes(k))
      throw new PartnerError("INVALID_INPUT", 400, `Unknown parameter ${k}`);
  const preset = u.searchParams.get("preset");
  if (preset === "pr-usvi" || preset === "nyc") {
    if (u.searchParams.has("q") || u.searchParams.has("lat") || u.searchParams.has("lon"))
      throw new PartnerError("INVALID_INPUT", 400, "Preset searches take no q/lat/lon");
    return {
      preset,
      keywords: HS_KEYWORDS[preset],
      bbox: PRESETS[preset].bbox,
      key: `hydroshare:v1:${preset}`,
    };
  }
  if (preset !== "world")
    throw new PartnerError("INVALID_INPUT", 400, "preset must be pr-usvi, nyc or world");
  const q = (u.searchParams.get("q") ?? "").trim(),
    lat = Number(u.searchParams.get("lat")),
    lon = Number(u.searchParams.get("lon"));
  if (!KW.test(q)) throw new PartnerError("INVALID_INPUT", 400, "q must be 2-60 plain characters");
  if (
    !u.searchParams.get("lat") ||
    !u.searchParams.get("lon") ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    throw new PartnerError("INVALID_INPUT", 400, "lat/lon required");
  const la = Math.round(lat * 4) / 4,
    lo = Math.round(lon * 4) / 4;
  const bbox: Bbox = [lo - 1, la - 1, lo + 1, la + 1];
  return {
    preset: "world",
    keywords: [q],
    bbox,
    key: `hydroshare:v1:world:${q.toLowerCase()}:${la},${lo}`,
  };
}
export const hsPageUrl = (keyword: string, page: number) =>
  `${HS_ORIGIN}/hsapi/resource/?${new URLSearchParams({ full_text_search: keyword, count: String(HS_PAGE_SIZE), page: String(page) })}`;
export const hsSearchUrl = (keyword: string) =>
  `${HS_ORIGIN}/search/?${new URLSearchParams({ q: keyword })}`;

export interface HsItem {
  id: string;
  title: string;
  authors: string[];
  date: string | null;
  doi: string | null;
  url: string;
  match: "coverage" | "regional";
  coverage: string | null;
}
const ID = /^[0-9a-f]{32}$/;
const n = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v)
    ? v
    : typeof v === "string" && v.trim() && Number.isFinite(Number(v))
      ? Number(v)
      : null;
/** 'in' = a box/point overlaps the bbox, 'out' = has spatial coverage elsewhere, 'none' = no spatial coverage. */
export function coverageMatch(
  coverages: unknown,
  [w, s, e, nb]: Bbox,
): { kind: "in" | "out" | "none"; label: string | null } {
  let spatial = false;
  for (const c of Array.isArray(coverages) ? coverages : []) {
    const v = c?.value ?? {};
    if (c?.type === "box") {
      const N = n(v.northlimit),
        S = n(v.southlimit),
        E = n(v.eastlimit),
        W = n(v.westlimit);
      if (N == null || S == null || E == null || W == null) continue;
      spatial = true;
      if (S <= nb && N >= s && W <= e && E >= w)
        return {
          kind: "in",
          label: `box ${S.toFixed(3)},${W.toFixed(3)} → ${N.toFixed(3)},${E.toFixed(3)}`,
        };
    } else if (c?.type === "point") {
      const la = n(v.north),
        lo = n(v.east);
      if (la == null || lo == null) continue;
      spatial = true;
      if (la >= s && la <= nb && lo >= w && lo <= e)
        return { kind: "in", label: `point ${la.toFixed(4)},${lo.toFixed(4)}` };
    }
  }
  return { kind: spatial ? "out" : "none", label: null };
}
export function parseHydroSharePage(body: unknown) {
  if (!body || typeof body !== "object" || !Array.isArray((body as { results?: unknown }).results))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid HydroShare response");
  const b = body as { count?: unknown; next?: unknown; results: Record<string, unknown>[] };
  return {
    count: n(b.count) ?? 0,
    hasNext: typeof b.next === "string" && b.next.length > 0,
    results: b.results,
  };
}
export function selectResources(results: Record<string, unknown>[], bbox: Bbox) {
  const seen = new Set<string>(),
    coverage: HsItem[] = [],
    regional: HsItem[] = [];
  let outside = 0;
  for (const r of results) {
    const id = String(r["resource_id"] ?? "");
    if (!ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const m = coverageMatch(r["coverages"], bbox);
    if (m.kind === "out") {
      outside++;
      continue;
    }
    const doi =
      typeof r["doi"] === "string" && r["doi"]
        ? String(r["doi"]).replace(/^https?:\/\/doi\.org\//, "")
        : r["published"] === true
          ? `10.4211/hs.${id}`
          : null;
    const authors = Array.isArray(r["authors"])
      ? (r["authors"] as unknown[]).filter((a): a is string => typeof a === "string")
      : typeof r["creator"] === "string"
        ? [r["creator"] as string]
        : [];
    const item: HsItem = {
      id,
      title: String(r["resource_title"] ?? id),
      authors,
      date:
        typeof r["date_created"] === "string" ? (r["date_created"] as string).slice(0, 10) : null,
      doi,
      url: `${HS_ORIGIN}/resource/${id}/`,
      match: m.kind === "in" ? "coverage" : "regional",
      coverage: m.label,
    };
    (m.kind === "in" ? coverage : regional).push(item);
  }
  const byDate = (a: HsItem, b: HsItem) =>
    (b.date ?? "").localeCompare(a.date ?? "") || a.id.localeCompare(b.id);
  coverage.sort(byDate);
  regional.sort(byDate);
  const items = coverage.slice(0, HS_MAX_ITEMS),
    rest = regional.slice(0, HS_MAX_ITEMS - items.length);
  return {
    coverageTotal: coverage.length,
    regionalTotal: regional.length,
    outsideTotal: outside,
    items,
    regional: rest,
  };
}
