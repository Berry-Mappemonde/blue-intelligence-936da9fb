import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { hypoxiaRelay } = await import("@/lib/hypoxia-relay.server");
  return hypoxiaRelay(request);
};

export const Route = createFileRoute("/api/hypoxia")({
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
