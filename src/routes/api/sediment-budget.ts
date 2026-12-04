import { createFileRoute } from "@tanstack/react-router";

const handle = async ({ request }: { request: Request }) => {
  const { sedimentRelay } = await import("@/lib/sediment-relay.server");
  return sedimentRelay(request);
};

export const Route = createFileRoute("/api/sediment-budget")({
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
