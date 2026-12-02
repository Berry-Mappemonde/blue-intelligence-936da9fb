// Server-only AI brief. LOVABLE_API_KEY is read from the environment and never logged or returned.
import { createHash } from "node:crypto";
import { createCloudRelayStore } from "./relay-store.server";
import type { RelayEntry, RelayStore } from "./relay-store";
import {
  AI_BRIEF_CACHE_SECONDS,
  AI_BRIEF_MAX_TOKENS,
  AI_BRIEF_MODEL_ID,
  AI_GATEWAY_URL,
  buildGatewayMessages,
  buildRepairMessages,
  limitationsFor,
  parseBriefRequest,
  renderAcceptedBrief,
  validateModelBrief,
  type PlaceLedger,
  type RejectionCode,
} from "./ai-brief";

const PUBLIC = {
  METHOD_NOT_ALLOWED: "AI brief accepts POST only.",
  INVALID_LEDGER: "The place ledger was rejected. No brief was returned.",
  TOO_LARGE: "The place ledger is too large. No brief was returned.",
  GATEWAY_UNAVAILABLE: "The AI brief is unavailable. Place data on the card is unchanged.",
  VALIDATION_REJECTED: "The draft brief was rejected because it did not match the sourced facts. No brief was returned.",
} as const;

function json(status: number, body: Record<string, unknown>, allow?: string) {
  const headers = new Headers({ "Cache-Control": "no-store", "Content-Type": "application/json" });
  if (allow) headers.set("Allow", allow);
  return new Response(JSON.stringify(body), { status, headers });
}
function failed(status: number, code: keyof typeof PUBLIC, lang: "en" | "fr" = "en", allow?: string, reason?: RejectionCode) {
  return json(status, {
    brief: null,
    modelId: AI_BRIEF_MODEL_ID,
    factIds: [],
    limitations: limitationsFor(lang),
    cache: { hit: false, stored: false, ttlSeconds: AI_BRIEF_CACHE_SECONDS },
    error: { code, message: PUBLIC[code], ...(reason ? { reason } : {}) },
  }, allow);
}
function succeeded(brief: string, factIds: string[], lang: "en" | "fr", cache: { hit: boolean; stored: boolean }) {
  return json(200, { brief, modelId: AI_BRIEF_MODEL_ID, factIds, limitations: limitationsFor(lang), cache: { ...cache, ttlSeconds: AI_BRIEF_CACHE_SECONDS } });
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
  const content = first && typeof first === "object" ? (first as { message?: { content?: unknown } }).message?.content : null;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const text = content.map((part) => part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "").join("");
  return text.trim() ? text : null;
}
function containsKey(value: string, key: string): boolean {
  return key.length > 0 && value.includes(key);
}

let sharedStore: RelayStore | undefined;
const cloudStore = () => (sharedStore ??= createCloudRelayStore());

export function createAiBriefHandler(options: {
  env?: NodeJS.ProcessEnv;
  fetcher?: typeof fetch;
  store?: RelayStore;
  now?: () => number;
} = {}) {
  const env = options.env ?? process.env;
  const fetcher = options.fetcher ?? fetch;
  const store = options.store ?? cloudStore();
  const now = options.now ?? Date.now;
  return async function aiBrief(request: Request): Promise<Response> {
    if (request.method !== "POST") return failed(405, "METHOD_NOT_ALLOWED", "en", "POST");
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > 100_000) return failed(413, "TOO_LARGE");
    let text = "";
    try { text = await request.text(); } catch { return failed(400, "INVALID_LEDGER"); }
    if (text.length > 100_000) return failed(413, "TOO_LARGE");
    let body: unknown;
    try { body = JSON.parse(text); } catch { return failed(400, "INVALID_LEDGER"); }
    const parsed = parseBriefRequest(body);
    if (!parsed.ok) return failed(400, "INVALID_LEDGER");
    const { lang, ledger } = parsed.request;
    const key = env["LOVABLE_API_KEY"];
    if (typeof key !== "string" || !key.trim()) return failed(503, "GATEWAY_UNAVAILABLE", lang);
    const secret = key.trim();
    const endpoint = new URL(AI_GATEWAY_URL);
    if (endpoint.origin !== "https://ai.gateway.lovable.dev" || endpoint.pathname !== "/v1/chat/completions") return failed(503, "GATEWAY_UNAVAILABLE", lang);

    const cacheKey = `ai-brief:v1:${AI_BRIEF_MODEL_ID}:${digest(canonical(ledger))}`;
    let cached: string[] | null = null;
    let cachedKind: "model" | "sourced-fallback" = "model";
    try {
      const entry = await store.get(cacheKey);
      if (entry && entry.expires > now()) {
        const saved = JSON.parse(entry.text) as { factIds?: unknown; source?: unknown };
        if (Array.isArray(saved.factIds) && saved.factIds.every((id) => typeof id === "string")) {
          cached = saved.factIds;
          cachedKind = saved.source === "sourced-fallback" ? "sourced-fallback" : "model";
        }
      }
    } catch { cached = null; }
    if (cached) {
      const rendered = renderAcceptedBrief(ledger, cached, lang, cachedKind);
      if (rendered.ok && !containsKey(rendered.brief, secret)) return succeeded(rendered.brief, cached, lang, { hit: true, stored: true });
    }

    const askModel = async (messages: { role: "system" | "user"; content: string }[]) => {
      const response = await fetcher(endpoint.toString(), {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
        headers: {
          Authorization: `Bearer ${secret}`,
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": "Blue-Intelligence/1.0 (AI brief; lovable.blueintelligence.online)",
        },
        body: JSON.stringify({ model: AI_BRIEF_MODEL_ID, stream: false, max_tokens: AI_BRIEF_MAX_TOKENS, messages }),
      });
      if (response.status >= 300 && response.status < 400) return failed(503, "GATEWAY_UNAVAILABLE", lang);
      if (!response.ok) return failed(503, "GATEWAY_UNAVAILABLE", lang);
      const payload: unknown = await response.json();
      const content = messageText(payload);
      if (!content || containsKey(content, secret)) return failed(422, "VALIDATION_REJECTED", lang, undefined, "INVALID_OUTPUT");
      return content;
    };

    let verdict: ReturnType<typeof validateModelBrief>;
    try {
      const first = await askModel(buildGatewayMessages(ledger));
      if (typeof first !== "string") return first;
      verdict = validateModelBrief(ledger, first);
      if (!verdict.ok && verdict.code !== "INJECTION") {
        const repaired = await askModel(buildRepairMessages(ledger, verdict));
        if (typeof repaired !== "string") return repaired;
        verdict = validateModelBrief(ledger, repaired);
      }
    } catch {
      return failed(503, "GATEWAY_UNAVAILABLE", lang);
    }

    const storeFacts = async (factIds: string[], source?: "sourced-fallback") => {
      let stored = false;
      try {
        const entry: RelayEntry = {
          text: JSON.stringify(source ? { factIds, source } : { factIds }),
          status: 200,
          headers: [["Content-Type", "application/json"]],
          expires: now() + AI_BRIEF_CACHE_SECONDS * 1000,
        };
        await store.set(cacheKey, entry);
        stored = true;
      } catch { stored = false; }
      return stored;
    };

    if (!verdict.ok && verdict.code === "INVALID_OUTPUT") {
      const factIds = ledger.facts.map((fact) => fact.id);
      const fallback = renderAcceptedBrief(ledger, factIds, lang, "sourced-fallback");
      if (fallback.ok && !containsKey(fallback.brief, secret)) {
        const stored = await storeFacts(factIds, "sourced-fallback");
        return succeeded(fallback.brief, factIds, lang, { hit: false, stored });
      }
    }
    if (!verdict.ok) return failed(422, "VALIDATION_REJECTED", lang, undefined, verdict.code);
    const rendered = renderAcceptedBrief(ledger, verdict.factIds, lang);
    if (!rendered.ok || containsKey(rendered.brief, secret)) return failed(422, "VALIDATION_REJECTED", lang, undefined, rendered.ok ? "INVALID_OUTPUT" : rendered.code);
    const stored = await storeFacts(verdict.factIds);
    return succeeded(rendered.brief, verdict.factIds, lang, { hit: false, stored });
  };
}

let defaultHandler: ((request: Request) => Promise<Response>) | undefined;
export function aiBrief(request: Request): Promise<Response> {
  defaultHandler ??= createAiBriefHandler();
  return defaultHandler(request);
}
