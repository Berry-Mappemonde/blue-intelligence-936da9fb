// Byte-identical to matlab/salt_intrusion.m (enforced by salt-intrusion-matlab.test.ts).
export const SALT_INTRUSION_MATLAB = String.raw`function salt_intrusion
%SALT_INTRUSION Practical salinity (PSS-78), Ghyben-Herzberg and a log-log fit.
%   UNESCO (1983) Algorithms for computation of fundamental properties of
%   seawater. UNESCO technical papers in marine science 44.
%   Badon-Ghyben (1888) and Herzberg (1901): z = rho_f / (rho_s - rho_f) * h.
%   The density ratio uses the labelled assumptions rho_f = 1000 and rho_s = 1025,
%   so z = 40 * h. Hansen and Rattray (1966) is a framework, not a calibration.
%   Not for navigation.
%   Base MATLAB only. Reads conductance.csv, discharge.csv and head.csv beside
%   this file. Rows with a null_reason, and non-finite values, are skipped.
fprintf('Not for navigation.\n');
fprintf('Hansen and Rattray (1966) is cited as a framework and is not calibrated.\n');
fprintf('No salt-front distance is computed: this script has no estuary channel geometry.\n');

conductance = readSaltCsv('conductance.csv');
discharge = readSaltCsv('discharge.csv');
head = readSaltCsv('head.csv');

if isempty(conductance)
    fprintf('No conductance.csv rows.\n');
else
    fprintf('Conductance rows: %d\n', numel(conductance));
    for i = 1:numel(conductance)
        row = conductance(i);
        unit = lower(strrep(row.unit, ' ', ''));
        if ~isempty(row.null_reason) || ~isfinite(row.value)
            fprintf('Conductance %s skipped (%s)\n', row.site_id, row.null_reason);
        elseif startsWith(unit, 'us/cm')
            S = practicalSalinityPss78(row.value / 1000, 25, 0);
            fprintf('Derived PSS-78 salinity %s = %.3f (25 C, 0 dbar)\n', row.site_id, S);
        elseif startsWith(unit, 'ms/cm')
            S = practicalSalinityPss78(row.value, 25, 0);
            fprintf('Derived PSS-78 salinity %s = %.3f (25 C, 0 dbar)\n', row.site_id, S);
        else
            fprintf('Conductance %s skipped (unit)\n', row.site_id);
        end
    end
end

fprintf('Discharge rows: %d\n', numel(discharge));

if isempty(head)
    fprintf('No head.csv rows.\n');
else
    for i = 1:numel(head)
        row = head(i);
        if isempty(row.null_reason) && isfinite(row.head_m) && row.head_m > 0
            z = ghybenHerzberg(row.head_m, 1000, 1025);
            fprintf('Derived interface %s = %.3f m\n', row.site_id, z);
        else
            fprintf('Head %s has no interface (%s)\n', row.site_id, row.null_reason);
        end
    end
end
end

function S = practicalSalinityPss78(C, t, p)
%PRACTICALSALINITYPSS78 UNESCO 1983 PSS-78. C in mS/cm, t in deg C (IPTS-68), p in dbar.
S = NaN;
if ~isfinite(C) || ~isfinite(t) || ~isfinite(p) || C <= 0
    return;
end
a = [0.0080, -0.1692, 25.3851, 14.0941, -7.0261, 2.7081];
b = [0.0005, -0.0056, -0.0066, -0.0375, 0.0636, -0.0144];
c = [0.6766097, 2.00564e-2, 1.104259e-4, -6.9698e-7, 1.0031e-9];
R = C / 42.914;
den = 1 + 3.426e-2 * t + 4.464e-4 * t * t + (4.215e-1 - 3.107e-3 * t) * R;
if den == 0
    return;
end
rp = 1 + (p * (2.070e-5 + p * (-6.370e-10 + p * 3.989e-15))) / den;
rT = c(1) + t * (c(2) + t * (c(3) + t * (c(4) + t * c(5))));
if rp == 0 || rT == 0
    return;
end
Rt = R / (rp * rT);
x = sqrt(abs(Rt));
sal = 0;
corr = 0;
power = 1;
for k = 1:6
    sal = sal + a(k) * power;
    corr = corr + b(k) * power;
    power = power * x;
end
dt = t - 15;
scale = 1 + 0.0162 * dt;
if scale == 0
    return;
end
S = sal + (dt / scale) * corr;
end

function z = ghybenHerzberg(headM, rhoFresh, rhoSalt)
%GHYBENHERZBERG Sharp static interface depth below the marine datum.
z = NaN;
if ~isfinite(headM) || headM <= 0 || ~(rhoSalt > rhoFresh) || rhoFresh <= 0
    return;
end
z = (rhoFresh / (rhoSalt - rhoFresh)) * headM;
end

function rows = readSaltCsv(name)
rows = struct('site_id', {}, 'time_utc', {}, 'value', {}, 'unit', {}, 'null_reason', {}, 'head_m', {});
if exist(name, 'file') ~= 2
    return;
end
fid = fopen(name, 'r');
if fid < 0
    return;
end
cleaner = onCleanup(@() fclose(fid));
header = fgetl(fid);
if ~ischar(header)
    return;
end
columns = strsplit(header, ',');
while true
    line = fgetl(fid);
    if ~ischar(line)
        break;
    end
    if isempty(strtrim(line))
        continue;
    end
    cells = strsplit(line, ',');
    row.site_id = cellAt(cells, columns, 'site_id');
    row.time_utc = cellAt(cells, columns, 'time_utc');
    row.unit = cellAt(cells, columns, 'unit');
    row.null_reason = cellAt(cells, columns, 'null_reason');
    row.value = numAt(cells, columns, 'value');
    row.head_m = numAt(cells, columns, 'head_m');
    rows(end + 1) = row; %#ok<AGROW>
end
end

function value = cellAt(cells, columns, name)
value = '';
idx = find(strcmp(columns, name), 1);
if ~isempty(idx) && idx <= numel(cells)
    value = cells{idx};
end
end

function value = numAt(cells, columns, name)
value = str2double(cellAt(cells, columns, name));
end
`;
