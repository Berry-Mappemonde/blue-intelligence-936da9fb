import { readFileSync } from "node:fs";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
const fixture = (name) =>
  JSON.parse(readFileSync(`src/bi/components/map/__tests__/fixtures/${name}.geojson`, "utf8"));
const waveP50 = fixture("wave-p50");
const waveP90 = fixture("wave-p90");
const currentFc = fixture("current");

const { circleMarker, marker, divIcon, apiGet } = vi.hoisted(() => ({
  circleMarker: vi.fn(),
  marker: vi.fn(),
  divIcon: vi.fn((opts) => opts),
  apiGet: vi.fn(),
}));

vi.mock("leaflet", () => ({
  default: {
    circleMarker: (...args) => circleMarker(...args),
    marker: (...args) => marker(...args),
    divIcon: (...args) => divIcon(...args),
    layerGroup: () => ({
      addLayer(layer) {
        this.layers = this.layers || [];
        this.layers.push(layer);
        return this;
      },
      addTo() {
        return this;
      },
    }),
    polyline: () => ({
      bindPopup() {
        return this;
      },
    }),
  },
}));

vi.mock("../points", () => ({ POPUP_OPTS: { maxWidth: 300 } }));

vi.mock("../../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
}));

import useClimatologyLayer from "../useClimatologyLayer";

function painted() {
  return {
    bindPopup() {
      return this;
    },
  };
}

function worldMap() {
  return {
    current: {
      getZoom: () => 2,
      hasLayer: () => false,
      removeLayer: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
    },
  };
}

function hookProps(overrides = {}) {
  return {
    mapObj: worldMap(),
    mode: "climatology",
    month: 12,
    filters: { wind: false, wave: false, current: false, cyclones: false },
    waveStat: "p50",
    tRef: { current: (key) => key },
    onPoint: vi.fn(),
    onCoverage: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  circleMarker.mockImplementation(() => painted());
  marker.mockImplementation(() => painted());
  divIcon.mockImplementation((opts) => opts);
});

afterEach(() => {
  circleMarker.mockReset();
  marker.mockReset();
  divIcon.mockReset();
  apiGet.mockReset();
});

describe("climatology swell and current at world zoom", () => {
  test("the layer still colours swell with waveColor and current with currentIcon", () => {
    const src = readFileSync("src/bi/components/map/useClimatologyLayer.jsx", "utf8");
    expect(src).toContain("function waveColor");
    expect(src).toContain("function currentIcon");
    expect(src).toContain("const loadSafe");
    expect(src).toContain("waveColor(");
    expect(src).toContain("currentIcon(");
    const css = readFileSync("src/bi/bi.css", "utf8");
    expect(css).toMatch(/\.bi-climo-arrow\.leaflet-div-icon\s*\{[^}]*background:\s*transparent/);
  });

  test("Hs P50 and P90 paint different colours, large enough to read at world zoom", async () => {
    apiGet.mockImplementation((url, config) => {
      expect(String(url)).toContain("/climatology/wave.geojson");
      expect(config.params.spacing_deg).toBe(4);
      const data = config.params.stat === "p90" ? waveP90 : waveP50;
      return Promise.resolve({ data });
    });
    const props = hookProps({ filters: { wave: true } });
    const { rerender } = renderHook((next) => useClimatologyLayer(next), { initialProps: props });
    await waitFor(() => expect(circleMarker).toHaveBeenCalledTimes(waveP50.features.length));
    const p50 = circleMarker.mock.calls.map((call) => call[1]);
    for (const options of p50) {
      expect(options.radius).toBeGreaterThanOrEqual(6);
      expect(options.fillOpacity).toBeGreaterThanOrEqual(0.85);
      expect(options.pane).toBe("climatology-raster");
    }
    circleMarker.mockClear();
    rerender({ ...props, waveStat: "p90" });
    await waitFor(() => expect(circleMarker).toHaveBeenCalledTimes(waveP90.features.length));
    const p90 = circleMarker.mock.calls.map((call) => call[1].fillColor);
    expect(p90).not.toEqual(p50.map((options) => options.fillColor));
    expect(new Set(p90).size).toBeGreaterThan(1);
  });

  test("a missing Hs is not drawn as zero", async () => {
    apiGet.mockResolvedValue({
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [0, 0] },
            properties: { stat: "p50", hs_m: null },
          },
        ],
      },
    });
    const onCoverage = vi.fn();
    renderHook(() => useClimatologyLayer(hookProps({ filters: { wave: true }, onCoverage })));
    await waitFor(() => expect(onCoverage).toHaveBeenCalled());
    expect(circleMarker).not.toHaveBeenCalled();
    expect(onCoverage.mock.calls.at(-1)[0].wave).toBe("empty");
  });

  test("an empty swell collection reports no data for this month", async () => {
    apiGet.mockResolvedValue({ data: { type: "FeatureCollection", features: [] } });
    const onCoverage = vi.fn();
    renderHook(() =>
      useClimatologyLayer(hookProps({ filters: { wave: true }, waveStat: "p50", onCoverage })),
    );
    await waitFor(() => expect(onCoverage).toHaveBeenCalled());
    expect(onCoverage.mock.calls.at(-1)[0].wave).toBe("empty");
    expect(circleMarker).not.toHaveBeenCalled();
  });

  test("current arrows are large at world zoom, longer when faster, and skip the threshold", async () => {
    apiGet.mockImplementation((url) => {
      expect(String(url)).toContain("/climatology/current.geojson");
      return Promise.resolve({ data: currentFc });
    });
    const onCoverage = vi.fn();
    renderHook(() => useClimatologyLayer(hookProps({ filters: { current: true }, onCoverage })));
    await waitFor(() => expect(marker).toHaveBeenCalledTimes(2));
    expect(divIcon).toHaveBeenCalledTimes(2);
    const icons = divIcon.mock.calls.map((call) => call[0]);
    for (const icon of icons) {
      expect(icon.className).toBe("bi-climo-arrow");
      expect(icon.iconSize[0]).toBeGreaterThanOrEqual(26);
      expect(icon.html).toContain("<svg");
      expect(icon.html).toContain("rotate(");
    }
    expect(icons[0].html).not.toBe(icons[1].html);
    expect(icons.map((icon) => icon.html).join("\n")).toContain("72.1");
    expect(icons.map((icon) => icon.html).join("\n")).not.toContain("349.9");
    expect(onCoverage.mock.calls.at(-1)[0].current).toBe("drawn");
  });

  test("currents that are all under the threshold report no data", async () => {
    apiGet.mockResolvedValue({
      data: {
        type: "FeatureCollection",
        features: [currentFc.features[2]],
      },
    });
    const onCoverage = vi.fn();
    renderHook(() => useClimatologyLayer(hookProps({ filters: { current: true }, onCoverage })));
    await waitFor(() => expect(onCoverage).toHaveBeenCalled());
    expect(marker).not.toHaveBeenCalled();
    expect(onCoverage.mock.calls.at(-1)[0].current).toBe("empty");
  });
});
