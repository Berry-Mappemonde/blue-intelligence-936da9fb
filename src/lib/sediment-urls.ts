import {
  NDBC_SEDIMENT_STATION_IDS,
  NDBC_SEDIMENT_SUFFIXES,
  OPEN_METEO_MARINE_CURRENT,
  OPEN_METEO_SEDIMENT_MARINE_HOURLY,
  SEDIMENT_NYC_BBOX,
  SEDIMENT_PR_LAKE_SITE,
  SEDIMENT_USGS_PARAMETERS,
} from "./bi-relay-policy";

export type NdccSuffix = (typeof NDBC_SEDIMENT_SUFFIXES)[number];

const NDBC_IDS = new Set<string>(NDBC_SEDIMENT_STATION_IDS);

function requireStation(id: string): void {
  if (!NDBC_IDS.has(id)) throw new Error("NDBC station is not on the sediment allowlist");
}

/** Fixed NDBC realtime2 URL. The station id must already be allowlisted. */
export function ndbcRealtimeUrl(id: string, suffix: NdccSuffix): string {
  requireStation(id);
  return `https://www.ndbc.noaa.gov/data/realtime2/${id}.${suffix}`;
}

/** Open-Meteo Marine URL. Latitude and longitude are server-rounded to 3 decimals. */
export function openMeteoMarineUrl(lat: number, lon: number): string {
  const params = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    hourly: OPEN_METEO_SEDIMENT_MARINE_HOURLY,
    current: OPEN_METEO_MARINE_CURRENT,
    timezone: "UTC",
    forecast_days: "2",
    cell_selection: "sea",
  });
  return `https://marine-api.open-meteo.com/v1/marine?${params.toString()}`;
}

export function usgsNycTurbidityUrl(): string {
  const params = new URLSearchParams({
    f: "json",
    parameter_code: SEDIMENT_USGS_PARAMETERS,
    bbox: SEDIMENT_NYC_BBOX,
    limit: "100",
  });
  return `https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?${params.toString()}`;
}

export function usgsLakeTurbidityUrl(): string {
  const params = new URLSearchParams({
    f: "json",
    parameter_code: SEDIMENT_USGS_PARAMETERS,
    monitoring_location_id: SEDIMENT_PR_LAKE_SITE,
    limit: "20",
  });
  return `https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?${params.toString()}`;
}

/** Names for ids the server already accepted from a fixed USGS response. At most 20. */
export function usgsLocationNamesUrl(ids: readonly string[]): string | null {
  const unique = [...new Set(ids.filter((id) => /^USGS-\d{1,20}$/.test(id)))].sort();
  if (!unique.length) return null;
  const filter = `id IN (${unique
    .slice(0, 20)
    .map((id) => `'${id}'`)
    .join(",")})`;
  const params = new URLSearchParams({
    f: "json",
    limit: "20",
    "filter-lang": "cql2-text",
    filter,
  });
  return `https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items?${params.toString()}`;
}
