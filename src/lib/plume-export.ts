import { matlabNumber, matlabString } from "./matlab-export";
import { PLUME_RESPONSE_MATLAB } from "./plume-matlab";
import type { PlumeSample } from "./plume-response";
import { SITE_ORIGIN } from "./site-config";

function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Source rows only. A null value is an empty cell plus its reason, never a filled number. */
export function plumeCsv(samples: readonly PlumeSample[]): string {
  const lines = ["time_utc,value,unit,reason"];
  for (const sample of samples) {
    const value =
      sample.value == null ? "" : (sample.text ?? Number(sample.value.toPrecision(12)).toString());
    lines.push(
      [
        csvCell(sample.time ?? ""),
        csvCell(value),
        csvCell(sample.unit ?? ""),
        csvCell(sample.reason ?? ""),
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export interface PlumeMatlabHeader {
  placeName: string;
  lat: number;
  lon: number;
  generatedAt: string;
}

export function buildPlumeMatlabScript(input: PlumeMatlabHeader): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.generatedAt))
    throw new Error("Invalid generation date");
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lon) ||
    Math.abs(input.lat) > 90 ||
    Math.abs(input.lon) > 180
  ) {
    throw new Error("Invalid coordinates");
  }
  const header = [
    "% Blue Intelligence",
    `% Generated: ${input.generatedAt}`,
    "% Not for navigation.",
    "% Ne pas utiliser pour la navigation.",
    `% Place: ${matlabString(input.placeName)}`,
    `% lat = ${matlabNumber(input.lat)};`,
    `% lon = ${matlabNumber(input.lon)};`,
    `% Relay: ${SITE_ORIGIN}/api/coastwatch-chl`,
    "% discharge.csv, chlorophyll.csv and kd490.csv are the rows exported with this script.",
    "%",
    "",
  ].join("\n");
  return header + PLUME_RESPONSE_MATLAB;
}
