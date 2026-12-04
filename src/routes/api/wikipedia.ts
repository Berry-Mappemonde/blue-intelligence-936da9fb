import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { wikipediaRelay } = await import("@/lib/wikipedia-relay.server");
  return wikipediaRelay(request);
};

export const Route = createFileRoute("/api/wikipedia")({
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
