import { isAllowlistedEoHost } from "./bi-relay-policy";
import { queryCdseCoastalSummary } from "./cdse-relay.server";
import { queryNasaCoastalSummary } from "./nasa-relay.server";
import { createCloudRelayStore } from "./relay-store.server";
import type { RelayStore } from "./relay-store";

const TTL_SECONDS = 24 * 60 * 60;
const queries = { cdse: queryCdseCoastalSummary, nasa: queryNasaCoastalSummary };
type Provider = keyof typeof queries;
type Summary = Awaited<ReturnType<(typeof queries)[Provider]>>;
type PublishedSummary = { body: Summary; cacheForSeconds: number | null };

export function createEoSummaryRelay(
  provider: Provider,
  store: RelayStore,
  fetchImpl: typeof fetch = fetch,
) {
  const pending = new Map<string, Promise<PublishedSummary>>();
  const allowedFetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      !isAllowlistedEoHost(url.hostname)
    ) {
      throw new Error("Earth observation upstream is not allowlisted");
    }
    return fetchImpl(input, { ...init, redirect: "manual" });
  };

  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      return Response.json(
        { error: "method_not_allowed" },
        { status: 405, headers: { Allow: "GET" } },
      );
    }
    const params = new URL(request.url).searchParams;
    const rawLat = params.get("lat");
    const rawLon = params.get("lon");
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
    if (
      [...params].length !== 2 ||
      !decimal.test(rawLat ?? "") ||
      !decimal.test(rawLon ?? "") ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      return Response.json({ error: "invalid_coordinates" }, { status: 400 });
    }
    const key = `eo-summary-v1:${provider}:${lat}:${lon}`;
    const hit = await store.get(key);
    if (hit && hit.expires > Date.now()) {
      const headers = new Headers(hit.headers);
      headers.set(
        "Cache-Control",
        `public, max-age=${Math.floor((hit.expires - Date.now()) / 1000)}`,
      );
      headers.set("X-BI-Cache-Scope", store.scope);
      return new Response(hit.text, { status: hit.status, headers });
    }

    let work = pending.get(key);
    if (!work) {
      work = (async () => {
        const summary = await queries[provider](lat, lon, { fetchImpl: allowedFetch });
        const published = publishEoSummary(summary);
        if (published.cacheForSeconds !== null) {
          await store.set(key, {
            text: JSON.stringify(published.body),
            headers: [["Content-Type", "application/json"]],
            status: 200,
            expires: Date.now() + published.cacheForSeconds * 1000,
          });
        }
        return published;
      })().finally(() => pending.delete(key));
      pending.set(key, work);
    }
    const published = await work;
    return Response.json(published.body, {
      headers: {
        "Cache-Control":
          published.cacheForSeconds !== null
            ? `public, max-age=${published.cacheForSeconds}`
            : "no-store",
        "X-BI-Cache-Scope": store.scope,
      },
    });
  };
}

function publishEoSummary(summary: Summary): PublishedSummary {
  const cacheable = summary.status !== "unavailable" || summary.reason === "cloud_cover";
  if ("statisticsFailed" in summary && summary.statisticsFailed) {
    const { statisticsFailed: _failed, ...body } = summary;
    return { body, cacheForSeconds: null };
  }
  return { body: summary, cacheForSeconds: cacheable ? TTL_SECONDS : null };
}

const store = createCloudRelayStore();
export const cdseSummaryRelay = createEoSummaryRelay("cdse", store);
export const nasaSummaryRelay = createEoSummaryRelay("nasa", store);
