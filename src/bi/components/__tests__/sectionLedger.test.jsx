import { readFileSync } from "node:fs";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { sourcedLedgerProblems } from "@/lib/section-ledger";
import ClearanceSection from "../ClearanceSection";
import { ClimatologyLedgerSync, DepthLedgerSync } from "../sectionLedger";
import api from "../../api";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.mocked(api.get).mockReset();
});

function Probe() {
  const ledger = useLandfallLedger();
  return <pre data-testid="ledger-probe">{JSON.stringify(ledger.facts)}</pre>;
}

function mount(node) {
  return render(
    <LandfallLedgerProvider place={{ type: "port", id: "road-town" }}>
      {node}
      <Probe />
    </LandfallLedgerProvider>,
  );
}

async function writtenFacts() {
  let parsed = [];
  await waitFor(() => {
    parsed = JSON.parse(screen.getByTestId("ledger-probe").textContent || "[]");
    expect(parsed.length).toBeGreaterThan(0);
  });
  return parsed;
}

describe("place sections write the ledger", () => {
  it("wires depth and climatology from the place card relays", () => {
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain("<DepthLedgerSync");
    expect(shell).toContain("depthStatus={depth.status}");
    expect(shell).toContain("cmemsRequested={outsideEurope}");
    expect(shell).toContain("<ClimatologyLedgerSync");
    expect(shell).toContain("point={climate.data}");
    const clearance = readFileSync("src/bi/components/ClearanceSection.jsx", "utf8");
    expect(clearance).toContain("<SectionLedgerSync");
    const shared = readFileSync("src/bi/components/clearanceShared.js", "utf8");
    expect(shared).toContain("clearanceLedgerFacts");
  });

  it("Clearance writes sourced links and never the rejected or unavailable values", async () => {
    const fiche = {
      iso2: "VG",
      name: "British Virgin Islands",
      sources_td: [
        { url: "https://dictionary.cambridge.org/dictionary/english/official", title: null },
        {
          url: "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements",
          title: null,
        },
      ],
    };
    const properties = {
      city: "Road Town",
      zone_name: "British Virgin Islands",
      mrgid: 8433,
      extracted_at: "2026-08-26T10:00:00Z",
      source_urls: [
        "https://bvi.gov.vg/ports",
        "https://dictionary.cambridge.org/dictionary/english/official",
      ],
      formalities_details: { fees: { amount: 40 } },
      value_provenance: { formalities_details: { fees: "unavailable" } },
      decoy_fee: 999,
    };
    vi.mocked(api.get).mockResolvedValue({ data: fiche });
    mount(<ClearanceSection props={properties} lang="en" />);
    const facts = await writtenFacts();
    await waitFor(() => {
      const latest = JSON.parse(screen.getByTestId("ledger-probe").textContent || "[]");
      expect(latest.some((fact) => String(fact.value).includes("entry-requirements"))).toBe(true);
    });
    const settled = JSON.parse(screen.getByTestId("ledger-probe").textContent || "[]");
    expect(sourcedLedgerProblems(settled, { properties, fiche })).toEqual([]);
    expect(
      settled.some(
        (fact) =>
          fact.value === "https://bvi.gov.vg/ports" && fact.source.id === "port-official-sources",
      ),
    ).toBe(true);
    expect(
      settled.some(
        (fact) =>
          fact.value ===
            "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements" &&
          fact.source.id === "country-entry-requirements",
      ),
    ).toBe(true);
    expect(
      settled.some(
        (fact) =>
          String(fact.value).includes("dictionary.cambridge") ||
          fact.value === 40 ||
          fact.value === 999,
      ),
    ).toBe(false);
    expect(settled.find((fact) => fact.factId === "clearance:checked")?.source.id).toBe(
      "port-extracted-at",
    );
    expect(facts.length).toBeGreaterThan(0);
  });

  it("Clearance writes no-data entries when the port and the zone sheet have no official page", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("down"));
    mount(
      <ClearanceSection
        props={{ mrgid: 8433, zone_name: "Anguilla", source_urls: [] }}
        lang="en"
      />,
    );
    const facts = await writtenFacts();
    await waitFor(() => {
      const latest = JSON.parse(screen.getByTestId("ledger-probe").textContent || "[]");
      expect(latest.some((fact) => fact.value === "no data from Country entry requirements")).toBe(
        true,
      );
    });
    const settled = JSON.parse(screen.getByTestId("ledger-probe").textContent || "[]");
    expect(settled.map((fact) => fact.value).sort()).toEqual([
      "no data from Country entry requirements",
      "no data from Port official sources",
    ]);
    expect(settled.every((fact) => fact.kind === "unavailable" && fact.source.id)).toBe(true);
    expect(facts.some((fact) => typeof fact.value === "number")).toBe(false);
  });

  it("the depth section writes EMODnet and refuses a land value", async () => {
    const payload = { depth_m: 4, on_land: true };
    mount(
      <DepthLedgerSync
        {...{
          depthStatus: "ok",
          depth: payload,
          placeLat: 18.4,
          placeLon: -66.1,
          cmemsRequested: false,
          cmemsStatus: "idle",
          cmems: null,
        }}
      />,
    );
    const facts = await writtenFacts();
    expect(facts).toEqual([
      expect.objectContaining({
        moduleId: "depth",
        factId: "depth:emodnet",
        value: "on land: no water depth at this point",
        kind: "unavailable",
        source: expect.objectContaining({ id: "emodnet-bathymetry", labelEn: "EMODnet" }),
      }),
    ]);
    expect(sourcedLedgerProblems(facts, payload)).toEqual([]);
  });

  it("the climatology section writes sourced wind and an explicit wave gap", async () => {
    const point = {
      wind_atlas: { most_likely: { speed_knots: 12, dir_deg: 90 } },
      wave: null,
      current: { speed_knots: 0.4 },
      cyclone: { tracks_in_month: 0 },
      invented_hs_m: 99,
    };
    mount(<ClimatologyLedgerSync status="ok" point={point} />);
    const facts = await writtenFacts();
    expect(sourcedLedgerProblems(facts, point)).toEqual([]);
    expect(facts.find((fact) => fact.factId === "climatology:wind-speed")).toMatchObject({
      value: 12,
      source: { id: "copernicus-marine", labelEn: "Copernicus Marine" },
    });
    expect(facts.find((fact) => fact.factId === "climatology:wave")).toMatchObject({
      value: "no data from Copernicus Marine",
      kind: "unavailable",
    });
    expect(facts.find((fact) => fact.factId === "climatology:cyclone-tracks")).toMatchObject({
      value: 0,
      source: { id: "ibtracs-noaa-ncei" },
    });
    expect(facts.some((fact) => fact.value === 99)).toBe(false);
  });
});
