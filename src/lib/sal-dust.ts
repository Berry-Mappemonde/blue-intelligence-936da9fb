// Saharan dust / SAL domain logic. Browser-safe: no network, no secrets.
// Measurements stay null when the source is missing. Nothing here interpolates a gap.

export const DUST_EPISODE_THRESHOLDS = {
  minAod440: 0.4,
  maxAngstrom440_870: 0.2,
  doi: "10.5194/acp-11-10733-2011",
  citation: "Kim et al. (2011), Atmos. Chem. Phys. 11, 10733–10741",
} as const;

/** Labelled assumption. Not a measurement of iron in the current sample. */
export const IRON_MASS_FRACTION = {
  fraction: 0.035,
  assumption: true,
  doi: "10.4319/lo.1991.36.8.1715",
  citation: "Duce & Tindale (1991), Limnol. Oceanogr. 36(8), 1715–1726",
} as const;

/**
 * Literature caveat only. dryDepositionFlux does not multiply or divide by this factor.
 * Jickells et al. (2005), Science 308, 67–71, doi:10.1126/science.1105959.
 */
export const DEPOSITION_UNCERTAINTY = {
  appliedToFlux: false,
  factorLabel: "~10",
  doi: "10.1126/science.1105959",
  citation: "Jickells et al. (2005), Science 308, 67–71",
} as const;

export const SAL_SEASON_CITATION = {
  doi: "10.1175/BAMS-D-12-00142.1",
  citation: "Prospero & Mayol-Bracero (2013), Bull. Amer. Meteor. Soc. 94, 1329–1337",
} as const;

export type NumericNullReason =
  "empty" | "non_finite" | "sentinel_minus_999" | "sentinel_mm" | "sentinel_nan_token";

const NUMERIC_TOKEN = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

/** -999, MM, NaN and blanks become null with a reason. They are never replaced by a neighbour. */
export function parseNumeric(raw: unknown): {
  value: number | null;
  reason: NumericNullReason | null;
} {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null, reason: "non_finite" };
    if (raw <= -999) return { value: null, reason: "sentinel_minus_999" };
    return { value: raw, reason: null };
  }
  if (typeof raw !== "string") return { value: null, reason: "non_finite" };
  const text = raw.trim();
  if (!text) return { value: null, reason: "empty" };
  if (/^mm$/i.test(text)) return { value: null, reason: "sentinel_mm" };
  if (/^nan$/i.test(text)) return { value: null, reason: "sentinel_nan_token" };
  if (!NUMERIC_TOKEN.test(text)) return { value: null, reason: "non_finite" };
  const value = Number(text);
  if (!Number.isFinite(value)) return { value: null, reason: "non_finite" };
  if (value <= -999) return { value: null, reason: "sentinel_minus_999" };
  return { value, reason: null };
}

export interface InclusiveDateWindow {
  start: string;
  end: string;
}

export function utcMidnight(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return time;
}

/** Calendar days in the window with no row. Null means the window is too long to list, not that it is complete. */
export function absentDaysInWindow(
  dates: readonly string[],
  window: InclusiveDateWindow,
): string[] | null {
  const start = utcMidnight(window.start);
  const end = utcMidnight(window.end);
  if (start == null || end == null || end < start) return [];
  const span = Math.round((end - start) / 86_400_000);
  if (span > 400) return null;
  const have = new Set(dates);
  const missing: string[] = [];
  for (let time = start; time <= end; time += 86_400_000) {
    const iso = new Date(time).toISOString().slice(0, 10);
    if (!have.has(iso)) missing.push(iso);
  }
  return missing;
}

export function classifyDustDay(
  aod440: number | null,
  angstrom440_870: number | null,
): { episode: boolean | null; reason: string | null } {
  if (aod440 == null && angstrom440_870 == null)
    return { episode: null, reason: "aod_and_angstrom_missing" };
  if (aod440 == null) return { episode: null, reason: "aod_missing" };
  if (angstrom440_870 == null) return { episode: null, reason: "angstrom_missing" };
  if (!Number.isFinite(aod440) || !Number.isFinite(angstrom440_870))
    return { episode: null, reason: "non_finite" };
  const episode =
    aod440 >= DUST_EPISODE_THRESHOLDS.minAod440 &&
    angstrom440_870 <= DUST_EPISODE_THRESHOLDS.maxAngstrom440_870;
  return { episode, reason: null };
}

/** F = C * v_d. C in µg/m³ and v_d in m/s give F in µg/m²/s. v_d is an assumption, not a measurement. */
export function dryDepositionFlux(
  concentrationUgM3: number | null,
  vdMPerS: number | null,
): { fluxUgM2S: number | null; reason: string | null } {
  if (concentrationUgM3 == null) return { fluxUgM2S: null, reason: "concentration_missing" };
  if (!Number.isFinite(concentrationUgM3)) return { fluxUgM2S: null, reason: "non_finite" };
  if (vdMPerS == null) return { fluxUgM2S: null, reason: "vd_assumption_unset" };
  if (!Number.isFinite(vdMPerS) || vdMPerS < 0) return { fluxUgM2S: null, reason: "vd_invalid" };
  return { fluxUgM2S: concentrationUgM3 * vdMPerS, reason: null };
}

export function ironFromDustMass(dustMass: number | null): {
  ironMass: number | null;
  fraction: typeof IRON_MASS_FRACTION.fraction;
  assumption: true;
  reason: string | null;
  doi: typeof IRON_MASS_FRACTION.doi;
  citation: typeof IRON_MASS_FRACTION.citation;
} {
  const base = {
    fraction: IRON_MASS_FRACTION.fraction,
    assumption: true as const,
    doi: IRON_MASS_FRACTION.doi,
    citation: IRON_MASS_FRACTION.citation,
  };
  if (dustMass == null) return { ...base, ironMass: null, reason: "dust_mass_missing" };
  if (!Number.isFinite(dustMass)) return { ...base, ironMass: null, reason: "non_finite" };
  return { ...base, ironMass: dustMass * IRON_MASS_FRACTION.fraction, reason: null };
}

/** Derived great-circle distance. Same mean radius as the GNSS haversine. Not a measured range. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number | null {
  if (![lat1, lon1, lat2, lon2].every((value) => Number.isFinite(value))) return null;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface AeronetDailyRow {
  site: string;
  date: string;
  rawDate: string;
  nominalTime: string;
  aod440: number | null;
  aod440Reason: NumericNullReason | null;
  angstrom440_870: number | null;
  angstromReason: NumericNullReason | null;
  latitude: number | null;
  longitude: number | null;
  elevationM: number | null;
  qualityLevel: string | null;
  outsideRequestedWindow: boolean;
}

export interface AeronetDailyParse {
  status: "ok" | "no-data" | "unreadable";
  reason: string | null;
  contact: string | null;
  levelLine: string | null;
  rows: AeronetDailyRow[];
  rejectedRows: number;
}

const AERONET_COLUMNS = {
  site: "AERONET_Site",
  date: "Date(dd:mm:yyyy)",
  time: "Time(hh:mm:ss)",
  aod440: "AOD_440nm",
  angstrom: "440-870_Angstrom_Exponent",
  latitude: "Site_Latitude(Degrees)",
  longitude: "Site_Longitude(Degrees)",
  elevation: "Site_Elevation(m)",
  quality: "Data_Quality_Level",
} as const;

function parseAeronetDate(raw: string): string | null {
  const match = /^(\d{2}):(\d{2}):(\d{4})$/.exec(raw.trim());
  if (!match?.[1] || !match[2] || !match[3]) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return utcMidnight(iso) == null ? null : iso;
}

function column(header: string[], name: string): number {
  return header.indexOf(name);
}

export function parseAeronetDaily(
  text: string,
  window: InclusiveDateWindow | null = null,
): AeronetDailyParse {
  const body = text.replace(/^\uFEFF/, "");
  if (!body.trim())
    return {
      status: "unreadable",
      reason: "empty_body",
      contact: null,
      levelLine: null,
      rows: [],
      rejectedRows: 0,
    };
  if (!body.includes("AERONET Data Download")) {
    return {
      status: "unreadable",
      reason: "header_missing",
      contact: null,
      levelLine: null,
      rows: [],
      rejectedRows: 0,
    };
  }
  const lines = body.split(/\r?\n/);
  const contactLine = lines.find((line) => line.startsWith("Contact:"));
  const levelLine = lines.find((line) => line.startsWith("Version 3:")) ?? null;
  const headerIndex = lines.findIndex((line) => line.startsWith("AERONET_Site,"));
  if (headerIndex < 0) {
    return {
      status: "no-data",
      reason: "no_table",
      contact: contactLine ?? null,
      levelLine,
      rows: [],
      rejectedRows: 0,
    };
  }
  const header = lines[headerIndex]!.split(",");
  const required = Object.values(AERONET_COLUMNS);
  if (required.some((name) => column(header, name) < 0)) {
    return {
      status: "unreadable",
      reason: "missing_column",
      contact: contactLine ?? null,
      levelLine,
      rows: [],
      rejectedRows: 0,
    };
  }
  const rows: AeronetDailyRow[] = [];
  let rejectedRows = 0;
  for (const line of lines.slice(headerIndex + 1)) {
    if (!line.trim()) continue;
    const cells = line.split(",");
    if (cells.length !== header.length) {
      rejectedRows += 1;
      continue;
    }
    const rawDate = cells[column(header, AERONET_COLUMNS.date)] ?? "";
    const date = parseAeronetDate(rawDate);
    if (!date) {
      rejectedRows += 1;
      continue;
    }
    const aod = parseNumeric(cells[column(header, AERONET_COLUMNS.aod440)] ?? "");
    const angstrom = parseNumeric(cells[column(header, AERONET_COLUMNS.angstrom)] ?? "");
    const latitude = parseNumeric(cells[column(header, AERONET_COLUMNS.latitude)] ?? "");
    const longitude = parseNumeric(cells[column(header, AERONET_COLUMNS.longitude)] ?? "");
    const elevation = parseNumeric(cells[column(header, AERONET_COLUMNS.elevation)] ?? "");
    rows.push({
      site: (cells[column(header, AERONET_COLUMNS.site)] ?? "").trim(),
      date,
      rawDate: rawDate.trim(),
      nominalTime: (cells[column(header, AERONET_COLUMNS.time)] ?? "").trim(),
      aod440: aod.value,
      aod440Reason: aod.reason,
      angstrom440_870: angstrom.value,
      angstromReason: angstrom.reason,
      latitude: latitude.value,
      longitude: longitude.value,
      elevationM: elevation.value,
      qualityLevel: (cells[column(header, AERONET_COLUMNS.quality)] ?? "").trim() || null,
      outsideRequestedWindow: window != null && (date < window.start || date > window.end),
    });
  }
  return {
    status: rows.length ? "ok" : "no-data",
    reason: rows.length ? null : "no_table",
    contact: contactLine ?? null,
    levelLine,
    rows,
    rejectedRows,
  };
}

export interface CamsHour {
  rawTime: string;
  timeUtc: string | null;
  timeReason: string | null;
  dustUgM3: number | null;
  dustReason: NumericNullReason | null;
  pm2_5UgM3: number | null;
  pm25Reason: NumericNullReason | null;
  pm10UgM3: number | null;
  pm10Reason: NumericNullReason | null;
  aod550: number | null;
  aodReason: NumericNullReason | null;
  role: "forecast" | "at_or_before_fetch" | "unlabelled";
}

export interface CamsParse {
  status: "ok" | "unreadable";
  reason: string | null;
  cell: { latitude: number | null; longitude: number | null; elevationM: number | null };
  timezone: string | null;
  utcOffsetSeconds: number | null;
  units: {
    dust: string | null;
    pm2_5: string | null;
    pm10: string | null;
    aerosol_optical_depth: string | null;
  };
  hours: CamsHour[];
}

function camsTimeUtc(
  raw: string,
  utcOffsetSeconds: number | null,
  timezone: string | null,
): { timeUtc: string | null; reason: string | null } {
  if (utcOffsetSeconds !== 0 || (timezone !== "GMT" && timezone !== "UTC"))
    return { timeUtc: null, reason: "timezone_not_utc" };
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!match?.[1]) return { timeUtc: null, reason: "time_unparsed" };
  const iso = `${match[1]}:${match[2] ?? "00"}Z`;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return { timeUtc: null, reason: "time_unparsed" };
  return { timeUtc: new Date(time).toISOString(), reason: null };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function unitString(units: Record<string, unknown> | null, key: string): string | null {
  const value = units?.[key];
  return typeof value === "string" ? value : null;
}

export function parseCams(body: unknown, issuedAt: string | null): CamsParse {
  const empty: CamsParse = {
    status: "unreadable",
    reason: "unreadable",
    cell: { latitude: null, longitude: null, elevationM: null },
    timezone: null,
    utcOffsetSeconds: null,
    units: { dust: null, pm2_5: null, pm10: null, aerosol_optical_depth: null },
    hours: [],
  };
  let parsed: unknown = body;
  if (typeof body === "string") {
    try {
      parsed = JSON.parse(body);
    } catch {
      return { ...empty, reason: "invalid_json" };
    }
  }
  const record = asRecord(parsed);
  if (!record) return { ...empty, reason: "invalid_json" };
  if (record["error"] === true)
    return {
      ...empty,
      reason:
        typeof record["reason"] === "string" ? record["reason"].slice(0, 240) : "upstream_error",
    };
  const hourly = asRecord(record["hourly"]);
  const units = asRecord(record["hourly_units"]);
  if (!hourly) return { ...empty, reason: "missing_variable" };
  const time = hourly["time"];
  const dust = hourly["dust"];
  const pm25 = hourly["pm2_5"];
  const pm10 = hourly["pm10"];
  const aod = hourly["aerosol_optical_depth"];
  if (
    !Array.isArray(time) ||
    !Array.isArray(dust) ||
    !Array.isArray(pm25) ||
    !Array.isArray(pm10) ||
    !Array.isArray(aod)
  ) {
    return { ...empty, reason: "missing_variable" };
  }
  if (
    dust.length !== time.length ||
    pm25.length !== time.length ||
    pm10.length !== time.length ||
    aod.length !== time.length
  ) {
    return { ...empty, reason: "hourly_length_mismatch" };
  }
  const offset =
    typeof record["utc_offset_seconds"] === "number" ? record["utc_offset_seconds"] : null;
  const timezone = typeof record["timezone"] === "string" ? record["timezone"] : null;
  const issued = issuedAt && Number.isFinite(Date.parse(issuedAt)) ? Date.parse(issuedAt) : null;
  const hours: CamsHour[] = time.map((raw, index) => {
    const rawTime = typeof raw === "string" ? raw : "";
    const stamp = camsTimeUtc(rawTime, offset, timezone);
    let role: CamsHour["role"] = "unlabelled";
    if (stamp.timeUtc && issued != null)
      role = Date.parse(stamp.timeUtc) > issued ? "forecast" : "at_or_before_fetch";
    const dustValue = parseNumeric(dust[index]);
    const pm25Value = parseNumeric(pm25[index]);
    const pm10Value = parseNumeric(pm10[index]);
    const aodValue = parseNumeric(aod[index]);
    return {
      rawTime,
      timeUtc: stamp.timeUtc,
      timeReason: stamp.reason,
      dustUgM3: dustValue.value,
      dustReason: dustValue.reason,
      pm2_5UgM3: pm25Value.value,
      pm25Reason: pm25Value.reason,
      pm10UgM3: pm10Value.value,
      pm10Reason: pm10Value.reason,
      aod550: aodValue.value,
      aodReason: aodValue.reason,
      role,
    };
  });
  const latitude = parseNumeric(record["latitude"]);
  const longitude = parseNumeric(record["longitude"]);
  const elevation = parseNumeric(record["elevation"]);
  return {
    status: "ok",
    reason: null,
    cell: { latitude: latitude.value, longitude: longitude.value, elevationM: elevation.value },
    timezone,
    utcOffsetSeconds: offset,
    units: {
      dust: unitString(units, "dust"),
      pm2_5: unitString(units, "pm2_5"),
      pm10: unitString(units, "pm10"),
      aerosol_optical_depth: unitString(units, "aerosol_optical_depth"),
    },
    hours,
  };
}

export interface SalDustSeriesInput {
  id: string;
  site: string;
  windowStart: string | null;
  windowEnd: string | null;
  days: { date: string; aod440: number | null; angstrom440_870: number | null }[];
}

export interface SalDustHourInput {
  id: string;
  timeUtc: string | null;
  dustUgM3: number | null;
}

export interface SalDustJob {
  series: SalDustSeriesInput[];
  hours: SalDustHourInput[];
  vdMPerS: number | null;
}

export interface SalDustSeriesResult {
  id: string;
  site: string;
  days: {
    date: string;
    aod440: number | null;
    angstrom440_870: number | null;
    episode: boolean | null;
    reason: string | null;
  }[];
  episodeCount: number;
  notEpisodeCount: number;
  unclassifiedCount: number;
  absentDays: string[] | null;
}

export interface SalDustHourResult {
  id: string;
  timeUtc: string | null;
  dustUgM3: number | null;
  fluxUgM2S: number | null;
  fluxReason: string | null;
  ironUgM3: number | null;
  ironReason: string | null;
  ironAssumption: true;
}

export interface SalDustScreenResult {
  series: SalDustSeriesResult[];
  hours: SalDustHourResult[];
  thresholds: typeof DUST_EPISODE_THRESHOLDS;
  ironFraction: typeof IRON_MASS_FRACTION.fraction;
  depositionUncertaintyApplied: false;
}

/** Episode flags, gap list and F = C·v_d. Gaps stay absent; sentinels stay null. */
export function screenSalDust(job: SalDustJob): SalDustScreenResult {
  const series = (Array.isArray(job?.series) ? job.series : []).map(
    (entry): SalDustSeriesResult => {
      const days = [...(Array.isArray(entry.days) ? entry.days : [])]
        .map((day) => {
          const dateOk = utcMidnight(day.date) != null;
          const classified = dateOk
            ? classifyDustDay(day.aod440, day.angstrom440_870)
            : { episode: null, reason: "bad_date" };
          return {
            date: day.date,
            aod440: day.aod440,
            angstrom440_870: day.angstrom440_870,
            episode: classified.episode,
            reason: classified.reason,
          };
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      const present = days.filter((day) => utcMidnight(day.date) != null).map((day) => day.date);
      const absentDays =
        entry.windowStart && entry.windowEnd
          ? absentDaysInWindow(present, { start: entry.windowStart, end: entry.windowEnd })
          : null;
      return {
        id: entry.id,
        site: entry.site,
        days,
        episodeCount: days.filter((day) => day.episode === true).length,
        notEpisodeCount: days.filter((day) => day.episode === false).length,
        unclassifiedCount: days.filter((day) => day.episode == null).length,
        absentDays,
      };
    },
  );
  const hours = (Array.isArray(job?.hours) ? job.hours : []).map((hour): SalDustHourResult => {
    const flux = dryDepositionFlux(hour.dustUgM3, job.vdMPerS ?? null);
    const iron = ironFromDustMass(hour.dustUgM3);
    return {
      id: hour.id,
      timeUtc: hour.timeUtc,
      dustUgM3: hour.dustUgM3,
      fluxUgM2S: flux.fluxUgM2S,
      fluxReason: flux.reason,
      ironUgM3: iron.ironMass,
      ironReason: iron.reason,
      ironAssumption: true,
    };
  });
  return {
    series,
    hours,
    thresholds: DUST_EPISODE_THRESHOLDS,
    ironFraction: IRON_MASS_FRACTION.fraction,
    depositionUncertaintyApplied: false,
  };
}
