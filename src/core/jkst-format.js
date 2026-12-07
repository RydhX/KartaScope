/**
 * JKST v1 — GPU-Native Quantized Binary Spatial Tile Format.
 * Shared between offline Node.js compiler (scripts/world-compiler/) and
 * browser Tile Decode Worker (src/workers/tile-decode.worker.js).
 *
 * Strictly bounds-checked against truncated or malformed inputs.
 */

export const JKST_MAGIC = 0x54534b4a; // 'JKST' LE
export const JKST_VERSION = 1;
export const JKST_HEADER_BYTES = 32;
export const JKST_ENTRY_BYTES = 64;

export const ATTR_POS16     = 1 << 0; // Int16x3 tile-local quantized (scaleXZ, scaleY)
export const ATTR_NRM_OCT8  = 1 << 1; // Int8x2 octahedral normal
export const ATTR_COL_RGBA8 = 1 << 2; // Uint8x4 normalized RGBA color
export const ATTR_UVW_I16   = 1 << 3; // Int16x2 scaled 0.05m (wraps per-wall modulo 1600m)
export const ATTR_TAN_OCT8  = 1 << 4; // Int8x2 octahedral tangent
export const ATTR_INFO_U16  = 1 << 5; // Uint16x4 [seed*65535, style*100, isRoof, topH*50]
export const ATTR_FLOOR_U16 = 1 << 6; // Uint16 (floorH * 100)
export const ATTR_META_PKD  = 1 << 7; // Int32x3 [featureId, (hs&255)|(round(mh*10)<<8), packedCol]
export const ATTR_MINZ_U16  = 1 << 8; // Uint16 (minZ * 100)
export const ATTR_UV_U16    = 1 << 9; // Uint16x2 normalized [0..65535]

export const MESH_FLAG_CAST_SHADOW = 1 << 0;
export const MESH_FLAG_RECV_SHADOW = 1 << 1;
export const MESH_FLAG_LAYER1      = 1 << 2;
export const MESH_FLAG_INDEX_U32   = 1 << 3;

export const MAT_TIER = {
  BLDG_FULL: 0,
  BLDG_LOD2: 1,
  ARCH_CONC: 2,
  ARCH_METAL: 3,
  ARCH_WIN: 4,
  ARCH_SHOPWIN: 5,
  ARCH_PROP: 6,
  STREET: 7,
  SHRUB: 8,
  ROAD: 9,
  KERB: 10,
  TREE_WOOD: 11,
  TREE_LEAF: 12,
};

/** Encode unit 3D vector to 2 signed bytes [-127, 127] via octahedral mapping */
export function encodeOct8(nx, ny, nz, out, off) {
  const invL1 = 1 / (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1);
  let ox = nx * invL1;
  let oy = ny * invL1;
  if (nz < 0) {
    const px = ox, py = oy;
    ox = (1 - Math.abs(py)) * (px >= 0 ? 1 : -1);
    oy = (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
  }
  out[off] = Math.max(-127, Math.min(127, Math.round(ox * 127)));
  out[off + 1] = Math.max(-127, Math.min(127, Math.round(oy * 127)));
}

/** Decode 2 octahedral signed bytes [-127, 127] back into unit 3D float vector */
export function decodeOct8(ix, iy, out, off) {
  let ox = ix / 127;
  let oy = iy / 127;
  let nz = 1 - Math.abs(ox) - Math.abs(oy);
  if (nz < 0) {
    const px = ox, py = oy;
    ox = (1 - Math.abs(py)) * (px >= 0 ? 1 : -1);
    oy = (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
  }
  const len = Math.hypot(ox, oy, nz) || 1;
  out[off] = ox / len;
  out[off + 1] = oy / len;
  out[off + 2] = nz / len;
}

function align4(n) {
  return (n + 3) & ~3;
}

/**
 * Encode an array of quantized mesh descriptors into a single JKST v1 Uint8Array.
 * Each mesh entry provides pre-packed TypedArrays corresponding to its attrMask.
 */
export function encodeJKST({ originX = 0, originZ = 0, scaleXZ = 0.01, scaleY = 0.01, flags = 0, meshes = [] }) {
  const tableBytes = JKST_HEADER_BYTES + meshes.length * JKST_ENTRY_BYTES;
  let totalBytes = align4(tableBytes);
  const payloads = [];

  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i];
    const vc = m.vertexCount | 0;
    const ic = m.indexCount | 0;
    const mask = m.attrMask | 0;
    const useU32 = ic > 0 && !!(m.meshFlags & MESH_FLAG_INDEX_U32);

    const chunks = [];
    let byteLen = 0;
    const pushArr = (ta) => {
      const u8 = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
      chunks.push(u8);
      byteLen += align4(u8.byteLength);
    };

    if (mask & ATTR_POS16) pushArr(m.pos16);
    if (mask & ATTR_NRM_OCT8) pushArr(m.nrmOct8);
    if (mask & ATTR_COL_RGBA8) pushArr(m.col8);
    if (mask & ATTR_UVW_I16) pushArr(m.uvW16);
    if (mask & ATTR_TAN_OCT8) pushArr(m.tanOct8);
    if (mask & ATTR_INFO_U16) pushArr(m.info16);
    if (mask & ATTR_FLOOR_U16) pushArr(m.floor16);
    if (mask & ATTR_META_PKD) pushArr(m.metaPkd);
    if (mask & ATTR_MINZ_U16) pushArr(m.minZ16);
    if (mask & ATTR_UV_U16) pushArr(m.uv16);
    if (ic > 0) pushArr(useU32 ? m.indices32 : m.indices16);

    const dataOffset = totalBytes;
    totalBytes += align4(byteLen);
    payloads.push({ m, vc, ic, mask, dataOffset, byteLen, chunks });
  }

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, JKST_MAGIC, true);
  dv.setUint16(4, JKST_VERSION, true);
  dv.setUint16(6, meshes.length, true);
  dv.setFloat32(8, originX, true);
  dv.setFloat32(12, originZ, true);
  dv.setFloat32(16, scaleXZ, true);
  dv.setFloat32(20, scaleY, true);
  dv.setUint32(24, flags, true);
  dv.setUint32(28, 0, true);

  for (let i = 0; i < payloads.length; i++) {
    const p = payloads[i];
    const m = p.m;
    const base = JKST_HEADER_BYTES + i * JKST_ENTRY_BYTES;
    dv.setUint16(base + 0, m.materialTierId | 0, true);
    dv.setUint16(base + 2, p.mask, true);
    dv.setUint16(base + 4, m.lodBand | 0, true);
    dv.setUint16(base + 6, m.meshFlags | 0, true);
    dv.setUint32(base + 8, p.vc, true);
    dv.setUint32(base + 12, p.ic, true);
    dv.setUint32(base + 16, p.dataOffset, true);
    dv.setUint32(base + 20, p.byteLen, true);
    const bb = m.aabb || [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < 6; k++) dv.setFloat32(base + 24 + k * 4, bb[k], true);
    dv.setFloat32(base + 48, m.minZ || 0, true);
    dv.setFloat32(base + 52, m.castZ || 0, true);
    dv.setUint32(base + 56, 0, true);
    dv.setUint32(base + 60, 0, true);

    let cursor = p.dataOffset;
    for (let c = 0; c < p.chunks.length; c++) {
      const ch = p.chunks[c];
      out.set(ch, cursor);
      cursor += align4(ch.byteLength);
    }
  }

  return out;
}

/**
 * Decode a JKST v1 ArrayBuffer into ready-to-upload Float32/Uint8/Uint16/Uint32 TypedArrays
 * plus a list of Transferable ArrayBuffers for zero-copy Worker -> Main Thread handoff.
 */
export function decodeJKST(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < JKST_HEADER_BYTES) {
    throw new Error(`JKST truncated header (${arrayBuffer?.byteLength || 0} bytes)`);
  }
  const dv = new DataView(arrayBuffer);
  const magic = dv.getUint32(0, true);
  if (magic !== JKST_MAGIC) throw new Error(`Invalid JKST magic: 0x${magic.toString(16)}`);
  const version = dv.getUint16(4, true);
  if (version !== JKST_VERSION) throw new Error(`Unsupported JKST version: ${version}`);

  const meshCount = dv.getUint16(6, true);
  const originX = dv.getFloat32(8, true);
  const originZ = dv.getFloat32(12, true);
  const scaleXZ = dv.getFloat32(16, true);
  const scaleY = dv.getFloat32(20, true);
  const flags = dv.getUint32(24, true);

  const tableEnd = JKST_HEADER_BYTES + meshCount * JKST_ENTRY_BYTES;
  if (tableEnd > arrayBuffer.byteLength) {
    throw new Error(`JKST truncated mesh table (${tableEnd} > ${arrayBuffer.byteLength})`);
  }

  const meshes = new Array(meshCount);
  const transfer = [];

  for (let i = 0; i < meshCount; i++) {
    const base = JKST_HEADER_BYTES + i * JKST_ENTRY_BYTES;
    const materialTierId = dv.getUint16(base + 0, true);
    const attrMask = dv.getUint16(base + 2, true);
    const lodBand = dv.getUint16(base + 4, true);
    const meshFlags = dv.getUint16(base + 6, true);
    const vertexCount = dv.getUint32(base + 8, true);
    const indexCount = dv.getUint32(base + 12, true);
    const dataOffset = dv.getUint32(base + 16, true);
    const dataByteLength = dv.getUint32(base + 20, true);
    const aabb = [
      dv.getFloat32(base + 24, true), dv.getFloat32(base + 28, true), dv.getFloat32(base + 32, true),
      dv.getFloat32(base + 36, true), dv.getFloat32(base + 40, true), dv.getFloat32(base + 44, true),
    ];
    const minZ = dv.getFloat32(base + 48, true);
    const castZ = dv.getFloat32(base + 52, true);

    if (dataOffset + dataByteLength > arrayBuffer.byteLength) {
      throw new Error(`JKST mesh #${i} payload out of bounds`);
    }

    let cursor = dataOffset;
    const readSlice = (byteLen) => {
      if (cursor + byteLen > dataOffset + dataByteLength) {
        throw new Error(`JKST mesh #${i} attribute overrun`);
      }
      const off = cursor;
      cursor += align4(byteLen);
      return off;
    };

    const attrs = {};
    if (attrMask & ATTR_POS16) {
      const off = readSlice(vertexCount * 3 * 2);
      const q = new Int16Array(arrayBuffer, off, vertexCount * 3);
      const pos = new Float32Array(vertexCount * 3);
      for (let v = 0; v < vertexCount; v++) {
        const k = v * 3;
        pos[k] = originX + q[k] * scaleXZ;
        pos[k + 1] = q[k + 1] * scaleY;
        pos[k + 2] = originZ + q[k + 2] * scaleXZ;
      }
      attrs.position = pos;
      transfer.push(pos.buffer);
    }

    if (attrMask & ATTR_NRM_OCT8) {
      const off = readSlice(vertexCount * 2);
      const q = new Int8Array(arrayBuffer, off, vertexCount * 2);
      const nrm = new Float32Array(vertexCount * 3);
      for (let v = 0; v < vertexCount; v++) {
        decodeOct8(q[v * 2], q[v * 2 + 1], nrm, v * 3);
      }
      attrs.normal = nrm;
      transfer.push(nrm.buffer);
    }

    if (attrMask & ATTR_COL_RGBA8) {
      const off = readSlice(vertexCount * 4);
      const col = new Uint8Array(vertexCount * 4);
      col.set(new Uint8Array(arrayBuffer, off, vertexCount * 4));
      attrs.color = col;
      transfer.push(col.buffer);
    }

    if (attrMask & ATTR_UVW_I16) {
      const off = readSlice(vertexCount * 2 * 2);
      const q = new Int16Array(arrayBuffer, off, vertexCount * 2);
      const uvW = new Float32Array(vertexCount * 2);
      for (let v = 0; v < vertexCount * 2; v++) uvW[v] = q[v] * 0.05;
      attrs.aUvW = uvW;
      transfer.push(uvW.buffer);
    }

    if (attrMask & ATTR_TAN_OCT8) {
      const off = readSlice(vertexCount * 2);
      const q = new Int8Array(arrayBuffer, off, vertexCount * 2);
      const tan = new Float32Array(vertexCount * 3);
      for (let v = 0; v < vertexCount; v++) {
        decodeOct8(q[v * 2], q[v * 2 + 1], tan, v * 3);
      }
      attrs.aTan = tan;
      transfer.push(tan.buffer);
    }

    if (attrMask & ATTR_INFO_U16) {
      const off = readSlice(vertexCount * 4 * 2);
      const q = new Uint16Array(arrayBuffer, off, vertexCount * 4);
      const info = new Float32Array(vertexCount * 4);
      for (let v = 0; v < vertexCount; v++) {
        const k = v * 4;
        info[k] = q[k] * (1 / 65535);
        info[k + 1] = q[k + 1] * 0.01;
        info[k + 2] = q[k + 2];
        info[k + 3] = q[k + 3] * 0.02;
      }
      attrs.aInfo = info;
      transfer.push(info.buffer);
    }

    if (attrMask & ATTR_FLOOR_U16) {
      const off = readSlice(vertexCount * 2);
      const q = new Uint16Array(arrayBuffer, off, vertexCount);
      const fl = new Float32Array(vertexCount);
      for (let v = 0; v < vertexCount; v++) fl[v] = q[v] * 0.01;
      attrs.aFloor = fl;
      transfer.push(fl.buffer);
    }

    if (attrMask & ATTR_META_PKD) {
      const off = readSlice(vertexCount * 3 * 4);
      const q = new Int32Array(arrayBuffer, off, vertexCount * 3);
      const meta = new Float32Array(vertexCount * 4);
      for (let v = 0; v < vertexCount; v++) {
        const s = v * 3;
        const d = v * 4;
        const packedHsMh = q[s + 1];
        meta[d] = q[s];
        meta[d + 1] = packedHsMh & 255;
        meta[d + 2] = q[s + 2];
        meta[d + 3] = (packedHsMh >>> 8) * 0.1;
      }
      attrs.aMeta = meta;
      transfer.push(meta.buffer);
    }

    if (attrMask & ATTR_MINZ_U16) {
      const off = readSlice(vertexCount * 2);
      const q = new Uint16Array(arrayBuffer, off, vertexCount);
      const mz = new Float32Array(vertexCount);
      for (let v = 0; v < vertexCount; v++) mz[v] = q[v] * 0.01;
      attrs.aStrMinZ = mz;
      transfer.push(mz.buffer);
    }

    if (attrMask & ATTR_UV_U16) {
      const off = readSlice(vertexCount * 2 * 2);
      const q = new Uint16Array(arrayBuffer, off, vertexCount * 2);
      const uv = new Float32Array(vertexCount * 2);
      for (let v = 0; v < vertexCount * 2; v++) uv[v] = q[v] * (1 / 65535);
      attrs.uv = uv;
      transfer.push(uv.buffer);
    }

    let index = null;
    if (indexCount > 0) {
      const useU32 = !!(meshFlags & MESH_FLAG_INDEX_U32);
      const off = readSlice(indexCount * (useU32 ? 4 : 2));
      if (useU32) {
        index = new Uint32Array(indexCount);
        index.set(new Uint32Array(arrayBuffer, off, indexCount));
      } else {
        index = new Uint16Array(indexCount);
        index.set(new Uint16Array(arrayBuffer, off, indexCount));
      }
      transfer.push(index.buffer);
    }

    meshes[i] = {
      materialTierId, attrMask, lodBand, meshFlags,
      vertexCount, indexCount, aabb, minZ, castZ,
      attrs, index,
    };
  }

  return { originX, originZ, scaleXZ, scaleY, flags, meshes, transfer };
}
