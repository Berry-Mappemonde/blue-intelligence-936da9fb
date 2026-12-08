// Shared GET, timeout and cache for the Port Call relays. Client URLs are rejected by each relay
// before this helper is asked to fetch a server-built https URL.
import { PartnerError } from "./geo-seismic";
import { PORT_CALL_USER_AGENT, roundPortCallDegree } from "./bi-relay-policy";
import type { RelayEntry, RelayStore } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import type { Fetcher } from "./partner-relay.server";

const STALE_WINDOW_MS = 7 * 86_400_000;

export interface UpstreamBody {
  status: number;
  text: string;
}

/** Single bounded retry for transient 5xx errors on idempotent GET calls. */
const PORT_CALL_RETRY_5XX = true;
const PORT_CALL_RETRY_DELAY_MS = 250;

async function portCallGetOnce(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal,
  maxBytes: number,
): Promise<UpstreamBody> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new PartnerError("PATH_NOT_ALLOWED", 403, "Upstream URL is not allowlisted");
  }
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "GET",
      redirect: "manual",
      signal,
      headers: {
        Accept: "application/json, text/html;q=0.1",
        "User-Agent": PORT_CALL_USER_AGENT,
      },
    });
  } catch (error) {
    if (signal.aborted) throw new PartnerError("TIMEOUT", 504, "Upstream request timed out");
    if (error instanceof PartnerError) throw error;
    throw new PartnerError("UPSTREAM_OUTAGE", 502, "Upstream request failed");
  }
  if (response.status >= 300 && response.status < 400) {
    throw new PartnerError("UPSTREAM_REDIRECT", 502, "Upstream redirect was not followed");
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes)
    throw new PartnerError("PARSE_FAILURE", 502, "Upstream response too large");
  const text = await response.text();
  if (text.length > maxBytes)
    throw new PartnerError("PARSE_FAILURE", 502, "Upstream response too large");
  return { status: response.status, text };
}

export async function portCallGet(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal,
  maxBytes: number,
): Promise<UpstreamBody> {
  const first = await portCallGetOnce(fetcher, url, signal, maxBytes);
  if (!PORT_CALL_RETRY_5XX || first.status < 500 || first.status > 599) return first;
  if (signal.aborted) throw new PartnerError("TIMEOUT", 504, "Upstream request timed out");
  await new Promise((resolve) => setTimeout(resolve, PORT_CALL_RETRY_DELAY_MS));
  if (signal.aborted) throw new PartnerError("TIMEOUT", 504, "Upstream request timed out");
  return portCallGetOnce(fetcher, url, signal, maxBytes);
}

export interface PortCallRelayConfig<Q extends { key: string }> {
  source: string;
  timeoutMs: number;
  ttlSeconds: number;
  normalize: (request: Request) => Q;
  run: (query: Q, fetcher: Fetcher, signal: AbortSignal) => Promise<Record<string, unknown>>;
  cacheable: (body: Record<string, unknown>) => boolean;
}

export function createPortCallRelay<Q extends { key: string }>(
  config: PortCallRelayConfig<Q>,
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(60, 60_000),
) {
  const pending = new Map<string, Promise<RelayEntry>>();
  return async (request: Request): Promise<Response> => {
    let existing: RelayEntry | undefined;
    try {
      const query = config.normalize(request);
      const ttl = config.ttlSeconds;
      const respond = (entry: RelayEntry, hit: boolean, stale: boolean, error?: PartnerError) =>
        Response.json(
          {
            ...(JSON.parse(entry.text) as Record<string, unknown>),
            cache: {
              scope: store.scope,
              hit,
              stale,
              ttlSeconds: ttl,
              expiresAt: new Date(entry.expires).toISOString(),
            },
            ...(error ? { warning: { code: error.code, message: error.message } } : {}),
          },
          {
            headers: {
              "Cache-Control": "no-store",
              "X-Relay-Cache-Scope": store.scope,
              "X-BI-Timeout-Ms": String(config.timeoutMs),
            },
          },
        );
      try {
        existing = await store.get(query.key);
      } catch {
        throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
      }
      if (existing && existing.expires > now()) return respond(existing, true, false);
      if (!budget.take(request, now()))
        throw new PartnerError("RATE_LIMIT", 429, "Request budget exceeded");
      try {
        let job = pending.get(query.key);
        if (!job) {
          job = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), config.timeoutMs);
            try {
              const body = await config.run(query, fetcher, controller.signal);
              const entry: RelayEntry = {
                text: JSON.stringify({ ...body, fetchedAt: new Date(now()).toISOString() }),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + ttl * 1000,
              };
              if (config.cacheable(body)) {
                try {
                  await store.set(query.key, entry);
                } catch {
                  throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
                }
              }
              return entry;
            } catch (error) {
              if (controller.signal.aborted)
                throw new PartnerError("TIMEOUT", 504, `${config.source} request timed out`);
              if (error instanceof PartnerError) throw error;
              throw new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
            } finally {
              clearTimeout(timer);
            }
          })().finally(() => pending.delete(query.key));
          pending.set(query.key, job);
        }
        return respond(await job, false, false);
      } catch (error) {
        const failure =
          error instanceof PartnerError
            ? error
            : new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
        if (
          existing &&
          failure.code !== "CACHE_UNAVAILABLE" &&
          now() - existing.expires <= STALE_WINDOW_MS
        ) {
          return respond(existing, true, true, failure);
        }
        throw failure;
      }
    } catch (error) {
      const failure =
        error instanceof PartnerError
          ? error
          : new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
      return Response.json(
        {
          error: {
            code: failure.code,
            message: failure.message,
            source: config.source,
            retryable: failure.status === 429 || failure.status >= 500,
          },
        },
        {
          status: failure.status,
          headers: {
            "Cache-Control": "no-store",
            ...(failure.status === 405 ? { Allow: "GET" } : {}),
          },
        },
      );
    }
  };
}

export function rejectExtraParams(url: URL, allowed: readonly string[]): void {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
    }
  }
}

export interface PortCallPoint {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
}

export function readPortCallPoint(
  request: Request,
  pathname: string,
  allowed: readonly string[],
): PortCallPoint {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== pathname) throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  rejectExtraParams(url, allowed);
  const latRaw = url.searchParams.get("lat");
  const lonRaw = url.searchParams.get("lon");
  if (
    latRaw == null ||
    lonRaw == null ||
    !/^-?\d{1,3}(\.\d+)?$/.test(latRaw) ||
    !/^-?\d{1,3}(\.\d+)?$/.test(lonRaw)
  ) {
    throw new PartnerError("INVALID_INPUT", 400, "lat and lon are required decimal degrees");
  }
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new PartnerError("INVALID_INPUT", 400, "Coordinates out of range");
  }
  return {
    requested: { lat, lon },
    sampled: { lat: roundPortCallDegree(lat), lon: roundPortCallDegree(lon) },
  };
}
