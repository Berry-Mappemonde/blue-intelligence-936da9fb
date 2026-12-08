import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { stationRelay } = await import("@/lib/geo-relays.server");
  return stationRelay(request);
};
export const Route = createFileRoute("/api/earthscope-stations")({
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
