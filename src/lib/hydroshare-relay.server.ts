import { createPartnerRelay, upstreamGet, sharedStore, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import {
  HS_MAX_PAGES,
  HS_ORIGIN,
  HS_TTL_SECONDS,
  hsPageUrl,
  hsSearchUrl,
  normalizeHydroShareRequest,
  parseHydroSharePage,
  selectResources,
} from "./hydroshare";

export const createHydroShareRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay(
    {
      source: "CUAHSI HydroShare",
      normalize: normalizeHydroShareRequest,
      ttlSeconds: () => HS_TTL_SECONDS,
      timeoutMs: 25000,
      run: async (q, f, signal) => {
        // Spatial search is disabled upstream: keyword pages (explicit, never upstream `next` URLs), then a local coverage filter.
        const results: Record<string, unknown>[] = [],
          pages: string[] = [];
        let truncated = false;
        for (const kw of q.keywords) {
          for (let page = 1; ; page++) {
            if (pages.length >= HS_MAX_PAGES) {
              truncated = true;
              break;
            }
            const url = hsPageUrl(kw, page);
            const r = await upstreamGet(f, url, {
              origin: HS_ORIGIN,
              accept: "application/json",
              maxBytes: 2_000_000,
              signal,
              source: "HydroShare",
            });
            const p = parseHydroSharePage(JSON.parse(r.text));
            pages.push(url);
            results.push(...p.results);
            if (!p.hasNext) break;
          }
          if (truncated) break;
        }
        return {
          ...selectResources(results, q.bbox),
          pagesFetched: pages.length,
          truncated,
          query: { preset: q.preset, keywords: q.keywords, bbox: q.bbox },
          searchUrl: hsSearchUrl(q.keywords[0]!),
          source: pages[0],
          attribution: "CUAHSI HydroShare",
        };
      },
    },
    store,
    fetcher,
    now,
  );
let relay: ReturnType<typeof createHydroShareRelay> | undefined;
export const hydroShareRelay = (request: Request) =>
  (relay ??= createHydroShareRelay(sharedStore()))(request);
