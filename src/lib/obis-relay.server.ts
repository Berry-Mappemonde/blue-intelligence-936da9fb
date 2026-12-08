// Same-origin OBIS relay: checklist, checklist?redlist=true, and a bounded occurrence page.
// Category and the per-record licence string are copied through. The geometry is a server small bbox.
import { PartnerError } from "./geo-seismic";
import {
  OBIS_CHECKLIST_SIZE,
  OBIS_OCCURRENCE_SIZE,
  PORT_CALL_CACHE_TTL_SECONDS,
  PORT_CALL_TIMEOUT_MS,
  obisBbox,
  obisChecklistUrl,
  obisOccurrenceUrl,
  obisRedlistUrl,
} from "./bi-relay-policy";
import { parseObisChecklist, parseObisOccurrences } from "./port-call";
import { createMemoryRelayStore, type RelayStore } from "./relay-store";
import { sharedStore, type Fetcher } from "./partner-relay.server";
import {
  createPortCallRelay,
  portCallGet,
  readPortCallPoint,
  type UpstreamBody,
} from "./port-call-http.server";

const MAX_BYTES = 1_500_000;

interface ObisQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  key: string;
}

function normalize(request: Request): ObisQuery {
  const point = readPortCallPoint(request, "/api/obis", ["lat", "lon"]);
  return { ...point, key: `obis:v1:${point.sampled.lat}:${point.sampled.lon}` };
}

async function readJson(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal,
): Promise<{ status: number; body: unknown; reason: string | null }> {
  let upstream: UpstreamBody;
  try {
    upstream = await portCallGet(fetcher, url, signal, MAX_BYTES);
  } catch (error) {
    if (error instanceof PartnerError && error.code === "TIMEOUT") throw error;
    return { status: 502, body: null, reason: "upstream_outage" };
  }
  if (upstream.status !== 200)
    return { status: upstream.status, body: null, reason: `http_${upstream.status}` };
  try {
    return { status: 200, body: JSON.parse(upstream.text), reason: null };
  } catch {
    return { status: 200, body: null, reason: "not_json" };
  }
}

async function run(
  query: ObisQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const checklistUrl = obisChecklistUrl(query.sampled.lat, query.sampled.lon);
  const redlistUrl = obisRedlistUrl(query.sampled.lat, query.sampled.lon);
  const occurrenceUrl = obisOccurrenceUrl(query.sampled.lat, query.sampled.lon);
  const [checklistRaw, redlistRaw, occurrenceRaw] = await Promise.all([
    readJson(fetcher, checklistUrl, signal),
    readJson(fetcher, redlistUrl, signal),
    readJson(fetcher, occurrenceUrl, signal),
  ]);
  const checklist = checklistRaw.body
    ? parseObisChecklist(checklistRaw.body, false)
    : { available: false, reason: checklistRaw.reason, total: null, results: [] };
  const redlist = redlistRaw.body
    ? parseObisChecklist(redlistRaw.body, true)
    : { available: false, reason: redlistRaw.reason, total: null, results: [] };
  const occurrences = occurrenceRaw.body
    ? parseObisOccurrences(occurrenceRaw.body)
    : { available: false, reason: occurrenceRaw.reason, total: null, results: [] };
  const available = checklist.available || redlist.available;
  return {
    available,
    reason: available ? null : (redlist.reason ?? checklist.reason),
    requested: query.requested,
    sampled: query.sampled,
    bbox: obisBbox(query.sampled.lat, query.sampled.lon),
    checklist: {
      ...checklist,
      sourceUrl: checklistUrl,
      partial: checklist.total != null && checklist.results.length < checklist.total,
      size: Number(OBIS_CHECKLIST_SIZE),
    },
    redlist: {
      ...redlist,
      sourceUrl: redlistUrl,
      partial: redlist.total != null && redlist.results.length < redlist.total,
      size: Number(OBIS_CHECKLIST_SIZE),
    },
    occurrences: {
      ...occurrences,
      sourceUrl: occurrenceUrl,
      partial: occurrences.total != null && occurrences.results.length < occurrences.total,
      size: Number(OBIS_OCCURRENCE_SIZE),
    },
  };
}

export function createObisRelay(
  store: RelayStore = createMemoryRelayStore(),
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPortCallRelay(
    {
      source: "OBIS",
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

let shared: ReturnType<typeof createObisRelay> | undefined;
export const obisRelay = (request: Request) => (shared ??= createObisRelay(sharedStore()))(request);
