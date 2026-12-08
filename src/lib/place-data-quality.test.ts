import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { projectMarinas } from "./marina-snapshot";
import { isHarbourOfficeMarinaName } from "./marina-eligibility";
import {
  MARINA_CATALOGUE_SOURCE_URL,
  MARINA_HARBOUR_OFFICE_ALREADY_UNCOUNTED,
  MARINA_HARBOUR_OFFICE_EXCLUSIONS,
  MARINA_PUBLISHED_FEATURE_COUNT,
  MARINA_WORLD_TOTAL,
} from "./marina-catalogue";
import { buildPlaceSnapshot } from "./place-snapshots";
import { PORT_COORDINATE_FIXES } from "./port-coordinates";
import { dedupePortFeatures, portDedupKey } from "./port-dedup";
import type { PlaceFeature } from "./places";

const point = (
  id: string,
  name: string,
  lon: number,
  lat: number,
  extra: Record<string, unknown> = {},
): PlaceFeature => ({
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
        point("node/2093615690", "Autorités portuaires", -62.8499514, 17.8978372, {
          osm_id: "node/2093615690",
        }),
        point("node/1", "Frigate Bay Marina", -62.6870666, 17.2790269, { osm_id: "node/1" }),
      ],
    });
    expect(excluded.map((f) => f.properties["id"])).toEqual(["node/1"]);
    const bundled = JSON.parse(readFileSync("public/data/places-v1/pr-usvi/marina.json", "utf8"));
    expect(
      bundled.features.some(
        (f: { properties: { name?: string } }) => f.properties.name === "Autorités portuaires",
      ),
    ).toBe(false);
  });
});

describe("world marina catalogue total", () => {
  it("matches the published collection after the harbour-office exclusion", () => {
    expect(MARINA_CATALOGUE_SOURCE_URL).toBe("https://blueintelligence.online/api/marinas");
    expect(MARINA_WORLD_TOTAL).toBe(31_764);
    expect(MARINA_PUBLISHED_FEATURE_COUNT - MARINA_HARBOUR_OFFICE_EXCLUSIONS.length).toBe(
      MARINA_WORLD_TOTAL,
    );
    const gap = MARINA_HARBOUR_OFFICE_EXCLUSIONS.filter(
      (office) => office.id !== MARINA_HARBOUR_OFFICE_ALREADY_UNCOUNTED,
    );
    expect(gap).toHaveLength(15);
    for (const office of MARINA_HARBOUR_OFFICE_EXCLUSIONS)
      expect(isHarbourOfficeMarinaName(office.name)).toBe(true);
    const bundled = JSON.parse(readFileSync("public/data/places-v1/world/marina.json", "utf8"));
    expect(bundled.snapshot.total).toBe(MARINA_WORLD_TOTAL);
    expect(bundled.snapshot.returned).toBe(bundled.features.length);
    const ids = new Set(
      bundled.features.map((feature: { properties: { id?: string } }) => feature.properties.id),
    );
    for (const office of MARINA_HARBOUR_OFFICE_EXCLUSIONS) expect(ids.has(office.id)).toBe(false);
    const projected = buildPlaceSnapshot(
      {
        features: [
          ...MARINA_HARBOUR_OFFICE_EXCLUSIONS.map((office) =>
            point(office.id, office.name, office.lon, office.lat),
          ),
          point("node/1", "Frigate Bay Marina", -62.6870666, 17.2790269),
        ],
      },
      "marina",
      "world",
      "2026-12-07T06:19:59.506Z",
    );
    expect(projected.snapshot.total).toBe(1);
    expect(projected.features.map((feature) => feature.properties["id"])).toEqual(["node/1"]);
  });
});

describe("port catalogue deduplication", () => {
  it("collapses same-name same-coordinate duplicates and keeps the richer record", () => {
    const dupA = point(
      "05fd3a23-f9ff-41f1-a2ef-4aa9ed4e0d2c",
      "ACI Marina Umag",
      13.515207,
      45.4394588,
      {
        mrgid: 50167,
        validated: true,
        source_urls: ["https://example.test/a"],
      },
    );
    const dupB = point(
      "57b9d410-51db-44ba-9ae1-000e7426fc66",
      "ACI Marina Umag",
      13.515207,
      45.4394588,
      {
        mrgid: 5673,
        validated: true,
        source_urls: ["https://example.test/b"],
      },
    );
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
    const umag = bundled.features.filter(
      (f: { properties: { name?: string } }) => f.properties.name === "ACI Marina Umag",
    );
    expect(umag).toHaveLength(1);
    const rebuilt = buildPlaceSnapshot(
      {
        features: bundled.features.filter(
          (f: { properties: { id?: string } }) => !String(f.properties.id).startsWith("cbp-101-3:"),
        ),
      },
      "port",
      "world",
      "2026-12-07T00:00:00.000Z",
    );
    const rebuiltUmag = rebuilt.features.filter((f) => f.properties["name"] === "ACI Marina Umag");
    expect(rebuiltUmag).toHaveLength(1);
  });

  it("merges alias rows and keeps one name at one coordinate", () => {
    const hercule = [
      point(
        "20530600-a0de-4183-ba2c-ecb556c738b6",
        "Monaco - Port de la Condamine (Port Hercule)",
        9.4304477,
        42.2803146,
        {
          validated: true,
          source_urls: [
            "https://www.douane.gouv.fr/particuliers/vous-naviguez/vous-naviguez-en-provenance-ou-destination-dun-pays-non-membre-de",
          ],
          mrgid: 5677,
        },
      ),
      point(
        "1c7e4827-23b7-4eb0-9a25-c2cd1cc0e9d5",
        "Monaco – Port de la Condamine (Port Hercule)",
        9.4304477,
        42.2803146,
        {
          validated: false,
          source_urls: [
            "https://www.douane.gouv.fr/particuliers/vous-naviguez/vous-naviguez-en-provenance-ou-destination-dun-pays-non-membre-de",
          ],
          mrgid: 48976,
        },
      ),
    ];
    const sao = [
      point(
        "5cf24c1f-0dbf-4fa0-826d-11171e2b1049",
        "Porto de São Tomé (Baía de Ana Chaves)",
        6.7313031,
        0.3389242,
        {
          validated: true,
          source_urls: ["https://stp.gov.st/ministerios_detail?id=sqyivowlh1xghotej425vtre"],
          mrgid: 8397,
        },
      ),
      point("4bd4d277-a27a-467d-b5ff-c9104d28f716", "Port of São Tomé", 6.7313031, 0.3389242, {
        validated: false,
        source_urls: ["https://stp.gov.st/ministerios_detail?id=sqyivowlh1xghotej425vtre"],
        mrgid: 21797,
      }),
    ];
    const built = buildPlaceSnapshot(
      { features: [...hercule, ...sao] },
      "port",
      "world",
      "2026-12-07T06:19:48.585Z",
    );
    const names = built.features.map((feature) => feature.properties["name"]);
    expect(names.filter((name) => String(name).includes("Hercule"))).toEqual([
      "Monaco - Port de la Condamine (Port Hercule)",
    ]);
    expect(
      names.filter(
        (name) => String(name).includes("São Tomé") || String(name).includes("Sao Tome"),
      ),
    ).toEqual(["Porto de São Tomé (Baía de Ana Chaves)"]);
    const kept = built.features.find((feature) =>
      String(feature.properties["name"]).includes("Hercule"),
    );
    expect(kept?.geometry.coordinates).toEqual([
      PORT_COORDINATE_FIXES["20530600-a0de-4183-ba2c-ecb556c738b6"]?.lon,
      PORT_COORDINATE_FIXES["20530600-a0de-4183-ba2c-ecb556c738b6"]?.lat,
    ]);
    expect(kept?.properties["source_urls"]).toEqual(hercule[0]?.properties["source_urls"]);
    expect(built.snapshot.truncated).toBe(false);
    expect(built.snapshot.returned).toBe(built.snapshot.total);
  });

  it("has no duplicate name-and-coordinate pairs and returns every bundled world port", () => {
    const bundled = JSON.parse(readFileSync("public/data/places-v1/world/port.json", "utf8"));
    expect(bundled.snapshot.truncated).toBe(false);
    expect(bundled.snapshot.returned).toBe(bundled.features.length);
    expect(bundled.snapshot.total).toBe(bundled.features.length);
    expect(bundled.snapshot.total).toBe(1277);
    const keys = bundled.features.map((feature: PlaceFeature) => portDedupKey(feature));
    expect(new Set(keys).size).toBe(keys.length);
    const hercule = bundled.features.filter((feature: { properties: { name?: string } }) =>
      String(feature.properties.name).includes("Hercule"),
    );
    expect(hercule).toHaveLength(1);
    expect(hercule[0].geometry.coordinates).toEqual([7.4267385, 43.735156]);
    const sao = bundled.features.filter((feature: { properties: { name?: string } }) =>
      String(feature.properties.name).includes("São Tomé"),
    );
    expect(sao).toHaveLength(1);
  });
});
