import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { makeT } from "../../i18n";
import SciencePanel from "../SciencePanel";

const t = makeT("en");

describe("following the map", () => {
  const at = (id, lon, lat, extra = {}) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties: { id, name: `Item ${id}`, source: "sextant", kind: "dataset", ...extra },
  });
  const larochelle = at("lr", -1.15, 46.15);
  const roadTown = at("rt", -64.62, 18.42);
  const track = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [-10, 40],
        [-1.2, 46.1],
      ],
    },
    properties: { id: "cr", name: "Cruise", source: "csr", kind: "cruise" },
  };
  const sci = { type: "FeatureCollection", features: [larochelle, roadTown, track] };
  // The map view around La Rochelle, as MapView reports it.
  const view = "-2.000,45.500,-0.500,46.800";

  it("lists only what is on the map when zoomed in", () => {
    render(<SciencePanel t={t} science={sci} viewport={view} />);
    expect(screen.getByTestId("science-row-lr")).toBeInTheDocument();
    expect(screen.getByTestId("science-row-cr")).toBeInTheDocument();
    expect(screen.queryByTestId("science-row-rt")).toBeNull();
    expect(screen.getByTestId("science-follow-map")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("science-count")).toHaveTextContent(
      "2 in this map view · 3 everywhere",
    );
  });

  it("can be switched off, and a search still looks everywhere", () => {
    render(<SciencePanel t={t} science={sci} viewport={view} />);
    fireEvent.change(screen.getByTestId("science-search-input"), {
      target: { value: "Item rt" },
    });
    expect(screen.getByTestId("science-row-rt")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("science-search-input"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("science-follow-map"));
    expect(screen.getByTestId("science-row-rt")).toBeInTheDocument();
    expect(screen.getByTestId("science-follow-map")).toHaveAttribute("aria-pressed", "false");
  });

  it("says so when nothing is in view, with a way out", () => {
    render(<SciencePanel t={t} science={sci} viewport="100,10,101,11" />);
    expect(screen.getByTestId("science-filter-empty")).toHaveTextContent(
      "No science items in this map view.",
    );
    fireEvent.click(screen.getByTestId("science-show-everywhere"));
    expect(screen.getByTestId("science-row-rt")).toBeInTheDocument();
  });

  it("does not filter at world zoom or without a view", () => {
    render(<SciencePanel t={t} science={sci} viewport="-180,-85,180,85" />);
    expect(screen.getByTestId("science-row-rt")).toBeInTheDocument();
    expect(screen.queryByTestId("science-follow-map")).toBeNull();
  });

  it("does not filter when the map has not reported a view yet", () => {
    render(<SciencePanel t={t} science={sci} viewport={null} />);
    expect(screen.getByTestId("science-row-rt")).toBeInTheDocument();
    expect(screen.queryByTestId("science-follow-map")).toBeNull();
  });

  it("matches a wide-area record by its box, whatever its size, and lists it after local ones", () => {
    // Bay of Biscay: centre (-6, 45.5) is outside the La Rochelle view, the box is not.
    const biscay = at("bb", -6, 45.5, { bbox: [-11, 43, -1, 48] });
    // North Atlantic basin, 80° wide: it covers La Rochelle.
    const atlantic = at("na", -40, 35, { bbox: [-80, 0, 0, 70] });
    // Pole to pole but east of 7.83°E: does not reach this view.
    const azur = at("az", 93.915, 0, { bbox: [7.83, -90, 180, 90] });
    // Crosses 180°: [170°E to 170°W] is nowhere near La Rochelle.
    const pacific = at("pa", 180, 0, { bbox: [170, -10, -170, 10] });
    render(
      <SciencePanel
        t={t}
        science={{
          type: "FeatureCollection",
          features: [biscay, atlantic, azur, pacific, larochelle],
        }}
        viewport={view}
      />,
    );
    expect(screen.getByTestId("science-row-bb")).toBeInTheDocument();
    expect(screen.getByTestId("science-row-na")).toBeInTheDocument();
    expect(screen.queryByTestId("science-row-az")).toBeNull();
    expect(screen.queryByTestId("science-row-pa")).toBeNull();
    const rows = screen
      .getAllByTestId(/^science-row-/)
      .map((row) => row.getAttribute("data-testid"));
    expect(rows).toEqual(["science-row-lr", "science-row-bb", "science-row-na"]);
  });

  it("matches a box that crosses 180° when the view is on either side", () => {
    const pacific = at("pa", 180, 0, { bbox: [170, -10, -170, 10] });
    const { unmount } = render(
      <SciencePanel
        t={t}
        science={{ type: "FeatureCollection", features: [pacific] }}
        viewport="-178,-5,-172,5"
      />,
    );
    expect(screen.getByTestId("science-row-pa")).toBeInTheDocument();
    unmount();
    render(
      <SciencePanel
        t={t}
        science={{ type: "FeatureCollection", features: [pacific] }}
        viewport="172,-5,178,5"
      />,
    );
    expect(screen.getByTestId("science-row-pa")).toBeInTheDocument();
  });

  it("says the count is the map view only while following, and reads as before otherwise", () => {
    render(<SciencePanel t={t} science={sci} viewport={view} />);
    const count = screen.getByTestId("science-count");
    expect(count).toHaveTextContent("2 in this map view · 3 everywhere");
    fireEvent.change(screen.getByTestId("science-search-input"), { target: { value: "Item" } });
    expect(count).toHaveTextContent("2 of 3 items");
    expect(count).not.toHaveTextContent("map view");
    fireEvent.change(screen.getByTestId("science-search-input"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("science-follow-map"));
    expect(count).toHaveTextContent("3 items");
    expect(count).not.toHaveTextContent("map view");
  });

  it("counts the view against the same source everywhere", () => {
    const sextantFar = at("sf", 100, 10);
    render(
      <SciencePanel
        t={t}
        science={{ type: "FeatureCollection", features: [larochelle, sextantFar, track] }}
        viewport={view}
        sourceFilter="sextant"
      />,
    );
    expect(screen.getByTestId("science-count")).toHaveTextContent(
      "1 in this map view · 2 everywhere",
    );
  });

  it("says the count is the map view in French too", () => {
    const fr = makeT("fr");
    render(<SciencePanel t={fr} lang="fr" science={sci} viewport={view} />);
    expect(screen.getByTestId("science-count")).toHaveTextContent(
      "2 dans cette vue de la carte · 3 au total",
    );
    fireEvent.change(screen.getByTestId("science-search-input"), { target: { value: "Item" } });
    expect(screen.getByText(fr("scienceSearchEverywhere"))).toHaveTextContent(
      "La recherche porte sur toutes les fiches, pas seulement la carte.",
    );
  });

  it("mentions the map view in the empty-source message only while following", () => {
    function Controlled() {
      const [sourceFilter, setSourceFilter] = useState("odatis");
      return (
        <SciencePanel
          t={t}
          science={sci}
          viewport={view}
          sourceFilter={sourceFilter}
          onSourceFilter={setSourceFilter}
        />
      );
    }
    render(<Controlled />);
    expect(screen.getByTestId("science-filter-empty")).toHaveTextContent(
      "No items from this source in this map view.",
    );
    fireEvent.click(screen.getByTestId("science-follow-map"));
    expect(screen.getByTestId("science-filter-empty")).toHaveTextContent(
      "No items from this source.",
    );
    expect(screen.getByTestId("science-filter-empty")).not.toHaveTextContent("view");
    // "Show all sources" leaves focus on the All filter, not on <body>.
    fireEvent.click(screen.getByTestId("science-filter-empty-show-all"));
    expect(screen.getByTestId("science-filter-all")).toHaveFocus();
  });

  it("puts focus back on the toggle after Show everywhere", () => {
    render(<SciencePanel t={t} science={sci} viewport="100,10,101,11" />);
    const button = screen.getByTestId("science-show-everywhere");
    button.focus();
    fireEvent.click(button);
    expect(screen.queryByTestId("science-show-everywhere")).toBeNull();
    expect(screen.getByTestId("science-follow-map")).toHaveFocus();
  });

  it("legend counts follow the map view", () => {
    render(<SciencePanel t={t} science={sci} viewport={view} />);
    expect(screen.getByTestId("science-legend-datasets")).toHaveTextContent("1");
    expect(screen.getByTestId("science-legend-cruises")).toHaveTextContent("1");
    fireEvent.click(screen.getByTestId("science-follow-map"));
    expect(screen.getByTestId("science-legend-datasets")).toHaveTextContent("2");
  });

  it("treats empty coordinates as missing, not as 0", () => {
    const blank = at("bl", 0, 0, { lat: "", lon: "" });
    blank.geometry.coordinates = [-1.1, 46.2];
    render(
      <SciencePanel
        t={t}
        science={{ type: "FeatureCollection", features: [blank] }}
        viewport={view}
      />,
    );
    expect(screen.getByTestId("science-row-bl")).toBeInTheDocument();
  });
});
