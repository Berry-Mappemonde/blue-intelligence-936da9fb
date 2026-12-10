import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { orderedScienceModules } from "@/bi/registry/scienceModules";
import { buildCompoundFloodMatlab } from "./compound-flood";
import {
  FAIR_BUNDLE_PATHS,
  DEMO_USER_INPUT_EN,
  DEMO_USER_INPUT_FR,
  FAIR_DOI_NOTE_EN,
  FAIR_DOI_NOTE_FR,
  HOLLAND_BUNDLE_INPUT,
  NAVIGABLE_DEPTH_EN,
  NAVIGABLE_DEPTH_FR,
  NOT_FOR_NAV_EN,
  NOT_FOR_NAV_FR,
  buildFairBundle,
  type FairFact,
  type FairPlace,
} from "./fair-bundle";
import { OKADA85_MATLAB } from "./okada85-matlab";
import { buildHollandSurgeMatlab } from "./storm-surge";
import { parseStoredZip } from "./zip-store";

const fixture = JSON.parse(readFileSync("src/lib/fixtures/fair-bundle-ledger.json", "utf8")) as {
  place: FairPlace;
  generatedAt: string;
  facts: FairFact[];
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((item) => !(item.length === 1 && item[0] === ""));
}

function column(rows: string[][], name: string): number {
  const header = rows[0];
  const index = header?.indexOf(name) ?? -1;
  if (index < 0) throw new Error(`Missing column ${name}`);
  return index;
}

function rowById(rows: string[][], factId: string): string[] {
  const id = column(rows, "fact_id");
  const found = rows.find((row, index) => index > 0 && row[id] === factId);
  if (!found) throw new Error(`Missing fact ${factId}`);
  return found;
}

function textOf(files: readonly { path: string; text: string }[], path: string): string {
  const file = files.find((item) => item.path === path);
  if (!file) throw new Error(`Missing ${path}`);
  return file.text;
}

describe("FAIR bundle", () => {
  const built = buildFairBundle({
    place: fixture.place,
    facts: fixture.facts,
    generatedAt: fixture.generatedAt,
  });

  it("names a timestamped file and round-trips every required path", () => {
    expect(built.filename).toBe("landfall-fair-san-juan-20261204T025700Z.zip");
    expect(built.files.map((file) => file.path)).toEqual([...FAIR_BUNDLE_PATHS]);
    const parsed = parseStoredZip(built.zip);
    expect(parsed.entries).toHaveLength(19);
    expect(parsed.entries.map((entry) => entry.path)).toEqual([...FAIR_BUNDLE_PATHS]);
    for (const entry of parsed.entries) {
      expect(entry.method).toBe(0);
      expect(entry.compressedSize).toBe(entry.uncompressedSize);
      expect(entry.flags & 0x0800).toBe(0x0800);
      const file = built.files.find((item) => item.path === entry.path);
      expect(new TextDecoder().decode(entry.data)).toBe(file?.text);
    }
    const again = buildFairBundle({
      place: fixture.place,
      facts: [...fixture.facts].reverse(),
      generatedAt: fixture.generatedAt,
    });
    expect(Buffer.from(again.zip).equals(Buffer.from(built.zip))).toBe(true);
    const later = buildFairBundle({
      place: fixture.place,
      facts: fixture.facts,
      generatedAt: "2026-12-04T03:00:00.000Z",
    });
    expect(Buffer.from(later.zip).equals(Buffer.from(built.zip))).toBe(false);
  });

  it("puts schema.org name, license, citation and variableMeasured in the JSON-LD", () => {
    const jsonld = JSON.parse(textOf(built.files, "metadata.jsonld")) as {
      name: string;
      license: unknown[];
      citation: { identifier?: string; description?: string }[];
      variableMeasured: { propertyID: string; value?: unknown; description?: string }[];
      description: string;
    };
    expect(jsonld.name).toContain("San Juan");
    expect(Array.isArray(jsonld.license)).toBe(true);
    expect(jsonld.license.length).toBeGreaterThan(0);
    expect(Array.isArray(jsonld.citation)).toBe(true);
    expect(jsonld.citation.some((item) => item.identifier === "10.13127/tsunami/neamthm18")).toBe(
      true,
    );
    expect(jsonld.citation.some((item) => item.description === FAIR_DOI_NOTE_EN)).toBe(true);
    expect(Array.isArray(jsonld.variableMeasured)).toBe(true);
    const stage = jsonld.variableMeasured.find((item) => item.propertyID === "fact:usgs-stage");
    expect(stage?.value).toBe(1.234);
    const absent = jsonld.variableMeasured.find((item) => item.propertyID === "m1:gev");
    expect(absent).toBeDefined();
    expect(absent && "value" in absent).toBe(false);
    expect(absent?.description).toContain("No return level is computed.");
    expect(jsonld.description).toContain(FAIR_DOI_NOTE_EN);
    expect(jsonld.description).toContain(NOT_FOR_NAV_FR);
    const pack = JSON.parse(textOf(built.files, "datapackage.json")) as {
      resources: { path: string; licenses: unknown[] }[];
    };
    expect(pack.resources.map((resource) => resource.path)).toEqual([...FAIR_BUNDLE_PATHS]);
    expect(pack.resources.every((resource) => resource.licenses.length > 0)).toBe(true);
  });

  it("keeps absent values empty, scrubs sentinels, and splits licences", () => {
    const facts = parseCsv(textOf(built.files, "data/facts.csv"));
    const value = column(facts, "value");
    const absent = column(facts, "absent");
    const reason = column(facts, "reason_en");
    const basis = column(facts, "licence_basis");
    const licence = column(facts, "licence");
    const sentinel = column(facts, "sentinel");
    const uncertainty = column(facts, "uncertainty");
    const stage = rowById(facts, "fact:usgs-stage");
    expect(stage[value]).toBe("1.234");
    expect(stage[uncertainty]).toBe("0.003");
    expect(stage[basis]).toBe("source-catalogue");
    expect(stage[licence]).toBe("United States government work (public domain)");
    const gev = rowById(facts, "m1:gev");
    expect(gev[value]).toBe("");
    expect(gev[absent]).toBe("yes");
    expect(gev[reason]).toContain("No return level is computed.");
    expect(gev[basis]).toBe("not-stated");
    const neighbor = rowById(facts, "fact:absent-neighbor");
    expect(neighbor[value]).toBe("");
    expect(neighbor[value]).not.toBe(rowById(facts, "fact:present-neighbor")[value]);
    const scrubbed = rowById(facts, "fact:sentinel-stage");
    expect(scrubbed[value]).toBe("");
    expect(scrubbed[sentinel]).toBe("-999");
    expect(scrubbed[reason]).toContain("not interpolated");
    expect(rowById(facts, "fact:dart-mm")[value]).toBe("");
    expect(rowById(facts, "fact:dart-mm")[sentinel]).toBe("MM");
    expect(rowById(facts, "fact:empty-title")[sentinel]).toBe("empty");
    const draft = rowById(facts, "captain:draft");
    expect(draft[value]).toBe("1.35");
    expect(draft[licence]).toBe(DEMO_USER_INPUT_EN);
    expect(rowById(facts, "captain:draft")[column(facts, "licence_reason_en")]).toBe(
      `${DEMO_USER_INPUT_EN}. User input is not a dataset licence.`,
    );
    expect(rowById(facts, "captain:draft")[column(facts, "licence_reason_fr")]).toBe(
      `${DEMO_USER_INPUT_FR}. Une entrée utilisateur n'est pas une licence de jeu de données.`,
    );
    expect(rowById(facts, "fact:slab-depth")[basis]).toBe("source-catalogue");
    expect(rowById(facts, "m1:gt")[value]).toBe("0.481");
    expect(rowById(facts, "m1:gt")[basis]).toBe("not-stated");

    const cc = parseCsv(textOf(built.files, "data/cc-by-4.0.csv"));
    expect(rowById(cc, "fact:neam-mih")[column(cc, "value")]).toBe("0.42");
    expect(textOf(built.files, "data/cc-by-4.0.csv")).not.toContain("HS-42");
    const stated = textOf(built.files, "data/stated-licence.csv");
    expect(stated).toContain("CC BY-NC 4.0");
    expect(stated).toContain("HS-42");
    expect(textOf(built.files, "data/odbl.csv")).toContain("fact:osm-marinas");
    expect(textOf(built.files, "data/user-input.csv")).toContain(DEMO_USER_INPUT_EN);
    expect(textOf(built.files, "data/user-input.csv")).toContain(DEMO_USER_INPUT_FR);
    expect(textOf(built.files, "datapackage.json")).toContain(
      `${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}`,
    );
    const captain = readFileSync("src/bi/i18n/ops/captain.js", "utf8");
    expect(captain).toContain(`demoUserInput: "${DEMO_USER_INPUT_EN}"`);
    expect(captain).toContain(`demoUserInput: "${DEMO_USER_INPUT_FR}"`);
    const draftFact = fixture.facts.find((fact) => fact.factId === "captain:draft");
    expect(draftFact?.source.labelEn).toBe(DEMO_USER_INPUT_EN);
    expect(draftFact?.source.labelEn).toBe(DEMO_VESSEL_LABEL.en);
    expect(draftFact?.source.labelFr).toBe(DEMO_USER_INPUT_FR);
    expect(draftFact?.caveatEn).toBe(DEMO_USER_INPUT_EN);
    expect(draftFact?.caveatFr).toBe(DEMO_USER_INPUT_FR);
    expect(draft[column(facts, "source_label_en")]).toBe(DEMO_USER_INPUT_EN);
    expect(draft[column(facts, "source_label_fr")]).toBe(DEMO_USER_INPUT_FR);
    expect(draft[column(facts, "provenance_en")]).toBe(DEMO_USER_INPUT_EN);
    expect(draft[column(facts, "provenance_fr")]).toBe(DEMO_USER_INPUT_FR);
    for (const file of built.files) {
      expect(file.text, file.path).not.toContain("demo preset");
      expect(file.text, file.path).not.toContain("exemple démo");
    }
    for (const entry of parseStoredZip(built.zip).entries) {
      const exported = new TextDecoder().decode(entry.data);
      expect(exported, entry.path).not.toContain("demo preset");
      expect(exported, entry.path).not.toContain("exemple démo");
    }
    const subsets = [
      "data/us-public-domain.csv",
      "data/cc-by-4.0.csv",
      "data/odbl.csv",
      "data/stated-licence.csv",
      "data/licence-unstated.csv",
      "data/user-input.csv",
    ];
    const subsetRows = subsets.reduce(
      (sum, path) => sum + parseCsv(textOf(built.files, path)).length - 1,
      0,
    );
    expect(subsetRows).toBe(facts.length - 1);
  });

  it("ships the existing MATLAB exporters without filling absent inputs", () => {
    expect(textOf(built.files, "scripts/okada85.m")).toBe(
      OKADA85_MATLAB.endsWith("\n") ? OKADA85_MATLAB : `${OKADA85_MATLAB}\n`,
    );
    expect(textOf(built.files, "scripts/compound_flood.m")).toBe(
      buildCompoundFloodMatlab({
        placeName: fixture.place.name,
        generatedAt: fixture.generatedAt,
        annualMaximaM: [],
        gtM: 0.481,
        vUpMmPerYr: null,
        projections: [],
      }),
    );
    const hollandBuilt = buildHollandSurgeMatlab(HOLLAND_BUNDLE_INPUT);
    expect(textOf(built.files, "scripts/holland_surge.m")).toBe(
      hollandBuilt.endsWith("\n") ? hollandBuilt : `${hollandBuilt}\n`,
    );
    expect(HOLLAND_BUNDLE_INPUT.ready).toBe(false);
    expect(HOLLAND_BUNDLE_INPUT.offshoreM).toEqual([]);
    const holland = textOf(built.files, "scripts/holland_surge.m");
    expect(holland).toContain("Storm surge inputs are absent");
    expect(holland).not.toContain("1.234");
    const ledger = textOf(built.files, "scripts/ledger_facts.m");
    expect(ledger).toContain("facts(");
    expect(ledger).toContain(".value = NaN;");
    expect(ledger).not.toContain(".value = -999;");
    expect(ledger).not.toMatch(/\bwebread\b/);
    const joined = built.files.map((file) => file.text).join("\n");
    expect(joined).not.toContain("0.227");
    expect(joined).not.toContain("16.55");
    expect(joined).toContain(NOT_FOR_NAV_EN);
    expect(joined).toContain(NOT_FOR_NAV_FR);
    expect(joined).toContain(FAIR_DOI_NOTE_EN);
    expect(joined).toContain(FAIR_DOI_NOTE_FR);
    expect(joined).toContain(NAVIGABLE_DEPTH_EN);
    expect(joined).toContain(NAVIGABLE_DEPTH_FR);
    expect(textOf(built.files, "paper.qmd")).toContain("# 4 Technical validation");
    expect(textOf(built.files, "paper.qmd")).toContain("# 5 Data and code availability");
    expect(textOf(built.files, "PROVENANCE.md")).toContain("No return level is computed.");
  });

  it("does not invent an uncertainty or keep a NaN value", () => {
    const extra: FairFact = {
      moduleId: "core",
      factId: "fact:uncertainty-sentinel",
      labelEn: "Uncertainty sentinel",
      labelFr: "Sentinelle d'incertitude",
      value: 2.5,
      unit: "m",
      kind: "measured",
      source: { id: "usgs-water", labelEn: "USGS Water", labelFr: "Eau USGS" },
      uncertainty: -999,
    };
    const nan: FairFact = {
      moduleId: "core",
      factId: "fact:nan",
      labelEn: "NaN token",
      labelFr: "Jeton NaN",
      value: Number.NaN,
      unit: "m",
      kind: "measured",
      source: { id: "custom-gauge", labelEn: "Custom gauge", labelFr: "Jauge locale" },
    };
    const result = buildFairBundle({
      place: fixture.place,
      facts: [...fixture.facts, extra, nan],
      generatedAt: fixture.generatedAt,
    });
    const facts = parseCsv(textOf(result.files, "data/facts.csv"));
    const uncertain = rowById(facts, "fact:uncertainty-sentinel");
    expect(uncertain[column(facts, "value")]).toBe("2.5");
    expect(uncertain[column(facts, "uncertainty")]).toBe("");
    expect(uncertain[column(facts, "uncertainty_state")]).toBe("sentinel");
    const removed = rowById(facts, "fact:nan");
    expect(removed[column(facts, "value")]).toBe("");
    expect(removed[column(facts, "reason_en")]).toContain("Sentinel NaN; not interpolated.");
  });

  it("escapes a comma/quote string value exactly once and keeps paper.qmd plain", () => {
    const text = (factId: string, value: string): FairFact => ({
      moduleId: "core",
      factId,
      labelEn: "Text value",
      labelFr: "Valeur texte",
      value,
      unit: null,
      kind: "measured",
      source: { id: "usgs-water", labelEn: "USGS Water", labelFr: "Eau USGS" },
    });
    const result = buildFairBundle({
      place: fixture.place,
      facts: [...fixture.facts, text("fact:quoted", 'a, "b"'), text("fact:formula", "=1+1")],
      generatedAt: fixture.generatedAt,
    });
    const raw = textOf(result.files, "data/facts.csv");
    expect(raw).toContain(',"a, ""b""",');
    expect(raw).not.toContain('"""a');
    const facts = parseCsv(raw);
    expect(rowById(facts, "fact:quoted")[column(facts, "value")]).toBe('a, "b"');
    expect(rowById(facts, "fact:formula")[column(facts, "value")]).toBe("'=1+1");
    const paper = textOf(result.files, "paper.qmd");
    expect(paper).toContain('| fact:quoted | a, "b" |');
    expect(paper).toContain("| fact:formula | =1+1 |");
    expect(paper).not.toContain('""b""');
  });

  it("builds an empty ledger without filling values", () => {
    const empty = buildFairBundle({
      place: fixture.place,
      facts: [],
      generatedAt: fixture.generatedAt,
    });
    const facts = parseCsv(textOf(empty.files, "data/facts.csv"));
    expect(facts).toHaveLength(1);
    expect(textOf(empty.files, "data/odbl.csv").trim().split("\n")).toHaveLength(1);
    expect(textOf(empty.files, "paper.qmd")).toContain(FAIR_DOI_NOTE_EN);
    expect(textOf(empty.files, "paper.qmd")).toContain(
      `No ${DEMO_USER_INPUT_EN} fact was in the ledger.`,
    );
    expect(textOf(empty.files, "paper.qmd")).toContain(DEMO_USER_INPUT_FR);
    expect(textOf(empty.files, "LICENSES.md")).toContain("ODbL");
    expect(textOf(empty.files, "LICENSES.md")).toContain("CC BY 4.0");
    expect(textOf(empty.files, "LICENSES.md")).toContain("public domain");
  });

  it("rejects a missing timestamp and does not touch relay guards", () => {
    expect(() =>
      buildFairBundle({ place: fixture.place, facts: [], generatedAt: "yesterday" }),
    ).toThrow(/generatedAt/);
    const source = readFileSync("src/lib/fair-bundle.ts", "utf8");
    expect(source).not.toContain("bi-relay-policy");
    expect(source).not.toContain("outbound-allowlist");
    expect(readFileSync("src/bi/components/PlaceShell.jsx", "utf8")).toContain("accordion-m12");
    expect(readFileSync("src/bi/components/PlaceShell.jsx", "utf8")).toContain(
      "landfall/FairBundle",
    );
    const modules = orderedScienceModules();
    const ids = modules.map((item) => item.id);
    const orders = modules.map((item) => item.order);
    expect(new Set(orders).size).toBe(orders.length);
    expect(modules.find((item) => item.id === "m12")?.order).toBe(95);
    expect(ids.indexOf("m12")).toBeGreaterThan(ids.indexOf("papers"));
    expect(ids.indexOf("m12")).toBeLessThan(ids.indexOf("exports"));
    const copy = readFileSync("src/bi/i18n/landfall/m12.js", "utf8");
    expect(copy).toContain(NOT_FOR_NAV_EN);
    expect(copy).toContain(NOT_FOR_NAV_FR);
    expect(copy).toContain(FAIR_DOI_NOTE_EN);
    expect(copy).toContain(FAIR_DOI_NOTE_FR);
    expect(copy).toContain(NAVIGABLE_DEPTH_EN);
    expect(copy).toContain(NAVIGABLE_DEPTH_FR);
    expect(copy).toContain('import { DEMO_VESSEL_LABEL } from "../../../lib/demo-vessel";');
    expect(copy).toContain("demoUserInput: DEMO_VESSEL_LABEL.en");
    expect(copy).toContain("demoUserInput: DEMO_VESSEL_LABEL.fr");
    expect(DEMO_USER_INPUT_EN).toBe("Demo user input — Leopard 46");
    expect(DEMO_USER_INPUT_FR).toBe("Entrée utilisateur de démo — Leopard 46");
    expect(textOf(built.files, "paper.qmd")).toContain(
      `${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}`,
    );
    expect(textOf(built.files, "PROVENANCE.md")).toContain(
      `${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}`,
    );
    expect(textOf(built.files, "LICENSES.md")).toContain(
      `${DEMO_USER_INPUT_EN} / ${DEMO_USER_INPUT_FR}`,
    );
  });
});
