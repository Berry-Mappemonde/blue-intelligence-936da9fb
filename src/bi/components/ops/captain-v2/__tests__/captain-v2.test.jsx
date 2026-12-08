import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { AnchorSwing, FlushHazard, SwellPanel } from "../index";
import { captainV2FromSediment } from "@/lib/captain-v2-view";
import { speedRatio } from "@/lib/sediment-budget";
import {
  buildGauges,
  ndccCell,
  parseLocationNames,
  parseNdccLatest,
  parseOpenMeteoMarine,
  parseUsgsContinuous,
  readNdccFiles,
} from "@/lib/sediment-sources";

const read = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const json = (name) => JSON.parse(read(name));

afterEach(cleanup);

describe("captain v2 panels", () => {
  it("labels the swell panel and does not replace an MM wave height", () => {
    const report = readNdccFiles({
      txt: read("ndbc-44065-realtime2.txt"),
      spec: null,
      adcp: null,
      ocean: null,
    });
    const view = render(
      <SwellPanel
        lang="en"
        snapshot={{
          stationId: "44065",
          stationName: "New York Harbor Entrance - 15 NM SE of Breezy Point , NY",
          waveHeightM: report.latest.waveHeightM.value,
          waveHeightReason: report.latest.waveHeightM.reason,
          periodS: report.latest.dominantPeriodS.value,
          periodReason: report.latest.dominantPeriodS.reason,
          swellHeightM: null,
          swellHeightReason: "not-published",
          powerKwPerM: null,
          powerReason: "power-missing",
        }}
      />,
    );
    expect(view.getByTestId("not-for-navigation").textContent).toBe("Not for navigation");
    expect(view.queryByRole("link", { name: "Weather data by Open-Meteo.com" })).toBeNull();
    expect(view.getByTestId("demo-vessel-label").textContent).toContain(
      "Demo user input — Leopard 46",
    );
    expect(view.getByTestId("demo-vessel-label").textContent).toContain("Leopard 46");
    expect(view.queryByTestId("swell-wave-height")).toBeNull();
    expect(view.getByTestId("swell-latest-empty").textContent).toBe(
      "The buoy's latest report has no wave values.",
    );
    expect(view.container.textContent).not.toContain("0.8");
    expect(view.container.textContent).not.toContain("1.35");
  });

  it("keeps spectrum swell height null while showing WVHT in its own row", () => {
    const spec = parseNdccLatest(read("ndbc-41053-spec.txt"));
    const swell = ndccCell(spec, "SwH");
    const significant = ndccCell(spec, "WVHT");
    const steepness = ndccCell(spec, "STEEPNESS");
    const view = render(
      <SwellPanel
        lang="en"
        snapshot={{
          swellHeightM: swell.value,
          swellHeightReason: swell.reason,
          specWaveHeightM: significant.value,
          specWaveHeightReason: significant.reason,
          steepness: steepness.value,
          steepnessReason: steepness.reason,
          steepnessRaw: steepness.raw,
        }}
      />,
    );
    expect(view.queryByTestId("swell-height")).toBeNull();
    expect(view.getByTestId("swell-spectrum-missing").textContent).toBe(
      "Not reported in this row: Swell height · Swell period.",
    );
    expect(view.getByTestId("spec-wave-height").textContent).toBe("1.3 m");
    expect(view.getByTestId("swell-steepness").textContent).toBe("Very steep");
    expect(view.container.textContent).not.toContain("VERY_STEEP");
    expect(view.container.textContent).not.toContain("Not numeric");
  });

  it("does not class flush hazard until the user enters a threshold", () => {
    const parsed = parseUsgsContinuous(json("usgs-nyc-turbidity-latest.json"));
    const names = parseLocationNames(json("usgs-turbidity-location-names.json"));
    const bronx = buildGauges(parsed.observations, names, { lat: 40.544, lon: -74.133 }).find(
      (gauge) => gauge.siteId === "USGS-01302020",
    );
    const view = render(
      <FlushHazard
        lang="en"
        snapshot={{
          turbidity: bronx.turbidityValue,
          turbidityUnit: bronx.turbidity[0]?.rawUnit,
          turbidityReason: null,
          dischargeM3s: bronx.dischargeM3s,
          sscMgPerL: bronx.sscMgPerL,
          sscReason: bronx.fluxReason,
          proxy: bronx.proxy,
          proxyReason: bronx.proxyReason,
          fluxTPerDay: bronx.fluxTPerDay,
          fluxReason: bronx.fluxReason,
        }}
      />,
    );
    expect(view.container.textContent).not.toMatch(/\b(above|below|high|low)\b/i);
    expect(view.getByTestId("flush-ssc").textContent).not.toContain(String(bronx.turbidityValue));
    expect(view.getByTestId("flush-flux").textContent).toContain("No value");
    expect(view.getByTestId("not-for-navigation").textContent).toContain("Not for navigation");
    expect(view.queryByRole("link", { name: "Weather data by Open-Meteo.com" })).toBeNull();
    fireEvent.change(view.getByTestId("flush-threshold"), { target: { value: "0" } });
    expect(view.getByTestId("flush-comparison").textContent).toBe("Above the value you entered");
  });

  it("uses ADCP bin 1 for the swing ratio and treats rode as user input", () => {
    const report = readNdccFiles({
      txt: read("ndbc-41053-realtime2.txt"),
      spec: read("ndbc-41053-spec.txt"),
      adcp: read("ndbc-41053-adcp.txt"),
      ocean: read("ndbc-41053-ocean.txt"),
    });
    const marine = parseOpenMeteoMarine(json("open-meteo-marine-44065.json"));
    const view = render(
      <AnchorSwing
        lang="en"
        snapshot={{
          windMps: report.latest.windSpeedMps.value,
          windDirDeg: report.latest.windDirDeg.value,
          adcpMps: report.adcp.speedMps,
          adcpDirDeg: report.adcp.directionDeg.value,
          marineMps: marine.current.currentSpeedMps,
          marineDirDeg: marine.current.currentDirDeg.value,
          marineRaw: marine.current.currentSpeedRaw.value,
          marineUnit: marine.current.currentSpeedUnit,
        }}
      />,
    );
    const ratio = speedRatio(report.latest.windSpeedMps.value, report.adcp.speedMps);
    expect(view.getByTestId("anchor-ratio").textContent).toContain(
      new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(ratio),
    );
    expect(view.container.textContent).toContain("This ratio uses the ADCP bin-1 current.");
    expect(view.getByTestId("anchor-marine").textContent).toContain(
      new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(
        marine.current.currentSpeedMps,
      ),
    );
    expect(view.getByTestId("anchor-radius").textContent).toContain("No value");
    expect(view.container.textContent).toContain("ETOPO is not used");
    expect(
      view.getByRole("link", { name: "Weather data by Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(view.getByTestId("open-meteo-attribution-anchor").textContent).toContain("CC BY 4.0");
    expect(view.container.textContent).not.toContain("1.35");
    fireEvent.change(view.getByTestId("anchor-rode"), { target: { value: "25" } });
    expect(view.getByTestId("anchor-radius").textContent).toContain("25");
    view.unmount();
    const french = render(<AnchorSwing lang="fr" snapshot={null} />);
    expect(french.getByTestId("not-for-navigation").textContent).toBe(
      "Ne pas utiliser pour la navigation",
    );
    expect(
      french.getByRole("link", { name: "Données météo par Open-Meteo.com" }).getAttribute("href"),
    ).toBe("https://open-meteo.com/");
    expect(french.getByTestId("open-meteo-attribution-anchor").textContent).toContain("CC BY 4.0");
    expect(french.getByTestId("demo-vessel-label").textContent).toContain(
      "Entrée utilisateur de démo — Leopard 46",
    );
    expect(french.getByTestId("demo-vessel-label").textContent).toContain("Leopard 46");
  });
});

/** Relay-shaped ndbc block built from NDBC realtime2 text, as the sediment relay returns it. */
function swellFrom(txt, spec, station = { id: "41053", name: "San Juan, PR", distanceKm: 155.8 }) {
  const report = readNdccFiles({ txt, spec, adcp: null, ocean: null });
  return captainV2FromSediment({ ndbc: { ok: true, station, reason: null, ...report } }).swell;
}

const HEADER = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
`;

describe("swell panel when buoy rows are missing", () => {
  it("says once that an all-MM latest report has no wave values and shows the spectrum value with its time", () => {
    const snapshot = swellFrom(read("ndbc-41053-realtime2.txt"), read("ndbc-41053-spec.txt"));
    const view = render(<SwellPanel lang="en" snapshot={snapshot} embedded />);
    const text = view.container.textContent;
    expect(view.getByTestId("swell-station").textContent).toBe(
      "Buoy: San Juan, PR (41053) · 155.8 km away, the nearest buoy this app reads",
    );
    expect(view.getByTestId("swell-latest-empty").textContent).toBe(
      "The buoy's latest report (Fri 4 Dec, 02:00 UTC) has no wave values.",
    );
    expect(view.queryByTestId("swell-wave-height")).toBeNull();
    expect(view.queryByTestId("swell-period")).toBeNull();
    expect(view.queryByTestId("swell-power")).toBeNull();
    expect(view.getByTestId("swell-spectrum").textContent).toContain(
      "Spectrum file · Fri 4 Dec, 01:00 UTC",
    );
    expect(view.getByTestId("spec-wave-height").textContent).toBe("1.3 m");
    expect(view.getByTestId("swell-steepness").textContent).toBe("Very steep");
    // No per-row "No value", no raw tokens, and the older realtime 1.3 m is not pulled into the latest slot.
    expect(text).not.toContain("No value");
    expect(text).not.toMatch(/MM|VERY_STEEP|Not numeric|Te slot/);
    expect(view.getAllByText(/1\.3 m/)).toHaveLength(1);
    cleanup();
    const fr = render(<SwellPanel lang="fr" snapshot={snapshot} embedded />);
    expect(fr.getByTestId("swell-latest-empty").textContent).toBe(
      "Le dernier relevé de la bouée (ven. 4 déc., 02:00 UTC) ne contient aucune valeur de vagues.",
    );
    expect(fr.getByTestId("swell-steepness").textContent).toBe("Très cambrée");
    expect(fr.getByTestId("spec-wave-height").textContent).toBe("1,3 m");
    expect(fr.container.textContent).not.toMatch(/Aucune valeur ·|VERY_STEEP|Pas numérique/);
  });

  it("shows the values a partially missing row has and lists the rest on one line", () => {
    const txt = `${HEADER}2026 12 04 02 00  80 10.0 12.0   1.4    MM    MM  64 1017.8  28.9    MM    MM   MM +0.9    MM\n`;
    const snapshot = swellFrom(txt, null);
    const view = render(<SwellPanel lang="en" snapshot={snapshot} embedded />);
    expect(view.getByTestId("swell-latest").textContent).toContain(
      "Latest buoy report · Fri 4 Dec, 02:00 UTC",
    );
    expect(view.getByTestId("swell-wave-height").textContent).toBe("1.4 m");
    expect(view.queryByTestId("swell-period")).toBeNull();
    expect(view.getByTestId("swell-latest-missing").textContent).toBe(
      "Not reported in this row: Dominant period (used as Te for wave power).",
    );
    expect(view.queryByTestId("swell-power")).toBeNull();
    expect(view.getByTestId("swell-power-absent").textContent).toContain(
      "needs both the wave height and the period",
    );
    expect(view.getByTestId("swell-spectrum-empty").textContent).toBe(
      "No wave values from the spectrum file: Not published by this source.",
    );
    expect(view.container.textContent).not.toContain("No value");
    cleanup();
    const fr = render(<SwellPanel lang="fr" snapshot={snapshot} embedded />);
    expect(fr.getByTestId("swell-latest-missing").textContent).toBe(
      "Non transmis dans cette ligne : Période dominante (utilisée comme Te pour la puissance).",
    );
  });

  it("derives wave power only when the same row has both height and period", () => {
    const txt = `${HEADER}2026 12 04 02 00  80 10.0 12.0   1.0    10    MM  64 1017.8  28.9    MM    MM   MM +0.9    MM\n`;
    const view = render(<SwellPanel lang="en" snapshot={swellFrom(txt, null)} embedded />);
    expect(view.getByTestId("swell-power").textContent).toContain("kW/m");
    expect(view.queryByTestId("swell-latest-missing")).toBeNull();
  });

  it("collapses a card with no buoy into one line with the reason", () => {
    const snapshot = captainV2FromSediment({
      ndbc: {
        ok: true,
        station: null,
        reason: "no-station-within-range",
        latest: null,
        swell: null,
      },
    }).swell;
    const view = render(<SwellPanel lang="en" snapshot={snapshot} embedded />);
    expect(view.getByTestId("swell-unavailable").textContent).toBe(
      "No buoy reading: No allowlisted buoy inside the 250 km selection cap.",
    );
    expect(view.container.textContent).not.toContain("No value");
  });
});
