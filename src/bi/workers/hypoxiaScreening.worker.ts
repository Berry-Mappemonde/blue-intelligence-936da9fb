import { computeHypoxia, type HypoxiaComputeInput } from "../../lib/hypoxia-physics";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<HypoxiaComputeInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: computeHypoxia(event.data) });
  } catch (error) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
