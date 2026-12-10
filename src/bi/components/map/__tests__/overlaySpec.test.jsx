import {
  BI_OVERLAY_SOURCE_ID,
  absoluteOverlayUrl,
  inspectPmtilesArchive,
  overlayPmtilesHref,
  overlayStyle,
  overlayUrlFromEnv,
} from "../overlaySpec";

function archiveBytes(minZoom) {
  const bytes = new Uint8Array(127);
  bytes.set(new TextEncoder().encode("PMTiles"));
  bytes[7] = 3;
  bytes[100] = minZoom;
  bytes[101] = 14;
  return bytes;
}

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

describe("inspectPmtilesArchive", () => {
  test("reads the archive minimum zoom and rejects an HTML page", async () => {
    const bytes = archiveBytes(4);
    const real = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => bytes.buffer });
    await expect(
      inspectPmtilesArchive("https://x.test/real-overlay.pmtiles", real),
    ).resolves.toEqual({ ok: true, minZoom: 4 });
    expect(real).toHaveBeenCalledWith("https://x.test/real-overlay.pmtiles", {
      headers: { Range: "bytes=0-126" },
    });
    await inspectPmtilesArchive("https://x.test/real-overlay.pmtiles", real);
    expect(real).toHaveBeenCalledTimes(1);

    const html = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new TextEncoder().encode("<!DOCTYPE html>").buffer,
    });
    await expect(
      inspectPmtilesArchive("https://x.test/html-overlay.pmtiles", html),
    ).resolves.toEqual({ ok: false, minZoom: null });
    await expect(
      inspectPmtilesArchive("https://x.test/down-overlay.pmtiles", null),
    ).resolves.toEqual({
      ok: false,
      minZoom: null,
    });
  });
});
