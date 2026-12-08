import {
  createPartnerRelay,
  upstreamGet,
  sharedStore,
  type Fetcher,
  type UpstreamText,
} from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import {
  SCIX_ROWS,
  SCIX_SORTS,
  SCIX_TTL_SECONDS,
  buildScixAdsPlan,
  normalizeSciXRequest,
  parseSciX,
  type SciXSort,
} from "./scix";

const SCIX_ORIGIN = "https://api.adsabs.harvard.edu";

/** Server-only. Reads process.env.ADS_API_TOKEN and never logs or returns the value. */
function adsToken(): string | undefined {
  const value = process.env["ADS_API_TOKEN"];
  if (typeof value !== "string") return undefined;
  const token = value.trim();
  return token ? token : undefined;
}
export function scixAdsUrl(q: string, sort: SciXSort = "relevance") {
  const params = new URLSearchParams({
    q,
    fl: "bibcode,title,author,year,doi,citation_count",
    rows: String(SCIX_ROWS),
    sort: SCIX_SORTS[sort],
  });
  return `${SCIX_ORIGIN}/v1/search/query?${params}`;
}
export function scixUpstreamUrl(keyword: string) {
  const query = buildScixAdsPlan({ keyword })[0];
  if (!query) throw new PartnerError("INVALID_INPUT", 400, "SciX query was empty");
  return scixAdsUrl(query);
}

export const createSciXRelay = (store: RelayStore, fetcher?: Fetcher, now?: () => number) =>
  createPartnerRelay(
    {
      source: "NASA SciX (ADS)",
      normalize: normalizeSciXRequest,
      ttlSeconds: () => SCIX_TTL_SECONDS,
      timeoutMs: 15000,
      run: async (query, fetchImpl, signal) => {
        const token = adsToken();
        if (!token)
          throw new PartnerError(
            "AUTH_UNCONFIGURED",
            401,
            "SciX credentials are not configured",
            query.searchUrl,
          );
        const plan = buildScixAdsPlan({
          keyword: query.keyword,
          ...(typeof query.lat === "number" && typeof query.lon === "number"
            ? { lat: query.lat, lon: query.lon }
            : {}),
          scope: query.scope,
          theme: query.theme,
          userKeyword: query.userKeyword,
        });
        if (plan.length === 0)
          throw new PartnerError("INVALID_INPUT", 400, "SciX query was empty", query.searchUrl);
        let parsed: ReturnType<typeof parseSciX> | null = null;
        let sourceUrl = "";
        for (const adsQuery of plan) {
          const url = scixAdsUrl(adsQuery, query.sort);
          if (
            new URL(url).origin !== SCIX_ORIGIN ||
            new URL(url).pathname !== "/v1/search/query" ||
            new URL(url).searchParams.get("sort") !== SCIX_SORTS[query.sort]
          )
            throw new PartnerError(
              "PATH_NOT_ALLOWED",
              500,
              "Upstream path not allowlisted",
              query.searchUrl,
            );
          let response: UpstreamText;
          try {
            response = await upstreamGet(fetchImpl, url, {
              origin: SCIX_ORIGIN,
              accept: "application/json",
              maxBytes: 1_000_000,
              signal,
              allow: [401],
              source: "SciX",
              authorization: `Bearer ${token}`,
            });
          } catch (error) {
            if (error instanceof PartnerError)
              throw new PartnerError(error.code, error.status, error.message, query.searchUrl);
            throw error;
          }
          if (response.text.includes(token))
            throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response", query.searchUrl);
          if (response.status === 401)
            throw new PartnerError(
              "UPSTREAM_AUTH",
              401,
              "SciX rejected the API token",
              query.searchUrl,
            );
          parsed = parseSciX(JSON.parse(response.text));
          sourceUrl = url;
          // A zero hit widens to the coast. It never falls through to an unconstrained citation sort.
          if (parsed.numFound > 0 && parsed.papers.length > 0) break;
        }
        if (!parsed)
          throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response", query.searchUrl);
        return {
          ...parsed,
          outcome: parsed.numFound === 0 ? "empty" : "ok",
          query: {
            preset: query.preset,
            keyword: query.keyword,
            userKeyword: query.userKeyword,
            scope: query.scope,
            theme: query.theme,
            sort: query.sort,
          },
          searchUrl: query.searchUrl,
          source: sourceUrl,
          attribution: "NASA SciX (ADS)",
        };
      },
    },
    store,
    fetcher,
    now,
  );

let relay: ReturnType<typeof createSciXRelay> | undefined;
export const scixRelay = (request: Request) => (relay ??= createSciXRelay(sharedStore()))(request);
