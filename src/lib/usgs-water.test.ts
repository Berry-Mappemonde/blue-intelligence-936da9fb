import { describe, it, expect } from "vitest";
import fixture from "./fixtures/usgs-01376562.json";
import {
  convertWaterValue,
  mapObservation,
  observationFreshness,
  nearestWaterSites,
  selectWaterSites,
  waterBbox,
} from "./usgs-water";
import recordedWater from "./fixtures/usgs-ny-latest-continuous.json";
import recordedSites from "./fixtures/usgs-ny-monitoring-locations.json";
import { validateWaterBbox } from "./usgs-policy";
const now = Date.parse("2026-12-02T10:00:00Z");
describe("water values and provenance", () => {
  it.each(["ft3/s", "ft^3/s", "ft³/s"])("converts discharge exactly from %s", (unit) =>
    expect(convertWaterValue("00060", "346", unit)).toEqual({
      value: 346 * 0.0283168,
      unit: "m³/s",
      rawValue: "346",
      rawUnit: unit,
    }),
  );
  it("converts gage feet exactly", () =>
    expect(convertWaterValue("00065", 1.02, "ft").value).toBe(1.02 * 0.3048));
  it("converts NAVD88 tidal feet without changing datum", () =>
    expect(convertWaterValue("62620", 2, "ft").value).toBe(2 * 0.3048));
  it.each(["00010", "00095", "63680", "00480"])("preserves other parameter units %s", (p) =>
    expect(convertWaterValue(p, 12.5, "source-unit")).toEqual({
      value: 12.5,
      unit: "source-unit",
      rawValue: 12.5,
      rawUnit: "source-unit",
    }),
  );
  it.each([null, "", "equipment", "NaN"])("never turns missing/invalid %s into zero", (raw) =>
    expect(convertWaterValue("62620", raw, "ft").value).toBeNull(),
  );
  it("exactly seven days is fresh", () =>
    expect(observationFreshness(new Date(now - 7 * 86400000).toISOString(), now)).toBe("fresh"));
  it("seven days plus one second is stale", () =>
    expect(observationFreshness(new Date(now - 7 * 86400000 - 1000).toISOString(), now)).toBe(
      "stale",
    ));
  it.each([null, "invalid"])("missing date %s is unknown", (date) =>
    expect(observationFreshness(date, now)).toBe("unknown"),
  );
  it("maps recorded Great Kills gauge without inventing a null value", () => {
    const f = fixture.response.features.find((f) => f.properties.parameter_code === "62620");
    expect(f).toBeDefined();
    if (!f) throw new Error("fixture missing");
    const o = mapObservation(f, "2026-12-02T10:07:40Z");
    expect(o).toMatchObject({
      siteId: "USGS-01376562",
      parameter: "62620",
      value: null,
      unit: "ft",
      approval: "Provisional",
      qualifiers: ["EQUIP"],
      observedAt: "2026-12-02T09:00:00.000Z",
      sourceId: "2d0f15b9bf904fbe9f3634cef0617e06",
      sourceUrl: "https://waterdata.usgs.gov/monitoring-location/USGS-01376562/",
    });
  });
  it.each(["Provisional", "Approved", "Unknown"])("preserves %s approval", (approval) =>
    expect(
      mapObservation(
        {
          properties: {
            monitoring_location_id: "USGS-01376562",
            parameter_code: "00065",
            value: 1,
            unit_of_measure: "ft",
            approval_status: approval,
          },
        },
        "now",
      )?.approval,
    ).toBe(approval),
  );
  const site = (id: string, type: string, lon: number) => ({
    id,
    properties: { id, site_type_code: type, monitoring_location_name: id },
    geometry: { coordinates: [lon, 40.544] },
  });
  it("coastal types outrank nearer stream fallback", () =>
    expect(
      nearestWaterSites(
        [site("USGS-1", "ST", -74.133), site("USGS-2", "ES", -74.15)],
        40.544,
        -74.133,
      ).map((s) => s.id),
    ).toEqual(["USGS-2"]));
  it("streams/lakes are allowed only without coastal sites", () =>
    expect(
      nearestWaterSites(
        [site("USGS-1", "ST", -74.133), site("USGS-2", "LK", -74.15)],
        40.544,
        -74.133,
      ).length,
    ).toBe(2));
  it("sorts nearest across antimeridian", () =>
    expect(
      nearestWaterSites(
        [site("USGS-1", "ES", 179.7), site("USGS-2", "ES", -179.99)],
        40.544,
        179.99,
      )[0]?.id,
    ).toBe("USGS-2"));
  it("place bbox stays 0.2 degrees and wraps safely", () =>
    expect(validateWaterBbox(waterBbox(0, 179.99).join(","))).toEqual(waterBbox(0, 179.99)));
  it("recorded 6 observations and 48 sites retain Great Kills and numeric stream gauges", () => {
    expect(recordedWater.response.features).toHaveLength(6);
    expect(recordedSites.response.features).toHaveLength(48);
    const selected = selectWaterSites(
      recordedSites.response.features,
      recordedWater.response.features,
      40.544,
      -74.133,
    );
    expect(selected.map((s) => s.id)).toContain("USGS-01376562");
    expect(selected.map((s) => s.id)).toContain("USGS-01376534");
    expect(selected.map((s) => s.id)).toContain("USGS-01376558");
    expect(selected.find((s) => s.id === "USGS-01376562")?.name).toBe(
      "GREAT KILLS HARBOR AT GREAT KILLS NY",
    );
  });
});
