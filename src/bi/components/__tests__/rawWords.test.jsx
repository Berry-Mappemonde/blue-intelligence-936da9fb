import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import { marinaSubsetLine } from "../../i18n/marina-subset";
import ClimatologyPanel, { PointCard } from "../ClimatologyPanel";
import MarinasPanel from "../MarinasPanel";

const RAW = /\b(?:null|NaN|snapshot)\b/i;

afterEach(cleanup);

const landPoint = {
  coordinates: { cell_selection: "land", latitude: 48.12, longitude: -4.05 },
  wind_atlas: null,
  wave: null,
  current: null,
  cyclone: {},
};

function marinas(count) {
  return {
    type: "FeatureCollection",
    features: Array.from({ length: count }, (_, index) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [-74.61, 40.98] },
      properties: { name: `Marina ${index + 1}` },
    })),
  };
}

describe("plain words on the climatology card", () => {
  it.each(["en", "fr"])("shows a land gap without null, NaN or snapshot in %s", (lang) => {
    const t = makeT(lang);
    render(<PointCard t={t} point={landPoint} showCoordinates={false} />);
    const card = screen.getByTestId("climatology-point-card");
    expect(t("climoLandNull")).not.toMatch(RAW);
    expect(t("climoNoValue")).not.toMatch(RAW);
    expect(card.textContent).toContain(t("climoLandNull"));
    expect(card.textContent).toContain(t("climoNoValue"));
    expect(card.textContent).not.toMatch(RAW);
  });

  it.each(["en", "fr"])("keeps those words off the climatology panel in %s", (lang) => {
    const t = makeT(lang);
    const { rerender } = render(<ClimatologyPanel t={t} lang={lang} month={6} />);
    const panel = screen.getByTestId("climatology-panel");
    expect(panel.textContent).toContain(t("climoClickHint"));
    expect(panel.textContent).not.toMatch(RAW);
    expect(panel.textContent).toMatch(/Not for navigation|Ne convient pas à la navigation/);
    rerender(<ClimatologyPanel t={t} lang={lang} month={6} point={landPoint} />);
    expect(screen.getByTestId("climatology-point-card").textContent).toContain(t("climoLandNull"));
    expect(screen.getByTestId("climatology-panel").textContent).not.toMatch(RAW);
  });
});

describe("marina subset agreement on the list", () => {
  it.each([
    ["en", 0, "0 shown · 0 matches · 0 in preset"],
    ["en", 1, "1 shown · 1 match · 1 in preset"],
    ["en", 2, "2 shown · 2 matches · 2 in preset"],
    ["fr", 0, "0 affichée · 0 résultat · 0 dans la région"],
    ["fr", 1, "1 affichée · 1 résultat · 1 dans la région"],
    ["fr", 2, "2 affichées · 2 résultats · 2 dans la région"],
  ])("%s agrees for %i: %s", (lang, count, expected) => {
    const t = makeT(lang);
    expect(
      marinaSubsetLine(t("marinaSubset"), lang, { shown: count, matched: count, total: count }),
    ).toBe(expected);
    render(<MarinasPanel t={t} lang={lang} marinas={marinas(count)} />);
    expect(screen.getByTestId("marinas-subset").textContent).toBe(expected);
  });
});
