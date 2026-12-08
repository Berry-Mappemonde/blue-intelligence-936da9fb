import { useEffect, useState } from "react";
import { inNeamthm18 } from "@/lib/tsunami-live";
import { ERR } from "./seismicShared";

/** Fetches a same-origin relay; keeps the previous answer while refreshing. */
export function useLiveRelay(url, refreshMs = 0) {
  const [rev, setRev] = useState(0),
    [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    setState({ data: null, error: null });
  }, [url]);
  useEffect(() => {
    if (!url) return undefined;
    const c = new AbortController();
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => !c.signal.aborted && setState({ data, error: null }))
      .catch(
        (e) =>
          !c.signal.aborted &&
          setState((p) => ({
            data: p.data,
            error: e.message in ERR.en ? e.message : "UPSTREAM_OUTAGE",
          })),
      );
    const id = refreshMs ? setTimeout(() => setRev((v) => v + 1), refreshMs) : null;
    return () => {
      c.abort();
      if (id) clearTimeout(id);
    };
  }, [url, rev, refreshMs]);
  return { ...state, retry: () => setRev((v) => v + 1) };
}

export const showsNeamthm18 = (place) => inNeamthm18(place.lat, place.lon);
