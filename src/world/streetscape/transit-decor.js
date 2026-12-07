import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function initTransitDecor(ctx) {
  const {
    ARCH, BID, FT, GB, GLSL_COMMON, HSTAND, ISTANA_BOUND, LK, MA_BOUND, MODB, OCC, PICK, R, RAILPL, REC, ROADS, U, addFeat, areaR, bronze, buildingMat, centroid, colorize, flatPoly, goldM, hj, hoverable, inBld, inRing, insetRing, lampLM, monasMarble, orient, patch, pts2, rep, roadNear, rr, scene, setMeta, spireM, stoneLM, tileM, toXZ, waterMat
  } = ctx;
{
  const V2 = (a, b) => new THREE.Vector2(a, b), V3 = (a, b, c) => new THREE.Vector3(a, b, c), clean = g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
  const finM = patch(new THREE.MeshStandardMaterial({ color: 0xb59466, roughness: 0.5, metalness: 0.25 }), 'sarFin', hoverable);
  const batikM = patch(new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 0.45, metalness: 0.45, side: THREE.DoubleSide }), 'batik', sh => { hoverable(sh);
    /* kawung: empat elips mengelilingi pusat sel 1,2 m dengan smooth aperture closing (nol snap 1-frame di skala 50m!) */
    sh.fragmentShader = rep(sh.fragmentShader, '#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float _bFw = 0.0, _bOpen = 1.0;
      { vec2 P = vec2(vWPos.x + vWPos.z, vWPos.y) / 1.2;
        vec2 _bf2 = fwidth(P); _bFw = max(_bf2.x, _bf2.y);
        _bOpen = 1.0 - smoothstep(0.14, 0.34, _bFw);
        if (_bOpen > 0.02) {
          vec2 q = fract(P) - 0.5; q = vec2(q.x + q.y, q.x - q.y) * 0.7071; float keep = 0.0;
          float _holeR = 0.55 * _bOpen, _closeK = 1.0 - _bOpen;
          for (int k = 0; k < 4; k++) { vec2 c = k == 0 ? vec2(0.22, 0.0) : k == 1 ? vec2(-0.22, 0.0) : k == 2 ? vec2(0.0, 0.22) : vec2(0.0, -0.22); vec2 d = q - c; vec2 ax = k < 2 ? vec2(0.19, 0.11) : vec2(0.11, 0.19);
            float e = length(d / ax); keep = max(keep, step(e, 1.0 + _closeK * 0.65) * (1.0 - step(e, _holeR)) + step(e, 0.25 + _closeK * 0.35)); }
          keep = max(keep, step(length(q), 0.06 + _closeK * 0.5)); keep = max(keep, step(0.47 - _closeK * 0.48, max(abs(fract(P.x) - 0.5), abs(fract(P.y) - 0.5))));
          if (keep < 0.5) discard;
        } }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(0.76, 1.0, _bOpen);'); });
  const out = { fin: [], batik: [], stone: [], water: [], bronze: [], roof: [], tile: [] }, put = (k, g, id) => out[k].push(setMeta(clean(g), id ?? -1));
  if (ctx.state.SARINAH) { const { x0, x1, z0, z1, T, pod, h, id } = ctx.state.SARINAH;
    /* pilaster: profil Shape (sirip meruncing berbibir) diekstrusi tegak, tiap 3 m di muka timur & barat menara */
    const fs = new THREE.Shape(); fs.moveTo(-0.22, 0); fs.lineTo(0.22, 0); fs.lineTo(0.16, 0.62); fs.lineTo(0.08, 0.7); fs.lineTo(-0.08, 0.7); fs.lineTo(-0.16, 0.62); fs.lineTo(-0.22, 0);
    const fin = new THREE.ExtrudeGeometry(fs, { depth: h - pod + 0.8, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const tx0 = T[0][0], tx1 = T[1][0], tz0 = T[0][1], tz1 = T[2][1];
    for (let z = tz0 + 1.5; z < tz1 - 1; z += 3) for (const [x, rot] of [[tx1, Math.PI / 2], [tx0, -Math.PI / 2]]) put('fin', fin.clone().rotateY(rot).translate(x, pod, z), id);
    for (let x = tx0 + 1.5; x < tx1 - 1; x += 3) for (const [z, rot] of [[tz0, Math.PI], [tz1, 0]]) put('fin', fin.clone().rotateY(rot).translate(x, pod, z), id);
    { const wx = tx1 - tx0 + 2.2, wz = tz1 - tz0 + 2.2, cx = (tx0 + tx1) / 2, cz = (tz0 + tz1) / 2; for (const sd of [-1, 1]) { put('fin', new THREE.BoxGeometry(wx, 0.9, 1.1).translate(cx, h + 0.35, cz + sd * (wz / 2 - 0.55)), id); put('fin', new THREE.BoxGeometry(1.1, 0.9, wz).translate(cx + sd * (wx / 2 - 0.55), h + 0.35, cz), id); } } // lis mahkota keliling (cincin, bukan pelat)
    /* second skin podium: layar perforasi motif kawung 1 m di luar dinding podium, lantai 1–4 */
    const ring = [[x0 - 1, z0 - 1], [x1 + 1, z0 - 1], [x1 + 1, z1 + 1], [x0 - 1, z1 + 1]], P = [];
    for (let k = 0; k < 4; k++) { const a = ring[k], b = ring[(k + 1) % 4], y0 = 4.4, y1 = pod - 0.6; P.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]); }
    const sk = new THREE.BufferGeometry(); sk.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); sk.computeVertexNormals(); put('batik', sk, id);
    for (let k = 0; k <= 12; k++) put('stone', new THREE.CylinderGeometry(0.45, 0.45, 4.4, 14).translate(x1 + 1, 2.2, z0 + (z1 - z0) * k / 12), id); // pilotis di muka Thamrin
    /* kolam pantul (sisi kanan lobi) & amfiteater menghadap Thamrin, hanya bila tidak menabrak jalan */
    const free = (x, z) => !roadNear(x, z, -1, 1.5);
    const pz0 = z0 + 6, pz1 = z0 + 34, px0 = x1 + 3, px1 = x1 + 13;
    if (free(px1, pz0) && free(px1, pz1)) { put('stone', LK.ext([[[px0, pz0], [px1, pz0], [px1, pz1], [px0, pz1]], [[px0 + 0.6, pz0 + 0.6], [px0 + 0.6, pz1 - 0.6], [px1 - 0.6, pz1 - 0.6], [px1 - 0.6, pz0 + 0.6]]], 0, 0.55), id);
      out.water.push(flatPoly([[[px0 + 0.6, pz0 + 0.6], [px1 - 0.6, pz0 + 0.6], [px1 - 0.6, pz1 - 0.6], [px0 + 0.6, pz1 - 0.6]]], 0.42, id)); }
    const ac = [x1 + 4, z1 - 22]; if (free(ac[0] + 12, ac[1])) { const prof = [V2(3, 0)]; for (let k = 0; k < 6; k++) prof.push(V2(3 + k * 1.6, 0.42 * (k + 1)), V2(3 + (k + 1) * 1.6, 0.42 * (k + 1))); prof.push(V2(3 + 6 * 1.6, 0));
      put('stone', new THREE.LatheGeometry(prof, 24, Math.PI, Math.PI).translate(ac[0], 0, ac[1]), id); } // setengah lingkaran, sisi terbuka ke timur
    /* polesan Sarinah revitalisasi 2022: kanopi drop-off muka Jl. Thamrin (barat x0) + pita LED mahkota hangat + pergola Skydeck di atap podium! */
    { const czS = (z0 + z1) / 2, sarGlowM = patch(new THREE.MeshStandardMaterial({ color: 0xffe8ba, roughness: 0.22, emissive: 0xffc668, emissiveIntensity: 0.03 }), 'sarGlow', sh => {
        sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.25, 0.88, 0.42) * (0.18 + 1.1 * uNight);'); });
      const sG = [];
      /* kanopi drop-off barat menghadap Jl. M.H. Thamrin + 4 kolom */
      put('fin', new THREE.BoxGeometry(5.2, 0.48, 24).translate(x0 - 2.6, 5.2, czS), id);
      for (const dz of [-10, -3.5, 3.5, 10]) put('stone', new THREE.CylinderGeometry(0.32, 0.36, 5.1, 10).translate(x0 - 4.5, 2.55, czS + dz), id);
      sG.push(new THREE.BoxGeometry(4.2, 0.14, 22).translate(x0 - 2.6, 4.92, czS));
      /* cincin LED mahkota menara Sarinah + pita cahaya hangat belakang second-skin batik kawung + pergola Skydeck */
      const cxT = (tx0 + tx1) / 2, czT = (tz0 + tz1) / 2, wT = tx1 - tx0 + 2.4, dT = tz1 - tz0 + 2.4;
      for (const sd of [-1, 1]) { sG.push(new THREE.BoxGeometry(wT, 0.32, 0.38).translate(cxT, h + 0.9, czT + sd * (dT / 2 - 0.15))); sG.push(new THREE.BoxGeometry(0.38, 0.32, dT).translate(cxT + sd * (wT / 2 - 0.15), h + 0.9, czT)); }
      sG.push(new THREE.BoxGeometry(0.28, 0.28, z1 - z0).translate(x0 - 0.8, pod - 0.35, czS));
      /* pergola & kanopi Skydeck Sarinah di atas podium sisi barat (menghadap Jl. Thamrin!) */
      for (let z = z0 + 12; z <= z1 - 12; z += 5.5) put('fin', new THREE.BoxGeometry(11, 0.26, 0.36).translate(x0 + 10, pod + 3.6, z), id);
      for (const dz of [-28, -14, 0, 14, 28]) for (const dx of [5.5, 14.5]) put('fin', new THREE.CylinderGeometry(0.18, 0.22, 3.6, 8).translate(x0 + dx, pod + 1.8, czS + dz), id);
      const gmS = new THREE.Mesh(mergeGeometries(sG.map(g => clean(g))), sarGlowM); scene.add(gmS); }
    FT[id].note = 'Pencakar langit pertama Jakarta, 74 m, 15 lantai (Wikipedia). Pilaster tegak warna tanah, second skin motif batik di podium, Skydeck, kolam pantul & amfiteater (Kompas 2022).'; }
  /* ---------- STASIUN MRT BUNDARAN HI & THAMRIN: 6 PAVILIUN PINTU MASUK KACA + ESKALATOR TURUN + TOTEM BIRU-HIJAU MRT JAKARTA ---------- */
  {
    const mrtDark = patch(new THREE.MeshStandardMaterial({ color: 0x1d2229, roughness: 0.36, metalness: 0.56 }), 'mrtDark', hoverable);
    const mrtNavy = patch(new THREE.MeshStandardMaterial({ color: 0x004b8d, roughness: 0.32, metalness: 0.25 }), 'mrtNavy', hoverable);
    const mrtGreen = patch(new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.32, metalness: 0.18 }), 'mrtGreen', hoverable);
    const mrtGlass = patch(new THREE.MeshStandardMaterial({ color: 0x5c9ac0, roughness: 0.08, metalness: 0.10, transparent: true, opacity: 0.66, depthWrite: false, side: THREE.DoubleSide }), 'mrtGlass', hoverable);
    const mrtGlow = patch(new THREE.MeshStandardMaterial({ color: 0xeaf6ff, roughness: 0.18, emissive: 0x8fd6ff, emissiveIntensity: 0.06 }), 'mrtGlow', sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.95, 1.38, 1.75) * (0.04 + 1.55 * uNight);'); });
    const M_DK = [], M_NV = [], M_GR = [], M_GL = [], M_LW = [], M_ST = [];
    const inBldM = (x, z) => inBld(x, z, 1.2);
    /* titik trotoar lebar Jl. M.H. Thamrin: 4 pintu Stasiun MRT Bundaran HI (barat: PI/Grand Hyatt, timur: Wisma Nusantara/Pullman) + 2 pintu MRT Sarinah/Thamrin */
    const MRT_SPOTS = [
      [-520.5, 1142, 0.04, 1],  // MRT Bundaran HI Pintu A (trotoar barat / Grand Hyatt)
      [-520.5, 1068, 0.04, 1],  // MRT Bundaran HI Pintu B (trotoar barat / The Plaza)
      [-463.5, 1138, 0.04, -1], // MRT Bundaran HI Pintu C (trotoar timur / Wisma Nusantara)
      [-463.5, 1066, 0.04, -1], // MRT Bundaran HI Pintu D (trotoar timur / Pullman)
      [-470.0, 468, 0.04, -1],  // MRT Thamrin Pintu E (trotoar timur / depan Sarinah)
      [-514.0, 468, 0.04, 1],   // MRT Thamrin Pintu F (trotoar barat / seberang Sarinah)
    ];
    for (const [ax, az, yaw, sideDir] of MRT_SPOTS) {
      /* snap otomatis di trotoar bila titik persis menyentuh aspal atau dinding gedung */
      let cx = ax, cz = az, ok = false;
      for (const [ox, oz] of [[0, 0], [sideDir * -2.2, 0], [sideDir * 2.2, 0], [sideDir * -4.2, 0], [0, 3], [0, -3]]) {
        const tx = ax + ox, tz = az + oz;
        if (!roadNear(tx, tz, -1, 1.3) && !roadNear(tx, tz + 5, -1, 1.1) && !roadNear(tx, tz - 5, -1, 1.1) && !inBldM(tx, tz)) { cx = tx; cz = tz; ok = true; break; }
      }
      if (!ok) continue;
      const putM = (arr, w, h, d, lx, ly, lz, rx = 0) => {
        const g = new THREE.BoxGeometry(w, h, d);
        if (rx) g.rotateX(rx);
        g.rotateY(yaw).translate(cx + lx, ly, cz + lz);
        arr.push(clean(g));
      };
      /* 1) kerangka pelat granit + lubang tangga eskalator turun + anak tangga rapi */
      putM(M_ST, 4.4, 0.26, 12.2, 0, 0.13, 0);
      putM(M_DK, 3.1, 0.2, 8.8, 0, 0.24, -0.4); // lubang eskalator gelap
      for (let s = 0; s < 6; s++) putM(M_ST, 2.7, 0.14, 0.55, 0, 0.26 - s * 0.03, 3.4 - s * 0.85);
      /* 2) dinding kaca pengaman kiri-kanan & belakang tangga eskalator */
      for (const sx of [-1.72, 1.72]) putM(M_GL, 0.08, 1.25, 10.2, sx, 0.88, -0.4);
      putM(M_GL, 3.5, 1.25, 0.08, 0, 0.88, -5.5);
      /* 3) kanopi melayang baja gelap + atap kaca laminasi biru-jernih + strip LED putih terang di plafon */
      putM(M_DK, 4.7, 0.24, 12.8, 0, 3.65, 0);
      putM(M_GL, 4.1, 0.1, 12.0, 0, 3.82, 0);
      putM(M_LW, 3.6, 0.12, 11.4, 0, 3.5, 0);
      for (const sx of [-1.88, 1.88]) for (const sz of [-5.2, 0, 5.2]) putM(M_DK, 0.22, 3.45, 0.22, sx, 1.92, sz);
      /* 4) TOTEM MRT JAKARTA (pilar biru dongker + strip hijau emerald + kotak cahaya M bercahaya terang!) */
      const tx0 = sideDir * 2.55, tz0 = 6.8;
      putM(M_DK, 1.05, 0.35, 0.58, tx0, 0.18, tz0);       // umpak dasar hitam
      putM(M_NV, 0.82, 3.4, 0.34, tx0, 2.05, tz0);        // badan biru MRT Jakarta
      putM(M_GR, 0.2, 3.4, 0.37, tx0 + 0.26, 2.05, tz0);  // aksen hijau MRT Jakarta
      putM(M_LW, 0.86, 0.92, 0.38, tx0, 4.22, tz0);       // lightbox M bercahaya terang di puncak totem
      putM(M_NV, 0.9, 0.14, 0.42, tx0, 4.72, tz0);
    }
    const addMrt = (arr, m, cast = true) => { if (!arr.length) return; const me = new THREE.Mesh(mergeGeometries(arr), m); me.castShadow = cast; me.receiveShadow = true; scene.add(me); };
    addMrt(M_ST, stoneLM, false); addMrt(M_DK, mrtDark, true); addMrt(M_NV, mrtNavy, true); addMrt(M_GR, mrtGreen, false); addMrt(M_GL, mrtGlass, false); addMrt(M_LW, mrtGlow, false);
  }
  /* kanopi jumbo Atelier 6 (1987) di sudut Ramayana–Ganesha, ditopang rangka ruang Mero (Wikipedia): pelat atap + kisi diagonal rangka + kolom bulat */
  if (ctx.state.HOTELI) { const [cx, cz] = ctx.state.HOTELI.c, x0 = cx + 6, x1 = cx + 42, z0 = cz + 1, z1 = cz + 22, y = 8.2;
    put('roof', new THREE.BoxGeometry(x1 - x0, 0.25, z1 - z0).translate((x0 + x1) / 2, y + 1.3, (z0 + z1) / 2), ctx.state.HOTELI.id);
    for (let t = -40; t <= 40; t += 2.4) for (const sgn of [1, -1]) { const ax = (x0 + x1) / 2 + t, L = Math.min(x1 - x0, z1 - z0) * 1.45; const g = new THREE.BoxGeometry(L, 0.09, 0.09).rotateY(sgn * Math.PI / 4).translate(ax, y + 0.6, (z0 + z1) / 2);
      const pa = g.attributes.position; let ok = true; for (let i = 0; i < pa.count; i++) { pa.setX(i, Math.min(x1, Math.max(x0, pa.getX(i)))); pa.setZ(i, Math.min(z1, Math.max(z0, pa.getZ(i)))); } put('roof', g, ctx.state.HOTELI.id); }
    for (const [x, z] of [[x0 + 2, z0 + 2], [x1 - 2, z0 + 2], [x0 + 2, z1 - 2], [x1 - 2, z1 - 2], [(x0 + x1) / 2, z0 + 2], [(x0 + x1) / 2, z1 - 2]]) put('stone', new THREE.CylinderGeometry(0.35, 0.45, y + 0.5, 14).translate(x, (y + 0.5) / 2, z), ctx.state.HOTELI.id); }
  /* Ramayana Terrace: atap daun = permukaan meruncing di kedua ujung (denah elips runcing), bubungan tengah, tepi melengkung turun, ujung terangkat */
  { const r = REC.b.find(b => b.id === 'w1509577460'), fid = BID.get('w1509577460');
    if (r) { const ring = orient(r.r.map(pts2))[0], o = ARCH.obb(ring), L = (o.u1 - o.u0) * 1.18, W = (o.v1 - o.v0) * 1.25, cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2, y = r.h, NU = 28, NV = 10;
      const Q = (i, j) => { const s = i / NU * 2 - 1, t = j / NV * 2 - 1, wv = Math.pow(Math.max(0, 1 - s * s), 0.75), [x, z] = o.P(cu + s * L / 2, cv + t * wv * W / 2); return [x, y + 0.3 + 3.2 * (1 - Math.abs(t)) * wv + 1.6 * s ** 4 - 0.6 * t * t, z]; };
      const pos = []; for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = Q(i, j), b = Q(i + 1, j), c = Q(i + 1, j + 1), d = Q(i, j + 1); pos.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); put('roof', g, fid);
      if (fid !== undefined) FT[fid].note = 'Restoran Ramayana (1962) beratap berbentuk daun (setiapgedung.id). Lengkung atap: interpretasi foto.'; } }
  /* Museum Nasional: kini dirender penuh 4-pilar (Gedung A + Gedung B + Kolam Gajah Salib + Meriam + Amfiteater) di blok Medan Merdeka Barat */
  { const r = REC.b.find(b => b.id === 'r9123397'), fid = BID.get('r9123397');
    if (r && r.lm?.kind !== 'own') { const ring = orient(r.r.map(pts2))[0]; let xm = -1e9, zs = 0, n = 0; for (const [x, z] of ring) { xm = Math.max(xm, x); } for (const [x, z] of ring) if (x > xm - 3) { zs += z; n++; }
      let ex = xm + 14, ez = zs / n; for (let k = 0; k < 8 && roadNear(ex, ez, -1, 2); k++) ex -= 2;
      const G = (g, k) => put(k, g.translate(ex, 0, ez), fid);
      /* pilar penyangga berhias ornamen Borobudur (Kompas: foto Woodbury & Page) + pagar besi melingkar */
      G(new THREE.LatheGeometry([V2(0, 0), V2(2.3, 0), V2(2.3, 0.35), V2(2.0, 0.45), V2(1.75, 0.6), V2(1.75, 2.6), V2(1.95, 2.7), V2(1.95, 2.95), V2(2.1, 3.05), V2(2.1, 3.2), V2(0, 3.2)], 4, Math.PI / 4).scale(1.25, 1, 0.8), 'stone');
      for (const yy of [1.2, 1.9]) G(new THREE.TorusGeometry(1.78, 0.07, 6, 4, Math.PI * 2).rotateX(Math.PI / 2).rotateY(Math.PI / 4).scale(1.25, 1, 0.8).translate(0, yy, 0), 'stone'); // pita relief
      for (let k = 0; k < 28; k++) { const a = k / 28 * 6.2832; G(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 5).translate(Math.cos(a) * 3.6, 0.6, Math.sin(a) * 3.6), 'roof'); }
      for (const yy of [0.25, 1.15]) G(new THREE.TorusGeometry(3.6, 0.035, 5, 48).rotateX(Math.PI / 2).translate(0, yy, 0), 'roof');
      const Y = 3.2, e = (r0, a, b, c, sx, sy, sz) => G(new THREE.SphereGeometry(r0, 14, 10).scale(sx, sy, sz).translate(a, Y + b, c), 'bronze'), tb = (pts, rr) => G(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([a, b, c]) => V3(a, Y + b, c))), 12, rr, 8), 'bronze');
      e(1.0, 0, 1.55, 0, 1.45, 0.95, 0.85); e(0.55, 1.35, 2.05, 0, 1.0, 1.0, 0.9); // badan & kepala (menghadap +x = timur)
      for (const sd of [-1, 1]) { e(0.5, 1.15, 2.05, sd * 0.55, 0.25, 1.1, 0.95); tb([[1.75, 1.75, sd * 0.25], [2.05, 1.55, sd * 0.32], [2.2, 1.4, sd * 0.3]], 0.07); } // telinga & gading
      tb([[1.8, 1.9, 0], [2.15, 1.3, 0], [2.2, 0.7, 0], [2.0, 0.35, 0]], 0.15); tb([[-1.4, 1.8, 0], [-1.55, 1.3, 0], [-1.5, 0.95, 0]], 0.05); // belalai & ekor
      for (const [lx, lz] of [[0.9, 0.42], [0.9, -0.42], [-0.85, 0.42], [-0.85, -0.42]]) G(new THREE.LatheGeometry([V2(0.32, 0), V2(0.3, 0.6), V2(0.27, 1.2), V2(0.3, 1.25), V2(0, 1.25)], 12).translate(lx, Y, lz), 'bronze');
      /* halaman dalam dikelilingi kolom Doria (Nusantara62/Album Cagar Budaya Nasional): kolom lathe tiap 3,4 m, 2,4 m dari dinding halaman, atap selasar miring */
      for (const hole of orient(r.r.map(pts2)).slice(1)) { const hr = hole.slice().reverse(), inn = insetRing(hr, 2.4); if (!inn) continue;
        const col = [V2(0, 0), V2(0.44, 0), V2(0.44, 0.16), V2(0.36, 0.22), V2(0.31, 5.3), V2(0.36, 5.42), V2(0.47, 5.6), V2(0, 5.6)];
        for (let k = 0; k < inn.length; k++) { const a = inn[k], b = inn[(k + 1) % inn.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-4) continue; for (let u = 0; u < l; u += 3.4) { const x = a[0] + (b[0] - a[0]) * u / l, z = a[1] + (b[1] - a[1]) * u / l;
          put('stone', new THREE.LatheGeometry(col, 12).translate(x, 0, z), fid); put('stone', new THREE.BoxGeometry(1.05, 0.28, 1.05).translate(x, 5.74, z), fid); } }
        const pos = []; for (let k = 0; k < hr.length; k++) { const a = hr[k], b = hr[(k + 1) % hr.length], c = inn[(k + 1) % inn.length], d = inn[k]; const A = [a[0], 7.6, a[1]], B = [b[0], 7.6, b[1]], C = [c[0], 6.2, c[1]], D = [d[0], 6.2, d[1]];
          pos.push(...A, ...B, ...C, ...A, ...C, ...D, ...A, ...C, ...B, ...A, ...D, ...C); const E = [c[0], 5.88, c[1]], F = [d[0], 5.88, d[1]]; pos.push(...D, ...C, ...E, ...D, ...E, ...F, ...D, ...E, ...C, ...D, ...F, ...E); }
        const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.computeVertexNormals(); put('roof', rg, fid); }
      /* atap perisai sayap keliling halaman: bidang miring dari tepi luar & tepi halaman naik ke bubungan di tengah sayap (lebar sayap dari jarak ring luar–halaman) */
      { const rg2 = orient(r.r.map(pts2)), outer = rg2[0], off = (rg, dd) => { const n = rg.length; return rg.map((p, i) => { const a = rg[(i - 1 + n) % n], b = rg[(i + 1) % n], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
          const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1], n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2]; let m = [n1[0] + n2[0], n1[1] + n2[1]]; const ml = Math.hypot(...m) || 1; m = [m[0] / ml, m[1] / ml]; const k = dd / Math.max(0.45, m[0] * n1[0] + m[1] * n1[1]); return [p[0] - m[0] * k, p[1] - m[1] * k]; }); };
        const holes = rg2.slice(1).map(h => h.slice().reverse()); let dmin = 1e9; for (const h of holes) for (const q of h) for (let k = 0; k < outer.length; k++) { const a2 = outer[k], b2 = outer[(k + 1) % outer.length], dx = b2[0] - a2[0], dz = b2[1] - a2[1], t = Math.max(0, Math.min(1, ((q[0] - a2[0]) * dx + (q[1] - a2[1]) * dz) / (dx * dx + dz * dz || 1))); dmin = Math.min(dmin, Math.hypot(a2[0] + dx * t - q[0], a2[1] + dz * t - q[1])); }
        const half = Math.min(9, dmin < 1e8 ? dmin / 2 : 9), y0 = r.h + 0.95, y1 = y0 + half * 0.55, pos = [], slope = (lo, hi) => { for (let k = 0; k < lo.length; k++) { const k2 = (k + 1) % lo.length, A = [lo[k][0], y0, lo[k][1]], B = [lo[k2][0], y0, lo[k2][1]], C = [hi[k2][0], y1, hi[k2][1]], D = [hi[k][0], y1, hi[k][1]]; pos.push(...A, ...B, ...C, ...A, ...C, ...D, ...A, ...C, ...B, ...A, ...D, ...C); } };
        slope(off(outer, -0.8), off(outer, half)); for (const h of holes) slope(off(h, 0.6), off(h, -half));
        if (dmin / 2 > 9.5) { try { const capG = flatPoly([off(outer, half), ...holes.map(h => off(h, -half).slice().reverse())], y1, fid); for (const k of Object.keys(capG.attributes)) if (k !== 'position' && k !== 'normal') capG.deleteAttribute(k); out.tile.push(setMeta(capG.index ? capG.toNonIndexed() : capG, fid)); } catch (e) {} } /* sayap lebar > 19 m: dak datar di ketinggian bubungan menutup sisa, bukan lubang ke atap beton */
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); out.tile.push(setMeta(g, fid)); }
      if (fid !== undefined) FT[fid].note = (FT[fid].note || '') + ' Atap perisai sayap: interpretasi (warna & kemiringan).' + ' Patung gajah perunggu hadiah Raja Chulalongkorn 1871 di halaman depan ("Museum Gajah"); bentuk: interpretasi.'; } }
  /* ---------- VIDEOTRON / LED EKSTERIOR & VIDEOTRON TEPI JALAN BERFONDASI HITAM:
     1) Videotron fasad gedung DIJAMIN menempel di LUAR dinding eksterior yang menghadap jalan terbuka (verifikasi line-of-sight bebas gedung lain di depan,
        TIDAK PERNAH masuk ke dalam halaman/courtyard gedung seperti bug lama di belakang Hotel Indonesia!).
     2) Videotron tepi jalan khas Jakarta: berdiri gagah di trotoar/tepi jalan dengan FONDASI HITAM matte bertingkat + pilar baja hitam pekat +
        kabinet bezel hitam + layar LED animasi terang (di sekitar Bundaran HI, Grand Indonesia, Jl. Teluk Betung, Thamrin, Sudirman, Kebon Sirih, dsb.) ---------- */
  { const P = [], UV = [], SZ = [], SD = [], FR = [];
    const inRingAny = (x, z, pad = 0.0) => inBld(x, z, pad);
    const isSterileVT = (x, z) => (ISTANA_BOUND?.length >= 3 && inRing(x, z, ISTANA_BOUND)) || (MA_BOUND?.length >= 3 && inRing(x, z, MA_BOUND)) || (ctx.state.MONAS && Math.abs(x - ctx.state.MONAS.c[0]) < 270 && Math.abs(z - ctx.state.MONAS.c[1]) < 270) || (ctx.state.HIREC && ctx.state.HI && Math.hypot(x - ctx.state.HI.c[0], z - ctx.state.HI.c[1]) < 165);
    /* kabinet videotron menempel di LUAR dinding (standoff +1,35 m ke arah normal luar nx,nz, bingkai baja hitam) */
    const panel = (cx, y0, cz, tx, tz, w, h, seed, id, off = 1.35, doubleSide = false, noFrame = false) => {
      const nx = tz, nz = -tx;
      const emitFace = (dir) => {
        const dOff = dir > 0 ? (off + 0.04) : -0.04;
        const ox = cx + nx * dOff, oz = cz + nz * dOff;
        const tDir = dir > 0 ? 1 : -1;
        const c = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map(([u, v]) => [ox + tx * u * tDir, y0 + v, oz + tz * u * tDir, u + w / 2, v]);
        for (const k of [0, 1, 2, 0, 2, 3]) { P.push(c[k][0], c[k][1], c[k][2]); UV.push(c[k][3], c[k][4]); SZ.push(w, h); SD.push(seed + (dir < 0 ? 3.7 : 0)); }
      };
      emitFace(1);
      if (doubleSide) emitFace(-1);
      if (!noFrame) {
        const B3 = new THREE.Matrix4().makeBasis(new THREE.Vector3(tx, 0, tz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz));
        const g = new THREE.BoxGeometry(w + 0.56, h + 0.56, off);
        g.applyMatrix4(B3.clone().setPosition(cx + nx * off / 2, y0 + h / 2, cz + nz * off / 2));
        FR.push(setMeta(clean(g), id ?? -1));
      }
    };
    const curvedPanel = (cx, y0, cz, radius, arcStart, arcSpan, h, seed, segs = 12) => {
      const arcLen = Math.abs(arcSpan) * radius;
      const triOrder = arcSpan >= 0 ? [0, 3, 2, 0, 2, 1] : [0, 1, 2, 0, 2, 3];
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs, t1 = (s + 1) / segs;
        const a0 = arcStart + t0 * arcSpan, a1 = arcStart + t1 * arcSpan;
        const x0 = cx + Math.cos(a0) * radius, z0 = cz + Math.sin(a0) * radius;
        const x1 = cx + Math.cos(a1) * radius, z1 = cz + Math.sin(a1) * radius;
        const u0 = t0 * arcLen, u1 = t1 * arcLen;
        const c = [[x0, y0, z0, u0, 0], [x1, y0, z1, u1, 0], [x1, y0 + h, z1, u1, h], [x0, y0 + h, z0, u0, h]];
        for (const k of triOrder) { P.push(c[k][0], c[k][1], c[k][2]); UV.push(c[k][3], c[k][4]); SZ.push(arcLen, h); SD.push(seed); }
      }
    };
    /* videotron berdiri tepi jalan ber-FONDASI HITAM matte bertingkat + kolom baja hitam + rangka penyangga + layar LED */
    const addRoadVideotron = (cx, cz, fx, fz, w = 8.4, h = 4.8, colH = 5.6, sd = 1.7, doubleSide = true) => {
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const tx = fz, tz = -fx; // sehingga nx = tz = -fx? Wait: nx = tz, nz = -tx -> agar (nx, nz) = (fx, fz), maka tx = -fz, tz = fx!
      const utx = -fz, utz = fx; // cek: nx = utz = fx, nz = -utx = fz → tepat menghadap (fx, fz)!
      const B3 = new THREE.Matrix4().makeBasis(new THREE.Vector3(utx, 0, utz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(fx, 0, fz));
      const putB = (bw, bh, bd, ly, lz = 0) => {
        const g = new THREE.BoxGeometry(bw, bh, bd);
        g.applyMatrix4(B3.clone().setPosition(cx + fx * lz, ly, cz + fz * lz));
        FR.push(setMeta(clean(g), -1));
      };
      /* 1) FONDASI HITAM BERTINGKAT (umpak beton hitam lebar + pedestal matte-black + pelat angkur baja) */
      putB(2.55, 0.52, 1.85, 0.26);     // tapak fondasi hitam dasar
      putB(1.85, 1.05, 1.32, 1.02);     // badan fondasi/pedestal hitam kokoh (sampai y = 1,55 m)
      putB(1.32, 0.22, 1.02, 1.66);     // kerah angkur baja hitam
      /* 2) TIANG PYLON BAJA HITAM + RUSUK PENOPANG KABINET */
      const pylH = Math.max(2.6, colH - 1.65);
      putB(0.88, pylH, 0.62, 1.72 + pylH / 2);
      putB(Math.min(w * 0.58, 4.6), 0.48, 0.72, colH - 0.18); // balok kepala penopang kabinet
      for (const su of [-1, 1]) {
        const gS = new THREE.BoxGeometry(0.24, 1.65, 0.42).rotateZ(su * 0.58);
        gS.applyMatrix4(B3.clone().setPosition(cx + utx * su * 0.92, colH - 0.85, cz + utz * su * 0.92));
        FR.push(setMeta(clean(gS), -1));
      }
      /* 3) KABINET & LAYAR LED BERBEZEL HITAM (menghadap depan & belakang jalan bila doubleSide) */
      const cabD = 0.88;
      panel(cx - fx * (cabD / 2), colH, cz - fz * (cabD / 2), utx, utz, w, h, sd, -1, cabD, doubleSide);
    };
    const onWall = (re, target, w, h, y0, seed) => { let best = null, bs = -1e9;
      for (const B of MODB) { if (!re.test(B.r.n || '')) continue; for (const [ring, fy0, fy1] of B.fac) { const yb = Math.max(fy0 + 1.5, Math.min(y0, fy1 - h - 0.8)); if (yb < fy0 + 0.8 || yb + h > fy1 - 0.3) continue;
        for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < Math.min(w, 14) + 1) continue;
          const t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; let n = [t[1], -t[0]]; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (inRing(m[0] + n[0] * 0.5, m[1] + n[1] * 0.5, ring)) n = [-n[0], -n[1]];
          /* WAJIB CEK EKSTERIOR TERBUKA: tolak keras dinding yang terhalang gedung lain (courtyard/halaman dalam!) */
          if ([2.5, 6, 11, 17].some(dd => inRingAny(m[0] + n[0] * dd, m[1] + n[1] * dd))) continue;
          const facesRoad = roadNear(m[0] + n[0] * 12, m[1] + n[1] * 12, -1, 12) ? 0.55 : 0;
          const d = [target[0] - m[0], target[1] - m[1]], dl = Math.hypot(...d) || 1;
          const sc = (n[0] * d[0] + n[1] * d[1]) / dl - dl / 2000 + Math.min(l, w) / (8 * w) + facesRoad;
          if (sc > bs) { bs = sc; best = { m, t: (Math.abs(n[0] - t[1]) < 1e-4 && Math.abs(n[1] + t[0]) < 1e-4) ? t : [-t[0], -t[1]], l, yb, id: BID.get(B.r.pid || B.r.id) }; } } } }
      if (!best || bs < 0.25) return false; panel(best.m[0], best.yb, best.m[1], best.t[0], best.t[1], Math.min(w, best.l - 1.2), h, seed, best.id, 1.35, false); return true; };

    const n0 = { n: 0, at: [] }, GLOW_P = [], GLOW_UV = [], GLOW_SD = [];
    const addGroundGlare = (gx, gz, rad, sd) => {
      const q = [[-rad, -rad, 0, 0], [rad, -rad, 1, 0], [rad, rad, 1, 1], [-rad, rad, 0, 1]];
      for (const k of [0, 2, 1, 0, 3, 2]) { GLOW_P.push(gx + q[k][0], 0.255, gz + q[k][1]); GLOW_UV.push(q[k][2], q[k][3]); GLOW_SD.push(sd); }
    };
    /* 1) Videotron EKSTERIOR terverifikasi milik Grand Indonesia (East Mall Thamrin, East Mall Utara, Skybridge Utara & Selatan, West Mall Utara) */
    if (window.__GI_VTRONS) {
      for (const v of window.__GI_VTRONS) {
        panel(v.cx, v.y0, v.cz, v.tx, v.tz, v.w, v.h, v.sd, v.fid, 1.25, false);
        addGroundGlare(v.cx + v.tz * 9.5, v.cz - v.tx * 9.5, Math.min(20, v.w * 0.85), v.sd);
        n0.n++; n0.at.push(v.nm);
      }
    }
    /* 2) Videotron EKSTERIOR terverifikasi milik Plaza Indonesia (pita LED Thamrin, layar sudut lengkung "The Curved", layar utara — flush tertanam pada housing baja!) & Sarinah */
    if (window.__PI_VTRONS) {
      for (const v of window.__PI_VTRONS) {
        if (v.curved) {
          curvedPanel(v.cx, v.y0, v.cz, v.radius, v.arcStart, v.arcSpan, v.h, v.sd, v.segs || 12);
          const aMid = v.arcStart + v.arcSpan * 0.5;
          addGroundGlare(v.cx + Math.cos(aMid) * (v.radius + 9.0), v.cz + Math.sin(aMid) * (v.radius + 9.0), 16, v.sd);
        } else {
          panel(v.cx, v.y0, v.cz, v.tx, v.tz, v.w, v.h, v.sd, v.fid, v.off ?? 1.25, false, !!v.noFrame);
          addGroundGlare(v.cx + v.tz * 10.5, v.cz - v.tx * 10.5, Math.min(22, v.w * 0.52), v.sd);
        }
        n0.n++; n0.at.push(v.nm);
      }
    }
    /* 2b) Videotron EKSTERIOR terverifikasi Ekspansi Barat: Fasad LED 354 m Mall Taman Anggrek + Central Park 1 & Central Park 2! */
    if (window.__WEST_VTRONS) {
      for (const v of window.__WEST_VTRONS) {
        panel(v.cx, v.y0, v.cz, v.tx, v.tz, v.w, v.h, v.sd, v.fid, 1.25, false);
        addGroundGlare(v.cx + v.tz * 11.0, v.cz - v.tx * 11.0, Math.min(26, v.w * 0.55), v.sd);
        n0.n++; n0.at.push(v.nm);
      }
    }
    if (ctx.state.SARINAH && onWall(/^Sarinah$/, [ctx.state.SARINAH.x1 + 30, (ctx.state.SARINAH.z0 + ctx.state.SARINAH.z1) / 2], 8.5, 16, 19, 2.4)) { n0.n++; n0.at.push('Sarinah'); }

    /* 3) VIDEOTRON TEPI JALAN BERFONDASI HITAM:
       (a) Titik-titik utama di tepi jalan sekitar Bundaran HI, Grand Indonesia, Plaza Indonesia, Jl. Teluk Betung, Jl. H.M. Saleh Ishak, Thamrin, Sudirman, Imam Bonjol, Kebon Sirih!
       Setiap titik melakukan snap cerdas mencari titik trotoar terdekat yang 100% bebas aspal & bebas gedung */
    const placed = [];
    const tryPlaceRoadVT = (ax, az, fx, fz, w, h, colH, sd, minDist = 65) => {
      if (placed.some(p => Math.hypot(p[0] - ax, p[1] - az) < minDist)) return false;
      const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      const utx = -fz, utz = fx;
      /* cari offset kecil (0..12 m) jika titik anchor persis menyentuh badan jalan/gedung */
      const offsets = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [-4, 4], [4, -4], [-4, -4], [7, 0], [-7, 0], [0, 7], [0, -7], [10, 0], [-10, 0], [0, 10], [0, -10]];
      for (const [ox, oz] of offsets) {
        const cx = ax + ox, cz = az + oz;
        if (isSterileVT(cx, cz) || inRingAny(cx, cz, 1.4) || roadNear(cx, cz, -1, 1.35)) continue;
        /* pastikan bentang layar tidak menyentuh gedung di kiri/kanan tiang */
        if (inRingAny(cx + utx * (w * 0.45), cz + utz * (w * 0.45), 0.3) || inRingAny(cx - utx * (w * 0.45), cz - utz * (w * 0.45), 0.3)) continue;
        addRoadVideotron(cx, cz, fx, fz, w, h, colH, sd, true);
        addGroundGlare(cx + fx * 3.5, cz + fz * 3.5, 11.5, sd);
        placed.push([cx, cz]);
        return true;
      }
      return false;
    };
    const CURATED_VT = [];
    for (const [ax, az, fx, fz, w, h, ch, sd] of CURATED_VT) tryPlaceRoadVT(ax, az, fx, fz, w, h, ch, sd, 55);

    /* (b) Videotron jalan otomatis berfondasi hitam di simpang jalan primer/sekunder se-Jakarta Pusat & Barat (jarak ≥ 280 m) */
    { const NODE = new Map(), nk = (x, z) => Math.round(x / 3) + ',' + Math.round(z / 3);
      for (const rd of ROADS) { if (rd.r.y || !/^(primary|secondary)/.test(rd.r.c || '')) continue; for (const e of [0, 1]) { const [x, z, tx, tz] = rd.pl.at(e ? rd.pl.L : 0), k = nk(x, z); if (!NODE.has(k)) NODE.set(k, { x, z, ro: [] }); NODE.get(k).ro.push({ rd, e, tx: e ? -tx : tx, tz: e ? -tz : tz }); } }
      for (const nd of [...NODE.values()].filter(n => n.ro.length >= 3).sort((a, b) => hj(a.x, a.z) - hj(b.x, b.z))) {
        if (placed.length >= 56 || isSterileVT(nd.x, nd.z) || placed.some(p => Math.hypot(p[0] - nd.x, p[1] - nd.z) < 280)) continue;
        for (const R0 of nd.ro) { if (R0.rd.pl.L < 55) continue; const s = R0.e ? R0.rd.pl.L - 26 : 26, [x, z, tx0, tz0] = R0.rd.pl.at(s), dir = R0.e ? 1 : -1, tx = tx0 * dir, tz = tz0 * dir;
          const o = R0.rd.r.w / 2 + 4.4, cx = x - tz * o, cz = z + tx * o;
          if (tryPlaceRoadVT(cx, cz, -tx, -tz, 8.0, 4.6, 5.5, hj(cx, cz) * 9, 240)) break; } }
      n0.street = placed.length; }

    if (P.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aSz', new THREE.Float32BufferAttribute(SZ, 2)); g.setAttribute('aSd', new THREE.Float32BufferAttribute(SD, 1));
      const lm = new THREE.ShaderMaterial({ uniforms: { ...U }, side: THREE.DoubleSide, toneMapped: true,
        vertexShader: `attribute vec2 aSz; attribute float aSd; varying vec2 vM; varying vec2 vSz; varying float vSd; void main(){ vM = uv; vSz = aSz; vSd = aSd; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `${GLSL_COMMON} varying vec2 vM; varying vec2 vSz; varying float vSd;
          vec3 pal(float i){
            float m = mod(floor(i), 5.0);
            if (m < 0.5) return vec3(0.06, 0.72, 0.98); // electric cyan Jakarta CBD
            if (m < 1.5) return vec3(0.98, 0.68, 0.16); // warm luxury gold
            if (m < 2.5) return vec3(0.96, 0.22, 0.52); // vibrant magenta editorial
            if (m < 3.5) return vec3(0.12, 0.86, 0.58); // emerald mint fintech
            return vec3(0.32, 0.44, 0.98);              // royal cobalt
          }
          vec3 slide(vec2 p, float k, float t, vec2 pFw){
            float h = hash11(k * 7.31 + 1.7);
            vec3 a = pal(k * 1.3 + vSd), b = pal(k * 1.3 + vSd + 2.0);
            float asp = vSz.x / vSz.y; vec2 q = vec2(p.x * asp, p.y); vec2 qFw = vec2(pFw.x * asp, pFw.y); vec3 c;
            if (h < 0.34) {
              c = mix(a * 0.14, a, smoothstep(0.0, 1.0, p.y + 0.22 * sin(q.x * 1.2 + t * 0.9)));
              float ring = abs(length(q - vec2(mod(t * 0.32 * asp, asp + 1.0) - 0.5, 0.52)) - 0.3);
              c = mix(c, vec3(1.0, 0.97, 0.9), 1.0 - smoothstep(0.03, max(0.06, max(qFw.x, qFw.y) * 1.2), ring));
              float bx = smoothstep(0.08 - pFw.x, 0.08 + pFw.x, p.x) * (1.0 - smoothstep(0.78 - pFw.x, 0.78 + pFw.x, p.x));
              c = mix(c, b, smoothstep(max(0.04, pFw.y * 1.4), 0.0, abs(p.y - 0.18)) * bx);
            } else if (h < 0.67) {
              float dFw = max(qFw.x * 0.45 + qFw.y * 0.55, 0.02);
              float diag = mix(0.5, smoothstep(0.5 - dFw, 0.5 + dFw, fract(q.x * 0.45 - q.y * 0.55 + t * 0.14)), 1.0 - smoothstep(0.18, 0.42, dFw));
              c = mix(a * 0.18, mix(a, b, diag), 0.88);
              float barY = 1.0 - smoothstep(0.14 - pFw.y, 0.14 + pFw.y, abs(p.y - 0.52));
              float bxFw = qFw.x * 0.36;
              float barX = mix(0.68, 1.0 - smoothstep(0.34 - bxFw, 0.34 + bxFw, abs(fract(q.x * 0.36 - t * 0.12) - 0.5)), 1.0 - smoothstep(0.16, 0.40, bxFw));
              c = mix(c, vec3(0.99, 0.98, 0.96), barY * barX * 0.95);
            } else {
              c = mix(b * 0.12, b * 0.9, p.x * 0.85 + 0.15 * sin(t * 0.8 + p.y * 4.0));
              float blkFade = 1.0 - smoothstep(0.16, 0.40, max(qFw.x * 2.6, pFw.y * 2.8));
              float blk = mix(0.42, step(0.58, hash12(floor(vec2(q.x * 2.6 - t * 0.55, p.y * 2.8)) + k)), blkFade);
              c = mix(c, a, blk * 0.85);
              float prog = 1.0 - smoothstep(0.045 - pFw.y, 0.045 + pFw.y, abs(p.y - 0.24));
              float pxEnd = 0.12 + 0.78 * fract(t / 15.0);
              c = mix(c, vec3(1.0), prog * (1.0 - smoothstep(pxEnd - pFw.x, pxEnd + pFw.x, p.x)));
            }
            return c; }
          void main(){ vec2 p = vM / vSz; vec2 pFw = max(fwidth(p), vec2(1e-4)); float tt = uTime / 15.0 + vSd, k = floor(tt), f = fract(tt); vec3 c = mix(slide(p, k + vSd * 13.0, uTime, pFw), slide(p, k + 1.0 + vSd * 13.0, uTime, pFw), smoothstep(0.93, 1.0, f));
            vec2 px = fract(vM / 0.12) - 0.5; float w = max(fwidth(vM.x), fwidth(vM.y)) / 0.12; float led = mix(1.0 - smoothstep(0.3, 0.48, max(abs(px.x), abs(px.y))), 0.78, smoothstep(0.25, 0.8, w));
            gl_FragColor = vec4(pow(c, vec3(2.05)) * led * mix(1.55, 3.85, uNight), 1.0); }` });
      const m = new THREE.Mesh(g, lm); m.frustumCulled = false; scene.add(m);
      const vtBlackM = patch(new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.46, metalness: 0.36 }), 'vtBlack', hoverable);
      const fm = new THREE.Mesh(mergeGeometries(FR), vtBlackM); fm.castShadow = true; fm.receiveShadow = true; scene.add(fm); PICK.push(fm);
      /* pendaran pantulan warna videotron di trotoar & aspal malam hari (halus, additive, nol z-fighting) */
      if (GLOW_P.length) {
        const gg = new THREE.BufferGeometry();
        gg.setAttribute('position', new THREE.Float32BufferAttribute(GLOW_P, 3));
        gg.setAttribute('uv', new THREE.Float32BufferAttribute(GLOW_UV, 2));
        gg.setAttribute('aSd', new THREE.Float32BufferAttribute(GLOW_SD, 1));
        const gm = new THREE.ShaderMaterial({ uniforms: { uTime: U.uTime, uNight: U.uNight, uWet: U.uWet }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          vertexShader: `attribute float aSd; varying vec2 vUv; varying float vSd; void main(){ vUv = uv; vSd = aSd; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `uniform float uTime, uNight, uWet; varying vec2 vUv; varying float vSd;
            vec3 pal(float i){ float m = mod(floor(i), 5.0); if (m < 0.5) return vec3(0.08, 0.68, 1.0); if (m < 1.5) return vec3(1.0, 0.66, 0.18); if (m < 2.5) return vec3(0.95, 0.24, 0.55); if (m < 3.5) return vec3(0.14, 0.85, 0.58); return vec3(0.32, 0.48, 1.0); }
            void main(){ float d = length(vUv * 2.0 - 1.0); float a = pow(max(0.0, 1.0 - d), 2.3) * uNight * (0.28 + 0.24 * uWet);
              if (a < 0.004) discard;
              float tt = uTime / 15.0 + vSd; vec3 col = mix(pal(floor(tt) * 1.3 + vSd), pal((floor(tt) + 1.0) * 1.3 + vSd), smoothstep(0.93, 1.0, fract(tt)));
              gl_FragColor = vec4(col * a, a); }` });
        const glowMesh = new THREE.Mesh(gg, gm); glowMesh.frustumCulled = false; glowMesh.renderOrder = 2; glowMesh.layers.set(1); scene.add(glowMesh);
      }
    }
    window.__led = n0; }
  /* MAHKOTA & PAPAN NAMA MENARA BERNAMA (≥ 90 m, selain Menara BCA yang sudah punya aset): sirip mahkota tegak keliling ring atap teratas (rangka baja),
     lis puncak, dan papan nama gedung (huruf putih, menyala malam) di muka atas yang menghadap jalan utama terdekat. Teks = nama OSM, bukan logo resmi */
  { const TW = MODB.filter(B => !B.r.lm && B.r.n && B.r.h >= 90 && !/Menara BCA|Wisma Nusantara|Mandarin|Kempinski|Plaza Indonesia|Grand Hyatt|The Plaza|Keraton|Deutsche Bank|Autograph|Luminary|UOB|City Tower|Indonesia-1/i.test(B.r.n) && B.top && B.top.length >= 4 && B.top.length <= 8).slice(0, 24), cv = document.createElement('canvas'); cv.width = 1024; const slotH = 80; cv.height = slotH * Math.max(1, TW.length); const g2 = cv.getContext('2d');
    g2.clearRect(0, 0, cv.width, cv.height); g2.fillStyle = '#fff'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    const crown = [], sign = [], SUV = [];
    TW.forEach((B, i) => { const lab = B.r.n.toUpperCase().replace(/,.*$/, '').replace(/\b(JAKARTA|TOWER|MENARA|GEDUNG|HOTEL|THE)\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 16) || B.r.n.slice(0, 12); g2.font = 'bold 42px Helvetica, Arial'; g2.fillText(lab, 512, i * slotH + slotH * 0.5, 980);
      const rawRing = B.top, H = B.r.h, ct = centroid(rawRing), At = Math.abs(areaR(rawRing));
      const ring = ARCH.inset(rawRing, ct, At, 0.55) || rawRing; let best = null, bl = 0;
      for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-4) continue; const ry = -Math.atan2(b[1] - a[1], b[0] - a[0]), fid = BID.get(B.r.pid || B.r.id) ?? -1;
        for (let u = 1.6; u < l - 0.6; u += 3.2) { const x = a[0] + (b[0] - a[0]) * u / l, z = a[1] + (b[1] - a[1]) * u / l; crown.push(setMeta(clean(new THREE.BoxGeometry(0.18, 3.6, 0.46).rotateY(ry).translate(x, H + 1.8 + 0.9, z)), fid)); }
        crown.push(setMeta(clean(new THREE.BoxGeometry(l + 0.2, 0.42, 0.58).rotateY(ry).translate((a[0] + b[0]) / 2, H + 4.5, (a[1] + b[1]) / 2)), fid)); /* balok lis puncak proporsional menyatukan sirip mahkota */
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; let n = [t[1], -t[0]]; if (inRing(m[0] + n[0] * 0.5, m[1] + n[1] * 0.5, ring)) n = [-n[0], -n[1]];
        const rs = roadNear(m[0] + n[0] * 30, m[1] + n[1] * 30, -1, 25), sc = l + (rs ? 40 : 0); if (l > 10 && sc > bl) { bl = sc; best = { m, t, n, l }; } }
      if (!best) return; const w = Math.min(best.l * 0.88, 44), h = Math.min(6.5, w / 5.2), y = H - h - 1.6, o = 0.75, /* papan nama lebih besar: terbaca dari zoom kota */ P0 = (u, v) => [best.m[0] + best.t[0] * u + best.n[0] * o, y + v, best.m[1] + best.t[1] * u + best.n[1] * o];
      const flip = best.n[0] * best.t[1] - best.n[1] * best.t[0] > 0 ? -1 : 1; const q = [P0(-w / 2 * flip, 0), P0(w / 2 * flip, 0), P0(w / 2 * flip, h), P0(-w / 2 * flip, h)], v0 = 1 - (i * slotH + slotH - 6) / cv.height, v1 = 1 - (i * slotH + 6) / cv.height;
      for (const [k, uv] of [[0, [0, v0]], [1, [1, v0]], [2, [1, v1]], [0, [0, v0]], [2, [1, v1]], [3, [0, v1]]]) { sign.push(...q[k]); SUV.push(...uv); } });
    if (crown.length) { const cm = new THREE.Mesh(mergeGeometries(crown), spireM); cm.castShadow = cm.receiveShadow = true; scene.add(cm); }
    if (sign.length) {
      /* Dilasi RGB putih pada piksel transparan agar mipmap huruf putih bebas dark fringe! */
      const img = g2.getImageData(0, 0, cv.width, cv.height), d = img.data;
      for (let p = 0; p < d.length; p += 4) if (d[p + 3] === 0) { d[p] = 255; d[p + 1] = 255; d[p + 2] = 255; }
      g2.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(sign, 3)); gm.setAttribute('uv', new THREE.Float32BufferAttribute(SUV, 2)); gm.computeVertexNormals();
      const sm = patch(new THREE.MeshStandardMaterial({ map: tex, transparent: false, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -5 }), 'towerSign', sh => { sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * mix(0.15, 2.6, uNight);'); });
      const smMesh = new THREE.Mesh(gm, sm); smMesh.receiveShadow = true; scene.add(smMesh); }
    window.__crown = { towers: TW.length, signs: sign.length / 18 }; }

  let FLAGX = null;
  /* PELATARAN & TAMAN MONAS: pelataran bujur sangkar 3 undakan di kaki cawan, 4 jalur paving andesit lurus ke arah mata angin (sumbu kawasan Medan Merdeka),
     dibingkai kerb & pagar tanaman rendah, deret lampu taman bertiang & bangku di kedua sisi jalur, pohon tidak di atas jalur. Ukuran: interpretasi foto */
  if (ctx.state.MONAS) { const [mx, mz] = ctx.state.MONAS.c, G2 = { stone: [], pave: [], hedge: [], pole: [], lamp: [], bench: [] }, V2 = (a, b) => new THREE.Vector2(a, b);
    /* undakan mengikuti tapak OSM pelataran (±41 m), bukan bujur sangkar 124 m yang menimpa 4 petak rumput sudut OSM (tepi dalamnya ±39,5 m dari pusat) */
    { let h0 = 0; ctx.state.MONAS.rings[0].forEach(([x, z]) => { h0 = Math.max(h0, Math.abs(x - mx), Math.abs(z - mz)); }); h0 = Math.min(h0, 44);
      for (const [d, y] of [[3.2, 0.30], [1.6, 0.42]]) G2.stone.push(new THREE.BoxGeometry((h0 + d) * 2, y, (h0 + d) * 2).translate(mx, y / 2, mz)); }
    const TM = REC.a.find(a => a.id === 'w628537709'), TR = TM ? orient(TM.r.map(pts2))[0] : null;
    /* lampu taman & bangku mengikuti jalur pejalan OSM di dalam pagar (dulu: 4 jalur paving prosedural 9 m + pagar tanaman lurus ke arah mata angin
       yang menimpa jalur & rumput OSM, puncak boksnya sebidang dengan rumput y 0,12 → berkedip, dan ujungnya menabrak gedung) */
    const PATHC = new Set(['footway', 'path', 'pedestrian']), inPlaza = (x, z) => Math.abs(x - mx) < 66 && Math.abs(z - mz) < 66;
    for (const rd of ROADS) { if (!PATHC.has(rd.r.c) || rd.r.y || !TR) continue; const pl = rd.pl, o = (rd.r.w || 2) / 2 + 0.7; if (pl.L < 12) continue;
      for (let u = 6, k = 0; u < pl.L - 3; u += 22, k++) { const [x, z, tx, tz] = pl.at(u), sd = k % 2 ? 1 : -1, px = x + tz * o * sd, pz = z - tx * o * sd;
        if (!inRing(px, pz, TR) || inPlaza(px, pz) || roadNear(px, pz, -1, 0.4) || inBld(px, pz, 0)) continue;
        G2.pole.push(new THREE.CylinderGeometry(0.07, 0.1, 4.2, 5).translate(px, 2.1, pz)); G2.lamp.push(new THREE.IcosahedronGeometry(0.28, 0).translate(px, 4.35, pz));
        if (k % 2) { const bo = o - 0.15, bx = x - tz * bo * sd + tx * 3, bz = z + tx * bo * sd + tz * 3; if (!roadNear(bx, bz, -1, 0.4) && !inPlaza(bx, bz)) G2.bench.push(new THREE.BoxGeometry(1.8, 0.45, 0.5).rotateY(Math.atan2(-tz, tx)).translate(bx, 0.23, bz)); } } }
    const mk = (a, m, sh = true) => { if (!a.length) return; const g = mergeGeometries(a.map(g => clean(g))); g.computeBoundingSphere(); const me = new THREE.Mesh(g, m); me.castShadow = sh; me.receiveShadow = true; scene.add(me); };
    const lampM = patch(new THREE.MeshStandardMaterial({ color: 0xf3ead6, roughness: 0.3 }), 'parkLamp', sh => { sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * uNight * 3.0;'); });
    const paveParkM = patch(new THREE.MeshStandardMaterial({ color: 0x8d8b85, roughness: 0.84 }), 'parkPave');
    const hedgeParkM = patch(new THREE.MeshStandardMaterial({ color: 0x3b662e, roughness: 0.88 }), 'parkHedge');
    const benchParkM = patch(new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.68 }), 'parkBench');
    mk(G2.stone, stoneLM); mk(G2.pave, paveParkM, false); mk(G2.hedge, hedgeParkM); mk(G2.pole, spireM, false); mk(G2.lamp, lampM, false); mk(G2.bench, benchParkM, false);
    window.__monasPark = { lamps: G2.lamp.length, benches: G2.bench.length, paths: G2.pave.length }; }
  /* PAGAR & GERBANG AGUNG LANDMARK:
     1) Taman Monas (w628537709): pagar besi tombak 2,4 m + pilar batu tiap 12 m.
     2) Kompleks Istana Kepresidenan Jakarta (ISTANA_BOUND: Jl. Medan Merdeka Utara – Jl. Veteran III – Jl. Veteran – sisi Setneg barat):
        tembok kaki marmer putih bertingkat (0,85 m) + pagar besi tempa hitam bertombak emas 24K (2,65 m) + pilar berkanelur tiap 6 m dengan
        lampu bola heritage menyala malam + 4 gerbang seremonial berpilar agung (4,8 m) ber-mahkota emas + gardu jaga kolonial Paspampres! */
  { const F = { bar: [], pil: [], cap: [], gold: [], lamp: [], roof: [] };
    const seg = (a, b, H, sp, pilEvery, kind, gates = []) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) return;
      const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, ang = Math.atan2(-tz, tx);
      const nearGate = (x, z) => gates.some(([gx, gz, gw]) => Math.hypot(x - gx, z - gz) < gw * 0.5 + 0.5);
      const blocked = (x, z) => nearGate(x, z) || roadNear(x, z, -1, 0.7) || inBld(x, z, 0);
      let pIdx = 0;
      for (let u = 0; u <= L; u += sp) { const x = a[0] + tx * u, z = a[1] + tz * u; if (blocked(x, z)) continue;
        const pil = Math.abs(u % pilEvery) < sp * 0.5;
        if (pil) {
          F.pil.push(new THREE.BoxGeometry(0.68, H + 0.35, 0.68).rotateY(ang).translate(x, (H + 0.35) / 2, z));
          F.cap.push(new THREE.BoxGeometry(0.88, 0.16, 0.88).rotateY(ang).translate(x, H + 0.43, z));
          if (kind) {
            F.cap.push(new THREE.BoxGeometry(0.78, 0.25, 0.78).rotateY(ang).translate(x, 0.125, z));
            if (pIdx++ % 2 === 0) {
              F.bar.push(new THREE.CylinderGeometry(0.05, 0.08, 0.42, 6).translate(x, H + 0.72, z));
              F.lamp.push(new THREE.SphereGeometry(0.22, 8, 6).translate(x, H + 1.02, z));
              F.gold.push(new THREE.ConeGeometry(0.24, 0.14, 8).translate(x, H + 1.24, z));
            } else F.gold.push(new THREE.SphereGeometry(0.17, 8, 6).translate(x, H + 0.68, z));
          }
          continue;
        }
        const y0 = kind ? 0.85 : 0;
        F.bar.push(new THREE.BoxGeometry(0.04, H - y0, 0.04).translate(x, y0 + (H - y0) / 2, z));
        if (kind) F.gold.push(new THREE.ConeGeometry(0.055, 0.2, 5).translate(x, H + 0.1, z));
      }
      /* tembok kaki marmer menerus (khusus pagar Istana) + rel palang besi */
      const stepR = kind ? 2.0 : pilEvery;
      for (let u = 0; u < L; u += stepR) { const u1 = Math.min(L, u + stepR), m = (u + u1) / 2, x = a[0] + tx * m, z = a[1] + tz * m;
        if (blocked(x, z)) continue;
        if (kind) {
          F.pil.push(new THREE.BoxGeometry(u1 - u, 0.78, 0.36).rotateY(ang).translate(x, 0.39, z));
          F.cap.push(new THREE.BoxGeometry(u1 - u, 0.1, 0.46).rotateY(ang).translate(x, 0.83, z));
        }
        for (const y of (kind ? [1.15, H - 0.55, H - 0.15] : [0.25, H - 0.15])) F.bar.push(new THREE.BoxGeometry(u1 - u, 0.065, 0.055).rotateY(ang).translate(x, y, z));
      }
    };
    /* gerbang seremonial Istana: 2 pilar monumental 4,8 m ber-mahkota emas + daun pintu besi lengkung + gardu jaga Paspampres */
    const addGate = (gx, gz, ang, W = 9.0, closed = false, withGuard = true) => {
      const tx = Math.cos(-ang), tz = -Math.sin(-ang), nx = -tz, nz = tx;
      for (const sd of [-1, 1]) {
        const px = gx + tx * sd * (W / 2 + 0.65), pz = gz + tz * sd * (W / 2 + 0.65);
        F.pil.push(new THREE.BoxGeometry(1.35, 4.4, 1.35).rotateY(ang).translate(px, 2.2, pz));
        F.cap.push(new THREE.BoxGeometry(1.68, 0.3, 1.68).rotateY(ang).translate(px, 4.55, pz));
        F.cap.push(new THREE.BoxGeometry(1.55, 0.45, 1.55).rotateY(ang).translate(px, 0.225, pz));
        F.gold.push(new THREE.SphereGeometry(0.36, 10, 8).translate(px, 5.05, pz));
        F.lamp.push(new THREE.SphereGeometry(0.26, 8, 6).translate(px + nx * 0.75, 3.6, pz + nz * 0.75));
      }
      if (closed) {
        for (let u = -W / 2 + 0.2; u <= W / 2 - 0.2; u += 0.28) {
          const arch = Math.cos((u / (W / 2)) * Math.PI * 0.5) * 1.15, h = 2.85 + arch;
          F.bar.push(new THREE.BoxGeometry(0.05, h, 0.05).translate(gx + tx * u, h / 2, gz + tz * u));
          F.gold.push(new THREE.ConeGeometry(0.065, 0.24, 5).translate(gx + tx * u, h + 0.12, gz + tz * u));
        }
        for (const y of [0.35, 1.5, 2.65]) F.bar.push(new THREE.BoxGeometry(W, 0.09, 0.07).rotateY(ang).translate(gx, y, gz));
        F.gold.push(new THREE.TorusGeometry(0.85, 0.12, 6, 16).rotateY(ang).translate(gx, 2.35, gz)); // medali lambang kenegaraan di tengah gerbang
      }
      if (withGuard) {
        const sx = gx + tx * (W / 2 + 3.4) - nx * 3.0, sz = gz + tz * (W / 2 + 3.4) - nz * 3.0;
        F.pil.push(new THREE.BoxGeometry(3.2, 2.9, 2.8).rotateY(ang).translate(sx, 1.45, sz));
        F.cap.push(new THREE.BoxGeometry(3.6, 0.22, 3.2).rotateY(ang).translate(sx, 2.95, sz));
        F.roof.push(new THREE.ConeGeometry(2.6, 1.25, 4).rotateY(ang + Math.PI / 4).translate(sx, 3.68, sz));
        F.gold.push(new THREE.SphereGeometry(0.16, 8, 6).translate(sx, 4.35, sz));
      }
    };
    const tm = REC.a.find(a => a.id === 'w628537709'); if (tm) { const ring = orient(tm.r.map(pts2))[0]; for (let k = 0; k < ring.length; k++) seg(ring[k], ring[(k + 1) % ring.length], 2.4, 0.55, 12, 0); }
    const im = REC.b.find(b => b.n === 'Istana Merdeka');
    if (ISTANA_BOUND?.length >= 3 && im) {
      const mx = LK.obbOf(orient(im.r.map(pts2))[0]).cx;
      const sGates = [[mx, -1382.0, 10.5], [-396.5, -1382.1, 8.0], [-322.0, -1381.7, 8.0], [-286.0, -1381.5, 7.2]];
      const nGates = [[-386.5, -1775.5, 9.5]];
      for (let k = 0; k < 4; k++) seg(ISTANA_BOUND[k], ISTANA_BOUND[(k + 1) % 4], 2.65, 0.34, 6, 1, k === 0 ? sGates : k === 2 ? nGates : []);
      addGate(mx, -1382.0, 0, 10.2, true, true);       // Gerbang Utama Istana Merdeka (sumbu Monas & Tiang Bendera)
      addGate(-396.5, -1382.1, 0, 7.6, false, true);   // Gerbang Protokol Barat (masuk)
      addGate(-322.0, -1381.7, 0, 7.6, false, false);  // Gerbang Protokol Timur (keluar)
      addGate(-386.5, -1775.5, Math.PI, 9.2, false, true); // Gerbang Utara Istana Negara (Jl. Veteran)
    }
    /* pagar marmer & gerbang agung Mahkamah Agung RI sepanjang Jl. Medan Merdeka Utara (menyambung rapi di timur Istana Merdeka) */
    if (MA_BOUND?.length >= 3 && REC.b.some(b => b.n === 'Mahkamah Agung')) {
      const maGates = [[-156.5, -1380.0, 8.2], [-114.0, -1379.8, 10.2], [-67.0, -1379.6, 8.2]];
      seg(MA_BOUND[0], MA_BOUND[1], 2.55, 0.34, 6, 1, maGates);
      seg(MA_BOUND[3], MA_BOUND[0], 2.55, 0.38, 8, 1, []);
      seg(MA_BOUND[1], MA_BOUND[2], 2.55, 0.38, 8, 1, []);
      addGate(-114.0, -1379.8, 0, 9.8, true, true);   // Gerbang Utama Mahkamah Agung RI (sumbu portico & air mancur)
      addGate(-156.5, -1380.0, 0, 7.6, false, false); // Gerbang Masuk Barat MA
      addGate(-67.0, -1379.6, 0, 7.6, false, false);  // Gerbang Keluar Timur MA
    }
    const mk = (arr, mat, sh = true) => { if (!arr.length) return; const g = mergeGeometries(arr.map(g => clean(g))); const m = new THREE.Mesh(g, mat); m.castShadow = sh; m.receiveShadow = true; scene.add(m); };
    mk(F.bar, patch(new THREE.MeshStandardMaterial({ color: 0x1b2220, roughness: 0.45, metalness: 0.65 }), 'fenceBar'), false);
    mk(F.pil, monasMarble); mk(F.cap, stoneLM); mk(F.gold, goldM, false); mk(F.lamp, lampLM, false); mk(F.roof, tileM);
    window.__fence = { bars: F.bar.length, pillars: F.pil.length }; }
  const slateM = patch(new THREE.MeshStandardMaterial({ color: 0x6e625a, roughness: 0.75, side: THREE.DoubleSide }), 'slateLM', hoverable);
  for (const [k, mat] of [['fin', finM], ['batik', batikM], ['stone', stoneLM], ['water', waterMat], ['bronze', bronze], ['roof', spireM], ['tile', slateM]]) if (out[k].length) { const g = mergeGeometries(out[k]); const m = new THREE.Mesh(g, mat); m.castShadow = k !== 'water'; m.receiveShadow = true; scene.add(m); if (k !== 'water') PICK.push(m); }
}

/* ---------- Stasiun Layang (Phase 2+: populated from ctx.state.ELEVST when rail data exists) ---------- */
for (const ST of ctx.state.ELEVST) { const { r, rings, c, id } = ST, ring = rings[0];
  let best = 0, ax = [1, 0]; for (let k = 0; k < ring.length; k++) { const p0 = ring[k], p1 = ring[(k + 1) % ring.length], l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); if (l > best) { best = l; ax = [(p1[0] - p0[0]) / l, (p1[1] - p0[1]) / l]; } }
  const nv = [-ax[1], ax[0]], UV = (x, z) => [(x - c[0]) * ax[0] + (z - c[1]) * ax[1], (x - c[0]) * nv[0] + (z - c[1]) * nv[1]], W2 = (u, v) => [c[0] + ax[0] * u + nv[0] * v, c[1] + ax[1] * u + nv[1] * v];
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; ring.forEach(([x, z]) => { const [u, v] = UV(x, z); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
  const RY = 9, TOP = RY + 1.15, CON = 7.4; /* rel di 9 m (OSM layer), peron tinggi ±1,15 m di atas kepala rel, plat lantai peron dari 7,4 m */
  /* posisi lateral tiap sepur di tengah stasiun */
  const TV = []; for (const { pl, y } of RAILPL) { if (!y) continue; const P = pl.p.map(q => UV(q[0], q[1]));
    for (let i = 0; i < P.length - 1; i++) { const [ua, va] = P[i], [ub, vb] = P[i + 1]; if ((ua <= 0) !== (ub <= 0)) { const v = va + (vb - va) * (0 - ua) / (ub - ua); if (v > v0 - 6 && v < v1 + 6) TV.push(v); } } }
  TV.sort((a, b) => a - b); const CLR = 1.43 + 0.3; /* setengah lebar KRL + ruang bebas */
  const PLAT = []; { let a = v0 + 0.6; for (const t of TV) { if (t - CLR - a > 2.6) PLAT.push([a, t - CLR]); a = Math.max(a, t + CLR); } if (v1 - 0.6 - a > 2.6) PLAT.push([a, v1 - 0.6]); }
  if (ST === ctx.state.GAMBIR) window.__gambir = { L: u1 - u0, W: v1 - v0, tracks: TV.map(v => +v.toFixed(1)), platforms: PLAT.map(([a, b]) => +(b - a).toFixed(1)) };
  /* concourse: fasad gedung biasa, 2 lantai x 3,7 m */
  { const gb = new GB(); gb.meta = [id, 0, -1, 0]; gb.prism(rings, 0, CON, 0, 17, 3.7); const m = new THREE.Mesh(gb.build(), buildingMat()); m.castShadow = m.receiveShadow = true; scene.add(m); PICK.push(m); }
  const G = [], Q = new THREE.Quaternion(), M = new THREE.Matrix4(), Yv = new THREE.Vector3(0, 1, 0), yaw = Math.atan2(-ax[1], ax[0]);
  const bx = (lu, h, lv, u, y, v, col) => { const g = new THREE.BoxGeometry(lu, h, lv); const [x, z] = W2(u, v); Q.setFromAxisAngle(Yv, yaw); g.applyMatrix4(M.compose(new THREE.Vector3(x, y, z), Q, new THREE.Vector3(1, 1, 1))); G.push(colorize(g.toNonIndexed(), () => col)); };
  const CONC = [0.66, 0.64, 0.6], YEL = [0.92, 0.74, 0.12], WHT = [0.9, 0.9, 0.88], ROOF = [0.8, 0.82, 0.83], DK = [0.32, 0.33, 0.35], GLS = [0.55, 0.68, 0.74];
  const Lp = u1 - u0 - 4, um = (u0 + u1) / 2, RG = [];
  bx(u1 - u0, 0.5, v1 - v0, um, CON + 0.25, (v0 + v1) / 2, CONC); /* plat lantai peron */
  for (const [a, b] of PLAT) { const w = b - a, vm = (a + b) / 2;
    bx(Lp, TOP - CON - 0.5, w, um, (CON + 0.5 + TOP) / 2, vm, CONC);
    for (const e of [a + 0.35, b - 0.35]) if (TV.some(t => Math.abs(t - e) < CLR + 1.2)) bx(Lp, 0.03, 0.5, um, TOP + 0.015, e, YEL); /* garis taktil hanya di tepi yang menghadap sepur */
    for (let u = u0 + 6; u < u1 - 4; u += 12) bx(0.6, 7.6, 0.6, u, TOP + 3.8, vm, WHT); /* kolom tengah peron */
    for (let u = u0 + 12; u < u1 - 10; u += 36) { bx(2.4, 0.9, 0.12, u, TOP + 3.0, vm, DK); bx(1.2, 0.45, 0.5, u + 3, TOP + 0.25, vm + w * 0.25, DK); } /* papan info & bangku */ }
  if (PLAT.length) { const [a] = PLAT[0], [, b] = PLAT[PLAT.length - 1]; if (!TV.some(t => t < a)) bx(Lp, 1.1, 0.08, um, TOP + 0.55, a + 0.05, DK); if (!TV.some(t => t > b)) bx(Lp, 1.1, 0.08, um, TOP + 0.55, b - 0.05, DK); }
  /* atap kanopi melengkung: 20 lajur miring, puncak 19,3 m, tepi 16,6 m, menjorok 3 m dari footprint; lajur tengah = skylight */
  { const hw = (v1 - v0) / 2 + 3, vc = (v0 + v1) / 2, N = 20, H0 = 16.6, H1 = 19.3, hy = v => H0 + (H1 - H0) * (1 - (v / hw) ** 2), A3 = new THREE.Vector3(ax[0], 0, ax[1]);
    for (let i = 0; i < N; i++) { const va = -hw + 2 * hw * i / N, vb = -hw + 2 * hw * (i + 1) / N, ya = hy(va), yb = hy(vb), dv = vb - va, sl = Math.hypot(dv, yb - ya);
      const T3v = new THREE.Vector3(nv[0] * dv, yb - ya, nv[1] * dv).normalize(); let Up = new THREE.Vector3().crossVectors(T3v, A3).normalize(); if (Up.y < 0) Up.negate();
      const Zt = new THREE.Vector3().crossVectors(A3, Up).normalize(); const g = new THREE.BoxGeometry(u1 - u0 + 6, 0.35, sl);
      const [x, z] = W2(um, vc + (va + vb) / 2); g.applyMatrix4(new THREE.Matrix4().makeBasis(A3, Up, Zt).setPosition(x, (ya + yb) / 2, z));
      RG.push(colorize(g.toNonIndexed(), () => (i === N / 2 - 1 || i === N / 2) ? GLS : ROOF)); }
    for (const [a, b] of PLAT) { const vm = (a + b) / 2; for (let u = u0 + 6; u < u1 - 4; u += 12) bx(0.5, 0.6, b - a + 4, u, hy(vm - vc) - 0.45, vm, WHT); } /* balok melintang di kepala kolom */ }
  const gm = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }), 'gambir', sh => {
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); totalEmissiveRadiance += diffuseColor.rgb * uNight * (Nw.y < -0.5 ? 2.2 : 0.15) * vec3(1.0, 0.95, 0.86); }'); });
  const m = new THREE.Mesh(mergeGeometries(G), gm); m.castShadow = m.receiveShadow = true; scene.add(m); PICK.push(m);
  /* atap = mesh sendiri: cutaway diorama. Saat zoom dekat atap memudar (tetap memberi bayangan), jadi lorong peron & kereta yang melintas terbaca */
  const rm = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, transparent: false, side: THREE.FrontSide }), 'gambirR', sh => {
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); totalEmissiveRadiance += diffuseColor.rgb * uNight * (Nw.y < -0.5 ? 2.2 : 0.1) * vec3(1.0, 0.95, 0.86); }'); });
  ST.roof = new THREE.Mesh(mergeGeometries(RG), rm); ST.roof.castShadow = true; ST.roof.receiveShadow = true; ST.roof.renderOrder = 2; scene.add(ST.roof);
  /* penumpang kereta jarak jauh menunggu di peron */
  for (const [a, b] of PLAT) for (let k = 0; k < 9; k++) { const [x, z] = W2(rr(u0 + 8, u1 - 8), rr(a + 0.9, b - 0.9)); HSTAND.push([x, TOP, z, rr(0, 6.28)]); }
}

/* ---------- HUB TRANSIT TANAH ABANG 2025/2026 (1:1 FOTO REFERENSI KOMPAS / ANTARA / CNBC / SARANA JAYA):
   1) Stasiun Tanah Abang Baru (diresmikan Nov 2025, DJKA/PT KAI):
      - Rotunda melingkar ikonik 2-tingkat kisi aluminium perak + mahkota kisi arang tinggi menonjol di atas atap
      - Huruf lengkung besar "STASIUN TANAH ABANG BARU" + emblem KAI / DKI / SBSN melingkari drum depan
      - Tangga plaza granit melengkung 3 undakan + kanopi selasar drop-off lengkung perunggu (barrel vault) + taman tengah
      - Sayap bilah kayu hangat + 6 jalur rel terbuka + 4 peron modern + kanopi lengkung aerodinamis (100% bebas Flyover Jatibaru 8.6 m!)
   2) Skybridge Tanah Abang / JPM Jl. Jatibaru Raya (385 m x 12.6 m, melayang y=6.2..11.0 m):
      - Portal lengkung biru langit & toska-mint "JEMBATAN PENYEBERANGAN MULTIGUNA TANAH ABANG" berpenopang melengkung
      - Ramp pejalan kaki beratap putih berpagar vertikal di kedua sisi + deretan kios PKL warna-warni di atas dek
   3) Kerumunan nyata ~215 komuter & penumpang di peron, tangga plaza depan, selasar drop-off, & atas dek Skybridge JPM
   4) Hanggar Depo Lokomotif Tanah Abang PT KAI ---------- */
{
  const taId = BID.get('w507128671') ?? -1;
  const sbId = BID.get('w636067321') ?? -1;
  if (taId >= 0 || sbId >= 0) {
  const G = [], RG = [];
  const Q = new THREE.Quaternion(), M = new THREE.Matrix4(), Yv = new THREE.Vector3(0, 1, 0), S1 = new THREE.Vector3(1, 1, 1);
  const pushG = (arr, raw, col) => {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();
    arr.push(colorize(g, () => col));
  };
  const putBox = (arr, w, h, d, x, y, z, yaw, col, rx = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    Q.setFromAxisAngle(Yv, yaw);
    g.applyMatrix4(M.compose(new THREE.Vector3(x, y, z), Q, S1));
    pushG(arr, g, col);
  };
  const putCyl = (arr, r0, r1, h, seg, x, y, z, col, openEnd = false, rx = 0, ry = 0, rz = 0) => {
    const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, openEnd);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    pushG(arr, g, col);
  };
  /* Palet presisi foto 2025 Stasiun Tanah Abang Baru & JPM Sarana Jaya */
  const C_CONC = [0.64, 0.64, 0.62], C_GRAN = [0.54, 0.55, 0.54], C_PLAT = [0.76, 0.75, 0.72], C_WHT = [0.91, 0.91, 0.89];
  const C_SILV = [0.80, 0.82, 0.85], C_MET = [0.54, 0.57, 0.61], C_CHAR = [0.18, 0.19, 0.22], C_BRNZ = [0.24, 0.21, 0.20];
  const C_YEL  = [0.94, 0.76, 0.12], C_GLS = [0.22, 0.34, 0.44], C_SKY = [0.56, 0.74, 0.84];
  const C_WOOD = [0.56, 0.36, 0.20], C_JPM_B = [0.21, 0.56, 0.84], C_JPM_M = [0.26, 0.76, 0.68];
  const C_KAI_B = [0.11, 0.23, 0.46], C_KAI_O = [0.92, 0.42, 0.14], C_GOLD = [0.88, 0.74, 0.32], C_LEAF = [0.22, 0.48, 0.20];

  /* 1) Sumbu rel Stasiun Tanah Abang (-1867,-120) -> (-1838,+265) */
  const C0 = [-1854, 70], dX = 29, dZ = 385, dL = Math.hypot(dX, dZ);
  const ax = [dX / dL, dZ / dL], nv = [-ax[1], ax[0]]; // +u = selatan, +v = barat, -v = timur (Jl. Jatibaru)
  const yawTA = Math.atan2(-ax[1], ax[0]);
  const W2 = (u, v) => [C0[0] + ax[0] * u + nv[0] * v, C0[1] + ax[1] * u + nv[1] * v];
  const UV = (x, z) => [(x - C0[0]) * ax[0] + (z - C0[1]) * ax[1], (x - C0[0]) * nv[0] + (z - C0[1]) * nv[1]];
  const bxTA = (arr, lu, h, lv, u, y, v, col) => { const [x, z] = W2(u, v); putBox(arr, lu, h, lv, x, y, z, yawTA, col); };

  const TV = [];
  for (const { pl, y } of RAILPL) {
    if (y > 1) continue;
    const P = pl.p.map(q => UV(q[0], q[1]));
    for (let i = 0; i < P.length - 1; i++) {
      const [ua, va] = P[i], [ub, vb] = P[i + 1];
      if ((ua <= 0) !== (ub <= 0)) {
        const v = va + (vb - va) * (0 - ua) / (ub - ua);
        if (v > -30 && v < 30 && !TV.some(t => Math.abs(t - v) < 2.2)) TV.push(v);
      }
    }
  }
  TV.sort((a, b) => a - b);
  const CLR = 1.66, TOP = 1.15;
  const vMin = TV.length ? TV[0] - 5.2 : -20, vMax = TV.length ? TV[TV.length - 1] + 4.8 : 22;
  const PLAT = [];
  if (TV.length) {
    PLAT.push([vMin, TV[0] - CLR]);
    for (let i = 0; i < TV.length - 1; i++) {
      const a = TV[i] + CLR, b = TV[i + 1] - CLR;
      if (b - a > 1.8) PLAT.push([a, b]);
    }
    PLAT.push([TV[TV.length - 1] + CLR, vMax]);
  } else {
    PLAT.push([-19, -14], [-9, -3], [2, 8], [13, 19]);
  }
  const uN0 = -192, uN1 = -8, uS0 = 96, uS1 = 194; // celah u=-8..+96 100% LEGA untuk Flyover Jatibaru 8.6 m!
  const waDecks = ctx.WORLD_ANCHORS ? ctx.WORLD_ANCHORS.halteDecks : null;
  const waSeats = ctx.WORLD_ANCHORS ? ctx.WORLD_ANCHORS.seats : null;

  for (const [a, b] of PLAT) {
    const w = b - a, vm = (a + b) * 0.5, Lp = uS1 - uN0, um = (uN0 + uS1) * 0.5;
    bxTA(G, Lp, TOP, w, um, TOP * 0.5, vm, C_PLAT);
    for (const e of [a + 0.34, b - 0.34]) {
      if (TV.some(t => Math.abs(t - e) < CLR + 1.4)) bxTA(G, Lp, 0.04, 0.42, um, TOP + 0.02, e, C_YEL);
    }
    for (const [ua, ub] of [[uN0 + 6, uN1 - 4], [uS0 + 6, uS1 - 4]]) {
      const [dcx, dcz] = W2((ua + ub) * 0.5, vm);
      let deckId = -1;
      if (waDecks) {
        deckId = waDecks.length;
        waDecks.push({ kind: 'obb', cx: dcx, cz: dcz, tx: ax[0], tz: ax[1], nx: nv[0], nz: nv[1], hl: (ub - ua) * 0.5 - 2, hw: Math.max(0.55, w * 0.5 - 0.65), y: TOP });
      }
      for (let u = ua; u <= ub; u += 16) {
        bxTA(G, 0.52, 10.2, 0.52, u, TOP + 5.1, vm, C_WHT);
        bxTA(G, 0.66, 0.72, 0.66, u, TOP + 0.36, vm, C_CHAR);
      }
      for (let u = ua + 8; u <= ub - 6; u += 28) {
        /* Papan jalur KRL biru-oranye KAI Commuter + bangku penumpang terdaftar di WORLD_ANCHORS.seats! */
        bxTA(G, 2.4, 0.74, 0.14, u, TOP + 3.25, vm, C_KAI_B);
        bxTA(G, 2.44, 0.14, 0.16, u, TOP + 3.66, vm, C_KAI_O);
        bxTA(G, 2.0, 0.45, 0.56, u + 3.8, TOP + 0.225, vm, C_CHAR);
        if (waSeats) {
          const [sx, sz] = W2(u + 3.8, vm);
          waSeats.push({ x: sx, y: TOP, z: sz, yaw: yawTA + Math.PI * 0.5, kind: 'shelter', occ: -1 });
        }
      }
      /* Padatkan komuter KRL menunggu di peron Tanah Abang (stasiun tersibuk Indonesia ~380rb/hari!) */
      const nComm = w > 4.0 ? 12 : 8;
      for (let k = 0; k < nComm; k++) {
        const [px, pz] = W2(rr(ua + 3, ub - 3), rr(a + 0.65, b - 0.65));
        HSTAND.push([px, TOP, pz, yawTA + (R() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) + rr(-0.4, 0.4), deckId]);
      }
    }
  }

  /* 2) KANOPI LENGKUNG AERODINAMIS PERON (Hall Utara & Selatan, warna perak-putih modern + skylight + rangka arang) */
  const buildArchCanopy = (ua, ub, hEave, hRidge) => {
    const um = (ua + ub) * 0.5, Lm = ub - ua, vc = (vMin + vMax) * 0.5, hw = (vMax - vMin) * 0.5 + 2.4;
    const N = 16, hy = v => hEave + (hRidge - hEave) * (1 - (v / hw) ** 2), A3 = new THREE.Vector3(ax[0], 0, ax[1]);
    for (let i = 0; i < N; i++) {
      const va = -hw + 2 * hw * i / N, vb = -hw + 2 * hw * (i + 1) / N, ya = hy(va), yb = hy(vb), dv = vb - va, sl = Math.hypot(dv, yb - ya);
      const T3v = new THREE.Vector3(nv[0] * dv, yb - ya, nv[1] * dv).normalize();
      let Up = new THREE.Vector3().crossVectors(T3v, A3).normalize(); if (Up.y < 0) Up.negate();
      const Zt = new THREE.Vector3().crossVectors(A3, Up).normalize();
      const g = new THREE.BoxGeometry(Lm, 0.34, sl);
      const [x, z] = W2(um, vc + (va + vb) * 0.5);
      g.applyMatrix4(new THREE.Matrix4().makeBasis(A3, Up, Zt).setPosition(x, (ya + yb) * 0.5, z));
      const isSky = i === 4 || i === 5 || i === 10 || i === 11;
      pushG(RG, g, isSky ? C_SKY : C_SILV);
    }
    for (let u = ua + 6; u <= ub - 6; u += 16) bxTA(G, 0.45, 0.58, hw * 2 - 1.2, u, hEave - 0.15, vc, C_CHAR);
    for (const sd of [-1, 1]) bxTA(G, Lm + 0.4, 0.56, 0.30, um, hEave + 0.08, vc + sd * hw, C_CHAR);
  };
  buildArchCanopy(uN0 - 2, uN1 + 2, 11.4, 14.8);
  buildArchCanopy(uS0, uS1 + 2, 11.2, 14.2);

  /* 3) GEDUNG UTAMA STASIUN TANAH ABANG BARU (2025 — 1:1 FOTO KOMPAS/CNBC/ANTARA!)
        Rotunda 2-tingkat kisi aluminium perak + mahkota kisi arang menonjol + huruf lengkung besar + tangga granit + kanopi barrel vault perunggu */
  {
    const ox = -1811.5, oz = -25.5, rx = 21.8, Hh = 15.2;
    /* Podium & 3 undakan tangga granit setengah lingkaran di muka timur-tenggara rotunda */
    putCyl(G, rx + 5.8, rx + 6.2, 0.38, 32, ox, 0.19, oz, C_GRAN);
    putCyl(G, rx + 3.6, rx + 4.0, 0.72, 32, ox, 0.36, oz, C_CONC);
    putCyl(G, rx + 1.4, rx + 1.8, 1.06, 32, ox, 0.53, oz, C_PLAT);
    /* Teras dalam lobi ganda (double-height dark glass core + kolom putih beraksen kisi emas seperti foto ANTARA!) */
    putCyl(G, rx - 1.2, rx - 1.2, Hh - 0.8, 32, ox, (Hh - 0.8) * 0.5, oz, C_GLS);
    putCyl(G, rx + 0.2, rx + 0.2, 0.55, 32, ox, 5.4, oz, C_CHAR);   // lantai 2 overhang gelap
    putCyl(G, rx + 0.4, rx + 0.4, 0.65, 32, ox, 10.6, oz, C_CHAR);  // pemisah tingkat kisi perak -> arang
    putCyl(G, rx + 0.4, rx + 0.4, 0.65, 32, ox, Hh, oz, C_SILV);    // atap drum terang perak-beton (bukan hitam pekat!)
    putCyl(G, rx * 0.62, rx * 0.68, 0.55, 28, ox, Hh + 0.55, oz, C_WHT); // ring skylight atap tengah rotunda
    putCyl(G, rx * 0.48, rx * 0.54, 0.48, 28, ox, Hh + 0.92, oz, C_SKY); // kaca skylight bundar puncak rotunda
    for (let k = 0; k < 10; k++) {
      const a = -0.95 + (k / 9) * 1.90; // kolom lobi depan menghadap timur (+X)
      const cx0 = ox + Math.cos(a) * (rx - 0.3), cz0 = oz + Math.sin(a) * (rx - 0.3);
      putBox(G, 0.75, 5.2, 0.75, cx0, 2.7, cz0, -a, C_WHT);
      putBox(G, 0.80, 4.6, 0.22, cx0, 2.7, cz0, -a, C_GOLD); // aksen pilar emas interior lobi
    }
    /* 56 SIRIP KISI VERTIKAL 2-TINGKAT IKONIK (perak terang di bawah y=5.4..10.6, arang gelap menjulang di atas y=10.6..17.6!) */
    for (let k = 0; k < 56; k++) {
      const a = (k / 56) * Math.PI * 2;
      const fx = ox + Math.cos(a) * (rx + 0.45), fz = oz + Math.sin(a) * (rx + 0.45);
      putBox(G, 0.16, 5.3, 0.86, fx, 8.05, fz, -a + Math.PI * 0.5, C_SILV);
      const fx2 = ox + Math.cos(a) * (rx + 0.35), fz2 = oz + Math.sin(a) * (rx + 0.35);
      putBox(G, 0.16, 7.1, 0.92, fx2, 14.15, fz2, -a + Math.PI * 0.5, C_CHAR);
    }
    /* Sayap utara-selatan berbilah kayu hangat (warm timber louvers) + atap perak kantilever */
    bxTA(G, 118, 14.2, 14.5, -102, 7.1, -27.5, C_CHAR);
    bxTA(G, 118.4, 4.4, 14.8, -102, 7.4, -27.5, C_GLS);
    bxTA(G, 119.2, 0.68, 15.8, -102, 14.5, -27.5, C_SILV);
    for (let u = -158; u <= -46; u += 2.6) bxTA(G, 0.16, 12.6, 0.72, u, 7.2, -35.0, C_WOOD);

    /* KANOPI SELASAR DROP-OFF LENGKUNG PERUNGGU (DARK BRONZE BARREL VAULT, persis foto Kompas & CNBC 2025!) */
    for (let k = 0; k < 11; k++) {
      const a0 = -0.82 + (k / 11) * 1.64, a1 = -0.82 + ((k + 1) / 11) * 1.64, am = (a0 + a1) * 0.5;
      const rArc = rx + 10.6;
      const p0x = ox + Math.cos(a0) * rArc, p0z = oz + Math.sin(a0) * rArc;
      const p1x = ox + Math.cos(a1) * rArc, p1z = oz + Math.sin(a1) * rArc;
      const segL = Math.hypot(p1x - p0x, p1z - p0z) + 0.25;
      const segYaw = Math.atan2(-(p1z - p0z), p1x - p0x);
      const mx = (p0x + p1x) * 0.5, mz = (p0z + p1z) * 0.5;
      /* Lengkung atap barrel vault perunggu gelap (3 faset melengkung) + tiang baja ramping */
      putBox(G, segL, 0.22, 3.6, mx, 3.85, mz, segYaw, C_BRNZ);
      putBox(G, segL, 0.28, 2.2, mx, 4.10, mz, segYaw, C_CHAR);
      if (k % 2 === 0) {
        putCyl(G, 0.14, 0.16, 3.8, 8, p0x, 1.9, p0z, C_CHAR);
        const ipx = ox + Math.cos(a0) * (rArc - 2.6), ipz = oz + Math.sin(a0) * (rArc - 2.6);
        putCyl(G, 0.14, 0.16, 3.8, 8, ipx, 1.9, ipz, C_WHT);
      }
    }
    /* Bak tanaman hijau & bangku pelataran depan Stasiun Tanah Abang Baru */
    for (const a of [-0.36, 0.0, 0.36]) {
      const bx0 = ox + Math.cos(a) * (rx + 7.2), bz0 = oz + Math.sin(a) * (rx + 7.2);
      putBox(G, 3.8, 0.55, 2.2, bx0, 0.45, bz0, -a, C_GRAN);
      putBox(G, 3.4, 0.45, 1.8, bx0, 0.85, bz0, -a, C_LEAF);
    }

    /* Jembatan Concourse Transit Melayang (y=7.0..11.5 m) dari Rotunda menyeberang ke seluruh 4 peron */
    bxTA(G, 21.0, 0.68, (vMax - vMin) + 12, -96, 7.25, (vMin + vMax) * 0.5 - 4, C_CONC);
    bxTA(G, 20.4, 3.8, (vMax - vMin) + 11.4, -96, 9.45, (vMin + vMax) * 0.5 - 4, C_GLS);
    bxTA(G, 21.6, 0.55, (vMax - vMin) + 13, -96, 11.55, (vMin + vMax) * 0.5 - 4, C_SILV);

    /* Concourse Selatan Melayang (w636067313, u = +138..+182, y = 7.0..13.2 m) */
    const cwS = (vMax - vMin) + 2.4, cvS = (vMin + vMax) * 0.5;
    bxTA(G, 44, 0.72, cwS, 160, 7.2, cvS, C_CONC);
    bxTA(G, 43.2, 4.8, cwS - 0.6, 160, 9.9, cvS, C_GLS);
    bxTA(G, 44.6, 0.62, cwS + 1.0, 160, 12.6, cvS, C_SILV);
    bxTA(G, 44.8, 0.44, cwS + 1.2, 160, 13.1, cvS, C_CHAR);
    for (let u = 140; u <= 180; u += 3.2) for (const sd of [-1, 1]) bxTA(G, 0.16, 5.1, 0.60, u, 9.9, cvS + sd * (cwS * 0.5), C_SILV);

    /* Kerumunan komuter hidup di tangga plaza granit, bawah kanopi barrel vault, & pintu masuk timur Stasiun Tanah Abang Baru! */
    for (let k = 0; k < 64; k++) {
      const a = rr(-0.88, 0.88), rad = rr(rx + 0.8, rx + 11.8);
      const px = ox + Math.cos(a) * rad, pz = oz + Math.sin(a) * rad;
      if (roadNear(px, pz, -1, 0.55)) continue;
      const py = rad < rx + 2.0 ? 1.08 : rad < rx + 4.4 ? 0.74 : 0.36;
      HSTAND.push([px, py, pz, -a + (R() < 0.5 ? Math.PI : 0) + rr(-0.5, 0.5)]);
    }
    /* Bangku tunggu di teras luar sayap timur Stasiun Tanah Abang Baru */
    if (waSeats) {
      for (const a of [-0.62, -0.48, 0.48, 0.62]) {
        const sx = ox + Math.cos(a) * (rx + 4.6), sz = oz + Math.sin(a) * (rx + 4.6);
        if (!roadNear(sx, sz, -1, 0.35)) {
          putBox(G, 0.54, 0.45, 2.0, sx, 0.58, sz, -a, C_WOOD);
          waSeats.push({ x: sx, y: 0.38, z: sz, yaw: -a, kind: 'shelter', occ: -1 });
        }
      }
    }
  }

  /* 4) SKYBRIDGE TANAH ABANG / JPM JL. JATIBARU RAYA (w636067321 — 1:1 FOTO SARANA JAYA!)
        Portal lengkung biru langit & toska-mint + ramp pejalan kaki beratap putih + deretan kios PKL + 58 penumpang/pembeli aktif di dek! */
  {
    const sbA = [-1821.5, 152], sbB = [-1779.5, 535];
    const sdx = sbB[0] - sbA[0], sdz = sbB[1] - sbA[1], sbL = Math.hypot(sdx, sdz);
    const sax = [sdx / sbL, sdz / sbL], snv = [-sax[1], sax[0]], sbYaw = Math.atan2(-sax[1], sax[0]);
    const sbP = (s, o) => [sbA[0] + sax[0] * s + snv[0] * o, sbA[1] + sax[1] * s + snv[1] * o];
    const sbW = 12.8, yDeck = 6.2;
    const [smx, smz] = sbP(sbL * 0.5, 0);

    /* Dek struktur utama + pagar vertikal putih terbuka (semi-open airy market deck persis foto Sarana Jaya!) */
    putBox(G, sbL, 0.62, sbW, smx, yDeck + 0.31, smz, sbYaw, C_CONC);
    for (const sd of [-1, 1]) {
      const [fx, fz] = sbP(sbL * 0.5, sd * (sbW * 0.5 + 0.08));
      putBox(G, sbL + 0.4, 0.72, 0.24, fx, yDeck + 0.62, fz, sbYaw, C_JPM_B);
      putBox(G, sbL + 0.4, 0.28, 0.24, fx, yDeck + 1.15, fz, sbYaw, C_WHT);
      putBox(G, sbL + 0.4, 0.42, 0.28, fx, yDeck + 3.68, fz, sbYaw, C_JPM_M);
    }
    /* Atap pelana putih terang + skylight tengah + rusuk rangka baja melintang */
    putBox(G, sbL + 1.2, 0.34, sbW + 1.6, smx, yDeck + 4.02, smz, sbYaw, C_WHT);
    putBox(G, sbL + 0.6, 0.38, 4.0, smx, yDeck + 4.38, smz, sbYaw, C_SKY);

    /* Deretan kios PKL warna-warni di atas dek JPM (biru, oranye, merah, krem) di sisi kiri-kanan koridor tengah */
    const KIOSK_COLS = [[0.18, 0.48, 0.80], [0.92, 0.46, 0.16], [0.82, 0.22, 0.20], [0.94, 0.88, 0.74], [0.22, 0.66, 0.46]];
    for (let s = 18, ki = 0; s <= sbL - 18; s += 7.5, ki++) {
      for (const sd of [-1, 1]) {
        const [kx, kz] = sbP(s, sd * 4.2);
        putBox(G, 3.8, 1.05, 1.9, kx, yDeck + 1.15, kz, sbYaw, C_WHT);
        putBox(G, 3.6, 0.62, 1.7, kx, yDeck + 1.98, kz, sbYaw, KIOSK_COLS[(ki + (sd > 0 ? 2 : 0)) % KIOSK_COLS.length]);
      }
    }

    /* 3 PORTAL LENGKUNG BIRU LANGIT & TOSKA-MINT IKONIK JPM SARANA JAYA (Utara s=3, Tengah Stasiun s=76, Selatan Blok F/G s=sbL-3) */
    for (const sp of [3.0, 76.0, sbL - 3.0]) {
      const [px, pz] = sbP(sp, 0);
      /* Balok fasia portal biru langit + strip mint-toska di bawahnya */
      putBox(G, 1.6, 2.35, sbW + 3.2, px, yDeck + 4.55, pz, sbYaw, C_JPM_B);
      putBox(G, 1.68, 0.48, sbW + 3.24, px, yDeck + 3.25, pz, sbYaw, C_JPM_M);
      /* Penopang lengkung biru melengkung kiri-kanan mengangkangi Jl. Jatibaru! */
      for (const sd of [-1, 1]) {
        const [bx, bz] = sbP(sp, sd * (sbW * 0.5 + 1.15));
        putBox(G, 2.0, 3.6, 1.75, bx, yDeck + 1.65, bz, sbYaw, C_JPM_B);
        const [bx2, bz2] = sbP(sp, sd * (sbW * 0.5 + 1.55));
        putBox(G, 1.8, 2.1, 1.25, bx2, yDeck + 0.55, bz2, sbYaw, C_JPM_B);
        putBox(G, 0.72, yDeck + 0.2, 0.72, bx2, (yDeck + 0.2) * 0.5, bz2, sbYaw, C_WHT);
      }
    }

    /* Ramp pejalan kaki beratap putih miring turun ke trotoar di Portal Utara & Selatan (persis foto Sarana Jaya!) */
    for (const [sp, dirS] of [[3.0, -1], [sbL - 3.0, 1]]) {
      for (const sd of [-1, 1]) {
        const rampL = 18.0;
        const [rx, rz] = sbP(sp + dirS * (rampL * 0.46), sd * (sbW * 0.5 + 2.6));
        const tilt = dirS * 0.30;
        putBox(G, rampL, 0.32, 2.4, rx, yDeck * 0.54, rz, sbYaw, C_CONC, 0, tilt);
        putBox(G, rampL, 1.05, 0.14, rx + snv[0] * sd * 1.15, yDeck * 0.54 + 0.65, rz + snv[1] * sd * 1.15, sbYaw, C_WHT, 0, tilt);
        putBox(G, rampL + 0.6, 0.18, 2.8, rx, yDeck * 0.54 + 2.65, rz, sbYaw, C_WHT, 0, tilt);
      }
    }

    /* Kolom baja-beton tepi trotoar tiap 19 m */
    for (let s = 18; s <= sbL - 18; s += 19) {
      for (const sd of [-1, 1]) {
        const [px, pz] = sbP(s, sd * (sbW * 0.5 + 0.25));
        putBox(G, 0.56, yDeck + 0.2, 0.56, px, (yDeck + 0.2) * 0.5, pz, sbYaw, C_MET);
        putBox(G, 0.24, 3.5, 0.30, px, yDeck + 2.1, pz, sbYaw, C_WHT);
      }
      const [bx0, bz0] = sbP(s, 0);
      putBox(G, 0.42, 0.48, sbW + 0.8, bx0, yDeck - 0.16, bz0, sbYaw, C_CHAR);
    }

    /* Jembatan penghubung barat (z=228 -> Concourse Selatan Stasiun) & timur (z=435 -> Pasar Tanah Abang Blok F) */
    const [lxW, lzW] = sbP(76, 8.6);
    putBox(G, 7.5, 0.55, 8.2, lxW, yDeck + 0.45, lzW, sbYaw + Math.PI * 0.5, C_CONC);
    putBox(G, 7.2, 2.85, 7.6, lxW, yDeck + 2.15, lzW, sbYaw + Math.PI * 0.5, C_GLS);
    putBox(G, 7.8, 0.46, 8.6, lxW, yDeck + 3.74, lzW, sbYaw + Math.PI * 0.5, C_JPM_B);
    const [lxE, lzE] = sbP(284, -14.0);
    putBox(G, 16.0, 0.55, 7.8, lxE, yDeck + 0.40, lzE, sbYaw + Math.PI * 0.5, C_CONC);
    putBox(G, 15.6, 2.80, 7.2, lxE, yDeck + 2.08, lzE, sbYaw + Math.PI * 0.5, C_GLS);
    putBox(G, 16.4, 0.46, 8.2, lxE, yDeck + 3.64, lzE, sbYaw + Math.PI * 0.5, C_JPM_M);

    /* Daftarkan dek Skybridge ke WORLD_ANCHORS.halteDecks + isi 58 pejalan kaki & pembeli di atas JPM! */
    let sbDeckId = -1;
    if (waDecks) {
      sbDeckId = waDecks.length;
      waDecks.push({ kind: 'obb', cx: smx, cz: smz, tx: sax[0], tz: sax[1], nx: snv[0], nz: snv[1], hl: sbL * 0.5 - 6, hw: 2.8, y: yDeck + 0.62 });
    }
    for (let k = 0; k < 58; k++) {
      const [px, pz] = sbP(rr(12, sbL - 12), rr(-2.4, 2.4));
      HSTAND.push([px, yDeck + 0.62, pz, sbYaw + (R() < 0.5 ? 0 : Math.PI) + rr(-0.4, 0.4), sbDeckId]);
    }
  }

  /* 5) HANGGAR DEPO LOKOMOTIF TANAH ABANG PT KAI */
  {
    const dSeg = RAILPL.find(x => x.r.id === 'w1217668325');
    if (dSeg) {
      const [dx0, dz0, tdx, tdz] = dSeg.pl.at(160);
      const dyaw = Math.atan2(-tdz, tdx), dnx = tdz, dnz = -tdx;
      const dL = 52, dW = 14.8, dH = 9.2;
      for (const sd of [-1, 1]) {
        putBox(G, dL, dH, 0.45, dx0 + dnx * sd * (dW * 0.5), dH * 0.5, dz0 + dnz * sd * (dW * 0.5), dyaw, C_MET);
        putBox(G, dL + 0.2, 0.42, 0.55, dx0 + dnx * sd * (dW * 0.5), 7.8, dz0 + dnz * sd * (dW * 0.5), dyaw, C_KAI_O);
        putBox(G, dL + 0.2, 0.55, 0.55, dx0 + dnx * sd * (dW * 0.5), 8.35, dz0 + dnz * sd * (dW * 0.5), dyaw, C_KAI_B);
      }
      putBox(G, dL + 1.4, 0.45, dW + 1.8, dx0, dH + 0.25, dz0, dyaw, [0.34, 0.37, 0.41]);
      putBox(G, dL - 4, 1.35, 4.4, dx0, dH + 1.05, dz0, dyaw, C_SKY);
      for (const sd of [-1, 1]) {
        putBox(G, 0.45, dH - 6.3, dW + 0.4, dx0 + tdx * sd * (dL * 0.5), 6.3 + (dH - 6.3) * 0.5, dz0 + tdz * sd * (dL * 0.5), dyaw, C_KAI_B);
      }
    }
  }

  /* 6) PAPAN NAMA LENGKUNG 3D "STASIUN TANAH ABANG BARU" + PORTAL "JEMBATAN PENYEBERANGAN MULTIGUNA TANAH ABANG" */
  const mkSignTex = (w, h, drawFn, _key) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    drawFn(cv.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return patch(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.30, metalness: 0.14, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide }), 'transitSign_shared', sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (0.12 + 0.95 * uNight);');
    });
  };
  /* Banner melengkung membungkus drum rotunda timur (1:1 foto Kompas & CNBC 2025: KAI · DKI · SBSN di atas, STASIUN TANAH ABANG BARU emas-putih terang di bawah!) */
  const rotSignMat = mkSignTex(2048, 512, (cx, w, h) => {
    cx.clearRect(0, 0, w, h);
    /* Pita backing tipis kontras tinggi agar terbaca tajam di siang & malam */
    cx.fillStyle = 'rgba(20, 25, 34, 0.86)'; cx.fillRect(w * 0.14, 304, w * 0.72, 148);
    cx.fillStyle = '#e5be49'; cx.fillRect(w * 0.14, 300, w * 0.72, 8); cx.fillRect(w * 0.14, 448, w * 0.72, 8);
    /* Baris atas: emblem KAI, SBSN, DKI di atas kisi arang */
    cx.fillStyle = 'rgba(24, 30, 40, 0.78)'; cx.fillRect(w * 0.22, 62, w * 0.56, 128);
    cx.font = 'bold 92px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillStyle = '#5386f2'; cx.fillText('KAI', w * 0.31, 126);
    cx.fillStyle = '#f27629'; cx.fillRect(w * 0.352, 88, 28, 76);
    cx.fillStyle = '#f5f7fa'; cx.fillText('SBSN', w * 0.52, 126);
    cx.fillStyle = '#f0c43c'; cx.beginPath(); cx.arc(w * 0.69, 126, 44, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = '#183e85'; cx.font = 'bold 36px sans-serif'; cx.fillText('DKI', w * 0.69, 128);
    /* Baris bawah: huruf besar STASIUN TANAH ABANG BARU terang berbingkai emas */
    cx.font = 'bold 104px sans-serif';
    cx.lineWidth = 8; cx.strokeStyle = '#d4a62e';
    cx.strokeText('STASIUN TANAH ABANG BARU', w * 0.50, 380);
    cx.fillStyle = '#fff9e6';
    cx.fillText('STASIUN TANAH ABANG BARU', w * 0.50, 380);
  }, 'taRotSign');
  {
    const cylSign = new THREE.CylinderGeometry(23.55, 23.55, 9.6, 36, 1, true, Math.PI * 0.06, Math.PI * 0.88);
    cylSign.translate(-1811.5, 10.6, -25.5);
    const m = new THREE.Mesh(cylSign, rotSignMat); m.renderOrder = 2; scene.add(m);
  }
  const jpmSignMat = mkSignTex(1536, 256, (cx, w, h) => {
    cx.fillStyle = '#338ed6'; cx.fillRect(0, 0, w, h);
    cx.fillStyle = '#40c2b0'; cx.fillRect(0, h - 34, w, 34);
    cx.fillStyle = '#e5b832'; cx.fillRect(36, 46, 86, 114);
    cx.fillStyle = '#193b7a'; cx.font = 'bold 28px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    cx.fillText('DKI', 79, 104);
    cx.fillStyle = '#ffffff'; cx.font = 'bold 58px sans-serif'; cx.textAlign = 'left';
    cx.fillText('JEMBATAN PENYEBERANGAN MULTIGUNA TANAH ABANG', 148, 108);
    cx.fillStyle = '#dff7f4'; cx.font = 'bold 26px sans-serif';
    cx.fillText('SARANA JAYA · INTEGRASI STASIUN TANAH ABANG — PASAR BLOK F & G', 150, 174);
  }, 'jpmSign');
  const addSign = (mat, w, h, x, y, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; scene.add(m);
  };
  addSign(jpmSignMat, 15.6, 2.45, -1821.5, 10.75, 151.1, Math.PI);
  addSign(jpmSignMat, 15.6, 2.45, -1779.5, 10.75, 535.9, 0);
  addSign(jpmSignMat, 15.6, 2.45, -1844.5, 10.6, 254.2, 0);

  const taMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.44, metalness: 0.24 }), 'taHub', sh => {
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); totalEmissiveRadiance += diffuseColor.rgb * uNight * (Nw.y < -0.5 ? 1.95 : 0.14) * vec3(1.0, 0.96, 0.88); }');
  });
  const taMain = new THREE.Mesh(setMeta(mergeGeometries(G), taId >= 0 ? taId : sbId), taMat);
  taMain.castShadow = true; taMain.receiveShadow = true; scene.add(taMain); PICK.push(taMain);
  const taRoofMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.40, metalness: 0.30, transparent: false, side: THREE.FrontSide }), 'taHubR', sh => {
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); totalEmissiveRadiance += diffuseColor.rgb * uNight * (Nw.y < -0.5 ? 1.9 : 0.08) * vec3(1.0, 0.96, 0.88); }');
  });
  const taRoof = new THREE.Mesh(mergeGeometries(RG), taRoofMat);
  taRoof.castShadow = true; taRoof.receiveShadow = true; taRoof.renderOrder = 2; scene.add(taRoof);
  ctx.state.ELEVST.push({ roof: taRoof });
  }
}
}
