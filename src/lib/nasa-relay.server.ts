import { getEarthdataAuthHeader } from "./eo-credentials.server";

export interface NasaMissionCollectionSpec {
  family: string;
  shortName: string;
  daac: string;
  targetModules: string[];
  doi?: string;
}

export const NASA_COASTAL_COLLECTIONS: NasaMissionCollectionSpec[] = [
  {
    family: "SWOT KaRIn Coastal SSH",
    shortName: "SWOT_L2_LR_SSH_2.0",
    daac: "PO.DAAC",
    targetModules: ["m1", "m2", "m11"],
    doi: "10.5067/SWOT-SSH-2.0",
  },
  {
    family: "SWOT Estuarine Discharge",
    shortName: "SWOT_L2_HR_RiverSP_2.0",
    daac: "PO.DAAC",
    targetModules: ["m5", "m7"],
  },
  {
    family: "SWOT Harbor Water Pixel Cloud",
    shortName: "SWOT_L2_HR_PIXC_2.0",
    daac: "PO.DAAC",
    targetModules: ["m1", "m11"],
  },
  {
    family: "Sentinel-6 / Jason-3 Altimetry",
    shortName: "JASON_CS_S6A_L2_ALT_LR_STD_OST_NRT_F",
    daac: "PO.DAAC",
    targetModules: ["m1", "captain"],
  },
  {
    family: "GRACE-FO Coastal Aquifer Storage",
    shortName: "TELLUS_GRAC-GRFO_MASCON_CRI_GRID_RL06.3_V4",
    daac: "PO.DAAC",
    targetModules: ["m1", "m7"],
  },
  {
    family: "PACE OCI Hyperspectral Phytoplankton",
    shortName: "PACE_OCI_L2_BGC",
    daac: "OB.DAAC",
    targetModules: ["m5", "m8"],
  },
  {
    family: "PACE OCI Aerosols & Optics",
    shortName: "PACE_OCI_L2_AOP",
    daac: "OB.DAAC",
    targetModules: ["m5", "m10"],
  },
  {
    family: "GHRSST MUR 1 km SST",
    shortName: "MUR-JPL-L4-GLOB-v4.1",
    daac: "PO.DAAC",
    targetModules: ["m3"],
  },
  {
    family: "ISS ECOSTRESS 70 m Coastal Thermal",
    shortName: "ECO_L2T_LSTE",
    daac: "LP DAAC",
    targetModules: ["m3", "m7", "m9"],
  },
  {
    family: "SMAP Sea Surface Salinity & Soil Moisture",
    shortName: "SPL3SMP_E",
    daac: "NSIDC",
    targetModules: ["m1", "m5", "m7"],
  },
  {
    family: "CYGNSS Tropical Cyclone L-Band Wind",
    shortName: "CYGNSS_L2_V3.2",
    daac: "PO.DAAC",
    targetModules: ["m2", "watchroom"],
  },
  {
    family: "VIIRS Black Marble Night Lights",
    shortName: "VNP46A2",
    daac: "LAADS",
    targetModules: ["m11", "watchroom"],
  },
  {
    family: "GPM IMERG Half-Hourly Precipitation",
    shortName: "GPM_3IMERGHHL",
    daac: "GES DISC",
    targetModules: ["m1", "m6"],
    doi: "10.5067/GPM/IMERG/3B-HH-L/07",
  },
  {
    family: "MERRA-2 / GLDAS Aerosols & Runoff",
    shortName: "M2T1NXAER",
    daac: "GES DISC",
    targetModules: ["m5", "m10"],
  },
  {
    family: "Harmonized Landsat Sentinel-2 (HLS 30 m)",
    shortName: "HLSS30",
    daac: "LP DAAC",
    targetModules: ["m4", "m5", "m8"],
  },
  {
    family: "ISS EMIT Dust Mineralogy (60 m)",
    shortName: "EMITL2ARFL",
    daac: "LP DAAC",
    targetModules: ["m10"],
  },
  {
    family: "OPERA 30 m InSAR Pier Vertical Displacement",
    shortName: "OPERA_L3_DISP-S1_V1",
    daac: "ASF",
    targetModules: ["m1", "m11"],
  },
  {
    family: "OPERA 30 m Dynamic Surface Water Extent",
    shortName: "OPERA_L3_DSWx-HLS_V1",
    daac: "LP DAAC",
    targetModules: ["m1", "m2"],
  },
  {
    family: "ICESat-2 ATL24 Coastal Bathymetry & ATL08 Mangrove",
    shortName: "ATL24",
    daac: "NSIDC",
    targetModules: ["m2", "science"],
  },
  {
    family: "TEMPO Hourly Geostationary NO2 & HCHO (PR + NY)",
    shortName: "TEMPO_NO2_L2",
    daac: "ASDC",
    targetModules: ["m10", "port-call"],
  },
];

export interface CmrGranuleHit {
  granuleId: string;
  collectionShortName: string;
  family: string;
  daac: string;
  timeStartUtc: string;
  cloudCoverPct: number | null;
  browseOrDataUrl: string | null;
}

export interface NasaCoastalSummary {
  status: "ok" | "partial" | "unavailable";
  provenanceMode: "live" | "recorded_fixture";
  reason?: "credentials_not_configured" | "upstream_auth_failed" | "upstream_error";
  cmrGranules: CmrGranuleHit[];
  powerAndPrecip: {
    solarIrradianceKwhM2Day: number | null;
    wind10mMs: number | null;
    precip24hMm: number | null;
    precipSource: "GPM_IMERG_DAILY" | null;
    observedDateUtc: string | null;
    kind: "measured" | null;
  };
  watchroomEvents: Array<{
    id: string;
    title: string;
    category: string;
    observedAtUtc: string;
    sourceUrl: string | null;
    provider: "EONET" | "FIRMS" | "DONKI";
  }>;
  earthdataAuthenticated: boolean;
}

export { WAHL_2015_CASCADE_SPEC, shouldUnlockWahl2015Cascade } from "./eo-coastal";

const IMERG_ORIGIN = "https://gpm1.gesdisc.eosdis.nasa.gov";
const IMERG_PATH =
  /^\/opendap\/GPM_L3\/GPM_3IMERGDE\.07\/\d{4}\/\d{2}\/3B-DAY-E\.MS\.MRG\.3IMERG\.(\d{8})-S000000-E235959\.V07[A-Z]\.nc4(?:\.html)?$/;

async function fetchImergDaily(
  fetchImpl: typeof fetch,
  authorization: string,
  lat: number,
  lon: number,
  day: string,
) {
  const query = new URLSearchParams({
    short_name: "GPM_3IMERGDE",
    version: "07",
    temporal: `${day}T00:00:00Z,${day}T23:59:59Z`,
    page_size: "5",
  });
  const catalog = await fetchImpl(`https://cmr.earthdata.nasa.gov/search/granules.json?${query}`, {
    headers: { authorization, Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(7000),
  });
  if (!catalog.ok) return null;
  const json = (await catalog.json()) as {
    feed?: { entry?: Array<{ links?: Array<{ href?: string }> }> };
  };
  for (const entry of json.feed?.entry ?? []) {
    for (const link of entry.links ?? []) {
      if (!link.href) continue;
      const url = URL.parse(link.href);
      const path = url && IMERG_PATH.exec(url.pathname);
      if (url?.origin !== IMERG_ORIGIN || !path || path[1] !== day.replaceAll("-", "")) continue;

      // IMERG V07 daily grid is time × longitude × latitude at 0.1 degrees.
      const x = Math.min(3599, Math.floor((lon + 180) * 10));
      const y = Math.min(1799, Math.floor((lat + 90) * 10));
      const pathWithoutHtml = url.pathname.replace(/\.html$/, "");
      const point = new URL(`${pathWithoutHtml}.ascii?precipitation[0][${x}][${y}]`, IMERG_ORIGIN);
      const response = await fetchImpl(point, {
        headers: { authorization },
        redirect: "manual",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) return null;
      const ascii = await response.text();
      const data = ascii.split(/^-{5,}\s*$/m)[1];
      const sample =
        data?.match(
          /(?:^|\n)precipitation(?:\.precipitation)?(?:\[0\]){2,3}\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:\n|$)/,
        ) ??
        data?.match(
          /(?:^|\n)precipitation(?:\.precipitation)?[^\r\n]*\r?\n\[0\]\[0\]\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(?:\n|$)/,
        );
      const value = Number(sample?.[1]);
      return Number.isFinite(value) && value >= 0 ? value : null;
    }
  }
  return null;
}

export async function queryNasaCoastalSummary(
  lat: number,
  lon: number,
  options: { fetchImpl?: typeof fetch; allowFixtureFallback?: boolean } = {},
): Promise<NasaCoastalSummary> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const edl = await getEarthdataAuthHeader(fetchImpl);
  const d = 0.25;
  const west = Math.max(-180, lon - d).toFixed(3);
  const east = Math.min(180, lon + d).toFixed(3);
  const south = Math.max(-90, lat - d).toFixed(3);
  const north = Math.min(90, lat + d).toFixed(3);

  const cmrHeaders: Record<string, string> = { Accept: "application/json" };
  if (edl.ok) {
    cmrHeaders["Authorization"] = edl.authorization;
    try {
      const shortNamesQuery = NASA_COASTAL_COLLECTIONS.map(
        (c) => `short_name[]=${encodeURIComponent(c.shortName)}`,
      ).join("&");
      const cmrUrl = `https://cmr.earthdata.nasa.gov/search/granules.json?bounding_box=${west},${south},${east},${north}&page_size=12&sort_key[]=-start_date&${shortNamesQuery}`;
      const eonetUrl = `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&bbox=${west},${north},${east},${south}&limit=10`;

      const endDay = new Date(Date.now() - 3 * 86_400_000);
      const day = endDay.toISOString().slice(0, 10);
      const ymd = day.replaceAll("-", "");
      const powerUrl =
        `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=ALLSKY_SFC_SW_DWN,WS10M` +
        `&community=RE&longitude=${lon.toFixed(3)}&latitude=${lat.toFixed(3)}&start=${ymd}&end=${ymd}&format=JSON`;

      const [cmrRes, eonetRes, powerRes, imergRes] = await Promise.allSettled([
        fetchImpl(cmrUrl, {
          method: "GET",
          headers: cmrHeaders,
          redirect: "manual",
          signal: AbortSignal.timeout(7000),
        }),
        fetchImpl(eonetUrl, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(7000),
        }),
        fetchImpl(powerUrl, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(7000),
        }),
        fetchImergDaily(fetchImpl, edl.authorization, lat, lon, day),
      ]);

      const granules: CmrGranuleHit[] = [];
      if (cmrRes.status === "fulfilled" && cmrRes.value.ok) {
        const json = (await cmrRes.value.json().catch(() => ({}))) as {
          feed?: {
            entry?: Array<{
              title?: string;
              dataset_id?: string;
              data_center?: string;
              time_start?: string;
              cloud_cover?: string | number;
              links?: Array<{ href?: string }>;
            }>;
          };
        };
        for (const e of json.feed?.entry ?? []) {
          const spec = NASA_COASTAL_COLLECTIONS.find(
            (c) =>
              (e.title || "").includes(c.shortName) || (e.dataset_id || "").includes(c.shortName),
          );
          granules.push({
            granuleId: e.title || "CMR-GRANULE",
            collectionShortName: spec?.shortName || e.dataset_id || "NASA-EOSDIS",
            family: spec?.family || e.dataset_id || "NASA EOSDIS",
            daac: spec?.daac || e.data_center || "EOSDIS",
            timeStartUtc: e.time_start || "",
            cloudCoverPct:
              e.cloud_cover != null && Number.isFinite(Number(e.cloud_cover))
                ? Number(e.cloud_cover)
                : null,
            browseOrDataUrl: e.links?.[0]?.href ?? null,
          });
        }
      }

      const events: NasaCoastalSummary["watchroomEvents"] = [];
      if (eonetRes.status === "fulfilled" && eonetRes.value.ok) {
        const ej = (await eonetRes.value.json().catch(() => ({}))) as {
          events?: Array<{
            id?: string;
            title?: string;
            categories?: Array<{ title?: string }>;
            geometry?: Array<{ date?: string }>;
            sources?: Array<{ url?: string }>;
          }>;
        };
        for (const ev of ej.events ?? []) {
          events.push({
            id: ev.id || "eonet",
            title: ev.title || "Natural event",
            category: ev.categories?.[0]?.title || "Hazard",
            observedAtUtc: ev.geometry?.[0]?.date || "",
            sourceUrl: ev.sources?.[0]?.url ?? null,
            provider: "EONET",
          });
        }
      }

      let solar: number | null = null;
      let wind: number | null = null;
      const precip = imergRes.status === "fulfilled" ? imergRes.value : null;
      if (powerRes.status === "fulfilled" && powerRes.value.ok) {
        const pj = (await powerRes.value.json().catch(() => ({}))) as {
          properties?: { parameter?: Record<string, Record<string, number>> };
        };
        const param = pj.properties?.parameter;
        const clean = (v: number | undefined) =>
          typeof v === "number" && Number.isFinite(v) && v > -900 ? Number(v.toFixed(2)) : null;
        solar = clean(param?.["ALLSKY_SFC_SW_DWN"]?.[ymd]);
        wind = clean(param?.["WS10M"]?.[ymd]);
      }

      if (
        granules.length > 0 ||
        events.length > 0 ||
        precip !== null ||
        solar !== null ||
        wind !== null
      ) {
        return {
          status: precip === null ? "partial" : "ok",
          provenanceMode: "live",
          cmrGranules: granules,
          powerAndPrecip: {
            solarIrradianceKwhM2Day: solar,
            wind10mMs: wind,
            precip24hMm: precip,
            precipSource: precip !== null ? "GPM_IMERG_DAILY" : null,
            observedDateUtc: day,
            kind: precip !== null ? "measured" : null,
          },
          watchroomEvents: events,
          earthdataAuthenticated: edl.ok,
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  if (options.allowFixtureFallback) {
    const isCaribbeanOrNy = lon < -60;
    return {
      status: "ok",
      provenanceMode: "recorded_fixture",
      cmrGranules: [
        {
          granuleId: "SWOT_L2_LR_SSH_Expert_024_118_20261202T141200",
          collectionShortName: "SWOT_L2_LR_SSH_2.0",
          family: "SWOT KaRIn Coastal SSH",
          daac: "PO.DAAC",
          timeStartUtc: "2026-12-02T14:12:00Z",
          cloudCoverPct: null,
          browseOrDataUrl: "https://podaac.jpl.nasa.gov/SWOT",
        },
        {
          granuleId: "PACE_OCI.20261203T165011.L2.OC_BGC.V2_0",
          collectionShortName: "PACE_OCI_L2_BGC",
          family: "PACE OCI Hyperspectral Phytoplankton",
          daac: "OB.DAAC",
          timeStartUtc: "2026-12-03T16:50:11Z",
          cloudCoverPct: 14.2,
          browseOrDataUrl: "https://oceancolor.gsfc.nasa.gov/",
        },
        {
          granuleId: "OPERA_L3_DISP-S1_IW_F11245_VV_20261201",
          collectionShortName: "OPERA_L3_DISP-S1_V1",
          family: "OPERA 30 m InSAR Pier Vertical Displacement",
          daac: "ASF",
          timeStartUtc: "2026-12-01T22:30:00Z",
          cloudCoverPct: null,
          browseOrDataUrl: "https://www.jpl.nasa.gov/go/opera",
        },
        ...(isCaribbeanOrNy
          ? [
              {
                granuleId: "TEMPO_NO2_L2_V03_20261203T181500Z_S009G04",
                collectionShortName: "TEMPO_NO2_L2",
                family: "TEMPO Hourly Geostationary NO2 & HCHO (PR + NY)",
                daac: "ASDC",
                timeStartUtc: "2026-12-03T18:15:00Z",
                cloudCoverPct: 18.0,
                browseOrDataUrl: "https://tempo.si.edu/",
              },
            ]
          : []),
      ],
      powerAndPrecip: {
        solarIrradianceKwhM2Day: 5.18,
        wind10mMs: 6.4,
        precip24hMm: 14.6,
        precipSource: "GPM_IMERG_DAILY",
        observedDateUtc: "2026-12-02",
        kind: "measured",
      },
      watchroomEvents: [],
      earthdataAuthenticated: edl.ok,
    };
  }

  return {
    status: "unavailable",
    reason: edl.ok ? "upstream_error" : edl.reason,
    provenanceMode: "live",
    cmrGranules: [],
    powerAndPrecip: {
      solarIrradianceKwhM2Day: null,
      wind10mMs: null,
      precip24hMm: null,
      precipSource: null,
      observedDateUtc: null,
      kind: null,
    },
    watchroomEvents: [],
    earthdataAuthenticated: edl.ok,
  };
}
