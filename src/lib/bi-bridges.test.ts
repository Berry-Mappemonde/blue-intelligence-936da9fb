import { describe, expect, it } from "vitest";
import {
  buildWorldMarinasQueryUrl,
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

  it("includes scienceKind for science items", () => {
    const dataset = toBridgedPlace({
      kind: "science",
      id: "ds1",
      name: "Dataset",
      lat: 43.5,
      lon: 7.5,
      source: "Sextant",
      scienceKind: "dataset",
    });
    expect(dataset?.scienceKind).toBe("dataset");

    const argo = toBridgedPlace({
      kind: "science",
      id: "argo1",
      name: "Argo Float",
      lat: 18.5,
      lon: -66.1,
      source: "Argo",
      scienceKind: "argo_float",
    });
    expect(argo?.scienceKind).toBe("argo_float");

    const cruise = toBridgedPlace({
      kind: "science",
      id: "cruise1",
      name: "Cruise",
      lat: 43.5,
      lon: 7.5,
      source: "CSR",
      scienceKind: "cruise",
    });
    expect(cruise?.scienceKind).toBe("cruise");

    // Without scienceKind, property should not be present
    const noKind = toBridgedPlace({
      kind: "science",
      id: "nokind",
      name: "No Kind",
      lat: 43.5,
      lon: 7.5,
      source: "Sextant",
    });
    expect(noKind).not.toHaveProperty("scienceKind");
  });
});
