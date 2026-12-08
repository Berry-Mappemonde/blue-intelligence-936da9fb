// Maps a sediment-budget relay payload into the three captain v2 card snapshots.
// Numbers are copied from that payload or derived with waveEnergyFluxKwPerM.
// Sentinels stay null. ETOPO and ADCP bin depth are never read.

import { waveEnergyFluxKwPerM } from "./sediment-budget";

const SENTINEL_VALUES = new Set([-999, -9999, -99999, -999999]);

export interface SwellCardSnapshot {
  stationId: string | null;
  stationName: string | null;
  /** Distance from the place to the selected buoy, as the relay computed it. */
  stationDistanceKm: number | null;
  /** UTC time of the realtime (.txt) row the wave height and period come from. */
  latestTime: string | null;
  /** UTC time of the spectrum (.spec) row the swell fields come from. */
  specTime: string | null;
  waveHeightM: number | null;
  waveHeightReason: string | null;
  periodS: number | null;
  periodReason: string | null;
  swellHeightM: number | null;
  swellHeightReason: string | null;
  swellPeriodS: number | null;
  swellPeriodReason: string | null;
  steepness: number | null;
  steepnessReason: string | null;
  steepnessRaw: string | null;
  specWaveHeightM: number | null;
  specWaveHeightReason: string | null;
  powerKwPerM: number | null;
  powerReason: string | null;
}

export interface FlushCardSnapshot {
  siteId: string | null;
  siteName: string | null;
  distanceKm: number | null;
  turbidity: number | null;
  turbidityUnit: string | null;
  turbidityReason: string | null;
  dischargeM3s: number | null;
  dischargeReason: string | null;
  sscMgPerL: number | null;
  sscReason: string | null;
  proxy: number | null;
  proxyReason: string | null;
  fluxTPerDay: number | null;
  fluxReason: string | null;
}

export interface AnchorCardSnapshot {
  windMps: number | null;
  windReason: string | null;
  windDirDeg: number | null;
  windDirReason: string | null;
  adcpMps: number | null;
  adcpReason: string | null;
  adcpDirDeg: number | null;
  adcpDirReason: string | null;
  marineMps: number | null;
  marineReason: string | null;
  marineDirDeg: number | null;
  marineDirReason: string | null;
  marineRaw: number | null;
  marineUnit: string | null;
}

export interface CaptainV2Snapshots {
  swell: SwellCardSnapshot;
  flush: FlushCardSnapshot;
  anchor: AnchorCardSnapshot;
}

interface MeasuredNode {
  value?: unknown;
  reason?: unknown;
  raw?: unknown;
}

interface StationNode {
  id?: unknown;
  name?: unknown;
  distanceKm?: unknown;
}

interface LatestNode {
  time?: unknown;
  waveHeightM?: unknown;
  dominantPeriodS?: unknown;
  windSpeedMps?: unknown;
  windDirDeg?: unknown;
}

interface SwellNode {
  time?: unknown;
  heightM?: unknown;
  periodS?: unknown;
  steepness?: unknown;
  significantHeightM?: unknown;
}

interface AdcpNode {
  speedMps?: unknown;
  speedReason?: unknown;
  directionDeg?: unknown;
}

interface NdccNode {
  ok?: unknown;
  code?: unknown;
  reason?: unknown;
  station?: unknown;
  latest?: unknown;
  latestReason?: unknown;
  swell?: unknown;
  swellReason?: unknown;
  adcp?: unknown;
  adcpReason?: unknown;
}

interface CurrentNode {
  currentSpeedMps?: unknown;
  currentSpeedReason?: unknown;
  currentDirDeg?: unknown;
  currentSpeedRaw?: unknown;
  currentSpeedUnit?: unknown;
}

interface MarineNode {
  ok?: unknown;
  code?: unknown;
  reason?: unknown;
  current?: unknown;
}

interface SeriesNode {
  value?: unknown;
  rawUnit?: unknown;
}

interface GaugeNode {
  siteId?: unknown;
  name?: unknown;
  distanceKm?: unknown;
  turbidity?: unknown;
  turbidityValue?: unknown;
  turbidityReason?: unknown;
  dischargeM3s?: unknown;
  dischargeReason?: unknown;
  sscMgPerL?: unknown;
  fluxTPerDay?: unknown;
  fluxReason?: unknown;
  proxy?: unknown;
  proxyReason?: unknown;
}

interface UsgsNode {
  ok?: unknown;
  code?: unknown;
  reason?: unknown;
  gauges?: unknown;
  limitation?: unknown;
}

interface RelayBody {
  error?: unknown;
  ndbc?: unknown;
  marine?: unknown;
  usgs?: unknown;
}

interface Coded {
  code?: unknown;
  reason?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function shape<T extends object>(value: unknown): T | null {
  return isRecord(value) ? (value as T) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** A finite non-sentinel number, or null with the reason that blocked it. */
function finiteNumber(value: unknown): { value: number | null; blocked: string | null } {
  if (typeof value !== "number") return { value: null, blocked: null };
  if (Number.isNaN(value)) return { value: null, blocked: "nan" };
  if (!Number.isFinite(value)) return { value: null, blocked: "non-finite" };
  if (SENTINEL_VALUES.has(value)) return { value: null, blocked: "sentinel" };
  return { value, blocked: null };
}

function readMeasured(
  node: unknown,
  fallback: string,
): { value: number | null; reason: string | null; raw: string | null } {
  const row = shape<MeasuredNode>(node);
  if (!row) return { value: null, reason: fallback, raw: null };
  const raw = text(row.raw);
  const stated = text(row.reason);
  const parsed = finiteNumber(row.value);
  if (parsed.blocked) return { value: null, reason: parsed.blocked, raw };
  if (parsed.value == null) return { value: null, reason: stated ?? fallback, raw };
  return { value: parsed.value, reason: null, raw };
}

/** An ISO time string that parses, or null. Never a guessed time. */
function isoTime(value: unknown): string | null {
  const raw = text(value);
  return raw && Number.isFinite(Date.parse(raw)) ? raw : null;
}

function failureCode(block: Coded | null, fallback: string): string {
  if (!block) return fallback;
  return text(block.code) ?? text(block.reason) ?? fallback;
}

function absentSwell(reason: string): SwellCardSnapshot {
  return {
    stationId: null,
    stationName: null,
    stationDistanceKm: null,
    latestTime: null,
    specTime: null,
    waveHeightM: null,
    waveHeightReason: reason,
    periodS: null,
    periodReason: reason,
    swellHeightM: null,
    swellHeightReason: reason,
    swellPeriodS: null,
    swellPeriodReason: reason,
    steepness: null,
    steepnessReason: reason,
    steepnessRaw: null,
    specWaveHeightM: null,
    specWaveHeightReason: reason,
    powerKwPerM: null,
    powerReason: "power-missing",
  };
}

function absentFlush(reason: string): FlushCardSnapshot {
  return {
    siteId: null,
    siteName: null,
    distanceKm: null,
    turbidity: null,
    turbidityUnit: null,
    turbidityReason: reason,
    dischargeM3s: null,
    dischargeReason: reason,
    sscMgPerL: null,
    sscReason: reason,
    proxy: null,
    proxyReason: reason,
    fluxTPerDay: null,
    fluxReason: reason,
  };
}

function absentAnchor(reason: string): AnchorCardSnapshot {
  return {
    windMps: null,
    windReason: reason,
    windDirDeg: null,
    windDirReason: reason,
    adcpMps: null,
    adcpReason: reason,
    adcpDirDeg: null,
    adcpDirReason: reason,
    marineMps: null,
    marineReason: reason,
    marineDirDeg: null,
    marineDirReason: reason,
    marineRaw: null,
    marineUnit: null,
  };
}

function mapSwell(ndbcRaw: unknown, fallback: string): SwellCardSnapshot {
  const ndbc = shape<NdccNode>(ndbcRaw);
  if (!ndbc) return absentSwell(fallback);
  if (ndbc.ok === false) return absentSwell(failureCode(ndbc, fallback));
  const station = shape<StationNode>(ndbc.station);
  const stationReason = text(ndbc.reason) ?? (station ? null : "no-station-within-range");
  const latestReason = text(ndbc.latestReason) ?? stationReason ?? "not-published";
  const latest = shape<LatestNode>(ndbc.latest);
  const wave = readMeasured(latest?.waveHeightM, latestReason);
  const period = readMeasured(latest?.dominantPeriodS, latestReason);
  const swellBlock = shape<SwellNode>(ndbc.swell);
  const swellReason = swellBlock
    ? "not-published"
    : (text(ndbc.swellReason) ?? stationReason ?? "not-published");
  const height = readMeasured(swellBlock?.heightM, swellReason);
  const swellPeriod = readMeasured(swellBlock?.periodS, swellReason);
  const steep = readMeasured(swellBlock?.steepness, swellReason);
  const spec = readMeasured(swellBlock?.significantHeightM, swellReason);
  const powerKwPerM = waveEnergyFluxKwPerM(wave.value, period.value);
  const stationId = text(station?.id);
  const distance = finiteNumber(station?.distanceKm);
  return {
    stationId: stationId && /^[0-9]{5}$/.test(stationId) ? stationId : null,
    stationName: text(station?.name),
    stationDistanceKm: distance.value != null && distance.value >= 0 ? distance.value : null,
    latestTime: latest ? isoTime(latest.time) : null,
    specTime: swellBlock ? isoTime(swellBlock.time) : null,
    waveHeightM: wave.value,
    waveHeightReason: wave.reason,
    periodS: period.value,
    periodReason: period.reason,
    swellHeightM: height.value,
    swellHeightReason: height.reason,
    swellPeriodS: swellPeriod.value,
    swellPeriodReason: swellPeriod.reason,
    steepness: steep.value,
    steepnessReason: steep.reason,
    steepnessRaw: steep.value == null ? steep.raw : null,
    specWaveHeightM: spec.value,
    specWaveHeightReason: spec.reason,
    powerKwPerM,
    powerReason: powerKwPerM == null ? "power-missing" : null,
  };
}

function distanceOf(gauge: GaugeNode): number | null {
  const distance = finiteNumber(gauge.distanceKm);
  return distance.blocked ? null : distance.value;
}

/**
 * Prefer a gauge that published a numeric turbidity. Among that pool, take the
 * smallest distance. Equal distances break on site id. With no distances, a
 * lone gauge is kept and several gauges are left unselected.
 */
function selectGauge(gauges: GaugeNode[]): GaugeNode | null {
  const measured = gauges.filter((gauge) => {
    const turbidity = finiteNumber(gauge.turbidityValue);
    return turbidity.value != null && !turbidity.blocked;
  });
  const pool = measured.length ? measured : gauges;
  const ranked = pool.map((gauge) => ({
    gauge,
    distance: distanceOf(gauge),
    id: text(gauge.siteId) ?? "",
  }));
  const located = ranked.filter(
    (row): row is { gauge: GaugeNode; distance: number; id: string } => row.distance != null,
  );
  if (!located.length) return ranked.length === 1 ? (ranked[0]?.gauge ?? null) : null;
  located.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return located[0]?.gauge ?? null;
}

function turbidityUnit(gauge: GaugeNode, value: number | null): string | null {
  if (!Array.isArray(gauge.turbidity)) return null;
  const rows = gauge.turbidity.flatMap((item) => {
    const row = shape<SeriesNode>(item);
    return row ? [row] : [];
  });
  const match =
    value == null
      ? null
      : rows.find((row) => finiteNumber(row.value).value === value && text(row.rawUnit));
  const unit = text((match ?? rows.find((row) => text(row.rawUnit)))?.rawUnit);
  return unit;
}

function gaugeList(value: unknown): GaugeNode[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const gauge = shape<GaugeNode>(item);
    return gauge ? [gauge] : [];
  });
}

function mapFlush(usgsRaw: unknown, fallback: string): FlushCardSnapshot {
  const usgs = shape<UsgsNode>(usgsRaw);
  if (!usgs) return absentFlush(fallback);
  if (usgs.ok === false) return absentFlush(failureCode(usgs, fallback));
  const gauges = gaugeList(usgs.gauges);
  if (!gauges.length) return absentFlush(text(usgs.limitation) ?? "no-gauge");
  const gauge = selectGauge(gauges);
  if (!gauge) return absentFlush("ambiguous-gauge");
  const turbidity = finiteNumber(gauge.turbidityValue);
  const discharge = finiteNumber(gauge.dischargeM3s);
  const ssc = finiteNumber(gauge.sscMgPerL);
  const proxy = finiteNumber(gauge.proxy);
  const flux = finiteNumber(gauge.fluxTPerDay);
  const siteId = text(gauge.siteId);
  const turbidityReason =
    turbidity.blocked ??
    (turbidity.value == null
      ? (text(gauge.turbidityReason) ?? text(gauge.proxyReason) ?? "not-measured")
      : null);
  return {
    siteId: siteId && /^USGS-\d{1,20}$/.test(siteId) ? siteId : null,
    siteName: text(gauge.name),
    distanceKm: distanceOf(gauge),
    turbidity: turbidity.value,
    turbidityUnit: turbidityUnit(gauge, turbidity.value),
    turbidityReason,
    dischargeM3s: discharge.blocked ? null : discharge.value,
    dischargeReason: discharge.blocked
      ? discharge.blocked
      : discharge.value == null
        ? (text(gauge.dischargeReason) ?? "discharge-not-measured")
        : null,
    sscMgPerL: ssc.blocked ? null : ssc.value,
    sscReason: ssc.blocked
      ? ssc.blocked
      : ssc.value == null
        ? (text(gauge.fluxReason) ?? "ssc-not-in-realtime")
        : null,
    proxy: proxy.blocked ? null : proxy.value,
    proxyReason: proxy.blocked
      ? proxy.blocked
      : proxy.value == null
        ? (text(gauge.proxyReason) ?? "not-measured")
        : null,
    fluxTPerDay: flux.blocked ? null : flux.value,
    fluxReason: flux.blocked
      ? flux.blocked
      : flux.value == null
        ? (text(gauge.fluxReason) ?? "ssc-not-in-realtime")
        : null,
  };
}

function mapMarine(
  marineRaw: unknown,
  fallback: string,
): Pick<
  AnchorCardSnapshot,
  "marineMps" | "marineReason" | "marineDirDeg" | "marineDirReason" | "marineRaw" | "marineUnit"
> {
  const empty = {
    marineMps: null,
    marineReason: fallback,
    marineDirDeg: null,
    marineDirReason: fallback,
    marineRaw: null,
    marineUnit: null,
  };
  const marine = shape<MarineNode>(marineRaw);
  if (!marine) return empty;
  if (marine.ok === false) {
    const reason = failureCode(marine, fallback);
    return { ...empty, marineReason: reason, marineDirReason: reason };
  }
  const current = shape<CurrentNode>(marine.current);
  if (!current)
    return { ...empty, marineReason: "current-missing", marineDirReason: "not-measured" };
  const speed = finiteNumber(current.currentSpeedMps);
  const direction = readMeasured(current.currentDirDeg, "not-measured");
  const raw = readMeasured(current.currentSpeedRaw, "empty");
  return {
    marineMps: speed.value,
    marineReason:
      speed.blocked ??
      (speed.value == null ? (text(current.currentSpeedReason) ?? "current-missing") : null),
    marineDirDeg: direction.value,
    marineDirReason: direction.reason,
    marineRaw: raw.value,
    marineUnit: text(current.currentSpeedUnit),
  };
}

function mapAnchor(ndbcRaw: unknown, marineRaw: unknown, fallback: string): AnchorCardSnapshot {
  const marinePart = mapMarine(marineRaw, fallback);
  const ndbc = shape<NdccNode>(ndbcRaw);
  if (!ndbc || ndbc.ok === false) {
    return { ...absentAnchor(ndbc ? failureCode(ndbc, fallback) : fallback), ...marinePart };
  }
  const station = shape<StationNode>(ndbc.station);
  const stationReason = text(ndbc.reason) ?? (station ? null : "no-station-within-range");
  const latestReason = text(ndbc.latestReason) ?? stationReason ?? "wind-missing";
  const latest = shape<LatestNode>(ndbc.latest);
  const wind = readMeasured(latest?.windSpeedMps, latestReason);
  const windDir = readMeasured(latest?.windDirDeg, latestReason);
  const adcp = shape<AdcpNode>(ndbc.adcp);
  const adcpFallback = adcp
    ? "not-published"
    : (text(ndbc.adcpReason) ?? stationReason ?? "not-published");
  const speed = adcp ? finiteNumber(adcp.speedMps) : { value: null, blocked: null };
  const adcpDir = readMeasured(adcp?.directionDeg, adcpFallback);
  return {
    windMps: wind.value,
    windReason: wind.reason,
    windDirDeg: windDir.value,
    windDirReason: windDir.reason,
    adcpMps: speed.value,
    adcpReason:
      speed.blocked ?? (speed.value == null ? (text(adcp?.speedReason) ?? adcpFallback) : null),
    adcpDirDeg: adcpDir.value,
    adcpDirReason: adcpDir.reason,
    ...marinePart,
  };
}

function failed(reason: string): CaptainV2Snapshots {
  return { swell: absentSwell(reason), flush: absentFlush(reason), anchor: absentAnchor(reason) };
}

/** Build card snapshots from a sediment relay body. A non-sediment body is absent, not guessed. */
export function captainV2FromSediment(body: unknown): CaptainV2Snapshots {
  const relay = shape<RelayBody>(body);
  if (!relay) return failed("sediment-unavailable");
  const error = shape<Coded>(relay.error);
  if (error) return failed(text(error.code) ?? "sediment-unavailable");
  if (relay.ndbc === undefined && relay.marine === undefined && relay.usgs === undefined)
    return failed("sediment-unavailable");
  return {
    swell: mapSwell(relay.ndbc, "sediment-unavailable"),
    flush: mapFlush(relay.usgs, "sediment-unavailable"),
    anchor: mapAnchor(relay.ndbc, relay.marine, "sediment-unavailable"),
  };
}
