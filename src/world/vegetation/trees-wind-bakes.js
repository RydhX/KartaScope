import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CEL_TREE_GLSL } from '../../shaders/cel-shaders.js';
import {
  WALL_CLEARANCE_M,
  computeTreeInstanceScale,
  effectiveCrownRadius,
  signedDistToPolygonWithHoles,
  resolveTreeBuildingClearance,
} from './tree-clearance.js';

export async function initVegetationAndBakes(ctx) {
  const {
    Buckets, CFG, DRIVE_ANY, DX, FT, GLSL_COMMON, GPU, GREEN, HALTE_OSM, ISTANA_PLAZAS, JPO_CLEAR, LAMPS, LENGGANG, LENGGANG_IDS, LK, LMK, MA_PLAZAS, MOBILE, MODB, NON_GREEN, OCC, ORN, PICK, PL, Qd, RAILPL, REC, ROADS, SD, SIDEWALK, SW, SX0, SX1, SZ0, SZ1, T3, U, WATERP, WF, addFeat, areaR, centroid, chunkInstanced, colorize, flatPoly, goldM, hj, hoverable, inRing, insetRing, lampLM, loaderSet, mulberry, orient, patch, pts2, renderer, rep, scene, setMeta, stoneLM, tick0, waterMat, windAt
  } = ctx;
loaderSet('Menumbuhkan pohon…', 0.52); await tick0();
const _vp = {}, _vpM = (k, t0) => { _vp[k] = Math.round(performance.now() - t0); };
let _vpt = performance.now();
const ATLAS_N = 10, CELL = Math.min(CFG.atlas, Math.floor((renderer.capabilities.maxTextureSize || 4096) / ATLAS_N)), C0 = 256; // 10 sel atlas botani (termasuk Ketapang Kencana, Bambu, Tabebuya Kuning, & Flamboyan)
const leafAtlas = (() => {
  const cv = document.createElement('canvas'); cv.width = CELL * ATLAS_N; cv.height = CELL; const g = cv.getContext('2d', { willReadFrequently: true }), rnd = mulberry(4242); g.scale(CELL / C0, CELL / C0);
  const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
  // daun tropis Jakarta realistis (zaitun tua, hijau rimba berdebu, tanpa hijau stabilo plastik)
  const leaf = (x, y, len, wid, ang, H, S, Lt, opt = {}) => {
    const under = rnd() < (opt.under ?? 0.22), old = rnd() < 0.035, h = old ? H - 36 : H, sat = under ? S * 0.62 : S, l = under ? Lt + 7 : Lt;
    g.save(); g.translate(x, y); g.rotate(ang); const bend = (rnd() - 0.5) * wid * 0.5;
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(wid * 1.05, len * 0.25, wid * 0.7 + bend, len * 0.8, bend * 0.3, len); g.bezierCurveTo(-wid * 0.7 + bend, len * 0.8, -wid * 1.05, len * 0.25, 0, 0); g.closePath();
    const gr = g.createLinearGradient(-wid, 0, wid, len); gr.addColorStop(0, hsl(h, sat, l - 5)); gr.addColorStop(0.55, hsl(h + 3, sat + 2, l + 2)); gr.addColorStop(1, hsl(h + 5, sat, l - 2));
    g.fillStyle = gr; g.fill(); g.lineWidth = 0.7; g.strokeStyle = hsl(h, sat, l - 12, 0.45); g.stroke();
    if (!under && !opt.noSheen) { g.save(); g.clip(); g.fillStyle = 'rgba(245,242,225,0.09)'; g.beginPath(); g.ellipse(wid * 0.25, len * 0.42, wid * 0.32, len * 0.3, 0.15, 0, 7); g.fill(); g.restore(); }
    if (opt.rib !== false && len > 12) { g.strokeStyle = hsl(h + 8, sat * 0.65, l + 10, 0.6); g.lineWidth = Math.max(0.6, wid * 0.09); g.beginPath(); g.moveTo(0, 1); g.quadraticCurveTo(bend * 0.2, len * 0.5, bend * 0.3, len * 0.94); g.stroke();
      g.lineWidth = 0.45; g.strokeStyle = hsl(h + 8, sat * 0.55, l + 8, 0.32); for (let k = 1; k < 6; k++) { const t = k / 6.5, yy = len * t, ww = wid * Math.sin(Math.PI * Math.min(1, t * 1.2)) * 0.8;
        for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(bend * 0.2 * t, yy); g.quadraticCurveTo(sd * ww * 0.5, yy + len * 0.05, sd * ww, yy + len * 0.12); g.stroke(); } } }
    g.restore(); };
  const twig = (x0, y0, x1, y1, w) => { g.strokeStyle = 'rgba(64,49,35,0.95)'; g.lineCap = 'round'; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + (rnd() - 0.5) * 20, (y0 + y1) / 2, x1, y1); g.stroke(); };
  const disk = (cx, cy, R) => { const a = rnd() * 6.283, r = R * Math.sqrt(rnd()); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9]; };
  // 0: daun lebar (angsana/ketapang/mahoni): hijau zaitun-rimba dalam, realistis seperti foto drone Jakarta
  const withCellInset = (ox, fn) => {
    g.save();
    g.beginPath(); g.rect(ox + 8, 8, C0 - 16, C0 - 16); g.clip();
    g.translate(ox + C0 * 0.5, C0 * 0.5); g.scale(0.92, 0.92); g.translate(-(ox + C0 * 0.5), -C0 * 0.5);
    fn();
    g.restore();
  };
  withCellInset(0, () => { const ox = 0, tips = []; for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i / 5 - 0.5) * 2.2 + (rnd() - 0.5) * 0.3, L = 70 + rnd() * 50, x1 = ox + 128 + Math.cos(a) * L, y1 = 250 + Math.sin(a) * L * 1.5; twig(ox + 128, 252, x1, y1, 2.2); tips.push([x1, y1, a]); }
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 62; i++) { const [x, y] = disk(ox + 128, 116, 106 - pass * 14), a = Math.atan2(y - 116, x - ox - 128) - Math.PI / 2 + (rnd() - 0.5) * 1.1;
      leaf(x, y, 20 + rnd() * 16, 7 + rnd() * 4, a, 94 + rnd() * 18, 36 + rnd() * 14, pass ? 32 + rnd() * 9 : 21 + rnd() * 6, { under: pass ? 0.18 : 0.05, noSheen: !pass }); } });
  // 1: daun majemuk halus (trembesi/beringin): rimbun gelap berdebu tropis
  withCellInset(C0, () => { const ox = C0; for (let i = 0; i < 5; i++) twig(ox + 128, 252, ox + 40 + rnd() * 176, 60 + rnd() * 80, 1.4);
    for (let i = 0; i < 72; i++) { const [x, y] = disk(ox + 128, 116, 100), a = rnd() * 6.28, n = 7 + (rnd() * 5 | 0), L = 26 + rnd() * 14, depth = i / 72;
      g.strokeStyle = 'rgba(78,68,38,0.6)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * L, y + Math.cos(a) * L); g.stroke();
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, px = x + Math.sin(a) * L * t, py = y + Math.cos(a) * L * t; for (const sd of [-1, 1]) leaf(px, py, 7.5 + rnd() * 3.2, 2.8, -a + sd * 1.25 + Math.PI, 88 + rnd() * 20, 26 + rnd() * 11, 17 + depth * 14 + rnd() * 5, { rib: false, noSheen: true, under: 0.14 }); } } });
  // 2: glodokan tiang: hijau zamrud gelap elegan
  withCellInset(C0 * 2, () => { const ox = C0 * 2; for (let i = 0; i < 72; i++) { const t = i / 72, x = ox + 36 + rnd() * 184, y = 14 + rnd() * 140; leaf(x, y, 46 + rnd() * 30, 4.5 + rnd() * 2, (rnd() - 0.5) * 0.45, 104 + rnd() * 14, 28 + rnd() * 10, 16 + t * 13 + rnd() * 4, { under: 0.1 }); } });
  // 3: pelepah palem: hijau zaitun alami
  withCellInset(C0 * 3, () => { const ox = C0 * 3; g.strokeStyle = 'rgb(112,102,60)'; g.lineWidth = 3; g.beginPath(); g.moveTo(ox + 128, 252); g.quadraticCurveTo(ox + 142, 130, ox + 128, 6); g.stroke();
    for (let k = 0; k < 52; k++) { const t = k / 52, y = 248 - t * 240, x = ox + 128 + Math.sin(t * 1.2) * 8, L = 72 * Math.sin(Math.PI * (0.15 + t * 0.85)) + 10;
      for (const sd of [-1, 1]) leaf(x, y, L, 3 + rnd(), sd * (1.95 - t * 0.45) + (rnd() - 0.5) * 0.12, 90 + rnd() * 14, 28 + rnd() * 10, 18 + rnd() * 11, { under: 0.1 }); } });
  // 4: tabebuya (pink lembut berbaur daun), 5: bungur (lavender lembut berbaur daun): natural, BUKAN gumpalan gulali neon
  for (const [cell, hue, sat] of [[4, 336, 38], [5, 284, 28]]) withCellInset(C0 * cell, () => { const ox = C0 * cell; for (let i = 0; i < 5; i++) twig(ox + 128, 252, ox + 40 + rnd() * 176, 70 + rnd() * 70, 2);
    for (let i = 0; i < 58; i++) { const [x, y] = disk(ox + 128, 122, 102); leaf(x, y, 18 + rnd() * 10, 6, rnd() * 6.28, 96, 28, 19 + rnd() * 8, { under: 0.15 }); }
    for (let i = 0; i < 110; i++) { const t = i / 110, [x, y] = disk(ox + 128, 116, 102), L = 50 + t * 18 + rnd() * 7, a0 = rnd() * 6.28, R = 5.4 + rnd() * 1.8;
      for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566, px = x + Math.cos(a) * R * 0.75, py = y + Math.sin(a) * R * 0.75, gr = g.createRadialGradient(x, y, 0.5, px, py, R);
        gr.addColorStop(0, hsl(hue + 14, sat - 6, Math.min(82, L + 12))); gr.addColorStop(1, hsl(hue + rnd() * 10 - 5, sat, L)); g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, R * 0.62, R * 0.46, a, 0, 7); g.fill(); }
      g.fillStyle = hsl(48, 55, 56); g.beginPath(); g.arc(x, y, 0.85, 0, 7); g.fill(); } });
  // 6: ketapang kencana (Terminalia mantaly): roset daun kecil rapat zaitun-zamrud bertingkat datar
  withCellInset(C0 * 6, () => { const ox = C0 * 6; for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283 + (rnd() - 0.5) * 0.25; twig(ox + 128, 128, ox + 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 92, 1.8); }
    for (let i = 0; i < 110; i++) { const [x, y] = disk(ox + 128, 128, 108), a = Math.atan2(y - 128, x - ox - 128) + (rnd() - 0.5) * 0.6;
      leaf(x, y, 13 + rnd() * 9, 5.2 + rnd() * 2.2, a, 98 + rnd() * 16, 38 + rnd() * 12, 23 + rnd() * 14, { rib: false, under: 0.16 }); } });
  // 7: bambu tropis: rumpun daun lanset ramping zaitun-keemasan
  withCellInset(C0 * 7, () => { const ox = C0 * 7; for (let i = 0; i < 7; i++) twig(ox + 128, 246, ox + 36 + rnd() * 184, 34 + rnd() * 90, 1.3);
    for (let i = 0; i < 92; i++) { const [x, y] = disk(ox + 128, 120, 104), a = -Math.PI * 0.5 + (rnd() - 0.5) * 2.4;
      leaf(x, y, 36 + rnd() * 22, 3.2 + rnd() * 1.4, a, 76 + rnd() * 18, 34 + rnd() * 12, 26 + rnd() * 15, { rib: false, under: 0.14 }); } });
  // 8: tabebuya kuning natural (kuning emas hangat berbaur daun hijau zaitun, bukan neon!)
  withCellInset(C0 * 8, () => { const ox = C0 * 8; for (let i = 0; i < 5; i++) twig(ox + 128, 252, ox + 42 + rnd() * 172, 68 + rnd() * 74, 2.0);
    for (let i = 0; i < 62; i++) { const [x, y] = disk(ox + 128, 122, 102); leaf(x, y, 18 + rnd() * 10, 6, rnd() * 6.28, 92, 28, 20 + rnd() * 8, { under: 0.15 }); }
    for (let i = 0; i < 115; i++) { const t = i / 115, [x, y] = disk(ox + 128, 116, 100), L = 48 + t * 18 + rnd() * 7, a0 = rnd() * 6.28, R = 5.6 + rnd() * 1.8;
      for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566, px = x + Math.cos(a) * R * 0.72, py = y + Math.sin(a) * R * 0.72;
        g.fillStyle = hsl(44 + rnd() * 8, 56 + rnd() * 10, L); g.beginPath(); g.ellipse(px, py, R * 0.62, R * 0.44, a, 0, 7); g.fill(); } } });
  // 9: flamboyan (Delonix regia): daun pakis halus + gugus bunga merah bata-jingga natural
  withCellInset(C0 * 9, () => { const ox = C0 * 9; for (let i = 0; i < 5; i++) twig(ox + 128, 252, ox + 40 + rnd() * 176, 65 + rnd() * 75, 1.8);
    for (let i = 0; i < 68; i++) { const [x, y] = disk(ox + 128, 120, 104); leaf(x, y, 15 + rnd() * 8, 4.2, rnd() * 6.28, 96, 30, 19 + rnd() * 8, { rib: false, under: 0.12 }); }
    for (let i = 0; i < 95; i++) { const [x, y] = disk(ox + 128, 112, 98), a0 = rnd() * 6.28, R = 5.2 + rnd() * 1.6;
      for (let k = 0; k < 5; k++) { const a = a0 + k * 1.2566, px = x + Math.cos(a) * R * 0.7, py = y + Math.sin(a) * R * 0.7;
        g.fillStyle = hsl(10 + rnd() * 14, 62 + rnd() * 10, 42 + rnd() * 14); g.beginPath(); g.ellipse(px, py, R * 0.58, R * 0.42, a, 0, 7); g.fill(); } } });
  /* Per-cell RGB alpha-dilation + DataTexture upload: prevents browser premultiplied-alpha canvas from zeroing dilated RGB -> zero dark fringe & zero inter-species mip bleed! */
  const W = cv.width, H = cv.height;
  const src = new Uint8Array(g.getImageData(0, 0, W, H).data.buffer);
  const rgb = new Uint8Array(src);
  const filled = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) if (src[p + 3] > 8) filled[i] = 1;
  const nextRgb = new Uint8Array(rgb);
  const nextFill = new Uint8Array(filled);
  for (let pass = 0; pass < 8; pass++) {
    for (let c = 0; c < ATLAS_N; c++) {
      const x0 = c * CELL, x1 = x0 + CELL;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = x0; x < x1; x++) {
          const idx = row + x;
          if (filled[idx]) continue;
          let sr = 0, sg = 0, sb = 0, cnt = 0;
          if (x > x0 && filled[idx - 1]) { const q = (idx - 1) * 4; sr += rgb[q]; sg += rgb[q + 1]; sb += rgb[q + 2]; cnt++; }
          if (x + 1 < x1 && filled[idx + 1]) { const q = (idx + 1) * 4; sr += rgb[q]; sg += rgb[q + 1]; sb += rgb[q + 2]; cnt++; }
          if (y > 0 && filled[idx - W]) { const q = (idx - W) * 4; sr += rgb[q]; sg += rgb[q + 1]; sb += rgb[q + 2]; cnt++; }
          if (y + 1 < H && filled[idx + W]) { const q = (idx + W) * 4; sr += rgb[q]; sg += rgb[q + 1]; sb += rgb[q + 2]; cnt++; }
          if (cnt > 0) {
            const q = idx * 4;
            nextRgb[q] = (sr / cnt) | 0; nextRgb[q + 1] = (sg / cnt) | 0; nextRgb[q + 2] = (sb / cnt) | 0;
            nextFill[idx] = 1;
          }
        }
      }
    }
    rgb.set(nextRgb); filled.set(nextFill);
  }
  /* Fill any remaining transparent pixels inside each cell with that cell's own alpha-weighted mean RGB (keeps alpha = 0). */
  for (let c = 0; c < ATLAS_N; c++) {
    const x0 = c * CELL, x1 = x0 + CELL;
    let ar = 0, ag = 0, ab = 0, aa = 0;
    for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) {
      const q = (y * W + x) * 4, al = src[q + 3];
      if (al > 8) { ar += src[q] * al; ag += src[q + 1] * al; ab += src[q + 2] * al; aa += al; }
    }
    const mr = aa > 0 ? (ar / aa) | 0 : 64, mg = aa > 0 ? (ag / aa) | 0 : 88, mb = aa > 0 ? (ab / aa) | 0 : 48;
    for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) {
      const idx = y * W + x;
      if (!filled[idx]) { const q = idx * 4; rgb[q] = mr; rgb[q + 1] = mg; rgb[q + 2] = mb; }
      rgb[idx * 4 + 3] = src[idx * 4 + 3];
    }
  }
  const t = new THREE.DataTexture(rgb, W, H, THREE.RGBAFormat);
  t.flipY = true; t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
})();

// spesifikasi spesies: proporsi + pola percabangan khas
const SPEC = [
  { name: 'angsana', H: 11, r: 0.34, trunk: 0.38, nP: 6, pElev: 0.62, pLen: 0.5, droop: 0.42, nS: 4, sLen: 0.55, nT: 3, cl: 1.55, cell: 0, flex: 1.0, bark: [0.40, 0.35, 0.30], tint: [1, 1, 1] },
  { name: 'trembesi', H: 12.5, r: 0.55, trunk: 0.3, nP: 6, pElev: 0.32, pLen: 0.85, droop: 0.12, nS: 5, sLen: 0.5, nT: 3, cl: 1.75, cell: 1, flex: 0.75, bark: [0.30, 0.25, 0.21], tint: [0.95, 1, 0.95] },
  { name: 'glodokan', H: 13, r: 0.22, trunk: 0.1, nP: 16, pElev: -0.35, pLen: 0.17, droop: 0.9, nS: 2, sLen: 0.6, nT: 0, cl: 1.05, cell: 2, flex: 0.65, bark: [0.36, 0.31, 0.26], tint: [0.92, 0.98, 0.9], column: true },
  { name: 'palem', H: 10, r: 0.24, palm: true, cell: 3, flex: 1.2, bark: [0.55, 0.49, 0.40] },
  { name: 'tabebuya', H: 9, r: 0.28, trunk: 0.4, nP: 4, pElev: 0.85, pLen: 0.48, droop: 0.15, nS: 3, sLen: 0.55, nT: 2, cl: 1.35, cell: 4, flex: 1.0, bark: [0.42, 0.38, 0.33], tint: [1, 1, 1] },
  { name: 'bungur', H: 9.5, r: 0.3, trunk: 0.38, nP: 4, pElev: 0.75, pLen: 0.5, droop: 0.2, nS: 3, sLen: 0.55, nT: 2, cl: 1.4, cell: 5, flex: 1.0, bark: [0.40, 0.36, 0.32], tint: [1, 1, 1] },
  /* spesies tambahan khas Jakarta (bentuk dari foto umum; parameter = interpretasi):
     beringin: batang gemuk, tajuk sangat lebar & rapat; mahoni: tajuk lonjong tegak (pohon peneduh jalan paling umum);
     ketapang: cabang mendatar bertingkat seperti pagoda; pisang: semu-batang pendek, pelepah lebar menjulang (pekarangan kampung) */
  { name: 'beringin', H: 13.5, r: 0.75, trunk: 0.24, nP: 8, pElev: 0.38, pLen: 0.78, droop: 0.22, nS: 5, sLen: 0.5, nT: 3, cl: 2.0, cell: 1, flex: 0.6, bark: [0.42, 0.39, 0.35], tint: [0.82, 0.92, 0.8] },
  { name: 'mahoni', H: 14, r: 0.36, trunk: 0.42, nP: 6, pElev: 0.95, pLen: 0.42, droop: 0.08, nS: 4, sLen: 0.5, nT: 2, cl: 1.5, cell: 0, flex: 0.9, bark: [0.36, 0.28, 0.22], tint: [0.88, 0.96, 0.86] },
  { name: 'ketapang', H: 10, r: 0.3, trunk: 0.1, nP: 12, pElev: 0.06, pLen: 0.42, droop: 0.04, nS: 3, sLen: 0.45, nT: 1, cl: 1.3, cell: 0, flex: 0.9, bark: [0.38, 0.34, 0.3], tint: [1.02, 1.04, 0.92], column: true },
  { name: 'pisang', H: 3.6, r: 0.16, palm: true, nF: [9, 7, 5], fl: 2.3, fw: 0.42, el0: 1.05, cell: 3, flex: 1.6, bark: [0.5, 0.56, 0.36] },
  /* SPEC[10]: Pohon Raksasa Trembesi/Beringin Agung Jakarta (kanopi payung lebar proporsional 18-20 m, bebas cabang gundul menjulur!) */
  { name: 'trembesi_agung', H: 17.5, r: 0.88, trunk: 0.28, nP: 8, pElev: 0.30, pLen: 0.56, droop: 0.22, nS: 5, sLen: 0.52, nT: 3, cl: 2.35, cell: 1, flex: 0.52, bark: [0.34, 0.29, 0.24], tint: [0.80, 0.94, 0.78] },
  /* SPEC[11..15]: Arketipe Botani Urban Jakarta Tambahan (KHUSUS luar Monas — Monas tetap 100% asli!):
     11 ketapang_tier: Ketapang Kencana bertingkat 4 cakram datar khas bulevar & apartemen Jakarta
     12 bambu: rumpun 6 batang bambu melengkung di bantaran kali & taman hutan kota
     13 tabebuya_yel: Tabebuya kuning hangat alami
     14 flamboyan: kanopi payung lebar berbunga merah-jingga bata langka
     15 semak_tropis: perdu & anakan multi-batang understory 2-4.5 m membentuk hutan 3 strata nyata! */
  { name: 'ketapang_tier', H: 10.8, r: 0.26, trunk: 0.36, tiered: true, nP: 4, pElev: 0.06, pLen: 0.44, droop: 0.04, nS: 3, sLen: 0.42, nT: 0, cl: 1.18, cell: 6, flex: 0.85, bark: [0.39, 0.35, 0.30], tint: [0.96, 1.04, 0.90] },
  { name: 'bambu', H: 7.4, r: 0.075, trunk: 0.14, bamboo: true, nP: 6, pElev: 0.88, pLen: 0.75, droop: 0.28, nS: 3, sLen: 0.35, nT: 0, cl: 1.28, cell: 7, flex: 1.25, bark: [0.42, 0.56, 0.24], tint: [1.02, 1.04, 0.86] },
  { name: 'tabebuya_yel', H: 9.4, r: 0.28, trunk: 0.40, nP: 5, pElev: 0.78, pLen: 0.50, droop: 0.18, nS: 3, sLen: 0.54, nT: 2, cl: 1.38, cell: 8, flex: 1.0, bark: [0.40, 0.36, 0.31], tint: [1.0, 0.99, 0.94] },
  { name: 'flamboyan', H: 11.4, r: 0.44, trunk: 0.34, nP: 7, pElev: 0.34, pLen: 0.78, droop: 0.14, nS: 4, sLen: 0.52, nT: 2, cl: 1.65, cell: 9, flex: 0.82, bark: [0.38, 0.34, 0.30], tint: [1.0, 0.96, 0.92] },
  { name: 'semak_tropis', H: 3.5, r: 0.12, trunk: 0.12, shrub: true, nP: 5, pElev: 0.62, pLen: 0.72, droop: 0.22, nS: 3, sLen: 0.55, nT: 0, cl: 1.05, cell: 6, flex: 1.25, bark: [0.35, 0.30, 0.24], tint: [0.90, 1.02, 0.84] },
];
const SPEC_CR = [5.0, 7.0, 1.6, 3.0, 3.5, 3.8, 8.0, 4.5, 4.5, 1.8, 10.5, 4.2, 3.4, 3.8, 6.4, 2.3];
const SPEC_TH = [0.38, 0.30, 0.10, 0.90, 0.40, 0.38, 0.24, 0.42, 0.10, 0.50, 0.28, 0.36, 0.15, 0.40, 0.34, 0.12];
function genTree(S, seed, lod) {
  const rnd = mulberry(seed * 7919 + 17), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const W = { P: [], N: [], C: [], UV: [], WI: [], PH: [], LF: [], I: [] }, L = { P: [], N: [], C: [], UV: [], WI: [], PH: [], LF: [], I: [] };
  const bark = new THREE.Color().setRGB(...S.bark, THREE.SRGBColorSpace), H = S.H * (0.85 + rnd() * 0.3);
  function tube(pts, radii, rad, wts, ph1, ph2, root) {
    const base = W.P.length / 3; let len = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], t = (i < pts.length - 1 ? pts[i + 1].clone().sub(p) : p.clone().sub(pts[i - 1])).normalize();
      const n1 = new THREE.Vector3().crossVectors(t, Math.abs(t.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0)).normalize(), n2 = new THREE.Vector3().crossVectors(t, n1);
      if (i) len += p.distanceTo(pts[i - 1]);
      for (let k = 0; k <= rad; k++) { const th = k / rad * Math.PI * 2; let r = radii[i]; if (root && i === 0) r *= 1 + 0.55 * Math.max(0, Math.cos(th * 5 + seed)); if (root && i === 1) r *= 1 + 0.18 * Math.max(0, Math.cos(th * 5 + seed));
        const nn = n1.clone().multiplyScalar(Math.cos(th)).addScaledVector(n2, Math.sin(th)); W.P.push(p.x + nn.x * r, p.y + nn.y * r, p.z + nn.z * r); W.N.push(nn.x, nn.y, nn.z);
        const sh = 0.82 + rnd() * 0.3; W.C.push(bark.r * sh, bark.g * sh, bark.b * sh); W.UV.push(th * radii[i] * 2, len); W.WI.push(...wts[i]); W.PH.push(ph1, ph2); W.LF.push(0, 0, 0, -1); }
      if (i) { const r0 = base + (i - 1) * (rad + 1), r1 = base + i * (rad + 1); for (let k = 0; k < rad; k++) W.I.push(r0 + k, r0 + k + 1, r1 + k, r0 + k + 1, r1 + k + 1, r1 + k); }
    }
  }
  function grow(start, dir, len, segs, droop, jit) { const pts = [start.clone()]; let p = start.clone(); const d = dir.clone().normalize();
    for (let i = 1; i <= segs; i++) { d.y -= droop / segs * 1.3; d.x += (rnd() - 0.5) * jit; d.z += (rnd() - 0.5) * jit; d.normalize(); p = p.clone().addScaledVector(d, len / segs); pts.push(p); } return pts; }
  const along = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i; return { p: pts[i].clone().lerp(pts[i + 1], u), d: pts[i + 1].clone().sub(pts[i]).normalize() }; };
  const clusters = [];
  const radS = [[7, 5, 4, 3], [4, 3, 3, 3], [3, 3, 3, 3]][lod];
  if (S.palm) { // palem: batang melengkung bercincin + mahkota pelepah
    const pts = grow(V(0, 0, 0), V((rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3), H, 7, -0.25, 0.08), top = pts[pts.length - 1];
    tube(pts, pts.map((_, i) => S.r * (1.15 - 0.4 * i / 7)), radS[0], pts.map(q => [0.06 * S.flex * (q.y / H) ** 2, 0, 0]), 0, 0, true);
    const nF = (S.nF || [13, 9, 7])[lod];
    for (let f = 0; f < nF; f++) { const az = f / nF * 6.283 + rnd() * 0.3, el = (S.el0 ?? 0.55) - (f % 3) * 0.35 + rnd() * 0.2, fl = (S.fl || 4.6) + rnd() * (S.fl ? 0.5 : 1.2), ph = rnd() * 6.28; let d = V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)), p = top.clone();
      const segs = 6, side = V(-Math.sin(az), 0, Math.cos(az)), base = L.P.length / 3;
      for (let i = 0; i <= segs; i++) { const t = i / segs, wd = (S.fw || 0.9) * Math.sin(Math.PI * (0.12 + 0.88 * t)) + 0.08;
        for (const sd of [-1, 1]) { const q = p.clone().addScaledVector(side, sd * wd); L.P.push(q.x, q.y, q.z); const nn = V(0, 1, 0).addScaledVector(d, -0.3).normalize(); L.N.push(nn.x, nn.y, nn.z);
          L.C.push(1, 1, 1); L.UV.push((3 + (sd < 0 ? 0.04 : 0.96)) / ATLAS_N, t); L.WI.push(0.06 * S.flex, 0.05 + 0.3 * t * t, 0.25 * t, 0); L.PH.push(ph, ph * 1.7); L.LF.push(top.x, top.y, top.z, -2); }
        if (i < segs) { d.y -= 0.32; d.normalize(); p = p.clone().addScaledVector(d, fl / segs); if (i) { const a = base + (i - 1) * 2; L.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } }
      const a = base + (segs - 1) * 2; L.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  } else if (S.bamboo) { // rumpun bambu tropis rimbun: 6 batang melengkung halus & berdaun lebat (nol batang gundul menjulur!)
    const nCulm = lod === 2 ? 4 : 6;
    for (let c = 0; c < nCulm; c++) {
      const az = (c / nCulm) * 6.283 + rnd() * 0.45, leanOut = 0.09 + rnd() * 0.12;
      const baseP = V(Math.cos(az) * (0.20 + rnd() * 0.24), 0, Math.sin(az) * (0.20 + rnd() * 0.24));
      const cH = H * (0.78 + rnd() * 0.28), ph1 = rnd() * 6.28;
      const pts = grow(baseP, V(Math.cos(az) * leanOut, 1.0, Math.sin(az) * leanOut), cH, lod === 2 ? 4 : 6, 0.22 + rnd() * 0.14, 0.05);
      const rads = pts.map((_, i) => S.r * (1.12 - 0.62 * i / (pts.length - 1)));
      const wts = pts.map(q => [0.12 * S.flex * (q.y / H) ** 2, 0.14 * S.flex * (q.y / H), 0]);
      tube(pts, rads, 4, wts, ph1, 0, false);
      const nCl = lod === 2 ? 3 : 5;
      for (let k = 0; k < nCl; k++) {
        const at = along(pts, 0.32 + 0.66 * (k / Math.max(1, nCl - 1)));
        clusters.push({ c: at.p.clone().add(V((rnd() - 0.5) * 0.65, 0.18, (rnd() - 0.5) * 0.65)), w: [0.12 * S.flex, 0.20 * S.flex, 0.16], ph1, ph2: ph1 + k * 1.4, r: S.cl * (0.88 + rnd() * 0.34) });
      }
    }
    const cc = clusters.reduce((a, q) => a.add(q.c), V(0, 0, 0)).multiplyScalar(1 / Math.max(1, clusters.length));
    let cr = 1; clusters.forEach(q => cr = Math.max(cr, q.c.distanceTo(cc)));
    const T = L, nC = [3, 2, 2][lod], cU0 = S.cell / ATLAS_N, cU1 = (S.cell + 1) / ATLAS_N, pad = 6 / (C0 * ATLAS_N), vPad = 6 / C0;
    for (const q of clusters) { const out = q.c.clone().sub(cc).normalize(), rel = q.c.distanceTo(cc) / cr, ao = 0.72 + 0.28 * THREE.MathUtils.clamp(rel * 0.8 + 0.2, 0, 1);
      for (let k = 0; k < nC; k++) { const nrm = out.clone().lerp(V(rnd() - 0.5, 0.45 + rnd() * 0.4, rnd() - 0.5).normalize(), 0.55).normalize();
        const up = Math.abs(nrm.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), ta = new THREE.Vector3().crossVectors(nrm, up).normalize().applyAxisAngle(nrm, rnd() * 6.28), tb = new THREE.Vector3().crossVectors(nrm, ta).normalize();
        const sz = q.r * [2.1, 2.3, 2.2][lod], ctr = q.c.clone(), base = T.P.length / 3, shN = out.clone().lerp(nrm, 0.3).normalize(), lph = rnd(), tint = 0.88 + rnd() * 0.24;
        [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].forEach(([u, v, uu, vv]) => { const pp = ctr.clone().addScaledVector(ta, u * sz / 2).addScaledVector(tb, v * sz / 2);
          T.P.push(pp.x, pp.y, pp.z); T.N.push(shN.x, shN.y, shN.z); const lb = lod === 2 ? 1.12 : 1; T.C.push(ao * tint * S.tint[0] * lb, ao * tint * S.tint[1] * lb, ao * tint * S.tint[2] * lb);
          T.UV.push(THREE.MathUtils.lerp(cU0 + pad, cU1 - pad, uu), THREE.MathUtils.lerp(vPad, 1 - vPad, vv)); T.WI.push(...q.w); T.PH.push(q.ph1, q.ph2); T.LF.push(ctr.x, ctr.y, ctr.z, lph); });
        T.I.push(base, base + 1, base + 2, base, base + 2, base + 3); } }
  } else if (S.tiered) { // Ketapang Kencana sejati: batang ramping tegak + 4 lapisan cakram cabang horizontal bertingkat pagoda!
    const tPts = grow(V(0, 0, 0), V((rnd() - 0.5) * 0.08, 1, (rnd() - 0.5) * 0.08), H * 0.96, 6, 0.02, 0.04);
    const wT = y => 0.10 * S.flex * (y / H) ** 2;
    tube(tPts, tPts.map((_, i) => S.r * (1.25 - 0.72 * i / 6)), radS[0], tPts.map(q => [wT(q.y), 0, 0]), 0, 0, true);
    const tiers = [[0.44, 0.96], [0.62, 1.05], [0.79, 0.78], [0.95, 0.46]];
    for (let ti = 0; ti < tiers.length; ti++) {
      const [tf, rK] = tiers[ti], at = along(tPts, tf), nB = lod === 2 ? 5 : 7, ph1 = rnd() * 6.28;
      for (let b = 0; b < nB; b++) {
        const az = (b / nB) * 6.283 + ti * 0.55 + (rnd() - 0.5) * 0.25;
        const bLen = H * S.pLen * rK * (0.86 + rnd() * 0.26);
        const dir = V(Math.cos(az), 0.06 + rnd() * 0.06, Math.sin(az)).normalize();
        const pP = grow(at.p, dir, bLen, 3, 0.03, 0.08);
        if (lod < 2) tube(pP, pP.map((_, i) => S.r * 0.34 * (1 - 0.65 * i / 3)), radS[1], pP.map((_, i) => [wT(at.p.y), 0.18 * S.flex * i / 3, 0]), ph1, 0, false);
        clusters.push({ c: pP[3].clone().add(V(0, 0.15, 0)), w: [wT(at.p.y), 0.22 * S.flex, 0.08], ph1, ph2: ph1 + b, r: S.cl * (0.78 + 0.34 * rK) });
        if (lod < 2) clusters.push({ c: pP[2].clone().add(V(0, 0.12, 0)), w: [wT(at.p.y), 0.14 * S.flex, 0.06], ph1, ph2: ph1 + b * 1.7, r: S.cl * 0.85 * rK });
      }
      clusters.push({ c: at.p.clone().add(V(0, 0.28, 0)), w: [wT(at.p.y), 0.08 * S.flex, 0.04], ph1, ph2: ph1 * 1.3, r: S.cl * 1.12 * rK });
    }
    const cc = clusters.reduce((a, q) => a.add(q.c), V(0, 0, 0)).multiplyScalar(1 / Math.max(1, clusters.length));
    let cr = 1; clusters.forEach(q => cr = Math.max(cr, q.c.distanceTo(cc)));
    const T = L, nC = [3, 2, 2][lod], cU0 = S.cell / ATLAS_N, cU1 = (S.cell + 1) / ATLAS_N, pad = 6 / (C0 * ATLAS_N), vPad = 6 / C0;
    for (const q of clusters) { const out = q.c.clone().sub(cc).normalize(), rel = q.c.distanceTo(cc) / cr, ao = 0.68 + 0.32 * THREE.MathUtils.clamp(rel * 0.75 + (q.c.y - cc.y) / cr * 0.4 + 0.22, 0, 1);
      for (let k = 0; k < nC; k++) { /* Cakram datar bertingkat pagoda: kartu condong horizontal! */
        const nrm = k === 0 ? V((rnd() - 0.5) * 0.25, 0.94, (rnd() - 0.5) * 0.25).normalize() : out.clone().lerp(V(0, 0.75, 0), 0.55).normalize();
        const up = Math.abs(nrm.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0), ta = new THREE.Vector3().crossVectors(nrm, up).normalize().applyAxisAngle(nrm, rnd() * 6.28), tb = new THREE.Vector3().crossVectors(nrm, ta).normalize();
        const sz = q.r * [2.05, 2.25, 2.15][lod], ctr = q.c.clone(), base = T.P.length / 3, shN = out.clone().lerp(V(0, 1, 0), 0.45).normalize(), lph = rnd(), tint = 0.88 + rnd() * 0.24;
        [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].forEach(([u, v, uu, vv]) => { const pp = ctr.clone().addScaledVector(ta, u * sz / 2).addScaledVector(tb, v * sz / 2);
          T.P.push(pp.x, pp.y, pp.z); T.N.push(shN.x, shN.y, shN.z); const lb = lod === 2 ? 1.14 : 1; T.C.push(ao * tint * S.tint[0] * lb, ao * tint * S.tint[1] * lb, ao * tint * S.tint[2] * lb);
          T.UV.push(THREE.MathUtils.lerp(cU0 + pad, cU1 - pad, uu), THREE.MathUtils.lerp(vPad, 1 - vPad, vv)); T.WI.push(...q.w); T.PH.push(q.ph1, q.ph2); T.LF.push(ctr.x, ctr.y, ctr.z, lph); });
        T.I.push(base, base + 1, base + 2, base, base + 2, base + 3); } }
  } else {
    const trunkH = H * (S.column ? 0.92 : S.trunk + 0.15); const tPts = []; let p = V(0, 0, 0), lean = V((rnd() - 0.5) * 0.18, 1, (rnd() - 0.5) * 0.18).normalize();
    for (let i = 0; i <= 6; i++) { tPts.push(p.clone()); lean.x += (rnd() - 0.5) * 0.14; lean.z += (rnd() - 0.5) * 0.14; lean.normalize(); p = p.clone().addScaledVector(lean, trunkH / 6); }
    const tR = tPts.map((_, i) => S.r * (1.25 - 0.75 * i / 6) * (i === 0 ? 1.3 : 1)); const wT = y => 0.11 * S.flex * (y / H) ** 2;
    const sub = a => lod === 2 ? a.filter((_, i) => i % 2 === 0) : a; /* LOD jauh: separuh ruas batang & cabang primer (siluet sama, segitiga ±½) */
    tube(sub(tPts), sub(tR), radS[0], sub(tPts).map(q => [wT(q.y), 0, 0]), 0, 0, true);
    for (let j = 0; j < S.nP; j++) {
      const ft = S.column ? 0.12 + 0.86 * j / S.nP : S.trunk + (1 - S.trunk) * (j + rnd() * 0.7) / S.nP, at = along(tPts, Math.min(0.98, ft));
      const az = j * 2.39996 + rnd() * 0.7, el = S.pElev + (rnd() - 0.5) * 0.3, dir = V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).lerp(at.d, S.column ? 0 : 0.15);
      const len = H * S.pLen * (0.75 + rnd() * 0.5) * (S.column ? 1 - 0.5 * ft : 1), ph1 = rnd() * 6.28, r0 = S.r * (S.column ? 0.22 : 0.55) * (1 - 0.4 * ft), w0 = wT(at.p.y);
      const pP = grow(at.p, dir, len, 4, S.droop, 0.3); const wP = i => 0.26 * S.flex * (i / 4) * (len / 5);
      if (lod < 2) tube(sub(pP), sub(pP.map((_, i) => r0 * (1 - 0.7 * i / 4))), radS[1], sub(pP.map((_, i) => [w0, wP(i), 0])), ph1, 0, false); if (lod === 2 && S.column && j % 2) continue;
      for (let k = 0; k < S.nS; k++) {
        const t2 = 0.35 + 0.65 * (k + rnd() * 0.6) / S.nS, a2 = along(pP, Math.min(0.99, t2)), ph2 = rnd() * 6.28;
        const d2 = a2.d.clone().applyAxisAngle(V(rnd() - 0.5, 1, rnd() - 0.5).normalize(), (rnd() - 0.5) * 2.2); d2.y += S.column ? -0.4 : 0.25; d2.normalize();
        const len2 = len * S.sLen * (0.7 + rnd() * 0.5), wP0 = wP(t2 * 4), r2 = r0 * 0.45 * (1 - 0.5 * t2);
        const sP = grow(a2.p, d2, len2, 3, S.droop * 1.4, 0.4); const wS = i => 0.32 * S.flex * (i / 3) * (len2 / 3);
        if (lod === 0) tube(sP, sP.map((_, i) => r2 * (1 - 0.65 * i / 3)), radS[2], sP.map((_, i) => [w0, wP0, wS(i)]), ph1, ph2, false);
        const tips = [];
        if (lod === 2) tips.push([sP[2].clone().lerp(sP[3], 0.88), wS(3)]);
        else if (!lod && S.nT) for (let m = 0; m < S.nT; m++) { const t3 = 0.4 + 0.6 * (m + rnd() * 0.5) / S.nT, a3 = along(sP, Math.min(0.99, t3)); const d3 = a3.d.clone().applyAxisAngle(V(rnd() - 0.5, 1, rnd() - 0.5).normalize(), (rnd() - 0.5) * 2.4); d3.y += 0.15; d3.normalize();
          const len3 = len2 * 0.5 * (0.7 + rnd() * 0.6), tP = grow(a3.p, d3, len3, 2, S.droop * 1.6, 0.5), wS0 = wS(t3 * 3);
          tube(tP, tP.map((_, i) => r2 * 0.35 * (1 - 0.6 * i / 2)), radS[3], tP.map((_, i) => [w0, wP0, wS0 + 0.12 * S.flex * i / 2]), ph1, ph2, false); tips.push([tP[2], wS0 + 0.12 * S.flex]); }
        else tips.push([sP[3], wS(3)], [sP[2], wS(2)]);
        if (lod < 2) tips.push([sP[3], wS(3)]);
        for (const [tp, wsT] of tips) clusters.push({ c: tp, w: [w0, wP0, wsT + 0.05], ph1, ph2, r: S.cl * (0.75 + rnd() * 0.5) });
      }
      if (!S.column) clusters.push({ c: pP[4].clone().lerp(pP[3], 0.4).add(V(0, S.cl * 0.4, 0)), w: [w0, wP(3.6), 0.04], ph1, ph2: ph1 * 1.3, r: S.cl * 1.25 }); // pengisi tajuk: menutup lubang antar cluster ujung
      /* Akar gantung khas Beringin tua Jakarta (LOD dekat/menengah, 100% alami!) */
      if (S.name === 'beringin' && lod < 2 && j < 5 && rnd() < 0.68) {
        const rootTop = pP[2].clone().lerp(pP[3], 0.4), rootBot = V(rootTop.x + (rnd() - 0.5) * 0.4, 0.05, rootTop.z + (rnd() - 0.5) * 0.4);
        const rPts = [rootTop, rootTop.clone().lerp(rootBot, 0.5).add(V((rnd() - 0.5) * 0.22, 0, (rnd() - 0.5) * 0.22)), rootBot];
        tube(rPts, [0.065, 0.045, 0.055], 3, [[w0 * 0.5, 0.06, 0], [w0 * 0.25, 0.03, 0], [0, 0, 0]], ph1, 0, false);
      }
    }
    // daun: kartu cluster, normal dibengkokkan ke arah luar tajuk (shading volumetrik), AO interior tajuk
    const cc = clusters.reduce((a, q) => a.add(q.c), V(0, 0, 0)).multiplyScalar(1 / Math.max(1, clusters.length)); let cr = 0; clusters.forEach(q => cr = Math.max(cr, q.c.distanceTo(cc))); cr = Math.max(cr, 1);
    if (lod === 2 && clusters.length) { /* [ZOOM-OUT CUTOUT CARDS] Gabung klaster ujung jadi K lobus makro -> lanjut ke loop kartu leafAtlas (nol bola/blob mulus!) */
      const K = Math.min(clusters.length, Math.max(3, Math.min(4, Math.round(clusters.length / 5)))), seeds = [clusters[0]];
      while (seeds.length < K) { let best = null, bd = -1; for (const q of clusters) { let d = 1e9; for (const s0 of seeds) d = Math.min(d, q.c.distanceTo(s0.c)); if (d > bd) { bd = d; best = q; } } seeds.push(best); }
      const grp = seeds.map(() => []); for (const q of clusters) { let bi = 0, bd = 1e9; seeds.forEach((s0, i) => { const d = q.c.distanceTo(s0.c); if (d < bd) { bd = d; bi = i; } }); grp[bi].push(q); }
      const merged = [];
      grp.forEach(g2 => { if (!g2.length) return; const c = g2.reduce((a, q) => a.add(q.c), V(0, 0, 0)).multiplyScalar(1 / g2.length); let r = 0;
        for (const q of g2) r = Math.max(r, q.c.distanceTo(c) + q.r * 0.85);
        merged.push({ c, w: g2[0].w, ph1: g2[0].ph1, ph2: g2[0].ph2, r: Math.max(r, S.cl * 1.1) }); });
      clusters.length = 0; clusters.push(...merged);
    }
    const T = L, nC = [4, 2, 2][lod], cU0 = S.cell / ATLAS_N, cU1 = (S.cell + 1) / ATLAS_N, pad = 6 / (C0 * ATLAS_N), vPad = 6 / C0;
    for (const q of clusters) { const out = q.c.clone().sub(cc).normalize(), rel = q.c.distanceTo(cc) / cr, ao = 0.66 + 0.34 * THREE.MathUtils.clamp(rel * 0.8 + (q.c.y - cc.y) / cr * 0.35 + 0.2, 0, 1);
      for (let k = 0; k < nC; k++) { const nrm = lod === 2 ? (k === 0 ? V(rnd() - 0.5, 0.75 + rnd() * 0.4, rnd() - 0.5).normalize() : out.clone().lerp(V(rnd() - 0.5, -0.15, rnd() - 0.5).normalize(), 0.6).normalize())
          : out.clone().lerp(V(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).normalize(), 0.55).normalize(); const up = Math.abs(nrm.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
        const ta = new THREE.Vector3().crossVectors(nrm, up).normalize().applyAxisAngle(nrm, rnd() * 6.28), tb = new THREE.Vector3().crossVectors(nrm, ta).normalize();
        /* LOD jauh: ukuran kartu dirapikan agar tepi kanopi bertingkat tetap tajam */
        const sz = q.r * [2.0, 2.5, 2.05][lod] * (0.8 + rnd() * 0.4), ctr = q.c.clone().addScaledVector(nrm, (rnd() - 0.3) * q.r * (lod === 2 ? 0.25 : 0.6)).addScaledVector(out, lod === 2 ? q.r * 0.14 : 0), base = T.P.length / 3;
        const shN = out.clone().lerp(nrm, 0.3).normalize(), lph = rnd(), tint = 0.85 + rnd() * 0.3;
        [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]].forEach(([u, v, uu, vv]) => { const pp = ctr.clone().addScaledVector(ta, u * sz / 2).addScaledVector(tb, v * sz / 2);
          T.P.push(pp.x, pp.y, pp.z); T.N.push(shN.x, shN.y, shN.z); const lb = lod === 2 ? 1.18 : 1; T.C.push(ao * tint * S.tint[0] * lb, ao * tint * S.tint[1] * lb, ao * tint * S.tint[2] * lb); T.UV.push(THREE.MathUtils.lerp(cU0 + pad, cU1 - pad, uu), THREE.MathUtils.lerp(vPad, 1 - vPad, vv));
          T.WI.push(...q.w); T.PH.push(q.ph1, q.ph2); T.LF.push(ctr.x, ctr.y, ctr.z, lph); });
        T.I.push(base, base + 1, base + 2, base, base + 2, base + 3); } }
  }
  const mk = B => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.UV, 2)); g.setAttribute('aWind', new THREE.Float32BufferAttribute(B.WI, 3));
    g.setAttribute('aPh', new THREE.Float32BufferAttribute(B.PH, 2)); g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(B.LF, 4)); g.setIndex(B.I); g.computeBoundingSphere(); return g; };
  return { wood: mk(W), leaf: L.P.length ? mk(L) : null };
}
const TREE_V = `
  vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  float _tSeed = hash12(floor(ip.xz));
  float tp = (_tSeed - 0.5) * 0.82; /* ±0.41 rad organic individuality while preserving coherent park-wide wind waves */
  float _stiff = 0.86 + 0.28 * _tSeed;
  vec2 _wq = ip.xz - uWindAdv.xy;
  float _wWave = sin(_wq.x * 0.022 + _wq.y * 0.017) * 0.55 + sin(_wq.x * 0.013 - _wq.y * 0.026) * 0.45;
  mat3 im3 = mat3(instanceMatrix); float isc2 = 1.0 / max(dot(im3[0], im3[0]), 1e-4);
#ifdef TREE_FAR
  /* LOD jauh: biomekanika 3-tier koheren, fase monoton terintegrasi (uWindPh), Vogel drag reconfiguration, & arc-length droop.
     Tajuk dan batang bergerak menyatu (farK maks 1.50 hanya pada lean makro, NOL 5x popcorn detachment & NOL secular phase explosion!). */
  vec2 F = windAt(ip.xz, uTime - 0.35) + pushAt(ip.xz);
  float Fm = length(F);
  vec2 Fs = F / (1.0 + 0.22 * Fm);
  float Fms = length(Fs);
  vec2 Fp = vec2(-Fs.y, Fs.x);
  float gu = gustAt(ip.xz, uTime); vGu = gu;
  float farK = clamp(1.12 / max(uZoom, 0.58), 1.0, 1.50);
  float trunkSway = 0.65 + 0.20 * _wWave + 0.18 * sin(uWindPh.x + tp);
  float branchSway = 0.62 + 0.20 * _wWave + 0.22 * sin(uWindPh.y + tp + aPh.x * 0.35);
  float crossSway = 0.12 * sin(uWindPh.y * 0.85 + tp + aPh.x * 0.45);
  float twigOsc = 0.18 * sin(uWindPh.z + tp + aPh.y * 0.50);
  vec2 dsp = (Fs * (aWind.x * 1.08 * trunkSway + aWind.y * 0.50 * branchSway + aWind.z * 0.20 * (0.45 + twigOsc))
            + Fp * (aWind.y * 0.45 * crossSway + aWind.z * 0.14 * twigOsc)) * _stiff * farK;
  float dy = -dot(dsp, dsp) / (2.0 * max(transformed.y, 4.0));
#ifdef TREE_LEAF
  if (aLeaf.w >= 0.0) { /* Kibas lembut klaster daun: amplitudo murni ikut Fms (NOL floor getar saat pagi tenang!), diredam saat zoom out */
    vec3 off = transformed - aLeaf.xyz;
    float flutK = smoothstep(0.45, 1.35, uZoom);
    float a = sin(uWindPh.z * (0.92 + 0.28 * aLeaf.w) + aLeaf.w * 6.2831 + tp) * (0.010 + 0.14 * Fms * (0.75 + 0.45 * gu)) * flutK;
    vec3 ax = normalize(cross(normal, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
    off = off * cos(a) + cross(ax, off) * sin(a);
    transformed = aLeaf.xyz + off;
  }
#endif
  transformed += transpose(im3) * vec3(dsp.x, dy, dsp.y) * isc2;
#else
  vec2 vp = (instanceMatrix * vec4(position, 1.0)).xz;
  /* 3-tier inersia sejati: batang membaca angin 0.80 s lalu (massa besar), cabang 0.30 s lalu, ranting/daun real-time.
     Semua osilasi memakai fase monoton uWindPh (NOL sin(uTime * f(gust)) secular explosion!). */
  vec2 F0r = windAt(ip.xz, uTime - 0.80) + pushAt(ip.xz);
  vec2 F1r = windAt(mix(ip.xz, vp, 0.55), uTime - 0.30) + pushAt(ip.xz);
  vec2 Fr  = windAt(vp, uTime) + pushAt(vp);
  vec2 F0 = F0r / (1.0 + 0.22 * length(F0r));
  vec2 F1 = F1r / (1.0 + 0.22 * length(F1r));
  vec2 F  = Fr  / (1.0 + 0.22 * length(Fr));
  float Fm = length(F);
  vec2 F1p = vec2(-F1.y, F1.x), Fp = vec2(-F.y, F.x);
  float gu = gustAt(vp, uTime); vGu = gu;
  float trunkSway = 0.65 + 0.20 * _wWave + 0.18 * sin(uWindPh.x + tp);
  float branchSway = 0.62 + 0.20 * _wWave + 0.24 * sin(uWindPh.y + tp + aPh.x * 0.42);
  float branchCross = 0.14 * sin(uWindPh.y * 0.85 + tp + aPh.x * 0.48);
  float twigOsc = 0.24 * sin(uWindPh.z + tp + aPh.y * 0.60);
  vec2 dsp = (F0 * aWind.x * 1.05 * trunkSway
            + (F1 * branchSway + F1p * branchCross) * aWind.y * 0.58
            + (F * (0.45 + twigOsc) + Fp * twigOsc * 0.65) * aWind.z * 0.34) * _stiff;
  float dy = -dot(dsp, dsp) / (2.0 * max(transformed.y, 3.5)) + aWind.z * sin(uWindPh.z * 0.88 + aPh.y * 0.6 + tp) * 0.032 * Fm;
  if (aLeaf.w >= 0.0) {
    vec3 off = transformed - aLeaf.xyz;
    float a = sin(uWindPh.z * (0.95 + 0.35 * aLeaf.w) + aLeaf.w * 6.2831 + tp) * (0.012 + 0.16 * Fm * (0.75 + 0.45 * gu));
    vec3 ax = normalize(cross(normal, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
    off = off * cos(a) + cross(ax, off) * sin(a);
    float rustle = sin(uWindPh.z * 1.35 + dot(position, vec3(1.9, 2.3, 1.5)) + tp) * 0.022 * Fm;
    transformed = aLeaf.xyz + off + normal * rustle;
  } else if (aLeaf.w < -1.5) { /* pelepah palem: lengkung kantilever kuadratik searah angin + ayun lembut ujung */
    float k = length(position.xz - aLeaf.xz);
    vec2 fDsp = F * k * k * 0.0095 + Fp * k * 0.014 * sin(uWindPh.y * 1.1 + aPh.y * 0.5 + k * 0.55 + tp);
    dsp += fDsp;
    dy += sin(uWindPh.z * 0.82 + aPh.y * 0.5 + k * 0.8 + tp) * 0.032 * k * Fm - k * k * Fm * 0.0045;
  }
  transformed += transpose(im3) * vec3(dsp.x, dy, dsp.y) * isc2;
#endif`;
function treeMat(leaf, far) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: leaf ? 1.0 : 0.92, metalness: 0.0, envMapIntensity: leaf ? 0.2 : 1.0, side: leaf ? THREE.DoubleSide : THREE.FrontSide, map: leaf ? leafAtlas : null, alphaTest: leaf ? (far ? 0.38 : 0.5) : 0 });
  m.defines = { NO_VOL: '' }; if (far) m.defines.TREE_FAR = ''; if (leaf) m.defines.TREE_LEAF = ''; // overdraw daun tinggi: raymarch 9 sampel per fragmen daun = pemborosan, cukup tanah & bangunan yang membawa shafts
  return patch(m, 'tree3' + (leaf ? 'L' : 'W') + (far ? 'F' : ''), sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aWind; attribute vec2 aPh; attribute vec4 aLeaf; varying vec2 vTUv; varying float vGu;');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>' + TREE_V + '\nvTUv = uv;');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying vec2 vTUv; varying float vGu;');
    if (leaf) {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        /* Pertahankan bent canopy normal (tidak dibalik faceDirection pada DoubleSide) -> kartu daun silang sisi belakang tetap menyatu mulus jadi volume 3D! */
        normal = normalize(vNormal);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <alphatest_fragment>', `// alpha-cutout adaptif + mipmap coverage preservation: tajuk tetap rimbun & bergerigi daun asli meski zoom out jauh (nol lubang tipis, nol brokoli)
        #ifdef TREE_FAR
          float baseThr = mix(0.30, 0.46, smoothstep(0.28, 1.10, uZoom));
          float thr = clamp(baseThr - clamp(fwidth(vTUv.x) * ${CELL * ATLAS_N}.0 * 0.04, 0.0, 0.14), 0.22, 0.48);
        #else
          float thr = 0.52 - clamp(fwidth(vTUv.x) * ${CELL * ATLAS_N}.0 * 0.035, 0.0, 0.16);
        #endif
        if (diffuseColor.a < thr) discard; diffuseColor.a = 1.0;
        float _wT = wetAt(vWPos.xz);
        float ys = fbm(vWPos.xz * 0.01); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.03, 1.01, 0.90), smoothstep(0.55, 0.75, ys) * 0.36) * mix(1.0, 0.70, _wT);
        /* hembusan membalik daun halus mengikuti uWindPh (skala bercak ikut zoom, tenang saat angin pelan) */
        float flipSc2 = mix(0.14, 2.2, smoothstep(0.28, 1.5, uZoom));
        float flip = smoothstep(0.45, 0.90, vnoise(vWPos.xz * flipSc2 + vWPos.y * flipSc2 * 0.77 + uWindPh.y * 0.42)) * clamp(vGu * uWind.z * 0.48, 0.0, 0.26) * (1.0 - _wT * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.16, 1.02) + vec3(0.006, 0.008, 0.004), flip);
        { /* Albedo Tropis Alami (hijau zaitun-rimba dalam, skala variasi warna ikut zoom agar klaster daun tetap painterly & bebas shimmer saat zoom out!) */
          float _mA = smoothstep(5.5, 7.2, uHour) * (1.0 - smoothstep(8.4, 10.6, uHour));
          float _hA = smoothstep(1.4, 8.8, vWPos.y);
          #ifdef TREE_FAR
            float _dFr = mix(0.32, 0.85, smoothstep(0.30, 1.15, uZoom));
          #else
            float _dFr = 0.85;
          #endif
          float _dA = 0.82 + 0.30 * vnoise(vWPos.xz * _dFr + vWPos.y * (_dFr * 0.76));
          vec3 _rT = mix(vec3(0.88, 1.04, 0.86), vec3(0.92, 1.08, 0.94), _mA * 0.35);
          diffuseColor.rgb *= mix(_rT * _dA * (0.72 + 0.34 * _hA), vec3(1.0), uCel);
        }`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
        /* TRUE SHADOW-GATED BACKLIT CHLOROPHYLL SSS (100% digerbang bayangan nyata + heightShadow -> nol daun menyala di balik menara!) */
        {
          float _warmT2 = smoothstep(0.04, 0.56, 1.0 - max(uSunDir.y, 0.0)) * (1.0 - uNight);
          float _canH2  = smoothstep(1.4, 8.8, vWPos.y);
          vec3 _Vd2     = isOrthographic ? uCamBack : normalize(cameraPosition - vWPos);
          vec3 _Nt2     = normalize(vNormal);
          vec3 _sunV2   = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float _fresT2 = pow(1.0 - max(dot(_Nt2, normalize(vViewPosition)), 0.0), 2.3);
          float _albLt  = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.04);
          float _litTree = smoothstep(0.03, 0.28, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) / _albLt);
          /* Pakai _stylSh & _sunTrans agar tajuk di bawah awan hujan meredup hijau rimba basah (bukan backlit hijau terik!) */
          float _sunGate = max(_litTree, _stylSh * (0.30 + 0.70 * _canH2)) * _sunTrans * (1.0 - uNight * 0.96) * (1.0 - uCel);
          float _wrapS   = smoothstep(-0.25, 0.75, dot(_Nt2, _sunV2)) * 0.22;
          float _backSun = pow(max(dot(-_Vd2, uSunDir), 0.0), 2.4) * 0.95 + max(dot(-_Nt2, _sunV2), 0.0) * 0.42 + _wrapS;
          float _thinEdge = _fresT2 * (0.45 + 0.55 * _canH2);
          vec3 _sssTint  = mix(vec3(0.98, 1.32, 0.58), vec3(1.38, 1.06, 0.36), _warmT2);
          reflectedLight.directDiffuse += diffuseColor.rgb * _sssTint * uSunCol * (_backSun * (0.76 + 0.32 * _warmT2) + _thinEdge * 0.56) * _sunGate;
        }`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        /* Emissive murni hanya untuk rim bulan malam & uplight lampu jalan (NOL emissive palsu siang hari, uLampTex di-skip total di siang hari!) */
        vec3 _moonRim = vec3(0.0), _lampUp = vec3(0.0);
        if (uNight > 0.01) {
          float _canH  = smoothstep(1.4, 8.8, vWPos.y);
          vec3 _Nt = normalize(vNormal);
          vec3 _sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float _ndS = max(dot(_Nt, _sunV), 0.0);
          float _fresT = pow(1.0 - max(dot(_Nt, normalize(vViewPosition)), 0.0), 2.3);
          _moonRim = vec3(0.24, 0.38, 0.68) * (_ndS * 0.45 + _fresT * 0.55) * _canH * uNight;
          _lampUp = vec3(1.05, 0.74, 0.42) * texture2D(uLampTex, mapUV(vWPos)).r * 1.15 * exp(-max(vWPos.y - 1.5, 0.0) / 8.5) * uNight;
        }
        ${CEL_TREE_GLSL}
        totalEmissiveRadiance += diffuseColor.rgb * (uAmbCol * mix(0.04, 0.34, uCel) * (1.0 - uNight * 0.78) + _moonRim * (1.0 - uCel) + _lampUp + uNight * vec3(0.025, 0.04, 0.07));`);
    } else {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        float _bkFw = max(fwidth(vTUv.x), fwidth(vTUv.y));
        float _bkAA = clamp(1.0 - smoothstep(0.08, 0.28, _bkFw), 0.0, 1.0);
        float furrow = mix(0.5, 0.5 + 0.5 * sin(vTUv.x * 9.0 + vnoise(vTUv * vec2(1.5, 0.7)) * 5.0), _bkAA); diffuseColor.rgb *= (0.78 + 0.3 * furrow) * mix(1.0, 0.68, wetAt(vWPos.xz));
        diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 2.5, vWPos.y));`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float hb = furrow; vec2 _hbD = clamp(vec2(dFdx(hb), dFdy(hb)), vec2(-0.25), vec2(0.25));
        normal = bumpN(-vViewPosition, normal, _hbD * 0.06 * _bkAA, faceDirection);`);
    }
  });
}
function treeDepthMat(leaf, far) { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaf ? leafAtlas : null, alphaTest: leaf ? (far ? 0.24 : 0.42) : 0 }); if (far) m.defines = { TREE_FAR: '' }; if (leaf) m.defines = Object.assign(m.defines || {}, { TREE_LEAF: '' });
  m.userData.dynCast = false; /* Keep near-LOD trees inside high-res static Cascade 0 shadow map instead of low-res DYN! */ return patch(m, 'tree3D' + (leaf ? 'L' : 'W') + (far ? 'F' : ''), sh => { sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aWind; attribute vec2 aPh; attribute vec4 aLeaf; varying float vGu;');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>' + TREE_V);
    /* Three.js r180 WebGLShadowMap overwrites customDepthMaterial.alphaTest from color material -> lock shadow threshold directly in GLSL! */
    if (leaf) sh.fragmentShader = rep(sh.fragmentShader, '#include <alphatest_fragment>', `if ( diffuseColor.a < ${far ? '0.24' : '0.42'} ) discard;`); }); }
const _leafFMat = treeMat(true, true), _dLFMat = treeDepthMat(true, true);
const TMAT = { wood: treeMat(false), leaf: treeMat(true), dW: treeDepthMat(false), dL: treeDepthMat(true), woodF: treeMat(false, true), leafF: _leafFMat, dWF: treeDepthMat(false, true), dLF: _dLFMat };
_vpM('atlas+mats', _vpt); _vpt = performance.now();
/* Proteksi penuh kawasan Taman Monas & Silang Monas (permintaan Alex: vegetasi Monas 100% dibiarkan utuh!) */
const _MONAS_C = ctx.state.MONAS ? ctx.state.MONAS.c : [-39.25, -908.0];
const isMonasZone = (x, z) => Math.abs(x - _MONAS_C[0]) < 430 && Math.abs(z - _MONAS_C[1]) < 430;
/* Indeks cepat bantaran sungai & koridor arteri untuk Biome Ecological Grammar di LUAR Monas! */
const _WBG = new Map(), _ABG = new Map();
for (const wr of REC.w) {
  const plw = new PL(pts2(wr.p));
  for (let s = 0; s <= plw.L; s += 8) {
    const [wx, wz] = plw.at(s), k = Math.floor(wx / 20) + ',' + Math.floor(wz / 20);
    if (!_WBG.has(k)) _WBG.set(k, []); _WBG.get(k).push([wx, wz, (wr.w || 6) * 0.5 + 14]);
  }
}
for (const rd of ROADS) {
  if (rd.r.y || !/^(primary|trunk|secondary)/.test(rd.r.c || '')) continue;
  for (let s = 0; s <= rd.pl.L; s += 10) {
    const [rx, rz] = rd.pl.at(s), k = Math.floor(rx / 20) + ',' + Math.floor(rz / 20);
    if (!_ABG.has(k)) _ABG.set(k, []); _ABG.get(k).push([rx, rz, (rd.r.w || 8) * 0.5 + 11]);
  }
}
const nearWaterBiome = (x, z) => {
  const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
    for (const [wx, wz, lim] of _WBG.get((gx + a) + ',' + (gz + b)) || [])
      if (Math.hypot(wx - x, wz - z) < lim) return true;
  return false;
};
const nearArtBiome = (x, z) => {
  const gx = Math.floor(x / 20), gz = Math.floor(z / 20);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
    for (const [rx, rz, lim] of _ABG.get((gx + a) + ',' + (gz + b)) || [])
      if (Math.hypot(rx - x, rz - z) < lim) return true;
  return false;
};
const TREES = []; for (let i = 0; i < ctx.state.TREEDATA.length; i += 4) { const x = ctx.state.TREEDATA[i] * Qd, z = ctx.state.TREEDATA[i + 1] * Qd; let sp = ctx.state.TREEDATA[i + 2]; const src = ctx.state.TREEDATA[i + 3];
  /* Bersihkan inti simpang CSW & sayap eskalator barat-timur agar nol pohon menembus pilar / skybridge CSW! */
  if (Math.hypot(x + 3221, z - 6222) < 42 || (x > -3292 && x < -3133 && z > 6208 && z < 6236)) continue;
  /* Bersihkan plaza depan & kanopi gelombang Menara Danareksa + bentang Skybridge BSI–Danareksa agar pohon tertata akurat di tepi plaza (bukan menembus kanopi/jembatan)! */
  if ((x > -326 && x < -266 && z > -314 && z < -288) || (x > -367 && x < -306 && z > -272 && z < -250)) continue;
  const h = hj(x * 0.37, z * 0.53);
  if (isMonasZone(x, z)) {
    /* Zona Monas: 100% distribusi asli tanpa perubahan! */
    if (sp !== 3 && h < (src === 2 ? 0.025 : 0.048)) sp = h < (src === 2 ? 0.014 : 0.026) ? 4 : 5;
    if (sp === 0) { const q = hj(x * 0.71, z * 0.29); if (q < 0.3) sp = 7; else if (q < 0.42) sp = 8; }
    else if (sp === 1 && hj(x * 0.43, z * 0.91) < 0.28) sp = 6;
  } else {
    /* Luar Monas: Biome Ecological Grammar 3-Strata (bantaran kali, bulevar protokol, hutan kota/tol, taman) */
    const q = hj(x * 0.71, z * 0.29), q2 = hj(x * 0.43, z * 0.91);
    if (nearWaterBiome(x, z)) {
      sp = q < 0.28 ? 12 : q < 0.46 ? 15 : q < 0.64 ? 0 : q < 0.80 ? 6 : q < 0.92 ? 9 : 11;
    } else if (nearArtBiome(x, z) && src !== 2) {
      sp = q < 0.34 ? 11 : q < 0.54 ? 7 : q < 0.68 ? 2 : q < 0.80 ? 3 : q < 0.92 ? 0 : q < 0.97 ? 13 : 4;
    } else if (src === 2) {
      /* Hutan kota & sabuk hijau tol (mis. Taman Cattleya / Tol Tomang): 3 strata vertikal (raksasa 18m + kanopi 10-13m + bambu/understory 3.5m) */
      if (q < 0.13) sp = q2 < 0.55 ? 10 : 6;        // emergent giants (Trembesi Agung / Beringin berakar gantung)
      else if (q < 0.34) sp = 15;                   // understory semak tropis 3.5 m (memecah lantai hijau datar!)
      else if (q < 0.46) sp = 12;                   // rumpun bambu melengkung
      else if (q < 0.62) sp = 11;                   // Ketapang Kencana bertingkat pagoda
      else if (q < 0.78) sp = q2 < 0.5 ? 7 : 1;     // Mahoni & Trembesi
      else if (q < 0.91) sp = q2 < 0.6 ? 0 : 2;     // Angsana & Glodokan vertikal
      else if (q < 0.96) sp = 3;                    // Palem
      else if (q < 0.985) sp = 13;                  // Aksen langka Tabebuya Kuning (2.5%)
      else sp = q2 < 0.55 ? 14 : 5;                 // Aksen sangat langka Flamboyan / Bungur (1.5%)
    } else {
      if (sp !== 3 && h < 0.055) sp = h < 0.024 ? 13 : h < 0.042 ? 4 : 5;
      else if (sp === 0) sp = q < 0.28 ? 11 : q < 0.54 ? 7 : q < 0.68 ? 15 : 0;
      else if (sp === 1) sp = q2 < 0.30 ? 6 : q2 < 0.42 ? 14 : 1;
    }
  }
  TREES.push([x, z, sp, src]); }
/* [SHARED SPATIAL HASHES] Bangun 1x hash gedung (BH_ALL, 24m) & 1x hash jalan+rel (ROAD_H, 14m) dengan packed integer key (nol string alloc!) */
const _k2 = (gx, gz) => ((gx + 8192) << 15) | (gz + 8192);
const compactTrees = (dropFn) => {
  let w = 0;
  for (let i = 0; i < TREES.length; i++) {
    if (!dropFn(TREES[i])) TREES[w++] = TREES[i];
  }
  TREES.length = w;
};
const BH_G = 24, BH_ALL = new Map();
{
  const addRecB = r => {
    const hasHoles = r.r && r.r.length > 1;
    const oriented = (!r._ring || hasHoles) ? orient(r.r.map(pts2)) : null;
    const ring = r._ring || oriented[0];
    const holes = hasHoles && oriented.length > 1 ? oriented.slice(1) : null;
    let x0, z0, x1, z1;
    if (r._bb) { [x0, z0, x1, z1] = r._bb; }
    else { x0 = 1e9; x1 = -1e9; z0 = 1e9; z1 = -1e9; for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } }
    const e = { ring, holes, h: r.h || 0, mh: r.mh || 0, rf: r.rf || 0, lm: !!r.lm, mon: !!r.mon, lg: LENGGANG_IDS.has(r.id), x0, x1, z0, z1 };
    const gx0 = Math.floor(x0 / BH_G), gx1 = Math.floor(x1 / BH_G), gz0 = Math.floor(z0 / BH_G), gz1 = Math.floor(z1 / BH_G);
    for (let a = gx0; a <= gx1; a++) for (let b = gz0; b <= gz1; b++) {
      const k = _k2(a, b); let arr = BH_ALL.get(k); if (!arr) { arr = []; BH_ALL.set(k, arr); } arr.push(e);
    }
  };
  for (let i = 0; i < REC.b.length; i++) addRecB(REC.b[i]);
  for (let i = 0; i < REC.p.length; i++) addRecB(REC.p[i]);
}
const ROAD_G = 14, ROAD_H = new Map();
{
  const putR = (x, z, rad, kind, swPad) => {
    const k = _k2(Math.floor(x / ROAD_G), Math.floor(z / ROAD_G));
    let arr = ROAD_H.get(k); if (!arr) { arr = []; ROAD_H.set(k, arr); }
    arr.push([x, z, rad, kind, swPad]);
  };
  for (let i = 0; i < RAILPL.length; i++) {
    const R2 = RAILPL[i], pl = R2.pl, up = !!R2.y;
    for (let t = 0; t <= pl.L; t += 3) { const [x, z] = pl.at(t); putR(x, z, up ? 3.6 : 4.5, up ? 2 : 1, up ? 0 : 0.5); }
  }
  for (let i = 0; i < ROADS.length; i++) {
    const rd = ROADS[i], rc = rd.r.c || '', drv = DRIVE_ANY(rc), swP = SIDEWALK.has(rc) ? 2.4 : 0.8;
    if (!drv && rd.r.y) continue;
    for (let t = 0; t <= rd.pl.L; t += 3) {
      const [x, z] = rd.pl.at(t), up = rd.r.y && rd.yfn && rd.yfn(t) > 2.5;
      /* kind: 0=ground drive road, 2=elevated road, 3=non-drive footway/path */
      putR(x, z, rd.r.w * 0.5, up ? 2 : (drv ? 0 : 3), swP);
    }
  }
  for (let i = 0; i < REC.w.length; i++) {
    const r = REC.w[i], pl = new PL(pts2(r.p)), hw = (r.w || 6) * 0.5 + 3;
    for (let t = 0; t <= pl.L; t += 3) { const [x, z] = pl.at(t); putR(x, z, hw, 4, 0); }
  }
}
_vpM('spatialHashes', _vpt); _vpt = performance.now();
/* pohon pekarangan (inferensi, bukan data OSM): rumah & kampung OSM tanpa pohon di sekitarnya mendapat pisang / ketapang / angsana kecil
   di luar footprint 2–4 m, tidak di dalam gedung lain atau badan jalan, dan tidak dekat pohon yang sudah ada */
{
  const inB = (x, z, pad = 0) => {
    const gx0 = Math.floor((x - pad) / BH_G), gx1 = Math.floor((x + pad) / BH_G);
    const gz0 = Math.floor((z - pad) / BH_G), gz1 = Math.floor((z + pad) / BH_G);
    for (let a = gx0; a <= gx1; a++) for (let b = gz0; b <= gz1; b++) {
      const arr = BH_ALL.get(_k2(a, b)); if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const e = arr[i];
        if (x < e.x0 - pad || x > e.x1 + pad || z < e.z0 - pad || z > e.z1 + pad) continue;
        if (inRing(x, z, e.ring)) return true;
        if (pad > 0 && (inRing(x + pad, z, e.ring) || inRing(x - pad, z, e.ring) || inRing(x, z + pad, e.ring) || inRing(x, z - pad, e.ring))) return true;
      }
    }
    return false;
  };
  const onR = (x, z) => {
    const gx = Math.floor(x / ROAD_G), gz = Math.floor(z / ROAD_G);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = ROAD_H.get(_k2(gx + a, gz + b)); if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const q = arr[i]; if (q[3] === 2) continue;
        const lim = q[2] + (q[3] === 0 || q[3] === 3 ? q[4] + 1.2 : 1.2);
        const dx = q[0] - x, dz = q[1] - z;
        if (dx * dx + dz * dz < lim * lim) return true;
      }
    }
    return false;
  };
  /* Flat Uint8Array 8m occupancy grid (O(1) lookup, ZERO string allocs vs old Map<string>) */
  const TH_OX = Math.floor(SX0 / 8) - 2, TH_OZ = Math.floor(SZ0 / 8) - 2;
  const TH_W = Math.ceil(SW / 8) + 6, TH_H = Math.ceil(SD / 8) + 6;
  const TH_GRID = new Uint8Array(TH_W * TH_H);
  const setTH = (x, z) => {
    const ix = Math.floor(x / 8) - TH_OX, iz = Math.floor(z / 8) - TH_OZ;
    if (ix >= 0 && ix < TH_W && iz >= 0 && iz < TH_H) TH_GRID[iz * TH_W + ix] = 1;
  };
  for (let i = 0; i < TREES.length; i++) setTH(TREES[i][0], TREES[i][1]);
  const nearT = (x, z) => {
    const ix = Math.floor(x / 8) - TH_OX, iz = Math.floor(z / 8) - TH_OZ;
    const x0 = Math.max(0, ix - 1), x1 = Math.min(TH_W - 1, ix + 1);
    const z0 = Math.max(0, iz - 1), z1 = Math.min(TH_H - 1, iz + 1);
    for (let b = z0; b <= z1; b++) {
      const row = b * TH_W;
      for (let a = x0; a <= x1; a++) if (TH_GRID[row + a]) return true;
    }
    return false;
  };
  let nY = 0; const CAPY = CFG.isMobile ? 2600 : T3(5500, 20000, 29000);
  const _yCand = [];
  for (const B of MODB) { if (!/kampung|rumah/.test(B.typ)) continue; const q0 = hj(B.c[0] * 0.13, B.c[1] * 0.17); if (q0 > (B.typ === 'rumah' ? 0.55 : 0.35)) continue;
    const ring = B.ring; let bestL = 0, bi = 0; for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > bestL) { bestL = l; bi = k; } }
    for (const kk of [bi, (bi + 2) % ring.length]) { const a = ring[kk], b = ring[(kk + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 3) continue;
      const t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [t[1], -t[0]], u = l * (0.25 + 0.5 * hj(a[0], b[1])), o = 2.2 + hj(b[0], a[1]) * 2, x = a[0] + t[0] * u + n[0] * o, z = a[1] + t[1] * u + n[1] * o;
      if (nearT(x, z) || inB(x, z) || onR(x, z)) continue; const q = hj(x * 0.9, z * 1.1), sp = B.typ === 'kampung' ? (q < 0.55 ? 9 : q < 0.8 ? 8 : 0) : (q < 0.3 ? 9 : q < 0.6 ? 8 : q < 0.8 ? 4 : 0);
      _yCand.push([x, z, sp]); } }
  /* Penipisan merata se-slab (bukan potong urutan Utara->Selatan) agar pekarangan Kebayoran Baru/Senopati tetap rimbun! */
  const keepY = _yCand.length > CAPY ? CAPY / _yCand.length : 1;
  for (let i = 0; i < _yCand.length && nY < CAPY; i++) {
    const [x, z, sp] = _yCand[i];
    if (keepY < 1 && hj(x * 0.31 + 1.7, z * 0.29 + 3.1) > keepY) continue;
    if (nearT(x, z)) continue;
    TREES.push([x, z, sp, 3]); setTH(x, z); nY++;
  }
  /* lahan lepas (inferensi): rumpun pohon berkelompok (value noise) di grid 13 m yang ≥5 m dari gedung, di luar jalan, sungai, air,
     lapangan, parkir & plaza; rumput/taman OSM boleh. Hutan kota sudah berpohon dari data, jadi sel dekat pohon dilewati */
  const NOTREE = new Set(['pi', 'pa', 'wa', 'pv', 'sc', 'pf', 'pl', 'rg']), ARG = new Map(), AR_C = 64;
  for (const r of REC.a) {
    if (!NOTREE.has(r.t)) continue;
    const ring = orient(r.r.map(pts2))[0];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const item = [ring, x0, x1, z0, z1];
    for (let gx = Math.floor(x0 / AR_C); gx <= Math.floor(x1 / AR_C); gx++)
      for (let gz = Math.floor(z0 / AR_C); gz <= Math.floor(z1 / AR_C); gz++) {
        const k = _k2(gx, gz); let b = ARG.get(k); if (!b) { b = []; ARG.set(k, b); } b.push(item);
      }
  }
  const inA = (x, z) => {
    const arr = ARG.get(_k2(Math.floor(x / AR_C), Math.floor(z / AR_C)));
    if (!arr) return false;
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      if (x > a[1] && x < a[2] && z > a[3] && z < a[4] && inRing(x, z, a[0])) return true;
    }
    return false;
  };
  const vn = (x, z) => { const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g), a = hj(i, j), b = hj(i + 1, j), c = hj(i, j + 1), d = hj(i + 1, j + 1); return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w; };
  let nL = 0; const CAPL = CFG.isMobile ? 2400 : T3(5500, 21000, 31000), G = 13;
  const _lCand = [];
  let _gt0 = performance.now(), _gr = 0;
  for (let z = SZ0 + G / 2; z < SZ0 + SD; z += G) {
    if ((++_gr & 15) === 0 && performance.now() - _gt0 > 24) { await tick0(); _gt0 = performance.now(); }
    for (let x = SX0 + G / 2; x < SX0 + SW; x += G) {
      const px = x + (hj(x, z) - 0.5) * G * 0.8, pz = z + (hj(z, x) - 0.5) * G * 0.8; if (vn(px * 0.018, pz * 0.018) < 0.46 + 0.1 * hj(px * 3, pz)) continue;
      if (nearT(px, pz) || onR(px, pz) || inB(px, pz, 5) || inA(px, pz)) continue;
      const isM = isMonasZone(px, pz);
      const q = hj(px * 1.7, pz * 0.3), sp = isM
        ? (q < 0.3 ? 0 : q < 0.5 ? 7 : q < 0.65 ? 8 : q < 0.78 ? 9 : q < 0.88 ? 3 : 1)
        : nearWaterBiome(px, pz)
          ? (q < 0.32 ? 12 : q < 0.56 ? 15 : q < 0.74 ? 0 : q < 0.88 ? 6 : 9)
          : (q < 0.22 ? 11 : q < 0.40 ? 15 : q < 0.56 ? 7 : q < 0.68 ? 12 : q < 0.80 ? 0 : q < 0.90 ? 1 : q < 0.96 ? 3 : 13);
      _lCand.push([px, pz, sp, isM ? 1 : 0]);
    }
  }
  /* Pohon Monas diprioritaskan 100% utuh; sisanya ditipiskan merata di seluruh slab (GBK/Senayan/Taman Literasi/Blok M tak pernah terpotong habis!) */
  const keepL = _lCand.length > CAPL ? CAPL / _lCand.length : 1;
  for (let i = 0; i < _lCand.length && nL < CAPL; i++) {
    const [px, pz, sp, isM] = _lCand[i];
    if (!isM && keepL < 1 && hj(px * 0.23 + 5.1, pz * 0.19 + 2.7) > keepL) continue;
    if (nearT(px, pz)) continue;
    TREES.push([px, pz, sp, 3]); setTH(px, pz); nL++;
  }
  /* Pepohonan rimbun koridor Tol Jakarta-Merak (berm pemisah Arjuna Utara/Selatan + bantaran barat Kali Grogol + grove Tanjung Duren!) */
  {
    const plantCor = (x, z, sp) => {
      if (x < SX0 + 8 || x > SX1 - 8 || z < SZ0 + 8 || z > SZ1 - 8) return;
      if (inB(x, z) || onR(x, z)) return;
      TREES.push([x, z, sp, 1]); setTH(x, z);
    };
    const rdTolN = ROADS.find(x => x.r.id === 'w509530222'), rdTolS = ROADS.find(x => x.r.id === 'w509530221');
    if (rdTolN) for (let s = 12; s < rdTolN.pl.L - 10; s += 14) {
      const [px, pz, tx, tz] = rdTolN.pl.at(s), sg = (-tx) < 0 ? 1 : -1, nx = tz * sg, nz = -tx * sg, nl = Math.hypot(nx, nz) || 1;
      const m = Math.floor(s) % 5;
      plantCor(px + (nx / nl) * 9.5, pz + (nz / nl) * 9.5, m === 0 ? 11 : m === 1 ? 7 : m === 2 ? 15 : m === 3 ? 2 : 13);
    }
    if (rdTolS) for (let s = 12; s < rdTolS.pl.L - 10; s += 14) {
      const [px, pz, tx, tz] = rdTolS.pl.at(s), sg = (-tx) > 0 ? 1 : -1, nx = tz * sg, nz = -tx * sg, nl = Math.hypot(nx, nz) || 1;
      const m = Math.floor(s) % 5;
      plantCor(px + (nx / nl) * 9.5, pz + (nz / nl) * 9.5, m === 0 ? 11 : m === 1 ? 0 : m === 2 ? 15 : m === 3 ? 7 : 12);
    }
    /* Bantaran hijau sisi barat Kali Grogol (3 strata alami: bambu, trembesi, ketapang, understory!) */
    for (let x = -3990; x <= -3890; x += 13) for (let z = -168; z <= 8; z += 13) {
      const px = x + (hj(x, z) - 0.5) * 6, pz = z + (hj(z, x) - 0.5) * 6, q = hj(px, pz);
      if (hj(px * 0.7, pz * 0.9) > 0.22) plantCor(px, pz, q < 0.24 ? 12 : q < 0.44 ? 15 : q < 0.64 ? 11 : q < 0.82 ? 1 : 6);
    }
    /* Grove pepohonan rimbun sudut barat-daya komplek 5-bay Tanjung Duren Selatan */
    for (let x = -4195; x <= -4035; x += 12) for (let z = -14; z <= 62; z += 12) {
      const px = x + (hj(x, z) - 0.5) * 5, pz = z + (hj(z, x) - 0.5) * 5, q = hj(px, pz);
      if (hj(px * 0.5, pz * 0.8) > 0.18) plantCor(px, pz, q < 0.24 ? 15 : q < 0.48 ? 11 : q < 0.72 ? 1 : q < 0.92 ? 7 : 13);
    }

    /* =========================================================================
       JAKARTA SELATAN VARIATIVE TROPICAL URBAN FORESTRY ENGINE (z >= 2400)
       Mengatasi defisit pohon 12.6x di OSM Jaksel (1.583 vs 19.937 Jakpus!)
       menggunakan 7 palet ekologi distrik di SELURUH 16 spesies SPEC[0..15]
       (ZERO pohon generik seragam, 100% bebas aspal, gedung, & flyover rendah!)
       ========================================================================= */
    const CAP_JS = CFG.isMobile ? 1200 : T3(6000, 18500, 23000);
    let nJs = 0;
    const pickSp = (q, cdf) => {
      for (let i = 0; i < cdf.length; i++) if (q <= cdf[i][0]) return cdf[i][1];
      return cdf[cdf.length - 1][1];
    };
    const PAL_KEBAYORAN = [[0.24, 7], [0.44, 0], [0.62, 11], [0.74, 5], [0.84, 4], [0.90, 14], [0.95, 8], [1.0, 15]];
    const PAL_BOULEVARD = [[0.28, 3], [0.48, 4], [0.64, 13], [0.84, 11], [0.94, 2], [1.0, 15]];
    const PAL_RAINFOR   = [[0.22, 10], [0.38, 6], [0.54, 1], [0.68, 12], [0.78, 14], [0.88, 0], [1.0, 15]];
    const PAL_DPR_ARB   = [[0.28, 7], [0.48, 10], [0.68, 3], [0.82, 11], [0.90, 13], [0.95, 6], [1.0, 15]];
    const PAL_PARK      = [[0.18, 6], [0.36, 11], [0.52, 4], [0.66, 5], [0.76, 14], [0.84, 12], [0.92, 13], [1.0, 15]];
    const PAL_RIPARIAN  = [[0.30, 12], [0.50, 6], [0.68, 9], [0.84, 0], [1.0, 15]];
    const PAL_ISLAND    = [[0.36, 11], [0.60, 1], [0.80, 3], [0.92, 0], [1.0, 15]];
    const PAL_SULTAN    = [[0.34, 3], [0.54, 11], [0.72, 6], [0.86, 1], [0.94, 12], [1.0, 15]]; // Lush tropical palms & emerald resort greens (ZERO autumn orange!)
    const PAL_SEMANGGI  = [[0.24, 10], [0.42, 6], [0.60, 11], [0.74, 1], [0.83, 3], [0.90, 4], [0.96, 13], [1.0, 15]]; // 1:1 GMap Semanggi lush deep emerald rainforest canopy (ZERO orange flamboyan!)

    const plantJS = (x, z, sp, src = 1, skipNear = false, minDeckY = 13.5) => {
      if (nJs >= CAP_JS) return false;
      if (x < SX0 + 10 || x > SX1 - 10 || z < 2380 || z > SZ1 - 10) return false;
      if (!skipNear && nearT(x, z)) return false;
      if (inB(x, z, 1.4) || onR(x, z)) return false;
      const ed = window.__elevDeckAt?.(x, z, 2.8);
      if (ed && ed.deckY < minDeckY) return false;
      TREES.push([x, z, sp, src]);
      setTH(x, z);
      nJs++;
      return true;
    };

    /* 0) PRIORITAS UTAMA — SEMANGGI 360° REAL WIND-PHYSICAL FORESTRY (1:1 Google Maps Satellite!):
          - Semua 9 poligon Taman Semanggi (4 kelopak daun semanggi + jalur tepi) dipenuhi hutan kota 3 strata
            (ZERO bola Icosahedron palsu — 100% pohon fisik bergoyang angin dari SPEC[0..15]!)
          - Plaza Parkir Timur Senayan (w403720910, w403720911): 10 lorong sejajar pohon peneduh rapat (persis satelit!)
          - The Sultan Hotel & Lagoon tropical resort gardens + Polda Metro Jaya + Unika Atma Jaya + Hutan Kota Plataran + Taman Literasi! */
    const SEMANGGI_PETALS = new Set([
      'w33885659', 'w33885662', 'w33885667', 'w33885668', 'w33885679',
      'w33885680', 'w369519922', 'w369519931', 'w1330582150',
    ]);
    for (const r of REC.a) {
      if (!SEMANGGI_PETALS.has(r.id)) continue;
      const ring = orient(r.r.map(pts2))[0];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      for (let gx = x0 + 2.5; gx < x1 - 2.5; gx += 5.8) {
        for (let gz = z0 + 2.5; gz < z1 - 2.5; gz += 5.8) {
          const px = gx + (hj(gx * 0.47, gz * 0.39) - 0.5) * 3.4;
          const pz = gz + (hj(gz * 0.53, gx * 0.31) - 0.5) * 3.4;
          if (!inRing(px, pz, ring)) continue;
          const sp = pickSp(hj(px * 0.83, pz * 0.67), PAL_SEMANGGI);
          plantJS(px, pz, sp, 0, true, 14.5);
        }
      }
    }
    /* Plaza Parkir Timur Senayan (w403720910 & w403720911): 10 baris sejajar pohon peneduh rapat (1:1 foto satelit GMap!) */
    for (const r of REC.a) {
      if (r.id !== 'w403720910' && r.id !== 'w403720911') continue;
      const ring = orient(r.r.map(pts2))[0];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      for (let gx = x0 + 8; gx < x1 - 8; gx += 12.0) {
        for (let gz = z0 + 6; gz < z1 - 6; gz += 15.5) {
          const px = gx + (hj(gx * 0.29, gz * 0.41) - 0.5) * 2.2;
          const pz = gz + (hj(gz * 0.37, gx * 0.23) - 0.5) * 2.2;
          if (!inRing(px, pz, ring)) continue;
          plantJS(px, pz, pickSp(hj(px * 0.71, pz * 0.53), PAL_ISLAND), 0, true);
        }
      }
    }
    /* The Sultan Hotel Lagoon Resort Gardens (-2160..-1880, 3680..4140), Polda Metro Jaya (-1960..-1520, 4120..4480),
       Unika Atma Jaya (-1430..-1210, 3760..4010), Hutan Kota Plataran (-2340..-2120, 4160..4360), & Taman Literasi (-3250..-3130, 6530..6660) */
    const lushZones = [
      [-2160, -1875, 3660, 4145, 9.5, PAL_SULTAN],
      [-1975, -1530, 4125, 4490, 9.2, PAL_SEMANGGI],
      [-1460, -1210, 3720, 4020, 9.5, PAL_SEMANGGI],
      [-1695, -1525, 3675, 3810, 9.2, PAL_SEMANGGI],
      [-2360, -2100, 4150, 4370, 8.5, PAL_RAINFOR],
      [-3260, -3130, 6530, 6660, 8.5, PAL_PARK],
    ];
    for (const [zx0, zx1, zz0, zz1, stp, pal] of lushZones) {
      for (let gx = zx0; gx <= zx1; gx += stp) {
        for (let gz = zz0; gz <= zz1; gz += stp) {
          const px = gx + (hj(gx * 0.43, gz * 0.37) - 0.5) * (stp * 0.58);
          const pz = gz + (hj(gz * 0.51, gx * 0.29) - 0.5) * (stp * 0.58);
          /* Jaga lintasan & rumput Stadion Polda Metro Jaya (-1755, 4321) + kolam Lagoon/Koi/Residence & 7 lapangan tenis Sultan tetap lapang! */
          if (Math.hypot(px + 1755, pz - 4321) < 52) continue;
          if (px > -1998 && px < -1958 && pz > 3862 && pz < 3896) continue; // Hotel Lagoon Swimming Pool
          if (px > -2054 && px < -2020 && pz > 3866 && pz < 3898) continue; // Lagoon Koi Pond
          if (px > -2054 && px < -2020 && pz > 3958 && pz < 4028) continue; // Residence Pool Courtyard (r9131415)
          if (px > -1990 && px < -1932 && pz > 3936 && pz < 4050) continue; // East Resort Tennis Courts
          if (px > -2082 && px < -2022 && pz > 4076 && pz < 4108) continue; // South Blue Tennis Courts
          if (px > -2078 && px < -2046 && pz > 3816 && pz < 3838) continue; // Lagoon Tower Porte-Cochère driveway
          if (inA(px, pz)) continue;
          plantJS(px, pz, pickSp(hj(px * 0.89, pz * 0.61), pal), 0, true);
        }
      }
    }

    /* 1) KEBAYORAN BARU, SENOPATI, GUNAWARMAN & DHARMAWANGSA (Tuinstad Garden City)
          + BULEVAR SUDIRMAN, SCBD, SATRIO, RASUNA SAID & MEGA KUNINGAN */
    for (let ri = 0; ri < ROADS.length && nJs < CAP_JS; ri++) {
      const rd = ROADS[ri], r = rd.r;
      if (r.y || r.underpass) continue;
      const pMid = rd.pl.at(rd.pl.L * 0.5);
      if (pMid[1] < 2400) continue;
      const rc = r.c || '';
      const isMain = /^(trunk|primary|secondary)$/.test(rc);
      const isRes  = /^(tertiary|residential|unclassified)$/.test(rc);
      if (!isMain && !isRes) continue;
      const inKebayoran = pMid[1] >= 4500 && pMid[0] <= -950;
      const step = isMain ? 14.5 : (inKebayoran ? 13.0 : 21.0);
      const off = (r.w || 6) * 0.5 + (SIDEWALK.has(rc) ? 4.2 : 2.8);
      for (let s = 8; s < rd.pl.L - 8 && nJs < CAP_JS; s += step) {
        const [x, z, tx, tz] = rd.pl.at(s);
        for (const sd of [-1, 1]) {
          const px = x + tz * sd * off, pz = z - tx * sd * off;
          if (inA(px, pz)) continue;
          const q = hj(px * 0.67 + s * 0.13, pz * 0.71 - sd * 3.1);
          const pal = isMain
            ? (px > -2550 && pz < 5800 ? PAL_BOULEVARD : PAL_KEBAYORAN)
            : (inKebayoran ? PAL_KEBAYORAN : PAL_PARK);
          plantJS(px, pz, pickSp(q, pal), 1);
        }
      }
    }

    /* 2) TAMAN KOTA, HUTAN KOTA GBK, TAMAN BENDERA PUSAKA (AYODYA/LANGSAT),
          TAMAN MATARAM, PATTIMURA, PATRA KUNINGAN, SCBD PARK & ARBORETUM DPR/KLHK */
    const GREEN_T = new Set(['pk', 'fo', 'gd', 'gr']);
    for (const r of REC.a) {
      if (nJs >= CAP_JS) break;
      const ring = orient(r.r.map(pts2))[0];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      if (z1 < 2400) continue;
      const wA = x1 - x0, dA = z1 - z0;
      if (GREEN_T.has(r.t)) {
        const inDpr = x0 > -3460 && x1 < -2480 && z0 > 2420 && z1 < 3250;
        const inGbk = x0 > -3450 && x1 < -2150 && z0 > 3150 && z1 < 4680;
        const pal = inDpr ? PAL_DPR_ARB : inGbk ? PAL_RAINFOR : PAL_PARK;
        const gStep = inGbk || inDpr ? 11.5 : 10.5;
        for (let gx = x0 + 4; gx < x1 - 4 && nJs < CAP_JS; gx += gStep) {
          for (let gz = z0 + 4; gz < z1 - 4 && nJs < CAP_JS; gz += gStep) {
            const px = gx + (hj(gx * 0.41, gz * 0.37) - 0.5) * 6.5;
            const pz = gz + (hj(gz * 0.53, gx * 0.29) - 0.5) * 6.5;
            /* Bebaskan halaman parterre, lapangan rumput upacara Gedung Nusantara & koridor Gerbang Pancasila DPR! */
            if (Math.hypot(px + 2950, pz - 2915) < 58 || Math.hypot(px + 2724, pz - 2766) < 34) continue;
            if (!inRing(px, pz, ring)) continue;
            const q = hj(px * 0.89, pz * 0.61);
            if (hj(px * 0.17, pz * 0.19) < 0.16) continue;
            plantJS(px, pz, pickSp(q, pal), 1);
          }
        }
      } else if ((r.t === 'pa' || r.t === 'sc' || r.t === 'pl') && wA * dA >= 4200) {
        /* 3) PULAU PENEDUH PARKIR BESAR & KAMPUS (Parkir Timur Senayan, Parkir DPR, Atma Jaya, Al-Azhar, PTIK, Polda!) */
        for (let gx = x0 + 9; gx < x1 - 9 && nJs < CAP_JS; gx += 22) {
          for (let gz = z0 + 9; gz < z1 - 9 && nJs < CAP_JS; gz += 22) {
            const px = gx + (hj(gx * 0.23, gz * 0.31) - 0.5) * 3.5;
            const pz = gz + (hj(gz * 0.29, gx * 0.41) - 0.5) * 3.5;
            if (!inRing(px, pz, ring)) continue;
            plantJS(px, pz, pickSp(hj(px * 0.77, pz * 0.63), PAL_ISLAND), 1);
          }
        }
      }
    }

    /* 4) ARBORETUM PAGAR DPR/MPR RI + BARISAN PALEM RAJA AKSIAL GERBANG PANCASILA */
    {
      const dprScreen = [
        [-2832, 2652], [-2746, 2746], [-2664, 2834], [-2588, 2920],
        [-2742, 3058], [-2842, 3098], [-3092, 3160], [-3264, 3126],
        [-3346, 3092], [-3374, 2862], [-3328, 2778], [-3144, 2750], [-2940, 2674],
      ];
      for (let i = 0; i < dprScreen.length - 1; i++) {
        const [ax, az] = dprScreen[i], [bx, bz] = dprScreen[i + 1], L = Math.hypot(bx - ax, bz - az);
        for (let s = 4; s < L - 4; s += 11) {
          const px = ax + (bx - ax) * (s / L), pz = az + (bz - az) * (s / L);
          if (Math.hypot(px + 2706, pz - 2785) < 22) continue;
          plantJS(px, pz, pickSp(hj(px * 0.51, pz * 0.73), PAL_DPR_ARB), 1);
        }
      }
      /* Barisan formal Palem Raja (SPEC 3) mengapit bulevar masuk Gerbang Pancasila menuju Gedung Nusantara */
      for (let k = 0; k < 10; k++) {
        const t = k / 9;
        const ax = -2720 + t * (-2932 - (-2720)), az = 2800 + t * (2905 - 2800);
        for (const sd of [-1, 1]) plantJS(ax + sd * 13.5, az - sd * 11.5, 3, 0, true);
      }
    }

    /* 5) BANTARAN HIJAU KALI KRUKUT & KALI GROGOL JAKARTA SELATAN (3-strata riparian!) */
    for (const r of REC.w) {
      if (nJs >= CAP_JS) break;
      const pl = new PL(pts2(r.p));
      if (pl.L < 24) continue;
      const hw = (r.w || 6) * 0.5;
      for (let s = 6; s < pl.L - 6 && nJs < CAP_JS; s += 11.5) {
        const [x, z, tx, tz] = pl.at(s);
        if (z < 2400) continue;
        for (const sd of [-1, 1]) {
          const offW = hw + 5.2 + hj(s, sd * 7.3) * 4.5;
          const px = x + tz * sd * offW, pz = z - tx * sd * offW;
          plantJS(px, pz, pickSp(hj(px * 0.83, pz * 0.47), PAL_RIPARIAN), 1);
        }
      }
    }

    /* 6) TAMBAHAN KANOPISASI PEKARANGAN KEBAYORAN BARU & SENOPATI (agar rimbun persis foto udara!) */
    for (let z = 4580; z < SZ1 - 14 && nJs < CAP_JS; z += 15) {
      for (let x = SX0 + 14; x < -950 && nJs < CAP_JS; x += 15) {
        const px = x + (hj(x * 0.37, z * 0.29) - 0.5) * 9.5;
        const pz = z + (hj(z * 0.43, x * 0.23) - 0.5) * 9.5;
        if (inA(px, pz)) continue;
        if (hj(px * 0.19, pz * 0.21) < 0.28) continue;
        plantJS(px, pz, pickSp(hj(px * 0.91, pz * 0.57), PAL_KEBAYORAN), 3);
      }
    }
    window.__jakselTreesPlanted = nJs;
  }
  window.__yardTrees = [nY, nL]; }
/* Pelataran Merdeka (148×148 m), 4 bulevar Silang Monas (20×186 m), & 8 parterre bunga bebas pohon liar, lalu ditanam barisan formal Palem Raja mengapit ke-4 bulevar */
if (ctx.state.MONAS) { const [mx, mz] = ctx.state.MONAS.c;
  compactTrees(t => {
    const dx = Math.abs(t[0] - mx), dz = Math.abs(t[1] - mz);
    return (dx < 77 && dz < 77)
      || (dx < 14 && dz < 188) || (dz < 14 && dx < 188)
      || (dx > 85 && dx < 152 && dz > 12 && dz < 33) || (dz > 85 && dz < 152 && dx > 12 && dx < 33);
  });
  /* barisan formal Palem Raja (sp = 3) mengapit ke-4 bulevar Silang Monas */
  for (let k = 0; k < 4; k++) { const cf = LK.frame(mx, mz, k * Math.PI / 2);
    for (const dP of [84, 102, 120, 138, 156, 174]) for (const sd of [-1, 1]) { const [px, pz] = cf.P(dP, sd * 12.6); TREES.push([px, pz, 3, 0]); } }
}
/* The Sultan Hotel & Residence Jakarta — formal Royal Palms flanking Lagoon Tower Arrival Ramp & Hotel Main Lagoon Pool (prot=2 so finalPush never shoves them into the ramp/pool!) */
{
  for (const [px, pz] of [
    [-2086, 3816.5], [-2078, 3816.5], [-2070, 3816.5],
    [-2086, 3836.5], [-2078, 3836.5], [-2070, 3836.5],
    [-1996, 3866],   [-1994, 3888],   [-1962, 3864], [-1958, 3890],
  ]) TREES.push([px, pz, 3, 0, 0.95, 2]);
}
/* bebas pohon di koridor JPO & pendaratan tangganya agar kanopi & tangga JPO tidak tertelan tajuk pohon tepi jalan */
if (JPO_CLEAR.length) {
  compactTrees(t => {
    const tx = t[0], tz = t[1];
    for (let j = 0; j < JPO_CLEAR.length; j++) {
      const a = JPO_CLEAR[j][0], b = JPO_CLEAR[j][1];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const u = Math.max(-0.45, Math.min(1.45, ((tx - a[0]) * dx + (tz - a[1]) * dz) / l2));
      const ex = a[0] + dx * u - tx, ez = a[1] + dz * u - tz;
      if (ex * ex + ez * ez < 72.25) return true;
    }
    return false;
  });
}
/* tapak tribun Air Mancur Menari (ujung kolam Pesona yang jauh dari Monas) bebas pohon */
{ const FP2 = (DX.fount?.p || []).find(f => f.n === 'Taman Air Mancur Pesona Monas');
  if (FP2 && ctx.state.MONAS) { const ring2 = orient([pts2(FP2.r)])[0], o = LK.obbOf(ring2);
    const uv = ring2.map(([x, z]) => [(x - o.cx) * o.u[0] + (z - o.cz) * o.u[1], (x - o.cx) * o.v[0] + (z - o.cz) * o.v[1]]);
    const u0 = Math.min(...uv.map(q => q[0])), u1 = Math.max(...uv.map(q => q[0])), v0 = Math.min(...uv.map(q => q[1])), v1 = Math.max(...uv.map(q => q[1])), vc = (v0 + v1) / 2;
    const [xA, zA] = o.P(u0, vc), [xB, zB] = o.P(u1, vc), M = ctx.state.MONAS.c;
    const ue = Math.hypot(xA - M[0], zA - M[1]) > Math.hypot(xB - M[0], zB - M[1]) ? u0 : u1, dir = ue === u0 ? -1 : 1, uc = ue + dir * 5;
    const halfV = (v1 - v0) / 2 - 1;
    compactTrees(t => {
      const du = (t[0] - o.cx) * o.u[0] + (t[1] - o.cz) * o.u[1], dv = (t[0] - o.cx) * o.v[0] + (t[1] - o.cz) * o.v[1];
      return Math.abs(du - uc) < 8 && Math.abs(dv - vc) < halfV;
    }); } }
/* bebaskan Monumen Pembebasan Irian Barat, Amfiteater + Kolam, Track Lari Lapangan Banteng, Terowongan Silaturahim, Plaza Katedral, & Gerbang Pasar Baru dari pohon */
const _noTreeRects = ctx.CUSTOM_NO_TREE_RECTS || [];
compactTrees(t => {
  const tx = t[0], tz = t[1];
  const inLBTrack = Math.abs(tx - 744) < 42 && Math.abs(tz + 1542) < 34;
  const inKatPlaza = Math.abs(tx - 600) < 16 && Math.abs(tz + 1598) < 18;
  const inPosBlocCanopy = Math.hypot(tx - 674, tz + 1867) < 12;
  const inUrsulaTightCourt = Math.hypot(tx - 682, tz + 1705) < 11;
  const inSilat = Math.hypot(tx - 524, tz + 1566) < 11 || Math.hypot(tx - 576, tz + 1586) < 11;
  const inTarPod = tx > -4058 && tx < -3916 && tz > -408 && tz < -263;
  let inCustomNoTree = false;
  for (let r = 0; r < _noTreeRects.length; r++) {
    const rc = _noTreeRects[r];
    if (tx > rc[0] && tx < rc[1] && tz > rc[2] && tz < rc[3]) { inCustomNoTree = true; break; }
  }
  return Math.hypot(tx - 817.2, tz + 1470.5) < 26 || Math.hypot(tx - 817.2, tz + 1424.5) < 42 || inLBTrack || inKatPlaza || inPosBlocCanopy || inUrsulaTightCourt || inSilat || inTarPod || inCustomNoTree || Math.hypot(tx - 806.4, tz + 1939.2) < 14;
});
/* Bersihkan pohon prosedural (src !== 0) yang menembus apron komersial / minimarket / ruko / gerbang parkir (O(1) spatial hash dari PARCEL_STORE + MODB!) */
if (!ctx.PARCEL_STORE && ctx.PARCEL_ASSETS_PROMISE) {
  try { const _pa = await ctx.PARCEL_ASSETS_PROMISE; if (_pa?.store) ctx.PARCEL_STORE = _pa.store; } catch {}
}
if (ctx.PARCEL_STORE && ctx.MODB && ctx.MODB.length) {
  const _AP_G = 24, _AP_H = new Map();
  const _tmpP = { frontEdge: 255, frontClearM: 0 };
  for (let i = 0; i < ctx.MODB.length; i++) {
    const B = ctx.MODB[i];
    const typ = B?.r?.typ;
    if (typ !== 'komersial' && typ !== 'ruko') continue;
    const rg = B.ring;
    if (!rg || rg.length < 3) continue;
    const rec = ctx.PARCEL_STORE.readInto(B.r.id, _tmpP);
    if (!rec || rec.frontEdge >= rg.length || rec.frontClearM < 2.2) continue;
    const a = rg[rec.frontEdge], b = rg[(rec.frontEdge + 1) % rg.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 3.2) continue;
    const tx = dx / l, tz = dz / l, nx = tz, nz = -tx;
    const apD = Math.min(typ === 'komersial' ? 7.8 : 5.4, Math.max(1.8, rec.frontClearM - 0.32));
    const entry = { ax: a[0], az: a[1], tx, tz, nx, nz, l, apD };
    const x0 = Math.min(a[0], b[0], a[0] + nx * apD, b[0] + nx * apD) - 1.0;
    const x1 = Math.max(a[0], b[0], a[0] + nx * apD, b[0] + nx * apD) + 1.0;
    const z0 = Math.min(a[1], b[1], a[1] + nz * apD, b[1] + nz * apD) - 1.0;
    const z1 = Math.max(a[1], b[1], a[1] + nz * apD, b[1] + nz * apD) + 1.0;
    const gx0 = Math.floor(x0 / _AP_G), gx1 = Math.floor(x1 / _AP_G);
    const gz0 = Math.floor(z0 / _AP_G), gz1 = Math.floor(z1 / _AP_G);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const k = _k2(gx, gz);
      let arr = _AP_H.get(k);
      if (!arr) { arr = []; _AP_H.set(k, arr); }
      arr.push(entry);
    }
  }
  if (_AP_H.size) {
    compactTrees(t => {
      if (t[3] === 0) return false; // pertahankan pohon hero terkurasi
      const tx = t[0], tz = t[1];
      const arr = _AP_H.get(_k2(Math.floor(tx / _AP_G), Math.floor(tz / _AP_G)));
      if (!arr) return false;
      for (let j = 0; j < arr.length; j++) {
        const e = arr[j];
        const rx = tx - e.ax, rz = tz - e.az;
        const u = rx * e.tx + rz * e.tz;
        const o = rx * e.nx + rz * e.nz;
        if (u > -0.35 && u < e.l + 0.35 && o > 0.08 && o < e.apD) return true;
      }
      return false;
    });
  }
}
  _vpM('treePlace', _vpt); _vpt = performance.now();
  /* JARAK BEBAS POHON–GEDUNG (pakai ulang BH_ALL + AABB early-reject + d2 tanpa sqrt di inner edge loop!) */
{ const CR = SPEC_CR, TH = SPEC_TH;
  const probe = (x, z, R2, minH) => {
    let best = null;
    const gx0 = Math.floor((x - R2) / BH_G), gx1 = Math.floor((x + R2) / BH_G);
    const gz0 = Math.floor((z - R2) / BH_G), gz1 = Math.floor((z + R2) / BH_G);
    for (let a = gx0; a <= gx1; a++) for (let b = gz0; b <= gz1; b++) {
      const arr = BH_ALL.get(_k2(a, b)); if (!arr) continue;
      for (let ei = 0; ei < arr.length; ei++) {
        const e = arr[ei];
        if (e.mon || e.h < minH) continue;
        if (x < e.x0 - R2 || x > e.x1 + R2 || z < e.z0 - R2 || z > e.z1 + R2) continue;
        const { sd, cp, en } = signedDistToPolygonWithHoles(x, z, e.ring, e.holes, inRing);
        if (!best || sd < best.sd) {
          best = { sd, cp, en, h: e.h, rf: e.rf, lm: e.lm, lg: e.lg };
        }
      }
    }
    return best;
  };
  let moved = 0, shrunk = 0, dropped = 0; const keep = [];
  for (const t of TREES) { const [x, z, sp, src] = t, sc = (src === 0 ? 1.05 : 0.95) * (0.75 + 0.5 * hj(x, z)), cr = CR[sp] * sc, trunkTop = (SPEC[sp]?.H || 10) * sc * TH[sp];
    let b = probe(x, z, cr + 5.5, 2.5); if (!b) { keep.push(t); continue; }
    if (b.rf === 2 || b.lg) {
      /* kanopi terbuka & Lenggang Jakarta IRTI: bersihkan zona tepi teritis agar paviliun & kios terlihat lapang */
      const pad = b.lg ? cr * 0.85 + 2.8 : cr * 0.65 + 1.4;
      if (b.sd > pad) { keep.push(t); continue; }
      const nx = b.cp[0] + b.en[0] * (pad + 0.4), nz = b.cp[1] + b.en[1] * (pad + 0.4), b2 = probe(nx, nz, cr + 2, 2.5);
      if (!b2 || b2.sd > cr * 0.6) { t[0] = nx; t[1] = nz; moved++; keep.push(t); continue; }
      dropped++; continue;
    }
    if (b.lm && b.sd < cr * 0.72 + 4.2) {
      /* landmark heritage (Istana Merdeka, Katedral, Immanuel, Museum Nasional, GKJ): bebaskan tangga & serambi kolom dari pohon yang menabrak */
      const want = cr * 0.78 + 4.8, nx = b.cp[0] + b.en[0] * want, nz = b.cp[1] + b.en[1] * want, b2 = probe(nx, nz, cr + 2, 2.5);
      if (!b2 || b2.sd > cr * 0.65) { t[0] = nx; t[1] = nz; moved++; keep.push(t); continue; }
      dropped++; continue;
    }
    if (b.sd > cr * 0.55) { keep.push(t); continue; }
    if (b.sd > 0 && b.h < trunkTop) { keep.push(t); continue; } // gedung rendah di bawah tajuk: boleh dinaungi
    const want = b.sd < 0.3 ? cr * 0.55 + 0.4 : cr * 0.55, nx = b.cp[0] + b.en[0] * want, nz = b.cp[1] + b.en[1] * want, b2 = probe(nx, nz, cr + 2, 2.5);
    if (!b2 || b2.sd > cr * 0.45 || (b2.sd > 0 && b2.h < trunkTop)) { t[0] = nx; t[1] = nz; moved++; keep.push(t); continue; }
    if (src === 3 || b.sd < 0.3) { dropped++; continue; } // inferensi / batang terjepit: buang
    const f = Math.max(0.5, b.sd / (cr * 0.55)); if (f < 0.55) { dropped++; continue; } t[4] = f; shrunk++; keep.push(t); }
  TREES.length = 0; TREES.push(...keep);
  /* Kompleks Istana Kepresidenan: bebaskan koridor pandang depan Istana Merdeka (Lapangan Upacara 17 Agustus & tiang bendera),
     Halaman Tengah, pelataran Masjid Baiturrahim, & pelataran Istana Negara dari pohon liar yang menghalangi fasad; lalu tanam Palem Raja simetris mengapit halaman */
  { const clrIst = (x, z) =>
      (x > -395 && x < -333 && z > -1456 && z < -1383) || // Lapangan Upacara 17 Agustus & serambi Istana Merdeka
      (x > -394 && x < -356 && z > -1644 && z < -1524) || // sumbu Halaman Tengah & air mancur
      (x > -464 && x < -414 && z > -1502 && z < -1449) || // pelataran Masjid Baiturrahim
      (x > -432 && x < -341 && z > -1784 && z < -1738) || // pelataran depan Istana Negara
      (x > -168 && x < -62 && z > -1426 && z < -1379);     // pelataran upacara depan Mahkamah Agung RI
    compactTrees(t => clrIst(t[0], t[1]));
    for (const px of [-391.5, -338.5]) for (const pz of [-1392, -1404, -1418, -1432]) TREES.push([px, pz, 2, 0, 1.05]); // barisan Palem Raja halaman depan Istana Merdeka
    for (const px of [-160, -144, -84, -68]) TREES.push([px, -1386, 2, 0, 1.0]); // Palem Raja mengapit depan Mahkamah Agung RI
    for (const [px, pz] of [[-412, -1436], [-412, -1402], [-314, -1436], [-314, -1402], [-398, -1564], [-354, -1564], [-398, -1608], [-354, -1608]]) TREES.push([px, pz, 2, 0, 1.0]);
  }
  window.__treeClear = { moved, shrunk, dropped, kept: TREES.length }; }
/* POHON vs REL & BADAN JALAN (pakai ulang ROAD_H yang sudah dibangun 1x!) */
let _hitRoad = null, _worstBld = null, _minBldSignedDist = null;
{ const CR = SPEC_CR;
  const hit = (x, z, cr) => {
    let worst = null;
    const gx = Math.floor(x / ROAD_G), gz = Math.floor(z / ROAD_G);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = ROAD_H.get(_k2(gx + a, gz + b)); if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const q = arr[i]; if (q[3] > 2) continue;
        const lim = q[3] === 0 ? q[2] - 0.2 : q[3] === 1 ? q[2] : q[2] + cr * 0.45;
        const dx = q[0] - x, dz = q[1] - z, d2 = dx * dx + dz * dz;
        if (d2 < lim * lim) {
          const d = Math.sqrt(d2);
          if (!worst || lim - d > worst[0]) worst = [lim - d, q, d];
        }
      }
    }
    return worst;
  };
  _hitRoad = hit;
  let railDrop = 0, roadMove = 0; const keep = [];
  for (const t of TREES) { const sc = (t[3] === 0 ? 1.05 : 0.95) * (0.75 + 0.5 * hj(t[0], t[1])) * (t[4] || 1), cr = CR[t[2]] * sc, h = hit(t[0], t[1], cr); if (!h) { keep.push(t); continue; }
    const q = h[1]; if (q[3] !== 0 || t[3] === 3 || h[2] < 0.3) { railDrop++; continue; }
    const k = (q[2] + 0.9) / h[2], nx = q[0] + (t[0] - q[0]) * k, nz = q[1] + (t[1] - q[1]) * k; if (hit(nx, nz, cr)) { railDrop++; continue; } t[0] = nx; t[1] = nz; roadMove++; keep.push(t); }
  TREES.length = 0; TREES.push(...keep); Object.assign(window.__treeClear, { railDrop, roadMove, kept: keep.length });
  /* Audit sensus vegetasi & indeks keragaman Shannon (16 spesies) untuk verifikasi anti-gundul & anti-monokultur Jaksel */
  {
    const jsSp = new Array(16).fill(0);
    let nJakpus = 0, nJaksel = 0;
    for (const t of TREES) {
      if (t[1] >= 2400) { nJaksel++; if (t[2] >= 0 && t[2] < 16) jsSp[t[2]]++; }
      else nJakpus++;
    }
    let shannon = 0;
    if (nJaksel > 0) for (const c of jsSp) if (c > 0) { const p = c / nJaksel; shannon -= p * Math.log(p); }
    window.__jakselTreesAudit = {
      jakpus: nJakpus, jaksel: nJaksel,
      speciesActive: jsSp.filter(c => c > 0).length,
      shannon: Number(shannon.toFixed(3)),
      bySpecies: jsSp,
    };
  }
  /* KORIDOR POHON PENEDUH RIMBUN BANTARAN KALI CIDENG & PALEM RAJA RSUD TARAKAN (1:1 foto Street View Alex!):
     Pohon beringin/angsana/trembesi besar dengan variasi spesies, ukuran, & jitter organik di sepanjang kedua tepi Kali Cideng (bukan gundul atau kaku robotik!) */
  const CIDENG_T = new Set(['w497048633', 'w1486180134', 'w1486180133', 'w492269170', 'w497608690']);
  const spPool = [0, 1, 6, 7, 1, 0];
  for (const wr of REC.w) {
    if (!CIDENG_T.has(wr.id)) continue;
    const pl = new PL(pts2(wr.p)), hw = (wr.w || 7.5) * 0.5;
    for (const sd of [-1, 1]) {
      for (let s = 7; s < pl.L - 7; s += 8.8 + hj(s, sd * 13) * 4.4) {
        const [x, z, tx, tz] = pl.at(s);
        const lat = hw + 1.55 + hj(x * 0.7, z * 0.7) * 1.15;
        const px = x + tz * sd * lat + tx * (hj(z, x) - 0.5) * 1.8;
        const pz = z - tx * sd * lat + tz * (hj(x, z) - 0.5) * 1.8;
        if (hit(px, pz, 2.8)) continue;
        const sp = spPool[Math.floor(hj(px * 1.1, pz * 1.1) * spPool.length)];
        const sc = 0.84 + hj(pz * 1.3, px * 0.9) * 0.44;
        TREES.push([px, pz, sp, 0, sc]);
      }
    }
  }
  /* Deretan Palem Raja tinggi di halaman depan RSUD Tarakan (persis foto Street View di belakang jembatan kuning!) */
  for (const [px, pz] of [[-1862, -1356], [-1856, -1351], [-1852, -1344], [-1850, -1336], [-1854, -1329], [-1860, -1324]]) {
    if (!hit(px, pz, 1.5)) TREES.push([px, pz, 2, 0, 1.08]);
  }
  /* HUTAN KOTA & TERRAIN HIJAU PINGGIRAN TOMANG RAYA – SIMPANG SUSUN TOMANG – TAMAN RAWA KEPA – TAMAN CATTLEYA:
     Taman Rawa Kepa (w28931539) diisi kanopi pohon peneduh tropis matang rapat di strip hijau utara & selatan
     mengapit Jl. Tomang Raya (1:1 foto satelit & Street View Apr 2025!), 100% bebas badan jalan, dek jembatan layang,
     Polsubsektor Jati Pulo (w156915162), Rumah Pompa (w518301889), EZ Padel, SPBU 31.114.05, & area parkir kolong! */
  const TOMANG_GREEN_IDS = new Set(['w28931539', 'w156917687', 'w734377315', 'w734371082', 'w35275861', 'w507215223', 'w734371083', 'w734371085', 'w28926393', 'w494047097']);
  for (const ar of REC.a) {
    if (!TOMANG_GREEN_IDS.has(ar.id)) continue;
    const rg = orient(ar.r.map(pts2))[0];
    if (ar.id === 'w28931539') {
      compactTrees(t => inRing(t[0], t[1], rg));
      const blockedRk = (x, z) => (
        Math.hypot(x + 2608.7, z + 966.4) < 18.5 ||  // EZ Padel Tomang
        Math.hypot(x + 2685.1, z + 1039.3) < 20.0 || // SPBU Pertamina 31.114.05
        Math.hypot(x + 2512.1, z + 1038.5) < 10.5 || // Polsubsektor Jati Pulo (w156915162)
        Math.hypot(x + 2461.3, z + 1104.0) < 12.5 || // Rumah Pompa Flyover Tomang (w518301889)
        (x > -2518 && x < -2498 && z > -1093 && z < -1077) || // Parkir kolong utara kompak (step_95_shot_3)
        (window.__elevDeckAt && window.__elevDeckAt(x, z, 3.8))
      );
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of rg) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      /* Strip hutan kota Taman Rawa Kepa: grid organik rapat 9.5 m dengan mix Trembesi (1), Angsana (0), Mahoni (7),
         Ketapang Kencana (11), & Tabebuya (4/13) sehingga membentuk kanopi hijau tebal di kedua sisi ramp Jl. Tomang Raya! */
      const rkSpPool = [0, 1, 7, 11, 0, 1, 8, 4, 7, 11, 13, 0];
      for (let gx = x0 + 3.5; gx < x1 - 3.5; gx += 9.5) {
        for (let gz = z0 + 3.5; gz < z1 - 3.5; gz += 9.5) {
          const px = gx + (hj(gx * 0.41, gz * 0.67) - 0.5) * 4.8;
          const pz = gz + (hj(gz * 0.59, gx * 0.31) - 0.5) * 4.8;
          if (!inRing(px, pz, rg) || hit(px, pz, 2.35) || blockedRk(px, pz)) continue;
          const rH = hj(px * 1.13, pz * 0.87);
          const sp = rkSpPool[Math.floor(rH * rkSpPool.length) % rkSpPool.length];
          const sc = (sp === 1 ? 0.84 : 0.90) + hj(pz * 0.7, px * 0.9) * 0.32;
          TREES.push([px, pz, sp, 0, sc, 1]);
        }
      }
      continue;
    }
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of rg) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const stepT = 14.5;
    for (let gx = x0 + 4; gx < x1 - 4; gx += stepT) {
      for (let gz = z0 + 4; gz < z1 - 4; gz += stepT) {
        const px = gx + (hj(gx * 0.37, gz * 0.71) - 0.5) * stepT * 0.75;
        const pz = gz + (hj(gz * 0.53, gx * 0.29) - 0.5) * stepT * 0.75;
        if (!inRing(px, pz, rg) || hit(px, pz, 5.5)) continue;
        const rH = hj(px * 1.13, pz * 0.87);
        /* 38% Pohon Raksasa Baru SPEC[10] (Trembesi/Beringin Agung), sisanya Beringin (6), Trembesi (1), Angsana (0), Mahoni (7) */
        const sp = rH < 0.38 ? 10 : rH < 0.58 ? 6 : rH < 0.76 ? 1 : rH < 0.90 ? 0 : 7;
        const sc = sp === 10 ? (0.95 + hj(pz, px) * 0.38) : (0.88 + hj(px, pz) * 0.42);
        TREES.push([px, pz, sp, 0, sc]);
      }
    }
  }
  /* PEPOHONAN RINDANG SEKITARAN SIMPANG HARMONI & BANTARAN KANAL CILIWUNG (persis foto aerial harmoni_top.jpg!):
     Barisan pohon peneduh besar di kedua tepi Kanal Ciliwung (utara & selatan Jembatan Harmoni) + sudut plaza Harmoni & Menara BTN! */
  const HARMONI_WIDS = new Set(['w499233144', 'w1243620241', 'w458897486']);
  for (const wr of REC.w) {
    if (!HARMONI_WIDS.has(wr.id)) continue;
    const pl = new PL(pts2(wr.p)), hw = (wr.w || 12) * 0.5;
    for (const sd of [-1, 1]) {
      for (let s = 8; s < pl.L - 8; s += 10.5 + hj(s, sd * 19) * 4.5) {
        const [x, z, tx, tz] = pl.at(s);
        if (x > -520 || z < -1965) continue; // fokus koridor Harmoni – Gajah Mada – Juanda
        const px = x + tz * sd * (hw + 1.85), pz = z - tx * sd * (hw + 1.85);
        if (hit(px, pz, 2.8)) continue;
        const rH = hj(px * 1.1, pz * 1.3);
        const sp = rH < 0.25 ? 10 : rH < 0.55 ? 0 : rH < 0.80 ? 6 : 7;
        TREES.push([px, pz, sp, 0, 0.85 + hj(pz, px) * 0.35]);
      }
    }
  }
  /* Pohon peneduh & Palem di sudut plaza Simpang Harmoni (sekitar Pos Polisi Harmoni, Wisma Sarinah, & trotoar BTN) */
  for (const [px, pz, sp, sc] of [
    [-778, -1768, 10, 0.92], [-774, -1786, 0, 0.95], [-786, -1778, 6, 0.90],
    [-762, -1722, 0, 0.96], [-746, -1716, 7, 0.95], [-724, -1742, 0, 0.92],
    [-702, -1760, 10, 0.88], [-694, -1774, 0, 0.95], [-795, -1812, 2, 1.05],
    [-804, -1800, 2, 1.05], [-812, -1788, 0, 0.95], [-722, -1824, 6, 0.90],
  ]) {
    if (!hit(px, pz, 2.4)) TREES.push([px, pz, sp, 0, sc]);
  }
  /* 5 pohon peneduh tropis organik di taman sudut NE Simpang Susun Tomang (100% tajuk & angin asli JakSim!) */
  for (const [px, pz, sp, sc] of [
    [-3456, -523, 0, 1.15], [-3446, -518, 6, 1.08], [-3439, -516, 7, 1.02],
    [-3448, -527, 0, 1.22], [-3437, -524, 10, 1.05],
  ]) {
    if (!hit(px, pz, 1.8)) TREES.push([px, pz, sp, 0, sc]);
  }
  /* KORIDOR POHON RIPARIAN BANTARAN BANJIR KANAL BARAT & KALI DURI (KOTAK ORANYE PANJANG FOTO 2 + SATELIT FOTO 3 & 4!):
     Menanam deretan rapat pohon peneduh tropis matang (Angsana, Trembesi, Mahoni, Ketapang Kencana, Beringin, Tabebuya, Palem)
     di KEDUA tanggul bantaran kering Banjir Kanal Barat (Jl. Tomang Banjir Kanal barat & Jl. Bakti / Jl. Tanjung Selor timur)
     utara maupun selatan Jembatan Jl. Tomang Raya, 100% bebas air, rel KRL, jalan raya, dek jembatan, & terverifikasi tree-clearance! */
  {
    const BKB_WIDS = new Set([
      'w493606860', 'w493606859', 'w494047083', // Kanal Banjir Barat utama (Selatan -> Jembatan Tomang -> Utara)
      'w493599490', 'w493607875', 'w493607874', 'w496040946', // Cabang Kali Duri / Jl. Tanjung Selor
    ]);
    const inAnyWaterPoly = (px, pz) => {
      for (let i = 0; i < WATERP.length; i++) {
        const rg = WATERP[i][0];
        if (rg && inRing(px, pz, rg)) return true;
      }
      return false;
    };
    const bkbSpPool = [0, 1, 7, 11, 6, 0, 1, 13, 3, 7, 4, 11];
    for (const wr of REC.w) {
      if (!BKB_WIDS.has(wr.id)) continue;
      const plB = new PL(pts2(wr.p));
      const hwB = (wr.w || 18) * 0.5;
      for (const sd of [-1, 1]) {
        for (let s = 6; s < plB.L - 6; s += 8.6 + hj(s * 0.73, sd * 23) * 3.8) {
          const [wx, wz, tx, tz] = plB.at(s);
          if (wz < -1900 || wz > -480) continue;
          /* Coba 3 jarak tanggul (baris sempit dekat turap Jl. Inspeksi + baris tengah + baris luar bantaran) agar KEDUA tepi barat & timur rimbun tanpa nabrak jalan/rel! */
          const latBase = hwB + 1.65 + hj(wx * 0.53, wz * 0.41) * 1.15;
          const candidates = [latBase, latBase + 3.2, latBase + 6.8, latBase + 10.5];
          let placed = 0;
          for (let ci = 0; ci < candidates.length && placed < 2; ci++) {
            const lat = candidates[ci];
            const px = wx + tz * sd * lat + tx * (hj(wz + ci * 7, wx) - 0.5) * 1.9;
            const pz = wz - tx * sd * lat + tz * (hj(wx + ci * 11, wz) - 0.5) * 1.9;
            if (px < SX0 + 6 || px > SX1 - 6 || pz < SZ0 + 6 || pz > SZ1 - 6) continue;
            if (inAnyWaterPoly(px, pz) || hit(px, pz, ci === 0 ? 1.55 : 2.15)) continue;
            if (window.__elevDeckAt && window.__elevDeckAt(px, pz, 4.0)) continue;
            if (Math.hypot(px + 2461.3, pz + 1104.0) < 11.5) continue; // bebas Rumah Pompa Flyover Tomang
            const rH = hj(px * 1.17 + ci * 3.1, pz * 0.89);
            const sp = ci === 0
              ? (rH < 0.25 ? 11 : rH < 0.48 ? 7 : rH < 0.68 ? 0 : rH < 0.84 ? 3 : 4)
              : bkbSpPool[Math.floor(rH * bkbSpPool.length) % bkbSpPool.length];
            const sc = (sp === 6 || sp === 1 ? 0.82 : 0.88) + hj(pz * 1.1, px * 0.7) * 0.34;
            TREES.push([px, pz, sp, 0, sc, 1]);
            placed++;
          }
        }
      }
    }
  }
  /* Bantaran Banjir Kanal Barat sebelah rel kereta (sejajar lurus rel KRL ang=0.965 rad, 100% di tanah kering antara bedeng & turap kanal, bebas kolong Jembatan Tomang >= 15m!):
     Barisan rapi 4 pohon kelapa (SPEC[3]) + 6 rumpun pisang (SPEC[9]) di tepi timur bantaran kali! */
  {
    const bx = -2368.7, bz = -1116.8, ux = Math.cos(0.965), uz = Math.sin(0.965), vx = -uz, vz = ux;
    const putB = (du, dv, sp, sc) => TREES.push([bx + ux * du + vx * dv, bz + uz * du + vz * dv, sp, 0, sc]);
    for (const [du, dv, sc] of [[-12, -3.8, 1.12], [-4, -4.4, 1.18], [4, -4.0, 1.14], [12, -4.6, 1.10]]) putB(du, dv, 3, sc);
    for (const [du, dv, sc] of [[-15, -7.2, 1.12], [-9, -7.6, 1.16], [-2, -7.4, 1.10], [3, -7.8, 1.15], [9, -7.4, 1.12], [15, -7.8, 1.08]]) putB(du, dv, 9, sc);
  }
  /* ==========================================================================
     KORIDOR BULEVAR HIJAU MALL TAMAN ANGGREK – HUBLIFE – CENTRAL PARK – SIMPANG GROGOL
     + SEMAK RENDAH TAMAN KOLONG TOL (flag t[5] = 1: terlindung dari drop setback 13 m menara!)
     ========================================================================== */
  {
    const plantProtected = (px, pz, sp, sc, roadPad = 1.6, allowUnderDeck = false) => {
      if (px < SX0 + 6 || px > SX1 - 6 || pz < SZ0 + 6 || pz > SZ1 - 6) return false;
      if (hit(px, pz, roadPad)) return false;
      if (!allowUnderDeck && window.__elevDeckAt && window.__elevDeckAt(px, pz, 4.2)) return false;
      TREES.push([px, pz, sp, 0, sc, 1]);
      return true;
    };
    /* 1) Bulevar 335 m Fasad Timur Lengkung Mall Taman Anggrek (w156924651 ring[48..70]): Palem Raja, Ketapang Kencana, Tabebuya, & Semak Tropis! */
    const bMta = REC.b.find(b => b.id === 'w156924651');
    if (bMta && bMta.r && bMta.r[0]) {
      const mRing = orient([pts2(bMta.r[0])])[0];
      const ePts = mRing.slice(48, Math.min(71, mRing.length));
      const cPts = [ePts[0]];
      for (let i = 0; i < ePts.length - 1; i++) {
        const a = ePts[i], b = ePts[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nSub = Math.max(1, Math.ceil(d / 7.5));
        for (let k = 1; k <= nSub; k++) cPts.push([a[0] + (b[0] - a[0]) * (k / nSub), a[1] + (b[1] - a[1]) * (k / nSub)]);
      }
      for (let i = 1; i < cPts.length - 1; i++) {
        const p = cPts[i], p0 = cPts[i - 1], p1 = cPts[i + 1];
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1;
        const nx = dz / l, nz = -dx / l; // normal timur (+X menuju Jl. S. Parman)
        /* Bebaskan celah kanopi Porte-Cochère drop-off utama (z = -558..-524) */
        if (p[1] > -558 && p[1] < -524) continue;
        const off1 = 5.4 + (i % 2) * 1.4;
        const sp1 = i % 3 === 0 ? 3 : i % 3 === 1 ? 11 : (i % 6 === 2 ? 13 : 4);
        plantProtected(p[0] + nx * off1, p[1] + nz * off1, sp1, 0.88 + hj(p[0], p[1]) * 0.24, 1.45);
        if (i % 2 === 0) {
          plantProtected(p[0] + nx * 9.8, p[1] + nz * 9.8, i % 4 === 0 ? 15 : 3, 0.82 + hj(p[1], p[0]) * 0.22, 1.45);
        }
      }
    }
    /* 2) Taman Saku Selatan-Timur MTA <-> Hublife <-> Westmark & Jalur Pejalan Kaki MTA <-> Central Park / APL Tower! */
    const MTA_SURROUND_GROVES = [
      /* Koridor selatan MTA menuju Hublife & Jl. S. Parman */
      [-3826, -448, 3, 1.04], [-3838, -438, 11, 0.96], [-3852, -430, 13, 0.92], [-3866, -424, 3, 1.02],
      [-3882, -418, 11, 0.94], [-3898, -414, 15, 0.95], [-3914, -412, 4, 0.90], [-3846, -412, 15, 0.92],
      [-3832, -418, 11, 0.92], [-3818, -432, 13, 0.90], [-3794, -418, 3, 1.00], [-3784, -402, 11, 0.95],
      [-3774, -386, 13, 0.92], [-3788, -372, 15, 0.94], [-3806, -382, 3, 0.98], [-3842, -376, 11, 0.90],
      [-3848, -356, 3, 0.96], [-3850, -334, 13, 0.88], [-3848, -310, 11, 0.92], [-3846, -286, 3, 0.98],
      /* Koridor penghubung utara MTA <-> Central Park Mall & APL Tower */
      [-3828, -746, 3, 1.02], [-3846, -748, 11, 0.95], [-3864, -752, 13, 0.90], [-3882, -750, 3, 1.00],
      [-3902, -748, 11, 0.96], [-3920, -746, 15, 0.92], [-3938, -744, 4, 0.90], [-3956, -740, 11, 0.94],
      [-3812, -736, 11, 0.94], [-3794, -722, 3, 1.02], [-3780, -708, 13, 0.92],
      /* Setback sisi barat MTA (Jl. Tanjung Duren Timur) & sisi utara Hublife */
      [-4024, -500, 11, 0.92], [-4022, -482, 3, 1.00], [-4012, -464, 13, 0.88], [-3996, -448, 11, 0.94],
      [-3980, -434, 3, 0.98], [-3964, -424, 15, 0.92], [-4026, -522, 15, 0.90], [-4028, -542, 11, 0.92],
      /* Sudut terbuka Simpang Grogol / UNTAR / Trisakti / Halte Grogol Reformasi (100% di luar dek tol layang!) */
      [-4290, -1782, 11, 0.96], [-4284, -1802, 3, 1.04], [-4296, -1816, 13, 0.92], [-4282, -1834, 11, 0.95],
      [-4274, -1856, 0, 0.94], [-4292, -1762, 3, 1.02], [-4416, -1832, 11, 0.92], [-4422, -1798, 13, 0.90],
      [-4412, -1778, 3, 0.98], [-4330, -1762, 11, 0.90], [-4308, -1754, 15, 0.94],
    ];
    for (const [px, pz, sp, sc] of MTA_SURROUND_GROVES) {
      plantProtected(px, pz, sp, sc, 1.4);
    }
    /* 3) Semak peneduh rendah (SPEC[15], tinggi <= 2.4 m!) di Taman Kolong Tol agar 100% aman di bawah soffit girder 5.8–10.2 m! */
    for (const [kx, kz] of (ctx.KOLONG_GREEN_SPOTS || [])) {
      plantProtected(kx + 2.2, kz + 1.4, 15, 0.68, 1.6, true);
      plantProtected(kx - 2.2, kz - 1.4, 15, 0.64, 1.6, true);
    }
    /* 4) BANTARAN HIJAU KALI GROGOL (w28931504 & w29308293) + RTH TAMAN ANGGREK TIMUR + BAJI GT TOMANG + KAMPUS TRISAKTI/SIMPANG GROGOL!
          Filter ketat (+3.5m margin tajuk!) bebas tapak kompleks Orange Box #1 (w500590663, w521160138, w521160139, w521160140) & parkiran! */
    const inBox1Bldg = (x, z) => (
      (x > -3760 && x < -3689 && z > -619 && z < -493) || // w500590663 + west parking apron + full canopy margin
      (x > -3694 && x < -3639 && z > -565 && z < -474) || // w521160138 + east driveway + full canopy margin
      (x > -3765 && x < -3725 && z > -533 && z < -467) || // w521160139 + full canopy margin
      (x > -3780 && x < -3747 && z > -510 && z < -456)    // w521160140 + full canopy margin
    );
    for (const wr of REC.w) {
      if (wr.id !== 'w28931504' && wr.id !== 'w29308293') continue;
      const plW = new PL(pts2(wr.p)), hwW = (wr.w || 18) * 0.5;
      for (const sd of [-1, 1]) {
        for (let s = 10; s < plW.L - 10; s += 11.5 + hj(s, sd * 17) * 4.5) {
          const [wx, wz, tx, tz] = plW.at(s);
          if (wz < -1940 || wz > -120) continue;
          const lat = hwW + 2.4 + hj(wx * 0.5, wz * 0.5) * 1.8;
          const px = wx + tz * sd * lat, pz = wz - tx * sd * lat;
          if (inBox1Bldg(px, pz)) continue;
          const q = hj(px * 1.1, pz * 0.9);
          const sp = q < 0.24 ? 11 : q < 0.44 ? 1 : q < 0.62 ? 3 : q < 0.78 ? 13 : q < 0.90 ? 6 : 15;
          plantProtected(px, pz, sp, 0.84 + hj(pz, px) * 0.34, 1.7);
        }
      }
    }
    /* Sabuk hijau tepian Jl. Tanjung Duren Timur II & ruang terbuka utara/selatan Orange Box #1 (100% BEBAS atap gedung!) */
    for (let gx = -3794; gx <= -3700; gx += 13) {
      for (let gz = -682; gz <= -428; gz += 13) {
        const px = gx + (hj(gx * 0.7, gz * 0.5) - 0.5) * 7.5;
        const pz = gz + (hj(gz * 0.6, gx * 0.8) - 0.5) * 7.5;
        if (inBox1Bldg(px, pz)) continue;
        /* Hanya tanam di ruang terbuka bebas gedung antara Jl. Tanjung Duren Timur II dan Kali Grogol */
        if (px > -3698 || px < -3798) continue;
        const q = hj(px * 1.3, pz * 0.7);
        if (q > 0.78) continue;
        const sp = q < 0.20 ? 11 : q < 0.36 ? 1 : q < 0.50 ? 13 : q < 0.62 ? 3 : q < 0.71 ? 4 : 15;
        plantProtected(px, pz, sp, 0.82 + hj(px, pz) * 0.36, 1.8);
      }
    }
    /* Baji RTH hijau antara Kali Grogol & GT Tomang (-3846..-3782, z:-256..-180) */
    for (const [px, pz, sp, sc] of [
      [-3838, -234, 11, 0.96], [-3826, -244, 1, 0.92], [-3812, -248, 13, 0.94], [-3800, -238, 3, 1.02],
      [-3836, -214, 15, 0.92], [-3822, -206, 11, 0.96], [-3808, -196, 4, 0.90], [-3796, -214, 11, 0.94],
      [-3828, -190, 3, 1.00], [-3816, -226, 6, 0.90],
    ]) {
      plantProtected(px, pz, sp, sc, 1.8);
    }
    /* Halaman depan Kampus Trisakti & setback timur Simpang Grogol (-4288..-4190, z:-1795..-1680) + segitiga GT Tanjung Duren (-4135..-4065, z:-1245..-1140) */
    for (const [px, pz, sp, sc] of [
      [-4274, -1764, 11, 0.96], [-4262, -1754, 3, 1.04], [-4248, -1748, 13, 0.94], [-4232, -1742, 11, 0.98],
      [-4218, -1736, 0, 0.96], [-4266, -1728, 1, 0.94], [-4250, -1720, 3, 1.02], [-4234, -1712, 11, 0.94],
      [-4220, -1704, 13, 0.92], [-4258, -1700, 15, 0.96], [-4242, -1692, 0, 0.95], [-4278, -1738, 13, 0.92],
      [-4268, -1782, 3, 1.00], [-4252, -1774, 11, 0.94], [-4236, -1768, 4, 0.90],
      /* Segitiga hijau samping GT Tanjung Duren */
      [-4128, -1222, 11, 0.95], [-4118, -1208, 3, 1.02], [-4108, -1196, 13, 0.92], [-4124, -1172, 11, 0.94],
      [-4114, -1156, 0, 0.94], [-4132, -1148, 15, 0.92], [-4098, -1218, 1, 0.92],
    ]) {
      plantProtected(px, pz, sp, sc, 1.7);
    }
    /* Pohon kurasi khusus landmark Stage 0 (Stage 1 landmarks flush via ctx.flushStage1Trees!) */
    const _stage0Extra = ctx.state.EXTRA_TREES || [];
    for (const item of _stage0Extra) {
      const [px, pz, sp, sc, rPad = 1.35, protMode = 1, yBase = 0.08] = item;
      if (px < SX0 + 6 || px > SX1 - 6 || pz < SZ0 + 6 || pz > SZ1 - 6) continue;
      if (yBase > 1.0) {
        TREES.push([px, pz, sp, 0, sc, 3, yBase]);
        continue;
      }
      if (rPad > 0 && hit(px, pz, rPad)) continue;
      if (window.__elevDeckAt && window.__elevDeckAt(px, pz, 4.2)) continue;
      TREES.push([px, pz, sp, 0, sc, protMode, 0.08]);
    }
    ctx.state._extraTreesConsumed = _stage0Extra.length;
  }
  /* [FINAL GLOBAL CLEARANCE: POHON vs SELURUH GEDUNG & BUILDING:PART — pakai ulang BH_ALL + stamp dedup tanpa Set allocation!] */
  {
    let _wbTick = 0;
    const minBldSignedDist = (x, z, searchR) => {
      const R2 = searchR + 1.5, stamp = ++_wbTick;
      let best = null;
      const gx0 = Math.floor((x - R2) / BH_G), gx1 = Math.floor((x + R2) / BH_G);
      const gz0 = Math.floor((z - R2) / BH_G), gz1 = Math.floor((z + R2) / BH_G);
      for (let a = gx0; a <= gx1; a++) {
        for (let b = gz0; b <= gz1; b++) {
          const arr = BH_ALL.get(_k2(a, b)); if (!arr) continue;
          for (let ei = 0; ei < arr.length; ei++) {
            const e = arr[ei];
            if (e._s === stamp || e.mon || e.h < 2.2) continue;
            e._s = stamp;
            if (x < e.x0 - R2 || x > e.x1 + R2 || z < e.z0 - R2 || z > e.z1 + R2) continue;
            const { sd, cp, en } = signedDistToPolygonWithHoles(x, z, e.ring, e.holes, inRing);
            if (!best || sd < best.sd) {
              best = { sd, cp, en, h: e.h };
            }
          }
        }
      }
      return best;
    };
    const worstBld = (x, z, cr, effCr = cr * 1.16) => {
      const hardMin = effCr + WALL_CLEARANCE_M;
      const R2 = Math.max(hardMin, cr * 1.25 + 2.8) + 1.5, stamp = ++_wbTick;
      let worst = null;
      const gx0 = Math.floor((x - R2) / BH_G), gx1 = Math.floor((x + R2) / BH_G);
      const gz0 = Math.floor((z - R2) / BH_G), gz1 = Math.floor((z + R2) / BH_G);
      for (let a = gx0; a <= gx1; a++) {
        for (let b = gz0; b <= gz1; b++) {
          const arr = BH_ALL.get(_k2(a, b)); if (!arr) continue;
          for (let ei = 0; ei < arr.length; ei++) {
            const e = arr[ei];
            if (e._s === stamp || e.mon || e.h < 2.2) continue;
            e._s = stamp;
            if (x < e.x0 - R2 || x > e.x1 + R2 || z < e.z0 - R2 || z > e.z1 + R2) continue;
            const req = Math.max(
              hardMin,
              e.h >= 30 ? (cr * 1.25 + 2.8) : e.h >= 12 ? (cr * 1.15 + 2.0) : hardMin
            );
            const { sd, cp, en } = signedDistToPolygonWithHoles(x, z, e.ring, e.holes, inRing);
            const def = req - sd;
            if (def > 0 && (!worst || def > worst.def)) {
              worst = { def, sd, req, cp, en, h: e.h };
            }
          }
        }
      }
      return worst;
    };
    _worstBld = worstBld;
    _minBldSignedDist = minBldSignedDist;
    /* Zona bebas total Gerbang Tol Tomang (apron beton/aspal melebar + sayap operasional NW): nol pohon & nol tiang PJU tumbuh di tengah plaza tol! */
    const inGtTomang = (x, z, pad = 0) => {
      const dx = x - (-3755.75), dz = z - (-228.0);
      const u = dx * 0.8 + dz * 0.6, v = -dx * 0.6 + dz * 0.8;
      if (v < -25 - pad || v > 34 + pad) return false;
      let uMin = (v >= -8.5 && v <= 4.5) ? -21.8 : -14.8;
      let uMax = 10.6;
      if (v > 19.5) { const t = Math.min(1, (v - 19.5) / 14.5); uMin = -14.8 + t * 9.8; uMax = 10.6 - t * 6.0; }
      else if (v < -7.5) { const t = Math.min(1, (-7.5 - v) / 17.5); uMin = -14.8 + t * 10.2; uMax = 10.6 - t * 5.4; }
      return u >= uMin - pad && u <= uMax + pad;
    };
    /* Zona bebas total The Sultan Hotel & Residence (canopy-radius aware — runs in FINAL clean pass AND blocks finalPush from shoving trees back into pools, driveways, or the 7 OSM tennis courts!) */
    const inSultanClear = (x, z, pad = 0) => {
      if (x < -2115 - pad || x > -1890 + pad || z < 3785 - pad || z > 4125 + pad) return false;
      const boxHit = (x0, x1, z0, z1) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
      /* Residence Pool Terrace, Joglo Gazebo & West Arrival Driveway Roundabout */
      if (boxHit(-2078, -2018, 3960, 4026)) return true;
      /* Hotel Main Lagoon Swimming Pool & Sun Deck */
      if (boxHit(-1995, -1961, 3865, 3891)) return true;
      /* Lagoon Koi Pond */
      if (boxHit(-2051, -2021, 3870, 3894)) return true;
      /* Lagoon Tower West Arrival Driveway Ramp & Forecourt Courtyard */
      if (boxHit(-2096, -2044, 3818, 3836)) return true;
      /* All 7 Exact OSM Tennis Court Polygons (w458621999..w458622004 & w656485959) */
      if (boxHit(-2016, -2000, 3956, 3987)) return true;
      if (boxHit(-2021, -1986, 4002, 4038)) return true;
      if (boxHit(-1987, -1966, 3963, 3995)) return true;
      if (boxHit(-1984, -1947, 3924, 3958)) return true;
      if (boxHit(-1940, -1897, 3948, 3983)) return true;
      if (boxHit(-1961, -1942, 3992, 4024)) return true;
      if (boxHit(-2094, -2038, 4070, 4112)) return true;
      return false;
    };
    /* Zona bebas & akurasi Simpang Semanggi + Portal MRT Sisingamangaraja (canopy-radius aware):
       - Nol tajuk pohon menembus dek ramp/flyover Simpang Susun Semanggi!
       - Nol pohon nyasar di plaza Balai Sarbini / Lippo Mall Nusantara, halaman Gedung Promoter,
         lapangan & courtyard dalam Ditreskrimsus Polda Metro Jaya, forecourt Wisma GKBI & Mangkuluhur,
         serta koridor Portal MRT Sisingamangaraja! */
    const inSemanggiOrMrtClear = (x, z, pad = 0) => {
      /* Koridor Portal & U-Trough MRT Sisingamangaraja */
      if (x > -3224.0 - pad && x < -3209.0 + pad && z > 5498.0 - pad && z < 5645.0 + pad) return true;
      if (x < -1930 - pad || x > -1260 + pad || z < 3680 - pad || z > 4480 + pad) return false;
      const boxHit = (x0, x1, z0, z1) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
      /* Plaza depan Balai Sarbini & gerbang Lippo Mall Nusantara / Nobu Bank */
      if (boxHit(-1518, -1454, 3954, 4096)) return true;
      /* Lapangan atletik & lintasan Stadion Polda Metro Jaya */
      if (Math.hypot(x + 1754.9, z - 4321.0) < 51.0 + pad) return true;
      /* Pelataran depan Gedung Promoter, Ditreskrimsus (air mancur 5 tingkat), & gerbang Candi Bentar Polda Metro Jaya */
      if (boxHit(-1774, -1706, 4178, 4226)) return true;
      if (boxHit(-1880, -1856, 4204, 4224)) return true;
      /* Halaman upacara dalam (inner courtyard hole) Mako/Ditreskrimsus Polda Metro Jaya (r9119538) */
      if (boxHit(-1752, -1615, 4345, 4445)) return true;
      /* Forecourt kedatangan Wisma GKBI & Mangkuluhur City / ARTOTEL */
      if (boxHit(-1652, -1578, 3699, 3768)) return true;
      if (boxHit(-1470, -1356, 4096, 4240)) return true;
      /* Cek keras dek layang Simpang Susun Semanggi: NOL pohon tinggi menembus aspal jembatan/kelopak! */
      if (x > -1910 && x < -1440 && z > 3730 && z < 4200) {
        const edSem = window.__elevDeckAt?.(x, z, pad * 0.85 + 1.2);
        if (edSem && edSem.deckY < 16.5) return true;
      }
      return false;
    };
    let finalDrop = 0, finalPush = 0, finalDownshift = 0;
    const clean = [];
    for (const t of TREES) {
      const [x, z, sp, src, shr, prot] = t;
      const inM = isMonasZone(x, z);
      const hAge = hj(x, z);
      const sc = computeTreeInstanceScale(src, hAge, shr, inM);
      const cr = CR[sp] * sc;
      const effCr = effectiveCrownRadius(sp, sc);
      if (inGtTomang(x, z, cr * 0.65 + 1.4)) { finalDrop++; continue; }
      if (prot !== 2 && inSultanClear(x, z, cr * 0.72 + 0.8)) { finalDrop++; continue; }
      if (prot !== 2 && inSemanggiOrMrtClear(x, z, cr * 0.62 + 0.6)) { finalDrop++; continue; }
      /* Replace any stray orange flamboyan (sp=14) across the entire Semanggi / Sultan / Polda / Mangkuluhur viewport with lush emerald tropical canopy! */
      if (t[2] === 14 && x > -2160 && x < -1220 && z > 3640 && z < 4520) {
        const alt = [10, 6, 11, 3];
        t[2] = alt[clean.length & 3];
      }
      if (prot !== 2 && ctx.state.SENAYAN_NO_TREE_FN && ctx.state.SENAYAN_NO_TREE_FN(x, z)) { finalDrop++; continue; }
      if (prot !== 2 && ctx.state.PODOMORO_NO_TREE_FN && ctx.state.PODOMORO_NO_TREE_FN(x, z)) { finalDrop++; continue; }
      if (prot !== 2 && ctx.state.TOMANG_NO_WILD_TREE_FN && ctx.state.TOMANG_NO_WILD_TREE_FN(x, z)) { finalDrop++; continue; }
      if (ctx.state.PEJAMBON_NO_TREE_FN && ctx.state.PEJAMBON_NO_TREE_FN(x, z)) { finalDrop++; continue; }
      /* Pre-bake SCBD exclusion gate: keeps stray OSM trees out of ASHTA, Pacific Place dome/tennis/pool, Discovery SCBD, SCBD Underpass trenches, Capital Res courtyard, Electronic City, H Club, Bengkel Space & Bundaran core */
      if (x >= -2460 && x <= -1735 && z >= 4425 && z <= 5150) {
        const dropScbd =
          (x > -2324 && x < -2220 && z > 4964 && z < 5138) || // ASHTA District 8 + Senopati plaza
          (x > -2022 && x < -1888 && z > 4430 && z < 4638) || // Pacific Place Mall, Dome, Tennis, Pool & Ritz wings
          (x > -2186 && x < -2068 && z > 4602 && z < 4652) || // Discovery SCBD tower & twin pool podium
          (x > -2185 && x < -2056 && z > 4656 && z < 4674) || // SCBD Underpass West Portal ramp & trench
          (x > -1856 && x < -1744 && z > 4655 && z < 4674) || // SCBD Underpass East Portal ramp & trench
          (x > -1840 && x < -1756 && z > 4580 && z < 4640) || // Capital Residence podium & checkerboard courtyard
          (x > -1842 && x < -1746 && z > 4684 && z < 4776) || // Electronic City SCBD
          (x > -1858 && x < -1782 && z > 4832 && z < 4908) || // The H Club SCBD
          (x > -2024 && x < -1902 && z > 4902 && z < 4976) || // Bengkel Space Lot 8
          (Math.hypot(x + 2334.6, z - 4753.9) < 9.2);         // Bundaran SCBD fountain core
        if (dropScbd) { finalDrop++; continue; }
      }
      if (x > -550 && x < -425 && z > 336 && z < 540) {
        const dropThamrin =
          (x > -548 && x < -512 && z > 338 && z < 363) || // McDonald's Thamrin Jaya outdoor umbrella patio & fairy-light terrace
          (x > -464 && x < -428 && z > 350 && z < 365) || // Starbucks Skyline SW corner outdoor seating terrace
          (x > -505 && x < -490 && z > 436 && z < 538);   // Halte TransJakarta M.H. Thamrin median deck
        if (dropThamrin) { finalDrop++; continue; }
      }
      if (x > -4310 && x < -3874 && z > -1842 && z < -1554) {
        const dropGrogolCampus =
          (x > -3938 && x < -3878 && z > -1828 && z < -1742) || // Aston Kartika / Kartika Towers 3-story podium, Idachi Fitness & rooftop pool deck
          (x > -4226 && x < -4194 && z > -1816 && z < -1780) || // Trisakti NW outdoor basketball court
          (x > -4242 && x < -4158 && z > -1836 && z < -1746) || // Monumen 12 Mei plaza & Gerbang Utama Trisakti walkway corridor
          (x > -4292 && x < -4226 && z > -1606 && z < -1556) || // UNTAR Gedung Utama drop-off & podium
          (x > -4188 && x < -4168 && z > -1614 && z < -1590);   // UNTAR M <-> P central double-deck skybridge clear span
        if (dropGrogolCampus) { finalDrop++; continue; }
      }
      if (x > -372 && x < 285 && z > -330 && z < -90) {
        const dropMerdekaCivic =
          (x > -328 && x < -266 && z > -315 && z < -286) || // Menara Danareksa NW/North arrival court, sweeping copper wave canopy & fountain
          (x > -367 && x < -306 && z > -272 && z < -250) || // BUMN Center Skybridge clear span over Jl. H. Agus Salim
          (prot !== 2 && x > -246 && x < -192 && z > -318 && z < -234) || // Kementerian BUMN RI circular fountain plaza, drop-off canopy & Garuda+BU/MN street monument (keeps curated prot=2 courtyard trees; note OSM trees have prot===undefined!)
          (x > -170 && x < -108 && z > -316 && z < -296) || // Telkom STO Gambir front parking apron
          (x >  -92 && x <  -54 && z > -314 && z < -295) || // Perpusnas RI heritage circular fountain & parking
          (x >  -18 && x <   36 && z > -318 && z < -298) || // Lemhannas RI front parking apron & flagpole plaza
          (x >  104 && x <  178 && z > -312 && z < -278) || // Balai Kota Pendopo Star Fountain, travertine plaza & parking
          (x >   90 && x <  152 && z > -124 && z <  -96) || // DPRD DKI Jakarta Kebon Sirih arrival parking apron
          (x >  196 && x <  270 && z > -324 && z < -305);   // Istana Wapres reflecting pool & motorcade parking
        if (dropMerdekaCivic) { finalDrop++; continue; }
      }
      if (t[5] === 3 || (Number.isFinite(t[6]) && t[6] > 1.0)) { clean.push(t); continue; }
      const curSp = t[2];
      const curEffCr = effectiveCrownRadius(curSp, sc);
      const curCr = CR[curSp] * sc;
      const w = worstBld(x, z, curCr, curEffCr);
      if (!w) { clean.push(t); continue; }
      /* Wild / inferred trees (`!prot`): try nudging outward into open yard/verge first */
      if (prot !== 1 && prot !== 2 && w.sd >= -1.0) {
        const nx = w.cp[0] + w.en[0] * (w.req + 0.7), nz = w.cp[1] + w.en[1] * (w.req + 0.7);
        const hAgeN = hj(nx, nz);
        const scN = computeTreeInstanceScale(src, hAgeN, shr, isMonasZone(nx, nz));
        const crN = CR[curSp] * scN;
        const effN = effectiveCrownRadius(curSp, scN);
        if (!worstBld(nx, nz, crN, effN) && !hit(nx, nz, crN) && !inSultanClear(nx, nz, crN * 0.72 + 0.8) && !inSemanggiOrMrtClear(nx, nz, crN * 0.62 + 0.6)) {
          t[0] = nx; t[1] = nz; finalPush++; clean.push(t); continue;
        }
      }
      /* Zero-Penetration Canopy Law: NEVER allow ANY tree (including prot=1/prot=2) to penetrate a building wall or roof!
         Downshift wide park species or clamp scale to exact wall clearance; drop if trunk < 1.30 m from wall. */
      const nb = minBldSignedDist(x, z, curEffCr + 1.5);
      const fit = resolveTreeBuildingClearance({
        sp: curSp,
        src,
        shr: t[4] || 1,
        hAge,
        inMonas: inM,
        signedDist: nb ? nb.sd : w.sd,
        seed: x * 0.73 + z * 1.19,
        allowSpeciesDownshift: !inM,
      });
      if (fit.action === 'drop') {
        finalDrop++;
      } else {
        t[2] = fit.sp;
        t[4] = fit.shr;
        if (fit.action !== 'keep') finalDownshift++;
        clean.push(t);
      }
    }
    TREES.length = 0; TREES.push(...clean);
    Object.assign(window.__treeClear, { finalDrop, finalPush, finalDownshift, kept: clean.length });
  }
}
/* ================================================================
   MEDAN ANGIN sadar-gedung. Grid 10 m di atas seluruh wilayah data.
   1) rintangan: footprint OSM tinggi >= 7 m = padat (H = tinggi). Tajuk pohon = hambatan berpori (redaman per sel).
   2) untuk 8 arah angin bebas: kecepatan awal seragam -> redaman tajuk -> proyeksi inkompresibel (Jacobi tekanan, dinding = Neumann,
      tepi peta terbuka) diulang 3x. Hasil: aliran membelok di sekitar gedung & dipercepat di celah/koridor.
   3) lee: telusur ke hulu sampai 300 m; gedung setinggi h di jarak d memberi teduh ~ h/d (lee sepanjang ±5-8h), kecepatan turun,
      turbulensi naik. 4) runtime: dua arah terdekat dicampur sesuai arah dasar saat ini -> tekstur half-float + array CPU.
   Ini model sederhana (2D, satu lapisan ketinggian), bukan CFD: urutan besaran benar, detail pusaran tidak.
   ================================================================ */
_vpM('treeClear', _vpt); _vpt = performance.now();
loaderSet('Medan angin…', 0.5); await tick0();
{ const _wt0 = performance.now(), CS = 16, GW = Math.ceil(SW / CS), GH = Math.ceil(SD / CS), N = GW * GH;
  const preW = ctx.PREBAKED?.wind;
  if (preW && preW.gw === GW && preW.gh === GH && preW.bytes?.byteLength === preW.nd * N * 4) {
    const ND = preW.nd;
    const texArr = new THREE.DataArrayTexture(preW.bytes, GW, GH, ND);
    texArr.format = THREE.RGBAFormat;
    texArr.type = THREE.UnsignedByteType;
    texArr.magFilter = THREE.LinearFilter;
    texArr.minFilter = THREE.LinearFilter;
    texArr.wrapS = texArr.wrapT = THREE.ClampToEdgeWrapping;
    texArr.generateMipmaps = false;
    texArr.needsUpdate = true;
    let last = 1e9;
    WF.blend = an => {
      if (Math.abs(an - last) < 0.015) return;
      last = an;
      const f = ((an / (Math.PI * 2)) % 1 + 1) % 1 * ND;
      const i0 = Math.floor(f) % ND, i1 = (i0 + 1) % ND, w = f - Math.floor(f);
      WF.i0 = i0; WF.i1 = i1; WF.mixW = w;
      U.uWindIdx0.value = i0; U.uWindIdx1.value = i1; U.uWindMix.value = w;
    };
    Object.assign(WF, { packed: preW.bytes, scale: preW.scale || 1.75, gw: GW, gh: GH, on: 1 });
    WF.blend(Math.atan2(U.uWind.value.y, U.uWind.value.x));
    U.uWindArr.value = texArr;
    U.uWindOn.value = 1;
    window.__wf = { GW, GH, prebaked: true, ms: Math.round(performance.now() - _wt0) };
  } else {
    /* Zero-stall fallback when prebaked wind-8dir.bin.gz is unavailable:
       shader windAt() falls back cleanly to uniform ambient uWind.xy without blocking main thread on Gauss-Seidel. */
    WF.blend = () => {};
    Object.assign(WF, { gw: GW, gh: GH, on: 0 });
    U.uWindOn.value = 0;
    window.__wf = { GW, GH, prebaked: false, uniformFallback: true, ms: Math.round(performance.now() - _wt0) };
  } }
_vpM('windField', _vpt); _vpt = performance.now();

// Hybrid static GPU-resident trees:
// - TREE_FAR_CITY: city-wide LOD2 grouped by species only (<= 32 draw calls total, used at overview & CITYSH)
// - TREE_TILES (1200 m): per-tile nearMeshes (sp x var) & farMeshes (sp) with tight AABB boundingSpheres for zoomed-in / perspective views
const NVAR = 3, TGROUPS = [], TREE_TILES = [], TREE_FAR_CITY = [], TREE_TILE_SZ = 650;
{
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), _pV = new THREE.Vector3(), _sV = new THREE.Vector3();
  const byTile = new Map();
  const bySpeciesFar = new Map();
  TREES.forEach(t => {
    if (!t || !Number.isFinite(t[0]) || !Number.isFinite(t[1])) return;
    const gx = Math.floor(t[0] / TREE_TILE_SZ), gz = Math.floor(t[1] / TREE_TILE_SZ);
    const tk = gx + ',' + gz;
    let tileMap = byTile.get(tk);
    if (!tileMap) {
      tileMap = { gx, gz, minX: t[0], maxX: t[0], minZ: t[1], maxZ: t[1], nearGroups: new Map(), farGroups: new Map(), count: 0 };
      byTile.set(tk, tileMap);
    } else {
      if (t[0] < tileMap.minX) tileMap.minX = t[0];
      if (t[0] > tileMap.maxX) tileMap.maxX = t[0];
      if (t[1] < tileMap.minZ) tileMap.minZ = t[1];
      if (t[1] > tileMap.maxZ) tileMap.maxZ = t[1];
    }
    tileMap.count++;
    const sp0 = Math.max(0, Math.min(SPEC.length - 1, t[2] | 0));
    const v = Math.floor(hj(t[0] * 1.3, t[1] * 0.7) * NVAR);
    const kNear = sp0 * NVAR + v;
    if (!tileMap.nearGroups.has(kNear)) tileMap.nearGroups.set(kNear, []);
    tileMap.nearGroups.get(kNear).push(t);
    if (!tileMap.farGroups.has(sp0)) tileMap.farGroups.set(sp0, []);
    tileMap.farGroups.get(sp0).push(t);
    if (!bySpeciesFar.has(sp0)) bySpeciesFar.set(sp0, []);
    bySpeciesFar.get(sp0).push(t);
  });

  const geoCache = new Map();
  const getTreeGeo = (S, sp, va, lod) => {
    const gk = sp + ':' + va + ':' + lod;
    let g = geoCache.get(gk);
    if (!g) { g = genTree(S, sp * 101 + va * 13 + 1, lod); geoCache.set(gk, g); }
    return g;
  };
  const _mTmp = new THREE.Matrix4(), _cTmp = new THREE.Color();
  const buildTreeBuffers = (arr) => {
    const n = arr.length;
    const matBuf = new Float32Array(n * 16);
    const colBuf = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const [x, z, , src, shr, , yRaw] = arr[i];
      const hTer = (Number.isFinite(yRaw) && yRaw > 1.0) ? 0 : (ctx.terrainH ? ctx.terrainH(x, z) : 0);
      const yBase = (Number.isFinite(yRaw) ? yRaw : 0.08) + hTer;
      const inM = isMonasZone(x, z);
      const hAge = hj(x, z), hAsp = hj(z, x);
      const sc = computeTreeInstanceScale(src, hAge, shr, inM);
      const scY = sc * (inM ? (0.88 + 0.25 * hAsp) : (0.80 + 0.42 * hAsp));
      E.set((hj(x + 1, z) - 0.5) * (inM ? 0.06 : 0.11), hj(x, z + 1) * 6.28, (hj(x + 2, z) - 0.5) * (inM ? 0.06 : 0.11));
      Q.setFromEuler(E);
      _mTmp.compose(_pV.set(x, yBase, z), Q, _sV.set(sc, scY, sc));
      matBuf.set(_mTmp.elements, i * 16);
      if (inM) {
        _cTmp.setRGB(0.86 + 0.26 * hj(x, z * 2), 0.9 + 0.2 * hj(x * 2, z), 0.84 + 0.2 * hj(z, x * 3));
      } else {
        const vh = hj(x * 0.83, z * 1.17), vl = 0.76 + 0.36 * hj(x * 1.9, z * 0.61);
        _cTmp.setRGB(vl * (0.84 + 0.28 * vh), vl * (0.94 + 0.18 * (1 - Math.abs(vh - 0.5))), vl * (0.72 + 0.24 * (1 - vh)));
      }
      colBuf[i * 3] = _cTmp.r;
      colBuf[i * 3 + 1] = _cTmp.g;
      colBuf[i * 3 + 2] = _cTmp.b;
    }
    return {
      count: n,
      matAttr: new THREE.InstancedBufferAttribute(matBuf, 16),
      colAttr: new THREE.InstancedBufferAttribute(colBuf, 3),
    };
  };
  const makeStaticTreeMesh = (geo, mat, dmat, bufs, bsSphere, frustumCulled, initVisible, srcArr = null) => {
    const im = new THREE.InstancedMesh(geo, mat, bufs.count);
    im.instanceMatrix = bufs.matAttr;
    im.instanceColor = bufs.colAttr;
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor.needsUpdate = true;
    if (bsSphere) im.boundingSphere = bsSphere.clone();
    im.frustumCulled = frustumCulled;
    im.customDepthMaterial = dmat;
    im.castShadow = true;
    im.receiveShadow = true;
    im.matrixAutoUpdate = false;
    im.updateMatrix();
    im.userData.isTreeLOD = true;
    if (srcArr) im.userData._treeArr = srcArr;
    im.visible = initVisible;
    im.layers.set(1);
    scene.add(im);
    return im;
  };

  let _tgt0 = performance.now();
  // 1) City-wide LOD2 meshes (<= 32 draw calls total for overview & CITYSH)
  for (const [sp, arr] of bySpeciesFar) {
    if (performance.now() - _tgt0 > 24) { await tick0(); _tgt0 = performance.now(); }
    const S = SPEC[sp], g = getTreeGeo(S, sp, 0, 2);
    const bufs = buildTreeBuffers(arr);
    const parts = [];
    for (const [geo, mat, dmat] of [[g.wood, TMAT.woodF, TMAT.dWF], [g.leaf, TMAT.leafF, TMAT.dLF]]) {
      if (!geo) continue;
      const im = makeStaticTreeMesh(geo, mat, dmat, bufs, null, false, true, arr);
      TREE_FAR_CITY.push(im);
      parts.push(im);
    }
    TGROUPS.push({ arr, lods: [[], [], parts], palm: !!S.palm });
  }

  // 2) Spatial 650 m tiles for nearMeshes (LOD0/1) & per-tile farMeshes (LOD2 in mixed perspective)
  for (const tileData of byTile.values()) {
    if (performance.now() - _tgt0 > 24) { await tick0(); _tgt0 = performance.now(); }
    const cx = (tileData.minX + tileData.maxX) * 0.5, cz = (tileData.minZ + tileData.maxZ) * 0.5;
    const rad = Math.hypot(tileData.maxX - tileData.minX, tileData.maxZ - tileData.minZ) * 0.5 + 24;
    const tightSphere = new THREE.Sphere(new THREE.Vector3(cx, 12, cz), rad);
    const tile = {
      cx, cz,
      nearMeshes: [],
      farMeshes: [],
      count: tileData.count,
      lastNear: null,
    };
    for (const [k, arr] of tileData.nearGroups) {
      const sp = Math.floor(k / NVAR), va = k % NVAR, S = SPEC[sp], nearL = S.palm ? 0 : 1;
      const g = getTreeGeo(S, sp, va, nearL);
      const bufs = buildTreeBuffers(arr);
      for (const [geo, mat, dmat] of [[g.wood, TMAT.wood, TMAT.dW], [g.leaf, TMAT.leaf, TMAT.dL]]) {
        if (!geo) continue;
        tile.nearMeshes.push(makeStaticTreeMesh(geo, mat, dmat, bufs, tightSphere, true, false, arr));
      }
    }
    for (const [sp, arr] of tileData.farGroups) {
      const S = SPEC[sp], g = getTreeGeo(S, sp, 0, 2);
      const bufs = buildTreeBuffers(arr);
      for (const [geo, mat, dmat] of [[g.wood, TMAT.woodF, TMAT.dWF], [g.leaf, TMAT.leafF, TMAT.dLF]]) {
        if (!geo) continue;
        tile.farMeshes.push(makeStaticTreeMesh(geo, mat, dmat, bufs, tightSphere, true, false, arr));
      }
    }
    TREE_TILES.push(tile);
  }

  /* [STAGE-1 TREE PIPELINE] Hydrate curated trees pushed by Stage-1 landmarks (Central Park/Tribeca/GSA/Mediterania/Plaza Senayan/Senayan City/SCBD)
     AND apply Stage-1 NO_TREE exclusion gates (PODOMORO_NO_TREE_FN, SENAYAN_NO_TREE_FN) onto Stage-0 instanced meshes! */
  ctx.flushStage1Trees = () => {
    const noFns = [ctx.state.SENAYAN_NO_TREE_FN, ctx.state.PODOMORO_NO_TREE_FN, ctx.state.TOMANG_NO_WILD_TREE_FN].filter(Boolean);
    let culled = 0;
    if (noFns.length) {
      const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
      const cullMesh = (im) => {
        const arr = im.userData?._treeArr;
        if (!arr || !arr.length) return;
        let dirty = false;
        for (let i = 0; i < arr.length; i++) {
          const t = arr[i];
          if (!t || t[5] === 2) continue;
          const x = t[0], z = t[1];
          for (let f = 0; f < noFns.length; f++) {
            if (noFns[f](x, z)) {
              im.setMatrixAt(i, zeroM);
              dirty = true;
              culled++;
              break;
            }
          }
        }
        if (dirty) im.instanceMatrix.needsUpdate = true;
      };
      for (let i = 0; i < TREE_FAR_CITY.length; i++) cullMesh(TREE_FAR_CITY[i]);
      for (let ti = 0; ti < TREE_TILES.length; ti++) {
        const tile = TREE_TILES[ti];
        for (let j = 0; j < tile.nearMeshes.length; j++) cullMesh(tile.nearMeshes[j]);
        for (let j = 0; j < tile.farMeshes.length; j++) cullMesh(tile.farMeshes[j]);
      }
    }
    const extraAll = ctx.state.EXTRA_TREES || [];
    const startIdx = ctx.state._extraTreesConsumed || 0;
    const fresh = [];
    for (let i = startIdx; i < extraAll.length; i++) {
      const item = extraAll[i];
      if (!item) continue;
      const [px, pz, sp, sc = 1.0, rPad = 1.1, protMode = 2, yBase = 0.08] = item;
      if (!Number.isFinite(px) || !Number.isFinite(pz)) continue;
      if (px < SX0 + 6 || px > SX1 - 6 || pz < SZ0 + 6 || pz > SZ1 - 6) continue;
      const sp0 = Math.max(0, Math.min(SPEC.length - 1, sp | 0));
      if (yBase > 1.0) {
        fresh.push([px, pz, sp0, 0, sc || 1.0, 3, yBase]);
        continue;
      }
      if (window.__elevDeckAt && window.__elevDeckAt(px, pz, 4.2)) continue;
      const inTaZone = (px >= -4180 && px <= -3450 && pz >= -760 && pz <= -120)
        || (px >= -340 && px <= 430 && pz >= -345 && pz <= 10);
      if (px > -4310 && px < -3874 && pz > -1842 && pz < -1554) {
        if (
          (px > -3938 && px < -3878 && pz > -1828 && pz < -1742) ||
          (px > -4226 && px < -4194 && pz > -1816 && pz < -1780) ||
          (px > -4242 && px < -4158 && pz > -1836 && pz < -1746) ||
          (px > -4292 && px < -4226 && pz > -1606 && pz < -1556) ||
          (px > -4188 && px < -4168 && pz > -1614 && pz < -1590)
        ) continue;
      }
      if (px > -372 && px < 285 && pz > -330 && pz < -90) {
        if (
          (px > -328 && px < -266 && pz > -315 && pz < -286) ||
          (px > -367 && px < -306 && pz > -272 && pz < -250) ||
          (px > -233 && px < -219 && pz > -304 && pz < -291) ||
          (px > -170 && px < -108 && pz > -316 && pz < -296) ||
          (px >  -92 && px <  -54 && pz > -314 && pz < -295) ||
          (px >  -18 && px <   36 && pz > -318 && pz < -298) ||
          (px >  104 && px <  178 && pz > -312 && pz < -278) ||
          (px >   90 && px <  152 && pz > -124 && pz <  -96) ||
          (px >  196 && px <  270 && pz > -324 && pz < -305)
        ) continue;
      }
      /* Global Road & Building Canopy Clearance Gate:
         1. Never place a ground tree inside any road carriageway (`rPad > 0`).
         2. Never allow ANY Stage-1 ground tree trunk or 3D leaf crown (`effCrownR + 0.42 m`)
            to penetrate or overlap any solid building wall, parapet, or roof! */
      if (rPad > 0 && _hitRoad && _hitRoad(px, pz, Math.max(0.85, rPad))) continue;
      let finalSp = sp0;
      let finalShr = sc || 1.0;
      if (_minBldSignedDist) {
        const inM = isMonasZone(px, pz);
        const hAge = hj(px, pz);
        const scGpu0 = computeTreeInstanceScale(0, hAge, finalShr, inM);
        const eff0 = effectiveCrownRadius(finalSp, scGpu0);
        const nb = _minBldSignedDist(px, pz, eff0 + 1.5);
        if (nb) {
          const fit = resolveTreeBuildingClearance({
            sp: finalSp,
            src: 0,
            shr: finalShr,
            hAge,
            inMonas: inM,
            signedDist: nb.sd,
            seed: px * 0.73 + pz * 1.19,
            allowSpeciesDownshift: !inM,
          });
          if (fit.action === 'drop') continue;
          finalSp = fit.sp;
          finalShr = fit.shr;
        }
      }
      fresh.push([px, pz, finalSp, 0, finalShr, protMode, 0.08]);
    }
    ctx.state._extraTreesConsumed = extraAll.length;
    if (fresh.length) {
      const s1ByTile = new Map();
      const s1BySpFar = new Map();
      for (let i = 0; i < fresh.length; i++) {
        const t = fresh[i];
        TREES.push(t);
        const gx = Math.floor(t[0] / TREE_TILE_SZ), gz = Math.floor(t[1] / TREE_TILE_SZ);
        const tk = gx + ',' + gz;
        let td = s1ByTile.get(tk);
        const ty = Number.isFinite(t[6]) ? t[6] : 0.08;
        if (!td) {
          td = { minX: t[0], maxX: t[0], minZ: t[1], maxZ: t[1], maxY: ty, nearGroups: new Map(), farGroups: new Map(), count: 0 };
          s1ByTile.set(tk, td);
        } else {
          if (t[0] < td.minX) td.minX = t[0];
          if (t[0] > td.maxX) td.maxX = t[0];
          if (t[1] < td.minZ) td.minZ = t[1];
          if (t[1] > td.maxZ) td.maxZ = t[1];
          if (ty > td.maxY) td.maxY = ty;
        }
        td.count++;
        const sp0 = t[2];
        const va = Math.floor(hj(t[0] * 1.3, t[1] * 0.7) * NVAR);
        const kNear = sp0 * NVAR + va;
        if (!td.nearGroups.has(kNear)) td.nearGroups.set(kNear, []);
        td.nearGroups.get(kNear).push(t);
        if (!td.farGroups.has(sp0)) td.farGroups.set(sp0, []);
        td.farGroups.get(sp0).push(t);
        if (!s1BySpFar.has(sp0)) s1BySpFar.set(sp0, []);
        s1BySpFar.get(sp0).push(t);
      }
      for (const [sp, arr] of s1BySpFar) {
        const S = SPEC[sp], g = getTreeGeo(S, sp, 0, 2);
        const bufs = buildTreeBuffers(arr);
        const parts = [];
        for (const [geo, mat, dmat] of [[g.wood, TMAT.woodF, TMAT.dWF], [g.leaf, TMAT.leafF, TMAT.dLF]]) {
          if (!geo) continue;
          const im = makeStaticTreeMesh(geo, mat, dmat, bufs, null, false, _lastAllFar === true, arr);
          TREE_FAR_CITY.push(im);
          parts.push(im);
        }
        TGROUPS.push({ arr, lods: [[], [], parts], palm: !!S.palm });
      }
      for (const td of s1ByTile.values()) {
        const cx = (td.minX + td.maxX) * 0.5, cz = (td.minZ + td.maxZ) * 0.5;
        const maxY = td.maxY || 12;
        const rad = Math.hypot(td.maxX - td.minX, td.maxZ - td.minZ) * 0.5 + 24 + maxY * 0.45;
        const tightSphere = new THREE.Sphere(new THREE.Vector3(cx, Math.max(12, maxY * 0.5 + 8), cz), rad);
        const tile = { cx, cz, nearMeshes: [], farMeshes: [], count: td.count, lastNear: null };
        for (const [k, arr] of td.nearGroups) {
          const sp = Math.floor(k / NVAR), va = k % NVAR, S = SPEC[sp], nearL = S.palm ? 0 : 1;
          const g = getTreeGeo(S, sp, va, nearL);
          const bufs = buildTreeBuffers(arr);
          for (const [geo, mat, dmat] of [[g.wood, TMAT.wood, TMAT.dW], [g.leaf, TMAT.leaf, TMAT.dL]]) {
            if (!geo) continue;
            tile.nearMeshes.push(makeStaticTreeMesh(geo, mat, dmat, bufs, tightSphere, true, false, arr));
          }
        }
        for (const [sp, arr] of td.farGroups) {
          const S = SPEC[sp], g = getTreeGeo(S, sp, 0, 2);
          const bufs = buildTreeBuffers(arr);
          for (const [geo, mat, dmat] of [[g.wood, TMAT.woodF, TMAT.dWF], [g.leaf, TMAT.leafF, TMAT.dLF]]) {
            if (!geo) continue;
            tile.farMeshes.push(makeStaticTreeMesh(geo, mat, dmat, bufs, tightSphere, true, false, arr));
          }
        }
        TREE_TILES.push(tile);
      }
    }
    window.__stage1TreesFlushed = { added: fresh.length, culled };
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.treeClear = JSON.stringify({
        stage0: window.__treeClear || null,
        stage1: window.__stage1TreesFlushed,
      });
    }
    ctx.state._staticVisDirty = true;
    ctx.state._rescanShadows = true;
    updateTreeLOD(true);
  };
}
ctx.TREE_TILES = TREE_TILES;
ctx.TREE_FAR_CITY = TREE_FAR_CITY;
let treeKey = '', _lastAllFar = null; const TREE_STATS = [0, 0, 0];
function updateTreeLOD(force) {
  const { CAM, viewH } = ctx;
  const z = CAM.cur.zoom;
  const inCel = (ctx.U?.uCel?.value || 0) > 0.35;
  const key = (inCel ? 'C:' : 'R:') + (z < 0.72 ? 'F:' : 'T:') + Math.round(z * 16) + ':' + Math.round(CAM.cur.proj * 12) + ':' + (CAM.cur.proj > 0.05 ? (Math.round(CAM.cur.x / 120) + ',' + Math.round(CAM.cur.z / 120)) : 'o');
  if (key === treeKey && !force) return;
  treeKey = key;
  if (inCel) {
    if (_lastAllFar !== false || force) {
      _lastAllFar = false;
      ctx.state._staticVisDirty = true;
      for (let i = 0; i < TREE_FAR_CITY.length; i++) TREE_FAR_CITY[i].visible = false;
    }
    for (let i = 0; i < TREE_TILES.length; i++) {
      const tile = TREE_TILES[i];
      if (tile.lastNear !== null || force) {
        tile.lastNear = null;
        ctx.state._staticVisDirty = true;
        for (let j = 0; j < tile.nearMeshes.length; j++) tile.nearMeshes[j].visible = false;
        for (let j = 0; j < tile.farMeshes.length; j++) tile.farMeshes[j].visible = false;
      }
    }
    TREE_STATS[0] = TREE_STATS[1] = TREE_STATS[2] = 0;
    return;
  }
  const pP = CAM.cur.proj, cx = ctx.state.cam.position.x, cy = ctx.state.cam.position.y, cz = ctx.state.cam.position.z;
  const dRef = Math.max(1, Math.hypot(cx - CAM.cur.x, cy, cz - CAM.cur.z));
  const ppmBase = innerHeight / Math.max(1, viewH(z));
  TREE_STATS[0] = 0; TREE_STATS[1] = 0; TREE_STATS[2] = 0;
  let anyNear = false;
  const nearPpmThr = CFG.quality === 'lite' ? 2.95 : 2.25;
  for (let i = 0; i < TREE_TILES.length; i++) {
    const tile = TREE_TILES[i];
    const ppmEff = pP > 0.001 ? ppmBase * (1 + pP * (dRef / Math.max(1, Math.hypot(tile.cx - cx, cy, tile.cz - cz)) - 1)) : ppmBase;
    const useNear = ppmEff >= nearPpmThr;
    tile._wantNear = useNear;
    if (useNear) { anyNear = true; TREE_STATS[1] += tile.count; }
    else TREE_STATS[2] += tile.count;
  }
  /* Use unculled city-wide TREE_FAR_CITY ONLY at macro overview (z < 0.72, ortho) & CITYSH;
     at medium zooms (e.g. default_monas z=1.5, night/rain/storm z=1.8), use frustum-culled 650m TREE_TILES.farMeshes
     (identical LOD2 geometry & shaders, slashes ~3.5M offscreen tree tris + shadow pass cost with 0% visual diff!) */
  if (!anyNear && pP < 0.05 && z < 0.72) {
    if (_lastAllFar !== true || force) {
      _lastAllFar = true;
      ctx.state._staticVisDirty = true;
      for (let i = 0; i < TREE_FAR_CITY.length; i++) TREE_FAR_CITY[i].visible = true;
      for (let i = 0; i < TREE_TILES.length; i++) {
        const tile = TREE_TILES[i];
        tile.lastNear = null;
        for (let j = 0; j < tile.nearMeshes.length; j++) tile.nearMeshes[j].visible = false;
        for (let j = 0; j < tile.farMeshes.length; j++) tile.farMeshes[j].visible = false;
      }
    }
    return;
  }
  if (_lastAllFar !== false || force) {
    _lastAllFar = false;
    ctx.state._staticVisDirty = true;
    for (let i = 0; i < TREE_FAR_CITY.length; i++) TREE_FAR_CITY[i].visible = false;
  }
  for (let i = 0; i < TREE_TILES.length; i++) {
    const tile = TREE_TILES[i];
    const useNear = tile._wantNear;
    if (tile.lastNear !== useNear || force) {
      tile.lastNear = useNear;
      ctx.state._staticVisDirty = true;
      for (let j = 0; j < tile.nearMeshes.length; j++) tile.nearMeshes[j].visible = useNear;
      for (let j = 0; j < tile.farMeshes.length; j++) tile.farMeshes[j].visible = !useNear;
    }
  }
}

/* ---------- tekstur yang dibake: AO kontak, kolam cahaya lampu, masker hijau (100% O(N) typed-array, NOL shadowBlur & NOL GPU readback stall!) ---------- */
_vpM('treeGroups', _vpt); _vpt = performance.now();
loaderSet('Membake AO kontak…', 0.62); await tick0();
function clampBakeDims(reqW) {
  const baseCap = CFG.bakeMaxRes || (MOBILE ? 1024 : 2048);
  const maxTex = renderer?.capabilities?.maxTextureSize || 4096;
  const maxLong = Math.min(maxTex, Math.round(baseCap * 1.5));
  let W = Math.min(reqW, baseCap);
  let H = Math.round(W * SD / SW);
  if (H > maxLong) { H = maxLong; W = Math.max(64, Math.round(H * SW / SD)); }
  if (W > maxLong) { W = maxLong; H = Math.max(64, Math.round(W * SD / SW)); }
  return [W, H];
}
function makeR8Tex(rBytes, W, H) {
  const t = new THREE.DataTexture(rBytes, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  t.flipY = false; t.unpackAlignment = 1; t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/* Pure-JS O(pixels) scanline polygon rasterizer — eliminates Skia 21.3s stall on 96,043-polygon Path2D (~2,000x faster!) */
function rasterPolysToBuf(polys, buf, W, H, sx, sz, val) {
  const xs = [];
  for (let i = 0; i < polys.length; i++) {
    const r = polys[i], n = r.length;
    if (n < 3) continue;
    let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
    for (let k = 0; k < n; k++) {
      const px = (r[k][0] - SX0) * sx, py = (r[k][1] - SZ0) * sz;
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.floor(maxY));
    const x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(W - 1, Math.floor(maxX));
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
        const ay = (r[j][1] - SZ0) * sz, by = (r[k][1] - SZ0) * sz;
        if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
          const ax = (r[j][0] - SX0) * sx, bx = (r[k][0] - SX0) * sx;
          xs.push(ax + (sy - ay) * (bx - ax) / (by - ay));
        }
      }
      const m = xs.length;
      if (m < 2) continue;
      const row = py * W;
      if (m === 2) {
        let a = xs[0], b = xs[1]; if (a > b) { const t = a; a = b; b = t; }
        const ix0 = Math.max(0, Math.floor(a)), ix1 = Math.min(W - 1, Math.ceil(b));
        for (let px = ix0; px <= ix1; px++) buf[row + px] = val;
      } else {
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < m; q += 2) {
          const ix0 = Math.max(0, Math.floor(xs[q])), ix1 = Math.min(W - 1, Math.ceil(xs[q + 1]));
          for (let px = ix0; px <= ix1; px++) buf[row + px] = val;
        }
      }
    }
  }
}
/* O(W*H) separable sliding-window 1D box blur (radius-independent, edge-clamped, Float64 running sum -> zero drift, 100x faster than Canvas shadowBlur!) */
function boxBlurPass(src, tmp, dst, W, H, rad) {
  const r = Math.max(1, rad | 0), inv = 1 / (2 * r + 1), wm1 = W - 1, hm1 = H - 1;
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
function bakeCanvas(draw, reqW = 1024) {
  const [W, H] = clampBakeDims(reqW), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d'), sx = W / SW, sz = H / SD; const P = (x, z) => [(x - SX0) * sx, (z - SZ0) * sz];
  draw(cx, P, (sx + sz) * 0.5, W, H); const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t;
}
function bakeMaskR8(draw, reqW = 1024) {
  const [W, H] = clampBakeDims(reqW), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true }), sx = W / SW, sz = H / SD; const P = (x, z) => [(x - SX0) * sx, (z - SZ0) * sz];
  draw(cx, P, (sx + sz) * 0.5, W, H);
  const rgba = cx.getImageData(0, 0, W, H).data, rBytes = new Uint8Array(W * H);
  for (let i = 0; i < rBytes.length; i++) rBytes[i] = rgba[i << 2];
  cv.width = cv.height = 0;
  return makeR8Tex(rBytes, W, H);
}
const pathOf = (rings, P, dx = 0) => { const p = new Path2D(); for (const r of rings) r.forEach((q, i) => { const [x, y] = P(q[0], q[1]); i ? p.lineTo(x + dx, y) : p.moveTo(x + dx, y); }), p.closePath(); return p; };
/* [PHASE 2 PREBAKED FAST-PATH] Use offline-compiled core-bakes.bin.gz (ao, greenBlur, smog, lu) when present, falling back cleanly to pure-JS rasterization */
const _preBakes = !/[?&]procedural=1/.test(location.search) ? ctx.PREBAKED?.cityBakes : null;
{
  const preAo = _preBakes?.ao;
  if (preAo && preAo.data && preAo.w > 0 && preAo.h > 0) {
    U.uAOTex.value = makeR8Tex(preAo.data, preAo.w, preAo.h);
  } else {
    const [W, H] = clampBakeDims(MOBILE ? 768 : 1280), N = W * H;
    const sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
    const occ = new Float32Array(N);
    rasterPolysToBuf(OCC, occ, W, H, sx, sz, 1);
    for (let i = 0; i < TREES.length; i++) {
      const t = TREES[i], gx = (t[0] - SX0) * sx, gy = (t[1] - SZ0) * sz;
      const rad = Math.max(0.7, (SPEC_CR[t[2]] || 3.5) * 0.62 * s), r2 = rad * rad;
      const x0 = Math.max(0, Math.floor(gx - rad)), x1 = Math.min(W - 1, Math.ceil(gx + rad));
      const y0 = Math.max(0, Math.floor(gy - rad)), y1 = Math.min(H - 1, Math.ceil(gy + rad));
      for (let py = y0; py <= y1; py++) {
        const dy = py - gy, dy2 = dy * dy, row = py * W;
        for (let px = x0; px <= x1; px++) {
          const dx = px - gx;
          if (dx * dx + dy2 <= r2) occ[row + px] = 1;
        }
      }
    }
    const tmp = new Float32Array(N), b0 = new Float32Array(N), b1 = new Float32Array(N), b2 = new Float32Array(N);
    gaussBlur(occ, b0, tmp, W, H, Math.max(1, Math.round(24 * s * 0.55)), 2);
    gaussBlur(occ, b1, tmp, W, H, Math.max(1, Math.round(7.5 * s * 0.55)), 2);
    gaussBlur(occ, b2, tmp, W, H, Math.max(1, Math.round(2.4 * s * 0.55)), 1);
    const aoBytes = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const v = (1 - 0.34 * b0[i]) * (1 - 0.52 * b1[i]) * (1 - 0.62 * b2[i]);
      aoBytes[i] = v <= 0 ? 0 : (v >= 1 ? 255 : ((v * 255 + 0.5) | 0));
    }
    U.uAOTex.value = makeR8Tex(aoBytes, W, H);
  }
}
_vpM('aoBake', _vpt); _vpt = performance.now();
await tick0();
/* lampu jalan: pakai ulang ROAD_H (nol rebuild hash 300rb titik!) sebelum lampu & peta cahayanya dibangun */
{
  const onRoad = (x, z) => {
    const gx = Math.floor(x / ROAD_G), gz = Math.floor(z / ROAD_G);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = ROAD_H.get(_k2(gx + a, gz + b)); if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const q = arr[i]; if (q[3] !== 0) continue;
        const lim = q[2] - 0.3; if (lim <= 0) continue;
        const dx = q[0] - x, dz = q[1] - z;
        if (dx * dx + dz * dz < lim * lim) return true;
      }
    }
    return false;
  };
  const inGtLamp = (x, z) => {
    const dx = x - (-3755.75), dz = z - (-228.0);
    const u = dx * 0.8 + dz * 0.6, v = -dx * 0.6 + dz * 0.8;
    return v >= -24 && v <= 33 && u >= -21.5 && u <= 10.2;
  };
  /* Bebaskan total Bundaran Senayan, Kanopi Transisi MRT Sisingamangaraja (w1299042491), Halte Bundaran Senayan (w1214084121),
     Pintu MRT Senayan & Plaza Panin Bank dari tiang lampu PJU nyasar / tumpang tindih! */
  const _mrtTransPts = [
    [-3158.3, 5139.8], [-3176.8, 5179.3], [-3185.8, 5204.0],
    [-3195.3, 5234.3], [-3203.8, 5269.5], [-3209.5, 5301.5],
    [-3214.3, 5337.8], [-3216.3, 5379.5], [-3216.5, 5463.0],
  ];
  const _segDistSq = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    const qx = ax + t * dx - px, qz = az + t * dz - pz;
    return qx * qx + qz * qz;
  };
  const inBundaranNoLamp = (x, z) => {
    if (x < -3245 || x > -2915 || z < 4870 || z > 5476) return false;
    if (Math.hypot(x + 3103.5, z - 5046.0) < 28.5) return true;
    if (x > -3128 && x < -3076 && z > 5006 && z < 5072) return true;
    if (x > -3146 && x < -3046 && z > 4890 && z < 4950) return true;
    if (Math.hypot(x + 3044, z - 4950.5) < 11.0 || Math.hypot(x + 2976, z - 4944) < 11.0) return true;
    if (x > -2998 && x < -2916 && z > 4872 && z < 4942 && _segDistSq(x, z, -2986, 4927, -2927, 4885) < 156.25) return true;
    if (z > 5120 && z < 5476 && x > -3240 && x < -3142) {
      for (let k = 0; k < _mrtTransPts.length - 1; k++) {
        if (_segDistSq(x, z, _mrtTransPts[k][0], _mrtTransPts[k][1], _mrtTransPts[k + 1][0], _mrtTransPts[k + 1][1]) < 132.25) return true;
      }
    }
    return false;
  };
  const n0 = LAMPS.length; for (let i = LAMPS.length - 1; i >= 0; i--) if (onRoad(LAMPS[i][0], LAMPS[i][1]) || inGtLamp(LAMPS[i][0], LAMPS[i][1]) || inBundaranNoLamp(LAMPS[i][0], LAMPS[i][1])) LAMPS.splice(i, 1); window.__lampDrop = n0 - LAMPS.length;
  /* kolam cahaya hangat malam ekstra di drop-off mewah Grand Indonesia, Skybridge Jl. Teluk Betung, Plaza Indonesia, Bundaran HI & koridor kuliner Kebon Kacang */
  for (const lp of [
    [-913, 1205, 18], [-855, 1218, 16], [-752, 1276, 22], [-748, 1255, 16], [-630, 1212, 17], [-520, 1424, 18], [-688, 1338, 16], // Grand Indonesia
    [-528, 1128, 20], [-524, 1029, 17], [-569, 1182, 18], [-660, 1168, 16], // Plaza Indonesia & Grand Hyatt drop-off
    [-756, 1152, 14], [-805, 1175, 14], [-878, 1174, 14], [-948, 1184, 14], [-768, 1060, 13], [-820, 1095, 13], [-880, 1082, 13], // Kebon Kacang PKL & Ojol malam
    [-446, 1068, 16], [-452, 1364, 18], [-462, 452, 18], // Pullman, Mandarin Oriental, & Sarinah drop-off Thamrin
    [-520, 1140, 14], [-520, 1068, 14], [-464, 1138, 14], [-464, 1066, 14], // Pintu MRT Bundaran HI
    [817, -1470, 22], [817, -1425, 26], [1006, -1599, 20], [806, -1962, 18], [771, -1893, 18], // Lapangan Banteng, A.A. Maramis, Pasar Baru, GKJ
    [-3763, -220, 20], [-3756, -228, 22], [-3749, -236, 18], [-3767, -214, 16], // Gerbang Tol Tomang (pendar lampu LED bawah kanopi)
    /* Kolam cahaya hangat malam Jakarta Selatan: DPR, GBK, SPARK, Semanggi, SCBD, Senayan, Bundaran Senayan, CSW, M Bloc, Taman Literasi, Blok M & Little Tokyo Melawai */
    [-3034, 2967, 28], [-3184, 2957, 22], [-3338, 2634, 18], // DPR/MPR RI & Stasiun Palmerah
    [-2571, 3190, 22], [-2987, 3449, 24], [-2755, 3836, 36], [-2412, 4060, 24], [-2292, 4291, 22], // SPARK, Indonesia Arena, SUGBK, Istora, Hutan Kota Plataran
    [-1610, 4100, 26], [-2065, 4430, 24], [-1949, 4539, 28], [-2107, 4720, 24], [-2349, 4900, 28], // Semanggi, BEI, Pacific Place, Equity, District 8 Treasury
    [-3088, 4617, 24], [-3370, 4845, 24], [-2600, 4533, 22], [-3103.5, 5046.0, 28], [-3096, 4940, 18], [-3164, 5064, 18], [-3158, 5140, 18], // Plaza Senayan, Senayan City, fX, Bundaran Senayan, Panin, ATR/BPN, MRT Portal
    [-3221, 6222, 34], [-3218, 6079, 24], [-3087, 6128, 22], [-3281, 6343, 22], [-3112, 5683, 20], // Simpang Temu CSW, MRT ASEAN, Sekretariat ASEAN, Kejagung, Al-Azhar
    [-3183, 6404, 22], [-3145, 6404, 24], [-3090, 6410, 20], [-3191, 6602, 26], // M Bloc Space, Amfiteater M Bloc, Live House, Taman Literasi
    [-3257, 6720, 24], [-3303, 6710, 22], [-2978, 6740, 24], [-2835, 6616, 22], [-3120, 6755, 20], [-3060, 6818, 20], // MRT Blok M BCA, Plaza Blok M, Blok M Square, Terminal Blok M, Little Tokyo Melawai
  ]) LAMPS.push(lp); }
/* [DIRECT TYPED-ARRAY LAMP BAKE] Zero Canvas 2D, zero drawImage GPU->CPU stalls! ~15 ms total for 35,000+ lamps! */
{
  const [W, H] = clampBakeDims(MOBILE ? 768 : 1280), N = W * H;
  const sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
  const acc = new Float32Array(N);
  const dotL = (x, z, lr, a) => {
    const cx = (x - SX0) * sx, cy = (z - SZ0) * sz, r = Math.max(1.25, lr * s), r2 = r * r, invR = 1 / r;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy, dy2 = dy * dy, row = py * W;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx, d2 = dx * dx + dy2;
        if (d2 >= r2) continue;
        acc[row + px] += a * (1 - Math.sqrt(d2) * invR);
      }
    }
  };
  for (let i = 0; i < LAMPS.length; i++) { const lp = LAMPS[i]; dotL(lp[0], lp[1], lp[2] || 9, 0.85); }
  /* pendaran hangat lampu gang & jalan permukiman agar kampung & Menteng hidup di malam hari */
  for (let i = 0; i < ROADS.length; i++) {
    const rd = ROADS[i];
    if (rd.r.y || !/^(tertiary|residential|living_street|unclassified)$/.test(rd.r.c || '')) continue;
    const step = rd.r.c === 'living_street' ? 26 : 34, rad = rd.r.c === 'living_street' ? 6.5 : 8.5, alp = rd.r.c === 'living_street' ? 0.44 : 0.56;
    for (let t = 8; t < rd.pl.L - 4; t += step) { const [x, z] = rd.pl.at(t); dotL(x, z, rad, alp); }
  }
  const lampBytes = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const v = acc[i]; lampBytes[i] = v >= 1 ? 255 : (v <= 0 ? 0 : ((v * 255 + 0.5) | 0)); }
  U.uLampTex.value = makeR8Tex(lampBytes, W, H);
}
_vpM('lampBake', _vpt); _vpt = performance.now();
await tick0();
{
  const preGb = _preBakes?.greenBlur;
  if (preGb && preGb.data && preGb.w > 0 && preGb.h > 0) {
    U.uGreenBlur.value = makeR8Tex(preGb.data, preGb.w, preGb.h);
  } else {
    const [W, H] = clampBakeDims(MOBILE ? 512 : 1024), N = W * H;
    const sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
    cx.fillStyle = '#fff';
    const gp = new Path2D();
    for (const g of GREEN) for (const r of g) { for (let i = 0; i < r.length; i++) { const x = (r[i][0] - SX0) * sx, y = (r[i][1] - SZ0) * sz; i ? gp.lineTo(x, y) : gp.moveTo(x, y); } gp.closePath(); }
    cx.fill(gp, 'evenodd');
    const rgba = cx.getImageData(0, 0, W, H).data; cv.width = cv.height = 0;
    const src = new Float32Array(N), dst = new Float32Array(N), tmp = new Float32Array(N);
    for (let i = 0; i < N; i++) src[i] = rgba[i << 2] * (1 / 255);
    gaussBlur(src, dst, tmp, W, H, Math.max(1, Math.round(7 * s * 0.55)), 2);
    const out = new Uint8Array(N);
    for (let i = 0; i < N; i++) out[i] = dst[i] >= 1 ? 255 : (dst[i] <= 0 ? 0 : ((dst[i] * 255 + 0.5) | 0));
    U.uGreenBlur.value = makeR8Tex(out, W, H);
  }
}
_vpM('greenBlur', _vpt); _vpt = performance.now();
await tick0();
/* [SMOG v2] PETA EMISI SMOG N(x,z) — prebaked R8 fast-path or bucketed fallback */
{
  const preSm = _preBakes?.smog;
  if (preSm && preSm.data && preSm.w > 0 && preSm.h > 0) {
    U.uSmogTex.value = makeR8Tex(preSm.data, preSm.w, preSm.h);
    U.uSmogP.value.w = 1;
  } else {
    const W = MOBILE ? 256 : 512, H = Math.round(W * SD / SW), N = W * H, s = W / SW, P = (x, z) => [(x - SX0) * s, (z - SZ0) * s];
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d', { willReadFrequently: true })]; };
    const [cR, xR] = mk(); xR.fillStyle = '#000'; xR.fillRect(0, 0, W, H); xR.lineCap = 'butt'; xR.lineJoin = 'bevel'; xR.strokeStyle = '#fff';
    const WT = c => /^(motorway|trunk)/.test(c) ? 1.0 : /^primary/.test(c) ? 0.8 : /^(busway|secondary)/.test(c) ? 0.55 : /^tertiary/.test(c) ? 0.32 : 0.12;
    const rdBk = new Map();
    for (let i = 0; i < ROADS.length; i++) {
      const rd = ROADS[i], c = rd.r.c || '', p = rd.pl.p; if (!DRIVE_ANY(c) || p.length < 2) continue;
      const al = Math.round(WT(c) * 0.55 * 20) / 20, lw = Math.max(1, Math.round((rd.r.w || 6) * s * 2.2 * 2) * 0.5);
      const bk = al + ':' + lw; let bp = rdBk.get(bk); if (!bp) { bp = [al, lw, new Path2D()]; rdBk.set(bk, bp); }
      const path = bp[2];
      for (let j = 0; j < p.length; j++) { const [x, y] = P(p[j][0], p[j][1]); j ? path.lineTo(x, y) : path.moveTo(x, y); }
    }
    for (const [al, lw, path] of rdBk.values()) { xR.globalAlpha = al; xR.lineWidth = lw; xR.stroke(path); }
    const rRaw = xR.getImageData(0, 0, W, H).data; cR.width = cR.height = 0;
    const [cG, xG] = mk(); xG.fillStyle = '#000'; xG.fillRect(0, 0, W, H); xG.fillStyle = '#fff';
    const gp = new Path2D();
    for (const g of GREEN) for (const rg of g) { for (let j = 0; j < rg.length; j++) { const [x, y] = P(rg[j][0], rg[j][1]); j ? gp.lineTo(x, y) : gp.moveTo(x, y); } gp.closePath(); }
    for (const g of WATERP) for (const rg of g) { for (let j = 0; j < rg.length; j++) { const [x, y] = P(rg[j][0], rg[j][1]); j ? gp.lineTo(x, y) : gp.moveTo(x, y); } gp.closePath(); }
    xG.fill(gp, 'evenodd');
    const gRaw = xG.getImageData(0, 0, W, H).data; cG.width = cG.height = 0;
    const rSrc = new Float32Array(N), gSrc = new Float32Array(N), rBl = new Float32Array(N), gBl = new Float32Array(N), tmp = new Float32Array(N);
    for (let i = 0; i < N; i++) { rSrc[i] = rRaw[i << 2] * (1 / 255); gSrc[i] = gRaw[i << 2] * (1 / 255); }
    gaussBlur(rSrc, rBl, tmp, W, H, Math.max(1, Math.round(90 * s * 0.55)), 2);
    gaussBlur(gSrc, gBl, tmp, W, H, Math.max(1, Math.round(120 * s * 0.55)), 2);
    const smogBytes = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const n = Math.min(1.6, Math.max(0.08, 0.42 + 1.25 * rBl[i] - 0.55 * gBl[i]));
      smogBytes[i] = Math.max(0, Math.min(255, Math.round(n * 0.5 * 255)));
    }
    U.uSmogTex.value = makeR8Tex(smogBytes, W, H);
    U.uSmogP.value.w = 1;
  }
}
_vpM('smogBake', _vpt); _vpt = performance.now();
/* [GROUND v2] muat atlas tekstur tanah SETELAH frame pertama (tidak menahan loading). Strip vertikal 4×512² -> DataArrayTexture + mipmap.
   Tier 0 / ?nogtex: tetap prosedural. Gagal muat -> diam, jalur prosedural tetap. */
if (GPU.tier >= 1 && !/[?&]nogtex/.test(location.search)) setTimeout(async () => { try {
  const ld = async (u, srgb) => { const res = await fetch(u); if (!res.ok) throw new Error(`HTTP ${res.status} loading ${u}`); const b = await res.blob(), im = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const S = im.width, n = Math.round(im.height / S), cv = new OffscreenCanvas(S, S * n), cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    const px = cx.getImageData(0, 0, S, S * n).data, t = new THREE.DataArrayTexture(new Uint8Array(px.buffer), S, S, n);
    t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; };
  const [A, D] = await Promise.all([ld('/assets/ground/ground_albedo.webp', true), ld('/assets/ground/ground_data.webp', false)]);
  U.uGndA.value = A; U.uGndD.value = D; window.__gndTex = { A, D };
  /* [ANTI-KEDIP] masuk dengan fade 0,9 s, bukan lompat 0->1 dalam satu frame (bila termuat setelah maket terlihat) */
  const g0 = performance.now(), gr = () => { const k = Math.min(1, (performance.now() - g0) / 900); U.uGndOn.value = Math.max(0.0011, k * k * (3 - 2 * k)); if (k < 1) requestAnimationFrame(gr); }; gr();
} catch (e) { console.warn('[GROUND v2] tekstur tanah gagal dimuat, tetap prosedural', e); } }, 1500);
if (!U.uEnvSdfTex.value || U.uEnvSdfTex.value._isPlaceholder) {
  const G_FB = 6, EW = Math.ceil(SW / G_FB), EH = Math.ceil(SD / G_FB), sxF = EW / SW, szF = EH / SD;
  const Pfb = (x, z) => [(x - SX0) * sxF, (z - SZ0) * szF];
  const mkC = () => { const c = document.createElement('canvas'); c.width = EW; c.height = EH; return [c, c.getContext('2d', { willReadFrequently: true })]; };
  const [cR, xR] = mkC(); xR.fillStyle = '#fff'; xR.fillRect(0, 0, EW, EH); xR.strokeStyle = '#000'; xR.lineCap = 'round';
  for (const { pl, r } of ROADS) { if ((r.y || 0) > 1.5) continue; xR.lineWidth = Math.max(1.5, (r.w || 6) * sxF * 1.4); xR.beginPath(); pl.p.forEach((q, i) => { const [x, y] = Pfb(q[0], q[1]); i ? xR.lineTo(x, y) : xR.moveTo(x, y); }); xR.stroke(); }
  const [cG, xG] = mkC(); xG.fillStyle = '#fff'; xG.fillRect(0, 0, EW, EH); xG.fillStyle = '#000';
  const gpF = new Path2D(); for (const g of GREEN) for (const r of g) { for (let j = 0; j < r.length; j++) { const [x, y] = Pfb(r[j][0], r[j][1]); j ? gpF.lineTo(x, y) : gpF.moveTo(x, y); } gpF.closePath(); }
  xG.fill(gpF, 'evenodd');
  const [cW, xW] = mkC(); xW.fillStyle = '#fff'; xW.fillRect(0, 0, EW, EH); xW.fillStyle = '#000'; xW.strokeStyle = '#000';
  const wpF = new Path2D(); for (const w of WATERP) for (const r of w) { for (let j = 0; j < r.length; j++) { const [x, y] = Pfb(r[j][0], r[j][1]); j ? wpF.lineTo(x, y) : wpF.moveTo(x, y); } wpF.closePath(); }
  xW.fill(wpF, 'evenodd');
  for (const r of REC.w) { const pts = pts2(r.p); if (pts.length < 2) continue; xW.lineWidth = Math.max(1.5, (r.w || 6) * sxF); xW.beginPath(); pts.forEach((q, i) => { const [x, y] = Pfb(q[0], q[1]); i ? xW.lineTo(x, y) : xW.moveTo(x, y); }); xW.stroke(); }
  const dR = xR.getImageData(0, 0, EW, EH).data, dG = xG.getImageData(0, 0, EW, EH).data, dW = xW.getImageData(0, 0, EW, EH).data;
  cR.width = cR.height = cG.width = cG.height = cW.width = cW.height = 0;
  const fbBytes = new Uint8Array(EW * EH * 4);
  for (let i = 0; i < EW * EH; i++) {
    const o = i * 4;
    fbBytes[o] = dR[o] < 128 ? 0 : 255;
    fbBytes[o + 1] = dG[o] < 128 ? 64 : 200;
    fbBytes[o + 2] = dW[o] < 128 ? 0 : 255;
    fbBytes[o + 3] = 122;
  }
  const fbTex = new THREE.DataTexture(fbBytes, EW, EH, THREE.RGBAFormat, THREE.UnsignedByteType);
  fbTex.flipY = false; fbTex.colorSpace = THREE.NoColorSpace; fbTex.minFilter = THREE.LinearFilter; fbTex.magFilter = THREE.LinearFilter; fbTex.wrapS = fbTex.wrapT = THREE.ClampToEdgeWrapping; fbTex.needsUpdate = true;
  const oldE = U.uEnvSdfTex.value;
  U.uEnvSdfTex.value = fbTex;
  if (oldE && oldE._isPlaceholder) oldE.dispose();
}
{
  const [W, H] = clampBakeDims(T3(1024, 1280, 1536)), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true }), sx = W / SW, sz = H / SD, s = (sx + sz) * 0.5;
  const P = (x, z) => [(x - SX0) * sx, (z - SZ0) * sz];
  cx.fillStyle = '#000'; cx.fillRect(0, 0, W, H);
  /* Ekspansi rumput 3D ke bahu jalan permukiman/kolektor (berpetak organik) & pinggiran taman sebelum punch-out keras! */
  {
    const preEnvG = !/[?&]procedural=1/.test(location.search) ? ctx.PREBAKED?.cityBakes?.envSdf : null;
    if (preEnvG?.data) {
      const EW = preEnvG.w, EH = preEnvG.h, eD = preEnvG.data;
      const img = cx.getImageData(0, 0, W, H);
      const px = img.data;
      for (let py = 0; py < H; py++) {
        const wz = SZ0 + (py + 0.5) / sz;
        const ey = Math.max(0, Math.min(EH - 1, Math.floor(((wz - SZ0) / SD) * EH)));
        for (let pxI = 0; pxI < W; pxI++) {
          const wx = SX0 + (pxI + 0.5) / sx;
          const ex = Math.max(0, Math.min(EW - 1, Math.floor(((wx - SX0) / SW) * EW)));
          const eo = (ey * EW + ex) * 4;
          const dRoad = (eD[eo] / 255) * 32.0;
          const sGreen = (eD[eo + 1] / 255 - 0.5) * 48.0;
          const biome = eD[eo + 3] / 255;
          const parkHalo = sGreen < 5.0;
          const vergePatch = biome < 0.50 && dRoad >= 2.4 && dRoad <= 5.5 && hj(Math.floor(wx * 0.08), Math.floor(wz * 0.08)) > 0.34;
          if (parkHalo || vergePatch) {
            const po = (py * W + pxI) * 4;
            px[po] = px[po + 1] = px[po + 2] = 242; px[po + 3] = 255;
          }
        }
      }
      cx.putImageData(img, 0, 0);
    }
  }
  cx.fillStyle = '#fff';
  {
    const gp = new Path2D();
    for (const g of GREEN) for (const r of g) { for (let j = 0; j < r.length; j++) { const [x, y] = P(r[j][0], r[j][1]); j ? gp.lineTo(x, y) : gp.moveTo(x, y); } gp.closePath(); }
    cx.fill(gp, 'evenodd');
  }
  /* potong bersih SEMUA permukaan keras (OCC 96rb gedung di-punch via pure-JS rasterPolysToBuf -> ~150 ms vs 21,173 ms!) */
  cx.fillStyle = '#000'; cx.strokeStyle = '#000'; cx.lineCap = 'butt'; cx.lineJoin = 'bevel';
  {
    const ngp = new Path2D();
    for (const ng of NON_GREEN) for (const r of ng) { for (let j = 0; j < r.length; j++) { const [x, y] = P(r[j][0], r[j][1]); j ? ngp.lineTo(x, y) : ngp.moveTo(x, y); } ngp.closePath(); }
    cx.fill(ngp, 'evenodd'); cx.lineWidth = Math.max(1, 2.4 * s); cx.stroke(ngp);
  }
  for (const r of REC.w) { const pts = pts2(r.p); if (pts.length < 2) continue; cx.beginPath(); pts.forEach((q, i) => { const [x, y] = P(q[0], q[1]); i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); cx.lineWidth = ((r.w || 6) + 3.5) * s; cx.stroke(); }
  for (const h of HALTE_OSM) { const p = pathOf(h.rings, P); cx.fill(p); cx.lineWidth = 3.0 * s; cx.stroke(p); }
  if (ctx.state.HIREC) { const p = pathOf(orient(ctx.state.HIREC.r.map(pts2)), P); cx.fill(p); cx.lineWidth = 4.0 * s; cx.stroke(p); }
  {
    const rdBuckets = new Map();
    for (let i = 0; i < ROADS.length; i++) {
      const { pl, r } = ROADS[i];
      const lw = Math.max(1, Math.round((r.w + (SIDEWALK.has(r.c) && !r.y ? 6.0 : 2.8)) * s * 2) * 0.5);
      let bp = rdBuckets.get(lw); if (!bp) { bp = new Path2D(); rdBuckets.set(lw, bp); }
      const pts = pl.p;
      for (let j = 0; j < pts.length; j++) { const [x, y] = P(pts[j][0], pts[j][1]); j ? bp.lineTo(x, y) : bp.moveTo(x, y); }
    }
    for (const [lw, bp] of rdBuckets) { cx.lineWidth = lw; cx.stroke(bp); }
  }
  for (const { pl } of RAILPL) { cx.beginPath(); pl.p.forEach((q, i) => { const [x, y] = P(q[0], q[1]); i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); cx.lineWidth = 12.5 * s; cx.stroke(); }
  for (const [a, b] of JPO_CLEAR) { const [ax, ay] = P(a[0], a[1]), [bx, by] = P(b[0], b[1]); cx.beginPath(); cx.moveTo(ax, ay); cx.lineTo(bx, by); cx.lineWidth = 8.5 * s; cx.stroke(); }
  if (ctx.state.MONAS) {
    const [mx, mz] = ctx.state.MONAS.c;
    const rectP = (x0, z0, w, h) => { const [px, py] = P(x0, z0); cx.fillRect(px, py, w * s, h * s); };
    rectP(mx - 78, mz - 78, 156, 156); // Pelataran Merdeka granit 148×148 m + margin
    rectP(mx - 12.5, mz - 266, 25, 532); // Silang Monas Utara-Selatan
    rectP(mx - 266, mz - 12.5, 532, 25); // Silang Monas Timur-Barat
  }
  for (const L of LENGGANG) { const p = pathOf(L.rings, P); cx.fill(p); cx.lineWidth = 14 * s; cx.stroke(p); }
  for (const [x0, x1, z0, z1] of [...ISTANA_PLAZAS, ...MA_PLAZAS]) { const [px, py] = P(x0 - 1.2, z0 - 1.2); cx.fillRect(px, py, (x1 - x0 + 2.4) * s, (z1 - z0 + 2.4) * s); }
  /* kolam air mancur depan & Halaman Tengah Istana Merdeka + Amfiteater, Kolam, & Track Lari Lapangan Banteng + Plaza Katedral + GBK SUGBK/Madya + Bundaran Senayan + Taman Literasi + M Bloc: bebas rumput liar 3D */
  for (const [fx, fz, r] of [
    [-386.8, -1414, 5.4], [-347.8, -1414, 5.4], [-376, -1586, 12.2], [817.2, -1470.5, 24.5], [817.2, -1424.5, 41.0], [524, -1566, 9.5], [576, -1586, 9.5],
    [-2755, 3836, 148], [-3101, 3703, 102], [-2405, 3636, 75], [-3103.5, 5046.0, 21.5], [-3191, 6602, 37], [-3150, 6404, 34],
  ]) { const [px, py] = P(fx, fz); cx.beginPath(); cx.arc(px, py, r * s, 0, Math.PI * 2); cx.fill(); }
  for (const [x0, z0, w, h] of [[704, -1574, 80, 64], [584, -1616, 30, 36]]) { const [px, py] = P(x0, z0); cx.fillRect(px, py, w * s, h * s); }
  const rgba = cx.getImageData(0, 0, W, H).data, rBytes = new Uint8Array(W * H);
  cv.width = cv.height = 0;
  for (let i = 0; i < rBytes.length; i++) rBytes[i] = rgba[i << 2];
  /* Punch 96,043 footprint gedung langsung di typed array (nol Skia huge Path2D stall!) */
  rasterPolysToBuf(OCC, rBytes, W, H, sx, sz, 0);
  U.uGreenTex.value = makeR8Tex(rBytes, W, H);
}
_vpM('greenBake', _vpt); _vpt = performance.now();
await tick0();

U.uLUTex.value = (() => {
  const preLu = _preBakes?.lu;
  if (preLu && preLu.data && preLu.w > 0 && preLu.h > 0) {
    const t = new THREE.DataTexture(preLu.data, preLu.w, preLu.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.flipY = false; t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  }
  const COL = { 1: '#b2987d', 2: '#bab5ab', 3: '#c4c1b6', 4: '#889476', 5: '#c0b29c', 6: '#a58a6d', 7: '#7d9470', 8: '#8d8984', 9: '#c6c1b5' };
  const arr = (DX.lu?.d || []).map(l => ({ t: l.t, r: pts2(l.r) })).sort((a, b) => Math.abs(areaR(b.r)) - Math.abs(areaR(a.r)));
  const t = bakeCanvas((cx, P, s, W, H) => { cx.clearRect(0, 0, W, H); for (const l of arr) { cx.fillStyle = COL[l.t] || '#000'; cx.fill(pathOf([l.r], P)); } }, 1024);
  t.format = THREE.RGBAFormat; return t;
})();
_vpM('luBake', _vpt); _vpt = performance.now();

/* ---------- pagar, dinding, pagar hidup (barrier OSM) ---------- */
{
  const P = [], N = [], Cc = [], UV = []; const KC = { fence: [0.52, 0.56, 0.52, 1.9, 1], wall: [0.78, 0.75, 0.68, 2.4, 0], retaining_wall: [0.66, 0.64, 0.58, 0.6, 0], hedge: [0.22, 0.36, 0.15, 1.3, 2] };
  for (const b of (DX.bar?.d || [])) { const [r, g, bl, h0, kind] = KC[b.k]; const rawH = Number(b.h); const h = Math.min(4.8, Math.max(0.5, (Number.isFinite(rawH) && rawH > 0 && rawH <= 6.0) ? rawH : h0)), pts = pts2(b.p); let u = 0; const col = new THREE.Color().setRGB(r, g, bl, THREE.SRGBColorSpace);
    for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az); if (l < 0.1) continue; const nx = (bz - az) / l, nz = -(bx - ax) / l;
      const q = [[ax, 0, az, u, 0], [bx, 0, bz, u + l, 0], [bx, h, bz, u + l, h], [ax, h, az, u, h]];
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(q[k][0], q[k][1], q[k][2]); N.push(nx, 0, nz); Cc.push(col.r, col.g, col.b); UV.push(q[k][3], q[k][4], kind); } u += l; } }
  if (P.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.setAttribute('aBar', new THREE.Float32BufferAttribute(UV, 3));
    const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), 'bar', sh => {
      sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aBar; varying vec3 vBar;'); sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvBar = aBar;');
      sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vBar;');
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        float _barFwX = fwidth(vBar.x / 0.22);
        float _barFwY = fwidth(vBar.y);
        float _postFwX = fwidth(vBar.x / 2.2);
        if (vBar.z > 0.5 && vBar.z < 1.5) {
          float rail = (1.0 - smoothstep(0.12 - _barFwY, 0.12 + _barFwY, vBar.y)) + smoothstep(1.72 - _barFwY, 1.72 + _barFwY, vBar.y);
          if (rail < 0.5) {
            float postMask = _postFwX < 0.32 ? (1.0 - smoothstep(0.08 - _postFwX * 0.5, 0.08 + _postFwX * 0.5, fract(vBar.x / 2.2))) : 0.0;
            if (_barFwX > 0.35) {
              if (postMask < 0.5) discard;
            } else {
              float picketMask = 1.0 - smoothstep(0.20 - _barFwX * 0.5, 0.20 + _barFwX * 0.5, fract(vBar.x / 0.22));
              if (max(picketMask, postMask) < 0.5) discard;
            }
          }
        }
        if (vBar.z > 1.5) diffuseColor.rgb *= 0.75 + 0.5 * vnoise(vec2(vBar.x * 2.0, vBar.y * 3.0));`); });
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = false; mesh.receiveShadow = true; mesh.layers.set(1); scene.add(mesh); } // pagar besi tipis OSM: nol castShadow agar bebas flicker & hemat shadow tris!
}

/* ---------- tiang bendera Merah Putih (posisi OSM + barisan kehormatan Silang Monas), kain berkibar mengikuti angin ---------- */
const FLAGS = []; { const d = DX.flag?.d || []; for (let i = 0; i < d.length; i += 2) FLAGS.push([d[i] * Qd, d[i + 1] * Qd]); }
if (ctx.state.MONAS) { const [mx, mz] = ctx.state.MONAS.c; for (let k = 0; k < 4; k++) { const cf = LK.frame(mx, mz, k * Math.PI / 2); for (const dF of [64, 78]) for (const sd of [-1, 1]) FLAGS.push(cf.P(dF, sd * 13.8)); } }
{ const im = REC.b.find(b => b.n === 'Istana Merdeka'); if (im) { const fr = LK.obbOf(orient(im.r.map(pts2))[0]); FLAGS.push([fr.cx, -1419, 16.5, 1.42, 1]); } } // Sang Saka Merah Putih 18 m halaman depan Istana Merdeka (berkibar dinamis mengikuti angin)
if (REC.b.some(b => b.n === 'Mahkamah Agung')) FLAGS.push([-114.0, -1404.5, 14.6, 1.25, 1]); // Sang Saka Merah Putih 16 m halaman depan Mahkamah Agung RI
FLAGS.push([-1224.0, -1036.0, 12.2, 1.15, 0]); // Sang Saka Merah Putih lapangan apel Mako Paspampres (Jl. Kesehatan / Tanah Abang II)
let flagMesh = null, poleMesh = null;
if (FLAGS.length) {
  const fg = new THREE.PlaneGeometry(2.7, 1.8, 16, 8).translate(1.35, 0, 0); const fp = fg.attributes.position, fc = new Float32Array(fp.count * 3);
  const red = new THREE.Color().setRGB(0.78, 0.07, 0.09, THREE.SRGBColorSpace), wht = new THREE.Color().setRGB(0.95, 0.95, 0.93, THREE.SRGBColorSpace);
  for (let i = 0; i < fp.count; i++) { const c = fp.getY(i) >= 0 ? red : wht; fc.set([c.r, c.g, c.b], i * 3); } fg.setAttribute('color', new THREE.BufferAttribute(fc, 3));
  const fm = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), 'flag', sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]); float wm = length(windAt(ip.xz, uTime) + pushAt(ip.xz));
      float x = position.x; float ph = hash12(floor(ip.xz)) * 6.28; float u = x / 2.7;
      /* gelombang berjalan dari tiang ke ujung memakai fase monoton uWindPh.w (NOL secular explosion saat gust berubah!).
         Angin lemah: kain melorot ke bawah & bergelombang pelan; angin laut/badai: membentang & berkibar gagah. */
      float wAmp = clamp(wm, 0.0, 2.2);
      float w1 = sin(x * 2.4 - uWindPh.w * 1.15 + position.y * 0.7 + ph);
      float w2 = sin(x * 5.3 - uWindPh.w * 2.10 + position.y * 1.9 + ph * 2.0);
      transformed.z += (w1 * 0.18 + w2 * 0.055 * u) * u * (0.14 + 0.78 * wAmp);
      float sag = max(0.0, 1.15 - wm);
      transformed.y -= x * x * 0.085 * sag; transformed.x -= u * u * sag * 0.45; transformed.z += u * sag * 0.10 * sin(position.y * 2.0 + ph);`); });
  flagMesh = new THREE.InstancedMesh(fg, fm, FLAGS.length); flagMesh.castShadow = flagMesh.receiveShadow = true; flagMesh.userData.dyn = true; flagMesh.frustumCulled = false; scene.add(flagMesh);
  const pg = new THREE.CylinderGeometry(0.06, 0.1, 11, 6).translate(0, 5.5, 0); poleMesh = new THREE.InstancedMesh(pg, patch(new THREE.MeshStandardMaterial({ color: 0xdcdcd6, metalness: 0.6, roughness: 0.3 }), 'fpole'), FLAGS.length);
  const M = new THREE.Matrix4(); FLAGS.forEach(([x, z, , , skipPole], i) => { if (skipPole) M.makeScale(0, 0, 0); else M.makeTranslation(x, 0.2, z); poleMesh.setMatrixAt(i, M); }); poleMesh.castShadow = poleMesh.receiveShadow = true; poleMesh.computeBoundingSphere(); scene.add(poleMesh);
}
const FYAW = [], _flM = new THREE.Matrix4(), _flQ = new THREE.Quaternion(), _flY = new THREE.Vector3(0, 1, 0), _flP = new THREE.Vector3(), _flS = new THREE.Vector3();
function stepFlags(t, dt = 0.016) { if (!flagMesh) return;
  for (let i = 0; i < FLAGS.length; i++) {
    const [x, z, fy, fs] = FLAGS[i], w = windAt(x, z, t), goal = Math.atan2(-w[1], w[0]);
    const f = FYAW[i] ||= { a: goal, v: 0 };
    let d = goal - f.a; d = Math.atan2(Math.sin(d), Math.cos(d)); f.v += (d * 3.2 - f.v * 2.2) * dt; f.a += f.v * dt;
    const sc = fs || 1; _flQ.setFromAxisAngle(_flY, f.a + Math.sin(t * 0.9 + i) * 0.06);
    _flM.compose(_flP.set(x, fy || 10.1, z), _flQ, _flS.set(sc, sc, sc)); flagMesh.setMatrixAt(i, _flM);
  }
  flagMesh.instanceMatrix.needsUpdate = true;
}

/* ---------- monumen bernama (posisi OSM, pahatan detail arsitektural & perunggu PBR) ---------- */
const bronze = patch(new THREE.MeshStandardMaterial({ color: 0x6f5337, roughness: 0.36, metalness: 0.86 }), 'bronze', sh => { hoverable(sh);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    { vec4 bp = texture2D(uWallPBR, vec2(vWPos.x + vWPos.z, vWPos.y) * 0.6);
      float patina = smoothstep(0.55, 0.88, bp.b) * 0.32;
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.16 * bp.r), vec3(0.26, 0.44, 0.38), patina); }`); });
const stoneM = patch(new THREE.MeshStandardMaterial({ color: 0xd1cab9, roughness: 0.68 }), 'stone', sh => { hoverable(sh);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    { vec4 sp = texture2D(uWallPBR, vec2(vWPos.x + vWPos.z, vWPos.y) * 0.45);
      diffuseColor.rgb *= (0.91 + 0.14 * sp.b) * mix(0.8, 1.0, 1.0 - exp(-max(vWPos.y, 0.0) / 2.2)) * (1.0 - 0.22 * wetAt(vWPos.xz)); }`); });
{
  const geo = { b: [], s: [] }; const add = (g, k, id, x, z, rot = 0) => { g.rotateY(rot); g.translate(x, 0, z); g.deleteAttribute('uv'); geo[k].push(setMeta(g.index ? g.toNonIndexed() : g, id)); };
  const V2 = (a, b) => new THREE.Vector2(a, b), V3 = (a, b, c) => new THREE.Vector3(a, b, c);
  for (const [x2, z2, n, t] of (DX.art?.d || [])) { const x = x2 * Qd, z = z2 * Qd; if (x < SX0 || x > SX1 || z < SZ0 || z > SZ1) continue;
    const id = addFeat('m', { n, t, id: '' }, [x, z], 18); FT[id].note = 'Posisi dari node OSM (' + t + '). Bentuk pahatan arsitektural prosedural.';
    if (/Selamat Datang/.test(n)) { /* Monumen Selamat Datang (Henk Ngantung / Edhi Sunarso, 1962 — 1:1 Foto Siang & Malam!):
         pulau kolam bundar + voetstuk PILAR KEMBAR BER-CELAH VERTIKAL TERBUKA 23 m (twin-pier open-slot travertine pylon) +
         sorot amber hangat di dalam celah portal atas + lengan outrigger lampu sorot + patung perunggu sepasang 7,8 m menghadap utara ke Monas! */
      const P = (g, k) => add(g, k, id, x, z);
      /* Pulau kolam marmer rendah + cincin 16 pancuran perunggu & lampu sorot dasar */
      P(new THREE.LatheGeometry([V2(0, 0), V2(5.6, 0), V2(5.6, 0.50), V2(4.9, 0.68), V2(4.6, 1.20), V2(3.7, 1.38), V2(3.4, 1.72), V2(0, 1.72)], 40), 's');
      for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8;
        P(new THREE.CylinderGeometry(0.09, 0.14, 1.25, 8).rotateZ(Math.PI / 3.2).rotateY(-a).translate(Math.cos(a) * 4.8, 1.25, Math.sin(a) * 4.8), 'b');
        if (k % 2 === 0) LMK.put(lampLM, new THREE.CylinderGeometry(0.22, 0.26, 0.20, 8).translate(x + Math.cos(a) * 3.0, 1.82, z + Math.sin(a) * 3.0), id);
      }
      /* Tumpuan kaki batu travertine bertingkat (y = 1.72 -> 3.10 m) */
      P(new THREE.BoxGeometry(5.2, 0.65, 3.6).translate(0, 2.04, 0), 's');
      P(new THREE.BoxGeometry(4.5, 0.72, 2.9).translate(0, 2.72, 0), 's');
      /* TWIN-PIER OPEN-SLOT TRAVERTINE PYLON (y = 3.08 -> 23.4 m): dua pilar persegi ramping terpisah celah tengah terbuka + ambang puncak! */
      const PYL_H = 20.3, PYL_Y = 3.08 + PYL_H * 0.5;
      for (const sx of [-1.45, 1.45]) {
        P(new THREE.BoxGeometry(1.12, PYL_H, 2.25).translate(sx, PYL_Y, 0), 's');
        /* Garis sambungan panel travertine tipis horizontal tiap 3,4 m */
        for (let py = 6.2; py < 22.8; py += 3.4) P(new THREE.BoxGeometry(1.18, 0.14, 2.31).translate(sx, py, 0), 's');
      }
      /* Ambang portal puncak (lintel, y = 23.2 -> 24.7 m) + plakat perunggu dasar */
      P(new THREE.BoxGeometry(4.18, 1.55, 2.48).translate(0, 23.95, 0), 's');
      P(new THREE.BoxGeometry(4.42, 0.28, 2.72).translate(0, 24.78, 0), 's');
      for (const sz of [-1.48, 1.48]) {
        P(new THREE.BoxGeometry(2.1, 0.78, 0.14).translate(0, 3.85, sz), 'b');
      }
      /* IKONIK: Pencahayaan Amber-Oranye Vertikal di dalam Celah Tengah & Bawah Ambang Portal (1:1 Foto Malam Bundaran HI!) */
      LMK.put(lampLM, new THREE.BoxGeometry(1.65, 0.22, 1.75).translate(x, 23.12, z), id);
      LMK.put(lampLM, new THREE.BoxGeometry(0.18, 16.5, 0.45).translate(x - 0.85, 14.5, z), id);
      LMK.put(lampLM, new THREE.BoxGeometry(0.18, 16.5, 0.45).translate(x + 0.85, 14.5, z), id);
      LMK.put(lampLM, new THREE.BoxGeometry(1.55, 0.24, 1.45).translate(x, 3.22, z), id);
      /* Lengan Outrigger Lampu Sorot Kantilever di puncak kiri-kanan patung (1:1 Foto Malam!) */
      for (const sx of [-2.45, 2.45]) {
        P(new THREE.BoxGeometry(1.85, 0.12, 0.22).translate(sx, 24.82, -0.35), 'b');
        LMK.put(lampLM, new THREE.CylinderGeometry(0.18, 0.22, 0.26, 8).translate(x + sx * 1.15, 24.98, z - 0.35), id);
      }
      /* Sepasang Patung Perunggu Selamat Datang (±7,8 m, berdiri gagah di puncak y = 24.92 m menghadap utara ke Monas!) */
      const S = 3.40, Y0 = 24.92, tube = (pts, r, k = 'b') => P(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([a, b, c]) => V3(a * S, Y0 + b * S, c * S))), 12, r * S, 8), k);
      const lathe = (prof, ox, sx = 1, sz = 1) => P(new THREE.LatheGeometry(prof.map(([r, y]) => V2(r * S, y * S)), 20).scale(sx, 1, sz).translate(ox * S, Y0, 0), 'b');
      const ball = (r, a, b, c, sy = 1) => P(new THREE.SphereGeometry(r * S, 14, 10).scale(1, sy, 1).translate(a * S, Y0 + b * S, c * S), 'b');
      for (const [ox, woman, sd] of [[-0.29, false, -1], [0.29, true, 1]]) {
        if (woman) {
          lathe([[0, 0.04], [0.27, 0.04], [0.24, 0.38], [0.18, 0.78], [0.145, 0.98], [0.155, 1.12], [0.18, 1.32], [0.19, 1.42], [0.085, 1.5], [0, 1.52]], ox, 1.18, 0.82);
          P(new THREE.TorusGeometry(0.165 * S, 0.032 * S, 6, 16).rotateX(Math.PI / 2 + 0.14).translate(ox * S, Y0 + 1.02 * S, 0), 'b');
        } else {
          lathe([[0, 0.88], [0.17, 0.88], [0.155, 1.06], [0.18, 1.24], [0.225, 1.4], [0.1, 1.5], [0, 1.52]], ox, 1.28, 0.78);
          for (const lg of [-1, 1]) { tube([[ox + lg * 0.09, 0.92, 0], [ox + lg * 0.105, 0.5, lg * 0.04], [ox + lg * 0.1, 0.08, -lg * 0.04]], 0.072); ball(0.062, ox + lg * 0.1, 0.03, -0.06 - lg * 0.04, 0.58); }
        }
        ball(0.11, ox, 1.63, -0.01, 1.14); ball(0.095, ox, 1.68, 0.03, 0.92); if (woman) ball(0.078, ox, 1.63, 0.125);
        /* Lengan luar terangkat tinggi melambai menyambut + buket bunga besar */
        tube([[ox + sd * 0.2, 1.43, 0], [ox + sd * 0.38, 1.74, -0.05], [ox + sd * 0.48, 2.16, -0.10]], 0.048); ball(0.058, ox + sd * 0.49, 2.22, -0.11, 1.25);
        if (woman) {
          tube([[ox - sd * 0.18, 1.40, 0], [ox - sd * 0.36, 1.52, -0.12], [ox - sd * 0.52, 1.68, -0.22]], 0.044);
          for (let k = 0; k < 12; k++) ball(0.064, ox - sd * 0.55 + Math.cos(k * 0.7) * 0.09, 1.72 + (k % 4) * 0.048, -0.24 + Math.sin(k * 0.7) * 0.075);
        } else {
          tube([[ox - sd * 0.2, 1.43, 0], [ox - sd * 0.34, 1.72, -0.06], [ox - sd * 0.42, 2.02, -0.10]], 0.048);
        }
      }
      FT[id].top = 36; FT[id].note = 'Monumen Selamat Datang (Edhi Sunarso & Henk Ngantung, 1962): voetstuk pilar kembar travertine bercelahan vertikal terbuka 24 m ber-sorot amber malam + lengan lampu sorot + patung perunggu sepasang 7,8 m menghadap utara ke Monas.'; }
    else if (/Arjuna Wijaya/.test(n)) {
      /* Patung Arjuna Wijaya / Patung Kuda (Nyoman Nuarta, 1987): umpak air terjun bertingkat + 8 kuda perunggu menerjang (2 barisan × 4) + kereta perang beroda jari-jari + Kresna & Arjuna membidik panah */
      const rot = 0.3, P = (g, k) => add(g, k, id, x, z, rot);
      P(new THREE.LatheGeometry([V2(0, 0), V2(8.8, 0), V2(8.8, 0.55), V2(8.2, 0.72), V2(8.2, 1.15), V2(7.6, 1.25), V2(0, 1.25)], 28).scale(1.15, 1, 0.52), 's'); // kolam batu bertingkat
      P(new THREE.BoxGeometry(13.8, 1.35, 4.4).translate(0.2, 1.85, 0), 's'); // tumpuan batu utama
      P(new THREE.BoxGeometry(14.3, 0.28, 4.9).translate(0.2, 2.6, 0), 's'); // koping atas tumpuan
      const Y = 2.74;
      /* 8 ekor kuda perunggu dinamis dalam 2 barisan terhuyung (depan & belakang, masing-masing 4 sejajar) */
      for (let k = 0; k < 8; k++) {
        const row = k < 4 ? 0 : 1, lane = (k % 4) - 1.5;
        const hx = -3.8 + row * 2.55 + Math.abs(lane) * 0.35, hz = lane * 1.15, hy = Y + (row === 0 ? 0.35 : 0.12) + (k % 2) * 0.14;
        P(ORN.horse(0.92, k * 0.95).translate(hx, hy, hz), 'b');
      }
      /* kereta perang Mahabharata beroda jari-jari 8 + gandaran + Kresna & Arjuna */
      const cx0 = 3.85;
      P(new THREE.BoxGeometry(3.2, 0.32, 2.3).translate(cx0, Y + 1.15, 0), 'b'); // dek kereta
      P(new THREE.LatheGeometry([V2(1.1, 0), V2(1.25, 0.55), V2(1.48, 1.35), V2(1.28, 1.5)], 14, -Math.PI * 0.65, Math.PI * 1.3).rotateY(-Math.PI / 2).scale(1.2, 1, 0.9).translate(cx0 - 0.1, Y + 1.25, 0), 'b'); // dinding lengkung depan kereta
      P(new THREE.CylinderGeometry(0.1, 0.1, 2.9, 8).rotateX(Math.PI / 2).translate(cx0 + 0.2, Y + 1.15, 0), 'b'); // as roda
      for (const sd of [-1, 1]) {
        const wz = sd * 1.48;
        P(new THREE.TorusGeometry(1.12, 0.1, 6, 18).translate(cx0 + 0.2, Y + 1.15, wz), 'b');
        P(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 8).rotateX(Math.PI / 2).translate(cx0 + 0.2, Y + 1.15, wz), 'b');
        for (let sp = 0; sp < 8; sp++) { const a = sp * Math.PI / 4; P(new THREE.BoxGeometry(0.06, 2.15, 0.06).rotateZ(a).translate(cx0 + 0.2, Y + 1.15, wz), 'b'); }
        /* kendali tali kekang dari kereta ke kuda */
        P(new THREE.TubeGeometry(new THREE.LineCurve3(V3(cx0 - 0.9, Y + 2.8, sd * 0.4), V3(-3.8, Y + 2.2, sd * 1.4)), 3, 0.04, 5), 'b');
      }
      /* figur Kresna (kusir depan) & Arjuna (pemanah belakang dengan busur melengkung) */
      for (const [fx, fz, hFig, bow] of [[cx0 - 0.6, 0.25, 2.15, false], [cx0 + 0.55, -0.2, 2.35, true]]) {
        P(new THREE.LatheGeometry([V2(0.01, 0), V2(0.28, 0), V2(0.24, 0.9), V2(0.32, 1.45), V2(0.14, 1.65), V2(0.18, 1.92), V2(0.12, 2.25), V2(0.01, 2.45)].map(p => p.multiplyScalar(hFig / 2.2)), 10).translate(fx, Y + 1.35, fz), 'b');
        if (bow) P(new THREE.TorusGeometry(1.15, 0.06, 6, 14, Math.PI * 1.15).rotateZ(Math.PI * 0.42).translate(fx - 0.75, Y + 2.85, fz), 'b');
      }
      FT[id].top = 11; FT[id].note = 'Patung Arjuna Wijaya / Patung Kuda (Nyoman Nuarta, 1987): 8 kuda perunggu menerjang menarik kereta perang Kresna & Arjuna di atas kolam bertingkat.'; }
    else if (/Tugu Jam/.test(n)) {
      /* Tugu Jam Thamrin: umpak oktagonal bertingkat + batang menara beralur Art-Deco + ruang jam 4 sisi berbingkai lingkaran + mahkota lentera */
      const P = (g, k) => add(g, k, id, x, z);
      P(new THREE.LatheGeometry([V2(0, 0), V2(2.4, 0), V2(2.4, 0.45), V2(1.95, 0.65), V2(1.85, 1.4), V2(1.45, 1.75), V2(0, 1.75)], 8).rotateY(Math.PI / 8), 's');
      P(new THREE.CylinderGeometry(0.95, 1.18, 9.2, 8).rotateY(Math.PI / 8).translate(0, 1.75 + 4.6, 0), 's');
      for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; P(new THREE.BoxGeometry(0.16, 9.0, 0.24).rotateY(-a).translate(Math.cos(a) * 1.08, 6.3, Math.sin(a) * 1.08), 's'); }
      P(new THREE.LatheGeometry([V2(0.95, 0), V2(1.55, 0.35), V2(1.55, 0.65), V2(1.38, 0.75)], 8).rotateY(Math.PI / 8).translate(0, 10.7, 0), 's');
      P(new THREE.BoxGeometry(2.45, 2.55, 2.45).translate(0, 12.6, 0), 's');
      /* 4 wajah jam lingkaran di keempat sisi mata angin (dial terang + bezel perunggu + jarum) */
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, ox = Math.sin(a) * 1.26, oz = Math.cos(a) * 1.26;
        P(new THREE.CylinderGeometry(0.88, 0.88, 0.14, 20).rotateX(Math.PI / 2).rotateY(a).translate(ox, 12.65, oz), 's');
        P(new THREE.TorusGeometry(0.9, 0.1, 6, 20).rotateY(a).translate(ox, 12.65, oz), 'b');
        P(new THREE.BoxGeometry(0.08, 0.62, 0.08).rotateY(a).translate(ox + Math.sin(a) * 0.08, 12.88, oz + Math.cos(a) * 0.08), 'b');
        P(new THREE.BoxGeometry(0.48, 0.08, 0.08).rotateY(a).translate(ox + Math.sin(a) * 0.08 + Math.cos(a) * 0.18, 12.65, oz + Math.cos(a) * 0.08 - Math.sin(a) * 0.18), 'b');
      }
      P(new THREE.LatheGeometry([V2(0, 0), V2(1.55, 0), V2(1.45, 0.35), V2(0.95, 0.65), V2(0.85, 1.35), V2(0.22, 2.15), V2(0.04, 3.2)], 8).rotateY(Math.PI / 8).translate(0, 13.85, 0), 'b');
      FT[id].top = 18; FT[id].note = 'Tugu Jam Thamrin: menara jam beralur Art-Deco dengan 4 dial jam lingkaran di keempat sisi dan puncak lentera bertingkat.'; }
    else {
      /* monumen bernama lainnya: umpak oktagonal berprofil + plakat perunggu + obelisk/figur beralur + mahkota puncak */
      const P = (g, k) => add(g, k, id, x, z);
      P(new THREE.LatheGeometry([V2(0, 0), V2(2.05, 0), V2(2.05, 0.42), V2(1.65, 0.6), V2(1.55, 2.6), V2(1.75, 2.85), V2(1.75, 3.1), V2(0, 3.1)], 8).rotateY(Math.PI / 8), 's');
      P(new THREE.BoxGeometry(0.9, 0.55, 0.12).translate(0, 1.7, 1.56), 'b');
      P(new THREE.LatheGeometry([V2(0, 0), V2(0.68, 0), V2(0.54, 0.8), V2(0.48, 1.9), V2(0.58, 2.35), V2(0.28, 2.85), V2(0.32, 3.2), V2(0.01, 3.6)], 12).translate(0, 3.1, 0), 'b');
      FT[id].top = 9.5; } }
  for (const [k, mat] of [['b', bronze], ['s', stoneM]]) if (geo[k].length) { const m = new THREE.Mesh(mergeGeometries(geo[k].map(g => { g.computeVertexNormals(); return g; })), mat); m.castShadow = m.receiveShadow = true; scene.add(m); PICK.push(m); }
}

/* ---------- air mancur (polygon + node OSM): kolam + semburan balistik ---------- */
const JET_SPEC = [], JET_ARR = [];
if (ctx.state.HI) for (const [rg, n] of [[8, 420], [17, 700], [27, 900], [37, 1100]]) JET_SPEC.push([ctx.state.HI.c[0], ctx.state.HI.c[1], rg, n, 0.42]); /* kolam Ø100 m (Pemprov DKI via Kompas): cincin semburan konsentris mengelilingi tugu (renovasi 2002); jumlah & tinggi tiap cincin = ilustrasi */
if (ctx.state.MONAS?.pools) for (const [px, pz] of ctx.state.MONAS.pools) JET_SPEC.push([px, pz, 2.4, 150, 0.52]); /* semburan pancuran di 4 Kolam Refleksi Monas */
if (ctx.state.JAKSEL_FOUNTAINS) for (const jf of ctx.state.JAKSEL_FOUNTAINS) JET_SPEC.push(jf); /* semburan air mancur Bundaran Senayan */
{
  const Bw = new Buckets(); const F = DX.fount || { n: [], p: [] };
  for (const f of F.p) { const r = orient([pts2(f.r)])[0], A = Math.abs(areaR(r)), c = centroid(r); if (ctx.state.HI && Math.hypot(c[0] - ctx.state.HI.c[0], c[1] - ctx.state.HI.c[1]) < 40) continue;
    const id = addFeat('w', { n: f.n || 'Air mancur', t: 'fountain', w: '', id: '' }, c, 6); FT[id].ring = r; FT[id].note = 'Kolam dari poligon amenity=fountain OSM; pola semburan adalah ilustrasi.';
    { const inn = insetRing(r, Math.min(0.55, Math.sqrt(A) * 0.06)); /* kolam = bibir batu (dinding luar + koping + dinding dalam), air turun di bawah bibir; dulu poligon rata = "kotak" */
      if (inn) { LMK.put(stoneLM, LK.ext([r, inn.slice().reverse()], 0, 0.62), id); Bw.add('f', flatPoly([inn], 0.4, id)); } else Bw.add('f', flatPoly([r], 0.38, id));
      /* air mancur bertingkat (lathe): umpak, mangkuk bawah lebar, tiang, mangkuk atas, puncak. Kolam besar (> 2 500 m²) tetap pola semburan saja */
      if (A > 18 && A < 700 && inRing(c[0], c[1], r)) { const R = Math.min(3.4, Math.sqrt(A) * 0.17), V = (a, b) => new THREE.Vector2(a * R, b);
        const prof = [V(0.01, 0.38), V(0.34, 0.38), V(0.3, 0.75), V(0.14, 1.0), V(0.13, 1.55), V(0.55, 1.68), V(0.95, 1.82), V(1.0, 1.98), V(0.92, 2.02), V(0.3, 1.9), V(0.09, 1.92), V(0.08, 2.6), V(0.38, 2.72), V(0.46, 2.86), V(0.4, 2.9), V(0.08, 2.82), V(0.06, 3.3), V(0.13, 3.42), V(0.01, 3.8)];
        LMK.put(stoneLM, new THREE.LatheGeometry(prof, 28).translate(c[0], 0, c[1]), id); Bw.add('f', flatPoly([Array.from({ length: 24 }, (_, i) => [c[0] + Math.cos(-i / 24 * 6.283) * R * 0.9, c[1] + Math.sin(-i / 24 * 6.283) * R * 0.9])], 1.93, id)); } }
    /* kolam besar (≥ 700 m², mis. Pesona Monas 80×45 m): semburan menari = barisan nozel sepanjang sumbu utama kolam,
       tiap 1,1 m di tiga baris, diarahkan oleh jetArr (tengah vertikal-tiap, tepi menyilang). Kolam kecil: cincin generik */
    if (A > 700) { const o = LK.obbOf(r), uu = [], vv = []; r.forEach(([x, z]) => { uu.push((x - o.cx) * o.u[0] + (z - o.cz) * o.u[1]); vv.push((x - o.cx) * o.v[0] + (z - o.cz) * o.v[1]); });
      const u0 = Math.min(...uu), u1 = Math.max(...uu), v0 = Math.min(...vv), v1 = Math.max(...vv); let ux = u0, L = 0; for (let u = u0 + 1.2; u < u1 - 1.2; u += 1.1) { let w0 = 1e9, w1 = -1e9;
        for (let k = 0; k < r.length; k++) { const a = r[k], b = r[(k + 1) % r.length], ua = (a[0] - o.cx) * o.u[0] + (a[1] - o.cz) * o.u[1], ub = (b[0] - o.cx) * o.u[0] + (b[1] - o.cz) * o.u[1];
          if ((ua - u) * (ub - u) > 0) continue; const va = (a[0] - o.cx) * o.v[0] + (a[1] - o.cz) * o.v[1], vb = (b[0] - o.cx) * o.v[0] + (b[1] - o.cz) * o.v[1], vi = va + (vb - va) * (u - ua) / (ub - ua || 1);
          w0 = Math.min(w0, vi); w1 = Math.max(w1, vi); }
        if (w1 - w0 < 4) continue; for (const [vf, st] of [[0.1, 0], [0.5, 1], [0.9, 0]]) { const v = w0 + (w1 - w0) * vf, P = o.P(u, v);
          if (inRing(P[0], P[1], r)) JET_ARR.push([P[0], P[1], st, (st ? u / 4.7 : u / 1.9) % 1]); } L = u - ux; ux = u; } }
    else if (A > 25) JET_SPEC.push([c[0], c[1], Math.min(Math.sqrt(A) * 0.3, 16), Math.min(700, 60 + A * 0.6), 0.38]); }
  for (const [x2, z2] of F.n) { const x = x2 * Qd, z = z2 * Qd; if (ctx.state.HI && Math.hypot(x - ctx.state.HI.c[0], z - ctx.state.HI.c[1]) < 60) continue; const ring = Array.from({ length: 16 }, (_, i) => [x + Math.cos(i / 16 * 6.283) * 2.6, z + Math.sin(i / 16 * 6.283) * 2.6]);
    LMK.put(stoneLM, LK.ext([ring, ring.map(([px, pz]) => [x + (px - x) * 0.82, z + (pz - z) * 0.82]).reverse()], 0, 0.62), -1); LMK.put(stoneLM, LK.cyl(x, z, 0, 0.9, 0.35, 0.28, 10), -1);
    Bw.add('f', flatPoly([ring.map(([px, pz]) => [x + (px - x) * 0.82, z + (pz - z) * 0.82])], 0.4, -1)); JET_SPEC.push([x, z, 1.2, 60, 0.4]); }
  /* waduk/situ/kolam (natural=water): tanggul beton 0,6 m di tepi, air di bawah bibir */
  const _pondWallBot = (ctx.terrain && ctx.terrain.mode !== 'flat') ? -1.35 : 0;
  for (const rings of WATERP) { const r = rings[0], A = Math.abs(areaR(r)); if (A > 60000 || A < 30 || rings.idSkip) continue; const inn = insetRing(r, A > 4000 ? 1.2 : 0.5); if (inn) LMK.put(stoneLM, LK.ext([r, inn.slice().reverse()], _pondWallBot, 0.42), -1); }
  LMK.flush(); Bw.flush(waterMat, { keepForPicking: true }).forEach(m => PICK.push(m));
}

/* ---------- AIR MANCUR MENARI MONAS (Pesona Monas, kolam 80×45 m di Silang Monas Barat; dibuka 2005, diperbarui 2017):
   tribun penonton beton bertangga di ujung kolam yang membelakangi Monas, pagar besi 1,1 m mengelilingi kolam (himbauan petugas:
   pagar beraliran listrik saat pertunjukan), papan nama di atas dinding belakang tribun. Footprint kolam dari OSM;
   undakan, pagar & papan nama = interpretasi foto ---------- */
{ const WA = REC.a.find(a => a.id === 'w1155592733'), FP = (DX.fount?.p || []).find(f => f.n === 'Taman Air Mancur Pesona Monas');
  if (WA && FP) {
    const { frame, obbOf, box, cyl, edges } = LK, ring = orient([pts2(FP.r)])[0], o = obbOf(ring);
    const uv = ring.map(([x, z]) => [(x - o.cx) * o.u[0] + (z - o.cz) * o.u[1], (x - o.cx) * o.v[0] + (z - o.cz) * o.v[1]]);
    const u0 = Math.min(...uv.map(q => q[0])), u1 = Math.max(...uv.map(q => q[0])), v0 = Math.min(...uv.map(q => q[1])), v1 = Math.max(...uv.map(q => q[1])), vc = (v0 + v1) / 2;
    const CONC = [], IRON = [], STONE2 = [];
    /* ujung tribun = ujung yang lebih jauh dari Monas */
    const M = ctx.state.MONAS ? ctx.state.MONAS.c : [0, -908], [xA, zA] = o.P(u0, vc), [xB, zB] = o.P(u1, vc);
    const ue = Math.hypot(xA - M[0], zA - M[1]) > Math.hypot(xB - M[0], zB - M[1]) ? u0 : u1, dir = ue === u0 ? -1 : 1;
    /* tribun: 4 undakan beton menaik menjauhi kolam (kedalaman 1,15 m per baris, naik 0,45 m), platform atas 2,4 m,
       panjang mengikuti lebar kolam minus 4 m, dinding pipi di kedua ujung */
    const TRL = (v1 - v0) - 4, ROWS = 4;
    for (let i = 0; i < ROWS; i++) { const du = ue + dir * (1.2 + i * 1.15 + 0.575), h = 0.35 + i * 0.45;
      CONC.push(box(frame(...o.P(du, vc), Math.atan2(o.u[1] * dir, o.u[0] * dir)), 0, 0, 0, 1.15, h, TRL)); }
    { const duT = ue + dir * (1.2 + ROWS * 1.15 + 1.2), hT = 0.35 + ROWS * 0.45;
      CONC.push(box(frame(...o.P(duT, vc), Math.atan2(o.u[1] * dir, o.u[0] * dir)), 0, 0, 0, 2.4, hT, TRL));
      for (const sd of [-1, 1]) CONC.push(box(frame(...o.P(duT - dir * 2, vc + sd * TRL / 2), Math.atan2(o.u[1] * dir, o.u[0] * dir)), 0, sd * 0.45, 0, 8.2, hT, 0.9));
      /* papan nama di dinding belakang platform: panel biru TJ + strip putih */
      const frB = frame(...o.P(duT + dir * 1.35, vc), Math.atan2(o.u[1] * dir, o.u[0] * dir));
      CONC.push(box(frB, 0, 0, hT, 1.6, 1.1, 12)); }
    /* pagar besi keliling kolam: tiang 1,1 m tiap 3 m di offset 1,3 m dari bibir + 2 rel horizontal; jeruji tipis tiap 0,55 m */
    for (const e of edges(ring, 2)) { const fr = e.fr, ox = e.n[0] * 1.3, oz = e.n[1] * 1.3;
      for (let u = 0; u <= e.l; u += 3) { const q = fr.P(u, 0); IRON.push(cyl(q[0] + ox, q[1] + oz, 0.12, 1.1, 0.05, 0.05, 6)); }
      for (let u = 0.3; u < e.l; u += 0.55) IRON.push(box(fr, u - 0.275, -1.3, 0.3, 0.03, 0.85, 0.03));
      for (const yy of [0.42, 1.14]) IRON.push(box(fr, e.l / 2, -1.3, yy, e.l, 0.05, 0.05)); }
    /* lampu sorot RGBW di 4 sudut area (koreografi malam): tiang 4 m + kepala */
    for (const [du, dv] of [[u0 - 3, v0 - 3], [u0 - 3, v1 + 3], [u1 + 3, v0 - 3], [u1 + 3, v1 + 3]]) { const q = o.P(du, dv);
      IRON.push(cyl(q[0], q[1], 0.12, 4, 0.08, 0.06, 8)); IRON.push(box(frame(q[0], q[1], Math.atan2(o.v[1], o.v[0])), 0, 0, 4.1, 0.5, 0.3, 0.3)); }
    const concM = patch(new THREE.MeshStandardMaterial({ color: 0xbdb7ab, roughness: 0.85 }), 'tribunM', hoverable);
    const ironM = patch(new THREE.MeshStandardMaterial({ color: 0x1c2024, roughness: 0.45, metalness: 0.65 }), 'ironLM');
    if (CONC.length) { const m = new THREE.Mesh(mergeGeometries(CONC.map(g => { g.deleteAttribute('uv'); return g; })), concM); m.castShadow = m.receiveShadow = true; scene.add(m); PICK.push(m); }
    if (IRON.length) { const m = new THREE.Mesh(mergeGeometries(IRON.map(g => { g.deleteAttribute('uv'); return g; })), ironM); m.castShadow = true; m.receiveShadow = true; scene.add(m); }
    window.__pesona = { tribRows: ROWS, fenceParts: IRON.length, jets: JET_ARR.length };
  } }

/* ---------- rumput instanced di sekitar kamera (masker hijau, ditekuk angin) ---------- */
/* [GRASS v2] RUMPUN BER-JANGKAR DUNIA (nested stochastic grid):
   Dulu: posisi helai = pusat layar (snap 4 m) + offset acak per id, sebaran ikut skala zoom -> tiap pan 4 m SELURUH rumput melompat ke posisi
   baru & saat zoom rumput "berenang"; anggaran 5–22 rb helai disebar rata ke seluruh layar lalu dibuang di non-hijau -> nyaris tak terlihat.
   Sekarang: instance = sel grid DUNIA berukuran c0·2^L (L dipilih dari luas jejak layar / anggaran). Posisi rumpun = hash sel level 0 hasil turun
   quadtree deterministik dari sel level L, sehingga himpunan level kasar ⊂ level halus: saat zoom-in rumpun lama DIAM, rumpun baru tumbuh dari 0
   (fraksi level), saat pan sel yang sama selalu memberi posisi yang sama. Tiap instance = rumpun 12 helai (sebaran bunga matahari). */
const GRASS_K = 6, grassGeo = new THREE.InstancedBufferGeometry();
{ const P = [], B = [], I = []; const segs = 2, vpb = (segs + 1) * 2;
  for (let b = 0; b < GRASS_K; b++) { const r = Math.sqrt((b + 0.5) / GRASS_K), th = b * 2.39996;
    for (let i = 0; i <= segs; i++) { const y = i / segs; P.push(-0.5, y, 0, 0.5, y, 0); B.push(r * Math.cos(th), r * Math.sin(th), b, r * Math.cos(th), r * Math.sin(th), b);
      if (i) { const a = b * vpb + (i - 1) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } }
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); grassGeo.setAttribute('aB', new THREE.Float32BufferAttribute(B, 3)); grassGeo.setIndex(I); grassGeo.instanceCount = 0; }
const grassU = { uGC: { value: new THREE.Vector3() }, uGS: { value: new THREE.Vector2(140, 140) }, uGH: { value: 0 }, uGW: { value: 0.09 }, uGXZ: { value: new THREE.Vector2(1, 0) }, uGFW: { value: new THREE.Vector2(0, 1) },
  /* uGL = (ukuran sel kontinu m, fraksi level t, level L, c0); uGO = (sel asal x, z di level L, jumlah sel nx, nz) */
  uGL: { value: new THREE.Vector4(1, 0, 0, 0.5) }, uGO: { value: new THREE.Vector4(0, 0, 1, 1) } };
const fogU = THREE.UniformsLib.fog;
const grassMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, fog: true, defines: { NO_VOL: "" }, uniforms: { ...U, ...grassU, ...THREE.UniformsUtils.clone(fogU) },
  vertexShader: `${GLSL_COMMON} uniform vec3 uGC; uniform vec2 uGS; uniform float uGH; uniform float uGW; uniform vec2 uGXZ; uniform vec2 uGFW; uniform vec4 uGL; uniform vec4 uGO; attribute vec3 aB; varying float vT; varying vec3 vCol; varying float vAO; varying float vGs; varying float vSh; varying float vWetG;
    #include <fog_pars_vertex>
    uint gPcg(uint v){ uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
    float gH(vec2 c, float lev, float salt){ uvec2 u = uvec2(ivec2(c) + 32768); return float(gPcg(u.x ^ gPcg(u.y ^ gPcg(uint(lev) * 131u + uint(salt) + 1u)))) * (1.0 / 4294967295.0); }
    vec2 gChild(vec2 c, float lev){ return c * 2.0 + vec2(step(0.5, gH(c, lev, 1.0)), step(0.5, gH(c, lev, 2.0))); }
    void main(){ float id = float(gl_InstanceID);
      float ix = mod(id, uGO.z), iz = floor(id / uGO.z), L = uGL.z;
      if (iz >= uGO.w || uGH < 0.005) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec2 cell = uGO.xy + vec2(ix, iz);
      /* rumpun "lama" = anak terpilih induknya di level L+1 (tetap ada saat zoom out); rumpun baru tumbuh menurut fraksi level */
      float isOld = all(equal(gChild(floor(cell * 0.5), L + 1.0), cell)) ? 1.0 : 0.0;
      float alpha = max(isOld, smoothstep(0.0, 1.0, uGL.y));
      if (alpha < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec2 fc = cell; for (int k = 0; k < 14; k++) { if (float(k) >= L) break; fc = gChild(fc, L - float(k)); }
      vec2 wc = (fc + 0.15 + 0.7 * vec2(gH(fc, 0.0, 3.0), gH(fc, 0.0, 4.0))) * uGL.w;
      /* tepi jejak layar (sedikit di luar layar) -> rumpun mengecil halus, evaluasi per-rumpun sebelum lookup tekstur! */
      vec2 rel = wc - uGC.xz; float lx = abs(dot(rel, uGXZ)) / max(uGS.x * 0.5, 1.0), lz = abs(dot(rel, uGFW)) / max(uGS.y * 0.5, 1.0);
      float edge = (1.0 - smoothstep(0.92, 1.0, lx)) * (1.0 - smoothstep(0.92, 1.0, lz));
      vec2 uvm = mapUV(vec3(wc.x, 0.0, wc.y));
      if (edge < 0.02 || uvm.x < 0.002 || uvm.x > 0.998 || uvm.y < 0.002 || uvm.y > 0.998) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float m = textureLod(uGreenTex, uvm, 0.0).r;
      if (m < 0.90) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      float bi = aB.z, cr = uGL.x * 0.46 * (0.75 + 0.5 * gH(fc, 0.0, 6.0));
      vec2 wp = wc + aB.xy * cr;
      float bs = gH(fc, 0.0, 10.0 + bi), cs = gH(fc, 0.0, 7.0);
      float h = (0.20 + 0.34 * bs) * (0.8 + 0.4 * cs) * uGH * smoothstep(0.90, 0.98, m) * edge * alpha * (1.0 + uCel * 0.45);
      float ang = gH(fc, 0.0, 30.0 + bi) * 6.2831; vec2 dir = vec2(cos(ang), sin(ang)); id = bs * 97.0 + cs * 31.0;
      float y = position.y; float wdt = uGW * (1.0 - y * 0.9) * (1.0 + uCel * 0.95);
      /* Evaluasi angin, gust, AO, kelembapan, & bayangan per-rumpun (wc): fase monoton uWindPh.z + adveksi kontinu uWindAdv.xy! */
      vec2 W = windAt(wc, uTime) + pushAt(wc); float Wm = length(W);
      vec2 Ws = W / (1.0 + 0.25 * Wm); float Wms = length(Ws);
      vec2 Wp = vec2(-Ws.y, Ws.x);
      float gs = gustAt(wc, uTime);
      vec2 gq = wc - uWindAdv.xy;
      float waveG = smoothstep(0.40, 0.92, 0.5 + 0.5 * sin(gq.x * 0.048 + gq.y * 0.036));
      vGs = mix(gs, max(gs, waveG * uWindMeta.y), uCel);
      float flut = sin(uWindPh.z * 1.05 + id * 0.35 + gq.x * 0.18 + gq.y * 0.14) * (0.015 + 0.12 * Wms);
      vec3 transformed = vec3(wp.x, 0.13, wp.y) + vec3(dir.x, 0.0, dir.y) * position.x * wdt + vec3(0.0, y * h, 0.0);
      {
        vec4 _eG = textureLod(uEnvSdfTex, uvm, 0.0);
        float _dR = _eG.r * 32.0, _sG = (_eG.g - 0.5) * 48.0, _dW = _eG.b * 32.0;
        float _tEnv = smoothstep(-6.0, -22.0, _sG) * smoothstep(8.5, 16.5, _dR) * smoothstep(5.5, 12.0, _dW);
        if (_tEnv > 0.001) {
          float _tH = _tEnv * (0.12 + 0.38 * (0.5 + 0.5 * sin(wp.x * 0.047 + wp.y * 0.031) * cos(wp.x * 0.029 - wp.y * 0.053)) + 0.16 * (0.5 + 0.5 * sin(wp.x * 0.091 - wp.y * 0.077)));
          transformed.y += _tH;
        }
      }
      vec2 gDsp = (Ws * (0.48 + 0.24 * uCel * waveG) + Wp * flut) * y * y * h;
      transformed.xz += gDsp;
      transformed.y -= dot(gDsp, gDsp) / max(2.0 * h, 0.25);
      vT = y; vAO = textureLod(uAOTex, uvm, 0.0).r; vWetG = wetAt(wc);
      /* Rumput 3D menerima bayangan nyata gedung & pohon via uHeightTex per-rumpun (skip saat malam penuh)! */
      vSh = uNight > 0.95 ? 0.0 : heightShadow(vec3(wc.x, 0.2, wc.y), uSunDir);
      vCol = mix(mix(vec3(0.32,0.48,0.22), vec3(0.47,0.58,0.26), hash11(id*9.7)), mix(vec3(0.24,0.52,0.22), vec3(0.56,0.78,0.24), hash11(id*9.7)), uCel);
      vec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
  fragmentShader: `${GLSL_COMMON} varying float vT; varying vec3 vCol; varying float vAO; varying float vGs; varying float vSh; varying float vWetG;
    #include <fog_pars_fragment>
    void main(){
      vec3 cReal = srgb(vCol) * mix(0.48, 1.15 + 0.22 * clamp(vGs, 0.0, 1.0), vT);
      float celBand = step(0.42, vT + vGs * 0.28);
      vec3 cAnime = pow(vCol, vec3(2.0)) * mix(vec3(0.58, 0.78, 0.72), vec3(1.38, 1.44, 0.78), celBand);
      vec3 c = mix(cReal, cAnime, uCel);
      vec3 light = uAmbCol * mix(1.4, 2.0, uCel) * mix(0.68, 1.0, vAO) + uSunCol * max(uSunDir.y, 0.0) * 1.15 * vSh;
      gl_FragColor = vec4(c * light * mix(1.0, 0.70, vWetG), 1.0);
      #include <fog_fragment>
    }` });
const grass = new THREE.Mesh(grassGeo, grassMat); grass.frustumCulled = false; grass.layers.set(1); scene.add(grass);
// daun berguguran, terbawa angin
const fallGeo = new THREE.InstancedBufferGeometry(); fallGeo.copy(new THREE.PlaneGeometry(0.22, 0.16)); fallGeo.instanceCount = CFG.falling;
const fallMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { ...U, uGC: grassU.uGC, uGS: grassU.uGS, uGH: { value: 0 } },
  vertexShader: `${GLSL_COMMON} uniform vec3 uGC; uniform vec2 uGS; uniform float uGH; varying float vA; varying vec3 vCol;
    void main(){ float id = float(gl_InstanceID); float T = 9.0 + 5.0 * hash11(id*2.1); float tt = uTime / T + hash11(id*4.7); float cyc = floor(tt); float t = fract(tt) * T;
      vec2 rnd = vec2(hash11(id*1.7 + cyc*3.1), hash11(id*8.3 + cyc*1.9)); float B = exp2(ceil(log2(uGS.x * 1.4))); vec2 sp = uGC.xz + (fract(rnd - uGC.xz / B) - 0.5) * B;
      float m = textureLod(uGreenTex, mapUV(vec3(sp.x,0.0,sp.y)), 0.0).r;
      vec2 W = windAt(sp, uTime); float fallT = 6.0 + 2.0*hash11(id); float lg = gustAt(sp + W * t, uTime);
      /* hembusan menahan & mengangkat daun lalu melepasnya: jatuh tidak linear, ada fase naik di jalur hembusan */
      float y = max(0.15, 8.5 + 2.0*hash11(id*3.3) - t * 8.5 / fallT + lg * 3.2 * sin(3.1416 * clamp(t / fallT, 0.0, 1.0)));
      vec2 xz = sp + W * min(t, fallT) * 0.9 + vec2(sin(t*2.3 + id), cos(t*1.7 + id)) * 0.8;
      float a1 = uWindPh.z * (0.85 + 0.45 * hash11(id * 2.3)) + id, a2 = uWindPh.y * (1.15 + 0.35 * hash11(id * 5.1)) + id * 2.0;
      vec3 p = position; p = vec3(p.x*cos(a1) - p.y*sin(a1), p.x*sin(a1)*cos(a2) + p.y*cos(a1)*cos(a2), p.y*sin(a2));
      vA = m * uGH * (1.0 - smoothstep(T - 1.5, T, t)) * smoothstep(0.0, 0.5, t);
      vCol = mix(vec3(0.62,0.52,0.18), vec3(0.42,0.5,0.16), hash11(id*6.1));
      gl_Position = projectionMatrix * viewMatrix * vec4(vec3(xz.x, y, xz.y) + p, 1.0); }`,
  fragmentShader: `uniform vec3 uSunCol; uniform vec3 uAmbCol; varying float vA; varying vec3 vCol; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(pow(vCol, vec3(2.2)) * (uAmbCol + uSunCol*0.6), vA); }` });
const falling = new THREE.Mesh(fallGeo, fallMat); falling.frustumCulled = false; falling.layers.set(1); scene.add(falling);
/* debu: gumpal tipis terangkat dari jalan / tanah terbuka HANYA di dalam sel hembusan (dicek saat lahir), hanyut & mengembang,
   mati saat basah atau malam. Posisi lahir acak di sekitar fokus kamera; di atas atap ia tertutup oleh atap itu sendiri (depth test). */
const DUST_N = T3(70, 150, 220), dustGeo = new THREE.InstancedBufferGeometry(); dustGeo.copy(new THREE.PlaneGeometry(1, 1)); dustGeo.instanceCount = DUST_N;
const dustMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uGC: grassU.uGC, uGS: grassU.uGS, uDA: { value: 0 } },
  vertexShader: `${GLSL_COMMON} uniform vec3 uGC; uniform vec2 uGS; uniform float uDA; varying vec2 vUv; varying float vA; varying float vSd;
    void main(){ float id = float(gl_InstanceID); float T = 5.0 + 4.0 * hash11(id*1.9); float tt = uTime / T + hash11(id*5.3); float cyc = floor(tt); float t = fract(tt) * T;
      /* tertambat ke DUNIA: posisi lahir = kisi dunia berperiode B (B = pangkat 2 → hanya berubah di ambang zoom), dibungkus ke sekitar kamera. Dulu = kamera + acak → ikut bergeser saat pan (terbaca overlay) */
      float B = exp2(ceil(log2(max(uGS.x, uGS.y) * 1.5))); vec2 sp = uGC.xz + (fract(vec2(hash11(id*2.7 + cyc*1.3), hash11(id*6.1 + cyc*2.9)) - uGC.xz / B) - 0.5) * B;
      float t0 = uTime - t; float g = gustAt(sp, t0); vec2 W = windAt(sp, t0);
      float bare = 1.0 - textureLod(uGreenTex, mapUV(vec3(sp.x, 0.0, sp.y)), 0.0).r;
      float u = t / T; vec2 xz = sp + W * t * 2.2; float y = 0.4 + u * (2.0 + 4.0 * g);
      float R = (6.0 + 22.0 * u) * (0.7 + 0.6 * hash11(id*3.7)); /* selubung debu 6-28 m: skala yang terbaca dari zoom diorama */
      vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 p = vec3(xz.x, y, xz.y) + (rt * position.x + up * position.y) * R;
      vA = uDA * smoothstep(0.3, 0.85, g) * bare * smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.55, 1.0, u)) * (1.0 - uWet) * (1.0 - uNight);
      vUv = uv; vSd = hash11(id*9.1 + cyc); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
  fragmentShader: `${GLSL_COMMON} varying vec2 vUv; varying float vA; varying float vSd;
    void main(){ vec2 q = (vUv - 0.5) * 2.0; float r = length(q); float n = fbm(q * 2.2 + vSd * 17.0 + uTime * 0.15);
      float a = (1.0 - smoothstep(0.05, 1.0, r + (n - 0.5) * 0.8)) * vA * 0.2; if (a < 0.002) discard; /* smoothstep(e0>e1) = undefined di GLSL */
      vec3 c = pow(vec3(0.86, 0.79, 0.66), vec3(2.2)) * (uAmbCol * 1.9 + uSunCol * max(uSunDir.y, 0.0) * 1.5); /* debu menghambur cahaya: lebih terang dari tanah */
      gl_FragColor = vec4(c, a); }` });
const dust = new THREE.Mesh(dustGeo, dustMat); dust.frustumCulled = false; dust.layers.set(1); dust.renderOrder = 2; scene.add(dust);
/* partikel cahaya: serpih halus di udara (5-30 m) dalam kotak di sekitar fokus kamera, hanyut dengan angin. Tiap serpih berputar,
   jadi ia memantulkan matahari hanya sesaat (kilau pendek), DAN hanya kalau titiknya kena matahari: dicek ke shadow map matahari.
   Serpih di bayangan gedung atau pohon tidak terlihat sama sekali, jadi tidak ada selubung partikel rata di seluruh scene. */
const MOTE_N = T3(300, 650, 1000), moteGeo = new THREE.InstancedBufferGeometry(); moteGeo.copy(new THREE.PlaneGeometry(1, 1)); moteGeo.instanceCount = MOTE_N;
const moteMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, uGC: grassU.uGC, uGS: grassU.uGS, uMA: { value: 0 }, uPxM: { value: 0.05 }, uMoteK: { value: 0 }, uMStir: { value: new THREE.Vector3() } },
  vertexShader: `${GLSL_COMMON} uniform vec3 uGC; uniform vec2 uGS; uniform float uMA; uniform float uPxM; uniform float uMoteK; uniform vec3 uMStir; uniform sampler2D uShadowTex; uniform mat4 uShadowMat; varying vec2 vUv; varying float vA;
    float sDepth(vec4 v){ return dot(v, vec4(0.99609375, 0.003890991, 1.5199184e-5, 5.9604645e-8)); }
    void main(){ float id = float(gl_InstanceID); vec3 h = vec3(hash11(id*1.13), hash11(id*2.71 + 0.3), hash11(id*4.37 + 0.7));
      vec2 drift = uWindAdv.xy * (0.42 + 0.24 * h.z) + vec2(sin(uTime * 0.3 + id), cos(uTime * 0.23 + id * 1.7)) * 2.0;
      float B = exp2(ceil(log2(max(uGS.x, uGS.y) * 1.4))); vec2 xz = uGC.xz + (fract(h.xy + drift / B - uGC.xz / B) - 0.5) * B;
      /* golden hour: debu turun ke lapisan berkas (2-18 m) supaya berkilau tepat di dalam berkas cahaya */
      float y = mix(5.0 + 25.0 * h.z, 2.0 + 16.0 * h.z * h.z, uMoteK) + sin(uTime * 0.4 + id) * 1.5 + gustAt(xz, uTime) * 2.0;
      /* [I2] debu terseret & berputar oleh gerakan kamera (seperti udara tersibak), lalu tenang */
      xz += uMStir.xy * (0.6 + 0.8 * h.z) + uMStir.z * vec2(sin(id * 3.1 + uTime * 2.1), cos(id * 2.3 + uTime * 1.7)) * uPxM * (22.0 + 30.0 * h.x); y += uMStir.z * sin(id * 5.7 + uTime * 2.6) * uPxM * 14.0;
      vec3 wp = vec3(xz.x, y, xz.y);
      vec4 sc = uShadowMat * vec4(wp, 1.0); float lit = 0.0;
      if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) lit = step(sc.z - 0.002, sDepth(textureLod(uShadowTex, sc.xy, 0.0)));
      /* siang: kerlip jarang; golden hour: cahaya lembut terus-menerus + kerlip, diperkuat hamburan maju saat menatap ke arah Matahari */
      float glint = pow(max(0.0, sin(uTime * (1.3 + 2.5 * h.x) + id * 7.3)), mix(18.0, 4.0, uMoteK));
      float glow = glint * (1.0 - uMoteK * 0.55) + uMoteK * 0.35;
      vec3 toCam = normalize(cameraPosition - wp); if (isOrthographic) toCam = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
      float fwd = 1.0 + uMoteK * 2.2 * pow(max(dot(-toCam, normalize(uSunDir)), 0.0), 3.0);
      float sunK = mix(max(uSunDir.y, 0.0), 1.0, uMoteK);
      vA = uMA * lit * glow * fwd * sunK * (1.0 - uWet) * (1.0 - uNight) * (0.5 + 0.5 * h.y);
      vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      float S = max(0.09, uPxM * 2.4) * (1.0 + 0.4 * uMoteK);
      vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(wp + (rt * position.x + up * position.y) * S, 1.0); if (vA < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
  fragmentShader: `${GLSL_COMMON} varying vec2 vUv; varying float vA;
    void main(){ float r = length((vUv - 0.5) * 2.0); float a = pow(max(1.0 - r, 0.0), 2.2) * vA; if (a < 0.003) discard; gl_FragColor = vec4(uSunCol * vec3(1.0, 0.93, 0.8) * a * 1.6, 1.0); }` });
const motes = new THREE.Mesh(moteGeo, moteMat); motes.frustumCulled = false; motes.layers.set(1); motes.renderOrder = 4; scene.add(motes);

/* ---------- lampu jalan PJU Jakarta (tiang galvanis berflensa + lengan swan-neck menghadap jalan + kerucut cahaya volumetrik tersinkron sirkit!) ---------- */
const lampMat = patch(new THREE.MeshStandardMaterial({ color: 0x62676d, roughness: 0.44, metalness: 0.68 }), 'lamp', sh => {
  sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
    varying float vLampTier; varying float vLampY;`);
  sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
    vLampY = position.y;`);
  sh.vertexShader = rep(sh.vertexShader, '#include <color_vertex>', `#include <color_vertex>
    #ifdef USE_INSTANCING_COLOR
      vLampTier = instanceColor.r;
      vColor = vec3(1.0);
    #else
      vLampTier = 0.5;
    #endif`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
    varying float vLampTier; varying float vLampY;`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    {
      float _headMask = step(7.86, vLampY);
      if (_headMask > 0.5) {
        vec2 _pju = pjuCircuitState(vWPos.xz, uHour, vLampTier);
        vec3 _colTol  = vec3(0.94, 0.96, 1.00);
        vec3 _colArt  = mix(vec3(1.0, 0.30, 0.06), vec3(1.0, 0.78, 0.42), _pju.y);
        vec3 _colKamp = vec3(1.0, 0.75, 0.40);
        vec3 _lCol = vLampTier < 0.25 ? _colTol : (vLampTier < 0.75 ? _colArt : _colKamp);
        totalEmissiveRadiance += _lCol * (0.04 + 4.5 * _pju.x);
      }
    }`);
});
const lampGeo = mergeGeometries([
  new THREE.CylinderGeometry(0.17, 0.22, 0.42, 8).translate(0, 0.21, 0),
  new THREE.CylinderGeometry(0.072, 0.118, 7.65, 7).translate(0, 4.18, 0),
  new THREE.CylinderGeometry(0.048, 0.064, 0.92, 6).rotateZ(-0.82).translate(0.34, 7.98, 0),
  new THREE.CylinderGeometry(0.042, 0.048, 0.88, 6).rotateZ(-1.38).translate(0.98, 8.24, 0),
  new THREE.BoxGeometry(0.68, 0.14, 0.28).translate(1.42, 8.16, 0),
  new THREE.BoxGeometry(0.56, 0.06, 0.22).translate(1.42, 7.94, 0),
].map(g => { g.deleteAttribute('uv'); return g.toNonIndexed(); }));
const POLE_LAMPS = LAMPS.filter(lp => lp.length >= 4);
const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, Math.max(1, POLE_LAMPS.length));
{ const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sV = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
  POLE_LAMPS.forEach(([x, z, , yaw, tier = 0.5], i) => {
    const hSc = tier > 0.75 ? 0.74 : (tier < 0.25 ? 1.08 : 0.96);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    sV.set(1, hSc, 1);
    m.compose(new THREE.Vector3(x, 0.2, z), q, sV);
    lampMesh.setMatrixAt(i, m);
    col.setRGB(tier, hSc, 0);
    lampMesh.setColorAt(i, col);
  });
  if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true; }
lampMesh.castShadow = false; lampMesh.receiveShadow = true; lampMesh.computeBoundingSphere(); scene.add(lampMesh);
const lampChunks = chunkInstanced(lampMesh, 420);
if (ctx.MODS) {
  for (let li = 0; li < lampChunks.length; li++) {
    const lc = lampChunks[li], bs = lc.boundingSphere;
    lc.matrixAutoUpdate = false; lc.updateMatrix();
    lc.visible = false;
    lc.userData = { minZ: 2.25, c: [bs ? bs.center.x : 0, bs ? bs.center.z : 0], cell: 420, unit: 'lampPole', cast: false, castZ: 99 };
    ctx.MODS.push(lc);
  }
}

/* Kerucut cahaya PJU volumetrik lembut: sinkron 100% dengan pjuCircuitState(xz, uHour, tier), menguat saat hujan/kabut malam! */
const lampConeGeo = new THREE.CylinderGeometry(0.20, 3.35, 7.72, 12, 1, true).translate(1.42, 4.08, 0);
const lampConeMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { ...U },
  vertexShader: `${GLSL_COMMON}
    varying vec3 vWPos; varying vec3 vConeN; varying vec3 vConeV; varying float vConeY; varying float vTier;
    void main() {
      vConeY = clamp((position.y - 0.22) / 7.72, 0.0, 1.0);
      #ifdef USE_INSTANCING_COLOR
        vTier = instanceColor.r;
      #else
        vTier = 0.5;
      #endif
      vec4 wp = vec4(position, 1.0);
      vec3 wn = normal;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        wn = mat3(instanceMatrix) * wn;
      #endif
      wp = modelMatrix * wp;
      vWPos = wp.xyz;
      vConeN = normalize(mat3(modelMatrix) * wn);
      vConeV = isOrthographic ? uCamBack : normalize(cameraPosition - wp.xyz);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: `${GLSL_COMMON}
    varying vec3 vWPos; varying vec3 vConeN; varying vec3 vConeV; varying float vConeY; varying float vTier;
    vec2 _conePju(vec2 xz, float hr, float roadTier){
      float hh = hr < 12.0 ? hr + 24.0 : hr;
      vec2 fc = floor(xz / 135.0);
      float ch = hash12(fc * 1.73 + 11.4);
      float sh = hash12(floor(xz / 24.0) * 3.17 + 4.2);
      float baseOn = roadTier < 0.5 ? mix(17.58, 17.74, roadTier * 2.0) : mix(17.74, 17.88, (roadTier - 0.5) * 2.0);
      float tOn = baseOn + ch * 0.24 + sh * 0.04;
      float tOff = mix(29.88, 29.55, clamp(roadTier, 0.0, 1.0)) - ch * 0.20;
      float onK = smoothstep(tOn, tOn + 0.055, hh) * (1.0 - smoothstep(tOff, tOff + 0.065, hh));
      float warmK = smoothstep(tOn, tOn + 0.14, hh);
      return vec2(onK, warmK);
    }
    void main() {
      if (uCel > 0.5 || uZoom < 0.28) discard;
      vec2 _pju = _conePju(vWPos.xz, uHour, vTier);
      if (_pju.x < 0.005) discard;
      float edgeFade = pow(abs(dot(normalize(vConeN), normalize(vConeV))), 1.75);
      float vFade = smoothstep(0.0, 0.34, vConeY) * smoothstep(1.0, 0.88, vConeY) * (0.24 + 0.76 * pow(vConeY, 1.75));
      float zFade = smoothstep(0.28, 0.92, uZoom);
      vec3 _colTol  = vec3(0.90, 0.94, 1.00);
      vec3 _colArt  = mix(vec3(1.0, 0.32, 0.07), vec3(1.0, 0.74, 0.36), _pju.y);
      vec3 _colKamp = vec3(1.0, 0.72, 0.35);
      vec3 _c = vTier < 0.25 ? _colTol : (vTier < 0.75 ? _colArt : _colKamp);
      float haze = (0.095 + 0.095 * uWet + 0.045 * clamp(uSmog, 0.0, 1.2)) * _pju.x * zFade;
      float a = edgeFade * vFade * haze;
      if (a < 0.002) discard;
      gl_FragColor = vec4(_c * a, a);
    }`
});
const lampConeMesh = new THREE.InstancedMesh(lampConeGeo, lampConeMat, Math.max(1, POLE_LAMPS.length));
{ const m = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < POLE_LAMPS.length; i++) {
    lampMesh.getMatrixAt(i, m); lampConeMesh.setMatrixAt(i, m);
    if (lampMesh.instanceColor) { lampMesh.getColorAt(i, c); lampConeMesh.setColorAt(i, c); }
  }
  if (lampConeMesh.instanceColor) lampConeMesh.instanceColor.needsUpdate = true; }
lampConeMesh.castShadow = false; lampConeMesh.receiveShadow = false; lampConeMesh.renderOrder = 3; lampConeMesh.layers.set(1); lampConeMesh.computeBoundingSphere(); scene.add(lampConeMesh);
const LAMP_CONES = chunkInstanced(lampConeMesh, 420);
_vpM('props+lamps', _vpt);
window.__vegProf = _vp;

  Object.assign(ctx, {
    ATLAS_N, CELL, GRASS_K, JET_ARR, JET_SPEC, LAMP_CONES, SPEC, TGROUPS, TMAT, TREES, TREE_STATS, bronze, colorize, dust, dustMat, fallMat, falling, grass, grassGeo, grassU, leafAtlas, moteMat, motes, pathOf, stepFlags, updateTreeLOD
  });
}
