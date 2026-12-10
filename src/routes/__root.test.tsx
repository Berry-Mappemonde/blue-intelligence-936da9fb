import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { buttonVariants } from "@/components/ui/button";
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

describe("thème sombre du document", () => {
  it("pose la classe dark sur <html> pour que les boutons d'export ne soient pas blancs au repos", () => {
    const { shellComponent: Shell } = RootRoute.options as unknown as {
      shellComponent: (props: { children?: ReactNode }) => ReactElement;
    };
    const html = renderToStaticMarkup(<Shell>{null}</Shell>);
    expect(html).toMatch(/<html\b[^>]*\bclass="dark"/);
    // These variants keep their semantic tokens. Readable contrast comes from
    // the dark palette, not from a one-off colour on each export button.
    expect(buttonVariants({ variant: "outline", size: "sm" })).toContain("bg-background");
    expect(buttonVariants({ variant: "secondary" })).toContain("text-secondary-foreground");
    expect(buttonVariants({ variant: "secondary" })).toContain("bg-secondary");
  });
});
