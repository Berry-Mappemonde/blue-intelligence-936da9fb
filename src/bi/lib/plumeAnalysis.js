import { analysePlume } from "@/lib/plume-response";

/** Prefer the worker. Where Worker is missing, yield once and run the same function. */
export function startPlumeAnalysis(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
    };
    const inline = () => {
      try {
        finish(analysePlume(input));
      } catch (error) {
        fail(error);
      }
    };
    if (typeof Worker === "undefined") {
      const id = setTimeout(inline, 0);
      cancel = () => {
        clearTimeout(id);
        fail(new Error("CANCELLED"));
      };
      return;
    }
    try {
      const worker = new Worker(new URL("../workers/plumeResponse.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => {
        worker.terminate();
        if (event.data?.ok) {
          finish(event.data.result);
        } else {
          fail(new Error(event.data?.error ?? "COMPUTE_FAILED"));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        inline();
      };
      worker.postMessage(input);
      cancel = () => {
        worker.terminate();
        fail(new Error("CANCELLED"));
      };
    } catch {
      const id = setTimeout(inline, 0);
      cancel = () => {
        clearTimeout(id);
        fail(new Error("CANCELLED"));
      };
    }
  });
  return { promise, cancel: () => cancel() };
}
