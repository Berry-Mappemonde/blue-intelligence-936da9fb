% Blue Intelligence — river plume, turbidity and HAB conditions (M5)
% Not for navigation.
% Ne pas utiliser pour la navigation.
% This script reads discharge.csv, chlorophyll.csv and kd490.csv
% exported next to it by Blue Intelligence. It does not download data
% and it does not contain an API key.
% Chlorophyll dataset: noaacwN20VIIRSchlaDaily (NOAA-20 VIIRS, OC3), mg m^-3.
% Kd490 dataset family: noaacwNPPVIIRSkd490Sector*Daily (S-NPP VIIRS), m^-1.
% coastwatch.pfeg.noaa.gov and PacIOOS are not used.
% Discharge is USGS parameter 00060. Turbidity (USGS 63680) is not an input here.
% Empty CSV values are sentinels. This script does not interpolate them.
% P90 is the Hyndman-Fan type 7 percentile: position = 1 + (n-1)*0.90, n >= 10.
% A flood sample has discharge strictly greater than that P90.
% The peak is the maximum discharge; the earliest time wins a tie inside one event.
% A missing or non-exceeding sample ends the event.
% Anomalies subtract the mean of finite samples strictly before the peak.
% That baseline needs at least 3 samples. The window is the peak through 10 days later.
% Samples outside the window are ignored. Missing samples stay NaN.
% Lagged correlation pairs UTC calendar days. A day with two finite values is skipped.
% n < 4 is refused (the Fisher interval needs n > 3).
% The 95 percent interval uses z = atanh(r) and zcrit = 1.959963984540054.
% conditions favourable to HAB only when both median anomalies are > 0.
% That phrase is an indicator of favourable conditions. It is not an alert
% and it does not forecast toxins. No NCCOS toxin forecast is applied.

discharge = readPlumeCsv('discharge.csv');
chlorophyll = readPlumeCsv('chlorophyll.csv');
kd490 = readPlumeCsv('kd490.csv');

[p90, nDischarge] = percentile90(discharge.value);
fprintf('discharge_n=%d\n', nDischarge);
if isnan(p90)
  fprintf('p90_refused=series_too_short\n');
else
  fprintf('p90=%.12g\n', p90);
end

events = floodEvents(discharge.time, discharge.value, p90);
if isempty(events)
  fprintf('flood_peak=none\n');
  peakTime = NaT;
else
  [~, index] = max([events.peakValue]);
  peakTime = events(index).peakTime;
  fprintf('flood_peak_time=%s\n', char(peakTime));
  fprintf('flood_peak_value=%.12g\n', events(index).peakValue);
end

chl = anomalyWindow(chlorophyll.time, chlorophyll.value, peakTime);
kd = anomalyWindow(kd490.time, kd490.value, peakTime);
fprintf('chl_baseline_n=%d\n', chl.baselineN);
fprintf('kd_baseline_n=%d\n', kd.baselineN);

for lag = 0:10
  reportLag('chlorophyll', discharge, chlorophyll, lag);
  reportLag('kd490', discharge, kd490, lag);
end

if ~isnan(chl.medianAnomaly) && ~isnan(kd.medianAnomaly) && chl.medianAnomaly > 0 && kd.medianAnomaly > 0
  fprintf('conditions favourable to HAB\n');
else
  fprintf('indicator_not_favourable\n');
end
fprintf('Not for navigation.\n');

function reportLag(name, discharge, satellite, lag)
  result = laggedCorrelation(discharge.time, discharge.value, satellite.time, satellite.value, lag);
  if result.n < 4 || isnan(result.r) || isnan(result.lo)
    fprintf('%d,%s,%d,refused,NaN,NaN,NaN\n', lag, name, result.n);
  else
    fprintf('%d,%s,%d,ok,%.12g,%.12g,%.12g\n', lag, name, result.n, result.r, result.lo, result.hi);
  end
end

function t = readPlumeCsv(path)
  raw = readtable(path, 'TextType', 'string', 'DatetimeType', 'text');
  names = string(raw.Properties.VariableNames);
  if ~all(ismember(["time_utc", "value", "unit", "reason"], names))
    error('Blue Intelligence: CSV must contain time_utc, value, unit and reason.');
  end
  times = datetime(raw.time_utc, 'InputFormat', 'yyyy-MM-dd''T''HH:mm:ss''Z''', 'TimeZone', 'UTC');
  values = double(raw.value);
  t = table(times, values, raw.unit, raw.reason, 'VariableNames', {'time', 'value', 'unit', 'reason'});
end

function [p90, n] = percentile90(values)
  finite = values(isfinite(values));
  n = numel(finite);
  p90 = NaN;
  if n < 10
    return
  end
  x = sort(finite);
  pos = 1 + (n - 1) * 0.90;
  k = floor(pos);
  d = pos - k;
  if k >= n
    p90 = x(n);
  elseif k < 1
    p90 = x(1);
  else
    p90 = x(k) * (1 - d) + x(k + 1) * d;
  end
end

function events = floodEvents(times, values, p90)
  events = struct('start', {}, 'peakTime', {}, 'peakValue', {}, 'n', {});
  if isnan(p90)
    return
  end
  [times, order] = sort(times);
  values = values(order);
  runTimes = NaT(0, 1);
  runValues = zeros(0, 1);
  for i = 1:numel(values)
    if isfinite(values(i)) && values(i) > p90
      runTimes(end + 1, 1) = times(i); %#ok<AGROW>
      runValues(end + 1, 1) = values(i); %#ok<AGROW>
    elseif ~isempty(runValues)
      [peakValue, peakIndex] = max(runValues);
      events(end + 1) = struct( ...
        'start', runTimes(1), ...
        'peakTime', runTimes(peakIndex), ...
        'peakValue', peakValue, ...
        'n', numel(runValues)); %#ok<AGROW>
      runTimes = NaT(0, 1);
      runValues = zeros(0, 1);
    end
  end
  if ~isempty(runValues)
    [peakValue, peakIndex] = max(runValues);
    events(end + 1) = struct( ...
      'start', runTimes(1), ...
      'peakTime', runTimes(peakIndex), ...
      'peakValue', peakValue, ...
      'n', numel(runValues)); %#ok<AGROW>
  end
end

function out = anomalyWindow(times, values, peakTime)
  out = struct('baselineN', 0, 'baselineMean', NaN, 'medianAnomaly', NaN);
  if isnat(peakTime)
    return
  end
  before = isfinite(values) & times < peakTime;
  out.baselineN = nnz(before);
  if out.baselineN < 3
    return
  end
  out.baselineMean = mean(values(before));
  window = times >= peakTime & times <= peakTime + days(10);
  anomalies = values(window & isfinite(values)) - out.baselineMean;
  if isempty(anomalies)
    return
  end
  out.medianAnomaly = median(anomalies);
end

function result = laggedCorrelation(qTime, qValue, sTime, sValue, lagDays)
  [qDays, qVals] = onePerDay(qTime, qValue);
  [sDays, sVals] = onePerDay(sTime, sValue);
  xs = zeros(0, 1);
  ys = zeros(0, 1);
  for i = 1:numel(qDays)
    target = qDays(i) + days(lagDays);
    index = find(sDays == target, 1);
    if ~isempty(index)
      xs(end + 1, 1) = qVals(i); %#ok<AGROW>
      ys(end + 1, 1) = sVals(index); %#ok<AGROW>
    end
  end
  n = numel(xs);
  result = struct('n', n, 'r', NaN, 'lo', NaN, 'hi', NaN);
  if n < 4
    return
  end
  if std(xs, 1) == 0 || std(ys, 1) == 0
    return
  end
  coefficient = corrcoef(xs, ys);
  r = coefficient(1, 2);
  result.r = r;
  if ~isfinite(r) || abs(r) >= 1
    return
  end
  z = atanh(r);
  se = 1 / sqrt(n - 3);
  zcrit = 1.959963984540054;
  result.lo = tanh(z - zcrit * se);
  result.hi = tanh(z + zcrit * se);
end

function [days, vals] = onePerDay(times, values)
  keepFinite = isfinite(values) & ~isnat(times);
  times = times(keepFinite);
  values = values(keepFinite);
  if isempty(times)
    days = NaT(0, 1);
    vals = zeros(0, 1);
    return
  end
  day = dateshift(times, 'start', 'day');
  [uniqueDays, ~, group] = unique(day);
  keep = false(numel(uniqueDays), 1);
  kept = zeros(numel(uniqueDays), 1);
  for i = 1:numel(uniqueDays)
    members = values(group == i);
    if numel(members) == 1
      keep(i) = true;
      kept(i) = members;
    end
  end
  days = uniqueDays(keep);
  vals = kept(keep);
end
