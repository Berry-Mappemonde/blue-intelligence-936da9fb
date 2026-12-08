// Starts the SAL worker, or the same pure function after a setTimeout(0) yield when Worker is unavailable.
import { screenSalDust } from "@/lib/sal-dust";

export function startSalDust(job) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    const local = () => {
      const id = setTimeout(() => {
        try {
          resolve(screenSalDust(job));
        } catch (error) {
          reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
        }
      }, 0);
      cancel = () => {
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
    };
    if (typeof Worker === "undefined") {
      local();
      return;
    }
    try {
      const worker = new Worker(new URL("./workers/salDust.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) resolve(event.data.result);
        else reject(new Error(event.data?.error ?? "COMPUTE_FAILED"));
      };
      worker.onerror = () => {
        worker.terminate();
        local();
      };
      worker.postMessage(job);
      cancel = () => {
        worker.terminate();
        reject(new Error("CANCELLED"));
      };
    } catch {
      local();
    }
  });
  return { promise, cancel: () => cancel() };
}
