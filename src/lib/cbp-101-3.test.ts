import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ECFR_101_3_URL, ECFR_101_3_VERSION, parseCbpSection1013 } from "./cbp-101-3";

const listed = parseCbpSection1013();
const names = (list: "ports-of-entry" | "service-ports", state: string) =>
  listed.filter((port) => port.list === list && port.state === state).map((port) => port.name);

describe("19 CFR 101.3 parser", () => {
  it("reads the committed 2026-12-01 eCFR text", () => {
    const html = readFileSync("src/lib/fixtures/ecfr-19-cfr-101-3.html", "utf8");
    expect(html).toContain("19 CFR 101.3");
    expect(html).toContain(`/on/${ECFR_101_3_VERSION}/title-19/section-101.3`);
    expect(ECFR_101_3_URL).toBe(
      "https://www.ecfr.gov/current/title-19/chapter-I/part-101/section-101.3",
    );
  });

  it("lists the Puerto Rico ports of entry and no Guayanilla", () => {
    expect(names("ports-of-entry", "Puerto Rico")).toEqual([
      "Aguadilla",
      "Fajardo",
      "Guanica",
      "Humacao",
      "Jobos",
      "Mayaguez",
      "Ponce",
      "San Juan",
    ]);
    expect(names("ports-of-entry", "Puerto Rico")).not.toContain("Guayanilla");
    expect(listed.find((port) => port.name === "Jobos")?.limits).toBe(
      "E.O. 9162, May 13, 1942 (7 FR 3569).",
    );
    expect(
      listed.find((port) => port.state === "Puerto Rico" && port.name === "Humacao")?.limits,
    ).toBe("Including territory described in T.D. 70-157.");
  });

  it("lists the U.S. Virgin Islands ports of entry", () => {
    expect(names("ports-of-entry", "Virgin Islands, U.S.")).toEqual([
      "Charlotte Amalie, St. Thomas",
      "Christiansted, St. Croix",
      "Coral Bay, St. John",
      "Cruz Bay, St. John",
      "Frederiksted, St. Croix",
    ]);
    expect(names("service-ports", "Virgin Islands")).toEqual(["Charlotte Amalie"]);
  });

  it("lists the New York ports of entry and service ports, including JFK", () => {
    expect(names("ports-of-entry", "New York")).toEqual([
      "Albany",
      "Alexandria Bay",
      "Buffalo-Niagara Falls",
      "Cape Vincent",
      "Champlain-Rouses Point",
      "Clayton",
      "Massena",
      "New York",
      "Ogdensburg",
      "Oswego",
      "Rochester",
      "Sodus Point",
      "Syracuse",
      "Trout River",
      "Utica",
    ]);
    expect(
      listed.find(
        (port) =>
          port.list === "ports-of-entry" && port.state === "New York" && port.name === "New York",
      ),
    ).toMatchObject({
      drawbackOffice: true,
      limits: "Including territory described in E.O. 4205, Apr. 15, 1925 (T.D. 40809).",
    });
    expect(names("service-ports", "New York")).toEqual([
      "Buffalo",
      "Champlain",
      "JFK",
      "New York/Newark",
    ]);
    expect(names("service-ports", "Puerto Rico")).toEqual(["San Juan"]);
  });
});
