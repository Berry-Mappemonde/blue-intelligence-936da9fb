import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PlaceExports from "../PlaceExports";
import { MatlabExport } from "../TsunamiScreening";
import { EXPORT_BUTTON_CLASS } from "../exportButtonClass";

const place = {
  id: "port:sanjuan",
  type: "port",
  name: "San Juan Harbor",
  lat: 18.4655,
  lon: -66.1057,
  bbox: [-66.2, 18.3, -66.0, 18.5],
  selectionSource: "map",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// WCAG 2.x relative luminance and contrast ratio.
function luminance([r, g, b]) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const biCss = readFileSync("src/bi/bi.css", "utf8");
function token(name) {
  const m = biCss.match(new RegExp(`--${name}:\\s*(\\d+) (\\d+) (\\d+);`));
  if (!m) throw new Error(`missing --${name} in bi.css`);
  return m.slice(1).map(Number);
}

const classes = (el) => el.className.split(/\s+/);

function expectExportSurface(el) {
  const c = classes(el);
  for (const cls of ["bg-m-raised", "text-m-fg", "hover:bg-m-selected", "hover:text-m-fg"]) {
    expect(c).toContain(cls);
  }
  // The light shadcn surfaces and the accent hover pair must be gone.
  for (const cls of [
    "bg-background",
    "bg-secondary",
    "hover:bg-secondary/80",
    "hover:bg-accent",
    "hover:text-accent-foreground",
    "text-secondary-foreground",
  ]) {
    expect(c).not.toContain(cls);
  }
  // Focus ring stays the default one.
  expect(c).toContain("focus-visible:ring-ring");
}

describe("export buttons are readable at rest on the dark panels", () => {
  it("export surface tokens meet 4.5:1 at rest and on hover", () => {
    const fg = token("m-fg");
    expect(EXPORT_BUTTON_CLASS).toContain("bg-m-raised");
    expect(EXPORT_BUTTON_CLASS).toContain("hover:bg-m-selected");
    expect(contrast(fg, token("m-raised"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(fg, token("m-selected"))).toBeGreaterThanOrEqual(4.5);
  });

  it("MATLAB and notebook downloads on the place card use the export surface", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    render(<PlaceExports place={place} preset="world" lang="en" month={1} />);
    expectExportSurface(screen.getByTestId("matlab-download"));
    expectExportSurface(screen.getByRole("button", { name: "Copernicus CDSE (.ipynb)" }));
    expectExportSurface(screen.getByRole("button", { name: "NASA Earthdata (.ipynb)" }));
    // The AI brief button is not an export: it keeps its variant.
    expect(classes(screen.getByTestId("ai-brief-button"))).toContain("bg-secondary");
  });

  it("the tsunami okada85 MATLAB export is no longer a white outline button", () => {
    render(
      <MatlabExport
        input={null}
        place={place}
        s={{ exportMatlab: "Export MATLAB", openOkada: "okada85.m", noInput: "" }}
        testId="t"
      />,
    );
    const button = screen.getByRole("button", { name: "Export MATLAB" });
    expectExportSurface(button);
    expect(classes(button)).toContain("text-xs");
    expect(classes(button)).toContain("h-8");
  });
});
