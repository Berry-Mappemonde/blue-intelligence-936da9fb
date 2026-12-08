import { WATER_PARAMETERS } from "./usgs-water";
import type { Bbox } from "./places";
export const USGS_COLLECTIONS = [
  "latest-continuous",
  "monitoring-locations",
  "time-series-metadata",
] as const;
export class UsgsError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function validateWaterBbox(value: string): Bbox {
  const v = value.split(",").map(Number);
  const [w, s, e, n] = v;
  if (
    v.length !== 4 ||
    value.split(",").some((x) => !x.trim()) ||
    v.some((x) => !Number.isFinite(x)) ||
    w == null ||
    s == null ||
    e == null ||
    n == null ||
    Math.abs(w) > 180 ||
    Math.abs(e) > 180 ||
    Math.abs(s) > 90 ||
    Math.abs(n) > 90 ||
    s >= n ||
    n - s > 1 ||
    (w <= e ? e - w : 360 - w + e) > 1 ||
    w === e
  )
    throw new UsgsError("INVALID_INPUT", 400, "Invalid bounding box (maximum 1°)");
  return [w, s, e, n];
}
export const USGS_SITE_FILTER_ALLOWED = "USGS-01376562";
export function normalizeUsgsRequest(request: Request) {
  if (request.method !== "GET")
    throw new UsgsError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const u = new URL(request.url);
  if (u.pathname !== "/api/usgs-proxy")
    throw new UsgsError("PATH_NOT_ALLOWED", 404, "Unknown USGS route");
  const allowed = [
    "collection",
    "bbox",
    "parameter_code",
    "limit",
    "pages",
    "monitoring_location_id",
  ];
  for (const key of u.searchParams.keys())
    if (!allowed.includes(key) || u.searchParams.getAll(key).length !== 1)
      throw new UsgsError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
  const collection = u.searchParams.get("collection") ?? "latest-continuous";
  if (!USGS_COLLECTIONS.some((c) => c === collection))
    throw new UsgsError("INVALID_INPUT", 400, "Unknown collection");
  const bbox = validateWaterBbox(u.searchParams.get("bbox") ?? "");
  const parameters = u.searchParams.get("parameter_code");
  if (parameters && parameters.split(",").some((c) => !WATER_PARAMETERS.some((p) => p === c)))
    throw new UsgsError("INVALID_INPUT", 400, "Unknown water parameter");
  const limit = Number(u.searchParams.get("limit") ?? 100),
    pages = Number(u.searchParams.get("pages") ?? 2);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 3
  )
    throw new UsgsError("INVALID_INPUT", 400, "Invalid pagination limits");
  const site = u.searchParams.get("monitoring_location_id");
  if (site && (!/^USGS-\d{1,20}$/.test(site) || collection === "monitoring-locations"))
    throw new UsgsError("INVALID_INPUT", 400, "Invalid monitoring location filter");
  // Server-chosen allowlist: the only site filter the app uses is the FloodNet tide-gauge bridge.
  if (site && site !== USGS_SITE_FILTER_ALLOWED)
    throw new UsgsError(
      "SITE_NOT_ALLOWED",
      403,
      "USGS site filter is not relayed by Blue Intelligence",
    );
  const params = new URLSearchParams({ bbox: bbox.join(","), limit: String(limit) });
  if (collection === "monitoring-locations") {
    params.set("filter", "site_type_code IN ('ES','OC','OC-CO','ST-TS','ST','LK')");
    params.set("filter-lang", "cql2-text");
  }
  if (parameters && collection !== "monitoring-locations")
    params.set("parameter_code", [...new Set(parameters.split(","))].sort().join(","));
  if (site) params.set("monitoring_location_id", site);
  return {
    collection,
    bbox,
    params,
    pages,
    key: `usgs:v2:${collection}:${params.toString()}:pages=${pages}`,
  };
}
