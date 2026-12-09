import api from "../api";
import { SNAPSHOT_CACHE_GEN, SNAPSHOT_VERSION } from "@/lib/place-snapshots";

/** Always attaches the shared generation so a SNAPSHOT_CACHE_GEN bump changes the request URL. */
export function placeSnapshotQuery(params, gen = SNAPSHOT_CACHE_GEN) {
  return { ...params, gen };
}

// If the live snapshot hasn't answered by then, show the copy shipped with the
// app and swap the live one in when it lands. A fast live answer skips the
// bundled download entirely.
export const BUNDLED_AFTER_MS = 800;

const MAX_ATTEMPTS = 3;
const INITIAL_BACKOFF_MS = 500;

function waitForRetry(delay, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, delay);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

function canRetry(error) {
  const status = error?.response?.status;
  return status == null || status === 408 || status === 429 || status >= 500;
}

// Whole live lists (no `place` filter) by request query, so a second view (the
// Expedition refuge list) reuses what the map already loaded instead of asking again.
const liveLists = new Map();
const listKey = (params) => new URLSearchParams(placeSnapshotQuery(params)).toString();

export function cachedPlaceSnapshot(params) {
  return liveLists.get(listKey(params)) ?? null;
}

export function clearPlaceSnapshotCache() {
  liveLists.clear();
}

export async function requestPlaceSnapshot(params, signal) {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try {
      const { data } = await api.get("/place-snapshot", {
        params: placeSnapshotQuery(params),
        signal,
        timeout: 75000,
      });
      if (data?.type !== "FeatureCollection" || !Array.isArray(data.features)) {
        throw new Error("Invalid place snapshot");
      }
      if (params.place == null) liveLists.set(listKey(params), data);
      return data;
    } catch (error) {
      if (signal.aborted || attempt === MAX_ATTEMPTS || !canRetry(error)) throw error;
      await waitForRetry(INITIAL_BACKOFF_MS * 2 ** (attempt - 1), signal);
    }
  }
}

export async function readBundledPlaceSnapshot(preset, type, signal) {
  const directory = preset === "nyc" ? "ny-floodnet" : preset;
  const response = await fetch(`/data/${SNAPSHOT_VERSION}/${directory}/${type}.json`, { signal });
  if (!response.ok) throw new Error("Bundled place snapshot unavailable");
  const data = await response.json();
  const snapshot = data?.snapshot;
  if (
    data?.type !== "FeatureCollection" ||
    !Array.isArray(data.features) ||
    snapshot?.version !== SNAPSHOT_VERSION ||
    snapshot.preset !== preset ||
    snapshot.placeType !== type ||
    snapshot.storageScope !== "bundled" ||
    snapshot.returned !== data.features.length ||
    !Number.isFinite(Date.parse(snapshot.generatedAt))
  ) {
    throw new Error("Invalid bundled place snapshot");
  }
  return data;
}
