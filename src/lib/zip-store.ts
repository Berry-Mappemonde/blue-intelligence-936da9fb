// Stored-method ZIP writer (compression method 0). No dependencies.
// Dates are the UTC clock of the caller, floored to the 2-second DOS step.
import { crc32 } from "./crc32";

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const VERSION = 20;
const UTF8_FLAG = 0x0800;
const METHOD_STORED = 0;

export interface ZipStoredEntry {
  /** POSIX path. No leading slash, no `..`, no backslash. */
  path: string;
  data: Uint8Array;
}

export interface ParsedZipEntry {
  path: string;
  data: Uint8Array;
  crc32: number;
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  dosTime: number;
  dosDate: number;
}

export interface ParsedZip {
  entries: ParsedZipEntry[];
  comment: Uint8Array;
}

export function dosDateTimeUtc(date: Date): { time: number; date: number } {
  const millis = date.getTime();
  if (!Number.isFinite(millis)) throw new Error("Invalid ZIP timestamp");
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  if (year < 1980 || year > 2107) throw new Error("ZIP timestamp is outside the DOS date range");
  if (month < 1 || month > 12 || day < 1 || day > 31) throw new Error("Invalid ZIP calendar date");
  const time = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (Math.floor(seconds / 2) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { time, date: dosDate };
}

function assertPath(path: string): void {
  if (!path || path.includes("\\") || path.startsWith("/") || path.includes("\0")) {
    throw new Error(`Unsafe ZIP path: ${path}`);
  }
  const parts = path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`Unsafe ZIP path: ${path}`);
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  let size = 0;
  for (const part of parts) size += part.length;
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  bytes[0] = value & 0xff;
  bytes[1] = (value >>> 8) & 0xff;
  return bytes;
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  bytes[0] = value & 0xff;
  bytes[1] = (value >>> 8) & 0xff;
  bytes[2] = (value >>> 16) & 0xff;
  bytes[3] = (value >>> 24) & 0xff;
  return bytes;
}

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Build a ZIP archive of stored (uncompressed) entries.
 * Paths are sorted by UTF-16 code unit so the same inputs are byte-identical.
 * Every entry shares `modifiedAt`. The general-purpose flag marks UTF-8 names.
 */
export function buildStoredZip(entries: readonly ZipStoredEntry[], modifiedAt: Date): Uint8Array {
  const stamp = dosDateTimeUtc(modifiedAt);
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const seen = new Set<string>();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of sorted) {
    assertPath(entry.path);
    if (seen.has(entry.path)) throw new Error(`Duplicate ZIP path: ${entry.path}`);
    seen.add(entry.path);
    if (entry.data.length > 0xffffffff) throw new Error(`ZIP entry too large: ${entry.path}`);
    const name = ascii(entry.path);
    if (name.length > 0xffff) throw new Error(`ZIP path too long: ${entry.path}`);
    const checksum = crc32(entry.data);
    const local = concat([
      u32(LOCAL_SIGNATURE),
      u16(VERSION),
      u16(UTF8_FLAG),
      u16(METHOD_STORED),
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0),
      name,
      entry.data,
    ]);
    const central = concat([
      u32(CENTRAL_SIGNATURE),
      u16(VERSION),
      u16(VERSION),
      u16(UTF8_FLAG),
      u16(METHOD_STORED),
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDir = concat(centrals);
  if (sorted.length > 0xffff || centralDir.length > 0xffffffff || offset > 0xffffffff) {
    throw new Error("ZIP is too large for the non-ZIP64 writer");
  }
  const eocd = concat([
    u32(EOCD_SIGNATURE),
    u16(0),
    u16(0),
    u16(sorted.length),
    u16(sorted.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concat([...locals, centralDir, eocd]);
}

function readU16(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 2 > bytes.length) throw new Error("ZIP truncated");
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) throw new Error("ZIP truncated");
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function findEocd(bytes: Uint8Array): number {
  const min = Math.max(0, bytes.length - 22 - 65535);
  for (let offset = bytes.length - 22; offset >= min; offset -= 1) {
    if (readU32(bytes, offset) !== EOCD_SIGNATURE) continue;
    const commentLength = readU16(bytes, offset + 20);
    if (offset + 22 + commentLength === bytes.length) return offset;
  }
  throw new Error("ZIP end of central directory not found");
}

/** Read a stored ZIP back. Local headers must agree with the central directory. */
export function parseStoredZip(bytes: Uint8Array): ParsedZip {
  const eocd = findEocd(bytes);
  const disk = readU16(bytes, eocd + 4);
  const cdDisk = readU16(bytes, eocd + 6);
  const recordsHere = readU16(bytes, eocd + 8);
  const records = readU16(bytes, eocd + 10);
  const cdSize = readU32(bytes, eocd + 12);
  const cdOffset = readU32(bytes, eocd + 16);
  const commentLength = readU16(bytes, eocd + 20);
  if (disk !== 0 || cdDisk !== 0 || recordsHere !== records) {
    throw new Error("ZIP spans disks; this reader accepts a single disk only");
  }
  if (cdOffset + cdSize > bytes.length) throw new Error("ZIP central directory is out of range");
  const entries: ParsedZipEntry[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let index = 0; index < records; index += 1) {
    if (readU32(bytes, cursor) !== CENTRAL_SIGNATURE)
      throw new Error("ZIP central header signature mismatch");
    const flags = readU16(bytes, cursor + 8);
    const method = readU16(bytes, cursor + 10);
    const dosTime = readU16(bytes, cursor + 12);
    const dosDate = readU16(bytes, cursor + 14);
    const checksum = readU32(bytes, cursor + 16);
    const compressedSize = readU32(bytes, cursor + 20);
    const uncompressedSize = readU32(bytes, cursor + 24);
    const nameLength = readU16(bytes, cursor + 28);
    const extraLength = readU16(bytes, cursor + 30);
    const commentLen = readU16(bytes, cursor + 32);
    const localOffset = readU32(bytes, cursor + 42);
    const nameStart = cursor + 46;
    const nameBytes = bytes.subarray(nameStart, nameStart + nameLength);
    const path = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
    cursor = nameStart + nameLength + extraLength + commentLen;
    if (cursor > cdEnd) throw new Error("ZIP central directory overruns its declared size");
    if ((flags & 0x0001) !== 0) throw new Error(`ZIP entry is encrypted: ${path}`);
    if ((flags & 0x0008) !== 0) throw new Error(`ZIP entry uses a data descriptor: ${path}`);
    if (method !== METHOD_STORED) throw new Error(`ZIP entry is not stored: ${path}`);
    if (compressedSize !== uncompressedSize) throw new Error(`ZIP stored sizes differ: ${path}`);
    if (readU32(bytes, localOffset) !== LOCAL_SIGNATURE)
      throw new Error(`ZIP local signature mismatch: ${path}`);
    const localFlags = readU16(bytes, localOffset + 6);
    const localMethod = readU16(bytes, localOffset + 8);
    const localTime = readU16(bytes, localOffset + 10);
    const localDate = readU16(bytes, localOffset + 12);
    const localCrc = readU32(bytes, localOffset + 14);
    const localCompressed = readU32(bytes, localOffset + 18);
    const localUncompressed = readU32(bytes, localOffset + 22);
    const localNameLength = readU16(bytes, localOffset + 26);
    const localExtraLength = readU16(bytes, localOffset + 28);
    const localName = new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength),
    );
    if (
      localFlags !== flags ||
      localMethod !== method ||
      localTime !== dosTime ||
      localDate !== dosDate ||
      localCrc !== checksum ||
      localCompressed !== compressedSize ||
      localUncompressed !== uncompressedSize ||
      localName !== path
    ) {
      throw new Error(`ZIP local header does not match the central directory: ${path}`);
    }
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + uncompressedSize;
    if (dataEnd > bytes.length) throw new Error(`ZIP data overruns the file: ${path}`);
    const data = bytes.subarray(dataStart, dataEnd);
    if (crc32(data) !== checksum) throw new Error(`ZIP CRC mismatch: ${path}`);
    entries.push({
      path,
      data,
      crc32: checksum,
      method,
      flags,
      compressedSize,
      uncompressedSize,
      localOffset,
      dosTime,
      dosDate,
    });
  }
  if (cursor !== cdEnd) throw new Error("ZIP central directory size does not match its entries");
  return { entries, comment: bytes.subarray(eocd + 22, eocd + 22 + commentLength) };
}
