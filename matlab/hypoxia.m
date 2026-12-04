function hypoxia(csvPath, salinityPpt, pressureAtm)
%HYPOXIA Coastal hypoxia export. Recomputes Benson and Krause (1984) saturation
%   and continuous durations from a DO / T / pH CSV.
%   hypoxia('hypoxia-do-t-ph.csv', salinityPpt, pressureAtm)
%   salinityPpt is a user input. pressureAtm defaults to the 1 atm assumption.
%   Does not declare a dead zone. Hypoxia risk at the sensor only.
%   Not for navigation.
if nargin < 1
    hypoxia_screen('', NaN, 1);
    return;
end
if nargin < 2
    salinityPpt = [];
end
if nargin < 3
    pressureAtm = [];
end
hypoxia_screen(csvPath, salinityPpt, pressureAtm);
end

function mgL = hypoxia_o2_saturation_mg_l(tempC, salinityPpt, pressureAtm)
%HYPOXIA_O2_SATURATION_MG_L Dissolved oxygen solubility in mg/L (derived).
%   Benson, B.B. and Krause, D. (1984) The concentration and isotopic
%   fractionation of oxygen dissolved in freshwater and seawater in
%   equilibrium with the atmosphere. Limnology and Oceanography 29(3):620-632.
%   Freshwater baseline also uses Benson and Krause (1980).
%   Practical coefficients are those adopted by USGS Office of Water Quality
%   Technical Memorandum 2011.03, equations 7-11.
%   Valid for 0-40 C, salinity 0-40, and 0.5-1.1 atm. Outside that range the
%   result is NaN and is not extrapolated.
%   At 20 C, salinity 0, and 1 atm the value is 9.092426 mg/L, which rounds
%   to 9.09 mg/L.
%   This is not a measurement. Salinity and pressure are caller inputs.
%   Does not declare a dead zone. Hypoxia risk at the sensor only.
%   Not for navigation.
if nargin < 3 || isempty(pressureAtm)
    pressureAtm = 1;
end
if ~isfinite(tempC) || ~isfinite(salinityPpt) || ~isfinite(pressureAtm) || tempC < 0 || tempC > 40 || salinityPpt < 0 || salinityPpt > 40 || pressureAtm < 0.5 || pressureAtm > 1.1
    mgL = NaN;
    return;
end
kelvin = tempC + 273.15;
lnFresh = -139.34411 + 1.575701e5 / kelvin - 6.642308e7 / kelvin^2 + 1.243800e10 / kelvin^3 - 8.621949e11 / kelvin^4 - salinityPpt * (0.017674 - 10.754 / kelvin + 2140.7 / kelvin^2);
baseline = exp(lnFresh);
vaporAtm = exp(11.8571 - 3840.70 / kelvin - 216961 / kelvin^2);
theta = 0.000975 - 1.426e-5 * tempC + 6.436e-8 * tempC^2;
pressureFactor = ((pressureAtm - vaporAtm) * (1 - theta * pressureAtm)) / ((1 - vaporAtm) * (1 - theta));
mgL = baseline * pressureFactor;
end

function hypoxia_self_check
%HYPOXIA_SELF_CHECK Fail if the 20 C, S=0, 1 atm reference is not 9.09 mg/L.
mgL = hypoxia_o2_saturation_mg_l(20, 0, 1);
if round(mgL, 2) ~= 9.09
    error('hypoxia:reference', 'Expected 9.09 mg/L at 20 C, salinity 0, 1 atm');
end
end

function summary = hypoxia_continuous_duration(timeMs, values, thresholdMgL)
%HYPOXIA_CONTINUOUS_DURATION Elapsed time below a dissolved-oxygen threshold.
%   timeMs and values are vectors of equal length. NaN values are missing
%   and break a run. Sentinels must already have been converted to NaN.
%   A gap longer than 2x the median positive spacing of successive finite
%   samples also ends a run. Duration is the elapsed hours from the first
%   sample of a run to the last. A single sample has duration 0.
if nargin < 3
    error('hypoxia:duration', 'timeMs, values, and thresholdMgL are required');
end
timeMs = timeMs(:);
values = values(:);
if numel(timeMs) ~= numel(values)
    error('hypoxia:duration', 'timeMs and values must have the same length');
end
keep = isfinite(timeMs);
timeMs = timeMs(keep);
values = values(keep);
[timeMs, order] = sort(timeMs);
values = values(order);
finiteTimes = timeMs(isfinite(values));
gaps = diff(finiteTimes);
gaps = gaps(gaps > 0);
if isempty(gaps)
    gapBreak = NaN;
    medianSpacing = NaN;
else
    medianSpacing = median(gaps);
    gapBreak = 2 * medianSpacing;
end
runs = zeros(0, 3);
open = false;
startMs = NaN;
endMs = NaN;
count = 0;
previous = NaN;
for k = 1:numel(timeMs)
    broken = isfinite(previous) && isfinite(gapBreak) && (timeMs(k) - previous) > gapBreak;
    below = isfinite(values(k)) && values(k) < thresholdMgL;
    if broken
        open = false;
    end
    if ~below
        open = false;
    elseif ~open
        open = true;
        startMs = timeMs(k);
        endMs = timeMs(k);
        count = 1;
        runs(end + 1, :) = [startMs, endMs, count]; %#ok<AGROW>
    else
        endMs = timeMs(k);
        count = count + 1;
        runs(end, :) = [startMs, endMs, count];
    end
    previous = timeMs(k);
end
summary.medianSpacingMs = medianSpacing;
summary.gapBreakMs = gapBreak;
summary.longest = hypoxia_pick_run(runs, false);
summary.current = hypoxia_pick_run(runs, true);
if isempty(timeMs) || ~(isfinite(values(end)) && values(end) < thresholdMgL)
    summary.current = hypoxia_empty_run();
end
end

function run = hypoxia_pick_run(runs, currentOnly)
if isempty(runs)
    run = hypoxia_empty_run();
    return;
end
if currentOnly
    chosen = runs(end, :);
else
    duration = zeros(size(runs, 1), 1);
    for k = 1:size(runs, 1)
        if runs(k, 3) < 2
            duration(k) = 0;
        else
            duration(k) = (runs(k, 2) - runs(k, 1)) / 3600000;
        end
    end
    [~, index] = max(duration + runs(:, 3) / 1e12);
    chosen = runs(index, :);
end
run.samples = chosen(3);
if chosen(3) < 2
    run.durationHours = 0;
else
    run.durationHours = (chosen(2) - chosen(1)) / 3600000;
end
run.startMs = chosen(1);
run.endMs = chosen(2);
end

function run = hypoxia_empty_run
run.samples = 0;
run.durationHours = 0;
run.startMs = NaN;
run.endMs = NaN;
end

function rows = hypoxia_read_csv(csvPath)
%HYPOXIA_READ_CSV Read the DO / T / pH export.
%   Columns: source,site_id,parameter_code,observed_at,value,unit,qualifiers,null_reason
%   An empty value is missing. null_reason explains the sentinel. Nothing is interpolated.
fid = fopen(csvPath, 'r');
if fid < 0
    error('hypoxia:csv', 'Could not open the CSV');
end
cleaner = onCleanup(@() fclose(fid));
header = fgetl(fid);
expected = 'source,site_id,parameter_code,observed_at,value,unit,qualifiers,null_reason';
if ~ischar(header) || ~strcmp(header, expected)
    error('hypoxia:csv', 'Unexpected CSV header');
end
rows = {};
while true
    line = fgetl(fid);
    if ~ischar(line)
        break;
    end
    if isempty(strtrim(line))
        continue;
    end
    parts = strsplit(line, ',');
    if numel(parts) < 8
        error('hypoxia:csv', 'CSV row is missing columns');
    end
    value = str2double(parts{5});
    if isempty(parts{5})
        value = NaN;
    end
    rows{end + 1} = struct( ...
        'source', parts{1}, ...
        'site_id', parts{2}, ...
        'parameter_code', parts{3}, ...
        'observed_at', parts{4}, ...
        'value', value, ...
        'unit', parts{6}, ...
        'qualifiers', parts{7}, ...
        'null_reason', parts{8}); %#ok<AGROW>
end
end

function ms = hypoxia_iso_ms(text)
ms = NaN;
if isempty(text)
    return;
end
try
    stamp = datetime(text, 'InputFormat', 'yyyy-MM-dd''T''HH:mm:ss.SSS''Z''', 'TimeZone', 'UTC');
    ms = posixtime(stamp) * 1000;
catch
    ms = NaN;
end
end

function hypoxia_screen(csvPath, salinityPpt, pressureAtm)
%HYPOXIA_SCREEN Recompute saturation and continuous durations from a CSV.
%   hypoxia_screen('hypoxia-do-t-ph.csv', salinityPpt, pressureAtm)
%   salinityPpt is a user input, not a measurement from this CSV.
%   pressureAtm defaults to the 1 atm assumption used by the app.
%   Thresholds: below 2 mg/L hypoxia, below 3 mg/L stress.
%   Prints hypoxia risk at the sensor. Does not declare a dead zone.
%   Not for navigation.
hypoxia_self_check();
if nargin < 2 || isempty(salinityPpt)
    salinityPpt = NaN;
end
if nargin < 3 || isempty(pressureAtm)
    pressureAtm = 1;
end
reference = hypoxia_o2_saturation_mg_l(20, 0, 1);
fprintf('Reference 20 C, S=0, 1 atm: %.6f mg/L (rounds to %.2f)\n', reference, round(reference, 2));
fprintf('Hypoxia risk at the sensor only. This script does not declare a dead zone.\n');
fprintf('Not for navigation.\n');
if nargin < 1 || isempty(csvPath)
    return;
end
rows = hypoxia_read_csv(csvPath);
if isempty(rows)
    fprintf('CSV has no data rows.\n');
    return;
end
sites = {};
for k = 1:numel(rows)
    row = rows{k};
    if strcmp(row.parameter_code, '00300') && ~any(strcmp(sites, row.site_id))
        sites{end + 1} = row.site_id; %#ok<AGROW>
    end
end
for s = 1:numel(sites)
    siteId = sites{s};
    times = [];
    values = [];
    for k = 1:numel(rows)
        row = rows{k};
        if strcmp(row.site_id, siteId) && strcmp(row.parameter_code, '00300')
            times(end + 1, 1) = hypoxia_iso_ms(row.observed_at); %#ok<AGROW>
            if strcmpi(row.unit, 'mg/l')
                values(end + 1, 1) = row.value; %#ok<AGROW>
            else
                values(end + 1, 1) = NaN; %#ok<AGROW>
            end
        end
    end
    hypoxia = hypoxia_continuous_duration(times, values, 2);
    stress = hypoxia_continuous_duration(times, values, 3);
    finite = values(isfinite(values));
    if isempty(finite)
        risk = 'unavailable';
    elseif any(finite < 2)
        risk = 'hypoxia risk at the sensor';
    elseif any(finite < 3)
        risk = 'oxygen stress at the sensor';
    else
        risk = 'no threshold crossing at the sensor';
    end
    fprintf('%s: %s. Longest below 2 mg/L: %.4f h (%g samples). Longest below 3 mg/L: %.4f h (%g samples).\n', siteId, risk, hypoxia.longest.durationHours, hypoxia.longest.samples, stress.longest.durationHours, stress.longest.samples);
    temps = [];
    for k = 1:numel(rows)
        row = rows{k};
        if strcmp(row.site_id, siteId) && (strcmp(row.parameter_code, '00010') || strcmp(row.parameter_code, 'WTMP')) && isfinite(row.value)
            temps(end + 1) = row.value; %#ok<AGROW>
        end
    end
    if ~isempty(temps) && isfinite(salinityPpt)
        sat = hypoxia_o2_saturation_mg_l(temps(end), salinityPpt, pressureAtm);
        fprintf('  Derived saturation at last temperature %.4f C, salinity %.4f, %.4f atm: %.4f mg/L (Benson and Krause 1984)\n', temps(end), salinityPpt, pressureAtm, sat);
    else
        fprintf('  Saturation not computed (temperature missing or salinity not provided).\n');
    end
end
end
