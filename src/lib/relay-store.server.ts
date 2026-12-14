import { createMemoryRelayStore, type RelayEntry, type RelayStore } from "./relay-store";

// Cloud is used only when the server bindings and private tables answer successfully.
// A missing binding, a missing table, an error, or a timeout must not fail the
// upstream read: the in-process store serves it and the scope says so honestly.
const SCHEMA_PENDING = "process-local-schema-pending";
const LOCAL_FALLBACK = "process-local-fallback";

// Disk IO on the Tiny database (10 Dec 2026) came from cache traffic: ~92k primary-key
// reads that each return a large JSON body, ~27k upserts that rewrite whole rows, and
// expired rows that were never removed. Three cheap fixes, all inside this adapter:
// 1. A bounded in-process copy of fresh entries, so a warm worker does not read the
//    same multi-MB row again until it expires.
// 2. A write is skipped when this worker already stored the identical, still-fresh entry.
// 3. Rows that expired longer ago than every stale window (7 days, see the relays) are
//    purged, at most once per PURGE_EVERY_MS per worker and table.
export const RELAY_PURGE_GRACE_MS = 8 * 86_400_000;
const PURGE_EVERY_MS = 15 * 60_000;
const MEMO_MAX_CHARS = 12_000_000;
const MEMO_ENTRY_MAX_CHARS = 5_000_000;
/** Postgres reads, writes and purges give up after this. A miss must not wait the old 8 s. */
export const DB_TIMEOUT_MS = 1_500;
/** After a Postgres failure or timeout, skip the database for this long. */
export const DB_BREAKER_MS = 60_000;

export interface CloudRelayStoreOptions {
  now?: () => number;
  memoMaxChars?: number;
  memoEntryMaxChars?: number;
}

function deadlineSignal(ms: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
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
  let dbCircuitOpenUntil = 0;
  const circuitOpen = () => now() < dbCircuitOpenUntil;
  const openBreaker = () => {
    dbCircuitOpenUntil = now() + DB_BREAKER_MS;
  };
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
    if (circuitOpen()) {
      if (scope === "cloud") scope = LOCAL_FALLBACK;
      return null;
    }
    const deadline = deadlineSignal(DB_TIMEOUT_MS);
    try {
      const headers = new Headers(init?.headers);
      headers.set("apikey", key);
      if (!key.startsWith("sb_")) headers.set("Authorization", `Bearer ${key}`);
      headers.set("Content-Type", "application/json");
      const response = await fetch(`${origin}/rest/v1/${table(kind)}?${query}`, {
        ...init,
        headers,
        signal: deadline.signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { code?: string };
        scope = body.code === "PGRST205" || body.code === "42P01" ? SCHEMA_PENDING : LOCAL_FALLBACK;
        openBreaker();
        return null;
      }
      scope = "cloud";
      return response;
    } catch {
      // Timeout, abort, or network failure. The caller still has the local copy.
      scope = LOCAL_FALLBACK;
      openBreaker();
      return null;
    } finally {
      deadline.clear();
    }
  };
  const memoryKey = (kind: "cache" | "snapshot", key: string) => `${kind}:${key}`;
  const purge = async (kind: "cache" | "snapshot") => {
    if (circuitOpen()) return;
    const at = now();
    if (at - lastPurge[kind] < PURGE_EVERY_MS) return;
    lastPurge[kind] = at;
    const origin = process.env["SUPABASE_URL"],
      key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!origin || !key) return;
    const deadline = deadlineSignal(DB_TIMEOUT_MS);
    try {
      const headers = new Headers({ apikey: key, Prefer: "return=minimal" });
      if (!key.startsWith("sb_")) headers.set("Authorization", `Bearer ${key}`);
      const cutoff = new Date(at - RELAY_PURGE_GRACE_MS).toISOString();
      await fetch(`${origin}/rest/v1/${table(kind)}?expires_at=lt.${encodeURIComponent(cutoff)}`, {
        method: "DELETE",
        headers,
        signal: deadline.signal,
      });
    } catch {
      // Housekeeping only: a failed purge never changes the scope or the caller's answer.
      openBreaker();
    } finally {
      deadline.clear();
    }
  };
  return {
    get scope() {
      return scope;
    },
    async get(key, kind = "cache") {
      const id = memoryKey(kind, key);
      const warm = freshMemo(id);
      if (warm) return warm;
      let local: RelayEntry | undefined;
      try {
        local = await fallback.get(id);
      } catch {
        local = undefined;
      }
      if (local && local.expires > now()) return local;
      if (circuitOpen()) {
        if (scope === "cloud") scope = LOCAL_FALLBACK;
        return local;
      }
      try {
        const field = kind === "snapshot" ? "snapshot_key" : "cache_key";
        const response = await request(
          kind,
          `${field}=eq.${encodeURIComponent(key)}&select=body&order=expires_at.desc&limit=1`,
        );
        if (!response) return local;
        const rows = (await response.json()) as { body: RelayEntry }[];
        if (!Array.isArray(rows)) {
          scope = LOCAL_FALLBACK;
          openBreaker();
          return local;
        }
        const body = rows[0]?.body;
        remember(id, body);
        return body;
      } catch {
        scope = LOCAL_FALLBACK;
        openBreaker();
        return local;
      }
    },
    async set(key, entry, kind = "cache") {
      const id = memoryKey(kind, key);
      const keep = () => fallback.set(id, entry);
      if (circuitOpen()) {
        if (scope === "cloud") scope = LOCAL_FALLBACK;
        await keep();
        return;
      }
      const known = freshMemo(id);
      if (
        known &&
        known.text === entry.text &&
        known.status === entry.status &&
        // The stored row stays fresh for at least half the new entry's lifetime.
        known.expires - now() >= (entry.expires - now()) / 2
      )
        return;
      try {
        const row =
          kind === "snapshot"
            ? {
                id: `${key}:${entry.expires}`,
                snapshot_key: key,
                body: entry,
                expires_at: new Date(entry.expires).toISOString(),
              }
            : { cache_key: key, body: entry, expires_at: new Date(entry.expires).toISOString() };
        const response = await request(kind, "", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(row),
        });
        if (!response) {
          forget(id);
          await keep();
          return;
        }
        remember(id, entry);
        // A purge must not hold the HTTP response. The DELETE is started here;
        // its 1.5 s cap lives inside purge, and a slow one opens the breaker.
        void purge(kind);
      } catch {
        scope = LOCAL_FALLBACK;
        openBreaker();
        forget(id);
        await keep();
      }
    },
  };
}
