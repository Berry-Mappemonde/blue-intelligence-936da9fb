import { afterEach, describe, expect, it } from "vitest";
import {
  clearPlaceModuleCsvs,
  keepOnlyPlaceModuleCsvs,
  noteModuleScope,
  placeCsvScope,
  readPlaceModuleCsvs,
  setPlaceModuleCsv,
} from "./place-module-csv";

afterEach(() => clearPlaceModuleCsvs());

describe("place module CSV hand-off", () => {
  it("drops a module's report for the previous place when the panel sees a new place", () => {
    const previous = { current: "" };
    noteModuleScope(previous, "port:a", "m1");
    setPlaceModuleCsv("port:a", "m1", "value\n1\n");
    setPlaceModuleCsv("port:a", "m8", "turbidity\n2\n");
    noteModuleScope(previous, "port:b", "m1");
    expect(previous.current).toBe("port:b");
    expect(readPlaceModuleCsvs("port:a")).toEqual({ m8: "turbidity\n2\n" });
  });

  it("keeps only the current place, and drops everything for an empty scope", () => {
    setPlaceModuleCsv("port:a", "m1", "value\n1\n");
    setPlaceModuleCsv("port:b", "m6", null);
    keepOnlyPlaceModuleCsvs("port:b");
    expect(readPlaceModuleCsvs("port:a")).toEqual({});
    expect(readPlaceModuleCsvs("port:b")).toEqual({ m6: null });
    keepOnlyPlaceModuleCsvs("");
    expect(readPlaceModuleCsvs("port:b")).toEqual({});
  });

  it("scopes a place without a type by its id, then by its point", () => {
    expect(placeCsvScope({ type: "port", id: "a" })).toBe("port:a");
    expect(placeCsvScope({ id: "a" })).toBe("a");
    expect(placeCsvScope({ lat: 18.4, lon: -66.1 })).toBe("18.4,-66.1");
    expect(placeCsvScope(null)).toBe("");
  });
});
