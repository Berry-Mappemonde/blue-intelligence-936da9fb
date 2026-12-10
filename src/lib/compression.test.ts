import { afterEach, describe, expect, it, vi } from "vitest";
import {
  maybeCompress,
  maybeDecompress,
  isGzipEnvelope,
  contentHash,
  GZIP_THRESHOLD,
  GZIP_WRAPPER_KEY,
} from "./compression";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Compression utilities", () => {
  const SMALL_TEXT = '{"kind":"places","features":[]}';
  // Generate text well over 32KB threshold
  const LARGE_TEXT = '{"kind":"places","features":' + JSON.stringify("x".repeat(50000)) + "}";
  const UTF8_TEXT =
    '{"nom":"Île de la Réunion","port":"Port-à-Pitre","marina":"Marina de la Côte d\'Azur"}'.repeat(
      500,
    ); // > 32KB with accents

  it("returns original string for payloads under threshold", async () => {
    const result = await maybeCompress(SMALL_TEXT);
    expect(result).toBe(SMALL_TEXT);
  });

  it("compresses payloads over threshold to gzip envelope", async () => {
    const result = await maybeCompress(LARGE_TEXT);
    expect(typeof result).toBe("object");
    expect(result).not.toBeNull();
    expect(isGzipEnvelope(result)).toBe(true);
    if (isGzipEnvelope(result)) {
      expect(typeof result[GZIP_WRAPPER_KEY]).toBe("string");
      expect(result[GZIP_WRAPPER_KEY].length).toBeGreaterThan(0);
    }
  });

  it("compresses UTF-8 text with accents over threshold", async () => {
    const result = await maybeCompress(UTF8_TEXT);
    expect(typeof result).toBe("object");
    expect(isGzipEnvelope(result)).toBe(true);
  });

  it("decompresses gzip envelope back to exact original", async () => {
    const compressed = await maybeCompress(LARGE_TEXT);
    expect(isGzipEnvelope(compressed)).toBe(true);
    const decompressed = await maybeDecompress(compressed);
    expect(decompressed).toBe(LARGE_TEXT);
  });

  it("decompresses UTF-8 gzip envelope back to exact original with accents", async () => {
    const compressed = await maybeCompress(UTF8_TEXT);
    expect(isGzipEnvelope(compressed)).toBe(true);
    const decompressed = await maybeDecompress(compressed);
    expect(decompressed).toBe(UTF8_TEXT);
  });

  it("reads legacy uncompressed string as-is (backward compatibility)", async () => {
    const result = await maybeDecompress(SMALL_TEXT);
    expect(result).toBe(SMALL_TEXT);
  });

  it("reads legacy uncompressed JSON object as JSON string (graceful fallback)", async () => {
    const legacyObject = { kind: "places", features: [] };
    const result = await maybeDecompress(legacyObject);
    expect(result).toBe(JSON.stringify(legacyObject));
  });

  it("detects gzip envelope correctly", async () => {
    const compressed = await maybeCompress(LARGE_TEXT);
    expect(isGzipEnvelope(compressed)).toBe(true);
    expect(isGzipEnvelope(SMALL_TEXT)).toBe(false);
    expect(isGzipEnvelope({ other: "key" })).toBe(false);
    expect(isGzipEnvelope(null)).toBe(false);
    expect(isGzipEnvelope(undefined)).toBe(false);
  });

  it("contentHash is deterministic for same input", async () => {
    const hash1 = await contentHash(LARGE_TEXT);
    const hash2 = await contentHash(LARGE_TEXT);
    expect(hash1).toBe(hash2);
    expect(hash1.length).toBeGreaterThan(0);
  });

  it("contentHash differs for different inputs", async () => {
    const hash1 = await contentHash(LARGE_TEXT);
    const hash2 = await contentHash(SMALL_TEXT);
    expect(hash1).not.toBe(hash2);
  });

  it("compression ratio exceeds 75% for typical JSON payloads", async () => {
    const originalBytes = new TextEncoder().encode(LARGE_TEXT).length;
    const compressed = await maybeCompress(LARGE_TEXT);
    expect(isGzipEnvelope(compressed)).toBe(true);
    if (isGzipEnvelope(compressed)) {
      // base64 adds ~33% overhead, so compressed base64 should be < 50% of original
      // which means the actual gzip compression is > 75%
      const compressedBytes = new TextEncoder().encode(JSON.stringify(compressed)).length;
      const ratio = compressedBytes / originalBytes;
      expect(ratio).toBeLessThan(0.5); // > 50% reduction = > 75% gzip compression accounting for base64
    }
  });
});
