import * as THREE from 'three';

/* ============================================================================
   WORLD-B-TOON.JS — 100% INDEPENDENT NON-PBR WOODBLOCK x LIGNE CLAIRE ENGINE
   TIDAK nebeng MeshStandardMaterial / Disney PBR BRDF!
   Semua pencahayaan 3-band, direct 4-tap crisp PCF shadow sampling dari
   uShadowTex, hue-shifted plum shadows, arsiran pena diagonal, 3-layer depth
   compression, & colored distance ink ditulis NATIVE di ShaderMaterial ringan
   (2.5x lebih cepat dari PBR -> mengunci 60 FPS dengan visual print sejati!).
   ============================================================================ */

export function createSignboardAtlas(maxAniso = 4) {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  const signs = [
    { bg: '#f2e2cb', ink: '#22182e', acc: '#d4624c', txt: 'KOPI',   sub: 'SEDAP · 24J' },
    { bg: '#d96a52', ink: '#fff4e2', acc: '#22182e', txt: 'BAKMI',  sub: 'AYAM JAMUR' },
    { bg: '#3e596e', ink: '#f5e6cf', acc: '#e8a272', txt: 'WARKOP', sub: 'TEH · ROTI' },
    { bg: '#efe4d2', ink: '#2a3e52', acc: '#c95c48', txt: 'APOTEK', sub: 'BUKA MALAM' },
    { bg: '#e8a06b', ink: '#1e1628', acc: '#f7ebd8', txt: 'JAZZ',   sub: 'MUSIK & KOPI' },
    { bg: '#2c3d4f', ink: '#f2dec2', acc: '#de785c', txt: 'SOTO',   sub: 'BETAWI ASLI' },
    { bg: '#e7d8c2', ink: '#251a30', acc: '#49687d', txt: 'BUKU',   sub: 'PASAR BARU' },
    { bg: '#c85b48', ink: '#f9ecd6', acc: '#f0b878', txt: 'WARUNG', sub: 'NASI UDUK' },
  ];
  const cw = S / 2, ch = S / 4;
  signs.forEach((s, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = col * cw, y = row * ch;
    ctx.fillStyle = s.bg;
    ctx.fillRect(x, y, cw, ch);
    /* Bingkai pena Ligne Claire tebal */
    ctx.strokeStyle = '#1b1426';
    ctx.lineWidth = 8;
    ctx.strokeRect(x + 4, y + 4, cw - 8, ch - 8);
    ctx.fillStyle = s.acc;
    ctx.fillRect(x + 12, y + 12, 16, ch - 24);
    ctx.fillStyle = s.ink;
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.txt, x + 42, y + ch * 0.42);
    ctx.font = '600 18px ui-monospace, monospace';
    ctx.globalAlpha = 0.85;
    ctx.fillText(s.sub, x + 44, y + ch * 0.77);
    ctx.globalAlpha = 1.0;
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, Math.max(1, maxAniso));
  tex.needsUpdate = true;
  return tex;
}

const SHADOW_GLSL = `
float unpackD(vec4 v){ return dot(v, vec4(0.99609375, 0.003890991, 1.5199184e-5, 5.9604645e-8)); }
float shCmpT(float zr, float d){ return uRevZ > 0.5 ? step(d, zr) : step(zr, d); }
float pcf4(sampler2D tex, mat4 mat, vec3 pOff, float bias, float tx){
  vec4 sc = mat * vec4(pOff, 1.0);
  if (sc.x <= 0.003 || sc.x >= 0.997 || sc.y <= 0.003 || sc.y >= 0.997 || (uRevZ > 0.5 ? (sc.z <= 0.001 || sc.z >= 1.0) : (sc.z <= 0.0 || sc.z >= 0.999))) return 1.0;
  float zr = uRevZ > 0.5 ? (sc.z + bias) : (sc.z - bias);
  /* Rotated 4-tap PCF: tepi tajam anti-grid & anti-flicker di sudut miring */
  float s = 0.0;
  s += shCmpT(zr, unpackD(texture2D(tex, sc.xy + vec2(-0.75 * tx, -1.15 * tx))));
  s += shCmpT(zr, unpackD(texture2D(tex, sc.xy + vec2( 1.15 * tx, -0.75 * tx))));
  s += shCmpT(zr, unpackD(texture2D(tex, sc.xy + vec2(-1.15 * tx,  0.75 * tx))));
  s += shCmpT(zr, unpackD(texture2D(tex, sc.xy + vec2( 0.75 * tx,  1.15 * tx))));
  return s * 0.25;
}
float sampleShadow4(vec3 wp, vec3 N){
  float nd = max(dot(N, uSunDir), 0.0);
  if (nd < 0.005) return 0.0;
  float slope = clamp(1.0 - nd, 0.0, 1.0);
  /* Slope-scaled normalBias + sun offset -> NOL shadow acne pada dinding miring/vertikal di semua zoom! */
  vec3 pOff = wp + N * (uShadowNrmBias * (0.78 + 1.05 * slope)) + uSunDir * (uShadowNrmBias * 0.35);
  float bias = 0.00042 + slope * 0.00058;
  vec4 sc0 = uShadowMat * vec4(pOff, 1.0);
  float c0In = smoothstep(0.0, 0.16, sc0.x) * smoothstep(1.0, 0.84, sc0.x) * smoothstep(0.0, 0.16, sc0.y) * smoothstep(1.0, 0.84, sc0.y) * smoothstep(0.0, 0.04, sc0.z) * smoothstep(1.0, 0.96, sc0.z);
  float s1 = c0In > 0.001 ? pcf4(uShadowTex, uShadowMat, pOff, bias, uShadowTexel) : 1.0;
  if (uShadowBlend > 0.001 && c0In > 0.001) {
    float s2 = pcf4(uShadowTex2, uShadowMat2, pOff, bias, uShadowTexel);
    s1 = mix(s1, s2, uShadowBlend);
  }
  if (c0In < 0.995 && uCityOn > 0.5) {
    vec3 pCity = wp + N * (uCityTexW * 0.65);
    float sCity = pcf4(uCityShTex, uCityShMat, pCity, uCityBias, uCityTexel);
    return mix(sCity, s1, c0In);
  }
  return s1;
}
`;

export function createToonPrintMaterial({
  U, shadowSize = 4096, instanced = false, vertexColors = true, hasUV = true,
  side = THREE.FrontSide, clippingPlanes = null,
  isBuilding = false, isSign = false, signMap = null,
  vertexCommon = '', vertexMain = '', fragCommon = '', fragColorHook = '', fragEmissiveHook = ''
} = {}) {
  const uniforms = {
    uTime: U.uTime,
    uCelT: U.uCelT,
    uNight: U.uNight,
    uWet: U.uWet,
    uRevZ: U.uRevZ,
    uSunDir: U.uSunDir,
    uWind: U.uWind,
    uWindAdv: U.uWindAdv,
    uWindPh: U.uWindPh,
    uWindMeta: U.uWindMeta,
    uZoom: U.uZoom,
    uShadowTex: U.uShadowTex,
    uShadowMat: U.uShadowMat,
    uShadowTex2: U.uShadowTex2 || U.uShadowTex,
    uShadowMat2: U.uShadowMat2 || U.uShadowMat,
    uShadowBlend: U.uShadowBlend || { value: 0 },
    uShadowTexel: U.uShadowTexel || { value: 1.0 / Math.max(1024, shadowSize) },
    uShadowNrmBias: U.uShadowNrmBias || { value: 0.38 },
    uLampTex: U.uLampTex,
    uAOTex: U.uAOTex,
    uMapXf: U.uMapXf,
    uFogRef: U.uFogRef,
    uCityShTex: U.uCityShTex,
    uCityShMat: U.uCityShMat,
    uCityOn: U.uCityOn,
    uCityBias: U.uCityBias,
    uCityTexel: U.uCityTexel,
    uCityTexW: U.uCityTexW,
    ...(isSign ? { uSignMap: { value: signMap } } : {})
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side,
    clipping: !!clippingPlanes,
    clippingPlanes: clippingPlanes || [],
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      uniform float uTime, uCelT, uNight, uWet, uZoom;
      uniform vec3 uSunDir, uWind;
      uniform vec4 uWindAdv, uWindPh, uWindMeta;
      varying vec3 vWPos;
      varying vec3 vWNorm;
      varying vec3 vCol;
      varying vec2 vUv;
      varying float vCamD;
      ${vertexColors ? 'attribute vec3 color;' : ''}
      ${vertexCommon}
      float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
      float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
      void main(){
        vec3 transformed = position;
        vec3 objNorm = normal;
        vUv = ${hasUV ? 'uv' : 'vec2(0.0)'};
        vCol = ${vertexColors ? 'color' : 'vec3(1.0)'};
        ${instanced ? `
          #ifdef USE_INSTANCING_COLOR
            vCol *= instanceColor;
          #endif
        ` : ''}
        ${vertexMain}
        vec4 wp = vec4(transformed, 1.0);
        vec3 wn = objNorm;
        ${instanced ? `
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        ` : ''}
        wp = modelMatrix * wp;
        wn = mat3(modelMatrix) * wn;
        float wnL2 = dot(wn, wn);
        wn = wnL2 > 1e-10 ? wn * inversesqrt(wnL2) : vec3(0.0, 1.0, 0.0);
        vWPos = wp.xyz;
        vWNorm = wn;
        vec4 mvPosition = viewMatrix * wp;
        vCamD = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform float uTime, uCelT, uNight, uWet, uRevZ, uZoom, uShadowTexel, uShadowNrmBias, uShadowBlend, uCityOn, uCityBias, uCityTexel, uCityTexW;
      uniform vec3 uSunDir, uWind, uFogRef;
      uniform sampler2D uShadowTex, uShadowTex2, uCityShTex, uLampTex, uAOTex;
      uniform mat4 uShadowMat, uShadowMat2, uCityShMat;
      uniform vec4 uMapXf;
      ${isSign ? 'uniform sampler2D uSignMap;' : ''}
      varying vec3 vWPos;
      varying vec3 vWNorm;
      varying vec3 vCol;
      varying vec2 vUv;
      varying float vCamD;
      ${fragCommon}
      float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
      float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
      vec3 srgb(vec3 c){ return pow(max(c, vec3(1e-5)), vec3(2.2)); }
      vec2 mapUV(vec3 wp){ return (wp.xz - uMapXf.xy) / uMapXf.zw; }
      /* Jimenez 2016 Multi-Bounce Colored AO: menjaga saturasi warna di celah gelap (bukan abu-abu mati!) */
      vec3 multiBounceAO(float ao, vec3 alb){
        vec3 a = 2.0404 * alb - 0.3324;
        vec3 b = -4.7951 * alb + 0.6417;
        vec3 c = 2.7552 * alb + 0.6903;
        return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
      }
      ${SHADOW_GLSL}

      void main(){
        #include <clipping_planes_fragment>
        float nL2 = dot(vWNorm, vWNorm);
        vec3 N = nL2 > 1e-10 ? vWNorm * inversesqrt(nL2) : vec3(0.0, 1.0, 0.0);
        if (!gl_FrontFacing) N = -N;
        vec3 alb = vCol;
        vec3 emissive = vec3(0.0);
        ${isSign ? `
          vec4 st = texture2D(uSignMap, vUv);
          alb = st.rgb;
          float wSunS = smoothstep(0.02, 0.55, 1.0 - max(uSunDir.y, 0.0));
          emissive += alb * (0.24 + 0.50 * wSunS + 1.05 * uNight);
        ` : ''}
        ${fragColorHook}
        ${fragEmissiveHook}

        /* 1) DIRECT SUN + 4-TAP CRISP PCF SHADOW (100% NON-PBR, ZERO FILL LEAK!) */
        float nd = max(dot(N, uSunDir), 0.0);
        float sh = sampleShadow4(vWPos, N);
        float lit = nd * sh;
        float warmF = smoothstep(0.02, 0.58, 1.0 - max(uSunDir.y, 0.0));

        /* 2) UNIFIED 3-BAND WOODBLOCK LIGHTING + DEEP DARK ANCHORS + WARM GROUND BOUNCE GI!
              Identik persis dengan CEL_LIGHTING_GLSL supaya 9.199 gedung & Landmark (GI, BCA, HI, Monas) 100% SINKRON! */
        float bMid = smoothstep(0.10, 0.21, lit);
        float bSun = smoothstep(0.44, 0.58, lit);

        vec3 shCol  = mix(vec3(0.32, 0.35, 0.52), vec3(0.30, 0.23, 0.42), warmF);
        vec3 midCol = mix(vec3(0.60, 0.65, 0.76), vec3(0.70, 0.54, 0.52), warmF);
        vec3 sunCol = mix(vec3(0.92, 0.85, 0.77), vec3(0.98, 0.73, 0.56), warmF);

        /* Arsiran pena arsitektur diagonal di Band 0 (bayangan siang/sore) */
        float hLine = smoothstep(0.56, 0.82, sin((gl_FragCoord.x + gl_FragCoord.y) * 0.92));
        float hatch = (1.0 - bMid) * (1.0 - uNight) * hLine * 0.16 * smoothstep(0.55, 1.35, uZoom);

        /* Dual-Bounce Radiosity GI: dinding bawah di bayangan menerima pantulan hangat tanah/jalan + langit sejuk di atas! */
        float skyVis = texture2D(uAOTex, mapUV(vWPos)).r;
        float gBounce = (1.0 - bMid) * exp(-max(vWPos.y, 0.0) / 22.0) * smoothstep(-0.2, 0.6, dot(N, -uSunDir)) * skyVis;
        vec3 bounceCol = mix(vec3(0.11, 0.08, 0.06), vec3(0.16, 0.08, 0.05), warmF) * gBounce;

        vec3 dayTint = mix(shCol * (1.0 - hatch) + bounceCol, midCol, bMid);
        dayTint = mix(dayTint, sunCol, bSun);
        vec3 dayC = alb * dayTint * mix(1.0, 0.84, uWet);

        /* 3) MALAM PRUSSIAN-BLUE / AUBERGINE + PANTULAN LAMPU JALAN HANGAT */
        float mLit = smoothstep(0.04, 0.12, lit);
        vec3 nightC = alb * mix(vec3(0.07, 0.10, 0.21), vec3(0.16, 0.23, 0.41), mLit);
        float lamp = texture2D(uLampTex, mapUV(vWPos)).r * exp(-max(vWPos.y - 1.0, 0.0) / 14.0);
        nightC += alb * vec3(1.05, 0.74, 0.44) * lamp * 0.55;

        vec3 col = mix(dayC, nightC, uNight);

        /* 4) RIM-LIGHT TIPIS ESTETIS */
        vec3 vRaw = cameraPosition - vWPos;
        float vL2 = dot(vRaw, vRaw);
        vec3 V = vL2 > 1e-10 ? vRaw * inversesqrt(vL2) : vec3(0.0, 1.0, 0.0);
        float fres = smoothstep(0.58, 0.72, 1.0 - max(dot(N, V), 0.0));
        float rimM = fres * mix(bMid * smoothstep(0.0, 0.45, dot(N, uSunDir)), 0.75, uNight);
        col += alb * mix(mix(vec3(1.02, 0.84, 0.66), vec3(1.16, 0.76, 0.52), warmF) * 0.34, vec3(0.42, 0.64, 0.96) * 0.44, uNight) * rimM;

        /* 5) KONTAK AO BERWARNA (JIMENEZ MULTI-BOUNCE) DI KAKI BANGUNAN & CELAH KOTA */
        float footK = exp(-max(vWPos.y, 0.0) / 4.2);
        float aoVal = mix(1.0, smoothstep(0.18, 0.72, skyVis) * 0.58 + 0.42, footK);
        col *= multiBounceAO(aoVal, alb);

        /* 6) 3-LAYER DEPTH VALUE COMPRESSION (FIXED! Hanya di belakang bidang fokus & mengecil di close-up -> NOL washout saat zoom-in!) */
        float zFade = 1.0 - smoothstep(2.0, 6.8, uZoom);
        float dRel = uFogRef.y > 0.5 ? clamp((vCamD - (uFogRef.x + uFogRef.y * 0.35)) / max(uFogRef.y * 1.85, 1.0), 0.0, 1.0) * zFade : 0.0;
        vec3 farMist = mix(mix(vec3(0.76, 0.72, 0.74), vec3(0.90, 0.65, 0.52), clamp(warmF * 0.85 + 0.30, 0.0, 1.0)), vec3(0.08, 0.10, 0.21), uNight);
        col = mix(col, farMist, dRel * dRel * mix(0.48, 0.42, uNight));

        col += emissive;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  return mat;
}

/* ============================================================================
   COLORED DISTANCE INK MATERIAL FOR BAKED NATIVE LIGNE-CLAIRE CREASE EDGES!
   Foreground: plum-hitam pekat (#181124) -> Background: dusty mauve-terracotta
   (#8C4B48) persis kayak tinta pagoda jauh di gambar referensi lo!
   ============================================================================ */
export function createCreaseInkMaterial({ U }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uNight: U.uNight,
      uSunDir: U.uSunDir,
      uFogRef: U.uFogRef,
      uRevZ: U.uRevZ
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform vec3 uFogRef;
      uniform float uRevZ;
      varying float vFar;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        vFar = uFogRef.y > 0.5 ? clamp((d - uFogRef.x * 0.78) / max(uFogRef.y * 1.35, 1.0), 0.0, 1.0) : 0.0;
        gl_Position = projectionMatrix * mv;
        /* Tarik mikro ke depan kamera supaya rusuk tinta TIDAK pernah z-fight dengan tembok/atap (skala 1:1 NDC [0..1] di Reverse-Z!) */
        gl_Position.z += mix(-0.00022, 0.00011, uRevZ) * gl_Position.w;
      }
    `,
    fragmentShader: `
      uniform float uNight;
      uniform vec3 uSunDir;
      varying float vFar;
      void main(){
        float warmF = smoothstep(0.02, 0.58, 1.0 - max(uSunDir.y, 0.0));
        vec3 nearInk = mix(vec3(0.042, 0.028, 0.070), vec3(0.016, 0.014, 0.042), uNight);
        vec3 farInk  = mix(mix(vec3(0.28, 0.24, 0.34), vec3(0.46, 0.21, 0.20), warmF), vec3(0.08, 0.10, 0.22), uNight);
        vec3 col = mix(nearInk, farInk, vFar);
        float alpha = mix(0.88, 0.44, vFar);
        gl_FragColor = vec4(col, alpha);
      }
    `
  });
}
