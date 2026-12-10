import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCIENTIFIC_LIMIT } from "./marine-heatwave";
import type { LedgerFact } from "./landfall-ledger";
import { clearanceLedgerFacts, climatologyLedgerFacts, depthLedgerFacts } from "./section-ledger";
import { formatCheckedDate, sourceLinkLabel } from "./source-label";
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
    expect(sentence.text).not.toMatch(/\[[a-z0-9:_-]+\]/i);
    for (const factId of sentence.factIds) {
      expect(facts.some((fact) => fact.factId === factId)).toBe(true);
      expect(sentence.text).not.toContain(`[${factId}]`);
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

// Road Town Jetty / Port of Road Town (port of entry, 18.425766, -64.6230914).
// Facts are built by the same producers the place card uses, so the ids match the ledger.
const ROAD_TOWN_CLIMATE = {
  kind: "climatology",
  month: 12,
  relay: { sampled: { lat: 18.5, lon: -64.5 } },
  wind_atlas: {
    stat: "rose",
    most_likely: { speed_knots: 17, dir_deg: 80 },
    calm_pct: 1.5,
    gale_pct: 0.3,
    sample_count: 744,
  },
  wave: { stat: "mean", hs_p50_m: 1.3, hs_p90_m: 2.1, period_s: 7.4, dir_deg: 65 },
  current: { speed_knots: 0.35, direction_to_deg: 285 },
  cyclone: { tracks_in_month: 0 },
};

function toStory(facts: LedgerFact[]): StoryFact[] {
  return facts.map((fact) => ({
    factId: fact.factId,
    value: fact.value,
    unit: fact.unit,
    kind: fact.kind,
    uncertainty: fact.uncertainty ?? null,
    labelEn: fact.labelEn,
    labelFr: fact.labelFr,
    sourceEn: fact.source?.labelEn,
    sourceFr: fact.source?.labelFr,
  }));
}

function roadTownFacts(): StoryFact[] {
  return toStory([
    ...clearanceLedgerFacts({
      portUrls: ["https://bviports.org/", "https://www.bvicustoms.gov.vg/"],
      entryState: "absent",
      entryUrls: [],
      extractedAt: "2026-08-26T10:50:39Z",
      properties: null,
    }),
    ...(depthLedgerFacts({
      depthStatus: "ok",
      depth: { on_land: true, depth_m: null },
      placeLat: 18.425766,
      placeLon: -64.6230914,
      cmemsRequested: false,
      cmemsStatus: "idle",
      cmems: null,
    }) ?? []),
    ...(climatologyLedgerFacts("ok", ROAD_TOWN_CLIMATE) ?? []),
  ]);
}

/**
 * Every digit run must come from a cited fact: strings are removed verbatim
 * (or as their display form: link label, reader date), numbers must equal a
 * cited value. The display forms are tested against the fact values below.
 */
function inventedNumbers(sentence: StorySentence, facts: StoryFact[], lang: "en" | "fr" = "en") {
  const cited = facts.filter((fact) => sentence.factIds.includes(fact.factId));
  let body = sentence.text.replace(/\s*(\[[^\]]+\]\s*)+$/, "");
  for (const fact of cited) {
    if (typeof fact.value !== "string") continue;
    const shown = [
      fact.value,
      sourceLinkLabel(fact.value, lang),
      formatCheckedDate(fact.value, lang),
    ];
    for (const form of shown) if (form) body = body.split(form).join(" ");
  }
  const allowed = new Set<number>();
  for (const fact of cited) {
    if (typeof fact.value === "number") allowed.add(fact.value);
    if (typeof fact.uncertainty === "number") allowed.add(fact.uncertainty);
  }
  return (body.match(/-?\d+(?:\.\d+)?/g) ?? []).filter((token) => !allowed.has(Number(token)));
}

describe("renderStory for a port of entry (Road Town)", () => {
  const facts = roadTownFacts();

  it("tells a non-empty, fully cited logbook in English and French", () => {
    for (const lang of ["en", "fr"] as const) {
      const story = renderStory(facts, lang);
      expect(story.length).toBeGreaterThanOrEqual(6);
      for (const sentence of story) {
        expect(sentence.factIds.length).toBeGreaterThan(0);
        expect(sentence.text).not.toMatch(/\[[a-z0-9:_-]+\]/i);
        for (const id of sentence.factIds) {
          const fact = facts.find((item) => item.factId === id);
          expect(fact).toBeTruthy();
          expect(sentence.text).not.toContain(`[${id}]`);
          const source = lang === "fr" ? fact?.sourceFr : fact?.sourceEn;
          const factLabel = lang === "fr" ? fact?.labelFr : fact?.labelEn;
          const shown = sentence.text.toLowerCase();
          expect(
            (source && shown.includes(source.toLowerCase())) ||
              (factLabel && shown.includes(factLabel.toLowerCase())),
          ).toBe(true);
        }
      }
      const cited = new Set(story.flatMap((sentence) => sentence.factIds));
      for (const id of [
        "clearance:checked",
        "clearance:port:0",
        "clearance:entry:none",
        "depth:emodnet",
        "climatology:wind-speed",
        "climatology:wave-hs-p50",
        "climatology:current-speed",
        "climatology:cyclone-tracks",
      ]) {
        expect(cited.has(id), id).toBe(true);
      }
    }
  });

  it("copies values verbatim and states the on-land depth as a gap", () => {
    const en = renderStory(facts, "en")
      .map((sentence) => sentence.text)
      .join("\n");
    const fr = renderStory(facts, "fr")
      .map((sentence) => sentence.text)
      .join("\n");
    expect(en).toContain("The clearance record was last checked on 26 Aug 2026.");
    expect(fr).toContain(
      "La fiche de formalités a été vérifiée pour la dernière fois le 26 août 2026.",
    );
    expect(en).toContain("Official port sources: bviports.org, bvicustoms.gov.vg.");
    expect(fr).toContain("Sources officielles du port : bviports.org, bvicustoms.gov.vg.");
    expect(`${en}\n${fr}`).not.toMatch(/https?:\/\/|T10:50:39Z/);
    expect(en).toContain("No water depth here: EMODnet says the point is on land.");
    expect(fr).toContain("Pas de profondeur d’eau ici : selon EMODnet, le point est à terre.");
    expect(en).toContain(
      "most likely speed 17 kn; most likely direction 80 deg; calm 1.5 %; gale 0.3 %",
    );
    expect(fr).toContain("vitesse la plus probable 17 kn ; direction la plus probable 80 deg");
    expect(en).toContain("0 tracks in the month");
    expect(en).toContain(
      "Official entry sources: no data from the source. Source: Country entry requirements.",
    );
    expect(fr).toContain(
      "Sources officielles d’entrée : aucune donnée de la source. Source : Conditions d’entrée du pays.",
    );
    expect(en).not.toMatch(/EMODnet water depth is/);
  });

  it("never prints a number that is not in a cited fact", () => {
    for (const lang of ["en", "fr"] as const) {
      for (const sentence of renderStory(facts, lang)) {
        expect(inventedNumbers(sentence, facts, lang), sentence.text).toEqual([]);
      }
    }
    const decoy = facts.map((fact) =>
      fact.factId === "climatology:wind-speed" ? { ...fact, value: 17.25 } : fact,
    );
    const wind = renderStory(decoy, "en").find((sentence) =>
      sentence.factIds.includes("climatology:wind-speed"),
    );
    expect(wind?.text).toContain("17.25 kn");
    expect(inventedNumbers(wind!, facts)).toEqual(["17.25"]);
  });

  it("states every source gap when the relays returned nothing", () => {
    const gaps = toStory([
      ...clearanceLedgerFacts({
        portUrls: [],
        entryState: "error",
        entryUrls: [],
        extractedAt: null,
        properties: null,
      }),
      ...(depthLedgerFacts({
        depthStatus: "error",
        depth: null,
        placeLat: 0,
        placeLon: 0,
        cmemsRequested: false,
        cmemsStatus: "idle",
        cmems: null,
      }) ?? []),
      ...(climatologyLedgerFacts("error", null) ?? []),
    ]);
    for (const lang of ["en", "fr"] as const) {
      const story = renderStory(gaps, lang);
      expect(story.map((sentence) => sentence.factIds[0])).toEqual([
        "clearance:port:none",
        "clearance:entry:none",
        "depth:emodnet",
        "climatology:wind",
        "climatology:wave",
        "climatology:current",
        "climatology:cyclone",
      ]);
      for (const sentence of story)
        expect(sentence.text.replace(/\[[^\]]+\]/g, "")).not.toMatch(/\d/);
    }
  });

  it("reads a sea point's depth and indicative depth with its uncertainty", () => {
    const story = renderStory(
      [
        {
          factId: "depth:emodnet",
          value: 18.2,
          unit: "m",
          kind: "measured",
          labelEn: "EMODnet depth",
          labelFr: "Profondeur EMODnet",
          sourceEn: "EMODnet",
          sourceFr: "EMODnet",
        },
        {
          factId: "depth:cmems-sdb",
          value: 6.4,
          unit: "m",
          kind: "computed",
          uncertainty: 1.2,
          labelEn: "Copernicus Marine indicative depth",
          labelFr: "Profondeur indicative Copernicus Marine",
          sourceEn: "Copernicus Marine",
          sourceFr: "Copernicus Marine",
        },
      ],
      "en",
    );
    expect(story.map((sentence) => sentence.text)).toEqual([
      "EMODnet water depth is 18.2 m.",
      "Copernicus Marine indicative depth is 6.4 m ± 1.2, not for navigation.",
    ]);
    expect(story.map((sentence) => sentence.text).join("\n")).not.toMatch(
      /Source: (EMODnet depth|Wind)/,
    );
    expect(story[0]?.text).not.toContain("[depth:emodnet]");
    expect(story.map((sentence) => sentence.factIds)).toEqual([
      ["depth:emodnet"],
      ["depth:cmems-sdb"],
    ]);
  });
});

describe("Story Mode reads the clearance logbook like the Clearance section", () => {
  const NEWS =
    "https://gov.vg/news/bvi-ports-authority-announces-temporary-closure-road-town-jetty-building-essential-health-and";
  const CHECKED = "2026-08-26T10:50:39Z";
  const facts = (portUrls: string[], extractedAt: string) =>
    toStory(
      clearanceLedgerFacts({
        portUrls,
        entryState: "absent",
        entryUrls: [],
        extractedAt,
        properties: null,
      }),
    );
  const MONTHS_EN = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  it("prints the last-checked date for the reader, read from the fact value", () => {
    const ledger = facts([NEWS], CHECKED);
    const before = structuredClone(ledger);
    const [en] = renderStory(ledger, "en");
    const [fr] = renderStory(ledger, "fr");
    expect(en?.text).toBe(
      "The clearance record was last checked on 26 Aug 2026. Source: Port record, date checked.",
    );
    expect(fr?.text).toBe(
      "La fiche de formalités a été vérifiée pour la dernière fois le 26 août 2026. Source : Fiche du port, date de vérification.",
    );
    // Display only: the ledger fact keeps the raw timestamp.
    expect(ledger).toEqual(before);
    expect(ledger.find((fact) => fact.factId === "clearance:checked")?.value).toBe(CHECKED);

    // The shown date follows the fact: change the timestamp, the sentence changes with it.
    for (const at of ["2025-03-01T23:59:00Z", "2024-12-31T00:00:00Z"]) {
      const day = new Date(at);
      const shown = `${day.getUTCDate()} ${MONTHS_EN[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
      const [sentence] = renderStory(facts([NEWS], at), "en");
      expect(sentence?.text).toBe(
        `The clearance record was last checked on ${shown}. Source: Port record, date checked.`,
      );
      expect(renderStory(facts([NEWS], at), "fr")[0]?.text).toContain(
        `le ${formatCheckedDate(at, "fr")}.`,
      );
    }
    expect(formatCheckedDate("2025-03-01T23:59:00Z", "fr")).toBe("1 mars 2025");
  });

  it("shows each official source as a labelled link whose href is the fact value", () => {
    const ledger = facts([NEWS], CHECKED);
    const en = renderStory(ledger, "en")[1];
    const fr = renderStory(ledger, "fr")[1];
    expect(en?.text).toBe(
      "Official port source: gov.vg · news notice. Source: Port official sources.",
    );
    expect(fr?.text).toBe(
      "Source officielle du port : gov.vg · communiqué. Source : Sources officielles du port.",
    );
    for (const [sentence, lang] of [
      [en, "en"],
      [fr, "fr"],
    ] as const) {
      const links = (sentence?.parts ?? []).filter((part) => part.type === "link");
      expect(links).toEqual([
        {
          type: "link",
          href: NEWS,
          label: sourceLinkLabel(NEWS, lang),
          factId: "clearance:port:0",
        },
      ]);
      // The parts read exactly as the plain text, citation included.
      expect(
        sentence?.parts?.map((part) => (part.type === "link" ? part.label : part.text)).join(""),
      ).toBe(sentence?.text);
      expect(sentence?.text).not.toContain("http");
    }
  });

  it("takes every link label and href from its own fact, in fact order", () => {
    const urls = [
      "https://www.bvicustoms.gov.vg/entry-requirements",
      "https://gov.vg/sites/default/files/DECLARATION-FOR-YACHTS-FORM.pdf",
      "https://bviports.org/",
    ];
    const ledger = facts(urls, CHECKED);
    const sentence = renderStory(ledger, "en").find((item) =>
      item.factIds.includes("clearance:port:0"),
    );
    const links = (sentence?.parts ?? []).flatMap((part) => (part.type === "link" ? [part] : []));
    expect(links.map((link) => link.factId)).toEqual([
      "clearance:port:0",
      "clearance:port:1",
      "clearance:port:2",
    ]);
    for (const link of links) {
      const fact = ledger.find((item) => item.factId === link.factId);
      expect(link.href).toBe(fact?.value);
      // The label's host is the URL's own host: nothing else is printed.
      expect(new URL(link.href).hostname.endsWith(link.label.split(" · ")[0] ?? "")).toBe(true);
    }
    expect(links.map((link) => link.label)).toEqual([
      "bvicustoms.gov.vg · entry requirements",
      "gov.vg · DECLARATION-FOR-YACHTS-FORM.pdf",
      "bviports.org",
    ]);
    expect(sentence?.text).toBe(
      "Official port sources: bvicustoms.gov.vg · entry requirements, gov.vg · DECLARATION-FOR-YACHTS-FORM.pdf, bviports.org. Source: Port official sources.",
    );
    expect(sentence?.text).not.toMatch(/\[[a-z0-9:_-]+\]/i);
    expect(sentence?.factIds).toEqual(["clearance:port:0", "clearance:port:1", "clearance:port:2"]);
  });

  it("leaves sentences without links as plain text", () => {
    for (const sentence of renderStory(roadTownFacts(), "en")) {
      const hasLinks = sentence.factIds.some((id) => /^clearance:(port|entry):\d+$/.test(id));
      expect(sentence.parts !== undefined).toBe(hasLinks);
    }
  });
});
