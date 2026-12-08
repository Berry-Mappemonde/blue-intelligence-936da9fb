import { computeHypoxia } from "@/lib/hypoxia-physics";

function inline(input, resolve, reject) {
  try {
    resolve(computeHypoxia(input));
  } catch (error) {
    reject(error instanceof Error ? error : new Error("COMPUTE_FAILED"));
  }
}

/** Runs computeHypoxia in a Web Worker, or after a setTimeout(0) yield where Worker is unavailable. */
export function startHypoxiaCompute(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    if (typeof Worker === "undefined") {
      const id = setTimeout(() => inline(input, resolve, reject), 0);
      cancel = () => {
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
      return;
    }
    let worker;
    try {
      worker = new Worker(new URL("./workers/hypoxiaScreening.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      const id = setTimeout(() => inline(input, resolve, reject), 0);
      cancel = () => {
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
      return;
    }
    worker.onmessage = (event) => {
      worker.terminate();
      if (event.data?.ok) resolve(event.data.result);
      else reject(new Error(event.data?.error ?? "COMPUTE_FAILED"));
    };
    worker.onerror = () => {
      worker.terminate();
      const id = setTimeout(() => inline(input, resolve, reject), 0);
      cancel = () => {
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
    };
    worker.postMessage(input);
    cancel = () => {
      worker.terminate();
      reject(new Error("CANCELLED"));
    };
  });
  return { promise, cancel: () => cancel() };
}
