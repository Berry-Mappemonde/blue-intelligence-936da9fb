import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { demoVesselFromPreset } from "./demo-vessel";
import {
  ETOPO_FORBIDDEN_FOR_UKC,
  UKC_FORMULA,
  buildCaptainFacts,
  captainFactToLedger,
  clearanceEvent,
  underKeelClearance,
} from "./tide-window";

const vessel = demoVesselFromPreset();

describe("under-keel clearance", () => {
  it("computes chart sounding + tide - draft - margin - negative surge", () => {
    const result = underKeelClearance({
      chartSoundingM: vessel.chartSoundingM,
      tideM: 0.4,
      draftM: vessel.draftM,
      marginM: vessel.safetyMarginM,
      negativeSurgeM: 0.1,
    });
    expect(result.ok).toBe(true);
    expect(result.formula).toBe(UKC_FORMULA);
    expect(result.clearanceM).toBeCloseTo(2.5 + 0.4 - 1.35 - 0.6 - 0.1, 12);
  });

  it("rejects ETOPO depth and does not produce a clearance", () => {
    const rejected = underKeelClearance({
      chartSoundingM: 2.5,
      tideM: 0.4,
      draftM: 1.35,
      marginM: 0.6,
      negativeSurgeM: 0.1,
      etopoDepthM: 450,
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe(ETOPO_FORBIDDEN_FOR_UKC);
    expect(rejected.clearanceM).toBeNull();
    expect(JSON.stringify(rejected)).not.toContain("450");
    expect(
      underKeelClearance({
        chartSoundingM: 2.5,
        tideM: 0.4,
        draftM: 1.35,
        marginM: 0.6,
        negativeSurgeM: 0,
        etopoM: 12,
      } as never).clearanceM,
    ).toBeNull();
    const source = readFileSync("src/lib/tide-window.ts", "utf8");
    expect(source).not.toMatch(/etopo2022|public\/data\/etopo/);
    expect(readFileSync("src/bi/components/ops/CaptainView.jsx", "utf8")).not.toMatch(
      /etopo2022|etopoDepth/,
    );
  });

  it("withholds clearance when surge has no shared timestamp and ignores dock height", () => {
    expect(
      clearanceEvent({ timeUtc: "2026-12-04T01:48:00.000Z", valueM: 0.3 }, [
        { timeUtc: "2026-12-04T02:49:00.000Z", heightM: 0.4, kind: "L" },
      ]),
    ).toBeNull();
    const matched = clearanceEvent({ timeUtc: "2026-12-04T01:48:00.000Z", valueM: 0.3 }, [
      { timeUtc: "2026-12-04T01:48:00.000Z", heightM: 0.4, kind: "L" },
    ]);
    expect(matched?.negativeSurgeM).toBeCloseTo(0.1);
    expect(matched?.tideM).toBe(0.4);
    const higher = clearanceEvent({ timeUtc: "2026-12-04T01:48:00.000Z", valueM: 1.2 }, [
      { timeUtc: "2026-12-04T01:48:00.000Z", heightM: 1, kind: "H" },
    ]);
    expect(higher?.negativeSurgeM).toBe(0);
    const lowDock = buildCaptainFacts({ vessel, event: matched, tideReason: null });
    const highDock = buildCaptainFacts({
      vessel: { ...vessel, dockHeightAboveMllwM: 9 },
      event: matched,
      tideReason: null,
    });
    expect(lowDock.find((entry) => entry.factId === "captain:ukc")?.value).toBeCloseTo(0.85, 10);
    expect(highDock.find((entry) => entry.factId === "captain:ukc")?.value).toBe(
      lowDock.find((entry) => entry.factId === "captain:ukc")?.value,
    );
    expect(lowDock.find((entry) => entry.factId === "captain:draft")?.tag).toBe("user_input");
    expect(
      captainFactToLedger(lowDock.find((entry) => entry.factId === "captain:draft")!).kind,
    ).toBe("user_input");
    const absent = buildCaptainFacts({ vessel, event: null, tideReason: null });
    expect(absent.find((entry) => entry.factId === "captain:ukc")).toMatchObject({
      tag: "absent",
      value: null,
    });
  });
});

describe("captain and M1 copy", () => {
  it("uses the required navigation banner and Leopard 46 demo label in both languages", () => {
    const captain = readFileSync("src/bi/i18n/ops/captain.js", "utf8");
    const m1 = readFileSync("src/bi/i18n/landfall/m1.js", "utf8");
    expect(captain).toContain('notForNavigation: "Not for navigation"');
    expect(captain).toContain('notForNavigation: "Ne pas utiliser pour la navigation"');
    expect(captain).toContain('demoUserInput: "Demo user input — Leopard 46"');
    expect(captain).toContain('demoUserInput: "Entrée utilisateur de démo — Leopard 46"');
    expect(m1).toContain('notForNavigation: "Not for navigation"');
    expect(m1).toContain('notForNavigation: "Ne pas utiliser pour la navigation"');
    expect(m1).toContain("series too short");
    expect(m1).toContain("série trop courte");
  });
});
