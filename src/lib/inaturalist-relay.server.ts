// Same-origin iNaturalist species_counts relay. Taxon is fixed to Plantae (47126) within 5 km.
import { PartnerError } from "./geo-seismic";
import {
  INATURALIST_PER_PAGE,
  INATURALIST_PLANTAE_TAXON_ID,
  INATURALIST_RADIUS_KM,
  PORT_CALL_CACHE_TTL_SECONDS,
  PORT_CALL_TIMEOUT_MS,
  inaturalistSpeciesCountsUrl,
  type WikiLang,
} from "./bi-relay-policy";
import { parseInaturalistSpeciesCounts } from "./port-call";
import { createMemoryRelayStore, type RelayStore } from "./relay-store";
import { sharedStore, type Fetcher } from "./partner-relay.server";
import { createPortCallRelay, portCallGet, readPortCallPoint } from "./port-call-http.server";

const MAX_BYTES = 1_000_000;

interface InatQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  lang: WikiLang;
  key: string;
}

function normalize(request: Request): InatQuery {
  const point = readPortCallPoint(request, "/api/inaturalist", ["lat", "lon", "lang"]);
  const lang = new URL(request.url).searchParams.get("lang") ?? "en";
  if (lang !== "en" && lang !== "fr")
    throw new PartnerError("INVALID_INPUT", 400, "Invalid language");
  return {
    ...point,
    lang,
    key: `inaturalist:v1:${lang}:${point.sampled.lat}:${point.sampled.lon}`,
  };
}

async function run(
  query: InatQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const sourceUrl = inaturalistSpeciesCountsUrl(query.lang, query.sampled.lat, query.sampled.lon);
  const upstream = await portCallGet(fetcher, sourceUrl, signal, MAX_BYTES);
  if (upstream.status !== 200) {
    return {
      available: false,
      reason: `http_${upstream.status}`,
      requested: query.requested,
      sampled: query.sampled,
      sourceUrl,
      taxonId: Number(INATURALIST_PLANTAE_TAXON_ID),
      radiusKm: Number(INATURALIST_RADIUS_KM),
      total: null,
      partial: false,
      results: [],
    };
  }
  let body: unknown;
  try {
    body = JSON.parse(upstream.text);
  } catch {
    return {
      available: false,
      reason: "not_json",
      requested: query.requested,
      sampled: query.sampled,
      sourceUrl,
      taxonId: Number(INATURALIST_PLANTAE_TAXON_ID),
      radiusKm: Number(INATURALIST_RADIUS_KM),
      total: null,
      partial: false,
      results: [],
    };
  }
  const parsed = parseInaturalistSpeciesCounts(body);
  return {
    available: parsed.available,
    reason: parsed.reason,
    requested: query.requested,
    sampled: query.sampled,
    sourceUrl,
    taxonId: Number(INATURALIST_PLANTAE_TAXON_ID),
    radiusKm: Number(INATURALIST_RADIUS_KM),
    total: parsed.total,
    partial: parsed.total != null && parsed.results.length < parsed.total,
    pageSize: Number(INATURALIST_PER_PAGE),
    results: parsed.results,
  };
}

export function createInaturalistRelay(
  store: RelayStore = createMemoryRelayStore(),
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPortCallRelay(
    {
      source: "iNaturalist",
      timeoutMs: PORT_CALL_TIMEOUT_MS,
      ttlSeconds: PORT_CALL_CACHE_TTL_SECONDS,
      normalize,
      run,
      cacheable: (body) => body["available"] === true,
    },
    store,
    fetcher,
    now,
  );
}

let shared: ReturnType<typeof createInaturalistRelay> | undefined;
export const inaturalistRelay = (request: Request) =>
  (shared ??= createInaturalistRelay(sharedStore()))(request);
