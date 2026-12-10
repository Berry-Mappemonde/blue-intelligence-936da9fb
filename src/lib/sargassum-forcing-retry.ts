/** One same-origin retry after a short pause. The server gate still does the upstream retry. */
export const SARGASSUM_FORCING_CLIENT_RETRY_MS = 1_500;

export function isForcingRateLimit(error: unknown): boolean {
  return error instanceof Error && error.message === "RATE_LIMIT";
}

export function waitForcingRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Tries once more after the pause when the error is RATE_LIMIT. Any other error is not retried. */
export async function withRateLimitRetry<T>(
  run: () => Promise<T>,
  wait: (ms: number, signal?: AbortSignal) => Promise<void> = waitForcingRetry,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (signal?.aborted || !isForcingRateLimit(error)) throw error;
    await wait(SARGASSUM_FORCING_CLIENT_RETRY_MS, signal);
    return run();
  }
}
