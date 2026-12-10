import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import App from "../../App";

const { get, shell } = vi.hoisted(() => {
  const empty = { type: "FeatureCollection", features: [] };
  return {
    get: vi.fn(),
    shell: {
      preset: "world",
      place: { id: "ny", type: "port", lat: 40.7, lon: -74.01, name: "New York" },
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
  default: ({ place }) => (
    <output data-testid="card-offices-failed">{String(place.officesFailed === true)}</output>
  ),
  PresetBar: () => null,
  PortPlaceList: () => null,
}));
vi.mock("../MapView", () => ({ default: () => null }));
vi.mock("../Header", () => ({ default: () => null }));
vi.mock("../MarinasPanel", () => ({ default: () => null }));
vi.mock("../CapitaineriesPanel", () => ({
  default: ({ loading, error, onRefresh }) => (
    <div>
      <output data-testid="offices-loading">{String(Boolean(loading))}</output>
      <output data-testid="offices-error">{String(Boolean(error))}</output>
      <button type="button" onClick={() => onRefresh()}>
        Retry offices
      </button>
    </div>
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

function deferred() {
  let settle;
  const promise = new Promise((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("bi.mode", "capitaineries");
  get.mockReset();
});

afterEach(cleanup);

it("a rejected /capitaineries call sets the panel error and officesFailed, and Retry shows it is working", async () => {
  const first = deferred();
  const second = deferred();
  get.mockImplementation(async (path) => {
    if (path === "/capitaineries") {
      const gate = get.mock.calls.filter((call) => call[0] === "/capitaineries").length;
      await (gate === 1 ? first.promise : second.promise);
      throw new Error("down");
    }
    if (path === "/projects") return { data: { type: "FeatureCollection", features: [] } };
    if (path === "/funders") return { data: { total: 0, funders: [] } };
    if (path === "/categories") return { data: { groups: [] } };
    return { data: {} };
  });

  const view = render(<App />);
  await waitFor(() => expect(view.getByTestId("offices-loading").textContent).toBe("true"));
  first.settle();
  await waitFor(() => expect(view.getByTestId("offices-error").textContent).toBe("true"));
  expect(view.getByTestId("offices-loading").textContent).toBe("false");
  expect(view.getByTestId("card-offices-failed").textContent).toBe("true");

  fireEvent.click(view.getByRole("button", { name: "Retry offices" }));
  await waitFor(() => expect(view.getByTestId("offices-loading").textContent).toBe("true"));
  second.settle();
  await waitFor(() => expect(view.getByTestId("offices-loading").textContent).toBe("false"));
  expect(view.getByTestId("offices-error").textContent).toBe("true");
  expect(view.getByTestId("card-offices-failed").textContent).toBe("true");
});
