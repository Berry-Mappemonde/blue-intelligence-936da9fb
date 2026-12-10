import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { OfficialBulletins, DartBuoys, Neamthm18 } from "../TsunamiLive";
import TsunamiScreening from "../TsunamiScreening";
import { tsunamiFetch, LIVE_NOW } from "./tsunamiFetch";
import { nearestDart, parseActiveStations } from "@/lib/tsunami-live";
import { haversineKm } from "@/lib/tsunami-physics";

const fixture = (n) => readFileSync(`src/lib/fixtures/${n}`, "utf8");
const sanJuan = { id: "sju", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 };
const marseille = { id: "mrs", type: "port", name: "Marseille", lat: 43.2965, lon: 5.3698 };
const stub = (opts) => vi.stubGlobal("fetch", vi.fn(tsunamiFetch(opts)));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Official bulletins block", () => {
  it("quiet state lists no active bulletin and each centre's latest information statement verbatim", async () => {
    stub();
    const v = render(<OfficialBulletins lang="en" />);
    const quiet = await v.findByTestId("tsunami-official-quiet");
    expect(quiet.textContent).toMatch(
      /^No active official tsunami bulletins \(NTWC, PTWC, NWS\) — checked 2026-12-03T23:10:00Z UTC$/,
    );
    const ntwc = v.getByTestId("tsunami-centre-NTWC").textContent;
    expect(ntwc).toContain("Latest information statement (no threat implied)");
    expect(ntwc).toContain("110 miles NW of San Diego, California");
    expect(ntwc).toContain("Tsunami Information");
    expect(v.getByTestId("tsunami-centre-PTWC").textContent).toContain("CHIAPAS  MEXICO");
    expect(v.getAllByText("Read the official bulletin").length).toBeGreaterThan(0);
  });
  it("renders a real historical NWS warning (fed as active) with event, area and sent verbatim", async () => {
    const raw = JSON.parse(fixture("nws-alerts-tsunami-warning-2026-11-29.json"));
    stub({ nws: JSON.stringify(raw) });
    const v = render(<OfficialBulletins lang="en" />);
    await waitFor(() =>
      expect(v.getByTestId("tsunami-official").getAttribute("data-state")).toBe("active"),
    );
    const first = v.getAllByTestId("tsunami-nws-alert")[0].textContent,
      p = raw.features[0].properties;
    expect(first).toContain(p.event);
    expect(first).toContain(p.areaDesc);
    expect(first).toContain(p.sent);
    expect(first).toContain(p.headline);
    expect(v.getAllByTestId("tsunami-nws-alert")).toHaveLength(raw.features.length);
  });
  it("an NTWC outage is shown per source; PTWC stays visible", async () => {
    stub({ failNtwc: true });
    const v = render(<OfficialBulletins lang="en" />);
    expect((await v.findByTestId("tsunami-down-NTWC")).textContent).toBe(
      "NTWC unavailable — check https://www.tsunami.gov directly",
    );
    expect(v.getByTestId("tsunami-centre-PTWC")).toBeTruthy();
  });
});

describe("DART block", () => {
  const near = nearestDart(
    parseActiveStations(fixture("ndbc-activestations-dart.xml")),
    sanJuan.lat,
    sanJuan.lon,
    3,
  );
  it("nearest stations by computed distance with standard, event and 404 states", async () => {
    const eventFile = fixture("ndbc-42407.dart").replace(
      /^(\d{4} \d\d \d\d \d\d \d\d \d\d) 1 /m,
      "$1 2 ",
    ); // test construct: newest record switched to T=2
    stub({ dart: { [near[0].id]: fixture("ndbc-41421.dart"), [near[1].id]: eventFile } });
    const v = render(<DartBuoys place={sanJuan} lang="en" />);
    await waitFor(() =>
      expect(v.getByTestId("tsunami-dart").getAttribute("data-state")).toBe("ok"),
    );
    expect(v.getByTestId(`dart-${near[0].id}`).getAttribute("data-mode")).toBe("standard");
    expect(v.getByTestId(`dart-${near[0].id}`).textContent).toContain(
      `${Math.round(haversineKm(sanJuan.lat, sanJuan.lon, near[0].lat, near[0].lon))} km`,
    );
    expect(v.getByTestId(`dart-${near[1].id}`).getAttribute("data-mode")).toBe("event");
    expect(v.getByTestId(`dart-${near[1].id}`).textContent).toContain(
      "event mode = the buoy detected a pressure anomaly",
    );
    expect(v.getByTestId(`dart-${near[2].id}`).getAttribute("data-status")).toBe(
      "no-realtime-file",
    );
    expect(v.getByTestId("tsunami-dart").textContent).toContain(
      "this is not a coastal wave height",
    );
  });
  it("flags stale data older than 12 h", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(LIVE_NOW);
    const file = fixture("ndbc-41421.dart"),
      latest = file.split("\n").find((l) => l && !l.startsWith("#"));
    const old = file
      .split("\n")
      .filter((l) => l.startsWith("#") || (l && l !== latest))
      .join("\n")
      .replace(/^2026 12 0[23]/gm, "2026 11 20"); // test construct: records shifted 2 weeks back
    stub({ dart: { [near[0].id]: old } });
    const v = render(<DartBuoys place={sanJuan} lang="en" />);
    await waitFor(() =>
      expect(v.getByTestId(`dart-${near[0].id}`).getAttribute("data-stale")).toBe("yes"),
    );
  });
});

describe("NEAMTHM18 block", () => {
  it("Marseille table equals the nearest POI fixture values", async () => {
    const raw = JSON.parse(fixture("neamthm18-marseille.json"));
    stub({ neam: JSON.stringify(raw) });
    const v = render(<Neamthm18 place={marseille} lang="en" />);
    await waitFor(() =>
      expect(v.getByTestId("tsunami-neam").getAttribute("data-state")).toBe("ok"),
    );
    const best = raw.features
      .map((f) => f.properties)
      .sort(
        (a, b) =>
          haversineKm(marseille.lat, marseille.lon, a.lat, a.lon) -
          haversineKm(marseille.lat, marseille.lon, b.lat, b.lon),
      )[0];
    for (const [arp, key] of [
      [475, "p1e_01avg"],
      [975, "p5e_02avg"],
      [2475, "p2e_02avg"],
      [4975, "p1e_02avg"],
      [9975, "p5e_03avg"],
      [24975, "p2e_03avg"],
      [49975, "p1e_03avg"],
    ]) {
      expect(v.getByTestId(`neam-mean-${arp}`).textContent).toBe(
        best[key] === -9.9 ? "not reported (−9.9)" : `${best[key]} m`,
      );
    }
    // Low-hazard POI: the rare-PoE rows must surface real values instead of an all-empty table.
    expect(best.p1e_03avg).not.toBe(-9.9);
    expect(v.getByTestId("tsunami-neam").textContent).toContain(
      "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0",
    );
    expect(v.getByTestId("tsunami-neam").textContent).toContain("Not comparable one-to-one");
  });
  it("San Juan says it is outside NEAMTHM18; Marseille replaces the outside-coverage text", async () => {
    stub();
    const sj = render(<TsunamiScreening place={sanJuan} lang="en" title="T" />);
    await waitFor(() =>
      expect(sj.getByTestId("place-section-tsunami").getAttribute("data-coverage")).toBe("inside"),
    );
    expect(sj.getByTestId("tsunami-neam").getAttribute("data-state")).toBe("outside");
    expect(sj.getByTestId("tsunami-neam").textContent).toContain(
      "This place is outside that coverage.",
    );
    expect(sj.queryByTestId("neam-table")).toBeNull();
    cleanup();
    stub({ neam: fixture("neamthm18-marseille.json") });
    const m = render(<TsunamiScreening place={marseille} lang="en" title="T" />);
    expect(await m.findByTestId("tsunami-neam")).toBeTruthy();
    expect(m.queryByTestId("tsunami-outside")).toBeNull();
  });
});
