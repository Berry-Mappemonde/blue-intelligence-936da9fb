import { SOURCE_TIMEOUT_MS, useSource, withDeadline } from "../lib/sourceLoad";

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
  const [state, retry] = useSource(url || null, (signal, show) => {
    const bounded = withDeadline(signal, SOURCE_TIMEOUT_MS);
    fetch(url, { signal: bounded.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => {
        if (!signal.aborted) show({ data, error: null });
      })
      .catch((e) => {
        if (signal.aborted) return;
        const code = bounded.signal.aborted
          ? "TIMEOUT"
          : e?.message in ERR.en
            ? e.message
            : "UPSTREAM_OUTAGE";
        show({ data: null, error: code });
      })
      .finally(() => bounded.clear());
  });
  return { data: state.data ?? null, error: state.error ?? null, retry };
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
