// Parsers for NDBC realtime2, Open-Meteo Marine and USGS turbidity.
// Sentinels become null. Nothing is interpolated from a neighbouring row, bin or parameter.
import { haversineKm } from "./geo-seismic";
import { containsPoint, PRESETS, type PresetId } from "./places";
import { NDBC_SEDIMENT_MAX_KM, NDBC_SEDIMENT_STATION_IDS } from "./bi-relay-policy";
import { convertWaterValue } from "./usgs-water";
import stationFile from "./fixtures/ndbc-sediment-stations.json";
import {
  adcpSpeedMps,
  currentSpeedMps,
  parseMeasuredNumber,
  sedimentFluxTonnesPerDay,
  turbidityDischargeProxy,
  type Measured,
} from "./sediment-budget";

export class SedimentParseError extends Error {
  constructor(message = "Invalid sediment payload") {
    super(message);
    this.name = "SedimentParseError";
  }
}

export interface NdccStation {
  id: string;
  lat: number;
  lon: number;
  name: string;
  owner: string;
  type: string;
  currents: boolean;
  met: boolean;
  distanceKm: number;
}

interface StationRecord {
  id: string;
  lat: number;
  lon: number;
  name: string;
  owner: string;
  type: string;
  currents: boolean;
  met: boolean;
}

const ALLOWED_STATIONS = new Set<string>(NDBC_SEDIMENT_STATION_IDS);

export function sedimentStations(): StationRecord[] {
  const rows = (stationFile as { stations?: StationRecord[] }).stations ?? [];
  return rows.filter(
    (row) => ALLOWED_STATIONS.has(row.id) && Number.isFinite(row.lat) && Number.isFinite(row.lon),
  );
}

export function selectSedimentStation(
  lat: number,
  lon: number,
  maxKm = NDBC_SEDIMENT_MAX_KM,
): NdccStation | null {
  const ranked = sedimentStations()
    .map((station) => ({ ...station, distanceKm: haversineKm(lat, lon, station.lat, station.lon) }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id));
  const nearest = ranked[0];
  if (!nearest || nearest.distanceKm > maxKm) return null;
  return { ...nearest, distanceKm: Math.round(nearest.distanceKm * 10) / 10 };
}

export type TurbidityRegion = "nyc-bbox" | "pr-lake" | "none";

export function turbidityRegion(lat: number, lon: number): TurbidityRegion {
  if (containsPoint(PRESETS.nyc.bbox, lon, lat)) return "nyc-bbox";
  if (containsPoint(PRESETS["pr-usvi"].bbox, lon, lat)) return "pr-lake";
  return "none";
}

export interface NdccLatest {
  columns: string[];
  units: string[];
  time: string | null;
  cells: Measured[];
  reason: string | null;
}

function ndbcTime(tokens: string[]): string | null {
  const [yy, mo, dy, hr, mn] = tokens;
  const y = Number(yy);
  const m = Number(mo);
  const d = Number(dy);
  const h = Number(hr);
  const minute = Number(mn);
  if (![y, m, d, h, minute].every(Number.isFinite)) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || h < 0 || h > 23 || minute < 0 || minute > 59)
    return null;
  return new Date(Date.UTC(y, m - 1, d, h, minute, 0)).toISOString();
}

/** Latest data row only. A shorter row is not replaced by an older one. Extra trailing tokens are ignored. */
export function parseNdccLatest(text: string): NdccLatest {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const headerIndex = lines.findIndex((line) => line.startsWith("#YY"));
  const headerLine = headerIndex >= 0 ? lines[headerIndex] : undefined;
  if (!headerLine) throw new SedimentParseError("Invalid NDBC realtime file");
  const columns = headerLine.replace(/^#/, "").trim().split(/\s+/);
  const unitLine = lines[headerIndex + 1];
  const units = unitLine?.startsWith("#") ? unitLine.replace(/^#/, "").trim().split(/\s+/) : [];
  let first: string[] | null = null;
  for (const line of lines.slice(headerIndex + (unitLine?.startsWith("#") ? 2 : 1))) {
    if (line.startsWith("#")) continue;
    first = line.split(/\s+/);
    break;
  }
  if (!first) return { columns, units, time: null, cells: [], reason: "not-published" };
  if (first.length < columns.length)
    return { columns, units, time: null, cells: [], reason: "column-count" };
  const used = first.slice(0, columns.length);
  return {
    columns,
    units,
    time: ndbcTime(used),
    cells: used.map((token) => parseMeasuredNumber(token)),
    reason: null,
  };
}

export function ndccCell(table: NdccLatest, name: string): Measured {
  const index = table.columns.indexOf(name);
  if (index < 0) return { value: null, reason: "column-missing", raw: null };
  return table.cells[index] ?? { value: null, reason: "empty", raw: null };
}

export function ndccUnit(table: NdccLatest, name: string): string | null {
  const index = table.columns.indexOf(name);
  if (index < 0) return null;
  return table.units[index] ?? null;
}

function speedInUnit(measured: Measured, unit: string | null, expected: string): Measured {
  if (measured.value == null) return measured;
  if (unit == null || unit === expected) return measured;
  return { value: null, reason: "unit-unsupported", raw: measured.raw };
}

export interface NdccReport {
  latest: {
    time: string | null;
    windDirDeg: Measured;
    windSpeedMps: Measured;
    gustMps: Measured;
    waveHeightM: Measured;
    dominantPeriodS: Measured;
    averagePeriodS: Measured;
    meanWaveDirDeg: Measured;
  } | null;
  latestReason: string | null;
  swell: {
    time: string | null;
    heightM: Measured;
    periodS: Measured;
    directionDeg: Measured;
    windWaveHeightM: Measured;
    steepness: Measured;
    /** Significant wave height column (WVHT) from the spectrum file. Not the SwH swell height. */
    significantHeightM: Measured;
  } | null;
  swellReason: string | null;
  adcp: {
    time: string | null;
    depthM: Measured;
    directionDeg: Measured;
    speedRaw: Measured;
    speedUnit: string | null;
    speedMps: number | null;
    speedReason: string | null;
  } | null;
  adcpReason: string | null;
  buoyTurbidity: { time: string | null; turbidity: Measured; unit: string | null } | null;
  buoyTurbidityReason: string | null;
}

function safeLatest(text: string): NdccLatest {
  try {
    return parseNdccLatest(text);
  } catch (error) {
    if (error instanceof SedimentParseError)
      return { columns: [], units: [], time: null, cells: [], reason: "parse-failure" };
    throw error;
  }
}

export function readNdccFiles(files: {
  txt: string | null;
  spec: string | null;
  adcp: string | null;
  ocean: string | null;
}): NdccReport {
  const report: NdccReport = {
    latest: null,
    latestReason: files.txt ? null : "not-published",
    swell: null,
    swellReason: files.spec ? null : "not-published",
    adcp: null,
    adcpReason: files.adcp ? null : "not-published",
    buoyTurbidity: null,
    buoyTurbidityReason: files.ocean ? null : "not-published",
  };
  if (files.txt) {
    const table = safeLatest(files.txt);
    if (table.reason || !table.cells.length) report.latestReason = table.reason ?? "not-published";
    else {
      report.latest = {
        time: table.time,
        windDirDeg: ndccCell(table, "WDIR"),
        windSpeedMps: speedInUnit(ndccCell(table, "WSPD"), ndccUnit(table, "WSPD"), "m/s"),
        gustMps: speedInUnit(ndccCell(table, "GST"), ndccUnit(table, "GST"), "m/s"),
        waveHeightM: speedInUnit(ndccCell(table, "WVHT"), ndccUnit(table, "WVHT"), "m"),
        dominantPeriodS: speedInUnit(ndccCell(table, "DPD"), ndccUnit(table, "DPD"), "sec"),
        averagePeriodS: speedInUnit(ndccCell(table, "APD"), ndccUnit(table, "APD"), "sec"),
        meanWaveDirDeg: speedInUnit(ndccCell(table, "MWD"), ndccUnit(table, "MWD"), "degT"),
      };
    }
  }
  if (files.spec) {
    const table = safeLatest(files.spec);
    if (table.reason || !table.cells.length) report.swellReason = table.reason ?? "not-published";
    else {
      const direction = ndccCell(table, "SwD");
      const directionUnit = ndccUnit(table, "SwD");
      report.swell = {
        time: table.time,
        heightM: speedInUnit(ndccCell(table, "SwH"), ndccUnit(table, "SwH"), "m"),
        periodS: speedInUnit(ndccCell(table, "SwP"), ndccUnit(table, "SwP"), "sec"),
        directionDeg:
          directionUnit === "degT" || directionUnit === "deg"
            ? direction
            : direction.value == null
              ? direction
              : { value: null, reason: "direction-unit-unsupported", raw: direction.raw },
        windWaveHeightM: speedInUnit(ndccCell(table, "WWH"), ndccUnit(table, "WWH"), "m"),
        steepness: ndccCell(table, "STEEPNESS"),
        significantHeightM: speedInUnit(ndccCell(table, "WVHT"), ndccUnit(table, "WVHT"), "m"),
      };
    }
  }
  if (files.adcp) {
    const table = safeLatest(files.adcp);
    if (table.reason || !table.cells.length) report.adcpReason = table.reason ?? "not-published";
    else {
      const speed = ndccCell(table, "SPD01");
      const unit = ndccUnit(table, "SPD01");
      const converted =
        speed.value == null
          ? { value: null, reason: speed.reason }
          : adcpSpeedMps(speed.value, unit);
      report.adcp = {
        time: table.time,
        depthM: speedInUnit(ndccCell(table, "DEP01"), ndccUnit(table, "DEP01"), "m"),
        directionDeg: speedInUnit(ndccCell(table, "DIR01"), ndccUnit(table, "DIR01"), "degT"),
        speedRaw: speed,
        speedUnit: unit,
        speedMps: converted.value,
        speedReason: converted.reason,
      };
    }
  }
  if (files.ocean) {
    const table = safeLatest(files.ocean);
    if (table.reason || !table.cells.length)
      report.buoyTurbidityReason = table.reason ?? "not-published";
    else
      report.buoyTurbidity = {
        time: table.time,
        turbidity: ndccCell(table, "TURB"),
        unit: ndccUnit(table, "TURB"),
      };
  }
  return report;
}

export interface MarineCurrent {
  time: string | null;
  timeAlignedUtc: boolean;
  waveHeightM: Measured;
  wavePeriodS: Measured;
  swellHeightM: Measured;
  swellPeriodS: Measured;
  swellDirDeg: Measured;
  currentSpeedRaw: Measured;
  currentSpeedUnit: string | null;
  currentSpeedMps: number | null;
  currentSpeedReason: string | null;
  currentDirDeg: Measured;
}

export interface MarineParse {
  sampled: { lat: number; lon: number };
  utcOffsetSeconds: number;
  current: MarineCurrent | null;
  hourly: { time: string[]; waveHeightM: (number | null)[]; wavePeriodS: (number | null)[] };
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SedimentParseError(message);
  return value as Record<string, unknown>;
}

function utcStamp(raw: unknown, offsetSeconds: number): { time: string | null; aligned: boolean } {
  if (typeof raw !== "string" || !raw.trim()) return { time: null, aligned: false };
  if (offsetSeconds !== 0) return { time: raw, aligned: false };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(raw)) return { time: raw, aligned: true };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(raw)) return { time: `${raw}Z`, aligned: true };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return { time: `${raw}:00Z`, aligned: true };
  return { time: raw, aligned: false };
}

function numberSeries(value: unknown, length: number, label: string): (number | null)[] {
  if (!Array.isArray(value) || value.length !== length)
    throw new SedimentParseError(`Open-Meteo ${label} series does not match time`);
  return value.map((item) => parseMeasuredNumber(item).value);
}

export function parseOpenMeteoMarine(payload: unknown): MarineParse {
  const root = asRecord(payload, "Invalid Open-Meteo marine payload");
  if (root["error"] === true) throw new SedimentParseError("Open-Meteo marine returned an error");
  const lat = root["latitude"];
  const lon = root["longitude"];
  const offset = root["utc_offset_seconds"];
  if (
    typeof lat !== "number" ||
    typeof lon !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon)
  ) {
    throw new SedimentParseError("Open-Meteo marine sample coordinates are missing");
  }
  if (typeof offset !== "number" || !Number.isFinite(offset))
    throw new SedimentParseError("Open-Meteo marine offset is missing");
  const hourly = asRecord(root["hourly"], "Open-Meteo marine hourly block is missing");
  const times = hourly["time"];
  if (!Array.isArray(times) || times.some((item) => typeof item !== "string"))
    throw new SedimentParseError("Open-Meteo marine times are missing");
  const time = (times as string[]).map((item) => utcStamp(item, offset).time ?? item);
  const currentRaw = root["current"];
  let current: MarineCurrent | null = null;
  if (currentRaw != null) {
    const block = asRecord(currentRaw, "Invalid Open-Meteo current block");
    const units = asRecord(root["current_units"], "Open-Meteo current units are missing");
    const speed = parseMeasuredNumber(block["ocean_current_velocity"]);
    const speedUnit =
      typeof units["ocean_current_velocity"] === "string" ? units["ocean_current_velocity"] : null;
    const converted = currentSpeedMps(speed.value, speedUnit);
    const stamped = utcStamp(block["time"], offset);
    current = {
      time: stamped.time,
      timeAlignedUtc: stamped.aligned,
      waveHeightM: parseMeasuredNumber(block["wave_height"]),
      wavePeriodS: parseMeasuredNumber(block["wave_period"]),
      swellHeightM: parseMeasuredNumber(block["swell_wave_height"]),
      swellPeriodS: parseMeasuredNumber(block["swell_wave_period"]),
      swellDirDeg: parseMeasuredNumber(block["swell_wave_direction"]),
      currentSpeedRaw: speed,
      currentSpeedUnit: speedUnit,
      currentSpeedMps: converted.value,
      currentSpeedReason: converted.reason,
      currentDirDeg: parseMeasuredNumber(block["ocean_current_direction"]),
    };
  }
  return {
    sampled: { lat, lon },
    utcOffsetSeconds: offset,
    current,
    hourly: {
      time,
      waveHeightM: numberSeries(hourly["wave_height"], time.length, "wave_height"),
      wavePeriodS: numberSeries(hourly["wave_period"], time.length, "wave_period"),
    },
  };
}

export interface UsgsObs {
  siteId: string;
  parameter: string;
  timeSeriesId: string;
  time: string | null;
  measured: Measured;
  rawUnit: string;
  approval: string | null;
  qualifiers: string[];
  lat: number | null;
  lon: number | null;
}

function qualifierList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export function parseUsgsContinuous(payload: unknown): {
  observations: UsgsObs[];
  partial: boolean;
} {
  const root = asRecord(payload, "Invalid USGS collection");
  if (root["type"] !== "FeatureCollection" || !Array.isArray(root["features"]))
    throw new SedimentParseError("Invalid USGS collection");
  const observations: UsgsObs[] = [];
  for (const feature of root["features"]) {
    const row = asRecord(feature, "Invalid USGS feature");
    const properties = asRecord(row["properties"], "Invalid USGS feature");
    const siteId =
      typeof properties["monitoring_location_id"] === "string"
        ? properties["monitoring_location_id"]
        : "";
    const parameter =
      typeof properties["parameter_code"] === "string" ? properties["parameter_code"] : "";
    if (!/^USGS-\d{1,20}$/.test(siteId) || !/^\d{5}$/.test(parameter)) continue;
    const geometry = row["geometry"];
    let lat: number | null = null;
    let lon: number | null = null;
    if (geometry && typeof geometry === "object" && !Array.isArray(geometry)) {
      const coordinates = (geometry as { coordinates?: unknown }).coordinates;
      if (
        Array.isArray(coordinates) &&
        typeof coordinates[0] === "number" &&
        typeof coordinates[1] === "number"
      ) {
        lon = coordinates[0];
        lat = coordinates[1];
      }
    }
    const time = typeof properties["time"] === "string" ? properties["time"] : null;
    observations.push({
      siteId,
      parameter,
      timeSeriesId:
        typeof properties["time_series_id"] === "string"
          ? properties["time_series_id"]
          : `${siteId}:${parameter}`,
      time,
      measured: parseMeasuredNumber(properties["value"]),
      rawUnit:
        typeof properties["unit_of_measure"] === "string"
          ? properties["unit_of_measure"]
          : "unknown",
      approval:
        typeof properties["approval_status"] === "string" ? properties["approval_status"] : null,
      qualifiers: qualifierList(properties["qualifier"]),
      lat,
      lon,
    });
  }
  const links = Array.isArray(root["links"]) ? root["links"] : [];
  const partial =
    links.some((link) => {
      if (!link || typeof link !== "object") return false;
      return (link as { rel?: unknown }).rel === "next";
    }) ||
    (typeof root["numberReturned"] === "number" && root["numberReturned"] >= 100);
  return { observations, partial };
}

export interface LocationName {
  id: string;
  name: string | null;
  siteType: string | null;
  lat: number | null;
  lon: number | null;
}

export function parseLocationNames(payload: unknown): LocationName[] {
  const root = asRecord(payload, "Invalid USGS location collection");
  if (!Array.isArray(root["features"]))
    throw new SedimentParseError("Invalid USGS location collection");
  const names: LocationName[] = [];
  for (const feature of root["features"]) {
    if (!feature || typeof feature !== "object") continue;
    const row = feature as Record<string, unknown>;
    const properties =
      row["properties"] && typeof row["properties"] === "object"
        ? (row["properties"] as Record<string, unknown>)
        : row;
    const id =
      typeof properties["id"] === "string"
        ? properties["id"]
        : typeof properties["monitoring_location_id"] === "string"
          ? properties["monitoring_location_id"]
          : "";
    if (!/^USGS-\d{1,20}$/.test(id)) continue;
    const geometry = row["geometry"];
    let lat = typeof properties["lat"] === "number" ? properties["lat"] : null;
    let lon = typeof properties["lon"] === "number" ? properties["lon"] : null;
    if (geometry && typeof geometry === "object" && !Array.isArray(geometry)) {
      const coordinates = (geometry as { coordinates?: unknown }).coordinates;
      if (
        Array.isArray(coordinates) &&
        typeof coordinates[0] === "number" &&
        typeof coordinates[1] === "number"
      ) {
        lon = coordinates[0];
        lat = coordinates[1];
      }
    }
    const name =
      typeof properties["monitoring_location_name"] === "string"
        ? properties["monitoring_location_name"]
        : typeof properties["name"] === "string"
          ? properties["name"]
          : null;
    const siteType =
      typeof properties["site_type_code"] === "string"
        ? properties["site_type_code"]
        : typeof properties["siteType"] === "string"
          ? properties["siteType"]
          : null;
    names.push({ id, name, siteType, lat, lon });
  }
  return names;
}

const COASTAL_SITE_TYPES = new Set(["ES", "OC", "OC-CO", "ST-TS"]);
const INLAND_SITE_TYPES = new Set(["ST", "LK", "GW"]);

export function coastalFromSiteType(siteType: string | null): boolean | null {
  if (!siteType) return null;
  if (COASTAL_SITE_TYPES.has(siteType)) return true;
  if (INLAND_SITE_TYPES.has(siteType)) return false;
  return null;
}

function discontinued(obs: UsgsObs): boolean {
  return obs.qualifiers.some((qualifier) => qualifier.toUpperCase() === "DISCONTINUED");
}

function chooseSeries(rows: UsgsObs[]): { row: UsgsObs | null; reason: string } {
  if (!rows.length) return { row: null, reason: "missing" };
  const usable = rows.filter((row) => row.measured.value != null && !discontinued(row));
  if (!usable.length) {
    if (rows.some(discontinued)) return { row: null, reason: "discontinued" };
    return { row: null, reason: rows[0]?.measured.reason ?? "missing" };
  }
  const stamps = usable
    .map((row) => (row.time ? Date.parse(row.time) : Number.NaN))
    .filter(Number.isFinite);
  if (!stamps.length) return { row: null, reason: "ambiguous" };
  const newest = Math.max(...stamps);
  const latest = usable.filter((row) => row.time != null && Date.parse(row.time) === newest);
  if (latest.length !== 1) return { row: null, reason: "ambiguous" };
  return { row: latest[0] ?? null, reason: "ok" };
}

export function dischargeCubicMetresPerSecond(obs: UsgsObs): {
  value: number | null;
  unit: string | null;
  reason: string | null;
} {
  if (obs.measured.value == null)
    return { value: null, unit: null, reason: obs.measured.reason ?? "missing" };
  const converted = convertWaterValue("00060", obs.measured.value, obs.rawUnit);
  if (converted.value == null)
    return { value: null, unit: obs.rawUnit, reason: "discharge-unit-unsupported" };
  if (converted.unit !== "m³/s")
    return { value: null, unit: obs.rawUnit, reason: "discharge-unit-unsupported" };
  return { value: converted.value, unit: converted.unit, reason: null };
}

function isMilligramsPerLitre(unit: string): boolean {
  return /^mg\/l$/i.test(unit.trim());
}

export interface GaugeSeriesView {
  timeSeriesId: string;
  time: string | null;
  value: number | null;
  reason: string | null;
  raw: string | null;
  rawUnit: string;
  approval: string | null;
  qualifiers: string[];
  convertedValue: number | null;
  convertedUnit: string | null;
}

export interface GaugePair {
  siteId: string;
  name: string | null;
  siteType: string | null;
  coastal: boolean | null;
  lat: number | null;
  lon: number | null;
  distanceKm: number | null;
  turbidity: GaugeSeriesView[];
  discharge: GaugeSeriesView[];
  ssc: GaugeSeriesView[];
  proxy: number | null;
  proxyReason: string | null;
  proxyTurbiditySeriesId: string | null;
  proxyDischargeSeriesId: string | null;
  fluxTPerDay: number | null;
  fluxReason: string | null;
  sscMgPerL: number | null;
  dischargeM3s: number | null;
  dischargeReason: string | null;
  turbidityValue: number | null;
  turbidityReason: string | null;
}

function viewSeries(
  obs: UsgsObs,
  converted: { value: number | null; unit: string | null } | null,
): GaugeSeriesView {
  return {
    timeSeriesId: obs.timeSeriesId,
    time: obs.time,
    value: obs.measured.value,
    reason: obs.measured.reason,
    raw: obs.measured.raw,
    rawUnit: obs.rawUnit,
    approval: obs.approval,
    qualifiers: obs.qualifiers,
    convertedValue: converted?.value ?? null,
    convertedUnit: converted?.unit ?? null,
  };
}

function pairSite(
  siteId: string,
  rows: UsgsObs[],
  name: LocationName | null,
  place: { lat: number; lon: number },
): GaugePair {
  const turbidity = rows.filter((row) => row.parameter === "63680");
  const discharge = rows.filter((row) => row.parameter === "00060");
  const ssc = rows.filter((row) => row.parameter === "80154");
  const turbidityChoice = chooseSeries(turbidity);
  const dischargeChoice = chooseSeries(discharge);
  const sscChoice = chooseSeries(ssc);
  let dischargeM3s: number | null = null;
  let dischargeReason =
    dischargeChoice.reason === "ok"
      ? null
      : dischargeChoice.reason === "missing" || dischargeChoice.reason === "empty"
        ? "discharge-not-measured"
        : dischargeChoice.reason === "ambiguous"
          ? "ambiguous-discharge"
          : dischargeChoice.reason;
  if (dischargeChoice.row && dischargeChoice.reason === "ok") {
    const converted = dischargeCubicMetresPerSecond(dischargeChoice.row);
    dischargeM3s = converted.value;
    if (converted.value == null) dischargeReason = converted.reason ?? "discharge-unit-unsupported";
  }
  const turbidityReason =
    turbidityChoice.reason === "ok"
      ? null
      : turbidityChoice.reason === "missing" || turbidityChoice.reason === "empty"
        ? "turbidity-missing"
        : turbidityChoice.reason === "ambiguous"
          ? "ambiguous-turbidity"
          : turbidityChoice.reason;
  const turbidityValue =
    turbidityChoice.reason === "ok" ? (turbidityChoice.row?.measured.value ?? null) : null;
  let proxy: number | null = null;
  let proxyReason: string | null = null;
  if (turbidityReason) proxyReason = turbidityReason;
  else if (dischargeReason) proxyReason = dischargeReason;
  else {
    proxy = turbidityDischargeProxy(turbidityValue, dischargeM3s);
    if (proxy == null) proxyReason = "proxy-not-computed";
  }
  let sscMgPerL: number | null = null;
  let fluxReason: string | null = "ssc-not-in-realtime";
  if (!ssc.length) fluxReason = "ssc-not-in-realtime";
  else if (sscChoice.reason === "ambiguous") fluxReason = "ambiguous-ssc";
  else if (sscChoice.reason === "discontinued") fluxReason = "discontinued";
  else if (sscChoice.row && sscChoice.reason === "ok") {
    if (!isMilligramsPerLitre(sscChoice.row.rawUnit)) fluxReason = "ssc-unit-unsupported";
    else if (dischargeM3s == null) fluxReason = dischargeReason ?? "discharge-not-measured";
    else {
      sscMgPerL = sscChoice.row.measured.value;
      fluxReason = null;
    }
  } else fluxReason = "ssc-not-in-realtime";
  const flux = sedimentFluxTonnesPerDay(dischargeM3s, sscMgPerL);
  if (flux == null && fluxReason == null) fluxReason = "ssc-not-in-realtime";
  const lat = turbidity.find((row) => row.lat != null)?.lat ?? name?.lat ?? null;
  const lon = turbidity.find((row) => row.lon != null)?.lon ?? name?.lon ?? null;
  const siteType = name?.siteType ?? null;
  return {
    siteId,
    name: name?.name ?? null,
    siteType,
    coastal: coastalFromSiteType(siteType),
    lat,
    lon,
    distanceKm:
      lat == null || lon == null
        ? null
        : Math.round(haversineKm(place.lat, place.lon, lat, lon) * 10) / 10,
    turbidity: turbidity.map((row) => viewSeries(row, null)),
    discharge: discharge.map((row) => {
      const converted = dischargeCubicMetresPerSecond(row);
      return viewSeries(row, { value: converted.value, unit: converted.unit });
    }),
    ssc: ssc.map((row) => viewSeries(row, null)),
    proxy,
    proxyReason,
    proxyTurbiditySeriesId: proxy != null ? (turbidityChoice.row?.timeSeriesId ?? null) : null,
    proxyDischargeSeriesId: proxy != null ? (dischargeChoice.row?.timeSeriesId ?? null) : null,
    fluxTPerDay: flux,
    fluxReason,
    sscMgPerL,
    dischargeM3s: dischargeReason ? null : dischargeM3s,
    dischargeReason,
    turbidityValue,
    turbidityReason,
  };
}

export function buildGauges(
  observations: UsgsObs[],
  names: LocationName[],
  place: { lat: number; lon: number },
): GaugePair[] {
  const bySite = new Map<string, UsgsObs[]>();
  for (const obs of observations) {
    if (obs.parameter !== "63680" && obs.parameter !== "00060" && obs.parameter !== "80154")
      continue;
    const list = bySite.get(obs.siteId) ?? [];
    list.push(obs);
    bySite.set(obs.siteId, list);
  }
  const nameById = new Map(names.map((name) => [name.id, name]));
  return [...bySite.keys()]
    .filter((siteId) => (bySite.get(siteId) ?? []).some((row) => row.parameter === "63680"))
    .sort()
    .map((siteId) =>
      pairSite(siteId, bySite.get(siteId) ?? [], nameById.get(siteId) ?? null, place),
    );
}

export function presetId(value: string | null): PresetId {
  if (value === "nyc" || value === "pr-usvi" || value === "world") return value;
  return "world";
}
