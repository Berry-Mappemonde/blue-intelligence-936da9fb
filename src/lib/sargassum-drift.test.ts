import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scienceModuleById } from "@/bi/registry/scienceModules";
import { sargassumCopy, sargassumStrings } from "@/bi/i18n/landfall/sargassum";
import { SARGASSUM_DRIFT_MATLAB } from "./sargassum-matlab";
import {
  AFAI_THRESHOLD_WANG_HU_2016,
  afaiCsv,
  afaiGriddapUrl,
  afaiWindow,
  parseAfaiGrid,
  parseObservation,
  seedParticles,
} from "./sargassum-afai";
import {
  directionToComponents,
  forcingGrid,
  openMeteoForecastUrl,
  openMeteoMarineUrl,
  parseOpenMeteoVectors,
  toMetersPerSecond,
  type ForcingField,
} from "./sargassum-forcing";
import {
  advectConstantMs,
  composeDrift,
  metersPerDegree,
  particlesCsv,
  rk2Step,
  runDrift,
  type Vec2,
} from "./sargassum-drift";

const read = (name: string) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));

function hourlyTimes(count: number): string[] {
  const origin = Date.parse("2026-12-04T00:00:00.000Z");
  return Array.from({ length: count }, (_, index) =>
    new Date(origin + index * 3_600_000).toISOString(),
  );
}

function constantField(
  lats: number[],
  lons: number[],
  east: number,
  north: number,
  hours: number,
): ForcingField {
  const times = hourlyTimes(hours);
  return {
    times,
    speedUnit: "m/s",
    directionSense: "to",
    missingSamples: 0,
    nodes: lats.flatMap((lat) =>
      lons.map((lon) => ({
        lat,
        lon,
        eastMs: times.map(() => east),
        northMs: times.map(() => north),
      })),
    ),
  };
}

describe("sargassum sentinels and AFAI fixtures", () => {
  it("turns null, NaN, MM, empty and -999 into null with a reason", () => {
    const tokens = read("sargassum-sentinel-tokens.json").tokens as unknown[];
    for (const token of tokens) {
      const parsed = parseObservation(token);
      expect(parsed.value).toBeNull();
      expect(parsed.reason).toBeTruthy();
    }
    expect(parseObservation(null).reason).toBe("missing");
    expect(parseObservation("").reason).toBe("empty");
    expect(parseObservation("MM").reason).toBe("sentinel_mm");
    expect(parseObservation("NaN").reason).toBe("non_finite");
    expect(parseObservation(-999).reason).toBe("sentinel_fill");
    expect(parseObservation(-9999).reason).toBe("sentinel_fill");
    expect(parseObservation(0.001243)).toEqual({ value: 0.001243, reason: null });
  });

  it("keeps the recorded cloudy AFAI pixel null and does not seed it", () => {
    const grid = parseAfaiGrid(read("sargassum-afai-7d-mixed.json"));
    expect(grid.time).toBe("2026-12-03T12:00:00Z");
    const hole = grid.pixels.find(
      (pixel) => pixel.lat === 14.941966048164232 && pixel.lon === -51.95,
    );
    expect(hole?.afai).toBeNull();
    expect(hole?.reason).toBe("missing");
    const finite = grid.pixels
      .filter((pixel) => pixel.afai != null)
      .map((pixel) => pixel.afai as number);
    const mean = finite.reduce((sum, value) => sum + value, 0) / finite.length;
    expect(hole?.afai).not.toBe(mean);
    expect(
      grid.pixels.filter((pixel) => pixel.lat === hole?.lat && pixel.lon === hole?.lon),
    ).toHaveLength(1);
    const seeded = seedParticles(grid.pixels, AFAI_THRESHOLD_WANG_HU_2016);
    expect(seeded.qualifying).toBe(0);
    expect(seeded.particles).toEqual([]);
    const line = afaiCsv(grid.pixels)
      .split("\n")
      .find((row) => row.includes("14.941966048164232") && row.includes("-51.95"));
    expect(line).toContain(",NaN,missing");
    expect(line).not.toContain(String(mean));
  });

  it("seeds the two recorded pixels above the Wang & Hu 2016 threshold and no others", () => {
    expect(AFAI_THRESHOLD_WANG_HU_2016).toBe(1.79e-4);
    const grid = parseAfaiGrid(read("sargassum-afai-7d-high.json"));
    const raw = read("sargassum-afai-7d-high.json").table.rows as [
      string,
      number,
      number,
      number,
    ][];
    const expected = raw.filter((row) => row[3] > AFAI_THRESHOLD_WANG_HU_2016);
    expect(expected).toHaveLength(2);
    const seeded = seedParticles(grid.pixels, AFAI_THRESHOLD_WANG_HU_2016);
    expect(seeded.qualifying).toBe(2);
    expect(seeded.truncated).toBe(false);
    expect(seeded.particles.map((particle) => particle.afai).sort((a, b) => a - b)).toEqual([
      0.000528, 0.001243,
    ]);
    const below = grid.pixels.filter(
      (pixel) => pixel.afai != null && pixel.afai <= AFAI_THRESHOLD_WANG_HU_2016,
    );
    expect(below.length).toBeGreaterThan(0);
    expect(
      seeded.particles.some((particle) =>
        below.some((pixel) => pixel.lat === particle.lat && pixel.lon === particle.lon),
      ),
    ).toBe(false);
  });
});

describe("sargassum RK2", () => {
  it("gives exact displacement u*t for a uniform current with no wind", () => {
    const u = 0.25;
    const v = -0.125;
    const dt = 3600;
    const steps = 72;
    let pos: Vec2 = { x: 0, y: 0 };
    for (let step = 0; step < steps; step += 1) {
      const next = rk2Step(pos, step * dt, dt, () => ({ x: u, y: v }));
      expect(next).not.toBeNull();
      pos = next as Vec2;
    }
    expect(pos.x).toBe(u * steps * dt);
    expect(pos.y).toBe(v * steps * dt);

    const lat0 = 18;
    const lon0 = -66;
    const east = 0.25;
    const end = advectConstantMs({
      lat: lat0,
      lon: lon0,
      eastMs: east,
      northMs: 0,
      windEastMs: 9,
      windNorthMs: 9,
      alpha: 0,
      steps,
      dtSeconds: dt,
    });
    const expectedLon = lon0 + (east * steps * dt) / metersPerDegree(lat0).lon;
    expect(end.lat).toBeCloseTo(lat0, 10);
    expect(Math.abs(end.lon - expectedLon)).toBeLessThan(1e-9);
    expect(composeDrift({ x: east, y: 0 }, { x: 9, y: 9 }, 0)).toEqual({ x: east, y: 0 });
  });

  it("adds labelled windage as alpha * U10 and stays exact for a uniform field", () => {
    const current = { x: 0.25, y: -0.125 };
    const wind = { x: 1, y: -0.5 };
    const alpha = 0.25;
    const drift = composeDrift(current, wind, alpha);
    expect(drift).toEqual({ x: 0.5, y: -0.25 });
    expect(composeDrift(current, null, alpha)).toBeNull();
    const dt = 3600;
    const steps = 72;
    let pos: Vec2 = { x: 0, y: 0 };
    for (let step = 0; step < steps; step += 1) {
      const next = rk2Step(pos, step * dt, dt, () => drift);
      pos = next as Vec2;
    }
    expect(pos.x).toBe(0.5 * steps * dt);
    expect(pos.y).toBe(-0.25 * steps * dt);
  });

  it("matches the grid integrator to the uniform-current displacement", () => {
    const lat0 = 18;
    const lon0 = -66;
    const east = 0.05;
    const field = constantField([17.7, 18, 18.3], [-66.4, -66, -65.6], east, 0, 169);
    const result = runDrift({
      particles: [{ id: "p0", lat: lat0, lon: lon0 }],
      currents: field,
      wind: null,
      alpha: 0,
      targets: [],
    });
    const analytic = advectConstantMs({
      lat: lat0,
      lon: lon0,
      eastMs: east,
      northMs: 0,
      windEastMs: 0,
      windNorthMs: 0,
      alpha: 0,
      steps: 168,
      dtSeconds: 3600,
    });
    const end = result.tracks[0]?.points.find((point) => point.hour === 168);
    expect(end?.lat).toBeCloseTo(analytic.lat, 8);
    expect(end?.lon).toBeCloseTo(analytic.lon, 8);
    expect(result.risks.every((risk) => risk.fraction === 0)).toBe(true);
    expect(result.seeded).toBe(1);
  });

  it("advances into later forecast hours instead of staying on the first sample", () => {
    const times = hourlyTimes(169);
    const field: ForcingField = {
      times,
      speedUnit: "m/s",
      directionSense: "to",
      missingSamples: 0,
      nodes: [17.7, 18, 18.3].flatMap((lat) =>
        [-66.4, -66, -65.6].map((lon) => ({
          lat,
          lon,
          eastMs: times.map((_, index) => (index === 0 ? 0 : 0.02)),
          northMs: times.map(() => 0),
        })),
      ),
    };
    const result = runDrift({
      particles: [{ id: "p0", lat: 18, lon: -66 }],
      currents: field,
      wind: null,
      alpha: 0,
      targets: [],
    });
    const end = result.tracks[0]?.points.find((point) => point.hour === 168);
    expect(end?.lon).toBeGreaterThan(-66);
    expect(end?.status).not.toBe("unresolved");
  });

  it("does not report a fraction when nothing was seeded", () => {
    const field = constantField([18], [-66], 0.1, 0, 2);
    const result = runDrift({ particles: [], currents: field, wind: null, alpha: 0, targets: [] });
    expect(result.risks.map((risk) => risk.fraction)).toEqual([null, null, null]);
    expect(result.risks.every((risk) => risk.reason === "no_particles")).toBe(true);
  });
});

describe("Open-Meteo forcing fixtures", () => {
  it("converts the recorded marine current at 270° into a westward vector in m/s", () => {
    expect(toMetersPerSecond(3.6, "km/h").ms).toBe(1);
    expect(toMetersPerSecond(1, "m/s")).toEqual({ ms: 1, reason: null });
    expect(toMetersPerSecond(1, "furlongs").ms).toBeNull();
    const north = directionToComponents(2, 0, "to");
    expect(north.x).toBe(0);
    expect(north.y).toBe(2);
    const fromEast = directionToComponents(2, 90, "from");
    expect(fromEast.y).toBeCloseTo(0, 12);
    expect(fromEast.x).toBeCloseTo(-2, 12);

    const field = parseOpenMeteoVectors(
      read("sargassum-open-meteo-marine.json"),
      "ocean_current_velocity",
      "ocean_current_direction",
      "to",
    );
    expect(field.speedUnit).toBe("m/s");
    expect(field.times[0]).toBe("2026-12-04T00:00:00.000Z");
    expect(field.nodes[0]?.eastMs[0]).toBeCloseTo(-0.05, 10);
    expect(field.nodes[0]?.northMs[0]).toBeCloseTo(0, 10);
    const multi = parseOpenMeteoVectors(
      read("sargassum-open-meteo-marine-multi.json"),
      "ocean_current_velocity",
      "ocean_current_direction",
      "to",
    );
    expect(multi.nodes).toHaveLength(2);
    expect(multi.nodes[0]?.lon).not.toBe(multi.nodes[1]?.lon);
  });

  it("reads the recorded 10 m wind as a from-direction", () => {
    const wind = parseOpenMeteoVectors(
      read("sargassum-open-meteo-wind.json"),
      "wind_speed_10m",
      "wind_direction_10m",
      "from",
    );
    expect(wind.speedUnit).toBe("m/s");
    expect(wind.nodes[0]?.eastMs[0]).toBeCloseTo(directionToComponents(6.69, 84, "from").x, 10);
    expect(wind.nodes[0]?.northMs[0]).toBeCloseTo(directionToComponents(6.69, 84, "from").y, 10);
  });

  it("builds only the fixed Open-Meteo and AOML URLs", () => {
    const points = forcingGrid(18.466, -66.106);
    expect(points).toHaveLength(121);
    const marine = new URL(openMeteoMarineUrl(points));
    const forecast = new URL(openMeteoForecastUrl(points));
    expect(marine.origin).toBe("https://marine-api.open-meteo.com");
    expect(marine.pathname).toBe("/v1/marine");
    expect(marine.searchParams.get("hourly")).toBe(
      "ocean_current_velocity,ocean_current_direction",
    );
    expect(marine.searchParams.get("apikey")).toBeNull();
    expect(forecast.origin).toBe("https://api.open-meteo.com");
    expect(forecast.searchParams.get("hourly")).toBe("wind_speed_10m,wind_direction_10m");
    const window = afaiWindow(18.466, -66.106);
    expect(window).not.toBeNull();
    const afai = new URL(afaiGriddapUrl("7", window as NonNullable<typeof window>));
    expect(afai.origin).toBe("https://cwcgom.aoml.noaa.gov");
    expect(afai.pathname).toBe("/erddap/griddap/noaa_aoml_atlantic_oceanwatch_AFAI_7D.json");
    expect(afaiWindow(40.7, -74)).toBeNull();
  });
});

describe("sargassum export and copy", () => {
  it("ships the same RK2 MATLAB script and labels windage in English and French", () => {
    const file = readFileSync("matlab/sargassum_drift.m", "utf8");
    expect(SARGASSUM_DRIFT_MATLAB).toBe(file);
    expect(file).toContain("Not for navigation.");
    expect(file).toContain("xm = x + 0.5 * dt * k1(1);");
    expect(file).toContain("x1 = x + dt * k2(1);");
    expect(file).toContain("u * n * dt");
    expect(file).toContain("alpha * u10");
    expect(file).not.toMatch(/https?:\/\//);
    expect(file).not.toMatch(/api_key|Bearer|LOVABLE_API_KEY/i);
    const enKeys = Object.keys(sargassumStrings.en).sort();
    const frKeys = Object.keys(sargassumStrings.fr).sort();
    expect(frKeys).toEqual(enKeys);
    for (const key of enKeys) {
      const en = sargassumStrings.en[key as keyof typeof sargassumStrings.en];
      const fr = sargassumStrings.fr[key as keyof typeof sargassumStrings.fr];
      expect(typeof en).toBe(typeof fr);
      if (typeof en === "string") expect(en.length).toBeGreaterThan(0);
      if (typeof fr === "string") expect(fr.length).toBeGreaterThan(0);
    }
    expect(sargassumCopy("en").notForNavigation).toBe("Not for navigation");
    expect(sargassumCopy("fr").notForNavigation).toBe("Ne pas utiliser pour la navigation");
    expect(sargassumCopy("en").windageLabel.toLowerCase()).toContain("slider");
    expect(sargassumCopy("fr").windageLabel.toLowerCase()).toContain("curseur");
    expect(sargassumCopy("en").windageHint.toLowerCase()).toContain("assumption");
    expect(sargassumCopy("fr").windageHint.toLowerCase()).toContain("hypothèse");
    expect(scienceModuleById("sargassum")?.titleEn).toBe(sargassumCopy("en").title);
    expect(scienceModuleById("sargassum")?.titleFr).toBe(sargassumCopy("fr").title);
    expect(scienceModuleById("sargassum")?.defaultOpen).toBe(false);
  });

  it("writes particle positions without filling a null velocity", () => {
    const field = constantField([18], [-66], 0.2, 0, 2);
    const result = runDrift({
      particles: [{ id: "p0", lat: 18, lon: -66 }],
      currents: field,
      wind: null,
      alpha: 0,
      targets: [{ id: "place:here", name: "Here", kind: "place", lat: 18, lon: -66 }],
    });
    expect(result.counts.startedInside).toBe(1);
    expect(result.risks.find((risk) => risk.day === 3)?.fraction).toBe(1);
    const csv = particlesCsv(result);
    expect(
      csv.startsWith("id,hour,latitude,longitude,status,arrived_hour,east_ms,north_ms\n"),
    ).toBe(true);
    expect(csv).toContain("arrived");
  });
});
