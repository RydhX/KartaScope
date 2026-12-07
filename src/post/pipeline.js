import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { bakeCloudNoise3D } from '../engine/noise3d.js';

export function initPostPipeline(ctx) {
  const {
    ATLAS_N, CDBG, CELESTIAL, CELL, CFG, CLOUDS, CLOUD_OVL_U, GLSL_COMMON, GPU, GREEN, JET_SPEC, LAMPS, MOBILE, MODB, PEDS, REV_Z, SX0, SX1, SZ0, SZ1, TMAT, TRAINS, TREES, U, VEH, aoCam, boltMesh, cloudMesh, cloudU, cloudVeilMesh, cloudVeilU, contrailMesh, flashBeam, grassU, hj, inView, leafAtlas, patch, rain, renderer, scene, trainAt
  } = ctx;
const RT_TYPE = GPU.colorBufferHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
const _skipHeavyPost = Boolean(CFG.fastMobile || CFG.isConstrainedDevice);
const _initRTW = CFG.directRender ? 4 : Math.max(1, innerWidth);
const _initRTH = CFG.directRender ? 4 : Math.max(1, innerHeight);
const sceneRT = new THREE.WebGLRenderTarget(_initRTW, _initRTH, {
  type: RT_TYPE,
  samples: CFG.msaa,
  /* Three.js r180 getInternalDepthFormat memakai DEPTH_COMPONENT32F untuk renderbuffer MSAA & DepthTexture -> presisi Reverse-Z 32-bit penuh! */
  depthTexture: new THREE.DepthTexture(_initRTW, _initRTH, THREE.FloatType)
});
sceneRT.depthTexture.minFilter = THREE.NearestFilter;
sceneRT.depthTexture.magFilter = THREE.NearestFilter;
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(_initRTW, _initRTH, {
  type: RT_TYPE, samples: 0, depthBuffer: false,
}));
composer.setPixelRatio(CFG.dpr); composer.setSize(_initRTW, _initRTH);
/* Zero-copy sceneRT handoff guard: ensures sceneRT is NEVER swapped into writeBuffer by downstream passes (zero WebGL2 depth feedback loops!) */
const _origSwapBuffers = composer.swapBuffers.bind(composer);
composer.swapBuffers = function () {
  if (this.readBuffer === sceneRT) {
    const nextRead = this.writeBuffer;
    this.readBuffer = nextRead;
    this.writeBuffer = (nextRead === this.renderTarget1) ? this.renderTarget2 : this.renderTarget1;
    return;
  }
  _origSwapBuffers();
};
/* [WAVE 2 #1] DYNAMIC 128x128 RGBA8 WORLD WEATHER LUT (R=cloudShade on y=uClY, G=wetAt, B=rainAt*0.5, A=1)
   Replaces 12-cloud + 16-rain-cell per-fragment/per-vertex loops with ONE bilinear textureLod fetch across the entire city! */
class WeatherLUTPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(128, 128, {
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        uMapXf: U.uMapXf,
        uCl: U.uCl, uClPtr: U.uClPtr, uClPtrRad: U.uClPtrRad,
        uRainCell: U.uRainCell, uRainOn: U.uRainOn, uWet: U.uWet, uOvercast: U.uOvercast, uWind: U.uWind,
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform vec4 uMapXf;
        uniform vec4 uCl[12]; uniform vec4 uClPtr; uniform float uClPtrRad;
        uniform vec4 uRainCell[8]; uniform float uRainOn, uWet, uOvercast; uniform vec3 uWind;
        varying vec2 vUv;
        float _rainA(vec2 xz){
          if (uRainOn < 0.005) return 0.0;
          float r = 0.0;
          for (int i = 0; i < 8; i++) {
            vec4 c = uRainCell[i];
            if (c.w <= 0.005) continue;
            float d = length(xz - c.xy) / max(c.z, 1.0);
            r = max(r, c.w * (1.0 - smoothstep(0.28, 1.12, d)));
          }
          return r;
        }
        float _anvilA(vec2 xz){
          if (uRainOn < 0.005) return 0.0;
          float o = 0.0;
          for (int i = 0; i < 8; i++) {
            vec4 c = uRainCell[i];
            if (c.w <= 0.005) continue;
            float d = length(xz - c.xy) / max(c.z * 1.68, 1.0);
            o = max(o, clamp(c.w, 0.0, 1.15) * (1.0 - smoothstep(0.22, 1.05, d)));
          }
          return clamp(o, 0.0, 1.0);
        }
        void main(){
          vec2 xz = uMapXf.xy + vUv * uMapXf.zw;
          float cs = 0.0;
          for (int i = 0; i < 12; i++) {
            vec4 c = uCl[i];
            if (c.w <= 0.001) continue;
            float d = length(xz - c.xy) / max(c.z, 1.0);
            cs = max(cs, c.w * (1.0 - smoothstep(0.16, 1.04, d)));
          }
          if (uClPtr.w > 0.02 && cs > 0.001) {
            float pr = max(uClPtrRad, 14.0);
            float hole = smoothstep(pr * 0.30, pr * 1.15, length(xz - uClPtr.xz));
            cs *= mix(1.0, hole, uClPtr.w * 0.85);
          }
          float rNow = _rainA(xz);
          float anvil = _anvilA(xz);
          /* ovLoc strictly tracks storm/rain canopy + global overcast (zero impact on dry fair-weather cumulus in Cerah!) */
          float ovLoc = clamp(max(anvil * 0.98, uOvercast * 0.92), 0.0, 1.0);
          float wet = 0.0;
          if (uRainOn >= 0.005 || uWet >= 0.005 || uOvercast >= 0.50) {
            vec2 wDir = normalize(uWind.xy + vec2(1e-4, 0.0));
            float rWake = _rainA(xz + wDir * 88.0) * 0.72;
            float ovDamp = smoothstep(0.52, 0.90, uOvercast) * 0.34;
            wet = clamp(max(max(max(rNow * 1.25, rWake), uWet * 0.12), ovDamp), 0.0, 1.0);
          }
          gl_FragColor = vec4(clamp(cs, 0.0, 1.0), wet, clamp(rNow * 0.5, 0.0, 1.0), ovLoc);
        }`
    });
    this.q = new FullScreenQuad(this.mat);
    this._lastT = -1e9;
  }
  setSize() {}
  render(renderer) {
    const now = performance.now();
    const minInterval = U.uClPtr.value.w >= 0.02 ? 50 : 125;
    if (U.uWeatherLUT.value && now - this._lastT < minInterval) return;
    this._lastT = now;
    const oldAC = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.rt);
    this.q.render(renderer);
    renderer.autoClear = oldAC;
    U.uWeatherLUT.value = this.rt.texture;
    U.uWeatherLUTOn.value = 1;
  }
}
const weatherLutPass = new WeatherLUTPass();
composer.addPass(weatherLutPass);
class SceneRenderPass extends Pass {
  constructor(sc, cm, rt) {
    super(); this.scene = sc; this.camera = cm; this.rt = rt; this.needsSwap = true;
    this.blitMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tCol: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tCol; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tCol, vUv); }'
    });
    this.blitQ = new FullScreenQuad(this.blitMat);
  }
  setSize(w, h) {
    if (CFG.directRender && !(ctx.CEL?.cur > 0.002)) {
      this.rt.setSize(4, 4);
      return;
    }
    this.rt.setSize(w, h);
  }
  render(renderer, writeBuffer) {
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.rt);
    renderer.clear(true, true, false);
    renderer.render(this.scene, this.camera);
    this.lastCalls = renderer.info.render.calls;
    this.lastTris = renderer.info.render.triangles;
    renderer.autoClear = oldAutoClear;
    /* Zero-copy bypass when CFG.msaa === 0 & GTAO is fused into sscsPass (output=Off) & a swapping post-pass runs before CloudOverlayPass */
    const gtaoWritesBuf = Boolean(gtao?.enabled && gtao.output !== GTAOPass.OUTPUT.Off);
    const hasSwapBeforeCloud = Boolean(sscsPass?.enabled || (volPass?.enabled && U.uVolOn.value >= 0.5) || taa?.enabled || SANE?.enabled || cloudOvlPass?.enabled || GRADE?.enabled);
    if (CFG.msaa === 0 && !this.renderToScreen && !gtaoWritesBuf && hasSwapBeforeCloud) {
      this.needsSwap = false;
      composer.readBuffer = this.rt;
      composer.writeBuffer = composer.renderTarget1;
      return;
    }
    this.needsSwap = true;
    this.blitMat.uniforms.tCol.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.blitQ.render(renderer);
  }
}
const renderPass = new SceneRenderPass(scene, ctx.state.cam, sceneRT); composer.addPass(renderPass);
/* [PERF & CROSS-BROWSER] Ketika CFG.msaa === 0 (default dengan TAA), baca langsung sceneRT.depthTexture:
   hemat 18.7 MB VRAM, 1 full-res pass/frame, dan bebas bug EXT_color_buffer_float di Android/WebGL2! */
class DepthCopyPass extends Pass {
  constructor() {
    super(); this.needsSwap = false;
    const dType = GPU.colorBufferFloat ? THREE.FloatType : (GPU.colorBufferHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType);
    const dFmt = GPU.colorBufferFloat ? THREE.RedFormat : THREE.RGBAFormat;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: dType, format: dFmt, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.q = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tD: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tD; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tD, vUv).r, 0.0, 0.0, 1.0); }' }));
  }
  setSize(w, h) {
    if (CFG.directRender && !(ctx.CEL?.cur > 0.002)) {
      this.rt.setSize(4, 4);
      return;
    }
    this.rt.setSize(w, h);
  }
  render(renderer) { this.q.material.uniforms.tD.value = sceneRT.depthTexture; renderer.setRenderTarget(this.rt); this.q.render(renderer); }
}
const depthCopy = CFG.msaa > 0
  ? (() => { const dc = new DepthCopyPass(); composer.addPass(dc); return dc; })()
  : { rt: { texture: sceneRT.depthTexture }, enabled: false, setSize() {} };
const sceneDepthTex = depthCopy.rt.texture;
let gtao = null, gtaoMatO = null, gtaoMatP = null;
if (!_skipHeavyPost && !GPU.isSoftware) {
  gtao = new GTAOPass(scene, aoCam, CFG.ao ? innerWidth : 4, CFG.ao ? innerHeight : 4);
  gtao.updateGtaoMaterial({ radius: 4.8, distanceExponent: 1.4, thickness: 4.4, scale: 1.35, samples: Math.max(4, CFG.gtaoSamples || 4), distanceFallOff: 1 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2.8, normalPhi: 4.0, radius: 5, rings: 2, samples: CFG.gtaoPdSamples || (GPU.tier >= 3 ? 6 : 4) });
  gtao.blendIntensity = 0.42; gtao.enabled = Boolean(CFG.ao); gtao.output = GTAOPass.OUTPUT.Off; gtao.needsSwap = false; composer.addPass(gtao); gtao.setGBuffer(sceneDepthTex);
}
/* FUSED PRE-TAA GTAO BILATERAL MULTIPLY + 3D VIEW-SPACE CONTACT SHADOWS + ARCHITECTURAL CAVITY
   (Eliminates 3 full-res HDR passes when GTAO is on & removes hard-cutoff focusK light-band flash on pointer move!) */
const sscsPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, tGtao: { value: null },
    uRes: { value: new THREE.Vector2(innerWidth * CFG.dpr, innerHeight * CFG.dpr) },
    uGtaoHalfRes: { value: new THREE.Vector2(Math.max(1, Math.round(innerWidth * CFG.dpr * 0.5)), Math.max(1, Math.round(innerHeight * CFG.dpr * 0.5))) },
    uGtaoInt: { value: 0 }, uSscsOn: { value: 1 },
    uSunView: { value: new THREE.Vector3(0.4, 0.7, 0.5) },
    uProj: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uWeatherLUT: U.uWeatherLUT, uWeatherLUTOn: U.uWeatherLUTOn, uMapXf: U.uMapXf, uOvercast: U.uOvercast,
    uNight: U.uNight, uMoonK: U.uMoonK, uWet: U.uWet, uCel: U.uCel, uFrameJ: U.uFrameJ, uRevZ: U.uRevZ,
    uZoomG: U.uZoom, uAmt: { value: 1 }, uFocus: { value: 0.5 }, uBand: { value: CFG.tilt.band }
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth, tGtao, uWeatherLUT;
    uniform vec2 uRes, uGtaoHalfRes;
    uniform vec3 uSunView;
    uniform vec4 uMapXf;
    uniform mat4 uProj, uInvProj, uCamWorld;
    uniform float uNight, uMoonK, uWet, uOvercast, uWeatherLUTOn, uCel, uFrameJ, uRevZ, uZoomG, uAmt, uFocus, uBand, uGtaoInt, uSscsOn;
    varying vec2 vUv;
    vec3 viewPos(vec2 uv, float z){
      float nz = mix(z * 2.0 - 1.0, z, uRevZ);
      vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, nz, 1.0);
      return p.xyz / p.w;
    }
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      float z0 = texture2D(tDepth, vUv).r;
      if (uRevZ > 0.5 ? (z0 <= 0.00002) : (z0 > 0.9998)) { gl_FragColor = base; return; }
      float rW = 1.0 - uCel;
      bool doGtao = (uGtaoInt > 0.002 && rW > 0.01);
      float sunActive = 1.0 - smoothstep(0.08, 0.46, uMoonK);
      float dayK = uSscsOn > 0.5 ? (1.0 - smoothstep(0.45, 0.85, uNight)) * sunActive * (1.0 - max(uWet * 0.65, uOvercast * 0.82)) : 0.0;
      float cavZ = smoothstep(1.15, 2.05, uZoomG);
      /* Cavity is strictly zoom-gated (NOT pointer-uFocus gated) -> zero horizontal brightness sweep chasing the cursor! */
      bool doCav = (uSscsOn > 0.5 && rW > 0.01 && cavZ > 0.005 && uAmt > 0.01);
      if (!doGtao && !doCav && dayK < 0.02) { gl_FragColor = base; return; }
      vec3 P0 = viewPos(vUv, z0);
      vec3 col = base.rgb;
      if (doGtao) {
        /* 4-tap depth-aware bilateral upsample of half-res R8 GTAO reusing P0 & uInvProj (zero extra passes!) */
        vec2 hr = max(uGtaoHalfRes, vec2(1.0));
        vec2 htx = 1.0 / hr;
        vec3 pX = viewPos(vUv + vec2(htx.x, 0.0), z0);
        float tol = max(1.2, abs(pX.x - P0.x) * 3.0);
        vec2 fpos = vUv * hr - 0.5;
        vec2 bUv = (floor(fpos) + 0.5) * htx;
        vec2 f = clamp(fract(fpos), 0.0, 1.0);
        vec2 u00 = clamp(bUv, vec2(0.001), vec2(0.999));
        vec2 u10 = clamp(bUv + vec2(htx.x, 0.0), vec2(0.001), vec2(0.999));
        vec2 u01 = clamp(bUv + vec2(0.0, htx.y), vec2(0.001), vec2(0.999));
        vec2 u11 = clamp(bUv + htx, vec2(0.001), vec2(0.999));
        float w00 = (1.0 - f.x) * (1.0 - f.y) * exp(-abs(viewPos(u00, texture2D(tDepth, u00).r).z - P0.z) / tol);
        float w10 = f.x * (1.0 - f.y) * exp(-abs(viewPos(u10, texture2D(tDepth, u10).r).z - P0.z) / tol);
        float w01 = (1.0 - f.x) * f.y * exp(-abs(viewPos(u01, texture2D(tDepth, u01).r).z - P0.z) / tol);
        float w11 = f.x * f.y * exp(-abs(viewPos(u11, texture2D(tDepth, u11).r).z - P0.z) / tol);
        float ws = w00 + w10 + w01 + w11;
        float ao = ws > 1e-4
          ? (texture2D(tGtao, u00).r * w00 + texture2D(tGtao, u10).r * w10 + texture2D(tGtao, u01).r * w01 + texture2D(tGtao, u11).r * w11) / ws
          : texture2D(tGtao, vUv).r;
        col *= mix(1.0, clamp(ao, 0.0, 1.0), uGtaoInt);
      }
      if (!doCav && dayK < 0.02) { gl_FragColor = vec4(col, base.a); return; }
      if (dayK >= 0.02 && uWeatherLUTOn > 0.5) {
        vec3 W0s = (uCamWorld * vec4(P0, 1.0)).xyz;
        vec2 wuv = (W0s.xz - uMapXf.xy) / uMapXf.zw;
        if (wuv.x >= 0.0 && wuv.x <= 1.0 && wuv.y >= 0.0 && wuv.y <= 1.0) {
          vec4 wlS = textureLod(uWeatherLUT, wuv, 0.0);
          dayK *= (1.0 - clamp(max(wlS.a * 0.94, wlS.b * 1.8), 0.0, 0.96));
        }
      }
      vec2 tx = 1.0 / max(uRes, vec2(1.0));
      vec2 uvR = clamp(vUv + vec2(tx.x, 0.0), vec2(0.001), vec2(0.999));
      vec2 uvL = clamp(vUv - vec2(tx.x, 0.0), vec2(0.001), vec2(0.999));
      vec2 uvU = clamp(vUv + vec2(0.0, tx.y), vec2(0.001), vec2(0.999));
      vec2 uvD = clamp(vUv - vec2(0.0, tx.y), vec2(0.001), vec2(0.999));
      float zR = texture2D(tDepth, uvR).r;
      float zL = texture2D(tDepth, uvL).r;
      float zU = texture2D(tDepth, uvU).r;
      float zD = texture2D(tDepth, uvD).r;
      vec3 Pr = viewPos(uvR, zR), Pl = viewPos(uvL, zL), Pu = viewPos(uvU, zU), Pd = viewPos(uvD, zD);
      vec3 dPx = abs(zR - z0) < abs(z0 - zL) ? (Pr - P0) : (P0 - Pl);
      vec3 dPy = abs(zU - z0) < abs(z0 - zD) ? (Pu - P0) : (P0 - Pd);
      vec3 cN = cross(dPx, dPy);
      if (dot(cN, cN) < 1e-10) { gl_FragColor = vec4(col, base.a); return; }
      vec3 N = normalize(cN);
      if (N.z < 0.0) N = -N;
      float pxM = max(length(dPx), length(dPy));
      if (doCav) {
        /* Pre-TAA Architectural Cavity reusing P0/Pr/Pl/Pu/Pd/N (zero extra depth taps, temporally stabilized by TAA!) */
        float pxMC = max(pxM, 1e-3);
        float lapN = (dot(N, Pr - P0) + dot(N, Pl - P0) + dot(N, Pu - P0) + dot(N, Pd - P0)) / pxMC;
        float maxDz = max(max(abs(Pr.z - P0.z), abs(Pl.z - P0.z)), max(abs(Pu.z - P0.z), abs(Pd.z - P0.z)));
        float minDz = min(min(abs(Pr.z - P0.z), abs(Pl.z - P0.z)), min(abs(Pu.z - P0.z), abs(Pd.z - P0.z)));
        float silK = 1.0 - smoothstep(mix(1.7, 2.5, cavZ), mix(4.2, 6.0, cavZ), maxDz / max(minDz + pxMC * 0.35, 1e-3));
        float cvx = clamp(-lapN * 0.9, 0.0, 1.0) * silK, ccv = clamp(lapN * 0.9, 0.0, 1.0) * silK;
        float dayG = (1.0 - smoothstep(0.35, 0.85, uNight)) * sunActive;
        float sunF = mix(0.35, 1.0, clamp(dot(N, uSunView), 0.0, 1.0)) * dayG + 0.30 * (1.0 - dayG);
        float cavPx = smoothstep(0.72, 0.24, pxM);
        col *= 1.0 + (0.16 * cvx * sunF - 0.12 * ccv) * cavZ * cavPx * rW * uAmt;
      }
      /* Early-out 4-step contact shadow march when zoomed out (pxM >= 0.78) or already shadowed -> nol double-darkening overlap bayangan! */
      if (dayK >= 0.02 && pxM < 0.78) {
        float facing = smoothstep(0.16, 0.44, dot(N, uSunView));
        float nearK = smoothstep(0.78, 0.22, pxM);
        float litProxy = smoothstep(0.06, 0.28, dot(col, vec3(0.2126, 0.7152, 0.0722)));
        if (facing > 0.01 && nearK > 0.01 && litProxy > 0.02) {
          float stepM = clamp(pxM * 1.45, 0.16, 1.65);
          float minBias = max(0.20, pxM * 1.10);
          float thick = max(3.6, stepM * 4.8);
          vec3 Pstart = P0 + N * (minBias * 0.85);
          /* Static screen-space Interleaved Gradient Noise -> nol buzz/kedip saat kamera diam! */
          float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float occ = 0.0;
          for (int i = 1; i <= 4; i++) {
            float fi = float(i) - 0.5 + j;
            vec3 Pray = Pstart + uSunView * (stepM * 1.42 * fi);
            vec4 clip = uProj * vec4(Pray, 1.0);
            vec2 su = (clip.xy / clip.w) * 0.5 + 0.5;
            if (su.x < 0.002 || su.x > 0.998 || su.y < 0.002 || su.y > 0.998) break;
            float zS = texture2D(tDepth, su).r;
            if (uRevZ > 0.5 ? (zS <= 0.00002) : (zS > 0.9998)) continue;
            vec3 Ps = viewPos(su, zS);
            float diff = Ps.z - Pray.z;
            float hit = smoothstep(minBias, minBias * 2.6, diff) * smoothstep(thick, thick * 0.28, diff);
            occ = max(occ, hit * (1.0 - fi / 5.0));
          }
          vec3 shTint = mix(vec3(0.76, 0.82, 0.90), vec3(0.56, 0.52, 0.70), uCel);
          float str = mix(0.22, 0.28, uCel) * dayK * facing * nearK * litProxy;
          col *= mix(vec3(1.0), shTint, occ * str);
        }
      }
      gl_FragColor = vec4(col, base.a);
    }
  `
});
sscsPass.material.depthTest = sscsPass.material.depthWrite = false;
sscsPass.uniforms.tDepth.value = sceneDepthTex;
Object.assign(sscsPass.uniforms, { uNight: U.uNight, uMoonK: U.uMoonK, uWet: U.uWet, uOvercast: U.uOvercast, uWeatherLUT: U.uWeatherLUT, uWeatherLUTOn: U.uWeatherLUTOn, uMapXf: U.uMapXf, uCel: U.uCel, uFrameJ: U.uFrameJ, uRevZ: U.uRevZ, uZoomG: U.uZoom });
sscsPass.enabled = Boolean((CFG.sscs || CFG.ao) && !CFG.fastMobile);
if (!CFG.fastMobile) composer.addPass(sscsPass);
/* WHOLE-CITY HEIGHTFIELD CREPUSCULAR SHAFTS (Realism Engine 3.0 — Nol Kotak Frustum, Nol Clip Abu-abu, 0.00 ms di Siang Hari!):
   - Raymarch 12-tap IGN eksponensial melawan uHeightTex (seluruh slab 2.37x3.97 km: menara, kampung, Monas, viaduk, & tajuk pohon!)
   - Beer-Lambert single scattering sejati + normalized Mie phase + luminance-preserving soft tone compression (hue emas murni, nol abu-abu!).
   - Sky pixels di Ortho memotong bidang y=0 (TIDAK lagi raymarch di -2.530 m bawah tanah!). */
/* kedalaman LINEAR (meter dari kamera) untuk penolakan tepi god rays: x=near, y=far, z=ortho(1)/persp(0); toleransi x=meter, y=relatif */
const VOL_NF = { value: new THREE.Vector3(1, 8000, 1) }, VOL_TOL = { value: new THREE.Vector2(2, 0) }, VOL_ZREF = 1.0; /* [Z1] zoom referensi tampilan god rays */
const VOL_LINZ = `uniform vec3 uNF; uniform vec2 uTol; uniform float uRevZ;
        float linZ(float z){ float zs = mix(z, 1.0 - z, uRevZ); return uNF.z > 0.5 ? uNF.x + zs * (uNF.y - uNF.x) : uNF.x * uNF.y / max(uNF.y - zs * (uNF.y - uNF.x), 1e-3); }
        float depthTol(float zc){ return max(uTol.x, zc * uTol.y); }`;
/* [Z2] fungsi peta bayangan kota untuk shader post-process (god rays & kipas) */
const CITY_GLSL = `uniform sampler2D uCityShTex; uniform mat4 uCityShMat; uniform float uCityOn, uCityBias, uCityTexel, uCityTexW, uRevZ;
        float cityUnpack(vec4 v){ return dot(v, vec4(0.99609375, 0.003890991, 1.5199184e-5, 5.9604645e-8)); }
        float shCmpV(float zr, float d){ return uRevZ > 0.5 ? step(d, zr) : step(zr, d); }
        bool isSkyV(float z){ return uRevZ > 0.5 ? (z <= 0.00004) : (z > 0.9992); }
        float cityVis(vec3 wp){
          if (uCityOn < 0.5) return -1.0;
          vec4 sc = uCityShMat * vec4(wp, 1.0);
          if (sc.x < 0.002 || sc.x > 0.998 || sc.y < 0.002 || sc.y > 0.998 || (uRevZ > 0.5 ? (sc.z < 0.001) : (sc.z > 0.999))) return -1.0;
          sc.z = uRevZ > 0.5 ? min(sc.z, 0.9995) : max(sc.z, 0.0005);
          float o = uCityTexel * 0.75, zr = uRevZ > 0.5 ? (sc.z + uCityBias) : (sc.z - uCityBias);
          return 0.5 * (shCmpV(zr, cityUnpack(textureLod(uCityShTex, sc.xy + vec2(-o, -o), 0.0)))
                      + shCmpV(zr, cityUnpack(textureLod(uCityShTex, sc.xy + vec2(o, o), 0.0))));
        }
        uniform sampler2D uDynShTex; uniform mat4 uDynShMat; uniform float uDynOn, uDynTexel, uDynTexW, uDynBias;
        float dynVisV(vec3 wp, vec3 sd){
          if (uDynOn < 0.5) return 1.0;
          vec4 sc = uDynShMat * vec4(wp + sd * uDynTexW * 1.5, 1.0);
          if (sc.x < 0.001 || sc.x > 0.999 || sc.y < 0.001 || sc.y > 0.999 || (uRevZ > 0.5 ? (sc.z < 0.001) : (sc.z > 0.999))) return 1.0;
          sc.z = uRevZ > 0.5 ? min(sc.z, 0.9995) : max(sc.z, 0.0005);
          float zr = uRevZ > 0.5 ? (sc.z + uDynBias) : (sc.z - uDynBias);
          return shCmpV(zr, cityUnpack(textureLod(uDynShTex, sc.xy, 0.0)));
        }`;
class VolumetricPass extends Pass {
  constructor() {
    super(); this.needsSwap = true;
    /* Lean RT layout: rt (reused for blur output -> rt2 deleted!), rtF (RGBA8 static-IGN fan -> hF0/hF1 deleted!), rtM (RGBA8), hV[0..1] (HalfFloat) */
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: RT_TYPE, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.rtF = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); /* [A] kipas berkas berporos benda langit */
    this._idleFrames = 0;
    this._allocW = 4; this._allocH = 4;
    this._targetW = 4; this._targetH = 4;
    this.rayMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        tDepth: { value: depthCopy.rt.texture },
        uHeightTex: U.uHeightTex, uMapXf: U.uMapXf,
        uVolCol: U.uVolCol, uVolDir: U.uVolDir, uSunDir: U.uSunDir, uNight: U.uNight, uVolOn: U.uVolOn, uCel: U.uCel, uRevZ: U.uRevZ,
        uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() }, uIsOrtho: { value: 1 },
        /* GOLDEN HOUR GOD RAYS: jumlah sampel adaptif, kabut pagi / haze sore (kepadatan, drift angin) */
        uVolN: { value: 20 }, uMist: { value: 0 }, uMistOff: { value: new THREE.Vector2() }, uFrameJ: U.uFrameJ, uLowSunK: { value: 0 },
        /* PRESISI: shadow map asli (cascade dekat) -> berkas sejajar 1:1 dengan bayangan gedung, pohon, & semua objek pembuat bayangan */
        uShadowTex: U.uShadowTex, uShadowMat: U.uShadowMat, uShadowBias: U.uShadowBias || (U.uShadowBias = { value: -0.0004 }),
        /* bayangan awan di udara (crepuscular rays) + panjang raymarch mengikuti zoom */
        uSmogTex: U.uSmogTex, uSmogP: U.uSmogP, uSmog: U.uSmog, /* [SMOG v2] lapisan smog ikut di-raymarch (tier >= 2) */
        uCl: U.uCl, uClY: U.uClY, uClSun: U.uClSun, uClPtr: U.uClPtr, uClPtrRad: U.uClPtrRad, uRayLen: { value: 520 }, uVEye: { value: new THREE.Vector3(0, 2000, 0) }, uStir: { value: new THREE.Vector3() }, uHRange: { value: 560 }, uClHaze: { value: 0 }, uCityShTex: U.uCityShTex, uCityShMat: U.uCityShMat, uCityOn: U.uCityOn, uCityBias: U.uCityBias, uCityTexel: U.uCityTexel, uCityTexW: U.uCityTexW, uDynShTex: U.uDynShTex, uDynShMat: U.uDynShMat, uDynOn: U.uDynOn, uDynTexel: U.uDynTexel, uDynTexW: U.uDynTexW, uDynBias: U.uDynBias, uShadowTexel: U.uShadowTexel, uSurfTex: U.uSurfTex, uGreenTex: U.uGreenTex, uLampTex: U.uLampTex, uWet: U.uWet, uTime: U.uTime, uSemK: { value: 0 },
        uWeatherLUT: U.uWeatherLUT, uWeatherLUTOn: U.uWeatherLUTOn, uOvercast: U.uOvercast, uRainVol: { value: 0 }, uStormK: cloudU.uStormK, uFlash: U.uFlash, uFlashPos: U.uFlashPos, uFlashCol: cloudU.uFlashCol
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDepth, uHeightTex, uWeatherLUT;
        uniform vec4 uMapXf;
        uniform mat4 uInvProj, uCamWorld;
        uniform vec3 uVolCol, uVolDir, uSunDir, uCamPos, uFlashPos, uFlashCol;
        uniform float uNight, uVolOn, uCel, uIsOrtho, uVolN, uMist, uFrameJ, uLowSunK, uWeatherLUTOn, uOvercast, uRainVol, uStormK, uFlash;
        uniform vec2 uMistOff;
        uniform sampler2D uShadowTex; uniform mat4 uShadowMat; uniform float uShadowBias;
        uniform sampler2D uSmogTex; uniform vec4 uSmogP; uniform float uSmog;
        uniform vec4 uCl[12]; uniform float uClY, uRayLen, uClPtrRad; uniform vec3 uClSun; uniform vec4 uClPtr; uniform vec3 uVEye, uStir; uniform float uHRange, uClHaze; uniform float uShadowTexel, uTime, uSemK, uWet; uniform sampler2D uSurfTex, uGreenTex, uLampTex;
        ${CITY_GLSL}
        varying vec2 vUv;
        float shUnpack(vec4 v){ return dot(v, vec4(0.99609375, 0.003890991, 1.5199184e-5, 5.9604645e-8)); }
        /* visibilitas Matahari dari SHADOW MAP asli: dynamic uShadowBias + 0.08 border match Cascade 0 (tanpa dynVisV 80-fetch waste!) */
        float shadowVis(vec3 sp, out float inside){
          vec4 sc = uShadowMat * vec4(sp, 1.0); sc.xyz /= max(sc.w, 1e-4);
          vec2 e = min(sc.xy, 1.0 - sc.xy);
          inside = clamp(min(e.x, e.y) * 12.5, 0.0, 1.0) * (uRevZ > 0.5 ? step(0.001, sc.z) : step(sc.z, 0.999));
          if (inside <= 0.0) return 1.0;
          sc.z = uRevZ > 0.5 ? min(sc.z, 0.9995) : max(sc.z, 0.0005);
          float bAbs = max(abs(uShadowBias) * 0.85, 0.00012);
          float o = uShadowTexel * 0.75, zr = uRevZ > 0.5 ? (sc.z + bAbs) : (sc.z - bAbs);
          return 0.25 * (shCmpV(zr, shUnpack(textureLod(uShadowTex, sc.xy + vec2(-o, -o), 0.0))) + shCmpV(zr, shUnpack(textureLod(uShadowTex, sc.xy + vec2(o, -o), 0.0)))
                       + shCmpV(zr, shUnpack(textureLod(uShadowTex, sc.xy + vec2(-o, o), 0.0))) + shCmpV(zr, shUnpack(textureLod(uShadowTex, sc.xy + vec2(o, o), 0.0))));
        }
        /* bayangan awan di udara: proyeksi titik ke bidang awan searah Matahari + celah kursor Part/Carve (godrays menembus celah yang dibelah!) */
        float cloudS(vec3 sp){
          float s = 0.0; vec2 q = sp.xz + uClSun.xz * ((uClY - sp.y) / max(uClSun.y, 0.22));
          for (int i = 0; i < 12; i++) { vec4 c = uCl[i]; if (c.w <= 0.001) continue; float d = length(q - c.xy) / max(c.z, 1.0); s = max(s, c.w * (1.0 - smoothstep(0.18, 1.02, d))); }
          if (uClPtr.w > 0.02 && s > 0.001) {
            float pr = max(uClPtrRad, 14.0);
            s *= mix(1.0, smoothstep(pr * 0.30, pr * 1.15, length(q - uClPtr.xz)), uClPtr.w * 0.88);
          }
          return s;
        }
        float cloudVis(vec3 sp){
          return 1.0 - clamp(cloudS(sp) * 0.54, 0.0, 0.44);
        }
        float volIGN(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        float vh2(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vnz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(vh2(i), vh2(i + vec2(1.0, 0.0)), f.x), mix(vh2(i + vec2(0.0, 1.0)), vh2(i + vec2(1.0, 1.0)), f.x), f.y); }
        vec3 worldFromDepth(vec2 uv, float z){
          float nz = mix(z * 2.0 - 1.0, z, uRevZ);
          vec4 ndc = vec4(uv * 2.0 - 1.0, nz, 1.0);
          vec4 vp = uInvProj * ndc; vp /= vp.w;
          return (uCamWorld * vp).xyz;
        }
        /* 6-tap heightfield sun visibility (dulu 3 tap ±80/230/470 m -> gedung ramping & celah sempit sering terlewat, berkas jarang muncul) */
        float volSunVis(vec3 sp, vec3 sDir){
          float sy = max(sDir.y, 0.09);
          vec2 hDir = sDir.xz / sy;
          float hLen = length(hDir);
          if (hLen < 1e-4) return 1.0;
          vec2 stepDir = hDir / hLen;
          /* [FIX ZOOM-OUT] jangkauan cari penghalang mengikuti luas pandang (dulu tetap 560 m): bayangan menara saat Matahari rendah 1-2 km
             dulu tidak terdeteksi di luar shadow map -> semua dianggap terang -> berkas HILANG saat zoom out */
          float maxD = min(320.0 / sy, uHRange);
          float occ = 0.0;
          for (int k = 0; k < 8; k++) {
            float f = k == 0 ? 0.03 : (k == 1 ? 0.07 : (k == 2 ? 0.13 : (k == 3 ? 0.21 : (k == 4 ? 0.32 : (k == 5 ? 0.47 : (k == 6 ? 0.66 : 0.90))))));
            float d = maxD * f;
            vec2 p = sp.xz + stepDir * d;
            vec2 uv = (p - uMapXf.xy) / uMapXf.zw;
            if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) break;
            vec4 hs = textureLod(uHeightTex, uv, 0.0);
            float topH = max(k >= 5 ? hs.a : hs.r, hs.g * 0.92);
            float diff = topH - (sp.y + d * sy);
            if (diff > 0.0) {
              float pen = max(4.0, d * 0.055);
              occ = max(occ, smoothstep(0.0, pen, diff));
              if (occ > 0.96) break;
            }
          }
          return 1.0 - occ;
        }
        /* [Z2] di luar cascade presisi: peta bayangan kota (geometri asli) -> fallback heightfield hanya di luar peta kota */
        float farVis(vec3 sp, vec3 sDir){ float c = cityVis(sp + sDir * uCityTexW * 1.2); return c >= 0.0 ? c : volSunVis(sp, sDir); }
        void main(){
          if (uVolOn < 0.5) { gl_FragColor = vec4(0.0); return; }
          float z0 = texture2D(tDepth, vUv).r;
          vec3 W0;
          vec3 toCam;
          if (isSkyV(z0)) {
            /* [STRICT DIORAMA CLIP] Di mode Ortho diorama, piksel void/latar di luar siluet slab TIDAK BOLEH di-raymarch ->
               100% hilangkan bocor bayangan/jalan/smog hantu di luar tepi maket saat zoom out, plus hemat 30-50% GPU volumetrik di overview! */
            if (uIsOrtho > 0.5) { gl_FragColor = vec4(0.0); return; }
            /* Perspektif menatap langit/cakrawala: tetap raymarch udara di atas kota */
            vec3 pNear = worldFromDepth(vUv, mix(0.0, 1.0, uRevZ));
            vec3 pFar  = worldFromDepth(vUv, 0.5);
            vec3 rDir  = normalize(pFar - pNear);
            if (rDir.y >= -0.01) {
              float tS = rDir.y > 0.001 ? clamp((260.0 - pNear.y) / rDir.y, 0.0, 900.0) : 900.0;
              W0 = pNear + rDir * tS;
            } else {
              float tG = -pNear.y / rDir.y;
              W0 = pNear + rDir * tG;
            }
            toCam = -rDir;
          } else {
            W0 = worldFromDepth(vUv, z0);
            /* Exact orthographic view ray (-uVolDir = uCamBack) guarantees 1:1 alignment between building roofs, street canyons, & shafts from center to screen edge! */
            toCam = uIsOrtho > 0.5 ? normalize(-uVolDir) : normalize(uCamPos - W0);
          }
          if (W0.y < -4.0) W0.y = 0.0;
          /* Cek apakah titik awal atau segmen udara di atas slab Jakarta */
          vec2 uvStart = (W0.xz - uMapXf.xy) / uMapXf.zw;
          if (uvStart.x < -0.25 || uvStart.x > 1.25 || uvStart.y < -0.25 || uvStart.y > 1.25) { gl_FragColor = vec4(0.0); return; }
          /* Stratified 3-band urban-canopy raymarch: dense 3-4m street/house/tree gaps (0..32m) + tower canyons (32..130m) + upper cloud-gap curtains */
          float topY = max(uClHaze > 0.005 ? uClY + 12.0 : 185.0, W0.y + 95.0);
          float tMax = toCam.y > 0.015 ? clamp((topY - W0.y) / toCam.y, 0.0, uRayLen) : min(uRayLen, 420.0);
          if (tMax < 4.0) { gl_FragColor = vec4(0.0); return; }
          vec3 sDir = normalize(uSunDir);
          /* dither berganti tiap frame (golden ratio) -> akumulasi temporal merata-ratakan sampel jadi halus, bebas pola kasar */
          float jOff = fract(volIGN(gl_FragCoord.xy) + uFrameJ);
          float scatter = 0.0, tau = 0.0, shSum = 0.0, wTot = 0.0, ambS = 0.0, cityGlow = 0.0, rainS = 0.0, flashS = 0.0;
          float nTop = (tMax > 142.0 && uVolN >= 12.0 && (uClHaze > 0.01 || uRainVol > 0.04)) ? 3.0 : 0.0;
          float midL = nTop > 0.5 ? min(130.0, tMax) : tMax;
          float nearL = min(36.0, midL * 0.46);
          float nRem = max(uVolN - nTop, 2.0);
          float nN = max(1.0, min(8.0, floor(nRem * 0.48)));
          float nM = max(nRem - nN, 1.0);
          for (int i = 0; i < 20; i++) {
            float fiIdx = float(i);
            if (fiIdx >= uVolN) break;
            float fi, dStep;
            if (fiIdx < nN) {
              fi = nearL * (fiIdx + jOff) / nN;
              dStep = nearL / nN;
            } else if (fiIdx < nN + nM) {
              float u0 = (fiIdx - nN + jOff) / nM;
              float b0 = (fiIdx - nN) / nM;
              float b1 = (fiIdx - nN + 1.0) / nM;
              fi = nearL + (midL - nearL) * (u0 * u0);
              dStep = max(0.5, (midL - nearL) * (b1 * b1 - b0 * b0));
            } else {
              float uT = (fiIdx - nN - nM + jOff) / max(nTop, 1.0);
              fi = midL + (tMax - midL) * uT;
              dStep = (tMax - midL) / max(nTop, 1.0);
            }
            vec3 sp = W0 + toCam * fi;
            vec2 suv = (sp.xz - uMapXf.xy) / uMapXf.zw;
            float slabM = smoothstep(-0.22, 0.005, suv.x) * smoothstep(1.22, 0.995, suv.x) * smoothstep(-0.22, 0.005, suv.y) * smoothstep(1.22, 0.995, suv.y);
            if (slabM < 0.01) continue;
            vec2 suvC = clamp(suv, vec2(0.001), vec2(0.999));
            vec4 wLut = (uRainVol > 0.01 && uWeatherLUTOn > 0.5) ? textureLod(uWeatherLUT, suvC, 0.0) : vec4(0.0, uWet, 0.0, uOvercast);
            float rCell = clamp(wLut.b * 2.0, 0.0, 1.35);
            float ovCell = clamp(max(wLut.a, uOvercast * 0.85), 0.0, 1.0);
            float dens = exp(-max(sp.y, 0.0) / 48.0) * (1.0 + 0.85 * exp(-max(sp.y, 0.0) / 18.0)) * slabM;
            float roadSp = 0.0, grnSp = 0.0;
            /* [P3] UDARA SEMANTIK: debu jalan, kabut tajuk taman, & cipratan hujan lalu lintas (tire spray) di koridor aspal 0..42m! */
            if ((uSemK > 0.005 || (uRainVol > 0.02 && rCell > 0.03)) && sp.y < 42.0) {
              vec4 sf = textureLod(uSurfTex, suvC, 1.0); float grn = textureLod(uGreenTex, suvC, 1.0).r;
              float road = smoothstep(0.68, 0.90, sf.r), alley = (1.0 - smoothstep(0.12, 0.38, sf.g)) * (1.0 - road);
              float traf = 0.55 + 0.9 * vnz(sp.xz * 0.09 + uMistOff * 4.0 + vec2(uTime * 0.9, -uTime * 0.6));
              roadSp = road * exp(-max(sp.y, 0.0) / 8.5) * traf;
              grnSp = grn * exp(-max(sp.y - 2.0, 0.0) / 18.0) * (0.6 + 0.8 * vnz(sp.xz * 0.055 - uMistOff * 2.2));
              float semD = road * exp(-max(sp.y, 0.0) / 6.0) * traf * 0.9
                         + grn * smoothstep(1.5, 5.0, sp.y) * (1.0 - smoothstep(12.0, 22.0, sp.y)) * (0.6 + 0.8 * vnz(sp.xz * 0.06 - uMistOff * 2.0)) * 0.7
                         + alley * exp(-max(sp.y, 0.0) / 11.0) * (0.5 + 0.9 * vnz(sp.xz * 0.04 + vec2(uTime * 0.05))) * 0.5;
              dens += uSemK * semD * slabM;
            }
            float stirN = vnz(sp.xz * 0.045 + vec2(sp.y * 0.03) - uStir.xy * 3.0);
            dens *= (0.72 + 0.56 * vnz(sp.xz * 0.018 + vec2(sp.y * 0.013) + uMistOff * 2.3)) * (1.0 + uStir.z * (stirN * 1.3 - 0.5));
            float mistN = vnz(sp.xz * 0.011 + uMistOff) * 0.65 + vnz(sp.xz * 0.037 - uMistOff * 1.7) * 0.35;
            float mist = uMist * exp(-max(sp.y, 0.0) / 16.0) * (0.35 + 1.3 * mistN) * slabM;
            /* shadow map (dekat, presisi) -> heightfield (jauh) -> bayangan awan */
            float ins; float sv = shadowVis(sp, ins);
            float lit = ins > 0.995 ? sv : mix(farVis(sp, sDir), sv, ins);
            float clS = cloudS(sp), lit0 = lit;
            lit *= 1.0 - clamp(max(clS * 0.72, rCell * 0.75), 0.0, 0.86);
            /* [C2] LAPISAN HAZE ANTARA KOTA & DASAR AWAN: berkas menembus celah tepi awan hujan! */
            float clEdge = clamp(clS * (1.0 - clS) * 4.0 + smoothstep(0.05, 0.45, clS) * 0.45, 0.0, 1.0);
            float hz = uClHaze * (0.03 + 0.97 * clEdge) * smoothstep(105.0, 205.0, sp.y) * (1.0 - smoothstep(uClY - 30.0, uClY + 10.0, sp.y)) * slabM * (0.7 + 0.6 * mistN);
            float litH = lit0 * (1.0 - clamp(clS * 2.6, 0.0, 0.90));
            /* [VOLUMETRIC RAIN MIST & TIRE SPRAY 3D]: terkunci ketat ke sel hujan lokal (rCell) + cipratan jalan (roadSp) + tajuk basah (grnSp), NOL selubung abu rata di seluruh peta! */
            float rExt = 0.0;
            if (uRainVol > 0.015 && rCell > 0.015) {
              float rTurb = 0.50 + 0.92 * vnz(sp.xz * 0.024 + uMistOff * 3.6 + vec2(sp.y * 0.024, -uTime * 0.14));
              float lowRainMist = exp(-max(sp.y, 0.0) / 26.0) * rTurb * rCell * 1.35;
              float sprayMist = (roadSp * 1.55 + grnSp * 0.90) * rCell;
              float colMist = smoothstep(22.0, 96.0, sp.y) * (1.0 - smoothstep(uClY - 24.0, uClY + 16.0, sp.y)) * (0.55 + 0.45 * mistN) * rCell * 0.62;
              rExt = (lowRainMist + sprayMist + colMist) * dStep * 0.0021 * uRainVol * slabM;
            }
            float ext = (dens + mist * 2.6 + hz) * dStep * 0.00175;
            tau += ext + rExt;
            float T = exp(-tau);
            float litM = (lit * (dens + mist * 2.6) + litH * hz) / max(dens + mist * 2.6 + hz, 1e-5);
            scatter += litM * ext * T;
            rainS += rExt * T;
            ambS += mist * 2.6 * dStep * 0.00175 * T;
            /* Pendar volumetrik lampu PJU & koridor jalan dalam kabut hujan malam/sore badai! */
            if ((uNight > 0.02 || (uRainVol > 0.05 && ovCell > 0.40)) && sp.y < 110.0) {
              float gLamp = textureLod(uLampTex, suvC, 2.0).r;
              cityGlow += gLamp * exp(-max(sp.y, 0.0) / 36.0) * dStep * 0.0046 * (1.0 + 2.0 * rCell) * slabM * T;
            }
            /* Hamburan volumetrik 3D kilat petir menembus kabut & tirai hujan lokal! */
            if (uFlash > 0.01) {
              flashS += uFlash * exp(-length(sp - uFlashPos) / 360.0) * (0.32 + 1.65 * rCell + 0.48 * ovCell) * dStep * 0.0026 * slabM * T;
            }
            shSum += (1.0 - litM) * ext;
            wTot += ext + rExt;
            if (uSmogP.w > 1.5) { float smD = uSmog * exp(-max(sp.y, 0.0) / uSmogP.x) * textureLod(uSmogTex, suvC, 0.0).r * 2.0 * slabM;
              float extS = smD * dStep * 0.00085; scatter += lit * extS * T; shSum += (1.0 - lit) * extS; wTot += extS; }
          }
          if (wTot < 1e-5) { gl_FragColor = vec4(0.0); return; }
          float cosT = dot(-toCam, sDir);
          float g1 = 0.68, hg1 = (1.0 - g1 * g1) / (12.56637 * pow(max(1.0 + g1 * g1 - 2.0 * g1 * cosT, 0.06), 1.5));
          float g2 = 0.28, hg2 = (1.0 - g2 * g2) / (12.56637 * pow(max(1.0 + g2 * g2 - 2.0 * g2 * cosT, 0.09), 1.5));
          float rayl = 0.34 + 0.14 * cosT * cosT;
          float lowSunK = max(uLowSunK, 1.0 - smoothstep(0.08, 0.56, sDir.y));
          float phase = rayl + hg1 * 2.65 + hg2 * 0.75 + 0.14 * lowSunK;
          float shFrac = clamp(shSum / max(wTot, 1e-4), 0.0, 1.0);
          float shaftMod = 0.03 + 1.66 * smoothstep(0.08, 0.48, shFrac);
          vec3 rawCol = uVolCol * scatter * phase * shaftMod * (0.64 + 0.88 * lowSunK);
          float lRaw = dot(rawCol, vec3(0.2126, 0.7152, 0.0722));
          vec3 shaftCol = min(rawCol / (1.0 + lRaw * 1.95), vec3(0.24));
          /* Ambient skylight mist + volumetric Jakarta monsoon rain mist (deep cool slate siang, midnight indigo malam -> kontras hitam tetap dalam!) */
          shaftCol += vec3(0.36, 0.43, 0.54) * ambS * 0.010 * (1.0 - uNight);
          if (rainS > 0.001) {
            vec3 rDayCol = mix(vec3(0.18, 0.23, 0.31), vec3(0.10, 0.15, 0.22), uStormK);
            vec3 rNgtCol = vec3(0.028, 0.044, 0.078);
            shaftCol += mix(rDayCol, rNgtCol, uNight) * min(rainS * mix(0.62, 0.76, uStormK), 0.20);
          }
          float lampVolW = max(uNight, uRainVol * 0.24 * (1.0 - smoothstep(0.04, 0.32, sDir.y)));
          if (lampVolW > 0.02 && cityGlow > 0.001) {
            shaftCol += vec3(0.98, 0.62, 0.28) * min(cityGlow, 0.38) * lampVolW * (0.48 + 0.62 * max(uWet, uRainVol * 0.65));
          }
          if (uFlash > 0.01 && flashS > 0.001) {
            shaftCol += uFlashCol * min(flashS, 0.45);
          }
          gl_FragColor = vec4(shaftCol, 1.0 - exp(-tau));
        }`
    });
    this.compMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, tVol: { value: this.rt.texture }, tDepth: { value: depthCopy.rt.texture }, uTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) }, uExtK: { value: 0.18 }, uNF: VOL_NF, uTol: VOL_TOL, uRevZ: U.uRevZ, tFan: { value: this.rtF.texture }, uFanCol: { value: new THREE.Color(0, 0, 0) }, uPiv: { value: new THREE.Vector2(0.5, 1.1) }, uPivAsp: { value: 1.5 }, uGlow: { value: 0 }, uIsOrtho: this.rayMat.uniforms.uIsOrtho },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse, tVol, tDepth; uniform vec2 uTexel; uniform float uExtK, uIsOrtho; varying vec2 vUv;
        uniform sampler2D tFan; uniform vec3 uFanCol; uniform vec2 uPiv; uniform float uPivAsp, uGlow;
        uniform sampler2D tMask; uniform float uGI, uGIj, uBR, uShG; uniform vec3 uShTint, uRimCol;
        ${VOL_LINZ}
        void main(){
          vec4 base = texture2D(tDiffuse, vUv);
          float zRaw = texture2D(tDepth, vUv).r;
          /* [STRICT DIORAMA CLIP] Di Ortho diorama, piksel void luar slab dibebaskan 100% dari haze, ekstingsi, kipas berkas, & uGlow! */
          if (uIsOrtho > 0.5 && (uRevZ > 0.5 ? (zRaw <= 0.00004) : (zRaw > 0.9992))) {
            vec3 oc0 = base.rgb;
            uvec3 ob0 = floatBitsToUint(oc0) & 0x7f800000u; if (any(equal(ob0, uvec3(0x7f800000u))) || max(oc0.r, max(oc0.g, oc0.b)) > 6e4) oc0 = vec3(0.0);
            gl_FragColor = vec4(clamp(oc0, 0.0, 48.0), base.a);
            return;
          }
          float zc = linZ(zRaw), tol = depthTol(zc);
          vec3 vAcc = vec3(0.0); float wAcc = 0.0, aAcc = 0.0;
          vec2 offs[4]; offs[0] = vec2(-0.5, -0.5); offs[1] = vec2(0.5, -0.5); offs[2] = vec2(-0.5, 0.5); offs[3] = vec2(0.5, 0.5);
          for (int i = 0; i < 4; i++) {
            vec2 su = clamp(vUv + offs[i] * uTexel, vec2(0.001), vec2(0.999));
            vec4 s = texture2D(tVol, su);
            float zs = linZ(texture2D(tDepth, su).r);
            /* [FIX BOCOR] bilateral di kedalaman LINEAR (meter). Dulu raw depth non-linear: di perspektif jauh selisih 50 m ≈ 0,0001
               -> tidak pernah ditolak -> berkas merembes melewati siluet gedung. Sekarang toleransi meter (ortho) / relatif (perspektif) */
            float w = exp(-abs(zs - zc) / tol) + 0.002;
            vAcc += s.rgb * w; aAcc += s.a * w; wAcc += w;
          }
          vec3 shaft = vAcc / max(wAcc, 1e-4);
          float ext = aAcc / max(wAcc, 1e-4);
          vec4 mFull = texture2D(tMask, vUv);
          float rainMistK = mFull.b;
          float sunTransK = mFull.a;
          /* [LIGHT RIG B + VOLUMETRIC RAIN BYPASS] Di hari cerah, 78% lantai rata dibuang agar god rays tajam; di dalam kabut hujan (rainMistK), lantai kabut 3D dipertahankan penuh! */
          { vec3 fl = shaft; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + 0.3;
              vec2 tu = clamp(vUv + vec2(cos(a) * 0.06, sin(a) * 0.10), vec2(0.001), vec2(0.999));
              float tz = texture2D(tDepth, tu).r;
              if (uIsOrtho < 0.5 || (uRevZ > 0.5 ? (tz > 0.00004) : (tz < 0.9992))) fl = min(fl, texture2D(tVol, tu).rgb); }
            float flSub = mix(0.78, 0.08, smoothstep(0.05, 0.62, rainMistK));
            shaft = max(vec3(0.0), shaft - fl * flSub); }
          /* [A] KIPAS BERKAS dari poros benda langit + aksen lembut tepi bingkai (tanpa kabut sudut layar yang pekat) */
          vec4 fz = texture2D(tFan, vUv);
          vec2 pd = vec2((vUv.x - uPiv.x) * uPivAsp, vUv.y - uPiv.y); float pr = length(pd);
          { float ff = fz.r; for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + 0.8;
              vec2 tu = clamp(vUv + vec2(cos(a) * 0.07, sin(a) * 0.11), vec2(0.001), vec2(0.999));
              float tz = texture2D(tDepth, tu).r;
              if (uIsOrtho < 0.5 || (uRevZ > 0.5 ? (tz > 0.00004) : (tz < 0.9992))) ff = min(ff, texture2D(tFan, tu).r); }
            shaft += uFanCol * max(0.0, fz.r - ff * 0.74) + uFanCol * uGlow * (exp(-pr * pr * 8.0) * 0.16 + exp(-pr * pr * 38.0) * 0.24); }
          if (zc < uNF.y * 0.98) {
            vec2 fpx = uTexel * 0.5; float m0 = mFull.g;
            if (uGI > 0.001 && sunTransK > 0.05) {
              /* Static spatial IGN (no per-frame uGIj rotation) -> zero temporal GI boiling on shaded facades! */
              float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
              vec3 gi = vec3(0.0);
              for (int i = 0; i < 8; i++) { float fi = (float(i) + 0.5) / 8.0, a = rot + float(i) * 2.39996;
                vec2 su = clamp(vUv + vec2(cos(a), sin(a)) * sqrt(fi) * uBR * fpx, vec2(0.001), vec2(0.999));
                float ms = texture2D(tMask, su).g, zs = linZ(texture2D(tDepth, su).r);
                gi += texture2D(tDiffuse, su).rgb * ms * exp(-abs(zs - zc) / (tol * 8.0 + 2.0)); }
              gi *= 0.125;
              vec3 alb = base.rgb / max(max(base.r, max(base.g, base.b)), 0.06);
              base.rgb += min(gi, vec3(4.0)) * clamp(alb, 0.0, 1.0) * uGI * sunTransK * (1.0 - 0.7 * m0);
            }
            if (uShG > 0.001 && sunTransK > 0.05) {
              float shGeff = uShG * sunTransK;
              base.rgb *= mix(vec3(1.0), uShTint, (1.0 - m0) * shGeff);
              float mR = texture2D(tMask, vUv + vec2(fpx.x * 3.0, 0.0)).g, mL = texture2D(tMask, vUv - vec2(fpx.x * 3.0, 0.0)).g,
                    mU = texture2D(tMask, vUv + vec2(0.0, fpx.y * 3.0)).g, mD = texture2D(tMask, vUv - vec2(0.0, fpx.y * 3.0)).g;
              float edge = clamp((abs(mR - mL) + abs(mU - mD)) * 1.2, 0.0, 1.0) * m0;
              base.rgb += uRimCol * edge * shGeff;
            }
          }
          /* Physically true beam contrast: sunlit shafts pop in shaded canyons, while volumetric rain mist composites smoothly across full depth! */
          float dryBeamK = mix(0.58, mix(0.92, 0.56, mFull.g), step(zc, uNF.y * 0.98));
          shaft *= mix(dryBeamK, 1.0, smoothstep(0.08, 0.65, rainMistK));
          vec3 oc = base.rgb * (1.0 - ext * uExtK) + shaft;
          /* [R4] sanitasi NaN/Inf DIGABUNG ke sini (pass SANE layar penuh dilewati saat volumetrik aktif) */
          uvec3 ob = floatBitsToUint(oc) & 0x7f800000u; if (any(equal(ob, uvec3(0x7f800000u))) || max(oc.r, max(oc.g, oc.b)) > 6e4) oc = vec3(0.0);
          gl_FragColor = vec4(clamp(oc, 0.0, 48.0), base.a);
        }`
    });
    this.qRay = new FullScreenQuad(this.rayMat);
    /* [A] KIPAS BERKAS BERPOROS BENDA LANGIT (crepuscular rays):
       poros = arah Matahari/Bulan di tepi bingkai (ikut yaw/tilt, tetap di arah benda langit saat drag). Tiap piksel menelusuri garis ke poros dan
       mengumpulkan "peta cahaya" kota: tanah/atap terkena Matahari (shadow map asli + heightfield + bayangan awan) = terang, bayangan gedung = gelap,
       AWAN di layar = penghalang, TEPI AWAN = menyala (silver lining) -> berkas memancar dari celah gedung DAN celah awan.
       Karena poros menempel ke arah benda langit sedangkan kota bergeser di bawahnya, kipas berkas MENYAPU gedung secara real-time saat drag. */
    { const rayFS = this.rayMat.fragmentShader, pre = rayFS.slice(0, rayFS.indexOf('void main(){'));
      this.fanMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
        uniforms: Object.assign({}, this.rayMat.uniforms, { uPiv: { value: new THREE.Vector2(0.5, 1.1) }, uSunDir2D: { value: new THREE.Vector2(0.7, -0.3) }, uAspF: { value: 1.5 }, uFanLen: { value: 0.34 }, uClOp: { value: 0 }, uFanN: { value: 16 } }),
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: pre + `
        uniform vec2 uPiv, uSunDir2D; uniform float uAspF, uFanLen, uClOp, uFanN;
        /* cakupan awan yang TERLIHAT di piksel ini: sinar pandang dipotong bidang awan + celah kursor Part/Carve -> kipas crepuscular memancar dari tepi awan & celah! */
        float cloudScr(vec2 uv, float zS, vec3 W){
          if (uClOp < 0.01) return 0.0;
          vec3 pN = worldFromDepth(uv, mix(0.0, 1.0, uRevZ)), pF = worldFromDepth(uv, 0.5), rd = normalize(pF - pN);
          if (abs(rd.y) < 1e-3) return 0.0;
          float t = (uClY + 24.0 - pN.y) / rd.y; if (t < 0.0) return 0.0;
          vec3 C = pN + rd * t; if (!isSkyV(zS) && C.y < W.y) return 0.0;
          float s = 0.0;
          for (int i = 0; i < 12; i++) { vec4 c = uCl[i]; if (c.w <= 0.001) continue; float d = length(C.xz - c.xy) / max(c.z, 1.0); s = max(s, 1.0 - smoothstep(0.36, 0.98, d)); }
          if (uClPtr.w > 0.02 && s > 0.001) {
            float pr = max(uClPtrRad, 14.0);
            s *= mix(1.0, smoothstep(pr * 0.30, pr * 1.15, length(C.xz - uClPtr.xz)), uClPtr.w * 0.88);
          }
          return s * uClOp;
        }
        float sunMask(vec2 uv){
          float z = texture2D(tDepth, uv).r; vec3 W = vec3(0.0, -1e4, 0.0); float m = 1.0;
          if (isSkyV(z)) return uIsOrtho > 0.5 ? 0.0 : 1.0;
          { W = worldFromDepth(uv, z); vec3 sD = normalize(uSunDir);
            float ins; float sv = shadowVis(W + sD * 0.6, ins);
            m = ins > 0.995 ? sv : mix(farVis(W + vec3(0.0, 0.5, 0.0), sD), sv, ins);
            m *= cloudVis(W); }
          float cs = cloudScr(uv, z, W);
          /* awan menghalangi; tepinya menyala tipis (cahaya menembus tepi kumulus) */
          return max(m * (1.0 - 0.62 * cs), cs * (1.0 - cs) * 4.0 * 0.85);
        }
        void main(){
          if (uVolOn < 0.5) { gl_FragColor = vec4(0.0); return; }
          if (uIsOrtho > 0.5 && isSkyV(texture2D(tDepth, vUv).r)) { gl_FragColor = vec4(0.0); return; }
          vec2 stepv;
          float dl;
          if (uIsOrtho > 0.5) {
            stepv = uSunDir2D * (uFanLen / max(uFanN, 1.0));
            dl = 0.45;
          } else {
            vec2 d = uPiv - vUv;
            dl = length(vec2(d.x * uAspF, d.y));
            float len = min(dl, uFanLen);
            stepv = d * (len / max(dl, 1e-4)) / max(uFanN, 1.0);
          }
          /* Static spatial IGN (no per-frame uFrameJ shimmer -> eliminates 2 HalfFloat history RTs hF0/hF1 & 1 temporal pass!) */
          float j = volIGN(gl_FragCoord.xy);
          /* [R2] kipas MEMBACA peta visibilitas Matahari yang dihitung SEKALI per piksel (dulu tiap tap menghitung ulang bayangan+awan = ratusan fetch) */
          vec2 uv = vUv + stepv * j; float acc = 0.0, w = 1.0, ws = 0.0, tr = 1.0;
          for (int i = 0; i < 16; i++) {
            if (float(i) >= uFanN) break;
            float ms = texture2D(tMask, clamp(uv, vec2(0.001), vec2(0.999))).r;
            /* gedung/penghalang di jalur ke Matahari memotong kipas cahaya secara rapi (koridor bayangan tajam!) */
            tr *= mix(0.46, 1.0, ms);
            acc += ms * tr * w; ws += w; w *= 0.92; uv += stepv;
          }
          float fan = acc / max(ws, 1e-4), m0 = texture2D(tMask, vUv).r;
          /* berkas kuat di celah terang-teduh jalan & gedung, terpotong bersih tepat di belakang massa gedung */
          float beam = fan * tr * mix(1.0, 0.46, m0) * mix(1.0, 0.55, smoothstep(0.25, 1.45, dl));
          gl_FragColor = vec4(beam, fan, m0, 1.0);
        }` });
      this.fanMat.uniforms.tMask = { value: null };
      this.fanMat.fragmentShader = this.fanMat.fragmentShader.replace('uniform vec2 uPiv, uSunDir2D;', 'uniform sampler2D tMask; uniform vec2 uPiv, uSunDir2D;');
      /* [R2] pass peta visibilitas Matahari (sekali per piksel, setengah resolusi) */
      const fs = this.fanMat.fragmentShader;
      this.maskMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: Object.assign({}, this.fanMat.uniforms, { tMask: { value: null }, uMaskTx: { value: new THREE.Vector2(1 / 640, 1 / 360) } }), vertexShader: this.fanMat.vertexShader,
        fragmentShader: fs.slice(0, fs.lastIndexOf('void main(){')) + `uniform vec2 uMaskTx; void main(){
          float m = uVolOn < 0.5 ? 1.0 : sunMask(vUv), g = m; float z = texture2D(tDepth, vUv).r;
          float rMistM = clamp(uRainVol * 0.45, 0.0, 1.0);
          float sTransM = 1.0 - clamp(uOvercast * 0.88, 0.0, 0.94);
          /* [A1] Min-depth finite-difference normal + per-pixel uWeatherLUT packing (B = volumetric rain mist, A = sun transmittance) */
          if (!isSkyV(z)) {
            vec3 W = worldFromDepth(vUv, z);
            if (uWeatherLUTOn > 0.5) {
              vec2 wuvM = (W.xz - uMapXf.xy) / uMapXf.zw;
              if (wuvM.x >= 0.0 && wuvM.x <= 1.0 && wuvM.y >= 0.0 && wuvM.y <= 1.0) {
                vec4 wlM = textureLod(uWeatherLUT, wuvM, 0.0);
                float rM = clamp(wlM.b * 2.0, 0.0, 1.3);
                float ovM = max(wlM.a, uOvercast * 0.88);
                rMistM = clamp(max(rM * 0.95, ovM * uRainVol * 0.82), 0.0, 1.0);
                sTransM = 1.0 - clamp(max(wlM.r * 0.85, max(ovM * 0.90, rM * 1.45)), 0.0, 0.94);
              }
            }
            vec2 uvR = clamp(vUv + vec2(uMaskTx.x, 0.0), vec2(0.001), vec2(0.999));
            vec2 uvL = clamp(vUv - vec2(uMaskTx.x, 0.0), vec2(0.001), vec2(0.999));
            vec2 uvU = clamp(vUv + vec2(0.0, uMaskTx.y), vec2(0.001), vec2(0.999));
            vec2 uvD = clamp(vUv - vec2(0.0, uMaskTx.y), vec2(0.001), vec2(0.999));
            float zR = texture2D(tDepth, uvR).r;
            float zL = texture2D(tDepth, uvL).r;
            float zU = texture2D(tDepth, uvU).r;
            float zD = texture2D(tDepth, uvD).r;
            vec3 dWx = abs(zR - z) < abs(z - zL) ? (worldFromDepth(uvR, zR) - W) : (W - worldFromDepth(uvL, zL));
            vec3 dWy = abs(zU - z) < abs(z - zD) ? (worldFromDepth(uvU, zU) - W) : (W - worldFromDepth(uvD, zD));
            vec3 Nn = cross(dWx, dWy);
            if (dot(Nn, Nn) > 1e-10) {
              float pxM = max(length(dWx), length(dWy));
              float nK = smoothstep(2.8, 0.65, pxM);
              Nn = normalize(Nn); vec3 toC = worldFromDepth(vUv, uRevZ > 0.5 ? min(z + 2e-4, 1.0) : max(z - 2e-4, 0.0)) - W; if (dot(Nn, toC) < 0.0) Nn = -Nn;
              g *= mix(1.0, smoothstep(0.0, 0.22, dot(Nn, normalize(uSunDir))), nK);
            }
          }
          gl_FragColor = vec4(m, g, rMistM, sTransM); }` });
      this.rtM = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.fanMat.uniforms.tMask.value = this.rtM.texture;
      this.qMask = new FullScreenQuad(this.maskMat);
      this.qFan = new FullScreenQuad(this.fanMat); }
    /* [A1+A2] uniform relasi cahaya-teduh di composite (peta visibilitas Matahari dipakai ulang) */
    Object.assign(this.compMat.uniforms, { tMask: { value: this.rtM.texture }, uGI: { value: 0 }, uGIj: { value: 0 }, uBR: { value: 24 }, uShG: { value: 0 },
      uShTint: { value: new THREE.Color(0.9, 0.95, 1.06) }, uRimCol: { value: new THREE.Color(0, 0, 0) } });
    /* [P2] AKUMULASI TEMPORAL KHUSUS BERKAS: riwayat beberapa frame digabung (20 sampel terasa ±160) -> nol noise/kedip.
       Reproyeksi lewat posisi dunia (depth) ke frame lalu + neighborhood clamp -> tidak ada ghosting saat kamera/objek bergerak */
    { const mkRT = () => new THREE.WebGLRenderTarget(4, 4, { type: RT_TYPE, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.hV = [mkRT(), mkRT()]; this.hi = 0; this.hValid = 0; this.prevVP = new THREE.Matrix4(); this.unjitteredVP = new THREE.Matrix4();
      const RU = this.rayMat.uniforms;
      this.tmpMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
        uniforms: { tCur: { value: null }, tHist: { value: null }, tDepth: { value: depthCopy.rt.texture }, uInvProj: RU.uInvProj, uCamWorld: RU.uCamWorld, uRevZ: U.uRevZ,
          uPrevVP: { value: this.prevVP }, uTx: { value: new THREE.Vector2(1 / 640, 1 / 360) }, uK: { value: 0.86 }, uValid: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
        uniform sampler2D tCur, tHist, tDepth; uniform mat4 uInvProj, uCamWorld, uPrevVP; uniform vec2 uTx; uniform float uK, uValid, uRevZ; varying vec2 vUv;
        vec3 wfd(vec2 uv, float z){ float nz = mix(z * 2.0 - 1.0, z, uRevZ); vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, nz, 1.0); v /= v.w; return (uCamWorld * v).xyz; }
        void main(){
          vec4 c = texture2D(tCur, vUv);
          if (uValid < 0.5) { gl_FragColor = c; return; }
          vec4 a = texture2D(tCur, vUv + vec2(uTx.x, 0.0)), b = texture2D(tCur, vUv - vec2(uTx.x, 0.0)), d = texture2D(tCur, vUv + vec2(0.0, uTx.y)), e = texture2D(tCur, vUv - vec2(0.0, uTx.y));
          vec4 mn = min(c, min(min(a, b), min(d, e))), mx = max(c, max(max(a, b), max(d, e)));
          vec4 ext = (mx - mn) * 0.25; mn -= ext; mx += ext;
          float z = texture2D(tDepth, vUv).r; vec3 W = wfd(vUv, uRevZ > 0.5 ? max(z, 0.00005) : min(z, 0.9999));
          vec4 pc = uPrevVP * vec4(W, 1.0); vec2 puv = pc.xy / max(pc.w, 1e-5) * 0.5 + 0.5;
          if (puv.x < 0.0 || puv.x > 1.0 || puv.y < 0.0 || puv.y > 1.0) { gl_FragColor = c; return; }
          vec4 h = clamp(texture2D(tHist, puv), mn, mx);
          gl_FragColor = mix(c, h, uK);
        }` });
      this.qTmp = new FullScreenQuad(this.tmpMat); }
    /* SUN-ANCHORED SHAFT SMEAR: reuses this.rt as blur destination (eliminates redundant rt2 HalfFloat RT!) */
    this.blurMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tVol: { value: this.rt.texture }, tDepth: { value: depthCopy.rt.texture }, uSun: { value: new THREE.Vector2(0.5, 1.5) }, uSunDir2D: { value: new THREE.Vector2(0.7, -0.3) }, uIsOrtho: this.rayMat.uniforms.uIsOrtho, uAsp: { value: 1.5 }, uJ: { value: 0 }, uLen: { value: 0.16 }, uMix: { value: 0 }, uDepthK: { value: 260 }, uNF: VOL_NF, uTol: VOL_TOL, uRevZ: U.uRevZ },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D tVol, tDepth; uniform vec2 uSun, uSunDir2D; uniform float uIsOrtho, uAsp, uJ, uLen, uMix, uDepthK; varying vec2 vUv;
        ${VOL_LINZ}
        void main(){
          vec4 c0 = texture2D(tVol, vUv);
          if (uMix < 0.01) { gl_FragColor = c0; return; }
          vec2 stepv;
          if (uIsOrtho > 0.5) {
            stepv = uSunDir2D * (uLen / 16.0);
          } else {
            vec2 d = uSun - vUv; float dl = length(vec2(d.x * uAsp, d.y));
            if (dl < 1e-4) { gl_FragColor = c0; return; }
            stepv = d * (min(dl, uLen) / dl) / 16.0;
          }
          float zc = linZ(texture2D(tDepth, vUv).r), tol = depthTol(zc) * 1.6;
          /* POLISH: tarikan pendek & tidak menambah energi. [FIX BOCOR] bilateral kedalaman di sepanjang tarikan:
             sampel dari permukaan lain (latar tanah/langit di belakang gedung) tidak ikut terseret ke muka gedung */
          /* Static spatial IGN (no per-frame temporal uJ) -> eliminates post-history shaft buzz! */
          float bIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 uv = vUv + stepv * bIgn; vec3 acc = c0.rgb; float w = 1.0, ws = 1.0;
          for (int i = 0; i < 16; i++) { vec2 su = clamp(uv, vec2(0.001), vec2(0.999));
            float zs = linZ(texture2D(tDepth, su).r); w *= 0.90;
            /* sekali menabrak permukaan lain, sisa tarikan ikut diputus (bukan hanya sampel itu) -> berkas tidak "melompati" gedung */
            float dk = exp(-abs(zs - zc) / tol); float wd = w * dk; if (dk < 0.08) w *= 0.25;
            acc += texture2D(tVol, su).rgb * wd; ws += wd; uv += stepv; }
          vec3 rb = acc / max(ws, 1e-4);
          gl_FragColor = vec4(mix(c0.rgb, rb, uMix * 0.55), c0.a);
        }`
    });
    this.qBlur = new FullScreenQuad(this.blurMat);
    this.qComp = new FullScreenQuad(this.compMat);
  }
  _resizeRTs(hw, hh) {
    if (this._allocW === hw && this._allocH === hh) return;
    this._allocW = hw; this._allocH = hh;
    this.rt.setSize(hw, hh); this.rtF.setSize(hw, hh); this.rtM.setSize(hw, hh);
    this.hV[0].setSize(hw, hh); this.hV[1].setSize(hw, hh);
    this.hValid = 0;
    this.tmpMat.uniforms.uTx.value.set(1 / hw, 1 / hh);
    this.maskMat.uniforms.uMaskTx.value.set(1 / hw, 1 / hh);
    this.compMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  setSize(w, h) {
    if (!CFG.vol) {
      this._targetW = 4;
      this._targetH = 4;
      if (this._allocW > 4) this._resizeRTs(4, 4);
      return;
    }
    /* Resolusi volumetrik adaptif sesuai spesifikasi GPU/Mac (0.50x penuh di Apple Silicon / diskrit; 0.42x di iGPU; 0.35x di mobile) */
    const sc = CFG.volScale || 0.50;
    this._targetW = Math.max(4, Math.round(w * sc));
    this._targetH = Math.max(4, Math.round(h * sc));
    if (U.uVolOn.value >= 0.5 || this._allocW > 4) {
      this._resizeRTs(this._targetW, this._targetH);
    }
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!CFG.vol || U.uVolOn.value < 0.5) {
      this.needsSwap = false; this.hValid = 0; SANE.enabled = !JIT.on && Boolean(CFG.bloom) && !CFG.fastMobile;
      /* Shrink idle volumetric RTs to 4x4 after 60 inactive frames (e.g. World B / ?novol) -> reclaims VRAM cleanly! */
      if ((!CFG.vol || ++this._idleFrames === 60) && this._allocW > 4) this._resizeRTs(4, 4);
      return;
    }
    this._idleFrames = 0;
    if (this._allocW !== this._targetW || this._allocH !== this._targetH) {
      this._resizeRTs(this._targetW, this._targetH);
    }
    this.needsSwap = true; SANE.enabled = false; /* [R4] composite volumetrik sudah menyanitasi */
    shaftAnchor(); /* poros benda langit dihitung SAAT render dengan matriks kamera final (tanpa telat 1 frame) */
    renderer.setRenderTarget(this.rt); this.qRay.render(renderer);
    renderer.setRenderTarget(this.rtM); this.qMask.render(renderer); /* [R2] visibilitas Matahari sekali per piksel */
    renderer.setRenderTarget(this.rtF); this.qFan.render(renderer);
    /* [P2] temporal accumulation on 3D raymarched volume only (fan uses static IGN -> -1 pass, -2 RTs!) */
    const a = this.hi, b = 1 - a, TU = this.tmpMat.uniforms; TU.uValid.value = this.hValid;
    TU.uK.value = 0.86; TU.tCur.value = this.rt.texture; TU.tHist.value = this.hV[b].texture;
    renderer.setRenderTarget(this.hV[a]); this.qTmp.render(renderer);
    this.compMat.uniforms.tFan.value = this.rtF.texture;
    this.hi = b; this.hValid = 1;
    /* Store live jittered VP so tmpMat reprojection matches jittered uInvProj & jittered hV grid 1:1 (zero stationary shaft shimmer!) */
    this.prevVP.multiplyMatrices(ctx.state.cam.projectionMatrix, ctx.state.cam.matrixWorldInverse);
    /* Skip blur pass completely when sun-anchored smear weight is near 0 (midday); otherwise reuse this.rt as destination! */
    if (this.blurMat.uniforms.uMix.value >= 0.01) {
      this.blurMat.uniforms.tVol.value = this.hV[a].texture;
      renderer.setRenderTarget(this.rt); this.qBlur.render(renderer);
      this.compMat.uniforms.tVol.value = this.rt.texture;
    } else {
      this.compMat.uniforms.tVol.value = this.hV[a].texture;
    }
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.qComp.render(renderer);
  }
}
const volPass = (!_skipHeavyPost) ? (() => { const v = new VolumetricPass(); v.enabled = Boolean(CFG.vol); return v; })() : {
  enabled: false, needsSwap: false, unjitteredVP: new THREE.Matrix4(),
  rayMat: { uniforms: { uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, uIsOrtho: { value: 1 }, uMist: { value: 0 }, uVolN: { value: 0 }, uLowSunK: { value: 0 }, uRayLen: { value: 0 }, uHRange: { value: 0 }, uClHaze: { value: 0 }, uSemK: { value: 0 }, uMistOff: { value: new THREE.Vector2() }, uVEye: { value: new THREE.Vector3() }, uStir: { value: new THREE.Vector3() } } },
  blurMat: { uniforms: { uSun: { value: new THREE.Vector2() }, uSunDir2D: { value: new THREE.Vector2(0.7, -0.3) }, uAsp: { value: 1.5 }, uJ: { value: 0 }, uLen: { value: 0 }, uMix: { value: 0 } } },
  fanMat: { uniforms: { uPiv: { value: new THREE.Vector2() }, uSunDir2D: { value: new THREE.Vector2(0.7, -0.3) }, uAspF: { value: 1.5 }, uFanLen: { value: 0 }, uClOp: { value: 0 }, uFanN: { value: 0 } } },
  compMat: { uniforms: { uPiv: { value: new THREE.Vector2() }, uPivAsp: { value: 1.5 }, uFanCol: { value: new THREE.Color() }, uGlow: { value: 0 }, uExtK: { value: 0 }, uBR: { value: 0 }, uGIj: { value: 0 }, uGI: { value: 0 }, uShG: { value: 0 }, uShTint: { value: new THREE.Color() }, uRimCol: { value: new THREE.Color() } } },
};
const _vSunV = new THREE.Vector3(), _vSunW = new THREE.Vector3();
/* [A] POROS BENDA LANGIT: kipas berkas memancar dari ARAH Matahari/Bulan di tepi bingkai.
   - arah dihitung dari arah Matahari dalam ruang kamera -> ikut yaw/tilt/proyeksi seketika, tetap "di arah benda langit" saat drag
   - kota bergeser di bawah poros -> kipas berkas menyapu gedung & celah awan secara real-time
   - perspektif dengan orb terlihat di layar: poros = posisi orb asli */
const SA = { _p: new THREE.Vector3(), pk: 0 };
function shaftAnchor() {
  if (!CFG.vol || !volPass.enabled) return;
  const { CAM, viewH } = ctx;
  const BU = volPass.blurMat.uniforms, FU = volPass.fanMat.uniforms, CU = volPass.compMat.uniforms, asp = innerWidth / Math.max(1, innerHeight), vh = viewH(CAM.cur.zoom);
  /* Align shaft smear & crepuscular fan 1:1 with U.uSunDir (exact directional vector casting shadows & 3D raymarched shafts -> zero angular drift at sunrise/sunset!) */
  const sv = SA._p.copy(U.uSunDir.value).transformDirection(ctx.state.cam.matrixWorldInverse);
  let ex = sv.x, ey = sv.y; const el = Math.hypot(ex, ey);
  if (el < 0.08) { const k = el / 0.08; ex *= k; ey = ey * k + (1 - k); } /* benda langit tepat searah pandang -> poros ke atas, mulus */
  { const l = Math.hypot(ex, ey) || 1; ex /= l; ey /= l; }
  const m = 0.035, hx = asp * 0.5 + m, hy = 0.5 + m, t = Math.min(Math.abs(ex) > 1e-4 ? hx / Math.abs(ex) : 1e9, Math.abs(ey) > 1e-4 ? hy / Math.abs(ey) : 1e9);
  let sx = 0.5 + ex * t / asp, sy = 0.5 + ey * t;
  const SS = U.uNight.value > 0.6 ? GRADE.uniforms.uMoonScr.value : GRADE.uniforms.uSunScr.value, pk = THREE.MathUtils.smoothstep(CAM.cur.proj, 0.2, 0.7);
  if (SS.z > 0.02 && pk > 0) { sx = THREE.MathUtils.lerp(sx, SS.x, pk); sy = THREE.MathUtils.lerp(sy, SS.y, pk); }
  BU.uSun.value.set(sx, sy); BU.uAsp.value = asp;
  BU.uSunDir2D.value.set(ex / asp, ey);
  FU.uPiv.value.set(sx, sy); FU.uAspF.value = asp; FU.uSunDir2D.value.set(ex / asp, ey);
  CU.uPiv.value.set(sx, sy); CU.uPivAsp.value = asp;
  SA.pk = SS.z > 0.02 ? pk : 0;
  /* kedalaman linear + toleransi tepi untuk blur & composite */
  VOL_NF.value.set(ctx.state.cam.near, ctx.state.cam.far, ctx.state.cam.isOrthographicCamera ? 1 : 0);
  if (ctx.state.cam.isOrthographicCamera) VOL_TOL.value.set(Math.max(1.5, vh * 0.004), 0); else VOL_TOL.value.set(0.6, 0.012);
}
if (!_skipHeavyPost) composer.addPass(volPass);
/* ---------- POST-GTAO / POST-SSCS ATMOSPHERIC OVERLAY PASS (STYLE 02 VOLUMETRIC CLOUDS + SIZE-MATCHED RAIN CURTAIN + PART/CARVE POINTER TRAIL!) ----------
   - Satu pipeline bersih tanpa konflik uniform: per-cloud analytical Ray-AABB + front-to-back sort + exact Style 02 local sphere-trace!
   - Nol clipping tepi slab di Ortho (awan mengapung alami di atas diorama), tirai hujan 100% dikunci ke perut & lebar awan induknya! */
class CloudOverlayPass extends Pass {
  constructor() {
    super();
    this.needsSwap = true;
    this.preCloudScene = new THREE.Scene();
    if (contrailMesh) { contrailMesh.renderOrder = 1; this.preCloudScene.add(contrailMesh); }
    this.rainScene = new THREE.Scene();
    if (rain) { rain.renderOrder = 4; this.rainScene.add(rain); }
    this.cloudScene = new THREE.Scene();
    for (const o of [boltMesh, flashBeam]) { if (o) this.cloudScene.add(o); }
    this.rtCloud = new THREE.WebGLRenderTarget(4, 4, {
      type: RT_TYPE, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    });
    this.invProj = new THREE.Matrix4();
    this.camWorld = new THREE.Matrix4();
    this.scaleMul = 1.0;
    this.clMerge = Array.from({ length: 12 }, () => new THREE.Vector4());
    this.clMergeIdx = new Int8Array(12).fill(-1);
    this._lastMT = 0;
    this._lastClT = -1e9;
    this._lastClCam = '';
    /* [WAVE 2 #2A] CPU-hoisted 42x12 RGBA32F Cloud Lobe Table (texel 40 = curFlat/curDens/curEdge/curDet, texel 41 = evapK/overcastK!) */
    this.lobeData = new Float32Array(42 * 12 * 4);
    this.lobeTex = new THREE.DataTexture(this.lobeData, 42, 12, THREE.RGBAFormat, THREE.FloatType);
    this.lobeTex.minFilter = THREE.NearestFilter;
    this.lobeTex.magFilter = THREE.NearestFilter;
    this.lobeTex.generateMipmaps = false;
    this.lobeTex.flipY = false;
    this.lobeTex.needsUpdate = true;
    /* [WAVE 2 #2B] GPU-baked seamless 64^3 RGBA8 3D Cloud Noise (<0.5ms GPU, 0ms CPU boot, 8 texels/cell C2 quintic!) */
    this.noise3DRT = CFG.clouds ? bakeCloudNoise3D(renderer, 64) : null;
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.volCloudMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        ...U, ...cloudU, ...CLOUD_OVL_U, ...cloudVeilU,
        uLobeTex: { value: this.lobeTex },
        uClNoise3D: { value: this.noise3DRT ? this.noise3DRT.texture : null },
        uClNoiseOn: { value: this.noise3DRT ? 1 : 0 },
        uClMerge: { value: this.clMerge },
        uClSteps: { value: CFG.cloudSteps || 44 },
        uClMaxHit: { value: CFG.cloudMaxPerPx || 2 },
        uClShSteps: { value: CFG.cloudShadowSteps || 3 },
        uCirLayers: { value: CFG.cirrusLayers || 2 },
        uCDbg: { value: CDBG },
        uInvProjC: { value: this.invProj }, uCamWorldC: { value: this.camWorld },
        uIsOrthoC: { value: 1 }, uCumOn: { value: 1 }, uVeilOn: { value: 1 }
      },
      vertexShader: vs,
      fragmentShader: `${GLSL_COMMON}
        uniform sampler2D uLobeTex;
        uniform highp sampler3D uClNoise3D;
        uniform float uClNoiseOn;
        uniform vec3 uCloudCol, uShadeCol, uSunTrue, uMoonTrue, uClSun;
        uniform vec3 uClWOff, uClWindV, uClLCol, uClAmbT, uClAmbB, uClHazeCol, uFlashCol, uFlashCoreCol, uFlashEnd, uFlash2Pos, uFlash2Col;
        uniform vec4 uTodPhase, uClPtr, uClShapeP, uClDynP, uClLightP, uFlashP, uFlash2P, uCirP1, uCirP2;
        uniform vec4 uCl[12]; uniform vec4 uClMeta[12]; uniform vec4 uClState[12]; uniform vec4 uClAnim[12]; uniform vec4 uClMerge[12]; uniform vec4 uClExtra[12];
        uniform vec4 uClTrail[8];
        uniform float uOpacity, uClY, uStormK, uOvercastK, uVeilK, uVeilDiurnal, uIsOrthoC, uCumOn, uVeilOn, uClPtrRad, uCDbg, uFlash2;
        uniform float uClSteps, uClMaxHit, uClShSteps, uCirLayers;
        uniform vec2 uVeilAdv, uOvlRes;
        uniform sampler2D tDepth;
        uniform mat4 uInvProjC, uCamWorldC;
        varying vec2 vUv;

        /* State lokal per-awan yang disiapkan SEKALI sebelum raymarch awan tersebut (0 copy overhead) */
        int _gIdx;
        float _gSd, _gWR, _gWS, _gMir, _gAsp, _gSq, _gDens, _gEdge, _gDet, _gAlpha, _gSwPh, _gSwAmp, _gSwFreq, _gStSd, _gEvap;
        vec3 _gWOff, _gWDirL;
        vec4 _gMerge; /* xyz = pusat awan tetangga terdekat di ruang lokal (CPU-precomputed!), w = kekuatan coalescence */
        vec4 _gSwayC; /* (swCx, swSz, gustW, baseCut) CPU-precomputed per cloud */
        int _gHasPtr;
        vec4 _gPtr;
        vec4 _gTr[8];

        vec3 _wfd(vec2 uv, float z){
          float nz = mix(z * 2.0 - 1.0, z, uRevZ);
          vec4 v = uInvProjC * vec4(uv * 2.0 - 1.0, nz, 1.0);
          v /= v.w;
          return (uCamWorldC * v).xyz;
        }
        /* Fast branchless C1 cubic analytic 3D noise (zero sin() SFU stall, zero 8-bit 32^3 quantization or normal shimmer!) */
        float _h31(vec3 p3){
          p3 = fract(p3 * 0.1031);
          p3 += dot(p3, p3.zyx + 31.32);
          return fract((p3.x + p3.y) * p3.z);
        }
        float _vn3(vec3 x){
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(_h31(i), _h31(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(_h31(i + vec3(0.0, 1.0, 0.0)), _h31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(_h31(i + vec3(0.0, 0.0, 1.0)), _h31(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(_h31(i + vec3(0.0, 1.0, 1.0)), _h31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
            f.z
          );
        }
        float _vn3Soft(vec3 x){ return _vn3(x); }
        float _vnV(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y); }

        /* ====== STYLE 02 GOLDEN DECK + LIVING WIND PHYSICS + PROCEDURAL HUJAN/BADAI MORPHOLOGY ====== */
        float sph(vec3 p, vec3 c, float r){ return length(p - c) - r; }
        float smin(float a, float b, float k){ k *= 0.55; float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
        float hgN(float c, float g){ return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 0.04), 1.5); }
        vec2 boxHit(vec3 ro, vec3 rd, vec3 a, vec3 b){
          vec3 safeRd = vec3(
            abs(rd.x) < 1e-6 ? 1e-6 : rd.x,
            abs(rd.y) < 1e-6 ? 1e-6 : rd.y,
            abs(rd.z) < 1e-6 ? 1e-6 : rd.z
          );
          vec3 inv = 1.0 / safeRd, t0 = (a - ro) * inv, t1 = (b - ro) * inv;
          vec3 tm = min(t0, t1), tM = max(t0, t1);
          return vec2(max(max(tm.x, tm.y), tm.z), min(min(tM.x, tM.y), tM.z));
        }

        void cloudBounds(float ws, vec4 mg, out vec3 bMin, out vec3 bMax){
          /* AABB dinamis: rapat di Cerah/Hujan, cukup lebar untuk monster sweeping supercell anvil saat Badai tanpa clipping! */
          float hx = mix(42.0, 50.0, ws);
          float hz = mix(30.0, 34.0, ws);
          bMin = vec3(-hx, 0.6, -hz);
          bMax = vec3( hx, mix(34.0, 46.0, ws), hz);
          float mgK = smoothstep(0.04, 0.72, mg.w) * smoothstep(0.08, 0.72, ws);
          if (mgK > 0.01) {
            vec3 mExt = clamp(mg.xyz, vec3(-40.0, -8.0, -32.0), vec3(40.0, 12.0, 32.0)) * (0.72 * mgK);
            float mPad = mix(5.0, 14.0, mgK);
            bMin = min(bMin, max(vec3(-56.0, 0.6, -40.0), mExt - vec3(mPad, 6.0, mPad)));
            bMax = max(bMax, min(vec3( 56.0, 48.0, 40.0), mExt + vec3(mPad, 18.0, mPad)));
          }
        }

        float shape0(vec3 p){
          vec3 q = vec3((p.x / _gAsp) * _gMir, p.y, p.z * sqrt(_gAsp));
          float wsMorph = smoothstep(0.0, 0.94, _gWS);

          /* A) STYLE 02 GOLDEN DECK (fondasi solid Cerah & Hujan -> tetap padat utuh selama pertumbuhan badai!) */
          float dDeck = 1e3;
          if (wsMorph < 0.99) {
            for (int i = 0; i < 7; i++) {
              vec3 c = texelFetch(uLobeTex, ivec2(i * 2, _gIdx), 0).xyz;
              vec3 invR = texelFetch(uLobeTex, ivec2(i * 2 + 1, _gIdx), 0).xyz;
              dDeck = smin(dDeck, (length((q - c) * invR) - 1.0) * 2.8, 3.2);
            }
            vec4 t0 = texelFetch(uLobeTex, ivec2(14, _gIdx), 0);
            vec4 t1 = texelFetch(uLobeTex, ivec2(15, _gIdx), 0);
            vec4 t2 = texelFetch(uLobeTex, ivec2(16, _gIdx), 0);
            vec4 t3 = texelFetch(uLobeTex, ivec2(17, _gIdx), 0);
            dDeck = smin(dDeck, sph(q, t0.xyz, t0.w), 3.2);
            dDeck = smin(dDeck, sph(q, t1.xyz, t1.w), 3.6);
            dDeck = smin(dDeck, sph(q, t2.xyz, t2.w), 3.2);
            dDeck = smin(dDeck, sph(q, t3.xyz, t3.w), 2.8);
          }

          /* B) CUMULONIMBUS SUPERCELL / HEAVY ANVIL (dasar hujan tebal + menara konvektif kembang kol berotot + anvil lebar tebal + mammatus padat!) */
          float dAnvil = dDeck;
          if (wsMorph > 0.01) {
            vec4 a0 = texelFetch(uLobeTex, ivec2(23, _gIdx), 0);
            vec4 a1 = texelFetch(uLobeTex, ivec2(24, _gIdx), 0);
            vec4 a2 = texelFetch(uLobeTex, ivec2(25, _gIdx), 0);
            dAnvil = sph(q, a0.xyz, a0.w);
            dAnvil = smin(dAnvil, sph(q, a1.xyz, a1.w), 3.8);
            dAnvil = smin(dAnvil, sph(q, a2.xyz, a2.w), 3.6);
            vec3 anvC = texelFetch(uLobeTex, ivec2(26, _gIdx), 0).xyz;
            vec3 anvInvR = texelFetch(uLobeTex, ivec2(27, _gIdx), 0).xyz;
            dAnvil = smin(dAnvil, (length((q - anvC) * anvInvR) - 1.0) * 3.8, 3.8);
            for (int m = 0; m < 6; m++) {
              vec4 mm = texelFetch(uLobeTex, ivec2(28 + m, _gIdx), 0);
              dAnvil = smin(dAnvil, sph(q, mm.xyz, mm.w), 2.8);
            }
            vec4 fl0 = texelFetch(uLobeTex, ivec2(34, _gIdx), 0);
            vec4 fl1 = texelFetch(uLobeTex, ivec2(35, _gIdx), 0);
            dAnvil = smin(dAnvil, sph(q, fl0.xyz, fl0.w), 3.4);
            dAnvil = smin(dAnvil, sph(q, fl1.xyz, fl1.w), 3.4);
            vec3 apC = texelFetch(uLobeTex, ivec2(36, _gIdx), 0).xyz;
            vec3 apInvR = texelFetch(uLobeTex, ivec2(37, _gIdx), 0).xyz;
            dAnvil = smin(dAnvil, (length((q - apC) * apInvR) - 1.0) * 3.6, 3.6);
            vec4 shL = texelFetch(uLobeTex, ivec2(38, _gIdx), 0);
            if (shL.w > 0.0) {
              dAnvil = smin(dAnvil, sph(q, shL.xyz, shL.w), 3.4);
            }
          }

          /* Additive convective growth morph: menara & anvil tumbuh keluar dari dasar cumulus -> NOL kempis/kopong di tengah transisi! */
          float d;
          if (wsMorph >= 0.99) {
            d = dAnvil;
          } else if (wsMorph <= 0.01) {
            d = dDeck;
          } else {
            float dGrow = smin(dDeck, dAnvil + (1.0 - wsMorph) * 14.0, 3.8);
            d = mix(dGrow, dAnvil, smoothstep(0.55, 1.0, wsMorph));
          }

          /* 5) INTERPLAY PENGGABUNGAN AWAN (Badai Coalescence): kondensasi jembatan 2-lapis mulus */
          if (_gMerge.w > 0.02 && _gWS > 0.08) {
            vec3 mQ = vec3((_gMerge.x / _gAsp) * _gMir, _gMerge.y, _gMerge.z * sqrt(_gAsp));
            float mLen = length(mQ.xz);
            if (mLen > 0.5 && mLen < 38.0) {
              float mStr = smoothstep(0.04, 0.72, _gMerge.w) * smoothstep(0.10, 0.78, _gWS);
              if (mStr > 0.005) {
                vec3 midBase = mQ * 0.44 + vec3(0.0, 6.4, 0.0);
                vec3 midAnv  = mQ * 0.50 + vec3(0.0, 21.2, 0.0);
                float dMB = sph(q, midBase, 5.2) + (1.0 - mStr) * 13.0;
                float dMA = (length((q - midAnv) / vec3(10.8, 3.4, 6.8)) - 1.0) * 3.4 + (1.0 - mStr) * 15.0;
                d = smin(d, dMB, 4.0);
                d = smin(d, dMA, 3.8);
              }
            }
          }
          /* Dasar kondensasi rata halus persis Style 02 / Cumulonimbus */
          return -smin(-d, p.y - _gSwayC.w, 1.65);
        }

        float ptrOp(float d, vec3 p, vec4 c){
          if (c.w < 0.02) return d;
          /* Mode 0 = Pull lobe, Mode 1 = Part / Carve (lebih ramping & presisi untuk pointerSize 4.5 + klik interaktif!) */
          if (uClDynP.z < 0.5) return smin(d, length(p - c.xyz) - (0.2 + uClDynP.y * 0.46 * c.w), 2.8);
          float dCarve = length((p - c.xyz) * vec3(1.0, 0.46, 1.0)) - (0.78 + uClDynP.y * 0.62 * c.w);
          return -smin(-d, dCarve, 2.5);
        }

        float shapeD(vec3 p){
          vec3 s = p;
          /* Wind shear progresif berbasis ketinggian: subuh tenang tegak, angin laut siang condong lembut, badai menyapu puncak & anvil jauh ke downwind! */
          float hFrac = clamp((p.y - 4.2) / 14.0, 0.0, 1.65);
          float wForce = clamp(uClWindV.z, 0.0, 1.45);
          s.xz -= _gWDirL.xz * (hFrac * hFrac * wForce * 1.75 * _gSwayC.z);
          float swayK = uClDynP.x * _gSwAmp * smoothstep(0.0, 0.38, hFrac);
          float sy = s.y * (0.24 * _gSwFreq);
          float swA = sin(sy + _gSwPh * 0.65 + _gSd * 2.3) * swayK;
          float swB = cos(sy * 0.86 + _gSwPh * 0.48 + _gSd * 1.7) * swayK * 0.60;
          s.x += swA * _gSwayC.x - swB * _gSwayC.y;
          s.z += swA * _gSwayC.y + swB * _gSwayC.x;
          s.y = 4.2 + (s.y - 4.2) * _gSq;
          float lip = clamp(min(_gAsp, 1.0 / sqrt(_gAsp)), 0.86, 1.0);
          float d = shape0(s) * (0.82 * lip);
          if (_gHasPtr > 0 && uClDynP.z > -0.5) {
            d = ptrOp(d, p, _gPtr);
            for (int k = 0; k < 8; k++) d = ptrOp(d, p, _gTr[k]);
          }
          return d;
        }

        /* Sculptural billowing detail folds + physical evaporation erosion (_gEvap):
           DOMAIN NOISE TERKUNCI KE _gSd KONSTAN (HAPUS mix(_gSd, _gStSd, _gWS) yang dulu bikin noise nge-blender 1300x kecepatan angin!) */
        float fullD(vec3 p, float d){
          vec3 q = p - _gWOff + _gSd * 17.0;
          float turbAmp = uClShapeP.w * mix(3.6, 4.1, _gWS);
          if (uClNoiseOn > 0.5) {
            vec3 w3 = texture(uClNoise3D, q * (0.12 / 8.0) + vec3(0.16, 0.89, 0.46)).rgb;
            q += (w3 - 0.5) * turbAmp;
          } else {
            q += (vec3(_vn3(q * 0.12 + 1.3), _vn3(q * 0.12 + 7.1), _vn3(q * 0.12 + 3.7)) - 0.5) * turbAmp;
          }
          vec3 q0 = vec3(q.x * 0.80 + q.z * 0.60, q.y, -q.x * 0.60 + q.z * 0.80);
          vec3 q1 = vec3(q.x * 0.60 - q.y * 0.48 + q.z * 0.64, q.x * 0.48 + q.y * 0.80 + q.z * 0.36, q.z * 0.68);
          /* Smooth C1 analytic primary/secondary cauliflower billows + true 1.55 high-freq wisp detail (zero 8-bit voxel blobbiness!) */
          float n0 = _vn3(q0 * 0.28);
          float n1 = _vn3(q1 * 0.68 + vec3(7.1, 3.3, 5.7));
          float n2 = uClNoiseOn > 0.5 ? texture(uClNoise3D, q * (1.55 / 8.0) + vec3(0.71, 0.43, 0.19)).b : _vn3(q * 1.55 + 3.0);
          float folds = 0.86 * abs(2.0 * n0 - 1.0) + 0.36 * abs(2.0 * n1 - 1.0) + 0.08 * abs(2.0 * n2 - 1.0);
          /* Erosi evaporasi alami saat awan menghilang: tepi luar & celah tipis larut jadi sulur kabut sebelum inti padam! */
          float evapErode = _gEvap > 0.005 ? _gEvap * (1.35 + 3.4 * (1.0 - n0)) : 0.0;
          return d - _gDet * (folds - mix(0.24, 0.34, _gWS)) + evapErode;
        }

        float segDist(vec3 p, vec3 a, vec3 b){
          vec3 ba = b - a;
          float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
          return length((p - a) - ba * h);
        }

        float densLite(vec3 p){
          vec3 sp = (p - _gWOff * 0.35) * 0.35;
          float nL = uClNoiseOn > 0.5 ? texture(uClNoise3D, sp * (1.0 / 8.0)).r : _vn3(sp);
          return clamp(-shapeD(p) / 3.0 + 0.35, 0.0, 1.0) * (0.6 + 0.8 * nL) * 2.5;
        }

        vec3 rotToLocal(vec3 v, float ca, float sa){
          return vec3(v.x * ca + v.z * sa, v.y, -v.x * sa + v.z * ca);
        }

        void marchOneCloud(
          vec3 ro, vec3 rd, float tScene,
          int cloudIdx, vec4 c, vec4 meta, vec4 st, vec4 anim, vec4 mergeInfo, vec4 extraInfo,
          vec3 trueL, float jC,
          inout vec3 acc, inout float T
        ){
          if (T < 0.03) return;
          _gIdx = cloudIdx;
          _gSwayC = texelFetch(uLobeTex, ivec2(39, cloudIdx), 0);
          float baseY = meta.x, ca = meta.z, sa = meta.w;
          float s = max(c.z / 18.0, 1.0);
          _gSd = meta.y;
          _gWR = st.x;
          _gWS = st.y;
          _gAlpha = st.z;
          _gMir = st.w < 0.0 ? -1.0 : 1.0;
          _gAsp = clamp(abs(st.w), 0.72, 1.28);
          /* Bentuk prosedural unik per awan + evaporasi fisik (_gEvap dari texel 41.x) */
          vec4 clSh = texelFetch(uLobeTex, ivec2(40, cloudIdx), 0);
          vec4 clEv = texelFetch(uLobeTex, ivec2(41, cloudIdx), 0);
          _gSq = clamp(clSh.x, 0.65, 2.55);
          _gDens = clamp(clSh.y, 0.10, 2.80);
          _gEdge = clamp(clSh.z, 0.40, 2.95);
          _gDet = clamp(clSh.w, 0.20, 1.48);
          _gEvap = clamp(clEv.x, 0.0, 1.0);
          _gSwAmp = clamp(extraInfo.y, 0.35, 1.85);
          _gSwFreq = clamp(extraInfo.z, 0.65, 1.55);
          _gStSd = extraInfo.w;
          _gSwPh = anim.w;
          _gMerge = mergeInfo;

          vec3 O = vec3(c.x, baseY, c.y);
          vec3 roL = rotToLocal(ro - O, ca, sa) / s + vec3(0.0, 4.2, 0.0);
          vec3 rdL = rotToLocal(rd, ca, sa);
          vec3 lL  = rotToLocal(trueL, ca, sa);
          _gWDirL  = rotToLocal(vec3(uClWindV.x, 0.0, uClWindV.y), ca, sa);
          _gWOff   = rotToLocal(vec3(anim.x, 0.0, anim.y), ca, sa) + vec3(0.0, anim.z, 0.0);

          vec3 bMin, bMax;
          cloudBounds(_gWS, _gMerge, bMin, bMax);
          vec2 hit = boxHit(roL, rdL, bMin, bMax);
          float tSceneL = tScene / s;
          float tStart = max(hit.x, 0.0);
          float tEnd = min(hit.y, tSceneL);
          if (tEnd <= tStart + 0.1) return;

          /* Transform active pointer + 8 trail stamps ONCE per hit cloud (skip completely if pointer is far!) */
          _gHasPtr = 0;
          _gPtr = vec4(0.0);
          if (uClDynP.z > -0.5) {
            vec3 pl0 = rotToLocal(uClPtr.xyz - O, ca, sa) / s + vec3(0.0, 4.2, 0.0);
            pl0.y = clamp(pl0.y, 6.2, mix(11.8, 17.5, _gWS));
            if (uClPtr.w > 0.02 && abs(pl0.x) < 42.0 && abs(pl0.z) < 32.0) {
              _gPtr = vec4(pl0, uClPtr.w);
              _gHasPtr = 1;
            }
            for (int k = 0; k < 8; k++) {
              vec4 ts = uClTrail[k];
              if (ts.w > 0.02) {
                vec3 tl = rotToLocal(ts.xyz - O, ca, sa) / s + vec3(0.0, 4.2, 0.0);
                tl.y = clamp(tl.y, 6.2, mix(11.8, 17.5, _gWS));
                if (abs(tl.x) < 42.0 && abs(tl.z) < 32.0) {
                  _gTr[k] = vec4(tl, ts.w);
                  _gHasPtr = 1;
                } else {
                  _gTr[k] = vec4(0.0);
                }
              } else {
                _gTr[k] = vec4(0.0);
              }
            }
          }

          /* Kerapatan & Palet Fisik:
             - Awan Hujan (_gWR / uOvercastK): onset cepat (smoothstep 0.04..0.62) -> puncak abu-perak dingin mendung & perut slate basah gelap kontras lawan Cerah!
             - Awan Badai (_gWS): Cumulonimbus padat tinggi (effDens 2.0x+), perut charcoal-gunmetal berat & puncak perak kontras! */
          float ovCloud  = clamp(max(_gWR, uOvercastK * 0.78), 0.0, 1.0);
          float rainDark = smoothstep(0.04, 0.62, ovCloud);
          float rainOnly = clamp(rainDark * (1.0 - _gWS * 0.78), 0.0, 1.0);
          float heavyWx  = clamp(max(rainDark * 0.90, _gWS), 0.0, 1.0);
          float effDens  = _gDens * (1.0 + 0.48 * rainDark + 0.88 * _gWS);

          vec3 greyL  = vec3(dot(uClLCol, vec3(0.299, 0.587, 0.114)));
          vec3 greyAT = vec3(dot(uClAmbT, vec3(0.299, 0.587, 0.114)));
          vec3 greyAB = vec3(dot(uClAmbB, vec3(0.299, 0.587, 0.114)));
          /* Awan Hujan Deras Jakarta -> puncak abu-perak dingin mendung (0.37..0.43), perut slate gelap sarat air (0.16..0.21)! */
          vec3 rainLCol = mix(uClLCol, greyL  * vec3(0.37, 0.39, 0.43), rainOnly * (1.0 - uNight * 0.55) * 0.96);
          vec3 rainAT   = mix(uClAmbT, greyAT * vec3(0.35, 0.38, 0.43), rainOnly * (1.0 - uNight * 0.55) * 0.96);
          vec3 rainAB   = mix(uClAmbB, greyAB * vec3(0.16, 0.18, 0.22), rainOnly * (1.0 - uNight * 0.55) * 0.98);
          /* Awan Badai -> puncak perak-abu terang kena matahari kontras tajam lawan perut charcoal-gunmetal gelap! */
          vec3 stLMul  = mix(vec3(0.74, 0.77, 0.82), vec3(0.92, 1.04, 1.30), uNight);
          vec3 stATMul = mix(vec3(0.46, 0.50, 0.56), vec3(0.88, 1.00, 1.24), uNight);
          vec3 stABMul = mix(vec3(0.15, 0.17, 0.21), vec3(0.88, 0.82, 0.78), uNight);
          vec3 lCol  = mix(rainLCol, greyL  * stLMul,  _gWS * (1.0 - uNight * 0.65)) * mix(vec3(1.0), stLMul,  _gWS * uNight * 0.65);
          vec3 ambT  = mix(rainAT,   greyAT * stATMul, _gWS * (1.0 - uNight * 0.65)) * mix(vec3(1.0), stATMul, _gWS * uNight * 0.65);
          vec3 ambB  = mix(rainAB,   greyAB * stABMul, _gWS * (1.0 - uNight * 0.65)) * mix(vec3(1.0), stABMul, _gWS * uNight * 0.65);
          vec3 greyHz = vec3(dot(uClHazeCol, vec3(0.299, 0.587, 0.114)));
          vec3 hazeC = mix(uClHazeCol, greyHz * vec3(0.40, 0.43, 0.48), heavyWx * (1.0 - uNight * 0.55));

          float cosA = dot(rdL, lL);
          float ph = mix(hgN(cosA, -0.2), hgN(cosA, 0.62), mix(0.40, 0.48, uNight));
          float celLow = 1.0 - smoothstep(0.10, 0.68, trueL.y);
          vec2 lHor = normalize(lL.xz + vec2(1e-5, 0.0));

          /* Kanal Petir Volumetrik 3D: dari mahkota anvil (flashA) turun ke titik keluar perut awan (flashB)! */
          vec3 flashA  = uFlash  > 0.01 ? (rotToLocal(uFlashPos  - O, ca, sa) / s + vec3(0.0, 4.2, 0.0)) : vec3(0.0);
          vec3 flashB  = uFlash  > 0.01 ? (rotToLocal(uFlashEnd  - O, ca, sa) / s + vec3(0.0, 4.2, 0.0)) : vec3(0.0);
          vec3 flash2L = uFlash2 > 0.01 ? (rotToLocal(uFlash2Pos - O, ca, sa) / s + vec3(0.0, 4.2, 0.0)) : vec3(0.0);
          float cityGlow = 0.0;
          if (uNight > 0.04) {
            vec2 suvC = clamp((c.xy - uMapXf.xy) / max(uMapXf.zw, vec2(1.0)), 0.0, 1.0);
            cityGlow = texture2D(uLampTex, suvC).r;
          }

          /* Exposure awan konsisten: Cerah siang 0.92, Hujan deras mendung ~0.52, Badai siang ~0.62 (puncak terang, perut tetap gelap!), Malam 0.30..0.50 */
          float wxExpMul = mix(1.0, mix(0.52, 0.62, _gWS), heavyWx * (1.0 - uNight * 0.62));
          float clExp = mix(0.92, clamp(uClLightP.z, 0.30, 0.50), uNight) * wxExpMul;

          /* 2-Phase Adaptive Surface March: fast empty-air skip + 1-step surface bisection + fine interior crust step
             -> eliminates horizontal pancake slicing completely while keeping total shaded steps lean! */
          float rayLen = tEnd - tStart;
          float baseStep = mix(0.76, 0.58, smoothstep(0.35, 1.0, uZoom));
          float coarseStep = max(baseStep, rayLen / max(uClSteps * 0.90, 22.0));
          float fineStep = min(coarseStep, mix(0.76, 0.60, smoothstep(0.35, 1.0, uZoom)));
          float effEdge = mix(_gEdge, clamp(_gEdge * 0.92, 1.08, 1.64), _gWS) * (1.0 + _gEvap * 0.45);
          float extK = mix(0.74, 1.14, _gWS) * (1.0 + 0.24 * rainOnly);
          float t = tStart + jC * fineStep;
          bool inCloud = false;
          float prevStep = coarseStep;
          int maxSteps = int(clamp(uClSteps + _gWS * 10.0, 24.0, 48.0));
          for (int i = 0; i < 48; i++) {
            if (i >= maxSteps || t > tEnd || T < 0.04) break;
            vec3 p = roL + rdL * t;
            float cd = shapeD(p);
            if (cd > 2.8) {
              inCloud = false;
              float ds = max(cd * 0.82, coarseStep * 1.25);
              t += ds;
              prevStep = ds;
              continue;
            }
            float d = fullD(p, cd);
            float nEdge = uClNoiseOn > 0.5 ? texture(uClNoise3D, p * (0.09 / 8.0)).g : _vn3(p * 0.09);
            float w = mix(0.58, 1.95, nEdge) * effEdge;
            vec3 bDist = min(p - bMin, bMax - p);
            float boxFade = smoothstep(0.0, 3.0, min(bDist.x, min(bDist.y, bDist.z)));
            float dens = pow(clamp(-d / max(w, 0.08), 0.0, 1.0), mix(1.04, 1.14, _gWS)) * mix(3.35, 4.35, _gWS) * effDens * boxFade;
            if (dens > 0.02) {
              if (!inCloud && prevStep > fineStep * 1.18) {
                t = max(tStart, t - min(prevStep * 0.50, coarseStep * 0.70));
                inCloud = true;
                prevStep = fineStep;
                continue;
              }
              inCloud = true;
              /* Crisp directional normal at 0.95 + combined near/deep sun self-shadow (sculpted cauliflower depth at 2-3x shapeD!) */
              vec3 pl = p + lL * 0.95;
              float cdL = shapeD(pl);
              float ndl = clamp((cdL - cd) / 0.95, -1.0, 1.0);
              float diff = pow(clamp(ndl * 0.55 + 0.45, 0.0, 1.0), 1.55);
              float nNearL = uClNoiseOn > 0.5 ? texture(uClNoise3D, (pl - _gWOff * 0.35) * (0.35 / 8.0)).r : _vn3((pl - _gWOff * 0.35) * 0.35);
              float dNearL = clamp(-cdL / 3.0 + 0.35, 0.0, 1.0) * (0.6 + 0.8 * nNearL) * 2.5;
              float dDeep1 = densLite(p + lL * 2.45);
              float L;
              if (uClShSteps >= 1.5) {
                L = (dNearL * 0.35 + dDeep1 * 0.85 + densLite(p + lL * 4.8)) * 1.72;
              } else {
                L = dNearL * 0.75 + dDeep1 * 3.05;
              }
              /* Self-shadow & absorption fisik kuat pada awan hujan & badai -> perut hujan gelap dramatis, puncak anvil tetap bercahaya perak! */
              float shadow = exp(-L * mix(0.55, 1.02, heavyWx) * min(effDens, 3.0));
              float multiScat = (0.36 * exp(-L * 0.22) + 0.14 * exp(-L * 0.08)) * mix(1.0, 0.34, heavyWx);
              float pw = 1.0 - exp(-dens * 2.5);
              float h01 = smoothstep(4.0, mix(15.0, 22.5, _gWS), p.y);
              /* Analytic smooth C1 noise untuk crease (zero 8-bit voxel artifacts!) */
              float nCr = _vn3((p - _gWOff) * 0.26);
              float crease = smoothstep(0.06, 0.62, abs(2.0 * nCr - 1.0));
              float baseAO = mix(0.62, mix(0.28, 0.20, _gWS), heavyWx);
              float ao = (1.0 - mix(0.30, 0.52, heavyWx) * clamp(-d / 5.5, 0.0, 1.0)) * mix(baseAO, 1.0, smoothstep(4.0, 14.5, p.y)) * mix(0.74, 1.0, crease);
              float pRad = length(p.xz);
              float azDot = dot(p.xz / max(pRad, 2.5), lHor) * smoothstep(1.2, 10.5, pRad);
              float azFace = clamp(azDot * 0.5 + 0.5, 0.0, 1.0);
              vec3 azAmbTint = mix(
                mix(vec3(0.76, 0.85, 1.04), vec3(1.16, 1.07, 0.94), azFace),
                mix(vec3(0.66, 0.74, 0.92), vec3(1.24, 1.36, 1.62), azFace),
                uNight
              );
              /* Matikan suntikan tint biru/warm pada awan hujan/badai agar tetap slate-gray bersih! */
              float azTintW = (0.48 + 0.52 * celLow) * (1.0 - heavyWx * 0.72 * (1.0 - uNight * 0.5));
              vec3 amb = mix(ambB, ambT, h01) * ao * mix(vec3(1.0), azAmbTint, azTintW) + hazeC * mix(0.16, 0.08, heavyWx) * (1.0 - h01);
              float edgeThin = smoothstep(-2.4, -0.05, d) * (1.0 - pw * 0.65);
              float azRim = smoothstep(0.36, 0.96, azFace) * edgeThin * (0.40 + 0.85 * celLow) * (0.35 + 0.65 * shadow);
              float dirMod = mix(0.72, 1.24, azFace);
              float rainSheen = mix(1.0, 0.36, heavyWx);
              vec3 S = lCol * (shadow * (diff * 1.05 * dirMod + ph * 0.52 * rainSheen * (0.6 + 0.8 * pw)) + multiScat + azRim * 0.78 * rainSheen) + amb;
              if (uNight > 0.04) {
                S += vec3(0.95, 0.56, 0.24) * (0.14 + 0.85 * cityGlow) * (1.0 - h01 * 0.72) * uNight * (0.55 + 0.45 * ovCloud + 0.65 * _gWS);
              }
              /* Terapkan exposure awan SEBELUM volumetric internal lightning agar kilatan memancar tajam dari dalam di Pagi/Siang/Sore/Malam! */
              S *= clExp;
              if (uFlash > 0.01) {
                /* Volumetric In-Cloud Lightning 3-Lapis Halus (silky backlit translucency, nol pola voxel kotak!): */
                float dSeg = segDist(p, flashA, flashB);
                float dExit = length(p - flashB);
                float optBacklit = smoothstep(-5.2, -0.2, d) * (0.55 + 0.45 * crease);
                float coreCh = exp(-dSeg * 0.26);
                float sheetG = exp(-dSeg * max(uFlashP.x, 0.032));
                float exitG  = exp(-dExit * 0.15) * (1.0 - h01 * 0.65);
                float stVis  = (0.42 + 0.58 * _gWS) * mix(1.02, 1.48, uNight);
                vec3 vFlash = uFlashCoreCol * (coreCh * 2.10 + exitG * 1.45)
                            + uFlashCol * sheetG * (0.95 + 1.35 * optBacklit) * (1.12 - h01 * 0.42);
                S += vFlash * uFlash * stVis;
              }
              if (uFlash2 > 0.01) {
                float d2 = length(p - flash2L);
                float optBacklit2 = smoothstep(-5.2, -0.2, d) * (0.55 + 0.45 * crease);
                float fGlow2 = exp(-d2 * max(uFlash2P.x, 0.032));
                S += uFlash2Col * uFlash2 * fGlow2 * (0.92 + 1.15 * optBacklit2) * (1.08 - h01 * 0.45) * (0.40 + 0.60 * _gWS) * mix(0.90, 1.42, uNight);
              }
              float dFade = smoothstep(0.0, 2.2, tSceneL - t);
              float a = (1.0 - exp(-dens * fineStep * extK)) * dFade * _gAlpha;
              acc += T * a * S;
              T *= 1.0 - a;
              t += fineStep;
              prevStep = fineStep;
            } else {
              /* Release inCloud once clear of cloud surface so rays passing under a storm anvil sprint across the air gap to hit the lower rain shelf & coalescence bridge! */
              if (d > 0.35) inCloud = false;
              float ds = inCloud ? (fineStep * 1.15) : clamp(d * 0.72 + fineStep * 0.65, fineStep, coarseStep);
              t += ds;
              prevStep = ds;
            }
          }
        }

        void main(){
          float sceneD = texture2D(tDepth, vUv).r;
          if (uOpacity < 0.004 && uVeilK < 0.01 && uRainOn < 0.02) { gl_FragColor = vec4(0.0); return; }

          vec3 ro = _wfd(vUv, mix(0.0, 1.0, uRevZ));
          vec3 pMidW = _wfd(vUv, 0.5);
          vec3 rd = normalize(pMidW - ro);
          bool hitSc = uRevZ > 0.5 ? (sceneD > 0.00004) : (sceneD < 0.9992);
          vec3 Pg = hitSc ? _wfd(vUv, sceneD) : vec3(0.0);
          float tScene = hitSc ? length(Pg - ro) : 1e6;

          vec3 trueL = normalize(uClSun);
          float fwd = max(dot(rd, trueL), 0.0);
          float fwd2 = fwd * fwd, fwd3 = fwd2 * fwd, fwd4 = fwd2 * fwd2;
          float lowSun = (1.0 - smoothstep(-0.02, 0.48, uSunTrue.y)) * smoothstep(-0.14, 0.01, uSunTrue.y);
          float lowMoon = (1.0 - smoothstep(-0.02, 0.52, uMoonTrue.y)) * smoothstep(-0.14, 0.02, uMoonTrue.y) * uNight;
          /* Post-TAA static blue-noise-like IGN (0 temporal speckle/boiling; dihaluskan oleh bilateral upsample di blitMat!) */
          float jC = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

          /* ================= 1) AWAN VOLUMETRIK STYLE 02 + CUMULONIMBUS (ELLIPSOID CULL + 8-SLOT CENTER-DEPTH SORT -> NOL EVICTION & NOL GARIS POTONG!) ================= */
          vec3 cumCol = vec3(0.0);
          float cumAlpha = 0.0;
          if (uCumOn > 0.5 && uOpacity > 0.004) {
            int hIdx[8];
            float hT[8];
            int nHit = 0;

            for (int i = 0; i < 12; i++) {
              vec4 c = uCl[i];
              vec4 st = uClState[i];
              if (c.z < 1.0 || st.z < 0.01) continue;
              vec4 meta = uClMeta[i];
              vec4 mg = uClMerge[i];
              float s = max(c.z / 18.0, 1.0);
              vec3 O = vec3(c.x, meta.x, c.y);
              vec3 roL = rotToLocal(ro - O, meta.z, meta.w) / s + vec3(0.0, 4.2, 0.0);
              vec3 rdL = rotToLocal(rd, meta.z, meta.w);
              vec3 hbMin, hbMax;
              cloudBounds(st.y, mg, hbMin, hbMax);
              vec2 hit = boxHit(roL, rdL, hbMin, hbMax);
              float tEnter = max(hit.x, 0.0) * s;
              float tExit  = min(hit.y * s, tScene);
              if (tExit > tEnter + 0.5) {
                /* Tolak sudut kosong AABB lewat uji elipsoid ketat (buang >45% sudut hampa tanpa memotong awan asli!) */
                vec3 eCen = 0.5 * (hbMin + hbMax);
                vec3 eInv = 1.0 / max(0.5 * (hbMax - hbMin), vec3(1.0));
                vec3 eo = (roL - eCen) * eInv;
                vec3 ed = rdL * eInv;
                float eb = dot(eo, ed);
                float ea = max(dot(ed, ed), 1e-6);
                float eMinD2 = dot(eo, eo) - (eb * eb) / ea;
                if (eMinD2 > 1.08) continue;

                vec3 cMid = vec3(c.x, meta.x + mix(6.5, 11.0, st.y) * s, c.y);
                float tSort = dot(cMid - ro, rd);
                /* Insertion sort ke 8 slot (nol eviction saat 5-8 awan berdekatan, early-out otomatis lewat T <= 0.03!) */
                if (nHit < 8) {
                  int pos = nHit;
                  for (int k = 7; k >= 0; k--) {
                    if (k < nHit && tSort < hT[k]) {
                      hT[k + 1] = hT[k];
                      hIdx[k + 1] = hIdx[k];
                      pos = k;
                    }
                  }
                  hT[pos] = tSort;
                  hIdx[pos] = i;
                  nHit++;
                } else if (tSort < hT[7]) {
                  int pos = 7;
                  for (int k = 6; k >= 0; k--) {
                    if (tSort < hT[k]) {
                      hT[k + 1] = hT[k];
                      hIdx[k + 1] = hIdx[k];
                      pos = k;
                    }
                  }
                  hT[pos] = tSort;
                  hIdx[pos] = i;
                }
              }
            }

            if (nHit > 0) {
              float T = 1.0;
              vec3 acc = vec3(0.0);
              /* Count only clouds that actually absorb light (never waste a slot on empty AABB corners -> ZERO clipped merging storm clouds!) */
              int maxDrawn = int(clamp(max(uClMaxHit, 3.0), 3.0, 6.0));
              int drawn = 0;
              for (int ci = 0; ci < 8; ci++) {
                if (ci >= nHit || drawn >= maxDrawn || T <= 0.03) break;
                int id = hIdx[ci];
                float prevT = T;
                marchOneCloud(ro, rd, tScene, id, uCl[id], uClMeta[id], uClState[id], uClAnim[id], uClMerge[id], uClExtra[id], trueL, jC, acc, T);
                if (T < prevT - 0.02) drawn++;
              }
              cumAlpha = 1.0 - T;
              if (cumAlpha > 0.002) {
                vec3 pRef = ro + rd * (hT[0] + 60.0);
                float atmK = smoothstep(750.0, 3800.0, length(pRef.xz - uCamXZ)) * clamp(uClLightP.y, 0.0, 2.0);
                vec3 hz = uSkyHorCol * mix(1.10, clamp(uClLightP.z, 0.30, 0.50) * 1.45, uNight);
                acc = mix(acc, hz * cumAlpha, clamp(atmK * 0.36, 0.0, 0.45));
                cumAlpha *= 1.0 - clamp(atmK * 0.18, 0.0, 0.25);
                if (uCDbg > 0.5) acc = vec3(cumAlpha, uClState[hIdx[0]].x, uClState[hIdx[0]].y) * cumAlpha;
                cumCol = acc * uOpacity;
                cumAlpha = clamp(cumAlpha * uOpacity, 0.0, 0.99);
              }
            }
          }

          /* ================= 1B) TIRAI HUJAN VOLUMETRIK 3D (TERKUNCI KETAT 1:1 KE PERUT AWAN, 3D SLAB SOFT-ENVELOPE TANPA POTONGAN DIAGONAL!) ================= */
          vec3 rainVCol = vec3(0.0);
          float rainVA = 0.0;
          if (uRainOn > 0.02 && abs(rd.y) > 0.02) {
            float topMax = uClY + 24.0;
            float taR = (0.0 - ro.y) / rd.y, tbR = (topMax - ro.y) / rd.y;
            float t0R = max(0.0, min(taR, tbR)), t1R = min(tScene, max(taR, tbR));
            if (t1R > t0R + 3.0) {
              vec3 pRefR = ro + rd * (0.5 * (t0R + t1R));
              vec4 hr0 = vec4(0.0), hr1 = vec4(0.0), hr2 = vec4(0.0);
              vec3 ha0 = vec3(1.0, 0.0, 1.0), ha1 = vec3(1.0, 0.0, 1.0), ha2 = vec3(1.0, 0.0, 1.0);
              float hb0 = uClY, hb1 = uClY, hb2 = uClY;
              int nRain = 0;
              for (int i = 0; i < 8; i++) {
                vec4 rc = uRainCell[i];
                if (rc.w < 0.04) continue;
                vec2 dpR = pRefR.xz - rc.xy;
                float rLim = rc.z * 1.90 + 140.0;
                if (dot(dpR, dpR) < rLim * rLim) {
                  float by = uClMeta[i].x - 8.0;
                  vec3 ha = vec3(uClMeta[i].z, uClMeta[i].w, clamp(abs(uClState[i].w), 0.78, 1.24));
                  if (nRain == 0) { hr0 = rc; hb0 = by; ha0 = ha; nRain = 1; }
                  else if (nRain == 1) { hr1 = rc; hb1 = by; ha1 = ha; nRain = 2; }
                  else if (nRain == 2) { hr2 = rc; hb2 = by; ha2 = ha; nRain = 3; break; }
                }
              }
              if (nRain > 0) {
                const int RSTEPS = 10;
                float dtR = (t1R - t0R) / float(RSTEPS);
                float jR = fract(jC + 0.381966);
                vec2 wDirR = normalize(uWind.xy + vec2(1e-4, 0.0));
                float rTrans = 1.0, stPeak = 0.0;
                for (int s = 0; s < RSTEPS; s++) {
                  if (rTrans < 0.08) break;
                  float ts = t0R + (float(s) + jR) * dtR;
                  vec3 p = ro + rd * ts;
                  vec2 dP = min(p.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - p.xz);
                  float slabR = smoothstep(0.0, 145.0, min(dP.x, dP.y));
                  if (slabR < 0.01) continue;
                  float softHit = smoothstep(0.0, 24.0, tScene - ts);
                  float curSwirl = 1.0;
                  vec3 pEff = p;
                  if (uClPtr.w > 0.02) {
                    vec2 dcR = p.xz - uClPtr.xz;
                    float ldR = length(dcR);
                    float prR = max(uClPtrRad, 14.0);
                    float hR = smoothstep(prR * 0.18, prR * 1.10, ldR);
                    pEff.xz += (dcR / max(ldR, 1.0)) * (1.0 - hR) * uClPtr.w * 20.0;
                    curSwirl = mix(1.0, 0.35 + 0.65 * hR, uClPtr.w * 0.72);
                  }
                  float rDens = 0.0, stMax = 0.0;
                  for (int k = 0; k < 3; k++) {
                    if (k >= nRain) break;
                    vec4 rc = k == 0 ? hr0 : (k == 1 ? hr1 : hr2);
                    float topR = k == 0 ? hb0 : (k == 1 ? hb1 : hb2);
                    vec3 ha = k == 0 ? ha0 : (k == 1 ? ha1 : ha2);
                    if (pEff.y > topR + 2.0) continue;
                    float isSt = clamp(max(uStormK, smoothstep(0.95, 1.25, rc.w)), 0.0, 1.0);
                    float fallF = clamp((topR - pEff.y) / max(topR, 1.0), 0.0, 1.0);
                    vec2 adv = wDirR * (fallF * fallF * mix(22.0, 56.0, isSt));
                    float outF = smoothstep(48.0, 0.0, pEff.y);
                    float radEff = rc.z * (0.78 + isSt * 0.12 * outF);
                    vec2 dpE = (pEff.xz - adv) - rc.xy;
                    vec2 dpL = vec2(dpE.x * ha.x + dpE.y * ha.y, -dpE.x * ha.y + dpE.y * ha.x);
                    dpL.x /= ha.z; dpL.y *= sqrt(ha.z);
                    float dCell = length(dpL) / max(radEff, 1.0);
                    if (dCell >= 1.02) continue;
                    float radB = max(1e-4, 1.0 - dCell * 0.94);
                    float radial = mix(radB * sqrt(radB), radB * pow(radB, 0.30), isSt);
                    float topJoin = smoothstep(topR, topR - 58.0, pEff.y);
                    vec3 pSh = vec3((pEff.x - adv.x) * 0.028, pEff.y * 0.0075 + uTime * mix(1.15, 2.45, isSt), (pEff.z - adv.y) * 0.028);
                    float sN0 = uClNoiseOn > 0.5 ? texture(uClNoise3D, pSh * (1.0 / 8.0)).r : _vn3(pSh);
                    float sN1 = uClNoiseOn > 0.5 ? texture(uClNoise3D, (pSh * 2.3 + vec3(7.1, uTime * 1.4, 3.7)) * (1.0 / 8.0)).g : _vn3(pSh * 2.3 + vec3(7.1, uTime * 1.4, 3.7));
                    float sheetN = sN0 * 0.62 + sN1 * 0.38;
                    float gustWave = 1.0 + isSt * 0.48 * sin(dot(pEff.xz, wDirR) * 0.022 - uTime * 3.4 + sheetN * 3.0);
                    float curtain = radial * topJoin * smoothstep(0.24, 0.78, sheetN) * clamp(rc.w, 0.0, 1.30) * gustWave;
                    /* Ground-impact splash mist skirt (0..26m) subtle enough to keep 20m close-up blacks deep & crisp! */
                    float groundSkirt = exp(-max(pEff.y, 0.0) / 24.0) * radial * clamp(rc.w, 0.0, 1.25) * (0.20 + 0.14 * isSt);
                    rDens += (curtain + groundSkirt) * softHit * slabR * mix(0.74, 0.92, isSt) * curSwirl;
                    stMax = max(stMax, isSt);
                  }
                  if (rDens < 0.008) continue;
                  vec3 dayR = mix(mix(uShadeCol * 0.90, uCloudCol * 0.78, 0.36), uShadeCol * vec3(0.44, 0.50, 0.64), stMax);
                  vec3 cR = dayR + uCloudCol * fwd4 * 0.24 * (1.0 - stMax * 0.48) * (1.0 - uNight);
                  if (uNight > 0.04) {
                    vec2 suvR = clamp((p.xz - uMapXf.xy) / max(uMapXf.zw, vec2(1.0)), 0.0, 1.0);
                    float lampR = texture2D(uLampTex, suvR).r * exp(-max(p.y, 0.0) / 58.0);
                    vec3 nightR = vec3(0.18, 0.25, 0.40) * (0.42 + 0.35 * (1.0 - stMax)) + vec3(0.92, 0.54, 0.22) * (0.06 + 0.92 * lampR) * 0.62;
                    cR = mix(cR, nightR, uNight * 0.94);
                  }
                  if (uFlash > 0.01) {
                    cR += uFlashCol * uFlash * exp(-length(p - uFlashPos) / max(uFlashP.z, 180.0)) * mix(0.65, 0.95, uNight);
                  }
                  if (uFlash2 > 0.01) {
                    cR += uFlash2Col * uFlash2 * exp(-length(p - uFlash2Pos) / max(uFlash2P.z, 180.0)) * mix(0.55, 0.85, uNight);
                  }
                  float stepRA = 1.0 - exp(-rDens * dtR * mix(0.0108, 0.0138, stMax));
                  rainVCol += cR * stepRA * rTrans;
                  rTrans *= (1.0 - stepRA);
                  stPeak = max(stPeak, stMax);
                }
                float rainZoomF = mix(1.0, 0.46, smoothstep(1.4, 3.6, uZoom));
                float rawRA = (1.0 - rTrans) * rainZoomF;
                rainVA = min(rawRA, mix(0.42, 0.52, stPeak));
                rainVCol *= rainZoomF * (rainVA / max(rawRA, 1e-4));
              }
            }
          }

          /* Komposit premultiplied eksak untuk Cumulus + Rain (Cirrus/Cirrostratus dirender di blitMat 100% FULL-RES bebas blur & bebas potong!) */
          vec3 atmCol = cumCol + rainVCol * (1.0 - cumAlpha);
          float atmA = clamp(cumAlpha + rainVA * (1.0 - cumAlpha), 0.0, 0.995);
          gl_FragColor = vec4(clamp(atmCol, 0.0, 12.0), clamp(atmA, 0.0, 0.995));
        }`
    });
    this.qCloud = new FullScreenQuad(this.volCloudMat);
    /* FULL-RES COMPOSITE + NATIVE RETINA CIRROSTRATUS/CIRRUS ENGINE (C2 quintic silk FBM, Nyquist fwidth AA, 4 varied morphologies, ZERO slab/cell cutoff!) */
    this.blitNF = new THREE.Vector3(1, 8000, 1);
    this.blitTol = new THREE.Vector2(4, 0);
    /* Half-res Cirrostratus/Cirrus RT (4x fewer pixels; updated on camera motion or 10 Hz when still) */
    this.rtCirrus = new THREE.WebGLRenderTarget(4, 4, {
      type: RT_TYPE, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    });
    this._lastCirT = -1e9;
    this._lastCirCam = '';
    this.cirrusMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        tDepth: { value: sceneDepthTex },
        uTime: U.uTime, uNight: U.uNight, uRevZ: U.uRevZ, uMapXf: U.uMapXf, uClY: U.uClY,
        uClPtr: U.uClPtr, uClPtrRad: U.uClPtrRad, uSkyZenCol: U.uSkyZenCol, uLampTex: U.uLampTex,
        uCloudCol: cloudU.uCloudCol, uSunTrue: cloudU.uSunTrue, uMoonTrue: cloudU.uMoonTrue,
        uTodPhase: cloudU.uTodPhase, uClLightP: cloudU.uClLightP,
        uVeilK: cloudVeilU.uVeilK, uVeilAdv: cloudVeilU.uVeilAdv, uVeilDiurnal: cloudVeilU.uVeilDiurnal,
        uCirP1: cloudVeilU.uCirP1, uCirP2: cloudVeilU.uCirP2,
        uCirLayers: this.volCloudMat.uniforms.uCirLayers,
        uInvProjC: { value: this.invProj }, uCamWorldC: { value: this.camWorld },
        uIsOrthoC: this.volCloudMat.uniforms.uIsOrthoC, uVeilOn: this.volCloudMat.uniforms.uVeilOn
      },
      vertexShader: vs,
      fragmentShader: `
        uniform sampler2D tDepth, uLampTex;
        uniform float uTime, uNight, uRevZ, uClY, uClPtrRad, uVeilK, uVeilDiurnal, uCirLayers, uIsOrthoC, uVeilOn;
        uniform vec2 uVeilAdv;
        uniform vec3 uSkyZenCol, uCloudCol, uSunTrue, uMoonTrue;
        uniform vec4 uMapXf, uClPtr, uTodPhase, uClLightP, uCirP1, uCirP2;
        uniform mat4 uInvProjC, uCamWorldC;
        varying vec2 vUv;

        float _ch12(vec2 p){
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        /* C2 quintic smooth value noise (zero derivative kinks / square grid artifacts!) */
        float _qn2(vec2 p){
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          return mix(
            mix(_ch12(i), _ch12(i + vec2(1.0, 0.0)), u.x),
            mix(_ch12(i + vec2(0.0, 1.0)), _ch12(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float _qn2s(vec2 p){
          return (_qn2(p) - 0.5) * 2.25;
        }
        vec3 _wfdB(vec2 uv, float z){
          float nz = mix(z * 2.0 - 1.0, z, uRevZ);
          vec4 v = uInvProjC * vec4(uv * 2.0 - 1.0, nz, 1.0);
          v /= v.w;
          return (uCamWorldC * v).xyz;
        }
        /* Metric-space band-limited organic silk FBM (physical 2.8:1 wind shear -> ZERO 34:1 contrail barcodes!) */
        float cirrusSilkM(vec2 rpM, vec2 sOff, float tSh, float aa1, float aa2, out vec2 outWarp){
          vec2 pM = vec2(rpM.x * 0.0038, rpM.y * 0.0108) + sOff;
          vec2 w1 = vec2(
            _qn2s(pM * 0.72 + vec2(-tSh * 0.20, 2.7)),
            _qn2s(pM * 0.72 + vec2(4.3 - tSh * 0.16, 9.1))
          );
          outWarp = w1;
          vec2 q = pM + vec2(w1.x * 0.34, w1.y * 0.64);
          float w2 = aa1 > 0.005 ? _qn2s(q * 1.75 + vec2(6.1 - tSh * 0.32, 8.3)) * aa1 : 0.0;
          q += vec2(-w2 * 0.10, w2 * 0.26);
          /* 3 rotated band-limited silk octaves (metric wavelengths ~65m, ~28m, ~14m -> silky smooth at all zooms!) */
          float s0 = clamp(0.5 + 0.5 * _qn2s(vec2(q.x * 0.85 - tSh * 0.26, q.y * 1.45)), 0.0, 1.0);
          vec2 q1 = vec2(q.x * 0.982 - q.y * 0.191, q.x * 0.191 + q.y * 0.982);
          float s1 = aa1 > 0.005 ? clamp(0.5 + 0.5 * _qn2s(vec2(q1.x * 1.85 - tSh * 0.44 + 5.3, q1.y * 3.15 + s0 * 0.92)), 0.0, 1.0) : s0;
          vec2 q2 = vec2(q.x * 0.970 + q.y * 0.242, -q.x * 0.242 + q.y * 0.970);
          float s2 = aa2 > 0.005 ? clamp(0.5 + 0.5 * _qn2s(vec2(q2.x * 3.65 - tSh * 0.68 + 11.7, q2.y * 6.20 + s1 * 0.85)), 0.0, 1.0) : s1;
          float w0 = 0.50, w1w = 0.34 * aa1, w2w = 0.16 * aa2;
          return (s0 * w0 + s1 * w1w + s2 * w2w) / (w0 + w1w + w2w);
        }

        void evalCirrusFull(
          vec2 worldXZ, vec2 adv, float lSeed, vec2 wDir, vec2 sun2D,
          vec2 cellSz, float lenMul, float spdMul, float cycSpd, float curlAmt, float densMul, float pxW, float actCut,
          out float outWisp, out float outRelief, out float outCore
        ){
          vec2 wPerp = vec2(-wDir.y, wDir.x);
          vec2 flowW = worldXZ - adv;
          vec2 pFlow = vec2(dot(flowW, wDir), dot(flowW, wPerp));
          vec2 baseCell = floor(pFlow / cellSz);
          float wSum = 0.0, rAcc = 0.0, cAcc = 0.0;
          for (int ix = -1; ix <= 1; ix++) {
            for (int iz = -1; iz <= 1; iz++) {
              vec2 cid = baseCell + vec2(float(ix), float(iz));
              float hPer = _ch12(cid + vec2(43.3 + lSeed, 29.1));
              float hPh  = _ch12(cid + vec2(59.9, 17.7 + lSeed));
              float period = mix(48.0, 92.0, hPer) / max(cycSpd, 0.12);
              float rawT = uTime / period + hPh;
              float gen = floor(rawT);
              float u = fract(rawT);
              if (u < 0.01 || u > 0.98) continue;

              vec2 gSeed = cid + vec2(gen * 13.7 + lSeed * 3.1, gen * 7.3 - lSeed * 2.3);
              float h1 = _ch12(gSeed + vec2(1.7, 3.1));
              float h2 = _ch12(gSeed + vec2(7.3, 11.9));
              float h3 = _ch12(gSeed + vec2(19.1, 5.7));
              float h4 = _ch12(gSeed + vec2(31.7, 13.3));
              float h5 = _ch12(gSeed + vec2(53.3, 27.1));
              float h6 = _ch12(gSeed + vec2(67.9, 11.3));
              float h7 = _ch12(gSeed + vec2(73.1, 41.3));
              float kind = _ch12(gSeed + vec2(91.7, 23.9));

              /* Ruang bernapas alami (65-75% langit tetap bersih lega -> bukan penuh coretan!) */
              if (h7 < actCut) continue;

              /* Strict 3x3 invariant: jitter <= 0.16*cellSz -> reach 1.34*cellSz -> ZERO cell-boundary clipping! */
              vec2 cPos = (cid + 0.5 + (vec2(h1, h2) - 0.5) * 0.32) * cellSz;
              vec2 dp = pFlow - cPos;
              float ang = (h3 - 0.5) * 0.24;
              float caV = cos(ang), saV = sin(ang);
              vec2 rp = vec2(dp.x * caV - dp.y * saV, dp.x * saV + dp.y * caV);

              /* 4 MORFOLOGI ATMOSFER ALAMI (lebar organik & melengkung -> bukan garis contrail kaku!): */
              float lenH, widH;
              if (kind < 0.36) {
                /* Type 1: Long Sweeping Cirrus Fibratus (sapuan kuas sutra panjang melengkung 0.9..1.65 km) */
                lenH = mix(440.0, 840.0, h6) * lenMul;
                widH = mix(115.0, 205.0, h4);
              } else if (kind < 0.62) {
                /* Type 2: Hooked Cirrus Uncinus (kepala kristal es lembut + ekor mare's tail melengkung) */
                lenH = mix(300.0, 580.0, h6) * lenMul;
                widH = mix(105.0, 185.0, h4);
              } else if (kind < 0.80) {
                /* Type 3: Feathered Cirrus Floccus Wisps (sulur pendek halus berbulu pemecah ritme) */
                lenH = mix(190.0, 360.0, h6) * lenMul;
                widH = mix(95.0, 165.0, h4);
              } else {
                /* Type 4: Broad Cirrostratus Undulatus (selubung sutra lebar transparan beriak lembut) */
                lenH = mix(500.0, 880.0, h6) * lenMul;
                widH = mix(210.0, 330.0, h4);
              }
              float grow = mix(0.60, 1.0, smoothstep(0.01, 0.24, u));
              lenH = min(lenH * grow, cellSz.x * 0.92);
              widH = min(widH, cellSz.y * (kind >= 0.80 ? 0.38 : 0.28));

              float uX = rp.x / max(lenH, 1.0);
              if (abs(uX) > 1.06 || abs(rp.y) > widH * 2.45) continue;

              /* Macro organic jet-stream curvature in METERS (sweeping curves, ZERO ruler-straight contrails!) */
              float curveSign = h5 < 0.5 ? 1.0 : -1.0;
              float curveM = 0.0;
              if (kind < 0.36) {
                curveM = curveSign * curlAmt * widH * (0.64 * sin(uX * 2.10 + h2 * 6.28 + u * 0.45) + 0.32 * cos(uX * 1.05 - h1 * 4.2));
              } else if (kind < 0.62) {
                float tTail = clamp((uX + 0.52) / 1.52, 0.0, 1.0);
                curveM = curveSign * curlAmt * widH * (0.82 * tTail * tTail + 0.16 * sin(tTail * 3.4 + h2 * 6.28));
              } else if (kind < 0.80) {
                curveM = curveSign * curlAmt * widH * (0.36 * sin(uX * 2.5 + h2 * 6.28));
              } else {
                curveM = curveSign * curlAmt * widH * (0.28 * sin(uX * 1.45 + h2 * 6.28));
              }
              vec2 rpC = vec2(rp.x, rp.y - curveM);
              vec2 lp = vec2(uX, rpC.y / max(widH, 1.0));
              if (abs(lp.y) > 1.55) continue;

              /* Nyquist-safe band-limiting driven by world pixel size pxW (silky at 500m, 200m, & 100m!) */
              float aa1 = 1.0 - smoothstep(10.0, 28.0, pxW);
              float aa2 = 1.0 - smoothstep(4.5, 14.0, pxW);
              float tSh = uTime * 0.045 * spdMul + u * 0.90;
              vec2 sOff = vec2(h1 * 17.3 + h5 * 5.1, h2 * 23.7);
              vec2 w1;
              float f0 = cirrusSilkM(rpC, sOff, tSh, aa1, aa2, w1);

              /* Perturb envelope softly by macro turbulence -> ragged feathered tendrils instead of oval/bar edges! */
              vec2 lpW = lp + vec2(w1.x * 0.13, w1.y * 0.34);
              float ax = abs(lpW.x);
              float tipWidth = mix(1.0, 0.46, smoothstep(0.22, 0.96, abs(uX)));
              float ay = abs(lpW.y) / max(tipWidth, 0.28);
              if (ay >= 1.15 || ax >= 1.12) continue;

              /* Outer guard on unwarped uX ensures strict 0.0 well inside cell bounds -> ZERO cell clipping! */
              float guardX = smoothstep(1.05, 0.58, abs(uX));
              float endTaper = exp(-ax * ax * (kind >= 0.80 ? 1.45 : 1.70)) * smoothstep(1.08, 0.14, ax) * guardX;
              float sideTaper = exp(-ay * ay * (kind >= 0.80 ? 1.55 : 1.85)) * smoothstep(1.12, 0.10, ay);
              float env = endTaper * sideTaper;
              if (env < 0.003) continue;

              vec2 _wDummy;
              float fSun = cirrusSilkM(rpC + sun2D * 32.0, sOff, tSh, aa1, 0.0, _wDummy);

              float shapeF = f0;
              float iceHead = 0.0;
              if (kind < 0.36) {
                /* Multi-strand feathered silk plume (organic wisps, NOT parallel laser bars) */
                float plume = smoothstep(0.18, 0.86, f0);
                float rib = mix(0.84, 0.72 + 0.28 * (0.5 + 0.5 * sin(lpW.y * (3.0 + 1.8 * h4) + f0 * 3.4 + lpW.x * 1.2)), aa1);
                shapeF = clamp(mix(f0, plume, 0.45) * rib, 0.0, 1.0);
                iceHead = smoothstep(0.54, 0.88, shapeF) * 0.48;
              } else if (kind < 0.62) {
                /* Soft luminous Uncinus head + feathered sweeping fallstreak */
                vec2 dh = (lpW - vec2(-0.42, 0.0)) * vec2(2.0, 1.8);
                iceHead = exp(-dot(dh, dh)) * (0.55 + 0.45 * f0);
                shapeF = clamp(f0 * 0.92 + iceHead * 0.34, 0.0, 1.0);
              } else if (kind < 0.80) {
                /* Airy tattered Floccus wisp (feathered periphery, zero pill look!) */
                float puff = exp(-dot(lpW * vec2(1.45, 1.50), lpW * vec2(1.45, 1.50)));
                shapeF = clamp(f0 * (0.76 + 0.42 * puff), 0.0, 1.0);
                iceHead = puff * f0 * 0.52;
              } else {
                /* Broad translucent Cirrostratus Undulatus sheet with gentle Kelvin-Helmholtz ripples */
                float khAA = 1.0 - smoothstep(14.0, 38.0, pxW);
                float khWave = mix(0.84, 0.72 + 0.28 * sin(rpC.x * (0.016 + 0.008 * h3) + rpC.y * 0.008 - uTime * 0.26 * spdMul + f0 * 2.5), khAA);
                shapeF = clamp(f0 * khWave * 0.94, 0.0, 1.0);
              }

              /* Silky lifecycle fade: gentle nucleation bloom + soft sublimation mist */
              float lifeIn  = smoothstep(0.01, 0.20, u);
              float lifeOut = 1.0 - smoothstep(0.74, 0.98, u);
              float lifeK   = lifeIn * lifeOut;
              float erodeCut = mix(0.24, 0.56, 1.0 - lifeK);
              float fil = pow(smoothstep(erodeCut, erodeCut + 0.48, shapeF), 1.12) * lifeK;
              float densVar = mix(0.45, 1.0, (h7 - actCut) / max(1.0 - actCut, 0.01)) * (kind >= 0.80 ? 0.56 : 1.0) * densMul;
              float wP = env * fil * densVar;
              if (wP > 0.002) {
                float rel = clamp(0.50 + (f0 - fSun) * 2.8, 0.0, 1.0);
                wSum = min(1.0, wSum + wP * 1.28);
                rAcc += rel * wP;
                cAcc = max(cAcc, (iceHead * 0.62 + shapeF * 0.46) * wP);
              }
            }
          }
          outWisp = clamp(wSum, 0.0, 1.0);
          outRelief = wSum > 0.004 ? clamp(rAcc / max(wSum, 0.02), 0.0, 1.0) : 0.5;
          outCore = clamp(cAcc / max(wSum, 0.04), 0.0, 1.0);
        }

        void main(){
          vec4 outC = vec4(0.0);
          if (uVeilOn > 0.5 && uVeilK > 0.01) {
            float sceneD = texture2D(tDepth, vUv).r;
            bool isSky = uRevZ > 0.5 ? (sceneD <= 0.00004) : (sceneD > 0.9992);
            vec3 pN = _wfdB(vUv, mix(0.0, 1.0, uRevZ));
            vec3 pF = _wfdB(vUv, 0.5);
            vec3 rd = normalize(pF - pN);
            vec3 ro = uIsOrthoC > 0.5 ? pN : (uCamWorldC * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            float tScene = isSky ? 1e6 : length(_wfdB(vUv, sceneD) - ro);

            if (abs(rd.y) > 0.02) {
              /* Unified smooth organic feathered framing for Ortho & downward Perspective (releases seamlessly when looking at horizon!) */
              float slabFrame = 1.0;
              float downView = uIsOrthoC > 0.5 ? 1.0 : smoothstep(-0.10, -0.30, rd.y);
              if (downView > 0.005 && rd.y < -0.02) {
                float tG = (0.0 - ro.y) / rd.y;
                vec2 gXZ = (ro + rd * tG).xz;
                vec2 dEG = min(gXZ - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - gXZ);
                float eNG = (_qn2(gXZ * 0.0020 + vec2(4.7, 9.1)) - 0.5) * 220.0;
                float sf = smoothstep(-130.0, 270.0, min(dEG.x, dEG.y) + eNG);
                slabFrame = mix(1.0, sf, downView);
              }
              if (slabFrame > 0.004) {
                float cDens = uCirP1.y, cLen = uCirP1.z, cSpd = uCirP1.w;
                float cCyc = uCirP2.x, cCurl = uCirP2.y, cHalo = uCirP2.z;
                vec3 sunL = normalize(uSunTrue);
                vec3 moonL = normalize(uMoonTrue);
                vec3 trueL = normalize(mix(sunL, moonL, smoothstep(0.35, 0.88, uNight)));
                /* Cohesive upper-troposphere jet stream (~8° natural altitude shear, ZERO criss-cross contrail grid!) */
                vec2 wDir0 = normalize(vec2(-0.92, 0.39));
                vec2 wDir1 = normalize(vec2(-0.86, 0.51));
                vec2 sProj0 = vec2(dot(trueL.xz, wDir0), dot(trueL.xz, vec2(-wDir0.y, wDir0.x)));
                vec2 sProj1 = vec2(dot(trueL.xz, wDir1), dot(trueL.xz, vec2(-wDir1.y, wDir1.x)));
                float w0 = 0.0, r0 = 0.5, k0 = 0.0, m0 = 0.0;
                float w1 = 0.0, r1 = 0.5, k1 = 0.0, m1 = 0.0;
                vec2 suvV = vec2(0.5);

                for (int li = 0; li < 2; li++) {
                  if (li == 1 && uCirLayers <= 1.5) break;
                  float yOffL = li == 0 ? 96.0 : 154.0;
                  float tVL = (uClY + yOffL - ro.y) / rd.y;
                  if (tVL > 0.0) {
                    float depthSoft = smoothstep(tVL - 18.0, tVL + 55.0, tScene);
                    if (depthSoft > 0.004) {
                      vec3 PvL = ro + rd * tVL;
                      float pxW = max(length(fwidth(PvL.xz)), 0.5);
                      if (li == 0 || m0 <= 0.005) suvV = (PvL.xz - uMapXf.xy) / max(uMapXf.zw, vec2(1.0));
                      float perspFade = uIsOrthoC > 0.5 ? 1.0 : exp(-max(tVL - 2200.0, 0.0) / 5600.0);
                      float curL = 1.0;
                      if (uClPtr.w > 0.02) {
                        float prV = max(uClPtrRad * (li == 0 ? 1.25 : 1.35), li == 0 ? 22.0 : 24.0);
                        curL = 1.0 - (1.0 - smoothstep(0.18, 1.15, length(PvL.xz - uClPtr.xz) / prV)) * (li == 0 ? 0.55 : 0.40) * uClPtr.w;
                      }
                      float wL = 0.0, rL = 0.5, kL = 0.0;
                      evalCirrusFull(
                        PvL.xz,
                        li == 0 ? uVeilAdv : (uVeilAdv * 1.38 + vec2(520.0, -340.0)),
                        li == 0 ? 0.0 : 19.3,
                        li == 0 ? wDir0 : wDir1,
                        li == 0 ? sProj0 : sProj1,
                        li == 0 ? vec2(1580.0, 920.0) : vec2(2150.0, 1280.0),
                        li == 0 ? cLen : cLen * 1.12,
                        li == 0 ? cSpd : cSpd * 1.22,
                        li == 0 ? cCyc : cCyc * 0.78,
                        li == 0 ? cCurl : cCurl * 0.92,
                        li == 0 ? cDens : cDens * 0.68,
                        pxW,
                        li == 0 ? 0.40 : 0.44,
                        wL, rL, kL
                      );
                      float mL = depthSoft * perspFade * curL;
                      if (li == 0) { m0 = mL; w0 = wL; r0 = rL; k0 = kL; }
                      else { m1 = mL; w1 = wL; r1 = rL; k1 = kL; }
                    }
                  }
                }

                float a0 = w0 * m0;
                float a1 = w1 * m1 * 0.66;
                float wTot = clamp((a0 + a1 * (1.0 - a0 * 0.55)) * uVeilDiurnal, 0.0, 1.0);
                if (wTot > 0.004) {
                  float relMix = (r0 * a0 + r1 * a1) / max(a0 + a1, 0.001);
                  float coreMix = max(k0 * smoothstep(0.0, 0.04, a0), k1 * 0.85 * smoothstep(0.0, 0.04, a1));
                  float amK = uTodPhase.x, pmK = uTodPhase.y, twK = uTodPhase.z;
                  float cosSun = dot(rd, trueL);
                  float fwd2 = pow(max(cosSun, 0.0), 2.0);
                  float fwd4 = pow(max(cosSun, 0.0), 4.0);
                  float lowSun = (1.0 - smoothstep(0.0, 0.46, sunL.y)) * smoothstep(-0.14, 0.02, sunL.y);
                  float lowMoon = (1.0 - smoothstep(0.0, 0.46, moonL.y)) * smoothstep(-0.14, 0.02, moonL.y);
                  float halo22 = exp(-pow((cosSun - 0.927) / 0.075, 2.0)) * cHalo * mix(1.0, 0.42, uNight);
                  vec3 haloTint = mix(
                    mix(vec3(1.18, 0.96, 0.78), vec3(0.90, 1.02, 1.20), smoothstep(0.89, 0.96, cosSun)),
                    vec3(0.72, 0.86, 1.18),
                    uNight
                  );
                  vec3 goldCol = mix(vec3(1.24, 0.96, 0.78), vec3(1.56, 0.76, 0.40), clamp(pmK / max(amK + pmK, 1e-3), 0.0, 1.0));
                  goldCol = mix(goldCol, vec3(1.20, 0.54, 0.72), twK * 0.60);
                  vec3 iceShadow = mix(uCloudCol * 0.90, uSkyZenCol * 1.35 + vec3(0.46, 0.52, 0.62), 0.36);
                  vec3 iceCrest  = mix(uCloudCol * 1.22, vec3(1.14, 1.17, 1.22), 0.44);
                  vec3 daySilk = mix(iceShadow, iceCrest, clamp(0.36 + 0.54 * relMix + 0.24 * coreMix, 0.0, 1.0));
                  vec3 veilCol = daySilk
                               + mix(uCloudCol, vec3(1.0, 0.98, 0.94), 0.45) * (fwd4 * 0.50 + fwd2 * 0.14) * (1.0 - uNight)
                               + haloTint * halo22 * (0.44 + 0.36 * coreMix);
                  veilCol = mix(veilCol, goldCol * (0.90 + 0.42 * relMix + 0.20 * coreMix), lowSun * (0.58 + 0.24 * fwd2));
                  if (uNight > 0.04) {
                    float cityMapV = texture2D(uLampTex, clamp(suvV, 0.0, 1.0)).r;
                    vec3 moonSilk = vec3(0.34, 0.48, 0.80) * (0.44 + 0.64 * relMix) + vec3(0.70, 0.84, 1.0) * (fwd4 * 0.44 + fwd2 * 0.14) * (0.55 + 0.75 * lowMoon) + haloTint * halo22 * 0.56 + vec3(0.90, 0.52, 0.24) * (0.06 + 0.44 * cityMapV) * 0.24;
                    veilCol = mix(veilCol, moonSilk, uNight * 0.92);
                  }
                  veilCol *= mix(1.05, clamp(uClLightP.z, 0.30, 0.50) * 1.55, uNight);
                  float veilA = clamp(wTot * slabFrame * uVeilK * mix(0.38, 0.20, uNight), 0.0, 0.40);
                  outC = vec4(clamp(veilCol * veilA, 0.0, 12.0), veilA);
                }
              }
            }
          }
          gl_FragColor = outC;
        }`
    });
    this.qCirrus = new FullScreenQuad(this.cirrusMat);
    this.blitMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        tCol: { value: null }, tCloud: { value: this.rtCloud.texture }, tCirrus: { value: this.rtCirrus.texture },
        uHasCloud: { value: 1 }, uVeilOn: this.volCloudMat.uniforms.uVeilOn, uVeilK: cloudVeilU.uVeilK
      },
      vertexShader: vs,
      fragmentShader: `
        uniform sampler2D tCol, tCloud, tCirrus;
        uniform float uHasCloud, uVeilOn, uVeilK;
        varying vec2 vUv;
        void main(){
          vec4 base = texture2D(tCol, vUv);
          vec4 cl = uHasCloud > 0.5 ? texture2D(tCloud, vUv) : vec4(0.0);
          if (uHasCloud > 0.5) base.rgb = base.rgb * (1.0 - cl.a) + cl.rgb;
          if (uVeilOn > 0.5 && uVeilK > 0.01 && cl.a < 0.96) {
            vec4 cir = texture2D(tCirrus, vUv);
            float vis = 1.0 - cl.a * 0.90;
            base.rgb = base.rgb * (1.0 - cir.a * vis) + cir.rgb * vis;
          }
          gl_FragColor = vec4(clamp(base.rgb, 0.0, 12.0), base.a);
        }`
    });
    this.blitQ = new FullScreenQuad(this.blitMat);
    this._savedProj = new THREE.Matrix4();
    this._savedInvProj = new THREE.Matrix4();
    this._clCam = [NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN];
    this._cirCam = [NaN, NaN, NaN, NaN, NaN, NaN];
  }
  setScale(sc) {
    this.scaleMul = THREE.MathUtils.clamp(sc, 0.55, 1.0);
    if (this._lastW && this._lastH) this.setSize(this._lastW, this._lastH);
  }
  setSize(w, h) {
    const rw = Math.max(1, w), rh = Math.max(1, h);
    this._lastW = rw; this._lastH = rh;
    CLOUD_OVL_U.uOvlRes.value.set(rw, rh);
    if (!CFG.clouds) {
      this.rtCloud.setSize(4, 4);
      this.rtCirrus.setSize(4, 4);
      this._lastClT = -1e9;
      this._lastClF = -99;
      this._clCam[0] = NaN;
      this._lastCirT = -1e9;
      this._lastCirF = -99;
      this._cirCam[0] = NaN;
      return;
    }
    const baseSc = CFG.cloudScale || (MOBILE ? 0.42 : 0.50);
    const sc = baseSc * (this.scaleMul || 1.0);
    const cw = Math.max(4, Math.round(rw * sc)), ch = Math.max(4, Math.round(rh * sc));
    this.rtCloud.setSize(cw, ch);
    this._lastClT = -1e9;
    this._lastClF = -99;
    this._clCam[0] = NaN;
    /* High-altitude cirrus wisps are soft atmospheric streaks -> 0.25x-0.33x res */
    const cirSc = CFG.cirrusScale || 0.33;
    this.rtCirrus.setSize(Math.max(4, Math.round(rw * cirSc)), Math.max(4, Math.round(rh * cirSc)));
    this._lastCirT = -1e9;
    this._lastCirF = -99;
    this._cirCam[0] = NaN;
  }
  render(renderer, writeBuffer, readBuffer) {
    const oldAC = renderer.autoClear;
    const prevMask = ctx.state.cam.layers.mask;
    this._savedProj.copy(ctx.state.cam.projectionMatrix);
    this._savedInvProj.copy(ctx.state.cam.projectionMatrixInverse);
    try {
      if (!CFG.clouds) {
        this.needsSwap = false;
        return;
      }
      if (!this.noise3DRT) {
        this.noise3DRT = bakeCloudNoise3D(renderer, 64);
        this.volCloudMat.uniforms.uClNoise3D.value = this.noise3DRT ? this.noise3DRT.texture : null;
        this.volCloudMat.uniforms.uClNoiseOn.value = this.noise3DRT ? 1 : 0;
      }
      CLOUD_OVL_U.tDepth.value = sceneDepthTex;
      this.cirrusMat.uniforms.tDepth.value = sceneDepthTex;
      CLOUD_OVL_U.uOvlRes.value.set(Math.max(1, readBuffer.width), Math.max(1, readBuffer.height));
      const isOrthoNow = ctx.state.cam.isOrthographicCamera ? 1 : 0;
      if (!CLOUD_OVL_U.uIsOrtho) CLOUD_OVL_U.uIsOrtho = { value: isOrthoNow };
      else CLOUD_OVL_U.uIsOrtho.value = isOrthoNow;
      const hasCumOrRain = cloudMesh.visible || (U.uRainOn.value > 0.02 && U.uCel.value < 0.35);
      const hasVeil = cloudVeilMesh.visible && U.uCel.value < 0.35;
      /* [CRITICAL ANTI-SHAKE FIX]: CloudOverlayPass berjalan POST-TAA -> WAJIB pakai matriks proyeksi BERSIH (tanpa Halton sub-pixel jitter)! */
      if (JIT && JIT.projClean) {
        ctx.state.cam.projectionMatrix.copy(JIT.projClean);
        ctx.state.cam.projectionMatrixInverse.copy(JIT.invProjClean);
      }
      this.invProj.copy(ctx.state.cam.projectionMatrixInverse);
      this.camWorld.copy(ctx.state.cam.matrixWorld);
      const vu = this.volCloudMat.uniforms;
      vu.uIsOrthoC.value = isOrthoNow;
      vu.uCumOn.value = cloudMesh.visible ? 1 : 0;
      vu.uVeilOn.value = hasVeil ? 1 : 0;
      vu.uCirLayers.value = CFG.cirrusLayers || 2;
      if (hasCumOrRain) {
        const nowCl = performance.now();
        const cc = ctx.CAM.cur, lc = this._clCam;
        const nightV = U.uNight.value, stormV = cloudU.uStormK.value, ovV = cloudU.uOvercastK.value;
        const stArr0 = cloudU.uClState.value;
        let sumSt = 0;
        for (let si = 0; si < 12; si++) sumSt += stArr0[si].x + stArr0[si].y + stArr0[si].z;
        /* Exact numeric delta: 0ms lockstep when camera moves, 33ms smooth morph during Cerah->Hujan->Badai transitions, 150ms idle! */
        const camMoved = !(
          Math.abs(cc.x - lc[0]) < 1e-3 &&
          Math.abs(cc.z - lc[1]) < 1e-3 &&
          Math.abs(cc.zoom - lc[2]) < 1e-4 &&
          Math.abs(cc.yaw - lc[3]) < 1e-4 &&
          Math.abs(cc.proj - lc[4]) < 1e-4 &&
          Math.abs(nightV - lc[5]) < 2e-3
        );
        const wxMorphing = !(
          Math.abs(stormV - lc[6]) < 2e-3 &&
          Math.abs(ovV - lc[7]) < 2e-3 &&
          Math.abs(sumSt - lc[8]) < 3e-3
        );
        const hasFlash = U.uFlash.value > 0.01 || (cloudU.uFlash2?.value || 0) > 0.01;
        const hasPtr = U.uClPtr.value.w >= 0.02;
        const idleWindDt = Math.max(68, Math.min(150, Math.round(150 / Math.max(1, (cloudU.uClWindV.value.z || 0.24) * 1.9))));
        const clMinDt = camMoved ? 0 : (hasFlash ? 16 : ((hasPtr || wxMorphing) ? 33 : idleWindDt));
        const curF = ctx.state?.frame || 0;
        const idleFrameGap = idleWindDt <= 90 ? 2 : 3;
        const idleFrameOk = camMoved || wxMorphing || hasFlash || hasPtr || (curF - (this._lastClF ?? -99)) >= idleFrameGap;
        if (idleFrameOk && nowCl - this._lastClT >= clMinDt) {
          this._lastClT = nowCl;
          this._lastClF = curF;
          lc[0] = cc.x; lc[1] = cc.z; lc[2] = cc.zoom; lc[3] = cc.yaw; lc[4] = cc.proj; lc[5] = nightV; lc[6] = stormV; lc[7] = ovV; lc[8] = sumSt;
          /* CPU-precompute nearest coalescence neighbor (temporal low-pass + hysteresis) + 41x12 lobe table once/frame! */
        const clArr = U.uCl.value, metaArr = cloudU.uClMeta.value, stArr = cloudU.uClState.value, animArr = cloudU.uClAnim.value, exArr = cloudU.uClExtra.value, mgArr = this.clMerge;
        const ld = this.lobeData, wvx = cloudU.uClWindV.value.x, wvz = cloudU.uClWindV.value.y, wForceNow = Math.max(0, Math.min(1.45, cloudU.uClWindV.value.z || 0.24));
        const nowM = performance.now();
        /* Allow full real-time coalescence speed (up to 0.25s step) even during 150ms idle ticks so merging never slows 3x! */
        const dtM = this._lastMT ? Math.min(0.25, Math.max(0.001, (nowM - this._lastMT) * 0.001)) : 0.016;
        this._lastMT = nowM;
        const fract = x => x - Math.floor(x);
        const sstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
        for (let i = 0; i < 12; i++) {
          const c = clArr[i], st = stArr[i];
          if (c.z < 1 || st.z < 0.01) { mgArr[i].set(0, 0, 0, 0); this.clMergeIdx[i] = -1; continue; }
          const meta = metaArr[i], anim = animArr[i], ex = exArr[i], clObj = CLOUDS[i];
          const baseY = meta.x, sd = meta.y, ca = meta.z, sa = meta.w, invS = 1 / Math.max(c.z / 18, 1);
          let bestIdx = -1, bestD = 1e9, bx = 0, by = 0, bz = 0, bmk = 0;
          const prevIdx = this.clMergeIdx[i];
          for (let m = 0; m < 12; m++) {
            if (m === i) continue;
            const oc = clArr[m], ost = stArr[m];
            if (oc.z < 1 || ost.z < 0.14) continue;
            const dx = oc.x - c.x, dz = oc.y - c.y, distM = Math.hypot(dx, dz);
            if (distM < 1.5) continue;
            const stMerge = Math.min(st.y, ost.y);
            if (stMerge < 0.12) continue;
            const mergeReach = (m === prevIdx ? 1.44 : 1.30) + 0.28 * stMerge;
            const touchR = (c.z + oc.z) * mergeReach;
            const effScore = m === prevIdx ? distM * 0.86 : distM;
            if (distM < touchR && effScore < bestD) {
              bestD = effScore;
              bestIdx = m;
              const t0 = touchR * 0.38;
              const u = Math.max(0, Math.min(1, (distM - t0) / Math.max(1e-4, touchR - t0)));
              bmk = (1 - u * u * (3 - 2 * u)) * ost.z * sstep(0.12, 0.65, stMerge);
              const dy = metaArr[m].x - baseY;
              bx = (dx * ca + dz * sa) * invS;
              by = dy * invS;
              bz = (-dx * sa + dz * ca) * invS;
            }
          }
          this.clMergeIdx[i] = bestIdx;
          const curMg = mgArr[i];
          const wStep = Math.min(1, dtM * 0.55);
          if (bmk > 0.01) {
            if (curMg.w < 0.015) {
              curMg.set(bx, by, bz, curMg.w + (bmk - curMg.w) * wStep);
            } else {
              const pStep = Math.min(1, dtM * 1.4);
              curMg.x += (bx - curMg.x) * pStep;
              curMg.y += (by - curMg.y) * pStep;
              curMg.z += (bz - curMg.z) * pStep;
              curMg.w += (bmk - curMg.w) * wStep;
            }
          } else {
            /* Tahan xyz tetap diam sambil w memudar mulus ke 0 -> jembatan melarut halus di tempat tanpa meloncat! */
            curMg.w = Math.max(0, curMg.w - curMg.w * wStep - dtM * 0.04);
          }

          /* Pack all 42 texels for cloud row i into this.lobeData (texel 40 = curFlat/curDens/curEdge/curDet, texel 41 = evapK/overcastK) */
          const rowOff = i * 42 * 4;
          const putL = (slot, x, y, z, w) => { const o = rowOff + slot * 4; ld[o] = x; ld[o + 1] = y; ld[o + 2] = z; ld[o + 3] = w; };
          const wr = st.x, ws = st.y, mir = st.w < 0 ? -1 : 1;
          const swPh = anim.w, swAmp = Math.max(0.35, Math.min(1.85, ex.y)), stSd = ex.w;
          const bt = swPh * 0.24;
          const swLobe = 0.75 + 0.50 * Math.max(0, Math.min(1, (swAmp - 0.55) / 0.90));
          const wsMorph = sstep(0, 0.94, ws);
          if (wsMorph < 0.99) {
            const ph = sd * 0.37, mType = fract(sd * 0.6180339);
            const wDirLx0 = wvx * ca + wvz * sa, wDirLz0 = -wvx * sa + wvz * ca;
            const wdQx0 = wDirLx0 * mir, wdQz0 = wDirLz0, wdLen0 = Math.max(Math.hypot(wdQx0, wdQz0), 0.001);
            const wdNx0 = wdQx0 / wdLen0, wdNz0 = wdQz0 / wdLen0;
            const leanK = Math.max(0, wForceNow - 0.22) * 1.9;
            const deckW = 1.0 + 0.10 * ws + Math.min(0.14, leanK * 0.07), deckH = 1.0 + 0.18 * ws;
            for (let k = 0; k < 7; k++) {
              const driftL = Math.sin(bt + k * 1.73 + sd) * 0.22 * swLobe;
              const liftL  = Math.cos(bt * 0.80 + k * 2.11 - sd) * 0.10 * swLobe;
              const pulseL = 1.0 + 0.022 * Math.sin(bt * 1.05 + k * 1.4 + sd);
              const cx = Math.sin(k * 2.1 + ph) * 10.0 * deckW + driftL;
              const cy = 5.8 + k * 0.7 + Math.sin(k * 3.0 + ph) * 0.5 + liftL;
              const cz = Math.cos(k * 1.7 + ph * 0.8) * 5.0 * deckW + Math.cos(bt * 0.72 + k * 1.3 + sd) * 0.14 * swLobe;
              const rx = (8.2 + 3.0 * Math.sin(k * 1.3 + ph)) * deckW * pulseL;
              const ry = (2.8 + 0.5 * Math.cos(k + ph)) * deckH;
              const rz = (5.6 + 1.5 * Math.sin(k * 0.9 + ph)) * deckW * pulseL;
              putL(k * 2, cx, cy, cz, 0);
              putL(k * 2 + 1, 1 / rx, 1 / ry, 1 / rz, 0);
            }
            const hVar1 = 0.78 + 0.40 * fract(sd * 1.37), hVar2 = 0.78 + 0.42 * fract(sd * 2.13);
            const mS = sstep(0.25, 0.75, mType);
            const domL = 0.88 + 0.32 * mS, domR = 1.18 - 0.34 * mS;
            const jx = Math.sin(sd * 1.9) * 1.8, jz = Math.cos(sd * 1.3) * 1.15;
            const headSw = Math.sin(bt * 0.85 + sd * 2.1) * 0.22 * swLobe;
            /* Upper cumulus turrets lean gently downwind as wind speed rises! */
            putL(14, -6.0 + jx + headSw + wdNx0 * leanK * 0.8,       9.6 + 1.1 * hVar1,  1.0 + jz + wdNz0 * leanK * 0.8,       4.1 * domL * (0.86 + 0.22 * hVar1));
            putL(15,  5.0 - jx * 0.6 + headSw + wdNx0 * leanK * 1.0, 10.5 + 1.1 * hVar2, -2.0 - jz * 0.5 + wdNz0 * leanK * 1.0, 4.7 * domR * (0.86 + 0.22 * hVar2));
            putL(16,  5.5 - jx * 0.5 + headSw * 1.2 + wdNx0 * leanK * 1.65, 13.5 + 1.2 * hVar2, -2.0 - jz * 0.5 + wdNz0 * leanK * 1.65, 3.2 * domR * hVar2);
            putL(17, -6.5 + jx * 0.8 + headSw * 1.2 + wdNx0 * leanK * 1.45, 12.1 + 1.0 * hVar1,  1.5 + jz * 0.7 + wdNz0 * leanK * 1.45, 2.7 * domL * hVar1);
          }
          if (wsMorph > 0.01) {
            /* 3-Tier Varied Cumulonimbus Storm Anvils + Wind-Swept Plume Elongation:
               - Young Towering Cell (~25% / satellites): compact nascent anvil (anvRx ~11.5..15.5) + muscular tower
               - Classic Tropical Anvil (~45%): asymmetric medium-wide anvil (anvRx ~18..24)
               - Monster Sweeping Supercell (~30% heroes): massive downwind-swept anvil (anvRx ~26..33.5) + heavy mammatus! */
            const s1 = fract(stSd * 0.6180339), s2 = fract(stSd * 0.3819660 + 0.17), s3 = fract(stSd * 0.7548777 + 0.43), s4 = fract(stSd * 0.5698403 + 0.71), s5 = fract(stSd * 0.2918341 + 0.53);
            const isHeroCl = i < 8;
            const tierR = isHeroCl ? s5 : (s5 * 0.58);
            const anvSizeK = tierR < 0.26
              ? (0.56 + (tierR / 0.26) * 0.18)
              : tierR < 0.70
              ? (0.86 + ((tierR - 0.26) / 0.44) * 0.28)
              : (1.22 + ((tierR - 0.70) / 0.30) * 0.36);
            const wAnvStretch = 1.0 + Math.max(0, wForceNow - 0.35) * 0.24;
            const baseScaleK = 0.84 + anvSizeK * 0.22;
            const wDirLx = wvx * ca + wvz * sa, wDirLz = -wvx * sa + wvz * ca;
            const wdQx = wDirLx * mir, wdQz = wDirLz, wdLen = Math.max(Math.hypot(wdQx, wdQz), 0.001);
            const wdNx = wdQx / wdLen, wdNz = wdQz / wdLen;
            const tSwX = Math.sin(bt * 0.42 + stSd) * 0.08 * swLobe, tSwZ = Math.cos(bt * 0.36 + stSd * 1.3) * 0.05 * swLobe;
            const jX = (s1 - 0.5) * 1.8, jZ = (s2 - 0.5) * 1.1;
            const anvY = (15.6 + anvSizeK * 5.2) + (s3 - 0.5) * 1.8;
            const towerMidY = 8.0 + (anvY - 12.0) * 0.46;
            /* 3 menara konvektif kembang kol asimetris mengarah ke sisi upwind (-wdNx) */
            putL(23, -wdNx * (2.0 + anvSizeK * 0.5) + jX * 0.25 + tSwX * 0.25, 7.8 + (s2 - 0.5) * 0.5, -wdNz * (1.4 + anvSizeK * 0.3) + jZ * 0.25 + tSwZ * 0.25, (5.8 + s4 * 0.7) * baseScaleK);
            putL(24, -wdNx * 1.2 + jX * 0.48 + tSwX * 0.48, towerMidY + (s3 - 0.5) * 0.5, -wdNz * 0.8 + jZ * 0.45 + tSwZ * 0.48, (5.0 + s1 * 0.65) * baseScaleK);
            putL(25,  wdNx * (0.6 + wForceNow * 0.7) + jX * 0.65 + tSwX * 0.70, anvY - 3.4, wdNz * (0.4 + wForceNow * 0.5) + jZ * 0.60 + tSwZ * 0.70, (4.5 + s2 * 0.60) * baseScaleK);
            /* Kanopi Anvil variatif & tersapu jauh searah angin downwind! */
            const anvShift = (1.8 + anvSizeK * 3.4) * wAnvStretch;
            const anvCx = wdNx * anvShift + jX * 0.8 + tSwX, anvCz = wdNz * (anvShift * 0.65) + jZ * 0.6 + tSwZ;
            putL(26, anvCx, anvY, anvCz, 0);
            const anvRx = Math.min(34.0, (19.5 * anvSizeK + s4 * 2.6) * wAnvStretch);
            const anvRy = 2.45 + anvSizeK * 1.15 + s2 * 0.35;
            const anvRz = Math.min(17.5, 9.8 * (0.72 + anvSizeK * 0.36) + s1 * 1.4);
            putL(27, 1 / anvRx, 1 / anvRy, 1 / anvRz, 0);
            /* 6 kantong Mammatus proporsional terhadap ukuran anvil */
            for (let m = 0; m < 6; m++) {
              const ma = m * 1.05 + stSd * 2.13 + Math.sin(bt * 0.24 + m) * 0.04;
              const mS1 = fract(stSd * 1.17 + m * 0.37), mS2 = fract(stSd * 1.73 + m * 0.41), mS3 = fract(stSd * 2.41 + m * 0.29);
              const mxR = (5.4 + 3.4 * mS1) * (0.70 + anvSizeK * 0.38);
              const mzR = (3.2 + 1.8 * mS2) * (0.70 + anvSizeK * 0.34);
              const mRad = (2.0 + 0.55 * mS3) * (0.78 + anvSizeK * 0.26);
              const mY = (anvY - (2.15 + anvSizeK * 0.55)) + Math.sin(m * 2.0 + stSd * 1.3 + bt * 0.26) * 0.34;
              putL(28 + m, anvCx + Math.cos(ma) * mxR, mY, anvCz + Math.sin(ma) * mzR, mRad);
            }
            /* Dasar awan hujan bawah lebar rata & sayap shelf gelap proporsional terhadap tipologi badai */
            putL(34, (-12.2 + (s1 - 0.5) * 1.6) * baseScaleK, 6.4 + (s2 - 0.5) * 0.45,  2.6 + (s3 - 0.5) * 0.9, (4.7 + s4 * 0.65) * baseScaleK);
            putL(35, ( 12.6 + (s2 - 0.5) * 1.6) * baseScaleK, 6.2 + (s1 - 0.5) * 0.45, -2.2 + (s4 - 0.5) * 0.9, (4.9 + s3 * 0.65) * baseScaleK);
            putL(36, -wdNx * 0.5, 5.4, -wdNz * 0.3, 0);
            putL(37, 1 / ((16.8 + s1 * 2.0) * baseScaleK), 1 / (3.25 + s2 * 0.40), 1 / ((10.2 + s2 * 1.4) * baseScaleK), 0);
            /* Kubah Overshooting puncak konvektif asimetris (lebih dominan di sel muda & supercell kuat!) */
            if (s4 > 0.16 || anvSizeK < 0.78) putL(38, -wdNx * 1.6 + (s2 - 0.5) * 2.0, anvY + 1.9 + anvSizeK * 0.55, -wdNz * 1.1 + (s1 - 0.5) * 1.2, (3.8 + s3 * 1.0) * (0.85 + anvSizeK * 0.20));
            else putL(38, 0, 0, 0, -1);
          }
          const swTilt = sd * 1.618;
          const baseCut = 4.2 + (3.55 - 4.2) * Math.max(0, Math.min(1, wr * 0.45 + ws * 0.70));
          putL(39, Math.cos(swTilt), Math.sin(swTilt), 0.94 + 0.06 * Math.sin(swPh * 0.35 + sd * 3.7), baseCut);
          putL(40, clObj ? clObj.curFlat : ex.x, clObj ? clObj.curDens : 1.78, clObj ? clObj.curEdge : 1.48, clObj ? clObj.curDet : 1.38);
          putL(41, clObj ? (clObj.evapK || 0) : 0, cloudU.uOvercastK.value || 0, 0, 0);
        }
        this.lobeTex.needsUpdate = true;
        vu.uClSteps.value = CFG.cloudSteps || 64;
        vu.uClMaxHit.value = CFG.cloudMaxPerPx || 3;
        vu.uClShSteps.value = CFG.cloudShadowSteps || 3;
        const isO = ctx.state.cam.isOrthographicCamera;
        this.blitNF.set(ctx.state.cam.near, ctx.state.cam.far, isO ? 1 : 0);
        this.blitTol.set(isO ? Math.max(3.5, ctx.viewH(ctx.CAM.cur.zoom) * 0.012) : 1.5, isO ? 0 : 0.025);
          renderer.setRenderTarget(this.rtCloud);
          renderer.autoClear = false;
          this.qCloud.render(renderer);
        }
      }
      /* Render contrail, hujan 3D, DAN petir + volumetric flash shaft ke readBuffer SEBELUM blitQ!
         -> Perut awan (rtCloud) secara fisik mengoklusi ujung atas petir & hujan, sehingga petir benar-benar muncul DARI DALAM awan (NOL overlap di atas awan!) */
      if (contrailMesh && contrailMesh.visible) {
        renderer.setRenderTarget(readBuffer);
        renderer.autoClear = false;
        ctx.state.cam.layers.set(5);
        renderer.render(this.preCloudScene, ctx.state.cam);
      }
      if (rain.visible) {
        renderer.setRenderTarget(readBuffer);
        renderer.autoClear = false;
        ctx.state.cam.layers.set(5);
        renderer.render(this.rainScene, ctx.state.cam);
      }
      if ((boltMesh && boltMesh.visible) || (flashBeam && flashBeam.visible)) {
        renderer.setRenderTarget(readBuffer);
        renderer.autoClear = false;
        ctx.state.cam.layers.set(5);
        renderer.render(this.cloudScene, ctx.state.cam);
      }
      if (hasVeil && cloudVeilU.uVeilK.value > 0.01) {
        const nowCir = performance.now();
        const cc = ctx.CAM.cur, lr = this._cirCam;
        const nightV = U.uNight.value;
        /* Lockstep 0ms update whenever camera moves so screen-space cirrus NEVER lags/jitters against moving buildings! */
        const cirMoved = !(
          Math.abs(cc.x - lr[0]) < 1e-3 &&
          Math.abs(cc.z - lr[1]) < 1e-3 &&
          Math.abs(cc.zoom - lr[2]) < 1e-4 &&
          Math.abs(cc.yaw - lr[3]) < 1e-4 &&
          Math.abs(cc.proj - lr[4]) < 1e-4 &&
          Math.abs(nightV - lr[5]) < 2e-3
        );
        const curFC = ctx.state?.frame || 0;
        const cirMinDt = cirMoved ? 0 : (U.uClPtr.value.w > 0.02 ? 33 : 250);
        const cirFrameOk = cirMoved || U.uClPtr.value.w > 0.02 || (curFC - (this._lastCirF ?? -99)) >= 4;
        if (cirFrameOk && nowCir - this._lastCirT >= cirMinDt) {
          lr[0] = cc.x; lr[1] = cc.z; lr[2] = cc.zoom; lr[3] = cc.yaw; lr[4] = cc.proj; lr[5] = nightV;
          this._lastCirT = nowCir;
          this._lastCirF = curFC;
          renderer.setRenderTarget(this.rtCirrus);
          renderer.autoClear = false;
          this.qCirrus.render(renderer);
        }
      }
      const needBlit = hasCumOrRain || (hasVeil && cloudVeilU.uVeilK.value > 0.01);
      if (!needBlit && !this.renderToScreen) {
        this.needsSwap = false;
      } else {
        this.needsSwap = true;
        this.blitMat.uniforms.tCol.value = readBuffer.texture;
        this.blitMat.uniforms.uHasCloud.value = hasCumOrRain ? 1 : 0;
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
        renderer.autoClear = false;
        this.blitQ.render(renderer);
      }
    } finally {
      /* Pulihkan projectionMatrix kamera setelah CloudOverlayPass selesai */
      ctx.state.cam.projectionMatrix.copy(this._savedProj);
      ctx.state.cam.projectionMatrixInverse.copy(this._savedInvProj);
      ctx.state.cam.layers.mask = prevMask;
      renderer.autoClear = oldAC;
    }
  }
}
const cloudOvlPass = new CloudOverlayPass();
cloudOvlPass.enabled = Boolean(CFG.clouds);
/* dua material GTAO siap pakai (ortho + perspektif) + patch NaN/shear Three.js + depth-aware bilateral upsample + free unused normalRenderTarget */
if (gtao) {
  if (gtao.normalRenderTarget) {
    if (gtao.normalRenderTarget.depthTexture) gtao.normalRenderTarget.depthTexture.dispose();
    gtao.normalRenderTarget.dispose();
    gtao.normalRenderTarget = { setSize() {}, dispose() {}, texture: null, depthTexture: null };
  }
  /* Guard GTAOShader cross() & clamp cosHorizons + Reverse-Z clip-space [0..1] unprojection & sky discard */
  gtao.gtaoMaterial.fragmentShader = gtao.gtaoMaterial.fragmentShader
    .replace('return normalize(cross(dpdx, dpdy));', 'vec3 _cN = cross(dpdx, dpdy); return dot(_cN, _cN) > 1e-10 ? normalize(_cN) : vec3(0.0, 0.0, 1.0);')
    .replace('vec2 sinHorizons = sqrt(1. - cosHorizons * cosHorizons);', 'cosHorizons = clamp(cosHorizons, -0.9999, 0.9999); vec2 sinHorizons = sqrt(max(vec2(0.0), 1. - cosHorizons * cosHorizons));');
  if (REV_Z) {
    gtao.gtaoMaterial.fragmentShader = gtao.gtaoMaterial.fragmentShader
      .replace('vec4 clipSpacePosition = vec4(vec3(screenPosition, depth) * 2.0 - 1.0, 1.0);', 'vec4 clipSpacePosition = vec4(screenPosition * 2.0 - 1.0, depth, 1.0);')
      .replace('if (depth >= 1.0)', 'if (depth <= 0.00002)');
  }
  gtao.gtaoMaterial.needsUpdate = true;
  /* Fix Three.js r180 PoissonDenoiseShader shear matrix mat2(sin,-cos,sin,cos) -> orthogonal rotation + guard cross() + R8 SAMPLE_LUMINANCE + Reverse-Z */
  gtao.pdMaterial.defines.SAMPLE_LUMINANCE = 'a.r';
  gtao.pdMaterial.fragmentShader = gtao.pdMaterial.fragmentShader
    .replace('mat2 rotationMatrix = mat2(noiseVec.x, -noiseVec.y, noiseVec.x, noiseVec.y);', 'mat2 rotationMatrix = mat2(noiseVec.y, -noiseVec.x, noiseVec.x, noiseVec.y);')
    .replace('return normalize(cross(dpdx, dpdy));', 'vec3 _cN = cross(dpdx, dpdy); return dot(_cN, _cN) > 1e-10 ? normalize(_cN) : vec3(0.0, 0.0, 1.0);');
  if (REV_Z) {
    gtao.pdMaterial.fragmentShader = gtao.pdMaterial.fragmentShader
      .replace('vec4 clipSpacePosition = vec4(vec3(screenPosition, depth) * 2.0 - 1.0, 1.0);', 'vec4 clipSpacePosition = vec4(screenPosition * 2.0 - 1.0, depth, 1.0);')
      .replace('if (depth == 1. ||', 'if (depth <= 0.00002 ||');
  }
  gtao.pdMaterial.needsUpdate = true;
  /* Upgrade GTAO blendMaterial from naive bilinear to 4-tap depth-aware bilateral upsample reading R8 (.r) (8x less AO VRAM/BW + zero halo bleed!) */
  gtao.blendMaterial.uniforms.tDepth = { value: sceneDepthTex };
  gtao.blendMaterial.uniforms.uInvProj = gtao.pdMaterial.uniforms.cameraProjectionMatrixInverse;
  gtao.blendMaterial.uniforms.uHalfRes = gtao.pdMaterial.uniforms.resolution;
  gtao.blendMaterial.uniforms.uRevZ = U.uRevZ;
  gtao.blendMaterial.fragmentShader = `
    uniform float intensity, uRevZ;
    uniform sampler2D tDiffuse, tDepth;
    uniform mat4 uInvProj;
    uniform vec2 uHalfRes;
    varying vec2 vUv;
    vec3 aoViewPos(vec2 uv, float d) {
      float nz = mix(d * 2.0 - 1.0, d, uRevZ);
      vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, nz, 1.0);
      return p.xyz / p.w;
    }
    void main() {
      float d0 = texture2D(tDepth, vUv).r;
      if (uRevZ > 0.5 ? (d0 <= 0.00002) : (d0 >= 0.9998)) { gl_FragColor = vec4(1.0); return; }
      vec3 p0 = aoViewPos(vUv, d0);
      vec2 hr = max(uHalfRes, vec2(1.0));
      vec2 tx = 1.0 / hr;
      vec3 pX = aoViewPos(vUv + vec2(tx.x, 0.0), d0);
      float tol = max(1.2, abs(pX.x - p0.x) * 3.0);
      vec2 fpos = vUv * hr - 0.5;
      vec2 base = (floor(fpos) + 0.5) * tx;
      vec2 f = clamp(fract(fpos), 0.0, 1.0);
      vec2 u00 = clamp(base, vec2(0.001), vec2(0.999));
      vec2 u10 = clamp(base + vec2(tx.x, 0.0), vec2(0.001), vec2(0.999));
      vec2 u01 = clamp(base + vec2(0.0, tx.y), vec2(0.001), vec2(0.999));
      vec2 u11 = clamp(base + tx, vec2(0.001), vec2(0.999));
      float w00 = (1.0 - f.x) * (1.0 - f.y) * exp(-abs(aoViewPos(u00, texture2D(tDepth, u00).r).z - p0.z) / tol);
      float w10 = f.x * (1.0 - f.y) * exp(-abs(aoViewPos(u10, texture2D(tDepth, u10).r).z - p0.z) / tol);
      float w01 = (1.0 - f.x) * f.y * exp(-abs(aoViewPos(u01, texture2D(tDepth, u01).r).z - p0.z) / tol);
      float w11 = f.x * f.y * exp(-abs(aoViewPos(u11, texture2D(tDepth, u11).r).z - p0.z) / tol);
      float ws = w00 + w10 + w01 + w11;
      float ao = ws > 1e-4
        ? (texture2D(tDiffuse, u00).r * w00 + texture2D(tDiffuse, u10).r * w10 + texture2D(tDiffuse, u01).r * w01 + texture2D(tDiffuse, u11).r * w11) / ws
        : texture2D(tDiffuse, vUv).r;
      gl_FragColor = vec4(vec3(mix(1.0, clamp(ao, 0.0, 1.0), intensity)), 1.0);
    }`;
  gtao.blendMaterial.needsUpdate = true;
  gtaoMatO = gtao.gtaoMaterial;
  gtaoMatP = gtaoMatO.clone();
  gtaoMatP.defines = Object.assign({}, gtaoMatO.defines, { PERSPECTIVE_CAMERA: 1 });
  gtaoMatP.needsUpdate = true;
  /* AO setengah resolusi dalam R8 (8x hemat VRAM & bandwidth!), di-upscale bilateral di sscsPass (0 extra HDR passes!). */
  const ss = gtao.setSize.bind(gtao);
  gtao.setSize = (w, h) => {
    if (!CFG.ao) {
      ss(4, 4);
      return;
    }
    const hw = Math.max(1, Math.round(w / 2)), hh = Math.max(1, Math.round(h / 2));
    ss(hw, hh);
    gtaoMatO.uniforms.resolution.value.set(hw, hh);
    gtaoMatP.uniforms.resolution.value.set(hw, hh);
    if (sscsPass?.uniforms?.uGtaoHalfRes) sscsPass.uniforms.uGtaoHalfRes.value.set(hw, hh);
  };
  for (const rt of [gtao.gtaoRenderTarget, gtao.pdRenderTarget]) {
    rt.texture.format = THREE.RedFormat;
    rt.texture.type = THREE.UnsignedByteType;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
  }
  if (sscsPass?.uniforms?.tGtao) sscsPass.uniforms.tGtao.value = gtao.pdRenderTarget.texture;
  gtao.setSize(innerWidth * CFG.dpr, innerHeight * CFG.dpr);
}
// sanitasi HDR sebelum bloom: satu piksel NaN/Inf dari shader mana pun akan disebar blur bloom ke seluruh layar
const SANE = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  /* cek NaN/Inf lewat pola bit IEEE (eksponen semua 1). "x == x" bisa dioptimasi compiler jadi selalu benar (terbukti di
     SwiftShader/ANGLE): NaN di kanal G/B lolos, layar menampilkannya 0 → bintik MERAH di batang Monas saat transisi perspektif */
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; bool bad(float x){ return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u || abs(x) > 6e4; } void main(){ vec4 c = texture2D(tDiffuse, vUv); if (bad(c.r) || bad(c.g) || bad(c.b)) c.rgb = vec3(0.0); gl_FragColor = vec4(clamp(c.rgb, 0.0, 48.0), bad(c.a) ? 1.0 : c.a); }' });
SANE.material.depthTest = SANE.material.depthWrite = false; SANE.enabled = !CFG.taa && Boolean(CFG.bloom) && !_skipHeavyPost; /* quad layar penuh tidak boleh menulis depth; saat TAA aktif sanitasi IEEE NaN/Inf sudah menyatu di TAAPass.res */
if (!_skipHeavyPost) composer.addPass(SANE);
/* ---------- TAA: kamera ortho digeser sub-piksel tiap frame (Halton 2,3), history direproyeksi lalu dijepit ke varians tetangga.
   Pada ortho dengan arah pandang yang sama, geser & zoom = transformasi afin layar yang tak bergantung kedalaman, jadi
   reproyeksi eksak tanpa velocity buffer. Saat rotasi (Q/E) bobot history diturunkan. History disimpan dalam ruang
   tonemap Karis supaya piksel terang (lampu, kilau kaca) tidak berkedip. Keluaran ditajamkan tipis, history tidak. */
const TAA_V = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
class TAAPass extends Pass {
  constructor() { super(); this.needsSwap = true; this.i = 0; this.valid = false;
    const o = { type: RT_TYPE, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.hist = [new THREE.WebGLRenderTarget(4, 4, o), new THREE.WebGLRenderTarget(4, 4, o)];
    this.res = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tCur: { value: null }, tHist: { value: null }, tDepth: { value: null }, uDepthOn: { value: 0 }, uRevZ: U.uRevZ, uRe: { value: new THREE.Matrix4() }, uZ: { value: 0 }, uTx: { value: new THREE.Vector2() }, uA: { value: 0.1 }, uValid: { value: 0 }, uZoomVel: { value: 0 } },
      vertexShader: TAA_V, fragmentShader: `uniform sampler2D tCur, tHist, tDepth; uniform float uDepthOn, uRevZ; uniform mat4 uRe; uniform float uZ, uA, uValid, uZoomVel; uniform vec2 uTx; varying vec2 vUv;
        bool bad(float x){ return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u || abs(x) > 6e4; }
        vec3 tm(vec3 c){ if (bad(c.r) || bad(c.g) || bad(c.b)) c = vec3(0.0); c = clamp(c, 0.0, 48.0); return c / (1.0 + max(max(c.r, c.g), c.b)); }
        vec3 toY(vec3 c){ return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
        vec3 fromY(vec3 c){ return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
        vec3 hist(vec2 uv){ /* Catmull-Rom 5 tap (Jimenez): history tidak melunak tiap kali digeser sub-piksel */
          vec2 sp = uv / uTx, tc = floor(sp - 0.5) + 0.5, f = sp - tc, f2 = f * f, f3 = f2 * f;
          vec2 w0 = f2 - 0.5 * (f3 + f), w1 = 1.5 * f3 - 2.5 * f2 + 1.0, w3 = 0.5 * (f3 - f2), w2 = 1.0 - w0 - w1 - w3, w12 = w1 + w2;
          vec2 t0 = (tc - 1.0) * uTx, t3 = (tc + 2.0) * uTx, t12 = (tc + w2 / w12) * uTx;
          vec3 r = texture2D(tHist, vec2(t12.x, t0.y)).rgb * w12.x * w0.y + texture2D(tHist, vec2(t0.x, t12.y)).rgb * w0.x * w12.y
            + texture2D(tHist, t12).rgb * w12.x * w12.y + texture2D(tHist, vec2(t3.x, t12.y)).rgb * w3.x * w12.y + texture2D(tHist, vec2(t12.x, t3.y)).rgb * w12.x * w3.y;
          float ws = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y; return max(r / ws, vec3(0.0)); }
        void main(){
          vec3 m1 = vec3(0.0), m2 = vec3(0.0), mn = vec3(1e3), mx = vec3(-1e3), cc = vec3(0.0), cSoft = vec3(0.0);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec3 s = toY(tm(texture2D(tCur, vUv + vec2(i, j) * uTx).rgb));
            float wS = (i == 0 && j == 0) ? 0.25 : ((i == 0 || j == 0) ? 0.125 : 0.0625);
            cSoft += s * wS;
            m1 += s; m2 += s * s; mn = min(mn, s); mx = max(mx, s); if (i == 0 && j == 0) cc = s; }
          /* 3x3 cross closest-depth reprojection: prevents 100..300m silhouette depth jumps during pan/orbit/persp! */
          float zN = uZ;
          if (uDepthOn > 0.5) {
            float zC = texture2D(tDepth, vUv).r;
            float zL = texture2D(tDepth, vUv - vec2(uTx.x, 0.0)).r;
            float zR = texture2D(tDepth, vUv + vec2(uTx.x, 0.0)).r;
            float zD = texture2D(tDepth, vUv - vec2(0.0, uTx.y)).r;
            float zU = texture2D(tDepth, vUv + vec2(0.0, uTx.y)).r;
            float zBest = uRevZ > 0.5 ? max(zC, max(max(zL, zR), max(zD, zU))) : min(zC, min(min(zL, zR), min(zD, zU)));
            zN = mix(zBest * 2.0 - 1.0, zBest, uRevZ);
          }
          vec4 p = uRe * vec4(vUv * 2.0 - 1.0, zN, 1.0); vec2 pu = p.xy / p.w * 0.5 + 0.5;
          if (uValid < 0.5 || pu.x < 0.0 || pu.y < 0.0 || pu.x > 1.0 || pu.y > 1.0) { gl_FragColor = vec4(fromY(cc), 1.0); return; }
          float mv = length((pu - vUv) / uTx);
          /* Pure camera zoom is a smooth affine scale, NOT parallax disocclusion: keep variance box relaxed & prefilter 1spp target! */
          float disoccMv = mv * (1.0 - 0.85 * uZoomVel);
          float gamma = mix(1.82, 1.28, smoothstep(0.05, 0.30, disoccMv));
          vec3 mu = m1 / 9.0, sg = sqrt(max(m2 / 9.0 - mu * mu, 0.0)), lo = max(mn, mu - sg * gamma), hi = min(mx, mu + sg * gamma);
          vec3 h = toY(hist(pu)), cen = 0.5 * (hi + lo), ext = max(0.5 * (hi - lo), vec3(1e-4)), dv = (h - cen) / ext, ad = abs(dv);
          float ma = max(ad.x, max(ad.y, ad.z)); if (ma > 1.0) h = cen + (h - cen) / ma; /* clip ke AABB varians, bukan clamp per kanal: tanpa geser warna */
          float aMax = mix(0.26, 0.12, uZoomVel);
          float a = clamp(uA + disoccMv * 0.008, uA, aMax);
          vec3 curTgt = mix(cc, cSoft, clamp(uZoomVel * 0.60 + smoothstep(0.35, 2.5, mv) * 0.22, 0.0, 0.65));
          gl_FragColor = vec4(fromY(mix(h, curTgt, a)), 1.0); }` });
    this.out = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tRes: { value: null }, uTx: { value: new THREE.Vector2() }, uK: { value: 0.26 } },
      vertexShader: TAA_V, fragmentShader: `uniform sampler2D tRes; uniform vec2 uTx; uniform float uK; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tRes, vUv).rgb;
          if (uK < 0.005) { float m0 = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c / max(1.0 - m0, 1e-3), 1.0); return; }
          vec3 n = texture2D(tRes, vUv + vec2(0.0, uTx.y)).rgb, s = texture2D(tRes, vUv - vec2(0.0, uTx.y)).rgb,
            e = texture2D(tRes, vUv + vec2(uTx.x, 0.0)).rgb, w = texture2D(tRes, vUv - vec2(uTx.x, 0.0)).rgb;
          vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
          vec3 r = clamp(c + (4.0 * c - n - s - e - w) * uK * 0.25, mn, mx); /* tajamkan, tapi tak boleh melampaui tetangga: tidak ada halo */
          float m = max(r.r, max(r.g, r.b)); gl_FragColor = vec4(r / max(1.0 - m, 1e-3), 1.0); }` });
    this.q1 = new FullScreenQuad(this.res); this.q2 = new FullScreenQuad(this.out); }
  setSize(w, h) {
    if (!CFG.taa) {
      this.hist.forEach(r => r.setSize(4, 4));
      this.valid = false;
      return;
    }
    this.hist.forEach(r => r.setSize(w, h)); this.res.uniforms.uTx.value.set(1 / w, 1 / h); this.out.uniforms.uTx.value.set(1 / w, 1 / h); this.valid = false;
  }
  render(renderer, writeBuffer, readBuffer) {
    const cur = this.hist[this.i], prev = this.hist[1 - this.i];
    this.res.uniforms.tCur.value = readBuffer.texture; this.res.uniforms.tHist.value = prev.texture; this.res.uniforms.uValid.value = this.valid ? 1 : 0;
    renderer.setRenderTarget(cur); this.q1.render(renderer);
    this.out.uniforms.tRes.value = cur.texture; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.q2.render(renderer);
    this.i = 1 - this.i; this.valid = true; }
}
/* [PERF] SMAA hanya dialokasikan bila TAA dimatikan (?notaa) dan bukan Tier-0 fastMobile! */
const smaa = (!/nosmaa/.test(location.search) && !CFG.taa && !_skipHeavyPost)
  ? (() => { const s = new SMAAPass(); composer.addPass(s); Object.values(s).forEach(v => { if (v && v.isMaterial) v.depthTest = v.depthWrite = false; }); return s; })()
  : { enabled: false };
const taa = !_skipHeavyPost
  ? (() => { const t = new TAAPass(); t.enabled = Boolean(CFG.taa); composer.addPass(t); return t; })()
  : { enabled: false, valid: false, res: { uniforms: { uRe: { value: new THREE.Matrix4() }, uZ: { value: 0 }, tDepth: { value: null }, uDepthOn: { value: 0 }, uA: { value: 0.1 }, uZoomVel: { value: 0 } } }, out: { uniforms: { uK: { value: 0 } } }, setSize() {} };
/* [POST-TAA CLOUDS] Awan Style 02, cirrostratus, contrail, & tirai hujan dikomposit SETELAH TAA -> nol ghosting/smear dari reproyeksi depth tanah! */
composer.addPass(cloudOvlPass);
const JIT = { on: Boolean(CFG.taa && !_skipHeavyPost), k: 0, vp: new THREE.Matrix4(), vpPrev: new THREE.Matrix4(), projClean: new THREE.Matrix4(), invProjClean: new THREE.Matrix4(), had: false, yaw: 0 };
const _invVP = new THREE.Matrix4(), _v4 = new THREE.Vector4();
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
/* [EXPOSURE-NORMALIZED JIMENEZ DUAL-FILTER KAWASE BLOOM]
   Ganti 13-pass UnrealBloomPass berat -> 5-tap Karis soft-knee (exposure-normalized c*uExp) + Jimenez 13-tap downsample + 9-tap tent upsample!
   Terfusi langsung ke GRADE (0 extra composite pass, + free mip-derived Halation!) -> 3-4x lebih cepat & Pearl-Silk glow bersih di siang/sore/malam! */
class KawaseBloomPass extends Pass {
  constructor(w, h, mipCount = 4) {
    super();
    this.needsSwap = false;
    this.strength = 0.25; this.threshold = 1.24; this.radius = 0.85; this.exp = 1.06;
    this.mipCount = 4;
    this.activeMips = Math.max(2, Math.min(this.mipCount, mipCount || 3));
    const opts = { type: RT_TYPE, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.mips = [];
    for (let i = 0; i < this.mipCount; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, opts));
    this.setSize(w, h);
    const V = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.preMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { tSrc: { value: null }, uTx: { value: new THREE.Vector2() }, uThr: { value: 1.24 }, uExp: { value: 1.06 } },
      vertexShader: V,
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uTx; uniform float uThr, uExp; varying vec2 vUv;
        float _kl(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        vec3 _knee(vec3 raw){
          vec3 c = max(raw, vec3(0.0)) * uExp;
          float br = max(max(c.r, c.g), c.b);
          float kn = max(uThr * 0.25, 0.15);
          float rq = clamp(br - uThr + kn, 0.0, 2.0 * kn);
          rq = (rq * rq) / (4.0 * kn + 1e-5);
          return c * (max(rq, br - uThr) / max(br, 1e-5));
        }
        void main(){
          vec2 o = uTx * 0.75;
          vec3 c0 = _knee(texture2D(tSrc, vUv).rgb);
          vec3 c1 = _knee(texture2D(tSrc, vUv + vec2( o.x,  o.y)).rgb);
          vec3 c2 = _knee(texture2D(tSrc, vUv + vec2(-o.x,  o.y)).rgb);
          vec3 c3 = _knee(texture2D(tSrc, vUv + vec2( o.x, -o.y)).rgb);
          vec3 c4 = _knee(texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb);
          float w0 = 2.0 / (1.0 + _kl(c0)), w1 = 1.0 / (1.0 + _kl(c1)), w2 = 1.0 / (1.0 + _kl(c2)), w3 = 1.0 / (1.0 + _kl(c3)), w4 = 1.0 / (1.0 + _kl(c4));
          vec3 res = (c0*w0 + c1*w1 + c2*w2 + c3*w3 + c4*w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
          gl_FragColor = vec4(min(res, vec3(24.0)), 1.0);
        }`
    });
    this.downMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: { tSrc: { value: null }, uTx: { value: new THREE.Vector2() } },
      vertexShader: V,
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uTx; varying vec2 vUv;
        void main(){
          vec2 x = uTx;
          vec3 a = texture2D(tSrc, vUv + vec2(-2.0*x.x,  2.0*x.y)).rgb;
          vec3 b = texture2D(tSrc, vUv + vec2( 0.0,      2.0*x.y)).rgb;
          vec3 c = texture2D(tSrc, vUv + vec2( 2.0*x.x,  2.0*x.y)).rgb;
          vec3 d = texture2D(tSrc, vUv + vec2(-2.0*x.x,  0.0)).rgb;
          vec3 e = texture2D(tSrc, vUv).rgb;
          vec3 f = texture2D(tSrc, vUv + vec2( 2.0*x.x,  0.0)).rgb;
          vec3 g = texture2D(tSrc, vUv + vec2(-2.0*x.x, -2.0*x.y)).rgb;
          vec3 h = texture2D(tSrc, vUv + vec2( 0.0,     -2.0*x.y)).rgb;
          vec3 i = texture2D(tSrc, vUv + vec2( 2.0*x.x, -2.0*x.y)).rgb;
          vec3 j = texture2D(tSrc, vUv + vec2(-x.x,  x.y)).rgb;
          vec3 k = texture2D(tSrc, vUv + vec2( x.x,  x.y)).rgb;
          vec3 l = texture2D(tSrc, vUv + vec2(-x.x, -x.y)).rgb;
          vec3 m = texture2D(tSrc, vUv + vec2( x.x, -x.y)).rgb;
          vec3 res = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
          gl_FragColor = vec4(max(res, vec3(0.0)), 1.0);
        }`
    });
    this.upMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: { tSrc: { value: null }, uTx: { value: new THREE.Vector2() }, uW: { value: 0.56 } },
      vertexShader: V,
      fragmentShader: `
        uniform sampler2D tSrc; uniform vec2 uTx; uniform float uW; varying vec2 vUv;
        void main(){
          vec2 x = uTx;
          vec3 s = texture2D(tSrc, vUv + vec2(-x.x,  x.y)).rgb
                 + texture2D(tSrc, vUv + vec2( x.x,  x.y)).rgb
                 + texture2D(tSrc, vUv + vec2(-x.x, -x.y)).rgb
                 + texture2D(tSrc, vUv + vec2( x.x, -x.y)).rgb;
          s += (texture2D(tSrc, vUv + vec2( 0.0,  x.y)).rgb
              + texture2D(tSrc, vUv + vec2( 0.0, -x.y)).rgb
              + texture2D(tSrc, vUv + vec2(-x.x,  0.0)).rgb
              + texture2D(tSrc, vUv + vec2( x.x,  0.0)).rgb) * 2.0;
          s += texture2D(tSrc, vUv).rgb * 4.0;
          gl_FragColor = vec4(s * (uW / 16.0), 1.0);
        }`
    });
    this.qPre = new FullScreenQuad(this.preMat);
    this.qDown = new FullScreenQuad(this.downMat);
    this.qUp = new FullScreenQuad(this.upMat);
  }
  get outputTexture() { return this.mips[0].texture; }
  get midTexture() { return this.mips[Math.min(2, this.mips.length - 1)].texture; }
  setSize(w, h) {
    if (!CFG.bloom) {
      for (let i = 0; i < this.mips.length; i++) this.mips[i].setSize(4, 4);
      return;
    }
    let mw = Math.max(2, Math.round(w * 0.5)), mh = Math.max(2, Math.round(h * 0.5));
    for (let i = 0; i < this.mips.length; i++) {
      if (i < this.activeMips) {
        this.mips[i].setSize(mw, mh);
        mw = Math.max(2, Math.round(mw * 0.5)); mh = Math.max(2, Math.round(mh * 0.5));
      } else {
        this.mips[i].setSize(4, 4);
      }
    }
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!CFG.bloom) return;
    const oldAC = renderer.autoClear;
    renderer.autoClear = false;
    const nMips = Math.max(2, Math.min(this.mips.length, this.activeMips || this.mips.length));
    /* Exposure-Normalized Jimenez Dual-Filter Kawase Bloom Pyramid (dofA/dofB mati sudah dihapus -> 2 half-res 9-tap pass/frame hemat!) */
    this.preMat.uniforms.tSrc.value = readBuffer.texture;
    this.preMat.uniforms.uTx.value.set(1 / Math.max(1, readBuffer.width), 1 / Math.max(1, readBuffer.height));
    this.preMat.uniforms.uThr.value = this.threshold;
    this.preMat.uniforms.uExp.value = this.exp;
    renderer.setRenderTarget(this.mips[0]);
    this.qPre.render(renderer);
    for (let i = 1; i < nMips; i++) {
      const prev = this.mips[i - 1], cur = this.mips[i];
      this.downMat.uniforms.tSrc.value = prev.texture;
      this.downMat.uniforms.uTx.value.set(1 / prev.width, 1 / prev.height);
      renderer.setRenderTarget(cur);
      this.qDown.render(renderer);
    }
    this.upMat.uniforms.uW.value = Math.min(0.76, Math.max(0.25, 0.56 * this.radius));
    for (let i = nMips - 1; i > 0; i--) {
      const src = this.mips[i], dst = this.mips[i - 1];
      this.upMat.uniforms.tSrc.value = src.texture;
      this.upMat.uniforms.uTx.value.set(1.15 / src.width, 1.15 / src.height);
      renderer.setRenderTarget(dst);
      this.qUp.render(renderer);
    }
    renderer.autoClear = oldAC;
  }
}
const bloom = new KawaseBloomPass(Math.round(innerWidth * CFG.dpr), Math.round(innerHeight * CFG.dpr), CFG.bloomMips);
bloom.enabled = Boolean(CFG.bloom);
composer.addPass(bloom);
/* ---------- DYNAMIC-IMPORT WORLD B (Ilustrasi / Ligne Claire): 0 byte JS & 0 VRAM di mode Realism sampai tombol Ilustrasi diklik! ---------- */
let _wb = null;
async function ensureWorldB() {
  if (_wb) return _wb;
  if (!ctx.worldBPromise) {
    ctx.worldBPromise = import('../world-b/index.js').then(async ({ initWorldB }) => {
      const wb = await initWorldB(ctx);
      _wb = wb;
      ctx.worldB = wb;
      return wb;
    }).catch(err => {
      ctx.worldBPromise = null;
      throw err;
    });
  }
  return ctx.worldBPromise;
}
function disposeWorldB() {
  if (_wb) {
    _wb.dispose?.();
    _wb = null;
  }
  ctx.worldB = null;
  ctx.worldBPromise = null;
  ctx.state._rescanShadows = true;
  ctx.state._staticVisDirty = true;
}
const animeWorld = {
  get celPass() { return _wb ? _wb.animeWorld.celPass : null; },
  get fx() { return _wb ? _wb.animeWorld.fx : null; },
  update(opts) { if (_wb) _wb.animeWorld.update(opts); },
  resize(w, h, dpr) { if (_wb) _wb.animeWorld.resize(w, h, dpr); },
  swapTreeAtlas(on) { if (_wb) _wb.animeWorld.swapTreeAtlas(on); },
};
const celWorldGeo = {
  update(opts) { return _wb ? _wb.celWorldGeo.update(opts) : false; },
};
const worldBArch = {
  get root() { return _wb ? _wb.worldBArch.root : null; },
  update(opts) { return _wb ? _wb.worldBArch.update(opts) : 0; },
};
const CEL_PASS = {
  get enabled() { return _wb ? _wb.animeWorld.celPass.enabled : false; },
  set enabled(v) { if (_wb) _wb.animeWorld.celPass.enabled = v; },
};
const ANIME = {
  get fx() { return _wb ? _wb.animeWorld.fx : null; },
};
/* [WAVE 2 #3 -> 2-PASS CASCADED OPTICAL BOKEH]
   Pass 1 (preMat -> rtA): 13-tap CoC-gated Gaussian pre-filter eliminates stepping & sharp-edge halos.
   Pass 2 (mat -> rt): 24/14-tap feathered Vogel disc with full 360-deg IGN phase jitter for silky miniature tilt-shift blur! */
class BokehPass extends Pass {
  constructor(w, h) {
    super();
    this.needsSwap = false;
    const hw = CFG.bokeh ? Math.max(2, Math.round(w * 0.5)) : 4;
    const hh = CFG.bokeh ? Math.max(2, Math.round(h * 0.5)) : 4;
    const opts = { type: RT_TYPE, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.rtA = new THREE.WebGLRenderTarget(hw, hh, opts);
    this.rt = new THREE.WebGLRenderTarget(hw, hh, opts);
    this.uBokehOn = { value: 1 };
    const V = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const bokehSharedGLSL = `
      uniform sampler2D tDiffuse;
      uniform vec2 uRes;
      uniform float uFocus, uBand, uStr, uScrim, uTopH, uMaxPx, uHiQ;
      varying vec2 vUv;
      float scrimAt(vec2 uv){ return smoothstep(1.0 - uTopH * 1.35, 1.0, uv.y); }
      float _ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float cocAt(vec2 uv){
        float ts = smoothstep(uBand, uBand + 0.34, abs(uv.y - uFocus)) * uStr;
        float sc = scrimAt(uv) * uScrim;
        return clamp(max(ts, sc * 1.05), 0.0, 1.35);
      }`;
    this.preMat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        tDiffuse: { value: null },
        uRes: { value: new THREE.Vector2(w, h) },
        uFocus: { value: 0.5 }, uBand: { value: CFG.tilt.band }, uStr: { value: 1 },
        uScrim: { value: 1 }, uTopH: { value: 0.16 }, uMaxPx: { value: CFG.tilt.maxPx },
        uHiQ: { value: GPU.tier >= 1 ? 1 : 0 }, uNight: U.uNight,
      },
      vertexShader: V,
      fragmentShader: `${bokehSharedGLSL}
        uniform float uNight;
        void main(){
          vec2 px = 1.0 / max(uRes, vec2(1.0));
          float coc0 = cocAt(vUv);
          float rad = coc0 * uMaxPx;
          vec3 c0 = min(max(texture2D(tDiffuse, vUv).rgb, vec3(0.0)), vec3(24.0));
          if (rad < 1.05) { gl_FragColor = vec4(c0, coc0); return; }
          float gMin = max(coc0 * 0.45, 0.06);
          vec3 sum = c0 * 0.20;
          float wSum = 0.20;
          vec2 d1[4];
          d1[0] = vec2(-0.24, -0.24); d1[1] = vec2(0.24, -0.24);
          d1[2] = vec2(-0.24,  0.24); d1[3] = vec2(0.24,  0.24);
          for (int i = 0; i < 4; i++) {
            vec2 su = clamp(vUv + d1[i] * rad * px, vec2(0.001), vec2(0.999));
            float w = 0.10 * smoothstep(0.02, gMin, cocAt(su));
            sum += min(max(texture2D(tDiffuse, su).rgb, vec3(0.0)), vec3(24.0)) * w;
            wSum += w;
          }
          vec2 d2[4];
          d2[0] = vec2(-0.44, 0.0); d2[1] = vec2(0.44, 0.0);
          d2[2] = vec2(0.0, -0.44); d2[3] = vec2(0.0,  0.44);
          for (int i = 0; i < 4; i++) {
            vec2 su = clamp(vUv + d2[i] * rad * px, vec2(0.001), vec2(0.999));
            float w = 0.065 * smoothstep(0.02, gMin, cocAt(su));
            sum += min(max(texture2D(tDiffuse, su).rgb, vec3(0.0)), vec3(24.0)) * w;
            wSum += w;
          }
          vec2 d3[4];
          d3[0] = vec2(-0.52, -0.52); d3[1] = vec2(0.52, -0.52);
          d3[2] = vec2(-0.52,  0.52); d3[3] = vec2(0.52,  0.52);
          for (int i = 0; i < 4; i++) {
            vec2 su = clamp(vUv + d3[i] * rad * px, vec2(0.001), vec2(0.999));
            float w = 0.035 * smoothstep(0.02, gMin, cocAt(su));
            sum += min(max(texture2D(tDiffuse, su).rgb, vec3(0.0)), vec3(24.0)) * w;
            wSum += w;
          }
          gl_FragColor = vec4(sum / max(wSum, 1e-4), clamp(coc0, 0.0, 1.0));
        }`
    });
    this.mat = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: {
        tDiffuse: { value: null },
        uRes: { value: new THREE.Vector2(w, h) },
        uFocus: { value: 0.5 }, uBand: { value: CFG.tilt.band }, uStr: { value: 1 },
        uScrim: { value: 1 }, uTopH: { value: 0.16 }, uMaxPx: { value: CFG.tilt.maxPx },
        uHiQ: { value: GPU.tier >= 1 ? 1 : 0 }, uNight: U.uNight,
      },
      vertexShader: V,
      fragmentShader: `${bokehSharedGLSL}
        uniform float uNight;
        void main(){
          vec2 px = 1.0 / max(uRes, vec2(1.0));
          float ts0 = smoothstep(uBand, uBand + 0.34, abs(vUv.y - uFocus)) * uStr;
          float sc = scrimAt(vUv) * uScrim;
          float coc0 = clamp(max(ts0, sc * 1.05), 0.0, 1.35);
          float rad = coc0 * uMaxPx;
          vec3 c0 = min(max(texture2D(tDiffuse, vUv).rgb, vec3(0.0)), vec3(24.0));
          if (rad < 0.35) {
            gl_FragColor = vec4(c0, 0.0);
            return;
          }
          float gMin = max(coc0 * 0.45, 0.06);
          float phi = _ign(gl_FragCoord.xy) * 6.2831853;
          vec3 sum = c0 * 0.15;
          float wSum = 0.15;
          int nT = uHiQ > 0.5 ? 14 : 10;
          float invN = 1.0 / float(nT);
          for (int i = 0; i < 14; i++) {
            if (i >= nT) break;
            float fi = float(i);
            float rN = sqrt((fi + 0.5) * invN);
            float rr = rN * rad;
            float ang = fi * 2.39996323 + phi;
            vec2 su = clamp(vUv + vec2(cos(ang), sin(ang)) * rr * px, vec2(0.001), vec2(0.999));
            vec3 c = min(max(texture2D(tDiffuse, su).rgb, vec3(0.0)), vec3(24.0));
            float cS = cocAt(su);
            float wApr = smoothstep(1.06, 0.48, rN);
            float wCoc = smoothstep(0.02, gMin, cS);
            float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
            /* Keep lush glowing bokeh orbs at night while preventing daytime blur-band brightening shift as uFocus moves! */
            float wBokeh = 1.0 + smoothstep(0.95, 3.0, luma) * mix(0.24, 0.95, uNight) * ts0;
            float w = wApr * wCoc * wBokeh;
            sum += c * w;
            wSum += w;
          }
          gl_FragColor = vec4(sum / max(wSum, 1e-4), clamp(coc0, 0.0, 1.0));
        }`
    });
    this.uniforms = this.mat.uniforms;
    this.qPre = new FullScreenQuad(this.preMat);
    this.q = new FullScreenQuad(this.mat);
  }
  get outputTexture() { return this.rt.texture; }
  setSize(w, h) {
    if (!CFG.bokeh) {
      this.rtA.setSize(4, 4);
      this.rt.setSize(4, 4);
      return;
    }
    const hw = Math.max(2, Math.round(w * 0.5)), hh = Math.max(2, Math.round(h * 0.5));
    this.rtA.setSize(hw, hh);
    this.rt.setSize(hw, hh);
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!CFG.bokeh || (this.uniforms.uStr.value < 0.005 && this.uniforms.uScrim.value < 0.005)) {
      this.uBokehOn.value = 0;
      return;
    }
    this.uBokehOn.value = 1;
    const pu = this.preMat.uniforms, mu = this.uniforms;
    const oldAC = renderer.autoClear;
    renderer.autoClear = false;
    /* Under AQ GPU pressure (fastMode) or tiny blur radius, bypass 13-tap preMat pass -> 50% cheaper bokeh! */
    const fastBokeh = Boolean(this.fastMode || (mu.uStr.value * mu.uMaxPx.value < 3.2 && mu.uScrim.value < 0.2));
    if (fastBokeh) {
      this.mat.uniforms.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(this.rt);
      this.q.render(renderer);
    } else {
      pu.uRes.value.copy(mu.uRes.value);
      pu.uFocus.value = mu.uFocus.value;
      pu.uBand.value = mu.uBand.value;
      pu.uStr.value = mu.uStr.value;
      pu.uScrim.value = mu.uScrim.value;
      pu.uTopH.value = mu.uTopH.value;
      pu.uMaxPx.value = mu.uMaxPx.value;
      pu.uHiQ.value = mu.uHiQ.value;
      pu.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(this.rtA);
      this.qPre.render(renderer);
      this.mat.uniforms.tDiffuse.value = this.rtA.texture;
      renderer.setRenderTarget(this.rt);
      this.q.render(renderer);
    }
    renderer.autoClear = oldAC;
  }
}
const bokehPass = new BokehPass(Math.round(innerWidth * CFG.dpr), Math.round(innerHeight * CFG.dpr));
bokehPass.enabled = Boolean(CFG.bokeh);
bokehPass.fastMode = Boolean(CFG.bokehFast);
composer.addPass(bokehPass);
/* REALISM ENGINE 3.0 UBER PASS:
   - Fused Half-Res Linear HDR Circular Golden-Angle Vogel Disc Bokeh (pre-AgX -> true glowing HDR bokeh orbs!)
   - Fused Jimenez Kawase Bloom + Free Mip-Derived Kodak Warm Halation
   - Single-Pass CAS Sharpen (taa.out uK=0) + Exact Rec.2020 AgX Punchy + sRGB OETF + Top Scrim + Vignette + Film Grain! */
const GRADE = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    tBloom: { value: null }, tBloomMid: { value: null },
    tBokeh: { value: null }, uBokehOn: { value: 1 },
    uBloomStr: { value: 0.25 },
    uRes: { value: new THREE.Vector2(innerWidth * CFG.dpr, innerHeight * CFG.dpr) },
    uFocus: { value: 0.5 }, uFocusUV: { value: new THREE.Vector2(0.5, 0.5) }, uBand: { value: CFG.tilt.band }, uStr: { value: 1 }, uScrim: { value: 1 }, uTopH: { value: 0.16 }, uMaxPx: { value: CFG.tilt.maxPx }, uPersp: { value: 0 },
    uNight: U.uNight, uWet: U.uWet, uStyl: U.uStyl, uRevZ: U.uRevZ, uQualityTier: U.uQualityTier, uAmt: { value: 1 }, uWarm: { value: 0 }, uWB: { value: new THREE.Vector3(1, 1, 1) }, uCel: U.uCel, uExp: { value: 1.06 },
    uHeat: U.uHeat, uFlash: U.uFlash, uCamWorldG: { value: new THREE.Matrix4() }, uSmogTexG: U.uSmogTex, uSmogXfG: U.uSmogXf, uWindG: U.uWind,
    uSunScr: { value: new THREE.Vector4(-2, -2, 0, 0) }, uMoonScr: { value: new THREE.Vector4(-2, -2, 0, 0) }, uAsp: { value: 1.5 },
    uInvProj: { value: new THREE.Matrix4() }, uSunView: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmbCol: { value: new THREE.Color(0.4, 0.4, 0.4) }, uTime: { value: 0 }, uZoomG: { value: 1.5 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth, tBloom, tBloomMid, tBokeh;
    uniform vec2 uRes, uFocusUV;
    uniform float uFocus, uBand, uStr, uScrim, uTopH, uMaxPx, uPersp, uBloomStr, uBokehOn;
    uniform float uNight, uWet, uAmt, uWarm, uCel, uExp, uAsp, uHeat, uFlash, uRevZ, uQualityTier; uniform float uStyl; uniform vec3 uWB;
    uniform vec4 uSunScr, uMoonScr;
    uniform mat4 uInvProj, uCamWorldG; uniform sampler2D uSmogTexG; uniform vec4 uSmogXfG; uniform vec3 uWindG;
    uniform vec3 uSunView, uSunCol, uAmbCol;
    uniform float uTime;
    uniform float uZoomG;
    varying vec2 vUv;
    float lum(vec3 c){ return dot(c, vec3(0.2126,0.7152,0.0722)); }
    vec3 gViewPos(vec2 uv){ float z = texture2D(tDepth, uv).r; float nz = mix(z * 2.0 - 1.0, z, uRevZ); vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, nz, 1.0); return p.xyz / p.w; }
    vec3 hueOf(vec3 c){ return c / max(lum(c), 1e-4); }
    float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    float _gH(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    float scrimAt(vec2 uv){ return smoothstep(1.0 - uTopH * 1.35, 1.0, uv.y); }
    float linD(float z){ return 1.0 / max(1.0 - z * 0.996, 0.002); }
    bool _badF(float x){ return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u || abs(x) > 6e4; }
    /* Exact Blender/Three.js r180 AgX Tone Mapping + Exact sRGB OETF (SATU kali saja di akhir pipeline Linear HDR!) */
    vec3 agxContrast(vec3 x){
      vec3 x2 = x * x, x4 = x2 * x2;
      return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
    }
    vec3 agxLinearToDisplay(vec3 color){
      const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
        vec3(0.6274, 0.0691, 0.0164),
        vec3(0.3293, 0.9195, 0.0880),
        vec3(0.0433, 0.0113, 0.8956)
      );
      const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
        vec3(1.6605, -0.1246, -0.0182),
        vec3(-0.5876, 1.1329, -0.1006),
        vec3(-0.0728, -0.0083, 1.1187)
      );
      const mat3 AgXInsetMatrix = mat3(
        vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
        vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
        vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
      );
      const mat3 AgXOutsetMatrix = mat3(
        vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
        vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
        vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
      );
      color = LINEAR_SRGB_TO_LINEAR_REC2020 * max(color, vec3(0.0));
      color = AgXInsetMatrix * color;
      color = max(color, vec3(1e-10));
      color = clamp((log2(color) + 12.47393) / 16.50000, 0.0, 1.0);
      color = agxContrast(color);
      /* AgX look REAL: kontras berpivot di mid-grey 18% (encoded 0.50) -> highlight kena matahari NAIK, bayangan turun, midtone diam
         (pow 1.20 lama menggelapkan midtone ~26% linear = sinar matahari terasa mati). Saturasi berbobot luminance:
         bayangan 0.86 (bersih, tidak biru pekat/keruh) -> midtone ~1.03 -> area kena matahari 1.20 (vivid). Mode Cel tetap pakai look lama. */
      vec3 cOld = pow(max(color, vec3(0.0)), vec3(1.20));
      cOld = mix(vec3(dot(cOld, vec3(0.2126, 0.7152, 0.0722))), cOld, 1.20);
      vec3 cNew = 0.50 + (color - 0.50) * 1.12;
      float lN = dot(cNew, vec3(0.2126, 0.7152, 0.0722));
      cNew = max(mix(vec3(lN), cNew, mix(0.86, 1.20, smoothstep(0.22, 0.62, lN))), vec3(0.0));
      color = mix(cNew, cOld, uCel);
      color = AgXOutsetMatrix * color;
      color = pow(max(vec3(0.0), color), vec3(2.2));
      vec3 lin = clamp(LINEAR_REC2020_TO_LINEAR_SRGB * color, 0.0, 1.0);
      return mix(pow(lin, vec3(1.0 / 2.4)) * 1.055 - 0.055, lin * 12.92, step(lin, vec3(0.0031308)));
    }
    void main(){
      if (uQualityTier < 0.5) {
        vec3 hdr0 = texture2D(tDiffuse, vUv).rgb;
        if (_badF(hdr0.r) || _badF(hdr0.g) || _badF(hdr0.b)) hdr0 = vec3(0.0);
        hdr0 = clamp(hdr0, 0.0, 48.0);
        vec3 hdr = hdr0 * uExp + vec3(0.10, 0.13, 0.20) * uFlash * (1.0 - uCel);
        vec3 hdrIn = mix(hdr0 * uExp, hdr * uWB, uAmt);
        vec3 disp = agxLinearToDisplay(hdrIn);
        float scTilt = scrimAt(vUv) * uScrim;
        disp *= 1.0 - 0.48 * scTilt * scTilt;
        vec2 qV = vUv - 0.5;
        disp *= 1.0 - 0.14 * smoothstep(0.38, 0.88, length(qV * vec2(uRes.x / max(uRes.y, 1.0), 1.0) * 0.9));
        vec2 fc = gl_FragCoord.xy + fract(uTime * 7.31) * vec2(113.0, 71.0);
        disp += (ign(fc) + ign(fc + vec2(37.0, 17.0)) - 1.0) * (1.0 / 255.0);
        gl_FragColor = vec4(clamp(disp, 0.0, 1.0), 1.0);
        return;
      }
      float zC = texture2D(tDepth, vUv).r;
      float rW = 1.0 - uCel;
      vec2 px = 1.0 / max(uRes, vec2(1.0));
      /* [HEAT HAZE SIANG JAKARTA] Gelombang udara konveksi panas bergoyang tipis di atas aspal terik siang hari! */
      vec2 sUv0 = vUv;
      /* [ATMOS v3] HEAT HAZE BERJANGKAR DUNIA */
      float isSkyC = uRevZ > 0.5 ? step(zC, 0.00005) : step(0.9985, zC);
      float heatK = uHeat * rW * (1.0 - isSkyC) * clamp(smoothstep(0.9, 2.2, uZoomG) + uPersp * 0.65, 0.0, 1.0);
      float hotM = 0.0;
      if (heatK > 0.02) {
        float nzC = mix(zC * 2.0 - 1.0, zC, uRevZ);
        vec4 hv = uInvProj * vec4(vUv * 2.0 - 1.0, nzC, 1.0); hv /= hv.w; vec3 hw = (uCamWorldG * hv).xyz;
        vec2 hu = clamp((hw.xz - uSmogXfG.xy) / uSmogXfG.zw, 0.0, 1.0);
        hotM = smoothstep(0.22, 0.62, texture2D(uSmogTexG, hu).r * 2.0) * (1.0 - smoothstep(0.8, 4.5, hw.y));
        if (hotM > 0.01) {
          vec2 hq = hw.xz * 0.85 - uWindG.xy * uTime * 1.1; float tH = uTime * 3.6;
          float wX = sin(hq.x * 1.7 + tH + sin(hq.y * 1.3 - tH * 0.7) * 1.4) * 0.6 + sin(hq.y * 3.1 - tH * 1.6 + hq.x * 0.8) * 0.4;
          float wY = sin(hq.y * 1.9 - tH * 1.25 + sin(hq.x * 1.1 + tH * 0.6) * 1.2) * 0.7 + 0.3;
          sUv0 = clamp(vUv + vec2(wX * 0.55, -abs(wY)) * px * heatK * hotM * 1.6, px, vec2(1.0) - px);
        }
      }
      vec3 hdr0 = texture2D(tDiffuse, sUv0).rgb;
      if (_badF(hdr0.r) || _badF(hdr0.g) || _badF(hdr0.b)) hdr0 = vec3(0.0);
      hdr0 = clamp(hdr0, 0.0, 48.0);
      if (heatK > 0.02) hdr0 += vec3(0.016, 0.012, 0.004) * heatK * hotM;
      /* SATU kali CAS Sharpen khusus di pita fokus tajam */
      float focusK = (1.0 - smoothstep(uBand, uBand + 0.22, abs(vUv.y - uFocus))) * rW;
      if (focusK > 0.01) {
        vec3 sN = max(texture2D(tDiffuse, sUv0 + vec2(0.0, px.y)).rgb, vec3(0.0));
        vec3 sS = max(texture2D(tDiffuse, sUv0 - vec2(0.0, px.y)).rgb, vec3(0.0));
        vec3 sE = max(texture2D(tDiffuse, sUv0 + vec2(px.x, 0.0)).rgb, vec3(0.0));
        vec3 sW = max(texture2D(tDiffuse, sUv0 - vec2(px.x, 0.0)).rgb, vec3(0.0));
        vec3 mn = min(hdr0, min(min(sN, sS), min(sE, sW))), mx = max(hdr0, max(max(sN, sS), max(sE, sW)));
        float casK = mix(0.0, 0.42, smoothstep(0.70, 1.40, uZoomG));
        vec3 shp = clamp(hdr0 + (hdr0 - (sN + sS + sE + sW) * 0.25) * casK, mn, mx);
        hdr0 = mix(hdr0, shp, focusK);
      }
      /* [2-STAGE LINEAR HDR OPTICAL BOKEH COMPOSITE] Full-res 4-tap soften bridges 0.25..4.5px seamlessly into half-res Vogel optical bokeh! */
      float scTilt = scrimAt(vUv) * uScrim;
      float tsTilt = smoothstep(uBand, uBand + 0.34, abs(vUv.y - uFocus)) * uStr;
      float cocTilt = clamp(max(tsTilt, scTilt * 1.05), 0.0, 1.35);
      float bMix = 0.0;
      float cocPx = cocTilt * uMaxPx;
      if (uBokehOn > 0.5 && cocPx > 0.25) {
        if (cocPx < 5.5) {
          float mr = clamp(cocPx * 0.28, 0.15, 1.35);
          vec3 ms = (
            max(texture2D(tDiffuse, clamp(sUv0 + vec2( mr,  mr) * px, px, vec2(1.0) - px)).rgb, vec3(0.0)) +
            max(texture2D(tDiffuse, clamp(sUv0 + vec2(-mr,  mr) * px, px, vec2(1.0) - px)).rgb, vec3(0.0)) +
            max(texture2D(tDiffuse, clamp(sUv0 + vec2( mr, -mr) * px, px, vec2(1.0) - px)).rgb, vec3(0.0)) +
            max(texture2D(tDiffuse, clamp(sUv0 + vec2(-mr, -mr) * px, px, vec2(1.0) - px)).rgb, vec3(0.0))
          ) * 0.25;
          hdr0 = mix(hdr0, ms, smoothstep(0.25, 2.4, cocPx) * 0.72);
        }
        if (cocPx > 1.0) {
          vec3 bokehRgb = max(texture2D(tBokeh, vUv).rgb, vec3(0.0));
          bMix = smoothstep(1.0, 4.6, cocPx);
          hdr0 = mix(hdr0, bokehRgb, bMix);
        }
      }
      vec3 hdr = hdr0 * uExp + vec3(0.10, 0.13, 0.20) * uFlash * rW;
      /* [FUSED JIMENEZ KAWASE BLOOM + SILKY SUN-KISSED LIGHT-WRAP] */
      if (uBloomStr > 0.005) {
        vec3 bFull = texture2D(tBloom, vUv).rgb;
        hdr += bFull * uBloomStr;
        float dayHalK = rW * (1.0 - smoothstep(0.15, 0.55, uNight)) * (1.0 - uWet * 0.45);
        if (dayHalK > 0.02) {
          vec3 bMid = texture2D(tBloomMid, vUv).rgb;
          vec3 halTint = mix(vec3(0.30, 0.29, 0.24), vec3(0.42, 0.26, 0.14), uWarm);
          hdr += bMid * halTint * (0.045 + 0.075 * uWarm) * dayHalK;
        }
      }
      /* 1) PERSPECTIVE SCREEN-SPACE SUN RAYS & ANAMORPHIC FLARE */
      if (uCel < 0.5 && uPersp > 0.10 && uSunScr.z > 0.02 && uNight < 0.65) {
        vec2 sUv = uSunScr.xy;
        vec2 delta = (sUv - vUv);
        float dLen = length(vec2(delta.x * uAsp, delta.y));
        float skyAcc = 0.0;
        vec2 stepUv = delta * (1.0 / 9.0);
        vec2 curUv = vUv;
        float decay = 1.0;
        for (int i = 0; i < 8; i++) {
          curUv += stepUv;
          if (curUv.x >= 0.0 && curUv.x <= 1.0 && curUv.y >= 0.0 && curUv.y <= 1.0) {
            float zd = texture2D(tDepth, curUv).r;
            skyAcc += (uRevZ > 0.5 ? step(zd, 0.00005) : step(0.9985, zd)) * decay;
          }
          decay *= 0.86;
        }
        skyAcc /= 5.1;
        vec3 sunFlareC = mix(vec3(1.0, 0.94, 0.80), vec3(1.0, 0.54, 0.20), uSunScr.w);
        float radialShaft = skyAcc * exp(-dLen * 2.2) * 0.30;
        float zSunS = texture2D(tDepth, clamp(sUv, vec2(0.002), vec2(0.998))).r;
        float sunOpen = uRevZ > 0.5 ? step(zSunS, 0.00005) : step(0.9985, zSunS);
        float streak = exp(-abs(delta.y) * 42.0) * exp(-abs(delta.x) * 3.8) * sunOpen * 0.24;
        hdr += sunFlareC * (radialShaft + streak) * uSunScr.z * uPersp * (1.0 - uWet * 0.72) * (1.0 - uNight);
      }
      /* 2) Linear Color Grading Bersih SEBELUM AgX */
      vec3 hdrReal = hdr;
      float dayG = 1.0 - smoothstep(0.35, 0.85, uNight);
      { float lH = lum(hdrReal), knee = mix(9.5, 5.2, uWarm);
        if (lH > knee) { float x = lH - knee; hdrReal *= (knee + x / (1.0 + x / (knee * 1.8))) / lH; } }
      if (rW > 0.01) {
        /* [AESTHETIC C] 4-TAP L1-CACHE CLARITY (attenuated smoothly in bokeh region so optical blur stays silky!) */
        float l0 = max(lum(hdrReal), 1e-5);
        float farC = 1.0 - smoothstep(0.30, 1.35, uZoomG);
        vec2 cr = px * (3.4 * (uRes.y / 1080.0) * (1.0 + 0.45 * farC));
        float lb = (
          log2(max(lum(texture2D(tDiffuse, clamp(vUv + vec2( cr.x,  cr.y), vec2(0.001), vec2(0.999))).rgb) * uExp, 1e-5)) +
          log2(max(lum(texture2D(tDiffuse, clamp(vUv + vec2(-cr.x,  cr.y), vec2(0.001), vec2(0.999))).rgb) * uExp, 1e-5)) +
          log2(max(lum(texture2D(tDiffuse, clamp(vUv + vec2( cr.x, -cr.y), vec2(0.001), vec2(0.999))).rgb) * uExp, 1e-5)) +
          log2(max(lum(texture2D(tDiffuse, clamp(vUv + vec2(-cr.x, -cr.y), vec2(0.001), vec2(0.999))).rgb) * uExp, 1e-5))
        ) * 0.25;
        float clarK = (0.10 + 0.035 * dayG) * (1.0 - 0.42 * farC) * rW * (1.0 - uWet * 0.4) * (1.0 - bMix * 0.85);
        hdrReal *= clamp(exp2((log2(l0) - lb) * clarK), 0.92, 1.10); /* simetris menjaga exposure konstan saat pita tilt-shift bergeser */
        if (farC > 0.005) {
          float lc = max(lum(hdrReal), 1e-5), gk = 0.03 * farC * dayG * rW * (1.0 - uWet * 0.5);
          hdrReal *= clamp(pow(lc / 0.26, gk), 0.90, 1.14);
        }
        /* [AESTHETIC D] SPLIT TONING HALUS */
        float key = smoothstep(-5.0, 0.8, log2(max(lum(hdrReal), 1e-5)));
        vec3 sunH = hueOf(max(uSunCol, vec3(1e-4))), skyH = hueOf(max(uAmbCol, vec3(1e-4)));
        float sH = (0.015 + 0.035 * uWarm) * dayG * rW, sS = (0.026 + 0.023 * dayG + 0.013 * uWarm) * rW; /* tint langit di bayangan -35% -> bayangan bersih, tidak dicat biru */
        vec3 tint = mix(vec3(1.0), skyH, (1.0 - key) * (1.0 - key) * sS) * mix(vec3(1.0), sunH, key * key * sH);
        hdrReal *= tint / max(lum(tint), 1e-4);
      }
      /* [LIGHT RIG C] ADAPTASI KROMATIK PARSIAL (von Kries) */
      hdrReal *= uWB;
      /* SATU panggilan Exact Rec.2020 AgX + Exact sRGB OETF per piksel */
      vec3 hdrIn = mix(hdr0 * uExp, mix(hdrReal, hdr, uCel), uAmt);
      vec3 disp = agxLinearToDisplay(hdrIn);
      if (uCel > 0.01) {
        float lA = lum(disp);
        float lcA = mix(lA, lA * lA * (3.0 - 2.0 * lA), 0.18);
        vec3 cAn = disp * (lcA / max(lA, 1e-4)); lA = lcA;
        cAn = mix(vec3(lA), cAn, 0.94 - 0.06 * uWet);
        vec3 shA = mix(vec3(0.92, 0.89, 1.04), vec3(0.88, 0.86, 1.06), uNight);
        vec3 hiA = mix(vec3(1.03, 0.95, 0.88), vec3(1.06, 0.88, 0.77), max(uWarm, 0.30 * (1.0 - uNight)));
        cAn *= mix(shA, hiA, smoothstep(0.16, 0.76, lA));
        cAn = cAn * 0.96 + mix(vec3(0.012, 0.008, 0.020), vec3(0.010, 0.009, 0.022), uNight) * (1.0 - lA);
        disp = mix(disp, clamp(cAn, 0.0, 1.0), uCel * uAmt);
      }
      /* [AESTHETIC E] S-curve halus setelah AgX (pivot l=0.5 -> kontras lebih nendang tanpa menggelapkan midtone) */
      { float lD = lum(disp); float lS = mix(lD, lD * lD * (3.0 - 2.0 * lD), 0.135 * rW * uAmt); disp *= lS / max(lD, 1e-4); }
      if (rW > 0.01) {
        float lD = lum(disp), lH0 = max(lum(hdrIn), 1e-4);
        vec3 ref = clamp(hdrIn * (lD / lH0), 0.0, 1.0);
        disp = mix(disp, ref, smoothstep(0.45, 0.92, lD) * 0.15 * rW * uAmt * (1.0 - uNight * 0.7));
        float mxC = max(disp.r, max(disp.g, disp.b)), mnC = min(disp.r, min(disp.g, disp.b)), satD = (mxC - mnC) / max(mxC, 1e-4);
        float vib = 0.16 * rW * uAmt * (1.0 - satD) * (1.0 - uNight * 0.45) * (1.0 - uWet * 0.25);
        disp = clamp(mix(vec3(lum(disp)), disp, 1.0 + vib), 0.0, 1.0);
      }
      /* [SR] HIGH-CRI ARCHITECTURAL FINISH ringan */
      if (rW > 0.01 && uStyl > 0.01) {
        float kS = rW * uAmt * uStyl * (1.0 - uNight * 0.65), lD = lum(disp);
        vec3 tone = mix(vec3(0.97, 1.00, 1.03), vec3(1.0, 1.0, 1.0), smoothstep(0.10, 0.52, lD));
        disp = clamp(disp * mix(vec3(1.0), tone, 0.30 * kS), 0.0, 1.0);
      }
      /* [FINAL OPTICS] Top scrim darkening + subtle radial vignette + integer-pixel film grain + anti-banding dither (fused into GRADE!) */
      disp *= 1.0 - 0.48 * scTilt * scTilt;
      { vec2 qV = vUv - 0.5;
        disp *= 1.0 - 0.18 * smoothstep(0.36, 0.86, length(qV * vec2(uRes.x / max(uRes.y, 1.0), 1.0) * 0.9));
        disp *= 1.0 + 0.028 * (_gH(floor(gl_FragCoord.xy)) - 0.5); }
      { vec2 fc = gl_FragCoord.xy + fract(uTime * 7.31) * vec2(113.0, 71.0);
        float n1 = ign(fc), n2 = ign(fc + vec2(37.0, 17.0));
        disp += (n1 + n2 - 1.0) * (1.0 / 255.0); }
      gl_FragColor = vec4(clamp(disp, 0.0, 1.0), 1.0);
    }`
});
/* [AESTHETIC] ShaderPass meng-clone uniform & membuang tekstur RT -> sambungkan ulang langsung ke tekstur & uniform live! */
GRADE.uniforms.tDepth.value = sceneDepthTex;
GRADE.uniforms.tBloom.value = bloom.outputTexture;
GRADE.uniforms.tBloomMid.value = bloom.midTexture;
GRADE.uniforms.tBokeh.value = bokehPass.outputTexture;
GRADE.uniforms.uBokehOn = bokehPass.uBokehOn;
Object.assign(GRADE.uniforms, { uInvProj: sscsPass.uniforms.uInvProj, uSunView: sscsPass.uniforms.uSunView, uSunCol: U.uSunCol, uAmbCol: U.uAmbCol, uTime: U.uTime, uCel: U.uCel, uStyl: U.uStyl, uRevZ: U.uRevZ, uQualityTier: U.uQualityTier, uHeat: U.uHeat, uFlash: U.uFlash, uSmogTexG: U.uSmogTex, uSmogXfG: U.uSmogXf, uWindG: U.uWind });
Object.assign(sscsPass.uniforms, { uAmt: GRADE.uniforms.uAmt, uFocus: GRADE.uniforms.uFocus, uBand: GRADE.uniforms.uBand, uZoomG: U.uZoom, uMoonK: U.uMoonK });
/* Share exact live tilt-shift uniform objects between bokehPass (TILTS[0]) and GRADE so frame-loop & shadows-wind-aq sync both in 1 write! */
const _tiltDpr = Math.max(1.0, Math.min(1.5, CFG.dpr));
GRADE.uniforms.uMaxPx.value = CFG.tilt.maxPx * _tiltDpr;
Object.assign(bokehPass.uniforms, {
  uRes: GRADE.uniforms.uRes,
  uFocus: GRADE.uniforms.uFocus,
  uBand: GRADE.uniforms.uBand,
  uStr: GRADE.uniforms.uStr,
  uScrim: GRADE.uniforms.uScrim,
  uTopH: GRADE.uniforms.uTopH,
  uMaxPx: GRADE.uniforms.uMaxPx,
});
composer.addPass(GRADE);
const TILTS = [bokehPass];

  Object.assign(ctx, {
    ANIME, BOKEH_PASS: bokehPass, CEL_PASS, GRADE, JIT, SA, SANE, TILTS, VOL_ZREF, _invVP, _v4, animeWorld, bloom, celWorldGeo, cloudOvlPass, composer, depthCopy, disposeWorldB, ensureWorldB, gtao, gtaoMatO, gtaoMatP, halton, renderPass, sceneDepthTex, smaa, sscsPass, taa, volPass, weatherLutPass, worldBArch
  });
}
