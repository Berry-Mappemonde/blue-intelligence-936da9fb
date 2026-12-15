import { getCdseAccessToken } from "./eo-credentials.server";

import { SENTINEL2_COASTAL_EVALSCRIPT } from "./eo-coastal";
export { SENTINEL2_COASTAL_EVALSCRIPT } from "./eo-coastal";

export const MIN_VALID_WATER_FRACTION = 0.2;

/** Public CDSE STAC search. Same endpoint as the Copernicus notebook and search_stac.py. */
export const CDSE_STAC_SEARCH_URL = "https://stac.dataspace.copernicus.eu/v1/search";
const STAC_LOOKBACK_MS = 90 * 86_400_000;
const STAC_COLLECTIONS = ["sentinel-2-l2a", "sentinel-1-grd"] as const;
const STAC_SEARCH_LIMIT = 5;

export interface CdseCoastalSummary {
  status: "ok" | "unavailable";
  reason?:
    | "cloud_cover"
    | "credentials_not_configured"
    | "upstream_error"
    | "upstream_auth_failed"
    | "no_scene";
  provenanceMode: "live" | "recorded_fixture";
  sentinel2Optical: {
    sceneId: string | null;
    observedAtUtc: string | null;
    validWaterFraction: number | null;
    cloudCoverPct: number | null;
    ndtiP50: number | null;
    ndciP50: number | null;
    faiP90: number | null;
  };
  sentinel1Sar: {
    sceneId: string | null;
    observedAtUtc: string | null;
    polarization: "VV+VH" | null;
    allWeatherSurfaceNote: string | null;
  };
  sentinel3And5p: {
    olciTsmNnGPerM3: number | null;
    tropomiAerAi: number | null;
    tropomiNo2MolPerM2: number | null;
    observedAtUtc: string | null;
  };
  glofasContext: {
    dischargeM3s: number | null;
    kind: "modeled_reanalysis";
    note: string;
  } | null;
  /** Set when a Sentinel Hub statistics call failed. Stripped before the HTTP response. */
  statisticsFailed?: true;
}

export function evaluateOpticalWaterQuality(input: {
  validWaterFraction: number | null;
  cloudCoverPct: number | null;
  ndtiP50: number | null;
  ndciP50: number | null;
  faiP90: number | null;
  sceneId: string | null;
  observedAtUtc: string | null;
}): {
  accepted: boolean;
  reason?: "cloud_cover";
  optical: CdseCoastalSummary["sentinel2Optical"];
} {
  if (
    input.validWaterFraction === null ||
    !Number.isFinite(input.validWaterFraction) ||
    input.validWaterFraction < MIN_VALID_WATER_FRACTION ||
    input.validWaterFraction > 1
  ) {
    return {
      accepted: false,
      reason: "cloud_cover",
      optical: {
        sceneId: input.sceneId,
        observedAtUtc: input.observedAtUtc,
        validWaterFraction:
          input.validWaterFraction !== null && Number.isFinite(input.validWaterFraction)
            ? Number(input.validWaterFraction.toFixed(3))
            : null,
        cloudCoverPct: input.cloudCoverPct,
        ndtiP50: null,
        ndciP50: null,
        faiP90: null,
      },
    };
  }
  return {
    accepted: true,
    optical: {
      sceneId: input.sceneId,
      observedAtUtc: input.observedAtUtc,
      validWaterFraction: Number(input.validWaterFraction.toFixed(3)),
      cloudCoverPct: input.cloudCoverPct,
      ndtiP50: input.ndtiP50 !== null ? Number(input.ndtiP50.toFixed(4)) : null,
      ndciP50: input.ndciP50 !== null ? Number(input.ndciP50.toFixed(4)) : null,
      faiP90: input.faiP90 !== null ? Number(input.faiP90.toFixed(4)) : null,
    },
  };
}

interface BandStats {
  sampleCount?: number;
  noDataCount?: number;
  percentiles?: Record<string, number>;
}

async function fetchWaterStats(
  fetchImpl: typeof fetch,
  token: string,
  bbox: number[],
  observedAtUtc: string,
) {
  const observed = Date.parse(observedAtUtc);
  if (!Number.isFinite(observed)) return null;
  const from = new Date(observed - 1000).toISOString();
  const to = new Date(observed + 1000).toISOString();
  const response = await fetchImpl("https://sh.dataspace.copernicus.eu/api/v1/statistics", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      input: { bounds: { bbox }, data: [{ type: "sentinel-2-l2a" }] },
      aggregation: {
        timeRange: { from, to },
        aggregationInterval: { of: "P1D", lastIntervalBehavior: "SHORTEN" },
        width: 400,
        height: 400,
        evalscript: SENTINEL2_COASTAL_EVALSCRIPT,
      },
      calculations: {
        ndti: { statistics: { default: { percentiles: { k: [50] } } } },
        ndci: { statistics: { default: { percentiles: { k: [50] } } } },
        fai: { statistics: { default: { percentiles: { k: [90] } } } },
      },
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    data?: Array<{ outputs?: Record<string, { bands?: { B0?: { stats?: BandStats } } }> }>;
  };
  const outputs = body.data?.[0]?.outputs;
  const stats = outputs?.["ndti"]?.bands?.B0?.stats;
  const { sampleCount, noDataCount } = stats ?? {};
  if (
    sampleCount == null ||
    noDataCount == null ||
    !Number.isInteger(sampleCount) ||
    !Number.isInteger(noDataCount) ||
    sampleCount <= 0 ||
    noDataCount < 0 ||
    noDataCount > sampleCount
  )
    return null;
  const percentile = (id: string, k: string) => {
    const percentiles = outputs?.[id]?.bands?.B0?.stats?.percentiles;
    const value = percentiles?.[k] ?? percentiles?.[String(Number(k))];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  return {
    validWaterFraction: (sampleCount - noDataCount) / sampleCount,
    ndtiP50: percentile("ndti", "50.0"),
    ndciP50: percentile("ndci", "50.0"),
    faiP90: percentile("fai", "90.0"),
  };
}

interface StacFeature {
  id?: string;
  collection?: string;
  properties?: {
    datetime?: string;
    "eo:cloud_cover"?: number;
    "sar:polarizations"?: string[];
  };
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function latestStacFeature(features: StacFeature[], collection: string): StacFeature | undefined {
  let best: StacFeature | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const feature of features) {
    if (!feature || feature.collection !== collection) continue;
    const observed = Date.parse(feature.properties?.datetime ?? "");
    const stamp = Number.isFinite(observed) ? observed : Number.NEGATIVE_INFINITY;
    if (!best || stamp > bestTime) {
      best = feature;
      bestTime = stamp;
    }
  }
  return best;
}

function stacSearchHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/geo+json",
    "Content-Type": "application/json",
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}

function stacSearchBody(
  collection: (typeof STAC_COLLECTIONS)[number],
  bbox: number[],
  fromIso: string,
  toIso: string,
): string {
  return JSON.stringify({
    bbox,
    collections: [collection],
    datetime: `${fromIso}/${toIso}`,
    limit: STAC_SEARCH_LIMIT,
    sortby: [{ field: "properties.datetime", direction: "desc" }],
  });
}

async function searchOneCdseCollection(
  fetchImpl: typeof fetch,
  token: string | null,
  collection: (typeof STAC_COLLECTIONS)[number],
  bbox: number[],
  fromIso: string,
  toIso: string,
): Promise<Response> {
  return fetchImpl(CDSE_STAC_SEARCH_URL, {
    method: "POST",
    headers: stacSearchHeaders(token),
    body: stacSearchBody(collection, bbox, fromIso, toIso),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
}

async function searchCdseStac(
  fetchImpl: typeof fetch,
  token: string,
  bbox: number[],
  fromIso: string,
  toIso: string,
): Promise<{ ok: true; features: StacFeature[] } | { ok: false }> {
  const features: StacFeature[] = [];
  let catalogueToken: string | null = token;
  let anyOk = false;
  for (const collection of STAC_COLLECTIONS) {
    let response = await searchOneCdseCollection(
      fetchImpl,
      catalogueToken,
      collection,
      bbox,
      fromIso,
      toIso,
    );
    // A Sentinel Hub client token is not a catalogue token. STAC search is public.
    if (catalogueToken && (response.status === 401 || response.status === 403)) {
      catalogueToken = null;
      response = await searchOneCdseCollection(fetchImpl, null, collection, bbox, fromIso, toIso);
    }
    if (!response.ok) continue;
    anyOk = true;
    const fc = (await response.json()) as { features?: StacFeature[] };
    if (Array.isArray(fc.features)) features.push(...fc.features);
  }
  return anyOk ? { ok: true, features } : { ok: false };
}

function unavailableCdseSummary(
  reason: NonNullable<CdseCoastalSummary["reason"]>,
): CdseCoastalSummary {
  return {
    status: "unavailable",
    reason,
    provenanceMode: "live",
    sentinel2Optical: {
      sceneId: null,
      observedAtUtc: null,
      validWaterFraction: null,
      cloudCoverPct: null,
      ndtiP50: null,
      ndciP50: null,
      faiP90: null,
    },
    sentinel1Sar: {
      sceneId: null,
      observedAtUtc: null,
      polarization: null,
      allWeatherSurfaceNote: null,
    },
    sentinel3And5p: {
      olciTsmNnGPerM3: null,
      tropomiAerAi: null,
      tropomiNo2MolPerM2: null,
      observedAtUtc: null,
    },
    glofasContext: null,
  };
}

export async function queryCdseCoastalSummary(
  lat: number,
  lon: number,
  options: {
    fetchImpl?: typeof fetch;
    hasLocalUsgsGauge?: boolean;
    allowFixtureFallback?: boolean;
  } = {},
): Promise<CdseCoastalSummary> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const auth = await getCdseAccessToken(fetchImpl);

  if (auth.ok) {
    try {
      const d = 0.02;
      const bbox = [
        Math.max(-180, lon - d),
        Math.max(-90, lat - d),
        Math.min(180, lon + d),
        Math.min(90, lat + d),
      ];
      const now = new Date();
      const from = new Date(now.getTime() - STAC_LOOKBACK_MS).toISOString();
      const to = now.toISOString();
      const catalogue = await searchCdseStac(fetchImpl, auth.accessToken, bbox, from, to);
      // The identity server already accepted the login. A catalogue refusal is not an auth failure.
      if (!catalogue.ok) return unavailableCdseSummary("upstream_error");
      const features = catalogue.features;
      const s2 = latestStacFeature(features, "sentinel-2-l2a");
      const s1 = latestStacFeature(features, "sentinel-1-grd");
      const cloud = finiteNumber(s2?.properties?.["eo:cloud_cover"]);
      const observedAtUtc =
        typeof s2?.properties?.datetime === "string" ? s2.properties.datetime : null;
      const sceneId = typeof s2?.id === "string" ? s2.id : null;
      // Statistics need a Sentinel Hub OAuth client. A cdse-public password token cannot call them.
      const stats =
        auth.mode === "client_credentials" && observedAtUtc
          ? await fetchWaterStats(fetchImpl, auth.accessToken, bbox, observedAtUtc).catch(
              () => null,
            )
          : null;
      const statisticsFailed =
        auth.mode === "client_credentials" && Boolean(observedAtUtc) && !stats;
      const checked = stats
        ? evaluateOpticalWaterQuality({
            validWaterFraction: stats.validWaterFraction,
            cloudCoverPct: cloud,
            ndtiP50: stats.ndtiP50,
            ndciP50: stats.ndciP50,
            faiP90: stats.faiP90,
            sceneId,
            observedAtUtc,
          })
        : null;
      const rawPolarizations = s1?.properties?.["sar:polarizations"];
      const polarizations = Array.isArray(rawPolarizations) ? rawPolarizations : [];
      if (!s2 && !s1) return unavailableCdseSummary("no_scene");
      const blockedByCloud = Boolean(checked && !checked.accepted);
      const reason = !s2 ? "no_scene" : blockedByCloud ? checked?.reason : undefined;
      return {
        status: blockedByCloud && !s1 ? "unavailable" : "ok",
        ...(reason !== undefined ? { reason } : {}),
        provenanceMode: "live",
        sentinel2Optical: checked
          ? checked.optical
          : {
              sceneId,
              observedAtUtc,
              validWaterFraction: null,
              cloudCoverPct: cloud,
              ndtiP50: null,
              ndciP50: null,
              faiP90: null,
            },
        sentinel1Sar: {
          sceneId: typeof s1?.id === "string" ? s1.id : null,
          observedAtUtc:
            typeof s1?.properties?.datetime === "string" ? s1.properties.datetime : null,
          polarization:
            polarizations.includes("VV") && polarizations.includes("VH") ? "VV+VH" : null,
          allWeatherSurfaceNote: s1
            ? "All-weather C-band SAR pass catalogued (undifferentiated roughness/slick context)."
            : null,
        },
        sentinel3And5p: {
          olciTsmNnGPerM3: null,
          tropomiAerAi: null,
          tropomiNo2MolPerM2: null,
          observedAtUtc: null,
        },
        glofasContext: null,
        ...(statisticsFailed ? { statisticsFailed: true as const } : {}),
      };
    } catch {
      // Fall through cleanly
    }
  }

  if (options.allowFixtureFallback) {
    const isMarseille = lon > 5.0 && lon < 5.6 && lat > 43.1 && lat < 43.5;
    return {
      status: "ok",
      provenanceMode: "recorded_fixture",
      sentinel2Optical: {
        sceneId: isMarseille
          ? "S2B_MSIL2A_20261202T102319_N0511_R065_T31TFJ"
          : "S2A_MSIL2A_20261203T145731_N0511_R039_T19QHA",
        observedAtUtc: isMarseille ? "2026-12-02T10:23:19Z" : "2026-12-03T14:57:31Z",
        validWaterFraction: 0.84,
        cloudCoverPct: 12.4,
        ndtiP50: isMarseille ? -0.182 : -0.094,
        ndciP50: isMarseille ? -0.041 : 0.018,
        faiP90: isMarseille ? -0.004 : 0.012,
      },
      sentinel1Sar: {
        sceneId: isMarseille
          ? "S1A_IW_GRDH_1SDV_20261203T052811"
          : "S1A_IW_GRDH_1SDV_20261203T222844",
        observedAtUtc: isMarseille ? "2026-12-03T05:28:11Z" : "2026-12-03T22:28:44Z",
        polarization: "VV+VH",
        allWeatherSurfaceNote:
          "All-weather C-band SAR backscatter nominal; slick screening does not separate biogenic film from mineral oil.",
      },
      sentinel3And5p: {
        olciTsmNnGPerM3: isMarseille ? 2.4 : 4.1,
        tropomiAerAi: isMarseille ? -0.2 : 0.65,
        tropomiNo2MolPerM2: isMarseille ? 0.000074 : 0.000058,
        observedAtUtc: "2026-12-03T17:15:00Z",
      },
      glofasContext:
        options.hasLocalUsgsGauge === false
          ? {
              dischargeM3s: 1480,
              kind: "modeled_reanalysis",
              note: "CEMS GloFAS modeled river discharge (outside USGS gauge coverage; never ranked as in-situ measurement).",
            }
          : null,
    };
  }

  return unavailableCdseSummary(auth.ok ? "upstream_error" : auth.reason);
}
