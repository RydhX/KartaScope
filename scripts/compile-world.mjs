import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { compileCityBakes } from './world-compiler/city-bakes.mjs';
import { compileOsmBuildingTiles } from './world-compiler/bldg-tiles.mjs';

const DATA_PATH = 'public/data/yogya.json.gz';
const OUT_DIR = 'public/compiled';
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');
const VERSION = 2;
const WITH_BLDG_TILES = process.argv.includes('--with-bldg-tiles');

if (!fs.existsSync(DATA_PATH)) {
  if (process.argv.includes('--if-stale')) {
    console.log(`[compile-world] No ${DATA_PATH} present (Phase 1 synthetic mode) — skipping.`);
    process.exit(0);
  }
  console.error(`[compile-world] Missing ${DATA_PATH}. Run Phase 2 Yogyakarta OSM/DEM ETL first.`);
  process.exit(1);
}

const osmGz = fs.readFileSync(DATA_PATH);
const hash = crypto.createHash('sha256').update(osmGz);
for (const srcFile of [
  'public/data/yogya-dem.json',
  'scripts/compile-world.mjs',
  'scripts/world-compiler/city-bakes.mjs',
  'scripts/world-compiler/bldg-tiles.mjs',
  'src/core/jkst-format.js',
  'src/core/jkbk-format.js',
  'src/workers/surf-core.js',
]) {
  if (fs.existsSync(srcFile)) hash.update(fs.readFileSync(srcFile));
}
const sha256 = hash.digest('hex');

if (process.argv.includes('--if-stale') && fs.existsSync(MANIFEST_PATH)) {
  try {
    const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    if (
      prev.version === VERSION &&
      prev.sha256 === sha256 &&
      fs.existsSync(path.join(OUT_DIR, 'pbr-bakes.bin.gz')) &&
      fs.existsSync(path.join(OUT_DIR, 'wind-8dir.bin.gz')) &&
      fs.existsSync(path.join(OUT_DIR, 'core-bakes.bin.gz')) &&
      fs.existsSync(path.join(OUT_DIR, 'surf-height.bin.gz')) &&
      (!WITH_BLDG_TILES || fs.existsSync(path.join(OUT_DIR, 'lod2-skyline.jkst.gz')))
    ) {
      console.log('[compile-world] Up-to-date, skipping.');
      process.exit(0);
    }
  } catch (_) {}
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const tStart = performance.now();

// 1. Pre-bake PBR & Water textures (exact match to src/engine/renderer.js)
function bakePbrTextures() {
  const t0 = performance.now();
  const mkBuf = (N, fn) => {
    const d = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const [r, g, b, a] = fn(x / N, y / N, x, y, N);
        const o = (y * N + x) * 4;
        d[o] = Math.max(0, Math.min(255, Math.round(r * 255)));
        d[o + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
        d[o + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
        d[o + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
      }
    }
    return d;
  };
  const ph = (ix, iy, p) => {
    const x = ((ix % p) + p) % p;
    const y = ((iy % p) + p) % p;
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const pvn = (u, v, p) => {
    const fx = u * p, fy = v * p;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
    const a = ph(ix, iy, p), b = ph(ix + 1, iy, p);
    const c = ph(ix, iy + 1, p), d = ph(ix + 1, iy + 1, p);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const pfbm = (u, v, p0) =>
    pvn(u, v, p0) * 0.5 + pvn(u, v, p0 * 2) * 0.28 + pvn(u, v, p0 * 4) * 0.14 + pvn(u, v, p0 * 8) * 0.08;

  const wall = mkBuf(512, (u, v) => {
    const macro = pfbm(u, v, 6);
    const trowel = pfbm(u * 2 + 0.3, v * 2 + 0.7, 14);
    const grit = pvn(u, v, 56) * 0.62 + pvn(u, v, 112) * 0.38;
    const hJoint = Math.min(Math.abs(((v * 4) % 1) - 0.5), 0.5);
    const vJoint = Math.min(Math.abs(((u * 2 + Math.floor(v * 4) * 0.5) % 1) - 0.5), 0.5);
    const seam = (hJoint > 0.486 || vJoint > 0.492) ? 1 : 0;
    const tu = ((u * 4) % 1) - 0.5, tv = ((v * 4) % 1) - 0.5;
    const tieHole = Math.hypot(tu, tv) < 0.048 ? 1 : 0;
    const streak = pvn(u, v * 0.25, 24);
    const meso = Math.max(0, macro * 0.52 + trowel * 0.48 - seam * 0.28 - tieHole * 0.34);
    const micro = grit * 0.74 + trowel * 0.26;
    const ao = Math.max(0.45, 0.84 + 0.16 * macro - seam * 0.20 - tieHole * 0.26 - Math.max(0, 0.38 - grit) * 0.18 - (1 - streak) * 0.06);
    const rough = Math.min(0.98, 0.56 + 0.34 * (1 - macro) + 0.22 * (grit - 0.5) + seam * 0.14 + (1 - streak) * 0.08);
    return [meso, micro, ao, rough];
  });

  const tile = mkBuf(256, (u, v) => {
    const col = Math.floor(u * 10), row = Math.floor(v * 8);
    const fu = (u * 10) % 1, fv = (v * 8) % 1;
    const wave = 0.5 + 0.5 * Math.sin((fu - 0.15) * Math.PI * 2);
    const lip = Math.pow(fv, 0.65);
    const gapV = fv < 0.09 ? 1 - fv / 0.09 : 0;
    const gapU = (fu < 0.07 || fu > 0.93) ? 1 : 0;
    const n = pvn(u, v, 32), jitter = ph(col, row, 10) * 0.16;
    const meso = Math.max(0, (wave * 0.48 + lip * 0.52) * (1 - gapV * 0.55) * (1 - gapU * 0.25));
    const micro = pvn(u, v, 64) * 0.6 + n * 0.4;
    const ao = (0.72 + 0.28 * lip) * (1 - gapV * 0.38) * (0.88 + 0.12 * wave) * (0.9 + jitter);
    const rough = 0.52 + 0.34 * (1 - wave * 0.5) + (n - 0.5) * 0.2 + gapV * 0.2;
    return [meso, micro, ao, rough];
  });

  const WAVES = [
    [2, 1, 0.24, 0.3], [-1, 3, 0.20, 1.7], [3, -2, 0.16, 2.9], [4, 3, 0.13, 0.8],
    [-4, 2, 0.11, 4.1], [5, -4, 0.09, 2.2], [-6, -3, 0.08, 5.4], [7, 5, 0.07, 1.1],
    [-8, 6, 0.055, 3.6], [11, -7, 0.042, 0.5], [-13, -9, 0.035, 2.7], [17, 11, 0.026, 4.8]
  ];
  const water = mkBuf(256, (u, v) => {
    const TAU = Math.PI * 2;
    let h = 0, dhdu = 0, dhdv = 0, curv = 0;
    for (let i = 0; i < WAVES.length; i++) {
      const [kx, ky, amp, ph0] = WAVES[i];
      const th = TAU * (kx * u + ky * v) + ph0;
      const s = Math.sin(th), cs = Math.cos(th);
      h += amp * s + 0.18 * amp * Math.sin(2 * th);
      const dScale = amp * (cs + 0.36 * Math.cos(2 * th));
      dhdu += dScale * kx * 0.32;
      dhdv += dScale * ky * 0.32;
      curv += amp * Math.max(0, s);
    }
    const nx = Math.max(-1, Math.min(1, -dhdu * 0.42)) * 0.5 + 0.5;
    const ny = Math.max(-1, Math.min(1, -dhdv * 0.42)) * 0.5 + 0.5;
    const hn = Math.max(0, Math.min(1, h * 0.45 + 0.5));
    const fn = Math.max(0, Math.min(1, curv * 0.85));
    return [nx, ny, hn, fn];
  });

  const combined = new Uint8Array(wall.length + tile.length + water.length);
  combined.set(wall, 0);
  combined.set(tile, wall.length);
  combined.set(water, wall.length + tile.length);
  const gz = zlib.gzipSync(combined, { level: 9 });
  fs.writeFileSync(path.join(OUT_DIR, 'pbr-bakes.bin.gz'), gz);
  console.log(`[compile-world] pbr-bakes.bin.gz: ${(gz.length / 1024).toFixed(1)} KB (${Math.round(performance.now() - t0)} ms)`);
}

// 2. Pre-bake 8-sector Wind PDE (exact match to src/world/vegetation/trees-wind-bakes.js)
function bakeWind8Dir(RAW) {
  const t0 = performance.now();
  const META = RAW[0];
  const Qd = META.q;
  const [SX0, SZ0, SX1, SZ1] = META.slab;
  const SW = SX1 - SX0, SD = SZ1 - SZ0;
  const CS = 16, GW = Math.ceil(SW / CS), GH = Math.ceil(SD / CS), N = GW * GH;
  const H = new Float32Array(N), DR = new Float32Array(N), SOL = new Uint8Array(N);

  const inRing = (x, z, r) => {
    let ins = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi) ins = !ins;
    }
    return ins;
  };

  for (let ri = 1; ri < RAW.length; ri++) {
    const r = RAW[ri];
    if (r.k === 'b') {
      const h = +r.h || 0;
      if (h < 7 || !r.r || !r.r[0]) continue;
      const flat = r.r[0];
      const ring = new Array(flat.length >> 1);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < flat.length; k += 2) {
        const px = flat[k] * Qd, pz = flat[k + 1] * Qd;
        ring[k >> 1] = [px, pz];
        if (px < x0) x0 = px; if (px > x1) x1 = px;
        if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
      }
      const i0 = Math.floor((x0 - SX0) / CS), j0 = Math.floor((z0 - SZ0) / CS);
      const i1 = Math.floor((x1 - SX0) / CS), j1 = Math.floor((z1 - SZ0) / CS);
      let hit = 0;
      for (let j = Math.max(0, j0); j <= Math.min(GH - 1, j1); j++) {
        for (let i = Math.max(0, i0); i <= Math.min(GW - 1, i1); i++) {
          const cx = SX0 + (i + 0.5) * CS, cz = SZ0 + (j + 0.5) * CS;
          if (inRing(cx, cz, ring)) {
            const k = j * GW + i;
            SOL[k] = 1;
            if (h > H[k]) H[k] = h;
            hit = 1;
          }
        }
      }
      if (!hit) {
        const i = Math.floor(((x0 + x1) * 0.5 - SX0) / CS);
        const j = Math.floor(((z0 + z1) * 0.5 - SZ0) / CS);
        if (i >= 0 && j >= 0 && i < GW && j < GH) {
          const k = j * GW + i;
          if (h * 0.6 > H[k]) H[k] = h * 0.6;
        }
      }
    } else if (r.k === 'trees' && Array.isArray(r.d)) {
      for (let ti = 0; ti + 3 < r.d.length; ti += 4) {
        const i = Math.floor((r.d[ti] * Qd - SX0) / CS);
        const j = Math.floor((r.d[ti + 1] * Qd - SZ0) / CS);
        if (i >= 0 && j >= 0 && i < GW && j < GH) DR[j * GW + i] += 0.09;
      }
    }
  }
  for (let k = 0; k < N; k++) DR[k] = Math.min(0.45, DR[k]);

  const ND = 8;
  const outAll = new Uint8Array(ND * N * 4);
  const u = new Float32Array(N), v = new Float32Array(N), p = new Float32Array(N), dv = new Float32Array(N);

  for (let di = 0; di < ND; di++) {
    const an = (di / ND) * Math.PI * 2, dx = Math.cos(an), dz = Math.sin(an);
    for (let k = 0; k < N; k++) { u[k] = SOL[k] ? 0 : dx; v[k] = SOL[k] ? 0 : dz; }
    for (let it = 0; it < 2; it++) {
      for (let k = 0; k < N; k++) {
        const f = 1 - DR[k] * 0.5;
        u[k] = u[k] * f + dx * (1 - f) * 0.15;
        v[k] = v[k] * f + dz * (1 - f) * 0.15;
      }
      for (let j = 1; j < GH - 1; j++) {
        for (let i = 1; i < GW - 1; i++) {
          const k = j * GW + i;
          dv[k] = SOL[k] ? 0 : 0.5 * (u[k + 1] - u[k - 1] + v[k + GW] - v[k - GW]);
        }
      }
      p.fill(0);
      for (let q = 0; q < 20; q++) {
        for (let j = 1; j < GH - 1; j++) {
          for (let i = 1; i < GW - 1; i++) {
            const k = j * GW + i;
            if (SOL[k]) continue;
            const c = p[k];
            p[k] = ((SOL[k - 1] ? c : p[k - 1]) + (SOL[k + 1] ? c : p[k + 1]) + (SOL[k - GW] ? c : p[k - GW]) + (SOL[k + GW] ? c : p[k + GW]) - dv[k]) * 0.25;
          }
        }
      }
      for (let j = 1; j < GH - 1; j++) {
        for (let i = 1; i < GW - 1; i++) {
          const k = j * GW + i;
          if (SOL[k]) { u[k] = v[k] = 0; continue; }
          const c = p[k];
          const L = SOL[k - 1] ? c : p[k - 1], Rr = SOL[k + 1] ? c : p[k + 1];
          const D = SOL[k - GW] ? c : p[k - GW], Uu = SOL[k + GW] ? c : p[k + GW];
          u[k] -= 0.5 * (Rr - L);
          v[k] -= 0.5 * (Uu - D);
        }
      }
    }

    const baseOff = di * N * 4;
    for (let j = 0; j < GH; j++) {
      for (let i = 0; i < GW; i++) {
        const k = j * GW + i;
        let sx = 0, sz = 0, n = 0;
        for (let b = -1; b <= 1; b++) {
          for (let a = -1; a <= 1; a++) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= GW || jj >= GH) continue;
            const kk = jj * GW + ii;
            if (SOL[kk]) continue;
            sx += u[kk]; sz += v[kk]; n++;
          }
        }
        let fx = n ? sx / n : 0, fz = n ? sz / n : 0, sh = 0;
        for (let st = 1; st <= 19; st++) {
          const ii = Math.round(i - dx * st), jj = Math.round(j - dz * st);
          if (ii < 0 || jj < 0 || ii >= GW || jj >= GH) break;
          const h = H[jj * GW + ii];
          if (h > 0) sh = Math.max(sh, Math.min(1, Math.max(0, (h / (st * CS) - 0.07) / 0.28)));
        }
        const m = Math.hypot(fx, fz), cap = m > 1.7 ? 1.7 / m : 1, slow = 1 - 0.62 * sh;
        const vx = fx * cap * slow;
        const vy = fz * cap * slow;
        const turb = SOL[k] ? 0 : Math.min(1, sh * 1.1 + DR[k] * 0.6);
        const o = baseOff + k * 4;
        outAll[o] = Math.max(0, Math.min(255, Math.round((vx / 1.75 * 0.5 + 0.5) * 255)));
        outAll[o + 1] = Math.max(0, Math.min(255, Math.round((vy / 1.75 * 0.5 + 0.5) * 255)));
        outAll[o + 2] = Math.max(0, Math.min(255, Math.round(turb * 255)));
        outAll[o + 3] = 255;
      }
    }
  }

  const gz = zlib.gzipSync(outAll, { level: 9 });
  fs.writeFileSync(path.join(OUT_DIR, 'wind-8dir.bin.gz'), gz);
  console.log(`[compile-world] wind-8dir.bin.gz (${GW}x${GH}x${ND}): ${(gz.length / 1024).toFixed(1)} KB (${Math.round(performance.now() - t0)} ms)`);
  return { gw: GW, gh: GH, nd: ND, ts: META.ts };
}

bakePbrTextures();
const RAW = JSON.parse(zlib.gunzipSync(osmGz).toString());
const windMeta = bakeWind8Dir(RAW);
const cityBakesMeta = compileCityBakes(RAW, OUT_DIR);
const manifestObj = {
  version: VERSION,
  sha256,
  ts: windMeta.ts,
  slab: RAW[0].slab,
  wind: { gw: windMeta.gw, gh: windMeta.gh, nd: windMeta.nd, scale: 1.75 },
  pbr: { wall: 512, tile: 256, water: 256 },
  cityBakes: cityBakesMeta,
};
if (WITH_BLDG_TILES) {
  manifestObj.bldgTiles = compileOsmBuildingTiles(RAW, OUT_DIR);
}
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifestObj, null, 2));
console.log(`[compile-world] Done in ${Math.round(performance.now() - tStart)} ms.`);
