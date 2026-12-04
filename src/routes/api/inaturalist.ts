import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { inaturalistRelay } = await import("@/lib/inaturalist-relay.server");
  return inaturalistRelay(request);
};

export const Route = createFileRoute("/api/inaturalist")({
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
