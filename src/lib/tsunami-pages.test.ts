// Step 4: tsunami sections of the public pages (EN + FR) and the MATLAB release-gate rule.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageCopy, type PageId } from "./site-pages";
import { labelValidity } from "./ncei-tsunami";

const text = (id: PageId, lang: "en" | "fr") => {
  const p = pageCopy(id, lang);
  return p.sections
    .flatMap((s) => [
      s.heading,
      ...s.paragraphs,
      ...(s.links ?? []).flatMap((l) => [l.href, l.label]),
    ])
    .join("\n");
};
const DOIS = [
  "10.5066/F7PV6JNV",
  "10.25921/fd45-gt74",
  "10.7289/V5PN93H7",
  "10.13127/tsunami/neamthm18",
];

describe("tsunami public pages", () => {
  for (const lang of ["en", "fr"] as const) {
    it(`${lang}: data & licences cite every DOI, CC BY 4.0 and Europe-only NEAMTHM18`, () => {
      const t = text("data-licences", lang);
      for (const doi of DOIS) {
        expect(t).toContain(`doi:${doi}`);
        expect(t).toContain(`https://doi.org/${doi}`);
      }
      expect(t).toContain("CC BY 4.0");
      expect(t).toContain("Basili et al. (2018), INGV / TSUMAPS-NEAM");
      expect(t).toMatch(
        lang === "en" ? /Europe\/Mediterranean only/ : /Europe\/Méditerranée uniquement/,
      );
      for (const src of ["USGS ComCat", "NTWC", "PTWC", "NWS", "DART", "Slab2", "ETOPO 2022"])
        expect(t).toContain(src);
    });
    it(`${lang}: methods state Table 2, the limits and not an official warning`, () => {
      const t = text("methods", lang);
      expect(t).toContain("Okada (1985)");
      expect(t).toMatch(/Table 2/);
      expect(t).toContain(lang === "en" ? "not an official warning" : "pas une alerte officielle");
      expect(t).toContain(lang === "en" ? "in 50 years, not per year" : "en 50 ans, pas par an");
      expect(t).toContain("1918");
      expect(t).toContain("30 GPa");
    });
    it(`${lang}: AI disclosure excludes AI from physics and from official warnings`, () => {
      const t = text("ai-disclosure", lang);
      expect(t).toMatch(
        lang === "en"
          ? /No AI is used in any physical computation/
          : /Aucune IA n’intervient dans un calcul physique/,
      );
      expect(t).toMatch(
        lang === "en"
          ? /never generates or rephrases official warnings/
          : /ne génère ni ne reformule jamais d’alerte officielle/,
      );
    });
  }
  it("NCEI validity codes on the Methods page match labelValidity (NCEI G02151)", () => {
    const en = text("methods", "en");
    for (const code of [-1, 0, 1, 2, 3, 4])
      expect(en).toContain(`${code === -1 ? "−1" : code} ${labelValidity(code)}`);
    expect(text("methods", "fr")).toContain("0 seiche ou perturbation fluviale/lacustre seulement");
  });
  it("README and the AGU26 description mention the tsunami module and okada85.m", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain("file=matlab/okada85.m");
    expect(readme).toContain("not an official warning");
    for (const doi of DOIS) expect(readme).toContain(doi);
    const agu = readFileSync("docs/agu26-submission-description.md", "utf8");
    expect(agu).toContain("tsunami");
    expect(agu).toContain("not an official warning");
    expect(agu).toContain("https://lovable.blueintelligence.online");
  });
});

import { matlabFileIsSafe } from "./release-gate-audit";
describe("release gate: committed MATLAB files", () => {
  it("accepts the pure-computation okada85.m and okada85_check.m", () => {
    expect(matlabFileIsSafe(readFileSync("matlab/okada85.m", "utf8"))).toBe(true);
    expect(matlabFileIsSafe(readFileSync("matlab/okada85_check.m", "utf8"))).toBe(true);
    expect(matlabFileIsSafe(readFileSync("matlab/blue_intelligence_demo.m", "utf8"))).toBe(true);
  });
  it("still blocks network reads, external hosts and shell escapes", () => {
    const base = readFileSync("matlab/okada85.m", "utf8");
    expect(matlabFileIsSafe(`${base}\nx = webread('https://example.com/a');`)).toBe(false);
    expect(matlabFileIsSafe(`${base}\n% see https://example.com`)).toBe(false);
    expect(matlabFileIsSafe(`${base}\nk = getenv('USGS_API_KEY');`)).toBe(false);
    expect(matlabFileIsSafe(`${base}\nsystem('curl x');`)).toBe(false);
    expect(matlabFileIsSafe(`${base}\n!ls`)).toBe(false);
  });
});
