import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import { phoneChrome } from "../../i18n/phone-chrome";
import Header from "../Header";
import { PlaceViewToggle } from "../PlaceShell";

const headerProps = {
  lang: "en",
  setLang: () => {},
  view: "map",
  setView: () => {},
  showSettings: false,
  setShowSettings: () => {},
  status: {},
  t: makeT("en"),
  basemap: "dark",
  setBasemap: () => {},
  mode: "projects",
  setMode: () => {},
  mapRun: null,
  onSelectMapRun: () => {},
};

const MODES = [
  ["mode-toggle-projects", "Projects", "Projets"],
  ["mode-toggle-marinas", "Marinas", "Marinas"],
  ["mode-toggle-capitaineries", "Offices", "Capitaineries"],
  ["mode-toggle-formalities", "Ports of entry", "Ports d’entrée"],
  ["mode-toggle-amp", "MPA", "AMP"],
  ["mode-toggle-science", "Science", "Science"],
  ["mode-toggle-climatology", "Climatology", "Climatologie"],
];

function phoneCss() {
  const css = readFileSync("src/bi/bi.css", "utf8");
  const phoneAt = css.indexOf("@media (max-width: 767px)");
  const next = css.indexOf("@media", phoneAt + 10);
  return {
    before: css.slice(0, phoneAt),
    phone: css.slice(phoneAt, next === -1 ? undefined : next),
  };
}

describe("phone header", () => {
  afterEach(cleanup);

  it("exposes every mode by its accessible name", () => {
    render(<Header {...headerProps} />);
    for (const [id, name] of MODES) {
      const button = screen.getByTestId(id);
      expect(button).toHaveAttribute("aria-label", name);
      if (id.endsWith("projects")) expect(button).toHaveAttribute("aria-current", "true");
      else expect(button).not.toHaveAttribute("aria-current");
      expect(button.textContent).not.toMatch(/…/);
    }
    expect(screen.getByRole("navigation", { name: "Switch data mode" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: phoneChrome.en.moreModes })).toBeInTheDocument();
    expect(screen.getByText(phoneChrome.en.moreModes)).toBeInTheDocument();
    expect(screen.getByTestId("header-scroll-hint")).toBeInTheDocument();
  });

  it("hides the phone chevron once the header row is scrolled to the end", () => {
    render(<Header {...headerProps} />);
    const row = screen.getByRole("group", { name: phoneChrome.en.moreModes });
    Object.defineProperty(row, "scrollLeft", { configurable: true, value: 240 });
    Object.defineProperty(row, "clientWidth", { configurable: true, value: 120 });
    Object.defineProperty(row, "scrollWidth", { configurable: true, value: 360 });
    fireEvent.scroll(row);
    expect(row).toHaveAttribute("data-at-end", "true");
    expect(row).toHaveAttribute("data-scrolled", "true");
  });

  it("keeps the French mode names whole", () => {
    render(<Header {...headerProps} lang="fr" t={makeT("fr")} />);
    for (const [id, , name] of MODES) {
      const button = screen.getByTestId(id);
      expect(button).toHaveAttribute("aria-label", name);
      expect(button.textContent).toContain(name);
      expect(button.textContent).not.toMatch(/Projet…/);
    }
    expect(screen.getByText(phoneChrome.fr.moreModes)).toBeInTheDocument();
  });

  it("stacks the phone header and stops the mode switch from clipping a name", () => {
    const { before, phone } = phoneCss();
    expect(phone).toMatch(/\.bi-header\s*\{[^}]*flex-direction:\s*column/);
    expect(phone).toMatch(/\[data-testid="mode-switch"\]\s*\{[^}]*flex:\s*none/);
    expect(phone).toMatch(/mask-image:\s*none/);
    expect(phone).not.toMatch(/min-width:\s*36px/);
    expect(phone).toMatch(/min-width:\s*44px/);
    expect(before).toContain('[data-testid="place-view-toggle"] .place-view-tabs');
  });

  it("sizes the place tab grid on the card, not the viewport", () => {
    const { before } = phoneCss();
    // The card is the container: 2 columns until it is wide enough for 3.
    expect(before).toMatch(
      /\[data-testid="place-view-toggle"\]\s*\{[^}]*container-type:\s*inline-size/,
    );
    expect(before).toMatch(/\.place-view-tabs\s*\{[^}]*grid-template-columns:\s*repeat\(2, 1fr\)/);
    expect(before).toMatch(
      /@container \(min-width: 300px\)\s*\{\s*\[data-testid="place-view-toggle"\] \.place-view-tabs\s*\{[^}]*repeat\(3, 1fr\)/,
    );
    // No viewport breakpoint may switch the grid: from 768px to ~880px the
    // card is only 236-275px inside and a third column clips the labels.
    expect(before).not.toMatch(
      /@media[^{]*\{\s*\[data-testid="place-view-toggle"\] \.place-view-tabs/,
    );
  });

  it("keeps 44px place tabs on touch and phones, 26px only for a mouse on a wide screen", () => {
    const { before } = phoneCss();
    const base = before.match(/\n\[data-testid="place-view-toggle"\] \[role="tab"\]\s*\{([^}]*)\}/);
    expect(base).not.toBeNull();
    expect(base[1]).toMatch(/min-height:\s*44px/);
    expect(base[1]).not.toMatch(/(^|[^-])height:\s*26px/);
    expect(before).toMatch(
      /@media \(min-width: 768px\) and \(pointer: fine\)\s*\{\s*\[data-testid="place-view-toggle"\] \[role="tab"\]\s*\{[^}]*height:\s*26px/,
    );
  });
});

describe("place view tabs", () => {
  afterEach(cleanup);

  it("renders all 6 tabs with full English labels in a grid (no truncation)", () => {
    render(<PlaceViewToggle lang="en" view="science" onView={() => {}} />);
    const tabs = screen.getByRole("tablist", { name: "Place view" });
    expect(tabs).toBeInTheDocument();
    // Layout lives in bi.css only, so no utility class can disagree with it.
    expect(tabs.className).not.toMatch(/\bgrid|\bflex|cols-/);
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.className).not.toMatch(/(^|\s)(max-md:)?h-\d|text-\[/);
    }
    // Verify all 6 English labels are present in full (no ellipsis, no truncation)
    const enViews = [
      { id: "science", label: "Overview" },
      { id: "captain", label: "Captain" },
      { id: "expedition", label: "Expedition" },
      { id: "shore", label: "Shore Watchroom" },
      { id: "story", label: "Story Mode" },
      { id: "portcall", label: "Port Call" },
    ];
    for (const { id, label } of enViews) {
      const tab = screen.getByRole("tab", { name: label });
      expect(tab.textContent).toBe(label);
      expect(tab).not.toHaveTextContent(/…/);
      expect(tab).toHaveAttribute("data-testid", `place-view-${id}`);
    }
    // Verify the active tab is highlighted
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    // No scroll hint element (no horizontal scrolling needed)
    expect(screen.queryByTestId("place-view-scroll-hint")).not.toBeInTheDocument();
  });

  it("renders all 6 tabs with full French labels in a grid (no truncation)", () => {
    render(<PlaceViewToggle lang="fr" view="science" onView={() => {}} />);
    const tabs = screen.getByRole("tablist", { name: "Vue du lieu" });
    expect(tabs).toBeInTheDocument();
    // Verify all 6 French labels are present in full
    const frViews = [
      { id: "science", label: "Aperçu" },
      { id: "captain", label: "Capitaine" },
      { id: "expedition", label: "Expédition" },
      { id: "shore", label: "PC Terre" },
      { id: "story", label: "Carnet d’Étape" },
      { id: "portcall", label: "Escale" },
    ];
    for (const { id, label } of frViews) {
      const tab = screen.getByRole("tab", { name: label });
      expect(tab.textContent).toBe(label);
      expect(tab).not.toHaveTextContent(/…/);
      expect(tab).toHaveAttribute("data-testid", `place-view-${id}`);
    }
    // Verify the active tab is highlighted
    expect(screen.getByRole("tab", { name: "Aperçu" })).toHaveAttribute("aria-selected", "true");
    // No scroll hint element
    expect(screen.queryByTestId("place-view-scroll-hint")).not.toBeInTheDocument();
  });

  it("switches the active tab on click", () => {
    let currentView = "science";
    const { rerender } = render(
      <PlaceViewToggle
        lang="en"
        view={currentView}
        onView={(v) => {
          currentView = v;
        }}
      />,
    );
    // Click on "Shore Watchroom" tab
    fireEvent.click(screen.getByRole("tab", { name: "Shore Watchroom" }));
    expect(currentView).toBe("shore");
    rerender(
      <PlaceViewToggle
        lang="en"
        view={currentView}
        onView={(v) => {
          currentView = v;
        }}
      />,
    );
    expect(screen.getByRole("tab", { name: "Shore Watchroom" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "false");
    // Click on "Port Call" tab
    fireEvent.click(screen.getByRole("tab", { name: "Port Call" }));
    expect(currentView).toBe("portcall");
    rerender(
      <PlaceViewToggle
        lang="en"
        view={currentView}
        onView={(v) => {
          currentView = v;
        }}
      />,
    );
    expect(screen.getByRole("tab", { name: "Port Call" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Shore Watchroom" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    // All tabs remain in document (no horizontal scroll hiding)
    for (const name of [
      "Overview",
      "Captain",
      "Expedition",
      "Shore Watchroom",
      "Story Mode",
      "Port Call",
    ]) {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    }
  });
});
