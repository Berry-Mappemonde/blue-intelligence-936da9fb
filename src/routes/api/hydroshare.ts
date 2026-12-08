import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { hydroShareRelay } = await import("@/lib/hydroshare-relay.server");
  return hydroShareRelay(request);
};
export const Route = createFileRoute("/api/hydroshare")({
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
