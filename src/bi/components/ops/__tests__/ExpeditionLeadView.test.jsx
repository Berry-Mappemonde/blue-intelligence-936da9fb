import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import ExpeditionLeadView from "../ExpeditionLeadView";
import PlaceCard from "../../PlaceShell";
import { makeT } from "../../../i18n";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { assembleFieldKit, projectStation, projectStationIds, projectTail } from "@/lib/fieldkit";
import { emptySaltErrors, projectSaltReport } from "@/lib/salt-intrusion";

const apiGet = vi.hoisted(() =>
  vi.fn(async () => {
    throw new Error("offline");
  }),
);
vi.mock("../../../api", () => ({ default: { get: (...args) => apiGet(...args) } }));

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const place = {
  id: "san-juan",
  type: "port",
  name: "San Juan",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};
const fieldkit = assembleFieldKit(
  projectStation(read("fieldkit-station-332.json")),
  projectTail(read("fieldkit-tail-332.json")),
  projectStationIds(read("fieldkit-project-174.json")),
  Date.parse("2026-12-02T12:02:00.000Z"),
);
const salt = projectSaltReport(
  {
    latestContinuous: read("salt-ogc-sanjuan-continuous.json"),
    fieldMeasurements: null,
    ivWells: null,
    ivSeries: null,
    monitoringLocations: null,
    coopsStations: read("salt-coops-stations-excerpt.json"),
    coopsDatums: read("salt-coops-datums-9755371.json"),
    coopsWaterLevel: read("salt-coops-water-level-9755371.json"),
  },
  { requestedLat: place.lat, requestedLon: place.lon, lat: place.lat, lon: place.lon },
  "2026-12-04T02:34:00.000Z",
  emptySaltErrors(),
);

const sources = {
  ports: [{ id: "near-port", name: "Near port", type: "port", lat: 18.47, lon: -66.11 }],
  marinas: [
    { id: "far-marina", name: "Far marina", type: "marina", lat: 40.700554, lon: -74.01417 },
  ],
  truncated: false,
  salt,
  fieldkit,
  fieldkitCovered: true,
  harbourError: false,
  saltError: false,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Expedition lead", () => {
  it("lists harbours inside the user radius and labels the watermaker comparison", () => {
    const view = render(
      <ExpeditionLeadView lang="en" place={place} preset="pr-usvi" sources={sources} />,
    );
    expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
    expect(view.getByTestId("haven-port-near-port").textContent).toContain("Near port");
    expect(view.queryByTestId("haven-marina-far-marina")).toBeNull();
    expect(view.getByTestId("demo-vessel-label").textContent).toBe(DEMO_VESSEL_LABEL.en);
    expect(view.getByTestId("watermaker-salinity").textContent).toContain("0.201");
    expect(view.getByTestId("fieldkit-audit").textContent).toContain("0");
    expect(view.getByTestId("module-m2-pending").textContent).toBe("Not available yet");
    expect(view.getByTestId("module-m8-pending").textContent).toBe("Not available yet");
    expect(view.container.textContent).not.toMatch(/under-keel|ETOPO|1\.35/i);
    view.unmount();
    const french = render(
      <ExpeditionLeadView
        lang="fr"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, salt: null, fieldkit: null, fieldkitCovered: false }}
      />,
    );
    expect(french.getByTestId("ops-not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(french.getByTestId("demo-vessel-label").textContent).toBe(DEMO_VESSEL_LABEL.fr);
    expect(french.getByTestId("watermaker-audit").textContent).toContain(
      "Pas de conductivité spécifique",
    );
    expect(french.getByTestId("fieldkit-audit").textContent).toContain(
      "hors de la couverture FloodNet",
    );
  });

  it("prints catalogue coordinates at 5 decimals, not raw floats", () => {
    const ports = [
      { id: "raw", name: "Raw", type: "port", lat: 18.48830093383789, lon: -66.10123456789012 },
    ];
    const view = render(
      <ExpeditionLeadView
        lang="en"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, ports }}
      />,
    );
    expect(view.getByTestId("haven-port-raw").textContent).toContain(
      "Catalogue coordinates: 18.4883°, -66.10123°",
    );
    view.unmount();
    const french = render(
      <ExpeditionLeadView
        lang="fr"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, ports }}
      />,
    );
    expect(french.getByTestId("haven-port-raw").textContent).toContain(
      "Coordonnées du catalogue: 18.4883°, -66.10123°",
    );
  });

  it("keeps the salt panel closed until the accordion opens, then shows the expedition banner", async () => {
    const calls = [];
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    await waitFor(() => expect(view.getByTestId("place-card")).toBeTruthy());
    await waitFor(() => expect(view.getByTestId("accordion-water")).toBeTruthy());
    expect(calls.some((url) => url.includes("/api/salt-intrusion"))).toBe(false);
    fireEvent.click(view.getByTestId("accordion-salt").querySelector("button"));
    await waitFor(() =>
      expect(calls.some((url) => url.includes("/api/salt-intrusion"))).toBe(true),
    );
    fireEvent.click(view.getByTestId("place-view-expedition"));
    await waitFor(() =>
      expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation"),
    );
    expect(view.getByTestId("module-m2-pending").textContent).toBe("Not available yet");
    expect(view.getByTestId("module-m8-pending").textContent).toBe("Not available yet");
    fireEvent.click(view.getByTestId("place-view-captain"));
    expect((await view.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Not for navigation",
    );
  });
});
