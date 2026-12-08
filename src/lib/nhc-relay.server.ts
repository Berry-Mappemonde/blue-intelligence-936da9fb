// Same-origin, GET-only relay for two fixed NOAA NHC products.
// No client-supplied upstream URL is read or followed.
import { createPartnerRelay, sharedStore, upstreamGet, type Fetcher } from "./partner-relay.server";
import type { RelayStore } from "./relay-store";
import { PartnerError } from "./geo-seismic";
import { tagText } from "./tsunami-live";
import {
  NHC_UPSTREAM_ORIGIN,
  NHC_UPSTREAM_PATHS,
  assertNhcUpstream,
  RelayError,
} from "./bi-relay-policy";

export const NHC_TIMEOUT_MS = 8_000;
export const NHC_TTL_SECONDS = 600;
const MAX_BYTES = 2_000_000;
const PRODUCTS = {
  "current-storms": NHC_UPSTREAM_PATHS[0],
  "atlantic-index": NHC_UPSTREAM_PATHS[1],
} as const;
export type NhcProduct = keyof typeof PRODUCTS;

export interface NhcMissing {
  field: string;
  reason: string;
}
export interface NhcStorm {
  id: string;
  binNumber: string | null;
  name: string | null;
  classification: string | null;
  intensityKt: number | null;
  pressureHpa: number | null;
  lat: number | null;
  lon: number | null;
  movementDirDeg: number | null;
  movementSpeedKt: number | null;
  lastUpdate: string | null;
  advisoryUrl: string | null;
  missing: NhcMissing[];
}

/** -999, MM, NaN, empty and non-finite values become null plus a reason. */
export function sanitizeNhcNumber(raw: unknown): { value: number | null; reason: string } {
  if (raw == null) return { value: null, reason: "empty" };
  if (typeof raw === "number") {
    if (raw === -999) return { value: null, reason: "sentinel:-999" };
    if (!Number.isFinite(raw)) return { value: null, reason: "NaN" };
    return { value: raw, reason: "" };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null, reason: "empty" };
    const token = trimmed.toUpperCase();
    if (token === "-999") return { value: null, reason: "sentinel:-999" };
    if (token === "MM") return { value: null, reason: "sentinel:MM" };
    if (token === "NAN") return { value: null, reason: "NaN" };
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return { value: null, reason: "not-numeric" };
    if (parsed === -999) return { value: null, reason: "sentinel:-999" };
    return { value: parsed, reason: "" };
  }
  return { value: null, reason: "not-numeric" };
}

function textOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Keep https links on www.nhc.noaa.gov. Anything else is dropped and never fetched. */
export function nhcHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.host !== "www.nhc.noaa.gov") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function takeNumber(
  field: string,
  raw: unknown,
  missing: NhcMissing[],
  min: number,
  max: number,
): number | null {
  const parsed = sanitizeNhcNumber(raw);
  if (parsed.value == null) {
    missing.push({ field, reason: parsed.reason });
    return null;
  }
  if (parsed.value < min || parsed.value > max) {
    missing.push({ field, reason: "out-of-range" });
    return null;
  }
  return parsed.value;
}

function hemisphere(
  numeric: unknown,
  text: unknown,
  positive: string,
  negative: string,
  limit: number,
): { value: number | null; reason: string } {
  const primary = sanitizeNhcNumber(numeric);
  if (primary.value != null && Math.abs(primary.value) <= limit)
    return { value: primary.value, reason: "" };
  if (typeof text === "string") {
    const match = text.trim().match(/^(\d+(?:\.\d+)?)([A-Za-z])$/);
    if (match?.[1] && match[2]) {
      const hemisphereId = match[2].toUpperCase();
      const magnitude = Number(match[1]);
      const sign = hemisphereId === positive ? 1 : hemisphereId === negative ? -1 : 0;
      if (sign !== 0 && Number.isFinite(magnitude) && Math.abs(magnitude) <= limit) {
        return { value: sign * magnitude, reason: "" };
      }
    }
    const fromText = sanitizeNhcNumber(text);
    if (fromText.value != null && Math.abs(fromText.value) <= limit) return fromText;
  }
  return { value: null, reason: primary.value == null ? primary.reason : "out-of-range" };
}

export function parseCurrentStorms(payload: unknown): NhcStorm[] {
  const root = payload as { activeStorms?: unknown };
  if (!root || typeof root !== "object" || !Array.isArray(root.activeStorms)) {
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NHC CurrentStorms.json");
  }
  return root.activeStorms.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const missing: NhcMissing[] = [];
    const id = textOrNull(typeof row["id"] === "string" ? row["id"] : null) ?? `unknown-${index}`;
    const lat = hemisphere(row["latitudeNumeric"], row["latitude"], "N", "S", 90);
    const lon = hemisphere(row["longitudeNumeric"], row["longitude"], "E", "W", 180);
    if (lat.value == null) missing.push({ field: "latitude", reason: lat.reason });
    if (lon.value == null) missing.push({ field: "longitude", reason: lon.reason });
    const advisory = row["publicAdvisory"];
    const advisoryUrl =
      advisory && typeof advisory === "object"
        ? nhcHttpsUrl((advisory as Record<string, unknown>)["url"])
        : null;
    if (
      advisory &&
      typeof advisory === "object" &&
      (advisory as Record<string, unknown>)["url"] &&
      !advisoryUrl
    ) {
      missing.push({ field: "advisoryUrl", reason: "off-origin" });
    }
    const lastUpdate = textOrNull(typeof row["lastUpdate"] === "string" ? row["lastUpdate"] : null);
    if (!lastUpdate) missing.push({ field: "lastUpdate", reason: "empty" });
    return [
      {
        id,
        binNumber: textOrNull(typeof row["binNumber"] === "string" ? row["binNumber"] : null),
        name: textOrNull(typeof row["name"] === "string" ? row["name"] : null),
        classification: textOrNull(
          typeof row["classification"] === "string" ? row["classification"] : null,
        ),
        intensityKt: takeNumber("intensity", row["intensity"], missing, 0, 250),
        pressureHpa: takeNumber("pressure", row["pressure"], missing, 800, 1050),
        lat: lat.value,
        lon: lon.value,
        movementDirDeg: takeNumber("movementDir", row["movementDir"], missing, 0, 360),
        movementSpeedKt: takeNumber("movementSpeed", row["movementSpeed"], missing, 0, 150),
        lastUpdate,
        advisoryUrl,
        missing,
      },
    ];
  });
}

export interface NhcIndexItem {
  title: string | null;
  link: string | null;
  pubDate: string | null;
  description: string | null;
}
export function parseAtlanticIndex(xml: string): {
  channelTitle: string | null;
  channelPubDate: string | null;
  items: NhcIndexItem[];
} {
  if (!/<rss[\s>]/.test(xml) || !/<channel[\s>]/.test(xml))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NHC Atlantic index");
  const channel = /<channel>([\s\S]*)<\/channel>/.exec(xml)?.[1] ?? xml;
  const withoutItems = channel.replace(/<item>[\s\S]*?<\/item>/g, "");
  const items: NhcIndexItem[] = [];
  for (const match of channel.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1] ?? "";
    const link = tagText(block, "link");
    items.push({
      title: textOrNull(tagText(block, "title")),
      link: nhcHttpsUrl(link),
      pubDate: textOrNull(tagText(block, "pubDate")),
      description: textOrNull(tagText(block, "description")),
    });
    if (items.length >= 40) break;
  }
  return {
    channelTitle: textOrNull(tagText(withoutItems, "title")),
    channelPubDate: textOrNull(tagText(withoutItems, "pubDate")),
    items,
  };
}

function normalize(request: Request): { key: string; product: NhcProduct } {
  if (request.method !== "GET")
    throw new PartnerError("METHOD_NOT_ALLOWED", 405, "Only GET is allowed");
  const url = new URL(request.url);
  if (url.pathname !== "/api/nhc") throw new PartnerError("PATH_NOT_ALLOWED", 404, "Unknown route");
  for (const key of url.searchParams.keys()) {
    if (key !== "product" || url.searchParams.getAll(key).length !== 1) {
      throw new PartnerError("INVALID_INPUT", 400, "Only a single product parameter is allowed");
    }
  }
  const product = url.searchParams.get("product") ?? "current-storms";
  if (product !== "current-storms" && product !== "atlantic-index") {
    throw new PartnerError("INVALID_INPUT", 400, "Unknown NHC product");
  }
  return { product, key: `nhc:v1:${product}` };
}

function fixedUrl(product: NhcProduct): string {
  const target = `${NHC_UPSTREAM_ORIGIN}${PRODUCTS[product]}`;
  try {
    assertNhcUpstream(target);
  } catch (error) {
    const message = error instanceof RelayError ? error.message : "NHC origin is not allowlisted";
    throw new PartnerError("PATH_NOT_ALLOWED", 403, message);
  }
  return target;
}

export const createNhcRelay = (
  store: RelayStore,
  fetcher?: Fetcher,
  now: () => number = Date.now,
) =>
  createPartnerRelay<{ key: string; product: NhcProduct }>(
    {
      source: "NHC",
      ttlSeconds: () => NHC_TTL_SECONDS,
      timeoutMs: NHC_TIMEOUT_MS,
      normalize,
      run: async (query, fetchImpl, signal) => {
        const target = fixedUrl(query.product);
        const upstream = await upstreamGet(fetchImpl, target, {
          origin: NHC_UPSTREAM_ORIGIN,
          accept:
            query.product === "current-storms" ? "application/json" : "application/xml, text/xml",
          maxBytes: MAX_BYTES,
          signal,
          source: "NHC",
        });
        if (query.product === "atlantic-index") {
          return {
            product: query.product,
            origin: NHC_UPSTREAM_ORIGIN,
            upstreamPath: PRODUCTS[query.product],
            ...parseAtlanticIndex(upstream.text),
            attribution: "NOAA National Hurricane Center",
            links: { nhc: "https://www.nhc.noaa.gov/" },
          };
        }
        return {
          product: query.product,
          origin: NHC_UPSTREAM_ORIGIN,
          upstreamPath: PRODUCTS[query.product],
          storms: parseCurrentStorms(JSON.parse(upstream.text) as unknown),
          attribution: "NOAA National Hurricane Center",
          links: { nhc: "https://www.nhc.noaa.gov/" },
        };
      },
    },
    store,
    fetcher,
    now,
  );

let relay: ReturnType<typeof createNhcRelay> | undefined;
export const nhcRelay = (request: Request) => (relay ??= createNhcRelay(sharedStore()))(request);
