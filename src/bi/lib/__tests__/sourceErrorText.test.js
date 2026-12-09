import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOURCE_ERROR_CODES, SOURCE_ERROR_TEXT, sourceErrorText } from "../sourceErrorText";

function tsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsFiles(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** Every code a relay throws through PartnerError / RelayError / UsgsError. */
function relayCodes() {
  const codes = new Set();
  for (const file of [...tsFiles("src/lib"), ...tsFiles("src/routes")]) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/new (?:PartnerError|RelayError|UsgsError)\(\s*"([A-Z_]+)"/g))
      codes.add(match[1]);
  }
  return [...codes];
}

describe("sourceErrorText", () => {
  it("turns the codes visitors saw into plain sentences in English and French", () => {
    expect(sourceErrorText("TIMEOUT", "en")).toBe(
      "The source took too long to answer. Try again in a minute.",
    );
    expect(sourceErrorText("TIMEOUT", "fr")).toBe(
      "La source a mis trop de temps à répondre. Réessayez dans une minute.",
    );
    expect(sourceErrorText("RATE_LIMIT", "en")).toBe(
      "Too many requests right now. Try again in a minute.",
    );
    expect(sourceErrorText("RATE_LIMIT", "fr")).toBe(
      "Trop de demandes en ce moment. Réessayez dans une minute.",
    );
    expect(sourceErrorText("UPSTREAM_OUTAGE", "en")).toBe(
      "The source returned an error, so nothing is shown. Try again later.",
    );
  });

  it("covers every code the relays throw, and never echoes the code", () => {
    const thrown = relayCodes();
    expect(thrown).toContain("TIMEOUT");
    expect(thrown).toContain("RATE_LIMIT");
    for (const code of thrown) expect(SOURCE_ERROR_CODES).toContain(code);
    for (const code of [...thrown, ...SOURCE_ERROR_CODES]) {
      for (const lang of ["en", "fr"]) {
        const text = sourceErrorText(code, lang);
        expect(text).not.toContain(code);
        expect(text).not.toMatch(/[A-Z]{2,}_[A-Z_]+/);
        expect(text).not.toBe(SOURCE_ERROR_TEXT[lang].unknown);
      }
    }
  });

  it("maps http_xxx and lower-case relay reasons by meaning", () => {
    expect(sourceErrorText("http_429", "en")).toBe(sourceErrorText("RATE_LIMIT", "en"));
    expect(sourceErrorText("HTTP_504", "en")).toBe(sourceErrorText("TIMEOUT", "en"));
    expect(sourceErrorText("http_502", "fr")).toBe(sourceErrorText("UPSTREAM_OUTAGE", "fr"));
    expect(sourceErrorText("http_404", "en")).toBe(SOURCE_ERROR_TEXT.en.notFound);
    expect(sourceErrorText("http_401", "en")).toBe(SOURCE_ERROR_TEXT.en.auth);
    expect(sourceErrorText("http_403", "en")).toBe(SOURCE_ERROR_TEXT.en.refused);
    expect(sourceErrorText("http_400", "en")).toBe(SOURCE_ERROR_TEXT.en.refused);
    expect(sourceErrorText("upstream_outage", "en")).toBe(sourceErrorText("UPSTREAM_OUTAGE", "en"));
    expect(sourceErrorText("upstream_auth_failed", "en")).toBe(SOURCE_ERROR_TEXT.en.auth);
  });

  it("falls back to a generic sentence for unknown or empty codes", () => {
    expect(sourceErrorText("Failed to fetch", "en")).toBe(SOURCE_ERROR_TEXT.en.unknown);
    expect(sourceErrorText(null, "fr")).toBe(SOURCE_ERROR_TEXT.fr.unknown);
    expect(sourceErrorText("TIMEOUT", "de")).toBe(sourceErrorText("TIMEOUT", "en"));
  });

  it("keeps English and French keys aligned", () => {
    expect(Object.keys(SOURCE_ERROR_TEXT.en).sort()).toEqual(
      Object.keys(SOURCE_ERROR_TEXT.fr).sort(),
    );
  });
});
