import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ProjectList from "../ProjectList";
import { makeT } from "../../i18n";

afterEach(cleanup);

const catalogue = (n) => ({
  type: "FeatureCollection",
  features: Array.from({ length: n }, (_, i) => ({
    properties: {
      id: `p${i}`,
      title: `Project ${i}`,
      funder: i % 2 ? "Odd Org" : "Even Org",
      category_group: i % 3 ? "Ocean" : "Coast",
    },
    geometry: { coordinates: [0, 0] },
  })),
});
const rows = () => screen.queryAllByTestId(/^project-row-/).length;
const props = (over = {}) => ({
  t: makeT("en"),
  lang: "en",
  projects: catalogue(250),
  funderFilter: "All",
  searchQuery: "",
  categoryFilter: "All",
  state: { status: "ready" },
  ...over,
});

describe("project list beyond the first 100", () => {
  it("says how many are shown and adds 100 rows per click", () => {
    render(<ProjectList {...props()} />);
    expect(rows()).toBe(100);
    expect(screen.getByTestId("project-list")).toHaveTextContent(/^Projects\s*250/);
    expect(screen.getByTestId("projects-list-truncated")).toHaveTextContent(
      "Showing 100 of 250 — refine the search",
    );
    fireEvent.click(screen.getByRole("button", { name: "Show 100 more" }));
    expect(rows()).toBe(200);
    expect(screen.getByTestId("projects-list-truncated")).toHaveTextContent("Showing 200 of 250");
    // The last page only offers what is left.
    fireEvent.click(screen.getByRole("button", { name: "Show 50 more" }));
    expect(rows()).toBe(250);
    expect(screen.queryByTestId("projects-show-more")).toBeNull();
    expect(screen.queryByTestId("projects-list-truncated")).toBeNull();
  });

  it("moves focus to the first added row, including when the button goes away", () => {
    render(<ProjectList {...props()} />);
    expect(screen.getByTestId("projects-list-truncated")).toHaveAttribute("role", "status");
    const more = screen.getByTestId("projects-show-more");
    more.focus();
    fireEvent.click(more);
    expect(document.activeElement).toBe(screen.getByTestId("project-item-p100"));
    screen.getByTestId("projects-show-more").focus();
    fireEvent.click(screen.getByTestId("projects-show-more"));
    expect(screen.queryByTestId("projects-show-more")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("project-item-p200"));
  });

  it("formats large counts and shows no button when everything fits", () => {
    const { unmount } = render(<ProjectList {...props({ projects: catalogue(4463) })} />);
    expect(screen.getByTestId("projects-list-truncated")).toHaveTextContent("Showing 100 of 4,463");
    unmount();
    render(<ProjectList {...props({ projects: catalogue(80) })} />);
    expect(rows()).toBe(80);
    expect(screen.queryByTestId("projects-show-more")).toBeNull();
  });

  it("goes back to 100 rows when the search, a filter or the dataset changes", () => {
    const base = props();
    const { rerender } = render(<ProjectList {...base} />);
    const more = () => fireEvent.click(screen.getByTestId("projects-show-more"));

    more();
    expect(rows()).toBe(200);
    rerender(<ProjectList {...base} searchQuery="project" />);
    expect(rows()).toBe(100);

    more();
    expect(rows()).toBe(200);
    rerender(<ProjectList {...base} searchQuery="project" categoryFilter="Ocean" />);
    expect(rows()).toBe(100);

    more();
    rerender(
      <ProjectList {...base} searchQuery="project" categoryFilter="Ocean" funderFilter="Odd Org" />,
    );
    expect(rows()).toBe(83); // 125 odd-numbered, minus the 42 in Coast

    rerender(<ProjectList {...base} />);
    more();
    expect(rows()).toBe(200);
    rerender(<ProjectList {...base} projects={catalogue(300)} />);
    expect(rows()).toBe(100);
  });

  it("speaks French", () => {
    render(<ProjectList {...props({ t: makeT("fr"), lang: "fr" })} />);
    expect(screen.getByRole("button", { name: "Afficher 100 de plus" })).toBeTruthy();
    expect(screen.getByTestId("projects-list-truncated")).toHaveTextContent(
      "100 sur 250 — affinez la recherche",
    );
  });
});
