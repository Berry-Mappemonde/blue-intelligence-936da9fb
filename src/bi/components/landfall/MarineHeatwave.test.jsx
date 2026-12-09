import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { LandfallLedgerProvider, useLandfallLedger } from "@/lib/landfall-ledger";
import { parseCoralTempCsv, parseCrwText } from "@/lib/marine-heatwave";
import MarineHeatwave from "./MarineHeatwave";
import StoryModeView from "../ops/StoryModeView";

const puertoRico = parseCrwText(readFileSync("src/lib/fixtures/crw-puerto-rico.txt", "utf8"));
const coral = parseCoralTempCsv(
  readFileSync("src/lib/fixtures/crw-coraltemp-puerto-rico.txt", "utf8"),
);
const place = { id: "sju", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 };

function payload() {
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
  };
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
    await waitFor(() => expect(view.getByTestId("mhw-dhw").textContent).toContain("13.7429"));
    expect(view.getByTestId("mhw-alert").textContent).toContain("Alert Level 2");
    expect(view.getByTestId("place-section-mhw").textContent).toContain("not 0.25° Reynolds OISST");
    fireEvent.click(view.getByTestId("mhw-mpa-link"));
    expect(events[0]).toMatchObject({
      placeId: "sju",
      stationId: "puerto_rico",
      alert: "alert-level-2",
    });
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
