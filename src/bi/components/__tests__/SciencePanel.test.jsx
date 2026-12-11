import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { makeT } from "../../i18n";
import SciencePanel from "../SciencePanel";

const t = makeT("en");
const feature = (id, source, kind = "dataset") => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-66, 18] },
  properties: { id, name: `Item ${id}`, source, kind },
});
// No Argo floats in this view: the case that used to open on "0 items".
const science = {
  type: "FeatureCollection",
  features: [feature("s1", "sextant"), feature("e1", "edmed"), feature("c1", "csr")],
};

// SciencePanel is controlled by App; this wrapper mirrors App's state.
function Controlled({ initial, ...props }) {
  const [sourceFilter, setSourceFilter] = useState(initial);
  return (
    <SciencePanel
      t={t}
      science={science}
      sourceFilter={sourceFilter}
      onSourceFilter={setSourceFilter}
      {...props}
    />
  );
}

describe("Science sidebar", () => {
  it("opens on All sources and lists every item", () => {
    render(<SciencePanel t={t} science={science} />);
    expect(screen.getByTestId("science-filter-all")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("science-row-s1")).toBeInTheDocument();
    expect(screen.getByTestId("science-row-e1")).toBeInTheDocument();
    expect(screen.queryByTestId("science-filter-empty")).toBeNull();
  });

  it("shows a loading state, not an empty map, before the first load", () => {
    const empty = { type: "FeatureCollection", features: [] };
    const { rerender } = render(<SciencePanel t={t} science={empty} loading />);
    expect(screen.getByRole("status")).toHaveTextContent(t("scienceLoading"));
    expect(screen.queryByText(t("scienceEmpty"))).toBeNull();
    expect(screen.queryByTestId("science-count")).toBeNull();

    rerender(<SciencePanel t={t} science={empty} />);
    expect(screen.getByText(t("scienceEmpty"))).toBeInTheDocument();
    expect(screen.getByTestId("science-count")).toHaveTextContent("0");
  });

  it("reports a failed first load with Retry instead of claiming the map is empty", () => {
    const empty = { type: "FeatureCollection", features: [] };
    const onRefresh = vi.fn();
    render(<SciencePanel t={t} science={empty} error onRefresh={onRefresh} />);
    expect(screen.getByTestId("science-error")).toHaveTextContent(t("scienceError"));
    expect(screen.queryByText(t("scienceEmpty"))).toBeNull();
    expect(screen.queryByTestId("science-count")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("retry") }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("keeps showing items already loaded when a later refresh fails", () => {
    render(<SciencePanel t={t} science={science} error />);
    expect(screen.queryByTestId("science-error")).toBeNull();
    expect(screen.getByTestId("science-row-s1")).toBeInTheDocument();
  });

  it("explains an empty source filter and offers a way back to All", () => {
    render(<Controlled initial="argo" />);
    expect(screen.getByTestId("science-filter-empty")).toHaveTextContent(t("scienceSourceEmpty"));
    fireEvent.click(screen.getByTestId("science-filter-empty-show-all"));
    expect(screen.getByTestId("science-filter-all")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("science-row-s1")).toBeInTheDocument();
  });

  it("says no match for an empty search under All, without a redundant button", () => {
    render(<Controlled initial="all" />);
    fireEvent.change(screen.getByTestId("science-search-input"), {
      target: { value: "zzz-nothing" },
    });
    expect(screen.getByTestId("science-filter-empty")).toHaveTextContent(t("scienceNoMatch"));
    expect(screen.queryByTestId("science-filter-empty-show-all")).toBeNull();
  });

  it("does not offer a coastal card for a record that covers a wide area", () => {
    const azur = {
      type: "Feature",
      geometry: { type: "Point", coordinates: [93.915, 0] },
      properties: {
        id: "azur",
        name: "0-250 m ocean temperature, mooring line, Azur Buoy",
        source: "sextant",
        kind: "dataset",
        bbox: [7.83, -90, 180, 90],
        lat: 0,
        lon: 93.915,
      },
    };
    const onOpenPlaceAt = vi.fn();
    render(
      <SciencePanel
        t={t}
        science={{ type: "FeatureCollection", features: [azur, feature("s1", "sextant")] }}
        onOpenPlaceAt={onOpenPlaceAt}
      />,
    );
    expect(screen.getByTestId("science-wide-area-azur")).toHaveTextContent(
      "Wide area (lat -90 to 90, lon 7.83 to 180): no single point for a coastal card.",
    );
    // Only the point record keeps its button.
    const buttons = screen.getAllByText("Open coastal card here");
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onOpenPlaceAt).toHaveBeenCalledWith(expect.objectContaining({ id: "science:s1" }));
  });
  it("shows a wide record's area, not its box centre, and fits the map to the box", () => {
    const azur = {
      type: "Feature",
      geometry: { type: "Point", coordinates: [93.915, 0] },
      properties: { id: "azur", name: "Azur Buoy", kind: "dataset", bbox: [7.83, -90, 180, 90] },
    };
    const onFlyTo = vi.fn();
    render(
      <SciencePanel
        t={t}
        lang="en"
        science={{ type: "FeatureCollection", features: [azur] }}
        onFlyTo={onFlyTo}
      />,
    );
    const row = screen.getByTestId("science-row-azur");
    expect(row).toHaveTextContent("Area lat -90 to 90, lon 7.83 to 180");
    expect(row).not.toHaveTextContent("0.00, 93.92");
    fireEvent.click(row);
    expect(onFlyTo).toHaveBeenCalledWith("azur", 0, 93.915, {
      west: 7.83,
      south: -90,
      east: 180,
      north: 90,
    });
  });

  it("marks the centre of a small dataset box as approximate on the row and the card", () => {
    const bay = {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-2.5, 46.5] },
      properties: { id: "bay", name: "Bay survey", kind: "dataset", bbox: [-3, 46, -2, 47] },
    };
    const onOpenPlaceAt = vi.fn();
    render(
      <SciencePanel
        t={makeT("fr")}
        lang="fr"
        science={{ type: "FeatureCollection", features: [bay, feature("s1", "sextant")] }}
        onOpenPlaceAt={onOpenPlaceAt}
      />,
    );
    expect(screen.getByTestId("science-row-bay")).toHaveTextContent("≈ 46.50, -2.50");
    expect(screen.getByTestId("science-row-s1")).toHaveTextContent("18.00, -66.00");
    expect(screen.getByTestId("science-row-s1")).not.toHaveTextContent("≈");
    const buttons = screen.getAllByText("Ouvrir la fiche côtière ici");
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(onOpenPlaceAt).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "science:bay", areaCentre: true }),
    );
    fireEvent.click(buttons[1]);
    expect(onOpenPlaceAt.mock.lastCall[0].areaCentre).toBeUndefined();
  });
});
