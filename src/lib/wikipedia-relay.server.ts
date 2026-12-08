// Same-origin Wikipedia GeoSearch (5 km) plus REST page summaries. EN and FR use fixed hosts.
// Pages without coordinates and a summary that links content_urls.desktop.page are dropped.
import { PartnerError } from "./geo-seismic";
import {
  PORT_CALL_CACHE_TTL_SECONDS,
  PORT_CALL_TIMEOUT_MS,
  RelayError,
  wikipediaGeoSearchUrl,
  wikipediaSummaryUrl,
  type WikiLang,
} from "./bi-relay-policy";
import {
  mergeWikipedia,
  parseWikipediaGeoSearch,
  parseWikipediaSummary,
  type WikiSummary,
} from "./port-call";
import { createMemoryRelayStore, type RelayStore } from "./relay-store";
import { sharedStore, type Fetcher } from "./partner-relay.server";
import { createPortCallRelay, portCallGet, readPortCallPoint } from "./port-call-http.server";

const MAX_BYTES = 400_000;

interface WikiQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  lang: WikiLang;
  key: string;
}

function normalize(request: Request): WikiQuery {
  const point = readPortCallPoint(request, "/api/wikipedia", ["lat", "lon", "lang"]);
  const lang = new URL(request.url).searchParams.get("lang") ?? "en";
  if (lang !== "en" && lang !== "fr")
    throw new PartnerError("INVALID_INPUT", 400, "Invalid language");
  return { ...point, lang, key: `wikipedia:v1:${lang}:${point.sampled.lat}:${point.sampled.lon}` };
}

async function run(
  query: WikiQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const geoUrl = wikipediaGeoSearchUrl(query.lang, query.sampled.lat, query.sampled.lon);
  const geo = await portCallGet(fetcher, geoUrl, signal, MAX_BYTES);
  if (geo.status !== 200) {
    return {
      available: false,
      reason: `http_${geo.status}`,
      lang: query.lang,
      requested: query.requested,
      sampled: query.sampled,
      radiusM: 5000,
      items: [],
      dropped: 0,
    };
  }
  let geoBody: unknown;
  try {
    geoBody = JSON.parse(geo.text);
  } catch {
    return {
      available: false,
      reason: "not_json",
      lang: query.lang,
      requested: query.requested,
      sampled: query.sampled,
      radiusM: 5000,
      items: [],
      dropped: 0,
    };
  }
  const hits = parseWikipediaGeoSearch(geoBody);
  if (!hits.available) {
    return {
      available: false,
      reason: hits.reason,
      lang: query.lang,
      requested: query.requested,
      sampled: query.sampled,
      radiusM: 5000,
      items: [],
      dropped: 0,
    };
  }
  const summaries = new Map<string, WikiSummary | null>();
  await Promise.all(
    hits.hits.map(async (hit) => {
      let summaryUrl: string;
      try {
        summaryUrl = wikipediaSummaryUrl(query.lang, hit.title);
      } catch (error) {
        if (error instanceof RelayError) {
          summaries.set(hit.title, null);
          return;
        }
        throw error;
      }
      try {
        const summary = await portCallGet(fetcher, summaryUrl, signal, MAX_BYTES);
        if (summary.status !== 200) {
          summaries.set(hit.title, null);
          return;
        }
        summaries.set(hit.title, parseWikipediaSummary(JSON.parse(summary.text)));
      } catch {
        summaries.set(hit.title, null);
      }
    }),
  );
  const items = mergeWikipedia(hits.hits, summaries);
  return {
    available: true,
    reason: null,
    lang: query.lang,
    requested: query.requested,
    sampled: query.sampled,
    radiusM: 5000,
    items,
    dropped: hits.hits.length - items.length,
  };
}

export function createWikipediaRelay(
  store: RelayStore = createMemoryRelayStore(),
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPortCallRelay(
    {
      source: "Wikipedia",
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

let shared: ReturnType<typeof createWikipediaRelay> | undefined;
export const wikipediaRelay = (request: Request) =>
  (shared ??= createWikipediaRelay(sharedStore()))(request);
