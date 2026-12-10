import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { makeT } from "../../i18n";
import PlaceCard from "../PlaceShell";
import ShoreWatchroom from "./ShoreWatchroom";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

afterEach(() => {
  cleanup();
  apiGet.mockReset();
});

const measuredDepth = {
  moduleId: "depth",
  factId: "depth:emodnet",
  labelEn: "EMODnet depth",
  labelFr: "Profondeur EMODnet",
  value: 12.5,
  unit: "m",
  kind: "measured",
  source: {
    id: "emodnet-bathymetry",
    labelEn: "EMODnet",
    labelFr: "EMODnet",
    url: "https://emodnet.ec.europa.eu/",
  },
};

const gap = {
  moduleId: "climatology",
  factId: "climatology:wind",
  labelEn: "Wind",
  labelFr: "Vent",
  value: "no data from Copernicus Marine",
  unit: null,
  kind: "unavailable",
  source: { id: "copernicus-marine", labelEn: "Copernicus Marine", labelFr: "Copernicus Marine" },
};

const userInput = {
  moduleId: "clearance",
  factId: "clearance:draft",
  labelEn: "Draft",
  labelFr: "Tirant d’eau",
  value: 1.35,
  unit: "m",
  kind: "user_input",
  source: { id: "demo-vessel", labelEn: DEMO_VESSEL_LABEL.en, labelFr: DEMO_VESSEL_LABEL.fr },
};

function Seed({ facts }) {
  const ledger = useLandfallLedger();
  const upsert = ledger.upsertFact;
  useEffect(() => {
    const handle = window.setTimeout(() => {
      for (const fact of facts) upsert(fact);
    }, 0);
    return () => window.clearTimeout(handle);
  }, [facts, upsert]);
  return null;
}

function mount(lang, place, facts, status = { depthStatus: "ok", climateStatus: "ok" }) {
  return render(
    <LandfallLedgerProvider place={place}>
      <Seed facts={facts} />
      <ShoreWatchroom lang={lang} place={place} {...status} />
    </LandfallLedgerProvider>,
  );
}

describe("Shore Watchroom", () => {
  it("shows sourced facts in English and French and keeps the demo label exact", async () => {
    const place = { type: "port", id: "sju" };
    const english = mount("en", place, [measuredDepth, gap, userInput]);
    await waitFor(() =>
      expect(english.getAllByTestId("shore-fact-value").map((node) => node.textContent)).toEqual([
        "1.35 m",
        "12.5 m",
        "no data from Copernicus Marine",
      ]),
    );
    expect(english.getByTestId("ops-view-shore").textContent).toContain(DEMO_VESSEL_LABEL.en);
    expect(english.getByTestId("ops-view-shore").textContent).toContain(
      "This watch is not an official warning product.",
    );
    expect(english.getByTestId("ops-view-shore").textContent).not.toContain("Wave 3");
    expect(english.getByTestId("ops-view-shore").textContent).not.toContain("99");
    cleanup();

    const french = mount("fr", place, [measuredDepth, gap, userInput]);
    await waitFor(() =>
      expect(french.getAllByTestId("shore-fact-value").map((node) => node.textContent)).toEqual([
        "1.35 m",
        "12.5 m",
        "aucune donnée de Copernicus Marine",
      ]),
    );
    expect(french.getByTestId("shore-intro").textContent).toContain(
      "Cette veille n’est pas un produit d’alerte officiel.",
    );
    expect(french.getByTestId("ops-view-shore").textContent).toContain(DEMO_VESSEL_LABEL.fr);
    expect(french.getByTestId("ops-view-shore").textContent).toContain("Vent");
    expect(french.getByTestId("ops-view-shore").textContent).not.toContain("no data from");
  });

  it("says when the place is not a port and when a settled section has no fact", () => {
    const view = mount("en", { type: "marina", id: "m1" }, [], {
      depthStatus: "error",
      climateStatus: "error",
    });
    expect(view.getByTestId("shore-clearance-not-port").textContent).toContain(
      "not a port of entry",
    );
    expect(view.getByTestId("shore-empty-depth").textContent).toContain("No sourced fact");
    expect(view.getByTestId("shore-empty-climatology")).toBeTruthy();
    expect(view.queryByTestId("shore-fact")).toBeNull();
    cleanup();
    const french = mount("fr", { type: "marina", id: "m2" }, [], {
      depthStatus: "ok",
      climateStatus: "ok",
    });
    expect(french.getByTestId("shore-clearance-not-port").textContent).toContain(
      "pas un port d’entrée",
    );
  });

  it("does not wait for clearance on a Science point or a Climatology cell", () => {
    for (const bridgeKind of ["science", "climo"]) {
      const view = mount("en", { type: "port", bridgeKind, id: `${bridgeKind}:1` }, []);
      expect(view.getByTestId("shore-clearance-not-port").textContent).toContain(
        "not a port of entry",
      );
      cleanup();
    }
  });

  it("replaces the place-card placeholder with the ledger watchroom", async () => {
    apiGet.mockImplementation(async (path) => {
      if (String(path).includes("depth")) return { data: { depth_m: 12.5, on_land: false } };
      if (String(path).includes("climatology"))
        return { data: { relay: { sampled: { lat: 18.5, lon: -66 } } } };
      throw new Error(String(path));
    });
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
            status: 502,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    const place = {
      id: "sju",
      type: "port",
      name: "San Juan Harbor",
      lat: 18.4655,
      lon: -66.1057,
      bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
      selectionSource: "map",
    };
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="fr"
        t={makeT("fr")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    fireEvent.click(view.getByTestId("place-view-shore"));
    const shore = view.getByTestId("ops-view-shore");
    expect(shore.textContent).not.toContain("Wave 3");
    expect(shore.textContent).toContain("PC Terre");
    await waitFor(() => expect(shore.textContent).toContain("12.5 m"));
    expect(shore.textContent).toContain("aucune donnée de Copernicus Marine");
    expect(readFileSync("src/bi/components/PlaceShell.jsx", "utf8")).toContain("<ShoreWatchroom");
  });
});
