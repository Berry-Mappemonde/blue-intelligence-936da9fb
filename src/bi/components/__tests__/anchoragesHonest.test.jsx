import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import MarinasPanel from "../MarinasPanel";
import { makeT } from "../../i18n";
import { ANCHORAGE_COPY, anchorageCount } from "../../i18n/anchorages";
import { sourceErrorText } from "../../lib/sourceErrorText";
import { notForNavAcceptanceText, writeNotForNavAccepted } from "../map/notForNav";

const { get, shell } = vi.hoisted(() => {
  const empty = { type: "FeatureCollection", features: [] };
  return {
    get: vi.fn(),
    shell: {
      preset: "world",
      place: null,
      stopId: null,
      basemap: "osm",
      presetFitKey: 0,
      stopFitKey: 0,
      snapshots: { marina: empty, port: empty, mpa: empty },
      states: { marina: "ok", port: "ok", mpa: "ok" },
      select: () => {},
      close: () => {},
      retry: () => {},
      choosePreset: () => {},
      chooseStop: () => {},
      chooseBasemap: () => {},
    },
  };
});

vi.mock("../../api", () => ({ default: { get }, verifyZonePoe: vi.fn() }));
vi.mock("../../lib/usePlaces", () => ({ default: () => shell }));
vi.mock("../PlaceShell", () => ({
  default: () => null,
  PresetBar: () => null,
  PortPlaceList: () => null,
  PlaceSnapshotNotice: () => null,
}));
vi.mock("../MapView", () => ({
  default: ({ anchorages, showAnchorages }) => (
    <output data-testid="map-anchorages" data-shown={showAnchorages ? "yes" : "no"}>
      {anchorages?.features?.length ?? 0}
    </output>
  ),
}));

const copy = ANCHORAGE_COPY;
const anchorage = (id, name, lon, lat) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, name, anchorage_type: "anchorage" },
});
const three = {
  type: "FeatureCollection",
  features: [
    anchorage("a1", "Baie du Robert", -60.94, 14.68),
    anchorage("a2", "Anse de Grande Saline", -62.64, 17.9),
    anchorage("a3", "Road Harbour", -64.62, 18.42),
  ],
};
const emptyCollection = { type: "FeatureCollection", features: [] };
const httpError = (status) => Object.assign(new Error("failed"), { response: { status } });

function other(path) {
  if (path === "/projects") return { data: { type: "FeatureCollection", features: [] } };
  if (path === "/funders") return { data: { total: 0, funders: [] } };
  if (path === "/categories") return { data: { groups: [] } };
  return { data: {} };
}

function openLegend(name = "Show legend") {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  localStorage.clear();
  const acceptance = notForNavAcceptanceText(makeT);
  writeNotForNavAccepted(localStorage, acceptance.title, acceptance.body);
  localStorage.setItem("bi.mode", "marinas");
  get.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, json: async () => ({}) })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  shell.preset = "world";
  localStorage.clear();
});

describe("anchorage copy", () => {
  it("uses the same keys in English and French", () => {
    expect(Object.keys(copy.fr).sort()).toEqual(Object.keys(copy.en).sort());
    for (const key of Object.keys(copy.en)) {
      expect(copy.en[key].trim()).not.toBe("");
      expect(copy.fr[key].trim()).not.toBe("");
    }
    expect(copy.en.empty).toBe("No anchorages published yet");
    expect(copy.fr.empty).toBe("Aucun mouillage publié pour le moment");
    expect(copy.en.emptyArea).toBe("No anchorages published in this area");
    expect(copy.fr.emptyArea).toBe("Aucun mouillage publié dans cette zone");
    expect(sourceErrorText("HTTP_502", "en")).not.toBe(sourceErrorText("HTTP_504", "en"));
    expect(anchorageCount("en", 3)).toBe("3 anchorages");
    expect(anchorageCount("fr", 3)).toBe("3 mouillages");
    expect(anchorageCount("en", 1)).toBe("1 anchorage");
  });
});

describe("marinas keep published OpenStreetMap names", () => {
  it("shows an odd bundled name unchanged", () => {
    const name = "Little ferry to the other side. Even with Mofa. 20k.";
    render(
      <MarinasPanel
        t={makeT("en")}
        lang="en"
        marinas={{
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [12.1, 54.2] },
              properties: { id: "node/11681491669", osm_id: "node/11681491669", name },
            },
          ],
        }}
      />,
    );
    expect(screen.getByText(name)).toBeInTheDocument();
  });
});

describe("anchorages from the mocked read", () => {
  it("says nothing is published when the collection is empty, in English and French", async () => {
    let resolveAnchorages;
    get.mockImplementation((path) => {
      if (path === "/anchorages") {
        return new Promise((resolve) => {
          resolveAnchorages = resolve;
        });
      }
      if (path === "/route") return Promise.reject(new Error("no route"));
      return Promise.resolve(other(path));
    });
    render(<App />);

    expect(await screen.findByTestId("anchorages-loading")).toHaveTextContent(copy.en.loading);
    expect(screen.queryByText(copy.en.empty)).toBeNull();
    expect(screen.getByTestId("anchorages-checkbox")).toBeDisabled();
    openLegend();
    expect(screen.queryByTestId("legend-anchorage")).toBeNull();

    resolveAnchorages({ data: emptyCollection });
    const box = await screen.findByRole("checkbox", { name: copy.en.label });
    expect(box).toBeDisabled();
    expect(screen.getByTestId("anchorages-note")).toHaveTextContent(copy.en.empty);
    expect(box).toHaveAttribute("aria-describedby", screen.getByTestId("anchorages-note").id);
    expect(screen.queryByTestId("anchorages-loading")).toBeNull();
    expect(screen.queryByTestId("anchorages-count")).toBeNull();
    expect(screen.queryByTestId("legend-anchorage")).toBeNull();
    expect(screen.queryByText(/run a scan/i)).toBeNull();
    expect(box).toBeDisabled();
    fireEvent.click(box);
    expect(localStorage.getItem("bi.showAnchorages")).not.toBe("0");
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "no");
    expect(screen.getByTestId("map-anchorages")).toHaveTextContent("0");

    fireEvent.click(screen.getByTestId("lang-toggle-fr"));
    expect(screen.getByRole("checkbox", { name: copy.fr.label })).toBeDisabled();
    expect(screen.getByTestId("anchorages-note")).toHaveTextContent(copy.fr.empty);
    expect(screen.queryByText(copy.en.empty)).toBeNull();
    expect(screen.queryByTestId("legend-anchorage")).toBeNull();
  });

  it.each([502, 504])(
    "a %s response shows a plain failure and Retry, then the items when the retry succeeds",
    async (status) => {
      let calls = 0;
      get.mockImplementation((path) => {
        if (path === "/anchorages") {
          calls += 1;
          if (calls === 1) return Promise.reject(httpError(status));
          return Promise.resolve({ data: three });
        }
        if (path === "/route") return Promise.reject(new Error("no route"));
        return Promise.resolve(other(path));
      });
      render(<App />);

      expect(await screen.findByTestId("anchorages-error")).toHaveTextContent(
        sourceErrorText(`HTTP_${status}`, "en"),
      );
      expect(screen.getByTestId("anchorages-retry")).toHaveTextContent(copy.en.retry);
      expect(screen.queryByText(copy.en.empty)).toBeNull();
      expect(screen.getByTestId("anchorages-checkbox")).toBeDisabled();
      openLegend();
      expect(screen.queryByTestId("legend-anchorage")).toBeNull();

      fireEvent.click(screen.getByTestId("anchorages-retry"));
      expect(await screen.findByTestId("anchorages-count")).toHaveTextContent("3 anchorages");
      expect(screen.queryByTestId("anchorages-error")).toBeNull();
      expect(screen.getByTestId("anchorages-checkbox")).toBeEnabled();
      expect(screen.getByTestId("anchorages-checkbox")).toBeChecked();
      expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "yes");
      expect(screen.getByTestId("map-anchorages")).toHaveTextContent("3");
      expect(screen.getByTestId("legend-anchorage")).toHaveTextContent(copy.en.legend);
    },
  );

  it("shows and hides three anchorages and keeps the count", async () => {
    get.mockImplementation((path) => {
      if (path === "/anchorages") return Promise.resolve({ data: three });
      if (path === "/route") return Promise.reject(new Error("no route"));
      return Promise.resolve(other(path));
    });
    render(<App />);

    expect(await screen.findByTestId("anchorages-count")).toHaveTextContent("3 anchorages");
    const box = screen.getByTestId("anchorages-checkbox");
    expect(box).toBeEnabled();
    expect(box).toBeChecked();
    expect(screen.getByTestId("map-anchorages")).toHaveTextContent("3");
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "yes");

    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "no");
    expect(screen.getByTestId("anchorages-count")).toHaveTextContent("3 anchorages");
    expect(localStorage.getItem("bi.showAnchorages")).toBe("0");

    fireEvent.click(box);
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "yes");
    expect(screen.getByTestId("anchorages-count")).toHaveTextContent("3 anchorages");

    fireEvent.click(screen.getByTestId("lang-toggle-fr"));
    expect(screen.getByRole("checkbox", { name: copy.fr.label })).toBeEnabled();
    expect(screen.getByTestId("anchorages-count")).toHaveTextContent("3 mouillages");
    openLegend("Afficher la légende");
    expect(screen.getByTestId("legend-anchorage")).toHaveTextContent(copy.fr.legend);
  });

  it("keeps three anchorages on screen when the next read fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let calls = 0;
    get.mockImplementation((path) => {
      if (path === "/anchorages") {
        calls += 1;
        if (calls === 1) return Promise.resolve({ data: three });
        return Promise.reject(httpError(502));
      }
      if (path === "/route") return Promise.reject(new Error("no route"));
      return Promise.resolve(other(path));
    });
    render(<App />);
    expect(await screen.findByTestId("anchorages-count")).toHaveTextContent("3 anchorages");
    expect(screen.getByTestId("map-anchorages")).toHaveTextContent("3");

    await act(async () => {
      vi.advanceTimersByTime(120000);
    });
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));

    expect(screen.getByTestId("anchorages-count")).toHaveTextContent("3 anchorages");
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "yes");
    expect(screen.getByTestId("map-anchorages")).toHaveTextContent("3");
    expect(screen.getByTestId("anchorages-checkbox")).toBeEnabled();
    expect(screen.queryByTestId("anchorages-error")).toBeNull();
    expect(screen.queryByTestId("anchorages-note")).toBeNull();
  });

  it("keeps the empty note when the next read fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let calls = 0;
    get.mockImplementation((path) => {
      if (path === "/anchorages") {
        calls += 1;
        if (calls === 1) return Promise.resolve({ data: emptyCollection });
        return Promise.reject(httpError(502));
      }
      if (path === "/route") return Promise.reject(new Error("no route"));
      return Promise.resolve(other(path));
    });
    render(<App />);
    expect(await screen.findByTestId("anchorages-note")).toHaveTextContent(copy.en.empty);

    await act(async () => {
      vi.advanceTimersByTime(120000);
    });
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));

    expect(screen.getByTestId("anchorages-note")).toHaveTextContent(copy.en.empty);
    expect(screen.queryByTestId("anchorages-error")).toBeNull();
    expect(screen.getByTestId("anchorages-checkbox")).toBeDisabled();
  });

  it("says none are published in this area when every anchorage is outside it", async () => {
    shell.preset = "pr-usvi";
    const abroad = {
      type: "FeatureCollection",
      features: [
        anchorage("a1", "Baie de Morlaix", -3.84, 48.58),
        anchorage("a2", "Rade de Brest", -4.49, 48.38),
        anchorage("a3", "Anse de Camaret", -4.59, 48.28),
      ],
    };
    get.mockImplementation((path) => {
      if (path === "/anchorages") return Promise.resolve({ data: abroad });
      if (path === "/route") return Promise.reject(new Error("no route"));
      return Promise.resolve(other(path));
    });
    render(<App />);
    expect(await screen.findByTestId("anchorages-note")).toHaveTextContent(copy.en.emptyArea);
    const box = screen.getByRole("checkbox", { name: copy.en.label });
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute("aria-describedby", screen.getByTestId("anchorages-note").id);
    expect(screen.queryByTestId("anchorages-count")).toBeNull();
    expect(screen.getByTestId("map-anchorages")).toHaveTextContent("0");
    expect(screen.getByTestId("map-anchorages")).toHaveAttribute("data-shown", "no");
    openLegend();
    expect(screen.queryByTestId("legend-anchorage")).toBeNull();
    fireEvent.click(box);
    expect(localStorage.getItem("bi.showAnchorages")).not.toBe("0");

    fireEvent.click(screen.getByTestId("lang-toggle-fr"));
    expect(screen.getByRole("checkbox", { name: copy.fr.label })).toBeDisabled();
    expect(screen.getByTestId("anchorages-note")).toHaveTextContent(copy.fr.emptyArea);
  });
});
