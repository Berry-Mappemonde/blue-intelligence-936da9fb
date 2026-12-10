import { biOverlayNotice, shouldShowBiOverlay } from "../useBiOverlay";

describe("shouldShowBiOverlay", () => {
  test("stays on for projects when the user left the overlay enabled", () => {
    expect(
      shouldShowBiOverlay({
        overlayOn: true,
        nauticalAllowed: true,
        mode: "projects",
      }),
    ).toBe(true);
  });

  test("turns off in climatology so July Hs and cyclone tracks can paint", () => {
    expect(
      shouldShowBiOverlay({
        overlayOn: true,
        nauticalAllowed: true,
        mode: "climatology",
      }),
    ).toBe(false);
  });

  test("stays off when the overlay toggle or nautical consent is off", () => {
    expect(
      shouldShowBiOverlay({
        overlayOn: false,
        nauticalAllowed: true,
        mode: "projects",
      }),
    ).toBe(false);
    expect(
      shouldShowBiOverlay({
        overlayOn: true,
        nauticalAllowed: false,
        mode: "projects",
      }),
    ).toBe(false);
  });
});

describe("biOverlayNotice", () => {
  test("names a missing archive, and a MapLibre zoom below the archive minimum", () => {
    expect(biOverlayNotice({ ok: false, minZoom: null, zoom: 2, enabled: true })).toBe(
      "unavailable",
    );
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 2, enabled: true })).toBe("zoom");
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 5.9, enabled: true })).toBe("zoom");
    // Leaflet 6 is MapLibre 5, so the archive minimum 6 is not drawn yet.
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 6, enabled: true })).toBe("zoom");
  });

  test("stays quiet when MapLibre can draw, or when the layer is off for another reason", () => {
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 7, enabled: true })).toBe(null);
    expect(biOverlayNotice({ ok: true, minZoom: 0, zoom: 2, enabled: true })).toBe(null);
    expect(biOverlayNotice({ ok: true, minZoom: null, zoom: 2, enabled: true })).toBe(null);
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 2, enabled: false })).toBe(null);
  });

  test("does not call the file unavailable while the layer is switched off", () => {
    expect(biOverlayNotice({ ok: false, enabled: false })).toBe(null);
    expect(biOverlayNotice({ ok: false, minZoom: null, zoom: 2, enabled: false })).toBe(null);
    expect(biOverlayNotice({ ok: false, enabled: true })).toBe("unavailable");
  });
});
