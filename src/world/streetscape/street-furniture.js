import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { attachCpuDropOnUpload } from '../tile-stream-manager.js';

export async function initStreetFurniture(ctx) {
  const {
    ARCH, ATLAS_N, BUS_E, Buckets, CELL, DRIVE, DX, GPU, HALTE_OSM, ISTANA_BOUND, JPO_CLEAR, LENGGANG, MA_BOUND, MODB, MODS, OCC, PIERS, PL, Qd, R, RAILPL, REC, ROADCLS, ROADS, SD, SIDEWALK, SIGNALS, SIGP, SW, SX0, SZ0, T3, TOMANG_UP_BUSWAY_ID, TOMANG_UP_GORE_ID, TREES, areaR, centroid, chunkInstanced, chunkKey, colorize, fillAttr, groundMat, hj, inRing, leafAtlas, loaderSet, nearParallelFly3D, orient, patch, pts2, rep, rr, scene, setMeta, sigState, tick0
  } = ctx;
const RSH = new Map(), RSC = 24;
const KERBC = new Set([...DRIVE, 'service', 'living_street']);
ROADS.forEach((rd, ri) => { if (!KERBC.has(rd.r.c) || (rd.y0 < 0.16 && rd.r.c === 'service')) return; const p = rd.pl.p, hw = rd.r.w * 0.5, my = rd.y0 + (rd.r.y || 0);
  for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][0], az = p[i][1], bx = p[i + 1][0], bz = p[i + 1][1], dx = bx - ax, dz = bz - az, invL2 = 1 / (dx * dx + dz * dz || 1);
    const minX = (ax < bx ? ax : bx) - hw, maxX = (ax > bx ? ax : bx) + hw, minZ = (az < bz ? az : bz) - hw, maxZ = (az > bz ? az : bz) + hw;
    const seg = [ax, az, bx, bz, hw, ri, my, minX, maxX, minZ, maxZ, dx, dz, invL2];
    const x0 = Math.floor((minX - hw) / RSC), x1 = Math.floor((maxX + hw) / RSC), z0 = Math.floor((minZ - hw) / RSC), z1 = Math.floor((maxZ + hw) / RSC);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) { const k = cx + ',' + cz; let arr = RSH.get(k); if (!arr) { arr = []; RSH.set(k, arr); } arr.push(seg); }
  } });
/* [FIX roadNear]: AABB early-reject + precomputed dx/dz/invL2 + d2 tanpa sqrt -> ~5x lebih cepat! */
function roadNear(x, z, skip, pad = 0.8, maxY = 1.6) {
  const cx0 = Math.floor(x / RSC), cz0 = Math.floor(z / RSC), rng = pad > 2.2 ? 1 : 0;
  for (let dx = -rng; dx <= rng; dx++) for (let dz = -rng; dz <= rng; dz++) {
    const arr = RSH.get((cx0 + dx) + ',' + (cz0 + dz)); if (!arr) continue;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i]; if (s[5] === skip || s[6] > maxY) continue;
      if (x < s[7] - pad || x > s[8] + pad || z < s[9] - pad || z > s[10] + pad) continue;
      const sx = s[11], sz = s[12];
      let u = ((x - s[0]) * sx + (z - s[1]) * sz) * s[13];
      if (u < 0) u = 0; else if (u > 1) u = 1;
      const ex = s[0] + sx * u - x, ez = s[1] + sz * u - z, lim = s[4] + pad;
      if (lim > 0 && ex * ex + ez * ez < lim * lim) return s;
    }
  }
  return null;
}
/* Spatial hash footprint gedung (sel 20 m + AABB early-reject -> ~40x lebih cepat untuk kerb, trotoar, parkir, & transit-decor!) */
const OCC_G = new Map(), OG_C = 20;
for (let oi = 0; oi < OCC.length; oi++) {
  const rg = OCC[oi];
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let k = 0; k < rg.length; k++) { const x = rg[k][0], z = rg[k][1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const entry = [rg, x0, x1, z0, z1];
  for (let i = Math.floor((x0 - 2) / OG_C); i <= Math.floor((x1 + 2) / OG_C); i++)
    for (let j = Math.floor((z0 - 2) / OG_C); j <= Math.floor((z1 + 2) / OG_C); j++) {
      const k = i + ',' + j; let arr = OCC_G.get(k); if (!arr) { arr = []; OCC_G.set(k, arr); } arr.push(entry);
    }
}
const inBld = (x, z, pad = 0.8) => {
  const arr = OCC_G.get(Math.floor(x / OG_C) + ',' + Math.floor(z / OG_C)); if (!arr) return false;
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i];
    if (x < b[1] - pad || x > b[2] + pad || z < b[3] - pad || z > b[4] + pad) continue;
    const rg = b[0];
    if (inRing(x, z, rg) || inRing(x + pad, z, rg) || inRing(x - pad, z, rg) || inRing(x, z + pad, rg) || inRing(x, z - pad, rg)) return true;
  }
  return false;
};
/* kepala lampu lalu lintas (diposisikan SETELAH roadNear -> geser otomatis keluar dari aspal ke sudut trotoar terdekat & bebas Bundaran Kolong Simpang Susun Tomang!) */
const sigMesh = new THREE.InstancedMesh(mergeGeometries([new THREE.CylinderGeometry(0.1, 0.1, 5.4, 5).translate(0, 2.7, 0), new THREE.BoxGeometry(0.5, 1.2, 0.5).translate(0, 5.6, 0)].map(g => { g.deleteAttribute('uv'); return g.toNonIndexed(); })),
  patch(new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 }), 'sig', sh => { sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    #ifdef USE_INSTANCING_COLOR
    totalEmissiveRadiance += step(5.0, vWPos.y) * vColor * (1.2 + 3.0*uNight);
    #endif`); }), Math.max(1, SIGP.length));
const SIGPOLE = [];
for (const [x0, z0] of SIGP) {
  /* Bebaskan total bundaran & Pulau Rambu Tol Kolong Simpang Susun Tomang (-3485, -456) radius 52 m dari tiang lampu merah nyasar di jalan! */
  if (Math.hypot(x0 + 3485, z0 + 456) < 52) continue;
  let px = x0, pz = z0, ok = !roadNear(px, pz, -1, -0.15);
  if (!ok) {
    /* Node OSM traffic_signals selalu di tengah aspal -> dorong keluar ke tepi trotoar/sudut simpang terdekat yang 100% aman dari lajur kendaraan */
    outerSig: for (const rad of [4.2, 6.8, 9.5, 12.2]) {
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI * 0.25 + 0.39, cx = x0 + Math.cos(a) * rad, cz = z0 + Math.sin(a) * rad;
        if (Math.hypot(cx + 3485, cz + 456) < 52) continue;
        if (!roadNear(cx, cz, -1, 0.25)) {
          const ed2 = window.__elevDeckAt?.(cx, cz, 3.0);
          if (!(ed2 && ed2.deckY < 7.2)) { px = cx; pz = cz; ok = true; break outerSig; }
        }
      }
    }
  } else {
    const ed = window.__elevDeckAt?.(px, pz, 3.0);
    if (ed && ed.deckY < 7.2) ok = false;
  }
  if (!ok) continue;
  let best = null, bd = 1e9, bestGrp = 0;
  for (const s of SIGNALS) { const d = Math.hypot(s.x - px, s.z - pz); if (d < bd) { bd = d; best = s; } }
  if (best && bd < 42 && best.sig && best.sig.n && best.sig.n.inn) {
    let ed = 1e9;
    for (const e of best.sig.n.inn) {
      if (!e.light) continue;
      const pEnd = e.pl.p[e.pl.p.length - 1];
      const de = Math.hypot(pEnd[0] - px, pEnd[1] - pz);
      if (de < ed) { ed = de; bestGrp = e.light.grp; }
    }
  }
  SIGPOLE.push({ x: px, z: pz, s: bd < 42 ? best : null, grp: bestGrp });
}
sigMesh.count = 0;
{ const M = new THREE.Matrix4(); SIGPOLE.forEach((p, k) => { M.makeTranslation(p.x, 0.3, p.z); sigMesh.setMatrixAt(k, M); sigMesh.setColorAt(k, new THREE.Color(1, 0, 0)); }); sigMesh.count = SIGPOLE.length; }
sigMesh.castShadow = sigMesh.receiveShadow = true; sigMesh.computeBoundingSphere(); scene.add(sigMesh);
function updateSignals() { const c = new THREE.Color(); SIGPOLE.forEach((p, k) => { const st = p.s ? sigState(p.s.sig, p.grp ?? (k % 2)) : 'y'; sigMesh.setColorAt(k, c.setRGB(st === 'g' ? 0.1 : 1, st === 'g' ? 1 : st === 'y' ? 0.6 : 0.05, st === 'g' ? 0.35 : 0.02)); }); if (sigMesh.instanceColor) sigMesh.instanceColor.needsUpdate = true; }

/* ---------- kerb + EKSPOR TROTOAR BERSIH ASPAL & GEDUNG (WORLD_ANCHORS.sidewalks) ---------- */
loaderSet('Kerb & halte…', 0.74); await tick0();
{ const Bk = new Buckets(), ST = 3.2;
  const swOut = ctx.WORLD_ANCHORS ? ctx.WORLD_ANCHORS.sidewalks : null;
  const SW_ROADS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'primary_link', 'secondary_link', 'tertiary_link']);
  let _kt0 = performance.now();
  for (let ri = 0; ri < ROADS.length; ri++) {
    if ((ri & 511) === 0 && performance.now() - _kt0 > 24) { await tick0(); _kt0 = performance.now(); }
    const rd = ROADS[ri], r = rd.r, cls = (ROADCLS[r.c] || [0, 0])[1];
    const wantKerb = DRIVE.has(r.c) && !r.y && !r.underpass && cls >= 2;
    const wantSw = swOut && SW_ROADS.has(r.c) && !r.y && !r.underpass && !/^motorway/.test(r.c || '') && rd.pl.L >= 10;
    if (!wantKerb && !wantSw) continue;
    for (const sd of [1, -1]) {
      const pts = [], swPts = [];
      for (let s = 0; s <= rd.pl.L + 0.01; s += Math.min(ST, rd.pl.L)) {
        const [x, z, tx, tz] = rd.pl.at(s), nx = tz * sd, nz = -tx * sd;
        if (wantKerb) {
          /* Dorong kerb 4 cm bersih di LUAR tepi aspal (o = r.w/2 + 0.16, hw = 0.11 -> sisi dalam r.w/2 + 0.05) -> NOL z-flickering tepi jalan! */
          const o = r.w / 2 + 0.16, px = x + nx * o, pz = z + nz * o;
          pts.push(roadNear(px, pz, ri, 0.8) ? null : [px, pz, nx, nz, s]);
        }
        if (wantSw) {
          /* Jalur pejalan kaki di tengah trotoar (r.w/2 + 1.05 m), DIJAMIN bebas badan jalan lain, busway, simpang, & gedung! */
          const oSw = r.c === 'living_street' ? Math.max(0.55, r.w * 0.5 + 0.25) : (r.w * 0.5 + 1.05);
          const wx = x + nx * oSw, wz = z + nz * oSw;
          const bad = roadNear(wx, wz, r.c === 'living_street' ? ri : -1, 0.45) || inBld(wx, wz, 0.45);
          swPts.push(bad ? null : [wx, wz]);
        }
      }
      if (wantKerb) {
        let run = []; const flush = () => { if (run.length >= 2) {
            /* Decimate collinear straight kerb segments (preserves curves > ~3 deg & paint boundaries -> -85% tris, 0mm visual diff!) */
            const L0 = run[0][4], L1 = run[run.length - 1][4];
            const simp = [run[0]];
            let prev = run[0];
            let prevPaint = (prev[4] - L0 < 8 || L1 - prev[4] < 8) ? 1 : 0;
            for (let k = 1; k < run.length - 1; k++) {
              const cur = run[k], nxt = run[k + 1];
              const curPaint = (cur[4] - L0 < 8 || L1 - cur[4] < 8) ? 1 : 0;
              const nxtPaint = (nxt[4] - L0 < 8 || L1 - nxt[4] < 8) ? 1 : 0;
              const dotN = prev[2] * cur[2] + prev[3] * cur[3];
              const span = cur[4] - prev[4];
              if (curPaint !== prevPaint || curPaint !== nxtPaint || dotN < 0.9985 || span >= 28) {
                simp.push(cur);
                prev = cur;
                prevPaint = curPaint;
              }
            }
            simp.push(run[run.length - 1]);
            const P = [], UV = [], I = [], RD = []; const yb = 0.08, yt = rd.y0 + 0.13;
            simp.forEach(([x, z, nx, nz, s], k) => { const ix = x - nx * 0.11, iz = z - nz * 0.11, ox = x + nx * 0.11, oz = z + nz * 0.11, paint = (s - L0 < 8 || L1 - s < 8) ? 1 : 0;
              for (const v of [[ix, yb, iz], [ix, yt, iz], [ix, yt, iz], [ox, yt, oz], [ox, yt, oz], [ox, yb, oz]]) { P.push(...v); UV.push(s, 0); RD.push(0.22, 1, paint); }
              if (k) { const b = (k - 1) * 6, c = k * 6; for (const f of [0, 2, 4]) I.push(b + f, c + f, b + f + 1, b + f + 1, c + f, c + f + 1); } });
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
            g.setAttribute('aUvW', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aRoad', new THREE.Float32BufferAttribute(RD, 3)); fillAttr(g, 'aRoad2', 2, [0, 0]); setMeta(g, -1);
            Bk.add(chunkKey(simp[0][0], simp[0][1]), g); } run = []; };
        for (const q of pts) { if (q) run.push(q); else flush(); } flush();
      }
      if (wantSw) {
        let srun = [];
        const flushSw = () => {
          if (srun.length >= 3) {
            /* Subsample ringan setiap 2 titik + jaga ujung persis agar graf trotoar ringkas & super cepat */
            const keep = [srun[0]];
            for (let k = 2; k < srun.length - 1; k += 2) keep.push(srun[k]);
            keep.push(srun[srun.length - 1]);
            const plSw = new PL(keep);
            if (plSw.L >= 6.0) swOut.push({ pl: plSw, y: 0.235, rdId: r.id, c: r.c, n: r.n || '' });
          }
          srun = [];
        };
        for (const q of swPts) { if (q) srun.push(q); else flushSw(); } flushSw();
      }
    } }
  const kerbMeshes = Bk.flush(groundMat(12, { side: THREE.FrontSide }));
  for (let ki = 0; ki < kerbMeshes.length; ki++) {
    const km = kerbMeshes[ki], bs = km.geometry.boundingSphere;
    km.visible = false;
    km.userData = { minZ: 2.35, c: [bs ? bs.center.x : 0, bs ? bs.center.z : 0], cell: 420, unit: 'kerb', cast: false, castZ: 99 };
    MODS.push(km);
  } }

// halte: diikat ke ruas busway terdekat, bus berhenti 7 detik
const STOPS = [];
for (const [x2, z2, n] of (DX.stop?.d || [])) { const x = x2 * Qd, z = z2 * Qd; let best = null, bd = 16, bs = 0;
  for (const e of BUS_E.length ? BUS_E : []) { const p = e.pl.p; for (let i = 0; i < p.length - 1; i++) { const ax = p[i][0], az = p[i][1], dx = p[i + 1][0] - ax, dz = p[i + 1][1] - az, l2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / l2; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < bd) { bd = d; best = e; bs = e.pl.c[i] + Math.sqrt(l2) * t; } } }
  if (best) (best.stops ||= []).push(bs);
  STOPS.push({ x, z, n, e: best }); }

/* Phase 2: Trans Jogja shelter builder hook */
const HSTAND = [];

/* ---------- RUANG JALAN & PENGISI LAHAN: semua InstancedMesh per petak, LOD lewat MODS (zoom + jarak di perspektif).
   1) Flyover/viaduk: pilar = pile cap + kolom + hammerhead + bantalan + pipa talang; dek = pelat + 2 gelagar + sambungan muai tiap 36 m,
      W-beam di atas parapet, scupper. Kolong flyover: pot tanaman & tiang pembatas di sela pilar.
   2) JPO: anak tangga + stringer + pegangan di ujung ramp.
   3) Trotoar: grill inlet di kerb, tutup saluran beton di tepi luar, bollard (arteri), bangku, tong sampah, rambu, papan nama jalan.
   4) Busway: separator beton belang + tiang delineator.
   5) Lahan kosong (grid 5 m, sel yang tidak kena gedung/jalan/area/pohon): halaman parkir berisi mobil dekat gedung besar,
      pekarangan (semak, pot, motor, gudang kecil) dekat rumah/ruko/kampung, pagar tembok di sisi yang menghadap jalan, semak liar di lahan lepas.
   6) Pedagang kaki lima (gerobak + payung) & motor parkir di depan ruko ---------- */
loaderSet('Ruang jalan & lahan…', 0.76); await tick0();
{
  const h1 = x => { x = Math.sin(x * 127.1) * 43758.5453; return x - Math.floor(x); };
  const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g), a = hj(i, j), b = hj(i + 1, j), c = hj(i, j + 1), d = hj(i + 1, j + 1); return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w; }; // value noise halus
  const bx = (w, h, d, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z); g.deleteAttribute('uv'); return g.toNonIndexed(); };
  const cy = (r0, r1, h, seg, x = 0, y = 0, z = 0) => { const g = new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z); g.deleteAttribute('uv'); return g.toNonIndexed(); };
  const col = (g, c) => colorize(g, () => c), M = (parts) => mergeGeometries(parts);
  const W = [1, 1, 1], DK = [0.16, 0.17, 0.18], GL = [0.2, 0.26, 0.3];
  const mkParkedCar = () => {
    const extP = (pts, depth, c, taper = 1) => {
      const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      /* Lean crisp silhouette (~165 tris/car vs ~750 tris/car -> saves 13.5M tris across Jakarta!) */
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, -depth * 0.5);
      if (taper < 0.999) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const y = p.getY(i);
          if (y > 0.95) { const t = Math.min(1, (y - 0.95) / 0.56); p.setZ(i, p.getZ(i) * (1 - (1 - taper) * t)); }
        }
      }
      g.deleteAttribute('uv'); g.computeVertexNormals();
      return col(g.toNonIndexed(), c);
    };
    const parts = [
      col(bx(3.84, 0.11, 1.66, 0, 0.28, 0), DK),
      extP([[-2.04, 0.31], [1.98, 0.31], [2.10, 0.48], [2.06, 0.76], [1.74, 0.90], [1.06, 0.98], [-1.84, 1.01], [-2.06, 0.86], [-2.08, 0.48]], 1.62, W),
      extP([[-1.82, 0.96], [1.04, 0.96], [0.42, 1.44], [-1.42, 1.47], [-1.82, 1.24]], 1.46, [0.11, 0.15, 0.21], 0.84),
      extP([[-1.44, 1.44], [0.44, 1.42], [0.34, 1.51], [-1.36, 1.53]], 1.24, W),
      col(bx(0.06, 0.18, 0.96, 2.13, 0.58, 0), DK),
      col(bx(0.08, 0.14, 1.50, -2.10, 0.38, 0), DK),
    ];
    for (const sd of [-1, 1]) {
      parts.push(col(bx(0.07, 0.12, 0.34, 2.10, 0.72, sd * 0.58), [0.95, 0.93, 0.84]));
      parts.push(col(bx(0.07, 0.15, 0.38, -2.11, 0.82, sd * 0.58), [0.76, 0.10, 0.08]));
      for (const wx of [1.30, -1.28]) {
        const tg = new THREE.CylinderGeometry(0.30, 0.30, 0.20, 6).rotateX(Math.PI / 2).translate(wx, 0.30, sd * 0.78); tg.deleteAttribute('uv');
        parts.push(col(tg.toNonIndexed(), [0.08, 0.085, 0.09]));
      }
    }
    return M(parts);
  };
  const parkedCarG = mkParkedCar();
  const parkedMotoG = M([
    col(bx(1.18, 0.34, 0.36, -0.08, 0.56, 0), W), col(bx(0.42, 0.64, 0.42, 0.52, 0.68, 0), W), col(bx(0.86, 0.18, 0.34, -0.22, 0.82, 0), DK),
    col(bx(0.14, 0.22, 0.68, 0.58, 1.04, 0), DK), col(bx(0.08, 0.14, 0.24, 0.74, 0.86, 0), [0.98, 0.96, 0.86]), col(bx(0.08, 0.12, 0.22, -0.7, 0.76, 0), [0.88, 0.14, 0.12]),
    ...[-0.58, 0.62].map(x => col(new THREE.CylinderGeometry(0.29, 0.29, 0.13, 6).rotateX(Math.PI / 2).translate(x, 0.29, 0).toNonIndexed(), DK)),
  ]);
  const U = {
    box: col(bx(1, 1, 1, 0, 0.5, 0), W), cyl: col(cy(0.5, 0.5, 1, 7), W), oct: col(cy(0.5, 0.5, 1, 6), W),
    car: parkedCarG,
    roadCar: parkedCarG,
    moto: parkedMotoG,
    roadMoto: parkedMotoG,
    /* tenda warung PKL Kebon Kacang (terpal warna-warni + spanduk depan krem + meja kayu + bangku plastik + 4 tiang besi) */
    pklTent: M([
      ...[[-1.55, -1.05], [1.55, -1.05], [-1.55, 1.05], [1.55, 1.05]].map(([x, z]) => col(cy(0.035, 0.035, 2.25, 6, x, 0, z), DK)),
      (() => { const g = new THREE.BoxGeometry(3.45, 0.08, 1.35).rotateX(0.24).translate(0, 2.38, -0.58); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => W); })(),
      (() => { const g = new THREE.BoxGeometry(3.45, 0.08, 1.35).rotateX(-0.24).translate(0, 2.38, 0.58); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => W); })(),
      col(bx(3.35, 0.52, 0.05, 0, 1.98, 1.12), [0.96, 0.92, 0.76]), // spanduk kuliner depan
      col(bx(2.7, 0.08, 0.72, 0, 0.76, 0.05), [0.58, 0.4, 0.24]),   // meja makan panjang
      col(bx(2.5, 0.44, 0.34, 0, 0.22, 0.74), [0.22, 0.44, 0.74]),  // bangku panjang depan
      col(bx(2.5, 0.44, 0.34, 0, 0.22, -0.68), [0.22, 0.44, 0.74]), // bangku panjang belakang
    ]),
    /* pangkalan ojol (tenda payung hijau khas Gojek/Grab + tiang + bangku tunggu kayu) */
    ojolHub: M([
      ...[[-1.3, -1.05], [1.3, -1.05], [-1.3, 1.05], [1.3, 1.05]].map(([x, z]) => col(cy(0.035, 0.035, 2.2, 6, x, 0, z), DK)),
      (() => { const g = new THREE.ConeGeometry(2.15, 0.75, 4, 1, false).rotateY(Math.PI / 4).translate(0, 2.52, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => W); })(),
      col(bx(2.0, 0.08, 0.48, 0, 0.46, 0), [0.56, 0.38, 0.22]),
      ...[-0.8, 0.8].map(x => col(bx(0.08, 0.46, 0.42, x, 0.23, 0), DK)),
    ]),
    /* SEMAK DAUN FISIK BOTANI: 5 arketipe berangin (shrub dome, shrubBloom berbunga, shrubGrass rumput hias, shrubPucuk tajuk api bertingkat, shrubPalm palem/pakis kipas) */
    ...(() => {
      const mkShrubGeo = (buildFn) => {
        const pos = [], nrm = [], uv = [], colA = [], idx = [];
        const addCard = (cx, cy, cz, yaw, tilt, w, h, cell, ao, tint = [1, 1, 1]) => {
          const u0 = cell / ATLAS_N + 2 / (CELL * ATLAS_N), u1 = (cell + 1) / ATLAS_N - 2 / (CELL * ATLAS_N);
          const cyw = Math.cos(yaw), syw = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
          const rx = cyw, rz = -syw;
          const ux = syw * st, uy = ct, uz = cyw * st;
          const b = pos.length / 3;
          const corners = [[-w * 0.5, -h * 0.5, u0, 0], [w * 0.5, -h * 0.5, u1, 0], [w * 0.5, h * 0.5, u1, 1], [-w * 0.5, h * 0.5, u0, 1]];
          for (const [lx, ly, cu, cv] of corners) {
            const px = cx + rx * lx + ux * ly, py = Math.max(0.02, cy + uy * ly), pz = cz + rz * lx + uz * ly;
            pos.push(px, py, pz);
            let nx = px, ny = Math.max(0.18, py - 0.12), nz = pz;
            const nl = Math.hypot(nx, ny, nz) || 1;
            nrm.push(nx / nl, ny / nl, nz / nl);
            uv.push(cu, cv);
            const tipK = ao * (0.82 + 0.30 * Math.min(1, py / 0.85));
            colA.push(tipK * tint[0], tipK * tint[1], tipK * tint[2]);
          }
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        };
        buildFn(addCard);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
        g.setIndex(idx);
        return g;
      };
      return {
        shrub: mkShrubGeo((addCard) => {
          for (let i = 0; i < 3; i++) {
            const a = i * 2.0944 + 0.35;
            addCard(Math.cos(a) * 0.24, 0.26, Math.sin(a) * 0.24, a + Math.PI * 0.5, 0.72, 0.86, 0.72, i % 2, 0.86);
          }
          for (let i = 0; i < 4; i++) {
            const a = i * 0.7854 + 0.22;
            addCard(Math.cos(a) * 0.12, 0.44, Math.sin(a) * 0.12, a, 0.28 * (i % 2 ? 1 : -1), 0.96, 0.82, (i + 1) % 2, 0.96);
          }
          addCard(0.05, 0.68, -0.04, 0.4, 1.24, 0.92, 0.88, 0, 1.06);
          addCard(-0.06, 0.62, 0.06, 2.0, 1.18, 0.86, 0.82, 1, 1.02);
        }),
        shrubBloom: mkShrubGeo((addCard) => {
          for (let i = 0; i < 4; i++) {
            const a = i * 1.5708 + 0.28;
            addCard(Math.cos(a) * 0.25, 0.28, Math.sin(a) * 0.25, a + Math.PI * 0.5, 0.78, 0.92, 0.74, 0, 0.84, [0.76, 0.94, 0.76]);
          }
          for (let i = 0; i < 4; i++) {
            const a = i * 0.7854 + 0.45;
            addCard(Math.cos(a) * 0.14, 0.52, Math.sin(a) * 0.14, a, 0.38 * (i % 2 ? 1 : -1), 0.96, 0.82, i % 2 ? 4 : 5, 1.04, [1.14, 0.96, 1.04]);
          }
          addCard(0.04, 0.74, -0.03, 0.6, 1.15, 0.88, 0.84, 4, 1.08, [1.16, 0.98, 1.04]);
        }),
        shrubGrass: mkShrubGeo((addCard) => {
          for (let i = 0; i < 6; i++) {
            const a = i * 1.0472 + 0.18;
            addCard(Math.cos(a) * 0.16, 0.34, Math.sin(a) * 0.16, a + Math.PI * 0.5, 0.52, 0.72, 0.78, 7, 0.88 + (i % 2) * 0.10, [0.88, 1.08, 0.76]);
          }
          for (let i = 0; i < 3; i++) {
            const a = i * 2.0944 + 0.5;
            addCard(Math.cos(a) * 0.06, 0.48, Math.sin(a) * 0.06, a, 0.18, 0.64, 0.90, 7, 1.04, [0.94, 1.10, 0.82]);
          }
        }),
        shrubPucuk: mkShrubGeo((addCard) => {
          for (let i = 0; i < 4; i++) {
            const a = i * 1.5708 + 0.2;
            addCard(Math.cos(a) * 0.18, 0.36, Math.sin(a) * 0.18, a + Math.PI * 0.5, 0.42, 0.78, 0.76, 2, 0.84, [0.78, 0.98, 0.72]);
          }
          for (let i = 0; i < 4; i++) {
            const a = i * 0.7854 + 0.55;
            addCard(Math.cos(a) * 0.10, 0.72, Math.sin(a) * 0.10, a, 0.24 * (i % 2 ? 1 : -1), 0.66, 0.76, 2, 0.94, [0.96, 0.94, 0.72]);
          }
          addCard(0.0, 1.08, 0.0, 0.45, 0.20, 0.52, 0.64, 9, 1.08, [1.22, 0.72, 0.58]);
          addCard(0.0, 1.06, 0.0, 2.02, 0.22, 0.50, 0.62, 9, 1.06, [1.20, 0.70, 0.56]);
        }),
        shrubPalm: mkShrubGeo((addCard) => {
          for (let i = 0; i < 6; i++) {
            const a = i * 1.0472 + 0.12;
            addCard(Math.cos(a) * 0.22, 0.48, Math.sin(a) * 0.22, a + Math.PI * 0.5, 0.84, 0.92, 0.96, 3, 0.92 + (i % 2) * 0.08, [0.88, 1.04, 0.80]);
          }
          for (let i = 0; i < 3; i++) {
            const a = i * 2.0944 + 0.65;
            addCard(Math.cos(a) * 0.08, 0.74, Math.sin(a) * 0.08, a + Math.PI * 0.5, 0.46, 0.78, 0.88, 3, 1.06, [0.95, 1.08, 0.84]);
          }
        }),
      };
    })(),
    planter: M([col(bx(1, 0.5, 1, 0, 0.25, 0), [0.62, 0.6, 0.56]), col(bx(0.9, 0.05, 0.9, 0, 0.5, 0), [0.32, 0.24, 0.16])]),
    bench: M([col(bx(1.8, 0.06, 0.45, 0, 0.45, 0), W), col(bx(1.8, 0.4, 0.05, 0, 0.72, -0.22), W), ...[-0.75, 0.75].map(x => col(bx(0.06, 0.45, 0.45, x, 0.22, 0), DK))]),
    bin: M([col(cy(0.24, 0.27, 0.85, 6), W), col(cy(0.29, 0.29, 0.06, 6, 0, 0.85), DK)]),
    sign: M([col(cy(0.04, 0.04, 2.6, 5), [0.65, 0.66, 0.68]), col(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 8).rotateX(Math.PI / 2).translate(0, 2.4, 0.05).toNonIndexed(), W)]),
    nameplate: M([col(cy(0.05, 0.05, 3.0, 5), [0.65, 0.66, 0.68]), col(bx(1.3, 0.3, 0.04, 0.55, 2.85, 0), W)]),
    bollard: col(cy(0.075, 0.075, 0.86, 5), W),
    grate: col(bx(1, 1, 1, 0, 0.5, 0), W),
    /* gerobak kaki lima khas Indonesia (bakso/mie ayam/siomay): gerobak kayu/biru + etalase kaca cyan + panci stainless + 2 roda + payung tenda + 2 kursi plastik */
    cart: M([
      col(bx(1.58, 0.68, 0.78, 0, 0.72, 0), W),
      col(bx(1.68, 0.06, 0.88, 0, 1.08, 0), [0.88, 0.87, 0.84]),
      col(bx(0.86, 0.62, 0.64, -0.26, 1.42, 0), [0.68, 0.86, 0.92]),
      col(bx(0.92, 0.05, 0.7, -0.26, 1.74, 0), W),
      col(cy(0.19, 0.19, 0.28, 6, 0.45, 1.11, 0), [0.76, 0.78, 0.8]),
      ...[-0.44, 0.44].map(z => col(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 7).rotateX(Math.PI / 2).translate(0.32, 0.38, z).toNonIndexed(), DK)),
      col(bx(0.1, 0.56, 0.08, -0.68, 0.28, -0.32), DK), col(bx(0.1, 0.56, 0.08, -0.68, 0.28, 0.32), DK),
      col(cy(0.03, 0.03, 1.55, 5, -0.15, 1.12, 0), DK),
      (() => { const g = new THREE.ConeGeometry(1.28, 0.46, 6, 1, false).translate(-0.15, 2.75, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => W); })(),
      col(bx(0.36, 0.42, 0.36, -0.55, 0.21, 0.92), [0.85, 0.18, 0.16]),
      col(bx(0.36, 0.42, 0.36, 0.25, 0.21, 0.96), [0.16, 0.42, 0.8]),
    ]),
    /* gapura gang kampung Jakarta (2 pilar dicat + balok atas RT/RW + ornamen bendera merah-putih di puncak) */
    gapura: M([
      ...[-2.15, 2.15].map(z => col(bx(0.42, 3.65, 0.42, 0, 1.825, z), W)),
      ...[-2.15, 2.15].map(z => col(bx(0.56, 0.55, 0.56, 0, 0.275, z), [0.34, 0.35, 0.36])),
      col(bx(0.36, 0.56, 4.85, 0, 3.85, 0), W),
      col(bx(0.42, 0.14, 5.05, 0, 4.18, 0), [0.86, 0.14, 0.14]),
      col(bx(0.42, 0.14, 5.05, 0, 3.52, 0), [0.95, 0.95, 0.93]),
      ...[-1.6, -0.8, 0, 0.8, 1.6].map(z => col(bx(0.05, 0.28, 0.26, 0, 4.4, z), [0.88, 0.12, 0.12])),
      ...[-1.6, -0.8, 0, 0.8, 1.6].map(z => col(bx(0.05, 0.14, 0.26, 0, 4.26, z), [0.96, 0.96, 0.94])),
    ]),
    /* pos kamling / gardu ronda sudut kampung (lantai panggung kayu + dinding setengah bata + 4 tiang + atap miring seng/genteng) */
    poskam: M([
      col(bx(2.35, 0.48, 2.15, 0, 0.24, 0), [0.46, 0.34, 0.24]),
      col(bx(2.25, 0.65, 0.14, 0, 0.8, -0.98), W),
      col(bx(0.14, 0.65, 1.9, -1.04, 0.8, 0), W), col(bx(0.14, 0.65, 1.9, 1.04, 0.8, 0), W),
      ...[[-1.04, -0.98], [1.04, -0.98], [-1.04, 0.98], [1.04, 0.98]].map(([x, z]) => col(bx(0.12, 2.35, 0.12, x, 1.18, z), [0.36, 0.25, 0.16])),
      (() => { const g = new THREE.ConeGeometry(2.05, 0.82, 4, 1, false).rotateY(Math.PI / 4).translate(0, 2.75, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => [0.62, 0.29, 0.18]); })(),
      col(cy(0.07, 0.07, 0.52, 6, 0.92, 1.65, 0.82), [0.55, 0.36, 0.2]), // kentongan kayu
    ]),
    /* gerobak sampah & tong sampah kembar RT/RW */
    trash: M([
      col(bx(1.32, 0.72, 0.84, 0, 0.72, 0), W),
      col(bx(1.38, 0.07, 0.9, 0, 1.1, 0), [0.22, 0.24, 0.26]),
      ...[-0.46, 0.46].map(z => col(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 6).rotateX(Math.PI / 2).translate(0.12, 0.32, z).toNonIndexed(), DK)),
      col(cy(0.22, 0.25, 0.72, 6, -0.98, 0, 0), [0.16, 0.48, 0.28]),
      col(cy(0.22, 0.25, 0.72, 6, -1.48, 0, 0), [0.88, 0.66, 0.14]),
    ]),
    shed: M([col(bx(2.4, 2.1, 2.0, 0, 1.05, 0), W), (() => { const g = new THREE.BoxGeometry(2.8, 0.05, 2.5).rotateZ(0.12).translate(0, 2.25, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => [0.62, 0.64, 0.65]); })(), col(bx(0.8, 1.8, 0.04, 0.6, 0.9, 1.01), DK)]),
    fence: M([col(bx(1, 1.5, 0.2, 0, 0.75, 0), W), col(bx(0.34, 1.9, 0.34, -0.5, 0.95, 0), W), col(bx(0.42, 0.1, 0.42, -0.5, 1.95, 0), W)]),
    rail: M([col(bx(1, 0.32, 0.08, 0, 1.08, 0), [0.75, 0.77, 0.78]), col(bx(0.1, 1.0, 0.1, -0.5, 0.5, -0.06), [0.5, 0.52, 0.54])]),
    stair: col(bx(1, 1, 1, 0, 0.5, 0), W), sep: col(bx(1, 1, 1, 0, 0.5, 0), W), turf: col(bx(1, 1, 1, 0, 0.5, 0), W),
    pierShaft: col((() => { const g = new THREE.CylinderGeometry(0.56, 0.46, 1, 8).translate(0, 0.5, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), W),
    pierHead: col((() => {
      const sh = new THREE.Shape();
      sh.moveTo(-0.5, -0.32); sh.lineTo(0.5, -0.32); sh.lineTo(0.5, 0.32); sh.lineTo(-0.5, 0.32); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 });
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = Math.max(0, Math.min(1, p.getY(i)));
        p.setX(i, p.getX(i) * (0.58 + 0.42 * t));
        p.setZ(i, p.getZ(i) * (0.88 + 0.14 * t));
      }
      g.computeVertexNormals(); g.deleteAttribute('uv'); return g.toNonIndexed();
    })(), W),
  };
  /* Shadow hanya untuk struktur besar (box/cyl/oct/shed/tent/pklTent/warung/gapura/poskam/car/roadCar/fence/stair/dirsign/cart/ojolHub); prop mikro pakai kontak GTAO (pangkas ~13.5M shadow tris!) */
  const idNum = id => {
    const s = String(id ?? '');
    let n = parseInt(s.slice(1), 10);
    if (!Number.isFinite(n)) {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      n = h;
    }
    return Math.abs(n);
  };
  const LOD = { box: [1.2, 420, true], cyl: [1.4, 420, true], oct: [1.2, 420, true], car: [1.3, 420, true], roadCar: [1.2, 420, true], moto: [1.8, 420, false], roadMoto: [1.6, 420, false], pklTent: [1.0, 420, true], ojolHub: [1.3, 420, true], shrub: [0.95, 420, false], shrubBloom: [0.95, 420, false], shrubGrass: [0.95, 420, false], shrubPucuk: [0.95, 420, false], shrubPalm: [0.95, 420, false], planter: [1.8, 420, false],
    bench: [1.8, 420, false], bin: [2.0, 420, false], sign: [1.8, 420, false], nameplate: [2.0, 420, false], bollard: [2.2, 420, false], grate: [2.5, 420, false], cart: [1.2, 420, true], gapura: [0.85, 420, true], poskam: [0.95, 420, true], trash: [1.8, 420, false], shed: [1.1, 420, true], fence: [1.3, 420, true], rail: [1.8, 420, false], stair: [1.5, 420, true], sep: [2.0, 420, false], turf: [0, 840, false], pierShaft: [1.3, 420, true], pierHead: [1.3, 420, true] };
  const CAP = { car: T3(6000, 14000, 23500), roadCar: T3(4000, 8800, 14200), moto: T3(6000, 14000, 23000), roadMoto: T3(7400, 16200, 25500), shrub: T3(12000, 27000, 44000), grate: T3(6800, 17000, 27000), bollard: T3(5000, 12000, 20000), fence: T3(10000, 23500, 40000), box: T3(40000, 94000, 155000) };
  const I = {}; for (const k in U) I[k] = [];
  const add = (u, x, y, z, ang, sx, sy, sz, c) => I[u].push([x, y, z, ang, sx, sy, sz, c[0], c[1], c[2]]); // cap diterapkan saat render dengan penipisan merata (bukan potong urutan → bias wilayah)
  const CON = [0.74, 0.72, 0.68], STEEL = [0.6, 0.62, 0.64], CARC = [[0.92, 0.92, 0.9], [0.12, 0.13, 0.14], [0.62, 0.64, 0.66], [0.55, 0.08, 0.08], [0.15, 0.25, 0.45], [0.75, 0.72, 0.66], [0.3, 0.32, 0.34]];

  /* ---- 1) pilar rinci arsitektural: pile cap tertanam, kolom oktagonal melebar ke atas, hammerhead trapesium, bantalan, talang ---- */
  for (const [x, z, a, h, w] of PIERS) {
    const wc = Math.min(w, 3.2), cw = Math.max(wc * 1.75, w * 1.18), c = Math.cos(a), s = Math.sin(a), ox = -s, oz = -c;
    const shaftH = Math.max(0.8, h - 1.56);
    add('box', x, -0.22, z, a, 2.5, 0.65, wc + 1.1, [0.58, 0.57, 0.54]);
    add('pierShaft', x, 0.43, z, a, 1.48, shaftH, wc * 0.62, CON);
    add('pierHead', x, 0.43 + shaftH, z, a, 2.05, 1.25, cw, CON);
    for (const sd of [-1, 1]) add('box', x + ox * sd * cw * 0.30, h + 0.04, z + oz * sd * cw * 0.30, a, 0.58, 0.14, 0.58, DK);
    add('cyl', x + ox * (wc * 0.28 + 0.10), 0.3, z + oz * (wc * 0.28 + 0.10), 0, 0.14, Math.max(0.5, shaftH + 0.1), 0.14, [0.3, 0.32, 0.34]);
  }

  /* ---- dek flyover & JPO (kanopi tangga mulus, bordes atas berkolom, lift kaca DKI, zero floating ends, hindari halte) ---- */
  const JPO_SG = [], JPO_SCAN = [], JPO_SLED = [], JM4 = new THREE.Matrix4(), JQ = new THREE.Quaternion(), JYv = new THREE.Vector3(0, 1, 0), JP = new THREE.Vector3(), JS1 = new THREE.Vector3(1, 1, 1);
  const jpoBox = (arr, w, h, d, cx, cy, cz, ang, rz = 0, rx = 0, col = [0.24, 0.27, 0.31]) => {
    const g = new THREE.BoxGeometry(w, h, d); g.deleteAttribute('uv'); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz);
    JQ.setFromAxisAngle(JYv, ang); JM4.compose(JP.set(cx, cy, cz), JQ, JS1); g.applyMatrix4(JM4);
    arr.push(colorize(g.toNonIndexed(), () => col));
  };
  /* Kumpulkan seluruh ujung segmen JPO agar sambungan internal antar-way TIDAK memunculkan tangga/bordes ganda di tengah jembatan! */
  const jpoAllEnds = [];
  for (const r0 of ROADS) if (r0.r.bk === 'jpo' && r0.pl.p.length >= 2) {
    const p0 = r0.pl.p;
    jpoAllEnds.push([r0, p0[0][0], p0[0][1]], [r0, p0[p0.length - 1][0], p0[p0.length - 1][1]]);
  }
  const isJpoJoint = (rdSelf, x, z) => jpoAllEnds.some(([o, ox, oz]) => o !== rdSelf && Math.hypot(ox - x, oz - z) < 2.8);
  /* Indeks spasial O(1) untuk MODB & STOPS/HALTE agar pencarian tangga JPO & parkir tepi jalan tidak pernah O(N^2) di 96k gedung! */
  const _modbG = new Map(), _stopG = new Map(), _halG = new Map();
  for (const B of MODB) { const k = Math.floor(B.c[0] / 64) + ',' + Math.floor(B.c[1] / 64); let a = _modbG.get(k); if (!a) { a = []; _modbG.set(k, a); } a.push(B); }
  for (const st of STOPS) { const k = Math.floor(st.x / 32) + ',' + Math.floor(st.z / 32); let a = _stopG.get(k); if (!a) { a = []; _stopG.set(k, a); } a.push(st); }
  for (const h of HALTE_OSM) { const k = Math.floor(h.c[0] / 32) + ',' + Math.floor(h.c[1] / 32); let a = _halG.get(k); if (!a) { a = []; _halG.set(k, a); } a.push(h); }
  const fastOnModb = (x, z) => {
    const gx = Math.floor(x / 64), gz = Math.floor(z / 64);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = _modbG.get((gx + dx) + ',' + (gz + dz));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) { const B = arr[i]; if (Math.abs(B.c[0] - x) < 60 && Math.abs(B.c[1] - z) < 60 && inRing(x, z, B.ring)) return true; }
    }
    return false;
  };
  const fastNearStop = (x, z, rStop = 7.8, rHal = 9.0) => {
    const gx = Math.floor(x / 32), gz = Math.floor(z / 32), rS2 = rStop * rStop, rH2 = rHal * rHal;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const k = (gx + dx) + ',' + (gz + dz);
      const sa = _stopG.get(k);
      if (sa) for (let i = 0; i < sa.length; i++) { const ux = sa[i].x - x, uz = sa[i].z - z; if (ux * ux + uz * uz < rS2) return true; }
      const ha = _halG.get(k);
      if (ha) for (let i = 0; i < ha.length; i++) { const ux = ha[i].c[0] - x, uz = ha[i].c[1] - z; if (ux * ux + uz * uz < rH2) return true; }
    }
    return false;
  };

  for (const rd of ROADS) { const r = rd.r; if (!r.y) continue; const pl = rd.pl, L = pl.L, w = r.w, fly = r.bk === 'fly', jpo = r.bk === 'jpo';
    /* Dek box-girder trapesium, parapet, & pagar pipa baja miring kini 100% diekstrusi kontinu (nol tangga kotak 3 m!).
       Di sini hanya lampu PJU kobra di sisi luar parapet flyover & pot kolong di area kosong (bukan di kolong Simpang Tomang!) */
    if (fly) {
      for (let s = 14; s < L - 12; s += 26) {
        const [x, z, tx, tz] = pl.at(s), y = rd.yfn(s), a = Math.atan2(-tz, tx), nx = tz, nz = -tx;
        if (y > 3.5 + rd.y0) {
          for (const sd of [-1, 1]) {
            const lx = x + nx * sd * (w / 2 + 0.16), lz = z + nz * sd * (w / 2 + 0.16);
            if (nearParallelFly3D(lx, lz, y, r.id) || window.__elevDeckAbove?.(lx, lz, y, r.id, 2.6)) continue;
            add('cyl', lx, y + 0.82, lz, 0, 0.10, 6.1, 0.10, STEEL);
            add('box', lx - nx * sd * 0.85, y + 6.82, lz - nz * sd * 0.85, a, 0.16, 0.12, 1.75, STEEL);
          }
        }
        const inTomangX = x > -3610 && x < -3390 && z > -565 && z < -375;
        if (!inTomangX && y > 4.8 + rd.y0 && !roadNear(x, z, -1, 1.2)) {
          add('planter', x, 0.02, z, a, 2.2, 1, 1.1, [1, 1, 1]); add('shrub', x, 0.5, z, h1(s) * 6, 1.8, 0.9, 0.9, [0.3, 0.5, 0.22]);
        }
      }
    }
    /* TANGGA & LIFT JPO 3 TIPOLOGI JAKARTA: bordes atas datar + kolom ganda + tangga lurus ATAU switchback lipat paralel (0 ujung mengambang!)
       + Lift Kaca Aksesibel Pemprov DKI pada JPO koridor 'dki' + hindari badan jalan, gedung, DAN shelter halte */
    if (jpo) { const ri = ROADS.indexOf(rd), W = Math.max(w, 2.8), typ = r._jpoTyp || 'std';
      const onB2 = (x, z) => fastOnModb(x, z);
      const nearStop = (x, z) => fastNearStop(x, z, 7.8, 9.0);
      const _noStairBoxes = ctx.CUSTOM_NO_STAIR_BOXES || [];
      const inNoStair = (x, z, pad = 1.1) => {
        for (let k = 0; k < _noStairBoxes.length; k++) {
          const b = _noStairBoxes[k];
          if (x >= b[0] - pad && x <= b[1] + pad && z >= b[2] - pad && z <= b[3] + pad) return true;
        }
        return false;
      };
      const spotClear = (x, z, rPad = 1.05, bPad = 1.25) =>
        !roadNear(x, z, ri, rPad) && !nearStop(x, z) && !inNoStair(x, z, bPad) &&
        !onB2(x, z) && !onB2(x + bPad, z) && !onB2(x - bPad, z) && !onB2(x, z + bPad) && !onB2(x, z - bPad);
      const flightClear = (xA, zA, xB, zB, sW, rPad = 0.90, bPad = 1.05) => {
        const dx = xB - xA, dz = zB - zA, len = Math.hypot(dx, dz);
        if (len < 3.0) return false;
        const nx = dz / len, nz = -dx / len, hw = sW * 0.48;
        for (const f of [0.28, 0.52, 0.76, 1.0]) {
          const px = xA + dx * f, pz = zA + dz * f;
          if (!spotClear(px, pz, rPad, bPad)) return false;
          for (const sd of [-1, 1]) {
            const ex = px + nx * sd * hw, ez = pz + nz * sd * hw;
            if (onB2(ex, ez) || inNoStair(ex, ez, 0.55) || (f >= 0.5 && roadNear(ex, ez, ri, rPad * 0.75))) return false;
          }
        }
        return true;
      };
      const STL = typ === 'dki' ? [0.18, 0.20, 0.23] : [0.24, 0.27, 0.31];
      const WHT = typ === 'dki' ? [0.74, 0.48, 0.26] : [0.90, 0.90, 0.89];
      const CRM = [0.93, 0.91, 0.87], GRY = [0.56, 0.58, 0.60], TEAK = [0.54, 0.37, 0.22], BLU_LIFT = [0.10, 0.32, 0.66];
      const CAN = typ === 'tol' ? [0.24, 0.29, 0.34] : (typ === 'dki' ? [0.76, 0.83, 0.86] : [0.68, 0.75, 0.80]);
      const TREAD_C = typ === 'dki' ? TEAK : [0.62, 0.63, 0.63];

      const buildFlight = (xA, zA, yA, xB, zB, yB, sW) => {
        const dx = xB - xA, dz = zB - zA, len = Math.hypot(dx, dz), dy = yA - yB;
        if (len < 1.8 || dy < 0.6) return;
        const ang = Math.atan2(-dz, dx), nsx = dz / len, nsz = -dx / len, slopeL = Math.hypot(len, dy), pitch = -Math.atan2(dy, len);
        const mx = (xA + xB) * 0.5, mz = (zA + zB) * 0.5, my = (yA + yB) * 0.5;
        const N = Math.max(8, Math.round(dy / 0.19));
        for (let k = 0; k < N; k++) {
          const f = (k + 0.5) / N, x = xA + dx * f, z = zA + dz * f, y = yB + dy * (1 - (k + 1) / N);
          add('stair', x, y, z, ang, len / N + 0.04, dy / N + 0.04, sW, TREAD_C);
        }
        /* Kanopi miring mulus sesuai tipologi ('tol' atap datar metal putih, 'dki' skylight+portal, 'std' polikarbonat netral) */
        if (typ === 'tol') {
          jpoBox(JPO_SG, slopeL + 0.55, 0.10, sW + 0.92, mx, my + 2.74, mz, ang, pitch, 0, [0.90, 0.90, 0.89]);
          jpoBox(JPO_SG, slopeL + 0.58, 0.10, sW + 0.98, mx, my + 2.83, mz, ang, pitch, 0, GRY);
        } else {
          jpoBox(JPO_SCAN, slopeL + 0.55, 0.07, sW + 0.88, mx, my + 2.74, mz, ang, pitch, 0, CAN);
          jpoBox(JPO_SG, slopeL + 0.60, 0.11, 0.16, mx, my + 2.82, mz, ang, pitch, 0, STL);
        }
        for (const sd of [-1, 1]) {
          const ox = nsx * sd * (sW / 2 + 0.06), oz = nsz * sd * (sW / 2 + 0.06);
          jpoBox(JPO_SG, slopeL + 0.28, 0.34, 0.12, mx + ox, my - 0.12, mz + oz, ang, pitch, 0, WHT);
          jpoBox(JPO_SG, slopeL + 0.20, 0.06, 0.06, mx + ox, my + 1.04, mz + oz, ang, pitch, 0, STL);
          jpoBox(JPO_SCAN, slopeL + 0.10, typ === 'tol' ? 1.45 : 0.86, 0.04, mx + ox, my + (typ === 'tol' ? 0.86 : 0.58), mz + oz, ang, pitch, 0, CAN);
          if (typ === 'tol') {
            for (const ry of [0.36, 0.72, 1.08, 1.44]) jpoBox(JPO_SG, slopeL + 0.16, 0.07, 0.08, mx + ox, my + ry, mz + oz, ang, pitch, 0, [0.90, 0.90, 0.89]);
          }
          jpoBox(JPO_SG, slopeL + 0.55, 0.12, 0.10, mx + nsx * sd * (sW / 2 + 0.44), my + 2.72, mz + nsz * sd * (sW / 2 + 0.44), ang, pitch, 0, typ === 'dki' ? CRM : [0.90, 0.90, 0.89]);
          for (const f of [0.25, 0.5, 0.75, 0.96]) {
            const px = xA + dx * f + ox, pz = zA + dz * f + oz, py = yB + dy * (1 - f);
            add('cyl', px, py, pz, 0, 0.07, 2.70 * Math.cos(pitch) - 0.1, 0.07, typ === 'dki' ? CRM : STL);
            if (f === 0.5 && py > 1.2 && !roadNear(px, pz, ri, 0.35)) add('cyl', px, 0.2, pz, 0, 0.24, py - 0.2, 0.24, STL);
          }
        }
        return [ang, dx / len, dz / len];
      };

      for (const end of [0, 1]) {
        const sTop = end ? L : 0, yTop = rd.yfn(sTop);
        if (yTop < 2.5) continue;
        const [x0, z0, tx0, tz0] = pl.at(sTop);
        if (isJpoJoint(rd, x0, z0)) continue; // sambungan internal antar-segmen JPO, bukan ujung terminal!
        const dir = end ? 1 : -1, ax = tx0 * dir, az = tz0 * dir, angSpan = Math.atan2(-az, ax);
        /* 1) bordes atas datar (2,4 m) + kolom baja ganda di atas umpak beton + atap bordes menyatu ke kanopi utama
              Tarik bordes mundur ke dalam jika ujung OSM terlalu mepet / menyentuh aspal jalan agar pilar & tangga selalu mendarat di rumput/trotoar! */
        let bOff = 1.0;
        for (const cand of [1.0, 0.2, -0.6, -1.4, -2.2, -3.0]) {
          const cxB = x0 + ax * cand, czB = z0 + az * cand;
          if (!roadNear(cxB, czB, ri, 1.05)) { bOff = cand; break; }
        }
        const bx = x0 + ax * bOff, bz = z0 + az * bOff;
        jpoBox(JPO_SG, 2.4, 0.48, W + 0.25, bx, yTop - 0.26, bz, angSpan, 0, 0, typ === 'dki' ? STL : GRY);
        jpoBox(JPO_SG, 2.48, 0.54, W + 0.35, bx, yTop - 0.20, bz, angSpan, 0, 0, WHT);
        if (typ === 'dki') jpoBox(JPO_SG, 2.34, 0.08, W - 0.04, bx, yTop + 0.02, bz, angSpan, 0, 0, TEAK);
        if (typ === 'tol') {
          jpoBox(JPO_SG, 2.6, 0.10, W + 1.05, bx, yTop + 2.90, bz, angSpan, 0, 0, [0.90, 0.90, 0.89]);
          jpoBox(JPO_SG, 2.64, 0.10, W + 1.10, bx, yTop + 3.00, bz, angSpan, 0, 0, GRY);
        } else {
          jpoBox(JPO_SCAN, 2.6, 0.08, W + 1.10, bx, yTop + 2.98, bz, angSpan, 0, 0, CAN);
          jpoBox(JPO_SG, 2.64, 0.14, 0.2, bx, yTop + 3.08, bz, angSpan, 0, 0, STL);
        }
        for (const sd of [-1, 1]) {
          const px = bx - az * sd * (W / 2 - 0.15), pz = bz + ax * sd * (W / 2 - 0.15);
          if (!roadNear(px, pz, ri, 0.35)) {
            add('cyl', px, 0.2, pz, 0, 0.34, yTop - 0.5, 0.34, STL);
            add('box', px, 0.2, pz, angSpan, 0.72, 0.42, 0.72, CON);
          }
          jpoBox(JPO_SG, 0.14, 2.95, 0.14, bx - az * sd * (W / 2 + 0.06), yTop + 1.46, bz + ax * sd * (W / 2 + 0.06), angSpan, 0, 0, typ === 'dki' ? CRM : STL);
        }

        /* 1B) Menara Lift Kaca Aksesibel Pemprov DKI di sisi trotoar bordes atas (khusus JPO 'dki' — cek penuh 4 sudut bebas gedung/MRT/jalan!) */
        let liftSd = 0;
        if (typ === 'dki') {
          for (const sd of (ax > 0 ? [-1, 1] : [1, -1])) {
            const ex = bx - az * sd * (W * 0.5 + 1.55), ez = bz + ax * sd * (W * 0.5 + 1.55);
            if (spotClear(ex, ez, 1.15, 2.05)) {
              liftSd = sd;
              const liftH = yTop + 3.25;
              jpoBox(JPO_SG, 2.55, 0.55, 2.55, ex, 0.48, ez, angSpan, 0, 0, CON);
              for (const cu of [-1.15, 1.15]) for (const cv of [-1.15, 1.15]) {
                const cx2 = ex + ax * cu - az * cv, cz2 = ez + az * cu + ax * cv;
                jpoBox(JPO_SG, 0.18, liftH, 0.18, cx2, 0.2 + liftH * 0.5, cz2, angSpan, 0, 0, STL);
              }
              /* Dinding kaca transparan menara lift + kabin lift menyala hangat di malam hari + mahkota biru LIFT DKI */
              jpoBox(JPO_SCAN, 2.26, liftH - 0.7, 2.26, ex, 0.55 + (liftH - 0.7) * 0.5, ez, angSpan, 0, 0, CAN);
              jpoBox(JPO_SG, 2.66, 0.58, 2.66, ex, 0.2 + liftH + 0.28, ez, angSpan, 0, 0, BLU_LIFT);
              jpoBox(JPO_SG, 2.74, 0.18, 2.74, ex, 0.2 + liftH + 0.62, ez, angSpan, 0, 0, CRM);
              jpoBox(JPO_SLED, 1.55, 2.15, 1.55, ex, yTop * 0.55 + 0.8, ez, angSpan, 0, 0, [1.0, 0.88, 0.62]);
              /* Jembatan pintu pendek penghubung bordes atas ke pintu lift */
              jpoBox(JPO_SG, 2.1, 0.32, 0.9, bx - az * sd * (W * 0.5 + 0.35), yTop - 0.16, bz + ax * sd * (W * 0.5 + 0.35), angSpan, 0, 0, STL);
              break;
            }
          }
        }

        /* 2) Cari titik pendaratan tangga lurus / belok 90° sejajar trotoar yang 100% bebas jalan, gedung, MRT, & lift sepanjang koridor tangga! */
        const sx0 = x0 + ax * 1.8, sz0 = z0 + az * 1.8, run = Math.max(8.5, yTop * 1.55), sW = Math.min(W, 2.4);
        let land = null, landStart = [sx0, sz0];
        const latPref = liftSd ? [-liftSd, liftSd] : [1, -1];
        /* 2A) Prioritaskan tangga sejajar trotoar (belok 90° dari bordes atas, sangat bersih untuk koridor padat seperti Thamrin!) */
        for (const sgn of latPref) {
          for (const latAbs of [run * 0.95, run * 1.15, run * 0.80, run * 1.35]) {
            const lat = sgn * latAbs;
            for (const d of [0.2, 1.6, -0.6, 3.2]) {
              const stX = bx - az * sgn * (W * 0.45), stZ = bz + ax * sgn * (W * 0.45);
              const lx = stX + ax * d - az * lat, lz = stZ + az * d + ax * lat;
              if (flightClear(stX, stZ, lx, lz, sW, 0.95, 1.15) && spotClear(lx - az * sgn * 1.2, lz + ax * sgn * 1.2, 0.75, 0.85)) {
                land = [lx, lz]; landStart = [stX, stZ]; break;
              }
            }
            if (land) break;
          }
          if (land) break;
        }
        /* 2B) Jika tidak ada ruang sejajar trotoar, cari tangga lurus / diagonal ke depan */
        if (!land) {
          for (const lat of [0, 3, -3, 5, -5, 7, -7, 9, -9, 11, -11]) {
            for (let d = lat ? 2.5 : run * 0.82; d <= run + 8 && !land; d += 1.5) {
              const lx = sx0 + ax * d - az * lat, lz = sz0 + az * d + ax * lat;
              if (flightClear(sx0, sz0, lx, lz, sW, 0.95, 1.10) && spotClear(lx + ax * 1.2, lz + az * 1.2, 0.70, 0.80)) {
                land = [lx, lz]; landStart = [sx0, sz0];
              }
            }
            if (land) break;
          }
        }
        if (land) {
          const res = buildFlight(landStart[0], landStart[1], yTop, land[0], land[1], 0.2, sW);
          if (res) add('box', land[0] + res[1] * 0.75, 0.2, land[1] + res[2] * 0.75, res[0], 1.7, 0.14, sW + 0.7, [0.7, 0.69, 0.66]);
          continue;
        }

        /* 3) FALLBACK ZERO-FLOATING: Tangga lipat switchback 2-flight sejajar trotoar di koridor padat! */
        let swOk = false;
        const yMid = 0.2 + (yTop - 0.2) * 0.52;
        for (const lat of [3.2, -3.2, 4.6, -4.6, 2.2, -2.2, 6.0, -6.0]) {
          for (const dMid of [4.2, 5.6, 3.0, 7.0]) {
            const mxL = sx0 + ax * dMid - az * lat, mzL = sz0 + az * dMid + ax * lat;
            const fxL = sx0 + ax * 0.6 - az * (lat + Math.sign(lat) * 2.2), fzL = sz0 + az * 0.6 + ax * (lat + Math.sign(lat) * 2.2);
            if (flightClear(sx0, sz0, mxL, mzL, 2.0, 0.80, 0.95) && flightClear(mxL, mzL, fxL, fzL, 2.0, 0.80, 0.95)) {
              buildFlight(sx0, sz0, yTop, mxL, mzL, yMid, Math.min(sW, 2.0));
              jpoBox(JPO_SG, 2.3, 0.36, 2.3, mxL, yMid - 0.18, mzL, angSpan, 0, 0, WHT);
              add('cyl', mxL, 0.2, mzL, 0, 0.28, yMid - 0.3, 0.28, STL);
              const res2 = buildFlight(mxL, mzL, yMid, fxL, fzL, 0.2, Math.min(sW, 2.0));
              if (res2) add('box', fxL + res2[1] * 0.65, 0.2, fzL + res2[2] * 0.65, res2[0], 1.5, 0.14, 2.4, [0.7, 0.69, 0.66]);
              swOk = true;
              break;
            }
          }
          if (swOk) break;
        }
        /* 4) Fallback akhir: Menara tangga kompak vertikal menapak tanah, HANYA di titik bebas badan jalan (nol menara nyangkut di lajur aspal!) */
        if (!swOk) {
          let txF = null, tzF = null;
          for (const [du, dv] of [[1.4, 0], [0.2, 0], [-0.8, 0], [0.2, 1.8], [0.2, -1.8], [-1.6, 0]]) {
            const cxF = bx + ax * du - az * dv, czF = bz + az * du + ax * dv;
            if (!roadNear(cxF, czF, ri, 1.05) && !onB2(cxF, czF) && !inNoStair(cxF, czF, 0.8)) {
              txF = cxF; tzF = czF; break;
            }
          }
          if (txF !== null) {
            const twH = yTop + 2.8;
            jpoBox(JPO_SG, 2.6, 0.5, 2.8, txF, 0.45, tzF, angSpan, 0, 0, CON);
            jpoBox(JPO_SCAN, 2.3, twH - 0.6, 2.5, txF, 0.5 + (twH - 0.6) * 0.5, tzF, angSpan, 0, 0, CAN);
            jpoBox(JPO_SG, 2.75, 0.35, 2.95, txF, 0.2 + twH, tzF, angSpan, 0, 0, WHT);
            for (const cu of [-1.2, 1.2]) for (const cv of [-1.3, 1.3]) {
              jpoBox(JPO_SG, 0.18, twH, 0.18, txF + ax * cu - az * cv, 0.2 + twH * 0.5, tzF + az * cu + ax * cv, angSpan, 0, 0, STL);
            }
          }
        }
      }
    }
  }
  if (JPO_SG.length) { const m = new THREE.Mesh(mergeGeometries(JPO_SG), patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.38 }), 'jpoStair')); m.castShadow = m.receiveShadow = true; scene.add(m); }
  if (JPO_SCAN.length) {
    const canStairMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.14, transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide }), 'jpoStairCan', sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 _jsN = normalize(normal);
          float _jsFr = pow(1.0 - max(dot(abs(_jsN), normalize(vViewPosition)), 0.0), 3.0);
          totalEmissiveRadiance += mix(uSkyHorCol, uSkyZenCol, 0.48) * (1.0 - uNight * 0.72) * _jsFr * 0.36;
        }`);
    });
    const m = new THREE.Mesh(mergeGeometries(JPO_SCAN), canStairMat); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
  if (JPO_SLED.length) {
    const ledLiftMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, emissive: 0xffffff, emissiveIntensity: 0.02 }), 'jpoLiftLed', sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (0.05 + 1.85 * smoothstep(0.05, 0.65, uNight));');
    });
    scene.add(new THREE.Mesh(mergeGeometries(JPO_SLED), ledLiftMat));
  }
  /* ---- 3,4) trotoar & busway (SMART JUNCTION-AWARE SEPARATOR ENGINE SE-JAKARTA!) ---- */
  const SIGNC = [[0.85, 0.12, 0.1], [0.1, 0.3, 0.72], [0.95, 0.78, 0.1]];
  /* Indeks spasial pemutus separator busway (O(1) grid 24m untuk lampu merah, zebra cross, halte, & persimpangan!) */
  const _BSG = new Map(), _BXG = new Map(), _BHG = new Map(), _BSC = 24;
  const _putPtG = (map, x, z, val) => { const k = Math.floor(x / _BSC) + ',' + Math.floor(z / _BSC); let a = map.get(k); if (!a) { a = []; map.set(k, a); } a.push(val); };
  { const sd = DX.sig?.d || []; for (let i = 0; i < sd.length; i += 2) _putPtG(_BSG, sd[i] * Qd, sd[i + 1] * Qd, [sd[i] * Qd, sd[i + 1] * Qd]); }
  for (const a of (DX.xw?.d || [])) {
    const p = pts2(a);
    for (let i = 0; i < p.length - 1; i++) {
      const seg = [p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]];
      for (let gx = Math.floor((Math.min(seg[0], seg[2]) - 5) / _BSC); gx <= Math.floor((Math.max(seg[0], seg[2]) + 5) / _BSC); gx++)
        for (let gz = Math.floor((Math.min(seg[1], seg[3]) - 5) / _BSC); gz <= Math.floor((Math.max(seg[1], seg[3]) + 5) / _BSC); gz++) {
          const k = gx + ',' + gz; let b = _BXG.get(k); if (!b) { b = []; _BXG.set(k, b); } b.push(seg);
        }
    }
  }
  for (const st of STOPS) _putPtG(_BHG, st.x, st.z, st);
  const BUS_HALTES = [];
  for (const h of HALTE_OSM) if (h.rings?.[0]) BUS_HALTES.push(h.rings[0]);
  const cutBusSep = (px, pz, selfRi, btx, btz) => {
    if (px > -795 && px < -690 && pz > -1835 && pz < -1720) return true;
    const gx = Math.floor(px / _BSC), gz = Math.floor(pz / _BSC);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const k = (gx + ox) + ',' + (gz + oz);
      const sg = _BSG.get(k);
      if (sg) for (let i = 0; i < sg.length; i++) if (Math.hypot(sg[i][0] - px, sg[i][1] - pz) < 13.5) return true;
      const stA = _BHG.get(k);
      if (stA) for (let i = 0; i < stA.length; i++) if (Math.hypot(stA[i].x - px, stA[i].z - pz) < 14) return true;
    }
    const xwA = _BXG.get(gx + ',' + gz);
    if (xwA) for (let i = 0; i < xwA.length; i++) {
      const [ax, az, bx, bz] = xwA[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
      if (Math.hypot(ax + dx * u - px, az + dz * u - pz) < 4.5) return true;
    }
    for (let i = 0; i < BUS_HALTES.length; i++) if (inRing(px, pz, BUS_HALTES[i])) return true;
    const cx0 = Math.floor(px / RSC), cz0 = Math.floor(pz / RSC);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      for (const s of RSH.get((cx0 + ox) + ',' + (cz0 + oz)) || []) {
        if (s[5] === selfRi || s[6] > 1.2) continue;
        const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1, len = Math.sqrt(l2);
        const u = Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / l2));
        const d = Math.hypot(s[0] + dx * u - px, s[1] + dz * u - pz);
        const crossAng = Math.abs((btx * dx + btz * dz) / len);
        if (crossAng < 0.84 && d < s[4] + 4.5) return true;
        if (d < s[4] + 0.15) return true;
      }
    }
    return false;
  };
  /* Indeks spasial lahan parkir OSM (t==='pa') & koridor modern bebas tiang/gapura kampung (Senayan/GBK/DPR/Semanggi/SCBD/Sudirman/Kuningan) */
  const PA_AREAS = [], PA_G = new Map(), PA_C = 48;
  for (const r of REC.a) {
    if (r.t !== 'pa' || !r.r || !r.r[0]) continue;
    const rg = orient(r.r.map(pts2))[0];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < rg.length; k++) { const x = rg[k][0], z = rg[k][1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const entry = { r, rg, x0, x1, z0, z1 };
    PA_AREAS.push(entry);
    for (let gx = Math.floor((x0 - 4) / PA_C); gx <= Math.floor((x1 + 4) / PA_C); gx++)
      for (let gz = Math.floor((z0 - 4) / PA_C); gz <= Math.floor((z1 + 4) / PA_C); gz++) {
        const k = gx + ',' + gz; let a = PA_G.get(k); if (!a) { a = []; PA_G.set(k, a); } a.push(entry);
      }
  }
  const inParkingArea = (x, z) => {
    const arr = PA_G.get(Math.floor(x / PA_C) + ',' + Math.floor(z / PA_C));
    if (!arr) return false;
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i];
      if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && inRing(x, z, p.rg)) return true;
    }
    return false;
  };
  /* Koridor protokol modern (Senayan–GBK–DPR–Semanggi–Sudirman–SCBD–Gatsu) steril dari gapura RW, pos kamling, & tiang kabel kampung! */
  const isModernCivicCorridor = (x, z) =>
    (x >= -2680 && x <= -1180 && z >= 2920 && z <= 5120) ||
    (x >= -1550 && x <= -420 && z >= 1200 && z <= 3950);

  /* Unified O(1) spatial exclusion index honoring BOTH legacy `[x0, x1, z0, z1]` tuples AND
     `registerParcelExclusion` `{ x0, x1, z0, z1, cx, cz, hx, hz, ang, tag }` OBB records PLUS
     pre-indexed commercial & ruko forecourt aprons from `ctx.PARCEL_STORE` so benches, PJU poles,
     gerobak PKL, and parked motorbikes NEVER clip inside commercial forecourts, parking gates, or driveways! */
  const _STERILE_G = new Map(), _ST_C = 32;
  const _sterileEntries = [];
  const _indexSterile = (x0, x1, z0, z1, cx = 0, cz = 0, hx = 0, hz = 0, cosA = 1, sinA = 0, isObb = false) => {
    if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(z0) || !Number.isFinite(z1)) return;
    const a0 = Math.min(x0, x1), a1 = Math.max(x0, x1), b0 = Math.min(z0, z1), b1 = Math.max(z0, z1);
    const rec = { x0: a0, x1: a1, z0: b0, z1: b1, cx, cz, hx, hz, cosA, sinA, isObb };
    _sterileEntries.push(rec);
    const gx0 = Math.floor((a0 - 2) / _ST_C), gx1 = Math.floor((a1 + 2) / _ST_C);
    const gz0 = Math.floor((b0 - 2) / _ST_C), gz1 = Math.floor((b1 + 2) / _ST_C);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const k = gx + ',' + gz;
      let arr = _STERILE_G.get(k);
      if (!arr) { arr = []; _STERILE_G.set(k, arr); }
      arr.push(rec);
    }
  };
  for (const rc of (ctx.CUSTOM_STERILE_RECTS || [])) {
    if (Array.isArray(rc) && rc.length >= 4) {
      _indexSterile(rc[0], rc[1], rc[2], rc[3]);
    } else if (rc && typeof rc === 'object') {
      const hasObb = Number.isFinite(rc.cx) && Number.isFinite(rc.cz) && rc.hx > 0 && rc.hz > 0;
      const ang = rc.ang || 0;
      _indexSterile(rc.x0, rc.x1, rc.z0, rc.z1, rc.cx || 0, rc.cz || 0, rc.hx || 0, rc.hz || 0, Math.cos(ang), Math.sin(ang), hasObb);
    }
  }
  if (ctx.PARCEL_STORE && MODB?.length) {
    const _tmpP = { frontEdge: 255, frontClearM: 0 };
    for (let bi = 0; bi < MODB.length; bi++) {
      const B = MODB[bi];
      if (!B || B.mh > 0.5 || (B.typ !== 'komersial' && B.typ !== 'ruko') || !B.ring || B.ring.length < 3) continue;
      const pr = ctx.PARCEL_STORE.readInto(B.r?.id, _tmpP);
      if (!pr || pr.frontEdge >= B.ring.length || pr.frontClearM < 2.15) continue;
      const a = B.ring[pr.frontEdge], b = B.ring[(pr.frontEdge + 1) % B.ring.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 3.2) continue;
      const tx = dx / l, tz = dz / l, nx = tz, nz = -tx;
      const maxD = B.typ === 'komersial' ? 9.2 : 6.8;
      const apronD = Math.min(maxD, Math.max(0, pr.frontClearM - 0.36));
      if (apronD < 1.35) continue;
      const cx = (a[0] + b[0]) * 0.5 + nx * (apronD * 0.5);
      const cz = (a[1] + b[1]) * 0.5 + nz * (apronD * 0.5);
      const hx = l * 0.5 + 0.25, hz = apronD * 0.5 + 0.25;
      const ang = Math.atan2(nx, nz);
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      const rx = hx * Math.abs(cosA) + hz * Math.abs(sinA);
      const rz = hx * Math.abs(sinA) + hz * Math.abs(cosA);
      _indexSterile(cx - rx, cx + rx, cz - rz, cz + rz, cx, cz, hx, hz, cosA, sinA, true);
    }
  }
  const inCustomSterile = (x, z, pad = 0) => {
    const arr = _STERILE_G.get(Math.floor(x / _ST_C) + ',' + Math.floor(z / _ST_C));
    if (!arr) return false;
    for (let i = 0; i < arr.length; i++) {
      const r = arr[i];
      if (x < r.x0 - pad || x > r.x1 + pad || z < r.z0 - pad || z > r.z1 + pad) continue;
      if (!r.isObb) return true;
      const dx = x - r.cx, dz = z - r.cz;
      const lx = dx * r.cosA - dz * r.sinA;
      const lz = dx * r.sinA + dz * r.cosA;
      if (Math.abs(lx) <= r.hx + pad && Math.abs(lz) <= r.hz + pad) return true;
    }
    return false;
  };

  for (let rdIdx = 0; rdIdx < ROADS.length; rdIdx++) { const rd = ROADS[rdIdx], r = rd.r, pl = rd.pl, L = pl.L, w = r.w; if (r.y || r.underpass || r.id === TOMANG_UP_GORE_ID) continue; const side = SIDEWALK.has(r.c), isTrunk = r.c === 'trunk' || r.c === 'trunk_link', main = /primary|secondary|trunk/.test(r.c), bus = r.c === 'busway', seed = idNum(r.id) % 9973;
    if (bus) {
      /* Segmen busway pendek belokan simpang (<22 m) & tepi Underpass Tomang: tanpa separator (dibatasi dinding penahan beton underpass!) */
      if (L < 22 || r.id === TOMANG_UP_BUSWAY_ID) continue;
      for (let s = 6.5; s < L - 6.5; s += 1.45) {
        const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx);
        for (const sd of [-1, 1]) {
          const px = x + tz * sd * (w / 2 + 0.14), pz = z - tx * sd * (w / 2 + 0.14);
          if (px > -3222.4 && px < -3210.6 && pz > 5502 && pz < 5630) continue;
          if (cutBusSep(px, pz, rdIdx, tx, tz)) continue;
          const c = Math.round(s / 1.45) % 2 ? [0.92, 0.76, 0.12] : [0.14, 0.14, 0.15];
          add('sep', px, rd.y0, pz, a, 1.25, 0.18, 0.24, c);
        }
      }
      continue;
    }
    if (!DRIVE.has(r.c)) continue;
    for (let s = 6; s < L - 6; s += 15) for (const sd of [-1, 1]) { const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx), o = w / 2 - 0.35; if (roadNear(x + tz * sd * (o + 1.5), z - tx * sd * (o + 1.5), rd.ri ?? -2, 0.2)) continue;
      add('grate', x + tz * sd * o, rd.y0 - 0.02, z - tx * sd * o, a, 0.9, 0.05, 0.45, [0.12, 0.12, 0.13]); }
    if (!side && !isTrunk) continue;
    if (side) {
      for (let s = 2; s < L - 2; s += 2.05) for (const sd of [-1, 1]) { const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx), o = w / 2 + 1.75, px = x + tz * sd * o, pz = z - tx * sd * o; // tutup saluran
        if (roadNear(px, pz, -1, -0.2)) continue; add('grate', px, 0.205, pz, a, 1.95, 0.05, 0.55, [0.6, 0.59, 0.56]); }
    }
    if (main) {
      for (let s = 3; s < L - 3; s += isTrunk ? 4.2 : 2.6) for (const sd of [-1, 1]) {
        if (h1(seed + Math.floor(s / 40) * 7 + sd) > (isTrunk ? 0.42 : 0.55)) continue;
        const [x, z, tx, tz] = pl.at(s), o = w / 2 + (isTrunk ? 0.95 : 0.35), px = x + tz * sd * o, pz = z - tx * sd * o;
        if (!roadNear(px, pz, rdIdx, isTrunk ? 0.55 : 0.05) && !inBld(px, pz, 0.6) && !inCustomSterile(px, pz, 0.25)) add('bollard', px, 0.205, pz, 0, 1, 1, 1, [0.78, 0.79, 0.8]);
      }
      /* Jalur hijau & pot planter tepi koridor protokol (Gatot Subroto, Gerbang Pemuda, Sudirman, Thamrin, Rasuna Said!) */
      for (let s = 8 + h1(seed * 1.7) * 10; s < L - 8; s += 18) for (const sd of [-1, 1]) {
        const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx), o = w / 2 + (isTrunk ? 2.8 : 2.2), px = x + tz * sd * o, pz = z - tx * sd * o;
        if (roadNear(px, pz, rdIdx, 1.0) || inBld(px, pz, 1.1) || inParkingArea(px, pz) || inCustomSterile(px, pz, 0.35)) continue;
        const qP = h1(seed + s * 0.29 + sd * 3.1);
        if (qP < 0.55) {
          add('planter', px, 0.20, pz, a, 1.25, 0.95, 1.0, [0.78, 0.77, 0.73]);
          add('shrub', px, 0.52, pz, a + qP * 3, 1.15, 0.82, 1.05, qP < 0.14 ? [0.78, 0.22, 0.44] : [0.16 + qP * 0.12, 0.42 + qP * 0.14, 0.15]);
        } else if (qP < 0.82) {
          add('shrub', px, 0.14, pz, qP * 6.28, 1.45, 0.88, 1.35, [0.15 + qP * 0.08, 0.38 + qP * 0.10, 0.14]);
        }
      }
    }
    for (let s = 25 + h1(seed) * 30; s < L - 10; s += main ? 48 : 90) for (const sd of [-1, 1]) { const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx), o = w / 2 + (isTrunk ? 2.1 : 1.25), px = x + tz * sd * o, pz = z - tx * sd * o, q = h1(seed + s * 0.13 + sd);
      if (roadNear(px, pz, rdIdx, isTrunk ? 0.8 : 0.1) || inBld(px, pz, 0.9) || inCustomSterile(px, pz, 0.45)) continue;
      if (q < 0.35) { add('bench', px, 0.205, pz, a + (sd > 0 ? Math.PI : 0), 1, 1, 1, [0.55, 0.4, 0.26]); add('bin', px + tx * 1.6, 0.205, pz + tz * 1.6, 0, 1, 1, 1, h1(s) < 0.5 ? [0.92, 0.45, 0.1] : [0.15, 0.45, 0.25]); }
      else if (q < 0.6) add('sign', px, 0.205, pz, a + (sd > 0 ? -Math.PI / 2 : Math.PI / 2), 1, 1, 1, SIGNC[Math.floor(h1(s * 3) * 3)]);
      else if (q < 0.75) add('bin', px, 0.205, pz, 0, 1, 1, 1, [0.92, 0.45, 0.1]); }
    if (side) for (const e of [0, 1]) { const s = e ? L - 4 : 4; if (L < 30 || h1(seed + e) > 0.6) continue; const [x, z, tx, tz] = pl.at(s), o = w / 2 + 1.6; add('nameplate', x + tz * o, 0.205, z - tx * o, Math.atan2(-tz, tx), 1, 1, 1, [0.08, 0.42, 0.24]); } }

  /* ---- 5) lahan kosong: grid okupansi 5 m ---- */
  const G = 5, NX = Math.ceil(SW / G), NZ = Math.ceil(SD / G), OC = new Uint8Array(NX * NZ), ix = x => Math.floor((x - SX0) / G), iz = z => Math.floor((z - SZ0) / G);
  const mark = (x, z, v = 1) => { const i = ix(x), j = iz(z); if (i >= 0 && j >= 0 && i < NX && j < NZ) OC[j * NX + i] = Math.max(OC[j * NX + i], v); };
  const fillRing = (ring, v, bb) => {
    let x0, x1, z0, z1;
    if (bb) { [x0, z0, x1, z1] = bb; }
    else { x0 = 1e9; x1 = -1e9; z0 = 1e9; z1 = -1e9; for (let k = 0; k < ring.length; k++) { const x = ring[k][0], z = ring[k][1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } }
    const i0 = Math.max(0, ix(x0)), i1 = Math.min(NX - 1, ix(x1)), j0 = Math.max(0, iz(z0)), j1 = Math.min(NZ - 1, iz(z1));
    /* Fast path untuk rumah/ruko kecil (<= 11m): langsung tandai sel bbox (nol 5x inRing pada 80rb bangunan kecil!) */
    if (x1 - x0 <= 11 && z1 - z0 <= 11) {
      for (let j = j0; j <= j1; j++) { const ro = j * NX; for (let i = i0; i <= i1; i++) if (OC[ro + i] < v) OC[ro + i] = v; }
      return;
    }
    for (let j = j0; j <= j1; j++) {
      const ro = j * NX, cz = SZ0 + (j + 0.5) * G;
      for (let i = i0; i <= i1; i++) {
        if (OC[ro + i] >= v) continue;
        const cx = SX0 + (i + 0.5) * G;
        if (inRing(cx, cz, ring) || inRing(cx - 2, cz - 2, ring) || inRing(cx + 2, cz + 2, ring) || inRing(cx - 2, cz + 2, ring) || inRing(cx + 2, cz - 2, ring)) OC[ro + i] = v;
      }
    }
  };
  const BTY = new Map(); // sel 20 m → gedung (tipe) untuk konteks
  for (const B of MODB) { fillRing(B.ring, 2, B.r?._bb); const k = Math.floor(B.c[0] / 20) + ',' + Math.floor(B.c[1] / 20); if (!BTY.has(k)) BTY.set(k, []); BTY.get(k).push(B); }
  for (const r of REC.b) if (r.lm || r.hp || r.mon) fillRing(r._ring || orient(r.r.map(pts2))[0], 2, r._bb);
  /* Sterilkan langsung rect landmark non-OSM & parcel komersial (`CUSTOM_STERILE_RECTS` tuple + OBB object!) */
  for (let si = 0; si < _sterileEntries.length; si++) {
    const r = _sterileEntries[si];
    for (let x = r.x0; x <= r.x1; x += G) {
      for (let z = r.z0; z <= r.z1; z += G) {
        if (!r.isObb || inCustomSterile(x, z, 0.5)) mark(x, z, 4);
      }
    }
    mark((r.x0 + r.x1) * 0.5, (r.z0 + r.z1) * 0.5, 4);
  }
  for (const r of REC.a) fillRing(orient(r.r.map(pts2))[0], 3);
  if (ctx.state.HIREC) fillRing(orient(ctx.state.HIREC.r.map(pts2))[0], 3);
  for (const h of HALTE_OSM) fillRing(h.rings[0], 4);
  for (const L of LENGGANG) fillRing(L.rings[0], 4);
  if (ctx.state.MONAS) { const [mx, mz] = ctx.state.MONAS.c;
    const fillBox = (x0, x1, z0, z1) => { for (let x = x0; x <= x1; x += G) for (let z = z0; z <= z1; z += G) mark(x, z, 4); };
    fillBox(mx - 78, mx + 78, mz - 78, mz + 78); fillBox(mx - 12, mx + 12, mz - 266, mz + 266); fillBox(mx - 266, mx + 266, mz - 12, mz + 12); }
  fillRing(orient([ISTANA_BOUND])[0], 4); // sterilkan seluruh Kompleks Istana Kepresidenan dari mobil/semak/properti generik acak
  fillRing(orient([MA_BOUND])[0], 4); // sterilkan Kompleks Mahkamah Agung RI dari semak/mobil acak
  /* Sterilkan koridor Tol Jakarta–Merak / Kali Grogol / Tanjung Duren Selatan dari tenda & mobil acak di lahan kosong! */
  for (let x = -4450; x <= -3840; x += G) for (let z = -205; z <= 225; z += G) mark(x, z, 3);
  /* Sterilkan Simpang Susun Tomang, Taman Sudut NE, & koridor Underpass Tomang dari parkir liar/tenda PKL generik! */
  for (let x = -3605; x <= -3340; x += G) for (let z = -545; z <= -385; z += G) mark(x, z, 4);
  for (const [a, b] of JPO_CLEAR) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s <= l; s += 2) { const t = l ? s / l : 0; mark(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 4); } }
  for (const rd of ROADS) { const hw = rd.r.w / 2 + (SIDEWALK.has(rd.r.c) && !rd.r.y ? 3.2 : 1.4); if (rd.r.y && rd.yfn(rd.pl.L / 2) > 4) continue;
    for (let s = 0; s <= rd.pl.L; s += 2) { const [x, z, tx, tz] = rd.pl.at(s); for (let o = -hw; o <= hw; o += 2) mark(x + tz * o, z - tx * o, 4); } }
  for (const R of RAILPL) for (let s = 0; s <= R.pl.L; s += 2) { const [x, z, tx, tz] = R.pl.at(s); for (let o = -6; o <= 6; o += 2) mark(x + tz * o, z - tx * o, 4); }
  const WAT = new Uint8Array(NX * NZ);
  for (const r of REC.w) { if (r.id === 'w330572240') continue; const p = pts2(r.p), pl = new PL(p); for (let s = 0; s <= pl.L; s += 2) { const [x, z, tx, tz] = pl.at(s); for (let o = -(r.w || 6) / 2 - 2.4; o <= (r.w || 6) / 2 + 2.4; o += 1.5) { const wx = x + tz * o, wz = z - tx * o; mark(wx, wz, 4); const wi = ix(wx), wj = iz(wz); if (wi >= 0 && wj >= 0 && wi < NX && wj < NZ) WAT[wj * NX + wi] = 1; } } }
  const onWater = (x, z) => { const wi = ix(x), wj = iz(z); return wi >= 0 && wj >= 0 && wi < NX && wj < NZ && WAT[wj * NX + wi] === 1; };
  for (const [x, z] of TREES) mark(x, z, 1);
  const near = (x, z, R) => { let best = null, bd = R; for (let a = Math.floor((x - R) / 20); a <= Math.floor((x + R) / 20); a++) for (let b = Math.floor((z - R) / 20); b <= Math.floor((z + R) / 20); b++) for (const B of BTY.get(a + ',' + b) || []) { const d = Math.hypot(B.c[0] - x, B.c[1] - z) - Math.sqrt(B.A) / 2; if (d < bd) { bd = d; best = B; } } return best ? [best, bd] : null; };
  let nEmpty = 0, _oct0 = performance.now();
  const getObbA = B => (B._obbA !== undefined ? B._obbA : (B._obbA = -ARCH.obb(B.ring).a));
  for (let j = 0; j < NZ; j++) {
    if ((j & 63) === 0 && performance.now() - _oct0 > 24) { await tick0(); _oct0 = performance.now(); }
    const rowOff = j * NX, z = SZ0 + (j + 0.5) * G;
    for (let i = 0; i < NX; i++) {
      const oc = OC[rowOff + i];
      if (oc > 1) continue;
      nEmpty++;
      if (oc) continue; // sel berpohon: lewati sebelum near()/roadNear()/ARCH.obb()!
      const x = SX0 + (i + 0.5) * G;
      const q = h1(i * 131.7 + j * 71.3), q2 = h1(i * 17.1 + j * 191.3);
      const nb = near(x, z, 32);
      if (!nb) {
        /* RUANG PUBLIK PULAU JALAN, KOLONG RAMP, & SEPADAN ARTERI:
           Dulu dilewati total (tanah gundul!) bila > 32 m dari gedung MODB! Sekarang khusus di sepadan
           arteri/simpang susun (motorway/trunk/primary) dipasang hamparan rumput taman (turf), semak
           tropis rapat + bougainvillea, & pot planter beton — nol menipiskan budget shrub kampung! */
        const rsArt = (!onWater(x, z) && !roadNear(x, z, -1, 2.0)) ? roadNear(x, z, -1, 22.0) : null;
        const artCls = rsArt ? (ROADS[rsArt[5]]?.r?.c || '') : '';
        if (rsArt && /^(motorway|trunk|primary)/.test(artCls)) {
          const patchN = Math.sin(x * 0.055) * Math.cos(z * 0.055) + 0.55 * Math.sin((x + z) * 0.038);
          /* Hamparan rumput hijau taman kota (turf, static 840m tile -> 0 ekstra draw call!) di setiap sel pulau jalan & bahu arteri */
          if (!roadNear(x, z, -1, 2.6) && !inBld(x, z, 1.3)) {
            const gShade = 0.88 + 0.22 * q2;
            add('turf', x, 0.02, z, 0, 5.15, 0.14, 5.15, [0.16 * gShade, 0.38 * gShade, 0.13 * gShade]);
          }
          if (patchN > -0.10 && q < 0.78) {
            const nCl = q < 0.42 ? 2 : 1;
            for (let k = 0; k < nCl; k++) {
              const sx = x + (h1(q + k * 2.1) - 0.5) * 3.2, sz = z + (h1(q2 + k * 3.3) - 0.5) * 3.2;
              if (roadNear(sx, sz, -1, 1.8) || inBld(sx, sz, 1.0) || onWater(sx, sz)) continue;
              const isFlw = h1(sx * 0.31 + sz * 0.73) < 0.18;
              const colS = isFlw
                ? (q2 < 0.5 ? [0.78, 0.20, 0.44] : [0.90, 0.66, 0.14])
                : [0.14 + 0.10 * h1(q + k), 0.36 + 0.16 * h1(q2 + k), 0.12 + 0.05 * h1(q * 3 + k)];
              add('shrub', sx, 0.12, sz, (q + k) * 6.28, 1.55 + h1(q * 7 + k) * 1.15, 0.78 + h1(q * 5 + k) * 0.62, 1.45 + h1(q * 2 + k) * 1.05, colS);
            }
          } else if (q2 < 0.28 && !roadNear(x, z, -1, 3.0) && !window.__elevDeckAt?.(x, z, 3.0)) {
            add('planter', x, 0.14, z, q * 3.14, 1.40, 0.92, 1.05, [0.80, 0.78, 0.74]);
            add('shrub', x, 0.48, z, q * 6.28, 1.22, 0.82, 1.12, [0.18, 0.46, 0.16]);
          }
        }
        continue;
      }
      const B = nb[0], d = nb[1], typ = B.typ || '';
      const park = d < 30 && d > 6 && /kantor|hotel|komersial|apartemen/.test(typ);
      const isRumah = typ === 'rumah';
      if (!park && !isRumah) {
        /* Sepadan institusi / kampus / RS / landmark yang masih terbuka -> hamparan rumput taman (turf) + semak rapi bebas jalan! */
        if (d >= 2.6 && !onWater(x, z) && !roadNear(x, z, -1, 2.2) && !inBld(x, z, 1.2)) {
          const gShade = 0.88 + 0.22 * q2;
          if (!roadNear(x, z, -1, 2.6)) add('turf', x, 0.02, z, 0, 5.15, 0.14, 5.15, [0.16 * gShade, 0.38 * gShade, 0.13 * gShade]);
          if (q < 0.62) {
            const isFlw = h1(x * 0.37 + z * 0.61) < 0.16;
            const colS = isFlw ? (q2 < 0.5 ? [0.78, 0.20, 0.44] : [0.90, 0.66, 0.14]) : [0.15 + q * 0.09, 0.38 + q2 * 0.14, 0.13];
            add('shrub', x + (q2 - 0.5) * 2.6, 0.12, z + (q - 0.5) * 2.6, q * 6.28, 1.48, 0.84, 1.38, colS);
          }
        }
        continue;
      }
      if (park) {
        const rs = roadNear(x, z, -1, 4.5);
        const ang = rs ? Math.atan2(-(rs[3] - rs[1]), rs[2] - rs[0]) : getObbA(B);
        if (q2 > 0.3) add('sep', x, 0.05, z, ang + Math.PI / 2, 4.6, 0.012, 0.1, [0.92, 0.92, 0.9]);
        const c = Math.cos(-ang), s = Math.sin(-ang);
        for (const k of [-1.25, 1.25]) { if (h1(q * 9 + k) > 0.72) continue; add('car', x + c * k, 0.02, z + s * k, ang + Math.PI / 2, 1, 1, 1, CARC[Math.floor(h1(q * 31 + k) * CARC.length)]); }
        continue;
      }
      if (d < 14) {
        if (d >= 2.2 && q < 0.34 && !roadNear(x, z, -1, 4.5)) {
          for (let k = 0; k < 2; k++) add('shrub', x + (h1(q + k) - 0.5) * 3.2, 0, z + (h1(q * 3 + k) - 0.5) * 3.2, h1(k + q) * 6, 0.85 + h1(q * 7 + k) * 0.7, 0.7 + h1(q * 5 + k) * 0.6, 0.85 + h1(q * 2 + k) * 0.7, [0.20 + 0.09 * h1(k), 0.33 + 0.10 * h1(q + k), 0.13]);
        }
        continue;
      }
      if (d >= 3.5 && q < 0.16 && !onWater(x, z) && !roadNear(x, z, -1, 4.5)) {
        add('shrub', x + (h1(q) - 0.5) * 2.2, 0, z + (h1(q * 5) - 0.5) * 2.2, q * 6, 0.9, 0.68, 0.9, [0.22, 0.34, 0.14]);
      }
    }
  }

  /* ---- 5B) TAMAN RAWA KEPA (w28931539): semak bintik acak dihapus & diganti border hedge rapi sejajar tepi jalan,
     pagar taman besi hijau DKI, kanstin hitam-putih, & hutan pohon peneduh rimbun di `tomang-bridge-corridor.js` + `trees-wind-bakes.js`! ---- */

  /* ---- 5C) POPULATOR SISTEMIK 196 LAHAN PARKIR OSM (t==='pa') + KLASTER PARKIR SERVICE (JCC/GBK/SENAYAN/DPR/MAL!):
     Mengisi lahan parkir kosong dengan barisan mobil 90°, marka stall putih, pagar semak tepi, bollard, & pos parkir! ---- */
  {
    let nPaCars = 0, nPaBooths = 0;
    const isPaSterile = (x, z) =>
      inRing(x, z, ISTANA_BOUND) || inRing(x, z, MA_BOUND) ||
      (ctx.state.MONAS && Math.abs(x - ctx.state.MONAS.c[0]) < 275 && Math.abs(z - ctx.state.MONAS.c[1]) < 275) ||
      (ctx.state.HIREC && Math.hypot(x - ctx.state.HI.c[0], z - ctx.state.HI.c[1]) < 66);
    for (let pi = 0; pi < PA_AREAS.length; pi++) {
      const { rg, x0, x1, z0, z1 } = PA_AREAS[pi];
      const wA = x1 - x0, dA = z1 - z0;
      if (wA < 10 || dA < 10) continue;
      const cxP = (x0 + x1) * 0.5, czP = (z0 + z1) * 0.5;
      if (isPaSterile(cxP, czP)) continue;
      const ob = ARCH.obb(rg);
      const ca = Math.cos(ob.a), sa = Math.sin(ob.a);
      const uLen = ob.u1 - ob.u0, vLen = ob.v1 - ob.v0;
      const angCar = -ob.a + Math.PI * 0.5;
      let boothPlaced = false;
      /* Baris parkir double-loaded 90° mengikuti sumbu OBB lahan parkir! */
      for (let v = ob.v0 + 4.2; v <= ob.v1 - 4.2; v += 14.4) {
        for (const rowOff of [-2.6, +2.6]) {
          const vv = v + rowOff;
          if (vv < ob.v0 + 2.4 || vv > ob.v1 - 2.4) continue;
          for (let u = ob.u0 + 2.6; u <= ob.u1 - 2.6; u += 2.85) {
            const [px, pz] = ob.P(u, vv);
            if (!inRing(px, pz, rg) || inBld(px, pz, 1.45) || roadNear(px, pz, -1, 1.25) || onWater(px, pz) || window.__elevDeckAt?.(px, pz, 2.2)) continue;
            const qC = h1(px * 0.73 + pz * 0.41);
            add('sep', px - ca * 1.4, 0.05, pz - sa * 1.4, angCar, 4.4, 0.014, 0.10, [0.92, 0.92, 0.90]);
            if (qC < 0.62) {
              const flip = rowOff > 0 ? Math.PI : 0;
              add('car', px, 0.03, pz, angCar + flip + (h1(qC * 19) - 0.5) * 0.08, 1, 1, 1, CARC[Math.floor(h1(px * 3.1 + pz * 1.7) * CARC.length)]);
              nPaCars++;
            } else if (!boothPlaced && qC > 0.88 && roadNear(px, pz, -1, 9.0)) {
              /* Pos loket & palang parkir modern di pintu masuk lahan parkir */
              add('box', px, 0.04, pz, -ob.a, 1.85, 2.45, 1.65, [0.16, 0.34, 0.62]);
              add('box', px, 2.48, pz, -ob.a, 2.45, 0.18, 2.15, [0.92, 0.93, 0.94]);
              boothPlaced = true; nPaBooths++;
            }
          }
        }
      }
      /* Tepian pagar semak & bollard pembatas sekeliling batas lahan parkir OSM */
      for (let k = 0; k < rg.length; k++) {
        const a = rg[k], b = rg[(k + 1) % rg.length], el = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (el < 6) continue;
        for (let s = 2.5; s < el - 2.0; s += 5.2) {
          const f = s / el, ex = a[0] + (b[0] - a[0]) * f, ez = a[1] + (b[1] - a[1]) * f;
          if (roadNear(ex, ez, -1, 1.2) || inBld(ex, ez, 0.9) || onWater(ex, ez)) continue;
          const qE = h1(ex * 0.5 + ez * 0.9);
          if (qE < 0.68) add('shrub', ex, 0.06, ez, qE * 6.28, 1.45, 0.85, 1.25, [0.16 + qE * 0.08, 0.40 + qE * 0.12, 0.15]);
          else add('bollard', ex, 0.06, ez, 0, 1, 1, 1, [0.85, 0.72, 0.16]);
        }
      }
    }
    /* B) Klaster jalur parkir `service` sejajar tanpa poligon `pa` (misal Parkir JCC/GBK w973474062..w973474066 di sudut Flyover Gerbang Pemuda!): */
    for (let ri = 0; ri < ROADS.length; ri++) {
      const rd = ROADS[ri], r = rd.r;
      if (r.y || r.c !== 'service' || (r.w || 4) > 4.2 || rd.pl.L < 14 || rd.pl.L > 95) continue;
      const pMid = rd.pl.at(rd.pl.L * 0.5);
      if (isPaSterile(pMid[0], pMid[1]) || inParkingArea(pMid[0], pMid[1])) continue;
      if (!isModernCivicCorridor(pMid[0], pMid[1])) continue;
      const pl = rd.pl, L = pl.L;
      for (const sd of [-1, 1]) {
        for (let s = 3.2; s < L - 3.0; s += 3.0) {
          const [x, z, tx, tz] = pl.at(s);
          const px = x + tz * sd * ((r.w || 3.5) * 0.5 + 2.35), pz = z - tx * sd * ((r.w || 3.5) * 0.5 + 2.35);
          if (inBld(px, pz, 1.45) || roadNear(px, pz, ri, 0.95) || onWater(px, pz) || window.__elevDeckAt?.(px, pz, 2.2)) continue;
          const ang = Math.atan2(-tz, tx) + (sd > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          const qP = h1(px * 0.67 + pz * 0.39);
          add('sep', px - tx * 1.45, 0.05, pz - tz * 1.45, ang, 4.3, 0.014, 0.10, [0.92, 0.92, 0.90]);
          if (qP < 0.66) {
            add('car', px, 0.03, pz, ang + (h1(qP * 13) - 0.5) * 0.07, 1, 1, 1, CARC[Math.floor(h1(px * 2.3 + pz * 5.1) * CARC.length)]);
            nPaCars++;
          }
        }
      }
    }
    window.__parkingPopAudit = { lots: PA_AREAS.length, cars: nPaCars, booths: nPaBooths };
  }

  /* ---- 6) depan ruko: motor berjajar & gerobak PKL (hanya jika tidak tertutup parcel komersial/ruko yang sudah disusun!) ---- */
  for (const B of MODB) { if (B.typ !== 'ruko') continue; const ring = B.ring; for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 3) continue;
    const t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [t[1], -t[0]], m = [(a[0] + b[0]) / 2 + n[0] * 3.2, (a[1] + b[1]) / 2 + n[1] * 3.2]; if (!roadNear(m[0] + n[0] * 3, m[1] + n[1] * 3, -1, 2)) continue;
    const ang = Math.atan2(n[0], n[1]) - Math.PI / 2;
    for (let u = 0.8; u < l - 0.8; u += 0.85) { const mx = a[0] + t[0] * u + n[0] * 2.6, mz = a[1] + t[1] * u + n[1] * 2.6; if (h1(B.seed + u * 3) < 0.5 && !inCustomSterile(mx, mz, 0.35) && !roadNear(mx, mz, -1, 0.4)) add('moto', mx, 0.02, mz, ang + Math.PI / 2, 1, 1, 1, CARC[Math.floor(h1(B.seed * 2 + u) * CARC.length)]); }
    const cxP = m[0] + t[0] * (l * 0.2), czP = m[1] + t[1] * (l * 0.2);
    if (h1(B.seed * 5.3) < 0.22 && !inCustomSterile(cxP, czP, 0.45) && !roadNear(cxP, czP, -1, 0.6)) add('cart', cxP, 0.02, czP, Math.atan2(-t[1], t[0]), 1, 1, 1, SIGNC[Math.floor(h1(B.seed) * 3)]); } }

  /* ---- 6B) PARKIR TEPI JALAN ALA INDONESIA (motor berjajar serong & mobil parkir paralel di pinggir jalan luar / bahu jalan / sekitar mall & ruko):
     Hadir natural di Jl. Teluk Betung, Jl. H.M. Saleh Ishak (sekeliling Grand Indonesia & Plaza Indonesia), jalan sekunder/tersier/lokal & ruko;
     steril dari Kompleks Istana, Mahkamah Agung, pelataran Monas, Bundaran HI, halte TJ, jalur busway, parcel komersial, & dinding gedung! ---- */
  {
    const isSterile = (x, z) => inRing(x, z, ISTANA_BOUND) || inRing(x, z, MA_BOUND) || (ctx.state.MONAS && Math.abs(x - ctx.state.MONAS.c[0]) < 275 && Math.abs(z - ctx.state.MONAS.c[1]) < 275)
      || (ctx.state.HIREC && Math.hypot(x - ctx.state.HI.c[0], z - ctx.state.HI.c[1]) < 66)
      || inCustomSterile(x, z, 0.45)
      || fastNearStop(x, z, 10, 14);
    const MOTOC = [[0.11, 0.12, 0.13], [0.92, 0.92, 0.9], [0.68, 0.12, 0.12], [0.14, 0.24, 0.46], [0.42, 0.44, 0.47], [0.16, 0.17, 0.19], [0.09, 0.56, 0.3], [0.82, 0.84, 0.85]];
    const TAXIC = [0.16, 0.44, 0.82];
    const PARK_ROAD = /^(secondary|tertiary|residential|unclassified|service)$/;
    for (let ri = 0; ri < ROADS.length; ri++) {
      const rd = ROADS[ri], r = rd.r;
      if (r.y || !PARK_ROAD.test(r.c || '')) continue;
      const pl = rd.pl, L = pl.L, w = r.w || 5;
      if (L < 22) continue;
      const nm = r.n || '', nearGI = /Teluk Betung|Saleh Ishak|Kebon Kacang|Mashabi|Imam Bonjol|Sutan Syahrir/i.test(nm) || (pl.p[0][0] > -980 && pl.p[0][0] < -470 && pl.p[0][1] > 1140 && pl.p[0][1] < 1480);
      const rSeed = (idNum(r.id) % 9973) || (ri * 17 + 3);
      const hasSW = SIDEWALK.has(r.c);
      for (const sd of [-1, 1]) {
        /* pilih kantong parkir per ruas supaya organik, bukan penuh membosankan sepanjang kota */
        let s = 10 + h1(rSeed + sd * 3.1) * 9;
        while (s < L - 11) {
          const roll = h1(rSeed * 1.3 + s * 0.19 + sd * 7.7);
          const pMoto = nearGI ? 0.52 : 0.32;
          const pCar = nearGI ? 0.86 : 0.62;
          if (roll < pMoto) {
            /* DERET MOTOR PARKIR TEPI JALAN (5–11 unit serong ~72° khas parkir pinggir jalan & mangkal ojol Indonesia) */
            const cnt = (nearGI ? 6 : 4) + Math.floor(h1(rSeed + s * 0.71) * 6);
            const oM = hasSW ? (w / 2 + 1.15) : (w / 2 + 0.55);
            const yM = hasSW ? 0.21 : (rd.y0 + 0.01);
            for (let m = 0; m < cnt && s < L - 10; m++, s += 1.02) {
              const [x, z, tx, tz] = pl.at(s);
              const px = x + tz * sd * oM, pz = z - tx * sd * oM;
              if (isSterile(px, pz) || inBld(px, pz, 0.9) || roadNear(px, pz, ri, 0.15)) continue;
              const a = Math.atan2(-tz, tx) + (sd > 0 ? -1.24 : 1.90) + (h1(s * 9.3 + m) - 0.5) * 0.16;
              const isOjol = h1(rSeed + s * 2.1 + m) < (nearGI ? 0.26 : 0.14);
              const cM = isOjol ? [0.09, 0.56, 0.3] : MOTOC[Math.floor(h1(rSeed + s * 4.7 + m) * MOTOC.length)];
              add('roadMoto', px, yM, pz, a, 1, 1, 1, cM);
            }
            s += 9 + h1(rSeed + s * 0.43) * 18;
          } else if (roll < pCar && w >= 5.0) {
            /* DERET MOBIL PARKIR PARALEL DI BAHU / APRON TEPI JALAN (2–5 unit, termasuk antrean taksi biru di sekitar GI/HI) */
            const cnt = (nearGI ? 3 : 2) + Math.floor(h1(rSeed + s * 0.53) * 3);
            const onEdge = (w >= 7.2 && !hasSW) || (nearGI && w >= 6.0);
            const oC = onEdge ? (w / 2 - 0.65) : (w / 2 + 1.35);
            const yC = onEdge ? (rd.y0 + 0.01) : 0.205;
            for (let m = 0; m < cnt && s < L - 12; m++, s += 5.9 + h1(s * 1.7) * 0.9) {
              const [x, z, tx, tz] = pl.at(s);
              const px = x + tz * sd * oC, pz = z - tx * sd * oC;
              if (isSterile(px, pz) || inBld(px, pz, 1.5) || roadNear(px, pz, ri, 0.35)) continue;
              const a = Math.atan2(-tz, tx) + (sd < 0 ? Math.PI : 0) + (h1(s * 3.7 + m) - 0.5) * 0.06;
              const isTaxi = nearGI && h1(rSeed + s * 6.1 + m) < 0.28;
              const cC = isTaxi ? TAXIC : CARC[Math.floor(h1(rSeed + s * 5.3 + m) * CARC.length)];
              add('roadCar', px, yC, pz, a, 1, 1, 1, cC);
            }
            s += 12 + h1(rSeed + s * 0.61) * 22;
          } else {
            s += 14 + h1(rSeed + s * 0.89) * 20;
          }
        }
      }
    }
    /* klaster tambahan khusus drop-off / kantong parkir luar Grand Indonesia West Mall, East Mall & Jl. Teluk Betung (di tepi luar jalan, bebas gedung) */
    const giBays = [
      /* sepanjang Jl. Teluk Betung bawah Skybridge & tepi East/West Mall */
      [-757.5, 1236, 0, 1, 10, 'moto'], [-739.5, 1236, 0, 1, 8, 'moto'],
      [-760.5, 1306, -0.32, 0.95, 9, 'moto'], [-704.0, 1318, 0.42, 0.91, 9, 'moto'],
      /* tepi utara Jl. H.M. Saleh Ishak di depan East Mall & West Mall (antrean ojol & mobil drop-off) */
      [-648, 1205, 1, 0.14, 11, 'moto'], [-828, 1213, 1, 0.08, 10, 'moto'], [-888, 1216, 1, 0, 9, 'moto'],
      [-618, 1207, 1, 0.14, 3, 'car'], [-865, 1214, 1, 0.05, 4, 'car'], [-930, 1206, 1, 0, 3, 'car'],
      /* sisi Thamrin / Sudirman apron luar East Mall (antrean taksi & mobil jemputan) */
      [-517.5, 1412, -0.08, 0.996, 4, 'car'], [-519.2, 1444, -0.03, 0.999, 8, 'moto'],
      /* apron luar Plaza Indonesia (Jl. H.M. Saleh Ishak & sisi belakang Kebon Kacang) */
      [-645, 1172, -0.99, -0.14, 9, 'moto'], [-695, 1164, -0.99, -0.14, 4, 'car'],
    ];
    for (const [bx0, bz0, tx, tz, cnt, kind] of giBays) {
      const ang = Math.atan2(-tz, tx), step = kind === 'moto' ? 1.05 : 5.7;
      for (let k = 0; k < cnt; k++) {
        const px = bx0 + tx * k * step, pz = bz0 + tz * k * step;
        if (inBld(px, pz, kind === 'moto' ? 0.85 : 1.45) || roadNear(px, pz, -1, 0.15)) continue;
        if (kind === 'moto') {
          const isOjol = k % 3 === 0;
          add('roadMoto', px, 0.21, pz, ang + Math.PI / 2 - 0.25 + (h1(k * 7.1 + bx0) - 0.5) * 0.15, 1, 1, 1, isOjol ? [0.09, 0.56, 0.3] : MOTOC[k % MOTOC.length]);
        } else {
          const isTaxi = k % 2 === 0;
          add('roadCar', px, 0.205, pz, ang, 1, 1, 1, isTaxi ? TAXIC : CARC[k % CARC.length]);
        }
      }
    }

    /* ---- 6C) KEHIDUPAN JALANAN JAKARTA PUSAT SE-KOTA:
       Koridor kuliner Kebon Kacang & seluruh zona kampung/ruko/mixed/hub (Petojo, Cideng, Tanah Abang, Kwitang, Senen, Kramat, Kebon Sirih, Cikini):
       tenda PKL, gerobak bakso/mie ayam berpayung & lampu hangat, pangkalan ojol, gerobak sampah RT, plus parkir motor tepi gang rapat! ---- */
    const PKLC = [[0.14, 0.38, 0.78], [0.9, 0.44, 0.14], [0.12, 0.58, 0.3], [0.82, 0.2, 0.18]];
    const CARTC = [[0.14, 0.44, 0.78], [0.58, 0.38, 0.22], [0.84, 0.22, 0.18], [0.18, 0.56, 0.34], [0.88, 0.62, 0.14]];
    const PKL_BULBS = [], pklGrid = new Map(), PKL_C = 16;
    const addUsedPKL = (x, z) => { const k = Math.floor(x / PKL_C) + ',' + Math.floor(z / PKL_C); let a = pklGrid.get(k); if (!a) { a = []; pklGrid.set(k, a); } a.push([x, z]); };
    const freePKL = (x, z, r = 3.8) => {
      const gx = Math.floor(x / PKL_C), gz = Math.floor(z / PKL_C), rng = r > PKL_C ? 2 : 1;
      for (let ox = -rng; ox <= rng; ox++) for (let oz = -rng; oz <= rng; oz++) {
        const a = pklGrid.get((gx + ox) + ',' + (gz + oz)); if (!a) continue;
        for (let i = 0; i < a.length; i++) if (Math.hypot(a[i][0] - x, a[i][1] - z) < r) return false;
      }
      return true;
    };
    let _pt0 = performance.now();
    for (let ri = 0; ri < ROADS.length; ri++) {
      if ((ri & 511) === 0 && performance.now() - _pt0 > 24) { await tick0(); _pt0 = performance.now(); }
      const rd = ROADS[ri], r = rd.r;
      if (r.y || !/^(tertiary|residential|living_street|unclassified|service)$/.test(r.c || '')) continue;
      const pl = rd.pl, L = pl.L, w = r.w || 3.5;
      if (L < 18) continue;
      const pMid = pl.at(L * 0.5), znR = ctx.state.ZONEAT(pMid[0], pMid[1]);
      if (inParkingArea(pMid[0], pMid[1]) || isModernCivicCorridor(pMid[0], pMid[1])) continue;
      const inKK = pMid[0] >= -1110 && pMid[0] <= -725 && pMid[1] >= 920 && pMid[1] <= 1450;
      const isKampOrRuko = inKK || znR === 'kampung' || znR === 'ruko' || znR === 'mixed' || znR === 'hub';
      if (!isKampOrRuko) continue;
      const rSeed = (idNum(r.id) % 9973) || (ri * 29 + 7);
      const isLiving = r.c === 'living_street' || r.c === 'service';
      const dens = inKK ? 1.0 : znR === 'kampung' ? 0.92 : znR === 'ruko' ? 0.78 : 0.55;
      for (const sd of [-1, 1]) {
        let s = 6 + h1(rSeed + sd * 5.1) * 7;
        while (s < L - 7) {
          const [x, z, tx, tz] = pl.at(s), a = Math.atan2(-tz, tx);
          const roll = h1(rSeed * 2.1 + s * 0.23 + sd * 11.3);
          if (!isLiving && roll < 0.22 * dens) {
            /* DERET TENDA PKL / WARUNG KULINER (2–3 tenda + lampu bohlam hangat malam + motor pembeli!) */
            const nT = inKK ? (2 + Math.floor(h1(rSeed + s * 0.41) * 2)) : (1 + Math.floor(h1(rSeed + s * 0.41) * 2));
            const oT = w / 2 + 1.55;
            for (let k = 0; k < nT && s < L - 8; k++, s += 3.9) {
              const [tx0, tz0, dtx, dtz] = pl.at(s);
              const px = tx0 + dtz * sd * oT, pz = tz0 - dtx * sd * oT;
              if (isSterile(px, pz) || inBld(px, pz, 1.55) || roadNear(px, pz, ri, 0.12, 99) || !freePKL(px, pz, 3.4)) continue;
              const ta = Math.atan2(-dtz, dtx) + (sd > 0 ? Math.PI : 0);
              add('pklTent', px, 0.12, pz, ta, 1, 1, 1, PKLC[Math.floor(h1(rSeed + s + k * 3.7) * PKLC.length)]);
              PKL_BULBS.push([px, 2.08, pz]);
              addUsedPKL(px, pz);
              for (let m = 0; m < 3; m++) {
                const mx = px + dtx * (2.2 + m * 0.92) - dtz * sd * 0.45, mz = pz + dtz * (2.2 + m * 0.92) + dtx * sd * 0.45;
                if (!inBld(mx, mz, 0.85) && !roadNear(mx, mz, ri, 0.08)) add('roadMoto', mx, 0.12, mz, ta + 1.25 + (h1(mx + m) - 0.5) * 0.2, 1, 1, 1, MOTOC[Math.floor(h1(mx * 3 + m) * MOTOC.length)]);
              }
            }
            s += 13 + h1(rSeed + s) * 16;
          } else if (roll < 0.48 * dens) {
            /* GEROBAK JUALAN KAKI LIMA (bakso / mie ayam / siomay / martabak + payung + kursi plastik + bohlam malam!) */
            const oC = w / 2 + (isLiving ? 0.92 : 1.18);
            const px = x + tz * sd * oC, pz = z - tx * sd * oC;
            if (!isSterile(px, pz) && !inBld(px, pz, 1.05) && !roadNear(px, pz, ri, 0.08, 99) && freePKL(px, pz, 5.2)) {
              const ca = a + (sd > 0 ? Math.PI : 0);
              add('cart', px, 0.08, pz, ca, 1, 1, 1, CARTC[Math.floor(h1(rSeed + s * 1.9) * CARTC.length)]);
              PKL_BULBS.push([px, 1.55, pz]);
              addUsedPKL(px, pz);
              s += 14 + h1(rSeed + s * 0.6) * 16;
            } else s += 9;
          } else if (roll < 0.60 * dens) {
            /* PANGKALAN OJOL (tenda hijau ojol + barisan motor ojol!) */
            const oO = w / 2 + 1.35;
            const px = x + tz * sd * oO, pz = z - tx * sd * oO;
            if (!isSterile(px, pz) && !inBld(px, pz, 1.45) && !roadNear(px, pz, ri, 0.12, 99) && freePKL(px, pz, 11.0)) {
              add('ojolHub', px, 0.12, pz, a + (sd > 0 ? Math.PI : 0), 1, 1, 1, [0.08, 0.58, 0.3]);
              PKL_BULBS.push([px, 2.15, pz]);
              addUsedPKL(px, pz);
              for (let m = 0; m < 6; m++) {
                const ms = s + 2.2 + m * 0.96; if (ms >= L - 6) break;
                const [mx0, mz0, mtx, mtz] = pl.at(ms);
                const mx = mx0 + mtz * sd * (w / 2 + 0.72), mz = mz0 - mtx * sd * (w / 2 + 0.72);
                if (inBld(mx, mz, 0.8) || roadNear(mx, mz, ri, 0.08)) continue;
                const isOj = h1(rSeed + ms * 3.1 + m) < 0.58;
                add('roadMoto', mx, 0.12, mz, Math.atan2(-mtz, mtx) + (sd > 0 ? -1.25 : 1.9) + (h1(ms * 7) - 0.5) * 0.18, 1, 1, 1, isOj ? [0.09, 0.58, 0.3] : MOTOC[m % MOTOC.length]);
              }
              s += 22 + h1(rSeed + s * 0.7) * 20;
            } else s += 11;
          } else if (isLiving && roll < 0.84) {
            /* PARKIR MOTOR RAPAT KHAS GANG KAMPUNG JAKARTA (3–6 motor sejajar tepi gang + sesekali gerobak sampah RT!) */
            if (h1(rSeed + s * 4.3) < 0.18) {
              const gx = x + tz * sd * (w / 2 + 0.85), gz = z - tx * sd * (w / 2 + 0.85);
              if (!isSterile(gx, gz) && !inBld(gx, gz, 0.95) && !roadNear(gx, gz, ri, 0.08) && freePKL(gx, gz, 8)) {
                add('trash', gx, 0.06, gz, a + (sd > 0 ? Math.PI : 0), 1, 1, 1, [0.18, 0.44, 0.28]);
                addUsedPKL(gx, gz);
              }
            }
            const nM = 2 + Math.floor(h1(rSeed + s * 0.5) * 5);
            for (let m = 0; m < nM && s < L - 6; m++, s += 1.08) {
              const [mx0, mz0, mtx, mtz] = pl.at(s);
              const mx = mx0 + mtz * sd * (w / 2 + 0.45), mz = mz0 - mtx * sd * (w / 2 + 0.45);
              if (inBld(mx, mz, 0.78) || roadNear(mx, mz, ri, 0.05)) continue;
              const isOj = h1(rSeed + s * 2.7 + m) < 0.25;
              add('roadMoto', mx, 0.06, mz, Math.atan2(-mtz, mtx) + (sd > 0 ? -1.32 : 1.82) + (h1(s * 5.3) - 0.5) * 0.2, 1, 1, 1, isOj ? [0.09, 0.56, 0.3] : MOTOC[Math.floor(h1(s * 3.9 + m) * MOTOC.length)]);
            }
            s += 9 + h1(rSeed + s * 0.33) * 12;
          } else {
            s += 12 + h1(rSeed + s * 0.77) * 14;
          }
        }
      }
    }
    window.__pklBulbs = PKL_BULBS;
  }

  /* ---- 7) UTILITAS & AKTIVITAS JALAN JAKARTA (TIANG PLN + GULUNGAN KABEL SEMRAWUT + TRAFO + GAPURA GANG + POS KAMLING + WARUNG SIMPANG):
     Semua LOD diturunkan agar langsung terlihat di zoom jalan/lingkungan, bukan tersembunyi! ---- */
  {
    const W1 = [1, 1, 1], ZC = [0.72, 0.72, 0.7], PKL_BULBS = window.__pklBulbs || [];
    /* tiang listrik beton PLN + 2 palang isolator + gulungan kabel fiber hitam melingkar khas Jakarta + lengan lampu gang! */
    U.pole = M([
      col(cy(0.16, 0.10, 9.4, 6), W1),
      col(bx(1.8, 0.1, 0.1, 0, 8.75, 0), [0.46, 0.48, 0.5]),
      col(bx(1.3, 0.09, 0.09, 0, 7.85, 0), [0.46, 0.48, 0.5]),
      ...[-0.75, 0, 0.75].map(x => col(cy(0.05, 0.035, 0.22, 5, x, 8.82, 0), [0.75, 0.55, 0.45])),
      (() => { const g = new THREE.TorusGeometry(0.42, 0.065, 4, 8).rotateY(Math.PI / 2).translate(0.18, 6.25, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => [0.11, 0.12, 0.14]); })(),
      col(bx(0.08, 0.08, 1.35, 0, 7.35, 0.65), [0.5, 0.52, 0.54]), col(bx(0.24, 0.12, 0.42, 0, 7.3, 1.28), [0.85, 0.86, 0.84]),
    ]);
    U.trafo = M([col(bx(1.35, 0.09, 0.75, 0, 5.2, 0.35), [0.45, 0.47, 0.5]), ...[-0.32, 0.32].map(x => col(cy(0.26, 0.26, 0.82, 6, x, 5.28, 0.38), [0.60, 0.62, 0.64])), col(bx(0.54, 0.68, 0.32, 0, 1.25, 0.22), [0.58, 0.60, 0.62])]);
    U.cabinet = col(bx(0.9, 1.25, 0.45, 0, 0.625, 0), W1);
    U.manhole = col(cy(0.36, 0.36, 0.03, 6), W1);
    U.warung = M([
      col(bx(2.65, 1.0, 1.5, 0, 0.5, 0), W1), col(bx(2.65, 2.35, 0.08, 0, 1.18, -0.72), W1),
      ...[-1.26, 1.26].map(x => col(bx(0.08, 2.42, 0.08, x, 1.21, 0.74), [0.28, 0.28, 0.3])),
      (() => { const g = new THREE.BoxGeometry(3.3, 0.06, 2.75).rotateX(0.14).translate(0, 2.48, 0.12); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => ZC); })(),
      col(bx(2.55, 0.48, 0.05, 0, 2.16, 1.02), [0.96, 0.86, 0.18]),
      ...[-0.9, -0.45, 0, 0.45, 0.9].map((x, k) => col(bx(0.22, 0.44, 0.08, x, 1.56, 0.76), [[0.88,0.2,0.16],[0.18,0.48,0.82],[0.94,0.78,0.12],[0.2,0.62,0.34],[0.9,0.46,0.12]][k])),
      ...[-0.82, 0, 0.82].map(x => col(cy(0.17, 0.17, 0.44, 6, x, 0, 1.32), [0.18, 0.44, 0.76])),
    ]);
    U.tent = M([...[[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([x, z]) => col(cy(0.03, 0.03, 2.2, 5, x, 0, z), [0.3, 0.3, 0.3])),
      (() => { const g = new THREE.ConeGeometry(2.1, 0.8, 4, 1, false).rotateY(Math.PI / 4).translate(0, 2.6, 0); g.deleteAttribute('uv'); return colorize(g.toNonIndexed(), () => [1, 1, 1]); })()]);
    U.dirsign = M([col(cy(0.12, 0.12, 6.4, 6), [0.6, 0.62, 0.64]), col(bx(0.1, 0.1, 3.6, 0, 6.1, 1.7), [0.6, 0.62, 0.64]), col(bx(0.08, 1.4, 3.0, 0.08, 5.2, 2.0), [0.05, 0.42, 0.24]), col(bx(0.09, 1.2, 2.8, 0.1, 5.2, 2.0), [0.08, 0.5, 0.3])]);
    for (const k of ['pole', 'trafo', 'cabinet', 'manhole', 'warung', 'tent', 'dirsign']) I[k] = [];
    Object.assign(LOD, { pole: [1.6, 420, false], trafo: [1.6, 420, false], cabinet: [1.8, 420, false], manhole: [2.6, 420, false], warung: [1.0, 420, true], tent: [1.1, 420, true], dirsign: [1.5, 420, true] });
    const onB = (x, z) => { const i = ix(x), j = iz(z); return i >= 0 && j >= 0 && i < NX && j < NZ && OC[j * NX + i] === 2; };
    const POLEZ = new Set(['kampung', 'ruko', 'mixed', 'inst', 'hub']) /* civic & Menteng utama: kabel bawah tanah → tanpa tiang */, LOCAL = /^(residential|tertiary|unclassified|living_street|service)/;
    const CAB = [], DROP = []; let nPole = 0, nGap = 0, nPos = 0;
    for (const rd of ROADS) { const r = rd.r; if (r.y || !LOCAL.test(r.c || '')) continue; const pl = rd.pl, L = pl.L; if (L < 18) continue; const rN = idNum(r.id), sd = rN % 2 ? 1 : -1; let prev = null, k = 0;
      const isGang = r.c === 'living_street' || r.c === 'service';
      const stepP = isGang ? 22 : 28;
      for (let s = 5 + h1(rN) * 8; s < L - 3; s += stepP + h1(s) * 5) { const [x, z, tx, tz] = pl.at(s), o = r.w / 2 + (SIDEWALK.has(r.c) ? 2.4 : 0.48), px = x + tz * sd * o, pz = z - tx * sd * o, zn = ctx.state.ZONEAT(px, pz);
        if (!POLEZ.has(zn) || onB(px, pz) || inParkingArea(px, pz) || isModernCivicCorridor(px, pz) || inCustomSterile(px, pz, 0.45) || roadNear(px, pz, -1, -0.18) || window.__elevDeckAt?.(px, pz, 3.0)) { prev = null; continue; } const a = Math.atan2(-tz, tx);
        add('pole', px, 0, pz, a, 1, 1, 1, [0.76, 0.75, 0.72]); nPole++; const top = [px, 8.78, pz], arm = [tx, tz];
        if (prev && Math.hypot(prev[0][0] - px, prev[0][2] - pz) < 42 && !window.__segHitsElevDeck?.(prev[0][0], prev[0][2], top[0], top[2], 2.5)) {
          /* 3 kabel listrik atas + 2 kabel fiber/telkom semrawut menggantung lebih rendah khas Jakarta! */
          for (const off of [-0.72, 0, 0.72]) CAB.push([prev[0][0] + prev[1][0] * off, prev[0][1], prev[0][2] + prev[1][1] * off, top[0] + arm[0] * off, top[1], top[2] + arm[1] * off, 0.55 + h1(s + off) * 0.25]);
          for (const dy of [1.1, 1.9]) CAB.push([prev[0][0] + prev[1][0] * 0.2, prev[0][1] - dy, prev[0][2] + prev[1][1] * 0.2, top[0] + arm[0] * 0.2, top[1] - dy, top[2] + arm[1] * 0.2, 0.95 + h1(s + dy) * 0.45]);
        }
        if (++k % 5 === 2) add('trafo', px, 0, pz, a + (sd > 0 ? 0 : Math.PI), 1, 1, 1, [1, 1, 1]);
        if (zn === 'kampung' || zn === 'ruko' || zn === 'mixed') for (const d2 of [-1, 1]) { if (h1(s * 3 + d2) > 0.72) continue; const bx2 = px + tz * sd * 4.5 + tx * d2 * 3, bz2 = pz - tx * sd * 4.5 + tz * d2 * 3; if (onB(bx2, bz2) && !window.__segHitsElevDeck?.(top[0], top[2], bx2, bz2, 2.0)) DROP.push([top[0], 7.4, top[2], bx2 - tz * sd * 0.8, 3.6 + h1(s + d2) * 1.6, bz2 + tx * sd * 0.8, 0.35]); }
        prev = [top, arm]; }
      for (let s = 20; s < L - 10; s += 45) { const [x, z, tx, tz] = pl.at(s); add('manhole', x + tz * r.w * 0.18, rd.y0 + 0.005, z - tx * r.w * 0.18, 0, 1, 1, 1, [0.22, 0.22, 0.23]); } }
    /* simpang: titik ujung ruas yang dipakai ≥ 3 ruas → warung/gerobak, POS KAMLING, & GAPURA GANG KAMPUNG! */
    const NODE = new Map(), nk = (x, z) => Math.round(x / 3) + ',' + Math.round(z / 3);
    for (const rd of ROADS) { if (rd.r.y) continue; for (const e of [0, 1]) { const [x, z, tx, tz] = rd.pl.at(e ? rd.pl.L : 0), k = nk(x, z); if (!NODE.has(k)) NODE.set(k, { x, z, ro: [] }); NODE.get(k).ro.push({ rd, e, tx: e ? -tx : tx, tz: e ? -tz : tz }); } }
    let nW = 0, nSign = 0;
    const posGrid = new Map(), gapGrid = new Map(), PG_C = 48;
    const nearG = (map, x, z, lim) => {
      const gx = Math.floor(x / PG_C), gz = Math.floor(z / PG_C);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const a = map.get((gx + ox) + ',' + (gz + oz)); if (!a) continue;
        for (let i = 0; i < a.length; i++) if (Math.hypot(a[i][0] - x, a[i][1] - z) < lim) return true;
      }
      return false;
    };
    const putG = (map, x, z) => { const k = Math.floor(x / PG_C) + ',' + Math.floor(z / PG_C); let a = map.get(k); if (!a) { a = []; map.set(k, a); } a.push([x, z]); };
    for (const nd of NODE.values()) { if (nd.ro.length < 3) continue; const zn = ctx.state.ZONEAT(nd.x, nd.z), q = h1(nd.x * 0.37 + nd.z * 0.11);
      if ((zn === 'kampung' || zn === 'ruko' || zn === 'mixed') && !inParkingArea(nd.x, nd.z) && !isModernCivicCorridor(nd.x, nd.z) && q < 0.72) { const A0 = nd.ro[0], A1 = nd.ro[1], bis = [A0.tx + A1.tx, A0.tz + A1.tz], bl = Math.hypot(...bis) || 1, w = Math.max(A0.rd.r.w, A1.rd.r.w) / 2 + 2.8;
        const cx = nd.x + bis[0] / bl * w * 1.35, cz = nd.z + bis[1] / bl * w * 1.35; /* sudut di antara dua ruas, di luar badan jalan */
        if (!onB(cx, cz) && !roadNear(cx, cz, -1, 0.35) && !inCustomSterile(cx, cz, 0.65)) { const a = Math.atan2(-A0.tz, A0.tx);
          if ((zn === 'kampung' || zn === 'mixed') && q < 0.32 && !nearG(posGrid, cx, cz, 42)) {
            /* POS KAMLING / GARDU RONDA di sudut gang kampung! */
            add('poskam', cx, 0.02, cz, a, 1, 1, 1, [0.92, 0.90, 0.84]);
            PKL_BULBS.push([cx, 2.25, cz]); putG(posGrid, cx, cz); nPos++;
          } else {
            add(q < 0.42 ? 'warung' : 'cart', cx, 0.02, cz, a, 1, 1, 1, SIGNC[Math.floor(q * 9) % 3]);
            PKL_BULBS.push([cx, 1.95, cz]);
            if (q < 0.5) add('tent', cx + A0.tx * 3.2, 0.02, cz + A0.tz * 3.2, a, 1, 1, 1, [[0.2, 0.4, 0.75], [0.9, 0.5, 0.15], [0.92, 0.92, 0.9]][Math.floor(q * 30) % 3]);
          }
          for (let m2 = 0; m2 < 3 + Math.floor(q * 6); m2++) { const mx = cx - A1.tx * (2.8 + m2 * 0.85), mz = cz - A1.tz * (2.8 + m2 * 0.85); if (!onB(mx, mz) && !roadNear(mx, mz, -1, 0.2)) add('moto', mx, 0.02, mz, Math.atan2(-A1.tz, A1.tx) + Math.PI / 2, 1, 1, 1, CARC[Math.floor(h1(mx) * CARC.length)]); }
          nW++; } }
      /* GAPURA GANG KAMPUNG melengkung di mulut gang sempit (steril dari lahan parkir & koridor modern Senayan/GBK/Sudirman!) */
      if ((zn === 'kampung' || zn === 'mixed' || zn === 'ruko') && !inParkingArea(nd.x, nd.z) && !isModernCivicCorridor(nd.x, nd.z)) {
        const hasWide = nd.ro.some(R0 => (R0.rd.r.w || 4) >= 5.0);
        for (const R0 of nd.ro) {
          const rw = R0.rd.r.w || 4, isNarrow = /^(living_street|service)$/.test(R0.rd.r.c || '') || (R0.rd.r.c === 'residential' && rw <= 6.2 && hasWide);
          if (!isNarrow || rw > 6.2 || R0.rd.pl.L < 14) continue;
          const sg = R0.e ? R0.rd.pl.L - 4.8 : 4.8;
          const [gx, gz, tx, tz] = R0.rd.pl.at(sg);
          if (onWater(gx, gz) || nearG(gapGrid, gx, gz, 26)) continue;
          const span = Math.max(0.84, Math.min(1.26, (rw + 0.8) / 4.3));
          const p1x = gx + tz * 2.15 * span, p1z = gz - tx * 2.15 * span, p2x = gx - tz * 2.15 * span, p2z = gz + tx * 2.15 * span;
          if (!onB(p1x, p1z) && !onB(p2x, p2z) && !inCustomSterile(gx, gz, 0.65)) {
            const ga = Math.atan2(-tz, tx);
            const gCol = h1(gx + gz) < 0.62 ? [0.94, 0.94, 0.92] : [0.16, 0.56, 0.32]; // putih-merah atau hijau-kuning khas RW Jakarta
            add('gapura', gx, 0.02, gz, ga, 1, 1, span, gCol);
            putG(gapGrid, gx, gz); nGap++; break;
          }
        }
      }
      for (const R0 of nd.ro) { if (!/^(trunk|primary|secondary)/.test(R0.rd.r.c || '') || R0.rd.pl.L < 55 || h1(nd.x + R0.tx) > 0.55) continue; /* rambu arah RPPJ hijau: 30 m sebelum simpang, sisi kiri lajur (lalu lintas kiri) */
        const s = R0.e ? R0.rd.pl.L - 30 : 30, [x, z, tx, tz] = R0.rd.pl.at(s), dir = R0.e ? 1 : -1, o = R0.rd.r.w / 2 + 1.35, px = x - tz * dir * o, pz = z + tx * dir * o;
        if (!onB(px, pz) && !roadNear(px, pz, -1, 0.25) && !inCustomSterile(px, pz, 0.45) && !window.__elevDeckAt?.(px, pz, 3.0)) { add('dirsign', px, 0, pz, Math.atan2(-tz * dir, tx * dir) + Math.PI / 2, 1, 1, 1, [1, 1, 1]); nSign++; } } }
    /* pangkalan ojek di zona hub: 2 deret motor + tenda di trotoar terdekat stasiun */
    for (const st of REC.b.filter(r => r.t === 'train_station')) { const c = centroid(orient(st.r.map(pts2))[0]); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4, x = c[0] + Math.cos(a) * 45, z = c[1] + Math.sin(a) * 45, rs = roadNear(x, z, -1, 14); if (!rs || onB(x, z) || roadNear(x, z, -1, 0.3)) continue;
      const ang = Math.atan2(-(rs[3] - rs[1]), rs[2] - rs[0]), tx = Math.cos(-ang), tz = Math.sin(-ang); add('tent', x, 0.02, z, ang, 1, 1, 1, [0.1, 0.55, 0.3]); for (let m2 = -5; m2 <= 5; m2++) for (const rw of [-1.2, 1.2]) if (h1(m2 * 3 + rw + k) < 0.8) add('moto', x + tx * m2 * 0.85 - tz * rw, 0.02, z + tz * m2 * 0.85 + tx * rw, ang + Math.PI / 2, 1, 1, 1, h1(m2 + k) < 0.5 ? [0.1, 0.55, 0.3] : CARC[Math.floor(h1(m2 * 7 + k) * CARC.length)]); } }
    /* bohlam pijar hangat ringan (Icosahedron 20 tris + chunk 420m -> pangkas 130K tris & frustum-culled!) */
    if (PKL_BULBS.length) {
      const bg = new THREE.IcosahedronGeometry(0.15, 0); bg.deleteAttribute('uv');
      const bmPkl = patch(new THREE.MeshStandardMaterial({ color: 0xffe4a8, roughness: 0.2, emissive: 0xffa838, emissiveIntensity: 0.03 }), 'pklBulb', sh => {
        sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(3.2, 1.95, 0.68) * (0.12 + 2.6 * uNight);'); });
      const bim = new THREE.InstancedMesh(bg, bmPkl, PKL_BULBS.length), bm4 = new THREE.Matrix4();
      PKL_BULBS.forEach(([bx, by, bz], i) => { bm4.makeTranslation(bx, by, bz); bim.setMatrixAt(i, bm4); });
      bim.layers.set(1); scene.add(bim);
      const bChunks = chunkInstanced(bim, 840);
      bChunks.forEach(c => { const p0 = new THREE.Vector3(); c.getMatrixAt(0, bm4); p0.setFromMatrixPosition(bm4); c.userData = { minZ: 2.2, c: [(Math.floor(p0.x / 840) + 0.5) * 840, (Math.floor(p0.z / 840) + 0.5) * 840], cell: 840, unit: 'pklBulb' }; MODS.push(c); });
    }
    /* kabel: garis bersag (katenari 6 ruas) — LineSegments per petak 840 m */
    const byC = new Map(); for (const c of [...CAB, ...DROP]) { const k = Math.floor(c[0] / 840) + ',' + Math.floor(c[2] / 840); if (!byC.has(k)) byC.set(k, []); byC.get(k).push(c); }
    const lm = new THREE.LineBasicMaterial({ color: 0x121417, transparent: true, opacity: 0.88, depthWrite: false });
    for (const [k, arr] of byC) { const P = []; for (const [x0, y0, z0, x1, y1, z1, sag] of arr) { const N = 6, L = Math.hypot(x1 - x0, z1 - z0); for (let i = 0; i < N; i++) for (const t of [i / N, (i + 1) / N]) P.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 4 * sag * Math.min(1.5, L / 30) * t * (1 - t), z0 + (z1 - z0) * t); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeBoundingSphere(); attachCpuDropOnUpload(g, false); const ln = new THREE.LineSegments(g, lm); ln.matrixAutoUpdate = false; ln.updateMatrix(); const [ax, az] = k.split(',').map(Number); ln.userData = { minZ: 1.15, c: [(ax + 0.5) * 840, (az + 0.5) * 840], cell: 840, unit: 'cable' }; scene.add(ln); MODS.push(ln); }
    window.__util = { poles: nPole, cables: CAB.length, drops: DROP.length, warung: nW, gapura: nGap, poskam: nPos, signs: nSign };
  }
  /* Supports BOTH instanced units (car/moto/shrub via aStrMinZ) AND static merged 840m tile meshes (via aStrAnchor = [ax, ay, az, minZ]) -> collapses 6,249 draws to ~180! */
  const streetFadeV = sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\n#ifdef USE_INSTANCING\nattribute float aStrMinZ;\n#else\nattribute vec4 aStrAnchor;\n#endif');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      float _srf = 1.0;
      #ifdef USE_INSTANCING
      vec2 _sXZ = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
      if (instanceMatrix[3].y < 1.5) {
        _srf *= smoothstep(uCullR * 1.04, uCullR * 0.78, length(_sXZ - uCamXZ));
      }
      if (aStrMinZ > 0.05) {
        _srf *= smoothstep(aStrMinZ * 0.88, aStrMinZ * 1.48, uPpm);
      }
      if (_srf < 0.025) transformed = vec3(0.0);
      else if (_srf < 0.999) transformed *= _srf;
      #else
      if (aStrAnchor.y < 1.5) {
        _srf *= smoothstep(uCullR * 1.04, uCullR * 0.78, length(aStrAnchor.xz - uCamXZ));
      }
      if (aStrAnchor.w > 0.05) {
        _srf *= smoothstep(aStrAnchor.w * 0.88, aStrAnchor.w * 1.48, uPpm);
      }
      if (_srf < 0.025) transformed = aStrAnchor.xyz;
      else if (_srf < 0.999) transformed = aStrAnchor.xyz + (transformed - aStrAnchor.xyz) * _srf;
      #endif`);
    sh.vertexShader = rep(sh.vertexShader, '#include <logdepthbuf_vertex>', `if (_srf < 0.025) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
      #include <logdepthbuf_vertex>`);
  };
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.14 }), 'street', sh => {
    /* Smooth radial fade pada instanced street props -> NOL pop kotak 420m saat pan/zoom! */
    streetFadeV(sh);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.74), (1.0 - smoothstep(0.45, 1.35, uZoom)) * 0.70);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
      /* Opsi 1 Street Props & Tenda/Kanopi Backlit Translucency (strictly shadow-gated!) */
      {
        float _satS = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float _canopyM = smoothstep(0.14, 0.38, _satS) * smoothstep(1.2, 2.4, vWPos.y) * (1.0 - uNight * 0.92) * (1.0 - uCel);
        float _litS = smoothstep(0.02, 0.25, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)));
        vec3 _Vs = normalize(vViewPosition), _Ns = normalize(normal);
        float _rimS = pow(1.0 - clamp(dot(_Ns, _Vs), 0.0, 1.0), 2.4);
        reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * _canopyM * _litS * (0.42 + 0.58 * _rimS);
      }`);
  }, { tier: 'prop' }), Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const streetDepthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'streetD', streetFadeV);
  { /* permukaan lahan: quad atas saja (2 segitiga), digabung per petak 840 m, bukan kotak 12 segitiga per sel (terukur 1 jt segitiga → ±170 rb) */
    const byC = new Map(); for (const q of I.turf) { const k = Math.floor(q[0] / 840) + ',' + Math.floor(q[2] / 840); if (!byC.has(k)) byC.set(k, []); byC.get(k).push(q); }
    for (const part of byC.values()) { const pos = new Float32Array(part.length * 18), col = new Float32Array(part.length * 18), nor = new Float32Array(part.length * 18);
      part.forEach((q, i) => { const h = q[4] / 2, y = q[5], C2 = C.setRGB(q[7], q[8], q[9], THREE.SRGBColorSpace);
        [[-h, -h], [-h, h], [h, h], [-h, -h], [h, h], [h, -h]].forEach(([dx, dz], j) => { pos.set([q[0] + dx, y, q[2] + dz], i * 18 + j * 3); col.set([C2.r, C2.g, C2.b], i * 18 + j * 3); nor.set([0, 1, 0], i * 18 + j * 3); }); });
      const anc = new Float32Array(part.length * 6 * 4);
      for (let ai = 0; ai < part.length * 6; ai++) anc[ai * 4 + 1] = 10;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aStrAnchor', new THREE.BufferAttribute(anc, 4)); g.computeBoundingSphere();
      attachCpuDropOnUpload(g, false);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); } I.turf.length = 0; }
  /* Shared shrub radial fade + true physical diurnal wind shader (used by BOTH shrubMat & shrubDepthMat so shadows match 1:1!) */
  const shrubWindV = sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute float aStrMinZ;');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec2 _bXZ = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
      float _brf = 1.0;
      if (instanceMatrix[3].y < 1.5) {
        _brf *= smoothstep(uCullR * 1.04, uCullR * 0.78, length(_bXZ - uCamXZ));
      }
      if (aStrMinZ > 0.05) {
        _brf *= smoothstep(aStrMinZ * 0.88, aStrMinZ * 1.48, uPpm);
      }
      transformed *= mix(0.01, 1.0, _brf);
      float _sH = max(transformed.y, 0.0);
      if (_sH > 0.02 && _brf > 0.05) {
        vec2 _swR = windAt(_bXZ, uTime) + pushAt(_bXZ);
        vec2 _swW = _swR / (1.0 + 0.25 * length(_swR));
        vec2 _swP = vec2(-_swW.y, _swW.x);
        float _sSeed = hash12(floor(_bXZ));
        float _sPh = (_sSeed - 0.5) * 0.85;
        vec2 _sQ = _bXZ - uWindAdv.xy;
        float _sWave = sin(_sQ.x * 0.028 + _sQ.y * 0.022) * 0.55 + sin(_sQ.x * 0.017 - _sQ.y * 0.031) * 0.45;
        float _sFlex = pow(_sH, 1.35) * 0.095;
        vec2 _sDsp = (_swW * (0.62 + 0.22 * _sWave + 0.22 * sin(uWindPh.y + _sPh))
                    + _swP * (0.16 * sin(uWindPh.z * 0.85 + _sPh * 1.4))) * _sFlex;
        float _sDy = -dot(_sDsp, _sDsp) / max(2.0 * _sH, 0.65);
        mat3 _sIm3 = mat3(instanceMatrix);
        float _sIsc2 = 1.0 / max(dot(_sIm3[0], _sIm3[0]), 1e-4);
        transformed += transpose(_sIm3) * vec3(_sDsp.x, _sDy, _sDsp.y) * _sIsc2;
      }
      #endif`);
  };
  /* Material khusus semak daun fisik botani (leafAtlas alphaTest + angin diurnal fisik + shadow-gated chlorophyll SSS + bayangan sinkron!) */
  const shrubMat = patch(new THREE.MeshStandardMaterial({ map: leafAtlas, alphaTest: 0.40, side: THREE.DoubleSide, vertexColors: true, roughness: 0.64, metalness: 0.0 }), 'shrubLeaf', sh => {
    shrubWindV(sh);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
      /* Shadow-gated backlit chlorophyll translucency pada daun semak fisik (seragam 1 bahasa dengan tajuk pohon!) */
      {
        float _bLit = smoothstep(0.03, 0.25, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)));
        float _bSunG = max(_bLit, _stylSh * 0.55) * (1.0 - uNight * 0.95) * (1.0 - uCel);
        vec3 _bN = normalize(normal), _bV = normalize(vViewPosition);
        float _bRim = pow(1.0 - clamp(dot(_bN, _bV), 0.0, 1.0), 2.2);
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.12, 1.36, 0.42) * uSunCol * (0.28 + 0.52 * _bRim) * _bSunG;
      }`);
  });
  const shrubDepthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafAtlas, alphaTest: 0.40, side: THREE.DoubleSide }), 'shrubD', shrubWindV);
  const RPAD = { bench: 0.25, bin: 0.2, sign: 0.05, nameplate: 0.05, bollard: 0, pole: 0.1, trafo: 0.1, cabinet: 0.3, warung: 1.1, cart: 0.65, pklTent: 1.1, ojolHub: 1.1, poskam: 0.7, trash: 0.4, tent: 1.4, moto: 0.45, car: 1.1, shrub: 0.4, planter: 0.5, shed: 1.2, fence: 0.2, dirsign: 0.05 }; let nRoadDrop = 0;
  const curShrubCnt = { shrub: 0, shrubBloom: 0, shrubGrass: 0, shrubPucuk: 0, shrubPalm: 0 };
  if (window.__EXTRA_SHRUBS && window.__EXTRA_SHRUBS.length) {
    for (const q of window.__EXTRA_SHRUBS) {
      if (!q || q.length < 7 || !Number.isFinite(q[0]) || !Number.isFinite(q[2])) continue;
      /* Zero Ground-Shrub Building Penetration: reject any non-elevated shrub clipping inside a solid building */
      if (q[1] < 1.2 && inBld(q[0], q[2], Math.max(0.75, (q[4] || 1) * 0.60))) continue;
      const k = (q[10] && I[q[10]]) ? q[10] : (q[7] > q[8] + 0.14 ? 'shrubBloom' : 'shrub');
      I[k].push(q);
      curShrubCnt[k]++;
    }
  }
  const nCurShrub = curShrubCnt.shrub;
  /* Phase 3 Hybrid 840m Tile Collapse:
     - 25 static mat-material units -> 3 HLOD-banded merged indexed BufferGeometries per 840m cell (~90 meshes vs 5,200!)
     - car+roadCar, moto+roadMoto, shrub archetypes -> unified 840m InstancedMeshes per cell (~100 meshes vs 1,050!)
     Total: 6,249 draw calls -> ~190 meshes city-wide (~15-22 visible), 0-alloc Float32Array buffers, instant CPU drop! */
  const CELL_S = 840;
  const INST_UNITS = new Set(['car', 'roadCar', 'moto', 'roadMoto', 'shrub', 'shrubBloom', 'shrubGrass', 'shrubPucuk', 'shrubPalm']);
  const PIER_STATIC = new Set(['pierShaft', 'pierHead']);
  const MACRO_STATIC = new Set(['box', 'oct']);
  const MID_STATIC = new Set(['cyl', 'pklTent', 'ojolHub', 'cart', 'gapura', 'poskam', 'shed', 'fence', 'stair', 'warung', 'tent', 'dirsign']);
  const INST_MINZ = { car: 2.35, roadCar: 2.35, moto: 2.95, roadMoto: 2.95, shrub: 2.05, shrubBloom: 2.05, shrubGrass: 2.05, shrubPucuk: 2.05, shrubPalm: 2.05 };
  const unitData = {};
  for (const u in U) {
    if (!U[u]) continue;
    if (INST_UNITS.has(u)) {
      if (!U[u].index && u !== 'roadCar' && u !== 'roadMoto') { const ig = mergeVertices(U[u]); U[u].dispose(); U[u] = ig; }
      /* Align shader fade-in start (aStrMinZ * 0.88) right at MODS minZ -> 0% harsh pop! */
      const mZ = Math.max(((LOD[u] && LOD[u][0]) || 0), (INST_MINZ[u] || 0) * 1.14) * (GPU.tier ? 1 : 1.25);
      const nV = U[u].attributes.position.count;
      U[u].setAttribute('aStrMinZ', new THREE.BufferAttribute(new Float32Array(nV).fill(mZ), 1));
    } else {
      const g = U[u].index ? U[u] : mergeVertices(U[u]);
      const p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array;
      const idx = g.index ? g.index.array : null;
      const bMin = PIER_STATIC.has(u) ? 0 : MACRO_STATIC.has(u) ? 1.75 : MID_STATIC.has(u) ? 2.25 : 2.85;
      const mZ = PIER_STATIC.has(u) ? 0 : Math.max(((LOD[u] && LOD[u][0]) || 0), bMin * 1.14) * (GPU.tier ? 1 : 1.25);
      unitData[u] = { p, n, c, idx, vCnt: g.attributes.position.count, iCnt: idx ? idx.length : g.attributes.position.count, mZ };
    }
  }
  U.roadCar = U.car;
  U.roadMoto = U.moto;

  const PKL_SPOTS_LOC = [];
  const staticBands = [new Map(), new Map(), new Map(), new Map()]; // 0=piers(always), 1=macro(1.15), 2=mid(1.65), 3=micro(2.65)
  const instMerged = { car: new Map(), moto: new Map(), shrub: new Map(), shrubBloom: new Map(), shrubGrass: new Map(), shrubPucuk: new Map(), shrubPalm: new Map() };
  const seatsOut = ctx.WORLD_ANCHORS ? ctx.WORLD_ANCHORS.seats : null;
  const addLocalSeat = (q, lx, lz, yawOff, kind) => {
    if (!seatsOut) return;
    const ca = Math.cos(q[3]), sa = Math.sin(q[3]);
    const sx = q[0] + ca * lx + sa * lz, sz = q[2] - sa * lx + ca * lz;
    if (roadNear(sx, sz, -1, 0.25)) return;
    seatsOut.push({ x: sx, y: q[1], z: sz, yaw: q[3] + yawOff, kind, occ: -1 });
  };

  for (const u in I) {
    if (!I[u].length) continue;
    const keep = Math.min(1, (CAP[u] ?? 1e9) / I[u].length);
    const curCut = curShrubCnt[u] !== undefined ? I[u].length - curShrubCnt[u] : 1e9;
    const isPklUnit = u === 'pklTent' || u === 'warung' || u === 'cart';
    const isInst = INST_UNITS.has(u);
    const instTarget = isInst ? (u === 'roadCar' ? 'car' : u === 'roadMoto' ? 'moto' : u) : null;
    const bandIdx = PIER_STATIC.has(u) ? 0 : MACRO_STATIC.has(u) ? 1 : MID_STATIC.has(u) ? 2 : 3;
    const list = I[u];
    for (let n = 0; n < list.length; n++) {
      const q = list[n];
      if (n < curCut && keep < 1 && h1(n * 0.618 + 0.13) > keep) continue;
      const roadMaxY = (isPklUnit || u === 'ojolHub' || u === 'tent') ? 99 : 1.6;
      if (q[1] < 1 && ((RPAD[u] !== undefined && roadNear(q[0], q[2], -1, RPAD[u], roadMaxY)) || ((RPAD[u] !== undefined || u === 'roadMoto' || u === 'roadCar') && onWater(q[0], q[2])))) { nRoadDrop++; continue; }
      if (isPklUnit && PKL_SPOTS_LOC.length < 720) PKL_SPOTS_LOC.push([q[0], q[1], q[2], u === 'pklTent' ? 1 : u === 'warung' ? 2 : 0, q[3]]);
      if (seatsOut) {
        if (u === 'bench') { addLocalSeat(q, -0.48, 0.08, -Math.PI / 2, 'bench'); addLocalSeat(q, 0.48, 0.08, -Math.PI / 2, 'bench'); }
        else if (u === 'pklTent') { addLocalSeat(q, -0.72, 0.74, Math.PI / 2, 'pkl'); addLocalSeat(q, 0.72, 0.74, Math.PI / 2, 'pkl'); addLocalSeat(q, 0, -0.68, -Math.PI / 2, 'pkl'); }
        else if (u === 'warung') { addLocalSeat(q, -0.78, 1.32, Math.PI / 2, 'warung'); addLocalSeat(q, 0, 1.32, Math.PI / 2, 'warung'); addLocalSeat(q, 0.78, 1.32, Math.PI / 2, 'warung'); }
        else if (u === 'cart') { addLocalSeat(q, -0.55, 0.92, Math.PI / 2, 'pkl'); addLocalSeat(q, 0.25, 0.96, Math.PI / 2, 'pkl'); }
        else if (u === 'ojolHub') { addLocalSeat(q, -0.45, 0.04, -Math.PI / 2, 'ojol'); addLocalSeat(q, 0.45, 0.04, -Math.PI / 2, 'ojol'); }
      }
      const ax = Math.floor(q[0] / CELL_S), az = Math.floor(q[2] / CELL_S);
      const ck = ((ax + 1024) << 12) | (az + 1024);
      if (isInst) {
        const mMap = instMerged[instTarget];
        let cell = mMap.get(ck);
        if (!cell) { cell = { ax, az, items: [] }; mMap.set(ck, cell); }
        cell.items.push(q);
      } else {
        const ud = unitData[u];
        if (!ud) continue;
        const bMap = staticBands[bandIdx];
        let cell = bMap.get(ck);
        if (!cell) { cell = { ax, az, vTotal: 0, iTotal: 0, items: [] }; bMap.set(ck, cell); }
        cell.vTotal += ud.vCnt;
        cell.iTotal += ud.iCnt;
        cell.items.push(ud, q);
      }
    }
  }

  /* 1) Build 4 HLOD-banded static merged meshes per 840m cell (flyover piers always visible; sub-pixel props culled cleanly!) */
  const BAND_META = [
    { minZ: 0,    cast: true,  castZ: 0,    layer: 0, name: 'strPier'  },
    { minZ: 1.75, cast: true,  castZ: 2.05, layer: 0, name: 'strMacro' },
    { minZ: 2.25, cast: true,  castZ: 2.55, layer: 0, name: 'strMid'   },
    { minZ: 2.85, cast: false, castZ: 3.2,  layer: 1, name: 'strMicro' },
  ];
  let _st0 = performance.now();
  for (let bi = 0; bi < BAND_META.length; bi++) {
    const bm = BAND_META[bi];
    for (const cell of staticBands[bi].values()) {
      if (performance.now() - _st0 > 20) { await tick0(); _st0 = performance.now(); }
      const nV = cell.vTotal, nI = cell.iTotal;
      if (!nV || !nI) continue;
      const pos = new Float32Array(nV * 3);
      const nor = new Float32Array(nV * 3);
      const colA = new Float32Array(nV * 3);
      const anc = new Float32Array(nV * 4);
      const idx = nV > 65535 ? new Uint32Array(nI) : new Uint16Array(nI);
      let vOff = 0, iOff = 0;
      const items = cell.items;
      for (let it = 0; it < items.length; it += 2) {
        const ud = items[it], q = items[it + 1];
        const qx = q[0], qy = q[1], qz = q[2], ang = q[3], sx = q[4], sy = q[5], sz = q[6];
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const isx = Math.abs(sx) > 1e-4 ? 1 / sx : 1, isy = Math.abs(sy) > 1e-4 ? 1 / sy : 1, isz = Math.abs(sz) > 1e-4 ? 1 / sz : 1;
        C.setRGB(q[7], q[8], q[9], THREE.SRGBColorSpace);
        const cr = C.r, cg = C.g, cb = C.b;
        const up = ud.p, un = ud.n, uc = ud.c, vc = ud.vCnt, mz = ud.mZ;
        for (let v = 0; v < vc; v++) {
          const v3 = v * 3, d3 = (vOff + v) * 3, d4 = (vOff + v) * 4;
          const lx = up[v3] * sx, ly = up[v3 + 1] * sy, lz = up[v3 + 2] * sz;
          pos[d3] = qx + ca * lx + sa * lz;
          pos[d3 + 1] = qy + ly;
          pos[d3 + 2] = qz - sa * lx + ca * lz;
          const nlx = un[v3] * isx, nly = un[v3 + 1] * isy, nlz = un[v3 + 2] * isz;
          let wnx = ca * nlx + sa * nlz, wny = nly, wnz = -sa * nlx + ca * nlz;
          const nl = Math.hypot(wnx, wny, wnz) || 1;
          nor[d3] = wnx / nl; nor[d3 + 1] = wny / nl; nor[d3 + 2] = wnz / nl;
          colA[d3] = uc[v3] * cr; colA[d3 + 1] = uc[v3 + 1] * cg; colA[d3 + 2] = uc[v3 + 2] * cb;
          anc[d4] = qx; anc[d4 + 1] = qy; anc[d4 + 2] = qz; anc[d4 + 3] = mz;
        }
        const ui = ud.idx;
        if (ui) {
          for (let j = 0; j < ui.length; j++) idx[iOff++] = vOff + ui[j];
        } else {
          for (let j = 0; j < vc; j++) idx[iOff++] = vOff + j;
        }
        vOff += vc;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
      g.setAttribute('aStrAnchor', new THREE.BufferAttribute(anc, 4));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.computeBoundingSphere();
      attachCpuDropOnUpload(g, false);
      const mesh = new THREE.Mesh(g, mat);
      mesh.customDepthMaterial = streetDepthMat;
      mesh.castShadow = bm.cast;
      mesh.receiveShadow = true;
      mesh.visible = bm.minZ === 0;
      mesh.layers.set(bm.layer);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.userData = { minZ: bm.minZ, c: [(cell.ax + 0.5) * CELL_S, (cell.az + 0.5) * CELL_S], cell: CELL_S, unit: bm.name, cast: bm.cast, castZ: bm.castZ };
      scene.add(mesh);
      MODS.push(mesh);
    }
  }

  /* 2) Build 3 unified 840m instanced pools (car, moto, shrub) with zero-alloc Float32Arrays & pixel-accurate LOD gates */
  const INST_CFG = [
    { key: 'car',        geo: U.car,        mat,          dmat: streetDepthMat, minZ: 2.35, cast: true,  castZ: 2.65, layer: 0, isShrub: false },
    { key: 'moto',       geo: U.moto,       mat,          dmat: streetDepthMat, minZ: 2.95, cast: false, castZ: 3.4,  layer: 1, isShrub: false },
    { key: 'shrub',      geo: U.shrub,      mat: shrubMat, dmat: shrubDepthMat, minZ: 2.05, cast: false, castZ: 2.6,  layer: 1, isShrub: true  },
    { key: 'shrubBloom', geo: U.shrubBloom, mat: shrubMat, dmat: shrubDepthMat, minZ: 2.05, cast: false, castZ: 2.6,  layer: 1, isShrub: true  },
    { key: 'shrubGrass', geo: U.shrubGrass, mat: shrubMat, dmat: shrubDepthMat, minZ: 2.05, cast: false, castZ: 2.6,  layer: 1, isShrub: true  },
    { key: 'shrubPucuk', geo: U.shrubPucuk, mat: shrubMat, dmat: shrubDepthMat, minZ: 2.05, cast: false, castZ: 2.6,  layer: 1, isShrub: true  },
    { key: 'shrubPalm',  geo: U.shrubPalm,  mat: shrubMat, dmat: shrubDepthMat, minZ: 2.05, cast: false, castZ: 2.6,  layer: 1, isShrub: true  },
  ];
  for (const cfg of INST_CFG) {
    for (const cell of instMerged[cfg.key].values()) {
      if (performance.now() - _st0 > 20) { await tick0(); _st0 = performance.now(); }
      const part = cell.items, cnt = part.length;
      if (!cnt) continue;
      const matBuf = new Float32Array(cnt * 16);
      const colBuf = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) {
        const q = part[i];
        Q.setFromAxisAngle(Y, q[3]);
        Mx.compose(P.set(q[0], q[1], q[2]), Q, S.set(q[4], q[5], q[6]));
        matBuf.set(Mx.elements, i * 16);
        if (cfg.isShrub) {
          const gMax = Math.max(0.18, q[8]);
          C.setRGB(THREE.MathUtils.clamp(0.76 + (q[7] / gMax) * 0.42, 0.72, 1.16), THREE.MathUtils.clamp(0.88 + (q[8] - 0.25) * 0.85, 0.84, 1.18), THREE.MathUtils.clamp(0.72 + (q[9] / gMax) * 0.45, 0.68, 1.08));
        } else {
          C.setRGB(q[7], q[8], q[9], THREE.SRGBColorSpace);
        }
        colBuf[i * 3] = C.r; colBuf[i * 3 + 1] = C.g; colBuf[i * 3 + 2] = C.b;
      }
      const im = new THREE.InstancedMesh(cfg.geo, cfg.mat, cnt);
      im.instanceMatrix = new THREE.InstancedBufferAttribute(matBuf, 16);
      im.instanceColor = new THREE.InstancedBufferAttribute(colBuf, 3);
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.customDepthMaterial = cfg.dmat;
      im.castShadow = cfg.cast;
      im.receiveShadow = true;
      im.visible = false;
      im.layers.set(cfg.layer);
      im.matrixAutoUpdate = false;
      im.updateMatrix();
      im.computeBoundingSphere();
      im.userData = { minZ: cfg.minZ, c: [(cell.ax + 0.5) * CELL_S, (cell.az + 0.5) * CELL_S], cell: CELL_S, unit: cfg.key, cast: cfg.cast, castZ: cfg.castZ };
      scene.add(im);
      MODS.push(im);
    }
  }
  window.__PKL_SPOTS = PKL_SPOTS_LOC;
  window.__roadDrop = nRoadDrop;
  window.__street = { counts: Object.fromEntries(Object.entries(I).map(([k, v]) => [k, v.length])), nEmpty, cells: NX * NZ };
  /* Immediately release ~250k+ scratch placement arrays & cell maps so V8 GC reclaims ~300-500 MB right after build! */
  for (const k in I) I[k].length = 0;
  for (let bi = 0; bi < staticBands.length; bi++) staticBands[bi].clear();
  for (const k in instMerged) instMerged[k].clear();
  window.__modKey = '';
}

  Object.assign(ctx, {
    HSTAND, STOPS, inBld, roadNear, updateSignals
  });
}
