import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readSourceCache, writeSourceCache } from "./sourceCache";

// Each source stops waiting after this long, so a line cannot say "loading" forever.
export const SOURCE_TIMEOUT_MS = 15_000;

/** A child signal that aborts with the parent, or on its own after `ms`. */
export function withDeadline(parent, ms) {
  const controller = new AbortController();
  const follow = () => controller.abort(parent.reason);
  if (parent.aborted) follow();
  else parent.addEventListener("abort", follow, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException("Source timed out", "TimeoutError")),
    ms,
  );
  return {
    signal: controller.signal,
    clear: () => {
      clearTimeout(timer);
      parent.removeEventListener("abort", follow);
    },
  };
}

const LOADING = { status: "loading" };

function resolvedPayload(value) {
  if (!value || value.status === "loading") return false;
  return (
    value.data != null ||
    value.status === "ok" ||
    value.status === "ready" ||
    value.status === "outside" ||
    Array.isArray(value.features)
  );
}

/** A later timeout must not replace a resolved answer with an empty error. */
function keepsResolved(previous, next) {
  if (!resolvedPayload(previous) || !next) return false;
  const failed = next.data == null && (next.status === "error" || next.error);
  return failed && next.status !== "ok";
}

/**
 * One independent source: its own request, state and Retry. Disabled when `key`
 * is null. A resolved answer for this key is kept and shown again on remount,
 * so leaving Overview and coming back does not return to "Loading…".
 * Retry (revision > 0) still starts from loading.
 */
export function useSource(key, load) {
  const [revision, setRevision] = useState(0);
  const requestKey = key == null ? null : `${key}#${revision}`;
  const cacheKey = key == null ? null : `${key}#0`;
  const [state, setState] = useState(() => {
    const hit = key == null ? undefined : readSourceCache(`${key}#0`);
    return hit ? { ...hit, key: `${key}#0` } : { key: null, ...LOADING };
  });
  const loadRef = useRef(load);
  loadRef.current = load;
  const cached = revision === 0 && cacheKey ? readSourceCache(cacheKey) : undefined;
  const shown =
    state.key === requestKey ? state : cached ? { ...cached, key: requestKey } : LOADING;
  useEffect(() => {
    if (requestKey == null) return undefined;
    const controller = new AbortController();
    const hit = revision === 0 ? readSourceCache(cacheKey) : undefined;
    if (hit) setState({ ...hit, key: requestKey });
    loadRef.current(controller.signal, (next) => {
      if (controller.signal.aborted || !next || next.status === "loading") return;
      const previous = readSourceCache(cacheKey);
      if (keepsResolved(previous, next)) return;
      writeSourceCache(cacheKey, next);
      setState({ ...next, key: requestKey });
    });
    return () => controller.abort();
  }, [requestKey, revision, cacheKey]);
  return [shown, () => setRevision((value) => value + 1)];
}

/**
 * A polite live region. Retry moves focus to the line itself (the button goes
 * away while the source reloads), so keyboard users are not dropped to the page.
 */
export function SourceLine({ text, retryLabel, onRetry, title, testId }) {
  const line = useRef(null);
  return (
    <div
      ref={line}
      tabIndex={-1}
      role="status"
      className="flex items-center gap-2"
      data-testid={testId}
    >
      <p title={title}>{text}</p>
      {onRetry && (
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          onClick={() => {
            line.current?.focus();
            onRetry();
          }}
          aria-label={retryLabel}
          title={retryLabel}
          data-testid={testId && `${testId}-retry`}
        >
          <RefreshCw />
        </Button>
      )}
    </div>
  );
}

/**
 * Call `notice` after SOURCE_TIMEOUT_MS if the read is still open.
 * The live request is left running; a later answer can replace the notice.
 */
export function noticeIfStillWaiting(signal, notice) {
  const timer = setTimeout(() => {
    if (!signal.aborted) notice();
  }, SOURCE_TIMEOUT_MS);
  return () => clearTimeout(timer);
}

/** Relay error code for a failed client read. Display maps this through sourceErrorText. */
export function relayErrorCode(error) {
  const body = error?.response?.data;
  const relay = body?.error?.code || body?.code;
  if (typeof relay === "string" && relay.trim()) return relay.trim();
  const status = error?.response?.status;
  if (typeof status === "number") return `HTTP_${status}`;
  if (error?.code === "ECONNABORTED") return "TIMEOUT";
  return "NETWORK";
}
