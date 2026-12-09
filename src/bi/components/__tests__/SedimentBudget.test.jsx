import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import SedimentBudget from "../SedimentBudget";
import { createMemoryRelayStore } from "@/lib/relay-store";
import { createSedimentRelay } from "@/lib/sediment-relay.server";
import { runSedimentBalance, waveEnergyFluxKwPerM } from "@/lib/sediment-budget";
import { sedimentCopy, sedimentStrings } from "../../i18n/landfall/sediment";
import { captainV2Strings } from "../../i18n/ops/captain-v2";
import { startSedimentBalance } from "../../sedimentBalance";
import { csvHasMeasurements } from "@/lib/place-csv-bundle";
import { clearPlaceModuleCsvs, placeCsvScope, readPlaceModuleCsvs } from "@/lib/place-module-csv";

const read = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");

function recordedFetch() {
  return async (input) => {
    const url = String(input);
    if (url.includes("marine-api"))
      return new Response(read("open-meteo-marine-44065.json"), {
        headers: { "content-type": "application/json" },
      });
    if (url.includes("latest-continuous"))
      return new Response(read("usgs-nyc-turbidity-latest.json"), {
        headers: { "content-type": "application/json" },
      });
    if (url.includes("monitoring-locations"))
      return new Response(read("usgs-turbidity-location-names.json"), {
        headers: { "content-type": "application/json" },
      });
    if (url.endsWith("44065.txt"))
      return new Response(read("ndbc-44065-realtime2.txt"), {
        headers: { "content-type": "text/plain" },
      });
    return new Response("missing", { status: 404 });
  };
}

class ImmediateWorker {
  postMessage(data) {
    this.onmessage?.({ data: { ok: true, result: runSedimentBalance(data) } });
  }
  terminate() {}
}

afterEach(() => {
  cleanup();
  clearPlaceModuleCsvs();
  vi.unstubAllGlobals();
});

describe("sediment budget panel", () => {
  it("shows recorded NYC values, leaves MM empty, and labels the formula check", async () => {
    const relay = createSedimentRelay(createMemoryRelayStore(), recordedFetch(), () =>
      Date.parse("2026-12-04T03:00:00Z"),
    );
    vi.stubGlobal("Worker", ImmediateWorker);
    vi.stubGlobal("fetch", (url) => relay(new Request(`https://app.test${url}`)));
    const view = render(
      <SedimentBudget place={{ lat: 40.544, lon: -74.133 }} preset="nyc" lang="en" />,
    );
    const marine = JSON.parse(read("open-meteo-marine-44065.json"));
    const power = waveEnergyFluxKwPerM(marine.current.wave_height, marine.current.wave_period);
    const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(power);
    await waitFor(() => expect(view.getByTestId("marine-power").textContent).toContain(formatted));
    expect(view.getByTestId("ndbc-wave-height").textContent).toContain("No value");
    expect(view.getByTestId("ndbc-wave-height").textContent).not.toContain("0.8");
    expect(view.getByTestId("formula-check").textContent).toContain("4.906051");
    expect(view.getByTestId("not-for-navigation").textContent).toBe("Not for navigation");
    expect(
      view.getByRole("link", { name: "Weather data by Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(view.getByTestId("open-meteo-attribution-sediment").textContent).toContain("CC BY 4.0");
    expect(view.getByTestId("etopo-limitation").textContent).toContain("ETOPO 2022 is not sampled");
    expect(view.getByTestId("ssc-USGS-01302020").textContent).not.toContain("2.1");
    expect(view.getByTestId("proxy-USGS-01302020").textContent).not.toContain("No value");
    expect(view.getByTestId("flux-USGS-01302020").textContent).toContain("No value");
    expect(view.getByTestId("sediment-gauges").getAttribute("data-partial")).toBe("false");
    expect(view.getByTestId("shoreline-change").textContent).toContain(
      sedimentCopy("en").reasons["not-measured"],
    );
    expect(view.container.textContent).not.toContain("1.35");
    expect(view.getByTestId("m8-csv-download").textContent).toBe("Download M8 CSV");
    const stored = readPlaceModuleCsvs(placeCsvScope({ lat: 40.544, lon: -74.133 })).m8;
    expect(csvHasMeasurements(stored)).toBe(true);
    expect(stored).toContain("USGS-01302020");
  });

  it("renders the French navigation warning", async () => {
    const relay = createSedimentRelay(createMemoryRelayStore(), recordedFetch(), () =>
      Date.parse("2026-12-04T03:00:00Z"),
    );
    vi.stubGlobal("Worker", ImmediateWorker);
    vi.stubGlobal("fetch", (url) => relay(new Request(`https://app.test${url}`)));
    const view = render(
      <SedimentBudget place={{ lat: 40.544, lon: -74.133 }} preset="nyc" lang="fr" />,
    );
    await waitFor(() =>
      expect(view.getByTestId("sediment-budget").getAttribute("data-state")).toBe("ok"),
    );
    expect(view.getByTestId("not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(
      view.getByRole("link", { name: "Données météo par Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(view.getByTestId("open-meteo-attribution-sediment").textContent).toContain("CC BY 4.0");
    expect(view.getByTestId("formula-check").textContent).toContain("4,906051");
    expect(view.getByTestId("ndbc-wave-height").textContent).not.toContain("0.8");
    expect(view.getByTestId("m8-csv-download").textContent).toBe("Télécharger le CSV M8");
  });

  it("shows a message in the M8 block when nothing was computed", async () => {
    vi.stubGlobal("Worker", ImmediateWorker);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ndbc: { ok: false, reason: "no-station-within-range" },
              marine: { ok: false, code: "not-measured" },
              usgs: { ok: true, gauges: [], partial: false },
            }),
            { headers: { "content-type": "application/json" } },
          ),
      ),
    );
    const place = { lat: 18.425766, lon: -64.6230914 };
    const view = render(<SedimentBudget place={place} preset="world" lang="en" />);
    expect((await view.findByTestId("m8-csv-empty")).textContent).toBe(
      "Nothing was computed for this place.",
    );
    expect(view.queryByTestId("m8-csv-download")).toBeNull();
    expect(view.queryByTestId("download-place-csv")).toBeNull();
    expect(view.getByTestId("download-csv")).toBeTruthy();
    expect(readPlaceModuleCsvs(placeCsvScope(place)).m8).toBeUndefined();
    expect(view.getByTestId("not-for-navigation").textContent).toBe("Not for navigation");
  });

  it("keeps both languages complete and falls back when Worker is missing", async () => {
    const leaves = (value, prefix = "") => {
      if (!value || typeof value !== "object") return [prefix];
      return Object.keys(value).flatMap((key) =>
        leaves(value[key], prefix ? `${prefix}.${key}` : key),
      );
    };
    expect(leaves(sedimentStrings.en).sort()).toEqual(leaves(sedimentStrings.fr).sort());
    expect(leaves(captainV2Strings.en).sort()).toEqual(leaves(captainV2Strings.fr).sort());
    for (const tree of [
      sedimentStrings.en,
      sedimentStrings.fr,
      captainV2Strings.en,
      captainV2Strings.fr,
    ]) {
      for (const key of leaves(tree)) {
        const value = key.split(".").reduce((node, part) => node[part], tree);
        expect(typeof value === "string" && value.trim().length > 0).toBe(true);
      }
    }
    const previous = globalThis.Worker;
    delete globalThis.Worker;
    try {
      const cancelled = startSedimentBalance({
        hours: [],
        ndbc: null,
        marineCurrent: { hsM: 1, periodS: 10 },
        sites: [],
        cerc: null,
      });
      cancelled.cancel();
      await expect(cancelled.promise).rejects.toThrow("CANCELLED");
      const job = startSedimentBalance({
        hours: [
          { time: "t", hsM: 1, periodS: 10 },
          { time: "u", hsM: null, periodS: 10 },
        ],
        ndbc: null,
        marineCurrent: { hsM: 1, periodS: 10 },
        sites: [],
        cerc: null,
      });
      const result = await job.promise;
      expect(result.marinePowerKwPerM.toFixed(6)).toBe("4.906051");
      expect(result.hourlyPowerKwPerM[1]).toBeNull();
    } finally {
      if (previous) globalThis.Worker = previous;
    }
  });
});
