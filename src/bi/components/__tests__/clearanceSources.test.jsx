import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ClearanceSection from "../ClearanceSection";
import {
  isAboutArrival,
  isAboutCountry,
  isGovernmentHost,
  isOfficialArrivalSource,
} from "../clearanceShared";
import api from "../../api";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.mocked(api.get).mockReset();
});

// The zone sheets served by blueintelligence.online/api/poe/zones/{mrgid} on
// 5 Dec 2026 (sources_td, in the engine's order). They mix real government
// pages with a dictionary entry, saints' pages, budget annexes and other
// countries' pages: exactly what the Clearance section must not call official.
const KN = {
  mrgid: 8413,
  iso2: "KN",
  name: "Saint Kitts and Nevis",
  sources_td: [
    "https://mof.gov.kn/wp-content/uploads/2019/01/ESTIMATES-2019-VOLUME-II.pdf",
    "https://www.gov.kn/wp-content/uploads/2022/11/DECLARATION-FOR-YACHTS-FORM.pdf",
    "https://dictionary.cambridge.org/dictionary/english/official",
    "https://www.catholic.org/saints/stindex.php",
    "https://ciu.gov.kn/news-st-kitts-and-nevis-strengthens-border-security-with-passage-of-eta-amendment-bill",
    "https://lawcommission.gov.kn/news/law-commission-launches-new-website",
    "https://catholiceducation.org/en/culture/what-is-a-saint.html",
    "https://www.mofa.gov.kn/2022/10/19/passengers-to-skn-to-complete-ed-customs-forms-prior-to-arrival",
    "https://returningnationals.gov.kn/procedures-for-clearing-customs",
    "https://www.embassydc.gov.kn/faqs",
  ].map((url) => ({ url, title: null })),
};
const VG = {
  mrgid: 8411,
  iso2: "VG",
  name: "British Virgin Islands",
  sources_td: [
    "https://eservices.gov.vg/gazette/sites/eservices.gov.vg.gazette/files/Credit%20Card%20Authorization%20Form.pdf",
    "https://www.legislation.gov.uk/ukpga/2005/11/notes/data.pdf",
    "https://www.legislation.gov.uk/ukpga/2005/11/pdfs/ukpgaen_20050011_en.pdf",
    "https://www.scotlawcom.gov.uk/sites/default/files/2026-02/rep99.pdf",
    "https://www.cbp.gov/travel/pleasure-boats/pleasure-boat-locations/pr-us-vi",
    "https://dictionary.cambridge.org/dictionary/english/official",
    "https://www.vocabulary.com/dictionary/official",
    "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements",
    "https://www.legislation.gov.uk/ukpga/2005/11/notes",
    "https://www.gov.uk/csv-preview/5ce80262ed915d247f773046/FCO_archives_inventory_may_2019.csv",
    "https://eservices.gov.vg/gazette",
    "https://laws.gov.vg",
  ].map((url) => ({ url, title: null })),
};
const AI = {
  mrgid: 8412,
  iso2: "AI",
  name: "Anguilla",
  sources_td: [
    "https://www.legislation.gov.uk/ukpga/2005/11/notes/data.pdf",
    "https://www.cima.ky/upimages/commonfiles/GuidanceNotesonPreventionandDetectionofML-TF-PF-February2024_1708455450.pdf",
    "https://can-mex-usa-sec.org/secretariat/assets/pdfs/usmca-aceum-tmec/agreement-eng.pdf",
    "https://treaties.fcdo.gov.uk/data/Library2/pdf/1991-TS0110.pdf",
    "https://www.bahamascustoms.gov.bs/visitor-info/marine-vessel-declarations-cruising-permits",
    "https://dictionary.cambridge.org/dictionary/english/official",
    "https://www.gov.uk/foreign-travel-advice/anguilla/entry-requirements",
    "https://www.nationalarchives.gov.uk/help-with-your-research/research-guides/merchant-trade-records-port-books-1565-1799",
  ].map((url) => ({ url, title: null })),
};
const officialOf = (zone) =>
  zone.sources_td
    .filter((rec) => isOfficialArrivalSource(rec, { iso2: zone.iso2, country: zone.name }))
    .map((rec) => rec.url);

describe("what counts as an official source", () => {
  it("recognises government hosts, not sites that merely contain the word", () => {
    for (const url of [
      "https://www.gov.kn/x",
      "https://ciu.gov.kn/x",
      "https://eservices.gov.vg/x",
      "https://www.gov.uk/x",
      "https://www.cbp.gov/x",
      "https://www.douane.gouv.fr/x",
      "https://www.gob.mx/x",
      "https://www.govt.nz/x",
      "https://ec.europa.eu/x",
    ]) {
      expect(isGovernmentHost(url), url).toBe(true);
    }
    for (const url of [
      "https://dictionary.cambridge.org/x",
      "https://www.catholic.org/x",
      "https://gov-news.com/x",
      "https://www.cima.ky/x",
      "https://can-mex-usa-sec.org/x",
      "not a url",
    ]) {
      expect(isGovernmentHost(url), url).toBe(false);
    }
  });

  it("knows an arrival page from a budget annex or a law commission's news", () => {
    expect(
      isAboutArrival({ url: "https://www.gov.kn/uploads/DECLARATION-FOR-YACHTS-FORM.pdf" }),
    ).toBe(true);
    expect(
      isAboutArrival({ url: "https://returningnationals.gov.kn/procedures-for-clearing-customs" }),
    ).toBe(true);
    expect(isAboutArrival({ url: "https://douane.gouv.fr/formalites-plaisance" })).toBe(true);
    expect(isAboutArrival({ url: "https://mof.gov.kn/uploads/ESTIMATES-2019-VOLUME-II.pdf" })).toBe(
      false,
    );
    expect(
      isAboutArrival({
        url: "https://lawcommission.gov.kn/news/law-commission-launches-new-website",
      }),
    ).toBe(false);
    // "passport" and "report" are not "port".
    expect(isAboutArrival({ url: "https://x.gov.kn/passport-report-support" })).toBe(false);
  });

  it("knows which country a page is about", () => {
    expect(
      isAboutCountry(
        { url: "https://ciu.gov.kn/news" },
        { iso2: "KN", country: "Saint Kitts and Nevis" },
      ),
    ).toBe(true);
    expect(
      isAboutCountry(
        { url: "https://www.gov.uk/foreign-travel-advice/anguilla/entry-requirements" },
        { iso2: "AI", country: "Anguilla" },
      ),
    ).toBe(true);
    expect(
      isAboutCountry(
        { url: "https://x.gov/st-kitts-and-nevis/arrival" },
        { country: "Saint Kitts and Nevis" },
      ),
    ).toBe(true);
    expect(
      isAboutCountry(
        { url: "https://www.bahamascustoms.gov.bs/visitor-info" },
        { iso2: "AI", country: "Anguilla" },
      ),
    ).toBe(false);
    expect(
      isAboutCountry(
        { url: "https://www.cbp.gov/pleasure-boat-locations/pr-us-vi" },
        { iso2: "VG", country: "British Virgin Islands" },
      ),
    ).toBe(false);
  });
});

describe("the Caribbean demo zones, as served live", () => {
  it("Saint Kitts and Nevis keeps its four government arrival pages and drops the dictionary, saints and budget", () => {
    expect(officialOf(KN)).toEqual([
      "https://www.gov.kn/wp-content/uploads/2022/11/DECLARATION-FOR-YACHTS-FORM.pdf",
      "https://ciu.gov.kn/news-st-kitts-and-nevis-strengthens-border-security-with-passage-of-eta-amendment-bill",
      "https://www.mofa.gov.kn/2022/10/19/passengers-to-skn-to-complete-ed-customs-forms-prior-to-arrival",
      "https://returningnationals.gov.kn/procedures-for-clearing-customs",
    ]);
  });
  it("the British Virgin Islands keep the UK entry page, not the US pleasure-boat page or a card form", () => {
    expect(officialOf(VG)).toEqual([
      "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements",
    ]);
  });
  it("Anguilla keeps its UK entry page, not the Bahamas' or a 16th-century port archive", () => {
    expect(officialOf(AI)).toEqual([
      "https://www.gov.uk/foreign-travel-advice/anguilla/entry-requirements",
    ]);
  });
});

describe("Clearance section with the live Saint Kitts sheet", () => {
  const portZante = {
    name: "Port Zante Marina",
    city: "Basseterre",
    zone_name: "Saint Kitts and Nevis",
    mrgid: 8413,
    extracted_at: "2026-08-26T12:23:19Z",
    source_urls: [
      "https://www.sknis.gov.kn/2021/02/11/immigration-officers-sport-new-uniforms-as-department-moulds-its-identity/",
    ],
  };

  it("shows only official arrival pages and says how many links it left out", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: KN });
    render(<ClearanceSection props={portZante} lang="en" />);
    await waitFor(() => expect(screen.getByTestId("clearance-entry-sources")).toBeInTheDocument());
    const shown = [...screen.getByTestId("place-clearance").querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(shown).not.toContain("https://dictionary.cambridge.org/dictionary/english/official");
    expect(shown).not.toContain("https://www.catholic.org/saints/stindex.php");
    expect(shown).not.toContain(
      "https://mof.gov.kn/wp-content/uploads/2019/01/ESTIMATES-2019-VOLUME-II.pdf",
    );
    expect(shown).toContain(
      "https://www.gov.kn/wp-content/uploads/2022/11/DECLARATION-FOR-YACHTS-FORM.pdf",
    );
    expect(screen.getByTestId("clearance-entry-sources").querySelectorAll("a")).toHaveLength(4);
    expect(screen.getByTestId("clearance-hidden")).toHaveTextContent(
      "6 other links hidden: not an official page about arriving.",
    );
  });

  it("says plainly when nothing official is left, in French too", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        iso2: "VG",
        sources_td: [{ url: "https://dictionary.cambridge.org/dictionary/english/official" }],
      },
    });
    render(
      <ClearanceSection
        props={{ ...portZante, source_urls: [], zone_name: "British Virgin Islands" }}
        lang="fr"
      />,
    );
    await waitFor(() => expect(screen.getByTestId("clearance-none")).toBeInTheDocument());
    expect(screen.getByTestId("clearance-hidden")).toHaveTextContent("1 autre lien masqué");
    expect(screen.queryByTestId("clearance-entry-sources")).toBeNull();
  });
});
