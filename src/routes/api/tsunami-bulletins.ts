import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { bulletinsRelay } = await import("@/lib/tsunami-live-relays.server");
  return bulletinsRelay(request);
};
export const Route = createFileRoute("/api/tsunami-bulletins")({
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
