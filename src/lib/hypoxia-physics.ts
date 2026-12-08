// Coastal hypoxia arithmetic. Browser-safe: no network, no invented observations.
// Dissolved-oxygen saturation follows Benson & Krause (1984) in the practical
// form adopted by USGS Office of Water Quality Technical Memorandum 2011.03
// (equations 7–11). At 1 atm and salinity 0 the pressure and salinity factors
// are 1, and 20 °C rounds to 9.09 mg/L.

export const HYPOXIA_MG_L = 2;
export const STRESS_MG_L = 3;
export const GAP_BREAK_MULTIPLE = 2;
export const HYPOXIA_BOX_DEGREES = 0.25;
export const HYPOXIA_PERIOD = "P1D";
export const HYPOXIA_MAX_SITES = 6;
export const HYPOXIA_MAX_NDBC = 3;
export const HYPOXIA_USGS_PARAMETERS = ["00010", "00300", "00400"] as const;
export const HYPOXIA_PRESSURE_ATM = 1;
export const BENSON_KRAUSE_TEMP_C = { min: 0, max: 40 } as const;
export const BENSON_KRAUSE_SALINITY = { min: 0, max: 40 } as const;
export const BENSON_KRAUSE_PRESSURE_ATM = { min: 0.5, max: 1.1 } as const;

export const NULL_REASONS = [
  "empty",
  "ndbc-sentinel-mm",
  "nan",
  "usgs-sentinel",
  "not-a-number",
  "invalid-time",
] as const;

export type NullReason = (typeof NULL_REASONS)[number];

export type SensorRisk =
  | "hypoxia-risk-at-sensor"
  | "oxygen-stress-at-sensor"
  | "no-threshold-crossing-at-sensor"
  | "unavailable";

export type HypoxiaParameter = "00010" | "00300" | "00400" | "WTMP";

export interface HypoxiaObservation {
  source: "usgs-nwis-iv" | "ndbc-latest-obs";
  siteId: string;
  siteName: string | null;
  parameterCode: HypoxiaParameter;
  observedAt: string | null;
  timeMs: number | null;
  value: number | null;
  unit: string | null;
  nullReason: string | null;
  qualifiers: string[];
  approval: "Provisional" | "Approved" | "Unknown";
  latitude: number | null;
  longitude: number | null;
  sourceUrl: string;
}

export interface MeasuredToken {
  value: number | null;
  reason: string | null;
}

const USGS_SENTINELS = new Set([-999, -9999, -99999, -999999]);

function isUsgsSentinel(value: number): boolean {
  return USGS_SENTINELS.has(value);
}

function isSentinelText(text: string): boolean {
  return (
    /^-999(?:\.0+)?$/.test(text) ||
    /^-9999(?:\.0+)?$/.test(text) ||
    /^-99999(?:\.0+)?$/.test(text) ||
    /^-999999(?:\.0+)?$/.test(text)
  );
}

/** Map documented sentinels to null. Other finite numbers are kept as reported. */
export function parseMeasuredToken(raw: unknown): MeasuredToken {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, reason: "nan" };
    if (isUsgsSentinel(raw)) return { value: null, reason: "usgs-sentinel" };
    return { value: raw, reason: null };
  }
  const text = String(raw).trim();
  if (!text) return { value: null, reason: "empty" };
  if (/^mm$/i.test(text)) return { value: null, reason: "ndbc-sentinel-mm" };
  if (/^nan$/i.test(text)) return { value: null, reason: "nan" };
  if (isSentinelText(text)) return { value: null, reason: "usgs-sentinel" };
  const value = Number(text);
  if (!Number.isFinite(value)) return { value: null, reason: "not-a-number" };
  if (isUsgsSentinel(value)) return { value: null, reason: "usgs-sentinel" };
  return { value, reason: null };
}

export function isDissolvedOxygenUnit(unit: string | null): boolean {
  return (unit ?? "").trim().toLowerCase() === "mg/l";
}

export interface CelsiusReading {
  celsius: number | null;
  reason: string | null;
  convertedFrom: string | null;
}

/** Celsius stays as reported. Fahrenheit uses the exact definition (F − 32) × 5/9. */
export function temperatureCelsius(unit: string | null, value: number | null): CelsiusReading {
  if (value == null || !Number.isFinite(value))
    return { celsius: null, reason: "temperature-missing", convertedFrom: null };
  const normalized = (unit ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (normalized === "degc" || normalized === "°c" || normalized === "celsius") {
    return { celsius: value, reason: null, convertedFrom: null };
  }
  if (normalized === "degf" || normalized === "°f" || normalized === "fahrenheit") {
    return { celsius: ((value - 32) * 5) / 9, reason: null, convertedFrom: unit };
  }
  return { celsius: null, reason: "unit-not-celsius", convertedFrom: null };
}

export interface SaturationResult {
  mgL: number | null;
  reason: "ok" | "outside-validity-range";
  kind: "derived";
  formula: "benson-krause-1984";
  pressureFactor: number | null;
}

function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

/**
 * Oxygen solubility in mg/L at the given temperature (°C), practical salinity,
 * and barometric pressure (atm). Outside 0–40 °C, salinity 0–40, or 0.5–1.1 atm
 * the result is null — the polynomial is not extrapolated.
 */
export function bensonKrauseOxygenMgL(
  tempC: number,
  salinityPpt: number,
  pressureAtm: number,
): SaturationResult {
  const valid =
    inRange(tempC, BENSON_KRAUSE_TEMP_C.min, BENSON_KRAUSE_TEMP_C.max) &&
    inRange(salinityPpt, BENSON_KRAUSE_SALINITY.min, BENSON_KRAUSE_SALINITY.max) &&
    inRange(pressureAtm, BENSON_KRAUSE_PRESSURE_ATM.min, BENSON_KRAUSE_PRESSURE_ATM.max);
  if (!valid)
    return {
      mgL: null,
      reason: "outside-validity-range",
      kind: "derived",
      formula: "benson-krause-1984",
      pressureFactor: null,
    };
  const kelvin = tempC + 273.15;
  const lnFresh =
    -139.34411 +
    1.575701e5 / kelvin -
    6.642308e7 / kelvin ** 2 +
    1.2438e10 / kelvin ** 3 -
    8.621949e11 / kelvin ** 4 -
    salinityPpt * (0.017674 - 10.754 / kelvin + 2140.7 / kelvin ** 2);
  const baseline = Math.exp(lnFresh);
  const vaporAtm = Math.exp(11.8571 - 3840.7 / kelvin - 216961 / kelvin ** 2);
  const theta = 0.000975 - 1.426e-5 * tempC + 6.436e-8 * tempC ** 2;
  const pressureFactor =
    ((pressureAtm - vaporAtm) * (1 - theta * pressureAtm)) / ((1 - vaporAtm) * (1 - theta));
  return {
    mgL: baseline * pressureFactor,
    reason: "ok",
    kind: "derived",
    formula: "benson-krause-1984",
    pressureFactor,
  };
}

export function roundMgL(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export interface DurationRun {
  samples: number;
  durationHours: number;
  startMs: number | null;
  endMs: number | null;
}

export interface DurationSummary {
  longest: DurationRun;
  current: DurationRun;
  belowSamples: number;
  validSamples: number;
  medianSpacingMs: number | null;
  gapBreakMs: number | null;
}

interface OpenRun {
  start: number;
  end: number;
  n: number;
}

function emptyRun(): DurationRun {
  return { samples: 0, durationHours: 0, startMs: null, endMs: null };
}

function finishRun(run: OpenRun | null): DurationRun {
  if (!run || run.n < 1) return emptyRun();
  return {
    samples: run.n,
    durationHours: run.n < 2 ? 0 : (run.end - run.start) / 3_600_000,
    startMs: run.start,
    endMs: run.end,
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper == null) return null;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[mid - 1];
  if (lower == null) return null;
  return (lower + upper) / 2;
}

export interface TimedSample {
  timeMs: number;
  value: number | null;
}

/**
 * Continuous time below a threshold.
 * A missing value or a gap longer than GAP_BREAK_MULTIPLE × the median spacing
 * of successive finite samples ends the run. Duration is the elapsed time from
 * the first sample of the run to the last. A single sample has duration 0.
 */
export function continuousDuration(samples: TimedSample[], threshold: number): DurationSummary {
  const dated = samples.filter((sample) => Number.isFinite(sample.timeMs));
  dated.sort(
    (a, b) => a.timeMs - b.timeMs || (a.value == null ? 1 : 0) - (b.value == null ? 1 : 0),
  );
  const finite = dated.filter((sample) => sample.value != null && Number.isFinite(sample.value));
  const gaps: number[] = [];
  for (let index = 1; index < finite.length; index += 1) {
    const previous = finite[index - 1];
    const current = finite[index];
    if (!previous || !current) continue;
    const dt = current.timeMs - previous.timeMs;
    if (dt > 0) gaps.push(dt);
  }
  const medianSpacingMs = median(gaps);
  const gapBreakMs = medianSpacingMs == null ? null : GAP_BREAK_MULTIPLE * medianSpacingMs;
  const runs: OpenRun[] = [];
  let open: OpenRun | null = null;
  let previousTime: number | null = null;
  for (const sample of dated) {
    const broken =
      previousTime != null && gapBreakMs != null && sample.timeMs - previousTime > gapBreakMs;
    const below = sample.value != null && Number.isFinite(sample.value) && sample.value < threshold;
    if (broken) open = null;
    if (!below) {
      open = null;
    } else if (!open) {
      open = { start: sample.timeMs, end: sample.timeMs, n: 1 };
      runs.push(open);
    } else {
      open.end = sample.timeMs;
      open.n += 1;
    }
    previousTime = sample.timeMs;
  }
  const summaries = runs.map((run) => finishRun(run));
  let longest = emptyRun();
  for (const run of summaries) {
    const longer =
      run.durationHours > longest.durationHours ||
      (run.durationHours === longest.durationHours && run.samples > longest.samples) ||
      (run.durationHours === longest.durationHours &&
        run.samples === longest.samples &&
        (run.endMs ?? -1) > (longest.endMs ?? -1));
    if (longer) longest = run;
  }
  const last = dated.length ? dated[dated.length - 1] : undefined;
  const tail = summaries.length ? summaries[summaries.length - 1] : undefined;
  const current =
    last &&
    tail &&
    last.value != null &&
    Number.isFinite(last.value) &&
    last.value < threshold &&
    tail.endMs === last.timeMs
      ? tail
      : emptyRun();
  return {
    longest,
    current,
    belowSamples: finite.filter((sample) => sample.value != null && sample.value < threshold)
      .length,
    validSamples: finite.length,
    medianSpacingMs,
    gapBreakMs,
  };
}

export function sensorRisk(values: Array<number | null>): SensorRisk {
  const finite = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!finite.length) return "unavailable";
  if (finite.some((value) => value < HYPOXIA_MG_L)) return "hypoxia-risk-at-sensor";
  if (finite.some((value) => value < STRESS_MG_L)) return "oxygen-stress-at-sensor";
  return "no-threshold-crossing-at-sensor";
}

const RISK_RANK: Record<SensorRisk, number> = {
  unavailable: 0,
  "no-threshold-crossing-at-sensor": 1,
  "oxygen-stress-at-sensor": 2,
  "hypoxia-risk-at-sensor": 3,
};

export function worstRisk(risks: SensorRisk[]): SensorRisk {
  const ranked = risks.filter((risk) => risk !== "unavailable");
  const pool = ranked.length ? ranked : risks;
  return pool.reduce<SensorRisk>(
    (best, risk) => (RISK_RANK[risk] > RISK_RANK[best] ? risk : best),
    "unavailable",
  );
}

export interface SiteDuration {
  siteId: string;
  risk: SensorRisk;
  hypoxia: DurationSummary;
  stress: DurationSummary;
  dissolvedOxygenSamples: number;
}

export interface DerivedSaturation {
  siteId: string;
  parameterCode: HypoxiaParameter;
  observedAt: string | null;
  temperatureC: number | null;
  salinityPpt: number | null;
  pressureAtm: number;
  mgL: number | null;
  reason: string;
  kind: "derived";
  convertedFrom: string | null;
}

export interface HypoxiaComputeInput {
  siteIds: string[];
  observations: HypoxiaObservation[];
  salinityPpt: number | null;
  pressureAtm: number;
}

export interface HypoxiaComputeResult {
  sites: SiteDuration[];
  overallRisk: SensorRisk;
  saturations: DerivedSaturation[];
  assumptions: {
    salinity: "user-input" | "not-provided";
    pressureAtm: number;
    pressureKind: "assumption";
    gapBreakMultiple: number;
    formula: "benson-krause-1984";
  };
}

export function computeHypoxia(input: HypoxiaComputeInput): HypoxiaComputeResult {
  const pressureAtm = input.pressureAtm;
  const salinity =
    input.salinityPpt != null && Number.isFinite(input.salinityPpt) ? input.salinityPpt : null;
  const sites: SiteDuration[] = input.siteIds.map((siteId) => {
    const oxygen = input.observations.filter(
      (row) => row.siteId === siteId && row.parameterCode === "00300",
    );
    const samples: TimedSample[] = oxygen
      .filter((row) => row.timeMs != null)
      .map((row) => ({
        timeMs: row.timeMs as number,
        value: row.value != null && isDissolvedOxygenUnit(row.unit) ? row.value : null,
      }));
    const comparable = oxygen
      .filter((row) => isDissolvedOxygenUnit(row.unit))
      .map((row) => row.value);
    return {
      siteId,
      risk: sensorRisk(comparable),
      hypoxia: continuousDuration(samples, HYPOXIA_MG_L),
      stress: continuousDuration(samples, STRESS_MG_L),
      dissolvedOxygenSamples: comparable.filter((value) => value != null).length,
    };
  });
  const saturations: DerivedSaturation[] = [];
  const temperatureKeys = new Map<string, HypoxiaObservation>();
  for (const row of input.observations) {
    if (row.parameterCode !== "00010" && row.parameterCode !== "WTMP") continue;
    const key = `${row.siteId}:${row.parameterCode}`;
    const current = temperatureKeys.get(key);
    if (!current || (row.timeMs ?? -1) >= (current.timeMs ?? -1)) temperatureKeys.set(key, row);
  }
  for (const row of temperatureKeys.values()) {
    const reading = temperatureCelsius(row.unit, row.value);
    if (salinity == null || reading.celsius == null) {
      saturations.push({
        siteId: row.siteId,
        parameterCode: row.parameterCode,
        observedAt: row.observedAt,
        temperatureC: reading.celsius,
        salinityPpt: salinity,
        pressureAtm,
        mgL: null,
        reason:
          salinity == null ? "salinity-not-provided" : (reading.reason ?? "temperature-missing"),
        kind: "derived",
        convertedFrom: reading.convertedFrom,
      });
      continue;
    }
    const solved = bensonKrauseOxygenMgL(reading.celsius, salinity, pressureAtm);
    saturations.push({
      siteId: row.siteId,
      parameterCode: row.parameterCode,
      observedAt: row.observedAt,
      temperatureC: reading.celsius,
      salinityPpt: salinity,
      pressureAtm,
      mgL: solved.mgL,
      reason: solved.reason,
      kind: "derived",
      convertedFrom: reading.convertedFrom,
    });
  }
  return {
    sites,
    overallRisk: worstRisk(sites.map((site) => site.risk)),
    saturations,
    assumptions: {
      salinity: salinity == null ? "not-provided" : "user-input",
      pressureAtm,
      pressureKind: "assumption",
      gapBreakMultiple: GAP_BREAK_MULTIPLE,
      formula: "benson-krause-1984",
    },
  };
}

export const HYPOXIA_CSV_COLUMNS = [
  "source",
  "site_id",
  "parameter_code",
  "observed_at",
  "value",
  "unit",
  "qualifiers",
  "null_reason",
] as const;

function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Measured rows only. Null measurements stay empty, with an explicit reason column. */
export function observationsToCsv(observations: HypoxiaObservation[]): string {
  const lines = [HYPOXIA_CSV_COLUMNS.join(",")];
  const rows = observations.filter(
    (row) =>
      row.parameterCode === "00300" ||
      row.parameterCode === "00010" ||
      row.parameterCode === "00400" ||
      row.parameterCode === "WTMP",
  );
  rows.sort(
    (a, b) =>
      a.siteId.localeCompare(b.siteId) ||
      a.parameterCode.localeCompare(b.parameterCode) ||
      (a.timeMs ?? 0) - (b.timeMs ?? 0),
  );
  for (const row of rows) {
    lines.push(
      [
        row.source,
        row.siteId,
        row.parameterCode,
        row.observedAt ?? "",
        row.value == null ? "" : String(row.value),
        row.unit ?? "",
        row.qualifiers.join("|"),
        row.nullReason ?? "",
      ]
        .map(csvField)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
