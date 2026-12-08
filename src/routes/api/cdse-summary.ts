import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { cdseSummaryRelay } = await import("@/lib/eo-summary-route.server");
  return cdseSummaryRelay(request);
};

export const Route = createFileRoute("/api/cdse-summary")({
  server: {
    handlers: {
      GET: handle,
      HEAD: handle,
      POST: handle,
      PUT: handle,
      PATCH: handle,
      DELETE: handle,
      OPTIONS: handle,
    },
  },
});
