import { describe, expect, it } from "vitest";
import { toBridgedPlace } from "../../../lib/bi-bridges";
import { isOfficialPortCard, PLACE_STRINGS, placeTypeLabel } from "../placeShellShared";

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

  it("keeps the clearance section for real ports only", () => {
    expect(isOfficialPortCard(port)).toBe(true);
    expect(isOfficialPortCard({ type: "port", id: "snapshot-port" })).toBe(true);
    expect(isOfficialPortCard(science)).toBe(false);
    expect(isOfficialPortCard(climo)).toBe(false);
    expect(isOfficialPortCard({ type: "port", bridgeKind: "something-new" })).toBe(false);
  });
});
