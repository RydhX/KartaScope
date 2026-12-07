import { isSyntheticDataMode } from '../../config/city-config.js';

/**
 * Async loader & O(1) typed lookup for precompiled parcel metadata (public/compiled/parcels.bin.gz)
 * and 512x512 site surface trim sheet (public/compiled/site-trim.bin.gz, 2x2 tiles of 256x256).
 * Isolated from src/core/compiled-loader.js so both systems compose cleanly without collisions.
 */

const PARCEL_MAGIC = 0x32504b4a; // 'JKP2' little-endian
const PARCEL_VERSION = 2;
const PARCEL_HEADER_BYTES = 8;
const PARCEL_STRIDE = 20;

export function fnv1a32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function murmur3_32(str, seed = 0x9e3779b1) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    let k = str.charCodeAt(i);
    k = Math.imul(k, 0xcc9e2d51) >>> 0;
    k = ((k << 15) | (k >>> 17)) >>> 0;
    k = Math.imul(k, 0x1b873593) >>> 0;
    h ^= k;
    h = ((h << 13) | (h >>> 19)) >>> 0;
    h = (Math.imul(h, 5) + 0xe6546b64) >>> 0;
  }
  h ^= str.length;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

async function fetchGunzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf);
  if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
    return await new Response(
      new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).arrayBuffer();
  }
  return buf;
}

/**
 * Compact O(1) open-addressing hash table mapping collision-free 64-bit OSM building ID hashes
 * (lo32 = FNV-1a, hi32 = Murmur3-32) to their 20-byte record offset inside JKP2 parcels.bin.
 * Zero per-building JS objects!
 */
export class ParcelStore {
  constructor(arrayBuffer, count, stride = PARCEL_STRIDE) {
    this.dv = new DataView(arrayBuffer);
    if (arrayBuffer.byteLength < PARCEL_HEADER_BYTES + count * stride) {
      throw new Error(`Truncated parcels.bin: ${arrayBuffer.byteLength}`);
    }
    const magic = this.dv.getUint32(0, true);
    const ver = this.dv.getUint16(4, true);
    const hdrStride = this.dv.getUint16(6, true);
    if (magic !== PARCEL_MAGIC || ver !== PARCEL_VERSION || hdrStride !== stride) {
      throw new Error(`Invalid parcels.bin header (magic=0x${magic.toString(16)}, ver=${ver}, stride=${hdrStride})`);
    }
    this.count = count;
    this.stride = stride;
    // Next power of 2 >= count * 2 for fast open addressing (<50% load factor)
    let cap = 1024;
    while (cap < count * 2) cap <<= 1;
    this.mask = cap - 1;
    this.keysLo = new Uint32Array(cap);
    this.keysHi = new Uint32Array(cap);
    this.vals = new Int32Array(cap);
    this.vals.fill(-1);
    for (let i = 0; i < count; i++) {
      const off = PARCEL_HEADER_BYTES + i * stride;
      const lo = this.dv.getUint32(off, true);
      const hi = this.dv.getUint32(off + 4, true);
      let slot = (lo ^ hi) & this.mask;
      while (this.vals[slot] !== -1) slot = (slot + 1) & this.mask;
      this.keysLo[slot] = lo;
      this.keysHi[slot] = hi;
      this.vals[slot] = off;
    }
  }

  getOffset(id, partIdx = 0) {
    const s = partIdx > 0 ? `${id}#${partIdx}` : String(id);
    const lo = fnv1a32(s);
    const hi = murmur3_32(s);
    let slot = (lo ^ hi) & this.mask;
    while (true) {
      const v = this.vals[slot];
      if (v === -1) return -1;
      if (this.keysLo[slot] === lo && this.keysHi[slot] === hi) return v;
      slot = (slot + 1) & this.mask;
    }
  }

  /** Populate a reusable target object (zero GC allocation in hot loops) or return null. */
  readInto(id, out, partIdx = 0) {
    const off = this.getOffset(id, partIdx);
    if (off < 0) return null;
    const dv = this.dv;
    out.frontEdge = dv.getUint8(off + 8);
    out.secondEdge = dv.getUint8(off + 9);
    out.frontClearM = dv.getUint16(off + 10, true) * 0.01;
    out.sideClearL = dv.getUint8(off + 12) * 0.1;
    out.sideClearR = dv.getUint8(off + 13) * 0.1;
    out.roadClass = dv.getUint8(off + 14);
    const flags = dv.getUint8(off + 15);
    out.flags = flags;
    out.isCorner = (flags & 1) !== 0;
    out.touchRow = (flags & 2) !== 0;
    out.nearArterial = (flags & 4) !== 0;
    out.hasForecourt = (flags & 8) !== 0;
    out.isStandalone = (flags & 16) !== 0;
    out.age = dv.getUint8(off + 16) / 255;
    out.frontEdgeLen = dv.getUint8(off + 17) * 0.1;
    out.secondClearM = dv.getUint16(off + 18, true) * 0.01;
    return out;
  }
}

export async function loadParcelAssets(baseUrl = './', { loadSiteTrim = false } = {}) {
  if (isSyntheticDataMode()) return null;
  const base = baseUrl.replace(/\/?$/, '/');
  try {
    const metaRes = await fetch(`${base}compiled/parcels-meta.json`);
    if (!metaRes.ok) return null;
    const meta = await metaRes.json();
    if (!meta || meta.version !== PARCEL_VERSION || !meta.parcels) return null;

    // Defer site-trim.bin.gz (1.55 MB) while PlaceStreamer / buildModules() is uninvoked;
    // parcels.bin.gz remains active for PARCEL_STORE tree & street-furniture clearance.
    // Pass { loadSiteTrim: true } when re-enabling PlaceStreamer.
    const wantTrim = Boolean(loadSiteTrim && meta.siteTrim);
    const [pBuf, tBuf] = await Promise.all([
      fetchGunzip(`${base}compiled/parcels.bin.gz`),
      wantTrim ? fetchGunzip(`${base}compiled/site-trim.bin.gz`) : Promise.resolve(null),
    ]);

    const store = new ParcelStore(pBuf, meta.parcels.count, meta.parcels.stride || PARCEL_STRIDE);
    let siteTrim = null;
    if (wantTrim && tBuf) {
      const W = meta.siteTrim.w || meta.siteTrim.size || 512;
      const H = meta.siteTrim.h || meta.siteTrim.size || 512;
      const planeLen = W * H * 4;
      const trimBytes = new Uint8Array(tBuf);
      if (trimBytes.byteLength !== planeLen * 2) {
        throw new Error(`Invalid site-trim size: ${trimBytes.byteLength}`);
      }
      siteTrim = {
        w: W,
        h: H,
        cols: meta.siteTrim.cols || 2,
        rows: meta.siteTrim.rows || 2,
        size: W,
        albedo: trimBytes.subarray(0, planeLen),
        pbr: trimBytes.subarray(planeLen, planeLen * 2),
      };
    }
    return {
      meta,
      store,
      siteTrim,
    };
  } catch (err) {
    console.warn('[KartaScope parcel-loader] Fallback to runtime parcel inference:', err?.message || err);
    return null;
  }
}
