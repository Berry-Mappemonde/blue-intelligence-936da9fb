import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { quakeRelay } = await import("@/lib/geo-relays.server");
  return quakeRelay(request);
};
export const Route = createFileRoute("/api/usgs-quakes")({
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
