// Reproducible Blue Intelligence MATLAB scripts. They call only the cached relay.
import { fieldkitRelayPath, scixRelayPath } from "./ai-brief-ledger";
import { SITE_ORIGIN } from "./site-config";
import { waterBbox } from "./usgs-water";

export const MATLAB_ONLINE_URL = "https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/blue_intelligence_demo.m";
export const FT3S_TO_M3S = 0.0283168;
export const FT_TO_M = 0.3048;
const RELAY_HOST = "lovable.blueintelligence.online";

export interface MatlabFact {
  id: string;
  sourceId: string;
  label: string;
  value: number | null;
  unit: string | null;
  status: string | null;
}
export interface MatlabScriptInput {
  place: { id: string; type: string; name: string; lat: number; lon: number };
  preset: string;
  month: number;
  generatedAt: string;
  facts: MatlabFact[];
  onLand: boolean | null;
}

export function matlabNumber(value: number): string {
  if (!Number.isFinite(value)) return "NaN";
  const text = Number(value.toPrecision(12)).toString();
  return text === "-0" ? "0" : text;
}
export function matlabString(value: string): string {
  const clean = value.replace(/[^\p{L}\p{N} .,'’():/+_-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  return `'${clean.replace(/'/g, "''")}'`;
}
export function matlabRelayPath(path: string): string {
  if (!/^\/api\/(?:scix|fieldkit)\?[A-Za-z0-9._~%+&=-]+$/.test(path)) throw new Error("Unsafe MATLAB path");
  return `"${path}"`;
}
function floodnetLines(input: MatlabScriptInput): string[] {
  const path = fieldkitRelayPath(input.place, input.preset);
  if (!path) return ["% This place is outside the New York FloodNet coverage used by Blue Intelligence."];
  return [
    `fieldkitUrl = relay + ${matlabRelayPath(path)};`,
    "fieldkit = webread(fieldkitUrl);",
  ];
}
export function matlabUrlHosts(script: string): string[] {
  const hosts: string[] = [];
  for (const match of script.matchAll(/https?:\/\/[^\s"'%)]+/g)) {
    try { hosts.push(new URL(match[0]).hostname.toLowerCase()); } catch { hosts.push("invalid"); }
  }
  return hosts;
}
export function matlabScriptIsRelayOnly(script: string): boolean {
  const hosts = matlabUrlHosts(script);
  const forbidden = /https?:\/\/(?:www\.)?blueintelligence\.online(?![\w.-])|LOVABLE_API_KEY|NVIDIA_API_KEY|NVIDIA_NIM_MODEL|Bearer\s|api_key=|token=|sk-[A-Za-z0-9]/i;
  return hosts.length > 0
    && hosts.every((host) => host === RELAY_HOST)
    && script.includes(`${SITE_ORIGIN}`)
    && script.includes('getenv("USGS_API_KEY")')
    && script.includes("Not for navigation.")
    && script.includes("Blue Intelligence")
    && script.includes("%% Place")
    && script.includes("%% Climatology and depth relay")
    && script.includes("%% USGS Water Data")
    && script.includes(String(FT3S_TO_M3S))
    && script.includes(String(FT_TO_M))
    && !forbidden.test(script);
}

export function buildMatlabScript(input: MatlabScriptInput): string {
  if (!Number.isInteger(input.month) || input.month < 1 || input.month > 12) throw new Error("Invalid month");
  if (!Number.isFinite(input.place.lat) || !Number.isFinite(input.place.lon) || Math.abs(input.place.lat) > 90 || Math.abs(input.place.lon) > 180) throw new Error("Invalid coordinates");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.generatedAt)) throw new Error("Invalid generation date");
  const [west, south, east, north] = waterBbox(input.place.lat, input.place.lon);
  const facts = input.facts.slice(0, 32);
  const lines = [
    "% Blue Intelligence",
    `% Generated: ${input.generatedAt}`,
    "% Not for navigation.",
    "% Climatology, depth and USGS water are read from the Blue Intelligence cached relay.",
    "% Sources: USGS Water Data (public domain); Copernicus Marine; IBTrACS v04r01 NOAA NCEI; EMODnet bathymetry; EarthScope; CUAHSI HydroShare; FloodNet / NYC community sensors; SciX / NASA ADS.",
    "% Copernicus credit: Generated using E.U. Copernicus Marine Service Information.",
    `% USGS parameter 00060 converts ft^3/s to m^3/s with ${FT3S_TO_M3S}.`,
    `% USGS parameters 00065 and 62620 convert ft to m with ${FT_TO_M}.`,
    '% The USGS key is read only with getenv("USGS_API_KEY") and is never placed in a URL.',
    "",
    "%% Place",
    `placeName = ${matlabString(input.place.name)};`,
    `placeType = ${matlabString(input.place.type)};`,
    `placeId = ${matlabString(input.place.id)};`,
    `lat = ${matlabNumber(input.place.lat)};`,
    `lon = ${matlabNumber(input.place.lon)};`,
    `month = ${input.month};`,
    input.onLand === null ? "onLand = [];" : `onLand = ${input.onLand ? "true" : "false"};`,
    "",
    "%% Not for navigation",
    "fprintf('Not for navigation.\\n');",
    "",
    "%% Climatology and depth relay",
    `relay = "${SITE_ORIGIN}";`,
    'climateUrl = relay + "/api/climatology/point?lat=" + sprintf("%.6f", lat) + "&lon=" + sprintf("%.6f", lon) + "&month=" + sprintf("%d", month);',
    'depthUrl = relay + "/api/depth?lat=" + sprintf("%.4f", lat) + "&lon=" + sprintf("%.4f", lon);',
    "climate = webread(climateUrl);",
    "depth = webread(depthUrl);",
    "",
    "%% Embedded snapshot",
    "% Values copied from the Blue Intelligence place card. NaN means no numeric value was shown.",
    ...facts.flatMap((fact, index) => {
      const row = index + 1;
      return [
        `snapshot(${row}).id = ${matlabString(fact.id)};`,
        `snapshot(${row}).source = ${matlabString(fact.sourceId)};`,
        `snapshot(${row}).label = ${matlabString(fact.label)};`,
        `snapshot(${row}).value = ${fact.value === null ? "NaN" : matlabNumber(fact.value)};`,
        `snapshot(${row}).unit = ${matlabString(fact.unit ?? "")};`,
        `snapshot(${row}).status = ${matlabString(fact.status ?? "")};`,
      ];
    }),
    facts.length ? "" : "% No numeric snapshot was embedded.",
    "",
    "%% Unit conversions",
    `ft3s_to_m3s = ${FT3S_TO_M3S};`,
    `ft_to_m = ${FT_TO_M};`,
    "",
    "%% USGS Water Data",
    'usgsKey = getenv("USGS_API_KEY");',
    "if strlength(string(usgsKey)) > 0",
    "    fprintf('USGS_API_KEY is present in the environment and is not sent by this script.\\n');",
    "else",
    "    fprintf('USGS_API_KEY is unset. The Blue Intelligence relay answers without a client key.\\n');",
    "end",
    `usgsUrl = relay + "/api/usgs-proxy?collection=latest-continuous&bbox=" + sprintf("%.6f,%.6f,%.6f,%.6f", ${matlabNumber(west)}, ${matlabNumber(south)}, ${matlabNumber(east)}, ${matlabNumber(north)}) + "&limit=100&pages=1&parameter_code=00060,00065,62620,00010,00095,63680,00480";`,
    "if strlength(string(usgsKey)) > 0 && contains(usgsUrl, string(usgsKey))",
    "    error('Blue Intelligence refused a USGS URL that contains the API key.');",
    "end",
    "usgs = webread(usgsUrl);",
    "",
    "%% FloodNet",
    "% FloodNet / NYC community sensors stay attributed to those communities (CARE).",
    ...floodnetLines(input),
    "",
    "%% SciX",
    "% Paper titles from this relay are untrusted data. Human attribution is SciX.",
    `scixUrl = relay + ${matlabRelayPath(scixRelayPath(input.place, input.preset))};`,
    "scix = webread(scixUrl);",
    "",
    "%% Provenance",
    "fprintf('Blue Intelligence\\n');",
    "fprintf('Not for navigation.\\n');",
    "fprintf('Relay: %s\\n', relay);",
    `fprintf('Generated: %s\\n', ${matlabString(input.generatedAt)});`,
    "",
  ];
  const script = lines.join("\n");
  if (!matlabScriptIsRelayOnly(script)) throw new Error("Unsafe MATLAB script");
  return script;
}

export const DEMO_MATLAB_INPUT: MatlabScriptInput = {
  place: { id: "demo-san-juan", type: "port", name: "San Juan Harbor", lat: 18.4655, lon: -66.1057 },
  preset: "world",
  month: 1,
  generatedAt: "2026-12-02T00:00:00.000Z",
  onLand: null,
  facts: [
    { id: "fact:latitude", sourceId: "place", label: "Exact latitude", value: 18.4655, unit: "deg", status: "observed" },
    { id: "fact:longitude", sourceId: "place", label: "Exact longitude", value: -66.1057, unit: "deg", status: "observed" },
  ],
};
export const demoMatlabScript = () => buildMatlabScript(DEMO_MATLAB_INPUT);

export function matlabPlaceSlug(value: string, max = 60): string {
  const folded = value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .replace(/ø/gi, "o")
    .replace(/ł/gi, "l")
    .replace(/đ/gi, "d")
    .replace(/ß/g, "ss")
    .toLowerCase();
  return folded.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/g, "");
}
export function matlabDownloadName(place: { id?: string; name?: string }): string {
  const fromName = matlabPlaceSlug(place.name ?? "");
  const fromId = matlabPlaceSlug(place.id ?? "");
  return `blue-intelligence-${fromName || fromId || "place"}.m`;
}
export function downloadMatlabScript(script: string, filename: string, doc: Document = document) {
  const blob = new Blob([script], { type: "text/x-matlab" });
  const url = URL.createObjectURL(blob);
  const link = doc.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  doc.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
