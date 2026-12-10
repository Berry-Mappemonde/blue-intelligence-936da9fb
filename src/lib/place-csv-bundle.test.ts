import { describe, expect, it } from "vitest";
import { placeExportStrings } from "@/bi/i18n/place-exports";
import { buildCompoundFloodCsv, type M1Fact } from "./compound-flood";
import { buildM6Csv, buildM6Synthesis } from "./multi-hazard";
import { buildPortCallCsv, type PortCallFact } from "./port-call";
import { buildPortAccessCsv, type M11Fact } from "./port-resilience";
import { placeSedimentCsv } from "./sediment-budget";
import { parseStoredZip } from "./zip-store";
import { buildPlaceCsvBundle, csvHasMeasurements, type PlaceCsvBundle } from "./place-csv-bundle";

const STAMP = "2026-06-15T15:04:05.000Z";

const measuredM1: M1Fact = {
  moduleId: "m1",
  factId: "m1:water-level",
  labelEn: "Water level",
  labelFr: "Niveau d'eau",
  value: 0.42,
  unit: "m",
  tag: "measured",
  provenanceEn: "NOAA CO-OPS station 9755371, verified",
  provenanceFr: "Station NOAA CO-OPS 9755371, vérifiée",
  uncertainty: null,
  source: { id: "coops", labelEn: "NOAA CO-OPS", labelFr: "NOAA CO-OPS" },
};

const absentM1: M1Fact = { ...measuredM1, factId: "m1:empty", value: null, tag: "absent" };

const absentM11: M11Fact = {
  moduleId: "m11",
  factId: "m11:freeboard",
  labelEn: "Freeboard",
  labelFr: "Franc-bord",
  value: null,
  unit: "m",
  tag: "absent",
  provenanceEn: "No quay elevation was supplied",
  provenanceFr: "Aucune cote de quai n'a été fournie",
  uncertainty: null,
  source: { id: "m11", labelEn: "Port access", labelFr: "Accès portuaire" },
};

const absentPortCall: PortCallFact = {
  factId: "portcall:sight:museum",
  kind: "absent",
  labelEn: "Museum, old town",
  labelFr: "Musée",
  value: null,
  unit: null,
  sourceUrl: null,
  license: null,
  caveatEn: null,
  caveatFr: null,
};

const measuredPortCall: PortCallFact = {
  ...absentPortCall,
  factId: "portcall:metronome:interval-s",
  kind: "derived",
  labelEn: "Breathing metronome interval",
  labelFr: "Intervalle du métronome",
  value: 8.5,
  unit: "s",
};

function textOf(built: PlaceCsvBundle, path: string): string {
  const file = built.files.find((item) => item.path === path);
  if (!file) throw new Error(`Missing ${path}`);
  return file.text;
}

function pathsOf(built: PlaceCsvBundle): string[] {
  return built.files.map((file) => file.path);
}

describe("place CSV archive", () => {
  it("keeps the English and French export strings aligned", () => {
    expect(Object.keys(placeExportStrings.en).sort()).toEqual(
      Object.keys(placeExportStrings.fr).sort(),
    );
    const text = JSON.stringify(placeExportStrings);
    expect(text).toContain("Not for navigation");
    expect(text).toContain("Ne pas utiliser pour la navigation");
    expect(text).not.toMatch(/\buntil\b/i);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("packs measurement CSVs and names modules with no data as absent", () => {
    const m1 = buildCompoundFloodCsv([measuredM1]);
    const m6 = buildM6Csv(buildM6Synthesis({ facts: [] }));
    const m8 = placeSedimentCsv({
      ndbcPowerKwPerM: 1.25,
      marinePowerKwPerM: null,
      gauges: [
        {
          siteId: "USGS-01302020",
          turbidity: 3.4,
          turbidityReason: null,
          dischargeM3s: null,
          sscMgPerL: null,
          sscReason: "ssc-not-in-realtime",
          proxy: null,
          proxyReason: "discharge-not-measured",
          fluxTPerDay: null,
          fluxReason: "ssc-not-in-realtime",
          relativeIndexMarine: null,
          relativeIndexNdnc: null,
        },
      ],
    });
    const m11 = buildPortAccessCsv([absentM11]);
    const portCall = buildPortCallCsv([measuredPortCall]);
    expect(csvHasMeasurements(m1)).toBe(true);
    expect(csvHasMeasurements(m6)).toBe(false);
    expect(csvHasMeasurements(m8)).toBe(true);
    expect(csvHasMeasurements(m11)).toBe(false);
    expect(csvHasMeasurements(portCall)).toBe(true);

    const built = buildPlaceCsvBundle({
      placeName: "San Juan Harbor",
      generatedAt: STAMP,
      csvByModule: { m1, m6, m8, m11, "port-call": portCall },
    });
    const again = buildPlaceCsvBundle({
      placeName: "San Juan Harbor",
      generatedAt: STAMP,
      csvByModule: { m1, m6, m8, m11, "port-call": portCall },
    });

    expect(built.filename).toBe("place-csvs-san-juan-harbor.zip");
    expect(built.included).toEqual(["m1", "m8", "port-call"]);
    expect(built.absent).toEqual(["m6", "m11"]);
    expect(built.notLoaded).toEqual([]);
    expect(pathsOf(built)).toEqual(
      ["README.txt", "compound_flood.csv", "place_sediment.csv", "port-call.csv"].sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    );
    expect(textOf(built, "compound_flood.csv")).toBe(m1);
    expect(textOf(built, "place_sediment.csv")).toBe(m8);
    expect(textOf(built, "port-call.csv")).toBe(portCall);
    expect(textOf(built, "place_sediment.csv")).toContain("USGS-01302020");
    expect(textOf(built, "place_sediment.csv")).toContain("3.400000");
    expect(textOf(built, "compound_flood.csv")).toContain("0.42");
    expect(textOf(built, "README.txt")).toBe(`Not for navigation
Ne pas utiliser pour la navigation

Place: San Juan Harbor
Lieu : San Juan Harbor

M1: present (compound_flood.csv)
M6: absent
M8: present (place_sediment.csv)
M11: absent
Port Call: present (port-call.csv)

M1 : présent (compound_flood.csv)
M6 : absent
M8 : présent (place_sediment.csv)
M11 : absent
Escale : présent (port-call.csv)

CSV files are UTF-8.
Les fichiers CSV sont en UTF-8.
`);
    expect(textOf(built, "README.txt")).not.toContain(STAMP);
    expect(textOf(built, "README.txt")).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const parsed = parseStoredZip(built.zip);
    expect(parsed.entries.map((entry) => entry.path)).toEqual(pathsOf(built));
    expect(parsed.entries.every((entry) => entry.method === 0)).toBe(true);
    expect(Buffer.from(again.zip).equals(Buffer.from(built.zip))).toBe(true);
  });

  it("lists every module as absent and writes no measurement file when nothing was computed", () => {
    const empty = {
      m1: buildCompoundFloodCsv([absentM1]),
      m6: buildM6Csv(buildM6Synthesis({ facts: [] })),
      m8: placeSedimentCsv({
        ndbcPowerKwPerM: null,
        marinePowerKwPerM: null,
        gauges: [],
      }),
      m11: buildPortAccessCsv([absentM11]),
      "port-call": buildPortCallCsv([absentPortCall]),
    } as const;
    for (const csv of Object.values(empty)) expect(csvHasMeasurements(csv)).toBe(false);

    const built = buildPlaceCsvBundle({
      placeName: "Road Town Jetty / Port of Road Town",
      generatedAt: STAMP,
      csvByModule: empty,
    });

    expect(built.included).toEqual([]);
    expect(built.absent).toEqual(["m1", "m6", "m8", "m11", "port-call"]);
    expect(built.notLoaded).toEqual([]);
    expect(pathsOf(built)).toEqual(["README.txt"]);
    expect(built.filename).toBe("place-csvs-road-town-jetty-port-of-road-town.zip");
    const readme = textOf(built, "README.txt");
    expect(readme).toContain("Not for navigation");
    expect(readme).toContain("Ne pas utiliser pour la navigation");
    expect(readme).toContain("Place: Road Town Jetty / Port of Road Town");
    expect(readme).toContain("Lieu : Road Town Jetty / Port of Road Town");
    for (const line of [
      "M1: absent",
      "M6: absent",
      "M8: absent",
      "M11: absent",
      "Port Call: absent",
      "M1 : absent",
      "M6 : absent",
      "M8 : absent",
      "M11 : absent",
      "Escale : absent",
    ]) {
      expect(readme).toContain(line);
    }
    expect(readme).not.toMatch(/\.csv\)/);
    expect(readme).not.toContain("0.42");
    expect(readme).not.toContain(STAMP);
    const parsed = parseStoredZip(built.zip);
    expect(parsed.entries.map((entry) => entry.path)).toEqual(["README.txt"]);
    expect(new TextDecoder().decode(parsed.entries[0]?.data)).toBe(readme);
    expect(readme).toContain("CSV files are UTF-8.");
    expect(readme).toContain("Les fichiers CSV sont en UTF-8.");
  });

  it("names a module that was never opened as not loaded, not absent", () => {
    const built = buildPlaceCsvBundle({
      placeName: "San Juan Harbor",
      generatedAt: STAMP,
      csvByModule: {},
    });
    expect(built.included).toEqual([]);
    expect(built.absent).toEqual([]);
    expect(built.notLoaded).toEqual(["m1", "m6", "m8", "m11", "port-call"]);
    const readme = textOf(built, "README.txt");
    expect(readme).toContain("Port Call: not loaded (open the module, then export again)");
    expect(readme).toContain("Escale : non chargé (ouvrez le module, puis exportez à nouveau)");
    expect(readme).not.toContain("absent");
  });

  it("does not count a numeric site id, a user-input value, or strip a quoted carriage return", () => {
    const gaugeOnly =
      "site_id,turbidity,discharge_m3_s,ssc_mg_per_l,proxy_unitless,qs_t_per_day\n01646500,,,,,\n";
    expect(csvHasMeasurements(gaugeOnly)).toBe(false);
    expect(csvHasMeasurements(`${gaugeOnly.slice(0, -1).replace(",,,,,", ",3.4,,,,")}\n`)).toBe(
      true,
    );
    const userInput = "fact_id,kind,value\nport:draft,user_input,2.4\n";
    expect(csvHasMeasurements(userInput)).toBe(false);
    const limitation = "fact_id,tag,value\nm1:note,limitation,see text\n";
    expect(csvHasMeasurements(limitation)).toBe(false);
    const measured = "fact_id,tag,value\nm1:level,measured,0.42\n";
    expect(csvHasMeasurements(measured)).toBe(true);

    const quoted = 'label,value\n"b\rc",1\n';
    const built = buildPlaceCsvBundle({
      placeName: "San Juan Harbor",
      generatedAt: STAMP,
      csvByModule: { m1: quoted },
    });
    expect(textOf(built, "compound_flood.csv")).toBe('label,value\n"b\rc",1\n');
  });
});
