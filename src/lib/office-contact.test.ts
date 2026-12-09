import { describe, expect, it } from "vitest";
import { findNearestHarbormaster, toBridgedOffice, UNNAMED_OFFICE_EN } from "./bi-bridges";
import { officeHasContact, officePhone, officeVhf, sortOffices } from "./office-contact";

const f = (id: string, props: Record<string, unknown> = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [0, 0] },
  properties: { id, ...props },
});

describe("office contact fields", () => {
  it("reads telephone, then telephone_capitainerie (V3 #118), and canal_vhf", () => {
    expect(officePhone({ telephone: " +1-613-273-8621 " })).toBe("+1-613-273-8621");
    expect(officePhone({ telephone_capitainerie: "+33 2 97 00 00 00" })).toBe("+33 2 97 00 00 00");
    expect(officePhone({ telephone: "+1", telephone_capitainerie: "+2" })).toBe("+1");
    expect(officeVhf({ canal_vhf: 9 })).toBe("9");
    expect(officeVhf({ canal_vhf: " " })).toBeNull();
    // The old bridge keys are not what offices publish.
    expect(officePhone({ phone: "+1" })).toBeNull();
    expect(officeVhf({ vhf: "16" })).toBeNull();
  });

  it("drops a value whose provenance says it is unavailable", () => {
    expect(
      officePhone({ telephone: "+1 555", value_provenance: { telephone: "unavailable" } }),
    ).toBeNull();
  });

  it("counts email or website as contact", () => {
    expect(officeHasContact({ email: "port@example.org" })).toBe(true);
    expect(officeHasContact({ website: "https://example.org" })).toBe(true);
    expect(officeHasContact({ osm_id: "node/1" })).toBe(false);
  });
});

describe("sortOffices", () => {
  it("puts named offices first, then unnamed with contact, then the rest; stable", () => {
    const rows = [
      f("u1"),
      f("u2", { telephone: "+1-613-273-8621" }),
      f("u3"),
      f("n-zeta", { name: "Zeta" }),
      f("u4", { canal_vhf: "16" }),
      f("n-ancienne", { name: "Ancienne Capitainerie" }),
      f("u5", { email: "x@example.org" }),
      f("n-ecluse", { name: "Écluse" }),
      f("u6", { telephone_capitainerie: "+33 1" }),
      f("blank", { name: "   " }),
      f("u7", { website: "https://example.org" }),
    ];
    expect(sortOffices(rows, "fr").map((r) => r.properties.id)).toEqual([
      "n-ancienne",
      "n-ecluse",
      "n-zeta",
      "u2",
      "u4",
      "u5",
      "u6",
      "u7",
      "u1",
      "u3",
      "blank",
    ]);
    // Input is not mutated.
    expect(rows[0]?.properties.id).toBe("u1");
  });
});

describe("harbour office bridge", () => {
  it("carries telephone and canal_vhf into the place card", () => {
    const place = toBridgedOffice(
      { id: "o1", telephone: "+1-613-273-8621", canal_vhf: 12, source: "osm" },
      { id: "o1", lat: "45.1", lon: "-75.2" },
      "Capitainerie (sans nom)",
    );
    expect(place).toMatchObject({
      id: "capitainerie:o1",
      bridgeKind: "capitainerie",
      phone: "+1-613-273-8621",
      vhf: "12",
      name: "Capitainerie (sans nom)",
      unnamed: true,
      source: "osm",
    });
  });

  it("keeps a real name and never says Harbormaster", () => {
    const named = toBridgedOffice(
      { name: "Ancienne Capitainerie", telephone_capitainerie: "+33 2" },
      { id: "o2", lat: 47, lon: -2 },
    );
    expect(named).toMatchObject({ name: "Ancienne Capitainerie", unnamed: false, phone: "+33 2" });
    const unnamed = toBridgedOffice(undefined, { id: "o3", lat: 47, lon: -2 });
    expect(unnamed?.name).toBe(UNNAMED_OFFICE_EN);
    expect(unnamed?.name).not.toBe("Harbormaster");
    expect(unnamed?.phone).toBeNull();
    expect(unnamed?.vhf).toBeNull();
  });

  it("Captain view's nearby office reads canal_vhf / telephone_capitainerie", () => {
    const match = findNearestHarbormaster({ lat: 18.46, lon: -66.09 }, [
      { lat: 18.461, lon: -66.091, canal_vhf: "16", telephone_capitainerie: "+1 787" },
    ]);
    expect(match).toMatchObject({ vhf: "16", phone: "+1 787", unnamed: true });
  });
});
