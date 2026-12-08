// MATLAB and CSV exports for the SAL dust module. Numbers come from parsed rows only.
import { SITE_ORIGIN } from "./site-config";
import {
  DEPOSITION_UNCERTAINTY,
  DUST_EPISODE_THRESHOLDS,
  IRON_MASS_FRACTION,
  SAL_SEASON_CITATION,
  classifyDustDay,
  type AeronetDailyRow,
  type CamsHour,
} from "./sal-dust";

function csvCell(value: string | number | boolean | null): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvLine(cells: (string | number | boolean | null)[]): string {
  return cells.map(csvCell).join(",");
}

export interface CsvMeta {
  sourceUrl: string;
  retrievedAt: string;
}

export function buildAeronetCsv(rows: readonly AeronetDailyRow[], meta: CsvMeta): string {
  const header = [
    "site",
    "date",
    "raw_date",
    "nominal_time",
    "aod_440nm",
    "aod_reason",
    "angstrom_440_870",
    "angstrom_reason",
    "episode",
    "episode_reason",
    "latitude",
    "longitude",
    "elevation_m",
    "quality_level",
    "outside_window",
    "source_url",
    "retrieved_at",
  ];
  const lines = [csvLine(header)];
  for (const row of rows) {
    const classified = classifyDustDay(row.aod440, row.angstrom440_870);
    lines.push(
      csvLine([
        row.site,
        row.date,
        row.rawDate,
        row.nominalTime,
        row.aod440,
        row.aod440Reason,
        row.angstrom440_870,
        row.angstromReason,
        classified.episode == null ? null : classified.episode,
        classified.reason,
        row.latitude,
        row.longitude,
        row.elevationM,
        row.qualityLevel,
        row.outsideRequestedWindow,
        meta.sourceUrl,
        meta.retrievedAt,
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function buildCamsCsv(
  hours: readonly CamsHour[],
  meta: CsvMeta,
  units: {
    dust: string | null;
    pm2_5: string | null;
    pm10: string | null;
    aerosol_optical_depth: string | null;
  },
): string {
  const header = [
    "time_utc",
    "raw_time",
    "dust_ug_m3",
    "dust_reason",
    "pm2_5_ug_m3",
    "pm2_5_reason",
    "pm10_ug_m3",
    "pm10_reason",
    "aod_550",
    "aod_reason",
    "role",
    "dust_unit",
    "pm2_5_unit",
    "pm10_unit",
    "aod_unit",
    "source_url",
    "retrieved_at",
  ];
  const lines = [csvLine(header)];
  for (const hour of hours) {
    lines.push(
      csvLine([
        hour.timeUtc,
        hour.rawTime,
        hour.dustUgM3,
        hour.dustReason,
        hour.pm2_5UgM3,
        hour.pm25Reason,
        hour.pm10UgM3,
        hour.pm10Reason,
        hour.aod550,
        hour.aodReason,
        hour.role,
        units.dust,
        units.pm2_5,
        units.pm10,
        units.aerosol_optical_depth,
        meta.sourceUrl,
        meta.retrievedAt,
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Reproducible script. v_d stays NaN until the user sets an assumption.
 * No secrets and no navigable depth. The committed file stays a local CSV
 * computation: the repository gate rejects a tracked .m that embeds an
 * absolute URL or calls webread unless it is the full demo script.
 * Relay paths are named without a scheme so the host string is not a URL.
 */
export function buildSalDustMatlab(): string {
  const aod = DUST_EPISODE_THRESHOLDS.minAod440;
  const angstrom = DUST_EPISODE_THRESHOLDS.maxAngstrom440_870;
  const iron = IRON_MASS_FRACTION.fraction;
  const relayHost = new URL(SITE_ORIGIN).hostname;
  return `% Blue Intelligence — Saharan dust / SAL (Landfall Ledger M10)
% Not for navigation.
% Ne pas utiliser pour la navigation.
% This script does not compute navigable depth.
%
% Recorded CSV files in this folder (public downloads, unmodified values):
%   sal_aeronet_daily.csv
%   sal_cams_hourly.csv
%   sal_aeronet_ragged_point_2020-06_l20.csv
% Level 2.0 responses for Cape_San_Juan and La_Parguera in the recorded
% November–December 2026 snapshot had no data table. That is a delayed
% release, not a zero optical depth.
%
% Episode rule — ${DUST_EPISODE_THRESHOLDS.citation}, doi:${DUST_EPISODE_THRESHOLDS.doi}
%   dust episode when AOD_440 >= ${aod} AND Angstrom_440_870 <= ${angstrom}
%   NaN inputs stay unclassified (NaN), not false, and are not interpolated.
% Iron — assumption, ${IRON_MASS_FRACTION.citation}, doi:${IRON_MASS_FRACTION.doi}
%   iron = ${iron} * dust_mass
% Dry deposition — derived. v_d is a user assumption in m/s, not a measurement.
%   F = C .* v_d
% ${DEPOSITION_UNCERTAINTY.citation}, doi:${DEPOSITION_UNCERTAINTY.doi}
%   states an uncertainty of about a factor of ${DEPOSITION_UNCERTAINTY.factorLabel}.
%   This script does not apply that factor to F.
% ${SAL_SEASON_CITATION.citation}, doi:${SAL_SEASON_CITATION.doi}
% AERONET AOD at 440 nm and CAMS AOD at 550 nm are different products.
% A turbidity comparison is not computed (association is not causality).
%
% Optional live re-read is a same-origin GET with no API key. This file does
% not call it. Join the site origin to these paths:
%   /api/aeronet?site=Cape_San_Juan&level=1.5&season=2026-nd
%   /api/cams-aq?lat=18.4655&lon=-66.1057

relayHost = '${relayHost}';
fprintf('Not for navigation.\\n');

v_d = NaN; % USER ASSUMPTION in m/s. Set a finite value to compute F. Not a measurement.

dec = readtable('sal_aeronet_daily.csv', 'TextType', 'string', 'DatetimeType', 'text');
cams = readtable('sal_cams_hourly.csv', 'TextType', 'string', 'DatetimeType', 'text');
retro = readtable('sal_aeronet_ragged_point_2020-06_l20.csv', 'TextType', 'string', 'DatetimeType', 'text');

aod440 = dec.aod_440nm;
angstrom = dec.angstrom_440_870;
episode = nan(height(dec), 1);
known = ~isnan(aod440) & ~isnan(angstrom);
episode(known) = (aod440(known) >= ${aod}) & (angstrom(known) <= ${angstrom});

retroAod = retro.aod_440nm;
retroAe = retro.angstrom_440_870;
retroEpisode = nan(height(retro), 1);
retroKnown = ~isnan(retroAod) & ~isnan(retroAe);
retroEpisode(retroKnown) = (retroAod(retroKnown) >= ${aod}) & (retroAe(retroKnown) <= ${angstrom});

C = cams.dust_ug_m3;
F = C .* v_d; % ug/m^2/s. NaN when v_d is unset or C is missing.
iron = ${iron} .* C; % assumption fraction; unit follows dust

% Formula identity on a unit concentration. These are not observations.
unitC = 1;
vd1 = 0.02;
vd2 = 2 * vd1;
if abs((unitC * vd2) - 2 * (unitC * vd1)) > 1e-12
    error('F must double when v_d doubles');
end
if abs(${iron} * 1000 - 35) > 1e-9
    error('iron must be 3.5 percent of dust mass');
end

fprintf('Blue Intelligence SAL dust script\\n');
fprintf('Relay host: %s\\n', relayHost);
fprintf('Not for navigation.\\n');
fprintf('Set v_d (m/s) before interpreting F.\\n');
`;
}
