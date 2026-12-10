/**
 * Re-record the Open-Meteo forcing fields served for Road Town and Port Zante when the live
 * read fails (src/lib/sargassum-demo-forcing.server.ts).
 *
 *   npx tsx scripts/record-sargassum-fields.ts
 *
 * It runs the app's own sargassum forcing relay (same 11×11 grid at 0.3°, same Open-Meteo
 * Marine + Forecast URLs, variables, units and 8 forecast days, same parsing) with an empty
 * in-memory store, and writes src/lib/fixtures/sargassum-demo-<id>.json only when both reads
 * came back live. A rate limit, timeout or any other failure writes nothing and exits 1.
 *
 * Data: Open-Meteo, CC BY 4.0 (https://open-meteo.com/en/license). A field is served for at most
 * 48 h after its first hour (00:00 UTC on the day it is fetched), so run this on judging day.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createMemoryRelayStore } from "../src/lib/relay-store.ts";
import { createSargassumForcingRelay } from "../src/lib/sargassum-relay.server.ts";
import { DEMO_FORCING_PORTS } from "../src/lib/sargassum-demo-forcing.server.ts";
import {
  FORCING_FORECAST_DAYS,
  FORCING_HALF_STEPS,
  FORCING_STEP_DEG,
  forcingGrid,
  openMeteoForecastUrl,
  openMeteoMarineUrl,
} from "../src/lib/sargassum-forcing.ts";

const LABELS: Record<string, string> = { "road-town": "Road Town", "port-zante": "Port Zante" };

export function recordedSource(lat: number, lon: number) {
  const points = forcingGrid(lat, lon);
  return {
    provider: "Open-Meteo (https://open-meteo.com)",
    licence: "CC BY 4.0 (https://open-meteo.com/en/license)",
    attribution:
      "Weather data by Open-Meteo.com. Currents: Open-Meteo Marine, MeteoFrance SMOC (Copernicus Marine Service, doi:10.48670/moi-00016). Wind: Open-Meteo Forecast, 10 m.",
    changes:
      "Hourly speed + direction converted to east/north components in m/s (parseOpenMeteoVectors: currents 'to', wind 'from'); duplicate nodes collapsed (dedupeForcingNodes). No values filled in.",
    marineHost: "https://marine-api.open-meteo.com",
    windHost: "https://api.open-meteo.com",
    marineUrl: openMeteoMarineUrl(points),
    windUrl: openMeteoForecastUrl(points),
    forecastDays: FORCING_FORECAST_DAYS,
    stepDeg: FORCING_STEP_DEG,
    halfSteps: FORCING_HALF_STEPS,
    points: points.length,
    cellSelection: "sea",
    parsedBy: "parseOpenMeteoVectors + dedupeForcingNodes",
    recordedBy: "npx tsx scripts/record-sargassum-fields.ts",
  };
}

async function main() {
  const relay = createSargassumForcingRelay(createMemoryRelayStore());
  let failed = false;
  for (const port of DEMO_FORCING_PORTS) {
    const response = await relay(
      new Request(`https://record.local/api/sargassum-forcing?lat=${port.lat}&lon=${port.lon}`),
    );
    const body = (await response.json()) as Record<string, unknown>;
    const cache = body["cache"] as { scope?: string; stale?: boolean } | undefined;
    const grid = body["grid"] as { requestedPoints?: number } | undefined;
    if (
      response.status !== 200 ||
      body["coverage"] !== true ||
      body["warning"] ||
      cache?.stale !== false ||
      cache?.scope !== "process-local" ||
      grid?.requestedPoints !== (FORCING_HALF_STEPS * 2 + 1) ** 2
    ) {
      console.error(
        `${port.id}: not recorded (HTTP ${response.status}, ${JSON.stringify(body["error"] ?? body["warning"] ?? cache)})`,
      );
      failed = true;
      continue;
    }
    const { fetchedAt, cache: _cache, ...payload } = body;
    const record = {
      id: port.id,
      label: LABELS[port.id] ?? port.id,
      lat: port.lat,
      lon: port.lon,
      fetchedAt,
      source: recordedSource(port.lat, port.lon),
      body: payload,
    };
    const file = fileURLToPath(
      new URL(`../src/lib/fixtures/sargassum-demo-${port.id}.json`, import.meta.url),
    );
    writeFileSync(file, JSON.stringify(record));
    console.log(`${port.id}: fetched ${String(fetchedAt)} -> ${file}`);
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
