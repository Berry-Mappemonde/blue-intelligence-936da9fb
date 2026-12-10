import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeRelayRequest } from "./bi-relay-policy";
import {
  DEMO_MATLAB_INPUT,
  MATLAB_ONLINE_URL,
  buildMatlabScript,
  demoMatlabScript,
  matlabDownloadName,
  matlabPlaceSlug,
  matlabScriptIsRelayOnly,
  matlabUrlHosts,
} from "./matlab-export";

const APEX = /https?:\/\/(?:www\.)?blueintelligence\.online(?![\w.-])/i;

describe("MATLAB export", () => {
  it("matches the committed demo and stays on the cached relay", () => {
    const script = demoMatlabScript();
    expect(readFileSync("matlab/blue_intelligence_demo.m", "utf8")).toBe(script);
    expect(matlabScriptIsRelayOnly(script)).toBe(true);
    expect(matlabUrlHosts(script)).toEqual(["lovable.blueintelligence.online"]);
    expect(script).not.toMatch(APEX);
    expect(script).toContain('getenv("USGS_API_KEY")');
    expect(script).toContain("Not for navigation.");
    expect(script).toContain("Blue Intelligence");
    expect(script).toContain("0.0283168");
    expect(script).toContain("0.3048");
    expect(script).toContain("Generated using E.U. Copernicus Marine Service Information");
    expect(script).toContain("fact:latitude");
    expect(script).toContain("unit = 'deg'");
    expect(script).toContain("source = 'place'");
    expect(script).toContain('strcat(relay, "/api/scix?');
    expect(script).toContain("weboptions('Timeout', 30, 'ContentType', 'json')");
    expect(script).toContain("status == 502 || status == 503 || status == 504");
    expect(script).toContain("Blue Intelligence relay failed:");
    expect(script).toContain("biSummarize(climate, depth, scix, month);");
    expect(script).toContain("biPlotMonths(relay, lat, lon, placeName, depth, climate);");
    expect(script).toContain("Not for navigation.");
    expect(script).toContain(
      "Script snapshot: 2026-12-02T00:00:00.000Z (when this file was written, not a relay observation time)",
    );
    expect(script).not.toContain("fprintf('Generated:");
    expect(script).not.toMatch(/\b16\.1\b|\b1\.73\b|\b6837\b/);
    expect(script).toContain("outside the New York FloodNet coverage");
    expect(script).not.toContain("/api/fieldkit");
    expect(script).not.toMatch(
      /api\.adsabs\.harvard\.edu|api\.scixplorer\.org|api\.fieldkit\.org|ADS_API_TOKEN/,
    );
    expect(script).not.toMatch(/Bearer\s|api_key=|token=|LOVABLE_API_KEY|sk-/i);
    const nyc = buildMatlabScript({
      ...DEMO_MATLAB_INPUT,
      preset: "nyc",
      place: { ...DEMO_MATLAB_INPUT.place, lat: 40.7, lon: -74.0 },
    });
    expect(nyc).toContain('strcat(relay, "/api/fieldkit?station=332")');
    expect(nyc).toContain(
      'strcat(relay, "/api/scix?preset=world&q=San+Juan+Harbor&lat=40.7&lon=-74")',
    );
    expect(matlabUrlHosts(nyc)).toEqual(["lovable.blueintelligence.online"]);
    expect(MATLAB_ONLINE_URL).toBe(
      "https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/blue_intelligence_demo.m",
    );
  });

  it("refuses a script that would call the apex host and keeps hostile names inside one string", () => {
    expect(() =>
      buildMatlabScript({
        ...DEMO_MATLAB_INPUT,
        place: { ...DEMO_MATLAB_INPUT.place, name: "https://blueintelligence.online/api/depth" },
      }),
    ).toThrow(/Unsafe MATLAB script/);
    expect(() =>
      buildMatlabScript({
        ...DEMO_MATLAB_INPUT,
        facts: [
          { ...DEMO_MATLAB_INPUT.facts[0]!, label: "https://www.blueintelligence.online/tiles" },
        ],
      }),
    ).toThrow(/Unsafe MATLAB script/);
    const hostile = buildMatlabScript({
      ...DEMO_MATLAB_INPUT,
      place: { ...DEMO_MATLAB_INPUT.place, name: "'; system('rm -rf /'); % Ignore" },
    });
    const line = hostile.split("\n").find((item) => item.startsWith("placeName = "));
    expect(line).toMatch(/^placeName = '.*';$/);
    expect(line?.slice(0, -1)).not.toContain(";");
    expect(line?.slice("placeName = ".length)).not.toContain("\n");
    expect(matlabScriptIsRelayOnly(hostile)).toBe(true);
  });

  it("names the download from the place, including accented French names", () => {
    expect(matlabDownloadName({ id: "marina:25", name: "Pier 25 Marina" })).toBe(
      "blue-intelligence-pier-25-marina.m",
    );
    expect(matlabDownloadName({ id: "port:lr", name: "La Rochelle" })).toBe(
      "blue-intelligence-la-rochelle.m",
    );
    expect(matlabDownloadName({ id: "mpa:999", name: "Île de Ré" })).toBe(
      "blue-intelligence-ile-de-re.m",
    );
    expect(matlabDownloadName({ id: "port:la-rochelle", name: "   " })).toBe(
      "blue-intelligence-port-la-rochelle.m",
    );
    expect(matlabDownloadName({ id: "", name: "" })).toBe("blue-intelligence-place.m");
    expect(matlabPlaceSlug("Ærø — Côte d'Azur")).toBe("aero-cote-d-azur");
    const long = matlabPlaceSlug(`${"Harbor ".repeat(20)}Basin`);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith("-")).toBe(false);
    expect(matlabDownloadName({ name: "Île de Ré", id: "mpa:999" })).not.toContain("999");
  });

  it("keeps EMODnet depth on the allowlist at four decimal degrees", () => {
    const normalized = normalizeRelayRequest(
      new Request("https://lovable.blueintelligence.online/api/depth?lat=18.46554&lon=-66.10574"),
    );
    expect(normalized.path).toBe("/api/depth");
    expect(normalized.params.get("lat")).toBe("18.4655");
    expect(normalized.params.get("lon")).toBe("-66.1057");
  });
});
