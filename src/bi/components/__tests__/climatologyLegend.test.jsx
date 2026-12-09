import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import ClimatologyPanel from "../ClimatologyPanel";
import { makeT } from "../../i18n";
import { climatologyMapCopy } from "../../i18n/climatology-map";

afterEach(cleanup);

const none = { wind: false, wave: false, current: false, cyclones: false };

function panel(overrides = {}) {
  const { lang = "en", filters = none, ...rest } = overrides;
  return render(
    <ClimatologyPanel t={makeT(lang)} lang={lang} filters={filters} waveStat="p50" {...rest} />,
  );
}

function openLegend() {
  fireEvent.click(screen.getByRole("button", { name: /legend|légende/i }));
}

describe("climatology legend per active layer", () => {
  test("English and French share the same keys and do not name a deadline", () => {
    expect(Object.keys(climatologyMapCopy.en).sort()).toEqual(
      Object.keys(climatologyMapCopy.fr).sort(),
    );
    const blob = JSON.stringify(climatologyMapCopy);
    expect(blob.toLowerCase()).not.toContain("until");
    expect(blob).not.toMatch(/\b20\d{2}\b/);
    expect(climatologyMapCopy.en.noDataThisMonth).toBe("No data for this month");
    expect(climatologyMapCopy.fr.noDataThisMonth).toBe("Pas de données pour ce mois");
  });

  test("one layer at a time, then all four, each with its own legend entry", () => {
    const { rerender } = panel({ filters: { ...none, wind: true } });
    openLegend();
    expect(screen.getByTestId("climatology-legend-wind")).toBeVisible();
    expect(screen.queryByTestId("climatology-legend-wave")).not.toBeInTheDocument();
    expect(screen.queryByTestId("climatology-legend-current")).not.toBeInTheDocument();
    expect(screen.queryByTestId("climatology-legend-cyclones")).not.toBeInTheDocument();

    rerender(
      <ClimatologyPanel
        t={makeT("en")}
        lang="en"
        filters={{ ...none, wave: true }}
        waveStat="p50"
      />,
    );
    expect(screen.getByTestId("climatology-legend-wave")).toHaveTextContent(
      "Swell colour is significant wave height (Hs).",
    );
    expect(screen.getByTestId("climatology-swell-swatch-low")).toHaveAttribute(
      "data-color",
      "#5eead4",
    );
    expect(screen.getByTestId("climatology-swell-swatch-high")).toHaveAttribute(
      "data-color",
      "#155e75",
    );
    expect(screen.queryByTestId("climatology-legend-wind")).not.toBeInTheDocument();

    rerender(
      <ClimatologyPanel
        t={makeT("en")}
        lang="en"
        filters={{ ...none, wave: true }}
        waveStat="p90"
      />,
    );
    expect(screen.getByTestId("climatology-swell-swatch-low")).toHaveAttribute(
      "data-color",
      "#0f766e",
    );
    expect(screen.getByTestId("climatology-swell-swatch-mid")).toHaveAttribute(
      "data-color",
      "#b45309",
    );
    expect(screen.getByTestId("climatology-swell-swatch-high")).toHaveAttribute(
      "data-color",
      "#7f1d1d",
    );

    rerender(
      <ClimatologyPanel
        t={makeT("en")}
        lang="en"
        filters={{ ...none, current: true }}
        waveStat="p50"
      />,
    );
    expect(screen.getByTestId("climatology-legend-current")).toHaveTextContent(
      "Each arrow points where the surface current goes.",
    );
    expect(screen.queryByTestId("climatology-legend-wave")).not.toBeInTheDocument();

    rerender(
      <ClimatologyPanel
        t={makeT("en")}
        lang="en"
        filters={{ ...none, cyclones: true }}
        waveStat="p50"
      />,
    );
    expect(screen.getByTestId("climatology-legend-cyclones")).toBeInTheDocument();
    expect(screen.queryByTestId("climatology-legend-current")).not.toBeInTheDocument();

    rerender(
      <ClimatologyPanel
        t={makeT("en")}
        lang="en"
        filters={{ wind: true, wave: true, current: true, cyclones: true }}
        waveStat="p90"
      />,
    );
    expect(screen.getByTestId("climatology-legend-wind")).toBeInTheDocument();
    expect(screen.getByTestId("climatology-legend-wave")).toBeInTheDocument();
    expect(screen.getByTestId("climatology-legend-current")).toBeInTheDocument();
    expect(screen.getByTestId("climatology-legend-cyclones")).toBeInTheDocument();
    expect(screen.getByTestId("climatology-disclaimer")).toHaveTextContent("Not for navigation");
  });

  test("an empty active layer says there is no data for this month, in French too", () => {
    const { rerender } = panel({
      filters: { ...none, wave: true, current: true },
      coverage: { wave: "empty", current: "drawn" },
    });
    const note = screen.getByTestId("climatology-layer-empty");
    expect(note).toHaveTextContent("Swell: No data for this month");
    expect(note).not.toHaveTextContent("Current:");

    rerender(
      <ClimatologyPanel
        t={makeT("fr")}
        lang="fr"
        filters={{ ...none, current: true }}
        coverage={{ current: "empty" }}
      />,
    );
    expect(screen.getByTestId("climatology-layer-empty")).toHaveTextContent(
      "Courant: Pas de données pour ce mois",
    );
    expect(screen.getByTestId("climatology-disclaimer")).toHaveTextContent(
      "Ne convient pas à la navigation",
    );
  });

  test("a failed layer says the source failed and offers Retry", () => {
    const onRetry = vi.fn();
    const { rerender } = panel({
      filters: { ...none, current: true },
      coverage: { current: "error" },
      onRetry,
    });
    const note = screen.getByTestId("climatology-layer-error");
    expect(note).toHaveTextContent("Current:");
    expect(note).toHaveTextContent("The source could not be reached");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <ClimatologyPanel
        t={makeT("fr")}
        lang="fr"
        filters={{ ...none, wave: true }}
        coverage={{ wave: "error" }}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("climatology-layer-error")).toHaveTextContent(
      "La source n’a pas pu être jointe",
    );
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  test("the swell legend follows the stat that was actually drawn", () => {
    panel({
      filters: { ...none, wave: true },
      waveStat: "mean",
      coverage: { wave: "drawn", waveDrawn: "p90" },
    });
    openLegend();
    expect(screen.getByTestId("climatology-swell-swatch-high")).toHaveAttribute(
      "data-color",
      "#7f1d1d",
    );
  });
});
