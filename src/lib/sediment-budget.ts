// Pure sediment-budget arithmetic. No network, no ETOPO, no turbidity-to-SSC conversion.
// Displayed products are measured inputs, labelled assumptions, or values derived from those.

export const SEAWATER_RHO_KG_M3 = 1025;
export const GRAVITY_M_S2 = 9.81;
/** g/s → t/day when discharge is m³/s and SSC is mg/L (numerically equal to g/m³). */
export const SSC_TO_TONNES_PER_DAY = 0.0864;
/** SPM (1984) significant-wave coefficient. Parametric, not a site calibration. */
export const CERC_K_SIGNIFICANT = 0.39;
export const CERC_RHO_SEDIMENT_KG_M3 = 2650;
export const CERC_POROSITY = 0.4;

const SENTINEL_VALUES = new Set([-999, -9999, -99999, -999999]);

export interface Measured {
  value: number | null;
  reason: string | null;
  raw: string | null;
}

export function parseMeasuredNumber(raw: unknown): Measured {
  if (raw == null) return { value: null, reason: "empty", raw: null };
  if (typeof raw === "number") {
    if (Number.isNaN(raw)) return { value: null, reason: "nan", raw: "NaN" };
    if (!Number.isFinite(raw)) return { value: null, reason: "non-finite", raw: String(raw) };
    if (SENTINEL_VALUES.has(raw)) return { value: null, reason: "sentinel", raw: String(raw) };
    return { value: raw, reason: null, raw: String(raw) };
  }
  const text = String(raw).trim();
  if (!text) return { value: null, reason: "empty", raw: "" };
  if (text === "MM") return { value: null, reason: "ndbc-missing", raw: text };
  if (/^nan$/i.test(text)) return { value: null, reason: "nan", raw: text };
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return { value: null, reason: "non-numeric", raw: text };
  if (SENTINEL_VALUES.has(numeric)) return { value: null, reason: "sentinel", raw: text };
  return { value: numeric, reason: null, raw: text };
}

/** Deep-water wave energy flux, W/m. P = ρ g² Hs² Te / (64 π). */
export function waveEnergyFluxWPerM(
  hsM: number | null,
  teS: number | null,
  rho = SEAWATER_RHO_KG_M3,
  g = GRAVITY_M_S2,
): number | null {
  if (hsM == null || teS == null) return null;
  if (![hsM, teS, rho, g].every((n) => Number.isFinite(n))) return null;
  if (hsM < 0 || teS <= 0 || rho <= 0 || g <= 0) return null;
  return (rho * g * g * hsM * hsM * teS) / (64 * Math.PI);
}

export function waveEnergyFluxKwPerM(
  hsM: number | null,
  teS: number | null,
  rho = SEAWATER_RHO_KG_M3,
  g = GRAVITY_M_S2,
): number | null {
  const watts = waveEnergyFluxWPerM(hsM, teS, rho, g);
  return watts == null ? null : watts / 1000;
}

/** Mass flux in t/day. Null unless both discharge and a measured SSC exist. */
export function sedimentFluxTonnesPerDay(
  dischargeM3s: number | null,
  sscMgPerL: number | null,
): number | null {
  if (dischargeM3s == null || sscMgPerL == null) return null;
  if (!Number.isFinite(dischargeM3s) || !Number.isFinite(sscMgPerL)) return null;
  if (dischargeM3s < 0 || sscMgPerL < 0) return null;
  return dischargeM3s * sscMgPerL * SSC_TO_TONNES_PER_DAY;
}

/** Unitless product of the reported turbidity number and discharge in m³/s. Not a mass flux. */
export function turbidityDischargeProxy(
  turbidity: number | null,
  dischargeM3s: number | null,
): number | null {
  if (turbidity == null || dischargeM3s == null) return null;
  if (!Number.isFinite(turbidity) || !Number.isFinite(dischargeM3s)) return null;
  if (turbidity < 0 || dischargeM3s < 0) return null;
  return turbidity * dischargeM3s;
}

/** Unitless supply-proxy ÷ wave power (kW/m). Not a shoreline-change rate. */
export function relativeSupplyIndex(
  proxy: number | null,
  powerKwPerM: number | null,
): number | null {
  if (proxy == null || powerKwPerM == null) return null;
  if (!Number.isFinite(proxy) || !Number.isFinite(powerKwPerM) || !(powerKwPerM > 0)) return null;
  return proxy / powerKwPerM;
}

export interface CercResult {
  qvM3PerS: number | null;
  reason: string | null;
  k: number | null;
  parametric: true;
}

/**
 * Parametric CERC longshore volume flux (m³/s).
 * Pl = P sin(α) cos(α), Il = K Pl, Qv = Il / ((ρs − ρ) g (1 − n)).
 * Breaker angle is a user assumption. K defaults to the SPM significant-wave coefficient.
 * Offshore or buoy power is not a measured breaking flux; the result stays labelled parametric.
 */
export function cercLongshoreM3PerS(input: {
  powerWPerM: number | null;
  breakerAngleDeg: number | null;
  k: number | null;
  rhoSediment?: number;
  porosity?: number;
  rho?: number;
  g?: number;
}): CercResult {
  const k = input.k;
  if (input.breakerAngleDeg == null || !Number.isFinite(input.breakerAngleDeg)) {
    return { qvM3PerS: null, reason: "breaker-angle-user-input-missing", k, parametric: true };
  }
  if (k == null || !Number.isFinite(k))
    return { qvM3PerS: null, reason: "cerc-k-missing", k: null, parametric: true };
  if (input.powerWPerM == null || !Number.isFinite(input.powerWPerM)) {
    return { qvM3PerS: null, reason: "power-missing", k, parametric: true };
  }
  const rhoS = input.rhoSediment ?? CERC_RHO_SEDIMENT_KG_M3;
  const porosity = input.porosity ?? CERC_POROSITY;
  const rho = input.rho ?? SEAWATER_RHO_KG_M3;
  const g = input.g ?? GRAVITY_M_S2;
  const denom = (rhoS - rho) * g * (1 - porosity);
  if (!(denom > 0))
    return { qvM3PerS: null, reason: "cerc-constants-invalid", k, parametric: true };
  const alpha = (input.breakerAngleDeg * Math.PI) / 180;
  const alongshore = input.powerWPerM * Math.sin(alpha) * Math.cos(alpha);
  return { qvM3PerS: (k * alongshore) / denom, reason: null, k, parametric: true };
}

export function currentSpeedMps(
  value: number | null,
  unit: string | null,
): { value: number | null; reason: string | null } {
  if (value == null || !Number.isFinite(value))
    return { value: null, reason: value == null ? "empty" : "non-finite" };
  if (unit === "km/h") return { value: value / 3.6, reason: null };
  if (unit === "m/s") return { value, reason: null };
  return { value: null, reason: "current-unit-unsupported" };
}

export function adcpSpeedMps(
  cmOrM: number | null,
  unit: string | null,
): { value: number | null; reason: string | null } {
  if (cmOrM == null || !Number.isFinite(cmOrM))
    return { value: null, reason: cmOrM == null ? "empty" : "non-finite" };
  if (unit === "cm/s") return { value: cmOrM / 100, reason: null };
  if (unit === "m/s") return { value: cmOrM, reason: null };
  return { value: null, reason: "current-unit-unsupported" };
}

/** Smallest absolute difference between two directions, degrees, in [0, 180]. */
export function angleDeltaDeg(a: number | null, b: number | null): number | null {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const wrapped = Math.abs((((a - b) % 360) + 360) % 360);
  return wrapped > 180 ? 360 - wrapped : wrapped;
}

export function speedRatio(windMps: number | null, currentMps: number | null): number | null {
  if (windMps == null || currentMps == null) return null;
  if (!Number.isFinite(windMps) || !Number.isFinite(currentMps) || windMps < 0 || currentMps <= 0)
    return null;
  return windMps / currentMps;
}

/** Swing radius used here is the user-entered rode. It is not a depth and not under-keel clearance. */
export function anchorSwingRadiusM(rodeM: number | null): number | null {
  if (rodeM == null || !Number.isFinite(rodeM) || rodeM <= 0) return null;
  return rodeM;
}

export interface BalanceHour {
  time: string;
  hsM: number | null;
  periodS: number | null;
}

export interface BalanceSiteInput {
  siteId: string;
  proxy: number | null;
  fluxTPerDay: number | null;
}

export interface SedimentBalanceInput {
  hours: BalanceHour[];
  ndbc: { hsM: number | null; periodS: number | null } | null;
  marineCurrent: { hsM: number | null; periodS: number | null } | null;
  sites: BalanceSiteInput[];
  cerc: { breakerAngleDeg: number | null; k: number | null } | null;
}

export interface SedimentBalanceResult {
  hourlyPowerKwPerM: (number | null)[];
  ndbcPowerKwPerM: number | null;
  marinePowerKwPerM: number | null;
  periodSlot: "source-period-used-as-Te";
  sites: {
    siteId: string;
    proxy: number | null;
    fluxTPerDay: number | null;
    relativeIndexNdnc: number | null;
    relativeIndexMarine: number | null;
  }[];
  cercNdnc: CercResult;
  cercMarine: CercResult;
  shorelineChangeM: null;
  shorelineChangeReason: "not-measured";
}

/** Hourly wave power and the latest supply indexes. Null hours stay null (no interpolation). */
export function runSedimentBalance(input: SedimentBalanceInput): SedimentBalanceResult {
  const hourlyPowerKwPerM = input.hours.map((hour) => waveEnergyFluxKwPerM(hour.hsM, hour.periodS));
  const ndbcPowerKwPerM = input.ndbc
    ? waveEnergyFluxKwPerM(input.ndbc.hsM, input.ndbc.periodS)
    : null;
  const marinePowerKwPerM = input.marineCurrent
    ? waveEnergyFluxKwPerM(input.marineCurrent.hsM, input.marineCurrent.periodS)
    : null;
  const ndbcW = input.ndbc ? waveEnergyFluxWPerM(input.ndbc.hsM, input.ndbc.periodS) : null;
  const marineW = input.marineCurrent
    ? waveEnergyFluxWPerM(input.marineCurrent.hsM, input.marineCurrent.periodS)
    : null;
  const angle = input.cerc?.breakerAngleDeg ?? null;
  const k = input.cerc?.k ?? null;
  const sites = input.sites.map((site) => ({
    siteId: site.siteId,
    proxy: site.proxy,
    fluxTPerDay: site.fluxTPerDay,
    relativeIndexNdnc: relativeSupplyIndex(site.proxy, ndbcPowerKwPerM),
    relativeIndexMarine: relativeSupplyIndex(site.proxy, marinePowerKwPerM),
  }));
  return {
    hourlyPowerKwPerM,
    ndbcPowerKwPerM,
    marinePowerKwPerM,
    periodSlot: "source-period-used-as-Te",
    sites,
    cercNdnc: cercLongshoreM3PerS({ powerWPerM: ndbcW, breakerAngleDeg: angle, k }),
    cercMarine: cercLongshoreM3PerS({ powerWPerM: marineW, breakerAngleDeg: angle, k }),
    shorelineChangeM: null,
    shorelineChangeReason: "not-measured",
  };
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function numCell(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "";
  return value.toFixed(6);
}

export function sedimentWaveBalanceCsv(): string {
  const watts = waveEnergyFluxWPerM(1, 10);
  const kilowatts = watts == null ? null : watts / 1000;
  const header = [
    "case",
    "hs_m",
    "te_s",
    "rho_kg_m3",
    "g_m_s2",
    "p_w_per_m",
    "p_kw_per_m",
    "ssc_mg_per_l",
    "qs_t_per_day",
    "note",
  ];
  const canonical = [
    "canonical",
    "1",
    "10",
    "1025",
    "9.81",
    numCell(watts),
    numCell(kilowatts),
    "",
    "",
    "derived deep-water flux; Te is an input to the formula; not a field measurement",
  ];
  const missing = [
    "ndbc-mm",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "ndbc-missing sentinel has no numeric value and is not interpolated",
  ];
  return [header, canonical, missing].map((row) => row.map(csvEscape).join(",")).join("\n") + "\n";
}

export interface PlaceCsvGauge {
  siteId: string;
  turbidity: number | null;
  turbidityReason: string | null;
  dischargeM3s: number | null;
  sscMgPerL: number | null;
  sscReason: string | null;
  proxy: number | null;
  proxyReason: string | null;
  fluxTPerDay: number | null;
  fluxReason: string | null;
  relativeIndexMarine: number | null;
  relativeIndexNdnc: number | null;
}

export function placeSedimentCsv(input: {
  ndbcPowerKwPerM: number | null;
  marinePowerKwPerM: number | null;
  gauges: PlaceCsvGauge[];
}): string {
  const header = [
    "site_id",
    "turbidity",
    "turbidity_reason",
    "discharge_m3_s",
    "ssc_mg_per_l",
    "ssc_reason",
    "proxy_unitless",
    "proxy_reason",
    "qs_t_per_day",
    "qs_reason",
    "p_ndbc_kw_per_m",
    "p_marine_kw_per_m",
    "index_ndbc",
    "index_marine",
  ];
  const lines = input.gauges.map((gauge) => [
    gauge.siteId,
    numCell(gauge.turbidity),
    gauge.turbidityReason ?? "",
    numCell(gauge.dischargeM3s),
    numCell(gauge.sscMgPerL),
    gauge.sscReason ?? "",
    numCell(gauge.proxy),
    gauge.proxyReason ?? "",
    numCell(gauge.fluxTPerDay),
    gauge.fluxReason ?? "",
    numCell(input.ndbcPowerKwPerM),
    numCell(input.marinePowerKwPerM),
    numCell(gauge.relativeIndexNdnc),
    numCell(gauge.relativeIndexMarine),
  ]);
  return [header, ...lines].map((row) => row.map(csvEscape).join(",")).join("\n") + "\n";
}

export function sedimentWaveBalanceMatlab(): string {
  return `% sediment_wave_balance.m - Blue Intelligence
% Deep-water wave energy flux and sediment-budget checks.
% Not for navigation. Ne pas utiliser pour la navigation.
% P = rho * g^2 * Hs^2 * Te / (64 * pi)   (W/m)
% rho = 1025 kg/m^3, g = 9.81 m/s^2
% Qs (t/day) = Q (m^3/s) * SSC (mg/L) * 0.0864
% Turbidity is never an input to sedimentFlux. NDBC MM stays NaN.
% CERC longshore transport is parametric (K = 0.39) and stays NaN
% until a breaker angle (user input) is supplied.
% Companion table: sediment_wave_balance.csv
% ETOPO is not read. This script does not compute under-keel clearance.

rho = 1025;
g = 9.81;
Hs = 1;
Te = 10;
P = waveEnergyFlux(Hs, Te, rho, g);
Pkw = P / 1000;
fprintf('canonical P = %.6f kW/m\\n', Pkw);
if abs(Pkw - 4.9) > 0.05
  error('sediment_wave_balance:check', 'Expected P approximately 4.9 kW/m');
end
if ~isnan(sedimentFlux(1, NaN))
  error('sediment_wave_balance:ssc', 'Missing SSC must stay NaN');
end
if ~isnan(cercLongshore(P, NaN, 0.39, 2650, 0.4, rho, g))
  error('sediment_wave_balance:cerc', 'CERC without a breaker angle must stay NaN');
end

function P = waveEnergyFlux(Hs, Te, rho, g)
if ~(isfinite(Hs) && isfinite(Te) && isfinite(rho) && isfinite(g) && Hs >= 0 && Te > 0 && rho > 0 && g > 0)
  P = NaN;
  return
end
P = rho * g^2 * Hs^2 * Te / (64 * pi);
end

function Qs = sedimentFlux(Q, ssc)
if ~(isfinite(Q) && isfinite(ssc) && Q >= 0 && ssc >= 0)
  Qs = NaN;
  return
end
Qs = Q * ssc * 0.0864;
end

function Qv = cercLongshore(powerW, angleDeg, K, rhoS, porosity, rho, g)
if ~(isfinite(powerW) && isfinite(angleDeg) && isfinite(K) && isfinite(rhoS) && isfinite(porosity) && isfinite(rho) && isfinite(g))
  Qv = NaN;
  return
end
denom = (rhoS - rho) * g * (1 - porosity);
if ~(denom > 0)
  Qv = NaN;
  return
end
alpha = angleDeg * pi / 180;
Pl = powerW * sin(alpha) * cos(alpha);
Qv = (K * Pl) / denom;
end
`;
}
