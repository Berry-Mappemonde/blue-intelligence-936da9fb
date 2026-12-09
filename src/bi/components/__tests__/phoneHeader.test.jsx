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
    expect(before).toContain('[data-testid="place-view-toggle"] [role="tablist"]');
    expect(before).toContain("mask-image: linear-gradient(to right");
  });
});

describe("place view tabs", () => {
  let calls;
  let original;

  afterEach(() => {
    HTMLElement.prototype.scrollIntoView = original;
    cleanup();
  });

  function installScroll() {
    original = HTMLElement.prototype.scrollIntoView;
    calls = [];
    HTMLElement.prototype.scrollIntoView = function scrollIntoView(options) {
      calls.push({ el: this, options });
    };
  }

  it("scrolls the active tab fully into view on open", () => {
    installScroll();
    render(<PlaceViewToggle lang="en" view="story" onView={() => {}} />);
    const story = screen.getByRole("tab", { name: "Story Mode" });
    expect(story).toHaveAttribute("aria-selected", "true");
    expect(calls.at(-1).el).toBe(story);
    expect(calls.at(-1).options).toEqual({ inline: "nearest", block: "nearest" });
    expect(screen.getByTestId("place-view-scroll-hint")).toBeInTheDocument();
    expect(screen.getByText(phoneChrome.en.moreViews)).toBeInTheDocument();
    const list = screen.getByRole("tablist", { name: "Place view" });
    Object.defineProperty(list, "scrollLeft", { configurable: true, value: 40 });
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 200 });
    Object.defineProperty(list, "scrollWidth", { configurable: true, value: 640 });
    fireEvent.scroll(list);
    expect(list).toHaveAttribute("data-at-end", "false");
    expect(list).toHaveAttribute("data-scrolled", "true");
    for (const name of [
      "Overview",
      "Captain",
      "Expedition",
      "Shore Watchroom",
      "Story Mode",
      "Port Call",
    ]) {
      expect(screen.getByRole("tab", { name }).textContent).toBe(name);
    }
  });

  it("scrolls the newly selected tab into view", () => {
    installScroll();
    const { rerender } = render(<PlaceViewToggle lang="fr" view="science" onView={() => {}} />);
    calls.length = 0;
    rerender(<PlaceViewToggle lang="fr" view="portcall" onView={() => {}} />);
    const port = screen.getByRole("tab", { name: "Escale" });
    expect(port).toHaveAttribute("aria-selected", "true");
    expect(calls.at(-1).el).toBe(port);
    expect(calls.at(-1).options).toEqual({ inline: "nearest", block: "nearest" });
    expect(screen.getByText(phoneChrome.fr.moreViews)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Carnet d’Étape" }).textContent).toBe("Carnet d’Étape");
  });
});
