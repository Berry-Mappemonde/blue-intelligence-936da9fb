// Unified numeric fact registry for the Landfall Ledger edition.
// Bridges the AI-brief PlaceLedger without changing ai-brief.ts APIs.
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  LEDGER_SCHEMA,
  labelFrFor,
  type LedgerFact as BriefLedgerFact,
  type PlaceLedger,
  type SourceId,
} from "./ai-brief";
import type { Place } from "./places";

export type LandfallFactKind = "measured" | "computed" | "user_input" | "unavailable";

export interface LandfallFactSource {
  id: string;
  labelEn: string;
  labelFr: string;
  url?: string;
  doi?: string;
}

export interface LedgerFact {
  moduleId: string;
  factId: string;
  labelEn: string;
  labelFr: string;
  value: number | string | null;
  unit: string | null;
  kind: LandfallFactKind;
  source: LandfallFactSource;
  doi?: string;
  uncertainty?: number | null;
  timestampUtc?: string | null;
  caveatEn?: string | null;
  caveatFr?: string | null;
}

export interface LandfallLedgerState {
  placeKey: string | null;
  facts: Record<string, LedgerFact>;
}

export interface LandfallLedgerApi {
  placeKey: string | null;
  facts: LedgerFact[];
  getFact: (factId: string) => LedgerFact | undefined;
  upsertFact: (fact: LedgerFact) => void;
  removeFact: (factId: string) => void;
  clearModule: (moduleId: string) => void;
  clearAll: () => void;
  ingestFromPlaceLedger: (ledger: PlaceLedger) => void;
}

const LandfallLedgerContext = createContext<LandfallLedgerApi | null>(null);

export function placeLedgerKey(place: Pick<Place, "type" | "id">): string {
  return `${place.type}:${place.id}`;
}

const AI_STATUS_KIND: Partial<Record<string, LandfallFactKind>> = {
  observed: "measured",
  "linear-fit": "computed",
  screening: "computed",
  benchmark: "measured",
  limitation: "measured",
  "user-input": "user_input",
};

function factKey(entry: Pick<LedgerFact, "moduleId" | "factId">): string {
  return `${entry.moduleId}::${entry.factId}`;
}

function sourceFromAiBrief(sourceId: SourceId): LandfallFactSource {
  const labels: Record<string, { en: string; fr: string }> = {
    place: { en: "Selected place", fr: "Lieu sélectionné" },
    "emodnet-bathymetry": { en: "EMODnet bathymetry", fr: "Bathymétrie EMODnet" },
    "copernicus-marine": { en: "Copernicus Marine", fr: "Copernicus Marine" },
    "usgs-water": { en: "USGS Water", fr: "Eau USGS" },
    "ibtracs-noaa-ncei": { en: "IBTrACS NOAA NCEI", fr: "IBTrACS NOAA NCEI" },
    "earthscope-fdsn": { en: "EarthScope FDSN", fr: "EarthScope FDSN" },
    "unavco-gnss": { en: "UNAVCO GNSS", fr: "GNSS UNAVCO" },
    "usgs-earthquake": { en: "USGS Earthquake", fr: "Séismes USGS" },
    hydroshare: { en: "HydroShare", fr: "HydroShare" },
    scix: { en: "SciX / NASA ADS", fr: "SciX / NASA ADS" },
    floodnet: { en: "FloodNet / FieldKit", fr: "FloodNet / FieldKit" },
    "okada-1985": { en: "Okada (1985)", fr: "Okada (1985)" },
    "ncei-tsunami": { en: "NOAA NCEI tsunami database", fr: "Base tsunami NOAA NCEI" },
    "ntwc-ptwc": { en: "NOAA NTWC / PTWC", fr: "NOAA NTWC / PTWC" },
    "nws-alerts": { en: "NWS alerts", fr: "Alertes NWS" },
    "ndbc-dart": { en: "NOAA NDBC DART", fr: "Bouées DART NOAA NDBC" },
    neamthm18: { en: "NEAMTHM18", fr: "NEAMTHM18" },
    slab2: { en: "USGS Slab2", fr: "USGS Slab2" },
    "etopo-2022": { en: "NOAA ETOPO 2022", fr: "NOAA ETOPO 2022" },
  };
  const label = labels[sourceId] ?? { en: sourceId, fr: sourceId };
  return { id: sourceId, labelEn: label.en, labelFr: label.fr };
}

function kindFromAiBrief(fact: BriefLedgerFact): LandfallFactKind {
  if (fact.value === null) return "unavailable";
  const status = fact.status ?? "";
  return AI_STATUS_KIND[status] ?? "measured";
}

function moduleFromAiBrief(fact: BriefLedgerFact): string {
  if (
    fact.id.startsWith("fact:tsunami") ||
    fact.sourceId === "okada-1985" ||
    fact.sourceId === "slab2" ||
    fact.sourceId === "etopo-2022"
  ) {
    return "tsunami";
  }
  if (fact.sourceId === "usgs-water") return "water";
  if (fact.sourceId === "floodnet") return "floods";
  if (fact.sourceId === "hydroshare") return "datasets";
  if (fact.sourceId === "scix") return "papers";
  if (fact.sourceId === "emodnet-bathymetry") return "depth";
  if (fact.sourceId === "copernicus-marine" || fact.sourceId === "ibtracs-noaa-ncei")
    return "climatology";
  if (
    fact.sourceId === "earthscope-fdsn" ||
    fact.sourceId === "unavco-gnss" ||
    fact.sourceId === "usgs-earthquake"
  ) {
    return "seismic";
  }
  return "core";
}

/** Map an AI-brief ledger fact into the Landfall Ledger shape (English label kept when no French label exists). */
export function landfallFactFromAiBrief(fact: BriefLedgerFact): LedgerFact {
  const moduleId = moduleFromAiBrief(fact);
  return {
    moduleId,
    factId: fact.id,
    labelEn: fact.label,
    labelFr: fact.labelFr?.trim() || labelFrFor(fact.label) || fact.label,
    value: fact.value,
    unit: fact.unit,
    kind: kindFromAiBrief(fact),
    source: sourceFromAiBrief(fact.sourceId),
    timestampUtc: null,
  };
}

/** Convert a PlaceLedger into Landfall Ledger entries (does not mutate the input). */
export function landfallFactsFromPlaceLedger(ledger: PlaceLedger): LedgerFact[] {
  if (ledger.schema !== LEDGER_SCHEMA) return [];
  return ledger.facts.map(landfallFactFromAiBrief);
}

export function LandfallLedgerProvider({
  place,
  children,
}: {
  place: Pick<Place, "type" | "id"> | null;
  children: ReactNode;
}) {
  const placeKey = place ? placeLedgerKey(place) : null;
  const [facts, setFacts] = useState<Record<string, LedgerFact>>({});

  const upsertFact = useCallback((fact: LedgerFact) => {
    setFacts((prev) => ({ ...prev, [factKey(fact)]: fact }));
  }, []);

  const removeFact = useCallback((factId: string) => {
    setFacts((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        if (next[key]?.factId === factId) delete next[key];
      }
      return next;
    });
  }, []);

  const clearModule = useCallback((moduleId: string) => {
    setFacts((prev) => {
      const next: Record<string, LedgerFact> = {};
      for (const [key, fact] of Object.entries(prev)) {
        if (fact.moduleId !== moduleId) next[key] = fact;
      }
      return next;
    });
  }, []);

  const clearAll = useCallback(() => setFacts({}), []);

  const ingestFromPlaceLedger = useCallback((ledger: PlaceLedger) => {
    const entries = landfallFactsFromPlaceLedger(ledger);
    setFacts((prev) => {
      const next = { ...prev };
      for (const entry of entries) next[factKey(entry)] = entry;
      return next;
    });
  }, []);

  const api = useMemo<LandfallLedgerApi>(
    () => ({
      placeKey,
      facts: Object.values(facts),
      getFact: (factId) => Object.values(facts).find((f) => f.factId === factId),
      upsertFact,
      removeFact,
      clearModule,
      clearAll,
      ingestFromPlaceLedger,
    }),
    [placeKey, facts, upsertFact, removeFact, clearModule, clearAll, ingestFromPlaceLedger],
  );

  useEffect(() => {
    setFacts({});
  }, [placeKey]);

  return createElement(LandfallLedgerContext.Provider, { value: api }, children);
}

export function useLandfallLedger(): LandfallLedgerApi {
  const ctx = useContext(LandfallLedgerContext);
  if (!ctx) {
    throw new Error("useLandfallLedger must be used within LandfallLedgerProvider");
  }
  return ctx;
}

/** Optional hook for components that may render outside the provider during tests. */
export function useLandfallLedgerOptional(): LandfallLedgerApi | null {
  return useContext(LandfallLedgerContext);
}
