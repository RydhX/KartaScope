import * as THREE from 'three';
import { CEL_BUILDING_GLSL } from '../../shaders/cel-shaders.js';

export function initBuildingMat(ctx) {
  const {
    hoverable, patch, rep
  } = ctx;
function buildingMat() {
  /* Slope-aware positive push-back keeps base walls cleanly behind 3D modules & mullions; DoubleSide shadow restores 100% of open-bottom pitched roof & overhang shadows! */
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, shadowSide: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0.60, polygonOffsetUnits: 4.0 });
  return patch(m, 'bld', sh => {
    hoverable(sh);
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', `#include <common>
      attribute vec2 aUvW; attribute vec3 aTan; attribute vec4 aInfo; attribute float aFloor;
      varying vec2 vUvW; varying vec3 vTan; varying vec3 vWN; varying vec4 vInfo; varying float vFloor;`);
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vUvW = aUvW; vInfo = aInfo; vFloor = aFloor; vTan = normalize(mat3(modelMatrix) * aTan); vWN = normalize(mat3(modelMatrix) * normal);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', `#include <common>
      uniform sampler2D uLensLUT; uniform float uLensMix;
      varying vec2 vUvW; varying vec3 vTan; varying vec3 vWN; varying vec4 vInfo; varying float vFloor;
      void styleOf(float s, out vec3 col, out vec4 win){
        /* PALET ARCHVIZ LUMION TERPADU: menyelaraskan seluruh 9.199 gedung reguler dengan Grand Hyatt, Plaza Indonesia, Grand Indonesia, & Menara BCA! */
        if (s < 0.5)      { col = vec3(0.76,0.69,0.58); win = vec4(3.2, 0.55, 0.50, 0.0); }
        else if (s < 1.5) { col = vec3(0.74,0.47,0.34); win = vec4(3.0, 0.45, 0.55, 0.0); }
        else if (s < 2.5) { col = vec3(0.34,0.48,0.62); win = vec4(1.6, 0.90, 0.78, 1.0); }
        else if (s < 3.5) { col = vec3(0.80,0.74,0.64); win = vec4(4.2, 0.32, 0.62, 0.0); }
        else if (s < 4.5) { col = vec3(0.73,0.68,0.60); win = vec4(1.0, 0.0, 0.0, 0.0); }
        else if (s < 5.5) { col = vec3(0.66,0.70,0.75); win = vec4(5.0, 0.45, 0.70, 0.0); }
        else              { col = vec3(0.78,0.69,0.56); win = vec4(3.4, 0.34, 0.42, 0.0); }
      }
      /* warna OSM di-pack R·65536+G·256+B dalam satu float. Putih (16 777 215) ada di batas mantissa float32: interpolasi koreksi-perspektif
         menggesernya ±2 → 16 777 216 → G=B=0 = bintik MERAH di batang Monas saat mode perspektif. Bulatkan & jepit sebelum dibongkar */
      vec3 unpackCol(float c){ c = clamp(floor(c + 0.5), 0.0, 16777215.0); return vec3(floor(c/65536.0), mod(floor(c/256.0),256.0), mod(c,256.0)) / 255.0; }
      vec3 srcCol(float hs){ return hs < 0.5 ? vec3(0.79,0.95,0.23) : hs < 1.5 ? vec3(0.25,0.78,0.85) : hs < 2.5 ? vec3(0.48,0.49,0.46) : vec3(0.94,0.54,0.24); }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
      vec3 bCol; vec4 bWin; styleOf(vInfo.y, bCol, bWin);
      if (vMeta.z >= 0.0 && vInfo.z < 0.5) bCol = unpackCol(vMeta.z);
      float seed = vInfo.x; float isRoof = vInfo.z;
      /* variasi per gedung terkendali & harmonis (rentang nilai rapat 0.88..1.04 agar menyatu dengan Grand Hyatt/BCA/GI!) */
      float vJ = 0.88 + 0.16 * hash11(seed*3.1); vec3 hueJ = vJ * vec3(1.0 + 0.04*(hash11(seed*5.7)-0.5), 1.0, 1.0 + 0.04*(hash11(seed*9.3)-0.5));
      if (hash11(seed*11.3) > 0.86 && vInfo.y < 0.5) hueJ *= vec3(0.90, 0.94, 0.98);
      bool marbleS = vInfo.y > 3.5 && vInfo.y < 4.5, ruko = vInfo.y > 6.5;
      if ((vInfo.y < 0.5 || (vInfo.y > 2.5 && vInfo.y < 3.5) || (vInfo.y > 4.5 && vInfo.y < 5.5)) && vMeta.z < 0.0 && vInfo.z < 0.5) {
        float hp = hash11(seed * 23.9);
        /* DISTRICT ARCHITECTURAL GRAMMAR v2: 8 palet arsitektur Jakarta CBD (alabaster, champagne travertine, glacier silver, safir, zamrud teal, perunggu-pewter, terakota-batu, grafit baja) + mid-rise tropis hangat! */
        if (vInfo.w > 34.0) {
          bCol = hp < 0.16 ? vec3(0.86, 0.83, 0.77)
               : hp < 0.30 ? vec3(0.81, 0.75, 0.65)
               : hp < 0.44 ? vec3(0.77, 0.81, 0.86)
               : hp < 0.58 ? vec3(0.24, 0.38, 0.54)
               : hp < 0.71 ? vec3(0.20, 0.40, 0.44)
               : hp < 0.82 ? vec3(0.50, 0.46, 0.41)
               : hp < 0.91 ? vec3(0.73, 0.58, 0.46)
               : vec3(0.32, 0.36, 0.42);
        } else {
          bCol = hp < 0.24 ? vec3(0.87, 0.82, 0.73)
               : hp < 0.44 ? vec3(0.81, 0.75, 0.65)
               : hp < 0.60 ? vec3(0.74, 0.66, 0.56)
               : hp < 0.74 ? vec3(0.68, 0.73, 0.78)
               : hp < 0.86 ? vec3(0.54, 0.66, 0.74)
               : vec3(0.76, 0.52, 0.39);
        }
      }
      if (vInfo.y > 5.5 && vInfo.y < 6.5 && vMeta.z < 0.0 && vInfo.z < 0.5) { float hp = hash11(seed * 31.7); /* hunian & kampung kohesif hangat ala maket miniatur */
        bCol = hp < 0.36 ? vec3(0.86,0.80,0.70) : hp < 0.58 ? vec3(0.82,0.72,0.58) : hp < 0.74 ? vec3(0.62,0.74,0.82) : hp < 0.88 ? vec3(0.66,0.76,0.66) : vec3(0.80,0.58,0.46); }
      if (ruko && vMeta.z < 0.0) { float hp = hash11(seed * 17.3); /* deret ruko rapi & cerah */
        bCol = hp < 0.35 ? vec3(0.85,0.80,0.71) : hp < 0.60 ? vec3(0.80,0.69,0.56) : hp < 0.78 ? vec3(0.60,0.72,0.66) : hp < 0.90 ? vec3(0.58,0.68,0.78) : vec3(0.79,0.56,0.44); }
      bCol = srgb(marbleS ? bCol * vec3(0.98, 0.985, 1.0) * (0.97 + 0.04 * vnoise(vWPos.xz * 0.3 + vWPos.y * 0.2)) : bCol * hueJ);
      float winMask = 0.0; vec3 interior = vec3(0.0); float glass = bWin.w; float isReveal = 0.0; vec3 revealN = vec3(0.0); float glassSun = 1.0; float frameMask = 0.0; float bumpH = 0.0;
      float pbrR = 0.5; float pbrAO = 1.0; vec2 paneTilt = vec2(0.0); float isZincR = 0.0;
      /* Uniform-flow screen derivatives computed unconditionally before all per-face branches (WGSL/mobile safe & Nyquist AA!) */
      vec2 fwUv = max(fwidth(vUvW), vec2(1e-4));
      float fwW = max(max(fwidth(vWPos.x), fwidth(vWPos.z)), 1e-4);
      float fwU = max(fwUv.x, fwUv.y);
      float fwYb = fwUv.y;
      float ribAA = 1.0 - smoothstep(0.030, 0.100, fwW);
      float seamAA = 1.0 - smoothstep(0.045, 0.140, fwW);
      float closeK = smoothstep(1.8, 7.5, uZoom); /* detail mikro PBR menguat mulus saat zoom dekat */
      if (isRoof > 1.5) {
        /* 7 MATERIAL ATAP RUMAH INDONESIA 2025-2026 (memecah dominasi genteng merah oranye!):
           - 6.00 (<6.05): Genteng tanah liat terakota klasik (Jatiwangi/Karang Pilang, natural variasi bata-kopi-slate)
           - 6.10 (6.05..6.14): Genteng beton flat charcoal / bitumen shingle hitam doff (Modern Tropis, American, Neo-Klasik)
           - 6.18 (6.14..6.23): Genteng beton flat abu-abu slate / concrete grey (Japandi, Skandinavia)
           - 6.26 (6.23..6.29): Genteng keramik glazur coklat espresso / dark coffee (Warm Minimalism, Biofilik)
           - 6.30 / 6.40 (6.29..6.48): Atap pemukiman padat / kampung kota (seng, asbes, spandek pudar, terpal, genteng tua)
           - 6.52 (6.48..6.56): Atap spandek / standing-seam baja hitam-grafit arsitektural (Industrial, Tropis Industrial)
           - 6.60 (6.56..6.72): Kanopi terbuka spandek cool-grey (building=roof)
           - 6.80 (>6.72): Atap metal berpasir / spandek pasir sage-green, deep-teal & biru-abu modern */
        float rtI = hash11(seed * 7.7);
        vec3 tile = rtI < 0.74
          ? mix(vec3(0.71, 0.35, 0.20), vec3(0.56, 0.27, 0.16), hash11(seed * 3.9))
          : rtI < 0.88
            ? mix(vec3(0.32, 0.22, 0.17), vec3(0.42, 0.28, 0.20), hash11(seed * 4.7))
            : mix(vec3(0.22, 0.24, 0.27), vec3(0.34, 0.35, 0.37), hash11(seed * 5.1));
        vec4 tp = texture2D(uTilePBR, vWPos.xz * 0.24 + vec2(seed * 0.13, 0.0));
        vec4 tp2 = texture2D(uTilePBR, vWPos.xz * 0.68 + vec2(0.0, seed * 0.09));
        if (vInfo.y > 6.56 && vInfo.y < 6.72) {
          /* kanopi terbuka (gaya 6.6): atap spandek/baja bergelombang rapi (Nyquist AA) */
          isZincR = 1.0;
          float rib = mix(0.5, 0.5 + 0.5 * sin(dot(vWPos.xz, vec2(0.7071, 0.7071)) * 18.0 + seed), ribAA);
          float seam = (1.0 - smoothstep(0.0, 0.04, abs(fract(dot(vWPos.xz, vec2(-0.7071, 0.7071)) * 0.22) - 0.5))) * seamAA;
          float weath = smoothstep(0.55, 0.88, fbm(vWPos.xz * 0.14 + seed));
          vec3 cBase = mix(vec3(0.52,0.56,0.60), vec3(0.42,0.47,0.52), hash11(seed * 5.3));
          tile = mix(cBase, vec3(0.45,0.44,0.42), weath * 0.35) * (0.88 + 0.16 * rib) * (1.0 - 0.22 * seam);
          bumpH = rib * 0.65 + tp2.g * 0.25; pbrAO = (0.9 + 0.1 * rib) * (1.0 - 0.15 * seam); pbrR = mix(0.32, 0.58, weath);
        } else if (vInfo.y > 6.48 && vInfo.y <= 6.56) {
          /* atap spandek / standing-seam baja hitam-grafit (Nyquist AA) */
          isZincR = 1.0;
          float rib = mix(0.5, 0.5 + 0.5 * sin(dot(vWPos.xz, vec2(0.7071, 0.7071)) * 22.0 + seed * 1.7), ribAA);
          float seam = (1.0 - smoothstep(0.0, 0.035, abs(fract(dot(vWPos.xz, vec2(-0.7071, 0.7071)) * 0.28) - 0.5))) * seamAA;
          vec3 cDark = mix(vec3(0.18, 0.20, 0.23), vec3(0.27, 0.29, 0.33), hash11(seed * 6.3));
          tile = cDark * (0.90 + 0.14 * rib) * (1.0 - 0.20 * seam);
          bumpH = rib * 0.72 + tp2.g * 0.18; pbrAO = (0.88 + 0.12 * rib) * (1.0 - 0.14 * seam); pbrR = mix(0.34, 0.48, hash11(seed * 8.9));
        } else if (vInfo.y >= 6.72) {
          /* atap metal berpasir / spandek pasir modern (Nyquist AA) */
          isZincR = 1.0;
          float rib = mix(0.5, 0.5 + 0.5 * sin(dot(vWPos.xz, vec2(0.7071, 0.7071)) * 20.0 + seed * 2.3), ribAA);
          float sh = hash11(seed * 11.7);
          vec3 mCol = sh < 0.40 ? mix(vec3(0.25, 0.35, 0.31), vec3(0.32, 0.42, 0.36), hash11(seed * 4.1))
                    : sh < 0.72 ? mix(vec3(0.21, 0.33, 0.39), vec3(0.28, 0.39, 0.46), hash11(seed * 4.1))
                    : mix(vec3(0.33, 0.36, 0.41), vec3(0.42, 0.44, 0.48), hash11(seed * 4.1));
          tile = mCol * (0.88 + 0.16 * rib);
          bumpH = rib * 0.55 + tp2.g * 0.35; pbrAO = 0.90 + 0.10 * rib; pbrR = mix(0.56, 0.72, tp2.a);
        } else if (vInfo.y > 6.29 && vInfo.y < 6.48) {
          bool isSlumR = vInfo.y > 6.35;
          float kh = hash11(seed * 13.3);
          float tarpCut = isSlumR ? 0.08 : 0.03;
          float zincCut = isSlumR ? 0.85 : 0.66;
          if (kh < tarpCut) {
            vec2 tq = fract(vWPos.xz * 0.35 + seed);
            float seam = (1.0 - smoothstep(0.0, 0.04, min(min(tq.x, 1.0 - tq.x), min(tq.y, 1.0 - tq.y)))) * seamAA;
            float fold = 0.5 + 0.5 * fbm(vWPos.xz * 1.4 + seed * 3.0);
            float dustT = smoothstep(0.45, 0.85, fbm(vWPos.xz * 0.42 + seed * 7.0));
            vec3 tCol = kh < tarpCut * 0.58 ? vec3(0.18, 0.34, 0.54) : kh < tarpCut * 0.85 ? vec3(0.66, 0.37, 0.20) : vec3(0.18, 0.40, 0.30);
            tCol = mix(tCol, vec3(0.40, 0.38, 0.35), dustT * 0.32);
            bCol = srgb(tCol * (0.86 + 0.20 * fold)) * (1.0 - 0.2 * seam);
            bumpH = fold * 0.42 - seam * 0.22; pbrAO = 0.90 - 0.12 * seam; pbrR = 0.38 + 0.24 * dustT;
          } else if (kh < zincCut) {
            isZincR = 1.0;
            float rust = smoothstep(0.42, 0.82, fbm(vWPos.xz * 0.38 + seed));
            float rib = mix(0.5, 0.5 + 0.5 * sin(dot(vWPos.xz, vec2(0.7071, 0.7071)) * 26.0 + seed * 3.0), ribAA);
            float sub = (kh - tarpCut) / max(0.01, zincCut - tarpCut);
            vec3 zBase = sub < 0.48 ? mix(vec3(0.56,0.58,0.61), vec3(0.41,0.43,0.46), hash11(seed * 3.1))
                       : sub < 0.82 ? mix(vec3(0.47,0.47,0.46), vec3(0.39,0.40,0.41), hash11(seed * 4.3))
                       : mix(vec3(0.24,0.38,0.46), vec3(0.26,0.41,0.33), hash11(seed * 5.7));
            float rustK = sub < 0.48 ? (isSlumR ? 0.88 : 0.68) : sub < 0.82 ? 0.24 : 0.38;
            tile = mix(zBase, vec3(0.49,0.25,0.13), rust * rustK);
            float patchAA = 1.0 - smoothstep(0.18, 0.52, fwW);
            vec2 pCell = fract(vWPos.xz * 0.16 + vec2(seed * 0.37, seed * 0.71));
            float pFw = fwW * 0.16;
            float hasPatch = step(isSlumR ? 0.76 : 0.90, hash11(seed * 29.1)) * smoothstep(0.54 - pFw, 0.62 + pFw, pCell.x) * smoothstep(0.50 - pFw, 0.58 + pFw, pCell.y) * patchAA;
            vec3 pCol = hash11(seed * 41.9) < 0.65 ? vec3(0.18, 0.35, 0.56) : vec3(0.68, 0.38, 0.19);
            float wtF = max(fwW * 0.6, 0.02);
            float wt = step(0.82, hash12(floor(vWPos.xz * 0.6) + seed)) * (1.0 - smoothstep(0.15 - wtF, 0.32 + wtF, length(fract(vWPos.xz * 0.6) - 0.5))) * seamAA;
            tile = mix(tile * (0.84 + 0.2 * rib), pCol * (0.88 + 0.15 * vnoise(vWPos.xz * 1.6)), hasPatch * 0.92);
            tile *= (1.0 - 0.42 * wt);
            bumpH = mix(rib * 0.65 + tp2.g * 0.35, 0.3, hasPatch); pbrAO = (0.86 + 0.14 * rib) * (1.0 - 0.3 * wt); pbrR = mix(mix(0.32, 0.90, rust), 0.42, hasPatch);
            bCol = srgb(tile);
          } else {
            /* genteng tua kampung: variasi terakota berlumut + genteng coklat-abu gelap */
            float moss = smoothstep(0.48, 0.84, fbm(vWPos.xz * 0.32 + seed * 2.1));
            vec3 oldTile = hash11(seed * 9.3) < 0.62
              ? mix(vec3(0.52, 0.26, 0.16), vec3(0.37, 0.21, 0.14), hash11(seed * 6.7))
              : mix(vec3(0.31, 0.28, 0.26), vec3(0.38, 0.33, 0.29), hash11(seed * 6.7));
            oldTile = mix(oldTile, vec3(0.30, 0.30, 0.25), moss * 0.52);
            float rows = 0.80 + 0.20 * tp.b;
            bCol = srgb(oldTile) * rows * (0.82 + 0.28 * vnoise(vWPos.xz * 0.72));
            bumpH = tp.r * 0.8 + tp2.g * 0.32 * closeK; pbrAO = mix(0.88, tp.b, 0.85); pbrR = mix(tp.a, 0.94, moss * 0.55);
          }
        } else if (vInfo.y > 6.05 && vInfo.y <= 6.29) {
          /* genteng modern Indonesia: 6.10 charcoal/bitumen hitam doff | 6.18 abu slate Japandi/Scandi | 6.26 keramik glazur coklat espresso */
          bool isFlatDark = vInfo.y < 6.14;
          bool isSlate = vInfo.y >= 6.14 && vInfo.y < 6.23;
          vec3 mTile = isFlatDark
            ? mix(vec3(0.18, 0.19, 0.22), vec3(0.28, 0.29, 0.32), hash11(seed * 5.9))
            : isSlate
              ? mix(vec3(0.42, 0.45, 0.49), vec3(0.55, 0.57, 0.60), hash11(seed * 5.9))
              : mix(vec3(0.28, 0.20, 0.16), vec3(0.41, 0.28, 0.20), hash11(seed * 5.9));
          float rows = isFlatDark || isSlate ? (0.88 + 0.12 * tp.b) : (0.83 + 0.17 * tp.b);
          bCol = srgb(mTile) * rows * (0.88 + 0.20 * vnoise(vWPos.xz * 0.55));
          bumpH = (isFlatDark || isSlate ? tp.r * 0.48 : tp.r * 0.72) + tp2.g * 0.26 * closeK;
          pbrAO = mix(0.92, tp.b, isFlatDark || isSlate ? 0.65 : 0.82);
          pbrR = isFlatDark ? mix(0.62, 0.78, tp.a) : isSlate ? mix(0.60, 0.76, tp.a) : mix(0.36, 0.54, tp.a);
        } else {
          float rows = 0.84 + 0.16 * tp.b;
          bCol = srgb(tile) * rows * (0.86 + 0.24 * vnoise(vWPos.xz * 0.65));
          bumpH = tp.r * 0.75 + tp2.g * 0.28 * closeK; pbrAO = mix(0.92, tp.b, 0.85); pbrR = tp.a;
        }
        if (isZincR > 0.5) bCol = srgb(tile) * (0.9 + 0.18 * vnoise(vWPos.xz * 0.8));
      } else if (isRoof < 0.5 && marbleS) { // sambungan panel marmer + urat batu halus
        vec2 jg = vec2(vUvW.x / 2.2, vUvW.y / 1.6); vec2 jf = abs(fract(jg) - 0.5); float jw = fwUv.y / 1.6 + fwUv.x / 2.2;
        vec4 wp = texture2D(uWallPBR, vUvW * 0.22);
        bCol *= (0.95 + 0.08 * wp.b) * (1.0 - 0.07 * (1.0 - smoothstep(0.47 - jw, 0.5, max(jf.x, jf.y))) * (1.0 - smoothstep(0.22, 0.42, jw)));
        bumpH = wp.r * 0.22 + wp.g * 0.15 * closeK; pbrR = 0.35 + 0.2 * wp.a;
      } else if (isRoof > 0.5 && marbleS) {
        vec4 wp = texture2D(uWallPBR, vWPos.xz * 0.16 + seed * 0.1);
        bCol = srgb(mix(vec3(0.5,0.5,0.48), vec3(0.58,0.57,0.54), vnoise(vWPos.xz * 0.2))) * (0.88 + 0.16 * wp.b) * (1.0 - 0.18 * smoothstep(0.5, 0.8, fbm(vWPos.xz * 0.05 + seed)));
        bumpH = wp.r * 0.4 + wp.g * 0.35 * closeK; pbrR = wp.a;
      } else if (isRoof > 0.5) {
        /* atap datar arsitektural v2: membran kedap air berpanel sambungan ekspansi 4.2m, variasi pelat, noda drainase, & mikro-agregat (Nyquist AA!) */
        vec4 wp1 = texture2D(uWallPBR, vWPos.xz * 0.14 + vec2(seed * 0.07));
        vec4 wp2 = texture2D(uWallPBR, vWPos.xz * 0.65 + vec2(seed * 0.19));
        float n = fbm(vWPos.xz * 0.15 + seed), stain = smoothstep(0.44, 0.76, fbm(vWPos.xz * 0.06 + seed * 2.0));
        vec2 rGrid = vWPos.xz / 4.2 + vec2(seed * 0.31, seed * 0.17);
        vec2 rF = abs(fract(rGrid) - 0.5);
        float rFw = max(fwW / 4.2, 1e-4);
        float rSeam = max(smoothstep(0.47 - rFw * 1.4, 0.5, rF.x), smoothstep(0.47 - rFw * 1.4, 0.5, rF.y)) * (1.0 - smoothstep(0.16, 0.42, rFw));
        float rTileV = 0.94 + 0.10 * hash12(floor(rGrid) + seed * 1.7);
        float rt = hash11(seed*8.1);
        vec3 rc = rt < 0.45 ? mix(vec3(0.31,0.32,0.31), vec3(0.43,0.42,0.40), n)
                : rt < 0.72 ? mix(vec3(0.24,0.27,0.31), vec3(0.35,0.38,0.42), n)
                : rt < 0.88 ? mix(vec3(0.38,0.35,0.30), vec3(0.48,0.44,0.38), n)
                : mix(vec3(0.22,0.23,0.25), vec3(0.30,0.31,0.34), n);
        bCol = srgb(rc) * rTileV * (1.0 - 0.16 * rSeam) * (1.0 - 0.26 * stain) * mix(0.92, wp1.b, 0.65 + 0.35 * closeK);
        if (glass > 0.5) bCol = srgb(vec3(0.19,0.22,0.27)) * rTileV * (1.0 - 0.14 * rSeam) * (0.9 + 0.14 * wp1.b);
        bumpH = wp1.r * 0.45 + wp2.g * 0.4 * closeK - rSeam * 0.35; pbrR = mix(wp1.a, wp2.a, 0.4 * closeK);
      } else if (bWin.y > 0.0) {
        // lantai dasar gedung > 18 m: etalase lebar / lobi double-height 5.6 m pada menara >= 28 m + garis bayangan kanopi
        float yb = vUvW.y - vMeta.w;
        float lobbyH = vInfo.w > 28.0 ? 5.6 : 4.6;
        bool store = (vInfo.w > 18.0 && yb < lobbyH && yb > 0.0) || (ruko && yb < 3.4 && yb > 0.0);
        vec2 cellSz = store ? vec2(vInfo.w > 28.0 ? 5.0 : 4.4, lobbyH) : vec2(bWin.x, vFloor);
        vec2 g = vec2(vUvW.x, store ? yb : vUvW.y) / cellSz; vec2 cid = floor(g); vec2 f = fract(g);
        vec2 fw = max(fwUv / cellSz, vec2(1e-4)); float aa = max(fw.x, fw.y); float lod = smoothstep(0.14, 0.33, aa);
        vec2 hw = store ? vec2(0.44, 0.38) : vec2(bWin.y, bWin.z) * 0.5;
        float lowB = step(vInfo.w, 8.0);
        float bBot = vInfo.w > 9.0 ? (vInfo.w > 18.0 ? lobbyH : 3.0) : mix(1.0, 0.65, lowB);
        float bTop = vInfo.w - mix(0.9, 0.35, lowB);
        float band = store ? 1.0 : smoothstep(bBot - fwYb, bBot + fwYb, yb) * (1.0 - smoothstep(bTop - fwYb, bTop + fwYb, vUvW.y));
        vec2 dd = abs(f - 0.5); vec2 m2 = 1.0 - smoothstep(hw - fw, hw + fw, dd);
        /* LOD per sumbu: kolom jendela yang terlalu rapat dirata-ratakan, tapi baris lantai tetap tergambar selama masih ≥ ±2 px.
           Dari jauh fasad jadi pita lantai (seperti maket arsitektur), bukan bidang polos */
        float farDet = 1.0; /* [FIX FLICKER] TIDAK ada lagi pemicu berbasis angka zoom: semua detail memudar HANYA oleh ukuran piksel (fwidth) -> konsisten di semua jarak */
        /* [KONSISTENSI FASAD 20m-50m-100m-200m]: jendela, spandrel, & pilaster tetap tajam dan terbaca konsisten di 50m/100m/200m,
           dengan pita makro 3-lantai & 6-lantai menyambung mulus tanpa bikin gedung jadi seragam polos! */
        float lodX = smoothstep(0.11, 0.30, fw.x), lodY = smoothstep(0.11, 0.30, fw.y);
        float farDetA = 1.0;
        winMask = mix(m2.x, 2.0*hw.x, lodX) * mix(m2.y, 2.0*hw.y, lodY) * band;
        if (vInfo.w > 12.0 && !store) {
          /* [PPC 3-TIER NYQUIST-SAFE FACADE] Pertahankan artikulasi lantai & bay struktural hingga overview 500m tanpa jadi seragam! */
          float macY = yb / (vFloor * 3.0), macFw = max(fwUv.y / (vFloor * 3.0), 1e-4);
          float macBand = (1.0 - smoothstep(max(0.0, 0.14 - macFw), 0.14 + macFw, abs(fract(macY) - 0.5))) * (1.0 - smoothstep(0.12, 0.30, macFw));
          float macX = vUvW.x / 10.5, macFx = max(fwUv.x / 10.5, 1e-4);
          float macBay = (1.0 - smoothstep(max(0.0, 0.12 - macFx), 0.12 + macFx, abs(fract(macX) - 0.5))) * (1.0 - smoothstep(0.12, 0.30, macFx));
          bCol *= (1.0 - 0.18 * macBand * lodY * band) * (1.0 - 0.15 * macBay * lodX * band);
          if (vInfo.w > 28.0) {
            float supY = yb / (vFloor * 6.0), supFw = max(fwUv.y / (vFloor * 6.0), 1e-4);
            float supBand = (1.0 - smoothstep(max(0.0, 0.13 - supFw), 0.13 + supFw, abs(fract(supY) - 0.5))) * (1.0 - smoothstep(0.12, 0.32, supFw));
            bCol *= 1.0 - 0.20 * supBand * smoothstep(0.14, 0.34, macFw) * band;
          }
        }
        /* sedikit kemiringan normal per panel kaca (±1,5°): dipadamkan penuh sebelum sub-piksel agar nol shimmer kilap saat zoom out! */
        paneTilt = (vec2(hash12(cid * 1.9 + seed * 3.1), hash12(cid * 4.3 + seed * 7.7)) - 0.5) * (glass > 0.5 ? 0.040 : 0.024) * (1.0 - smoothstep(0.04, 0.16, aa)) * farDet;
        /* ruko: rolling door seng bergelombang dengan Nyquist AA */
        if (store && ruko && hash12(cid + seed * 5.1) < mix(0.25, 0.8, uNight)) {
          float dm = m2.x * m2.y;
          float rollRib = mix(0.5, smoothstep(0.5 - fwYb * 8.0, 0.5 + fwYb * 8.0, fract(yb * 8.0)), 1.0 - smoothstep(0.025, 0.075, fwYb));
          bCol = mix(bCol, srgb(mix(vec3(0.5,0.53,0.55), vec3(0.36,0.45,0.55), step(0.7, hash12(cid * 3.3 + seed)))) * (0.78 + 0.22 * rollRib), dm * (1.0 - lod) * farDet);
          winMask = 0.0;
        }
        if (store) { float cnF = fwYb; bCol *= 1.0 - 0.34 * mix(1.0 - smoothstep(0.0, 0.28 + cnF, abs(yb - 4.45)), 0.56 * 0.5, smoothstep(0.10, 0.32, cnF)); }
        /* Artikulasi fasad prosedural simetris ber-AA (energy-conserving overview handoff tanpa brightness pop atau kedip pita lantai!) */
        float spDist = abs(fract(g.y + 0.5) - 0.5);
        float spRaw = 1.0 - smoothstep(max(0.0, 0.08 - fw.y * 0.8), 0.14 + fw.y * 0.8, spDist);
        float spandrel = mix(spRaw, 0.22, lodY) * band * farDetA;
        float pilCoord = vUvW.x / max(cellSz.x * 2.0, 5.2);
        float pilFw = fwUv.x / max(cellSz.x * 2.0, 5.2);
        float pilRaw = 1.0 - smoothstep(max(0.0, 0.05 - pilFw * 0.8), 0.11 + pilFw * 0.8, abs(fract(pilCoord) - 0.5));
        float pilaster = mix(pilRaw, 0.16, smoothstep(0.09, 0.25, pilFw)) * band * farDetA;
        bCol *= (1.0 - 0.20 * spandrel) * (1.0 - 0.12 * pilaster);
        /* Pita mekanikal/cornice atas & gradasi kedalaman vertikal biar menara gak terasa kosong/flat */
        float hFracB = clamp(yb / max(vInfo.w - vMeta.w, 4.0), 0.0, 1.0);
        bCol *= mix(0.88, 1.03, hFracB);
        /* MAKRO-ARTIKULASI v2 ala arsitektur Grade-A Jakarta (sirip logam, sabuk shadow-box, sky-lobby, balkon residensial bertingkat, & mahkota — tajam hingga overview!) */
        if (vInfo.w > 22.0 && !store && !marbleS) {
          float Hb = max(vInfo.w - vMeta.w, 4.0), tallK = smoothstep(22.0, 68.0, vInfo.w), hv = hash11(seed * 3.7 + 1.3), hv2 = hash11(seed * 9.1 + 4.7);
          #define MACRO_LINE(c, w, fc) mix(1.0 - smoothstep((w) - 1.6 * (fc), (w) + 1.6 * (fc), abs(fract(c) - 0.5)), 2.0 * (w), max(smoothstep(0.09, 0.25, (fc)), 1.0 - smoothstep(1.6, 3.4, 2.0 * (w) / max((fc), 1e-4))))
          float finS = mix(4.6, 7.8, hv), finC = vUvW.x / finS, finFw = fwUv.x / finS;
          float fin = MACRO_LINE(finC, mix(0.42, 0.64, hv2) / finS, finFw) * step(hv, 0.82);
          float beltS = vFloor * (hv > 0.58 ? 4.0 : (hv > 0.28 ? 3.0 : 2.0)), beltC = yb / beltS, beltFw = fwUv.y / beltS;
          float belt = MACRO_LINE(beltC, 0.52 / beltS, beltFw) * step(0.18, hv);
          float lobC = (yb + 26.0 * hv) / 52.0, lobFw = fwUv.y / 52.0;
          float lobby = MACRO_LINE(lobC, 1.9 / 52.0, lobFw) * smoothstep(75.0, 115.0, vInfo.w) * smoothstep(10.0 - fwYb, 10.0 + fwYb, yb) * (1.0 - smoothstep(Hb - 11.0 - fwYb, Hb - 11.0 + fwYb, yb));
          float crown = smoothstep(Hb - 9.5, Hb - 7.8, yb) * smoothstep(38.0, 65.0, vInfo.w);
          float podium = (1.0 - smoothstep(13.5, 15.5, yb)) * smoothstep(50.0, 82.0, vInfo.w);
          /* Variasi arketipe sirip & mahkota (perak anodized, champagne emas hangat, grafit gelap, atau travertine krem) */
          vec3 finTint = hv2 < 0.35 ? vec3(1.16, 1.15, 1.13) : hv2 < 0.68 ? vec3(1.18, 1.11, 0.98) : vec3(0.78, 0.80, 0.84);
          /* [F1] RELIEF NYATA: sabuk menjorok 0,5 m & sirip 0,55 m MELEMPAR BAYANGAN ke dinding sesuai sudut Matahari terhadap fasad. */
          { vec3 Nw = normalize(vWN), Tw = normalize(vTan), sD = normalize(uSunDir); float nl = dot(sD, Nw);
            if (nl > 0.02 && sD.y > 0.0) { float inv = 1.0 / max(nl, 0.08);
              float wB = 0.52 / beltS, fB = fract(beltC), eB = 0.5 - wB, fwB = beltFw;
              float LsB = clamp(min(0.52 * sD.y * inv, beltS * 0.45) / beltS, 0.0, max(0.0, eB));
              float fadeB = max(smoothstep(0.05, 0.16, fwB), 1.0 - smoothstep(1.4, 3.0, LsB / max(fwB, 1e-4)));
              float shB = mix(smoothstep(eB - LsB - fwB, eB - LsB + fwB, fB) * (1.0 - smoothstep(eB - fwB, eB + fwB, fB)),
                              LsB, fadeB) * step(0.18, hv);
              float tS = dot(sD, Tw), LsF = min(0.56 * abs(tS) * inv, finS * 0.4) / finS, wF = mix(0.42, 0.64, hv2) / finS, fF = fract(finC), fwF = finFw;
              float eF = tS > 0.0 ? 0.5 - wF : 0.5 + wF, dF = tS > 0.0 ? eF - fF : fF - eF;
              float fadeF = max(smoothstep(0.05, 0.16, fwF), 1.0 - smoothstep(1.4, 3.0, LsF / max(fwF, 1e-4)));
              float shF = mix(smoothstep(-fwF, fwF, dF) * (1.0 - smoothstep(LsF - fwF, LsF + fwF, dF)), LsF, fadeF) * step(hv, 0.82);
              float relief = clamp(shB + shF, 0.0, 1.0) * tallK * smoothstep(0.02, 0.25, nl);
              bCol *= 1.0 - 0.34 * relief; winMask *= 1.0 - 0.34 * relief; } }
          bCol = mix(bCol, bCol * finTint + srgb(vec3(0.045)), fin * 0.58 * tallK);
          bCol *= 1.0 - (0.18 * belt + 0.38 * lobby + 0.14 * podium) * tallK;
          bCol = mix(bCol, bCol * mix(vec3(1.12), vec3(1.16, 1.11, 1.02), hv2) + srgb(vec3(0.03, 0.028, 0.024)), crown * 0.65);
          /* elemen solid tidak memantul seperti kaca -> kilau fasad terpecah jadi pita, bukan satu cermin besar */
          winMask *= 1.0 - clamp(fin * 0.68 + belt * 0.52 + lobby * 0.92 + crown * 0.56, 0.0, 0.96) * tallK;
          #undef MACRO_LINE
        }
        // ---- kusen menjorok (reveal) + bayangan matahari di dalamnya, dihitung di ruang tangent
        vec3 T = vTan * inversesqrt(max(dot(vTan, vTan), 1e-12)), N = vWN * inversesqrt(max(dot(vWN, vWN), 1e-12)), Bv = vec3(0.0,1.0,0.0);
        vec3 V = isOrthographic ? uCamBack : normalize(cameraPosition - vWPos);
        vec3 rd = -V; vec3 r = vec3(dot(rd,T), dot(rd,Bv), max(dot(rd,-N), 0.06));
        vec3 Lt = vec3(dot(uSunDir,T), dot(uSunDir,Bv), dot(uSunDir,N));
        vec2 half_ = hw * cellSz, pc = (f - 0.5) * cellSz;
        float dR = glass > 0.5 ? 0.08 : (store ? 0.20 : 0.34);
        vec2 pg = pc + r.xy / r.z * dR;
        vec2 pgEdge = half_ - abs(pg);
        float glassHit = smoothstep(-fwUv.x, fwUv.x, pgEdge.x) * smoothstep(-fwUv.y, fwUv.y, pgEdge.y);
        /* ANTI-FLICKER SMOOTH REVEAL & NYQUIST MULLIONS: smooth hitGlass over fwUv + fwidth-widened frame/mull/trans with energy conservation */
        float revFade = (1.0 - smoothstep(0.07, 0.24, aa)) * smoothstep(0.35, 0.75, m2.x * m2.y) * band;
        if (revFade > 0.01) {
          float revSide = (1.0 - glassHit) * revFade;
          if (revSide > 0.01) {
            float sxr = r.x < 0.0 ? -1.0 : 1.0, syr = r.y < 0.0 ? -1.0 : 1.0;
            float tx = (sxr * half_.x - pc.x) / (sxr * max(abs(r.x), 1e-4)), ty = (syr * half_.y - pc.y) / (syr * max(abs(r.y), 1e-4));
            vec3 nS = tx < ty ? -sxr * T : -syr * Bv;
            revealN = normalize(mix(N, nS, revSide * 0.65)); isReveal = revSide;
            winMask *= (1.0 - revSide); bCol *= mix(1.0, 0.86, revSide);
          }
          float revGlass = glassHit * revFade;
          if (revGlass > 0.01) {
            vec2 ps = pg + Lt.xy / max(Lt.z, 0.08) * dR;
            vec2 edgeS = half_ - abs(ps);
            float gSunS = smoothstep(-0.08 - fwU, 0.10 + fwU, min(edgeS.x, edgeS.y)) * smoothstep(0.0, 0.14, Lt.z);
            glassSun = mix(1.0, gSunS, revGlass);
            float fmFade = (1.0 - smoothstep(0.015, 0.045, fwU)) * revGlass;
            if (fmFade > 0.005) {
              float fwF = fwU * 1.25;
              float fW = max(0.040, fwF), mW = max(0.025, fwF), tW = max(0.020, fwF);
              float frame = (1.0 - smoothstep(fW * 0.55, fW * 1.35, min(pgEdge.x, pgEdge.y))) * min(1.0, 0.040 / fW);
              float mull = half_.x > 0.85 ? (1.0 - smoothstep(mW * 0.55, mW * 1.35, abs(pg.x))) * min(1.0, 0.025 / mW) : 0.0;
              float trans = (glass > 0.5 || half_.y > 0.9) ? (1.0 - smoothstep(tW * 0.55, tW * 1.35, abs(pg.y + half_.y * 0.18))) * min(1.0, 0.020 / tW) : 0.0;
              frameMask = max(max(frame, mull), trans * 0.85) * fmFade;
            }
          }
        }
        // ---- interior mapping v2 (3D parallax + 4x4 uInteriorAtlas + typology-aware 24h staged ignition/shutdown!)
        float hh = uHour < 12.0 ? uHour + 24.0 : uHour;
        float _bKind = store ? 2.0 : ((glass > 0.5 || (vInfo.w > 32.0 && vInfo.y < 5.5)) ? 0.0 : ((vInfo.y > 5.5 && vInfo.y < 6.5 && vInfo.w < 12.0) ? 3.0 : 1.0));
        vec3 dayAmb = (vec3(0.24, 0.28, 0.33) + vec3(0.56, 0.53, 0.46) * ((glass > 0.5 || vInfo.w > 24.0) ? 0.62 : 0.25)) * (0.45 + 0.55 * glassSun);
        float _litRoom = 0.0;
        if (lod < 0.995) {
          vec2 _cellUv = clamp((pg + cellSz * 0.5) / cellSz, vec2(0.0), vec2(1.0));
          interior = evalInteriorV2(r, _cellUv, cellSz, cid, seed, vInfo.w, _bKind, uHour, uNight, lod, _litRoom);
          interior *= mix(0.65 + 0.35 * glassSun, 1.0, clamp(_litRoom * 1.4, 0.0, 1.0));
        }
        /* NYQUIST-SAFE ANTI-FLICKER MACRO NIGHT WINDOWS (synced 1:1 with typology 24h staged cascade!) */
        float _mOn = _bKind > 1.5 && _bKind < 2.5 ? 17.15 : (_bKind < 0.5 ? 17.65 : 17.80);
        float _mOff = _bKind > 1.5 && _bKind < 2.5 ? 22.3 : (_bKind < 0.5 ? 21.8 : 23.4);
        float _mSubuh = _bKind > 2.5 ? smoothstep(28.35, 28.85, hh) * (1.0 - smoothstep(29.55, 29.85, hh)) * 0.55 : 0.0;
        float frac = max(smoothstep(_mOn, _mOn + 1.15, hh) * (1.0 - 0.72 * smoothstep(_mOff, _mOff + 3.2, hh)), _mSubuh);
        float _mDusk = max(uNight, smoothstep(17.10, 17.90, hh) * (1.0 - smoothstep(29.70, 30.15, hh)));
        vec2 mStep = vec2(max(cellSz.x * 2.4, 6.0), max(vFloor * 1.5, 4.8));
        vec2 mCoord = vec2(vUvW.x, vUvW.y) / mStep;
        vec2 mFw = max(fwUv / mStep, vec2(1e-4));
        vec2 mCid = floor(mCoord);
        vec2 mFr = fract(mCoord);
        float mFloorBand = smoothstep(0.14 - mFw.y, 0.24 + mFw.y, mFr.y) * smoothstep(0.92 + mFw.y, 0.80 - mFw.y, mFr.y);
        float mColBay = smoothstep(0.08 - mFw.x, 0.18 + mFw.x, mFr.x) * smoothstep(0.94 + mFw.x, 0.84 - mFw.x, mFr.x);
        float nyqX = smoothstep(0.28, 0.72, mFw.x);
        float nyqY = smoothstep(0.28, 0.72, mFw.y);
        float nyqAll = max(nyqX, nyqY);
        float mRnd = hash12(mCid * 3.71 + seed * 11.3);
        float fRnd = hash11(mCid.y * 5.13 + seed * 7.9);
        float _mStag = smoothstep(_mOn + fRnd * 0.75, _mOn + fRnd * 0.75 + 0.12, hh) * (1.0 - smoothstep(_mOff + fRnd * 3.2, _mOff + fRnd * 3.2 + 0.25, hh));
        float cellLit = step(0.42, mRnd) * mix(mColBay, 0.65, nyqX) * max(_mStag, _mSubuh);
        float rowAvg = (0.28 + 0.44 * fRnd) * mix(mFloorBand, 0.55, nyqY) * frac;
        float mLit = mix(cellLit * mFloorBand, rowAvg, nyqAll);
        vec3 mCol = mix(
          _bKind < 0.5
            ? (mRnd > 0.35 ? vec3(0.84, 0.93, 1.0) : vec3(1.0, 0.86, 0.62))
            : (mRnd > 0.84 ? vec3(0.82, 0.92, 1.0) : mRnd > 0.62 ? vec3(1.0, 0.84, 0.56) : vec3(1.0, 0.68, 0.34)),
          vec3(0.98, 0.80, 0.50), nyqAll * 0.75
        );
        float farCap = mix(1.45, 0.72, nyqAll);
        interior = mix(interior, mix(dayAmb * 0.36, mCol * farCap * mLit, _mDusk), lod);
      }
      // Smooth continuous multi-scale wall PBR (eliminates 15% brightness pop at uZoom = 0.72!)
      if (isRoof < 0.5 && !marbleS) {
        vec4 wp1 = texture2D(uWallPBR, vUvW * 0.16 + vec2(seed * 0.11, 0.0));
        float wallM0 = 1.0 - winMask;
        float zDet = smoothstep(0.55, 1.25, uPpm);
        float aoVal = wp1.b;
        float rVal = wp1.a;
        if (zDet > 0.005) {
          vec4 wp2 = texture2D(uWallPBR, vUvW * 0.72 + vec2(0.0, seed * 0.17));
          if (uQualityTier >= 0.5 || uZoom >= 1.85) {
            vec4 wp3 = texture2D(uWallPBR, vUvW * 2.25);
            aoVal = mix(wp1.b, mix(wp1.b, wp2.b * 0.7 + wp3.b * 0.3, 0.35 + 0.45 * closeK), zDet);
            rVal = mix(wp1.a, wp2.a * 0.55 + wp3.a * 0.45, (0.3 + 0.5 * closeK) * zDet);
            bumpH = (wp1.r * 0.42 + wp2.r * 0.38 + wp3.g * (0.22 + 0.38 * closeK)) * wallM0 * (1.0 - uCel * 0.92) * smoothstep(0.72, 1.35, uPpm);
          } else {
            aoVal = mix(wp1.b, mix(wp1.b, wp2.b, 0.35 + 0.45 * closeK), zDet);
            rVal = mix(wp1.a, wp2.a, (0.3 + 0.5 * closeK) * zDet);
            bumpH = (wp1.r * 0.54 + wp2.r * 0.46) * wallM0 * (1.0 - uCel * 0.92) * smoothstep(0.72, 1.35, uPpm);
          }
        }
        pbrAO = mix(1.0, aoVal, wallM0 * 0.85 * (1.0 - uCel * 0.90));
        pbrR = rVal;
        bCol *= pbrAO;
        float _tsH = mix(1.25, 0.65, uCel);
        float _tsAA = smoothstep(1.4, 3.2, _tsH / max(fwYb, 1e-3));
        float topShade = 1.0 - mix(0.28, 0.34, uCel) * (1.0 - smoothstep(0.0, _tsH + fwYb * 1.8, vInfo.w - vUvW.y)) * _tsAA;
        bCol *= mix(1.0, topShade, wallM0);
        if (zDet > 0.005 && (uQualityTier >= 0.5 || uZoom >= 1.85)) {
          float _ybW = max(0.0, vUvW.y - vMeta.w);
          float _ageW = hash11(seed * 73.1 + 0.41) * mix(1.0, 0.42, smoothstep(26.0, 58.0, vInfo.w));
          /* Layer 6 Jakarta Tropical Weathering: parapet runoff, window-sill AC drips, basal capillary dampness, & sun-faded plaster */
          float streak = smoothstep(0.46, 0.86, vnoise(vec2(vUvW.x * 0.62, seed * 3.7))) * (1.0 - smoothstep(0.0, 5.5 + 3.5 * hash11(seed), vInfo.w - vUvW.y));
          float _sillCol = 1.0 - smoothstep(0.04, 0.22, abs(fract(vUvW.x / max(bWin.x, 1.8) + 0.22) - 0.5));
          float _sillDrop = (1.0 - smoothstep(0.0, 0.42, fract(_ybW / max(vFloor, 2.8)))) * _sillCol * smoothstep(0.32, 0.88, _ageW);
          float grime = smoothstep(0.54, 0.90, fbm(vec2(vUvW.x * 0.14, vUvW.y * 0.07) + seed)) * (0.24 + 0.20 * _ageW);
          float splash = (1.0 - smoothstep(0.14, 1.55 + 0.55 * _ageW, _ybW)) * (0.65 + 0.35 * vnoise(vec2(vUvW.x * 0.55, seed * 2.1)));
          float _dampAlgae = splash * smoothstep(0.35, 0.85, _ageW) * 0.14;
          /* Sun-bleached paint fading & patchy repaint on older mid/low-rise plaster walls */
          float _fadeK = smoothstep(0.52, 0.94, _ageW) * smoothstep(2.2, 8.5, _ybW) * wallM0 * (1.0 - glass) * 0.16;
          float _lumaW = dot(bCol, vec3(0.2126, 0.7152, 0.0722));
          bCol = mix(bCol, vec3(_lumaW * 1.06), _fadeK * zDet * (1.0 - uCel));
          bCol = mix(bCol, bCol * vec3(0.84, 0.90, 0.80), _dampAlgae * wallM0 * zDet * (1.0 - uCel));
          bCol *= 1.0 - (0.12 * max(max(streak, grime), _sillDrop * 0.55) * wallM0 + 0.11 * splash) * (1.0 - uCel * 0.88) * zDet;
          pbrR = clamp(pbrR + (0.06 * _fadeK + 0.08 * grime) * zDet, 0.12, 0.98);
        }
        float _bBev = archBevelMask(vWN, uZoom) * wallM0 * (1.0 - uCel);
        bCol *= (1.0 + 0.065 * _bBev);
        pbrR = clamp(pbrR - 0.10 * _bBev, 0.12, 0.98);
      }
      /* Zoom-invariant typology layer (macro colors & metalness stay consistent across ALL zooms; ONLY sub-pixel mortar/seams fade via fwidth!) */
      float mRough = -1.0, mMetal = 0.0;
      if (isRoof < 0.5 && !marbleS && glass < 0.5 && uSrcMode < 0.01) {
        float det = 1.0 - smoothstep(0.015, 0.050, fwU), detBrick = 1.0 - smoothstep(0.012, 0.040, fwU), yb2 = vUvW.y - vMeta.w, wallM = 1.0 - winMask;
        float uid = floor(vUvW.x / 4.6 + seed * 3.0), uh = hash11(uid * 1.37 + seed * 7.1), uh2 = hash11(uid * 4.11 + seed * 2.3);
        bool kamp = vInfo.y > 6.28 && vInfo.y < 6.48;
        bool resBrick = vInfo.y > 6.04 && vInfo.y < 6.12;
        bool resConc = vInfo.y > 6.12 && vInfo.y < 6.20;
        bool resSiding = vInfo.y > 6.20 && vInfo.y < 6.28;
        if (ruko && yb2 > 0.0) {
          if (yb2 < 3.5 && uh < 0.6) {
            vec3 tc = uh < 0.25 ? vec3(0.86,0.86,0.83) : uh < 0.38 ? vec3(0.52,0.2,0.17) : uh < 0.5 ? vec3(0.3,0.42,0.52) : vec3(0.76,0.7,0.58);
            float tjLine = 0.0;
            if (det > 0.01) { vec2 tq = fract(vec2(vUvW.x, yb2) / 0.2); float tj = min(min(tq.x, 1.0 - tq.x), min(tq.y, 1.0 - tq.y)); tjLine = (1.0 - smoothstep(0.0, 0.05, tj)) * det; bumpH = mix(bumpH, smoothstep(0.0, 0.05, tj) * 0.45, wallM * det); }
            bCol = mix(bCol, srgb(tc) * (1.0 - 0.32 * tjLine), wallM); mRough = 0.22;
          } else if (yb2 > 3.5 && yb2 < vInfo.w - vMeta.w + 0.5 && uh2 < 0.27) {
            vec3 ac = uh2 < 0.08 ? vec3(0.72,0.73,0.74) : uh2 < 0.14 ? vec3(0.74,0.66,0.52) : uh2 < 0.19 ? vec3(0.16,0.3,0.55) : uh2 < 0.23 ? vec3(0.62,0.12,0.1) : vec3(0.88,0.88,0.86);
            float pVar = 0.97, pSeam = 0.0;
            if (det > 0.01) { vec2 pq = vec2(vUvW.x / 1.22, yb2 / 2.44), pf = fract(pq); float pj = min(min(pf.x, 1.0 - pf.x) * 1.22, min(pf.y, 1.0 - pf.y) * 2.44); pVar = mix(0.97, 0.94 + 0.06 * hash12(floor(pq) + uid), det); pSeam = (1.0 - smoothstep(0.0, 0.025, pj)) * det; bumpH = smoothstep(0.0, 0.025, pj) * 0.35 * det; }
            bCol = srgb(ac) * pVar * (1.0 - 0.45 * pSeam); winMask = 0.0; mRough = 0.28; mMetal = 0.58;
          }
        } else if (resBrick && yb2 > 0.25) {
          bool warmBr = hash11(seed * 19.3) < 0.62;
          vec3 avgBr = mix(srgb(vec3(0.58,0.56,0.53)), srgb(warmBr ? vec3(0.615,0.33,0.22) : vec3(0.39,0.335,0.305)), 0.84);
          vec3 brick = avgBr;
          if (detBrick > 0.01) {
            float row = floor(yb2 / 0.075); vec2 bq = vec2(vUvW.x / 0.23 + 0.5 * mod(row, 2.0), yb2 / 0.075), bf = fract(bq);
            float mj = min(min(bf.x, 1.0 - bf.x) * 0.23, min(bf.y, 1.0 - bf.y) * 0.075);
            vec3 brTone = warmBr ? mix(vec3(0.55,0.28,0.19), vec3(0.68,0.38,0.25), hash12(floor(bq))) : mix(vec3(0.33,0.29,0.27), vec3(0.45,0.38,0.34), hash12(floor(bq)));
            vec3 brDet = mix(srgb(vec3(0.58,0.56,0.53)), srgb(brTone), smoothstep(0.0, 0.011, mj));
            brick = mix(avgBr, brDet, detBrick);
            bumpH = mix(bumpH, smoothstep(0.0, 0.013, mj) * 0.72, wallM * detBrick);
          }
          bCol = mix(bCol, brick, wallM * 0.92); mRough = 0.88;
        } else if (resConc && yb2 > 0.25) {
          float cGrain = fbm(vec2(vUvW.x * 0.55, yb2 * 0.45) + seed);
          float cLine = 0.0;
          if (det > 0.01) {
            vec2 cq = vec2(vUvW.x / 1.4, yb2 / 1.15), cf = fract(cq);
            float cj = min(min(cf.x, 1.0 - cf.x) * 1.4, min(cf.y, 1.0 - cf.y) * 1.15);
            float tie = 1.0 - smoothstep(0.03, 0.055, length((cf - 0.5) * vec2(1.4, 1.15)));
            cLine = (0.20 * (1.0 - smoothstep(0.0, 0.018, cj)) + 0.16 * tie) * det;
            bumpH = mix(bumpH, smoothstep(0.0, 0.02, cj) * 0.35 - tie * 0.25, wallM * det);
          }
          bCol = mix(bCol, bCol * (0.90 + 0.16 * cGrain) * (1.0 - cLine), wallM); mRough = 0.86;
        } else if (resSiding && yb2 > 0.3) {
          if (det > 0.01) {
            float sf = fract(yb2 / 0.24);
            float sLine = 1.0 - smoothstep(0.0, 0.14, sf);
            bCol *= 1.0 - 0.14 * sLine * det * wallM;
            bumpH = mix(bumpH, (0.3 + 0.7 * sf) * 0.42, wallM * det);
          }
          mRough = 0.72;
        } else if (kamp && vInfo.w < 8.8 && yb2 > 0.3) {
          float kw = hash11(seed * 47.3);
          if (kw < 0.30) {
            float bm = smoothstep(0.36, 0.52, fbm(vec2(vUvW.x * 0.35, yb2 * 0.5) + seed * 3.1)) * (kw < 0.14 ? 1.0 : step(1.4, yb2));
            vec3 avgKB = mix(srgb(vec3(0.55,0.53,0.5)), srgb(vec3(0.615,0.34,0.225)), 0.84);
            vec3 brick = avgKB;
            if (detBrick > 0.01) {
              float row = floor(yb2 / 0.075); vec2 bq = vec2(vUvW.x / 0.23 + 0.5 * mod(row, 2.0), yb2 / 0.075), bf = fract(bq); float mj = min(min(bf.x, 1.0 - bf.x) * 0.23, min(bf.y, 1.0 - bf.y) * 0.075);
              vec3 brD = mix(srgb(vec3(0.55,0.53,0.5)), srgb(mix(vec3(0.56,0.29,0.19), vec3(0.67,0.39,0.26), hash12(floor(bq)))), smoothstep(0.0, 0.012, mj));
              brick = mix(avgKB, brD, detBrick);
              bumpH = mix(bumpH, smoothstep(0.0, 0.014, mj) * 0.85, bm * wallM * detBrick);
            }
            bCol = mix(bCol, brick, bm * wallM); mRough = mix(mRough < 0.0 ? 0.88 : mRough, 0.96, bm);
          } else if (kw < 0.54) {
            float cm = step(kw < 0.40 ? 0.3 : 2.6, yb2);
            vec3 rawC = srgb(mix(vec3(0.52,0.52,0.51), vec3(0.61,0.60,0.58), fbm(vec2(vUvW.x * 0.45, yb2 * 0.35) + seed)));
            bCol = mix(bCol, rawC, cm * wallM * 0.88); mRough = mix(mRough < 0.0 ? 0.88 : mRough, 0.94, cm);
          } else if (kw < 0.72 && yb2 > 2.9) {
            float plk = 0.0; vec3 wd = srgb(vec3(0.51, 0.395, 0.285));
            if (det > 0.01) {
              plk = (1.0 - smoothstep(0.0, 0.03, abs(fract(vUvW.x / 0.28) - 0.5))) * det;
              vec3 wdDet = srgb(mix(vec3(0.46,0.35,0.25), vec3(0.56,0.44,0.32), hash11(floor(vUvW.x / 0.28) + seed)));
              wd = mix(wd, wdDet, det) * (1.0 - 0.28 * plk);
              bumpH = mix(bumpH, (1.0 - plk) * 0.55, wallM * det);
            }
            bCol = mix(bCol, wd, wallM * 0.9); mRough = 0.86;
          }
        } else if (!ruko && !kamp && vInfo.w > 8.0 && (vInfo.y < 0.5 || (vInfo.y > 2.5 && vInfo.y < 3.5))) {
          /* Cladding panel ACP anodized logam (komersial/mal/kantor modern) + sambungan batu travertine/granit ashlar (menara batu!) */
          float acpH = hash11(seed * 59.3);
          float acpB = step(0.58, acpH) * step(vInfo.w, 42.0);
          if (acpB > 0.5) {
            float acpT = hash11(seed * 61.1);
            vec3 ac = acpT < 0.30 ? vec3(0.75, 0.77, 0.80)
                    : acpT < 0.58 ? vec3(0.83, 0.78, 0.70)
                    : acpT < 0.80 ? vec3(0.32, 0.36, 0.42)
                    : vec3(0.66, 0.58, 0.48);
            float seamA = 0.0, panelV = 0.98;
            if (det > 0.01) {
              vec2 pq = vec2(vUvW.x / 1.22, yb2 / 2.44), pf = fract(pq);
              float pj = min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y));
              seamA = (1.0 - smoothstep(0.0, 0.022, pj)) * det;
              panelV = mix(0.98, 0.94 + 0.08 * hash12(floor(pq) + seed * 3.1), det);
              bumpH = mix(bumpH, smoothstep(0.0, 0.022, pj) * 0.38, wallM * det);
            }
            bCol = mix(bCol, srgb(ac) * panelV * (1.0 - 0.42 * seamA), wallM); mRough = 0.28; mMetal = 0.56;
          } else if (det > 0.01) {
            vec2 pq = vec2(vUvW.x / 1.85, yb2 / 1.25), pf = fract(pq);
            float pj = min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y));
            float stVar = mix(1.0, 0.95 + 0.09 * hash12(floor(pq) + seed * 2.3), det * wallM);
            bCol *= stVar * (1.0 - 0.17 * (1.0 - smoothstep(0.0, 0.016, pj)) * det * wallM);
            bumpH -= (1.0 - smoothstep(0.0, 0.016, pj)) * 0.28 * wallM * det;
          }
        }
        if (kamp || ruko) bCol *= 1.0 - 0.16 * (1.0 - smoothstep(0.1, 0.9, yb2)) * smoothstep(0.35, 0.65, fbm(vec2(vUvW.x * 0.3, seed)));
      }
      float _bldAoTex = uQualityTier < 0.5 ? texture2D(uAOTex, mapUV(vWPos)).r : 1.0;
      float aoW = isRoof > 0.5
        ? (uQualityTier < 0.5 ? mix(0.88, 1.0, _bldAoTex) : 1.0)
        : mix(uQualityTier < 0.5 ? (0.68 + 0.14 * _bldAoTex) : 0.78, 1.0, 1.0 - exp(-vWPos.y / 4.6));
      /* 6 warna kaca curtain wall Grade-A Jakarta (safir biru, zamrud teal, perak gletser, perunggu asap, biru kobalt, platinum!) */
      float gt = hash11(seed * 41.3);
      vec3 cwTint = gt < 0.22 ? vec3(0.05,0.14,0.26)
                  : gt < 0.42 ? vec3(0.05,0.19,0.21)
                  : gt < 0.58 ? vec3(0.14,0.20,0.26)
                  : gt < 0.74 ? vec3(0.17,0.13,0.09)
                  : gt < 0.88 ? vec3(0.08,0.15,0.28)
                  : vec3(0.13,0.15,0.18);
      vec3 glassC = mix(vec3(0.04,0.055,0.075), cwTint, glass);
      vec3 fcol = mix(bCol, glassC, winMask);
      if (uSrcMode > 0.0) { fcol = mix(fcol, srgb(srcCol(vMeta.y)), 0.72 * uSrcMode); winMask *= 1.0 - uSrcMode; interior *= 1.0 - uSrcMode; }
      fcol = mix(fcol, srgb(glass > 0.5 ? vec3(0.42,0.46,0.51) : vec3(0.74,0.70,0.64)), frameMask * winMask);
      float _lensHit = 0.0;
      if (uLensMix > 0.001) {
        float fid = floor(vMeta.x + 0.5);
        vec2 lutUv = vec2((mod(fid, 512.0) + 0.5) / 512.0, (floor(fid / 512.0) + 0.5) / 512.0);
        vec4 lut = (fid >= 0.0 && fid < 262144.0) ? texture2D(uLensLUT, lutUv) : vec4(0.0);
        if (lut.a > 0.01) {
          float lensK = clamp(uLensMix * lut.a, 0.0, 1.0);
          _lensHit = lensK;
          float formShade = clamp(0.84 + 0.24 * dot(fcol, vec3(0.2126, 0.7152, 0.0722)), 0.80, 1.06) * mix(1.0, pbrAO, 0.42) * mix(1.0, 0.93, step(0.5, isRoof));
          fcol = mix(fcol, lut.rgb * formShade, lensK * 0.92);
          winMask *= 1.0 - 0.85 * lensK;
          interior *= 1.0 - 0.90 * lensK;
        } else {
          float lumaU = dot(fcol, vec3(0.2126, 0.7152, 0.0722));
          vec3 mutedSlate = mix(vec3(lumaU), srgb(vec3(0.47, 0.51, 0.57)), 0.52) * (0.84 + 0.22 * lumaU);
          fcol = mix(fcol, mutedSlate, uLensMix * 0.86);
          winMask *= 1.0 - 0.72 * uLensMix;
          interior *= 1.0 - 0.85 * uLensMix;
        }
      }
      ${CEL_BUILDING_GLSL}
      float _wBld = wetAt(vWPos.xz);
      /* Atap, fasad, & kaca bangunan di bawah awan hujan langsung tampak lembap & menggelap alami sementara blok kering sebelahnya tetap cerah! */
      diffuseColor.rgb = fcol * aoW * (1.0 - mix(0.22, 0.28, step(0.5, isRoof)) * _wBld * (1.0 - winMask)) * (1.0 - 0.08 * _wBld * winMask * (1.0 - frameMask));`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        /* Uniform-flow screen derivatives + smooth overview fadeout (uZoom 0.68..1.55) -> ZERO bump/reveal normal aliasing saat zoom out! */
        vec2 dBump = clamp(vec2(dFdx(bumpH), dFdy(bumpH)), vec2(-0.09), vec2(0.09));
        float nFade = smoothstep(0.68, 1.50, uZoom);
        if (nFade > 0.005) {
          vec3 baseN = normal;
          float bk = (isRoof > 1.5 ? 0.056 : 0.034) * (0.38 + 0.62 * closeK) * (1.0 - smoothstep(0.035, 0.16, fwU)) * (1.0 - uCel * 0.88) * smoothstep(0.0, 0.35, 1.0 - winMask) * smoothstep(0.68, 1.60, uZoom);
          vec3 wallN = bumpN(-vViewPosition, baseN, dBump * bk * 12.0, faceDirection);
          vec3 pN = normalize(vWN + vTan * (paneTilt.x * 0.50) + vec3(0.0, 1.0, 0.0) * (paneTilt.y * 0.50));
          vec3 glassN = normalize((viewMatrix * vec4(pN, 0.0)).xyz);
          vec3 outN = normalize(mix(wallN, glassN, clamp(winMask * (1.0 - frameMask) * nFade, 0.0, 1.0)));
          if (isReveal > 0.01 && dot(revealN, revealN) > 1e-6) {
            outN = normalize(mix(outN, normalize((viewMatrix * vec4(revealN, 0.0)).xyz), clamp(isReveal * nFade, 0.0, 1.0)));
          }
          normal = outN;
        }
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <opaque_fragment>', `float dayK = clamp(length(uSunCol) * 0.8, 0.0, 1.0);
      outgoingLight *= mix(1.0, mix(0.68, 1.0, glassSun), winMask * (1.0 - frameMask) * dayK);
      #include <opaque_fragment>`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float baseR = isRoof > 1.5 ? mix(0.36, 0.60, pbrR) : mix(0.72, 0.92, pbrR);
      if (isZincR > 0.5) baseR = mix(0.28, 0.60, pbrR);
      /* [UNIFIED TOKSVIG OVERVIEW PBR AA] Naikkan roughness halus di SEMUA permukaan (kaca, genteng, seng, marmer, ACP, dinding) saat zoom out -> nol shimmer/firefly! */
      float tokR = (1.0 - smoothstep(0.35, 1.45, uPpm)) * 0.28;
      float _farB = 1.0 - smoothstep(0.42, 1.35, uZoom);
      roughnessFactor = mix(baseR, mix(0.10, 0.05, glass) + tokR, winMask * (1.0 - frameMask * 0.65));
      roughnessFactor = mix(roughnessFactor, max(roughnessFactor, mix(0.32, 0.48, 1.0 - glass)), _farB * winMask * 0.72);
      if (marbleS) roughnessFactor = mix(0.30 + 0.18 * pbrR, 0.54, _farB * 0.70);
      if (mRough >= 0.0) roughnessFactor = mix(roughnessFactor, mRough + (pbrR - 0.5) * 0.1, 1.0 - winMask);
      /* Smoothing khusus atap genteng, seng bergelombang, & dinding saat zoom out */
      if (isRoof > 0.5) roughnessFactor = mix(roughnessFactor, max(roughnessFactor, isZincR > 0.5 ? 0.58 : 0.66), _farB * 0.78);
      else roughnessFactor = mix(roughnessFactor, max(roughnessFactor, mix(0.54, 0.82, 1.0 - mMetal)), _farB * (1.0 - winMask) * 0.68);
      /* Roughness basah fisik: atap genteng/beton (0.28..0.34), atap seng (0.22..0.28), dinding vertikal terlindung (0.36..0.44), & kaca hujan ber-streak! */
      float _wRainB = rainAt(vWPos.xz);
      float _wRoughTgt = isZincR > 0.5 ? mix(0.22, 0.28, _wRainB) : (isRoof > 0.5 ? mix(0.28, 0.34, _wRainB) : 0.38);
      roughnessFactor = mix(roughnessFactor, min(roughnessFactor, _wRoughTgt), _wBld * (1.0 - winMask) * (isRoof > 0.5 ? 0.78 : 0.58));
      /* Procedural building glass panes rain wetness roughness response: slick wet sheen + subtle active raindrop streak modulation */
      float _wGlassStreak = 0.5 + 0.5 * vnoise(vec2(vUvW.x * 1.8, vUvW.y * 0.35 - uTime * 0.85));
      float _wGlassTgt = mix(0.035, 0.115, _wRainB * _wGlassStreak);
      roughnessFactor = mix(roughnessFactor, _wGlassTgt, _wBld * winMask * (1.0 - frameMask) * (1.0 - _farB * 0.65) * 0.72);
      roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.28), _wBld * winMask * frameMask * 0.60);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      /* Kaca arsitektural adalah dielektrik (F0 ~0.04..0.08, BUKAN logam 0.76!); hanya ACP & atap seng yang metalik */
      metalnessFactor = max(max(winMask * (0.04 + glass * 0.06), mMetal * (1.0 - winMask)), isZincR * 0.54);`);
    /* Kaca, genteng, & atap basah konservatif energi: diredam oleh skyOccAt(vWPos.xz) di bawah awan hujan agar atap & menara tidak silau putih! */
    sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      #if defined( RE_IndirectSpecular )
      float ndvG = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
      float fresG = 0.08 + 0.92 * pow(1.0 - ndvG, 3.6);
      float _specZoomK = (1.0 - smoothstep(0.10, 0.30, fwU * 0.45)) * smoothstep(0.40, 1.15, uZoom);
      float _skyReflOcc = uQualityTier < 0.5 ? texture2D(uAOTex, mapUV(vWPos)).r : textureLod(uHeightTex, mapUV(vWPos), 0.0).b;
      float _aoReflG = mix(0.48 + 0.52 * _skyReflOcc, 1.0, smoothstep(14.0, 58.0, vWPos.y));
      float _bSkyOcc = skyOccAt(vWPos.xz);
      float roofSpec = (isRoof > 1.5 ? 0.16 : isZincR > 0.5 ? 0.30 : 0.0) * fresG * (0.35 + 0.65 * _specZoomK) * (1.0 - uCel * 0.75);
      float _winBoost = winMask * (1.0 - frameMask) * (0.30 + 0.58 * glass) * (0.40 + 0.75 * fresG) * (0.55 + 0.45 * _specZoomK) * _aoReflG;
      _winBoost *= mix(1.0, 0.65, 1.0 - smoothstep(0.40, 1.15, uZoom));
      radiance *= clamp(1.0 + (_winBoost + roofSpec) * _bSkyOcc, 1.0, 1.78) * mix(1.0, 0.62, _wBld * (1.0 - winMask) * (1.0 - _bSkyOcc));
      #endif`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
      /* Kilau spekular matahari (Fresnel Glint kaca) & Raking Light seluruh Time-of-Day DIGERBANG bayangan nyata (_litB) & transmisi awan (_sunTrans) -> NOL glint palsu di tengah hujan! */
      { vec3 _V = normalize(vViewPosition), _N = normalize(normal), _Lv = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        vec3 _H = normalize(_V + _Lv);
        float _ndH = max(dot(_N, _H), 0.0);
        float _albLb = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.04);
        float _litB = smoothstep(0.02, 0.22, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) / _albLb) * _sunTrans;
        /* Matahari rendah (pagi Timur & sore Barat) -> Kaplanyan specVar Blinn-Phong AA + energy-conserving gain mencegah fireflies HDR! */
        float _lowSunB = (1.0 - smoothstep(0.18, 0.60, uSunDir.y)) * smoothstep(0.01, 0.08, uSunDir.y) * (1.0 - uMoonK) * (1.0 - uOvercast * 0.72) * _sunTrans;
        vec3 _dNdx = dFdx(_N), _dNdy = dFdy(_N);
        float _specVar = clamp(dot(_dNdx, _dNdx) + dot(_dNdy, _dNdy), 0.0, 0.5);
        float _spFade = 1.0 - smoothstep(0.06, 0.22, fwU * 0.48);
        float _spZ = smoothstep(0.45, 1.35, uZoom);
        float _spK = _spFade * _spZ;
        float _spExp0 = mix(16.0, mix(34.0, 96.0, glass), _spK);
        float _spExp = _spExp0 / (1.0 + _spExp0 * _specVar * 3.0);
        float _spGain = (_spExp + 2.0) / (_spExp0 + 2.0);
        float _spG = (pow(_ndH, _spExp) * _spGain * (1.55 + _lowSunB * 1.75) * (0.22 + 0.78 * _spK) + pow(_ndH, 14.0) * (0.30 + _lowSunB * 0.34) * (0.56 + 0.44 * _spZ)) * winMask * (1.0 - frameMask);
        float _spRExp0 = isZincR > 0.5 ? 48.0 : 30.0;
        float _spRExp = _spRExp0 / (1.0 + _spRExp0 * _specVar * 3.0);
        float _spRGain = (_spRExp + 2.0) / (_spRExp0 + 2.0);
        float _spR = (pow(_ndH, _spRExp) * _spRGain * (isRoof > 1.5 ? 0.30 : isZincR > 0.5 ? 0.56 : 0.0)) * (isZincR > 0.5 ? (0.25 + 0.75 * ribAA) : 1.0) * (0.28 + 0.72 * _spZ);
        vec3 _glintC = mix(uSunCol * (1.76 + _lowSunB * 0.62), uSunCol * 1.25 + uSkyHorCol * 0.14, uMoonK);
        reflectedLight.directSpecular += _glintC * (_spG * (0.62 + 0.78 * glass) + _spR) * _litB * (1.0 - uCel * 0.65);
        float _fresRim = pow(1.0 - clamp(dot(_N, _V), 0.0, 1.0), 2.5);
        float _hTop = smoothstep(0.30, 1.0, clamp(vUvW.y / max(vInfo.w, 3.0), 0.0, 1.0));
        float _sunSide = smoothstep(0.04, 0.52, dot(_N, _Lv));
        /* Fresnel glint kaca & kilau spekular tipis fasad menghadap matahari (Kaplanyan varDamp -> nol sparkle/shimmer saat zoom out!) */
        float _varDamp = 1.0 / (1.0 + _specVar * 8.0);
        float _glassSun = winMask * (1.0 - frameMask) * _sunSide * _litB * (0.36 + 0.58 * glass) * (0.44 + 0.76 * _fresRim) * (1.0 + _lowSunB * 0.95) * (0.54 + 0.46 * _spZ) * (1.0 - uCel * 0.70) * _varDamp;
        float _rimK = _fresRim * _sunSide * _litB * (isRoof > 0.5 ? 0.18 : (0.18 + 0.26 * _hTop)) * (1.0 + _lowSunB * 0.65) * (0.54 + 0.46 * _spZ) * (1.0 - uCel * 0.80) * (1.0 - _wBld * 0.4) * _varDamp;
        /* Kilau spekular arsitektural halus pada fasad beton/plester/batu/ACP menghadap matahari (terjaga dari atap & bebas blowout bloom) */
        float _wallSheen = pow(_ndH, 9.0) * (0.06 + 0.10 * _fresRim) * (1.0 + _lowSunB * 0.45) * (1.0 - winMask) * (1.0 - step(0.5, isRoof)) * _sunSide * _litB * (0.58 + 0.42 * _spZ) * (1.0 - uMoonK * 0.65) * (1.0 - uCel) * _varDamp;
        reflectedLight.directSpecular += _glintC * (_rimK * 0.48 + _glassSun * 0.68 + _wallSheen);
        /* Hapus suntikan directDiffuse ganda siang hari (sumber bleaching matahari!); sisakan sentuhan raking tipis khusus golden hour! */
        reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * _sunSide * _litB * (1.0 - winMask * 0.65) * (0.05 * _lowSunB) * (1.0 - uCel); }
      reflectedLight.directSpecular *= mix(1.0, 0.32, _wBld * (1.0 - winMask)) * mix(1.0, 0.65, uNight * (1.0 - winMask));`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      /* Hukum Fresnel Transmisi: sudut tegak tembus melihat interior ruangan, sudut miring didominasi cermin langit! */
      float _ndvInt = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      float _transInt = mix(0.45 + 0.55 * _ndvInt, 1.0, uNight);
      totalEmissiveRadiance += interior * winMask * (1.0 - 0.18 * glass * (1.0 - uNight)) * _transInt;
      /* LAMPU DEKORATIF ARSITEKTURAL SE-KOTA MALAM HARI (staged ignition per gedung mengikuti jam uHour!) */
      if (isRoof < 0.5) {
        float _hhD = uHour < 12.0 ? uHour + 24.0 : uHour;
        float _dh = hash11(seed * 23.7 + 1.9);
        float _crOn = 17.65 + _dh * 0.58, _crOff = 28.90 + hash11(seed * 6.3) * 0.85;
        float _crGate = smoothstep(_crOn, _crOn + 0.08, _hhD) * (1.0 - smoothstep(_crOff, _crOff + 0.10, _hhD)) * max(uNight, smoothstep(17.55, 18.10, _hhD) * (1.0 - smoothstep(29.60, 30.0, _hhD)));
        float _lbOn = 17.18 + hash11(seed * 8.1) * 0.42, _lbOff = 22.80 + hash11(seed * 3.9) * 6.8;
        float _lbGate = smoothstep(_lbOn, _lbOn + 0.08, _hhD) * (1.0 - smoothstep(_lbOff, _lbOff + 0.12, _hhD)) * max(uNight, smoothstep(17.12, 17.85, _hhD) * (1.0 - smoothstep(29.65, 30.05, _hhD)));
        if (_crGate > 0.005 || _lbGate > 0.005) {
          float _ybN = vUvW.y - vMeta.w, _topD = vInfo.w - vUvW.y;
          vec3 _decCol = _dh < 0.42 ? vec3(1.0, 0.80, 0.46) : _dh < 0.70 ? vec3(0.95, 0.94, 0.88) : _dh < 0.88 ? vec3(0.45, 0.82, 1.0) : vec3(1.0, 0.62, 0.34);
          vec3 _decEm = vec3(0.0);
          if (vInfo.w > 18.0 && _dh < 0.86 && _crGate > 0.005) {
            float _cw = max(0.54, fwYb * 1.5);
            float _crownL = (1.0 - smoothstep(_cw * 0.30, _cw * 1.25, abs(_topD - 0.55))) * min(1.0, 0.54 / _cw) * (1.0 - winMask * 0.4);
            _decEm += _decCol * _crownL * _crGate * (vInfo.w > 45.0 ? 1.04 : 0.78);
          }
          if (vInfo.w > 32.0 && hash11(seed * 41.9) < 0.52 && _ybN > 6.0 && _topD > 1.2 && _crGate > 0.005) {
            float _vx = abs(fract(vUvW.x / 18.0 + seed * 0.13) - 0.5);
            float _vFw = fwUv.x / 18.0;
            float _vw = max(0.016, _vFw * 1.4);
            float _vRib = (1.0 - smoothstep(_vw * 0.45, _vw * 1.35, _vx)) * min(1.0, 0.016 / _vw) * (1.0 - smoothstep(0.18, 0.55, fwUv.x));
            _decEm += _decCol * _vRib * _crGate * 0.68 * (1.0 - winMask * 0.5);
          }
          if ((ruko || vInfo.w > 14.0) && _ybN > 0.2 && _ybN < 4.2 && _lbGate > 0.005) {
            float _lw = max(0.38, fwYb * 1.5);
            float _lob = (1.0 - smoothstep(0.0, _lw, abs(_ybN - 3.45))) * min(1.0, 0.38 / _lw) * 0.65 + (1.0 - smoothstep(0.2, 3.8, _ybN)) * 0.18;
            _decEm += vec3(1.0, 0.78, 0.48) * _lob * _lbGate * (1.0 - winMask * 0.5) * (ruko ? 0.78 : 0.56);
          }
          if (vInfo.w > 20.0 && (1.0 - winMask) > 0.5 && _crGate > 0.005) {
            float _upG = exp(-_ybN / 7.5) * 0.14 + exp(-max(_topD, 0.0) / 4.5) * 0.12;
            _decEm += diffuseColor.rgb * _decCol * _upG * _crGate * 0.30;
          }
          totalEmissiveRadiance += min(_decEm, vec3(1.08)) * (1.0 - uLensMix * 0.88);
        }
      }
      if (uNight > 0.01 && _lensHit > 0.01) totalEmissiveRadiance += diffuseColor.rgb * (_lensHit * uNight * 0.24);
      if (marbleS || (vInfo.y > 3.15 && vInfo.y < 3.35 && isRoof < 0.5)) totalEmissiveRadiance += uNight * (1.0 - winMask) * floodLight(normalize((vec4(normal, 0.0) * viewMatrix).xyz), vWPos, diffuseColor.rgb);
      totalEmissiveRadiance = min(totalEmissiveRadiance, vec3(1.18));`);
  });
}

  Object.assign(ctx, {
    buildingMat
  });
}
