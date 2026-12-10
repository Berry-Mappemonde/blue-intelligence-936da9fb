import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
    expect(screen.getByTestId("science-count")).toHaveTextContent("2 of 3");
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
});
