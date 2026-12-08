import { afterEach, it, expect, vi } from "vitest";
import { render, waitFor, cleanup, fireEvent } from "@testing-library/react";
import UsgsWater from "../UsgsWater";
import nyWater from "@/lib/fixtures/usgs-ny-latest-continuous.json";
import nySites from "@/lib/fixtures/usgs-ny-monitoring-locations.json";
import prWater from "@/lib/fixtures/usgs-pr-latest-continuous.json";
import prSites from "@/lib/fixtures/usgs-pr-monitoring-locations.json";
import { createUsgsProxy } from "@/lib/usgs-proxy.server";
import { createMemoryRelayStore } from "@/lib/relay-store";
const place = { lat: 40.544, lon: -74.133 };
const sites = {
  features: [
    {
      id: "USGS-01376562",
      properties: {
        id: "USGS-01376562",
        monitoring_location_name: "GREAT KILLS HARBOR AT GREAT KILLS NY",
        site_type_code: "ES",
      },
      geometry: { coordinates: [-74.129888, 40.538888] },
    },
  ],
  cache: { stale: false },
};
const water = {
  features: [
    {
      properties: {
        monitoring_location_id: "USGS-01376562",
        parameter_code: "62620",
        time: "2020-01-01T00:00:00Z",
        value: 1,
        unit_of_measure: "ft",
        approval_status: "Approved",
      },
    },
  ],
  fetchedAt: "2026-12-02T10:00:00Z",
  cache: { stale: false },
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("metadata renders independently while observations are pending", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      String(url).includes("monitoring-locations") ? Response.json(sites) : new Promise(() => {}),
    ),
  );
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() => expect(view.container.querySelectorAll("a").length).toBe(1));
  expect(view.getByTestId("place-section-water").dataset.state).toBe("loading");
});
it("null observation remains no-data instead of a zero measurement", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      Response.json(
        String(url).includes("monitoring-locations")
          ? sites
          : {
              ...water,
              features: water.features.map((f) => ({
                ...f,
                properties: { ...f.properties, value: null },
              })),
            },
      ),
    ),
  );
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() =>
    expect(view.getByTestId("place-section-water").dataset.state).toBe("no-data"),
  );
});
it("stale-cache response is distinct from ordinary success", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      Response.json(
        String(url).includes("monitoring-locations")
          ? sites
          : { ...water, cache: { stale: true }, warning: { code: "UPSTREAM_OUTAGE" } },
      ),
    ),
  );
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() => expect(view.getByTestId("place-section-water").dataset.state).toBe("stale"));
});
it("429 stays an error and retry can recover without replacing the card", async () => {
  let failure = true;
  const fetcher = vi.fn(async (url) =>
    String(url).includes("monitoring-locations")
      ? Response.json(sites)
      : failure
        ? Response.json({ error: { code: "RATE_LIMIT" } }, { status: 429 })
        : Response.json(water),
  );
  vi.stubGlobal("fetch", fetcher);
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() => expect(view.getByTestId("place-section-water").dataset.state).toBe("error"));
  failure = false;
  fireEvent.click(view.getByRole("button"));
  await waitFor(() => expect(view.getByTestId("place-section-water").dataset.state).toBe("ok"));
  expect(fetcher).toHaveBeenCalledTimes(4);
});
function recordedRelay(metadata, observations) {
  const proxy = createUsgsProxy(
    createMemoryRelayStore(),
    async (url) =>
      Response.json(String(url).includes("monitoring-locations") ? metadata : observations),
    () => Date.parse("2026-12-02T10:24:32Z"),
  );
  vi.stubGlobal("fetch", (url) => proxy(new Request(`https://app.test${url}`)));
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-02T10:24:32Z"));
}
it("both unmodified Great Kills responses select 01376562 with null EQUIP and show real neighbouring measurements", async () => {
  recordedRelay(nySites.response, nyWater.response);
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() => expect(view.getByTestId("place-section-water").dataset.state).toBe("ok"));
  const tide = view.getByTestId("water-site-USGS-01376562");
  expect(tide.textContent).toContain("62620");
  expect(tide.textContent).toContain("No data");
  expect(tide.textContent).toContain("EQUIP");
  expect(tide.textContent).toContain("Provisional");
  expect(tide.textContent).toContain("2026-12-02T10:00:00.000Z");
  expect(tide.querySelector("[data-freshness]").dataset.freshness).toBe("fresh");
  expect(view.getByTestId("water-site-USGS-01376534").textContent).toContain("0.310896 m");
  expect(view.getByTestId("water-site-USGS-01376558").textContent).toContain("0.256032 m");
  expect(view.getByTestId("water-site-USGS-01407081").textContent).toContain("8.9 degC");
});
it("a separately labelled synthetic numeric 62620 converts feet to metres without changing recorded fixtures", async () => {
  const synthetic = {
    ...nyWater.response,
    features: nyWater.response.features.map((f) =>
      f.properties.monitoring_location_id === "USGS-01376562"
        ? { ...f, properties: { ...f.properties, value: "2", qualifier: null } }
        : f,
    ),
  };
  recordedRelay(nySites.response, synthetic);
  const view = render(<UsgsWater place={place} lang="en" />);
  await waitFor(() =>
    expect(view.getByTestId("water-site-USGS-01376562").textContent).toContain("0.6096 m"),
  );
  expect(
    view.getByTestId("water-site-USGS-01376562").querySelector('[title="2 ft"]'),
  ).not.toBeNull();
});
it("recorded San Juan measurements remain visible despite silent closer estuaries", async () => {
  recordedRelay(prSites.response, prWater.response);
  const view = render(<UsgsWater place={{ lat: 18.458, lon: -66.095 }} lang="en" />);
  await waitFor(() => expect(view.getByTestId("place-section-water").dataset.state).toBe("ok"));
  expect(view.getByTestId("place-section-water").textContent).toContain("00065");
  expect(view.container.querySelectorAll('[data-freshness="fresh"]').length).toBeGreaterThan(0);
});
