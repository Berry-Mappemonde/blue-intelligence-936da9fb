import { describe, expect, it } from "vitest";
import { placeTypeLabel, PLACE_STRINGS } from "../placeShellShared";

describe("placeShellShared", () => {
  const s = PLACE_STRINGS.en;
  const sFr = PLACE_STRINGS.fr;

  it("returns correct label for port type", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "eez-port" }, s)).toBe("Port of entry");
    expect(placeTypeLabel({ type: "port", bridgeKind: "eez-port" }, sFr)).toBe("Port d\u2019entr\u00e9e");
  });

  it("returns correct label for marina type", () => {
    expect(placeTypeLabel({ type: "marina", bridgeKind: "anchorage" }, s)).toBe("Marina");
    expect(placeTypeLabel({ type: "marina", bridgeKind: "anchorage" }, sFr)).toBe("Marina");
  });

  it("returns correct label for capitainerie bridgeKind", () => {
    expect(placeTypeLabel({ type: "marina", bridgeKind: "capitainerie" }, s)).toBe("Harbour office");
    expect(placeTypeLabel({ type: "marina", bridgeKind: "capitainerie" }, sFr)).toBe("Capitainerie");
  });

  it("returns correct label for mpa type", () => {
    expect(placeTypeLabel({ type: "mpa", bridgeKind: "mpa" }, s)).toBe("Marine protected area");
    expect(placeTypeLabel({ type: "mpa", bridgeKind: "mpa" }, sFr)).toBe("Aire marine prot\u00e9g\u00e9e");
  });

  it("returns correct label for science dataset", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "dataset" }, s)).toBe(
      "Science dataset",
    );
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "dataset" }, sFr)).toBe(
      "Jeu de donn\u00e9es scientifique",
    );
  });

  it("returns correct label for science Argo float", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "argo_float" }, s)).toBe(
      "Argo float",
    );
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "argo_float" }, sFr)).toBe(
      "Flotteur Argo",
    );
  });

  it("returns correct label for science cruise", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "cruise" }, s)).toBe(
      "Science cruise",
    );
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "cruise" }, sFr)).toBe(
      "Campagne scientifique",
    );
  });

  it("defaults to scienceDataset for unknown scienceKind", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "science", scienceKind: "unknown" }, s)).toBe(
      "Science dataset",
    );
    expect(placeTypeLabel({ type: "port", bridgeKind: "science" }, s)).toBe("Science dataset");
  });

  it("falls back to type label for unknown bridgeKind", () => {
    expect(placeTypeLabel({ type: "port", bridgeKind: "unknown" }, s)).toBe("Port of entry");
  });
});