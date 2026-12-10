import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import MarinasPanel from "../MarinasPanel";
import { byNamedFirst, marinaRowTitle } from "../marinasShared";
import { DEFAULT_CLIMO_FILTERS, readInitialClimoFilters } from "../../lib/climoDefaults";
import { selectMarinas } from "@/lib/marina-snapshot";
import { SiteFooter } from "@/components/SiteMenu";

const t = makeT("en");
const marina = (id, name, osm) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-64.62, 18.42] },
  properties: { id, name, osm_id: osm },
});
const memStore = (bag = {}) => ({
  getItem: (k) => (k in bag ? bag[k] : null),
  setItem: (k, v) => {
    bag[k] = String(v);
  },
});

describe("Marinas list", () => {
  it("puts named marinas first, A to Z, and unnamed entries after them", () => {
    const list = [
      marina("a", "", "node/1"),
      marina("b", "Soper's Hole", "node/2"),
      marina("c", null, "node/3"),
      marina("d", "Nanny Cay", "node/4"),
    ];
    expect([...list].sort(byNamedFirst).map((f) => f.properties.id)).toEqual(["d", "b", "a", "c"]);
  });

  it("labels a descriptive OpenStreetMap name and keeps an unnamed marina unnamed", () => {
    const marinas = {
      type: "FeatureCollection",
      features: [
        marina("m-name", "Nanny Cay", "node/3"),
        marina("m-label", "Aire de carénage", "node/10259014381"),
        marina("m-empty", "", "node/9"),
      ],
    };
    const { unmount } = render(<MarinasPanel t={t} marinas={marinas} />);
    expect(screen.getByTestId("marina-row-m-name").textContent).toContain("Nanny Cay");
    expect(screen.getByTestId("marina-row-m-label").textContent).toContain("Other mooring point");
    expect(screen.getByTestId("marina-row-m-label").textContent).not.toContain("Aire de carénage");
    expect(screen.getByTestId("marina-row-m-empty").textContent).toContain("Marina (unnamed)");
    expect(marinaRowTitle(marinas.features[1], makeT("fr"))).toBe("Autre point de mouillage");
    unmount();
  });

  it("shows coordinates, and the OpenStreetMap id only when there is no name", () => {
    const marinas = {
      type: "FeatureCollection",
      features: [marina("m1", "Nanny Cay", "node/1"), marina("m2", "", "node/10800768611")],
    };
    render(<MarinasPanel t={t} marinas={marinas} />);
    const named = screen.getByTestId("marina-row-m1");
    expect(named.textContent).toContain("18.420, -64.620");
    expect(named.textContent).not.toContain("node/1");
    expect(screen.getByTestId("marina-row-m2").textContent).toContain(
      "18.420, -64.620 · node/10800768611",
    );
  });

  it("the server slice leads with named marinas before the 250 cap", () => {
    const many = Array.from({ length: 300 }, (_, i) => marina(`u${i}`, "", `node/${i}`));
    const named = [marina("n1", "Zulu Marina", "node/a"), marina("n2", "Alpha Marina", "node/b")];
    const out = selectMarinas([...many, ...named], new URLSearchParams());
    expect(out.features.slice(0, 2).map((f) => f.properties.id)).toEqual(["n2", "n1"]);
    expect(out.returned).toBe(250);
    expect(out.matched).toBe(302);
  });
});

describe("Climatology layers on first open", () => {
  it("start with wind only", () => {
    expect(readInitialClimoFilters("", memStore())).toEqual({
      wind: true,
      wave: false,
      current: false,
      cyclones: false,
    });
    expect(DEFAULT_CLIMO_FILTERS.cyclones).toBe(false);
  });
  it("keep a visitor's saved choice", () => {
    const store = memStore({ "bi.climoFilters.v2": JSON.stringify({ cyclones: true }) });
    expect(readInitialClimoFilters("", store)).toEqual({
      wind: true,
      wave: false,
      current: false,
      cyclones: true,
    });
  });
  it("follow a ?climo= link exactly", () => {
    expect(readInitialClimoFilters("?climo=wave,cyclones", memStore())).toEqual({
      wind: false,
      wave: true,
      current: false,
      cyclones: true,
    });
  });
  it("survive storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(readInitialClimoFilters("", broken)).toEqual({ ...DEFAULT_CLIMO_FILTERS });
  });
});

describe("French copy", () => {
  it("translates the footer line", () => {
    const { rerender } = render(<SiteFooter lang="fr" />);
    expect(screen.getByTestId("site-footer").textContent).toContain(
      "Ne pas utiliser pour la navigation.",
    );
    rerender(<SiteFooter lang="en" />);
    expect(screen.getByTestId("site-footer").textContent).toContain("Not for navigation.");
  });
  it("no longer says 'snapshot on disk' or 'snapshot sur disque'", () => {
    expect(makeT("en")("climoSnapshotOn")).toBe("stored snapshot");
    expect(makeT("fr")("climoSnapshotOn")).toBe("instantané enregistré");
    expect(makeT("en")("climoSnapshotOff")).not.toMatch(/Mac/);
    expect(makeT("fr")("climoSnapshotOff")).toBe("instantané manquant");
  });
  it("explains the depth gap outside Europe in plain words", () => {
    expect(makeT("en")("marinasDepthOutside")).toMatch(/European waters only/);
    expect(makeT("fr")("marinasDepthOutside")).toMatch(/eaux européennes/);
  });
});
