import { renderHook } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

const { circleMarker } = vi.hoisted(() => ({ circleMarker: vi.fn() }));

vi.mock("leaflet", () => ({
  default: {
    circleMarker: (...args) => circleMarker(...args),
    polyline: () => ({
      bindPopup() {
        return this;
      },
    }),
  },
}));

vi.mock("../points", () => ({ POPUP_OPTS: { maxWidth: 300 }, circleOpts: (c) => ({ c }) }));

import useScienceLayer, { pointLatLng } from "../useScienceLayer";

const dot = (id, coordinates, extra = {}) => ({
  type: "Feature",
  geometry: coordinates === undefined ? null : { type: "Point", coordinates },
  properties: { id, source: "sextant", kind: "dataset", ...extra },
});

function draw(features) {
  circleMarker.mockReset();
  circleMarker.mockImplementation((latlng) => ({
    latlng,
    bindPopup() {
      return this;
    },
  }));
  const added = [];
  const cluster = {
    current: {
      clearLayers() {
        added.length = 0;
      },
      addLayers(layers) {
        added.push(...layers);
      },
    },
  };
  renderHook(() =>
    useScienceLayer({
      mapObj: { current: { getZoom: () => 6 } },
      clusterRef: cluster,
      tracksLayerRef: { current: null },
      markersById: { current: new Map() },
      science: { type: "FeatureCollection", features },
      tRef: { current: (k) => k },
    }),
  );
  return added.map((m) => m.latlng);
}

describe("Science map layer", () => {
  test("does not draw a wide-area record as a dot at its box centre", () => {
    const azur = dot("azur", [93.915, 0], { bbox: [7.83, -90, 180, 90] });
    const buoy = dot("buoy", [7.83, 43.38], { bbox: [7.83, 43.38, 7.83, 43.38] });
    expect(draw([azur, buoy])).toEqual([[43.38, 7.83]]);
  });

  test("skips a record with no coordinate instead of drawing it at 0°, 0°", () => {
    const latlngs = draw([
      dot("none", undefined),
      dot("short", [5]),
      dot("nulls", [null, null]),
      dot("blank", ["", ""]),
    ]);
    expect(latlngs).toEqual([]);
  });

  test("still draws a real record at 0° latitude or longitude", () => {
    expect(draw([dot("zero", [0, 0]), dot("eq", [12.5, 0])])).toEqual([
      [0, 0],
      [0, 12.5],
    ]);
    expect(pointLatLng({ coordinates: ["0", "0"] })).toEqual([0, 0]);
    expect(pointLatLng({ coordinates: [null, 1] })).toBeNull();
  });
});
