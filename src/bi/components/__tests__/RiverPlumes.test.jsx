import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, waitFor } from "@testing-library/react";
import RiverPlumes from "../RiverPlumes";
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
