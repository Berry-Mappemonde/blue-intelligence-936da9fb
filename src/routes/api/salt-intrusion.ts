import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { saltIntrusionRelay } = await import("@/lib/salt-intrusion-relay.server");
  return saltIntrusionRelay(request);
};

export const Route = createFileRoute("/api/salt-intrusion")({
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
