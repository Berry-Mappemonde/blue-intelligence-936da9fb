import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { aeronetRelay } = await import("@/lib/sal-dust-relay.server");
  return aeronetRelay(request);
};

export const Route = createFileRoute("/api/aeronet")({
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
