// Parsers for USGS NWIS instantaneous values and NOAA NDBC latest observations.
// Browser-safe. Sentinels become null; nothing is interpolated.
import { PartnerError, haversineKm } from "./geo-seismic";
import {
  parseMeasuredToken,
  type HypoxiaObservation,
  type HypoxiaParameter,
} from "./hypoxia-physics";

export interface NwisSite {
  siteId: string;
  siteNo: string;
  name: string;
  siteType: string;
  latitude: number;
  longitude: number;
  page: string;
}

export interface NdbcStation {
  id: string;
  name: string | null;
  latitude: number;
  longitude: number;
  observedAt: string | null;
  timeMs: number | null;
  waterTemperatureC: number | null;
  unit: string | null;
  nullReason: string | null;
  page: string;
}

const PARAMETERS = new Set<HypoxiaParameter>(["00010", "00300", "00400", "WTMP"]);

function column(header: string[], name: string): number {
  const index = header.indexOf(name);
  if (index < 0) throw new PartnerError("PARSE_FAILURE", 502, `USGS site table is missing ${name}`);
  return index;
}

export function parseNwisSitesRdb(text: string): NwisSite[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.trim() && !line.startsWith("#"));
  if (!lines.length) return [];
  const headerLine = lines[0];
  if (!headerLine) throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS site table");
  const header = headerLine.split("\t").map((cell) => cell.trim());
  const agency = column(header, "agency_cd");
  const siteNo = column(header, "site_no");
  const name = column(header, "station_nm");
  const siteType = column(header, "site_tp_cd");
  const lat = column(header, "dec_lat_va");
  const lon = column(header, "dec_long_va");
  const rest = lines.slice(1);
  const first = rest[0] ?? "";
  const data = first.includes("s") && !first.startsWith("USGS") ? rest.slice(1) : rest;
  const sites: NwisSite[] = [];
  const seen = new Set<string>();
  for (const line of data) {
    const cells = line.split("\t");
    if ((cells[agency] ?? "").trim() !== "USGS") continue;
    const number = (cells[siteNo] ?? "").trim();
    if (!/^\d{8,15}$/.test(number) || seen.has(number)) continue;
    const latitude = Number((cells[lat] ?? "").trim());
    const longitude = Number((cells[lon] ?? "").trim());
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      continue;
    seen.add(number);
    sites.push({
      siteId: `USGS-${number}`,
      siteNo: number,
      name: (cells[name] ?? "").trim() || number,
      siteType: (cells[siteType] ?? "").trim(),
      latitude,
      longitude,
      page: `https://waterdata.usgs.gov/monitoring-location/USGS-${number}/`,
    });
  }
  return sites;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function approvalOf(qualifiers: string[]): HypoxiaObservation["approval"] {
  if (qualifiers.includes("P")) return "Provisional";
  if (qualifiers.includes("A")) return "Approved";
  return "Unknown";
}

function qualifierList(value: unknown): string[] {
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value;
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function timeOf(raw: unknown): {
  observedAt: string | null;
  timeMs: number | null;
  reason: string | null;
} {
  if (typeof raw !== "string" || !raw.trim())
    return { observedAt: null, timeMs: null, reason: "invalid-time" };
  const timeMs = Date.parse(raw);
  if (!Number.isFinite(timeMs)) return { observedAt: null, timeMs: null, reason: "invalid-time" };
  return { observedAt: new Date(timeMs).toISOString(), timeMs, reason: null };
}

export function parseNwisIv(text: string, sites: NwisSite[]): HypoxiaObservation[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS instantaneous-value response");
  }
  const root = asRecord(parsed);
  const value = asRecord(root?.["value"]);
  const series = value?.["timeSeries"];
  if (!Array.isArray(series))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid USGS instantaneous-value response");
  const byNumber = new Map(sites.map((site) => [site.siteNo, site]));
  const observations: HypoxiaObservation[] = [];
  for (const item of series) {
    const row = asRecord(item);
    const sourceInfo = asRecord(row?.["sourceInfo"]);
    const siteCode = Array.isArray(sourceInfo?.["siteCode"])
      ? asRecord(sourceInfo?.["siteCode"][0])
      : null;
    const number = typeof siteCode?.["value"] === "string" ? siteCode["value"].trim() : "";
    const agency = typeof siteCode?.["agencyCode"] === "string" ? siteCode["agencyCode"] : "USGS";
    if (agency !== "USGS" || !byNumber.has(number)) continue;
    const site = byNumber.get(number);
    if (!site) continue;
    const variable = asRecord(row?.["variable"]);
    const variableCode = Array.isArray(variable?.["variableCode"])
      ? asRecord(variable?.["variableCode"][0])
      : null;
    const parameter = typeof variableCode?.["value"] === "string" ? variableCode["value"] : "";
    if (!PARAMETERS.has(parameter as HypoxiaParameter) || parameter === "WTMP") continue;
    const unitRecord = asRecord(variable?.["unit"]);
    const unit = typeof unitRecord?.["unitCode"] === "string" ? unitRecord["unitCode"] : null;
    const blocks = Array.isArray(row?.["values"]) ? row["values"] : [];
    for (const block of blocks) {
      const values = asRecord(block)?.["value"];
      if (!Array.isArray(values)) continue;
      for (const sample of values) {
        const point = asRecord(sample);
        if (!point) continue;
        const measured = parseMeasuredToken(point["value"]);
        const time = timeOf(point["dateTime"]);
        const qualifiers = qualifierList(point["qualifiers"]);
        observations.push({
          source: "usgs-nwis-iv",
          siteId: site.siteId,
          siteName: site.name,
          parameterCode: parameter as HypoxiaParameter,
          observedAt: time.observedAt,
          timeMs: time.timeMs,
          value: measured.value,
          unit,
          nullReason: measured.reason ?? (measured.value == null ? time.reason : null),
          qualifiers,
          approval: approvalOf(qualifiers),
          latitude: site.latitude,
          longitude: site.longitude,
          sourceUrl: site.page,
        });
      }
    }
  }
  return observations;
}

function headerIndex(header: string[], name: string): number {
  const index = header.indexOf(name);
  if (index < 0)
    throw new PartnerError("PARSE_FAILURE", 502, `NDBC latest observations are missing ${name}`);
  return index;
}

export function parseNdbcLatestObs(text: string): NdbcStation[] {
  const lines = text.split(/\r?\n/);
  const headerLine = lines.find((line) => line.startsWith("#STN"));
  if (!headerLine) throw new PartnerError("PARSE_FAILURE", 502, "Invalid NDBC latest observations");
  const header = headerLine.replace(/^#/, "").trim().split(/\s+/);
  const unitLine = lines.find((line) => line.startsWith("#text"));
  const units = unitLine ? unitLine.replace(/^#/, "").trim().split(/\s+/) : [];
  const idIndex = 0;
  const latIndex = headerIndex(header, "LAT");
  const lonIndex = headerIndex(header, "LON");
  const yearIndex = headerIndex(header, "YYYY");
  const monthIndex = headerIndex(header, "MM");
  const dayIndex = headerIndex(header, "DD");
  const hourIndex = headerIndex(header, "hh");
  const minuteIndex = headerIndex(header, "mm");
  const wtmpIndex = headerIndex(header, "WTMP");
  const unit = units[wtmpIndex] ?? null;
  const stations: NdbcStation[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.trim() || line.startsWith("#")) continue;
    const cells = line.trim().split(/\s+/);
    const id = cells[idIndex] ?? "";
    if (!/^[A-Za-z0-9]{4,7}$/.test(id) || seen.has(id) || cells.length <= wtmpIndex) continue;
    const latitude = Number(cells[latIndex]);
    const longitude = Number(cells[lonIndex]);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      continue;
    const year = Number(cells[yearIndex]);
    const month = Number(cells[monthIndex]);
    const day = Number(cells[dayIndex]);
    const hour = Number(cells[hourIndex]);
    const minute = Number(cells[minuteIndex]);
    let observedAt: string | null = null;
    let timeMs: number | null = null;
    let timeReason: string | null = null;
    if (
      [year, month, day, hour, minute].every(Number.isInteger) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31 &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      timeMs = Date.UTC(year, month - 1, day, hour, minute, 0);
      observedAt = new Date(timeMs).toISOString();
    } else {
      timeReason = "invalid-time";
    }
    const measured = parseMeasuredToken(cells[wtmpIndex]);
    seen.add(id);
    stations.push({
      id,
      name: null,
      latitude,
      longitude,
      observedAt,
      timeMs,
      waterTemperatureC: measured.value,
      unit,
      nullReason: measured.reason ?? timeReason,
      page: `https://www.ndbc.noaa.gov/station_page.php?station=${id}`,
    });
  }
  return stations;
}

export function rankByDistance<
  T extends { latitude: number; longitude: number; id?: string; siteId?: string },
>(rows: T[], latitude: number, longitude: number): Array<T & { distanceKm: number }> {
  return rows
    .map((row) => ({
      ...row,
      distanceKm:
        Math.round(haversineKm(latitude, longitude, row.latitude, row.longitude) * 1000) / 1000,
    }))
    .sort(
      (a, b) =>
        a.distanceKm - b.distanceKm ||
        (a.siteId ?? a.id ?? "").localeCompare(b.siteId ?? b.id ?? ""),
    );
}

export function ndbcObservation(station: NdbcStation): HypoxiaObservation {
  return {
    source: "ndbc-latest-obs",
    siteId: station.id,
    siteName: station.name,
    parameterCode: "WTMP",
    observedAt: station.observedAt,
    timeMs: station.timeMs,
    value: station.waterTemperatureC,
    unit: station.unit === "degC" ? "deg C" : station.unit,
    nullReason: station.nullReason,
    qualifiers: [],
    approval: "Unknown",
    latitude: station.latitude,
    longitude: station.longitude,
    sourceUrl: station.page,
  };
}
