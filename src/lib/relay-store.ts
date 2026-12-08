export interface RelayEntry {
  text: string;
  headers: [string, string][];
  status: number;
  expires: number;
}
export interface RelayStore {
  readonly scope: string;
  get(key: string, kind?: "cache" | "snapshot"): Promise<RelayEntry | undefined>;
  set(key: string, entry: RelayEntry, kind?: "cache" | "snapshot"): Promise<void>;
}
export function createMemoryRelayStore(limit = 100): RelayStore {
  const entries = new Map<string, RelayEntry>();
  return {
    scope: "process-local",
    async get(key) {
      return entries.get(key);
    },
    async set(key, entry) {
      if (entries.size >= limit && !entries.has(key))
        entries.delete(entries.keys().next().value || "");
      entries.set(key, entry);
    },
  };
}
