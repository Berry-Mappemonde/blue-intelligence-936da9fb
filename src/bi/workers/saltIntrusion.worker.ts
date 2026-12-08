// Log-log fit, PSS-78 and Ghyben-Herzberg for the saltwater panel. Off the UI thread.
import { runSaltIntrusionCompute, type SaltReport } from "../../lib/salt-intrusion";

interface Job {
  report: SaltReport;
  thresholdPsu: number | null;
}
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<Job>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({
      ok: true,
      result: runSaltIntrusionCompute(event.data.report, event.data.thresholdPsu),
    });
  } catch (error) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
