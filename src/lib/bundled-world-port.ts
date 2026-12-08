import { withOfficialCbpPorts } from "./cbp-ports";
import { placeSnapshotPortFeatureSchema } from "./place-snapshot-schema";
import { buildPlaceSnapshot, PORT_SNAPSHOT_MAX_BYTES, type PlaceSnapshot } from "./place-snapshots";

/** The only places-v1 file this builder may write. ny-floodnet is intentionally absent. */
export const BUNDLED_WORLD_PORT_RELATIVE = "public/data/places-v1/world/port.json";
export const BUNDLED_SNAPSHOT_WRITE_ALLOWLIST = [BUNDLED_WORLD_PORT_RELATIVE] as const;
export const WORLD_PORT_SOURCE_URL =
  "https://lovable.blueintelligence.online/api/place-snapshot?preset=world&type=port";
export const MIAMI_PORT_ID = "6ddf4eef-51bd-44c2-956a-cbbe68d2e8cc";

export type BundledWorldPortSnapshot = PlaceSnapshot & {
  snapshot: PlaceSnapshot["snapshot"] & { sourceUrl: string };
};

export function assertBundledSnapshotWritable(relativePath: string): void {
  if (!(BUNDLED_SNAPSHOT_WRITE_ALLOWLIST as readonly string[]).includes(relativePath)) {
    throw new Error(`refusing to write place snapshot ${relativePath}`);
  }
}

export function buildBundledWorldPortSnapshot(
  source: unknown,
  generatedAt: string,
): { snapshot: BundledWorldPortSnapshot; text: string } {
  const snapshot = buildPlaceSnapshot(
    withOfficialCbpPorts(source),
    "port",
    "world",
    generatedAt,
  ) as BundledWorldPortSnapshot;
  snapshot.snapshot.storageScope = "bundled";
  snapshot.snapshot.sourceUrl = WORLD_PORT_SOURCE_URL;
  let text = "";
  for (let attempt = 0; attempt < 6; attempt += 1) {
    snapshot.snapshot.bytes = new TextEncoder().encode(text).length;
    text = JSON.stringify(snapshot);
    if (snapshot.snapshot.bytes === new TextEncoder().encode(text).length)
      return { snapshot, text };
  }
  throw new Error("world port snapshot byte count did not converge");
}

/** Keys already stored on a published port must keep their values. A new projected key is allowed; a licence is not. */
export function publishedPortChanges(previous: PlaceSnapshot, next: PlaceSnapshot): string[] {
  const prior = new Map(
    previous.features
      .filter((feature) => !String(feature.properties["id"]).startsWith("cbp-101-3:"))
      .map((feature) => [String(feature.properties["id"]), feature]),
  );
  const changes: string[] = [];
  for (const feature of next.features) {
    const id = String(feature.properties["id"]);
    if (id.startsWith("cbp-101-3:")) continue;
    const old = prior.get(id);
    if (!old) continue;
    if ("licence" in feature.properties) changes.push(`${id}.licence`);
    for (const [key, value] of Object.entries(old.properties)) {
      if (JSON.stringify(feature.properties[key]) !== JSON.stringify(value))
        changes.push(`${id}.${key}`);
    }
  }
  return changes;
}

export function assertBundledWorldPort(snapshot: PlaceSnapshot, byteLength: number): void {
  if (byteLength > PORT_SNAPSHOT_MAX_BYTES)
    throw new Error(`world port snapshot is ${byteLength} bytes, above ${PORT_SNAPSHOT_MAX_BYTES}`);
  if (snapshot.snapshot.bytes !== byteLength)
    throw new Error("world port snapshot byte count does not match the file");
  if (
    snapshot.snapshot.truncated !== false ||
    snapshot.snapshot.returned !== snapshot.snapshot.total ||
    snapshot.features.length !== snapshot.snapshot.total
  ) {
    throw new Error("world port snapshot must include every port");
  }
  const ids = snapshot.features.map((feature) => String(feature.properties["id"]));
  const head = ids.slice(0, 29);
  if (
    head.length !== 29 ||
    head.some((id) => !id.startsWith("cbp-101-3:")) ||
    ids.slice(29).some((id) => id.startsWith("cbp-101-3:"))
  ) {
    throw new Error("the 29 CBP ports are not at the head of the world snapshot");
  }
  for (const id of [
    "cbp-101-3:puerto-rico:san-juan",
    "cbp-101-3:virgin-islands-u-s:charlotte-amalie-st-thomas",
    "cbp-101-3:new-york:new-york",
    "cbp-101-3:new-york:new-york-newark",
  ]) {
    if (!head.includes(id)) throw new Error(`missing ${id}`);
  }
  for (const feature of snapshot.features.slice(0, 29)) {
    const parsed = placeSnapshotPortFeatureSchema.safeParse(feature);
    if (!parsed.success)
      throw new Error(`CBP feature ${String(feature.properties["id"])} failed schema`);
    if (
      feature.properties["mrgid"] !== "unavailable" ||
      feature.properties["licence"] !== "unavailable"
    ) {
      throw new Error(
        `CBP feature ${String(feature.properties["id"])} is missing unavailable identity`,
      );
    }
  }
  const miami = snapshot.features.find((feature) => feature.properties["id"] === MIAMI_PORT_ID);
  if (
    !miami ||
    miami.properties["mrgid"] !== 8456 ||
    "licence" in miami.properties ||
    miami.properties["name"] !== "Miami"
  ) {
    throw new Error("Miami published identity changed");
  }
}
