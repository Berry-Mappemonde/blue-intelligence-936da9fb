// Server-only diagnostics for rejected AI brief drafts.
// Takes only fixed fields: never model text, ledger text, headers or keys.
import type { RejectionCode } from "./ai-brief";

export type AiBriefRejectionStage = "draft" | "repair" | "sourced-fallback" | "render";

/** Reply metadata only: finish_reason and token counts, never model text. */
export interface AiBriefReplyDiagnostics {
  finishReason?: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
}

export function logAiBriefRejection(entry: {
  provider: string;
  model: string;
  stage: AiBriefRejectionStage;
  code: RejectionCode;
  rejectedTokens?: string[];
  reply?: AiBriefReplyDiagnostics;
}): void {
  console.warn("[ai-brief] draft rejected", {
    provider: entry.provider,
    model: entry.model,
    stage: entry.stage,
    code: entry.code,
    rejectedTokens: (entry.rejectedTokens ?? [])
      .filter((token) => /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token))
      .slice(0, 8),
    ...(entry.reply && Object.keys(entry.reply).length ? { reply: entry.reply } : {}),
  });
}
