import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LandfallLedgerProvider } from "@/lib/landfall-ledger";
import { clearanceLedgerFacts } from "@/lib/section-ledger";
import { ClimatologyLedgerSync, DepthLedgerSync, SectionLedgerSync } from "../sectionLedger";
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
      "The clearance record was last checked on 2026-08-26T10:50:39Z. [clearance:checked]",
    );
    expect(text).toContain(
      "No water depth here: EMODnet says the point is on land. [depth:emodnet]",
    );
    expect(text).toContain(
      "No surface current climatology from Copernicus Marine here. [climatology:current]",
    );
    for (const node of screen.getAllByTestId("story-sentence"))
      expect(node.getAttribute("data-fact-ids")).toBeTruthy();
  });

  it("tells the same logbook in French", async () => {
    render(<RoadTownCard lang="fr" />);
    await waitFor(() => expect(screen.queryByTestId("story-empty")).toBeNull());
    const text = screen.getAllByTestId("story-sentence").map((node) => node.textContent);
    expect(text).toContain(
      "Pas de profondeur d’eau ici : selon EMODnet, le point est à terre. [depth:emodnet]",
    );
    expect(text).toContain(
      "Climatologie du vent (Copernicus Marine) : vitesse la plus probable 17 kn ; direction la plus probable 80 deg. [climatology:wind-speed] [climatology:wind-direction]",
    );
  });
});
