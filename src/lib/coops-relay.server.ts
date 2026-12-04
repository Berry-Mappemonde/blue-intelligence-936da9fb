// Same-origin NOAA CO-OPS relay. The server picks the station from lat/lon rounded to 0.1°.
// Client URLs and station ids are rejected. Upstream calls stay on api.tidesandcurrents.noaa.gov.
import { haversineKm, PartnerError } from "./geo-seismic";
import { upstreamGet, sharedStore, type Fetcher } from "./partner-relay.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { createRequestBudget, type RequestBudget } from "./relay-budget";
import {
  COOPS_ORIGIN,
  COOPS_TIMEOUT_MS,
  isAllowlistedCoopsHost,
  roundTenthDegree,
} from "./bi-relay-policy";
import { trendToMmPerYr } from "./compound-flood";

export const COOPS_MAX_STATION_KM = 250;
export const COOPS_STATIONS_TTL_SECONDS = 86_400;
export const COOPS_TRENDS_TTL_SECONDS = 7 * 86_400;
export const COOPS_DATUMS_TTL_SECONDS = 30 * 86_400;
export const COOPS_BUNDLE_TTL_SECONDS = 600;
const STALE_WINDOW_MS = 7 * 86_400_000;
const PRODUCTS = ["bundle", "stations", "water_level", "predictions", "datums", "trends"] as const;
export type CoopsProduct = (typeof PRODUCTS)[number];

export interface CoopsNumber {
  value: number | null;
  reason: string | null;
}

export interface CoopsStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface CoopsQuery {
  requested: { lat: number; lon: number };
  sampled: { lat: number; lon: number };
  product: CoopsProduct;
  key: string;
}

const SOURCE = "NOAA CO-OPS";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** -999, MM, NaN and blank become null with an explicit reason. Finite numbers pass through. */
export function parseCoopsNumber(raw: unknown): CoopsNumber {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, reason: "not_a_number" };
    if (raw === -999) return { value: null, reason: "sentinel" };
    return { value: raw, reason: null };
  }
  if (typeof raw !== "string") return { value: null, reason: "not_a_number" };
  const text = raw.trim();
  if (text === "") return { value: null, reason: "empty" };
  if (text.toUpperCase() === "MM") return { value: null, reason: "missing" };
  if (text.toLowerCase() === "nan") return { value: null, reason: "not_a_number" };
  if (text === "-999" || text === "-999.0" || text === "-999.00")
    return { value: null, reason: "sentinel" };
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return { value: null, reason: "not_a_number" };
  if (parsed === -999) return { value: null, reason: "sentinel" };
  return { value: parsed, reason: null };
}

/** CO-OPS timestamps requested in GMT are interpreted as UTC. */
export function coopsTimeUtc(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? "00"}Z`;
  const time = Date.parse(iso);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function assertCoopsUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream origin not allowlisted");
  }
  if (
    parsed.origin !== COOPS_ORIGIN ||
    !isAllowlistedCoopsHost(parsed.hostname) ||
    parsed.username ||
    parsed.password
  ) {
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream origin not allowlisted");
  }
  return parsed.toString();
}

function ymd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
}

export function normalizeCoopsRequest(request: Request, now = Date.now()): CoopsQuery {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/coops")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  const allowed = ["lat", "lon", "product"];
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, "Unknown or repeated query parameter");
    }
  }
  const latRaw = url.searchParams.get("lat");
  const lonRaw = url.searchParams.get("lon");
  if (
    latRaw == null ||
    lonRaw == null ||
    !/^-?\d{1,3}(\.\d+)?$/.test(latRaw) ||
    !/^-?\d{1,3}(\.\d+)?$/.test(lonRaw)
  ) {
    throw new PartnerError("INVALID_INPUT", 400, "lat and lon are required decimal degrees");
  }
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw new PartnerError("INVALID_INPUT", 400, "Coordinates out of range");
  const productRaw = url.searchParams.get("product") ?? "bundle";
  if (!PRODUCTS.includes(productRaw as CoopsProduct))
    throw new PartnerError("INVALID_INPUT", 400, "Invalid product");
  const sampled = { lat: roundTenthDegree(lat), lon: roundTenthDegree(lon) };
  const product = productRaw as CoopsProduct;
  return {
    requested: { lat, lon },
    sampled,
    product,
    key: `coops:v1:${product}:${sampled.lat}:${sampled.lon}:${ymd(now)}`,
  };
}

export function parseCoopsStations(body: unknown): CoopsStation[] {
  const list = record(body)?.["stations"];
  if (!Array.isArray(list)) throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS stations");
  const stations: CoopsStation[] = [];
  for (const item of list) {
    const row = record(item);
    if (!row) continue;
    const id = String(row["id"] ?? "");
    if (!/^\d{7}$/.test(id)) continue;
    const lat = parseCoopsNumber(row["lat"]);
    const lon = parseCoopsNumber(row["lng"] ?? row["lon"]);
    if (
      lat.value == null ||
      lon.value == null ||
      Math.abs(lat.value) > 90 ||
      Math.abs(lon.value) > 180
    )
      continue;
    const name = typeof row["name"] === "string" && row["name"].trim() ? row["name"].trim() : id;
    stations.push({ id, name, lat: lat.value, lon: lon.value });
  }
  return stations;
}

export function nearestCoopsStation(
  stations: readonly CoopsStation[],
  lat: number,
  lon: number,
  maxKm = COOPS_MAX_STATION_KM,
): { station: CoopsStation; distanceKm: number } | null {
  let best: { station: CoopsStation; distanceKm: number } | null = null;
  for (const station of stations) {
    const distanceKm = haversineKm(lat, lon, station.lat, station.lon);
    if (distanceKm > maxKm) continue;
    if (
      !best ||
      distanceKm < best.distanceKm - 1e-9 ||
      (Math.abs(distanceKm - best.distanceKm) <= 1e-9 && station.id < best.station.id)
    ) {
      best = { station, distanceKm };
    }
  }
  return best;
}

export interface WaterRow {
  timeUtc: string | null;
  valueM: number | null;
  valueReason: string | null;
  sigmaM: number | null;
  sigmaReason: string | null;
}

export function parseWaterLevelRows(body: unknown): WaterRow[] {
  const root = record(body);
  if (!root) throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS water level");
  if (record(root["error"]) && !Array.isArray(root["data"])) return [];
  const data = root["data"];
  if (!Array.isArray(data))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS water level");
  return data.flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const value = parseCoopsNumber(row["v"]);
    const sigma = parseCoopsNumber(row["s"]);
    return [
      {
        timeUtc: coopsTimeUtc(row["t"]),
        valueM: value.value,
        valueReason: value.reason,
        sigmaM: sigma.value,
        sigmaReason: sigma.reason,
      },
    ];
  });
}

export interface PredictionRow {
  timeUtc: string | null;
  heightM: number | null;
  heightReason: string | null;
  kind: "H" | "L" | null;
}

export function parsePredictions(body: unknown): PredictionRow[] {
  const root = record(body);
  if (!root) throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS predictions");
  if (record(root["error"]) && !Array.isArray(root["predictions"])) return [];
  const list = root["predictions"];
  if (!Array.isArray(list))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS predictions");
  return list.flatMap((item) => {
    const row = record(item);
    if (!row) return [];
    const height = parseCoopsNumber(row["v"]);
    const kind = row["type"];
    return [
      {
        timeUtc: coopsTimeUtc(row["t"]),
        heightM: height.value,
        heightReason: height.reason,
        kind: kind === "H" || kind === "L" ? kind : null,
      },
    ];
  });
}

function metersFactor(
  units: string | null,
): { factor: number; reason: string | null } | { factor: null; reason: string } {
  const name = (units ?? "").trim().toLowerCase();
  if (name === "meters" || name === "meter" || name === "m" || name === "metric")
    return { factor: 1, reason: null };
  if (name === "feet" || name === "foot" || name === "ft" || name === "english")
    return { factor: 0.3048, reason: "converted_from_feet" };
  return { factor: null, reason: "unrecognized_units" };
}

export interface DatumSet {
  units: string | null;
  mhhwM: number | null;
  mllwM: number | null;
  gtM: number | null;
  reason: string | null;
}

export function parseDatums(body: unknown): DatumSet {
  const root = record(body);
  const list = root?.["datums"];
  if (!root || !Array.isArray(list))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS datums");
  const units = typeof root["units"] === "string" ? root["units"] : null;
  const scale = metersFactor(units);
  const find = (name: string): CoopsNumber => {
    const row = list.map((item) => record(item)).find((item) => item?.["name"] === name);
    return parseCoopsNumber(row?.["value"]);
  };
  if (scale.factor == null)
    return { units, mhhwM: null, mllwM: null, gtM: null, reason: scale.reason };
  const apply = (parsed: CoopsNumber) =>
    parsed.value == null ? parsed.value : parsed.value * scale.factor;
  const mhhw = find("MHHW");
  const mllw = find("MLLW");
  const gt = find("GT");
  return {
    units,
    mhhwM: apply(mhhw),
    mllwM: apply(mllw),
    gtM: apply(gt),
    reason: scale.reason ?? mhhw.reason ?? mllw.reason ?? gt.reason,
  };
}

export interface TrendSet {
  mmPerYr: number | null;
  uncertaintyMmPerYr: number | null;
  unitsRaw: string | null;
  reason: string | null;
}

export function parseTrendForStation(body: unknown, stationId: string): TrendSet {
  const list = record(body)?.["SeaLvlTrends"];
  if (!Array.isArray(list))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS sea-level trends");
  const row = list
    .map((item) => record(item))
    .find((item) => String(item?.["stationId"] ?? "") === stationId);
  if (!row)
    return {
      mmPerYr: null,
      uncertaintyMmPerYr: null,
      unitsRaw: null,
      reason: "trend_station_absent",
    };
  const units = typeof row["trendUnits"] === "string" ? row["trendUnits"] : "";
  const trend = parseCoopsNumber(row["trend"]);
  const error = parseCoopsNumber(row["trendError"]);
  if (trend.value == null) {
    return {
      mmPerYr: null,
      uncertaintyMmPerYr: null,
      unitsRaw: units || null,
      reason: trend.reason ?? "empty",
    };
  }
  const converted = trendToMmPerYr(trend.value, error.value, units);
  if (!converted)
    return {
      mmPerYr: null,
      uncertaintyMmPerYr: null,
      unitsRaw: units || null,
      reason: "unrecognized_units",
    };
  return {
    mmPerYr: converted.mmPerYr,
    uncertaintyMmPerYr: converted.uncertaintyMmPerYr,
    unitsRaw: units || null,
    reason: converted.factor === 1 ? null : "converted_inches_per_decade",
  };
}

function stationsUrl(): string {
  return assertCoopsUrl(`${COOPS_ORIGIN}/mdapi/prod/webapi/stations.json?type=waterlevels`);
}

function trendsUrl(): string {
  return assertCoopsUrl(`${COOPS_ORIGIN}/dpapi/prod/webapi/product/sealvltrends.json`);
}

function datumsUrl(id: string): string {
  if (!/^\d{7}$/.test(id))
    throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream origin not allowlisted");
  return assertCoopsUrl(
    `${COOPS_ORIGIN}/mdapi/prod/webapi/stations/${id}/datums.json?units=metric`,
  );
}

function datagetterUrl(params: Record<string, string>): string {
  const search = new URLSearchParams({
    ...params,
    format: "json",
    application: "BlueIntelligence",
    time_zone: "gmt",
    units: "metric",
  });
  return assertCoopsUrl(`${COOPS_ORIGIN}/api/prod/datagetter?${search.toString()}`);
}

async function getJson(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal,
  maxBytes: number,
  source: string,
): Promise<unknown> {
  const response = await upstreamGet(fetcher, assertCoopsUrl(url), {
    origin: COOPS_ORIGIN,
    accept: "application/json",
    maxBytes,
    signal,
    allow: [404],
    source,
  });
  if (response.status === 404) return null;
  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    throw new PartnerError("PARSE_FAILURE", 502, `Invalid ${source} response`);
  }
}

async function readCache<T>(
  store: RelayStore,
  key: string,
  now: number,
  decode: (text: string) => T,
): Promise<T | undefined> {
  let entry: RelayEntry | undefined;
  try {
    entry = await store.get(key);
  } catch {
    throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
  }
  if (!entry || entry.expires <= now) return undefined;
  try {
    return decode(entry.text);
  } catch {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CO-OPS cache");
  }
}

async function writeCache(
  store: RelayStore,
  key: string,
  text: string,
  now: number,
  ttlSeconds: number,
): Promise<void> {
  const entry: RelayEntry = {
    text,
    status: 200,
    headers: [["Content-Type", "application/json"]],
    expires: now + ttlSeconds * 1000,
  };
  try {
    await store.set(key, entry);
  } catch {
    throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
  }
}

async function loadStations(
  store: RelayStore,
  fetcher: Fetcher,
  signal: AbortSignal,
  now: number,
): Promise<CoopsStation[]> {
  const key = "coops:v1:stations";
  const cached = await readCache(store, key, now, (text) =>
    parseCoopsStations(JSON.parse(text) as unknown),
  );
  if (cached) return cached;
  const body = await getJson(fetcher, stationsUrl(), signal, 2_000_000, "NOAA CO-OPS stations");
  if (body == null) return [];
  const stations = parseCoopsStations(body);
  await writeCache(store, key, JSON.stringify({ stations }), now, COOPS_STATIONS_TTL_SECONDS);
  return stations;
}

async function loadTrends(
  store: RelayStore,
  fetcher: Fetcher,
  signal: AbortSignal,
  now: number,
): Promise<unknown> {
  const key = "coops:v1:trends";
  const cached = await readCache(store, key, now, (text) => JSON.parse(text) as unknown);
  if (cached !== undefined) return cached;
  const body = await getJson(
    fetcher,
    trendsUrl(),
    signal,
    2_000_000,
    "NOAA CO-OPS sea-level trends",
  );
  if (body == null) return { SeaLvlTrends: [] };
  await writeCache(store, key, JSON.stringify(body), now, COOPS_TRENDS_TTL_SECONDS);
  return body;
}

async function loadDatums(
  store: RelayStore,
  fetcher: Fetcher,
  signal: AbortSignal,
  now: number,
  id: string,
): Promise<DatumSet> {
  const key = `coops:v1:datums:${id}`;
  const cached = await readCache(store, key, now, (text) => JSON.parse(text) as DatumSet);
  if (cached) return cached;
  const body = await getJson(fetcher, datumsUrl(id), signal, 200_000, "NOAA CO-OPS datums");
  const datums =
    body == null
      ? { units: null, mhhwM: null, mllwM: null, gtM: null, reason: "no_data" }
      : parseDatums(body);
  await writeCache(store, key, JSON.stringify(datums), now, COOPS_DATUMS_TTL_SECONDS);
  return datums;
}

function errorResponse(error: PartnerError): Response {
  return Response.json(
    {
      error: {
        code: error.code,
        message: error.message,
        source: SOURCE,
        retryable: error.status === 429 || error.status >= 500,
      },
    },
    {
      status: error.status,
      headers: { "Cache-Control": "no-store", ...(error.status === 405 ? { Allow: "GET" } : {}) },
    },
  );
}

async function soft<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (
      error instanceof PartnerError &&
      (error.code === "TIMEOUT" ||
        error.code === "CACHE_UNAVAILABLE" ||
        error.code === "PATH_NOT_ALLOWED")
    ) {
      throw error;
    }
    return { ok: false, reason: error instanceof PartnerError ? error.code : "UPSTREAM_OUTAGE" };
  }
}

async function buildBundle(
  query: CoopsQuery,
  store: RelayStore,
  fetcher: Fetcher,
  signal: AbortSignal,
  now: () => number,
): Promise<Record<string, unknown>> {
  const clock = now();
  const sources: string[] = [];
  const stations = await loadStations(store, fetcher, signal, clock);
  sources.push(stationsUrl());
  const chosen = nearestCoopsStation(stations, query.sampled.lat, query.sampled.lon);
  const station = chosen
    ? {
        id: chosen.station.id,
        name: chosen.station.name,
        lat: chosen.station.lat,
        lon: chosen.station.lon,
        distanceKm: Math.round(chosen.distanceKm * 1000) / 1000,
      }
    : null;
  const base = {
    requested: query.requested,
    sampled: query.sampled,
    product: query.product,
    station,
    stationReason: station ? null : stations.length ? "NO_STATION_IN_RANGE" : "NO_STATION",
    sources,
  };
  if (!station || query.product === "stations") {
    return { ...base, waterLevel: null, datums: null, trend: null, predictions: [] };
  }
  const needTrends = query.product === "bundle" || query.product === "trends";
  const needDatums = query.product === "bundle" || query.product === "datums";
  const needWater = query.product === "bundle" || query.product === "water_level";
  const needPredictions = query.product === "bundle" || query.product === "predictions";
  const begin = ymd(clock);
  const end = ymd(clock + 2 * 86_400_000);
  const waterUrl = datagetterUrl({
    station: station.id,
    product: "water_level",
    date: "latest",
    datum: "MLLW",
  });
  const predictionUrl = datagetterUrl({
    station: station.id,
    product: "predictions",
    begin_date: begin,
    end_date: end,
    datum: "MLLW",
    interval: "hilo",
  });
  const [trendResult, datumResult, waterResult, predictionResult] = await Promise.all([
    needTrends ? soft(() => loadTrends(store, fetcher, signal, clock)) : Promise.resolve(null),
    needDatums
      ? soft(() => loadDatums(store, fetcher, signal, clock, station.id))
      : Promise.resolve(null),
    needWater
      ? soft(() => getJson(fetcher, waterUrl, signal, 500_000, "NOAA CO-OPS water level"))
      : Promise.resolve(null),
    needPredictions
      ? soft(() => getJson(fetcher, predictionUrl, signal, 500_000, "NOAA CO-OPS predictions"))
      : Promise.resolve(null),
  ]);
  if (needTrends) sources.push(trendsUrl());
  if (needDatums) sources.push(datumsUrl(station.id));
  if (needWater) sources.push(waterUrl);
  if (needPredictions) sources.push(predictionUrl);

  let trend: TrendSet | null = null;
  if (trendResult && trendResult.ok) trend = parseTrendForStation(trendResult.value, station.id);
  else if (trendResult && !trendResult.ok)
    trend = { mmPerYr: null, uncertaintyMmPerYr: null, unitsRaw: null, reason: trendResult.reason };

  let datums: DatumSet | null = null;
  if (datumResult && datumResult.ok) datums = datumResult.value;
  else if (datumResult && !datumResult.ok)
    datums = { units: null, mhhwM: null, mllwM: null, gtM: null, reason: datumResult.reason };

  let waterLevel: WaterRow | null = null;
  if (waterResult && waterResult.ok) {
    if (waterResult.value == null)
      waterLevel = {
        timeUtc: null,
        valueM: null,
        valueReason: "no_data",
        sigmaM: null,
        sigmaReason: "no_data",
      };
    else {
      const rows = parseWaterLevelRows(waterResult.value);
      waterLevel = rows.length
        ? (rows[rows.length - 1] ?? null)
        : { timeUtc: null, valueM: null, valueReason: "empty", sigmaM: null, sigmaReason: "empty" };
    }
  } else if (waterResult && !waterResult.ok) {
    waterLevel = {
      timeUtc: null,
      valueM: null,
      valueReason: waterResult.reason,
      sigmaM: null,
      sigmaReason: waterResult.reason,
    };
  }

  let predictions: PredictionRow[] = [];
  if (predictionResult && predictionResult.ok)
    predictions = predictionResult.value == null ? [] : parsePredictions(predictionResult.value);

  return { ...base, sources, waterLevel, datums, trend, predictions };
}

export function createCoopsRelay(
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
  budget: RequestBudget = createRequestBudget(120, 60_000),
) {
  const pending = new Map<string, Promise<RelayEntry>>();
  return async (request: Request): Promise<Response> => {
    let existing: RelayEntry | undefined;
    try {
      const query = normalizeCoopsRequest(request, now());
      const ttl = COOPS_BUNDLE_TTL_SECONDS;
      const respond = (entry: RelayEntry, hit: boolean, stale: boolean, error?: PartnerError) =>
        Response.json(
          {
            ...(JSON.parse(entry.text) as Record<string, unknown>),
            cache: {
              scope: store.scope,
              hit,
              stale,
              ttlSeconds: ttl,
              expiresAt: new Date(entry.expires).toISOString(),
            },
            ...(error ? { warning: { code: error.code, message: error.message } } : {}),
          },
          {
            headers: {
              "Cache-Control": "no-store",
              "X-Relay-Cache-Scope": store.scope,
              "X-BI-Timeout-Ms": String(COOPS_TIMEOUT_MS),
            },
          },
        );
      try {
        existing = await store.get(query.key);
      } catch {
        throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
      }
      if (existing && existing.expires > now()) return respond(existing, true, false);
      if (!budget.take(request, now()))
        throw new PartnerError("RATE_LIMIT", 429, "Request budget exceeded");
      try {
        let job = pending.get(query.key);
        if (!job) {
          job = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), COOPS_TIMEOUT_MS);
            try {
              const body = await buildBundle(query, store, fetcher, controller.signal, now);
              const entry: RelayEntry = {
                text: JSON.stringify({ ...body, fetchedAt: new Date(now()).toISOString() }),
                status: 200,
                headers: [["Content-Type", "application/json"]],
                expires: now() + ttl * 1000,
              };
              await writeCache(store, query.key, entry.text, now(), ttl);
              entry.expires = now() + ttl * 1000;
              return entry;
            } catch (error) {
              if (controller.signal.aborted)
                throw new PartnerError("TIMEOUT", 504, "NOAA CO-OPS request timed out");
              if (error instanceof PartnerError) throw error;
              if (error instanceof SyntaxError)
                throw new PartnerError("PARSE_FAILURE", 502, "Invalid NOAA CO-OPS response");
              throw new PartnerError("UPSTREAM_OUTAGE", 502, "NOAA CO-OPS is unavailable");
            } finally {
              clearTimeout(timer);
            }
          })().finally(() => pending.delete(query.key));
          pending.set(query.key, job);
        }
        return respond(await job, false, false);
      } catch (error) {
        const failure =
          error instanceof PartnerError
            ? error
            : new PartnerError("UPSTREAM_OUTAGE", 502, "NOAA CO-OPS is unavailable");
        if (
          existing &&
          failure.code !== "CACHE_UNAVAILABLE" &&
          now() - existing.expires <= STALE_WINDOW_MS
        ) {
          return respond(existing, true, true, failure);
        }
        throw failure;
      }
    } catch (error) {
      const failure =
        error instanceof PartnerError
          ? error
          : new PartnerError("UPSTREAM_OUTAGE", 502, "NOAA CO-OPS is unavailable");
      return errorResponse(failure);
    }
  };
}

let shared: ReturnType<typeof createCoopsRelay> | undefined;
export const coopsRelay = (request: Request) =>
  (shared ??= createCoopsRelay(sharedStore()))(request);
