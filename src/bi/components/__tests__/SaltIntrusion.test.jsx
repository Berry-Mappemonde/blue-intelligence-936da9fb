import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import SaltIntrusion from "../SaltIntrusion";
import { expeditionStrings } from "../../i18n/ops/expedition";
import { saltIntrusionStrings } from "../../i18n/landfall/saltIntrusion";
import { SALT_REASON_CODES, emptySaltErrors, projectSaltReport } from "@/lib/salt-intrusion";

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const place = { lat: 18.4655, lon: -66.1057 };
const report = projectSaltReport(
  {
    latestContinuous: read("salt-ogc-sanjuan-continuous.json"),
    fieldMeasurements: read("salt-field-measurement-72019.json"),
    ivWells: read("salt-iv-72019-jbnerr.json"),
    ivSeries: null,
    monitoringLocations: read("salt-monitoring-jbnerr-east1.json"),
    coopsStations: read("salt-coops-stations-excerpt.json"),
    coopsDatums: read("salt-coops-datums-9755371.json"),
    coopsWaterLevel: read("salt-coops-water-level-9755371.json"),
  },
  { requestedLat: place.lat, requestedLon: place.lon, lat: place.lat, lon: place.lon },
  "2026-12-04T02:34:00.000Z",
  emptySaltErrors(),
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const copyKeys = (value, prefix = "") => {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    copyKeys(child, prefix ? `${prefix}.${key}` : key),
  );
};

describe("saltwater copy", () => {
  it("keeps English and French keys aligned, including every null reason", () => {
    expect(copyKeys(saltIntrusionStrings.en).sort()).toEqual(
      copyKeys(saltIntrusionStrings.fr).sort(),
    );
    expect(copyKeys(expeditionStrings.en).sort()).toEqual(copyKeys(expeditionStrings.fr).sort());
    for (const code of SALT_REASON_CODES) {
      expect(typeof saltIntrusionStrings.en.reasons[code]).toBe("string");
      expect(typeof saltIntrusionStrings.fr.reasons[code]).toBe("string");
    }
    expect(expeditionStrings.en.notForNavigation).toBe("Not for navigation");
    expect(expeditionStrings.fr.notForNavigation).toBe("Ne pas utiliser pour la navigation");
  });
});

describe("SaltIntrusion panel", () => {
  it("shows the derived salinity and refuses an interface without an altitude unit", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(report)),
    );
    const view = render(<SaltIntrusion place={place} lang="en" />);
    await waitFor(() =>
      expect(view.getByTestId("salt-salinity-USGS-50048565").textContent).toContain("0.201"),
    );
    expect(view.getByTestId("salt-salinity-USGS-50048565").textContent).toContain(
      "Outside the PSS-78 validity range",
    );
    const well = view.getByTestId("salt-well-USGS-175711066143600");
    expect(well.textContent).toContain("2.40");
    expect(well.textContent).toContain("Altitude unit was not in the source");
    expect(well.textContent).not.toContain("-999999");
    expect(well.textContent).not.toMatch(/40\.000/);
    expect(view.getByTestId("salt-coops").textContent).toContain("9755371");
    expect(view.getByTestId("salt-coops").textContent).toContain("-0.044");
    expect(view.getByTestId("salt-front").textContent).toContain("Threshold not set");
    const threshold = view.getByTestId("salt-threshold");
    expect(threshold).toHaveAttribute("type", "number");
    expect(threshold).toHaveAttribute("min", "0");
    expect(threshold).toHaveAttribute("max", "42");
    expect(threshold).toHaveAttribute("step", "0.1");
    view.unmount();

    const french = render(<SaltIntrusion place={place} lang="fr" />);
    await waitFor(() =>
      expect(french.getByTestId("salt-salinity-USGS-50048565").textContent).toContain("0.201"),
    );
    expect(french.getByTestId("salt-salinity-USGS-50048565").textContent).toContain(
      "Hors du domaine de validité PSS-78",
    );
    expect(french.getByTestId("salt-well-USGS-175711066143600").textContent).toContain(
      "L’unité d’altitude n’est pas dans la source",
    );
  });
});

describe("SaltIntrusion plain-language errors", () => {
  it("shows a plain sentence instead of TIMEOUT and readable source names", async () => {
    vi.stubGlobal("Worker", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { code: "TIMEOUT" } }, { status: 504 })),
    );
    const view = render(<SaltIntrusion place={place} lang="en" />);
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "The source took too long to answer. Try again in a minute.",
      ),
    );
    const text = view.getByTestId("place-section-salt").textContent;
    expect(text).not.toMatch(/TIMEOUT|nwis-gwlevels|parameter-90410|coops-salinity|Not requested/);
    expect(text).toContain(
      "Not used here: older USGS groundwater-level service, USGS parameter 90410, NOAA tide-station salinity",
    );
  });

  it("names each failed source and its error in plain French", async () => {
    vi.stubGlobal("Worker", undefined);
    const withErrors = {
      ...report,
      sourceErrors: { ...report.sourceErrors, coopsDatums: "RATE_LIMIT", ivSeries: "TIMEOUT" },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(withErrors)),
    );
    const view = render(<SaltIntrusion place={place} lang="fr" />);
    await waitFor(() => expect(view.getByTestId("place-section-salt").dataset.state).toBe("ok"));
    const text = view.getByTestId("place-section-salt").textContent;
    expect(text).toContain(
      "Niveaux de référence de marée NOAA: Trop de demandes en ce moment. Réessayez dans une minute.",
    );
    expect(text).toContain(
      "Séries temporelles des jauges USGS: La source a mis trop de temps à répondre. Réessayez dans une minute.",
    );
    expect(text).not.toMatch(/RATE_LIMIT|TIMEOUT|coopsDatums|ivSeries/);
    expect(text).toContain("Non utilisés ici :");
  });
});
