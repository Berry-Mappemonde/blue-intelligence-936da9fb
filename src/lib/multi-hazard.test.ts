import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { LedgerFact } from "./landfall-ledger";
import { orderedScienceModules, scienceModuleById } from "@/bi/registry/scienceModules";
import { opsViewById } from "@/bi/registry/opsViews";
import {
  M6_ABSENT_REASON,
  M6_BRIEFING_BYTE_LIMIT,
  M6_CASCADE_RULES,
  M6_HAZARDS,
  M6_LICENCE_REASON,
  M6_MATLAB_HELPERS,
  M6_NOT_FOR_NAVIGATION,
  M6_RANK_RULE,
  M6_STALE_MS,
  buildM6Csv,
  buildM6Matlab,
  buildM6Synthesis,
  formatLedgerNumber,
  rejectSentinel,
  renderWatchBriefing,
  utf8ByteLength,
  type M6Synthesis,
} from "./multi-hazard";

const AS_OF = "2026-12-04T00:00:00.000Z";

function source(id = "formula-fixture"): LedgerFact["source"] {
  return {
    id,
    labelEn: "Formula fixture (not a live capture)",
    labelFr: "Jeu de formule (pas une capture en direct)",
  };
}

function sample(
  overrides: Partial<LedgerFact> & Pick<LedgerFact, "moduleId" | "factId" | "value" | "kind">,
): LedgerFact {
  return {
    labelEn: overrides.factId,
    labelFr: overrides.factId,
    unit: "m",
    source: source(),
    timestampUtc: "2026-12-03T00:00:00.000Z",
    ...overrides,
  };
}

function loadFixture(): { asOfUtc: string; facts: LedgerFact[] } {
  const raw = JSON.parse(readFileSync("src/lib/fixtures/m6-formula-ledger.json", "utf8")) as {
    asOfUtc: string;
    facts: LedgerFact[];
  };
  if (raw.asOfUtc !== AS_OF) throw new Error("fixture clock");
  if (!Array.isArray(raw.facts) || raw.facts.length < 11) throw new Error("fixture facts");
  return raw;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function rowOf(synthesis: M6Synthesis, moduleId: string) {
  const row = synthesis.rows.find((item) => item.moduleId === moduleId);
  if (!row) throw new Error(`missing ${moduleId}`);
  return row;
}

describe("M6 sentinels and headline", () => {
  const fixture = loadFixture();
  const synthesis = buildM6Synthesis(fixture, { asOfUtc: fixture.asOfUtc });

  it("keeps the measured headline and drops sentinels without interpolating", () => {
    expect(M6_STALE_MS).toBe(604_800_000);
    const surge = rowOf(synthesis, "storm-surge");
    expect(surge.status).toBe("present");
    expect(surge.factId).toBe("m2:m-a");
    expect(surge.value).toBe(0.5);
    expect(surge.kind).toBe("measured");
    expect(surge.unit).toBe("m");
    expect(surge.sourceId).toBe("formula-measured");
    expect(surge.timestampUtc).toBe("2026-12-03T00:00:00.000Z");
    expect(surge.licence).toBeNull();
    expect(surge.licenceReasonEn).toBe(M6_LICENCE_REASON.en);
    expect(surge.rejections).toEqual([{ factId: "m2:1", reason: "-999" }]);
    expect(
      synthesis.rows.some(
        (row) =>
          row.value === 9 ||
          row.value === 1.25 ||
          row.value === -999 ||
          row.value === 99 ||
          row.value === 100,
      ),
    ).toBe(false);

    const flooding = rowOf(synthesis, "m1");
    expect(flooding.value).toBe(2);
    expect(flooding.factId).toBe("m1:level");
    expect(flooding.labelEn).toBe("Compound coastal flooding");

    const tsunami = rowOf(synthesis, "tsunami");
    expect(tsunami.value).toBe(0.2);
    expect(tsunami.kind).toBe("computed");
    expect(tsunami.factId).toBe("tsunami:eta");
    expect(tsunami.labelEn).toBe("Tsunami hazard screening");
    expect(tsunami.timestampUtc).toBeNull();
    expect(tsunami.status).toBe("present");

    const sargassum = rowOf(synthesis, "sargassum");
    expect(sargassum.status).toBe("absent");
    expect(sargassum.value).toBeNull();
    expect(sargassum.reasonEn).toBe(M6_ABSENT_REASON.en);
    expect(sargassum.reasonFr).toBe(M6_ABSENT_REASON.fr);
    expect(sargassum.rejections.map((item) => item.reason)).toEqual(["empty", "-999", "MM", "NaN"]);
  });

  it("lists modules with no usable fact as absent and ignores facts outside the catalog", () => {
    expect(synthesis.absentModuleIds).toEqual(["sargassum", "m8", "hypoxia", "sal-dust"]);
    for (const moduleId of synthesis.absentModuleIds) {
      const row = rowOf(synthesis, moduleId);
      expect(row.value).toBeNull();
      expect(row.reasonEn).toBe(M6_ABSENT_REASON.en);
      expect(row.reasonFr).toBe(M6_ABSENT_REASON.fr);
    }
    // M3 marine heatwaves (mhw) is on main since de5faaa, so it is now in the registry.
    expect(rowOf(synthesis, "mhw").inRegistry).toBe(true);
    expect(rowOf(synthesis, "mhw").labelEn).toBe("Marine heatwaves & DHW");
    expect(rowOf(synthesis, "m8").inRegistry).toBe(false);
    expect(rowOf(synthesis, "storm-surge").inRegistry).toBe(true);
    expect(synthesis.rows.some((row) => row.moduleId === "papers" || row.moduleId === "m6")).toBe(
      false,
    );
  });

  it("marks a timestamp older than 7 days stale and keeps the measured value", () => {
    const salt = rowOf(synthesis, "salt");
    expect(salt.status).toBe("stale");
    expect(salt.value).toBe(12);
    expect(salt.unit).toBe("PSU");
    expect(salt.reasonEn).toBe("Timestamp is more than 7 days before the synthesis clock.");
    const exact = new Date(Date.parse(AS_OF) - M6_STALE_MS).toISOString();
    expect(exact).toBe("2026-11-27T00:00:00.000Z");
    const onLimit = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "m1",
            factId: "m1:level",
            value: 1,
            kind: "measured",
            timestampUtc: exact,
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(onLimit, "m1").status).toBe("present");
    const older = new Date(Date.parse(AS_OF) - M6_STALE_MS - 1).toISOString();
    const past = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "m1",
            factId: "m1:level",
            value: 1,
            kind: "measured",
            timestampUtc: older,
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(past, "m1").status).toBe("stale");
    expect(rowOf(past, "m1").value).toBe(1);
  });

  it("does not mark stale without a readable clock or a readable timestamp", () => {
    const old = sample({
      moduleId: "m1",
      factId: "m1:level",
      value: 4,
      kind: "measured",
      timestampUtc: "2020-01-01T00:00:00.000Z",
    });
    const unevaluated = buildM6Synthesis({ facts: [old] });
    expect(unevaluated.staleEvaluated).toBe(false);
    expect(rowOf(unevaluated, "m1").status).toBe("present");
    const invalidClock = buildM6Synthesis({ facts: [old] }, { asOfUtc: "yesterday" });
    expect(invalidClock.staleEvaluated).toBe(false);
    expect(rowOf(invalidClock, "m1").status).toBe("present");
    const unreadable = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "m1",
            factId: "m1:level",
            value: 4,
            kind: "measured",
            timestampUtc: "not-a-date",
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(unreadable, "m1").status).toBe("present");
    expect(rowOf(unreadable, "m1").value).toBe(4);
    expect(rowOf(unreadable, "m1").reasonEn).toContain("could not be read");
    const missingTime = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "m1",
            factId: "m1:level",
            value: 4,
            kind: "measured",
            timestampUtc: null,
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(missingTime, "m1").status).toBe("present");
    expect(rowOf(missingTime, "m1").reasonEn).toBeNull();
  });

  it("rejects NaN, Infinity, zero-sign, and text sentinels", () => {
    expect(rejectSentinel(Number.NaN)).toEqual({ ok: false, reason: "NaN" });
    expect(rejectSentinel(Number.POSITIVE_INFINITY)).toEqual({ ok: false, reason: "NaN" });
    expect(rejectSentinel(-999)).toEqual({ ok: false, reason: "-999" });
    expect(rejectSentinel("-999.0")).toEqual({ ok: false, reason: "-999" });
    expect(rejectSentinel(" mm ")).toEqual({ ok: false, reason: "MM" });
    expect(rejectSentinel("")).toEqual({ ok: false, reason: "empty" });
    expect(rejectSentinel(null)).toEqual({ ok: false, reason: "empty" });
    expect(rejectSentinel(-0)).toEqual({ ok: true, value: 0 });
    const absent = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "mhw",
            factId: "mhw:bad",
            value: Number.NaN,
            kind: "measured",
            unit: "degC",
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(absent, "mhw").status).toBe("absent");
    expect(rowOf(absent, "mhw").value).toBeNull();
    expect(rowOf(absent, "mhw").rejections[0]?.reason).toBe("NaN");
    const zero = buildM6Synthesis(
      {
        facts: [sample({ moduleId: "m1", factId: "m1:level", value: 0, kind: "measured" })],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(zero, "m1").status).toBe("present");
    expect(rowOf(zero, "m1").value).toBe(0);
    const negativeZero = buildM6Synthesis(
      {
        facts: [sample({ moduleId: "m1", factId: "m1:level", value: -0, kind: "measured" })],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(negativeZero, "m1").value).toBe(0);
    expect(Object.is(rowOf(negativeZero, "m1").value, -0)).toBe(false);
  });

  it("keeps a licence only when the fact states one", () => {
    const stated = sample({ moduleId: "m1", factId: "m1:level", value: 1, kind: "measured" });
    stated.source = { ...stated.source, licence: "CC0-1.0" } as LedgerFact["source"];
    const synthesisWithLicence = buildM6Synthesis({ facts: [stated] }, { asOfUtc: AS_OF });
    expect(rowOf(synthesisWithLicence, "m1").licence).toBe("CC0-1.0");
    expect(rowOf(synthesisWithLicence, "m1").licenceReasonEn).toBeNull();
    const blank = sample({ moduleId: "m1", factId: "m1:level", value: 1, kind: "measured" });
    blank.source = { ...blank.source, licence: "  " } as LedgerFact["source"];
    expect(
      rowOf(buildM6Synthesis({ facts: [blank] }, { asOfUtc: AS_OF }), "m1").licence,
    ).toBeNull();
  });
});

describe("M6 cascades and ordinal rank", () => {
  const fixture = loadFixture();
  const synthesis = buildM6Synthesis(fixture, { asOfUtc: fixture.asOfUtc });

  it("requires both storm surge and a measured IMERG fact for the Wahl pathway", () => {
    const rain = sample({
      moduleId: "nasa-imerg",
      factId: "fact:nasa-imerg-24h-mm",
      value: 0,
      unit: "mm",
      kind: "measured",
    });
    const cases = [
      { facts: [...fixture.facts, rain], expected: true },
      { facts: [...fixture.facts, { ...rain, kind: "computed" as const }], expected: false },
      { facts: [rain], expected: false },
    ];
    for (const { facts, expected } of cases) {
      const result = buildM6Synthesis({ facts }, { asOfUtc: AS_OF });
      expect(result.cascades.some((link) => link.doi === "10.1038/nclimate2736")).toBe(expected);
      expect(buildM6Matlab(result).includes("10.1038/nclimate2736")).toBe(expected);
    }
  });

  it("emits a cited pathway only when both hazards are present", () => {
    expect(synthesis.cascades.map((link) => link.id)).toEqual(["surge-river-compound"]);
    const link = synthesis.cascades[0];
    expect(link?.doi).toBe("10.1073/pnas.1620325114");
    expect(link?.reasonEn).toContain("10.1038/nclimate2736");
    expect(link?.reasonEn).toContain("does not add the values");
    expect(link && "value" in link).toBe(false);
    const withoutPlumes = buildM6Synthesis(
      { facts: fixture.facts.filter((fact) => fact.moduleId !== "plumes") },
      { asOfUtc: AS_OF },
    );
    expect(withoutPlumes.cascades).toEqual([]);
    expect(M6_CASCADE_RULES.some((rule) => rule.id === "surge-river-compound")).toBe(true);
    const staleSurge = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "storm-surge",
            factId: "m2:m-a",
            value: 0.5,
            kind: "measured",
            timestampUtc: "2020-01-01T00:00:00.000Z",
          }),
          sample({
            moduleId: "plumes",
            factId: "plumes:discharge",
            value: 3.5,
            kind: "measured",
            unit: "m3/s",
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(rowOf(staleSurge, "storm-surge").status).toBe("stale");
    expect(staleSurge.cascades).toEqual([]);
    const heat = buildM6Synthesis(
      {
        facts: [
          sample({
            moduleId: "mhw",
            factId: "mhw:sst",
            value: 28.4,
            kind: "measured",
            unit: "degC",
          }),
          sample({
            moduleId: "hypoxia",
            factId: "hypoxia:o2",
            value: 2,
            kind: "measured",
            unit: "mg/L",
          }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(heat.cascades.map((item) => item.doi)).toEqual(["10.1126/science.aam7240"]);
  });

  it("ranks measured values of one unit and leaves every other value unranked", () => {
    expect(synthesis.ranks).toHaveLength(1);
    expect(synthesis.ranks[0]?.unit).toBe("m");
    expect(synthesis.ranks[0]?.ruleEn).toBe(M6_RANK_RULE.en);
    expect(synthesis.ranks[0]?.entries).toEqual([
      { moduleId: "m1", rank: 1, value: 2 },
      { moduleId: "storm-surge", rank: 2, value: 0.5 },
    ]);
    expect(rowOf(synthesis, "mhw").rank).toBeNull();
    expect(rowOf(synthesis, "tsunami").rank).toBeNull();
    expect(rowOf(synthesis, "m11").rank).toBeNull();
    expect(rowOf(synthesis, "m11").kind).toBe("user_input");
    expect(rowOf(synthesis, "m11").value).toBe(1.35);
    expect(Object.hasOwn(synthesis, "score")).toBe(false);
    expect(Object.hasOwn(synthesis, "weight")).toBe(false);

    const ties = buildM6Synthesis(
      {
        facts: [
          sample({ moduleId: "m1", factId: "m1:level", value: 5, kind: "measured" }),
          sample({ moduleId: "storm-surge", factId: "m2:m-a", value: 5, kind: "measured" }),
          sample({ moduleId: "plumes", factId: "plumes:level", value: 1, kind: "measured" }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(ties.ranks[0]?.entries).toEqual([
      { moduleId: "m1", rank: 1, value: 5 },
      { moduleId: "storm-surge", rank: 1, value: 5 },
      { moduleId: "plumes", rank: 3, value: 1 },
    ]);

    const computedOnly = buildM6Synthesis(
      {
        facts: [
          sample({ moduleId: "tsunami", factId: "tsunami:eta", value: 3, kind: "computed" }),
          sample({ moduleId: "storm-surge", factId: "m2:eta", value: 4, kind: "computed" }),
        ],
      },
      { asOfUtc: AS_OF },
    );
    expect(computedOnly.ranks).toEqual([]);
    expect(rowOf(computedOnly, "storm-surge").rank).toBeNull();
  });
});

describe("M6 watch briefing", () => {
  const fixture = loadFixture();

  it("is deterministic, within 1500 bytes, and lists absent modules in both languages", () => {
    const english = renderWatchBriefing(fixture.facts, "en", fixture.asOfUtc);
    const french = renderWatchBriefing(fixture.facts, "fr", fixture.asOfUtc);
    expect(english).toBe(renderWatchBriefing(fixture.facts, "en", fixture.asOfUtc));
    expect(french).toBe(renderWatchBriefing(fixture.facts, "fr", fixture.asOfUtc));
    expect(utf8ByteLength(english)).toBeLessThanOrEqual(M6_BRIEFING_BYTE_LIMIT);
    expect(utf8ByteLength(french)).toBeLessThanOrEqual(M6_BRIEFING_BYTE_LIMIT);
    expect(english.startsWith(`${M6_NOT_FOR_NAVIGATION.en}\n`)).toBe(true);
    expect(french.startsWith(`${M6_NOT_FOR_NAVIGATION.fr}\n`)).toBe(true);
    expect(english).not.toContain("\r");
    expect(french).not.toContain("\r");
    expect(english).not.toContain("BRIEFING_TRUNCATED");
    expect(french).not.toContain("BRIEFING_TRUNCATED");
    expect(english).toContain(
      "No score. Headline=min factId: measured, else computed, else user input.",
    );
    expect(english).toContain("share a unit");
    expect(french).toContain("Pas de score.");
    expect(french).toContain("même unité");
    expect(english).toContain(
      "storm-surge present 0.5 m formula-measured 2026-12-03T00:00:00.000Z measured",
    );
    expect(french).toContain(
      "storm-surge présent 0.5 m formula-measured 2026-12-03T00:00:00.000Z mesuré",
    );
    expect(english).toContain("m1 present 2 m");
    expect(english).toContain("plumes present 3.5 m3/s");
    expect(english).toContain("mhw present 28.4 degC");
    expect(english).toContain("salt stale 12 PSU");
    expect(french).toContain("salt périmé 12 PSU");
    expect(english).toContain(`m11 present ${formatLedgerNumber(1.35)} m`);
    expect(english).toContain("user-input");
    expect(french).toContain("saisie");
    expect(english).toContain("rank m m1=1 storm-surge=2");
    expect(french).toContain("rang m m1=1 storm-surge=2");
    expect(english).not.toContain("m11=");
    expect(english).not.toContain("tsunami=");
    expect(english).not.toContain("1.25");
    expect(english).not.toContain("-999");
    expect(english).not.toContain(" 9 ");
    for (const moduleId of ["sargassum", "m8", "hypoxia", "sal-dust"]) {
      expect(english).toContain(`${moduleId} absent ${M6_ABSENT_REASON.en}`);
      expect(french).toContain(`${moduleId} absent ${M6_ABSENT_REASON.fr}`);
    }
    expect(english).toContain("link storm-surge+plumes 10.1073/pnas.1620325114");
    expect(french).toContain("lien storm-surge+plumes 10.1073/pnas.1620325114");
    expect(english).not.toContain("10.1007/s10040-009-0514-3");
    expect(english).not.toContain("10.1126/science.aam7240");
    expect(french).not.toContain(M6_ABSENT_REASON.en);
    expect(english).not.toContain(M6_ABSENT_REASON.fr);
  });

  it("omits the cascade when one side is absent and stays inside the byte limit for long inputs", () => {
    const withoutPlumes = fixture.facts.filter((fact) => fact.moduleId !== "plumes");
    const english = renderWatchBriefing(withoutPlumes, "en", AS_OF);
    const french = renderWatchBriefing(withoutPlumes, "fr", AS_OF);
    expect(english).not.toContain("10.1073/pnas.1620325114");
    expect(french).not.toContain("10.1073/pnas.1620325114");
    expect(english).toContain(`plumes absent ${M6_ABSENT_REASON.en}`);
    expect(utf8ByteLength(english)).toBeLessThanOrEqual(1500);
    expect(utf8ByteLength(french)).toBeLessThanOrEqual(1500);

    const emptyEn = renderWatchBriefing([], "en", AS_OF);
    const emptyFr = renderWatchBriefing([], "fr", AS_OF);
    expect(emptyEn).toBe(renderWatchBriefing([], "en", AS_OF));
    expect(emptyFr).toBe(renderWatchBriefing([], "fr", AS_OF));
    for (const hazard of M6_HAZARDS) {
      expect(emptyEn).toContain(`${hazard.moduleId} absent ${M6_ABSENT_REASON.en}`);
      expect(emptyFr).toContain(`${hazard.moduleId} absent ${M6_ABSENT_REASON.fr}`);
    }
    expect(utf8ByteLength(emptyEn)).toBeLessThanOrEqual(1500);
    expect(utf8ByteLength(emptyFr)).toBeLessThanOrEqual(1500);
    expect(emptyEn).not.toContain("link ");
    expect(emptyFr).not.toContain("lien ");

    const long = "x".repeat(4000);
    const huge = M6_HAZARDS.map((hazard) =>
      sample({
        moduleId: hazard.moduleId,
        factId: "z".repeat(80),
        labelEn: long,
        labelFr: long,
        value: long,
        unit: "u".repeat(80),
        kind: "user_input",
        source: { id: "s".repeat(400), labelEn: long, labelFr: long },
        timestampUtc: "t".repeat(80),
      }),
    );
    const hugeText = renderWatchBriefing(huge, "en", AS_OF);
    const hugeFr = renderWatchBriefing(huge, "fr", AS_OF);
    expect(utf8ByteLength(hugeText)).toBeLessThanOrEqual(1500);
    expect(utf8ByteLength(hugeFr)).toBeLessThanOrEqual(1500);
    expect(hugeText.startsWith("Not for navigation\n")).toBe(true);
    expect(hugeFr.startsWith("Ne pas utiliser pour la navigation\n")).toBe(true);
    expect(hugeText).not.toContain(long);
    expect(hugeText).not.toContain("BRIEFING_TRUNCATED");
    expect(hugeText).toContain("user-input");
    expect(hugeFr).toContain("saisie");
    const kept = buildM6Synthesis({ facts: huge }, { asOfUtc: AS_OF });
    expect(kept.rows.every((row) => row.value === long)).toBe(true);

    const extreme = -1.23456789012e21;
    const numeric = M6_HAZARDS.map((hazard) =>
      sample({
        moduleId: hazard.moduleId,
        factId: `${hazard.moduleId}:n`,
        value: extreme,
        kind: "measured",
        unit: "m",
      }),
    );
    const numericText = renderWatchBriefing(numeric, "en", AS_OF);
    const numericFr = renderWatchBriefing(numeric, "fr", AS_OF);
    expect(numericText).toContain(formatLedgerNumber(extreme));
    expect(utf8ByteLength(numericText)).toBeLessThanOrEqual(1500);
    expect(utf8ByteLength(numericFr)).toBeLessThanOrEqual(1500);
    expect(numericText).not.toContain("BRIEFING_TRUNCATED");
    expect(buildM6Synthesis({ facts: numeric }, { asOfUtc: AS_OF }).rows[0]?.value).toBe(extreme);
  });
});

describe("M6 MATLAB and CSV exports", () => {
  const fixture = loadFixture();
  const synthesis = buildM6Synthesis(fixture, { asOfUtc: fixture.asOfUtc });

  it("writes the headline values and the cascade gate without a network call", () => {
    const committed = readFileSync("matlab/multi_hazard_synthesis.m", "utf8");
    expect(committed.endsWith(M6_MATLAB_HELPERS)).toBe(true);
    expect(committed).toContain("Not for navigation.");
    expect(committed).toContain("Ne pas utiliser pour la navigation.");
    expect(committed).toContain("0.5");
    expect(committed).toContain("1.25");
    expect(committed).toContain("-999");
    expect(committed).toContain("error('cascade emitted while one side is absent')");
    expect(committed).toContain("error('exactly 7 days must not be stale')");
    expect(committed).toContain("10.1073/pnas.1620325114");
    expect(committed).toContain("10.1038/nclimate2736");
    expect(committed).not.toMatch(/\bwebread\s*\(|\bncread\s*\(|\bsystem\s*\(|\baddpath\s*\(/);

    const script = buildM6Matlab(synthesis);
    expect(script.endsWith(`${M6_MATLAB_HELPERS.trimEnd()}\n`)).toBe(true);
    expect(script).toContain("Not for navigation.");
    expect(script).toContain("Ne pas utiliser pour la navigation.");
    expect(script).toContain("0.5");
    expect(script).toContain("function tf = cascade_ok");
    expect(script).toContain("10.1073/pnas.1620325114");
    expect(script).not.toMatch(/\bwebread\s*\(|\bncread\s*\(|\bsystem\s*\(|\baddpath\s*\(/);
    expect(script).not.toMatch(/^\s*score\s*=/m);
  });

  it("exports the headline table and only the emitted cascade", () => {
    const csv = buildM6Csv(synthesis);
    const lines = csv.trimEnd().split("\n").map(parseCsvLine);
    expect(lines[0]).toEqual([
      "record",
      "module_id",
      "slot",
      "status",
      "fact_id",
      "value",
      "unit",
      "kind",
      "source_id",
      "source_doi",
      "timestamp_utc",
      "licence",
      "reason_en",
      "reason_fr",
      "rank",
    ]);
    const surge = lines.find((line) => line[0] === "hazard" && line[1] === "storm-surge");
    expect(surge?.[3]).toBe("present");
    expect(surge?.[4]).toBe("m2:m-a");
    expect(surge?.[5]).toBe("0.5");
    expect(surge?.[6]).toBe("m");
    expect(surge?.[7]).toBe("measured");
    expect(surge?.[8]).toBe("formula-measured");
    expect(surge?.[11]).toBe("");
    expect(surge?.[14]).toBe("2");
    const sargassum = lines.find((line) => line[1] === "sargassum");
    expect(sargassum?.[3]).toBe("absent");
    expect(sargassum?.[5]).toBe("");
    expect(sargassum?.[12]).toBe(M6_ABSENT_REASON.en);
    const cascades = lines.filter((line) => line[0] === "cascade");
    expect(cascades).toHaveLength(1);
    expect(cascades[0]?.[9]).toBe("10.1073/pnas.1620325114");
    expect(csv).not.toContain(",9,");
    expect(csv).not.toContain(",-999,");
    const without = buildM6Csv(
      buildM6Synthesis(
        { facts: fixture.facts.filter((fact) => fact.moduleId !== "plumes") },
        { asOfUtc: AS_OF },
      ),
    );
    expect(without).not.toContain("10.1073/pnas.1620325114");
  });

  it("escapes each M6 CSV cell exactly once", () => {
    const base = buildM6Synthesis(fixture, { asOfUtc: AS_OF });
    const row = base.rows.find((item) => item.moduleId === "storm-surge");
    if (!row) throw new Error("missing storm-surge row");
    const quoted = { ...base, rows: [{ ...row, value: 'a, "b"', reasonEn: "=1+1" }] };
    const csv = buildM6Csv(quoted as typeof base);
    expect(csv).toContain(',"a, ""b""",');
    expect(csv).not.toContain('"""a');
    const surge = csv.trimEnd().split("\n").map(parseCsvLine)[1];
    expect(surge?.[5]).toBe('a, "b"');
    expect(surge?.[12]).toBe("'=1+1");
  });
});

describe("M6 registration", () => {
  it("adds the science module and the Land Safety Watch view without a new relay", () => {
    const ids = orderedScienceModules().map((item) => item.id);
    expect(ids.indexOf("m6")).toBeGreaterThan(ids.indexOf("storm-surge"));
    expect(ids.indexOf("m6")).toBeLessThan(ids.indexOf("datasets"));
    expect(scienceModuleById("m6")?.defaultOpen).toBe(false);
    expect(scienceModuleById("m6")?.titleFr).toBe("Synthèse multi-aléas");
    expect(opsViewById("land-watch")?.labelEn).toBe("Land Safety Watch");
    expect(opsViewById("land-watch")?.labelFr).toBe("PC Sécurité Terre");
    const shell = readFileSync("src/bi/components/PlaceShell.jsx", "utf8");
    expect(shell).toContain("accordion-m6");
    expect(shell).toContain("landfall/MultiHazard");
    expect(shell).toContain("ops/LandSafetyWatch");
    expect(shell).toContain('opsView === "land-watch"');
    const panel = readFileSync("src/bi/components/landfall/MultiHazard.jsx", "utf8");
    expect(panel).not.toMatch(/fetch\(|\/api\//);
    const copy = readFileSync("src/bi/i18n/landfall/m6.js", "utf8");
    expect(copy).toContain(M6_NOT_FOR_NAVIGATION.en);
    expect(copy).toContain(M6_NOT_FOR_NAVIGATION.fr);
    expect(copy).toContain(M6_ABSENT_REASON.en);
    expect(copy).toContain(M6_ABSENT_REASON.fr);
    expect(copy).toContain("ETOPO is not used. Under-keel clearance is not computed.");
    expect(copy).toContain(
      "ETOPO n’est pas utilisé. Le tirant d’eau sous quille n’est pas calculé.",
    );
    const engine = readFileSync("src/lib/multi-hazard.ts", "utf8");
    expect(engine).not.toContain("sampleEtopo");
    expect(engine).not.toContain("underKeel");
    expect(engine).not.toMatch(/\bfetch\s*\(/);
  });
});
