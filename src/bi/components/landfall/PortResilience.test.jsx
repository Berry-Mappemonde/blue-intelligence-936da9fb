import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { M11_DEMO_LABEL, M11_NOT_FOR_NAV, quayFreeboardM } from "@/lib/port-resilience";
import { M11_STRINGS } from "../../i18n/landfall/m11";
import PortResilience from "./PortResilience";

const ports = JSON.parse(readFileSync("src/lib/fixtures/ports-poe-sample.json", "utf8"));
const marinas = JSON.parse(readFileSync("src/lib/fixtures/ports-marina-services.json", "utf8"));
const road = ports.features.find((feature) =>
  String(feature.properties.name).includes("Road Town"),
);
const esk = marinas.features.find((feature) => feature.properties.name === "Esköhamn");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubFetch(stationId = "9755371") {
  const calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      calls.push(target);
      if (target.includes("/api/coops")) {
        return new Response(
          JSON.stringify({
            sampled: { lat: 18.5, lon: -66.1 },
            requested: { lat: 18.46, lon: -66.12 },
            station: {
              id: stationId,
              name: stationId === "9755371" ? "San Juan" : "Charlotte Amalie",
              lat: 18.458944,
              lon: -66.11642,
              distanceKm: 1.2,
            },
            datums: { mhhwM: 1.512, mllwM: 1.032, gtM: 0.481, units: "meters", reason: null },
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }
      if (target.includes("/api/gnss-relay") && target.includes("site=")) {
        return new Response(JSON.stringify({ velocity: { mmPerYr: 1.25, sigmaMmPerYr: 0.2 } }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (target.includes("/api/gnss-relay")) {
        return new Response(JSON.stringify({ sites: [{ id: "P780" }] }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      if (target.includes("/api/poe/ports")) {
        return new Response(
          JSON.stringify({ type: "FeatureCollection", features: ports.features }),
          {
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (target.includes("/api/marinas")) {
        return new Response(
          JSON.stringify({ type: "FeatureCollection", features: marinas.features }),
          {
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response("missing", { status: 404 });
    }),
  );
  return calls;
}

function SeedEta({ children }) {
  const ledger = useLandfallLedger();
  const upsertFact = ledger.upsertFact;
  useEffect(() => {
    const timer = window.setTimeout(() => {
      upsertFact({
        moduleId: "storm-surge",
        factId: "m2:eta-total-m",
        labelEn: "Screening water level",
        labelFr: "Niveau d’eau de criblage",
        value: 0.4,
        unit: "m",
        kind: "computed",
        source: { id: "m2", labelEn: "M2", labelFr: "M2" },
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [upsertFact]);
  return children;
}

function panel(lang, place) {
  return (
    <LandfallLedgerProvider place={{ type: place.type, id: place.id }}>
      <SeedEta>
        <PortResilience place={place} preset="pr-usvi" lang={lang} />
      </SeedEta>
    </LandfallLedgerProvider>
  );
}

describe("M11 copy", () => {
  it("keeps English and French keys aligned with the required labels", () => {
    expect(Object.keys(M11_STRINGS.en).sort()).toEqual(Object.keys(M11_STRINGS.fr).sort());
    for (const key of Object.keys(M11_STRINGS.en)) {
      expect(M11_STRINGS.en[key].length).toBeGreaterThan(0);
      expect(M11_STRINGS.fr[key].length).toBeGreaterThan(0);
    }
    expect(M11_STRINGS.en.demoLabel).toBe(M11_DEMO_LABEL.en);
    expect(M11_STRINGS.fr.demoLabel).toBe(M11_DEMO_LABEL.fr);
    expect(M11_STRINGS.en.notForNavigation).toBe(M11_NOT_FOR_NAV.en);
    expect(M11_STRINGS.fr.notForNavigation).toBe(M11_NOT_FOR_NAV.fr);
  });
});

describe("PortResilience panel", () => {
  it("shows freeboard from the formula and does not pre-fill the quay from the demo vessel", async () => {
    const calls = stubFetch();
    const place = {
      id: road.properties.id,
      type: "port",
      name: road.properties.name,
      lat: 18.425766,
      lon: -64.6230914,
    };
    render(panel("en", place));
    expect(screen.getByTestId("m11-not-for-nav").textContent).toContain("Not for navigation");
    expect(screen.getByTestId("m11-z-quay").value).toBe("");
    await waitFor(() =>
      expect(screen.getByTestId("m11-datum").querySelector("option[value='STND']")).toBeTruthy(),
    );
    expect(screen.queryByTestId("m11-datum-empty")).toBeNull();
    expect(calls.some((url) => /etopo|nga\.mil/i.test(url))).toBe(false);
    expect(screen.getByTestId("m11-place-name").textContent).toContain("Road Town");
    expect(screen.getByTestId("m11-services-note").textContent).toMatch(/no non-empty berth/i);

    fireEvent.click(screen.getByTestId("m11-leopard-demo"));
    expect(screen.getByTestId("m11-z-quay").value).toBe("");
    expect(screen.getByTestId("m11-demo-label").textContent).toBe("Demo user input — Leopard 46");
    expect(screen.getByTestId("m11-vessel-draft").value).toBe("1.35");

    fireEvent.change(screen.getByTestId("m11-z-quay"), { target: { value: "3" } });
    fireEvent.change(screen.getByTestId("m11-datum"), { target: { value: "STND" } });
    const manual = quayFreeboardM({
      zQuayOnStationM: 3,
      hatM: 1.71,
      etaTM: 0.4,
      dslrM: 0.227,
      vUpMmPerYr: 1.25,
      year: 2050,
    });
    await waitFor(() =>
      expect(screen.getByTestId("m11-card-2050").getAttribute("data-tag")).toBe("derived"),
    );
    expect(Number(screen.getByTestId("m11-card-2050").getAttribute("data-value"))).toBeCloseTo(
      manual,
      8,
    );
    expect(Number(screen.getByTestId("m11-card-2050").getAttribute("data-value"))).toBeCloseTo(
      0.71925,
      8,
    );
    expect(screen.getByTestId("m11-card-2026").getAttribute("data-tag")).toBe("absent");
    expect(screen.getByTestId("m11-card-2026").textContent).toMatch(/not interpolated/i);
    expect(screen.getByTestId("m11-fact-m11:channel-depth").getAttribute("data-tag")).toBe(
      "absent",
    );
  });

  it("lists only recorded marina services and the French banner", async () => {
    stubFetch();
    const place = {
      id: esk.properties.id,
      type: "marina",
      name: esk.properties.name,
      lat: 60.7870522,
      lon: 17.3163026,
    };
    render(panel("fr", place));
    expect(screen.getByTestId("m11-not-for-nav").textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    await waitFor(() => expect(screen.getByTestId("m11-service-berth")).toBeTruthy());
    expect(screen.getByTestId("m11-service-berth").textContent).toContain("capacity=50");
    expect(screen.getByTestId("m11-service-supply").textContent).toContain("drinking_water=yes");
    expect(screen.getByTestId("m11-service-tech").textContent).toContain(
      "sanitary_dump_station=yes",
    );
    expect(screen.getByTestId("m11-service-shore").textContent).toContain("shower=yes");
    expect(screen.queryByTestId("m11-demo-label")).toBeNull();
    fireEvent.click(screen.getByTestId("m11-leopard-demo"));
    expect(screen.getByTestId("m11-demo-label").textContent).toBe(
      "Entrée utilisateur de démo — Leopard 46",
    );
    expect(screen.getByTestId("m11-z-quay").value).toBe("");
  });

  it("keeps a decimal typed into the Leopard draft", async () => {
    stubFetch();
    const place = {
      id: road.properties.id,
      type: "port",
      name: road.properties.name,
      lat: 18.425766,
      lon: -64.6230914,
    };
    render(panel("en", place));
    fireEvent.click(screen.getByTestId("m11-leopard-demo"));
    const draft = screen.getByTestId("m11-vessel-draft");
    expect(draft).toHaveValue("1.35");
    const user = userEvent.setup({ delay: null });
    await user.clear(draft);
    let typed = "";
    for (const ch of "2.1") {
      typed += ch;
      await user.type(draft, ch);
      expect(draft).toHaveValue(typed);
    }
    await user.clear(draft);
    await user.type(draft, "1,2");
    expect(draft).toHaveValue("1,2");
    expect(screen.getByTestId("m11-vessel-margin")).toHaveValue("0.6");
    expect(screen.getByTestId("m11-vessel-sounding")).toHaveValue("2.5");
    expect(screen.getByTestId("m11-vessel-dock")).toHaveValue("2.2");
    expect(screen.getByTestId("m11-z-quay")).toHaveValue("");
  });

  it("explains an empty quay datum list when this app has no datum table for the station", async () => {
    stubFetch("9751639");
    const place = {
      id: road.properties.id,
      type: "port",
      name: road.properties.name,
      lat: 18.425766,
      lon: -64.6230914,
    };
    render(panel("en", place));
    await waitFor(() => expect(screen.getByTestId("m11-datum-empty")).toBeTruthy());
    expect(
      [...screen.getByTestId("m11-datum").querySelectorAll("option")].map((option) => option.value),
    ).toEqual([""]);
    expect(screen.getByTestId("m11-datum-empty").textContent).toBe(
      "This app only holds a datum table for station 9755371 (San Juan). No datum can be selected for this station.",
    );
    expect(screen.getByTestId("m11-not-for-nav").textContent).toContain("Not for navigation");
    cleanup();
    stubFetch("9751639");
    render(panel("fr", place));
    await waitFor(() =>
      expect(screen.getByTestId("m11-datum-empty").textContent).toBe(
        "Cette application ne dispose d’une table de références que pour la station 9755371 (San Juan). Aucune référence ne peut être choisie pour cette station.",
      ),
    );
  });
});
