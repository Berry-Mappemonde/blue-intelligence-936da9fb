// Shared back-off for Open-Meteo calls made by this server (sargassum forcing, CAMS dust, sediment).
// Wraps a fetcher: limits concurrent calls, retries a 429 once (short Retry-After only, with jitter),
// and remembers the 429 for a short window across every *.open-meteo.com host, so a burst of
// visitors does not keep hitting the shared limit. State is per server process (per isolate on
// the edge). It never changes the request itself.

type Fetcher = typeof fetch;

export const OPEN_METEO_MAX_CONCURRENT = 2;
/**
 * Longest wait before the single retry. The relays that use this gate stop at 8 s, so the wait
 * must leave room for the first call and the retry: a longer Retry-After skips the retry.
 */
export const OPEN_METEO_RETRY_WAIT_CAP_MS = 2_000;
/** Wait used when a 429 carries no usable Retry-After header. */
export const OPEN_METEO_DEFAULT_RETRY_MS = 1_000;
export const OPEN_METEO_RETRY_JITTER_MS = 500;
export const OPEN_METEO_BACKOFF_MS = 60_000;
/** Longest back-off accepted from a Retry-After header. */
export const OPEN_METEO_BACKOFF_MAX_MS = 300_000;
/**
 * A slot held longer than the relay ceiling is treated as leaked (a cancelled request on the
 * edge may never run its `finally`) and is reclaimed. Queued callers give up after the same time.
 */
export const OPEN_METEO_LEASE_MS = 8_000;
export const OPEN_METEO_BACKOFF_HEADER = "X-BI-Backoff";

export interface OpenMeteoGateOptions {
  maxConcurrent?: number;
  leaseMs?: number;
  now?: () => number;
  random?: () => number;
}

export interface OpenMeteoGate {
  wrap(fetcher: Fetcher): Fetcher;
  /** Back-off end time (ms) for the host family of a URL or origin, or 0. */
  backoffUntil(urlOrOrigin: string): number;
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

/**
 * Retry-After in ms: delta-seconds (decimals allowed) or a future HTTP date.
 * Negative, past or unreadable values return null so the caller uses its default.
 */
export function retryAfterMs(header: string | null, now: number): number | null {
  const raw = header?.trim() ?? "";
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  // An HTTP date always has a weekday or month name; this keeps "-1" or "1.5" from parsing as a year.
  if (!/[a-z]/i.test(raw)) return null;
  const at = Date.parse(raw);
  if (!Number.isFinite(at) || at <= now) return null;
  return at - now;
}

/** All Open-Meteo hosts share one account limit, so they share one back-off. */
export function openMeteoFamily(urlOrOrigin: string): string {
  const url = new URL(urlOrOrigin);
  return url.hostname === "open-meteo.com" || url.hostname.endsWith(".open-meteo.com")
    ? "open-meteo.com"
    : url.origin;
}

function rateLimited(family: string, until: number): Response {
  return new Response(JSON.stringify({ reason: "open_meteo_backoff", family }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      [OPEN_METEO_BACKOFF_HEADER]: new Date(until).toISOString(),
    },
  });
}

interface Waiter {
  grant: (lease: number) => void;
  fail: (error: unknown) => void;
}

export function createOpenMeteoGate(options: OpenMeteoGateOptions = {}): OpenMeteoGate {
  const maxConcurrent = Math.max(1, options.maxConcurrent ?? OPEN_METEO_MAX_CONCURRENT);
  const leaseMs = options.leaseMs ?? OPEN_METEO_LEASE_MS;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const backoff = new Map<string, number>();
  /** Lease id -> time acquired. */
  const leases = new Map<number, number>();
  const waiters: Waiter[] = [];
  let nextLease = 1;
  let pumpTimer: ReturnType<typeof setTimeout> | undefined;

  const reclaim = () => {
    const cutoff = now() - leaseMs;
    for (const [id, at] of leases) if (at <= cutoff) leases.delete(id);
  };

  const take = () => {
    const id = nextLease++;
    leases.set(id, now());
    return id;
  };

  const pump = () => {
    reclaim();
    while (waiters.length && leases.size < maxConcurrent) waiters[0]!.grant(take());
    if (pumpTimer) clearTimeout(pumpTimer);
    pumpTimer = undefined;
    // Waiters behind leaked leases: wake up when the oldest lease can be reclaimed.
    if (waiters.length && leases.size) {
      const oldest = Math.min(...leases.values());
      pumpTimer = setTimeout(pump, Math.max(0, oldest + leaseMs - now()) + 1);
    }
  };

  const release = (id: number) => {
    leases.delete(id);
    pump();
  };

  const acquire = (signal?: AbortSignal | null): Promise<number> => {
    if (signal?.aborted) return Promise.reject(abortError(signal));
    reclaim();
    if (leases.size < maxConcurrent && !waiters.length) return Promise.resolve(take());
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
      };
      const waiter: Waiter = {
        grant: (lease) => {
          done();
          resolve(lease);
        },
        fail: (error) => {
          done();
          reject(error);
        },
      };
      const onAbort = () => waiter.fail(abortError(signal));
      const timer = setTimeout(() => {
        // A leaked lease may expire at this same moment: reclaim before giving up.
        pump();
        if (waiters.includes(waiter))
          waiter.fail(new DOMException("Open-Meteo queue wait timed out", "TimeoutError"));
      }, leaseMs);
      signal?.addEventListener("abort", onAbort, { once: true });
      waiters.push(waiter);
      pump();
    });
  };

  const limited = async (fetcher: Fetcher, input: RequestInfo | URL, init?: RequestInit) => {
    const lease = await acquire(init?.signal);
    try {
      return await fetcher(input, init);
    } finally {
      release(lease);
    }
  };

  const backoffUntil = (urlOrOrigin: string) => {
    const family = openMeteoFamily(urlOrOrigin);
    const until = backoff.get(family) ?? 0;
    if (until && until <= now()) {
      backoff.delete(family);
      return 0;
    }
    return until;
  };

  const remember = (family: string, retryAfter: number | null) => {
    const window = Math.min(
      Math.max(OPEN_METEO_BACKOFF_MS, retryAfter ?? 0),
      OPEN_METEO_BACKOFF_MAX_MS,
    );
    const until = Math.max(backoff.get(family) ?? 0, now() + window);
    backoff.set(family, until);
    return until;
  };

  return {
    get active() {
      reclaim();
      return leases.size;
    },
    get queued() {
      return waiters.length;
    },
    backoffUntil,
    wrap(fetcher) {
      const wrapped = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
        const family = openMeteoFamily(url);
        const blockedUntil = backoffUntil(url);
        if (blockedUntil) return rateLimited(family, blockedUntil);
        const first = await limited(fetcher, input, init);
        if (first.status !== 429) return first;
        const wait = retryAfterMs(first.headers.get("retry-after"), now());
        await first.body?.cancel().catch(() => undefined);
        // Record the back-off first, so a burst stops here even if this request then times out.
        const until = remember(family, wait);
        if (wait != null && wait > OPEN_METEO_RETRY_WAIT_CAP_MS) return rateLimited(family, until);
        const delay = Math.min(
          OPEN_METEO_RETRY_WAIT_CAP_MS,
          (wait ?? OPEN_METEO_DEFAULT_RETRY_MS) + random() * OPEN_METEO_RETRY_JITTER_MS,
        );
        await sleep(delay, init?.signal);
        // The single retry is the probe: it goes out despite the back-off it just recorded.
        const second = await limited(fetcher, input, init);
        if (second.status === 429) {
          const again = retryAfterMs(second.headers.get("retry-after"), now());
          await second.body?.cancel().catch(() => undefined);
          return rateLimited(family, remember(family, again));
        }
        if (second.ok) backoff.delete(family);
        return second;
      };
      return wrapped as Fetcher;
    },
  };
}

let shared: OpenMeteoGate | undefined;
/** One gate per server process, shared by every Open-Meteo relay. */
export const sharedOpenMeteoGate = () => (shared ??= createOpenMeteoGate());
