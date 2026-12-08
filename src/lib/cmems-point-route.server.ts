import { assertCmemsPointUpstream, cmemsPointCoordinates, RelayError } from "./bi-relay-policy";
import { queryCmemsPointSummary } from "./cmems-relay.server";
import { PartnerError } from "./geo-seismic";
import type { RelayStore } from "./relay-store";
import { createPartnerRelay, sharedStore } from "./partner-relay.server";

export function createCmemsPointRelay(store: RelayStore, fetchImpl?: typeof fetch) {
  return createPartnerRelay(
    {
      source: "Copernicus Marine",
      timeoutMs: 8_000,
      ttlSeconds: () => 86_400,
      normalize: (request) => {
        if (request.method !== "GET") {
          throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Read-only relay: GET only");
        }
        try {
          const { lat, lon } = cmemsPointCoordinates(new URL(request.url));
          return { lat, lon, key: `cmems-point:v2:${lat}:${lon}` };
        } catch (error) {
          if (error instanceof RelayError)
            throw new PartnerError("INVALID_INPUT", 400, error.message);
          throw error;
        }
      },
      run: async ({ lat, lon }, fetcher, signal) => {
        const summary = await queryCmemsPointSummary(lat, lon === 180 ? -180 : lon, {
          fetchImpl: (url, init) =>
            fetcher(assertCmemsPointUpstream(String(url)), {
              ...init,
              signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
            }),
        });
        if (summary.status === "unavailable") {
          throw new PartnerError(
            "UPSTREAM_OUTAGE",
            502,
            "Copernicus Marine point data are unavailable",
          );
        }
        return { ...summary, lon };
      },
    },
    store,
    fetchImpl,
  );
}

let relay: ReturnType<typeof createCmemsPointRelay> | undefined;
export const cmemsPointRelay = (request: Request) =>
  (relay ??= createCmemsPointRelay(sharedStore()))(request);
