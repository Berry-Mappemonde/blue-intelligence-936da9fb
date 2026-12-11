import { useRef } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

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
