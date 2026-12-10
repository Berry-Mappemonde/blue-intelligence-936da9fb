import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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

const menu = () =>
  Array.from(screen.getByTestId("org-filter-select").options).map((option) => ({
    value: option.value,
    text: option.textContent,
  }));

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
    fireEvent.click(screen.getAllByRole("button")[1]);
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
