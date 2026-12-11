import { createPartnerRelay, upstreamGet, sharedStore, type Fetcher } from "./partner-relay.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import {
  PartnerError,
  GNSS_CENTER,
  GNSS_FRAME,
  QUAKE_LIMIT,
  QUAKE_MIN_MAG,
  gnssSitesCacheKey,
  normalizeGnssRequest,
  normalizeQuakeRequest,
  normalizeStationRequest,
  parseFdsnStationText,
  parseGeoCsvPositions,
  parseGnssSites,
  parseQuakes,
  verticalVelocity,
} from "./geo-seismic";

const FDSN = "https://service.earthscope.org",
  UNAVCO = "https://web-services.unavco.org",
  QUAKES = "https://earthquake.usgs.gov";

export const createStationRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay(
    {
      source: "EarthScope FDSN station",
      normalize: normalizeStationRequest,
      ttlSeconds: () => 86400,
      timeoutMs: 15000,
      run: async (q, f, signal) => {
        const params = new URLSearchParams({
          latitude: String(q.lat),
          longitude: String(q.lon),
          maxradius: (q.radiusKm / 111.195).toFixed(4),
          level: "station",
          format: "text",
          nodata: "404",
        });
        const url = `${FDSN}/fdsnws/station/1/query?${params}`;
        const r = await upstreamGet(f, url, {
          origin: FDSN,
          accept: "text/plain",
          maxBytes: 1_000_000,
          signal,
          allow: [404],
          source: "EarthScope FDSN",
        });
        const parsed =
          r.status === 404
            ? { total: 0, stations: [], truncated: false }
            : parseFdsnStationText(r.text, q.lat, q.lon);
        return {
          ...parsed,
          query: { lat: q.lat, lon: q.lon, radiusKm: q.radiusKm },
          source: url,
          attribution: "EarthScope Consortium FDSN station service",
        };
      },
    },
    store,
    fetcher,
    now,
  );

const GNSS_SOURCE = "EarthScope GNSS (UNAVCO web services)";
export const GNSS_POSITION_SITES = 3;
const DISCOVERY_GRACE_MS = 7 * 86400000;
const GNSS_STATION_TIMEOUT_MS = 3_000;
type LocalSites = Map<string, { ids: string[]; expires: number }>;
function gnssError(error: PartnerError) {
  return Response.json(
    {
      error: {
        code: error.code,
        message: error.message,
        source: GNSS_SOURCE,
        retryable: error.status === 429 || error.status >= 500,
      },
    },
    { status: error.status, headers: { "Cache-Control": "no-store" } },
  );
}
function discoveredGnssIds(entry: RelayEntry | undefined): string[] {
  if (!entry) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(entry.text);
  } catch {
    return [];
  }
  const sites =
    parsed && typeof parsed === "object" && Array.isArray((parsed as { sites?: unknown }).sites)
      ? (parsed as { sites: unknown[] }).sites
      : [];
  const ids: string[] = [];
  for (const site of sites) {
    const id = site && typeof site === "object" ? (site as { id?: unknown }).id : undefined;
    if (typeof id === "string" && /^[A-Z0-9]{4}$/.test(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
function localApproved(local: LocalSites, lat: number, lon: number, site: string, now: number) {
  const hit = local.get(gnssSitesCacheKey(lat, lon));
  if (!hit || hit.expires <= now) return null;
  return hit.ids.slice(0, GNSS_POSITION_SITES).includes(site) ? site : null;
}
async function approvedGnssSite(
  store: RelayStore,
  lat: number,
  lon: number,
  site: string,
  now: number,
  local?: LocalSites,
) {
  const remembered = local ? localApproved(local, lat, lon, site, now) : null;
  if (remembered) return remembered;
  let entry: RelayEntry | undefined;
  try {
    entry = await store.get(gnssSitesCacheKey(lat, lon));
  } catch {
    throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
  }
  if (!entry || now - entry.expires > DISCOVERY_GRACE_MS) return null;
  // Server-chosen allowlist: only the nearest discovered sites the place card shows.
  return (
    discoveredGnssIds(entry)
      .slice(0, GNSS_POSITION_SITES)
      .find((id) => id === site) ?? null
  );
}
export const createGnssRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(120, 60_000),
) => {
  const local: LocalSites = new Map();
  const inner = createPartnerRelay(
    {
      source: GNSS_SOURCE,
      normalize: normalizeGnssRequest,
      ttlSeconds: () => 86400,
      timeoutMs: 25000,
      run: async (q, f, signal) => {
        if (q.kind === "sites") {
          const params = new URLSearchParams({
            ...Object.fromEntries(Object.entries(q.bbox).map(([k, v]) => [k, String(v)])),
            limit: "2000",
          });
          const url = `${UNAVCO}/gps/metadata/sites/v1?${params}`;
          const r = await upstreamGet(f, url, {
            origin: UNAVCO,
            accept: "text/csv",
            maxBytes: 3_000_000,
            signal,
            allow: [404],
            source: "GNSS metadata",
          });
          const parsed =
            r.status === 404 || !r.text.trim()
              ? { total: 0, sites: [] }
              : parseGnssSites(r.text, q.lat, q.lon);
          const ids = parsed.sites
            .map((site) => site.id)
            .filter((id): id is string => typeof id === "string" && /^[A-Z0-9]{4}$/.test(id))
            .slice(0, GNSS_POSITION_SITES);
          local.set(gnssSitesCacheKey(q.lat, q.lon), { ids, expires: now() + 86_400_000 });
          return {
            kind: "sites",
            ...parsed,
            query: { lat: q.lat, lon: q.lon, radiusKm: 100 },
            source: url,
            attribution: "EarthScope Consortium GNSS web services",
          };
        }
        const approved = await approvedGnssSite(store, q.lat, q.lon, q.site, now(), local);
        if (!approved)
          throw new PartnerError(
            "STATION_NOT_ALLOWED",
            403,
            "GNSS station was not discovered for this cell",
          );
        const params = new URLSearchParams({
          analysisCenter: GNSS_CENTER,
          referenceFrame: GNSS_FRAME.toLowerCase(),
          dataPostProcessing: "Cleaned",
        });
        const url = `${UNAVCO}/gps/data/position/${approved}/v3?${params}`;
        const r = await upstreamGet(f, url, {
          origin: UNAVCO,
          accept: "text/csv",
          maxBytes: 6_000_000,
          signal,
          allow: [404],
          source: "GNSS positions",
        });
        const page = `https://www.unavco.org/instrumentation/networks/status/nota/overview/${approved}`;
        if (r.status === 404)
          return {
            kind: "position",
            site: approved,
            frame: GNSS_FRAME,
            analysisCenter: GNSS_CENTER,
            epochs: 0,
            firstEpoch: null,
            lastEpoch: null,
            velocity: null,
            reason: "NO_SERIES",
            source: url,
            sitePage: page,
            attribution: "EarthScope Consortium GNSS web services",
          };
        const { frame, epochs } = parseGeoCsvPositions(r.text);
        if (frame && frame !== GNSS_FRAME)
          throw new PartnerError("PARSE_FAILURE", 502, "Unexpected GNSS reference frame");
        return {
          kind: "position",
          site: approved,
          frame: GNSS_FRAME,
          analysisCenter: GNSS_CENTER,
          component: "Up",
          ...verticalVelocity(epochs),
          source: url,
          sitePage: page,
          attribution: "EarthScope Consortium GNSS web services",
        };
      },
    },
    store,
    fetcher,
    now,
  );
  const withStationCap = (run: () => Promise<Response>) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Response>((resolve) => {
      timer = setTimeout(() => {
        resolve(gnssError(new PartnerError("TIMEOUT", 504, "GNSS station request timed out")));
      }, GNSS_STATION_TIMEOUT_MS);
    });
    const work = run().then(
      (response) => response,
      (error) =>
        gnssError(
          error instanceof PartnerError
            ? error
            : new PartnerError("UPSTREAM_OUTAGE", 502, "GNSS station request failed"),
        ),
    );
    return Promise.race([work, timeout]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  };
  return async (request: Request) => {
    let query: ReturnType<typeof normalizeGnssRequest>;
    try {
      query = normalizeGnssRequest(request);
    } catch {
      return inner(request);
    }
    if (query.kind !== "position") {
      if (!budget.take(request, now()))
        return gnssError(new PartnerError("RATE_LIMIT", 429, "Request budget exceeded"));
      return inner(request);
    }
    return withStationCap(async () => {
      let approved: string | null;
      try {
        approved = await approvedGnssSite(store, query.lat, query.lon, query.site, now(), local);
      } catch (error) {
        return gnssError(
          error instanceof PartnerError
            ? error
            : new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable"),
        );
      }
      if (!approved) {
        if (!budget.take(request, now()))
          return gnssError(new PartnerError("RATE_LIMIT", 429, "Request budget exceeded"));
        return gnssError(
          new PartnerError(
            "STATION_NOT_ALLOWED",
            403,
            "GNSS station was not discovered for this cell",
          ),
        );
      }
      if (!budget.take(request, now()))
        return gnssError(new PartnerError("RATE_LIMIT", 429, "Request budget exceeded"));
      return inner(request);
    });
  };
};

export const createQuakeRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) =>
  createPartnerRelay(
    {
      source: "USGS Earthquakes",
      normalize: normalizeQuakeRequest,
      ttlSeconds: () => 600,
      timeoutMs: 15000,
      run: async (q, f, signal) => {
        const start = new Date(now() - q.days * 86400000).toISOString().slice(0, 19);
        const params = new URLSearchParams({
          format: "geojson",
          minmagnitude: String(QUAKE_MIN_MAG),
          latitude: String(q.lat),
          longitude: String(q.lon),
          maxradiuskm: String(q.radiusKm),
          starttime: start,
          orderby: "time",
          limit: String(QUAKE_LIMIT),
        });
        const url = `${QUAKES}/fdsnws/event/1/query?${params}`;
        const r = await upstreamGet(f, url, {
          origin: QUAKES,
          accept: "application/geo+json",
          maxBytes: 2_000_000,
          signal,
          allow: [204],
          source: "USGS Earthquakes",
        });
        const events = r.status === 204 ? [] : parseQuakes(JSON.parse(r.text));
        return {
          events,
          truncated: events.length === QUAKE_LIMIT,
          query: {
            lat: q.lat,
            lon: q.lon,
            radiusKm: q.radiusKm,
            days: q.days,
            minMagnitude: QUAKE_MIN_MAG,
            startTime: `${start}Z`,
          },
          source: url,
          attribution: "USGS Earthquake Hazards Program",
        };
      },
    },
    store,
    fetcher,
    now,
  );

let relays:
  | {
      stations: ReturnType<typeof createStationRelay>;
      gnss: ReturnType<typeof createGnssRelay>;
      quakes: ReturnType<typeof createQuakeRelay>;
    }
  | undefined;
const get = () =>
  (relays ??= {
    stations: createStationRelay(sharedStore()),
    gnss: createGnssRelay(sharedStore()),
    quakes: createQuakeRelay(sharedStore()),
  });
export const stationRelay = (r: Request) => get().stations(r);
export const gnssRelay = (r: Request) => get().gnss(r);
export const quakeRelay = (r: Request) => get().quakes(r);
