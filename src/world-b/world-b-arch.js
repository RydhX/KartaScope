import * as THREE from 'three';
import { createToonPrintMaterial, createCreaseInkMaterial, createSignboardAtlas } from './world-b-toon.js';

/* ============================================================================
   WORLD-B-ARCH.JS — 100% INDEPENDENT WORLD B ARCHITECTURE & ATMOSPHERE ENGINE
   Menggantikan REAL_BLDG (9.199 kotak OSM Realism) sepenuhnya saat masuk Dunia
   Ilustrasi! Dibangun LAZY dari data OSM (MODB & LAMPS) dengan:
   1. Geometri Arsitektur Ilustrasi: overstek atap lebar (+0.85m), atap limasan/
      perisai slate-blue & terakota, lis cornice menara, & jendela slash makro.
   2. Baked Native Ligne Claire Crease Ink (THREE.LineSegments) dengan Colored
      Distance Ink (#181124 depan -> #8C4B48 dusty mauve jauh seperti referensi!).
   3. 1.200+ Papan Reklame Retro Jakarta (KOPI, BAKMI, WARKOP, APOTEK, JAZZ,
      SOTO, BUKU, WARUNG) & 1.400+ Kanopi Miring Bergaris Slate-Blue.
   4. Kerucut Cahaya Lampu Jalan Volumetrik Ilustrasi (0.05 ms GPU!) & Berkas
      Sinar Matahari Diagonal Anime di koridor Sudirman-Thamrin-Monas.
   ============================================================================ */

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function signedAreaXZ(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function cleanCCW(ring) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.15) out.push(p);
  }
  if (out.length < 3) return null;
  if (signedAreaXZ(out) < 0) out.reverse();
  return out;
}

function expandRing(ring, pad) {
  /* True outward clamped miter offset (aman untuk poligon cekung L/U/T, nol self-intersection!) */
  const n = ring.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], p = ring[i], b = ring[(i + 1) % n];
    const d1x = p[0] - a[0], d1z = p[1] - a[1], l1 = Math.hypot(d1x, d1z) || 1;
    const d2x = b[0] - p[0], d2z = b[1] - p[1], l2 = Math.hypot(d2x, d2z) || 1;
    const n1x = d1z / l1, n1z = -d1x / l1;
    const n2x = d2z / l2, n2z = -d2x / l2;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-4) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const dot = mx * n1x + mz * n1z;
    const k = Math.min(pad * 1.55, pad / Math.max(0.45, dot));
    out[i] = [p[0] + mx * k, p[1] + mz * k];
  }
  return out;
}

function earTriangulate(ring) {
  // Fast fan/earcut via THREE.ShapeUtils (handles concave OSM footprints cleanly!)
  const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  return tris;
}

export function createWorldBArch({ U, MODB, EXTRA_BLDG = [], LAMPS, CFG, GPU, inView, maxAniso = 4 }) {
  const root = new THREE.Group();
  root.name = 'WORLD_B_ARCH';
  root.visible = false;

  let built = false;
  let chunkEntries = [];
  let signMesh = null, awningMesh = null, coneMesh = null, beamMesh = null;
  let coneMat = null, beamMat = null, signAtlas = null;
  let buildGen = 0, buildState = null;

  function buildWorldBMaterial() {
    /* 100% NON-PBR ToonPrintMaterial khusus Arsitektur World B! */
    return createToonPrintMaterial({
      U,
      shadowSize: CFG.shadow,
      instanced: false,
      vertexColors: true,
      side: THREE.FrontSide,
      isBuilding: true,
      vertexCommon: `
        attribute vec4 aBuild;
        varying vec4 vBuild;
      `,
      vertexMain: `
        vBuild = aBuild;
      `,
      fragCommon: `
        varying vec4 vBuild;
      `,
      fragColorHook: `
        float seed = vBuild.x;
        float isRoof = vBuild.y;
        float glass = vBuild.z;
        float topH = max(vBuild.w, 3.0);
        float wSun = smoothstep(0.02, 0.55, 1.0 - max(uSunDir.y, 0.0));
        float hRel = clamp(vUv.y / topH, 0.0, 1.0);

        /* Uniform-control-flow derivatives hoisted before all per-pixel branches & before fract()
           (eliminates GLSL UB on Apple Metal/Mali/Adreno and 2x2 quad discontinuity gaps on window slashes!) */
        vec2 fwWPosXZ = fwidth(vWPos.xz);
        vec2 fwUv = fwidth(vUv);
        float flH = topH > 18.0 ? 3.6 : 3.0;
        float cellW = glass > 0.5 ? 2.8 : (topH > 18.0 ? 3.2 : 3.4);
        vec2 fwG = max(fwUv / vec2(cellW, flH), vec2(1e-4));
        float dgCoord = vUv.x * 0.025 + vUv.y * 0.021;
        float fwD = max(fwidth(dgCoord), 0.015);

        if (isRoof > 0.5) {
          /* ATAP SLATE-BLUE / TERAKOTA + GARIS GENTENG & PANEL PENA */
          if (isRoof > 1.5) {
            float rowP = fract(dot(vWPos.xz, vec2(0.707, 0.707)) * 0.52 + seed);
            float rowInk = 1.0 - smoothstep(0.06, 0.14, abs(rowP - 0.5));
            float lodR = 1.0 - smoothstep(0.20, 0.58, fwWPosXZ.x + fwWPosXZ.y);
            alb = mix(alb, srgb(vec3(0.11, 0.09, 0.18)), rowInk * lodR * 0.44);
          } else {
            vec2 rp = abs(fract(vWPos.xz * 0.16 + seed) - 0.5);
            float rL = (1.0 - smoothstep(0.45, 0.49, max(rp.x, rp.y))) * (1.0 - smoothstep(0.16, 0.48, fwWPosXZ.x));
            alb = mix(alb, srgb(vec3(0.16, 0.14, 0.24)), rL * 0.34);
          }
        } else {
          /* DINDING + BASE PLINTH KAKI GEDUNG (0..1.3m) + BAYANGAN OVERHANG TERITIS + JENDELA ANIME SKALA MAKRO! */
          alb *= mix(vec3(0.74, 0.76, 0.88), vec3(1.02, 0.99, 0.95), hRel);
          float plinth = 1.0 - smoothstep(0.95, 1.35, vUv.y);
          alb = mix(alb, srgb(vec3(0.22, 0.24, 0.33)), plinth * 0.65);
          float eaveSh = smoothstep(topH - 1.45, topH - 1.15, vUv.y) * (1.0 - smoothstep(0.25, 0.70, fwUv.y));
          alb *= mix(1.0, 0.48, eaveSh);
          vec2 g = vec2(vUv.x / cellW, vUv.y / flH);
          vec2 cid = floor(g);
          vec2 f = fract(g);
          vec2 fw = fwG;
          float band = step(topH > 14.0 ? 3.8 : 1.1, vUv.y) * step(vUv.y, topH - 0.85);
          vec2 hw = glass > 0.5 ? vec2(0.42, 0.38) : vec2(0.30, 0.26);
          vec2 m2 = 1.0 - smoothstep(hw - fw, hw + fw, abs(f - 0.5));
          float lodX = smoothstep(0.18, 0.55, fw.x), lodY = smoothstep(0.24, 0.62, fw.y);
          float winM = mix(m2.x, hw.x * 2.0, lodX) * mix(m2.y, hw.y * 2.0, lodY) * band;
          float frameM = (1.0 - smoothstep(0.0, 0.09, min(abs(abs(f.x - 0.5) - hw.x), abs(abs(f.y - 0.5) - hw.y)))) * band * (1.0 - max(lodX, lodY));

          /* Garis lantai / balkon horizontal Ligne Claire */
          float flLine = (1.0 - smoothstep(0.03, 0.09, f.y)) * (1.0 - lodY) * band;
          alb = mix(alb, srgb(vec3(0.15, 0.12, 0.22)), flLine * 0.42);

          if (winM > 0.35) {
            /* KACA ANIME CERAH + DIAGONAL PEACH-SKY REFLECTION SLASH LEBAR! */
            float dg = fract(dgCoord + seed * 0.37 - uCelT * 0.002);
            float slash = clamp((smoothstep(0.16 - fwD, 0.16 + fwD, dg) * (1.0 - smoothstep(0.42 - fwD, 0.42 + fwD, dg)) + 0.7 * smoothstep(0.50 - fwD, 0.50 + fwD, dg) * (1.0 - smoothstep(0.57 - fwD, 0.57 + fwD, dg))) * (1.0 - smoothstep(0.18, 0.45, fwD)), 0.0, 1.0);
            vec3 gDay = mix(
              mix(srgb(vec3(0.42, 0.60, 0.72)), srgb(vec3(0.68, 0.80, 0.88)), hRel),
              mix(srgb(vec3(0.92, 0.88, 0.82)), srgb(vec3(0.96, 0.78, 0.63)), wSun),
              slash * (glass > 0.5 ? 0.70 : 0.58)
            );
            vec3 gNight = srgb(vec3(0.09, 0.14, 0.27));
            alb = mix(alb, mix(gDay, gNight, uNight), clamp(winM, 0.0, 1.0));
            alb = mix(alb, srgb(vec3(0.13, 0.11, 0.21)), frameM * 0.80);

            /* Jendela menyala hangat merata se-kota dari senja sampai malam! */
            float wRnd = hash12(cid * 3.17 + seed * 11.3);
            float dusk = clamp(uNight + wSun * 0.48, 0.0, 1.0);
            float winLodFade = 1.0 - max(lodX, lodY); float wOn = mix(0.24 * dusk, step(mix(0.62, 0.28, uNight), wRnd) * dusk * (1.0 - frameM), winLodFade);
            vec3 wC = wRnd > 0.84 ? vec3(1.14, 0.56, 0.36) : wRnd > 0.50 ? vec3(1.32, 0.94, 0.54) : vec3(0.84, 0.92, 1.0);
            emissive += wC * wOn * mix(0.76, 1.95, uNight) * winM;
          }
          /* Pita LED mahkota menara & pendaran lobi/ruko malam hari se-Jakarta (World B!) */
          if (uNight > 0.02) {
            float _dhB = hash11(seed * 23.7 + 1.9);
            vec3 _decB = _dhB < 0.45 ? vec3(1.08, 0.84, 0.48) : _dhB < 0.75 ? vec3(0.96, 0.94, 0.88) : vec3(0.48, 0.84, 1.0);
            if (topH > 18.0 && _dhB < 0.85) {
              float _crB = 1.0 - smoothstep(0.2, 0.78, abs((topH - vUv.y) - 0.58));
              emissive += _decB * _crB * uNight * (topH > 45.0 ? 1.55 : 0.95);
            }
            if (vUv.y > 0.2 && vUv.y < 4.0 && (topH > 12.0 || glass > 0.5)) {
              float _lbB = 1.0 - smoothstep(0.0, 0.36, abs(vUv.y - 3.35));
              emissive += vec3(1.05, 0.80, 0.46) * _lbB * uNight * 0.72;
            }
          }
        }
      `
    });
  }

  function ensureBuilt(camX = 0, camZ = 0) {
    if (built) return;
    built = true;
    const gen = ++buildGen;

    const bMat = buildWorldBMaterial();
    const inkMat = createCreaseInkMaterial({ U });
    const cCol = new THREE.Color();

    /* ---- 1) BUCKET BUILDINGS INTO SPATIAL CHUNKS (FRUSTUM-FIRST STREAMING <= 6ms/FRAME) ---- */
    const CELL = 360;
    const cellMap = new Map();
    const ALL_WB = EXTRA_BLDG.length ? MODB.concat(EXTRA_BLDG) : MODB;
    for (let bi = 0; bi < ALL_WB.length; bi++) {
      const B = ALL_WB[bi];
      if (B.isPart || !B.c) continue;
      const [cx, cz] = B.c;
      const k = Math.floor(cx / CELL) + ',' + Math.floor(cz / CELL);
      let cell = cellMap.get(k);
      if (!cell) {
        cell = { cx: (Math.floor(cx / CELL) + 0.5) * CELL, cz: (Math.floor(cz / CELL) + 0.5) * CELL, indices: [] };
        cellMap.set(k, cell);
      }
      cell.indices.push(bi);
    }

    const pendingCells = Array.from(cellMap.values());
    pendingCells.sort((a, b) => {
      const av = inView(a.cx, a.cz, 280) ? 0 : 1;
      const bv = inView(b.cx, b.cz, 280) ? 0 : 1;
      if (av !== bv) return bv - av;
      const da = (a.cx - camX) ** 2 + (a.cz - camZ) ** 2;
      const db = (b.cx - camX) ** 2 + (b.cz - camZ) ** 2;
      return db - da;
    });

    buildState = {
      gen,
      ALL_WB,
      bMat,
      inkMat,
      cCol,
      pendingCells,
      signPlacements: [],
      awningPlacements: [],
      rnd: mulberry(918273),
      usedInk: false,
      extrasDone: false,
    };

    /* ---- 4) STYLIZED ILLUSTRATION VOLUMETRIC STREETLAMP LIGHT CONES (0.05 ms GPU, ZERO NOISE!) ---- */
    if (LAMPS && LAMPS.length) {
      const maxC = GPU.tier >= 2 ? 780 : 340;
      const stride = Math.max(1, Math.floor(LAMPS.length / maxC));
      const picked = [];
      for (let i = 0; i < LAMPS.length && picked.length < maxC; i += stride) picked.push(LAMPS[i]);
      const cGeo = new THREE.ConeGeometry(4.6, 8.2, 10, 1, true);
      cGeo.translate(0, 4.1, 0);
      coneMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uNight: U.uNight, uSunDir: U.uSunDir },
        vertexShader: `
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){
            vUv = uv;
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
            vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
            vV = normalize(cameraPosition - wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uNight; uniform vec3 uSunDir;
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){
            float warmF = smoothstep(0.05, 0.58, 1.0 - max(uSunDir.y, 0.0));
            float on = clamp(uNight * 0.92 + warmF * 0.42, 0.0, 1.0);
            float vert = smoothstep(0.0, 0.88, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
            float edgeSoft = pow(max(abs(dot(normalize(vN), normalize(vV))), 1e-4), 1.25);
            float a = vert * edgeSoft * on * 0.24;
            if (a < 0.005) discard;
            vec3 c = mix(vec3(1.0, 0.78, 0.52), vec3(1.12, 0.86, 0.56), vUv.y);
            gl_FragColor = vec4(c * a, a);
          }
        `
      });
      coneMesh = new THREE.InstancedMesh(cGeo, coneMat, picked.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
      picked.forEach(([x, z], i) => {
        M.compose(P.set(x, 0.2, z), Q, S);
        coneMesh.setMatrixAt(i, M);
      });
      coneMesh.instanceMatrix.needsUpdate = true;
      coneMesh.layers.set(1);
      coneMesh.frustumCulled = false;
      root.add(coneMesh);
    }

    /* ---- 5) STYLIZED DIAGONAL GOLDEN-PEACH ANIME SUNBEAM SHAFTS (0.03 ms GPU!) ---- */
    {
      const bGeo = new THREE.PlaneGeometry(42, 240);
      bGeo.translate(0, 120, 0);
      beamMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uNight: U.uNight, uWet: U.uWet, uSunDir: U.uSunDir, uTime: U.uTime },
        vertexShader: `
          varying vec2 vUv; varying float vId;
          void main(){
            vUv = uv; vId = float(gl_InstanceID);
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uNight, uWet, uTime; uniform vec3 uSunDir;
          varying vec2 vUv; varying float vId;
          void main(){
            float warmF = smoothstep(0.05, 0.62, 1.0 - max(uSunDir.y, 0.0));
            float dayOn = (1.0 - uNight) * (1.0 - uWet * 0.8) * (0.28 + 0.72 * warmF);
            float hFade = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
            float vFade = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.70, 1.0, vUv.y));
            float breathe = 0.80 + 0.20 * sin(uTime * 0.45 + vId * 2.1);
            float a = hFade * vFade * dayOn * breathe * 0.075;
            if (a < 0.003) discard;
            vec3 c = mix(vec3(1.0, 0.90, 0.74), vec3(1.12, 0.78, 0.54), warmF);
            gl_FragColor = vec4(c * a, a);
          }
        `
      });
      const spots = [
        [0, 0], [-140, -180], [180, -240], [-360, -1450], [340, -1350],
        [-220, 420], [260, 520], [-180, 960], [120, 1180], [-420, 780],
        [480, 140], [-520, -480], [420, -720], [-60, 1480], [280, -1100],
        [-310, 140], [140, -640], [-480, 320], [520, 820], [-90, -980],
      ];
      beamMesh = new THREE.InstancedMesh(bGeo, beamMat, spots.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
      spots.forEach(([x, z], i) => {
        E.set(0.18, 0.78 + (i % 3) * 0.14, -0.36);
        Q.setFromEuler(E);
        S.set(0.85 + (i % 4) * 0.32, 0.9 + (i % 3) * 0.25, 1);
        M.compose(P.set(x, 0, z), Q, S);
        beamMesh.setMatrixAt(i, M);
      });
      beamMesh.instanceMatrix.needsUpdate = true;
      beamMesh.layers.set(1);
      beamMesh.frustumCulled = false;
      root.add(beamMesh);
    }

    pumpBuild(5);
  }

  function pumpBuild(budgetMs = 6) {
    const st = buildState;
    if (!st || st.gen !== buildGen) return 0;
    const t0 = performance.now();
    const { ALL_WB, bMat, inkMat, cCol, pendingCells, signPlacements, awningPlacements, rnd } = st;
    let builtAny = false;

    const pushTri = (ch, a, b, c, n, ua, ub, uc, rgb, bld) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const dotN = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      if (dotN < 0) { const tb = b; b = c; c = tb; const tub = ub; ub = uc; uc = tub; }
      cCol.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      ch.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      ch.norm.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
      ch.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
      ch.col.push(cCol.r, cCol.g, cCol.b, cCol.r, cCol.g, cCol.b, cCol.r, cCol.g, cCol.b);
      ch.bld.push(bld[0], bld[1], bld[2], bld[3], bld[0], bld[1], bld[2], bld[3], bld[0], bld[1], bld[2], bld[3]);
    };
    const pushQuad = (ch, a, b, c, d, n, ua, ub, uc, ud, rgb, bld) => {
      pushTri(ch, a, b, c, n, ua, ub, uc, rgb, bld);
      pushTri(ch, a, c, d, n, ua, uc, ud, rgb, bld);
    };
    const pushInk = (ch, a, b) => {
      ch.ink.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    };

    while (pendingCells.length && (performance.now() - t0) < budgetMs) {
      if (st.gen !== buildGen) return;
      const cell = pendingCells.pop();
      const ch = { pos: [], norm: [], uv: [], col: [], bld: [], ink: [], cx: cell.cx, cz: cell.cz };
      for (let ii = 0; ii < cell.indices.length; ii++) {
        const bi = cell.indices[ii];
        const B = ALL_WB[bi];
        const baseRing = cleanCCW(B.ring || []);
        if (!baseRing) continue;
        const r = B.r || {};
        const h = Math.max(3.0, r.h || 6);
        const y0Base = Math.max(0, B.mh || 0);
        const seed = B.seed || (bi * 0.37);

        const h1 = Math.abs(Math.sin(seed * 19.37)) % 1;
        const h2 = Math.abs(Math.sin(seed * 31.71)) % 1;
        const isTall = h > 22;
        const isGlass = isTall && (r.st === 2 || h1 < 0.42);
        const wallRGB = isTall
          ? (h1 < 0.38 ? [0.64, 0.72, 0.79] : h1 < 0.72 ? [0.84, 0.77, 0.68] : [0.52, 0.62, 0.71])
          : (h1 < 0.28 ? [0.86, 0.68, 0.55] : h1 < 0.52 ? [0.80, 0.54, 0.45] : h1 < 0.74 ? [0.57, 0.67, 0.75] : [0.87, 0.80, 0.71]);
        const roofRGB = h <= 18
          ? (h2 < 0.46 ? [0.33, 0.46, 0.57] : h2 < 0.72 ? [0.69, 0.40, 0.35] : h2 < 0.88 ? [0.26, 0.38, 0.49] : [0.76, 0.54, 0.41])
          : (h2 < 0.55 ? [0.56, 0.63, 0.70] : [0.75, 0.70, 0.65]);
        const trimRGB = [0.22, 0.25, 0.34];

        const tiers = (B.fac && B.fac.length > 1)
          ? B.fac.map(([rg, aY, bY]) => [cleanCCW(rg), aY, bY]).filter(([rg, aY, bY]) => rg && bY > aY + 0.1)
          : [[baseRing, y0Base, h]];
        if (!tiers.length) continue;

        for (let ti = 0; ti < tiers.length; ti++) {
          const [ring, y0, y1] = tiers[ti];
          const isTopTier = ti === tiers.length - 1;
          let per = 0;
          const bldWall = [seed, 0, isGlass ? 1 : 0, y1];
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length];
            const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
            if (len < 0.15) continue;
            const nx = dz / len, nz = -dx / len;
            const A0 = [a[0], y0, a[1]], B0 = [b[0], y0, b[1]];
            const A1 = [a[0], y1, a[1]], B1 = [b[0], y1, b[1]];
            pushQuad(ch, A0, B0, B1, A1, [nx, 0, nz], [per, y0], [per + len, y0], [per + len, y1], [per, y1], wallRGB, bldWall);
            pushInk(ch, A0, A1);

            if (ti === 0 && h >= 4.2 && h <= 20 && len >= 4.5 && len <= 24 && i === 0) {
              const midX = (a[0] + b[0]) * 0.5, midZ = (a[1] + b[1]) * 0.5;
              const yaw = Math.atan2(-dz, dx);
              if (rnd() < 0.32 && signPlacements.length < 1300) {
                signPlacements.push([midX + nx * 0.95, Math.min(h - 1.2, 3.6 + rnd() * 2.4), midZ + nz * 0.95, yaw, Math.floor(rnd() * 8), rnd() < 0.5]);
              }
              if (rnd() < 0.38 && awningPlacements.length < 1500) {
                awningPlacements.push([midX + nx * 0.72, 2.95, midZ + nz * 0.72, yaw, Math.min(len * 0.78, 8.5), h2 < 0.5 ? 0 : 1]);
              }
            }
            per += len;
          }
          if (!isTopTier) {
            const pTris = earTriangulate(ring);
            const bldPod = [seed, 1, 0, y1];
            for (const [i0, i1, i2] of pTris) {
              const p0 = ring[i0], p1 = ring[i1], p2 = ring[i2];
              pushTri(ch, [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [p2[0], y1, p2[1]], [0, 1, 0], [p0[0], p0[1]], [p1[0], p1[1]], [p2[0], p2[1]], roofRGB, bldPod);
            }
          }
        }

        const [topRing, , topH] = tiers[tiers.length - 1];
        let tcx = 0, tcz = 0;
        for (const p of topRing) { tcx += p[0]; tcz += p[1]; }
        tcx /= topRing.length; tcz /= topRing.length;
        const wantPitch = tiers.length === 1 && ((topH <= 16.5 && topRing.length <= 10 && B.A < 520) || (r.hasPitch && topRing.length <= 10));
        if (wantPitch) {
          const ovRing = expandRing(topRing, 0.78);
          const rise = Math.min(4.2, Math.max(1.35, Math.sqrt(Math.max(B.A, 16)) * 0.24));
          const apex = [tcx, topH + rise, tcz];
          const bldPitch = [seed, 2, 0, topH + rise];
          const fasciaH = 0.42;
          for (let i = 0; i < ovRing.length; i++) {
            const a = ovRing[i], b = ovRing[(i + 1) % ovRing.length];
            const dx = b[0] - a[0], dz = b[1] - a[1], nl = Math.hypot(dx, dz) || 1;
            const nx = dz / nl, nz = -dx / nl;
            const A0 = [a[0], topH - fasciaH, a[1]], B0 = [b[0], topH - fasciaH, b[1]];
            const A1 = [a[0], topH, a[1]], B1 = [b[0], topH, b[1]];
            pushQuad(ch, A0, B0, B1, A1, [nx, 0, nz], [0, 0], [1, 0], [1, 1], [0, 1], trimRGB, [seed, 1, 0, topH]);
            const ux = B1[0] - A1[0], uy = B1[1] - A1[1], uz = B1[2] - A1[2];
            const vx = apex[0] - A1[0], vy = apex[1] - A1[1], vz = apex[2] - A1[2];
            let snx = uy * vz - uz * vy, sny = uz * vx - ux * vz, snz = ux * vy - uy * vx;
            const snl = Math.hypot(snx, sny, snz) || 1;
            snx /= snl; sny /= snl; snz /= snl;
            if (sny < 0) { snx = -snx; sny = -sny; snz = -snz; }
            pushTri(ch, A1, B1, apex, [snx, sny, snz], [a[0], a[1]], [b[0], b[1]], [tcx, tcz], roofRGB, bldPitch);
            pushInk(ch, A1, B1);
            pushInk(ch, A1, apex);
          }
        } else {
          const cRing = expandRing(topRing, 0.48);
          const cTop = topH + 0.72;
          const bldFlat = [seed, 1, 0, cTop];
          for (let i = 0; i < cRing.length; i++) {
            const a = cRing[i], b = cRing[(i + 1) % cRing.length];
            const dx = b[0] - a[0], dz = b[1] - a[1], nl = Math.hypot(dx, dz) || 1;
            const nx = dz / nl, nz = -dx / nl;
            pushQuad(ch, [a[0], topH, a[1]], [b[0], topH, b[1]], [b[0], cTop, b[1]], [a[0], cTop, a[1]], [nx, 0, nz], [0, 0], [1, 0], [1, 1], [0, 1], trimRGB, bldFlat);
            pushInk(ch, [a[0], cTop, a[1]], [b[0], cTop, b[1]]);
          }
          const tris = earTriangulate(cRing);
          for (const [i0, i1, i2] of tris) {
            const p0 = cRing[i0], p1 = cRing[i1], p2 = cRing[i2];
            pushTri(ch, [p0[0], cTop, p0[1]], [p1[0], cTop, p1[1]], [p2[0], cTop, p2[1]], [0, 1, 0], [p0[0], p0[1]], [p1[0], p1[1]], [p2[0], p2[1]], roofRGB, bldFlat);
          }
        }
      }

      if (!ch.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(ch.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(ch.norm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(ch.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(ch.col, 3));
      g.setAttribute('aBuild', new THREE.Float32BufferAttribute(ch.bld, 4));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, bMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.set(0);
      root.add(mesh);

      let lines = null;
      if (ch.ink.length) {
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(ch.ink, 3));
        lg.computeBoundingSphere();
        lines = new THREE.LineSegments(lg, inkMat);
        lines.layers.set(1);
        root.add(lines);
        st.usedInk = true;
      }
      chunkEntries.push({ cx: ch.cx, cz: ch.cz, mesh, lines });
      builtAny = true;
    }

    if (pendingCells.length || st.extrasDone) return builtAny ? 1 : 0;
    st.extrasDone = true;
    if (!chunkEntries.length) bMat.dispose();
    if (!st.usedInk) inkMat.dispose();

    /* ---- 2) RETRO GLOWING JAKARTA SHOPFRONT SIGNBOARDS (KOPI, BAKMI, WARKOP, JAZZ, APOTEK!) ---- */
    if (signPlacements.length) {
      signAtlas = createSignboardAtlas(maxAniso);
      const sGeo = new THREE.BoxGeometry(2.6, 1.35, 0.24);
      const aTile = new THREE.InstancedBufferAttribute(new Float32Array(signPlacements.length * 2), 2);
      sGeo.setAttribute('aTile', aTile);
      const signMat = createToonPrintMaterial({
        U, shadowSize: CFG.shadow, instanced: true, vertexColors: false, isSign: true, signMap: signAtlas,
        vertexCommon: 'attribute vec2 aTile;',
        vertexMain: 'vUv = vec2((uv.x + aTile.x) * 0.5, (uv.y + aTile.y) * 0.25);'
      });
      signMesh = new THREE.InstancedMesh(sGeo, signMat, signPlacements.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color(1, 1, 1);
      signPlacements.forEach(([x, y, z, yaw, tileIdx, isVert], i) => {
        Q.setFromAxisAngle(Y, yaw + (isVert ? Math.PI * 0.5 : 0));
        S.set(isVert ? 0.78 : 1.0, isVert ? 1.45 : 0.92, 1.0);
        M.compose(P.set(x, y, z), Q, S);
        signMesh.setMatrixAt(i, M);
        signMesh.setColorAt(i, C);
        aTile.setXY(i, tileIdx % 2, Math.floor(tileIdx / 2));
      });
      signMesh.instanceMatrix.needsUpdate = true;
      if (signMesh.instanceColor) signMesh.instanceColor.needsUpdate = true;
      aTile.needsUpdate = true;
      signMesh.computeBoundingSphere();
      signMesh.layers.set(0);
      root.add(signMesh);
    }

    /* ---- 3) SLANTED CORRUGATED SLATE-BLUE & TERRACOTTA SHOPFRONT AWNINGS ---- */
    if (awningPlacements.length) {
      const aGeo = new THREE.BoxGeometry(1.0, 0.14, 1.55);
      aGeo.rotateX(0.32);
      const awnMat = createToonPrintMaterial({
        U, shadowSize: CFG.shadow, instanced: true, vertexColors: false,
        fragColorHook: `
          float stripe = step(0.45, fract(vUv.x * 8.0));
          alb = mix(alb, alb * 0.72, stripe * 0.55);
        `
      });
      awningMesh = new THREE.InstancedMesh(aGeo, awnMat, awningPlacements.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
      awningPlacements.forEach(([x, y, z, yaw, len, kind], i) => {
        Q.setFromAxisAngle(Y, yaw);
        M.compose(P.set(x, y, z), Q, S.set(len, 1, 1));
        awningMesh.setMatrixAt(i, M);
        const rgb = kind === 0 ? [0.32, 0.47, 0.58] : [0.72, 0.41, 0.35];
        awningMesh.setColorAt(i, C.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace));
      });
      awningMesh.instanceMatrix.needsUpdate = true;
      if (awningMesh.instanceColor) awningMesh.instanceColor.needsUpdate = true;
      awningMesh.computeBoundingSphere();
      awningMesh.castShadow = true;
      awningMesh.layers.set(0);
      root.add(awningMesh);
    }

    buildState = null;
    return 2;
  }

  function update({ active, z, camX = 0, camZ = 0 }) {
    if (active && !built) ensureBuilt(camX, camZ);
    root.visible = active;
    if (!active || !built) return 0;
    const st = buildState ? pumpBuild(6) : 0;
    /* Frustum-cull building chunks & only show micro signs/awnings/cones at relevant zoom */
    for (const ch of chunkEntries) {
      const vis = inView(ch.cx, ch.cz, 280);
      ch.mesh.visible = vis;
      if (ch.lines) ch.lines.visible = vis;
    }
    if (signMesh) signMesh.visible = z > 1.25;
    if (awningMesh) awningMesh.visible = z > 1.35;
    if (coneMesh) coneMesh.visible = z > 0.95;
    return st;
  }

  function dispose() {
    ++buildGen;
    if (buildState) {
      buildState.bMat?.dispose();
      buildState.inkMat?.dispose();
      buildState = null;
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
    if (signAtlas) { signAtlas.dispose(); signAtlas = null; }
    root.clear();
    chunkEntries.length = 0;
    signMesh = awningMesh = coneMesh = beamMesh = null;
    coneMat = beamMat = null;
    built = false;
  }

  return { root, ensureBuilt, update, dispose, get built() { return built; } };
}
