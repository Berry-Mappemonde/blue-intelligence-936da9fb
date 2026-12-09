import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import Header from "../Header";
import BasemapMenu from "../BasemapMenu";
import ClearanceSection from "../ClearanceSection";
import { entrySources, formatCheckedDate, portSources, titleOf } from "../clearanceShared";
import { hostOf } from "../hostOf";
import { PortPlaceList, PresetBar } from "../PlaceShell";
import { isUnnamed } from "../placeShellShared";
import { expeditionStops } from "../../lib/expeditionRoute";
import { OPS_VIEWS, VISIBLE_OPS_VIEWS } from "../../registry/opsViews";
import { checkPmtilesArchive, looksLikePmtiles } from "../map/overlaySpec";
import { formatUtc } from "../../lib/formatUtc";
import api from "../../api";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.mocked(api.get).mockReset();
});

const en = makeT("en");
const bytes = (s) => new TextEncoder().encode(s);

describe("weekly overlay archive check", () => {
  it("accepts a PMTiles header and rejects an HTML page", () => {
    expect(looksLikePmtiles(bytes("PMTiles\x03"))).toBe(true);
    expect(looksLikePmtiles(bytes("<!doctype html>"))).toBe(false);
    expect(looksLikePmtiles(bytes("PMT"))).toBe(false);
    expect(looksLikePmtiles(null)).toBe(false);
  });
  it("keeps the overlay off when the archive URL serves the app shell", async () => {
    const html = vi
      .fn()
      .mockResolvedValue({ ok: true, arrayBuffer: async () => bytes("<!DOCTYPE").buffer });
    expect(await checkPmtilesArchive("https://x.test/a.pmtiles", html)).toBe(false);
    const real = vi
      .fn()
      .mockResolvedValue({ ok: true, arrayBuffer: async () => bytes("PMTiles").buffer });
    expect(await checkPmtilesArchive("https://x.test/b.pmtiles", real)).toBe(true);
    expect(real).toHaveBeenCalledWith("https://x.test/b.pmtiles", {
      headers: { Range: "bytes=0-6" },
    });
  });
  it("treats a failed or refused fetch as no overlay, and asks once per URL", async () => {
    const down = vi.fn().mockRejectedValue(new Error("offline"));
    expect(await checkPmtilesArchive("https://x.test/c.pmtiles", down)).toBe(false);
    const missing = vi.fn().mockResolvedValue({ ok: false });
    expect(await checkPmtilesArchive("https://x.test/d.pmtiles", missing)).toBe(false);
    await checkPmtilesArchive("https://x.test/d.pmtiles", missing);
    expect(missing).toHaveBeenCalledTimes(1);
    expect(await checkPmtilesArchive("https://x.test/e.pmtiles", null)).toBe(false);
  });
});

describe("place views", () => {
  it("shows Shore Watchroom and keeps Land Safety Watch registered but hidden", () => {
    const ids = VISIBLE_OPS_VIEWS.map((v) => v.id);
    expect(ids).toContain("shore");
    expect(ids).not.toContain("land-watch");
    expect(OPS_VIEWS.map((v) => v.id)).toEqual(expect.arrayContaining(["shore", "land-watch"]));
    expect(VISIBLE_OPS_VIEWS.find((v) => v.id === "science")?.labelEn).toBe("Overview");
  });
  it("names OSM places without a name by kind, not by their raw id", () => {
    expect(isUnnamed({ id: "way/123", name: "way/123" })).toBe(true);
    expect(isUnnamed({ id: "node/9", name: "Marina del Rey" })).toBe(false);
    expect(isUnnamed({ id: "42", name: "42" })).toBe(false);
  });
});

describe("tide times", () => {
  it("reads as a day and time in UTC", () => {
    expect(formatUtc("2026-12-04T02:56:00Z", "en")).toBe("Fri 4 Dec, 02:56 UTC");
    expect(formatUtc("2026-12-04T02:56:00Z", "fr")).toMatch(/^ven\. 4 déc\.,? 02:56 UTC$/);
  });
});

describe("Clearance section helpers", () => {
  it("keeps http(s) sources only, without duplicates", () => {
    const props = {
      source_urls: [
        "https://a.gov/x",
        { url: "https://a.gov/x" },
        "javascript:alert(1)",
        { url: "http://b.org/y", title: "B" },
        null,
      ],
    };
    expect(portSources(props)).toEqual([
      { url: "https://a.gov/x" },
      { url: "http://b.org/y", title: "B" },
    ]);
    expect(portSources({})).toEqual([]);
  });
  it("uses the zone's entry sources, falls back to its main link, and skips what the port already lists", () => {
    const fiche = {
      sources_td: [{ url: "https://gov.vg/entry" }, { url: "ftp://nope" }],
      url_td: { url: "https://gov.vg/main" },
    };
    expect(entrySources(fiche)).toEqual([{ url: "https://gov.vg/entry" }]);
    expect(entrySources({ sources_td: [], url_td: { url: "https://gov.vg/main" } })).toEqual([
      { url: "https://gov.vg/main" },
    ]);
    expect(entrySources(fiche, ["https://gov.vg/entry"])).toEqual([]);
    expect(entrySources(null)).toEqual([]);
  });
  it("titles a source from its host and a short page name when it has no title", () => {
    expect(titleOf({ url: "https://www.gov.vg/customs/entry-requirements.html" })).toBe(
      "gov.vg · entry requirements",
    );
    expect(titleOf({ url: "https://www.gov.vg/", title: "BVI Customs" })).toBe("BVI Customs");
    expect(titleOf({ url: "https://www.gov.vg/" })).toBe("gov.vg");
    expect(hostOf("https://www.gov.vg/a")).toBe("gov.vg");
  });
  it("dates the check, and stays quiet on a bad date", () => {
    expect(formatCheckedDate("2026-08-26T10:00:00Z", "en")).toBe("26 Aug 2026");
    expect(formatCheckedDate("nope", "en")).toBe(null);
  });
});

describe("Clearance section", () => {
  const port = {
    name: "Road Town",
    city: "Road Town, Tortola",
    zone_name: "British Virgin Islands",
    mrgid: 8433,
    extracted_at: "2026-08-26T10:00:00Z",
    source_urls: ["https://bvi.gov.vg/ports"],
  };

  it("shows where, when it was checked, the port's sources and the country's entry sources", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { iso2: "VG", sources_td: [{ url: "https://bvi.gov.vg/entry", title: "Entry rules" }] },
    });
    render(<ClearanceSection props={port} lang="en" />);
    expect(
      screen.getByText(/Official port of entry · Road Town, Tortola, British Virgin Islands/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("clearance-checked")).toHaveTextContent("Last checked 26 Aug 2026");
    expect(screen.getByTestId("clearance-port-sources").querySelector("a")).toHaveAttribute(
      "href",
      "https://bvi.gov.vg/ports",
    );
    await waitFor(() =>
      expect(screen.getByTestId("clearance-entry-sources")).toHaveTextContent("Entry rules"),
    );
    expect(api.get).toHaveBeenCalledWith(
      "/poe/zones/8433",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    for (const a of screen.getByTestId("place-clearance").querySelectorAll("a"))
      expect(a).toHaveAttribute("target", "_blank");
  });
  it("says so when no official source is recorded, and asks nothing without a zone id", () => {
    render(<ClearanceSection props={{ ...port, mrgid: null, source_urls: [] }} lang="fr" />);
    expect(screen.getByTestId("clearance-none")).toHaveTextContent("Aucune source officielle");
    expect(api.get).not.toHaveBeenCalled();
  });
  it("keeps the port's sources when the zone lookup fails", async () => {
    vi.mocked(api.get).mockRejectedValue(new Error("502"));
    render(<ClearanceSection props={port} lang="en" />);
    await waitFor(() => expect(screen.getByTestId("clearance-error")).toBeInTheDocument());
    expect(screen.queryByText("Loading entry requirements…")).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.getByTestId("clearance-port-sources")).toBeInTheDocument();
    expect(screen.queryByTestId("clearance-entry-sources")).toBeNull();
  });
  it("does not say 'no official source' above the country's official sources", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { iso2: "VG", sources_td: [{ url: "https://bvi.gov.vg/entry" }] },
    });
    render(<ClearanceSection props={{ ...port, source_urls: [] }} lang="en" />);
    expect(screen.queryByTestId("clearance-none")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("clearance-entry-sources")).toBeInTheDocument());
    expect(screen.queryByTestId("clearance-none")).toBeNull();
  });
});

describe("map style menu", () => {
  it("shows the current style and picks one by name", () => {
    const setBasemap = vi.fn();
    render(<BasemapMenu basemap="sea" setBasemap={setBasemap} t={en} iconProps={{ size: 14 }} />);
    const btn = screen.getByTestId("basemap-toggle-btn");
    expect(btn).toHaveAttribute("aria-label", expect.stringContaining("Nautical"));
    fireEvent.click(btn);
    expect(screen.getByTestId("basemap-option-sea")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByTestId("basemap-option-dark"));
    expect(setBasemap).toHaveBeenCalledWith("dark");
    expect(screen.queryByTestId("basemap-menu")).toBeNull();
  });
  it("closes on Escape", () => {
    render(<BasemapMenu basemap="light" setBasemap={() => {}} t={en} iconProps={{}} />);
    fireEvent.click(screen.getByTestId("basemap-toggle-btn"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("basemap-menu")).toBeNull();
  });
});

describe("header modes", () => {
  const props = {
    lang: "en",
    setLang: () => {},
    view: "map",
    setView: () => {},
    showSettings: false,
    setShowSettings: () => {},
    status: null,
    t: en,
    basemap: "light",
    setBasemap: () => {},
    setMode: () => {},
    mapRun: null,
    onSelectMapRun: () => {},
  };
  it("keeps Offices and Ports of entry available in the public map switch", () => {
    render(<Header {...props} mode="projects" />);
    expect(screen.getByTestId("mode-toggle-capitaineries")).toBeInTheDocument();
    expect(screen.getByTestId("mode-toggle-formalities")).toBeInTheDocument();
  });
  it.each([
    ["en", "Offices"],
    ["fr", "Capitaineries"],
  ])("shows all seven desktop modes in %s", (lang, offices) => {
    render(<Header {...props} lang={lang} t={makeT(lang)} mode="projects" />);
    const modes = within(screen.getByTestId("mode-switch"));
    expect(modes.getAllByRole("button").map((button) => button.dataset.testid)).toEqual([
      "mode-toggle-projects",
      "mode-toggle-marinas",
      "mode-toggle-capitaineries",
      "mode-toggle-formalities",
      "mode-toggle-amp",
      "mode-toggle-science",
      "mode-toggle-climatology",
    ]);
    expect(modes.getByRole("button", { name: offices })).toBeVisible();
  });
});

describe("preset bar", () => {
  const shell = (over = {}) => ({
    preset: "world",
    choosePreset: () => {},
    retry: () => {},
    placeError: null,
    snapshots: { port: {}, marina: {}, mpa: {} },
    states: { port: "ok", marina: "ok", mpa: "ok" },
    ...over,
  });
  it("shows World and the chronological route stops, including on the Marinas tab", () => {
    const route = JSON.parse(readFileSync("public/data/expedition-route.geojson", "utf8"));
    const stops = expeditionStops(route);
    const onStop = vi.fn();
    render(
      <PresetBar
        shell={shell({ stopId: "pointe-a-pitre" })}
        lang="en"
        stops={stops}
        onStop={onStop}
      />,
    );
    expect(
      screen
        .getAllByRole("button")
        .map((button) => button.textContent.trim())
        .filter(Boolean),
    ).toEqual([
      "World",
      "Saint-Maur",
      "La Rochelle",
      "Ajaccio",
      "Fort-de-France",
      "Pointe-à-Pitre",
      "Gustavia",
      "Marigot",
      "Cayenne",
      "Saint-Pierre",
      "Papeete",
      "Mata-Utu",
      "Nouméa",
      "Dzaoudzi",
      "Tromelin",
      "Saint-Gilles",
      "Europa",
    ]);
    expect(screen.getByRole("button", { name: "Pointe-à-Pitre" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "World" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Previous stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Next stop" }));
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Europa" }));
    expect(onStop).toHaveBeenCalledWith("europa");
    expect(screen.queryByTestId(/^snapshot-/)).toBeNull();
  });
  it("names World and the arrows in French", () => {
    render(
      <PresetBar
        shell={shell()}
        lang="fr"
        t={makeT("fr")}
        stops={[{ id: "europa", name: "Europa", fullName: "Europa" }]}
        onStop={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Monde" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Escale précédente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Escale suivante" })).toBeTruthy();
  });
  it("shows no place status or retry on tabs without places", () => {
    render(
      <PresetBar
        shell={shell({ states: { port: "error", marina: "ok", mpa: "ok" } })}
        lang="en"
        mode="projects"
      />,
    );
    expect(screen.queryByTestId(/^snapshot-/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("Ports of entry list", () => {
  it("marks the open port and gives each row its town and country", () => {
    const data = {
      features: [
        {
          type: "Feature",
          properties: {
            id: 1,
            name: "Road Town Jetty",
            city: "Road Town",
            zone_name: "British Virgin Islands",
          },
        },
        { type: "Feature", properties: { id: 2, name: "Road Bay" } },
      ],
    };
    render(
      <PortPlaceList
        data={data}
        status="ok"
        onSelect={() => {}}
        onRetry={() => {}}
        lang="en"
        selectedId={1}
      />,
    );
    const open = screen.getByRole("button", { name: /Road Town Jetty/ });
    expect(open).toHaveAttribute("aria-current", "true");
    expect(open).toHaveTextContent("Road Town, British Virgin Islands");
    expect(screen.getByRole("button", { name: "Road Bay" })).not.toHaveAttribute("aria-current");
  });
});

describe("one theme across tabs", () => {
  it("every tab uses the same accent and surfaces; only marker colours differ", () => {
    const css = readFileSync("src/bi/bi.css", "utf8");
    const blocks = [...css.matchAll(/\[data-mode="(\w+)"\]\s*\{([^}]*)\}/g)].filter(
      ([, mode]) => mode !== "formalities",
    );
    expect(blocks.length).toBeGreaterThan(3);
    for (const [, , body] of blocks) {
      const accent = body.match(/--accent-rgb:\s*([\d ]+);/);
      if (accent) expect(accent[1].trim()).toBe("79 140 255");
      const surface = body.match(/--surface-rgb:\s*([\d ]+);/);
      if (surface) expect(surface[1].trim()).toBe("22 22 22");
    }
  });
});

describe("framing a region's places", async () => {
  const { dataFitBounds, MIN_SPAN_DEG } = await import("../map/dataFit");
  const fc = (...pts) => ({
    features: pts.map(([lon, lat]) => ({ geometry: { type: "Point", coordinates: [lon, lat] } })),
  });
  it("frames the loaded points of a regional preset", () => {
    expect(dataFitBounds(fc([-64.6, 18.4], [-62.7, 17.3], [-63.1, 18.2]), "pr-usvi")).toEqual([
      [17.3, -64.6],
      [18.4, -62.7],
    ]);
  });
  it("never refits World, and waits when nothing usable loaded", () => {
    expect(dataFitBounds(fc([-64.6, 18.4]), "world")).toBeNull();
    expect(dataFitBounds({ features: [] }, "pr-usvi")).toBeNull();
    expect(dataFitBounds(null, "nyc")).toBeNull();
    expect(dataFitBounds(fc([NaN, 1], [200, 1]), "nyc")).toBeNull();
  });
  it("gives a single place some room around it", () => {
    const [[s, w], [n, e]] = dataFitBounds(fc([-74, 40.7]), "nyc");
    expect(n - s).toBeCloseTo(MIN_SPAN_DEG);
    expect(e - w).toBeCloseTo(MIN_SPAN_DEG);
  });
});

describe("plain wording", async () => {
  const { PORT_CALL_I18N } = await import("../../i18n/ops/port-call");
  it("names the route line in both languages", () => {
    expect(makeT("en")("routeKey")).toBe("Berry-Mappemonde expedition route");
    expect(makeT("fr")("routeKey")).toBe("Route de l’expédition Berry-Mappemonde");
  });
  it("explains fishing protection levels without the LFP code", () => {
    for (const lang of ["en", "fr"]) {
      const t = makeT(lang);
      for (const key of ["ampAllLfp", "ampLfpLabel", "ampLfpOf", "explainAmp", "lfp5"])
        expect(t(key)).not.toMatch(/LFP|no-take|protection de la pêche/i);
    }
  });
  it("keeps Port Call notes free of method jargon", () => {
    for (const lang of ["en", "fr"]) {
      const c = PORT_CALL_I18N[lang];
      const text = [
        ...Object.values(c).filter((v) => typeof v === "string"),
        ...Object.values(c.reasons),
      ].join(" ");
      expect(text).not.toMatch(/haversine|±0[.,]045|success\.refs|Overpass|sentinel|sentinelle/);
    }
    expect(Object.keys(PORT_CALL_I18N.fr).sort()).toEqual(Object.keys(PORT_CALL_I18N.en).sort());
  });
});

describe("seabed layers", async () => {
  const { SCIENCE_WMS_LAYERS } = await import("../map/useScienceWms");
  it("uses EMODnet's shaded-relief style, and says where it covers", () => {
    expect(SCIENCE_WMS_LAYERS.find((l) => l.id === "bathymetry").layers).toBe(
      "emodnet:mean_atlas_land",
    );
    expect(makeT("en")("scienceWmsHint")).toMatch(/French Antilles/);
    expect(makeT("fr")("scienceWmsHint")).toMatch(/Antilles françaises/);
  });
});

describe("layers panel", async () => {
  const { default: MapLayersSidebar } = await import("../MapLayersSidebar");
  const { DEFAULT_SCIENCE_WMS, TSUNAMI_LEGEND } = await import("../mapLayersShared");
  it("explains each hazard mark only while the hazard layer is on, in both languages", () => {
    const { rerender } = render(
      <MapLayersSidebar
        t={makeT("en")}
        scienceWms={DEFAULT_SCIENCE_WMS}
        safetyM={2}
        tsunamiOn={false}
      />,
    );
    expect(screen.queryByTestId("tsunami-legend")).toBeNull();
    rerender(
      <MapLayersSidebar t={makeT("fr")} scienceWms={DEFAULT_SCIENCE_WMS} safetyM={2} tsunamiOn />,
    );
    const items = screen.getByTestId("tsunami-legend").querySelectorAll("li");
    expect(items).toHaveLength(TSUNAMI_LEGEND.length);
    for (const { key } of TSUNAMI_LEGEND) {
      expect(makeT("en")(key)).not.toBe(key);
      expect(makeT("fr")(key)).not.toBe(key);
    }
  });
  it("shows the EMODnet hint on keyboard focus", async () => {
    render(<MapLayersSidebar t={makeT("en")} scienceWms={DEFAULT_SCIENCE_WMS} safetyM={2} />);
    expect(screen.getByTestId("emodnet-wms-box")).not.toHaveTextContent("French Antilles");
    fireEvent.focus(screen.getByRole("button", { name: "EMODnet layer coverage" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("French Antilles");
    expect(screen.getByTestId("map-wms-bathymetry")).toBeInTheDocument();
  });
});
