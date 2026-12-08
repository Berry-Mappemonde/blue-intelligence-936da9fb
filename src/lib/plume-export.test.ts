import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matlabUrlHosts } from "./matlab-export";
import { PLUME_RESPONSE_MATLAB } from "./plume-matlab";
import { buildPlumeMatlabScript, plumeCsv } from "./plume-export";
import type { PlumeSample } from "./plume-response";
import { SITE_ORIGIN } from "./site-config";

const sample = (
  time: string,
  value: number | null,
  reason: string | null,
  text: string | null,
): PlumeSample => ({
  time,
  value,
  text,
  unit: value == null ? null : "mg m^-3",
  rawText: text,
  rawUnit: value == null ? null : "mg m^-3",
  reason,
});

describe("plume export", () => {
  it("keeps matlab/plume_response.m byte-identical to the shipped script", () => {
    expect(PLUME_RESPONSE_MATLAB).toBe(readFileSync("matlab/plume_response.m", "utf8"));
  });

  it("writes empty cells for sentinels and a relay-only MATLAB header", () => {
    const csv = plumeCsv([
      sample("2026-11-18T12:00:00Z", 0.6205483, null, "0.6205483"),
      sample("2026-11-17T12:00:00Z", null, "sentinel_nan", null),
    ]);
    expect(csv.split("\n")[0]).toBe("time_utc,value,unit,reason");
    expect(csv).toContain("2026-11-18T12:00:00Z,0.6205483,mg m^-3,");
    expect(csv).toContain("2026-11-17T12:00:00Z,,,sentinel_nan");
    expect(csv).not.toContain("2026-11-17T12:00:00Z,0");
    const script = buildPlumeMatlabScript({
      placeName: "San Juan Harbor",
      lat: 18.4655,
      lon: -66.1057,
      generatedAt: "2026-12-04T03:00:00.000Z",
    });
    expect(script).toContain(PLUME_RESPONSE_MATLAB);
    expect(script).toContain("Not for navigation.");
    expect(script).toContain("Ne pas utiliser pour la navigation.");
    expect(script).toContain("conditions favourable to HAB");
    expect(script).toContain("1.959963984540054");
    expect(script).toContain(`${SITE_ORIGIN}/api/coastwatch-chl`);
    expect(script).not.toMatch(/api_key|USGS_API_KEY|LOVABLE_API_KEY|getenv\(/);
    expect(script).not.toContain("https://coastwatch.pfeg.noaa.gov");
    expect(script).not.toContain("https://pacioos.org");
    expect(matlabUrlHosts(script)).toEqual(["lovable.blueintelligence.online"]);
  });
});
