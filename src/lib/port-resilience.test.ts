import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SDB_FORBIDDEN } from "./bathymetry-source";
import { underKeelClearance } from "./tide-window";
import { ar6Slice } from "./compound-flood";
import { demoVesselFromPreset, LEOPARD_46_DEMO_PRESET } from "./demo-vessel";
import { orderedScienceModules } from "@/bi/registry/scienceModules";
import {
  ETOPO_FORBIDDEN_FOR_PORT_ACCESS,
  FREEBOARD_FORMULA,
  M11_DEMO_LABEL,
  M11_NOT_FOR_NAV,
  SAN_JUAN_COOPS_STATION_ID,
  assessChannelDepth,
  buildM11Facts,
  buildPortAccessCsv,
  buildPortAccessMatlab,
  buildPortAccessUserInputJson,
  etaFromModuleFacts,
  hatForCoopsStation,
  parseHatDatums,
  parseUserMetres,
  portAccessCard,
  presentServices,
  quayFreeboardM,
  resolveQuayInput,
  servicesForPlace,
  type BuildM11Input,
} from "./port-resilience";

const read = (name: string) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const ports = JSON.parse(read("ports-poe-sample.json")) as {
  features: { properties: Record<string, unknown> }[];
};
const marinas = JSON.parse(read("ports-marina-services.json")) as {
  features: { properties: Record<string, unknown> }[];
};
const snapshot = JSON.parse(read("ports-pr-usvi-snapshot.json")) as {
  features: { properties: Record<string, unknown> }[];
};

function baseInput(overrides: Partial<BuildM11Input> = {}): BuildM11Input {
  const hat = hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true);
  return {
    zQuayRaw: 3,
    datum: "STND",
    hatM: hat.hatM,
    hatAbsentReason: hat.hatAbsentReason,
    hatEpoch: hat.epoch,
    hatDate: hat.hatDate,
    planes: hat.planes,
    etaM: 0.4,
    etaFactId: "m2:eta-total-m",
    stationId: SAN_JUAN_COOPS_STATION_ID,
    vUpMmPerYr: 1.25,
    vUpSigmaMmPerYr: 0.2,
    services: [],
    placeKind: "port",
    placeMatched: true,
    collectionState: "ok",
    vessel: null,
    channelProbe: null,
    ...overrides,
  };
}

function factValue(facts: ReturnType<typeof buildM11Facts>, id: string) {
  return facts.find((entry) => entry.factId === id);
}

describe("quay freeboard", () => {
  it("computes the manual freeboard on one station datum", () => {
    const hat = 1.71;
    const eta = 0.4;
    const dslr = 0.227;
    const vUp = 1.25;
    const z = 3;
    const year = 2050;
    const manual = z - (hat + eta + dslr - (vUp / 1000) * (year - 2005));
    expect(ar6Slice(SAN_JUAN_COOPS_STATION_ID, "SSP2-4.5", 2050)?.medianM).toBeCloseTo(dslr, 10);
    expect(hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true).hatM).toBeCloseTo(hat, 10);
    expect(manual).toBeCloseTo(0.71925, 8);
    expect(
      quayFreeboardM({
        zQuayOnStationM: z,
        hatM: hat,
        etaTM: eta,
        dslrM: dslr,
        vUpMmPerYr: vUp,
        year,
      }),
    ).toBeCloseTo(manual, 12);

    const facts = buildM11Facts(baseInput());
    const freeboard = factValue(facts, "m11:freeboard:SSP2-4.5:2050");
    expect(freeboard?.tag).toBe("derived");
    expect(freeboard?.value).toBeCloseTo(manual, 10);
    expect(freeboard?.value).toBeCloseTo(0.71925, 8);
    expect(freeboard?.provenanceEn).toContain(FREEBOARD_FORMULA);
    expect(freeboard?.provenanceEn).toContain("STND");

    const p17 = ar6Slice(SAN_JUAN_COOPS_STATION_ID, "SSP2-4.5", 2050)?.p17M ?? Number.NaN;
    const manualP17 = z - (hat + eta + p17 - (vUp / 1000) * (year - 2005));
    expect(factValue(facts, "m11:freeboard:SSP2-4.5:2050:p17")?.value).toBeCloseTo(manualP17, 10);
    expect(factValue(facts, "m11:freeboard:SSP5-8.5:2050")?.value).not.toBeCloseTo(manual, 5);
    expect(factValue(facts, "m11:freeboard:SSP2-4.5:2026")?.value).toBeNull();
    expect(factValue(facts, "m11:dslr:SSP2-4.5:2026")?.provenanceEn).toMatch(/not interpolated/i);
    expect(factValue(facts, "m11:v-up")?.uncertainty).toBeCloseTo(0.2, 8);
  });

  it("shifts MLLW onto the station datum before using the same formula", () => {
    const hat = hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true);
    const mllw = hat.planes.find((plane) => plane.name === "MLLW");
    expect(mllw?.metersAboveStation).toBeCloseTo(1.032, 8);
    expect(hat.planes.map((plane) => plane.name)).not.toContain("GT");
    const onStation = buildM11Facts(baseInput());
    const shifted = buildM11Facts(
      baseInput({
        zQuayRaw: 3 - (mllw?.metersAboveStation ?? 0),
        datum: "mllw",
      }),
    );
    expect(factValue(shifted, "m11:datum")?.value).toBe("MLLW");
    expect(factValue(shifted, "m11:z-quay-station")?.value).toBeCloseTo(3, 8);
    expect(factValue(shifted, "m11:freeboard:SSP2-4.5:2050")?.value).toBeCloseTo(
      Number(factValue(onStation, "m11:freeboard:SSP2-4.5:2050")?.value),
      8,
    );
  });

  it("rejects a quay elevation when the datum is missing or not a plane", () => {
    const missing = buildM11Facts(baseInput({ datum: "  " }));
    expect(factValue(missing, "m11:z-quay")?.value).toBeNull();
    expect(factValue(missing, "m11:z-quay")?.tag).toBe("absent");
    expect(factValue(missing, "m11:datum")?.provenanceEn).toContain("DATUM_MISSING");
    expect(factValue(missing, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();
    expect(factValue(missing, "m11:freeboard:SSP2-4.5:2100")?.value).toBeNull();

    const unknown = buildM11Facts(baseInput({ datum: "GT" }));
    expect(factValue(unknown, "m11:datum")?.provenanceEn).toContain("DATUM_UNKNOWN");
    expect(factValue(unknown, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();

    const unresolved = resolveQuayInput(
      3,
      null,
      hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true).planes,
    );
    expect(unresolved.accepted).toBe(false);
    expect(unresolved.datumReason).toBe("DATUM_MISSING");
    expect(unresolved.zOnStationM).toBeNull();
  });

  it("turns sentinels into null and does not interpolate them", () => {
    expect(parseUserMetres(-999)).toEqual({ valueM: null, reason: "sentinel" });
    expect(parseUserMetres("-999.00")).toEqual({ valueM: null, reason: "sentinel" });
    expect(parseUserMetres("MM")).toEqual({ valueM: null, reason: "missing" });
    expect(parseUserMetres("NaN")).toEqual({ valueM: null, reason: "not_a_number" });
    expect(parseUserMetres("")).toEqual({ valueM: null, reason: "empty" });
    expect(parseUserMetres(null)).toEqual({ valueM: null, reason: "empty" });
    for (const raw of ["MM", "-999", "", "NaN", null]) {
      const facts = buildM11Facts(baseInput({ zQuayRaw: raw }));
      expect(factValue(facts, "m11:z-quay")?.value).toBeNull();
      expect(factValue(facts, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();
    }
    const parsed = parseHatDatums({
      units: "meters",
      datums: [
        { name: "STND", value: 0 },
        { name: "GT", value: 0.481 },
      ],
      HAT: "MM",
    });
    expect(parsed.hatM).toBeNull();
    expect(parsed.hatReason).toBe("missing");
    expect(parsed.planes.map((plane) => plane.name)).toEqual(["STND"]);
  });

  it("keeps freeboard absent when HAT, eta_T, AR6 or v_up is absent", () => {
    expect(ar6Slice(SAN_JUAN_COOPS_STATION_ID, "SSP2-4.5", 2026)).toBeNull();
    expect(hatForCoopsStation("8518750", true).hatM).toBeNull();
    expect(hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, false).hatM).toBeNull();
    expect(hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, false).hatAbsentReason).toBe(
      "relay_unavailable",
    );

    const noVelocity = buildM11Facts(baseInput({ vUpMmPerYr: null }));
    expect(factValue(noVelocity, "m11:v-up")?.tag).toBe("absent");
    expect(factValue(noVelocity, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();
    expect(factValue(noVelocity, "m11:freeboard:SSP2-4.5:2050")?.provenanceEn).toContain("v_up");

    const otherStation = buildM11Facts(
      baseInput({
        ...hatForCoopsStation("8518750", true),
        hatM: null,
        stationId: "8518750",
        planes: [],
      }),
    );
    expect(factValue(otherStation, "m11:hat")?.value).toBeNull();
    expect(factValue(otherStation, "m11:hat")?.provenanceEn).toContain("9755371");
    expect(factValue(otherStation, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();
  });
});

describe("eta_T and services", () => {
  it("reads eta_T only from a tide-free M1 or M2 fact", () => {
    expect(
      etaFromModuleFacts([
        { factId: "m1:water-level", value: 1.2, unit: "m", kind: "measured" },
        { factId: "m2:eta-wind-m", value: 0.8, unit: "m", kind: "computed" },
        { factId: "m1:gev:100", value: 2, unit: "m", kind: "computed" },
      ]),
    ).toEqual({ valueM: null, factId: null });
    expect(
      etaFromModuleFacts([
        { factId: "m1:eta-t", value: 0.2, unit: "m", kind: "computed" },
        { factId: "m2:eta-total-m", value: 0.4, unit: "m", kind: "computed" },
      ]),
    ).toEqual({ valueM: 0.4, factId: "m2:eta-total-m" });
    expect(
      etaFromModuleFacts([{ factId: "m2:eta-total-m", value: -999, unit: "m", kind: "computed" }])
        .valueM,
    ).toBeNull();

    const absent = buildM11Facts(baseInput({ etaM: null, etaFactId: null }));
    expect(factValue(absent, "m11:eta-t")?.value).toBeNull();
    expect(factValue(absent, "m11:eta-t")?.provenanceEn).toContain("m2:eta-total-m");
    expect(factValue(absent, "m11:freeboard:SSP2-4.5:2050")?.value).toBeNull();
  });

  it("shows only non-empty published services and ignores notes, draft and depth", () => {
    const esk = marinas.features[0]?.properties;
    const club = marinas.features[1]?.properties;
    expect(esk?.["name"]).toBe("Esköhamn");
    expect(presentServices(esk).map((service) => service.key)).toEqual([
      "berth",
      "supply",
      "tech",
      "shore",
    ]);
    expect(presentServices(esk).find((service) => service.key === "berth")?.items).toEqual([
      "capacity=50",
    ]);
    expect(presentServices(club)).toEqual([]);
    const noisy = {
      ...esk,
      note: "Berth 9A and a 12 m channel",
      draft: 4,
      channelDepthM: 9,
      quayElevationM: 3,
      svc: { ...(esk?.["svc"] as object), depth: ["12 m"], berth: ["", "  ", "capacity=50"] },
    };
    const cleaned = presentServices(noisy);
    expect(cleaned.map((service) => service.key)).toEqual(["berth", "supply", "tech", "shore"]);
    expect(JSON.stringify(cleaned)).not.toContain("12 m");
    expect(JSON.stringify(cleaned)).not.toContain("Berth 9A");

    const gourde = ports.features.find((feature) => feature.properties["name"] === "Point Gourde");
    expect(String(gourde?.properties["note"])).toContain("Berth");
    expect(presentServices(gourde?.properties)).toEqual([]);

    const road = servicesForPlace(
      { id: "eaae5788-f777-4041-90bb-370360eefaa4", type: "port" },
      ports,
    );
    expect(road.matched).toBe(true);
    expect(road.services).toEqual([]);
    expect(
      servicesForPlace({ id: "node/14089233578", type: "marina" }, marinas).services,
    ).toHaveLength(4);
    expect(servicesForPlace({ id: "missing", type: "port" }, ports).matched).toBe(false);
    expect(servicesForPlace({ id: "node/14089233578", type: "mpa" }, marinas).placeKind).toBe(
      "other",
    );

    expect(snapshot.features.length).toBeGreaterThan(0);
    for (const feature of snapshot.features) {
      const properties = feature.properties;
      expect(presentServices(properties)).toEqual([]);
      expect(properties["draft"] ?? null).toBeNull();
      expect(properties["channelDepthM"] ?? null).toBeNull();
      expect(properties["quayElevationM"] ?? null).toBeNull();
      expect(JSON.stringify(properties)).not.toMatch(/etopo|nga\.mil|World Port Index/i);
    }
  });
});

describe("Indicative bathymetry and the demo vessel", () => {
  it("rejects satellite-derived bathymetry for M11 and Captain clearance", () => {
    const sdb = { datasetId: "BATHYMETRY_GLO_PHY_COASTAL_L4_MY_016_001", depthMslMeters: 4.8 };
    expect(assessChannelDepth({ sdb100m: sdb })).toMatchObject({
      code: SDB_FORBIDDEN,
      depthM: null,
      berthDepthM: null,
      safePassM: null,
    });
    expect(
      resolveQuayInput(sdb, "MLLW", hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true).planes),
    ).toMatchObject({ accepted: false, zQuayReason: SDB_FORBIDDEN, zOnStationM: null });
    expect(
      underKeelClearance({
        source: sdb.datasetId,
        chartSoundingM: 4.8,
        tideM: 1,
        draftM: 2,
        marginM: 1,
        negativeSurgeM: 0,
      }),
    ).toMatchObject({ ok: false, code: SDB_FORBIDDEN, clearanceM: null });
  });

  it("rejects ETOPO as channel depth, berth depth and safe pass", () => {
    const rejected = assessChannelDepth({
      source: "ETOPO 2022",
      depthM: 40,
      safePassM: 3,
      berthDepthM: 8,
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe(ETOPO_FORBIDDEN_FOR_PORT_ACCESS);
    expect(rejected.depthM).toBeNull();
    expect(rejected.berthDepthM).toBeNull();
    expect(rejected.safePassM).toBeNull();
    expect(JSON.stringify(rejected)).not.toContain("40");

    const nested = assessChannelDepth({ grid: { dataset: "ETOPO" }, channelDepthM: 15 });
    expect(nested.code).toBe(ETOPO_FORBIDDEN_FOR_PORT_ACCESS);
    expect(nested.depthM).toBeNull();

    const plain = assessChannelDepth({
      depthM: 12,
      channelDepthM: 9,
      berthDepthM: 4,
      safePassM: 1,
    });
    expect(plain.code).toBe("NOT_A_CHANNEL_DEPTH");
    expect(plain.depthM).toBeNull();
    expect(plain.safePassM).toBeNull();
    expect(JSON.stringify(plain)).not.toMatch(/12|9/);

    const facts = buildM11Facts(
      baseInput({
        channelProbe: { etopoDepthM: 40, purpose: "safe pass" },
        vessel: demoVesselFromPreset(),
      }),
    );
    const channel = factValue(facts, "m11:channel-depth");
    expect(channel?.value).toBeNull();
    expect(channel?.provenanceEn).toMatch(/ETOPO/);
    expect(JSON.stringify(channel)).not.toContain("40");
    expect(factValue(facts, "m11:channel-depth")?.value).not.toBe(
      LEOPARD_46_DEMO_PRESET.chartSoundingM,
    );
  });

  it("keeps the Leopard 46 preset on vessel fields and out of the freeboard", () => {
    const bare = buildM11Facts(baseInput());
    const filled = buildM11Facts(baseInput({ vessel: demoVesselFromPreset() }));
    expect(factValue(filled, "m11:freeboard:SSP2-4.5:2050")?.value).toBeCloseTo(
      Number(factValue(bare, "m11:freeboard:SSP2-4.5:2050")?.value),
      10,
    );
    expect(factValue(filled, "m11:z-quay")?.value).toBe(3);
    expect(factValue(filled, "m11:z-quay")?.value).not.toBe(
      LEOPARD_46_DEMO_PRESET.dockHeightAboveMllwM,
    );
    const draft = factValue(filled, "m11:vessel-draft");
    expect(draft?.tag).toBe("user_input");
    expect(draft?.value).toBe(LEOPARD_46_DEMO_PRESET.draftM);
    expect(draft?.source.labelEn).toBe(M11_DEMO_LABEL.en);
    expect(draft?.source.labelFr).toBe(M11_DEMO_LABEL.fr);
    expect(draft?.provenanceEn).toContain("Not used for quay freeboard");
    expect(factValue(bare, "m11:vessel-draft")).toBeUndefined();
  });
});

describe("exports, copy and registration", () => {
  it("writes port_access.m, user-input JSON and CSV without a navigable depth", () => {
    const hat = hatForCoopsStation(SAN_JUAN_COOPS_STATION_ID, true);
    const script = buildPortAccessMatlab({
      placeName: "San Juan",
      generatedAt: "2026-12-04T03:10:00.000Z",
      zQuayRaw: 3,
      datum: "STND",
      planes: hat.planes,
      hatM: hat.hatM,
      etaM: 0.4,
      etaFactId: "m2:eta-total-m",
      vUpMmPerYr: 1.25,
      stationId: SAN_JUAN_COOPS_STATION_ID,
      vessel: demoVesselFromPreset(),
    });
    expect(script).toContain("function port_access()");
    expect(script).toContain(FREEBOARD_FORMULA);
    expect(script).toContain("zQuayTag = 'user_input'");
    expect(script).toContain("vesselTag = 'user_input'");
    expect(script).toContain(M11_DEMO_LABEL.en);
    expect(script).toContain(M11_DEMO_LABEL.fr);
    expect(script).toContain(M11_NOT_FOR_NAV.en);
    expect(script).toContain(M11_NOT_FOR_NAV.fr);
    expect(script).toContain("zOnStationM = zQuayM + datumOffsetM");
    expect(script).toContain("(vUpMmPerYr / 1000)");
    expect(script).not.toContain("webread");
    expect(script).toContain("ETOPO is not used");
    expect(() =>
      buildPortAccessMatlab({
        placeName: "San Juan",
        generatedAt: "yesterday",
        zQuayRaw: 3,
        datum: "STND",
        planes: hat.planes,
        hatM: hat.hatM,
        etaM: null,
        etaFactId: null,
        vUpMmPerYr: null,
        stationId: null,
        vessel: null,
      }),
    ).toThrow(/Invalid generation date/);

    const exported = JSON.parse(
      buildPortAccessUserInputJson({
        zQuayRaw: 3,
        datum: null,
        planes: hat.planes,
        vessel: demoVesselFromPreset(),
      }),
    ) as {
      tag: string;
      zQuayM: number;
      freeboardAccepted: boolean;
      datumReason: string;
      vessel: {
        tag: string;
        labelEn: string;
        labelFr: string;
        usedForFreeboard: boolean;
        usedForChannelDepth: boolean;
        draftM: number;
      };
    };
    expect(exported.tag).toBe("user_input");
    expect(exported.zQuayM).toBe(3);
    expect(exported.freeboardAccepted).toBe(false);
    expect(exported.datumReason).toBe("DATUM_MISSING");
    expect(exported.vessel.tag).toBe("user_input");
    expect(exported.vessel.labelEn).toBe(M11_DEMO_LABEL.en);
    expect(exported.vessel.labelFr).toBe(M11_DEMO_LABEL.fr);
    expect(exported.vessel.usedForFreeboard).toBe(false);
    expect(exported.vessel.usedForChannelDepth).toBe(false);
    expect(exported.vessel.draftM).toBe(LEOPARD_46_DEMO_PRESET.draftM);

    const csv = buildPortAccessCsv(buildM11Facts(baseInput()));
    expect(csv.split("\n")[0]).toBe(
      "fact_id,tag,value,unit,uncertainty,provenance_en,provenance_fr",
    );
    expect(csv).toContain("m11:freeboard:SSP2-4.5:2050,derived,");
    expect(csv).toContain("m11:freeboard:SSP2-4.5:2026,absent,");
    const card = portAccessCard(buildM11Facts(baseInput()));
    expect(card.years.map((year) => year.year)).toEqual([2026, 2050, 2100]);
    expect(card.years[0]?.freeboardM).toBeNull();
    expect(card.years[1]?.freeboardM).toBeCloseTo(0.71925, 8);
    expect(card.services).toEqual([]);
  });

  it("registers M11 and keeps both languages on the required phrases", () => {
    const ids = orderedScienceModules().map((item) => item.id);
    expect(ids.indexOf("m11")).toBeGreaterThan(ids.indexOf("storm-surge"));
    expect(ids.indexOf("m11")).toBeLessThan(ids.indexOf("floods"));
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain("landfall/PortResilience");
    expect(shell).toContain("accordion-m11");
    const copy = readFileSync("src/bi/i18n/landfall/m11.js", "utf8");
    expect(copy).toContain(M11_DEMO_LABEL.en);
    expect(copy).toContain(M11_DEMO_LABEL.fr);
    expect(copy).toContain(M11_NOT_FOR_NAV.en);
    expect(copy).toContain(M11_NOT_FOR_NAV.fr);
    const source = readFileSync("src/lib/port-resilience.ts", "utf8");
    expect(source.includes("nga.mil")).toBe(false);
    expect(source.includes("World Port Index")).toBe(false);
    expect(source.includes("fieldkit-relay")).toBe(false);
  });
});
