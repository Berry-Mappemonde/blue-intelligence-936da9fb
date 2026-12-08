import { readFileSync } from "node:fs";
import { createMemoryRelayStore } from "@/lib/relay-store";
import {
  createBulletinsRelay,
  createDartRelay,
  createNeamRelay,
} from "@/lib/tsunami-live-relays.server";
import {
  createHazardQuakeRelay,
  createNceiTsunamiRelay,
  createQuakeDetailRelay,
} from "@/lib/tsunami-relays.server";

const fixture = (name) => readFileSync(`src/lib/fixtures/${name}`, "utf8");
const EMPTY_NCEI = JSON.stringify({ items: [], page: 1, totalPages: 1, totalItems: 0 });

export const LIVE_NOW = Date.parse("2026-12-03T23:10:00Z");
export function tsunamiFetch({
  nceiEvents = fixture("ncei-tsunamis-pr-usvi.json"),
  nws = fixture("nws-alerts-active-tsunami-empty.json"),
  failNtwc = false,
  dart = {},
  neam = null,
} = {}) {
  const now = () => LIVE_NOW;
  const bulletins = createBulletinsRelay(
    createMemoryRelayStore(),
    async (u) => {
      const url = String(u);
      if (failNtwc && url.includes("/PAAQ")) return new Response("down", { status: 500 });
      if (url.startsWith("https://api.weather.gov")) return new Response(nws);
      const name = url.split("/").pop();
      return new Response(fixture(`tsunami-gov-${name}`));
    },
    now,
  );
  const darts = createDartRelay(
    createMemoryRelayStore(),
    async (u) => {
      const url = String(u);
      if (url.endsWith("/activestations.xml"))
        return new Response(fixture("ndbc-activestations-dart.xml"));
      const id = url.split("/").pop().replace(".dart", "");
      const body = dart[id];
      return body == null
        ? new Response(fixture("ndbc-41424-404.txt"), { status: 404 })
        : new Response(body);
    },
    now,
  );
  const neams = createNeamRelay(
    createMemoryRelayStore(),
    async () => new Response(neam ?? fixture("neamthm18-sanjuan-empty.json")),
    now,
  );
  const upstream = (body) => async () => new Response(body, { status: 200 });
  const ncei = createNceiTsunamiRelay(
    createMemoryRelayStore(),
    async (url) =>
      new Response(String(url).includes("/runups") ? fixture("ncei-runups-1458.json") : nceiEvents),
  );
  const quakeStore = createMemoryRelayStore();
  const hazard = createHazardQuakeRelay(
    quakeStore,
    upstream(fixture("usgs-quakes-hazard-pr-usvi.json")),
  );
  const detail = createQuakeDetailRelay(
    quakeStore,
    upstream(fixture("usgs-quake-usc000m1w9.json")),
  );
  return async (url) => {
    const target = String(url);
    if (target.startsWith("/data/")) return new Response(readFileSync(`public${target}`));
    const request = new Request(`https://app.test${target}`);
    if (target.startsWith("/api/tsunami-bulletins")) return bulletins(request);
    if (target.startsWith("/api/dart-buoys")) return darts(request);
    if (target.startsWith("/api/neamthm18")) return neams(request);
    if (target.startsWith("/api/ncei-tsunamis")) return ncei(request);
    if (target.startsWith("/api/usgs-quakes-hazard")) return hazard(request);
    if (target.startsWith("/api/usgs-quake?")) return detail(request);
    throw new Error(`unexpected ${target}`);
  };
}
