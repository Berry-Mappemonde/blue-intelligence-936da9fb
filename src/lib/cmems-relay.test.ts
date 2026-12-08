import { describe, expect, it, vi } from "vitest";
import { assertCmemsPointUpstream, CMEMS_COASTAL_SDB_LAYER } from "./bi-relay-policy";
import { buildEoWmtsCatalog } from "./cmems-gibs-catalog";
import { createCmemsPointRelay } from "./cmems-point-route.server";
import { convertOxygenMmolM3ToMgL, queryCmemsPointSummary } from "./cmems-relay.server";
import { createMemoryRelayStore } from "./relay-store";

const RETIRED_CMEMS_SDB_LAYER =
  "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001/cmems_obs-sdb_glo_phy_comp_my_100m-l4-s2_static/elevation";
const app = "https://app.test";

describe("cmems-relay & catalog", () => {
  it("exposes 4 CMEMS and 4 NASA GIBS layers with overzoom to 19 and explicit UTC date", () => {
    const catalog = buildEoWmtsCatalog("2026-12-04");
    expect(catalog).toHaveLength(8);
    expect(catalog.every((c) => c.maxZoom === 19 && c.notForNavigation)).toBe(true);
    expect(catalog.find((c) => c.id === "gibs-imerg-precip")?.urlTemplate).toContain("2026-12-04");
  });

  it.each([null, "", "  ", undefined])(
    "reports missing GetFeatureInfo value %j as no data",
    async (value) => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ value }));
      const summary = await queryCmemsPointSummary(18.4598, -66.0876, { fetchImpl });
      expect(summary).toMatchObject({ available: false, reason: "no_data" });
      expect(summary.depthM).toBeNull();
      expect(summary.sdb100m.depthMslMeters).toBeNull();
    },
  );

  it("preserves a numeric zero and leaves missing uncertainty null", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        features: [{ properties: { value: 0, uncertainty: null } }],
      }),
    );
    const summary = await queryCmemsPointSummary(18.4598, -66.0876, { fetchImpl });
    expect(summary).toMatchObject({
      available: true,
      depthM: 0,
      sdb100m: { uncertaintyMeters: null },
    });
  });

  it("reads a negative height as depth and rejects the retired elevation layer", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        features: [{ properties: { value: -3.37 } }],
      }),
    );
    const summary = await queryCmemsPointSummary(18.45894444444445, -66.11641666666667, {
      fetchImpl,
    });
    expect(summary).toMatchObject({
      status: "ok",
      provenanceMode: "live",
      available: true,
      depthM: 3.37,
      sdb100m: { depthMslMeters: 3.37, uncertaintyMeters: null, notForNavigation: true },
    });
    expect(summary.depthM).not.toBe(4.8);
    const upstream = String(fetchImpl.mock.calls[0]?.[0]);
    expect(assertCmemsPointUpstream(upstream).searchParams.get("LAYER")).toBe(
      CMEMS_COASTAL_SDB_LAYER,
    );
    expect(upstream).not.toContain("static/elevation");
    const retired = upstream.replaceAll(
      encodeURIComponent(CMEMS_COASTAL_SDB_LAYER),
      encodeURIComponent(RETIRED_CMEMS_SDB_LAYER),
    );
    expect(() => assertCmemsPointUpstream(retired)).toThrow(/not allowlisted/);
    const tile =
      buildEoWmtsCatalog().find((layer) => layer.id === "cmems-sdb-100m")?.urlTemplate ?? "";
    const tileUrl = new URL(
      tile.replaceAll("{z}", "1").replaceAll("{y}", "1").replaceAll("{x}", "1"),
    );
    expect(tileUrl.searchParams.get("LAYER")).toBe(CMEMS_COASTAL_SDB_LAYER);
  });

  it("returns 200 no_data when the coastal mask value is null and does not publish the 4.8 m fixture", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        features: [{ properties: { value: null } }],
      }),
    );
    const relay = createCmemsPointRelay(createMemoryRelayStore(), fetchImpl);
    const response = await relay(
      new Request(`${app}/api/cmems-point?lat=18.45894444444445&lon=-66.11641666666667`),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      status: "outside_coastal_sdb_mask",
      reason: "no_data",
      provenanceMode: "live",
      available: false,
      depthM: null,
      sdb100m: { depthMslMeters: null, uncertaintyMeters: null },
    });
    expect(body.depthM).not.toBe(4.8);
    expect(body.sdb100m.depthMslMeters).not.toBe(4.8);
  });

  it("keeps an upstream failure as 502 instead of substituting the recorded fixture", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("upstream", { status: 400 }));
    const relay = createCmemsPointRelay(createMemoryRelayStore(), fetchImpl);
    const response = await relay(
      new Request(`${app}/api/cmems-point?lat=18.45894444444445&lon=-66.11641666666667`),
    );
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error).toMatchObject({ code: "UPSTREAM_OUTAGE", retryable: true });
    expect(JSON.stringify(body)).not.toContain("4.8");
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
