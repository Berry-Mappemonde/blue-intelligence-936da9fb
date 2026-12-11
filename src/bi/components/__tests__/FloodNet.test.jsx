import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, waitFor } from "@testing-library/react";
import FloodNet from "../FloodNet";
import { assembleFieldKit, projectStation, projectStationIds, projectTail } from "@/lib/fieldkit";

const read = (name) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const station332 = read("fieldkit-station-332.json");
const station331 = read("fieldkit-station-331.json");
const tail332 = read("fieldkit-tail-332.json");
const project174 = read("fieldkit-project-174.json");
const NOW = Date.parse("2026-12-02T12:02:00.000Z");
const place = { lat: 40.58, lon: -74.1, name: "Great Kills" };
const payload = (view) => ({
  ...view,
  fetchedAt: "2026-12-02T12:02:00.000Z",
  cache: { stale: false },
  source: `https://api.fieldkit.org/stations/${view.stationId}`,
  projectUrl: "https://www.floodnet.nyc/",
  attribution: "FloodNet / NYC community sensors via FieldKit",
  principles: "CARE",
});
const usgs = {
  features: [
    {
      properties: {
        monitoring_location_id: "USGS-01376562",
        parameter_code: "62620",
        time: "2026-12-02T09:00:00Z",
        value: 2,
        unit_of_measure: "ft",
        approval_status: "Provisional",
        time_series_id: "tide-1",
      },
    },
  ],
  fetchedAt: "2026-12-02T12:02:00.000Z",
  cache: { stale: false },
};
const viewOf = (station, tail) =>
  assembleFieldKit(projectStation(station), projectTail(tail), projectStationIds(project174), NOW);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows FloodNet sensor 44 and USGS 62620 side by side with their own units and times", async () => {
  const fetcher = vi.fn(async (url) =>
    Response.json(
      String(url).includes("/api/usgs-proxy") ? usgs : payload(viewOf(station332, tail332)),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  const view = render(<FloodNet place={place} preset="nyc" lang="en" title="Floods (FloodNet)" />);
  await waitFor(() => expect(view.getByTestId("usgs-62620")).toBeTruthy());
  expect(view.getByTestId("floodnet-value").textContent).toContain("unit not given by the source");
  expect(view.getByTestId("floodnet-value").textContent).toContain("0");
  expect(view.getByTestId("floodnet-series").textContent).toContain("2026-12-02T12:00:00.000Z");
  expect(view.getByTestId("floodnet-series").textContent).not.toContain("NAVD88");
  const tide = view.getByTestId("usgs-62620");
  expect(tide.textContent).toContain("0.6096 m");
  expect(tide.textContent).toContain("2 ft");
  expect(tide.textContent).toContain("NAVD88");
  expect(tide.textContent).toContain("2026-12-02T09:00:00.000Z");
  expect(view.getByTestId("floodnet-credit").textContent).toContain(
    "FloodNet / NYC community sensors",
  );
  expect(view.getByTestId("floodnet-care").textContent).toContain("CARE");
  expect(fetcher.mock.calls.every(([url]) => String(url).startsWith("/api/"))).toBe(true);
  expect(
    fetcher.mock.calls.some(
      ([url]) =>
        String(url).includes("monitoring_location_id=USGS-01376562") &&
        String(url).includes("parameter_code=62620"),
    ),
  ).toBe(true);
  cleanup();
  const french = render(
    <FloodNet place={place} preset="nyc" lang="fr" title="Inondations (FloodNet)" />,
  );
  await waitFor(() =>
    expect(french.getByTestId("floodnet-value").textContent).toContain(
      "unité non fournie par la source",
    ),
  );
});

it("does not query USGS when the station has no confirming tidal metadata", async () => {
  const station = structuredClone(station332);
  station.attributes.attributes = station.attributes.attributes.filter(
    (attribute) => attribute.name !== "Tidal Data Source",
  );
  const fetcher = vi.fn(async () => Response.json(payload(viewOf(station, tail332))));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<FloodNet place={place} preset="nyc" lang="en" title="Floods (FloodNet)" />);
  await waitFor(() =>
    expect(view.getByTestId("usgs-series").textContent).toContain("No tide-gauge link"),
  );
  expect(
    fetcher.mock.calls.map(([url]) => String(url)).some((url) => url.includes("/api/usgs-proxy")),
  ).toBe(false);
  expect(view.getByTestId("floodnet-value").textContent).toContain("unit not given by the source");
});

it("badges an inactive station with its last measurement date in English and French", async () => {
  const body = payload(viewOf(station331, { data: [] }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => Response.json(String(url).includes("/api/usgs-proxy") ? usgs : body)),
  );
  const english = render(
    <FloodNet place={place} preset="nyc" lang="en" title="Floods (FloodNet)" />,
  );
  await waitFor(() =>
    expect(english.getByTestId("floodnet-activity").textContent).toBe(
      "last measurement: 2023-06-01",
    ),
  );
  expect(english.getByTestId("floodnet-activity").dataset.activity).toBe("inactive");
  cleanup();
  const french = render(
    <FloodNet place={place} preset="nyc" lang="fr" title="Inondations (FloodNet)" />,
  );
  await waitFor(() =>
    expect(french.getByTestId("floodnet-activity").textContent).toBe(
      "dernière mesure : 2023-06-01",
    ),
  );
  expect(french.getByText("Inondations (FloodNet)")).toBeTruthy();
  expect(french.getByTestId("floodnet-credit").textContent).toContain("capteurs communautaires");
});

it("treats Albany as outside FloodNet coverage immediately", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const albany = { lat: 42.65, lon: -73.75, name: "Albany" };
  const english = render(
    <FloodNet place={albany} preset="nyc" lang="en" title="Floods (FloodNet)" />,
  );
  expect(english.getByTestId("place-section-floods").dataset.state).toBe("no-data");
  expect(english.getByText(/outside that coverage/)).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  cleanup();
  const french = render(
    <FloodNet place={albany} preset="nyc" lang="fr" title="Inondations (FloodNet)" />,
  );
  expect(french.getByTestId("place-section-floods").dataset.state).toBe("no-data");
  expect(french.getByText(/en dehors de cette couverture/)).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
});

it("stays quiet outside New York and does not call a partner", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const view = render(
    <FloodNet
      place={{ lat: 18.46, lon: -66.1, name: "San Juan" }}
      preset="pr-usvi"
      lang="en"
      title="Floods (FloodNet)"
    />,
  );
  expect(view.getByTestId("place-section-floods").dataset.state).toBe("no-data");
  expect(view.getByText(/outside that coverage/)).toBeTruthy();
  expect(view.getByTestId("floodnet-care").textContent).toContain("CARE");
  await waitFor(() => expect(fetcher).not.toHaveBeenCalled());
});
