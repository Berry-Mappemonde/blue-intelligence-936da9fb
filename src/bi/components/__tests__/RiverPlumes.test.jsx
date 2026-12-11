import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { formatPlumeDisplay } from "../../lib/formatPlumeDisplay";
import RiverPlumes from "../RiverPlumes";
import { SOURCE_TIMEOUT_MS } from "../../lib/sourceLoad";
import { OpsViewShell } from "../PlaceShell";
import { PLUMES } from "../../i18n/landfall/plumes";
import { plumeCsv } from "@/lib/plume-export";

const formula = JSON.parse(readFileSync("src/lib/fixtures/plume-formula-series.json", "utf8"));
const place = { lat: 18.4655, lon: -66.1057, name: "San Juan Harbor" };

function feature(value, time, site, coordinates) {
  return {
    properties: {
      monitoring_location_id: site,
      parameter_code: "00060",
      time,
      value: String(value),
      unit_of_measure: "m^3/s",
      approval_status: "Approved",
      time_series_id: `${site}-${time}`,
    },
    geometry: { coordinates },
  };
}

function coastBody(rows, kdRows) {
  const product = (dataset, units, samples) => ({
    dataset,
    units,
    sampled: { latitude: "18.468749999999996", longitude: "-66.09375000000001", altitude: "0.0" },
    partial: false,
    partialReason: null,
    page: `https://coastwatch.noaa.gov/erddap/griddap/${dataset}.html`,
    samples: samples.map((row) => ({
      time: row.time,
      value: row.value,
      text: row.value == null ? null : String(row.value),
      reason: row.reason,
    })),
  });
  return {
    chlorophyll: product("noaacwN20VIIRSchlaDaily", "mg m^-3", rows),
    kd490: product("noaacwNPPVIIRSkd490SectorVYDaily", "m^-1", kdRows),
    kd490Coverage: "sector",
    sector: "noaacwNPPVIIRSkd490SectorVYDaily",
    fetchedAt: "2026-12-04T00:00:00.000Z",
    cache: { stale: false },
  };
}

function usgsBody(features) {
  return { features, fetchedAt: "2026-12-04T00:00:00.000Z", cache: { stale: false } };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const hang = (signal) =>
  new Promise((_, reject) => {
    if (!signal) return;
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

it("shows the pass date, the favourable phrase, and no toxin alert", async () => {
  vi.stubGlobal("Worker", undefined);
  const features = formula.discharge.map((row) =>
    feature(row.value, row.time, "USGS-50049100", [-66.1, 18.46]),
  );
  features.push(feature(9999, "2024-01-10T12:00:00Z", "USGS-50049310", [-65.5, 18.1]));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl"))
        return Response.json(coastBody(formula.chlorophyll, formula.kd490));
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody(features));
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 2, regionalTotal: 1, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="en" />);
  await waitFor(() =>
    expect(view.getByTestId("hab-indicator").textContent).toBe("conditions favourable to HAB"),
  );
  expect(view.getByTestId("hab-indicator").dataset.state).toBe("favourable");
  expect(view.getByTestId("chl-sample-latest").textContent).toContain("2024-01-21T12:00:00Z");
  expect(view.getByTestId("plume-chl-anomaly").textContent).toContain("2024-01-20T12:00:00Z");
  expect(view.getByTestId("plume-chl-anomaly").textContent).not.toContain("2024-01-21T12:00:00Z");
  expect(view.getByTestId("plume-chl-anomaly").textContent).toContain(
    "No valid pixel (cloud, land or not observed)",
  );
  // Only passes with a value are listed; the 2 NaN passes become one summary line.
  expect(view.getAllByTestId("chl-sample")).toHaveLength(7);
  expect(view.getByTestId("chl-sample-no-pixel").textContent).toBe(
    "2 of 9 passes had no valid pixel (cloud, land or not observed).",
  );
  expect(view.container.textContent).not.toMatch(/Sentinel|NaN|sentinel_/);
  expect(view.getByTestId("plume-discharge").textContent).not.toContain("9999");
  expect(view.getByTestId("plume-p90").textContent).toContain("17.5");
  expect(view.getByTestId("correlation-chl").textContent).toContain("n");
  expect(view.container.textContent).not.toMatch(/toxin alert/i);
  expect(view.getByTestId("plume-not-for-navigation").textContent).toBe("Not for navigation");
  expect(view.getByTestId("plume-fieldkit").textContent).toContain("outside that coverage");
});

it("uses the French phrase and does not call the short series favourable", async () => {
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl"))
        return Response.json(coastBody(formula.chlorophyll.slice(0, 1), formula.kd490.slice(0, 1)));
      if (target.includes("/api/usgs-proxy"))
        return Response.json(
          usgsBody([feature(4, "2024-01-01T12:00:00Z", "USGS-50049100", [-66.1, 18.46])]),
        );
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="fr" />);
  await waitFor(() => expect(view.getByTestId("plume-p90").textContent).toContain("moins de 10"));
  expect(view.getByTestId("hab-indicator").textContent).toBe("L’indicateur n’a pas été évalué.");
  expect(view.getByTestId("hab-indicator").textContent).not.toBe("conditions favorables aux HAB");
  expect(view.getByTestId("plume-not-for-navigation").textContent).toBe(
    "Ne pas utiliser pour la navigation",
  );
  expect(view.container.textContent).not.toMatch(/toxin alert|alerte aux toxines/i);
});

it("keeps the favourable phrase in both languages and never says toxin alert", () => {
  expect(PLUMES.en.favourable).toBe("conditions favourable to HAB");
  expect(PLUMES.fr.favourable).toBe("conditions favorables aux HAB");
  expect(Object.keys(PLUMES.en).sort()).toEqual(Object.keys(PLUMES.fr).sort());
  expect(Object.keys(PLUMES.en.reasons).sort()).toEqual(Object.keys(PLUMES.fr.reasons).sort());
  const text = JSON.stringify(PLUMES);
  expect(text).not.toMatch(/toxin alert/i);
  expect(text).not.toMatch(/alerte aux toxines/i);
});

it("puts the navigation banner on Captain and Expedition views", () => {
  expect(
    render(<OpsViewShell viewId="captain" lang="en" />).getByTestId("ops-not-for-navigation")
      .textContent,
  ).toBe("Not for navigation");
  cleanup();
  expect(
    render(<OpsViewShell viewId="expedition" lang="fr" />).getByTestId("ops-not-for-navigation")
      .textContent,
  ).toBe("Ne pas utiliser pour la navigation");
  cleanup();
  expect(
    render(<OpsViewShell viewId="shore" lang="en" />).queryByTestId("ops-not-for-navigation"),
  ).toBeNull();
});

it("says no valid pixel in French and keeps every pass, with its code, in the CSV", async () => {
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl"))
        return Response.json(coastBody(formula.chlorophyll, formula.kd490));
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody([]));
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="fr" />);
  await waitFor(() => expect(view.getAllByTestId("chl-sample")).toHaveLength(7));
  expect(view.getByTestId("chl-sample-no-pixel").textContent).toBe(
    "2 passages sur 9 sans pixel valide (nuage, terre ou non observé).",
  );
  expect(view.container.textContent).not.toMatch(/Sentinel|NaN/);
  const csv = plumeCsv(formula.chlorophyll.map((row) => ({ ...row, text: null, unit: "mg m^-3" })));
  expect(csv.trim().split("\n")).toHaveLength(10);
  expect(csv.match(/sentinel_nan/g)).toHaveLength(2);
});

it("uses the French singular and keeps the latest-pass line on a pass with a value", async () => {
  expect(PLUMES.fr.noPixelSummary("1", "9")).toBe(
    "1 passage sur 9 sans pixel valide (nuage, terre ou non observé).",
  );
  vi.stubGlobal("Worker", undefined);
  const rows = [
    { time: "2024-01-04T12:00:00Z", value: 0.2, reason: null },
    { time: "2024-01-05T12:00:00Z", value: null, reason: "sentinel_nan" },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl")) return Response.json(coastBody(rows, rows));
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody([]));
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="fr" />);
  await waitFor(() => expect(view.getAllByTestId("chl-sample")).toHaveLength(1));
  expect(view.getByTestId("chl-sample-no-pixel").textContent).toBe(
    "1 passage sur 2 sans pixel valide (nuage, terre ou non observé).",
  );
  expect(view.getByTestId("chl-sample-latest").textContent).toContain("2024-01-04T12:00:00Z");
  expect(view.getByTestId("chl-sample-latest").textContent).not.toContain("2024-01-05");
});

it("rounds plume numbers for display and keeps the full value in the CSV", async () => {
  vi.stubGlobal("Worker", undefined);
  const rows = [
    { time: "2024-02-01T00:00:00Z", value: 1.3382572, reason: null },
    { time: "2024-02-02T00:00:00Z", value: 0.0456789, reason: null },
    { time: "2024-02-03T00:00:00Z", value: 12345, reason: null },
    { time: "2024-02-04T00:00:00Z", value: null, reason: "empty" },
  ];
  const saved = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    saved.push(blob);
    return "blob:plume";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl")) return Response.json(coastBody(rows, rows));
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody([]));
      if (target.includes("/api/fieldkit"))
        return Response.json({
          name: "Pier 16",
          depth: { value: 1.3382572, unit: "m" },
        });
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="nyc" lang="en" />);
  await waitFor(() => expect(view.getAllByTestId("chl-sample").length).toBeGreaterThan(0));
  const shown = view
    .getAllByTestId("chl-sample")
    .map((node) => node.textContent)
    .join("\n");
  expect(shown).toContain(formatPlumeDisplay("en", 1.3382572));
  expect(shown).toContain(formatPlumeDisplay("en", 0.0456789));
  expect(shown).toContain(formatPlumeDisplay("en", 12345));
  expect(shown).not.toContain("1.3382572");
  expect(shown).not.toContain("0.0456789");
  expect(shown).toContain("Empty value");
  expect(view.getByTestId("plume-fieldkit").textContent).toContain("1.34");
  expect(view.getByTestId("plume-fieldkit").textContent).not.toContain("1.3382572");
  fireEvent.click(view.getByTestId("export-chlorophyll"));
  const csv = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(saved.at(-1));
  });
  expect(csv).toContain("1.3382572");
  expect(csv).toContain("0.0456789");
  expect(csv).toContain("12345");
  expect(csv).toContain("empty");
  cleanup();

  const french = render(<RiverPlumes place={place} preset="nyc" lang="fr" />);
  await waitFor(() => expect(french.getAllByTestId("chl-sample").length).toBeGreaterThan(0));
  const frText = french
    .getAllByTestId("chl-sample")
    .map((node) => node.textContent)
    .join("\n");
  expect(frText).toContain(formatPlumeDisplay("fr", 1.3382572));
  expect(frText).toContain(formatPlumeDisplay("fr", 0.0456789));
  expect(frText).toContain(formatPlumeDisplay("fr", 12345));
  expect(frText).toContain("Valeur vide");
  expect(frText).not.toContain("1.3382572");
  expect(formatPlumeDisplay("fr", 0.0456789)).toBe("0,0457");
  expect(formatPlumeDisplay("en", 1.3382572)).toBe("1.34");
});

it("shows a plain sentence and Retry when the chlorophyll source does not answer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("Worker", undefined);
  let coastCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl")) {
        coastCalls += 1;
        return hang(init?.signal);
      }
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody([]));
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="en" />);
  expect(view.getByTestId("plume-coast-status").textContent).toContain("Loading");
  await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
  const line = view.getByTestId("plume-coast-status");
  expect(line.textContent).toBe("The source took too long to answer. Try again in a minute.");
  expect(view.container.textContent).not.toContain("Loading…");
  fireEvent.click(view.getByTestId("plume-coast-status-retry"));
  expect(document.activeElement).toBe(line);
  expect(line.textContent).toContain("Loading");
  await waitFor(() => expect(coastCalls).toBeGreaterThan(1));
});

it("keeps the chlorophyll read going after the sentence and shows the answer when it lands", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("Worker", undefined);
  let signal;
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl")) {
        signal = init?.signal;
        await pending;
        if (signal?.aborted) throw signal.reason;
        return Response.json(
          coastBody([{ time: "2024-02-01T00:00:00Z", value: 1.2, reason: null }], []),
        );
      }
      if (target.includes("/api/usgs-proxy")) return Response.json(usgsBody([]));
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="en" />);
  await act(() => vi.advanceTimersByTimeAsync(SOURCE_TIMEOUT_MS));
  expect(view.getByTestId("plume-coast-status").textContent).toBe(
    "The source took too long to answer. Try again in a minute.",
  );
  expect(signal.aborted).toBe(false);
  release();
  await waitFor(() => expect(view.getByTestId("chl-sample")).toBeTruthy());
  expect(view.queryByTestId("plume-coast-status")).toBeNull();
});

it("labels every sentinel reason in plain words, satellite and gauge", () => {
  for (const lang of ["en", "fr"]) {
    for (const code of ["sentinel_nan", "sentinel_fill", "sentinel_mm"]) {
      expect(PLUMES[lang].reasons[code]).not.toMatch(/sentinel|NaN|MM/i);
      expect(PLUMES[lang].gaugeReasons[code]).not.toMatch(/sentinel|NaN|MM/i);
    }
  }
  expect(PLUMES.en.reasons.sentinel_nan).toBe("No valid pixel (cloud, land or not observed)");
  expect(PLUMES.fr.reasons.sentinel_nan).toBe("Aucun pixel valide (nuage, terre ou non observé)");
});

it("shows a sentence and Retry when the plume analysis fails", async () => {
  class FailingWorker {
    postMessage() {
      setTimeout(() => this.onmessage?.({ data: { ok: false, error: "COMPUTE_FAILED" } }), 0);
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", FailingWorker);
  let coastCalls = 0;
  let waterCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const target = String(url);
      if (target.includes("/api/coastwatch-chl")) {
        coastCalls += 1;
        return Response.json(coastBody(formula.chlorophyll, formula.kd490));
      }
      if (target.includes("/api/usgs-proxy")) {
        waterCalls += 1;
        return Response.json(usgsBody([]));
      }
      if (target.includes("/api/hydroshare"))
        return Response.json({ coverageTotal: 0, regionalTotal: 0, items: [], regional: [] });
      return Response.json({ error: { code: "UPSTREAM_OUTAGE" } }, { status: 502 });
    }),
  );
  const view = render(<RiverPlumes place={place} preset="pr-usvi" lang="en" />);
  const line = await view.findByTestId("plume-model-status");
  expect(line.textContent).toBe(
    "The source returned an error, so nothing is shown. Try again later.",
  );
  expect(view.queryByTestId("plume-model")).toBeNull();
  expect(view.getByTestId("hab-indicator").dataset.state).toBe("not_assessed");
  fireEvent.click(view.getByTestId("plume-model-status-retry"));
  await waitFor(() => {
    expect(coastCalls).toBeGreaterThan(1);
    expect(waterCalls).toBeGreaterThan(1);
  });
});
