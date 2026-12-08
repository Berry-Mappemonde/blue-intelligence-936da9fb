import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import type { LedgerFact } from "./landfall-ledger";
import { opsViewById } from "../bi/registry/opsViews";
import {
  SHORE_GAP,
  SHORE_INTRO,
  shoreFactsByModule,
  shoreSectionState,
  shoreValueText,
} from "./shore-watchroom";

function fact(
  partial: Partial<LedgerFact> & Pick<LedgerFact, "moduleId" | "factId" | "kind" | "value">,
): LedgerFact {
  return {
    labelEn: partial.labelEn ?? partial.factId,
    labelFr: partial.labelFr ?? partial.factId,
    unit: partial.unit ?? null,
    source: partial.source ?? { id: "src", labelEn: "Source", labelFr: "Source" },
    ...partial,
  };
}

describe("shore watchroom ledger display", () => {
  it("copies measured and computed values and names a gap without a filler number", () => {
    const depth = fact({
      moduleId: "depth",
      factId: "depth:emodnet",
      kind: "measured",
      labelEn: "EMODnet depth",
      labelFr: "Profondeur EMODnet",
      value: 12.5,
      unit: "m",
      source: { id: "emodnet-bathymetry", labelEn: "EMODnet", labelFr: "EMODnet" },
    });
    const indicative = fact({
      moduleId: "depth",
      factId: "depth:cmems-sdb",
      kind: "computed",
      value: 4.2,
      unit: "m",
      uncertainty: 0.3,
      source: {
        id: "copernicus-marine",
        labelEn: "Copernicus Marine",
        labelFr: "Copernicus Marine",
      },
    });
    const gap = fact({
      moduleId: "climatology",
      factId: "climatology:wind",
      kind: "unavailable",
      value: "no data from Copernicus Marine",
      source: {
        id: "copernicus-marine",
        labelEn: "Copernicus Marine",
        labelFr: "Copernicus Marine",
      },
    });
    const disguised = fact({
      moduleId: "climatology",
      factId: "climatology:wave",
      kind: "unavailable",
      value: 99,
      source: {
        id: "copernicus-marine",
        labelEn: "Copernicus Marine",
        labelFr: "Copernicus Marine",
      },
    });

    expect(shoreValueText(depth, "en")).toBe("12.5 m");
    expect(shoreValueText(depth, "fr")).toBe("12.5 m");
    expect(shoreValueText(indicative, "en")).toBe("4.2 m ± 0.3");
    expect(shoreValueText(gap, "en")).toBe("no data from Copernicus Marine");
    expect(shoreValueText(gap, "fr")).toBe("aucune donnée de Copernicus Marine");
    expect(shoreValueText(disguised, "en")).toBe(`${SHORE_GAP.en} Copernicus Marine`);
    expect(shoreValueText(disguised, "en")).not.toContain("99");
    const onLand = fact({
      moduleId: "depth",
      factId: "depth:emodnet",
      kind: "unavailable",
      value: "on land: no water depth at this point",
      source: { id: "emodnet-bathymetry", labelEn: "EMODnet", labelFr: "EMODnet" },
    });
    expect(shoreValueText(onLand, "en")).toBe(
      "EMODnet answered: this point is on land, so there is no water depth.",
    );
    expect(shoreValueText(onLand, "fr")).toBe(
      "EMODnet a répondu : ce point est à terre, il n’y a donc pas de profondeur d’eau.",
    );
    expect(
      shoreValueText(
        fact({
          moduleId: "clearance",
          factId: "clearance:draft",
          kind: "user_input",
          value: 1.35,
          unit: "m",
          source: {
            id: "demo-vessel",
            labelEn: DEMO_VESSEL_LABEL.en,
            labelFr: DEMO_VESSEL_LABEL.fr,
          },
        }),
        "fr",
      ),
    ).toBe("1.35 m");
  });

  it("keeps only the three sourced sections and drops other modules", () => {
    const grouped = shoreFactsByModule([
      fact({ moduleId: "depth", factId: "depth:b", kind: "measured", value: 2 }),
      fact({ moduleId: "m6", factId: "m6:rank", kind: "computed", value: 1 }),
      fact({ moduleId: "depth", factId: "depth:a", kind: "measured", value: 1 }),
      fact({
        moduleId: "clearance",
        factId: "clearance:port:0",
        kind: "measured",
        value: "https://example.gov/port",
      }),
    ]);
    expect(grouped.depth.map((entry) => entry.factId)).toEqual(["depth:a", "depth:b"]);
    expect(grouped.clearance).toHaveLength(1);
    expect(grouped.climatology).toEqual([]);
    expect(JSON.stringify(grouped)).not.toContain("m6:rank");
  });

  it("states loading, an empty settled section, or that clearance is for ports", () => {
    expect(shoreSectionState("depth", [], { depthStatus: "loading" })).toBe("loading");
    expect(shoreSectionState("climatology", [], { climateStatus: "error" })).toBe("empty");
    expect(shoreSectionState("clearance", [], { placeType: "marina" })).toBe("not-a-port");
    expect(shoreSectionState("clearance", [], { placeType: "port" })).toBe("loading");
    expect(
      shoreSectionState(
        "depth",
        [
          fact({
            moduleId: "depth",
            factId: "depth:emodnet",
            kind: "unavailable",
            value: "no data from EMODnet",
            source: { id: "emodnet-bathymetry", labelEn: "EMODnet", labelFr: "EMODnet" },
          }),
        ],
        { depthStatus: "ok" },
      ),
    ).toBe("facts");
  });

  it("matches the registry intro in both languages and does not compute clearance from ETOPO", () => {
    const shore = opsViewById("shore");
    expect(shore?.shellBodyEn).toBe(SHORE_INTRO.en);
    expect(shore?.shellBodyFr).toBe(SHORE_INTRO.fr);
    expect(shore?.shellBodyEn).not.toContain("Wave 3");
    const sources = [
      "src/lib/shore-watchroom.ts",
      "src/bi/components/ops/ShoreWatchroom.jsx",
      "src/bi/i18n/ops/shore.js",
    ]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(sources).not.toMatch(/underKeelClearance|tide-window|etopo/i);
    expect(sources).not.toContain("Wave 3");
  });
});
