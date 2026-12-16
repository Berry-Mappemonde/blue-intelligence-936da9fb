import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { makeT } from "../../i18n";
import SciencePanel from "../SciencePanel";

const t = makeT("en");
const feature = (id, source, kind = "dataset", geometry) => ({
  type: "Feature",
  geometry: geometry === undefined ? { type: "Point", coordinates: [-66, 18] } : geometry,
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
});

describe("Science coordinate extraction and coastal card", () => {
  const onOpenPlaceAt = vi.fn();
  const onFlyTo = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("extracts coordinates from Point geometry (Mediterranean buoy)", () => {
    // Azur Buoy in Mediterranean: ~43.5°N, 7.5°E
    const mediterraneanBuoy = {
      type: "FeatureCollection",
      features: [
        feature(
          "azur-buoy",
          "sextant",
          "dataset",
          { type: "Point", coordinates: [7.5, 43.5] },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={mediterraneanBuoy}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    const row = screen.getByTestId("science-row-azur-buoy");
    expect(row).toBeInTheDocument();
    // Click "Open coastal card here"
    fireEvent.click(screen.getByText("Open coastal card here"));
    expect(onOpenPlaceAt).toHaveBeenCalledOnce();
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place).not.toBeNull();
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
    expect(place.bridgeKind).toBe("science");
    expect(place.scienceKind).toBe("dataset");
  });

  it("extracts coordinates from MultiPoint geometry (first point)", () => {
    const multiPoint = {
      type: "FeatureCollection",
      features: [
        feature(
          "multi",
          "sextant",
          "dataset",
          { type: "MultiPoint", coordinates: [[7.5, 43.5], [8.0, 44.0]] },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={multiPoint}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
  });

  it("extracts coordinates from LineString geometry (first vertex)", () => {
    const lineString = {
      type: "FeatureCollection",
      features: [
        feature(
          "track",
          "csr",
          "cruise",
          { type: "LineString", coordinates: [[7.5, 43.5], [8.0, 44.0], [8.5, 44.5]] },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={lineString}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
    expect(place.scienceKind).toBe("cruise");
  });

  it("extracts center coordinates from small bbox Polygon (local extent)", () => {
    // Small 0.5° x 0.5° bbox - should use center, not first vertex
    const polygon = {
      type: "FeatureCollection",
      features: [
        feature(
          "area",
          "odatis",
          "dataset",
          {
            type: "Polygon",
            coordinates: [
              [
                [7.5, 43.5],
                [8.0, 43.5],
                [8.0, 44.0],
                [7.5, 44.0],
                [7.5, 43.5],
              ],
            ],
          },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={polygon}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    // Center of bbox: lat=(43.5+44.0)/2=43.75, lon=(7.5+8.0)/2=7.75
    expect(place.lat).toBeCloseTo(43.75, 1);
    expect(place.lon).toBeCloseTo(7.75, 1);
  });

  it("falls back to properties lat/lon when geometry is missing", () => {
    const withProps = {
      type: "FeatureCollection",
      features: [
        feature(
          "props",
          "sextant",
          "dataset",
          null, // no geometry
        ),
      ],
    };
    // Override properties with lat/lon
    withProps.features[0].properties.lat = 43.5;
    withProps.features[0].properties.lon = 7.5;
    render(
      <SciencePanel
        t={t}
        science={withProps}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
  });

  it("falls back to properties latitude/longitude when lat/lon absent", () => {
    const withProps = {
      type: "FeatureCollection",
      features: [
        feature(
          "props2",
          "sextant",
          "dataset",
          null,
        ),
      ],
    };
    withProps.features[0].properties.latitude = 43.5;
    withProps.features[0].properties.longitude = 7.5;
    render(
      <SciencePanel
        t={t}
        science={withProps}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
  });

  it("falls back to properties y/x when lat/lon/latitude/longitude absent", () => {
    const withProps = {
      type: "FeatureCollection",
      features: [
        feature(
          "props3",
          "sextant",
          "dataset",
          null,
        ),
      ],
    };
    withProps.features[0].properties.y = 43.5;
    withProps.features[0].properties.x = 7.5;
    render(
      <SciencePanel
        t={t}
        science={withProps}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
  });

  it("does not create place (and hides coastal card button) when coordinates are invalid", () => {
    const invalid = {
      type: "FeatureCollection",
      features: [
        feature(
          "invalid",
          "sextant",
          "dataset",
          { type: "Point", coordinates: [200, 100] }, // out of bounds
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={invalid}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    expect(screen.queryByText("Open coastal card here")).not.toBeInTheDocument();
    expect(onOpenPlaceAt).not.toHaveBeenCalled();
  });

  it("does not create place when coordinates are NaN", () => {
    const nanCoords = {
      type: "FeatureCollection",
      features: [
        feature(
          "nan",
          "sextant",
          "dataset",
          { type: "Point", coordinates: [NaN, NaN] },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={nanCoords}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    expect(screen.queryByText("Open coastal card here")).not.toBeInTheDocument();
  });

  it("passes correct scienceKind for dataset items", () => {
    const ds = {
      type: "FeatureCollection",
      features: [feature("ds1", "sextant", "dataset")],
    };
    render(
      <SciencePanel
        t={t}
        science={ds}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    expect(onOpenPlaceAt.mock.calls[0][0].scienceKind).toBe("dataset");
  });

  it("passes correct scienceKind for Argo float items", () => {
    const argo = {
      type: "FeatureCollection",
      features: [feature("argo1", "argo", "argo_float")],
    };
    render(
      <SciencePanel
        t={t}
        science={argo}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    expect(onOpenPlaceAt.mock.calls[0][0].scienceKind).toBe("argo_float");
  });

  it("passes correct scienceKind for cruise items", () => {
    const cruise = {
      type: "FeatureCollection",
      features: [feature("cruise1", "csr", "cruise")],
    };
    render(
      <SciencePanel
        t={t}
        science={cruise}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    fireEvent.click(screen.getByText("Open coastal card here"));
    expect(onOpenPlaceAt.mock.calls[0][0].scienceKind).toBe("cruise");
  });

  it("classifies pole-to-pole bbox as broad_bbox and hides coastal card button (Azur Buoy case)", () => {
    // Azur Buoy: "0-250 m ocean temperature, mooring line, Azur Buoy" with bbox [7.83, -90, 180, 90]
    const azurBuoy = {
      type: "FeatureCollection",
      features: [
        feature(
          "azur-buoy",
          "sextant",
          "dataset",
          {
            type: "Polygon",
            coordinates: [
              [
                [7.83, -90],
                [180, -90],
                [180, 90],
                [7.83, 90],
                [7.83, -90],
              ],
            ],
          },
        ),
      ],
    };
    render(
      <SciencePanel
        t={t}
        science={azurBuoy}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    // Should show extent description in the alert message
    expect(screen.getByText(/Regional\/global extent/)).toBeInTheDocument();
    expect(screen.getByText(/no single point for coastal card/)).toBeInTheDocument();
    // Should NOT show "Open coastal card here" button
    expect(screen.queryByText("Open coastal card here")).not.toBeInTheDocument();
    // Fly-to button should be disabled
    const row = screen.getByTestId("science-row-azur-buoy");
    expect(row).toBeDisabled();
    // onOpenPlaceAt should not be called
    expect(onOpenPlaceAt).not.toHaveBeenCalled();
  });

  it("classifies bbox in properties as broad_bbox", () => {
    const withBboxProp = {
      type: "FeatureCollection",
      features: [
        feature(
          "bbox-prop",
          "sextant",
          "dataset",
          null, // no geometry
        ),
      ],
    };
    // Add bbox in properties (common in Sextant/ODATIS/EDMED)
    withBboxProp.features[0].properties.bbox = [7.83, -90, 180, 90];
    render(
      <SciencePanel
        t={t}
        science={withBboxProp}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    // Should show extent description
    expect(screen.getByText(/Regional\/global extent/)).toBeInTheDocument();
    // Should NOT show "Open coastal card here" button
    expect(screen.queryByText("Open coastal card here")).not.toBeInTheDocument();
  });

  it("classifies small bbox in properties as point (local extent)", () => {
    const withSmallBboxProp = {
      type: "FeatureCollection",
      features: [
        feature(
          "small-bbox-prop",
          "sextant",
          "dataset",
          null,
        ),
      ],
    };
    // Small 1° x 1° bbox in properties
    withSmallBboxProp.features[0].properties.bbox = [7.0, 43.0, 8.0, 44.0];
    render(
      <SciencePanel
        t={t}
        science={withSmallBboxProp}
        onOpenPlaceAt={onOpenPlaceAt}
        onFlyTo={onFlyTo}
      />,
    );
    // Should show coastal card button (center of bbox: 43.5, 7.5)
    fireEvent.click(screen.getByText("Open coastal card here"));
    const place = onOpenPlaceAt.mock.calls[0][0];
    expect(place.lat).toBeCloseTo(43.5, 1);
    expect(place.lon).toBeCloseTo(7.5, 1);
  });
});
