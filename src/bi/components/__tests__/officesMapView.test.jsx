import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import App from "../../App";
import useMapView from "../map/useMapView";

const { get, shell, mapProps } = vi.hoisted(() => {
  const empty = { type: "FeatureCollection", features: [] };
  return {
    get: vi.fn(),
    mapProps: { current: null },
    shell: {
      preset: "world",
      place: null,
      snapshots: { marina: empty, port: empty, mpa: empty },
      states: { marina: "ready", port: "ready", mpa: "ready" },
      select: () => {},
      close: () => {},
      retry: () => {},
    },
  };
});

vi.mock("../../api", () => ({ default: { get }, verifyZonePoe: vi.fn() }));
vi.mock("../../lib/usePlaces", () => ({ default: () => shell }));
vi.mock("../PlaceShell", () => ({
  default: () => null,
  PresetBar: () => null,
  PortPlaceList: () => null,
}));
vi.mock("../MapView", () => ({
  default: (props) => {
    mapProps.current = props;
    return null;
  },
}));
vi.mock("../Header", () => ({ default: () => null }));
vi.mock("../MarinasPanel", () => ({ default: () => null }));
vi.mock("../CapitaineriesPanel", () => ({
  default: ({ mapView }) => (
    <output data-testid="offices-map-view">{JSON.stringify(mapView)}</output>
  ),
}));
vi.mock("../FormalitiesPanel", () => ({ default: () => null }));
vi.mock("../AmpPanel", () => ({ default: () => null }));
vi.mock("../SciencePanel", () => ({ default: () => null }));
vi.mock("../ClimatologyPanel", () => ({ default: () => null }));
vi.mock("../AuditView", () => ({ default: () => null }));
vi.mock("../ReviewView", () => ({ default: () => null }));
vi.mock("../SettingsPanel", () => ({ default: () => null }));
vi.mock("../map/NotForNavModal", () => ({ default: () => null }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bi.mode", "capitaineries");
  get.mockReset();
  get.mockImplementation(async (path) => {
    if (path === "/capitaineries") return { data: { type: "FeatureCollection", features: [] } };
    if (path === "/projects") return { data: { type: "FeatureCollection", features: [] } };
    if (path === "/funders") return { data: { total: 0, funders: [] } };
    if (path === "/categories") return { data: { groups: [] } };
    return { data: {} };
  });
});
afterEach(cleanup);

it("App passes the map's bounds and zoom from MapView to the Offices panel", async () => {
  const view = render(<App />);
  await waitFor(() => expect(typeof mapProps.current?.onMapView).toBe("function"));
  expect(view.getByTestId("offices-map-view").textContent).toBe("null");
  act(() => mapProps.current.onMapView("-1.6,45.9,-0.7,46.4,9"));
  await waitFor(() =>
    expect(JSON.parse(view.getByTestId("offices-map-view").textContent)).toEqual({
      west: -1.6,
      south: 45.9,
      east: -0.7,
      north: 46.4,
      zoom: 9,
    }),
  );
});

it("useMapView reports on moveend only, debounced", () => {
  vi.useFakeTimers();
  try {
    const handlers = {};
    let zoom = 8;
    const map = {
      on: (name, fn) => (handlers[name] = fn),
      off: vi.fn(),
      getZoom: () => zoom,
      getBounds: () => ({
        getWest: () => -2,
        getSouth: () => 45,
        getEast: () => -1,
        getNorth: () => 46,
      }),
    };
    const onMapView = vi.fn();
    renderHook(() => useMapView({ current: map }, onMapView));
    expect(onMapView).toHaveBeenLastCalledWith("-2,45,-1,46,8");
    expect(Object.keys(handlers)).toEqual(["moveend"]);
    zoom = 9;
    handlers.moveend();
    handlers.moveend();
    expect(onMapView).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    expect(onMapView).toHaveBeenCalledTimes(2);
    expect(onMapView).toHaveBeenLastCalledWith("-2,45,-1,46,9");
  } finally {
    vi.useRealTimers();
  }
});
