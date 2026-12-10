// Road Town Jetty (live capture, 9 Dec 2026): POST /api/ai-brief returned 422 INVALID_OUTPUT every time.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  AI_BRIEF_MAX_TOKENS,
  labelFrFor,
  parseBriefRequest,
  renderAcceptedBrief,
  validateModelBrief,
  type PlaceLedger,
} from "./ai-brief";
import { createAiBriefHandler } from "./ai-brief.server";
import { createMemoryRelayStore } from "./relay-store";

const capture = JSON.parse(
  readFileSync("src/lib/fixtures/ai-brief-road-town-2026-12-09.json", "utf8"),
) as { lang: "en"; ledger: unknown };

function post(): Request {
  return new Request("https://lovable.blueintelligence.online/api/ai-brief", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(capture),
  });
}

function roadTown(): PlaceLedger {
  const parsed = parseBriefRequest(capture);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.request.ledger;
}

type Claim = { factId: string; value: unknown; unit?: unknown; status?: unknown };
const claims = (list: Claim[], space?: number) => JSON.stringify({ claims: list }, null, space);

function exactClaims(ledger: PlaceLedger): Claim[] {
  return ledger.facts.map((fact) => ({
    factId: fact.id,
    value: fact.value,
    unit: fact.unit,
    status: fact.status,
  }));
}

// Faithful drafts a model could write for this ledger.
const roundedDraft = [
  "```json",
  claims(
    [
      { factId: "fact:gnss-velocity", value: 0.89, unit: "mm/yr", status: "linear-fit" },
      { factId: "fact:tsunami-ttt", value: 38.13, unit: "min", status: "screening" },
      { factId: "fact:dart-nearest-distance", value: 516.54, unit: "km", status: "standard-mode" },
      { factId: "fact:tsunami-eta0", value: 0.11, unit: "m", status: "screening" },
      { factId: "fact:wind-speed", value: 15.2, unit: "kn", status: "observed" },
      { factId: "fact:tsunami-benchmark-runup", value: 15.2, unit: "m", status: "benchmark" },
      { factId: "fact:tsunami-benchmark-year", value: 1867, unit: null, status: "benchmark" },
      { factId: "fact:quake-magnitude", value: 4.25, unit: "M", status: "observed" },
      { factId: "fact:tsunami-p50", value: null, unit: "1", status: "no-data" },
      { factId: "fact:depth", value: null, unit: null, status: "on-land" },
    ],
    2,
  ),
  "```",
].join("\n");

const unitInValueDraft = claims([
  { factId: "fact:wave-hs-p50", value: "1.59 m", unit: null, status: "observed" },
  { factId: "fact:station-distance", value: "0.7 km", unit: "km", status: "observed" },
  { factId: "fact:quakes-month", value: 40, unit: null, status: "observed" },
  { factId: "fact:quakes-year", value: 100, unit: null, status: "observed" },
  { factId: "fact:cyclone-tracks", value: 301, unit: null, status: "observed" },
  { factId: "fact:ncei-events-post1900", value: 5, unit: null, status: "limitation" },
  { factId: "fact:bulletin-active-threat", value: 0, unit: null, status: "no-active-threat" },
  { factId: "fact:tsunami-p100", value: null, unit: "1", status: "no-data" },
]);

describe("Road Town AI brief (live 422 INVALID_OUTPUT)", () => {
  it("renders the sourced fact list for every Road Town fact, including the dimensionless probability unit", () => {
    const ledger = roadTown();
    const rendered = renderAcceptedBrief(
      ledger,
      ledger.facts.map((fact) => fact.id),
      "en",
      "sourced-fallback",
    );
    expect(rendered).toMatchObject({ ok: true });
    if (!rendered.ok) return;
    expect(rendered.brief).toContain("Sourced fact list");
    expect(rendered.brief).toContain("0.889175805625 mm/yr");
    expect(rendered.brief).toContain(
      "Screening probability above one metre in fifty years: no value (no-data)",
    );
    expect(rendered.brief).not.toContain("62 km N");
    expect(renderAcceptedBrief(ledger, ["fact:tsunami-p100"], "fr")).toMatchObject({ ok: true });
  });

  it("accepts faithful drafts: a full exact copy, rounded decimals with units, and units inside values", () => {
    const ledger = roadTown();
    const full = validateModelBrief(ledger, claims(exactClaims(ledger)));
    expect(full).toEqual({ ok: true, factIds: ledger.facts.map((fact) => fact.id) });

    const rounded = validateModelBrief(ledger, roundedDraft);
    expect(rounded).toMatchObject({ ok: true });
    if (!rounded.ok) return;
    const brief = renderAcceptedBrief(ledger, rounded.factIds, "en");
    expect(brief).toMatchObject({ ok: true });
    // The rendered brief always reprints the ledger value, never the model's rounding.
    if (brief.ok) {
      expect(brief.brief).toContain("38.1250366714 min");
      expect(brief.brief).toContain("15.2 kn");
      expect(brief.brief).toContain("15.2 m");
    }

    expect(validateModelBrief(ledger, unitInValueDraft)).toMatchObject({ ok: true });
  });

  it("still rejects an invented number, a converted unit, a number from untrustedText and a stray dimensionless unit", () => {
    const ledger = roadTown();
    const one = (claim: Claim, extra: Record<string, unknown> = {}) =>
      JSON.stringify({ claims: [claim], ...extra });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:quakes-month", value: 41, unit: null, status: "observed" }),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER" });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:wind-speed", value: 28, unit: "km/h", status: "observed" }),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER" });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:wind-speed", value: "28 km/h", unit: "km/h", status: "observed" }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:wind-speed", value: 15.2, unit: "m", status: "observed" }),
      ),
    ).toMatchObject({ ok: false, code: "ALTERED_UNIT" });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:station-distance", value: 62, unit: "km", status: "observed" }),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER" });
    expect(
      validateModelBrief(
        ledger,
        one(
          { factId: "fact:quakes-month", value: 40, unit: null, status: "observed" },
          { note: "62 km N of Charlotte Amalie" },
        ),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER", rejectedTokens: ["62"] });
    // The dimensionless unit is only accepted where the fact itself carries it.
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:wave-hs-p50", value: 1.59, unit: "1", status: "observed" }),
      ),
    ).toMatchObject({ ok: false, code: "ALTERED_UNIT" });
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:tsunami-p50", value: 1, unit: "1", status: "no-data" }),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER" });
    // Rounding to a whole number is not accepted: "38" could be any value from 37.5 to 38.5.
    expect(
      validateModelBrief(
        ledger,
        one({ factId: "fact:tsunami-ttt", value: 38, unit: "min", status: "screening" }),
      ),
    ).toMatchObject({ ok: false, code: "INVENTED_NUMBER" });
  });

  it("returns the labelled sourced fact list, not a 422, when both drafts are cut off at the token limit", async () => {
    const ledger = roadTown();
    const full = claims(exactClaims(ledger), 2);
    const sent: { max_tokens: number }[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const handler = createAiBriefHandler({
      env: { LOVABLE_API_KEY: "lovable-gateway-test-key" },
      store: createMemoryRelayStore(),
      fetcher: (async (_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        const content = full.slice(0, 1800);
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200,
        });
      }) as typeof fetch,
    });
    const response = await handler(
      new Request("https://lovable.blueintelligence.online/api/ai-brief", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(capture),
      }),
    );
    const body = (await response.json()) as { brief: string; factIds: string[] };
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.max_tokens).toBe(AI_BRIEF_MAX_TOKENS);
    expect(body.brief).toContain("Sourced fact list. The model draft was not used.");
    expect(body.brief).toContain("516.540026446 km");
    expect(body.factIds).toHaveLength(ledger.facts.length);
    const logged = warn.mock.calls.map((call) => JSON.stringify(call)).join("\n");
    expect(logged).toContain("INVALID_OUTPUT");
    expect(logged).not.toContain("lovable-gateway-test-key");
    warn.mockRestore();
  });

  it("returns the model brief for a complete faithful reply in one call", async () => {
    const ledger = roadTown();
    let calls = 0;
    const handler = createAiBriefHandler({
      env: { LOVABLE_API_KEY: "lovable-gateway-test-key" },
      store: createMemoryRelayStore(),
      fetcher: (async () => {
        calls += 1;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: claims(exactClaims(ledger)) } }] }),
          { status: 200 },
        );
      }) as typeof fetch,
    });
    const response = await handler(
      new Request("https://lovable.blueintelligence.online/api/ai-brief", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(capture),
      }),
    );
    const body = (await response.json()) as { brief: string };
    expect(response.status).toBe(200);
    expect(calls).toBe(1);
    expect(body.brief).not.toContain("Sourced fact list");
    expect(body.brief).toContain("0.107231746061 m");
  });

  it("leaves room for a pretty-printed full Road Town selection in the token budget", () => {
    // Measured for a faithful Road Town reply: about 771 tokens compact, about 1,260 pretty-printed.
    // Two characters per token over-estimates both, so this stays a conservative floor.
    const pretty = claims(exactClaims(roadTown()), 2);
    expect(AI_BRIEF_MAX_TOKENS).toBeGreaterThanOrEqual(Math.ceil(pretty.length / 2));
  });

  it("accepts a dimensionless unit copied with a trailing space, as for other units", () => {
    const ledger = roadTown();
    const draft = claims([
      { factId: "fact:tsunami-p50", value: null, unit: "1 ", status: "no-data" },
      { factId: "fact:wind-speed", value: 15.2, unit: "kn ", status: "observed" },
    ]);
    expect(validateModelBrief(ledger, draft)).toMatchObject({ ok: true });
  });

  for (const empty of ["", null] as const) {
    it(`treats ${JSON.stringify(empty)} model content as an invalid draft: logged, repaired once, then the sourced list`, async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      let calls = 0;
      const handler = createAiBriefHandler({
        env: { LOVABLE_API_KEY: "lovable-gateway-test-key" },
        store: createMemoryRelayStore(),
        fetcher: (async () => {
          calls += 1;
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: empty }, finish_reason: "length" }],
              usage: {
                prompt_tokens: 2100,
                completion_tokens: 2048,
                completion_tokens_details: { reasoning_tokens: 2048 },
              },
            }),
            { status: 200 },
          );
        }) as typeof fetch,
      });
      const response = await handler(post());
      const body = (await response.json()) as { brief: string };
      expect(response.status).toBe(200);
      expect(calls).toBe(2);
      expect(body.brief).toContain("Sourced fact list. The model draft was not used.");
      const entries = warn.mock.calls.map((call) => call[1] as Record<string, unknown>);
      expect(entries.map((entry) => entry["stage"])).toEqual(["draft", "repair"]);
      expect(entries[0]).toMatchObject({
        code: "INVALID_OUTPUT",
        reply: {
          finishReason: "length",
          promptTokens: 2100,
          completionTokens: 2048,
          reasoningTokens: 2048,
        },
      });
      expect(JSON.stringify(warn.mock.calls)).not.toContain("lovable-gateway-test-key");
      warn.mockRestore();
    });
  }

  it("does not cache the sourced list, so the next request asks the model again", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ledger = roadTown();
    let calls = 0;
    const handler = createAiBriefHandler({
      env: { LOVABLE_API_KEY: "lovable-gateway-test-key" },
      store: createMemoryRelayStore(),
      fetcher: (async () => {
        calls += 1;
        const content = calls <= 2 ? "" : claims(exactClaims(ledger));
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
          status: 200,
        });
      }) as typeof fetch,
    });
    const first = await handler(post());
    const firstBody = (await first.json()) as {
      brief: string;
      cache: { hit: boolean; stored: boolean };
    };
    expect(firstBody.brief).toContain("Sourced fact list");
    expect(firstBody.cache).toMatchObject({ hit: false, stored: false });
    const second = await handler(post());
    const secondBody = (await second.json()) as {
      brief: string;
      cache: { hit: boolean; stored: boolean };
    };
    expect(calls).toBe(3);
    expect(secondBody.brief).not.toContain("Sourced fact list");
    expect(secondBody.cache).toMatchObject({ hit: false, stored: true });
    const third = await handler(post());
    expect(((await third.json()) as { cache: { hit: boolean } }).cache.hit).toBe(true);
    expect(calls).toBe(3);
    warn.mockRestore();
  });

  it("renders the Road Town fixture in French with French labels and status words", () => {
    const ledger = roadTown();
    const rendered = renderAcceptedBrief(
      ledger,
      ledger.facts.map((fact) => fact.id),
      "fr",
      "sourced-fallback",
    );
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    const brief = rendered.brief;
    expect(brief).toContain("Liste de faits sourcés");
    expect(brief).toContain("Ce n’est pas fait pour naviguer");
    expect(brief).toContain("Latitude exacte : 18.425766 deg (observé). Source place.");
    expect(brief).toContain("Vitesse verticale GNSS : 0.889175805625 mm/yr (ajustement linéaire).");
    expect(brief).toContain(
      "Probabilité de criblage au-dessus d’un mètre en cinquante ans : absent (sans donnée). Source slab2.",
    );
    expect(brief).toContain("Profondeur EMODnet : absent (à terre). Source emodnet-bathymetry.");
    expect(brief).toContain("516.540026446 km");
    expect(brief).toContain("38.1250366714 min");
    expect(brief).toContain("15.2 kn");
    expect(brief).toContain("15.2 m");
    expect(brief).not.toContain("no value");
    expect(brief).not.toContain("(no-data)");
    expect(brief).not.toContain("aucune valeur");
    expect(brief).not.toContain("Exact latitude");
    expect(brief).not.toContain("Not for navigation");
    for (const fact of ledger.facts) {
      const french = labelFrFor(fact.label);
      expect(french, fact.label).toBeTruthy();
      expect(french!.length).toBeLessThanOrEqual(80);
      expect(french).not.toMatch(/\d/);
      expect(brief).toContain(`${french} :`);
      if (fact.status) expect(brief).not.toContain(`(${fact.status})`);
    }
    const english = renderAcceptedBrief(
      ledger,
      ledger.facts.map((fact) => fact.id),
      "en",
      "sourced-fallback",
    );
    expect(english.ok).toBe(true);
    if (!english.ok) return;
    expect(english.brief).toContain("Not for navigation.");
    expect(english.brief).toContain(
      "Screening probability above one metre in fifty years: no value (no-data). Source slab2.",
    );
    expect(english.brief).toContain("Exact latitude: 18.425766 deg (observed). Source place.");
    expect(english.brief).toContain("0.889175805625 mm/yr (linear-fit)");
  });
});
