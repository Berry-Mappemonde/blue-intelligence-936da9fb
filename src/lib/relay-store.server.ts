import { createMemoryRelayStore, type RelayEntry, type RelayStore } from "./relay-store";

// Cloud is used only when the server bindings and private tables answer successfully.
// A missing binding, a missing table, an error, or a timeout must not fail the
// upstream read: the in-process store serves it and the scope says so honestly.
const SCHEMA_PENDING = "process-local-schema-pending";
const LOCAL_FALLBACK = "process-local-fallback";

export function createCloudRelayStore(fallback = createMemoryRelayStore()): RelayStore {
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
  return {
    get scope() {
      return scope;
    },
    async get(key, kind = "cache") {
      try {
        const field = kind === "snapshot" ? "snapshot_key" : "cache_key";
        const response = await request(
          kind,
          `${field}=eq.${encodeURIComponent(key)}&select=body&order=expires_at.desc&limit=1`,
        );
        if (!response) return fallback.get(memoryKey(kind, key));
        const rows = (await response.json()) as { body: RelayEntry }[];
        if (!Array.isArray(rows)) {
          scope = LOCAL_FALLBACK;
          return fallback.get(memoryKey(kind, key));
        }
        return rows[0]?.body;
      } catch {
        scope = LOCAL_FALLBACK;
        return fallback.get(memoryKey(kind, key));
      }
    },
    async set(key, entry, kind = "cache") {
      const remember = () => fallback.set(memoryKey(kind, key), entry);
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
        if (!response) await remember();
      } catch {
        scope = LOCAL_FALLBACK;
        await remember();
      }
    },
  };
}
