import { readFileSync } from "node:fs";
import { createMemoryRelayStore } from "@/lib/relay-store";
import { createHazardQuakeRelay, createNceiTsunamiRelay, createQuakeDetailRelay } from "@/lib/tsunami-relays.server";

const fixture = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const EMPTY_NCEI = JSON.stringify({ items: [], page: 1, totalPages: 1, totalItems: 0 });

export function tsunamiFetch({ nceiEvents = fixture("ncei-tsunamis-pr-usvi.json") } = {}) {
  const upstream = (body) => async () => new Response(body, { status: 200 });
  const ncei = createNceiTsunamiRelay(createMemoryRelayStore(), async (url) => new Response(String(url).includes("/runups") ? fixture("ncei-runups-1458.json") : nceiEvents));
  const hazard = createHazardQuakeRelay(createMemoryRelayStore(), upstream(fixture("usgs-quakes-hazard-pr-usvi.json")));
  const detail = createQuakeDetailRelay(createMemoryRelayStore(), upstream(fixture("usgs-quake-usc000m1w9.json")));
  return async (url) => {
    const target = String(url);
    if (target.startsWith("/data/")) return new Response(readFileSync(`public${target}`));
    const request = new Request(`https://app.test${target}`);
    if (target.startsWith("/api/ncei-tsunamis")) return ncei(request);
    if (target.startsWith("/api/usgs-quakes-hazard")) return hazard(request);
    if (target.startsWith("/api/usgs-quake?")) return detail(request);
    throw new Error(`unexpected ${target}`);
  };
}

