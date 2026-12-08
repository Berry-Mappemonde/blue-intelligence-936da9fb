import { createFileRoute } from "@tanstack/react-router";
const handle = async ({ request }: { request: Request }) => {
  const { nceiTsunamiRelay } = await import("@/lib/tsunami-relays.server");
  return nceiTsunamiRelay(request);
};
export const Route = createFileRoute("/api/ncei-tsunamis")({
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
