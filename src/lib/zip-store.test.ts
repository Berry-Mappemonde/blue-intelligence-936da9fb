import { describe, expect, it } from "vitest";
import { crc32 } from "./crc32";
import { buildStoredZip, dosDateTimeUtc, parseStoredZip } from "./zip-store";

const text = new TextEncoder();

function entry(path: string, value: string) {
  return { path, data: text.encode(value) };
}

describe("stored ZIP", () => {
  const modifiedAt = new Date("2026-12-04T02:57:00.000Z");

  it("writes DOS timestamps from the UTC clock", () => {
    const stamp = dosDateTimeUtc(modifiedAt);
    expect(stamp.time).toBe((2 << 11) | (57 << 5));
    expect(stamp.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 4);
  });

  it("round-trips local headers and the central directory", () => {
    const zip = buildStoredZip(
      [entry("notes/readme.txt", "hello"), entry("data/check.txt", "123456789")],
      modifiedAt,
    );
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    const parsed = parseStoredZip(zip);
    expect(parsed.comment.length).toBe(0);
    expect(parsed.entries.map((item) => item.path)).toEqual(["data/check.txt", "notes/readme.txt"]);
    const check = parsed.entries[0];
    expect(check).toBeDefined();
    if (!check) return;
    expect(check.method).toBe(0);
    expect(check.flags & 0x0800).toBe(0x0800);
    expect(check.compressedSize).toBe(check.uncompressedSize);
    expect(check.uncompressedSize).toBe(9);
    expect(check.crc32).toBe(0xcbf43926);
    expect(check.crc32).toBe(crc32(check.data));
    expect(new TextDecoder().decode(check.data)).toBe("123456789");
    expect(check.dosTime).toBe((2 << 11) | (57 << 5));
    expect(check.dosDate).toBe(((2026 - 1980) << 9) | (12 << 5) | 4);
    expect(new TextDecoder().decode(parsed.entries[1]?.data ?? new Uint8Array())).toBe("hello");
  });

  it("is byte-identical for the same entries and timestamp", () => {
    const first = buildStoredZip([entry("b.txt", "b"), entry("a.txt", "a")], modifiedAt);
    const second = buildStoredZip([entry("a.txt", "a"), entry("b.txt", "b")], modifiedAt);
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it("changes when the timestamp changes", () => {
    const first = buildStoredZip([entry("a.txt", "a")], modifiedAt);
    const second = buildStoredZip([entry("a.txt", "a")], new Date("2026-12-04T02:57:02.000Z"));
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(false);
  });

  it("rejects unsafe paths and duplicate names", () => {
    expect(() => buildStoredZip([entry("../secret.txt", "x")], modifiedAt)).toThrow(
      /Unsafe ZIP path/,
    );
    expect(() => buildStoredZip([entry("/tmp/x", "x")], modifiedAt)).toThrow(/Unsafe ZIP path/);
    expect(() => buildStoredZip([entry("a.txt", "x"), entry("a.txt", "y")], modifiedAt)).toThrow(
      /Duplicate ZIP path/,
    );
  });

  it("rejects a truncated archive", () => {
    const zip = buildStoredZip([entry("a.txt", "abc")], modifiedAt);
    expect(() => parseStoredZip(zip.subarray(0, zip.length - 8))).toThrow();
  });
});
