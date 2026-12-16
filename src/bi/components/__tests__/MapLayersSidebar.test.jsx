import { DEFAULT_SCIENCE_WMS } from "../mapLayersShared";

describe("MapLayersSidebar", () => {
  test("EMODnet is all unchecked by default", () => {
    expect(DEFAULT_SCIENCE_WMS).toEqual({
      bathymetry: false,
      cables: false,
      substrate: false,
    });
    expect(Object.values(DEFAULT_SCIENCE_WMS).some(Boolean)).toBe(false);
  });
});

describe("Seismic & tsunami hazard toggle", () => {
  test("renders off by default and calls onToggleTsunami", async () => {
    const { render, fireEvent, cleanup } = await import("@testing-library/react");
    const { default: MapLayersSidebar } = await import("../MapLayersSidebar");
    const { makeT } = await import("../../i18n");
    const onToggleTsunami = vi.fn();
    const view = render(
      <MapLayersSidebar
        t={makeT("en")}
        scienceWms={DEFAULT_SCIENCE_WMS}
        safetyM={10}
        onToggleTsunami={onToggleTsunami}
      />,
    );
    const box = view.getByTestId("tsunami-hazard-toggle");
    expect(box.checked).toBe(false);
    expect(view.getByText("Seismic & tsunami hazard")).toBeTruthy();
    fireEvent.click(box);
    expect(onToggleTsunami).toHaveBeenCalledWith(true);
    cleanup();
  });
});

describe("Apply journey layers", () => {
  test("waits for navigation acknowledgement and a manual click", async () => {
    const { render, fireEvent, cleanup } = await import("@testing-library/react");
    const { default: MapLayersSidebar } = await import("../MapLayersSidebar");
    const { makeT } = await import("../../i18n");
    const onToggleWms = vi.fn();
    const onToggleEoLayer = vi.fn();
    const onToggleTsunami = vi.fn();
    const props = {
      t: makeT("fr"),
      lang: "fr",
      place: { lat: 46.15, lon: -1.15 },
      routeGeoJson: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { name: "La Rochelle", point_type: "escale" },
            geometry: { type: "Point", coordinates: [-1.15, 46.15] },
          },
        ],
      },
      safetyM: 10,
      onToggleWms,
      onToggleEoLayer,
      onToggleTsunami,
      scienceWms: DEFAULT_SCIENCE_WMS,
    };
    const view = render(<MapLayersSidebar {...props} nauticalAllowed={false} />);
    const apply = view.getByTestId("apply-journey-layers-btn");
    expect(apply).toHaveAccessibleName("Activer les couches de l'étape");
    expect(apply).toBeDisabled();
    fireEvent.click(apply);
    view.rerender(<MapLayersSidebar {...props} nauticalAllowed />);
    expect(onToggleWms).not.toHaveBeenCalled();
    expect(onToggleEoLayer).not.toHaveBeenCalled();
    expect(onToggleTsunami).not.toHaveBeenCalled();

    fireEvent.click(apply);
    expect(onToggleWms.mock.calls).toEqual([["bathymetry", true]]);
    expect(onToggleEoLayer).toHaveBeenCalledWith("cmems-waves", true);
    expect(onToggleEoLayer.mock.calls.every(([id]) => id.startsWith("cmems-"))).toBe(true);
    cleanup();
  });
});
