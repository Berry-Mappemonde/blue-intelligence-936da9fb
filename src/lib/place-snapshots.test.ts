import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { buildPlaceSnapshot, SNAPSHOT_MAX_BYTES, SNAPSHOT_STALE_SECONDS, SNAPSHOT_TTL_SECONDS, type PlaceSnapshot } from "./place-snapshots";
import { portCoverageBbox } from "./cbp-coverage";
import { PRESETS, containsPoint, createPlace, resolvePreset, type PlaceFeature, type PlaceType, type PresetId } from "./places";
import { createBiRelay } from "./upstream-proxy.server";
import { createMemoryRelayStore } from "./relay-store";

const fixture = (id: string, lon = -66.12345678, lat = 18.45678901): PlaceFeature => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { id, name: `Place ${id}`, unnecessary: "must not ship" } });
const req = (preset = "pr-usvi", type = "marina", extra = "") => new Request(`https://app.test/api/place-snapshot?preset=${preset}&type=${type}${extra}`);

describe("bundled place snapshots", () => {
  it.each([
    ["pr-usvi", "port"], ["pr-usvi", "marina"], ["pr-usvi", "mpa"],
    ["ny-floodnet", "port"], ["ny-floodnet", "marina"], ["ny-floodnet", "mpa"],
    ["world", "port"], ["world", "marina"], ["world", "mpa"],
  ] as const)("preserves published coverage and provenance for %s/%s", (directory, type) => {
    const preset = resolvePreset(directory);
    const body = readFileSync(`public/data/places-v1/${directory}/${type}.json`);
    const data = JSON.parse(body.toString()) as PlaceSnapshot & { snapshot: { sourceUrl: string } };
    const { snapshot } = data;
    const sourceUrl = preset === "nyc" && type === "mpa"
      ? "https://lovable.blueintelligence.online/api/amp?bbox=-80%2C35%2C-66%2C47"
      : `https://lovable.blueintelligence.online/api/place-snapshot?preset=${preset}&type=${type}`;
    expect(data.type).toBe("FeatureCollection");
    expect(snapshot).toMatchObject({
      version: "places-v1", preset, placeType: type, storageScope: "bundled",
      returned: data.features.length, bytes: body.length,
      sourceUrl,
    });
    expect(body.length).toBeLessThanOrEqual(SNAPSHOT_MAX_BYTES);
    expect(snapshot.truncated).toBe(snapshot.total > snapshot.returned);
    expect(snapshot.total).toBeGreaterThanOrEqual(snapshot.returned);
    for (const feature of data.features) {
      const place = createPlace(feature, type, "list");
      const bbox = type === "port" ? portCoverageBbox(preset) : PRESETS[preset].bbox;
      expect(place && containsPoint(bbox, place.lon, place.lat)).toBe(true);
    }
  });
});

describe("light versioned place snapshots", () => {
  for (const preset of Object.keys(PRESETS) as PresetId[]) for (const type of ["port", "marina", "mpa"] as PlaceType[]) {
    it(`${preset}/${type} stays at or below 500,000 bytes`, () => {
      const [w, s, e, n] = PRESETS[preset].bbox;
      const features = Array.from({ length: 3000 }, (_, i) => ({ ...fixture(String(i), (w + e) / 2, (s + n) / 2), properties: { id: String(i), name: "large named place".repeat(10) } }));
      const result = buildPlaceSnapshot({ features }, type, preset, "2026-12-02T09:38:00.000Z");
      expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThanOrEqual(500_000);
      expect(SNAPSHOT_MAX_BYTES).toBe(500_000);
      expect(result.snapshot.truncated).toBe(true);
      expect(result.snapshot.total).toBe(3000);
      expect(result.snapshot.generatedAt).toBe("2026-12-02T09:38:00.000Z");
      expect(result.snapshot.version).toBe("places-v1");
      expect(result.features.length).toBeGreaterThan(0);
    });
  }
  it("filters data to selected preset even when the source ignores bbox", () => {
    const result = buildPlaceSnapshot({ features: [fixture("pr"), fixture("nyc", -74, 40.7)] }, "port", "nyc", "2026-12-02");
    expect(result.features.map(f => f.properties['id'])).toEqual(["nyc"]);
    expect(result.features[0]?.properties['unnecessary']).toBeUndefined();
  });
  it("projects MPA geometry but retains source anchor and bounds", () => {
    const result = buildPlaceSnapshot({ features: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[-67, 18], [-66, 19]]] }, properties: { site_id: "reserve", lat: 18.123456789, lon: -66.987654321 } }] }, "mpa", "pr-usvi", "2026-12-02");
    const f = result.features[0];
    expect(f?.geometry.type).toBe("Point");
    if (!f) throw new Error("missing projected reserve");
    expect(createPlace(f, "mpa", "list")).toMatchObject({ lat: 18.123456789, lon: -66.987654321, bbox: [-67, 18, -66, 19] });
  });
  it("returns honest no-data without fabricating a place", () => expect(buildPlaceSnapshot({ features: [] }, "port", "nyc", "2026-12-02").features).toEqual([]));
  it("refuses invalid source data", () => expect(() => buildPlaceSnapshot({ error: "outage" }, "port", "world", "2026-12-02")).toThrow());
});
describe("snapshot relay and persistent adapter boundary", () => {
  it("uses allowlisted published GETs and coalesces source reads across presets", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ features: [fixture("pr"), fixture("nyc", -74, 40.7)] }));
    const relay = createBiRelay(fetcher);
    const [pr, nyc] = await Promise.all([relay(req()), relay(req("nyc"))]);
    expect((await pr.json()).features[0].properties.id).toBe("pr");
    expect((await nyc.json()).features[0].properties.id).toBe("nyc");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("https://blueintelligence.online/api/marinas", expect.objectContaining({ method: "GET", redirect: "manual" }));
  });
  it("preserves snapshot version/date across fresh relay instances sharing storage", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ features: [fixture("pr")] }));
    const store = createMemoryRelayStore();
    const first = await (await createBiRelay(fetcher, () => 0, store)(req())).json();
    const response = await createBiRelay(fetcher, () => 1, store)(req());
    expect(response.headers.get("X-BI-Cache")).toBe("hit");
    expect((await response.json()).snapshot.generatedAt).toBe(first.snapshot.generatedAt);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each(["port", "marina", "mpa"] as const)("serves a stored %s snapshot with public cache headers on GET and HEAD", async type => {
    const store = createMemoryRelayStore();
    const snapshot = buildPlaceSnapshot({ features: [fixture("pr")] }, type, "pr-usvi", new Date(0).toISOString());
    await store.set(`places-v1:pr-usvi:${type}:`, {
      text: JSON.stringify(snapshot), status: 200, headers: [["Content-Type", "application/json"]], expires: SNAPSHOT_TTL_SECONDS * 1000,
    }, "snapshot");
    const fetcher = vi.fn<typeof fetch>();
    const relay = createBiRelay(fetcher, () => 60_000, store);
    const get = await relay(req("pr-usvi", type));
    const head = await relay(new Request(req("pr-usvi", type), { method: "HEAD" }));
    for (const response of [get, head]) {
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=86400, stale-while-revalidate=604800");
      expect(response.headers.get("X-BI-Cache")).toBe("hit");
      expect(response.headers.get("Age")).toBe("60");
    }
    expect((await get.json()).features).toEqual(snapshot.features);
    expect(await head.text()).toBe("");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("serves the last snapshot while a slow revalidation runs in the background", async () => {
    let time = 0;
    let finish!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ features: [fixture("old")] }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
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
    const fetcher = vi.fn<typeof fetch>()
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
  it.each(["preset=invalid&type=marina", "preset=world&type=invalid", "preset=world&type=port&url=https://other.test"])("rejects invalid snapshot input %s", async query => {
    const fetcher = vi.fn<typeof fetch>();
    expect((await createBiRelay(fetcher)(new Request(`https://app.test/api/place-snapshot?${query}`))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("resolves a source ID through the relay without rounding or arbitrary URLs", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ features: [fixture("one"), fixture("two")] }));
    const response = await createBiRelay(fetcher)(req("pr-usvi", "port", "&place=two"));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const result = await response.json();
    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry.coordinates).toEqual([-66.12345678, 18.45678901]);
    expect(result.features[0].properties.id).toBe("two");
  });
  it("does not cache malformed source data", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ error: "bad" }));
    const relay = createBiRelay(fetcher); await relay(req()); await relay(req()); expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("BI V3 relay properties", () => {
  const port = {
    confidence_level: "C4",
    official_evidence: { quote: "Arrival notice", url: "https://authority.example/notice", act_title: "Arrival notice", verified_at: "2026-11-30" },
    clearance_points: [{ lat: 18.4, lon: -66, coord_source: "Survey", opening_hours: "08:00–16:00", quote: "Report here.", source: "https://authority.example/desk" }],
    formalities_details: { documents: ["Passport"], fees: 0, opening_hours: "08:00–16:00", last_checked: "2026-11-30" },
    value_provenance: { clearance_points: "measured" },
    ai_disclosure: "AI assisted extraction.",
  };
  const marina = {
    confidence_level: "M2", canal_vhf: 16, tirant_eau_max_metres: 3.2, not_hydrographic_chart: true,
    places_visiteurs: 0, services_disponibles: ["Water"], value_provenance: { tirant_eau_max_metres: "measured" },
  };
  const office = {
    confidence_level: "O2", telephone: "+1 555 0100", canal_vhf: 16, opening_hours: "24/7",
    has_clearance_desk: false, official_site: "https://authority.example/office", value_provenance: { opening_hours: "user_input" },
  };
  const project = {
    confidence_level: "P2", sites: [{ name: "North Bay", lat: 18.4, lon: -66 }, { name: "South Bay", lat: 18.3, lon: -66 }],
    funder: "Foundation", period: { start: "2023", end: "2026" }, value_provenance: { sites: "computed" },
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
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ type: "FeatureCollection", features }));
    const relay = createBiRelay(fetcher);
    const response = await relay(new Request(`https://app.test${path}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    const feature = body.features.find((item: { properties: { id?: string } }) => item.properties.id === "pr");
    expect(feature.properties).toMatchObject({ ...existing, ...certified });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith(`https://blueintelligence.online${upstream}`, expect.objectContaining({ method: "GET", redirect: "manual" }));
  });
});
