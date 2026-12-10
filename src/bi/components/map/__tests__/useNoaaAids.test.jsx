import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import useNoaaAids from "../useNoaaAids";

const apiGet = vi.hoisted(() => vi.fn());
const added = [];

vi.mock("../../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
}));

function fakeMap(initial) {
  const listeners = new Map();
  const map = {
    bbox: initial,
    getBounds() {
      const [west, south, east, north] = map.bbox;
      return {
        getWest: () => west,
        getSouth: () => south,
        getEast: () => east,
        getNorth: () => north,
      };
    },
    getZoom: () => 8,
    hasLayer: () => false,
    on(event, fn) {
      listeners.set(event, fn);
    },
    off(event) {
      listeners.delete(event);
    },
    emit(event) {
      listeners.get(event)?.();
    },
  };
  return map;
}

const point = {
  geometry: { type: "Point", coordinates: [-66.05, 18.15] },
  properties: { name: "Buoy", kind: "buoy", service: "light" },
};

function AidsProbe({ map, onEmpty }) {
  const mapObj = useRef(map);
  useNoaaAids({ mapObj, enabled: true, onEmpty });
  return null;
}

beforeEach(() => {
  added.length = 0;
  vi.spyOn(L, "layerGroup").mockImplementation(() => ({
    addTo() {
      return this;
    },
    clearLayers() {},
    addLayer(marker) {
      added.push(marker);
    },
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  apiGet.mockReset();
});

describe("NOAA aids layer", () => {
  it("calls onEmpty(false) when the map pans, before the reply", async () => {
    vi.useFakeTimers();
    const pending = [];
    apiGet.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const calls = [];
    const map = fakeMap([-66.1, 18.1, -66, 18.2]);
    render(<AidsProbe map={map} onEmpty={(value) => calls.push(value)} />);

    expect(calls).toEqual([false]);
    expect(apiGet).toHaveBeenCalledTimes(1);
    pending[0]({ data: { features: [] } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(calls).toEqual([false, true]);

    map.bbox = [-67, 18.1, -66.9, 18.2];
    map.emit("moveend");
    expect(calls).toEqual([false, true, false]);
    expect(apiGet).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(420));
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(calls.at(-1)).toBe(false);
  });

  it("drops a reply whose bbox is no longer the one on screen", async () => {
    vi.useFakeTimers();
    const pending = [];
    apiGet.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const map = fakeMap([-66.1, 18.1, -66, 18.2]);
    render(<AidsProbe map={map} onEmpty={() => {}} />);

    map.bbox = [-67, 18.1, -66.9, 18.2];
    map.emit("moveend");
    await act(() => vi.advanceTimersByTimeAsync(420));
    expect(pending).toHaveLength(2);

    pending[0]({ data: { features: [point] } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(added).toEqual([]);

    pending[1]({ data: { features: [point] } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(added).toHaveLength(1);
  });
});
