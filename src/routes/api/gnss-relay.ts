import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { gnssRelay } = await import("@/lib/geo-relays.server");
  return gnssRelay(request);
};
export const Route = createFileRoute("/api/gnss-relay")({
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
