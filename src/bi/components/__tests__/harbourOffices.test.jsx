import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import CapitaineriesPanel from "../CapitaineriesPanel";
import PlaceCard from "../PlaceShell";
import useCapitaineriesLayer from "../map/useCapitaineriesLayer";
import { makeT } from "../../i18n";
import { toBridgedOffice } from "@/lib/bi-bridges";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../api", () => ({
  default: { get: (...args) => apiGet(...args) },
  verifyZonePoe: vi.fn(),
}));

const feature = (id, props = {}, lon = -75.2, lat = 45.1) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, osm_id: `node/${id}`, kind: "capitainerie", source: "osm", ...props },
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  apiGet.mockReset();
  localStorage.clear();
});

describe("Offices panel order", () => {
  it("shows named offices, then offices with a contact, before the 250 cap", () => {
    // The live order: 300 unnamed first, then an unnamed office with a phone, then the named ones.
    const features = [
      ...Array.from({ length: 300 }, (_, i) => feature(`u${i}`)),
      feature("phone", { telephone: "+1-613-273-8621" }),
      feature("phone-vhf", { telephone: "+33 2 97", canal_vhf: "9" }),
      feature("zeta", { name: "Zeta Port Office" }),
      feature("ancienne", { name: "Ancienne Capitainerie" }),
    ];
    render(
      <CapitaineriesPanel
        t={makeT("en")}
        lang="en"
        capitaineries={{ type: "FeatureCollection", features }}
      />,
    );
    const rows = within(screen.getByTestId("capitaineries-list")).getAllByRole("button");
    expect(rows).toHaveLength(250);
    expect(rows.slice(0, 4).map((r) => r.dataset.testid)).toEqual([
      "capitainerie-row-ancienne",
      "capitainerie-row-zeta",
      "capitainerie-row-phone",
      "capitainerie-row-phone-vhf",
    ]);
    expect(rows[2].textContent).toContain("+1-613-273-8621");
    expect(rows[3].textContent).toContain("+33 2 97 · VHF 9");
  });
});

describe("Offices map bubble", () => {
  function popupHtml(props, lang = "en") {
    let markers = [];
    const cluster = {
      clearLayers: () => {},
      addLayers: (ms) => {
        markers = ms;
      },
    };
    function Harness() {
      useCapitaineriesLayer({
        mapObj: { current: { getZoom: () => 6 } },
        clusterRef: { current: cluster },
        markersById: { current: new Map() },
        capitaineries: { type: "FeatureCollection", features: [feature("o1", props)] },
        tRef: { current: makeT(lang) },
      });
      return null;
    }
    render(<Harness />);
    const content = markers[0].getPopup().getContent();
    return typeof content === "function" ? content(markers[0]) : content;
  }

  it("shows the office phone and VHF channel, and the unnamed text for a blank name", () => {
    const html = popupHtml({ name: "   ", telephone: "+33 2 97 00 00 00", canal_vhf: "9" });
    expect(html).toContain("Harbour office (unnamed)");
    expect(html).toContain('href="tel:+33 2 97 00 00 00"');
    expect(html).toContain("VHF");
    expect(html).toContain(" 9</span>");
  });
});

describe("Office place card", () => {
  function renderCard(office, lang) {
    apiGet.mockImplementation(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 502 })),
    );
    const place = toBridgedOffice(
      office,
      { id: office.id, lat: 45.1, lon: -75.2 },
      makeT(lang)("capitaineriesUnnamed"),
    );
    return render(
      <PlaceCard
        place={place}
        placeProps={office}
        preset="world"
        lang={lang}
        t={makeT(lang)}
        onClose={() => undefined}
        month={1}
        onMonth={() => undefined}
      />,
    );
  }

  it("says Harbour office, not Marina, and uses the bubble's unnamed text (EN)", () => {
    const view = renderCard({ id: "o1", telephone: "+1-613-273-8621" }, "en");
    const header = view.getByTestId("place-card").querySelector("header");
    expect(header.textContent).toContain("Harbour office · ");
    expect(header.textContent).not.toContain("Marina");
    expect(header.querySelector("h2").textContent).toBe("Harbour office (unnamed)");
    expect(view.getByTestId("place-card").getAttribute("aria-label")).toBe(
      "Harbour office (unnamed)",
    );
    expect(header.textContent).not.toContain("Harbormaster");
  });

  it("says Capitainerie in French and keeps a real name", () => {
    const view = renderCard({ id: "o2" }, "fr");
    const header = view.getByTestId("place-card").querySelector("header");
    expect(header.textContent).toContain("Capitainerie · ");
    expect(header.querySelector("h2").textContent).toBe("Capitainerie (sans nom)");
    cleanup();
    const named = renderCard({ id: "o3", name: "Ancienne Capitainerie" }, "fr");
    expect(named.getByTestId("place-card").querySelector("header h2").textContent).toBe(
      "Ancienne Capitainerie",
    );
  });
});
