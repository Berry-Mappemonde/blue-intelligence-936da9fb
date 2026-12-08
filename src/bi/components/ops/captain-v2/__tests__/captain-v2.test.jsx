import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { AnchorSwing, FlushHazard, SwellPanel } from "../index";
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
    expect(view.getByTestId("swell-wave-height").textContent).not.toContain("0.8");
    expect(view.getByTestId("swell-wave-height").textContent).toContain("No value");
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
    expect(view.getByTestId("swell-height").textContent).not.toContain("1.3");
    expect(view.getByTestId("spec-wave-height").textContent).toContain("1.3");
    expect(view.getByTestId("steepness-raw").textContent).toBe("VERY_STEEP");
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
