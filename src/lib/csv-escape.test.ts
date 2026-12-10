import { describe, expect, it } from "vitest";
import { escapeCsvCell, escapeCsvValue, csvLine } from "./csv-escape";

describe("csv-escape", () => {
  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    // Formulas without commas get single-quote prefix
    expect(escapeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    // Formulas with commas get quoted AND single-quote prefixed
    expect(escapeCsvCell("@SUM(1,1)")).toBe('"\'@SUM(1,1)"');
    // Negative numbers stay numeric
    expect(escapeCsvCell("-64.62309")).toBe("-64.62309");
    expect(escapeCsvCell("-12.5")).toBe("-12.5");
    expect(escapeCsvCell("42")).toBe("42");
    expect(escapeCsvCell("3.14")).toBe("3.14");
    expect(escapeCsvCell("-1.5e-3")).toBe("-1.5e-3");
    expect(escapeCsvCell("+1.5e3")).toBe("+1.5e3");
  });
  it("escapes quotes and commas", () => {
    expect(escapeCsvCell("hello, world")).toBe('"hello, world"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("a,b,c")).toBe('"a,b,c"');
  });
  it("handles newlines and tabs", () => {
    expect(escapeCsvCell("line1\nline2")).toBe("line1 line2");
    expect(escapeCsvCell("line1\r\nline2")).toBe("line1 line2");
    expect(escapeCsvCell("tab\tvalue")).toBe("tab value");
  });
  it("escapeCsvValue handles numbers, booleans, null", () => {
    expect(escapeCsvValue(42)).toBe("42");
    expect(escapeCsvValue(-12.5)).toBe("-12.5");
    expect(escapeCsvValue(true)).toBe("true");
    expect(escapeCsvValue(false)).toBe("false");
    expect(escapeCsvValue(null)).toBe("");
    expect(escapeCsvValue("text")).toBe("text");
  });
  it("csvLine joins pre-escaped cells", () => {
    expect(csvLine(["a", "b", "c"])).toBe("a,b,c");
    // csvLine expects raw values and escapes them internally
    expect(csvLine(["a,b", "c"])).toBe('"a,b",c');
  });
});
