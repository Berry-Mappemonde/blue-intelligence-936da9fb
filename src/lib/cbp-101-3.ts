import { readFileSync } from "node:fs";

/** Canonical citation for every plotted CBP port. The committed HTML is the 2026-12-01 eCFR renderer text. */
export const ECFR_101_3_URL =
  "https://www.ecfr.gov/current/title-19/chapter-I/part-101/section-101.3";
export const ECFR_101_3_VERSION = "2026-12-01";

export type CbpPortList = "ports-of-entry" | "service-ports";

export interface CbpListedPort {
  list: CbpPortList;
  state: string;
  name: string;
  drawbackOffice: boolean;
  limits: string;
}

function decodeCell(value: string): string {
  const text = value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCharCode(Number(digits)));
  return text.replace(/\s+/g, " ").trim();
}

function tableRows(table: string): string[][] {
  const rows: string[][] = [];
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const body = row[1];
    if (body == null) continue;
    const cells = [...body.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].flatMap((cell) =>
      cell[1] == null ? [] : [decodeCell(cell[1])],
    );
    if (cells.length) rows.push(cells);
  }
  return rows;
}

function sliceBetween(html: string, start: string, end: string): string {
  const begin = html.indexOf(start);
  if (begin < 0) throw new Error(`19 CFR 101.3 fixture is missing ${start}`);
  const finish = html.indexOf(end, begin + start.length);
  return finish < 0 ? html.slice(begin) : html.slice(begin, finish);
}

function firstTable(html: string): string {
  const match = /<table\b[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!match?.[1]) throw new Error("19 CFR 101.3 fixture is missing a table");
  return match[1];
}

/** Ports of entry in 101.3(b)(1) and service ports in 101.3(b)(2), in CFR order. */
export function parseCbpSection1013(
  html = readFileSync("src/lib/fixtures/ecfr-19-cfr-101-3.html", "utf8"),
): CbpListedPort[] {
  if (
    !html.includes("19 CFR 101.3") ||
    !html.includes(`/on/${ECFR_101_3_VERSION}/title-19/section-101.3`)
  ) {
    throw new Error("eCFR fixture is not the 2026-12-01 text of 19 CFR 101.3");
  }
  const ports: CbpListedPort[] = [];
  let state: string | null = null;
  for (const cells of tableRows(
    firstTable(sliceBetween(html, 'id="p-101.3(b)(1)"', 'id="p-101.3(b)(2)"')),
  )) {
    const label = cells[0] ?? "";
    if (cells.length === 1) {
      if (label.startsWith("+ Indicates")) continue;
      state = label;
      continue;
    }
    if (label === "Ports of entry" || state == null || !label) continue;
    const drawbackOffice = label.startsWith("+ ");
    ports.push({
      list: "ports-of-entry",
      state,
      name: drawbackOffice ? label.slice(2) : label,
      drawbackOffice,
      limits: cells[1] ?? "",
    });
  }
  state = null;
  for (const cells of tableRows(
    firstTable(sliceBetween(html, 'id="p-101.3(b)(2)"', 'id="p-101.3(c)"')),
  )) {
    if (cells.length !== 2 || cells[0] === "State") continue;
    if (cells[0]) state = cells[0];
    if (state == null) continue;
    const raw = cells[1] ?? "";
    const name = raw.endsWith(".") ? raw.slice(0, -1) : raw;
    if (!name) continue;
    ports.push({ list: "service-ports", state, name, drawbackOffice: false, limits: "" });
  }
  return ports;
}
