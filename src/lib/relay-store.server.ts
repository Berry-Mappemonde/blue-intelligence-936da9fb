import { createMemoryRelayStore, type RelayEntry, type RelayStore } from "./relay-store";

// The draft is explicitly allowed to use a labeled memory adapter until the owner
// creates the two private Cloud tables in main. Only a missing-table response falls back.
export function createCloudRelayStore(fallback = createMemoryRelayStore()): RelayStore {
  let scope = "cloud";
  const table = (kind: "cache" | "snapshot") => kind === "snapshot" ? "bi_snapshots" : "bi_relay_entries";
  const request = async (kind: "cache" | "snapshot", query: string, init?: RequestInit) => {
    // These private bindings are read only during a server request, never at import time.
    const origin = process.env['SUPABASE_URL'], key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
    if (!origin || !key) throw new Error("Cloud runtime binding is unavailable");
    const headers = new Headers(init?.headers);
    headers.set("apikey", key);
    if (!key.startsWith("sb_")) headers.set("Authorization", `Bearer ${key}`);
    headers.set("Content-Type", "application/json");
    const response = await fetch(`${origin}/rest/v1/${table(kind)}?${query}`, { ...init, headers, signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { code?: string };
      if (body.code === "PGRST205" || body.code === "42P01") { scope = "process-local-schema-pending"; return null; }
      throw new Error("Cloud relay storage is unavailable");
    }
    scope = "cloud";
    return response;
  };
  return {
    get scope() { return scope; },
    async get(key, kind = "cache") {
      const field = kind === "snapshot" ? "snapshot_key" : "cache_key";
      const response = await request(kind, `${field}=eq.${encodeURIComponent(key)}&select=body&order=expires_at.desc&limit=1`);
      if (!response) return fallback.get(`${kind}:${key}`);
      const rows = await response.json() as { body: RelayEntry }[];
      return rows[0]?.body;
    },
    async set(key, entry, kind = "cache") {
      const row = kind === "snapshot"
        ? { id: `${key}:${entry.expires}`, snapshot_key: key, body: entry, expires_at: new Date(entry.expires).toISOString() }
        : { cache_key: key, body: entry, expires_at: new Date(entry.expires).toISOString() };
      const response = await request(kind, "", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
      if (!response) await fallback.set(`${kind}:${key}`, entry);
    },
  };
}