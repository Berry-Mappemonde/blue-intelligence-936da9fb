import { describe, expect, it } from "vitest";
import { marinaSubsetLine } from "./marina-subset";

const EN = "{shown} {shownWord} · {matched} {matchWord} · {total} in preset";
const FR = "{shown} {shownWord} · {matched} {matchWord} · {total} dans la région";

describe("marina subset agreement", () => {
  it.each([
    ["en", EN, 0, "0 shown · 0 matches · 0 in preset"],
    ["en", EN, 1, "1 shown · 1 match · 1 in preset"],
    ["en", EN, 2, "2 shown · 2 matches · 2 in preset"],
    ["fr", FR, 0, "0 affichée · 0 résultat · 0 dans la région"],
    ["fr", FR, 1, "1 affichée · 1 résultat · 1 dans la région"],
    ["fr", FR, 2, "2 affichées · 2 résultats · 2 dans la région"],
  ])("%s uses one word for %i", (lang, template, count, expected) => {
    expect(
      marinaSubsetLine(template, lang, {
        shown: count,
        matched: count,
        total: count,
      }),
    ).toBe(expected);
  });
});
