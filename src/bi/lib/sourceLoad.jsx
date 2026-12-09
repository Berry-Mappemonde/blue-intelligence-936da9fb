import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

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

/**
 * One independent source: its own request, state and Retry. Disabled when `key`
 * is null. State is stored with its request key, so a place change or Retry
 * reads as loading straight away instead of showing the previous answer.
 */
export function useSource(key, load) {
  const [revision, setRevision] = useState(0);
  const requestKey = key == null ? null : `${key}#${revision}`;
  const [state, setState] = useState({ key: null, ...LOADING });
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (requestKey == null) return undefined;
    const controller = new AbortController();
    loadRef.current(controller.signal, (next) => {
      if (!controller.signal.aborted) setState({ ...next, key: requestKey });
    });
    return () => controller.abort();
  }, [requestKey]);
  return [state.key === requestKey ? state : LOADING, () => setRevision((value) => value + 1)];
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

/** True once `active` has stayed true for SOURCE_TIMEOUT_MS. `attempt` starts the wait over. */
export function useLoadingGaveUp(active, attempt = 0) {
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    setGaveUp(false);
    if (!active) return undefined;
    const timer = setTimeout(() => setGaveUp(true), SOURCE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [active, attempt]);
  return Boolean(active) && gaveUp;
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
