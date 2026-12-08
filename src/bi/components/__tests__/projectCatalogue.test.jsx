import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import App from "../../App";
import { CATALOGUE_TIMEOUT_MS } from "@/lib/bi-relay-policy";
const { get, shell } = vi.hoisted(() => {
  const empty = { type: "FeatureCollection", features: [] };
  return {
    get: vi.fn(),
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
  default: ({ projects }) => (
    <output data-testid="map-project-count">{projects.features.length}</output>
  ),
}));
vi.mock("../Header", () => ({
  default: ({ onSelectMapRun, mapRun }) => (
    <div>
      <button onClick={() => onSelectMapRun({ id: "catalogue-officiel-491", label: "Official" })}>
        Choose run
      </button>
      <button onClick={() => onSelectMapRun(null)}>Live</button>
      <output data-testid="selected-run">{mapRun?.id || "live"}</output>
    </div>
  ),
}));
vi.mock("../MarinasPanel", () => ({ default: () => null }));
vi.mock("../CapitaineriesPanel", () => ({ default: () => null }));
vi.mock("../FormalitiesPanel", () => ({ default: () => null }));
vi.mock("../AmpPanel", () => ({ default: () => null }));
vi.mock("../SciencePanel", () => ({ default: () => null }));
vi.mock("../ClimatologyPanel", () => ({ default: () => null }));
vi.mock("../AuditView", () => ({ default: () => null }));
vi.mock("../ReviewView", () => ({ default: () => null }));
vi.mock("../SettingsPanel", () => ({ default: () => null }));
vi.mock("../map/NotForNavModal", () => ({ default: () => null }));
const fc = (n) => ({
  type: "FeatureCollection",
  features: Array.from({ length: n }, (_, i) => ({
    type: "Feature",
    properties: { id: String(i), title: "Project", funder: "Org" },
    geometry: { type: "Point", coordinates: [-66, 18] },
  })),
});
beforeEach(() => {
  localStorage.clear();
  get.mockReset();
  get.mockImplementation(async (path) => ({
    data:
      path === "/projects"
        ? fc(4463)
        : path.includes("/geojson")
          ? fc(1409)
          : path === "/funders"
            ? { total: 4463, funders: [{ name: "Org", count: 4463 }] }
            : path === "/categories"
              ? { groups: [] }
              : { items: [{ id: "catalogue-officiel-491" }] },
  }));
});
afterEach(cleanup);
it("default view loads the complete /projects catalogue and agrees with funders without selecting a run", async () => {
  const view = render(<App />);
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("4463"));
  expect(get).toHaveBeenCalledWith("/projects", { timeout: CATALOGUE_TIMEOUT_MS });
  expect(get.mock.calls.some(([path]) => path.includes("/projects/runs"))).toBe(false);
  expect(view.getByTestId("selected-run").textContent).toBe("live");
  expect(view.getByTestId("projects-count").textContent).toBe("4463 projects");
  expect(view.getByTestId("org-filter-select").options[0].textContent).toBe(
    "All organisations (4463 projects)",
  );
  expect(view.queryByTestId("projects-dataset-note")).toBeNull();
});
it("an explicitly picked run loads its 1409 features and Live restores all 4463", async () => {
  const view = render(<App />);
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("4463"));
  fireEvent.click(view.getByText("Choose run"));
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("1409"));
  expect(get).toHaveBeenCalledWith("/projects/runs/catalogue-officiel-491/geojson");
  expect(view.getByTestId("selected-run").textContent).toBe("catalogue-officiel-491");
  fireEvent.click(view.getByText("Live"));
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("4463"));
  expect(view.queryByTestId("projects-dataset-note")).toBeNull();
});
it("a slow previous catalogue response cannot replace an explicitly selected run", async () => {
  let resolve;
  get.mockImplementation((path) =>
    path === "/projects"
      ? new Promise((r) => {
          resolve = r;
        })
      : Promise.resolve({
          data: path.includes("/geojson")
            ? fc(1409)
            : path === "/funders"
              ? { total: 4463, funders: [] }
              : { groups: [] },
        }),
  );
  const view = render(<App />);
  fireEvent.click(view.getByText("Choose run"));
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("1409"));
  resolve({ data: fc(4463) });
  await waitFor(() =>
    expect(view.getByTestId("selected-run").textContent).toBe("catalogue-officiel-491"),
  );
  expect(view.getByTestId("map-project-count").textContent).toBe("1409");
});
it("does not offer the missing-project report, which needs a POST the read-only API client refuses", async () => {
  const view = render(<App />);
  await waitFor(() => expect(view.getByTestId("map-project-count").textContent).toBe("4463"));
  expect(view.queryByTestId("report-project-btn")).toBeNull();
});
