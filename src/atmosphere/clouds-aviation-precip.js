import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { initAviation } from './aviation.js';

export function initCloudsAviationPrecip(ctx) {
  const {
    GLSL_COMMON, JET_ARR, JET_SPEC, MOBILE, PL, R, REC, SLAB_CLIP, SX0, SX1, SZ0, SZ1, T3, U, _pedY, _xA, beamGeo, colorize, fillAttr, inView, patch, pick, pts2, rainAtSafe, rr, scene, toXZ, vehMat
  } = ctx;
const CLOUDS = [], CN = 12, CLOUD_SCALE_REF = 560;
{
  const Rc = () => Math.random(), rrc = (a, b) => a + Rc() * (b - a);
  const windBaseAng = 0.42;
  /* Skala awan prosedural Trio 0.25..0.40 -> radius dunia ~140..224 m (lebar visual ~280..480 m) tersebar seimbang di seluruh Jakarta Pusat */
  const scalePool = [0.40, 0.375, 0.355, 0.335, 0.315, 0.295, 0.275, 0.255];
  for (let i = scalePool.length - 1; i > 0; i--) { const j = Math.floor(Rc() * (i + 1)); [scalePool[i], scalePool[j]] = [scalePool[j], scalePool[i]]; }
  const anchors = [];
  const xMin = SX0 + 230, xMax = SX1 - 230, zMin = SZ0 + 230, zMax = SZ1 - 230;
  /* 8 awan utama tersebar organik Poisson-Disk di seluruh diorama dengan jarak minimal >= 420 m agar celah langit & godrays lega */
  for (let f = 0; f < 8; f++) {
    let bx = rrc(xMin, xMax), bz = rrc(zMin, zMax), bestScore = -1;
    const gx = f % 2, gz = Math.floor(f / 2);
    for (let tries = 0; tries < 32; tries++) {
      const tx = Math.max(xMin, Math.min(xMax, xMin + (xMax - xMin) * ((gx + rrc(0.12, 0.88)) / 2)));
      const tz = Math.max(zMin, Math.min(zMax, zMin + (zMax - zMin) * ((gz + rrc(0.12, 0.88)) / 4)));
      let md = 1e9;
      for (const a of anchors) md = Math.min(md, Math.hypot(tx - a[0], tz - a[1]));
      if (md > 420) { bx = tx; bz = tz; break; }
      if (md > bestScore) { bestScore = md; bx = tx; bz = tz; }
    }
    anchors.push([bx, bz]);
    const hScale = THREE.MathUtils.clamp(scalePool[f] + rrc(-0.012, 0.012), 0.25, 0.40);
    const hRad = hScale * CLOUD_SCALE_REF;
    const fSp = rrc(0.84, 1.16), fAng = windBaseAng + rrc(-0.55, 0.55);
    const flatTgt = rrc(0.76, 1.65);
    const densTgt = rrc(1.55, 2.05);
    const edgeTgt = rrc(1.22, 1.78);
    const detTgt  = rrc(0.88, 1.42);
    /* 6 hero clouds mulai matang variatif sementara 2 masih fase kondensasi awal (flatten 2.4, dens 0.45, edge 2.5) */
    const initSpawnP = f < 6 ? rrc(0.66, 0.98) : rrc(0.08, 0.36);
    const spawnDur = rrc(6.5, 9.8);
    const spawnEase = THREE.MathUtils.smoothstep(initSpawnP, 0.04, 1.0);
    const initFlat = THREE.MathUtils.lerp(2.40, flatTgt, spawnEase);
    const initDens = THREE.MathUtils.lerp(0.45, densTgt, spawnEase);
    const initEdge = THREE.MathUtils.lerp(2.50, edgeTgt, spawnEase);
    const initDet  = THREE.MathUtils.lerp(detTgt * 0.76, detTgt, spawnEase);
    const initAlpha = THREE.MathUtils.smoothstep(initSpawnP, 0.0, 0.48);
    CLOUDS.push({
      fam: f, role: 0, x: bx, z: bz, scaleBase: hScale, rad: hRad, effR: hRad, aspect: rrc(0.76, 1.24),
      curScale: hScale, velScale: 0, rainW: 0, stormW: 0, alpha: initAlpha,
      flatTarget: flatTgt, curFlat: initFlat,
      densTarget: densTgt, curDens: initDens,
      edgeTarget: edgeTgt, curEdge: initEdge,
      detTarget: detTgt, curDet: initDet,
      spawnT: initSpawnP * spawnDur, spawnDur,
      evapK: 0, dissipating: false, evapDur: rrc(9.0, 12.5),
      age: f * 24 + rrc(0, 22), maxAge: rrc(190, 310),
      swayVar: rrc(0.55, 1.45), swayFreq: rrc(0.78, 1.24), swaySpd: rrc(0.75, 1.25),
      stormSeed: 3.1 + f * 7.43 + Rc() * 4.2,
      sp: fSp, windVar: THREE.MathUtils.clamp(1.22 - (hRad - 66) / 380, 0.78, 1.22) * rrc(0.92, 1.08),
      wOffX: 0, wOffZ: 0, upY: 0, swayPh: Rc() * 6.283,
      ph: Rc() * 6.283, per: rrc(115, 240), dirA: fAng,
      yOff: rrc(-8, 12), baseY: U.uClY.value,
      seed: f * 2.37 + Rc() * 1.4, mirror: Rc() < 0.5 ? 1 : -1,
      mPh: Rc() * 6.283, mAmp: rrc(-0.18, 0.18), wxDelay: rrc(0, 0.55)
    });
  }
  /* 4 awan pendamping skala 0.25..0.31 agar mudah mendekat & bergabung saat Badai tanpa bentrok AABB */
  const satFams = [...Array(8).keys()].sort((a, b) => CLOUDS[b].scaleBase - CLOUDS[a].scaleBase).slice(0, 4);
  for (let k = 0; k < 4; k++) {
    const f = satFams[k], hero = CLOUDS[f];
    const ang = hero.dirA + (k % 2 ? 1 : -1) * rrc(0.68, 1.58);
    const sScale = THREE.MathUtils.clamp(hero.scaleBase * rrc(0.68, 0.80), 0.25, 0.31);
    const sRad = sScale * CLOUD_SCALE_REF;
    const dist = (hero.rad + sRad) * rrc(1.24, 1.56);
    const flatTgt = rrc(0.78, 1.62);
    const densTgt = rrc(1.55, 2.02);
    const edgeTgt = rrc(1.22, 1.78);
    const detTgt  = rrc(0.88, 1.42);
    const initSpawnP = k < 2 ? rrc(0.60, 0.94) : rrc(0.10, 0.38);
    const spawnDur = rrc(6.0, 9.2);
    const spawnEase = THREE.MathUtils.smoothstep(initSpawnP, 0.04, 1.0);
    const initFlat = THREE.MathUtils.lerp(2.40, flatTgt, spawnEase);
    const initDens = THREE.MathUtils.lerp(0.45, densTgt, spawnEase);
    const initEdge = THREE.MathUtils.lerp(2.50, edgeTgt, spawnEase);
    const initDet  = THREE.MathUtils.lerp(detTgt * 0.76, detTgt, spawnEase);
    const initAlpha = THREE.MathUtils.smoothstep(initSpawnP, 0.0, 0.48);
    CLOUDS.push({
      fam: f, role: 1,
      x: hero.x + Math.cos(ang) * dist, z: hero.z + Math.sin(ang) * dist,
      offX: Math.cos(ang) * dist, offZ: Math.sin(ang) * dist,
      curOffX: Math.cos(ang) * dist, curOffZ: Math.sin(ang) * dist,
      scaleBase: sScale, rad: sRad, effR: sRad, aspect: rrc(0.78, 1.20),
      curScale: sScale, velScale: 0, rainW: 0, stormW: 0, alpha: initAlpha,
      flatTarget: flatTgt, curFlat: initFlat,
      densTarget: densTgt, curDens: initDens,
      edgeTarget: edgeTgt, curEdge: initEdge,
      detTarget: detTgt, curDet: initDet,
      spawnT: initSpawnP * spawnDur, spawnDur,
      evapK: 0, dissipating: false, detached: false, evapDur: rrc(8.0, 11.2),
      age: k * 31 + rrc(0, 28), maxAge: rrc(175, 280),
      swayVar: rrc(0.60, 1.48), swayFreq: rrc(0.80, 1.26), swaySpd: rrc(0.78, 1.28),
      stormSeed: 61.3 + k * 9.17 + Rc() * 5.0,
      sp: hero.sp, windVar: rrc(0.92, 1.24), wOffX: 0, wOffZ: 0, upY: 0, swayPh: Rc() * 6.283,
      ph: Rc() * 6.283, per: rrc(95, 210), dirA: hero.dirA + rrc(-0.38, 0.38),
      yOff: hero.yOff + rrc(4, 16), baseY: U.uClY.value,
      seed: 11.4 + k * 2.91 + Rc(), mirror: -hero.mirror,
      mPh: hero.mPh, mAmp: hero.mAmp, wxDelay: hero.wxDelay + 0.20
    });
  }
}
const CDBG = +(new URLSearchParams(location.search).get('cdbg') || 0);
/* Parameter live awan Style 02 + Badai Style 03 Night Anvil (window.__cloud):
   scale 0.25..0.40, spawn flatten 2.4 -> 0.7..1.7, density 0.45 -> 1.5..2.0, edgeSoftness 2.5 -> 1.2..1.8, detailFolds 0.9..1.9! */
const CLOUD_P = window.__cloud = {
  windSpeed: 0.24, windDir: null, turbulence: 0.32, sway: 0.24,
  scale: null, density: 1.75, edgeSoftness: 1.55, detailFolds: 1.15,
  sunAzimuth: null, sunElevation: null, sunIntensity: 1.0,
  moonAzimuth: null, moonElevation: null, moonIntensity: 1.0,
  nightExposure: 0.40, haze: 0.65,
  pointerMode: 'carve', pointerSize: 4.5, trailLife: 0.44,
  /* Pengaturan fisik Cirrostratus / Cirrus 2-lapis (live-tunable di window.__cloud) */
  cirrusOpacity: 0.92, cirrusDensity: 1.0, cirrusLength: 1.0,
  cirrusSpeed: 1.0, cirrusCycle: 1.0, cirrusCurl: 0.85, cirrusHalo: 0.90,
  _liveLight: { body: 'sun', azDeg: 0, elDeg: 45, intensity: 1.0, nightExposure: 0.40 },
  respawnAll() {
    for (const c of CLOUDS) {
      c.spawnT = 0;
      c.alpha = 0;
      c.evapK = 0;
      c.dissipating = false;
      c.detached = false;
      c.age = 0;
      c.maxAge = 185 + Math.random() * 120;
      c.scaleBase = c.role === 0 ? (0.25 + Math.random() * 0.15) : (0.25 + Math.random() * 0.06);
      c.rad = c.scaleBase * CLOUD_SCALE_REF;
      c.curFlat = 2.40;
      c.flatTarget = 0.76 + Math.random() * 0.90;
      c.curDens = 0.45;
      c.densTarget = 1.55 + Math.random() * 0.50;
      c.curEdge = 2.50;
      c.edgeTarget = 1.22 + Math.random() * 0.56;
      c.detTarget = 0.88 + Math.random() * 0.54;
      c.curDet = c.detTarget * 0.76;
      c.swayVar = 0.55 + Math.random() * 0.90;
    }
  },
  get cirrus() { return this.cirrusOpacity; }, set cirrus(v) { this.cirrusOpacity = +v; },
  get edge() { return this.edgeSoftness; }, set edge(v) { this.edgeSoftness = +v; },
  get folds() { return this.detailFolds; }, set folds(v) { this.detailFolds = +v; },
  get sunAz() { return this.sunAzimuth; }, set sunAz(v) { this.sunAzimuth = v == null ? null : +v; },
  get sunEl() { return this.sunElevation; }, set sunEl(v) { this.sunElevation = v == null ? null : +v; },
  get moonAz() { return this.moonAzimuth; }, set moonAz(v) { this.moonAzimuth = v == null ? null : +v; },
  get moonEl() { return this.moonElevation; }, set moonEl(v) { this.moonElevation = v == null ? null : +v; },
  get nightExp() { return this.nightExposure; }, set nightExp(v) { this.nightExposure = THREE.MathUtils.clamp(+v, 0.30, 0.50); },
  get pr() { return this.pointerSize; }, set pr(v) { this.pointerSize = +v; },
  get trail() { return this.trailLife; }, set trail(v) { this.trailLife = +v; }
};
const CLOUD_OVL_U = { tDepth: { value: null }, uOvlRes: { value: new THREE.Vector2(innerWidth, innerHeight) }, uIsOrtho: { value: 1 } };
const cloudU = {
  uCloudCol: { value: new THREE.Color(1, 1, 1) },
  uShadeCol: { value: new THREE.Color(0.46, 0.56, 0.74) },
  uOpacity: { value: 0.98 },
  uStormK: { value: 0 },
  uOvercastK: { value: 0 },
  uSunTrue: { value: new THREE.Vector3(0, 1, 0) },
  uMoonTrue: { value: new THREE.Vector3(0, 1, 0) },
  uTodPhase: { value: new THREE.Vector4(0, 0, 0, 0) },
  uClMeta: { value: CLOUDS.map(c => new THREE.Vector4(c.baseY, c.seed, Math.cos(c.dirA), Math.sin(c.dirA))) },
  uClState: { value: CLOUDS.map(c => new THREE.Vector4(0, 0, c.alpha, c.mirror * c.aspect)) },
  uClAnim: { value: CLOUDS.map(c => new THREE.Vector4(0, 0, 0, c.swayPh || 0)) },
  uClExtra: { value: CLOUDS.map(c => new THREE.Vector4(c.curFlat, c.swayVar, c.swayFreq, c.stormSeed)) },
  uClWOff: { value: new THREE.Vector3() },
  uClWindV: { value: new THREE.Vector3(0.91, 0.41, 0.24) },
  uClShapeP: { value: new THREE.Vector4(1.75, 1.50, 1.40, 0.48) },
  uClDynP: { value: new THREE.Vector4(0.68, 4.5, 1.0, 0.24) },
  uClLightP: { value: new THREE.Vector4(1.0, 0.65, 0.40, 0.0) },
  uClLCol: { value: new THREE.Vector3(1.6, 1.5, 1.35) },
  uClAmbT: { value: new THREE.Vector3(0.42, 0.58, 0.88) },
  uClAmbB: { value: new THREE.Vector3(0.46, 0.50, 0.56) },
  uClHazeCol: { value: new THREE.Vector3(0.62, 0.74, 0.92) },
  uFlashCol: { value: new THREE.Vector3(0.82, 0.94, 1.52) },
  uFlashCoreCol: { value: new THREE.Vector3(1.15, 1.24, 1.65) },
  uFlashEnd: { value: new THREE.Vector3(0, 392, 0) },
  uFlashP: { value: new THREE.Vector4(0.11, 1.0, 360.0, 0.0) },
  uFlash2: { value: 0 },
  uFlash2Pos: { value: new THREE.Vector3(0, 440, 0) },
  uFlash2Col: { value: new THREE.Vector3(0.72, 0.86, 1.45) },
  uFlash2P: { value: new THREE.Vector4(0.06, 0.8, 480.0, 0.0) },
  uBoltCol: { value: new THREE.Vector3(1.05, 1.15, 1.62) },
  uBoltAge: { value: 0 },
  uClTrail: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 418, 0, 0)) }
};
const CL_PTR = { on: false, down: false, w: 0, clickPulse: 0, clickP: new THREE.Vector3(0, U.uClY.value + 32, 0), p: new THREE.Vector3(0, U.uClY.value + 32, 0), last: new THREE.Vector3(1e9, 0, 1e9), si: 0, stamps: Array.from({ length: 8 }, () => ({ p: new THREE.Vector3(), w: 0 })) };
const cloudMesh = new THREE.Object3D(); cloudMesh.visible = true;
const cloudVeilU = {
  uVeilK: { value: 1.0 },
  uVeilAdv: { value: new THREE.Vector2() },
  uVeilDiurnal: { value: 0.98 },
  uCirP1: { value: new THREE.Vector4(0.92, 1.0, 1.0, 1.0) },
  uCirP2: { value: new THREE.Vector4(1.0, 0.85, 0.90, 0.0) }
};
const cloudVeilMesh = new THREE.Object3D(); cloudVeilMesh.visible = true;

/* ================================================================
   FASE 3: KEDALAMAN VERTIKAL (PESAWAT 5 MASKAPAI + HELIKOPTER TWIN-TURBINE) + KEHIDUPAN AIR (PERAHU / GETEK CILIWUNG & KANAL)
   ================================================================ */
const {
  AIR_JETS, AIR_HELIS, AVIATION_MESHES, airJetMesh, airJetLights, jetBeamMesh,
  contrailMesh, heliMesh, heliRotorMesh, heliRotorDiscMesh, heliTailRotorMesh,
  heliBeamMesh, airHaloMesh, jetGeo, jetLightGeo, stepAviation
} = initAviation(ctx, { cloudU, CLOUD_OVL_U });

/* 3. Kehidupan Air: 16 Perahu / Getek Kayu + Riak Arus & Pantulan di Sungai Ciliwung & Banjir Kanal Barat! */
const RIVER_PATHS = [];
for (const wr of REC.w) {
  if ((wr.w || 0) < 7.0 || !wr.p || wr.p.length < 2) continue;
  const pl = new PL(pts2(wr.p));
  if (pl.L >= 75) RIVER_PATHS.push({ pl, w: wr.w });
}
const boatGeo = (() => {
  const gs = [], addG = (g, col, pt = 0) => { g.deleteAttribute('uv'); const n = g.index ? g.toNonIndexed() : g; colorize(n, () => col); fillAttr(n, 'aLight', 1, [0]); fillAttr(n, 'aPaint', 1, [pt]); gs.push(n); };
  /* Lambung perahu kayu / getek bambu khas Ciliwung (panjang 4.6 m, lebar 1.45 m) + pendayung + atap terpal kecil */
  addG(new THREE.BoxGeometry(4.2, 0.42, 1.38).translate(0, 0.22, 0), [0.46, 0.31, 0.18]);
  addG(new THREE.ConeGeometry(0.76, 1.15, 4).rotateZ(-Math.PI / 2).rotateX(Math.PI / 4).translate(2.55, 0.24, 0), [0.42, 0.28, 0.16]); /* haluan */
  addG(new THREE.BoxGeometry(3.8, 0.12, 1.48).translate(0, 0.45, 0), [0.22, 0.46, 0.56], 1); /* lis warna perahu */
  addG(new THREE.BoxGeometry(1.4, 0.08, 1.25).translate(0.1, 0.44, 0), [0.68, 0.56, 0.36]); /* papan bambu */
  addG(new THREE.CapsuleGeometry(0.16, 0.52, 2, 6).translate(-0.75, 0.96, 0.15), [0.88, 0.84, 0.76], 1); /* tukang perahu */
  addG(new THREE.ConeGeometry(0.28, 0.15, 7).translate(-0.75, 1.44, 0.15), [0.76, 0.64, 0.38]); /* caping bambu */
  addG(new THREE.BoxGeometry(0.06, 2.2, 0.06).rotateZ(0.32).translate(-0.55, 0.98, 0.42), [0.52, 0.40, 0.22]); /* galah bambu */
  return mergeGeometries(gs);
})();
const BOAT_PAL = ['#1d6b87', '#b5462a', '#2e7d52', '#c88d28', '#3c5a78', '#8d4b32'];
const BOATS = [];
if (RIVER_PATHS.length) {
  const totRL = RIVER_PATHS.reduce((s, r) => s + r.pl.L, 0);
  for (let i = 0; i < 16; i++) {
    let t = (i + 0.5) / 16 * totRL, rp = RIVER_PATHS[0];
    for (const r of RIVER_PATHS) { t -= r.pl.L; if (t <= 0) { rp = r; break; } }
    BOATS.push({ rp, s: R() * rp.pl.L, d: R() < 0.5 ? 1 : -1, v: rr(1.35, 2.65), lat: rr(-0.22, 0.22) * Math.max(2.0, rp.w - 3.5), ph: R() * 6.28, col: new THREE.Color(pick(BOAT_PAL, BOAT_PAL.map(() => 1))), wx: 0, wz: 0, vis: false });
  }
}
const boatMesh = new THREE.InstancedMesh(boatGeo, vehMat, Math.max(1, BOATS.length));
const boatBrake = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, BOATS.length)), 1);
boatMesh.geometry.setAttribute('aBrake', boatBrake);
boatMesh.frustumCulled = false; boatMesh.castShadow = true; boatMesh.userData.dyn = true; boatMesh.receiveShadow = true; boatMesh.layers.set(1); boatMesh.count = 0; scene.add(boatMesh);

const wakeMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { uTime: U.uTime, uSunCol: U.uSunCol, uAmbCol: U.uAmbCol, uNight: U.uNight, uMapXf: U.uMapXf },
  vertexShader: `varying vec2 vUv; varying vec3 vWPos; void main(){ vUv = uv; vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vWPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: `uniform float uTime, uNight; uniform vec3 uSunCol, uAmbCol; uniform vec4 uMapXf; varying vec2 vUv; varying vec3 vWPos;
    void main(){
      vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
      float inS = smoothstep(0.0, 5.0, min(dEdge.x, dEdge.y));
      if (inS < 0.01) discard;
      /* Kelvin V-wake: u=1 di buritan perahu -> u=0 melebar & meluruh mengikuti arus sungai */
      float u = 1.0 - vUv.x, y = abs(vUv.y - 0.5) * 2.0;
      float armPos = 0.14 + 0.72 * u;
      float vArm = 1.0 - smoothstep(0.03, 0.16 + 0.08 * u, abs(y - armPos));
      float ripple = 0.55 + 0.45 * sin(u * 26.0 - uTime * 8.5) * cos(y * 12.0);
      float trail = (1.0 - smoothstep(0.0, 0.25 + 0.35 * u, y)) * 0.32;
      float fade = smoothstep(0.0, 0.10, u) * pow(max(1.0 - u, 0.0), 1.35);
      float a = clamp((vArm * ripple + trail) * fade * inS * mix(0.68, 0.42, uNight), 0.0, 0.72);
      if (a < 0.01) discard;
      vec3 c = mix(vec3(0.84, 0.90, 0.92) * (0.45 + 0.55 * length(uSunCol * 0.5 + uAmbCol)), vec3(0.48, 0.58, 0.68), uNight);
      gl_FragColor = vec4(c, a);
    }`
});
const wakeMesh = new THREE.InstancedMesh(beamGeo, wakeMat, Math.max(1, BOATS.length));
wakeMesh.frustumCulled = false; wakeMesh.layers.set(1); wakeMesh.renderOrder = 2; wakeMesh.count = 0; scene.add(wakeMesh);

const _airM = new THREE.Matrix4(), _airQ = new THREE.Quaternion(), _airQ2 = new THREE.Quaternion(), _airQ3 = new THREE.Quaternion(), _airP = new THREE.Vector3(), _airS = new THREE.Vector3(), _boatAt = [0, 0, 0, 0];
function stepAirAndWater(dt, t) {
  const inCel = U.uCel.value > 0.35;
  stepAviation(dt, t);

  /* 3. Perahu & Getek Ciliwung / Banjir Kanal Barat + Kelvin V-Wake */
  let nb = 0;
  if (!inCel && BOATS.length) {
    for (let i = 0; i < BOATS.length; i++) {
      const b = BOATS[i];
      b.s += b.v * b.d * dt;
      if (b.s > b.rp.pl.L - 8) { b.s = b.rp.pl.L - 8; b.d = -1; }
      else if (b.s < 8) { b.s = 8; b.d = 1; }
      b.rp.pl.atInto(b.s, _boatAt);
      const x = _boatAt[0], z = _boatAt[1], tx0 = _boatAt[2], tz0 = _boatAt[3];
      const tx = tx0 * b.d, tz = tz0 * b.d;
      const bx = x + tz0 * b.lat, bz = z - tx0 * b.lat;
      b.wx = bx; b.wz = bz;
      if (!inView(bx, bz, 55)) { b.vis = false; continue; }
      b.vis = true;
      const yaw = Math.atan2(-tz, tx);
      const bob = Math.sin(t * 2.4 + b.ph) * 0.045;
      _airQ.setFromAxisAngle(_pedY, yaw);
      _airQ2.setFromAxisAngle(_xA, Math.sin(t * 1.9 + b.ph) * 0.06);
      const boatBaseY = (ctx.terrain && ctx.terrain.mode !== 'flat') ? ctx.terrain.constants.RIVER_BOAT_Y : 0.175;
      const wakeBaseY = (ctx.terrain && ctx.terrain.mode !== 'flat') ? ctx.terrain.constants.RIVER_WAKE_Y : 0.215;
      _airM.compose(_airP.set(bx, boatBaseY + bob, bz), _airQ3.copy(_airQ).multiply(_airQ2), _airS.setScalar(1));
      boatMesh.setMatrixAt(nb, _airM); boatMesh.setColorAt(nb, b.col);
      /* Riak V-wake memanjang 16 m di belakang buritan perahu */
      _airM.compose(_airP.set(bx - tx * 10.2, wakeBaseY, bz - tz * 10.2), _airQ, _airS.set(16.5, 1, 5.2));
      wakeMesh.setMatrixAt(nb++, _airM);
    }
  }
  boatMesh.visible = wakeMesh.visible = nb > 0;
  boatMesh.count = wakeMesh.count = nb;
  if (nb > 0) { boatMesh.instanceMatrix.needsUpdate = true; if (boatMesh.instanceColor) boatMesh.instanceColor.needsUpdate = true; wakeMesh.instanceMatrix.needsUpdate = true; }
}

/* ---------- HUJAN LOKAL DUAL-SCALE (55% tirai hujan regional di bawah 8 sel awan + 45% hujan jalanan rapat saat zoom dekat, NOL sub-pixel!) ---------- */
const RAIN_N = MOBILE ? 4800 : 9600, rainGeo = new THREE.InstancedBufferGeometry(); rainGeo.copy(new THREE.PlaneGeometry(0.18, 1));
const rseed = new Float32Array(RAIN_N * 3); for (let i = 0; i < rseed.length; i++) rseed[i] = R();
rainGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(rseed, 3)); rainGeo.instanceCount = RAIN_N;
const rainMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { ...U, ...CLOUD_OVL_U, uLen: { value: 12 }, uPx: { value: 1 }, uStormK: cloudU.uStormK },
  vertexShader: `${GLSL_COMMON} attribute vec3 aSeed; uniform vec3 uRainC; uniform vec3 uRainBox; uniform float uLen; uniform float uPx; uniform float uClY; uniform float uStormK; varying float vA; varying vec3 vRW; varying vec2 vRUv; varying float vSt;
    void main(){
      /* Bedakan kerapatan Hujan biasa (~58% tetes) vs Badai deras (100% seluruh 9,600 tetes aktif!) */
      bool isLocal = aSeed.x >= 0.55;
      float isStorm = clamp(uStormK, 0.0, 1.0);
      vec3 c; float intensity = 0.0; vec2 w = vec2(0.0); float fall = 40.0;
      if (!isLocal) {
        /* 55% TIRAI HUJAN REGIONAL: jatuh langsung dari perut 8 sel awan mendung uRainCell[0..7] -> jelas terlihat di overview! */
        int ci = int(min(7.0, floor((aSeed.x / 0.55) * 8.0)));
        vec4 rc = uRainCell[ci];
        if (rc.w < 0.04) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        isStorm = clamp(max(uStormK, smoothstep(1.06, 1.32, rc.w)), 0.0, 1.0);
        if (isStorm < 0.25 && hash11(aSeed.z * 73.1 + aSeed.y * 19.3) > 0.62) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        w = windAt(rc.xy, uTime) * mix(1.35, 4.35, isStorm);
        fall = mix(38.0, 74.0, isStorm);
        float topH = uClY - mix(34.0, 42.0, isStorm);
        float T = uTime * fall + aSeed.z * 213.0;
        float cyc = floor((aSeed.y * topH + T) / topH);
        float ang = hash11(cyc * 1.37 + aSeed.x * 91.7) * 6.2831853;
        float edgeJ = 0.80 + 0.24 * hash11(cyc * 2.13 + aSeed.z * 57.3);
        float rad = sqrt(fract(aSeed.z * 7.13 + hash11(cyc + aSeed.y * 19.0))) * rc.z * 0.72 * edgeJ;
        c.y = topH - mod(aSeed.y * topH + T, topH);
        float dropT = (topH - c.y) / fall;
        c.xz = rc.xy + vec2(cos(ang), sin(ang)) * rad + w * dropT * 0.62;
        vec2 rSuv = mapUV(c);
        float rSlab = smoothstep(0.0, 0.09, rSuv.x) * smoothstep(1.0, 0.91, rSuv.x) * smoothstep(0.0, 0.09, rSuv.y) * smoothstep(1.0, 0.91, rSuv.y);
        float topFade = smoothstep(topH, topH - 64.0, c.y);
        float radFade = 1.0 - smoothstep(rc.z * 0.40, rc.z * 0.82, length(c.xz - rc.xy - w * dropT * 0.36));
        /* Di overview, tirai hujan volumetrik 3D yang memimpin + jarum hujan halus tetap terbaca jelas di bawah awan! */
        intensity = clamp(rc.w, 0.0, 1.4) * rSlab * topFade * radFade * mix(1.0, 0.54, smoothstep(0.65, 1.85, uPx));
      } else {
        /* 45% HUJAN DEKAT KAMERA: terkonsentrasi di kotak sekitar kamera saat zoom in, KETAT digerbang rainAt(c.xz) -> nol hujan di daerah kering! */
        if (isStorm < 0.25 && hash11(aSeed.z * 59.7 + aSeed.x * 31.1) > 0.62) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        vec2 boxXZ = min(uRainBox.xz * 0.62, vec2(440.0));
        float boxY = min(uClY - 46.0, max(120.0, uRainBox.y * 0.85));
        w = windAt(uRainC.xz, uTime) * mix(1.35, 4.35, isStorm);
        fall = mix(38.0, 74.0, isStorm);
        float T = uTime * fall + aSeed.z * 173.0;
        float cyc = floor((aSeed.y * boxY + T) / boxY);
        vec2 normXZ = vec2(fract((aSeed.x - 0.55) / 0.45 + hash11(cyc + aSeed.z * 29.0)), fract(aSeed.z + hash11(cyc * 1.7 + aSeed.y * 41.0)));
        c.y = boxY - mod(aSeed.y * boxY + T, boxY);
        vec2 rawXZ = normXZ * boxXZ - w * ((boxY - c.y) / fall) * 0.85;
        c.xz = uRainC.xz + mod(rawXZ - uRainC.xz + boxXZ * 0.5, boxXZ) - boxXZ * 0.5;
        vec2 rSuv = mapUV(c);
        float rSlab = smoothstep(0.0, 0.09, rSuv.x) * smoothstep(1.0, 0.91, rSuv.x) * smoothstep(0.0, 0.09, rSuv.y) * smoothstep(1.0, 0.91, rSuv.y);
        float locR = rainAt(c.xz);
        isStorm = clamp(max(uStormK, smoothstep(1.06, 1.32, locR)), 0.0, 1.0);
        float boxCov = boxXZ.x / max(uRainBox.x * 0.62, 1.0);
        intensity = clamp(locR, 0.0, 1.4) * rSlab * smoothstep(boxY, boxY - 34.0, c.y) * smoothstep(0.55, 0.95, boxCov);
      }
      if (intensity <= 0.04) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
      vec3 dir = normalize(vec3(-w.x, fall, -w.y)); vec3 side = normalize(cross(dir, uCamBack) + vec3(1e-5, 0.0, 0.0));
      /* Jarum hujan tipis halus (bukan batang tebal generik!), lebih panjang & miring tajam saat Badai */
      float thick = mix(5.0, 9.0, isStorm) * uPx * mix(1.0, 1.30, uCel);
      float len = uLen * mix(1.15, 2.25, isStorm) * mix(0.90, 1.30, uCel);
      vec3 p = c + side * position.x * thick + dir * position.y * len;
      vRW = p; vRUv = uv; vSt = isStorm;
      vA = intensity * mix(0.28, 0.50, isStorm) * (0.65 + 0.55 * aSeed.z);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
  fragmentShader: `${GLSL_COMMON} uniform sampler2D tDepth; uniform vec2 uOvlRes; uniform float uIsOrtho; uniform vec3 uFlashCol; varying float vA; varying vec3 vRW; varying vec2 vRUv; varying float vSt;
    void main(){
      if (vA < 0.01) discard;
      /* 3D world-space slab envelope (BUKAN screen-space scSky discard! Hujan di atas tepi Pasar Baru tetap nyambung utuh ke perut awan tanpa kepotong diagonal!) */
      vec2 fSuv = mapUV(vRW);
      float fSlab = smoothstep(-0.005, 0.055, fSuv.x) * smoothstep(1.005, 0.945, fSuv.x) * smoothstep(-0.005, 0.055, fSuv.y) * smoothstep(1.005, 0.945, fSuv.y);
      if (fSlab < 0.01) discard;
      float scZ = texture2D(tDepth, gl_FragCoord.xy / max(uOvlRes, vec2(1.0))).r;
      bool scSky = uRevZ > 0.5 ? (scZ <= 0.00004) : (scZ >= 0.9992);
      /* Soft-depth contact + ground fade: gedung tetap mengoklusi hujan di belakangnya, sementara hujan tinggi di atas tepi slab tidak pernah dipotong! */
      float dGap = uRevZ > 0.5 ? (gl_FragCoord.z - scZ) : (scZ - gl_FragCoord.z);
      float depthSoft = scSky ? 1.0 : smoothstep(0.0, uIsOrtho > 0.5 ? 0.0038 : 0.00025, dGap);
      float gndSoft = smoothstep(0.0, 7.5, vRW.y);
      if (depthSoft * gndSoft < 0.01) discard;
      float needle = smoothstep(0.0, 0.24, vRUv.y) * smoothstep(1.0, 0.16, vRUv.y) * smoothstep(0.5, 0.08, abs(vRUv.x - 0.5));
      if (needle < 0.02) discard;
      float lampCatch = uNight > 0.02 ? texture2D(uLampTex, clamp(fSuv, 0.0, 1.0)).r * exp(-max(vRW.y, 0.0) / 48.0) * uNight : 0.0;
      vec3 baseC = mix(vec3(0.76, 0.84, 0.94), vec3(0.90, 0.98, 1.18), uCel);
      vec3 sunRim = uSunCol * (0.36 * (1.0 - uNight));
      vec3 lampGlow = vec3(1.0, 0.78, 0.44) * lampCatch * 1.9;
      vec3 flashGlow = uFlashCol * uFlash * 2.4;
      vec3 c = baseC * mix(0.92, 0.24, uNight) + sunRim + lampGlow + flashGlow;
      float alpha = min(vA * fSlab * needle * depthSoft * gndSoft * mix(1.0, 0.74, uNight) * (1.0 + lampCatch * 1.1 + uFlash * 1.4), mix(0.48, 0.72, vSt));
      gl_FragColor = vec4(c, alpha); }` });
rainMat.uniforms.uFlashCol = cloudU.uFlashCol;
const rain = new THREE.Mesh(rainGeo, rainMat); rain.frustumCulled = false; rain.layers.set(5); rain.renderOrder = 6; rain.visible = false; scene.add(rain);

/* ---------- [GLSL VOLUMETRIC FORKED LIGHTNING + VOLUMETRIC FLASH COLUMN] ----------
   Dirangkai 96 segmen fraktal midpoint-displacement, dirender SEBELUM komposit awan (cloudOvlPass -> readBuffer) agar muncul alami DARI DALAM perut awan (nol overlap di atas awan!)
   + palet spektral adaptif Pagi / Siang / Sore / Malam + dart-leader propagation & ionized violet afterglow! */
const BOLT_SEGS = 96, boltGeo = new THREE.InstancedBufferGeometry();
boltGeo.copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
const boltB0 = new Float32Array(BOLT_SEGS * 3), boltB1 = new Float32Array(BOLT_SEGS * 3), boltBW = new Float32Array(BOLT_SEGS * 4);
const boltA0 = new THREE.InstancedBufferAttribute(boltB0, 3).setUsage(THREE.DynamicDrawUsage);
const boltA1 = new THREE.InstancedBufferAttribute(boltB1, 3).setUsage(THREE.DynamicDrawUsage);
const boltAW = new THREE.InstancedBufferAttribute(boltBW, 4).setUsage(THREE.DynamicDrawUsage);
boltGeo.setAttribute('aB0', boltA0); boltGeo.setAttribute('aB1', boltA1); boltGeo.setAttribute('aBW', boltAW);
boltGeo.instanceCount = BOLT_SEGS;
const boltMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { ...U, ...CLOUD_OVL_U, uBoltOp: { value: 0 }, uBoltCol: cloudU.uBoltCol, uFlashCol: cloudU.uFlashCol, uBoltAge: cloudU.uBoltAge, uTodPhase: cloudU.uTodPhase },
  vertexShader: `${GLSL_COMMON} attribute vec3 aB0; attribute vec3 aB1; attribute vec4 aBW; uniform float uBoltOp; varying vec2 vUv; varying float vBr; varying float vOp; varying float vTop; varying float vSd;
    void main(){
      if (uBoltOp < 0.01 || aBW.x <= 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vOp = 0.0; return; }
      vec3 seg = aB1 - aB0; float len = max(length(seg), 0.01);
      vec3 dir = seg / len;
      vec3 mid = (aB0 + aB1) * 0.5;
      vec3 toEye = isOrthographic ? uCamBack : normalize(cameraPosition - mid);
      vec3 side = normalize(cross(dir, toEye) + vec3(1e-5, 0.0, 0.0));
      /* Lebar adaptif + flare lembut di titik keluar perut awan (vTop -> 0) */
      float w = aBW.x * mix(1.48, 0.62, smoothstep(0.5, 2.2, uZoom));
      float topF = clamp(aBW.z + position.y * 0.035, 0.0, 1.0);
      float emergeFlare = 1.0 + (1.0 - smoothstep(0.0, 0.14, topF)) * (1.0 - step(0.25, aBW.y)) * 0.55;
      vec3 p = mix(aB0, aB1, position.y) + side * (position.x * w * emergeFlare);
      vUv = uv; vBr = aBW.y; vOp = uBoltOp; vTop = topF; vSd = aBW.w;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
  fragmentShader: `${GLSL_COMMON} uniform sampler2D tDepth; uniform vec2 uOvlRes; uniform float uIsOrtho; uniform vec3 uBoltCol, uFlashCol; uniform float uBoltAge; uniform vec4 uTodPhase; varying vec2 vUv; varying float vBr; varying float vOp; varying float vTop; varying float vSd;
    void main(){
      if (vOp < 0.01) discard;
      float scZ = texture2D(tDepth, gl_FragCoord.xy / max(uOvlRes, vec2(1.0))).r;
      bool scSky = uRevZ > 0.5 ? (scZ <= 0.00004) : (scZ >= 0.9992);
      float dGap = uRevZ > 0.5 ? (gl_FragCoord.z - scZ) : (scZ - gl_FragCoord.z);
      float depthSoft = scSky ? 1.0 : smoothstep(-0.0002, uIsOrtho > 0.5 ? 0.0022 : 0.00018, dGap);
      if (depthSoft < 0.01) discard;
      /* Return-stroke penuh dari dalam perut awan hingga atap kota (stepped leader fisik <2ms sudah tersambung!) + gelombang arus balik naik + ranting halus padam lebih cepat */
      float surgeWave = 1.0 + 0.55 * exp(-pow((vTop - (1.0 - min(uBoltAge * 14.0, 1.0))) * 4.5, 2.0)) * (1.0 - smoothstep(0.18, 0.45, uBoltAge));
      float branchFade = mix(1.0, max(0.0, 1.0 - uBoltAge * 0.72), vBr);
      float coolK = smoothstep(0.45, 0.96, uBoltAge);
      /* Micro-kink listrik frekuensi tinggi di sepanjang inti plasma */
      float zig = (fbm(vec2(vUv.y * 12.0 + vSd * 23.0, uTime * 38.0)) - 0.5) * 0.13;
      float dx = abs(vUv.x - 0.5 + zig);
      float core   = exp(-pow(dx * 13.0, 2.0));
      float inner  = exp(-pow(dx * 4.8, 2.0));
      float corona = exp(-pow(dx * 1.9, 2.0));
      float endSoft = smoothstep(0.0, 0.035, vUv.y) * smoothstep(1.0, 0.965, vUv.y);
      /* Inti putih-panas HDR + selubung spektral (Pagi cyan berkabut / Siang putih tajam / Sore violet-lilac / Malam kobalt elektrik!) */
      vec3 hotCore = mix(vec3(11.5, 12.2, 14.5) * (0.45 + 0.55 * uBoltCol), vec3(2.8, 1.9, 5.2), coolK * 0.65);
      vec3 sheathC = mix(uBoltCol * 4.2, vec3(1.05, 0.72, 2.35), coolK * 0.72);
      vec3 auraC   = mix(uFlashCol * 1.75, vec3(0.62, 0.45, 1.55), coolK * 0.65);
      float dayPunch = mix(1.58, 1.22, uNight);
      float emergeGlow = (1.0 - smoothstep(0.0, 0.14, vTop)) * (1.0 - vBr) * 0.75;
      float groundFlash = smoothstep(0.86, 1.0, vTop) * (1.0 - vBr) * 0.65;
      vec3 col = (hotCore * core + sheathC * inner + auraC * corona * (0.78 + emergeGlow + groundFlash)) * dayPunch * surgeWave;
      float a = clamp((core * 1.25 + inner * 0.68 + corona * (0.50 + emergeGlow * 0.35 + groundFlash * 0.30)) * vOp * branchFade * mix(1.0, 0.68, vBr) * endSoft * depthSoft, 0.0, 1.0);
      gl_FragColor = vec4(col * a, a); }`
});
const boltMesh = new THREE.Mesh(boltGeo, boltMat); boltMesh.frustumCulled = false; boltMesh.layers.set(5); boltMesh.renderOrder = 8; boltMesh.visible = false; scene.add(boltMesh);

/* [VOLUMETRIC LIGHTNING FLASH SHAFT] Kolom cahaya volumetrik berbentuk kerucut dari titik keluar perut awan ke tirai hujan & kota! */
const flashBeamGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
const flashBeamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { ...U, ...CLOUD_OVL_U, uFlashCol: cloudU.uFlashCol, uFlashEnd: cloudU.uFlashEnd, uFlashP: cloudU.uFlashP, uTodPhase: cloudU.uTodPhase },
  vertexShader: `${GLSL_COMMON} uniform float uClY; uniform vec3 uFlashEnd; uniform vec4 uFlashP; varying vec2 vUv; varying vec3 vWPos;
    void main(){
      if (uFlash < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 rt = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + vec3(1e-5, 0.0, 0.0));
      float topY = max(uFlashEnd.y + 18.0, uClY - 40.0);
      float w = clamp(uFlashP.z, 200.0, 740.0) * (1.15 - position.y * 0.28) + uFlash * 165.0;
      vec3 baseP = vec3(uFlashEnd.x, 0.0, uFlashEnd.z);
      vec3 p = baseP + rt * (position.x * w) + vec3(0.0, position.y * topY, 0.0);
      vUv = uv; vWPos = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
  fragmentShader: `${GLSL_COMMON} uniform sampler2D tDepth; uniform vec2 uOvlRes; uniform float uIsOrtho; uniform vec3 uFlashCol; uniform vec4 uTodPhase; varying vec2 vUv; varying vec3 vWPos;
    void main(){
      if (uFlash < 0.02) discard;
      vec2 fSuv = mapUV(vWPos);
      float fSlab = smoothstep(-0.04, 0.06, fSuv.x) * smoothstep(1.04, 0.94, fSuv.x) * smoothstep(-0.04, 0.06, fSuv.y) * smoothstep(1.04, 0.94, fSuv.y);
      if (fSlab < 0.01) discard;
      float scZ = texture2D(tDepth, gl_FragCoord.xy / max(uOvlRes, vec2(1.0))).r;
      bool scSky = uRevZ > 0.5 ? (scZ <= 0.00004) : (scZ >= 0.9992);
      float dGap = uRevZ > 0.5 ? (gl_FragCoord.z - scZ) : (scZ - gl_FragCoord.z);
      float depthSoft = scSky ? 1.0 : smoothstep(-0.001, uIsOrtho > 0.5 ? 0.0045 : 0.0003, dGap);
      if (depthSoft < 0.005) discard;
      /* Kerucut scatter: hotspot fokus tepat di bawah lubang keluar awan (vUv.y ~ 0.86) + tirai cahaya menyebar ke hujan di bawah */
      float xCore = exp(-pow((vUv.x - 0.5) * mix(2.6, 4.4, vUv.y), 2.0));
      float xWide = exp(-pow((vUv.x - 0.5) * 1.9, 2.0));
      float cloudExit = exp(-pow((vUv.y - 0.90) * 4.2, 2.0)) * 0.72;
      float yShaft = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
      float rays = 0.70 + 0.30 * fbm(vec2(vUv.x * 13.0, vUv.y * 2.4 - uTime * 3.2));
      float mornFog = uTodPhase.x * (1.0 - uNight);
      float todScale = mix(mix(0.30, 0.42, mornFog), 0.56, uNight);
      float k = (xCore * yShaft * 0.85 + xWide * cloudExit) * rays * uFlash * todScale * depthSoft * fSlab;
      gl_FragColor = vec4(uFlashCol * 0.92 * k, k); }`
});
const flashBeam = new THREE.Mesh(flashBeamGeo, flashBeamMat); flashBeam.frustumCulled = false; flashBeam.layers.set(5); flashBeam.renderOrder = 7; flashBeam.visible = false; scene.add(flashBeam);
/* [OPSI A] Stiker asap/uap billboard jalanan dihapus — pasca-hujan cukup dari kilau aspal basah & pantulan genangan bersih! */
const steamMesh = { visible: false };
// percikan: cincin yang mengembang di tanah, juga ditambatkan ke dunia; tiap instance punya fase sendiri (di Anime: cincin ganda grafis 12 fps!)
const SPL_N = T3(700, 1500, 2600), splGeo = new THREE.InstancedBufferGeometry(); splGeo.copy(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
{ const a = new Float32Array(SPL_N * 3); for (let i = 0; i < a.length; i++) a[i] = R(); splGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(a, 3)); splGeo.instanceCount = SPL_N; }
const splMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U },
  vertexShader: `${GLSL_COMMON} attribute vec3 aSeed; uniform vec3 uRainC; uniform vec3 uRainBox; varying vec2 vUv; varying float vT; varying float vLocR;
    void main(){ float tS = mix(uTime, uCelT, uCel); float per = 0.55 + aSeed.z * 0.35, ph = tS / per + aSeed.x * 7.0, cyc = floor(ph); vT = fract(ph);
      vec2 tile = min(uRainBox.xz, vec2(220.0)); vec2 base = (vec2(hash11(cyc + aSeed.y * 13.0), hash11(cyc * 1.3 + aSeed.x * 29.0))) * tile;
      vec2 xz = uRainC.xz + mod(base - uRainC.xz + tile * 0.5, tile) - tile * 0.5; vUv = uv; float sz = (0.25 + vT * 0.9) * mix(1.0, 1.55, uCel);
      vLocR = rainAt(xz);
      gl_Position = vLocR > 0.02 ? projectionMatrix * viewMatrix * vec4(xz.x + position.x * sz, 0.615, xz.y + position.z * sz, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
  fragmentShader: `uniform float uCel; varying vec2 vUv; varying float vT; varying float vLocR; void main(){ if (vLocR < 0.02) discard; float r = length(vUv - 0.5) * 2.0;
    float r1 = smoothstep(0.12, 0.0, abs(r - 0.8));
    float r2 = smoothstep(0.08, 0.0, abs(r - 0.45)) * uCel * 0.85;
    float ring = max(r1, r2) * (1.0 - vT);
    if (ring < 0.01) discard;
    vec3 col = mix(vec3(0.82, 0.87, 0.94), vec3(0.92, 1.02, 1.15), uCel);
    gl_FragColor = vec4(col, ring * min(vLocR, 1.2) * mix(0.55, 0.88, uCel)); }` });
const splash = new THREE.Mesh(splGeo, splMat); splash.frustumCulled = false; splash.layers.set(1); splash.visible = false; scene.add(splash);
const REAL_JETS = [];
for (const [cx, cz, ring, JN0, y0] of JET_SPEC) { const JN = Math.round(JN0 * 2.2);
  const jg = new THREE.InstancedBufferGeometry(); jg.copy(new THREE.IcosahedronGeometry(Math.max(0.07, ring * 0.0055), 0)); /* tetesan kecil, direntang searah kecepatan di shader → terbaca pancaran air, bukan gumpal kapas */
  const js = new Float32Array(JN * 2); for (let i = 0; i < JN; i++) { js[i * 2] = R(); js[i * 2 + 1] = R(); }
  jg.setAttribute('aJ', new THREE.InstancedBufferAttribute(js, 2)); jg.instanceCount = JN;
  const jm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uC: { value: new THREE.Vector3(cx, y0, cz) }, uRing: { value: ring } },
    vertexShader: `${GLSL_COMMON} attribute vec2 aJ; uniform vec3 uC; uniform float uRing; varying float vA;
      void main(){ float outer = step(aJ.x, 0.7); float ring = mix(uRing * 0.38, uRing, outer); float n = mix(8.0, 24.0, outer); float jet = floor(aJ.x * 1000.0); float an = (mod(jet, n) / n) * 6.2831;
        float k = clamp(uRing / 18.0, 0.25, 1.0); float T = 2.4 * sqrt(k); float t = fract(uTime / T + aJ.y) * T; vec2 dir = vec2(cos(an), sin(an));
        float up = mix(16.0, 11.0, outer) * k; float out_ = mix(1.2, -2.2, outer) * k;
        vec3 p = uC + vec3(dir.x*ring, 0.0, dir.y*ring) + vec3(dir.x*out_*t, up*t - 4.9*t*t, dir.y*out_*t); p.xz += windAt(uC.xz, uTime) * 0.12 * t * t;
        vA = (1.0 - t/T) * step(0.0, p.y - uC.y) * 0.5; vec3 vel = vec3(dir.x*out_, up - 9.8*t, dir.y*out_); vec3 vd = normalize(vel + vec3(1e-4)); float st = clamp(length(vel) * 0.07, 1.0, 3.2);
        vec3 q = position * (1.0 + t*0.9); q += vd * dot(q, vd) * (st - 1.0); /* rentang searah lintasan: pancaran kontinu */ gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0); }`,
    fragmentShader: `uniform float uNight; varying float vA; void main(){ gl_FragColor = vec4(mix(vec3(0.92,0.95,0.97), vec3(1.4,1.3,1.1), uNight), vA); }` });
  const jets = new THREE.Mesh(jg, jm); jets.frustumCulled = false; jets.layers.set(1); scene.add(jets); REAL_JETS.push(jets);
}
/* semburan menari (kolam besar): tiap nozzle = tabung air menengah vertikal yang bergelombang tinggi lewat lift & jatuh,
   busur menyilang dari baris tepi; sudut lift = gelombang sinus sepanjang barisan + sedikit hembusan angin */
if (JET_ARR.length) { const JN = JET_ARR.length;
  const jg = new THREE.InstancedBufferGeometry(); jg.copy(new THREE.IcosahedronGeometry(0.06, 0));
  const js = new Float32Array(JN * 4); JET_ARR.forEach(([x, z, st, ph], i) => { js[i * 4] = x; js[i * 4 + 1] = z; js[i * 4 + 2] = st; js[i * 4 + 3] = ph; });
  jg.setAttribute('aJ4', new THREE.InstancedBufferAttribute(js, 4)); jg.instanceCount = JN;
  const jm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U },
    vertexShader: `${GLSL_COMMON} attribute vec4 aJ4; varying float vA; varying float vL;
      void main(){ float st = aJ4.z, ph = aJ4.w, T = 2.4;
        float lift = 0.5 + 0.5 * sin(uTime * 1.1 + ph * 6.2831); /* gelombang koreografi sepanjang barisan */
        float up = st > 0.5 ? mix(6.0, 13.5, lift) : mix(3.2, 7.0, lift);
        vec3 base = vec3(aJ4.x, 0.42, aJ4.y);
        float tt = fract(uTime / T + ph) * T;
        vec3 p = base + vec3(0.0, up * tt - 4.9 * tt * tt, 0.0); vec3 vel = vec3(0.0, up - 9.8 * tt, 0.0);
        vec2 W = windAt(aJ4.xy, uTime); p.xz += W * 0.05 * tt * tt;
        vA = (1.0 - tt / T) * step(0.0, p.y - 0.42) * 0.42; vL = lift;
        vec3 vd = normalize(vel + vec3(1e-4, 0.0, 0.0)); float st2 = clamp(length(vel) * 0.07, 1.0, 3.0);
        vec3 q = position * (1.0 + tt * 0.8); q += vd * dot(q, vd) * (st2 - 1.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0); }`,
    fragmentShader: `uniform float uNight; varying float vA; varying float vL; void main(){ gl_FragColor = vec4(mix(vec3(0.92,0.95,0.97), vec3(1.5,1.25,1.0), uNight) * (0.85 + 0.3 * vL), vA); }` });
  const jets = new THREE.Mesh(jg, jm); jets.frustumCulled = false; jets.layers.set(1); scene.add(jets); REAL_JETS.push(jets); }

  Object.assign(ctx, {
    AIR_JETS, AIR_HELIS, AVIATION_MESHES, BOATS, BOLT_SEGS, CDBG, CLOUDS, CLOUD_OVL_U, CLOUD_P, CL_PTR, CN, REAL_JETS, airHaloMesh, airJetLights, airJetMesh, boatMesh, boltA0, boltA1, boltAW, boltB0, boltB1, boltBW, boltMat, boltMesh, cloudMesh, cloudU, cloudVeilMesh, cloudVeilU, contrailMesh, flashBeam, heliBeamMesh, heliMesh, heliRotorDiscMesh, heliRotorMesh, heliTailRotorMesh, jetBeamMesh, jetGeo, jetLightGeo, rain, rainMat, splash, steamMesh, stepAirAndWater, wakeMesh
  });
}
