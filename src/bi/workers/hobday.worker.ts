import { buildM3Analysis, type M3BuildInput } from "../../lib/marine-heatwave";

const ctx = globalThis as unknown as {
  onmessage: ((event: MessageEvent<M3BuildInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: buildM3Analysis(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
