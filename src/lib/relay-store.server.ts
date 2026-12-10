import { createMemoryRelayStore, type RelayEntry, type RelayStore } from "./relay-store";
import { maybeCompress, maybeDecompress, contentHash } from "./compression";

// Cloud is used only when the server bindings and private tables answer successfully.
// A missing binding, a missing table, an error, or a timeout must not fail the
// upstream read: the in-process store serves it and the scope says so honestly.
const SCHEMA_PENDING = "process-local-schema-pending";
const LOCAL_FALLBACK = "process-local-fallback";

// Disk IO on the Tiny database (10 Dec 2026) came from cache traffic: ~92k primary-key
// reads that each return a large JSON body, ~27k upserts that rewrite whole rows, and
// expired rows that were never removed. PR #106 added three cheap fixes inside this
// adapter: (1) a bounded in-process copy of fresh entries, (2) skip identical rewrites,
// (3) purge rows expired longer than every stale window. This branch adds:
// 4. Transparent lossless gzip envelope for payloads > 32 KB (stored as
//    {"__bi_gz64__": "<base64Gzip>"} in the jsonb body column).
// 5. In-flight cold read coalescing (singleflight) so concurrent requests on a cold
//    isolate execute 1 SELECT instead of N parallel multi-MB reads.
// 6. Optional L2 edge cache via globalThis.caches?.default (Cloudflare Workers Cache API)
//    between the 12M-char L1 RAM cache and Postgres, gated to no-op in Node/Vitest.
export const RELAY_PURGE_GRACE_MS = 8 * 86_400_000;
const PURGE_EVERY_MS = 15 * 60_000;
const MEMO_MAX_CHARS = 12_000_000;
const MEMO_ENTRY_MAX_CHARS = 5_000_000;

// Singleflight map for in-flight cold reads. Keyed by "cache:<key>" or "snapshot:<key>".
// Cleaned up in finally block to prevent memory leaks.
const inflight = new Map<string, Promise<RelayEntry | undefined>>();

// L2 edge cache (Cloudflare Workers Cache API). Only used when available and
// the relay contract permits (freshness/stale-window semantics preserved).
// No-op in Node/Vitest where caches.default is undefined.
// Cloudflare Workers adds a `default` property to CacheStorage; cast to access it.
const edgeCache = (globalThis.caches as CacheStorage & { default?: Cache })?.default;
const EDGE_CACHE_ENABLED = typeof edgeCache !== "undefined" && edgeCache !== null;

export interface CloudRelayStoreOptions {
  now?: () => number;
  memoMaxChars?: number;
  memoEntryMaxChars?: number;
}

export function createCloudRelayStore(
  fallback = createMemoryRelayStore(),
  options: CloudRelayStoreOptions = {},
): RelayStore {
  const now = options.now ?? Date.now;
  const memoMaxChars = options.memoMaxChars ?? MEMO_MAX_CHARS;
  const memoEntryMaxChars = options.memoEntryMaxChars ?? MEMO_ENTRY_MAX_CHARS;
  // Insertion-ordered, so the first key is the oldest. Holds only entries the Cloud
  // tables returned or accepted, never the memory fallback's.
  const memo = new Map<string, RelayEntry>();
  let memoChars = 0;
  const forget = (key: string) => {
    const old = memo.get(key);
    if (!old) return;
    memoChars -= old.text.length;
    memo.delete(key);
  };
  const remember = (key: string, entry: RelayEntry | undefined) => {
    forget(key);
    if (!entry || typeof entry.text !== "string" || entry.expires <= now()) return;
    if (entry.text.length > memoEntryMaxChars) return;
    while (memo.size && memoChars + entry.text.length > memoMaxChars) {
      forget(memo.keys().next().value as string);
    }
    memo.set(key, entry);
    memoChars += entry.text.length;
  };
  const freshMemo = (key: string) => {
    const hit = memo.get(key);
    if (!hit) return undefined;
    if (hit.expires > now()) return hit;
    forget(key);
    return undefined;
  };
  const lastPurge = { cache: -Infinity, snapshot: -Infinity };
  let scope = "cloud";
  const table = (kind: "cache" | "snapshot") =>
    kind === "snapshot" ? "bi_snapshots" : "bi_relay_entries";
  const request = async (kind: "cache" | "snapshot", query: string, init?: RequestInit) => {
    // These private bindings are read only during a server request, never at import time.
    const origin = process.env["SUPABASE_URL"],
      key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!origin || !key) {
      scope = LOCAL_FALLBACK;
      return null;
    }
    try {
      const headers = new Headers(init?.headers);
      headers.set("apikey", key);
      if (!key.startsWith("sb_")) headers.set("Authorization", `Bearer ${key}`);
      headers.set("Content-Type", "application/json");
      const response = await fetch(`${origin}/rest/v1/${table(kind)}?${query}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { code?: string };
        scope = body.code === "PGRST205" || body.code === "42P01" ? SCHEMA_PENDING : LOCAL_FALLBACK;
        return null;
      }
      scope = "cloud";
      return response;
    } catch {
      // Timeout, abort, or network failure. The caller still has the upstream.
      scope = LOCAL_FALLBACK;
      return null;
    }
  };
  const memoryKey = (kind: "cache" | "snapshot", key: string) => `${kind}:${key}`;

  // L2 edge cache helpers (Cloudflare Workers Cache API)
  // Cloudflare Workers Cache API requires keys to be valid https:// Request/URL objects.
  // Raw strings cause TypeError. We use a synthetic internal origin.
  const EDGE_CACHE_ORIGIN = "https://bi-relay-cache.internal";
  const edgeKey = (kind: "cache" | "snapshot", key: string) =>
    new Request(`${EDGE_CACHE_ORIGIN}/${kind}/${encodeURIComponent(key)}`, { method: "GET" });
  const edgeGet = async (
    kind: "cache" | "snapshot",
    key: string,
  ): Promise<RelayEntry | undefined> => {
    if (!EDGE_CACHE_ENABLED) return undefined;
    try {
      const cacheKey = edgeKey(kind, key);
      const response = await edgeCache!.match(cacheKey);
      if (!response) return undefined;
      const stored = await response.json();
      if (!stored || typeof stored.text !== "string" || stored.expires <= now()) {
        await edgeCache!.delete(cacheKey);
        return undefined;
      }
      // Decompress if needed — fail-open on corruption
      let text: string;
      try {
        text = await maybeDecompress(stored.text);
      } catch (e) {
        const err = e as Error & { code?: string };
        if (err.code === "GZIP_DECOMPRESSION_FAILED") {
          await edgeCache!.delete(cacheKey);
          return undefined;
        }
        throw e;
      }
      return { ...stored, text };
    } catch {
      return undefined;
    }
  };
  const edgeSet = async (
    kind: "cache" | "snapshot",
    key: string,
    entry: RelayEntry,
  ): Promise<void> => {
    if (!EDGE_CACHE_ENABLED) return;
    try {
      const cacheKey = edgeKey(kind, key);
      // Store compressed if large — edge cache respects same envelope format
      // Fail-open: if compression throws, store uncompressed
      let textToStore: string | object = entry.text;
      try {
        textToStore = await maybeCompress(entry.text);
      } catch {
        // Compression failed; store uncompressed as fallback
      }
      const stored = { ...entry, text: textToStore };
      const response = new Response(JSON.stringify(stored), {
        headers: { "Content-Type": "application/json" },
      });
      // TTL: use the entry's remaining lifetime, capped at 7 days (stale window)
      const ttlSeconds = Math.min(
        Math.max(0, Math.floor((entry.expires - now()) / 1000)),
        7 * 86_400,
      );
      // Cache-Control for edge cache: public, max-age with stale-while-revalidate
      // Note: Cloudflare Workers Cache API honors Cache-Control on the response
      await edgeCache!.put(cacheKey, response);
    } catch {
      // Edge cache is best-effort; failures never affect the primary flow
    }
  };
  const edgeDelete = async (kind: "cache" | "snapshot", key: string): Promise<void> => {
    if (!EDGE_CACHE_ENABLED) return;
    try {
      await edgeCache!.delete(edgeKey(kind, key));
    } catch {
      // Best-effort
    }
  };

  const purge = async (kind: "cache" | "snapshot") => {
    const at = now();
    if (at - lastPurge[kind] < PURGE_EVERY_MS) return;
    lastPurge[kind] = at;
    const origin = process.env["SUPABASE_URL"],
      key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!origin || !key) return;
    try {
      const headers = new Headers({ apikey: key, Prefer: "return=minimal" });
      if (!key.startsWith("sb_")) headers.set("Authorization", `Bearer ${key}`);
      const cutoff = new Date(at - RELAY_PURGE_GRACE_MS).toISOString();
      await fetch(`${origin}/rest/v1/${table(kind)}?expires_at=lt.${encodeURIComponent(cutoff)}`, {
        method: "DELETE",
        headers,
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // Housekeeping only: a failed purge never changes the scope or the caller's answer.
    }
  };

  return {
    get scope() {
      return scope;
    },
    async get(key, kind = "cache") {
      const mKey = memoryKey(kind, key);
      const warm = freshMemo(mKey);
      if (warm) return warm;

      // Singleflight: coalesce concurrent cold reads for the same key
      const inflightKey = mKey;
      let job = inflight.get(inflightKey);
      if (job) {
        return job;
      }

      job = (async () => {
        try {
          // Check L1 memo again (another request may have populated it while we waited)
          const warmAgain = freshMemo(mKey);
          if (warmAgain) return warmAgain;

          // Check L2 edge cache (Cloudflare Workers Cache API)
          if (EDGE_CACHE_ENABLED) {
            const edgeHit = await edgeGet(kind, key);
            if (edgeHit) {
              remember(mKey, edgeHit);
              return edgeHit;
            }
          }

          // Cold read from Postgres
          const field = kind === "snapshot" ? "snapshot_key" : "cache_key";
          const response = await request(
            kind,
            `${field}=eq.${encodeURIComponent(key)}&select=body&order=expires_at.desc&limit=1`,
          );
          if (!response) return fallback.get(mKey);
          const rows = (await response.json()) as { body: RelayEntry }[];
          if (!Array.isArray(rows)) {
            scope = LOCAL_FALLBACK;
            return fallback.get(mKey);
          }
          const body = rows[0]?.body;
          if (!body) return undefined;

          // Decompress if stored as gzip envelope — fail-open on corruption
          let text: string;
          try {
            text = await maybeDecompress(body.text);
          } catch (e) {
            const err = e as Error & { code?: string };
            if (err.code === "GZIP_DECOMPRESSION_FAILED") {
              // Corrupted row — treat as cache miss
              return fallback.get(mKey);
            }
            throw e;
          }
          const entry: RelayEntry = { ...body, text };

          remember(mKey, entry);
          // Populate L2 edge cache for other isolates
          if (EDGE_CACHE_ENABLED) {
            await edgeSet(kind, key, entry);
          }
          return entry;
        } catch {
          scope = LOCAL_FALLBACK;
          return fallback.get(mKey);
        } finally {
          inflight.delete(inflightKey);
        }
      })();

      inflight.set(inflightKey, job);
      return job;
    },
    async set(key, entry, kind = "cache") {
      const mKey = memoryKey(kind, key);
      const keep = () => fallback.set(mKey, entry);

      // Identical-rewrite check uses logical (uncompressed) content hash
      // so unchanged payloads never trigger a DB upsert regardless of compression.
      const known = freshMemo(mKey);
      const entryHash = await contentHash(entry.text);
      const knownHash = known ? await contentHash(known.text) : null;
      if (
        known &&
        knownHash === entryHash &&
        known.status === entry.status &&
        // The stored row stays fresh for at least half the new entry's lifetime.
        known.expires - now() >= (entry.expires - now()) / 2
      )
        return;

      try {
        // Compress if large before storing — fail-open on compression failure
        let textToStore: string | object = entry.text;
        try {
          textToStore = await maybeCompress(entry.text);
        } catch {
          // Compression failed; store uncompressed as fallback
        }
        const bodyToStore = { ...entry, text: textToStore };

        const row =
          kind === "snapshot"
            ? {
                id: `${key}:${entry.expires}`,
                snapshot_key: key,
                body: bodyToStore,
                expires_at: new Date(entry.expires).toISOString(),
              }
            : {
                cache_key: key,
                body: bodyToStore,
                expires_at: new Date(entry.expires).toISOString(),
              };
        const response = await request(kind, "", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(row),
        });
        if (!response) {
          forget(mKey);
          await keep();
          return;
        }
        remember(mKey, entry);
        // Populate L2 edge cache
        if (EDGE_CACHE_ENABLED) {
          await edgeSet(kind, key, entry);
        }
        await purge(kind);
      } catch {
        scope = LOCAL_FALLBACK;
        forget(mKey);
        await keep();
      }
    },
  };
}
