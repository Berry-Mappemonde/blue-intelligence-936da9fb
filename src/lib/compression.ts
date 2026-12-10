/**
 * Transparent lossless gzip envelope for large relay payloads.
 * - Compresses payloads exceeding 32 KB (32_768 chars) before storing in bi_relay_entries / bi_snapshots.
 * - Stores as JSON wrapper: {"__bi_gz64__": "<base64Gzip>"} since both tables use jsonb for body.
 * - On read, detects the wrapper and transparently decompresses back to the exact original string.
 * - Legacy uncompressed rows are read as-is (100% backward compatibility, zero migration).
 *
 * Uses Web CompressionStream/DecompressionStream APIs available in Cloudflare Workers
 * and modern Node.js (>= 18). Falls back to node:zlib if Web streams are unavailable.
 */

export const GZIP_THRESHOLD = 32_768; // 32 KB character threshold
export const GZIP_WRAPPER_KEY = "__bi_gz64__";

/**
 * Checks if a value is a gzip-compressed envelope.
 */
export function isGzipEnvelope(value: unknown): value is { [GZIP_WRAPPER_KEY]: string } {
  return (
    value != null &&
    typeof value === "object" &&
    GZIP_WRAPPER_KEY in value &&
    typeof (value as Record<string, unknown>)[GZIP_WRAPPER_KEY] === "string"
  );
}

/**
 * Compresses a string to base64-encoded gzip.
 * Prefers node:zlib in Node.js for reliability; uses Web CompressionStream
 * in Cloudflare Workers/browsers where node:zlib is unavailable.
 */
export async function gzipToBase64(text: string): Promise<string> {
  // In Node.js (including Vitest), prefer node:zlib which is faster and more reliable.
  // In Cloudflare Workers/browsers, node:zlib is unavailable, so use Web streams.
  const isNode = typeof process !== "undefined" && process.versions?.node;
  if (!isNode) {
    // Cloudflare Workers / browser: use Web CompressionStream API
    if (typeof CompressionStream === "function") {
      try {
        const encoder = new TextEncoder();
        const data = encoder.encode(text);
        const stream = new CompressionStream("gzip");
        const writer = stream.writable.getWriter();
        await writer.write(data);
        await writer.close();
        const compressed = await new Response(stream.readable).arrayBuffer();
        return base64FromBytes(new Uint8Array(compressed));
      } catch {
        // Fall through to node:zlib fallback (may work in some Node-like envs)
      }
    }
  }

  // Node.js or fallback: use node:zlib
  try {
    const { gzipSync } = await import("node:zlib");
    const compressed = gzipSync(Buffer.from(text, "utf8"));
    return Buffer.from(compressed).toString("base64");
  } catch {
    throw new Error("No gzip implementation available (CompressionStream or node:zlib)");
  }
}

/**
 * Decompresses a base64-encoded gzip string back to the original text.
 * Prefers node:zlib in Node.js for reliability; uses Web DecompressionStream
 * in Cloudflare Workers/browsers where node:zlib is unavailable.
 */
export async function gunzipFromBase64(base64: string): Promise<string> {
  // In Node.js (including Vitest), prefer node:zlib which is faster and more reliable.
  // In Cloudflare Workers/browsers, node:zlib is unavailable, so use Web streams.
  const isNode = typeof process !== "undefined" && process.versions?.node;
  if (!isNode) {
    // Cloudflare Workers / browser: use Web DecompressionStream API
    if (typeof DecompressionStream === "function") {
      try {
        const bytes = base64ToBytes(base64);
        const stream = new DecompressionStream("gzip");
        const writer = stream.writable.getWriter();
        await writer.write(bytes as unknown as BufferSource);
        await writer.close();
        const decompressed = await new Response(stream.readable).arrayBuffer();
        return new TextDecoder().decode(new Uint8Array(decompressed));
      } catch {
        // Fall through to node:zlib fallback (may work in some Node-like envs)
      }
    }
  }

  // Node.js or fallback: use node:zlib
  try {
    const { gunzipSync } = await import("node:zlib");
    const compressed = Buffer.from(base64, "base64");
    const decompressed = gunzipSync(compressed);
    return Buffer.from(decompressed).toString("utf8");
  } catch {
    throw new Error("No gunzip implementation available (DecompressionStream or node:zlib)");
  }
}

/**
 * Converts Uint8Array to base64 string using chunked iteration to avoid
 * V8 call-stack overflow (RangeError: Maximum call stack size exceeded)
 * when spreading large buffers into String.fromCharCode.apply.
 * Uses btoa in browser/Workers, Buffer in Node.
 */
function base64FromBytes(bytes: Uint8Array): string {
  if (typeof btoa === "function") {
    // Cloudflare Workers, browsers — chunked to avoid stack overflow on >64KB
    const CHUNK = 8192;
    let binary = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const chunk = bytes.subarray(i, i + CHUNK);
      for (let j = 0; j < chunk.length; j++) {
        binary += String.fromCharCode(chunk[j]!);
      }
    }
    return btoa(binary);
  }
  // Node.js
  return Buffer.from(bytes).toString("base64");
}

/**
 * Converts base64 string to Uint8Array using chunked iteration.
 * Uses atob in browser/Workers, Buffer in Node.
 */
function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === "function") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    const CHUNK = 8192;
    for (let i = 0; i < binary.length; i += CHUNK) {
      const end = Math.min(i + CHUNK, binary.length);
      for (let j = i; j < end; j++) {
        bytes[j] = binary.charCodeAt(j);
      }
    }
    return bytes;
  }
  // Node.js
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

/**
 * Wraps a string in a gzip envelope if it exceeds the threshold.
 * Returns the original string if under threshold, or the JSON wrapper if compressed.
 */
export async function maybeCompress(text: string): Promise<string | object> {
  if (text.length <= GZIP_THRESHOLD) {
    return text;
  }
  const base64 = await gzipToBase64(text);
  return { [GZIP_WRAPPER_KEY]: base64 };
}

/**
 * Unwraps a gzip envelope if present, otherwise returns the value as-is.
 * Handles both string (legacy) and object (compressed) payloads.
 * Fail-open: if decompression fails on a corrupted row, treat as cache miss
 * by returning a special sentinel that callers can detect, or throw a
 * controlled error that the relay store catches and converts to undefined.
 */
export async function maybeDecompress(value: unknown): Promise<string> {
  if (typeof value === "string") {
    return value; // Legacy uncompressed row
  }
  if (isGzipEnvelope(value)) {
    try {
      return await gunzipFromBase64(value[GZIP_WRAPPER_KEY]);
    } catch {
      // Corrupted gzip envelope — throw a tagged error that the relay store
      // catches and treats as a cache miss (returns undefined)
      const err = new Error("GZIP_DECOMPRESSION_FAILED") as Error & { code: string };
      err.code = "GZIP_DECOMPRESSION_FAILED";
      throw err;
    }
  }
  // Unexpected format — return JSON string to avoid data loss
  return JSON.stringify(value);
}

/**
 * Computes a deterministic hash of the logical (uncompressed) content for
 * identical-rewrite checks. This ensures unchanged payloads never trigger
 * a DB upsert regardless of whether they're stored compressed or not.
 */
export async function contentHash(text: string): Promise<string> {
  // Use a simple but fast hash — SubtleCrypto SHA-256 truncated to 32 chars
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = new Uint8Array(hashBuffer);
    return Array.from(hashArray)
      .slice(0, 16)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback: simple hash for environments without crypto.subtle
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return `fallback-${hash.toString(16)}`;
}
