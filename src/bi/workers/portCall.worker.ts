import { assemblePortCall, type PortCallAssembleInput } from "../../lib/port-call";

const ctx = globalThis as unknown as {
  onmessage: ((event: MessageEvent<PortCallAssembleInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: assemblePortCall(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
