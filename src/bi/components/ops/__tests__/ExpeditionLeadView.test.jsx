import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import ExpeditionLeadView, { SOURCE_TIMEOUT_MS } from "../ExpeditionLeadView";
import PlaceCard from "../../PlaceShell";
import { makeT } from "../../../i18n";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { assembleFieldKit, projectStation, projectStationIds, projectTail } from "@/lib/fieldkit";
import { emptySaltErrors, projectSaltReport } from "@/lib/salt-intrusion";
import { clearPlaceSnapshotCache, requestPlaceSnapshot } from "../../../lib/placeSnapshotRequests";

const apiGet = vi.hoisted(() =>
  vi.fn(async () => {
    throw new Error("offline");
  }),
);
vi.mock("../../../api", () => ({ default: { get: (...args) => apiGet(...args) } }));

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const place = {
  id: "san-juan",
  type: "port",
  name: "San Juan",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};
const fieldkit = assembleFieldKit(
  projectStation(read("fieldkit-station-332.json")),
  projectTail(read("fieldkit-tail-332.json")),
  projectStationIds(read("fieldkit-project-174.json")),
  Date.parse("2026-12-02T12:02:00.000Z"),
);
const salt = projectSaltReport(
  {
    latestContinuous: read("salt-ogc-sanjuan-continuous.json"),
    fieldMeasurements: null,
    ivWells: null,
    ivSeries: null,
    monitoringLocations: null,
    coopsStations: read("salt-coops-stations-excerpt.json"),
    coopsDatums: read("salt-coops-datums-9755371.json"),
    coopsWaterLevel: read("salt-coops-water-level-9755371.json"),
  },
  { requestedLat: place.lat, requestedLon: place.lon, lat: place.lat, lon: place.lon },
  "2026-12-04T02:34:00.000Z",
  emptySaltErrors(),
);

const sources = {
  ports: [{ id: "near-port", name: "Near port", type: "port", lat: 18.47, lon: -66.11 }],
  marinas: [
    { id: "far-marina", name: "Far marina", type: "marina", lat: 40.700554, lon: -74.01417 },
  ],
  truncated: false,
  salt,
  fieldkit,
  fieldkitCovered: true,
  harbourError: false,
  saltError: false,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearPlaceSnapshotCache();
  apiGet.mockReset().mockImplementation(async () => {
    throw new Error("offline");
  });
});

describe("Expedition lead", () => {
  it("lists harbours inside the user radius and labels the watermaker comparison", () => {
    const view = render(
      <ExpeditionLeadView lang="en" place={place} preset="pr-usvi" sources={sources} />,
    );
    expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
    expect(view.getByTestId("haven-port-near-port").textContent).toContain("Near port");
    expect(view.queryByTestId("haven-marina-far-marina")).toBeNull();
    expect(view.getByTestId("demo-vessel-label").textContent).toBe(DEMO_VESSEL_LABEL.en);
    expect(view.getByTestId("watermaker-salinity").textContent).toContain("0.201");
    expect(view.getByTestId("fieldkit-audit").textContent).toContain("0");
    expect(view.getByTestId("module-m2-pending").textContent).toBe(
      "No sourced value is supplied for this module.",
    );
    expect(view.getByTestId("module-m8-pending").textContent).toBe(
      "No sourced value is supplied for this module.",
    );
    expect(view.container.textContent).not.toMatch(/under-keel|ETOPO|1\.35/i);
    view.unmount();
    const french = render(
      <ExpeditionLeadView
        lang="fr"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, salt: null, fieldkit: null, fieldkitCovered: false }}
      />,
    );
    expect(french.getByTestId("ops-not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(french.getByTestId("demo-vessel-label").textContent).toBe(DEMO_VESSEL_LABEL.fr);
    expect(french.getByTestId("watermaker-audit").textContent).toContain(
      "Pas de conductivité spécifique",
    );
    expect(french.getByTestId("fieldkit-audit").textContent).toContain(
      "hors de la couverture FloodNet",
    );
    expect(french.getByTestId("module-m2-pending").textContent).toBe(
      "Aucune valeur sourcée n’est fournie pour ce module.",
    );
    expect(french.getByTestId("module-m8-pending").textContent).toBe(
      "Aucune valeur sourcée n’est fournie pour ce module.",
    );
  });

  it("prints catalogue coordinates at 5 decimals, not raw floats", () => {
    const ports = [
      { id: "raw", name: "Raw", type: "port", lat: 18.48830093383789, lon: -66.10123456789012 },
    ];
    const view = render(
      <ExpeditionLeadView
        lang="en"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, ports }}
      />,
    );
    expect(view.getByTestId("haven-port-raw").textContent).toContain(
      "Catalogue coordinates: 18.4883°, -66.10123°",
    );
    view.unmount();
    const french = render(
      <ExpeditionLeadView
        lang="fr"
        place={place}
        preset="pr-usvi"
        sources={{ ...sources, ports }}
      />,
    );
    expect(french.getByTestId("haven-port-raw").textContent).toContain(
      "Coordonnées du catalogue: 18.4883°, -66.10123°",
    );
  });

  it("keeps the salt panel closed until the accordion opens, then shows the expedition banner", async () => {
    const calls = [];
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
          status: 502,
          headers: { "content-type": "application/json" },
        });
      }),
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
    await waitFor(() => expect(view.getByTestId("place-card")).toBeTruthy());
    await waitFor(() => expect(view.getByTestId("accordion-water")).toBeTruthy());
    expect(calls.some((url) => url.includes("/api/salt-intrusion"))).toBe(false);
    fireEvent.click(view.getByTestId("accordion-salt").querySelector("button"));
    await waitFor(() =>
      expect(calls.some((url) => url.includes("/api/salt-intrusion"))).toBe(true),
    );
    fireEvent.click(view.getByTestId("place-view-expedition"));
    await waitFor(() =>
      expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation"),
    );
    expect(view.getByTestId("module-m2-pending").textContent).toBe(
      "No sourced value is supplied for this module.",
    );
    expect(view.getByTestId("module-m8-pending").textContent).toBe(
      "No sourced value is supplied for this module.",
    );
    fireEvent.click(view.getByTestId("place-view-captain"));
    expect((await view.findByTestId("ops-not-for-navigation")).textContent).toContain(
      "Not for navigation",
    );
  });
});

const roadTown = {
  id: "road-town",
  type: "port",
  name: "Road Town Jetty",
  lat: 18.4239,
  lon: -64.6155,
  bbox: [-64.6155, 18.4239, -64.6155, 18.4239],
  selectionSource: "map",
};
const harbourFeature = (id, name) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-64.62, 18.42] },
  properties: { id, name, lat: 18.42, lon: -64.62 },
});
const liveSnapshot = (type) => ({
  type: "FeatureCollection",
  features: type === "port" ? [harbourFeature("road-town-live", "Road Town live")] : [],
  snapshot: { truncated: false },
});
const bundledSnapshot = (type) => {
  const features =
    type === "port" ? [harbourFeature("road-town-bundled", "Road Town bundled")] : [];
  return {
    type: "FeatureCollection",
    features,
    snapshot: {
      version: "places-v1",
      preset: "world",
      placeType: type,
      storageScope: "bundled",
      returned: features.length,
      total: features.length,
      truncated: false,
      generatedAt: "2026-11-01T00:00:00.000Z",
    },
  };
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** A request that never answers; it only ends when the caller aborts it. */
const hang = (signal) =>
  new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
const typeOf = (url) => (String(url).includes("marina") ? "marina" : "port");

describe("Expedition lead sources load independently", () => {
  it("shows the refuge list while saltwater never answers, then offers Retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiGet.mockImplementation(async (_path, { params }) => ({ data: liveSnapshot(params.type) }));
    const saltCalls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, { signal } = {}) => {
        if (String(url).includes("/api/salt-intrusion")) {
          saltCalls.push(String(url));
          return hang(signal);
        }
        if (String(url).includes("/api/place-snapshot")) return json(liveSnapshot(typeOf(url)));
        return json({}, 404);
      }),
    );
    const view = render(<ExpeditionLeadView lang="en" place={roadTown} preset="world" />);
    expect((await view.findByTestId("haven-port-road-town-live")).textContent).toContain(
      "Road Town live",
    );
    expect(view.getByTestId("watermaker-salt-status").textContent).toBe(
      "Loading saltwater observations…",
    );
    expect(view.queryByTestId("haven-ports-status")).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("watermaker-salt-status").textContent).toBe(
      "Saltwater observations are unavailable right now.",
    );
    expect(view.container.textContent).not.toContain("Loading");
    fireEvent.click(view.getByTestId("watermaker-salt-status-retry"));
    await waitFor(() => expect(saltCalls).toHaveLength(2));
    expect(view.getByTestId("haven-port-road-town-live")).toBeTruthy();
  });

  it("keeps the offline copy with Retry when the live places request hangs past the timeout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiGet.mockImplementation((_path, { signal }) => hang(signal));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, { signal } = {}) => {
        const path = String(url);
        if (path.startsWith("/data/places-v1/world/")) return json(bundledSnapshot(typeOf(path)));
        if (path.includes("/api/place-snapshot")) return hang(signal);
        return json({ error: { code: "UPSTREAM_OUTAGE" } }, 502);
      }),
    );
    const view = render(<ExpeditionLeadView lang="en" place={roadTown} preset="world" />);
    expect((await view.findByTestId("haven-port-road-town-bundled")).textContent).toContain(
      "Road Town bundled",
    );
    const status = view.getByTestId("haven-ports-status");
    expect(status.textContent).toContain("Ports · 1 place · Offline copy (1 Nov)");
    // The live list is still on its way: Retry would only cancel it.
    expect(view.queryByTestId("haven-ports-status-retry")).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    // The live request keeps going: a cold snapshot can still land after the deadline.
    expect(apiGet.mock.calls[0][1].signal.aborted).toBe(false);
    expect(view.getByTestId("haven-port-road-town-bundled")).toBeTruthy();
    expect(view.getByTestId("haven-ports-status").textContent).toContain("Offline copy");
    expect(view.getByTestId("haven-ports-status-retry")).toBeTruthy();
    expect(view.getByTestId("watermaker-salt-status-retry")).toBeTruthy();
    expect(view.container.textContent).not.toContain("Loading");
  });

  it("shows plain error lines with Retry when a list and its bundled copy both fail", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let live = false;
    apiGet.mockImplementation(async (_path, { params }) => {
      if (live) return { data: liveSnapshot(params.type) };
      throw Object.assign(new Error("Bad request"), { response: { status: 400 } });
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: { code: "UPSTREAM_OUTAGE" } }, 502)),
    );
    const view = render(<ExpeditionLeadView lang="fr" place={roadTown} preset="world" />);
    await waitFor(() =>
      expect(view.getByTestId("haven-ports-status").textContent).toBe(
        "La liste des ports est indisponible pour le moment.",
      ),
    );
    expect(view.getByTestId("haven-marinas-status").textContent).toBe(
      "La liste des marinas est indisponible pour le moment.",
    );
    // A failed list is not "no harbour inside this radius".
    expect(view.container.textContent).not.toContain("Aucun port ni marina");
    const retry = view.getByTestId("haven-ports-status-retry");
    expect(retry.getAttribute("aria-label")).toBe("Réessayer");
    expect(view.getByTestId("haven-ports-status").getAttribute("role")).toBe("status");
    live = true;
    fireEvent.click(retry);
    expect(document.activeElement).toBe(view.getByTestId("haven-ports-status"));
    expect(view.getByTestId("haven-ports-status").textContent).toBe("Chargement des ports…");
    expect((await view.findByTestId("haven-port-road-town-live")).textContent).toContain(
      "Road Town live",
    );
    expect(view.queryByTestId("haven-ports-status")).toBeNull();
    expect(view.getByTestId("haven-marinas-status-retry")).toBeTruthy();
  });

  it("swaps in a live list that lands after the deadline and drops the offline label", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiGet.mockImplementation(
      (_path, { params, signal }) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve({ data: liveSnapshot(params.type) }), 20_000);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(signal.reason);
          });
        }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = String(url);
        if (path.startsWith("/data/places-v1/world/")) return json(bundledSnapshot(typeOf(path)));
        return json({ error: { code: "UPSTREAM_OUTAGE" } }, 502);
      }),
    );
    const view = render(<ExpeditionLeadView lang="en" place={roadTown} preset="world" />);
    await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
    expect(view.getByTestId("haven-port-road-town-bundled")).toBeTruthy();
    expect(view.getByTestId("haven-ports-status-retry")).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(view.getByTestId("haven-port-road-town-live").textContent).toContain("Road Town live");
    expect(view.queryByTestId("haven-port-road-town-bundled")).toBeNull();
    expect(view.queryByTestId("haven-ports-status")).toBeNull();
    expect(view.container.textContent).not.toContain("Offline copy");
  });

  it("reuses the live list the map already loaded instead of asking again", async () => {
    apiGet.mockImplementation(async (_path, { params }) => ({ data: liveSnapshot(params.type) }));
    const controller = new AbortController();
    await requestPlaceSnapshot({ preset: "world", type: "port" }, controller.signal);
    await requestPlaceSnapshot({ preset: "world", type: "marina" }, controller.signal);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: { code: "UPSTREAM_OUTAGE" } }, 502)),
    );
    const view = render(<ExpeditionLeadView lang="en" place={roadTown} preset="world" />);
    expect(view.getByTestId("haven-port-road-town-live")).toBeTruthy();
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("never shows the previous place's saltwater answer after a place change", async () => {
    const saltBodies = [];
    apiGet.mockImplementation(async (_path, { params }) => ({ data: liveSnapshot(params.type) }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, { signal } = {}) => {
        if (String(url).includes("lat=18.4239")) {
          saltBodies.push(url);
          return json({ error: { code: "UPSTREAM_OUTAGE" } }, 502);
        }
        return hang(signal);
      }),
    );
    const view = render(<ExpeditionLeadView lang="en" place={roadTown} preset="world" />);
    await waitFor(() =>
      expect(view.getByTestId("watermaker-salt-status").textContent).toBe(
        "Saltwater observations are unavailable right now.",
      ),
    );
    view.rerender(<ExpeditionLeadView lang="en" place={place} preset="world" />);
    // First render after the change: loading, not the old place's "unavailable".
    expect(view.getByTestId("watermaker-salt-status").textContent).toBe(
      "Loading saltwater observations…",
    );
  });
});
