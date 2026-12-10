import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import PlaceCard from "../PlaceShell";
import PortCallView from "../ops/PortCallView";
import StormSurge from "../landfall/StormSurge";
import ClearanceSection from "../ClearanceSection";
import SalDust from "../SalDust";
import FormalitiesPanel from "../FormalitiesPanel";
import { makeT } from "../../i18n";
import { SOURCE_TIMEOUT_MS } from "../../lib/sourceLoad";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const place = {
  id: "sju",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};

const hang = (signal) =>
  new Promise((_, reject) => {
    if (!signal) return;
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  apiGet.mockReset();
});

describe("slow place sources", () => {
  it("replaces climatology loading with a sentence and Retry after a month change", async () => {
    let climateCalls = 0;
    apiGet.mockImplementation((path, config) => {
      const name = String(path);
      if (name.includes("climatology")) {
        climateCalls += 1;
        if (climateCalls === 1) {
          return Promise.resolve({
            data: {
              kind: "climatology",
              coordinates: { latitude: place.lat, longitude: place.lon, cell_selection: "sea" },
              relay: {
                requested: { lat: place.lat, lon: place.lon },
                sampled: { lat: 18.5, lon: -66 },
              },
              wind_atlas: null,
              wave: null,
              current: null,
              cyclone: { tracks_in_month: null },
              provenance: { wind: "Copernicus Marine" },
              products: {},
            },
          });
        }
        return hang(config?.signal);
      }
      if (name.includes("depth")) return Promise.resolve({ data: { depth_m: 12, on_land: false } });
      if (name.includes("cdse") || name.includes("nasa"))
        return Promise.resolve({ data: { status: "unavailable" } });
      return Promise.resolve({ data: {} });
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 })),
    );
    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    await waitFor(() =>
      expect(view.getByTestId("place-climatology").textContent).not.toMatch(/Loading/),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    view.rerender(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={6}
        onMonth={() => undefined}
      />,
    );
    expect(view.getByTestId("climatology-status").textContent).toContain("Loading");
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("climatology-status").textContent).toBe(
      "The source took too long to answer. Try again in a minute.",
    );
    const before = climateCalls;
    fireEvent.click(view.getByTestId("climatology-status-retry"));
    expect(document.activeElement).toBe(view.getByTestId("climatology-status"));
    await waitFor(() => expect(climateCalls).toBeGreaterThan(before));
  });

  it("replaces the port-call loading line and reloads from Retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker disabled in this test");
        }
      },
    );
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        calls += 1;
        return hang(init?.signal);
      }),
    );
    const view = render(<PortCallView place={place} placeProps={{}} lang="en" />);
    expect(view.getByTestId("portcall-load-status").textContent).toContain("Loading");
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("portcall-load-status").textContent).toBe(
      "The source took too long to answer. Try again in a minute.",
    );
    const before = calls;
    fireEvent.click(view.getByTestId("portcall-load-status-retry"));
    expect(document.activeElement).toBe(view.getByTestId("portcall-load-status"));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });

  it("keeps the answers that arrived when one Escale read is still open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker disabled in this test");
        }
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init) => {
        const target = String(url);
        if (target.includes("group=food")) {
          return Response.json({
            families: [{ family: "marketplace", available: true, reason: null, elements: [] }],
          });
        }
        return hang(init?.signal);
      }),
    );
    const view = render(<PortCallView place={place} placeProps={{}} lang="en" />);
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.queryByTestId("portcall-load-status")).toBeNull();
    expect(view.getByTestId("portcall-family-marketplace")).toBeTruthy();
    expect(view.getByTestId("portcall-view").textContent).toContain("The source timed out.");
    expect(view.getByTestId("portcall-view").textContent).not.toContain("http_0");
  });

  it("names a thrown read as unreachable, not timed out", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new Error("worker disabled in this test");
        }
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const target = String(url);
        if (target.includes("group=sights")) throw new TypeError("network down");
        if (target.includes("group=food")) {
          return Response.json({
            families: [{ family: "marketplace", available: true, reason: null, elements: [] }],
          });
        }
        return Response.json({});
      }),
    );
    const view = render(<PortCallView place={place} placeProps={{}} lang="en" />);
    await waitFor(() => expect(view.queryByTestId("portcall-load-status")).toBeNull());
    const sights = view.getByTestId("portcall-sights").textContent;
    expect(sights).toContain("The source could not be reached.");
    expect(sights).not.toContain("timed out");
    expect(view.getByTestId("portcall-view").textContent).not.toContain("The source timed out.");

    cleanup();
    const french = render(<PortCallView place={place} placeProps={{}} lang="fr" />);
    await waitFor(() => expect(french.queryByTestId("portcall-load-status")).toBeNull());
    const sightsFr = french.getByTestId("portcall-sights").textContent;
    expect(sightsFr).toContain("La source n’a pas pu être jointe.");
    expect(sightsFr).not.toContain("expiré");
  });

  it("stops the entry-requirements loader and offers Retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    apiGet.mockImplementation((_path, config) => {
      calls += 1;
      return hang(config?.signal);
    });
    const view = render(
      <ClearanceSection
        props={{ name: "Road Town", city: "Road Town", mrgid: 8433, source_urls: [] }}
        lang="en"
      />,
    );
    expect(view.getByTestId("clearance-status").textContent).toContain("Loading");
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    const line = view.getByTestId("clearance-error");
    expect(line.textContent).toBe("Entry requirements for this country could not be loaded.");
    const before = calls;
    fireEvent.click(view.getByTestId("clearance-error-retry"));
    expect(document.activeElement).toBe(line);
    expect(line.textContent).toContain("Loading");
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });

  it("gives the live dust block a sentence and Retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("Worker", undefined);
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        calls += 1;
        return hang(init?.signal);
      }),
    );
    const view = render(<SalDust place={place} lang="en" />);
    expect(view.getByTestId("sal-live-loading").textContent).toContain("Loading");
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("sal-live-error").textContent).toBe(
      "Unavailable. The source took too long to answer. Try again in a minute.",
    );
    expect(view.container.textContent).not.toMatch(/HTTP_502|TIMEOUT/);
    const before = calls;
    fireEvent.click(view.getByTestId("sal-live-error-retry"));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });

  it("shows the EEZ sentence from the failed request, and does not time the list itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const retry = vi.fn();
    const waiting = render(
      <FormalitiesPanel
        t={makeT("en")}
        lang="en"
        zones={{ items: [] }}
        zonesLoading
        onRetryZones={retry}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(waiting.queryByTestId("poe-zones-status")).toBeNull();
    expect(waiting.container.textContent).toContain("Loading visible EEZ");
    waiting.unmount();
    const failed = render(
      <FormalitiesPanel
        t={makeT("en")}
        lang="en"
        zones={{ items: [] }}
        zonesError="TIMEOUT"
        onRetryZones={retry}
      />,
    );
    expect(failed.getByTestId("poe-zones-status").textContent).toBe(
      "The source took too long to answer. Try again in a minute.",
    );
    fireEvent.click(failed.getByTestId("poe-zones-status-retry"));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("offers Retry when the shelf grid does not answer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        calls += 1;
        return hang(init?.signal);
      }),
    );
    const view = render(<StormSurge place={{ lat: 18.4655, lon: -66.1057 }} lang="en" />);
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("storm-grid-status").textContent).toContain("ETOPO shelf unavailable");
    const before = calls;
    fireEvent.click(view.getByTestId("storm-grid-status-retry"));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });
});
