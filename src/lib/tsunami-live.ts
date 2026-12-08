// Pure parsers for official tsunami products (tsunami.gov Atom/CAP, NWS alerts), NOAA NDBC DART and NEAMTHM18.
// No DOM, no eval: a minimal tag/attribute extractor for the small fixed-shape XML documents.
import { PartnerError } from "./geo-seismic";
import { haversineKm } from "./tsunami-physics";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
          )
        : (ENTITIES[e.toLowerCase()] ?? _),
    );
}
const esc = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Inner text of the first <name>…</name>, or null. */
export function tagText(xml: string, name: string): string | null {
  const m = new RegExp(`<${esc(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc(name)}>`).exec(xml);
  return m ? decodeXml(m[1]!).trim() : null;
}
export function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]!] = decodeXml(m[2]!);
  return out;
}
const iso = (value: string | null): string | null => {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};
const num = (value: string | null | undefined): number | null => {
  if (value == null || !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const nonEmpty = (v: string | null) => (v && v.trim() ? v.trim() : null);

export interface AtomLatest {
  title: string | null;
  updated: string | null;
  category: string | null;
  bulletinUrl: string | null;
  capUrl: string | null;
  lat: number | null;
  lon: number | null;
  feedTitle: string | null;
}
export function parseAtomLatest(xml: string): AtomLatest | null {
  if (!/<feed[\s>]/.test(xml))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid tsunami.gov Atom feed");
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(xml)?.[1];
  if (!entry) return null;
  const links = [...entry.matchAll(/<link\b[^>]*>/g)].map((m) => attributes(m[0]));
  const summary = tagText(entry, "summary") ?? "";
  const plain = summary.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
  return {
    title: tagText(entry, "title"),
    updated: iso(tagText(entry, "updated")),
    category: nonEmpty(/Category:\s*([^\n]*)/.exec(plain)?.[1] ?? null),
    bulletinUrl: links.find((l) => l["rel"] === "alternate")?.["href"] ?? null,
    capUrl:
      links.find((l) => l["rel"] === "related" && (l["type"] ?? "").includes("cap"))?.["href"] ??
      links.find((l) => l["rel"] === "related")?.["href"] ??
      null,
    lat: num(tagText(entry, "geo:lat")),
    lon: num(tagText(entry, "geo:long")),
    feedTitle: tagText(xml.replace(/<entry>[\s\S]*<\/entry>/, ""), "title"),
  };
}
export interface CapAlert {
  identifier: string | null;
  sent: string | null;
  status: string | null;
  msgType: string | null;
  event: string | null;
  severity: string | null;
  urgency: string | null;
  certainty: string | null;
  expires: string | null;
  senderName: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  web: string | null;
}
export function parseCap(xml: string): CapAlert {
  if (!/<alert[\s>]/.test(xml))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid CAP document");
  const info = /<info>([\s\S]*?)<\/info>/.exec(xml)?.[1] ?? "";
  const head = xml.replace(/<info>[\s\S]*<\/info>/, "");
  const t = (src: string, n: string) => nonEmpty(tagText(src, n));
  return {
    identifier: t(head, "identifier"),
    sent: iso(t(head, "sent")),
    status: t(head, "status"),
    msgType: t(head, "msgType"),
    event: t(info, "event"),
    severity: t(info, "severity"),
    urgency: t(info, "urgency"),
    certainty: t(info, "certainty"),
    expires: iso(t(info, "expires")),
    senderName: t(info, "senderName"),
    headline: t(info, "headline"),
    description: t(info, "description"),
    instruction: t(info, "instruction"),
    web: t(info, "web"),
  };
}
export interface NwsAlert {
  id: string;
  event: string | null;
  headline: string | null;
  sent: string | null;
  effective: string | null;
  expires: string | null;
  severity: string | null;
  urgency: string | null;
  certainty: string | null;
  areaDesc: string | null;
  senderName: string | null;
  instruction: string | null;
  messageType: string | null;
  link: string | null;
}
export function parseNwsAlerts(value: unknown): NwsAlert[] {
  const root = value as { type?: unknown; features?: unknown };
  if (!root || root.type !== "FeatureCollection" || !Array.isArray(root.features))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NWS alerts collection");
  return root.features.map((f) => {
    const p = ((f as { properties?: Record<string, unknown> }).properties ?? {}) as Record<
      string,
      unknown
    >;
    const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : null);
    const id = s("id");
    if (!id) throw new PartnerError("PARSE_FAILURE", 502, "NWS alert lacks an id");
    return {
      id,
      event: s("event"),
      headline: s("headline"),
      sent: s("sent"),
      effective: s("effective"),
      expires: s("expires"),
      severity: s("severity"),
      urgency: s("urgency"),
      certainty: s("certainty"),
      areaDesc: s("areaDesc"),
      senderName: s("senderName"),
      instruction: s("instruction"),
      messageType: s("messageType"),
      link: s("@id") ?? s("web"),
    };
  });
}
export const THREAT_EVENTS = ["Tsunami Warning", "Tsunami Advisory", "Tsunami Watch"];
export function capIsThreat(cap: CapAlert | null, nowMs: number): boolean {
  return (
    !!cap &&
    THREAT_EVENTS.includes(cap.event ?? "") &&
    cap.status === "Actual" &&
    (cap.expires == null || Date.parse(cap.expires) > nowMs)
  );
}
export function activeThreat(
  nws: NwsAlert[] | null,
  caps: (CapAlert | null)[],
  nowMs: number,
): boolean {
  return (
    (nws ?? []).some((a) => THREAT_EVENTS.includes(a.event ?? "")) ||
    caps.some((c) => capIsThreat(c, nowMs))
  );
}

export interface DartStation {
  id: string;
  lat: number;
  lon: number;
  name: string | null;
  owner: string | null;
  pgm: string | null;
  realtime: boolean;
}
export function parseActiveStations(xml: string): DartStation[] {
  if (!/<stations[\s>]/.test(xml))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NDBC station list");
  const out: DartStation[] = [];
  for (const m of xml.matchAll(/<station\b[^>]*\/?>/g)) {
    const a = attributes(m[0]);
    if (a["type"] !== "dart" || !/^\d{5,7}$/.test(a["id"] ?? "")) continue;
    const lat = num(a["lat"]),
      lon = num(a["lon"]);
    if (lat == null || lon == null) continue;
    out.push({
      id: a["id"]!,
      lat,
      lon,
      name: a["name"]?.trim() || null,
      owner: a["owner"] ?? null,
      pgm: a["pgm"] ?? null,
      realtime: a["dart"] === "y",
    });
  }
  return out;
}
export function nearestDart(
  stations: DartStation[],
  lat: number,
  lon: number,
  n: number,
): (DartStation & { distanceKm: number })[] {
  return stations
    .filter((s) => s.realtime)
    .map((s) => ({ ...s, distanceKm: haversineKm(lat, lon, s.lat, s.lon) }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id))
    .slice(0, n);
}
export interface DartRecord {
  time: string;
  type: number;
  heightM: number;
}
export interface DartSummary {
  latest: DartRecord | null;
  ageHours: number | null;
  mode: "event" | "standard" | null;
  stale: boolean;
  series24h: { time: string; heightM: number }[];
  records: number;
}
export const DART_STALE_HOURS = 12;
export function parseDartFile(text: string, nowMs: number): DartSummary {
  const records: DartRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const f = line.trim().split(/\s+/);
    if (f.length < 8) continue;
    const [Y, M, D, h, m, s, T, H] = f.map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (![Y, M, D, h, m, s, T, H].every(Number.isFinite) || H >= 9999) continue;
    records.push({
      time: new Date(Date.UTC(Y, M - 1, D, h, m, s)).toISOString(),
      type: T,
      heightM: H,
    });
  }
  if (!records.length && !/^#YY/m.test(text))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NDBC DART file");
  records.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const latest = records[0] ?? null;
  if (!latest)
    return { latest: null, ageHours: null, mode: null, stale: false, series24h: [], records: 0 };
  const t0 = Date.parse(latest.time),
    ageHours = (nowMs - t0) / 3600000;
  const mode = records.some(
    (r) => t0 - Date.parse(r.time) <= 6 * 3600000 && (r.type === 2 || r.type === 3),
  )
    ? "event"
    : "standard";
  const series24h = records
    .filter((r) => t0 - Date.parse(r.time) <= 24 * 3600000)
    .map((r) => ({ time: r.time, heightM: r.heightM }))
    .reverse();
  return {
    latest,
    ageHours,
    mode,
    stale: ageHours > DART_STALE_HOURS,
    series24h,
    records: records.length,
  };
}

export const NEAMTHM18_EXTENT = {
  minLon: -49.861,
  maxLon: 41.743,
  minLat: 10.192,
  maxLat: 75.844,
} as const;
export const NEAMTHM18_ATTRIBUTION =
  "NEAMTHM18 — Basili et al. (2018), INGV / TSUMAPS-NEAM, doi:10.13127/tsunami/neamthm18, CC BY 4.0";
export const NEAMTHM18_NOTE =
  "MIH at the POI represents the mean along the coast behind the POI; local maxima may reach 3–4× (NEAMTHM18 documentation).";
/** PoE in 50 years -> field prefix and INGV average return period. */
export const NEAMTHM18_POE = [
  { poe50: 0.1, prefix: "p1e_01", arpYears: 475 },
  { poe50: 0.05, prefix: "p5e_02", arpYears: 975 },
  { poe50: 0.02, prefix: "p2e_02", arpYears: 2475 },
  { poe50: 0.01, prefix: "p1e_02", arpYears: 4975 },
  // Rarer levels: low-hazard Mediterranean POIs (e.g. Marseille) report -9.9 at every level above.
  { poe50: 0.005, prefix: "p5e_03", arpYears: 9975 },
  { poe50: 0.002, prefix: "p2e_03", arpYears: 24975 },
  { poe50: 0.001, prefix: "p1e_03", arpYears: 49975 },
] as const;
export const inNeamthm18 = (lat: number, lon: number) =>
  lat >= NEAMTHM18_EXTENT.minLat &&
  lat <= NEAMTHM18_EXTENT.maxLat &&
  lon >= NEAMTHM18_EXTENT.minLon &&
  lon <= NEAMTHM18_EXTENT.maxLon;
const mih = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v !== -9.9 ? v : null;
export interface NeamPoi {
  poi: string;
  region: string | null;
  lon: number;
  lat: number;
  depthM: number | null;
  hcLink: string | null;
  distanceKm: number;
  table: {
    poe50: number;
    arpYears: number;
    meanM: number | null;
    p16M: number | null;
    p84M: number | null;
  }[];
}
export function nearestNeamPoi(value: unknown, lat: number, lon: number): NeamPoi | null {
  const root = value as { type?: unknown; features?: unknown };
  if (!root || root.type !== "FeatureCollection" || !Array.isArray(root.features))
    throw new PartnerError("PARSE_FAILURE", 502, "Invalid NEAMTHM18 response");
  let best: NeamPoi | null = null;
  for (const f of root.features) {
    const p = ((f as { properties?: Record<string, unknown> }).properties ?? {}) as Record<
      string,
      unknown
    >;
    if (
      typeof p["poi"] !== "string" ||
      typeof p["lat"] !== "number" ||
      typeof p["lon"] !== "number"
    )
      continue;
    const distanceKm = haversineKm(lat, lon, p["lat"], p["lon"]);
    if (best && distanceKm >= best.distanceKm) continue;
    best = {
      poi: p["poi"],
      region: typeof p["region"] === "string" ? p["region"] : null,
      lon: p["lon"],
      lat: p["lat"],
      depthM: typeof p["depth"] === "number" ? p["depth"] : null,
      hcLink: typeof p["hc_link"] === "string" ? p["hc_link"] : null,
      distanceKm,
      table: NEAMTHM18_POE.map((r) => ({
        poe50: r.poe50,
        arpYears: r.arpYears,
        meanM: mih(p[`${r.prefix}avg`]),
        p16M: mih(p[`${r.prefix}p16`]),
        p84M: mih(p[`${r.prefix}p84`]),
      })),
    };
  }
  return best;
}
