// GET-only saltwater relay. Fixed USGS IV / OGC and CO-OPS URLs, no client URL.
// Each source has its own 5 s limit inside an 8 s ceiling; what arrives is kept and the rest is marked.
import { createCloudRelayStore } from "./relay-store.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import { upstreamGet, type Fetcher, type UpstreamText } from "./partner-relay.server";
import { PartnerError } from "./geo-seismic";
import {
  assertSaltIntrusionUpstream,
  normalizeSaltIntrusionRequest,
  RelayError,
  SALT_RELAY_TIMEOUT_MS,
  SALT_SOURCE_TIMEOUT_MS,
  saltCoopsDatumsUrl,
  saltCoopsStationsUrl,
  saltCoopsWaterLevelUrl,
  saltFieldMeasurementUrl,
  saltIvSeriesUrl,
  saltIvWellsUrl,
  saltLatestContinuousUrl,
  saltMonitoringLocationsUrl,
} from "./bi-relay-policy";
import {
  emptySaltErrors,
  pairedIvSiteNumbers,
  projectCoopsStations,
  projectSaltReport,
  selectCoopsStation,
  type SaltSourceDocs,
  type SaltSourceErrors,
  type SaltSourceStatus,
} from "./salt-intrusion";

const MAX_BYTES = 1_500_000;
const CARD_TTL_SECONDS = 600;
/**
 * A result with a timed-out source is kept only briefly, under its own key, so the next visitor
 * retries and a complete entry (the stale fallback) is never replaced. A source that answers with
 * an error keeps the normal TTL: retrying it every minute would not help.
 */
export const SALT_PARTIAL_TTL_SECONDS = 60;
const TTL_HEADER = "X-BI-Cache-TTL";
const partialKey = (key: string) => `${key}:partial`;
const STATION_TTL_SECONDS = 7 * 86_400;
const STATIONS_KEY = "salt:v1:coops-stations";
const UA = "Blue-Intelligence/1.0 (read-only saltwater intrusion; lovable.blueintelligence.online)";

interface UpstreamDoc {
  doc: unknown | null;
  error: string | null;
  status: SaltSourceStatus;
}

const SKIPPED: UpstreamDoc = { doc: null, error: null, status: "skipped" };
const failed = (error: string): UpstreamDoc => ({
  doc: null,
  error,
  status: error === "TIMEOUT" ? "timeout" : "error",
});

async function readJson(fetcher: Fetcher, url: URL, signal: AbortSignal): Promise<UpstreamDoc> {
  try {
    const result = await upstreamGet(fetcher, url.toString(), {
      origin: url.origin,
      accept: "application/json",
      maxBytes: MAX_BYTES,
      signal,
      allow: [404],
      source: "Saltwater intrusion",
    });
    if (result.status === 404) return { doc: null, error: null, status: "ok" };
    return { doc: JSON.parse(result.text) as unknown, error: null, status: "ok" };
  } catch (error: unknown) {
    if (error instanceof PartnerError) {
      if (error.code === "UPSTREAM_OUTAGE" && error.status === 502)
        return failed("UPSTREAM_OUTAGE");
      if (error.code === "RATE_LIMIT") return failed("RATE_LIMIT");
      if (error.code === "UPSTREAM_REDIRECT") return failed("UPSTREAM_REDIRECT");
      if (error.code === "PARSE_FAILURE") return failed("PARSE_FAILURE");
      if (error.code === "TIMEOUT") return failed("TIMEOUT");
    }
    return failed(signal.aborted ? "TIMEOUT" : "UPSTREAM_OUTAGE");
  }
}

/** One source, bounded by its own limit and by the request ceiling. Never throws on timeout. */
async function getJson(
  fetcher: Fetcher,
  target: string,
  ceiling: AbortSignal,
  timeoutMs: number = SALT_SOURCE_TIMEOUT_MS,
): Promise<UpstreamDoc> {
  const url = assertSaltIntrusionUpstream(target);
  if (ceiling.aborted) return failed("TIMEOUT");
  const controller = new AbortController();
  const stop = () => controller.abort();
  ceiling.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  // Resolve on abort even if the fetcher ignores the signal, so the route cannot hang.
  const deadline = new Promise<UpstreamDoc>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(failed("TIMEOUT")), { once: true }),
  );
  try {
    return await Promise.race([readJson(fetcher, url, controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    ceiling.removeEventListener("abort", stop);
  }
}

/** The TTL this entry was stored with (older entries carry none and used the card TTL). */
function entryTtlSeconds(entry: RelayEntry): number {
  const raw = entry.headers.find(([name]) => name === TTL_HEADER)?.[1];
  const ttl = Number(raw);
  return raw != null && Number.isFinite(ttl) && ttl > 0 ? ttl : CARD_TTL_SECONDS;
}

function anyDocument(docs: SaltSourceDocs): boolean {
  return Object.values(docs).some((doc) => doc != null);
}

export function createSaltIntrusionRelay(
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(30, 60_000),
) {
  const pending = new Map<string, Promise<RelayEntry>>();
  return async (request: Request): Promise<Response> => {
    let existing: RelayEntry | undefined;
    let existingPartial: RelayEntry | undefined;
    try {
      const query = normalizeSaltIntrusionRequest(request);
      const respond = (entry: RelayEntry, stale: boolean, hit: boolean, error?: RelayError) =>
        Response.json(
          {
            ...(JSON.parse(entry.text) as Record<string, unknown>),
            cache: {
              scope: store.scope,
              hit,
              stale,
              ttlSeconds: entryTtlSeconds(entry),
              expiresAt: new Date(entry.expires).toISOString(),
            },
            ...(error ? { warning: { code: error.code, message: error.message } } : {}),
          },
          { headers: { "Cache-Control": "no-store", "X-BI-Cache-Scope": store.scope } },
        );
      try {
        existing = await store.get(query.key);
      } catch {
        throw new RelayError("CACHE_UNAVAILABLE", 503, "Saltwater cache is unavailable");
      }
      if (existing && existing.expires > now()) return respond(existing, false, true);
      try {
        existingPartial = await store.get(partialKey(query.key));
      } catch {
        existingPartial = undefined;
      }
      if (existingPartial && existingPartial.expires > now())
        return respond(existingPartial, false, true);
      if (!budget.take(request, now()))
        throw new RelayError("RATE_LIMIT", 429, "Request budget exceeded");
      let job = pending.get(query.key);
      if (!job) {
        job = (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), SALT_RELAY_TIMEOUT_MS);
          try {
            let stationDoc: unknown | null = null;
            // The station list is only fetched on a cache miss; a cached list counts as ok.
            let stationError: string | null = null;
            try {
              const cachedStations = await store.get(STATIONS_KEY);
              if (cachedStations && cachedStations.expires > now())
                stationDoc = JSON.parse(cachedStations.text) as unknown;
            } catch {
              stationError = "CACHE_UNAVAILABLE";
            }
            const [continuous, field, wells, locations, stations] = await Promise.all([
              getJson(fetcher, saltLatestContinuousUrl(query.lat, query.lon), controller.signal),
              getJson(fetcher, saltFieldMeasurementUrl(query.lat, query.lon), controller.signal),
              getJson(fetcher, saltIvWellsUrl(query.lat, query.lon), controller.signal),
              getJson(fetcher, saltMonitoringLocationsUrl(query.lat, query.lon), controller.signal),
              stationDoc
                ? Promise.resolve<UpstreamDoc>({
                    doc: stationDoc,
                    error: stationError,
                    status: "ok",
                  })
                : getJson(fetcher, saltCoopsStationsUrl(), controller.signal),
            ]);
            if (!stationDoc && stations.doc) {
              const projected = projectCoopsStations(stations.doc);
              if (projected.length) {
                try {
                  await store.set(STATIONS_KEY, {
                    text: JSON.stringify({ stations: projected }),
                    status: 200,
                    headers: [["Content-Type", "application/json"]],
                    expires: now() + STATION_TTL_SECONDS * 1000,
                  });
                } catch {
                  stationError = stationError ?? "CACHE_UNAVAILABLE";
                }
              }
            }
            const siteNumbers = pairedIvSiteNumbers(continuous.doc);
            const catalog = stationDoc ?? stations.doc;
            const selection = selectCoopsStation(
              projectCoopsStations(catalog),
              query.lat,
              query.lon,
            );
            const stationId = selection.used ? (selection.station?.id ?? null) : null;
            // Second stage in parallel: the IV series and the CO-OPS calls do not depend on each other.
            const [series, datums, waterLevel] = await Promise.all([
              siteNumbers.length
                ? getJson(fetcher, saltIvSeriesUrl(siteNumbers), controller.signal)
                : SKIPPED,
              stationId
                ? getJson(fetcher, saltCoopsDatumsUrl(stationId), controller.signal)
                : SKIPPED,
              stationId
                ? getJson(fetcher, saltCoopsWaterLevelUrl(stationId), controller.signal)
                : SKIPPED,
            ]);
            const errors: SaltSourceErrors = {
              ...emptySaltErrors(),
              latestContinuous: continuous.error,
              fieldMeasurements: field.error,
              ivWells: wells.error,
              ivSeries: series.error,
              monitoringLocations: locations.error,
              coopsStations: stations.error ?? stationError,
              coopsDatums: datums.error,
              coopsWaterLevel: waterLevel.error,
            };
            const docs: SaltSourceDocs = {
              latestContinuous: continuous.doc,
              fieldMeasurements: field.doc,
              ivWells: wells.doc,
              ivSeries: series.doc,
              monitoringLocations: locations.doc,
              coopsStations: catalog,
              coopsDatums: datums.doc,
              coopsWaterLevel: waterLevel.doc,
            };
            const sourceStatus: Record<keyof SaltSourceErrors, SaltSourceStatus> = {
              latestContinuous: continuous.status,
              fieldMeasurements: field.status,
              ivWells: wells.status,
              ivSeries: series.status,
              monitoringLocations: locations.status,
              coopsStations: stations.status,
              coopsDatums: datums.status,
              coopsWaterLevel: waterLevel.status,
            };
            const statuses = Object.values(sourceStatus);
            const allSourcesOkButEmpty =
              !anyDocument(docs) && statuses.every((s) => s === "ok" || s === "skipped");
            if (allSourcesOkButEmpty) {
              // All sources responded OK but returned no data (e.g., non-US coordinates).
              // Return a structured 200 response with "out_of_coverage" status instead of 502.
            } else if (!anyDocument(docs)) {
              if (statuses.includes("timeout"))
                throw new RelayError("TIMEOUT", 504, "Saltwater sources timed out");
              throw new RelayError("UPSTREAM_OUTAGE", 502, "Saltwater sources are unavailable");
            }
            const incomplete = statuses.some(
              (status) => status === "timeout" || status === "error",
            );
            const body = {
              ...projectSaltReport(docs, query, new Date(now()).toISOString(), errors),
              sourceStatus,
              incomplete,
            };
            const timedOut = statuses.includes("timeout");
            const ttl = timedOut ? SALT_PARTIAL_TTL_SECONDS : CARD_TTL_SECONDS;
            const entry: RelayEntry = {
              text: JSON.stringify(body),
              status: 200,
              headers: [
                ["Content-Type", "application/json"],
                [TTL_HEADER, String(ttl)],
              ],
              expires: now() + ttl * 1000,
            };
            try {
              await store.set(timedOut ? partialKey(query.key) : query.key, entry);
            } catch {
              throw new RelayError("CACHE_UNAVAILABLE", 503, "Saltwater cache is unavailable");
            }
            return entry;
          } catch (error) {
            if (controller.signal.aborted && !(error instanceof RelayError))
              throw new RelayError("TIMEOUT", 504, "Saltwater request timed out");
            throw error;
          } finally {
            clearTimeout(timer);
          }
        })().finally(() => pending.delete(query.key));
        pending.set(query.key, job);
      }
      try {
        return respond(await job, false, false);
      } catch (error) {
        const failure =
          error instanceof RelayError
            ? error
            : new RelayError("UPSTREAM_OUTAGE", 502, "Saltwater sources are unavailable");
        const fallback = existing ?? existingPartial;
        if (
          fallback &&
          failure.code !== "CACHE_UNAVAILABLE" &&
          now() - fallback.expires <= 7 * 86_400_000
        )
          return respond(fallback, true, true, failure);
        throw failure;
      }
    } catch (error) {
      const failure =
        error instanceof RelayError
          ? error
          : new RelayError("UPSTREAM_OUTAGE", 502, "Saltwater sources are unavailable");
      return Response.json(
        {
          error: {
            code: failure.code,
            message: failure.message,
            source: "Saltwater intrusion",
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

const relay = createSaltIntrusionRelay(createCloudRelayStore());
export const saltIntrusionRelay = (request: Request) => relay(request);
