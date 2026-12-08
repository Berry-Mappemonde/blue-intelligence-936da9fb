import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { usgsProxy } = await import("@/lib/usgs-proxy.server");
  return usgsProxy(request);
};
export const Route = createFileRoute("/api/usgs-proxy")({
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
