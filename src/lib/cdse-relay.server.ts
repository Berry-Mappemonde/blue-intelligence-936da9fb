import { getCdseAccessToken } from "./eo-credentials.server";

import { SENTINEL2_COASTAL_EVALSCRIPT } from "./eo-coastal";
export { SENTINEL2_COASTAL_EVALSCRIPT } from "./eo-coastal";

export const MIN_VALID_WATER_FRACTION = 0.2;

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
      const from = new Date(now.getTime() - 10 * 86_400_000).toISOString();
      const to = now.toISOString();
      const catRes = await fetchImpl(
        "https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${auth.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            bbox,
            datetime: `${from}/${to}`,
            collections: ["sentinel-2-l2a", "sentinel-1-grd"],
            limit: 6,
          }),
          redirect: "manual",
          signal: AbortSignal.timeout(8000),
        },
      );
      if (catRes.ok) {
        const fc = (await catRes.json()) as {
          features?: Array<{
            id?: string;
            collection?: string;
            properties?: {
              datetime?: string;
              "eo:cloud_cover"?: number;
              "sar:polarizations"?: string[];
            };
          }>;
        };
        const features = Array.isArray(fc.features) ? fc.features : [];
        const s2 = features.find((f) => f.collection === "sentinel-2-l2a");
        const s1 = features.find((f) => f.collection === "sentinel-1-grd");
        const cloud = s2?.properties?.["eo:cloud_cover"] ?? null;
        const observedAtUtc = s2?.properties?.datetime ?? null;
        const stats = observedAtUtc
          ? await fetchWaterStats(fetchImpl, auth.accessToken, bbox, observedAtUtc).catch(
              () => null,
            )
          : null;
        const checked = evaluateOpticalWaterQuality({
          validWaterFraction: stats?.validWaterFraction ?? null,
          cloudCoverPct: cloud,
          ndtiP50: stats?.ndtiP50 ?? null,
          ndciP50: stats?.ndciP50 ?? null,
          faiP90: stats?.faiP90 ?? null,
          sceneId: s2?.id ?? null,
          observedAtUtc,
        });
        const polarizations = s1?.properties?.["sar:polarizations"] ?? [];
        const reason = !s2 ? "no_scene" : !stats ? "upstream_error" : checked.reason;
        return {
          status: checked.accepted || Boolean(s1) ? "ok" : "unavailable",
          ...(reason !== undefined ? { reason } : {}),
          provenanceMode: "live",
          sentinel2Optical: checked.optical,
          sentinel1Sar: {
            sceneId: s1?.id ?? null,
            observedAtUtc: s1?.properties?.datetime ?? null,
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
        };
      }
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

  return {
    status: "unavailable",
    reason: auth.ok ? "upstream_error" : auth.reason,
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
