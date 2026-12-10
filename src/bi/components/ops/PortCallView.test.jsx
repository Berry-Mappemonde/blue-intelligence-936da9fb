import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { PORT_CALL_I18N } from "../../i18n/ops/port-call";
import { interpretOverpass, parseMacrostrat } from "@/lib/port-call";
import { useEffect, useState } from "react";
import PortCallView from "./PortCallView";
import { reasonText } from "./portCallShared";

const read = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const place = { type: "port", id: "sanjuan", lat: 18.4655, lon: -66.1057, name: "San Juan" };

function WithMeasuredTp({ fact, children }) {
  const ledger = useLandfallLedger();
  const upsertFact = ledger.upsertFact;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      upsertFact(fact);
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [fact, upsertFact]);
  if (!ready) return null;
  return children;
}

function leafKeys(value, prefix = "") {
  if (value == null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    leafKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("Port call view", () => {
  it("keeps English and French keys aligned and does not invent a default period", () => {
    expect(leafKeys(PORT_CALL_I18N.en).sort()).toEqual(leafKeys(PORT_CALL_I18N.fr).sort());
    expect(PORT_CALL_I18N.en.notForNavigation).toBe("Not for navigation");
    expect(PORT_CALL_I18N.fr.notForNavigation).toBe("Ne pas utiliser pour la navigation");
    expect(PORT_CALL_I18N.en.notMedicalAdvice).toBe("Not medical advice.");
    expect(PORT_CALL_I18N.fr.notMedicalAdvice).toBe("Ceci n’est pas un avis médical.");
    expect(PORT_CALL_I18N.en.osmNotCertification.toLowerCase()).toContain(
      "not an organic certification",
    );
    expect(JSON.stringify(PORT_CALL_I18N)).not.toMatch(/default period|période par défaut de \d/i);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the navigation banner, withholds the metronome, and lists a recorded market", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker disabled in this test");
        }
      },
    );
    const marketplace = interpretOverpass(200, read("overpass-sanjuan-marketplace.json"));
    const shops = interpretOverpass(200, read("overpass-sanjuan-food-shop.json"));
    const macro = parseMacrostrat(JSON.parse(read("macrostrat-sanjuan.json")));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const target = String(url);
        if (target.includes("group=food")) {
          return Response.json({
            families: [
              {
                family: "marketplace",
                available: true,
                reason: null,
                elements: marketplace.elements,
              },
              { family: "food-shop", available: true, reason: null, elements: shops.elements },
            ],
          });
        }
        if (target.includes("group=spa")) {
          return Response.json({
            families: [
              { family: "soap-maker", available: false, reason: "html_200", elements: null },
            ],
          });
        }
        if (target.includes("group=sights")) return Response.json({ families: [] });
        if (target.includes("/api/macrostrat"))
          return Response.json({
            available: true,
            sourceUrl: "https://macrostrat.org/api/v2/geologic_units/map?lat=18.4655&lng=-66.1057",
            units: macro.units,
          });
        if (target.includes("/api/wikipedia"))
          return Response.json({ available: true, items: [], dropped: 0 });
        if (target.includes("/api/obis"))
          return Response.json({
            available: false,
            reason: "missing_results",
            redlist: { available: false, results: [] },
            occurrences: { available: false, results: [] },
          });
        if (target.includes("/api/inaturalist"))
          return Response.json({ available: true, partial: true, results: [] });
        if (target.includes("/api/amp"))
          return Response.json({ type: "FeatureCollection", features: [] });
        return new Response("no", { status: 404 });
      }),
    );
    const placeProps = {
      confidence_level: "C3",
      official_evidence: { quote: "Report on arrival.", url: "https://authority.example/arrival" },
    };
    render(
      <LandfallLedgerProvider place={place}>
        <PortCallView place={place} placeProps={placeProps} lang="en" />
      </LandfallLedgerProvider>,
    );
    expect(screen.getByTestId("portcall-not-for-nav").textContent).toContain("Not for navigation");
    expect(screen.getByTestId("portcall-not-medical").textContent).toBe("Not medical advice.");
    expect(screen.getByTestId("portcall-metronome-absent")).toBeTruthy();
    expect(screen.queryByTestId("portcall-metronome")).toBeNull();
    expect(screen.getByText("BI V3 · C3")).toBeInTheDocument();
    expect(screen.getByText("Report on arrival.")).toBeInTheDocument();
    expect(await screen.findAllByTestId("portcall-poi")).toHaveLength(7);
    expect(screen.getByText("Luna Market")).toBeTruthy();
    expect(screen.getByText("Artificial fill")).toBeTruthy();
    const fill = screen.getAllByTestId("portcall-lith-unit")[0];
    expect(fill?.getAttribute("data-lith")).toBe("");
    expect(fill?.textContent).toContain("Empty in the source.");
    expect(screen.getByTestId("portcall-family-soap-maker").textContent).toContain("HTML page");
  });

  it("paces the metronome only when a measured Tp fact is present", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker disabled in this test");
        }
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const target = String(url);
        if (target.includes("/api/overpass")) return Response.json({ families: [] });
        if (target.includes("/api/amp"))
          return Response.json({ type: "FeatureCollection", features: [] });
        return Response.json({ available: true, items: [], results: [], units: [], families: [] });
      }),
    );
    const fact = {
      moduleId: "m8",
      factId: "m8:wave-period-s",
      labelEn: "Wave period",
      labelFr: "Période de vague",
      value: 4.4,
      unit: "s",
      kind: "measured",
      source: {
        id: "open-meteo-marine",
        labelEn: "Open-Meteo",
        labelFr: "Open-Meteo",
        url: "https://open-meteo.com/",
      },
    };
    render(
      <LandfallLedgerProvider place={place}>
        <WithMeasuredTp fact={fact}>
          <PortCallView place={place} lang="fr" />
        </WithMeasuredTp>
      </LandfallLedgerProvider>,
    );
    // Wait for the ledger fact to arrive instead of a fixed sleep (flaky on loaded CI runners).
    const metronome = await screen.findByTestId("portcall-metronome", {}, { timeout: 3000 });
    expect(screen.getByTestId("portcall-not-for-nav").textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(metronome.getAttribute("data-interval-s")).toBe("4.4");
    expect(screen.getByTestId("portcall-open-meteo").textContent).toContain("Open-Meteo.com");
    expect(screen.getByTestId("portcall-not-medical").textContent).toBe(
      "Ceci n’est pas un avis médical.",
    );
  });
});

describe("Port call reason text", () => {
  it("turns a relay error status into a sentence instead of showing http_502", () => {
    expect(reasonText(PORT_CALL_I18N.en, "http_502")).toBe(
      "The source is not answering right now (error 502). Try again in a few minutes.",
    );
    expect(reasonText(PORT_CALL_I18N.fr, "http_429")).toBe(
      "La source ne répond pas pour le moment (erreur 429). Réessayez dans quelques minutes.",
    );
  });
  it("keeps named reasons and passes unknown ones through", () => {
    expect(reasonText(PORT_CALL_I18N.en, "timeout")).toBe("The source timed out.");
    expect(reasonText(PORT_CALL_I18N.en, "something_new")).toBe("something_new");
    expect(reasonText(PORT_CALL_I18N.en, null)).toBe("");
  });
});
