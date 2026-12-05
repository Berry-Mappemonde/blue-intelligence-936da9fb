import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertSameOriginRead } from "../../api";

// The public app is read-only: the API client refuses any non-GET request
// before it leaves the browser. A control that only exists to POST can
// therefore never work, so it must not be shown to visitors.
describe("no dead mutation controls on the public map", () => {
  it("the API client refuses POST, so an enrich call could never succeed", () => {
    expect(() => assertSameOriginRead({ url: "/projects/p1/enrich", method: "post" })).toThrow();
  });

  it("project popups carry no Refresh / Re-extract button", () => {
    const layer = readFileSync("src/bi/components/map/useProjectsLayer.jsx", "utf8");
    expect(layer).not.toMatch(/__biEnrich|popup-project-enrich-btn|projectEnrich/);
  });

  it("the app registers no enrich handlers on window", () => {
    const app = readFileSync("src/bi/App.jsx", "utf8");
    expect(app).not.toMatch(/__biEnrich/);
    expect(app).not.toMatch(/\/enrich/);
  });
});
