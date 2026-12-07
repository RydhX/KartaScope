import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CEL_GROUND_PARK_GLSL, CEL_GROUND_SURFACE_GLSL, CEL_WATER_GLSL } from '../shaders/cel-shaders.js';
import { createTerrainEngine } from './terrain-engine.js';
import { attachCpuDropOnUpload } from './tile-stream-manager.js';
import { CITY_CONFIG, isSyntheticDataMode } from '../config/city-config.js';

export async function initGround(ctx) {
  const {
    GB, Qd, REC, SD, SW, SX0, SX1, SZ0, SZ1, addFeat, areaR, buildingMat, centroid, hoverable, inRing, loaderSet, orient, patch, pts2, rep, scene, setMeta, tick0
  } = ctx;
const preEnv = !/[?&]procedural=1/.test(location.search) ? ctx.PREBAKED?.cityBakes?.envSdf : null;
const preTerrainDem = !/[?&]procedural=1/.test(location.search) ? ctx.PREBAKED?.cityBakes?.terrainDem : null;
if (preEnv?.data && preEnv.w > 0 && preEnv.h > 0 && ctx.U?.uEnvSdfTex) {
  const envTex = new THREE.DataTexture(preEnv.data, preEnv.w, preEnv.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  envTex.flipY = false;
  envTex.colorSpace = THREE.NoColorSpace;
  envTex.generateMipmaps = true;
  envTex.minFilter = THREE.LinearMipmapLinearFilter;
  envTex.magFilter = THREE.LinearFilter;
  envTex.wrapS = envTex.wrapT = THREE.ClampToEdgeWrapping;
  envTex.anisotropy = 4;
  envTex.needsUpdate = true;
  const oldEnv = ctx.U.uEnvSdfTex.value;
  ctx.U.uEnvSdfTex.value = envTex;
  ctx.resources?.markShared?.(envTex);
  if (oldEnv && oldEnv._isPlaceholder) oldEnv.dispose();
}
if (preTerrainDem?.data && preTerrainDem.w > 0 && preTerrainDem.h > 0 && ctx.U?.uTerrainDemTex) {
  const demTex = new THREE.DataTexture(preTerrainDem.data, preTerrainDem.w, preTerrainDem.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  demTex.flipY = false;
  demTex.colorSpace = THREE.NoColorSpace;
  demTex.generateMipmaps = true;
  demTex.minFilter = THREE.LinearMipmapLinearFilter;
  demTex.magFilter = THREE.LinearFilter;
  demTex.wrapS = demTex.wrapT = THREE.ClampToEdgeWrapping;
  demTex.anisotropy = 4;
  demTex.needsUpdate = true;
  const oldDem = ctx.U.uTerrainDemTex.value;
  ctx.U.uTerrainDemTex.value = demTex;
  ctx.resources?.markShared?.(demTex);
  if (oldDem && oldDem._isPlaceholder) oldDem.dispose();
}
const terrain = (() => {
  const B_CELL = 32, bGrid = new Map();
  const addBBox = (x0, z0, x1, z1) => {
    const gx0 = Math.floor(x0 / B_CELL), gx1 = Math.floor(x1 / B_CELL);
    const gz0 = Math.floor(z0 / B_CELL), gz1 = Math.floor(z1 / B_CELL);
    const box = [x0, z0, x1, z1];
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const k = gx + ',' + gz; let arr = bGrid.get(k); if (!arr) { arr = []; bGrid.set(k, arr); } arr.push(box);
    }
  };
  for (let i = 0; i < (REC.b?.length || 0); i++) {
    const r = REC.b[i];
    if (!r.r || !r.r[0] || r.r[0].length < 6) continue;
    const flat = r.r[0];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < flat.length; k += 2) {
      const px = flat[k] * Qd, pz = flat[k + 1] * Qd;
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    addBBox(x0 - 5, z0 - 5, x1 + 5, z1 + 5);
  }
  /* Flatten terrain under EVERY hardscape OSM area (plaza pv, platform pf, parking pa, sports pitch pi, water wa)
     with +20 m margin so <=26 m subdividedFlatPoly park hills NEVER bulge up through flat paved plazas/pools! */
  for (let i = 0; i < (REC.a?.length || 0); i++) {
    const r = REC.a[i];
    if (!r || (r.t !== 'pv' && r.t !== 'pf' && r.t !== 'pa' && r.t !== 'pi' && r.t !== 'wa')) continue;
    if (!r.r || !r.r[0] || r.r[0].length < 6) continue;
    const flat = r.r[0];
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < flat.length; k += 2) {
      const px = flat[k] * Qd, pz = flat[k + 1] * Qd;
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    addBBox(x0 - 20, z0 - 20, x1 + 20, z1 + 20);
  }
  const FLAT_BOXES = [...(CITY_CONFIG.terrain.flatBoxes || [])];
  const qsTerrain = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('terrain') : null;
  const syntheticDefault = isSyntheticDataMode() && !preTerrainDem;
  const mode = (qsTerrain === 'flat' || qsTerrain === 'dem' || qsTerrain === 'diorama')
    ? qsTerrain
    : (syntheticDefault ? 'dem' : 'diorama');
  return createTerrainEngine({
    slab: [SX0, SZ0, SX1, SZ1],
    demJson: preTerrainDem?.extra ? {
      minASL: preTerrainDem.extra.minASL,
      maxASL: preTerrainDem.extra.maxASL,
      originASL: preTerrainDem.extra.originASL ?? preTerrainDem.extra.monasASL,
    } : null,
    terrainTex: preTerrainDem || null,
    envSdf: preEnv || null,
    bGrid,
    bCell: B_CELL,
    flatBoxes: FLAT_BOXES,
    mode,
    demScale: syntheticDefault ? CITY_CONFIG.terrain.defaultSyntheticScale : 0.35,
  });
})();
const terrainH = terrain.getGroundY;
ctx.terrain = terrain;
ctx.getGroundY = terrainH;
ctx.terrainH = terrainH;
const GROUND_FRAG = {
  /* Lantai dasar urban Jakarta terkalibrasi PBR siang hari dengan Height-Lerp Multi-Material Splatting (0 kotak-kotak!) */
  0: `vec3 c = srgb(mix(vec3(0.36,0.37,0.38), vec3(0.45,0.45,0.44), vnoise(vWPos.xz*0.02)));
      wetMask = 0.5;
      float wGrass = 0.0, wSoil = 0.0, wGravel = 0.0, wAsph = 0.0, wHard = 0.0, wPlaza = 0.0, wAlley = 0.0;
      float _tuft = 0.5, _jnc = 1.0, _jng = 1.0, _agg = 0.5, _dampT = 0.0, _grvN = 0.5;
      if (uQualityTier < 0.5) {
        vec2 P = vWPos.xz;
        vec2 rawUv = (P - uMapXf.xy) / uMapXf.zw;
        vec4 sfRaw  = texture2D(uSurfTex, rawUv);
        vec4 envRaw = texture2D(uEnvSdfTex, rawUv);
        vec4 demRaw = texture2D(uTerrainDemTex, rawUv);
        vec4 lu = texture2D(uLUTex, rawUv);
        float dRoad = envRaw.r * 32.0, sGreen = (envRaw.g - 0.5) * 48.0, dWater = envRaw.b * 32.0, dist = sfRaw.b * 63.75;
        float surf = sfRaw.r, prest = sfRaw.g, lot = sfRaw.a;
        float demElev = demRaw.r, demCarve = demRaw.b;
        float nMacro = vnoise(P * 0.08);
        c = mix(c, srgb(lu.rgb) * (0.92 + 0.16 * nMacro), lu.a * 0.80);
        float wCBD = smoothstep(0.66, 0.86, max(prest, envRaw.a));
        wPlaza = smoothstep(0.62, 0.88, prest);
        float parkSpill = 1.0 - smoothstep(-0.8, 5.5, sGreen);
        float openLotG = smoothstep(4.5, 14.0, dist) * smoothstep(2.0, 5.5, dRoad) * (1.0 - wCBD * 0.60) * smoothstep(0.25, 0.72, nMacro);
        float bankG = (1.0 - smoothstep(1.0, 9.0, dWater)) * 0.85;
        wGrass = clamp(max(parkSpill, max(openLotG, bankG)) * smoothstep(0.35, 1.5, dist) * smoothstep(0.45, 1.6, dRoad), 0.0, 1.0);
        wAsph = clamp(smoothstep(0.62, 0.88, surf) * (1.0 - wGrass * 0.85), 0.0, 1.0);
        wHard = clamp(1.0 - max(wGrass, wAsph), 0.0, 1.0);
        vec3 sLawn = srgb(mix(vec3(0.29, 0.48, 0.23), vec3(0.47, 0.60, 0.27), clamp(nMacro * 0.70 + demElev * 0.34, 0.0, 1.0)));
        vec3 sHard = srgb(mix(vec3(0.54, 0.52, 0.47), vec3(0.64, 0.60, 0.54), wPlaza * 0.7 + nMacro * 0.3));
        vec3 sAsph = srgb(mix(vec3(0.28, 0.29, 0.31), vec3(0.36, 0.37, 0.38), nMacro));
        float wSum = max(wGrass + wHard + wAsph, 1e-4);
        vec3 s = (sLawn * wGrass + sHard * wHard + sAsph * wAsph) / wSum;
        if (demCarve > 0.03 || vWPos.y < -0.05) {
          float bankMask = smoothstep(0.03, 0.35, max(demCarve, -vWPos.y * 0.65));
          float bedMask = smoothstep(-0.75, -1.35, vWPos.y);
          vec3 bankCol = mix(srgb(vec3(0.38, 0.36, 0.32)), srgb(vec3(0.14, 0.16, 0.13)), bedMask);
          s = mix(s, bankCol, bankMask * 0.88);
        }
        float wallAO = mix(0.82, 1.0, smoothstep(0.0, 2.0, dist)) * mix(0.86, 1.0, smoothstep(0.0, 1.15, dRoad));
        c = mix(c, s * (0.96 + 0.08 * lot), 0.94) * wallAO;
        isRoadF = 0.65 * wAsph;
        isOrg = wGrass;
        wetMask = clamp(0.32 * wGrass + 0.85 * wHard + 0.98 * wAsph, 0.25, 1.0);
      } else {
        vec2 P = vWPos.xz;
        vec2 rawUv = (P - uMapXf.xy) / uMapXf.zw;
        vec4 sfRaw  = texture2D(uSurfTex, rawUv);
        vec4 envRaw = texture2D(uEnvSdfTex, rawUv);
        vec4 demRaw = texture2D(uTerrainDemTex, rawUv);
        float dRoad = envRaw.r * 32.0, dist = sfRaw.b * 63.75;
        float demElev = demRaw.r, demSlope = demRaw.g, demCarve = demRaw.b, demMoist = demRaw.a;

        /* Batas tegas vs organik: hentikan domain-warp 4.6 m di tepi jalan, trotoar, kavling & plaza CBD (0 blur artifak!),
           pertahankan warp organik height-lerp hanya untuk batas alami taman, tanah & bantaran sungai! */
        float hardEdgeMask = clamp(max(1.0 - smoothstep(0.6, 3.2, dRoad), 1.0 - smoothstep(0.4, 2.4, dist)) + smoothstep(0.60, 0.85, sfRaw.g) * 0.85, 0.0, 1.0);
        float warpScale = 1.0 - hardEdgeMask * 0.86;
        vec2 wMacro = (vec2(fbm(P * 0.052), fbm(P * 0.052 + 17.3)) - 0.5) * 3.6 * warpScale;
        vec2 wMeso  = (vec2(fbm(P * 0.21 + 5.1), fbm(P * 0.21 + 23.7)) - 0.5) * 1.15 * warpScale;
        vec4 lu = texture2D(uLUTex, mapUV(vWPos + vec3(wMacro.x, 0.0, wMacro.y) * 0.72));
        c = mix(c, srgb(lu.rgb) * (0.9 + 0.2 * vnoise(P * 0.35)), lu.a * 0.80);

        vec4 sf    = texture2D(uSurfTex, (P + wMacro * 0.52 + wMeso - uMapXf.xy) / uMapXf.zw);
        vec4 envW  = texture2D(uEnvSdfTex, (P + wMacro * 0.42 + wMeso - uMapXf.xy) / uMapXf.zw);

        float surf = sf.r, prest = sf.g, lot = sf.a;
        float dRoadW = envW.r * 32.0;
        float sGreenW = (envW.g - 0.5) * 48.0;
        float dWaterW = envW.b * 32.0;
        float biome = envW.a;

        float fwP = max(length(fwidth(P)) * 0.7071, 1e-4);
        float det  = 1.0 - smoothstep(0.03, 0.09, fwP);
        float detM = 1.0 - smoothstep(0.14, 0.36, fwP);
        float detL = 1.0 - smoothstep(0.26, 0.66, fwP);
        float detX = 1.0 - smoothstep(0.90, 2.40, fwP);

        float wCBD   = smoothstep(0.66, 0.86, max(prest, biome));
        float wInfra = smoothstep(0.86, 0.96, biome);
        wPlaza = smoothstep(0.62, 0.88, prest);
        wAlley = 1.0 - smoothstep(0.12, 0.38, prest);

        /* Bobot 5 zona material fisik saling terhubung secara organik */
        float parkSpill = 1.0 - smoothstep(-0.8, 5.5, sGreenW);
        float yardG = (1.0 - smoothstep(0.24, 0.62, surf)) * smoothstep(1.2, 4.0, dRoadW) * (1.0 - wCBD * 0.70) * (0.55 + 0.45 * smoothstep(0.25, 0.75, fbm(P * 0.06 + 4.3)));
        float vergeG = smoothstep(0.9, 2.2, dRoadW) * (1.0 - smoothstep(3.8, 7.2, dRoadW)) * (1.0 - wCBD * 0.65) * smoothstep(0.20, 0.58, fbm(P * 0.085 + 9.2));
        float openLotG = smoothstep(4.5, 14.0, dist) * smoothstep(2.0, 5.5, dRoadW) * (1.0 - wCBD * 0.60) * smoothstep(0.30, 0.70, fbm(P * 0.055 + 17.8));
        float bankG = (1.0 - smoothstep(1.0, 9.0, dWaterW)) * smoothstep(0.26, 0.64, fbm(P * 0.09 + 2.1));
        wGrass = clamp(max(max(parkSpill, max(yardG, openLotG)), max(vergeG * 0.92, bankG * 0.90)), 0.0, 1.0);
        wGrass *= smoothstep(0.35, 1.5, dist) * smoothstep(0.45, 1.6, dRoad);

        float gMargin = wGrass * (1.0 - wGrass) * 3.0;
        float eaveSoil = (1.0 - smoothstep(0.35, 2.2, dist)) * (0.42 + 0.42 * fbm(P * 0.55));
        float treeShade = (1.0 - smoothstep(0.46, 0.84, texture2D(uAOTex, mapUV(vWPos)).r)) * 0.48;
        float bankSoil = (1.0 - smoothstep(0.4, 4.8, dWaterW)) * 0.68;
        wSoil = clamp(max(max(gMargin, eaveSoil * 0.82), max(treeShade, bankSoil)) * smoothstep(0.25, 1.2, dRoad), 0.0, 1.0);

        float roadEdgeG = (1.0 - smoothstep(0.0, 2.8, dRoadW)) * (1.0 - wCBD * 0.80) * (0.45 + 0.35 * fbm(P * 0.14 + 6.7));
        float openGrv = smoothstep(0.48, 0.76, fbm(P * 0.075 + 31.4)) * smoothstep(4.0, 15.0, dist) * (1.0 - wGrass * 0.85);
        wGravel = clamp(max(wInfra * (1.0 - wGrass * 0.55), max(roadEdgeG, openGrv * 0.78)), 0.0, 1.0);

        float rawAsph = smoothstep(0.62, 0.88, surf) * (1.0 - wGrass * 0.85);
        float roadApron = (1.0 - smoothstep(0.0, 1.5, dRoad)) * 0.68;
        wAsph = clamp(max(rawAsph, roadApron), 0.0, 1.0);
        wHard = clamp(1.0 - max(wGrass, wAsph) * 0.88 - wSoil * 0.42 - wGravel * 0.42, 0.04, 1.0);

        /* 1) Rumput tropis terkalibrasi elevasi DEM (utara aluvial lembap -> selatan dataran tinggi lebih hangat) */
        float clump = fbm(P * 0.22 + 3.0);
        _tuft = det > 0.002 ? mix(0.5, fbm(P * 1.85), det) : 0.5;
        vec3 lawnCool = vec3(0.29, 0.48, 0.23);
        vec3 lawnWarm = vec3(0.47, 0.60, 0.27);
        vec3 sLawn = srgb(mix(lawnCool, lawnWarm, clamp(clump * 0.72 + demElev * 0.34, 0.0, 1.0))) * (0.90 + 0.18 * _tuft);
        sLawn = mix(sLawn, sLawn * vec3(1.18, 1.06, 0.74), smoothstep(0.58, 0.78, fbm(P * 0.045 + 5.0)) * 0.40);

        /* 2) Tanah humus aluvial utara vs tanah merah laterit selatan + kerikil drainase */
        float soilN = fbm(P * 0.42 + 4.1);
        vec3 soilAlluvial = mix(vec3(0.29, 0.25, 0.19), vec3(0.41, 0.35, 0.26), soilN);
        vec3 soilLaterite = mix(vec3(0.43, 0.31, 0.22), vec3(0.54, 0.40, 0.28), soilN);
        vec3 sSoil = srgb(mix(soilAlluvial, soilLaterite, smoothstep(0.18, 0.82, demElev) * (1.0 - demMoist * 0.45)));
        _grvN = det > 0.002 ? vnoise(P * 6.5) : 0.5;
        vec3 sGravel = srgb(mix(vec3(0.46, 0.44, 0.40), vec3(0.60, 0.57, 0.52), fbm(P * 0.35 + 1.9))) * (0.88 + 0.22 * _grvN);

        /* 3) Pelataran beton, paving conblock & granit CBD */
        vec2 qc = fract(P / 2.6); _jnc = min(min(qc.x, 1.0 - qc.x), min(qc.y, 1.0 - qc.y));
        float row = floor(P.y / 0.24); vec2 bp = vec2(P.x / 0.46 + 0.5 * mod(row, 2.0), P.y / 0.24), fp = fract(bp);
        float jnp = min(min(fp.x, 1.0 - fp.x) * 0.46, min(fp.y, 1.0 - fp.y) * 0.24), bid = hash12(floor(bp));
        vec3 baseConc = srgb(mix(vec3(0.54, 0.52, 0.47), vec3(0.63, 0.60, 0.54), vnoise(P * 0.25))) * (0.92 + 0.10 * hash12(floor(P / 2.6)));
        baseConc *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.024 + fwP / 2.6, _jnc)) * detL;
        vec3 basePave = srgb(mix(vec3(0.55, 0.48, 0.40), vec3(0.64, 0.57, 0.49), lot) * mix(0.97, 0.88 + 0.18 * bid, det)) * mix(0.90, 0.80 + 0.20 * smoothstep(0.0, 0.022, jnp), det);
        vec3 sPave = mix(baseConc, basePave, smoothstep(0.35, 0.65, fbm(P * 0.08 + lot * 2.0)));
        float got = (1.0 - smoothstep(0.35, 1.5, dist)) * (0.45 + 0.45 * fbm(P * 0.65));
        sPave = mix(sPave, sPave * 0.88 * mix(vec3(1.0), vec3(0.62, 0.60, 0.56), got * 0.55), wAlley * 0.65);

        vec2 fg = fract(P / 1.4); _jng = min(min(fg.x, 1.0 - fg.x), min(fg.y, 1.0 - fg.y));
        float fwB = fwP / 8.4, bFade = 1.0 - smoothstep(0.14, 0.36, fwB);
        float bxA = smoothstep(0.5 - fwB, 0.5 + fwB, fract(P.x / 8.4)) * (1.0 - smoothstep(1.0 - fwB, 1.0, fract(P.x / 8.4)));
        float byA = smoothstep(0.84 - fwB, 0.84 + fwB, fract(P.y / 8.4)) * (1.0 - smoothstep(1.0 - fwB, 1.0, fract(P.y / 8.4)));
        float band = mix(0.08, bxA * byA, bFade);
        vec3 sPlaza = srgb(mix(vec3(0.58, 0.55, 0.49), vec3(0.66, 0.62, 0.56), mix(0.5, hash12(floor(P / 1.4)), detM)));
        sPlaza = mix(sPlaza, srgb(vec3(0.36, 0.35, 0.34)), band * 0.55) * (1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.016 + fwP / 1.4, _jng)) * detM);
        vec3 sHard = mix(sPave, sPlaza, wPlaza);

        /* 4) Aspal servis / pelataran parkir beragregat halus */
        _agg = det > 0.002 ? mix(0.5, vnoise(P * 8.0), det) : 0.5;
        vec3 sAsph = srgb(mix(vec3(0.28, 0.29, 0.31), vec3(0.36, 0.37, 0.38), fbm(P * 0.12))) * (0.92 + 0.14 * _agg * det);
        sAsph *= 1.0 - 0.14 * smoothstep(0.68, 0.86, fbm(P * 0.5 + 2.0));

        /* Height-Lerp Splats (rumput & tanah merayap ke celah nat paving/kerikil!) */
        float hLawn = 0.50 + 0.28 * _tuft + 0.14 * clump;
        float hSoil = 0.42 + 0.30 * soilN;
        float hGrv  = 0.45 + 0.32 * _grvN;
        float hHard = mix(0.46, 0.54, wPlaza) - 0.24 * (1.0 - smoothstep(0.0, 0.024, mix(_jnc, _jng, wPlaza)));
        float hAsph = 0.44 + 0.16 * _agg;

        float k0 = max(wLawnWeight(wGrass, hLawn), 0.001);
        float k1 = max(wLawnWeight(wSoil, hSoil), 0.001);
        float k2 = max(wLawnWeight(wGravel, hGrv), 0.001);
        float k3 = max(wLawnWeight(wHard, hHard), 0.001);
        float k4 = max(wLawnWeight(wAsph, hAsph), 0.001);
        float maxH = max(max(k0, k1), max(k2, max(k3, k4))) - 0.30;
        float e0 = max(k0 - maxH, 0.0), e1 = max(k1 - maxH, 0.0), e2 = max(k2 - maxH, 0.0), e3 = max(k3 - maxH, 0.0), e4 = max(k4 - maxH, 0.0);
        float eSum = max(e0 + e1 + e2 + e3 + e4, 1e-4);
        wGrass = e0 / eSum; wSoil = e1 / eSum; wGravel = e2 / eSum; wHard = e3 / eSum; wAsph = e4 / eSum;

        vec3 s = sLawn * wGrass + sSoil * wSoil + sGravel * wGravel + sHard * wHard + sAsph * wAsph;

        /* Lapisan menengah 1-20 m: pelapukan kavling, jejak air dinding, tambalan aspal, noda oli, & area cekung lembap */
        { float stainN = fbm(P * 0.11 + lot * 3.1);
          s *= 0.93 + 0.14 * stainN;
          float drip = (1.0 - smoothstep(0.3, 4.0, dist)) * mix(0.3, smoothstep(0.45, 0.75, fbm(P * 0.9 + 3.3)), detM);
          s = mix(s, s * vec3(0.78, 0.82, 0.74), drip * 0.55 * (wHard + 0.4 * wAsph));
          vec2 pcl = floor(P / 4.5), pfl = fract(P / 4.5), hp = vec2(hash12(pcl + 3.1), hash12(pcl + 9.7)); float phl = hash12(pcl + 17.0), aaP = fwP / 4.5 * 1.5 + 0.01;
          float rx = smoothstep(0.12, 0.12 + aaP, pfl.x) * (1.0 - smoothstep(0.45 + 0.4 * hp.x, 0.45 + 0.4 * hp.x + aaP, pfl.x));
          float ry = smoothstep(0.15, 0.15 + aaP, pfl.y) * (1.0 - smoothstep(0.50 + 0.35 * hp.y, 0.50 + 0.35 * hp.y + aaP, pfl.y));
          s = mix(s, s * (phl > 0.86 ? 0.80 : 1.13), step(0.72, phl) * rx * ry * wAsph * 0.7 * detX);
          vec2 ocl = floor(P / 3.5), opl = (fract(P / 3.5) - 0.5 - (vec2(hash12(ocl + 1.3), hash12(ocl + 5.9)) - 0.5) * 0.5) * 3.5;
          s *= 1.0 - 0.32 * step(0.55, hash12(ocl + 11.0)) * (1.0 - smoothstep(0.25, 0.9 + fwP, length(opl * vec2(1.0, 1.6)))) * wAsph * (1.0 - smoothstep(0.35, 0.9, fwP));
          float damp = smoothstep(0.62, 0.80, fbm(P * 0.07 + 13.0)) * (wHard + wAsph);
          s *= mix(vec3(1.0), vec3(0.84, 0.86, 0.90), damp * 0.6); _dampT = damp; }

        bh = (_tuft * wGrass + soilN * wSoil + _grvN * 0.85 * wGravel + mix(smoothstep(0.0, 0.024, _jnc), smoothstep(0.0, 0.016, _jng), wPlaza) * wHard + _agg * 0.45 * wAsph);
        bk = (0.72 * wGrass + 0.78 * wSoil + 0.80 * wGravel + mix(0.52, 0.34, wPlaza) * wHard + 0.52 * wAsph) * mix(0.25, 1.0, max(det, detL * 0.6));
        rv = -0.22 * wPlaza * wHard + 0.08 * wAsph + 0.06 * wGravel;
        isRoadF = 0.65 * wAsph;
        isOrg = clamp(wGrass + wSoil * 0.75, 0.0, 1.0);
        wetMask = max(clamp(0.32 * wGrass + 0.48 * wSoil + 0.60 * wGravel + 0.85 * wHard + 0.98 * wAsph, 0.25, 1.0), _dampT);
        /* Lereng tanggul & dasar kanal terukir (carved hydro-channel): batu kali/tanah lembap + dasar lumpur gelap (NOL rumput tembus bawah air!) */
        if (demCarve > 0.03 || vWPos.y < -0.05) {
          float bankMask = smoothstep(0.03, 0.35, max(demCarve, -vWPos.y * 0.65));
          float bedMask = smoothstep(-0.75, -1.35, vWPos.y);
          float bankStoneN = fbm(P * 0.65 + 2.7);
          vec3 sBankRiprap = srgb(mix(vec3(0.34, 0.33, 0.29), vec3(0.46, 0.44, 0.38), bankStoneN)) * mix(1.0, 0.68, smoothstep(-0.20, -1.05, vWPos.y));
          vec3 sRiverBed = srgb(vec3(0.14, 0.16, 0.13)) * (0.86 + 0.24 * bankStoneN);
          vec3 bankCol = mix(sBankRiprap, sRiverBed, bedMask);
          s = mix(s, bankCol, bankMask * 0.88);
          isOrg = mix(isOrg, 0.35, bankMask);
          wetMask = max(wetMask, bankMask * 0.92);
        }
        /* Kontur mikro diorama arsitektural (halus 3.5% pada gundukan taman & lereng alami agar relief terbaca bak maket kelas museum!) */
        if (vWPos.y > 0.06 && isOrg > 0.35) {
          float cStep = abs(fract(vWPos.y * 2.5) - 0.5);
          float cLine = (1.0 - smoothstep(0.0, 0.08, cStep)) * smoothstep(0.06, 0.28, vWPos.y) * (1.0 - smoothstep(0.12, 0.42, fwP));
          s *= 1.0 - 0.038 * cLine;
        }
        float wallAO = mix(0.80, 1.0, smoothstep(0.0, 2.0, dist)) * mix(0.84, 1.0, smoothstep(0.0, 1.15, dRoad));
        c = mix(c, s * (0.96 + 0.08 * lot), 0.94) * wallAO; }`,
  10: `float al = vUvW.x, ac = vUvW.y * vRoad.x, Lr = vRoad2.x;
      vec3 c = srgb(mix(vec3(0.27,0.28,0.29), vec3(0.34,0.34,0.35), fbm(vWPos.xz*0.08)));
      float zbFw = fwidth(al), zbFade = 1.0 - smoothstep(0.16, 0.52, zbFw);
      float zbRaw = smoothstep(0.45 - zbFw * 0.6, 0.45 + zbFw * 0.6, fract(al / 1.0));
      float bar = mix(0.52, zbRaw, zbFade) * step(0.35, al) * step(al, Lr - 0.35) * step(0.25, ac) * step(ac, vRoad.x - 0.25);
      c = mix(c, srgb(vec3(0.9,0.89,0.84)), bar * mix(0.62, 0.92, zbFade)); wetMask = 1.0; isRoadF = 1.0;`,
  11: `vec3 c = srgb(vec3(0.9,0.89,0.84)); wetMask = 1.0;`,
  1: `float stCoord = dot(vWPos.xz, vec2(0.7071,0.7071)) / 7.0; float stFw = fwidth(stCoord);
      float stRaw = smoothstep(0.5 - stFw, 0.5 + stFw, fract(stCoord)) * (1.0 - smoothstep(1.0 - stFw, 1.0, fract(stCoord)));
      float st = 0.96 + 0.04 * mix(0.5, stRaw, 1.0 - smoothstep(0.15, 0.36, stFw));
      float tuft = fbm(vWPos.xz*1.7), clump = fbm(vWPos.xz*0.22 + 3.0);
      /* Rumput taman tropis seimbang secara fisik (kanal biru 0.21..0.26 -> segar alami di AgX, nol hijau pekat beracun!) */
      vec3 c = srgb(mix(vec3(0.33,0.50,0.24), vec3(0.48,0.61,0.28), clump)) * st * (0.90 + 0.20*tuft);
      c = mix(c, srgb(vec3(0.56,0.54,0.28)), smoothstep(0.68,0.84, fbm(vWPos.xz*0.07+7.0))*0.35);
      float edgeG = 1.0 - smoothstep(0.45, 0.85, texture2D(uGreenBlur, mapUV(vWPos)).r);
      float underT = 1.0 - smoothstep(0.52, 0.86, texture2D(uAOTex, mapUV(vWPos)).r);
      float soil = clamp(max(edgeG * 0.24, underT * 0.30) * smoothstep(0.46, 0.86, vnoise(vWPos.xz*0.5) + 0.22*tuft), 0.0, 1.0);
      vec2 wEdgeP = (vec2(fbm(vWPos.xz * 0.22 + 5.1), fbm(vWPos.xz * 0.22 + 23.7)) - 0.5) * 1.6;
      float sGreenEdge = (texture2D(uEnvSdfTex, (vWPos.xz + wEdgeP - uMapXf.xy) / uMapXf.zw).g - 0.5) * 48.0;
      float rimG = smoothstep(-2.4, 0.6, sGreenEdge);
      soil = max(soil, rimG * 0.20 * smoothstep(0.35, 0.78, fbm(vWPos.xz * 0.45)));
      c = mix(c, srgb(mix(vec3(0.36,0.32,0.23), vec3(0.46,0.42,0.28), vnoise(vWPos.xz*2.0))), soil);
      /* Variasi angin rumput halus (tanpa menyuntik uSunCol tak terbayang ke albedo -> bayangan pohon/gedung tetap akurat 100%!) */
      { vec2 wD = normalize(uWind.xy + vec2(1e-4, 0.0));
        float gs = gustAt(vWPos.xz, uTime); float br = gs * (0.55 + 0.45 * fbm(vWPos.xz * 0.35 - wD * uTime * 2.0)) * (1.0 - soil) * (1.0 - wetAt(vWPos.xz) * 0.7);
        c = mix(c, c * vec3(1.14, 1.18, 1.02), clamp(br * 0.85, 0.0, 0.52)); }
      ${CEL_GROUND_PARK_GLSL}
      bh = tuft * 0.8 + vnoise(vWPos.xz*6.0)*0.35; bk = 0.85 * (1.0 - soil*0.5); rv = 0.05; wetMask = 0.35 + soil*0.5; isOrg = 1.0 - soil * 0.65; lampK = 0.45;`,
  2: `float wR = vRoad.x, nL = max(vRoad.y, 1.0), ac = vUvW.y * wR, al = vUvW.x, lw = wR / nL, fl = vRoad.z, Lr = vRoad2.x;
      float isBus = mod(floor(fl/2.0), 2.0), isFoot = mod(floor(fl/4.0), 2.0), noZeb = mod(floor(fl/8.0), 2.0), two = mod(fl, 2.0), cls = vRoad2.y;
      vec3 c = srgb(mix(vec3(0.27,0.28,0.29), vec3(0.34,0.34,0.35), fbm(vWPos.xz*0.08)));
      vec2 pc6 = floor(vWPos.xz / 7.0); float ph6 = hash12(pc6); vec2 pf6 = fract(vWPos.xz / 7.0);
      float fwR = fwidth(vWPos.x) + fwidth(vWPos.z);
      float detR = 1.0 - smoothstep(0.18, 0.58, fwR); /* mikro (retak, agregat) */
      float detW = 1.0 - smoothstep(0.35, 1.00, fwR), detP = 1.0 - smoothstep(1.4, 3.6, fwR); /* [T1] jalur roda/ubin ±1 m dan tambalan 7 m punya ambang sendiri (dulu ikut mikro, hilang di zoom ±3) */
      float aa6 = fwR / 7.0 + 0.004;
      float patchA = step(0.86, ph6) * smoothstep(0.12, 0.12 + aa6, pf6.x) * (1.0 - smoothstep(0.82, 0.82 + aa6, pf6.x)) * smoothstep(0.18, 0.18 + aa6, pf6.y) * (1.0 - smoothstep(0.9, 0.9 + aa6, pf6.y)) * detP;
      c *= mix(1.0, 0.84 + 0.30 * hash12(pc6 + 1.7), patchA);
      float crack = detR > 0.002 ? (1.0 - smoothstep(0.0, 0.025, abs(fbm(vWPos.xz * 0.45) - 0.5))) * step(0.55, vnoise(vWPos.xz * 0.12)) * detR : 0.0; /* [SR] retak & butir hanya dihitung bila terlihat */
      c *= mix(0.965, 1.0 - 0.35 * crack, detR); /* [OPSI 1] mean-preserving fade: aspal tidak ikut memucat saat zoom out! */
      float agg = detR > 0.002 ? vnoise(vWPos.xz * 9.0) : 0.5; c *= mix(1.0, 0.92 + 0.16 * agg, detR);
      bh = (agg * 0.5 + vnoise(vWPos.xz * 3.0) * 0.4 - crack * 0.8) * detR; bk = 0.55 * detR; rv = 0.10 * (agg - 0.5) * detR;
      float dashFw = fwidth(al / 9.0), acFw = fwidth(ac);
      if (isBus > 0.5) c = srgb(mix(vec3(0.42,0.24,0.22), vec3(0.50,0.30,0.27), fbm(vWPos.xz*0.1)));
      if (isFoot > 0.5) { vec2 tq = fract(vWPos.xz*1.1); float jt = min(min(tq.x,1.0-tq.x), min(tq.y,1.0-tq.y)); c = srgb(mix(vec3(0.64,0.60,0.54), vec3(0.72,0.68,0.60), vnoise(vWPos.xz*0.4))) * mix(0.95, 0.9 + 0.1*smoothstep(0.0,0.07,jt), detW); }
      else {
        for (int k=0;k<8;k++){ if (float(k) >= nL) break; float cx = (float(k)+0.5)*lw; c *= 1.0 - 0.09*mix(0.30, 1.0-smoothstep(0.4,0.9,abs(abs(ac-cx)-0.75)), detW); } /* [T1] jalur roda memudar ke rata-rata, bukan hilang */
        float endF = smoothstep(4.0, 9.0, al) * smoothstep(4.0, 9.0, Lr - al);
        float dashFade = 1.0 - smoothstep(0.14, 0.36, dashFw);
        float dashPat = mix(0.42, 1.0 - smoothstep(0.42 - dashFw, 0.42 + dashFw, fract(al / 9.0)), dashFade);
        float mk = (1.0 - smoothstep(0.08, 0.15, abs(ac - 0.3))) + (1.0 - smoothstep(0.08, 0.15, abs(ac - (wR - 0.3))));
        for (int k=1;k<8;k++){ if (float(k) >= nL) break; float x = float(k)*lw; float ln = 1.0 - smoothstep(0.06, 0.12, abs(ac - x));
          float center = two > 0.5 && abs(x - wR*0.5) < 0.05 ? 1.0 : dashPat; mk = max(mk, ln*center); }
        mk *= endF * step(1.5, cls);
        float zeb = 0.0; if (cls > 3.5 && isBus < 0.5 && noZeb < 0.5 && Lr > 40.0) { float zz = step(2.5, al) * step(al, 6.5) + step(Lr - 6.5, al) * step(al, Lr - 2.5); zeb = zz * smoothstep(0.42, 0.58, fract(ac/1.1)) * step(0.6, ac) * step(ac, wR - 0.6) * (1.0 - smoothstep(0.10, 0.28, acFw)); }
        mk = max(mk, zeb);
        mk *= 1.0 - smoothstep(0.06, 0.18, acFw); c = mix(c, srgb(vec3(0.88,0.87,0.82)), mk*0.85);
        /* kanstin hitam-putih Jakarta: box-filter mulus ke abu rata sebelum menembus batas Nyquist -> NOL kedip zoom out! */
        if (cls > 2.5 && isBus < 0.5) {
          float kEdge = max(1.0 - smoothstep(0.18, 0.28, ac), 1.0 - smoothstep(0.18, 0.28, wR - ac));
          float kGut = max(1.0 - smoothstep(0.24, 0.62, ac), 1.0 - smoothstep(0.24, 0.62, wR - ac)) * (1.0 - kEdge);
          float kFw = dashFw * (9.0 / 1.3);
          float kFade = 1.0 - smoothstep(0.12, 0.42, kFw);
          float kBlk = mix(0.5, smoothstep(0.46 - kFw, 0.54 + kFw, fract(al / 1.3)), kFade);
          vec3 kCol = mix(srgb(vec3(0.14, 0.14, 0.15)), srgb(vec3(0.84, 0.83, 0.80)), kBlk);
          c = mix(c, kCol, kEdge * (1.0 - smoothstep(0.25, 0.72, acFw)) * 0.85);
          c *= 1.0 - 0.22 * kGut * mix(0.48, 1.0, detR);
        }
        isRoadF = 1.0;
      }
      wetMask = 1.0;`,
  3: `float swFw = fwidth(vWPos.x) + fwidth(vWPos.z), swDet = 1.0 - smoothstep(0.22, 0.72, swFw);
      vec2 tq = fract(vWPos.xz * 0.9); float jt = min(min(tq.x,1.0-tq.x), min(tq.y,1.0-tq.y)); float tid = hash12(floor(vWPos.xz * 0.9));
      vec3 c = srgb(mix(vec3(0.55,0.53,0.49), vec3(0.64,0.62,0.57), vnoise(vWPos.xz*0.3))) * mix(0.96, 0.93 + 0.1*tid, swDet) * mix(0.92, 0.84 + 0.16*smoothstep(0.0,0.06,jt), swDet);
      float acSw = vUvW.y * vRoad.x;
      if (vRoad.x > 11.0 && vRoad.z > 3.5) {
        float dOuter = min(acSw, vRoad.x - acSw);
        float guideBand = (1.0 - smoothstep(0.0, 0.18, abs(dOuter - 1.02))) * swDet;
        c = mix(c, srgb(vec3(0.84, 0.69, 0.16)), guideBand * 0.78);
      }
      float curbEdge = 1.0 - smoothstep(0.0, 0.06, min(vUvW.y, 1.0 - vUvW.y));
      c *= mix(1.0, 0.84, curbEdge * 0.65);
      c *= mix(0.98, 0.94 + 0.08 * vnoise(vWPos.xz * 6.0), swDet); bh = (smoothstep(0.0, 0.06, jt) * 0.8 + vnoise(vWPos.xz*7.0)*0.2) * swDet; bk = 0.5 * swDet; rv = 0.08*(tid-0.5)*swDet; wetMask = 0.8;`,
  4: `float ac = (vUvW.y - 0.5) * vRoad.x, al = vUvW.x;
      float rFwL = fwidth(al / 0.65), rFwC = fwidth(ac);
      float slpFade = 1.0 - smoothstep(0.14, 0.45, rFwL), railFade = 1.0 - smoothstep(0.12, 0.55, rFwC);
      vec3 c = srgb(mix(vec3(0.38,0.35,0.32), vec3(0.50,0.46,0.41), vnoise(vWPos.xz*3.0)));
      float rail = 0.0, slp = 0.0;
      float slpPat = mix(0.38, smoothstep(0.38 + rFwL * 0.5, 0.38 - rFwL * 0.5, fract(al/0.65)), slpFade);
      for (int k=0;k<2;k++){ float tc = k==0 ? -2.1 : 2.1; float d = abs(ac - tc);
        slp = max(slp, step(d, 1.35) * slpPat); rail = max(rail, (1.0 - smoothstep(0.06, 0.12 + rFwC * 0.5, abs(d - 0.72))) * (0.28 + 0.72 * railFade)); }
      c = mix(c, srgb(vec3(0.30,0.28,0.27)), slp*0.9); c = mix(c, srgb(vec3(0.74,0.74,0.76)), rail); wetMask = 0.6; isRoadF = rail*0.8;`,
  5: `vec2 q = vWPos.xz - uPlazaC; float an = atan(q.y, q.x), rd = length(q);
      float plFw = fwidth(rd / 3.0), anFw = min(fwidth(an * 8.0 / 3.14159), 1.0);
      float plFade = 1.0 - smoothstep(0.14, 0.38, max(plFw, anFw));
      float rPat = smoothstep(0.5 - plFw, 0.5 + plFw, fract(rd / 3.0)) * (1.0 - smoothstep(1.0 - plFw, 1.0, fract(rd / 3.0)));
      float aPat = smoothstep(0.5 - anFw, 0.5 + anFw, fract(an * 8.0 / 3.14159)) * (1.0 - smoothstep(1.0 - anFw, 1.0, fract(an * 8.0 / 3.14159)));
      float plPat = mix(0.25, aPat * rPat, plFade);
      vec3 c = srgb(mix(vec3(0.84,0.81,0.74), vec3(0.73,0.70,0.64), plPat)); wetMask = 1.0;`,
  6: `float y = -vWPos.y; float st = fbm(vec2(dot(vWPos.xz, vec2(0.01,0.013))*8.0, y*0.25));
      float strata = smoothstep(0.42, 0.58, fract(y / 5.2 + st * 0.45));
      vec3 topRim = srgb(vec3(0.46, 0.44, 0.39));
      vec3 deepStrata = srgb(mix(vec3(0.36, 0.27, 0.20), vec3(0.54, 0.41, 0.29), strata));
      vec3 c = mix(topRim, deepStrata, smoothstep(0.9, 2.4, y));
      c *= (0.86 + 0.14 * vnoise(vWPos.xz * 0.35 + y * 0.8)) * mix(1.0, 0.72, smoothstep(14.0, 26.0, y)); wetMask = 0.0;`,
  7: `float pFwS = fwidth(vWPos.x / 6.0);
      float pStrip = mix(0.5, smoothstep(0.5 - pFwS, 0.5 + pFwS, fract(vWPos.x / 6.0)), 1.0 - smoothstep(0.15, 0.36, pFwS));
      float pClump = fbm(vWPos.xz * 0.14 + 2.3);
      vec3 c = srgb(mix(vec3(0.28,0.49,0.20), vec3(0.37,0.56,0.23), pStrip * 0.65 + pClump * 0.35)); wetMask = 0.40; isOrg = 1.0;`,
  8: `float pkFw = fwidth(vWPos.x / 2.6), pkFade = 1.0 - smoothstep(0.16, 0.52, pkFw);
      float pkAgg = vnoise(vWPos.xz * 7.5);
      vec3 c = srgb(mix(vec3(0.31,0.32,0.33), vec3(0.38,0.38,0.39), fbm(vWPos.xz*0.1))) * mix(1.0, 0.90 + 0.18 * pkAgg, pkFade);
      float tireWear = smoothstep(0.32, 0.78, fbm(vWPos.xz * 0.25 + 4.1));
      c *= mix(1.0, 0.88, tireWear * 0.45);
      float st = (1.0 - smoothstep(0.0, 0.05 + pkFw * 0.4, abs(fract(vWPos.x/2.6) - 0.5) - 0.45)) * pkFade; c = mix(c, srgb(vec3(0.85)), st*0.5*step(0.5, fract(vWPos.z/11.0)+0.3));
      bh = pkAgg * 0.4 * pkFade; bk = 0.45 * pkFade; rv = 0.08 * (pkAgg - 0.5) * pkFade; wetMask = 1.0; isRoadF = 1.0;`,
  12: `float cFw = fwidth(vUvW.x), cFade = 1.0 - smoothstep(0.14, 0.48, cFw);
      vec3 c = srgb(mix(vec3(0.62,0.61,0.58), vec3(0.72,0.71,0.68), vnoise(vWPos.xz*1.7)));
      float stp = mix(0.5, smoothstep(0.46 - cFw * 0.5, 0.54 + cFw * 0.5, fract(vUvW.x / 1.0)), cFade);
      c = mix(c, mix(srgb(vec3(0.10)), srgb(vec3(0.84)), stp), vRoad.z * (0.45 + 0.55 * cFade)); c *= mix(0.95, 0.9 + 0.1 * vnoise(vWPos.xz * 9.0), cFade); wetMask = 0.7; bh = vnoise(vWPos.xz*6.0)*cFade; bk = 0.3*cFade;`,
  9: `float lit_ = fbm(vWPos.xz*1.3); vec3 c = srgb(mix(vec3(0.30,0.40,0.22), vec3(0.46,0.41,0.28), smoothstep(0.35,0.7,lit_)));
      vec2 wEdgeF = (vec2(fbm(vWPos.xz * 0.22 + 5.1), fbm(vWPos.xz * 0.22 + 23.7)) - 0.5) * 1.4;
      float sGreenF = (texture2D(uEnvSdfTex, (vWPos.xz + wEdgeF - uMapXf.xy) / uMapXf.zw).g - 0.5) * 48.0;
      float rimF = smoothstep(-2.4, 0.4, sGreenF);
      c = mix(c, srgb(vec3(0.40, 0.36, 0.25)), rimF * 0.30);
      bh = lit_; bk = 0.8; wetMask = 0.32; isOrg = 0.9 - rimF * 0.25;`,
};
/* PENTING: tangga polygonOffset pure-units (factor=0 -> 0.0m slope-scaled depth inversion di semua zoom & kemiringan!):
   slab6 (+16) < base0 (+12) < park1 (+6) < area7/8/9 (+4) < water (+2) < sidewalk3/5 (-2) < kerb12/roadDisk (-4) < road2 (-6) < rail4 (-8) < zebra10/11 (-10) */
const GND_POFF = { 6: [0, 16], 0: [0, 12], 1: [0, 6], 7: [0, 4], 8: [0, 4], 9: [0, 4], 3: [0, -2], 5: [0, -2], 12: [0, -4], 2: [0, -6], 4: [0, -8], 10: [0, -10], 11: [0, -10] };
/* ================= [GROUND v2] MATERIAL TANAH BERTEKSTUR (CC0 ambientCG, assets/ground) =================
   4 lapis 512² dalam texture array: 0 rumput A, 1 rumput B, 2 rumput aus/belang, 3 tanah. ground_data = (tinggi, roughness, AO).
   RATIO DETAIL: warna akhir = warna desain × (tekstur / rata-rata teksturnya [mip 1×1]) -> palet hasil tuning tetap sama secara rata-rata,
   dari jauh (mip) otomatis IDENTIK dengan sebelumnya (nol lompatan saat zoom), dari dekat struktur material nyata.
   Anti-tiling: 2 lookup dengan offset acak per varian noise frekuensi rendah (teknik "texture repetition" IQ), turunan UV eksplisit (textureGrad).
   Sebelum aset termuat (uGndOn = 0) jalur prosedural lama berjalan apa adanya. */
const GND_TEX_GLSL = `
uniform highp sampler2DArray uGndA; uniform highp sampler2DArray uGndD; uniform float uGndOn;
float wLawnWeight(float w, float h){ return w > 0.002 ? (w + h * 0.42) : 0.0; }
void gndS(float L, vec2 uv, out vec3 A, out vec3 D){
  float k = vnoise(uv * 0.11 + L * 7.13) * 7.0, i = floor(k), f = fract(k);
  vec2 oA = fract(sin(vec2(3.1, 7.3) * (i + L * 5.0)) * 437.585), oB = fract(sin(vec2(3.1, 7.3) * (i + 1.0 + L * 5.0)) * 437.585);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec3 a = textureGrad(uGndA, vec3(uv + oA, L), dx, dy).rgb, b = textureGrad(uGndA, vec3(uv + oB, L), dx, dy).rgb;
  float w = smoothstep(0.2, 0.8, f - 0.1 * dot(a - b, vec3(1.0)));
  A = mix(a, b, w);
  D = mix(textureGrad(uGndD, vec3(uv + oA, L), dx, dy).rgb, textureGrad(uGndD, vec3(uv + oB, L), dx, dy).rgb, w);
}
vec3 gndRatio(vec3 A, float L){ return clamp(A / max(textureLod(uGndA, vec3(0.5, 0.5, L), 9.0).rgb, vec3(1e-3)), vec3(0.35), vec3(2.4)); }
`;
const GROUND_TEX = {
  /* rumput taman: 2 varietas berpetak ±50 m + petak aus/injakan (fbm) memakai warna tekstur belang asli; tepi & bawah tajuk (soil) ikut */
  1: `if (uGndOn > 0.001) { vec3 _c0 = c, _a0, _d0, _a1, _d1, _a2, _d2; float _bh0 = bh, _rv0 = rv; vec2 _tu = vWPos.xz / 2.4;
        gndS(0.0, _tu, _a0, _d0); gndS(1.0, _tu * 0.93 + 0.41, _a1, _d1); gndS(2.0, _tu * 0.8 + 0.17, _a2, _d2);
        float _gv = smoothstep(0.30, 0.70, fbm(vWPos.xz * 0.021 + 11.0)), _wn = clamp(smoothstep(0.60, 0.82, fbm(vWPos.xz * 0.045 + 4.0)) * 0.5 + soil * 0.35, 0.0, 0.8);
        c *= mix(gndRatio(_a0, 0.0), gndRatio(_a1, 1.0), _gv);
        c = mix(c, _a2 * 0.92, _wn);
        vec3 _d = mix(mix(_d0, _d1, _gv), _d2, _wn); c *= mix(1.0, _d.b, 0.28);
        bh = mix(bh, _d.r * 1.4, 0.75); rv += (_d.g - 0.55) * 0.16;
        c = mix(c, _c0, max(uCel, 1.0 - uGndOn)); bh = mix(_bh0, bh, uGndOn); rv = mix(_rv0, rv, uGndOn); }`,
  /* lapangan olahraga: pola pangkas & garis tetap, struktur rumput B */
  7: `if (uGndOn > 0.001) { vec3 _c0 = c, _a, _d; gndS(1.0, vWPos.xz / 2.0, _a, _d);
        c *= mix(vec3(1.0), gndRatio(_a, 1.0), 0.85); c *= mix(1.0, _d.b, 0.28); bh = mix(bh, _d.r, uGndOn); bk = mix(bk, 0.6, uGndOn); c = mix(c, _c0, max(uCel, 1.0 - uGndOn)); }`,
  /* lantai hutan/semak: serasah & rumput belang + bercak tanah, teduh tajuk */
  9: `if (uGndOn > 0.001) { vec3 _c0 = c, _a2, _d2, _a3, _d3; gndS(2.0, vWPos.xz / 2.2, _a2, _d2); gndS(3.0, vWPos.xz / 2.6 + 0.3, _a3, _d3);
        float _s = smoothstep(0.40, 0.70, fbm(vWPos.xz * 0.08 + 2.0)) * 0.6; vec3 _d = mix(_d2, _d3, _s);
        c = mix(c, mix(_a2, _a3, _s) * vec3(0.78, 0.82, 0.72), 0.65); c *= mix(1.0, _d.b, 0.28); bh = mix(bh, _d.r * 1.3, uGndOn); bk = mix(bk, 0.85, uGndOn); c = mix(c, _c0, max(uCel, 1.0 - uGndOn)); }`,
  /* lahan dasar (landuse): ikat SEMUA 4 lapis CC0 ambientCG (Grass004, Grass001, Ground037, Ground054) secara selektif per bobot material! */
  0: `if (uGndOn > 0.001) {
        vec3 _c0 = c; float _bh0 = bh, _rv0 = rv;
        vec3 _gRat = vec3(1.0), _sRat = vec3(1.0);
        float _gBh = bh, _gRv = 0.0, _sBh = bh, _sRv = 0.0;
        if (wGrass > 0.02) {
          vec3 _a0, _d0, _a1, _d1;
          vec2 _tu0 = vWPos.xz / 2.4;
          gndS(0.0, _tu0, _a0, _d0); gndS(1.0, _tu0 * 0.93 + 0.41, _a1, _d1);
          float _gv0 = smoothstep(0.30, 0.70, fbm(vWPos.xz * 0.021 + 11.0));
          _gRat = mix(gndRatio(_a0, 0.0), gndRatio(_a1, 1.0), _gv0);
          vec3 _dg = mix(_d0, _d1, _gv0);
          _gRat *= mix(1.0, _dg.b, 0.28);
          _gBh = _dg.r * 1.35; _gRv = (_dg.g - 0.55) * 0.16;
        }
        if (wSoil + wGravel > 0.02) {
          vec3 _a2, _d2, _a3, _d3;
          gndS(2.0, vWPos.xz / 2.3, _a2, _d2); gndS(3.0, vWPos.xz / 2.7 + 0.3, _a3, _d3);
          float _sw = wGravel / max(wSoil + wGravel, 1e-4);
          _sRat = mix(gndRatio(_a2, 2.0), gndRatio(_a3, 3.0), _sw);
          vec3 _ds = mix(_d2, _d3, _sw);
          _sRat *= mix(1.0, _ds.b, 0.28);
          _sBh = _ds.r * 1.25; _sRv = (_ds.g - 0.55) * 0.14;
        }
        float _orgW = clamp(wGrass + wSoil + wGravel, 0.0, 1.0);
        vec3 _orgRat = mix(_sRat, _gRat, wGrass / max(_orgW, 1e-4));
        float _orgBh = mix(_sBh, _gBh, wGrass / max(_orgW, 1e-4));
        float _orgRv = mix(_sRv, _gRv, wGrass / max(_orgW, 1e-4));
        vec3 _aH, _dH; gndS(3.0, vWPos.xz / 3.0, _aH, _dH);
        float _hardLum = mix(1.0, dot(gndRatio(_aH, 3.0), vec3(0.2126, 0.7152, 0.0722)), 0.42);
        c *= mix(_hardLum * vec3(1.0), _orgRat, _orgW);
        bh = mix(bh, _orgBh, _orgW * 0.72);
        rv += _orgRv * _orgW;
        c = mix(c, _c0, max(uCel, 1.0 - uGndOn)); bh = mix(_bh0, bh, uGndOn); rv = mix(_rv0, rv, uGndOn);
      }`,
};
function groundMat(kind, extra = {}) {
  const po = GND_POFF[kind];
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, ...(po ? { polygonOffset: true, polygonOffsetFactor: po[0], polygonOffsetUnits: po[1] } : {}), ...extra });
  m.userData.uni = { uPlazaC: { value: new THREE.Vector2() } };
  return patch(m, 'gnd' + kind, sh => {
    hoverable(sh);
    if (GROUND_TEX[kind]) sh.fragmentShader = rep(sh.fragmentShader, 'varying vec3 vWPos;\n', 'varying vec3 vWPos;\n' + GND_TEX_GLSL);
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
      attribute vec2 aUvW; attribute vec3 aRoad; attribute vec2 aRoad2; varying vec2 vUvW; varying vec3 vRoad; varying vec2 vRoad2;`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vUvW = aUvW; vRoad = aRoad; vRoad2 = aRoad2;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
      uniform vec2 uPlazaC; varying vec2 vUvW; varying vec3 vRoad; varying vec2 vRoad2;`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
      float wetMask = 0.0; float isRoadF = 0.0; float isOrg = 0.0; float bh = 0.0, bk = 0.0, rv = 0.0; float lampK = 1.0;
      ${GROUND_FRAG[kind]}
      ${GROUND_TEX[kind] || ''}
      vec2 muv = mapUV(vWPos);
      float gao = texture2D(uAOTex, muv).r;
      /* [TIME-OF-DAY GENANGAN / URBAN PUDDLES] Siklus kelembapan & genangan realistis Jakarta sepanjang hari (scrub-safe via uHour):
         - Subuh/Pagi (04:00-08:30): embun pagi & sisa genangan semalam memantulkan fajar
         - Siang (09:30-15:00): aspal kering hangat, hanya tepi got teduh sedikit lembap
         - Sore / Golden Hour (15:30-18:45): genangan tropis pasca-gerimis sore memantulkan langit emas-jingga
         - Malam (18:30-04:30): genangan aspal lembap memantulkan lampu PJU & pendaran neon kota */
      float puddle = 0.0, _pRim = 0.0, _pCore = 0.0, _puddleSheet = 0.0;
      float localRain = rainAt(vWPos.xz);
      float _rainWet = wetAt(vWPos.xz) * wetMask;
      if (uQualityTier >= 0.5) {
        float _todMorning = smoothstep(3.4, 5.4, uHour) * (1.0 - smoothstep(6.9, 9.4, uHour)) * 0.72;
        float _todSore    = smoothstep(15.2, 16.7, uHour) * (1.0 - smoothstep(18.5, 20.4, uHour)) * 0.86;
        float _todNight   = clamp(smoothstep(17.8, 20.0, uHour) + (1.0 - smoothstep(3.6, 5.8, uHour)), 0.0, 1.0) * 0.62;
        float _todShade   = (1.0 - gao) * 0.16;
        float _todAmt     = clamp(max(max(_todMorning, _todSore), _todNight) + _todShade, 0.0, 0.92);
        float _pNoiseA    = fbm(vWPos.xz * 0.044 + vec2(3.1, 1.7));
        float _pNoiseB    = vnoise(vWPos.xz * 0.19 - vec2(2.4, 5.1));
        float _pBasin     = _pNoiseA * 0.78 + _pNoiseB * 0.22 + isRoadF * 0.10 + (1.0 - gao) * 0.08;
        puddle            = smoothstep(0.54, 0.65, _pBasin);
        _pRim             = smoothstep(0.47, 0.59, _pBasin) * _todAmt * wetMask * (1.0 - uCel);
        _pCore            = smoothstep(0.58, 0.66, _pBasin) * _todAmt * wetMask * (1.0 - uCel);
        /* Rumput/hutan tidak membentuk cermin genangan plastik; hanya tanah gundul & perkerasan aspal/plaza yang menampung genangan! */
        _puddleSheet = clamp(max(_pCore, _rainWet * puddle * mix(0.88, 0.56, 1.0 - isRoadF)), 0.0, 1.0) * (1.0 - isOrg * 0.88) * (1.0 - uCel);
      }
      float wet = clamp(max(_rainWet, _pRim * 0.56 + _pCore * 0.88), 0.0, 1.0);
      c *= mix(1.0, mix(0.52, 0.70, isOrg), clamp(wet * 0.88 + _puddleSheet * 0.20, 0.0, 0.94));
      ${CEL_GROUND_SURFACE_GLSL}`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      /* Kontras taktil fisik per permukaan: aspal kering kasar (0.78), aspal basah (0.24..0.32), genangan beriak saat hujan aktif (0.13..0.20) & tenang pasca-hujan (0.075..0.11), rumput basah tetap matte lembap (0.56..0.68)! */
      float _wetTargetR = mix(mix(0.32, 0.22, isRoadF), 0.62, isOrg);
      roughnessFactor = mix(roughnessFactor, mix(_wetTargetR, mix(0.22, 0.54, isOrg), puddle), wet);
      roughnessFactor = mix(roughnessFactor, 0.78, isRoadF * (1.0 - wet)) + rv * (1.0 - wet);
      float _pudR = mix(0.085, 0.185, clamp(localRain * 0.95, 0.0, 1.0));
      roughnessFactor = mix(roughnessFactor, max(_pudR, isOrg * 0.48), _puddleSheet);`);
    /* Genangan & refleksi basah konservatif energi: bebas silau putih/perak saat hujan aktif, kilau hangat HANYA pasca-hujan cerah & riak PJU/lampu malam! */
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
      if (uQualityTier >= 0.5) {
      float _ovG = max(uOvercast, overcastAt(vWPos.xz));
      float _sunVisG = clamp(_sunTrans * (1.0 - clamp(localRain * 1.10, 0.0, 0.95)), 0.0, 1.0);
      float _skyOccG = skyOccAt(vWPos.xz);
      float _postRainSun = wet * _sunVisG * (1.0 - uNight);
      reflectedLight.directSpecular *= mix(1.0, mix(0.18, 1.15, _postRainSun), wet) * mix(1.0, 0.52, uNight);
      reflectedLight.indirectSpecular *= mix(1.0, mix(0.76, 1.12, _postRainSun), wet * puddle) * mix(1.0, 0.88, uNight * wet);
      vec3 _Np = normalize(normal);
      float _svG = clamp(dot(dFdx(_Np), dFdx(_Np)) + dot(dFdy(_Np), dFdy(_Np)), 0.0, 0.5);
      vec3 _Vp = normalize(vViewPosition);
      float _ndVp = clamp(dot(_Np, _Vp), 0.0, 1.0);
      float _pFres = clamp(0.025 + 0.975 * pow(1.0 - _ndVp, 4.4), 0.025, 0.90);
      if (_puddleSheet > 0.01) {
        #ifdef USE_FOG
          float _pClSh = cloudShade(vWPos);
        #else
          float _pClSh = 0.0;
        #endif
        float _lowSunP = (1.0 - smoothstep(0.14, 0.55, uSunDir.y)) * smoothstep(0.01, 0.08, uSunDir.y) * (1.0 - uMoonK) * _sunVisG;
        vec3 _pSky = mix(uSkyZenCol, uSkyHorCol, 0.45 + 0.40 * _pFres);
        _pSky = mix(_pSky, mix(uSkyHorCol, uSunCol * 0.95, 0.48), _lowSunP * 0.65);
        _pSky *= mix(1.0, 0.24, uNight) * _skyOccG * (1.0 - max(_pClSh * 0.55, _ovG * 0.48));
        float _pOpen = mix(0.32, 1.0, gao);
        reflectedLight.directDiffuse *= 1.0 - _puddleSheet * _pFres * 0.48;
        reflectedLight.indirectSpecular += _pSky * _pFres * _puddleSheet * _pOpen * (0.20 + 0.16 * isRoadF) * (1.0 - localRain * 0.22);
      }
      if ((_postRainSun > 0.02 || (_puddleSheet > 0.02 && uNight < 0.85)) && _sunVisG > 0.06) {
        vec3 _Lp = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        vec3 _Hp = normalize(_Vp + _Lp);
        float _effG = mix(38.0, 92.0, _puddleSheet) / (1.0 + 48.0 * _svG * 2.4), _gainG = (_effG + 2.0) / (mix(40.0, 94.0, _puddleSheet));
        float _shGlint = pow(max(dot(_Np, _Hp), 0.0), _effG) * _gainG * (0.35 + 0.65 * max(puddle, _puddleSheet));
        float _shSunV = _stylSh * _sunVisG;
        float _glintAmt = max(_postRainSun * isRoadF, _puddleSheet * _sunVisG * (1.0 - uNight));
        reflectedLight.directSpecular += uSunCol * (_shGlint * 0.64 + _pFres * 0.12 * _puddleSheet) * _glintAmt * _shSunV;
      }
      float _duskLampW = max(uNight, _ovG * smoothstep(15.8, 17.8, uHour) * 0.42);
      if (uQualityTier >= 0.5 && (wet + _puddleSheet) * _duskLampW > 0.01) {
        vec2 cb = normalize(uCamBack.xz + vec2(1e-5)); float rs = 0.0;
        for (int i = 0; i < 6; i++) { float d = 2.8 + float(i) * 2.8; float l = textureLod(uLampTex, mapUV(vWPos - vec3(cb.x, 0.0, cb.y) * d), 0.0).r; rs += l * l * (1.0 - float(i) / 6.0); }
        vec2 _nCell = floor(vWPos.xz / 14.0);
        float _nH = hash12(_nCell + 17.3);
        vec3 _neonC = _nH < 0.28 ? vec3(0.16, 0.85, 1.0) : _nH < 0.56 ? vec3(1.0, 0.26, 0.44) : _nH < 0.80 ? vec3(1.0, 0.70, 0.22) : vec3(0.20, 0.92, 0.62);
        float _nStreak = smoothstep(0.32, 0.86, sin(dot(vWPos.xz, vec2(cb.y, -cb.x)) * 0.55 + _nH * 6.28)) * smoothstep(0.12, 0.60, textureLod(uLampTex, muv, 2.0).r);
        float _nwK = max(wet * mix(0.28, 0.95, puddle), _puddleSheet * 1.10) * (1.0 - isOrg * 0.80);
        reflectedLight.indirectSpecular += (vec3(1.0, 0.74, 0.40) * rs * 0.52 + _neonC * _nStreak * 0.34 * isRoadF) * _nwK * _duskLampW;
      }
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uQualityTier >= 0.5) {
      float bfade = 1.0 - smoothstep(0.03, 0.22, max(fwidth(vWPos.x), fwidth(vWPos.z))); vec2 dBh = clamp(vec2(dFdx(bh), dFdy(bh)), vec2(-0.35), vec2(0.35)); vec3 _bN = bumpN(-vViewPosition, normal, dBh * bk * bfade * (1.0 - max(wet * 0.55, _puddleSheet * 0.90) * (1.0 - isOrg * 0.75)) * (1.0 - uCel * 0.90), faceDirection); if (bk > 0.0) normal = _bN;
      if ((_puddleSheet > 0.02 || (localRain > 0.06 && wet > 0.15)) && isOrg < 0.5 && bfade > 0.02) {
        float _pRip = (sin(vWPos.x * 1.8 + uTime * 1.6) * cos(vWPos.z * 1.7 - uTime * 1.3)) * 0.014 * _puddleSheet;
        float _drpX = 0.0, _drpZ = 0.0;
        if (localRain > 0.05) {
          vec2 _g1 = fract(vWPos.xz * 0.55) - 0.5, _g2 = fract(vWPos.xz * 0.83 + vec2(0.37, 0.61)) - 0.5;
          float _d1 = length(_g1), _d2 = length(_g2);
          float _r1 = sin(_d1 * 40.0 - uTime * 14.0) * smoothstep(0.46, 0.05, _d1);
          float _r2 = sin(_d2 * 36.0 - uTime * 11.5 + 2.3) * smoothstep(0.46, 0.05, _d2);
          float _rAmp = clamp(localRain, 0.0, 1.1) * max(_puddleSheet, wet * 0.45) * 0.055;
          _drpX = (_r1 * _g1.x / max(_d1, 0.04) + _r2 * _g2.x / max(_d2, 0.04)) * _rAmp;
          _drpZ = (_r1 * _g1.y / max(_d1, 0.04) + _r2 * _g2.y / max(_d2, 0.04)) * _rAmp;
        }
        normal = normalize(normal + (viewMatrix * vec4((_pRip + _drpX) * bfade, 0.0, (-_pRip * 0.8 + _drpZ) * bfade, 0.0)).xyz);
      }
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      // [MALAM STAGED PJU] Genangan cahaya PJU di aspal & trotoar tersinkron sirkit feeder + pemanasan lampu sodium (scrub-safe via uHour)!
      if (uQualityTier >= 0.5) {
        float _gTier = vRoad.x >= 10.5 ? 0.0 : (vRoad.x >= 5.5 || isRoadF > 0.5 ? 0.5 : 1.0);
        vec2 _pjuG = pjuCircuitState(vWPos.xz, uHour, _gTier);
        if (_pjuG.x > 0.005) {
          float lamp = texture2D(uLampTex, muv).r, lampW = texture2D(uLampTex, muv, 4.0).r;
          vec3 _cTol  = vec3(0.95, 0.94, 0.90);
          vec3 _cArt  = mix(vec3(1.0, 0.34, 0.08), vec3(1.0, 0.72, 0.38), _pjuG.y);
          vec3 _cKamp = vec3(1.0, 0.74, 0.40);
          vec3 lcol = _gTier < 0.25 ? _cTol : (_gTier < 0.75 ? _cArt : _cKamp);
          float poolCore = smoothstep(0.18, 0.85, lamp) * lamp;
          float lampUse = mix(poolCore * 3.3 + lampW * 0.95, floor(clamp(lamp * 1.25, 0.0, 1.0) * 3.0) / 3.0 * 2.1 + step(0.22, lampW) * 0.55, uCel);
          totalEmissiveRadiance += lcol * _pjuG.x * (diffuseColor.rgb * lampK * lampUse * (1.0 + wet * 0.48) + poolCore * (0.07 + wet * 0.18) * isRoadF);
        }
      }`);
  });
}
const fillAttr = (g, name, size, val) => { const n = g.attributes.position.count, a = new Float32Array(n * size); for (let i = 0; i < n; i++) a.set(val, i * size); g.setAttribute(name, new THREE.BufferAttribute(a, size)); };
const groundAttrs = (g, id = -1, wType = 0, wExtra = 0) => { fillAttr(g, 'aUvW', 2, [0, 0]); fillAttr(g, 'aRoad', 3, [1, 1, wType]); fillAttr(g, 'aRoad2', 2, [0, wExtra]); setMeta(g, id); return g; };
function flatPoly(rings, y, id, wType = 0, wExtra = 0) {
  const sh = new THREE.Shape(rings[0].map(p => new THREE.Vector2(p[0], -p[1])));
  rings.slice(1).forEach(h => sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], -p[1])))));
  const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); g.deleteAttribute('uv'); return groundAttrs(g, id, wType, wExtra);
}
function subdividedFlatPoly(rings, yOff, id, wType = 0, wExtra = 0) {
  const sh = new THREE.Shape(rings[0].map(p => new THREE.Vector2(p[0], -p[1])));
  rings.slice(1).forEach(h => sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], -p[1])))));
  let g = new THREE.ShapeGeometry(sh);
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  const pa0 = g.attributes.position.array;
  const idx0 = g.index ? Array.from(g.index.array) : Array.from({ length: pa0.length / 3 }, (_, i) => i);
  const verts = [];
  for (let i = 0; i < pa0.length; i += 3) verts.push([pa0[i], pa0[i + 1], pa0[i + 2]]);
  let tris = idx0;
  for (let pass = 0; pass < 4; pass++) {
    let maxEdge2 = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = verts[tris[t]], b = verts[tris[t + 1]], c = verts[tris[t + 2]];
      const d0 = (b[0] - a[0]) ** 2 + (b[2] - a[2]) ** 2;
      const d1 = (c[0] - b[0]) ** 2 + (c[2] - b[2]) ** 2;
      const d2 = (a[0] - c[0]) ** 2 + (a[2] - c[2]) ** 2;
      if (d0 > maxEdge2) maxEdge2 = d0;
      if (d1 > maxEdge2) maxEdge2 = d1;
      if (d2 > maxEdge2) maxEdge2 = d2;
    }
    if (maxEdge2 <= 26 * 26 || (tris.length / 3) * 4 > 5500) break;
    const midCache = new Map();
    const getMid = (ia, ib) => {
      const k = ia < ib ? (ia + '_' + ib) : (ib + '_' + ia);
      let m = midCache.get(k);
      if (m !== undefined) return m;
      const va = verts[ia], vb = verts[ib];
      m = verts.length;
      verts.push([(va[0] + vb[0]) * 0.5, (va[1] + vb[1]) * 0.5, (va[2] + vb[2]) * 0.5]);
      midCache.set(k, m);
      return m;
    };
    const nextTris = [];
    for (let t = 0; t < tris.length; t += 3) {
      const i0 = tris[t], i1 = tris[t + 1], i2 = tris[t + 2];
      const m01 = getMid(i0, i1), m12 = getMid(i1, i2), m20 = getMid(i2, i0);
      nextTris.push(i0, m01, m20, m01, i1, m12, m20, m12, i2, m01, m12, m20);
    }
    tris = nextTris;
  }
  const posArr = new Float32Array(verts.length * 3);
  for (let i = 0; i < verts.length; i++) {
    const vx = verts[i][0], vz = verts[i][2];
    posArr[i * 3] = vx;
    posArr[i * 3 + 1] = yOff + terrainH(vx, vz);
    posArr[i * 3 + 2] = vz;
  }
  g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  out.setIndex(tris);
  out.computeVertexNormals();
  return groundAttrs(out, id, wType, wExtra);
}
// pita jalan: y bisa naik (jembatan) dengan ramp mulus, lebar kontinu wfn(s), & normal miter nOvr di simpul sambungan!
function ribbon(pl, w, y, road, road2, id, yfn, wfn, nOvr) {
  const N = nOvr || pl.normals(), P = [], UV = [], RD = [], R2 = [], M = [], idx = [];
  pl.p.forEach((p, i) => {
    const n = N[i], wi = wfn ? wfn(pl.c[i]) : w, yy = yfn ? yfn(pl.c[i]) : y;
    P.push(p[0] + n[0] * wi / 2, yy, p[1] + n[1] * wi / 2, p[0] - n[0] * wi / 2, yy, p[1] - n[1] * wi / 2);
    UV.push(pl.c[i], 1, pl.c[i], 0);
    RD.push(wi, road[1], road[2], wi, road[1], road[2]);
    R2.push(...road2, ...road2); M.push(id, 0, -1, 0, id, 0, -1, 0);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aUvW', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aRoad', new THREE.Float32BufferAttribute(RD, 3)); g.setAttribute('aRoad2', new THREE.Float32BufferAttribute(R2, 2));
  g.setAttribute('aMeta', new THREE.Float32BufferAttribute(M, 4));
  const pa = g.attributes.position;
  if (idx.length) { const a = new THREE.Vector3().fromBufferAttribute(pa, idx[0]), b = new THREE.Vector3().fromBufferAttribute(pa, idx[1]), c = new THREE.Vector3().fromBufferAttribute(pa, idx[2]);
    if (b.sub(a).cross(c.sub(a)).y < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; }
  g.setIndex(idx); const nn = new Float32Array(P.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  return g;
}
/* pengelompokan per chunk spasial: culling frustum + raycast lebih murah */
const CH = 420, chunkKey = (x, z) => Math.floor((x - SX0) / CH) + ',' + Math.floor((z - SZ0) / CH);
class Buckets { constructor() { this.m = new Map(); } add(k, g) { if (!this.m.has(k)) this.m.set(k, []); this.m.get(k).push(g); }
  flush(mat, opts = {}) { const out = []; for (const [k, gs] of this.m) { const g = mergeGeometries(gs); if (!g) continue; ctx.sanitizeGeometry(g); g.computeBoundingSphere(); attachCpuDropOnUpload(g, !!opts.keepForPicking); const m = new THREE.Mesh(g, mat);
    m.receiveShadow = opts.receive !== false; m.castShadow = !!opts.cast; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); out.push(m); gs.forEach(x => x.dispose()); } return out; } }

/* ================================================================
   MEMBANGUN DUNIA DARI DATA
   ================================================================ */
const PICK = [], REFL_HIDE = [], WATER_MESHES = [];
loaderSet('Menyusun slab…', 0.12); await tick0();
const slabDepth = 26;
{
  /* Slab geologis tanpa tutup atas (y=-1.2) agar ruang bawah tanah (Underpass Tomang y=-4.2 m) 100% terbuka bebas tanpa langit-langit palsu! */
  const rawBox = new THREE.BoxGeometry(SW, slabDepth, SD).toNonIndexed();
  rawBox.deleteAttribute('uv');
  const bp = rawBox.attributes.position.array, bn = rawBox.attributes.normal.array, fP = [], fN = [];
  for (let i = 0; i < bp.length; i += 9) {
    if (bn[i + 1] > 0.5 && bn[i + 4] > 0.5 && bn[i + 7] > 0.5) continue; // buang 2 segitiga tutup atas
    for (let k = 0; k < 9; k++) { fP.push(bp[i + k]); fN.push(bn[i + k]); }
  }
  const openBoxG = new THREE.BufferGeometry();
  openBoxG.setAttribute('position', new THREE.Float32BufferAttribute(fP, 3));
  openBoxG.setAttribute('normal', new THREE.Float32BufferAttribute(fN, 3));
  let minEdgeY = 0;
  for (let i = 0; i <= 8; i++) {
    const u = i / 8, wx = SX0 + SW * u, wz = SZ0 + SD * u;
    minEdgeY = Math.min(minEdgeY, terrainH(wx, SZ0), terrainH(wx, SZ1), terrainH(SX0, wz), terrainH(SX1, wz));
  }
  const box = new THREE.Mesh(groundAttrs(openBoxG), groundMat(6));
  box.position.set((SX0 + SX1) / 2, -slabDepth / 2 + Math.min(-1.2, minEdgeY - 0.5), (SZ0 + SZ1) / 2); box.receiveShadow = true; scene.add(box);
  REFL_HIDE.push(box);
  const underpassHoles = [];
  const holeBounds = underpassHoles.map(pts => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [px, pz] of pts) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (pz < z0) z0 = pz; if (pz > z1) z1 = pz; }
    return { pts, x0, x1, z0, z1 };
  });
  const baseGroundMat = groundMat(0);
  const EPS_N = 2.0;
  /* Adaptif per chunk 420m: N_SUB=64 (6.56m) untuk chunk berkanal/waduk terukir, N_SUB=32 (13.1m) untuk taman berkontur, N_SUB=16 (26.25m) untuk blok padat datar! */
  const pickChunkSub = (x0, x1, z0, z1) => {
    if (terrain.mode === 'flat') return 16;
    if (ctx.CFG?.quality === 'lite') return 16;
    let hasCarve = false, hasRelief = false;
    const S = 10, pad = 16;
    const px0 = x0 - pad, px1 = x1 + pad, pz0 = z0 - pad, pz1 = z1 + pad;
    for (let j = 0; j <= S; j++) {
      const wz = pz0 + (pz1 - pz0) * (j / S);
      for (let i = 0; i <= S; i++) {
        const wx = px0 + (px1 - px0) * (i / S);
        const cv = terrain.getHydroCarve(wx, wz);
        if (cv < -0.05) { hasCarve = true; break; }
        if (!hasRelief && Math.abs(terrainH(wx, wz)) > 0.04) hasRelief = true;
      }
      if (hasCarve) break;
    }
    return hasCarve ? 64 : (hasRelief ? 32 : 16);
  };
  for (let x0 = SX0; x0 < SX1; x0 += CH) {
    const x1 = Math.min(SX1, x0 + CH);
    for (let z0 = SZ0; z0 < SZ1; z0 += CH) {
      const z1 = Math.min(SZ1, z0 + CH);
      const hitHoles = [];
      for (let hi = 0; hi < holeBounds.length; hi++) {
        const hb = holeBounds[hi];
        if (!(hb.x1 < x0 - 1 || hb.x0 > x1 + 1 || hb.z1 < z0 - 1 || hb.z0 > z1 + 1)) hitHoles.push(hb.pts);
      }
      if (hitHoles.length) {
        const chunkOuter = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
        const m = new THREE.Mesh(flatPoly([chunkOuter, ...hitHoles], 0, -1), baseGroundMat);
        m.receiveShadow = true; m.castShadow = false; m.frustumCulled = true;
        scene.add(m);
        continue;
      }
      const N_SUB = pickChunkSub(x0, x1, z0, z1);
      const vN = (N_SUB + 1) * (N_SUB + 1);
      const pos = new Float32Array(vN * 3);
      const nrm = new Float32Array(vN * 3);
      const idx = [];
      let p = 0;
      for (let j = 0; j <= N_SUB; j++) {
        const wz = z0 + (z1 - z0) * (j / N_SUB);
        for (let i = 0; i <= N_SUB; i++) {
          const wx = x0 + (x1 - x0) * (i / N_SUB);
          const wy = terrainH(wx, wz);
          pos[p] = wx; pos[p + 1] = wy; pos[p + 2] = wz;
          const hx0 = terrainH(wx - EPS_N, wz), hx1 = terrainH(wx + EPS_N, wz);
          const hz0 = terrainH(wx, wz - EPS_N), hz1 = terrainH(wx, wz + EPS_N);
          let nx = (hx0 - hx1) / (2 * EPS_N), ny = 1.0, nz = (hz0 - hz1) / (2 * EPS_N);
          const nl = Math.hypot(nx, ny, nz) || 1;
          nrm[p] = nx / nl; nrm[p + 1] = ny / nl; nrm[p + 2] = nz / nl;
          p += 3;
        }
      }
      const stride = N_SUB + 1;
      for (let j = 0; j < N_SUB; j++) {
        for (let i = 0; i < N_SUB; i++) {
          const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setIndex(idx);
      groundAttrs(g, -1);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, baseGroundMat);
      m.receiveShadow = true; m.castShadow = false; m.frustumCulled = true;
      scene.add(m);
    }
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const cx = cv.getContext('2d');
  const gr = cx.createRadialGradient(64, 64, 20, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(SW * 1.5, SD * 1.35).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, fog: false }));
  sh.position.set((SX0 + SX1) / 2, -slabDepth - 6, (SZ0 + SZ1) / 2); scene.add(sh);
  REFL_HIDE.push(sh);
}

/* ---------- area (taman, rumput, hutan kota, lapangan, parkir, paving, air) ---------- */
loaderSet('Area hijau dan air…', 0.18); await tick0();
const AREA_KIND = { pk: [1, 0.12], gd: [1, 0.12], gr: [1, 0.11], rg: [1, 0.12], fo: [9, 0.13], sc: [9, 0.13], pi: [7, 0.13], pa: [8, 0.1], pv: [3, 0.1], pf: [3, 0.9] };
const AREA_LBL = { pk: 'Taman', gd: 'Taman', gr: 'Rumput', rg: 'Ruang rekreasi', fo: 'Hutan kota', sc: 'Semak', pi: 'Lapangan olahraga', pa: 'Parkir', pv: 'Area pejalan kaki', pf: 'Peron', wa: 'Badan air' };
const GREEN = [], NON_GREEN = [], WATERP = [];
const ISTANA_BOUND = [];
const ISTANA_PLAZAS = [];
const MA_BOUND = [];
const MA_PLAZAS = [];
const _waterRawMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 1.2 });
_waterRawMat.defines = { WATER_STABLE_SH: '' };
const waterMat = patch(_waterRawMat, 'water4', sh => {
  hoverable(sh);
  sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
    attribute vec2 aUvW; attribute vec3 aRoad; attribute vec2 aRoad2;
    varying vec2 vWUv; varying vec3 vWRoad; varying vec2 vWRoad2;`);
  sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
    vWUv = aUvW; vWRoad = aRoad; vWRoad2 = aRoad2;`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
    varying vec2 vWUv; varying vec3 vWRoad; varying vec2 vWRoad2;`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
    /* [WATER ENGINE 4.0 — 4 BIOMA AIR JAKARTA + EXPOSURE FISIK TERKALIBRASI + FULL WORLD & TIME-OF-DAY COUPLING]
       wType (disimpan di vWRoad.z, atau otomatis 3 untuk air mancur landmark elevated y > 0.28 m):
         0 = Sungai & Kanal Kota (BKB, Ciliwung, Cideng, Grogol, Krukut): hijau-zaitun-slate sedimen tropis + arus hilir
         1 = Waduk & Danau Besar (Danau Senayan Park, Waduk Melati, Waduk Setiabudi): teal-emerald dalam + garis hembusan angin
         2 = Kolam Taman & Situ Teduh (Situ Lembang, Kolam Trembesi, Hutan Kota GBK): hijau-botani gelap tenang bak cermin tajuk
         3 = Kolam Arsitektural & Air Mancur (Bundaran HI, Pesona Monas, Patung Kuda, Istana, Plaza): toska-biru jernih + kaustik + uplight malam */
    float _wType = vWPos.y > 0.28 ? 3.0 : floor(vWRoad.z + 0.5);
    float _isRivRib = step(0.5, vWRoad2.y) * step(_wType, 0.5);
    float _isRiver  = 1.0 - step(0.5, _wType);
    float _isLake   = step(0.5, _wType) * (1.0 - step(1.5, _wType));
    float _isPond   = step(1.5, _wType) * (1.0 - step(2.5, _wType));
    float _isFount  = step(2.5, _wType);
    float _aoW = texture2D(uAOTex, mapUV(vWPos)).r;
    float _dBank = _isRivRib > 0.5 ? clamp(min(vWUv.y, 1.0 - vWUv.y) * 2.0, 0.0, 1.0) : clamp(smoothstep(0.18, 0.92, _aoW), 0.0, 1.0);
    float _depthK = smoothstep(0.05, 0.82, _dBank);
    float _flowPat = _isRivRib > 0.5
      ? vnoise(vec2(vWUv.x * 0.085 - uTime * 0.14, vWUv.y * max(vWRoad.x, 6.0) * 0.24))
      : vnoise(vWPos.xz * 0.055 + vec2(-uTime * 0.06, uTime * 0.04));
    float _macroVar = vnoise(vWPos.xz * 0.018 + vec2(uTime * 0.014, -uTime * 0.011)) * 0.65 + vnoise(vWPos.xz * 0.045) * 0.35;
    /* Albedo linear fisik terkalibrasi untuk sun.intensity = 6.85..8.10 (NOL air neon/overexposed!):
       directDiffuse di siang hari ~ 2.0x albedo linear -> rentang 0.006..0.085 linear duduk manis di AgX! */
    vec3 _cRiv   = mix(vec3(0.028, 0.044, 0.031) * (0.86 + 0.28 * _flowPat), vec3(0.008, 0.025, 0.026) * (0.90 + 0.20 * _macroVar), _depthK);
    vec3 _cLake  = mix(vec3(0.018, 0.046, 0.048), vec3(0.005, 0.020, 0.036), 0.32 + 0.52 * _depthK * (0.72 + 0.28 * _macroVar));
    vec3 _cPond  = mix(vec3(0.014, 0.042, 0.028), vec3(0.005, 0.024, 0.021), 0.35 + 0.45 * _macroVar);
    vec3 _cFount = mix(vec3(0.022, 0.088, 0.118), vec3(0.009, 0.048, 0.082), 0.28 + 0.44 * _macroVar);
    vec3 _wBody = _cRiv * _isRiver + _cLake * _isLake + _cPond * _isPond + _cFount * _isFount;
    /* Gelapkan tepi dekat turap/dinding/pohon secara alami (contact shoreline absorption) */
    float _shoreAO = mix(mix(0.54, 1.0, smoothstep(0.0, 0.22, _dBank)), 0.72 + 0.28 * _aoW, 1.0 - _isRivRib);
    /* Busa sangat halus hanya di bibir turap sungai & arus tipis (tidak pernah jadi garis putih kapur!) */
    float _foamN = vnoise(vec2(vWUv.x * 0.52 - uTime * 0.65, vWUv.y * 4.2)) * 0.60 + vnoise(vWPos.xz * 1.35 - uTime * 0.30) * 0.40;
    float _edgeFoam = _isRivRib * (1.0 - smoothstep(0.0, 0.09, _dBank)) * smoothstep(0.56, 0.86, _foamN) * 0.11 * (1.0 - uCel * 0.55);
    float _currLine = _isRiver * smoothstep(0.62, 0.90, _flowPat) * 0.014 * (1.0 - uNight * 0.75);
    diffuseColor.rgb = _wBody * _shoreAO + vec3(0.22, 0.26, 0.25) * _edgeFoam + vec3(0.04, 0.08, 0.08) * _currLine;`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    vec2 WW = windAt(vWPos.xz, uTime); float ws = length(WW); vec2 wd = WW / max(ws, 1e-3);
    float fp = fwidth(vWPos.x) + fwidth(vWPos.z);
    float wg = gustAt(vWPos.xz, uTime);
    float _calmK = _isPond > 0.5 ? 0.45 : (_isFount > 0.5 ? 0.58 : (_isLake > 0.5 ? 1.08 : 0.92));
    float E = clamp((ws + length(pushAt(vWPos.xz)) * 0.8) / max(uWind.z, 0.2) * (0.36 + 0.64 * wg), 0.10, 1.45) * (0.72 + 0.28 * vnoise(vWPos.xz * 0.032 - wd * uTime * 0.30));
    float cap = clamp(E * 0.65 * _calmK, 0.0, 1.0);
    float locRainW = clamp(rainAt(vWPos.xz) * 1.25, 0.0, 1.35);
    float _nearAA = 1.0 - smoothstep(0.22, 1.10, fp);
    float _farMix = smoothstep(0.24, 1.40, fp);
    vec2 _wUv1 = _isRivRib > 0.5
      ? vec2(vWUv.x * 0.062 - uTime * 0.098, vWUv.y * max(vWRoad.x, 5.0) * 0.062) - wd * uTime * 0.015
      : (_isRiver > 0.5 ? (vWPos.xz * 0.062 + vec2(-uTime * 0.070, uTime * 0.048)) : (vWPos.xz * 0.050 - wd * uTime * 0.052));
    vec2 _wUv2 = mat2(0.819, -0.574, 0.574, 0.819) * (vWPos.xz * 0.108) - wd * uTime * 0.078 + vec2(0.37, 0.61);
    vec2 _wUv3 = vWPos.xz * 0.24 + vec2(uTime * 0.12, -uTime * 0.09);
    vec2 _wUvFarA = vWPos.xz * 0.015 - wd * uTime * 0.022;
    vec2 _wUvFarB = mat2(0.766, -0.643, 0.643, 0.766) * (vWPos.xz * 0.026) + wd * uTime * 0.018 + vec2(0.19, 0.73);
    vec4 _wt1 = texture2D(uWaterNormTex, _wUv1);
    vec4 _wt2 = texture2D(uWaterNormTex, _wUv2);
    vec4 _wt3 = texture2D(uWaterNormTex, _wUv3);
    vec4 _wtFA = texture2D(uWaterNormTex, _wUvFarA);
    vec4 _wtFB = texture2D(uWaterNormTex, _wUvFarB);
    float _wAmpNear = (0.14 + 0.11 * cap + 0.07 * locRainW) * _calmK * (0.25 + 0.75 * _nearAA);
    float _wAmpFar  = (mix(0.16, 0.22, _isLake) + 0.09 * cap) * _calmK * (0.38 + 0.62 * _farMix);
    vec2 _nearSlope = (_wt1.rg * 2.0 - 1.0) * _wAmpNear
                    + (_wt2.rg * 2.0 - 1.0) * (_wAmpNear * 0.74)
                    + (_wt3.rg * 2.0 - 1.0) * (_wAmpNear * 0.38 * _nearAA);
    vec2 _farSlope  = (_wtFA.rg * 2.0 - 1.0) * _wAmpFar
                    + (_wtFB.rg * 2.0 - 1.0) * (_wAmpFar * 0.68);
    vec3 _wn1 = normalize(vec3(_nearSlope, 1.0));
    vec3 _wn2 = normalize(vec3(_farSlope, 1.0));
    vec3 _tR = _wn1 + vec3(0.0, 0.0, 1.0);
    vec3 _uR = _wn2 * vec3(-1.0, -1.0, 1.0);
    vec3 _rnm = normalize(_tR * (dot(_tR, _uR) / max(_tR.z, 1e-4)) - _uR);
    float rN1 = _rnm.x, rN2 = _rnm.y;
    float _crestK = clamp(mix((_wt1.a + _wt2.a) * 0.5, (_wtFA.a + _wtFB.a) * 0.5, _farMix * 0.62), 0.0, 1.0);
    /* Riak konsentris lembut khusus kolam air mancur (wType 3) */
    float _fRing = 0.0;
    if (_isFount > 0.5 && _nearAA > 0.05) {
      vec2 _fc = fract(vWPos.xz * 0.14) - 0.5;
      _fRing = sin(length(_fc) * 28.0 - uTime * 5.2) * smoothstep(0.46, 0.06, length(_fc)) * 0.032 * _nearAA;
    }
    /* Cincin rintik hujan multi-fase saat hujan */
    vec2 _rc1 = fract(vWPos.xz * 0.48) - 0.5, _rc2 = fract(vWPos.xz * 0.71 + 0.37) - 0.5;
    float rain = locRainW * (0.55 * sin(length(_rc1) * 38.0 - uTime * 13.0) * smoothstep(0.48, 0.08, length(_rc1)) + 0.45 * sin(length(_rc2) * 34.0 - uTime * 11.0 + 2.1) * smoothstep(0.48, 0.08, length(_rc2)));
    float rainAA = 1.0 - smoothstep(0.20, 0.76, fp);
    float _rSlpX = _rnm.x * 0.42 + (0.055 * rain * rainAA) + _fRing;
    float _rSlpZ = _rnm.y * 0.42 + (0.038 * rain * rainAA) - _fRing * 0.8;
    normal = normalize(normal + (viewMatrix * vec4(_rSlpX, 0.0, _rSlpZ, 0.0)).xyz);
    /* Kekasaran spesifik bioma: sungai lebih pekat/keruh (0.11..0.22), danau berpola cat's-paw angin (0.045..0.15), kolam taman cermin tenang (0.038..0.08), air mancur bersih (0.035..0.07) */
    float _catPaw = _isLake * smoothstep(0.28, 0.86, wg * (0.55 + 0.45 * vnoise(vWPos.xz * 0.025 - wd * uTime * 0.18)));
    float _baseR = 0.115 * _isRiver + (0.048 + 0.072 * _catPaw) * _isLake + 0.040 * _isPond + 0.036 * _isFount;
    roughnessFactor = clamp(_baseR + 0.038 * E * _calmK + 0.095 * locRainW + _farMix * 0.028, 0.032, 0.32);
    ${CEL_WATER_GLSL}`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
    #if defined( RE_IndirectSpecular )
    /* Redam PMREM bawaan agar TIDAK menumpuk / memutihkan air; pantulan langit & lingkungan dikendalikan penuh secara fisik di bawah! */
    radiance *= 0.14 * (1.0 - uCel * 0.55);
    #endif`);
  sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
    { /* [WATER ENGINE 4.0 — TRUE EXPOSURE + SHADOW/CLOUD/SKYLINE/CANOPY/TIME-OF-DAY INTER-RELATIONSHIP] */
      vec3 _Vw = normalize(vViewPosition), _Nw = normalize(normal), _Lw = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
      vec3 _Hw = normalize(_Vw + _Lw);
      float _ndV = clamp(dot(_Nw, _Vw), 0.0, 1.0);
      float _ndH = max(dot(_Nw, _Hw), 0.0);
      /* True physical water Fresnel (F0 = 0.02, pangkat 5): pandang atas lihat kedalaman air gelap kaya, puncak gelombang & sudut miring pantulkan langit! */
      float _fresW = clamp(0.02 + 0.98 * pow(1.0 - _ndV, 5.0), 0.02, 0.90);
      #ifdef USE_FOG
        float _clShW = cloudShade(vWPos);
      #else
        float _clShW = 0.0;
      #endif
      float _ovW = max(uOvercast, overcastAt(vWPos.xz));
      float _wSunVis = _stylSh * _sunTrans * (1.0 - _clShW * 0.55);
      vec3 _Vworld = isOrthographic ? uCamBack : normalize(cameraPosition - vWPos);
      vec3 _Nworld = normalize(vec3(_rSlpX * 2.2, 1.0, _rSlpZ * 2.2));
      vec3 _Rworld = reflect(-_Vworld, _Nworld);
      vec2 _rDir = normalize(_Rworld.xz + vec2(1e-5));
      float _dayK = (1.0 - uNight) * smoothstep(0.01, 0.14, uSunDir.y);
      float _lowSunW = (1.0 - smoothstep(0.10, 0.50, uSunDir.y)) * smoothstep(0.005, 0.08, uSunDir.y) * (1.0 - uMoonK) * (1.0 - _ovW * 0.82);
      /* Energi pencahayaan langit terikat 1:1 ke dunia nyata (mendung lokal + awan badai -> air ikut meredup moody, nol menyala!) */
      float _skyLumScale = mix(0.28, 0.13, _ovW) * (1.0 - _clShW * 0.42) * mix(1.0, 0.32, uNight);
      float _sunAlign = pow(max(dot(normalize(_Rworld), normalize(uSunDir)), 0.0), 2.6);
      vec3 _skyZen = uSkyZenCol * _skyLumScale;
      vec3 _skyHor = uSkyHorCol * _skyLumScale;
      vec3 _skyMirr = mix(_skyZen, _skyHor, 0.30 + 0.55 * _fresW);
      /* Sore / Pagi: sisi gelombang menghadap matahari memantulkan emas-tembaga hangat, sisi belakang memantulkan zenit kobalt dalam! */
      vec3 _warmMirr = mix(vec3(0.42, 0.21, 0.08), uSunCol * 0.26, 0.50);
      _skyMirr = mix(_skyMirr, _warmMirr, _lowSunW * (0.22 + 0.65 * _sunAlign));
      _skyMirr = mix(_skyMirr, vec3(0.014, 0.026, 0.055), uNight * 0.80);
      /* Inter-relasi dunia nyata: pantulan siluet gedung (2-tap uHeightTex) + pantulan tajuk hijau taman (uGreenBlur)! */
      vec4 _hNear = textureLod(uHeightTex, mapUV(vWPos + vec3(_rDir.x * 16.0, 0.0, _rDir.y * 16.0)), 0.0);
      vec4 _hMid  = textureLod(uHeightTex, mapUV(vWPos + vec3(_rDir.x * 40.0, 0.0, _rDir.y * 40.0)), 0.0);
      float _bldgRefl = clamp((1.0 - min(_hNear.b, _hMid.b * 1.04)) * 1.35, 0.0, 0.85) * (1.0 - uCel);
      float _greenRefl = textureLod(uGreenBlur, mapUV(vWPos + vec3(_rDir.x * 12.0, 0.0, _rDir.y * 12.0)), 1.0).r * (1.0 - _bldgRefl * 0.65);
      /* Bayangan gedung/jembatan di atas air (_stylSh) juga meredupkan pantulan langit lokal & memberi kontras tegas! */
      float _shReflDamp = mix(0.58, 1.0, _wSunVis);
      vec3 _canopyCol = mix(vec3(0.015, 0.042, 0.020), vec3(0.004, 0.012, 0.010), uNight) * (0.55 + 0.45 * _wSunVis);
      vec3 _bldgDarkCol = mix(vec3(0.018, 0.024, 0.032), vec3(0.008, 0.012, 0.022), uNight);
      vec3 _envRefl = mix(_skyMirr * _shReflDamp, _canopyCol, _greenRefl * mix(0.28, 0.62, _isPond + _isLake * 0.55));
      _envRefl = mix(_envRefl, _bldgDarkCol, _bldgRefl * 0.72);
      float _waveMod = mix(0.72 + 0.52 * _crestK, 0.80 + 0.36 * _crestK, _isRiver);
      /* Kaustik matahari HANYA di air jernih (air mancur & tepi kolam taman) dan 100% digerbang bayangan nyata + awan! */
      float _cAA = 1.0 - smoothstep(0.18, 0.75, fp);
      if (_cAA > 0.01 && (_isFount + _isPond * 0.45) > 0.05 && _wSunVis > 0.04 && uNight < 0.80) {
        vec2 _cw1 = vWPos.xz * 0.52 + vec2(uTime * 0.30, -uTime * 0.22) + _rnm.xy * 1.4;
        vec2 _cw2 = vWPos.xz * 0.78 * mat2(0.8, -0.6, 0.6, 0.8) + vec2(-uTime * 0.24, uTime * 0.32);
        float _ca1 = 1.0 - abs(sin(_cw1.x + sin(_cw1.y * 1.3 + uTime * 0.7)) * cos(_cw1.y + cos(_cw1.x * 1.2 - uTime * 0.6)));
        float _ca2 = 1.0 - abs(sin(_cw2.x + cos(_cw2.y * 1.4 - uTime * 0.8)) * cos(_cw2.y + sin(_cw2.x * 1.1 + uTime * 0.5)));
        float _caust = pow(clamp(_ca1 * _ca2, 0.0, 1.0), 3.0);
        vec3 _caCol = mix(vec3(0.04, 0.11, 0.09), vec3(0.08, 0.22, 0.26), _isFount);
        reflectedLight.directDiffuse += _caCol * _caust * _wSunVis * _cAA * (1.0 - uNight) * (1.0 - uOvercast * 0.75) * (1.0 - uCel * 0.6);
      }
      /* Malam hari: pendaran lampu PJU sirkit feeder + pantulan jendela menara tinggi di tepi kali/danau + uplight dasar kolam air mancur! */
      vec3 _nightWaterGlow = vec3(0.0);
      if (uNight > 0.01) {
        vec2 _wPju = pjuCircuitState(vWPos.xz, uHour, 0.5);
        float _wLamp0 = textureLod(uLampTex, mapUV(vWPos + vec3(_rDir.x * 8.0, 0.0, _rDir.y * 8.0)), 0.0).r;
        float _wLamp1 = textureLod(uLampTex, mapUV(vWPos + vec3(_rDir.x * 22.0, 0.0, _rDir.y * 22.0)), 1.0).r;
        float _shimmer = smoothstep(0.24, 0.82, _crestK);
        vec3 _wLCol = mix(vec3(0.95, 0.38, 0.10), vec3(1.05, 0.68, 0.32), _wPju.y);
        _nightWaterGlow += _wLCol * (_wLamp0 * 0.38 + _wLamp1 * 0.24) * (0.45 + 0.85 * _shimmer) * _wPju.x * (0.35 + 0.65 * _fresW);
        /* Pantulan cahaya jendela gedung tinggi (>18m) di tepi kanal/waduk/danau */
        float _tallBank = smoothstep(18.0, 75.0, max(_hNear.r, _hMid.r));
        float _winRip = smoothstep(0.38, 0.85, vnoise(vWPos.xz * vec2(0.45, 0.18) + vec2(uTime * 0.25, -uTime * 0.18)));
        _nightWaterGlow += vec3(0.75, 0.64, 0.48) * _tallBank * _winRip * (0.04 + 0.10 * _fresW) * uNight;
        /* Uplight bawah air halus khusus kolam air mancur arsitektural (Bundaran HI, Pesona Monas, Istana, Lapangan Banteng) */
        if (_isFount > 0.5) {
          _nightWaterGlow += vec3(0.04, 0.15, 0.20) * (0.55 + 0.45 * _crestK) * uNight;
        }
      }
      /* Skala refleksi per bioma: sungai kalem (0.55x), danau & kolam taman jernih (1.0x), air mancur (0.90x) */
      float _bioReflK = 0.58 * _isRiver + 1.00 * _isLake + 1.05 * _isPond + 0.88 * _isFount;
      float _reflStrength = clamp((0.12 + 0.78 * _fresW) * _bioReflK, 0.06, 0.86) * (1.0 - uCel);
      /* Kunci bayangan gedung/awan pada directDiffuse & directSpecular air agar bayangan jatuh tegas dan gelap alami! */
      reflectedLight.directDiffuse *= mix(0.84, 1.14, _crestK) * (1.0 - _clShW * 0.74) * (1.0 - _reflStrength * 0.32);
      reflectedLight.indirectDiffuse *= (1.0 - _clShW * 0.28) * mix(0.68, 1.0, _shoreAO);
      float _svW = clamp(dot(dFdx(_Nw), dFdx(_Nw)) + dot(dFdy(_Nw), dFdy(_Nw)), 0.0, 0.5);
      float _eBroad = 48.0 / (1.0 + 48.0 * _svW * 2.4), _gBroad = (_eBroad + 2.0) / 50.0;
      float _eSpark = 180.0 / (1.0 + 180.0 * _svW * 2.4), _gSpark = (_eSpark + 2.0) / 182.0;
      float _glitBroad = pow(_ndH, _eBroad) * _gBroad * (0.40 + 0.75 * smoothstep(0.36, 0.86, _crestK));
      float _glitSpark = pow(_ndH, _eSpark) * _gSpark * smoothstep(0.52, 0.88, _crestK) * (0.35 + 0.65 * _nearAA);
      vec3 _glitCol = mix(uSunCol * (0.85 + 0.45 * _lowSunW), vec3(0.45, 0.58, 0.88) * 0.52, uNight);
      float _glitAmt = (1.0 - _ovW * 0.90) * _sunTrans * mix(0.65, 1.0, 1.0 - _isRiver * 0.35);
      reflectedLight.directSpecular = min(reflectedLight.directSpecular * (0.35 * (1.0 - _clShW * 0.75)) + _glitCol * (_glitBroad * 0.22 + _glitSpark * 0.68) * _wSunVis * _glitAmt, vec3(1.15));
      reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * 0.16 + _envRefl * _waveMod * _reflStrength + _nightWaterGlow;
    }`);
});
{
  const B = {};
  /* LAPISAN AREA: OSM menumpuk poligon (Taman Monas pk ⊃ Monas Utara pk ⊃ rumput gr ⊃ taman gd; parkir/paving di dalam taman). Dulu tinggi per jenis
     (pk 0,12 = gd 0,12, pa/pv 0,10 di BAWAH taman) → pk-di-atas-pk sebidang = z-fighting berkedip, paving/parkir di dalam taman tenggelam.
     Sekarang tinggi = kedalaman sarang (jumlah poligon lebih besar yang memuatnya) × 1,6 cm + bias jenis 3 mm untuk saudara yang hanya bersinggungan.
     Maks 0,176 m: tetap di bawah jalur pejalan 0,2 m */
  const AL = REC.a.filter(r => r.t !== 'wa').map(r => { const ring = orient(r.r.map(pts2))[0]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    let c = centroid(ring); if (!inRing(c[0], c[1], ring)) { for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 2) % ring.length], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (inRing(m[0], m[1], ring)) { c = m; break; } } }
    return { r, ring, A: Math.abs(areaR(ring)), c, x0, x1, z0, z1 }; });
  const ADEPTH = new Map(), ADLV = new Map(), KRANK = { pk: 0, gd: 1, rg: 1, gr: 2, fo: 3, sc: 3, pi: 4, pa: 4, pv: 4, pf: 4 };
  /* jaga seluruh poligon taman/lahan ketat di 0,036–0,128 m (bebas Bbank 0,136 m & seluruh air 0,146–0,194 m -> NOL Z-fighting tepi air!) */
  for (const q of AL) { let d = 0; for (const o of AL) if (o !== q && o.A > q.A && q.c[0] > o.x0 && q.c[0] < o.x1 && q.c[1] > o.z0 && q.c[1] < o.z1 && inRing(q.c[0], q.c[1], o.ring)) d++;
    const aSeed = parseInt((q.r.id || '0').slice(1)) || 0;
    ADEPTH.set(q.r, 0.036 + 0.018 * Math.min(d, 4) + 0.004 * (KRANK[q.r.t] ?? 1) + ((aSeed % 17) / 17) * 0.0015); ADLV.set(q.r, Math.min(d, 4)); }
  /* Klasifikasi 4 bioma air OSM (0=sungai/kanal, 1=waduk/danau, 2=kolam taman/situ, 3=air mancur/pool) + graph-coloring elevasi anti-overlap! */
  const _wSegs = (REC.w || []).map(w => { const p = pts2(w.p); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, z0, x1, z1, p]; });
  const _pkBoxes = AL.filter(q => q.r.t === 'pk' || q.r.t === 'gd' || q.r.t === 'gr' || q.r.t === 'fo' || q.r.t === 'rg');
  const _waList = [];
  for (const r of REC.a) {
    if (r.t !== 'wa') continue;
    const rings = orient(r.r.map(pts2)), rg = rings[0], A = Math.abs(areaR(rg)), c = centroid(rg);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, per = 0;
    for (let i = 0; i < rg.length; i++) {
      const a = rg[i], b = rg[(i + 1) % rg.length];
      if (a[0] < x0) x0 = a[0]; if (a[0] > x1) x1 = a[0]; if (a[1] < z0) z0 = a[1]; if (a[1] > z1) z1 = a[1];
      per += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const comp = (4 * Math.PI * A) / (per * per || 1);
    const nm = r.n || '';
    const hitW = _wSegs.some(w => !(w[2] < x0 || x1 < w[0] || w[3] < z0 || z1 < w[1]) && w[4].some(([px, pz]) => px >= x0 && px <= x1 && pz >= z0 && pz <= z1 && inRing(px, pz, rg)));
    const inPark = _pkBoxes.some(p => p.A > A * 1.4 && c[0] > p.x0 && c[0] < p.x1 && c[1] > p.z0 && c[1] < p.z1 && inRing(c[0], c[1], p.ring));
    const isFount = /air mancur|fountain|kolam renang|pool/i.test(nm) || r.id === 'w48128485' || r.id === 'w748910299' || r.id === 'w256807121' || r.id === 'w119773144' || (comp > 0.94 && A < 5500) || (A < 850 && comp > 0.62 && !hitW);
    const isSitu = /situ/i.test(nm);
    const isWaduk = !isSitu && !isFount && (/waduk|danau/i.test(nm) || (A >= 5500 && comp >= 0.18));
    const isRiv = !isWaduk && !isSitu && !isFount && (comp < 0.22 || (hitW && comp < 0.38));
    const wType = isRiv ? 0 : isWaduk ? 1 : isFount ? 3 : (inPark || isSitu || A >= 1400 ? 2 : 3);
    _waList.push({ r, rings, A, c, x0, z0, x1, z1, wType, layer: 0 });
  }
  /* Urutkan dari terbesar ke terkecil, lalu warnai graf overlap -> dua poligon air bertumpukan DIJAMIN beda elevasi >= 4.5 mm! */
  _waList.sort((a, b) => b.A - a.A);
  for (let i = 0; i < _waList.length; i++) {
    const a = _waList[i], used = new Set();
    for (let j = 0; j < i; j++) {
      const b = _waList[j];
      if (!(a.x1 < b.x0 - 2 || b.x1 < a.x0 - 2 || a.z1 < b.z0 - 2 || b.z1 < a.z0 - 2)) used.add(b.layer);
    }
    let lv = 0; while (used.has(lv)) lv++;
    a.layer = Math.min(lv, 4);
    const id = addFeat('a', a.r, a.c, 4);
    const wy = terrain.getWaterY(a.wType, a.layer, false);
    (B.wa ||= new Buckets()).add(chunkKey(...a.rings[0][0]), flatPoly(a.rings, wy, id, a.wType, 0));
    if (a.r.id === 'w1155592733') a.rings.idSkip = 1;
    WATERP.push(a.rings); NON_GREEN.push(a.rings);
  }
  for (const r of REC.a) {
    if (r.t === 'wa') continue;
    const rings = orient(r.r.map(pts2)), id = addFeat('a', r, centroid(rings[0]), 4);
    let [k] = AREA_KIND[r.t] || [1, 0.08], y = ADEPTH.get(r) ?? 0.08;
    /* 'pf' (platform) hanya peron bila dekat rel (≤ 25 m dari garis rel OSM). Di Taman Monas & plaza, tag yang sama dipakai untuk pelataran pejalan
       kaki → dulu jadi pelat beige 0,9 m dengan bayangan tajam di tengah taman. Di luar rel: paving rata tanah (seperti 'pv') */
    if (r.t === 'pf') { const c0 = centroid(rings[0]); let nearRail = false; for (const l of REC.l) { const P = l.p; for (let i = 0; i + 1 < P.length && !nearRail; i += 2) if (Math.hypot(P[i] * Qd - c0[0], P[i + 1] * Qd - c0[1]) < 25 + Math.sqrt(Math.abs(areaR(rings[0]))) / 2) nearRail = true; if (nearRail) break; } if (!nearRail) { k = 3; r.t = 'pv'; } else y = 0.9; }
    if (r.t === 'pf') { const gb = new GB(); gb.meta = [id, 0, -1, 0]; gb.prism(rings, 0.2, y, 3, 1, 3); (B.pfw ||= new Buckets()).add('x', gb.build()); }
    const areaGeo = ((k === 1 || k === 9) && Math.abs(areaR(rings[0])) > 900)
      ? subdividedFlatPoly(rings, y, id)
      : flatPoly(rings, y, id);
    (B[k + '|' + (ADLV.get(r) || 0)] ||= new Buckets()).add(chunkKey(...rings[0][0]), areaGeo); /* satu material per lapisan sarang */
    if (k === 1 || k === 9) GREEN.push(rings); else NON_GREEN.push(rings);
  }
  if (ISTANA_BOUND.length >= 3) { const ir = orient([ISTANA_BOUND]); (B[1] ||= new Buckets()).add(chunkKey(ir[0][0][0], ir[0][0][1]), subdividedFlatPoly(ir, 0.040, -1)); GREEN.push(ir); }
  if (MA_BOUND.length >= 3) { const mr = orient([MA_BOUND]); (B[1] ||= new Buckets()).add(chunkKey(mr[0][0][0], mr[0][0][1]), subdividedFlatPoly(mr, 0.040, -1)); GREEN.push(mr); }
  /* lapisan sarang dipisah tegas dalam pita polygonOffset [+10.5 .. +3.0]:
     base0 (+12) > park1 (+10..+6) > forest9 (+7.5..+4.5) > pitch/parking7/8 (+5.5..+3.5) > plaza/pv3 (+4.0..+2.8) > water (+2) > sidewalk (-2) > kerb (-4) > road (-6)! */
  const AREA_POFF_BASE = { 1: 10.0, 9: 7.5, 7: 5.5, 8: 5.5, 3: 4.0 };
  const MATL = new Map(); for (const key in B) { const [k, lv] = key.split('|'), kn = +k, lvN = (+lv || 0);
    const areaUnit = (AREA_POFF_BASE[kn] ?? (GND_POFF[kn]?.[1] ?? 4)) - lvN * (kn === 1 ? 0.9 : 0.45);
    const mat = k === 'wa' ? waterMat : k === 'pfw' ? buildingMat() : (MATL.get(key) || MATL.set(key, groundMat(kn, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: Math.max(2.6, areaUnit) })).get(key));
    B[key].flush(mat, { keepForPicking: true }).forEach(m => { PICK.push(m); if (k === 'wa') WATER_MESHES.push(m); }); }
}

  Object.assign(ctx, {
    AREA_LBL, Buckets, GREEN, ISTANA_BOUND, ISTANA_PLAZAS, MA_BOUND, MA_PLAZAS, NON_GREEN, PICK, REFL_HIDE, WATERP, WATER_MESHES, chunkKey, fillAttr, flatPoly, getGroundY: terrainH, groundAttrs, groundMat, ribbon, terrain, terrainH, waterMat
  });
}
