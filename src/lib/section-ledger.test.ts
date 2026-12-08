import { describe, expect, it } from "vitest";
import {
  clearanceLedgerFacts,
  climatologyLedgerFacts,
  depthLedgerFacts,
  sourcedLedgerProblems,
  type ClearanceLedgerInput,
  type DepthLedgerInput,
} from "./section-ledger";
import type { LedgerFact } from "./landfall-ledger";

const seaPoint = {
  kind: "climatology",
  month: 7,
  invented_hs_m: 99,
  coordinates: { latitude: 18.46, longitude: -66.1, cell_selection: "sea" },
  relay: { sampled: { lat: 18.5, lon: -66.25 } },
  wind_atlas: {
    stat: "rose",
    most_likely: { speed_knots: 12, dir_deg: 90 },
    calm_pct: 4,
    gale_pct: 1,
    sample_count: 100,
  },
  wave: { stat: "mean", hs_p50_m: 1.1, hs_mean_m: 1.4, period_s: 8, dir_deg: 80 },
  current: { speed_knots: 0.4, direction_to_deg: 200 },
  cyclone: { tracks_in_month: 1, crossings_if_leg: { count: 2 } },
  provenance: {
    wind: "Copernicus Marine wind atlas",
    wave: "Copernicus Marine waves",
    cyclone: "IBTrACS v04r01",
  },
  products: { wave: { doi: "10.48670/moi-00022" } },
};

const landPoint = {
  kind: "climatology",
  coordinates: { cell_selection: "land" },
  relay: { sampled: { lat: 18.5, lon: -66 } },
  wind_atlas: null,
  wave: null,
  current: null,
  cyclone: { tracks_in_month: null },
  decoy_speed_knots: 12,
};

function depthInput(over: Partial<DepthLedgerInput> = {}): DepthLedgerInput {
  return {
    depthStatus: "ok",
    depth: { depth_m: 18.2, on_land: false },
    placeLat: 48.39,
    placeLon: -4.49,
    cmemsRequested: false,
    cmemsStatus: "idle",
    cmems: null,
    ...over,
  };
}

function clearanceInput(over: Partial<ClearanceLedgerInput> = {}): ClearanceLedgerInput {
  return {
    portUrls: [],
    entryState: "absent",
    entryUrls: [],
    extractedAt: null,
    properties: null,
    ...over,
  };
}

function byId(facts: readonly LedgerFact[], factId: string) {
  return facts.find((fact) => fact.factId === factId);
}

describe("clearance ledger", () => {
  it("writes official urls, the check time and a certified fee, and nothing else", () => {
    const properties = {
      formalities_details: { fees: { amount: 40, currency: "USD" } },
      value_provenance: {
        formalities_details: { fees: { amount: "computed", currency: "measured" } },
      },
      decoy_fee: 999,
      official_evidence: { quote: "Use the main desk." },
    };
    const input = clearanceInput({
      portUrls: ["https://bvi.gov.vg/ports", "javascript:alert(1)", "https://bvi.gov.vg/ports"],
      entryState: "ok",
      entryUrls: [
        "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements",
      ],
      extractedAt: "2026-08-26T10:00:00Z",
      properties,
    });
    const facts = clearanceLedgerFacts(input);
    expect(sourcedLedgerProblems(facts, input)).toEqual([]);
    expect(facts.find((fact) => fact.value === "https://bvi.gov.vg/ports")?.source).toMatchObject({
      id: "port-official-sources",
      url: "https://bvi.gov.vg/ports",
    });
    expect(facts.some((fact) => String(fact.value).includes("entry-requirements"))).toBe(true);
    expect(facts.find((fact) => fact.factId === "clearance:checked")?.value).toBe(
      "2026-08-26T10:00:00Z",
    );
    expect(facts.find((fact) => fact.value === 40)?.kind).toBe("computed");
    expect(facts.find((fact) => fact.value === "USD")?.kind).toBe("measured");
    expect(facts.find((fact) => fact.value === "Use the main desk.")).toBeUndefined();
    expect(facts.some((fact) => fact.value === 999 || fact.value === "javascript:alert(1)")).toBe(
      false,
    );
    for (const fact of facts) expect(fact.source.id.length).toBeGreaterThan(0);
  });

  it("records explicit gaps and does not keep urls from a failed zone sheet", () => {
    const input = clearanceInput({
      entryState: "error",
      entryUrls: ["https://www.gov.uk/foreign-travel-advice/anguilla/entry-requirements"],
      extractedAt: "not-a-date",
      properties: {
        formalities_details: { fees: { amount: 40 } },
        value_provenance: { formalities_details: { fees: "unavailable" } },
      },
    });
    const facts = clearanceLedgerFacts(input);
    expect(sourcedLedgerProblems(facts, input)).toEqual([]);
    expect(facts.map((fact) => fact.value)).toEqual([
      "no data from Port official sources",
      "no data from Country entry requirements",
    ]);
    expect(facts.every((fact) => fact.kind === "unavailable" && fact.unit === null)).toBe(true);
    expect(
      facts.some((fact) => typeof fact.value === "number" || String(fact.value).includes("gov.uk")),
    ).toBe(false);
  });

  it("does not claim the zone sheet is empty while it is still loading", () => {
    const facts = clearanceLedgerFacts(
      clearanceInput({
        portUrls: ["https://bvi.gov.vg/ports"],
        entryState: "loading",
        entryUrls: [],
      }),
    );
    expect(facts.map((fact) => fact.factId)).toEqual(["clearance:port:0"]);
    expect(facts.some((fact) => String(fact.value).startsWith("no data from"))).toBe(false);
  });
});

describe("depth ledger", () => {
  it("writes the EMODnet sounding only when on_land is false", () => {
    const input = depthInput();
    const facts = depthLedgerFacts(input);
    expect(facts).toHaveLength(1);
    expect(byId(facts ?? [], "depth:emodnet")).toMatchObject({
      value: 18.2,
      unit: "m",
      kind: "measured",
      source: { id: "emodnet-bathymetry", labelEn: "EMODnet" },
    });
    expect(sourcedLedgerProblems(facts ?? [], input)).toEqual([]);
  });

  it("does not copy a land sounding or an out-of-coverage null into a depth", () => {
    const onLand = depthInput({ depth: { depth_m: 4, on_land: true, placeholder: 0 } });
    const landFacts = depthLedgerFacts(onLand) ?? [];
    expect(landFacts.map((fact) => fact.value)).toEqual(["on land: no water depth at this point"]);
    expect(landFacts[0]?.kind).toBe("unavailable");
    expect(landFacts[0]?.caveatFr).toBe(
      "EMODnet a répondu : ce point est à terre, il n’y a donc pas de profondeur d’eau.",
    );
    expect(sourcedLedgerProblems(landFacts, onLand)).toEqual([]);
    expect(landFacts.some((fact) => fact.value === 4 || fact.value === 0)).toBe(false);

    const outside = depthInput({
      depth: { available: false, reason: "outside_europe_coverage", depth_m: null },
      placeLat: 18.4655,
      placeLon: -66.1057,
      cmemsRequested: true,
      cmemsStatus: "ok",
      cmems: {
        status: "ok",
        lat: 18.4655,
        lon: -66.1057,
        oceanContext: { salinityPsu: 35.9 },
        sdb100m: {
          depthMslMeters: 4.8,
          uncertaintyMeters: 0.9,
          inversionMethod: "Sentinel-2 optical radiative-transfer",
          notForNavigation: true,
        },
      },
    });
    const facts = depthLedgerFacts(outside) ?? [];
    expect(byId(facts, "depth:emodnet")?.value).toBe("no data from EMODnet");
    expect(byId(facts, "depth:cmems-sdb")).toMatchObject({
      value: 4.8,
      unit: "m",
      kind: "computed",
      uncertainty: 0.9,
      caveatEn: "Sentinel-2 optical radiative-transfer",
      source: { id: "copernicus-marine", labelEn: "Copernicus Marine" },
    });
    expect(facts.some((fact) => fact.value === 35.9 || fact.value === null)).toBe(false);
    expect(sourcedLedgerProblems(facts, outside)).toEqual([]);
  });

  it("records no Copernicus depth when the point is missing, masked, or still loading", () => {
    const masked = depthInput({
      depth: { reason: "outside_europe_coverage", depth_m: null },
      cmemsRequested: true,
      cmemsStatus: "ok",
      cmems: {
        status: "ok",
        lat: 48.39,
        lon: -4.49,
        sdb100m: { depthMslMeters: 4.8, notForNavigation: false },
      },
    });
    const facts = depthLedgerFacts(masked) ?? [];
    expect(facts.map((fact) => fact.value)).toEqual([
      "no data from EMODnet",
      "no data from Copernicus Marine",
    ]);
    expect(facts.some((fact) => fact.value === 4.8)).toBe(false);
    expect(depthLedgerFacts(depthInput({ depthStatus: "loading" }))).toBeNull();
    expect(
      depthLedgerFacts(depthInput({ depthStatus: "error" }))?.map((fact) => fact.value),
    ).toEqual(["no data from EMODnet"]);
    const waiting = depthInput({
      depth: { reason: "outside_europe_coverage", depth_m: null },
      cmemsRequested: true,
      cmemsStatus: "loading",
    });
    expect(depthLedgerFacts(waiting)?.map((fact) => fact.factId)).toEqual(["depth:emodnet"]);
  });
});

describe("climatology ledger", () => {
  it("writes each sourced number with its product source and ignores decoys", () => {
    const facts = climatologyLedgerFacts("ok", seaPoint) ?? [];
    expect(sourcedLedgerProblems(facts, seaPoint)).toEqual([]);
    expect(byId(facts, "climatology:wind-speed")).toMatchObject({
      value: 12,
      unit: "kn",
      source: { id: "copernicus-marine" },
      caveatEn: "Copernicus Marine wind atlas",
    });
    expect(byId(facts, "climatology:wave-hs-p50")).toMatchObject({
      value: 1.1,
      unit: "m",
      doi: "10.48670/moi-00022",
    });
    expect(byId(facts, "climatology:current-speed")?.value).toBe(0.4);
    expect(byId(facts, "climatology:cyclone-tracks")).toMatchObject({
      value: 1,
      source: { id: "ibtracs-noaa-ncei" },
      caveatEn: "IBTrACS v04r01",
    });
    expect(byId(facts, "climatology:cyclone-crossings")?.value).toBe(2);
    expect(byId(facts, "climatology:sample-latitude")?.value).toBe(18.5);
    expect(
      facts.some((fact) => fact.value === 99 || fact.value === 7 || fact.factId.includes("month")),
    ).toBe(false);
    expect(facts.some((fact) => fact.kind === "unavailable")).toBe(false);
  });

  it("writes an explicit gap per product on land and never fills the nulls", () => {
    const facts = climatologyLedgerFacts("ok", landPoint) ?? [];
    expect(sourcedLedgerProblems(facts, landPoint)).toEqual([]);
    expect(facts.filter((fact) => fact.kind === "unavailable").map((fact) => fact.value)).toEqual([
      "no data from Copernicus Marine",
      "no data from Copernicus Marine",
      "no data from Copernicus Marine",
      "no data from IBTrACS NOAA NCEI",
    ]);
    expect(byId(facts, "climatology:sample-latitude")?.value).toBe(18.5);
    expect(facts.some((fact) => fact.value === 12 || fact.value === 0)).toBe(false);
  });

  it("keeps a real zero track count and drops numbers when the relay fails", () => {
    const zero = {
      cyclone: { tracks_in_month: 0 },
      wind_atlas: { most_likely: { speed_knots: 3 } },
      wave: null,
      current: null,
    };
    const facts = climatologyLedgerFacts("ok", zero) ?? [];
    expect(byId(facts, "climatology:cyclone-tracks")).toMatchObject({
      value: 0,
      kind: "measured",
      source: { id: "ibtracs-noaa-ncei" },
    });
    expect(sourcedLedgerProblems(facts, zero)).toEqual([]);

    const failed = climatologyLedgerFacts("error", seaPoint) ?? [];
    expect(
      failed.every((fact) => fact.kind === "unavailable" && typeof fact.value === "string"),
    ).toBe(true);
    expect(failed.some((fact) => typeof fact.value === "number")).toBe(false);
    expect(climatologyLedgerFacts("loading", seaPoint)).toBeNull();
  });
});
