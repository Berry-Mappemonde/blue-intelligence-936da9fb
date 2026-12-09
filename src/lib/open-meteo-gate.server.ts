// Shared back-off for Open-Meteo calls made by this server (sargassum forcing, CAMS dust).
// Wraps a fetcher: limits concurrent calls, retries a 429 once (Retry-After, capped, with jitter),
// then remembers the 429 for a short window so a burst of visitors does not keep hitting the limit.
// State is per server process (per isolate on the edge). It never changes the request itself.

type Fetcher = typeof fetch;

export const OPEN_METEO_MAX_CONCURRENT = 2;
export const OPEN_METEO_RETRY_AFTER_CAP_MS = 5_000;
/** Wait used when a 429 carries no Retry-After header. */
export const OPEN_METEO_DEFAULT_RETRY_MS = 1_000;
export const OPEN_METEO_RETRY_JITTER_MS = 500;
export const OPEN_METEO_BACKOFF_MS = 60_000;
/** Longest back-off accepted from a Retry-After header. */
export const OPEN_METEO_BACKOFF_MAX_MS = 300_000;
export const OPEN_METEO_BACKOFF_HEADER = "X-BI-Backoff";

export interface OpenMeteoGateOptions {
  maxConcurrent?: number;
  now?: () => number;
  random?: () => number;
}

export interface OpenMeteoGate {
  wrap(fetcher: Fetcher): Fetcher;
  /** Back-off end time (ms) for an origin, or 0. */
  backoffUntil(origin: string): number;
  readonly active: number;
  readonly queued: number;
}

function abortError(signal: AbortSignal | null | undefined): unknown {
  return signal?.reason ?? new DOMException("Aborted", "AbortError");
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Retry-After in ms (delta-seconds or HTTP date), or null when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | null {
  if (header == null || !header.trim()) return null;
  const raw = header.trim();
  if (/^\d+$/.test(raw)) return Number(raw) * 1000;
  const at = Date.parse(raw);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, at - now);
}

function rateLimited(origin: string, until: number): Response {
  return new Response(JSON.stringify({ reason: "open_meteo_backoff", origin }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      [OPEN_METEO_BACKOFF_HEADER]: new Date(until).toISOString(),
    },
  });
}

export function createOpenMeteoGate(options: OpenMeteoGateOptions = {}): OpenMeteoGate {
  const maxConcurrent = Math.max(1, options.maxConcurrent ?? OPEN_METEO_MAX_CONCURRENT);
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const backoff = new Map<string, number>();
  const waiters: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  let active = 0;

  const release = () => {
    const next = waiters.shift();
    if (next) next.resolve();
    else active -= 1;
  };

  const acquire = (signal?: AbortSignal | null): Promise<void> => {
    if (signal?.aborted) return Promise.reject(abortError(signal));
    if (active < maxConcurrent) {
      active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve: () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        },
        reject,
      };
      const onAbort = () => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        reject(abortError(signal));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      waiters.push(waiter);
    });
  };

  const limited = async (fetcher: Fetcher, input: RequestInfo | URL, init?: RequestInit) => {
    await acquire(init?.signal);
    try {
      return await fetcher(input, init);
    } finally {
      release();
    }
  };

  const remember = (origin: string, retryAfter: number | null) => {
    const window = Math.min(
      Math.max(OPEN_METEO_BACKOFF_MS, retryAfter ?? 0),
      OPEN_METEO_BACKOFF_MAX_MS,
    );
    const until = now() + window;
    backoff.set(origin, until);
    return until;
  };

  const backoffUntil = (origin: string) => {
    const until = backoff.get(origin) ?? 0;
    if (until && until <= now()) {
      backoff.delete(origin);
      return 0;
    }
    return until;
  };

  return {
    get active() {
      return active;
    },
    get queued() {
      return waiters.length;
    },
    backoffUntil,
    wrap(fetcher) {
      const wrapped = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
        const origin = new URL(url).origin;
        const blockedUntil = backoffUntil(origin);
        if (blockedUntil) return rateLimited(origin, blockedUntil);
        const first = await limited(fetcher, input, init);
        if (first.status !== 429) return first;
        const wait = retryAfterMs(first.headers.get("retry-after"), now());
        await first.body?.cancel().catch(() => undefined);
        if (wait != null && wait > OPEN_METEO_RETRY_AFTER_CAP_MS) {
          return rateLimited(origin, remember(origin, wait));
        }
        const delay = (wait ?? OPEN_METEO_DEFAULT_RETRY_MS) + random() * OPEN_METEO_RETRY_JITTER_MS;
        await sleep(delay, init?.signal);
        // Another caller may have recorded a back-off while this one waited.
        const lateBlock = backoffUntil(origin);
        if (lateBlock) return rateLimited(origin, lateBlock);
        const second = await limited(fetcher, input, init);
        if (second.status === 429) {
          const again = retryAfterMs(second.headers.get("retry-after"), now());
          await second.body?.cancel().catch(() => undefined);
          return rateLimited(origin, remember(origin, again));
        }
        return second;
      };
      return wrapped as Fetcher;
    },
  };
}

let shared: OpenMeteoGate | undefined;
/** One gate per server process, shared by every Open-Meteo relay. */
export const sharedOpenMeteoGate = () => (shared ??= createOpenMeteoGate());
