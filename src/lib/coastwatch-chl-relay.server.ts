import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import {
  COASTWATCH_CHL_DATASET,
  COASTWATCH_CHL_VARIABLE,
  COASTWATCH_ERDDAP_ORIGIN,
  COASTWATCH_KD_VARIABLE,
  COASTWATCH_RELAY_TIMEOUT_MS,
} from "./bi-relay-policy";
import {
  COASTWATCH_LOOKBACK_MS,
  coastWatchDatasetPage,
  coastWatchIso,
  coastWatchPointUrl,
  normalizeCoastWatchRequest,
  parseCoastWatchCsv,
  type CoastWatchGrid,
  type CoastWatchQuery,
} from "./coastwatch-erddap";

const MAX_BYTES = 65_536;
const TTL_SECONDS = 21_600;

export interface CoastWatchProduct extends CoastWatchGrid {
  dataset: string;
  partial: boolean;
  partialReason: string | null;
  page: string;
}

async function coastWatchCsv(fetcher: Fetcher, url: string, signal: AbortSignal): Promise<string> {
  const upstream = await upstreamGet(fetcher, url, {
    origin: COASTWATCH_ERDDAP_ORIGIN,
    accept: "text/csv, text/plain;q=0.9",
    maxBytes: MAX_BYTES,
    signal,
    source: "NOAA CoastWatch ERDDAP",
  });
  return upstream.text;
}

async function readGrid(
  fetcher: Fetcher,
  signal: AbortSignal,
  dataset: string,
  variable: typeof COASTWATCH_CHL_VARIABLE | typeof COASTWATCH_KD_VARIABLE,
  lat: number,
  lon: number,
): Promise<CoastWatchProduct> {
  const last = parseCoastWatchCsv(
    await coastWatchCsv(
      fetcher,
      coastWatchPointUrl(dataset, variable, lat, lon, { kind: "last" }),
      signal,
    ),
    variable,
  );
  const end = last.samples[last.samples.length - 1]?.time ?? null;
  const page = coastWatchDatasetPage(dataset);
  if (!end) {
    return { ...last, dataset, partial: false, partialReason: null, page };
  }
  const startMs = Date.parse(end) - COASTWATCH_LOOKBACK_MS;
  if (!Number.isFinite(startMs)) {
    return { ...last, dataset, partial: true, partialReason: "window_unavailable", page };
  }
  try {
    const grid = parseCoastWatchCsv(
      await coastWatchCsv(
        fetcher,
        coastWatchPointUrl(dataset, variable, lat, lon, {
          kind: "range",
          start: coastWatchIso(startMs),
          end,
        }),
        signal,
      ),
      variable,
    );
    return { ...grid, dataset, partial: false, partialReason: null, page };
  } catch (error) {
    if (signal.aborted) throw error;
    if (error instanceof PartnerError) {
      return { ...last, dataset, partial: true, partialReason: "window_unavailable", page };
    }
    throw error;
  }
}

export function createCoastWatchChlRelay(store: RelayStore, fetcher?: Fetcher, now?: () => number) {
  return createPartnerRelay<CoastWatchQuery>(
    {
      source: "NOAA CoastWatch ERDDAP",
      normalize: normalizeCoastWatchRequest,
      ttlSeconds: () => TTL_SECONDS,
      timeoutMs: COASTWATCH_RELAY_TIMEOUT_MS,
      run: async (query, fetchImpl, signal) => {
        const chlorophyll = await readGrid(
          fetchImpl,
          signal,
          COASTWATCH_CHL_DATASET,
          COASTWATCH_CHL_VARIABLE,
          query.lat,
          query.lon,
        );
        const kd490 = query.sector
          ? await readGrid(
              fetchImpl,
              signal,
              query.sector,
              COASTWATCH_KD_VARIABLE,
              query.lat,
              query.lon,
            )
          : null;
        return {
          requested: query.requested,
          query: { lat: query.lat, lon: query.lon },
          chlorophyll,
          kd490,
          kd490Coverage: query.sector ? "sector" : "outside",
          sector: query.sector,
          windowDays: 45,
          attribution:
            "NOAA CoastWatch / NESDIS. NOAA-20 VIIRS chlorophyll (OC3) and S-NPP VIIRS Kd490.",
          sources: [chlorophyll.page, ...(kd490 ? [kd490.page] : [])],
          indicator: "favourable_conditions_only",
        };
      },
    },
    store,
    fetcher,
    now,
  );
}

let relay: ReturnType<typeof createCoastWatchChlRelay> | undefined;
export const coastWatchChlRelay = (request: Request) =>
  (relay ??= createCoastWatchChlRelay(sharedStore()))(request);
