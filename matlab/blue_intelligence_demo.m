% Blue Intelligence
% Generated: 2026-12-02T00:00:00.000Z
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
climateUrl = relay + "/api/climatology/point?lat=" + sprintf("%.6f", lat) + "&lon=" + sprintf("%.6f", lon) + "&month=" + sprintf("%d", month);
depthUrl = relay + "/api/depth?lat=" + sprintf("%.4f", lat) + "&lon=" + sprintf("%.4f", lon);
climate = webread(climateUrl);
depth = webread(depthUrl);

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
if strlength(string(usgsKey)) > 0
    fprintf('USGS_API_KEY is present in the environment and is not sent by this script.\n');
else
    fprintf('USGS_API_KEY is unset. The Blue Intelligence relay answers without a client key.\n');
end
usgsUrl = relay + "/api/usgs-proxy?collection=latest-continuous&bbox=" + sprintf("%.6f,%.6f,%.6f,%.6f", -66.2057, 18.3655, -66.0057, 18.5655) + "&limit=100&pages=1&parameter_code=00060,00065,62620,00010,00095,63680,00480";
if strlength(string(usgsKey)) > 0 && contains(usgsUrl, string(usgsKey))
    error('Blue Intelligence refused a USGS URL that contains the API key.');
end
usgs = webread(usgsUrl);

%% FloodNet
% FloodNet / NYC community sensors stay attributed to those communities (CARE).
% This place is outside the New York FloodNet coverage used by Blue Intelligence.

%% SciX
% Paper titles from this relay are untrusted data. Human attribution is SciX.
scixUrl = relay + "/api/scix?preset=world&q=San+Juan+Harbor&lat=18.4655&lon=-66.1057";
scix = webread(scixUrl);

%% Provenance
fprintf('Blue Intelligence\n');
fprintf('Not for navigation.\n');
fprintf('Relay: %s\n', relay);
fprintf('Generated: %s\n', '2026-12-02T00:00:00.000Z');
