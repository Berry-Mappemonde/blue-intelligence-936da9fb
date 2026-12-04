function sargassum_drift
% Blue Intelligence — sargassum drift (M4)
% Not for navigation.
% Arrival risk from a 2-D Lagrangian particle cloud. Not a beached mass.
% dx/dt = u_current + alpha * U10
% alpha is a labelled windage assumption (slider). alpha = 0 uses currents only.
% RK2 is the midpoint method at hourly steps. A uniform current integrates
% exactly: displacement = u * t when alpha = 0.
% Cloudy AFAI pixels stay NaN and are never interpolated.
% Currents are model fields (about 8 km SMOC via Open-Meteo). No separate Stokes drift.
% This script does not call an upstream URL. The app relays AOML AFAI and
% Open-Meteo through /api/sargassum-afai and /api/sargassum-forcing.

fprintf('Not for navigation.\n');

% --- exact uniform-current check (no wind) ---
u = 0.25;
v = -0.125;
dt = 3600;
n = 72;
[x, y] = advect_uniform(0, 0, u, v, 0, 0, 0, dt, n);
if abs(x - u * n * dt) > 1e-9 || abs(y - v * n * dt) > 1e-9
    error('RK2 uniform current is not exact');
end

% --- windage is explicit: same RK2 with alpha * U10 ---
alpha = 0.25;
u10 = 1;
v10 = -0.5;
[xw, yw] = advect_uniform(0, 0, u, v, u10, v10, alpha, dt, n);
ue = u + alpha * u10;
ve = v + alpha * v10;
if abs(xw - ue * n * dt) > 1e-9 || abs(yw - ve * n * dt) > 1e-9
    error('RK2 uniform windage is not exact');
end
fprintf('RK2 uniform check passed. displacement_x = %.12g (u*t)\n', x);

% Optional CSVs written by the app (same folder):
%   afai.csv        time,latitude,longitude,afai,null_reason
%   particles.csv   id,hour,latitude,longitude,status,arrived_hour,east_ms,north_ms
if isfile('afai.csv')
    pixels = readcell('afai.csv');
    missing = 0;
    for r = 2:size(pixels, 1)
        value = afai_or_nan(pixels{r, 4});
        if isnan(value)
            missing = missing + 1;
        end
    end
    fprintf('AFAI rows with NaN (not interpolated): %d\n', missing);
end
end

function [x, y] = advect_uniform(x, y, u_current, v_current, u10, v10, alpha, dt, n)
u = u_current + alpha * u10;
v = v_current + alpha * v10;
velocity = @(~, ~, ~) [u, v];
for k = 1:n
    t = (k - 1) * dt;
    [x, y] = rk2_step(x, y, t, dt, velocity);
end
end

function [x1, y1] = rk2_step(x, y, t, dt, velocity)
k1 = velocity(t, x, y);
xm = x + 0.5 * dt * k1(1);
ym = y + 0.5 * dt * k1(2);
k2 = velocity(t + 0.5 * dt, xm, ym);
x1 = x + dt * k2(1);
y1 = y + dt * k2(2);
end

function value = afai_or_nan(raw)
if isstring(raw)
    raw = char(raw);
end
if ischar(raw)
    token = strtrim(raw);
    if isempty(token) || strcmpi(token, 'NaN') || strcmpi(token, 'MM') || strcmp(token, '-999') || strcmp(token, '-9999')
        value = NaN;
        return
    end
    value = str2double(token);
    if ~isfinite(value) || value == -999 || value == -9999
        value = NaN;
    end
    return
end
if isnumeric(raw)
    if isempty(raw) || ~isfinite(raw) || raw == -999 || raw == -9999
        value = NaN;
    else
        value = raw(1);
    end
    return
end
value = NaN;
end
