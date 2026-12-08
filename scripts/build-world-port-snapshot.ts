/**
 * Rebuild public/data/places-v1/world/port.json from the published port collection.
 * The upstream read is GET-only. This script's allowlist has one writable file.
 * It refuses ny-floodnet and every other places-v1 snapshot.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertBundledSnapshotWritable,
  assertBundledWorldPort,
  BUNDLED_WORLD_PORT_RELATIVE,
  buildBundledWorldPortSnapshot,
  publishedPortChanges,
  type BundledWorldPortSnapshot,
} from "../src/lib/bundled-world-port.ts";
import { PORT_COORDINATE_FIXES } from "../src/lib/port-coordinates.ts";
import { PORT_ALIAS_GROUPS } from "../src/lib/port-dedup.ts";
import type { PlaceSnapshot } from "../src/lib/place-snapshots.ts";

const PUBLISHED_PORTS_URL = "https://blueintelligence.online/api/poe/ports";
const USER_AGENT =
  "Blue-Intelligence/1.0 (read-only scientific relay; lovable.blueintelligence.online)";

async function readSource(): Promise<unknown> {
  const file = process.argv[2];
  if (file) return JSON.parse(readFileSync(file, "utf8")) as unknown;
  const response = await fetch(PUBLISHED_PORTS_URL, {
    method: "GET",
    redirect: "manual",
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
  });
  if (response.status !== 200) throw new Error(`published ports HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}

const source = await readSource();
const previous = JSON.parse(readFileSync(BUNDLED_WORLD_PORT_RELATIVE, "utf8")) as PlaceSnapshot;
const generatedAt = new Date().toISOString();
const built = buildBundledWorldPortSnapshot(source, generatedAt);
const allowed = new Set<string>();
for (const id of Object.keys(PORT_COORDINATE_FIXES)) {
  allowed.add(`${id}.lat`);
  allowed.add(`${id}.lon`);
  allowed.add(`${id}.source_bbox`);
}
for (const group of PORT_ALIAS_GROUPS) {
  for (const id of group.ids) allowed.add(`${id}.name`);
}
const previousById = new Map(
  previous.features.map((feature) => [String(feature.properties["id"]), feature]),
);
const nextById = new Map(
  built.snapshot.features.map((feature) => [String(feature.properties["id"]), feature]),
);
const changes = publishedPortChanges(previous, built.snapshot).filter((change) => {
  if (allowed.has(change)) return false;
  if (!change.endsWith(".source_urls")) return true;
  const id = change.slice(0, -".source_urls".length);
  const before = previousById.get(id)?.properties["source_urls"];
  const after = nextById.get(id)?.properties["source_urls"];
  if (!Array.isArray(before) || !Array.isArray(after)) return true;
  const kept = new Set(after.filter((url): url is string => typeof url === "string"));
  return !before.every((url) => typeof url === "string" && kept.has(url));
});
if (changes.length > 0)
  throw new Error(`published port fields changed: ${changes.slice(0, 8).join(", ")}`);
assertBundledWorldPort(built.snapshot, new TextEncoder().encode(built.text).length);
assertBundledSnapshotWritable(BUNDLED_WORLD_PORT_RELATIVE);
const target = resolve(BUNDLED_WORLD_PORT_RELATIVE);
if (!target.endsWith("/public/data/places-v1/world/port.json") || target.includes("ny-floodnet")) {
  throw new Error(`refusing to write ${target}`);
}
writeFileSync(target, built.text);
const snapshot: BundledWorldPortSnapshot["snapshot"] = built.snapshot.snapshot;
console.log(
  JSON.stringify({
    bytes: snapshot.bytes,
    total: snapshot.total,
    returned: snapshot.returned,
    truncated: snapshot.truncated,
    generatedAt: snapshot.generatedAt,
    cbpHead: built.snapshot.features.slice(0, 29).length,
  }),
);
