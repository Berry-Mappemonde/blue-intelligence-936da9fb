import { CLIMATOLOGY_TTL_SECONDS, normalizeRelayRequest, RELAY_TIMEOUT_MS, RelayError } from "./bi-relay-policy";
import { projectMarinas, selectMarinas } from "./marina-snapshot";

const UPSTREAM = "https://blueintelligence.online";
const USER_AGENT = "Blue-Intelligence-Landfall-Ledger/1.0 (read-only scientific relay; lovable.blueintelligence.online)";
type Entry = { text: string; headers: [string, string][]; status: number; expires: number };

// Bounded process-local cache. It is not durable Cloud storage: main-project
// Cloud activation and a persistent cache adapter remain an explicit release gate.
export function createBiRelay(fetcher: typeof fetch = fetch, now: () => number = Date.now) {
  const cache = new Map<string, Entry>();
  const pending = new Map<string, Promise<Entry>>();
  let marinaIndex: ReturnType<typeof projectMarinas> | undefined;
  let marinaExpires = 0;
  let marinaPending: Promise<void> | undefined;
  const errorResponse = (error: unknown) => {
    const e = error instanceof RelayError ? error : new RelayError("UPSTREAM_UNAVAILABLE", 502, "Blue Intelligence is unavailable");
    return Response.json({ error: { code: e.code, message: e.message, source: "Blue Intelligence", retryable: e.status >= 500 } },
      { status: e.status, headers: { "Cache-Control": "no-store", ...(e.status === 405 ? { Allow: "GET, HEAD" } : {}) } });
  };
  const fetchUpstream = async (path: string, params: URLSearchParams, range?: string | null, binary = false) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RELAY_TIMEOUT_MS);
    try {
      const headers = new Headers({ Accept: range ? "application/octet-stream" : "application/json", "User-Agent": USER_AGENT });
      if (range) {
        if (!/^bytes=\d+-\d*$/.test(range) || range.length > 80) throw new RelayError("INVALID_INPUT", 400, "Invalid byte range");
        headers.set("Range", range);
      }
      const response = await fetcher(`${UPSTREAM}${path}${params.size ? `?${params}` : ""}`, { method: "GET", headers, redirect: "manual", signal: controller.signal });
      if (response.status >= 300 && response.status < 400) throw new RelayError("UPSTREAM_REDIRECT", 502, "Upstream redirect was not followed");
      if (!response.ok) throw new RelayError("UPSTREAM_HTTP_ERROR", response.status === 429 ? 429 : 502, "Blue Intelligence could not provide this data");
      const bytes = binary ? await response.arrayBuffer() : undefined;
      const text = binary ? "" : await response.text();
      // Keep the timeout active through body consumption, not just headers.
      return { response, text, bytes };
    } catch (error) {
      if (controller.signal.aborted) throw new RelayError("UPSTREAM_TIMEOUT", 504, "Blue Intelligence timed out");
      throw error;
    } finally { clearTimeout(timer); }
  };
  return async (request: Request): Promise<Response> => {
    try {
      const normalized = normalizeRelayRequest(request);
      const { path, params } = normalized;
      if (path.startsWith("/tiles/")) {
        const range = request.headers.get("range");
        const { response, bytes } = await fetchUpstream(path, params, range, true);
        const headers = new Headers();
        for (const key of ["content-type", "content-range", "accept-ranges", "etag", "last-modified", "content-length"]) {
          const value = response.headers.get(key); if (value) headers.set(key, value);
        }
        return new Response(request.method === "HEAD" ? null : bytes, { status: response.status, headers });
      }
      if (path === "/api/marinas") {
        // The source does not implement bbox/limit. Read the published collection
        // once server-side, project a light index, and return <=250 visible rows.
        if (!marinaIndex || marinaExpires <= now()) {
          marinaPending ||= (async () => {
            const { text } = await fetchUpstream("/api/marinas", new URLSearchParams());
            let data: unknown; try { data = JSON.parse(text); } catch { throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid marina snapshot"); }
            if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features)) throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid marina snapshot");
            marinaIndex = projectMarinas(data); marinaExpires = now() + 300_000;
          })().finally(() => { marinaPending = undefined; });
          await marinaPending;
        }
        const data = selectMarinas(marinaIndex || [], params);
        return request.method === "HEAD" ? new Response(null, { headers: { "Content-Type": "application/json" } }) : Response.json(data);
      }
      const ttl = normalized.climatology || normalized.depth ? CLIMATOLOGY_TTL_SECONDS : 60;
      const existing = cache.get(normalized.key);
      let entry: Entry;
      const hit = existing && existing.expires > now();
      if (hit) entry = existing;
      else {
        let job = pending.get(normalized.key);
        if (!job) {
          job = (async () => {
            const upstreamParams = new URLSearchParams(params);
            upstreamParams.delete("product"); upstreamParams.delete("version");
            const { response, text } = await fetchUpstream(path, upstreamParams);
            let data: unknown; try { data = JSON.parse(text); } catch { throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Blue Intelligence returned invalid JSON"); }
            if (data == null || typeof data !== "object" || ("error" in data && data.error)) throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Blue Intelligence returned an invalid data result");
            if (normalized.climatology && !("features" in data) && !("kind" in data && data.kind === "climatology") && !("count" in data)) throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid climatology result");
            if (normalized.depth && !("depth_m" in data && "on_land" in data && typeof data.on_land === "boolean")) throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid depth result");
            const result: Entry = { text, status: response.status, headers: [["Content-Type", "application/json"]], expires: now() + ttl * 1000 };
            if (cache.size >= 100) cache.delete(cache.keys().next().value || "");
            cache.set(normalized.key, result);
            return result;
          })().finally(() => { pending.delete(normalized.key); });
          pending.set(normalized.key, job);
        }
        entry = await job;
      }
      const headers = new Headers(entry.headers);
      headers.set("X-BI-Cache", hit ? "hit" : "miss");
      headers.set("X-BI-Cache-Scope", "process-local");
      headers.set("X-BI-Cache-TTL", String(ttl));
      // Never cache the request-specific exact location in a shared browser cache.
      headers.set("Cache-Control", normalized.requested ? "no-store" : `public, max-age=${Math.min(ttl, 300)}`);
      let text = entry.text;
      if (normalized.requested) text = JSON.stringify({ ...JSON.parse(text), relay: {
        requested: normalized.requested, sampled: normalized.sampled, gridDegrees: 0.25,
        ttlSeconds: CLIMATOLOGY_TTL_SECONDS, cacheScope: "process-local", attribution: "Blue Intelligence" } });
      return new Response(request.method === "HEAD" ? null : text, { status: entry.status, headers });
    } catch (error) { return errorResponse(error); }
  };
}

const relay = createBiRelay();
export const proxyToUpstream = (request: Request) => relay(request);