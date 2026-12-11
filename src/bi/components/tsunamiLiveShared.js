import { useEffect, useState } from "react";
import { inNeamthm18 } from "@/lib/tsunami-live";
import { readSourceCache, writeSourceCache } from "../lib/sourceCache";
import { ERR } from "./seismicShared";

export const LIVE_RELAY_TIMEOUT_MS = 10_000;
const liveKey = (url) => `live:${url}`;

/** Fetches a same-origin relay; keeps the previous answer while refreshing. */
export function useLiveRelay(url, refreshMs = 0) {
  const [rev, setRev] = useState(0);
  const [state, setState] = useState(() =>
    url
      ? (readSourceCache(liveKey(url)) ?? { data: null, error: null })
      : { data: null, error: null },
  );
  useEffect(() => {
    const hit = url ? readSourceCache(liveKey(url)) : undefined;
    setState(hit ?? { data: null, error: null });
  }, [url]);
  useEffect(() => {
    if (!url) return undefined;
    const c = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      c.abort();
    }, LIVE_RELAY_TIMEOUT_MS);
    const key = liveKey(url);
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => {
        if (c.signal.aborted && !timedOut) return;
        const next = { data, error: null };
        writeSourceCache(key, next);
        setState(next);
      })
      .catch((e) => {
        if (c.signal.aborted && !timedOut) return;
        const previous = readSourceCache(key);
        if (previous?.data) return;
        const code = timedOut ? "TIMEOUT" : e.message in ERR.en ? e.message : "UPSTREAM_OUTAGE";
        const next = { data: null, error: code };
        writeSourceCache(key, next);
        setState(next);
      });
    const id = refreshMs ? setTimeout(() => setRev((v) => v + 1), refreshMs) : null;
    return () => {
      clearTimeout(timer);
      c.abort();
      if (id) clearTimeout(id);
    };
  }, [url, rev, refreshMs]);
  return {
    ...state,
    retry: () => {
      setState({ data: null, error: null });
      setRev((v) => v + 1);
    },
  };
}

export const showsNeamthm18 = (place) => inNeamthm18(place.lat, place.lon);
