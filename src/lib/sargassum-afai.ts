// Browser-safe AOML AFAI parsing. No network. Missing pixels stay null and are never filled.

export const AFAI_DOMAIN = { latMin: 0, latMax: 38, lonMin: -98, lonMax: -38 } as const;
export const AFAI_HALF_DEG = 0.45;
/** Wang & Hu (2016) MODIS detection threshold T0. Remote Sens. Environ. 183:350–367. doi:10.1016/j.rse.2016.04.019 */
export const AFAI_THRESHOLD_WANG_HU_2016 = 1.79e-4;
export const WANG_HU_2016_DOI = "10.1016/j.rse.2016.04.019";
export const HU_2015_DOI = "10.1016/j.rse.2015.05.022";
export const AFAI_DATASET_IDS = {
  "1": "noaa_aoml_atlantic_oceanwatch_AFAI_1D",
  "3": "noaa_aoml_atlantic_oceanwatch_AFAI_3D",
  "7": "noaa_aoml_atlantic_oceanwatch_AFAI_7D",
} as const;
export const AFAI_MAX_ROWS = 8_000;
export const MAX_SEED_PARTICLES = 250;

export type AfaiProduct = keyof typeof AFAI_DATASET_IDS;

export interface AfaiPixel {
  time: string;
  lat: number;
  lon: number;
  afai: number | null;
  reason: string | null;
}

export interface AfaiWindow {
  south: number;
  north: number;
  west: number;
  east: number;
  clipped: boolean;
}

/** Sentinel tokens become null with a reason. Finite measurements pass through unchanged. */
export function parseObservation(value: unknown): { value: number | null; reason: string | null } {
  if (value == null) return { value: null, reason: "missing" };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { value: null, reason: "non_finite" };
    if (value === -999 || value === -9999 || value === -999.9)
      return { value: null, reason: "sentinel_fill" };
    return { value, reason: null };
  }
  if (typeof value === "string") {
    const token = value.trim();
    if (token === "") return { value: null, reason: "empty" };
    if (/^nan$/i.test(token)) return { value: null, reason: "non_finite" };
    if (/^mm$/i.test(token)) return { value: null, reason: "sentinel_mm" };
    if (token === "-999" || token === "-999.0" || token === "-9999" || token === "-9999.0") {
      return { value: null, reason: "sentinel_fill" };
    }
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token))
      return { value: null, reason: "unrecognized" };
    const parsed = Number(token);
    if (!Number.isFinite(parsed)) return { value: null, reason: "non_finite" };
    if (parsed === -999 || parsed === -9999) return { value: null, reason: "sentinel_fill" };
    return { value: parsed, reason: null };
  }
  return { value: null, reason: "unrecognized" };
}

export function insideAfaiDomain(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= AFAI_DOMAIN.latMin &&
    lat <= AFAI_DOMAIN.latMax &&
    lon >= AFAI_DOMAIN.lonMin &&
    lon <= AFAI_DOMAIN.lonMax
  );
}

export function queryPoint(lat: number, lon: number): { lat: number; lon: number } {
  return { lat: Number(lat.toFixed(3)), lon: Number(lon.toFixed(3)) };
}

export function fixedCoord(value: number): string {
  const text = value.toFixed(4).replace(/0+$/u, "").replace(/\.$/u, "");
  return text === "-0" ? "0" : text;
}

export function afaiWindow(lat: number, lon: number): AfaiWindow | null {
  if (!insideAfaiDomain(lat, lon)) return null;
  let south = lat - AFAI_HALF_DEG;
  let north = lat + AFAI_HALF_DEG;
  let west = lon - AFAI_HALF_DEG;
  let east = lon + AFAI_HALF_DEG;
  let clipped = false;
  if (south < AFAI_DOMAIN.latMin) {
    south = AFAI_DOMAIN.latMin;
    clipped = true;
  }
  if (north > AFAI_DOMAIN.latMax) {
    north = AFAI_DOMAIN.latMax;
    clipped = true;
  }
  if (west < AFAI_DOMAIN.lonMin) {
    west = AFAI_DOMAIN.lonMin;
    clipped = true;
  }
  if (east > AFAI_DOMAIN.lonMax) {
    east = AFAI_DOMAIN.lonMax;
    clipped = true;
  }
  if (!(south < north) || !(west < east)) return null;
  return { south, north, west, east, clipped };
}

export function afaiDatasetId(product: AfaiProduct): string {
  return AFAI_DATASET_IDS[product];
}

export function afaiGriddapUrl(product: AfaiProduct, window: AfaiWindow): string {
  const dataset = afaiDatasetId(product);
  const query = `AFAI[(last)][(${fixedCoord(window.south)}):(${fixedCoord(window.north)})][(${fixedCoord(window.west)}):(${fixedCoord(window.east)})]`;
  return `https://cwcgom.aoml.noaa.gov/erddap/griddap/${dataset}.json?${query}`;
}

export function parseAfaiProduct(value: string | null): AfaiProduct | null {
  return value === "1" || value === "3" || value === "7" ? value : null;
}

export function parseAfaiGrid(payload: unknown): { time: string | null; pixels: AfaiPixel[] } {
  if (!payload || typeof payload !== "object") throw new Error("PARSE_FAILURE");
  const table = (payload as { table?: unknown }).table;
  if (!table || typeof table !== "object") throw new Error("PARSE_FAILURE");
  const names = (table as { columnNames?: unknown }).columnNames;
  const rows = (table as { rows?: unknown }).rows;
  if (!Array.isArray(names) || !Array.isArray(rows)) throw new Error("PARSE_FAILURE");
  const timeI = names.indexOf("time");
  const latI = names.indexOf("latitude");
  const lonI = names.indexOf("longitude");
  const afaiI = names.indexOf("AFAI");
  if (timeI < 0 || latI < 0 || lonI < 0 || afaiI < 0) throw new Error("PARSE_FAILURE");
  if (rows.length > AFAI_MAX_ROWS) throw new Error("PARSE_FAILURE");
  const pixels: AfaiPixel[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) throw new Error("PARSE_FAILURE");
    const stamp = row[timeI];
    const lat = row[latI];
    const lon = row[lonI];
    if (
      typeof stamp !== "string" ||
      typeof lat !== "number" ||
      typeof lon !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      throw new Error("PARSE_FAILURE");
    }
    const parsed = parseObservation(row[afaiI]);
    pixels.push({ time: stamp, lat, lon, afai: parsed.value, reason: parsed.reason });
  }
  const first = pixels[0]?.time ?? null;
  const time = first != null && pixels.every((pixel) => pixel.time === first) ? first : null;
  return { time, pixels };
}

export function summarizeAfai(pixels: readonly AfaiPixel[]): {
  pixels: number;
  missing: number;
  finite: number;
} {
  let missing = 0;
  let finite = 0;
  for (const pixel of pixels) {
    if (pixel.afai == null) missing += 1;
    else finite += 1;
  }
  return { pixels: pixels.length, missing, finite };
}

export interface SeedParticle {
  id: string;
  lat: number;
  lon: number;
  afai: number;
}

export interface SeedResult {
  qualifying: number;
  truncated: boolean;
  particles: SeedParticle[];
}

/** One particle per AFAI pixel strictly above the threshold. Null pixels are skipped, never filled. */
export function seedParticles(
  pixels: readonly AfaiPixel[],
  threshold: number,
  maxSeeds = MAX_SEED_PARTICLES,
): SeedResult {
  if (!Number.isFinite(threshold)) throw new Error("INVALID_THRESHOLD");
  const qualifying = pixels
    .filter(
      (pixel): pixel is AfaiPixel & { afai: number } =>
        pixel.afai != null && pixel.afai > threshold,
    )
    .slice()
    .sort((a, b) => a.lat - b.lat || a.lon - b.lon || a.time.localeCompare(b.time));
  const truncated = qualifying.length > maxSeeds;
  const chosen: (AfaiPixel & { afai: number })[] = [];
  if (!truncated) {
    chosen.push(...qualifying);
  } else {
    const used = new Set<number>();
    for (let i = 0; i < maxSeeds; i += 1) {
      const index = Math.min(qualifying.length - 1, Math.floor((i * qualifying.length) / maxSeeds));
      if (used.has(index)) continue;
      used.add(index);
      const pixel = qualifying[index];
      if (pixel) chosen.push(pixel);
    }
    for (let index = 0; index < qualifying.length && chosen.length < maxSeeds; index += 1) {
      if (used.has(index)) continue;
      const pixel = qualifying[index];
      if (pixel) chosen.push(pixel);
    }
  }
  return {
    qualifying: qualifying.length,
    truncated,
    particles: chosen.map((pixel, index) => ({
      id: `p${index}`,
      lat: pixel.lat,
      lon: pixel.lon,
      afai: pixel.afai,
    })),
  };
}

function csvCell(value: string): string {
  if (/[",\n\r]/u.test(value)) return `"${value.replace(/"/gu, '""')}"`;
  return value;
}

export function afaiCsv(pixels: readonly AfaiPixel[]): string {
  const lines = ["time,latitude,longitude,afai,null_reason"];
  for (const pixel of pixels) {
    lines.push(
      [
        csvCell(pixel.time),
        csvCell(String(pixel.lat)),
        csvCell(String(pixel.lon)),
        pixel.afai == null ? "NaN" : csvCell(String(pixel.afai)),
        csvCell(pixel.reason ?? ""),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
