import * as THREE from 'three';
import { animate, stagger } from 'motion';
import { runGeoAudit } from '../world/arch/geo-audit.js';

export async function initFrameLoop(ctx) {
  const {
    $, AIR_HELIS, AIR_JETS, ANIME, AQ, AVIATION_MESHES, BEACON, CAM, CEL, CELESTIAL, CEL_PASS, CFG, CITY_SCHED, CLOUDS, CLOUD_P, CL_PTR, CN, D, DYN, ENV, FT, GPU, GRADE, GRASS_K, JIT, LAMP_CONES, LMAP, LMK_DETAIL, MOBILE, MODB, MODS, MOUSE, PICK, PITCH, PROF, RAIN_CELLS, REAL_BLDG, REAL_JETS, REDUCED, REFL_HIDE, REV_Z, SA, SD, SH, SKY_UNI, STOPS, SW, SX0, SX1, SZ0, SZ1, TGROUPS, TILTS, TRAINS, TRAIN_MESHES, TREE_STATS, U, VMESH, VOL_ZREF, WATER_MESHES, WF, WIND, _cTmp, _cVolMul, _invVP, _tgtV, _v4, airJetMesh, animeWorld, aoCam, applyCamera, applyQ, bloom, boatMesh, boltMesh, celWorldGeo, cfdBikeMesh, clock, clockEl, cloudMesh, cloudOvlPass, cloudU, cloudVeilMesh, cloudVeilU, composer, contrailMesh, depthCopy, drawMini, dust, dustMat, fallMat, falling, fillL, fitShadow, flashBeam, fmt, focus, getWibHour, gpuTimerBegin, gpuTimerEnd, grass, grassGeo, grassU, groundAt, gtao, gustAt, halton, heliBeamMesh, heliMesh, heliRotorMesh, hemi, jetGeo, jetLightGeo, loaderSet, moteMat, motes, ndc, ojolQueueMesh, ortho, pedMesh, persp, phaseEl, phaseOf, pklGlowMesh, placeRim, placeScrim, pm, project, ptrs, rain, rainMat, ray, renderCityShadow, renderDynShadow, renderSunShadow, renderer, resize, resolveHover, ribMesh, rimL, scene, sceneDepthTex, setCel, setOutline, setProj, shadowFrame, shadowFrameEnd, showTip, skyDome, smaa, sprayMesh, sscsPass, steamMesh, stepAQ, stepAirAndWater, stepBirds, stepFX, stepFlags, stepLivingCity, stepOutline, stepPeds, stepSnake, stepSweep, stepTraffic, stepTrain, stepWind, sun, taa, tick0, timeEl, tip, tipwrap, toXZ, toggleCel, toggleGray, umbMesh, unpin, updView, updateHUD, updateLabels, updatePhaseUI, updateSignals, updateSky, updateTreeLOD, viewH, volPass, wakeMesh, waterMat, windAt, windBase, worldBArch
  } = ctx;
const BENCH = window.__bench = { freeze: false, t: 0, cap: null };
/* [WATER ENGINE 3.0] Single-pass zero-re-render optical water + time-of-day puddles:
   planar reflection render target disabled completely (cuts scene traversal & GPU draw calls in HALF!) */
U.uWaterReflOn.value = 0;
ctx.resizeWaterRefl = () => {};
function renderWaterReflection() {
  U.uWaterReflOn.value = 0;
}
let _rafId = 0, _lastRenderT = 0, _lastRafT = 0, _dispMs = 16.67, _dispN = 0, _airHiddenInCel = false, _wbIdleStartMs = 0;
let _faultBurst = 0, _faultWindowStart = 0, _lastFaultMsg = '';
const _sim = {
  trAcc: 0, trLastN: 0, trInit: false, airInit: false,
  tnAcc: 0.016, pedAcc: 0.022, livAcc: 0.012, airAcc: 0.032,
  bgSlot: 0, bgDt: new Float32Array(6),
};
const _workSamples = [];
const _drawBufSz = new THREE.Vector2();
const _clRayPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -U.uClY.value);
const _clRayHit = new THREE.Vector3();
const _clRayTmp = new THREE.Vector3();
function raycastCloudAt(sx, sy) {
  if (!cloudMesh.visible || CLOUD_P.pointerMode === 'off') return null;
  const vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  ndc.set(sx / vpW * 2 - 1, -(sy / vpH) * 2 + 1);
  ray.setFromCamera(ndc, ctx.state.cam);
  let planeY = U.uClY.value + 38, bestD = 1e9, hitIdx = -1, hitDirect = false;
  for (let i = 0; i < CN; i++) {
    const c = CLOUDS[i];
    if (c.alpha < 0.08) continue;
    const cy = c.baseY + c.effR * 0.24;
    _clRayTmp.set(c.x, cy, c.z);
    const dRay = ray.ray.distanceToPoint(_clRayTmp);
    if (dRay < c.effR * 1.38) {
      const camD = ray.ray.origin.distanceTo(_clRayTmp);
      if (camD < bestD) { bestD = camD; planeY = cy; hitIdx = i; hitDirect = (c.alpha > 0.15 && dRay < c.effR * 0.95); }
    }
  }
  _clRayPlane.constant = -planeY;
  if (!ray.ray.intersectPlane(_clRayPlane, _clRayHit)) return null;
  return { hit: _clRayHit, idx: hitIdx, direct: hitDirect };
}
function triggerCloudClickAt(sx, sy, isClickRelease) {
  const res = raycastCloudAt(sx, sy);
  if (!res || res.idx < 0 || !res.direct || cloudU.uOpacity.value <= 0.15) return false;
  CL_PTR.p.copy(res.hit);
  CL_PTR.clickP.copy(res.hit);
  CL_PTR.on = true;
  CL_PTR.idle = 0;
  CL_PTR.clickPulse = isClickRelease ? 1.0 : Math.max(CL_PTR.clickPulse || 0, 0.78);
  CL_PTR.w = Math.max(CL_PTR.w, isClickRelease ? 1.12 : 0.96);
  const st = CL_PTR.stamps[CL_PTR.si = (CL_PTR.si + 1) % 8];
  st.p.copy(res.hit);
  st.w = isClickRelease ? 1.15 : 0.96;
  CL_PTR.last.copy(res.hit);
  /* Klik langsung di awan badai aktif -> picu kilatan petir lokal interaktif di titik klik! */
  if (isClickRelease && res.idx >= 0) {
    const c = CLOUDS[res.idx];
    const isSt = !!(c && c.stormW > 0.30);
    ctx.audio?.playCloudClick?.(isSt, sx);
    if (isSt && ctx.triggerStrikeAt) {
      ctx.triggerStrikeAt(c.fam, res.hit);
    }
  }
  return true;
}
ctx.onCloudPointerDown = (sx, sy) => triggerCloudClickAt(sx, sy, false);
ctx.onCloudClick = (sx, sy) => triggerCloudClickAt(sx, sy, true);
function freezeStaticMatrices() {
  const freezeObj = o => {
    if (!o || o.userData?.dyn || o.userData?.isTreeLOD) return;
    o.updateMatrixWorld(true);
    o.matrixAutoUpdate = false;
  };
  for (const m of REAL_BLDG) freezeObj(m);
  for (const m of MODS) freezeObj(m);
  for (const d of LMK_DETAIL) freezeObj(d.m);
  for (const m of PICK) freezeObj(m);
  scene.traverse(o => {
    if (o.isMesh && o.userData?.staticFreeze && o.matrixAutoUpdate) freezeObj(o);
  });
}
ctx.freezeStaticMatrices = freezeStaticMatrices;
function scheduleNext() {
  if (ctx.state.__warming || ctx.state.contextLost || window.__pause || document.hidden) return;
  _rafId = requestAnimationFrame(tick);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (_rafId) { cancelAnimationFrame(_rafId); _rafId = 0; }
  } else if (!ctx.state.__warming && !ctx.state.contextLost && !window.__pause) {
    clock.getDelta();
    AQ.last = performance.now();
    _lastRenderT = 0;
    _lastRafT = 0;
    if (!_rafId) _rafId = requestAnimationFrame(tick);
  }
});
let _lastInCelVis = null, _lastSchedH = -999, _lastSchedDay = -1, _lastSkyT = -1e9, _lastSkyH = -999, _lastSkyR = -1, _lastSkyL = null, _lastMiniX = 1e9, _lastMiniZ = 1e9;
function applyWorldModeVisibility(inCel, force = false) {
  if (!force && inCel === _lastInCelVis) return;
  _lastInCelVis = inCel;
  ctx.state._staticVisDirty = true;
  for (let i = 0; i < REAL_BLDG.length; i++) REAL_BLDG[i].visible = !inCel;
  ctx.placeStreamer?.setVisible(!inCel);
  const vm = ctx.VMESH || {};
  for (const k in vm) vm[k].visible = !inCel;
  for (let i = 0; i < REAL_JETS.length; i++) REAL_JETS[i].visible = !inCel;
  if (inCel) {
    if (ctx.umbMesh) ctx.umbMesh.visible = false;
    if (ctx.cfdBikeMesh) ctx.cfdBikeMesh.visible = false;
    if (ctx.ojolQueueMesh) ctx.ojolQueueMesh.visible = false;
    if (ctx.pklGlowMesh) ctx.pklGlowMesh.visible = false;
    if (ctx.sprayMesh) ctx.sprayMesh.visible = false;
    if (ctx.boatMesh) ctx.boatMesh.visible = false;
    if (ctx.wakeMesh) ctx.wakeMesh.visible = false;
    for (let i = 0; i < AVIATION_MESHES.length; i++) AVIATION_MESHES[i].visible = false;
  }
  updateTreeLOD(true);
}
ctx.applyWorldModeVisibility = applyWorldModeVisibility;
function tick(rafNow) {
  _rafId = 0;
  if (ctx.state.contextLost) return;
  let _shouldReschedule = true;
  try {
    tickBody(rafNow);
    _faultBurst = 0;
  } catch (err) {
    ctx.state._loopFaultCount = (ctx.state._loopFaultCount || 0) + 1;
    const nowErr = performance.now();
    if (nowErr - _faultWindowStart > 1000) { _faultWindowStart = nowErr; _faultBurst = 0; }
    _faultBurst++;
    const msg = String(err?.stack || err?.message || err);
    if (msg !== _lastFaultMsg || _faultBurst <= 3) {
      _lastFaultMsg = msg;
      console.error(`[JakSim tick fault #${ctx.state._loopFaultCount}]`, err);
    }
    if (_faultBurst >= 10) {
      _shouldReschedule = false;
      console.error('[JakSim] Circuit breaker halted frame loop after 10 consecutive faults in 1s');
    }
  } finally {
    shadowFrameEnd();
    if (_shouldReschedule && !ctx.state.__warming && !window.__pause) scheduleNext();
    else if (window.__pause) window.__resume = () => { window.__pause = false; scheduleNext(); };
  }
}
function tickBody(rafNow) {
  /* Display-Hz-aware Adaptive FPS Cap: hanya aktif saat display refresh nyata jauh di atas fpsCap (mis. 120Hz ProMotion -> 60fps, atau SwiftShader -> 30fps). Nol drop frame di 60Hz/75Hz! */
  const nowP = typeof rafNow === 'number' ? rafNow : performance.now();
  if (_lastRafT > 0) {
    const rd = nowP - _lastRafT;
    if (rd > 3 && rd < 40 && _dispN < 24) {
      _dispMs = _dispN === 0 ? rd : (_dispMs * 0.8 + rd * 0.2);
      _dispN++;
    }
  }
  _lastRafT = nowP;
  if (!ctx.state.__warming && !BENCH.cap && CFG.fpsCap && CFG.fpsCap < 115) {
    const minMs = 1000 / CFG.fpsCap;
    const needCap = GPU.isSoftware || (_dispN >= 6 && _dispMs < (minMs - 2.5));
    if (needCap) {
      if (_lastRenderT && (nowP - _lastRenderT) < (minMs - 3.5)) {
        return;
      }
      _lastRenderT = nowP;
    }
  }
  const _tWork0 = performance.now();
  if (PROF) ctx.state._pt = _tWork0;
  const dt = BENCH.freeze ? (clock.getDelta(), 0) : Math.min(0.05, clock.getDelta()), t = BENCH.freeze || BENCH.freezeT ? BENCH.t : clock.elapsedTime; ctx.state.frame++; /* freezeT: angin/air beku, kamera tetap berpegas seperti dipakai user */
  const vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  const fullCel = CEL.cur > 0.99;
  U.uTime.value = t; ctx.state.simT += dt;
  if (ctx.state.PLAY) { ENV.hour = (ENV.hour + dt / 6) % 24; timeEl.value = ENV.hour; }
  if (Math.abs(ENV.hour - _lastSchedH) >= 0.015 || CITY_SCHED.dayMode !== _lastSchedDay) {
    _lastSchedH = ENV.hour; _lastSchedDay = CITY_SCHED.dayMode;
    CITY_SCHED.update(ENV.hour);
  }
  { const ck = fmt(ENV.hour);
    if (ck !== window.__lastCk) { clockEl.textContent = ck; window.__lastCk = ck; }
    updatePhaseUI(ENV.hour); }
  /* Integrasikan kamera & matriks proyeksi SEBELUM skyDome/CELESTIAL/orrery/lens-flare agar bebas 1-frame lag & Halton jitter lama! */
  { const w = REDUCED ? 60 : THREE.MathUtils.lerp(2.4, 9.5, THREE.MathUtils.smoothstep(t, 0.4, 3.4)), n = 3, h = dt / n;
    for (let s = 0; s < n; s++) for (const key of ['x', 'z', 'lz', 'yaw']) {
      const wk = key === 'lz' ? (REDUCED ? 60 : w * 0.74) : w; // zoom berpegas lebih halus seperti lensa sinema, pan tetap responsif
      const g = key === 'lz' ? Math.log(CAM.goal.zoom) : CAM.goal[key], c = key === 'lz' ? Math.log(CAM.cur.zoom) : CAM.cur[key];
      const v = CAM.vel[key] + (wk * wk * (g - c) - 2 * wk * CAM.vel[key]) * h; CAM.vel[key] = v; const nc = c + v * h;
      if (key === 'lz') CAM.cur.zoom = Math.exp(nc); else CAM.cur[key] = nc; }
    const dp = CAM.goal.proj - CAM.projLin;
    if (Math.abs(dp) > 1e-5) {
      const step = REDUCED ? 1 : dt / 0.48;
      CAM.projLin = Math.abs(dp) <= step ? CAM.goal.proj : CAM.projLin + Math.sign(dp) * step;
      const u = THREE.MathUtils.clamp(CAM.projLin, 0, 1);
      CAM.cur.proj = u * u * u * (u * (u * 6 - 15) + 10);
      CAM.vel.proj = dp;
    } else { CAM.projLin = CAM.goal.proj; CAM.cur.proj = CAM.goal.proj; CAM.vel.proj = 0; } }
  applyCamera();
  ctx.state.cam.updateMatrixWorld();
  const skyDirty = !_lastSkyL || Math.abs(ENV.hour - _lastSkyH) > 0.004 || Math.abs((ENV.rainT || 0) - _lastSkyR) > 0.004 || (t - _lastSkyT) >= 0.10 || (ctx.state.frame % 6 === 0);
  const L = skyDirty ? ((_lastSkyT = t, _lastSkyH = ENV.hour, _lastSkyR = ENV.rainT || 0, _lastSkyL = updateSky(dt).L)) : _lastSkyL;
  ctx.stepWindClock?.(dt, t, false);
  skyDome.position.copy(ctx.state.cam.position);
  const skyR = Math.max(500, ctx.state.cam.far * 0.86), orbDist = skyR * 0.92;
  /* CONSTANT ANGULAR SIZE di mode Perspektif: ukuran Matahari & Bulan di layar konstan (~4% tinggi layar) walau zoom in rapat ke jendela gedung! */
  const perspK = THREE.MathUtils.smoothstep(CAM.cur.proj, 0.15, 0.60);
  const orbScale = ctx.state.cam.isPerspectiveCamera
    ? orbDist * Math.tan(THREE.MathUtils.degToRad(Math.max(1.0, persp.fov) * 0.5)) * 0.088
    : orbDist * 0.036;
  skyDome.scale.setScalar(skyR);
  /* Infinite Skybox Sun & Moon (depth = 0.99999 di belakang seluruh kota, khusus Perspektif; di Ortho diserahkan ke Orrery macro!) */
  CELESTIAL.sunGroup.position.copy(ctx.state.cam.position).addScaledVector(CELESTIAL.sunDir, orbDist);
  CELESTIAL.sunGroup.scale.setScalar(orbScale);
  CELESTIAL.moonGroup.position.copy(ctx.state.cam.position).addScaledVector(CELESTIAL.moonDir, orbDist);
  CELESTIAL.moonGroup.scale.setScalar(orbScale);
  CELESTIAL.sunHalo.quaternion.copy(ctx.state.cam.quaternion);
  CELESTIAL.moonHalo.quaternion.copy(ctx.state.cam.quaternion);
  CELESTIAL.sunGroup.visible = perspK > 0.01 && CELESTIAL.sunCoreMat.uniforms.uVis.value > 0.01;
  CELESTIAL.moonGroup.visible = perspK > 0.01 && CELESTIAL.moonCoreMat.uniforms.uVis.value > 0.01;
  CELESTIAL.sunHaloMat.uniforms.uVis.value = CELESTIAL.sunCoreMat.uniforms.uVis.value * perspK;
  CELESTIAL.moonHaloMat.uniforms.uVis.value = CELESTIAL.moonCoreMat.uniforms.uVis.value * perspK;
  CELESTIAL.orrery.update({ sunDir: CELESTIAL.sunDir, moonDir: CELESTIAL.moonDir, warm: SKY_UNI.uWarmS.value, night: U.uNight.value, proj: CAM.cur.proj, zoom: CAM.cur.zoom, cam: ctx.state.cam });
  /* Proyeksikan posisi 3D Matahari & Bulan ke screen-UV memakai matriks kamera bersih frame ini! */
  { GRADE.uniforms.uAsp.value = vpW / vpH; GRADE.uniforms.uZoomG.value = CAM.cur.zoom;
    const projOrb = (grp, vis, warm, out) => {
      if (vis < 0.02) { out.set(-2, -2, 0, 0); return; }
      _v4.set(grp.position.x, grp.position.y, grp.position.z, 1).applyMatrix4(ctx.state.cam.matrixWorldInverse).applyMatrix4(ctx.state.cam.projectionMatrix);
      if (_v4.w <= 0) { out.set(-2, -2, 0, 0); return; }
      const sx = (_v4.x / _v4.w) * 0.5 + 0.5, sy = (_v4.y / _v4.w) * 0.5 + 0.5;
      const edgeF = THREE.MathUtils.smoothstep(1.35 - Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5)), 0, 0.55);
      out.set(sx, sy, vis * edgeF, warm);
    };
    projOrb(CELESTIAL.sunGroup, CELESTIAL.sunCoreMat.uniforms.uVis.value, SKY_UNI.uWarmS.value, GRADE.uniforms.uSunScr.value);
    projOrb(CELESTIAL.moonGroup, CELESTIAL.moonCoreMat.uniforms.uVis.value, 0, GRADE.uniforms.uMoonScr.value); }
  /* titik asal berkas di layar dihitung di shaftAnchor() saat pass volumetrik di-render (matriks kamera final frame ini) */
  { const BU = volPass.blurMat.uniforms; BU.uJ.value = 0;
    const sy0 = CELESTIAL.sunDir.y; BU.uMix.value = ((sy0 > 0 ? 1 - THREE.MathUtils.smoothstep(sy0, 0.10, 0.62) : 0) * (1 - U.uNight.value) + 0.36 * U.uNight.value) * (1 - ENV.rainT * 0.6); }
  pm('sky+cam'); stepFX(dt); updView(); placeRim(); pm('applyCam/fx');
  { const p = CAM.cur.proj, camDist = ctx.state.cam === ortho ? D : persp.position.distanceTo(_tgtV.set(CAM.cur.x, 0, CAM.cur.z));
    const span = THREE.MathUtils.lerp(viewH(CAM.cur.zoom) * 0.707, Math.min(camDist * 0.55, viewH(CAM.cur.zoom) * 1.15), p);
    const fogK = THREE.MathUtils.lerp(1.0, 0.8, THREE.MathUtils.smoothstep(CAM.cur.zoom, 2.2, 16.0)); // fisika kabut kini sudah absolut (meter); ini cuma sentuhan artistik ringan, bukan lagi penentu
    U.uFogFar.value.x *= fogK; U.uFogFar.value.y *= fogK;
    U.uFogRef.value.set(camDist, span, 0); U.uFrameJ.value = (ctx.state.frame * 0.618034) % 1; }
  /* Volumetrik Crepuscular Shafts: tegas & rapi di Pagi (06:15-08:45) & Sore/Golden Hour (15:30-17:50), jernih tipis (14%) di siang, perak lembut di malam.
     Digerakkan oleh elevasi fisik asli Matahari (CELESTIAL.sunDir.y, bukan L.y yang dijepit >= 0.24!) & tidak pernah dimatikan AQ. */
  { const day = 1 - U.uNight.value;
    const sunY = CELESTIAL.sunDir.y;
    const horizK = THREE.MathUtils.smoothstep(sunY, -0.015, 0.045);
    const lowK = 1 - THREE.MathUtils.smoothstep(sunY, 0.04, 0.56);
    const goldenK = horizK * (0.25 + 0.75 * lowK) * (1 - THREE.MathUtils.smoothstep(sunY, 0.42, 0.66));
    /* Use viewport-local ENV.camRain (plus explicit Rain/Storm modes) so a distant cloud cell 4 km away never forces 6 volumetric sub-passes at dry midday! */
    const localRain = Math.max(ENV.camRain || 0, ENV.wxMode >= 2 ? (ENV.rainT || 0) : 0);
    const rainVol = THREE.MathUtils.clamp(Math.max(localRain * 0.95, (ENV.stormT || 0) * 1.15), 0, 1.25);
    const middayFade = 1 - THREE.MathUtils.smoothstep(sunY, 0.48, 0.62);
    const vk = Math.max(day * Math.max(goldenK, 0.14 * THREE.MathUtils.smoothstep(sunY, -0.015, 0.06) * middayFade), U.uNight.value * 0.44) * (1 - ENV.rainT * 0.30) * (1 - U.uCel.value);
    AQ.volK += ((CFG.vol && !/novol/.test(location.search) ? 1 : 0) - AQ.volK) * (1 - Math.exp(-dt * 5)); if (AQ.volK < 0.005) AQ.volK = 0;
    /* VolumetricPass TETAP aktif selama ada hujan/badai (bahkan di siang bolong!) agar 3D rain mist, road spray, & volumetric lamp halos menyala! */
    volPass.enabled = Boolean(CFG.vol && !CFG.fastMobile);
    U.uVolOn.value = !fullCel && CFG.vol && U.uHeightTex.value && (Math.max(vk, rainVol * 0.45) * AQ.volK > 0.02) ? 1 : 0;
    if (U.uSmogTex.value) U.uSmogP.value.w = GPU.tier >= 2 && U.uVolOn.value > 0.5 && AQ.lvl < 3 ? 2 : 1; /* [SMOG v2] stabil di AQ L0..L2 */
    U.uShadowBlend.value = 0;
    if (U.uVolOn.value) { U.uVolDir.value.copy(U.uCamBack.value).negate();
      const isPMv = THREE.MathUtils.smoothstep(ENV.hour, 11.5, 12.5);
      const isNightV = U.uNight.value > 0.55;
      const volBase = isNightV ? 0.88 * U.uNight.value : 1.60;
      /* Palet berkas bersih & cerah siang/sore + perak-kobalt bulan di malam hari */
      { const sc = sun.color, m = Math.max(sc.r, sc.g, sc.b, 1e-3), lk = lowK * lowK, hk = Math.pow(lowK, 3.0);
        const pr = isNightV ? 0.64 : 1.0;
        const pg = isNightV ? 0.78 : THREE.MathUtils.lerp(0.97 - 0.07 * lk, 0.95 - 0.13 * lk - 0.04 * hk, isPMv);
        const pb = isNightV ? 1.00 : THREE.MathUtils.lerp(0.92 - 0.14 * lk, 0.87 - 0.22 * lk + 0.04 * hk, isPMv);
        _cVolMul.setRGB(THREE.MathUtils.lerp(1, sc.r / m, 0.35) * pr, THREE.MathUtils.lerp(1, sc.g / m, 0.35) * pg, THREE.MathUtils.lerp(1, sc.b / m, 0.35) * Math.max(0.48, pb), THREE.SRGBColorSpace);
        const elevScale = isNightV ? 1.05 : (1 - 0.62 * THREE.MathUtils.smoothstep(sunY, 0.38, 0.68)) * (0.88 + 0.38 * lowK * horizK);
        U.uVolCol.value.set(m, m, m).multiplyScalar(elevScale * volBase * vk * AQ.volK).multiply(_cVolMul); }
      { const ss = THREE.MathUtils.smoothstep, RU = volPass.rayMat.uniforms;
        const morning = (1 - isPMv) * horizK * (1 - ss(sunY, 0.06, 0.44)), evening = isPMv * horizK * (1 - ss(sunY, 0.04, 0.44));
        RU.uRainVol.value = rainVol * AQ.volK;
        RU.uLowSunK.value = Math.max(lowK * horizK * day, U.uNight.value * 0.38);
        /* Fisika mist tropis Jakarta: kabut rendah & uap hujan NAIK saat hujan/badai alih-alih dimatikan -65%! */
        const dryMist = (morning * 0.055 + evening * 0.038 + U.uSmog.value * 0.04) * (1 - U.uNight.value) + 0.036 * U.uNight.value;
        RU.uMist.value = dryMist + rainVol * (0.082 * (1 - U.uNight.value) + 0.068 * U.uNight.value);
        RU.uVolN.value = CFG.volN || 20;
        /* Panjang raymarch proporsional terhadap tinggi gedung; sedikit lebih jauh saat hujan agar kedalaman atmosfer antar blok terbaca */
        RU.uRayLen.value = THREE.MathUtils.clamp(viewH(Math.max(CAM.cur.zoom, VOL_ZREF)) * 0.68 * (1 + 0.18 * lowK + 0.22 * rainVol), 95, 290);
        RU.uHRange.value = THREE.MathUtils.clamp(viewH(CAM.cur.zoom) * 0.75, 560, 2400);
        /* [C2] Lapisan haze celah awan & kolom kelembapan hujan */
        RU.uClHaze.value = (0.08 + 0.18 * goldenK + 0.04 * U.uSmog.value + 0.12 * rainVol) * THREE.MathUtils.clamp(0.45 + CLOUD_P.haze * 0.75, 0.25, 1.35) * CLOUD_P.sunIntensity * (1 - U.uNight.value * 0.72);
        /* [P3] udara semantik koridor jalan (tire spray!), tajuk pohon, & gang -> tetap aktif kuat saat hujan! */
        RU.uSemK.value = ((0.14 + 0.92 * goldenK) * (1 - U.uNight.value) + 0.28 * U.uNight.value) * (1 - ENV.rainT * 0.25) + rainVol * 0.58;
        const zScale = THREE.MathUtils.lerp(0.65, 1.0, THREE.MathUtils.smoothstep(CAM.cur.zoom, 0.35, 1.25));
        volPass.blurMat.uniforms.uLen.value = (0.024 + 0.032 * lowK * horizK) * zScale;
        moteMat.uniforms.uMoteK.value = THREE.MathUtils.clamp(goldenK * 1.3 + RU.uMist.value * 0.5, 0, 1);
        /* Beer-Lambert volumetric extinction: ringan (0.042) di hari cerah, naik mantap (0.18..0.28) dalam hujan/badai untuk stratifikasi kedalaman nyata! */
        const dryExt = 0.042 * THREE.MathUtils.clamp(goldenK * 1.0 + dryMist * 0.4, 0.02, 1);
        const rainExt = rainVol * (0.18 + 0.08 * (ENV.stormT || 0));
        volPass.compMat.uniforms.uExtK.value = Math.min(0.32, Math.max(dryExt, rainExt));
        const wv = U.uWind.value; RU.uMistOff.value.x += wv.x * dt * 0.03; RU.uMistOff.value.y += wv.y * dt * 0.03;
        const vhI = viewH(CAM.cur.zoom);
        RU.uVEye.value.set(CAM.cur.x, 0, CAM.cur.z).addScaledVector(U.uCamBack.value, vhI * 1.8);
        { const sp = Math.hypot(CAM.vel.x, CAM.vel.z) / Math.max(vhI, 1) + Math.abs(CAM.vel.lz) * 0.8 + Math.abs(CAM.vel.yaw || 0) * 0.5;
          const tgt = REDUCED ? 0 : THREE.MathUtils.clamp(sp * 1.6, 0, 1), st = RU.uStir.value;
          st.z += (tgt - st.z) * (1 - Math.exp(-dt * (tgt > st.z ? 6 : 0.8)));
          st.x += CAM.vel.x * dt * 0.009; st.y += CAM.vel.z * dt * 0.009;
          const dm = vhI * 0.08, clampM = v => THREE.MathUtils.clamp(v, -dm, dm);
          moteMat.uniforms.uMStir.value.set(clampM(-CAM.vel.x * 0.35 * st.z), clampM(-CAM.vel.z * 0.35 * st.z), st.z); }
        { let s = 0; const cs = U.uClSun.value, k = (U.uClY.value - 0) / Math.max(cs.y, 0.2), qx = CAM.cur.x + cs.x * k, qz = CAM.cur.z + cs.z * k, R0 = Math.max(vhI * 0.35, 60);
          for (const c of U.uCl.value) { if (c.w <= 0) continue; const d = Math.max(0, Math.hypot(qx - c.x, qz - c.y) - R0 * 0.5) / Math.max(c.z, 1); s = Math.max(s, c.w * (1 - THREE.MathUtils.smoothstep(d, 0.25, 1.0))); }
          SA.cov = (SA.cov ?? s) + (s - (SA.cov ?? s)) * (1 - Math.exp(-dt * 1.5));
          const cv = SA.cov, gain = (1 - 0.30 * cv) * (1 + 1.5 * cv * (1 - cv));
          U.uVolCol.value.multiplyScalar(gain); volPass.blurMat.uniforms.uLen.value *= 1 + 0.45 * cv * (1 - cv) * 4;
          { const FU = volPass.fanMat.uniforms, CU = volPass.compMat.uniforms, clOp = THREE.MathUtils.clamp(cloudU.uOpacity.value / 0.55, 0, 1) * (cloudMesh.visible ? 1 : 0);
            if (U.uFlash.value > 0.02) U.uVolCol.value.add(_cTmp.setRGB(0.55, 0.72, 1.15).multiplyScalar(U.uFlash.value * 0.42));
            const fanK = (0.14 + 0.18 * lowK * horizK) * (1 + 0.45 * cv * (1 - cv) * 4) * (1 + 0.28 * clOp);
            CU.uFanCol.value.copy(U.uVolCol.value).multiplyScalar(fanK);
            /* Matikan uGlow sudut layar di mode Ortho (tidak ada bola matahari di balik tepi layar ortho); sisakan khusus Perspektif! */
            const isPerspG = THREE.MathUtils.smoothstep(CAM.cur.proj, 0.15, 0.65);
            CU.uGlow.value = ((0.06 + 0.12 * lowK) * horizK * (1 - SA.pk * 0.85) * (1 - ENV.rainT * 0.6) + U.uNight.value * 0.10) * (1 - 0.55 * cv) * isPerspG;
            FU.uFanLen.value = THREE.MathUtils.lerp(0.085, 0.175, THREE.MathUtils.smoothstep(CAM.cur.zoom, 0.35, 1.35)) * (0.78 + 0.36 * lowK);
            FU.uClOp.value = clOp; FU.uFanN.value = GPU.tier === 0 || AQ.lvl >= 2 ? 12 : 16;
            const pxM = vpH * renderer.getPixelRatio() / Math.max(1, viewH(CAM.cur.zoom)), shK = day * (1 - ENV.rainT * 0.8);
            const giZ = THREE.MathUtils.smoothstep(CAM.cur.zoom, 0.45, 1.15);
            CU.uBR.value = THREE.MathUtils.clamp(7 * pxM, 6, 64); CU.uGIj.value = 0;
            CU.uGI.value = 0.055 * shK * (1 - 0.5 * cv) * giZ * (1 - U.uCel.value);
            CU.uShG.value = 0.14 * shK * (1 - 0.5 * cv) * giZ * (1 - U.uCel.value);
            CU.uShTint.value.setRGB(THREE.MathUtils.lerp(0.90, 0.88, lowK), THREE.MathUtils.lerp(0.95, 0.89, lowK), 1.06);
            CU.uRimCol.value.copy(sun.color).multiplyScalar(0.035 * (1 + 1.5 * lowK)); } } } } }
  const z = CAM.cur.zoom, pProj = CAM.cur.proj, ppmNow = vpH / Math.max(1, viewH(z));
  U.uZoom.value = z; U.uPpm.value = ppmNow;
  // LOD berbasis ukuran piksel nyata (ppm = px/m) & culling jarak kontinu saat transisi perspektif
  const inCelPre = CEL.cur > 0.35;
  pm('vol'); if (!inCelPre) updateTreeLOD(); pm('treeLOD');
  /* Sinkronkan uCamXZ & uCullR buat smooth radial fade di shader -> NOL pop kotak 420m saat pan/zoom + pangkas draw calls! */
  U.uCamXZ.value.set(CAM.cur.x, CAM.cur.z);
  { const vh0 = viewH(z), asp0 = vpW / vpH, vr = Math.max(240, vh0 * 3.2), p2 = pProj * pProj, closeR = Math.max(70, vh0 * 1.35);
    const orthoR = Math.hypot(vh0 * asp0 * 0.56, vh0 / Math.sin(PITCH) * 0.56) + 240;
    /* ortho: tepi dalam fade (uCullR × 0,78 di shader) selalu di LUAR pojok layar -> tidak ada lingkaran detail fasad saat zoom out */
    U.uCullR.value = THREE.MathUtils.lerp(orthoR * 1.06 + 40, vr + 160, p2);
    ctx.placeStreamer?.update(CAM.cur.x, CAM.cur.z, ppmNow, inCelPre, U.uCullR.value);
    if (window.__perfBadge) {
      const nowP = performance.now();
      window.__perfF = (window.__perfF || 0) + 1;
      if (nowP - (window.__perfT || 0) >= 450) {
        const dtP = nowP - (window.__perfT || nowP - 450);
        const fpsP = Math.round((window.__perfF * 1000) / Math.max(1, dtP));
        window.__perfF = 0; window.__perfT = nowP;
        const ps = ctx.placeStreamer?.stats?.();
        const rI = renderer.info;
        window.__perfBadge.textContent = `FPS ${fpsP} | DC ${rI.render.calls} | TRIS ${(rI.render.triangles / 1000).toFixed(0)}K | GEO ${rI.memory.geometries} | PROG ${rI.programs?.length || 0} | PLACE ${ps ? `${ps.visCells}/${ps.activeCells}c ${ps.visDrawCalls}dc ${(ps.visTris / 1000).toFixed(0)}Kt ${ps.estVramMB}MB ${ps.lastBuildMs}ms` : 'off'} | ZOOM ${z.toFixed(2)} PPM ${ppmNow.toFixed(2)}`;
      }
    }
    const isLiteQ = CFG.quality === 'lite';
    const modKey = Math.round(CAM.cur.x / 48) + ',' + Math.round(CAM.cur.z / 48) + ',' + Math.round(ppmNow * 12) + ',' + (inCelPre ? 1 : 0) + ',' + Math.round(pProj * 10) + ',' + (isLiteQ ? 1 : 0);
    if (modKey !== window.__modKey) { window.__modKey = modKey;
      let anyShadowVisChanged = false;
      const litePMinK = isLiteQ ? 1.45 : (GPU.tier ? 1 : 1.25);
      for (let i = 0; i < MODS.length; i++) { const m = MODS[i], d = m.userData; const dCam = Math.hypot(d.c[0] - CAM.cur.x, d.c[1] - CAM.cur.z);
        const hideInCel = inCelPre && d.bldgMod;
        const isMacroMod = d.unit === 'macro' || d.unit === 'strPier' || d.minZ <= 0;
        const rK = (isLiteQ && !isMacroMod) ? 0.82 : 1.0;
        const maxR = THREE.MathUtils.lerp((orthoR + d.cell * 0.72) * rK, (vr + d.cell * 0.78 + (d.cell > 500 ? vr * 0.7 : 0)) * rK, p2);
        const pMin = d.minZ * litePMinK;
        const prevVis = m.visible, prevCast = m.castShadow;
        const vis = !hideInCel && (prevVis ? (ppmNow > pMin * 0.88 && dCam < maxR * 1.08) : (ppmNow > pMin && dCam < maxR));
        m.visible = vis;
        if (d.cast !== undefined) {
          const castOn = prevCast ? (ppmNow > d.castZ * 0.88) : (ppmNow > d.castZ);
          m.castShadow = vis && d.cast && castOn && (!d.closeCast || dCam < closeR + d.cell * 0.55);
        }
        if ((prevVis && prevCast) !== (m.visible && m.castShadow)) anyShadowVisChanged = true; }
      for (let i = 0; i < LMK_DETAIL.length; i++) {
        const d = LMK_DETAIL[i], m = d.m, dCam = Math.hypot(d.cx - CAM.cur.x, d.cz - CAM.cur.z);
        const padR = d.cellR || 520;
        const maxR = THREE.MathUtils.lerp(orthoR + padR, vr + padR + 40, p2);
        const pMin = d.minZ * (isLiteQ ? 1.35 : (GPU.tier ? 1 : 1.25));
        const prevVis = m.visible, prevCast = m.castShadow;
        const vis = !inCelPre && (prevVis ? (ppmNow > pMin * 0.90 && dCam < maxR * 1.08) : (ppmNow > pMin && dCam < maxR));
        m.visible = vis;
        m.castShadow = vis && (prevCast ? ppmNow > d.castZ * 0.90 : ppmNow > d.castZ);
        if ((prevVis && prevCast) !== (m.visible && m.castShadow)) anyShadowVisChanged = true;
      }
      if (anyShadowVisChanged) ctx.state._staticVisDirty = true; } }
  for (const ST of ctx.state.ELEVST) if (ST.roof) { const o = 1 - 0.9 * THREE.MathUtils.smoothstep(z, 4.5, 6.5), m = ST.roof.material; if (!m.transparent) m.transparent = true; m.opacity = o; m.depthWrite = o > 0.97; }
  { const _zGr = CFG.quality === 'lite' ? 3.4 : 2.6, _zFl = CFG.quality === 'lite' ? 3.0 : 2.2, _zMt = CFG.quality === 'lite' ? 2.6 : 1.6;
    grassU.uGH.value = THREE.MathUtils.smoothstep(z, _zGr, _zGr + 3.2); grass.visible = !inCelPre && !CFG.isMobile && z > _zGr; falling.visible = !inCelPre && !CFG.isMobile && z > _zFl; dustMat.uniforms.uDA.value = 0; dust.visible = false; moteMat.uniforms.uMA.value = THREE.MathUtils.smoothstep(z, _zMt, _zMt + 1.0); motes.visible = !inCelPre && !CFG.isMobile && z > _zMt && U.uNight.value < 0.9; moteMat.uniforms.uPxM.value = viewH(z) / vpH; fallMat.uniforms.uGH.value = THREE.MathUtils.smoothstep(z, _zFl, _zFl + 1.0); }
  { /* rumpun menutup jejak layar di tanah (persegi sempit hasil proyeksi iso 35°), bukan cakram uGS 140 m yang kehilangan tepi saat zoom dekat.
         Lebar helai dikompensasi dengan kerapatan rumpun/m² supaya bentang tipis tidak terbaca renggang */
    const vh = viewH(z), asp = vpW / vpH, sp = Math.sin(PITCH), yaw = CAM.cur.yaw;
    grassU.uGXZ.value.set(Math.cos(yaw), -Math.sin(yaw)); grassU.uGFW.value.set(Math.sin(yaw), Math.cos(yaw));
    const W2 = vh * asp * 0.5 * 1.06 + 6, D2 = vh / sp * 0.5 * 1.06 + 6;
    grassU.uGS.value.set(W2 * 2, D2 * 2); const dens = CFG.grass * GRASS_K * 0.35 / Math.max(1, W2 * 2 * D2 * 2); /* 12 helai/rumpun, ±35% sel jatuh di hijau */
    grassU.uGW.value = Math.max(0.032, 0.09 * Math.min(2.6, Math.pow(Math.max(dens, 0.2) / 3.1, -0.55)));
    grassU.uGC.value.set(Math.round(CAM.cur.x / 4) * 4, 0, Math.round(CAM.cur.z / 4) * 4);
    /* [GRASS v2] level grid dunia: sel c0·2^L sehingga jumlah sel AABB jejak layar ≤ anggaran; t = fraksi level untuk rumpun yang tumbuh */
    if (grass.visible) {
      const c0 = 0.5, N = Math.max(1, CFG.grass || 1), gx = grassU.uGXZ.value, gf = grassU.uGFW.value;
      const hx = W2 * Math.abs(gx.x) + D2 * Math.abs(gf.x), hz = W2 * Math.abs(gx.y) + D2 * Math.abs(gf.y);
      const rawLf = Math.log2(Math.max(1e-6, Math.sqrt(Math.max(0, 4 * hx * hz) / (N * 0.8)) / c0));
      const Lf = Number.isFinite(rawLf) ? Math.max(0, Math.min(13, rawLf)) : 0;
      let Lv = Math.ceil(Lf - 1e-6), cL = c0, nx = 1, nz = 1;
      for (;;) {
        if (!Number.isFinite(Lv) || Lv > 13) { Lv = 13; cL = c0 * (2 ** Lv); nx = Math.max(1, Math.ceil(2 * hx / cL) + 2); nz = Math.max(1, Math.ceil(2 * hz / cL) + 2); break; }
        cL = c0 * (2 ** Lv);
        nx = Math.ceil(2 * hx / cL) + 2;
        nz = Math.ceil(2 * hz / cL) + 2;
        if (!Number.isFinite(nx) || !Number.isFinite(nz) || nx * nz <= N || Lv >= 13) break;
        Lv++;
      }
      const gCnt = Number.isFinite(nx * nz) ? Math.min(N, Math.max(0, nx * nz)) : 0;
      grassU.uGL.value.set(c0 * (2 ** Lf), Lv - Lf, Lv, c0); grassU.uGO.value.set(Math.floor((CAM.cur.x - hx) / cL) - 1, Math.floor((CAM.cur.z - hz) / cL) - 1, nx, nz);
      grassGeo.instanceCount = gCnt;
    } }
  // Decoupled staggered fixed-timestep simulation scheduler (eliminates frame%6 pile-ups & ties cost to O(k_visible)!)
  pm('mods/lod');
  let nv = _sim.trLastN;
  if (ctx.stepTraffic) {
    const trStep = (z >= 1.5 && AQ.lvl < 2 && !(AQ.cpuLvl > 0)) ? (1 / 60) : (AQ.cpuLvl >= 2 ? (1 / 20) : (1 / 30));
    _sim.trAcc = Math.min(_sim.trAcc + dt, trStep * 2);
    if (!_sim.trInit || dt === 0 || _sim.trAcc >= trStep - 0.002) {
      const stepDt = dt === 0 ? 0 : Math.min(0.08, _sim.trAcc > 0 ? _sim.trAcc : dt);
      _sim.trAcc = Math.max(0, _sim.trAcc - stepDt);
      _sim.trInit = true;
      nv = _sim.trLastN = ctx.stepTraffic(stepDt);
    }
  }
  pm('traffic');
  if (ctx.stepTrain) {
    const tnStep = z > 1.8 ? (1 / 60) : (1 / 30);
    _sim.tnAcc = Math.min(_sim.tnAcc + dt, tnStep * 2);
    if (dt === 0 || _sim.tnAcc >= tnStep - 0.002) {
      const sDt = dt === 0 ? 0 : Math.min(0.08, _sim.tnAcc);
      _sim.tnAcc = Math.max(0, _sim.tnAcc - sDt);
      ctx.stepTrain(sDt);
    }
  }
  if (ctx.pedMesh) ctx.pedMesh.visible = !inCelPre && z > 0.88;
  if (z > 0.85 && ctx.stepPeds) {
    const pedStep = AQ.cpuLvl >= 1 ? (1 / 18) : (1 / 25);
    _sim.pedAcc = Math.min(_sim.pedAcc + dt, pedStep * 2);
    if (dt === 0 || _sim.pedAcc >= pedStep - 0.002) {
      const sDt = dt === 0 ? 0 : Math.min(0.10, _sim.pedAcc);
      _sim.pedAcc = Math.max(0, _sim.pedAcc - sDt);
      ctx.stepPeds(sDt);
    }
  }
  if (!fullCel) {
    _sim.livAcc = Math.min(_sim.livAcc + dt, 0.12);
    if (dt === 0 || _sim.livAcc >= 0.048) {
      const sDt = dt === 0 ? 0 : _sim.livAcc;
      _sim.livAcc = 0;
      ctx.stepLivingCity?.(sDt);
    }
    _sim.airAcc = Math.min(_sim.airAcc + dt, 0.12);
    if (!_sim.airInit || dt === 0 || _sim.airAcc >= 0.048) {
      const sDt = (!_sim.airInit || dt === 0) ? 0 : _sim.airAcc;
      _sim.airAcc = 0;
      _sim.airInit = true;
      stepAirAndWater(sDt, t);
    }
    _airHiddenInCel = false;
  } else if (!_airHiddenInCel) { stepAirAndWater(0, t); _airHiddenInCel = true; }
  pm('train+peds');
  /* Round-robin staggered 10 Hz background tasks (1 lightweight slot per frame -> ZERO periodic 6-frame spikes!) */
  for (let s = 0; s < 6; s++) _sim.bgDt[s] = Math.min(0.25, _sim.bgDt[s] + dt);
  const bgS = _sim.bgSlot;
  _sim.bgSlot = (bgS + 1) % 6;
  const bgStepDt = _sim.bgDt[bgS];
  _sim.bgDt[bgS] = 0;
  if (bgS === 0) { if (!fullCel) ctx.stepSpbuSim?.(bgStepDt, ENV.hour, t); }
  else if (bgS === 1) { if (!fullCel) ctx.stepSenayanLife?.(bgStepDt, ENV.hour, t); }
  else if (bgS === 2) { if (!fullCel) ctx.stepStationCommuters?.(bgStepDt, ENV.hour, t); }
  else if (bgS === 3) { ctx.stepBirds?.(bgStepDt, t); }
  else if (bgS === 4) { ctx.stepFlags?.(t, bgStepDt); }
  else { stepWind(bgStepDt, t); ctx.updateSignals?.(); }
  U.uHazeT.value = t * 0.02; if (CFG.quality !== 'lite') stepSnake(dt, t);
  if (BEACON.m) { const n = U.uNight.value, on = (t % 1.2) < 0.18; BEACON.m.visible = n > 0.3 || ENV.rainT > 0.5; BEACON.m.material.color.setRGB(on ? 1 : 0.25, on ? 0.16 : 0.03, on ? 0.1 : 0.02).multiplyScalar(on ? 3 : 1); }
  /* [STYLE 02 GOLDEN DECK + CUMULONIMBUS STORM + WIND-COUPLED DRIFT/SHEAR + METEOROLOGICAL EVAPORATION]:
     - Laju & shear awan terhubung ke angin diurnal Jakarta (U.uWind.z) × CLOUD_P.windSpeed lewat kurva kompresi non-linear
       (tenang ~0.7 m/s di subuh -> angin laut ~1.8 m/s siang -> mantap ~3.0 m/s saat hujan/badai; noise internal tetap terkendali!)
     - Siklus hidup penuh: condensing -> mature -> dissipating (density menipis + erosi tepi) -> respawn upwind tanpa pop! */
  if (CFG.clouds) { const P = CLOUD_P, W = U.uWind.value;
    const baseAn = P.windDir == null ? (Math.atan2(W.y, W.x) + 0.12) : THREE.MathUtils.degToRad(P.windDir);
    const wCos = Math.cos(baseAn), wSin = Math.sin(baseAn);
    const rawSpd = Number.isFinite(P.windSpeed) ? P.windSpeed : 0.24;
    const userWindMul = rawSpd <= 0.001 ? 0 : THREE.MathUtils.clamp(rawSpd / 0.24, 0, 4.0);
    const envWind = Math.pow(Math.max(0.08, W.z || 0.24) / 0.24, 0.56);
    const effWindSpd = userWindMul <= 0 ? 0 : THREE.MathUtils.clamp(0.24 * envWind * userWindMul, 0.10, 1.55);
    const windMul = effWindSpd;
    const advMul = effWindSpd <= 0 ? 0 : Math.min(0.46, 0.12 + Math.pow(windMul, 0.65) * 0.26);
    const shearForce = effWindSpd <= 0 ? 0 : Math.min(1.45, windMul * 1.15);
    const nightExp = THREE.MathUtils.clamp(Number.isFinite(P.nightExposure) ? P.nightExposure : 0.40, 0.30, 0.50);
    cloudU.uClWOff.value.x += wCos * advMul * 0.36 * dt;
    cloudU.uClWOff.value.z += wSin * advMul * 0.36 * dt;
    cloudU.uClWindV.value.set(wCos, wSin, shearForce);
    const pmInt = P.pointerMode === 'off' ? -1 : (P.pointerMode === 'pull' ? 0 : 1);
    cloudU.uClShapeP.value.set(P.density, P.edgeSoftness, Math.min(P.detailFolds, 1.45), P.turbulence);
    cloudU.uClDynP.value.set(P.sway * (0.68 + Math.min(0.65, windMul * 0.45)), P.pointerSize, pmInt, shearForce);
    cloudU.uClLightP.value.set(P.sunIntensity, P.haze, nightExp, cloudU.uStormK.value);

    const resetCloudSpawn = (c, isHero) => {
      c.spawnT = 0;
      c.alpha = 0;
      c.evapK = 0;
      c.dissipating = false;
      c.detached = false;
      c.age = 0;
      c.maxAge = (isHero ? 195 : 175) + Math.random() * 125;
      c.evapDur = (isHero ? 9.2 : 8.2) + Math.random() * 3.4;
      c.scaleBase = isHero ? (0.25 + Math.random() * 0.15) : (0.25 + Math.random() * 0.06);
      c.rad = c.scaleBase * 560;
      c.curScale = c.scaleBase;
      c.velScale = 0;
      c.curFlat = 2.40;
      c.flatTarget = 0.76 + Math.random() * 0.90;
      c.curDens = 0.45;
      c.densTarget = 1.55 + Math.random() * 0.50;
      c.curEdge = 2.50;
      c.edgeTarget = 1.22 + Math.random() * 0.56;
      c.detTarget = 0.88 + Math.random() * 0.54;
      c.curDet = c.detTarget * 0.76;
      c.swayVar = 0.55 + Math.random() * 0.90;
      c.swayFreq = 0.78 + Math.random() * 0.46;
      c.stormSeed = 3.0 + Math.random() * 90.0;
    };

    const marginIn = 230, spanX = SW - marginIn * 2, spanZ = SD - marginIn * 2;
    /* Gerakkan 8 awan utama (0..7) dengan angin konstan tenang -> evaporasi menipis halus -> respawn upwind TANPA pop! */
    for (let f = 0; f < 8; f++) {
      const hero = CLOUDS[f];
      if (hero.anchorX == null) { hero.anchorX = hero.x; hero.anchorZ = hero.z; hero.mergeX = 0; hero.mergeZ = 0; hero.mergeTarget = -1; }
      const fAn = baseAn + Math.sin(t * 0.014 + hero.mPh) * hero.mAmp;
      const vxDir = Math.cos(fAn), vzDir = Math.sin(fAn);
      /* Laju gerak awan mengikuti kurva angin diurnal Jakarta + variasi individu awan (halus, bertenaga saat badai!) */
      const gustMod = 1.0 + 0.06 * Math.sin(t * 0.14 + hero.ph);
      const heroSpd = effWindSpd <= 0 ? 0 : THREE.MathUtils.clamp(windMul * (hero.windVar || 1.0) * gustMod, 0.10, 1.65);
      const driftV = heroSpd * 3.4;
      hero.anchorX += vxDir * driftV * dt;
      hero.anchorZ += vzDir * driftV * dt;
      hero.age = (hero.age || 0) + dt;

      const hxNow = hero.anchorX + (hero.mergeX || 0), hzNow = hero.anchorZ + (hero.mergeZ || 0);
      const dL = hxNow - SX0, dR = SX1 - hxNow, dT = hzNow - SZ0, dB = SZ1 - hzNow;
      const headingOut = (dR < 245 && vxDir > 0.05) || (dL < 245 && vxDir < -0.05) || (dB < 245 && vzDir > 0.05) || (dT < 245 && vzDir < -0.05);
      const nearCorner = Math.min(dL, dR, dT, dB) < 175;
      const matureEnough = (hero.spawnT || 0) >= (hero.spawnDur || 7.2) * 0.85;
      if (!hero.dissipating && matureEnough && (headingOut || nearCorner || hero.age >= (hero.maxAge || 240))) {
        hero.dissipating = true;
        hero.mergeTarget = -1;
      }

      /* HANYA respawn setelah evaporasi selesai penuh (evapK >= 0.995 && alpha <= 0.008 -> 100% anti-pop!) */
      if (hero.dissipating && (hero.evapK || 0) >= 0.995 && hero.alpha <= 0.008) {
        /* Lepaskan satelit yg masih kelihatan supaya ikut menipis alami di tempat (TIDAK pernah langsung kedip hilang!) */
        for (let sIdx = 8; sIdx < CN; sIdx++) {
          const sat = CLOUDS[sIdx];
          if (sat.fam === f && !sat.detached) {
            if (sat.alpha > 0.015) {
              sat.detached = true;
              sat.dissipating = true;
              sat.detX = sat.x;
              sat.detZ = sat.z;
            } else {
              sat.curOffX = sat.offX; sat.curOffZ = sat.offZ;
              resetCloudSpawn(sat, false);
            }
          }
        }
        /* Re-nukleasi di sisi upwind masuk slab (atau sebar organik bila evaporasi alami di tengah langit) */
        let nx = hero.anchorX, nz = hero.anchorZ;
        if (dR < 260) nx = SX0 + marginIn + Math.random() * 240;
        else if (dL < 260) nx = SX1 - marginIn - Math.random() * 240;
        else nx = SX0 + marginIn + Math.random() * spanX;
        if (dB < 260) nz = SZ0 + marginIn + Math.random() * 240;
        else if (dT < 260) nz = SZ1 - marginIn - Math.random() * 240;
        else nz = SZ0 + marginIn + Math.random() * spanZ;
        hero.anchorX = Math.max(SX0 + marginIn, Math.min(SX1 - marginIn, nx));
        hero.anchorZ = Math.max(SZ0 + marginIn, Math.min(SZ1 - marginIn, nz));
        hero.mergeX = 0; hero.mergeZ = 0; hero.mergeTarget = -1;
        resetCloudSpawn(hero, true);
      }
      hero.x = hero.anchorX + (hero.mergeX || 0);
      hero.z = hero.anchorZ + (hero.mergeZ || 0);
    }
    /* Koalesensi Badai SUPER KALEM (<= 0.42 m/s hero, <= 0.48 m/s satelit: lebih pelan dari drift angin biasa -> NOL awan meluncur ngebut!) */
    for (let f = 0; f < 8; f++) {
      const hero = CLOUDS[f];
      let tgtMX = 0, tgtMZ = 0;
      const stPull = hero.dissipating ? 0 : THREE.MathUtils.smoothstep(hero.stormW, 0.25, 0.95);
      if (stPull > 0.01) {
        let nearIdx = -1, nearD = 760;
        if (hero.mergeTarget != null && hero.mergeTarget >= 0 && hero.mergeTarget !== f) {
          const prev = CLOUDS[hero.mergeTarget];
          if (prev && !prev.dissipating && (prev.stormW || 0) > 0.15 && prev.alpha > 0.25) {
            const pd = Math.hypot(prev.anchorX - hero.anchorX, prev.anchorZ - hero.anchorZ);
            if (pd < 880) { nearIdx = hero.mergeTarget; nearD = pd; }
          }
        }
        if (nearIdx < 0) {
          for (let m = 0; m < 8; m++) {
            if (m === f) continue;
            const om = CLOUDS[m];
            if (om.dissipating || (om.stormW || 0) < 0.20 || om.alpha < 0.25) continue;
            const d = Math.hypot(om.anchorX - hero.anchorX, om.anchorZ - hero.anchorZ);
            if (d < nearD && (om.scaleBase > hero.scaleBase || (om.scaleBase === hero.scaleBase && m < f))) {
              nearD = d; nearIdx = m;
            }
          }
        }
        hero.mergeTarget = nearIdx;
        if (nearIdx >= 0) {
          const nearC = CLOUDS[nearIdx];
          const minSep = ((hero.effR || hero.rad) + (nearC.effR || nearC.rad)) * 0.88;
          const excess = Math.max(0, nearD - minSep);
          const pullW = 0.36 * stPull * (1 - THREE.MathUtils.smoothstep(nearD, 280, 880) * 0.40);
          const moveD = Math.min(140, excess * pullW);
          const invD = nearD > 1e-3 ? (1 / nearD) : 0;
          tgtMX = (nearC.anchorX - hero.anchorX) * invD * moveD;
          tgtMZ = (nearC.anchorZ - hero.anchorZ) * invD * moveD;
        }
      } else {
        hero.mergeTarget = -1;
      }
      const dmx = tgtMX - (hero.mergeX || 0), dmz = tgtMZ - (hero.mergeZ || 0);
      const dmLen = Math.hypot(dmx, dmz);
      if (dmLen > 1e-4) {
        const easeStep = dmLen * Math.min(1, dt * 0.045);
        const capStep = Math.min(dmLen, Math.min(easeStep, 0.42 * dt));
        const scM = capStep / dmLen;
        hero.mergeX = (hero.mergeX || 0) + dmx * scM;
        hero.mergeZ = (hero.mergeZ || 0) + dmz * scM;
      }
      hero.x = hero.anchorX + (hero.mergeX || 0);
      hero.z = hero.anchorZ + (hero.mergeZ || 0);
    }
    for (let i = 8; i < CN; i++) {
      const c = CLOUDS[i], hero = CLOUDS[c.fam];
      c.age = (c.age || 0) + dt;
      if (c.detached) {
        const satSpd = effWindSpd <= 0 ? 0 : THREE.MathUtils.clamp(windMul * (c.windVar || 1.0), 0.12, 0.28) * 3.0;
        c.detX = (c.detX ?? c.x) + wCos * satSpd * dt;
        c.detZ = (c.detZ ?? c.z) + wSin * satSpd * dt;
        c.x = c.detX; c.z = c.detZ;
        if ((c.evapK || 0) >= 0.995 && c.alpha <= 0.008) {
          c.curOffX = c.offX; c.curOffZ = c.offZ;
          resetCloudSpawn(c, false);
          c.x = hero.x + c.curOffX; c.z = hero.z + c.curOffZ;
        }
        continue;
      }
      if (c.curOffX == null) { c.curOffX = c.offX; c.curOffZ = c.offZ; }
      const origD = Math.max(1, Math.hypot(c.offX, c.offZ));
      const minSatD = Math.min(origD, ((hero.effR || hero.rad) + (c.effR || c.rad)) * 0.84);
      const stSat = THREE.MathUtils.smoothstep(hero.stormW, 0.20, 0.95);
      const tgtD = THREE.MathUtils.lerp(origD, Math.max(origD * 0.62, minSatD), stSat);
      const satRatio = tgtD / origD;
      const tgtOX = c.offX * satRatio, tgtOZ = c.offZ * satRatio;
      /* Velocity-capped satellite glide (<= 0.48 m/s): menyatu perlahan seperti drift awan sungguhan! */
      const sox = tgtOX - c.curOffX, soz = tgtOZ - c.curOffZ;
      const sLen = Math.hypot(sox, soz);
      if (sLen > 1e-4) {
        const sEase = sLen * Math.min(1, dt * 0.045);
        const sStep = Math.min(sLen, Math.min(sEase, 0.48 * dt));
        const scS = sStep / sLen;
        c.curOffX += sox * scS;
        c.curOffZ += soz * scS;
      }
      const swayK = THREE.MathUtils.lerp(1.0, 0.55, stSat);
      c.x = hero.x + c.curOffX + Math.sin(t * 0.020 + c.ph) * 12 * swayK;
      c.z = hero.z + c.curOffZ + Math.cos(t * 0.017 + c.ph) * 12 * swayK;
      const sdE = Math.min(c.x - SX0, SX1 - c.x, c.z - SZ0, SZ1 - c.z);
      if (!c.dissipating && (c.spawnT || 0) >= (c.spawnDur || 6.5) * 0.85 && (sdE < 185 || c.age >= (c.maxAge || 220))) {
        c.dissipating = true;
      }
      if (c.dissipating && (c.evapK || 0) >= 0.995 && c.alpha <= 0.008) {
        const newAng = Math.atan2(-wSin, -wCos) + (Math.random() - 0.5) * 2.2;
        const newDist = (hero.rad + c.rad) * (1.22 + Math.random() * 0.34);
        c.offX = Math.cos(newAng) * newDist; c.offZ = Math.sin(newAng) * newDist;
        c.curOffX = c.offX; c.curOffZ = c.offZ;
        resetCloudSpawn(c, false);
        c.x = hero.x + c.curOffX; c.z = hero.z + c.curOffZ;
      }
    }

    /* Animasi skala (Cerah 0.25..0.40 -> Hujan membesar 0.27..0.46 -> Badai Cumulonimbus MEGAH 0.35..0.48!) + kondensasi & evaporasi fisik */
    const h = ENV.hour;
    const todConv = THREE.MathUtils.smoothstep(h, 6.0, 14.5) * (1 - 0.28 * THREE.MathUtils.smoothstep(h, 18.5, 22.0));
    const todScale = 0.94 + 0.08 * todConv;
    const scaleOver = P.scale != null ? THREE.MathUtils.clamp(+P.scale, 0.25, 0.40) : null;
    const densMul = (Number.isFinite(P.density) ? P.density : 1.75) / 1.75;
    const edgeMul = (Number.isFinite(P.edgeSoftness) ? P.edgeSoftness : 1.50) / 1.50;
    const detMul  = Math.min(Number.isFinite(P.detailFolds) ? P.detailFolds : 1.15, 1.45) / 1.15;
    for (let i = 0; i < CN; i++) {
      const c = CLOUDS[i], rcF = RAIN_CELLS[c.fam];
      const tgtR = Math.min(1, rcF ? rcF.str : 0);
      const tgtS = Math.min(1, rcF ? (rcF.stK || 0) : 0);
      /* Transisi cuaca: awan hujan menggelap lebih cepat/sinkron dengan onset tirai hujan (nol awan putih cerah bawa hujan!), badai tumbuh megah bertahap */
      const stagger = 1.0 / (1.0 + (c.wxDelay || 0) * 1.15);
      const wxSpd = (ENV.wxMode === 1 ? 0.42 : (ENV.wxMode !== 0 ? 0.28 : 0.18)) * stagger;
      const rainSpd = tgtR > c.rainW ? (wxSpd * 2.35) : (wxSpd * 1.15);
      c.rainW += (tgtR - c.rainW) * Math.min(1, dt * rainSpd);
      c.stormW += (tgtS - c.stormW) * Math.min(1, dt * (wxSpd * 0.90));

      /* Adveksi noise internal terkompresi halus (terasa ditiup angin tanpa nge-blender!) */
      const cAdv = effWindSpd <= 0 ? 0 : THREE.MathUtils.clamp(advMul * (c.windVar || 1.0), 0.10, 0.50);
      const advRate = cAdv * 0.36;
      c.wOffX = ((c.wOffX || 0) + wCos * advRate * dt) % 4000;
      c.wOffZ = ((c.wOffZ || 0) + wSin * advRate * dt) % 4000;
      c.upY   = ((c.upY || 0) + 0.0085 * (0.75 + cAdv * 1.25 + c.stormW * 0.35) * dt) % 4000;
      c.swayPh = ((c.swayPh || 0) + (0.075 + 0.055 * cAdv) * (c.swaySpd || 1.0) * dt) % 6283.185;

      const breathe = 0.96 + 0.06 * Math.sin(t / c.per * 6.283 + c.ph);
      const clearScale = THREE.MathUtils.clamp((scaleOver ?? (c.scaleBase || 0.32)) * todScale * breathe, 0.25, 0.40);
      const sFr = (c.seed * 1.73) % 1;
      const rainScale = THREE.MathUtils.clamp(clearScale * (1.0 + (0.14 + 0.06 * sFr) * THREE.MathUtils.smoothstep(c.rainW, 0.0, 0.90)), 0.26, 0.46);
      /* Badai Cumulonimbus: MEMBESAR & menjulang gagah (0.35..0.48), BUKAN menyusut ke 0.20..0.32! */
      const stormScale = THREE.MathUtils.clamp(clearScale * (1.24 + 0.10 * sFr), 0.35, 0.48);
      const stBlend = THREE.MathUtils.smoothstep(c.stormW, 0.0, 0.90);
      const tgtScale = THREE.MathUtils.lerp(rainScale, stormScale, stBlend);
      const omega = (ENV.wxMode === 1 ? 0.56 : 0.42) * stagger;
      const accS = omega * omega * (tgtScale - c.curScale) - 2.0 * omega * 0.98 * c.velScale;
      c.velScale += accS * dt;
      c.curScale = THREE.MathUtils.clamp(c.curScale + c.velScale * dt, 0.24, 0.50);

      c.rad = (scaleOver ?? c.scaleBase) * 560;
      c.effR = c.curScale * 560;
      c.baseY = U.uClY.value + c.yOff - c.rainW * 20.0 - c.stormW * 16.0;

      /* Siklus Hidup Meteorologis: Kondensasi (muncul menebal) -> Matang -> Evaporasi (density menipis + tepi larut menjadi kabut -> alpha 0) */
      c.spawnT = Math.min(c.spawnDur || 7.5, (c.spawnT || 0) + dt);
      const spawnP = c.spawnT / Math.max(c.spawnDur || 7.5, 0.5);
      const spawnAlpha = THREE.MathUtils.smoothstep(spawnP, 0.0, 0.48);
      const spawnMorph = THREE.MathUtils.smoothstep(spawnP, 0.04, 1.0);

      if (c.dissipating) {
        c.evapK = Math.min(1.0, (c.evapK || 0) + dt / Math.max(c.evapDur || 10.0, 3.0));
      } else {
        c.evapK = Math.max(0.0, (c.evapK || 0) - dt * 0.45);
      }
      const evK = c.evapK || 0;
      const evDensMul = 1.0 - 0.88 * THREE.MathUtils.smoothstep(evK, 0.0, 0.86);
      const evEdgeAdd = 1.15 * THREE.MathUtils.smoothstep(evK, 0.04, 0.86);
      const evFlatAdd = 0.36 * THREE.MathUtils.smoothstep(evK, 0.14, 0.96);
      const evAlpha   = 1.0 - THREE.MathUtils.smoothstep(evK, 0.40, 0.995);

      const baseFlatTgt = THREE.MathUtils.clamp(c.flatTarget || 1.18, 0.76, 1.66);
      const stormFlatTgt = THREE.MathUtils.clamp(0.82 + (baseFlatTgt - 0.76) * 0.24, 0.82, 1.04);
      const matureFlat = THREE.MathUtils.lerp(baseFlatTgt, stormFlatTgt, stBlend);
      const baseDensTgt = THREE.MathUtils.clamp(c.densTarget || 1.78, 1.55, 2.08);
      const matureDens = THREE.MathUtils.lerp(baseDensTgt, Math.max(2.05, baseDensTgt * 1.24), stBlend);

      /* Safety soft boundary + kurva evaporasi -> NOL awan terpotong mendadak di pojokan maupun tengah langit! */
      const dE = Math.min(c.x - SX0, SX1 - c.x, c.z - SZ0, SZ1 - c.z);
      const edgeVis = THREE.MathUtils.smoothstep(dE, 65, 195);
      const fA = Math.min(edgeVis, evAlpha) * spawnAlpha;
      c.alpha += (fA - c.alpha) * Math.min(1, dt * (fA > c.alpha ? 2.0 : 2.6));
      if (evK >= 0.995 && c.alpha < 0.012) c.alpha = 0;

      const goalFlat = THREE.MathUtils.lerp(2.40, matureFlat + evFlatAdd, spawnMorph);
      const goalDens = THREE.MathUtils.lerp(0.45, matureDens, spawnMorph) * densMul * evDensMul;
      const goalEdge = (THREE.MathUtils.lerp(2.50, THREE.MathUtils.clamp(c.edgeTarget || 1.48, 1.22, 1.78), spawnMorph) + evEdgeAdd) * edgeMul;
      const baseDet  = THREE.MathUtils.clamp(c.detTarget || 1.15, 0.88, 1.42);
      const goalDet  = THREE.MathUtils.clamp(THREE.MathUtils.lerp(baseDet * 0.76, baseDet, spawnMorph) * detMul, 0.50, 1.45);

      const smK = Math.min(1, dt * 1.45);
      c.curFlat = (c.curFlat ?? 2.40) + (goalFlat - (c.curFlat ?? 2.40)) * smK;
      c.curDens = (c.curDens ?? 0.45) + (goalDens - (c.curDens ?? 0.45)) * smK;
      c.curEdge = (c.curEdge ?? 2.50) + (goalEdge - (c.curEdge ?? 2.50)) * smK;
      c.curDet  = (c.curDet  ?? baseDet * 0.72) + (goalDet - (c.curDet ?? baseDet * 0.72)) * smK;

      /* Relaksasi aspect halus saat hujan/badai agar perut awan & tirai hujan elips menyatu sempurna */
      const liveAsp = THREE.MathUtils.lerp(c.aspect, THREE.MathUtils.clamp(c.aspect, 0.88, 1.16), Math.max(c.rainW, c.stormW));
      /* Bayangan awan ikut menipis seiring evaporasi density; awan hujan/badai memblokir cahaya matahari hingga 96% secara fisik! */
      const shW = Math.min(0.96, (0.36 + c.rainW * 0.44 + c.stormW * 0.18) * (c.role === 0 ? 1.0 : 0.82)) * (1.0 - 0.75 * evK);
      const moonSh = U.uNight.value * THREE.MathUtils.smoothstep(CELESTIAL.moonDir.y, 0.14, 0.65) * 0.12;
      U.uCl.value[i].set(c.x, c.z, c.effR, shW * Math.max(1 - U.uNight.value, moonSh) * c.alpha);
      cloudU.uClMeta.value[i].set(c.baseY, c.seed, Math.cos(c.dirA), Math.sin(c.dirA));
      cloudU.uClState.value[i].set(c.rainW, c.stormW, c.alpha, c.mirror * liveAsp);
      cloudU.uClAnim.value[i].set(c.wOffX, c.wOffZ, c.upY, c.swayPh);
      cloudU.uClExtra.value[i].set(c.curFlat, c.swayVar || 1.0, c.swayFreq || 1.0, c.stormSeed || c.seed);
    }
  }
  /* Tetap 100% solid di 500 m, 200 m, DAN 100 m zoom (hanya memudar halus saat masuk street-level <= 50 m!) */
  cloudU.uOpacity.value = 1 - THREE.MathUtils.smoothstep(z, 1.65, 2.75);
  if (CFG.clouds) { const A = cloudVeilU.uVeilAdv.value, dtV = Math.min(0.1, dt || 0), P = CLOUD_P;
    const cSpd = Math.max(0.05, P.cirrusSpeed ?? 1.0);
    /* Cirrus ikut akselerasi halus dari angin diurnal (0.78x subuh tenang -> 1.65x siang/badai!) */
    const cirWindK = 0.72 + Math.min(1.05, (cloudU.uClWindV.value.z || 0.24) * 0.82);
    const vSpd = 1.65 * cSpd * cirWindK;
    A.x = (A.x - 0.92 * vSpd * dtV) % 80000; A.y = (A.y + 0.39 * vSpd * dtV) % 80000;
    const hV = ENV.hour;
    const goldRise = THREE.MathUtils.smoothstep(hV, 15.5, 17.0) * (1 - THREE.MathUtils.smoothstep(hV, 18.8, 20.0));
    cloudVeilU.uVeilDiurnal.value = THREE.MathUtils.clamp(1.0 + goldRise * 0.22 - U.uNight.value * 0.10, 0.78, 1.25);
    cloudVeilU.uCirP1.value.set(Math.max(0, P.cirrusOpacity ?? 0.92), Math.max(0.1, P.cirrusDensity ?? 1.0), Math.max(0.3, P.cirrusLength ?? 1.0), cSpd);
    cloudVeilU.uCirP2.value.set(Math.max(0.1, P.cirrusCycle ?? 1.0), Math.max(0, P.cirrusCurl ?? 0.85), Math.max(0, P.cirrusHalo ?? 0.90), 0); }
  cloudVeilU.uVeilK.value = (1 - THREE.MathUtils.smoothstep(z, 0.92, 1.65)) * Math.max(0.55, 1 - ENV.rainT * 0.28 - ENV.stormT * 0.38) * Math.max(0, CLOUD_P.cirrusOpacity ?? 0.92);
  cloudMesh.visible = cloudU.uOpacity.value > 0.004;
  cloudVeilMesh.visible = cloudVeilU.uVeilK.value > 0.02;
  if (ctx.steamMesh) ctx.steamMesh.visible = false;
  U.uRainC.value.set(CAM.cur.x, 0, CAM.cur.z); const vh = viewH(z), rSpan = Math.max(vh * 2.2, vh * (vpW / vpH) * 1.45); U.uRainBox.value.set(rSpan, Math.max(140, vh * 0.38), rSpan);
  rainMat.uniforms.uLen.value = THREE.MathUtils.clamp(vh / 42, 6, 36); rainMat.uniforms.uPx.value = vh / vpH * THREE.MathUtils.lerp(1, 0.45, pProj);
  /* [INTERAKTIF POINTER MODE PART / CARVE — ONLY ON ACTIVE PRESS/CLICK (eliminates passive hover sunlight spotlight & 6x cloud GPU spike!)] */
  if (CFG.clouds) { const P = CLOUD_P;
    CL_PTR.down = ptrs.size > 0 && ctx.state.dragMoved <= 4;
    CL_PTR.clickPulse = Math.max(0, (CL_PTR.clickPulse || 0) - dt * 1.55);
    const active = cloudMesh.visible && MOUSE.in && MOUSE.x >= 0 && P.pointerMode !== 'off' && (CL_PTR.down || CL_PTR.clickPulse > 0.01);
    let hitValid = false;
    if (active) {
      const res = raycastCloudAt(MOUSE.x, MOUSE.y);
      if (res) {
        const kC = 1 - Math.exp(-dt * 18);
        CL_PTR.p.lerp(res.hit, CL_PTR.on ? kC : 1);
        hitValid = true;
      }
    }
    CL_PTR.on = hitValid;
    CL_PTR.mx = MOUSE.x; CL_PTR.my = MOUSE.y;
    CL_PTR.idle = hitValid ? 0 : 4;
    const pulseW = CL_PTR.clickPulse > 0.01 ? Math.pow(CL_PTR.clickPulse, 0.72) * 1.12 : 0;
    const hoverW = (hitValid && CL_PTR.down) ? 1.06 : 0;
    const tgtW = Math.max(hoverW, pulseW);
    if (!hitValid && pulseW > 0.01) CL_PTR.p.copy(CL_PTR.clickP);
    CL_PTR.w += (tgtW - CL_PTR.w) * Math.min(1, dt * (tgtW > CL_PTR.w ? 14 : 6.5));
    if (CL_PTR.w < 0.002 && tgtW === 0) CL_PTR.w = 0;
    if (hitValid && P.trailLife > 0 && CL_PTR.p.distanceTo(CL_PTR.last) > 10) {
      const st = CL_PTR.stamps[CL_PTR.si = (CL_PTR.si + 1) % 8];
      st.p.copy(CL_PTR.p);
      st.w = CL_PTR.w;
      CL_PTR.last.copy(CL_PTR.p);
    }
    const decay = dt / Math.max(P.trailLife, 0.05) * 0.6;
    for (let k = 0; k < 8; k++) {
      const st = CL_PTR.stamps[k];
      st.w = Math.max(0, st.w - decay);
      cloudU.uClTrail.value[k].set(st.p.x, st.p.y, st.p.z, P.trailLife > 0 ? st.w : 0);
    }
    U.uClPtr.value.set(CL_PTR.p.x, CL_PTR.p.y, CL_PTR.p.z, CL_PTR.w);
    /* Radius carve di ruang dunia untuk cloudShade & godrays (tersinkron ramping dengan pointerSize 4.5!) */
    U.uClPtrRad.value = (0.80 + P.pointerSize * 0.60 * CL_PTR.w) * 7.6;
  } else {
    CL_PTR.w = 0;
    U.uClPtr.value.w = 0;
  }

  // sapuan angin kursor (pohon, rumput, air, pita angin pendek)
  stepSweep(dt, t, vh, z);
  // Audio engine owns its own frame-rate-independent ~28 Hz spatial control & ~6.5 Hz environment scan schedulers
  ctx.audio?.step?.(dt, t);
  pm('birds/flags/wind/clouds/mouse');
  // hover
  if ((MOUSE.dirty || ctx.state.candN > 0) && ptrs.size === 0 && ctx.state.frame % 2 === 0) { MOUSE.dirty = resolveHover(); }
  const active = ctx.state.pinnedF >= 0 ? ctx.state.pinnedF : ctx.state.hoverF; U.uHoverId.value = active; U.uHoverAmt.value = 0; U.uHoverAmt2.value = 0;
  setOutline(active); stepOutline(dt);
  U.uSrcMode.value += (ctx.state.SRC_GOAL - U.uSrcMode.value) * Math.min(1, dt * 6); GRADE.uniforms.uNight.value = U.uNight.value; GRADE.uniforms.uWet.value = U.uWet.value;
  animeWorld.update({
    t, dt, CEL, cam: ctx.state.cam, ortho, D, CAM, z, pProj, viewH,
    warm: GRADE.uniforms.uWarm.value, dpr: CFG.dpr, innerHeight: vpH
  });
  /* TRUE INDEPENDENT DUAL-WORLD SWAP: World A (Realism PBR) <-> World B (Independent Non-PBR Illustration Engine!) */
  {
    const inCel = CEL.cur > 0.35;
    applyWorldModeVisibility(inCel, false);
    if (window.__brandSigns) window.__brandSigns.visible = !inCel && ppmNow > 0.58;
    if (ctx.pedMesh) ctx.pedMesh.visible = !inCel && z > 0.88;
    const tMs = ctx.TRAIN_MESHES || ctx.TRAINS?.meshes || [];
    for (let i = 0; i < tMs.length; i++) tMs[i].visible = !inCel && tMs[i].count > 0;
    cloudMesh.visible = !inCel && Boolean(CFG.clouds) && cloudU.uOpacity.value > 0.004;
    cloudVeilMesh.visible = !inCel && Boolean(CFG.clouds) && cloudVeilU.uVeilK.value > 0.02;
    cloudOvlPass.enabled = Boolean(CFG.clouds) && (cloudMesh.visible || cloudVeilMesh.visible || contrailMesh.visible || rain.visible || boltMesh.visible || flashBeam.visible);
    if (ctx.steamMesh) ctx.steamMesh.visible = !inCel && U.uSteam.value > 0.015;
    const wbArchSt = worldBArch.update({ active: inCel, z, camX: CAM.cur.x, camZ: CAM.cur.z });
    const wbCelSt = celWorldGeo.update({ active: inCel, dt, t, z, camX: CAM.cur.x, camZ: CAM.cur.z, camYaw: CAM.cur.yaw });
    if (wbArchSt > 0 || wbCelSt) {
      ctx.state._staticVisDirty = true;
      ctx.shadowRegistry?.markDirty?.();
      if (wbArchSt === 2 || (wbArchSt === 1 && (ctx.state.frame % 12) === 0)) SH.needStatic = true;
    }
    /* Otomatis lepas VRAM World-B setelah 45 detik wall-clock idle penuh di Realism (tidak tergantung clamped sim dt!) */
    if (CEL.on || CEL.loading || CEL.cur > 0.001) {
      _wbIdleStartMs = 0;
    } else if (ctx.worldB && CEL.cur < 0.001 && CEL.wipe === 0) {
      const wallNow = performance.now();
      if (!_wbIdleStartMs) _wbIdleStartMs = wallNow;
      if ((wallNow - _wbIdleStartMs) >= 45000) {
        _wbIdleStartMs = 0;
        ctx.disposeWorldB?.();
        ctx.shadowRegistry?.markDirty?.();
        SH.needStatic = true;
      }
    }
  }
  /* Fit shadow cascade + whole-city bake + static/dynamic cache AFTER all LOD/visibility/sim updates and BEFORE TAA Halton jitter! */
  if (!ctx.state.__warming && ctx.tileStream?.pendingCount) {
    const _pumpBudget = AQ.cpuLvl >= 2 ? 0.8 : AQ.cpuLvl >= 1 ? 1.4 : 2.0;
    const _pumped = ctx.tileStream.pump(CAM.cur.x, CAM.cur.z, _pumpBudget);
    if (_pumped > 0) ctx.shadowRegistry?.syncNewRealBldg?.();
  }
  if (CFG.shadows) {
    fitShadow(L);
    renderCityShadow(L, !!SH.needStatic);
    shadowFrame();
    renderSunShadow();
    { const SL = SH.A || sun;
      if (SL.shadow.map && (SH.refreshed || !U.uShadowTex.value)) {
        SL.updateMatrixWorld(); SL.target.updateMatrixWorld(); SL.shadow.updateMatrices(SL);
        U.uShadowTex.value = SL.shadow.map.texture; U.uShadowMat.value.copy(SL.shadow.matrix);
        U.uShadowTexel.value = 1 / Math.max(1024, CFG.shadow);
        U.uShadowNrmBias.value = Math.min(1.1, Math.max(0.18, (SH.SA / Math.max(1024, CFG.shadow)) * 0.75));
      } }
  } else {
    U.uCityOn.value = 0;
    U.uDynOn.value = 0;
  }
  pm('shadowfit');
  // [INTERACTIVE TILT-SHIFT v17 — RESTORED FULL f1fbb85 OPTICS + LIVE HOVER & 3D CLICK-TO-FOCUS!]
  focus.clickPulse = Math.max(0, (focus.clickPulse || 0) - dt * 1.8);
  if (focus.lockTimer > 0 && ctx.state.pinnedF < 0) {
    focus.lockTimer -= dt;
    if (focus.lockTimer <= 0) { focus.lockTimer = 0; focus.lockF = -1; focus.lockWorld = null; focus.lockY = null; }
  }
  const clampFocus = v => Number.isFinite(v) ? THREE.MathUtils.clamp(v, 0.08, 0.92) : 0.5;
  const focusF = active >= 0 ? active : ctx.state.rawHoverF;
  const fk = focusF >= 0 ? FT[focusF].kind : '';
  const hasLock = ctx.state.pinnedF >= 0 || focus.lockF >= 0 || !!focus.lockWorld || focus.lockY !== null;
  if (ctx.state.pinnedF >= 0) {
    const F = FT[ctx.state.pinnedF], [, sy] = project(F.c[0], F.top * 0.45, F.c[1]);
    focus.goal = clampFocus(1 - sy / vpH);
  } else if (focus.lockF >= 0) {
    const F = FT[focus.lockF], [, sy] = project(F.c[0], F.top * 0.45, F.c[1]);
    focus.goal = clampFocus(1 - sy / vpH);
  } else if (focus.lockWorld) {
    const [, sy] = project(focus.lockWorld.x, focus.lockWorld.y || 0, focus.lockWorld.z);
    focus.goal = clampFocus(1 - sy / vpH);
  } else if (focus.lockY !== null) {
    focus.goal = clampFocus(focus.lockY);
  } else if (focusF >= 0 && (fk === 'b' || fk === 'm' || fk === 'hi' || fk === 'l')) {
    const F = FT[focusF], [, sy] = project(F.c[0], F.top * 0.45, F.c[1]);
    focus.goal = clampFocus(1 - sy / vpH);
  } else if (MOUSE.in && MOUSE.type !== 'touch' && MOUSE.y >= 0) {
    focus.goal = clampFocus(1 - MOUSE.y / vpH);
  } else {
    focus.goal = 0.5;
  }
  if (!Number.isFinite(focus.cur)) focus.cur = 0.5;
  const focusSpd = focus.clickPulse > 0.05 ? 10.5 : 6.8;
  focus.cur += (focus.goal - focus.cur) * (REDUCED ? 1 : 1 - Math.exp(-focusSpd * dt));
  /* Diorama zooms (20m-100m) pertahankan tilt-shift optis penuh; overview 200m-500m tetap lembut sinematik tanpa blur kasar! */
  const farEase = THREE.MathUtils.lerp(0.32, 1.0, THREE.MathUtils.smoothstep(z, 0.28, 0.85));
  const str = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(z, 0.75, 3.6, 1.0, 0.18), 0.18, 1.0) * farEase * THREE.MathUtils.lerp(1.0, 0.68, pProj) * (1.0 - U.uCel.value * 0.85);
  const bandCur = Math.max(0.13, CFG.tilt.band + (hasLock || focusF >= 0 || (MOUSE.in && MOUSE.type !== 'touch') ? 0 : 0.045) + (1.0 - farEase) * 0.12 - focus.clickPulse * 0.025);
  const scrimVal = 1.0 - U.uCel.value * 0.5;
  if (GRADE.uniforms.uFocus) GRADE.uniforms.uFocus.value = focus.cur;
  if (GRADE.uniforms.uBand) GRADE.uniforms.uBand.value = bandCur;
  if (GRADE.uniforms.uPersp) GRADE.uniforms.uPersp.value = pProj;
  if (GRADE.uniforms.uStr) GRADE.uniforms.uStr.value = str;
  if (GRADE.uniforms.uScrim) GRADE.uniforms.uScrim.value = scrimVal;
  TILTS.forEach(p => {
    if (!p?.uniforms) return;
    if (p.uniforms.uFocus) p.uniforms.uFocus.value = focus.cur;
    if (p.uniforms.uStr) p.uniforms.uStr.value = str;
    if (p.uniforms.uScrim) p.uniforms.uScrim.value = scrimVal;
    if (p.uniforms.uBand) p.uniforms.uBand.value = bandCur;
  });
  if (ctx.state.tipF >= 0) { let tx, ty; if (ctx.state.tipF === ctx.state.pinnedF) { const F = FT[ctx.state.tipF], [ax, ay] = project(F.c[0], F.top, F.c[1]); tx = ax + 18; ty = ay - 20; } else { tx = MOUSE.x + 18; ty = MOUSE.y + 16; }
    tx = Math.max(12, Math.min(tx, vpW - 300)); ty = Math.max(110, Math.min(ty, vpH - (ctx.state.tipH || 180) - 12));
    ctx.state.tipPos[0] += (tx - ctx.state.tipPos[0]) * (REDUCED ? 1 : 0.35); ctx.state.tipPos[1] += (ty - ctx.state.tipPos[1]) * (REDUCED ? 1 : 0.35); tipwrap.style.transform = `translate(${ctx.state.tipPos[0].toFixed(1)}px,${ctx.state.tipPos[1].toFixed(1)}px)`; }
  pm('hover/outline/focus'); if (ctx.state.frame % 2 === 0) updateLabels(); if (ctx.state.frame % 4 === 0) updateHUD();
  if (ctx.state.frame % 12 === 0 || Math.hypot(CAM.cur.x - _lastMiniX, CAM.cur.z - _lastMiniZ) > 15) {
    _lastMiniX = CAM.cur.x; _lastMiniZ = CAM.cur.z; drawMini();
  }
  pm('labels/hud/mini');
  /* TAA aktif kontinu di ortho & perspektif: simpan projectionMatrix BERSIH (tanpa Halton jitter) untuk post-TAA CloudOverlayPass agar awan 100% anteng & nol goyang! */
  { const useT = JIT.on && Boolean(CFG.taa) && !CFG.fastMobile; taa.enabled = useT;
    JIT.projClean.copy(ctx.state.cam.projectionMatrix);
    JIT.invProjClean.copy(ctx.state.cam.projectionMatrixInverse);
    if (useT) { ctx.state.cam.updateMatrixWorld(); JIT.vp.multiplyMatrices(ctx.state.cam.projectionMatrix, ctx.state.cam.matrixWorldInverse);
      if (volPass.unjitteredVP) volPass.unjitteredVP.copy(JIT.vp);
      if (JIT.had && Math.abs(JIT.vp.determinant()) > 1e-12) { taa.res.uniforms.uRe.value.multiplyMatrices(JIT.vpPrev, _invVP.copy(JIT.vp).invert()); const tp = _v4.set(CAM.cur.x, 0, CAM.cur.z, 1).applyMatrix4(JIT.vp); taa.res.uniforms.uZ.value = Math.abs(tp.w) > 1e-6 ? tp.z / tp.w : 0; } else taa.valid = false;
      const pAnim = Math.abs(CAM.projLin - CAM.goal.proj) > 1e-4;
      const rot = Math.abs(CAM.cur.yaw - JIT.yaw) > 2e-4, panMov = (ctx.state.cam === persp || U.uVolOn.value > 0.5) && (Math.abs(CAM.vel.x) > 0.6 || Math.abs(CAM.vel.z) > 0.6);
      const zVelK = rot || pAnim ? 0 : THREE.MathUtils.clamp(Math.abs(CAM.vel.lz) * 16.0, 0, 1);
      taa.res.uniforms.tDepth.value = sceneDepthTex; taa.res.uniforms.uDepthOn.value = BENCH.noDepth ? 0 : 1;
      taa.res.uniforms.uZoomVel.value = zVelK;
      taa.res.uniforms.uA.value = pAnim ? 0.62 : rot ? 0.2 : panMov ? 0.14 : 0.085;
      taa.out.uniforms.uK.value = 0.0; JIT.yaw = CAM.cur.yaw; JIT.vpPrev.copy(JIT.vp); JIT.had = true;
      const k = (JIT.k++ % 8) + 1, jScale = 1.0 - 0.50 * zVelK, jx = (halton(k, 2) - 0.5) * jScale, jy = (halton(k, 3) - 0.5) * jScale, e = ctx.state.cam.projectionMatrix.elements;
      renderer.getDrawingBufferSize(_drawBufSz);
      const jw = Number.isFinite(_drawBufSz.x) && _drawBufSz.x > 0 ? _drawBufSz.x : vpW;
      const jh = Number.isFinite(_drawBufSz.y) && _drawBufSz.y > 0 ? _drawBufSz.y : vpH;
      if (ctx.state.cam.isOrthographicCamera) { e[12] += 2 * jx / jw; e[13] += 2 * jy / jh; }
      else { e[8] += 2 * jx / jw; e[9] += 2 * jy / jh; }
      ctx.state.cam.projectionMatrixInverse.copy(ctx.state.cam.projectionMatrix).invert();
      aoCam.projectionMatrix.copy(ctx.state.cam.projectionMatrix); aoCam.projectionMatrixInverse.copy(ctx.state.cam.projectionMatrixInverse); }
    else { JIT.had = false; if (volPass.unjitteredVP) volPass.unjitteredVP.multiplyMatrices(ctx.state.cam.projectionMatrix, ctx.state.cam.matrixWorldInverse); } }
  if (!ctx.state.__warming) __liveF++;
  {
    const gtaoActive = Boolean(gtao && CFG.ao && !CFG.fastMobile && U.uCel.value < 0.99 && AQ.aoK * (1 - U.uCel.value) > 0.005);
    const sscsDetail = Boolean(CFG.sscs) && AQ.lvl < 2 && GPU.tier > 0 && U.uCel.value < 0.99 && !CFG.fastMobile && z >= 1.12 && (ctx.state.__warming || __liveF > 3);
    sscsPass.enabled = sscsDetail || gtaoActive;
    if (CEL_PASS) CEL_PASS.enabled = CEL.cur > 0.002 || CEL.wipe > 0.001;
    if (sscsPass.enabled) {
      sscsPass.uniforms.uSscsOn.value = sscsDetail ? 1 : 0;
      sscsPass.uniforms.uGtaoInt.value = gtaoActive ? gtao.blendIntensity : 0;
      if (gtaoActive && sscsPass.uniforms.tGtao) sscsPass.uniforms.tGtao.value = gtao.pdRenderTarget.texture;
      const sDir = sun.userData.dir || U.uSunDir.value;
      sscsPass.uniforms.uSunView.value.copy(sDir).transformDirection(ctx.state.cam.matrixWorldInverse).normalize();
      sscsPass.uniforms.uProj.value.copy(ctx.state.cam.projectionMatrix);
      sscsPass.uniforms.uInvProj.value.copy(ctx.state.cam.projectionMatrixInverse);
      sscsPass.uniforms.uCamWorld.value.copy(ctx.state.cam.matrixWorld);
    }
    if (U.uVolOn.value >= 0.5) {
      volPass.rayMat.uniforms.uInvProj.value.copy(ctx.state.cam.projectionMatrixInverse);
      volPass.rayMat.uniforms.uCamWorld.value.copy(ctx.state.cam.matrixWorld);
      volPass.rayMat.uniforms.uCamPos.value.copy(ctx.state.cam.position);
      volPass.rayMat.uniforms.uIsOrtho.value = ctx.state.cam.isOrthographicCamera ? 1 : 0;
    }
    GRADE.uniforms.uInvProj.value.copy(ctx.state.cam.projectionMatrixInverse); GRADE.uniforms.uCamWorldG.value.copy(ctx.state.cam.matrixWorld); /* [ATMOS v3] heat haze dunia */
    if (gtao) {
      gtao.enabled = gtaoActive;
      if (gtao.enabled) {
        const aoRad = THREE.MathUtils.clamp(viewH(z) * 0.028, 2.6, 12.5);
        gtao.gtaoMaterial.uniforms.radius.value = aoRad;
        gtao.gtaoMaterial.uniforms.thickness.value = aoRad * 0.92;
        gtao.gtaoMaterial.uniforms.tDepth.value = sceneDepthTex;
        gtao.pdMaterial.uniforms.tDepth.value = sceneDepthTex;
      }
    }
  }
  pm('taa');
  if (CFG.shadows) renderDynShadow();
  pm('dynsh');
  const _useDirect = Boolean(CFG.directRender && CEL.cur <= 0.002 && CEL.wipe <= 0.001);
  const _gpuTimed = !ctx.state.__warming && !PROF && gpuTimerBegin?.('post');
  const _archDbg = ctx.state._archDebugMat || null;
  if (_archDbg) scene.overrideMaterial = _archDbg;
  try {
    if (_useDirect) {
      renderer.setRenderTarget(null);
      renderer.autoClear = true;
      renderer.setClearColor(0x141612, 1);
      renderer.render(scene, ctx.state.cam);
      if (ctx.renderPass) {
        ctx.renderPass.lastCalls = renderer.info.render.calls;
        ctx.renderPass.lastTris = renderer.info.render.triangles;
      }
    } else {
      if (composer._width <= 4 || composer._height <= 4) composer.setSize(vpW, vpH);
      composer.render();
    }
  } finally {
    if (_archDbg) scene.overrideMaterial = null;
    if (_gpuTimed) gpuTimerEnd?.();
    if (CFG.shadows) shadowFrameEnd();
  }
  if (BENCH.cap) BENCH.cap(); pm('composer');
  const _workMs = performance.now() - _tWork0;
  if (_workSamples.length < 32) _workSamples.push(_workMs);
  stepAQ(_workMs); ctx.state.fpsAcc += dt; ctx.state.fpsN++; if (ctx.state.fpsAcc > 0.5) { const _curFps = Math.round(1000 / (AQ.real || 16.7)); const _fpsEl = $('#fps'); if (_fpsEl) _fpsEl.textContent = _curFps; const _fpsWrap = $('#fpsWrap'); if (_fpsWrap) _fpsWrap.dataset.fps = _curFps >= 45 ? 'good' : _curFps >= 28 ? 'mid' : 'low'; /* fps nyata dari performance.now; dt simulasi di-clamp */ if ($('#sv')) $('#sv').textContent = nv.toLocaleString('id-ID'); document.documentElement.dataset.perf = JSON.stringify({ fps: _curFps, quality: CFG.quality, directRender: _useDirect, frameMs: +(AQ.real || 16.7).toFixed(1), cpuMs: +AQ.cpuMs.toFixed(1), gpuMs: +AQ.gpuMs.toFixed(1), shadowMs: +AQ.shadowGpuMs.toFixed(1), postMs: +AQ.postGpuMs.toFixed(1), aqLvl: AQ.lvl, cpuLvl: AQ.cpuLvl, dpr: CFG.dpr, calls: ctx.renderPass?.lastCalls ?? renderer.info.render.calls, tris: ctx.renderPass?.lastTris ?? renderer.info.render.triangles, tex: renderer.info.memory.textures, veh: nv, stage1Trees: window.__stage1TreesFlushed || null, hydratedMs: window.__bootProfile?.hydratedMs || null, totalMs: window.__bootProfile?.totalMs || null }); ctx.state.fpsAcc = 0; ctx.state.fpsN = 0; }
}

const __fl0 = performance.now();
ctx.state.__warming = false; let __liveF = 0;
loaderSet('Menyiapkan pencahayaan, atmosfer & bayangan…', 0.94); await tick0();
if (/gray/.test(location.search)) toggleGray(true);
/* Architectural Inspection Modes (`?archDebug=clay|wire|mat|xray|normals|section|audit`
   or `window.__setArchDebugMode(mode, opts)`):
   Zero-cost during normal play; provides clay, CAD wireframe, flat material, additive X-ray overlap
   heatmap, back-face/ground-gap normals, dynamic section-cut plane, and 3D geoAudit defect overlays. */
const _disposeAuditOverlay = () => {
  const grp = ctx.state._archAuditGroup;
  if (!grp) return;
  scene.remove(grp);
  grp.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
      else o.material.dispose();
    }
  });
  ctx.state._archAuditGroup = null;
};

const _makeWorldPosDebugMat = (opts, fragBody, cacheKey) => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1.0, metalness: 0.0, fog: false, ...opts });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDbgWPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 _dbgWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _dbgWp = instanceMatrix * _dbgWp;
        #endif
        vDbgWPos = (modelMatrix * _dbgWp).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDbgWPos;')
      .replace('#include <dithering_fragment>', `${fragBody}\n#include <dithering_fragment>`);
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
};

window.__runGeoAudit = (bounds = null) => {
  if (!ctx._geoAudit) return { ok: true, enabled: false, partCount: 0, defectCount: 0, byCode: {}, defects: [] };
  const res = runGeoAudit(ctx._geoAudit, { bounds, exclusions: ctx.CUSTOM_STERILE_RECTS || [] });
  return {
    ok: res.ok,
    enabled: ctx._geoAudit.enabled,
    partCount: res.partCount,
    defectCount: res.defectCount,
    byCode: res.byCode,
    defects: res.defects.map(d => ({
      code: d.code,
      severity: d.severity,
      partId: d.partId,
      otherPartId: d.otherPartId || null,
      fid: d.fid,
      role: d.role,
      pos: d.pos,
      metric: d.metric || null,
      message: d.message,
      box: d.box ? [d.box.min.x, d.box.min.y, d.box.min.z, d.box.max.x, d.box.max.y, d.box.max.z] : null,
    })),
  };
};

window.__setArchDebugMode = (mode = 'lit', opts = null) => {
  const m = String(mode || 'lit').toLowerCase();
  if (ctx.state._archDebugMat) { ctx.state._archDebugMat.dispose(); ctx.state._archDebugMat = null; }
  _disposeAuditOverlay();
  if (ctx.state._archSavedClipPlanes !== undefined) {
    renderer.clippingPlanes = ctx.state._archSavedClipPlanes;
    ctx.state._archSavedClipPlanes = undefined;
  }
  if (ctx.state._archMatSaved) {
    const sv = ctx.state._archMatSaved;
    sun.intensity = sv.sun; hemi.intensity = sv.hemi; fillL.intensity = sv.fill; rimL.intensity = sv.rim;
    if (bloom) bloom.enabled = sv.bloom;
    ctx.state._archMatSaved = null;
  }
  if (ctx.state._archHiddenObjs) {
    for (const [obj, vis] of ctx.state._archHiddenObjs) obj.visible = vis;
    ctx.state._archHiddenObjs = null;
  }
  const hidden = [];
  const hideOne = o => { if (o && o.visible) { hidden.push([o, o.visible]); o.visible = false; } };
  const needsSkyHide = m === 'xray' || m === 'normals' || m === 'section';
  if (needsSkyHide) {
    hideOne(skyDome);
    if (CELESTIAL?.sunGroup) hideOne(CELESTIAL.sunGroup);
    if (CELESTIAL?.moonGroup) hideOne(CELESTIAL.moonGroup);
  }
  if (opts && opts.hideTrees && m !== 'lit') {
    if (Array.isArray(TGROUPS)) for (const tg of TGROUPS) hideOne(tg);
    if (grass) hideOne(grass);
    scene.traverse(o => {
      if (!o || !o.visible || !o.isMesh) return;
      if (o.userData?.isTreeLOD || o.userData?.isShrub) hideOne(o);
    });
  }
  if (hidden.length) ctx.state._archHiddenObjs = hidden;

  if (m === 'clay') {
    /* FrontSide is mandatory so the sky dome's front hemisphere (between ortho cam & city) stays back-face culled! */
    ctx.state._archDebugMat = new THREE.MeshStandardMaterial({ color: 0xd8d3c9, roughness: 0.88, metalness: 0.02, side: THREE.FrontSide });
  } else if (m === 'wireframe' || m === 'wire') {
    /* Pure GPU Architectural CAD Edge/Wireframe Material (FrontSide so sky dome stays culled, fog: false, zero CPU array reads!) */
    const wm = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1.0, metalness: 0.0, side: THREE.FrontSide, fog: false });
    wm.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `
        {
          vec3 _dx = dFdx(vViewPosition);
          vec3 _dy = dFdy(vViewPosition);
          vec3 _fn = normalize(cross(_dx, _dy) + vec3(1e-6));
          float _nE = length(dFdx(_fn)) + length(dFdy(_fn));
          float _px = max(0.02, length(_dx.xy) + length(_dy.xy));
          float _zE = (abs(dFdx(vViewPosition.z)) + abs(dFdy(vViewPosition.z))) / _px;
          float _ink = clamp(max(smoothstep(0.08, 0.30, _nE), smoothstep(0.75, 1.95, _zE) * 0.90), 0.0, 1.0);
          float _sh = 0.80 + 0.16 * clamp(abs(_fn.z), 0.0, 1.0);
          vec3 _paper = vec3(0.86, 0.90, 0.94) * _sh;
          vec3 _line  = vec3(0.03, 0.08, 0.16);
          gl_FragColor = vec4(mix(_paper, _line, _ink), 1.0);
        }
        #include <dithering_fragment>`);
    };
    wm.customProgramCacheKey = () => 'archDebugCadWire_v3';
    ctx.state._archDebugMat = wm;
  } else if (m === 'mat' || m === 'material') {
    ctx.state._archMatSaved = { sun: sun.intensity, hemi: hemi.intensity, fill: fillL.intensity, rim: rimL.intensity, bloom: bloom ? bloom.enabled : false };
    sun.intensity = 0.65; hemi.intensity = 2.10; fillL.intensity = 0.90; rimL.intensity = 0.25;
    if (bloom) bloom.enabled = false;
  } else if (m === 'xray') {
    /* Additive overlap/overdraw heatmap: stacked or intersecting volumes spike bright orange/white! */
    ctx.state._archDebugMat = _makeWorldPosDebugMat(
      { side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending },
      `{
        vec3 _fn = normalize(cross(dFdx(vDbgWPos), dFdy(vDbgWPos)) + vec3(1e-7));
        float _rim = 0.45 + 0.55 * abs(_fn.y);
        gl_FragColor = vec4(vec3(0.14, 0.045, 0.015) * _rim, 1.0);
      }`,
      'archDebugXray_v1'
    );
  } else if (m === 'normals') {
    /* Back-face & ground-gap detector: exposed back-faces glow hot magenta; 0.02..0.24m band highlights cyan! */
    ctx.state._archDebugMat = _makeWorldPosDebugMat(
      { side: THREE.DoubleSide },
      `{
        vec3 _wn = normalize(cross(dFdx(vDbgWPos), dFdy(vDbgWPos)) + vec3(1e-7));
        vec3 _col = gl_FrontFacing ? (_wn * 0.5 + 0.5) : vec3(1.0, 0.0, 1.0);
        float _gBand = step(0.02, vDbgWPos.y) * (1.0 - step(0.24, vDbgWPos.y));
        _col = mix(_col, vec3(0.0, 0.95, 1.0), _gBand * 0.65);
        gl_FragColor = vec4(_col, 1.0);
      }`,
      'archDebugNormals_v1'
    );
  } else if (m === 'section') {
    /* Architectural section-cut plane (horizontal plan cut by default, or axis='x'|'z' vertical section). */
    const axis = String(opts?.axis || 'y').toLowerCase();
    const pos = Number.isFinite(opts?.pos) ? opts.pos : (Number.isFinite(opts?.yCut) ? opts.yCut : 10.0);
    const sign = opts?.flip ? 1 : -1;
    const plane = axis === 'x'
      ? new THREE.Plane(new THREE.Vector3(sign, 0, 0), -sign * pos)
      : axis === 'z'
        ? new THREE.Plane(new THREE.Vector3(0, 0, sign), -sign * pos)
        : new THREE.Plane(new THREE.Vector3(0, sign, 0), -sign * pos);
    ctx.state._archSavedClipPlanes = renderer.clippingPlanes ? renderer.clippingPlanes.slice() : [];
    renderer.clippingPlanes = [...ctx.state._archSavedClipPlanes, plane];
    ctx.state._archDebugMat = _makeWorldPosDebugMat(
      { side: THREE.DoubleSide },
      `{
        vec3 _wn = normalize(cross(dFdx(vDbgWPos), dFdy(vDbgWPos)) + vec3(1e-7));
        float _l = 0.55 + 0.45 * clamp(dot(_wn, normalize(vec3(0.45, 0.82, 0.35))), -0.2, 1.0);
        vec3 _col = gl_FrontFacing ? vec3(0.84, 0.82, 0.78) * _l : vec3(0.88, 0.20, 0.14);
        gl_FragColor = vec4(_col, 1.0);
      }`,
      'archDebugSection_v1'
    );
  } else if (m === 'audit') {
    /* 3D Defect Overlay Pins from pre-merge Layer-1 GeoAudit (color-coded unlit wire boxes over dimmed flat scene). */
    ctx.state._archMatSaved = { sun: sun.intensity, hemi: hemi.intensity, fill: fillL.intensity, rim: rimL.intensity, bloom: bloom ? bloom.enabled : false };
    sun.intensity = 0.35; hemi.intensity = 1.15; fillL.intensity = 0.45; rimL.intensity = 0.10;
    if (bloom) bloom.enabled = false;
    const report = opts?.report || (ctx._geoAudit ? runGeoAudit(ctx._geoAudit, { bounds: opts?.bounds, exclusions: ctx.CUSTOM_STERILE_RECTS || [] }) : null);
    const defects = report?.defects || [];
    const grp = new THREE.Group();
    grp.name = 'ArchGeoAuditOverlay';
    grp.renderOrder = 9990;
    const colorOf = (code) => {
      if (code === 'COPLANAR_ZFIGHT' || code === 'INSUFFICIENT_GLASS_RECESS') return 0xff00ff;
      if (code === 'ILLEGAL_OVERLAP' || code === 'EXCLUSION_VIOLATION') return 0xffdd00;
      if (code === 'DISCONNECTED_BRIDGE_END') return 0x00eeff;
      return 0xff2233;
    };
    for (let i = 0; i < Math.min(defects.length, 400); i++) {
      const d = defects[i];
      const b = d.box instanceof THREE.Box3
        ? d.box
        : Array.isArray(d.box) && d.box.length === 6
          ? new THREE.Box3(new THREE.Vector3(d.box[0], d.box[1], d.box[2]), new THREE.Vector3(d.box[3], d.box[4], d.box[5]))
          : new THREE.Box3(
              new THREE.Vector3((d.pos?.[0] ?? 0) - 0.8, (d.pos?.[1] ?? 0) - 0.8, (d.pos?.[2] ?? 0) - 0.8),
              new THREE.Vector3((d.pos?.[0] ?? 0) + 0.8, (d.pos?.[1] ?? 0) + 0.8, (d.pos?.[2] ?? 0) + 0.8),
            );
      const sz = new THREE.Vector3();
      const ct = new THREE.Vector3();
      b.getSize(sz); b.getCenter(ct);
      const tmpBox = new THREE.BoxGeometry(Math.max(0.6, sz.x), Math.max(0.6, sz.y), Math.max(0.6, sz.z));
      const wg = new THREE.EdgesGeometry(tmpBox);
      tmpBox.dispose();
      const wm = new THREE.LineBasicMaterial({ color: colorOf(d.code), depthTest: false, depthWrite: false, transparent: true, opacity: 0.95 });
      const lines = new THREE.LineSegments(wg, wm);
      lines.position.copy(ct);
      lines.renderOrder = 9991;
      grp.add(lines);
    }
    scene.add(grp);
    ctx.state._archAuditGroup = grp;
  }
  ctx.state.needRender = true;
};

window.__inspectTarget = (cx, cz, radius = 90, view = 'plan', opts = {}) => {
  const r = Math.max(15, Number(radius) || 90);
  const v = String(view || 'plan').toLowerCase();
  const baseZ = THREE.MathUtils.clamp(620 / r, 0.8, 12.0);
  const presets = {
    plan:        [cx, cz, baseZ * 0.95, 0.0, 0],
    obliquene:   [cx, cz, baseZ * 1.15, Math.PI * 0.25, 0],
    obliquesw:   [cx, cz, baseZ * 1.15, Math.PI * 1.25, 0],
    grazingn:    [cx, cz, baseZ * 1.65, 0.0, 1],
    grazinge:    [cx, cz, baseZ * 1.65, Math.PI * 0.5, 1],
    grazings:    [cx, cz, baseZ * 1.65, Math.PI, 1],
    grazingw:    [cx, cz, baseZ * 1.65, Math.PI * 1.5, 1],
    courtyardup: [cx, cz, Math.max(5.5, baseZ * 2.2), Math.PI * 0.25, 1],
  };
  const [tx, tz, zoom, yaw, proj] = presets[v] || presets.plan;
  if (typeof window.__jaksimJump === 'function') {
    window.__jaksimJump(tx, tz, zoom, yaw, proj, opts.hour ?? null);
  }
  if (opts.mode) {
    window.__setArchDebugMode(opts.mode, opts);
  }
  ctx.state.needRender = true;
  return { view: v, cx: tx, cz: tz, zoom: +zoom.toFixed(2), yaw: +yaw.toFixed(3), proj, mode: opts.mode || null };
};

window.__jaksimInspect = window.__setArchDebugMode;
{
  const _qs = new URLSearchParams(location.search);
  const _dbgMode = (_qs.get('archDebug') || _qs.get('inspect') || '').toLowerCase();
  const _dbgOpts = {
    hideTrees: _qs.get('hideTrees') === '1' || _qs.get('hideTrees') === 'true',
    axis: _qs.get('sectionAxis') || 'y',
    pos: _qs.has('sectionPos') ? parseFloat(_qs.get('sectionPos')) : (_qs.has('sectionY') ? parseFloat(_qs.get('sectionY')) : undefined),
  };
  if (/^(clay|wireframe|wire|mat|material|xray|normals|section|audit)$/.test(_dbgMode)) {
    window.__setArchDebugMode(_dbgMode, _dbgOpts);
  }
  const _it = _qs.get('inspectTarget');
  if (_it) {
    const _parts = _it.split(',');
    const _cx = parseFloat(_parts[0]), _cz = parseFloat(_parts[1]);
    const _rad = _parts[2] ? parseFloat(_parts[2]) : 90;
    const _view = _parts[3] || 'plan';
    if (Number.isFinite(_cx) && Number.isFinite(_cz)) {
      setTimeout(() => window.__inspectTarget(_cx, _cz, _rad, _view, _dbgMode ? { ..._dbgOpts, mode: _dbgMode } : _dbgOpts), 600);
    }
  }
}
resize(); updateSky(1); applyCamera(); updView(); fitShadow(sun.userData.dir); placeRim(); updateTreeLOD(true);
freezeStaticMatrices();
const __prepMs = Math.round(performance.now() - __fl0);
/* [FAST COLD-BOOT] Pre-kompilasi HANYA material yang aktif di tampilan awal (tidak memaksa 400+ mesh tersembunyi/rain/LOD jauh),
   lalu beri 1 frame compositor breath agar ANGLE/Metal tidak pernah memblokir main thread! */
const __wt0 = performance.now();
try {
  if (renderer.compileAsync) {
    await Promise.race([renderer.compileAsync(scene, ortho), new Promise(r => setTimeout(r, 200))]);
  } else {
    renderer.compile(scene, ortho);
  }
  loaderSet('Menyiapkan frame pertama…', 0.97);
  await new Promise(r => requestAnimationFrame(r));
  window.__compileMs = Math.round(performance.now() - __wt0); const __pu0 = performance.now();
  /* [PERF] pre-upload terukur 8–97 s di headless (sinkron finish() menahan loading) -> MATI default, hanya ?preup untuk eksperimen */
  if (/[?&]preup/.test(location.search)) { const fc = [], texs = new Set(), rtW = new THREE.WebGLRenderTarget(4, 4), prevRT = renderer.getRenderTarget(), sAU = renderer.shadowMap.autoUpdate, sNU = renderer.shadowMap.needsUpdate;
    const addT = v => { if (v && v.isTexture && !v.isRenderTargetTexture && !v.isVideoTexture) texs.add(v); };
    for (const k in U) addT(U[k] && U[k].value);
    const ic = [], dr = new Map();
    scene.traverse(o => { if (o.frustumCulled) { o.frustumCulled = false; fc.push(o); }
      if (o.isInstancedMesh && o.count > 1) { ic.push(o, o.count); o.count = 1; }
      const gm = o.geometry; if (gm && !dr.has(gm) && (o.isMesh || o.isLine || o.isPoints)) { dr.set(gm, [gm.drawRange.start, gm.drawRange.count]); gm.setDrawRange(0, o.isPoints ? 1 : o.isLine ? 2 : 3); }
      const ms = Array.isArray(o.material) ? o.material.slice() : o.material ? [o.material] : []; if (o.customDepthMaterial) ms.push(o.customDepthMaterial);
      for (const m of ms) { for (const k in m) addT(m[k]); if (m.uniforms) for (const k in m.uniforms) addT(m.uniforms[k] && m.uniforms[k].value); } });
    for (const t of texs) { try { renderer.initTexture(t); } catch (e) {} }
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
    try { renderer.setRenderTarget(rtW); renderer.render(scene, ortho); } finally { renderer.setRenderTarget(prevRT); renderer.shadowMap.autoUpdate = sAU; renderer.shadowMap.needsUpdate = sNU; rtW.dispose(); for (const o of fc) o.frustumCulled = true; for (let i = 0; i < ic.length; i += 2) ic[i].count = ic[i + 1]; for (const [gm, [a, b]] of dr) gm.setDrawRange(a, b); } renderer.getContext().finish(); }
  window.__preupMs = Math.round(performance.now() - __pu0);
} catch (e) { console.warn('[Boot compileAsync]', e); }
/* FULL-PIPELINE WARMUP GATE: render 1 frame senyap agar pass post-process siap sebelum #loader dibuka, dengan yield rAF */
const __tk0 = performance.now();
ctx.state.__warming = true;
try {
  tick();
} catch (err) {
  console.error('[Warmup tick error]', err);
} finally {
  ctx.state.__warming = false;
}
window.__flProf = { prepMs: __prepMs, compileMs: window.__compileMs, warmupTickMs: Math.round(performance.now() - __tk0) };
await new Promise(r => requestAnimationFrame(r));
loaderSet('Menyiapkan tampilan…', 0.99); await tick0();
if (document.fonts && document.fonts.ready) { try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 120))]); } catch (e) {} }
await tick0();
loaderSet('Siap', 1);
{
  let _revealed = false;
  const finishReveal = () => {
    if (_revealed) return;
    _revealed = true;
    const ld = $('#loader');
    if (LMAP.redraw && ctx.state.cam.isOrthographicCamera) { try { LMAP.redraw(ctx.state.cam); } catch (e) {} }
    if (!REDUCED) {
      try {
        const r0 = performance.now(), cx = CAM.cur.x, cz = CAM.cur.z, R1 = viewH(CAM.cur.zoom) * Math.max(1, Math.max(1, innerWidth) / Math.max(1, innerHeight)) * 0.8 + 320, hasI = 'intensity' in sun.shadow, shI = hasI ? sun.shadow.intensity : 1;
        U.uRise.value.set(0, cx, cz, 260);
        const rise = () => { const k = Math.min(1, (performance.now() - r0) / 900), e = 1 - Math.pow(1 - k, 3); U.uRise.value.x = e * R1; if (hasI) sun.shadow.intensity = shI * (0.25 + 0.75 * e);
          if (k < 1) requestAnimationFrame(rise); else { U.uRise.value.x = 1e9; if (hasI) sun.shadow.intensity = shI; } };
        requestAnimationFrame(rise);
      } catch (e) { U.uRise.value.x = 1e9; }
    }
    if (ld) { ld.classList.add('reveal'); setTimeout(() => { try { LMAP.dispose?.(); } catch (e) {} ld.remove(); }, REDUCED ? 0 : 900); }
    try { animate('.ui', { opacity: [0, 1], scale: [REDUCED ? 1 : 0.92, 1] }, { delay: stagger(0.06, { startDelay: REDUCED ? 0.1 : 0.35 }), type: 'spring', stiffness: 420, damping: 22 }); } catch (e) { document.querySelectorAll('.ui').forEach(el => { el.style.opacity = '1'; }); }
    try { placeScrim(); } catch (e) {}
  };
  /* Hard failsafe: #loader tidak boleh pernah terkunci permanen di "OK" walau tab sempat throttled / backgrounded atau ada error pasca-warmup */
  const _revealFailsafe = setTimeout(() => {
    if (!_revealed) {
      console.warn('[JakSim] Loader reveal failsafe triggered after OK');
      if (!_rafId && !ctx.state.contextLost) { try { scheduleNext(); } catch (e) {} }
      finishReveal();
    }
  }, 3500);
  requestAnimationFrame(async () => {
    try {
      /* [LOADER v2] 1) Sample 2 live frames (capped at 100ms wall time) for truthful reveal calibration without delaying initial reveal */
      _workSamples.length = 0;
      clock.getDelta();
      try { tick(); } catch (err) { console.error('[Reveal tick error]', err); }
      const ft = [];
      let wasHidden = document.hidden;
      const tGate0 = performance.now();
      let tPrev = tGate0;
      for (let i = 0; i < 2 && (performance.now() - tGate0) < 100; i++) {
        await new Promise(r => requestAnimationFrame(r));
        if (document.hidden) wasHidden = true;
        const tn = performance.now();
        ft.push(tn - tPrev);
        tPrev = tn;
      }
      if (!ft.length) ft.push(16.7);
      ft.sort((a, b) => a - b);
      const ws = _workSamples.length ? _workSamples.slice().sort((a, b) => a - b) : [16.7];
      const med = ft[Math.floor(ft.length * 0.5)];
      const workMed = ws[Math.floor(ws.length * 0.5)];
      window.__gateMs = { med: +med.toFixed(1), workMed: +workMed.toFixed(1), n: ft.length };
      if (!AQ.off && !wasHidden && !document.hidden) {
        try {
          const capMs = 1000 / Math.max(15, CFG.fpsCap || 60);
          if (med > Math.max(55, capMs * 1.85)) applyQ(3);
          else if (med > Math.max(40, capMs * 1.45)) applyQ(2);
          else if (med > Math.max(30, capMs * 1.20)) applyQ(1);
        } catch (err) { console.error('[Reveal applyQ error]', err); }
      }
      try { if (!/[?&]q=/.test(location.search) && !/[?&]tier=/.test(location.search)) { let pr = JSON.parse(localStorage.getItem(GPU.pk) || 'null');
          const minT = (!GPU.isSoftware && ((GPU.isApple && !GPU.isIOS) || GPU.profile === 'discrete-high' || GPU.profile === 'discrete-mid')) ? 1 : 0;
          if (!pr || pr.base !== GPU.base) pr = { base: GPU.base, adj: 0, cap: GPU.cap ?? (MOBILE ? 1 : 3) };
          if (!wasHidden && !document.hidden) {
            /* Hanya demosi bila work-time nyata berat (bukan hitch cold-boot/VSync!) & jangan kunci permanen cap ke 0 di Apple Silicon / GPU desktop */
            if (workMed > 26 && med > 44 && GPU.tier > minT) { if ((pr.bad = (pr.bad || 0) + 1) >= 3) { pr.adj = Math.max(minT, GPU.tier - 1) - GPU.base; pr.bad = 0; } } else pr.bad = 0;
            if (workMed < 9.5 && med < 22 && GPU.tier < (GPU.cap ?? 3) && _workSamples.length >= 4) { pr.adj = Math.min(GPU.cap ?? 3, GPU.tier + 1) - GPU.base; pr.cap = GPU.cap ?? 3; }
          }
          pr.ms = +med.toFixed(1); pr.workMs = +workMed.toFixed(1); pr.at = Date.now(); localStorage.setItem(GPU.pk, JSON.stringify(pr)); } } catch (e) {}
      /* 3) Immediate reveal */
      const tNow = performance.now();
      AQ.t0 = AQ.last = tNow; AQ.acc = AQ.n = AQ.bad = AQ.good = 0; AQ.real = 16.7; AQ.live = true;
    } catch (err) {
      console.error('[Reveal gate error]', err);
    } finally {
      clearTimeout(_revealFailsafe);
      finishReveal();
      if (window.__longTasks && !window.__longTasks.bootDoneAt) {
        window.__longTasks.bootDoneAt = performance.now();
      }
      if (/[?&](bench|prof=dom)/.test(location.search)) {
        import('../core/bench-harness.js').then(m => m.initBenchHarness(ctx)).catch(e => console.error('[BenchHarness]', e));
      }
      if (/[?&]perf=1/.test(location.search) && !window.__perfBadge) {
        const el = document.createElement('div');
        el.id = 'jaksim-perf-badge';
        el.style.cssText = 'position:fixed;top:64px;right:12px;z-index:9999;pointer-events:none;background:rgba(10,12,16,0.86);color:#7ee787;font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;padding:5px 8px;border:1px solid rgba(126,231,135,0.35);border-radius:6px;white-space:nowrap;';
        el.textContent = 'PERF: init...';
        document.body.appendChild(el);
        window.__perfBadge = el;
      }
    }
  });
}
window.__perfStats = () => ({
  fps: Math.round(1000 / (AQ.real || 16.7)),
  frameMs: +(AQ.real || 16.7).toFixed(1),
  cpuMs: +AQ.cpuMs.toFixed(1),
  calls: ctx.renderPass?.lastCalls ?? renderer.info.render.calls,
  triangles: ctx.renderPass?.lastTris ?? renderer.info.render.triangles,
  geometries: renderer.info.memory.geometries,
  textures: renderer.info.memory.textures,
  preset: CFG.quality,
  directRender: Boolean(CFG.directRender && CEL.cur <= 0.002 && CEL.wipe <= 0.001),
});
window.__dio = { AIR_JETS, AIR_HELIS, jetGeo, jetLightGeo, CLOUDS, cloudU, cloudOvlPass, boltMesh, flashBeam, RAIN_CELLS, setWxMode: ctx.setWxMode, triggerStrike: ctx.triggerStrike, volPass, cloudVeilMesh, smaa, ribMesh, stepWind, WF, windBase, GAMBIR: ctx.state.GAMBIR, get TRAINS() { return ctx.TRAINS; }, get placeStreamer() { return ctx.placeStreamer; }, MODS, STOPS, WIND, dustMat, moteMat, dust, motes, gustAt, windAt, THREE, sun, fillL, rimL, hemi, taa, SH, bloom, GRADE, CEL, CELESTIAL, animeWorld, celWorldGeo, worldBArch, REAL_BLDG, CEL_PASS, ANIME, setCel, toggleCel, CFG, CAM, ENV, FT, TREE_STATS, TGROUPS, AQ, GPU, applyQ, setQualityPreset: ctx.setQualityPreset, updateTreeLOD, toggleGray, MODB, groundAt, scene, composer, renderer, U, WORLD_ANCHORS: ctx.WORLD_ANCHORS, resources: ctx.resources, get VEH() { return ctx.VEH; }, get PEDS() { return ctx.PEDS; }, get EDGES() { return ctx.EDGES; }, getResourceInventory: ctx.getResourceInventory, get cam() { return ctx.state.cam; }, hov: () => ctx.state.hoverF, hovChanges: () => ctx.state.hovChanges, pin: re => { const fi = FT.findIndex(F => re.test(F.rec.n || '')); if (fi >= 0) { ctx.state.pinnedF = fi; ctx.state.tipF = -2; showTip(fi); } return fi; }, unpin,
  setRealTime: v => { ENV.realtime = !!v; if (v) { ctx.state.PLAY = false; $('#play')?.setAttribute('aria-pressed', 'false'); ENV.hour = getWibHour(); timeEl.value = ENV.hour; } },
  go: (lon, lat, z) => { const [x, zz] = toXZ(lon, lat); Object.assign(CAM.goal, { x, z: zz, zoom: z }); Object.assign(CAM.cur, { x, z: zz, zoom: z, yaw: CAM.goal.yaw }); for (const k in CAM.vel) CAM.vel[k] = 0; }, setProj, src: v => { ctx.state.SRC_GOAL = v; } };
}
