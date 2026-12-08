// Same-origin Macrostrat map-unit relay. The server chooses lat/lng. source_id is resolved later
// from success.refs; this relay returns the parsed units and does not fill empty lithology.
import { PartnerError } from "./geo-seismic";
import {
  PORT_CALL_CACHE_TTL_SECONDS,
  PORT_CALL_TIMEOUT_MS,
  macrostratMapUrl,
} from "./bi-relay-policy";
import { parseMacrostrat } from "./port-call";
import { createMemoryRelayStore, type RelayStore } from "./relay-store";
import { sharedStore, type Fetcher } from "./partner-relay.server";
import { createPortCallRelay, portCallGet, readPortCallPoint } from "./port-call-http.server";

const MAX_BYTES = 500_000;

interface MacrostratQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  key: string;
}

function normalize(request: Request): MacrostratQuery {
  const point = readPortCallPoint(request, "/api/macrostrat", ["lat", "lon"]);
  return { ...point, key: `macrostrat:v1:${point.sampled.lat}:${point.sampled.lon}` };
}

async function run(
  query: MacrostratQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const sourceUrl = macrostratMapUrl(query.sampled.lat, query.sampled.lon);
  let upstream;
  try {
    upstream = await portCallGet(fetcher, sourceUrl, signal, MAX_BYTES);
  } catch (error) {
    if (error instanceof PartnerError) throw error;
    throw new PartnerError("UPSTREAM_OUTAGE", 502, "Macrostrat is unavailable");
  }
  if (upstream.status !== 200) {
    return {
      available: false,
      reason: `http_${upstream.status}`,
      requested: query.requested,
      sampled: query.sampled,
      sourceUrl,
      units: [],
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
      units: [],
    };
  }
  const parsed = parseMacrostrat(body);
  return {
    available: parsed.available,
    reason: parsed.reason,
    requested: query.requested,
    sampled: query.sampled,
    sourceUrl,
    units: parsed.units,
  };
}

export function createMacrostratRelay(
  store: RelayStore = createMemoryRelayStore(),
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPortCallRelay(
    {
      source: "Macrostrat",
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

let shared: ReturnType<typeof createMacrostratRelay> | undefined;
export const macrostratRelay = (request: Request) =>
  (shared ??= createMacrostratRelay(sharedStore()))(request);
