import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { coastWatchChlRelay } = await import("@/lib/coastwatch-chl-relay.server");
  return coastWatchChlRelay(request);
};

export const Route = createFileRoute("/api/coastwatch-chl")({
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
