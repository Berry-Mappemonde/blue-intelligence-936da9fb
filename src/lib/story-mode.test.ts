import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCIENTIFIC_LIMIT } from "./marine-heatwave";
import {
  formatExact,
  poolCount,
  renderStory,
  type StoryFact,
  type StorySentence,
} from "./story-mode";

function languageKeys(source: string): { en: string[]; fr: string[] } {
  const match = source.match(/en:\s*\{([\s\S]*?)\n {2}\},\n {2}fr:\s*\{([\s\S]*?)\n {2}\},/);
  const keys = (body: string) =>
    [...body.matchAll(/\n {4}([A-Za-z][A-Za-z0-9]*):/g)].map((item) => item[1] ?? "");
  return { en: keys(match?.[1] ?? ""), fr: keys(match?.[2] ?? "") };
}

function canonical(token: string): string {
  const compact = token.replace(/[\s\u00A0]/g, "");
  if (/^-?\d{1,3}(,\d{3})+$/.test(compact)) return compact.replace(/,/g, "");
  return compact;
}

function allowedNumbers(sentence: StorySentence, facts: StoryFact[]): Set<string> {
  const allowed = new Set<string>();
  for (const fact of facts.filter((item) => sentence.factIds.includes(item.factId))) {
    if (typeof fact.value === "number") {
      allowed.add(canonical(String(fact.value)));
      if (fact.factId === "fact:discharge" || fact.factId === "fact:discharge-raw") {
        allowed.add("2500");
        const pools = poolCount(fact.value, fact.unit ?? null);
        if (pools) allowed.add(canonical(pools));
      }
    } else if (typeof fact.value === "string") {
      for (const token of fact.value.match(/\d+(?:[.,]\d+)?/g) ?? []) allowed.add(canonical(token));
    }
  }
  return allowed;
}

function assertEverySentenceIsCited(sentences: StorySentence[], facts: StoryFact[]) {
  expect(sentences.length).toBeGreaterThan(0);
  for (const sentence of sentences) {
    expect(sentence.factIds.length).toBeGreaterThan(0);
    for (const factId of sentence.factIds) {
      expect(facts.some((fact) => fact.factId === factId)).toBe(true);
      expect(sentence.text).toContain(`[${factId}]`);
    }
    const body = sentence.text.replace(/\s*\[[^\]]+\]\s*$/, "");
    const tokens = body.match(/-?\d+(?:[.,]\d+)*(?:[ \u00A0]\d{3})*/g) ?? [];
    const allowed = allowedNumbers(sentence, facts);
    for (const token of tokens)
      expect(allowed.has(canonical(token)), `${token} in ${sentence.text}`).toBe(true);
  }
}

const ledger: StoryFact[] = [
  { factId: "fact:etopo-depth", value: -42.5, unit: "m", kind: "measured" },
  { factId: "fact:pr-trench-distance", value: 120.2, unit: "km", kind: "computed" },
  { factId: "fact:discharge", value: 12.5, unit: "m³/s", kind: "measured" },
  { factId: "fact:quake-magnitude", value: 4.2, unit: "M", kind: "measured" },
  { factId: "fact:quake-latest", value: 3.1, unit: "M", kind: "measured" },
  { factId: "fact:m3-dhw", value: 13.9029, unit: "°C-weeks", kind: "measured" },
  { factId: "fact:m3-mhw-category", value: 3, unit: null, kind: "computed" },
];

describe("renderStory", () => {
  it("is deterministic in English and French and cites every sentence", () => {
    const english = renderStory(ledger, "en");
    const again = renderStory(ledger, "en");
    const french = renderStory(ledger, "fr");
    expect(english).toEqual(again);
    expect(french).not.toEqual(english);
    assertEverySentenceIsCited(english, ledger);
    assertEverySentenceIsCited(french, ledger);
    expect(english.map((sentence) => sentence.factIds[0])).toEqual([
      "fact:etopo-depth",
      "fact:pr-trench-distance",
      "fact:discharge",
      "fact:quake-latest",
      "fact:m3-dhw",
      "fact:m3-mhw-category",
    ]);
    expect(english.some((sentence) => sentence.factIds.includes("fact:quake-magnitude"))).toBe(
      false,
    );
    expect(english.some((sentence) => sentence.text.includes("4.2"))).toBe(false);
    const discharge = english.find((sentence) => sentence.factIds[0] === "fact:discharge");
    const dischargeFr = french.find((sentence) => sentence.factIds[0] === "fact:discharge");
    expect(discharge?.text).toContain(formatExact(12.5));
    expect(discharge?.text).toContain("2,500 m³");
    expect(discharge?.text).toContain(poolCount(12.5, "m³/s"));
    expect(discharge?.text).not.toContain("86400");
    expect(dischargeFr?.text).toContain("12.5");
    expect(dischargeFr?.text).toContain("2,500 m³");
    expect(dischargeFr?.text).toContain("2 500 m³");
    expect(english.find((sentence) => sentence.factIds[0] === "fact:m3-dhw")?.text).toContain(
      "13.9029",
    );
    expect(
      english.find((sentence) => sentence.factIds[0] === "fact:m3-mhw-category")?.text,
    ).toContain("Severe");
    expect(
      french.find((sentence) => sentence.factIds[0] === "fact:m3-mhw-category")?.text,
    ).toContain("Sévère");
    expect(readFileSync("src/lib/story-mode.ts", "utf8")).not.toMatch(
      /fetch\(|openai|LOVABLE_API|anthropic/i,
    );
  });

  it("keeps the raw discharge beside the pool analogy for cubic feet per second", () => {
    const facts: StoryFact[] = [
      { factId: "fact:discharge", value: 346, unit: "ft³/s", kind: "measured" },
    ];
    const english = renderStory(facts, "en")[0];
    const french = renderStory(facts, "fr")[0];
    expect(english?.text).toContain("346");
    expect(english?.text).toContain("2,500 m³");
    expect(english?.text).toContain(poolCount(346, "ft³/s"));
    expect(french?.text).toContain("2 500 m³");
    assertEverySentenceIsCited([english!, french!], facts);
  });

  it("omits absent topics and does not invent a number for an unavailable discharge", () => {
    const missing: StoryFact[] = [
      { factId: "fact:discharge", value: null, unit: "m³/s", kind: "unavailable" },
    ];
    const sentence = renderStory(missing, "en")[0];
    const sentenceFr = renderStory(missing, "fr")[0];
    expect(sentence?.factIds).toEqual(["fact:discharge"]);
    expect(sentence?.text).not.toMatch(/\d/);
    expect(sentenceFr?.text).not.toMatch(/\d/);
    expect(sentence?.text).not.toContain("2,500");
    const depthOnly = renderStory(
      [{ factId: "fact:etopo-depth", value: 10, unit: "m", kind: "measured" }],
      "en",
    );
    expect(depthOnly).toHaveLength(1);
    expect(depthOnly[0]?.text).not.toMatch(/trench|discharge|earthquake|heatwave|DHW/i);
    const latestMissing: StoryFact[] = [
      { factId: "fact:quake-latest", value: null, unit: "M", kind: "unavailable" },
      { factId: "fact:quake-magnitude", value: 4.2, unit: "M", kind: "measured" },
    ];
    const quake = renderStory(latestMissing, "en");
    expect(quake).toHaveLength(1);
    expect(quake[0]?.factIds).toEqual(["fact:quake-latest"]);
    expect(quake[0]?.text).not.toMatch(/\d/);
    const raw: StoryFact[] = [
      { factId: "fact:discharge", value: 1, unit: "m³/s", kind: "measured" },
      { factId: "fact:discharge", value: 9, unit: "m³/s", kind: "measured" },
    ];
    expect(renderStory(raw, "en")[0]?.text).toContain("9");
    expect(renderStory(raw, "en")[0]?.text).not.toContain(" 1 m");
    const fallback = renderStory(
      [{ factId: "fact:discharge-raw", value: 2, unit: "m³/s", kind: "measured" }],
      "en",
    );
    expect(fallback[0]?.factIds).toEqual(["fact:discharge-raw"]);
    expect(renderStory([], "en")).toEqual([]);
    expect(renderStory([], "fr")).toEqual([]);
  });

  it("ships matching EN and FR story chrome, including the scientific limit", () => {
    const source = readFileSync("src/bi/i18n/ops/story.js", "utf8");
    const keys = languageKeys(source);
    expect(keys.en).toEqual(keys.fr);
    expect(keys.en).toEqual(["title", "empty", "scientificLimit", "citation", "readOnly"]);
    expect(source).toContain(SCIENTIFIC_LIMIT.en);
    expect(source).toContain(SCIENTIFIC_LIMIT.fr);
  });
});
