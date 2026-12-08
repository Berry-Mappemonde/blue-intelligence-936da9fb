import { describe, expect, it } from "vitest";
import {
  buildWorldMarinasQueryUrl,
  findNearestHarbormaster,
  haversineDistanceKm,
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
  });
});
