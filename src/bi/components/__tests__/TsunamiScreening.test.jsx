import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import TsunamiScreening from "../TsunamiScreening";
import { tsunamiFetch } from "./tsunamiFetch";
import { parseNceiEventPage, rankBenchmarks } from "@/lib/ncei-tsunami";

const fixture = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const EMPTY_NCEI = JSON.stringify({ items: [], page: 1, totalPages: 1, totalItems: 0 });

const sanJuan = { id: "sju", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 };
const greatKills = { id: "gk", type: "port", name: "Great Kills", lat: 40.54, lon: -74.13 };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TsunamiScreening", () => {
  it("PR/USVI: objective rank 1, criteria, disclaimer, run-ups and a finite hindcast", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch()));
    const view = render(
      <TsunamiScreening place={sanJuan} lang="en" title="Tsunami hazard screening" />,
    );
    const expected = rankBenchmarks(
      parseNceiEventPage(JSON.parse(fixture("ncei-tsunamis-pr-usvi.json"))).items,
    )[0];
    await waitFor(() =>
      expect(view.getByTestId("tsunami-rank-1").getAttribute("data-event-id")).toBe(
        String(expected.id),
      ),
    );
    expect(view.getByTestId("tsunami-criteria").textContent).toBe(
      "Ranked automatically: validity 4 only, then observed run-up count, then magnitude, then max water height (NOAA NCEI/WDS).",
    );
    expect(view.getByTestId("tsunami-disclaimer").textContent).toContain("Not an official warning");
    expect(view.getByTestId("tsunami-disclaimer").textContent).toContain("https://www.tsunami.gov");
    await waitFor(() =>
      expect(view.getByTestId("place-section-tsunami").getAttribute("data-coverage")).toBe(
        "inside",
      ),
    );
    fireEvent.change(await view.findByTestId("tsunami-pick"), { target: { value: "ncei:1458" } });
    const runups = await view.findByTestId("tsunami-runups", {}, { timeout: 5000 });
    const items = JSON.parse(fixture("ncei-runups-1458.json")).items;
    expect(runups.getAttribute("data-count")).toBe(String(items.length));
    const card = await view.findByTestId("tsunami-hindcast", {}, { timeout: 10000 });
    expect(Number.isFinite(Number(card.getAttribute("data-eta0")))).toBe(true);
    expect(Number(card.getAttribute("data-eta0"))).toBeGreaterThan(0);
    expect(Number.isFinite(Number(card.getAttribute("data-travel")))).toBe(true);
    expect(view.getByTestId("tsunami-fault").textContent).toContain(
      "assumed plate-interface thrust (Slab2)",
    );
  }, 20000);

  it("shows the disclaimer in French", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch()));
    const view = render(<TsunamiScreening place={sanJuan} lang="fr" title="Criblage" />);
    expect(view.getByTestId("tsunami-disclaimer").textContent).toContain(
      "Pas une alerte officielle",
    );
    await waitFor(() => expect(view.getByTestId("tsunami-rank-1")).toBeTruthy());
  });

  it("New York: outside regional coverage and no model numbers", async () => {
    const f = vi.fn(tsunamiFetch({ nceiEvents: EMPTY_NCEI }));
    vi.stubGlobal("fetch", f);
    const view = render(<TsunamiScreening place={greatKills} lang="en" title="Tsunami" />);
    expect((await view.findByTestId("tsunami-outside")).textContent).toContain(
      "Outside the regional Slab2/ETOPO 2022 coverage",
    );
    await waitFor(() =>
      expect(view.getByTestId("tsunami-history").getAttribute("data-state")).not.toBe("loading"),
    );
    expect(view.queryByTestId("tsunami-hindcast")).toBeNull();
    expect(view.queryByTestId("tsunami-whatif")).toBeNull();
    expect(view.container.textContent).not.toContain("η0");
    expect(
      f.mock.calls.some(
        ([u]) => String(u).includes(".i16") || String(u).includes("usgs-quakes-hazard"),
      ),
    ).toBe(false);
  });

  it("empty NCEI record: no confirmed validity-4 state and no automatic hindcast", async () => {
    vi.stubGlobal("fetch", vi.fn(tsunamiFetch({ nceiEvents: EMPTY_NCEI })));
    const view = render(<TsunamiScreening place={sanJuan} lang="en" title="Tsunami" />);
    expect((await view.findByTestId("tsunami-no-confirmed")).textContent).toBe(
      "No confirmed (validity 4) tsunami in the NCEI/WDS record for this area.",
    );
    expect(view.queryByTestId("tsunami-hindcast-block")).toBeNull();
  });
});
