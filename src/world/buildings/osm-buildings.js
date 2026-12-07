import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attachCpuDropOnUpload } from '../tile-stream-manager.js';
import { getDistrictBuildingExclusions, getDistrictLandmarkCurations } from '../districts/registry.js';
import {
  PLINTH_EMBED_Y,
  safeInset,
  safeRoofBox,
  emitCappedHollowParapetToGB,
  emitClosedHipRoofToGB,
} from '../arch/tectonic-kernel.js';

const MONAS_PARK_CLEANUP_IDS = new Set();
const NOTABLE_LANDMARK_CURATION = getDistrictLandmarkCurations();
const DISTRICT_BUILDING_EXCLUSIONS = getDistrictBuildingExclusions();

export async function initOsmBuildings(ctx) {
  const {
    FT, GB, PICK, Qd, RAILPL, REC, ROADS, SX0, SX1, SZ0, SZ1, U, addFeat, areaR, buildingMat, centroid, chunkKey, hj, hoverable, inRing, loaderSet, orient, patch, pts2, rep, scene, setMeta, tick0
  } = ctx;
loaderSet('Mengekstrusi bangunan OSM…', 0.4); await tick0();
const marble = patch(new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.54 }), /* marmer/plester kolonial PBR dengan urat halus & micro-bump */ 'marble', sh => { hoverable(sh);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    vec2 mUv = vec2(vWPos.x + vWPos.z, vWPos.y);
    vec4 mp = texture2D(uWallPBR, mUv * 0.25);
    float mClose = smoothstep(1.8, 7.5, uZoom);
    float mVein = vnoise(vWPos.xz * 0.35 + vWPos.y * 0.25);
    float mBump = mp.r * 0.35 + mp.g * 0.35 * mClose;
    float _mW = wetAt(vWPos.xz);
    diffuseColor.rgb *= (0.93 + 0.1 * mp.b) * (0.96 + 0.06 * mVein) * mix(0.76, 1.0, 1.0 - exp(-max(vWPos.y, 0.0) / 3.2)) * (1.0 - 0.24 * _mW);`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    { float bk = 0.045 * (0.4 + 0.8 * mClose) * (1.0 - smoothstep(0.08, 0.38, fwidth(mUv.x)));
      normal = bumpN(-vViewPosition, normal, vec2(dFdx(mBump), dFdy(mBump)) * bk * 22.0, faceDirection); }`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = mix(0.42 + 0.24 * mp.a, 0.28, wetAt(vWPos.xz) * 0.72);`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uNight * floodLight(normalize((vec4(normal, 0.0) * viewMatrix).xyz), vWPos, diffuseColor.rgb);'); });
const goldM = patch(new THREE.MeshStandardMaterial({ color: 0xd8b454, roughness: 0.34, metalness: 0.62 }), 'gold', sh => { hoverable(sh);
  /* logam kuningan/emas arsitektural PBR murni (Garuda Istana, mastaka): 100% tunduk pada pencahayaan matahari & sorot malam tanpa self-emission palsu! */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    { vec4 gp = texture2D(uWallPBR, vec2(vWPos.x + vWPos.z, vWPos.y) * 0.9);
      diffuseColor.rgb *= (0.94 + 0.12 * gp.b); }`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uNight * floodLight(normalize((vec4(normal, 0.0) * viewMatrix).xyz), vWPos, diffuseColor.rgb);'); });
const monasFlameM = patch(new THREE.MeshStandardMaterial({ color: 0xffd54f, roughness: 0.24, metalness: 0.62, emissive: 0xffa61a, emissiveIntensity: 0 }), 'monasFlame', sh => { hoverable(sh);
  /* khusus Lidah Api Emas 24K Monas: pantulan Fresnel hangat + sorot emas malam */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { vec3 Nv = normalize(normal), Vv = normalize(vViewPosition);
      float fr = pow(1.0 - max(dot(Nv, Vv), 0.0), 2.4);
      totalEmissiveRadiance += vec3(1.25, 0.80, 0.18) * uNight * (0.45 + 0.55 * fr); }`); });
const monasMarble = patch(new THREE.MeshStandardMaterial({ color: 0xebe7de, roughness: 0.38, metalness: 0.04 }), 'monasMarble', sh => { hoverable(sh);
  /* panel marmer Italia Carrara pada obelisk & cawan Monas: kisi sambungan panel 2,2×1,6 m + variasi lempeng + urat marmer + sorot malam */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    vec2 mmUv = vec2(vWPos.x + vWPos.z, vWPos.y);
    vec2 mpGrid = vec2(mmUv.x / 2.2, mmUv.y / 1.6);
    vec2 mpF = abs(fract(mpGrid) - 0.5), mpW = fwidth(mpGrid) + 1e-4;
    float mpLine = max(smoothstep(0.47 - mpW.x * 1.4, 0.5, mpF.x), smoothstep(0.47 - mpW.y * 1.4, 0.5, mpF.y)) * (1.0 - smoothstep(0.28, 0.62, max(mpW.x, mpW.y)));
    float mpTile = hash12(floor(mpGrid));
    vec4 mmTex = texture2D(uWallPBR, mmUv * 0.32);
    float mmVein = vnoise(vWPos.xz * 0.28 + vWPos.y * 0.18);
    float mmBump = mmTex.r * 0.3 - mpLine * 0.55;
    diffuseColor.rgb *= (0.94 + 0.08 * mpTile) * (0.95 + 0.08 * mmVein) * (1.0 - 0.15 * mpLine) * (1.0 - 0.20 * wetAt(vWPos.xz));`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    { float mk = 0.05 * (1.0 - smoothstep(0.12, 0.45, fwidth(mmUv.x)));
      normal = bumpN(-vViewPosition, normal, vec2(dFdx(mmBump), dFdy(mmBump)) * mk * 24.0, faceDirection); }`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = mix(0.28 + 0.22 * mmTex.a + 0.18 * mpLine, 0.22, wetAt(vWPos.xz) * 0.72);`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uNight * floodLight(normalize((vec4(normal, 0.0) * viewMatrix).xyz), vWPos, diffuseColor.rgb) * 1.15;'); });
const monasPlazaMat = patch(new THREE.MeshStandardMaterial({ color: 0xd9d3c7, roughness: 0.64, metalness: 0.04 }), 'monasPlaza', sh => { hoverable(sh);
  /* pelataran granit Pelataran Merdeka & Silang Monas: kisi ubin granit 1,8 m + pita andesit gelap konsentris & aksial + PBR micro-bump */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    vec2 rel = vWPos.xz - vec2(-39.25, -908.0);
    vec2 gUv = rel / 1.8; vec2 gF = abs(fract(gUv) - 0.5), gW = fwidth(gUv) + 1e-4;
    float gLine = max(smoothstep(0.46 - gW.x * 1.3, 0.5, gF.x), smoothstep(0.46 - gW.y * 1.3, 0.5, gF.y)) * (1.0 - smoothstep(0.3, 0.65, max(gW.x, gW.y)));
    float cheby = max(abs(rel.x), abs(rel.y));
    float fwC = max(fwidth(cheby), 1e-4);
    float ringBand = smoothstep(0.46 - fwC / 14.0, 0.46 + fwC / 14.0, abs(fract(cheby / 14.0) - 0.5)) * (1.0 - smoothstep(0.18, 0.45, fwC / 14.0));
    float fwRx = max(fwidth(rel.x), 1e-4), fwRy = max(fwidth(rel.y), 1e-4);
    float axisBand = (1.0 - smoothstep(3.4 - fwRx, 3.4 + fwRx, abs(rel.x))) * smoothstep(2.6 - fwRx, 2.6 + fwRx, abs(rel.x))
                   + (1.0 - smoothstep(3.4 - fwRy, 3.4 + fwRy, abs(rel.y))) * smoothstep(2.6 - fwRy, 2.6 + fwRy, abs(rel.y));
    float darkBand = clamp(max(ringBand * 0.85, axisBand), 0.0, 1.0);
    vec4 gp = texture2D(uWallPBR, rel * 0.22);
    float tileVar = 0.93 + 0.11 * hash12(floor(gUv));
    vec3 granite = mix(diffuseColor.rgb * tileVar, vec3(0.24, 0.24, 0.25), darkBand * 0.72);
    diffuseColor.rgb = granite * (1.0 - 0.13 * gLine) * (0.93 + 0.12 * gp.b) * (1.0 - 0.26 * wetAt(vWPos.xz));`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = mix(0.52 + 0.24 * texture2D(uWallPBR, vWPos.xz * 0.22).a, mix(0.24, 0.30, rainAt(vWPos.xz)), wetAt(vWPos.xz) * 0.74);`); });
const domeM = patch(new THREE.MeshStandardMaterial({ color: 0xd6dadb, roughness: 0.32, metalness: 0.7 }), 'dome', sh => { hoverable(sh);
  /* kubah disorot dari cincin di kakinya: terang di bawah, meredup ke puncak */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); float dl = pow(1.0 - clamp(Nw.y, 0.0, 1.0), 2.2), crw = smoothstep(0.93, 1.0, Nw.y); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.86, 0.93, 1.0) * uNight * (0.025 + 0.85 * dl + 0.22 * crw); }'); /* kubah: wash cool-white dari cincin lampu di tambur, meredup ke puncak, aksen tipis di puncak */ });
const domeG = new THREE.MeshStandardMaterial({ color: 0x3c7a62, roughness: 0.5, metalness: 0.2 }); patch(domeG, 'domeG', hoverable);
const domeW = patch(new THREE.MeshStandardMaterial({ color: 0xe0ddd4, roughness: 0.36, metalness: 0.04 }), 'domeW', sh => { hoverable(sh);
  /* kubah Istiqlal: tegel keramik putih (istiqlal.or.id), kisi konsentris + meridian + micro-glaze keramik */
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    { float r = vWPos.y / 0.85, a = atan(vWPos.z - uIsqC.y, vWPos.x - uIsqC.x) * 18.0 / 3.14159;
      float wr = fwidth(r) + 1e-4, wa = fwidth(a) + 1e-4;
      float gr = smoothstep(0.47 - wr, 0.5, abs(fract(r) - 0.5)) * (1.0 - smoothstep(0.3, 0.6, wr));
      float ga = smoothstep(0.48 - wa, 0.5, abs(fract(a) - 0.5)) * (1.0 - smoothstep(0.3, 0.6, wa));
      float tileB = max(gr, ga * 0.75);
      diffuseColor.rgb *= (1.0 - 0.09 * tileB) * (0.96 + 0.08 * texture2D(uWallPBR, vec2(a * 0.4, r * 0.4)).b); }`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n { vec3 Nw = normalize((vec4(normal, 0.0) * viewMatrix).xyz); float dl = pow(1.0 - clamp(Nw.y, 0.0, 1.0), 2.2), crw = smoothstep(0.93, 1.0, Nw.y); totalEmissiveRadiance += diffuseColor.rgb * vec3(0.86, 0.93, 1.0) * uNight * (0.025 + 0.85 * dl + 0.22 * crw); }'); /* kubah: wash cool-white dari cincin lampu di tambur, meredup ke puncak, aksen tipis di puncak */ });
ctx.state.MONAS = null; ctx.state.ISTIQLAL = null; const OCC = [];
const BID = new Map();
const parseHex = c => { if (!c) return -1; const k = { white: '#ffffff', grey: '#9a9a9a', gray: '#9a9a9a', red: '#b5462f', brown: '#7a5a40', yellow: '#e2c46a', beige: '#d8cba8', blue: '#5a7fa8', green: '#5a8a5a', orange: '#d9823b' }[c.toLowerCase()] || c; const m = /^#?([0-9a-f]{6})$/i.exec(k); return m ? parseInt(m[1], 16) : -1; };
/* ---------- koreksi landmark: tinggi OSM untuk beberapa landmark jelas salah (Katedral 3,5 m, Immanuel 3,5 m, GI 10,5 m).
   Angka dengan sumber publik ditandai hs=3; sisanya tetap berlabel asumsi di tooltip. ---------- */
const LANDMARKS = [];
const ISTANA_WING_NAMES = {};
const ISTANA_WING_IDS = new Set();
const PETOJO_CURATION = {};
for (const r of REC.b) { if (r.n === 'Menara BCA' || r.n === 'Kempinski Private Apartment') r.st = 2; if (r.n === 'Wisma Nusantara' || r.n === 'Sarinah') r.st = 3;
  if (MONAS_PARK_CLEANUP_IDS.has(r.id)) { r._skipOverlap = true; continue; }
  if (DISTRICT_BUILDING_EXCLUSIONS.length && r.r && r.r[0] && r.r[0].length >= 6) {
    const flat = r.r[0]; let sx = 0, sz = 0; const n = flat.length / 2;
    for (let k = 0; k < flat.length; k += 2) { sx += flat[k] * Qd; sz += flat[k + 1] * Qd; }
    const cx = sx / n, cz = sz / n;
    if (DISTRICT_BUILDING_EXCLUSIONS.some(ex => (cx - ex.x) ** 2 + (cz - ex.z) ** 2 <= ex.r * ex.r)) { r._skipOverlap = true; continue; }
  }
  if (NOTABLE_LANDMARK_CURATION[r.id]) { const p = NOTABLE_LANDMARK_CURATION[r.id]; r.n = p.n; r.h = p.h; if (p.mh) r.mh = p.mh; r.st = p.st; r.t = p.t; r.hs = 2; r.hNote = p.note; if (p.own) r.lm = { kind: 'own', note: p.note }; continue; }
  if (PETOJO_CURATION[r.id]) { const p = PETOJO_CURATION[r.id]; r.n = p.n; r.h = p.h; if (p.mh) r.mh = p.mh; r.st = p.st; r.t = p.t; r.hs = 2; r.hNote = p.note; if (p.own) r.lm = { kind: 'own', note: p.note }; continue; }
  if (r.id === 'w122152278') { r.n = 'Menara Mahkamah Agung RI'; r.h = 52; r.hs = 2; r.lm = { kind: 'own', maTower: true, note: 'Gedung Menara Mahkamah Agung RI (15 lantai): menara neoklasik modern berpilaster marmer putih, kaca perunggu & mahkota kornis klasik.' }; continue; }
  if (r.id === 'w748910293' || r.id === 'w1233838806') { r.lm = { kind: 'own', note: r.id === 'w748910293' ? 'Amfiteater Terbuka Lapangan Banteng.' : 'Gerbang Pasar Baru (1820).' }; continue; }
  if (ISTANA_WING_IDS.has(r.id)) { if (!r.n) r.n = ISTANA_WING_NAMES[r.id]; r.lm = { kind: 'own', istWing: true, note: 'Kompleks Istana Kepresidenan & Mahkamah Agung RI: paviliun neoklasik kolonial putih beratap terakota.' }; continue; }
  if (!r.n) continue; const L = LANDMARKS.find(l => l.re.test(r.n)); if (!L) continue; if (L.h) { r.h = L.h; r.hs = L.hs; } if (L.nodome) r.dome = null; if (L.kind === 'portico') { r.st = 3.2; if (!r.c) r.c = '#e6e1d5'; } if (L.kind) r.lm = L; else r.hNote = L.note; }
/* Guard sistemik kanopi OSM (19 record building=roof zona ekspansi Barat kehilangan flag rf=2 & mh):
   mencegah ekstrusi gedung pejal 2-6 lantai di atas jalan/service/footway. */
for (const r of REC.b) {
  if (r.t === 'roof' && r.rf !== 2 && !r.lm && !r._skipOverlap) {
    r.rf = 2;
    r.mh = Math.max(r.mh || 0, 3.8);
    r.h = Math.max(r.mh + 0.7, Math.min(r.h || 4.6, 4.8));
  }
}

/* ---------- SISTEM ARSITEKTUR PROSEDURAL ----------
   Tiap gedung OSM diklasifikasi ke tipologi (tag OSM → inferensi dari tinggi, luas, atap bila tag kosong), lalu dibangun dari komponen:
   1) cangkang (BufferGeometry per petak): massa dengan setback podium/menara/mahkota, atap perisai/pelana per OBB, lantai tambahan kampung;
   2) fasad (InstancedMesh per petak): kusen+ambang, pier, spandrel, balkon+pagar, AC, kanopi, kolom, papan nama, mesin & tandon atap;
   3) LOD: cangkang selalu (siluet tetap), fasad struktural dari zoom ±1,2, detail halus dari ±2,4; di perspektif dibatasi jarak petak.
   Footprint & tinggi OSM tidak pernah digeser: setback hanya masuk KE DALAM footprint, puncak tetap di height OSM. */
/* inset poligon CCW sejauh d (miter dijepit); null bila ada titik keluar */
const insetRing = (ring, d) => { const n = ring.length, o = ring.map((p, i) => { const a = ring[(i - 1 + n) % n], b = ring[(i + 1) % n], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1], n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2]; let m = [n1[0] + n2[0], n1[1] + n2[1]]; const ml = Math.hypot(...m) || 1; m = [m[0] / ml, m[1] / ml];
    const k = d / Math.max(0.35, m[0] * n1[0] + m[1] * n1[1]); return [p[0] - m[0] * k, p[1] - m[1] * k]; }); return o.every(q => inRing(q[0], q[1], ring)) ? o : null; };
const ARCH = {
  classify(r, A, seed) { const t = r.t || '', n = r.n || '', h = r.h, hs = (seed * 7.13) % 1;
    if (r.lm) return 'landmark';
    if (t === 'train_station') return 'stasiun';
    if (t === 'hotel' || (/\bhotel\b|\binn\b/i.test(n) && h >= 7)) return 'hotel';
    if (/apartments|dormitory/.test(t) || /apartemen|apartment|residence|suites|rusun|rumah susun/i.test(n)) return h >= 12 ? 'apartemen' : 'rumah';
    if ((/clinic|pharmacy/.test(t) || /\bapotek\b|\bkimia farma\b|\bk-?24\b|\bklinik\b/i.test(n)) && h < 18) return 'komersial';
    if (/school|kindergarten|university|college|hospital|government|townhall|embassy|governor|village_office|community|military|church|mosque|public|civic/.test(t)) return h >= 30 ? 'kantor' : 'institusi';
    if ((t === 'bank' || /\bbank\b|\bbca\b|\bmandiri\b|\bbri\b|\bbni\b/i.test(n)) && h < 24) return 'komersial';
    if (/office|bank/.test(t)) return 'kantor';
    if (/retail|commercial|parking|supermarket/.test(t)) return r.st === 7 ? 'ruko' : h >= 40 ? 'kantor' : 'komersial';
    if (r.st === 7) return 'ruko';
    if (r.rf === 1 && h < 10) return A < 90 ? 'kampung' : 'rumah';
    if (/house|residential|detached|semidetached/.test(t)) return h < 10 ? 'rumah' : 'apartemen';
    if (h >= 40) return r.st === 2 ? 'kantor' : hs < 0.38 ? 'apartemen' : hs < 0.52 ? 'hotel' : 'kantor';
    if (h >= 18) return hs < 0.45 ? 'apartemen' : 'kantor';
    if (A > 1500) return 'komersial';
    if (h < 8 && A < 120) return 'kampung';
    return A < 400 ? 'rumah' : 'institusi'; },
  obb(ring) { const [cx, cz] = centroid(ring); let sxx = 0, szz = 0, sxz = 0; ring.forEach(([x, z]) => { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); });
    const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]]; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    ring.forEach(([x, z]) => { const du = (x - cx) * u[0] + (z - cz) * u[1], dv = (x - cx) * v[0] + (z - cz) * v[1]; u0 = Math.min(u0, du); u1 = Math.max(u1, du); v0 = Math.min(v0, dv); v1 = Math.max(v1, dv); });
    return { cx, cz, a, u, v, u0, u1, v0, v1, P3: (du, dv, y) => new THREE.Vector3(cx + u[0] * du + v[0] * dv, y, cz + u[1] * du + v[1] * dv), P: (du, dv) => [cx + u[0] * du + v[0] * dv, cz + u[1] * du + v[1] * dv] }; },
  /* inset ke arah centroid sejauh ±d meter; null bila keluar footprint (bentuk L/U) atau terlalu kecil */
  inset(ring, c, A, d) { const k = 1 - d / Math.max(4, Math.sqrt(A) / 2); if (k < 0.5) return null; const q = ring.map(p => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]); return q.every(p => inRing(p[0], p[1], ring)) ? q : null; },
};
/* segitiga tegak dengan normal yang diminta (ujung pelana): winding ditentukan dari normal, bukan ditebak */
GB.prototype.vtri = function (P, n, info, fl) { const v1 = new THREE.Vector3().subVectors(P[1], P[0]), v2 = new THREE.Vector3().subVectors(P[2], P[0]); if (v1.cross(v2).dot(n) < 0) P = [P[0], P[2], P[1]];
  const t = new THREE.Vector3(-n.z, 0, n.x); for (const q of P) this.v(q.x, q.y, q.z, [n.x, n.y, n.z], q.x * t.x + q.z * t.z, q.y, [t.x, 0, t.z], info, fl); };
/* atap perisai / pelana di OBB (bubungan sepanjang sisi panjang), dengan lisplang vertikal & plafon teritis tertutup (anti-floating sheet!) */
GB.prototype.hipRoof = function (o, u0, u1, v0, v1, ye, yr, seed, style, fl, gable, wallSt) {
  const info = [seed, style, 2, yr], swap = (u1 - u0) < (v1 - v0);
  const V = swap ? (a, b, y) => o.P3(b, a, y) : (a, b, y) => o.P3(a, b, y), [a0, a1, b0, b1] = swap ? [v0, v1, u0, u1] : [u0, u1, v0, v1], hw = (b1 - b0) / 2, bc = (b0 + b1) / 2;
  const r0 = gable ? a0 : Math.min(a0 + hw, (a0 + a1) / 2), r1 = gable ? a1 : Math.max(a1 - hw, (a0 + a1) / 2);
  const A = V(a0, b0, ye), B = V(a1, b0, ye), C = V(a1, b1, ye), D = V(a0, b1, ye), R0 = V(r0, bc, yr), R1 = V(r1, bc, yr);
  const fasciaH = Math.min(0.26, Math.max(0.14, (yr - ye) * 0.14)), ySoffit = ye - fasciaH;
  const eaveQuad = [[A.x, A.z], [B.x, B.z], [C.x, C.z], [D.x, D.z]];
  if (areaR(eaveQuad) < 0) eaveQuad.reverse();
  this.walls(eaveQuad, ySoffit, ye, [seed, 4, 0, ye], fl);
  this.capDown([eaveQuad], ySoffit, [seed, 4, 1, ySoffit], fl);
  this.tri([A, B, R1], info, fl); this.tri([A, R1, R0], info, fl); this.tri([C, D, R0], info, fl); this.tri([C, R0, R1], info, fl);
  if (!gable) { this.tri([D, A, R0], info, fl); this.tri([B, C, R1], info, fl); return; }
  const ax = new THREE.Vector3().subVectors(B, A).normalize(), wi = [seed, wallSt, 0, ye];
  this.vtri([D.clone(), A.clone(), R0.clone()], ax.clone().negate(), wi, fl); this.vtri([B.clone(), C.clone(), R1.clone()], ax, wi, fl);
};
const MODB = [], REAL_BLDG = [], WORLD_B_EXTRA_BLDG = [], HALTE_OSM = [], LENGGANG = []; ctx.state.GAMBIR = null; ctx.state.ELEVST = []; ctx.state.SARINAH = null; ctx.state.HOTELI = null; ctx.state.ZONEAT = () => 'mixed';
const LENGGANG_IDS = new Set(['w1160194171', 'w1160194172', 'w1160194174']);
{
  const Bk = new Map(), domes = [], domesBig = [];
  const idSeed = id => {
    const s = String(id ?? '');
    let n = parseInt(s.slice(1), 10);
    if (!Number.isFinite(n)) {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      n = h;
    }
    return ((Math.abs(n) % 997) / 997) * 50 + 1;
  };
  /* ================= GRAMMAR DISTRIK (morfologi kota) =================
     8 472 dari 9 184 gedung tanpa tag tipe → tipologi per gedung saja menghasilkan "variasi satu sistem". Medan zona 100 m dihitung dari statistik
     tapak (porsi luas per tipologi inferensi, tinggi rerata berbobot luas, gedung sipil bernama, jarak ke stasiun), dihaluskan 3×3, lalu jadi
     pengendali parameter: koreksi tipologi, palet warna kawasan, atap kolonial, setback CBD. Di dalamnya, gedung yang bersinggungan (celah < 4 m,
     zona sama) disatukan jadi "deret/blok" (union-find) yang berbagi palet, tinggi lantai dasar, & jenis kanopi; variasi antar gedung kecil saja.
     Zona = interpretasi GIS, bukan data resmi. Label: cbd, civic (kolonial/pemerintahan), ruko, kampung, villa (rumah taman ala Menteng), inst, hub, mixed */
  const ZONE = (() => { const CS = 100, cell = new Map(), key = (x, z) => Math.floor(x / CS) + ',' + Math.floor(z / CS), K = () => ({ A: 0, hA: 0, tall: 0, kamp: 0, ruko: 0, rumah: 0, inst: 0, civ: 0, n: 0, kN: 0, rN: 0, hN: 0 });
    const civRe = /istana|museum|gereja|katedral|kantor pos|kesenian|mahkamah|kementerian|departemen|sekretariat|bank indonesia|balai|gedung (a|b|c|d|i|ii|utama)\b|joang|perpustakaan|arsip|pancasila|filateli|immanuel|stasiun gambir|wisma negara|bina graha/i;
    /* ruko = deret berdinding bersama ATAU muka ke jalan utama. Heuristik lama (6–18 m, < 500 m², tanpa tag → ruko) membuat rumah taman Menteng
       ikut jadi ruko. Uji fisik: tetangga bersentuhan (< 1,2 m) & jarak ke jalan primer–tersier */
    /* Cache ring, centroid, area, & bbox ONCE across all 96k buildings (reused by ZONE, overlap pre-pass, extrusion, monas-hi-plazas, trees-wind-bakes, & street-furniture -> eliminates 5x redundant orient/pts2 passes!) */
    const PRE = [];
    for (const r of REC.b) {
      if (!r.r) continue;
      const rings = orient(r.r.map(pts2)), ring = rings[0];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < ring.length; k++) { const x = ring[k][0], z = ring[k][1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      const c = centroid(ring), A = Math.abs(areaR(ring));
      r._rings = rings; r._ring = ring; r._c = c; r._A = A; r._bb = [x0, z0, x1, z1];
      if (!r.mon) PRE.push({ r, ring, c, A, touch: 0 });
    }
    const PG = new Map();
    /* P.touch HANYA dipakai kandidat ruko beratap datar (rf===0, 6<=h<18, A<500) -> skip >30rb rumah kampung rf===1 biar boot 10x lebih kencang! */
    const needTouch = p => !p.r.lm && p.r.rf === 0 && p.r.h >= 6 && p.r.h < 18 && p.A < 500 && p.r.st !== 2 && p.r.st !== 4;
    PRE.forEach((b, i) => { if (!needTouch(b)) return; const k = Math.floor(b.c[0] / 40) + ',' + Math.floor(b.c[1] / 40); if (!PG.has(k)) PG.set(k, []); PG.get(k).push(i); });
    const segD = (p, rg) => { let m = 1e9; for (let k = 0; k < rg.length; k++) { const a = rg[k], b = rg[(k + 1) % rg.length], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1])); } return m; };
    PRE.forEach((b, i) => { if (!needTouch(b)) return; const R0 = Math.sqrt(b.A); for (let a = -1; a <= 1; a++) for (let c2 = -1; c2 <= 1; c2++) for (const j of PG.get((Math.floor(b.c[0] / 40) + a) + ',' + (Math.floor(b.c[1] / 40) + c2)) || []) { if (j <= i) continue; const o = PRE[j];
      if (Math.hypot(o.c[0] - b.c[0], o.c[1] - b.c[1]) > (R0 + Math.sqrt(o.A)) * 0.75 + 2) continue; if (b.ring.some(p => segD(p, o.ring) < 1.2) || o.ring.some(p => segD(p, b.ring) < 1.2)) { b.touch++; o.touch++; } } });
    const MR = new Map(); for (const rd of REC.r) { if (!/^(primary|secondary|tertiary)/.test(rd.c || '') || !rd.p) continue; for (let i = 0; i + 1 < rd.p.length; i += 2) { const x = rd.p[i] * Qd, z = rd.p[i + 1] * Qd, k = Math.floor(x / 30) + ',' + Math.floor(z / 30); if (!MR.has(k)) MR.set(k, []); MR.get(k).push([x, z]); } }
    const nearMain = b => { const R1 = Math.sqrt(b.A) / 2 + 14; for (let a = -1; a <= 1; a++) for (let c2 = -1; c2 <= 1; c2++) for (const [x, z] of MR.get((Math.floor(b.c[0] / 30) + a) + ',' + (Math.floor(b.c[1] / 30) + c2)) || []) if (Math.hypot(x - b.c[0], z - b.c[1]) < R1) return true; return false; };
    const B0 = []; for (const P of PRE) { const { r, ring, c, A } = P, seed = idSeed(r.id);
      if (!r.lm && r.rf === 0 && r.h >= 6 && r.h < 18 && A < 500 && r.st !== 2 && r.st !== 4 && (!r.t || /commercial|retail|house|residential/.test(r.t))) {
        if (P.touch > 0 || /commercial|retail/.test(r.t || '') || (nearMain(P) && A < 150)) r.st = 7;
        else if (!r.t && r.h <= 12.5) r.typHint = 'rumah';
      }
      let typ = r.lm ? 'landmark' : ARCH.classify(r, A, seed); if (r.typHint && typ !== 'ruko' && !r.t) typ = r.typHint; B0.push({ r, ring, c, A, typ }); const k = key(...c); if (!cell.has(k)) cell.set(k, K()); const q = cell.get(k);
      q.A += A; q.hA += r.h * A; q.n++; if (r.h >= 30) q.tall += A; if (typ === 'kampung') { q.kamp += A; q.kN++; } if (typ === 'ruko') { q.ruko += A; q.rN++; } if (typ === 'rumah') { q.rumah += A; q.hN++; } if (typ === 'institusi' || typ === 'landmark') q.inst += A; if (civRe.test(r.n || '') || r.lm) q.civ++; }
    const ST = REC.b.filter(r => r.t === 'train_station').map(r => centroid(orient(r.r.map(pts2))[0])), lab = new Map();
    for (const [k, _] of cell) { const [i, j] = k.split(',').map(Number), S = K(); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = cell.get((i + a) + ',' + (j + b)); if (!q) continue; const w = a || b ? 0.5 : 1; for (const f in S) S[f] += q[f] * w; }
      const cx = (i + 0.5) * CS, cz = (j + 0.5) * CS, A = S.A || 1, mh = S.hA / A; let L = 'mixed';
      if (ST.some(([x, z]) => Math.hypot(x - cx, z - cz) < 150)) L = 'hub'; else if (S.tall / A > 0.35 || mh > 32) L = 'cbd'; else if (S.civ >= 1.5 && S.kamp / A < 0.4) L = 'civic';
      else if (S.rN / S.n > 0.22 || S.ruko / A > 0.3) L = 'ruko'; /* deret ruko linear: kalah porsi di sel 100 m bila kampung dicek dulu */ else if (S.kN / S.n > 0.42 && S.n > 10) L = 'kampung'; else if (S.hN / S.n > 0.35 && S.kN / S.n < 0.35) L = 'villa'; /* porsi jumlah: rumah kampung kecil kalah di porsi luas */ else if (S.inst / A > 0.35) L = 'inst';
      lab.set(k, L); }
    const at = (x, z) => lab.get(key(x, z)) || 'mixed'; ctx.state.ZONEAT = at;
    /* deret/blok: union-find gedung bersinggungan dalam zona sama (sel 20 m + d2 tanpa sqrt -> 6x lebih cepat!) */
    const par = new Int32Array(B0.length); for (let i = 0; i < B0.length; i++) par[i] = i;
    const find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const G = new Map(), UGS = 20;
    for (let i = 0; i < B0.length; i++) {
      const b = B0[i]; b.zone = at(b.c[0], b.c[1]); b.rad = Math.sqrt(b.A) * 0.5;
      const k = Math.floor(b.c[0] / UGS) + ',' + Math.floor(b.c[1] / UGS);
      let arr = G.get(k); if (!arr) { arr = []; G.set(k, arr); } arr.push(i);
    }
    for (let i = 0; i < B0.length; i++) {
      const b = B0[i], x = b.c[0], z = b.c[1], bz = b.zone, br = b.rad;
      const gx = Math.floor(x / UGS), gz = Math.floor(z / UGS), span = br > 12 ? 2 : 1;
      for (let a = -span; a <= span; a++) for (let c2 = -span; c2 <= span; c2++) {
        const arr = G.get((gx + a) + ',' + (gz + c2)); if (!arr) continue;
        for (let m = 0; m < arr.length; m++) {
          const j = arr[m]; if (j <= i) continue;
          const o = B0[j]; if (o.zone !== bz) continue;
          const dx = o.c[0] - x, dz = o.c[1] - z, lim = br + o.rad + 4;
          if (dx * dx + dz * dz < lim * lim) par[find(i)] = find(j);
        }
      }
    }
    const PAL = {
      civic: ['#e4d9c3', '#e8dec8', '#dbcdb4', '#e2d5be'],
      villa: ['#e6dac4', '#e2cfb4', '#dfcbb0', '#d8dfc8', '#e5d4bc'],
      kampung: ['#dfd2b8', '#b8d6be', '#b6cde2', '#e4ca92', '#dfb4a6', '#d6cdb8', '#bfe0c6'],
      ruko: ['#dfd3be', '#dfc28e', '#b2ceba', '#a8bfd2', '#dfaeb0', '#d6c4a8'],
      inst: ['#dcd0b8', '#d4c5a8', '#bfd0dc', '#e0d3bc'],
      hub: ['#d6d0c4', '#c2ced8']
    };
    const grp = new Map(); B0.forEach((b, i) => { const g = find(i); if (!grp.has(g)) { const h = hj(b.c[0] * 0.013 + g, b.c[1] * 0.017), P = PAL[b.zone]; grp.set(g, { zone: b.zone, base: P ? P[Math.floor(h * P.length)] : null, pal: [0, 1, 2].map(k => Math.floor(hj(g * 1.7 + k, h * 9) * 9)), gf: 3.6 + hj(g, 2.2) * 0.6, cv: hj(g, 5.1), n: 0 }); } grp.get(g).n++; b.grp = grp.get(g); });
    let nz = {}; for (const b of B0) { const r = b.r; r.zone = b.zone; r.grp = b.grp; nz[b.zone] = (nz[b.zone] || 0) + 1;
      /* menara tinggi CBD/Thamrin tanpa tag material: ±55% curtain wall kaca arsitektural (bukan semua beton abu seragam) */
      if (!r.lm && !r.m && r.rf === 0 && r.h >= 42 && r.st !== 3 && r.st !== 4 && r.n !== 'Wisma Nusantara' && r.n !== 'Sarinah' && r.n !== 'Hotel Indonesia Kempinski' && (b.zone === 'cbd' || r.h >= 65) && hj(b.c[0] * 0.13 + 1.7, b.c[1] * 0.17) < 0.58) { r.st = 2; }
      if (!r.c && b.grp.base && !r.lm && r.st !== 2) { const c = new THREE.Color(b.grp.base), j = 0.95 + 0.1 * hj(b.c[0], b.c[1]); c.multiplyScalar(j); r.c = '#' + c.getHexString(); r.cZone = 1; } } /* warna kawasan: satu keluarga per deret, ±5 % nilai per gedung */
    window.__zone = { counts: nz, groups: grp.size }; return { at, lab, CS }; })();
  const RETAIL_CHAIN_RE = /alfamart|alfamidi|indomaret|starbucks|mcdonald|\bmcd\b|\bkfc\b|kopi kenangan|janji jiwa|fore coffee|kopi tuku|kopi nako|anomali|tanamera|bakoel|monsieur spoon|hokben|hoka hoka bento|burger king|gacoan|bakmi gm|sederhana|pagi sore|chatime|haus!|solaria|richeese|mixue|lawson|familymart|apotek|kimia farma|ahass|bengkel|holland bakery|warteg/i;
  const zoneTyp = (r, typ, A, district = '') => {
    if (!r.lm && (r.h || 7) <= 16.5 && A <= 2000 && (RETAIL_CHAIN_RE.test(r.n || '') || RETAIL_CHAIN_RE.test(r.brandHint || ''))) {
      r.rf = 0;
      if (r.st === 0 || r.st === 6) r.st = 3;
      return 'komersial';
    }
    if (r.t || r.lm) return typ; const z = r.zone; if (r.typHint && typ !== 'ruko') typ = r.typHint; /* koreksi tipologi inferensi sesuai kawasan */
    const isEliteDist = district === 'menteng_elite' || district === 'kebayoran_elite' || district === 'kebayoran_senopati' || district === 'patra_kuningan';
    const isKampDist = district === 'tanah_abang_kampung';
    if (isEliteDist && ((typ === 'kampung' && A > 58) || (typ === 'institusi' && r.h <= 12.5 && A < 1000))) return 'rumah';
    if (isKampDist && (typ === 'rumah' || typ === 'kampung') && A < 108 && r.h < 9.5) return 'kampung';
    if (!isEliteDist && z !== 'villa' && A < 72 && r.h < 9.5 && (typ === 'rumah' || typ === 'kampung')) return 'kampung';
    if (z === 'kampung' && typ === 'rumah' && A < 160 && r.h < 9.5) return 'kampung';
    if (z === 'villa' && ((typ === 'kampung' && A > 70) || (typ === 'institusi' && r.h <= 12.5 && A < 1000))) return 'rumah';
    if (z === 'cbd' && (typ === 'komersial' || typ === 'institusi') && r.h >= 24) return 'kantor'; if (z === 'civic' && (typ === 'komersial' || typ === 'kantor') && r.h < 22) return 'institusi'; return typ; };
  /* Palet plester PBR fotografis (L 54–70%, BUKAN #f3efe3 95% putih salju yang bikin ribuan rumah & apartemen gosong putih di matahari siang!) */
  const INDO_PLASTER = ['#decbb0', '#d8bc98', '#e2cfb4', '#d4ae90', '#cfa888', '#abcab4', '#a6bfd4'], MIN_PLASTER = ['#d6ccb8', '#c8c0b0', '#b4c4d0', '#d8c4aa'];
  /* ---------- PRA-PASS RESOLUSI OVERLAP / TEMBUS GEDUNG (OSM building-vs-building) ----------
     Menangani 3 bug posisi OSM yang bikin gedung saling tembus & z-fighting:
     1) Menara yang duduk di atas podium terpisah (Stature Residences/Apartments, Bank Indonesia, Sari Pacific, Aryaduta, Cakrawala):
        mh diangkat persis ke atap podium & _onPodium = true agar TIDAK membuat podium ganda di dalam podium OSM.
     2) Gedung generik yang menembus landmark kustom (mis. w1514023978 di dalam Sarinah w97550317) -> dilewati.
     3) Bangunan kecil yang terkubur penuh di dalam gedung lebih besar & lebih tinggi (AOSET, dll.) -> dilewati. */
  {
    const act = [], grid = new Map(), CS = 24;
    for (const r of REC.b) {
      if (r.hp || r.mon || r.lm?.kind === 'own' || !r._ring) continue;
      const rg = r._ring;
      if (rg.length < 3) continue;
      const [x0, z0, x1, z1] = r._bb;
      const item = { r, rg, c: r._c, A: r._A, bb: r._bb, custom: (r.n === 'Sarinah' || r.n === 'Hotel Indonesia Kempinski') };
      const idx = act.length; act.push(item);
      for (let gx = Math.floor(x0 / CS); gx <= Math.floor(x1 / CS); gx++)
        for (let gz = Math.floor(z0 / CS); gz <= Math.floor(z1 / CS); gz++) {
          const k = gx + ',' + gz; let arr = grid.get(k); if (!arr) { arr = []; grid.set(k, arr); } arr.push(idx);
        }
    }
    const seen = new Set(); let nPodLift = 0, nBuriedSkip = 0;
    for (const bucket of grid.values()) {
      const bl = bucket.length;
      for (let ii = 0; ii < bl; ii++) {
        const i = bucket[ii], a = act[i], abb = a.bb;
        if (a.r._skipOverlap) continue;
        for (let jj = ii + 1; jj < bl; jj++) {
          const j = bucket[jj], b = act[j], bbb = b.bb;
          /* Tolak AABB 4-float SEBELUM Set.has/add -> pangkas 3,5 juta alokasi Set jadi ~4rb! */
          if (abb[2] <= bbb[0] || bbb[2] <= abb[0] || abb[3] <= bbb[1] || bbb[3] <= abb[1]) continue;
          if (b.r._skipOverlap) continue;
          const pk = i < j ? i * 262144 + j : j * 262144 + i;
          if (seen.has(pk)) continue; seen.add(pk);
          const sm = a.A < b.A ? a : b, lg = a.A < b.A ? b : a;
          let inCnt = 0; for (const [px, pz] of sm.rg) if (inRing(px, pz, lg.rg)) inCnt++;
          const cenIn = inRing(sm.c[0], sm.c[1], lg.rg), ratio = inCnt / sm.rg.length;
          if (!cenIn && ratio < 0.45) {
            /* Partial-overlap same-height anti-Z-fight stagger (kills coplanar roof flicker on touching/overlapping OSM wings!) */
            if (inCnt >= 1 && Math.abs(sm.r.h - lg.r.h) < 0.38) sm.r.h += 0.44;
            continue;
          }
          if (lg.custom && (cenIn || ratio >= 0.45)) { sm.r._skipOverlap = true; nBuriedSkip++; continue; }
          if (sm.r.h > lg.r.h + 1.5 && sm.A < lg.A * 0.82 && (cenIn || ratio >= 0.5)) {
            const liftY = Math.max(sm.r.mh || 0, lg.r.h - 0.15);
            if (liftY < sm.r.h - 2.5) { sm.r.mh = liftY; sm.r._onPodium = true; nPodLift++; }
          } else if (sm.r.h <= lg.r.h + 0.5 && cenIn && ratio >= 0.5) {
            sm.r._skipOverlap = true; nBuriedSkip++;
          } else if (Math.abs(sm.r.h - lg.r.h) < 0.38) {
            sm.r.h += 0.44;
          }
        }
      }
    }
    window.__bldgOverlapFix = { podLift: nPodLift, buriedSkip: nBuriedSkip };
  }
  /* [ANTI-Z-STACKING BESPOKE VS PROSEDURAL]:
     119 gedung/menara yang punya arsitektur bespoke (addDet/getB) WAJIB diblok dari MODB agar balkon/spandrel/jendela prosedural tidak nembus & Z-fighting dengan fasad LMK!
     84 gedung di antaranya memakai jaket curtain-wall LMK penuh (scaleR 1.008) -> cangkang GB di-inset fisik 30 cm ke dalam agar nol Z-fighting bahkan di sudut cekung L/H! */
  const BESPOKE_DET_IDS = new Set([
    'w484269173','w501940769','w484269175','w484269174','w122152228','w501876728','w313773153','w501876618',
    'w496643326','w494110659','w496864437','w494063985','w497049980','w1239781909','w1239781894','w1239767491','w1239781904',
    'w501899081','w121986304','w121986330','w121986306','w121986299','w751814035','w28934614','w497064887','w493561770','w493578079',
    'w521136334','w521136335','w521136336','w521136337','w521136338','w521136339','w463398985','w463398986','w463398987','w463400995','w463400996','w463400997',
    'w368051202','w368051203','w368051204','w368051205','w368051206','w368051207','w368051210','w368051215',
    'w521157070','w521157071','w521157072','w521157073','w521157074','w785807799','w1098147938','w155112805','w28705625',
    'w521437828','w506372644','w506372662','w506372627','w506372656','w506372641','w156915162','w518301889',
    'w497108813','w497108756','w498173885','w121716547','w498182054','w521437829','w521437836','w497108693','w121716556','w121716541','w492512049','w521437857',
    'w762105880','w757042422','w762013752','w1319706058','w1319706064','w1319706062','w1317971455',
    'w518483249','w518483251','w518483252','w518483253','w518483254','w518483255','w518483257','w518483258','w518483259','w518483260','w518483261','w518483262','w519523107',
    'w122159980','w496038145','w496038045','w121716529','w494066797','w120911811','w121240655','w121243102','w1331293709','w121716578','w121716544','w122159970',
    'w122160058','w492512037','w492512057','w497105904','w497108859',
    'w851599145','w851599144','w851599140','w884084448','w884084449','w485997842','w1049210639','w1049210638','w481728114'
  ]);
  const BESPOKE_JACKET_IDS = new Set();
  /* Reusable zero-GC adapters bridging `tectonic-kernel.js` (`emitCappedHollowParapetToGB`, `emitClosedHipRoofToGB`)
     to real `GB` (`walls(ring, y0, y1, info, fl)`, `cap(rings, y, info, fl)`, `capDown(rings, y, info, fl)`, `tri`, `gb.meta`). */
  const _kV0 = new THREE.Vector3(), _kV1 = new THREE.Vector3(), _kV2 = new THREE.Vector3(), _kV3 = new THREE.Vector3();
  const _kParapetGb = {
    gb: null, yRoof: 0, wallCall: 0, skipDeckCap: true,
    walls(ring, y0, y1, seed, st, topH, fl, fid, hs, col, mh) {
      const g = this.gb;
      g.meta = [fid, hs, col, mh];
      const isInner = (this.wallCall++ & 1) === 1;
      g.walls(ring, y0, y1, isInner ? [seed, 3, 1, topH] : [seed, st, 0, topH], fl);
    },
    cap(ringsArg, y, seed, st, topH, fl, fid, hs, col, mh) {
      // Skip duplicate coplanar roof deck cap at `yRoof` when `gb.prism` already emitted it (prevents Z-fighting!)
      if (this.skipDeckCap && Math.abs(y - this.yRoof) < 1e-4) return;
      const g = this.gb;
      g.meta = [fid, hs, col, mh];
      g.cap(ringsArg, y, [seed, st, 1, topH], fl);
    },
  };
  const _kHipGb = {
    gb: null, yEave: 0, fasciaSt: 4, fasciaCol: -1,
    walls(ring, y0, y1, seed, st, topH, fl, fid, hs, col, mh) {
      const g = this.gb;
      g.meta = [fid, hs, this.fasciaCol, mh];
      g.walls(ring, y0, y1, [seed, this.fasciaSt, 0, y1], fl);
    },
    cap(ringsArg, y, seed, st, topH, fl, fid, hs, col, mh) {
      const g = this.gb;
      if (y < this.yEave - 1e-4) {
        // Underside eave soffit ring MUST face downward (-Y) via `capDown`!
        g.meta = [fid, hs, this.fasciaCol, mh];
        g.capDown(ringsArg, y, [seed, this.fasciaSt, 1, y], fl);
      } else {
        g.meta = [fid, hs, col, mh];
        g.cap(ringsArg, y, [seed, st, 2, topH], fl);
      }
    },
    insetRoof(outerR, innerR, y0, y1, seed, st, topH, fl, fid, hs, col, mh) {
      const g = this.gb;
      g.meta = [fid, hs, col, mh];
      const info = [seed, st, 2, topH];
      const n = Math.min(outerR.length, innerR.length);
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        _kV0.set(outerR[k][0], y0, outerR[k][1]);
        _kV1.set(outerR[k2][0], y0, outerR[k2][1]);
        _kV2.set(innerR[k2][0], y1, innerR[k2][1]);
        _kV3.set(innerR[k][0], y1, innerR[k][1]);
        g.tri([_kV0, _kV1, _kV2], info, fl);
        g.tri([_kV0, _kV2, _kV3], info, fl);
      }
    },
  };
  const emitKernelParapet = (gb, topRings, yRoof, parapetH, wallThick, seed, st, fl, fid, hs, col, mh) => {
    _kParapetGb.gb = gb;
    _kParapetGb.yRoof = yRoof;
    _kParapetGb.wallCall = 0;
    _kParapetGb.skipDeckCap = true;
    return emitCappedHollowParapetToGB(_kParapetGb, topRings, yRoof, parapetH, wallThick, seed, st, yRoof + parapetH, fl, fid, hs, col, mh);
  };
  const emitKernelHipRoof = (gb, roofRings, yEave, roofH, eaveOut, seed, rStyle, fl, fid, hs, mh, fasciaCol = -1) => {
    _kHipGb.gb = gb;
    _kHipGb.yEave = yEave;
    _kHipGb.fasciaSt = 4;
    _kHipGb.fasciaCol = fasciaCol;
    emitClosedHipRoofToGB(_kHipGb, roofRings, yEave, roofH, eaveOut, seed, rStyle, yEave + roofH, fl, fid, hs, -1, mh);
  };
  let _bi = 0, _bt0 = performance.now();
  for (const r of REC.b) {
    if ((++_bi & 1023) === 0 && performance.now() - _bt0 > 24) { loaderSet('Mengekstrusi bangunan OSM…', 0.40 + 0.04 * Math.min(1, _bi / Math.max(1, REC.b.length))); await tick0(); _bt0 = performance.now(); }
    if (r._skipOverlap) continue;
    const rings = r._rings ? r._rings.slice() : orient(r.r.map(pts2)), c = r._c || centroid(rings[0]), id = addFeat('b', r, c, r.h + 4), seed = idSeed(r.id);
    const origRing = rings[0];
    OCC.push(rings[0]); BID.set(r.id, id); if (r.lm || r.hNote) FT[id].hSrc = r.lm ? r.lm.note : r.hNote;
    if (r.mon) { ctx.state.MONAS = { r, rings, c, id }; FT[id].top = 140; continue; }
    if (r.dome && r.hp) {
      if (Array.isArray(r.dome)) { const [dx, dz, dr, big] = r.dome; (big ? domesBig : domes).push([dx * Qd, r.h, dz * Qd, dr, id]); if (big) { ctx.state.ISTIQLAL = { r, id, c: [dx * Qd, dz * Qd], h: r.h, dr }; FT[id].top = r.h + dr + 8; } }
      else { domes.push([c[0], r.h, c[1], Math.min(7.5, Math.max(2.4, Math.sqrt(Math.max(16, A)) * 0.24)), id]); }
    }
    if (r.hp) continue; // bangunan dengan building:part digambar dari part-nya
    if (r.lm?.kind === 'own') continue; // landmark dengan aset sendiri (LANDMARK v2)
    if (r.t === 'train_station' && /^Stasiun (Gambir|Gondangdia)$/.test(r.n || '')) { const S = { r, rings, c, id }; ctx.state.ELEVST.push(S); if (/Gambir/.test(r.n)) ctx.state.GAMBIR = S; FT[id].top = 22; continue; } /* Gondangdia ikut: dulu balok 10,5 m yang ditembus viaduk 9 m, KRL berhenti setengah terbenam di atapnya */ /* stasiun layang: dibangun sebagai aset sendiri (concourse + peron + kanopi), bukan balok yang ditembus viaduk 9 m */
    if (r.t === 'transportation' && /halte|damri|shelter|balai kota|pecenongan|pasar baru|taman anggrek|podomoro/i.test(r.n || '')) { HALTE_OSM.push({ r, rings, c }); continue; } /* seluruh 30 halte TJ di OSM dialihkan ke transjakarta-haltes.js (tidak lagi jadi gedung generik) */
    const k = chunkKey(...c); if (!Bk.has(k)) Bk.set(k, new GB()); const gb = Bk.get(k);
    const mh = r.mh || 0;
    const yBase = mh === 0 ? PLINTH_EMBED_Y : mh; // embed ground shells -0.15 m to eliminate floating seams while keeping skybridges/overhangs at mh
    /* tipologi (8 472 dari 9 184 gedung tanpa tag tipe di OSM → inferensi). r.st = 7 tetap memberi shader etalase ruko */
    const A = r._A ?? Math.abs(areaR(rings[0])), t0 = r.t || '';
    /* ANTI-Z-FIGHTING DINDING BERDEMPETAN & JAKET BESPOKE:
       - 84 gedung berjaket LMK penuh: inset cangkang GB 0.30 m ke dalam (fallback scale 0.96) -> celah fisik 35..55 cm di balik kaca LMK (0% Z-fighting di sudut cekung!)
       - 23.000+ gedung prosedural OSM: micro-inset 0.055 m (nat 11 cm antar ruko/blok dempet) + jitter tinggi atap deterministik 0..4.5 cm! */
    const isJacket = BESPOKE_JACKET_IDS.has(r.id);
    if (isJacket && rings.length === 1) {
      rings[0] = insetRing(rings[0], 0.45) || insetRing(rings[0], 0.30) || ARCH.inset(rings[0], c, A, 0.30) || rings[0].map(([x, z]) => [c[0] + (x - c[0]) * 0.96, c[1] + (z - c[1]) * 0.96]);
    } else if (!r.lm) {
      if (A > 6) {
        const dIn = A > 18 ? 0.055 : 0.042;
        if (rings.length === 1 && rings[0].length === 4 && A < 180) {
          const kSc = Math.max(0.92, 1 - (dIn * 2) / Math.sqrt(A));
          const rg0 = rings[0], cx0 = c[0], cz0 = c[1];
          rings[0] = [
            [cx0 + (rg0[0][0] - cx0) * kSc, cz0 + (rg0[0][1] - cz0) * kSc],
            [cx0 + (rg0[1][0] - cx0) * kSc, cz0 + (rg0[1][1] - cz0) * kSc],
            [cx0 + (rg0[2][0] - cx0) * kSc, cz0 + (rg0[2][1] - cz0) * kSc],
            [cx0 + (rg0[3][0] - cx0) * kSc, cz0 + (rg0[3][1] - cz0) * kSc],
          ];
        } else {
          const shR = insetRing(rings[0], dIn) || ARCH.inset(rings[0], c, A, dIn);
          if (shR) rings[0] = shR;
        }
      }
      if (Number.isFinite(r.h) && r.h > 2.0) r.h += ((seed * 13.7) % 1) * 0.06;
    }
    /* r.st = 7 (ruko) sudah diputuskan di prapass zona: deret bersentuhan / muka jalan utama, bukan sekadar 6–18 m */
    r.district = 'general_urban';
    const typ = zoneTyp(r, ARCH.classify(r, A, seed), A, r.district), hs = (seed * 3.71) % 1, single = rings.length === 1, fac = []; let top = rings[0];
    r.resTier = (r.zone === 'villa' || A >= 195) ? 'elite_villa' : (typ === 'kampung' ? 'kampung_gang' : 'middle_class');
    /* Upgrade otomatis gedung tinggi modern Jakarta (sebelumnya cuma 17 menara yang punya curtain wall kaca st=2, sisanya 1.343 gedung semua beton krem polos st=0!):
       menara CBD & apartemen tinggi ≥40 m mendapat variasi kaca curtain wall biru/teal/perunggu (st=2), fasad modern ber-rib (st=3), & batu arsitektural gelap/hangat! */
    if (!r.lm && (r.st === 0 || r.st === 1) && (r.h >= 42 || (r.zone === 'cbd' && r.h >= 26))) {
      const glassTower = /Indonesia-1|Luminary|Sky57|City57|UOB Plaza|City Tower|Thamrin|Menara|Tower|Plaza|MNC|Mandiri|BTN|Danareksa|Merdeka/i.test(r.n || '');
      if (glassTower || hs < 0.56) r.st = 2;
      else if (hs < 0.78) r.st = 3;
    }
    /* 11 ARKETIPE RUMAH INDONESIA 2025-2026 + 3 STRATA SOSIO-SPASIAL JAKARTA (elite_villa vs middle_class vs kampung_gang):
       warna plester/bata/beton/siding & bentuk/material atap terkunci utuh per arketipe dan distrik! */
    if (typ === 'rumah' && !r.lm) {
      const isV = r.resTier === 'elite_villa' || r.zone === 'villa' || A >= 195;
      const isMentengCol = r.district === 'menteng_elite' || r.district === 'cikini_sabang';
      const h1a = Math.sin((seed * 13.7 + c[0] * 0.071 + 46.2) * 127.1) * 43758.5453, fh = h1a - Math.floor(h1a);
      const h2a = Math.sin((seed * 29.3 + c[1] * 0.083 + 11.9) * 311.7) * 43758.5453, fh2 = h2a - Math.floor(h2a);
      r.indoArch = isV
        ? (isMentengCol
            ? (fh < 0.34 ? 'neoklasik' : fh < 0.58 ? 'kontemp' : fh < 0.74 ? 'tropis_mod' : fh < 0.86 ? 'biofilik' : 'american')
            : (fh < 0.30 ? 'kontemp' : fh < 0.50 ? 'neoklasik' : fh < 0.66 ? 'biofilik' : fh < 0.80 ? 'tropis_mod' : fh < 0.91 ? 'american' : 'warm_min'))
        : (r.h >= 5.2 && A >= 62)
          ? (fh < 0.16 ? 'tropis_mod' : fh < 0.30 ? 'japandi' : fh < 0.42 ? 'warm_min' : fh < 0.53 ? 'trop_ind' : fh < 0.63 ? 'industrial' : fh < 0.73 ? 'scandi' : fh < 0.81 ? 'biofilik' : fh < 0.88 ? 'american' : fh < 0.94 ? 'tropis' : 'kontemp')
          : (fh < 0.28 ? 'tropis' : fh < 0.44 ? 'tropis_mod' : fh < 0.58 ? 'japandi' : fh < 0.70 ? 'scandi' : fh < 0.81 ? 'trop_ind' : fh < 0.91 ? 'warm_min' : 'biofilik');
      const a0 = r.indoArch;
      if (!r.t && (r.st === 0 || r.st === 6)) {
        r.st = a0 === 'industrial' ? (fh2 < 0.55 ? 6.08 : 6.16)
             : a0 === 'trop_ind'   ? (fh2 < 0.45 ? 6.16 : fh2 < 0.72 ? 6.08 : 6.0)
             : a0 === 'american'   ? 6.24
             : a0 === 'scandi'     ? (fh2 < 0.55 ? 6.24 : 6.0)
             : a0 === 'kontemp'    ? (fh2 < 0.25 ? 6.16 : 6.0)
             : 6.0;
      }
      if (!r.c || r.cZone) {
        const ARCH_PAL = {
          tropis_mod: ['#e3ded5', '#d8d3c9', '#cbc5b9', '#dfd9ce'],
          japandi:    ['#e2d9c9', '#d9cebc', '#e5dfd2', '#cfc4b2'],
          warm_min:   ['#dacbb6', '#d0bfa8', '#e1d6c5', '#c8b69e'],
          industrial: ['#8f8d88', '#74767a', '#a67b63', '#686b70'],
          american:   ['#e6e3dd', '#d4d9dc', '#cfd7cf', '#ddd8ce'],
          scandi:     ['#e7e6e2', '#dcded9', '#d3d8dc', '#e3e0d8'],
          kontemp:    ['#e6dfd3', '#dcd4c6', '#cfc9be', '#d6d1c8'],
          biofilik:   ['#dad4c5', '#ccd2c4', '#d5c9b6', '#c5cec0'],
          neoklasik:  ['#e6decb', '#dfd4bc', '#d5ddd0', '#e4d8c2'],
          trop_ind:   ['#c8c4bc', '#b6b3ac', '#d5cdc2', '#beb7ac'],
          tropis:     INDO_PLASTER,
        };
        const pal = ARCH_PAL[a0] || INDO_PLASTER;
        const cPl = new THREE.Color(pal[Math.floor(fh2 * pal.length)]);
        cPl.multiplyScalar(0.95 + 0.09 * hj(c[0], c[1]));
        r.c = '#' + cPl.getHexString();
      }
    }
    if (typ === 'kampung' && !r.lm) {
      r.slum = (A < 64 || r.zone === 'kampung' || r.district === 'tanah_abang_kampung') ? 1 : 0;
      if (!r.t && (r.st === 0 || r.st === 6)) r.st = r.slum ? 6.4 : 6.3;
    }
    if (typ === 'apartemen' && !r.lm) {
      const ha0 = Math.sin((seed * 19.1 + c[0] * 0.053 + 7.4) * 127.1) * 43758.5453, ah = ha0 - Math.floor(ha0);
      const ha1 = Math.sin((seed * 41.3 + c[1] * 0.061 + 3.1) * 311.7) * 43758.5453, ah2 = ha1 - Math.floor(ha1);
      r.aptArch = r.h >= 44
        ? (ah < 0.32 ? 'lux_glass' : ah < 0.58 ? 'trop_bio' : ah < 0.78 ? 'monochrome' : 'medit')
        : r.h >= 22
          ? (ah < 0.26 ? 'trop_bio' : ah < 0.50 ? 'monochrome' : ah < 0.72 ? 'medit' : ah < 0.88 ? 'urban_mid' : 'lux_glass')
          : (ah < 0.36 ? 'urban_mid' : ah < 0.64 ? 'monochrome' : ah < 0.84 ? 'trop_bio' : 'medit');
      if (!r.c || r.cZone) {
        const APT_PAL = {
          lux_glass:  ['#d8dfe6', '#e4dfd4', '#c9d2dc'],
          trop_bio:   ['#e3ddd2', '#d9d2c4', '#dfd8cb'],
          monochrome: ['#d6dade', '#c8cdd3', '#dfe2e5'],
          medit:      ['#e3d2b5', '#dcc4a0', '#d8b992', '#e0ccac'],
          urban_mid:  ['#dedad0', '#d5d8d3', '#d7d0c4', '#cfd7dc'],
        };
        const ap = APT_PAL[r.aptArch];
        const cAp = new THREE.Color(ap[Math.floor(ah2 * ap.length)]);
        cAp.multiplyScalar(0.96 + 0.08 * hj(c[0], c[1]));
        r.c = '#' + cAp.getHexString();
      }
      if (!r.m && r.rf === 0) {
        if (r.aptArch === 'lux_glass') r.st = ah2 < 0.65 ? 2 : 3;
        else if (r.aptArch === 'trop_bio') r.st = 3;
        else if (r.aptArch === 'monochrome') r.st = ah2 < 0.52 ? 3 : 0;
        else if (r.aptArch === 'medit' || r.aptArch === 'urban_mid') r.st = 0;
      }
    }
    gb.meta = [id, r.rf === 2 ? 2 : r.hs, parseHex(r.c), mh];
    if (r.rf === 2) {
      if (LENGGANG_IDS.has(r.id)) {
        FT[id].n = r.n || 'Lenggang Jakarta Monas (IRTI)';
        FT[id].hSrc = 'Redesain paviliun kuliner & cenderamata Lenggang Jakarta (rangka baja truss + atap monitor clerestory + kios modular)';
        FT[id].top = 9;
        r.typ = 'lenggang';
        LENGGANG.push({ r, rings, c, id, seed, A });
        continue;
      }
      FT[id].hSrc = 'asumsi kanopi 3,6–4,2 m (beratap seng/baja + tiang)';
      /* kanopi terbuka: dinding lis baja, atap seng gelombang/panel (bukan dak beton polos melayang), dan plafon bawah tertutup */
      rings.forEach(rg => gb.walls(rg, mh, r.h, [seed, 3, 0, r.h], 3));
      gb.cap(rings, r.h, [seed, 6.6, 2, r.h], 3);
      gb.capDown(rings, mh, [seed, 3, 1, mh], 3);
      r.typ = 'kanopi';
      MODB.push({ r, ring: rings[0], c, seed, mh, fac: [[rings[0], mh, r.h]], top: rings[0], typ: 'kanopi', A, major: false });
      continue;
    }
    const gist = /^Grand Indonesia Shopping Town$/.test(r.n || '') && single;
    const isArticulatedMidRise = !gist && !r._onPodium && !r.lm && !isJacket && r.rf === 0 && single
      && r.h >= 16 && r.h < 40 && A > 140
      && (typ === 'komersial' || typ === 'kantor' || typ === 'apartemen' || typ === 'hotel' || typ === 'institusi');
    if (!gist && !r._onPodium && r.n !== 'Hotel Indonesia Kempinski' && r.rf === 0 && (r.h >= 40 || (r.zone === 'cbd' && r.h >= 24 && A > 300)) && A > 250 && single && r.n !== 'Wisma Nusantara' && r.n !== 'Sarinah') { /* CBD: gedung menengah ≥ 24 m juga podium + badan menara mundur */ /* menara: podium penuh footprint → badan menara diinset → mahkota diinset lagi */
      const fl = r.fl, pod = mh + Math.min(r.h * 0.25, Math.max(3, Math.round(14 / fl)) * fl), d1 = 2.2 + hs * 2.6, t1 = safeInset(rings[0], d1) || ARCH.inset(rings[0], c, A, d1), nC = r.h > 120 ? 3 : 2, yc = r.h - nC * fl;
      const t2 = t1 && hs > 0.25 ? (safeInset(rings[0], d1 + 1.6 + hs * 1.5) || ARCH.inset(rings[0], c, A, d1 + 1.6 + hs * 1.5)) : null;
      if (t1 && pod < yc - 6) {
        /* podium gedung tinggi Jakarta: ±50% memakai podium parkir berlouver gelap (st = 5) di atas lantai lobi dasar */
        const parkPod = r.h >= 48 && pod > mh + 9 && hs > 0.45;
        if (parkPod) {
          const lobH = mh + 4.8;
          gb.prism([rings[0]], yBase, lobH, r.st, seed, 4.8); fac.push([rings[0], mh, lobH]);
          gb.prism([rings[0]], lobH, pod, 5, seed, 3.1); fac.push([rings[0], lobH, pod]);
        } else {
          gb.prism([rings[0]], yBase, pod, r.st, seed, fl); fac.push([rings[0], mh, pod]);
        }
        gb.prism([t1], pod, t2 ? yc : r.h, r.st, seed, fl); fac.push([t1, pod, t2 ? yc : r.h]); top = t1;
        if (t2) { gb.prism([t2], yc, r.h, r.st, seed, fl); fac.push([t2, yc, r.h]); top = t2; } }
      else { gb.prism(rings, yBase, r.h, r.st, seed, fl); fac.push([rings[0], mh, r.h]); } }
    else if (gist) { /* GIST (RTKL 2007): mal 8 lapis ritel penuh tapak + lantai parkir di atasnya mundur (setiapgedung.id: 5 lantai teratas parkir), atap kolam renang */
      const y1 = mh + Math.round(r.h * 0.62 / 4.5) * 4.5, t1 = safeInset(rings[0], 3.5) || ARCH.inset(rings[0], c, A, 3.5); r.st = 3;
      gb.prism([rings[0]], yBase, y1, r.st, seed, 4.5); fac.push([rings[0], mh, y1]); if (t1) { gb.prism([t1], y1, r.h, 5, seed, 3.2); fac.push([t1, y1, r.h]); top = t1; } else { gb.prism([rings[0]], y1, r.h, 5, seed, 3.2); fac.push([rings[0], y1, r.h]); } }
    else if (r.n === 'Hotel Indonesia Kempinski' && single) { /* Hotel Indonesia (Abel Sorensen 1962): denah T — Ramayana Wing lempeng timur–barat 14 lantai 52 m (kamar menghadap utara/selatan),
         Ganesha Wing utara–selatan 8 lantai (Wikipedia, setiapgedung.id), lobi/podium 2 lantai mengisi sisa tapak OSM. Batas sayap diukur dari tapak OSM w120691276 */
      const R4 = (a, b, cc, d) => { const q = [[c[0] + a, c[1] + cc], [c[0] + b, c[1] + cc], [c[0] + b, c[1] + d], [c[0] + a, c[1] + d]]; return areaR(q) < 0 ? q.reverse() : q; };
      const ram = R4(-50, 66, 30, 46), gan = R4(-24, 0, -60, 24), pod = mh + 9;
      gb.prism([rings[0]], yBase, pod, r.st, seed, 4.5); fac.push([rings[0], mh, pod]); gb.prism([ram], pod, 52, r.st, seed, 3.3); fac.push([ram, pod, 52]); gb.prism([gan], pod, 30, r.st, seed, 3.3); fac.push([gan, pod, 30]); top = ram; ctx.state.HOTELI = { c, id };
      r.h = 52; FT[id].hSrc = 'Ramayana 14 lantai 52 m, Ganesha 8 lantai (Wikipedia/setiapgedung.id); lobi 2 lantai: asumsi.'; }
    else if (r.n === 'Sarinah' && single) { /* podium 4 lantai penuh tapak + menara lempeng 15 lantai ±1 800 m²/lantai (Kompas) di sisi Jl. Thamrin (timur) */
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of rings[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const pod = mh + 18, T = [[x1 - 24, z0 + 8], [x1 - 2, z0 + 8], [x1 - 2, z1 - 8], [x1 - 24, z1 - 8]]; if (areaR(T) < 0) T.reverse();
      gb.prism([rings[0]], yBase, pod, r.st, seed, 4.5); fac.push([rings[0], mh, pod]); gb.prism([T], pod, r.h, r.st, seed, r.fl); fac.push([T, pod, r.h]); top = T;
      ctx.state.SARINAH = { x0, x1, z0, z1, T, pod, h: r.h, id }; }
    else if (r.n === 'Wisma Nusantara' && single) { /* tiga kotak disatukan; dua kotak samping dipangkas di lantai 23 (setiapgedung.id: lantai 23–30 hanya kotak tengah) */
      const o = ARCH.obb(rings[0]), Lw = o.u1 - o.u0, Ww = o.v1 - o.v0, along = Lw >= Ww, yc = mh + 22 * (r.h / 30), rect = (u0, u1, v0, v1) => { const q = [o.P(u0, v0), o.P(u1, v0), o.P(u1, v1), o.P(u0, v1)]; return areaR(q) < 0 ? q.reverse() : q; };
      const mid = along ? rect(o.u0 + Lw / 3, o.u1 - Lw / 3, o.v0, o.v1) : rect(o.u0, o.u1, o.v0 + Ww / 3, o.v1 - Ww / 3);
      gb.prism([rings[0]], yBase, yc, r.st, seed, r.fl); fac.push([rings[0], mh, yc]); gb.prism([mid], yc, r.h, r.st, seed, r.fl); fac.push([mid, yc, r.h]); top = mid; }
    else if (isArticulatedMidRise) { /* mid-rise articulated massing (16 <= h < 40, A > 140): podium + setback shaft / stepped penthouse crown via concave-safe `safeInset` */
      const fl = r.fl;
      const wantPodium = r.h >= 22 && A > 200 && (typ === 'kantor' || typ === 'komersial' || typ === 'hotel' || (typ === 'apartemen' && hs > 0.52) || hs > 0.58);
      if (wantPodium) {
        const pod = mh + Math.min(r.h * 0.34, Math.max(2, Math.round(8.5 / fl)) * fl);
        const t1 = safeInset(rings[0], 1.25 + hs * 1.35);
        const yc = r.h - fl * (r.h >= 32 ? 2 : 1);
        const t2 = (t1 && r.h >= 28 && hs > 0.52 && yc > pod + fl * 1.5) ? safeInset(t1, 1.30 + hs * 0.95) : null;
        if (t1 && pod < r.h - fl * 1.5) {
          gb.prism([rings[0]], yBase, pod, r.st, seed, fl); fac.push([rings[0], mh, pod]);
          gb.prism([t1], pod, t2 ? yc : r.h, r.st, seed, fl); fac.push([t1, pod, t2 ? yc : r.h]); top = t1;
          if (t2) { gb.prism([t2], yc, r.h, r.st, seed, fl); fac.push([t2, yc, r.h]); top = t2; }
        } else {
          gb.prism(rings, yBase, r.h, r.st, seed, fl); fac.push([rings[0], mh, r.h]);
        }
      } else {
        const stepFloors = r.h >= 25 && hs > 0.55 ? 2 : 1;
        const y1 = r.h - fl * stepFloors;
        const t1 = safeInset(rings[0], 1.35 + hs * 1.45);
        if (t1 && y1 > mh + fl * 2.0) {
          gb.prism([rings[0]], yBase, y1, r.st, seed, fl); fac.push([rings[0], mh, y1]);
          gb.prism([t1], y1, r.h, r.st, seed, fl); fac.push([t1, y1, r.h]); top = t1;
        } else {
          gb.prism(rings, yBase, r.h, r.st, seed, fl); fac.push([rings[0], mh, r.h]);
        }
      }
      if (typ === 'apartemen' && r.aptArch === 'medit' && top !== rings[0]) {
        const oM = ARCH.obb(top), swM = Math.min(oM.u1 - oM.u0, oM.v1 - oM.v0);
        if (swM > 4.5) {
          emitKernelHipRoof(gb, [top], r.h, Math.min(4.8, 0.28 * swM), 0.55, seed, hs < 0.62 ? 6.0 : 6.26, r.fl, id, r.hs, mh, -1);
          gb.meta = [id, r.hs, parseHex(r.c), mh];
          r.hasMeditCrown = 1;
        }
      }
    }
    else if (typ === 'apartemen' && r.rf === 0 && r.h >= 18 && single && A > 200) { /* apartemen: lantai teratas mundur -> teras atap (+ mahkota paviliun genteng khusus gaya Mediterania/Podomoro!) */
      const t1 = safeInset(rings[0], 2.2 + hs * 1.5) || ARCH.inset(rings[0], c, A, 2.2 + hs * 1.5), y1 = r.h - r.fl;
      if (t1) {
        gb.prism([rings[0]], yBase, y1, r.st, seed, r.fl); fac.push([rings[0], mh, y1]);
        gb.prism([t1], y1, r.h, r.st, seed, r.fl); fac.push([t1, y1, r.h]); top = t1;
        if (r.aptArch === 'medit') {
          const oM = ARCH.obb(t1), swM = Math.min(oM.u1 - oM.u0, oM.v1 - oM.v0);
          if (swM > 4.5) {
            emitKernelHipRoof(gb, [t1], r.h, Math.min(4.8, 0.28 * swM), 0.55, seed, hs < 0.62 ? 6.0 : 6.26, r.fl, id, r.hs, mh, -1);
            gb.meta = [id, r.hs, parseHex(r.c), mh];
            r.hasMeditCrown = 1;
          }
        }
      }
      else { gb.prism(rings, yBase, r.h, r.st, seed, r.fl); fac.push([rings[0], mh, r.h]); } }
    else { gb.prism(rings, yBase, r.h, r.st, seed, r.fl); fac.push([rings[0], mh, r.h]); }
    const civRoof = r.rf === 0 && r.zone === 'civic' && typ === 'institusi' && r.h <= 22 && A > 150 && single && !r.lm; /* kolonial/pemerintahan: atap perisai genteng, bukan dak beton */
    const aR = r.indoArch || 'tropis';
    const flatMod = (aR === 'kontemp' && hs < 0.72) || (aR === 'warm_min' && hs < 0.55) || (aR === 'industrial' && hs < 0.48) || (aR === 'biofilik' && hs < 0.48) || (aR === 'trop_ind' && hs < 0.36) || (aR === 'tropis_mod' && hs < 0.24);
    const wantIndoPitch = r.rf === 0 && ((typ === 'rumah' && !flatMod && r.h <= 12.5) || (typ === 'kampung' && r.h <= 9.2));
    let machRing = null, machH = 0;
    if (r.rf === 0 && r.h > 4.5 && !wantIndoPitch && !civRoof && !r.hasMeditCrown) { // watertight capped hollow parapet (termasuk lubang courtyard!)
      const topRings = top === rings[0] ? rings : [top];
      const topHoles = top === rings[0] && rings.length > 1 ? rings.slice(1) : null;
      const At = Math.abs(areaR(top));
      emitKernelParapet(gb, topRings, r.h, 0.9, 0.36, seed, r.st, r.fl, id, r.hs, parseHex(r.c), mh);
      if (r.h > 35 && At > 300) { // ruang mesin mekanikal sejajar dinding dominan & ketat di dalam atap (nol overhang/courtyard!)
        const sb = safeRoofBox(top, { maxW: 16.0, maxD: 11.0, minW: 4.0, minD: 3.0, margin: 1.8, holes: topHoles });
        if (sb) {
          const hw = sb.pw * 0.5, hd = sb.pd * 0.5;
          const pr = [
            sb.fr.P(sb.cu - hw, sb.cv - hd),
            sb.fr.P(sb.cu + hw, sb.cv - hd),
            sb.fr.P(sb.cu + hw, sb.cv + hd),
            sb.fr.P(sb.cu - hw, sb.cv + hd),
          ];
          if (areaR(pr) < 0) pr.reverse();
          machH = 3.2 + (seed % 1.8); machRing = pr;
          gb.meta = [id, r.hs, parseHex(r.c), mh];
          gb.prism([pr], r.h, r.h + machH, 4, seed + 3, 3.2);
        }
      }
    }
    if (civRoof) {
      emitKernelHipRoof(gb, rings, r.h, Math.min(5.5, Math.sqrt(A) * 0.13), 0.7, seed, 6, r.fl, id, r.hs, mh, -1);
      r.civRoof = 1; r.hasPitch = 1;
    }
    if (r.rf === 1 || wantIndoPitch) {
      r.hasPitch = 1;
      gb.meta = [id, r.hs, -1, mh]; const o = ARCH.obb(rings[0]), L = o.u1 - o.u0, W = o.v1 - o.v0, rect = A / Math.max(1, L * W), sw = Math.min(L, W);
      const kp = typ === 'kampung', villa = !kp && (r.zone === 'villa' || aR === 'neoklasik' || aR === 'kontemp');
      const rStyle = kp ? (r.slum ? 6.4 : 6.3)
        : aR === 'tropis_mod' ? (hs < 0.58 ? 6.10 : hs < 0.85 ? 6.26 : 6.00)
        : aR === 'japandi'    ? (hs < 0.72 ? 6.18 : 6.10)
        : aR === 'warm_min'   ? (hs < 0.74 ? 6.26 : 6.10)
        : aR === 'industrial' ? 6.52
        : aR === 'american'   ? (hs < 0.78 ? 6.10 : 6.18)
        : aR === 'scandi'     ? (hs < 0.58 ? 6.18 : 6.10)
        : aR === 'kontemp'    ? 6.10
        : aR === 'biofilik'   ? (hs < 0.48 ? 6.26 : hs < 0.80 ? 6.80 : 6.00)
        : aR === 'neoklasik'  ? (hs < 0.45 ? 6.10 : 6.00)
        : aR === 'trop_ind'   ? (hs < 0.65 ? 6.52 : 6.80)
        : (hs < 0.76 ? 6.00 : hs < 0.90 ? 6.80 : 6.26);
      if (rect > 0.78 && single && sw > 2.5) { /* bentuk & kemiringan atap diselaraskan ke 11 arketipe rumah Indonesia! */
        const ov = kp ? 0.35
          : aR === 'scandi' ? 0.35 : (aR === 'industrial' || aR === 'trop_ind') ? 0.45
          : aR === 'american' ? 0.55 : aR === 'japandi' ? 0.62
          : (villa || aR === 'tropis_mod') ? 0.92 : 0.72;
        const rise = kp ? Math.min(1.45, 0.21 * sw)
          : aR === 'scandi' ? Math.min(4.4, 0.42 * sw)
          : aR === 'american' ? Math.min(4.3, 0.39 * sw)
          : (aR === 'neoklasik' || villa) ? Math.min(4.6, 0.38 * sw)
          : (aR === 'industrial' || aR === 'trop_ind') ? Math.min(2.8, 0.24 * sw)
          : aR === 'japandi' ? Math.min(3.2, 0.28 * sw)
          : Math.min(3.6, 0.31 * sw);
        const isGable = !kp && (
          aR === 'scandi' ? true
          : (aR === 'industrial' || aR === 'trop_ind') ? hs < 0.78
          : aR === 'american' ? hs < 0.72
          : aR === 'japandi' ? hs < 0.58
          : aR === 'neoklasik' ? false
          : hs < 0.36
        );
        if (isGable) {
          gb.hipRoof(o, o.u0 - ov, o.u1 + ov, o.v0 - ov, o.v1 + ov, r.h, r.h + rise, seed, rStyle, r.fl, true, r.st);
        } else {
          emitKernelHipRoof(gb, [rings[0]], r.h, rise, ov, seed, rStyle, r.fl, id, r.hs, mh, -1);
        }
        if (kp && A > 22 && hs > 0.42 && r.h <= 5.5) { const cut = L >= W ? [o.u0, o.u0 + L * (0.44 + hs * 0.22), o.v0, o.v1] : [o.u0, o.u1, o.v0, o.v0 + W * (0.44 + hs * 0.22)];
          const sub = [o.P(cut[0], cut[2]), o.P(cut[1], cut[2]), o.P(cut[1], cut[3]), o.P(cut[0], cut[3])];
          if (areaR(sub) < 0) sub.reverse(); gb.meta = [id, r.hs, parseHex(r.c), mh]; gb.prism([sub], r.h - 0.2, r.h + 2.75, 6.4, seed + 1, 2.75); fac.push([sub, r.h - 0.2, r.h + 2.75]);
          emitKernelHipRoof(gb, [sub], r.h + 2.75, 0.95, 0.28, seed + 1, 6.4, 2.75, id, r.hs, mh, -1); top = sub; } }
      else {
        emitKernelHipRoof(gb, rings, r.h, kp ? 1.2 : villa ? 3.2 : 2.5, kp ? 0.35 : villa ? 0.9 : 0.65, seed, rStyle, r.fl, id, r.hs, mh, -1);
      }
    }
    r.typ = typ;
    if (!r.lm && !BESPOKE_DET_IDS.has(r.id)) {
      MODB.push({ r, ring: rings[0], holes: rings.slice(1), machRing, machH, c, seed, mh, fac, top, typ, A, major: r.h >= 40 || (r.n && A > 1500) });
    } else if (!/Monas|Monumen Nasional/i.test(r.n || '')) {
      WORLD_B_EXTRA_BLDG.push({ r, ring: rings[0], holes: rings.slice(1), machRing, machH, c, seed, mh, fac, top, typ, A, major: r.h >= 40 });
    }
    r.topRing = isJacket ? (top === rings[0] ? origRing : (() => { const tc = centroid(top); return top.map(([x, z]) => [tc[0] + (x - tc[0]) * 1.028, tc[1] + (z - tc[1]) * 1.028]); })()) : top;
    if (r.dome) {
      if (Array.isArray(r.dome)) { const [dx, dz, dr, big] = r.dome; (big ? domesBig : domes).push([dx * Qd, r.h, dz * Qd, dr, id]); if (big) { ctx.state.ISTIQLAL = { r, id, c: [dx * Qd, dz * Qd], h: r.h, dr }; FT[id].top = r.h + dr + 8; } }
      else { domes.push([c[0], r.h, c[1], Math.min(7.5, Math.max(2.4, Math.sqrt(Math.max(16, A)) * 0.24)), id]); }
    }
  }
  { const bm = buildingMat(); if (ctx.state.ISTIQLAL) U.uIsqC.value.set(ctx.state.ISTIQLAL.c[0], ctx.state.ISTIQLAL.c[1]);
    // Camera-first upload: attach chunks near initial Monas viewport immediately, stream distant chunks at <= 2ms/frame via TileStreamManager!
    const initCenter = ctx.toXZ ? ctx.toXZ(...ctx.CFG.start) : [0, -900];
    const cx0 = initCenter[0], cz0 = initCenter[1];
    // Match exact `chunkKey` grid (`CH = 420`, shifted by `SX0, SZ0` in `src/world/ground.js`) for accurate camera-first prioritization!
    const CH = 420;
    const attachChunk = (gb) => {
      const g = gb.build();
      attachCpuDropOnUpload(g, true);
      const m = new THREE.Mesh(g, bm);
      m.castShadow = m.receiveShadow = true;
      m.updateMatrixWorld(true);
      m.matrixAutoUpdate = false;
      scene.add(m); PICK.push(m); REAL_BLDG.push(m);
      ctx.state._staticVisDirty = true;
      ctx.state._rescanShadows = true;
    };
    for (const [ck, gb] of Bk) {
      const [ix, iz] = ck.split(',').map(Number);
      const tx = SX0 + (ix + 0.5) * CH, tz = SZ0 + (iz + 0.5) * CH;
      if (!ctx.tileStream || Math.hypot(tx - cx0, tz - cz0) <= 1800) {
        attachChunk(gb);
      } else {
        ctx.tileStream.enqueueTask(`bldg:${ck}`, tx, tz, CH * 0.72, () => attachChunk(gb));
      }
    }
    Bk.clear();
  }
  const mkDomes = (arr, mat) => { if (!arr.length) return; const gs = arr.map(([x, y, z, rad, id]) => { const g = new THREE.SphereGeometry(rad, rad > 15 ? 48 : 16, rad > 15 ? 20 : 8, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, rad > 15 ? 0.82 : 1, 1); g.translate(x, y, z); g.deleteAttribute('uv'); return setMeta(g, id); });
    const dg = mergeGeometries(gs); attachCpuDropOnUpload(dg, true); const m = new THREE.Mesh(dg, mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); PICK.push(m); gs.forEach(x => x.dispose()); };
  mkDomes(domes, domeG); mkDomes(domesBig, domeW);
  ctx.ARCH = ARCH; ctx.MODB = MODB;
  /* buildModules(MODB) kini dipanggil SEKALI setelah building:part (MODB_P) digabung di initMonasHIPlazas -> nol rebuild RG/UG/material ganda!
     ROOFD offline lama (10.007 kotak & tabung biru acak) dipensiunkan total: dulu bikin duplikasi & benda melayang di atas setback/courtyard/landmark. */
  window.__roofDetail = []; window.__roofDrop = ctx.state.ROOFD.length / 5;
}

/* ---------- building:part OSM (Monas 3D, minaret Istiqlal, menara bertingkat) ---------- */
GB.prototype.frustum = function (ring, y0, y1, k, info, fl) { // dinding miring: ring atas diskala k ke centroid
  const [cx, cz] = centroid(ring), top = ring.map(p => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]); let per = 0;
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], a1 = top[i], b1 = top[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.05) continue;
    const A0 = new THREE.Vector3(a[0], y0, a[1]), B0 = new THREE.Vector3(b[0], y0, b[1]), A1 = new THREE.Vector3(a1[0], y1, a1[1]), B1 = new THREE.Vector3(b1[0], y1, b1[1]);
    const n = new THREE.Vector3().subVectors(B0, A0).cross(new THREE.Vector3().subVectors(A1, A0)).normalize().negate(), t = [(b[0] - a[0]) / l, 0, (b[1] - a[1]) / l];
    for (const [P, u, v] of [[A0, per, y0], [A1, per, y1], [B1, per + l, y1], [A0, per, y0], [B1, per + l, y1], [B0, per + l, y0]]) this.v(P.x, P.y, P.z, [n.x, n.y, n.z], u, v, t, info, fl);
    per += l; }
  this.cap([top], y1, [info[0], info[1], 1, y1], fl);
};
const squareLathe = (cx, cz, prof, rot = Math.PI / 4) => { // profil [y, halfWidth] -> tubuh persegi
  const P = []; for (let i = 0; i < prof.length - 1; i++) { const [y0, w0] = prof[i], [y1, w1] = prof[i + 1];
    for (let k = 0; k < 4; k++) { const a0 = rot + k * Math.PI / 2, a1 = a0 + Math.PI / 2, c0 = [Math.cos(a0), Math.sin(a0)], c1 = [Math.cos(a1), Math.sin(a1)], s2 = Math.SQRT2;
      const v = [[cx + c0[0] * w0 * s2, y0, cz + c0[1] * w0 * s2], [cx + c1[0] * w0 * s2, y0, cz + c1[1] * w0 * s2], [cx + c1[0] * w1 * s2, y1, cz + c1[1] * w1 * s2], [cx + c0[0] * w1 * s2, y1, cz + c0[1] * w1 * s2]];
      P.push(...v[0], ...v[2], ...v[1], ...v[0], ...v[3], ...v[2]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g; };
const LATTICE = []; // geometri rangka besi tembus pandang (brise-soleil, pagar baja)
const KAT_LATTICE = [];

  Object.assign(ctx, {
    ARCH, BID, HALTE_OSM, KAT_LATTICE, LATTICE, LENGGANG, LENGGANG_IDS, MODB, OCC, REAL_BLDG, WORLD_B_EXTRA_BLDG, domeM, domeW, goldM, insetRing, marble, monasFlameM, monasMarble, monasPlazaMat, parseHex, squareLathe
  });
}
