import { createFileRoute } from "@tanstack/react-router";
import { proxyToUpstream } from "@/lib/upstream-proxy.server";

const handle = ({ request }: { request: Request }) => proxyToUpstream(request);

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle },
  },
});
