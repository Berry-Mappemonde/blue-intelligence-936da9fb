import {
  createPartnerRelay,
  sharedStore,
  upstreamGet,
  PARTNER_UA,
  type Fetcher,
} from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import {
  activeThreat,
  inNeamthm18,
  nearestDart,
  nearestNeamPoi,
  parseActiveStations,
  parseAtomLatest,
  parseCap,
  parseDartFile,
  parseNwsAlerts,
  NEAMTHM18_ATTRIBUTION,
  NEAMTHM18_NOTE,
  type CapAlert,
  type DartStation,
} from "./tsunami-live";

const TSUNAMI_GOV = "https://www.tsunami.gov",
  NWS = "https://api.weather.gov",
  NDBC = "https://www.ndbc.noaa.gov",
  NEAM = "https://services.tsunamidata.org";
export const LIVE_ORIGINS = [TSUNAMI_GOV, NWS, NDBC, NEAM] as const;
const NWS_EVENTS = "Tsunami Warning,Tsunami Advisory,Tsunami Watch,Tsunami Statement";
const MB = 1_000_000;

function guard(request: Request, path: string, allowed: string[]): URL {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== path) throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
  return url;
}
function coord(url: URL, name: "lat" | "lon"): number {
  const raw = url.searchParams.get(name);
  const v = raw == null || !raw.trim() ? Number.NaN : Number(raw),
    lim = name === "lat" ? 90 : 180;
  if (!Number.isFinite(v) || Math.abs(v) > lim)
    throw new PartnerError("INVALID_INPUT", 400, `${name} must be a finite number within ±${lim}`);
  return Math.round(v * 1e3) / 1e3;
}
const errCode = (e: unknown) =>
  e instanceof PartnerError
    ? e.code
    : e instanceof DOMException && (e.name === "AbortError" || e.name === "TimeoutError")
      ? "TIMEOUT"
      : "UPSTREAM_OUTAGE";
const withTimeout = (signal: AbortSignal, ms: number) =>
  AbortSignal.any([signal, AbortSignal.timeout(ms)]);

// 1. Official bulletins: NTWC (PAAQ), PTWC (PHEB), NWS active alerts. Partial failure is reported per source.
export const createBulletinsRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) =>
  createPartnerRelay<{ key: string }>(
    {
      source: "Official tsunami bulletins",
      ttlSeconds: () => 60,
      timeoutMs: 12000,
      normalize: (request) => {
        guard(request, "/api/tsunami-bulletins", []);
        return { key: "tsunami:bulletins:v1" };
      },
      run: async (_q, f, signal) => {
        const get = (origin: string, path: string, accept: string, source: string) =>
          upstreamGet(f, `${origin}${path}`, {
            origin,
            accept,
            maxBytes: MB,
            signal: withTimeout(signal, 10000),
            source,
          }).then((r) => r.text);
        const centre = async (id: "NTWC" | "PTWC", code: string) => {
          const [atom, cap] = await Promise.allSettled([
            get(
              TSUNAMI_GOV,
              `/events/xml/${code}Atom.xml`,
              "application/atom+xml",
              `${id} Atom`,
            ).then(parseAtomLatest),
            get(TSUNAMI_GOV, `/events/xml/${code}CAP.xml`, "application/xml", `${id} CAP`).then(
              parseCap,
            ),
          ]);
          if (atom.status === "rejected" && cap.status === "rejected")
            return {
              id,
              status: "error" as const,
              error: errCode(atom.reason),
              latest: null,
              cap: null,
            };
          return {
            id,
            status: "ok" as const,
            latest: atom.status === "fulfilled" ? atom.value : null,
            cap: cap.status === "fulfilled" ? cap.value : null,
            ...(atom.status === "rejected" || cap.status === "rejected" ? { partial: true } : {}),
          };
        };
        const nwsJob = get(
          NWS,
          `/alerts/active?event=${encodeURIComponent(NWS_EVENTS)}`,
          "application/geo+json",
          "NWS alerts",
        ).then((t) => parseNwsAlerts(JSON.parse(t)));
        const [ntwc, ptwc, nws] = await Promise.all([
          centre("NTWC", "PAAQ"),
          centre("PTWC", "PHEB"),
          nwsJob.then(
            (alerts) => ({ status: "ok" as const, alerts }),
            (e) => ({ status: "error" as const, error: errCode(e), alerts: [] }),
          ),
        ]);
        if (ntwc.status === "error" && ptwc.status === "error" && nws.status === "error")
          throw new PartnerError(
            "UPSTREAM_OUTAGE",
            502,
            "All official tsunami sources are unavailable",
          );
        const caps: (CapAlert | null)[] = [ntwc.cap, ptwc.cap];
        return {
          checkedAt: new Date(now()).toISOString(),
          activeThreat: activeThreat(nws.status === "ok" ? nws.alerts : null, caps, now()),
          centres: [ntwc, ptwc],
          nws,
          links: { tsunamiGov: "https://www.tsunami.gov", nws: "https://alerts.weather.gov" },
          attribution:
            "NOAA NWS Tsunami Warning Centers (NTWC, PTWC) via tsunami.gov · NWS api.weather.gov",
        };
      },
    },
    store,
    fetcher,
    now,
  );

// 2. Nearest NOAA NDBC DART buoys with realtime data.
const STATIONS_KEY = "ndbc:activestations-dart:v1";
async function dartStations(
  store: RelayStore,
  f: Fetcher,
  signal: AbortSignal,
  now: number,
): Promise<DartStation[]> {
  try {
    const hit = await store.get(STATIONS_KEY);
    if (hit && hit.expires > now) return JSON.parse(hit.text) as DartStation[];
  } catch {
    /* cache optional */
  }
  const r = await upstreamGet(f, `${NDBC}/activestations.xml`, {
    origin: NDBC,
    accept: "application/xml",
    maxBytes: MB,
    signal: withTimeout(signal, 10000),
    source: "NDBC station list",
  });
  const stations = parseActiveStations(r.text);
  try {
    await store.set(STATIONS_KEY, {
      text: JSON.stringify(stations),
      status: 200,
      headers: [["Content-Type", "application/json"]],
      expires: now + 86400 * 1000,
    });
  } catch {
    /* cache optional */
  }
  return stations;
}
export const createDartRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) =>
  createPartnerRelay<{ key: string; lat: number; lon: number; n: number }>(
    {
      source: "NOAA NDBC DART",
      ttlSeconds: () => 600,
      timeoutMs: 22000,
      normalize: (request) => {
        const url = guard(request, "/api/dart-buoys", ["lat", "lon", "n"]),
          lat = coord(url, "lat"),
          lon = coord(url, "lon");
        const rawN = url.searchParams.get("n"),
          n = rawN == null ? 3 : Number(rawN);
        if (!Number.isInteger(n) || n < 1 || n > 5)
          throw new PartnerError("INVALID_INPUT", 400, "n must be an integer from 1 to 5");
        return { lat, lon, n, key: `ndbc:dart:v1:${lat},${lon}:${n}` };
      },
      run: async (q, f, signal) => {
        const stations = nearestDart(
          await dartStations(store, f, signal, now()),
          q.lat,
          q.lon,
          q.n,
        );
        const items = await Promise.all(
          stations.map(async (s) => {
            const base = {
              id: s.id,
              name: s.name,
              lat: s.lat,
              lon: s.lon,
              owner: s.owner,
              distanceKm: s.distanceKm,
              page: `${NDBC}/station_page.php?station=${s.id}`,
            };
            try {
              const r = await upstreamGet(f, `${NDBC}/data/realtime2/${s.id}.dart`, {
                origin: NDBC,
                accept: "text/plain",
                maxBytes: 400_000,
                signal: withTimeout(signal, 10000),
                allow: [404],
                source: `NDBC DART ${s.id}`,
              });
              if (r.status === 404) return { ...base, status: "no-realtime-file" as const };
              return { ...base, status: "ok" as const, ...parseDartFile(r.text, now()) };
            } catch (e) {
              return { ...base, status: "error" as const, error: errCode(e) };
            }
          }),
        );
        return {
          stations: items,
          query: { lat: q.lat, lon: q.lon, n: q.n },
          source: `${NDBC}/activestations.xml`,
          attribution: "NOAA National Data Buoy Center (NDBC) DART",
        };
      },
    },
    store,
    fetcher,
    now,
  );

// 3. NEAMTHM18 nearest POI (WFS 1.0.0, bbox lon,lat order).
export const createNeamRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) =>
  createPartnerRelay<{ key: string; lat: number; lon: number }>(
    {
      source: "NEAMTHM18",
      ttlSeconds: () => 7 * 86400,
      timeoutMs: 15000,
      normalize: (request) => {
        const url = guard(request, "/api/neamthm18", ["lat", "lon"]),
          lat = coord(url, "lat"),
          lon = coord(url, "lon");
        return { lat, lon, key: `neamthm18:v1:${lat},${lon}` };
      },
      run: async (q, f, signal) => {
        const base = {
          query: { lat: q.lat, lon: q.lon },
          attribution: NEAMTHM18_ATTRIBUTION,
          note: NEAMTHM18_NOTE,
        };
        if (!inNeamthm18(q.lat, q.lon))
          return { ...base, status: "out-of-coverage", poi: null, source: null };
        const bbox = [q.lon - 0.5, q.lat - 0.5, q.lon + 0.5, q.lat + 0.5]
          .map((v) => Math.round(v * 1e3) / 1e3)
          .join(",");
        const url = `${NEAM}/NEAMTHM18/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=NEAMTHM18:neamthm18&outputFormat=application/json&bbox=${bbox}`;
        const r = await upstreamGet(f, url, {
          origin: NEAM,
          accept: "application/json",
          maxBytes: 2 * MB,
          signal,
          source: "NEAMTHM18",
        });
        const poi = nearestNeamPoi(JSON.parse(r.text), q.lat, q.lon);
        return { ...base, status: poi ? "ok" : "no-poi", poi, source: url };
      },
    },
    store,
    fetcher,
    now,
  );

let relays:
  | {
      b: ReturnType<typeof createBulletinsRelay>;
      d: ReturnType<typeof createDartRelay>;
      n: ReturnType<typeof createNeamRelay>;
    }
  | undefined;
const get = () =>
  (relays ??= {
    b: createBulletinsRelay(sharedStore()),
    d: createDartRelay(sharedStore()),
    n: createNeamRelay(sharedStore()),
  });
export const bulletinsRelay = (r: Request) => get().b(r);
export const dartRelay = (r: Request) => get().d(r);
export const neamRelay = (r: Request) => get().n(r);
export { PARTNER_UA };
