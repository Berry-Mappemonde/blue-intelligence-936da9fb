import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import { MAP_LAYERS_HELP, mapLayersHelp } from "../../i18n/mapLayersHelp";
import MapLayersSidebar from "../MapLayersSidebar";
import SciencePanel from "../SciencePanel";
import { DEFAULT_SCIENCE_WMS } from "../mapLayersShared";
import { isNoaaAidsViewEmpty } from "../map/useNoaaAids";

const feature = (id, source) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-66, 18] },
  properties: { id, name: `Item ${id}`, source, kind: "dataset" },
});
const science = {
  type: "FeatureCollection",
  features: [feature("s1", "sextant"), feature("e1", "edmed")],
};

describe("map layer help copy", () => {
  it("keeps English and French keys aligned and free of a deadline", () => {
    expect(Object.keys(MAP_LAYERS_HELP.fr).sort()).toEqual(Object.keys(MAP_LAYERS_HELP.en).sort());
    for (const lang of ["en", "fr"]) {
      for (const value of Object.values(MAP_LAYERS_HELP[lang])) {
        expect(value.trim()).not.toBe("");
        expect(value).not.toMatch(/\buntil\b|jusqu/i);
      }
    }
    expect(mapLayersHelp("en").noaaUsOnly).toBe("US waters only");
    expect(mapLayersHelp("fr").noaaUsOnly).toBe("Eaux américaines seulement");
    expect(mapLayersHelp("de")).toBe(MAP_LAYERS_HELP.en);
  });
});

describe("map layers panel", () => {
  const props = {
    scienceWms: DEFAULT_SCIENCE_WMS,
    safetyM: 10,
    overlayOn: true,
    showNoaa: true,
  };

  it("shows the EMODnet sentence once, in both languages", () => {
    const en = render(<MapLayersSidebar t={makeT("en")} lang="en" {...props} />);
    expect(en.getByTestId("emodnet-wms-hint")).toHaveTextContent(/French Antilles/);
    expect(en.getByTestId("emodnet-wms-box").textContent.match(/French Antilles/g)).toEqual([
      "French Antilles",
    ]);
    expect(en.queryByRole("button", { name: "EMODnet layer coverage" })).toBeNull();
    en.unmount();

    const fr = render(<MapLayersSidebar t={makeT("fr")} lang="fr" {...props} />);
    expect(fr.getByTestId("emodnet-wms-hint")).toHaveTextContent(/Antilles françaises/);
    expect(fr.getByTestId("emodnet-wms-box").textContent.match(/Antilles françaises/g)).toEqual([
      "Antilles françaises",
    ]);
    expect(fr.queryByRole("button", { name: "Couverture des couches EMODnet" })).toBeNull();
  });

  it("keeps place and seabed checkboxes working, and explains a missing overlay", () => {
    const onToggleOverlay = vi.fn();
    const onToggleWms = vi.fn();
    const view = render(
      <MapLayersSidebar
        t={makeT("en")}
        lang="en"
        {...props}
        overlayNotice="unavailable"
        onToggleOverlay={onToggleOverlay}
        onToggleWms={onToggleWms}
      />,
    );
    const places = view.getByTestId("overlay-bi-toggle");
    expect(places.checked).toBe(true);
    expect(view.getByTestId("overlay-bi-notice")).toHaveTextContent(
      MAP_LAYERS_HELP.en.biOverlayUnavailable,
    );
    fireEvent.click(places);
    expect(onToggleOverlay).toHaveBeenCalledWith(false);

    const bathymetry = view.getByTestId("map-wms-bathymetry");
    expect(bathymetry.checked).toBe(false);
    fireEvent.click(bathymetry);
    expect(onToggleWms).toHaveBeenCalledWith("bathymetry", true);

    view.rerender(
      <MapLayersSidebar
        t={makeT("fr")}
        lang="fr"
        {...props}
        overlayNotice="zoom"
        onToggleOverlay={onToggleOverlay}
        onToggleWms={onToggleWms}
      />,
    );
    expect(view.getByTestId("overlay-bi-notice")).toHaveTextContent(
      MAP_LAYERS_HELP.fr.biOverlayZoom,
    );
  });

  it("says nothing about the weekly file while its box is unticked", () => {
    for (const notice of ["unavailable", "zoom"]) {
      const view = render(
        <MapLayersSidebar
          t={makeT("en")}
          lang="en"
          {...props}
          overlayOn={false}
          overlayNotice={notice}
        />,
      );
      expect(view.getByTestId("overlay-bi-toggle").checked).toBe(false);
      expect(view.queryByTestId("overlay-bi-notice")).toBeNull();
      expect(view.queryByText(MAP_LAYERS_HELP.en.biOverlayUnavailable)).toBeNull();
      view.unmount();
    }
  });

  it("says nothing extra when the weekly places layer can draw", () => {
    render(
      <MapLayersSidebar
        t={makeT("en")}
        lang="en"
        {...props}
        overlayNotice={null}
        showNoaa={false}
      />,
    );
    expect(screen.queryByTestId("overlay-bi-notice")).toBeNull();
    expect(screen.queryByTestId("noaa-aids-us-only")).toBeNull();
    expect(screen.getByTestId("overlay-bi-toggle").checked).toBe(true);
  });

  it("notes US waters, and an empty view only while the aids layer is on", () => {
    const onToggleNoaaAids = vi.fn();
    const view = render(
      <MapLayersSidebar
        t={makeT("en")}
        lang="en"
        {...props}
        noaaAidsOn={false}
        noaaEmpty
        onToggleNoaaAids={onToggleNoaaAids}
      />,
    );
    expect(view.getByTestId("noaa-aids-us-only")).toHaveTextContent("US waters only");
    expect(view.queryByTestId("noaa-aids-empty")).toBeNull();
    const aids = view.getByTestId("noaa-aids-toggle");
    expect(aids.checked).toBe(false);
    fireEvent.click(aids);
    expect(onToggleNoaaAids).toHaveBeenCalledWith(true);

    view.rerender(
      <MapLayersSidebar
        t={makeT("fr")}
        lang="fr"
        {...props}
        noaaAidsOn
        noaaEmpty
        onToggleNoaaAids={onToggleNoaaAids}
      />,
    );
    expect(view.getByTestId("noaa-aids-toggle").checked).toBe(true);
    expect(view.getByTestId("noaa-aids-us-only")).toHaveTextContent("Eaux américaines seulement");
    expect(view.getByTestId("noaa-aids-empty")).toHaveTextContent(MAP_LAYERS_HELP.fr.noaaEmptyView);
  });
});

describe("NOAA aids empty view", () => {
  it("is empty only for a feature list with no points", () => {
    expect(isNoaaAidsViewEmpty([])).toBe(true);
    expect(isNoaaAidsViewEmpty([{ geometry: { type: "LineString" } }])).toBe(true);
    expect(isNoaaAidsViewEmpty([{ geometry: { type: "Point" } }])).toBe(false);
    expect(isNoaaAidsViewEmpty(undefined)).toBe(false);
    expect(isNoaaAidsViewEmpty(null)).toBe(false);
  });
});

describe("Science seabed controls", () => {
  it("says the three buttons tick map layers and leaves the list and its filter", () => {
    const onToggleWms = vi.fn();
    const view = render(
      <SciencePanel
        t={makeT("en")}
        lang="en"
        science={science}
        scienceWms={DEFAULT_SCIENCE_WMS}
        onToggleWms={onToggleWms}
      />,
    );
    expect(view.getByTestId("science-wms-not-filter")).toHaveTextContent(
      MAP_LAYERS_HELP.en.scienceLayersNote,
    );
    expect(view.getByTestId("science-filter-all")).toHaveAttribute("aria-pressed", "true");
    expect(view.getByTestId("science-row-s1")).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "Bathymetry" }));
    fireEvent.click(view.getByRole("button", { name: "Seabed" }));
    fireEvent.click(view.getByRole("button", { name: "Subsea cables" }));
    expect(onToggleWms.mock.calls).toEqual([
      ["bathymetry", true],
      ["substrate", true],
      ["cables", true],
    ]);
    expect(view.getByTestId("science-filter-all")).toHaveAttribute("aria-pressed", "true");
    expect(view.getByTestId("science-row-s1")).toBeInTheDocument();
    expect(view.getByTestId("science-row-e1")).toBeInTheDocument();

    view.rerender(
      <SciencePanel
        t={makeT("fr")}
        lang="fr"
        science={science}
        scienceWms={{ ...DEFAULT_SCIENCE_WMS, bathymetry: true }}
        onToggleWms={onToggleWms}
      />,
    );
    expect(view.getByTestId("science-wms-not-filter")).toHaveTextContent(
      MAP_LAYERS_HELP.fr.scienceLayersNote,
    );
    expect(view.getByRole("button", { name: "Bathymétrie" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(view.getByTestId("science-row-s1")).toBeInTheDocument();
  });
});
