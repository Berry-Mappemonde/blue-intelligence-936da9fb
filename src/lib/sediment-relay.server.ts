import { PartnerError } from "./geo-seismic";
import { assertSedimentUpstream, RelayError, SEDIMENT_RELAY_TIMEOUT_MS } from "./bi-relay-policy";
import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import { sharedOpenMeteoGate, type OpenMeteoGate } from "./open-meteo-gate.server";
import type { PresetId } from "./places";
import {
  buildGauges,
  parseLocationNames,
  parseOpenMeteoMarine,
  parseUsgsContinuous,
  readNdccFiles,
  SedimentParseError,
  selectSedimentStation,
  turbidityRegion,
  type GaugePair,
  type MarineParse,
  type NdccReport,
  type NdccStation,
  type TurbidityRegion,
} from "./sediment-sources";
import {
  ndbcRealtimeUrl,
  openMeteoMarineUrl,
  usgsLakeTurbidityUrl,
  usgsLocationNamesUrl,
  usgsNycTurbidityUrl,
  type NdccSuffix,
} from "./sediment-urls";

const MB = 1_000_000;

export interface SedimentQuery {
  key: string;
  lat: number;
  lon: number;
  preset: PresetId;
}

function coord(raw: string | null, min: number, max: number, name: string): number {
  if (raw == null || !/^-?\d+(\.\d+)?$/.test(raw.trim()))
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max)
    throw new PartnerError("INVALID_INPUT", 400, `Invalid ${name}`);
  return value;
}

export function normalizeSedimentRequest(request: Request): SedimentQuery {
  if (!["GET", "HEAD"].includes(request.method))
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET and HEAD only");
  const url = new URL(request.url);
  if (url.pathname !== "/api/sediment-budget")
    throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown sediment route");
  const forbidden = [
    "url",
    "upstream",
    "host",
    "href",
    "station",
    "bbox",
    "site",
    "monitoring_location_id",
  ];
  for (const key of url.searchParams.keys()) {
    if (forbidden.includes(key))
      throw new PartnerError("INVALID_INPUT", 400, "Client-supplied upstream is not accepted");
    if (!["lat", "lon", "preset"].includes(key) || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, `Unsupported parameter: ${key}`);
    }
  }
  const lat = coord(url.searchParams.get("lat"), -90, 90, "lat");
  const lon = coord(url.searchParams.get("lon"), -180, 180, "lon");
  const presetRaw = url.searchParams.get("preset") ?? "world";
  if (presetRaw !== "nyc" && presetRaw !== "pr-usvi" && presetRaw !== "world") {
    throw new PartnerError("INVALID_INPUT", 400, "Invalid preset");
  }
  return { key: `sediment:v1:${lat.toFixed(3)},${lon.toFixed(3)}`, lat, lon, preset: presetRaw };
}

async function grab(
  fetcher: Fetcher,
  url: string,
  signal: AbortSignal,
  accept: string,
  maxBytes: number,
  allow: number[] = [],
) {
  try {
    assertSedimentUpstream(url);
  } catch (error) {
    if (error instanceof RelayError) throw new PartnerError("PATH_NOT_ALLOWED", 500, error.message);
    throw error;
  }
  return upstreamGet(fetcher, url, {
    origin: new URL(url).origin,
    accept,
    maxBytes,
    signal,
    allow,
    source: "Sediment budget",
  });
}

interface SourceFailure {
  ok: false;
  code: string;
  message: string;
}

function failureOf(error: unknown): SourceFailure {
  if (error instanceof PartnerError) return { ok: false, code: error.code, message: error.message };
  if (error instanceof SedimentParseError || error instanceof SyntaxError)
    return { ok: false, code: "PARSE_FAILURE", message: error.message };
  return { ok: false, code: "UPSTREAM_OUTAGE", message: "Sediment source is unavailable" };
}

async function loadNdcc(
  station: NdccStation,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<{ ok: true; station: NdccStation; report: NdccReport } | SourceFailure> {
  try {
    const suffixes: NdccSuffix[] = ["txt", "spec", "adcp", "ocean"];
    const texts: Record<NdccSuffix, string | null> = {
      txt: null,
      spec: null,
      adcp: null,
      ocean: null,
    };
    await Promise.all(
      suffixes.map(async (suffix) => {
        const response = await grab(
          fetcher,
          ndbcRealtimeUrl(station.id, suffix),
          signal,
          "text/plain",
          2 * MB,
          [404],
        );
        texts[suffix] = response.status === 404 ? null : response.text;
      }),
    );
    return { ok: true, station, report: readNdccFiles(texts) };
  } catch (error) {
    if (signal.aborted) throw error;
    return failureOf(error);
  }
}

async function loadMarine(
  lat: number,
  lon: number,
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<{ ok: true; marine: MarineParse } | SourceFailure> {
  try {
    const response = await grab(
      fetcher,
      openMeteoMarineUrl(lat, lon),
      signal,
      "application/json",
      MB,
    );
    return { ok: true, marine: parseOpenMeteoMarine(JSON.parse(response.text) as unknown) };
  } catch (error) {
    if (signal.aborted) throw error;
    return failureOf(error);
  }
}

async function loadUsgs(
  region: TurbidityRegion,
  place: { lat: number; lon: number },
  fetcher: Fetcher,
  signal: AbortSignal,
): Promise<
  | {
      ok: true;
      region: TurbidityRegion;
      partial: boolean;
      namesPartial: boolean;
      gauges: GaugePair[];
      limitation: string;
    }
  | SourceFailure
> {
  if (region === "none") {
    return {
      ok: true,
      region,
      partial: false,
      namesPartial: false,
      gauges: [],
      limitation: "outside-turbidity-presets",
    };
  }
  try {
    const continuousUrl = region === "nyc-bbox" ? usgsNycTurbidityUrl() : usgsLakeTurbidityUrl();
    const continuous = await grab(fetcher, continuousUrl, signal, "application/json", 2 * MB);
    const parsed = parseUsgsContinuous(JSON.parse(continuous.text) as unknown);
    const turbidityIds = [
      ...new Set(
        parsed.observations.filter((obs) => obs.parameter === "63680").map((obs) => obs.siteId),
      ),
    ].sort();
    const namesUrl = usgsLocationNamesUrl(turbidityIds);
    let names: ReturnType<typeof parseLocationNames> = [];
    let namesPartial = turbidityIds.length > 20;
    if (namesUrl) {
      try {
        const named = await grab(fetcher, namesUrl, signal, "application/json", 2 * MB);
        names = parseLocationNames(JSON.parse(named.text) as unknown);
      } catch (error) {
        if (signal.aborted) throw error;
        namesPartial = true;
      }
    }
    return {
      ok: true,
      region,
      partial: parsed.partial,
      namesPartial,
      gauges: buildGauges(parsed.observations, names, place),
      limitation: region === "pr-lake" ? "pr-lake-not-coastal" : "nyc-bbox-not-a-shoreline-survey",
    };
  } catch (error) {
    if (signal.aborted) throw error;
    return failureOf(error);
  }
}

export function createSedimentRelay(
  store: Parameters<typeof createPartnerRelay>[1],
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
  timeoutMs = SEDIMENT_RELAY_TIMEOUT_MS,
  gate: OpenMeteoGate = sharedOpenMeteoGate(),
) {
  return createPartnerRelay<SedimentQuery>(
    {
      source: "Sediment budget",
      normalize: normalizeSedimentRequest,
      ttlSeconds: () => 600,
      timeoutMs,
      async run(query, fetchImpl, signal) {
        const station = selectSedimentStation(query.lat, query.lon);
        const region = turbidityRegion(query.lat, query.lon);
        const [ndbc, marine, usgs] = await Promise.all([
          station ? loadNdcc(station, fetchImpl, signal) : Promise.resolve(null),
          // Open-Meteo marine shares the concurrency limit, 429 retry and back-off.
          loadMarine(query.lat, query.lon, gate.wrap(fetchImpl), signal),
          loadUsgs(region, query, fetchImpl, signal),
        ]);
        // Every source in scope for this place failed: an outage, never a cached success, so the
        // stale entry (if any) is served with a warning and the next visitor retries.
        // A source that answered with no data is ok and keeps the 200.
        const scoped = [marine, ndbc, region === "none" ? null : usgs].filter(
          (item): item is NonNullable<typeof item> => item != null,
        );
        const failures = scoped.flatMap((item) => (item.ok ? [] : [item.code]));
        if (failures.length === scoped.length) {
          if (failures.includes("TIMEOUT"))
            throw new PartnerError("TIMEOUT", 504, "Sediment sources timed out");
          if (failures.includes("RATE_LIMIT"))
            throw new PartnerError("RATE_LIMIT", 429, "Sediment sources are rate limited");
          throw new PartnerError("UPSTREAM_OUTAGE", 502, "Sediment sources are unavailable");
        }
        const absent = {
          latest: null,
          latestReason: null,
          swell: null,
          swellReason: null,
          adcp: null,
          adcpReason: null,
          buoyTurbidity: null,
          buoyTurbidityReason: null,
        };
        const ndbcBody =
          ndbc == null
            ? {
                ok: true,
                code: null,
                station: null,
                reason: "no-station-within-range",
                ...absent,
                latestReason: "no-station-within-range",
                periodAssumption: "ndbc-dpd-as-te" as const,
              }
            : ndbc.ok
              ? {
                  ok: true,
                  code: null,
                  station: ndbc.station,
                  reason: null,
                  ...ndbc.report,
                  periodAssumption: "ndbc-dpd-as-te" as const,
                }
              : {
                  ok: false,
                  code: ndbc.code,
                  message: ndbc.message,
                  station,
                  reason: ndbc.code,
                  ...absent,
                  periodAssumption: "ndbc-dpd-as-te" as const,
                };
        const marineBody = marine.ok
          ? {
              ok: true,
              code: null,
              ...marine.marine,
              periodAssumption: "open-meteo-wave-period-as-te" as const,
            }
          : {
              ok: false,
              code: marine.code,
              message: marine.message,
              sampled: null,
              current: null,
              hourly: null,
              periodAssumption: "open-meteo-wave-period-as-te" as const,
            };
        const usgsBody = usgs.ok
          ? usgs
          : {
              ok: false as const,
              code: usgs.code,
              message: usgs.message,
              region,
              partial: false,
              namesPartial: false,
              gauges: [],
              limitation:
                region === "pr-lake"
                  ? "pr-lake-not-coastal"
                  : region === "nyc-bbox"
                    ? "nyc-bbox-not-a-shoreline-survey"
                    : "outside-turbidity-presets",
            };
        return {
          query: { lat: query.lat, lon: query.lon, preset: query.preset },
          ndbc: ndbcBody,
          marine: marineBody,
          usgs: usgsBody,
          etopoUsed: false,
          navigableDepthFromEtopo: null,
          turbidityConvertedToSsc: false,
        };
      },
    },
    store,
    fetcher,
    now,
  );
}

const relay = createSedimentRelay(sharedStore());
export const sedimentRelay = (request: Request) => relay(request);
