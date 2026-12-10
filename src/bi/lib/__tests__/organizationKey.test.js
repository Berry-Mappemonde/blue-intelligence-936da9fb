import { describe, expect, it } from "vitest";
import { groupOrganizations, organizationKey } from "../organizationKey";

describe("organisation name key", () => {
  it("folds case, accents, spaces and punctuation", () => {
    const oceans = organizationKey("Oceans 5");
    expect(organizationKey("OCEANS 5")).toBe(oceans);
    expect(organizationKey("Oceans5")).toBe(oceans);
    expect(organizationKey("  oceans-5 ")).toBe(oceans);
    expect(organizationKey("Fondation océan")).toBe(organizationKey("fondation ocean"));
    expect(organizationKey("Sulubaaï Environmental Foundation")).toBe(
      organizationKey("Sulubaai Environmental Foundation"),
    );
    expect(organizationKey("U.S. Congress")).toBe(organizationKey("US Congress"));
    expect(organizationKey("Sea Legacy")).toBe(organizationKey("SeaLegacy"));
    expect(organizationKey("MSC Ocean Stewardship Fund - Science & Research Fund")).toBe(
      organizationKey("MSC Ocean Stewardship Fund - Science and Research Fund"),
    );
    expect(organizationKey("X & Y")).toBe(organizationKey("X and Y"));
    expect(organizationKey("X & Y")).not.toBe(organizationKey("X Y"));
    const hawaii = organizationKey("Hawaii");
    expect(organizationKey("Hawai'i")).toBe(hawaii);
    expect(organizationKey("Hawai\u02BBi")).toBe(hawaii);
    expect(organizationKey("Surfrider Foundation O\u02BBahu Chapter")).toBe(
      organizationKey("Surfrider Foundation Oahu Chapter"),
    );
  });

  it("keeps a different word or digit as a different organisation", () => {
    expect(organizationKey("Ocean5")).not.toBe(organizationKey("Oceans 5"));
    expect(organizationKey("5 Gyres")).not.toBe(organizationKey("5 Gyres Institute"));
    expect(organizationKey("Arcadia Fund (Oceans 5)")).not.toBe(organizationKey("Oceans 5"));
    expect(
      organizationKey("Ocean Conservancy, The 5 Gyres Institute, The Nature Conservancy"),
    ).not.toBe(organizationKey("5 Gyres Institute"));
  });

  it("keeps katakana long-vowel marks and folds a fullwidth ampersand", () => {
    expect(organizationKey("ソニー")).toContain("\u30FC");
    expect(organizationKey("ソニー")).not.toBe(organizationKey("ソニ"));
    expect(organizationKey("ｿｰﾆ")).toContain("\uFF70");
    expect(organizationKey("ｿｰﾆ")).not.toBe(organizationKey("ｿﾆ"));
    expect(organizationKey("A \uFF06 B")).toBe(organizationKey("A & B"));
    expect(organizationKey("A \uFF06 B")).toBe(organizationKey("A and B"));
    expect(organizationKey("X & Y")).not.toBe(organizationKey("X et Y"));
    expect(organizationKey("Hawai\u02BBi")).toBe(organizationKey("Hawaii"));
  });

  it("does not turn a missing name into the word null", () => {
    expect(organizationKey(null)).toBe("");
    expect(organizationKey(undefined)).toBe("");
    expect(organizationKey("")).toBe("");
    expect(organizationKey("...")).toBe("");
  });
});

describe("grouped organisation entries", () => {
  it("sums counts and labels the group with the most frequent spelling", () => {
    const rows = [
      { name: "OCEANS 5", count: 10 },
      { name: "Oceans 5", count: 150 },
      { name: "Oceans5", count: 2 },
      { name: "Ocean5", count: 1 },
    ];
    const snapshot = structuredClone(rows);
    expect(groupOrganizations(rows)).toEqual([
      { name: "Oceans 5", count: 162 },
      { name: "Ocean5", count: 1 },
    ]);
    expect(rows).toEqual(snapshot);
  });

  it("counts a repeated spelling once before choosing the label", () => {
    expect(
      groupOrganizations([
        { name: "Oceans 5", count: 2 },
        { name: "OCEANS 5", count: 3 },
        { name: "Oceans 5", count: 2 },
      ]),
    ).toEqual([{ name: "Oceans 5", count: 7 }]);
  });

  it("on a count tie, keeps the spelling that sorts first and invents no name", () => {
    expect(
      groupOrganizations([
        { name: "WILDTRUST", count: 1 },
        { name: "Wild Trust", count: 1 },
      ]),
    ).toEqual([{ name: "Wild Trust", count: 2 }]);
    expect(
      groupOrganizations([
        { name: "Oceans 5", count: 1 },
        { name: "Oceans5", count: 5 },
      ]),
    ).toEqual([{ name: "Oceans5", count: 6 }]);
  });

  it("returns an empty list when the catalogue has no funders", () => {
    expect(groupOrganizations()).toEqual([]);
    expect(groupOrganizations([])).toEqual([]);
  });
});
