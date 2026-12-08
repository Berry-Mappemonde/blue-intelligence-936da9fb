import { runDrift } from "@/lib/sargassum-drift";

/** Runs the particle cloud in a Web Worker, or on the next turn where Worker is unavailable. */
export function startSargassumDrift(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    const onMainThread = () => {
      const id = setTimeout(() => {
        try {
          resolve(runDrift(input));
        } catch (error) {
          reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
        }
      }, 0);
      return () => {
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
    };
    if (typeof Worker === "undefined") {
      cancel = onMainThread();
      return;
    }
    try {
      const worker = new Worker(new URL("./workers/sargassumDrift.worker.ts", import.meta.url), {
        type: "module",
      });
      let settled = false;
      const finish = (handler) => {
        if (settled) return;
        settled = true;
        worker.terminate();
        handler();
      };
      worker.onmessage = (event) => {
        finish(() =>
          event.data?.ok
            ? resolve(event.data.result)
            : reject(new Error(event.data?.error ?? "COMPUTE_FAILED")),
        );
      };
      worker.onerror = () => {
        finish(() => {
          try {
            resolve(runDrift(input));
          } catch (error) {
            reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
          }
        });
      };
      worker.postMessage(input);
      cancel = () => finish(() => reject(new Error("CANCELLED")));
    } catch {
      cancel = onMainThread();
    }
  });
  return { promise, cancel: () => cancel() };
}
