import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import SciX from "../SciX";

const place = { lat: 40.58, lon: -74.1, name: "Great Kills Harbor" };
const paper = {
  bibcode: "2020NatGe..13..123A",
  title: "A tidal paper",
  authors: ["Rivera, A."],
  year: 2020,
  doi: "10.1038/s41561-020-1234-5",
  citation_count: 4,
  url: "https://scixplorer.org/abs/2020NatGe..13..123A",
};
const bare = {
  ...paper,
  bibcode: "2021JGRC..126..456B",
  title: "No counts",
  doi: null,
  citation_count: null,
  url: "https://scixplorer.org/abs/2021JGRC..126..456B",
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mock(body, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("renders at most the returned papers with SciX and DOI links", async () => {
  const fetcher = mock({
    outcome: "ok",
    papers: [paper, bare],
    searchUrl: "https://scixplorer.org/search?q=New+York",
    fetchedAt: "2026-12-02T12:00:00.000Z",
    source: "https://api.adsabs.harvard.edu/v1/search/query",
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  });
  const view = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(view.getAllByTestId("scix-paper")).toHaveLength(2));
  expect(view.getByRole("link", { name: /A tidal paper/ }).getAttribute("href")).toBe(paper.url);
  expect(view.getByRole("link", { name: paper.doi }).getAttribute("href")).toBe(
    `https://doi.org/${paper.doi}`,
  );
  expect(view.getByText(/citations: —/)).toBeTruthy();
  expect(view.getByTestId("place-section-papers").dataset.outcome).toBe("ok");
  expect(String(fetcher.mock.calls[0][0]).startsWith("/api/scix?")).toBe(true);
  expect(String(fetcher.mock.calls[0][0])).not.toContain("adsabs");
  expect(view.getByTestId("scix-source").getAttribute("href")).toBe("https://scixplorer.org");
});

it("keeps an empty match distinct from a missing token and a rate limit", async () => {
  mock({
    outcome: "empty",
    papers: [],
    numFound: 0,
    searchUrl: "https://scixplorer.org/search?q=New+York",
    cache: { stale: false },
  });
  const empty = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() =>
    expect(empty.getByTestId("place-section-papers").dataset.outcome).toBe("empty"),
  );
  expect(empty.getByTestId("scix-search").getAttribute("href")).toContain("scixplorer.org/search");
  expect(empty.queryByTestId("scix-paper")).toBeNull();
  cleanup();
  mock(
    {
      error: { code: "AUTH_UNCONFIGURED", message: "SciX credentials are not configured" },
      searchUrl: "https://scixplorer.org/search?q=New+York",
    },
    401,
  );
  const missing = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() =>
    expect(missing.getByTestId("place-section-papers").dataset.outcome).toBe("unconfigured"),
  );
  expect(missing.getByText(/not configured on the server/)).toBeTruthy();
  expect(missing.getByTestId("scix-search").getAttribute("href")).toBe(
    "https://scixplorer.org/search?q=New+York",
  );
  cleanup();
  mock(
    {
      error: { code: "UPSTREAM_AUTH", message: "SciX rejected the API token" },
      searchUrl: "https://scixplorer.org/search?q=New+York",
    },
    401,
  );
  const rejected = render(<SciX place={place} preset="nyc" lang="fr" title="Publications" />);
  await waitFor(() =>
    expect(rejected.getByTestId("place-section-papers").dataset.outcome).toBe("unauthorized"),
  );
  expect(rejected.getByText(/refusé les identifiants/)).toBeTruthy();
  cleanup();
  mock(
    {
      error: { code: "RATE_LIMIT", message: "SciX rate limit reached" },
      searchUrl: "https://scixplorer.org/search?q=New+York",
    },
    429,
  );
  const limited = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() =>
    expect(limited.getByTestId("place-section-papers").dataset.outcome).toBe("rate-limit"),
  );
  expect(limited.getByText(/rate limit reached/)).toBeTruthy();
  expect(limited.getByTestId("scix-search")).toBeTruthy();
});

function papers(count) {
  return Array.from({ length: count }, (_, index) => ({
    bibcode: `2020NatGe..13.${String(index).padStart(4, "0")}A`,
    title: index === 0 ? "Zebra tides" : index === 1 ? "Alpha harbor" : `Paper ${index}`,
    authors: index === 1 ? ["Chen, B."] : ["Rivera, A."],
    year: 2000 + index,
    doi: index === 0 ? "10.1038/s41561-020-1234-5" : null,
    citation_count: index,
    url: `https://scixplorer.org/abs/2020NatGe..13.${String(index).padStart(4, "0")}A`,
  }));
}

it("shows five papers, then all, and filters without leaving the relay", async () => {
  const fetcher = mock({
    outcome: "ok",
    papers: papers(6),
    searchUrl: "https://scixplorer.org/search?q=Great+Kills+Harbor",
    fetchedAt: "2026-12-02T12:00:00.000Z",
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  });
  const view = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  await waitFor(() => expect(view.getAllByTestId("scix-paper")).toHaveLength(5));
  const toggle = view.getByTestId("scix-toggle");
  expect(toggle.textContent).toBe("Show all (6)");
  fireEvent.click(toggle);
  expect(view.getAllByTestId("scix-paper")).toHaveLength(6);
  expect(toggle.textContent).toBe("Show fewer");
  fireEvent.click(toggle);
  expect(view.getAllByTestId("scix-paper")).toHaveLength(5);
  fireEvent.change(view.getByTestId("scix-search-input"), { target: { value: "Alpha" } });
  expect(view.getAllByTestId("scix-paper")).toHaveLength(1);
  expect(view.getByText(/Alpha harbor/)).toBeTruthy();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0][0])).toContain("scope=exact");
  expect(String(fetcher.mock.calls[0][0])).toContain("q=Great+Kills+Harbor");
  expect(String(fetcher.mock.calls[0][0])).not.toContain("adsabs");
});

it("re-queries through /api/scix for scope, theme, sort and a submitted keyword", async () => {
  const fetcher = mock({
    outcome: "ok",
    papers: papers(2),
    searchUrl: "https://scixplorer.org/search?q=Great+Kills+Harbor",
    fetchedAt: "2026-12-02T12:00:00.000Z",
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  });
  const view = render(<SciX place={place} preset="world" lang="fr" title="Publications" />);
  await waitFor(() => expect(view.getAllByTestId("scix-paper")).toHaveLength(2));
  expect(view.getByTestId("scix-scope-exact").textContent).toBe("Lieu exact");
  expect(view.getByTestId("scix-search").textContent).toContain(
    "Ouvrir la recherche complète sur SciX",
  );
  fireEvent.click(view.getByTestId("scix-scope-region"));
  fireEvent.click(view.getByTestId("scix-theme-tides"));
  fireEvent.change(view.getByTestId("scix-sort"), { target: { value: "cited" } });
  fireEvent.change(view.getByTestId("scix-search-input"), { target: { value: "microplastic" } });
  fireEvent.click(view.getByTestId("scix-search-submit"));
  await waitFor(() => {
    const latest = String(fetcher.mock.calls.at(-1)[0]);
    expect(latest).toContain("scope=region");
    expect(latest).toContain("theme=tides");
    expect(latest).toContain("sort=cited");
    expect(latest).toContain("keyword=microplastic");
    expect(latest).toContain("q=Great+Kills+Harbor");
    expect(latest.startsWith("/api/scix?")).toBe(true);
    expect(latest).not.toContain("adsabs");
  });
  fireEvent.change(view.getByTestId("scix-search-input"), { target: { value: "" } });
  await waitFor(() => expect(view.getAllByTestId("scix-paper")).toHaveLength(2));
  const beforeTitle = fetcher.mock.calls.length;
  fireEvent.change(view.getByTestId("scix-sort"), { target: { value: "title" } });
  expect(fetcher.mock.calls.length).toBe(beforeTitle);
  const titles = view.getAllByTestId("scix-paper").map((item) => item.textContent);
  expect(titles[0]).toContain("Alpha harbor");
  expect(titles[1]).toContain("Zebra tides");
  fireEvent.change(view.getByTestId("scix-sort"), { target: { value: "newest" } });
  await waitFor(() => expect(String(fetcher.mock.calls.at(-1)[0])).toContain("sort=newest"));
});

it("copies a citation and confirms it in French", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  mock({
    outcome: "ok",
    papers: papers(1),
    searchUrl: "https://scixplorer.org/search?q=Great+Kills+Harbor",
    fetchedAt: "2026-12-02T12:00:00.000Z",
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  });
  const view = render(<SciX place={place} preset="nyc" lang="fr" title="Publications" />);
  await waitFor(() => expect(view.getByTestId("scix-copy")).toBeTruthy());
  expect(view.getByTestId("scix-copy").textContent).toContain("Copier la citation");
  fireEvent.click(view.getByTestId("scix-copy"));
  await waitFor(() => expect(view.getByTestId("scix-copy").textContent).toContain("Copié"));
  expect(writeText).toHaveBeenCalledWith(
    "Rivera, A. (2000). Zebra tides. https://doi.org/10.1038/s41561-020-1234-5",
  );
  expect(view.getByText(/citations : 0/)).toBeTruthy();
});

it("renders a subscript in a SciX title and does not inject HTML", async () => {
  const hostile =
    'PM <SUB>2.5</SUB> <SUP>14</SUP> <img src=x onerror="alert(1)"><script>alert(1)</script>';
  mock({
    outcome: "ok",
    papers: [{ ...paper, title: hostile }],
    searchUrl: "https://scixplorer.org/search?q=New+York",
    fetchedAt: "2026-12-02T12:00:00.000Z",
    attribution: "NASA SciX (ADS)",
    cache: { stale: false },
  });
  const view = render(<SciX place={place} preset="nyc" lang="en" title="Papers" />);
  const link = await view.findByRole("link", { name: /PM/ });
  expect(link.querySelector("sub")?.textContent).toBe("2.5");
  expect(link.querySelector("sup")?.textContent).toBe("14");
  expect(link.querySelector("img")).toBeNull();
  expect(link.querySelector("script")).toBeNull();
  expect(link.innerHTML.toLowerCase()).not.toContain("<img");
  expect(link.innerHTML.toLowerCase()).not.toContain("<script");
  expect(link.innerHTML).not.toContain("<SUB>");
  expect(link.textContent).toContain("2.5");
  expect(link.textContent).not.toContain("<SUB>");
  expect(link.textContent).not.toContain("</SUB>");
});
