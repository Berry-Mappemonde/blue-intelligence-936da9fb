// Episode scan and dry-deposition products off the main thread.
// Rows are posted in. This worker does not fetch and does not accept a URL.
import { screenSalDust, type SalDustJob } from "../../lib/sal-dust";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<SalDustJob>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: screenSalDust(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
