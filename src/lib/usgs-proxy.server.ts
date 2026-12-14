import { createCloudRelayStore } from "./relay-store.server";
import type { RelayStore, RelayEntry } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import { normalizeUsgsRequest, UsgsError } from "./usgs-policy";
import type { UsFeature } from "./usgs-water";
import { rememberUsgsSites, resolveUsgsSite, usgsDiscoveryCell } from "./usgs-site-guard.server";
const ORIGIN = "https://api.waterdata.usgs.gov";
const TIMEOUT = 4500;
const fields = [
  "id",
  "monitoring_location_id",
  "monitoring_location_name",
  "site_type_code",
  "parameter_code",
  "time",
  "value",
  "unit_of_measure",
  "approval_status",
  "qualifier",
  "time_series_id",
];
function projectFeature(value: unknown): UsFeature {
  if (
    !value ||
    typeof value !== "object" ||
    !("properties" in value) ||
    !value.properties ||
    typeof value.properties !== "object"
  )
    throw new UsgsError("PARSE_FAILURE", 502, "Invalid USGS feature");
  const p = value.properties as Record<string, unknown>,
    properties: Record<string, unknown> = {};
  for (const field of fields) {
    const v = p[field];
    if (
      v == null ||
      typeof v === "string" ||
      typeof v === "number" ||
      (field === "qualifier" && Array.isArray(v) && v.every((x) => typeof x === "string"))
    )
      properties[field] = v ?? null;
  }
  const f = value as { id?: unknown; geometry?: { coordinates?: unknown } };
  const c = f.geometry?.coordinates;
  return {
    id: typeof f.id === "string" ? f.id : "",
    properties,
    ...(Array.isArray(c) &&
    c.length >= 2 &&
    c.slice(0, 2).every((x) => typeof x === "number" && Number.isFinite(x))
      ? { geometry: { coordinates: c.slice(0, 2) } }
      : {}),
  };
}
export function createUsgsProxy(
  store: RelayStore,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(120, 60_000),
) {
  const pending = new Map<string, Promise<RelayEntry>>();
  return async (request: Request): Promise<Response> => {
    let existing: RelayEntry | undefined;
    try {
      const q = normalizeUsgsRequest(request),
        ttl = q.collection === "latest-continuous" ? 600 : 86400;
      const requestedSite = q.params.get("monitoring_location_id");
      if (requestedSite) {
        const approved = await resolveUsgsSite(
          store,
          requestedSite,
          usgsDiscoveryCell(q.bbox),
          now(),
        );
        if (!approved) {
          if (!budget.take(request, now()))
            throw new UsgsError("RATE_LIMIT", 429, "Request budget exceeded");
          throw new UsgsError(
            "SITE_NOT_ALLOWED",
            403,
            "USGS site was not discovered for this area",
          );
        }
        q.params.set("monitoring_location_id", approved);
      }
      try {
        existing = await store.get(q.key);
      } catch {
        throw new UsgsError("CACHE_UNAVAILABLE", 503, "USGS cache is unavailable");
      }
      const respond = (entry: RelayEntry, stale: boolean, hit: boolean, error?: UsgsError) =>
        Response.json(
          {
            ...JSON.parse(entry.text),
            cache: { scope: store.scope, hit, stale, ttlSeconds: ttl },
            ...(error ? { warning: { code: error.code, message: error.message } } : {}),
          },
          { headers: { "Cache-Control": "no-store", "X-USGS-Cache-Scope": store.scope } },
        );
      if (existing && existing.expires > now()) return respond(existing, false, true);
      if (!budget.take(request, now()))
        throw new UsgsError("RATE_LIMIT", 429, "Request budget exceeded");
      try {
        let job = pending.get(q.key);
        if (!job) {
          job = (async () => {
            const timeoutMs = q.collection === "monitoring-locations" ? 8_000 : TIMEOUT;
            const controller = new AbortController(),
              timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
              // Only server request execution reads the private optional key. It is never returned or logged.
              const key = process.env["USGS_API_KEY"];
              const headers = new Headers({
                Accept: "application/geo+json",
                "User-Agent":
                  "Blue-Intelligence/1.0 (read-only USGS water; lovable.blueintelligence.online)",
              });
              if (key) headers.set("X-Api-Key", key);
              const features: UsFeature[] = [];
              let partial = false;
              const [w, s, e, n] = q.bbox;
              const boxes =
                w <= e
                  ? [q.bbox]
                  : [
                      [w, s, 180, n],
                      [-180, s, e, n],
                    ];
              for (const box of boxes) {
                const params = new URLSearchParams(q.params);
                params.set("bbox", box.join(","));
                for (let page = 0; page < q.pages; page++) {
                  const response = await fetcher(
                    `${ORIGIN}/ogcapi/v0/collections/${q.collection}/items?${params}`,
                    { method: "GET", headers, redirect: "manual", signal: controller.signal },
                  );
                  if (response.status >= 300 && response.status < 400)
                    throw new UsgsError("UPSTREAM_REDIRECT", 502, "USGS redirect was not followed");
                  if (response.status === 401 || response.status === 403)
                    throw new UsgsError(
                      key ? "UPSTREAM_KEY_REJECTED" : "UPSTREAM_AUTH",
                      502,
                      key
                        ? "USGS rejected the configured API key"
                        : "USGS refused the keyless request",
                    );
                  if (!response.ok)
                    throw new UsgsError(
                      response.status === 429 ? "RATE_LIMIT" : "UPSTREAM_OUTAGE",
                      response.status === 429 ? 429 : 502,
                      response.status === 429 ? "USGS rate limit reached" : "USGS is unavailable",
                    );
                  let data: unknown;
                  try {
                    const text = await response.text();
                    if (key && text.includes(key)) throw new Error("unsafe response");
                    data = JSON.parse(text);
                  } catch {
                    throw new UsgsError("PARSE_FAILURE", 502, "Invalid USGS response");
                  }
                  if (
                    !data ||
                    typeof data !== "object" ||
                    ("error" in data && data.error) ||
                    !("type" in data) ||
                    data.type !== "FeatureCollection" ||
                    !("features" in data) ||
                    !Array.isArray(data.features) ||
                    data.features.length > Number(q.params.get("limit"))
                  )
                    throw new UsgsError("PARSE_FAILURE", 502, "Invalid USGS collection");
                  features.push(...data.features.map(projectFeature));
                  const links = "links" in data && Array.isArray(data.links) ? data.links : [];
                  const next = links.find((l) => l && typeof l === "object" && l.rel === "next");
                  if (!next) break;
                  if (page + 1 === q.pages) {
                    partial = true;
                    break;
                  }
                  // Never follow provider URLs. Extract a bounded cursor only from the fixed origin/collection.
                  let url: URL;
                  try {
                    url = new URL(String(next.href));
                  } catch {
                    throw new UsgsError("PARSE_FAILURE", 502, "Invalid pagination");
                  }
                  const cursor = url.searchParams.get("cursor");
                  if (
                    url.origin !== ORIGIN ||
                    !new RegExp(`^/ogcapi/v[01]/collections/${q.collection}/items$`).test(
                      url.pathname,
                    ) ||
                    !cursor ||
                    !/^[A-Za-z0-9_=-]{1,1024}$/.test(cursor)
                  )
                    throw new UsgsError("PARSE_FAILURE", 502, "Invalid pagination");
                  params.set("cursor", cursor);
                }
              }
              const body = {
                collection: q.collection,
                features,
                partial,
                fetchedAt: new Date(now()).toISOString(),
                attribution: "USGS Water Data",
                source: `${ORIGIN}/ogcapi/v0/collections/${q.collection}`,
              };
              if (q.collection === "monitoring-locations")
                await rememberUsgsSites(
                  store,
                  usgsDiscoveryCell(q.bbox),
                  features,
                  now() + ttl * 1000,
                );
              const entry: RelayEntry = {
                text: JSON.stringify(body),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + ttl * 1000,
              };
              try {
                await store.set(q.key, entry);
              } catch {
                throw new UsgsError("CACHE_UNAVAILABLE", 503, "USGS cache is unavailable");
              }
              return entry;
            } catch (error) {
              if (controller.signal.aborted)
                throw new UsgsError("TIMEOUT", 504, "USGS request timed out");
              throw error;
            } finally {
              clearTimeout(timer);
            }
          })().finally(() => pending.delete(q.key));
          pending.set(q.key, job);
        }
        return respond(await job, false, false);
      } catch (error) {
        const e =
          error instanceof UsgsError
            ? error
            : new UsgsError("UPSTREAM_OUTAGE", 502, "USGS is unavailable");
        if (existing && now() - existing.expires <= 7 * 86400000)
          return respond(existing, true, true, e);
        throw e;
      }
    } catch (error) {
      const e =
        error instanceof UsgsError
          ? error
          : new UsgsError("UPSTREAM_OUTAGE", 502, "USGS is unavailable");
      return Response.json(
        {
          error: {
            code: e.code,
            message: e.message,
            source: "USGS Water Data",
            retryable: e.status === 429 || e.status >= 500,
          },
        },
        {
          status: e.status,
          headers: { "Cache-Control": "no-store", ...(e.status === 405 ? { Allow: "GET" } : {}) },
        },
      );
    }
  };
}
const proxy = createUsgsProxy(createCloudRelayStore());
export const usgsProxy = (request: Request) => proxy(request);
