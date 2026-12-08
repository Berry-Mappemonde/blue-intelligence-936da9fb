import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ClearanceSection from "../ClearanceSection";
import { titleOf } from "../clearanceShared";
import SeismicGeodesy, { STATIONS_VISIBLE } from "../SeismicGeodesy";
import { formatDegrees } from "../../lib/formatDegrees";
import { BVI_ROAD_TOWN_JETTY_NOTICE } from "@/lib/bvi-port-sources";
import api from "../../api";

vi.mock("../../api", () => ({ default: { get: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(api.get).mockReset();
});

// Fixes from the first-time-user walkthrough of Road Town on 7 Dec 2026.

describe("clearance link titles without a real title", () => {
  it("Road Town's jetty notice reads as a news notice on its host, not a cut-off headline", () => {
    expect(titleOf({ url: BVI_ROAD_TOWN_JETTY_NOTICE })).toBe("gov.vg · news notice");
    expect(titleOf({ url: BVI_ROAD_TOWN_JETTY_NOTICE }, "fr")).toBe("gov.vg · communiqué");
  });
  it("names a document by its file name", () => {
    expect(
      titleOf({
        url: "https://www.gov.kn/wp-content/uploads/2022/11/DECLARATION-FOR-YACHTS-FORM.pdf",
        title: null,
      }),
    ).toBe("gov.kn · DECLARATION-FOR-YACHTS-FORM.pdf");
    expect(
      titleOf({
        url: "https://eservices.gov.vg/gazette/files/Credit%20Card%20Authorization%20Form.pdf",
      }),
    ).toBe("eservices.gov.vg · Credit Card Authorization Form.pdf");
  });
  it("treats dated and news-prefixed paths as news", () => {
    expect(
      titleOf({
        url: "https://www.mofa.gov.kn/2022/10/19/passengers-to-skn-to-complete-ed-customs-forms-prior-to-arrival",
      }),
    ).toBe("mofa.gov.kn · news notice");
    expect(
      titleOf({
        url: "https://ciu.gov.kn/news-st-kitts-and-nevis-strengthens-border-security-with-passage-of-eta-amendment-bill",
      }),
    ).toBe("ciu.gov.kn · news notice");
  });
  it("keeps a short page name, and says only 'web page' for a long one", () => {
    expect(
      titleOf({ url: "https://returningnationals.gov.kn/procedures-for-clearing-customs" }),
    ).toBe("returningnationals.gov.kn · procedures for clearing customs");
    expect(
      titleOf({
        url: "https://www.gov.uk/foreign-travel-advice/british-virgin-islands/entry-requirements",
      }),
    ).toBe("gov.uk · entry requirements");
    expect(
      titleOf({ url: "https://gov.vg/ministry/a-very-long-page-name-that-reads-like-a-headline" }),
    ).toBe("gov.vg · web page");
    expect(
      titleOf(
        { url: "https://gov.vg/ministry/a-very-long-page-name-that-reads-like-a-headline" },
        "fr",
      ),
    ).toBe("gov.vg · page web");
  });
  it("a real title in the data always wins", () => {
    expect(titleOf({ url: BVI_ROAD_TOWN_JETTY_NOTICE, title: "  Road Town jetty closure  " })).toBe(
      "Road Town jetty closure",
    );
    expect(titleOf({ url: BVI_ROAD_TOWN_JETTY_NOTICE, title: "   " })).toBe("gov.vg · news notice");
  });
  it("the Road Town card shows the readable label once, without a second host line", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { iso2: "VG", sources_td: [] } });
    render(
      <ClearanceSection
        props={{
          name: "Road Town",
          city: "Road Town",
          zone_name: "British Virgin Islands",
          mrgid: 8433,
          source_urls: [
            BVI_ROAD_TOWN_JETTY_NOTICE,
            { url: "https://gov.vg/customs/yacht-arrivals", title: "Yacht arrivals" },
          ],
        }}
        lang="en"
      />,
    );
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    const list = screen.getByTestId("clearance-port-sources");
    expect(list).toHaveTextContent("gov.vg · news notice");
    expect(list).not.toHaveTextContent(/bvi ports authority/i);
    expect(list).toHaveTextContent("Yacht arrivals");
  });
});

describe("displayed coordinates", () => {
  it("round to 5 decimals without padding, and leave non-numbers alone", () => {
    expect(formatDegrees(18.34830093383789)).toBe("18.3483");
    expect(formatDegrees(-64.62309141234)).toBe("-64.62309");
    expect(formatDegrees("18.425766")).toBe("18.42577");
    expect(formatDegrees(-0.000001)).toBe("0");
    expect(formatDegrees(-12.5)).toBe("-12.5");
    expect(formatDegrees(null)).toBe(null);
    expect(formatDegrees(undefined)).toBe(undefined);
  });
});

describe("EarthScope station list", () => {
  const station = (i) => ({
    network: "VI",
    station: `S${String(i).padStart(2, "0")}`,
    name: `Site ${i}`,
    lat: 18.4 + i / 1000,
    lon: -64.6,
    elevationM: 10,
    start: "2010-01-01T00:00:00.000Z",
    end: null,
    operating: true,
    distanceKm: i,
  });
  const meta = {
    fetchedAt: "2026-12-07T10:00:00Z",
    cache: { hit: false, scope: "memory", expiresAt: "2026-12-08T10:00:00Z" },
    source: "https://service.earthscope.org/x",
    attribution: "EarthScope",
  };
  function stub(stations, total = stations.length) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (String(url).includes("earthscope-stations"))
          return Response.json({
            ...meta,
            stations,
            total,
            truncated: total > stations.length,
            query: { radiusKm: 100 },
          });
        if (String(url).includes("gnss"))
          return Response.json({ ...meta, sites: [], query: { radiusKm: 100 } });
        return Response.json({ ...meta, events: [], query: { radiusKm: 150 } });
      }),
    );
  }
  const place = { lat: 18.425766, lon: -64.6230914 };

  it("shows the 10 nearest, then all on request, in EN", async () => {
    stub(
      Array.from({ length: 25 }, (_, i) => station(i + 1)),
      27,
    );
    render(<SeismicGeodesy place={place} lang="en" title="Seismic" />);
    const toggle = await screen.findByTestId("seismic-stations-toggle");
    expect(screen.getByTestId("seismic-station-list").querySelectorAll("li")).toHaveLength(
      STATIONS_VISIBLE,
    );
    expect(toggle).toHaveTextContent("Show all (25)");
    expect(screen.getByTestId("seismic-stations")).not.toHaveTextContent("2 more not shown");
    fireEvent.click(toggle);
    expect(screen.getByTestId("seismic-station-list").querySelectorAll("li")).toHaveLength(25);
    expect(screen.getByTestId("seismic-stations")).toHaveTextContent("2 more not shown");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });
  it("has no toggle for a short list, and speaks French", async () => {
    stub([station(1), station(2)]);
    render(<SeismicGeodesy place={place} lang="fr" title="Sismique" />);
    await waitFor(() =>
      expect(screen.getByTestId("seismic-station-list").querySelectorAll("li")).toHaveLength(2),
    );
    expect(screen.queryByTestId("seismic-stations-toggle")).toBeNull();
    cleanup();
    stub(Array.from({ length: 12 }, (_, i) => station(i + 1)));
    render(<SeismicGeodesy place={place} lang="fr" title="Sismique" />);
    expect(await screen.findByTestId("seismic-stations-toggle")).toHaveTextContent(
      "Tout afficher (12)",
    );
  });
});
