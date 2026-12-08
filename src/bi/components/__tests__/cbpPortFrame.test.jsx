import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dataFitBounds } from "../map/dataFit";

const snapshot = JSON.parse(readFileSync("public/data/places-v1/pr-usvi/port.json", "utf8"));

function inside(bounds, lon, lat) {
  const [[south, west], [north, east]] = bounds;
  return lat >= south && lat <= north && lon >= west && lon <= east;
}

describe("Puerto Rico + USVI port frame", () => {
  it("fits San Juan and the U.S. Virgin Islands inside the region with the existing eastern ports", () => {
    const legacy = {
      ...snapshot,
      features: snapshot.features.filter(
        (feature) => !String(feature.properties.id).startsWith("cbp-101-3:"),
      ),
    };
    const oldFit = dataFitBounds(legacy, "pr-usvi");
    const fitted = dataFitBounds(snapshot, "pr-usvi");
    const point = (name) => {
      const feature = snapshot.features.find((item) => item.properties.name === name);
      return [feature.properties.lon, feature.properties.lat];
    };
    const [sanJuanLon] = point("San Juan");
    const [aguadillaLon, aguadillaLat] = point("Aguadilla");
    expect(sanJuanLon).toBeLessThan(oldFit[0][1]);
    expect(aguadillaLon).toBe(fitted[0][1]);
    for (const name of [
      "San Juan",
      "Aguadilla",
      "Charlotte Amalie, St. Thomas",
      "Christiansted, St. Croix",
      "Frederiksted, St. Croix",
      "Cruz Bay, St. John",
      "Coral Bay, St. John",
    ]) {
      const [lon, lat] = point(name);
      expect(inside(fitted, lon, lat), name).toBe(true);
    }
    const eastern = Math.max(...legacy.features.map((feature) => feature.geometry.coordinates[0]));
    expect(fitted[1][1]).toBe(eastern);
    expect(eastern).toBeGreaterThan(-63);
    expect(aguadillaLat).toBeGreaterThan(17);
    expect(aguadillaLat).toBeLessThan(19.5);
  });
});
