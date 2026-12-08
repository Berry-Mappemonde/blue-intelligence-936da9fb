import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import PlaceCard from "../PlaceShell";
import { makeT } from "../../i18n";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const place = {
  id: "sju",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.1057, 18.4655, -66.1057, 18.4655],
  selectionSource: "map",
};

function climate() {
  return {
    kind: "climatology",
    coordinates: { latitude: place.lat, longitude: place.lon, cell_selection: "sea" },
    relay: { requested: { lat: place.lat, lon: place.lon }, sampled: { lat: 18.5, lon: -66.0 } },
    wind_atlas: null,
    wave: null,
    current: null,
    cyclone: { tracks_in_month: null },
    provenance: { wind: "Copernicus Marine" },
    products: {},
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiGet.mockReset();
  localStorage.clear();
});

describe("lazy CompoundFlood and CaptainView", () => {
  it("keeps both panels on the StormSurge lazy boundary and renders them when opened", async () => {
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain(
      'const CompoundFlood = lazy(() => import("./landfall/CompoundFlood"));',
    );
    expect(shell).toContain('const CaptainView = lazy(() => import("./ops/CaptainView"));');
    expect(shell).not.toMatch(/import CompoundFlood from/);
    expect(shell).not.toMatch(/import CaptainView from/);
    expect(shell).toContain('testId="accordion-m1"');
    expect(shell).toContain("place-view-${v.id}");

    apiGet.mockImplementation(async (path) => {
      if (String(path).includes("depth")) return { data: { depth_m: 18.2, on_land: false } };
      if (String(path).includes("climatology")) return { data: climate() };
      throw new Error(`unexpected api ${path}`);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "UPSTREAM_OUTAGE" } }), {
            status: 502,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    const view = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="en"
        t={makeT("en")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );

    expect(view.queryByTestId("place-section-m1")).toBeNull();
    expect(view.queryByTestId("captain-view")).toBeNull();
    expect(view.getByTestId("accordion-m1")).toBeTruthy();
    expect(view.getByTestId("place-view-captain")).toBeTruthy();

    fireEvent.click(view.getByTestId("accordion-m1").querySelector("button"));
    await waitFor(() => expect(view.getByTestId("place-section-m1")).toBeTruthy());
    expect(view.getByTestId("m1-not-for-nav").textContent).toContain("Not for navigation");

    fireEvent.click(view.getByTestId("place-view-captain"));
    await waitFor(() => expect(view.getByTestId("captain-view")).toBeTruthy());
    expect(view.getByTestId("ops-not-for-navigation").textContent).toContain("Not for navigation");
    expect(view.getByTestId("captain-demo-label").textContent).toContain(
      "Demo user input — Leopard 46",
    );
    expect(view.queryByTestId("place-section-m1")).toBeNull();

    cleanup();
    const french = render(
      <PlaceCard
        place={place}
        preset="pr-usvi"
        lang="fr"
        t={makeT("fr")}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
    fireEvent.click(french.getByTestId("accordion-m1").querySelector("button"));
    await waitFor(() =>
      expect(french.getByTestId("m1-not-for-nav").textContent).toContain(
        "Ne pas utiliser pour la navigation",
      ),
    );
    fireEvent.click(french.getByTestId("place-view-captain"));
    await waitFor(() => expect(french.getByTestId("captain-view")).toBeTruthy());
    expect(french.getByTestId("ops-not-for-navigation").textContent).toContain(
      "Ne pas utiliser pour la navigation",
    );
    expect(french.getByTestId("captain-demo-label").textContent).toContain(
      "Entrée utilisateur de démo — Leopard 46",
    );
  });
});
