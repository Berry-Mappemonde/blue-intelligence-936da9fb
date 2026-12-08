import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { proxyToUpstream } = await import("@/lib/upstream-proxy.server");
  return proxyToUpstream(request);
};

export const Route = createFileRoute("/tiles/$")({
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
