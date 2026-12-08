import { useEffect, useState } from "react";

export const ERR = {
  en: {
    RATE_LIMIT: "Rate limit reached",
    TIMEOUT: "Timed out",
    UPSTREAM_OUTAGE: "Service unavailable",
    PARSE_FAILURE: "Invalid response",
    CACHE_UNAVAILABLE: "Cache unavailable",
    UPSTREAM_REDIRECT: "Redirect rejected",
  },
  fr: {
    RATE_LIMIT: "Limite atteinte",
    TIMEOUT: "Délai dépassé",
    UPSTREAM_OUTAGE: "Service indisponible",
    PARSE_FAILURE: "Réponse invalide",
    CACHE_UNAVAILABLE: "Cache indisponible",
    UPSTREAM_REDIRECT: "Redirection refusée",
  },
};

export function useRelay(url) {
  const [rev, setRev] = useState(0),
    [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    if (!url) {
      setState({ data: null, error: null });
      return;
    }
    const c = new AbortController();
    setState({ data: null, error: null });
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => {
        if (!c.signal.aborted) setState({ data, error: null });
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setState({ data: null, error: e.message in ERR.en ? e.message : "UPSTREAM_OUTAGE" });
      });
    return () => c.abort();
  }, [url, rev]);
  return { ...state, retry: () => setRev((v) => v + 1) };
}
export const statusOf = (r, empty) =>
  r.error
    ? "error"
    : !r.data
      ? "loading"
      : r.data.cache?.stale
        ? "stale"
        : empty(r.data)
          ? "no-data"
          : "ok";
