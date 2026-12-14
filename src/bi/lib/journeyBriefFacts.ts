import type { PlaceLedger, SourceId } from "@/lib/ai-brief";
import type { DataSourceId, ScienceModuleId } from "../registry/sourceRelevanceCatalog";
import { rankForJourneyContext, type JourneyContext } from "./journeyRelevance";

const CATALOG_ID: Record<SourceId, DataSourceId | ScienceModuleId> = {
  place: "coords",
  "emodnet-bathymetry": "emodnet-bathy",
  "copernicus-marine": "copernicus-cmems-cdse",
  "ibtracs-noaa-ncei": "storm-surge",
  "usgs-water": "usgs-water",
  "earthscope-fdsn": "earthscope",
  "unavco-gnss": "earthscope",
  "usgs-earthquake": "seismic",
  hydroshare: "cuahsi-hydroshare",
  scix: "nasa-scix",
  floodnet: "floodnet-nyc",
  "okada-1985": "tsunami",
  "ncei-tsunami": "tsunami",
  "ntwc-ptwc": "tsunami",
  "nws-alerts": "tsunami",
  "ndbc-dart": "noaa-dart-slab2",
  neamthm18: "neamthm18",
  slab2: "noaa-dart-slab2",
  "etopo-2022": "etopo-2022",
};

export function orderBriefFactsForJourney(
  facts: PlaceLedger["facts"],
  context: JourneyContext,
): PlaceLedger["facts"] {
  const signalStates: NonNullable<JourneyContext["signalStates"]> = {};
  for (const fact of facts) {
    // Coordinate facts establish place identity. Other rows are validated ledger observations.
    if (fact.sourceId !== "place" && fact.value !== null) {
      signalStates[CATALOG_ID[fact.sourceId]] = "measured";
    }
  }
  const ranking = rankForJourneyContext({ ...context, signalStates });
  if (!ranking) return [...facts];
  const { sources, modules } = ranking;
  const rankings = new Map([...sources, ...modules].map((entry) => [entry.id, entry]));
  const tierOrder = { primary: 0, contextual: 1, out_of_domain: 2 };
  return [...facts].sort((a, b) => {
    const first = rankings.get(CATALOG_ID[a.sourceId]);
    const second = rankings.get(CATALOG_ID[b.sourceId]);
    if (!first || !second) return Number(Boolean(second)) - Number(Boolean(first));
    return tierOrder[first.tier] - tierOrder[second.tier] || second.score - first.score;
  });
}
