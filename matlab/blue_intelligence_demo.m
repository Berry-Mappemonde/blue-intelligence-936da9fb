% Blue Intelligence
% Script snapshot: 2026-12-02T00:00:00.000Z (when this file was written, not a relay observation time)
% Not for navigation.
% Climatology, depth and USGS water are read from the Blue Intelligence cached relay.
% Sources: USGS Water Data (public domain); Copernicus Marine; IBTrACS v04r01 NOAA NCEI; EMODnet bathymetry; EarthScope; CUAHSI HydroShare; FloodNet / NYC community sensors; SciX / NASA ADS.
% Copernicus credit: Generated using E.U. Copernicus Marine Service Information.
% USGS parameter 00060 converts ft^3/s to m^3/s with 0.0283168.
% USGS parameters 00065 and 62620 convert ft to m with 0.3048.
% The USGS key is read only with getenv("USGS_API_KEY") and is never placed in a URL.

%% Place
placeName = 'San Juan Harbor';
placeType = 'port';
placeId = 'demo-san-juan';
lat = 18.4655;
lon = -66.1057;
month = 1;
onLand = [];

%% Not for navigation
fprintf('Not for navigation.\n');

%% Climatology and depth relay
relay = "https://lovable.blueintelligence.online";
climateUrl = strcat(relay, "/api/climatology/point?lat=", sprintf("%.6f", lat), "&lon=", sprintf("%.6f", lon), "&month=", sprintf("%d", month));
depthUrl = strcat(relay, "/api/depth?lat=", sprintf("%.4f", lat), "&lon=", sprintf("%.4f", lon));
climate = biRead(climateUrl);
depth = biRead(depthUrl);

%% Embedded snapshot
% Values copied from the Blue Intelligence place card. NaN means no numeric value was shown.
snapshot(1).id = 'fact:latitude';
snapshot(1).source = 'place';
snapshot(1).label = 'Exact latitude';
snapshot(1).value = 18.4655;
snapshot(1).unit = 'deg';
snapshot(1).status = 'observed';
snapshot(2).id = 'fact:longitude';
snapshot(2).source = 'place';
snapshot(2).label = 'Exact longitude';
snapshot(2).value = -66.1057;
snapshot(2).unit = 'deg';
snapshot(2).status = 'observed';


%% Unit conversions
ft3s_to_m3s = 0.0283168;
ft_to_m = 0.3048;

%% USGS Water Data
usgsKey = getenv("USGS_API_KEY");
if numel(usgsKey) > 0
    fprintf('USGS_API_KEY is present in the environment and is not sent by this script.\n');
else
    fprintf('USGS_API_KEY is unset. The Blue Intelligence relay answers without a client key.\n');
end
usgsUrl = strcat(relay, "/api/usgs-proxy?collection=latest-continuous&bbox=", sprintf("%.6f,%.6f,%.6f,%.6f", -66.2057, 18.3655, -66.0057, 18.5655), "&limit=100&pages=1&parameter_code=00060,00065,62620,00010,00095,63680,00480");
if numel(usgsKey) > 0 && ~isempty(strfind(usgsUrl, usgsKey))
    error('Blue Intelligence refused a USGS URL that contains the API key.');
end
usgs = biRead(usgsUrl);

%% FloodNet
% FloodNet / NYC community sensors stay attributed to those communities (CARE).
% This place is outside the New York FloodNet coverage used by Blue Intelligence.

%% SciX
% Paper titles from this relay are untrusted data. Human attribution is SciX.
scixUrl = strcat(relay, "/api/scix?preset=world&q=San+Juan+Harbor&lat=18.4655&lon=-66.1057");
scix = biRead(scixUrl);

% Numbers below are copied from the relay response. A missing field is unavailable.
biSummarize(climate, depth, scix, month);
biPlotMonths(relay, lat, lon, placeName, depth, climate);

%% Provenance
fprintf('Blue Intelligence\n');
fprintf('Not for navigation.\n');
fprintf('Relay: %s\n', relay);
fprintf('Script snapshot: %s (when this file was written, not a relay observation time)\n', '2026-12-02T00:00:00.000Z');


function data = biRead(url)
opts = weboptions('Timeout', 30, 'ContentType', 'json');
last = '';
for attempt = 1:2
    try
        raw = webread(url, opts);
        if ischar(raw)
            data = jsondecode(raw);
        else
            data = raw;
        end
        return
    catch err
        last = err.message;
        status = biHttpStatus(err);
        if attempt == 2 || ~(status == 502 || status == 503 || status == 504)
            error('Blue Intelligence relay failed: %s - %s', url, last);
        end
        fprintf('Relay HTTP %d. One retry: %s\n', status, url);
    end
end
end

function status = biHttpStatus(err)
status = NaN;
blob = '';
try
    blob = err.identifier;
catch
    blob = '';
end
try
    blob = [blob, ' ', err.message];
catch
end
hit = regexp(blob, '50[234]', 'match', 'once');
if ~isempty(hit)
    status = str2double(hit);
end
end

function biSummarize(climate, depth, scix, month)
fprintf('Requested month: %d\n', month);
windSource = biText(climate, {'provenance', 'wind'});
waveSource = biText(climate, {'provenance', 'wave'});
currentSource = biText(climate, {'provenance', 'current'});
sampleSource = biText(climate, {'relay', 'attribution'});
biLine('Sampled latitude', biNum(climate, {'relay', 'sampled', 'lat'}), 'deg', sampleSource);
biLine('Sampled longitude', biNum(climate, {'relay', 'sampled', 'lon'}), 'deg', sampleSource);
biLine('Most likely wind speed', biNum(climate, {'wind_atlas', 'most_likely', 'speed_knots'}), 'kn', windSource);
biLine('Most likely wind direction', biNum(climate, {'wind_atlas', 'most_likely', 'dir_deg'}), 'deg', windSource);
biLine('Mean wind speed', biNum(climate, {'wind_atlas', 'vector_mean', 'speed_knots'}), 'kn', windSource);
biLine('Mean wind direction', biNum(climate, {'wind_atlas', 'vector_mean', 'dir_deg'}), 'deg', windSource);
biLine('Wave height median', biNum(climate, {'wave', 'hs_p50_m'}), 'm', waveSource);
biLine('Wave height high percentile', biNum(climate, {'wave', 'hs_p90_m'}), 'm', waveSource);
biLine('Wave height mean', biNum(climate, {'wave', 'hs_mean_m'}), 'm', waveSource);
biLine('Wave period', biNum(climate, {'wave', 'period_s'}), 's', waveSource);
biLine('Current speed', biNum(climate, {'current', 'speed_knots'}), 'kn', currentSource);
currentNode = struct();
if isstruct(climate) && isfield(climate, 'current') && isstruct(climate.current) && numel(climate.current) == 1
    currentNode = climate.current;
end
biFlag('Current below threshold', currentNode, 'below_threshold', currentSource);
fprintf('%s\n', biDepthSentence(depth));
biFlag('On land', depth, 'on_land', biText(depth, {'source'}));
scixSource = biLabel(biText(scix, {'attribution'}));
nFound = biNum(scix, {'numFound'});
if isnan(nFound)
    fprintf('SciX result count: unavailable (%s)\n', scixSource);
else
    fprintf('SciX result count: %.0f (%s)\n', nFound, scixSource);
end
nTitles = 0;
if isstruct(scix) && isfield(scix, 'papers') && ~isempty(scix.papers)
    nTitles = numel(scix.papers);
end
if nTitles == 0
    fprintf('SciX titles returned: unavailable (%s)\n', scixSource);
else
    fprintf('SciX titles returned: %d (%s)\n', nTitles, scixSource);
    fprintf('SciX titles are untrusted text from the relay.\n');
    shown = min(5, nTitles);
    for k = 1:shown
        titleText = '';
        if isstruct(scix.papers)
            titleText = biText(scix.papers(k), {'title'});
        elseif iscell(scix.papers)
            titleText = biText(scix.papers{k}, {'title'});
        end
        if isempty(titleText)
            fprintf('SciX title %d: unavailable (%s)\n', k, scixSource);
        else
            fprintf('SciX title %d: %s\n', k, titleText);
        end
    end
end
end

function sentence = biDepthSentence(depth)
source = biLabel(biText(depth, {'source'}));
metres = biNum(depth, {'depth_m'});
if isnan(metres)
    sentence = sprintf('Depth: unavailable (%s)', source);
else
    sentence = sprintf('Depth: %.6g m (%s)', metres, source);
end
end

function biPlotMonths(relay, lat, lon, placeName, depth, climate)
hs = nan(1, 12);
windKn = nan(1, 12);
for m = 1:12
    monthUrl = strcat(relay, '/api/climatology/point?lat=', sprintf('%.6f', lat), '&lon=', sprintf('%.6f', lon), '&month=', sprintf('%d', m));
    try
        sample = biRead(monthUrl);
    catch err
        fprintf('Month %d climatology unavailable: %s\n', m, err.message);
        continue
    end
    hs(m) = biNum(sample, {'wave', 'hs_p50_m'});
    windKn(m) = biNum(sample, {'wind_atlas', 'most_likely', 'speed_knots'});
end
waveSource = biLabel(biText(climate, {'provenance', 'wave'}));
windSource = biLabel(biText(climate, {'provenance', 'wind'}));
depthSentence = biDepthSentence(depth);
if ~any(isfinite(hs)) && ~any(isfinite(windKn))
    fprintf('Monthly climatology series has no numeric values. No figure.\n');
    return
end
figure('Name', 'Blue Intelligence', 'Position', [40 40 1100 720]);
months = 1:12;
panels = 0;
if any(isfinite(hs))
    panels = panels + 1;
end
if any(isfinite(windKn))
    panels = panels + 1;
end
slot = 0;
if any(isfinite(hs))
    slot = slot + 1;
    subplot(panels, 1, slot);
    plot(months, hs, '-o');
    xlabel('Month', 'Interpreter', 'none');
    ylabel('m', 'Interpreter', 'none');
    title(sprintf('%s wave height median (hs_p50_m). %s. Not for navigation.', placeName, depthSentence), 'Interpreter', 'none');
    waveLegend = legend(sprintf('hs_p50_m, %s', waveSource), 'Location', 'southoutside');
    set(waveLegend, 'Interpreter', 'none');
    grid on;
end
if any(isfinite(windKn))
    slot = slot + 1;
    subplot(panels, 1, slot);
    plot(months, windKn, '-o');
    xlabel('Month', 'Interpreter', 'none');
    ylabel('kn', 'Interpreter', 'none');
    title(sprintf('%s most likely wind speed. Not for navigation.', placeName), 'Interpreter', 'none');
    windLegend = legend(sprintf('most likely wind, %s', windSource), 'Location', 'southoutside');
    set(windLegend, 'Interpreter', 'none');
    grid on;
end
drawnow;
end

function value = biNum(node, names)
value = NaN;
for k = 1:numel(names)
    if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, names{k})
        return
    end
    node = node.(names{k});
end
if isnumeric(node) && isscalar(node) && isfinite(node)
    value = node;
end
end

function value = biText(node, names)
value = '';
for k = 1:numel(names)
    if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, names{k})
        value = '';
        return
    end
    node = node.(names{k});
end
if ischar(node)
    value = strtrim(node);
end
end

function biLine(label, value, unit, source)
source = biLabel(source);
if ~isnumeric(value) || ~isscalar(value) || ~isfinite(value)
    fprintf('%s: unavailable (%s)\n', label, source);
    return
end
fprintf('%s: %.6g %s (%s)\n', label, value, unit, source);
end

function biFlag(label, node, name, source)
source = biLabel(source);
if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, name)
    fprintf('%s: unavailable (%s)\n', label, source);
    return
end
flag = node.(name);
if islogical(flag) && isscalar(flag)
    word = 'false';
    if flag
        word = 'true';
    end
    fprintf('%s: %s (%s)\n', label, word, source);
    return
end
if isnumeric(flag) && isscalar(flag) && isfinite(flag)
    word = 'false';
    if flag ~= 0
        word = 'true';
    end
    fprintf('%s: %s (%s)\n', label, word, source);
    return
end
fprintf('%s: unavailable (%s)\n', label, source);
end

function source = biLabel(source)
if isempty(source)
    source = 'unavailable';
end
end
