import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  ATTR_FLOOR_U16, ATTR_INFO_U16, ATTR_META_PKD, ATTR_NRM_OCT8, ATTR_POS16,
  ATTR_TAN_OCT8, ATTR_UVW_I16, MAT_TIER, MESH_FLAG_CAST_SHADOW,
  MESH_FLAG_RECV_SHADOW, encodeJKST, encodeOct8,
} from '../../src/core/jkst-format.js';

const BLDG_ATTR_MASK = ATTR_POS16 | ATTR_NRM_OCT8 | ATTR_UVW_I16 | ATTR_TAN_OCT8 | ATTR_INFO_U16 | ATTR_FLOOR_U16 | ATTR_META_PKD;

function pts2(flat, Qd) {
  const n = flat.length >> 1;
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = [flat[i * 2] * Qd, flat[i * 2 + 1] * Qd];
  return out;
}

function areaR(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return s * 0.5;
}

function orientRings(rings) {
  return rings.map((r, i) => {
    const a = areaR(r);
    return (i === 0 ? a < 0 : a > 0) ? r.slice().reverse() : r;
  });
}

function centroid(ring) {
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i++) { x += ring[i][0]; z += ring[i][1]; }
  return [x / ring.length, z / ring.length];
}

function idSeed(id) {
  const s = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

function parseHex(c) {
  if (!c) return -1;
  const k = {
    white: '#ffffff', grey: '#9a9a9a', gray: '#9a9a9a', red: '#b5462f',
    brown: '#7a5a40', yellow: '#e2c46a', beige: '#d8cba8', blue: '#5a7fa8',
    green: '#5a8a5a', orange: '#d9823b',
  }[String(c).toLowerCase()] || c;
  const m = /^#?([0-9a-f]{6})$/i.exec(k);
  return m ? parseInt(m[1], 16) : -1;
}

/** Fast ear-clipping triangulator for arbitrary simple 2D polygons (zero Three.js Vector2 allocation) */
function triangulateSimple(ring) {
  const n = ring.length;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];
  if (n === 4) {
    const a = ring[0], b = ring[1], c = ring[2], d = ring[3];
    const s0 = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const s1 = (c[0] - b[0]) * (d[1] - c[1]) - (c[1] - b[1]) * (d[0] - c[0]);
    const s2 = (d[0] - c[0]) * (a[1] - d[1]) - (d[1] - c[1]) * (a[0] - d[0]);
    const s3 = (a[0] - d[0]) * (b[1] - a[1]) - (a[1] - d[1]) * (b[0] - a[0]);
    if ((s0 >= 0 && s1 >= 0 && s2 >= 0 && s3 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0 && s3 <= 0)) {
      return [0, 1, 2, 0, 2, 3];
    }
  }
  const V = new Int32Array(n);
  const ccw = areaR(ring) > 0;
  for (let i = 0; i < n; i++) V[i] = ccw ? i : (n - 1 - i);
  const tris = [];
  let nv = n;
  let count = 2 * nv;
  let v = nv - 1;
  const ptInTri = (px, py, ax, ay, bx, by, cx, cy) => {
    const c1 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
    const c2 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
    const c3 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    return c1 >= 0 && c2 >= 0 && c3 >= 0;
  };
  while (nv > 2) {
    if (count-- <= 0) break;
    let u = v; if (nv <= u) u = 0;
    v = u + 1; if (nv <= v) v = 0;
    let w = v + 1; if (nv <= w) w = 0;
    const ia = V[u], ib = V[v], ic = V[w];
    const ax = ring[ia][0], ay = ring[ia][1];
    const bx = ring[ib][0], by = ring[ib][1];
    const cx = ring[ic][0], cy = ring[ic][1];
    if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) <= 1e-9) continue;
    let ear = true;
    for (let p = 0; p < nv; p++) {
      if (p === u || p === v || p === w) continue;
      const ip = V[p];
      if (ptInTri(ring[ip][0], ring[ip][1], ax, ay, bx, by, cx, cy)) { ear = false; break; }
    }
    if (ear) {
      tris.push(ia, ib, ic);
      for (let s = v, t = v + 1; t < nv; s++, t++) V[s] = V[t];
      nv--;
      count = 2 * nv;
    }
  }
  return tris;
}

/** Compute tight oriented 4-corner bounding box for low-rise LOD2 skyline simplification */
function obbRect(ring, cx, cz) {
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < ring.length; i++) {
    const dx = ring[i][0] - cx, dz = ring[i][1] - cz;
    sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < ring.length; i++) {
    const dx = ring[i][0] - cx, dz = ring[i][1] - cz;
    const u = dx * ux + dz * uz, v = dx * vx + dz * vz;
    if (u < u0) u0 = u; if (u > u1) u1 = u;
    if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  const P = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
  const rect = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
  return areaR(rect) < 0 ? rect.reverse() : rect;
}

/**
 * Growable typed-array geometry accumulator (replaces V8-crushing plain JS arrays in GB).
 * Quantizes directly into JKST v1 mesh slices with automatic 65,535-vertex chunk splitting.
 */
class FastTileAccumulator {
  constructor(originX, originZ, scaleXZ = 0.02, scaleY = 0.01) {
    this.ox = originX;
    this.oz = originZ;
    this.scaleXZ = scaleXZ;
    this.scaleY = scaleY;
    this.invXZ = 1 / scaleXZ;
    this.invY = 1 / scaleY;
    this.chunks = [];
    this._allocChunk(2048);
  }

  _allocChunk(cap) {
    this.cap = cap;
    this.vCount = 0;
    this.iCount = 0;
    this.iCap = cap * 2;
    this.pos16 = new Int16Array(cap * 3);
    this.nrmOct8 = new Int8Array(cap * 2);
    this.uvW16 = new Int16Array(cap * 2);
    this.tanOct8 = new Int8Array(cap * 2);
    this.info16 = new Uint16Array(cap * 4);
    this.floor16 = new Uint16Array(cap);
    this.metaPkd = new Int32Array(cap * 3);
    this.indices = new Uint16Array(this.iCap);
    this.aabb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  }

  _flushChunk() {
    if (this.vCount === 0) return;
    this.chunks.push({
      vertexCount: this.vCount,
      indexCount: this.iCount,
      pos16: this.pos16.subarray(0, this.vCount * 3),
      nrmOct8: this.nrmOct8.subarray(0, this.vCount * 2),
      uvW16: this.uvW16.subarray(0, this.vCount * 2),
      tanOct8: this.tanOct8.subarray(0, this.vCount * 2),
      info16: this.info16.subarray(0, this.vCount * 4),
      floor16: this.floor16.subarray(0, this.vCount),
      metaPkd: this.metaPkd.subarray(0, this.vCount * 3),
      indices16: this.indices.subarray(0, this.iCount),
      aabb: this.aabb.slice(),
    });
    this._allocChunk(2048);
  }

  _ensure(addV, addI) {
    if (this.vCount + addV > 65000) this._flushChunk();
    if (this.vCount + addV > this.cap) {
      let nc = this.cap * 2;
      while (nc < this.vCount + addV) nc *= 2;
      nc = Math.min(65535, nc);
      const grow = (old, Ctor, mul) => { const n = new Ctor(nc * mul); n.set(old); return n; };
      this.pos16 = grow(this.pos16, Int16Array, 3);
      this.nrmOct8 = grow(this.nrmOct8, Int8Array, 2);
      this.uvW16 = grow(this.uvW16, Int16Array, 2);
      this.tanOct8 = grow(this.tanOct8, Int8Array, 2);
      this.info16 = grow(this.info16, Uint16Array, 4);
      this.floor16 = grow(this.floor16, Uint16Array, 1);
      this.metaPkd = grow(this.metaPkd, Int32Array, 3);
      this.cap = nc;
    }
    if (this.iCount + addI > this.iCap) {
      let ni = this.iCap * 2;
      while (ni < this.iCount + addI) ni *= 2;
      const n = new Uint16Array(ni);
      n.set(this.indices);
      this.indices = n;
      this.iCap = ni;
    }
  }

  pushV(x, y, z, nx, ny, nz, u, w, tx, ty, tz, i0, i1, i2, i3, fl, m0, m1, m2, m3) {
    const idx = this.vCount++;
    const p3 = idx * 3;
    const p2 = idx * 2;
    const p4 = idx * 4;
    const qx = Math.max(-32767, Math.min(32767, Math.round((x - this.ox) * this.invXZ)));
    const qy = Math.max(-32767, Math.min(32767, Math.round(y * this.invY)));
    const qz = Math.max(-32767, Math.min(32767, Math.round((z - this.oz) * this.invXZ)));
    this.pos16[p3] = qx;
    this.pos16[p3 + 1] = qy;
    this.pos16[p3 + 2] = qz;
    encodeOct8(nx, ny, nz, this.nrmOct8, p2);
    this.uvW16[p2] = Math.max(-32767, Math.min(32767, Math.round(u * 20)));
    this.uvW16[p2 + 1] = Math.max(-32767, Math.min(32767, Math.round(w * 20)));
    encodeOct8(tx, ty, tz, this.tanOct8, p2);
    this.info16[p4] = Math.max(0, Math.min(65535, Math.round(i0 * 65535)));
    this.info16[p4 + 1] = Math.max(0, Math.min(65535, Math.round(i1 * 100)));
    this.info16[p4 + 2] = i2 | 0;
    this.info16[p4 + 3] = Math.max(0, Math.min(65535, Math.round(i3 * 50)));
    this.floor16[idx] = Math.max(0, Math.min(65535, Math.round(fl * 100)));
    this.metaPkd[p3] = m0 | 0;
    this.metaPkd[p3 + 1] = ((m1 | 0) & 255) | (Math.max(0, Math.round(m3 * 10)) << 8);
    this.metaPkd[p3 + 2] = m2 | 0;
    const bb = this.aabb;
    if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (z < bb[2]) bb[2] = z;
    if (x > bb[3]) bb[3] = x; if (y > bb[4]) bb[4] = y; if (z > bb[5]) bb[5] = z;
    return idx;
  }

  addBuildingPrism(ring, y0, y1, seed, style, fl, meta, includeRoof = true) {
    const n = ring.length;
    if (n < 3 || y1 <= y0 + 0.05) return;
    const tris = includeRoof ? triangulateSimple(ring) : [];
    this._ensure(n * 4 + (includeRoof ? n : 0), n * 6 + tris.length);

    let per = (seed * 37) % 11;
    const m0 = meta[0], m1 = meta[1], m2 = meta[2], m3 = meta[3];
    for (let k = 0; k < n; k++) {
      const a = ring[k], b = ring[(k + 1) % n];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const tx = dx / l, tz = dz / l, nx = tz, nz = -tx;
      const v0 = this.pushV(a[0], y0, a[1], nx, 0, nz, per, y0, tx, 0, tz, seed, style, 0, y1, fl, m0, m1, m2, m3);
      const v1 = this.pushV(a[0], y1, a[1], nx, 0, nz, per, y1, tx, 0, tz, seed, style, 0, y1, fl, m0, m1, m2, m3);
      const v2 = this.pushV(b[0], y1, b[1], nx, 0, nz, per + l, y1, tx, 0, tz, seed, style, 0, y1, fl, m0, m1, m2, m3);
      const v3 = this.pushV(b[0], y0, b[1], nx, 0, nz, per + l, y0, tx, 0, tz, seed, style, 0, y1, fl, m0, m1, m2, m3);
      this.indices[this.iCount++] = v0;
      this.indices[this.iCount++] = v1;
      this.indices[this.iCount++] = v2;
      this.indices[this.iCount++] = v0;
      this.indices[this.iCount++] = v2;
      this.indices[this.iCount++] = v3;
      per += l;
    }

    if (includeRoof && tris.length >= 3) {
      const baseV = this.vCount;
      for (let k = 0; k < n; k++) {
        const p = ring[k];
        this.pushV(p[0], y1, p[1], 0, 1, 0, p[0], p[1], 1, 0, 0, seed, style, 1, y1, fl, m0, m1, m2, m3);
      }
      for (let t = 0; t + 2 < tris.length; t += 3) {
        let a = tris[t], b = tris[t + 1], d = tris[t + 2];
        const pA = ring[a], pB = ring[b], pD = ring[d];
        if ((pB[1] - pA[1]) * (pD[0] - pA[0]) - (pB[0] - pA[0]) * (pD[1] - pA[1]) < 0) {
          const tmp = b; b = d; d = tmp;
        }
        this.indices[this.iCount++] = baseV + a;
        this.indices[this.iCount++] = baseV + b;
        this.indices[this.iCount++] = baseV + d;
      }
    }
  }

  finish(materialTierId, lodBand) {
    this._flushChunk();
    return this.chunks.map(c => ({
      materialTierId,
      attrMask: BLDG_ATTR_MASK,
      lodBand,
      meshFlags: MESH_FLAG_CAST_SHADOW | MESH_FLAG_RECV_SHADOW,
      vertexCount: c.vertexCount,
      indexCount: c.indexCount,
      aabb: c.aabb,
      minZ: 0,
      castZ: 0,
      pos16: c.pos16,
      nrmOct8: c.nrmOct8,
      uvW16: c.uvW16,
      tanOct8: c.tanOct8,
      info16: c.info16,
      floor16: c.floor16,
      metaPkd: c.metaPkd,
      indices16: c.indices16,
    }));
  }
}

/**
 * Compile all OSM buildings into:
 * 1) public/compiled/lod2-skyline.jkst.gz (whole-city 1024m overview skyline super-tiles)
 * 2) public/compiled/tiles/bldg/<tx>_<tz>.jkst.gz (512m streamable spatial tiles)
 */
export function compileOsmBuildingTiles(RAW, outDir) {
  const t0 = performance.now();
  const META = RAW[0];
  const Qd = META.q;
  const TILE_SZ = 512;
  const LOD2_SZ = 1024;
  const tilesDir = path.join(outDir, 'tiles', 'bldg');
  fs.mkdirSync(tilesDir, { recursive: true });

  const lod0Map = new Map();
  const lod2Map = new Map();
  let bldgCount = 0;

  for (let i = 1; i < RAW.length; i++) {
    const r = RAW[i];
    if (r.k !== 'b' || r.mon || r.hp || !r.r || !r.r[0]) continue;
    const rings = orientRings(r.r.map(f => pts2(f, Qd)));
    const outer = rings[0];
    if (!outer || outer.length < 3) continue;
    const [cx, cz] = centroid(outer);
    const h = Math.max(2.5, +r.h || 6);
    const mh = +r.mh || 0;
    const fl = +r.fl || 3.5;
    const st = +r.st || 0;
    const seed = idSeed(r.id);
    const meta = [bldgCount, r.hs || 0, parseHex(r.c), mh];
    bldgCount++;

    // Full 512m tile bucket
    const tx = Math.floor(cx / TILE_SZ);
    const tz = Math.floor(cz / TILE_SZ);
    const tk = `${tx}_${tz}`;
    let acc0 = lod0Map.get(tk);
    if (!acc0) {
      acc0 = { tx, tz, ox: (tx + 0.5) * TILE_SZ, oz: (tz + 0.5) * TILE_SZ, gb: new FastTileAccumulator((tx + 0.5) * TILE_SZ, (tz + 0.5) * TILE_SZ, 0.02, 0.01) };
      lod0Map.set(tk, acc0);
    }
    acc0.gb.addBuildingPrism(outer, mh, h, seed, st, fl, meta, true);

    // Whole-city LOD2 skyline bucket (1024m super-tiles, OBB-simplified low-rise footprints for ultra-light Frame 1!)
    if (h >= 5.0 || outer.length <= 4) {
      const lx = Math.floor(cx / LOD2_SZ);
      const lz = Math.floor(cz / LOD2_SZ);
      const lk = `${lx}_${lz}`;
      let acc2 = lod2Map.get(lk);
      if (!acc2) {
        acc2 = new FastTileAccumulator((lx + 0.5) * LOD2_SZ, (lz + 0.5) * LOD2_SZ, 0.04, 0.02);
        lod2Map.set(lk, acc2);
      }
      const lod2Ring = (h < 16 && outer.length > 4) ? obbRect(outer, cx, cz) : outer;
      acc2.addBuildingPrism(lod2Ring, mh, h, seed, st, fl, meta, true);
    }
  }

  // Write individual 512m building tiles
  const tileDirectory = [];
  let totalTileBytes = 0;
  let totalTileTris = 0;
  for (const [id, entry] of lod0Map) {
    const meshes = entry.gb.finish(MAT_TIER.BLDG_FULL, 0);
    if (!meshes.length) continue;
    const raw = encodeJKST({
      originX: entry.ox,
      originZ: entry.oz,
      scaleXZ: 0.02,
      scaleY: 0.01,
      meshes,
    });
    const gz = zlib.gzipSync(raw, { level: 6 });
    const fileName = `${id}.jkst.gz`;
    fs.writeFileSync(path.join(tilesDir, fileName), gz);
    totalTileBytes += gz.length;

    let verts = 0, tris = 0;
    const bb = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let m = 0; m < meshes.length; m++) {
      verts += meshes[m].vertexCount;
      tris += Math.round(meshes[m].indexCount / 3);
      const mb = meshes[m].aabb;
      for (let k = 0; k < 3; k++) {
        if (mb[k] < bb[k]) bb[k] = mb[k];
        if (mb[k + 3] > bb[k + 3]) bb[k + 3] = mb[k + 3];
      }
    }
    totalTileTris += tris;
    tileDirectory.push({
      id,
      tx: entry.tx,
      tz: entry.tz,
      aabb: bb.map(v => +v.toFixed(1)),
      meshes: meshes.length,
      verts,
      tris,
      bytesGz: gz.length,
      url: `compiled/tiles/bldg/${fileName}`,
    });
  }

  // Write single whole-city LOD2 skyline bundle centered on slab midpoint (0.20m XZ / 0.02m Y covers +/-6.5km cleanly within Int16!)
  const [SX0, SZ0, SX1, SZ1] = META.slab;
  const lod2Ox = (SX0 + SX1) * 0.5;
  const lod2Oz = (SZ0 + SZ1) * 0.5;
  const lod2Meshes = [];
  for (const acc of lod2Map.values()) {
    const ms = acc.finish(MAT_TIER.BLDG_LOD2, 2);
    for (let m = 0; m < ms.length; m++) lod2Meshes.push({ ox: acc.ox, oz: acc.oz, scaleXZ: acc.scaleXZ, scaleY: acc.scaleY, mesh: ms[m] });
  }
  const lod2Unified = [];
  for (let i = 0; i < lod2Meshes.length; i++) {
    const item = lod2Meshes[i];
    const m = item.mesh;
    const vc = m.vertexCount;
    const newPos = new Int16Array(vc * 3);
    for (let v = 0; v < vc; v++) {
      const k = v * 3;
      const wx = item.ox + m.pos16[k] * item.scaleXZ;
      const wy = m.pos16[k + 1] * item.scaleY;
      const wz = item.oz + m.pos16[k + 2] * item.scaleXZ;
      newPos[k] = Math.max(-32767, Math.min(32767, Math.round((wx - lod2Ox) * 5)));
      newPos[k + 1] = Math.max(-32767, Math.min(32767, Math.round(wy * 50)));
      newPos[k + 2] = Math.max(-32767, Math.min(32767, Math.round((wz - lod2Oz) * 5)));
    }
    lod2Unified.push({ ...m, pos16: newPos });
  }
  const lod2Raw = encodeJKST({ originX: lod2Ox, originZ: lod2Oz, scaleXZ: 0.20, scaleY: 0.02, meshes: lod2Unified });
  const lod2Gz = zlib.gzipSync(lod2Raw, { level: 6 });
  fs.writeFileSync(path.join(outDir, 'lod2-skyline.jkst.gz'), lod2Gz);

  const ms = Math.round(performance.now() - t0);
  console.log(
    `[compile-world] OSM buildings (${bldgCount}): ${tileDirectory.length} x 512m tiles (${(totalTileBytes / 1048576).toFixed(2)} MB gz, ${(totalTileTris / 1e6).toFixed(2)}M tris) + lod2-skyline.jkst.gz (${lod2Unified.length} draws, ${(lod2Gz.length / 1048576).toFixed(2)} MB gz) in ${ms} ms`
  );

  return {
    bldgCount,
    tileSize: TILE_SZ,
    lod2: {
      url: 'compiled/lod2-skyline.jkst.gz',
      meshes: lod2Unified.length,
      bytesGz: lod2Gz.length,
    },
    tiles: tileDirectory,
  };
}
