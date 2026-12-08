import type { PlaceFeature } from "./places";

/**
 * Coordinates copied from OpenStreetMap objects returned by Nominatim on 2026-12-07.
 * Each value is the lat/lon Nominatim gave for that object. Nothing here is estimated.
 * Gaigirgordub is the administrative relation for El Porvenir, not a surveyed quay.
 */
export interface PortCoordinateFix {
  lat: number;
  lon: number;
  sourceUrl: string;
  sourceName: string;
  /** facility: the named harbour or marina. locality: the named place, not a quay. */
  precision: "facility" | "locality";
}

export const PORT_COORDINATE_FIXES: Record<string, PortCoordinateFix> = {
  "20530600-a0de-4183-ba2c-ecb556c738b6": {
    lat: 43.735156,
    lon: 7.4267385,
    sourceUrl: "https://www.openstreetmap.org/relation/2221179",
    sourceName: "Port Hercule de Monaco",
    precision: "facility",
  },
  "1c7e4827-23b7-4eb0-9a25-c2cd1cc0e9d5": {
    lat: 43.735156,
    lon: 7.4267385,
    sourceUrl: "https://www.openstreetmap.org/relation/2221179",
    sourceName: "Port Hercule de Monaco",
    precision: "facility",
  },
  "899e9d06-17cb-4aa0-b9b2-6c8af7d9a15d": {
    lat: 25.7249081,
    lon: -79.2977098,
    sourceUrl: "https://www.openstreetmap.org/way/963496865",
    sourceName: "Bimini Blue Water Marina",
    precision: "facility",
  },
  "04ec83ac-08c9-4fc4-9678-70f9804db810": {
    lat: 25.7517352,
    lon: -79.2774525,
    sourceUrl: "https://www.openstreetmap.org/way/522135293",
    sourceName: "Resorts World Bimini Marina",
    precision: "facility",
  },
  "37831e01-6012-419a-a55d-c8cf9df49cbf": {
    lat: 36.1477949,
    lon: -5.3546222,
    sourceUrl: "https://www.openstreetmap.org/node/8942474796",
    sourceName: "Ocean Village Marina",
    precision: "facility",
  },
  "eea2cdfe-9173-48dc-825a-c2803fd8df2a": {
    lat: 35.7133314,
    lon: -0.6287146,
    sourceUrl: "https://www.openstreetmap.org/way/326214679",
    sourceName: "Port d'Oran",
    precision: "facility",
  },
  "fe43d020-a74a-40ce-a807-9d0433fcc56b": {
    lat: 36.5587431,
    lon: 31.9488314,
    sourceUrl: "https://www.openstreetmap.org/way/824089212",
    sourceName: "Alanya Marina",
    precision: "facility",
  },
  "0aa41f6f-10df-426d-90d8-0d7afe064898": {
    lat: -4.0656237,
    lon: 39.5826261,
    sourceUrl: "https://www.openstreetmap.org/relation/7827849",
    sourceName: "Kilindini Harbour",
    precision: "facility",
  },
  "449f1844-9b64-4947-8473-31c1c3f8ed4f": {
    lat: 22.6035098,
    lon: 113.8095821,
    sourceUrl: "https://www.openstreetmap.org/way/629818909",
    sourceName: "深圳机场码头",
    precision: "facility",
  },
  "0907f945-a50e-4466-8109-f9514ad49fdb": {
    lat: 9.5502795,
    lon: -78.9551953,
    sourceUrl: "https://www.openstreetmap.org/relation/9341674",
    sourceName: "Gaigirgordub",
    precision: "locality",
  },
};

export function applyPortCoordinateFix(feature: PlaceFeature): PlaceFeature {
  const fix = PORT_COORDINATE_FIXES[String(feature.properties?.["id"] ?? "")];
  if (!fix || feature.geometry?.type !== "Point") return feature;
  return {
    ...feature,
    geometry: { type: "Point", coordinates: [fix.lon, fix.lat] },
    properties: {
      ...feature.properties,
      lat: fix.lat,
      lon: fix.lon,
      source_bbox: [fix.lon, fix.lat, fix.lon, fix.lat],
    },
  };
}
