import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { captainV2FromSediment } from "./captain-v2-view";
import { createMemoryRelayStore } from "./relay-store";
import { assertSedimentUpstream } from "./bi-relay-policy";
import { createSedimentRelay } from "./sediment-relay.server";
import { speedRatio, waveEnergyFluxKwPerM } from "./sediment-budget";

const app = "https://app.test";
const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const jsonText = (name: string) =>
  new Response(read(name), { headers: { "content-type": "application/json" } });

function recordedFetch() {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.redirect).toBe("manual");
    const url = String(input);
    assertSedimentUpstream(url);
    if (url.startsWith("https://marine-api.open-meteo.com/"))
      return jsonText("open-meteo-marine-44065.json");
    if (url.includes("/latest-continuous/")) {
      return jsonText(
        url.includes("USGS-50048570")
          ? "usgs-lascasas-turbidity-latest.json"
          : "usgs-nyc-turbidity-latest.json",
      );
    }
    if (url.includes("/monitoring-locations/")) {
      const payload = JSON.parse(
        read(
          url.includes("50048570")
            ? "usgs-pr-monitoring-locations.json"
            : "usgs-turbidity-location-names.json",
        ),
      ) as { response?: unknown };
      return Response.json(payload.response ?? payload);
    }
    const station = /realtime2\/(\d{5})\.(txt|spec|adcp|ocean)$/.exec(new URL(url).pathname);
    const id = station?.[1];
    const suffix = station?.[2];
    const file = `ndbc-${id}-${suffix === "txt" ? "realtime2" : suffix}.txt`;
    if (id && suffix && existsSync(`src/lib/fixtures/${file}`))
      return new Response(read(file), { headers: { "content-type": "text/plain" } });
    return new Response("not published", { status: 404 });
  };
}

async function relayBody(lat: number, lon: number, preset: string) {
  const relay = createSedimentRelay(createMemoryRelayStore(), recordedFetch(), () =>
    Date.parse("2026-12-04T03:00:00Z"),
  );
  const response = await relay(
    new Request(`${app}/api/sediment-budget?lat=${lat}&lon=${lon}&preset=${preset}`),
  );
  expect(response.status).toBe(200);
  return response.json() as Promise<Record<string, unknown>>;
}

describe("captain v2 snapshots from the sediment relay", () => {
  it("keeps the NYC MM wave height null and shows measured wind and current", async () => {
    const cards = captainV2FromSediment(await relayBody(40.544, -74.133, "nyc"));
    expect(cards.swell.stationId).toBe("44065");
    expect(cards.swell.waveHeightM).toBeNull();
    expect(cards.swell.waveHeightReason).toBe("ndbc-missing");
    expect(cards.swell.periodS).toBeNull();
    expect(cards.swell.powerKwPerM).toBeNull();
    expect(cards.swell.powerReason).toBe("power-missing");
    expect(JSON.stringify(cards.swell)).not.toContain("0.8");
    expect(cards.anchor.windMps).toBe(8);
    expect(cards.anchor.windDirDeg).toBe(240);
    expect(cards.anchor.adcpMps).toBeNull();
    expect(cards.anchor.adcpReason).toBe("not-published");
    expect(cards.anchor.marineMps).toBeCloseTo(0.4 / 3.6, 8);
    expect(cards.anchor.marineRaw).toBe(0.4);
    expect(cards.anchor.marineUnit).toBe("km/h");
    expect(cards.flush.sscMgPerL).toBeNull();
    expect(cards.flush.fluxTPerDay).toBeNull();
    expect(cards.flush.fluxReason).toBe("ssc-not-in-realtime");
    expect(cards.flush.turbidity).not.toBeNull();
    expect(cards.flush.siteId).toMatch(/^USGS-\d+$/);
    if (cards.flush.dischargeM3s != null) {
      expect(cards.flush.proxy).toBeCloseTo(
        (cards.flush.turbidity ?? 0) * cards.flush.dischargeM3s,
        8,
      );
    } else {
      expect(cards.flush.proxy).toBeNull();
      expect(cards.flush.proxyReason).toBeTruthy();
    }
    expect(JSON.stringify(cards)).not.toMatch(/etopo|navigableDepth|underKeel/i);
    expect(cards.anchor).not.toHaveProperty("depthM");
  });

  it("keeps San Juan swell height null while the spectrum WVHT stays in its own field", async () => {
    const cards = captainV2FromSediment(await relayBody(18.4655, -66.1057, "pr-usvi"));
    expect(cards.swell.stationId).toBe("41053");
    expect(cards.swell.waveHeightM).toBeNull();
    expect(cards.swell.waveHeightReason).toBe("ndbc-missing");
    expect(cards.swell.swellHeightM).toBeNull();
    expect(cards.swell.swellHeightReason).toBe("ndbc-missing");
    expect(cards.swell.specWaveHeightM).toBe(1.3);
    expect(cards.swell.steepness).toBeNull();
    expect(cards.swell.steepnessRaw).toBe("VERY_STEEP");
    expect(cards.swell.powerKwPerM).toBeNull();
    expect(cards.anchor.windMps).toBe(10);
    expect(cards.anchor.adcpMps).toBe(0.14);
    expect(cards.anchor.adcpDirDeg).toBe(310);
    expect(speedRatio(cards.anchor.windMps, cards.anchor.adcpMps)).toBeCloseTo(10 / 0.14, 8);
    expect(cards.flush.siteId).toBe("USGS-50048570");
    expect(cards.flush.turbidity).toBe(28.8);
    expect(cards.flush.sscMgPerL).toBeNull();
    expect(cards.flush.proxy).toBeNull();
    expect(cards.flush.proxyReason).toBe("discharge-not-measured");
    expect(cards.flush.turbidity).not.toBe(1.3);
    expect(JSON.stringify(cards.anchor)).not.toContain('"depthM"');
  });

  it("picks 41053 for Road Town and passes the row times and distance through without filling MM", async () => {
    const cards = captainV2FromSediment(await relayBody(18.425766, -64.6230914, "pr-usvi"));
    expect(cards.swell.stationId).toBe("41053");
    // 41043 is ~296 km away, outside the 250 km cap, so 41053 (~156 km) is the nearest allowlisted buoy.
    expect(cards.swell.stationDistanceKm).toBeCloseTo(155.8, 1);
    expect(cards.swell.latestTime).toBe("2026-12-04T02:00:00.000Z");
    expect(cards.swell.specTime).toBe("2026-12-04T01:00:00.000Z");
    expect(cards.swell.waveHeightM).toBeNull();
    expect(cards.swell.periodS).toBeNull();
    // The older 01:10 realtime row has WVHT 1.3; it must not leak into the latest-row slot.
    expect(cards.swell.waveHeightReason).toBe("ndbc-missing");
    expect(cards.swell.specWaveHeightM).toBe(1.3);
    expect(cards.swell.powerKwPerM).toBeNull();
  });

  it("leaves times and distance null when the relay omits them", () => {
    const cards = captainV2FromSediment({
      ndbc: {
        ok: true,
        station: { id: "41053", name: "San Juan, PR", distanceKm: "far" },
        latest: { time: "not a time" },
        swell: null,
      },
    });
    expect(cards.swell.stationDistanceKm).toBeNull();
    expect(cards.swell.latestTime).toBeNull();
    expect(cards.swell.specTime).toBeNull();
  });

  it("derives wave power only from the named Hs and Te and drops sentinels", () => {
    const cards = captainV2FromSediment({
      etopoUsed: false,
      navigableDepthFromEtopo: 12.34,
      etopoDepthM: 450,
      ndbc: {
        ok: true,
        station: { id: "41053", name: "San Juan, PR" },
        latest: {
          waveHeightM: { value: 1, reason: null, raw: "1" },
          dominantPeriodS: { value: 10, reason: null, raw: "10" },
          windSpeedMps: { value: -999, reason: null, raw: "-999" },
          windDirDeg: { value: 80, reason: null, raw: "80" },
        },
        swell: null,
        swellReason: "not-published",
        adcp: {
          speedMps: 0.14,
          speedReason: null,
          directionDeg: { value: 310, reason: null, raw: "310" },
          depthM: 2,
        },
      },
      marine: { ok: false, code: "UPSTREAM_OUTAGE" },
      usgs: { ok: true, gauges: [], limitation: "outside-turbidity-presets" },
    });
    expect(cards.swell.powerKwPerM).toBe(waveEnergyFluxKwPerM(1, 10));
    expect(cards.swell.powerKwPerM?.toFixed(6)).toBe("4.906051");
    expect(readFileSync("matlab/sediment_wave_balance.csv", "utf8")).toContain("4.906051");
    expect(cards.anchor.windMps).toBeNull();
    expect(cards.anchor.windReason).toBe("sentinel");
    expect(cards.anchor.adcpMps).toBe(0.14);
    expect(cards.anchor.marineReason).toBe("UPSTREAM_OUTAGE");
    expect(cards.flush.turbidityReason).toBe("outside-turbidity-presets");
    const packed = JSON.stringify(cards);
    expect(packed).not.toContain("450");
    expect(packed).not.toContain("12.34");
    expect(packed).not.toContain("-999");
    expect(packed).not.toContain('"depthM"');
  });

  it("does not read a tide payload, an outage, or an unranked gauge list as measurements", () => {
    const tide = captainV2FromSediment({
      waterLevel: { valueM: 0.3 },
      station: { id: "9755371", name: "San Juan" },
      predictions: [{ heightM: 0.4 }],
    });
    expect(tide.swell.waveHeightReason).toBe("sediment-unavailable");
    expect(JSON.stringify(tide)).not.toContain("0.3");
    expect(JSON.stringify(tide)).not.toContain("9755371");
    expect(captainV2FromSediment(null).flush.turbidityReason).toBe("sediment-unavailable");
    expect(captainV2FromSediment({ error: { code: "UPSTREAM_OUTAGE" } }).anchor.windReason).toBe(
      "UPSTREAM_OUTAGE",
    );
    const ambiguous = captainV2FromSediment({
      ndbc: {
        ok: true,
        station: null,
        reason: "no-station-within-range",
        latest: null,
        latestReason: "no-station-within-range",
      },
      marine: { ok: true, current: null },
      usgs: {
        ok: true,
        gauges: [
          { siteId: "USGS-00000001", turbidityValue: 2, distanceKm: null },
          { siteId: "USGS-00000002", turbidityValue: 9, distanceKm: null },
        ],
      },
    });
    expect(ambiguous.flush.turbidity).toBeNull();
    expect(ambiguous.flush.turbidityReason).toBe("ambiguous-gauge");
    expect(JSON.stringify(ambiguous.flush)).not.toContain("USGS-00000001");
    const nearer = captainV2FromSediment({
      ndbc: { ok: false, code: "UPSTREAM_OUTAGE" },
      marine: {
        ok: true,
        current: {
          currentSpeedMps: 0.2,
          currentSpeedReason: null,
          currentSpeedRaw: { value: 0.2, reason: null },
          currentSpeedUnit: "m/s",
          currentDirDeg: { value: 10, reason: null },
        },
      },
      usgs: {
        ok: true,
        gauges: [
          {
            siteId: "USGS-00000009",
            name: "Far",
            turbidityValue: 3.4,
            turbidityReason: null,
            distanceKm: 4,
            dischargeM3s: 1,
            dischargeReason: null,
            sscMgPerL: null,
            fluxTPerDay: null,
            fluxReason: "ssc-not-in-realtime",
            proxy: 3.4,
            proxyReason: null,
          },
          {
            siteId: "USGS-00000003",
            name: "Near",
            turbidityValue: null,
            turbidityReason: "discontinued",
            distanceKm: 1,
            dischargeM3s: null,
            dischargeReason: "discontinued",
            sscMgPerL: 8,
            fluxTPerDay: 1,
            fluxReason: null,
            proxy: null,
            proxyReason: "discontinued",
          },
        ],
      },
    });
    expect(nearer.flush.siteId).toBe("USGS-00000009");
    expect(nearer.flush.turbidity).toBe(3.4);
    expect(nearer.flush.sscMgPerL).toBeNull();
    expect(nearer.flush.fluxTPerDay).toBeNull();
    expect(nearer.anchor.windReason).toBe("UPSTREAM_OUTAGE");
    expect(nearer.anchor.marineMps).toBe(0.2);
    expect(nearer.anchor.adcpMps).toBeNull();
  });
});

describe("captain view wiring", () => {
  it("mounts the three cards from CaptainView and does not sample ETOPO", () => {
    const source = readFileSync("src/bi/components/ops/CaptainView.jsx", "utf8");
    expect(source).toContain("SwellCard");
    expect(source).toContain("FlushHazardCard");
    expect(source).toContain("AnchorSwingCard");
    expect(source).toContain("embedded");
    expect(source).not.toContain("SedimentBudget");
    expect(source).not.toMatch(/etopo2022|etopoDepth/);
    expect(readFileSync("src/bi/components/PlaceShell.jsx", "utf8")).toContain(
      "<CaptainView place={place} placeProps={placeProps} preset={preset} lang={lang} />",
    );
  });
});
