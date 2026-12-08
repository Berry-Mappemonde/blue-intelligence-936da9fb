import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeT } from "../../i18n";
import Header from "../Header";
import SettingsPanel from "../SettingsPanel";

const props = {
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
  mode: "science",
  setMode: () => {},
  mapRun: null,
  onSelectMapRun: () => {},
};

describe("map header and footer", () => {
  it("uses the same surface as the sidebar", () => {
    const { container } = render(<Header {...props} />);
    const header = container.querySelector("header");
    expect(header.className).toContain("bg-m-shell");
    expect(header.className).toContain("border-m-line");
    expect(header.className).not.toContain("bg-surface");
  });

  it("keeps the wordmark and exposes the info links through the layers panel", () => {
    render(<Header {...props} />);
    expect(screen.queryByTestId("site-menu-header")).toBeNull();
    expect(screen.getByTestId("landfall-ledger-edition")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Map layers" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    render(<SettingsPanel lang="en" t={props.t} />);
    const menu = screen.getByTestId("site-menu-footer");
    expect(menu.closest("aside")).toBe(screen.getByTestId("settings-panel"));
    expect(menu.querySelector('a[href="/about"]')).toBeTruthy();
  });

  it("the map screen has no full-width site footer", () => {
    const app = readFileSync("src/bi/App.jsx", "utf8");
    expect(app).not.toMatch(/<SiteFooter/);
  });
});
