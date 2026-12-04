import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { macrostratRelay } = await import("@/lib/macrostrat-relay.server");
  return macrostratRelay(request);
};

export const Route = createFileRoute("/api/macrostrat")({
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
