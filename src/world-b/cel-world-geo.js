import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createToonPrintMaterial } from './world-b-toon.js';

/* ============================================================================
   CEL-WORLD-GEO.JS — TRUE 3D GEOMETRIC WORLD RECONSTRUCTION (WORLD B)
   Bukan shader reskin di atas aset Realism! Modul ini MEREKONSTRUKSI ULANG
   geometri, proporsi, konstruksi karakter, pohon, kendaraan, KRL, awan 3D,
   uap kuliner 3D, pancuran 3D, & ornamen atap bergaya Ghibli × Wind Waker ×
   Tekkonkinkreet dari data OSM Jakarta Pusat yang sama.
   Dibangun LAZY saat pertama kali masuk Cel-World (0 beban di Realism!).
   ============================================================================ */

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintGeo(geo, rgb) {
  let g;
  if (geo.index) {
    g = geo.toNonIndexed();
    geo.dispose();
  } else {
    g = geo;
  }
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const c = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function mergeAndDispose(parts) {
  const merged = mergeGeometries(parts);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

/* Helper: kubah tajuk Ghibli terpahat (flat-bottomed scalloped cloud dome — BUKAN bola polos Play-Doh!) */
function scallopedDome(rx, ry, rz, lobes = 7, segU = 9, segV = 5) {
  const g = new THREE.SphereGeometry(1, Math.min(segU, 10), Math.min(segV, 5));
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const rHor = Math.hypot(x, z);
    /* tepi bawah dipipihkan tegas (khas kanopi Ghibli/Wind Waker) + lekukan lobus organik */
    const lobe = 1.0 + 0.14 * Math.cos(ang * lobes) * Math.pow(rHor, 0.8);
    const flatY = y < 0 ? y * 0.42 : Math.pow(y, 0.86);
    const flare = y < 0.15 ? 1.06 : 1.0 - Math.max(0, y - 0.5) * 0.08;
    pos.setXYZ(i, x * rx * lobe * flare, flatY * ry, z * rz * lobe * flare);
  }
  g.computeVertexNormals();
  /* SPHERICAL NORMAL TRANSFER (teknik Guilty Gear / Zelda BotW!): arahkan normal tajuk 78% radial keluar + agak ke atas
     supaya terminasi cel-shading jadi 1 kurva lukisan kuas mulus, NOL faset segitiga low-poly! */
  const norm = g.attributes.normal;
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i) / Math.max(rx, 0.1), (pos.getY(i) + ry * 0.25) / Math.max(ry, 0.1), pos.getZ(i) / Math.max(rz, 0.1)).normalize();
    n.set(norm.getX(i), norm.getY(i), norm.getZ(i)).lerp(v, 0.78).normalize();
    norm.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

/* ============================================================================
   1) RECONSTRUCTED GHIBLI / WIND WAKER TREES (6 DISTINCT SCULPTED ARCHETYPES!)
      Batang lengkung S tebal berakar melebar + mahkota bertingkat berlobus +
      animasi squash-and-stretch elastis saat tertiup angin!
   ============================================================================ */
function buildCelTreeGeos() {
  const mkArch = (seed, kind) => {
    const rnd = mulberry(seed);
    const parts = [];
    const bark = kind === 'palm' ? [0.46, 0.35, 0.31]
               : kind === 'bloom' ? [0.30, 0.22, 0.26]
               : [0.36, 0.27, 0.28];

    /* Batang ekspresif tebal meruncing dengan lengkungan S + akar melebar di dasar */
    const trunkH = kind === 'palm' ? 9.5 : kind === 'tall' ? 11.2 : kind === 'umbrella' ? 5.6 : kind === 'banana' ? 2.4 : 5.2;
    const baseR  = kind === 'umbrella' ? 0.82 : kind === 'palm' ? 0.34 : kind === 'banana' ? 0.28 : 0.56;
    const topR   = kind === 'palm' ? 0.20 : kind === 'tall' ? 0.22 : baseR * 0.44;
    const curve  = kind === 'palm' ? 1.45 : kind === 'tall' ? 0.25 : 0.65;
    const dirA   = rnd() * 6.28;
    const segs   = 6;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const sway = Math.sin(t * Math.PI * 1.15) * curve;
      pts.push(new THREE.Vector3(Math.cos(dirA) * sway, t * trunkH, Math.sin(dirA) * sway));
    }
    const curve3 = new THREE.CatmullRomCurve3(pts);
    const tg = new THREE.TubeGeometry(curve3, 8, 1, 7, false);
    const tp = tg.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const py = tp.getY(i), t = THREE.MathUtils.clamp(py / Math.max(trunkH, 0.5), 0, 1);
      const ctr = curve3.getPoint(t);
      const rad = THREE.MathUtils.lerp(baseR, topR, Math.pow(t, 0.65)) * (t < 0.18 ? (1.0 + (0.18 - t) * 2.4) : 1.0);
      tp.setXYZ(i, ctr.x + (tp.getX(i) - ctr.x) * rad, py, ctr.z + (tp.getZ(i) - ctr.z) * rad);
    }
    tg.computeVertexNormals();
    parts.push(paintGeo(tg, kind === 'banana' ? [0.36, 0.62, 0.22] : bark));

    const topP = curve3.getPoint(1);

    if (kind === 'broadA') {
      /* Varian 1: Pohon rimbun asimetris melengkung dengan 5 kubah berlobus datar-bawah */
      const pal = [[0.20, 0.34, 0.43], [0.29, 0.46, 0.52], [0.43, 0.59, 0.59], [0.64, 0.74, 0.73]];
      for (let b = 0; b < 3; b++) {
        const a = (b / 3) * 6.28 + rnd() * 0.6;
        const br = new THREE.CylinderGeometry(0.16, 0.28, 2.6, 6);
        br.rotateZ(-0.62); br.rotateY(-a);
        br.translate(topP.x + Math.cos(a) * 0.9, topP.y + 0.4, topP.z + Math.sin(a) * 0.9);
        parts.push(paintGeo(br, bark));
      }
      const tiers = [
        [0.2, 2.7, 0.1, 3.4, 2.0, 3.1, 7, pal[2]],
        [2.1, 1.4, 0.9, 2.6, 1.55, 2.4, 6, pal[1]],
        [-1.9, 1.7, -1.0, 2.5, 1.65, 2.3, 6, pal[1]],
        [0.3, 1.2, -2.0, 2.2, 1.45, 2.1, 5, pal[0]],
        [-0.8, 3.7, 0.6, 2.0, 1.35, 1.9, 5, pal[3]],
      ];
      for (const [ox, oy, oz, rx, ry, rz, lb, col] of tiers) {
        const d = scallopedDome(rx, ry, rz, lb, 12, 6);
        d.translate(topP.x + ox, topP.y + oy, topP.z + oz);
        parts.push(paintGeo(d, col));
      }
    } else if (kind === 'broadB') {
      /* Varian 2: Pohon cabang-ganda (twin-forked) bertingkat dua massa terpisah -> siluet organik tak seperti brokoli! */
      const pal = [[0.24, 0.39, 0.44], [0.35, 0.51, 0.51], [0.50, 0.64, 0.58], [0.72, 0.78, 0.73]];
      for (const [sd, hB, rx, ry] of [[1, 2.9, 2.9, 1.75], [-1, 1.8, 2.4, 1.45]]) {
        const br = new THREE.CylinderGeometry(0.16, 0.32, 3.4, 6);
        br.rotateZ(sd * 0.58);
        br.translate(topP.x - sd * 1.1, topP.y + 0.8, topP.z + sd * 0.4);
        parts.push(paintGeo(br, bark));
        const d1 = scallopedDome(rx, ry, rx * 0.9, 7, 12, 6);
        d1.translate(topP.x - sd * 2.1, topP.y + hB, topP.z + sd * 0.7);
        parts.push(paintGeo(d1, pal[sd > 0 ? 2 : 1]));
        const d2 = scallopedDome(rx * 0.72, ry * 0.75, rx * 0.68, 5, 10, 5);
        d2.translate(topP.x - sd * 1.6, topP.y + hB + 1.15, topP.z + sd * 0.3);
        parts.push(paintGeo(d2, pal[3]));
      }
      const dMid = scallopedDome(2.2, 1.4, 2.1, 6, 10, 5);
      dMid.translate(topP.x + 0.3, topP.y + 1.5, topP.z - 1.1);
      parts.push(paintGeo(dMid, pal[0]));
    } else if (kind === 'broadC') {
      /* Varian 3: Pohon ketapang/pinggir jalan ramping bertingkat 3 payung tipis (khas jalur kota Jakarta!) */
      const pal = [[0.19, 0.33, 0.42], [0.31, 0.47, 0.53], [0.47, 0.61, 0.62], [0.68, 0.77, 0.76]];
      const layers = [
        [0, 0.6, 0, 3.4, 1.15, 3.2, 8, pal[0]],
        [0.4, 2.3, -0.3, 2.8, 1.05, 2.6, 7, pal[1]],
        [-0.3, 3.9, 0.2, 2.1, 0.95, 2.0, 6, pal[2]],
        [0.1, 4.9, 0, 1.35, 0.75, 1.3, 5, pal[3]],
      ];
      for (const [ox, oy, oz, rx, ry, rz, lb, col] of layers) {
        const d = scallopedDome(rx, ry, rz, lb, 12, 5);
        d.translate(topP.x + ox, topP.y + oy, topP.z + oz);
        parts.push(paintGeo(d, col));
      }
    } else if (kind === 'umbrella' || kind === 'umbrellaB') {
      /* Trembesi / Beringin: 2 variasi payung Ligne Claire lebar asimetris */
      const pal = kind === 'umbrellaB'
        ? [[0.22, 0.37, 0.42], [0.34, 0.50, 0.50], [0.49, 0.63, 0.57], [0.70, 0.78, 0.72]]
        : [[0.18, 0.31, 0.40], [0.27, 0.44, 0.50], [0.41, 0.57, 0.58], [0.62, 0.72, 0.72]];
      const sX = kind === 'umbrellaB' ? -1 : 1;
      const tiers = [
        [0, 2.2, 0, 5.4, 1.95, 4.9, 9, pal[1]],
        [sX * 2.8, 1.3, 1.4, 3.5, 1.5, 3.1, 7, pal[0]],
        [-sX * 2.6, 1.5, -1.5, 3.3, 1.5, 3.2, 7, pal[0]],
        [sX * 0.7, 3.4, -0.5, 3.7, 1.6, 3.5, 7, pal[2]],
        [-sX * 0.6, 4.3, 0.5, 2.3, 1.15, 2.2, 6, pal[3]],
      ];
      for (const [ox, oy, oz, rx, ry, rz, lb, col] of tiers) {
        const d = scallopedDome(rx, ry, rz, lb, 14, 6);
        d.translate(topP.x + ox, topP.y + oy, topP.z + oz);
        parts.push(paintGeo(d, col));
      }
    } else if (kind === 'tall') {
      /* Glodokan Tiang: 4 susun kerucut berlobus vertikal biru-pinus & sage muted */
      const pal = [[0.18, 0.32, 0.41], [0.26, 0.43, 0.49], [0.38, 0.55, 0.56], [0.54, 0.67, 0.65]];
      for (let t = 0; t < 4; t++) {
        const yy = 2.8 + t * 2.35;
        const r0 = 2.1 - t * 0.36;
        const c = new THREE.ConeGeometry(r0, 3.2 - t * 0.25, 9, 2);
        const cp = c.attributes.position;
        for (let i = 0; i < cp.count; i++) {
          const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
          const a = Math.atan2(z, x);
          const fl = 1.0 + 0.12 * Math.cos(a * 5);
          cp.setXYZ(i, x * fl, y, z * fl);
        }
        c.computeVertexNormals();
        c.translate(topP.x * (yy / trunkH), yy, topP.z * (yy / trunkH));
        parts.push(paintGeo(c, pal[t]));
      }
    } else if (kind === 'palm') {
      /* Palem Raja Wind Waker: 7 bilah pelepah 3D melengkung tebal + 3 buah kelapa lucu! */
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * 6.28;
        const co = new THREE.IcosahedronGeometry(0.28, 1);
        co.translate(topP.x + Math.cos(a) * 0.34, topP.y - 0.35, topP.z + Math.sin(a) * 0.34);
        parts.push(paintGeo(co, [0.48, 0.30, 0.16]));
      }
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * 6.28 + rnd() * 0.25;
        const fLen = 3.2 + rnd() * 0.6;
        const fGeo = new THREE.BoxGeometry(fLen, 0.14, 0.82, 6, 1, 2);
        const fp = fGeo.attributes.position;
        for (let i = 0; i < fp.count; i++) {
          const x = fp.getX(i) + fLen * 0.5;
          const u = x / fLen;
          const archY = Math.sin(u * Math.PI * 0.78) * 1.15 - u * u * 1.55;
          const taperZ = fp.getZ(i) * Math.sin(Math.max(0.08, u) * Math.PI) * 1.15;
          fp.setXYZ(i, x, fp.getY(i) + archY, taperZ);
        }
        fGeo.computeVertexNormals();
        fGeo.rotateY(-a);
        fGeo.translate(topP.x, topP.y + 0.15, topP.z);
        parts.push(paintGeo(fGeo, k % 2 ? [0.29, 0.46, 0.50] : [0.44, 0.59, 0.57]));
      }
    } else if (kind === 'bloom' || kind === 'lilac') {
      /* Tabebuya Dusty Rose-Peach & Pohon Misty Periwinkle (persis pohon berkabut di tengah gambar referensi!) */
      const pal = kind === 'bloom'
        ? [[0.68, 0.45, 0.48], [0.83, 0.61, 0.58], [0.91, 0.75, 0.70], [0.95, 0.85, 0.80]]
        : [[0.47, 0.56, 0.66], [0.63, 0.72, 0.79], [0.76, 0.82, 0.86], [0.86, 0.89, 0.91]];
      const tiers = [
        [0, 2.2, 0, 3.2, 2.0, 3.0, 7, pal[1]],
        [1.7, 1.3, 0.9, 2.4, 1.6, 2.3, 6, pal[0]],
        [-1.6, 1.4, -0.8, 2.5, 1.6, 2.3, 6, pal[2]],
        [0.3, 3.1, 0.4, 2.2, 1.4, 2.1, 5, pal[3]],
      ];
      for (const [ox, oy, oz, rx, ry, rz, lb, col] of tiers) {
        const d = scallopedDome(rx, ry, rz, lb, 12, 6);
        d.translate(topP.x + ox, topP.y + oy, topP.z + oz);
        parts.push(paintGeo(d, col));
      }
    } else {
      /* Pisang / Semak pekarangan: 5 daun dayung 3D melengkung besar */
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * 6.28 + rnd() * 0.3;
        const lg = new THREE.BoxGeometry(2.1, 0.1, 0.72, 5, 1, 1);
        const lp = lg.attributes.position;
        for (let i = 0; i < lp.count; i++) {
          const x = lp.getX(i) + 1.05, u = x / 2.1;
          lp.setXYZ(i, x, lp.getY(i) + Math.sin(u * Math.PI * 0.75) * 0.95 - u * u * 0.7, lp.getZ(i) * Math.sin(Math.max(0.1, u) * Math.PI));
        }
        lg.computeVertexNormals();
        lg.rotateY(-a);
        lg.translate(topP.x, topP.y, topP.z);
        parts.push(paintGeo(lg, [0.32, 0.49, 0.50]));
      }
    }

    const merged = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    return merged;
  };

  return {
    broadA: mkArch(101, 'broadA'),
    broadB: mkArch(137, 'broadB'),
    broadC: mkArch(179, 'broadC'),
    umbrella: mkArch(202, 'umbrella'),
    umbrellaB: mkArch(263, 'umbrellaB'),
    tall: mkArch(303, 'tall'),
    palm: mkArch(404, 'palm'),
    bloom: mkArch(505, 'bloom'),
    lilac: mkArch(606, 'lilac'),
    banana: mkArch(707, 'banana'),
  };
}

/* LOD1 Sculpted Ringan (~90 segitiga/pohon, tetap siluet Ligne Claire berlobus untuk pohon jarak menengah/jauh -> hemat 88% GPU!) */
function buildCelTreeLod1Geos() {
  const mkL1 = (bark, c0, c1, hTrunk, rx, ry, isTall, isPalm) => {
    const parts = [];
    parts.push(paintGeo(new THREE.CylinderGeometry(0.24, 0.50, hTrunk, 5).translate(0, hTrunk * 0.5, 0), bark));
    if (isTall) {
      parts.push(paintGeo(new THREE.ConeGeometry(rx, ry * 2.4, 6).translate(0, hTrunk * 0.65 + ry, 0), c0));
      parts.push(paintGeo(new THREE.ConeGeometry(rx * 0.68, ry * 1.8, 6).translate(0, hTrunk * 0.95 + ry * 1.35, 0), c1));
    } else if (isPalm) {
      const d = scallopedDome(rx * 1.15, ry * 0.62, rx * 1.15, 6, 7, 3);
      d.translate(0, hTrunk + 0.4, 0);
      parts.push(paintGeo(d, c1));
    } else {
      const d0 = scallopedDome(rx, ry, rx * 0.94, 6, 7, 3);
      d0.translate(0, hTrunk + ry * 0.72, 0);
      parts.push(paintGeo(d0, c0));
      const d1 = scallopedDome(rx * 0.68, ry * 0.72, rx * 0.65, 5, 6, 3);
      d1.translate(rx * 0.22, hTrunk + ry * 1.48, -rx * 0.14);
      parts.push(paintGeo(d1, c1));
    }
    const merged = mergeGeometries(parts);
    parts.forEach(p => p.dispose());
    return merged;
  };
  const B = [0.36, 0.27, 0.28];
  return {
    broadA:    mkL1(B, [0.27, 0.44, 0.50], [0.54, 0.67, 0.66], 4.8, 3.6, 2.0, false, false),
    broadB:    mkL1(B, [0.32, 0.48, 0.49], [0.62, 0.72, 0.66], 4.8, 3.4, 1.9, false, false),
    broadC:    mkL1(B, [0.28, 0.44, 0.50], [0.58, 0.69, 0.69], 5.2, 3.2, 1.8, false, false),
    umbrella:  mkL1(B, [0.25, 0.41, 0.48], [0.52, 0.65, 0.65], 5.2, 5.4, 2.1, false, false),
    umbrellaB: mkL1(B, [0.30, 0.47, 0.48], [0.58, 0.70, 0.64], 5.2, 5.2, 2.0, false, false),
    tall:      mkL1(B, [0.25, 0.41, 0.47], [0.48, 0.61, 0.60], 4.5, 2.2, 2.6, true, false),
    palm:      mkL1([0.46, 0.35, 0.31], [0.29, 0.46, 0.50], [0.44, 0.59, 0.57], 9.2, 2.8, 1.4, false, true),
    bloom:     mkL1([0.30, 0.22, 0.26], [0.78, 0.56, 0.56], [0.92, 0.78, 0.73], 4.8, 3.3, 1.9, false, false),
    lilac:     mkL1(B, [0.56, 0.65, 0.73], [0.80, 0.85, 0.88], 4.8, 3.3, 1.9, false, false),
    banana:    mkL1([0.32, 0.49, 0.50], [0.29, 0.46, 0.48], [0.44, 0.59, 0.57], 2.2, 2.2, 1.1, false, true),
  };
}

/* ============================================================================
   2) RECONSTRUCTED CHIBI / GHIBLI CHARACTERS (2.6-HEAD STYLIZED PROPORTIONS!)
      Kepala bulat ekspresif + siluet rambut/topi + mantel meruncing + langkah
      memantul ceria (bouncy anime stride)!
   ============================================================================ */
function buildCelPedGeo() {
  const gs = [];
  const add = (g, partId, rgb, paintFlag) => {
    const n = paintGeo(g, rgb);
    const cnt = n.attributes.position.count;
    n.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(cnt).fill(partId), 1));
    n.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(cnt).fill(paintFlag), 1));
    gs.push(n);
  };
  const SKIN = [0.96, 0.78, 0.64], HAIR = [0.14, 0.12, 0.18], SHOE = [0.16, 0.18, 0.28], WHT = [1, 1, 1];
  // 0: badan mantel/tunik kerucut lucu (tapered A-line)
  add(new THREE.CylinderGeometry(0.18, 0.30, 0.72, 9).translate(0, 0.92, 0), 0, WHT, 1);
  // 1: kepala besar ekspresif (proporsi 2.6 kepala!) + rambut bob tebal + topi/aksen
  add(new THREE.SphereGeometry(0.32, 12, 10).scale(1.0, 1.04, 0.96).translate(0, 1.62, 0), 1, SKIN, 0);
  add(new THREE.SphereGeometry(0.35, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58).translate(-0.02, 1.66, 0), 1, HAIR, 0);
  add(new THREE.BoxGeometry(0.24, 0.18, 0.36).translate(-0.18, 1.54, 0), 1, HAIR, 0); // rambut belakang
  // 3/4: kaki pendek chunky + sepatu bulat
  for (const [sd, id] of [[1, 3], [-1, 4]]) {
    add(new THREE.CapsuleGeometry(0.095, 0.30, 3, 7).translate(0, 0.34, 0.13 * sd), id, WHT, 2);
    add(new THREE.SphereGeometry(0.115, 8, 6).scale(1.35, 0.75, 1.0).translate(0.05, 0.10, 0.13 * sd), id, SHOE, 0);
  }
  // 7/8: lengan chunky membulat
  for (const [sd, id] of [[1, 7], [-1, 8]]) {
    add(new THREE.CapsuleGeometry(0.085, 0.32, 3, 7).translate(0, 0.98, 0.30 * sd), id, WHT, 1);
    add(new THREE.SphereGeometry(0.085, 7, 6).translate(0, 0.74, 0.30 * sd), id, SKIN, 0);
  }
  const merged = mergeGeometries(gs);
  gs.forEach(g => g.dispose());
  return merged;
}

/* ============================================================================
   3) RECONSTRUCTED CHORO-Q / GHIBLI CHUNKY VEHICLES + OJOL + KRL TRAIN
      Proporsi memendek-meninggi menggemaskan, kaca besar miring, roda tebal,
      lampu depan bulat besar, helm Ojol hijau oversized!
   ============================================================================ */
function buildCelVehicleGeos() {
  const mk = (boxes) => {
    const gs = [];
    for (const [kind, args, rgb, light, paint] of boxes) {
      let g;
      if (kind === 'box') g = new THREE.BoxGeometry(args[0], args[1], args[2]).translate(args[3], args[4], args[5]);
      else if (kind === 'cyl') g = new THREE.CylinderGeometry(args[0], args[1], args[2], 10).rotateX(Math.PI / 2).translate(args[3], args[4], args[5]);
      else if (kind === 'sph') g = new THREE.SphereGeometry(args[0], 10, 8).scale(args[1], args[2], args[3]).translate(args[4], args[5], args[6]);
      const n = paintGeo(g, rgb);
      const cnt = n.attributes.position.count;
      n.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(cnt).fill(light || 0), 1));
      n.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(cnt).fill(paint || 0), 1));
      gs.push(n);
    }
    const merged = mergeGeometries(gs);
    gs.forEach(g => g.dispose());
    return merged;
  };
  const W = [1, 1, 1], GL = [0.33, 0.49, 0.60], WH = [0.15, 0.14, 0.21], HUB = [0.89, 0.84, 0.77],
        HL = [0.98, 0.86, 0.66], TL = [0.86, 0.32, 0.28], TJB = [0.27, 0.43, 0.56], TJW = [0.91, 0.86, 0.78];
  const wheels = (xs, z, r) => xs.flatMap(x => [
    ['cyl', [r, r, 0.34, x, r, z], WH, 0, 0],
    ['cyl', [r, r, 0.34, x, r, -z], WH, 0, 0],
    ['cyl', [r * 0.5, r * 0.5, 0.37, x, r, z], HUB, 0, 0],
    ['cyl', [r * 0.5, r * 0.5, 0.37, x, r, -z], HUB, 0, 0],
  ]);

  // Choro-Q / Ghibli Kei Hatchback Car (pendek, tinggi, montok, kaca besar!)
  const car = mk([
    ['box', [3.6, 0.86, 1.92, 0, 0.78, 0], W, 0, 1],
    ['box', [2.25, 0.92, 1.72, -0.18, 1.56, 0], W, 0, 1],
    ['box', [2.32, 0.66, 1.76, -0.18, 1.58, 0], GL, 0, 0],
    ['box', [3.72, 0.24, 1.98, 0, 0.44, 0], [0.88, 0.86, 0.80], 0, 0], // bumper chunky
    ['sph', [0.22, 0.7, 1, 1, 1.80, 0.84, 0.62], HL, 1, 0],
    ['sph', [0.22, 0.7, 1, 1, 1.80, 0.84, -0.62], HL, 1, 0],
    ['box', [0.14, 0.26, 0.42, -1.82, 0.84, 0.62], TL, 2, 0],
    ['box', [0.14, 0.26, 0.42, -1.82, 0.84, -0.62], TL, 2, 0],
    ...wheels([1.08, -1.08], 0.88, 0.44),
  ]);

  // Choro-Q Jakarta Taxi (Bluebird / Green SM / Silverbird + lampu atap TAXI!)
  const taxi = mk([
    ['box', [3.75, 0.84, 1.92, 0, 0.78, 0], W, 0, 1],
    ['box', [2.15, 0.88, 1.70, -0.10, 1.54, 0], W, 0, 1],
    ['box', [2.22, 0.62, 1.74, -0.10, 1.56, 0], GL, 0, 0],
    ['box', [0.52, 0.28, 0.76, -0.05, 2.12, 0], [0.98, 0.90, 0.56], 1, 0], // lampu atap TAXI
    ['box', [3.86, 0.24, 1.98, 0, 0.44, 0], [0.88, 0.86, 0.80], 0, 0],
    ['sph', [0.22, 0.7, 1, 1, 1.88, 0.84, 0.62], HL, 1, 0],
    ['sph', [0.22, 0.7, 1, 1, 1.88, 0.84, -0.62], HL, 1, 0],
    ['box', [0.14, 0.26, 0.42, -1.90, 0.84, 0.62], TL, 2, 0],
    ['box', [0.14, 0.26, 0.42, -1.90, 0.84, -0.62], TL, 2, 0],
    ...wheels([1.12, -1.12], 0.88, 0.44),
  ]);

  // Choro-Q Delivery Boxvan (Gran Max / L300)
  const boxvan = mk([
    ['box', [1.55, 1.48, 1.92, 1.45, 1.24, 0], [0.92, 0.90, 0.85], 0, 0],
    ['box', [0.24, 0.74, 1.78, 2.16, 1.52, 0], GL, 0, 0],
    ['box', [3.05, 2.02, 2.04, -0.82, 1.58, 0], W, 0, 1],
    ['box', [3.08, 0.16, 2.08, -0.82, 2.58, 0], [0.24, 0.28, 0.38], 0, 0],
    ['box', [4.68, 0.26, 2.00, -0.05, 0.46, 0], [0.24, 0.26, 0.34], 0, 0],
    ['sph', [0.22, 0.7, 1, 1, 2.24, 0.86, 0.64], HL, 1, 0],
    ['sph', [0.22, 0.7, 1, 1, 2.24, 0.86, -0.64], HL, 1, 0],
    ['box', [0.14, 0.28, 0.40, -2.36, 0.86, 0.72], TL, 2, 0],
    ['box', [0.14, 0.28, 0.40, -2.36, 0.86, -0.72], TL, 2, 0],
    ...wheels([1.35, -1.35], 0.94, 0.46),
  ]);

  // Choro-Q Cargo Truck (Colt Diesel / Hino Fuso)
  const truck = mk([
    ['box', [1.95, 2.15, 2.28, 2.25, 1.62, 0], [0.92, 0.72, 0.28], 0, 0],
    ['box', [0.24, 0.92, 2.12, 3.16, 2.02, 0], GL, 0, 0],
    ['box', [4.55, 2.55, 2.42, -1.08, 1.92, 0], W, 0, 1],
    ['box', [6.55, 0.38, 2.12, -0.05, 0.62, 0], [0.20, 0.21, 0.28], 0, 0],
    ['sph', [0.24, 0.7, 1, 1, 3.24, 0.96, 0.78], HL, 1, 0],
    ['sph', [0.24, 0.7, 1, 1, 3.24, 0.96, -0.78], HL, 1, 0],
    ['box', [0.14, 0.32, 0.46, -3.38, 0.88, 0.88], TL, 2, 0],
    ['box', [0.14, 0.32, 0.46, -3.38, 0.88, -0.88], TL, 2, 0],
    ...wheels([2.15, -1.95], 1.12, 0.56),
  ]);

  // Scooter + Pengendara Berhelm Bulat Oversized (Ojol langsung ikonik!)
  const moto = mk([
    ['box', [1.85, 0.62, 0.68, 0, 0.66, 0], W, 0, 1],
    ['box', [0.32, 0.82, 0.64, 0.68, 1.12, 0], W, 0, 1],
    ['sph', [0.20, 0.8, 1, 1, 0.88, 1.18, 0], HL, 1, 0],
    ['box', [0.12, 0.20, 0.30, -0.94, 0.78, 0], TL, 2, 0],
    ['box', [0.56, 0.78, 0.62, -0.10, 1.32, 0], W, 0, 1], // jaket rider
    ['sph', [0.34, 1.0, 1.02, 1.0, -0.02, 1.95, 0], W, 0, 1], // HELM BULAT OVERSIZED!
    ['box', [0.22, 0.16, 0.44, 0.22, 1.92, 0], [0.14, 0.18, 0.28], 0, 0], // visor helm
    ...wheels([0.62, -0.62], 0.0, 0.36),
  ]);

  // Chunky Ghibli TransJakarta Bus
  const bus = mk([
    ['box', [8.6, 2.75, 2.55, 0, 1.88, 0], TJW, 0, 0],
    ['box', [8.66, 0.78, 2.60, 0, 0.92, 0], TJB, 0, 0],
    ['box', [8.68, 0.22, 2.62, 0, 2.98, 0], [0.96, 0.52, 0.20], 0, 0],
    ['box', [8.70, 1.15, 2.58, 0.02, 2.12, 0], GL, 0, 0],
    ['box', [4.2, 0.44, 1.65, -0.4, 3.45, 0], [0.84, 0.86, 0.90], 0, 0],
    ['sph', [0.26, 0.7, 1, 1, 4.32, 0.92, 0.85], HL, 1, 0],
    ['sph', [0.26, 0.7, 1, 1, 4.32, 0.92, -0.85], HL, 1, 0],
    ['box', [0.14, 0.34, 0.48, -4.32, 1.05, 0.88], TL, 2, 0],
    ['box', [0.14, 0.34, 0.48, -4.32, 1.05, -0.88], TL, 2, 0],
    ...wheels([2.6, -2.6], 1.18, 0.56),
  ]);

  // Plump Cute Cartoon Bajaj
  const bajaj = mk([
    ['box', [2.45, 1.15, 1.48, -0.1, 0.95, 0], [0.14, 0.58, 0.88], 0, 0],
    ['sph', [0.85, 1.45, 0.95, 0.95, -0.12, 1.62, 0], [0.16, 0.62, 0.92], 0, 0],
    ['box', [0.26, 0.72, 1.24, 1.02, 1.48, 0], GL, 0, 0],
    ['sph', [0.22, 0.8, 1, 1, 1.20, 0.92, 0], HL, 1, 0],
    ...wheels([0.95], 0.0, 0.34),
    ...wheels([-0.82], 0.68, 0.34),
  ]);

  // Cute Chunky Mikrotrans Minivan
  const mikro = mk([
    ['box', [4.1, 1.92, 1.92, 0, 1.38, 0], TJW, 0, 0],
    ['box', [4.16, 0.52, 1.96, 0, 0.78, 0], TJB, 0, 0],
    ['box', [4.18, 0.82, 1.95, 0.04, 1.72, 0], GL, 0, 0],
    ['sph', [0.22, 0.7, 1, 1, 2.06, 0.88, 0.64], HL, 1, 0],
    ['sph', [0.22, 0.7, 1, 1, 2.06, 0.88, -0.64], HL, 1, 0],
    ['box', [0.14, 0.26, 0.38, -2.06, 0.92, 0.64], TL, 2, 0],
    ['box', [0.14, 0.26, 0.38, -2.06, 0.92, -0.64], TL, 2, 0],
    ...wheels([1.28, -1.28], 0.88, 0.44),
  ]);

  return { car, taxi, boxvan, truck, moto, bus, bajaj, mikro };
}

/* Chunky Stylized Anime KRL Carriage (lebih gagah, lampu bola besar, pita merah-krem tegas!) */
function buildCelTrainCarGeo(isCab, isTail, hasPanto) {
  const gs = [];
  const add = (g, rgb, light = 0) => {
    const n = paintGeo(g, rgb);
    const cnt = n.attributes.position.count;
    n.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(cnt).fill(light), 1));
    gs.push(n);
  };
  const BODY = [0.90, 0.84, 0.76], RED = [0.76, 0.34, 0.30], ROOF = [0.48, 0.57, 0.66],
        GL = [0.26, 0.40, 0.52], UND = [0.16, 0.15, 0.22], HL = [0.98, 0.86, 0.66], TL = [0.88, 0.30, 0.26];
  add(new THREE.BoxGeometry(19.6, 2.85, 3.15).translate(0, 2.15, 0), BODY, 0);
  add(new THREE.BoxGeometry(19.7, 0.58, 3.22).translate(0, 1.25, 0), RED, 0);
  add(new THREE.BoxGeometry(19.7, 0.24, 3.22).translate(0, 3.28, 0), RED, 0);
  add(new THREE.BoxGeometry(19.8, 1.05, 3.20).translate(0, 2.38, 0), GL, 4);
  add(new THREE.CylinderGeometry(1.52, 1.56, 19.6, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.35, 1).translate(0, 3.55, 0), ROOF, 0);
  add(new THREE.BoxGeometry(18.2, 0.65, 2.75).translate(0, 0.62, 0), UND, 0);
  add(new THREE.BoxGeometry(4.8, 0.45, 2.1).translate(0, 3.92, 0), [0.84, 0.86, 0.90], 0);
  if (isCab) {
    add(new THREE.BoxGeometry(0.45, 1.25, 2.65).translate(9.72, 2.42, 0), GL, 0);
    for (const z of [-0.95, 0.95]) {
      add(new THREE.SphereGeometry(0.32, 10, 8).translate(9.88, 1.42, z), isTail ? TL : HL, isTail ? 2 : 1);
    }
    add(new THREE.BoxGeometry(0.55, 0.55, 2.95).translate(9.76, 0.65, 0), RED, 0);
  }
  if (hasPanto) {
    add(new THREE.BoxGeometry(2.2, 0.16, 1.8).translate(4.8, 4.12, 0), UND, 0);
    add(new THREE.BoxGeometry(0.18, 1.45, 1.4).rotateZ(0.45).translate(5.2, 4.78, 0), RED, 0);
    add(new THREE.BoxGeometry(0.24, 0.14, 2.1).translate(4.8, 5.45, 0), [0.96, 0.88, 0.42], 0);
  }
  const merged = mergeGeometries(gs);
  gs.forEach(g => g.dispose());
  return merged;
}

/* ============================================================================
   4) 3D SCULPTED GHIBLI CUMULUS CLOUDS + 3D CARTOON BOLTS + ARCHITECTURAL CHARM
   ============================================================================ */
function buildSculptedCloudGeo(seed) {
  const rnd = mulberry(seed);
  const parts = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + rnd() * 0.5;
    const dist = i === 0 ? 0 : (16 + rnd() * 26);
    const rx = (i === 0 ? 32 : 18 + rnd() * 14);
    const ry = (i === 0 ? 22 : 11 + rnd() * 11);
    const rz = rx * (0.78 + rnd() * 0.35);
    const d = scallopedDome(rx, ry, rz, 6, 12, 6);
    d.translate(Math.cos(a) * dist, i === 0 ? 8 : rnd() * 8, Math.sin(a) * dist);
    parts.push(paintGeo(d, [1.0, 0.99, 0.95]));
  }
  const merged = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return merged;
}

function buildLightningBoltGeo() {
  const pts = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.55, 0.9, 0.2),
    new THREE.Vector3(-0.35, 1.4, -0.1),
    new THREE.Vector3(0.65, 2.5, 0.15),
    new THREE.Vector3(-0.15, 3.1, 0),
  ];
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dir = b.clone().sub(a), len = dir.length();
    const cyl = new THREE.CylinderGeometry(0.10, 0.16, len, 5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    cyl.applyQuaternion(q);
    cyl.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    if (cyl.index) {
      const ni = cyl.toNonIndexed();
      cyl.dispose();
      segs.push(ni);
    } else {
      segs.push(cyl);
    }
  }
  return mergeAndDispose(segs);
}

/* ============================================================================
   5) ENTRYPOINT: createCelWorldGeo(ctx) — LAZY-BUILT FULL WORLD B!
   ============================================================================ */
export function createCelWorldGeo({
  scene, U, GLSL_COMMON, patch, TREES, PEDS, TRAINS, VEH, CLOUDS, JET_SPEC,
  MODB, GREEN, GPU, CFG, inView, trainAt, CLIP, SX0, SX1, SZ0, SZ1, hj
}) {
  const root = new THREE.Group();
  root.name = 'WORLD_B_CEL';
  root.visible = false;
  scene.add(root);

  let built = false, buildGen = 0, buildQueue = null, pendingTreeRes = null;
  const _vCounts = { car: 0, taxi: 0, boxvan: 0, truck: 0, moto: 0, bus: 0, bajaj: 0, mikro: 0 };
  const _pedAt = new Float32Array(4);
  let celTreeMeshes = [];
  let celPedMesh = null, celPedAttr = null;
  let celVMesh = {}, celDustMesh = null, celDustData = [];
  let celTrainHead = null, celTrainTail = null, celTrainMid = null, celTrainMidP = null, celBoltMesh = null;
  let celCloudMeshes = [];
  let celSteam3D = null;
  let celFountains3D = [];
  let celFlowers = null;

  const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _Qa = new THREE.Quaternion(), _Qb = new THREE.Quaternion(), _Qc = new THREE.Quaternion();
  const _P = new THREE.Vector3(), _S = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1), _X = new THREE.Vector3(1, 0, 0);

  function pumpBuild(budgetMs = 6) {
    if (!buildQueue || !buildQueue.length) return false;
    const t0 = performance.now();
    let ran = false;
    while (buildQueue.length && (performance.now() - t0) < budgetMs) {
      const task = buildQueue.shift();
      task();
      ran = true;
    }
    if (!buildQueue.length) buildQueue = null;
    return ran;
  }

  function ensureBuilt() {
    if (built) return;
    built = true;
    const gen = ++buildGen;
    buildQueue = [];

    /* ---- A) RECONSTRUCTED SCULPTED TREES WITH SPHERICAL NORMAL TRANSFER + FRUSTUM CULLING + 2-LOD (NON-PBR!) ---- */
    const treeGeos = buildCelTreeGeos();
    const treeLod1 = buildCelTreeLod1Geos();
    const celTreeMat = createToonPrintMaterial({
      U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false,
      vertexCommon: `varying float vLocalY;`,
      vertexMain: `
        vLocalY = transformed.y;
        vec3 _tip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        vec2 _wd = normalize(uWind.xy + vec2(1e-4, 0.0));
        float _h = max(0.0, transformed.y - 1.4);
        if (_h > 0.0) {
          float _seed = hash12(floor(_tip.xz));
          vec2 _wq = _tip.xz - uWindAdv.xy;
          float _wave = sin(_wq.x * 0.024 + _wq.y * 0.018) * 0.55 + sin(_wq.x * 0.014 - _wq.y * 0.027) * 0.45;
          float _osc = sin(uWindPh.x + (_seed - 0.5) * 0.78);
          float _wAmt = clamp(uWind.z, 0.14, 2.3) / (1.0 + 0.22 * uWind.z);
          float _bend = (0.58 + 0.22 * _wave + 0.20 * _osc) * 0.26 * _wAmt * (0.86 + 0.28 * _seed) * pow(_h * 0.16, 1.35);
          vec2 _wDsp = _wd * _bend + vec2(-_wd.y, _wd.x) * (0.045 * _wAmt * sin(uWindPh.y * 0.85 + _seed * 4.0) * pow(_h * 0.16, 1.35));
          float _wDy = -dot(_wDsp, _wDsp) / max(2.0 * transformed.y, 4.0);
          mat3 _cim3 = mat3(instanceMatrix);
          float _cisc2 = 1.0 / max(dot(_cim3[0], _cim3[0]), 1e-4);
          transformed += transpose(_cim3) * vec3(_wDsp.x, _wDy, _wDsp.y) * _cisc2;
        }
      `,
      fragCommon: `varying float vLocalY;
        float _tH2(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
        float _tVn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(_tH2(i), _tH2(i+vec2(1.0,0.0)), f.x), mix(_tH2(i+vec2(0.0,1.0)), _tH2(i+vec2(1.0,1.0)), f.x), f.y); }`,
      fragColorHook: `
        /* 50X GHIBLI x SHINKAI PAINTERLY TREE CANOPY (3-tier leaf tufts + 24h solar/golden-hour/moonlight shift!) */
        float _isLeaf = smoothstep(1.3, 2.4, vLocalY);
        if (_isLeaf > 0.01) {
          float _wT = smoothstep(0.04, 0.56, 1.0 - max(uSunDir.y, 0.0)) * (1.0 - uNight);
          float _ndL = max(dot(N, uSunDir), 0.0);
          float _tuft1 = _tVn(vWPos.xz * 0.58 + vWPos.y * 0.45);
          float _tuft2 = _tVn(vWPos.xz * 1.65 - vWPos.y * 1.05);
          float _pat = _tuft1 * 0.62 + _tuft2 * 0.38;
          float _tierMid = smoothstep(0.32, 0.44, _pat + _ndL * 0.25);
          float _tierHi  = smoothstep(0.68, 0.78, _pat + _ndL * 0.35 + smoothstep(2.0, 7.5, vLocalY) * 0.18);
          /* Palet Ghibli cerah hidup: zamrud -> limau hangat siang, puncak aprikot-emas saat sore, bayangan teal-indigo dalam! */
          vec3 _shT = mix(vec3(0.58, 0.78, 0.88), vec3(0.60, 0.50, 0.76), _wT);
          vec3 _mdT = mix(vec3(0.98, 1.18, 0.94), vec3(1.16, 0.96, 0.72), _wT);
          vec3 _hiT = mix(vec3(1.34, 1.46, 0.88), vec3(1.48, 0.96, 0.56), _wT);
          vec3 _leafCol = alb * mix(mix(_shT, _mdT, _tierMid), _hiT, _tierHi);
          /* Percikan kilau embun/daun sunlit pada puncak tajuk */
          float _spark = step(0.84, _tuft2) * _tierHi * (1.0 - uNight) * 0.22;
          _leafCol += mix(vec3(0.95, 1.0, 0.76), vec3(1.0, 0.82, 0.52), _wT) * _spark;
          alb = mix(alb, _leafCol, _isLeaf);
        }
      `,
      fragEmissiveHook: `
        /* Rim cahaya matahari sore / bulan perak malam + pendaran lampu jalan di bawah tajuk! */
        float _isLeafE = smoothstep(1.3, 2.4, vLocalY);
        if (_isLeafE > 0.01) {
          float _wTE = smoothstep(0.04, 0.56, 1.0 - max(uSunDir.y, 0.0)) * (1.0 - uNight);
          float _ndE = max(dot(N, uSunDir), 0.0);
          vec3 _ve = normalize(cameraPosition - vWPos);
          float _frE = smoothstep(0.42, 0.68, 1.0 - max(dot(N, _ve), 0.0));
          float _topE = smoothstep(2.2, 7.2, vLocalY);
          vec3 _sunGlow = mix(vec3(0.32, 0.44, 0.14), vec3(0.68, 0.36, 0.12), _wTE) * _frE * _ndE * _topE * (1.0 - uNight) * 0.55;
          vec3 _moonGlow = vec3(0.18, 0.32, 0.58) * _frE * _topE * uNight * 0.65;
          float _lmpE = texture2D(uLampTex, mapUV(vWPos)).r * exp(-max(vWPos.y - 1.5, 0.0) / 8.0);
          vec3 _lmpGlow = alb * vec3(1.12, 0.76, 0.42) * _lmpE * uNight * 0.95;
          emissive += (_sunGlow + _moonGlow + _lmpGlow) * _isLeafE;
        }
      `
    });

    pendingTreeRes = { treeGeos, treeLod1, celTreeMat };
    const buckets = { broadA: [], broadB: [], broadC: [], umbrella: [], umbrellaB: [], tall: [], palm: [], bloom: [], lilac: [], banana: [] };
    for (const t of TREES) {
      const sp = t[2], hVar = hj(t[0] * 0.73, t[1] * 0.91);
      const key = (sp === 1 || sp === 6 || sp === 10) ? (hVar < 0.5 ? 'umbrella' : 'umbrellaB')
                : sp === 2 ? 'tall'
                : sp === 3 ? 'palm'
                : sp === 4 ? 'bloom'
                : sp === 5 ? 'lilac'
                : sp === 8 ? 'broadC'
                : sp === 9 ? 'banana'
                : (hVar < 0.36 ? 'broadA' : hVar < 0.68 ? 'broadB' : 'broadC');
      buckets[key].push(t);
    }
    const E = new THREE.Euler(), C3 = new THREE.Color();
    for (const [key, arr] of Object.entries(buckets)) {
      if (!arr.length) {
        treeGeos[key]?.dispose();
        treeLod1[key]?.dispose();
        continue;
      }
      buildQueue.push(() => {
        if (gen !== buildGen) return;
        const mats = new Float32Array(arr.length * 16);
        const cols = new Float32Array(arr.length * 3);
        for (let i = 0; i < arr.length; i++) {
          const [x, z, , src, shr] = arr[i];
          const sc = (src === 0 ? 1.05 : 0.95) * (0.74 + 0.52 * hj(x, z)) * (shr || 1);
          E.set((hj(x + 1, z) - 0.5) * 0.12, hj(x, z + 1) * 6.28, (hj(x + 2, z) - 0.5) * 0.12);
          _Q.setFromEuler(E);
          _M.compose(_P.set(x, 0.06, z), _Q, _S.set(sc * (0.90 + 0.22 * hj(x * 3, z)), sc * (0.86 + 0.30 * hj(z, x)), sc * (0.90 + 0.22 * hj(x, z * 3))));
          mats.set(_M.elements, i * 16);
          const tH = hj(x * 1.3, z * 1.7);
          const tint = tH < 0.28 ? [0.84, 0.90, 0.98] : tH < 0.65 ? [0.96, 1.00, 0.98] : tH < 0.85 ? [1.06, 1.02, 0.92] : [1.10, 1.12, 1.16];
          cols[i * 3] = tint[0]; cols[i * 3 + 1] = tint[1]; cols[i * 3 + 2] = tint[2];
        }
        const im0 = new THREE.InstancedMesh(treeGeos[key], celTreeMat, arr.length);
        const im1 = new THREE.InstancedMesh(treeLod1[key], celTreeMat, arr.length);
        im0.castShadow = true;  im0.receiveShadow = true; im0.frustumCulled = false; im0.count = 0; im0.layers.set(0); im0.userData.isTreeLOD = true;
        im1.castShadow = false; im1.receiveShadow = true; im1.frustumCulled = false; im1.count = 0; im1.layers.set(0); im1.userData.isTreeLOD = true;
        im0.setColorAt(0, C3.setRGB(1, 1, 1)); im1.setColorAt(0, C3.setRGB(1, 1, 1));
        root.add(im0, im1);
        celTreeMeshes.push({ arr, mats, cols, im0, im1 });
        lastTreeKey = '';
      });
    }
    buildQueue.push(() => {
      if (gen !== buildGen) return;
      if (!celTreeMeshes.length) celTreeMat.dispose();
      pendingTreeRes = null;
    });

    /* ---- B) RECONSTRUCTED CHIBI / GHIBLI PEDESTRIANS (BOUNCY ANIME STRIDE!) ---- */
    const celPedGeo = buildCelPedGeo();
    const nP = Math.max(1, PEDS.length);
    celPedAttr = new THREE.InstancedBufferAttribute(new Float32Array(nP * 2), 2);
    celPedAttr.setUsage(THREE.DynamicDrawUsage);
    celPedGeo.setAttribute('aPed', celPedAttr);
    const celPedMat = createToonPrintMaterial({
      U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false,
      vertexCommon: `
        attribute vec2 aPed; attribute float aPart; attribute float aPaint;
        vec2 rotP2(vec2 p, vec2 c, float a){ p -= c; float s = sin(a), co = cos(a); return vec2(co * p.x - s * p.y, s * p.x + co * p.y) + c; }
      `,
      vertexMain: `
        float mv = aPed.y, ph = uTime * 6.8 + aPed.x, idle = 1.0 - mv;
        float sd = (aPart == 3.0 || aPart == 7.0) ? 1.0 : -1.0;
        float legPh = ph + (sd > 0.0 ? 0.0 : 3.14159);
        if (aPart == 3.0 || aPart == 4.0) transformed.xy = rotP2(transformed.xy, vec2(0.0, 0.56), 0.72 * sin(legPh) * mv);
        else if (aPart == 7.0 || aPart == 8.0) transformed.xy = rotP2(transformed.xy, vec2(0.0, 1.18), -0.68 * sin(legPh) * mv + idle * 0.14 * sin(uTime * 2.2 + aPed.x));
        if (aPart == 1.0) transformed.xy = rotP2(transformed.xy, vec2(0.0, 1.32), sin(ph * 0.5) * 0.14 * mv + idle * 0.10 * sin(uTime * 1.8 + aPed.x));
        float hop = abs(sin(ph)) * 0.12 * mv + max(0.0, sin(uTime * 2.6 + aPed.x * 3.0) - 0.65) * 0.18 * idle;
        transformed.y += hop;
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        float hp = fract(aPed.x * 0.159);
        vec3 pants = hp < 0.35 ? vec3(0.22, 0.31, 0.44) : hp < 0.7 ? vec3(0.24, 0.20, 0.28) : vec3(0.46, 0.36, 0.30);
        vec3 mutedCoat = mix(vec3(dot(instanceColor.xyz, vec3(0.3, 0.55, 0.15))), instanceColor.xyz, 0.72) * 0.92 + vec3(0.14, 0.11, 0.10);
        vCol *= aPaint > 1.5 ? pants : mix(vec3(1.0), clamp(mutedCoat, vec3(0.18), vec3(0.94)), aPaint);
        #endif
      `
    });
    celPedMesh = new THREE.InstancedMesh(celPedGeo, celPedMat, nP);
    celPedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    celPedMesh.setColorAt(0, C3.setRGB(1, 1, 1));
    if (celPedMesh.instanceColor) celPedMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    celPedMesh.count = 0;
    celPedMesh.castShadow = true; celPedMesh.frustumCulled = false; celPedMesh.layers.set(0);
    root.add(celPedMesh);

    /* ---- C) RECONSTRUCTED CHORO-Q / GHIBLI VEHICLES + 3D CARTOON DUST PUFFS ---- */
    const celVGeos = buildCelVehicleGeos();
    const celVehMat = createToonPrintMaterial({
      U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false,
      vertexCommon: 'attribute float aLight; attribute float aBrake; attribute float aPaint; varying float vLight; varying float vBrake;',
      vertexMain: `
        vLight = aLight; vBrake = aBrake;
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        vec3 popC = mix(vec3(dot(instanceColor.xyz, vec3(0.3, 0.55, 0.15))), instanceColor.xyz, 0.68) * 0.90 + vec3(0.14, 0.11, 0.10);
        vCol *= mix(vec3(1.0), clamp(popC, vec3(0.18), vec3(0.92)), aPaint);
        #endif
      `,
      fragCommon: 'varying float vLight; varying float vBrake;',
      fragEmissiveHook: `
        if (vLight > 0.5 && vLight < 1.5) emissive += vec3(1.0, 0.88, 0.66) * (0.25 + 4.8 * uNight);
        if (vLight > 1.5 && vLight < 2.5) emissive += vec3(0.96, 0.22, 0.18) * (0.20 + 2.4 * uNight + 3.6 * vBrake);
      `
    });
    for (const t of ['car', 'taxi', 'boxvan', 'truck', 'moto', 'bus', 'bajaj', 'mikro']) {
      const max = Math.max(1, CFG.traffic[t] || 1);
      const g = celVGeos[t];
      const ab = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
      ab.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aBrake', ab);
      const im = new THREE.InstancedMesh(g, celVehMat, max);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, C3.setRGB(1, 1, 1));
      if (im.instanceColor) im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.visible = false; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
      im.layers.set(0);
      root.add(im);
      celVMesh[t] = im;
    }

    // 3D Cartoon Exhaust / Dust Puffs popping behind accelerating vehicles!
    const DUST_MAX = GPU.tier >= 2 ? 140 : 60;
    const dustGeo = paintGeo(new THREE.IcosahedronGeometry(0.45, 1), [0.98, 0.97, 0.92]);
    const dustMat = createToonPrintMaterial({ U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false });
    celDustMesh = new THREE.InstancedMesh(dustGeo, dustMat, DUST_MAX);
    celDustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    celDustMesh.count = 0; celDustMesh.frustumCulled = false; celDustMesh.layers.set(0);
    root.add(celDustMesh);
    for (let i = 0; i < DUST_MAX; i++) celDustData.push({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 0.7 });

    /* ---- D) RECONSTRUCTED CHUNKY ANIME KRL TRAINS + 3D JAGGED LIGHTNING BOLTS ---- */
    const celKrlMat = createToonPrintMaterial({
      U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false, clippingPlanes: CLIP,
      vertexCommon: 'attribute float aLight; varying float vLight;',
      vertexMain: 'vLight = aLight;',
      fragCommon: 'varying float vLight;',
      fragEmissiveHook: `
        if (vLight > 0.5 && vLight < 1.5) emissive += vec3(1.0, 0.88, 0.68) * (0.35 + 6.0 * uNight);
        if (vLight > 1.5 && vLight < 2.5) emissive += vec3(0.96, 0.22, 0.18) * (0.35 + 2.8 * uNight);
        if (vLight > 3.5) emissive += vec3(1.0, 0.86, 0.58) * uNight * 1.25;
      `
    });
    const maxT = Math.max(1, TRAINS.length);
    const mkIM = (g, cnt) => {
      const im = new THREE.InstancedMesh(g, celKrlMat, cnt);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.layers.set(0);
      root.add(im); return im;
    };
    celTrainHead = mkIM(buildCelTrainCarGeo(true, false, false), maxT);
    celTrainTail = mkIM(buildCelTrainCarGeo(true, true, false), maxT);
    celTrainMid  = mkIM(buildCelTrainCarGeo(false, false, false), maxT * 4);
    celTrainMidP = mkIM(buildCelTrainCarGeo(false, false, true), maxT * 2);

    const boltMat = new THREE.MeshBasicMaterial({ color: 0x9cf4ff });
    celBoltMesh = new THREE.InstancedMesh(buildLightningBoltGeo(), boltMat, maxT * 2);
    celBoltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    celBoltMesh.count = 0; celBoltMesh.frustumCulled = false; celBoltMesh.layers.set(1);
    root.add(celBoltMesh);

    /* ---- E) RECONSTRUCTED STYLIZED ROOFTOP SILHOUETTE ACCENTS (CHUNKY TOREN, CHIMNEYS & AWNINGS!) ---- */
    buildQueue.push(() => {
      if (gen !== buildGen) return;
      const rnd = mulberry(445566);
      const torList = [], chimList = [];
      for (let i = 0; i < MODB.length; i++) {
        const B = MODB[i];
        if (!B.r || B.r.lm || B.r.mon) continue;
        const h = B.r.h || 6;
        if (h >= 4 && h <= 16 && B.A > 28 && B.A < 260) {
          const r1 = rnd();
          if (r1 < 0.22) torList.push([B.c[0] + (rnd() - 0.5) * 2.5, h + 0.1, B.c[1] + (rnd() - 0.5) * 2.5, 0.75 + rnd() * 0.45, rnd() * 6.28]);
          else if (r1 < 0.36) chimList.push([B.c[0] + (rnd() - 0.5) * 2.5, h + 0.1, B.c[1] + (rnd() - 0.5) * 2.5, 0.8 + rnd() * 0.45, rnd() * 6.28]);
        }
      }
      if (torList.length || chimList.length) {
        const propMat = createToonPrintMaterial({ U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false });
        if (torList.length) {
          const tGeo = mergeAndDispose([
            paintGeo(new THREE.CylinderGeometry(0.85, 0.92, 1.55, 10).translate(0, 0.78, 0), [0.80, 0.49, 0.34]),
            paintGeo(new THREE.SphereGeometry(0.86, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 1.54, 0), [0.80, 0.49, 0.34]),
            paintGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 8).translate(0, 2.38, 0), [0.18, 0.20, 0.30]),
          ]);
          const im = new THREE.InstancedMesh(tGeo, propMat, torList.length);
          torList.forEach(([x, y, z, s, a], i) => { _Q.setFromAxisAngle(_Y, a); _M.compose(_P.set(x, y, z), _Q, _S.setScalar(s)); im.setMatrixAt(i, _M); });
          im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.layers.set(0); root.add(im);
        }
        if (chimList.length) {
          const cGeo = mergeAndDispose([
            paintGeo(new THREE.BoxGeometry(0.95, 2.2, 0.95).rotateZ(0.09).translate(0, 1.0, 0), [0.74, 0.42, 0.36]),
            paintGeo(new THREE.BoxGeometry(1.25, 0.28, 1.25).rotateZ(0.09).translate(-0.10, 2.12, 0), [0.90, 0.85, 0.77]),
          ]);
          const im = new THREE.InstancedMesh(cGeo, propMat, chimList.length);
          chimList.forEach(([x, y, z, s, a], i) => { _Q.setFromAxisAngle(_Y, a); _M.compose(_P.set(x, y, z), _Q, _S.setScalar(s)); im.setMatrixAt(i, _M); });
          im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.layers.set(0); root.add(im);
        }
      }
    });

    /* ---- F) 3D SCULPTED GHIBLI NYUDOGUMO HORIZON CLOUDS (MENJULANG DI CAKRAWALA, TIDAK PERNAH MENUTUPI KAMERA!) ---- */
    const cloud3DMat = createToonPrintMaterial({ U, shadowSize: CFG.shadow, instanced: false, vertexColors: true, hasUV: false });
    const N_HCL = 12;
    for (let i = 0; i < N_HCL; i++) {
      const ang = (i / N_HCL) * Math.PI * 2 + (i % 2) * 0.14;
      const dist = 2150 + (i % 3) * 240;
      const m = new THREE.Mesh(buildSculptedCloudGeo(900 + i * 37), cloud3DMat);
      m.position.set(Math.cos(ang) * dist, 190 + (i % 3) * 55, Math.sin(ang) * dist);
      m.scale.setScalar(2.6 + (i % 4) * 0.55);
      m.userData = { ang, dist, baseY: m.position.y, baseS: m.scale.x, ph: i * 1.17 };
      m.layers.set(0);
      root.add(m);
      celCloudMeshes.push(m);
    }

    /* ---- G) 3D SCULPTED BULBOUS CARTOON WARUNG STEAM SPHERES (12 FPS STEPPED!) ---- */
    {
      const rawBulbs = window.__pklBulbs || [];
      const maxS = GPU.tier >= 2 ? 320 : 140;
      const stride = Math.max(1, Math.floor(rawBulbs.length / maxS));
      const srcs = [];
      for (let i = 0; i < rawBulbs.length && srcs.length < maxS * 3 * 4; i += stride) {
        const b = rawBulbs[i];
        for (let k = 0; k < 3; k++) srcs.push(b[0] + (k - 1) * 0.35, b[1] + 0.5, b[2] + (k === 1 ? 0.3 : -0.25), (i * 0.173 + k * 0.333) % 1);
      }
      const cnt = Math.floor(srcs.length / 4);
      if (cnt > 0) {
        const baseS = new THREE.IcosahedronGeometry(0.62, 1);
        const sg = new THREE.InstancedBufferGeometry();
        sg.copy(baseS);
        baseS.dispose();
        sg.setAttribute('aSrc', new THREE.InstancedBufferAttribute(new Float32Array(srcs), 4));
        sg.instanceCount = cnt;
        const sm = patch(new THREE.MeshStandardMaterial({ color: 0xfefcf6, roughness: 1.0, metalness: 0 }), 'celSteam3DB', sh => {
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSrc;');
          sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            float ph = fract(uCelT * 0.24 + aSrc.w);
            float pop = smoothstep(0.0, 0.18, ph) * (1.0 - smoothstep(0.65, 1.0, ph));
            float sz = mix(0.45, 1.45, ph) * pop * smoothstep(0.65, 1.35, uZoom);
            vec2 w = windAt(aSrc.xz, uCelT);
            vec3 ctr = vec3(aSrc.x + w.x * ph * 2.4 + sin(ph * 6.28 + aSrc.w * 10.0) * 0.55, aSrc.y + ph * 6.8, aSrc.z + w.y * ph * 2.4);
            transformed = ctr + transformed * sz;`);
          sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
            float _fInk = smoothstep(0.42, 0.18, abs(dot(normalize(vNormal), normalize(vViewPosition))));
            outgoingLight = mix(outgoingLight, vec3(0.11, 0.12, 0.22), _fInk * 0.72);
          }
          #include <opaque_fragment>`);
        });
        celSteam3D = new THREE.Mesh(sg, sm);
        celSteam3D.frustumCulled = false; celSteam3D.layers.set(1);
        root.add(celSteam3D);
      }
    }

    /* ---- H) 3D STYLIZED CARTOON WATER DROPLET FOUNTAINS (REPLACES REALISTIC MIST!) ---- */
    {
      const fShader = sh => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aJ; uniform vec3 uC; uniform float uRing;');
        sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          float outer = step(aJ.x, 0.7), ring = mix(uRing * 0.38, uRing, outer), n = mix(8.0, 20.0, outer);
          float jet = floor(aJ.x * 1000.0), an = (mod(jet, n) / n) * 6.2831;
          float k = clamp(uRing / 18.0, 0.28, 1.0), T = 2.2 * sqrt(k), t = fract(uCelT / T + aJ.y) * T;
          vec2 dir = vec2(cos(an), sin(an));
          float up = mix(15.5, 10.8, outer) * k, out_ = mix(1.2, -2.0, outer) * k;
          vec3 p = uC + vec3(dir.x * ring + dir.x * out_ * t, up * t - 4.9 * t * t, dir.y * ring + dir.y * out_ * t);
          float sz = (0.35 + 0.55 * sin((t / T) * 3.14159)) * step(0.0, p.y - uC.y);
          transformed = p + transformed * sz;`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
          float _fInk = smoothstep(0.45, 0.20, abs(dot(normalize(vNormal), normalize(vViewPosition))));
          outgoingLight = mix(outgoingLight, vec3(0.08, 0.22, 0.42), _fInk * 0.65);
        }
        #include <opaque_fragment>`);
      };
      for (const [cx, cz, ring, JN0, y0] of JET_SPEC) {
        const JN = Math.min(280, Math.max(40, Math.round(JN0 * 0.45)));
        const baseJ = new THREE.IcosahedronGeometry(Math.max(0.22, ring * 0.018), 1);
        const jg = new THREE.InstancedBufferGeometry();
        jg.copy(baseJ);
        baseJ.dispose();
        const js = new Float32Array(JN * 2);
        const rnd = mulberry(Math.round(cx * 17 + cz * 31));
        for (let i = 0; i < JN; i++) { js[i * 2] = rnd(); js[i * 2 + 1] = rnd(); }
        jg.setAttribute('aJ', new THREE.InstancedBufferAttribute(js, 2));
        jg.instanceCount = JN;
        const m = new THREE.MeshStandardMaterial({ color: 0xdff8ff, roughness: 0.3, metalness: 0 });
        m.userData.uni = { uC: { value: new THREE.Vector3(cx, y0, cz) }, uRing: { value: ring } };
        patch(m, 'celFount3DB', fShader);
        const mesh = new THREE.Mesh(jg, m);
        mesh.frustumCulled = false; mesh.layers.set(1);
        root.add(mesh);
        celFountains3D.push(mesh);
      }
    }

    /* ---- I) 3D STYLIZED WILDFLOWERS & CHUNKY GRASS TUFTS IN PARKS ---- */
    buildQueue.push(() => {
      if (gen !== buildGen) return;
      const rnd = mulberry(889911);
      const pip = (x, z, ring) => {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
          if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi + 1e-9) + xi)) inside = !inside;
        }
        return inside;
      };
      const pts = [];
      for (const rings of GREEN) {
        const r0 = rings[0];
        if (!r0 || r0.length < 3) continue;
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const [x, z] of r0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const area = (x1 - x0) * (z1 - z0);
        if (area < 400) continue;
        const n = Math.min(180, Math.floor(area / 550));
        for (let k = 0; k < n * 2 && pts.length < 1800; k++) {
          const px = x0 + rnd() * (x1 - x0), pz = z0 + rnd() * (z1 - z0);
          if (pip(px, pz, r0)) pts.push([px, pz, rnd()]);
        }
      }
      if (pts.length) {
        const flGeo = mergeAndDispose([
          paintGeo(new THREE.ConeGeometry(0.45, 0.72, 5).translate(0, 0.36, 0), [0.30, 0.48, 0.48]),
          paintGeo(new THREE.SphereGeometry(0.24, 6, 5).translate(0.18, 0.62, 0.12), [0.92, 0.80, 0.64]),
          paintGeo(new THREE.SphereGeometry(0.20, 6, 5).translate(-0.20, 0.56, -0.10), [0.86, 0.64, 0.60]),
        ]);
        const flMat = createToonPrintMaterial({
          U, shadowSize: CFG.shadow, instanced: true, vertexColors: true, hasUV: false,
          vertexMain: `
            float _fh = max(0.0, transformed.y - 0.10);
            if (_fh > 0.0) {
              vec2 _fp = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
              vec2 _fw = normalize(uWind.xy + vec2(1e-4, 0.0));
              float _fAmt = clamp(uWind.z, 0.14, 2.2) / (1.0 + 0.25 * uWind.z);
              float _fs = (0.55 + 0.45 * sin(uWindPh.y + (hash12(floor(_fp)) - 0.5) * 0.9)) * 0.075 * _fAmt * _fh;
              mat3 _fim3 = mat3(instanceMatrix);
              float _fisc2 = 1.0 / max(dot(_fim3[0], _fim3[0]), 1e-4);
              transformed += transpose(_fim3) * vec3(_fw.x * _fs, 0.0, _fw.y * _fs) * _fisc2;
            }
          `,
        });
        celFlowers = new THREE.InstancedMesh(flGeo, flMat, pts.length);
        pts.forEach(([x, z, r], i) => {
          _Q.setFromAxisAngle(_Y, r * 6.28);
          _M.compose(_P.set(x, 0.12, z), _Q, _S.setScalar(0.85 + r * 0.75));
          celFlowers.setMatrixAt(i, _M);
        });
        celFlowers.instanceMatrix.needsUpdate = true;
        celFlowers.computeBoundingSphere();
        celFlowers.layers.set(0);
        root.add(celFlowers);
      }
    });
    pumpBuild(5);
  }

  let dustIdx = 0, lastTreeKey = '';
  function update({ active, dt, t, z, camX = 0, camZ = 0, camYaw = 0 }) {
    if (active && !built) ensureBuilt();
    root.visible = active;
    if (!active || !built) return false;
    const streamed = buildQueue ? pumpBuild(6) : false;

    /* 0) Frustum Culling + 2-LOD Pohon Sculpted (hanya jalan saat kamera berpindah -> 0 CPU saat diam, hemat 90% tris GPU!) */
    const tKey = `${Math.round(camX / 18)},${Math.round(camZ / 18)},${Math.round(z * 16)},${Math.round(camYaw * 16)}`;
    if (tKey !== lastTreeKey) {
      lastTreeKey = tKey;
      const lodR = Math.max(190, Math.min(540, (900 / Math.max(z, 0.35)) * 0.72));
      const lodR2 = lodR * lodR;
      for (const G of celTreeMeshes) {
        let n0 = 0, n1 = 0;
        const { arr, mats, cols, im0, im1 } = G;
        const m0Arr = im0.instanceMatrix.array, c0Arr = im0.instanceColor.array;
        const m1Arr = im1.instanceMatrix.array, c1Arr = im1.instanceColor.array;
        for (let i = 0; i < arr.length; i++) {
          const x = arr[i][0], zz = arr[i][1];
          if (!inView(x, zz, 38)) continue;
          const dx = x - camX, dz = zz - camZ;
          const mOff = i * 16, cOff = i * 3;
          if (dx * dx + dz * dz < lodR2) {
            m0Arr.set(mats.subarray(mOff, mOff + 16), n0 * 16);
            c0Arr[n0 * 3] = cols[cOff]; c0Arr[n0 * 3 + 1] = cols[cOff + 1]; c0Arr[n0 * 3 + 2] = cols[cOff + 2];
            n0++;
          } else {
            m1Arr.set(mats.subarray(mOff, mOff + 16), n1 * 16);
            c1Arr[n1 * 3] = cols[cOff]; c1Arr[n1 * 3 + 1] = cols[cOff + 1]; c1Arr[n1 * 3 + 2] = cols[cOff + 2];
            n1++;
          }
        }
        const prev0 = im0.count, prev1 = im1.count;
        im0.count = n0;
        if (n0 > 0 || prev0 > 0) {
          im0.instanceMatrix.needsUpdate = true;
          if (im0.instanceColor) im0.instanceColor.needsUpdate = true;
        }
        im1.count = n1;
        if (n1 > 0 || prev1 > 0) {
          im1.instanceMatrix.needsUpdate = true;
          if (im1.instanceColor) im1.instanceColor.needsUpdate = true;
        }
      }
    }

    /* 1) Update Chibi Pedestrians from live unified PEDS state (sidewalks, crosswalks, benches, plazas) */
    if (celPedMesh && z > 1.0) {
      celPedMesh.visible = true;
      let vis = 0;
      const maxCelP = celPedMesh.instanceMatrix.count;
      const S1 = _S.set(1.12, 1.12, 1.12);
      for (let i = 0; i < PEDS.length && vis < maxCelP; i++) {
        const p = PEDS[i];
        if (p.x === undefined || !inView(p.x, p.z)) continue;
        const k = vis++;
        _Q.setFromAxisAngle(_Y, p.yaw || 0);
        _M.compose(_P.set(p.x, p.y - (p.sitK || 0) * 0.32, p.z), _Q, S1);
        celPedMesh.setMatrixAt(k, _M);
        celPedMesh.setColorAt(k, p.col);
        celPedAttr.array[k * 2] = p.ph;
        celPedAttr.array[k * 2 + 1] = p.mv ? 1 : 0;
      }
      const prevVis = celPedMesh.count;
      celPedMesh.count = vis;
      if (vis > 0 || prevVis > 0) {
        celPedMesh.instanceMatrix.needsUpdate = true;
        celPedAttr.needsUpdate = true;
        if (celPedMesh.instanceColor) celPedMesh.instanceColor.needsUpdate = true;
      }
    } else if (celPedMesh) {
      celPedMesh.visible = false;
    }

    /* 2) Update Chunky Choro-Q Vehicles with SQUASH & STRETCH + 3D Cartoon Dust Puffs! */
    _vCounts.car = _vCounts.taxi = _vCounts.boxvan = _vCounts.truck = _vCounts.moto = _vCounts.bus = _vCounts.bajaj = _vCounts.mikro = 0;
    for (let i = 0; i < VEH.length; i++) {
      const v = VEH[i];
      if (!v.hasRp) continue;
      const px = v.rpx, pz = v.rpz;
      if (!inView(px, pz, 20)) continue;
      const vKey = celVMesh[v.type] ? v.type : (v.type === 'container' ? 'truck' : v.type === 'coach' ? 'bus' : 'car');
      const im = celVMesh[vKey];
      if (!im || _vCounts[vKey] >= im.instanceMatrix.count) continue;
      const k = _vCounts[vKey]++;
      const sBase = (v.sc ?? 1) * (1 - Math.min(1, v.dying || 0));
      /* SQUASH & STRETCH EKSPRESIF: melar saat akselerasi, memendek & menukik saat rem! */
      const stretch = THREE.MathUtils.clamp((v.acc || 0) * 0.055 - (v.brake || 0) * 0.14, -0.16, 0.22);
      const sx = sBase * (1 + stretch);
      const sy = sBase * (1 - stretch * 0.55);
      const sz = sBase * (1 - stretch * 0.35);
      const sClamp = Math.max(0, Math.min(v.e.pl.L, v.s));
      const py = v.e.yat(sClamp);
      const roadSlope = v.e.rd && v.e.rd.yfn
        ? THREE.MathUtils.clamp(Math.atan2(v.e.yat(Math.min(v.e.pl.L, sClamp + 1.5)) - v.e.yat(Math.max(0, sClamp - 1.5)), 3.0), -0.22, 0.22)
        : 0;
      _Qa.setFromAxisAngle(_Y, v.ry || 0);
      _Qb.setFromAxisAngle(_Z, (v.pit || 0) * 2.4 + roadSlope);
      _Qc.setFromAxisAngle(_X, (v.rol || 0) * 1.8);
      _Q.copy(_Qa).multiply(_Qb).multiply(_Qc);
      _M.compose(_P.set(px, py, pz), _Q, _S.set(sx, sy, sz));
      im.setMatrixAt(k, _M);
      const drawCol = (v.type === 'moto' && (v.locR || 0) > 0.16 && v.rainCol) ? v.rainCol : v.col;
      im.setColorAt(k, drawCol);
      im.geometry.attributes.aBrake.array[k] = v.brake || 0;

      // Spawn 3D cartoon dust puff behind accelerating vehicles!
      if ((v.acc > 0.35 || v.v > 6.5) && Math.random() < dt * 2.4) {
        const d = celDustData[dustIdx++ % celDustData.length];
        const tx = Math.cos(-(v.ry || 0)), tz = Math.sin(-(v.ry || 0));
        const backOff = v.type === 'bus' ? 4.2 : v.type === 'truck' ? 3.4 : v.type === 'boxvan' ? 2.4 : v.type === 'moto' ? 1.1 : 2.0;
        d.x = px - tx * backOff; d.y = py + 0.42; d.z = pz - tz * backOff;
        d.vx = -tx * 1.6 + (Math.random() - 0.5) * 0.8;
        d.vy = 1.4 + Math.random() * 1.2;
        d.vz = -tz * 1.6 + (Math.random() - 0.5) * 0.8;
        d.age = 0; d.life = 0.55 + Math.random() * 0.35;
      }
    }
    for (const tKey in celVMesh) {
      const im = celVMesh[tKey];
      const prevCount = im.count;
      const nextCount = _vCounts[tKey] || 0;
      im.count = nextCount;
      im.visible = nextCount > 0;
      if (nextCount > 0 || prevCount > 0) {
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.geometry.attributes.aBrake.needsUpdate = true;
      }
    }

    // Step 3D Cartoon Dust Puffs
    if (celDustMesh) {
      let nd = 0;
      for (const d of celDustData) {
        if (d.age >= d.life) continue;
        d.age += dt;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        const ph = d.age / d.life;
        const sc = Math.sin(ph * Math.PI) * (0.65 + ph * 0.85);
        if (sc <= 0.05) continue;
        _Q.identity();
        _M.compose(_P.set(d.x, d.y, d.z), _Q, _S.setScalar(sc));
        celDustMesh.setMatrixAt(nd++, _M);
      }
      const prevNd = celDustMesh.count;
      celDustMesh.count = nd;
      celDustMesh.visible = nd > 0;
      if (nd > 0 || prevNd > 0) celDustMesh.instanceMatrix.needsUpdate = true;
    }

    /* 3) Update Chunky Anime KRL Trains + 3D Jagged Cartoon Lightning Bolts! */
    {
      const { NCAR, PITCH } = TRAINS;
      let nh = 0, nt = 0, nm = 0, np = 0, nb = 0;
      const step12 = Math.floor(t * 12);
      for (const T of TRAINS) {
        if (T.idle > 0) continue;
        const { c, dir } = T, pl = c.pl, L = pl.L;
        const nCars = T.nCars || NCAR, carPitch = T.carPitch || PITCH;
        for (let i = 0; i < nCars; i++) {
          const sc = T.h - dir * (i * carPitch + carPitch / 2);
          const a = trainAt(pl, sc + dir * 7), b = trainAt(pl, sc - dir * 7);
          const cx0 = (a[0] + b[0]) / 2, cz0 = (a[1] + b[1]) / 2;
          if (T.isMRT && (cz0 < 5518 || sc < -4 || sc > L + 18)) continue;
          const yaw = Math.atan2(-(a[1] - b[1]), a[0] - b[0]) + (i === nCars - 1 ? Math.PI : 0);
          const ry0 = c.yAt(Math.max(0, Math.min(L, sc))) + 0.4;
          _Q.setFromAxisAngle(_Y, yaw);
          _M.compose(_P.set(cx0, ry0, cz0), _Q, _S.set(1, 1, 1));
          if (i === 0 && nh < celTrainHead.instanceMatrix.count) celTrainHead.setMatrixAt(nh++, _M);
          else if (i === nCars - 1 && nt < celTrainTail.instanceMatrix.count) celTrainTail.setMatrixAt(nt++, _M);
          else if (!T.isLRT && !T.isKAI && ((T.isMRT || T.isARS) ? (i === 1 || i === 4) : (i === 2 || i === 5))) {
            if (np < celTrainMidP.instanceMatrix.count) celTrainMidP.setMatrixAt(np++, _M);
            // 3D Jagged Cartoon Lightning Bolt snapping off pantograph at 12 fps!
            if (T.v > 2.0 && nb < celBoltMesh.instanceMatrix.count && ((step12 + T.id * 7 + i * 3) % 11) < 3) {
              _Q.setFromAxisAngle(_Y, (step12 * 1.7 + i) % 6.28);
              _M.compose(_P.set(cx0, ry0 + 5.3, cz0), _Q, _S.setScalar(1.15));
              celBoltMesh.setMatrixAt(nb++, _M);
            }
          } else if (nm < celTrainMid.instanceMatrix.count) {
            celTrainMid.setMatrixAt(nm++, _M);
          }
        }
      }
      const updTrain = (im, n) => {
        const prev = im.count;
        im.count = n;
        im.visible = n > 0;
        if (n > 0 || prev > 0) im.instanceMatrix.needsUpdate = true;
      };
      updTrain(celTrainHead, nh);
      updTrain(celTrainTail, nt);
      updTrain(celTrainMid,  nm);
      updTrain(celTrainMidP, np);
      updTrain(celBoltMesh,  nb);
    }

    /* 4) Update 3D Sculpted Ghibli Nyudogumo Horizon Clouds (mengorbit pelan di cakrawala!) */
    celCloudMeshes.forEach(m => {
      const u = m.userData;
      const a = u.ang + t * 0.0028;
      m.position.set(Math.cos(a) * u.dist, u.baseY + Math.sin(t * 0.35 + u.ph) * 8, Math.sin(a) * u.dist);
      m.scale.setScalar(u.baseS * (0.96 + 0.06 * Math.sin(t * 0.4 + u.ph)));
      m.visible = true;
    });

    /* 5) Wildflowers visible at street/park zoom */
    if (celFlowers) celFlowers.visible = z > 1.35;
    return streamed;
  }

  function dispose() {
    ++buildGen;
    buildQueue = null;
    if (pendingTreeRes) {
      for (const g of Object.values(pendingTreeRes.treeGeos)) g?.dispose();
      for (const g of Object.values(pendingTreeRes.treeLod1)) g?.dispose();
      pendingTreeRes.celTreeMat?.dispose();
      pendingTreeRes = null;
    }
    const mats = new Set();
    root.traverse(o => {
      if (o.isInstancedMesh && typeof o.dispose === 'function') o.dispose();
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(m => mats.add(m));
        else mats.add(o.material);
      }
    });
    for (const m of mats) m.dispose();
    root.clear();
    celTreeMeshes.length = 0;
    celPedMesh = null;
    celPedAttr = null;
    celVMesh = {};
    celDustMesh = null;
    celDustData.length = 0;
    celTrainHead = celTrainTail = celTrainMid = celTrainMidP = celBoltMesh = null;
    celCloudMeshes.length = 0;
    celSteam3D = null;
    celFountains3D.length = 0;
    celFlowers = null;
    lastTreeKey = '';
    built = false;
  }

  return { root, ensureBuilt, update, dispose, get built() { return built; } };
}
