// Same-origin Overpass relay. The server builds one fixed query per tag family.
// Primary overpass-api.de 502/timeout/HTML/missing elements falls back to overpass.openstreetmap.fr.
import { PartnerError } from "./geo-seismic";
import {
  OVERPASS_GROUPS,
  OVERPASS_ORIGINS,
  OVERPASS_PRIMARY_TIMEOUT_MS,
  OVERPASS_RADIUS_M,
  OVERPASS_TIMEOUT_MS,
  PORT_CALL_CACHE_TTL_SECONDS,
  overpassInterpreterUrl,
  type OverpassFamily,
  type OverpassGroup,
} from "./bi-relay-policy";
import { interpretOverpass, type OverpassPoi } from "./port-call";
import { createMemoryRelayStore } from "./relay-store";
import type { RelayStore } from "./relay-store";
import { sharedStore, type Fetcher } from "./partner-relay.server";
import {
  createPortCallRelay,
  portCallGet,
  readPortCallPoint,
  type UpstreamBody,
} from "./port-call-http.server";

const MAX_BYTES = 1_000_000;

export interface OverpassQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  group: OverpassGroup;
  key: string;
}

export function normalizeOverpassRequest(request: Request): OverpassQuery {
  const point = readPortCallPoint(request, "/api/overpass", ["lat", "lon", "group"]);
  const group = new URL(request.url).searchParams.get("group") ?? "";
  if (!(group in OVERPASS_GROUPS))
    throw new PartnerError("INVALID_INPUT", 400, "Invalid Overpass group");
  return {
    ...point,
    group: group as OverpassGroup,
    key: `overpass:v1:${group}:${point.sampled.lat}:${point.sampled.lon}`,
  };
}

async function readHost(
  fetcher: Fetcher,
  url: string,
  parent: AbortSignal,
  timeoutMs: number,
): Promise<UpstreamBody | { timeout: true }> {
  if (parent.aborted) throw new PartnerError("TIMEOUT", 504, "Overpass request timed out");
  const controller = new AbortController();
  const onParent = () => controller.abort();
  parent.addEventListener("abort", onParent);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await portCallGet(fetcher, url, controller.signal, MAX_BYTES);
  } catch (error) {
    if (parent.aborted || (controller.signal.aborted && parent.aborted)) {
      throw new PartnerError("TIMEOUT", 504, "Overpass request timed out");
    }
    if (controller.signal.aborted) return { timeout: true };
    if (
      error instanceof PartnerError &&
      (error.code === "UPSTREAM_OUTAGE" || error.code === "UPSTREAM_REDIRECT")
    ) {
      return { status: 502, text: "" };
    }
    throw error;
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", onParent);
  }
}

export async function fetchOverpassFamily(
  family: OverpassFamily,
  lat: number,
  lon: number,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<{
  family: OverpassFamily;
  available: boolean;
  reason: string | null;
  host: string | null;
  fallback: boolean;
  elements: OverpassPoi[] | null;
}> {
  const primaryUrl = overpassInterpreterUrl(OVERPASS_ORIGINS.primary, family, lat, lon);
  const primary = await readHost(fetcher, primaryUrl, signal, OVERPASS_PRIMARY_TIMEOUT_MS);
  const primaryRead =
    "timeout" in primary
      ? { available: false, reason: "timeout", elements: null }
      : interpretOverpass(primary.status, primary.text);
  if (primaryRead.available) {
    return {
      family,
      available: true,
      reason: null,
      host: "overpass-api.de",
      fallback: false,
      elements: primaryRead.elements,
    };
  }
  const fallbackUrl = overpassInterpreterUrl(OVERPASS_ORIGINS.fallback, family, lat, lon);
  const fallback = await readHost(fetcher, fallbackUrl, signal, OVERPASS_TIMEOUT_MS);
  const fallbackRead =
    "timeout" in fallback
      ? { available: false, reason: "timeout", elements: null }
      : interpretOverpass(fallback.status, fallback.text);
  if (fallbackRead.available) {
    return {
      family,
      available: true,
      reason: null,
      host: "overpass.openstreetmap.fr",
      fallback: true,
      elements: fallbackRead.elements,
    };
  }
  return {
    family,
    available: false,
    reason: fallbackRead.reason ?? primaryRead.reason,
    host: "overpass.openstreetmap.fr",
    fallback: true,
    elements: null,
  };
}

async function run(
  query: OverpassQuery,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  const families = await Promise.all(
    OVERPASS_GROUPS[query.group].map((family) =>
      fetchOverpassFamily(family, query.sampled.lat, query.sampled.lon, fetcher, signal),
    ),
  );
  return {
    group: query.group,
    requested: query.requested,
    sampled: query.sampled,
    radiusM: OVERPASS_RADIUS_M,
    families,
  };
}

export function createOverpassRelay(
  store: RelayStore = createMemoryRelayStore(),
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  return createPortCallRelay(
    {
      source: "Overpass",
      timeoutMs: OVERPASS_TIMEOUT_MS,
      ttlSeconds: PORT_CALL_CACHE_TTL_SECONDS,
      normalize: normalizeOverpassRequest,
      run,
      cacheable: (body) => {
        const families = body["families"];
        return (
          Array.isArray(families) &&
          families.length > 0 &&
          families.every((family) => {
            const row = family as { available?: boolean };
            return row.available === true;
          })
        );
      },
    },
    store,
    fetcher,
    now,
  );
}

let shared: ReturnType<typeof createOverpassRelay> | undefined;
export const overpassRelay = (request: Request) =>
  (shared ??= createOverpassRelay(sharedStore()))(request);
