import { useEffect, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { M12_I18N } from "../../i18n/landfall/m12";
import { scienceModuleById } from "../../registry/scienceModules";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import {
  DEMO_USER_INPUT_EN,
  DEMO_USER_INPUT_FR,
  FAIR_DOI_NOTE_EN,
  FAIR_DOI_NOTE_FR,
  NAVIGABLE_DEPTH_EN,
  NAVIGABLE_DEPTH_FR,
  NOT_FOR_NAV_EN,
  NOT_FOR_NAV_FR,
} from "@/lib/fair-bundle";
import { parseStoredZip } from "@/lib/zip-store";
import { MOCK_ROUTE } from "../../lib/__tests__/journeyRelevance.test";
import FairBundle from "./FairBundle";

const fixture = JSON.parse(readFileSync("src/lib/fixtures/fair-bundle-ledger.json", "utf8"));
const place = fixture.place;

function Seed({ facts, lang, routeGeoJson }) {
  const { upsertFact } = useLandfallLedger();
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (phase === 0) {
      setPhase(1);
      return;
    }
    for (const fact of facts) upsertFact(fact);
  }, [phase, upsertFact, facts]);
  return <FairBundle place={place} lang={lang} routeGeoJson={routeGeoJson} />;
}

describe("FAIR bundle panel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("keeps English and French copy aligned", () => {
    expect(Object.keys(M12_I18N.en).sort()).toEqual(Object.keys(M12_I18N.fr).sort());
    expect(M12_I18N.en.notForNavigation).toBe(NOT_FOR_NAV_EN);
    expect(M12_I18N.fr.notForNavigation).toBe(NOT_FOR_NAV_FR);
    expect(M12_I18N.en.doiNote).toBe(FAIR_DOI_NOTE_EN);
    expect(M12_I18N.fr.doiNote).toBe(FAIR_DOI_NOTE_FR);
    expect(M12_I18N.en.notNavigableDepth).toBe(NAVIGABLE_DEPTH_EN);
    expect(M12_I18N.fr.notNavigableDepth).toBe(NAVIGABLE_DEPTH_FR);
    expect(M12_I18N.en.demoUserInput).toBe(DEMO_USER_INPUT_EN);
    expect(M12_I18N.fr.demoUserInput).toBe(DEMO_USER_INPUT_FR);
    expect(scienceModuleById("m12").titleEn).toBe(M12_I18N.en.title);
    expect(scienceModuleById("m12").titleFr).toBe(M12_I18N.fr.title);
    for (const key of Object.keys(M12_I18N.en)) {
      expect(M12_I18N.en[key].length).toBeGreaterThan(0);
      expect(M12_I18N.fr[key].length).toBeGreaterThan(0);
    }
  });

  it("asks for the ledger when it is not mounted", () => {
    render(<FairBundle place={place} lang="en" />);
    expect(screen.getByTestId("fair-outside-ledger").textContent).toContain("Landfall Ledger");
  });

  it("lists absent reasons, the demo vessel and both safety notes", async () => {
    render(
      <LandfallLedgerProvider place={{ type: place.type, id: place.id }}>
        <Seed facts={fixture.facts} lang="en" routeGeoJson={MOCK_ROUTE} />
      </LandfallLedgerProvider>,
    );
    expect(await screen.findByTestId("fair-absent-m1:gev")).toHaveTextContent(
      "No return level is computed.",
    );
    expect(screen.getByTestId("fair-not-for-nav").textContent).toContain("Not for navigation");
    expect(screen.getByTestId("fair-doi-note").textContent).toContain("not a DOI mint");
    expect(screen.getByTestId("fair-demo-captain:draft").textContent).toBe(DEMO_USER_INPUT_EN);
    expect(screen.getByTestId("fair-fact-fact:sentinel-stage").textContent).toContain(
      "Sentinel removed",
    );
    expect(screen.getByTestId("fair-value-fact:sentinel-stage").textContent).toBe("absent");
    expect(screen.getByTestId("fair-absent-fact:sentinel-stage").textContent).toContain(
      "not interpolated",
    );
    const blob = vi.fn();
    vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
      blob.mockReturnValue(value);
      return "blob:fair";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByTestId("fair-download"));
    const filename = screen.getByTestId("fair-filename").textContent ?? "";
    expect(filename).toContain("landfall-fair-san-juan-");
    const created = URL.createObjectURL.mock.calls[0]?.[0];
    const bytes = new Uint8Array(
      await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(created);
      }),
    );
    const zip = parseStoredZip(bytes);
    const manifest = zip.entries.find((entry) => entry.path === "metadata.jsonld");
    const metadata = JSON.parse(new TextDecoder().decode(manifest.data));
    expect(metadata.journey_relevance.context.opsView).toBe("science");
    expect(metadata.journey_relevance.sources.out_of_domain).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "floodnet-nyc" })]),
    );
    const paper = zip.entries.find((entry) => entry.path === "paper.qmd");
    expect(new TextDecoder().decode(paper?.data ?? new Uint8Array())).toContain(
      "A bundle is not a DOI mint.",
    );
    cleanup();
    render(
      <LandfallLedgerProvider place={{ type: place.type, id: `${place.id}-fr` }}>
        <Seed facts={fixture.facts} lang="fr" />
      </LandfallLedgerProvider>,
    );
    expect(await screen.findByTestId("fair-not-for-nav")).toHaveTextContent(
      "Ne pas utiliser pour la navigation",
    );
    expect(screen.getByTestId("fair-doi-note").textContent).toContain(
      "n'est pas une attribution de DOI",
    );
    expect(screen.getByTestId("fair-demo-captain:draft").textContent).toBe(DEMO_USER_INPUT_FR);
    expect(screen.getByTestId("fair-absent-m1:gev").textContent).toContain("n'est calculé");
  });
});
