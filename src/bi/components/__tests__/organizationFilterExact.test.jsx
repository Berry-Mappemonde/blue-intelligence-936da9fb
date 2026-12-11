import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OrganizationFilter from "../OrganizationFilter";
import ProjectList from "../ProjectList";
import { makeT } from "../../i18n";

afterEach(cleanup);

const CONSORTIUM = "Ocean Conservancy, The 5 Gyres Institute, The Nature Conservancy";

const row = (id, funder, extra = {}) => ({
  properties: {
    id,
    title: extra.title || id,
    description: extra.description || "",
    funder,
    category_group: extra.category || "Ocean",
    location: extra.location || "",
  },
  geometry: { coordinates: [0, 0] },
});

const projects = {
  type: "FeatureCollection",
  features: [
    row("g1", "5 Gyres Institute", { title: "Gyre one" }),
    row("g2", "5 Gyres Institute", { title: "Gyre two" }),
    row("g3", "5 Gyres Institute", { title: "Gyre three" }),
    row("gx", CONSORTIUM, { title: "Consortium page" }),
    row("o1", "Oceans 5", { title: "Alpha reef" }),
    row("o2", "Oceans 5", { title: "Beta reef" }),
    row("o3", "OCEANS 5", { title: "Gamma reef" }),
    row("o4", "Oceans5", { title: "Delta reef" }),
    row("o5", "Ocean5", { title: "Ocean five only" }),
    row("ar", "Arcadia Fund (Oceans 5)", { title: "Arcadia coast", category: "Coast" }),
    row("be", "Beta Foundation", { title: "Searchable kelp title", description: "kelp forest" }),
  ],
};

const funders = {
  total: 11,
  funders: [
    { name: "5 Gyres Institute", count: 3 },
    { name: CONSORTIUM, count: 1 },
    { name: "OCEANS 5", count: 1 },
    { name: "Oceans 5", count: 2 },
    { name: "Oceans5", count: 1 },
    { name: "Ocean5", count: 1 },
    { name: "Arcadia Fund (Oceans 5)", count: 1 },
    { name: "Beta Foundation", count: 1 },
  ],
};

const trigger = () => screen.getByTestId("org-filter-select");
const openMenu = () => {
  if (!screen.queryByTestId("org-filter-menu")) fireEvent.click(trigger());
  return screen.getByTestId("org-filter-menu");
};
const menu = () => {
  openMenu();
  return screen.getAllByRole("option").map((option) => ({
    value: option.dataset.value,
    text: option.textContent,
  }));
};

const listed = () => screen.getAllByTestId(/^project-row-/).map((node) => node.textContent);

describe("organisation filter matches one normalised name", () => {
  it("compares a normalised key in the list and on the map", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const list = fs.readFileSync(path.join(here, "..", "ProjectList.jsx"), "utf8");
    const map = fs.readFileSync(path.join(here, "..", "map", "useProjectsLayer.jsx"), "utf8");
    expect(list).not.toContain(".includes(funderFilter)");
    expect(map).not.toContain(".includes(funderFilter)");
    expect(list).toContain("const wantedFunder = organizationKey(funderFilter);");
    expect(map).toContain("const wantedFunder = organizationKey(funderFilter);");
    expect(list).toContain('wantedFunder !== ""');
    expect(map).toContain('wantedFunder !== ""');
  });

  it.each(["en", "fr"])("groups Oceans 5 spellings into one entry in %s", (lang) => {
    render(
      <OrganizationFilter
        t={makeT(lang)}
        lang={lang}
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    const orgs = menu().slice(1);
    expect(orgs.map((option) => option.value)).toEqual([
      "5 Gyres Institute",
      "Arcadia Fund (Oceans 5)",
      "Beta Foundation",
      CONSORTIUM,
      "Ocean5",
      "Oceans 5",
    ]);
    expect(orgs.find((option) => option.value === "Oceans 5").text).toBe("Oceans 5 (4)");
    expect(orgs.find((option) => option.value === "5 Gyres Institute").text).toBe(
      "5 Gyres Institute (3)",
    );
    expect(orgs.some((option) => option.value === "OCEANS 5" || option.value === "Oceans5")).toBe(
      false,
    );
  });

  it("keeps most-projects order on the grouped counts", () => {
    render(
      <OrganizationFilter
        t={makeT("en")}
        lang="en"
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    fireEvent.click(within(openMenu()).getByRole("button", { name: "Most projects" }));
    expect(
      menu()
        .slice(1)
        .map((option) => option.text),
    ).toEqual([
      "Oceans 5 (4)",
      "5 Gyres Institute (3)",
      "Arcadia Fund (Oceans 5) (1)",
      "Beta Foundation (1)",
      `${CONSORTIUM} (1)`,
      "Ocean5 (1)",
    ]);
  });

  it("choosing 5 Gyres Institute (3) shows those 3 projects", () => {
    render(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="5 Gyres Institute"
        searchQuery=""
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(listed().join("\n")).toContain("Gyre one");
    expect(listed().join("\n")).toContain("Gyre two");
    expect(listed().join("\n")).toContain("Gyre three");
    expect(listed().join("\n")).not.toContain("Consortium page");
    expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(3);
    expect(screen.getByTestId("project-list").textContent).toMatch(/Projects\s*3/);
  });

  it("choosing Oceans 5 shows every grouped spelling and no neighbouring name", () => {
    render(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="Oceans 5"
        searchQuery=""
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(listed()).toEqual([
      expect.stringContaining("Alpha reef"),
      expect.stringContaining("Beta reef"),
      expect.stringContaining("Gamma reef"),
      expect.stringContaining("Delta reef"),
    ]);
    const text = listed().join("\n");
    expect(text).not.toContain("Ocean five only");
    expect(text).not.toContain("Arcadia coast");
    expect(screen.getByTestId("project-list").textContent).toMatch(/Projects\s*4/);
  });

  it("each menu count equals the projects shown after choosing it", () => {
    render(
      <OrganizationFilter
        t={makeT("en")}
        lang="en"
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    const choices = menu()
      .slice(1)
      .map((option) => ({
        value: option.value,
        count: Number(option.text.match(/\((\d+)\)\s*$/)[1]),
      }));
    cleanup();
    for (const choice of choices) {
      render(
        <ProjectList
          t={makeT("en")}
          lang="en"
          projects={projects}
          funderFilter={choice.value}
          searchQuery=""
          categoryFilter="All"
          state={{ status: "ready" }}
        />,
      );
      expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(choice.count);
      expect(screen.getByTestId("project-list").textContent).toMatch(
        new RegExp(`Projects\\s*${choice.count}`),
      );
      cleanup();
    }
  });

  it("text search and category filter stay substring and exact group checks", () => {
    const { rerender } = render(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="All"
        searchQuery="kelp"
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(1);
    expect(listed().join("\n")).toContain("Searchable kelp title");

    rerender(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="All"
        searchQuery="oceans5"
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(listed()).toEqual([expect.stringContaining("Delta reef")]);

    rerender(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="All"
        searchQuery="5 gyres institute"
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(4);

    rerender(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={projects}
        funderFilter="All"
        searchQuery=""
        categoryFilter="Coast"
        state={{ status: "ready" }}
      />,
    );
    expect(listed()).toEqual([expect.stringContaining("Arcadia coast")]);
  });

  it("a punctuation-only choice matches no project, including one with no funder", () => {
    render(
      <ProjectList
        t={makeT("en")}
        lang="en"
        projects={{
          type: "FeatureCollection",
          features: [
            row("empty", "", { title: "No funder" }),
            row("dots", "...", { title: "Dots only" }),
            row("real", "Oceans 5", { title: "Alpha reef" }),
          ],
        }}
        funderFilter="..."
        searchQuery=""
        categoryFilter="All"
        state={{ status: "ready" }}
      />,
    );
    expect(screen.queryAllByTestId(/^project-row-/)).toHaveLength(0);
    expect(screen.getByTestId("project-list").textContent).toMatch(/Projects\s*0/);
  });
});

function FilteredProjects({ lang = "en" }) {
  const [value, setValue] = useState("All");
  return (
    <>
      <OrganizationFilter
        t={makeT(lang)}
        lang={lang}
        funders={funders}
        value={value}
        onChange={setValue}
      />
      <ProjectList
        t={makeT(lang)}
        lang={lang}
        projects={projects}
        funderFilter={value}
        searchQuery=""
        categoryFilter="All"
        state={{ status: "ready" }}
      />
    </>
  );
}

describe("sort toggle lives inside the organisation selector", () => {
  it.each([
    ["en", "All organisations (11 projects)", "A–Z", "Most projects"],
    ["fr", "Toutes les organisations (11 projets)", "A–Z", "Plus de projets"],
  ])("closed in %s: only the trigger shows, no sort buttons outside", (lang, all, az, most) => {
    render(
      <OrganizationFilter
        t={makeT(lang)}
        lang={lang}
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    expect(screen.getAllByRole("button")).toEqual([trigger()]);
    expect(trigger().textContent).toBe(all);
    expect(trigger()).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: az })).toBeNull();
    expect(screen.queryByRole("button", { name: most })).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it.each([
    ["en", "A–Z", "Most projects", "All organisations (11 projects)"],
    ["fr", "A–Z", "Plus de projets", "Toutes les organisations (11 projets)"],
  ])("open in %s: the sort buttons sit in the menu above the list", (lang, az, most, all) => {
    render(
      <OrganizationFilter
        t={makeT(lang)}
        lang={lang}
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    const menuNode = openMenu();
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    const header = within(menuNode).getByRole("group");
    expect(within(header).getByRole("button", { name: az })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(header).getByRole("button", { name: most })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const listbox = within(menuNode).getByRole("listbox");
    expect(header.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const first = within(listbox).getAllByRole("option")[0];
    expect(first.textContent).toBe(all);
    expect(first).toHaveAttribute("aria-selected", "true");
  });

  it("toggling re-sorts the organisations while the menu stays open", () => {
    render(
      <OrganizationFilter
        t={makeT("en")}
        lang="en"
        funders={funders}
        value="All"
        onChange={() => {}}
      />,
    );
    const names = () =>
      menu()
        .slice(1)
        .map((option) => option.value);
    expect(names()[0]).toBe("5 Gyres Institute");
    fireEvent.click(within(openMenu()).getByRole("button", { name: "Most projects" }));
    expect(screen.getByTestId("org-filter-menu")).toBeInTheDocument();
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(names()[0]).toBe("Oceans 5");
    fireEvent.click(within(openMenu()).getByRole("button", { name: "A–Z" }));
    expect(screen.getByTestId("org-filter-menu")).toBeInTheDocument();
    expect(names()[0]).toBe("5 Gyres Institute");
  });

  it("choosing an organisation filters exactly, closes the menu and marks it selected", async () => {
    render(<FilteredProjects />);
    expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(11);
    openMenu();
    fireEvent.click(screen.getByRole("option", { name: /^5 Gyres Institute/ }));
    expect(screen.queryByTestId("org-filter-menu")).toBeNull();
    expect(trigger().textContent).toBe("5 Gyres Institute (3)");
    expect(screen.getAllByTestId(/^project-row-/)).toHaveLength(3);
    expect(listed().join("\n")).not.toContain("Consortium page");
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    openMenu();
    const chosen = screen.getByRole("option", { name: /^5 Gyres Institute/ });
    expect(chosen).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("option", { name: /^All organisations/ })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("Escape closes the menu cleanly and returns focus to the trigger", async () => {
    const onChange = vi.fn();
    render(
      <OrganizationFilter
        t={makeT("en")}
        lang="en"
        funders={funders}
        value="All"
        onChange={onChange}
      />,
    );
    openMenu();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    expect(screen.queryByTestId("org-filter-menu")).toBeNull();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it("keyboard: ArrowDown opens on the selected entry, arrows move, Enter chooses", async () => {
    const onChange = vi.fn();
    render(
      <OrganizationFilter
        t={makeT("en")}
        lang="en"
        funders={funders}
        value="All"
        onChange={onChange}
      />,
    );
    trigger().focus();
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement?.dataset.value).toBe("All"));
    fireEvent.keyDown(document.activeElement, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement, { key: "ArrowDown" });
    expect(document.activeElement.dataset.value).toBe("Arcadia Fund (Oceans 5)");
    fireEvent.keyDown(document.activeElement, { key: "ArrowUp" });
    expect(document.activeElement.dataset.value).toBe("5 Gyres Institute");
    fireEvent.keyDown(document.activeElement, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("5 Gyres Institute");
    expect(screen.queryByTestId("org-filter-menu")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });
});
