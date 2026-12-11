import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import nyPorts from "../../../public/data/places-v1/ny-floodnet/port.json";
import nyProtectedAreas from "../../../public/data/places-v1/ny-floodnet/mpa.json";
import { SNAPSHOT_CACHE_GEN } from "@/lib/place-snapshots";
import { BUNDLED_AFTER_MS } from "./placeSnapshotRequests";
import usePlaces from "./usePlaces";

const snapshotParams = (preset, type) => ({ preset, type, gen: SNAPSHOT_CACHE_GEN });

const { get, search } = vi.hoisted(() => ({ get: vi.fn(), search: { preset: "world" } }));
vi.mock("../api", () => ({ default: { get } }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({ useSearch: () => search }),
  useNavigate: () => vi.fn(),
}));

const setMode = vi.fn();
const empty = { type: "FeatureCollection", features: [] };
const requested = () => get.mock.calls.map(([, options]) => options.params);

beforeEach(() => {
  get.mockReset().mockResolvedValue({ data: empty });
  search.preset = "world";
  delete search.place;
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected bundled request")));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("prefetches the active preset after projects settle and reuses the result in Marinas", async () => {
  const schedule = vi.fn();
  vi.stubGlobal("requestIdleCallback", schedule);
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  const { result, rerender } = renderHook(
    ({ mode, settled }) => usePlaces(setMode, mode, settled),
    { initialProps: { mode: "projects", settled: false } },
  );
  expect(get).not.toHaveBeenCalled();
  rerender({ mode: "projects", settled: true });
  expect(get).not.toHaveBeenCalled();
  act(() => schedule.mock.calls[0][0]());
  await waitFor(() => expect(result.current.states.marina).toBe("no-data"));
  expect(requested()).toEqual([
    snapshotParams("world", "port"),
    snapshotParams("world", "marina"),
    snapshotParams("world", "mpa"),
  ]);

  rerender({ mode: "marinas", settled: true });
  expect(get).toHaveBeenCalledTimes(3);
  expect(result.current.snapshots.marina).toBe(empty);
  expect(fetch).not.toHaveBeenCalled();
});

it("starts Marinas on demand and cancels the old preset's scheduled prefetch", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", undefined);
  const { result, rerender } = renderHook(({ mode }) => usePlaces(setMode, mode, true), {
    initialProps: { mode: "projects" },
  });
  act(() => vi.advanceTimersByTime(200));
  search.preset = "pr-usvi";
  rerender({ mode: "marinas" });
  expect(result.current.states.marina).toBe("loading");
  expect(requested()).toEqual([snapshotParams("pr-usvi", "marina")]);
  act(() => vi.advanceTimersByTime(399));
  expect(get).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTime(1));
  expect(requested()).toEqual([
    snapshotParams("pr-usvi", "marina"),
    snapshotParams("pr-usvi", "port"),
    snapshotParams("pr-usvi", "mpa"),
  ]);
  expect(result.current.states.marina).toBe("no-data");
});

it("backs off for 500 ms then 1000 ms and uses a recovered live response", async () => {
  vi.useFakeTimers();
  get
    .mockRejectedValueOnce(new Error("Network disconnected"))
    .mockRejectedValueOnce({ response: { status: 503 } });
  const { result } = renderHook(() => usePlaces(setMode, "marinas", false));
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(get).toHaveBeenCalledTimes(1);
  expect(result.current.states.marina).toBe("loading");
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(get).toHaveBeenCalledTimes(2);
  await act(() => vi.advanceTimersByTimeAsync(999));
  expect(get).toHaveBeenCalledTimes(2);
  expect(result.current.states.marina).toBe("loading");
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(get).toHaveBeenCalledTimes(3);
  // The bundled copy was tried at 800 ms (missing in this test); the live answer still wins.
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.current.states.marina).toBe("no-data");
});

it.each([
  ["port", "formalities", "ok", nyPorts],
  ["mpa", "amp", "ok", nyProtectedAreas],
])(
  "shows the bundled New York %s snapshot while the live one keeps failing",
  async (type, mode, state, bundled) => {
    vi.useFakeTimers();
    search.preset = "ny-floodnet";
    get.mockRejectedValue(new Error("Relay offline"));
    fetch.mockResolvedValue(Response.json(bundled));
    const { result } = renderHook(() => usePlaces(setMode, mode, false));
    await act(() => vi.advanceTimersByTimeAsync(BUNDLED_AFTER_MS - 1));
    expect(result.current.states[type]).toBe("loading");
    expect(fetch).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetch).toHaveBeenCalledWith(`/data/places-v1/ny-floodnet/${type}.json`, {
      signal: expect.any(AbortSignal),
    });
    expect(result.current.snapshots[type].snapshot.liveLoading).toBe(true);
    expect(result.current.states[type]).toBe(state);
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(requested()).toEqual(Array(3).fill(snapshotParams("nyc", type)));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.current.snapshots[type]).toEqual(bundled);
    expect(result.current.states[type]).toBe(state);
  },
);

it("swaps the live snapshot in when it arrives after the bundled copy", async () => {
  vi.useFakeTimers();
  search.preset = "ny-floodnet";
  const live = { ...nyPorts, snapshot: { ...nyPorts.snapshot, storageScope: "shared" } };
  let answer;
  get.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  fetch.mockResolvedValue(Response.json(nyPorts));
  const { result } = renderHook(() => usePlaces(setMode, "formalities", false));
  await act(() => vi.advanceTimersByTimeAsync(BUNDLED_AFTER_MS));
  expect(result.current.snapshots.port.features).toEqual(nyPorts.features);
  expect(result.current.snapshots.port.snapshot).toEqual({
    ...nyPorts.snapshot,
    liveLoading: true,
  });
  expect(result.current.states.port).toBe("ok");
  await act(async () => answer({ data: live }));
  expect(result.current.snapshots.port).toBe(live);
  expect(result.current.states.port).toBe("ok");
});

it("does not let a late bundled copy replace a live answer", async () => {
  vi.useFakeTimers();
  search.preset = "ny-floodnet";
  let answer, bundledAnswer;
  get.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  fetch.mockReturnValue(
    new Promise((resolve) => {
      bundledAnswer = resolve;
    }),
  );
  const { result } = renderHook(() => usePlaces(setMode, "formalities", false));
  await act(() => vi.advanceTimersByTimeAsync(BUNDLED_AFTER_MS));
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => answer({ data: empty }));
  await act(async () => bundledAnswer(Response.json(nyPorts)));
  expect(result.current.snapshots.port).toBe(empty);
  expect(result.current.states.port).toBe("no-data");
});

it("shows Unavailable after a missing bundle and starts over on manual Retry", async () => {
  vi.useFakeTimers();
  get.mockRejectedValue(new Error("Relay offline"));
  fetch.mockResolvedValue(new Response(null, { status: 404 }));
  const { result } = renderHook(() => usePlaces(setMode, "amp", false));
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(get).toHaveBeenCalledTimes(3);
  expect(result.current.states.mpa).toBe("error");

  get.mockResolvedValue({ data: empty });
  await act(async () => result.current.retry());
  expect(get).toHaveBeenCalledTimes(4);
  expect(result.current.states.mpa).toBe("no-data");
});

it("cancels retries when the active preset changes during backoff", async () => {
  vi.useFakeTimers();
  get.mockRejectedValueOnce(new Error("Relay offline"));
  const { rerender } = renderHook(() => usePlaces(setMode, "marinas", false));
  await act(() => vi.advanceTimersByTimeAsync(250));
  const signal = get.mock.calls[0][1].signal;
  search.preset = "pr-usvi";
  rerender();
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(signal.aborted).toBe(true);
  expect(requested()).toEqual([
    snapshotParams("world", "marina"),
    snapshotParams("pr-usvi", "marina"),
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("asks the map to re-fit on every preset click, including the active preset", () => {
  const { result } = renderHook(() => usePlaces(setMode, "projects", false));
  const before = result.current.presetFitKey;
  // "world" is already the active preset: the URL does not change, but the
  // map must still return to the preset's bounds.
  act(() => result.current.choosePreset("world"));
  expect(result.current.presetFitKey).toBe(before + 1);
  act(() => result.current.choosePreset("world"));
  expect(result.current.presetFitKey).toBe(before + 2);
});
