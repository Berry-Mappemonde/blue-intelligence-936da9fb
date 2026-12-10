// Shared CSV cell escaping utility.
// Neutralises spreadsheet formulas in external text; plain numbers (incl. negatives) stay numeric.

export function oneLine(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, " ").replace(/\t/g, " ");
}

export function escapeCsvCell(value: string): string {
  const line = oneLine(value);
  // Neutralise spreadsheet formulas in external text; plain numbers (incl. negatives) stay numeric.
  const text =
    /^[=+\-@\t\r]/.test(line) && !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(line)
      ? `'${line}`
      : line;
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Escape a value that may be a number, string, boolean, or null. */
export function escapeCsvValue(value: string | number | boolean | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Refusing to format a non-finite number");
    const text = JSON.stringify(value);
    return text === "-0" ? "0" : text;
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  return escapeCsvCell(String(value));
}

/** Escape each cell once and join them into a CSV line. */
export function csvLine(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map(escapeCsvValue).join(",");
}
