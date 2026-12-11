import { readSourceCache } from "../lib/sourceCache";
import { noticeIfStillWaiting, useSource, withDeadline } from "../lib/sourceLoad";

export const RELAY_DEADLINE_MS = 10_000;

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

export function useRelay(url, deadlineMs = 0) {
  const [state, retry] = useSource(url || null, (signal, show) => {
    let settled = false;
    // Seismic passes a deadline so one slow read cannot hold its block on Loading.
    // Other callers keep the 15 s notice and leave the request open.
    const bounded = deadlineMs ? withDeadline(signal, deadlineMs) : null;
    const stopNotice = noticeIfStillWaiting(signal, () => {
      // Still open after 15 s: `waiting` tells this notice apart from a real TIMEOUT answer.
      if (!settled) show({ data: null, error: "TIMEOUT", waiting: true });
    });
    fetch(url, { signal: bounded ? bounded.signal : signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error?.code ?? "UPSTREAM_OUTAGE");
        return d;
      })
      .then((data) => {
        if (signal.aborted) return;
        settled = true;
        show({ data, error: null });
      })
      .catch((e) => {
        if (signal.aborted) return;
        settled = true;
        const timedOut = Boolean(bounded?.signal.aborted);
        const previous = url ? readSourceCache(`${url}#0`) : undefined;
        if (previous?.data && timedOut) return;
        show({
          data: null,
          error: timedOut ? "TIMEOUT" : e?.message in ERR.en ? e.message : "UPSTREAM_OUTAGE",
        });
      })
      .finally(() => {
        stopNotice();
        bounded?.clear();
      });
  });
  return {
    data: state.data ?? null,
    error: state.error ?? null,
    waiting: state.waiting === true,
    retry,
  };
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
