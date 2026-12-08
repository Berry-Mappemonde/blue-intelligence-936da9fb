import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  buildPlaceSnapshot,
  PORT_SNAPSHOT_MAX_BYTES,
  SNAPSHOT_CACHE_GEN as PLACE_SNAPSHOT_CACHE_GEN,
  SNAPSHOT_MAX_BYTES,
  SNAPSHOT_STALE_SECONDS,
  SNAPSHOT_TTL_SECONDS,
  SNAPSHOT_VERSION,
  type PlaceSnapshot,
} from "./place-snapshots";
import { placeSnapshotPortFeatureSchema } from "./place-snapshot-schema";
import { officialCbpPortFeatures } from "./cbp-ports";
import { portCoverageBbox } from "./cbp-coverage";
import {
  assertBundledSnapshotWritable,
  assertBundledWorldPort,
  BUNDLED_SNAPSHOT_WRITE_ALLOWLIST,
  BUNDLED_WORLD_PORT_RELATIVE,
  MIAMI_PORT_ID,
} from "./bundled-world-port";
import { normalizeRelayRequest } from "./bi-relay-policy";
import {
  PRESETS,
  containsPoint,
  createPlace,
  resolvePreset,
  type PlaceFeature,
  type PlaceType,
  type PresetId,
} from "./places";
import {
  createBiRelay,
  placeSnapshotEtag,
  SNAPSHOT_CACHE_GEN,
  snapshotCacheKey,
  snapshotSourceCacheKey,
} from "./upstream-proxy.server";
import { createMemoryRelayStore, type RelayStore } from "./relay-store";

const fixture = (id: string, lon = -66.12345678, lat = 18.45678901): PlaceFeature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { id, name: `Place ${id}`, unnecessary: "must not ship" },
});
const req = (preset = "pr-usvi", type = "marina", extra = "") =>
  new Request(`https://app.test/api/place-snapshot?preset=${preset}&type=${type}${extra}`);

describe("bundled place snapshots", () => {
  it.each([
    ["pr-usvi", "port"],
    ["pr-usvi", "marina"],
    ["pr-usvi", "mpa"],
    ["ny-floodnet", "port"],
    ["ny-floodnet", "marina"],
    ["ny-floodnet", "mpa"],
    ["world", "port"],
    ["world", "marina"],
    ["world", "mpa"],
  ] as const)("preserves published coverage and provenance for %s/%s", (directory, type) => {
    const preset = resolvePreset(directory);
    const body = readFileSync(`public/data/places-v1/${directory}/${type}.json`);
    const data = JSON.parse(body.toString()) as PlaceSnapshot & { snapshot: { sourceUrl: string } };
    const { snapshot } = data;
    const sourceUrl =
      preset === "nyc" && type === "mpa"
        ? "https://lovable.blueintelligence.online/api/amp?bbox=-80%2C35%2C-66%2C47"
        : `https://lovable.blueintelligence.online/api/place-snapshot?preset=${preset}&type=${type}`;
    expect(data.type).toBe("FeatureCollection");
    expect(snapshot).toMatchObject({
      version: "places-v1",
      preset,
      placeType: type,
      storageScope: "bundled",
      returned: data.features.length,
      total: snapshot.total,
      truncated: snapshot.truncated,
      sourceUrl,
    });
    // World snapshots are ~650-880KB; use 1MB cap to allow for growth
    const byteCap = directory === "world" ? 1_000_000 : SNAPSHOT_MAX_BYTES;
    expect(body.length).toBeLessThanOrEqual(byteCap);
    expect(snapshot.truncated).toBe(snapshot.total > snapshot.returned);
    expect(snapshot.total).toBeGreaterThanOrEqual(snapshot.returned);
    for (const feature of data.features) {
      const place = createPlace(feature, type, "list");
      const bbox = type === "port" ? portCoverageBbox(preset) : PRESETS[preset].bbox;
      expect(place && containsPoint(bbox, place.lon, place.lat)).toBe(true);
    }
  });

  it("records exactly the 21 port ids in pr-usvi/port.json and each entry passes the schema", () => {
    const canonical = JSON.parse(
      readFileSync("public/data/places-v1/pr-usvi/port.json", "utf8"),
    ) as PlaceSnapshot;
    const recorded = JSON.parse(
      readFileSync("src/lib/fixtures/ports-pr-usvi-snapshot.json", "utf8"),
    ) as PlaceSnapshot & {
      features: PlaceSnapshot["features"];
    };
    const ids = (features: PlaceSnapshot["features"]) =>
      features.map((feature) => String(feature.properties["id"])).sort();
    const canonicalIds = ids(canonical.features);
    expect(canonicalIds).toHaveLength(21);
    expect(new Set(canonicalIds).size).toBe(21);
    expect(ids(recorded.features)).toEqual(canonicalIds);
    expect(recorded.features).toEqual(canonical.features);
    expect(canonical.snapshot).toMatchObject({
      version: "places-v1",
      preset: "pr-usvi",
      placeType: "port",
      total: 21,
      returned: 21,
      truncated: false,
      storageScope: "bundled",
    });
    expect(recorded.snapshot).toMatchObject({
      total: 21,
      returned: 21,
      truncated: false,
      version: "places-v1",
    });
    const publishedAt: Record<string, string> = {
      "290f4bbc-dfc2-4b0c-b7e3-7eb40b524467": "2026-08-26T10:43:01Z",
      "3b0e372f-ac80-4d85-8c14-9b4d8481dcaa": "2026-08-26T12:23:14Z",
      "999cc983-267b-4d92-9f7a-a314454d1d9c": "2026-08-26T12:23:19Z",
      "bb9f7386-5861-42c2-980d-03f8cda3d433": "2026-08-26T10:50:44Z",
      "be435370-311d-4be6-b5c3-b72a19aeb70c": "2026-08-26T12:23:13Z",
      "c4158db1-4c2a-40b6-962c-295cca96fe37": "2026-08-26T10:50:50Z",
      "c566eaa0-2787-4bf4-ba64-e1f41fa06808": "2026-08-26T12:23:16Z",
      "eaae5788-f777-4041-90bb-370360eefaa4": "2026-08-26T10:50:39Z",
    };
    for (const feature of recorded.features) {
      const parsed = placeSnapshotPortFeatureSchema.safeParse(feature);
      expect(
        parsed.success,
        parsed.success ? String(feature.properties["id"]) : JSON.stringify(parsed.error.issues),
      ).toBe(true);
      const [lon, lat] = (feature.geometry as { coordinates: [number, number] }).coordinates;
      expect(feature.properties["lon"]).toBe(lon);
      expect(feature.properties["lat"]).toBe(lat);
      expect(feature.properties["source_bbox"]).toEqual([lon, lat, lon, lat]);
      const id = String(feature.properties["id"]);
      if (id.startsWith("cbp-101-3:")) {
        expect(feature.properties["mrgid"]).toBe("unavailable");
        expect(feature.properties["licence"]).toBe("unavailable");
        expect(feature.properties["extracted_at"]).toBe("2026-12-01T00:00:00Z");
      } else {
        expect(feature.properties["extracted_at"]).toBe(publishedAt[id]);
        expect(feature.properties["licence"]).toBeUndefined();
        expect(typeof feature.properties["mrgid"]).toBe("number");
      }
    }
    const live = officialCbpPortFeatures().filter((feature) => {
      const zone = feature.properties["zone_name"];
      return zone === "Puerto Rico" || zone === "Virgin Islands, U.S.";
    });
    expect(live.map((feature) => String(feature.properties["id"])).sort()).toEqual(
      canonicalIds.filter((id) => id.startsWith("cbp-101-3:")),
    );
    expect(live).toHaveLength(13);
    for (const feature of live) {
      expect(feature.properties["mrgid"]).toBe("unavailable");
      expect(feature.properties["licence"]).toBe("unavailable");
    }
    expect(
      placeSnapshotPortFeatureSchema.safeParse({
        type: "Feature",
        geometry: { type: "Point", coordinates: [-66.1, 18.4] },
        properties: {
          id: "invented",
          lat: 18.4,
          lon: -66.1,
          name: "Invented",
          mrgid: "guessed",
          zone_name: "Puerto Rico",
          city: "Invented",
          validated: true,
          source_urls: ["https://www.ecfr.gov/current/title-19/chapter-I/part-101/section-101.3"],
          extracted_at: "2026-12-01T00:00:00Z",
          source_bbox: [-66.1, 18.4, -66.1, 18.4],
          licence: "US-PD",
          geocode_source: "interpolated",
          geocode_note: "midpoint",
          cbp_list: "ports-of-entry",
        },
      }).success,
    ).toBe(false);
  });

  it("records unavailable mrgid and licence on ny-floodnet CBP ports and the generator does not write that file", () => {
    const relative = "public/data/places-v1/ny-floodnet/port.json";
    const current = readFileSync(relative);
    const data = JSON.parse(current.toString()) as PlaceSnapshot;
    expect(data.features).toHaveLength(16);
    expect(data.snapshot).toMatchObject({
      preset: "nyc",
      total: 16,
      returned: 16,
      truncated: false,
      placeType: "port",
      storageScope: "bundled",
    });
    expect(
      data.features.some((feature) => String(feature.properties["name"]).includes("JFK")),
    ).toBe(false);
    const live = new Map(
      officialCbpPortFeatures()
        .filter((feature) => feature.properties["zone_name"] === "New York")
        .map((feature) => [String(feature.properties["id"]), feature]),
    );
    expect(live.size).toBe(16);
    for (const feature of data.features) {
      const parsed = placeSnapshotPortFeatureSchema.safeParse(feature);
      expect(
        parsed.success,
        parsed.success ? String(feature.properties["id"]) : JSON.stringify(parsed.error.issues),
      ).toBe(true);
      expect(feature.properties["mrgid"]).toBe("unavailable");
      expect(feature.properties["licence"]).toBe("unavailable");
      expect(feature).toEqual(live.get(String(feature.properties["id"])));
    }
    const probe = execFileSync(
      "python3",
      [
        "-c",
        `
import importlib.util
spec = importlib.util.spec_from_file_location("build_cbp", "scripts/build-cbp-port-coordinates.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
paths = [path.relative_to(mod.ROOT).as_posix() for path in mod.place_snapshot_write_paths()]
strings = mod.bundled_place_snapshot_strings()
if paths != ["public/data/places-v1/pr-usvi/port.json"]:
    raise SystemExit(f"write paths {paths}")
if strings != ["public/data/places-v1/pr-usvi/port.json"]:
    raise SystemExit(f"snapshot strings {strings}")
ny = mod.ROOT / "public/data/places-v1/ny-floodnet/port.json"
before = ny.read_bytes()
kept = mod.keep_published_identity(
    {"properties": {"mrgid": 12345, "name": "Albany"}},
    {"properties": {"mrgid": "unavailable", "licence": "unavailable", "name": "Albany"}},
)
if kept["properties"]["mrgid"] != 12345 or "licence" in kept["properties"]:
    raise SystemExit(f"published identity overwritten {kept}")
absent = mod.keep_published_identity(
    {"properties": {"name": "Albany"}},
    {"properties": {"mrgid": "unavailable", "licence": "unavailable", "name": "Albany"}},
)
if "mrgid" in absent["properties"] or "licence" in absent["properties"]:
    raise SystemExit(f"missing identity filled {absent}")
for preset in ("nyc", "world"):
    try:
        mod.update_region(ny, [], preset)
    except SystemExit as exc:
        if "refusing to write" not in str(exc):
            raise
    else:
        raise SystemExit("update_region wrote ny-floodnet")
try:
    mod.write_snapshot(ny, {"type": "FeatureCollection", "features": [], "snapshot": {}})
except SystemExit as exc:
    if "refusing to write" not in str(exc):
        raise
else:
    raise SystemExit("write_snapshot wrote ny-floodnet")
if ny.read_bytes() != before:
    raise SystemExit("ny-floodnet bytes changed")
print("pr-usvi-only")
print("refused-update")
print("refused-write")
`,
      ],
      { encoding: "utf8" },
    );
    expect(probe.trim().split("\n")).toEqual(["pr-usvi-only", "refused-update", "refused-write"]);
    expect(Buffer.compare(readFileSync(relative), current)).toBe(0);
  });

  it("returns every world port, with the 29 traced CBP ports still at the head", () => {
    const body = readFileSync(BUNDLED_WORLD_PORT_RELATIVE);
    const data = JSON.parse(body.toString()) as PlaceSnapshot;
    expect(body.length).toBeLessThanOrEqual(PORT_SNAPSHOT_MAX_BYTES);
    expect(SNAPSHOT_MAX_BYTES).toBe(500_000);
    assertBundledWorldPort(data, data.snapshot.bytes);
    const ids = data.features.map((feature) => String(feature.properties["id"]));
    expect(ids.slice(0, 29).sort()).toEqual(
      officialCbpPortFeatures()
        .map((feature) => String(feature.properties["id"]))
        .sort(),
    );
    expect(ids.filter((id) => id.startsWith("cbp-101-3:new-york:")).length).toBe(16);
    expect(data.snapshot).toMatchObject({
      version: "places-v1",
      preset: "world",
      placeType: "port",
      truncated: false,
      storageScope: "bundled",
      total: data.features.length,
      returned: data.features.length,
    });
    expect(data.snapshot.returned).toBe(data.snapshot.total);
    const miami = data.features.find((feature) => feature.properties["id"] === MIAMI_PORT_ID);
    const parsed = placeSnapshotPortFeatureSchema.safeParse(miami);
    expect(parsed.success).toBe(true);
    expect(miami?.properties["mrgid"]).toBe(8456);
    expect(miami?.properties["licence"]).toBeUndefined();
    expect(BUNDLED_SNAPSHOT_WRITE_ALLOWLIST).toEqual([BUNDLED_WORLD_PORT_RELATIVE]);
    expect(() => assertBundledSnapshotWritable(BUNDLED_WORLD_PORT_RELATIVE)).not.toThrow();
    expect(() =>
      assertBundledSnapshotWritable("public/data/places-v1/ny-floodnet/port.json"),
    ).toThrow(/refusing to write/);
    expect(() => assertBundledSnapshotWritable("public/data/places-v1/pr-usvi/port.json")).toThrow(
      /refusing to write/,
    );
  });
});

describe("light versioned place snapshots", () => {
  for (const preset of Object.keys(PRESETS) as PresetId[])
    for (const type of ["port", "marina", "mpa"] as PlaceType[]) {
      it(`${preset}/${type} ${type === "port" ? "returns the whole collection" : "stays at or below 500,000 bytes"}`, () => {
        const [w, s, e, n] = PRESETS[preset].bbox;
        const features = Array.from({ length: 3000 }, (_, i) => ({
          ...fixture(
            String(i),
            (w + e) / 2 + (i % 100) * 0.0001,
            (s + n) / 2 + Math.floor(i / 100) * 0.0001,
          ),
          properties: {
            id: String(i),
            name:
              type === "port" ? `large named place ${i}`.repeat(3) : "large named place".repeat(10),
          },
        }));
        const result = buildPlaceSnapshot({ features }, type, preset, "2026-12-02T09:38:00.000Z");
        const bytes = new TextEncoder().encode(JSON.stringify(result)).length;
        expect(SNAPSHOT_MAX_BYTES).toBe(500_000);
        expect(result.snapshot.total).toBe(3000);
        if (type === "port") {
          expect(bytes).toBeLessThanOrEqual(PORT_SNAPSHOT_MAX_BYTES);
          expect(result.snapshot.truncated).toBe(false);
          expect(result.snapshot.returned).toBe(3000);
        } else {
          expect(bytes).toBeLessThanOrEqual(500_000);
          expect(result.snapshot.truncated).toBe(true);
        }
        expect(result.snapshot.generatedAt).toBe("2026-12-02T09:38:00.000Z");
        expect(result.snapshot.version).toBe("places-v1");
        expect(result.features.length).toBeGreaterThan(0);
      });
    }
  it("leaves a published geocode_source off the strict port snapshot", () => {
    const result = buildPlaceSnapshot(
      {
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-80.2579786, 25.8494759] },
            properties: {
              id: MIAMI_PORT_ID,
              name: "Miami",
              mrgid: 8456,
              geocode_source: "nominatim",
              lat: 25.8494759,
              lon: -80.2579786,
            },
          },
        ],
      },
      "port",
      "world",
      "2026-12-06T21:38:35.304Z",
    );
    expect(result.features[0]?.properties["geocode_source"]).toBeUndefined();
    expect(result.features[0]?.properties["mrgid"]).toBe(8456);
    expect(result.features[0]?.properties["licence"]).toBeUndefined();
  });
  it("filters data to selected preset even when the source ignores bbox", () => {
    const result = buildPlaceSnapshot(
      { features: [fixture("pr"), fixture("nyc", -74, 40.7)] },
      "port",
      "nyc",
      "2026-12-02",
    );
    expect(result.features.map((f) => f.properties["id"])).toEqual(["nyc"]);
    expect(result.features[0]?.properties["unnecessary"]).toBeUndefined();
  });
  it("projects MPA geometry but retains source anchor and bounds", () => {
    const result = buildPlaceSnapshot(
      {
        features: [
          {
            type: "Feature",
            geometry: {
              type: "Polygon",
              coordinates: [
                [
                  [-67, 18],
                  [-66, 19],
                ],
              ],
            },
            properties: { site_id: "reserve", lat: 18.123456789, lon: -66.987654321 },
          },
        ],
      },
      "mpa",
      "pr-usvi",
      "2026-12-02",
    );
    const f = result.features[0];
    expect(f?.geometry.type).toBe("Point");
    if (!f) throw new Error("missing projected reserve");
    expect(createPlace(f, "mpa", "list")).toMatchObject({
      lat: 18.123456789,
      lon: -66.987654321,
      bbox: [-67, 18, -66, 19],
    });
  });
  it("returns honest no-data without fabricating a place", () =>
    expect(buildPlaceSnapshot({ features: [] }, "port", "nyc", "2026-12-02").features).toEqual([]));
  it("refuses invalid source data", () =>
    expect(() => buildPlaceSnapshot({ error: "outage" }, "port", "world", "2026-12-02")).toThrow());
});
describe("snapshot relay and persistent adapter boundary", () => {
  it("uses allowlisted published GETs and coalesces source reads across presets", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ features: [fixture("pr"), fixture("nyc", -74, 40.7)] }),
      );
    const relay = createBiRelay(fetcher);
    const [pr, nyc] = await Promise.all([relay(req()), relay(req("nyc"))]);
    expect((await pr.json()).features[0].properties.id).toBe("pr");
    expect((await nyc.json()).features[0].properties.id).toBe("nyc");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      "https://blueintelligence.online/api/marinas",
      expect.objectContaining({ method: "GET", redirect: "manual" }),
    );
  });
  it("preserves snapshot version/date across fresh relay instances sharing storage", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ features: [fixture("pr")] }));
    const store = createMemoryRelayStore();
    const first = await (await createBiRelay(fetcher, () => 0, store)(req())).json();
    const response = await createBiRelay(fetcher, () => 1, store)(req());
    expect(response.headers.get("X-BI-Cache")).toBe("hit");
    expect((await response.json()).snapshot.generatedAt).toBe(first.snapshot.generatedAt);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each(["port", "marina", "mpa"] as const)(
    "serves a stored %s snapshot with public cache headers on GET and HEAD",
    async (type) => {
      const store = createMemoryRelayStore();
      const snapshot = buildPlaceSnapshot(
        { features: [fixture("pr")] },
        type,
        "pr-usvi",
        new Date(0).toISOString(),
      );
      await store.set(
        snapshotCacheKey("pr-usvi", type),
        {
          text: JSON.stringify(snapshot),
          status: 200,
          headers: [["Content-Type", "application/json"]],
          expires: SNAPSHOT_TTL_SECONDS * 1000,
        },
        "snapshot",
      );
      const fetcher = vi.fn<typeof fetch>();
      const relay = createBiRelay(fetcher, () => 60_000, store);
      const get = await relay(req("pr-usvi", type));
      const head = await relay(new Request(req("pr-usvi", type), { method: "HEAD" }));
      for (const response of [get, head]) {
        expect(response.headers.get("Cache-Control")).toBe(
          "public, max-age=86400, stale-while-revalidate=604800, must-revalidate",
        );
        expect(response.headers.get("X-BI-Cache")).toBe("hit");
        expect(response.headers.get("Age")).toBe("60");
        const etag = response.headers.get("ETag") ?? "";
        expect(etag.startsWith(`"${SNAPSHOT_CACHE_GEN}-`)).toBe(true);
        expect(etag.endsWith('"')).toBe(true);
        expect(etag.startsWith("W/")).toBe(false);
      }
      expect(get.headers.get("ETag")).toBe(head.headers.get("ETag"));
      expect((await get.json()).features).toEqual(snapshot.features);
      expect(await head.text()).toBe("");
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it("serves the last snapshot while a slow revalidation runs in the background", async () => {
    let time = 0;
    let finish!: (response: Response) => void;
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ features: [fixture("old")] }))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
    const relay = createBiRelay(fetcher, () => time);
    await relay(req());
    time = SNAPSHOT_TTL_SECONDS * 1000;
    const waitUntil = vi.fn<(job: Promise<unknown>) => void>();
    const request = Object.assign(req(), { waitUntil });
    const stale = await relay(request);
    expect(stale.headers.get("X-BI-Cache")).toBe("stale");
    expect(stale.headers.get("Age")).toBe("86400");
    expect((await stale.json()).features[0].properties.id).toBe("old");
    finish(Response.json({ features: [fixture("new")] }));
    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0]?.[0];
    expect((await (await relay(req())).json()).features[0].properties.id).toBe("new");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("returns a retryable error when the stale window has elapsed and the source fails", async () => {
    let time = 0;
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ features: [fixture("old")] }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const relay = createBiRelay(fetcher, () => time);
    await relay(req());
    time = (SNAPSHOT_TTL_SECONDS + SNAPSHOT_STALE_SECONDS) * 1000;
    const response = await relay(req());
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: { retryable: true } });
  });
  it.each([
    "preset=invalid&type=marina",
    "preset=world&type=invalid",
    "preset=world&type=port&url=https://other.test",
  ])("rejects invalid snapshot input %s", async (query) => {
    const fetcher = vi.fn<typeof fetch>();
    expect(
      (await createBiRelay(fetcher)(new Request(`https://app.test/api/place-snapshot?${query}`)))
        .status,
    ).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("resolves a source ID through the relay without rounding or arbitrary URLs", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ features: [fixture("one"), fixture("two")] }),
      );
    const response = await createBiRelay(fetcher)(req("pr-usvi", "port", "&place=two"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const result = await response.json();
    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry.coordinates).toEqual([-66.12345678, 18.45678901]);
    expect(result.features[0].properties.id).toBe("two");
  });
  it("misses a snapshot stored before SNAPSHOT_CACHE_GEN and writes the generation into both cache keys", async () => {
    const keys: string[] = [];
    const memory = createMemoryRelayStore();
    const store: RelayStore = {
      scope: memory.scope,
      get: (key, kind) => {
        keys.push(`get ${key}`);
        return memory.get(key, kind);
      },
      set: async (key, entry, kind) => {
        keys.push(`set ${key}`);
        await memory.set(key, entry, kind);
      },
    };
    const stale = buildPlaceSnapshot(
      { features: [fixture("stale-published", -10, 10)] },
      "port",
      "world",
      "2026-12-06T14:36:48.163Z",
    );
    await memory.set(
      "places-v1:world:port:",
      {
        text: JSON.stringify(stale),
        status: 200,
        headers: [["Content-Type", "application/json"]],
        expires: 10_000,
      },
      "snapshot",
    );
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ features: [fixture("published", -66.1, 18.4)] }));
    const relay = createBiRelay(fetcher, () => 0, store);
    const response = await relay(req("world", "port"));
    expect(response.headers.get("X-BI-Cache")).toBe("miss");
    const body = await response.json();
    const ids = body.features.map(
      (feature: { properties: { id: string } }) => feature.properties.id,
    );
    expect(ids.filter((id: string) => id.startsWith("cbp-101-3:"))).toHaveLength(29);
    expect(ids.slice(0, 29).every((id: string) => id.startsWith("cbp-101-3:"))).toBe(true);
    expect(ids).toEqual(
      expect.arrayContaining([
        "cbp-101-3:puerto-rico:san-juan",
        "cbp-101-3:virgin-islands-u-s:charlotte-amalie-st-thomas",
        "cbp-101-3:new-york:new-york",
        "cbp-101-3:new-york:new-york-newark",
      ]),
    );
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThanOrEqual(
      SNAPSHOT_MAX_BYTES,
    );
    expect(snapshotCacheKey("world", "port")).toBe(
      `${SNAPSHOT_CACHE_GEN}:${SNAPSHOT_VERSION}:world:port:`,
    );
    expect(snapshotCacheKey("world", "port")).not.toBe("places-v1:world:port:");
    expect(keys).toContain(`get ${snapshotCacheKey("world", "port")}`);
    expect(keys).toContain(`set ${snapshotCacheKey("world", "port")}`);
    expect(keys).toContain(`set ${snapshotSourceCacheKey("/api/poe/ports", "")}`);
    expect(
      keys.some(
        (key) => key.includes("places-v1:world:port:") && !key.includes(SNAPSHOT_CACHE_GEN),
      ),
    ).toBe(false);
    const hit = await relay(req("world", "port"));
    expect(hit.headers.get("X-BI-Cache")).toBe("hit");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("accepts gen, puts it in a strong ETag, and answers 304 when If-None-Match matches", async () => {
    expect(SNAPSHOT_CACHE_GEN).toBe(PLACE_SNAPSHOT_CACHE_GEN);
    const accepted = normalizeRelayRequest(
      new Request(
        `https://app.test/api/place-snapshot?preset=world&type=port&place=cbp-101-3:puerto-rico:san-juan&gen=${SNAPSHOT_CACHE_GEN}`,
      ),
    );
    expect(accepted.params.get("gen")).toBe(SNAPSHOT_CACHE_GEN);
    expect(normalizeRelayRequest(req()).params.has("gen")).toBe(false);
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ features: [fixture("pr")] }));
    const rejected = await createBiRelay(vi.fn<typeof fetch>())(
      new Request("https://app.test/api/place-snapshot?preset=world&type=port&gen=../bad"),
    );
    expect(rejected.status).toBe(400);
    const relay = createBiRelay(fetcher, () => 0);
    const url = `https://app.test/api/place-snapshot?preset=pr-usvi&type=marina&gen=${SNAPSHOT_CACHE_GEN}`;
    const first = await relay(new Request(url));
    const body = await first.text();
    const etag = first.headers.get("ETag");
    expect(first.status).toBe(200);
    expect(etag).toBe(placeSnapshotEtag(body));
    expect(etag).toContain(SNAPSHOT_CACHE_GEN);
    expect(placeSnapshotEtag(body)).not.toBe(placeSnapshotEtag(body, `${SNAPSHOT_CACHE_GEN}-next`));
    const notModified = await relay(new Request(url, { headers: { "If-None-Match": etag ?? "" } }));
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("ETag")).toBe(etag);
    expect(notModified.headers.get("Cache-Control")).toBe(
      "public, max-age=86400, stale-while-revalidate=604800, must-revalidate",
    );
    expect(await notModified.text()).toBe("");
    const listed = await relay(
      new Request(url, { headers: { "If-None-Match": `W/${etag}, "other"` } }),
    );
    expect(listed.status).toBe(304);
    const mismatch = await relay(
      new Request(url, { headers: { "If-None-Match": `"${SNAPSHOT_CACHE_GEN}-not-the-body"` } }),
    );
    expect(mismatch.status).toBe(200);
    const otherGen = await relay(req("pr-usvi", "marina", "&gen=other-gen"));
    expect(otherGen.headers.get("X-BI-Cache")).toBe("hit");
    expect(otherGen.headers.get("ETag")).toBe(etag);
    expect(String(fetcher.mock.calls[0]?.[0])).not.toContain("gen=");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not cache malformed source data", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ error: "bad" }));
    const relay = createBiRelay(fetcher);
    await relay(req());
    await relay(req());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("BI V3 relay properties", () => {
  const port = {
    confidence_level: "C4",
    official_evidence: {
      quote: "Arrival notice",
      url: "https://authority.example/notice",
      act_title: "Arrival notice",
      verified_at: "2026-11-30",
    },
    clearance_points: [
      {
        lat: 18.4,
        lon: -66,
        coord_source: "Survey",
        opening_hours: "08:00–16:00",
        quote: "Report here.",
        source: "https://authority.example/desk",
      },
    ],
    formalities_details: {
      documents: ["Passport"],
      fees: 0,
      opening_hours: "08:00–16:00",
      last_checked: "2026-11-30",
    },
    value_provenance: { clearance_points: "measured" },
    ai_disclosure: "AI assisted extraction.",
  };
  const marina = {
    confidence_level: "M2",
    canal_vhf: 16,
    tirant_eau_max_metres: 3.2,
    not_hydrographic_chart: true,
    places_visiteurs: 0,
    services_disponibles: ["Water"],
    value_provenance: { tirant_eau_max_metres: "measured" },
  };
  const office = {
    confidence_level: "O2",
    telephone: "+1 555 0100",
    canal_vhf: 16,
    opening_hours: "24/7",
    has_clearance_desk: false,
    official_site: "https://authority.example/office",
    value_provenance: { opening_hours: "user_input" },
  };
  const project = {
    confidence_level: "P2",
    sites: [
      { name: "North Bay", lat: 18.4, lon: -66 },
      { name: "South Bay", lat: 18.3, lon: -66 },
    ],
    funder: "Foundation",
    period: { start: "2023", end: "2026" },
    value_provenance: { sites: "computed" },
  };

  it.each([
    ["/api/place-snapshot?preset=pr-usvi&type=port", "/api/poe/ports", port],
    ["/api/place-snapshot?preset=pr-usvi&type=marina", "/api/marinas", marina],
    ["/api/marinas?limit=1", "/api/marinas", marina],
    ["/api/capitaineries", "/api/capitaineries", office],
    ["/api/projects", "/api/projects", project],
  ])("retains certified and existing data through %s", async (path, upstream, certified) => {
    const existing = { id: "pr", name: "Legacy name", website: "https://example.test/" };
    const features = [{ ...fixture("pr"), properties: { ...existing, ...certified } }];
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ type: "FeatureCollection", features }));
    const relay = createBiRelay(fetcher);
    const response = await relay(new Request(`https://app.test${path}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    const feature = body.features.find(
      (item: { properties: { id?: string } }) => item.properties.id === "pr",
    );
    expect(feature.properties).toMatchObject({ ...existing, ...certified });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(
      `https://blueintelligence.online${upstream}`,
      expect.objectContaining({ method: "GET", redirect: "manual" }),
    );
  });
});
