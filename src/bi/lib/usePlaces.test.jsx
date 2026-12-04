import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import usePlaces from "./usePlaces";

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
    { preset: "world", type: "port" },
    { preset: "world", type: "marina" },
    { preset: "world", type: "mpa" },
  ]);

  rerender({ mode: "marinas", settled: true });
  expect(get).toHaveBeenCalledTimes(3);
  expect(result.current.snapshots.marina).toBe(empty);
});

it("starts Marinas on demand and cancels the old preset's scheduled prefetch", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", undefined);
  const { result, rerender } = renderHook(
    ({ mode }) => usePlaces(setMode, mode, true),
    { initialProps: { mode: "projects" } },
  );
  act(() => vi.advanceTimersByTime(200));
  search.preset = "pr-usvi";
  rerender({ mode: "marinas" });
  expect(result.current.states.marina).toBe("loading");
  expect(requested()).toEqual([{ preset: "pr-usvi", type: "marina" }]);
  act(() => vi.advanceTimersByTime(399));
  expect(get).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTime(1));
  expect(requested()).toEqual([
    { preset: "pr-usvi", type: "marina" },
    { preset: "pr-usvi", type: "port" },
    { preset: "pr-usvi", type: "mpa" },
  ]);
  expect(result.current.states.marina).toBe("no-data");
});
