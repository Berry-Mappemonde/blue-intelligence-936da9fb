import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { InfoPage } from "@/components/InfoPage";
import { SiteFooter } from "@/components/SiteMenu";
import Header from "../Header";
import SettingsPanel from "../SettingsPanel";
import { makeT } from "../../i18n";

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.title = "";
  document.documentElement.lang = "en";
});

describe("info pages navigation", () => {
  it("keeps module and Earth observation jumps linked when the language changes", () => {
    render(<InfoPage pageId="methods" />);
    for (const lang of ["en", "fr"]) {
      if (lang === "fr") fireEvent.click(screen.getByRole("button", { name: "fr" }));
      const nav = screen.getByRole("navigation", {
        name: lang === "fr" ? "Modules scientifiques" : "Science modules",
      });
      const links = [...nav.querySelectorAll("a")];
      const eoAnchors = ["#copernicus-eo", "#nasa-eo"];
      expect(links.filter((link) => !eoAnchors.includes(link.hash))).toHaveLength(15);
      expect(
        links.filter((link) => eoAnchors.includes(link.hash)).map((link) => link.hash),
      ).toEqual(eoAnchors);
      for (const link of links) {
        const target = document.getElementById(link.hash.slice(1));
        expect(target?.querySelector("h2")).toHaveTextContent(link.getAttribute("aria-label"));
        const journeyAnchors = ["#journey-relevance-order", "#journey-weights"];
        if (!eoAnchors.includes(link.hash) && !journeyAnchors.includes(link.hash)) {
          expect(target?.querySelector("code")).toBeTruthy();
        }
      }
    }
  });

  it("starts in English, switches to French, and keeps header and footer links", () => {
    localStorage.clear();
    render(<InfoPage pageId="about" />);
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("About — Blue Intelligence");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("About");
    expect(
      screen.getByRole("link", { name: "clementfilisetti@berrymappemonde.org" }),
    ).toHaveAttribute("href", "mailto:clementfilisetti@berrymappemonde.org");
    expect(screen.getAllByRole("link", { name: "Methods" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Data & licences" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "AI disclosure" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "fr" }));
    expect(document.documentElement.lang).toBe("fr");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("À propos");
    expect(screen.getByRole("link", { name: "Ouvrir dans MATLAB Online" })).toHaveAttribute(
      "href",
      expect.stringContaining("matlab.mathworks.com"),
    );
    expect(screen.getAllByRole("link", { name: "Déclaration IA" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "AI disclosure" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open in MATLAB Online" })).toBeNull();
    expect(localStorage.getItem("bi.lang")).toBe("fr");
    expect(screen.getByTestId("site-footer").textContent).toContain("Blue Intelligence");
    cleanup();

    localStorage.clear();
    render(<InfoPage pageId="ai-disclosure" />);
    expect(document.title).toBe("AI disclosure — Blue Intelligence");
    expect(screen.getByTestId("ai-disclosure-limits").textContent).toMatch(/hallucination/i);
    expect(screen.getByTestId("ai-disclosure-limits").textContent).toMatch(/English/i);
    expect(document.body.textContent).toContain("NVIDIA NIM");
    expect(document.body.textContent).toContain("google/gemini-3.8-flash");
    expect(document.body.textContent).toMatch(/fail-closed/);
    expect(document.body.textContent).toContain(
      "https://integrate.api.nvidia.com/v1/chat/completions",
    );
    cleanup();

    render(
      <Header
        lang="en"
        setLang={() => undefined}
        view="map"
        setView={() => undefined}
        showSettings={false}
        setShowSettings={() => undefined}
        status={{}}
        t={makeT("en")}
        basemap="dark"
        setBasemap={() => undefined}
        mode="science"
        setMode={() => undefined}
        mapRun={null}
        onSelectMapRun={() => undefined}
      />,
    );
    expect(screen.getByTestId("lang-toggle-en")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("lang-toggle-fr").textContent).toBe("FR");
    render(<SettingsPanel lang="en" t={makeT("en")} />);
    expect(screen.getByTestId("site-menu-footer").querySelector('a[href="/about"]')).toBeTruthy();
    expect(screen.getByTestId("site-menu-footer").querySelector('a[href="/methods"]')).toBeTruthy();
    expect(
      screen.getByTestId("site-menu-footer").querySelector('a[href="/data-licences"]'),
    ).toBeTruthy();
    expect(
      screen.getByTestId("site-menu-footer").querySelector('a[href="/ai-disclosure"]'),
    ).toBeTruthy();
    cleanup();

    render(<SiteFooter lang="fr" />);
    const footer = screen.getByTestId("site-menu-footer");
    expect(footer.querySelector('a[href="/about"]')?.textContent).toContain("À propos");
    expect(footer.querySelector('a[href="/methods"]')?.textContent).toContain("Méthodes");
    expect(footer.querySelector('a[href="/data-licences"]')?.textContent).toContain("Données");
    expect(footer.querySelector('a[href="/ai-disclosure"]')?.textContent).toContain("Déclaration");
  });
});
