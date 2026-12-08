// Hourly RK2 particle cloud. The main thread fetches relays; this thread only integrates.
import { runDrift, type DriftInput } from "../../lib/sargassum-drift";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<DriftInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: runDrift(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
