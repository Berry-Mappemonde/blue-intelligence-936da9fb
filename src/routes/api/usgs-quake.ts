import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { quakeDetailRelay } = await import("@/lib/tsunami-relays.server");
  return quakeDetailRelay(request);
};
export const Route = createFileRoute("/api/usgs-quake")({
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
