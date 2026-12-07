import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { projectMarinas } from "./marina-snapshot";
import { isHarbourOfficeMarinaName } from "./marina-eligibility";
import { buildPlaceSnapshot } from "./place-snapshots";
import { dedupePortFeatures, portDedupKey } from "./port-dedup";
import type { PlaceFeature } from "./places";

const point = (id: string, name: string, lon: number, lat: number, extra: Record<string, unknown> = {}): PlaceFeature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, name, lon, lat, ...extra },
});

describe("marina harbour-office exclusion", () => {
  it.each([
    "Autorités portuaires",
    "Port Authorities",
    "Harbour master office",
    "Harbor Master",
    "Capitainerie",
  ])("flags %s as a harbour office label", (name) => {
    expect(isHarbourOfficeMarinaName(name)).toBe(true);
  });

  it("keeps real marina names", () => {
    expect(isHarbourOfficeMarinaName("ACI Marina Umag")).toBe(false);
    expect(isHarbourOfficeMarinaName("Frigate Bay Marina")).toBe(false);
  });

  it("drops mis-tagged harbour offices from projected marinas and bundled pr-usvi snapshot", () => {
    const excluded = projectMarinas({
      features: [
        point("node/2093615690", "Autorités portuaires", -62.8499514, 17.8978372, { osm_id: "node/2093615690" }),
        point("node/1", "Frigate Bay Marina", -62.6870666, 17.2790269, { osm_id: "node/1" }),
      ],
    });
    expect(excluded.map((f) => f.properties["id"])).toEqual(["node/1"]);
    const bundled = JSON.parse(readFileSync("public/data/places-v1/pr-usvi/marina.json", "utf8"));
    expect(bundled.features.some((f: { properties: { name?: string } }) => f.properties.name === "Autorités portuaires")).toBe(false);
  });
});

describe("port catalogue deduplication", () => {
  it("collapses same-name same-coordinate duplicates and keeps the richer record", () => {
    const dupA = point("05fd3a23-f9ff-41f1-a2ef-4aa9ed4e0d2c", "ACI Marina Umag", 13.515207, 45.4394588, {
      mrgid: 50167, validated: true, source_urls: ["https://example.test/a"],
    });
    const dupB = point("57b9d410-51db-44ba-9ae1-000e7426fc66", "ACI Marina Umag", 13.515207, 45.4394588, {
      mrgid: 5673, validated: true, source_urls: ["https://example.test/b"],
    });
    expect(portDedupKey(dupA)).toBe(portDedupKey(dupB));
    const kept = dedupePortFeatures([dupB, dupA]);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.properties["id"]).toBe("05fd3a23-f9ff-41f1-a2ef-4aa9ed4e0d2c");
  });

  it("does not merge ports that only share a name", () => {
    const ny = point("cbp", "Albany", -73.7467, 42.65);
    const au = point("au", "Albany", 117.8841916, -35.028019);
    expect(dedupePortFeatures([ny, au])).toHaveLength(2);
  });

  it("dedupes the bundled world port list for ACI Marina Umag", () => {
    const bundled = JSON.parse(readFileSync("public/data/places-v1/world/port.json", "utf8"));
    const umag = bundled.features.filter((f: { properties: { name?: string } }) => f.properties.name === "ACI Marina Umag");
    expect(umag).toHaveLength(1);
    const rebuilt = buildPlaceSnapshot(
      { features: bundled.features.filter((f: { properties: { id?: string } }) => !String(f.properties.id).startsWith("cbp-101-3:")) },
      "port",
      "world",
      "2026-12-07T00:00:00.000Z",
    );
    const rebuiltUmag = rebuilt.features.filter((f) => f.properties["name"] === "ACI Marina Umag");
    expect(rebuiltUmag).toHaveLength(1);
  });
});