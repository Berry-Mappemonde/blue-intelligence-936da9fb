import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LandfallLedgerProvider } from "@/lib/landfall-ledger";
import { clearanceLedgerFacts } from "@/lib/section-ledger";
import { ClimatologyLedgerSync, DepthLedgerSync, SectionLedgerSync } from "../sectionLedger";
import { formatCheckedDate, sourceLinkLabel } from "@/lib/source-label";
import StoryModeView from "./StoryModeView";

const place = {
  type: "port",
  id: "road-town",
  lat: 18.425766,
  lon: -64.6230914,
  name: "Road Town Jetty / Port of Road Town",
};
const climate = {
  wind_atlas: { stat: "rose", most_likely: { speed_knots: 17, dir_deg: 80 } },
  wave: { hs_p50_m: 1.3 },
  current: null,
  cyclone: { tracks_in_month: 0 },
};
const clearance = clearanceLedgerFacts({
  portUrls: ["https://bviports.org/"],
  entryState: "absent",
  entryUrls: [],
  extractedAt: "2026-08-26T10:50:39Z",
  properties: null,
});

// Same writers the place card mounts beside the Story Mode tab.
function RoadTownCard({ lang }) {
  return (
    <LandfallLedgerProvider place={place}>
      <DepthLedgerSync
        depthStatus="ok"
        depth={{ on_land: true }}
        placeLat={place.lat}
        placeLon={place.lon}
        cmemsRequested={false}
        cmemsStatus="idle"
        cmems={null}
      />
      <ClimatologyLedgerSync status="ok" point={climate} />
      <SectionLedgerSync moduleId="clearance" facts={clearance} />
      <StoryModeView lang={lang} />
    </LandfallLedgerProvider>
  );
}

afterEach(cleanup);

describe("Story Mode on the Road Town card", () => {
  it("tells the logbook from the facts the card writes, in English", async () => {
    render(<RoadTownCard lang="en" />);
    await waitFor(() => expect(screen.queryByTestId("story-empty")).toBeNull());
    const text = screen.getAllByTestId("story-sentence").map((node) => node.textContent);
    expect(text).toContain(
      "The clearance record was last checked on 26 Aug 2026. Source: Clearance record checked.",
    );
    expect(text).toContain(
      "No water depth here: EMODnet says the point is on land. Source: EMODnet depth.",
    );
    expect(text).toContain(
      "No surface current climatology from Copernicus Marine here. Source: Surface current.",
    );
    const depth = screen
      .getAllByTestId("story-sentence")
      .find((node) => node.getAttribute("data-fact-ids")?.split(" ").includes("depth:emodnet"));
    expect(depth?.textContent).not.toContain("[depth:emodnet]");
    expect(depth?.getAttribute("data-fact-ids")).toContain("depth:emodnet");
    for (const node of screen.getAllByTestId("story-sentence")) {
      expect(node.getAttribute("data-fact-ids")).toBeTruthy();
      expect(node.textContent).not.toMatch(/\[[a-z0-9:_-]+\]/i);
    }
  });

  it("tells the same logbook in French", async () => {
    render(<RoadTownCard lang="fr" />);
    await waitFor(() => expect(screen.queryByTestId("story-empty")).toBeNull());
    const text = screen.getAllByTestId("story-sentence").map((node) => node.textContent);
    expect(text).toContain(
      "Pas de profondeur d’eau ici : selon EMODnet, le point est à terre. Source : Profondeur EMODnet.",
    );
    expect(text).toContain(
      "Climatologie du vent (Copernicus Marine) : vitesse la plus probable 17 kn ; direction la plus probable 80 deg. Sources : Vitesse du vent la plus probable, Direction du vent la plus probable.",
    );
    expect(text.join("\n")).not.toMatch(/\[[a-z0-9:_-]+\]/i);
  });
});

const NEWS =
  "https://gov.vg/news/bvi-ports-authority-announces-temporary-closure-road-town-jetty-building-essential-health-and";
const CHECKED = "2026-08-26T10:50:39Z";

// The live Road Town record: one gov.vg news notice as the port source.
function LiveRoadTown({ lang }) {
  return (
    <LandfallLedgerProvider place={place}>
      <SectionLedgerSync
        moduleId="clearance"
        facts={clearanceLedgerFacts({
          portUrls: [NEWS],
          entryState: "absent",
          entryUrls: [],
          extractedAt: CHECKED,
          properties: null,
        })}
      />
      <StoryModeView lang={lang} />
    </LandfallLedgerProvider>
  );
}

describe("Story Mode prints the clearance record for a reader", () => {
  it.each([
    [
      "en",
      "The clearance record was last checked on 26 Aug 2026. Source: Clearance record checked.",
      "Official port source: gov.vg · news notice. Source: Official port source.",
    ],
    [
      "fr",
      "La fiche de formalités a été vérifiée pour la dernière fois le 26 août 2026. Source : Vérification de la fiche de formalités.",
      "Source officielle du port : gov.vg · communiqué. Source : Source officielle du port.",
    ],
  ])(
    "in %s: a readable date and a real link, no raw URL or timestamp",
    async (lang, date, port) => {
      render(<LiveRoadTown lang={lang} />);
      await waitFor(() => expect(screen.queryByTestId("story-empty")).toBeNull());
      const sentences = screen.getAllByTestId("story-sentence");
      expect(sentences.slice(0, 2).map((node) => node.textContent)).toEqual([date, port]);

      const [link, ...others] = screen.getAllByTestId("story-link");
      expect(others).toEqual([]);
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe(NEWS);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")?.split(" ")).toContain("noopener");
      expect(link.textContent).toBe(sourceLinkLabel(NEWS, lang));
      expect(link.getAttribute("data-fact-id")).toBe("clearance:port:0");
      expect(sentences[1].getAttribute("data-fact-ids")).toBe("clearance:port:0");

      const section = screen.getByTestId("story-mode").textContent;
      expect(section).not.toContain("https://");
      expect(section).not.toContain(CHECKED);
      expect(section).toContain(formatCheckedDate(CHECKED, lang));
    },
  );
});

describe("formatCheckedDate accepts ISO dates only", () => {
  it("never turns loose text into a date", () => {
    expect(formatCheckedDate("port 5", "en")).toBeNull();
    expect(formatCheckedDate("May 2001", "en")).toBeNull();
    expect(formatCheckedDate("2026-08-26T10:50:39Z", "en")).toBe("26 Aug 2026");
    expect(formatCheckedDate("2026-08-26", "fr")).toBe("26 août 2026");
  });
});
