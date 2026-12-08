import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import {
  NCEI_ATTRIBUTION,
  parseNceiEventPage,
  parseNceiRunupPage,
  rankBenchmarks,
  type NceiPage,
} from "./ncei-tsunami";

const NCEI = "https://www.ngdc.noaa.gov";
const USGS = "https://earthquake.usgs.gov";
const NCEI_PATH = "/hazel/hazard-service/api/v1/tsunamis";
const MAX_NCEI_PAGES = 5;
const DAY_SECONDS = 86400;
const KNOWN_EVENT_TTL_MS = 30 * DAY_SECONDS * 1000;
// Run-ups are only relayed for NCEI events this server already returned from a place (bbox) query,
// so callers cannot make the app fetch arbitrary NCEI records.
const knownEventKey = (id: number) => `ncei:known-event:v1:${id}`;
// Same rule for USGS detail: only event ids returned by a hazard (bbox) query are relayed.
const knownQuakeKey = (id: string) => `usgs:known-quake:v1:${id}`;

interface Bbox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}
type NceiQuery =
  ({ kind: "events"; key: string } & Bbox) | { kind: "runups"; key: string; runupsFor: number };
interface HazardQuery extends Bbox {
  minMag: number;
  start: string;
  key: string;
}
interface DetailQuery {
  eventid: string;
  key: string;
}

function guard(request: Request, path: string): URL {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== path) throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  return url;
}
function strictParams(url: URL, allowed: string[]): void {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
  }
}
function finiteNumber(raw: string | null, name: string): number {
  if (raw == null || !raw.trim())
    throw new PartnerError("INVALID_INPUT", 400, `${name} is required`);
  const value = Number(raw);
  if (!Number.isFinite(value))
    throw new PartnerError("INVALID_INPUT", 400, `${name} must be a finite number`);
  return value;
}
function bbox(url: URL): Bbox {
  const value = {
    minLat: finiteNumber(url.searchParams.get("minLat"), "minLat"),
    maxLat: finiteNumber(url.searchParams.get("maxLat"), "maxLat"),
    minLon: finiteNumber(url.searchParams.get("minLon"), "minLon"),
    maxLon: finiteNumber(url.searchParams.get("maxLon"), "maxLon"),
  };
  if (value.minLat < -90 || value.maxLat > 90 || value.minLon < -180 || value.maxLon > 180)
    throw new PartnerError("INVALID_INPUT", 400, "Bounding box is outside geographic bounds");
  if (value.minLat >= value.maxLat || value.minLon >= value.maxLon)
    throw new PartnerError("INVALID_INPUT", 400, "Bounding box minima must be less than maxima");
  if (value.maxLat - value.minLat > 40 || value.maxLon - value.minLon > 40)
    throw new PartnerError("INVALID_INPUT", 400, "Bounding box spans must not exceed 40 degrees");
  return value;
}
const bboxKey = (q: Bbox) => `${q.minLat},${q.maxLat},${q.minLon},${q.maxLon}`;
const bboxParams = (q: Bbox) => ({
  minLatitude: String(q.minLat),
  maxLatitude: String(q.maxLat),
  minLongitude: String(q.minLon),
  maxLongitude: String(q.maxLon),
});

export function normalizeNceiRequest(request: Request): NceiQuery {
  const url = guard(request, "/api/ncei-tsunamis");
  if (url.searchParams.has("runupsFor")) {
    strictParams(url, ["runupsFor"]);
    const raw = url.searchParams.get("runupsFor")!;
    if (!/^[1-9]\d*$/.test(raw))
      throw new PartnerError(
        "INVALID_INPUT",
        400,
        "runupsFor must be a positive integer NCEI tsunami event id",
      );
    const runupsFor = Number(raw);
    if (!Number.isSafeInteger(runupsFor))
      throw new PartnerError("INVALID_INPUT", 400, "runupsFor is too large");
    return { kind: "runups", runupsFor, key: `ncei:runups:v1:${runupsFor}` };
  }
  const names = ["minLat", "maxLat", "minLon", "maxLon"];
  strictParams(url, names);
  const box = bbox(url);
  return { kind: "events", ...box, key: `ncei:events:v1:${bboxKey(box)}` };
}

function isoDate(raw: string | null): string {
  const value = raw ?? "1900-01-01";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new PartnerError("INVALID_INPUT", 400, "start must be an ISO date (YYYY-MM-DD)");
  const time = Date.parse(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== value ||
    value < "1900-01-01"
  ) {
    throw new PartnerError(
      "INVALID_INPUT",
      400,
      "start must be a valid date on or after 1900-01-01",
    );
  }
  return value;
}
export function normalizeHazardQuakeRequest(request: Request): HazardQuery {
  const url = guard(request, "/api/usgs-quakes-hazard");
  strictParams(url, ["minLat", "maxLat", "minLon", "maxLon", "minMag", "start"]);
  const box = bbox(url);
  const rawMag = url.searchParams.get("minMag");
  const magnitude = rawMag == null ? 6 : finiteNumber(rawMag, "minMag");
  const minMag = Math.min(9.5, Math.max(4.5, magnitude));
  const start = isoDate(url.searchParams.get("start"));
  return { ...box, minMag, start, key: `usgs:quakes-hazard:v1:${bboxKey(box)}:${minMag}:${start}` };
}
export function normalizeQuakeDetailRequest(request: Request): DetailQuery {
  const url = guard(request, "/api/usgs-quake");
  strictParams(url, ["eventid"]);
  const eventid = url.searchParams.get("eventid") ?? "";
  if (!/^[a-z]{2,10}[0-9a-z]{4,20}$/.test(eventid))
    throw new PartnerError("INVALID_INPUT", 400, "Invalid USGS eventid");
  return { eventid, key: `usgs:quake-detail:v1:${eventid}` };
}

async function pagedNcei<T>(
  fetcher: Fetcher,
  signal: AbortSignal,
  makeUrl: (page: number) => string,
  parse: (value: unknown) => NceiPage<T>,
  source: string,
): Promise<{
  items: T[];
  totalPages: number;
  totalItems: number | null;
  truncated: boolean;
  pages: string[];
}> {
  const items: T[] = [],
    pages: string[] = [];
  let page = 1,
    totalPages = 1,
    totalItems: number | null = null;
  do {
    const url = makeUrl(page);
    const response = await upstreamGet(fetcher, url, {
      origin: NCEI,
      accept: "application/json",
      maxBytes: 3_000_000,
      signal,
      source,
    });
    const parsed = parse(JSON.parse(response.text));
    items.push(...parsed.items);
    pages.push(url);
    totalPages = parsed.totalPages;
    totalItems = parsed.totalItems;
    page += 1;
  } while (page <= totalPages && page <= MAX_NCEI_PAGES);
  return { items, totalPages, totalItems, truncated: totalPages > MAX_NCEI_PAGES, pages };
}

export const createNceiTsunamiRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay<NceiQuery>(
    {
      source: "NOAA NCEI tsunamis",
      normalize: normalizeNceiRequest,
      ttlSeconds: () => DAY_SECONDS,
      timeoutMs: 15000,
      run: async (q, f, signal) => {
        if (q.kind === "runups") {
          let known;
          try {
            known = await store.get(knownEventKey(q.runupsFor));
          } catch {
            throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
          }
          if (!known || known.expires <= (now ?? Date.now)())
            throw new PartnerError(
              "EVENT_NOT_ALLOWED",
              403,
              "Run-ups are only available for NCEI events returned by a place query",
            );
          const result = await pagedNcei(
            f,
            signal,
            (page) =>
              `${NCEI}${NCEI_PATH}/runups?${new URLSearchParams({ tsunamiEventId: String(q.runupsFor), page: String(page) })}`,
            parseNceiRunupPage,
            "NOAA NCEI run-ups",
          );
          return {
            kind: q.kind,
            runups: result.items,
            query: { runupsFor: q.runupsFor },
            totalPages: result.totalPages,
            totalItems: result.totalItems,
            truncated: result.truncated,
            source: result.pages[0] ?? null,
            pages: result.pages,
            attribution: NCEI_ATTRIBUTION,
          };
        }
        const result = await pagedNcei(
          f,
          signal,
          (page) =>
            `${NCEI}${NCEI_PATH}/events?${new URLSearchParams({ ...bboxParams(q), page: String(page) })}`,
          parseNceiEventPage,
          "NOAA NCEI tsunami events",
        );
        const expires = (now ?? Date.now)() + KNOWN_EVENT_TTL_MS;
        const ids = [
          ...new Set(
            result.items
              .map((event) => (event as { id?: unknown }).id)
              .filter((id): id is number => Number.isSafeInteger(id)),
          ),
        ];
        await Promise.all(
          ids.map((id) =>
            store
              .set(knownEventKey(id), { text: "1", status: 200, headers: [], expires })
              .catch(() => undefined),
          ),
        );
        return {
          kind: q.kind,
          events: result.items,
          benchmarks: rankBenchmarks(result.items),
          query: { minLat: q.minLat, maxLat: q.maxLat, minLon: q.minLon, maxLon: q.maxLon },
          totalPages: result.totalPages,
          totalItems: result.totalItems,
          truncated: result.truncated,
          source: result.pages[0] ?? null,
          pages: result.pages,
          attribution: NCEI_ATTRIBUTION,
        };
      },
    },
    store,
    fetcher,
    now,
  );

export interface HazardQuake {
  id: string;
  time: string;
  lat: number;
  lon: number;
  depthKm: number;
  mag: number;
  magType: string | null;
}
function parseHazardQuakes(value: unknown): HazardQuake[] {
  if (
    !value ||
    typeof value !== "object" ||
    (value as { type?: unknown }).type !== "FeatureCollection" ||
    !Array.isArray((value as { features?: unknown }).features)
  ) {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS earthquake collection");
  }
  return (value as { features: unknown[] }).features.map((feature) => {
    const f = feature as {
      id?: unknown;
      properties?: Record<string, unknown>;
      geometry?: { coordinates?: unknown };
    };
    const p = f.properties ?? {},
      coordinates = Array.isArray(f.geometry?.coordinates) ? f.geometry.coordinates : [];
    if (
      typeof f.id !== "string" ||
      typeof p["time"] !== "number" ||
      !Number.isFinite(p["time"]) ||
      typeof p["mag"] !== "number" ||
      !Number.isFinite(p["mag"]) ||
      typeof coordinates[0] !== "number" ||
      typeof coordinates[1] !== "number" ||
      typeof coordinates[2] !== "number"
    ) {
      throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS earthquake feature");
    }
    return {
      id: f.id,
      time: new Date(p["time"]).toISOString(),
      lon: coordinates[0],
      lat: coordinates[1],
      depthKm: coordinates[2],
      mag: p["mag"],
      magType: typeof p["magType"] === "string" ? p["magType"] : null,
    };
  });
}

export const createHazardQuakeRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay<HazardQuery>(
    {
      source: "USGS hazard earthquakes",
      normalize: normalizeHazardQuakeRequest,
      ttlSeconds: () => DAY_SECONDS,
      timeoutMs: 25000,
      run: async (q, f, signal) => {
        const params = new URLSearchParams({
          format: "geojson",
          orderby: "time-asc",
          limit: "20000",
          maxdepth: "100",
          minmagnitude: String(q.minMag),
          starttime: q.start,
          minlatitude: String(q.minLat),
          maxlatitude: String(q.maxLat),
          minlongitude: String(q.minLon),
          maxlongitude: String(q.maxLon),
        });
        const url = `${USGS}/fdsnws/event/1/query?${params}`;
        const response = await upstreamGet(f, url, {
          origin: USGS,
          accept: "application/geo+json",
          maxBytes: 25_000_000,
          signal,
          allow: [204],
          source: "USGS hazard earthquakes",
        });
        const events = response.status === 204 ? [] : parseHazardQuakes(JSON.parse(response.text));
        const knownExpires = (now ?? Date.now)() + KNOWN_EVENT_TTL_MS;
        await Promise.all(
          [...new Set(events.map((e) => e.id))].map((id) =>
            store
              .set(knownQuakeKey(id), {
                text: "1",
                status: 200,
                headers: [],
                expires: knownExpires,
              })
              .catch(() => undefined),
          ),
        );
        return {
          events,
          truncated: events.length === 20000,
          query: {
            minLat: q.minLat,
            maxLat: q.maxLat,
            minLon: q.minLon,
            maxLon: q.maxLon,
            minMag: q.minMag,
            start: q.start,
            maxDepthKm: 100,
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

export interface QuakeDetail extends HazardQuake {
  place: string | null;
  momentTensor: null | {
    source: string | null;
    scalarMomentNm: number | null;
    derivedDepthKm: number | null;
    nodalPlanes: [
      { strike: number; dip: number; rake: number },
      { strike: number; dip: number; rake: number },
    ];
  };
}
const finiteProperty = (properties: Record<string, unknown>, key: string): number | null => {
  const raw = properties[key];
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};
function parseQuakeDetail(value: unknown): QuakeDetail {
  const feature = value as {
    id?: unknown;
    properties?: Record<string, unknown>;
    geometry?: { coordinates?: unknown };
  };
  const p = feature?.properties ?? {},
    coordinates = Array.isArray(feature?.geometry?.coordinates) ? feature.geometry.coordinates : [];
  if (
    typeof feature?.id !== "string" ||
    typeof p["time"] !== "number" ||
    typeof p["mag"] !== "number" ||
    typeof coordinates[0] !== "number" ||
    typeof coordinates[1] !== "number" ||
    typeof coordinates[2] !== "number"
  ) {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS earthquake detail");
  }
  let momentTensor: QuakeDetail["momentTensor"] = null;
  const products = p["products"];
  const first =
    products &&
    typeof products === "object" &&
    Array.isArray((products as Record<string, unknown>)["moment-tensor"])
      ? (products as Record<string, unknown[]>)["moment-tensor"]![0]
      : undefined;
  if (first && typeof first === "object") {
    const product = first as { source?: unknown; properties?: unknown };
    if (product.properties && typeof product.properties === "object") {
      const mt = product.properties as Record<string, unknown>;
      const values = [
        "nodal-plane-1-strike",
        "nodal-plane-1-dip",
        "nodal-plane-1-rake",
        "nodal-plane-2-strike",
        "nodal-plane-2-dip",
        "nodal-plane-2-rake",
      ].map((key) => finiteProperty(mt, key));
      if (values.every((value): value is number => value != null)) {
        const [strike1, dip1, rake1, strike2, dip2, rake2] = values as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        momentTensor = {
          source: typeof product.source === "string" ? product.source : null,
          scalarMomentNm: finiteProperty(mt, "scalar-moment"),
          derivedDepthKm: finiteProperty(mt, "derived-depth"),
          nodalPlanes: [
            { strike: strike1, dip: dip1, rake: rake1 },
            { strike: strike2, dip: dip2, rake: rake2 },
          ],
        };
      }
    }
  }
  return {
    id: feature.id,
    time: new Date(p["time"]).toISOString(),
    lon: coordinates[0],
    lat: coordinates[1],
    depthKm: coordinates[2],
    mag: p["mag"],
    magType: typeof p["magType"] === "string" ? p["magType"] : null,
    place: typeof p["place"] === "string" ? p["place"] : null,
    momentTensor,
  };
}

export const createQuakeDetailRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay<DetailQuery>(
    {
      source: "USGS earthquake detail",
      normalize: normalizeQuakeDetailRequest,
      ttlSeconds: () => 7 * DAY_SECONDS,
      timeoutMs: 15000,
      run: async (q, f, signal) => {
        let known;
        try {
          known = await store.get(knownQuakeKey(q.eventid));
        } catch {
          throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
        }
        if (!known || known.expires <= (now ?? Date.now)())
          throw new PartnerError(
            "EVENT_NOT_ALLOWED",
            403,
            "Earthquake detail is only available for events returned by a place query",
          );
        const url = `${USGS}/fdsnws/event/1/query?${new URLSearchParams({ eventid: q.eventid, format: "geojson" })}`;
        const response = await upstreamGet(f, url, {
          origin: USGS,
          accept: "application/geo+json",
          maxBytes: 3_000_000,
          signal,
          source: "USGS earthquake detail",
        });
        return {
          event: parseQuakeDetail(JSON.parse(response.text)),
          query: { eventid: q.eventid },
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
      ncei: ReturnType<typeof createNceiTsunamiRelay>;
      hazard: ReturnType<typeof createHazardQuakeRelay>;
      detail: ReturnType<typeof createQuakeDetailRelay>;
    }
  | undefined;
const get = () =>
  (relays ??= {
    ncei: createNceiTsunamiRelay(sharedStore()),
    hazard: createHazardQuakeRelay(sharedStore()),
    detail: createQuakeDetailRelay(sharedStore()),
  });
export const nceiTsunamiRelay = (request: Request) => get().ncei(request);
export const hazardQuakeRelay = (request: Request) => get().hazard(request);
export const quakeDetailRelay = (request: Request) => get().detail(request);
