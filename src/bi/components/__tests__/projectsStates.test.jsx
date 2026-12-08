import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProjectList from "../ProjectList";
import { makeT } from "../../i18n";
import { readStoredLang } from "../../lib/initialLang";
import { projectsErrorCode } from "../../lib/projectsState";

const t = makeT("en");
const empty = { type: "FeatureCollection", features: [] };
const one = {
  type: "FeatureCollection",
  features: [
    { properties: { id: "p1", title: "Reef", funder: "Org" }, geometry: { coordinates: [0, 0] } },
  ],
};
const render = (state, projects = empty) =>
  renderToStaticMarkup(
    <ProjectList
      t={t}
      projects={projects}
      funderFilter="All"
      searchQuery=""
      categoryFilter="All"
      state={state}
      onRetry={() => {}}
    />,
  );

describe("project list states", () => {
  it("loading is busy and never says 'no projects'", () => {
    const html = render({ status: "loading" });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("projects-loading");
    expect(html).not.toContain("projects-empty");
  });
  it("error shows typed code and Retry, not the empty state", () => {
    const html = render({ status: "error", error: "HTTP_502" });
    expect(html).toContain("projects-retry");
    expect(html).toContain("HTTP_502");
    expect(html).not.toContain("projects-empty");
    // Raised surface (#1f1f1f) with foreground text (#ededed): readable at rest,
    // on hover (selected #252525), and with the accent focus outline.
    expect(html).toContain("m-btn-secondary");
    expect(html).toContain("text-m-fg");
    expect(html).toContain("hover:text-m-fg");
    expect(html).toContain("focus-visible:outline-m-accent");
    expect(html).not.toContain("bg-background");
  });
  it("empty only after a successful empty response", () => {
    expect(render({ status: "ready" })).toContain("projects-empty");
    expect(render({ status: "ready" }, one)).not.toContain("projects-empty");
  });
  it("maps errors to typed codes", () => {
    expect(projectsErrorCode({ code: "ECONNABORTED" })).toBe("TIMEOUT");
    expect(
      projectsErrorCode({
        response: { status: 502, data: { error: { code: "UPSTREAM_TIMEOUT" } } },
      }),
    ).toBe("UPSTREAM_TIMEOUT");
    expect(projectsErrorCode({ response: { status: 500, data: {} } })).toBe("HTTP_500");
    expect(projectsErrorCode(new Error("x"))).toBe("NETWORK");
  });
});

describe("default language", () => {
  const store = (v) => ({ getItem: () => v });
  it("is English with empty storage", () => expect(readStoredLang(store(null))).toBe("en"));
  it("is English when storage is unavailable", () =>
    expect(
      readStoredLang({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("en"));
  it("honours a stored FR preference", () => expect(readStoredLang(store("fr"))).toBe("fr"));
  it("ignores invalid stored values", () => expect(readStoredLang(store("de"))).toBe("en"));
});
