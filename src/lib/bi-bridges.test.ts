import { describe, expect, it } from "vitest";
import {
  buildWorldMarinasQueryUrl,
  formatScienceArea,
  scienceHasBox,
  scienceWideArea,
  findNearestHarbormaster,
  haversineDistanceKm,
  mpaCardFields,
  toBridgedPlace,
} from "./bi-bridges";

describe("bi-bridges", () => {
  it("computes Haversine distance accurately and picks closest harbormaster within 5 km", () => {
    const sanJuanMarina = { lat: 18.4598, lon: -66.0876 };
    const match = findNearestHarbormaster(sanJuanMarina, [
      { name: "Far Port Control", lat: 18.46, lon: -66.25, vhf: "16", source: "NOAA" },
      {
        name: "San Juan Harbormaster",
        lat: 18.4632,
        lon: -66.0912,
        vhf: "16",
        phone: "+1-787-729-6800",
        source: "NOAA",
      },
    ]);
    expect(match).not.toBeNull();
    expect(match?.name).toBe("San Juan Harbormaster");
    expect(match?.vhf).toBe("16");
    expect(match?.distanceKm).toBeLessThan(1);
    expect(haversineDistanceKm(sanJuanMarina, { lat: 18.4598, lon: -66.0876 })).toBe(0);
  });

  it("returns null when no harbormaster is within 5 km", () => {
    expect(
      findNearestHarbormaster({ lat: 18.46, lon: -66.09 }, [
        { name: "Distant", lat: 18.6, lon: -66.3, vhf: "12" },
      ]),
    ).toBeNull();
  });

  it("prioritizes named curated offices with contact over closer unnamed ones", () => {
    const target = { lat: 46.15, lon: -1.17 }; // La Rochelle area
    const match = findNearestHarbormaster(target, [
      { name: "", lat: 46.145, lon: -1.168, source: "osm" }, // ~0.5 km, unnamed
      {
        name: "Capitainerie du Port des Minimes",
        lat: 46.1443,
        lon: -1.1672,
        telephone: "+33 5 46 51 60 60",
        canal_vhf: "9",
        source: "curated",
      }, // ~0.7 km, named, curated, with contact
    ]);
    expect(match).not.toBeNull();
    expect(match?.name).toBe("Capitainerie du Port des Minimes");
    expect(match?.source).toBe("curated");
  });

  it("prioritizes named offices with contact over unnamed ones with contact", () => {
    const target = { lat: 46.15, lon: -1.17 };
    const match = findNearestHarbormaster(target, [
      { name: "", lat: 46.145, lon: -1.168, telephone: "+33 1 23 45 67 89", source: "osm" }, // unnamed with phone
      {
        name: "Named Office",
        lat: 46.13,
        lon: -1.19,
        telephone: "+33 1 23 45 67 89",
        source: "osm",
      }, // named with phone, ~2.7 km: further than the unnamed one
    ]);
    expect(match).not.toBeNull();
    expect(match?.name).toBe("Named Office");
  });

  it("prioritizes unnamed with contact over a closer unnamed one without contact", () => {
    const target = { lat: 46.15, lon: -1.17 };
    const match = findNearestHarbormaster(target, [
      { name: "", lat: 46.149, lon: -1.17, source: "osm" }, // unnamed, no contact, ~0.1 km
      { name: "", lat: 46.14, lon: -1.16, telephone: "+33 1 23 45 67 89", source: "osm" }, // unnamed with phone, ~1.4 km
    ]);
    expect(match).not.toBeNull();
    expect(match?.phone).toBe("+33 1 23 45 67 89");
  });

  it("breaks a tie in rank on the raw distance, not the rounded one", () => {
    const target = { lat: 0, lon: 0 };
    // 0.001° and 0.00102° of longitude at the equator: both round to 0.11 km.
    const match = findNearestHarbormaster(target, [
      { name: "Far", lat: 0, lon: 0.00102, source: "osm" },
      { name: "Near", lat: 0, lon: 0.001, source: "osm" },
    ]);
    expect(match?.name).toBe("Near");
  });

  it("builds backward-compatible bridged Place objects and World marina URLs", () => {
    const p = toBridgedPlace({
      kind: "science",
      id: "wmo-6903024",
      name: "Argo 6903024",
      lat: 18.5,
      lon: -66.1,
      source: "Argo",
    });
    expect(p).toMatchObject({
      id: "science:wmo-6903024",
      type: "port",
      bridgeKind: "science",
      lat: 18.5,
      lon: -66.1,
    });
    expect(buildWorldMarinasQueryUrl({ bbox: [-66.5, 18.1, -65.8, 18.6], q: "San Juan" })).toBe(
      "/api/marinas?limit=250&bbox=-66.5000%2C18.1000%2C-65.8000%2C18.6000&q=San+Juan",
    );
    expect(p).not.toHaveProperty("lfp");
  });

  it("bridges an MPA with its level, designation, authority and Navigator link", () => {
    const p = toBridgedPlace({
      kind: "mpa",
      id: "AIAG11",
      name: "Nelson's Dockyard National Park",
      lat: 17.012219812767434,
      lon: -61.777695570982985,
      lfp: 1,
      designation: "National Park",
      managing_authority: "National Parks Authority",
      country: "Antigua and Barbuda",
    });
    expect(p).toMatchObject({
      id: "mpa:AIAG11",
      type: "mpa",
      bridgeKind: "mpa",
      name: "Nelson's Dockyard National Park",
      lfp: 1,
      designation: "National Park",
      managing_authority: "National Parks Authority",
      source: "ProtectedSeas",
      sourceUrl: "https://navigatormap.org",
      country: "Antigua and Barbuda",
    });
  });

  it("keeps a published level of 0 and leaves a missing MPA link empty", () => {
    expect(mpaCardFields({ lfp: 0, designation: "  ", managing_authority: "" })).toMatchObject({
      lfp: 0,
      designation: null,
      managing_authority: null,
      sourceUrl: "https://navigatormap.org",
    });
    expect(
      toBridgedPlace({
        kind: "mpa",
        id: "bare",
        name: "Bare area",
        lat: 17,
        lon: -61,
        sourceUrl: null,
      }),
    ).toMatchObject({
      type: "mpa",
      lfp: null,
      designation: null,
      managing_authority: null,
      source: "ProtectedSeas",
      sourceUrl: null,
    });
  });

  it("does not invent a level or treat the manager site as ProtectedSeas", () => {
    expect(mpaCardFields(null)).toMatchObject({
      lfp: null,
      designation: null,
      managing_authority: null,
      sourceUrl: "https://navigatormap.org",
    });
    expect(mpaCardFields({ lfp: "" }).lfp).toBeNull();
    expect(mpaCardFields({ lfp: true }).lfp).toBeNull();
    expect(mpaCardFields({ lfp: 6 }).lfp).toBeNull();
    expect(mpaCardFields({ lfp: 1.5 }).lfp).toBeNull();
    expect(mpaCardFields({ lfp: "1" }).lfp).toBe(1);
    expect(
      mpaCardFields({
        manager_url: "https://nationalparksantigua.com",
        sourceUrl: "https://nationalparksantigua.com",
      }).sourceUrl,
    ).toBeNull();
    expect(mpaCardFields({ sourceUrl: "https://map.navigatormap.org/areas" }).sourceUrl).toBe(
      "https://map.navigatormap.org/areas",
    );
    const port = toBridgedPlace({
      kind: "science",
      id: "wmo-1",
      name: "Station",
      lat: 18.5,
      lon: -66.1,
      source: "Argo",
      lfp: 5,
      designation: "Not a port field",
      managing_authority: "Nobody",
    });
    expect(port?.type).toBe("port");
    expect(port?.source).toBe("Argo");
    expect(port).not.toHaveProperty("lfp");
    expect(port).not.toHaveProperty("designation");
    expect(port).not.toHaveProperty("managing_authority");
  });
});

describe("scienceWideArea", () => {
  it("flags the Azur Buoy record, whose bbox centre sits on the equator", () => {
    const area = scienceWideArea({ bbox: [7.83, -90, 180, 90] });
    expect(area).toEqual({ west: 7.83, south: -90, east: 180, north: 90 });
    expect(formatScienceArea(area!)).toBe("lat -90 to 90, lon 7.83 to 180");
  });

  it("flags a box that is wide but not tall", () => {
    expect(scienceWideArea({ bbox: [-11.333, 47, -1.133, 48] })).not.toBeNull();
  });

  it("writes the area in French with French decimals", () => {
    expect(formatScienceArea({ west: 7.83, south: -90, east: 180, north: 90 }, "fr")).toBe(
      "lat -90 à 90, lon 7,83 à 180",
    );
  });

  it("flags a 2° box, whose centre can be 150 km from a corner", () => {
    expect(scienceWideArea({ bbox: [7, 43, 9, 45] })).not.toBeNull();
  });

  it("flags a box across the antimeridian (safe side)", () => {
    expect(scienceWideArea({ bbox: [179, -20, -179, -18] })).not.toBeNull();
  });

  it("keeps a small box and a record without one as a point", () => {
    expect(scienceWideArea({ bbox: [7.8, 43.3, 7.9, 43.4] })).toBeNull();
    expect(scienceWideArea({ bbox: [7.5, 43, 8.5, 44] })).toBeNull();
    expect(scienceWideArea({})).toBeNull();
    expect(scienceWideArea(null)).toBeNull();
    expect(scienceWideArea({ bbox: [1, 2, 3] })).toBeNull();
    expect(scienceWideArea({ bbox: ["a", 0, 1, 1] })).toBeNull();
  });
});

describe("scienceHasBox", () => {
  it("is true only when the bbox has extent", () => {
    expect(scienceHasBox({ bbox: [-3, 46, -2, 47] })).toBe(true);
    expect(scienceHasBox({ bbox: [7.83, 43.38, 7.83, 43.38] })).toBe(false);
    expect(scienceHasBox({ bbox: [0, 0, 0, 0] })).toBe(false);
    expect(scienceHasBox({ bbox: [null, 0, 1, 1] })).toBe(false);
    expect(scienceHasBox({})).toBe(false);
  });
});
