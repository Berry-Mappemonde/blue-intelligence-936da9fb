import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { selectMarinas, type MarinaFeature } from "./marina-snapshot";
import { byMarinaListOrder, marinaListTier } from "./marina-name-rank";

const point = (id: string, name: string) => ({
  type: "Feature" as const,
  geometry: { type: "Point" as const, coordinates: [30.55, 36.52] as [number, number] },
  properties: { id, osm_id: id, name },
});

const REVIEWED = [
  ["node/10259014381", "Aire de carénage"],
  ["node/10197695318", "Anchor point with 4 bouys"],
  ["node/11816128531", "Anlegestelle Hotel Delta"],
] as const;

describe("marina list order", () => {
  it("keeps place names ahead of the word Marina, descriptive labels, and unnamed rows", () => {
    const rows = [
      point("node/1", ""),
      point("node/10259014381", "Aire de carénage"),
      point("node/2", "Marina"),
      point("node/3", "Nanny Cay"),
    ].sort(byMarinaListOrder);
    expect(rows.map((row) => row.properties.name)).toEqual([
      "Nanny Cay",
      "Marina",
      "Aire de carénage",
      "",
    ]);
    expect(marinaListTier("Nanny Cay", "node/3")).toBe(0);
    expect(marinaListTier("Marina", "node/2")).toBe(1);
    expect(marinaListTier("Aire de carénage", "node/10259014381")).toBe(2);
    expect(marinaListTier("", "node/1")).toBe(3);
  });

  it("leaves the three reviewed labels off the first page of the world snapshot", () => {
    const bundled = JSON.parse(readFileSync("public/data/places-v1/world/marina.json", "utf8")) as {
      features: MarinaFeature[];
    };
    const sorted = [...bundled.features].sort(byMarinaListOrder);
    const page = selectMarinas(bundled.features, new URLSearchParams());
    expect(page.returned).toBe(250);
    const shown = new Set(page.features.map((feature) => feature.properties["name"]));
    for (const [id, name] of REVIEWED) {
      expect(marinaListTier(name, id)).toBe(2);
      expect(shown.has(name)).toBe(false);
      expect(sorted.findIndex((feature) => feature.properties["id"] === id)).toBeGreaterThanOrEqual(
        250,
      );
    }
    expect(
      page.features.every(
        (feature) => marinaListTier(feature.properties["name"], feature.properties["id"]) === 0,
      ),
    ).toBe(true);
  });
});
