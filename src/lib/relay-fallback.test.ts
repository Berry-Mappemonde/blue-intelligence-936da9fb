import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBiRelay } from "./upstream-proxy.server";
import { createCloudRelayStore } from "./relay-store.server";
import { createStationRelay } from "./geo-relays.server";
import { createHydroShareRelay } from "./hydroshare-relay.server";
import { createUsgsProxy } from "./usgs-proxy.server";
import { createFieldKitRelay } from "./fieldkit-relay.server";
import { createSciXRelay } from "./scix-relay.server";

const catalogue = {
  type: "FeatureCollection",
  features: [{ type: "Feature", properties: { id: "p1" }, geometry: null }],
};
const funders = { funders: [{ id: "org", name: "Org" }] };
const ports = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-66.1, 18.4658] },
      properties: { id: "sju", name: "San Juan", lat: 18.4658, lon: -66.1 },
    },
  ],
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function upstreamResponse(input: unknown) {
  const path = new URL(String(input)).pathname;
  if (path === "/api/projects") return Response.json(catalogue);
  if (path === "/api/funders") return Response.json(funders);
  if (path === "/api/poe/ports") return Response.json(ports);
  return new Response("unexpected upstream", { status: 500 });
}

async function expectPublishedReads(cloud: "unset" | "failing") {
  vi.stubEnv("SUPABASE_URL", cloud === "unset" ? "" : "https://cloud.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", cloud === "unset" ? "" : "sb_secret_test-fixture");
  const storage = vi.fn<typeof fetch>(async () =>
    Response.json({ code: "unavailable" }, { status: 503 }),
  );
  vi.stubGlobal("fetch", storage);
  const upstream = vi.fn<typeof fetch>(async (input) => upstreamResponse(input));
  const relay = createBiRelay(upstream, () => 0, createCloudRelayStore());
  const projects = await relay(new Request("https://app.test/api/projects"));
  const fundersResponse = await relay(new Request("https://app.test/api/funders"));
  const places = await relay(
    new Request("https://app.test/api/place-snapshot?preset=pr-usvi&type=port"),
  );
  expect(projects.status).toBe(200);
  expect(fundersResponse.status).toBe(200);
  expect(places.status).toBe(200);
  for (const response of [projects, fundersResponse, places]) {
    expect(response.headers.get("X-BI-Cache-Scope")).toBe("process-local-fallback");
    expect(await response.clone().text()).not.toContain("UPSTREAM_UNAVAILABLE");
  }
  expect((await projects.json()).features).toEqual(catalogue.features);
  expect((await fundersResponse.json()).funders).toEqual(funders.funders);
  const snapshot = await places.json();
  const published = snapshot.features.find(
    (feature: { properties: { id?: string } }) => feature.properties.id === "sju",
  );
  expect(published).toMatchObject({
    properties: { id: "sju", name: "San Juan", lat: 18.4658, lon: -66.1 },
  });
  expect(
    snapshot.features.some((feature: { properties: { id?: string } }) =>
      String(feature.properties.id).startsWith("cbp-101-3:"),
    ),
  ).toBe(true);
  expect(snapshot.snapshot.storageScope).toBe("process-local-fallback");
  expect(upstream).toHaveBeenCalled();
  if (cloud === "unset") expect(storage).not.toHaveBeenCalled();
  const again = await relay(new Request("https://app.test/api/projects"));
  expect(again.headers.get("X-BI-Cache")).toBe("hit");
  expect(
    upstream.mock.calls.filter((call) => String(call[0]).includes("/api/projects")),
  ).toHaveLength(1);
}

describe("published relays when Cloud storage cannot be used", () => {
  it("serves projects, funders, and place snapshots when bindings are unset", async () => {
    await expectPublishedReads("unset");
  });
  it("serves the same reads when Cloud answers 503", async () => {
    await expectPublishedReads("failing");
  });
  it("keeps partner relays on the labeled memory store instead of a cache outage", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const store = createCloudRelayStore();
    const stations = await createStationRelay(
      store,
      async () => new Response("", { status: 404 }),
    )(new Request("https://app.test/api/earthscope-stations?lat=18.4&lon=-66.1"));
    expect(stations.status).toBe(200);
    expect(stations.headers.get("X-Relay-Cache-Scope")).toBe("process-local-fallback");
    expect((await stations.json()).error).toBeUndefined();
    const water = await createUsgsProxy(store, async () =>
      Response.json({ type: "FeatureCollection", features: [], links: [] }),
    )(new Request("https://app.test/api/usgs-proxy?bbox=-74.233,40.444,-74.033,40.644"));
    expect(water.status).toBe(200);
    expect(water.headers.get("X-USGS-Cache-Scope")).toBe("process-local-fallback");
    const hydro = await createHydroShareRelay(store, async () =>
      Response.json({ count: 0, next: null, results: [] }),
    )(new Request("https://app.test/api/hydroshare?preset=nyc"));
    expect(hydro.status).toBe(200);
    expect(hydro.headers.get("X-Relay-Cache-Scope")).toBe("process-local-fallback");
    const fixture = (name: string) => JSON.parse(readFileSync(`src/lib/fixtures/${name}`, "utf8"));
    const floods = await createFieldKitRelay(store, async (input) => {
      const target = String(input);
      const payload = target.endsWith("/projects/174/stations")
        ? fixture("fieldkit-project-174.json")
        : target.includes("/sensors/data/tail")
          ? fixture("fieldkit-tail-332.json")
          : fixture("fieldkit-station-332.json");
      return Response.json(payload);
    })(new Request("https://app.test/api/fieldkit?station=332"));
    expect(floods.status).toBe(200);
    expect(floods.headers.get("X-Relay-Cache-Scope")).toBe("process-local-fallback");
    expect((await floods.json()).error).toBeUndefined();
    vi.stubEnv("ADS_API_TOKEN", "test-token-not-real");
    const papers = await createSciXRelay(store, async () =>
      Response.json({
        response: {
          numFound: 1,
          docs: [
            {
              bibcode: "2020NatGe..13..120A",
              title: ["Paper"],
              author: ["Rivera, A."],
              year: "2020",
              doi: ["10.1038/s41561-020-1234-5"],
              citation_count: 4,
            },
          ],
        },
      }),
    )(new Request("https://app.test/api/scix?preset=nyc"));
    expect(papers.status).toBe(200);
    expect(papers.headers.get("X-Relay-Cache-Scope")).toBe("process-local-fallback");
    expect((await papers.json()).error).toBeUndefined();
  });
});
