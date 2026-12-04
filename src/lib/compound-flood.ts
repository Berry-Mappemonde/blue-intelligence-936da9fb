// M1 compound coastal flooding. Pure facts: no network, no ETOPO, no invented numbers.
//
// Units
// - AR6(t) is IPCC AR6 total relative sea-level change at year t, in meters, versus
//   the 1995–2014 baseline (FACTS sea_level_change, mm converted to m in the static file).
// - v_up is GNSS vertical land motion in millimeters per year, positive upward.
//   The formula uses meters per year: v_up_m_per_yr = v_up / 1000.
// - dt is the year count from the baseline center (2005, midpoint of 1995–2014) to t.
// - RSL(t) [m] = AR6(t) [m] − v_up_m_per_yr [m/yr] × dt [yr]
//   Land rise (positive v_up) lowers relative sea level.
// - NOAA minor high-tide flood threshold (Sweet et al. 2018) is
//   0.04 × GT + 0.50 meters above MHHW. GT is the great diurnal range in meters.
// - GEV annual maxima are in meters. Return levels use the same unit.
// ETOPO is not an input. Under-keel clearance lives in tide-window.ts and rejects it.
import catalog from "../data/ar6-sea-level.json";
import type { LandfallFactKind, LedgerFact } from "./landfall-ledger";

export const AR6_BASELINE_CENTER_YEAR = 2005;
export const MIN_GEV_YEARS = 30;
export const M1_HORIZON_YEARS = [2050, 2100] as const;
export const M1_SCENARIOS = ["SSP2-4.5", "SSP5-8.5"] as const;
export const DEFAULT_RETURN_PERIODS = [10, 50, 100] as const;
/** 1 inch / decade = 25.4 mm / 10 yr. */
export const INCHES_PER_DECADE_TO_MM_PER_YR = 2.54;
export const RSL_FORMULA = "RSL(t) [m] = AR6(t) [m] - (v_up [mm/yr] / 1000) * (t - 2005)";
export const MINOR_HTF_FORMULA = "0.04 * GT + 0.50 m above MHHW";
export const SWEET_2018 = {
  id: "sweet-2018",
  labelEn: "Sweet et al. 2018, NOAA NOS CO-OPS 086",
  labelFr: "Sweet et al. 2018, NOAA NOS CO-OPS 086",
} as const;
export const AR6_SOURCE = {
  id: "ipcc-ar6",
  labelEn: "IPCC AR6 sea-level projections",
  labelFr: "Projections du niveau de la mer, GIEC AR6",
  doi: "10.5281/zenodo.6382554",
  url: "https://doi.org/10.5281/zenodo.6382554",
} as const;

export type M1Tag = "measured" | "derived" | "absent";
export type M1Scenario = (typeof M1_SCENARIOS)[number];

export interface M1Fact {
  moduleId: "m1";
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  tag: M1Tag;
  provenanceEn: string;
  provenanceFr: string;
  uncertainty: number | null;
  source: { id: string; labelEn: string; labelFr: string; url?: string; doi?: string };
}

export interface Ar6Slice {
  noaaStationId: string;
  scenario: M1Scenario;
  year: number;
  medianM: number;
  p17M: number;
  p83M: number;
}

export interface CoopsStationRef {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distanceKm: number;
}

export interface M1CoopsInput {
  station: CoopsStationRef | null;
  stationReason: string | null;
  waterLevelM: number | null;
  waterLevelReason: string | null;
  mhhwM: number | null;
  mllwM: number | null;
  gtM: number | null;
  datumReason: string | null;
  trendMmPerYr: number | null;
  trendUncertaintyMmPerYr: number | null;
  trendReason: string | null;
}

export interface M1GnssInput {
  vUpMmPerYr: number | null;
  sigmaMmPerYr: number | null;
}

export interface M1UsgsInput {
  available: boolean;
  parameter: string | null;
  valueM: number | null;
  unit: string | null;
}

export interface M1FloodNetInput {
  covered: boolean;
  depthM: number | null;
  unit: string | null;
}

export interface GevReturnLevel {
  periodYears: number;
  levelM: number;
}

export type GevFit =
  | {
      ok: true;
      code: "OK";
      shape: "gev" | "gumbel";
      mu: number;
      sigma: number;
      xi: number;
      n: number;
      nll: number;
      returnLevels: GevReturnLevel[];
      messageEn: null;
      messageFr: null;
    }
  | {
      ok: false;
      code: "SERIES_TOO_SHORT" | "FIT_FAILED";
      shape: null;
      mu: null;
      sigma: null;
      xi: null;
      n: number;
      nll: null;
      returnLevels: null;
      messageEn: string;
      messageFr: string;
    };

export interface BuildM1Input {
  coops: M1CoopsInput | null;
  gnss: M1GnssInput | null;
  usgs: M1UsgsInput | null;
  floodnet: M1FloodNetInput | null;
  gev: GevFit | null;
}

const COOPS_SOURCE = {
  id: "noaa-coops",
  labelEn: "NOAA CO-OPS",
  labelFr: "NOAA CO-OPS",
  url: "https://api.tidesandcurrents.noaa.gov/",
} as const;
const GNSS_SOURCE = {
  id: "unavco-gnss",
  labelEn: "EarthScope GNSS (UNAVCO)",
  labelFr: "GNSS EarthScope (UNAVCO)",
} as const;
const USGS_SOURCE = {
  id: "usgs-water",
  labelEn: "USGS Water",
  labelFr: "Eau USGS",
} as const;
const FLOOD_SOURCE = {
  id: "floodnet",
  labelEn: "FloodNet / FieldKit",
  labelFr: "FloodNet / FieldKit",
} as const;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function fact(entry: M1Fact): M1Fact {
  if (entry.tag === "absent" && entry.value !== null) {
    throw new Error(`Absent fact ${entry.factId} cannot carry a value`);
  }
  return entry;
}

export function m1Kind(tag: M1Tag): LandfallFactKind {
  if (tag === "measured") return "measured";
  if (tag === "derived") return "computed";
  return "unavailable";
}

export function m1FactToLedger(entry: M1Fact): LedgerFact {
  return {
    moduleId: entry.moduleId,
    factId: entry.factId,
    labelEn: entry.labelEn,
    labelFr: entry.labelFr,
    value: entry.tag === "absent" ? null : entry.value,
    unit: entry.unit,
    kind: m1Kind(entry.tag),
    source: entry.source,
    ...(entry.source.doi ? { doi: entry.source.doi } : {}),
    uncertainty: entry.uncertainty,
    caveatEn: entry.provenanceEn,
    caveatFr: entry.provenanceFr,
  };
}

export function minorHighTideFloodAboveMhhwM(greatDiurnalRangeM: number): number | null {
  if (!Number.isFinite(greatDiurnalRangeM) || greatDiurnalRangeM < 0) return null;
  return 0.04 * greatDiurnalRangeM + 0.5;
}

/** RSL(t) in meters. vUpMmPerYr is positive upward. */
export function relativeSeaLevelM(
  ar6ChangeM: number,
  vUpMmPerYr: number,
  year: number,
): number | null {
  if (!Number.isFinite(ar6ChangeM) || !Number.isFinite(vUpMmPerYr) || !Number.isFinite(year))
    return null;
  const dtYears = year - AR6_BASELINE_CENTER_YEAR;
  return ar6ChangeM - (vUpMmPerYr / 1000) * dtYears;
}

export function trendToMmPerYr(
  trend: number,
  uncertainty: number | null,
  units: string,
): { mmPerYr: number; uncertaintyMmPerYr: number | null; factor: number } | null {
  if (!Number.isFinite(trend)) return null;
  const name = units.trim().toLowerCase();
  const factor =
    name === "inches/decade" || name === "inch/decade"
      ? INCHES_PER_DECADE_TO_MM_PER_YR
      : name === "mm/yr" || name === "mm/year" || name === "millimeters/year"
        ? 1
        : null;
  if (factor === null) return null;
  const uncertaintyMmPerYr =
    uncertainty != null && Number.isFinite(uncertainty) ? uncertainty * factor : null;
  return { mmPerYr: trend * factor, uncertaintyMmPerYr, factor };
}

function readAr6(value: unknown): Ar6Slice[] {
  const list = record(value)?.["projections"];
  if (!Array.isArray(list)) return [];
  const slices: Ar6Slice[] = [];
  for (const item of list) {
    const row = record(item);
    const change = record(row?.["relativeSeaLevelChange"]);
    const scenario = row?.["scenario"];
    const year = finite(row?.["year"]);
    const medianM = finite(change?.["medianM"]);
    const p17M = finite(change?.["p17M"]);
    const p83M = finite(change?.["p83M"]);
    const noaaStationId = row?.["noaaStationId"];
    if (
      typeof noaaStationId !== "string" ||
      (scenario !== "SSP2-4.5" && scenario !== "SSP5-8.5") ||
      year === null ||
      medianM === null ||
      p17M === null ||
      p83M === null
    ) {
      continue;
    }
    slices.push({ noaaStationId, scenario, year, medianM, p17M, p83M });
  }
  return slices;
}

const AR6_SLICES = readAr6(catalog);

export function ar6Slices(): readonly Ar6Slice[] {
  return AR6_SLICES;
}

export function ar6Slice(stationId: string, scenario: M1Scenario, year: number): Ar6Slice | null {
  return (
    AR6_SLICES.find(
      (slice) =>
        slice.noaaStationId === stationId && slice.scenario === scenario && slice.year === year,
    ) ?? null
  );
}

export function gumbelReturnLevel(mu: number, sigma: number, periodYears: number): number {
  if (!(sigma > 0) || !(periodYears > 1)) throw new Error("Invalid Gumbel parameters");
  return mu - sigma * Math.log(-Math.log(1 - 1 / periodYears));
}

/** GEV quantile. xi = 0 uses the analytical Gumbel return level. */
export function gevReturnLevel(mu: number, sigma: number, xi: number, periodYears: number): number {
  if (!(sigma > 0) || !(periodYears > 1) || !Number.isFinite(mu) || !Number.isFinite(xi)) {
    throw new Error("Invalid GEV parameters");
  }
  if (xi === 0 || Math.abs(xi) < 1e-8) return gumbelReturnLevel(mu, sigma, periodYears);
  const y = -Math.log(1 - 1 / periodYears);
  return mu - (sigma / xi) * (1 - y ** -xi);
}

/** Coles (2001) GEV log-likelihood. Returns -Infinity when the support constraint fails. */
export function gevLogLikelihood(
  data: readonly number[],
  mu: number,
  sigma: number,
  xi: number,
): number {
  if (!(sigma > 0) || !data.length || !Number.isFinite(mu) || !Number.isFinite(xi))
    return Number.NEGATIVE_INFINITY;
  const n = data.length;
  if (Math.abs(xi) < 1e-8) {
    let total = -n * Math.log(sigma);
    for (const z of data) {
      const t = (z - mu) / sigma;
      const term = -t - Math.exp(-t);
      if (!Number.isFinite(term)) return Number.NEGATIVE_INFINITY;
      total += term;
    }
    return total;
  }
  let total = -n * Math.log(sigma);
  for (const z of data) {
    const y = 1 + (xi * (z - mu)) / sigma;
    if (!(y > 0)) return Number.NEGATIVE_INFINITY;
    const term = -(1 + 1 / xi) * Math.log(y) - y ** (-1 / xi);
    if (!Number.isFinite(term)) return Number.NEGATIVE_INFINITY;
    total += term;
  }
  return total;
}

function negLogLik(data: readonly number[], mu: number, logSigma: number, xi: number): number {
  const sigma = Math.exp(logSigma);
  const ll = gevLogLikelihood(data, mu, sigma, xi);
  return Number.isFinite(ll) ? -ll : 1e12;
}

function nelderMead(
  start: number[],
  score: (point: number[]) => number,
  steps: number[],
): number[] {
  const n = start.length;
  const simplex: number[][] = [start.slice()];
  for (let i = 0; i < n; i += 1) {
    const vertex = start.slice();
    const current = vertex[i] ?? 0;
    const step = steps[i] ?? 0.1;
    vertex[i] = current + (step === 0 ? 0.1 : step);
    simplex.push(vertex);
  }
  const values = simplex.map((vertex) => score(vertex));
  const alpha = 1;
  const gamma = 2;
  const rho = 0.5;
  const shrink = 0.5;
  const at = (index: number) => {
    const vertex = simplex[index];
    const value = values[index];
    if (!vertex || value == null) throw new Error("GEV simplex collapsed");
    return { vertex, value };
  };
  for (let iter = 0; iter < 400; iter += 1) {
    const order = values
      .map((_, index) => index)
      .sort((a, b) => (values[a] ?? 0) - (values[b] ?? 0));
    const nextSimplex: number[][] = [];
    const nextValues: number[] = [];
    for (const index of order) {
      const vertex = simplex[index];
      const value = values[index];
      if (!vertex || value == null) throw new Error("GEV simplex collapsed");
      nextSimplex.push(vertex);
      nextValues.push(value);
    }
    simplex.splice(0, simplex.length, ...nextSimplex);
    values.splice(0, values.length, ...nextValues);
    const best = at(0);
    const worst = at(n);
    if (Math.abs(best.value - worst.value) < 1e-12) return best.vertex.slice();
    const centroid = Array.from({ length: n }, () => 0);
    for (let i = 0; i < n; i += 1) {
      const vertex = at(i).vertex;
      for (let j = 0; j < n; j += 1) centroid[j] = (centroid[j] ?? 0) + (vertex[j] ?? 0);
    }
    for (let j = 0; j < n; j += 1) centroid[j] = (centroid[j] ?? 0) / n;
    const reflected = centroid.map((c, j) => c + alpha * (c - (worst.vertex[j] ?? 0)));
    const reflectedScore = score(reflected);
    if (reflectedScore < best.value) {
      const expanded = centroid.map((c, j) => c + gamma * ((reflected[j] ?? c) - c));
      const expandedScore = score(expanded);
      simplex[n] = expandedScore < reflectedScore ? expanded : reflected;
      values[n] = Math.min(expandedScore, reflectedScore);
      continue;
    }
    const secondWorst = at(n - 1).value;
    if (reflectedScore < secondWorst) {
      simplex[n] = reflected;
      values[n] = reflectedScore;
      continue;
    }
    const contracted = centroid.map((c, j) => c + rho * ((worst.vertex[j] ?? 0) - c));
    const contractedScore = score(contracted);
    if (contractedScore < worst.value) {
      simplex[n] = contracted;
      values[n] = contractedScore;
      continue;
    }
    const origin = best.vertex;
    for (let i = 1; i <= n; i += 1) {
      const vertex = at(i).vertex.map(
        (coordinate, j) => (origin[j] ?? 0) + shrink * (coordinate - (origin[j] ?? 0)),
      );
      simplex[i] = vertex;
      values[i] = score(vertex);
    }
  }
  const bestIndex = values.reduce(
    (best, value, index) => (value < (values[best] ?? Infinity) ? index : best),
    0,
  );
  return (simplex[bestIndex] ?? start).slice();
}

function finiteMaxima(values: readonly number[]): number[] {
  return values.filter((value) => Number.isFinite(value));
}

function failedFit(code: "SERIES_TOO_SHORT" | "FIT_FAILED", n: number): GevFit {
  if (code === "SERIES_TOO_SHORT") {
    return {
      ok: false,
      code,
      shape: null,
      mu: null,
      sigma: null,
      xi: null,
      n,
      nll: null,
      returnLevels: null,
      messageEn: "series too short",
      messageFr: "série trop courte",
    };
  }
  return {
    ok: false,
    code,
    shape: null,
    mu: null,
    sigma: null,
    xi: null,
    n,
    nll: null,
    returnLevels: null,
    messageEn: "GEV fit failed",
    messageFr: "échec de l’ajustement GEV",
  };
}

export function fitGevMle(
  annualMaxima: readonly number[],
  options: { shape?: "gev" | "gumbel"; returnPeriods?: readonly number[] } = {},
): GevFit {
  const data = finiteMaxima(annualMaxima);
  if (data.length < MIN_GEV_YEARS) return failedFit("SERIES_TOO_SHORT", data.length);
  const shape = options.shape ?? "gev";
  const periods = (options.returnPeriods ?? DEFAULT_RETURN_PERIODS).filter((period) => period > 1);
  if (!periods.length) return failedFit("FIT_FAILED", data.length);
  const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
  const variance = data.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (data.length - 1);
  const sigma0 = (Math.sqrt(variance) * Math.sqrt(6)) / Math.PI;
  if (!(sigma0 > 0)) return failedFit("FIT_FAILED", data.length);
  const score =
    shape === "gumbel"
      ? (point: number[]) => negLogLik(data, point[0] ?? 0, point[1] ?? 0, 0)
      : (point: number[]) => negLogLik(data, point[0] ?? 0, point[1] ?? 0, point[2] ?? 0);
  const start = shape === "gumbel" ? [mean, Math.log(sigma0)] : [mean, Math.log(sigma0), 0];
  const steps = shape === "gumbel" ? [sigma0, 0.25] : [sigma0, 0.25, 0.1];
  const fitted = nelderMead(start, score, steps);
  const mu = fitted[0] ?? Number.NaN;
  const sigma = Math.exp(fitted[1] ?? Number.NaN);
  const xi = shape === "gumbel" ? 0 : (fitted[2] ?? Number.NaN);
  const nll = negLogLik(data, mu, Math.log(sigma), xi);
  if (!Number.isFinite(mu) || !(sigma > 0) || !Number.isFinite(xi) || !(nll < 1e11))
    return failedFit("FIT_FAILED", data.length);
  let returnLevels: GevReturnLevel[];
  try {
    returnLevels = periods.map((periodYears) => ({
      periodYears,
      levelM: gevReturnLevel(mu, sigma, xi, periodYears),
    }));
  } catch {
    return failedFit("FIT_FAILED", data.length);
  }
  if (returnLevels.some((level) => !Number.isFinite(level.levelM)))
    return failedFit("FIT_FAILED", data.length);
  return {
    ok: true,
    code: "OK",
    shape,
    mu,
    sigma,
    xi,
    n: data.length,
    nll,
    returnLevels,
    messageEn: null,
    messageFr: null,
  };
}

function trendProvenance(reason: string | null): { en: string; fr: string } {
  if (reason === "converted_inches_per_decade") {
    return {
      en: "NOAA CO-OPS trend in inches/decade converted to mm/yr with factor 2.54 (25.4 mm per inch, divided by 10 years).",
      fr: "Tendance NOAA CO-OPS en inches/decade convertie en mm/an avec le facteur 2,54 (25,4 mm par inch, divisé par 10 ans).",
    };
  }
  if (reason) return { en: reason, fr: reason };
  return {
    en: "NOAA CO-OPS sea-level trend in millimeters per year.",
    fr: "Tendance du niveau marin NOAA CO-OPS en millimètres par an.",
  };
}

function absent(
  factId: string,
  labelEn: string,
  labelFr: string,
  provenanceEn: string,
  provenanceFr: string,
  source: M1Fact["source"],
  unit: string | null = null,
): M1Fact {
  return fact({
    moduleId: "m1",
    factId,
    labelEn,
    labelFr,
    value: null,
    unit,
    tag: "absent",
    provenanceEn,
    provenanceFr,
    uncertainty: null,
    source,
  });
}

function present(
  factId: string,
  labelEn: string,
  labelFr: string,
  value: number | string,
  unit: string | null,
  tag: "measured" | "derived",
  provenanceEn: string,
  provenanceFr: string,
  source: M1Fact["source"],
  uncertainty: number | null = null,
): M1Fact {
  return fact({
    moduleId: "m1",
    factId,
    labelEn,
    labelFr,
    value,
    unit,
    tag,
    provenanceEn,
    provenanceFr,
    uncertainty,
    source,
  });
}

export function buildM1Facts(input: BuildM1Input): M1Fact[] {
  const facts: M1Fact[] = [];
  const coops = input.coops;
  if (!coops || !coops.station) {
    facts.push(
      absent(
        "m1:station",
        "CO-OPS tide station",
        "Station marégraphique CO-OPS",
        coops?.stationReason ?? "NOAA CO-OPS station is unavailable for this place.",
        coops?.stationReason ?? "Station NOAA CO-OPS indisponible pour ce lieu.",
        COOPS_SOURCE,
      ),
    );
  } else {
    facts.push(
      present(
        "m1:station",
        "CO-OPS tide station",
        "Station marégraphique CO-OPS",
        coops.station.id,
        null,
        "measured",
        `Nearest NOAA CO-OPS water-level station within the server search, ${coops.station.distanceKm.toFixed(1)} km from the 0.1° cell (${coops.station.name}).`,
        `Station de niveau d’eau NOAA CO-OPS la plus proche dans la recherche du serveur, à ${coops.station.distanceKm.toFixed(1)} km de la cellule de 0,1° (${coops.station.name}).`,
        COOPS_SOURCE,
      ),
    );
    facts.push(
      present(
        "m1:station-distance",
        "Distance to CO-OPS station",
        "Distance à la station CO-OPS",
        coops.station.distanceKm,
        "km",
        "derived",
        "Haversine distance from the 0.1° query cell to the server-chosen station.",
        "Distance de grand cercle entre la cellule de requête à 0,1° et la station choisie par le serveur.",
        COOPS_SOURCE,
      ),
    );
  }

  if (coops?.waterLevelM != null) {
    facts.push(
      present(
        "m1:water-level",
        "Observed water level",
        "Niveau d’eau observé",
        coops.waterLevelM,
        "m",
        "measured",
        "Latest NOAA CO-OPS water_level sample on MLLW, after sentinel removal. Datum: MLLW.",
        "Dernier échantillon water_level NOAA CO-OPS sur le zéro MLLW, après retrait des sentinelles. Référence : MLLW.",
        COOPS_SOURCE,
      ),
    );
  } else {
    facts.push(
      absent(
        "m1:water-level",
        "Observed water level",
        "Niveau d’eau observé",
        coops?.waterLevelReason ?? "Observed water level is unavailable.",
        coops?.waterLevelReason ?? "Niveau d’eau observé indisponible.",
        COOPS_SOURCE,
        "m",
      ),
    );
  }

  const datumReason = coops?.datumReason ?? "Tidal datums are unavailable.";
  for (const [id, en, fr, value] of [
    ["m1:mhhw", "Mean higher high water", "Pleine mer supérieure moyenne", coops?.mhhwM ?? null],
    ["m1:mllw", "Mean lower low water", "Basse mer inférieure moyenne", coops?.mllwM ?? null],
    ["m1:gt", "Great diurnal range", "Marnage diurne moyen", coops?.gtM ?? null],
  ] as const) {
    if (value == null) {
      facts.push(absent(id, en, fr, datumReason, datumReason, COOPS_SOURCE, "m"));
    } else {
      facts.push(
        present(
          id,
          en,
          fr,
          value,
          "m",
          "measured",
          "NOAA CO-OPS station datum on the published epoch, meters.",
          "Référence de la station NOAA CO-OPS pour l’époque publiée, en mètres.",
          COOPS_SOURCE,
        ),
      );
    }
  }

  const threshold = coops?.gtM != null ? minorHighTideFloodAboveMhhwM(coops.gtM) : null;
  if (threshold == null) {
    facts.push(
      absent(
        "m1:minor-htf-above-mhhw",
        "Minor high-tide flood threshold above MHHW",
        "Seuil de submersion de pleine mer mineure au-dessus de MHHW",
        "Great diurnal range is unavailable, so the Sweet et al. 2018 threshold is not computed.",
        "Le marnage diurne est indisponible : le seuil de Sweet et al. 2018 n’est pas calculé.",
        SWEET_2018,
        "m",
      ),
    );
  } else {
    facts.push(
      present(
        "m1:minor-htf-above-mhhw",
        "Minor high-tide flood threshold above MHHW",
        "Seuil de submersion de pleine mer mineure au-dessus de MHHW",
        threshold,
        "m",
        "derived",
        `${MINOR_HTF_FORMULA}. Sweet et al. 2018. Present-day offset above MHHW, not a flood-day count.`,
        `${MINOR_HTF_FORMULA}. Sweet et al. 2018. Décalage actuel au-dessus de MHHW, pas un nombre de jours de submersion.`,
        SWEET_2018,
      ),
    );
  }

  if (coops?.trendMmPerYr != null) {
    const trendText = trendProvenance(coops.trendReason);
    facts.push(
      present(
        "m1:sea-level-trend",
        "Relative sea-level trend",
        "Tendance du niveau marin relatif",
        coops.trendMmPerYr,
        "mm/yr",
        "derived",
        trendText.en,
        trendText.fr,
        COOPS_SOURCE,
        coops.trendUncertaintyMmPerYr,
      ),
    );
  } else {
    facts.push(
      absent(
        "m1:sea-level-trend",
        "Relative sea-level trend",
        "Tendance du niveau marin relatif",
        coops?.trendReason ?? "Sea-level trend is unavailable.",
        coops?.trendReason ?? "Tendance du niveau marin indisponible.",
        COOPS_SOURCE,
        "mm/yr",
      ),
    );
  }

  const vUp = input.gnss?.vUpMmPerYr ?? null;
  if (vUp == null) {
    facts.push(
      absent(
        "m1:gnss-v-up",
        "GNSS vertical land motion",
        "Mouvement vertical GNSS",
        "No GNSS vertical velocity is available for this place.",
        "Aucune vitesse verticale GNSS n’est disponible pour ce lieu.",
        GNSS_SOURCE,
        "mm/yr",
      ),
    );
  } else {
    facts.push(
      present(
        "m1:gnss-v-up",
        "GNSS vertical land motion",
        "Mouvement vertical GNSS",
        vUp,
        "mm/yr",
        "measured",
        "EarthScope GNSS Up component. Positive is upward. Formal uncertainty is white-noise only when a sigma is present.",
        "Composante Up du GNSS EarthScope. Positif vers le haut. L’incertitude formelle est un bruit blanc seulement lorsqu’un sigma est présent.",
        GNSS_SOURCE,
        input.gnss?.sigmaMmPerYr ?? null,
      ),
    );
  }

  const stationId = coops?.station?.id ?? null;
  for (const scenario of M1_SCENARIOS) {
    for (const year of M1_HORIZON_YEARS) {
      const slice = stationId ? ar6Slice(stationId, scenario, year) : null;
      const prefix = `m1:ar6:${scenario}:${year}`;
      if (!slice) {
        facts.push(
          absent(
            `${prefix}:median`,
            `AR6 ${scenario} ${year} median`,
            `Médiane AR6 ${scenario} ${year}`,
            "This CO-OPS station is not in the committed AR6 tide-gauge table. No projection is interpolated.",
            "Cette station CO-OPS n’est pas dans la table AR6 embarquée. Aucune projection n’est interpolée.",
            AR6_SOURCE,
            "m",
          ),
        );
      } else {
        facts.push(
          present(
            `${prefix}:median`,
            `AR6 ${scenario} ${year} median`,
            `Médiane AR6 ${scenario} ${year}`,
            slice.medianM,
            "m",
            "derived",
            "IPCC AR6 relative sea-level change versus 1995–2014, meters. 17th–83rd percentiles are separate facts.",
            "Variation relative du niveau de la mer GIEC AR6 par rapport à 1995–2014, en mètres. Les percentiles 17 et 83 sont des faits séparés.",
            AR6_SOURCE,
          ),
        );
        facts.push(
          present(
            `${prefix}:p17`,
            `AR6 ${scenario} ${year} 17th percentile`,
            `AR6 ${scenario} ${year}, 17e percentile`,
            slice.p17M,
            "m",
            "derived",
            "Published AR6 17th percentile, meters. Not a GNSS error bar.",
            "17e percentile AR6 publié, en mètres. Ce n’est pas une barre d’erreur GNSS.",
            AR6_SOURCE,
          ),
        );
        facts.push(
          present(
            `${prefix}:p83`,
            `AR6 ${scenario} ${year} 83rd percentile`,
            `AR6 ${scenario} ${year}, 83e percentile`,
            slice.p83M,
            "m",
            "derived",
            "Published AR6 83rd percentile, meters. Not a GNSS error bar.",
            "83e percentile AR6 publié, en mètres. Ce n’est pas une barre d’erreur GNSS.",
            AR6_SOURCE,
          ),
        );
      }
      const rslId = `m1:rsl:${scenario}:${year}`;
      const median = slice && vUp != null ? relativeSeaLevelM(slice.medianM, vUp, year) : null;
      if (median == null || !slice || vUp == null) {
        facts.push(
          absent(
            rslId,
            `Relative sea level ${scenario} ${year}`,
            `Niveau marin relatif ${scenario} ${year}`,
            vUp == null
              ? "Relative sea level needs both an AR6 value and a GNSS v_up. Neither is invented."
              : "Relative sea level needs an AR6 value at this station. None is invented.",
            vUp == null
              ? "Le niveau marin relatif exige une valeur AR6 et un v_up GNSS. Aucun des deux n’est inventé."
              : "Le niveau marin relatif exige une valeur AR6 à cette station. Aucune n’est inventée.",
            AR6_SOURCE,
            "m",
          ),
        );
      } else {
        const dt = year - AR6_BASELINE_CENTER_YEAR;
        facts.push(
          present(
            rslId,
            `Relative sea level ${scenario} ${year}`,
            `Niveau marin relatif ${scenario} ${year}`,
            median,
            "m",
            "derived",
            `${RSL_FORMULA}. dt = ${dt} years. AR6 17–83% is shifted by the same v_up term and reported separately. GNSS sigma is not added in quadrature.`,
            `${RSL_FORMULA}. dt = ${dt} ans. L’intervalle AR6 17–83 % est décalé du même terme v_up et publié à part. Le sigma GNSS n’est pas combiné en quadrature.`,
            AR6_SOURCE,
          ),
        );
        const p17 = relativeSeaLevelM(slice.p17M, vUp, year);
        const p83 = relativeSeaLevelM(slice.p83M, vUp, year);
        if (p17 != null) {
          facts.push(
            present(
              `${rslId}:p17`,
              `Relative sea level ${scenario} ${year} 17th percentile`,
              `Niveau marin relatif ${scenario} ${year}, 17e percentile`,
              p17,
              "m",
              "derived",
              "AR6 p17 shifted by −v_up × dt. Same units as the median.",
              "p17 AR6 décalé de −v_up × dt. Mêmes unités que la médiane.",
              AR6_SOURCE,
            ),
          );
        }
        if (p83 != null) {
          facts.push(
            present(
              `${rslId}:p83`,
              `Relative sea level ${scenario} ${year} 83rd percentile`,
              `Niveau marin relatif ${scenario} ${year}, 83e percentile`,
              p83,
              "m",
              "derived",
              "AR6 p83 shifted by −v_up × dt. Same units as the median.",
              "p83 AR6 décalé de −v_up × dt. Mêmes unités que la médiane.",
              AR6_SOURCE,
            ),
          );
        }
        const allowance = threshold != null ? threshold - median : null;
        if (allowance == null) {
          facts.push(
            absent(
              `m1:minor-htf-allowance:${scenario}:${year}`,
              `Minor-flood allowance ${scenario} ${year}`,
              `Marge avant seuil mineur ${scenario} ${year}`,
              "Allowance needs the Sweet threshold and a relative sea-level projection.",
              "La marge exige le seuil de Sweet et une projection de niveau marin relatif.",
              SWEET_2018,
              "m",
            ),
          );
        } else {
          facts.push(
            present(
              `m1:minor-htf-allowance:${scenario}:${year}`,
              `Minor-flood allowance ${scenario} ${year}`,
              `Marge avant seuil mineur ${scenario} ${year}`,
              allowance,
              "m",
              "derived",
              "Height of today’s minor threshold above present MHHW, minus RSL(t). Negative means the median projection reaches today’s minor threshold at typical high water. Not a flood-day count.",
              "Hauteur du seuil mineur actuel au-dessus du MHHW d’aujourd’hui, moins RSL(t). Une valeur négative signifie que la projection médiane atteint le seuil mineur actuel à la pleine mer typique. Pas un nombre de jours de submersion.",
              SWEET_2018,
            ),
          );
        }
      }
    }
  }

  const usgs = input.usgs;
  if (
    usgs?.available &&
    usgs.valueM != null &&
    usgs.unit === "m" &&
    (usgs.parameter === "62620" || usgs.parameter === "00065")
  ) {
    facts.push(
      present(
        "m1:usgs-water",
        usgs.parameter === "62620" ? "USGS tidal elevation" : "USGS gage height",
        usgs.parameter === "62620" ? "Élévation de marée USGS" : "Hauteur limnimétrique USGS",
        usgs.valueM,
        "m",
        "measured",
        `USGS Water parameter ${usgs.parameter}, converted to meters by the existing water module when the raw unit is feet.`,
        `Paramètre Eau USGS ${usgs.parameter}, converti en mètres par le module d’eau existant lorsque l’unité brute est le pied.`,
        USGS_SOURCE,
      ),
    );
  } else {
    facts.push(
      absent(
        "m1:usgs-water",
        "USGS water level",
        "Niveau d’eau USGS",
        usgs?.available
          ? "No numeric USGS tide or gage height in meters for this place."
          : "USGS Water is unavailable for this place.",
        usgs?.available
          ? "Aucune marée ou hauteur limnimétrique USGS numérique en mètres pour ce lieu."
          : "Eau USGS indisponible pour ce lieu.",
        USGS_SOURCE,
        "m",
      ),
    );
  }

  const flood = input.floodnet;
  const floodUnit = flood?.unit?.trim().toLowerCase() ?? "";
  const floodMeters = floodUnit === "m" || floodUnit === "meter" || floodUnit === "meters";
  if (flood?.covered && flood.depthM != null && floodMeters) {
    facts.push(
      present(
        "m1:floodnet-depth",
        "FloodNet depth",
        "Profondeur FloodNet",
        flood.depthM,
        "m",
        "measured",
        "FloodNet / FieldKit depth at the server-allowlisted station. Used only inside FloodNet coverage.",
        "Profondeur FloodNet / FieldKit à la station autorisée par le serveur. Utilisée seulement dans la couverture FloodNet.",
        FLOOD_SOURCE,
      ),
    );
  } else {
    facts.push(
      absent(
        "m1:floodnet-depth",
        "FloodNet depth",
        "Profondeur FloodNet",
        !flood?.covered
          ? "Outside FloodNet coverage. No depth is copied from another city."
          : "FloodNet has no depth in meters for this place.",
        !flood?.covered
          ? "Hors couverture FloodNet. Aucune profondeur n’est recopiée depuis une autre ville."
          : "FloodNet n’a pas de profondeur en mètres pour ce lieu.",
        FLOOD_SOURCE,
        "m",
      ),
    );
  }

  const gev = input.gev;
  if (gev?.ok) {
    for (const level of gev.returnLevels) {
      facts.push(
        present(
          `m1:gev:${level.periodYears}`,
          `GEV ${level.periodYears}-year return level`,
          `Niveau de retour GEV ${level.periodYears} ans`,
          level.levelM,
          "m",
          "derived",
          `GEV maximum likelihood (${gev.shape}), ${gev.n} annual maxima in meters. Point estimate only; no profile-likelihood interval is claimed.`,
          `Maximum de vraisemblance GEV (${gev.shape}), ${gev.n} maxima annuels en mètres. Estimation ponctuelle seulement ; aucun intervalle de vraisemblance profilée n’est annoncé.`,
          { id: "gev-mle", labelEn: "GEV MLE", labelFr: "EMV GEV" },
        ),
      );
    }
  } else if (gev && !gev.ok) {
    facts.push(
      absent(
        "m1:gev",
        "GEV return level",
        "Niveau de retour GEV",
        gev.messageEn,
        gev.messageFr,
        { id: "gev-mle", labelEn: "GEV MLE", labelFr: "EMV GEV" },
        "m",
      ),
    );
  } else {
    facts.push(
      absent(
        "m1:gev",
        "GEV return level",
        "Niveau de retour GEV",
        "Annual maxima are not in the NOAA CO-OPS bundle. No return level is computed.",
        "Les maxima annuels ne sont pas dans le flux NOAA CO-OPS. Aucun niveau de retour n’est calculé.",
        { id: "gev-mle", labelEn: "GEV MLE", labelFr: "EMV GEV" },
        "m",
      ),
    );
  }
  return facts;
}

function matlabNumber(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "NaN";
  const text = Number(value.toPrecision(12)).toString();
  return text === "-0" ? "0" : text;
}

function matlabString(value: string): string {
  const clean = value
    .replace(/[^\p{L}\p{N} .,'’():/+_-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return `'${clean.replace(/'/g, "''")}'`;
}

export interface CompoundFloodMatlabInput {
  placeName: string;
  generatedAt: string;
  annualMaximaM: readonly number[];
  gtM: number | null;
  vUpMmPerYr: number | null;
  projections: readonly {
    scenario: string;
    year: number;
    medianM: number;
    p17M: number;
    p83M: number;
  }[];
}

/** Standalone MATLAB script. fminsearch is core MATLAB; no toolbox and no network. */
export function buildCompoundFloodMatlab(input: CompoundFloodMatlabInput): string {
  const maxima = input.annualMaximaM.filter((value) => Number.isFinite(value));
  const rows = maxima.map((value) => matlabNumber(value)).join(", ");
  const projectionRows = input.projections.map(
    (row) =>
      `    ${matlabString(row.scenario)}, ${String(row.year)}, ${matlabNumber(row.medianM)}, ${matlabNumber(row.p17M)}, ${matlabNumber(row.p83M)}`,
  );
  return [
    "function compound_flood()",
    "% Blue Intelligence — compound coastal flooding (M1)",
    `% Generated: ${input.generatedAt}`,
    `% Place: ${matlabString(input.placeName)}`,
    "% Not for navigation.",
    "% Ne pas utiliser pour la navigation.",
    "% GEV maximum likelihood uses fminsearch only. No Statistics Toolbox, no network.",
    "% Annual maxima, GT, AR6 and v_up are embedded from the ledger. NaN means absent.",
    "% RSL(t) [m] = AR6(t) [m] - (v_up [mm/yr] / 1000) * (t - 2005).",
    "% Minor high-tide flood threshold above MHHW [m] = 0.04 * GT + 0.50 (Sweet et al. 2018).",
    "% ETOPO is not used.",
    "",
    `annualMaxima = [${rows}];`,
    `gtM = ${matlabNumber(input.gtM)};`,
    `vUpMmPerYr = ${matlabNumber(input.vUpMmPerYr)};`,
    "baselineYear = 2005;",
    "if isfinite(gtM) && gtM >= 0",
    "    minorAboveMhhwM = 0.04 * gtM + 0.50;",
    "else",
    "    minorAboveMhhwM = NaN;",
    "end",
    "fprintf('Minor threshold above MHHW (m): %g\\n', minorAboveMhhwM);",
    projectionRows.length ? "ar6 = {" : "ar6 = cell(0, 5);",
    projectionRows.length ? projectionRows.join(";\n") : "",
    projectionRows.length ? "};" : "",
    "if numel(annualMaxima) < 30",
    "    fprintf('series too short\\n');",
    "    fprintf('série trop courte\\n');",
    "    returnLevels = [];",
    "else",
    "    mu0 = mean(annualMaxima);",
    "    sigma0 = std(annualMaxima) * sqrt(6) / pi;",
    "    theta = fminsearch(@(t) gevNll(t, annualMaxima), [mu0, log(max(sigma0, 1e-6)), 0]);",
    "    mu = theta(1);",
    "    sigma = exp(theta(2));",
    "    xi = theta(3);",
    "    periods = [10, 50, 100];",
    "    returnLevels = zeros(size(periods));",
    "    for k = 1:numel(periods)",
    "        returnLevels(k) = gevReturn(mu, sigma, xi, periods(k));",
    "    end",
    "end",
    "if isfinite(vUpMmPerYr) && size(ar6, 1) > 0",
    "    for k = 1:size(ar6, 1)",
    "        year = ar6{k, 2};",
    "        medianM = ar6{k, 3};",
    "        rsl = medianM - (vUpMmPerYr / 1000) * (year - baselineYear);",
    "        fprintf('RSL %s %g median (m): %g\\n', ar6{k, 1}, year, rsl);",
    "    end",
    "else",
    "    fprintf('RSL absent\\n');",
    "end",
    "fprintf('Not for navigation.\\n');",
    "end",
    "",
    "function nll = gevNll(theta, z)",
    "mu = theta(1);",
    "sigma = exp(theta(2));",
    "xi = theta(3);",
    "n = numel(z);",
    "if ~(sigma > 0)",
    "    nll = 1e12;",
    "    return;",
    "end",
    "if abs(xi) < 1e-8",
    "    t = (z - mu) ./ sigma;",
    "    nll = n * log(sigma) + sum(t) + sum(exp(-t));",
    "    return;",
    "end",
    "y = 1 + xi .* (z - mu) ./ sigma;",
    "if any(y <= 0)",
    "    nll = 1e12;",
    "    return;",
    "end",
    "nll = n * log(sigma) + (1 + 1 / xi) * sum(log(y)) + sum(y .^ (-1 / xi));",
    "end",
    "",
    "function z = gevReturn(mu, sigma, xi, period)",
    "if abs(xi) < 1e-8",
    "    z = mu - sigma * log(-log(1 - 1 / period));",
    "    return;",
    "end",
    "yp = -log(1 - 1 / period);",
    "z = mu - (sigma / xi) * (1 - yp ^ (-xi));",
    "end",
    "",
  ].join("\n");
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildCompoundFloodCsv(entries: readonly M1Fact[]): string {
  const header = [
    "fact_id",
    "tag",
    "value",
    "unit",
    "uncertainty",
    "provenance_en",
    "provenance_fr",
  ];
  const lines = [header.join(",")];
  for (const entry of entries) {
    lines.push(
      [
        entry.factId,
        entry.tag,
        entry.value == null ? "" : String(entry.value),
        entry.unit ?? "",
        entry.uncertainty == null ? "" : String(entry.uncertainty),
        entry.provenanceEn,
        entry.provenanceFr,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export interface CoopsClientBundle {
  sampled: { lat: number; lon: number };
  requested: { lat: number; lon: number };
  station: CoopsStationRef | null;
  stationReason: string | null;
  waterLevel: { timeUtc: string | null; valueM: number | null; valueReason: string | null } | null;
  datums: {
    mhhwM: number | null;
    mllwM: number | null;
    gtM: number | null;
    units: string | null;
    reason: string | null;
  } | null;
  trend: {
    mmPerYr: number | null;
    uncertaintyMmPerYr: number | null;
    unitsRaw: string | null;
    reason: string | null;
  } | null;
  predictions: {
    timeUtc: string | null;
    heightM: number | null;
    heightReason: string | null;
    kind: "H" | "L" | null;
  }[];
}

function point(value: unknown): { lat: number; lon: number } | null {
  const row = record(value);
  const lat = finite(row?.["lat"]);
  const lon = finite(row?.["lon"]);
  if (lat == null || lon == null) return null;
  return { lat, lon };
}

/** Reads the same-origin CO-OPS bundle. Missing pieces stay null; nothing is filled in. */
export function readCoopsBundle(body: unknown): CoopsClientBundle | null {
  const root = record(body);
  if (!root || root["error"]) return null;
  const sampled = point(root["sampled"]);
  const requested = point(root["requested"]);
  if (!sampled || !requested) return null;
  const stationRow = record(root["station"]);
  const stationId = stationRow?.["id"];
  const stationLat = finite(stationRow?.["lat"]);
  const stationLon = finite(stationRow?.["lon"]);
  const distanceKm = finite(stationRow?.["distanceKm"]);
  const station =
    typeof stationId === "string" && stationLat != null && stationLon != null && distanceKm != null
      ? {
          id: stationId,
          name: typeof stationRow?.["name"] === "string" ? stationRow["name"] : stationId,
          lat: stationLat,
          lon: stationLon,
          distanceKm,
        }
      : null;
  const water = record(root["waterLevel"]);
  const datums = record(root["datums"]);
  const trend = record(root["trend"]);
  const predictions = Array.isArray(root["predictions"])
    ? root["predictions"].flatMap((item) => {
        const row = record(item);
        if (!row) return [];
        const kind = row["kind"];
        const tideKind: "H" | "L" | null = kind === "H" || kind === "L" ? kind : null;
        return [
          {
            timeUtc: typeof row["timeUtc"] === "string" ? row["timeUtc"] : null,
            heightM: finite(row["heightM"]),
            heightReason: typeof row["heightReason"] === "string" ? row["heightReason"] : null,
            kind: tideKind,
          },
        ];
      })
    : [];
  return {
    sampled,
    requested,
    station,
    stationReason: typeof root["stationReason"] === "string" ? root["stationReason"] : null,
    waterLevel: water
      ? {
          timeUtc: typeof water["timeUtc"] === "string" ? water["timeUtc"] : null,
          valueM: finite(water["valueM"]),
          valueReason: typeof water["valueReason"] === "string" ? water["valueReason"] : null,
        }
      : null,
    datums: datums
      ? {
          mhhwM: finite(datums["mhhwM"]),
          mllwM: finite(datums["mllwM"]),
          gtM: finite(datums["gtM"]),
          units: typeof datums["units"] === "string" ? datums["units"] : null,
          reason: typeof datums["reason"] === "string" ? datums["reason"] : null,
        }
      : null,
    trend: trend
      ? {
          mmPerYr: finite(trend["mmPerYr"]),
          uncertaintyMmPerYr: finite(trend["uncertaintyMmPerYr"]),
          unitsRaw: typeof trend["unitsRaw"] === "string" ? trend["unitsRaw"] : null,
          reason: typeof trend["reason"] === "string" ? trend["reason"] : null,
        }
      : null,
    predictions,
  };
}

export function m1InputFromBundle(bundle: CoopsClientBundle | null): M1CoopsInput | null {
  if (!bundle) return null;
  return {
    station: bundle.station,
    stationReason: bundle.stationReason,
    waterLevelM: bundle.waterLevel?.valueM ?? null,
    waterLevelReason:
      bundle.waterLevel?.valueReason ?? (bundle.waterLevel ? null : "water_level_absent"),
    mhhwM: bundle.datums?.mhhwM ?? null,
    mllwM: bundle.datums?.mllwM ?? null,
    gtM: bundle.datums?.gtM ?? null,
    datumReason: bundle.datums?.reason ?? (bundle.datums ? null : "datums_absent"),
    trendMmPerYr: bundle.trend?.mmPerYr ?? null,
    trendUncertaintyMmPerYr: bundle.trend?.uncertaintyMmPerYr ?? null,
    trendReason: bundle.trend?.reason ?? (bundle.trend ? null : "trend_absent"),
  };
}
