import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import CapitaineriesPanel from "../CapitaineriesPanel";
import MarinasPanel from "../MarinasPanel";
import SettingsPanel from "../SettingsPanel";
import { dedupeNamedMarinas } from "../marinasShared";
import { makeT } from "../../i18n";
import { viewContains } from "../../lib/mapView";

vi.mock("../../api", () => ({ default: { get: vi.fn() }, verifyZonePoe: vi.fn() }));
afterEach(cleanup);

const en = makeT("en");
const fr = makeT("fr");
const text = (id) => screen.getByTestId(id).textContent;

const marina = (id, lon, lat, props = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, osm_id: id, name: "", has_google_place: false, ...props },
});
// 1e-5° of latitude is ~1.11 m.
const M = 1 / 111_195;

describe("Marina dedupe never merges on position alone", () => {
  it("keeps two unnamed nodes 5 m and 80 m apart", () => {
    const a = marina("node/11060178469", -1.2, 46.15);
    const b = marina("node/11060178479", -1.2, 46.15 + 5 * M);
    const c = marina("node/11060178480", -1.2, 46.15 + 80 * M);
    expect(dedupeNamedMarinas([a, b, c])).toEqual([a, b, c]);
  });

  it("keeps the richest of a named pair within 500 m, and keeps same-name pairs further apart", () => {
    const plain = marina("node/1", 3.5, 51.3, { name: "Jachthaven 't Sas" });
    const rich = marina("node/2", 3.5, 51.3 + 300 * M, {
      name: "  jachthaven ’t sas. ",
      has_google_place: true,
      website: "https://example.org",
    });
    const far = marina("node/3", 3.5, 51.3 + 900 * M, { name: "Jachthaven 't Sas" });
    const out = dedupeNamedMarinas([plain, rich, far]);
    expect(out).toEqual([rich, far]);
  });

  it("does not merge a named entry with an unnamed one at the same spot, nor different kinds", () => {
    const named = marina("node/1", 3.5, 51.3, { name: "Port X" });
    const unnamed = marina("node/2", 3.5, 51.3);
    const other = marina("node/3", 3.5, 51.3, { name: "Port X", kind: "anchorage" });
    expect(dedupeNamedMarinas([named, unnamed, other])).toHaveLength(3);
  });
});

describe("Marinas counts agree once duplicates are hidden", () => {
  // Three rows, one named duplicate pair: the list holds 2 marinas.
  const marinas = {
    type: "FeatureCollection",
    features: [
      marina("node/1", 3.5, 51.3, { name: "Port A" }),
      marina("node/2", 3.5, 51.3 + 100 * M, { name: "Port A", website: "https://a.example" }),
      marina("node/3", 4.5, 52.3, { name: "Port B" }),
    ],
  };
  function Controlled({ t = en, lang = "en" }) {
    const [query, setQuery] = useState("");
    return <MarinasPanel t={t} lang={lang} marinas={marinas} query={query} onQuery={setQuery} />;
  }

  it("header, search and subset all count the deduped list, and say how many were hidden", () => {
    render(<Controlled />);
    expect(text("marinas-count")).toBe("2 marinas");
    expect(within(screen.getByTestId("marinas-list")).getAllByRole("button")).toHaveLength(2);
    expect(text("marinas-subset")).toMatch(/\b2\b.*\b2\b.*\b2 in preset/);
    expect(text("marinas-duplicates-hidden")).toBe(
      "1 duplicate entry hidden from this list (same name within 500 m)",
    );
    fireEvent.change(screen.getByTestId("marinas-search-input"), { target: { value: "port a" } });
    expect(text("marinas-count")).toBe("1 of 2 marinas");
  });

  it("says it in French too", () => {
    render(<Controlled t={fr} lang="fr" />);
    expect(text("marinas-duplicates-hidden")).toBe(
      "1 doublon masqué dans cette liste (même nom à moins de 500 m)",
    );
  });

  it("keeps the source total only when the source sent part of the list", () => {
    render(
      <MarinasPanel
        t={en}
        lang="en"
        marinas={{
          ...marinas,
          snapshot: {
            generatedAt: "2026-12-04T10:00:00Z",
            version: "places-v1",
            storageScope: "cloud",
            returned: 3,
            total: 500,
            truncated: true,
          },
        }}
      />,
    );
    expect(text("marinas-count")).toBe("500 marinas");
    expect(screen.getByText("Loaded 3 of 500")).toBeInTheDocument();
    expect(text("marinas-duplicates-hidden")).toMatch(/^1 duplicate entry hidden/);
  });
});

const office = (id, lon, lat, props = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, osm_id: id, kind: "capitainerie", source: "osm", ...props },
});

describe("Offices rows", () => {
  it("labels a rounded position as approximate and never shows a raw OSM id", () => {
    const capitaineries = {
      type: "FeatureCollection",
      features: [
        office("way/123", -1.1672, 46.1443),
        office("node/456", -4.49, 48.38, { "addr:city": "Brest", "addr:country": "FR" }),
      ],
    };
    const { unmount } = render(
      <CapitaineriesPanel t={en} lang="en" capitaineries={capitaineries} />,
    );
    const list = screen.getByTestId("capitaineries-list");
    expect(list).toHaveTextContent("Approx. position 46.144° N, 1.167° W");
    expect(list).toHaveTextContent("Brest, FR");
    expect(list.textContent).not.toMatch(/way\/|node\//);
    unmount();

    render(<CapitaineriesPanel t={fr} lang="fr" capitaineries={capitaineries} />);
    expect(screen.getByTestId("capitaineries-list")).toHaveTextContent(
      "Position approx. 46,144° N, 1,167° O",
    );
  });

  it("puts offices inside the visible map bounds first once zoomed in to 7+", () => {
    const capitaineries = {
      type: "FeatureCollection",
      features: [
        office("a", -70, 40, { name: "Alpha Office" }),
        office("b", -1.17, 46.15, { name: "Bravo Office" }),
      ],
    };
    const names = () =>
      within(screen.getByTestId("capitaineries-list"))
        .getAllByRole("button")
        .map((b) => b.textContent);
    const la = { west: -1.6, south: 45.9, east: -0.7, north: 46.4 };
    const { rerender } = render(
      <CapitaineriesPanel t={en} lang="en" capitaineries={capitaineries} />,
    );
    expect(names()[0]).toMatch(/Alpha/);
    rerender(
      <CapitaineriesPanel
        t={en}
        lang="en"
        capitaineries={capitaineries}
        mapView={{ ...la, zoom: 9 }}
      />,
    );
    expect(names()[0]).toMatch(/Bravo/);
    // Zoomed out: the usual order.
    rerender(
      <CapitaineriesPanel
        t={en}
        lang="en"
        capitaineries={capitaineries}
        mapView={{ ...la, zoom: 5 }}
      />,
    );
    expect(names()[0]).toMatch(/Alpha/);
  });

  it("tests real bounds, including a view across the antimeridian", () => {
    const view = { west: 170, south: -20, east: 190, north: -10, zoom: 8 };
    expect(viewContains(view, -15, 175)).toBe(true);
    expect(viewContains(view, -15, -175)).toBe(true);
    expect(viewContains(view, -15, 160)).toBe(false);
    expect(viewContains(view, -25, 175)).toBe(false);
  });
});

describe("Map layers panel: Escape", () => {
  function Harness({ onClose, extra = null }) {
    return (
      <div>
        <input data-testid="outside-input" type="text" />
        {extra}
        <SettingsPanel
          t={en}
          lang="en"
          onClose={onClose}
          scienceWms={{}}
          safetyM={10}
          overlayOn={false}
        />
      </div>
    );
  }

  it("closes on Escape from the panel or the page", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.keyDown(screen.getByTestId("overlay-bi-toggle"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("does nothing while the visitor types in a field", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const input = screen.getByTestId("outside-input");
    input.focus();
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(screen.getByTestId("safety-isobath"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves Escape to the not-for-navigation gate, or a menu, open above it", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Harness
        onClose={onClose}
        extra={
          <div role="dialog" aria-modal="true" data-testid="gate">
            <button type="button">I understand</button>
          </div>
        }
      />,
    );
    fireEvent.keyDown(screen.getByText("I understand"), { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    rerender(<Harness onClose={onClose} extra={<div role="menu" />} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores an Escape another handler already used", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();
  });
});
