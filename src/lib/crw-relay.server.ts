import { PartnerError } from "./geo-seismic";
import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import {
  COASTWATCH_ORIGIN,
  CORALTEMP_DATASET,
  CORALTEMP_VARIABLE,
  CRW_ORIGIN,
  CRW_STATIONS,
  CRW_TIMEOUT_MS,
  CRW_TTL_SECONDS,
  SCIENTIFIC_LIMIT,
  assertCrwUpstreamUrl,
  coralTempLatestUrl,
  coralTempNote,
  crwStationFileUrl,
  normalizeCrwRequest,
  parseCoralTempCsv,
  parseCrwText,
  type CrwQuery,
} from "./marine-heatwave";

const CRW_MAX_BYTES = 4_000_000;
const CORALTEMP_MAX_BYTES = 1_000_000;

function outsideBody(query: CrwQuery): Record<string, unknown> {
  return {
    available: false,
    reason: "outside-coverage",
    station: null,
    distanceKm: query.distanceKm,
    metadata: null,
    series: [],
    coralTemp: null,
    scientificLimit: SCIENTIFIC_LIMIT,
    hosts: ["coralreefwatch.noaa.gov", "coastwatch.noaa.gov"],
  };
}

async function run(
  query: CrwQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  if (query.reason !== "ok" || !query.stationId) return outsideBody(query);
  const station = CRW_STATIONS[query.stationId];
  const fileUrl = crwStationFileUrl(query.stationId);
  const gridUrl = coralTempLatestUrl(query.stationId);
  assertCrwUpstreamUrl(fileUrl);
  assertCrwUpstreamUrl(gridUrl);
  const [fileResult, gridResult] = await Promise.allSettled([
    upstreamGet(fetcher, fileUrl, {
      origin: CRW_ORIGIN,
      accept: "text/plain,*/*",
      maxBytes: CRW_MAX_BYTES,
      signal,
      source: "NOAA CRW",
    }),
    upstreamGet(fetcher, gridUrl, {
      origin: COASTWATCH_ORIGIN,
      accept: "text/csv,*/*",
      maxBytes: CORALTEMP_MAX_BYTES,
      signal,
      source: "NOAA CoralTemp",
    }),
  ]);
  if (fileResult.status === "rejected") throw fileResult.reason;
  const parsed = parseCrwText(fileResult.value.text);
  const note = coralTempNote();
  const coralBase = {
    datasetId: CORALTEMP_DATASET,
    variable: CORALTEMP_VARIABLE,
    url: gridUrl,
    unit: "°C",
    noteEn: note.en,
    noteFr: note.fr,
  };
  const coralTemp =
    gridResult.status === "fulfilled"
      ? { ...coralBase, ...parseCoralTempCsv(gridResult.value.text) }
      : {
          ...coralBase,
          time: null,
          lat: null,
          lon: null,
          sst: null,
          reason:
            gridResult.reason instanceof PartnerError ? gridResult.reason.code : "UPSTREAM_OUTAGE",
        };
  return {
    available: true,
    reason: null,
    station: {
      id: station.id,
      name: station.name,
      lat: station.lat,
      lon: station.lon,
      fileUrl,
      pixelLat: station.pixelLat,
      pixelLon: station.pixelLon,
    },
    distanceKm: query.distanceKm,
    metadata: parsed.metadata,
    series: parsed.rows,
    coralTemp,
    scientificLimit: SCIENTIFIC_LIMIT,
    hosts: ["coralreefwatch.noaa.gov", "coastwatch.noaa.gov"],
  };
}

export function createCrwRelay(
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPartnerRelay(
    {
      source: "NOAA CRW",
      normalize: normalizeCrwRequest,
      ttlSeconds: () => CRW_TTL_SECONDS,
      timeoutMs: CRW_TIMEOUT_MS,
      run,
    },
    store,
    fetcher,
    now,
  );
}

let relay: ReturnType<typeof createCrwRelay> | undefined;
export const crwRelay = (request: Request) => (relay ??= createCrwRelay(sharedStore()))(request);
