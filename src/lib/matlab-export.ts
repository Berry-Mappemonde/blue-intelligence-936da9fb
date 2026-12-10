// Reproducible Blue Intelligence MATLAB scripts. They call only the cached relay.
import { fieldkitRelayPath, scixRelayPath } from "./ai-brief-ledger";
import { SITE_ORIGIN } from "./site-config";
import { waterBbox } from "./usgs-water";
import { OKADA85_MATLAB } from "./okada85-matlab";
import {
  BLASER_2010_SUBDUCTION_REVERSE,
  EARTH_RADIUS_KM,
  GRAVITY_MPS2,
  SCREENING_DIP_SAMPLES,
  SCREENING_STRIKE_SAMPLES,
  SHEAR_MODULUS_PA,
  WELLS_COPPERSMITH_1994_REVERSE,
} from "./tsunami-physics";

export const MATLAB_ONLINE_URL =
  "https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/blue_intelligence_demo.m";
export const FT3S_TO_M3S = 0.0283168;
export const FT_TO_M = 0.3048;
export const OKADA85_MATLAB_ONLINE_URL =
  "https://matlab.mathworks.com/open/github/v1?repo=Berry-Mappemonde/blue-intelligence-936da9fb&file=matlab/okada85.m";
const RELAY_HOST = "lovable.blueintelligence.online";
export const TSUNAMI_SECTION = "%% Tsunami screening (not an official warning)";
export const TSUNAMI_LIMITS =
  "Screening indicator, not a full PTHA. Okada gives seafloor displacement, not coastal run-up. Not an official warning: official products are NOAA NTWC / PTWC and NWS (CARIBE-EWS). Not for navigation.";
export const TSUNAMI_REFERENCES = [
  "USGS Slab2 - Hayes et al. (2018), doi:10.5066/F7PV6JNV",
  "NOAA ETOPO 2022, doi:10.25921/fd45-gt74",
  "NOAA NCEI Global Historical Tsunami Database, doi:10.7289/V5PN93H7",
  "NEAMTHM18 - Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0 (Europe/Mediterranean only)",
  "Okada, Y. (1985) BSSA 75(4):1135-1154",
  "Wells, D. L. & Coppersmith, K. J. (1994) BSSA 84(4):974-1002",
  "Blaser, L. et al. (2010) BSSA 100(6):2914-2926",
] as const;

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
  tsunami?: MatlabTsunamiInput;
}
/** Exact engine numbers of the active tsunami scenario or NCEI hindcast in the panel. */
export interface MatlabTsunamiInput {
  mode: "hindcast" | "what-if";
  Mw: number;
  relation: "blaser" | "wells-coppersmith";
  fault: {
    lat: number;
    lon: number;
    strikeDeg: number;
    dipDeg: number;
    rakeDeg: number;
    centroidDepthKm: number;
    lengthKm: number;
    widthKm: number;
    slipM: number;
    momentNm: number;
    waterDepthM: number | null;
    source: string;
  };
  site: { lat: number; lon: number };
  result: {
    eta0M: number;
    travelMinutes: number | null;
    sourceDepthM: number | null;
    hRefM: number;
    shoalingFactor: number | null;
    distanceKm: number;
    spreadingFactor: number;
    offshoreAmplitudeM: number | null;
  };
  benchmark: {
    id: number;
    year: number | null;
    month: number | null;
    day: number | null;
    validity: number | null;
    maxRunupM: number | null;
  } | null;
  usgsEventId?: string | null;
}

export function matlabNumber(value: number): string {
  if (!Number.isFinite(value)) return "NaN";
  const text = Number(value.toPrecision(12)).toString();
  return text === "-0" ? "0" : text;
}
export function matlabString(value: string): string {
  const clean = value
    .replace(/[^\p{L}\p{N} .,'’():/+_-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  return `'${clean.replace(/'/g, "''")}'`;
}
export function matlabRelayPath(path: string): string {
  if (!/^\/api\/(?:scix|fieldkit)\?[A-Za-z0-9._~%+&=-]+$/.test(path))
    throw new Error("Unsafe MATLAB path");
  return `"${path}"`;
}
function floodnetLines(input: MatlabScriptInput): string[] {
  const path = fieldkitRelayPath(input.place, input.preset);
  if (!path)
    return ["% This place is outside the New York FloodNet coverage used by Blue Intelligence."];
  return [
    `fieldkitUrl = strcat(relay, ${matlabRelayPath(path)});`,
    "fieldkit = biRead(fieldkitUrl);",
  ];
}
export function matlabUrlHosts(script: string): string[] {
  const hosts: string[] = [];
  for (const match of script.matchAll(/https?:\/\/[^\s"'%)]+/g)) {
    try {
      hosts.push(new URL(match[0]).hostname.toLowerCase());
    } catch {
      hosts.push("invalid");
    }
  }
  return hosts;
}
const FORBIDDEN_MATLAB =
  /https?:\/\/(?:www\.)?blueintelligence\.online(?![\w.-])|LOVABLE_API_KEY|NVIDIA_API_KEY|NVIDIA_NIM_MODEL|Bearer\s|api_key=|token=|sk-[A-Za-z0-9]/i;
function tsunamiPartIsSafe(script: string): boolean {
  if (!script.includes(TSUNAMI_SECTION)) return true;
  const webreads = [...script.matchAll(/webread\(([^)]*)\)/g)].map((m) => m[1] ?? "");
  const tsunamiReads = webreads.filter(
    (arg) => arg.includes("tsunami") || arg.includes("usgs-quake"),
  );
  return (
    script.includes(TSUNAMI_LIMITS) &&
    TSUNAMI_REFERENCES.every((ref) => script.includes(ref)) &&
    script.trimEnd().endsWith(OKADA85_MATLAB.trimEnd()) &&
    tsunamiReads.every((arg) =>
      /^relay \+ "\/api\/(?:ncei-tsunamis\?runupsFor=\d+|usgs-quake\?eventid=[a-z0-9]+)"$/.test(
        arg.trim(),
      ),
    )
  );
}
/** Standalone tsunami export: only the relay host, no secrets, the limits text and the shipped okada85. */
export function tsunamiScriptIsRelayOnly(script: string): boolean {
  const hosts = matlabUrlHosts(script);
  return (
    hosts.length > 0 &&
    hosts.every((host) => host === RELAY_HOST) &&
    script.includes(SITE_ORIGIN) &&
    script.includes("Not for navigation.") &&
    script.includes("Blue Intelligence") &&
    script.includes(TSUNAMI_SECTION) &&
    !script.includes("getenv(") &&
    !FORBIDDEN_MATLAB.test(script) &&
    tsunamiPartIsSafe(script)
  );
}
export function matlabScriptIsRelayOnly(script: string): boolean {
  const hosts = matlabUrlHosts(script);
  const forbidden = FORBIDDEN_MATLAB;
  return (
    hosts.length > 0 &&
    hosts.every((host) => host === RELAY_HOST) &&
    tsunamiPartIsSafe(script) &&
    script.includes(`${SITE_ORIGIN}`) &&
    script.includes('getenv("USGS_API_KEY")') &&
    script.includes("Not for navigation.") &&
    script.includes("Blue Intelligence") &&
    script.includes("%% Place") &&
    script.includes("%% Climatology and depth relay") &&
    script.includes("%% USGS Water Data") &&
    script.includes(String(FT3S_TO_M3S)) &&
    script.includes(String(FT_TO_M)) &&
    !forbidden.test(script)
  );
}

const MATLAB_RELAY_HELPERS = `
function data = biRead(url)
opts = weboptions('Timeout', 30, 'ContentType', 'json');
last = '';
for attempt = 1:2
    try
        raw = webread(url, opts);
        if ischar(raw)
            data = jsondecode(raw);
        else
            data = raw;
        end
        return
    catch err
        last = err.message;
        status = biHttpStatus(err);
        if attempt == 2 || ~(status == 502 || status == 503 || status == 504)
            error('Blue Intelligence relay failed: %s - %s', url, last);
        end
        fprintf('Relay HTTP %d. One retry: %s\\n', status, url);
    end
end
end

function status = biHttpStatus(err)
status = NaN;
blob = '';
try
    blob = err.identifier;
catch
    blob = '';
end
try
    blob = [blob, ' ', err.message];
catch
end
hit = regexp(blob, '50[234]', 'match', 'once');
if ~isempty(hit)
    status = str2double(hit);
end
end

function biSummarize(climate, depth, scix, month)
fprintf('Requested month: %d\\n', month);
windSource = biText(climate, {'provenance', 'wind'});
waveSource = biText(climate, {'provenance', 'wave'});
currentSource = biText(climate, {'provenance', 'current'});
sampleSource = biText(climate, {'relay', 'attribution'});
biLine('Sampled latitude', biNum(climate, {'relay', 'sampled', 'lat'}), 'deg', sampleSource);
biLine('Sampled longitude', biNum(climate, {'relay', 'sampled', 'lon'}), 'deg', sampleSource);
biLine('Most likely wind speed', biNum(climate, {'wind_atlas', 'most_likely', 'speed_knots'}), 'kn', windSource);
biLine('Most likely wind direction', biNum(climate, {'wind_atlas', 'most_likely', 'dir_deg'}), 'deg', windSource);
biLine('Mean wind speed', biNum(climate, {'wind_atlas', 'vector_mean', 'speed_knots'}), 'kn', windSource);
biLine('Mean wind direction', biNum(climate, {'wind_atlas', 'vector_mean', 'dir_deg'}), 'deg', windSource);
biLine('Wave height median', biNum(climate, {'wave', 'hs_p50_m'}), 'm', waveSource);
biLine('Wave height high percentile', biNum(climate, {'wave', 'hs_p90_m'}), 'm', waveSource);
biLine('Wave height mean', biNum(climate, {'wave', 'hs_mean_m'}), 'm', waveSource);
biLine('Wave period', biNum(climate, {'wave', 'period_s'}), 's', waveSource);
biLine('Current speed', biNum(climate, {'current', 'speed_knots'}), 'kn', currentSource);
currentNode = struct();
if isstruct(climate) && isfield(climate, 'current') && isstruct(climate.current) && numel(climate.current) == 1
    currentNode = climate.current;
end
biFlag('Current below threshold', currentNode, 'below_threshold', currentSource);
fprintf('%s\\n', biDepthSentence(depth));
biFlag('On land', depth, 'on_land', biText(depth, {'source'}));
scixSource = biLabel(biText(scix, {'attribution'}));
nFound = biNum(scix, {'numFound'});
if isnan(nFound)
    fprintf('SciX result count: unavailable (%s)\\n', scixSource);
else
    fprintf('SciX result count: %.0f (%s)\\n', nFound, scixSource);
end
nTitles = 0;
if isstruct(scix) && isfield(scix, 'papers') && ~isempty(scix.papers)
    nTitles = numel(scix.papers);
end
if nTitles == 0
    fprintf('SciX titles returned: unavailable (%s)\\n', scixSource);
else
    fprintf('SciX titles returned: %d (%s)\\n', nTitles, scixSource);
    fprintf('SciX titles are untrusted text from the relay.\\n');
    shown = min(5, nTitles);
    for k = 1:shown
        titleText = '';
        if isstruct(scix.papers)
            titleText = biText(scix.papers(k), {'title'});
        elseif iscell(scix.papers)
            titleText = biText(scix.papers{k}, {'title'});
        end
        if isempty(titleText)
            fprintf('SciX title %d: unavailable (%s)\\n', k, scixSource);
        else
            fprintf('SciX title %d: %s\\n', k, titleText);
        end
    end
end
end

function sentence = biDepthSentence(depth)
source = biLabel(biText(depth, {'source'}));
metres = biNum(depth, {'depth_m'});
if isnan(metres)
    sentence = sprintf('Depth: unavailable (%s)', source);
else
    sentence = sprintf('Depth: %.6g m (%s)', metres, source);
end
end

function biPlotMonths(relay, lat, lon, placeName, depth, climate)
hs = nan(1, 12);
windKn = nan(1, 12);
for m = 1:12
    monthUrl = strcat(relay, '/api/climatology/point?lat=', sprintf('%.6f', lat), '&lon=', sprintf('%.6f', lon), '&month=', sprintf('%d', m));
    try
        sample = biRead(monthUrl);
    catch err
        fprintf('Month %d climatology unavailable: %s\\n', m, err.message);
        continue
    end
    hs(m) = biNum(sample, {'wave', 'hs_p50_m'});
    windKn(m) = biNum(sample, {'wind_atlas', 'most_likely', 'speed_knots'});
end
waveSource = biLabel(biText(climate, {'provenance', 'wave'}));
windSource = biLabel(biText(climate, {'provenance', 'wind'}));
depthSentence = biDepthSentence(depth);
if ~any(isfinite(hs)) && ~any(isfinite(windKn))
    fprintf('Monthly climatology series has no numeric values. No figure.\\n');
    return
end
figure('Name', 'Blue Intelligence', 'Position', [40 40 1100 720]);
months = 1:12;
panels = 0;
if any(isfinite(hs))
    panels = panels + 1;
end
if any(isfinite(windKn))
    panels = panels + 1;
end
slot = 0;
if any(isfinite(hs))
    slot = slot + 1;
    subplot(panels, 1, slot);
    plot(months, hs, '-o');
    xlabel('Month', 'Interpreter', 'none');
    ylabel('m', 'Interpreter', 'none');
    title(sprintf('%s wave height median (hs_p50_m). %s. Not for navigation.', placeName, depthSentence), 'Interpreter', 'none');
    waveLegend = legend(sprintf('hs_p50_m, %s', waveSource), 'Location', 'southoutside');
    set(waveLegend, 'Interpreter', 'none');
    grid on;
end
if any(isfinite(windKn))
    slot = slot + 1;
    subplot(panels, 1, slot);
    plot(months, windKn, '-o');
    xlabel('Month', 'Interpreter', 'none');
    ylabel('kn', 'Interpreter', 'none');
    title(sprintf('%s most likely wind speed. Not for navigation.', placeName), 'Interpreter', 'none');
    windLegend = legend(sprintf('most likely wind, %s', windSource), 'Location', 'southoutside');
    set(windLegend, 'Interpreter', 'none');
    grid on;
end
drawnow;
end

function value = biNum(node, names)
value = NaN;
for k = 1:numel(names)
    if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, names{k})
        return
    end
    node = node.(names{k});
end
if isnumeric(node) && isscalar(node) && isfinite(node)
    value = node;
end
end

function value = biText(node, names)
value = '';
for k = 1:numel(names)
    if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, names{k})
        value = '';
        return
    end
    node = node.(names{k});
end
if ischar(node)
    value = strtrim(node);
end
end

function biLine(label, value, unit, source)
source = biLabel(source);
if ~isnumeric(value) || ~isscalar(value) || ~isfinite(value)
    fprintf('%s: unavailable (%s)\\n', label, source);
    return
end
fprintf('%s: %.6g %s (%s)\\n', label, value, unit, source);
end

function biFlag(label, node, name, source)
source = biLabel(source);
if ~isstruct(node) || numel(node) ~= 1 || ~isfield(node, name)
    fprintf('%s: unavailable (%s)\\n', label, source);
    return
end
flag = node.(name);
if islogical(flag) && isscalar(flag)
    word = 'false';
    if flag
        word = 'true';
    end
    fprintf('%s: %s (%s)\\n', label, word, source);
    return
end
if isnumeric(flag) && isscalar(flag) && isfinite(flag)
    word = 'false';
    if flag ~= 0
        word = 'true';
    end
    fprintf('%s: %s (%s)\\n', label, word, source);
    return
end
fprintf('%s: unavailable (%s)\\n', label, source);
end

function source = biLabel(source)
if isempty(source)
    source = 'unavailable';
end
end
`.trim();

export function buildMatlabScript(input: MatlabScriptInput): string {
  if (!Number.isInteger(input.month) || input.month < 1 || input.month > 12)
    throw new Error("Invalid month");
  if (
    !Number.isFinite(input.place.lat) ||
    !Number.isFinite(input.place.lon) ||
    Math.abs(input.place.lat) > 90 ||
    Math.abs(input.place.lon) > 180
  )
    throw new Error("Invalid coordinates");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.generatedAt))
    throw new Error("Invalid generation date");
  const [west, south, east, north] = waterBbox(input.place.lat, input.place.lon);
  const facts = input.facts.slice(0, 32);
  const lines = [
    "% Blue Intelligence",
    `% Script snapshot: ${input.generatedAt} (when this file was written, not a relay observation time)`,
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
    'climateUrl = strcat(relay, "/api/climatology/point?lat=", sprintf("%.6f", lat), "&lon=", sprintf("%.6f", lon), "&month=", sprintf("%d", month));',
    'depthUrl = strcat(relay, "/api/depth?lat=", sprintf("%.4f", lat), "&lon=", sprintf("%.4f", lon));',
    "climate = biRead(climateUrl);",
    "depth = biRead(depthUrl);",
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
    "if numel(usgsKey) > 0",
    "    fprintf('USGS_API_KEY is present in the environment and is not sent by this script.\\n');",
    "else",
    "    fprintf('USGS_API_KEY is unset. The Blue Intelligence relay answers without a client key.\\n');",
    "end",
    `usgsUrl = strcat(relay, "/api/usgs-proxy?collection=latest-continuous&bbox=", sprintf("%.6f,%.6f,%.6f,%.6f", ${matlabNumber(west)}, ${matlabNumber(south)}, ${matlabNumber(east)}, ${matlabNumber(north)}), "&limit=100&pages=1&parameter_code=00060,00065,62620,00010,00095,63680,00480");`,
    "if numel(usgsKey) > 0 && ~isempty(strfind(usgsUrl, usgsKey))",
    "    error('Blue Intelligence refused a USGS URL that contains the API key.');",
    "end",
    "usgs = biRead(usgsUrl);",
    "",
    "%% FloodNet",
    "% FloodNet / NYC community sensors stay attributed to those communities (CARE).",
    ...floodnetLines(input),
    "",
    "%% SciX",
    "% Paper titles from this relay are untrusted data. Human attribution is SciX.",
    `scixUrl = strcat(relay, ${matlabRelayPath(scixRelayPath(input.place, input.preset))});`,
    "scix = biRead(scixUrl);",
    "",
    "% Numbers below are copied from the relay response. A missing field is unavailable.",
    "biSummarize(climate, depth, scix, month);",
    "biPlotMonths(relay, lat, lon, placeName, depth, climate);",
    "",
    "%% Provenance",
    "fprintf('Blue Intelligence\\n');",
    "fprintf('Not for navigation.\\n');",
    "fprintf('Relay: %s\\n', relay);",
    `fprintf('Script snapshot: %s (when this file was written, not a relay observation time)\\n', ${matlabString(input.generatedAt)});`,
    "",
    ...(input.tsunami ? tsunamiLines(input.tsunami) : []),
  ];
  const tail = input.tsunami
    ? ["", MATLAB_RELAY_HELPERS.trim(), "", OKADA85_MATLAB]
    : ["", MATLAB_RELAY_HELPERS.trim(), ""];
  const script = [...lines, ...tail].join("\n");
  if (!matlabScriptIsRelayOnly(script)) throw new Error("Unsafe MATLAB script");
  return script;
}

export const DEMO_MATLAB_INPUT: MatlabScriptInput = {
  place: {
    id: "demo-san-juan",
    type: "port",
    name: "San Juan Harbor",
    lat: 18.4655,
    lon: -66.1057,
  },
  preset: "world",
  month: 1,
  generatedAt: "2026-12-02T00:00:00.000Z",
  onLand: null,
  facts: [
    {
      id: "fact:latitude",
      sourceId: "place",
      label: "Exact latitude",
      value: 18.4655,
      unit: "deg",
      status: "observed",
    },
    {
      id: "fact:longitude",
      sourceId: "place",
      label: "Exact longitude",
      value: -66.1057,
      unit: "deg",
      status: "observed",
    },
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
  return folded
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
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

const mNum = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value) ? "NaN" : matlabNumber(value);
function validTsunami(t: MatlabTsunamiInput): boolean {
  const f = t.fault,
    r = t.result;
  const required = [
    t.Mw,
    f.lat,
    f.lon,
    f.strikeDeg,
    f.dipDeg,
    f.rakeDeg,
    f.centroidDepthKm,
    f.lengthKm,
    f.widthKm,
    f.slipM,
    f.momentNm,
    t.site.lat,
    t.site.lon,
    r.eta0M,
    r.hRefM,
    r.distanceKm,
    r.spreadingFactor,
  ];
  return (
    required.every(Number.isFinite) &&
    Math.abs(f.lat) <= 90 &&
    Math.abs(f.lon) <= 180 &&
    Math.abs(t.site.lat) <= 90 &&
    Math.abs(t.site.lon) <= 180 &&
    r.hRefM > 0 &&
    f.lengthKm > 0 &&
    f.widthKm > 0 &&
    (t.relation === "blaser" || t.relation === "wells-coppersmith") &&
    (!t.benchmark || Number.isInteger(t.benchmark.id)) &&
    (t.usgsEventId == null || /^[a-z]{2,10}[0-9a-z]{4,20}$/.test(t.usgsEventId))
  );
}

/** The tsunami section: engine numbers verbatim, then an independent base-MATLAB recomputation. */
export function tsunamiLines(t: MatlabTsunamiInput): string[] {
  if (!validTsunami(t)) throw new Error("Invalid tsunami scenario");
  const f = t.fault,
    r = t.result,
    c = t.relation === "blaser" ? BLASER_2010_SUBDUCTION_REVERSE : WELLS_COPPERSMITH_1994_REVERSE;
  const relationName =
    t.relation === "blaser"
      ? "Blaser et al. (2010) subduction reverse"
      : "Wells and Coppersmith (1994) reverse";
  const topDepthKm = f.centroidDepthKm - (Math.sin((f.dipDeg * Math.PI) / 180) * f.widthKm) / 2;
  const waterDepthM = f.waterDepthM ?? r.sourceDepthM;
  const b = t.benchmark;
  return [
    TSUNAMI_SECTION,
    `% ${TSUNAMI_LIMITS}`,
    "% Engine values below are copied from the Blue Intelligence tsunami panel (deterministic TypeScript), not rounded further.",
    "% NaN means the engine had no value (such as no ETOPO 2022 ocean cell).",
    `tsunamiMode = ${matlabString(t.mode)};`,
    `faultSource = ${matlabString(f.source)};`,
    `Mw = ${mNum(t.Mw)};`,
    `scalingRelation = ${matlabString(relationName)};`,
    "% Wells & Coppersmith (1994) reverse: L = 10^(-2.42 + 0.58 Mw) km, W = 10^(-1.61 + 0.41 Mw) km",
    "% Blaser et al. (2010) subduction reverse: L = 10^(-2.28 + 0.55 Mw) km, W = 10^(-1.80 + 0.45 Mw) km",
    `lengthIntercept = ${mNum(c.lengthIntercept)};`,
    `lengthSlope = ${mNum(c.lengthSlope)};`,
    `widthIntercept = ${mNum(c.widthIntercept)};`,
    `widthSlope = ${mNum(c.widthSlope)};`,
    `mu_Pa = ${mNum(SHEAR_MODULUS_PA)}; % assumed uniform rigidity, 30 GPa`,
    `g = ${mNum(GRAVITY_MPS2)};`,
    "% M0 = 10^(1.5 Mw + 9.1) N m; slip = M0 / (mu L W)",
    `engineM0_Nm = ${mNum(f.momentNm)};`,
    `engineSlip_m = ${mNum(f.slipM)};`,
    `L_km = ${mNum(f.lengthKm)};`,
    `W_km = ${mNum(f.widthKm)};`,
    `strike_deg = ${mNum(f.strikeDeg)};`,
    `dip_deg = ${mNum(f.dipDeg)};`,
    `rake_deg = ${mNum(f.rakeDeg)};`,
    `centroidDepth_km = ${mNum(f.centroidDepthKm)}; % below the seafloor`,
    `topDepth_km = ${mNum(topDepthKm)}; % rupture top below the seafloor`,
    `waterDepth_m = ${mNum(waterDepthM)}; % ETOPO 2022 at the source`,
    `sourceLat = ${mNum(f.lat)};`,
    `sourceLon = ${mNum(f.lon)};`,
    `siteLat = ${mNum(t.site.lat)};`,
    `siteLon = ${mNum(t.site.lon)};`,
    `hRef_m = ${mNum(r.hRefM)}; % reference depth convention for Green's law`,
    `enginePeakUplift_m = ${mNum(r.eta0M)};`,
    `engineTravelTime_min = ${mNum(r.travelMinutes)};`,
    `engineDistance_km = ${mNum(r.distanceKm)};`,
    `engineSpreading = ${mNum(r.spreadingFactor)};`,
    `engineShoaling = ${mNum(r.shoalingFactor)};`,
    `engineCoastalEstimate_m = ${mNum(r.offshoreAmplitudeM)};`,
    ...(b
      ? [
          "% NCEI benchmark (NOAA NCEI Global Historical Tsunami Database)",
          `benchmarkId = ${b.id};`,
          `benchmarkDate = [${mNum(b.year)}, ${mNum(b.month)}, ${mNum(b.day)}]; % year, month, day`,
          `benchmarkValidity = ${mNum(b.validity)}; % NCEI validity code (-1 erroneous ... 4 definite)`,
          `benchmarkMaxRunup_m = ${mNum(b.maxRunupM)}; % NCEI maximum water height`,
          `% Optional, same-origin relay only: nceiRunups = webread(relay + "/api/ncei-tsunamis?runupsFor=${b.id}");`,
        ]
      : ["% No NCEI benchmark is active for this scenario."]),
    ...(t.usgsEventId
      ? [
          `% Optional, same-origin relay only: quake = webread(relay + "/api/usgs-quake?eventid=${t.usgsEventId}");`,
        ]
      : []),
    "",
    "%% Tsunami recomputation in base MATLAB",
    "M0_Nm = 10^(1.5 * Mw + 9.1);",
    "Lrel_km = 10^(lengthIntercept + lengthSlope * Mw);",
    "Wrel_km = 10^(widthIntercept + widthSlope * Mw);",
    "slip_m = M0_Nm / (mu_Pa * L_km * 1000 * W_km * 1000);",
    "fprintf('Scaling: L %.6g km (relation %.6g), W %.6g km (relation %.6g), slip %.6g m (engine %.6g)\\n', L_km, Lrel_km, W_km, Wrel_km, slip_m, engineSlip_m);",
    "% Uniform slip; Okada reference = bottom edge, fault extends up-dip.",
    "dipR = dip_deg * pi / 180;",
    "bottomDepth_km = centroidDepth_km + sin(dipR) * W_km / 2;",
    "u1 = slip_m * cos(rake_deg * pi / 180);",
    "u2 = slip_m * sin(rake_deg * pi / 180);",
    "horizontalWidth_km = W_km * cos(dipR);",
    `% Uplift sampling grid identical to the engine: ${SCREENING_STRIKE_SAMPLES} along strike over [0, L], ${SCREENING_DIP_SAMPLES} across strike over [-W cos(dip), 2 W cos(dip)], plus up-dip edge points.`,
    `xs = L_km * (0:${SCREENING_STRIKE_SAMPLES - 1}) / ${SCREENING_STRIKE_SAMPLES - 1};`,
    `ys = [-horizontalWidth_km + 3 * horizontalWidth_km * (0:${SCREENING_DIP_SAMPLES - 1}) / ${SCREENING_DIP_SAMPLES - 1}, horizontalWidth_km * (1 - 10.^(-(2:5)))];`,
    "upliftGrid = NaN(numel(ys), numel(xs));",
    "for i = 1:numel(xs)",
    "    for j = 1:numel(ys)",
    "        [~, ~, uz] = okada85(xs(i), ys(j), bottomDepth_km, dip_deg, L_km, W_km, u1, u2, 0, 0.25);",
    "        upliftGrid(j, i) = uz;",
    "    end",
    "end",
    "finiteUplift = upliftGrid(isfinite(upliftGrid));",
    "peakUplift_m = max(0, max(finiteUplift));",
    "fprintf('Peak uplift (initial sea-surface height, no Kajiura filter): MATLAB %.6f m, engine %.6f m\\n', peakUplift_m, enginePeakUplift_m);",
    "rad = pi / 180;",
    "a = sin((siteLat - sourceLat) * rad / 2)^2 + cos(sourceLat * rad) * cos(siteLat * rad) * sin((siteLon - sourceLon) * rad / 2)^2;",
    `distance_km = 2 * ${mNum(EARTH_RADIUS_KM)} * asin(min(1, sqrt(a)));`,
    "c_mps = sqrt(g * waterDepth_m); % long-wave speed at the source",
    "spreading = 1;",
    "if distance_km > L_km / 2",
    "    spreading = sqrt((L_km / 2) / distance_km);",
    "end",
    "shoaling = (waterDepth_m / hRef_m)^(1/4); % Green's law",
    "coastalEstimate_m = peakUplift_m * spreading * shoaling;",
    "fprintf('Distance %.6g km (engine %.6g), wave speed at source %.6g m/s\\n', distance_km, engineDistance_km, c_mps);",
    "fprintf('Spreading %.6g (engine %.6g), Green %.6g (engine %.6g)\\n', spreading, engineSpreading, shoaling, engineShoaling);",
    "fprintf('Estimate at hRef: MATLAB %.6f m, engine %.6f m\\n', coastalEstimate_m, engineCoastalEstimate_m);",
    "fprintf('Engine shortest-path travel time on ETOPO 2022: %.6g min\\n', engineTravelTime_min);",
    "fprintf('Screening indicator only, not an official warning. Not for navigation.\\n');",
    "",
    "%% References",
    ...TSUNAMI_REFERENCES.map((ref) => `% ${ref}`),
  ];
}

/** Standalone `<place>-okada85.m`: tsunami section plus the shipped okada85 local function. */
export function buildTsunamiMatlabScript(input: {
  place: { id: string; name: string; lat: number; lon: number };
  generatedAt: string;
  tsunami: MatlabTsunamiInput;
}): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.generatedAt))
    throw new Error("Invalid generation date");
  const script = [
    "% Blue Intelligence - tsunami screening export",
    `% Generated: ${input.generatedAt}`,
    "% Not for navigation.",
    "% Runs alone in MATLAB Online (base MATLAB R2016b or later, local functions in scripts).",
    "",
    "%% Place",
    `placeName = ${matlabString(input.place.name)};`,
    `placeId = ${matlabString(input.place.id)};`,
    `relay = "${SITE_ORIGIN}";`,
    "",
    ...tsunamiLines(input.tsunami),
    "",
    OKADA85_MATLAB,
  ].join("\n");
  if (!tsunamiScriptIsRelayOnly(script)) throw new Error("Unsafe MATLAB script");
  return script;
}
export function tsunamiMatlabDownloadName(place: { id?: string; name?: string }): string {
  return `${matlabPlaceSlug(place.name ?? "") || matlabPlaceSlug(place.id ?? "") || "place"}-okada85.m`;
}
