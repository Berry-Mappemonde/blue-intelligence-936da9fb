import { describe, expect, it } from "vitest";
import {
  createPlace,
  containsPoint,
  normalizePlaceKeyword,
  PRESETS,
  parsePlaceLink,
  resolvePreset,
  sectionTransition,
  emptySection,
  SECTION_IDS,
  type PlaceFeature,
  type PlaceType,
} from "./places";
import { placeSearchSchema } from "./place-search";

const regions = [
  { name: "PR", lon: -66.1067349, lat: 18.4567123, preset: "pr-usvi" as const },
  { name: "USVI", lon: -64.9331782, lat: 18.3359127, preset: "pr-usvi" as const },
  { name: "NYC", lon: -74.0119823, lat: 40.7136712, preset: "nyc" as const },
  { name: "World", lon: 5.3698123, lat: 43.2967812, preset: "world" as const },
];
describe("exact Place identity", () => {
  for (const region of regions)
    for (const type of ["port", "marina", "mpa"] as PlaceType[]) {
      it.each(["map", "list", "deep-link"] as const)(
        `${region.name} ${type} from %s retains exact source coordinates`,
        (source) => {
          const f: PlaceFeature = {
            type: "Feature",
            geometry: { type: "Point", coordinates: [region.lon, region.lat] },
            properties: { id: `${region.name}-${type}`, name: `${region.name} fixture` },
          };
          expect(createPlace(f, type, source)).toEqual({
            id: `${region.name}-${type}`,
            type,
            name: `${region.name} fixture`,
            lat: region.lat,
            lon: region.lon,
            bbox: [region.lon, region.lat, region.lon, region.lat],
            selectionSource: source,
          });
          expect(containsPoint(PRESETS[region.preset].bbox, region.lon, region.lat)).toBe(true);
        },
      );
    }
  it("retains a polygon's exact source anchor and geometry bounds", () => {
    const f: PlaceFeature = {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-67, 18],
            [-66, 18],
            [-66, 19],
            [-67, 18],
          ],
        ],
      },
      properties: { site_id: "reserve", lat: 18.1234567, lon: -66.7654321 },
    };
    expect(createPlace(f, "mpa", "map", { lat: 18.4, lon: -66.5 })).toMatchObject({
      id: "reserve",
      lat: 18.1234567,
      lon: -66.7654321,
      bbox: [-67, 18, -66, 19],
    });
  });
  it("uses exact clicked coordinates for an unanchored polygon", () => {
    const f: PlaceFeature = {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-67, 18],
            [-66, 19],
          ],
        ],
      },
      properties: { id: "p" },
    };
    expect(createPlace(f, "mpa", "map", { lat: 18.334455, lon: -66.554433 })).toMatchObject({
      lat: 18.334455,
      lon: -66.554433,
    });
  });
  it.each([
    [181, 18],
    [-66, 91],
    [NaN, 18],
  ])("rejects invalid coordinates %s %s", (lon, lat) => {
    expect(
      createPlace(
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [lon, lat] },
          properties: { id: "invalid" },
        },
        "port",
        "map",
      ),
    ).toBeNull();
  });
});
describe("preset bounds and deep links", () => {
  it("PR/USVI also includes Saint-Martin", () =>
    expect(containsPoint(PRESETS["pr-usvi"].bbox, -63.05, 18.07)).toBe(true));
  it("NYC excludes Puerto Rico", () =>
    expect(containsPoint(PRESETS.nyc.bbox, -66.1, 18.4)).toBe(false));
  it("World includes all regional fixtures", () => {
    for (const r of regions) expect(containsPoint(PRESETS.world.bbox, r.lon, r.lat)).toBe(true);
  });
  it("includes boundary points without expanding the region", () => {
    expect(containsPoint(PRESETS.nyc.bbox, -74.35, 40.35)).toBe(true);
    expect(containsPoint(PRESETS.nyc.bbox, -74.350001, 40.35)).toBe(false);
  });
  it("handles antimeridian bounds", () => {
    expect(containsPoint([170, -20, -170, 20], -179, 0)).toBe(true);
    expect(containsPoint([170, -20, -170, 20], 0, 0)).toBe(false);
  });
  it.each(["pr-usvi", "nyc", "world"])(
    "validates ?preset=%s without dropping unrelated params",
    (preset) => {
      expect(placeSearchSchema.parse({ preset, mode: "marinas", climo: "wind" })).toEqual({
        preset,
        place: "",
        mode: "marinas",
        climo: "wind",
      });
    },
  );
  it.each(["port:290f", "marina:node/123", "mpa:USVI-reserve"])("decodes %s", (value) => {
    expect(parsePlaceLink(value)?.id).toBe(value.slice(value.indexOf(":") + 1));
  });
  it.each(["unknown:1", "marina:", "not-a-place"])("rejects malformed place link %s", (value) =>
    expect(parsePlaceLink(value)).toBeNull(),
  );
  it("defaults invalid typed input but preserves unknown URL values for explicit resolution", () => {
    expect(placeSearchSchema.parse({ preset: 12, place: [] })).toEqual({
      preset: "world",
      place: "",
    });
    expect(placeSearchSchema.parse({ preset: "arbitrary" })["preset"]).toBe("arbitrary");
    expect(resolvePreset("arbitrary")).toBe("world");
  });
});
describe("independent place-card sections", () => {
  it.each(SECTION_IDS)("%s handles loading, ok, error, retry and no-data", () => {
    const loading = sectionTransition(emptySection(), { type: "load", requestId: 1 });
    expect(loading.status).toBe("loading");
    expect(
      sectionTransition(loading, { type: "success", requestId: 1, data: [{ id: "fixture" }] })
        .status,
    ).toBe("ok");
    const error = sectionTransition(loading, { type: "error", requestId: 1, error: "unavailable" });
    expect(error.status).toBe("error");
    const retry = sectionTransition(error, { type: "load", requestId: 2 });
    expect(retry.error).toBeNull();
    expect(sectionTransition(retry, { type: "success", requestId: 2, data: [] }).status).toBe(
      "no-data",
    );
  });
  it("ignores late results from the previous selection", () => {
    const state = sectionTransition(emptySection(), { type: "load", requestId: 2 });
    expect(sectionTransition(state, { type: "success", requestId: 1, data: [1] })).toBe(state);
  });
  it("one provider error does not alter another slot", () => {
    const water = sectionTransition(emptySection(), { type: "load", requestId: 1 });
    const papers = emptySection();
    expect(sectionTransition(water, { type: "error", requestId: 1, error: "timeout" }).status).toBe(
      "error",
    );
    expect(papers.status).toBe("no-data");
  });
});
describe("normalizePlaceKeyword", () => {
  it("strips one trailing facility word when at least two words remain", () => {
    expect(normalizePlaceKeyword("Road Town Jetty / Port of Road Town")).toBe("Road Town");
    expect(normalizePlaceKeyword("Pier 25 Marina")).toBe("Pier 25");
    expect(normalizePlaceKeyword("La Rochelle Port")).toBe("La Rochelle");
    expect(normalizePlaceKeyword("San Juan Harbor")).toBe("San Juan");
    expect(normalizePlaceKeyword("Great Kills Harbor")).toBe("Great Kills");
    expect(normalizePlaceKeyword("La Rochelle Port de plaisance")).toBe("La Rochelle");
    expect(normalizePlaceKeyword("Les Sables Capitainerie")).toBe("Les Sables");
  });

  it("keeps real place names whole", () => {
    for (const name of [
      "Port of Spain",
      "Marina del Rey",
      "Pearl Harbor",
      "Bar Harbor",
      "Harbour Island",
      "Marina Bay",
      "Le Port",
      "Pier Head",
      "Dock Road",
      "New York",
      "Vieux-Port",
    ])
      expect(normalizePlaceKeyword(name)).toBe(name);
  });

  it("uses the locality side of a slash name", () => {
    expect(normalizePlaceKeyword("Port de plaisance des Minimes / La Rochelle")).toBe(
      "La Rochelle",
    );
    expect(normalizePlaceKeyword("A / B")).toBe("A");
  });

  it("returns an empty string for blank input", () => {
    expect(normalizePlaceKeyword("  ")).toBe("");
    expect(normalizePlaceKeyword("")).toBe("");
    expect(normalizePlaceKeyword(" / ")).toBe("");
  });
});
