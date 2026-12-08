import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import CoastalHypoxia from "../CoastalHypoxia";
import NotForNavigationBanner from "../NotForNavigationBanner";
import { createHypoxiaRelay } from "@/lib/hypoxia-relay.server";
import { createMemoryRelayStore } from "@/lib/relay-store";
import { bensonKrauseOxygenMgL } from "@/lib/hypoxia-physics";
import { hypoxiaText } from "../../i18n/landfall/hypoxia";

const read = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const place = { lat: 18.465, lon: -66.105, id: "pr-test", type: "port", name: "San Juan" };

function useRecordedRelay() {
  const fetcher = async (url) => {
    const target = String(url);
    if (target.includes("/nwis/site/")) return new Response(read("hypoxia-nwis-sites-pr.rdb"));
    if (target.includes("/nwis/iv/")) return new Response(read("hypoxia-nwis-iv-pr.json"));
    return new Response(read("hypoxia-ndbc-latest-obs.txt"));
  };
  const relay = createHypoxiaRelay(createMemoryRelayStore(), fetcher, () =>
    Date.parse("2026-12-04T03:00:00.000Z"),
  );
  vi.stubGlobal("fetch", (url, init) => relay(new Request(`https://app.test${url}`, init)));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("coastal hypoxia panel", () => {
  it("shows sensor hypoxia risk from the recorded Puerto Rico series", async () => {
    useRecordedRelay();
    const view = render(<CoastalHypoxia place={place} lang="en" />);
    await waitFor(() =>
      expect(view.getByTestId("hypoxia-risk").dataset.risk).toBe("hypoxia-risk-at-sensor"),
    );
    expect(view.getByTestId("hypoxia-risk").textContent).toContain("Hypoxia risk at the sensor");
    expect(view.getByTestId("hypoxia-latest-USGS-50048580-00300").dataset.value).toBe("0.3");
    expect(view.getByTestId("hypoxia-post-flood").textContent).toContain("Not available yet");
    expect(view.getByTestId("hypoxia-limitation").textContent).toMatch(
      /does not declare a dead zone/i,
    );
    expect(view.getByTestId("place-section-hypoxia").textContent).not.toMatch(
      /dead zone detected/i,
    );
    expect(view.getByTestId("hypoxia-risk").textContent).not.toMatch(/dead zone/i);
    expect(view.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
    expect(view.getByTestId("hypoxia-ndbc-SJNP4").dataset.value).toBe("29.3");
    const missing = view.queryByTestId("hypoxia-ndbc-41053");
    if (missing) {
      expect(missing.dataset.value).toBe("");
      expect(missing.textContent).toContain("Missing (MM)");
    }
    fireEvent.click(view.getByTestId("hypoxia-salinity"));
    await waitFor(() =>
      expect(view.getAllByTestId("hypoxia-saturation").length).toBeGreaterThan(0),
    );
    const saturation = view.getAllByTestId("hypoxia-saturation")[0];
    const temperature = Number(saturation.dataset.temperature);
    const solved = bensonKrauseOxygenMgL(temperature, 0, 1);
    expect(Number(saturation.dataset.saturation)).toBeCloseTo(solved.mgL, 6);
    expect(saturation.dataset.kind).toBe("derived");
    expect(view.getByTestId("hypoxia-salinity")).toBeChecked();
    expect(view.getByTestId("place-section-hypoxia").textContent).toContain("User input");
  });

  it("uses the French copy and the navigation banner", async () => {
    useRecordedRelay();
    const view = render(<CoastalHypoxia place={place} lang="fr" />);
    await waitFor(() =>
      expect(view.getByTestId("hypoxia-risk").textContent).toContain(hypoxiaText("fr").riskHypoxia),
    );
    expect(view.getByTestId("hypoxia-post-flood").textContent).toContain("Pas encore disponible");
    expect(view.getByTestId("ops-not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(view.getByTestId("hypoxia-limitation").textContent).toMatch(
      /ne déclare pas de zone morte/,
    );
  });

  it("prints the captain banner in both languages", () => {
    const english = render(<NotForNavigationBanner lang="en" />);
    expect(english.getByTestId("ops-not-for-navigation").textContent).toBe("Not for navigation");
    cleanup();
    const french = render(<NotForNavigationBanner lang="fr" />);
    expect(french.getByTestId("ops-not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
  });
});
