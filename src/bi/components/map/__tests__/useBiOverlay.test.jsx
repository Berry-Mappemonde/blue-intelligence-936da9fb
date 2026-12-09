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
  test("names a missing archive, and a zoom below the archive minimum", () => {
    expect(biOverlayNotice({ ok: false, minZoom: null, zoom: 2 })).toBe("unavailable");
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 2 })).toBe("zoom");
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 5.9 })).toBe("zoom");
  });

  test("stays quiet when the archive can draw at this zoom", () => {
    expect(biOverlayNotice({ ok: true, minZoom: 6, zoom: 6 })).toBe(null);
    expect(biOverlayNotice({ ok: true, minZoom: 0, zoom: 2 })).toBe(null);
    expect(biOverlayNotice({ ok: true, minZoom: null, zoom: 2 })).toBe(null);
  });
});
