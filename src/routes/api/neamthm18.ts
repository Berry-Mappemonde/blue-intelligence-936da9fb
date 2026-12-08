import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { neamRelay } = await import("@/lib/tsunami-live-relays.server");
  return neamRelay(request);
};
export const Route = createFileRoute("/api/neamthm18")({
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
