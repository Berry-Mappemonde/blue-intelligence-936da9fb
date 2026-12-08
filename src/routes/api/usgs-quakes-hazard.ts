import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { hazardQuakeRelay } = await import("@/lib/tsunami-relays.server");
  return hazardQuakeRelay(request);
};
export const Route = createFileRoute("/api/usgs-quakes-hazard")({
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
