import { readFileSync } from "node:fs";
import { useEffect, useRef, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { M6_ABSENT_REASON } from "@/lib/multi-hazard";
import { clearPlaceModuleCsvs, placeCsvScope, readPlaceModuleCsvs } from "@/lib/place-module-csv";
import { M6_STRINGS } from "../../i18n/landfall/m6";
import MultiHazard from "./MultiHazard";
import LandSafetyWatch from "../ops/LandSafetyWatch";

const fixture = JSON.parse(readFileSync("src/lib/fixtures/m6-formula-ledger.json", "utf8"));

function Seeder({ facts, children }) {
  const api = useLandfallLedger();
  const [ready, setReady] = useState(false);
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return undefined;
    const id = setTimeout(() => {
      if (seeded.current) return;
      seeded.current = true;
      for (const fact of facts) api.upsertFact(fact);
      setReady(true);
    }, 0);
    return () => clearTimeout(id);
  }, [api, facts]);
  return ready ? children : null;
}

function mount(lang, facts, surface = "science", asOfUtc = null) {
  const View = surface === "ops" ? LandSafetyWatch : MultiHazard;
  return render(
    <LandfallLedgerProvider place={{ type: "port", id: "m6-fixture" }}>
      <Seeder facts={facts}>
        <View lang={lang} asOfUtc={asOfUtc} />
      </Seeder>
    </LandfallLedgerProvider>,
  );
}

describe("M6 panel", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps English and French copy in the same shape", () => {
    expect(Object.keys(M6_STRINGS.en).sort()).toEqual(Object.keys(M6_STRINGS.fr).sort());
    for (const key of Object.keys(M6_STRINGS.en)) {
      expect(M6_STRINGS.en[key].length).toBeGreaterThan(0);
      expect(M6_STRINGS.fr[key].length).toBeGreaterThan(0);
    }
  });

  it("builds a briefing from ledger facts and does not call the network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mount("en", fixture.facts, "science", fixture.asOfUtc);
    expect((await screen.findByTestId("m6-not-for-nav")).textContent).toContain(
      "Not for navigation",
    );
    expect(screen.getByTestId("m6-etopo").textContent).toContain("ETOPO is not used");
    expect(screen.getByTestId("m6-etopo").textContent).toContain(
      "Under-keel clearance is not computed",
    );
    expect(screen.queryByText(/Leopard/)).toBeNull();
    fireEvent.click(screen.getByTestId("m6-synthesize"));
    const briefing = await screen.findByTestId("m6-briefing");
    expect(briefing.textContent).toContain("Not for navigation");
    expect(briefing.textContent).toContain("0.5");
    expect(M6_STRINGS.en.moduleNotAvailable).toBe(M6_ABSENT_REASON.en);
    expect(briefing.textContent).toContain(`m8 absent ${M6_ABSENT_REASON.en}`);
    expect(screen.getByTestId("m6-value-storm-surge").getAttribute("data-value")).toBe("0.5");
    expect(screen.getByTestId("m6-row-sargassum").getAttribute("data-status")).toBe("absent");
    expect(screen.getByTestId("m6-row-salt").getAttribute("data-status")).toBe("stale");
    expect(screen.getByTestId("m6-row-salt").textContent).toContain("Stale");
    expect(screen.getByTestId("m6-row-salt").textContent).not.toContain(M6_ABSENT_REASON.en);
    expect(screen.getByTestId("m6-cascade-surge-river-compound").textContent).toContain(
      "10.1073/pnas.1620325114",
    );
    expect(screen.getByTestId("m6-absent-sargassum").textContent).toContain(M6_ABSENT_REASON.en);
    expect(screen.getByTestId("m6-row-sargassum").textContent).toContain("Registered");
    expect(screen.getByTestId("m6-row-sargassum").textContent).toContain(M6_ABSENT_REASON.en);
    expect(screen.getByTestId("m6-absent-m8").textContent).toContain(
      "Not in the science registry yet",
    );
    expect(screen.getByTestId("m6-absent-m8").textContent).not.toContain(M6_ABSENT_REASON.en);
    expect(screen.getByTestId("m6-rank-group-m").textContent).toContain("m1");
    expect(fetchMock).not.toHaveBeenCalled();
    cleanup();
    mount("fr", fixture.facts, "ops", fixture.asOfUtc);
    expect((await screen.findByTestId("m6-view-title")).textContent).toBe("Vue PC Sécurité Terre");
    expect(screen.getByTestId("m6-not-for-nav").textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(screen.getByTestId("m6-etopo").textContent).toContain("tirant d’eau sous quille");
    fireEvent.click(screen.getByTestId("m6-synthesize"));
    expect(M6_STRINGS.fr.moduleNotAvailable).toBe(M6_ABSENT_REASON.fr);
    expect((await screen.findByTestId("m6-briefing")).textContent).toContain(M6_ABSENT_REASON.fr);
    expect(screen.getByTestId("m6-absent-hypoxia").textContent).toContain(M6_ABSENT_REASON.fr);
    expect(screen.getByTestId("m6-row-hypoxia").textContent).toContain("Inscrit");
    expect(screen.getByTestId("m6-row-hypoxia").textContent).toContain(M6_ABSENT_REASON.fr);
    expect(screen.getByTestId("m6-row-m11").textContent).toContain("Entrée utilisateur");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hands its CSV to place exports under the same scope the exports read", async () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const place of [
      { type: "port", id: "m6-fixture", lat: 18.4655, lon: -66.1057 },
      { id: "m6-no-type", lat: 18.4655, lon: -66.1057 },
      { lat: 18.4655, lon: -66.1057 },
    ]) {
      clearPlaceModuleCsvs();
      render(
        <LandfallLedgerProvider place={place}>
          <Seeder facts={fixture.facts}>
            <MultiHazard lang="en" asOfUtc={fixture.asOfUtc} place={place} />
          </Seeder>
        </LandfallLedgerProvider>,
      );
      fireEvent.click(await screen.findByTestId("m6-synthesize"));
      await screen.findByTestId("m6-result");
      const stored = readPlaceModuleCsvs(placeCsvScope(place));
      expect(Object.keys(stored)).toEqual(["m6"]);
      expect(stored.m6).toContain("hazard,storm-surge");
      expect(readPlaceModuleCsvs(`undefined:${place.id}`)).toEqual({});
      cleanup();
    }
    clearPlaceModuleCsvs();
  });
});
