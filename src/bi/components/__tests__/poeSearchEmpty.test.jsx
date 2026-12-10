import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import { foldSearchText, portSearchHaystack } from "../../lib/searchText";
import { zoneSearchHaystack } from "../map/zoneLabel";
import FormalitiesPanel from "../FormalitiesPanel";
import { PortPlaceList } from "../PlaceShell";
import { PLACE_STRINGS, portsSearchEmptyMessage } from "../placeShellShared";

afterEach(cleanup);

const port = (id, name, extra = {}) => ({
  type: "Feature",
  properties: { id, name, ...extra },
});

const zones = {
  items: [
    {
      mrgid: 1,
      name: "Polynésie française",
      label: "Polynésie française",
      sovereign: "France",
      iso2: "PF",
      status: "ia",
      poe_count: 0,
    },
    {
      mrgid: 2,
      name: "Côte d'Ivoire",
      label: "Côte d'Ivoire",
      sovereign: "Côte d'Ivoire",
      iso2: "CI",
      status: "ia",
      poe_count: 2,
    },
  ],
  summary: { by_status: { ia: 2 }, total_ports: 2 },
};

describe("search folding", () => {
  it("treats accents, apostrophes and the okina as the same letters", () => {
    const folded = foldSearchText("Papeete");
    expect(foldSearchText("Pape'ete")).toBe(folded);
    expect(foldSearchText("Pape’ete")).toBe(folded);
    expect(foldSearchText("Papeʻete")).toBe(folded);
    expect(foldSearchText("Papéete")).toBe(folded);
    expect(foldSearchText("Mulegé")).toBe("mulege");
    expect(foldSearchText("Nukuʻalofa")).toBe("nukualofa");
    expect(foldSearchText("Pointe-à-Pitre")).toBe("pointe a pitre");
    expect(foldSearchText("pointe a pitre")).toBe("pointe a pitre");
  });

  it("folds a zone name without turning a harbour into that zone", () => {
    expect(zoneSearchHaystack(zones.items[0])).toContain("polynesie francaise");
    expect(zoneSearchHaystack(zones.items[1])).toContain("cote divoire");
    expect(zoneSearchHaystack(zones.items[0])).not.toContain("papeete");
  });
});

describe("bundled ports of entry", () => {
  it("finds accented names the old search missed", () => {
    const world = JSON.parse(readFileSync("public/data/places-v1/world/port.json", "utf8"));
    expect(world.snapshot.truncated).toBe(false);
    expect(world.snapshot.placeType).toBe("port");
    const mulege = world.features.find((feature) => feature.properties?.name === "Mulegé");
    const nuku = world.features.find((feature) =>
      foldSearchText(feature.properties?.name ?? "").includes("nukualofa"),
    );
    expect(mulege).toBeTruthy();
    expect(nuku).toBeTruthy();
    expect(String(mulege.properties.name).toLowerCase().includes("mulege")).toBe(false);
    expect(foldSearchText(portSearchHaystack(mulege)).includes("mulege")).toBe(true);
    expect(String(nuku.properties.name).toLowerCase().includes("nukualofa")).toBe(false);
    expect(foldSearchText(portSearchHaystack(nuku)).includes("nukualofa")).toBe(true);
  });
});

describe("ports of entry search", () => {
  const complete = {
    features: [
      port("a", "Mulegé", { city: "Mulegé", zone_name: "Mexico" }),
      port("b", "Deep water Harbor", { city: "St. John's", zone_name: "Antigua and Barbuda" }),
      port("c", "Port de Pointe-à-Pitre"),
    ],
    snapshot: { truncated: false },
  };

  it("says a name is not in our catalogue, which may be incomplete, in English and French", () => {
    const { unmount } = render(
      <PortPlaceList data={complete} status="ok" onSelect={() => {}} lang="en" />,
    );
    fireEvent.change(screen.getByTestId("ports-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByRole("status")).toHaveTextContent(PLACE_STRINGS.en.portsSearchNoMatch);
    expect(screen.queryByRole("button", { name: /Mulegé/ })).toBeNull();
    fireEvent.click(screen.getByTestId("ports-search-clear"));
    expect(screen.queryByTestId("ports-search-empty")).toBeNull();
    expect(screen.getByRole("button", { name: /Mulegé/ })).toBeTruthy();
    unmount();

    render(<PortPlaceList data={complete} status="ok" onSelect={() => {}} lang="fr" />);
    fireEvent.change(screen.getByTestId("ports-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByRole("status")).toHaveTextContent(PLACE_STRINGS.fr.portsSearchNoMatch);
    for (const lang of ["en", "fr"]) {
      const text = PLACE_STRINGS[lang].portsSearchNoMatch;
      // Says what the list is, that it may be incomplete, and where to check.
      expect(text).toContain("Blue Intelligence");
      expect(text).toMatch(/may be incomplete|peut être incomplet/);
      expect(text).toMatch(/can still be a port of entry|peut quand même être un port d’entrée/);
      expect(text).toMatch(/official sources|sources officielles/);
      // Never claims to be the official register or to cover every port.
      expect(text).not.toMatch(/register|registre|every port|tous les ports|complete list/i);
    }
  });

  it("says only part of the catalogue is loaded when the list is partial or unmarked", () => {
    expect(portsSearchEmptyMessage({ truncated: false }, PLACE_STRINGS.en)).toBe(
      PLACE_STRINGS.en.portsSearchNoMatch,
    );
    expect(portsSearchEmptyMessage({ truncated: true }, PLACE_STRINGS.en)).toBe(
      PLACE_STRINGS.en.portsSearchNoMatchPartial,
    );
    expect(portsSearchEmptyMessage(null, PLACE_STRINGS.fr)).toBe(
      PLACE_STRINGS.fr.portsSearchNoMatchPartial,
    );
    for (const lang of ["en", "fr"]) {
      const text = PLACE_STRINGS[lang].portsSearchNoMatchPartial;
      expect(text).toMatch(/only part of Blue Intelligence’s catalogue|qu’une partie du catalogue/);
      expect(text).not.toMatch(/register|registre/i);
    }
    render(
      <PortPlaceList
        data={{
          features: complete.features,
          snapshot: {
            truncated: true,
            generatedAt: "2026-12-07T06:57:40.924Z",
            version: "places-v1",
            returned: 3,
            total: 10,
          },
        }}
        status="ok"
        onSelect={() => {}}
        lang="en"
      />,
    );
    fireEvent.change(screen.getByTestId("ports-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByTestId("ports-search-empty")).toHaveTextContent(
      PLACE_STRINGS.en.portsSearchNoMatchPartial,
    );
  });

  it("matches accents, apostrophes and the town, and ignores a blank search", () => {
    render(<PortPlaceList data={complete} status="ok" onSelect={() => {}} lang="en" />);
    const input = screen.getByTestId("ports-search-input");
    fireEvent.change(input, { target: { value: "   " } });
    expect(screen.queryByTestId("ports-search-empty")).toBeNull();
    expect(screen.getByRole("button", { name: /Pointe-à-Pitre/ })).toBeTruthy();

    fireEvent.change(input, { target: { value: "pointe a pitre" } });
    expect(screen.getByRole("button", { name: /Pointe-à-Pitre/ })).toBeTruthy();
    fireEvent.change(input, { target: { value: "pointe-a-pitre" } });
    expect(screen.getByRole("button", { name: /Pointe-à-Pitre/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Mulegé/ })).toBeNull();

    fireEvent.change(input, { target: { value: "st. johns" } });
    expect(screen.getByRole("button", { name: /Deep water Harbor/ })).toBeTruthy();
    expect(screen.queryByTestId("ports-search-empty")).toBeNull();
  });

  it("would find Pape'ete if the catalogue listed that spelling", () => {
    render(
      <PortPlaceList
        data={{
          features: [port("p", "Pape'ete", { city: "Papeete", zone_name: "French Polynesia" })],
          snapshot: { truncated: false },
        }}
        status="ok"
        onSelect={() => {}}
        lang="en"
      />,
    );
    fireEvent.change(screen.getByTestId("ports-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByRole("button", { name: /Pape'ete/ })).toBeTruthy();
    expect(screen.queryByTestId("ports-search-empty")).toBeNull();
  });

  it("finds Mulegé and Nukuʻalofa in the published list", () => {
    const world = JSON.parse(readFileSync("public/data/places-v1/world/port.json", "utf8"));
    render(<PortPlaceList data={world} status="ok" onSelect={() => {}} lang="en" />);
    const input = screen.getByTestId("ports-search-input");
    fireEvent.change(input, { target: { value: "mulege" } });
    expect(screen.queryByTestId("ports-search-empty")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Mulegé/ }).length).toBeGreaterThan(0);
    fireEvent.change(input, { target: { value: "nukualofa" } });
    expect(screen.getByRole("button", { name: /Queen Salote/ })).toBeTruthy();
  });
});

describe("EEZ search in ports of entry", () => {
  const props = {
    zones,
    zonesLoading: false,
    onSelectZone: () => {},
  };

  it("says when a search matches no zone, without claiming the port is not a port of entry", () => {
    const t = makeT("en");
    expect(t("poeSearchNoMatch").startsWith("No matching country or EEZ.")).toBe(true);
    render(<FormalitiesPanel {...props} t={t} lang="en" />);
    fireEvent.change(screen.getByTestId("poe-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByTestId("poe-search-empty")).toHaveTextContent(t("poeSearchNoMatch"));
    expect(screen.queryByTestId("poe-zone-row-1")).toBeNull();
    expect(screen.queryByTestId("poe-zone-row-2")).toBeNull();
    fireEvent.click(screen.getByTestId("poe-search-clear"));
    expect(screen.queryByTestId("poe-search-empty")).toBeNull();
    expect(screen.getByTestId("poe-zone-row-1")).toBeTruthy();
  });

  it("says the same in French and still finds an accented or apostrophe zone", () => {
    const t = makeT("fr");
    expect(t("poeSearchNoMatch").startsWith("Aucun pays ni ZEE correspondant")).toBe(true);
    render(<FormalitiesPanel {...props} t={t} lang="fr" />);
    const input = screen.getByTestId("poe-search-input");
    fireEvent.change(input, { target: { value: "Papeete" } });
    expect(screen.getByRole("status")).toHaveTextContent(t("poeSearchNoMatch"));
    fireEvent.change(input, { target: { value: "polynesie" } });
    expect(screen.queryByTestId("poe-search-empty")).toBeNull();
    expect(screen.getByTestId("poe-zone-row-1")).toBeTruthy();
    expect(screen.queryByTestId("poe-zone-row-2")).toBeNull();
    fireEvent.change(input, { target: { value: "cote divoire" } });
    expect(screen.getByTestId("poe-zone-row-2")).toBeTruthy();
    expect(screen.queryByTestId("poe-zone-row-1")).toBeNull();
  });

  it("keeps the empty register message for a list that has not loaded", () => {
    const t = makeT("en");
    const { rerender } = render(
      <FormalitiesPanel t={t} lang="en" zones={{ items: [] }} zonesLoading />,
    );
    expect(screen.getByText(t("poeZonesLoading"))).toBeTruthy();
    expect(screen.queryByTestId("poe-search-empty")).toBeNull();
    rerender(<FormalitiesPanel t={t} lang="en" zones={{ items: [] }} zonesLoading={false} />);
    expect(screen.getByText(t("poeZonesEmpty"))).toBeTruthy();
    expect(screen.queryByTestId("poe-search-empty")).toBeNull();
  });

  it("says the status filter is empty when the name itself is in the list", () => {
    const t = makeT("en");
    render(<FormalitiesPanel {...props} t={t} lang="en" />);
    fireEvent.change(screen.getByTestId("poe-status-filter"), { target: { value: "erreur" } });
    expect(screen.getByTestId("poe-search-empty")).toHaveTextContent(t("poeStatusNoMatch"));
    expect(screen.queryByTestId("poe-search-clear")).toBeNull();
    fireEvent.change(screen.getByTestId("poe-search-input"), { target: { value: "Papeete" } });
    expect(screen.getByTestId("poe-search-empty")).toHaveTextContent(t("poeSearchNoMatch"));
    fireEvent.click(screen.getByTestId("poe-search-clear"));
    expect(screen.getByTestId("poe-search-empty")).toHaveTextContent(t("poeStatusNoMatch"));
    fireEvent.click(screen.getByTestId("poe-status-clear"));
    expect(screen.queryByTestId("poe-search-empty")).toBeNull();
    expect(screen.getByTestId("poe-zone-row-2")).toBeTruthy();
  });
});
