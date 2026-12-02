import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("matches the public pages and keeps the AI brief route off the catch-all", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of ["/about", "/methods", "/data-licences", "/ai-disclosure"]) {
      expect(router.matchRoutes(path).at(-1)?.routeId).toBe(path);
    }
    expect(router.matchRoutes("/api/ai-brief").at(-1)?.routeId).toBe("/api/ai-brief");
    expect(router.matchRoutes("/api/ai-brief").at(-1)?.routeId).not.toBe("/api/$");
  });
});
