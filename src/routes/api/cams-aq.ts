import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { camsAqRelay } = await import("@/lib/sal-dust-relay.server");
  return camsAqRelay(request);
};

export const Route = createFileRoute("/api/cams-aq")({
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
