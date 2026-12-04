function km = port_call_distance_km(lat1, lon1, lat2, lon2)
%PORT_CALL_DISTANCE_KM Haversine distance on a sphere of radius 6371.0088 km.
%   Same radius as src/lib/geo-seismic.ts haversineKm. Not a navigable depth.
  if nargin < 4 || any(~isfinite([lat1, lon1, lat2, lon2]))
    km = NaN;
    return;
  end
  radius = 6371.0088;
  r = pi / 180;
  dLat = (lat2 - lat1) * r;
  dLon = (lon2 - lon1) * r;
  a = sin(dLat / 2) ^ 2 + cos(lat1 * r) * cos(lat2 * r) * sin(dLon / 2) ^ 2;
  km = 2 * radius * asin(min(1, sqrt(a)));
end
