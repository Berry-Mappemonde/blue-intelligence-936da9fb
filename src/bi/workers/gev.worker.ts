// GEV maximum likelihood off the main thread. The pure solver lives in compound-flood.ts.
import { fitGevMle } from "../../lib/compound-flood";

interface GevRequest {
  annualMaxima?: unknown;
  returnPeriods?: number[];
  shape?: "gev" | "gumbel";
}

export function handleGevMessage(
  data: GevRequest | null | undefined,
): { ok: boolean; result?: ReturnType<typeof fitGevMle>; error?: string } | null {
  if (!data || !Array.isArray(data.annualMaxima)) return null;
  const annualMaxima = data.annualMaxima.filter(
    (value): value is number => typeof value === "number",
  );
  try {
    const result = fitGevMle(annualMaxima, {
      ...(data.shape ? { shape: data.shape } : {}),
      ...(data.returnPeriods ? { returnPeriods: data.returnPeriods } : {}),
    });
    return { ok: result.ok, result };
  } catch (error: unknown) {
    return { ok: false, error: error instanceof Error ? error.message : "COMPUTE_FAILED" };
  }
}

const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<GevRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

ctx.onmessage = (event) => {
  const reply = handleGevMessage(event.data);
  if (reply) ctx.postMessage(reply);
};
