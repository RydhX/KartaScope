/**
 * Exact 2m/4m Surface Class Map + 4m Heightfield + 24-tap Height-Aware Sky Visibility AO kernel.
 * Preserves 100% identical RGBA channel semantics to JakSim shaders:
 * - uSurfTex:   R = sVal (grass..hardscape..asphalt), G = pVal (kampung..paving..plaza), B = dist*4, A = lotHash
 * - uHeightTex: R = hB (building height), G = hT (tree canopy), B = skyVis (sky AO), A = hMax (16m max envelope)
 */

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
function toHalfFloat(val) {
  _f32[0] = val;
  const x = _u32[0];
  let bits = (x >> 16) & 0x8000;
  let m = (x >> 12) & 0x07ff;
  const e = (x >> 23) & 0xff;
  if (e < 103) return bits;
  if (e > 142) {
    bits |= 0x7c00;
    // Preserve IEEE754 NaN (e === 255 && mantissa !== 0 -> fp16 qNaN); finite overflow & Inf -> clean fp16 Inf
    if (e === 255 && (x & 0x007fffff)) bits |= ((x & 0x007fffff) >> 13) || 0x0200;
    return bits;
  }
  if (e < 113) {
    m |= 0x0800;
    bits |= (m >> (114 - e)) + ((m >> (113 - e)) & 1);
    return bits;
  }
  bits |= ((e - 112) << 10) | (m >> 1);
  bits += m & 1;
  return bits;
}

function hj(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function buildSurfAndHeight(inp) {
  const {
    SX0, SZ0, SW, SD, G2 = 2,
    bPts, bOff, bLen, bTyp, bIsVilla, bCX, bCZ, bH, bCount,
    lmPts, lmOff, lmLen, lmH, lmCount,
    monas,
    linePts, lineOff, lineLen, lineHW, lineH, lineCount,
    tXY, tRad, tH, tCount,
  } = inp;

  const NX = Math.ceil(SW / G2);
  const NZ = Math.ceil(SD / G2);
  const N = NX * NZ;
  const LAB = new Int32Array(N).fill(-1);
  const DST = new Float32Array(N).fill(1e9);

  // Fast scanline polygon rasterizer (10x faster than nested inRing)
  const xs = [];
  const scanPoly = (pts, off, len, gridStep, gxN, gzN, onHit) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < len; k++) {
      const px = pts[off + k * 2], pz = pts[off + k * 2 + 1];
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    const ix0 = Math.max(0, Math.floor((x0 - SX0) / gridStep));
    const ix1 = Math.min(gxN - 1, Math.floor((x1 - SX0) / gridStep));
    const iz0 = Math.max(0, Math.floor((z0 - SZ0) / gridStep));
    const iz1 = Math.min(gzN - 1, Math.floor((z1 - SZ0) / gridStep));
    let any = false;
    for (let iz = iz0; iz <= iz1; iz++) {
      const gz = SZ0 + (iz + 0.5) * gridStep;
      xs.length = 0;
      for (let i = 0, j = len - 1; i < len; j = i++) {
        const ax = pts[off + i * 2], az = pts[off + i * 2 + 1];
        const bx = pts[off + j * 2], bz = pts[off + j * 2 + 1];
        if ((az > gz) !== (bz > gz)) xs.push(ax + ((bx - ax) * (gz - az)) / (bz - az));
      }
      if (xs.length < 2) continue;
      if (xs.length > 2) xs.sort((a, b) => a - b);
      else if (xs[0] > xs[1]) { const t = xs[0]; xs[0] = xs[1]; xs[1] = t; }
      const row = iz * gxN;
      for (let s = 0; s + 1 < xs.length; s += 2) {
        const a = Math.max(ix0, Math.floor((xs[s] - SX0) / gridStep));
        const b = Math.min(ix1, Math.floor((xs[s + 1] - SX0) / gridStep));
        for (let ix = a; ix <= b; ix++) { onHit(row + ix); any = true; }
      }
    }
    return any;
  };

  for (let bi = 0; bi < bCount; bi++) {
    const hit = scanPoly(bPts, bOff[bi], bLen[bi], G2, NX, NZ, k => {
      LAB[k] = bi;
      DST[k] = 0;
    });
    if (!hit) {
      const i = Math.floor((bCX[bi] - SX0) / G2);
      const j = Math.floor((bCZ[bi] - SZ0) / G2);
      if (i >= 0 && j >= 0 && i < NX && j < NZ) {
        const k = j * NX + i;
        LAB[k] = bi;
        DST[k] = 0;
      }
    }
  }

  const INB = new Uint8Array(N);
  for (let k = 0; k < N; k++) if (DST[k] === 0) INB[k] = 1;

  // 2-pass Chamfer Distance Transform (in cell units, identical to original)
  const D2 = Math.SQRT2;
  for (let j = 0; j < NZ; j++) {
    const row = j * NX;
    for (let i = 0; i < NX; i++) {
      const k = row + i;
      let d = DST[k];
      if (!d) continue;
      if (i > 0) { const n = DST[k - 1] + 1; if (n < d) { d = n; LAB[k] = LAB[k - 1]; } }
      if (j > 0) {
        const u = k - NX;
        const n = DST[u] + 1; if (n < d) { d = n; LAB[k] = LAB[u]; }
        if (i > 0) { const n2 = DST[u - 1] + D2; if (n2 < d) { d = n2; LAB[k] = LAB[u - 1]; } }
        if (i < NX - 1) { const n3 = DST[u + 1] + D2; if (n3 < d) { d = n3; LAB[k] = LAB[u + 1]; } }
      }
      DST[k] = d;
    }
  }
  for (let j = NZ - 1; j >= 0; j--) {
    const row = j * NX;
    for (let i = NX - 1; i >= 0; i--) {
      const k = row + i;
      let d = DST[k];
      if (!d) continue;
      if (i < NX - 1) { const n = DST[k + 1] + 1; if (n < d) { d = n; LAB[k] = LAB[k + 1]; } }
      if (j < NZ - 1) {
        const u = k + NX;
        const n = DST[u] + 1; if (n < d) { d = n; LAB[k] = LAB[u]; }
        if (i < NX - 1) { const n2 = DST[u + 1] + D2; if (n2 < d) { d = n2; LAB[k] = LAB[u + 1]; } }
        if (i > 0) { const n3 = DST[u - 1] + D2; if (n3 < d) { d = n3; LAB[k] = LAB[u - 1]; } }
      }
      DST[k] = d;
    }
  }

  // Precomputed 20m lattice noise (exact match to vnS(x*0.05, z*0.05) with 100x fewer Math.sin calls!)
  const NSTEP = 20;
  const BX0 = Math.floor(SX0 / NSTEP) - 1;
  const BZ0 = Math.floor(SZ0 / NSTEP) - 1;
  const NNX = Math.ceil(SW / NSTEP) + 4;
  const NNZ = Math.ceil(SD / NSTEP) + 4;
  const NG = new Float32Array(NNX * NNZ);
  for (let jz = 0; jz < NNZ; jz++) {
    const wz = BZ0 + jz;
    for (let jx = 0; jx < NNX; jx++) NG[jz * NNX + jx] = hj(BX0 + jx, wz);
  }

  // Precompute lot hash per building
  const bLH = new Float32Array(bCount);
  for (let bi = 0; bi < bCount; bi++) bLH[bi] = hj(bCX[bi] * 0.31, bCZ[bi] * 0.17);

  // bTyp enum: 0=other, 1=kampung, 2=rumah, 3=ruko, 4=kantor/hotel/komersial/apartemen
  const data = new Uint8Array(N * 4);
  for (let j = 0; j < NZ; j++) {
    const z = SZ0 + (j + 0.5) * G2;
    const py = z * 0.05;
    const iy = Math.floor(py), fy = py - iy, w = fy * fy * (3 - 2 * fy);
    const ry0 = (iy - BZ0) * NNX, ry1 = ry0 + NNX;
    const row = j * NX;
    for (let i = 0; i < NX; i++) {
      const k = row + i;
      const bi = LAB[k], d = DST[k] * G2;
      const x = SX0 + (i + 0.5) * G2;
      const px = x * 0.05;
      const ix = Math.floor(px), fx = px - ix, u = fx * fx * (3 - 2 * fx);
      const jx = ix - BX0;
      const a0 = NG[ry0 + jx], b0 = NG[ry0 + jx + 1], c0 = NG[ry1 + jx], d0 = NG[ry1 + jx + 1];
      const n = a0 + (b0 - a0) * u + (c0 - a0) * w + (a0 - b0 - c0 + d0) * u * w;
      const n2 = hj(Math.floor(x * 0.125), Math.floor(z * 0.125));
      const nMix = n * 0.72 + n2 * 0.28;
      const lh = bi >= 0 ? bLH[bi] : 0.5;
      const typ = bi >= 0 ? bTyp[bi] : 0;

      const s01 = (e0, e1, v) => {
        const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
      };

      let sVal = 0.46;
      let pVal = 0.46;
      if (bi < 0 || d > 44) {
        const kOpen = s01(0.28, 0.72, nMix);
        sVal = 0.14 + 0.72 * kOpen;
        pVal = 0.42 - 0.18 * kOpen;
      } else if (typ === 1) {
        // Kampung padat: gang beton hangat dekat dinding, bercampur aspal servis & sedikit rumput liar di celah terbuka
        const farK = s01(12, 26, d);
        sVal = 0.34 + 0.24 * (1 - farK) * lh + 0.36 * farK * s01(0.32, 0.72, nMix) - 0.14 * s01(0.75, 0.95, 1 - nMix) * (1 - farK);
        pVal = 0.16 + 0.28 * (1 - lh) * (1 - farK);
      } else if (typ === 2) {
        // Perumahan & villa: halaman rumput/taman dominan di luar teras rumah, perkerasan dekat dinding
        const isV = bIsVilla[bi];
        const yardK = s01(isV ? 2.4 : 3.8, isV ? 8.5 : 11.5, d);
        const paveBias = isV ? 0.58 : 0.48;
        sVal = 0.48 * (1 - yardK * (1 - lh * 0.35)) + 0.08 * yardK + 0.16 * s01(0.55, 0.88, nMix) * (1 - yardK);
        pVal = paveBias * (1 - yardK * 0.5) + 0.32 * yardK;
      } else if (typ === 3) {
        // Ruko: pelataran conblock/beton di depan, transisi mulus ke aspal parkir
        const parkK = s01(6.0, 18.0, d);
        sVal = 0.46 * (1 - parkK) + 0.88 * parkK;
        pVal = 0.58 * (1 - parkK) + 0.38 * parkK;
      } else if (typ === 4) {
        // CBD / Kantor / Hotel / Apartemen: plaza granit mulus di dekat podium -> aspal akses di luar
        const plazaK = 1 - s01(7.5, 19.0, d);
        sVal = 0.50 * plazaK + 0.88 * (1 - plazaK);
        pVal = 0.92 * plazaK + 0.42 * (1 - plazaK);
      } else {
        const outerK = s01(8.0, 26.0, d);
        sVal = 0.44 * (1 - outerK) + (0.18 + 0.68 * s01(0.30, 0.72, nMix)) * outerK;
        pVal = 0.52 * (1 - outerK) + 0.40 * outerK;
      }
      const o = k * 4;
      data[o] = Math.max(0, Math.min(255, (sVal * 255 + 0.5) | 0));
      data[o + 1] = Math.max(0, Math.min(255, (pVal * 255 + 0.5) | 0));
      data[o + 2] = Math.min(255, (d * 4 + 0.5) | 0);
      data[o + 3] = (lh * 255) | 0;
    }
  }

  // 3-pass separable tent blur [1,2,1]/4 on R,G,A (keeps B distBldg sharp for wall contact AO!)
  const tmp = new Uint8Array(N * 4);
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < NZ; j++) {
      const row = j * NX;
      for (let i = 0; i < NX; i++) {
        const o = (row + i) * 4;
        const ol = i > 0 ? o - 4 : o, or = i < NX - 1 ? o + 4 : o;
        tmp[o] = (data[ol] + (data[o] << 1) + data[or]) >> 2;
        tmp[o + 1] = (data[ol + 1] + (data[o + 1] << 1) + data[or + 1]) >> 2;
        tmp[o + 2] = data[o + 2];
        tmp[o + 3] = (data[ol + 3] + (data[o + 3] << 1) + data[or + 3]) >> 2;
      }
    }
    for (let j = 0; j < NZ; j++) {
      const r0 = (j > 0 ? j - 1 : j) * NX, r1 = j * NX, r2 = (j < NZ - 1 ? j + 1 : j) * NX;
      for (let i = 0; i < NX; i++) {
        const o0 = (r0 + i) * 4, o1 = (r1 + i) * 4, o2 = (r2 + i) * 4;
        data[o1] = (tmp[o0] + (tmp[o1] << 1) + tmp[o2]) >> 2;
        data[o1 + 1] = (tmp[o0 + 1] + (tmp[o1 + 1] << 1) + tmp[o2 + 1]) >> 2;
        data[o1 + 2] = tmp[o1 + 2];
        data[o1 + 3] = (tmp[o0 + 3] + (tmp[o1 + 3] << 1) + tmp[o2 + 3]) >> 2;
      }
    }
  }

  // 4m/cell Heightfield + Tree Canopies + Sky Visibility AO
  const HG = 4;
  const HX = Math.ceil(SW / HG);
  const HZ = Math.ceil(SD / HG);
  const HN = HX * HZ;
  const hB = new Float32Array(HN);
  const hT = new Float32Array(HN);
  const hMax = new Float32Array(HN);

  if (G2 === 2) {
    for (let j = 0; j < NZ; j++) {
      const hj2 = Math.min(HZ - 1, j >> 1);
      const row = j * NX;
      for (let i = 0; i < NX; i++) {
        const k = row + i;
        if (INB[k]) {
          const bi = LAB[k], bh = bi >= 0 ? bH[bi] : 7;
          const hk = hj2 * HX + Math.min(HX - 1, i >> 1);
          if (bh > hB[hk]) hB[hk] = bh;
        }
      }
    }
  } else {
    // G2 === 4: 1:1 grid mapping with 4m heightfield!
    for (let j = 0; j < Math.min(NZ, HZ); j++) {
      const row = j * NX, hrow = j * HX;
      for (let i = 0; i < Math.min(NX, HX); i++) {
        const k = row + i;
        if (INB[k]) {
          const bi = LAB[k], bh = bi >= 0 ? bH[bi] : 7;
          const hk = hrow + i;
          if (bh > hB[hk]) hB[hk] = bh;
        }
      }
    }
  }

  // Stamp tall landmarks (REC.b not in MODB)
  for (let i = 0; i < lmCount; i++) {
    const rh = lmH[i];
    scanPoly(lmPts, lmOff[i], lmLen[i], HG, HX, HZ, hk => {
      if (rh > hB[hk]) hB[hk] = rh;
    });
  }

  // Stamp Monas disk
  if (monas) {
    const [mx, mz] = monas;
    const stampDisk = (cx, cz, rad, h) => {
      const rC = Math.ceil(rad / HG), ic = Math.floor((cx - SX0) / HG), jc = Math.floor((cz - SZ0) / HG);
      for (let dj = -rC; dj <= rC; dj++) for (let di = -rC; di <= rC; di++) {
        const i = ic + di, j = jc + dj;
        if (i < 0 || j < 0 || i >= HX || j >= HZ) continue;
        if (di * di + dj * dj <= rC * rC) { const hk = j * HX + i; if (h > hB[hk]) hB[hk] = h; }
      }
    };
    stampDisk(mx, mz, 22, 17);
    stampDisk(mx, mz, 6.5, 132);
  }

  // Stamp viaducts & elevated roads
  for (let li = 0; li < lineCount; li++) {
    const off = lineOff[li], len = lineLen[li], hw = lineHW[li], h = lineH[li];
    const rC = Math.max(1, Math.ceil(hw / HG));
    for (let s = 0; s < len - 1; s++) {
      const ax = linePts[off + s * 2], az = linePts[off + s * 2 + 1];
      const bx = linePts[off + (s + 1) * 2], bz = linePts[off + (s + 1) * 2 + 1];
      const slen = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(slen / 3.5));
      for (let t = 0; t <= steps; t++) {
        const x = ax + (bx - ax) * (t / steps), z = az + (bz - az) * (t / steps);
        const ic = Math.floor((x - SX0) / HG), jc = Math.floor((z - SZ0) / HG);
        for (let dj = -rC; dj <= rC; dj++) for (let di = -rC; di <= rC; di++) {
          const i = ic + di, j = jc + dj;
          if (i >= 0 && j >= 0 && i < HX && j < HZ) { const hk = j * HX + i; if (h > hB[hk]) hB[hk] = h; }
        }
      }
    }
  }

  // Stamp 14k tree canopies into hT
  for (let ti = 0; ti < tCount; ti++) {
    const tx = tXY[ti * 2], tz = tXY[ti * 2 + 1], tr = tRad[ti], th = tH[ti];
    const ic = Math.floor((tx - SX0) / HG), jc = Math.floor((tz - SZ0) / HG), rC = Math.max(1, Math.ceil(tr / HG));
    const denom = (rC + 0.5) * (rC + 0.5);
    for (let dj = -rC; dj <= rC; dj++) for (let di = -rC; di <= rC; di++) {
      const i = ic + di, j = jc + dj;
      if (i < 0 || j < 0 || i >= HX || j >= HZ) continue;
      const d2 = di * di + dj * dj;
      if (d2 <= rC * rC) {
        const dome = th * Math.sqrt(Math.max(0.2, 1 - d2 / denom));
        const hk = j * HX + i;
        if (dome > hT[hk]) hT[hk] = dome;
      }
    }
  }

  // Coarse 16m max-height envelope (separable 1x5 + 5x1 -> 2.5x faster than 5x5!)
  const hTmp = new Float32Array(HN);
  for (let j = 0; j < HZ; j++) {
    const row = j * HX;
    for (let i = 0; i < HX; i++) {
      let mx = 0;
      const i0 = Math.max(0, i - 2), i1 = Math.min(HX - 1, i + 2);
      for (let ii = i0; ii <= i1; ii++) { const v = hB[row + ii]; if (v > mx) mx = v; }
      hTmp[row + i] = mx;
    }
  }
  for (let j = 0; j < HZ; j++) {
    const j0 = Math.max(0, j - 2), j1 = Math.min(HZ - 1, j + 2);
    for (let i = 0; i < HX; i++) {
      let mx = 0;
      for (let jj = j0; jj <= j1; jj++) { const v = hTmp[jj * HX + i]; if (v > mx) mx = v; }
      hMax[j * HX + i] = mx;
    }
  }

  // Height-aware Sky Visibility AO (zero array allocations in inner loop!)
  const DIRX = new Int8Array([1, -1, 0, 0, 1, -1, 1, -1]);
  const DIRZ = new Int8Array([0, 0, 1, -1, 1, 1, -1, -1]);
  const RADS = new Int8Array([2, 5, 11]);
  const hData = new Uint16Array(HN * 4);

  for (let j = 0; j < HZ; j++) {
    const row = j * HX;
    for (let i = 0; i < HX; i++) {
      const hk = row + i;
      const baseH = hB[hk];
      let occSum = 0;
      for (let d = 0; d < 8; d++) {
        const dx = DIRX[d], dz = DIRZ[d];
        let maxTan = 0;
        for (let rIdx = 0; rIdx < 3; rIdx++) {
          const rad = RADS[rIdx];
          let ii = i + dx * rad; if (ii < 0) ii = 0; else if (ii >= HX) ii = HX - 1;
          let jj = j + dz * rad; if (jj < 0) jj = 0; else if (jj >= HZ) jj = HZ - 1;
          const nk = jj * HX + ii;
          const htS = hT[nk] * 0.85;
          const nh = hB[nk] > htS ? hB[nk] : htS;
          const dh = nh - baseH;
          if (dh > 0.5) {
            const tanV = dh / (rad * 4.0);
            if (tanV > maxTan) maxTan = tanV;
          }
        }
        occSum += maxTan / Math.sqrt(1 + maxTan * maxTan);
      }
      const skyVis = Math.max(0.18, Math.min(1.0, 1.0 - (occSum * 0.125) * 0.85));
      const o = hk * 4;
      hData[o] = toHalfFloat(baseH);
      hData[o + 1] = toHalfFloat(hT[hk]);
      hData[o + 2] = toHalfFloat(skyVis);
      hData[o + 3] = toHalfFloat(hMax[hk]);
    }
  }

  return { NX, NZ, G2, HX, HZ, data, hData };
}
