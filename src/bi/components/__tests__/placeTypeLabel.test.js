import { describe, expect, it } from "vitest";
import { toBridgedPlace } from "../../../lib/bi-bridges";
import {
  isOfficialPortCard,
  PLACE_STRINGS,
  placeCoordsLabel,
  placeTypeLabel,
} from "../placeShellShared";

const science = toBridgedPlace({ kind: "science", id: "s1", name: "Buoy", lat: 43.4, lon: 7.8 });
const climo = toBridgedPlace({ kind: "climo", lat: 46.1, lon: -1.2 });
const port = toBridgedPlace({
  kind: "eez-port",
  id: "p1",
  name: "Road Town",
  lat: 18.42,
  lon: -64.62,
});

describe("place card type label", () => {
  it("does not call a Science point or a Climatology cell a port of entry", () => {
    expect(placeTypeLabel(science, PLACE_STRINGS.en)).toBe("Science dataset point");
    expect(placeTypeLabel(climo, PLACE_STRINGS.en)).toBe("Climatology cell");
    expect(placeTypeLabel(science, PLACE_STRINGS.fr)).toBe(
      "Point d’un jeu de données scientifique",
    );
    expect(placeTypeLabel(climo, PLACE_STRINGS.fr)).toBe("Cellule climatologique");
    expect(placeTypeLabel(port, PLACE_STRINGS.en)).toBe("Port of entry");
  });

  it("calls a Berry-Mappemonde stopover by its own name, in English and French", () => {
    const stop = { type: "expedition", bridgeKind: "expedition", name: "Saint-Maur" };
    expect(placeTypeLabel(stop, PLACE_STRINGS.en)).toBe("Berry-Mappemonde stopover");
    expect(placeTypeLabel(stop, PLACE_STRINGS.fr)).toBe("Escale Berry-Mappemonde");
    expect(placeTypeLabel(stop, PLACE_STRINGS.en)).not.toBe("Port of entry");
    expect(placeTypeLabel(stop, PLACE_STRINGS.fr)).not.toBe("Port d’entrée");
    expect(isOfficialPortCard(stop)).toBe(false);
  });

  it("keeps the clearance section for real ports only", () => {
    expect(isOfficialPortCard(port)).toBe(true);
    expect(isOfficialPortCard({ type: "port", id: "snapshot-port" })).toBe(true);
    expect(isOfficialPortCard(science)).toBe(false);
    expect(isOfficialPortCard(climo)).toBe(false);
    expect(isOfficialPortCard({ type: "port", bridgeKind: "something-new" })).toBe(false);
    expect(isOfficialPortCard({ type: "expedition", bridgeKind: "expedition" })).toBe(false);
  });
});

describe("place card coordinates label", () => {
  it("calls the centre of a dataset's box approximate, not exact", () => {
    const boxed = toBridgedPlace({
      kind: "science",
      id: "b1",
      name: "Bay survey",
      lat: 46.5,
      lon: -2.5,
      areaCentre: true,
    });
    expect(placeCoordsLabel(boxed, PLACE_STRINGS.en)).toBe(
      "Centre of the dataset area (approximate)",
    );
    expect(placeCoordsLabel(boxed, PLACE_STRINGS.fr)).toBe(
      "Centre de la zone du jeu de données (approximatif)",
    );
    expect(placeCoordsLabel(science, PLACE_STRINGS.en)).toBe("Exact location");
    expect(placeCoordsLabel(port, PLACE_STRINGS.fr)).toBe("Position exacte");
  });
});
