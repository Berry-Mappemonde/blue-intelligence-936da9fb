// Pure NOAA NCEI/WDS tsunami parsing and objective benchmark selection.
// No network, DOM, hard-coded event list, or preferred historical event.
import { PartnerError } from "./geo-seismic";

export const NCEI_ATTRIBUTION =
  "NOAA NCEI/WDS Global Historical Tsunami Database, doi:10.7289/V5PN93H7";

export interface NceiTsunamiEvent {
  id: number;
  year: number | null;
  month: number | null;
  day: number | null;
  latitude: number | null;
  longitude: number | null;
  locationName: string | null;
  country: string | null;
  eventValidity: number | null;
  causeCode: number | null;
  eqMagnitude: number | null;
  eqDepth: number | null;
  maxWaterHeight: number | null;
  numRunups: number | null;
  deathsTotal: number | null;
  earthquakeEventId: number | null;
}

export interface NceiRunup {
  id: number;
  tsunamiEventId: number | null;
  earthquakeEventId: number | null;
  year: number | null;
  month: number | null;
  day: number | null;
  latitude: number | null;
  longitude: number | null;
  locationName: string | null;
  country: string | null;
  distFromSource: number | null;
  runupHt: number | null;
  typeMeasurementId: number | null;
  period: number | null;
  firstMotion: string | null;
  sourceEventValidity: number | null;
  sourceEqMagnitude: number | null;
}

export interface NceiPage<T> {
  items: T[];
  page: number;
  totalPages: number;
  totalItems: number | null;
}

type Row = Record<string, unknown>;
const row = (value: unknown): Row => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NCEI row");
  return value as Row;
};
const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const stringOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const requiredId = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    throw new PartnerError("PARSE_FAILURE", 502, "NCEI row lacks an integer id");
  return value;
};

function pageMetadata<T>(value: unknown, items: T[]): Omit<NceiPage<T>, "items"> {
  const root = row(value);
  const page = root["page"],
    totalPages = root["totalPages"];
  if (
    typeof page !== "number" ||
    !Number.isInteger(page) ||
    page < 1 ||
    typeof totalPages !== "number" ||
    !Number.isInteger(totalPages) ||
    totalPages < 0
  ) {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NCEI pagination");
  }
  return { page, totalPages, totalItems: numberOrNull(root["totalItems"]) };
}

export function parseNceiEvent(value: unknown): NceiTsunamiEvent {
  const r = row(value);
  return {
    id: requiredId(r["id"]),
    year: numberOrNull(r["year"]),
    month: numberOrNull(r["month"]),
    day: numberOrNull(r["day"]),
    latitude: numberOrNull(r["latitude"]),
    longitude: numberOrNull(r["longitude"]),
    locationName: stringOrNull(r["locationName"]),
    country: stringOrNull(r["country"]),
    eventValidity: numberOrNull(r["eventValidity"]),
    causeCode: numberOrNull(r["causeCode"]),
    eqMagnitude: numberOrNull(r["eqMagnitude"]),
    eqDepth: numberOrNull(r["eqDepth"]),
    maxWaterHeight: numberOrNull(r["maxWaterHeight"]),
    numRunups: numberOrNull(r["numRunups"]),
    deathsTotal: numberOrNull(r["deathsTotal"]),
    earthquakeEventId: numberOrNull(r["earthquakeEventId"]),
  };
}

export function parseNceiEventPage(value: unknown): NceiPage<NceiTsunamiEvent> {
  const root = row(value);
  if (!Array.isArray(root["items"]))
    throw new PartnerError("PARSE_FAILURE", 502, "NCEI response lacks items");
  const items = root["items"].map(parseNceiEvent);
  return { items, ...pageMetadata(value, items) };
}

export function parseNceiRunup(value: unknown): NceiRunup {
  const r = row(value);
  return {
    id: requiredId(r["id"]),
    tsunamiEventId: numberOrNull(r["tsunamiEventId"]),
    earthquakeEventId: numberOrNull(r["earthquakeEventId"]),
    year: numberOrNull(r["year"]),
    month: numberOrNull(r["month"]),
    day: numberOrNull(r["day"]),
    latitude: numberOrNull(r["latitude"]),
    longitude: numberOrNull(r["longitude"]),
    locationName: stringOrNull(r["locationName"]),
    country: stringOrNull(r["country"]),
    distFromSource: numberOrNull(r["distFromSource"]),
    runupHt: numberOrNull(r["runupHt"]),
    typeMeasurementId: numberOrNull(r["typeMeasurementId"]),
    period: numberOrNull(r["period"]),
    firstMotion: stringOrNull(r["firstMotion"]),
    sourceEventValidity: numberOrNull(r["sourceEventValidity"]),
    sourceEqMagnitude: numberOrNull(r["sourceEqMagnitude"]),
  };
}

export function parseNceiRunupPage(value: unknown): NceiPage<NceiRunup> {
  const root = row(value);
  if (!Array.isArray(root["items"]))
    throw new PartnerError("PARSE_FAILURE", 502, "NCEI response lacks items");
  const items = root["items"].map(parseNceiRunup);
  return { items, ...pageMetadata(value, items) };
}

function descendingNullable(a: number | null, b: number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return b - a;
}

/** Objective ordering only: run-up count, magnitude, water height, then stable id. */
export function rankBenchmarks(events: NceiTsunamiEvent[]): NceiTsunamiEvent[] {
  return events
    .filter((event) => event.eventValidity === 4)
    .slice()
    .sort(
      (a, b) =>
        descendingNullable(a.numRunups, b.numRunups) ||
        descendingNullable(a.eqMagnitude, b.eqMagnitude) ||
        descendingNullable(a.maxWaterHeight, b.maxWaterHeight) ||
        a.id - b.id,
    );
}

/** NCEI/WDS 'Validity of Tsunami' codes (NCEI ISO metadata G02151). */
export function labelValidity(code: number | null | undefined): string {
  switch (code) {
    case -1:
      return "erroneous";
    case 0:
      return "seiche or inland river/lake disturbance only";
    case 1:
      return "very doubtful";
    case 2:
      return "questionable";
    case 3:
      return "probable";
    case 4:
      return "definite";
    default:
      return "unknown";
  }
}

export interface SelectedBenchmark extends NceiTsunamiEvent {
  validityLabel: string;
  selectedBy: "user" | "rank";
}

/** A user selection is never silently replaced; automatic selection is rank 1. */
export function selectBenchmark(
  events: NceiTsunamiEvent[],
  userPickId?: number,
): SelectedBenchmark | null {
  const event =
    userPickId !== undefined
      ? events.find((candidate) => candidate.id === userPickId)
      : rankBenchmarks(events)[0];
  if (!event) return null;
  return {
    ...event,
    validityLabel: labelValidity(event.eventValidity),
    selectedBy: userPickId !== undefined ? "user" : "rank",
  };
}

export interface EmpiricalRow {
  thresholdM: number;
  count: number;
  annualRate: number;
  probabilities: { years: number; probability: number }[];
}
export interface EmpiricalExceedance {
  startYear: number;
  endYear: number;
  spanYears: number;
  eligible: number;
  rows: EmpiricalRow[];
}
/**
 * Historical reality check: events with validity >= 3, year in [startYear, endYear] and a reported
 * maxWaterHeight. lambda(x) = count(maxWaterHeight > x) / (endYear - startYear); P_T = 1 - exp(-lambda T).
 */
export function empiricalExceedance(
  events: NceiTsunamiEvent[],
  thresholds: number[],
  startYear: number,
  endYear: number,
  periods: number[] = [50, 100],
): EmpiricalExceedance | null {
  const spanYears = endYear - startYear;
  if (!Number.isFinite(spanYears) || spanYears <= 0) return null;
  const eligible = events.filter(
    (event) =>
      event.eventValidity != null &&
      event.eventValidity >= 3 &&
      event.year != null &&
      event.year >= startYear &&
      event.year <= endYear &&
      event.maxWaterHeight != null,
  );
  const rows = thresholds.map((thresholdM) => {
    const count = eligible.filter((event) => event.maxWaterHeight! > thresholdM).length,
      annualRate = count / spanYears;
    return {
      thresholdM,
      count,
      annualRate,
      probabilities: periods.map((years) => ({
        years,
        probability: 1 - Math.exp(-annualRate * years),
      })),
    };
  });
  return { startYear, endYear, spanYears, eligible: eligible.length, rows };
}
