import { runSedimentBalance, type SedimentBalanceInput } from "../../lib/sediment-budget";

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<SedimentBalanceInput>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  try {
    ctx.postMessage({ ok: true, result: runSedimentBalance(event.data) });
  } catch (error: unknown) {
    ctx.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "COMPUTE_FAILED",
    });
  }
};
