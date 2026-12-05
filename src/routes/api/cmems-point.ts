import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { cmemsPointRelay } = await import("@/lib/cmems-point-route.server");
  return cmemsPointRelay(request);
};

export const Route = createFileRoute("/api/cmems-point")({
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
