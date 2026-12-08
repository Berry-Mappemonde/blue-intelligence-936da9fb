import {
  BI_OVERLAY_SOURCE_ID,
  absoluteOverlayUrl,
  overlayPmtilesHref,
  overlayStyle,
  overlayUrlFromEnv,
} from "../overlaySpec";

describe("overlaySpec", () => {
  test("URL: overrides cannot bypass the same-origin relay", () => {
    expect(overlayUrlFromEnv({})).toBe("/tiles/bi-overlay/current.pmtiles");
    expect(overlayUrlFromEnv({ VITE_BI_OVERLAY_URL: "https://example.test/w.pmtiles" })).toBe(
      "/tiles/bi-overlay/current.pmtiles",
    );
    expect(() =>
      absoluteOverlayUrl("https://blueintelligence.online/tiles/w.pmtiles", "https://bi.test"),
    ).toThrow();
  });

  test("pmtiles:// on an absolute URL", () => {
    expect(absoluteOverlayUrl("/tiles/x.pmtiles", "https://bi.test")).toBe(
      "https://bi.test/tiles/x.pmtiles",
    );
    expect(overlayPmtilesHref("/tiles/x.pmtiles", "https://bi.test")).toBe(
      "pmtiles://https://bi.test/tiles/x.pmtiles",
    );
  });

  test("MapLibre style: one source, tippecanoe layers", () => {
    const style = overlayStyle("pmtiles://https://bi.test/o.pmtiles");
    expect(style.version).toBe(8);
    expect(style.sources[BI_OVERLAY_SOURCE_ID].url).toMatch(/^pmtiles:\/\//);
    expect(style.layers.some((l) => l.type === "background")).toBe(false);
    const ids = style.layers.map((l) => l["source-layer"]);
    expect(ids).toEqual(
      expect.arrayContaining([
        "route",
        "amp",
        "projects",
        "marinas",
        "anchorages",
        "capitaineries",
        "poe",
      ]),
    );
  });
});
