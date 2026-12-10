// Place CSV archive. Stored-method ZIP, same writer the FAIR bundle uses.
// CSV bytes come from the module exporters. A module with no measurement is a README line.
import { placeExportStrings, type PlaceExportCopy } from "@/bi/i18n/place-exports";
import { matlabPlaceSlug } from "./matlab-export";
import { buildStoredZip, parseStoredZip } from "./zip-store";

export const PLACE_CSV_MODULES = [
  { id: "m1", file: "compound_flood.csv" },
  { id: "m6", file: "multi_hazard_synthesis.csv" },
  { id: "m8", file: "place_sediment.csv" },
  { id: "m11", file: "port_access.csv" },
  { id: "port-call", file: "port-call.csv" },
] as const;

export type PlaceCsvModuleId = (typeof PLACE_CSV_MODULES)[number]["id"];

const GENERATED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const NUMBER_CELL = /^-?(?:\d+\.\d+|\d+)$/;
const README_PATH = "README.txt";

export interface PlaceCsvBundleInput {
  placeName: string;
  generatedAt: string;
  /** A missing key has not been opened. `null` was opened and had no measurement. */
  csvByModule: Partial<Record<PlaceCsvModuleId, string | null>>;
}

export interface PlaceCsvBundleFile {
  path: string;
  text: string;
}

export interface PlaceCsvBundle {
  filename: string;
  generatedAt: string;
  zip: Uint8Array;
  files: PlaceCsvBundleFile[];
  included: PlaceCsvModuleId[];
  absent: PlaceCsvModuleId[];
  notLoaded: PlaceCsvModuleId[];
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const NON_MEASUREMENT = new Set(["absent", "limitation", "user_input", "user input", "user-input"]);

function columnIndex(header: string[], name: string): number {
  return header.findIndex((cell) => cell.trim().toLowerCase() === name);
}

/** A row tagged absent, limitation, or user input is not a measurement. */
function rowIsNotAMeasurement(header: string[], row: string[]): boolean {
  for (const name of ["tag", "kind", "status"]) {
    const index = columnIndex(header, name);
    if (index < 0) continue;
    if (NON_MEASUREMENT.has((row[index] ?? "").trim().toLowerCase())) return true;
  }
  return false;
}

/** M8 numeric columns. A site id is not a measurement. */
function isSedimentValueColumn(name: string): boolean {
  return (
    name === "turbidity" ||
    name === "discharge_m3_s" ||
    name === "ssc_mg_per_l" ||
    name === "proxy_unitless" ||
    name === "qs_t_per_day" ||
    name.startsWith("p_") ||
    name.startsWith("index_")
  );
}

/** True when a module CSV has a measurement, not only a header or empty value cells. */
export function csvHasMeasurements(csv: string | null | undefined): boolean {
  if (csv == null || !csv.trim()) return false;
  const rows = parseCsvRows(csv);
  const header = rows[0];
  if (!header || rows.length < 2) return false;
  const valueIndex = columnIndex(header, "value");
  const sediment = header
    .map((cell, index) => ({ name: cell.trim(), index }))
    .filter((column) => isSedimentValueColumn(column.name));
  for (const row of rows.slice(1)) {
    if (row.every((cell) => cell.trim() === "")) continue;
    if (rowIsNotAMeasurement(header, row)) continue;
    if (valueIndex >= 0) {
      if ((row[valueIndex] ?? "").trim() !== "") return true;
      continue;
    }
    if (sediment.some((column) => NUMBER_CELL.test((row[column.index] ?? "").trim()))) return true;
  }
  return false;
}

export function placeCsvBundleFilename(placeName: string): string {
  const slug = matlabPlaceSlug(oneLine(placeName)) || "place";
  return `place-csvs-${slug}.zip`;
}

export function buildPlaceCsvBundle(input: PlaceCsvBundleInput): PlaceCsvBundle {
  const placeName = oneLine(input.placeName);
  if (!placeName) throw new Error("Place name is empty");
  const generatedAt = assertGeneratedAt(input.generatedAt);
  const included: PlaceCsvModuleId[] = [];
  const absent: PlaceCsvModuleId[] = [];
  const notLoaded: PlaceCsvModuleId[] = [];
  const files: PlaceCsvBundleFile[] = [];
  for (const module of PLACE_CSV_MODULES) {
    if (!Object.prototype.hasOwnProperty.call(input.csvByModule, module.id)) {
      notLoaded.push(module.id);
      continue;
    }
    const raw = input.csvByModule[module.id];
    if (typeof raw === "string" && csvHasMeasurements(raw)) {
      included.push(module.id);
      files.push({ path: module.file, text: asFile(raw) });
    } else absent.push(module.id);
  }
  files.push({
    path: README_PATH,
    text: buildReadme(placeName, new Set(included), new Set(absent)),
  });
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const zip = buildStoredZip(
    files.map((file) => ({ path: file.path, data: new TextEncoder().encode(file.text) })),
    generatedAt,
  );
  const parsed = parseStoredZip(zip);
  if (parsed.entries.length !== files.length) throw new Error("ZIP entry count mismatch");
  for (const entry of parsed.entries) {
    const file = files.find((item) => item.path === entry.path);
    if (!file) throw new Error(`ZIP path mismatch: ${entry.path}`);
    if (entry.method !== 0) throw new Error(`ZIP entry is not stored: ${entry.path}`);
    if (new TextDecoder().decode(entry.data) !== file.text)
      throw new Error(`ZIP bytes mismatch for ${entry.path}`);
  }
  return {
    filename: placeCsvBundleFilename(placeName),
    generatedAt: input.generatedAt,
    zip,
    files,
    included,
    absent,
    notLoaded,
  };
}

function buildReadme(
  placeName: string,
  included: ReadonlySet<PlaceCsvModuleId>,
  absent: ReadonlySet<PlaceCsvModuleId>,
): string {
  const english = moduleBlock("en", included, absent);
  const french = moduleBlock("fr", included, absent);
  return [
    placeExportStrings.en.notForNavigation,
    placeExportStrings.fr.notForNavigation,
    "",
    `${placeExportStrings.en.placeLabel} ${placeName}`,
    `${placeExportStrings.fr.placeLabel} ${placeName}`,
    "",
    english,
    "",
    french,
    "",
    placeExportStrings.en.utf8Note,
    placeExportStrings.fr.utf8Note,
    "",
  ].join("\n");
}

function moduleBlock(
  lang: "en" | "fr",
  included: ReadonlySet<PlaceCsvModuleId>,
  absent: ReadonlySet<PlaceCsvModuleId>,
): string {
  const copy = placeExportStrings[lang];
  return PLACE_CSV_MODULES.map((module) => {
    const label = moduleLabel(copy, module.id);
    const sep = lang === "fr" ? " : " : ": ";
    if (included.has(module.id)) return `${label}${sep}${copy.present} (${module.file})`;
    if (absent.has(module.id)) return `${label}${sep}${copy.absent}`;
    return `${label}${sep}${copy.notLoaded}`;
  }).join("\n");
}

function moduleLabel(copy: PlaceExportCopy, id: PlaceCsvModuleId): string {
  if (id === "m1") return copy.moduleM1;
  if (id === "m6") return copy.moduleM6;
  if (id === "m8") return copy.moduleM8;
  if (id === "m11") return copy.moduleM11;
  return copy.modulePortCall;
}

/** Normalise line endings outside quotes. A carriage return inside a quoted cell stays. */
function asFile(text: string): string {
  let out = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (quoted) {
      out += char;
      if (char === '"') {
        if (text[index + 1] === '"') {
          out += '"';
          index += 1;
        } else quoted = false;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      out += char;
      continue;
    }
    if (char === "\r") {
      out += "\n";
      if (text[index + 1] === "\n") index += 1;
      continue;
    }
    out += char;
  }
  return out.endsWith("\n") ? out : `${out}\n`;
}

function oneLine(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function assertGeneratedAt(value: string): Date {
  if (!GENERATED_AT.test(value)) throw new Error("generatedAt must be a UTC ISO-8601 timestamp");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("generatedAt is not a real timestamp");
  return date;
}
