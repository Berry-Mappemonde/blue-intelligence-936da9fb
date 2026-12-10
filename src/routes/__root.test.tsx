import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Route as RootRoute } from "@/routes/__root";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    HeadContent: () => null,
    Scripts: () => null,
  };
});

describe("document theme", () => {
  it("does not put the global dark class on <html>", () => {
    // `.dark` flips --accent-foreground to near-white while hover:bg-accent stays
    // Meridian blue, which drops hover text on about 45 ghost and outline buttons
    // from 5.55:1 to 3.07:1. Export buttons get their own surface instead
    // (src/bi/components/exportButtonClass.js).
    const { shellComponent: Shell } = RootRoute.options as unknown as {
      shellComponent: (props: { children?: ReactNode }) => ReactElement;
    };
    const html = renderToStaticMarkup(<Shell>{null}</Shell>);
    expect(html).toMatch(/<html\b[^>]*\blang="en"/);
    expect(html).not.toMatch(/<html\b[^>]*\bclass="[^"]*\bdark\b/);
  });
});
