import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { fieldKitRelay } = await import("@/lib/fieldkit-relay.server");
  return fieldKitRelay(request);
};
export const Route = createFileRoute("/api/fieldkit")({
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
