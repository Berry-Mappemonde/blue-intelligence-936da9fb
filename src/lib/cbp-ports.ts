import fixtureJson from "./fixtures/cbp-port-coordinates.json";
import { type PlaceFeature } from "./places";

export const ECFR_101_3_URL =
  "https://www.ecfr.gov/current/title-19/chapter-I/part-101/section-101.3";
const EXTRACTED_AT = "2026-12-01T00:00:00Z";

export interface CbpPlottedPort {
  list: "ports-of-entry" | "service-ports";
  state: string;
  name: string;
  drawbackOffice: boolean;
  limits: string;
  lat: number;
  lon: number;
  geocode_source: string;
  geocode_note: string;
  source_urls: string[];
}

export function plottedCbpPorts(): CbpPlottedPort[] {
  return fixtureJson.ports.map((port) => {
    if (port.list !== "ports-of-entry" && port.list !== "service-ports")
      throw new Error(`Invalid CBP list ${port.list}`);
    return {
      list: port.list,
      state: port.state,
      name: port.name,
      drawbackOffice: port.drawbackOffice,
      limits: port.limits,
      lat: port.lat,
      lon: port.lon,
      geocode_source: port.geocode_source,
      geocode_note: port.geocode_note,
      source_urls: [...port.source_urls],
    };
  });
}

export function unplottedCbpPorts(): {
  list: string;
  state: string;
  name: string;
  reason: string;
}[] {
  return fixtureJson.unplotted.map((port) => ({ ...port }));
}

export function cbpPortId(state: string, name: string): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return `cbp-101-3:${slug(state)}:${slug(name)}`;
}

export function officialCbpPortFeatures(): PlaceFeature[] {
  return plottedCbpPorts().map((port) => {
    const city = port.name.split(",")[0]?.trim() || port.name;
    const properties: Record<string, unknown> = {
      id: cbpPortId(port.state, port.name),
      name: port.name,
      lat: port.lat,
      lon: port.lon,
      zone_name: port.state,
      city,
      validated: true,
      source_urls: port.source_urls,
      extracted_at: EXTRACTED_AT,
      source_bbox: [port.lon, port.lat, port.lon, port.lat],
      geocode_source: port.geocode_source,
      geocode_note: port.geocode_note,
      cbp_list: port.list,
      // The eCFR text, NOAA station list and USGS GNIS query do not publish these.
      mrgid: "unavailable",
      licence: "unavailable",
    };
    if (port.limits) properties["limits"] = port.limits;
    if (port.drawbackOffice) properties["drawback_office"] = true;
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [port.lon, port.lat] },
      properties,
    };
  });
}

export function withOfficialCbpPorts(data: unknown): unknown {
  if (!data || typeof data !== "object" || !("features" in data) || !Array.isArray(data.features))
    return data;
  const features = data.features as PlaceFeature[];
  const ids = new Set(features.map((feature) => String(feature?.properties?.["id"] ?? "")));
  const extra = officialCbpPortFeatures().filter(
    (feature) => !ids.has(String(feature.properties["id"])),
  );
  return { ...data, features: [...features, ...extra] };
}
