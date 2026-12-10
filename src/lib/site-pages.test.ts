import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Route as IndexRoute } from "@/routes/index";
import { Route as RootRoute } from "@/routes/__root";
import { SITE_ORIGIN } from "./site-config";
import { robotsTxt, sitemapXml } from "./site-files";
import { AI_BRIEF_MODEL_ID, NVIDIA_NIM_MODEL_ID, NVIDIA_NIM_URL } from "./ai-brief";
import { MIN_EPOCHS, MIN_SPAN_YEARS } from "./geo-seismic";
import {
  FULL_CATALOGUE_COUNT,
  PUBLIC_PATHS,
  SITE_PAGES,
  infoHead,
  pageCopy,
  pagePlainText,
  type PageId,
} from "./site-pages";

const PAGES: PageId[] = ["about", "methods", "data-licences", "ai-disclosure"];
const APEX = /https?:\/\/(?:www\.)?blueintelligence\.online(?![\w.-])/i;

function hostsOf(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((match) =>
    new URL(match[0].replace(/[),.;]+$/g, "")).hostname.toLowerCase(),
  );
}
function assertOwnDomain(text: string) {
  const hosts = hostsOf(text);
  expect(hosts.length).toBeGreaterThan(0);
  expect(hosts).not.toContain("blueintelligence.online");
  expect(hosts).not.toContain("www.blueintelligence.online");
  expect(text).not.toMatch(APEX);
}

describe("public pages and own-domain metadata", () => {
  it("gives each page a distinct English title on the production origin", () => {
    const titles = PAGES.map((page) => {
      const head = infoHead(page);
      const blob = JSON.stringify(head);
      assertOwnDomain(blob);
      expect(blob).toContain(`${SITE_ORIGIN}/${page}`);
      expect(blob).toContain("en_US");
      expect(blob).toContain("summary_large_image");
      const title = pagePlainText(page, "en").split("\n")[0] ?? "";
      expect(blob).toContain(title);
      expect(title).toContain("Blue Intelligence");
      return title;
    });
    expect(new Set(titles).size).toBe(PAGES.length);
    const preview = JSON.stringify(infoHead("methods", "https://preview.lovable.app"));
    expect(hostsOf(preview)).toContain("preview.lovable.app");
    expect(hostsOf(preview)).not.toContain("blueintelligence.online");
  });

  it("states the audited methods, licences and disclosure", () => {
    const about = pagePlainText("about", "en");
    expect(about).toContain("Clément Filisetti");
    expect(about).toContain("Association Berry-Mappemonde");
    expect(about).toContain("clementfilisetti@berrymappemonde.org");
    expect(about).toContain("No external funding.");
    expect(about).toContain("MIT open-source licence");
    expect(about).toContain("Blue Intelligence is built with Lovable.");
    expect(about).toContain(AI_BRIEF_MODEL_ID);
    expect(pagePlainText("about", "fr")).toContain("aucun financement extérieur");
    expect(pagePlainText("about", "fr")).not.toContain("No external funding.");
    expect(pagePlainText("about", "en")).toContain("Not for navigation.");
    const linkLabels = (lang: "en" | "fr") =>
      pageCopy("about", lang).sections.flatMap(
        (section) => section.links?.map((link) => link.label) ?? [],
      );
    expect(linkLabels("en")).toEqual(
      expect.arrayContaining(["AI disclosure", "Open in MATLAB Online"]),
    );
    expect(linkLabels("fr")).toEqual(
      expect.arrayContaining(["Déclaration IA", "Ouvrir dans MATLAB Online"]),
    );
    expect(linkLabels("fr")).not.toContain("AI disclosure");
    expect(linkLabels("fr")).not.toContain("Open in MATLAB Online");

    const methods = pagePlainText("methods", "en");
    expect(methods).toContain("0.25");
    expect(methods).toContain("2592000");
    expect(methods).toContain("30 days");
    expect(methods).toContain("/api/depth");
    expect(methods).toContain("4 decimal");
    expect(methods).toContain("600");
    expect(methods).toContain("86400");
    expect(methods).toContain("7 days");
    expect(methods).toContain("0.0283168");
    expect(methods).toContain("0.3048");
    expect(methods).toContain("NAM14");
    expect(methods).toContain("cwu");
    expect(methods).toContain("no seasonal model");
    expect(methods).toContain("FDSN station metadata is not a source of GNSS positions");
    expect(methods).toContain("wind 1994–2020, waves 1993–2019, currents 1993–2016");
    expect(methods).toContain("reliable mainly in Europe");
    expect(methods).toContain(`4,463 (${FULL_CATALOGUE_COUNT})`);
    expect(pagePlainText("methods", "fr")).toContain(String(FULL_CATALOGUE_COUNT));

    const data = pagePlainText("data-licences", "en");
    expect(data).toContain("public domain");
    expect(data).toContain("Generated using E.U. Copernicus Marine Service Information");
    expect(data).toContain("IBTrACS v04r01, NOAA NCEI");
    expect(data).toContain("EarthScope");
    expect(data).toContain("FloodNet / NYC community sensors");
    expect(data).toContain("CARE");
    expect(data).toContain("CUAHSI HydroShare");
    expect(data).toContain("DOI");
    expect(data).toContain("SciX / NASA ADS");
    expect(data).toContain("ADS_API_TOKEN");
    expect(data).toContain("EMODnet");
    expect(data).toContain("/api/depth");
    expect(data).toContain("reliable mainly in Europe");

    const ai = pagePlainText("ai-disclosure", "en");
    expect(ai).toContain(AI_BRIEF_MODEL_ID);
    expect(ai).toContain("never sends the name latest");
    expect(ai).toContain("https://ai.gateway.lovable.dev/v1/chat/completions");
    expect(ai).toContain("LOVABLE_API_KEY");
    expect(ai).toContain("2048");
    expect(ai).toContain("not peer-reviewed");
    expect(ai).toContain("Weaknesses and biases");
    expect(ai).toContain("English bias");
    expect(ai).toContain("Unit conversion risk");
    expect(ai).toContain("EMODnet depth is reliable mainly in Europe");
    expect(ai).toContain("GNSS vertical velocity");
    expect(ai).toContain("CUAHSI HydroShare");
    expect(ai).toContain(String(MIN_SPAN_YEARS));
    expect(ai).toContain(String(MIN_EPOCHS));
    const aiFr = pagePlainText("ai-disclosure", "fr");
    expect(aiFr).toContain("Faiblesses et biais");
    expect(aiFr).toContain("fiable surtout en Europe");
    expect(aiFr).toContain("GNSS");
    expect(aiFr).toContain("HydroShare");
    expect(aiFr).not.toContain("No external funding.");
    expect(ai).toContain("NVIDIA NIM");
    expect(ai).toContain(NVIDIA_NIM_MODEL_ID);
    expect(ai).toContain(NVIDIA_NIM_URL);
    expect(ai).toContain("NVIDIA_API_KEY");
    expect(ai).toContain("fail-closed");
    expect(ai).toContain("fallback");
    expect(ai).not.toMatch(APEX);
    expect(pagePlainText("ai-disclosure", "fr")).toContain("NVIDIA NIM");
  });

  it("publishes sitemap and robots from the single production origin", () => {
    expect(readFileSync("public/sitemap.xml", "utf8")).toBe(sitemapXml());
    expect(readFileSync("public/robots.txt", "utf8")).toBe(robotsTxt());
    const sitemap = sitemapXml();
    const robots = robotsTxt();
    assertOwnDomain(`${sitemap}\n${robots}`);
    for (const path of PUBLIC_PATHS) expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${path}</loc>`);
    expect(robots).toContain(`${SITE_ORIGIN}/sitemap.xml`);
    const rootHead = RootRoute.options.head?.({} as never) as
      | {
          meta?: { property?: string; content?: string }[];
          scripts?: { type?: string; children?: string }[];
        }
      | undefined;
    const homeHead = IndexRoute.options.head?.({} as never);
    const root = JSON.stringify(rootHead);
    const home = JSON.stringify(homeHead);
    assertOwnDomain(`${root}\n${home}`);
    const graph = JSON.parse(
      rootHead?.scripts?.find((script) => script.type === "application/ld+json")?.children ?? "{}",
    ) as { "@graph": { "@type": string; url?: string; inLanguage?: string }[] };
    const app = graph["@graph"].find((node) => node["@type"] === "WebApplication");
    expect(app?.url).toBe(`${SITE_ORIGIN}/`);
    expect(app?.inLanguage).toBe("en");
    expect(
      rootHead?.meta?.some((item) => item.property === "og:locale" && item.content === "en_US"),
    ).toBe(true);
    expect(home).toContain(`${SITE_ORIGIN}/`);
  });
});

describe("tsunami module pages", () => {
  it.each(["en", "fr"] as const)("%s states DOIs, licence, warning status and Table 2", (lang) => {
    const all = (["methods", "data-licences", "ai-disclosure"] as const)
      .map((p) => pagePlainText(p, lang))
      .join("\n");
    for (const doi of [
      "10.5066/F7PV6JNV",
      "10.25921/fd45-gt74",
      "10.7289/V5PN93H7",
      "10.13127/tsunami/neamthm18",
    ])
      expect(all).toContain(doi);
    expect(all).toContain("CC BY 4.0");
    expect(all).toContain(lang === "en" ? "not an official warning" : "pas une alerte officielle");
    expect(all).toContain("Table 2 case 2");
    for (const n of [
      "0.25".replace(".", lang === "fr" ? "," : "."),
      "30 GPa",
      "1918",
      "1 − exp(−λT)",
      "12",
    ])
      expect(all).toContain(n);
  });
});

describe("Landfall Ledger public pages", () => {
  it.each(["en", "fr"] as const)(
    "%s covers the modules, views, source terms and AI boundary",
    (lang) => {
      const methods = pagePlainText("methods", lang);
      expect(methods).toContain("Landfall Ledger");
      for (let module = 1; module <= 12; module++) expect(methods).toContain(`M${module} ·`);
      for (const view of [
        "Captain",
        "Expedition Lead",
        "Shore Watchroom",
        "Story Mode",
        "Port Call",
      ]) {
        expect(methods).toContain(view);
      }
      const data = pagePlainText("data-licences", lang);
      for (const source of [
        "Landfall Ledger",
        "CO-OPS",
        "HURDAT2",
        "NDBC",
        "Coral Reef Watch",
        "CoastWatch",
        "AOML",
        "NWIS",
        "AR6 / FACTS",
        "Open-Meteo",
        "CAMS",
        "AERONET",
        "Overpass",
        "ODbL",
        "CC BY-SA 4.0",
        "Macrostrat",
        "CC BY 4.0",
        "OBIS",
        "CC0",
        "CC BY-NC",
        "iNaturalist",
        "NEAMTHM18",
      ])
        expect(data).toContain(source);
      const usgs = pageCopy("data-licences", lang).sections.find(
        (section) => section.heading === "USGS",
      );
      expect(usgs?.links?.map((link) => link.href)).toContain("https://www.usgs.gov/");

      const ai = pagePlainText("ai-disclosure", lang);
      for (const phrase of [
        "Landfall Ledger",
        "Watch Briefing",
        "Story Mode",
        "LLM",
        "user_input",
      ]) {
        expect(ai).toContain(phrase);
      }
      expect(ai).toContain(
        lang === "en" ? "never cited as measurements" : "ne sont jamais cités comme des mesures",
      );
      expect(ai).toContain(
        lang === "en"
          ? "fails closed when grounding fails"
          : "Si la validation échoue, aucun résumé n’est publié",
      );
    },
  );
});

describe("bilingual mathematical reference", () => {
  const anchors = ["tsunami", ...Array.from({ length: 12 }, (_, i) => `m${i + 1}`)];
  const modules = (lang: "en" | "fr") =>
    pageCopy("methods", lang).sections.filter((section) => section.anchor && section.formula);

  it.each(["en", "fr"] as const)(
    "publishes each anchor exactly once and exports its formula in %s",
    (lang) => {
      const sections = modules(lang);
      expect(sections.map((section) => section.anchor)).toEqual(anchors);
      for (const section of sections) {
        expect(section.formula?.equations.length).toBeGreaterThan(0);
        expect(section.links?.length).toBeGreaterThan(0);
        const plainText = pagePlainText("methods", lang);
        for (const line of section.formula!.equations) expect(plainText).toContain(line);
        expect(plainText).toContain(section.formula!.limits);
      }
    },
  );

  it.each(["en", "fr"] as const)(
    "publishes both Earth observation anchors on methods and licences in %s",
    (lang) => {
      for (const page of ["methods", "data-licences"] as const) {
        const sections = pageCopy(page, lang).sections;
        for (const anchor of ["copernicus-eo", "nasa-eo"]) {
          expect(sections.filter((section) => section.anchor === anchor)).toHaveLength(1);
        }
      }
    },
  );

  it("preserves equations, numerical parameters and refusal thresholds across translations", () => {
    const en = modules("en");
    const fr = modules("fr");
    const numbers = (value: string) => (value.match(/[−+]?\d+(?:\.\d+)?/g) ?? []).sort();
    for (const [index, section] of en.entries()) {
      const english = section.formula!;
      const french = fr[index]!.formula!;
      expect(french.equations).toEqual(english.equations);
      for (const field of ["parameters", "limits"] as const) {
        expect(numbers(french[field]), `${section.anchor}: ${field}`).toEqual(
          numbers(english[field]),
        );
      }
      expect(fr[index]!.links).toEqual(section.links);
    }
  });
});

describe("lead paragraph", () => {
  it("no page repeats its lead paragraph as a section", () => {
    for (const page of Object.values(SITE_PAGES)) {
      for (const copy of [page.en, page.fr]) {
        for (const section of copy.sections) {
          for (const paragraph of section.paragraphs) {
            expect(
              copy.description.startsWith(paragraph),
              `${page.id}: "${section.heading}" repeats the lead`,
            ).toBe(false);
          }
        }
      }
    }
  });
});
