export const WAHL_2015_CASCADE_SPEC = {
  id: "wahl-2015-compound-surge-precip",
  titleEn: "Compound storm surge and heavy precipitation",
  titleFr: "Surcote cyclonique et fortes précipitations combinées",
  citation: "Wahl et al. (2015)",
  doi: "https://doi.org/10.1038/nclimate2736",
} as const;

export function shouldUnlockWahl2015Cascade(input: {
  hasStormSurgeFact: boolean;
  measuredPrecip24hMm: number | null;
}): boolean {
  return (
    Boolean(input.hasStormSurgeFact) &&
    typeof input.measuredPrecip24hMm === "number" &&
    Number.isFinite(input.measuredPrecip24hMm) &&
    input.measuredPrecip24hMm >= 0
  );
}

export const NASA_IMERG_FACT_ID = "fact:nasa-imerg-24h-mm";
export const NASA_IMERG_MODULE_ID = "nasa-imerg";

export const SENTINEL2_COASTAL_EVALSCRIPT = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B03", "B04", "B05", "B8A", "B11", "SCL", "dataMask"] }],
    output: [
      { id: "ndti", bands: 1, sampleType: "FLOAT32" },
      { id: "ndci", bands: 1, sampleType: "FLOAT32" },
      { id: "fai", bands: 1, sampleType: "FLOAT32" },
      { id: "dataMask", bands: 1 }
    ]
  };
}
function evaluatePixel(s) {
  const isClearWater = s.dataMask === 1 && s.SCL === 6;
  if (!isClearWater) return { ndti: [NaN], ndci: [NaN], fai: [NaN], dataMask: [0] };
  const eps = 1e-6;
  const ndti = (s.B04 - s.B03) / (s.B04 + s.B03 + eps);
  const ndci = (s.B05 - s.B04) / (s.B05 + s.B04 + eps);
  const baseline = s.B04 + (s.B11 - s.B04) * ((865.0 - 665.0) / (1610.0 - 665.0));
  const fai = s.B8A - baseline;
  return { ndti: [ndti], ndci: [ndci], fai: [fai], dataMask: [1] };
}`;
