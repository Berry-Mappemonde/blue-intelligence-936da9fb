// Pure river-plume statistics. No network and no interpolated observations.
import { convertWaterValue, mapObservation, type UsFeature } from "./usgs-water";

export const P90_MIN_N = 10;
export const BASELINE_MIN_N = 3;
export const CORRELATION_MIN_N = 4;
export const ANOMALY_WINDOW_DAYS = 10;
export const FISHER_Z_95 = 1.959963984540054;
export const LAG_DAYS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

const STANDARD_FILLS = [-999, -9999, -99999, -999999, -9999999];
const NUMERIC = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export interface PlumeSample {
  time: string | null;
  value: number | null;
  text: string | null;
  unit: string | null;
  rawText: string | null;
  rawUnit: string | null;
  reason: string | null;
  siteId?: string;
  approval?: string;
  sourceUrl?: string;
}

export interface Percentile90 {
  n: number;
  p90: number | null;
  reason: string | null;
}

export interface FloodEvent {
  start: string;
  end: string;
  peakTime: string;
  peakValue: number;
  n: number;
}

export interface AnomalyRow {
  time: string;
  value: number | null;
  anomaly: number | null;
  reason: string | null;
}

export interface AnomalyWindow {
  baselineN: number;
  baselineMean: number | null;
  reason: string | null;
  rows: AnomalyRow[];
  medianAnomaly: number | null;
}

export interface LagCorrelation {
  lagDays: number;
  n: number;
  status: "ok" | "refused";
  reason: string | null;
  r: number | null;
  ci: [number, number] | null;
}

export interface PlumeAnalysisInput {
  discharge: PlumeSample[];
  chlorophyll: PlumeSample[];
  kd490: PlumeSample[];
}

export interface PlumeAnalysis {
  dischargeP90: Percentile90;
  floods: FloodEvent[];
  peak: { time: string; value: number } | null;
  chlorophyll: AnomalyWindow;
  kd490: AnomalyWindow;
  correlations: { chlorophyll: LagCorrelation[]; kd490: LagCorrelation[] };
  hab: { state: "favourable" | "not_favourable" | "not_assessed"; reason: string | null };
}

/** Sentinels become null with a reason. Nothing is interpolated. */
export function parseSentinel(
  raw: unknown,
  fills: readonly number[] = [],
): { value: number | null; reason: string | null } {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, reason: "sentinel_nan" };
    if (
      STANDARD_FILLS.some((fill) => raw === fill) ||
      fills.some((fill) => Math.abs(raw - fill) <= 1e-6)
    ) {
      return { value: null, reason: "sentinel_fill" };
    }
    return { value: raw, reason: null };
  }
  if (typeof raw !== "string") return { value: null, reason: "non_numeric" };
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, reason: "empty" };
  if (/^mm$/i.test(trimmed)) return { value: null, reason: "sentinel_mm" };
  if (/^nan$/i.test(trimmed)) return { value: null, reason: "sentinel_nan" };
  if (!NUMERIC.test(trimmed)) return { value: null, reason: "non_numeric" };
  return parseSentinel(Number(trimmed), fills);
}

/**
 * Hyndman-Fan type 7 (R quantile default, Excel PERCENTILE.INC):
 * position = 1 + (n - 1) * 0.90 on the sorted finite sample, then linear
 * interpolation between the surrounding order statistics. n < 10 refuses.
 */
export function percentile90(values: readonly number[]): Percentile90 {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length < P90_MIN_N) return { n: finite.length, p90: null, reason: "series_too_short" };
  const sorted = [...finite].sort((a, b) => a - b);
  const position = 1 + (sorted.length - 1) * 0.9;
  const k = Math.floor(position);
  const fraction = position - k;
  const lower = sorted[k - 1];
  const upper = sorted[k];
  if (lower == null) return { n: sorted.length, p90: sorted[0] ?? null, reason: null };
  if (upper == null || fraction === 0) return { n: sorted.length, p90: lower, reason: null };
  return { n: sorted.length, p90: lower * (1 - fraction) + upper * fraction, reason: null };
}

/** Contiguous Q > P90 runs. A null or a non-exceedance ends the run. The peak is the max; the earliest time breaks a tie. */
export function detectFloodEvents(samples: readonly PlumeSample[], p90: number): FloodEvent[] {
  if (!Number.isFinite(p90)) return [];
  const ordered = samples
    .flatMap((sample) => {
      if (!sample.time) return [];
      const t = Date.parse(sample.time);
      if (!Number.isFinite(t)) return [];
      return [{ time: sample.time, t, value: sample.value }];
    })
    .sort((a, b) => a.t - b.t || (a.value ?? 0) - (b.value ?? 0));
  const events: FloodEvent[] = [];
  let run: { time: string; t: number; value: number }[] = [];
  const flush = () => {
    const first = run[0];
    if (!first) return;
    let peak = first;
    for (const row of run) {
      if (row.value > peak.value || (row.value === peak.value && row.t < peak.t)) peak = row;
    }
    const last = run[run.length - 1] ?? first;
    events.push({
      start: first.time,
      end: last.time,
      peakTime: peak.time,
      peakValue: peak.value,
      n: run.length,
    });
    run = [];
  };
  for (const row of ordered) {
    if (row.value != null && row.value > p90)
      run.push({ time: row.time, t: row.t, value: row.value });
    else flush();
  }
  flush();
  return events;
}

export function dominantPeak(
  events: readonly FloodEvent[],
): { time: string; value: number } | null {
  const first = events[0];
  if (!first) return null;
  let best = first;
  for (const event of events) {
    if (
      event.peakValue > best.peakValue ||
      (event.peakValue === best.peakValue && event.peakTime > best.peakTime)
    )
      best = event;
  }
  return { time: best.peakTime, value: best.peakValue };
}

/** Median. An even count averages the two central values; that average is a statistic, not a filled observation. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left == null || right == null) return null;
  return (left + right) / 2;
}

/**
 * Anomalies in the closed interval [peak, peak + 10 days].
 * Baseline is the mean of finite samples strictly before the peak (at least 3).
 * Missing samples stay null.
 */
export function anomalyWindow(
  samples: readonly PlumeSample[],
  peakTime: string | null,
): AnomalyWindow {
  if (!peakTime)
    return {
      baselineN: 0,
      baselineMean: null,
      reason: "no_flood_peak",
      rows: [],
      medianAnomaly: null,
    };
  const peak = Date.parse(peakTime);
  if (!Number.isFinite(peak))
    return {
      baselineN: 0,
      baselineMean: null,
      reason: "missing_time",
      rows: [],
      medianAnomaly: null,
    };
  const end = peak + ANOMALY_WINDOW_DAYS * 86_400_000;
  const before = samples.filter(
    (sample) => sample.value != null && sample.time != null && Date.parse(sample.time) < peak,
  );
  const rows = samples.flatMap((sample) => {
    if (!sample.time) return [];
    const t = Date.parse(sample.time);
    if (!Number.isFinite(t) || t < peak || t > end) return [];
    return [
      {
        time: sample.time,
        value: sample.value,
        anomaly: null as number | null,
        reason: sample.value == null ? (sample.reason ?? "empty") : null,
      },
    ];
  });
  if (before.length < BASELINE_MIN_N) {
    return {
      baselineN: before.length,
      baselineMean: null,
      reason: "baseline_too_short",
      rows,
      medianAnomaly: null,
    };
  }
  const baselineMean = before.reduce((sum, sample) => sum + (sample.value ?? 0), 0) / before.length;
  const scored = rows.map((row) => ({
    ...row,
    anomaly: row.value == null ? null : row.value - baselineMean,
    reason: row.value == null ? row.reason : null,
  }));
  const medianAnomaly = median(scored.flatMap((row) => (row.anomaly == null ? [] : [row.anomaly])));
  return { baselineN: before.length, baselineMean, reason: null, rows: scored, medianAnomaly };
}

function utcDay(time: string): string | null {
  const t = Date.parse(time);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

function addUtcDays(day: string, lag: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + lag * 86_400_000).toISOString().slice(0, 10);
}

/** One finite value per UTC day. Two finite values on the same day are skipped, not averaged. */
export function dailyValues(samples: readonly PlumeSample[]): Map<string, number> {
  const groups = new Map<string, number[]>();
  for (const sample of samples) {
    if (sample.value == null || !sample.time) continue;
    const day = utcDay(sample.time);
    if (!day) continue;
    const list = groups.get(day) ?? [];
    list.push(sample.value);
    groups.set(day, list);
  }
  const days = new Map<string, number>();
  for (const [day, list] of groups) {
    const only = list.length === 1 ? list[0] : undefined;
    if (only != null) days.set(day, only);
  }
  return days;
}

function pearson(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const n = xs.length;
  const meanX = xs.reduce((sum, value) => sum + value, 0) / n;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const x = xs[i];
    const y = ys[i];
    if (x == null || y == null) return null;
    const a = x - meanX;
    const b = y - meanY;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  const r = num / Math.sqrt(dx * dy);
  return Number.isFinite(r) ? r : null;
}

/** Pearson r at one lag, with a Fisher z 95% interval. Refuses when n < 4. */
export function laggedCorrelation(
  discharge: readonly PlumeSample[],
  response: readonly PlumeSample[],
  lagDays: number,
): LagCorrelation {
  const left = dailyValues(discharge);
  const right = dailyValues(response);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [day, value] of left) {
    const match = right.get(addUtcDays(day, lagDays));
    if (match == null) continue;
    xs.push(value);
    ys.push(match);
  }
  const n = xs.length;
  if (n < CORRELATION_MIN_N)
    return { lagDays, n, status: "refused", reason: "n_too_small", r: null, ci: null };
  const r = pearson(xs, ys);
  if (r == null)
    return { lagDays, n, status: "refused", reason: "zero_variance", r: null, ci: null };
  if (Math.abs(r) >= 1)
    return { lagDays, n, status: "refused", reason: "fisher_undefined", r, ci: null };
  const z = Math.atanh(r);
  const se = 1 / Math.sqrt(n - 3);
  if (!Number.isFinite(z) || !Number.isFinite(se))
    return { lagDays, n, status: "refused", reason: "fisher_undefined", r, ci: null };
  return {
    lagDays,
    n,
    status: "ok",
    reason: null,
    r,
    ci: [Math.tanh(z - FISHER_Z_95 * se), Math.tanh(z + FISHER_Z_95 * se)],
  };
}

export function laggedCorrelations(
  discharge: readonly PlumeSample[],
  response: readonly PlumeSample[],
): LagCorrelation[] {
  return LAG_DAYS.map((lag) => laggedCorrelation(discharge, response, lag));
}

/**
 * Favourable only when a flood peak exists and both median anomalies are strictly positive.
 * Any other outcome is not an alert and is not reported as favourable.
 */
export function habConditions(
  peak: { time: string; value: number } | null,
  chlorophyll: AnomalyWindow,
  kd490: AnomalyWindow,
): PlumeAnalysis["hab"] {
  if (!peak) return { state: "not_assessed", reason: "no_flood_peak" };
  if (chlorophyll.reason) return { state: "not_assessed", reason: chlorophyll.reason };
  if (kd490.reason) return { state: "not_assessed", reason: kd490.reason };
  if (chlorophyll.medianAnomaly == null || kd490.medianAnomaly == null)
    return { state: "not_assessed", reason: "window_empty" };
  if (chlorophyll.medianAnomaly > 0 && kd490.medianAnomaly > 0)
    return { state: "favourable", reason: null };
  return { state: "not_favourable", reason: "anomalies_not_both_positive" };
}

export function analysePlume(input: PlumeAnalysisInput): PlumeAnalysis {
  const dischargeP90 = percentile90(
    input.discharge.flatMap((sample) => (sample.value == null ? [] : [sample.value])),
  );
  const floods =
    dischargeP90.p90 == null ? [] : detectFloodEvents(input.discharge, dischargeP90.p90);
  const peak = dominantPeak(floods);
  const chlorophyll = anomalyWindow(input.chlorophyll, peak?.time ?? null);
  const kd490 = anomalyWindow(input.kd490, peak?.time ?? null);
  return {
    dischargeP90,
    floods,
    peak,
    chlorophyll,
    kd490,
    correlations: {
      chlorophyll: laggedCorrelations(input.discharge, input.chlorophyll),
      kd490: laggedCorrelations(input.discharge, input.kd490),
    },
    hab: habConditions(peak, chlorophyll, kd490),
  };
}

function squareDistance(lat: number, lon: number, siteLat: number, siteLon: number): number {
  const dx = ((siteLon - lon + 540) % 360) - 180;
  return (dx * Math.cos((lat * Math.PI) / 180)) ** 2 + (siteLat - lat) ** 2;
}

function featurePoint(feature: UsFeature): { lat: number; lon: number } | null {
  const coordinates = feature.geometry?.coordinates;
  if (
    !Array.isArray(coordinates) ||
    typeof coordinates[0] !== "number" ||
    typeof coordinates[1] !== "number"
  )
    return null;
  if (!Number.isFinite(coordinates[0]) || !Number.isFinite(coordinates[1])) return null;
  return { lon: coordinates[0], lat: coordinates[1] };
}

/**
 * One USGS site only. Samples are the relay observations after sentinel removal
 * and the existing 00060 unit conversion. Sites are not pooled into one series.
 */
export function plumeWaterSeries(
  features: readonly UsFeature[],
  parameter: "00060" | "63680",
  fetchedAt: string,
  place: { lat: number; lon: number } | null,
): { siteId: string | null; samples: PlumeSample[] } {
  const groups = new Map<
    string,
    { point: { lat: number; lon: number } | null; samples: PlumeSample[] }
  >();
  for (const feature of features) {
    const observation = mapObservation(feature, fetchedAt);
    if (!observation || observation.parameter !== parameter) continue;
    const sentinel = parseSentinel(observation.rawValue);
    const converted =
      sentinel.value == null
        ? null
        : convertWaterValue(parameter, sentinel.value, observation.rawUnit);
    const sample: PlumeSample = {
      time: observation.observedAt,
      value: converted?.value ?? null,
      text: converted?.value == null ? null : Number(converted.value.toPrecision(12)).toString(),
      unit: converted?.unit ?? observation.unit,
      rawText: observation.rawValue == null ? null : String(observation.rawValue),
      rawUnit: observation.rawUnit,
      reason:
        sentinel.value == null ? sentinel.reason : converted?.value == null ? "non_numeric" : null,
      siteId: observation.siteId,
      approval: observation.approval,
      sourceUrl: observation.sourceUrl,
    };
    const group = groups.get(observation.siteId) ?? { point: featurePoint(feature), samples: [] };
    if (!group.point) group.point = featurePoint(feature);
    group.samples.push(sample);
    groups.set(observation.siteId, group);
  }
  const ids = [...groups.keys()];
  if (!ids.length) return { siteId: null, samples: [] };
  const located = place ? ids.filter((id) => groups.get(id)?.point) : [];
  const ranked = (located.length ? located : ids).sort((a, b) => {
    if (place && located.length) {
      const pa = groups.get(a)?.point;
      const pb = groups.get(b)?.point;
      if (pa && pb) {
        const delta =
          squareDistance(place.lat, place.lon, pa.lat, pa.lon) -
          squareDistance(place.lat, place.lon, pb.lat, pb.lon);
        if (delta !== 0) return delta;
      }
    } else {
      const na = groups.get(a)?.samples.filter((sample) => sample.value != null).length ?? 0;
      const nb = groups.get(b)?.samples.filter((sample) => sample.value != null).length ?? 0;
      if (na !== nb) return nb - na;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const siteId = ranked[0] ?? null;
  const samples = siteId ? [...(groups.get(siteId)?.samples ?? [])] : [];
  samples.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  return { siteId, samples };
}
