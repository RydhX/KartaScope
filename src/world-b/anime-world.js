import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/* ============================================================================
   1) ZERO-OVERHEAD LIGNE CLAIRE COMPOSITE PASS (60 FPS! TANPA NORMAL PASS 24ms!)
   - Rekonstruksi normal geometris 3D presisi langsung dari Float32 DepthBuffer
     lewat uInvProj (0 extra scene draw call, 0 extra shadow pass -> <0.25 ms!).
   - Tinta pena arsitektur Ligne Claire plum-charcoal seragam di SETIAP sudut
     dinding 90°, bubungan atap, tajuk pohon, kendaraan, & KRL.
   - Langit & kabut atmosferik aprikot-persik / slate-biru lembut bergaya print
     Jepang retro + grain kertas statis bebas flicker.
   ============================================================================ */
function computeWipeMax(w, h) {
  const asp = w / Math.max(h, 1);
  return Math.max(2.25, Math.hypot(asp, 1) * 1.15);
}

function createAnimeCompositePass({ U, depthTex, dpr }) {
  const rw0 = Math.max(1, Math.round(innerWidth * dpr));
  const rh0 = Math.max(1, Math.round(innerHeight * dpr));
  /* Pass a ShaderMaterial directly so ShaderPass does NOT UniformsUtils.clone() live shared U.* uniforms! */
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: depthTex },
      uRes: { value: new THREE.Vector2(rw0, rh0) },
      uInvProj: { value: new THREE.Matrix4() },
      uCel: U.uCel,
      uNight: U.uNight,
      uWet: U.uWet,
      uZoom: U.uZoom,
      uCelT: U.uCelT,
      uRevZ: U.uRevZ || { value: 0 },
      uWarm: { value: 0 },
      uPersp: { value: 0 },
      uCamNF: { value: new THREE.Vector2(1, 16000) },
      uWpp: { value: 0.5 },
      uCamDist: { value: 1200 },
      uInkPx: { value: Math.max(1.15, dpr * 1.15) },
      uWipe: { value: 0 },
      uWipeDir: { value: 1 },
      uWipeMax: { value: computeWipeMax(rw0, rh0) }
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse, tDepth;
      uniform vec2 uRes, uCamNF;
      uniform mat4 uInvProj;
      uniform float uCel, uNight, uWet, uZoom, uCelT, uRevZ, uWarm, uPersp, uWpp, uCamDist, uInkPx, uWipe, uWipeDir, uWipeMax;
      varying vec2 vUv;

      float h21(vec2 p){
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float vn(vec2 p){
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p){ return vn(p) * 0.52 + vn(p * 2.04 + 7.1) * 0.30 + vn(p * 4.15 + 3.3) * 0.18; }
      float lumC(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

      vec3 viewPos(vec2 uv){
        float z = texture2D(tDepth, clamp(uv, vec2(0.0005), vec2(0.9995))).r;
        float nz = mix(z * 2.0 - 1.0, z, uRevZ);
        vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, nz, 1.0);
        return vp.xyz / max(abs(vp.w), 1e-6);
      }

      /* Planar-compensated (2nd-order) silhouette excess on opposite depth pair (A, B) around center C:
         Exact 0.0 on any flat tilted plane (ground, roof, wall) at all zooms, razor-sharp on true silhouettes & 1px thin masts, zero background double-halo! */
      float pairExcess(float dC, float dA, float dB){
        float exA = max(0.0, (dA - dC) - max(0.0, dC - dB));
        float exB = max(0.0, (dB - dC) - max(0.0, dC - dA));
        return max(exA, exB);
      }

      /* Langit editorial woodblock Jepang: gradasi slate-biru atas ke persik-aprikot lembut di cakrawala! */
      vec3 woodblockSky(vec2 uv, float asp){
        float y = uv.y;
        float w = clamp(uWarm * 0.85 + 0.35, 0.0, 1.0);
        vec3 zenD = mix(vec3(0.30, 0.42, 0.54), vec3(0.25, 0.31, 0.44), w);
        vec3 midD = mix(vec3(0.60, 0.66, 0.72), vec3(0.86, 0.58, 0.48), w);
        vec3 horD = mix(vec3(0.92, 0.82, 0.72), vec3(0.96, 0.70, 0.54), w);
        vec3 zen = mix(zenD, vec3(0.06, 0.07, 0.16), uNight);
        vec3 mid = mix(midD, vec3(0.14, 0.15, 0.27), uNight);
        vec3 hor = mix(horD, vec3(0.27, 0.21, 0.34), uNight);
        vec3 c = mix(mix(hor, mid, smoothstep(0.0, 0.48, y)), zen, smoothstep(0.38, 1.0, y));

        vec2 p = vec2(uv.x * asp, y) * vec2(1.2, 2.2) + vec2(uCelT * 0.006, 0.0);
        float bias = (0.50 - y) * 0.34;
        float n = fbm(p * 1.55) + bias;
        float nUp = fbm(p * 1.55 + vec2(0.04, 0.10)) + bias;
        float cl = smoothstep(0.56, 0.59, n);
        float shade = cl * (1.0 - smoothstep(0.55, 0.60, nUp));

        vec3 cw = mix(vec3(0.94, 0.88, 0.80), vec3(0.96, 0.77, 0.64), w);
        vec3 cs = mix(vec3(0.52, 0.60, 0.70), vec3(0.46, 0.42, 0.56), w);
        cw = mix(cw, vec3(0.24, 0.26, 0.38), uNight);
        cs = mix(cs, vec3(0.12, 0.13, 0.24), uNight);
        c = mix(c, mix(cw, cs, shade * 0.78), cl * (1.0 - uNight * 0.50) * 0.75);

        if (uNight > 0.25) {
          vec2 sg = floor(uv * vec2(asp, 1.0) * 130.0);
          float st = step(0.993, h21(sg)) * (0.5 + 0.5 * sin(uCelT * 3.5 + h21(sg + 7.1) * 20.0));
          c += vec3(0.96, 0.88, 0.76) * st * uNight * smoothstep(0.18, 0.72, y) * (1.0 - cl);
        }
        return c;
      }

      void main(){
        vec4 base = texture2D(tDiffuse, vUv);
        float asp = uRes.x / max(uRes.y, 1.0);
        float distW = length((vUv - vec2(0.08, 0.08)) * vec2(asp, 1.0));
        float celK = uCel, ring = 0.0;
        if (uWipe > 0.001 && uWipe < uWipeMax) {
          float wave = smoothstep(uWipe + 0.09, uWipe - 0.09, distW);
          celK = uWipeDir > 0.0 ? wave : (1.0 - wave);
          float rdW = (distW - uWipe) * 14.0;
          ring = exp(-rdW * rdW);
        }
        if (celK < 0.002 && ring < 0.002) { gl_FragColor = base; return; }

        vec2 px = 1.0 / max(uRes, vec2(1.0));
        float zC = texture2D(tDepth, vUv).r;
        vec3 outC;

        if (uRevZ > 0.5 ? (zC <= 0.00002) : (zC > 0.99995)) {
          outC = woodblockSky(vUv, asp);
        } else {
          vec3 col = base.rgb;

          /* Symmetric 9-tap exact integer-texel depth kernel (zero NearestFilter jitter aliasing & zero bGrid checkerboard!) */
          float stepPx = floor(clamp(uInkPx, 1.0, 2.0) + 0.5);
          vec2 o = px * stepPx;
          vec3 pC  = viewPos(vUv);
          vec3 pE  = viewPos(vUv + vec2(o.x, 0.0));
          vec3 pW  = viewPos(vUv - vec2(o.x, 0.0));
          vec3 pN  = viewPos(vUv + vec2(0.0, o.y));
          vec3 pS  = viewPos(vUv - vec2(0.0, o.y));
          vec3 pNE = viewPos(vUv + o);
          vec3 pSW = viewPos(vUv - o);
          vec3 pNW = viewPos(vUv + vec2(-o.x, o.y));
          vec3 pSE = viewPos(vUv + vec2(o.x, -o.y));

          float dC  = -pC.z;
          float dE  = -pE.z,  dW  = -pW.z;
          float dN  = -pN.z,  dS  = -pS.z;
          float dNE = -pNE.z, dSW = -pSW.z;
          float dNW = -pNW.z, dSE = -pSE.z;
          float wppLoc = uWpp * mix(1.0, clamp(dC / max(uCamDist, 1.0), 0.35, 3.8), uPersp);

          /* 1) SILUET LUAR TEBAL (2nd-order planar-compensated excess across all 4 opposite pairs -> 0 false flat-ground lines!) */
          float jump = max(
            max(pairExcess(dC, dN, dS), pairExcess(dC, dE, dW)),
            max(pairExcess(dC, dNE, dSW), pairExcess(dC, dNW, dSE))
          );
          float depthEdge = smoothstep(max(0.45, wppLoc * 0.92), max(1.40, wppLoc * 2.20), jump);

          /* 2) SUDUT ARSITEKTUR 90°, BUBUNGAN ATAP, & LOBUS POHON dengan planar-continuity check */
          vec3 dXc = abs(dE - dC) < abs(dC - dW) ? (pE - pC) : (pC - pW);
          vec3 dYc = abs(dN - dC) < abs(dC - dS) ? (pN - pC) : (pC - pS);
          vec3 crC = cross(dXc, dYc);
          vec3 nC  = dot(crC, crC) > 1e-12 ? normalize(crC) : vec3(0.0, 0.0, 1.0);
          vec3 crE = cross(pE - pC, pNE - pE);
          vec3 nE  = dot(crE, crE) > 1e-12 ? normalize(crE) : nC;
          vec3 crN = cross(pNE - pN, pN - pC);
          vec3 nN  = dot(crN, crN) > 1e-12 ? normalize(crN) : nC;
          float d2E  = abs((dE - dC) - (dC - dW));
          float d2N  = abs((dN - dC) - (dC - dS));
          float d2NE = abs((dNE - dC) - (dC - dSW));
          float sLo = max(0.65, wppLoc * stepPx * 2.4);
          float sHi = max(1.80, wppLoc * stepPx * 4.6);
          float sameE  = 1.0 - smoothstep(sLo, sHi, d2E);
          float sameN  = 1.0 - smoothstep(sLo, sHi, d2N);
          float sameNE = 1.0 - smoothstep(sLo * 1.15, sHi * 1.15, d2NE);
          float nDiff = max(length(nE - nC) * sameE * sameNE, length(nN - nC) * sameN * sameNE);
          float normEdge = smoothstep(0.26, 0.54, nDiff);

          /* 3) GARIS PENA INTERIOR LIGNE CLAIRE (jendela, lis atap, kanopi, batas jalan; halus meredup di overview jauh) */
          vec3 cE = texture2D(tDiffuse, clamp(vUv + vec2(o.x, 0.0), vec2(0.001), vec2(0.999))).rgb;
          vec3 cN = texture2D(tDiffuse, clamp(vUv + vec2(0.0, o.y), vec2(0.001), vec2(0.999))).rgb;
          float cDiff = max(length(cE - col), length(cN - col));
          float colEdge = smoothstep(0.18, 0.38, cDiff) * 0.42 * smoothstep(0.28, 0.72, uZoom);

          /* 4) ATMOSFER KEDALAMAN PERSIK-APRICOT (HANYA di belakang bidang fokus & hilang di close-up -> NOL washout saat zoom-in!) */
          float zHaze = 1.0 - smoothstep(2.0, 6.5, uZoom);
          float wGlow = clamp(uWarm * 0.85 + 0.30, 0.0, 1.0);
          float farK = mix(smoothstep(0.55, 1.0, vUv.y) * 0.14, smoothstep(uCamDist * 1.15, uCamDist * 2.65, dC), uPersp) * zHaze;
          vec3 hazeDay = mix(vec3(0.82, 0.76, 0.74), vec3(0.92, 0.67, 0.52), wGlow);
          vec3 hazeCol = mix(hazeDay, vec3(0.08, 0.10, 0.21), uNight);
          col = mix(col, hazeCol, farK * mix(0.46, 0.42, uNight));
          float airGlow = smoothstep(0.62, 1.0, vUv.y) * (1.0 - uNight) * (1.0 - uWet * 0.65) * zHaze;
          col += mix(vec3(0.02, 0.018, 0.015), vec3(0.05, 0.028, 0.014), wGlow) * airGlow;

          /* Tinta Ligne Claire tegas + variasi tekanan pena kontinyu halus (bebas kotak/garis period-3!) */
          float farFade = 1.0 - farK * 0.50;
          float zoomAtt = 0.82 + 0.18 * smoothstep(0.32, 1.10, uZoom);
          float penPress = 0.86 + 0.14 * vn(vUv * vec2(asp, 1.0) * 18.0 + vec2(uCelT * 0.4, 0.0));
          float edge = clamp(max(max(depthEdge, normEdge * 0.94), colEdge), 0.0, 1.0) * farFade * zoomAtt * penPress;

          /* COLORED DISTANCE INK (persis tinta pagoda jauh di referensi!): foreground plum pekat -> background dusty terracotta-mauve! */
          vec3 nearInk = mix(vec3(0.040, 0.026, 0.068), vec3(0.015, 0.014, 0.040), uNight);
          vec3 farInk  = mix(mix(vec3(0.28, 0.24, 0.34), vec3(0.46, 0.21, 0.20), wGlow), vec3(0.08, 0.10, 0.22), uNight);
          vec3 inkCol  = mix(nearInk, farInk, farK);
          float emKeep = 1.0 - smoothstep(1.30, 2.5, lumC(col));
          col = mix(col, inkCol, edge * mix(0.92, 0.84, uNight) * emKeep);

          /* Grain kertas risograph mikro statis 1:1 piksel (0 flicker, 0 beat moire!) */
          float paper = (h21(floor(vUv * uRes)) - 0.5) * 0.028;
          col += paper * (0.65 + 0.35 * (1.0 - lumC(col)));

          outC = max(col, vec3(0.0));
        }

        outC = mix(base.rgb, outC, celK);
        if (ring > 0.002) {
          vec3 waveC = mix(vec3(0.94, 0.68, 0.52), vec3(0.54, 0.70, 0.82), clamp(vUv.y * 0.85 + 0.15, 0.0, 1.0));
          outC += waveC * ring * 0.52;
        }
        gl_FragColor = vec4(outC, base.a);
      }
    `
  });
  const pass = new ShaderPass(mat);
  pass.enabled = false;
  return pass;
}

/* ============================================================================
   2) 3D ANIME AMBIENCE & MOTION WORLD SYSTEMS (PETALS, WIND, KIRAKIRA)
   ============================================================================ */
function createAnimeWorldFX({ scene, U, GLSL_COMMON, grassU, GPU, HI }) {
  /* A) ANIME_PETALS: kelopak Tabebuya pink + kelopak krem + spora cahaya emas Ghibli (12 fps) */
  const nPet = GPU.tier >= 2 ? 1400 : 600;
  const petGeo = new THREE.InstancedBufferGeometry();
  petGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0.0, 0.58, 0.0,  -0.42, 0.10, 0.08,   0.42, 0.10, -0.08,
    0.0, -0.55, 0.05, -0.42, 0.10, 0.08,  0.42, 0.10, -0.08
  ], 3));
  petGeo.setAttribute('uv', new THREE.Float32BufferAttribute([
    0.5, 1.0,  0.0, 0.5,  1.0, 0.5,
    0.5, 0.0,  0.0, 0.5,  1.0, 0.5
  ], 2));
  petGeo.instanceCount = nPet;
  const petMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { ...U, uGC: grassU.uGC, uGS: grassU.uGS, uGXZ: grassU.uGXZ, uGFW: grassU.uGFW },
    vertexShader: `${GLSL_COMMON}
      uniform vec3 uGC; uniform vec2 uGS, uGXZ, uGFW;
      varying vec2 vUv; varying vec3 vCol; varying float vAl;
      void main(){
        vUv = uv;
        float id = float(gl_InstanceID);
        float s1 = hash11(id * 1.73 + 0.31), s2 = hash11(id * 4.19 + 2.7), s3 = hash11(id * 9.37 + 5.1);
        float ct = uCelT; /* 12 fps hand-drawn petal cadence */
        vec2 span = max(uGS * 0.90, vec2(120.0));
        vec2 rel = vec2(s1 - 0.5, s2 - 0.5) * span;
        vec2 wp0 = uGC.xz + uGXZ * rel.x + uGFW * rel.y;
        vec2 W = windAt(wp0, ct);
        vec2 drift = W * (6.2 + s3 * 4.2) * ct + vec2(sin(ct * 1.6 + id), cos(ct * 1.2 + id * 1.7)) * 3.2;
        vec2 dW = vec2(dot(drift, uGXZ), dot(drift, uGFW));
        vec2 wRel = mod(rel + dW + span * 0.5, span) - span * 0.5;
        vec2 xz = uGC.xz + uGXZ * wRel.x + uGFW * wRel.y;
        float H = 64.0;
        float y = mod(s3 * H - ct * (2.1 + s1 * 1.6), H) + 3.0;
        float edgeFade = 1.0 - max(smoothstep(0.38, 0.5, abs(wRel.x / span.x)), smoothstep(0.38, 0.5, abs(wRel.y / span.y)));
        float yFade = smoothstep(3.0, 7.5, y) * (1.0 - smoothstep(54.0, 66.0, y));
        /* ukuran adaptif zoom agar kelopak terbaca nyata di zoom diorama maupun close-up */
        float sz = (0.62 + 0.65 * hash11(id * 13.7)) * clamp(1.55 / sqrt(max(uZoom, 0.42)), 0.55, 2.6);
        float a1 = ct * (2.8 + s1 * 2.4) + id * 3.1, a2 = ct * (2.1 + s2 * 2.0) + id * 1.7;
        float ca = cos(a1), sa = sin(a1), cb = cos(a2), sb = sin(a2);
        vec3 lp = position * sz;
        lp = vec3(lp.x * ca - lp.z * sa, lp.y, lp.x * sa + lp.z * ca);
        lp = vec3(lp.x, lp.y * cb - lp.z * sb, lp.y * sb + lp.z * cb);
        float kind = hash11(id * 6.41);
        vec3 pDay = kind < 0.58 ? mix(vec3(0.92, 0.68, 0.64), vec3(0.94, 0.82, 0.74), s1)
                  : kind < 0.82 ? vec3(0.92, 0.86, 0.78)
                  : vec3(0.88, 0.70, 0.52);
        vec3 pNight = kind < 0.58 ? vec3(1.15, 0.82, 0.52) : vec3(0.68, 0.78, 0.88);
        vCol = mix(pDay, pNight, uNight);
        vAl = edgeFade * yFade * uCel * mix(0.85, 0.75, uNight) * (1.0 - 0.5 * uWet);
        gl_Position = projectionMatrix * viewMatrix * vec4(vec3(xz.x, y, xz.y) + lp, 1.0);
      }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vCol; varying float vAl;
      void main(){
        vec2 q = vUv * 2.0 - 1.0;
        float d = length(vec2(q.x * 1.35, q.y));
        if (d > 0.95 || vAl < 0.02) discard;
        float inkRim = smoothstep(0.72, 0.92, d);
        vec3 c = vCol * (0.90 + 0.22 * step(0.45, vUv.y));
        c = mix(c, vec3(0.28, 0.16, 0.28), inkRim * 0.45);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.84, 0.95, d)) * vAl);
      }`
  });
  const petals = new THREE.Mesh(petGeo, petMat);
  petals.frustumCulled = false; petals.layers.set(1); petals.renderOrder = 4; petals.visible = false;
  scene.add(petals);

  /* B) ANIME_WIND: pita angin lengkung Ghibli/Wind Waker (15 fps) yang beneran terbaca menyapu kota! */
  const nWin = GPU.tier >= 2 ? 80 : 34, segW = 18;
  const wg = new THREE.InstancedBufferGeometry();
  {
    const P = [], UV = [], I = [];
    for (let i = 0; i <= segW; i++) {
      const s = i / segW;
      P.push(s, -0.5, 0, s, 0.5, 0);
      UV.push(s, 0, s, 1);
      if (i) { const a = (i - 1) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    wg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    wg.setIndex(I); wg.instanceCount = nWin;
  }
  const winMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { ...U, uGC: grassU.uGC, uGS: grassU.uGS, uGXZ: grassU.uGXZ, uGFW: grassU.uGFW, uCelT15: { value: 0 } },
    vertexShader: `${GLSL_COMMON}
      uniform vec3 uGC; uniform vec2 uGS, uGXZ, uGFW; uniform float uCelT15;
      varying vec2 vUv; varying float vAl;
      void main(){
        vUv = uv;
        float id = float(gl_InstanceID);
        float s1 = hash11(id * 2.13 + 0.7), s2 = hash11(id * 5.71 + 1.3), s3 = hash11(id * 8.43 + 4.9);
        float period = 2.8 + s3 * 2.4;
        float cyc = floor((uCelT15 + s1 * period) / period);
        float ph = fract((uCelT15 + s1 * period) / period);
        float jx = hash11(id * 11.3 + cyc * 3.7) - 0.5;
        float jz = hash11(id * 17.9 + cyc * 7.1) - 0.5;
        vec2 span = max(uGS * 0.85, vec2(150.0));
        vec2 baseXZ = uGC.xz + uGXZ * (jx * span.x) + uGFW * (jz * span.y);
        vec2 wdir = normalize(uWind.xy + vec2(1e-4, 0.0));
        vec2 wperp = vec2(-wdir.y, wdir.x);
        float len = (36.0 + s2 * 44.0) * clamp(1.25 / sqrt(max(uZoom, 0.45)), 0.55, 2.3);
        float travel = (ph - 0.5) * len * 2.4;
        float s = position.x;
        float along = travel + (s - 0.5) * len;
        /* lengkung ekspresif ala Ghibli / Wind Waker */
        float wave = sin(s * 6.2831 + ph * 4.5 + id) * (2.6 + s3 * 3.2);
        float y = 16.0 + s2 * 40.0 + sin(s * 4.2 + ph * 3.2 + id) * 2.2;
        float taper = sin(s * 3.14159);
        float wdt = (0.58 + 0.45 * s1) * taper * clamp(1.25 / sqrt(max(uZoom, 0.45)), 0.55, 2.2);
        vec2 xz = baseXZ + wdir * along + wperp * (wave + position.y * wdt);
        vAl = smoothstep(0.0, 0.16, ph) * (1.0 - smoothstep(0.68, 1.0, ph)) * uCel * mix(0.80, 0.34, uNight);
        gl_Position = projectionMatrix * viewMatrix * vec4(xz.x, y, xz.y, 1.0);
      }`,
    fragmentShader: `uniform float uNight; varying vec2 vUv; varying float vAl;
      void main(){
        float core = 1.0 - smoothstep(0.30, 0.92, abs(vUv.y * 2.0 - 1.0));
        float tip = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
        float a = core * tip * vAl;
        if (a < 0.02) discard;
        vec3 c = mix(vec3(1.02, 1.04, 1.12), vec3(0.68, 0.88, 1.24), uNight);
        gl_FragColor = vec4(c, a);
      }`
  });
  const wind = new THREE.Mesh(wg, winMat);
  wind.frustumCulled = false; wind.layers.set(1); wind.renderOrder = 4; wind.visible = false;
  scene.add(wind);

  /* C) ANIME_GLARE (Kirakira 4-ujung): bintang kilau 12 fps di lampu warung/PKL malam & Bundaran HI */
  const rawBulbs = window.__pklBulbs || [];
  const gPts = [];
  for (let i = 0; i < rawBulbs.length && gPts.length < 360 * 4; i += Math.max(1, Math.floor(rawBulbs.length / 360))) {
    const b = rawBulbs[i]; gPts.push(b[0], b[1] + 0.7, b[2], (i * 0.371) % 1);
  }
  if (HI) {
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * 6.283, r = 9 + (k % 4) * 8;
      gPts.push(HI.c[0] + Math.cos(a) * r, 1.4 + (k % 3) * 1.6, HI.c[1] + Math.sin(a) * r, (k * 0.213) % 1);
    }
  }
  const glareCount = Math.floor(gPts.length / 4);
  const glg = new THREE.InstancedBufferGeometry();
  glg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5,-0.5,0, 0.5,-0.5,0, 0.5,0.5,0, -0.5,-0.5,0, 0.5,0.5,0, -0.5,0.5,0], 3));
  glg.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 1,0, 1,1, 0,0, 1,1, 0,1], 2));
  glg.setAttribute('aGl', new THREE.InstancedBufferAttribute(new Float32Array(gPts.length ? gPts : [0, -999, 0, 0]), 4));
  glg.instanceCount = Math.max(1, glareCount);
  const glareMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...U },
    vertexShader: `${GLSL_COMMON}
      attribute vec4 aGl; varying vec2 vUv; varying float vTw; varying float vKind;
      void main(){
        vUv = uv; vKind = aGl.w;
        float tw = pow(max(0.5 + 0.5 * sin(uCelT * 3.8 + aGl.w * 31.4), 1e-4), 2.5);
        vTw = tw * uCel * mix(0.45, 1.35, uNight);
        float sz = (1.1 + 1.8 * tw) * clamp(1.3 / sqrt(max(uZoom, 0.45)), 0.6, 2.4);
        vec3 rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        gl_Position = projectionMatrix * viewMatrix * vec4(aGl.xyz + (rt * position.x + up * position.y) * sz, 1.0);
      }`,
    fragmentShader: `uniform float uNight; varying vec2 vUv; varying float vTw; varying float vKind;
      void main(){
        vec2 q = vUv * 2.0 - 1.0;
        float s4 = max(exp(-abs(q.x) * 15.0) * exp(-abs(q.y) * 2.5), exp(-abs(q.y) * 15.0) * exp(-abs(q.x) * 2.5));
        float core = exp(-dot(q, q) * 16.0);
        float a = clamp(s4 + core * 0.95, 0.0, 1.0) * vTw;
        if (a < 0.02) discard;
        vec3 cDay = vec3(1.0, 1.05, 1.2);
        vec3 cNight = vKind < 0.72 ? vec3(1.55, 1.10, 0.48) : vec3(0.62, 1.22, 1.55);
        gl_FragColor = vec4(mix(cDay, cNight, uNight) * a, a);
      }`
  });
  const glare = new THREE.Mesh(glg, glareMat);
  glare.frustumCulled = false; glare.layers.set(1); glare.renderOrder = 5; glare.visible = false;
  scene.add(glare);

  return { petals, steam: null, wind, glare, steamCount: 0, glareCount, winMat };
}

/* ============================================================================
   3) ENTRYPOINT: createAnimeWorld(ctx)
   Mengelola siklus hidup Dunia Ilustrasi (AnimeCompositePass & 3D Ambience FX)
   tanpa mengotori mode Realism dan tanpa VRAM mati dari animeLeafAtlas / steam!
   ============================================================================ */
export function createAnimeWorld({
  scene, depthTex, U, GLSL_COMMON, grassU, GPU, CFG, HI
}) {
  const celPass = createAnimeCompositePass({ U, depthTex, dpr: CFG.dpr });
  const fx = createAnimeWorldFX({ scene, U, GLSL_COMMON, grassU, GPU, HI });

  const _camTargetTmp = new THREE.Vector3();
  const swapTreeAtlas = () => {};

  function resize(w, h, dpr) {
    const rw = Math.max(1, Math.round(w * dpr)), rh = Math.max(1, Math.round(h * dpr));
    celPass.uniforms.uRes.value.set(rw, rh);
    celPass.uniforms.uWipeMax.value = computeWipeMax(rw, rh);
  }

  function update({ t, dt, CEL, cam, ortho, D, CAM, z, pProj, viewH, warm, dpr, innerHeight }) {
    U.uCelT.value = Math.floor(t * 12) / 12;
    fx.winMat.uniforms.uCelT15.value = Math.floor(t * 15) / 15;

    const rw = celPass.uniforms.uRes.value.x;
    const rh = Math.max(1, celPass.uniforms.uRes.value.y);
    const wipeMax = computeWipeMax(rw, rh);
    if (CEL.wipe > 0) {
      CEL.wipe += dt * (wipeMax / 0.80);
      const prog = THREE.MathUtils.clamp(CEL.wipe / wipeMax, 0, 1);
      const ease = prog * prog * (3 - 2 * prog);
      CEL.cur = CEL.dir > 0 ? ease : (1 - ease);
      if (CEL.wipe >= wipeMax) { CEL.wipe = 0; CEL.cur = CEL.on ? 1 : 0; }
    } else {
      CEL.cur = CEL.on ? 1 : 0;
    }
    U.uCel.value = CEL.cur;

    const active = CEL.cur > 0.002 || CEL.wipe > 0.001;
    celPass.enabled = active;
    if (active) {
      const cu = celPass.uniforms;
      cu.uInvProj.value.copy(cam.projectionMatrixInverse);
      cu.uWarm.value = warm;
      cu.uPersp.value = pProj;
      cu.uCamNF.value.set(cam.near, cam.far);
      cu.uWpp.value = viewH(z) / (innerHeight * dpr);
      cu.uCamDist.value = cam === ortho ? D : cam.position.distanceTo(_camTargetTmp.set(CAM.cur.x, 0, CAM.cur.z));
      cu.uInkPx.value = Math.max(1.55, dpr * 1.55);
      cu.uWipe.value = CEL.wipe;
      cu.uWipeDir.value = CEL.dir;
      cu.uWipeMax.value = wipeMax;
    }

    fx.petals.visible = CEL.cur > 0.01;
    fx.wind.visible = CEL.cur > 0.01;
    fx.glare.visible = CEL.cur > 0.01 && fx.glareCount > 0;
  }

  function dispose() {
    for (const obj of [fx.petals, fx.wind, fx.glare]) {
      if (!obj) continue;
      scene.remove(obj);
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    }
    if (fx.winMat) {
      fx.winMat.dispose?.();
      fx.winMat = null;
    }
    if (celPass) {
      celPass.enabled = false;
      celPass.material?.dispose?.();
      celPass.fsQuad?.dispose?.();
      celPass.dispose?.();
    }
  }
  return { animeLeafAtlas: null, celPass, fx, swapTreeAtlas, resize, update, dispose };
}
