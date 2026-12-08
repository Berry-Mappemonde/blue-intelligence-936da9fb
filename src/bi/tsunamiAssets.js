// Shared, cached client loaders for the committed Slab2/ETOPO assets (panel + map layer).
import { fetchGrids, fetchSidecars } from "@/lib/tsunami-assets";
import { screeningHazard } from "@/lib/tsunami-physics";

let sidecars = null,
  grids = null;
const f = (url, init) => fetch(url, init);
export function loadSidecarsOnce() {
  if (!sidecars)
    sidecars = fetchSidecars(f).catch((e) => {
      sidecars = null;
      throw e;
    });
  return sidecars;
}
export function loadGridsOnce() {
  if (!grids)
    grids = fetchGrids(f).catch((e) => {
      grids = null;
      throw e;
    });
  return grids;
}
/** Runs screeningHazard in a Web Worker, or after a setTimeout(0) yield where Worker is unavailable. */
export function startScreening(input) {
  let cancel = () => {};
  const promise = new Promise((resolve, reject) => {
    if (typeof Worker !== "undefined") {
      const worker = new Worker(new URL("./workers/tsunamiScreening.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (e) => {
        worker.terminate();
        if (e.data?.ok) {
          resolve(e.data.result);
        } else {
          reject(new Error(e.data?.error ?? "COMPUTE_FAILED"));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        reject(new Error("COMPUTE_FAILED"));
      };
      worker.postMessage(input);
      cancel = () => {
        worker.terminate();
        reject(new Error("CANCELLED"));
      };
    } else {
      let cancelled = false;
      const id = setTimeout(() => {
        loadGridsOnce().then(({ slab2, etopo }) => {
          if (!cancelled) resolve(screeningHazard({ ...input, slab2, etopo }));
        }, reject);
      }, 0);
      cancel = () => {
        cancelled = true;
        clearTimeout(id);
        reject(new Error("CANCELLED"));
      };
    }
  });
  return { promise, cancel: () => cancel() };
}
