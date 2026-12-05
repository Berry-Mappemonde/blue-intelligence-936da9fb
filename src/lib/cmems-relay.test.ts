import { describe, expect, it, vi } from "vitest";
import { buildEoWmtsCatalog } from "./cmems-gibs-catalog";
import { convertOxygenMmolM3ToMgL, queryCmemsPointSummary } from "./cmems-relay.server";

describe("cmems-relay & catalog", () => {
  it("exposes 4 CMEMS and 4 NASA GIBS layers with overzoom to 19 and explicit UTC date", () => {
    const catalog = buildEoWmtsCatalog("2026-12-04");
    expect(catalog).toHaveLength(8);
    expect(catalog.every((c) => c.maxZoom === 19 && c.notForNavigation)).toBe(true);
    expect(catalog.find((c) => c.id === "gibs-imerg-precip")?.urlTemplate).toContain("2026-12-04");
  });

  it.each([null, "", "  ", undefined])("reports missing GetFeatureInfo value %j as no data", async (value) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ value }));
    const summary = await queryCmemsPointSummary(18.4598, -66.0876, { fetchImpl });
    expect(summary).toMatchObject({ available: false, reason: "no_data" });
    expect(summary.depthM).toBeNull();
    expect(summary.sdb100m.depthMslMeters).toBeNull();
  });

  it("preserves a numeric zero and leaves missing uncertainty null", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      features: [{ properties: { value: 0, uncertainty: null } }],
    }));
    const summary = await queryCmemsPointSummary(18.4598, -66.0876, { fetchImpl });
    expect(summary).toMatchObject({ available: true, depthM: 0, sdb100m: { uncertaintyMeters: null } });
  });

  it("converts mmol/m3 oxygen to mg/L accurately and falls back cleanly to San Juan fixture", async () => {
    expect(convertOxygenMmolM3ToMgL(200)).toBe(6.4);
    const failFetch = vi.fn().mockRejectedValue(new Error("offline"));
    const res = await queryCmemsPointSummary(18.4598, -66.0876, {
      fetchImpl: failFetch as unknown as typeof fetch,
      allowFixtureFallback: true,
    });
    expect(res.status).toBe("ok");
    expect(res.sdb100m.depthMslMeters).toBe(4.8);
    expect(res.sdb100m.uncertaintyMeters).toBe(0.9);
    expect(res.sdb100m.notForNavigation).toBe(true);
  });
});
