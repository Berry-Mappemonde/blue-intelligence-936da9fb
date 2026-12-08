import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { sargassumAfaiRelay } = await import("@/lib/sargassum-relay.server");
  return sargassumAfaiRelay(request);
};

export const Route = createFileRoute("/api/sargassum-afai")({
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
