// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Header from "../Header";
import SciencePanel from "../SciencePanel";
import { DEFAULT_SCIENCE_WMS } from "../mapLayersShared";
import CaptainView from "../ops/CaptainView";

vi.mock("@/components/SiteMenu", () => ({ SiteMenu: () => null }));

const labels = {
  modeProjects: "Projects",
  modeMarinas: "Marinas",
  modeCapitaineries: "Harbormaster offices",
  modeFormalities: "Ports of entry",
  modeAmp: "Marine protected areas",
  modeScience: "Science",
  modeClimatologyFull: "Marine climatology",
};
const t = (key) => labels[key] ?? key;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BI coastal card bridges", () => {
  it("renders an icon and a desktop label for each of the seven modes", () => {
    const props = { lang: "en", t, view: "map", basemap: "light", setMode: vi.fn() };
    const { rerender } = render(<Header {...props} mode="marinas" />);
    for (const label of Object.values(labels)) {
      const tab = within(screen.getByTestId("mode-switch")).getByRole("button", { name: label });
      expect(tab.querySelector("svg")).not.toBeNull();
      expect(
        within(tab)
          .getByText(label)
          .classList.contains(label === "Marinas" ? "inline" : "lg:inline"),
      ).toBe(true);
    }
    rerender(<Header {...props} mode="science" />);
    expect(screen.getByText("Marinas").classList.contains("lg:inline")).toBe(true);
  });

  it("opens a coastal card using the science item's real coordinates", () => {
    const onOpenPlaceAt = vi.fn();
    render(
      <SciencePanel
        t={t}
        lang="en"
        onOpenPlaceAt={onOpenPlaceAt}
        science={{
          features: [
            {
              geometry: { type: "Point", coordinates: [-66.1, 18.5] },
              properties: {
                id: "wmo-6903024",
                name: "Argo 6903024",
                source: "argo",
                kind: "argo_float",
              },
            },
            { geometry: null, properties: { id: "missing", name: "Missing coordinates" } },
          ],
        }}
      />,
    );
    expect(screen.getByTestId("science-filter-all").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Open coastal card here" }));
    expect(onOpenPlaceAt).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "science:wmo-6903024",
        bridgeKind: "science",
        type: "port",
        lat: 18.5,
        lon: -66.1,
      }),
    );
  });

  it("uses the map's EMODnet state keys for all three quick toggles", () => {
    const onToggleWms = vi.fn();
    render(<SciencePanel t={t} scienceWms={DEFAULT_SCIENCE_WMS} onToggleWms={onToggleWms} />);
    for (const label of ["Bathymetry", "Seabed", "Subsea cables"]) {
      const button = screen.getByRole("button", { name: label });
      fireEvent.click(button);
      const [key, enabled] = onToggleWms.mock.lastCall;
      expect(Object.keys(DEFAULT_SCIENCE_WMS)).toContain(key);
      expect(enabled).toBe(!DEFAULT_SCIENCE_WMS[key]);
    }
    expect(new Set(onToggleWms.mock.calls.map(([key]) => key)).size).toBe(3);
  });

  it("shows the nearest harbormaster's published VHF, phone, and source", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    render(
      <CaptainView
        place={{
          lat: 18.4598,
          lon: -66.0876,
          capitaineries: [
            { lat: 18.46, lon: -66.25, name: "Far Port Control" },
            {
              lat: 18.4632,
              lon: -66.0912,
              name: "San Juan Harbormaster",
              vhf: "16",
              phone: "+1-787-729-6800",
              source: "NOAA",
            },
          ],
        }}
      />,
    );
    const card = within(screen.getByTestId("captain-harbormaster"));
    expect(card.getByRole("heading", { name: "Nearby harbour office (≤ 5 km)" })).toBeTruthy();
    expect(card.getByText(/San Juan Harbormaster · 0\.54 km/)).toBeTruthy();
    expect(card.getByText("VHF").nextElementSibling.textContent).toBe("16");
    expect(card.getByText("Phone").nextElementSibling.textContent).toBe("+1-787-729-6800");
    expect(card.getByText("Source").nextElementSibling.textContent).toBe("NOAA");
  });
});
