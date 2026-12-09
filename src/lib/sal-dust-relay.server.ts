import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { sharedOpenMeteoGate, type OpenMeteoGate } from "./open-meteo-gate.server";
import { PartnerError } from "./geo-seismic";
import {
  AERONET_ORIGIN,
  AERONET_SEASONS,
  CAMS_AQ_ORIGIN,
  SAL_DUST_TIMEOUT_MS,
  assertAeronetUpstream,
  assertCamsAirQualityUpstream,
  buildAeronetDailyUrl,
  buildCamsAirQualityUrl,
  canonicalDegree,
  isAeronetLevel,
  isAeronetSeason,
  isAeronetSite,
  type AeronetLevelId,
  type AeronetSeasonId,
  type AeronetSiteId,
  RelayError,
} from "./bi-relay-policy";
import { parseAeronetDaily, parseCams, type InclusiveDateWindow } from "./sal-dust";

function rethrow(error: unknown): never {
  if (error instanceof PartnerError) throw error;
  if (error instanceof RelayError) throw new PartnerError(error.code, error.status, error.message);
  throw error;
}

function requireGet(request: Request, path: string): URL {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== path) throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  return url;
}

function singleParams(url: URL, allowed: readonly string[]) {
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
    }
  }
}

function seasonWindow(season: AeronetSeasonId): InclusiveDateWindow {
  const value = AERONET_SEASONS[season];
  const pad = (part: number) => String(part).padStart(2, "0");
  return {
    start: `${value.year}-${pad(value.month)}-${pad(value.day)}`,
    end: `${value.year2}-${pad(value.month2)}-${pad(value.day2)}`,
  };
}

export function createAeronetRelay(
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) {
  return createPartnerRelay<{
    key: string;
    site: AeronetSiteId;
    level: AeronetLevelId;
    season: AeronetSeasonId;
    upstream: string;
  }>(
    {
      source: "NASA AERONET",
      timeoutMs: SAL_DUST_TIMEOUT_MS,
      ttlSeconds: () => 6 * 3600,
      normalize: (request) => {
        try {
          const url = requireGet(request, "/api/aeronet");
          singleParams(url, ["site", "level", "season"]);
          const site = url.searchParams.get("site") ?? "";
          if (!isAeronetSite(site))
            throw new PartnerError("STATION_NOT_ALLOWED", 403, "AERONET site is not allowlisted");
          const level = url.searchParams.get("level") ?? "1.5";
          const season = url.searchParams.get("season") ?? "2026-nd";
          if (!isAeronetLevel(level) || !isAeronetSeason(season))
            throw new PartnerError(
              "INVALID_INPUT",
              400,
              "AERONET level or season is not allowlisted",
            );
          const upstream = buildAeronetDailyUrl(site, level, season);
          return {
            key: `sal:aeronet:v1:${site}:${level}:${season}`,
            site,
            level,
            season,
            upstream,
          };
        } catch (error) {
          rethrow(error);
        }
      },
      run: async (query, fetchImpl, signal) => {
        assertAeronetUpstream(query.upstream);
        const response = await upstreamGet(fetchImpl, query.upstream, {
          origin: AERONET_ORIGIN,
          accept: "text/plain,*/*",
          maxBytes: 1_000_000,
          signal,
          source: "AERONET",
        });
        const parsed = parseAeronetDaily(response.text, seasonWindow(query.season));
        if (parsed.status === "unreadable")
          throw new PartnerError("PARSE_FAILURE", 502, parsed.reason ?? "Invalid AERONET response");
        return {
          site: query.site,
          level: query.level,
          season: query.season,
          sourceUrl: query.upstream,
          attribution: "NASA AERONET Version 3 direct sun, daily means (AVG=20)",
          levelNote:
            query.level === "2.0"
              ? "Level 2.0 is often empty until the delayed quality-assured release. An empty table is not a zero AOD."
              : "Level 1.5 is cloud-cleared and may not have final calibration.",
          ...parsed,
        };
      },
    },
    store,
    fetcher,
    now,
  );
}

export function createCamsAqRelay(
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
  gate: OpenMeteoGate = sharedOpenMeteoGate(),
) {
  return createPartnerRelay<{
    key: string;
    lat: number;
    lon: number;
    latText: string;
    lonText: string;
    upstream: string;
  }>(
    {
      source: "Open-Meteo CAMS",
      timeoutMs: SAL_DUST_TIMEOUT_MS,
      ttlSeconds: () => 30 * 60,
      normalize: (request) => {
        try {
          const url = requireGet(request, "/api/cams-aq");
          singleParams(url, ["lat", "lon"]);
          const latRaw = url.searchParams.get("lat");
          const lonRaw = url.searchParams.get("lon");
          if (latRaw == null || lonRaw == null || !latRaw.trim() || !lonRaw.trim()) {
            throw new PartnerError("INVALID_INPUT", 400, "lat and lon are required");
          }
          if (/[/?#\\]/.test(latRaw) || /[/?#\\]/.test(lonRaw))
            throw new PartnerError("INVALID_INPUT", 400, "lat and lon must be numbers");
          const lat = Number(latRaw);
          const lon = Number(lonRaw);
          if (
            !Number.isFinite(lat) ||
            Math.abs(lat) > 90 ||
            !Number.isFinite(lon) ||
            Math.abs(lon) > 180
          ) {
            throw new PartnerError(
              "INVALID_INPUT",
              400,
              "lat and lon must be finite WGS84 degrees",
            );
          }
          const latText = canonicalDegree(lat);
          const lonText = canonicalDegree(lon);
          const upstream = buildCamsAirQualityUrl(lat, lon);
          return { key: `sal:cams:v1:${latText}:${lonText}`, lat, lon, latText, lonText, upstream };
        } catch (error) {
          rethrow(error);
        }
      },
      run: async (query, fetchImpl, signal) => {
        assertCamsAirQualityUpstream(query.upstream);
        // Same Open-Meteo concurrency limit, 429 retry and back-off as sargassum forcing.
        const response = await upstreamGet(gate.wrap(fetchImpl), query.upstream, {
          origin: CAMS_AQ_ORIGIN,
          accept: "application/json",
          maxBytes: 500_000,
          signal,
          source: "Open-Meteo CAMS",
        });
        const issuedAt = new Date(now()).toISOString();
        const parsed = parseCams(response.text, issuedAt);
        if (parsed.status !== "ok")
          throw new PartnerError("PARSE_FAILURE", 502, parsed.reason ?? "Invalid CAMS response");
        return {
          requested: { lat: query.lat, lon: query.lon },
          queried: { lat: query.latText, lon: query.lonText },
          sourceUrl: query.upstream,
          issuedAt,
          attribution:
            "Open-Meteo Air Quality API, CAMS global domain (dust, PM2.5, PM10, aerosol optical depth)",
          ...parsed,
        };
      },
    },
    store,
    fetcher,
    now,
  );
}

let relays:
  | { aeronet: ReturnType<typeof createAeronetRelay>; cams: ReturnType<typeof createCamsAqRelay> }
  | undefined;
const getRelays = () =>
  (relays ??= {
    aeronet: createAeronetRelay(sharedStore()),
    cams: createCamsAqRelay(sharedStore()),
  });
export const aeronetRelay = (request: Request) => getRelays().aeronet(request);
export const camsAqRelay = (request: Request) => getRelays().cams(request);
