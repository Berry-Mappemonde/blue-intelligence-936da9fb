// Server-only AI brief. LOVABLE_API_KEY and NVIDIA_API_KEY are read from the environment and never logged or returned.
import { createHash } from "node:crypto";
import { createCloudRelayStore } from "./relay-store.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import {
  AI_BRIEF_CACHE_SECONDS,
  AI_BRIEF_MAX_TOKENS,
  AI_BRIEF_MODEL_ID,
  AI_GATEWAY_URL,
  AI_PROVIDER_LOVABLE,
  AI_PROVIDER_NVIDIA,
  NVIDIA_NIM_MODEL_ID,
  NVIDIA_NIM_URL,
  buildGatewayMessages,
  buildRepairMessages,
  limitationsFor,
  parseBriefRequest,
  renderAcceptedBrief,
  validateModelBrief,
  type PlaceLedger,
  type RejectionCode,
} from "./ai-brief";
import {
  logAiBriefRejection,
  type AiBriefRejectionStage,
  type AiBriefReplyDiagnostics,
} from "./ai-brief-log.server";

const PUBLIC = {
  METHOD_NOT_ALLOWED: "AI brief accepts POST only.",
  INVALID_LEDGER: "The place ledger was rejected. No brief was returned.",
  TOO_LARGE: "The place ledger is too large. No brief was returned.",
  GATEWAY_UNAVAILABLE: "The AI brief is unavailable. Place data on the card is unchanged.",
  VALIDATION_REJECTED:
    "The draft brief was rejected because it did not match the sourced facts. No brief was returned.",
} as const;

const MODEL_TOKEN = /^[A-Za-z0-9._:@/-]{1,160}$/;

type ProviderId = typeof AI_PROVIDER_LOVABLE | typeof AI_PROVIDER_NVIDIA;
interface ChatProvider {
  provider: ProviderId;
  model: string;
  url: string;
  secret: string;
}
type ProviderFailure = "fallback" | "terminal" | "rejected";
type Draft =
  | { ok: true; brief: string; factIds: string[]; source?: "sourced-fallback" }
  | { ok: false; failure: "fallback" }
  | { ok: false; failure: "terminal" | "rejected"; response: Response };

function json(status: number, body: Record<string, unknown>, allow?: string) {
  const headers = new Headers({ "Cache-Control": "no-store", "Content-Type": "application/json" });
  if (allow) headers.set("Allow", allow);
  return new Response(JSON.stringify(body), { status, headers });
}
function failed(
  status: number,
  code: keyof typeof PUBLIC,
  lang: "en" | "fr" = "en",
  allow?: string,
  reason?: RejectionCode,
) {
  return json(
    status,
    {
      brief: null,
      provider: null,
      model: null,
      modelId: AI_BRIEF_MODEL_ID,
      fallback_used: false,
      factIds: [],
      limitations: limitationsFor(lang),
      cache: { hit: false, stored: false, ttlSeconds: AI_BRIEF_CACHE_SECONDS },
      error: { code, message: PUBLIC[code], ...(reason ? { reason } : {}) },
    },
    allow,
  );
}
function succeeded(
  brief: string,
  factIds: string[],
  lang: "en" | "fr",
  cache: { hit: boolean; stored: boolean },
  meta: { provider: ProviderId; model: string; fallback_used: boolean },
) {
  return json(200, {
    brief,
    provider: meta.provider,
    model: meta.model,
    modelId: meta.model,
    fallback_used: meta.fallback_used,
    factIds,
    limitations: limitationsFor(lang),
    cache: { ...cache, ttlSeconds: AI_BRIEF_CACHE_SECONDS },
  });
}
function canonical(ledger: PlaceLedger): string {
  return JSON.stringify({
    schema: ledger.schema,
    place: ledger.place,
    facts: [...ledger.facts].sort((a, b) => a.id.localeCompare(b.id)),
    untrustedText: [...ledger.untrustedText].sort((a, b) => a.id.localeCompare(b.id)),
  });
}
function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
function messageText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  const first = Array.isArray(choices) ? choices[0] : null;
  const content =
    first && typeof first === "object"
      ? (first as { message?: { content?: unknown } }).message?.content
      : null;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) =>
      part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
        ? (part as { text: string }).text
        : "",
    )
    .join("");
  return text.trim() ? text : null;
}
/** finish_reason and token counts only; never message text. */
function replyDiagnostics(payload: unknown): AiBriefReplyDiagnostics {
  if (!payload || typeof payload !== "object") return {};
  const choices = (payload as { choices?: unknown }).choices;
  const first = Array.isArray(choices)
    ? (choices[0] as Record<string, unknown> | undefined)
    : undefined;
  const reason = first && typeof first === "object" ? first["finish_reason"] : undefined;
  const usage = (payload as { usage?: unknown }).usage;
  const count = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
  const record = (value: unknown) =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
  const u = record(usage);
  const details = record(u?.["completion_tokens_details"]);
  const out: AiBriefReplyDiagnostics = {};
  if (typeof reason === "string" && /^[A-Za-z_]{1,32}$/.test(reason)) out.finishReason = reason;
  const prompt = count(u?.["prompt_tokens"]);
  const completion = count(u?.["completion_tokens"]);
  const reasoning = count(details?.["reasoning_tokens"]);
  if (prompt !== undefined) out.promptTokens = prompt;
  if (completion !== undefined) out.completionTokens = completion;
  if (reasoning !== undefined) out.reasoningTokens = reasoning;
  return out;
}
function containsKey(value: string, key: string): boolean {
  return key.length > 0 && value.includes(key);
}
function readKey(env: NodeJS.ProcessEnv, name: string): string | null {
  const value = env[name];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
function nimModel(env: NodeJS.ProcessEnv, secret: string): string {
  const raw = env["NVIDIA_NIM_MODEL"];
  if (typeof raw !== "string") return NVIDIA_NIM_MODEL_ID;
  const model = raw.trim();
  if (!MODEL_TOKEN.test(model) || /latest/i.test(model) || containsKey(model, secret))
    return NVIDIA_NIM_MODEL_ID;
  return model;
}
function pinnedChatUrl(url: string, origin: string): string | null {
  try {
    const endpoint = new URL(url);
    if (
      endpoint.protocol !== "https:" ||
      endpoint.origin !== origin ||
      endpoint.pathname !== "/v1/chat/completions"
    )
      return null;
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return null;
    return endpoint.toString();
  } catch {
    return null;
  }
}
function logRejection(
  provider: ChatProvider,
  stage: AiBriefRejectionStage,
  code: RejectionCode,
  rejectedTokens: string[] = [],
  reply?: AiBriefReplyDiagnostics,
) {
  logAiBriefRejection({
    provider: provider.provider,
    model: provider.model,
    stage,
    code,
    rejectedTokens,
    ...(reply ? { reply } : {}),
  });
}
function discard(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}

let sharedStore: RelayStore | undefined;
const cloudStore = () => (sharedStore ??= createCloudRelayStore());

export function createAiBriefHandler(
  options: {
    env?: NodeJS.ProcessEnv;
    fetcher?: typeof fetch;
    store?: RelayStore;
    now?: () => number;
  } = {},
) {
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const store = options.store ?? cloudStore();
  const now = options.now ?? Date.now;
  return async function aiBrief(request: Request): Promise<Response> {
    if (request.method !== "POST") return failed(405, "METHOD_NOT_ALLOWED", "en", "POST");
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > 100_000) return failed(413, "TOO_LARGE");
    let text = "";
    try {
      text = await request.text();
    } catch {
      return failed(400, "INVALID_LEDGER");
    }
    if (text.length > 100_000) return failed(413, "TOO_LARGE");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return failed(400, "INVALID_LEDGER");
    }
    const parsed = parseBriefRequest(body);
    if (!parsed.ok) return failed(400, "INVALID_LEDGER");
    const { lang, ledger } = parsed.request;
    const lovableKey = readKey(env, "LOVABLE_API_KEY");
    const nvidiaKey = readKey(env, "NVIDIA_API_KEY");
    if (!lovableKey && !nvidiaKey) return failed(503, "GATEWAY_UNAVAILABLE", lang);
    const lovableUrl = lovableKey
      ? pinnedChatUrl(AI_GATEWAY_URL, "https://ai.gateway.lovable.dev")
      : null;
    const nvidiaUrl = nvidiaKey
      ? pinnedChatUrl(NVIDIA_NIM_URL, "https://integrate.api.nvidia.com")
      : null;
    if ((lovableKey && !lovableUrl) || (nvidiaKey && !nvidiaUrl))
      return failed(503, "GATEWAY_UNAVAILABLE", lang);
    const lovable: ChatProvider | null =
      lovableKey && lovableUrl
        ? {
            provider: AI_PROVIDER_LOVABLE,
            model: AI_BRIEF_MODEL_ID,
            url: lovableUrl,
            secret: lovableKey,
          }
        : null;
    const nvidia: ChatProvider | null =
      nvidiaKey && nvidiaUrl
        ? {
            provider: AI_PROVIDER_NVIDIA,
            model: nimModel(env, nvidiaKey),
            url: nvidiaUrl,
            secret: nvidiaKey,
          }
        : null;
    const secrets = [lovable?.secret, nvidia?.secret].filter((item): item is string =>
      Boolean(item),
    );
    const leaks = (value: string) => secrets.some((secret) => containsKey(value, secret));
    const cacheKeyFor = (provider: ChatProvider) =>
      `ai-brief:v1:${provider.provider}:${provider.model}:${digest(canonical(ledger))}`;

    const ask = async (
      provider: ChatProvider,
      messages: { role: "system" | "user"; content: string }[],
    ): Promise<
      | { ok: true; content: string; reply: AiBriefReplyDiagnostics }
      | { ok: false; failure: ProviderFailure }
    > => {
      let response: Response;
      try {
        response = await fetcher(provider.url, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(20_000),
          headers: {
            Authorization: `Bearer ${provider.secret}`,
            Accept: "application/json",
            "Content-Type": "application/json",
            "User-Agent": "Blue-Intelligence/1.0 (AI brief; lovable.blueintelligence.online)",
          },
          body: JSON.stringify({
            model: provider.model,
            stream: false,
            max_tokens: AI_BRIEF_MAX_TOKENS,
            ...(provider.provider === AI_PROVIDER_NVIDIA ? { temperature: 0.1 } : {}),
            messages,
          }),
        });
      } catch {
        return { ok: false, failure: "fallback" };
      }
      if (response.status >= 300 && response.status < 400) {
        discard(response);
        return { ok: false, failure: "terminal" };
      }
      if (response.status === 402 || response.status === 429 || response.status >= 500) {
        discard(response);
        return { ok: false, failure: "fallback" };
      }
      if (!response.ok) {
        discard(response);
        return { ok: false, failure: "terminal" };
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        return { ok: false, failure: "fallback" };
      }
      // An empty reply (e.g. reasoning used the whole token budget) is an invalid draft, not a
      // terminal error: it is logged, repaired once, then replaced by the sourced fact list.
      const content = messageText(payload) ?? "";
      if (leaks(content)) return { ok: false, failure: "rejected" };
      return { ok: true, content, reply: replyDiagnostics(payload) };
    };

    const failureResult = (failure: ProviderFailure): Draft => {
      if (failure === "fallback") return { ok: false, failure };
      if (failure === "rejected")
        return {
          ok: false,
          failure,
          response: failed(422, "VALIDATION_REJECTED", lang, undefined, "INVALID_OUTPUT"),
        };
      return { ok: false, failure, response: failed(503, "GATEWAY_UNAVAILABLE", lang) };
    };

    const draftFrom = async (provider: ChatProvider): Promise<Draft> => {
      const first = await ask(provider, buildGatewayMessages(ledger));
      if (!first.ok) return failureResult(first.failure);
      let verdict = validateModelBrief(ledger, first.content);
      if (!verdict.ok)
        logRejection(provider, "draft", verdict.code, verdict.rejectedTokens, first.reply);
      if (!verdict.ok && verdict.code !== "INJECTION" && verdict.code !== "WARNING_PHRASE") {
        const repaired = await ask(provider, buildRepairMessages(ledger, verdict));
        if (!repaired.ok) return failureResult(repaired.failure);
        verdict = validateModelBrief(ledger, repaired.content);
        if (!verdict.ok)
          logRejection(provider, "repair", verdict.code, verdict.rejectedTokens, repaired.reply);
      }
      if (!verdict.ok && (verdict.code === "INVALID_OUTPUT" || verdict.code === "WARNING_PHRASE")) {
        const factIds = ledger.facts.map((fact) => fact.id);
        const fallback = renderAcceptedBrief(ledger, factIds, lang, "sourced-fallback");
        if (fallback.ok && !leaks(fallback.brief))
          return { ok: true, brief: fallback.brief, factIds, source: "sourced-fallback" };
        logRejection(provider, "sourced-fallback", fallback.ok ? "INVALID_OUTPUT" : fallback.code);
      }
      if (!verdict.ok)
        return {
          ok: false,
          failure: "rejected",
          response: failed(422, "VALIDATION_REJECTED", lang, undefined, verdict.code),
        };
      const selected = new Set(verdict.factIds);
      const factIds = ledger.facts.filter((fact) => selected.has(fact.id)).map((fact) => fact.id);
      const rendered = renderAcceptedBrief(ledger, factIds, lang);
      if (!rendered.ok || leaks(rendered.brief)) {
        logRejection(provider, "render", rendered.ok ? "INVALID_OUTPUT" : rendered.code);
        return {
          ok: false,
          failure: "rejected",
          response: failed(
            422,
            "VALIDATION_REJECTED",
            lang,
            undefined,
            rendered.ok ? "INVALID_OUTPUT" : rendered.code,
          ),
        };
      }
      return { ok: true, brief: rendered.brief, factIds };
    };

    const readCached = async (
      provider: ChatProvider,
      fallbackUsed: boolean,
    ): Promise<Response | null> => {
      try {
        const entry = await store.get(cacheKeyFor(provider));
        if (!entry || entry.expires <= now()) return null;
        const saved = JSON.parse(entry.text) as { factIds?: unknown; source?: unknown };
        if (!Array.isArray(saved.factIds) || !saved.factIds.every((id) => typeof id === "string"))
          return null;
        // A sourced fact list stands in for one bad draft; the next request asks the model again.
        if (saved.source === "sourced-fallback") return null;
        const rendered = renderAcceptedBrief(ledger, saved.factIds, lang);
        if (!rendered.ok || leaks(rendered.brief)) return null;
        return succeeded(
          rendered.brief,
          saved.factIds,
          lang,
          { hit: true, stored: true },
          {
            provider: provider.provider,
            model: provider.model,
            fallback_used: fallbackUsed,
          },
        );
      } catch {
        return null;
      }
    };

    const storeFacts = async (provider: ChatProvider, factIds: string[]) => {
      let stored = false;
      try {
        const entry: RelayEntry = {
          text: JSON.stringify({ factIds }),
          status: 200,
          headers: [["Content-Type", "application/json"]],
          expires: now() + AI_BRIEF_CACHE_SECONDS * 1000,
        };
        await store.set(cacheKeyFor(provider), entry);
        stored = true;
      } catch {
        stored = false;
      }
      return stored;
    };

    const serve = async (
      provider: ChatProvider,
      fallbackUsed: boolean,
    ): Promise<Response | "fallback"> => {
      const cached = await readCached(provider, fallbackUsed);
      if (cached) return cached;
      const draft = await draftFrom(provider);
      if (draft.ok) {
        const stored = draft.source ? false : await storeFacts(provider, draft.factIds);
        return succeeded(
          draft.brief,
          draft.factIds,
          lang,
          { hit: false, stored },
          {
            provider: provider.provider,
            model: provider.model,
            fallback_used: fallbackUsed,
          },
        );
      }
      if (draft.failure === "fallback") return "fallback";
      return draft.response;
    };

    if (lovable) {
      const primary = await serve(lovable, false);
      if (primary !== "fallback") return primary;
      if (!nvidia) return failed(503, "GATEWAY_UNAVAILABLE", lang);
    }
    if (nvidia) {
      const secondary = await serve(nvidia, Boolean(lovable));
      if (secondary !== "fallback") return secondary;
    }
    return failed(503, "GATEWAY_UNAVAILABLE", lang);
  };
}

let defaultHandler: ((request: Request) => Promise<Response>) | undefined;
export function aiBrief(request: Request): Promise<Response> {
  defaultHandler ??= createAiBriefHandler();
  return defaultHandler(request);
}
