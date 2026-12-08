import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { dartRelay } = await import("@/lib/tsunami-live-relays.server");
  return dartRelay(request);
};
export const Route = createFileRoute("/api/dart-buoys")({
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
