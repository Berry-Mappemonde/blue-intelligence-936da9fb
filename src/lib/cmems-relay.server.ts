import { CMEMS_COASTAL_SDB_LAYER } from "./bi-relay-policy";

export interface CmemsPointSummary {
  status: "ok" | "outside_coastal_sdb_mask" | "unavailable";
  provenanceMode: "live" | "recorded_fixture";
  depthM: number | null;
  available: boolean;
  reason?: "no_data" | "upstream_unavailable";
  lat: number;
  lon: number;
  sdb100m: {
    depthMslMeters: number | null;
    uncertaintyMeters: number | null;
    inversionMethod: string | null;
    datasetId: "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001";
    notForNavigation: true;
  };
  oceanContext: {
    salinityPsu: number | null;
    dissolvedOxygenMgL: number | null;
    significantWaveHeightM: number | null;
    peakWavePeriodS: number | null;
    kind: "modeled_bgc";
  };
  fetchedAtUtc: string;
}

export const OXYGEN_MMOL_M3_TO_MG_L = 0.0319988;

export function convertOxygenMmolM3ToMgL(mmolM3: number | null | undefined): number | null {
  if (typeof mmolM3 !== "number" || !Number.isFinite(mmolM3) || mmolM3 < 0) return null;
  return Number((mmolM3 * OXYGEN_MMOL_M3_TO_MG_L).toFixed(2));
}

function parseFeatureInfoMetres(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const metres = Number(value);
  return Number.isFinite(metres) ? Number(Math.abs(metres).toFixed(2)) : null;
}

function latLonToWebMercatorTilePixel(lat: number, lon: number, zoom = 12) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const n = Math.pow(2, zoom);
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tileCol = Math.floor(xFloat);
  const tileRow = Math.floor(yFloat);
  const i = Math.floor((xFloat - tileCol) * 256);
  const j = Math.floor((yFloat - tileRow) * 256);
  return { zoom, tileCol, tileRow, i, j };
}

const RECORDED_FIXTURES: Array<{
  name: string;
  bbox: [number, number, number, number];
  sdbDepth: number | null;
  sdbUnc: number | null;
  method: string | null;
  so: number;
  o2Mmol: number;
  vhm0: number;
  vtpk: number;
}> = [
  {
    name: "san-juan-pr",
    bbox: [-66.16, 18.42, -66.02, 18.51],
    sdbDepth: 4.8,
    sdbUnc: 0.9,
    method: "Sentinel-2 optical radiative-transfer + wave-kinematics composite",
    so: 35.9,
    o2Mmol: 204.5,
    vhm0: 1.45,
    vtpk: 8.6,
  },
  {
    name: "new-york-bight",
    bbox: [-74.1, 40.52, -73.75, 40.76],
    sdbDepth: 5.4,
    sdbUnc: 1.3,
    method: "Sentinel-2 coastal wave-kinematics + turbid-water composite",
    so: 30.8,
    o2Mmol: 248.0,
    vhm0: 0.95,
    vtpk: 6.8,
  },
  {
    name: "marseille-rade",
    bbox: [5.28, 43.24, 5.42, 43.34],
    sdbDepth: 6.2,
    sdbUnc: 0.7,
    method: "Sentinel-2 clear-water optical radiative-transfer inversion",
    so: 38.1,
    o2Mmol: 236.0,
    vhm0: 0.8,
    vtpk: 5.4,
  },
];

export function matchRecordedCmemsFixture(lat: number, lon: number) {
  return (
    RECORDED_FIXTURES.find(
      (f) => lon >= f.bbox[0] && lat >= f.bbox[1] && lon <= f.bbox[2] && lat <= f.bbox[3],
    ) || null
  );
}

export async function queryCmemsPointSummary(
  lat: number,
  lon: number,
  options: { fetchImpl?: typeof fetch; allowFixtureFallback?: boolean } = {},
): Promise<CmemsPointSummary> {
  const nowIso = new Date().toISOString();
  const fetchImpl = options.fetchImpl ?? fetch;
  const { zoom, tileCol, tileRow, i, j } = latLonToWebMercatorTilePixel(lat, lon, 12);
  const url =
    "https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetFeatureInfo&VERSION=1.0.0" +
    "&LAYER=" +
    encodeURIComponent(CMEMS_COASTAL_SDB_LAYER) +
    `&TILEMATRIXSET=EPSG%3A3857&TILEMATRIX=${zoom}&TILEROW=${tileRow}&TILECOL=${tileCol}&I=${i}&J=${j}&INFOFORMAT=application%2Fjson`;

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        value?: unknown;
        features?: Array<{ properties?: { value?: unknown; uncertainty?: unknown } }>;
      } | null;
      const properties = data?.features?.[0]?.properties;
      const depth = parseFeatureInfoMetres(
        properties && "value" in properties ? properties.value : data?.value,
      );
      return {
        status: depth !== null ? "ok" : "outside_coastal_sdb_mask",
        provenanceMode: "live",
        depthM: depth,
        available: depth !== null,
        ...(depth === null ? ({ reason: "no_data" } as const) : {}),
        lat,
        lon,
        sdb100m: {
          depthMslMeters: depth,
          uncertaintyMeters:
            depth === null ? null : parseFeatureInfoMetres(properties?.uncertainty),
          inversionMethod: depth !== null ? "CMEMS SDB 100 m L4 composite" : null,
          datasetId: "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001",
          notForNavigation: true,
        },
        oceanContext: {
          salinityPsu: null,
          dissolvedOxygenMgL: null,
          significantWaveHeightM: null,
          peakWavePeriodS: null,
          kind: "modeled_bgc",
        },
        fetchedAtUtc: nowIso,
      };
    }
  } catch {
    // Fall through to fixture if enabled or clean unavailable
  }

  if (options.allowFixtureFallback) {
    const fx = matchRecordedCmemsFixture(lat, lon);
    if (fx) {
      return {
        status: "ok",
        provenanceMode: "recorded_fixture",
        depthM: fx.sdbDepth,
        available: fx.sdbDepth !== null,
        ...(fx.sdbDepth === null ? ({ reason: "no_data" } as const) : {}),
        lat,
        lon,
        sdb100m: {
          depthMslMeters: fx.sdbDepth,
          uncertaintyMeters: fx.sdbUnc,
          inversionMethod: fx.method,
          datasetId: "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001",
          notForNavigation: true,
        },
        oceanContext: {
          salinityPsu: fx.so,
          dissolvedOxygenMgL: convertOxygenMmolM3ToMgL(fx.o2Mmol),
          significantWaveHeightM: fx.vhm0,
          peakWavePeriodS: fx.vtpk,
          kind: "modeled_bgc",
        },
        fetchedAtUtc: nowIso,
      };
    }
  }

  return {
    status: "unavailable",
    provenanceMode: "live",
    depthM: null,
    available: false,
    reason: "upstream_unavailable",
    lat,
    lon,
    sdb100m: {
      depthMslMeters: null,
      uncertaintyMeters: null,
      inversionMethod: null,
      datasetId: "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001",
      notForNavigation: true,
    },
    oceanContext: {
      salinityPsu: null,
      dissolvedOxygenMgL: null,
      significantWaveHeightM: null,
      peakWavePeriodS: null,
      kind: "modeled_bgc",
    },
    fetchedAtUtc: nowIso,
  };
}
