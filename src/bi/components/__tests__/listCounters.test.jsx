import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import AmpPanel from "../AmpPanel";
import MarinasPanel from "../MarinasPanel";
import SciencePanel from "../SciencePanel";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));
afterEach(cleanup);

const en = makeT("en");
const fr = makeT("fr");
const point = (id, properties) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-61, 16] },
  properties: { id, ...properties },
});
const snapshot = (returned, total) => ({
  generatedAt: "2026-12-04T10:00:00Z",
  version: "places-v1",
  storageScope: "cloud",
  returned,
  total,
  truncated: true,
});
const text = (id) => screen.getByTestId(id).textContent;

describe("MPA counters follow the fishing-restriction filter and the search", () => {
  // 120 loaded areas out of 4,210 in the source; levels 1–5 in turn (24 each).
  const sites = {
    type: "FeatureCollection",
    features: Array.from({ length: 120 }, (_, i) =>
      point(`a${i}`, { site_id: `a${i}`, name: `Area ${i}`, country: "FR", lfp: (i % 5) + 1 }),
    ),
    snapshot: snapshot(120, 4210),
  };
  function Controlled({ t = en, lang = "en" }) {
    const [lfp, setLfp] = useState("All");
    return <AmpPanel t={t} lang={lang} sites={sites} lfpFilter={lfp} onLfpFilter={setLfp} />;
  }

  it("narrows the header count with the level filter and keeps the total", () => {
    render(<Controlled />);
    expect(text("amp-count")).toBe("120 areas");
    expect(screen.getByText("Loaded 120 of 4,210")).toBeInTheDocument();
    expect(text("amp-list-truncated")).toBe("Showing 80 of 120 — refine the search");

    fireEvent.click(screen.getByTestId("amp-lfp-3"));
    expect(text("amp-count")).toBe("24 of 120 areas");
    expect(screen.getAllByTestId(/^amp-row-a/)).toHaveLength(24);
    expect(screen.queryByTestId("amp-list-truncated")).toBeNull();

    fireEvent.click(screen.getByTestId("amp-lfp-all"));
    fireEvent.change(screen.getByTestId("amp-search-input"), { target: { value: "Area 1" } });
    // Area 1, 10–19, 100–119
    expect(text("amp-count")).toBe("31 of 120 areas");
  });

  it("speaks French", () => {
    render(<Controlled t={fr} lang="fr" />);
    fireEvent.click(screen.getByTestId("amp-lfp-5"));
    expect(text("amp-count")).toBe("24 sur 120 aires");
    expect(screen.getByText("Données chargées : 120 sur 4 210")).toBeInTheDocument();
  });
});

describe("Science counter follows the source filter and the search", () => {
  const science = {
    type: "FeatureCollection",
    features: [
      ...Array.from({ length: 1758 }, (_, i) =>
        point(`s${i}`, { name: `Dataset ${i}`, source: "sextant", kind: "dataset" }),
      ),
      ...Array.from({ length: 300 }, (_, i) =>
        point(`f${i}`, {
          name: `Float ${i}`,
          source: "argo",
          kind: "argo_float",
          wmo: 6900000 + i,
        }),
      ),
    ],
  };
  function Controlled() {
    const [source, setSource] = useState("all");
    return (
      <SciencePanel
        t={en}
        lang="en"
        science={science}
        sourceFilter={source}
        onSourceFilter={setSource}
      />
    );
  }

  it("says how many items the active source holds, out of all items", () => {
    render(<Controlled />);
    expect(text("science-count")).toBe("2,058 items");

    fireEvent.click(screen.getByTestId("science-filter-sextant"));
    expect(text("science-count")).toBe("1,758 of 2,058 items");
    expect(text("science-list-truncated")).toBe("Showing 250 of 1,758 — refine the search");

    fireEvent.click(screen.getByTestId("science-filter-argo"));
    expect(text("science-count")).toBe("300 of 2,058 items");

    fireEvent.click(screen.getByTestId("science-filter-edmed"));
    expect(text("science-count")).toBe("0 of 2,058 items");

    fireEvent.click(screen.getByTestId("science-filter-all"));
    fireEvent.change(screen.getByTestId("science-search-input"), {
      target: { value: "float 29" },
    });
    // Float 29, 290–299
    expect(text("science-count")).toBe("11 of 2,058 items");
  });
});

describe("Science while the Satellite pilot file loads", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows a loading state, not 0 of N, then counts the pilot scenes", async () => {
    let answer;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => (answer = resolve))),
    );
    const science = {
      type: "FeatureCollection",
      features: [point("s1", { name: "Dataset", source: "sextant", kind: "dataset" })],
    };
    render(<SciencePanel t={en} lang="en" science={science} sourceFilter="sentinel-pilot" />);
    expect(screen.queryByTestId("science-count")).toBeNull();
    expect(screen.getByTestId("science-loading")).toHaveTextContent(en("scienceLoading"));
    expect(screen.queryByTestId("science-filter-empty")).toBeNull();

    answer({
      ok: true,
      json: async () => ({
        items: [
          {
            id: "p1",
            title: "Scene",
            agency: "ESA",
            observedAtUtc: "2026-11-01",
            lat: 16,
            lon: -61,
            source: "sentinel-pilot",
          },
        ],
      }),
    });
    expect(await screen.findByTestId("science-count")).toHaveTextContent("1 of 2 items");
    expect(screen.queryByTestId("science-loading")).toBeNull();
  });
});

describe("Marinas: one count per line, each with its own meaning", () => {
  // 300 marinas loaded from a source of 31,764.
  const marinas = {
    type: "FeatureCollection",
    features: Array.from({ length: 300 }, (_, i) => point(`m${i}`, { name: `Marina ${i}` })),
    snapshot: snapshot(300, 31764),
  };
  function Controlled() {
    const [query, setQuery] = useState("");
    return <MarinasPanel t={en} lang="en" marinas={marinas} query={query} onQuery={setQuery} />;
  }

  it("labels the loaded subset apart from the list, and the header follows the search", () => {
    render(<Controlled />);
    expect(text("marinas-count")).toBe("31,764 marinas");
    expect(screen.getByText("Loaded 300 of 31,764")).toBeInTheDocument();
    expect(text("marinas-list-truncated")).toBe("Showing 250 of 300 — refine the search");

    fireEvent.change(screen.getByTestId("marinas-search-input"), {
      target: { value: "Marina 1" },
    });
    // Marina 1, 10–19, 100–199, out of the 300 loaded (the search never saw the other 31,464)
    expect(text("marinas-count")).toBe("111 of 300 marinas");
    expect(screen.queryByTestId("marinas-list-truncated")).toBeNull();
  });
});
