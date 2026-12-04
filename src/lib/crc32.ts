// ISO-HDLC CRC-32 (ITU-T V.42), the algorithm ZIP uses.
// Polynomial 0xEDB88320 (reflected), init 0xFFFFFFFF, xorout 0xFFFFFFFF.

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let crc = n;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (0xedb88320 ^ (crc >>> 1)) : crc >>> 1;
    }
    table[n] = crc >>> 0;
  }
  return table;
})();

/** CRC-32 of the raw bytes. The result is an unsigned 32-bit integer. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    const byte = data[index] ?? 0;
    const mixed = (crc ^ byte) & 0xff;
    const next = CRC32_TABLE[mixed];
    if (next === undefined) throw new Error("CRC32 table miss");
    crc = (crc >>> 8) ^ next;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Uppercase 8-digit hex, matching the ZIP / ITU test vector form. */
export function crc32Hex(data: Uint8Array): string {
  return crc32(data).toString(16).toUpperCase().padStart(8, "0");
}
