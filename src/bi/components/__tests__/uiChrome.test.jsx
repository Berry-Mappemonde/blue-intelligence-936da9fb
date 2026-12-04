import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import Header from "../Header";

const props = { lang: "en", setLang: () => {}, view: "map", setView: () => {}, showSettings: false, setShowSettings: () => {}, status: {}, t: makeT("en"), basemap: "dark", setBasemap: () => {}, mode: "science", setMode: () => {}, mapRun: null, onSelectMapRun: () => {} };

describe("map header and footer", () => {
  it("uses the same surface as the sidebar", () => {
    const { container } = render(<Header {...props} />);
    const header = container.querySelector("header");
    expect(header.className).toContain("bg-m-shell");
    expect(header.className).toContain("border-m-line");
    expect(header.className).not.toContain("bg-surface");
  });

  it("puts the info links under the wordmark instead of a row of their own", () => {
    render(<Header {...props} />);
    const menu = screen.getByTestId("site-menu-header");
    expect(menu.closest(".brand")).not.toBeNull();
    expect(menu.className).not.toContain("col-span-full");
    expect(menu.querySelector('a[href="/about"]')).toBeTruthy();
    expect(screen.getByTestId("landfall-ledger-edition")).toBeInTheDocument();
  });

  it("the map screen has no footer: the banner and disclaimer already say not for navigation", () => {
    const app = readFileSync("src/bi/App.jsx", "utf8");
    expect(app).not.toMatch(/<SiteFooter/);
  });
});
