// GET-only saltwater relay. Fixed USGS IV / OGC and CO-OPS URLs, 8 s budget, no client URL.
import { createCloudRelayStore } from "./relay-store.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import {
  assertSaltIntrusionUpstream,
  normalizeSaltIntrusionRequest,
  RelayError,
  SALT_RELAY_TIMEOUT_MS,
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
} from "./salt-intrusion";

const MAX_BYTES = 1_500_000;
const CARD_TTL_SECONDS = 600;
const STATION_TTL_SECONDS = 7 * 86_400;
const STATIONS_KEY = "salt:v1:coops-stations";
const UA = "Blue-Intelligence/1.0 (read-only saltwater intrusion; lovable.blueintelligence.online)";
type Fetcher = typeof fetch;

interface UpstreamDoc {
  doc: unknown | null;
  error: string | null;
}

async function getJson(
  fetcher: Fetcher,
  target: string,
  signal: AbortSignal,
): Promise<UpstreamDoc> {
  const url = assertSaltIntrusionUpstream(target);
  try {
    const response = await fetcher(url.toString(), {
      method: "GET",
      redirect: "manual",
      signal,
      headers: { Accept: "application/json", "User-Agent": UA },
    });
    if (response.status >= 300 && response.status < 400)
      return { doc: null, error: "UPSTREAM_REDIRECT" };
    if (response.status === 429) return { doc: null, error: "RATE_LIMIT" };
    if (!response.ok) return { doc: null, error: "UPSTREAM_OUTAGE" };
    const text = await response.text();
    if (text.length > MAX_BYTES) return { doc: null, error: "PARSE_FAILURE" };
    try {
      return { doc: JSON.parse(text) as unknown, error: null };
    } catch {
      return { doc: null, error: "PARSE_FAILURE" };
    }
  } catch (error) {
    if (signal.aborted) throw error;
    return { doc: null, error: "UPSTREAM_OUTAGE" };
  }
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
              ttlSeconds: CARD_TTL_SECONDS,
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
      if (!budget.take(request, now()))
        throw new RelayError("RATE_LIMIT", 429, "Request budget exceeded");
      let job = pending.get(query.key);
      if (!job) {
        job = (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), SALT_RELAY_TIMEOUT_MS);
          try {
            let stationDoc: unknown | null = null;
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
                ? Promise.resolve({ doc: stationDoc, error: stationError })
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
            const series = siteNumbers.length
              ? await getJson(fetcher, saltIvSeriesUrl(siteNumbers), controller.signal)
              : { doc: null, error: null };
            const catalog = stationDoc ?? stations.doc;
            const selection = selectCoopsStation(
              projectCoopsStations(catalog),
              query.lat,
              query.lon,
            );
            const stationId = selection.used ? (selection.station?.id ?? null) : null;
            const [datums, waterLevel] = stationId
              ? await Promise.all([
                  getJson(fetcher, saltCoopsDatumsUrl(stationId), controller.signal),
                  getJson(fetcher, saltCoopsWaterLevelUrl(stationId), controller.signal),
                ])
              : [
                  { doc: null, error: null },
                  { doc: null, error: null },
                ];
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
            if (!anyDocument(docs))
              throw new RelayError("UPSTREAM_OUTAGE", 502, "Saltwater sources are unavailable");
            const body = projectSaltReport(docs, query, new Date(now()).toISOString(), errors);
            const entry: RelayEntry = {
              text: JSON.stringify(body),
              status: 200,
              headers: [["Content-Type", "application/json"]],
              expires: now() + CARD_TTL_SECONDS * 1000,
            };
            try {
              await store.set(query.key, entry);
            } catch {
              throw new RelayError("CACHE_UNAVAILABLE", 503, "Saltwater cache is unavailable");
            }
            return entry;
          } catch (error) {
            if (controller.signal.aborted)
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
        if (
          existing &&
          failure.code !== "CACHE_UNAVAILABLE" &&
          now() - existing.expires <= 7 * 86_400_000
        )
          return respond(existing, true, true, failure);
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
