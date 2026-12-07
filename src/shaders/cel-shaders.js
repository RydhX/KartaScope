/* ============================================================================
   CEL-SHADERS.JS — 3-BAND EDITORIAL LIGNE CLAIRE PRINT ENGINE (v3)
   Fix total:
   - 3-band cel lighting sejati (Sunlit Warm -> Cool Mid-Wall -> Deep Luminous Shadow)
     dengan fillL=0 & rimL=0 di Cel-World -> bayangan gedung & monumen 100% TEGAS!
   - Nol overexposure / tembok putih gosong (daySunC terkendali <= 1.04!)
   - Arsiran pena arsitektur diagonal hidup di bidang bayangan siang/sore
   - Jendela anime biru-langit + diagonal slash lebar terbaca di makro
   - Tanah & plaza digambar grid paving pena + Malam Prussian-blue sejati!
   ============================================================================ */

/* 1) 3-BAND AESTHETIC CEL LIGHTING + REAL CAST SHADOWS + DIAGONAL SHADOW HATCH */
export const CEL_LIGHTING_GLSL = `
if (uCel > 0.001) {
  vec3 celAlb = max(diffuseColor.rgb, vec3(0.025));
  /* Di Cel-World, fillL & rimL = 0, jadi directDiffuse 100% murni dari sun + shadowMap!
     celD ~ 0.0 di bayangan jatuh / sisi membelakangi matahari; 0.25..0.75 di sisi miring; 0.8..2.6 di sisi menghadap matahari */
  float celD = dot(reflectedLight.directDiffuse / celAlb, vec3(0.2126, 0.7152, 0.0722));
  float warmF = smoothstep(0.02, 0.55, 1.0 - max(uSunDir.y, 0.0));

  /* SINKRON 100% DENGAN WORLD-B-TOON.JS: 3-BAND + DEEP DARK ANCHORS + WARM GROUND BOUNCE GI! */
  float bandMid = smoothstep(0.12, 0.24, celD);
  float bandSun = smoothstep(0.64, 0.80, celD);

  vec3 dayShC  = mix(vec3(0.24, 0.27, 0.44), vec3(0.23, 0.17, 0.36), warmF);
  vec3 dayMidC = mix(vec3(0.60, 0.65, 0.76), vec3(0.70, 0.54, 0.52), warmF);
  vec3 daySunC = mix(vec3(0.92, 0.85, 0.77), vec3(0.98, 0.73, 0.56), warmF);

  /* Arsiran pena diagonal tajam di Band 0 */
  float hLine = smoothstep(0.56, 0.82, sin((gl_FragCoord.x + gl_FragCoord.y) * 0.92));
  float hatch = (1.0 - bandMid) * (1.0 - uNight) * hLine * 0.18;

  /* Warm Ground Bounce GI di celah teduh dekat tanah */
  float skyVisC = texture2D(uAOTex, mapUV(vWPos)).r;
  float gBounceC = (1.0 - bandMid) * exp(-max(vWPos.y, 0.0) / 22.0) * skyVisC;
  vec3 bounceColC = mix(vec3(0.09, 0.07, 0.05), vec3(0.14, 0.07, 0.04), warmF) * gBounceC;

  vec3 litCol = mix(dayShC * (1.0 - hatch) + bounceColC, dayMidC, bandMid);
  litCol = mix(litCol, daySunC, bandSun);
  vec3 celDay = celAlb * litCol * mix(1.0, 0.84, uWet);

  /* MALAM PRUSSIAN-BLUE / AUBERGINE SEJATI: siluet tenang & dalam, cahaya jendela & lentera jadi fokus */
  float moonLit = smoothstep(0.03, 0.08, celD);
  vec3 celNight = celAlb * mix(vec3(0.075, 0.105, 0.225), vec3(0.165, 0.235, 0.430), moonLit);
  vec3 celBase = mix(celDay, celNight, uNight);

  /* Spekular cel 1-step halus (hanya permukaan kilap / kaca / air) */
  float spL = dot(reflectedLight.directSpecular, vec3(0.2126, 0.7152, 0.0722));
  vec3 celSpec = vec3(0.98, 0.88, 0.76) * step(0.14, spL) * 0.24 * (1.0 - uNight * 0.55);

  /* Rim-light tipis estetis HANYA di tepi siluet yang kena matahari (terkendali biar gak bikin dinding gosong!) */
  vec3 NvC = normalize(normal), VvC = normalize(vViewPosition);
  vec3 sunVC = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  float fres = smoothstep(0.50, 0.64, 1.0 - max(dot(NvC, VvC), 0.0));
  float rimMask = fres * mix(smoothstep(0.05, 0.45, dot(NvC, sunVC)) * bandMid, 0.80, uNight);
  vec3 rimCol = mix(mix(vec3(1.05, 0.88, 0.70), vec3(1.18, 0.78, 0.54), warmF) * 0.42, vec3(0.42, 0.64, 0.98) * 0.48, uNight);

  vec3 celOut = celBase + celSpec + totalEmissiveRadiance * mix(1.06, 1.42, uNight) + celAlb * rimCol * rimMask;
  outgoingLight = mix(outgoingLight, celOut, uCel);
}
`;

/* 2) EDITORIAL LIGNE-CLAIRE ARCHITECTURE: MACRO-READABLE SKY-SLASH WINDOWS, SLATE-BLUE ROOFS, BOLD EAVES */
export const CEL_BUILDING_GLSL = `
float _celFwX = fwidth(vWPos.x);
float _celFwXZ = _celFwX + fwidth(vWPos.z);
float _celFwUvY = fwidth(vUvW.y);
if (uCel > 0.001) {
  float hRel = clamp((vUvW.y - vMeta.w) / max(vInfo.w - vMeta.w, 3.0), 0.0, 1.0);
  float palH = hash11(seed * 19.37 + 0.5);
  float roofH = hash11(seed * 31.71 + 1.2);
  bool isKampC = vInfo.y > 5.5 && vInfo.y < 6.5;
  bool isRumahC = vInfo.y > 4.5 && vInfo.y < 5.5;
  bool isTallC = vInfo.w > 26.0;
  float wSun = smoothstep(0.02, 0.55, 1.0 - max(uSunDir.y, 0.0));

  vec3 celF = fcol;
  if (isRoof > 0.5) {
    /* ATAP SLATE-BIRU BAJA + TERAKOTA DEBU + OKER HANGAT + GARIS GENTENG/KANOPI TINTA */
    vec3 rPal = isRoof > 1.5
      ? (roofH < 0.44 ? vec3(0.33, 0.46, 0.57) : roofH < 0.70 ? vec3(0.68, 0.39, 0.34) : roofH < 0.88 ? vec3(0.26, 0.37, 0.49) : vec3(0.75, 0.53, 0.40))
      : (isZincR > 0.5
          ? (roofH < 0.48 ? vec3(0.38, 0.51, 0.61) : roofH < 0.76 ? vec3(0.66, 0.42, 0.36) : vec3(0.58, 0.64, 0.70))
          : (roofH < 0.55 ? vec3(0.56, 0.63, 0.70) : vec3(0.74, 0.69, 0.64)));
    celF = srgb(rPal);
    if (isRoof > 1.5) {
      float rowP = fract(dot(vWPos.xz, vec2(0.707, 0.707)) * 0.55 + seed);
      float rowInk = 1.0 - smoothstep(0.05, 0.14, abs(rowP - 0.5));
      float lodR = 1.0 - smoothstep(0.18, 0.52, _celFwXZ);
      celF = mix(celF, srgb(vec3(0.12, 0.10, 0.19)), rowInk * lodR * 0.42);
    } else {
      vec2 rp = abs(fract(vWPos.xz * 0.16 + seed) - 0.5);
      float rLine = (1.0 - smoothstep(0.44, 0.49, max(rp.x, rp.y))) * (1.0 - smoothstep(0.14, 0.44, _celFwX));
      celF = mix(celF, srgb(vec3(0.16, 0.14, 0.24)), rLine * 0.34);
    }
  } else {
    /* DINDING EDITORIAL TERKENDALI (tidak mendekati 1.0 putih gosong!): persik-aprikot, pasir-krem, terakota, slate-biru */
    vec3 wPal = isKampC
      ? (palH < 0.28 ? vec3(0.84, 0.66, 0.54) : palH < 0.52 ? vec3(0.78, 0.52, 0.44) : palH < 0.74 ? vec3(0.55, 0.65, 0.73) : palH < 0.90 ? vec3(0.85, 0.77, 0.68) : vec3(0.66, 0.71, 0.76))
      : isRumahC
        ? (palH < 0.42 ? vec3(0.85, 0.78, 0.69) : palH < 0.72 ? vec3(0.82, 0.66, 0.55) : vec3(0.58, 0.67, 0.75))
        : isTallC
          ? (palH < 0.38 ? vec3(0.62, 0.70, 0.77) : palH < 0.72 ? vec3(0.82, 0.75, 0.67) : vec3(0.50, 0.60, 0.69))
          : (palH < 0.38 ? vec3(0.84, 0.74, 0.64) : palH < 0.70 ? vec3(0.78, 0.58, 0.49) : vec3(0.57, 0.67, 0.74));
    /* Gradasi vertikal halus dari kaki gedung lebih dalam ke atas lebih cerah -> bikin menara bervolume! */
    vec3 wallClean = srgb(wPal) * mix(vec3(0.76, 0.78, 0.90), vec3(1.02, 0.99, 0.95), hRel);
    /* Garis teritis/cornice & bayangan overhang Ligne Claire tegas di bawah atap */
    float eaveBand = step(vInfo.w - 1.15, vUvW.y);
    float eaveInk  = step(vInfo.w - 0.38, vUvW.y);
    wallClean *= mix(1.0, 0.62, eaveBand);
    wallClean = mix(wallClean, srgb(vec3(0.11, 0.09, 0.18)), eaveInk * 0.76);
    float flLine = (1.0 - smoothstep(0.03, 0.10, fract(vUvW.y / max(vFloor, 2.8)))) * (1.0 - smoothstep(0.18, 0.55, _celFwUvY));
    wallClean = mix(wallClean, srgb(vec3(0.16, 0.14, 0.24)), flLine * 0.38);

    if (winMask > 0.5) {
      /* JENDELA ANIME TERBACA DI MACRO & MICRO: kaca biru-langit cerah + diagonal slash lebar skala gedung! */
      float dg = fract((vUvW.x * 0.026 + vUvW.y * 0.022) + seed * 0.37 - uCelT * 0.002);
      float slash1 = step(0.16, dg) * (1.0 - step(0.42, dg));
      float slash2 = step(0.49, dg) * (1.0 - step(0.57, dg)) * 0.75;
      float slash = clamp(slash1 + slash2, 0.0, 1.0);
      vec3 gBaseDay = glass > 0.5
        ? mix(srgb(vec3(0.42, 0.60, 0.72)), srgb(vec3(0.68, 0.80, 0.88)), hRel)
        : mix(srgb(vec3(0.44, 0.58, 0.70)), srgb(vec3(0.64, 0.75, 0.83)), hRel);
      vec3 gSlashC = mix(srgb(vec3(0.92, 0.89, 0.84)), srgb(vec3(0.96, 0.79, 0.64)), wSun);
      vec3 gDay = mix(gBaseDay, gSlashC, slash * (glass > 0.5 ? 0.68 : 0.56));
      vec3 gNight = srgb(vec3(0.10, 0.15, 0.28));
      celF = mix(gDay, gNight, uNight);
      celF = mix(celF, srgb(vec3(0.14, 0.12, 0.22)), frameMask * 0.76);
    } else {
      celF = wallClean;
    }
  }
  fcol = mix(fcol, celF, uCel);

  /* Jendela & lampu dekoratif hangat se-kota (krem-amber, vermilion lembut, & pita mahkota menara!) */
  if (winMask > 0.5 && frameMask < 0.5) {
    vec2 wCid = floor(vec2(vUvW.x / max(bWin.x, 2.2), vUvW.y / max(vFloor, 2.5)));
    float wRnd = hash12(wCid * 3.17 + seed * 11.3);
    float duskGlow = clamp(uNight + wSun * 0.48, 0.0, 1.0);
    float wOn = step(mix(0.62, 0.28, uNight), wRnd) * duskGlow;
    vec3 wGlowC = wRnd > 0.84 ? vec3(1.12, 0.56, 0.36) : wRnd > 0.52 ? vec3(1.28, 0.92, 0.54) : vec3(0.84, 0.92, 1.0);
    vec3 celInt = wGlowC * wOn * mix(0.78, 1.85, uNight);
    interior = mix(interior, celInt, uCel);
  }
}
`;

/* 3) MUTED PRUSSIAN-TEAL / SAGE MEADOWS (SIANG) -> DEEP PRUSSIAN-INDIGO (MALAM) */
export const CEL_GROUND_PARK_GLSL = `
float _celParkFwX = fwidth(vWPos.x);
if (uCel > 0.001) {
  vec2 wDA = normalize(uWind.xy + vec2(1e-4, 0.0));
  float waveS = sin(dot(vWPos.xz, wDA) * 0.048 - uTime * 1.65);
  float wBand = step(0.20, waveS * 0.5 + 0.5 + (clump - 0.5) * 0.40);
  float wCrest = step(0.78, waveS);
  vec2 gq = fract(vWPos.xz * 0.45);
  float stroke = step(0.74, hash12(floor(vWPos.xz * 0.45))) * step(abs(gq.x - 0.5), 0.14) * step(gq.y, 0.58) * (1.0 - smoothstep(0.15, 0.5, _celParkFwX));
  vec3 gDay = mix(srgb(vec3(0.25, 0.40, 0.44)), srgb(vec3(0.39, 0.54, 0.51)), wBand);
  gDay = mix(gDay, srgb(vec3(0.55, 0.66, 0.57)), wCrest * 0.60);
  gDay = mix(gDay, srgb(vec3(0.16, 0.28, 0.36)), stroke * 0.38);
  vec3 gNight = mix(srgb(vec3(0.08, 0.12, 0.22)), srgb(vec3(0.12, 0.18, 0.30)), wBand);
  vec3 gCel = mix(gDay, gNight, uNight);
  gCel *= mix(1.0, 0.74, step(0.45, underT) * 0.65);
  c = mix(c, gCel, uCel);
}
`;

/* 4) DRAWN ARCHITECTURAL GROUND: SLATE-BLUE ROADS + INKED PAVING GRIDS ON PLAZAS/PARKING */
export const CEL_GROUND_SURFACE_GLSL = `
float _celSurfFwXZ = fwidth(vWPos.x) + fwidth(vWPos.z);
if (uCel > 0.001) {
  float lodG = 1.0 - smoothstep(0.18, 0.62, _celSurfFwXZ);
  if (isRoadF > 0.5) {
    float lR = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float isMark = smoothstep(0.32, 0.52, lR);
    float isDarkK = 1.0 - smoothstep(0.01, 0.04, lR);
    vec3 roadBase = mix(srgb(vec3(0.41, 0.51, 0.60)), srgb(vec3(0.11, 0.15, 0.25)), uNight);
    vec3 markCol  = mix(srgb(vec3(0.89, 0.84, 0.77)), srgb(vec3(0.68, 0.74, 0.84)), uNight);
    vec3 celRd = mix(roadBase, markCol, isMark);
    celRd = mix(celRd, srgb(vec3(0.11, 0.09, 0.18)), isDarkK * 0.85);
    c = mix(c, celRd, uCel);
  } else if (wetMask > 0.45) {
    float lP = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec2 tileId = floor(vWPos.xz / 3.6);
    vec2 tileF  = abs(fract(vWPos.xz / 3.6) - 0.5);
    float joint = (1.0 - smoothstep(0.43, 0.48, max(tileF.x, tileF.y))) * lodG;
    vec2 bigF   = abs(fract(vWPos.xz / 14.4) - 0.5);
    float bigJ  = (1.0 - smoothstep(0.46, 0.495, max(bigF.x, bigF.y)));
    float tVar  = (hash12(tileId) - 0.5) * 0.08;
    vec3 pDay   = mix(srgb(vec3(0.58, 0.62, 0.68)), srgb(vec3(0.79, 0.73, 0.66)), smoothstep(0.10, 0.45, lP)) * (1.0 + tVar);
    vec3 pNight = mix(srgb(vec3(0.14, 0.18, 0.29)), srgb(vec3(0.20, 0.24, 0.36)), smoothstep(0.10, 0.45, lP));
    vec3 paveC  = mix(pDay, pNight, uNight);
    vec3 penC   = mix(srgb(vec3(0.19, 0.21, 0.31)), srgb(vec3(0.06, 0.08, 0.16)), uNight);
    paveC = mix(paveC, penC, clamp(joint * 0.30 + bigJ * 0.24, 0.0, 0.45));
    c = mix(c, paveC, uCel * 0.90);
  }
  /* Kontak bayangan tanah: di Realism (uCel=0), fisik AO penuh sudah dihitung di indirectDiffuse (renderer.js) + GTAO!
     Jangan lagi memotong diffuseColor.rgb sampai 0.30x (double-AO bikin kaki gedung & bawah pohon gosong hitam pekat!). */
  float gaoStep = smoothstep(0.35, 0.64, gao);
  vec3 aoCel = mix(mix(vec3(0.52, 0.57, 0.74), vec3(0.40, 0.46, 0.66), uNight), vec3(1.0), gaoStep);
  diffuseColor.rgb = mix(c * mix(0.84, 1.0, gao), c * aoCel, uCel);
} else {
  diffuseColor.rgb = c * mix(0.84, 1.0, gao);
}
`;

/* 5) MUTED PRUSSIAN-TEAL ILLUSTRATED WATER + CREAM-WHITE GRAPHIC RIPPLES & FOAM */
export const CEL_WATER_GLSL = `
if (uCel > 0.001) {
  vec2 wuv = vWPos.xz * 0.095 + vec2(uCelT * 0.28, -uCelT * 0.18);
  float n1 = vnoise(wuv);
  float n2 = vnoise(wuv * 2.15 - vec2(uCelT * 0.38, uCelT * 0.24));
  float sw = n1 * 0.58 + n2 * 0.42;
  float band = step(0.48, sw);
  float webFoam = smoothstep(0.73, 0.78, sw);
  float shoreFoam = smoothstep(0.40, 0.72, (1.0 - texture2D(uAOTex, mapUV(vWPos)).r) + (n1 - 0.5) * 0.28);
  float wSunW = smoothstep(0.02, 0.55, 1.0 - max(uSunDir.y, 0.0));
  vec3 wDeep  = mix(srgb(vec3(0.22, 0.38, 0.50)), srgb(vec3(0.08, 0.12, 0.23)), uNight);
  vec3 wMid   = mix(srgb(vec3(0.36, 0.55, 0.66)), srgb(vec3(0.14, 0.22, 0.36)), uNight);
  vec3 wFoamC = mix(mix(srgb(vec3(0.90, 0.86, 0.80)), srgb(vec3(0.94, 0.78, 0.66)), wSunW), srgb(vec3(0.58, 0.68, 0.80)), uNight);
  vec3 celW = mix(wDeep, wMid, band);
  celW = mix(celW, wFoamC, clamp(max(webFoam * 0.78, shoreFoam * 0.88), 0.0, 1.0));
  /* Kilau bintang / matahari animasi di atas permukaan air yang sinkron dengan uSunDir! */
  vec3 _wN = normalize(normal), _wV = normalize(vViewPosition), _wL = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  float _wSpec = pow(max(dot(_wN, normalize(_wV + _wL)), 0.0), 28.0);
  float _wSpark = step(0.78, vnoise(vWPos.xz * 1.85 + vec2(uCelT * 0.9, -uCelT * 0.6))) * smoothstep(0.08, 0.32, _wSpec);
  vec3 _wSpC = mix(mix(srgb(vec3(1.0, 0.96, 0.86)), srgb(vec3(1.0, 0.78, 0.54)), wSunW), srgb(vec3(0.78, 0.88, 1.0)), uNight);
  celW = mix(celW, _wSpC, _wSpark * 0.82);
  diffuseColor.rgb = mix(diffuseColor.rgb, celW, uCel);
}
`;

/* 6) 50X GHIBLI x MAKOTO SHINKAI PAINTERLY FOLIAGE (3-tier sunlit crown tufts + golden-hour coral rim + moonlit night) */
export const CEL_TREE_GLSL = `
if (uCel > 0.001) {
  float _trW = smoothstep(0.04, 0.56, 1.0 - max(uSunDir.y, 0.0)) * (1.0 - uNight);
  float _trH = smoothstep(1.2, 8.0, vWPos.y);
  float trN1 = vnoise(vWPos.xz * 0.48 + vWPos.y * 0.42);
  float trN2 = vnoise(vWPos.xz * 1.45 - vWPos.y * 0.95);
  float cMid = smoothstep(0.34, 0.44, trN1 * 0.7 + trN2 * 0.3);
  float cTop = smoothstep(0.62, 0.72, trN1 * 0.55 + trN2 * 0.45 + _trH * 0.22);
  vec3 cSh = mix(vec3(0.60, 0.76, 0.86), vec3(0.62, 0.54, 0.76), _trW);
  vec3 cMd = mix(vec3(0.96, 1.12, 0.92), vec3(1.12, 0.94, 0.74), _trW);
  vec3 cHi = mix(vec3(1.28, 1.38, 0.88), vec3(1.42, 0.98, 0.62), _trW);
  vec3 cDay = diffuseColor.rgb * mix(mix(cSh, cMd, cMid), cHi, cTop);
  vec3 cNight = diffuseColor.rgb * mix(vec3(0.18, 0.26, 0.48), vec3(0.36, 0.50, 0.76), cTop);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(cDay, cNight, uNight), uCel);
}
`;

/* 7) EDITORIAL MUTED VEHICLE SHADING */
export const CEL_VEHICLE_GLSL = `
if (uCel > 0.001) {
  float gMask = step(0.05, 0.25 - abs(diffuseColor.r - 0.16)) * step(0.08, diffuseColor.b);
  float vSlash = step(0.64, fract((vWPos.x + vWPos.z) * 0.45 + vWPos.y * 0.65));
  vec3 vBody = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), diffuseColor.rgb, 0.76) * 1.02;
  vec3 vCel = mix(vBody, mix(srgb(vec3(0.42, 0.60, 0.72)), srgb(vec3(0.94, 0.86, 0.76)), vSlash * 0.76), gMask * 0.84);
  diffuseColor.rgb = mix(diffuseColor.rgb, vCel, uCel);
}
`;
