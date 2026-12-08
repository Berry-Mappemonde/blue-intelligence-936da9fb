import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { nasaSummaryRelay } = await import("@/lib/eo-summary-route.server");
  return nasaSummaryRelay(request);
};

export const Route = createFileRoute("/api/nasa-summary")({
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
