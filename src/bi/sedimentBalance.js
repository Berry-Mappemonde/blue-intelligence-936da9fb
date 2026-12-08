import { runSedimentBalance } from "@/lib/sediment-budget";

/** Runs the sediment balance in a worker, or after setTimeout(0) when Worker is missing or throws. */
export function startSedimentBalance(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const runLocal = () => {
      const id = setTimeout(() => {
        try {
          finish(runSedimentBalance(input));
        } catch (error) {
          fail(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
        }
      }, 0);
      cancel = () => {
        clearTimeout(id);
        fail(new Error("CANCELLED"));
      };
    };
    if (typeof Worker === "undefined") {
      runLocal();
      return;
    }
    try {
      const worker = new Worker(new URL("./workers/sedimentBalance.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) finish(event.data.result);
        else fail(new Error(event.data?.error ?? "COMPUTE_FAILED"));
      };
      worker.onerror = () => {
        worker.terminate();
        fail(new Error("COMPUTE_FAILED"));
      };
      worker.postMessage(input);
      cancel = () => {
        worker.terminate();
        fail(new Error("CANCELLED"));
      };
    } catch {
      runLocal();
    }
  });
  return {
    promise,
    cancel: () => {
      try {
        cancel();
      } catch {
        /* The worker promise is already settled. */
      }
    },
  };
}
