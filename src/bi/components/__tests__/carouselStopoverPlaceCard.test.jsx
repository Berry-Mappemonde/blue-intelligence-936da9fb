import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { expeditionStops } from "../../lib/expeditionRoute";
import { formatDegrees } from "../../lib/formatDegrees";
import { placeForStopover } from "../../lib/stopoverPlace";
import { makeT } from "../../i18n";
import { notForNavAcceptanceText, writeNotForNavAccepted } from "../map/notForNav";
import { VISIBLE_OPS_VIEWS } from "../../registry/opsViews";
import App from "../../App";

const route = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../public/data/expedition-route.geojson",
    ),
    "utf8",
  ),
);
const stops = expeditionStops(route);
const stopNamed = (name) => stops.find((stop) => stop.name === name);

const { get, shell } = vi.hoisted(() => {
  const empty = { type: "FeatureCollection", features: [] };
  return {
    get: vi.fn(),
    shell: {
      preset: "world",
      place: null,
      stopId: null,
      placeError: false,
      basemap: "osm",
      presetFitKey: 0,
      stopFitKey: 0,
      snapshots: { marina: empty, port: empty, mpa: empty },
      states: { marina: "ok", port: "ok", mpa: "ok" },
      select: () => {},
      close: () => {},
      retry: () => {},
      choosePreset: (value) => {
        shell.preset = value;
        shell.stopId = null;
        shell.place = null;
      },
      chooseStop: (id) => {
        shell.stopId = id;
        shell.place = null;
        shell.preset = "world";
      },
      chooseBasemap: () => {},
    },
  };
});

vi.mock("../../api", () => ({ default: { get }, verifyZonePoe: vi.fn() }));
vi.mock("../../lib/usePlaces", () => ({ default: () => shell }));
vi.mock("../MapView", () => ({
  default: ({ onOpenStopover }) => (
    <button type="button" onClick={() => onOpenStopover?.("saint-maur")}>
      Open map stopover
    </button>
  ),
}));
vi.mock("../SwarmPanel", () => ({ default: () => null }));
vi.mock("../MarinasPanel", () => ({ default: () => null }));
vi.mock("../CapitaineriesPanel", () => ({ default: () => null }));
vi.mock("../FormalitiesPanel", () => ({ default: () => null }));
vi.mock("../AmpPanel", () => ({ default: () => null }));
vi.mock("../SciencePanel", () => ({ default: () => null }));
vi.mock("../ClimatologyPanel", () => ({ default: () => null }));
vi.mock("../AuditView", () => ({ default: () => null }));
vi.mock("../ReviewView", () => ({ default: () => null }));
vi.mock("../ZoneFiche", () => ({ default: () => null }));
vi.mock("../SettingsPanel", () => ({
  default: () => <div data-testid="settings-panel" />,
}));
vi.mock("../map/NotForNavModal", () => ({ default: () => null }));

function portFeature(id, name, lat, lon) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties: { id, name, lat, lon },
  };
}

function acceptEntry(lang) {
  localStorage.clear();
  localStorage.setItem("bi.lang", lang);
  const text = notForNavAcceptanceText(makeT);
  writeNotForNavAccepted(localStorage, text.title, text.body);
  shell.preset = "world";
  shell.place = null;
  shell.stopId = null;
}

describe("stopover place resolution", () => {
  it("keeps every route stop on its own coordinates when no official port is loaded", () => {
    for (const stop of stops) {
      const { place, properties } = placeForStopover(stop, []);
      expect(place.type).toBe("expedition");
      expect(place.name).toBe(stop.name);
      expect(place.lat).toBe(stop.lat);
      expect(place.lon).toBe(stop.lon);
      expect(properties).toBeNull();
    }
    expect(stops.map((stop) => stop.name)).toEqual([
      "Saint-Maur",
      "La Rochelle",
      "Ajaccio",
      "Fort-de-France",
      "Pointe-à-Pitre",
      "Gustavia",
      "Marigot",
      "Cayenne",
      "Saint-Pierre",
      "Papeete",
      "Mata-Utu",
      "Nouméa",
      "Dzaoudzi",
      "Tromelin",
      "Saint-Gilles",
      "Europa",
    ]);
  });

  it("reuses a loaded port of entry only when the name matches inside 8 km", () => {
    const laRochelle = stopNamed("La Rochelle");
    const named = portFeature(
      "poe-la-rochelle",
      "La Rochelle",
      laRochelle.lat + 0.02,
      laRochelle.lon,
    );
    const matched = placeForStopover(laRochelle, [named]);
    expect(matched.place.type).toBe("port");
    expect(matched.place.id).toBe("poe-la-rochelle");
    expect(matched.place.lat).toBe(named.properties.lat);
    expect(matched.place.lon).toBe(named.properties.lon);
    expect(matched.properties).toBe(named.properties);

    const far = portFeature("poe-far", "La Rochelle", laRochelle.lat + 0.1, laRochelle.lon);
    const unmatched = placeForStopover(laRochelle, [far]);
    expect(unmatched.place.type).toBe("expedition");
    expect(unmatched.place.lat).toBe(laRochelle.lat);
    expect(unmatched.place.lon).toBe(laRochelle.lon);

    const europa = stopNamed("Europa");
    const other = portFeature("poe-european", "European Harbour", europa.lat + 0.01, europa.lon);
    const official = portFeature("poe-europa", "Europa", europa.lat + 0.04, europa.lon);
    const chosen = placeForStopover(europa, [other, official]);
    expect(chosen.place.id).toBe("poe-europa");
    expect(chosen.place.lat).toBe(official.properties.lat);
  });
});

describe("carousel stopover card", () => {
  beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (path) => {
      if (path === "/route") return { data: route };
      if (path === "/funders") return { data: { total: 0, funders: [] } };
      if (path === "/categories") return { data: { groups: [] } };
      return { data: { type: "FeatureCollection", features: [] } };
    });
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  async function openApp(lang) {
    acceptEntry(lang);
    const view = render(<App />);
    await screen.findByRole("button", { name: "Fort-de-France" });
    return view;
  }

  it("stays closed until a stop is chosen, then closes from the card or World", async () => {
    const view = await openApp("en");
    expect(view.queryByTestId("place-card")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(view.queryByTestId("place-card")).toBeNull();

    fireEvent.click(screen.getByTestId("settings-toggle-btn"));
    expect(view.getByTestId("settings-panel")).toBeTruthy();

    const stop = stopNamed("Fort-de-France");
    fireEvent.click(screen.getByRole("button", { name: "Fort-de-France" }));
    const card = view.getByTestId("place-card");
    const header = card.querySelector("header");
    expect(header.querySelector("h2").textContent).toBe("Fort-de-France");
    expect(header.textContent).toContain("Berry-Mappemonde stopover");
    expect(header.textContent).not.toContain("Port of entry");
    expect(view.getByTestId("place-exact").textContent).toBe(
      `${formatDegrees(stop.lat)}°, ${formatDegrees(stop.lon)}°`,
    );
    for (const ops of VISIBLE_OPS_VIEWS) {
      expect(view.getByTestId(`place-view-${ops.id}`)).toBeTruthy();
    }
    expect(view.queryByTestId("settings-panel")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    expect(view.getByTestId("place-card").querySelector("h2").textContent).toBe("Fort-de-France");

    fireEvent.click(screen.getByRole("button", { name: "Close place" }));
    expect(view.queryByTestId("place-card")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Fort-de-France" }).getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Papeete" }));
    expect(view.getByTestId("place-card").querySelector("h2").textContent).toBe("Papeete");
    expect(view.getByTestId("place-exact").textContent).toBe(
      `${formatDegrees(stopNamed("Papeete").lat)}°, ${formatDegrees(stopNamed("Papeete").lon)}°`,
    );

    fireEvent.click(screen.getByRole("button", { name: "World" }));
    expect(view.queryByTestId("place-card")).toBeNull();
  });

  it("uses the French stopover label for Saint-Maur", async () => {
    const view = await openApp("fr");
    expect(view.queryByTestId("place-card")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Saint-Maur" }));
    const card = view.getByTestId("place-card");
    expect(card.querySelector("h2").textContent).toBe("Saint-Maur");
    expect(card.querySelector("header").textContent).toContain("Escale Berry-Mappemonde");
    expect(card.querySelector("header").textContent).not.toContain("Port d’entrée");
    const stop = stopNamed("Saint-Maur");
    expect(view.getByTestId("place-exact").textContent).toBe(
      `${formatDegrees(stop.lat)}°, ${formatDegrees(stop.lon)}°`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fermer le lieu" }));
    expect(view.queryByTestId("place-card")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tromelin" }));
    expect(view.getByTestId("place-card").querySelector("header").textContent).toContain(
      "Escale Berry-Mappemonde",
    );
    fireEvent.click(screen.getByRole("button", { name: "Monde" }));
    expect(view.queryByTestId("place-card")).toBeNull();
  });

  it("opens the same card from the map callback", async () => {
    const view = await openApp("en");
    fireEvent.click(screen.getByRole("button", { name: "Open map stopover" }));
    const stop = stopNamed("Saint-Maur");
    expect(view.getByTestId("place-card").querySelector("h2").textContent).toBe("Saint-Maur");
    expect(view.getByTestId("place-exact").textContent).toBe(
      `${formatDegrees(stop.lat)}°, ${formatDegrees(stop.lon)}°`,
    );
  });
});
