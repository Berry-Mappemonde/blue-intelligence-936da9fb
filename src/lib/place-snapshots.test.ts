import { describe, expect, it, vi } from "vitest";
import { buildPlaceSnapshot, SNAPSHOT_MAX_BYTES, SNAPSHOT_TTL_SECONDS } from "./place-snapshots";
import { PRESETS, createPlace, type PlaceFeature, type PlaceType, type PresetId } from "./places";
import { createBiRelay } from "./upstream-proxy.server";
import { createMemoryRelayStore } from "./relay-store";

const fixture = (id: string, lon = -66.12345678, lat = 18.45678901): PlaceFeature => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { id, name: `Place ${id}`, unnecessary: "must not ship" } });
const req = (preset = "pr-usvi", type = "marina", extra = "") => new Request(`https://app.test/api/place-snapshot?preset=${preset}&type=${type}${extra}`);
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
  it("refreshes snapshots and source indexes at the prior 300-second TTL", async () => {
    expect(SNAPSHOT_TTL_SECONDS).toBe(300);
    let time = 0;
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ features: [fixture("pr")] }));
    const relay = createBiRelay(fetcher, () => time);
    await relay(req()); time = 299999; await relay(req()); expect(fetcher).toHaveBeenCalledTimes(1);
    time = 300000; await relay(req()); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each(["preset=invalid&type=marina", "preset=world&type=invalid", "preset=world&type=port&url=https://other.test"])("rejects invalid snapshot input %s", async query => {
    const fetcher = vi.fn<typeof fetch>();
    expect((await createBiRelay(fetcher)(new Request(`https://app.test/api/place-snapshot?${query}`))).status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("resolves a source ID through the relay without rounding or arbitrary URLs", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ features: [fixture("one"), fixture("two")] }));
    const result = await (await createBiRelay(fetcher)(req("pr-usvi", "port", "&place=two"))).json();
    expect(result.features).toHaveLength(1);
    expect(result.features[0].geometry.coordinates).toEqual([-66.12345678, 18.45678901]);
    expect(result.features[0].properties.id).toBe("two");
  });
  it("does not cache malformed source data", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ error: "bad" }));
    const relay = createBiRelay(fetcher); await relay(req()); await relay(req()); expect(fetcher).toHaveBeenCalledTimes(2);
  });
});