import { describe, expect, it } from "vitest";
import { PROJECT_FLY_MAX_ZOOM, PROJECT_FLY_MIN_ZOOM, projectFlyZoom } from "../flyZoom";

describe("projectFlyZoom", () => {
  it("brings a world view in to a regional zoom", () => {
    expect(projectFlyZoom(2)).toBe(PROJECT_FLY_MIN_ZOOM);
  });
  it("never keeps a street-level zoom when flying to another project", () => {
    expect(projectFlyZoom(19)).toBe(PROJECT_FLY_MAX_ZOOM);
    expect(projectFlyZoom(10)).toBe(PROJECT_FLY_MAX_ZOOM);
  });
  it("keeps a zoom that is already regional", () => {
    expect(projectFlyZoom(7)).toBe(7);
  });
  it("falls back to the regional floor when the zoom is unknown", () => {
    expect(projectFlyZoom(undefined)).toBe(PROJECT_FLY_MIN_ZOOM);
    expect(projectFlyZoom(Number.NaN)).toBe(PROJECT_FLY_MIN_ZOOM);
  });
  it("stays well short of the old street-level landing", () => {
    expect(PROJECT_FLY_MAX_ZOOM).toBeLessThan(10);
  });
});
