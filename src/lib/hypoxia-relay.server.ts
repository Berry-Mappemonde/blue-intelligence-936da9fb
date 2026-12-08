// Same-origin GET relay for coastal hypoxia. Fixed USGS NWIS and NDBC hosts only.
// The client sends lat/lon. It cannot supply a URL, a site number, or a station id.
import {
  assertHypoxiaUpstreamUrl,
  HYPOXIA_NDBC_ORIGIN,
  HYPOXIA_RELAY_TIMEOUT_MS,
  HYPOXIA_USGS_ORIGIN,
  RelayError,
} from "./bi-relay-policy";
import { PartnerError } from "./geo-seismic";
import {
  HYPOXIA_BOX_DEGREES,
  HYPOXIA_MAX_NDBC,
  HYPOXIA_MAX_SITES,
  HYPOXIA_PERIOD,
  HYPOXIA_USGS_PARAMETERS,
  type HypoxiaObservation,
} from "./hypoxia-physics";
import {
  ndbcObservation,
  parseNdbcLatestObs,
  parseNwisIv,
  parseNwisSitesRdb,
  rankByDistance,
  type NdbcStation,
  type NwisSite,
} from "./hypoxia-parse";
import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import type { RelayStore } from "./relay-store";

export interface HypoxiaQuery {
  lat: number;
  lon: number;
  receivedLat: number;
  receivedLon: number;
  key: string;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function coordinate(url: URL, name: "lat" | "lon", limit: number): number {
  const raw = url.searchParams.get(name);
  if (raw == null || !raw.trim())
    throw new PartnerError("INVALID_INPUT", 400, `${name} is required`);
  const value = Number(raw);
  if (!Number.isFinite(value) || Math.abs(value) > limit)
    throw new PartnerError("INVALID_INPUT", 400, `${name} is out of range`);
  return value;
}

export function normalizeHypoxiaRequest(request: Request): HypoxiaQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/hypoxia")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown hypoxia route");
  const allowed = ["lat", "lon"];
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
    }
  }
  const receivedLat = coordinate(url, "lat", 90);
  const receivedLon = coordinate(url, "lon", 180);
  const lat = round3(receivedLat);
  const lon = round3(receivedLon);
  return { lat, lon, receivedLat, receivedLon, key: `hypoxia:v1:${lat},${lon}` };
}

export function hypoxiaSearchBoxes(
  lat: number,
  lon: number,
): Array<[number, number, number, number]> {
  const south = round3(Math.max(-90, lat - HYPOXIA_BOX_DEGREES));
  const north = round3(Math.min(90, lat + HYPOXIA_BOX_DEGREES));
  if (!(south < north)) throw new PartnerError("INVALID_INPUT", 400, "Invalid latitude");
  const west = lon - HYPOXIA_BOX_DEGREES;
  const east = lon + HYPOXIA_BOX_DEGREES;
  if (west >= -180 && east <= 180) return [[round3(west), south, round3(east), north]];
  const boxes: Array<[number, number, number, number]> = [];
  if (west < -180) boxes.push([round3(west + 360), south, 180, north]);
  else boxes.push([round3(Math.max(-180, west)), south, 180, north]);
  if (east > 180) boxes.push([-180, south, round3(east - 360), north]);
  else boxes.push([-180, south, round3(Math.min(180, east)), north]);
  return boxes.filter((box) => box[0] < box[2]);
}

function mustUrl(raw: string): string {
  try {
    assertHypoxiaUpstreamUrl(raw);
  } catch (error) {
    if (error instanceof RelayError)
      throw new PartnerError(error.code, error.status, error.message);
    throw error;
  }
  return raw;
}

function siteUrl(box: [number, number, number, number]): string {
  const params = new URLSearchParams({
    format: "rdb",
    bBox: box.join(","),
    parameterCd: HYPOXIA_USGS_PARAMETERS.join(","),
    siteStatus: "active",
    hasDataTypeCd: "iv",
  });
  return mustUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/site/?${params.toString()}`);
}

function ivUrl(siteNumbers: string[]): string {
  const params = new URLSearchParams({
    format: "json",
    sites: siteNumbers.join(","),
    parameterCd: HYPOXIA_USGS_PARAMETERS.join(","),
    period: HYPOXIA_PERIOD,
  });
  return mustUrl(`${HYPOXIA_USGS_ORIGIN}/nwis/iv/?${params.toString()}`);
}

function ndbcUrl(): string {
  return mustUrl(`${HYPOXIA_NDBC_ORIGIN}/data/latest_obs/latest_obs.txt`);
}

function failure(error: unknown, source: string): { code: string; message: string } {
  if (error instanceof PartnerError) return { code: error.code, message: error.message };
  if (error instanceof RelayError) return { code: error.code, message: error.message };
  return { code: "UPSTREAM_OUTAGE", message: `${source} is unavailable` };
}

const SOURCE = "Coastal hypoxia";

export function createHypoxiaRelay(
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(30, 60_000),
) {
  const inner = createPartnerRelay<HypoxiaQuery>(
    {
      source: SOURCE,
      ttlSeconds: () => 600,
      timeoutMs: HYPOXIA_RELAY_TIMEOUT_MS,
      normalize: normalizeHypoxiaRequest,
      run: async (query, fetchImpl, signal) => {
        let sites: NwisSite[] = [];
        let observations: HypoxiaObservation[] = [];
        let partial = false;
        let omitted = 0;
        let usgsError: { code: string; message: string } | null = null;
        try {
          const tables: NwisSite[] = [];
          for (const box of hypoxiaSearchBoxes(query.lat, query.lon)) {
            const response = await upstreamGet(fetchImpl, siteUrl(box), {
              origin: HYPOXIA_USGS_ORIGIN,
              accept: "text/tab-separated-values",
              maxBytes: 1_500_000,
              signal,
              source: "USGS NWIS sites",
            });
            tables.push(...parseNwisSitesRdb(response.text));
          }
          const unique = new Map<string, NwisSite>();
          for (const site of tables) if (!unique.has(site.siteId)) unique.set(site.siteId, site);
          const ranked = rankByDistance([...unique.values()], query.lat, query.lon);
          omitted = Math.max(0, ranked.length - HYPOXIA_MAX_SITES);
          partial = omitted > 0;
          sites = ranked.slice(0, HYPOXIA_MAX_SITES);
          if (sites.length) {
            const response = await upstreamGet(fetchImpl, ivUrl(sites.map((site) => site.siteNo)), {
              origin: HYPOXIA_USGS_ORIGIN,
              accept: "application/json",
              maxBytes: 3_000_000,
              signal,
              source: "USGS NWIS instantaneous values",
            });
            observations = parseNwisIv(response.text, sites);
          }
        } catch (error) {
          if (signal.aborted) throw error;
          usgsError = failure(error, "USGS NWIS");
          sites = [];
          observations = [];
        }

        let stations: Array<NdbcStation & { distanceKm: number }> = [];
        let ndbcError: { code: string; message: string } | null = null;
        try {
          const response = await upstreamGet(fetchImpl, ndbcUrl(), {
            origin: HYPOXIA_NDBC_ORIGIN,
            accept: "text/plain",
            maxBytes: 1_500_000,
            signal,
            source: "NOAA NDBC",
          });
          stations = rankByDistance(
            parseNdbcLatestObs(response.text).map((station) => ({
              ...station,
              siteId: station.id,
            })),
            query.lat,
            query.lon,
          ).slice(0, HYPOXIA_MAX_NDBC);
        } catch (error) {
          if (signal.aborted) throw error;
          ndbcError = failure(error, "NOAA NDBC");
        }

        if (usgsError && ndbcError) {
          throw new PartnerError(
            usgsError.code,
            usgsError.code === "TIMEOUT" ? 504 : usgsError.code === "RATE_LIMIT" ? 429 : 502,
            usgsError.message,
          );
        }

        const ndbcObservations = stations.map((station) => ndbcObservation(station));
        return {
          query: {
            lat: query.lat,
            lon: query.lon,
            receivedLat: query.receivedLat,
            receivedLon: query.receivedLon,
            boxDegrees: HYPOXIA_BOX_DEGREES,
            period: HYPOXIA_PERIOD,
            parameters: [...HYPOXIA_USGS_PARAMETERS],
          },
          usgs: { sites, observations, partial, omitted, error: usgsError },
          ndbc: { stations, observations: ndbcObservations, error: ndbcError },
          postFlood: { moduleId: "M5", status: "not-available-yet", value: null },
          limits: {
            declaresDeadZone: false,
            bedMeasured: false,
            stratificationMeasured: false,
            parameters: [...HYPOXIA_USGS_PARAMETERS],
            notRequested: "00301",
            period: HYPOXIA_PERIOD,
            boxDegrees: HYPOXIA_BOX_DEGREES,
            timeoutMs: HYPOXIA_RELAY_TIMEOUT_MS,
            riskVocabulary: "hypoxia-risk-at-sensor",
          },
          attribution: {
            usgs: "USGS National Water Information System instantaneous values",
            ndbc: "NOAA National Data Buoy Center latest observations",
          },
          sources: {
            usgsSite: `${HYPOXIA_USGS_ORIGIN}/nwis/site/`,
            usgsIv: `${HYPOXIA_USGS_ORIGIN}/nwis/iv/`,
            ndbc: `${HYPOXIA_NDBC_ORIGIN}/data/latest_obs/latest_obs.txt`,
          },
        } as Record<string, unknown>;
      },
    },
    store,
    fetcher,
    now,
  );

  return async (request: Request): Promise<Response> => {
    try {
      const query = normalizeHypoxiaRequest(request);
      const hit = await store.get(query.key);
      if (hit && hit.expires > now()) return inner(request);
    } catch {
      return inner(request);
    }
    if (!budget.take(request, now())) {
      return Response.json(
        {
          error: {
            code: "RATE_LIMIT",
            message: "Request budget exceeded",
            source: SOURCE,
            retryable: true,
          },
        },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }
    return inner(request);
  };
}

let relay: ReturnType<typeof createHypoxiaRelay> | undefined;
export const hypoxiaRelay = (request: Request) =>
  (relay ??= createHypoxiaRelay(sharedStore()))(request);
