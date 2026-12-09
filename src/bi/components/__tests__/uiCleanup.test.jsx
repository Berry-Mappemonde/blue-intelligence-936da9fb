import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeT } from "../../i18n";
import Header from "../Header";
import { PortPlaceList } from "../PlaceShell";
import {
  PLACE_STRINGS,
  snapshotDetails,
  snapshotSummary,
  snapshotTooltip,
} from "../placeShellShared";
import { fmtCoord } from "../climatologyShared";
import RunSelector from "../RunSelector";
import api from "../../api";

vi.mock("../../api", () => ({
  default: { get: vi.fn().mockResolvedValue({ data: { items: [] } }) },
}));
afterEach(cleanup);

const en = makeT("en");
const strings = PLACE_STRINGS.en;
const snap = (over) => ({
  generatedAt: "2026-12-04T10:00:00Z",
  version: "places-v1",
  returned: 1023,
  total: 1280,
  truncated: true,
  ...over,
});

describe("snapshot strip under the presets", () => {
  it("shows visitors a count, and says when the list is partial", () => {
    expect(snapshotSummary(snap(), strings)).toBe("Loaded 1,023 of 1,280");
    expect(snapshotSummary(snap({ returned: 1192, total: 31764 }), PLACE_STRINGS.fr)).toBe(
      "Données chargées : 1 192 sur 31 764",
    );
    expect(snapshotSummary(snap({ returned: 8, total: 8, truncated: false }), strings)).toBe(
      "8 places",
    );
    expect(snapshotSummary(snap({ returned: 1, total: 1, truncated: false }), strings)).toBe(
      "1 place",
    );
  });
  it("still says visibly when the list is the bundled fallback, with its date", () => {
    expect(
      snapshotSummary(
        snap({ storageScope: "bundled", returned: 8, total: 8, truncated: false }),
        strings,
      ),
    ).toBe("8 places · Offline copy (4 Dec)");
    expect(
      snapshotSummary(
        snap({ storageScope: "bundled", returned: 8, total: 8, truncated: false }),
        PLACE_STRINGS.fr,
      ),
    ).toBe("8 lieux · Copie hors ligne (4 déc.)");
  });
  it("keeps the pipeline details out of the visible text but available as a tooltip", () => {
    expect(snapshotSummary(snap(), strings)).not.toMatch(/places-v1|2026-12-04/);
    expect(snapshotDetails(snap(), strings)).toBe("Snapshot 2026-12-04 · places-v1 · 1023/1280");
    expect(snapshotTooltip(snap({ storageScope: "bundled" }), strings)).toBe(
      "The live list is still loading or unavailable. This is the copy shipped with the app.\nZoom in or search to see more.\nBundled snapshot 2026-12-04 · places-v1 · 1023/1280",
    );
  });
});

describe("Ports of entry list", () => {
  it("is sorted A–Z, ignoring case and accents", () => {
    const port = (id, name) => ({ type: "Feature", properties: { id, name } });
    const data = {
      features: [
        port(1, "Port de Sainte-Marie"),
        port(2, "lemvig Havn"),
        port(3, "Ásgarður"),
        port(4, "Mulegé"),
      ],
    };
    render(
      <PortPlaceList data={data} status="ok" onSelect={() => {}} onRetry={() => {}} lang="en" />,
    );
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Ásgarður", "lemvig Havn", "Mulegé", "Port de Sainte-Marie"]);
  });
});

describe("climatology coordinates", () => {
  it("prints four decimals instead of raw floats", () => {
    expect(fmtCoord(-50.766115101567294)).toBe("-50.7661");
    expect(fmtCoord("18.25")).toBe("18.2500");
    expect(fmtCoord(null)).toBe(null);
    expect(fmtCoord(undefined)).toBe(undefined);
    expect(fmtCoord("  ")).toBe("  ");
    expect(fmtCoord(true)).toBe(true);
    expect(fmtCoord(-0.00001)).toBe("0.0000");
    expect(fmtCoord(0)).toBe("0.0000");
  });
});

describe("header", () => {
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
  it("keeps the Runs slot in place on every tab so the buttons never shift", () => {
    const { rerender } = render(<Header {...props} mode="projects" />);
    const onProjects = screen.getByTestId("run-selector-slot");
    expect(onProjects).not.toHaveAttribute("aria-hidden");
    expect(onProjects.className).not.toContain("invisible");
    rerender(<Header {...props} mode="science" />);
    const elsewhere = screen.getByTestId("run-selector-slot");
    expect(elsewhere.className).toContain("invisible");
    expect(elsewhere).toHaveAttribute("aria-hidden", "true");
    expect(elsewhere.hasAttribute("inert")).toBe(true);
    expect(screen.getByTestId("run-selector-btn")).toBeInTheDocument();
  });
});

describe("Runs selector outside Projects", () => {
  it("does not fetch runs when disabled, even if opened", () => {
    render(<RunSelector mode="science" enabled={false} mapRun={null} onSelect={() => {}} t={en} />);
    fireEvent.click(screen.getByTestId("run-selector-btn"));
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("internal labels no longer shown to visitors", () => {
  it("project popups use plain labels", () => {
    const layer = readFileSync("src/bi/components/map/useProjectsLayer.jsx", "utf8");
    expect(layer).not.toContain("S<sub>ocean</sub>");
    expect(en("snappedBadge")).not.toBe("coast-snapped");
  });
  it("the climatology popup drops the raw kind line", () => {
    const layer = readFileSync("src/bi/components/map/useClimatologyLayer.jsx", "utf8");
    expect(layer).not.toContain("kind: climatology");
  });
});
