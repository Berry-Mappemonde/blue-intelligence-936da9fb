import { createCloudRelayStore } from "./relay-store.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";

export const PARTNER_UA =
  "Blue-Intelligence/1.0 (read-only partner relay; lovable.blueintelligence.online)";
const STALE_WINDOW_MS = 7 * 86400000;
/** Wait before the single retry of an upstream 5xx. The retry uses the caller's signal, so it never outlives the relay timeout. */
export const UPSTREAM_RETRY_DELAY_MS = 250;
export interface UpstreamText {
  status: number;
  text: string;
}
export type Fetcher = typeof fetch;

/** Fixed-origin GET with manual redirects, bounded body and typed failures. `allow` lists non-2xx statuses that are valid answers (e.g. 404 = no data). */
async function upstreamGetOnce(
  fetcher: Fetcher,
  url: string,
  opts: {
    origin: string;
    accept: string;
    maxBytes: number;
    signal: AbortSignal;
    allow?: number[];
    source: string;
    authorization?: string;
  },
): Promise<UpstreamText> {
  if (new URL(url).origin !== opts.origin)
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream origin not allowlisted");
  const headers: Record<string, string> = { Accept: opts.accept, "User-Agent": PARTNER_UA };
  if (opts.authorization) headers["Authorization"] = opts.authorization;
  const response = await fetcher(url, {
    method: "GET",
    redirect: "manual",
    signal: opts.signal,
    headers,
  });
  if (response.status >= 300 && response.status < 400)
    throw new PartnerError("UPSTREAM_REDIRECT", 502, `${opts.source} redirect was not followed`);
  if (response.status === 429)
    throw new PartnerError("RATE_LIMIT", 429, `${opts.source} rate limit reached`);
  if (!response.ok && !opts.allow?.includes(response.status)) {
    const outage = new PartnerError("UPSTREAM_OUTAGE", 502, `${opts.source} is unavailable`);
    outage.upstreamStatus = response.status;
    throw outage;
  }
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > opts.maxBytes)
    throw new PartnerError("PARSE_FAILURE", 502, `${opts.source} response too large`);
  const text = await response.text();
  if (text.length > opts.maxBytes)
    throw new PartnerError("PARSE_FAILURE", 502, `${opts.source} response too large`);
  return { status: response.status, text };
}

type UpstreamOptions = Parameters<typeof upstreamGetOnce>[2];

/** Abortable wait: rejects with TIMEOUT as soon as the caller's signal aborts. */
function retryWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timedOut = () => new PartnerError("TIMEOUT", 504, "Upstream request timed out");
    if (signal.aborted) return reject(timedOut());
    const onAbort = () => {
      clearTimeout(timer);
      reject(timedOut());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Fixed-origin GET (see upstreamGetOnce). A 5xx that is not in `allow` is retried once after
 * UPSTREAM_RETRY_DELAY_MS. The wait and the retry share the caller's signal, so an abort stops
 * them and the retry can never run past the relay timeout. 4xx, redirects and 429 are not retried.
 */
export async function upstreamGet(
  fetcher: Fetcher,
  url: string,
  opts: UpstreamOptions,
): Promise<UpstreamText> {
  try {
    return await upstreamGetOnce(fetcher, url, opts);
  } catch (error) {
    const status = error instanceof PartnerError ? error.upstreamStatus : undefined;
    if (status == null || status < 500 || status > 599 || opts.signal.aborted) throw error;
    await retryWait(UPSTREAM_RETRY_DELAY_MS, opts.signal);
    return upstreamGetOnce(fetcher, url, opts);
  }
}

interface RelayConfig<Q extends { key: string }> {
  source: string;
  normalize: (request: Request) => Q;
  ttlSeconds: (q: Q) => number;
  timeoutMs: number;
  /** How long a stored success may be served after it expires. Default is 7 days. */
  staleWindowMs?: number;
  run: (q: Q, fetcher: Fetcher, signal: AbortSignal) => Promise<Record<string, unknown>>;
}
export function createPartnerRelay<Q extends { key: string }>(
  config: RelayConfig<Q>,
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  const pending = new Map<string, Promise<RelayEntry>>();
  return async (request: Request): Promise<Response> => {
    let existing: RelayEntry | undefined;
    try {
      const q = config.normalize(request),
        ttl = config.ttlSeconds(q);
      const respond = (entry: RelayEntry, stale: boolean, hit: boolean, error?: PartnerError) =>
        Response.json(
          {
            ...JSON.parse(entry.text),
            cache: {
              scope: store.scope,
              hit,
              stale,
              ttlSeconds: ttl,
              expiresAt: new Date(entry.expires).toISOString(),
            },
            ...(error ? { warning: { code: error.code, message: error.message } } : {}),
          },
          { headers: { "Cache-Control": "no-store", "X-Relay-Cache-Scope": store.scope } },
        );
      try {
        existing = await store.get(q.key);
      } catch {
        throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
      }
      if (existing && existing.expires > now()) return respond(existing, false, true);
      try {
        let job = pending.get(q.key);
        if (!job) {
          job = (async () => {
            const controller = new AbortController(),
              timer = setTimeout(() => controller.abort(), config.timeoutMs);
            try {
              const body = await config.run(q, fetcher, controller.signal);
              const entry: RelayEntry = {
                text: JSON.stringify({ ...body, fetchedAt: new Date(now()).toISOString() }),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + ttl * 1000,
              };
              // Only validated successes (including explicit no-data answers) reach durable storage.
              try {
                await store.set(q.key, entry);
              } catch {
                throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
              }
              return entry;
            } catch (error) {
              if (controller.signal.aborted)
                throw new PartnerError("TIMEOUT", 504, `${config.source} request timed out`);
              if (error instanceof PartnerError) throw error;
              if (error instanceof SyntaxError)
                throw new PartnerError("PARSE_FAILURE", 502, `Invalid ${config.source} response`);
              throw new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
            } finally {
              clearTimeout(timer);
            }
          })().finally(() => pending.delete(q.key));
          pending.set(q.key, job);
        }
        return respond(await job, false, false);
      } catch (error) {
        const e =
          error instanceof PartnerError
            ? error
            : new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
        const staleWindowMs = config.staleWindowMs ?? STALE_WINDOW_MS;
        if (
          existing &&
          e.code !== "CACHE_UNAVAILABLE" &&
          now() - existing.expires <= staleWindowMs
        )
          return respond(existing, true, true, e);
        throw e;
      }
    } catch (error) {
      const e =
        error instanceof PartnerError
          ? error
          : new PartnerError("UPSTREAM_OUTAGE", 502, `${config.source} is unavailable`);
      return Response.json(
        {
          error: {
            code: e.code,
            message: e.message,
            source: config.source,
            retryable: e.status === 429 || e.status >= 500,
          },
          ...(e.searchUrl ? { searchUrl: e.searchUrl } : {}),
        },
        {
          status: e.status,
          headers: { "Cache-Control": "no-store", ...(e.status === 405 ? { Allow: "GET" } : {}) },
        },
      );
    }
  };
}
let shared: RelayStore | undefined;
export const sharedStore = () => (shared ??= createCloudRelayStore());
