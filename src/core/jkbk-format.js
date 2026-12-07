/**
 * JKBK v1 — Multi-Texture Pre-Baked City Raster Container.
 * Shared between offline compiler (scripts/world-compiler/city-bakes.mjs) and
 * browser loader / decode worker.
 *
 * Strictly bounds-checked against truncated or corrupted payloads.
 */

export const JKBK_MAGIC = 0x4b424b4a; // 'JKBK' LE
export const JKBK_VERSION = 1;
export const JKBK_HEADER_BYTES = 16;
export const JKBK_CREATOR = '0xNihilist';

function align4(n) {
  return (n + 3) & ~3;
}

/**
 * Pack named typed-array raster maps into one binary JKBK v1 Uint8Array.
 * @param {Array<{name:string, w:number, h:number, format:'r8'|'rgba8'|'rgba16f', data:Uint8Array|Uint16Array, extra?:object}>} entries
 */
export function encodeJKBK(entries) {
  const metaList = [];
  const rawChunks = [];
  let cursor = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const u8 = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    metaList.push({
      name: e.name,
      w: e.w | 0,
      h: e.h | 0,
      format: e.format,
      byteOffset: cursor,
      byteLength: u8.byteLength,
      extra: e.extra || null,
    });
    rawChunks.push(u8);
    cursor += align4(u8.byteLength);
  }

  const metaBytes = new TextEncoder().encode(JSON.stringify(metaList));
  const dataStart = align4(JKBK_HEADER_BYTES + metaBytes.byteLength);
  const totalBytes = dataStart + cursor;

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, JKBK_MAGIC, true);
  dv.setUint16(4, JKBK_VERSION, true);
  dv.setUint16(6, entries.length, true);
  dv.setUint32(8, metaBytes.byteLength, true);
  dv.setUint32(12, dataStart, true);
  out.set(metaBytes, JKBK_HEADER_BYTES);

  for (let i = 0; i < rawChunks.length; i++) {
    out.set(rawChunks[i], dataStart + metaList[i].byteOffset);
  }
  return out;
}

/**
 * Decode a JKBK v1 ArrayBuffer into named TypedArrays + Transferable buffer list.
 */
export function decodeJKBK(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < JKBK_HEADER_BYTES) {
    throw new Error(`JKBK truncated header (${arrayBuffer?.byteLength || 0} bytes)`);
  }
  const dv = new DataView(arrayBuffer);
  const magic = dv.getUint32(0, true);
  if (magic !== JKBK_MAGIC) throw new Error(`Invalid JKBK magic: 0x${magic.toString(16)}`);
  const version = dv.getUint16(4, true);
  if (version !== JKBK_VERSION) throw new Error(`Unsupported JKBK version: ${version}`);

  const metaLen = dv.getUint32(8, true);
  const dataStart = dv.getUint32(12, true);
  if (JKBK_HEADER_BYTES + metaLen > arrayBuffer.byteLength || dataStart > arrayBuffer.byteLength) {
    throw new Error('JKBK metadata table out of bounds');
  }

  const metaJson = new TextDecoder().decode(new Uint8Array(arrayBuffer, JKBK_HEADER_BYTES, metaLen));
  const metaList = JSON.parse(metaJson);
  const entries = {};
  const transfer = [];

  for (let i = 0; i < metaList.length; i++) {
    const m = metaList[i];
    const start = dataStart + m.byteOffset;
    const end = start + m.byteLength;
    if (start < dataStart || end > arrayBuffer.byteLength) {
      throw new Error(`JKBK entry '${m.name}' out of bounds`);
    }
    let data;
    if (m.format === 'rgba16f') {
      const buf = new ArrayBuffer(m.byteLength);
      new Uint8Array(buf).set(new Uint8Array(arrayBuffer, start, m.byteLength));
      data = new Uint16Array(buf);
      transfer.push(buf);
    } else {
      const copy = new Uint8Array(m.byteLength);
      copy.set(new Uint8Array(arrayBuffer, start, m.byteLength));
      data = copy;
      transfer.push(copy.buffer);
    }
    entries[m.name] = { w: m.w, h: m.h, format: m.format, data, extra: m.extra };
  }

  return { entries, transfer };
}
