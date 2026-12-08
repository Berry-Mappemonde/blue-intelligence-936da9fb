import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildLedger } from "./ai-brief-ledger";
import { LEDGER_SCHEMA } from "./ai-brief";
import {
  LEOPARD_46_DEMO_PRESET,
  DEMO_VESSEL_LABEL,
  demoVesselFromPreset,
  emptyDemoVessel,
  validateDemoVessel,
} from "./demo-vessel";
import {
  landfallFactFromAiBrief,
  landfallFactsFromPlaceLedger,
  placeLedgerKey,
} from "./landfall-ledger";
import { orderedScienceModules, scienceModuleById } from "@/bi/registry/scienceModules";
import { OPS_VIEWS, opsViewById, DEFAULT_OPS_VIEW } from "@/bi/registry/opsViews";
import { ETOPO_REGIONS, etopoAssetsForRegion } from "./tsunami-assets";

describe("landfall-ledger", () => {
  it("maps AI brief facts without inventing values", () => {
    const { ledger } = buildLedger(
      {
        id: "p1",
        type: "port",
        name: "Test",
        lat: 18.46,
        lon: -66.11,
        bbox: [-66.2, 18.4, -66, 18.5],
        selectionSource: "map",
      },
      { depth: { on_land: false, depth_m: 12.5 } },
    );
    expect(ledger.schema).toBe(LEDGER_SCHEMA);
    const facts = landfallFactsFromPlaceLedger(ledger);
    expect(facts.length).toBeGreaterThan(0);
    const depth = facts.find((f) => f.factId === "fact:depth");
    expect(depth?.value).toBe(12.5);
    expect(depth?.kind).toBe("measured");
  });

  it("scopes place keys by type and id", () => {
    expect(placeLedgerKey({ type: "port", id: "x" })).toBe("port:x");
    const briefFact = landfallFactFromAiBrief({
      id: "fact:latitude",
      sourceId: "place",
      label: "Exact latitude",
      value: 1,
      unit: "deg",
      status: "observed",
    });
    expect(briefFact.moduleId).toBe("core");
    expect(briefFact.labelEn).toBe("Exact latitude");
  });
});

describe("demo-vessel preset", () => {
  it("labels Leopard 46 as explicit user-input demo", () => {
    expect(DEMO_VESSEL_LABEL.en).toBe("Demo user input — Leopard 46");
    expect(DEMO_VESSEL_LABEL.fr).toBe("Entrée utilisateur de démo — Leopard 46");
    expect(LEOPARD_46_DEMO_PRESET.kind).toBe("user_input");
    expect(LEOPARD_46_DEMO_PRESET.draftM).toBe(1.35);
    expect(LEOPARD_46_DEMO_PRESET.safetyMarginM).toBe(0.6);
    expect(LEOPARD_46_DEMO_PRESET.labelEn).toBe(DEMO_VESSEL_LABEL.en);
    expect(LEOPARD_46_DEMO_PRESET.labelFr).toBe(DEMO_VESSEL_LABEL.fr);
    const ok = validateDemoVessel(demoVesselFromPreset());
    expect(ok.ok).toBe(true);
    expect(validateDemoVessel(emptyDemoVessel()).ok).toBe(false);
  });
});

describe("BI registries", () => {
  it("declares science modules in stable order", () => {
    const mods = orderedScienceModules();
    expect(mods[0]?.id).toBe("coords");
    expect(scienceModuleById("tsunami")?.testId).toBe("place-section-tsunami");
    expect(opsViewById("captain")?.labelFr).toBe("Capitaine");
    expect(DEFAULT_OPS_VIEW).toBe("science");
    expect(OPS_VIEWS.map((v) => v.id)).toContain("story");
  });
});

describe("committed static assets", () => {
  const hurdat = JSON.parse(readFileSync("src/data/hurdat2-subset.json", "utf8"));
  const ar6 = JSON.parse(readFileSync("src/data/ar6-sea-level.json", "utf8"));

  it("keeps HURDAT2 subset under 250 KiB with required storms", () => {
    const size = readFileSync("src/data/hurdat2-subset.json").byteLength;
    expect(size).toBeLessThan(250 * 1024);
    expect(hurdat.requiredStormsMissing).toEqual([]);
    expect(hurdat.source.url).toContain("nhc.noaa.gov");
    const maria = hurdat.storms.find(
      (s: { name: string; year: number }) => s.name.trim() === "MARIA" && s.year === 2017,
    );
    expect(maria?.peakWindKt).toBeGreaterThanOrEqual(96);
  });

  it("stores AR6 medians from Zenodo-backed workflow without invented stations", () => {
    expect(ar6.zenodoDoi).toBe("10.5281/zenodo.6382554");
    expect(ar6.projections.length).toBe(32);
    expect(
      ar6.projections.every(
        (p: { relativeSeaLevelChange: { medianM: number } }) =>
          p.relativeSeaLevelChange.medianM != null,
      ),
    ).toBe(true);
    const sanJuan2050 = ar6.projections.find(
      (p: { noaaStationId: string; year: number; scenario: string }) =>
        p.noaaStationId === "9755371" && p.year === 2050 && p.scenario === "SSP2-4.5",
    );
    expect(sanJuan2050?.relativeSeaLevelChange?.medianM).toBeTypeOf("number");
    expect(ar6.unavailable).toEqual([]);
  });

  it("documents ETOPO multi-region loader paths", () => {
    expect(ETOPO_REGIONS["pr-usvi"].sidecar).toContain("pr-usvi");
    const ny = etopoAssetsForRegion("ny-bight");
    expect(ny.sidecar).toContain("ny-bight");
    const nyMeta = readFileSync("public/data/etopo/etopo2022-ny-bight-2arcmin.json", "utf8");
    expect(nyMeta).toContain("10.25921/fd45-gt74");
  });
});
describe("science registry ordering (integration-w2-w3)", () => {
  it("gives every science module a unique order", async () => {
    const { SCIENCE_MODULES } = await import("@/bi/registry/scienceModules");
    const orders = SCIENCE_MODULES.map((m) => m.order);
    expect(new Set(orders).size).toBe(orders.length);
  });
});
