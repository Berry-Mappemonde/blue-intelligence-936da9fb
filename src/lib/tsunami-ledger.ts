// Deterministic tsunami facts for the AI-brief ledger. Values come only from the relays' JSON
// and the tsunami panel's engine outputs (same TypeScript code paths); missing values stay null.
import { normalizeFactValue, type LedgerFact, type SourceId } from "./ai-brief";
import { rankBenchmarks, type NceiTsunamiEvent } from "./ncei-tsunami";
import { boxQuery, studyBox } from "./tsunami-coverage";
import { inNeamthm18 } from "./tsunami-live";
import type { TsunamiPanelState } from "./tsunami-export-state";

export interface TsunamiBodies {
  ncei?: unknown;
  bulletins?: unknown;
  dart?: unknown;
  neam?: unknown;
  panel?: TsunamiPanelState | null;
}
export const NCEI_LIMITATION_START_YEAR = 1900;
/** Coastal threshold (m) whose 50/100-yr screening probability enters the ledger. */
export const LEDGER_THRESHOLD_M = 1;
const NEAM_LEDGER_ROWS = [
  { arpYears: 475, label: "ten" },
  { arpYears: 975, label: "five" },
  { arpYears: 2475, label: "two" },
  { arpYears: 4975, label: "one" },
] as const;

export function tsunamiRelayPaths(place: { lat: number; lon: number }): string[] {
  return [
    `/api/ncei-tsunamis?${boxQuery(studyBox(place.lat, place.lon))}`,
    "/api/tsunami-bulletins",
    `/api/dart-buoys?lat=${place.lat}&lon=${place.lon}&n=3`,
    ...(inNeamthm18(place.lat, place.lon)
      ? [`/api/neamthm18?lat=${place.lat}&lon=${place.lon}`]
      : []),
  ];
}

const rec = (v: unknown): Record<string, unknown> | null =>
  !!v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? normalizeFactValue(v) : null;
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v)
    ? v.flatMap((x) => {
        const r = rec(x);
        return r ? [r] : [];
      })
    : [];

/** Lowest exceedance threshold of the panel's screening curve (THRESHOLDS_M[0]). */
export const USABLE_MIN_HEIGHT_M = 0.1;
/** Usable for the empirical comparison: definite (validity 4), since 1900, max water height above the lowest curve threshold. */
export function usablePost1900(events: NceiTsunamiEvent[]): NceiTsunamiEvent[] {
  return events.filter(
    (e) =>
      e.eventValidity === 4 &&
      e.year != null &&
      e.year >= NCEI_LIMITATION_START_YEAR &&
      e.maxWaterHeight != null &&
      e.maxWaterHeight > USABLE_MIN_HEIGHT_M,
  );
}

export interface TsunamiText {
  id: string;
  sourceId: SourceId;
  text: string;
}
export function buildTsunamiFacts(bodies: TsunamiBodies): {
  facts: LedgerFact[];
  texts: TsunamiText[];
} {
  const facts: LedgerFact[] = [],
    texts: TsunamiText[] = [];
  const fact = (
    id: string,
    sourceId: SourceId,
    label: string,
    value: number | null,
    unit: LedgerFact["unit"],
    status: LedgerFact["status"],
  ) =>
    facts.push({
      id,
      sourceId,
      label,
      value: value === null ? null : normalizeFactValue(value),
      unit,
      status: value === null && status !== "out-of-coverage" ? "no-data" : status,
    });

  // NCEI benchmark: the panel's pick when it is an NCEI event, else rank 1 of the objective rule.
  const nceiBody = rec(bodies.ncei);
  const events = nceiBody ? (arr(nceiBody["events"]) as unknown as NceiTsunamiEvent[]) : [];
  const panel = bodies.panel ?? null;
  const picked =
    panel?.scenario?.benchmarkId != null
      ? (events.find((e) => e.id === panel.scenario?.benchmarkId) ?? null)
      : null;
  const bench = picked ?? rankBenchmarks(events)[0] ?? null;
  fact(
    "fact:tsunami-benchmark-runup",
    "ncei-tsunami",
    "NCEI benchmark maximum water height",
    num(bench?.maxWaterHeight),
    "m",
    "benchmark",
  );
  fact(
    "fact:tsunami-benchmark-year",
    "ncei-tsunami",
    "NCEI benchmark event year",
    num(bench?.year),
    null,
    "benchmark",
  );
  fact(
    "fact:tsunami-benchmark-validity",
    "ncei-tsunami",
    "NCEI benchmark validity code",
    num(bench?.eventValidity),
    null,
    "benchmark",
  );
  const usable = nceiBody ? usablePost1900(events) : null;
  fact(
    "fact:ncei-events-post1900",
    "ncei-tsunami",
    "NCEI definite tsunami events since nineteen hundred above the lowest threshold",
    usable ? usable.length : null,
    null,
    "limitation",
  );
  if (usable?.length === 1)
    fact(
      "fact:ncei-post1900-year",
      "ncei-tsunami",
      "Year of the only definite NCEI event since nineteen hundred",
      num(usable[0]?.year),
      null,
      "limitation",
    );

  // Regional first-order screening (Slab2 + ETOPO 2022 coverage only).
  if (panel?.covered === false) {
    fact(
      "fact:tsunami-eta0",
      "okada-1985",
      "Okada peak seafloor uplift",
      null,
      "m",
      "out-of-coverage",
    );
  } else {
    const r = panel?.scenario?.result ?? null;
    const p = (years: number) =>
      panel?.curve?.find((pt) => pt.years === years && pt.thresholdM === LEDGER_THRESHOLD_M)
        ?.probability ?? null;
    fact(
      "fact:tsunami-eta0",
      "okada-1985",
      "Okada peak seafloor uplift",
      num(r?.eta0M),
      "m",
      "screening",
    );
    fact(
      "fact:tsunami-ttt",
      "etopo-2022",
      "Shortest-path tsunami travel time",
      num(r?.travelMinutes),
      "min",
      "screening",
    );
    fact(
      "fact:tsunami-coastal-estimate",
      "okada-1985",
      "Green and spreading estimate at the reference depth",
      num(r?.offshoreAmplitudeM),
      "m",
      "screening",
    );
    fact(
      "fact:tsunami-href",
      "okada-1985",
      "Reference depth for Green law",
      num(r?.hRefM ?? panel?.hRefM),
      "m",
      "screening",
    );
    fact(
      "fact:tsunami-p50",
      "slab2",
      "Screening probability above one metre in fifty years",
      num(p(50)),
      "1",
      "screening",
    );
    fact(
      "fact:tsunami-p100",
      "slab2",
      "Screening probability above one metre in a hundred years",
      num(p(100)),
      "1",
      "screening",
    );
  }

  // Official bulletins: only the activeThreat flag becomes a number; issued text stays untrusted.
  const b = rec(bodies.bulletins);
  const threat = typeof b?.["activeThreat"] === "boolean" ? (b["activeThreat"] ? 1 : 0) : null;
  fact(
    "fact:bulletin-active-threat",
    "ntwc-ptwc",
    "Official tsunami threat flag from NTWC PTWC and NWS",
    threat,
    null,
    threat === 1 ? "active-threat" : "no-active-threat",
  );
  for (const centre of arr(b?.["centres"])) {
    const id =
      centre["id"] === "NTWC"
        ? "text:bulletin-ntwc"
        : centre["id"] === "PTWC"
          ? "text:bulletin-ptwc"
          : null;
    const headline = rec(centre["cap"])?.["headline"] ?? rec(centre["latest"])?.["title"];
    if (id && typeof headline === "string")
      texts.push({ id, sourceId: "ntwc-ptwc", text: headline });
  }
  const nwsHeadline = arr(rec(b?.["nws"])?.["alerts"])[0]?.["headline"];
  if (typeof nwsHeadline === "string")
    texts.push({ id: "text:nws-headline", sourceId: "nws-alerts", text: nwsHeadline });

  // Nearest NOAA DART buoy.
  const stations = arr(rec(bodies.dart)?.["stations"])
    .filter((s) => num(s["distanceKm"]) !== null)
    .sort((a, c) => num(a["distanceKm"])! - num(c["distanceKm"])!);
  const near = stations[0] ?? null;
  const dartStatus =
    !near || near["status"] !== "ok"
      ? "no-data"
      : near["stale"] === true
        ? "stale"
        : near["mode"] === "event"
          ? "event-mode"
          : near["mode"] === "standard"
            ? "standard-mode"
            : "no-data";
  fact(
    "fact:dart-nearest-distance",
    "ndbc-dart",
    "Nearest NOAA DART buoy distance",
    num(near?.["distanceKm"]),
    "km",
    dartStatus,
  );

  // NEAMTHM18 (Europe/Mediterranean): only reported values, never -9.9.
  const neam = rec(bodies.neam),
    poi = rec(neam?.["poi"]);
  if (neam?.["status"] === "ok" && poi) {
    const table = arr(poi["table"]);
    for (const row of NEAM_LEDGER_ROWS) {
      const mean = num(table.find((t) => t["arpYears"] === row.arpYears)?.["meanM"]);
      if (mean !== null)
        fact(
          `fact:neam-mih-${row.arpYears}`,
          "neamthm18",
          `INGV mean inundation height at ${row.label} percent in fifty years`,
          mean,
          "m",
          "regional",
        );
    }
  }
  return { facts, texts };
}
