// Runs the plume statistics off the main thread. The same function is the setTimeout fallback.
import { analysePlume, type PlumeAnalysisInput } from "../../lib/plume-response";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<PlumeAnalysisInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: analysePlume(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
