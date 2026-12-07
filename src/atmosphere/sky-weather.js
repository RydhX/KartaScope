import * as THREE from 'three';
import { createCelestialOrrery } from './celestial-orrery.js';

export async function initSkyWeather(ctx) {
  const {
    BOLT_SEGS, CFG, CLOUDS, CLOUD_P, GPU, R, SX0, SX1, SZ0, SZ1, U, WF, boltA0, boltA1, boltAW, boltB0, boltB1, boltBW, boltMat, boltMesh, cloudU, flashBeam, loaderSet, monasFlameM, rain, renderer, scene, splash, tick0
  } = ctx;
loaderSet('Menyalakan langit…', 0.9); await tick0();
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = Boolean(CFG.shadows);
const _sunShSz = Math.max(256, CFG.shadow || 1024); sun.shadow.mapSize.set(_sunShSz, _sunShSz);
sun.shadow.camera.near = 50; sun.shadow.camera.far = 5200; scene.add(sun, sun.target);
/* Rig 2-titik sinematik tropis (tanpa sun2 +13.7M tris & tanpa dead rimL -> NUM_DIR_LIGHTS 3 -> 2, hemat 33% ALU PBR di seluruh kota!):
   - sun (key): 4096 PCF + Dual-Cascade Heightfield fallback (satu-satunya shadow caster!)
   - fillL: pantulan kubah langit dari arah berlawanan matahari (dinding teduh punya separasi biru-dingin tanpa merusak bayangan tanah!)
   - rimL stub: rim light diganti shadow-gated Fresnel di patch(), stub aman dipertahankan untuk kompatibilitas API */
const fillL = new THREE.DirectionalLight(0xa9c4ee, 0.65); scene.add(fillL, fillL.target);
const rimL = { visible: false, intensity: 0, color: new THREE.Color(0xdfe8ff), position: new THREE.Vector3(), target: { position: new THREE.Vector3() } };
const hemi = new THREE.HemisphereLight(0xaabbd0, 0x4a4436, 0.22); scene.add(hemi);
const skyScene = new THREE.Scene();
/* langit untuk env map (PMREM) DAN kubah langit visual 3D di scene utama:
   Matahari fisik (cakram + korona Mie + halo senja) & Bulan berkawah (cakram perak + maria + halo biru + bintang berkelip)
   terlihat nyata saat zoom out / orbit, dengan gaya khusus Realism vs Ilustrasi (Makoto Shinkai / Ghibli)! */
const SKY_UNI = {
  uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGnd: { value: new THREE.Color() },
  uSun: { value: new THREE.Vector3(0.5, 0.6, 0.2) }, uSunTrue: { value: new THREE.Vector3(0.5, 0.6, 0.2) },
  uMoon: { value: new THREE.Vector3(-0.45, 0.78, 0.35).normalize() },
  uSunC: { value: new THREE.Color() }, uNightS: { value: 0 }, uWarmS: { value: 0 },
  uCityC: { value: new THREE.Color() }, uSkyl: { value: new THREE.Color() },
  uCel: U.uCel, uTime: U.uTime, uWet: U.uWet, uOvercast: U.uOvercast, uSmog: U.uSmog, uFlash: U.uFlash, uRevZ: U.uRevZ, uForPMREM: { value: 0 }
};
const SKY_FRAG = `uniform vec3 uZen, uHor, uGnd, uSun, uSunTrue, uMoon, uSunC, uCityC, uSkyl;
  uniform float uNightS, uWarmS, uCel, uTime, uWet, uOvercast, uSmog, uFlash, uForPMREM; varying vec3 vD;
  float h1(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
  float h2(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
  void main(){ vec3 d = normalize(vD);
    vec3 sDir = normalize(uSunTrue);
    vec3 mDir = normalize(uMoon);
    float ovSky = clamp(max(uOvercast, uWet * 0.72), 0.0, 1.0);
    float rainDamp = 1.0 - ovSky * 0.88;
    /* FISIKA ATMOSFER TERPADU (Rayleigh + Mie scattering dari satu sumber arah matahari/bulan!) */
    float mu = max(d.y, 0.001);
    float sunEl = max(sDir.y, -0.18);
    float sDot = max(dot(d, sDir), 0.0);
    float mDot = max(dot(d, mDir), 0.0);
    vec3 c;
    if (d.y > 0.0) {
      float elDegV = asin(clamp(mu, 0.001, 1.0)) * 57.2958;
      float elDegS = asin(clamp(max(sDir.y, 0.025), 0.025, 1.0)) * 57.2958;
      float optD = 1.0 / (mu + 0.15 * pow(elDegV + 3.885, -1.253));
      float sunAir = 1.0 / (max(sDir.y, 0.025) + 0.15 * pow(elDegS + 3.885, -1.253));
      vec3 betaR = vec3(0.058, 0.135, 0.331);
      float betaM = mix(0.022, 0.068, ovSky);
      vec3 Tsun = exp(-sunAir * (betaR + vec3(betaM)));
      vec3 Tview = exp(-optD * (betaR * 0.42 + vec3(betaM * 0.48)));
      float phR = 0.75 * (1.0 + sDot * sDot);
      float gM = 0.74, phM = (1.0 - gM * gM) / pow(max(1.0 + gM * gM - 2.0 * gM * sDot, 0.04), 1.5);
      vec3 rayCol = (vec3(1.0) - Tview) * (betaR / (betaR + vec3(betaM))) * phR * (0.58 + 0.46 * Tsun);
      vec3 mieCol = (vec3(1.0) - Tview) * 0.12 * phM * Tsun * rainDamp;
      vec3 physDay = (rayCol * 1.45 + mieCol * 0.32) * smoothstep(-0.10, 0.16, sunEl);
      vec3 gradSky = mix(uHor, uZen, pow(mu, mix(0.46, 0.62, uCel)));
      /* Padukan secara normalized (NOL penjumlahan >2.5x yang bikin cakrawala putih blow-out & NOL ekstrapolasi >1.0 saat hujan malam!) */
      vec3 realDay = mix(gradSky, physDay * 0.68 + gradSky * 0.42, smoothstep(-0.06, 0.22, sunEl));
      float nightOrWet = clamp(uNightS * 0.90 + ovSky * 0.88, 0.0, 1.0);
      c = mix(mix(realDay, gradSky, nightOrWet), gradSky, uCel);
      /* [AESTHETIC JAKARTA ATMOSPHERIC HAZE / SMOG VEIL]
         Bukan pita cokelat kotor! Siang = selubung mutiara-champagne lembut tipis di horizon;
         Sore = cahaya aerosol aprikot-emas di sisi matahari & dusty-rose lavender di sisi berlawanan -> sunset Jakarta sinematik! */
      float smogBand = exp(-max(d.y, 0.0) * 16.5) * smoothstep(-0.01, 0.028, d.y) * uSmog * (1.0 - uCel * 0.68);
      vec3 smogDay   = vec3(0.78, 0.77, 0.74);
      vec3 smogAnti  = mix(smogDay, vec3(0.70, 0.56, 0.62), uWarmS);
      vec3 smogGlow  = mix(vec3(0.94, 0.78, 0.56), vec3(1.0, 0.56, 0.24), uWarmS);
      vec3 smogCol   = mix(smogAnti, smogGlow, clamp(pow(sDot, 2.2) * 0.82 + uWarmS * 0.35, 0.0, 1.0));
      c = mix(c, smogCol, clamp(smogBand * (0.16 + 0.28 * uWarmS), 0.0, 0.42));
      c += smogGlow * pow(sDot, 5.5) * smogBand * (0.18 + 0.38 * uWarmS) * (1.0 - uNightS);
      /* [BADAI KILAT] Kilatan langit mendung dari sambaran petir */
      c += vec3(0.52, 0.62, 0.88) * uFlash * (0.24 + 0.35 * exp(-max(d.y, 0.0) * 4.0)) * (1.0 - uForPMREM);
    } else {
      c = mix(uHor, uGnd, pow(-d.y, 0.35));
    }

    /* PMREM SKY AURA + URBAN HORIZON BOUNCE (tanpa piringan matahari HDR tajam yang tembus bayangan, tapi refleksi golden-hour & pendar kota malam tetap hidup di kaca, mobil, & air!) */
    if (uForPMREM > 0.5) {
      float sVisP = smoothstep(-0.08, 0.06, sDir.y) * rainDamp;
      if (sVisP > 0.01) {
        vec3 sunLobeCol = mix(vec3(1.0, 0.96, 0.88), vec3(1.0, 0.66, 0.34), uWarmS);
        c += sunLobeCol * (pow(sDot, 6.0) * 0.28 + pow(sDot, 22.0) * 0.24) * sVisP;
      }
      float mVisP = smoothstep(0.08, 0.55, uNightS) * smoothstep(-0.06, 0.08, mDir.y) * rainDamp;
      if (mVisP > 0.01) {
        c += vec3(0.68, 0.84, 1.0) * (pow(mDot, 12.0) * 0.22) * mVisP;
      }
      if (uNightS > 0.04) {
        float cityBand = exp(-abs(d.y) * 5.2) * (0.45 + 0.55 * step(d.y, 0.22));
        c += uCityC * cityBand * 0.26 * uNightS;
      }
    }

    /* 3) HAMPARAN BINTANG MALAM BERKELIP */
    if (d.y > 0.04 && uNightS > 0.12) {
      vec2 stUv = d.xz / (d.y + 0.25) * 85.0;
      vec2 sc = floor(stUv), sf = fract(stUv) - 0.5;
      float sr = h2(sc);
      if (sr > 0.986) {
        float twk = 0.62 + 0.38 * sin(uTime * (2.2 + sr * 4.0) + sr * 120.0);
        float sd = length(sf);
        float pt = mix(smoothstep(0.18, 0.02, sd), smoothstep(0.24, 0.03, min(abs(sf.x) * 2.4 + abs(sf.y) * 0.6, abs(sf.y) * 2.4 + abs(sf.x) * 0.6)), uCel);
        vec3 stCol = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.90, 0.72), fract(sr * 73.1));
        c += stCol * pt * twk * smoothstep(0.12, 0.72, uNightS) * smoothstep(0.04, 0.26, d.y) * rainDamp * mix(1.35, 1.75, uCel);
      }
    }

    /* 4) AWAN BERGERAK: Realism berlapis lembut; Ilustrasi awan kumulus Ghibli bertingkat */
    if (d.y > 0.02) {
      vec2 q = d.xz / (d.y + 0.16) * 2.1 + vec2(uTime * 0.004, -uTime * 0.002);
      float cl = vn(q) * 0.55 + vn(q * 2.3) * 0.30 + vn(q * 5.1) * 0.15;
      float clR = smoothstep(0.50, 0.78, cl) * smoothstep(0.02, 0.20, d.y);
      float clC = smoothstep(0.54, 0.60, cl) * smoothstep(0.03, 0.18, d.y);
      vec3 clColR = mix(uHor * 1.14 + uSunC * (0.14 + 0.18 * pow(sDot, 4.0)), uZen * 0.62 + vec3(0.14, 0.20, 0.34) * pow(mDot, 6.0), uNightS);
      vec3 clColC = mix(mix(vec3(0.95, 0.93, 0.89), vec3(1.0, 0.76, 0.58), uWarmS), vec3(0.16, 0.24, 0.42), uNightS);
      c = mix(c, mix(clColR, clColC, uCel), mix(clR * 0.56, clC * 0.68, uCel));
    }

    float az = atan(d.z, d.x) * 38.0, bi = floor(az), bh = 0.02 + 0.07 * pow(h1(bi * 1.7), 2.2) + 0.03 * h1(floor(az * 0.27) * 3.1);
    if (d.y < bh && d.y > -0.25) { vec3 b = uSkyl * (0.75 + 0.25 * h1(bi));
      vec2 w = vec2(fract(az) * 6.0, d.y * 260.0); float win = step(0.45, fract(w.x)) * step(0.4, fract(w.y)) * step(0.55, h2(floor(w) + bi));
      b += uCityC * win * uNightS * 0.95; c = mix(c, b, smoothstep(-0.25, -0.1, d.y)); }
    c += uCityC * uNightS * 0.38 * exp(-abs(d.y) * 14.0); /* pendaran kota di cakrawala malam */
    gl_FragColor = vec4(c, 1.0); }`;
const skyPmremMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, uniforms: SKY_UNI,
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: SKY_FRAG });
skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), skyPmremMat));
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, fog: false, uniforms: SKY_UNI,
  vertexShader: `uniform float uRevZ; varying vec3 vD; void main(){ vD = normalize(position); vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0); clip.z = mix(clip.w, 0.0, uRevZ); gl_Position = clip; }`,
  fragmentShader: SKY_FRAG });
/* Kubah langit 3D terlihat langsung di scene utama (renderOrder 9999 + LessEqualDepth + clip.xyww -> Early-Z menolak 70-95% piksel langit!) */
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat);
skyDome.frustumCulled = false; skyDome.renderOrder = 9999; skyDome.layers.set(0); scene.add(skyDome);

/* ---------- 3D SPATIAL ORBITING SUN & MOON (MEMUTAR 360° DI ATAS DIORAMA JAKARTA!) ----------
   Terlihat langsung secara spasial di 3D saat zoom out maupun perspektif, dan sinkron 1:1 dengan arah cahaya, bayangan, refleksi, & volumetric shafts! */
const CELESTIAL = (() => {
  const grp = new THREE.Group();
  grp.frustumCulled = false;
  /* 1) INFINITE SKYBOX SUN ORB (depth = 0.99999 di belakang seluruh kota, constant angular size di Perspektif!) */
  const sunCoreMat = new THREE.ShaderMaterial({
    fog: false, transparent: true, depthWrite: false, depthTest: true,
    uniforms: { uTime: U.uTime, uWarm: SKY_UNI.uWarmS, uCel: U.uCel, uRevZ: U.uRevZ, uVis: { value: 1 } },
    vertexShader: `uniform float uRevZ; varying vec3 vN, vV, vP; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vec4 clip = projectionMatrix * mv; clip.z = clip.w * mix(0.99998, 0.000015, uRevZ); gl_Position = clip; }`,
    fragmentShader: `uniform float uTime, uWarm, uCel, uVis; varying vec3 vN, vV, vP;
      float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        if (uVis < 0.01) discard;
        float ndv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        vec3 p = normalize(vP) * 5.0 + vec3(uTime * 0.22, -uTime * 0.14, uTime * 0.11);
        float gran = vn3(p) * 0.55 + vn3(p * 2.5 - uTime * 0.18) * 0.30 + vn3(p * 5.2) * 0.15;
        vec3 cMid = mix(vec3(1.0, 0.98, 0.86), vec3(1.0, 0.70, 0.26), uWarm);
        vec3 cEdge = mix(vec3(1.0, 0.70, 0.22), vec3(0.98, 0.28, 0.08), uWarm);
        vec3 realC = mix(cEdge, cMid, pow(ndv, 0.50)) * (2.25 + 0.85 * gran);
        vec3 celC = mix(vec3(1.0, 0.94, 0.72), vec3(1.0, 0.68, 0.36), uWarm) * (1.55 + 0.35 * step(0.42, ndv));
        gl_FragColor = vec4(mix(realC, celC, uCel), uVis);
      }`
  });
  const sunCore = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), sunCoreMat);
  sunCore.frustumCulled = false; sunCore.renderOrder = -990;

  const sunHaloMat = new THREE.ShaderMaterial({
    fog: false, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uWarm: SKY_UNI.uWarmS, uCel: U.uCel, uRevZ: U.uRevZ, uVis: { value: 1 } },
    vertexShader: `uniform float uRevZ; varying vec2 vUv; void main(){ vUv = uv; vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0); clip.z = clip.w * mix(0.99999, 0.000010, uRevZ); gl_Position = clip; }`,
    fragmentShader: `uniform float uTime, uWarm, uCel, uVis; varying vec2 vUv;
      void main(){
        if (uVis < 0.01) discard;
        vec2 q = vUv * 2.0 - 1.0; float r = length(q);
        if (r > 1.0) discard;
        float ang = atan(q.y, q.x);
        float rays = 0.82 + 0.18 * (0.5 + 0.5 * sin(ang * 10.0 + uTime * 0.45)) * (0.5 + 0.5 * cos(ang * 16.0 - uTime * 0.32));
        float edge = smoothstep(1.0, 0.20, r);
        float glowR = exp(-r * 5.2) * 1.05 + pow(edge, 3.2) * 0.36 * rays;
        float ring1 = smoothstep(0.32, 0.36, r) * (1.0 - smoothstep(0.39, 0.43, r)) * 0.42;
        float glowC = exp(-r * 4.5) * 0.72 + ring1;
        vec3 col = mix(vec3(1.0, 0.88, 0.48), vec3(1.0, 0.48, 0.16), uWarm);
        gl_FragColor = vec4(col * mix(glowR, glowC, uCel) * uVis, 1.0);
      }`
  });
  const sunHalo = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), sunHaloMat);
  sunHalo.frustumCulled = false; sunHalo.renderOrder = -991;
  const sunGroup = new THREE.Group(); sunGroup.add(sunHalo, sunCore);

  /* 2) INFINITE SKYBOX MOON ORB (depth = 0.99999, kawah tajam + halo perak tipis di tepi!) */
  const moonCoreMat = new THREE.ShaderMaterial({
    fog: false, transparent: true, depthWrite: false, depthTest: true,
    uniforms: { uCel: U.uCel, uRevZ: U.uRevZ, uVis: { value: 0 } },
    vertexShader: `uniform float uRevZ; varying vec3 vN, vV, vP; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vec4 clip = projectionMatrix * mv; clip.z = clip.w * mix(0.99998, 0.000015, uRevZ); gl_Position = clip; }`,
    fragmentShader: `uniform float uCel, uVis; varying vec3 vN, vV, vP;
      float h3(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
      float craterRing(vec3 p, float sc){
        vec3 q = p * sc, fl = floor(q), fr = fract(q) - 0.5;
        float r = length(fr - (vec3(h3(fl), h3(fl + 17.3), h3(fl + 41.7)) - 0.5) * 0.45);
        float bowl = smoothstep(0.10, 0.34, r);
        float rim = smoothstep(0.24, 0.34, r) * (1.0 - smoothstep(0.34, 0.44, r)) * 0.35;
        return mix(0.66, 1.0, bowl) + rim;
      }
      void main(){
        if (uVis < 0.01) discard;
        vec3 N = normalize(vN), V = normalize(vV), p = normalize(vP);
        float maria = vn3(p * 2.4 + vec3(1.2, 0.6, -0.8)) * 0.65 + vn3(p * 5.6 - vec3(2.1, 1.3, 0.5)) * 0.35;
        float mareMask = smoothstep(0.42, 0.64, maria);
        float cr = craterRing(p, 5.5) * 0.65 + craterRing(p + 3.1, 12.0) * 0.35;
        float micro = 0.88 + 0.24 * vn3(p * 24.0);
        vec3 albedo = mix(vec3(0.30, 0.35, 0.44), vec3(0.90, 0.92, 0.96), mareMask) * cr * micro;
        vec3 phaseL = normalize(vec3(-0.62, 0.36, 0.69));
        float lit = smoothstep(-0.20, 0.40, dot(N, phaseL));
        float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5) * 0.35;
        vec3 realC = albedo * mix(vec3(0.22, 0.30, 0.48), vec3(1.28, 1.34, 1.46), lit) + vec3(0.55, 0.74, 1.0) * rim * lit;
        vec3 celAlb = mix(vec3(0.48, 0.54, 0.68), vec3(0.92, 0.88, 0.74), step(0.48, mareMask));
        vec3 celC = celAlb * mix(0.24, 0.86, step(0.12, lit));
        gl_FragColor = vec4(mix(realC, celC, uCel), uVis);
      }`
  });
  const moonCore = new THREE.Mesh(new THREE.SphereGeometry(0.92, 36, 28), moonCoreMat);
  moonCore.frustumCulled = false; moonCore.renderOrder = -990;

  const moonHaloMat = new THREE.ShaderMaterial({
    fog: false, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCel: U.uCel, uRevZ: U.uRevZ, uVis: { value: 0 } },
    vertexShader: `uniform float uRevZ; varying vec2 vUv; void main(){ vUv = uv; vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0); clip.z = clip.w * mix(0.99999, 0.000010, uRevZ); gl_Position = clip; }`,
    fragmentShader: `uniform float uCel, uVis; varying vec2 vUv;
      void main(){
        if (uVis < 0.01) discard;
        float r = length(vUv * 2.0 - 1.0); if (r > 1.0) discard;
        float outside = smoothstep(0.24, 0.38, r);
        float gR = exp(-r * 4.2) * 0.85 * outside * smoothstep(1.0, 0.30, r);
        float gC = (exp(-r * 3.8) * 0.55 + smoothstep(0.32, 0.36, r) * (1.0 - smoothstep(0.38, 0.42, r)) * 0.22) * outside;
        vec3 col = mix(vec3(0.52, 0.72, 1.0), vec3(0.66, 0.78, 1.0), uCel);
        gl_FragColor = vec4(col * mix(gR, gC, uCel) * uVis, 1.0);
      }`
  });
  const moonHalo = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), moonHaloMat);
  moonHalo.frustumCulled = false; moonHalo.renderOrder = -991;
  const moonGroup = new THREE.Group(); moonGroup.add(moonHalo, moonCore);

  grp.add(sunGroup, moonGroup);
  scene.add(grp);
  const orrery = createCelestialOrrery({ THREE, scene, SX0, SX1, SZ0, SZ1, U });
  return { sunGroup, moonGroup, sunHalo, moonHalo, sunCoreMat, sunHaloMat, moonCoreMat, moonHaloMat, orrery, sunDir: new THREE.Vector3(0, 1, 0), moonDir: new THREE.Vector3(0, -1, 0) };
})();
const pmrem = new THREE.PMREMGenerator(renderer);
const skyCubeRT = new THREE.WebGLCubeRenderTarget(128, {
  type: GPU.colorBufferHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
  generateMipmaps: false,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: false,
  stencilBuffer: false,
});
const skyCubeCam = new THREE.CubeCamera(0.1, 1000, skyCubeRT);
pmrem.compileCubemapShader();
let envRT = null;
function rebuildEnv() {
  SKY_UNI.uForPMREM.value = 1;
  const oldTM = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  skyCubeCam.update(renderer, skyScene);
  renderer.toneMapping = oldTM;
  const rt = pmrem.fromCubemap(skyCubeRT.texture);
  SKY_UNI.uForPMREM.value = 0;
  const prev = envRT;
  envRT = rt;
  scene.environment = rt.texture;
  if (prev) prev.dispose();
}
const ENV = { hour: CFG.hour, rain: 0, rainT: 0, key: '' };
const _sC = Array.from({ length: 16 }, () => new THREE.Color()), _sV = Array.from({ length: 8 }, () => new THREE.Vector3());
const _cTmp = new THREE.Color(), _v3 = new THREE.Vector3();
const _cWarmSun = new THREE.Color(0xfff5e6), _cMoon = new THREE.Color(0x88b0f0), _cRainZen = new THREE.Color(0x3a4351), _cRainHor = new THREE.Color(0x525c6b);
const _cNightSky = new THREE.Color(0x0b1532), _cTwSky = new THREE.Color(0x284b98), _cGndDay = new THREE.Color(0x6e5842), _cGndNight = new THREE.Color(0x0a090e);
const _cNightHaze = new THREE.Color(0x070d1c), _cTwHaze = new THREE.Color(0x1f3668), _cNightFar = new THREE.Color(0x091124), _cTwFar = new THREE.Color(0x264484);
const _cNightZen = new THREE.Color(0x050a18), _cTwZen = new THREE.Color(0x1a3878), _cSkyGndD = new THREE.Color(0x4a4236), _cSkyGndN = new THREE.Color(0x050609);
const _cCity = new THREE.Color(0xffa65c), _cSkylMid = new THREE.Color(0x6e6a66), _cSkylN = new THREE.Color(0x04060a);
const _cClDay = new THREE.Color(0xffffff), _cClWarm = new THREE.Color(0xffd2ad), _cClNight = new THREE.Color(0x6a5a58), _cClRain = new THREE.Color(0xa7adb3);
const _cClShD = new THREE.Color(0xb8c0cc), _cClShW = new THREE.Color(0x9a8a96), _cVolMul = new THREE.Color();
const getWibHour = () => { const d = new Date(); const utcH = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600; return (utcH + 7) % 24; };
ENV.realtime = false; ENV.wxMode = 0; ENV.storm = 0; ENV.stormT = 0;
/* [MESIN SEL HUJAN & BADAI PROSEDURAL — RADIUS HUJAN <-> UKURAN & BENTUK AWAN 100% TERKUNCI 1:1!]:
   Setiap sel hujan/badai mengundi targetRainR & DNA morfologi proseduralnya sendiri; perut & lebar awan induknya langsung
   beranimasi pegas menyesuaikan radius hujan (cloudEffR = rainR / 0.80..0.84) & balik mulus ke bentuk Cerah saat reda! */
const RAIN_CELLS = Array.from({ length: 8 }, (_, f) => ({
  fam: f, str: 0, goal: (f === 2 || f === 5) ? 0.85 : 0,
  life: (f === 2 || f === 5) ? 48 : 0, cd: 12 + f * 11, storm: false, stK: 0,
  targetRainR: (f === 2) ? 162 : (f === 5) ? 118 : 0
}));
const rainAtJS = (x, z) => {
  let r = 0;
  for (let i = 0; i < 8; i++) {
    const c = U.uRainCell.value[i]; if (c.w <= 0.005) continue;
    const d = Math.hypot(x - c.x, z - c.y) / Math.max(c.z, 1);
    r = Math.max(r, c.w * (1 - THREE.MathUtils.smoothstep(d, 0.28, 1.12)));
  }
  return r;
};
function setWxMode(v) {
  const { CAM } = ctx;
  v = +v;
  ENV.wxMode = v; ENV.rain = v >= 2 ? 1 : 0; ENV.storm = v === 3 ? 1 : 0;
  if (v === 1) {
    RAIN_CELLS.forEach(rc => { rc.goal = 0; rc.storm = false; });
    STORM.t = STORM.dur; U.uFlash.value = 0; boltMesh.visible = false; flashBeam.visible = false;
  } else if (v === 0) {
    RAIN_CELLS.forEach((rc, i) => { rc.goal = 0; rc.storm = false; rc.cd = 10 + i * 11; });
    const h = ENV.hour, pmProb = (h >= 14.0 && h <= 18.5) ? 0.88 : (h >= 10.5 && h < 14.0) ? 0.48 : 0.25;
    if (R() < pmProb) {
      const pick = Math.floor(R() * 8), isSt = (h >= 14.5 && h <= 19.0) && R() < 0.45;
      RAIN_CELLS[pick].goal = 0.85 + R() * 0.22; RAIN_CELLS[pick].life = 42 + R() * 28; RAIN_CELLS[pick].storm = isSt;
      RAIN_CELLS[pick].targetRainR = isSt ? (145 + R() * 85) : (102 + R() * 86);
    }
  } else {
    const order = Array.from({ length: 8 }, (_, f) => f).sort((a, b) => {
      const ca = CLOUDS[a], cb = CLOUDS[b];
      return Math.hypot(ca.x - CAM.cur.x, ca.z - CAM.cur.z) - Math.hypot(cb.x - CAM.cur.x, cb.z - CAM.cur.z);
    });
    if (v === 2) {
      /* Hujan prosedural: 5 sel hujan luas + overcast monsun merata di awan sekitar */
      const rPool = [245, 212, 184, 158, 134];
      for (let i = rPool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [rPool[i], rPool[j]] = [rPool[j], rPool[i]]; }
      RAIN_CELLS.forEach(rc => { rc.goal = 0; rc.storm = false; });
      for (let k = 0; k < 5; k++) {
        const rc = RAIN_CELLS[order[k]];
        rc.goal = k < 2 ? 1.12 : k < 4 ? 0.94 : 0.78;
        rc.storm = false;
        rc.targetRainR = rPool[k] + (R() - 0.5) * 24;
      }
      STORM.t = STORM.dur; U.uFlash.value = 0; boltMesh.visible = false; flashBeam.visible = false;
    } else {
      /* Badai prosedural: 6 sel Cumulonimbus supercell luas + anvil gelap berdekatan */
      const sPool = [320, 286, 252, 222, 196, 170];
      for (let i = sPool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [sPool[i], sPool[j]] = [sPool[j], sPool[i]]; }
      RAIN_CELLS.forEach(rc => { rc.goal = 0.72; rc.storm = false; rc.targetRainR = 140 + R() * 40; });
      for (let k = 0; k < 6; k++) {
        const rc = RAIN_CELLS[order[k]];
        rc.goal = k < 2 ? 1.32 : k < 4 ? 1.15 : 0.98;
        rc.storm = true;
        rc.targetRainR = sPool[k] + (R() - 0.5) * 26;
      }
      STORM.t = STORM.dur; STORM.cd = 0.25; STORM2.t = STORM2.dur; STORM2.cd = 0.45;
    }
  }
}
const _rainCellResult = { anyRain: 0, anyStorm: 0, camRain: 0 };
function stepRainCells(dt) {
  const { CAM } = ctx;
  let anyRain = 0, anyStorm = 0, activeCnt = 0;
  for (let i = 0; i < 8; i++) if (RAIN_CELLS[i].goal > 0.05) activeCnt++;
  const h = ENV.hour;
  const isAfternoon = h >= 14.0 && h <= 18.5;
  const isMorning = h >= 5.5 && h < 10.0;
  for (let i = 0; i < 8; i++) {
    const rc = RAIN_CELLS[i], hero = CLOUDS[i];
    if (ENV.wxMode === 0) {
      if (rc.goal > 0.05) {
        rc.life -= dt;
        if (rc.life <= 0) { rc.goal = 0; rc.storm = false; activeCnt--; rc.cd = isAfternoon ? (14 + R() * 22) : isMorning ? (50 + R() * 50) : (28 + R() * 40); }
      } else {
        rc.cd -= dt;
        const maxCells = isAfternoon ? 3 : 1;
        if (rc.cd <= 0 && activeCnt < maxCells) {
          const trigP = isAfternoon ? 0.85 : isMorning ? 0.22 : 0.50;
          if (R() < trigP) {
            const isSt = isAfternoon && R() < 0.42;
            rc.goal = (isAfternoon ? 0.90 : 0.74) + R() * 0.25; rc.life = 38 + R() * 32;
            rc.storm = isSt;
            rc.targetRainR = isSt ? (145 + R() * 88) : (100 + R() * 86);
            activeCnt++;
          } else { rc.cd = 15 + R() * 22; }
        } else if (rc.cd <= 0) { rc.cd = 12 + R() * 18; }
      }
    }
    const manualWx = ENV.wxMode !== 0;
    const rSpd = manualWx ? (ENV.wxMode === 1 ? 0.34 : 0.24) : (rc.goal > rc.str ? 0.20 : 0.16);
    const sSpd = manualWx ? (ENV.wxMode === 1 ? 0.32 : 0.20) : 0.16;
    rc.str += (rc.goal - rc.str) * Math.min(1, dt * rSpd);
    rc.stK = (rc.stK || 0) + (((rc.storm || ENV.wxMode === 3) ? Math.min(1, rc.str) : 0) - (rc.stK || 0)) * Math.min(1, dt * sSpd);
    const liveR = hero.effR || hero.rad;
    const rainR = Math.max(64, liveR * (0.82 + rc.stK * 0.12));
    /* Gate rain curtain by mature cloud opacity & density so brand-new wispy clouds never drop solid rain shafts! */
    const visAlpha = hero.alpha !== undefined ? hero.alpha : 1;
    const densVis = hero.curDens !== undefined ? Math.min(1, Math.max(0, (hero.curDens - 0.58) / 0.82)) : 1;
    const effStr = rc.str * visAlpha * densVis;
    U.uRainCell.value[i].set(hero.x, hero.z, rainR, effStr);
    anyRain = Math.max(anyRain, effStr);
    anyStorm = Math.max(anyStorm, rc.stK * visAlpha);
  }
  _rainCellResult.anyRain = anyRain;
  _rainCellResult.anyStorm = anyStorm;
  _rainCellResult.camRain = rainAtJS(CAM.cur.x, CAM.cur.z);
  return _rainCellResult;
}
const STORM = { cd: 3.5, t: 0, dur: 0, peaks: [], hasBolt: false, ci: 0, lInt: 1.1, lSpread: 1.4, worldSpread: 360, flickPh: 0, cls: 1 };
const STORM2 = { cd: 2.2, t: 0, dur: 0, peaks: [], ci: 1, lInt: 0.7, lSpread: 2.1, flickPh: 1.9 };
/* [4-FASE SPEKTRAL VOLUMETRIC LIGHTNING — PAGI / SIANG / SORE / MALAM]:
   - Pagi (05:30–09:45): silver-cyan berkabut lembap, radius scatter volumetrik lebih lebar
   - Siang (09:45–15:15): putih-cyan tegangan tinggi dengan HDR punch tajam menembus eksposur siang
   - Sore / Senja (15:15–18:45): violet-lilac / amethyst elektrik kontras dramatis lawan awan tembaga-indigo
   - Malam (18:45–05:30): kobalt-biru dalam mengisi seluruh anvil & mammatus + inti putih-biru menyilaukan */
function lightningPalette() {
  const h = ENV.hour, ss = THREE.MathUtils.smoothstep;
  const wMorn = ss(h, 5.0, 6.4) * (1 - ss(h, 8.8, 10.4));
  const wDay  = ss(h, 9.0, 10.6) * (1 - ss(h, 14.4, 15.8));
  const wDusk = ss(h, 14.8, 16.2) * (1 - ss(h, 18.2, 19.6));
  const wNgt  = Math.max(U.uNight.value, Math.max(0, 1 - (wMorn + wDay + wDusk)));
  const ws = Math.max(wMorn + wDay + wDusk + wNgt, 1e-4);
  const kM = wMorn / ws, kD = wDay / ws, kE = wDusk / ws, kN = wNgt / ws;
  return {
    fR: 0.80 * kM + 1.08 * kD + 1.10 * kE + 0.64 * kN,
    fG: 0.96 * kM + 1.18 * kD + 0.78 * kE + 0.88 * kN,
    fB: 1.40 * kM + 1.48 * kD + 1.72 * kE + 1.76 * kN,
    cR: 1.12 * kM + 1.34 * kD + 1.36 * kE + 1.20 * kN,
    cG: 1.24 * kM + 1.42 * kD + 1.06 * kE + 1.34 * kN,
    cB: 1.56 * kM + 1.70 * kD + 1.90 * kE + 1.94 * kN,
    bR: 0.92 * kM + 1.18 * kD + 1.18 * kE + 0.96 * kN,
    bG: 1.08 * kM + 1.26 * kD + 0.88 * kE + 1.16 * kN,
    bB: 1.52 * kM + 1.60 * kD + 1.80 * kE + 1.88 * kN,
    spreadMul: 1.24 * kM + 0.92 * kD + 1.14 * kE + 1.28 * kN,
    intMul:    1.16 * kM + 1.46 * kD + 1.34 * kE + 1.12 * kN
  };
}
function triggerSheet2() {
  const { CAM } = ctx;
  let pick = -1, bestD = 1e9;
  for (let i = 0; i < 8; i++) {
    if (i === STORM.ci) continue;
    const rc = RAIN_CELLS[i];
    if (rc.str > 0.25 && (rc.storm || ENV.wxMode === 3)) {
      const cl = CLOUDS[i];
      const d = Math.hypot(cl.x - CAM.cur.x, cl.z - CAM.cur.z) * (0.60 + R() * 0.8);
      if (d < bestD) { bestD = d; pick = i; }
    }
  }
  if (pick < 0) pick = (STORM.ci + 3) % 8;
  const cl = CLOUDS[pick];
  const liveR = cl.effR || cl.rad;
  const bellyY = (cl.baseY || (U.uClY.value - 20));
  const pal = lightningPalette();
  STORM2.ci = pick; STORM2.t = 0; STORM2.flickPh = R() * 6.283;
  /* Variasi intensitas & glow spread sekunder across anvil cluster sesuai jam Pagi/Siang/Sore/Malam */
  const wide = R() < 0.65;
  STORM2.lInt = (wide ? (0.48 + R() * 0.68) : (0.98 + R() * 0.78)) * pal.intMul;
  STORM2.lSpread = (wide ? (1.85 + R() * 1.40) : (0.62 + R() * 0.76)) * pal.spreadMul;
  STORM2.dur = 0.36 + R() * 0.30;
  STORM2.peaks = [0.0, 0.09 + R() * 0.05]; if (R() < 0.5) STORM2.peaks.push(0.20 + R() * 0.07);
  const flashR2 = 0.16 / Math.max(STORM2.lSpread, 0.35);
  const jVar = 0.92 + R() * 0.16;
  cloudU.uFlash2Col.value.set(pal.fR * jVar, pal.fG * jVar, pal.fB * jVar);
  cloudU.uFlash2P.value.set(flashR2, STORM2.lInt, (400 + R() * 260) * pal.spreadMul, wide ? 0 : 1);
  const fx = Math.max(SX0 + 180, Math.min(SX1 - 180, cl.x + (R() - 0.5) * liveR * 0.75));
  const fz = Math.max(SZ0 + 180, Math.min(SZ1 - 180, cl.z + (R() - 0.5) * liveR * 0.75));
  const fy2 = bellyY + 42 + R() * 64;
  cloudU.uFlash2Pos.value.set(fx, fy2, fz);
  ctx.audio?.onLightning?.(fx, fy2, fz, STORM2.lInt * 0.72, false, 0, { isSecondary: true });
}
function triggerStrike(forceIdx = -1, forceWorldPos = null) {
  const { CAM } = ctx;
  let pick = forceIdx >= 0 ? forceIdx : -1, bestD = 1e9;
  if (pick < 0) {
    for (let i = 0; i < 8; i++) {
      const rc = RAIN_CELLS[i];
      if (rc.str > 0.30 && (rc.storm || ENV.wxMode === 3)) {
        const cl = CLOUDS[i];
        const d = Math.hypot(cl.x - CAM.cur.x, cl.z - CAM.cur.z) * (0.65 + R() * 0.7);
        if (d < bestD) { bestD = d; pick = i; }
      }
    }
  }
  const idx = pick >= 0 ? pick : 0;
  const rc = RAIN_CELLS[idx];
  const cl = CLOUDS[idx];
  const liveR = cl.effR || cl.rad;
  const bellyY = (cl.baseY || (U.uClY.value - 22));
  const pal = lightningPalette();
  STORM.ci = idx; STORM.t = 0;
  STORM.flickPh = R() * 6.283;
  /* 3 kelas sambaran petir dengan variasi INTENSITY, GLOW SPREAD, & spektrum 4-fase waktu (Pagi/Siang/Sore/Malam):
     0 = Intra-cloud Sheet Rumble (lembut, glow super lebar menerangi seluruh anvil & mammatus dari dalam!)
     1 = Forked Cloud-to-Ground Bolt (menengah-tajam, inti terang + kanal internal anvil -> perut awan!)
     2 = Superbolt / Anvil Crawler (intensitas tinggi, multi-peak, spread ekstrim atau inti sangat tajam!) */
  const roll = R();
  let lInt, lSpread, worldSpread, wantBolt, yOffFlash, clsMul;
  if (roll < 0.32 && !forceWorldPos) {
    STORM.cls = 0;
    clsMul = 0.90;
    lInt = (0.58 + R() * 0.54) * pal.intMul;
    lSpread = (1.80 + R() * 1.35) * pal.spreadMul;
    worldSpread = (440 + R() * 250) * pal.spreadMul;
    wantBolt = R() < 0.25;
    yOffFlash = 72 + R() * 68;           /* Tinggi di dalam mahkota & kolom anvil! */
    STORM.dur = 0.46 + R() * 0.26;
    STORM.peaks = [0.0, 0.11 + R() * 0.06];
  } else if (roll < 0.74) {
    STORM.cls = 1;
    clsMul = 1.04;
    lInt = (1.05 + R() * 0.68) * pal.intMul;
    lSpread = (0.95 + R() * 0.85) * pal.spreadMul;
    worldSpread = (310 + R() * 170) * pal.spreadMul;
    wantBolt = true;
    yOffFlash = 58 + R() * 58;
    STORM.dur = 0.38 + R() * 0.20;
    STORM.peaks = [0.0, 0.08 + R() * 0.04]; if (R() < 0.68) STORM.peaks.push(0.18 + R() * 0.06);
  } else {
    STORM.cls = 2;
    clsMul = 1.18;
    lInt = (1.72 + R() * 0.76) * pal.intMul;
    lSpread = (R() < 0.42 ? (0.64 + R() * 0.48) : (2.25 + R() * 1.10)) * pal.spreadMul;
    worldSpread = (lSpread > 1.6 ? (520 + R() * 240) : (260 + R() * 130)) * pal.spreadMul;
    wantBolt = true;
    yOffFlash = 68 + R() * 66;
    STORM.dur = 0.50 + R() * 0.24;
    STORM.peaks = [0.0, 0.07 + R() * 0.03, 0.16 + R() * 0.05]; if (R() < 0.65) STORM.peaks.push(0.28 + R() * 0.07);
  }
  STORM.lInt = lInt;
  STORM.lSpread = lSpread;
  STORM.worldSpread = worldSpread;
  const flashR = 0.16 / Math.max(lSpread, 0.35);
  const vVar = 0.94 + R() * 0.12;
  cloudU.uFlashCol.value.set(pal.fR * clsMul * vVar, pal.fG * clsMul * vVar, pal.fB * clsMul * vVar);
  cloudU.uFlashCoreCol.value.set(pal.cR * clsMul, pal.cG * clsMul, pal.cB * clsMul);
  cloudU.uBoltCol.value.set(pal.bR * clsMul, pal.bG * clsMul, pal.bB * clsMul);
  cloudU.uFlashP.value.set(flashR, lInt, worldSpread, STORM.cls);
  const cb = U.uCamBack.value, cbH = Math.hypot(cb.x, cb.z) || 1;
  const fwdBias = liveR * 0.44;
  const fx = forceWorldPos ? Math.max(SX0 + 180, Math.min(SX1 - 180, forceWorldPos.x + (cb.x / cbH) * fwdBias * 0.90))
    : Math.max(SX0 + 180, Math.min(SX1 - 180, cl.x + (cb.x / cbH) * fwdBias + (R() - 0.5) * liveR * 0.44));
  const fz = forceWorldPos ? Math.max(SZ0 + 180, Math.min(SZ1 - 180, forceWorldPos.z + (cb.z / cbH) * fwdBias * 0.90))
    : Math.max(SZ0 + 180, Math.min(SZ1 - 180, cl.z + (cb.z / cbH) * fwdBias + (R() - 0.5) * liveR * 0.44));
  /* Kanal petir volumetrik 3D di DALAM awan:
     - Sambaran tanah (hasBolt): mahkota anvil (uFlashPos) turun ke portal keluar bibir bawah-depan perut awan (uFlashEnd)
       -> pangkal atas petir teroklusi halus oleh perut awan, sementara batang fraktal utamanya menyambar penuh hingga ke atap kota!
     - Sheet / Anvil Crawler (!hasBolt): merambat horizontal melintasi lebar mahkota anvil! */
  STORM.hasBolt = (ENV.stormT > 0.15 || rc.storm || ENV.wxMode === 3 || !!forceWorldPos) && wantBolt;
  const topOx = (R() - 0.5) * Math.min(95, liveR * 0.42);
  const topOz = (R() - 0.5) * Math.min(95, liveR * 0.42);
  const exitY = bellyY - 6;
  if (STORM.hasBolt) {
    U.uFlashPos.value.set(cl.x + topOx, bellyY + yOffFlash, cl.z + topOz);
    cloudU.uFlashEnd.value.set(fx, exitY, fz);
  } else {
    const crAng = R() * 6.283, crLen = Math.min(130, liveR * 0.55);
    U.uFlashPos.value.set(cl.x - Math.cos(crAng) * crLen * 0.5, bellyY + yOffFlash, cl.z - Math.sin(crAng) * crLen * 0.5);
    cloudU.uFlashEnd.value.set(cl.x + Math.cos(crAng) * crLen * 0.5, bellyY + yOffFlash * 0.72, cl.z + Math.sin(crAng) * crLen * 0.5);
  }
  cloudU.uBoltAge.value = 0;
  let gx = fx, gz = fz;
  if (STORM.hasBolt) {
    let si = 0;
    const putS = (x0, y0, z0, x1, y1, z1, width, brTier, topFrac) => {
      if (si >= BOLT_SEGS) return;
      const o3 = si * 3, o4 = si * 4; si++;
      boltB0[o3] = x0; boltB0[o3 + 1] = y0; boltB0[o3 + 2] = z0;
      boltB1[o3] = x1; boltB1[o3 + 1] = y1; boltB1[o3 + 2] = z1;
      boltBW[o4] = width; boltBW[o4 + 1] = brTier; boltBW[o4 + 2] = topFrac; boltBW[o4 + 3] = R();
    };
    /* Midpoint-displacement fraktal sejati: hasilkan patahan listrik organik tajam (bukan polyline lurus generik!) */
    const subdivide = (p0, p1, depth, disp) => {
      let pts = [p0, p1];
      let d = disp;
      for (let lv = 0; lv < depth; lv++) {
        const next = [pts[0]];
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1];
          const mx = (a[0] + b[0]) * 0.5 + (R() - 0.5) * d;
          const my = (a[1] + b[1]) * 0.5 + (R() - 0.5) * d * 0.18;
          const mz = (a[2] + b[2]) * 0.5 + (R() - 0.5) * d;
          next.push([mx, my, mz], b);
        }
        pts = next;
        d *= 0.54;
      }
      return pts;
    };
    const wBoost = 0.80 + Math.min(lInt, 2.5) * 0.24;
    gx = fx + (R() - 0.5) * 90; gz = fz + (R() - 0.5) * 90;
    /* Batang utama mulai di dalam perut awan (exitY + 14) -> teroklusi halus oleh rtCloud (muncul alami dari DALAM awan!) */
    const trunk = subdivide([fx, exitY + 14, fz], [gx, 8, gz], 5, 88);
    const nT = trunk.length - 1;
    for (let k = 0; k < nT; k++) {
      const tf = k / nT;
      const a = trunk[k], b = trunk[k + 1];
      putS(a[0], a[1], a[2], b[0], b[1], b[2], 17.5 * wBoost * (1.0 - tf * 0.42), 0.0, tf);
    }
    /* 3-4 cabang primer + ranting sekunder tipis menyebar ke samping & ke bawah */
    const maxBr = STORM.cls === 2 ? 4 : 3;
    let brMade = 0;
    for (let k = 4; k < nT - 5 && brMade < maxBr && si < BOLT_SEGS - 12; k += 4 + Math.floor(R() * 4)) {
      const origin = trunk[k];
      const tf0 = k / nT;
      const bAng = R() * 6.283;
      const reach = (65 + R() * 75) * (1.1 - tf0 * 0.45);
      const drop = (origin[1] - 12) * (0.38 + R() * 0.34);
      const bEnd = [origin[0] + Math.cos(bAng) * reach, Math.max(12, origin[1] - drop), origin[2] + Math.sin(bAng) * reach];
      const bPts = subdivide(origin, bEnd, 3, 38);
      for (let m = 0; m < bPts.length - 1; m++) {
        const bf = m / (bPts.length - 1);
        const a = bPts[m], b = bPts[m + 1];
        putS(a[0], a[1], a[2], b[0], b[1], b[2], 8.2 * wBoost * (1.0 - bf * 0.60), 0.45, Math.min(1, tf0 + bf * (1 - tf0) * 0.6));
      }
      /* Ranting rambut halus bercabang dari cabang utama */
      if (bPts.length > 4 && si < BOLT_SEGS - 5 && R() < 0.72) {
        const sub0 = bPts[Math.floor(bPts.length * 0.45)];
        const sAng = bAng + (R() < 0.5 ? 1 : -1) * (0.45 + R() * 0.55);
        const sEnd = [sub0[0] + Math.cos(sAng) * (32 + R() * 34), Math.max(16, sub0[1] - (28 + R() * 36)), sub0[2] + Math.sin(sAng) * (32 + R() * 34)];
        const sPts = subdivide(sub0, sEnd, 2, 18);
        for (let m = 0; m < sPts.length - 1; m++) {
          const sf = m / (sPts.length - 1);
          const a = sPts[m], b = sPts[m + 1];
          putS(a[0], a[1], a[2], b[0], b[1], b[2], 4.4 * wBoost * (1.0 - sf * 0.65), 0.90, Math.min(1, tf0 + 0.18 + sf * 0.35));
        }
      }
      brMade++;
    }
    while (si < BOLT_SEGS) putS(0, -999, 0, 0, -999, 0, 0, 0, 0);
    boltA0.needsUpdate = true; boltA1.needsUpdate = true; boltAW.needsUpdate = true;
  }
  ctx.audio?.onLightning?.(fx, bellyY + yOffFlash, fz, lInt, STORM.hasBolt, STORM.cls, { gx, gz, isSecondary: false });
}
function triggerStrikeAt(cloudIdx, worldPos) {
  triggerStrike(cloudIdx, worldPos);
  STORM.cd = 1.4 + R() * 1.8;
}
function stepStorm(dt, anyStorm) {
  const active = anyStorm > 0.22 || ENV.stormT > 0.06 || ENV.wxMode === 3 || STORM.t < STORM.dur;
  if (!active) { U.uFlash.value = 0; cloudU.uFlash2.value = 0; boltMesh.visible = false; flashBeam.visible = false; return; }
  if (STORM.t < STORM.dur) {
    STORM.t += dt;
    let fl = 0;
    for (const pk of STORM.peaks) { const d = STORM.t - pk; if (d >= 0) fl = Math.max(fl, Math.exp(-d * (STORM.cls === 0 ? 10 : 15))); }
    /* Flicker listrik frekuensi tinggi persis Trio Design 03: (0.62 + 0.38 * |sin(t * 38)|) * lInt */
    const flick = 0.62 + 0.38 * Math.abs(Math.sin(U.uTime.value * 38.0 + STORM.flickPh));
    U.uFlash.value = fl * flick * STORM.lInt * (0.66 + 0.40 * Math.max(ENV.stormT, anyStorm * 0.78));
    cloudU.uBoltAge.value = Math.min(1.0, STORM.t / Math.max(STORM.dur, 0.05));
    boltMesh.visible = STORM.hasBolt && fl > 0.05;
    boltMat.uniforms.uBoltOp.value = Math.min(2.35, fl * flick * (0.90 + STORM.lInt * 0.62));
    flashBeam.visible = STORM.hasBolt && fl > 0.025;
  } else {
    U.uFlash.value *= Math.exp(-dt * 12);
    boltMesh.visible = false;
    boltMat.uniforms.uBoltOp.value = 0;
    flashBeam.visible = STORM.hasBolt && U.uFlash.value > 0.03;
    if (anyStorm > 0.22 || ENV.stormT > 0.06 || ENV.wxMode === 3) {
      STORM.cd -= dt;
      if (STORM.cd <= 0) {
        triggerStrike();
        STORM.cd = (ENV.wxMode === 3 || ENV.stormT > 0.35) ? (0.85 + R() * 1.75) : (5.5 + R() * 9.0);
      }
    }
  }
  if (STORM2.t < STORM2.dur) {
    STORM2.t += dt;
    let fl2 = 0;
    for (const pk of STORM2.peaks) { const d = STORM2.t - pk; if (d >= 0) fl2 = Math.max(fl2, Math.exp(-d * 11)); }
    const flick2 = 0.60 + 0.40 * Math.abs(Math.sin(U.uTime.value * 34.0 + STORM2.flickPh));
    cloudU.uFlash2.value = fl2 * flick2 * STORM2.lInt * (0.62 + 0.40 * Math.max(ENV.stormT, anyStorm * 0.78));
  } else {
    cloudU.uFlash2.value *= Math.exp(-dt * 10);
    if (anyStorm > 0.25 || ENV.stormT > 0.15 || ENV.wxMode === 3) {
      STORM2.cd -= dt;
      if (STORM2.cd <= 0) {
        triggerSheet2();
        STORM2.cd = (ENV.wxMode === 3 || ENV.stormT > 0.35) ? (0.75 + R() * 1.65) : (4.8 + R() * 8.0);
      }
    }
  }
}
function updateSky(dt) {
  const { CAM, GRADE, bloom, timeEl } = ctx;
  if (ENV.realtime && !ctx.state.PLAY) { ENV.hour = getWibHour(); timeEl.value = ENV.hour; }
  const wxS = stepRainCells(dt);
  ENV.anyRain = wxS.anyRain; ENV.camRain = wxS.camRain;
  /* Pisahkan overcast global vs hujan lokal: Auto menjaga kontras blok kering vs blok hujan, Hujan & Badai menggelapkan langit monsun secara fisik! */
  const rainTarget = ENV.wxMode === 1 ? 0
    : ENV.wxMode === 3 ? Math.min(0.95, 0.78 + wxS.camRain * 0.17)
    : ENV.wxMode === 2 ? Math.min(0.80, 0.56 + wxS.camRain * 0.24)
    : Math.min(0.42, wxS.camRain * 0.30 + wxS.anyRain * 0.12);
  const wxLerp = ENV.wxMode === 1 ? 2.2 : 1.15;
  ENV.rainT += (rainTarget - ENV.rainT) * Math.min(1, dt * wxLerp);
  ENV.stormT += ((ENV.storm || 0) - ENV.stormT) * Math.min(1, dt * wxLerp);
  cloudU.uStormK.value = Math.min(1, Math.max(ENV.stormT, (wxS.anyStorm || 0) * 0.78));
  const ovTgt = ENV.wxMode === 1 ? 0 : (ENV.wxMode === 3 ? 1.0 : (ENV.wxMode === 2 ? 0.88 : Math.min(0.75, wxS.anyRain * 0.70)));
  cloudU.uOvercastK.value += (ovTgt - cloudU.uOvercastK.value) * Math.min(1, dt * 1.45);
  U.uHour.value = ENV.hour;
  stepStorm(dt, wxS.anyStorm);
  /* [OPSI 1A + UNIFIED CELESTIAL SOURCE OF TRUTH]:
     Orbit Matahari & Bulan 100% terpadu (Orrery, SkyDome, Directional Light, Bayangan Gedung, Awan Volumetrik, & Bayangan Awan).
     Kemiringan orbit -0.72 rad (ke utara -Z) mengunci elevasi puncak jam 12:00 di ~48.7°; override manual CLOUD_P.sunAzimuth/moonAzimuth
     otomatis ikut menyelaraskan posisi celestial sehingga sebab-akibat arah cahaya 1:1 di seluruh dunia! */
  const rn = ENV.rainT, a = (ENV.hour - 6) / 12 * Math.PI, s = Math.sin(a), cA = Math.cos(a);
  const incl = -0.72;
  const sunDir = _sV[0].set(cA, s * Math.cos(incl), s * Math.sin(incl)).normalize();
  if (CLOUD_P.sunAzimuth != null || CLOUD_P.sunElevation != null) {
    const sAz = CLOUD_P.sunAzimuth != null ? THREE.MathUtils.degToRad(CLOUD_P.sunAzimuth) : Math.atan2(sunDir.z, sunDir.x);
    const sEl = CLOUD_P.sunElevation != null ? THREE.MathUtils.degToRad(CLOUD_P.sunElevation) : Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1));
    sunDir.set(Math.cos(sEl) * Math.cos(sAz), Math.sin(sEl), Math.cos(sEl) * Math.sin(sAz)).normalize();
  }
  const sinE = sunDir.y;
  const night = 1 - THREE.MathUtils.smoothstep(sinE, -0.22, 0.12), tw = 4 * night * (1 - night), day = THREE.MathUtils.smoothstep(sinE, -0.04, 0.2);
  /* [OPSI 2A] 4-PHASE SPECTRAL KEY/SHADOW SPLIT (Pagi Champagne -> Siang 5900K Crisp Ivory vs Cerulean Shadow -> Sore Tembaga vs Indigo -> Malam Bulan):
     Geser awal sore ke 14:15+ agar 10:00..14:00 tetap jernih & bebas bias beige! */
  const isPM = THREE.MathUtils.smoothstep(ENV.hour, 14.0, 15.6);
  const warmAM = (1 - THREE.MathUtils.smoothstep(sinE, 0.02, 0.38)) * (1 - isPM);
  const warmPM = (1 - THREE.MathUtils.smoothstep(sinE, 0.02, 0.48)) * isPM;
  const warm = Math.min(1, warmAM * 0.78 + warmPM * 1.12);
  const morn = THREE.MathUtils.smoothstep(ENV.hour, 5.4, 7.2) * (1 - THREE.MathUtils.smoothstep(ENV.hour, 8.6, 10.2));
  const midday = day * (1 - Math.min(1, warmAM + warmPM)) * (1 - night);
  const moon = _sV[1].copy(sunDir).negate();
  if (CLOUD_P.moonAzimuth != null || CLOUD_P.moonElevation != null) {
    const mAz = CLOUD_P.moonAzimuth != null ? THREE.MathUtils.degToRad(CLOUD_P.moonAzimuth) : Math.atan2(moon.z, moon.x);
    const mEl = CLOUD_P.moonElevation != null ? THREE.MathUtils.degToRad(CLOUD_P.moonElevation) : Math.asin(THREE.MathUtils.clamp(moon.y, -1, 1));
    moon.set(Math.cos(mEl) * Math.cos(mAz), Math.sin(mEl), Math.cos(mEl) * Math.sin(mAz)).normalize();
  }
  const sunLightDir = _sV[4].set(sunDir.x, Math.max(0.16, sunDir.y), sunDir.z).normalize();
  const moonLightDir = _sV[2].set(moon.x, Math.max(0.16, moon.y), moon.z).normalize();
  const km = THREE.MathUtils.smoothstep(night, 0.35, 0.9);
  /* Ganti arah key-light tepat saat intensitas nol di maghrib/subuh -> NOL flip bayangan lewat zenit (0, 1, 0)! */
  const useMoon = km >= 0.5;
  const L = _sV[3].copy(useMoon ? moonLightDir : sunLightDir);
  CELESTIAL.sunDir.copy(sunDir);
  CELESTIAL.moonDir.copy(moon);
  const sunVis = THREE.MathUtils.smoothstep(sunDir.y, -0.14, 0.06) * (1 - rn * 0.96);
  const moonVis = THREE.MathUtils.smoothstep(moon.y, -0.14, 0.06) * THREE.MathUtils.smoothstep(night, 0.06, 0.45) * (1 - rn * 0.92);
  CELESTIAL.sunCoreMat.uniforms.uVis.value = sunVis; CELESTIAL.sunHaloMat.uniforms.uVis.value = 0;
  CELESTIAL.moonCoreMat.uniforms.uVis.value = moonVis; CELESTIAL.moonHaloMat.uniforms.uVis.value = 0;
  CELESTIAL.sunGroup.visible = sunVis > 0.01; CELESTIAL.moonGroup.visible = moonVis > 0.01;
  U.uNight.value = night; U.uSunDir.value.copy(L);
  /* HIGH-CRI PHYSICAL SOLAR SPECTRUM (Three.js r180 Physical Units -> duduk di sweet spot AgX 0.2..1.6 linear, NOL overexposure 16.8 & NOL bunuh kanal biru!) */
  const elClamp = Math.max(sinE, 0.03), elDeg = Math.asin(Math.min(1, elClamp)) * 57.2958;
  const airmass = 1 / (elClamp + 0.15 * Math.pow(elDeg + 3.885, -1.253));
  const betaM = 0.016 + rn * 0.042;
  const tR = Math.exp(-airmass * (0.046 + betaM)), tG = Math.exp(-airmass * (0.096 + betaM)), tB = Math.exp(-airmass * (0.205 + betaM));
  const tMax = Math.max(tR, 0.08);
  const physSunC = _sC[0].setRGB(tR / tMax, Math.pow(tG / tMax, 0.76), Math.pow(tB / tMax, 0.58), THREE.SRGBColorSpace);
  const trueSunset = (1 - THREE.MathUtils.smoothstep(sinE, 0.01, 0.20)) * isPM;
  const tropicalNoon = THREE.MathUtils.smoothstep(ENV.hour, 11.8, 12.6) * (1 - THREE.MathUtils.smoothstep(ENV.hour, 14.2, 15.2)) * day;
  /* 5 Fase Spektral High-CRI: Pagi Champagne -> 10-15:00 Putih/Hangat-Tipis Tergantung Kondisi -> Sore Emas Jernih -> Sunset Apricot (nol warna pekat/cokelat!)
     Siang 12-14 BERGANTUNG KONDISI: udara tenang + aerosol/kelembapan tinggi (smog pekat, angin lemah) -> gading hangat tipis (Mie menyerap biru);
     angin kencang (polusi terencerkan) atau langit tertutup awan -> putih jernih. */
  const noonWarmK = THREE.MathUtils.smoothstep(U.uSmog.value, 0.12, 0.26) * (1 - cloudU.uOvercastK.value) * (1 - rn);
  const noonC = _cTmp.setRGB(1.0, 0.992 - 0.018 * noonWarmK, 0.982 - 0.052 * noonWarmK, THREE.SRGBColorSpace);
  if (midday > 0.01) physSunC.lerp(noonC, midday * 0.82);
  if (tropicalNoon > 0.01) physSunC.lerp(noonC, tropicalNoon * 0.82);
  if (morn > 0.01) physSunC.lerp(_cTmp.setRGB(1.0, 0.960, 0.895, THREE.SRGBColorSpace), morn * 0.34);
  if (warmPM * day > 0.01) physSunC.lerp(_cTmp.setRGB(1.0, 0.885, 0.715, THREE.SRGBColorSpace), warmPM * day * 0.40);
  if (trueSunset * day > 0.01) physSunC.lerp(_cTmp.setRGB(1.0, 0.74, 0.49, THREE.SRGBColorSpace), trueSunset * day * 0.48);
  sun.color.copy(physSunC).lerp(_cMoon, km);
  /* [SCULPTED ARCHITECTURAL KEY-TO-FILL (~6:1..10:1)]:
     - Key Matahari dipulihkan ke 6.85 + dorongan golden-hour 1.25 agar fasad sore bersinar jernih terpisah dari bayangan sejuk!
     - Fill, Hemi, & IBL dijaga proporsional agar lantai bayangan tetap tegas & kaya warna. */
  const sunFlux = (6.85 * (0.80 + 0.20 * Math.min(1, tG / 0.82)) + 1.25 * warmPM + 0.90 * warmAM + 0.25 * tropicalNoon) * day * (1 - rn * 0.76) * (1 + 0.08 * (1 - rn));
  /* Key:fill siang dipertajam (~2.35x display sunlit/shadow): ambient langit -14% saat cerah, bayangan diisi bounce hangat (bukan abu-abu yang bikin keruh) */
  const ambDayK = 1 - 0.14 * day * (1 - rn) * (1 - night);
  const sunFade = 1 - THREE.MathUtils.smoothstep(km, 0.06, 0.48);
  const moonFade = THREE.MathUtils.smoothstep(km, 0.52, 0.92);
  /* [NOCTURNAL DIRECTIONAL RELIEF] Bulan terkalibrasi (0.58) -> bayangan & relief malam tegas, dinding putih tetap cool silver-slate bukan putih kapur! */
  sun.intensity = useMoon ? (0.58 * (1 - rn * 0.52) * moonFade) : (sunFlux * sunFade); sun.userData.dir = L;
  U.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity * 0.23);
  /* Langit & Shadow Fill Sejuk (Cerulean-Slate di Siang, Indigo-Cobalt di Sore -> pemisahan Warm Sun vs Cool Shadow super tajam!) */
  const dayZen = _sC[1].setRGB(0.09 + 0.04 * (1 - tB) - 0.02 * warmPM, 0.36 + 0.16 * tG - 0.10 * warmPM, 0.86 + 0.10 * tB - 0.06 * warmPM, THREE.SRGBColorSpace).lerp(_cRainZen, rn * 0.78);
  const dayHor = _sC[2].setRGB(0.50 + 0.32 * warmPM + 0.14 * warmAM, 0.72 + 0.10 * tG - 0.14 * warmPM, 0.94 - 0.30 * warmPM - 0.08 * warmAM, THREE.SRGBColorSpace).lerp(_cRainHor, rn * 0.78);
  const skyC = _sC[3].copy(dayZen).lerp(dayHor, 0.34).lerp(_cNightSky, night).lerp(_cTwSky, tw * 0.78);
  const celF = U.uCel.value;
  const fx = THREE.MathUtils.lerp(-sunLightDir.x, -moonLightDir.x, km), fz = THREE.MathUtils.lerp(-sunLightDir.z, -moonLightDir.z, km), fh = Math.hypot(fx, fz);
  const fd = _v3.set(fh > 1e-3 ? fx : 0, Math.max(THREE.MathUtils.lerp(0.20, 0.14, km), 1 - fh), fh > 1e-3 ? fz : 0).normalize();
  fillL.position.copy(fd).multiplyScalar(1000); fillL.target.position.set(0, 0, 0);
  fillL.color.copy(skyC).lerp(_cTmp.setRGB(0.56, 0.76, 1.0, THREE.SRGBColorSpace), 0.48 * day * (1 - rn)).lerp(_cCity, km * 0.82);
  /* Turunkan ambient fill malam agar dinding tak-berlampu tetap slate-biru dalam -> jendela & lampu PJU menonjol dramatis */
  fillL.intensity = THREE.MathUtils.lerp(0.18 * day * (1 - rn * 0.32) + rn * 0.12, 0.062, km) * (1 - celF * 0.85);
  hemi.color.copy(skyC).lerp(_cTmp.setRGB(0.76, 0.86, 0.98, THREE.SRGBColorSpace), 0.24 * day * (1 - rn));
  /* Pantulan batu netral-seimbang mengisi sisi bawah; saat hujan turun ke abu-slate lembap agar gedung tetap bervolume tanpa mencuci bayangan! */
  hemi.groundColor.copy(_cGndDay).lerp(_cTmp.setRGB(0.60, 0.56, 0.50, THREE.SRGBColorSpace), 0.58 * day * (1 - rn * 0.65)).lerp(_cTmp.setRGB(0.18, 0.21, 0.25, THREE.SRGBColorSpace), rn * 0.62 * day).lerp(_cGndNight, night);
  hemi.intensity = ((0.31 + 0.05 * rn) * (1 - night * 0.78) * ambDayK + night * 0.060 + tw * 0.15) * (1 - celF * 0.85);
  U.uAmbCol.value.copy(hemi.color).multiplyScalar((0.32 * (1 - night * 0.70) * (1 - rn * 0.22) + rn * 0.06) * ambDayK);
  /* Konservasi energi IBL hujan: kubah awan gelap menurunkan energi lingkungan (-44%), mencegah permukaan basah meledak seperti krom! */
  scene.environmentIntensity = ((0.74 * day * ambDayK + 0.54 * tw + 0.17 * night) * (1 - rn * 0.44)) * (1 - celF * 0.96);
  /* SATU warna cakrawala terpadu — haze dijaga jernih agar overview siang & sore tetap crisp tidak berkabut keruh! */
  const horUnif = _sC[4].copy(dayHor).lerp(physSunC, (0.20 * warmPM + 0.10 * warmAM) * day).lerp(_cNightHaze, night).lerp(_cTwHaze, tw * 0.54);
  const farUnif = _sC[5].copy(horUnif).lerp(dayZen, 0.28 * (1 - night)).lerp(_cNightFar, night * 0.45).lerp(_cTwFar, tw * 0.35);
  scene.fog.color.copy(horUnif); scene.fog.near = 110 + rn * 55;
  /* Jaga uFogFar tetap tipis terkendali saat Hujan/Badai agar overview 500m tidak ketutup kabut abu rata; kedalaman hujan dipegang 3D VolumetricPass + localized rain veil! */
  U.uFogFar.value.set(0.0004 + 0.0014 * warm * day + 0.014 * rn, (0.042 + 0.012 * warm * day) * (1 - night * 0.35) + 0.082 * rn, celF);
  U.uFogFarCol.value.copy(farUnif);
  U.uFogMie.value.copy(physSunC).multiplyScalar((0.09 + 0.11 * warm) * day * (1 - rn * 0.8)); /* haze Mie bersih tanpa kabut cokelat rata */
  renderer.setClearColor(_cTmp.copy(farUnif).lerp(dayZen, 0.28 * day * (1 - rn)).multiplyScalar(0.88));
  const zen = _sC[6].copy(dayZen).lerp(_cNightZen, night).lerp(_cTwZen, tw * 0.68);
  U.uSkyZenCol.value.copy(zen); U.uSkyHorCol.value.copy(horUnif); U.uMoonK.value = km; U.uOvercast.value = rn;
  skyMat.uniforms.uZen.value.copy(zen); skyMat.uniforms.uHor.value.copy(horUnif);
  skyMat.uniforms.uGnd.value.copy(_cSkyGndD).lerp(_cSkyGndN, night); skyMat.uniforms.uSun.value.copy(L); skyMat.uniforms.uSunTrue.value.copy(sunDir); skyMat.uniforms.uMoon.value.copy(moon); skyMat.uniforms.uSunC.value.copy(sun.color).multiplyScalar((1 - night) * (1 - rn) * 1.45);
  skyMat.uniforms.uNightS.value = night; skyMat.uniforms.uWarmS.value = warm * day * (1 - night); skyMat.uniforms.uCityC.value.copy(_cCity).multiplyScalar(0.75 + 0.4 * rn);
  skyMat.uniforms.uSkyl.value.copy(farUnif).multiplyScalar(0.62).lerp(_cSkylMid, 0.3).lerp(_cSkylN, night);
  /* Exposure Anchoring: kurva AgX berpivot tidak lagi menggelapkan midtone -> kompensasi +0.035 lama dicabut; hujan & badai meredup alami (-0.05) */
  const expReal = 1.02 + night * 0.12 - rn * 0.05 + 0.06 * (warmPM + warmAM * 0.85) * (1 - night) * (1 - rn * 0.75);
  const expCel  = 0.78 + night * 0.22 + 0.06 * warm * (1 - night);
  renderer.toneMappingExposure = THREE.MathUtils.lerp(expReal, expCel, celF);
  GRADE.uniforms.uExp.value = renderer.toneMappingExposure;
  /* Adaptasi kromatik Von Kries moderat (maks 0.28 -> netralkan kabut berlebih tanpa menyapu hangat golden-hour atau membirukan bayangan!) */
  { const wSun = 0.82 * day * (1 - rn * 0.62), wSky = 0.12 + 0.28 * rn, wFog = 0.08 + 0.10 * rn, sm = Math.max(sun.color.r, sun.color.g, sun.color.b, 1e-3);
    const wr = sun.color.r / sm * wSun + skyC.r * wSky + horUnif.r * wFog, wg = sun.color.g / sm * wSun + skyC.g * wSky + horUnif.g * wFog, wb = sun.color.b / sm * wSun + skyC.b * wSky + horUnif.b * wFog;
    const wl = Math.max(0.2126 * wr + 0.7152 * wg + 0.0722 * wb, 1e-3), k = Math.min(0.16, (0.14 - 0.06 * midday * (1 - rn) - 0.04 * warm * day) * (1 - night * 0.45) + 0.10 * tw) * (1 - celF); /* siang cerah cap ~0.08 -> kehangatan matahari tidak dinetralkan */
    const g = (c) => THREE.MathUtils.clamp(THREE.MathUtils.lerp(1, wl / Math.max(c, 1e-3), k), 0.88, 1.18);
    const gr = g(wr), gg = g(wg), gb = g(wb), gl = 0.2126 * gr + 0.7152 * gg + 0.0722 * gb;
    GRADE.uniforms.uWB.value.set(gr / gl, gg / gl, gb / gl); }
  /* Slight clean architectural bloom: menangkap kilau spekular fasad menghadap matahari & glint kaca HDR (tanpa memudarkan kontras bayangan) */
  const amBloom = Math.max(warmAM, morn * 0.72) * (1 - night) * (1 - rn * 0.55);
  const pmBloom = warmPM * (1 - night) * (1 - rn * 0.55);
  const warmBl = Math.max(amBloom, pmBloom);
  const bStrReal = THREE.MathUtils.lerp((0.17 + 0.03 * tropicalNoon) * day * (1 - rn * 0.50), 0.22, warmBl) * (1 - night) + night * 0.42 + rn * 0.02 - night * rn * 0.10;
  const bThrReal = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1.52, 1.72, day * (1 - warmBl)), 0.72, THREE.MathUtils.smoothstep(night, 0.20, 0.75));
  const bRadReal = 0.78 + warm * 0.12 * (1 - night) + night * 0.16;
  bloom.exp = renderer.toneMappingExposure;
  bloom.strength = THREE.MathUtils.lerp(bStrReal, 0.18 + warm * 0.08 * (1 - night) + night * 0.34, celF) + U.uFlash.value * 0.22;
  bloom.threshold = THREE.MathUtils.lerp(bThrReal, 0.90 - night * 0.26, celF);
  bloom.radius = THREE.MathUtils.lerp(bRadReal, 0.85, celF);
  bloom.enabled = Boolean(CFG.bloom) && bloom.strength > 0.012;
  GRADE.uniforms.uBloomStr.value = bloom.enabled ? bloom.strength : 0.0;
  monasFlameM.emissiveIntensity = 0.05 + night * 2.8; GRADE.uniforms.uWarm.value = warmPM * day * (1 - night) * (1 - rn);
  U.uWet.value += ((ENV.camRain > 0.25 ? 1 : 0) - U.uWet.value) * Math.min(1, dt * (ENV.camRain > 0.25 ? 0.38 : 0.055));
  U.uHeat.value = midday * (1 - rn) * Math.max(0, 1 - U.uWet.value * 1.25) * (1 - night);
  /* [ATMOS v3] SMOG BERLAPIS & BERINTERELASI:
     - waktu: pagi = inversi (lapisan rendah & tebal, mutiara dingin), siang = lapisan sedikit naik (gading terang), sore = paling pekat (amber),
       malam = tipis & rendah tapi disinari lampu kota dari bawah
     - angin: makin kencang makin encer (dilusi) & makin cepat terbawa; plume bergeser ke hilir; angin laut sore mendorongnya ke darat
     - hujan: tercuci (sisa 20%); badai: hampir bersih
     Lapisan dangkal (H 24–46 m) -> menara keluar dari selaput polusi = kontras kedalaman yang terbaca di kamera iso (fix "siang flat"). */
  { const W = U.uWind.value, wz = W.z, dil = 1 / (1 + Math.max(0, wz - 0.7) * 0.55), inv = morn * (1 - rn);
    U.uSmog.value = (0.22 + 0.06 * warmPM + 0.20 * inv) * (1 - rn * 0.80) * (1 - night * 0.55) * dil; /* kabut atmosfer tipis elegan di 500m tanpa mencuci warna kota! */
    const Hs = THREE.MathUtils.lerp(THREE.MathUtils.lerp(36, 46, midday) - 12 * inv, 24, night); U.uSmogP.value.x = Hs; U.uSmogP.value.y = Hs * 7;
    const A = U.uSmogAdv.value, v = 2.4 * wz; A.x = (A.x + W.x * v * dt) % 20000; A.y = (A.y + W.y * v * dt) % 20000; A.z = W.x * 140 * Math.min(1.5, wz); A.w = W.y * 140 * Math.min(1.5, wz);
    const wM = morn * (1 - night), wD = midday, wP = warmPM * (1 - night), wN = night, ws = wM + wD + wP + wN, C = U.uSmogCol.value;
    /* [LIGHT RIG A] warna AEROSOL netral (abu-krem); warna jam datang dari cahaya matahari/langit yang menyinarinya -> dulu amber tabel × matahari amber = dobel cokelat */
    if (ws > 1e-3) C.set((0.84 * wM + 0.88 * wD + 0.88 * wP + 0.42 * wN) / ws, (0.85 * wM + 0.85 * wD + 0.83 * wP + 0.36 * wN) / ws, (0.86 * wM + 0.78 * wD + 0.74 * wP + 0.32 * wN) / ws, night * (1 - rn * 0.5));
    else C.set(0.66, 0.58, 0.47, night * (1 - rn * 0.5)); }
  U.uSteam.value = 0;
  if (U.uFlash.value > 0.01) { fillL.intensity += U.uFlash.value * 1.20; hemi.intensity += U.uFlash.value * 0.44; }
  const anyR = ENV.anyRain || 0;
  U.uRainOn.value = Math.min(1.35, anyR); rain.visible = anyR > 0.02; splash.visible = rain.visible && CAM.cur.zoom > 1.6;
  /* Target diurnal Jakarta wind (offshore calm inversion night/dawn -> coastal sea-breeze peak 13:30-16:00 -> calm twilight) */
  if (!_windState.init) stepWindClock(0, U.uTime.value || 0, true);
  /* [SINGLE SOURCE OF TRUTH: 24-HOUR SUN & MOON VOLUMETRIC CLOUD LIGHTING RIG]
     Interplay penuh Matahari (Pagi/Siang/Sore/Senja) & Bulan (Malam) mencakup azimuth, elevasi, & intensitas.
     Transisi Sun <-> Moon melewati busur zenit aman (NOL kolaps antipodal ke 0,0,0 saat senja/subuh!),
     dan di malam hari azimuth + elevasi Bulan terus berputar real-time mengikuti orbit langit! */
  cloudU.uSunTrue.value.copy(sunDir);
  cloudU.uMoonTrue.value.copy(moon);
  cloudU.uTodPhase.value.set(warmAM * day, warmPM * day, tw, night);
  {
    const P = CLOUD_P;
    /* 1) Vektor Matahari (siang) & Bulan (malam) 1:1 terkunci ke CELESTIAL.sunDir & CELESTIAL.moonDir (sudah mencakup override manual!) */
    const dayVec = _sV[5].set(sunDir.x, Math.max(0.06, sunDir.y), sunDir.z).normalize();
    const moonSinEl = moon.y;
    const nightVec = _sV[6].set(moon.x, Math.max(0.10, moonSinEl), moon.z).normalize();

    /* Azimuth-preserving crossfade Sun <-> Moon: jaga arah horizontal tetap tajam saat terbit/terbenam sambil aman di titik antipodal! */
    const mBlend = THREE.MathUtils.smoothstep(night, 0.42, 0.72);
    const trueDir = _sV[7].copy(dayVec).lerp(nightVec, mBlend);
    trueDir.y += Math.sin(mBlend * Math.PI) * 0.18;
    if (trueDir.lengthSq() < 1e-4) trueDir.set(0, 1, 0); else trueDir.normalize();
    U.uClSun.value.copy(trueDir);

    /* Modulasi intensitas & elevasi fisik Matahari + Bulan secara kontinyu */
    const sunSinEl = sunDir.y;
    const sunElFade = sunSinEl < -0.04 ? Math.max(0, 1 + sunSinEl / 0.28) : (0.76 + 0.34 * THREE.MathUtils.smoothstep(sunSinEl, 0.0, 0.65));
    const moonElFade = moonSinEl < -0.04 ? Math.max(0, 1 + moonSinEl / 0.28) : (0.60 + 0.65 * THREE.MathUtils.smoothstep(moonSinEl, 0.04, 0.72));
    const twDip = 1.0 - 0.38 * Math.sin(mBlend * Math.PI);
    const sIntP = P.sunIntensity ?? 1.0;
    const mIntP = P.moonIntensity ?? 1.0;

    const sm = Math.max(sun.color.r, sun.color.g, sun.color.b, 1e-3);
    const sR = sun.color.r / sm, sG = sun.color.g / sm, sB = sun.color.b / sm;
    const amW = warmAM * day * (1 - night), pmW = warmPM * day * (1 - night);

    /* Direct key radiance siang (Pagi champagne -> Siang crisp ivory -> Sore Golden Deck tembaga -> Senja) */
    const dayKeyInt = (1.56 + 0.48 * pmW + 0.30 * amW) * sIntP * sunElFade * twDip;
    let dLr = sR * dayKeyInt, dLg = sG * dayKeyInt, dLb = sB * dayKeyInt;
    if (amW > 0.01) { dLr = THREE.MathUtils.lerp(dLr, 2.04 * sIntP * sunElFade, amW * 0.50); dLg = THREE.MathUtils.lerp(dLg, 1.48 * sIntP * sunElFade, amW * 0.50); dLb = THREE.MathUtils.lerp(dLb, 0.94 * sIntP * sunElFade, amW * 0.50); }
    if (pmW > 0.01) { dLr = THREE.MathUtils.lerp(dLr, 2.48 * sIntP * sunElFade, pmW * 0.64); dLg = THREE.MathUtils.lerp(dLg, 1.18 * sIntP * sunElFade, pmW * 0.64); dLb = THREE.MathUtils.lerp(dLb, 0.48 * sIntP * sunElFade, pmW * 0.64); }
    if (tw > 0.01)  { dLr = THREE.MathUtils.lerp(dLr, 1.32 * sIntP, tw * 0.46); dLg = THREE.MathUtils.lerp(dLg, 0.60 * sIntP, tw * 0.46); dLb = THREE.MathUtils.lerp(dLb, 0.72 * sIntP, tw * 0.46); }

    /* Direct key radiance malam: pancaran bulan perak-kobalt tajam sesuai azimuth & elevasi Bulan! */
    const moonKey = moonElFade * mIntP * twDip;
    const nLr = 0.52 * moonKey, nLg = 0.68 * moonKey, nLb = 1.15 * moonKey;
    let lr = THREE.MathUtils.lerp(dLr, nLr, mBlend);
    let lg = THREE.MathUtils.lerp(dLg, nLg, mBlend);
    let lb = THREE.MathUtils.lerp(dLb, nLb, mBlend);

    const ovK = cloudU.uOvercastK.value || 0;
    const rnCloud = Math.min(1, Math.max(rn * 1.45, ovK * 0.78));
    const stDim = 1 - ENV.stormT * THREE.MathUtils.lerp(0.28, 0.12, night) - rnCloud * THREE.MathUtils.lerp(0.32, 0.12, night);
    const lLum = 0.299 * lr + 0.587 * lg + 0.114 * lb;
    const lDesat = rnCloud * 0.62 * (1 - night * 0.65);
    cloudU.uClLCol.value.set(
      THREE.MathUtils.lerp(lr, lLum, lDesat) * stDim,
      THREE.MathUtils.lerp(lg, lLum, lDesat) * stDim,
      THREE.MathUtils.lerp(lb, lLum, lDesat) * (1 - ENV.stormT * THREE.MathUtils.lerp(0.24, 0.08, night) - rnCloud * THREE.MathUtils.lerp(0.30, 0.10, night))
    );

    /* Top ambient (langit zenit) & Bottom ambient (pantulan kota/cakrawala): saat Hujan/Badai netralkan jadi slate abu-abu sejati, bukan biru-lavender! */
    let atr = THREE.MathUtils.lerp(0.32, 0.28, pmW), atg = THREE.MathUtils.lerp(0.46, 0.25, pmW), atb = THREE.MathUtils.lerp(0.76, 0.52, pmW);
    atr = THREE.MathUtils.lerp(atr, 0.36, amW * 0.5); atg = THREE.MathUtils.lerp(atg, 0.46, amW * 0.5); atb = THREE.MathUtils.lerp(atb, 0.76, amW * 0.5);
    atr = THREE.MathUtils.lerp(atr, 0.15, tw * 0.7);  atg = THREE.MathUtils.lerp(atg, 0.17, tw * 0.7);  atb = THREE.MathUtils.lerp(atb, 0.36, tw * 0.7);
    const nAmbScale = 0.75 + 0.35 * moonElFade;
    atr = THREE.MathUtils.lerp(atr, 0.105 * nAmbScale, night);
    atg = THREE.MathUtils.lerp(atg, 0.145 * nAmbScale, night);
    atb = THREE.MathUtils.lerp(atb, 0.305 * nAmbScale, night);
    const atLum = 0.299 * atr + 0.587 * atg + 0.114 * atb;
    const atDesat = rnCloud * 0.78 * (1 - night * 0.65);
    const stAmb = (1 - ENV.stormT * THREE.MathUtils.lerp(0.32, 0.12, night)) * (1 - rnCloud * THREE.MathUtils.lerp(0.24, 0.08, night));
    cloudU.uClAmbT.value.set(
      THREE.MathUtils.lerp(atr, atLum * 0.97, atDesat) * stAmb,
      THREE.MathUtils.lerp(atg, atLum * 0.99, atDesat) * stAmb,
      THREE.MathUtils.lerp(atb, atLum * 1.03, atDesat) * stAmb
    );

    let abr = THREE.MathUtils.lerp(0.36, 0.54, pmW), abg = THREE.MathUtils.lerp(0.42, 0.30, pmW), abb = THREE.MathUtils.lerp(0.54, 0.24, pmW);
    abr = THREE.MathUtils.lerp(abr, 0.48, amW * 0.55); abg = THREE.MathUtils.lerp(abg, 0.43, amW * 0.55); abb = THREE.MathUtils.lerp(abb, 0.42, amW * 0.55);
    abr = THREE.MathUtils.lerp(abr, 0.24, tw * 0.65);  abg = THREE.MathUtils.lerp(abg, 0.16, tw * 0.65);  abb = THREE.MathUtils.lerp(abb, 0.24, tw * 0.65);
    /* Bawah awan malam mengambil rona hangat lampu kota (persis AB [0.14, 0.09, 0.06] di Trio Night Anvil!) */
    abr = THREE.MathUtils.lerp(abr, 0.135, night);
    abg = THREE.MathUtils.lerp(abg, 0.096, night);
    abb = THREE.MathUtils.lerp(abb, 0.074, night);
    const abLum = 0.299 * abr + 0.587 * abg + 0.114 * abb;
    const abDesat = rnCloud * 0.84 * (1 - night * 0.70);
    const abDim = (1 - ENV.stormT * THREE.MathUtils.lerp(0.46, 0.12, night)) * (1 - rnCloud * THREE.MathUtils.lerp(0.38, 0.10, night));
    cloudU.uClAmbB.value.set(
      THREE.MathUtils.lerp(abr, abLum * 0.96, abDesat) * abDim,
      THREE.MathUtils.lerp(abg, abLum * 0.98, abDesat) * abDim,
      THREE.MathUtils.lerp(abb, abLum * 1.03, abDesat) * abDim
    );

    /* Atmospheric haze color (Style 02 siang / Trio Night Anvil [0.10, 0.14, 0.30] malam) */
    let hzr = THREE.MathUtils.lerp(0.58, 0.98, pmW), hzg = THREE.MathUtils.lerp(0.72, 0.54, pmW), hzb = THREE.MathUtils.lerp(0.92, 0.34, pmW);
    hzr = THREE.MathUtils.lerp(hzr, 0.86, amW * 0.6); hzg = THREE.MathUtils.lerp(hzg, 0.72, amW * 0.6); hzb = THREE.MathUtils.lerp(hzb, 0.62, amW * 0.6);
    hzr = THREE.MathUtils.lerp(hzr, 0.34, tw * 0.65); hzg = THREE.MathUtils.lerp(hzg, 0.24, tw * 0.65); hzb = THREE.MathUtils.lerp(hzb, 0.42, tw * 0.65);
    hzr = THREE.MathUtils.lerp(hzr, 0.095 * nAmbScale, night);
    hzg = THREE.MathUtils.lerp(hzg, 0.135 * nAmbScale, night);
    hzb = THREE.MathUtils.lerp(hzb, 0.280 * nAmbScale, night);
    cloudU.uClHazeCol.value.set(hzr, hzg, hzb).multiplyScalar(P.haze);

    /* Simpan status live Sun & Moon pada window.__cloud._liveLight agar mudah diaudit real-time */
    if (P._liveLight) {
      P._liveLight.body = mBlend > 0.5 ? 'moon' : 'sun';
      P._liveLight.azDeg = +(THREE.MathUtils.radToDeg(Math.atan2(trueDir.z, trueDir.x))).toFixed(1);
      P._liveLight.elDeg = +(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(trueDir.y, -1, 1)))).toFixed(1);
      P._liveLight.sunAzDeg = +(THREE.MathUtils.radToDeg(Math.atan2(sunDir.z, sunDir.x))).toFixed(1);
      P._liveLight.sunElDeg = +(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1)))).toFixed(1);
      P._liveLight.moonAzDeg = +(THREE.MathUtils.radToDeg(Math.atan2(moon.z, moon.x))).toFixed(1);
      P._liveLight.moonElDeg = +(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(moon.y, -1, 1)))).toFixed(1);
      P._liveLight.intensity = +(mBlend > 0.5 ? moonKey : dayKeyInt).toFixed(3);
      P._liveLight.nightExposure = THREE.MathUtils.clamp(P.nightExposure ?? 0.40, 0.30, 0.50);
    }

    /* Warna kompatibel untuk contrail, tirai hujan, & cirrostratus */
    cloudU.uCloudCol.value.setRGB(sR, sG, sB).lerp(_cTmp.copy(skyC), 0.10).multiplyScalar(1.12)
      .lerp(_cTmp.setRGB(0.60, 0.38, 0.52), tw * 0.72)
      .lerp(_cTmp.setRGB(0.24 * nAmbScale, 0.33 * nAmbScale, 0.54 * nAmbScale), night);
    cloudU.uShadeCol.value.copy(horUnif).lerp(zen, 0.35).multiplyScalar(0.68).addScalar(0.12)
      .lerp(_cTmp.setRGB(0.14, 0.16, 0.32), tw * 0.80)
      .lerp(_cTmp.setRGB(0.06, 0.09, 0.16), night);
    if (ENV.stormT > 0.05) { cloudU.uCloudCol.value.multiplyScalar(1 - ENV.stormT * 0.24); cloudU.uShadeCol.value.multiplyScalar(1 - ENV.stormT * 0.28); }
  }
  const nowEnv = performance.now();
  const wantKey = Math.round(ENV.hour * 10) + '|' + Math.round(rn * 8);
  if (!ENV.key) {
    ENV.key = wantKey; ENV.pendingKey = wantKey; ENV.chgT = nowEnv;
    ENV.lastEnvT = nowEnv; ENV.lastEnvH = ENV.hour; ENV.lastEnvR = rn;
    rebuildEnv();
  } else if (wantKey !== ENV.key) {
    if (ENV.pendingKey !== wantKey) { ENV.pendingKey = wantKey; ENV.chgT = nowEnv; }
    const sinceLast = nowEnv - (ENV.lastEnvT || 0);
    const settled = (nowEnv - (ENV.chgT || 0)) >= 110 && sinceLast >= 110;
    const coarseReady = sinceLast >= 260 && (Math.abs(ENV.hour - (ENV.lastEnvH || 0)) >= 0.22 || Math.abs(rn - (ENV.lastEnvR || 0)) >= 0.20);
    if (settled || coarseReady) {
      ENV.key = wantKey; ENV.lastEnvT = nowEnv; ENV.lastEnvH = ENV.hour; ENV.lastEnvR = rn;
      rebuildEnv();
    }
  }
  return { L };
}
/* [SINGLE SOURCE OF TRUTH] Dead rimL dihapus dari scene (NUM_DIR_LIGHTS 3 -> 2); no-op dipertahankan untuk kompatibilitas pemanggil frame-loop */
function placeRim() {}

/* Diurnal Jakarta Wind & Integrated Monotonic Wind Clock (zero secular phase explosion, zero time-scrub whiplash!) */
const _windState = { init: false, ang: Math.atan2(-0.97, 0.24), spd: 0.26, gust: 0.22, lastBlendAng: -999 };
const _WIND_A_SEA = Math.atan2(0.94, -0.34), _WIND_A_LAND = Math.atan2(-0.97, 0.24);
const _WIND_D_ANG = Math.atan2(Math.sin(_WIND_A_SEA - _WIND_A_LAND), Math.cos(_WIND_A_SEA - _WIND_A_LAND));
function stepWindClock(dt, simT, snap = false) {
  const h = ENV.hour;
  const rn = Math.max(ENV.camRain || 0, (ENV.anyRain || 0) * 0.55);
  const st = ENV.stormT || 0;
  /* Sea breeze onshore window (09:30 -> 19:30) with realistic Gaussian-like convective afternoon peak at ~14:30 WIB */
  const seaOn = THREE.MathUtils.smoothstep(h, 9.2, 12.2) * (1 - THREE.MathUtils.smoothstep(h, 17.6, 20.4));
  const peakPM = Math.exp(-Math.pow((h - 14.5) / 2.6, 2));
  const dawnCalm = THREE.MathUtils.smoothstep(h, 5.2, 6.8) * (1 - THREE.MathUtils.smoothstep(h, 8.4, 10.2));
  const nightQuiet = 1 - THREE.MathUtils.smoothstep(h, 5.5, 8.5) * (1 - THREE.MathUtils.smoothstep(h, 19.5, 22.0));
  const targetAng = _WIND_A_LAND + _WIND_D_ANG * seaOn + 0.16 * Math.sin(simT * 0.011) + 0.06 * Math.sin(simT * 0.037 + 1.0);
  /* Base wind strength: ~0.19 nocturnal inversion, ~0.24 calm morning (07:00), ~0.95 afternoon sea-breeze peak, up to 2.5 in storm */
  const baseSpd = 0.24 - 0.05 * nightQuiet - 0.02 * dawnCalm + 0.42 * seaOn + 0.34 * peakPM;
  const targetSpd = Math.min(2.55, baseSpd * (1 + rn * 1.15 + st * 0.95));
  const targetGust = THREE.MathUtils.clamp(0.18 + 0.26 * seaOn + 0.24 * peakPM - 0.03 * nightQuiet + rn * 0.36 + st * 0.48, 0.16, 1.25);

  if (snap || !_windState.init) {
    _windState.init = true;
    _windState.ang = targetAng;
    _windState.spd = targetSpd;
    _windState.gust = targetGust;
  } else if (dt > 0) {
    const k = 1 - Math.exp(-dt * 2.2);
    let da = targetAng - _windState.ang;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    _windState.ang += da * k;
    _windState.spd += (targetSpd - _windState.spd) * k;
    _windState.gust += (targetGust - _windState.gust) * k;
  }

  const wx = Math.cos(_windState.ang), wy = Math.sin(_windState.ang), wEff = _windState.spd;
  U.uWind.value.set(wx, wy, wEff);
  if (WF.blend && (snap || Math.abs(_windState.ang - _windState.lastBlendAng) > 0.0025)) {
    _windState.lastBlendAng = _windState.ang;
    WF.blend(_windState.ang);
  }

  const advSpd = 2.6 + 5.6 * Math.min(wEff, 2.2);
  U.uWindMeta.value.set(advSpd, _windState.gust, wEff, 0);
  if (dt > 0) {
    const adv = U.uWindAdv.value;
    adv.x += wx * advSpd * dt;
    adv.y += wy * advSpd * dt;
    adv.z += wx * advSpd * 1.35 * dt;
    adv.w += wy * advSpd * 1.35 * dt;
    const ph = U.uWindPh.value, wC = Math.min(wEff, 1.9), P2 = 6283.1853;
    ph.x = (ph.x + dt * (0.72 + 0.62 * Math.min(wEff, 1.8))) % P2;
    ph.y = (ph.y + dt * (1.22 + 1.05 * wC)) % P2;
    ph.z = (ph.z + dt * (2.10 + 2.25 * wC)) % P2;
    ph.w = (ph.w + dt * (2.55 + 3.05 * wC)) % P2;
  }
}

  Object.assign(ctx, {
    CELESTIAL, ENV, RAIN_CELLS, SKY_UNI, STORM, _cTmp, _cVolMul, fillL, getWibHour, hemi, placeRim, rainAtJS, rimL, setWxMode, skyDome, stepWindClock, sun, triggerStrike, triggerStrikeAt, updateSky
  });
}
