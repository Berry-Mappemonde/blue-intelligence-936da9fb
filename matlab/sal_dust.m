% Blue Intelligence — Saharan dust / SAL (Landfall Ledger M10)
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
% Episode rule — Kim et al. (2011), Atmos. Chem. Phys. 11, 10733–10741, doi:10.5194/acp-11-10733-2011
%   dust episode when AOD_440 >= 0.4 AND Angstrom_440_870 <= 0.2
%   NaN inputs stay unclassified (NaN), not false, and are not interpolated.
% Iron — assumption, Duce & Tindale (1991), Limnol. Oceanogr. 36(8), 1715–1726, doi:10.4319/lo.1991.36.8.1715
%   iron = 0.035 * dust_mass
% Dry deposition — derived. v_d is a user assumption in m/s, not a measurement.
%   F = C .* v_d
% Jickells et al. (2005), Science 308, 67–71, doi:10.1126/science.1105959
%   states an uncertainty of about a factor of ~10.
%   This script does not apply that factor to F.
% Prospero & Mayol-Bracero (2013), Bull. Amer. Meteor. Soc. 94, 1329–1337, doi:10.1175/BAMS-D-12-00142.1
% AERONET AOD at 440 nm and CAMS AOD at 550 nm are different products.
% A turbidity comparison is not computed (association is not causality).
%
% Optional live re-read is a same-origin GET with no API key. This file does
% not call it. Join the site origin to these paths:
%   /api/aeronet?site=Cape_San_Juan&level=1.5&season=2026-nd
%   /api/cams-aq?lat=18.4655&lon=-66.1057

relayHost = 'lovable.blueintelligence.online';
fprintf('Not for navigation.\n');

v_d = NaN; % USER ASSUMPTION in m/s. Set a finite value to compute F. Not a measurement.

dec = readtable('sal_aeronet_daily.csv', 'TextType', 'string', 'DatetimeType', 'text');
cams = readtable('sal_cams_hourly.csv', 'TextType', 'string', 'DatetimeType', 'text');
retro = readtable('sal_aeronet_ragged_point_2020-06_l20.csv', 'TextType', 'string', 'DatetimeType', 'text');

aod440 = dec.aod_440nm;
angstrom = dec.angstrom_440_870;
episode = nan(height(dec), 1);
known = ~isnan(aod440) & ~isnan(angstrom);
episode(known) = (aod440(known) >= 0.4) & (angstrom(known) <= 0.2);

retroAod = retro.aod_440nm;
retroAe = retro.angstrom_440_870;
retroEpisode = nan(height(retro), 1);
retroKnown = ~isnan(retroAod) & ~isnan(retroAe);
retroEpisode(retroKnown) = (retroAod(retroKnown) >= 0.4) & (retroAe(retroKnown) <= 0.2);

C = cams.dust_ug_m3;
F = C .* v_d; % ug/m^2/s. NaN when v_d is unset or C is missing.
iron = 0.035 .* C; % assumption fraction; unit follows dust

% Formula identity on a unit concentration. These are not observations.
unitC = 1;
vd1 = 0.02;
vd2 = 2 * vd1;
if abs((unitC * vd2) - 2 * (unitC * vd1)) > 1e-12
    error('F must double when v_d doubles');
end
if abs(0.035 * 1000 - 35) > 1e-9
    error('iron must be 3.5 percent of dust mass');
end

fprintf('Blue Intelligence SAL dust script\n');
fprintf('Relay host: %s\n', relayHost);
fprintf('Not for navigation.\n');
fprintf('Set v_d (m/s) before interpreting F.\n');
