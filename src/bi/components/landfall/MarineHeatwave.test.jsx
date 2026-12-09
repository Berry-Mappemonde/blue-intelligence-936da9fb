import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { parseCoralTempCsv, parseCrwText } from "@/lib/marine-heatwave";
import MarineHeatwave from "./MarineHeatwave";
import StoryModeView from "../ops/StoryModeView";

const puertoRico = parseCrwText(readFileSync("src/lib/fixtures/crw-puerto-rico.txt", "utf8"));
const usvi = parseCrwText(readFileSync("src/lib/fixtures/crw-usvi.txt", "utf8"));
const coral = parseCoralTempCsv(
  readFileSync("src/lib/fixtures/crw-coraltemp-puerto-rico.txt", "utf8"),
);
const place = { id: "sju", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 };

function payload(overrides = {}) {
  return {
    available: true,
    reason: null,
    station: {
      id: "puerto_rico",
      name: "Puerto Rico",
      lat: 18.2,
      lon: -66.625,
      fileUrl: "https://coralreefwatch.noaa.gov/product/vs/data/puerto_rico.txt",
      pixelLat: 17.975,
      pixelLon: -66.625,
    },
    metadata: puertoRico.metadata,
    series: puertoRico.rows,
    coralTemp: {
      ...coral,
      datasetId: "noaacrwsstDaily",
      variable: "analysed_sst",
      unit: "°C",
      url: "https://coastwatch.noaa.gov/erddap/",
      noteEn: "note",
      noteFr: "note",
    },
    fetchedAt: "2026-12-03T20:49:08.000Z",
    ...overrides,
  };
}

function roadTownSeries(lastHotspot, baa) {
  // 84-day window ending 2026-12-07: 59 days at 1.7 °C = 14.328571428571427 °C-weeks.
  const start = Date.UTC(2026, 8, 9);
  return Array.from({ length: 90 }, (_, index) => ({
    date: new Date(start + index * 86_400_000).toISOString().slice(0, 10),
    sstMin: 28.9,
    sstMax: 29.4,
    sst90: 29.312345,
    ssta90: 1.9,
    hotspot: index >= 83 ? (index === 89 ? lastHotspot : 0.8) : index >= 24 ? 1.7 : 0.5,
    dhw: index === 89 ? 14.3286 : null,
    baa: index === 89 ? baa : null,
    nulls: [],
  }));
}

function noWorker() {
  vi.stubGlobal(
    "Worker",
    class {
      constructor() {
        throw new Error("worker disabled in this test");
      }
    },
  );
}

function renderWith(body, lang = "en") {
  noWorker();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
  return render(
    <LandfallLedgerProvider place={place}>
      <MarineHeatwave place={place} lang={lang} />
    </LandfallLedgerProvider>,
  );
}

function Seed() {
  const ledger = useLandfallLedger();
  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    queueMicrotask(() =>
      ledgerRef.current.upsertFact({
        moduleId: "water",
        factId: "fact:discharge",
        labelEn: "Discharge",
        labelFr: "Débit",
        value: 12.5,
        unit: "m³/s",
        kind: "measured",
        source: { id: "usgs", labelEn: "USGS", labelFr: "USGS" },
        uncertainty: null,
        timestampUtc: null,
      }),
    );
  }, []);
  return null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("M3 panel and story view", () => {
  it("shows the scientific limit, the latest DHW, and an MPA alert without calling a language model", async () => {
    const calls = [];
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
        calls.push(target);
        expect(target.startsWith("/api/crw?")).toBe(true);
        expect(target).not.toContain("coralreefwatch.noaa.gov");
        return Response.json(payload());
      }),
    );
    const events = [];
    const onMpa = (event) => events.push(event.detail);
    window.addEventListener("bi:mhw-mpa", onMpa);
    const view = render(
      <LandfallLedgerProvider place={place}>
        <MarineHeatwave place={place} lang="en" />
        <StoryModeView lang="en" />
      </LandfallLedgerProvider>,
    );
    expect(view.getByTestId("mhw-scientific-limit").textContent).toContain(
      "coral bleaching is not coral mortality",
    );
    expect(view.getByTestId("story-scientific-limit").textContent).toContain(
      "5 km satellite skin SST",
    );
    await waitFor(() =>
      expect(view.getByTestId("mhw-dhw").textContent).toContain("13.74 °C-weeks"),
    );
    expect(view.getByTestId("mhw-dhw").textContent).not.toContain("13.7429");
    expect(view.getByTestId("mhw-alert-published").textContent).toContain(
      "Bleaching Watch (code 1)",
    );
    expect(view.getByTestId("mhw-alert").textContent).toContain("Bleaching Watch");
    expect(view.queryByTestId("mhw-alert-differs")).toBeNull();
    expect(view.getByTestId("place-section-mhw").textContent).toContain("not 0.25° Reynolds OISST");
    expect(view.queryByTestId("mhw-mpa-link")).toBeNull();
    expect(events).toHaveLength(0);
    await waitFor(() =>
      expect(
        view
          .getAllByTestId("story-sentence")
          .some(
            (node) =>
              node.getAttribute("data-fact-ids") === "fact:m3-dhw" &&
              node.textContent.includes("13.7429"),
          ),
      ).toBe(true),
    );
    expect(calls).toHaveLength(1);
    window.removeEventListener("bi:mhw-mpa", onMpa);
    view.rerender(
      <LandfallLedgerProvider place={place}>
        <MarineHeatwave place={place} lang="fr" />
        <StoryModeView lang="fr" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() =>
      expect(view.getByTestId("mhw-scientific-limit").textContent).toContain(
        "mortalité corallienne",
      ),
    );
    expect(view.getByTestId("story-scientific-limit").textContent).toContain(
      "mortalité corallienne",
    );
  });

  it("Road Town: rounds DHW and shows NOAA's published level in words beside the app's own", async () => {
    const view = renderWith(payload({ series: roadTownSeries(0.8, 1) }));
    await waitFor(() =>
      expect(view.getByTestId("mhw-dhw").textContent).toContain("14.33 °C-weeks"),
    );
    const text = view.getByTestId("place-section-mhw").textContent;
    expect(text).toContain("Recomputed DHW · 14.33 °C-weeks");
    expect(text).not.toContain("14.328571428571427");
    expect(text).not.toContain("14.3286");
    expect(text).toContain("SST at HotSpot · 29.31 °C");
    expect(view.getByTestId("mhw-alert-published").textContent).toBe(
      "Bleaching alert published by NOAA CRW (7-day max) · Bleaching Watch (code 1)",
    );
    expect(view.getByTestId("mhw-alert").textContent).toContain("daily HotSpot only");
    expect(view.getByTestId("mhw-alert").textContent).toContain("Bleaching Watch");
    expect(view.queryByTestId("mhw-alert-differs")).toBeNull();
    expect(view.queryByTestId("mhw-mpa-link")).toBeNull();
  });

  it("Road Town in French uses a decimal comma and French level names", async () => {
    const view = renderWith(payload({ series: roadTownSeries(0.8, 1) }), "fr");
    await waitFor(() => expect(view.getByTestId("mhw-dhw").textContent).toContain("14,33"));
    expect(view.getByTestId("mhw-alert-published").textContent).toContain(
      "Veille de blanchissement (code 1)",
    );
    expect(view.getByTestId("mhw-dhw").textContent).toContain("14,33 °C-semaines");
    expect(view.getByTestId("place-section-mhw").textContent).not.toContain("°C-weeks");
    expect(view.getByTestId("place-section-mhw").textContent).toContain(
      "Les alertes de niveau 1 à 5 (HotSpot ≥ 1 °C et DHW ≥ 4 °C-semaines)",
    );
    expect(view.getByTestId("mhw-alert").textContent).toContain("HotSpot quotidien seul");
  });

  it("states a disagreement between the published and recomputed levels without picking one", async () => {
    // HotSpot 1.2 on the last day: the app derives Alert Level 3; a published code 1 is kept as is.
    const view = renderWith(payload({ series: roadTownSeries(1.2, 1) }));
    await waitFor(() =>
      expect(view.getByTestId("mhw-alert").textContent).toContain("Alert Level 3"),
    );
    expect(view.getByTestId("mhw-alert-published").textContent).toContain(
      "Bleaching Watch (code 1)",
    );
    expect(view.getByTestId("mhw-alert-differs").textContent).toContain("These two levels differ");
    expect(view.getByTestId("mhw-alert").textContent).toContain("recomputed DHW");
  });

  it("shows an undocumented BAA code as a code, not as a level", async () => {
    const view = renderWith(payload({ series: roadTownSeries(0.8, 9) }));
    await waitFor(() =>
      expect(view.getByTestId("mhw-alert-published").textContent).toContain(
        "Not a documented CRW code (code 9)",
      ),
    );
    expect(view.queryByTestId("mhw-alert-differs")).toBeNull();
  });

  it("offers the MPA link at Alert Level 4 for the Virgin Islands station", async () => {
    const events = [];
    const onMpa = (event) => events.push(event.detail);
    window.addEventListener("bi:mhw-mpa", onMpa);
    const view = renderWith(
      payload({ station: { id: "usvi", name: "Virgin Islands" }, series: usvi.rows }),
    );
    await waitFor(() =>
      expect(view.getByTestId("mhw-alert").textContent).toContain("Alert Level 4"),
    );
    expect(view.getByTestId("mhw-alert-published").textContent).toContain("Alert Level 4 (code 6)");
    expect(view.queryByTestId("mhw-alert-differs")).toBeNull();
    expect(view.getByTestId("place-section-mhw").textContent).toContain(
      "Alert Levels 1–5 (HotSpot ≥ 1 °C and DHW ≥ 4 °C-weeks)",
    );
    fireEvent.click(view.getByTestId("mhw-mpa-link"));
    expect(events[0]).toMatchObject({ stationId: "usvi", alert: "alert-level-4" });
    window.removeEventListener("bi:mhw-mpa", onMpa);
  });

  it("renders a discharge sentence with the raw value and the pool analogy", async () => {
    const view = render(
      <LandfallLedgerProvider place={{ type: "port", id: "gauge" }}>
        <Seed />
        <StoryModeView lang="fr" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() => expect(view.getByTestId("story-sentence").textContent).toContain("12.5"));
    const text = view.getByTestId("story-sentence").textContent ?? "";
    expect(text).toContain("2,500 m³");
    expect(text).toContain("2 500 m³");
    expect(view.getByTestId("story-sentence").getAttribute("data-fact-ids")).toBe("fact:discharge");
  });

  it("states that an uncovered place has no virtual station", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ available: false, reason: "outside-coverage", series: [] }),
      ),
    );
    const view = render(
      <LandfallLedgerProvider place={{ type: "port", id: "nyc" }}>
        <MarineHeatwave place={{ ...place, id: "nyc", lat: 40.54, lon: -74.13 }} lang="en" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() =>
      expect(view.getByTestId("place-section-mhw").textContent).toContain(
        "outside the Puerto Rico",
      ),
    );
    expect(view.getByTestId("mhw-scientific-limit").textContent).toContain("coral mortality");
    expect(view.queryByTestId("mhw-dhw")).toBeNull();
  });

  it("shows a plain sentence instead of the relay code when CRW times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "TIMEOUT" } }, { status: 504 })),
    );
    const view = render(
      <LandfallLedgerProvider place={place}>
        <MarineHeatwave place={place} lang="en" />
      </LandfallLedgerProvider>,
    );
    await waitFor(() => expect(view.getByTestId("place-section-mhw").dataset.state).toBe("error"));
    const alert = view.getByRole("alert").textContent;
    expect(alert).toContain(
      "Coral Reef Watch is unavailable. The source took too long to answer. Try again in a minute.",
    );
    expect(alert).not.toContain("TIMEOUT");
  });
});
