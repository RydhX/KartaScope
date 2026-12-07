import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { encodeJKBK } from '../../src/core/jkbk-format.js';
import { buildSurfAndHeight } from '../../src/workers/surf-core.js';

const GREEN_AREA_TYPES = new Set(['pk', 'gd', 'gr', 'rg', 'fo', 'sc']);
const ISTANA_BOUND = [[-466.5, -1382.5], [-208.5, -1381.0], [-238.5, -1786.5], [-496.5, -1765.0]];
const MA_BOUND = [[-196.0, -1380.0], [-54.0, -1379.5], [-56.0, -1618.0], [-209.0, -1618.0]];
const EXTRA_GREEN_POLYS = [
  ISTANA_BOUND,
  MA_BOUND,
  [[-4449, 139], [-4350, 137], [-4260, 123], [-4140, 79], [-4005, 27], [-3972, 16], [-3972, 36], [-4012, 49], [-4220, 128], [-4326, 153], [-4449, 157]],
  [[-4449, 169], [-4353, 167], [-4250, 149], [-4120, 104], [-3972, 47], [-3925, 26], [-3915, 38], [-3998, 72], [-4120, 118], [-4232, 160], [-4348, 184], [-4449, 187]],
  [[-3995, -172], [-3878, -182], [-3862, -75], [-3892, 24], [-3965, 36], [-4010, -25]],
  [[-3995, 42], [-3902, 26], [-3932, 84], [-4015, 92]],
  [[-4195, -22], [-4048, -12], [-4015, 26], [-4165, 84], [-4215, 32]],
  [[-4165, -162], [-3978, -168], [-3962, -10], [-4155, -8]],
];

const LU_PAL = {
  1: [0xb2, 0x98, 0x7d],
  2: [0xba, 0xb5, 0xab],
  3: [0xc4, 0xc1, 0xb6],
  4: [0x88, 0x94, 0x76],
  5: [0xc0, 0xb2, 0x9c],
  6: [0xa5, 0x8a, 0x6d],
  7: [0x7d, 0x94, 0x70],
  8: [0x8d, 0x89, 0x84],
  9: [0xc6, 0xc1, 0xb5],
};

const SPEC_CR = [6.2, 8.8, 3.0, 2.8, 3.4, 5.2, 8.2, 5.8, 4.6, 2.2, 11.2, 5.4, 4.8, 4.5, 4.2, 1.9];
const DRIVE_ANY_RE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|busway)/;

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

function clampDims(reqW, SW, SD, baseCap = 2048) {
  const maxLong = Math.min(4096, Math.round(baseCap * 1.5));
  let W = Math.min(reqW, baseCap);
  let H = Math.round((W * SD) / SW);
  if (H > maxLong) { H = maxLong; W = Math.max(64, Math.round((H * SW) / SD)); }
  if (W > maxLong) { W = maxLong; H = Math.max(64, Math.round((W * SD) / SW)); }
  return [W, H];
}

function rasterPolysScalar(ringsList, buf, W, H, SX0, SZ0, sx, sz, val) {
  const xs = [];
  for (let i = 0; i < ringsList.length; i++) {
    const r = ringsList[i];
    const n = r.length;
    if (n < 3) continue;
    let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
    for (let k = 0; k < n; k++) {
      const px = (r[k][0] - SX0) * sx;
      const py = (r[k][1] - SZ0) * sz;
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(H - 1, Math.floor(maxY));
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(W - 1, Math.floor(maxX));
    if (y0 > y1 || x0 > x1) continue;
    if (x1 - x0 <= 1 && y1 - y0 <= 1) {
      for (let py = y0; py <= y1; py++) {
        const row = py * W;
        for (let px = x0; px <= x1; px++) buf[row + px] = val;
      }
      continue;
    }
    for (let py = y0; py <= y1; py++) {
      const sy = py + 0.5;
      xs.length = 0;
      for (let k = 0, j = n - 1; k < n; j = k++) {
        const ay = (r[j][1] - SZ0) * sz;
        const by = (r[k][1] - SZ0) * sz;
        if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
          const ax = (r[j][0] - SX0) * sx;
          const bx = (r[k][0] - SX0) * sx;
          xs.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
        }
      }
      const m = xs.length;
      if (m < 2) continue;
      const row = py * W;
      if (m === 2) {
        let a = xs[0], b = xs[1];
        if (a > b) { const t = a; a = b; b = t; }
        const ix0 = Math.max(0, Math.floor(a));
        const ix1 = Math.min(W - 1, Math.ceil(b));
        for (let px = ix0; px <= ix1; px++) buf[row + px] = val;
      } else {
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < m; q += 2) {
          const ix0 = Math.max(0, Math.floor(xs[q]));
          const ix1 = Math.min(W - 1, Math.ceil(xs[q + 1]));
          for (let px = ix0; px <= ix1; px++) buf[row + px] = val;
        }
      }
    }
  }
}

function rasterPolyGroupEvenOdd(ringGroups, buf, W, H, SX0, SZ0, sx, sz, val) {
  const xs = [];
  for (let gi = 0; gi < ringGroups.length; gi++) {
    const rings = ringGroups[gi];
    let minY = 1e9, maxY = -1e9;
    for (let ri = 0; ri < rings.length; ri++) {
      const r = rings[ri];
      for (let k = 0; k < r.length; k++) {
        const py = (r[k][1] - SZ0) * sz;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(H - 1, Math.floor(maxY));
    if (y0 > y1) continue;
    for (let py = y0; py <= y1; py++) {
      const sy = py + 0.5;
      xs.length = 0;
      for (let ri = 0; ri < rings.length; ri++) {
        const r = rings[ri];
        const n = r.length;
        if (n < 3) continue;
        for (let k = 0, j = n - 1; k < n; j = k++) {
          const ay = (r[j][1] - SZ0) * sz;
          const by = (r[k][1] - SZ0) * sz;
          if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
            const ax = (r[j][0] - SX0) * sx;
            const bx = (r[k][0] - SX0) * sx;
            xs.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
          }
        }
      }
      if (xs.length < 2) continue;
      if (xs.length > 2) xs.sort((a, b) => a - b);
      else if (xs[0] > xs[1]) { const t = xs[0]; xs[0] = xs[1]; xs[1] = t; }
      const row = py * W;
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const ix0 = Math.max(0, Math.floor(xs[q]));
        const ix1 = Math.min(W - 1, Math.ceil(xs[q + 1]));
        for (let px = ix0; px <= ix1; px++) buf[row + px] = val;
      }
    }
  }
}

function rasterPolyRGBA(ring, rgba, W, H, SX0, SZ0, sx, sz, rgb) {
  const n = ring.length;
  if (n < 3) return;
  let minY = 1e9, maxY = -1e9;
  for (let k = 0; k < n; k++) {
    const py = (ring[k][1] - SZ0) * sz;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(H - 1, Math.floor(maxY));
  if (y0 > y1) return;
  const xs = [];
  const rC = rgb[0], gC = rgb[1], bC = rgb[2];
  for (let py = y0; py <= y1; py++) {
    const sy = py + 0.5;
    xs.length = 0;
    for (let k = 0, j = n - 1; k < n; j = k++) {
      const ay = (ring[j][1] - SZ0) * sz;
      const by = (ring[k][1] - SZ0) * sz;
      if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
        const ax = (ring[j][0] - SX0) * sx;
        const bx = (ring[k][0] - SX0) * sx;
        xs.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
      }
    }
    if (xs.length < 2) continue;
    if (xs.length > 2) xs.sort((a, b) => a - b);
    else if (xs[0] > xs[1]) { const t = xs[0]; xs[0] = xs[1]; xs[1] = t; }
    const row = py * W;
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const ix0 = Math.max(0, Math.floor(xs[q]));
      const ix1 = Math.min(W - 1, Math.ceil(xs[q + 1]));
      for (let px = ix0; px <= ix1; px++) {
        const o = (row + px) << 2;
        rgba[o] = rC; rgba[o + 1] = gC; rgba[o + 2] = bC; rgba[o + 3] = 255;
      }
    }
  }
}

function boxBlurPass(src, tmp, dst, W, H, rad) {
  const r = Math.max(1, rad | 0);
  const inv = 1 / (2 * r + 1);
  const wm1 = W - 1;
  const hm1 = H - 1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let sum = src[row] * (r + 1);
    for (let k = 1; k <= r; k++) sum += src[row + (k < W ? k : wm1)];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = sum * inv;
      const xr = x + r + 1, xl = x - r;
      sum += src[row + (xr < W ? xr : wm1)] - src[row + (xl > 0 ? xl : 0)];
    }
  }
  for (let x = 0; x < W; x++) {
    let sum = tmp[x] * (r + 1);
    for (let k = 1; k <= r; k++) sum += tmp[(k < H ? k : hm1) * W + x];
    for (let y = 0; y < H; y++) {
      dst[y * W + x] = sum * inv;
      const yr = y + r + 1, yl = y - r;
      sum += tmp[(yr < H ? yr : hm1) * W + x] - tmp[(yl > 0 ? yl : 0) * W + x];
    }
  }
}

function gaussBlur(src, dst, tmp, W, H, rad, passes = 2) {
  if (rad <= 0) { dst.set(src); return; }
  boxBlurPass(src, tmp, dst, W, H, rad);
  for (let p = 1; p < passes; p++) boxBlurPass(dst, tmp, dst, W, H, rad);
}

function strokePolylineOver(pts, halfWpx, buf, W, H, SX0, SZ0, s, alpha) {
  const r = Math.max(0.6, halfWpx);
  const r2 = r * r;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = (pts[i][0] - SX0) * s;
    const ay = (pts[i][1] - SZ0) * s;
    const bx = (pts[i + 1][0] - SX0) * s;
    const by = (pts[i + 1][1] - SZ0) * s;
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy || 1e-6;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + r));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + r));
    for (let py = y0; py <= y1; py++) {
      const row = py * W;
      const pyc = py + 0.5;
      for (let px = x0; px <= x1; px++) {
        const pxc = px + 0.5;
        let t = ((pxc - ax) * dx + (pyc - ay) * dy) / l2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const qx = ax + t * dx - pxc;
        const qy = ay + t * dy - pyc;
        if (qx * qx + qy * qy <= r2) {
          // Canvas2D alpha-over compositing approximation: dst = dst + alpha * (1 - dst)
          const cur = buf[row + px];
          buf[row + px] = cur + alpha * (1 - cur);
        }
      }
    }
  }
}

function hj(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Compile all deterministic citywide raster maps into public/compiled/city-bakes.bin.gz (JKBK v1):
 * - ao (1280xH R8)
 * - greenBlur (1024xH R8)
 * - smog (512xH R8)
 * - lu (1024xH RGBA8)
 * - surf (G2=3 RGBA8) + height (4m RGBA16F) via exact buildSurfAndHeight()
 */
export function compileCityBakes(RAW, outDir) {
  const t0 = performance.now();
  const META = RAW[0];
  const Qd = META.q;
  const [SX0, SZ0, SX1, SZ1] = META.slab;
  const SW = SX1 - SX0;
  const SD = SZ1 - SZ0;

  const bldgOuter = [];
  const bldgSurf = [];
  const greenGroups = [];
  const waterGroups = [];
  const carvedRiverGroups = [];
  const carvedLakeGroups = [];
  const carvedPondGroups = [];
  const waterLines = [];
  const CULVERT_WATER_IDS = new Set(['w330572240']);
  const FOUNTAIN_WATER_IDS = new Set(['w48128485', 'w748910299', 'w256807121', 'w119773144']);
  const roads = [];
  const groundRailLines = [];
  const elevLines = [];
  let monasCenter = null;
  let treeFlat = null;
  let luList = [];

  for (let i = 1; i < RAW.length; i++) {
    const r = RAW[i];
    if (r.k === 'b' && r.r && r.r[0]) {
      const ring = pts2(r.r[0], Qd);
      if (ring.length < 3) continue;
      bldgOuter.push(ring);
      if (r.mon) {
        let sx = 0, sz = 0;
        for (let k = 0; k < ring.length; k++) { sx += ring[k][0]; sz += ring[k][1]; }
        monasCenter = [sx / ring.length, sz / ring.length];
      } else {
        bldgSurf.push({ r, ring });
      }
    } else if (r.k === 'a' && r.r && r.r.length) {
      const rings = r.r.map(f => pts2(f, Qd));
      if (r.t === 'wa') {
        waterGroups.push(rings);
        const rg = rings[0];
        if (rg && rg.length >= 3) {
          const A = Math.abs(areaR(rg));
          let per = 0;
          for (let k = 0; k < rg.length; k++) {
            const a = rg[k], b = rg[(k + 1) % rg.length];
            per += Math.hypot(b[0] - a[0], b[1] - a[1]);
          }
          const comp = (4 * Math.PI * A) / (per * per || 1);
          const nm = r.n || '';
          const isFount = /air mancur|fountain|kolam renang|pool/i.test(nm) || FOUNTAIN_WATER_IDS.has(r.id) || (comp > 0.94 && A < 5500) || (A < 850 && comp > 0.62);
          if (!isFount) {
            const isSitu = /situ/i.test(nm);
            const isWaduk = !isSitu && (/waduk|danau/i.test(nm) || (A >= 5500 && comp >= 0.18));
            const isRiv = !isWaduk && !isSitu && comp < 0.28;
            if (isRiv) carvedRiverGroups.push(rings);
            else if (isWaduk) carvedLakeGroups.push(rings);
            else if (A >= 600 || isSitu) carvedPondGroups.push(rings);
          }
        }
      } else if (GREEN_AREA_TYPES.has(r.t)) greenGroups.push(rings);
    } else if (r.k === 'w' && r.p) {
      if (CULVERT_WATER_IDS.has(r.id)) continue;
      const pts = pts2(r.p, Qd);
      if (pts.length >= 2) waterLines.push({ pts, w: r.w || 6 });
    } else if (r.k === 'r' && r.p) {
      const pts = pts2(r.p, Qd);
      if (pts.length >= 2) {
        roads.push({ c: r.c || '', w: r.w || 6, y: r.y || 0, pts });
        if ((r.y || 0) > 1.5) elevLines.push([pts, (r.w || 8) * 0.5, (r.y || 0) + 0.5]);
      }
    } else if (r.k === 'l' && r.p) {
      const pts = pts2(r.p, Qd);
      if (pts.length >= 2) {
        if ((r.y || 0) > 1.5) elevLines.push([pts, 3.2, (r.y || 0) + 1.0]);
        else groundRailLines.push(pts);
      }
    } else if (r.k === 'trees' && Array.isArray(r.d)) {
      treeFlat = r.d;
    } else if (r.k === 'lu' && Array.isArray(r.d)) {
      luList = r.d;
    }
  }
  for (let i = 0; i < EXTRA_GREEN_POLYS.length; i++) greenGroups.push([EXTRA_GREEN_POLYS[i]]);

  const coreEntries = [];
  const surfEntries = [];

  // 1. Contact AO (1280xH R8)
  {
    const [W, H] = clampDims(1280, SW, SD, 2048);
    const N = W * H;
    const sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
    const occ = new Float32Array(N);
    rasterPolysScalar(bldgOuter, occ, W, H, SX0, SZ0, sx, sz, 1);
    if (treeFlat) {
      for (let ti = 0; ti + 3 < treeFlat.length; ti += 4) {
        const tx = treeFlat[ti] * Qd;
        const tz = treeFlat[ti + 1] * Qd;
        const sp = treeFlat[ti + 2] | 0;
        const gx = (tx - SX0) * sx;
        const gy = (tz - SZ0) * sz;
        const rad = Math.max(0.7, (SPEC_CR[sp] || 3.5) * 0.62 * s);
        const r2 = rad * rad;
        const x0 = Math.max(0, Math.floor(gx - rad));
        const x1 = Math.min(W - 1, Math.ceil(gx + rad));
        const y0 = Math.max(0, Math.floor(gy - rad));
        const y1 = Math.min(H - 1, Math.ceil(gy + rad));
        for (let py = y0; py <= y1; py++) {
          const dy = py - gy, dy2 = dy * dy, row = py * W;
          for (let px = x0; px <= x1; px++) {
            const dx = px - gx;
            if (dx * dx + dy2 <= r2) occ[row + px] = 1;
          }
        }
      }
    }
    const tmp = new Float32Array(N);
    const b0 = new Float32Array(N);
    const b1 = new Float32Array(N);
    const b2 = new Float32Array(N);
    gaussBlur(occ, b0, tmp, W, H, Math.max(1, Math.round(24 * s * 0.55)), 2);
    gaussBlur(occ, b1, tmp, W, H, Math.max(1, Math.round(7.5 * s * 0.55)), 2);
    gaussBlur(occ, b2, tmp, W, H, Math.max(1, Math.round(2.4 * s * 0.55)), 1);
    const aoBytes = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const v = (1 - 0.34 * b0[i]) * (1 - 0.52 * b1[i]) * (1 - 0.62 * b2[i]);
      aoBytes[i] = v <= 0 ? 0 : (v >= 1 ? 255 : ((v * 255 + 0.5) | 0));
    }
    coreEntries.push({ name: 'ao', w: W, h: H, format: 'r8', data: aoBytes });
  }

  // 2. Green Blur (1024xH R8)
  {
    const [W, H] = clampDims(1024, SW, SD, 2048);
    const N = W * H;
    const sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
    const src = new Float32Array(N);
    rasterPolyGroupEvenOdd(greenGroups, src, W, H, SX0, SZ0, sx, sz, 1);
    const dst = new Float32Array(N), tmp = new Float32Array(N);
    gaussBlur(src, dst, tmp, W, H, Math.max(1, Math.round(7 * s * 0.55)), 2);
    const out = new Uint8Array(N);
    for (let i = 0; i < N; i++) out[i] = dst[i] >= 1 ? 255 : (dst[i] <= 0 ? 0 : ((dst[i] * 255 + 0.5) | 0));
    coreEntries.push({ name: 'greenBlur', w: W, h: H, format: 'r8', data: out });
  }

  // 3. Smog Emission (512xH R8)
  {
    const W = 512, H = Math.round((W * SD) / SW), N = W * H, s = W / SW;
    const rSrc = new Float32Array(N);
    const gSrc = new Float32Array(N);
    const WT = c => /^(motorway|trunk)/.test(c) ? 1.0 : /^primary/.test(c) ? 0.8 : /^(busway|secondary)/.test(c) ? 0.55 : /^tertiary/.test(c) ? 0.32 : 0.12;
    for (let i = 0; i < roads.length; i++) {
      const rd = roads[i];
      if (!DRIVE_ANY_RE.test(rd.c)) continue;
      const al = Math.round(WT(rd.c) * 0.55 * 20) / 20;
      const lw = Math.max(1, Math.round(rd.w * s * 2.2 * 2) * 0.5);
      strokePolylineOver(rd.pts, lw * 0.5, rSrc, W, H, SX0, SZ0, s, al);
    }
    rasterPolyGroupEvenOdd(greenGroups, gSrc, W, H, SX0, SZ0, s, s, 1);
    rasterPolyGroupEvenOdd(waterGroups, gSrc, W, H, SX0, SZ0, s, s, 1);
    const rBl = new Float32Array(N), gBl = new Float32Array(N), tmp = new Float32Array(N);
    gaussBlur(rSrc, rBl, tmp, W, H, Math.max(1, Math.round(90 * s * 0.55)), 2);
    gaussBlur(gSrc, gBl, tmp, W, H, Math.max(1, Math.round(120 * s * 0.55)), 2);
    const smogBytes = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const n = Math.min(1.6, Math.max(0.08, 0.42 + 1.25 * rBl[i] - 0.55 * gBl[i]));
      smogBytes[i] = Math.max(0, Math.min(255, Math.round(n * 0.5 * 255)));
    }
    coreEntries.push({ name: 'smog', w: W, h: H, format: 'r8', data: smogBytes });
  }

  // 4. Landuse Color Map (1024xH RGBA8) with 2-pass premultiplied-alpha smooth blur
  {
    const [W, H] = clampDims(1024, SW, SD, 2048);
    const N = W * H;
    const sx = W / SW, sz = H / SD;
    const rgba = new Uint8Array(N * 4);
    const sorted = luList
      .map(l => { const ring = pts2(l.r, Qd); return { t: l.t, ring, a: Math.abs(areaR(ring)) }; })
      .sort((a, b) => b.a - a.a);
    for (let i = 0; i < sorted.length; i++) {
      const l = sorted[i];
      rasterPolyRGBA(l.ring, rgba, W, H, SX0, SZ0, sx, sz, LU_PAL[l.t] || [0, 0, 0]);
    }
    const chSrc = new Float32Array(N);
    const chTmp = new Float32Array(N);
    const aBlur = new Float32Array(N);
    const rBlur = new Float32Array(N);
    const gBlur = new Float32Array(N);
    const bBlur = new Float32Array(N);
    for (let i = 0; i < N; i++) chSrc[i] = rgba[(i << 2) + 3] * (1 / 255);
    gaussBlur(chSrc, aBlur, chTmp, W, H, 2, 2);
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < N; i++) {
        const o = (i << 2);
        chSrc[i] = rgba[o + c] * (rgba[o + 3] / 65025);
      }
      const dst = c === 0 ? rBlur : (c === 1 ? gBlur : bBlur);
      gaussBlur(chSrc, dst, chTmp, W, H, 2, 2);
    }
    for (let i = 0; i < N; i++) {
      const o = i << 2;
      const a = aBlur[i];
      if (a > 0.002) {
        const invA = 255 / a;
        rgba[o] = Math.max(0, Math.min(255, Math.round(rBlur[i] * invA)));
        rgba[o + 1] = Math.max(0, Math.min(255, Math.round(gBlur[i] * invA)));
        rgba[o + 2] = Math.max(0, Math.min(255, Math.round(bBlur[i] * invA)));
        rgba[o + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
      } else {
        rgba[o] = rgba[o + 1] = rgba[o + 2] = rgba[o + 3] = 0;
      }
    }
    coreEntries.push({ name: 'lu', w: W, h: H, format: 'rgba8', data: rgba });
  }

  // 4b. Environmental Connectivity SDF (envSdf: R=distRoad, G=signedGreen, B=distWater, A=urbanBiome)
  {
    const G_SDF = Math.max(4, Math.ceil(Math.max(SW, SD) / 2400));
    const EW = Math.ceil(SW / G_SDF);
    const EH = Math.ceil(SD / G_SDF);
    const EN = EW * EH;
    const sx = EW / SW, sz = EH / SD, s = (sx + sz) * 0.5;
    const D2 = Math.SQRT2;

    const chamfer2D = (distArr) => {
      for (let j = 0; j < EH; j++) {
        const row = j * EW;
        for (let i = 0; i < EW; i++) {
          const k = row + i;
          let d = distArr[k];
          if (!d) continue;
          if (i > 0) { const n = distArr[k - 1] + 1; if (n < d) d = n; }
          if (j > 0) {
            const u = k - EW;
            const n = distArr[u] + 1; if (n < d) d = n;
            if (i > 0) { const n2 = distArr[u - 1] + D2; if (n2 < d) d = n2; }
            if (i < EW - 1) { const n3 = distArr[u + 1] + D2; if (n3 < d) d = n3; }
          }
          distArr[k] = d;
        }
      }
      for (let j = EH - 1; j >= 0; j--) {
        const row = j * EW;
        for (let i = EW - 1; i >= 0; i--) {
          const k = row + i;
          let d = distArr[k];
          if (!d) continue;
          if (i < EW - 1) { const n = distArr[k + 1] + 1; if (n < d) d = n; }
          if (j < EH - 1) {
            const u = k + EW;
            const n = distArr[u] + 1; if (n < d) d = n;
            if (i < EW - 1) { const n2 = distArr[u + 1] + D2; if (n2 < d) d = n2; }
            if (i > 0) { const n3 = distArr[u - 1] + D2; if (n3 < d) d = n3; }
          }
          distArr[k] = d;
        }
      }
    };

    const stampLineMask = (pts, halfW_m, maskBuf) => {
      const r = Math.max(0.65, halfW_m * s);
      const r2 = r * r;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = (pts[i][0] - SX0) * sx;
        const ay = (pts[i][1] - SZ0) * sz;
        const bx = (pts[i + 1][0] - SX0) * sx;
        const by = (pts[i + 1][1] - SZ0) * sz;
        const dx = bx - ax, dy = by - ay;
        const l2 = dx * dx + dy * dy || 1e-6;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r));
        const x1 = Math.min(EW - 1, Math.ceil(Math.max(ax, bx) + r));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r));
        const y1 = Math.min(EH - 1, Math.ceil(Math.max(ay, by) + r));
        for (let py = y0; py <= y1; py++) {
          const row = py * EW, pyc = py + 0.5;
          for (let px = x0; px <= x1; px++) {
            const pxc = px + 0.5;
            let t = ((pxc - ax) * dx + (pyc - ay) * dy) / l2;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const qx = ax + t * dx - pxc, qy = ay + t * dy - pyc;
            if (qx * qx + qy * qy <= r2) maskBuf[row + px] = 1;
          }
        }
      }
    };

    // R: distRoad (0..32m)
    const roadMask = new Uint8Array(EN);
    for (let i = 0; i < roads.length; i++) {
      const rd = roads[i];
      if ((rd.y || 0) > 1.5) continue;
      stampLineMask(rd.pts, Math.max(1.5, (rd.w || 6) * 0.5), roadMask);
    }
    const distRoad = new Float32Array(EN);
    for (let k = 0; k < EN; k++) distRoad[k] = roadMask[k] ? 0 : 1e6;
    chamfer2D(distRoad);

    // G: signedGreen (-24..+24m)
    const inGreen = new Float32Array(EN);
    rasterPolyGroupEvenOdd(greenGroups, inGreen, EW, EH, SX0, SZ0, sx, sz, 1);
    const dGreenOut = new Float32Array(EN);
    const dGreenIn = new Float32Array(EN);
    for (let k = 0; k < EN; k++) {
      if (inGreen[k] > 0.5) { dGreenOut[k] = 0; dGreenIn[k] = 1e6; }
      else { dGreenOut[k] = 1e6; dGreenIn[k] = 0; }
    }
    chamfer2D(dGreenOut);
    chamfer2D(dGreenIn);
    const signedGreen = new Float32Array(EN);
    for (let k = 0; k < EN; k++) {
      signedGreen[k] = (inGreen[k] > 0.5 ? -dGreenIn[k] : dGreenOut[k]) * G_SDF;
    }
    // 1-pass [1,2,1]/4 tent smooth on signedGreen
    const sgTmp = new Float32Array(EN);
    for (let j = 0; j < EH; j++) {
      const row = j * EW;
      for (let i = 0; i < EW; i++) {
        const k = row + i;
        sgTmp[k] = (signedGreen[i > 0 ? k - 1 : k] + 2 * signedGreen[k] + signedGreen[i < EW - 1 ? k + 1 : k]) * 0.25;
      }
    }
    for (let j = 0; j < EH; j++) {
      const r0 = (j > 0 ? j - 1 : j) * EW, r1 = j * EW, r2 = (j < EH - 1 ? j + 1 : j) * EW;
      for (let i = 0; i < EW; i++) {
        signedGreen[r1 + i] = (sgTmp[r0 + i] + 2 * sgTmp[r1 + i] + sgTmp[r2 + i]) * 0.25;
      }
    }

    // B: distWater (0..32m)
    const waterMask = new Float32Array(EN);
    rasterPolyGroupEvenOdd(waterGroups, waterMask, EW, EH, SX0, SZ0, sx, sz, 1);
    const waterLineMask = new Uint8Array(EN);
    for (let i = 0; i < waterLines.length; i++) {
      const wl = waterLines[i];
      stampLineMask(wl.pts, Math.max(2.0, wl.w * 0.5), waterLineMask);
    }
    const distWater = new Float32Array(EN);
    for (let k = 0; k < EN; k++) distWater[k] = (waterMask[k] > 0.5 || waterLineMask[k]) ? 0 : 1e6;
    chamfer2D(distWater);

    // A: urbanBiome (0..1, smoothly blurred)
    const biomeSrc = new Float32Array(EN).fill(0.48);
    const kampungRings = [], resRings = [], rukoRings = [], cbdRings = [];
    for (let i = 0; i < bldgSurf.length; i++) {
      const { r, ring } = bldgSurf[i];
      const h = +r.h || 7;
      const A = Math.abs(areaR(ring));
      const t = r.t || '';
      if (/office|hotel|commercial|retail|apartments/.test(t) || h >= 22) cbdRings.push(ring);
      else if (r.st === 7 || (r.rf === 0 && h >= 6 && h < 18 && A < 500)) rukoRings.push(ring);
      else if (A < 72 && h < 9.5) kampungRings.push(ring);
      else if (h <= 12.5) resRings.push(ring);
    }
    rasterPolysScalar(kampungRings, biomeSrc, EW, EH, SX0, SZ0, sx, sz, 0.14);
    rasterPolysScalar(resRings, biomeSrc, EW, EH, SX0, SZ0, sx, sz, 0.34);
    rasterPolysScalar(rukoRings, biomeSrc, EW, EH, SX0, SZ0, sx, sz, 0.56);
    rasterPolysScalar(cbdRings, biomeSrc, EW, EH, SX0, SZ0, sx, sz, 0.82);
    const infraMask = new Uint8Array(EN);
    for (let i = 0; i < groundRailLines.length; i++) stampLineMask(groundRailLines[i], 4.5, infraMask);
    for (let i = 0; i < roads.length; i++) {
      if (/^motorway/.test(roads[i].c)) stampLineMask(roads[i].pts, Math.max(4.0, roads[i].w * 0.55), infraMask);
    }
    for (let k = 0; k < EN; k++) if (infraMask[k]) biomeSrc[k] = 0.96;
    const biomeBlur = new Float32Array(EN), biomeTmp = new Float32Array(EN);
    gaussBlur(biomeSrc, biomeBlur, biomeTmp, EW, EH, 5, 2);

    const envSdfBytes = new Uint8Array(EN * 4);
    for (let k = 0; k < EN; k++) {
      const o = k * 4;
      const dR = Math.min(1, (distRoad[k] * G_SDF) / 32.0);
      const sG = Math.max(0, Math.min(1, 0.5 + signedGreen[k] / 48.0));
      const dW = Math.min(1, (distWater[k] * G_SDF) / 32.0);
      const bV = Math.max(0, Math.min(1, biomeBlur[k]));
      envSdfBytes[o] = (dR * 255 + 0.5) | 0;
      envSdfBytes[o + 1] = (sG * 255 + 0.5) | 0;
      envSdfBytes[o + 2] = (dW * 255 + 0.5) | 0;
      envSdfBytes[o + 3] = (bV * 255 + 0.5) | 0;
    }
    coreEntries.push({ name: 'envSdf', w: EW, h: EH, format: 'rgba8', data: envSdfBytes, extra: { g: G_SDF } });

    // 4c. Real-World Copernicus Bare-Earth DEM + Hydro-Carved Channel Field (`terrainDem`: R=demNorm, G=slope, B=carveNorm, A=valleyMoisture)
    {
      let demJson = null;
      const demPath = path.resolve('public/data/yogya-dem.json');
      if (fs.existsSync(demPath)) {
        try { demJson = JSON.parse(fs.readFileSync(demPath, 'utf8')); } catch (_) {}
      }
      const minASL = demJson?.minASL ?? 4.3;
      const maxASL = demJson?.maxASL ?? 27.0;
      const monasASL = demJson?.monasASL ?? 6.1;
      const spanASL = Math.max(1.0, maxASL - minASL);

      const sampleDemASL = (wx, wz) => {
        if (demJson?.elevDm && demJson.w > 1 && demJson.h > 1) {
          const gw = demJson.w, gh = demJson.h, arr = demJson.elevDm;
          const u = Math.max(0, Math.min(gw - 1, ((wx - SX0) / SW) * (gw - 1)));
          const v = Math.max(0, Math.min(gh - 1, ((wz - SZ0) / SD) * (gh - 1)));
          const i0 = Math.floor(u), j0 = Math.floor(v), fx = u - i0, fz = v - j0;
          const i1 = Math.min(gw - 1, i0 + 1), j1 = Math.min(gh - 1, j0 + 1);
          const a = arr[j0 * gw + i0] * (1 - fx) + arr[j0 * gw + i1] * fx;
          const b = arr[j1 * gw + i0] * (1 - fx) + arr[j1 * gw + i1] * fx;
          return (a * (1 - fz) + b * fz) * 0.1;
        }
        const tz = Math.max(0, Math.min(1, (wz - SZ0) / SD));
        return 5.0 + tz * tz * 22.0;
      };

      // Rasterize carved open-water bodies (excluding architectural fountains & underground culverts!)
      const rivPolyMask = new Float32Array(EN);
      const lakePolyMask = new Float32Array(EN);
      const pondPolyMask = new Float32Array(EN);
      rasterPolyGroupEvenOdd(carvedRiverGroups, rivPolyMask, EW, EH, SX0, SZ0, sx, sz, 1);
      rasterPolyGroupEvenOdd(carvedLakeGroups, lakePolyMask, EW, EH, SX0, SZ0, sx, sz, 1);
      rasterPolyGroupEvenOdd(carvedPondGroups, pondPolyMask, EW, EH, SX0, SZ0, sx, sz, 1);
      const rivLineCarve = new Uint8Array(EN);
      for (let i = 0; i < waterLines.length; i++) {
        const wl = waterLines[i];
        stampLineMask(wl.pts, Math.max(2.2, wl.w * 0.52), rivLineCarve);
      }

      // Building safety mask so embankment bevel never undermines a tightly adjacent building foundation
      const bldgMask = new Float32Array(EN);
      rasterPolysScalar(bldgOuter, bldgMask, EW, EH, SX0, SZ0, sx, sz, 1);

      const coreCarve = new Float32Array(EN);
      const distCarve = new Float32Array(EN);
      for (let k = 0; k < EN; k++) {
        let c = 0;
        if (rivLineCarve[k] || rivPolyMask[k] > 0.5) c = 1.0;
        else if (lakePolyMask[k] > 0.5) c = 0.78;
        else if (pondPolyMask[k] > 0.5) c = 0.58;
        coreCarve[k] = c;
        distCarve[k] = c > 0 ? 0 : 1e6;
      }
      chamfer2D(distCarve);

      // Propagate local depth class into immediate 4.5m sloped embankment bank
      const carveField = new Float32Array(EN);
      for (let j = 0; j < EH; j++) {
        const row = j * EW;
        for (let i = 0; i < EW; i++) {
          const k = row + i;
          if (coreCarve[k] > 0) {
            carveField[k] = coreCarve[k];
          } else {
            const dM = distCarve[k] * G_SDF;
            if (dM < 4.8 && bldgMask[k] < 0.5) {
              // Sample nearest core depth from 3x3 neighborhood
              let maxNb = 0;
              for (let dj = -1; dj <= 1; dj++) {
                const jj = Math.max(0, Math.min(EH - 1, j + dj));
                for (let di = -1; di <= 1; di++) {
                  const ii = Math.max(0, Math.min(EW - 1, i + di));
                  const v = coreCarve[jj * EW + ii];
                  if (v > maxNb) maxNb = v;
                }
              }
              const t = Math.max(0, Math.min(1, 1 - dM / 4.8));
              carveField[k] = (maxNb || 0.85) * t * t * (3 - 2 * t);
            }
          }
        }
      }
      // 1-pass gentle smooth on bank rim only (keep full channel floor intact!)
      const cTmp = new Float32Array(EN);
      for (let j = 0; j < EH; j++) {
        const r0 = (j > 0 ? j - 1 : j) * EW, r1 = j * EW, r2 = (j < EH - 1 ? j + 1 : j) * EW;
        for (let i = 0; i < EW; i++) {
          const k = r1 + i;
          if (coreCarve[k] > 0) { cTmp[k] = coreCarve[k]; continue; }
          if (bldgMask[k] > 0.5) { cTmp[k] = 0; continue; }
          const xm = i > 0 ? -1 : 0, xp = i < EW - 1 ? 1 : 0;
          cTmp[k] = (carveField[k] * 4 + carveField[k + xm] + carveField[k + xp] + carveField[r0 + i] + carveField[r2 + i]) / 8;
        }
      }

      const terrainDemBytes = new Uint8Array(EN * 4);
      for (let j = 0; j < EH; j++) {
        const wz = SZ0 + ((j + 0.5) / EH) * SD;
        const row = j * EW;
        for (let i = 0; i < EW; i++) {
          const wx = SX0 + ((i + 0.5) / EW) * SW;
          const k = row + i;
          const o = k * 4;
          const asl = sampleDemASL(wx, wz);
          const demNorm = Math.max(0, Math.min(1, (asl - minASL) / spanASL));
          const gx = (sampleDemASL(wx + 60, wz) - sampleDemASL(wx - 60, wz)) / 120;
          const gz = (sampleDemASL(wx, wz + 60) - sampleDemASL(wx, wz - 60)) / 120;
          const slopeNorm = Math.max(0, Math.min(1, Math.hypot(gx, gz) / 0.06));
          const carveNorm = Math.max(0, Math.min(1, cTmp[k]));
          const dW_m = distWater[k] * G_SDF;
          const valleyMoist = Math.max(0, Math.min(1,
            (1.0 - demNorm) * 0.52 +
            Math.max(0, 1.0 - dW_m / 36.0) * 0.42 +
            carveNorm * 0.35
          ));
          terrainDemBytes[o] = (demNorm * 255 + 0.5) | 0;
          terrainDemBytes[o + 1] = (slopeNorm * 255 + 0.5) | 0;
          terrainDemBytes[o + 2] = (carveNorm * 255 + 0.5) | 0;
          terrainDemBytes[o + 3] = (valleyMoist * 255 + 0.5) | 0;
        }
      }
      coreEntries.push({
        name: 'terrainDem',
        w: EW,
        h: EH,
        format: 'rgba8',
        data: terrainDemBytes,
        extra: { g: G_SDF, minASL, maxASL, monasASL, carveMaxM: 1.75 },
      });
    }
  }

  // 5. Surface Class Map (G2=3 RGBA8) + 4m Heightfield + 24-tap Sky Visibility AO (RGBA16F)
  {
    const G2 = Math.max(2, Math.ceil(Math.max(SW, SD) / (4096 - 16)));
    let totalBPts = 0;
    for (let i = 0; i < bldgSurf.length; i++) totalBPts += bldgSurf[i].ring.length;
    const bCount = bldgSurf.length;
    const bPts = new Float32Array(totalBPts * 2);
    const bOff = new Uint32Array(bCount);
    const bLen = new Uint16Array(bCount);
    const bTyp = new Uint8Array(bCount);
    const bIsVilla = new Uint8Array(bCount);
    const bCX = new Float32Array(bCount);
    const bCZ = new Float32Array(bCount);
    const bH = new Float32Array(bCount);
    let p = 0;
    for (let i = 0; i < bCount; i++) {
      const { r, ring } = bldgSurf[i];
      bOff[i] = p;
      bLen[i] = ring.length;
      let sx = 0, sz = 0;
      for (let k = 0; k < ring.length; k++) {
        bPts[p++] = ring[k][0];
        bPts[p++] = ring[k][1];
        sx += ring[k][0];
        sz += ring[k][1];
      }
      bCX[i] = sx / ring.length;
      bCZ[i] = sz / ring.length;
      const h = +r.h || 7;
      bH[i] = h;
      const A = Math.abs(areaR(ring));
      const t = r.t || '';
      if (/office|hotel|commercial|retail|apartments/.test(t) || h >= 22) bTyp[i] = 4;
      else if (r.st === 7 || (r.rf === 0 && h >= 6 && h < 18 && A < 500)) bTyp[i] = 3;
      else if (A < 72 && h < 9.5) bTyp[i] = 1;
      else if (h <= 12.5) bTyp[i] = 2;
      else bTyp[i] = 0;
      bIsVilla[i] = (bTyp[i] === 2 && A >= 170) ? 1 : 0;
    }

    let totalLPts = 0;
    for (let i = 0; i < elevLines.length; i++) totalLPts += elevLines[i][0].length;
    const linePts = new Float32Array(totalLPts * 2);
    const lineOff = new Uint32Array(elevLines.length);
    const lineLen = new Uint16Array(elevLines.length);
    const lineHW = new Float32Array(elevLines.length);
    const lineH = new Float32Array(elevLines.length);
    p = 0;
    for (let i = 0; i < elevLines.length; i++) {
      const [pts, hw, h] = elevLines[i];
      lineOff[i] = p; lineLen[i] = pts.length; lineHW[i] = hw; lineH[i] = h;
      for (let k = 0; k < pts.length; k++) { linePts[p++] = pts[k][0]; linePts[p++] = pts[k][1]; }
    }

    const tCount = treeFlat ? Math.floor(treeFlat.length / 4) : 0;
    const tXY = new Float32Array(tCount * 2);
    const tRad = new Float32Array(tCount);
    const tH = new Float32Array(tCount);
    for (let i = 0; i < tCount; i++) {
      const tx = treeFlat[i * 4] * Qd;
      const tz = treeFlat[i * 4 + 1] * Qd;
      const sp = treeFlat[i * 4 + 2] | 0;
      const src = treeFlat[i * 4 + 3] | 0;
      const sc = (src === 0 ? 1.05 : 0.95) * (0.75 + 0.5 * hj(tx, tz));
      tXY[i * 2] = tx; tXY[i * 2 + 1] = tz;
      tH[i] = 10 * sc * (0.88 + 0.25 * hj(tz, tx));
      tRad[i] = Math.max(2.5, (SPEC_CR[sp] || 4) * sc);
    }

    const surfRes = buildSurfAndHeight({
      SX0, SZ0, SW, SD, G2,
      bPts, bOff, bLen, bTyp, bIsVilla, bCX, bCZ, bH, bCount,
      lmPts: new Float32Array(0), lmOff: new Uint32Array(0), lmLen: new Uint16Array(0), lmH: new Float32Array(0), lmCount: 0,
      monas: monasCenter,
      linePts, lineOff, lineLen, lineHW, lineH, lineCount: elevLines.length,
      tXY, tRad, tH, tCount,
    });
    surfEntries.push({ name: 'surf', w: surfRes.NX, h: surfRes.NZ, format: 'rgba8', data: surfRes.data, extra: { g2: G2 } });
    surfEntries.push({ name: 'height', w: surfRes.HX, h: surfRes.HZ, format: 'rgba16f', data: surfRes.hData, extra: { g4: 4 } });
  }

  const coreGz = zlib.gzipSync(encodeJKBK(coreEntries), { level: 7 });
  const surfGz = zlib.gzipSync(encodeJKBK(surfEntries), { level: 6 });
  fs.writeFileSync(path.join(outDir, 'core-bakes.bin.gz'), coreGz);
  fs.writeFileSync(path.join(outDir, 'surf-height.bin.gz'), surfGz);
  const ms = Math.round(performance.now() - t0);
  console.log(`[compile-world] core-bakes.bin.gz: ${(coreGz.length / 1024).toFixed(1)} KB | surf-height.bin.gz: ${(surfGz.length / 1024).toFixed(1)} KB (${ms} ms)`);

  const all = coreEntries.concat(surfEntries);
  return {
    coreBytesGz: coreGz.length,
    surfBytesGz: surfGz.length,
    maps: Object.fromEntries(all.map(e => [e.name, { w: e.w, h: e.h, format: e.format, extra: e.extra || undefined }])),
  };
}
