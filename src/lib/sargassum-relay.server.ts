import { PartnerError } from "./geo-seismic";
import {
  AOML_AFAI_ORIGIN,
  RelayError,
  SARGASSUM_RELAY_TIMEOUT_MS,
  assertAomlAfaiUrl,
  assertOpenMeteoForecastUrl,
  assertOpenMeteoMarineUrl,
} from "./bi-relay-policy";
import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { sharedOpenMeteoGate, type OpenMeteoGate } from "./open-meteo-gate.server";
import {
  AFAI_DOMAIN,
  HU_2015_DOI,
  WANG_HU_2016_DOI,
  afaiDatasetId,
  afaiGriddapUrl,
  afaiWindow,
  insideAfaiDomain,
  parseAfaiGrid,
  parseAfaiProduct,
  queryPoint,
  summarizeAfai,
  type AfaiProduct,
  type AfaiWindow,
} from "./sargassum-afai";
import {
  FORCING_FORECAST_DAYS,
  FORCING_HALF_STEPS,
  FORCING_STEP_DEG,
  OPEN_METEO_MARINE_ATTRIBUTION,
  OPEN_METEO_WIND_ATTRIBUTION,
  SMOC_DOI,
  SMOC_GRID_DEG,
  dedupeForcingNodes,
  forcingGrid,
  openMeteoForecastUrl,
  openMeteoMarineUrl,
  parseOpenMeteoVectors,
} from "./sargassum-forcing";

export const SARGASSUM_AFAI_TTL_SECONDS = 6 * 3600;
export const SARGASSUM_FORCING_TTL_SECONDS = 3600;
const FORCING_STALE_WINDOW_MS = 7 * 86400000;

/** Forecast slot shared by every visitor at this rounded point. */
export function forcingModelRun(nowMs: number): string {
  return String(Math.floor(nowMs / (SARGASSUM_FORCING_TTL_SECONDS * 1000)));
}

interface AfaiQuery {
  key: string;
  lat: number;
  lon: number;
  product: AfaiProduct;
  coverage: boolean;
  window: AfaiWindow | null;
}

interface ForcingQuery {
  key: string;
  lat: number;
  lon: number;
  coverage: boolean;
}

function guard(url: string, assert: (value: string) => void) {
  try {
    assert(url);
  } catch (error) {
    if (error instanceof RelayError)
      throw new PartnerError(error.code, error.status, error.message);
    throw error;
  }
}

function readOnly(request: Request, allowed: readonly string[]) {
  if (!["GET", "HEAD"].includes(request.method)) {
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET and HEAD only");
  }
  const url = new URL(request.url);
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  return url;
}

function coordinate(raw: string | null, min: number, max: number, name: string): number {
  if (raw == null || !/^-?\d+(?:\.\d+)?$/u.test(raw))
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max)
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  return value;
}

export function normalizeSargassumAfaiRequest(request: Request): AfaiQuery {
  const url = readOnly(request, ["lat", "lon", "product"]);
  const lat = coordinate(url.searchParams.get("lat"), -90, 90, "lat");
  const lon = coordinate(url.searchParams.get("lon"), -180, 180, "lon");
  const product = parseAfaiProduct(url.searchParams.get("product"));
  if (!product) throw new PartnerError("INVALID_INPUT", 400, "Invalid product");
  const center = queryPoint(lat, lon);
  const coverage = insideAfaiDomain(lat, lon) && insideAfaiDomain(center.lat, center.lon);
  const window = coverage ? afaiWindow(center.lat, center.lon) : null;
  return {
    key: `sargassum-afai:v1:${product}:${center.lat}:${center.lon}`,
    lat: center.lat,
    lon: center.lon,
    product,
    coverage: coverage && window != null,
    window,
  };
}

export function normalizeSargassumForcingRequest(request: Request): ForcingQuery {
  const url = readOnly(request, ["lat", "lon"]);
  const lat = coordinate(url.searchParams.get("lat"), -90, 90, "lat");
  const lon = coordinate(url.searchParams.get("lon"), -180, 180, "lon");
  const center = queryPoint(lat, lon);
  const coverage = insideAfaiDomain(lat, lon) && insideAfaiDomain(center.lat, center.lon);
  return {
    key: `sargassum-forcing:v2:${center.lat}:${center.lon}`,
    lat: center.lat,
    lon: center.lon,
    coverage,
  };
}

function lastForcingKey(lat: number, lon: number): string {
  return `sargassum-forcing:last:v2:${lat}:${lon}`;
}

function isStoredForcing(value: unknown): value is {
  coverage: true;
  fetchedAt: string;
  currents: object;
  wind: object;
} {
  if (!value || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  return (
    body.coverage === true &&
    typeof body.fetchedAt === "string" &&
    Number.isFinite(Date.parse(body.fetchedAt)) &&
    !!body.currents &&
    typeof body.currents === "object" &&
    !!body.wind &&
    typeof body.wind === "object"
  );
}

function storedForcingUsable(fetchedAt: string, nowMs: number): boolean {
  const freshEnd = Date.parse(fetchedAt) + SARGASSUM_FORCING_TTL_SECONDS * 1000;
  return nowMs - freshEnd <= FORCING_STALE_WINDOW_MS;
}

async function rememberStoredForcing(
  store: RelayStore,
  lat: number,
  lon: number,
  response: Response,
): Promise<Response> {
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (!isStoredForcing(body)) return response;
  const entry: RelayEntry = {
    text: JSON.stringify(body),
    status: 200,
    headers: [["Content-Type", "application/json"]],
    expires: Date.parse(body.fetchedAt) + SARGASSUM_FORCING_TTL_SECONDS * 1000,
  };
  try {
    await store.set(lastForcingKey(lat, lon), entry);
  } catch {
    return response;
  }
  return response;
}

async function serveStoredForcing(
  store: RelayStore,
  lat: number,
  lon: number,
  response: Response,
  nowMs: number,
): Promise<Response> {
  let saved: RelayEntry | undefined;
  try {
    saved = await store.get(lastForcingKey(lat, lon));
  } catch {
    return response;
  }
  if (!saved) return response;
  let payload: unknown;
  try {
    payload = JSON.parse(saved.text);
  } catch {
    return response;
  }
  if (!isStoredForcing(payload) || !storedForcingUsable(payload.fetchedAt, nowMs)) return response;
  const failure = (await response.json().catch(() => null)) as {
    error?: { code?: unknown; message?: unknown };
  } | null;
  const code = failure?.error?.code;
  const message = failure?.error?.message;
  const expiresAt = Number.isFinite(saved.expires)
    ? new Date(saved.expires).toISOString()
    : payload.fetchedAt;
  return Response.json(
    {
      ...payload,
      cache: {
        scope: store.scope,
        hit: true,
        stale: true,
        ttlSeconds: SARGASSUM_FORCING_TTL_SECONDS,
        expiresAt,
      },
      warning: {
        code: typeof code === "string" ? code : "RATE_LIMIT",
        message: typeof message === "string" ? message : "Open-Meteo rate limit reached",
      },
    },
    { headers: { "Cache-Control": "no-store", "X-Relay-Cache-Scope": store.scope } },
  );
}

function outside(lat: number, lon: number) {
  return {
    coverage: false as const,
    reason: "outside_afai_domain",
    domain: AFAI_DOMAIN,
    requested: { lat, lon },
  };
}

export const createSargassumAfaiRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now?: () => number,
) =>
  createPartnerRelay(
    {
      source: "AOML AFAI",
      normalize: normalizeSargassumAfaiRequest,
      ttlSeconds: () => SARGASSUM_AFAI_TTL_SECONDS,
      timeoutMs: SARGASSUM_RELAY_TIMEOUT_MS,
      run: async (query, fetchImpl, signal) => {
        if (!query.coverage || !query.window) return outside(query.lat, query.lon);
        const upstream = afaiGriddapUrl(query.product, query.window);
        guard(upstream, assertAomlAfaiUrl);
        const response = await upstreamGet(fetchImpl, upstream, {
          origin: AOML_AFAI_ORIGIN,
          accept: "application/json",
          maxBytes: 2_000_000,
          signal,
          source: "AOML AFAI",
        });
        let parsed: ReturnType<typeof parseAfaiGrid>;
        try {
          parsed = parseAfaiGrid(JSON.parse(response.text));
        } catch (error) {
          if (error instanceof PartnerError) throw error;
          throw new PartnerError("PARSE_FAILURE", 502, "Invalid AOML AFAI response");
        }
        return {
          coverage: true,
          datasetId: afaiDatasetId(query.product),
          productDays: Number(query.product),
          afaiTime: parsed.time,
          pixels: parsed.pixels,
          counts: summarizeAfai(parsed.pixels),
          window: query.window,
          requested: { lat: query.lat, lon: query.lon },
          attribution: "NOAA AOML / USF AFAI",
          reference: `Hu et al. 2015, doi:${HU_2015_DOI}; Wang & Hu 2016, doi:${WANG_HU_2016_DOI}`,
          sourceUrl: `https://cwcgom.aoml.noaa.gov/erddap/info/${afaiDatasetId(query.product)}/index.html`,
        };
      },
    },
    store,
    fetcher,
    now,
  );

export const createSargassumForcingRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now?: () => number,
  gate: OpenMeteoGate = sharedOpenMeteoGate(),
) => {
  const clock = now ?? Date.now;
  const relay = createPartnerRelay(
    {
      source: "Open-Meteo",
      normalize: (request) => {
        const query = normalizeSargassumForcingRequest(request);
        const modelRun = forcingModelRun(clock());
        return { ...query, modelRun, key: `${query.key}:${modelRun}` };
      },
      ttlSeconds: () => SARGASSUM_FORCING_TTL_SECONDS,
      timeoutMs: SARGASSUM_RELAY_TIMEOUT_MS,
      run: async (query, fetchImpl, signal) => {
        if (!query.coverage) return outside(query.lat, query.lon);
        const points = forcingGrid(query.lat, query.lon);
        if (!points.length || points.length > 121)
          throw new PartnerError("INVALID_INPUT", 400, "Invalid forcing grid");
        const marineUrl = openMeteoMarineUrl(points);
        const windUrl = openMeteoForecastUrl(points);
        guard(marineUrl, assertOpenMeteoMarineUrl);
        guard(windUrl, assertOpenMeteoForecastUrl);
        // Concurrency limit, one 429 retry and a short shared back-off for Open-Meteo.
        const openMeteo = gate.wrap(fetchImpl);
        const [marine, wind] = await Promise.all([
          upstreamGet(openMeteo, marineUrl, {
            origin: "https://marine-api.open-meteo.com",
            accept: "application/json",
            maxBytes: 3_000_000,
            signal,
            source: "Open-Meteo Marine",
          }),
          upstreamGet(openMeteo, windUrl, {
            origin: "https://api.open-meteo.com",
            accept: "application/json",
            maxBytes: 3_000_000,
            signal,
            source: "Open-Meteo Forecast",
          }),
        ]);
        let currents: ReturnType<typeof dedupeForcingNodes>;
        let winds: ReturnType<typeof dedupeForcingNodes>;
        try {
          currents = dedupeForcingNodes(
            parseOpenMeteoVectors(
              JSON.parse(marine.text),
              "ocean_current_velocity",
              "ocean_current_direction",
              "to",
            ),
          );
          winds = dedupeForcingNodes(
            parseOpenMeteoVectors(
              JSON.parse(wind.text),
              "wind_speed_10m",
              "wind_direction_10m",
              "from",
            ),
          );
        } catch (error) {
          if (error instanceof PartnerError) throw error;
          throw new PartnerError("PARSE_FAILURE", 502, "Invalid Open-Meteo response");
        }
        return {
          coverage: true,
          modelRun: query.modelRun,
          requested: { lat: query.lat, lon: query.lon },
          grid: {
            stepDeg: FORCING_STEP_DEG,
            halfSteps: FORCING_HALF_STEPS,
            forecastDays: FORCING_FORECAST_DAYS,
            requestedPoints: points.length,
            currentNodes: currents.field.nodes.length,
            windNodes: winds.field.nodes.length,
            collapsedDuplicates: currents.collapsed + winds.collapsed,
            coastalCellDeg: SMOC_GRID_DEG,
          },
          currents: currents.field,
          wind: winds.field,
          attribution: {
            marine: OPEN_METEO_MARINE_ATTRIBUTION,
            wind: OPEN_METEO_WIND_ATTRIBUTION,
            smocDoi: SMOC_DOI,
          },
        };
      },
    },
    store,
    fetcher,
    clock,
  );
  return async (request: Request) => {
    const response = await relay(request);
    let query: ForcingQuery;
    try {
      query = normalizeSargassumForcingRequest(request);
    } catch {
      return response;
    }
    if (response.status === 429)
      return serveStoredForcing(store, query.lat, query.lon, response, clock());
    if (response.ok) return rememberStoredForcing(store, query.lat, query.lon, response);
    return response;
  };
};

let afaiRelay: ReturnType<typeof createSargassumAfaiRelay> | undefined;
let forcingRelay: ReturnType<typeof createSargassumForcingRelay> | undefined;
export const sargassumAfaiRelay = (request: Request) =>
  (afaiRelay ??= createSargassumAfaiRelay(sharedStore()))(request);
export const sargassumForcingRelay = (request: Request) =>
  (forcingRelay ??= createSargassumForcingRelay(sharedStore()))(request);
