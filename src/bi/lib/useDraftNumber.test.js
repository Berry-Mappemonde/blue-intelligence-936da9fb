import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { draftText, parseDraftNumber, useDraftNumber, withDecimalDot } from "./useDraftNumber";

describe("parseDraftNumber", () => {
  it("reads 2.1 and 1.2, and a comma, and leaves a blank as NaN", () => {
    expect(parseDraftNumber("2.1")).toBe(2.1);
    expect(parseDraftNumber("1.2")).toBe(1.2);
    expect(parseDraftNumber("2,1")).toBe(2.1);
    expect(parseDraftNumber("1,2")).toBe(1.2);
    expect(parseDraftNumber("2.")).toBe(2);
    expect(parseDraftNumber("2,")).toBe(2);
    expect(parseDraftNumber("")).toBeNaN();
    expect(parseDraftNumber("   ")).toBeNaN();
    expect(parseDraftNumber("abc")).toBeNaN();
    expect(parseDraftNumber("-")).toBeNaN();
    expect(parseDraftNumber("1e3")).toBeNaN();
    expect(parseDraftNumber("0x10")).toBeNaN();
    expect(parseDraftNumber("Infinity")).toBeNaN();
    expect(parseDraftNumber("-64.62")).toBe(-64.62);
    expect(parseDraftNumber("-64,62")).toBe(-64.62);
    expect(parseDraftNumber(1.35)).toBe(1.35);
  });
});

describe("draft text helpers", () => {
  it("prints a finite preset and turns a comma into a dot without inventing a number", () => {
    expect(draftText(1.35)).toBe("1.35");
    expect(draftText(0.6)).toBe("0.6");
    expect(draftText(2.5)).toBe("2.5");
    expect(draftText(2.2)).toBe("2.2");
    expect(draftText(Number.NaN)).toBe("");
    expect(withDecimalDot("2,1")).toBe("2.1");
    expect(withDecimalDot("MM")).toBe("MM");
    expect(withDecimalDot("")).toBe("");
  });
});

describe("useDraftNumber", () => {
  it("keeps each keystroke and derives the number only for the value", () => {
    const { result } = renderHook(() => useDraftNumber(1.35));
    expect(result.current.text).toBe("1.35");
    expect(result.current.value).toBe(1.35);

    act(() => result.current.onChange({ target: { value: "2." } }));
    expect(result.current.text).toBe("2.");
    expect(result.current.value).toBe(2);

    act(() => result.current.onChange({ target: { value: "2.1" } }));
    expect(result.current.text).toBe("2.1");
    expect(result.current.value).toBe(2.1);

    act(() => result.current.onChange({ target: { value: "1.2" } }));
    expect(result.current.text).toBe("1.2");
    expect(result.current.value).toBe(1.2);

    act(() => result.current.onChange({ target: { value: "2,1" } }));
    expect(result.current.text).toBe("2,1");
    expect(result.current.value).toBe(2.1);

    act(() => result.current.onChange({ target: { value: "" } }));
    expect(result.current.text).toBe("");
    expect(result.current.value).toBeNaN();

    act(() => result.current.reset(0.6));
    expect(result.current.text).toBe("0.6");
    expect(result.current.value).toBe(0.6);
  });
});
