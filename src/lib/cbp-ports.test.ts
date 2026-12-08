import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ECFR_101_3_URL as PARSED_ECFR_URL, parseCbpSection1013 } from "./cbp-101-3";
import {
  ECFR_101_3_URL,
  cbpPortId,
  officialCbpPortFeatures,
  plottedCbpPorts,
  unplottedCbpPorts,
} from "./cbp-ports";
import { PORT_COVERAGE_PAD_DEG, portCoverageBbox, presetCameraBounds } from "./cbp-coverage";
import { buildPlaceSnapshot, SNAPSHOT_CACHE_GEN, type PlaceSnapshot } from "./place-snapshots";
import { placeSnapshotPortFeatureSchema } from "./place-snapshot-schema";
import { createBiRelay } from "./upstream-proxy.server";
import { PRESETS, containsPoint, parsePlaceLink } from "./places";
import { bviOfficialSourceUrls } from "./bvi-port-sources";

const ports = plottedCbpPorts();
const features = officialCbpPortFeatures();
const byName = (state: string, name: string) =>
  features.find(
    (feature) => feature.properties["zone_name"] === state && feature.properties["name"] === name,
  );
const readSnapshot = (directory: string) =>
  JSON.parse(readFileSync(`public/data/places-v1/${directory}/port.json`, "utf8")) as PlaceSnapshot;
const httpsUrl = (value: unknown) => typeof value === "string" && value.startsWith("https://");

describe("official CBP port coordinates", () => {
  it("plots every Puerto Rico and U.S. Virgin Islands port of entry inside the preset", () => {
    const expected = parseCbpSection1013().filter(
      (port) =>
        port.list === "ports-of-entry" &&
        (port.state === "Puerto Rico" || port.state === "Virgin Islands, U.S."),
    );
    expect(expected).toHaveLength(13);
    for (const port of expected) {
      const feature = byName(port.state, port.name);
      expect(feature, port.name).toBeTruthy();
      expect(feature?.properties["limits"] ?? "").toBe(port.limits);
      expect(feature?.properties["lat"]).toBe(
        ports.find((item) => item.state === port.state && item.name === port.name)?.lat,
      );
      expect(feature?.properties["lon"]).toBe(
        ports.find((item) => item.state === port.state && item.name === port.name)?.lon,
      );
      const lon = Number(feature?.properties["lon"]);
      const lat = Number(feature?.properties["lat"]);
      expect(containsPoint(PRESETS["pr-usvi"].bbox, lon, lat)).toBe(true);
    }
    expect(PRESETS["pr-usvi"].en).toBe("Puerto Rico + US Virgin Islands");
    expect(PRESETS["pr-usvi"].bbox).toEqual([-68.5, 17, -62.5, 19.5]);
  });

  it("plots every New York port of entry and leaves JFK unplotted", () => {
    const expected = parseCbpSection1013().filter(
      (port) => port.list === "ports-of-entry" && port.state === "New York",
    );
    expect(expected).toHaveLength(15);
    for (const port of expected) {
      expect(byName("New York", port.name)?.properties["id"]).toBe(
        cbpPortId("New York", port.name),
      );
    }
    expect(byName("New York", "New York/Newark")?.properties["cbp_list"]).toBe("service-ports");
    expect(features.some((feature) => feature.properties["name"] === "JFK")).toBe(false);
    expect(unplottedCbpPorts()).toEqual([
      expect.objectContaining({ state: "New York", name: "JFK" }),
    ]);
    expect(unplottedCbpPorts()[0]?.reason).toContain("publishes no coordinates");
    expect(byName("New York", "New York")?.properties["drawback_office"]).toBe(true);
  });

  it("gives every plotted port an official https source", () => {
    expect(ECFR_101_3_URL).toBe(PARSED_ECFR_URL);
    for (const feature of features) {
      const urls = feature.properties["source_urls"];
      expect(Array.isArray(urls)).toBe(true);
      expect(urls).toContain(ECFR_101_3_URL);
      expect((urls as unknown[]).every(httpsUrl)).toBe(true);
      expect(String(feature.properties["geocode_source"] || "")).not.toMatch(/nominatim/i);
      expect(String(feature.properties["geocode_note"] || "")).toContain(
        "19 CFR 101.3 does not publish coordinates",
      );
    }
  });

  it("keeps Puerto Rico and the U.S. Virgin Islands ports in the regional snapshot", () => {
    const snapshot = readSnapshot("pr-usvi");
    for (const name of [
      "San Juan",
      "Aguadilla",
      "Charlotte Amalie, St. Thomas",
      "Frederiksted, St. Croix",
      "Cruz Bay, St. John",
      "Christiansted, St. Croix",
    ]) {
      const feature = snapshot.features.find((item) => item.properties["name"] === name);
      const lon = Number(feature?.properties["lon"]);
      const lat = Number(feature?.properties["lat"]);
      expect(feature, name).toBeTruthy();
      expect(containsPoint(PRESETS["pr-usvi"].bbox, lon, lat)).toBe(true);
    }
  });

  it("keeps the New York opening view on the FloodNet box and the port frame on the state ports", () => {
    const camera = presetCameraBounds("nyc");
    expect(camera.fit).toEqual(PRESETS.nyc.bbox);
    expect(camera.fit).toEqual([-74.35, 40.35, -73.55, 41.05]);
    const pad = PORT_COVERAGE_PAD_DEG;
    const ny = ports.filter((port) => port.state === "New York");
    const west = Math.min(camera.fit[0], ...ny.map((port) => port.lon)) - pad;
    const south = Math.min(camera.fit[1], ...ny.map((port) => port.lat)) - pad;
    const east = Math.max(camera.fit[2], ...ny.map((port) => port.lon)) + pad;
    const north = Math.max(camera.fit[3], ...ny.map((port) => port.lat)) + pad;
    expect(portCoverageBbox("nyc")).toEqual([west, south, east, north]);
    expect(presetCameraBounds("pr-usvi")).toEqual({
      fit: PRESETS["pr-usvi"].bbox,
      max: PRESETS["pr-usvi"].bbox,
    });
    const coverage = portCoverageBbox("nyc");
    for (const port of ports.filter((port) => port.state === "New York")) {
      expect(containsPoint(coverage, port.lon, port.lat)).toBe(true);
    }
    expect(containsPoint(coverage, PRESETS.nyc.bbox[0], PRESETS.nyc.bbox[1])).toBe(true);
    expect(containsPoint(coverage, PRESETS.nyc.bbox[2], PRESETS.nyc.bbox[3])).toBe(true);
    expect(coverage[0]).toBeLessThan(-78);
    const albany = byName("New York", "Albany");
    expect(
      buildPlaceSnapshot(
        { features: albany ? [albany] : [] },
        "port",
        "nyc",
        "2026-12-06T00:00:00.000Z",
      ).features,
    ).toHaveLength(1);
    expect(
      buildPlaceSnapshot(
        { features: albany ? [albany] : [] },
        "marina",
        "nyc",
        "2026-12-06T00:00:00.000Z",
      ).features,
    ).toHaveLength(0);
  });

  it("stores the CFR ports and a source link on every regional port", () => {
    const pr = readSnapshot("pr-usvi");
    const ny = readSnapshot("ny-floodnet");
    for (const name of [
      "Aguadilla",
      "San Juan",
      "Charlotte Amalie, St. Thomas",
      "Frederiksted, St. Croix",
    ]) {
      expect(pr.features.some((feature) => feature.properties["name"] === name)).toBe(true);
    }
    expect(ny.features.map((feature) => feature.properties["name"]).sort()).toEqual([
      "Albany",
      "Alexandria Bay",
      "Buffalo-Niagara Falls",
      "Cape Vincent",
      "Champlain-Rouses Point",
      "Clayton",
      "Massena",
      "New York",
      "New York/Newark",
      "Ogdensburg",
      "Oswego",
      "Rochester",
      "Sodus Point",
      "Syracuse",
      "Trout River",
      "Utica",
    ]);
    for (const snapshot of [pr, ny]) {
      for (const feature of snapshot.features) {
        const urls = feature.properties["source_urls"];
        expect(
          Array.isArray(urls) && urls.length > 0 && urls.every(httpsUrl),
          String(feature.properties["name"]),
        ).toBe(true);
      }
    }
    expect(
      pr.features.find((feature) => feature.properties["name"] === "Road Bay")?.properties[
        "source_urls"
      ],
    ).toEqual(["https://www.gov.uk/foreign-travel-advice/anguilla/entry-requirements"]);
    expect(
      bviOfficialSourceUrls(
        "Soper’s Hole Dock / West End Ferry Terminal",
        "British Virgin Islands",
      )?.[0],
    ).toMatch(/^https:\/\/gov\.vg\//);
    expect(
      pr.features.find((feature) => String(feature.properties["name"]).includes("Road Town"))
        ?.properties["source_urls"],
    ).toEqual(
      bviOfficialSourceUrls("Road Town Jetty / Port of Road Town", "British Virgin Islands"),
    );
  });

  it("adds the CFR ports on an unfiltered port snapshot and not on a single-place read", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ type: "FeatureCollection", features: [] }));
    const relay = createBiRelay(fetcher);
    const regional = await (
      await relay(new Request("https://app.test/api/place-snapshot?preset=pr-usvi&type=port"))
    ).json();
    const names = regional.features.map(
      (feature: { properties: { name: string } }) => feature.properties.name,
    );
    expect(names).toContain("San Juan");
    expect(names).toContain("Coral Bay, St. John");
    expect(names).not.toContain("Albany");
    const selected = await (
      await relay(
        new Request("https://app.test/api/place-snapshot?preset=pr-usvi&type=port&place=missing"),
      )
    ).json();
    expect(selected.features).toEqual([]);
  });

  it("labels New York CBP ports unavailable and keeps a published port in the widened frame", async () => {
    const newport = {
      type: "Feature",
      geometry: { type: "Point", coordinates: [-75.014648, 43.185904] },
      properties: {
        id: "84d430f9-newport",
        name: "Newport",
        mrgid: 8456,
        lat: 43.185904,
        lon: -75.014648,
      },
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ type: "FeatureCollection", features: [newport] }));
    const body = await (
      await createBiRelay(fetcher)(
        new Request("https://app.test/api/place-snapshot?preset=nyc&type=port"),
      )
    ).json();
    const ids = body.features.map(
      (feature: { properties: { id: string } }) => feature.properties.id,
    );
    const cbp = body.features.filter((feature: { properties: { id: string } }) =>
      feature.properties.id.startsWith("cbp-101-3:"),
    );
    expect(cbp).toHaveLength(16);
    expect(ids.slice(0, 16).every((id: string) => id.startsWith("cbp-101-3:"))).toBe(true);
    expect(ids).toContain("cbp-101-3:new-york:new-york");
    expect(ids).toContain("cbp-101-3:new-york:new-york-newark");
    expect(ids.some((id: string) => id.includes("jfk"))).toBe(false);
    for (const feature of cbp) {
      expect(feature.properties.mrgid).toBe("unavailable");
      expect(feature.properties.licence).toBe("unavailable");
      const parsed = placeSnapshotPortFeatureSchema.safeParse(feature);
      expect(
        parsed.success,
        parsed.success ? feature.properties.id : JSON.stringify(parsed.error.issues),
      ).toBe(true);
    }
    const published = body.features.find(
      (feature: { properties: { id: string } }) => feature.properties.id === "84d430f9-newport",
    );
    expect(published.properties.mrgid).toBe(8456);
    expect(published.properties.licence).toBeUndefined();
    expect(
      readSnapshot("ny-floodnet").features.some(
        (feature) => feature.properties["name"] === "Newport",
      ),
    ).toBe(false);
  });

  it("resolves a CBP San Juan deep link that is absent from the published list", async () => {
    const selection = parsePlaceLink("port:cbp-101-3:puerto-rico:san-juan");
    expect(selection).toEqual({ type: "port", id: cbpPortId("Puerto Rico", "San Juan") });
    const official = officialCbpPortFeatures().find(
      (feature) => feature.properties["id"] === selection?.id,
    );
    expect(official?.properties["name"]).toBe("San Juan");
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ type: "FeatureCollection", features: [] }));
    const relay = createBiRelay(fetcher);
    for (const preset of ["pr-usvi", "world"] as const) {
      const response = await relay(
        new Request(
          `https://app.test/api/place-snapshot?preset=${preset}&type=port&place=${selection?.id}&gen=${SNAPSHOT_CACHE_GEN}`,
        ),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.features).toHaveLength(1);
      expect(body.snapshot.total).toBe(1);
      expect(body.snapshot.returned).toBe(1);
      expect(body.features[0].properties.id).toBe(official?.properties["id"]);
      expect(body.features[0].properties.name).toBe(official?.properties["name"]);
      expect(body.features[0].properties.lat).toBe(official?.properties["lat"]);
      expect(body.features[0].properties.lon).toBe(official?.properties["lon"]);
      expect(body.features[0].geometry.coordinates).toEqual(official?.geometry.coordinates);
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toBe(
      "https://blueintelligence.online/api/poe/ports",
    );
  });
});
