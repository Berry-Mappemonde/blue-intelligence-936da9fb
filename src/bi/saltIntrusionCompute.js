// Runs the saltwater derivation in a worker, or after a setTimeout(0) yield where Worker is unavailable.
import { runSaltIntrusionCompute } from "@/lib/salt-intrusion";

export function startSaltCompute(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    const fallback = () => {
      let cancelled = false;
      const id = setTimeout(() => {
        try {
          if (!cancelled) resolve(runSaltIntrusionCompute(input.report, input.thresholdPsu));
        } catch (error) {
          reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
        }
      }, 0);
      cancel = () => {
        cancelled = true;
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
    };
    if (typeof Worker === "undefined") {
      fallback();
      return;
    }
    try {
      const worker = new Worker(new URL("./workers/saltIntrusion.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) {
          resolve(event.data.result);
        } else {
          reject(new Error(event.data?.error ?? "COMPUTE_FAILED"));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        fallback();
      };
      worker.postMessage(input);
      cancel = () => {
        worker.terminate();
        reject(new Error("CANCELLED"));
      };
    } catch {
      fallback();
    }
  });
  return { promise, cancel: () => cancel() };
}
