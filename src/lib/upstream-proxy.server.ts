import { createHash } from "node:crypto";
import {
  CLIMATOLOGY_TTL_SECONDS,
  EMODNET_NO_DATA_TTL_SECONDS,
  emodnetCovers,
  isEmodnetNoData,
  normalizeRelayRequest,
  RELAY_TIMEOUT_MS,
  relayReadTimeoutMs,
  RelayError,
} from "./bi-relay-policy";
import { projectMarinas, selectMarinas } from "./marina-snapshot";
import { createMemoryRelayStore, type RelayEntry, type RelayStore } from "./relay-store";
import { createCloudRelayStore } from "./relay-store.server";
import { withOfficialCbpPorts } from "./cbp-ports";
import {
  buildPlaceSnapshot,
  SNAPSHOT_CACHE_GEN,
  SNAPSHOT_PATHS,
  SNAPSHOT_STALE_SECONDS,
  SNAPSHOT_TTL_SECONDS,
  SNAPSHOT_VERSION,
} from "./place-snapshots";
import { createPlace, PRESETS, type PlaceType, type PresetId, type PlaceFeature } from "./places";

export { SNAPSHOT_CACHE_GEN };

/** Strong validator. A SNAPSHOT_CACHE_GEN bump changes the tag even when the body is unchanged. */
export function placeSnapshotEtag(body: string, gen = SNAPSHOT_CACHE_GEN): string {
  const hash = createHash("sha256").update(body).digest("hex");
  return `"${gen}-${hash}"`;
}

function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (!header) return false;
  for (const part of header.split(",")) {
    const token = part.trim();
    if (token === "*" || token === etag) return true;
    if (token.startsWith("W/") && token.slice(2).trim() === etag) return true;
  }
  return false;
}

const PLACE_SNAPSHOT_CACHE_CONTROL = `public, max-age=${SNAPSHOT_TTL_SECONDS}, stale-while-revalidate=${SNAPSHOT_STALE_SECONDS}, must-revalidate`;

export function snapshotCacheKey(preset: string, type: string, selectedId = ""): string {
  return `${SNAPSHOT_CACHE_GEN}:${SNAPSHOT_VERSION}:${preset}:${type}:${selectedId}`;
}

export function snapshotSourceCacheKey(sourcePath: string, sourceParams: string): string {
  return `${SNAPSHOT_CACHE_GEN}:${SNAPSHOT_VERSION}:source:${sourcePath}?${sourceParams}`;
}

const UPSTREAM = "https://blueintelligence.online";
const USER_AGENT =
  "Blue-Intelligence/1.0 (read-only scientific relay; lovable.blueintelligence.online)";
type Entry = RelayEntry;

export function createBiRelay(
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
  store: RelayStore = createMemoryRelayStore(),
) {
  const pending = new Map<string, Promise<Entry>>();
  const sourcePending = new Map<string, Promise<Entry>>();
  // Upstream 429/504 only. A malformed 200 stays uncached (see bi-relay tests).
  const NEGATIVE_MS = 90_000;
  const negative = new Map<string, { until: number; error: RelayError }>();
  const negativeHit = (key: string) => {
    const hit = negative.get(key);
    if (!hit) return undefined;
    if (hit.until <= now()) {
      negative.delete(key);
      return undefined;
    }
    return hit.error;
  };
  const rememberNegative = (key: string, error: RelayError) => {
    if (error.status !== 429 && error.status !== 504) return;
    negative.set(key, { until: now() + NEGATIVE_MS, error });
  };
  let marinaIndex: ReturnType<typeof projectMarinas> | undefined;
  let marinaExpires = 0;
  let marinaPending: Promise<void> | undefined;
  const errorResponse = (error: unknown) => {
    if (!(error instanceof RelayError)) console.error("[bi-relay] unexpected failure", error);
    const e =
      error instanceof RelayError
        ? error
        : new RelayError("UPSTREAM_UNAVAILABLE", 502, "Blue Intelligence is unavailable");
    return Response.json(
      {
        error: {
          code: e.code,
          message: e.message,
          source: "Blue Intelligence",
          retryable: e.status >= 500,
        },
      },
      {
        status: e.status,
        headers: {
          "Cache-Control": "no-store",
          ...(e.status === 405 ? { Allow: "GET, HEAD" } : {}),
        },
      },
    );
  };
  const fetchUpstream = async (
    path: string,
    params: URLSearchParams,
    range?: string | null,
    binary = false,
    timeout = RELAY_TIMEOUT_MS,
  ) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const headers = new Headers({
        Accept: range ? "application/octet-stream" : "application/json",
        "User-Agent": USER_AGENT,
      });
      if (range) {
        if (!/^bytes=\d+-\d*$/.test(range) || range.length > 80)
          throw new RelayError("INVALID_INPUT", 400, "Invalid byte range");
        headers.set("Range", range);
      }
      const response = await fetcher(`${UPSTREAM}${path}${params.size ? `?${params}` : ""}`, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      if (response.status >= 300 && response.status < 400)
        throw new RelayError("UPSTREAM_REDIRECT", 502, "Upstream redirect was not followed");
      if (!response.ok)
        throw new RelayError(
          "UPSTREAM_HTTP_ERROR",
          response.status === 429 ? 429 : 502,
          "Blue Intelligence could not provide this data",
        );
      const bytes = binary ? await response.arrayBuffer() : undefined;
      const text = binary ? "" : await response.text();
      // Keep the timeout active through body consumption, not just headers.
      return { response, text, bytes };
    } catch (error) {
      if (controller.signal.aborted)
        throw new RelayError("UPSTREAM_TIMEOUT", 504, "Blue Intelligence timed out");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
  return async (request: Request): Promise<Response> => {
    let negativeKey: string | undefined;
    try {
      const normalized = normalizeRelayRequest(request);
      const blocked = negativeHit(normalized.key);
      if (blocked) throw blocked;
      negativeKey = normalized.key;
      const { path, params } = normalized;
      if (path === "/api/place-snapshot") {
        const preset = params.get("preset") as PresetId,
          type = params.get("type") as PlaceType;
        const selectedId = params.get("place");
        const key = snapshotCacheKey(preset, type, selectedId || "");
        const cached = await store.get(key, "snapshot");
        const cacheScope = store.scope;
        const refresh = () => {
          let job = pending.get(key);
          if (!job) {
            job = (async () => {
              const sourceParams = new URLSearchParams();
              if (type === "mpa") sourceParams.set("bbox", PRESETS[preset].bbox.join(","));
              // Fixed, allowlisted published GET only; never a browser/upstream bypass.
              const sourcePath = SNAPSHOT_PATHS[type];
              normalizeRelayRequest(
                new Request(`https://relay.invalid${sourcePath}?${sourceParams}`),
              );
              const sourceKey = snapshotSourceCacheKey(sourcePath, sourceParams.toString());
              let source = await store.get(sourceKey);
              if (!source || source.expires <= now()) {
                let sourceJob = sourcePending.get(sourceKey);
                if (!sourceJob) {
                  sourceJob = (async () => {
                    const { text } = await fetchUpstream(
                      sourcePath,
                      sourceParams,
                      undefined,
                      false,
                      60_000,
                    );
                    const result: Entry = {
                      text,
                      status: 200,
                      headers: [["Content-Type", "application/json"]],
                      expires: now() + SNAPSHOT_TTL_SECONDS * 1000,
                    };
                    const parsed = JSON.parse(text);
                    if (!Array.isArray(parsed?.features))
                      throw new RelayError(
                        "INVALID_UPSTREAM_DATA",
                        502,
                        "Invalid place collection",
                      );
                    await store.set(sourceKey, result);
                    return result;
                  })().finally(() => sourcePending.delete(sourceKey));
                  sourcePending.set(sourceKey, sourceJob);
                }
                source = await sourceJob;
              }
              let data: unknown;
              try {
                data = JSON.parse(source.text);
              } catch {
                throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid place snapshot");
              }
              // Official CBP ports are not in the published collection. Merge them before
              // the selected-id filter so a deep link can resolve a port the list omitted.
              if (type === "port") data = withOfficialCbpPorts(data);
              if (
                selectedId &&
                data &&
                typeof data === "object" &&
                "features" in data &&
                Array.isArray(data.features)
              ) {
                data = {
                  ...data,
                  features: (data.features as PlaceFeature[]).filter(
                    (f) => createPlace(f, type, "deep-link")?.id === selectedId,
                  ),
                };
              }
              let snapshot;
              try {
                snapshot = buildPlaceSnapshot(data, type, preset, new Date(now()).toISOString());
              } catch {
                throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid place snapshot");
              }
              const result: Entry = {
                text: JSON.stringify(snapshot),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + SNAPSHOT_TTL_SECONDS * 1000,
              };
              await store.set(key, result, "snapshot");
              return result;
            })().finally(() => pending.delete(key));
            pending.set(key, job);
          }
          return job;
        };

        const hit = cached && cached.expires > now();
        const stale =
          cached && !hit && !selectedId && cached.expires + SNAPSHOT_STALE_SECONDS * 1000 > now();
        if (stale) {
          const revalidation = refresh().catch(() => {
            /* keep the last published snapshot until its stale window closes */
          });
          (request as Request & { waitUntil?: (job: Promise<unknown>) => void }).waitUntil?.(
            revalidation,
          );
        }
        const entry = cached && (hit || stale) ? cached : await refresh();
        const snapshot = JSON.parse(entry.text);
        const scope = hit || stale ? cacheScope : store.scope;
        snapshot.snapshot.storageScope = scope;
        for (let i = 0; i < 3; i++)
          snapshot.snapshot.bytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
        const headers = new Headers(entry.headers);
        headers.set("X-BI-Cache", hit ? "hit" : stale ? "stale" : "miss");
        headers.set("X-BI-Cache-Scope", scope);
        headers.set("Cache-Control", selectedId ? "no-store" : PLACE_SNAPSHOT_CACHE_CONTROL);
        if (!selectedId) {
          const age = Math.max(
            0,
            Math.floor((now() - Date.parse(snapshot.snapshot.generatedAt)) / 1000),
          );
          // Preserve age when serving from storage so an HTTP cache cannot restart the freshness window.
          headers.set("Age", String(stale ? Math.max(age, SNAPSHOT_TTL_SECONDS) : age));
        }
        const body = JSON.stringify(snapshot);
        const etag = placeSnapshotEtag(body);
        headers.set("ETag", etag);
        if (matchesIfNoneMatch(request.headers.get("If-None-Match"), etag)) {
          return new Response(null, { status: 304, headers });
        }
        return new Response(request.method === "HEAD" ? null : body, { headers });
      }
      if (path.startsWith("/tiles/")) {
        const range = request.headers.get("range");
        const { response, bytes } = await fetchUpstream(path, params, range, true);
        const headers = new Headers();
        for (const key of [
          "content-type",
          "content-range",
          "accept-ranges",
          "etag",
          "last-modified",
          "content-length",
        ]) {
          const value = response.headers.get(key);
          if (value) headers.set(key, value);
        }
        return new Response(request.method === "HEAD" ? null : bytes, {
          status: response.status,
          headers,
        });
      }
      if (path === "/api/marinas") {
        // The source does not implement bbox/limit. Read the published collection
        // once server-side, project a light index, and return <=250 visible rows.
        if (!marinaIndex || marinaExpires <= now()) {
          marinaPending ||= (async () => {
            const { text } = await fetchUpstream("/api/marinas", new URLSearchParams());
            let data: unknown;
            try {
              data = JSON.parse(text);
            } catch {
              throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid marina snapshot");
            }
            if (
              !data ||
              typeof data !== "object" ||
              !("features" in data) ||
              !Array.isArray(data.features)
            )
              throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid marina snapshot");
            marinaIndex = projectMarinas(data);
            marinaExpires = now() + 300_000;
          })().finally(() => {
            marinaPending = undefined;
          });
          await marinaPending;
        }
        const data = selectMarinas(marinaIndex || [], params);
        return request.method === "HEAD"
          ? new Response(null, { headers: { "Content-Type": "application/json" } })
          : Response.json(data);
      }
      if (
        normalized.depth &&
        !emodnetCovers(Number(params.get("lat")), Number(params.get("lon")))
      ) {
        const coverageTtl = CLIMATOLOGY_TTL_SECONDS;
        const coverageText = JSON.stringify({
          available: false,
          reason: "outside_europe_coverage",
          depth_m: null,
        });
        const existingCoverage = await store.get(normalized.key);
        const coverageHit = Boolean(existingCoverage && existingCoverage.expires > now());
        const coverageEntry: Entry =
          coverageHit && existingCoverage
            ? existingCoverage
            : {
                text: coverageText,
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + coverageTtl * 1000,
              };
        if (!coverageHit) {
          try {
            await store.set(normalized.key, coverageEntry);
          } catch {
            /* the coverage answer does not depend on the cache */
          }
        }
        const coverageHeaders = new Headers(coverageEntry.headers);
        coverageHeaders.set("X-BI-Cache", coverageHit ? "hit" : "miss");
        coverageHeaders.set("X-BI-Cache-Scope", store.scope);
        coverageHeaders.set("X-BI-Cache-TTL", String(coverageTtl));
        coverageHeaders.set("Cache-Control", `public, max-age=${Math.min(coverageTtl, 300)}`);
        return new Response(request.method === "HEAD" ? null : coverageEntry.text, {
          status: 200,
          headers: coverageHeaders,
        });
      }
      const ttl =
        normalized.climatology || normalized.depth
          ? CLIMATOLOGY_TTL_SECONDS
          : path === "/api/projects"
            ? 600
            : 60;
      const existing = await store.get(normalized.key);
      let entry: Entry;
      // A covered point may still hold an outside_europe_coverage answer cached
      // before the eastern Caribbean was added: ask EMODnet again instead.
      const staleCoverage =
        normalized.depth && existing?.text.includes('"outside_europe_coverage"');
      const hit = existing && existing.expires > now() && !staleCoverage;
      if (hit) entry = existing;
      else {
        let job = pending.get(normalized.key);
        if (!job) {
          job = (async () => {
            const upstreamParams = new URLSearchParams(params);
            upstreamParams.delete("product");
            upstreamParams.delete("version");
            const { response, text } = await fetchUpstream(
              path,
              upstreamParams,
              undefined,
              false,
              relayReadTimeoutMs(path),
            );
            let data: unknown;
            try {
              data = JSON.parse(text);
            } catch {
              throw new RelayError(
                "INVALID_UPSTREAM_DATA",
                502,
                "Blue Intelligence returned invalid JSON",
              );
            }
            if (normalized.depth && isEmodnetNoData(data)) {
              const noData: Entry = {
                text: JSON.stringify({
                  available: false,
                  reason: "no_emodnet_data",
                  depth_m: null,
                }),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + EMODNET_NO_DATA_TTL_SECONDS * 1000,
              };
              await store.set(normalized.key, noData);
              return noData;
            }
            if (data == null || typeof data !== "object" || ("error" in data && data.error))
              throw new RelayError(
                "INVALID_UPSTREAM_DATA",
                502,
                "Blue Intelligence returned an invalid data result",
              );
            if (
              path === "/api/projects" &&
              (!("type" in data) ||
                data.type !== "FeatureCollection" ||
                !("features" in data) ||
                !Array.isArray(data.features) ||
                data.features.some(
                  (feature: unknown) =>
                    !feature ||
                    typeof feature !== "object" ||
                    !("properties" in feature) ||
                    !feature.properties ||
                    typeof feature.properties !== "object",
                ))
            )
              throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid project catalogue");
            if (
              normalized.climatology &&
              !("features" in data) &&
              !("kind" in data && data.kind === "climatology") &&
              !("count" in data)
            )
              throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid climatology result");
            if (
              normalized.depth &&
              !("depth_m" in data && "on_land" in data && typeof data.on_land === "boolean")
            )
              throw new RelayError("INVALID_UPSTREAM_DATA", 502, "Invalid depth result");
            const result: Entry = {
              text,
              status: response.status,
              headers: [["Content-Type", "application/json"]],
              expires: now() + ttl * 1000,
            };
            await store.set(normalized.key, result);
            return result;
          })().finally(() => {
            pending.delete(normalized.key);
          });
          pending.set(normalized.key, job);
        }
        entry = await job;
      }
      const headers = new Headers(entry.headers);
      headers.set("X-BI-Cache", hit ? "hit" : "miss");
      headers.set("X-BI-Cache-Scope", store.scope);
      const entryTtl =
        normalized.depth && entry.text.includes('"no_emodnet_data"')
          ? EMODNET_NO_DATA_TTL_SECONDS
          : ttl;
      headers.set("X-BI-Cache-TTL", String(entryTtl));
      // Never cache the request-specific exact location in a shared browser cache.
      headers.set(
        "Cache-Control",
        normalized.requested ? "no-store" : `public, max-age=${Math.min(ttl, 300)}`,
      );
      let text = entry.text;
      if (normalized.requested)
        text = JSON.stringify({
          ...JSON.parse(text),
          relay: {
            requested: normalized.requested,
            sampled: normalized.sampled,
            gridDegrees: 0.25,
            ttlSeconds: CLIMATOLOGY_TTL_SECONDS,
            cacheScope: store.scope,
            attribution: "Blue Intelligence",
          },
        });
      // Identity JSON only. Lovable's edge already compresses every response (see server.ts
      // and vite.config.ts). Setting Content-Encoding: gzip here, or piping the body through
      // CompressionStream, makes Chrome and Safari report ERR_CONTENT_DECODING_FAILED.
      // The browser surfaces that as a fetch TypeError, which the projects panel shows as NETWORK.
      if (path === "/api/projects") headers.delete("Content-Encoding");
      return new Response(request.method === "HEAD" ? null : text, {
        status: entry.status,
        headers,
      });
    } catch (error) {
      if (negativeKey && error instanceof RelayError) rememberNegative(negativeKey, error);
      return errorResponse(error);
    }
  };
}

const relay = createBiRelay(fetch, Date.now, createCloudRelayStore());
export const proxyToUpstream = (request: Request) => relay(request);
