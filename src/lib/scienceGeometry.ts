/**
 * Science geometry classification utilities.
 * Distinguishes between genuine point/local extents and broad/regional/global bounding boxes.
 */

export type ScienceGeometryKind = "point" | "broad_bbox" | "unknown";

export interface ScienceGeometryInfo {
  kind: ScienceGeometryKind;
  /** Latitude if point/local, NaN otherwise */
  lat: number;
  /** Longitude if point/local, NaN otherwise */
  lon: number;
  /** Bounding box [west, south, east, north] if available */
  bbox: [number, number, number, number] | null;
  /** Human-readable description of the spatial extent */
  extentDescription: string | null;
}

/**
 * Classifies the geometry of a Science feature.
 * Returns info about whether it's a genuine point, a broad bbox, or unknown.
 */
export function classifyScienceGeometry(feature: {
  geometry?: { type: string; coordinates: unknown } | null;
  properties?: Record<string, unknown>;
}): ScienceGeometryInfo {
  const geom = feature.geometry;
  const props = feature.properties || {};

  // 1. Check for explicit Point geometry
  if (geom?.type === "Point" && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    const coords = geom.coordinates as number[];
    const lon = coords[0];
    const lat = coords[1];
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return {
        kind: "point",
        lat,
        lon,
        bbox: [lon, lat, lon, lat],
        extentDescription: null,
      };
    }
  }

  // 2. Check for MultiPoint - use first point if available
  if (geom?.type === "MultiPoint" && Array.isArray(geom.coordinates) && geom.coordinates.length > 0) {
    const first = geom.coordinates[0];
    if (Array.isArray(first) && first.length >= 2) {
      const coords = first as number[];
      const lon = coords[0];
      const lat = coords[1];
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        return {
          kind: "point",
          lat,
          lon,
          bbox: [lon, lat, lon, lat],
          extentDescription: null,
        };
      }
    }
  }

  // 3. Check for LineString - use first vertex
  if (geom?.type === "LineString" && Array.isArray(geom.coordinates) && geom.coordinates.length > 0) {
    const first = geom.coordinates[0];
    if (Array.isArray(first) && first.length >= 2) {
      const coords = first as number[];
      const lon = coords[0];
      const lat = coords[1];
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        return {
          kind: "point",
          lat,
          lon,
          bbox: [lon, lat, lon, lat],
          extentDescription: null,
        };
      }
    }
  }

  // 4. Check for bbox polygon (Polygon with 5-point rectangular ring)
  if (geom?.type === "Polygon") {
    const coords = geom.coordinates;
    // Inline check for bbox polygon (5-point rectangular ring)
    if (
      Array.isArray(coords) &&
      coords.length === 1 &&
      Array.isArray(coords[0]) &&
      coords[0].length === 5
    ) {
      const ring = coords[0];
      let isRect = true;
      for (const pt of ring) {
        if (!Array.isArray(pt) || pt.length !== 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          isRect = false;
          break;
        }
      }
      if (isRect) {
        const [w, s] = ring[0] as [number, number];
        const [e, s2] = ring[1] as [number, number];
        const [e2, n] = ring[2] as [number, number];
        const [w2, n2] = ring[3] as [number, number];
        const [w3, s3] = ring[4] as [number, number];
        if (w === w2 && w === w3 && e === e2 && s === s2 && s === s3 && n === n2) {
          // Verified bbox polygon - extract bbox
          // Use non-null assertions since we verified the structure above
          const lons = [ring[0]![0], ring[1]![0], ring[2]![0], ring[3]![0]];
          const lats = [ring[0]![1], ring[1]![1], ring[2]![1], ring[3]![1]];
          const west = Math.min(...lons);
          const south = Math.min(...lats);
          const east = Math.max(...lons);
          const north = Math.max(...lats);
          return classifyBbox(west, south, east, north);
        }
      }
    }
  }

  // 5. Check for bbox in properties (common in Sextant/ODATIS/EDMED)
  const propBbox = props.bbox || props.boundingBox || props.extent;
  if (Array.isArray(propBbox) && propBbox.length === 4) {
    const [west, south, east, north] = propBbox as number[];
    if (Number.isFinite(west) && Number.isFinite(south) && Number.isFinite(east) && Number.isFinite(north)) {
      return classifyBbox(west, south, east, north);
    }
  }

  // 6. Fallback to properties lat/lon
  const rawLat = props.lat ?? props.latitude ?? props.y;
  const rawLon = props.lon ?? props.longitude ?? props.x;
  const lat = rawLat == null || rawLat === "" ? NaN : Number(rawLat);
  const lon = rawLon == null || rawLon === "" ? NaN : Number(rawLon);
  if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
    return {
      kind: "point",
      lat,
      lon,
      bbox: [lon, lat, lon, lat],
      extentDescription: null,
    };
  }

  // 7. Unknown - no usable coordinates
  return {
    kind: "unknown",
    lat: NaN,
    lon: NaN,
    bbox: null,
    extentDescription: null,
  };
}

/**
 * Classifies a bounding box as point/local or broad.
 * Threshold: 2 degrees in either direction.
 */
function classifyBbox(west: number, south: number, east: number, north: number): ScienceGeometryInfo {
  const latSpan = north - south;
  const lonSpan = east - west;
  const isBroad = latSpan > 2 || lonSpan > 2;

  // Format extent description
  const formatCoord = (val: number, isLat: boolean) => {
    const abs = Math.abs(val);
    const dir = isLat ? (val >= 0 ? "N" : "S") : (val >= 0 ? "E" : "W");
    return `${abs.toFixed(2)}°${dir}`;
  };

  const extentDescription = `${formatCoord(west, false)}–${formatCoord(east, false)}, ${formatCoord(south, true)}–${formatCoord(north, true)}`;

  if (isBroad) {
    return {
      kind: "broad_bbox",
      lat: NaN,
      lon: NaN,
      bbox: [west, south, east, north],
      extentDescription,
    };
  } else {
    // Small bbox - use center as point
    const lat = (south + north) / 2;
    const lon = (west + east) / 2;
    return {
      kind: "point",
      lat,
      lon,
      bbox: [west, south, east, north],
      extentDescription,
    };
  }
}

/**
 * Checks if a science item has a valid point coordinate for coastal card.
 */
export function hasValidPointForCoastalCard(feature: {
  geometry?: { type: string; coordinates: unknown } | null;
  properties?: Record<string, unknown>;
}): boolean {
  const info = classifyScienceGeometry(feature);
  return info.kind === "point";
}

/**
 * Gets the coordinate for a science item if it has a valid point.
 * Returns { lat, lon } or null if broad bbox or unknown.
 */
export function getSciencePoint(feature: {
  geometry?: { type: string; coordinates: unknown } | null;
  properties?: Record<string, unknown>;
}): { lat: number; lon: number } | null {
  const info = classifyScienceGeometry(feature);
  if (info.kind === "point") {
    return { lat: info.lat, lon: info.lon };
  }
  return null;
}