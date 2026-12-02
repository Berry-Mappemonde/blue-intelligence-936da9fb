import { createPartnerRelay, upstreamGet, sharedStore, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import { SCIX_ROWS, SCIX_TTL_SECONDS, normalizeSciXRequest, parseSciX } from "./scix";

const SCIX_ORIGIN = "https://api.adsabs.harvard.edu";

/** Server-only. Reads process.env.ADS_API_TOKEN and never logs or returns the value. */
function adsToken(): string | undefined {
  const value = process.env["ADS_API_TOKEN"];
  if (typeof value !== "string") return undefined;
  const token = value.trim();
  return token ? token : undefined;
}
export function scixUpstreamUrl(keyword: string) {
  const params = new URLSearchParams({
    q: `"${keyword}"`,
    fl: "bibcode,title,author,year,doi,citation_count",
    rows: String(SCIX_ROWS),
    sort: "citation_count desc",
  });
  return `${SCIX_ORIGIN}/v1/search/query?${params}`;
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
        const url = scixUpstreamUrl(query.keyword);
        if (new URL(url).origin !== SCIX_ORIGIN || new URL(url).pathname !== "/v1/search/query")
          throw new PartnerError(
            "PATH_NOT_ALLOWED",
            500,
            "Upstream path not allowlisted",
            query.searchUrl,
          );
        const response = await upstreamGet(fetchImpl, url, {
          origin: SCIX_ORIGIN,
          accept: "application/json",
          maxBytes: 1_000_000,
          signal,
          allow: [401],
          source: "SciX",
          authorization: `Bearer ${token}`,
        }).catch((error) => {
          if (error instanceof PartnerError)
            throw new PartnerError(error.code, error.status, error.message, query.searchUrl);
          throw error;
        });
        if (response.text.includes(token))
          throw new PartnerError("PARSE_FAILURE", 502, "Invalid SciX response", query.searchUrl);
        if (response.status === 401)
          throw new PartnerError(
            "UPSTREAM_AUTH",
            401,
            "SciX rejected the API token",
            query.searchUrl,
          );
        const parsed = parseSciX(JSON.parse(response.text));
        return {
          ...parsed,
          outcome: parsed.numFound === 0 ? "empty" : "ok",
          query: { preset: query.preset, keyword: query.keyword },
          searchUrl: query.searchUrl,
          source: url,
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
