import { describe, expect, it } from "vitest";
import { crc32, crc32Hex } from "./crc32";

const text = new TextEncoder();

describe("CRC32", () => {
  it("matches the ITU-T V.42 check value CRC32(\"123456789\") = CBF43926", () => {
    const bytes = text.encode("123456789");
    expect(crc32Hex(bytes)).toBe("CBF43926");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("returns 0 for an empty buffer", () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32Hex(new Uint8Array())).toBe("00000000");
  });
});
