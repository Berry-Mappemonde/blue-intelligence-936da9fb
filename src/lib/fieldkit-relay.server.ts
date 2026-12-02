import { upstreamGet, sharedStore, type Fetcher } from "./partner-relay.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import {
  FIELDKIT_ACTIVE_STATION,
  FIELDKIT_META_TTL,
  FIELDKIT_ORIGIN,
  FIELDKIT_TAIL_TTL,
  assembleFieldKit,
  fieldKitProjectCacheKey,
  fieldKitProjectUrl,
  fieldKitStationUrl,
  fieldKitTailUrl,
  normalizeFieldKitRequest,
  projectStation,
  projectStationIds,
  projectTail,
  type ProjectedStation,
  type ProjectedTail,
} from "./fieldkit";

const STALE_MS = 7 * 86400000;
const TIMEOUT_MS = 20000;

function errorResponse(error: PartnerError) {
  return Response.json(
    {
      error: {
        code: error.code,
        message: error.message,
        source: "FieldKit",
        retryable: error.status === 429 || error.status >= 500,
      },
    },
    {
      status: error.status,
      headers: { "Cache-Control": "no-store", ...(error.status === 405 ? { Allow: "GET" } : {}) },
    },
  );
}
function isStation(value: unknown): value is ProjectedStation {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const text = (key: string) => row[key] === null || typeof row[key] === "string";
  const num = (key: string) => row[key] === null || typeof row[key] === "number";
  return (
    typeof row["id"] === "number" &&
    typeof row["name"] === "string" &&
    typeof row["status"] === "string" &&
    text("lastReadingAt") &&
    text("updatedAt") &&
    text("borough") &&
    text("neighborhood") &&
    text("tidalLabel") &&
    text("depthUnit") &&
    num("lat") &&
    num("lon")
  );
}
function isTail(value: unknown): value is ProjectedTail {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    row["sensorId"] === 44 &&
    (row["value"] === null || typeof row["value"] === "number") &&
    (row["observedAt"] === null || typeof row["observedAt"] === "string")
  );
}
function isIds(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((id) => typeof id === "number" && Number.isInteger(id) && id > 0)
  );
}

interface Part<T> {
  value: T;
  hit: boolean;
  stale: boolean;
  expires: number;
  warning: { code: string; message: string } | null;
}
export function createFieldKitRelay(
  store: RelayStore,
  fetcher: Fetcher = fetch,
  now: () => number = Date.now,
) {
  const pending = new Map<string, Promise<Record<string, unknown>>>();
  async function readThrough<T>(
    key: string,
    ttlSeconds: number,
    load: (signal: AbortSignal) => Promise<T>,
    accept: (value: unknown) => T,
  ): Promise<Part<T>> {
    let existing: RelayEntry | undefined;
    try {
      existing = await store.get(key);
    } catch {
      throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
    }
    const fromCache = (
      entry: RelayEntry,
      hit: boolean,
      stale: boolean,
      warning: Part<T>["warning"],
    ): Part<T> => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(entry.text);
      } catch {
        throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit cache");
      }
      return { value: accept(parsed), hit, stale, expires: entry.expires, warning };
    };
    if (existing && existing.expires > now()) return fromCache(existing, true, false, null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const value = await load(controller.signal);
      const entry: RelayEntry = {
        text: JSON.stringify(value),
        status: 200,
        headers: [["Content-Type", "application/json"]],
        expires: now() + ttlSeconds * 1000,
      };
      try {
        await store.set(key, entry);
      } catch {
        throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
      }
      return { value, hit: false, stale: false, expires: entry.expires, warning: null };
    } catch (error) {
      const failure = controller.signal.aborted
        ? new PartnerError("TIMEOUT", 504, "FieldKit request timed out")
        : error instanceof PartnerError
          ? error
          : error instanceof SyntaxError
            ? new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit response")
            : new PartnerError("UPSTREAM_OUTAGE", 502, "FieldKit is unavailable");
      if (existing && failure.code !== "CACHE_UNAVAILABLE" && now() - existing.expires <= STALE_MS)
        return fromCache(existing, true, true, { code: failure.code, message: failure.message });
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }
  const allow = (url: string, station: number) => {
    if (
      ![fieldKitProjectUrl(), fieldKitStationUrl(station), fieldKitTailUrl(station)].includes(url)
    )
      throw new PartnerError("PATH_NOT_ALLOWED", 500, "Upstream path not allowlisted");
    return url;
  };
  async function build(station: number): Promise<Record<string, unknown>> {
    const loadJson = async (url: string, signal: AbortSignal) => {
      const response = await upstreamGet(fetcher, allow(url, station), {
        origin: FIELDKIT_ORIGIN,
        accept: "application/json",
        maxBytes: url === fieldKitProjectUrl() ? 2_000_000 : 500_000,
        signal,
        source: "FieldKit",
      });
      return JSON.parse(response.text) as unknown;
    };
    const [project, meta, tail] = await Promise.all([
      readThrough(
        fieldKitProjectCacheKey,
        FIELDKIT_META_TTL,
        async (signal) => projectStationIds(await loadJson(fieldKitProjectUrl(), signal)),
        (value) => {
          if (!isIds(value)) throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit cache");
          return value;
        },
      ),
      readThrough(
        `fieldkit:v1:station:${station}`,
        FIELDKIT_META_TTL,
        async (signal) => projectStation(await loadJson(fieldKitStationUrl(station), signal)),
        (value) => {
          if (!isStation(value))
            throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit cache");
          return value;
        },
      ),
      readThrough(
        `fieldkit:v1:tail:${station}`,
        FIELDKIT_TAIL_TTL,
        async (signal) => projectTail(await loadJson(fieldKitTailUrl(station), signal)),
        (value) => {
          if (!isTail(value))
            throw new PartnerError("PARSE_FAILURE", 502, "Invalid FieldKit cache");
          return value;
        },
      ),
    ]);
    if (meta.value.id !== station)
      throw new PartnerError("PARSE_FAILURE", 502, "FieldKit station id did not match");
    const warning = [project.warning, meta.warning, tail.warning].find(
      (item): item is { code: string; message: string } => item !== null,
    );
    const earliest = Math.min(project.expires, meta.expires, tail.expires);
    return {
      ...assembleFieldKit(meta.value, tail.value, project.value, now()),
      source: fieldKitStationUrl(station),
      sources: [fieldKitProjectUrl(), fieldKitStationUrl(station), fieldKitTailUrl(station)],
      projectUrl: "https://www.floodnet.nyc/",
      attribution: "FloodNet / NYC community sensors via FieldKit",
      principles: "CARE",
      fetchedAt: new Date(now()).toISOString(),
      cache: {
        scope: store.scope,
        hit: project.hit && meta.hit && tail.hit,
        stale: project.stale || meta.stale || tail.stale,
        ttlSeconds: FIELDKIT_TAIL_TTL,
        expiresAt: new Date(earliest).toISOString(),
        parts: {
          project: {
            ttlSeconds: FIELDKIT_META_TTL,
            hit: project.hit,
            stale: project.stale,
            expiresAt: new Date(project.expires).toISOString(),
          },
          station: {
            ttlSeconds: FIELDKIT_META_TTL,
            hit: meta.hit,
            stale: meta.stale,
            expiresAt: new Date(meta.expires).toISOString(),
          },
          tail: {
            ttlSeconds: FIELDKIT_TAIL_TTL,
            hit: tail.hit,
            stale: tail.stale,
            expiresAt: new Date(tail.expires).toISOString(),
          },
        },
      },
      ...(warning ? { warning } : {}),
    };
  }
  async function resolveStation(station: number): Promise<number> {
    if (station === FIELDKIT_ACTIVE_STATION) return FIELDKIT_ACTIVE_STATION;
    let entry: RelayEntry | undefined;
    try {
      entry = await store.get(fieldKitProjectCacheKey);
    } catch {
      throw new PartnerError("CACHE_UNAVAILABLE", 503, "Relay cache is unavailable");
    }
    if (!entry || entry.expires <= now()) {
      throw new PartnerError(
        "STATION_NOT_ALLOWED",
        403,
        "FieldKit station is not on the server allowlist",
      );
    }
    let ids: unknown;
    try {
      ids = JSON.parse(entry.text);
    } catch {
      throw new PartnerError(
        "STATION_NOT_ALLOWED",
        403,
        "FieldKit station is not on the server allowlist",
      );
    }
    if (!isIds(ids)) {
      throw new PartnerError(
        "STATION_NOT_ALLOWED",
        403,
        "FieldKit station is not on the server allowlist",
      );
    }
    const match = ids.find((id) => id === station);
    if (match == null) {
      throw new PartnerError(
        "STATION_NOT_ALLOWED",
        403,
        "FieldKit station is not on the server allowlist",
      );
    }
    return match;
  }
  return async (request: Request): Promise<Response> => {
    try {
      const query = normalizeFieldKitRequest(request);
      const station = await resolveStation(query.station);
      let job = pending.get(query.key);
      if (!job) {
        job = build(station).finally(() => pending.delete(query.key));
        pending.set(query.key, job);
      }
      return Response.json(await job, {
        headers: { "Cache-Control": "no-store", "X-Relay-Cache-Scope": store.scope },
      });
    } catch (error) {
      return errorResponse(
        error instanceof PartnerError
          ? error
          : new PartnerError("UPSTREAM_OUTAGE", 502, "FieldKit is unavailable"),
      );
    }
  };
}
let relay: ReturnType<typeof createFieldKitRelay> | undefined;
export const fieldKitRelay = (request: Request) =>
  (relay ??= createFieldKitRelay(sharedStore()))(request);
