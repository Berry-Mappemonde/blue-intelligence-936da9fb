import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createMemoryRelayStore } from "./relay-store";
import { createFieldKitRelay } from "./fieldkit-relay.server";
import {
  FIELDKIT_META_TTL,
  FIELDKIT_TAIL_TTL,
  assembleFieldKit,
  fieldKitProjectCacheKey,
  depthUnit,
  projectStation,
  projectStationIds,
  projectTail,
  stationActivity,
  tidalGaugeLink,
} from "./fieldkit";

const read = (name: string) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
const station332 = read("fieldkit-station-332.json");
const station331 = read("fieldkit-station-331.json");
const tail332 = read("fieldkit-tail-332.json");
const project174 = read("fieldkit-project-174.json");
const app = "https://app.test";
const NOW = Date.parse("2026-12-02T12:02:00.000Z");

const withoutTidalSource = (station: Record<string, unknown>) => {
  const copy = structuredClone(station) as { attributes?: { attributes?: { name?: string }[] } };
  if (copy.attributes?.attributes)
    copy.attributes.attributes = copy.attributes.attributes.filter(
      (attribute) => attribute.name !== "Tidal Data Source",
    );
  return copy;
};

describe("FieldKit tide-gauge link", () => {
  it("links station 332 only because its Tidal Data Source names USGS 01376562", () => {
    expect(tidalGaugeLink(station332)).toEqual({
      siteId: "USGS-01376562",
      siteNumber: "01376562",
      parameter: "62620",
      label: "GREAT KILLS HARBOR AT GREAT KILLS NY (01376562)",
    });
  });
  it("does not link a station that lacks Tidal Data Source metadata", () => {
    expect(tidalGaugeLink(withoutTidalSource(station332))).toBeNull();
    const { attributes: _ignored, ...noAttributes } = station332;
    expect(tidalGaugeLink(noAttributes)).toBeNull();
    const blank = structuredClone(station332);
    const row = blank.attributes.attributes.find(
      (attribute: { name: string }) => attribute.name === "Tidal Data Source",
    );
    row.stringValue = "   ";
    expect(tidalGaugeLink(blank)).toBeNull();
  });
  it("does not link a different gauge or a longer number that merely contains 01376562", () => {
    const other = structuredClone(station332);
    const row = other.attributes.attributes.find(
      (attribute: { name: string }) => attribute.name === "Tidal Data Source",
    );
    row.stringValue = "SOME OTHER HARBOR (99999999)";
    expect(tidalGaugeLink(other)).toBeNull();
    row.stringValue = "gauge 013765621 extra";
    expect(tidalGaugeLink(other)).toBeNull();
    row.name = "tidal data source";
    row.stringValue = "GREAT KILLS HARBOR AT GREAT KILLS NY (01376562)";
    expect(tidalGaugeLink(other)).toBeNull();
  });
});

describe("FieldKit series parsing", () => {
  const view332 = () =>
    assembleFieldKit(
      projectStation(station332),
      projectTail(tail332),
      projectStationIds(project174),
      NOW,
    );
  it("keeps sensor 44, a real zero, and a blank upstream unit", () => {
    const view = view332();
    expect(view.depth).toMatchObject({
      sensorId: 44,
      value: 0,
      unit: null,
      observedAt: "2026-12-02T12:00:00.000Z",
    });
    expect(depthUnit(station332)).toBeNull();
    expect(view.name).toBe("SI - Boundary Ave/ Hull Ave");
    expect(view.neighborhood).toBe("Midland Beach");
    expect(view.projectMember).toBe(true);
    expect(view.activity).toBe("active");
    expect(view.bridge?.siteNumber).toBe("01376562");
  });
  it("preserves an explicit unit and does not invent one when the field is omitted", () => {
    const stated = structuredClone(station332);
    stated.configurations.all[0].modules[0].sensors[0].unitOfMeasure = "mm";
    expect(depthUnit(stated)).toBe("mm");
    const omitted = structuredClone(station332);
    delete omitted.configurations.all[0].modules[0].sensors[0].unitOfMeasure;
    expect(depthUnit(omitted)).toBeNull();
    expect(
      projectTail({ data: [{ sensorId: 44, time: 1796212800000, last: "5" }] }).value,
    ).toBeNull();
  });
  it("selects sensor 44 by time, not a larger value from another sensor", () => {
    const tail = projectTail({
      data: [
        { sensorId: 44, time: 1796040000000, last: 8 },
        { sensorId: 99, time: 1796212900000, last: 9 },
        { sensorId: 44, time: 1796212800000, last: 1 },
      ],
    });
    expect(tail).toMatchObject({ sensorId: 44, value: 1, observedAt: "2026-12-02T12:00:00.000Z" });
  });
  it("marks station 331 inactive and dates the badge from its June 2023 record", () => {
    const view = assembleFieldKit(
      projectStation(station331),
      projectTail({ data: [] }),
      projectStationIds(project174),
      NOW,
    );
    expect(view.activity).toBe("inactive");
    expect(view.lastMeasurementDate).toBe("2023-06-01");
    expect(view.lastMeasurementKind).toBe("record");
    expect(view.depth).toMatchObject({ value: null, unit: null, observedAt: null });
    expect(view.bridge?.siteNumber).toBe("01376562");
  });
  it("uses the seven-day boundary and keeps a non-up station inactive", () => {
    const at = "2026-11-25T12:00:00.000Z";
    const boundary = Date.parse(at) + 7 * 86400000;
    expect(stationActivity("up", at, boundary)).toBe("active");
    expect(stationActivity("up", at, boundary + 1)).toBe("stale");
    expect(stationActivity("", at, boundary)).toBe("inactive");
  });
  it("a station without the tidal attribute assembles with no bridge", () => {
    const view = assembleFieldKit(
      projectStation(withoutTidalSource(station332)),
      projectTail(tail332),
      projectStationIds(project174),
      NOW,
    );
    expect(view.bridge).toBeNull();
    expect(view.depth.sensorId).toBe(44);
    expect(view.depth.unit).toBeNull();
  });
});

describe("FieldKit relay", () => {
  const urlsOf = (fetcher: ReturnType<typeof vi.fn>) =>
    fetcher.mock.calls.map((call) => String(call[0]));
  function relayWith(
    bodies: { station?: unknown; tail?: unknown; project?: unknown; status?: number },
    now = NOW,
  ) {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.method).toBe("GET");
      expect(init?.redirect).toBe("manual");
      expect(new Headers(init?.headers).get("User-Agent")).toMatch(
        /^Blue-Intelligence\/1\.0 \(read-only partner relay; lovable\.blueintelligence\.online\)$/,
      );
      expect(new Headers(init?.headers).has("Authorization")).toBe(false);
      const target = String(url);
      expect(new URL(target).origin).toBe("https://api.fieldkit.org");
      if (bodies.status && target.includes("/sensors/data/tail"))
        return new Response("nope", {
          status: bodies.status,
          headers: { Location: "https://evil.example/follow" },
        });
      const payload = target.endsWith("/projects/174/stations")
        ? (bodies.project ?? project174)
        : target.includes("/sensors/data/tail")
          ? (bodies.tail ?? tail332)
          : (bodies.station ?? station332);
      return Response.json(payload);
    });
    const store = createMemoryRelayStore();
    return {
      fetcher,
      store,
      relay: createFieldKitRelay(store, fetcher as unknown as typeof fetch, () => now),
    };
  }
  it("rejects unsafe requests before any upstream fetch", async () => {
    const fetcher = vi.fn();
    const relay = createFieldKitRelay(createMemoryRelayStore(), fetcher as unknown as typeof fetch);
    for (const [path, method, status] of [
      ["/api/fieldkit?station=332", "POST", 405],
      ["/api/fieldkit/x?station=332", "GET", 404],
      ["/api/fieldkit?station=0", "GET", 400],
      ["/api/fieldkit?station=0332", "GET", 400],
      ["/api/fieldkit?station=332&next=https://evil.example", "GET", 400],
    ] as const) {
      const response = await relay(new Request(app + path, { method }));
      expect(response.status).toBe(status);
      if (status === 405) expect(response.headers.get("Allow")).toBe("GET");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("queries the three allowlisted paths, caches metadata for 24 h and the tail for 10 min", async () => {
    let now = NOW;
    const { fetcher } = relayWith({});
    const clocked = createFieldKitRelay(
      createMemoryRelayStore(),
      fetcher as unknown as typeof fetch,
      () => now,
    );
    const first = await (await clocked(new Request(`${app}/api/fieldkit?station=332`))).json();
    expect(urlsOf(fetcher).sort()).toEqual([
      "https://api.fieldkit.org/projects/174/stations",
      "https://api.fieldkit.org/sensors/data/tail?stations=332",
      "https://api.fieldkit.org/stations/332",
    ]);
    expect(first.bridge.siteNumber).toBe("01376562");
    expect(first.depth).toMatchObject({ sensorId: 44, value: 0, unit: null });
    expect(first.cache.ttlSeconds).toBe(FIELDKIT_TAIL_TTL);
    expect(first.cache.parts.station.ttlSeconds).toBe(FIELDKIT_META_TTL);
    expect(first.cache.parts.tail.ttlSeconds).toBe(FIELDKIT_TAIL_TTL);
    expect(JSON.stringify(first)).not.toContain("evil.example");
    await clocked(new Request(`${app}/api/fieldkit?station=332`));
    expect(fetcher).toHaveBeenCalledTimes(3);
    now += FIELDKIT_TAIL_TTL * 1000 + 1;
    await clocked(new Request(`${app}/api/fieldkit?station=332`));
    expect(urlsOf(fetcher).filter((url) => url.includes("/sensors/data/tail"))).toHaveLength(2);
    expect(urlsOf(fetcher).filter((url) => url.endsWith("/stations/332"))).toHaveLength(1);
    expect(urlsOf(fetcher).filter((url) => url.endsWith("/projects/174/stations"))).toHaveLength(1);
  });
  it("returns no bridge when the station payload has no Tidal Data Source", async () => {
    const { relay } = relayWith({ station: withoutTidalSource(station332) });
    const body = await (await relay(new Request(`${app}/api/fieldkit?station=332`))).json();
    expect(body.bridge).toBeNull();
    expect(body.depth.unit).toBeNull();
    expect(body.depth.value).toBe(0);
  });
  it("serves an inactive station with its last record date", async () => {
    const { relay, store } = relayWith({ station: station331, tail: { data: [] } });
    await store.set(fieldKitProjectCacheKey, {
      text: JSON.stringify(projectStationIds(project174)),
      status: 200,
      headers: [["Content-Type", "application/json"]],
      expires: NOW + FIELDKIT_META_TTL * 1000,
    });
    const body = await (await relay(new Request(`${app}/api/fieldkit?station=331`))).json();
    expect(body.activity).toBe("inactive");
    expect(body.lastMeasurementDate).toBe("2023-06-01");
    expect(body.attribution).toBe("FloodNet / NYC community sensors via FieldKit");
    expect(body.principles).toBe("CARE");
    expect(body.projectUrl).toBe("https://www.floodnet.nyc/");
  });
  it("does not follow redirects and types a rate limit", async () => {
    const limited = relayWith({ status: 429 });
    const response = await limited.relay(new Request(`${app}/api/fieldkit?station=332`));
    expect(response.status).toBe(429);
    expect((await response.json()).error.code).toBe("RATE_LIMIT");
    expect(
      urlsOf(limited.fetcher).every((url) => url.startsWith("https://api.fieldkit.org/")),
    ).toBe(true);
    const redirected = relayWith({ status: 302 });
    expect((await redirected.relay(new Request(`${app}/api/fieldkit?station=332`))).status).toBe(
      502,
    );
    expect(urlsOf(redirected.fetcher).some((url) => url.includes("evil.example"))).toBe(false);
  });
  it("keeps FieldKit and partner APIs off the browser sources", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
      );
    const files = walk("src/bi").filter(
      (path) => /\.(jsx?|tsx?)$/.test(path) && !path.includes("__tests__"),
    );
    const offenders = files.filter((path) =>
      /api\.fieldkit\.org|api\.adsabs\.harvard\.edu|api\.scixplorer\.org|ADS_API_TOKEN|blueintelligence\.online/.test(
        readFileSync(path, "utf8"),
      ),
    );
    expect(offenders).toEqual([]);
    expect(readFileSync("src/bi/components/FloodNet.jsx", "utf8")).toContain(
      "/api/fieldkit?station=",
    );
    expect(readFileSync("src/bi/components/FloodNet.jsx", "utf8")).toContain("/api/usgs-proxy?");
    expect(readFileSync("src/lib/bi-relay-policy.ts", "utf8")).toContain('"/api/depth"');
  });
});
