import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { sargassumForcingRelay } = await import("@/lib/sargassum-relay.server");
  return sargassumForcingRelay(request);
};

export const Route = createFileRoute("/api/sargassum-forcing")({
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
