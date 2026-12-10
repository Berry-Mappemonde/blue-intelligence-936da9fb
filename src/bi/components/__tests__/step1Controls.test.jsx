import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Legend from "../Legend";
import OrganizationFilter from "../OrganizationFilter";
import { sortOrganizations } from "../../lib/organizationSort";
import { productProvenance } from "../../lib/climatologyProvenance";
import { makeT } from "../../i18n";
import { assertSameOriginRead } from "../../api";

afterEach(cleanup);
const funders = {
  total: 32,
  funders: [
    { name: "Zeta Foundation", count: 3 },
    { name: "Alpha Ocean", count: 10 },
    { name: "Beta Foundation", count: 19 },
  ],
};

describe("organization sort and selection", () => {
  it("alphabetical order is A–Z", () =>
    expect(sortOrganizations(funders.funders).map((f) => f.name)).toEqual([
      "Alpha Ocean",
      "Beta Foundation",
      "Zeta Foundation",
    ]));
  it("most-projects order descends by concrete project counts", () =>
    expect(sortOrganizations(funders.funders, "most-projects").map((f) => f.count)).toEqual([
      19, 10, 3,
    ]));
  it("ties sort alphabetically without changing source data", () => {
    const rows = [
      { name: "Zulu", count: 3 },
      { name: "Alpha", count: 3 },
    ];
    expect(sortOrganizations(rows, "most-projects").map((f) => f.name)).toEqual(["Alpha", "Zulu"]);
    expect(rows[0].name).toBe("Zulu");
  });
  it.each(["en", "fr"])("sort toggles preserve working selection in %s", (lang) => {
    const onChange = vi.fn();
    render(
      <OrganizationFilter
        t={makeT(lang)}
        lang={lang}
        funders={funders}
        value="All"
        onChange={onChange}
      />,
    );
    const values = () =>
      screen
        .getAllByRole("option")
        .slice(1)
        .map((o) => o.dataset.value);
    fireEvent.click(screen.getByTestId("org-filter-select"));
    fireEvent.click(screen.getByTestId("org-sort-most-projects"));
    expect(values()).toEqual(["Beta Foundation", "Alpha Ocean", "Zeta Foundation"]);
    fireEvent.click(screen.getByRole("option", { name: /^Beta Foundation/ }));
    expect(onChange).toHaveBeenCalledWith("Beta Foundation");
    fireEvent.click(screen.getByTestId("org-filter-select"));
    expect(screen.getByTestId("org-sort-most-projects")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("org-sort-alphabetical"));
    expect(values()).toEqual(["Alpha Ocean", "Beta Foundation", "Zeta Foundation"]);
  });
});

describe("legend startup policy", () => {
  it("starts collapsed and can be opened and closed", () => {
    render(
      <Legend t={makeT("en")}>
        <span>Source entries</span>
      </Legend>,
    );
    const button = screen.getByRole("button");
    const content = screen.getByText("Source entries");
    expect(content).not.toBeVisible();
    fireEvent.click(button);
    expect(content).toBeVisible();
    fireEvent.click(button);
    expect(content).not.toBeVisible();
  });
});

describe("product-specific climatology provenance", () => {
  const meta = {
    period: "1980-2020",
    products: {
      wind: { period: "1994-2020" },
      wave: { period: "1993-2019" },
      current: { period: "1993-2016" },
      cyclone: { period: "1980-present" },
    },
  };
  it.each([
    ["wind", "1994-2020"],
    ["wave", "1993-2019"],
    ["current", "1993-2016"],
    ["cyclones", "1980-present"],
  ])("uses %s source period %s, not the global label", (key, period) =>
    expect(productProvenance(meta, key).period).toBe(period),
  );
  it("unknown product periods never borrow the global period", () =>
    expect(productProvenance({ period: "1980-2020" }, "wind").period).toBeNull());
  it("wind-average never borrows the wind-rose period", () => {
    const average = {
      ...meta,
      snapshot: { wind_stat: "average" },
      provenance: { wind_average: "CMEMS monthly average" },
    };
    expect(productProvenance(average, "wind").period).toBeNull();
    expect(productProvenance(average, "wind").source).toBe("CMEMS monthly average");
  });
});

describe("client relay boundary", () => {
  it.each([
    "https://blueintelligence.online/api/marinas",
    "//blueintelligence.online/api/marinas",
    "\\\\blueintelligence.online/api/marinas",
  ])("rejects browser bypass %s", (url) => expect(() => assertSameOriginRead({ url })).toThrow());
  it("rejects absolute base override", () =>
    expect(() =>
      assertSameOriginRead({ url: "/marinas", baseURL: "https://blueintelligence.online" }),
    ).toThrow());
  it("accepts same-origin reads", () =>
    expect(assertSameOriginRead({ url: "/marinas", baseURL: "/api", method: "get" }).url).toBe(
      "/marinas",
    ));
});
