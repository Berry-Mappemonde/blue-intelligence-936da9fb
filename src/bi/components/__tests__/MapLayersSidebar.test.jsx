import { DEFAULT_SCIENCE_WMS } from "../MapLayersSidebar";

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
