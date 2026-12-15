import { afterEach, describe, expect, it, vi } from "vitest";
import { clearEoTokenCacheForTests } from "./eo-credentials.server";
import { createEoSummaryRelay } from "./eo-summary-route.server";
import { createMemoryRelayStore } from "./relay-store";
import { underKeelClearance, type UnderKeelInput } from "./tide-window";
import { assessChannelDepth } from "./port-resilience";
import {
  CDSE_STAC_SEARCH_URL,
  evaluateOpticalWaterQuality,
  queryCdseCoastalSummary,
} from "./cdse-relay.server";
import {
  NASA_COASTAL_COLLECTIONS,
  queryNasaCoastalSummary,
  shouldUnlockWahl2015Cascade,
  WAHL_2015_CASCADE_SPEC,
} from "./nasa-relay.server";
import {
  buildCopernicusCdseNotebookJson,
  buildNasaEarthaccessNotebookJson,
} from "./eo-repro-notebooks";

afterEach(() => {
  vi.unstubAllEnvs();
  clearEoTokenCacheForTests();
});

describe("CDSE + NASA relays & reproducibility notebooks", () => {
  it("refuses cloudy Sentinel-2 optical scenes below 20% clear water", () => {
    const res = evaluateOpticalWaterQuality({
      validWaterFraction: 0.12,
      cloudCoverPct: 88,
      ndtiP50: 0.15,
      ndciP50: 0.04,
      faiP90: 0.02,
      sceneId: "S2_CLOUDY",
      observedAtUtc: "2026-12-03T15:00:00Z",
    });
    expect(res.accepted).toBe(false);
    expect(res.reason).toBe("cloud_cover");
    expect(res.optical.ndtiP50).toBeNull();
  });

  it("covers all 20 coastal NASA mission families and unlocks Wahl et al. (2015) only with measured rainfall", async () => {
    expect(NASA_COASTAL_COLLECTIONS.length).toBeGreaterThanOrEqual(20);
    expect(
      shouldUnlockWahl2015Cascade({ hasStormSurgeFact: true, measuredPrecip24hMm: null }),
    ).toBe(false);
    expect(
      shouldUnlockWahl2015Cascade({ hasStormSurgeFact: true, measuredPrecip24hMm: 14.6 }),
    ).toBe(true);
    expect(WAHL_2015_CASCADE_SPEC.doi).toContain("10.1038/nclimate2736");

    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
    const nasa = await queryNasaCoastalSummary(18.4598, -66.0876, {
      allowFixtureFallback: true,
      fetchImpl,
    });
    expect(nasa.status).toBe("ok");
    expect(nasa.cmrGranules.some((g) => g.collectionShortName === "TEMPO_NO2_L2")).toBe(true);

    const cdse = await queryCdseCoastalSummary(43.2951, 5.3744, {
      fetchImpl,
      hasLocalUsgsGauge: false,
      allowFixtureFallback: true,
    });
    expect(cdse.glofasContext?.kind).toBe("modeled_reanalysis");
  });

  it("uses the clear-water pixel mask, ignores scene-wide cloud as a proxy and caches validated reads", async () => {
    vi.stubEnv("CDSE_CLIENT_ID", "test-client");
    vi.stubEnv("CDSE_CLIENT_SECRET", "test-only");
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(init?.redirect).toBe("manual");
      if (url.hostname === "identity.dataspace.copernicus.eu")
        return Response.json({ access_token: "test-token" });
      if (url.pathname.endsWith("/search"))
        return Response.json({
          features: [
            {
              id: "S2",
              collection: "sentinel-2-l2a",
              properties: { datetime: "2026-12-03T12:00:00Z", "eo:cloud_cover": 1 },
            },
          ],
        });
      expect(url.pathname).toBe("/api/v1/statistics");
      expect(JSON.parse(String(init?.body)).aggregation.evalscript).toContain("s.SCL === 6");
      return Response.json({
        data: [
          {
            outputs: {
              ndti: {
                bands: {
                  B0: {
                    stats: { sampleCount: 100, noDataCount: 81, percentiles: { "50.0": 0.15 } },
                  },
                },
              },
            },
          },
        ],
      });
    });
    const relay = createEoSummaryRelay("cdse", createMemoryRelayStore(), fetchImpl);
    const url = "https://app.test/api/cdse-summary?lat=43.2951&lon=5.3744";
    expect((await relay(new Request(url, { method: "POST" }))).status).toBe(405);
    expect((await relay(new Request(url + "&lat=1"))).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
    const first = await relay(new Request(url));
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=86400");
    expect(await first.json()).toMatchObject({
      reason: "cloud_cover",
      sentinel2Optical: {
        validWaterFraction: 0.19,
        cloudCoverPct: 1,
        ndtiP50: null,
        ndciP50: null,
        faiP90: null,
      },
    });
    await relay(new Request(url));
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("returns the latest STAC scene when Sentinel Hub statistics are unavailable", async () => {
    vi.stubEnv("CDSE_CLIENT_ID", "test-client");
    vi.stubEnv("CDSE_CLIENT_SECRET", "test-only");
    vi.stubEnv("CDSE_USERNAME", "");
    vi.stubEnv("CDSE_PASSWORD", "");
    let searches = 0;
    const store = createMemoryRelayStore();
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "identity.dataspace.copernicus.eu") {
        return Response.json({ access_token: "test-token", expires_in: 600 });
      }
      if (url.href === CDSE_STAC_SEARCH_URL) {
        searches += 1;
        const headers = init?.headers as Record<string, string>;
        const body = JSON.parse(String(init?.body)) as { collections: string[] };
        expect(body.collections).toHaveLength(1);
        if (searches === 1) {
          expect(headers["Authorization"]).toBe("Bearer test-token");
          return new Response("unauthorized", { status: 401 });
        }
        expect(headers["Authorization"]).toBeUndefined();
        return Response.json({
          features: [
            {
              id: "S2_OLDER",
              collection: "sentinel-2-l2a",
              properties: { datetime: "2026-11-01T12:00:00Z", "eo:cloud_cover": 4 },
            },
            {
              id: "S2_LATEST",
              collection: "sentinel-2-l2a",
              properties: { datetime: "2026-12-12T15:06:59.024000Z", "eo:cloud_cover": 10.71 },
            },
            {
              id: "S1_LATEST",
              collection: "sentinel-1-grd",
              properties: {
                datetime: "2026-12-12T22:27:45.092133Z",
                "sar:polarizations": ["VV", "VH"],
              },
            },
          ],
        });
      }
      expect(url.pathname).toBe("/api/v1/statistics");
      return new Response("statistics failed", { status: 500 });
    });
    const relay = createEoSummaryRelay("cdse", store, fetchImpl);
    const response = await relay(
      new Request("https://app.test/api/cdse-summary?lat=18.4655&lon=-66.1057"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      status: "ok",
      provenanceMode: "live",
      sentinel2Optical: {
        sceneId: "S2_LATEST",
        observedAtUtc: "2026-12-12T15:06:59.024000Z",
        validWaterFraction: null,
        cloudCoverPct: 10.71,
        ndtiP50: null,
        ndciP50: null,
        faiP90: null,
      },
      sentinel1Sar: {
        sceneId: "S1_LATEST",
        observedAtUtc: "2026-12-12T22:27:45.092133Z",
        polarization: "VV+VH",
        allWeatherSurfaceNote:
          "All-weather C-band SAR pass catalogued (undifferentiated roughness/slick context).",
      },
      sentinel3And5p: {
        olciTsmNnGPerM3: null,
        tropomiAerAi: null,
        tropomiNo2MolPerM2: null,
        observedAtUtc: null,
      },
      glofasContext: null,
    });
    expect(searches).toBe(3);
    expect(await store.get("eo-summary-v1:cdse:18.4655:-66.1057")).toBeUndefined();
    expect(fetchImpl.mock.calls.some((call) => String(call[0]).includes("/catalog/"))).toBe(false);
  });

  it("reports a public catalogue refusal as an upstream error, not a login failure", async () => {
    vi.stubEnv("CDSE_CLIENT_ID", "test-client");
    vi.stubEnv("CDSE_CLIENT_SECRET", "test-only");
    vi.stubEnv("CDSE_USERNAME", "");
    vi.stubEnv("CDSE_PASSWORD", "");
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "identity.dataspace.copernicus.eu") {
        return Response.json({ access_token: "test-token", expires_in: 600 });
      }
      return new Response("catalogue refused", { status: 403 });
    });
    expect(await queryCdseCoastalSummary(18.4655, -66.1057, { fetchImpl })).toMatchObject({
      status: "unavailable",
      reason: "upstream_error",
      sentinel2Optical: { sceneId: null, cloudCoverPct: null, ndtiP50: null },
      sentinel1Sar: { sceneId: null },
    });
  });

  it("uses a cdse-public password token for STAC and does not invent optical indices", async () => {
    vi.stubEnv("CDSE_CLIENT_ID", "");
    vi.stubEnv("CDSE_CLIENT_SECRET", "");
    vi.stubEnv("CDSE_USERNAME", "user@example.org");
    vi.stubEnv("CDSE_PASSWORD", "test-only");
    const collections: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "identity.dataspace.copernicus.eu") {
        expect(String(init?.body)).toContain("grant_type=password");
        expect(String(init?.body)).toContain("client_id=cdse-public");
        return Response.json({ access_token: "test-token", expires_in: 600 });
      }
      expect(url.href).toBe(CDSE_STAC_SEARCH_URL);
      const body = JSON.parse(String(init?.body)) as { collections: string[] };
      collections.push(body.collections[0] ?? "");
      return Response.json({
        features: [
          {
            id: "S2_MRS",
            collection: "sentinel-2-l2a",
            properties: { datetime: "2026-12-14T10:33:49.024000Z", "eo:cloud_cover": 38.58 },
          },
        ],
      });
    });
    expect(await queryCdseCoastalSummary(43.2965, 5.3698, { fetchImpl })).toMatchObject({
      status: "ok",
      provenanceMode: "live",
      sentinel2Optical: {
        sceneId: "S2_MRS",
        observedAtUtc: "2026-12-14T10:33:49.024000Z",
        validWaterFraction: null,
        cloudCoverPct: 38.58,
        ndtiP50: null,
        ndciP50: null,
        faiP90: null,
      },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(collections.sort()).toEqual(["sentinel-1-grd", "sentinel-2-l2a"]);
  });

  it("fails closed when credentials are missing", async () => {
    for (const key of [
      "EARTHDATA_TOKEN",
      "EARTHDATA_USERNAME",
      "EARTHDATA_PASSWORD",
      "CDSE_CLIENT_ID",
      "CDSE_CLIENT_SECRET",
      "CDSE_USERNAME",
      "CDSE_PASSWORD",
    ]) {
      vi.stubEnv(key, "");
    }
    const fetchImpl = vi.fn<typeof fetch>();
    for (const query of [queryNasaCoastalSummary, queryCdseCoastalSummary]) {
      expect(await query(18, -66, { fetchImpl })).toMatchObject({
        status: "unavailable",
        reason: "credentials_not_configured",
      });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses an IMERG grid cell and keeps POWER precipitation outside the measured field", async () => {
    vi.stubEnv("EARTHDATA_TOKEN", "test-only");
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (url.hostname === "power.larc.nasa.gov") {
        const date = url.searchParams.get("start")!;
        return Response.json({
          properties: { parameter: { WS10M: { [date]: 6.4 }, PRECTOTCORR: { [date]: 999 } } },
        });
      }
      if (url.hostname === "gpm1.gesdisc.eosdis.nasa.gov") {
        expect(url.search).toBe("?precipitation[0][1140][1080]");
        expect(init?.headers).toEqual({ authorization: "Bearer test-only" });
        return new Response("Dataset {} sample;\n-----\nprecipitation[0][0], 14.6\n");
      }
      const day = url.searchParams.get("temporal")?.slice(0, 10);
      if (url.searchParams.get("short_name") === "GPM_3IMERGDE" && day) {
        return Response.json({
          feed: {
            entry: [
              {
                links: [
                  {
                    href: `https://gpm1.gesdisc.eosdis.nasa.gov/opendap/GPM_L3/GPM_3IMERGDE.07/${day.slice(0, 4)}/${day.slice(5, 7)}/3B-DAY-E.MS.MRG.3IMERG.${day.replaceAll("-", "")}-S000000-E235959.V07B.nc4.html`,
                  },
                ],
              },
            ],
          },
        });
      }
      return Response.json({});
    });
    expect(await queryNasaCoastalSummary(18, -66, { fetchImpl })).toMatchObject({
      status: "ok",
      powerAndPrecip: {
        wind10mMs: 6.4,
        precip24hMm: 14.6,
        precipSource: "GPM_IMERG_DAILY",
        kind: "measured",
      },
    });
  });

  it("rejects ICESat-2 ATL24 for M11 channel depth and Captain UKC", () => {
    const source = { source: { product: "ATL24" } };
    expect(assessChannelDepth(source)).toMatchObject({ code: "ICESAT2_FORBIDDEN", depthM: null });
    // Untrusted input: `source` arrives as an object here, not the declared string.
    expect(
      underKeelClearance({
        chartSoundingM: 5,
        tideM: 0,
        draftM: 2,
        marginM: 0.5,
        negativeSurgeM: 0,
        ...source,
      } as unknown as UnderKeelInput),
    ).toMatchObject({ code: "ICESAT2_FORBIDDEN", clearanceM: null });
  });

  it("generates deterministic nbformat v4 notebooks with zero secret strings", () => {
    const params = {
      placeName: "Club Nautico de San Juan",
      lat: 18.45983,
      lon: -66.08759,
      generatedAtUtc: "2026-12-05T00:00:00Z",
    };
    const cdseNb = JSON.parse(buildCopernicusCdseNotebookJson(params));
    const nasaNb = JSON.parse(buildNasaEarthaccessNotebookJson(params));
    expect(cdseNb.nbformat).toBe(4);
    expect(nasaNb.nbformat).toBe(4);
    expect(JSON.stringify(cdseNb)).not.toMatch(/CLIENT_SECRET|PASSWORD|Bearer /);
    expect(JSON.stringify(nasaNb)).not.toMatch(/EARTHDATA_TOKEN|NASA_API_KEY/);
  });
});
