import * as THREE from 'three';
import { clamp, smoothstep, lerp } from './event-director.js';

/**
 * JakSim Hybrid Diorama Spatial Acoustics — World-Space Listener + Screen-Coherent Projection.
 *
 * Acoustic Architecture Note (Isometric/Orthographic vs Perspective Diorama):
 *   A raw 1:1 Three.js camera listener fails for orthographic/isometric dioramas because the
 *   orthographic camera sits ~4,000 m back along the view ray; placing Web Audio's AudioListener
 *   at the raw camera position collapses distance cues and makes nearby street sounds silent.
 *   Instead, JakSim uses a **Hybrid Virtual-Ear Model**:
 *     - Listener world position sits directly above the focal point `CAM.cur` at zoom-derived
 *       virtual ear altitude `earY` (10 m street micro .. 2400 m full-city macro), oriented along
 *       the active camera's horizontal basis `(right, fwd)` and pitch.
 *     - Elevation-compensated ray reference `(rayRefX, wy, rayRefZ)` aligns high-altitude
 *       entities (jets, helicopters, elevated MRT/LRT viaducts) 1:1 with screen center so
 *       Doppler inflection and peak loudness match visual flybys in BOTH Ortho and Perspective.
 *     - HRTF 3D unit-sphere coordinates blend true 360-degree camera-frame world azimuth
 *       `(rayRx, dyEar, rayRz)` with viewport alignment inside the frustum, eliminating NDC
 *       edge-clamp distortion and behind-camera flips when rotating or switching projections.
 */

const ZOOM_MIN = 0.18;
const ZOOM_MAX = 36.0;
const LOG_Z_MIN = Math.log2(ZOOM_MIN);
const LOG_Z_SPAN = Math.log2(ZOOM_MAX / ZOOM_MIN);

/** Compute continuous overlapping 4-stratum zoom weights (Macro -> Skyline -> Corridor -> Micro). */
export function computeZoomStrata(zoom) {
  const z = clamp(zoom || 1.5, ZOOM_MIN, ZOOM_MAX);
  const zNorm = clamp((Math.log2(z) - LOG_Z_MIN) / LOG_Z_SPAN, 0, 1);

  // Virtual ear altitude: 2400 m at full-city overview (0.18) down to 10 m at micro street zoom (36.0)
  const earY = clamp(2400 * Math.pow(10 / 2400, zNorm), 10, 2400);

  // 1) Macro Overview (0.18..0.55): city-wide basin hum, distant transport, wind, high aviation
  const macroK = 1 - smoothstep(0.14, 0.44, zNorm);

  // 2) Skyline / Elevated Band (0.55..3.5): urban traffic corridors, elevated rail/toll, aircraft
  const skyK = smoothstep(0.15, 0.34, zNorm) * (1 - smoothstep(0.56, 0.82, zNorm));

  // 3) Corridor & District Presence (rises continuously from zoom ~0.85 -> 3.0 and stays full to 36x)
  const corridorK = smoothstep(0.26, 0.54, zNorm);

  // 4) Micro Street Detail (rises continuously from zoom ~3.2 -> 18..36x)
  const microK = smoothstep(0.52, 0.86, zNorm);

  // Monotonic combined ground-level energy (never drops at mid-zoom transitions)
  const groundPresence = clamp(corridorK * 0.76 + microK * 0.44, 0, 1.20);

  // Per-domain altitude gates:
  // - Helicopters: zero at macro overview (<0.50), full in skyline/corridor, soft overhead in deep micro
  const heliZoomGate = smoothstep(0.20, 0.34, zNorm) * lerp(1.0, 0.24, smoothstep(0.68, 0.90, zNorm));
  // - Commercial Jets: quiet distant sky trail at macro, full in skyline/corridor, soft overhead in micro
  const jetZoomGate = lerp(0.06, 1.0, smoothstep(0.14, 0.34, zNorm)) * lerp(1.0, 0.28, smoothstep(0.66, 0.92, zNorm));
  // - Trains: whisper-quiet at macro, strong across corridor into vivid micro-zoom detail
  const trainZoomGate = smoothstep(0.19, 0.39, zNorm) * lerp(0.68, 1.56, smoothstep(0.32, 0.80, zNorm));

  // Baseline altitude air-absorption low-pass cutoff (Hz)
  const airLPF = lerp(650, 19500, Math.pow(zNorm, 1.36));

  let dominantStratum = 'CORRIDOR';
  if (microK >= 0.55) dominantStratum = 'MICRO';
  else if (corridorK >= 0.60) dominantStratum = 'CORRIDOR';
  else if (skyK >= macroK && skyK >= 0.35) dominantStratum = 'SKYLINE';
  else dominantStratum = 'MACRO';

  return {
    zoom: z,
    zNorm,
    earY,
    macroK,
    skyK,
    corridorK,
    microK,
    dominantStratum,
    groundPresence,
    heliZoomGate,
    jetZoomGate,
    trainZoomGate,
    airLPF,
  };
}

export function createSpatialFrustum(ctx, occlusionSolver = null) {
  const _mVP = new THREE.Matrix4();
  const _v4 = new THREE.Vector4();
  const _vFwd = new THREE.Vector3();
  const _vRight = new THREE.Vector3();
  const _vUp = new THREE.Vector3();
  const _camPos = new THREE.Vector3();
  const _camQuat = new THREE.Quaternion();
  const _trTmpA = [0, 0, 0, 0];
  const _trTmpB = [0, 0, 0, 0];

  let _occlusion = occlusionSolver;
  let _prevX = null;
  let _prevZ = null;
  let _prevZoom = null;
  let _prevYaw = null;
  let _prevProj = null;

  const _projOut = {
    ndcX: 0, ndcY: 0, inFront: true,
    outsideNdc: 0, frustumVis: 0, focusW: 0,
    rx: 0, rz: 0, horizDist: 0,
    rayRx: 0, rayRz: 0, rayDist: 0,
    dist3D: 0,
    hrtfX: 0, hrtfY: 0, hrtfZ: -10,
  };

  function setOcclusionSolver(solver) {
    _occlusion = solver;
  }

  /**
   * Capture a consistent camera & listener snapshot at ~25-30 Hz.
   * Called after applyCamera() and BEFORE TAA Halton jitter so projectionMatrix is clean.
   */
  function captureCamFrame(zoomDirVel, dt = 0.036) {
    const { CAM, viewH, U } = ctx;
    const cam = ctx.state.cam;
    const camX = CAM.cur.x;
    const camZ = CAM.cur.z;
    const strata = computeZoomStrata(CAM.cur.zoom);
    const { zoom, zNorm, earY } = strata;
    const vh = viewH(zoom);
    const aspect = Math.max(
      0.5,
      (typeof innerWidth === 'number' ? innerWidth : 1280) /
        Math.max(1, typeof innerHeight === 'number' ? innerHeight : 800)
    );
    const vw = vh * aspect;
    const yaw = CAM.cur.yaw;
    const isPersp = !!(cam && cam.isPerspectiveCamera);

    if (cam) {
      cam.getWorldPosition(_camPos);
      cam.getWorldQuaternion(_camQuat);
      _vFwd.set(0, 0, -1).applyQuaternion(_camQuat).normalize();
      _vRight.set(1, 0, 0).applyQuaternion(_camQuat).normalize();
      _vUp.set(0, 1, 0).applyQuaternion(_camQuat).normalize();
      _mVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    } else {
      const sy = Math.sin(yaw), cy = Math.cos(yaw);
      _vRight.set(cy, 0, -sy);
      _vFwd.set(-sy * 0.816, -0.577, -cy * 0.816);
      _vUp.set(-sy * 0.577, 0.816, -cy * 0.577);
      _camPos.set(camX + sy * 800, 600, camZ + cy * 800);
      _mVP.identity();
    }

    let rX = _vRight.x, rZ = _vRight.z;
    const rLen = Math.hypot(rX, rZ) || 1;
    rX /= rLen; rZ /= rLen;

    let fX = _vFwd.x, fZ = _vFwd.z;
    const fLen = Math.hypot(fX, fZ) || 1;
    fX /= fLen; fZ /= fLen;

    const pitchRad = Math.asin(clamp(-_vFwd.y, -1, 1));

    // Normalized vector from ground target (camX, 0, camZ) back toward camera (isometric elevation ray-shift)
    const cb = U.uCamBack?.value;
    let backX = cb ? cb.x : -_vFwd.x;
    let backY = cb ? cb.y : -_vFwd.y;
    let backZ = cb ? cb.z : -_vFwd.z;
    const bLen = Math.hypot(backX, backY, backZ) || 1;
    backX /= bLen; backY = Math.max(0.20, backY / bLen); backZ /= bLen;

    const safeDt = Math.max(0.008, Math.min(0.25, dt || 0.036));
    let panDist = 0;
    let panSpeed = 0;
    let rotVel = 0;
    let zoomRatio = 1;
    let projChanged = false;
    let teleported = false;

    if (_prevX !== null) {
      panDist = Math.hypot(camX - _prevX, camZ - _prevZ);
      panSpeed = panDist / safeDt;
      let dYaw = yaw - _prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      rotVel = dYaw / safeDt;
      zoomRatio = Math.max(zoom / Math.max(0.05, _prevZoom), _prevZoom / Math.max(0.05, zoom));
      projChanged = isPersp !== _prevProj;
      teleported = panDist > 120 || zoomRatio > 2.2;
    }
    _prevX = camX;
    _prevZ = camZ;
    _prevZoom = zoom;
    _prevYaw = yaw;
    _prevProj = isPersp;

    const springLzVel = CAM.vel?.lz || 0;
    const signedZoomVel = clamp(springLzVel * 0.58 + (zoomDirVel || 0) * 0.42, -1.5, 1.5);
    const diveVel = Math.max(0, signedZoomVel);
    const ascendVel = Math.max(0, -signedZoomVel);

    // Frustum soft margin tightens gently as you zoom into street-level micro view
    const frustumSoftEdge = lerp(0.46, 0.20, smoothstep(0.18, 0.72, zNorm));

    return {
      cam, isPersp, projChanged, teleported,
      camX, camZ, vh, vw, aspect, yaw, pitchRad,
      ...strata,
      cosY: Math.cos(yaw), sinY: Math.sin(yaw),
      rightX: rX, rightZ: rZ,
      fwdX: fX, fwdZ: fZ,
      backX, backY, backZ,
      camPosX: _camPos.x, camPosY: _camPos.y, camPosZ: _camPos.z,
      listenerPos: [camX, earY, camZ],
      listenerFwd: [fX, _vFwd.y, fZ],
      listenerRight: [rX, 0, rZ],
      listenerUp: [_vUp.x, _vUp.y, _vUp.z],
      panDist, panSpeed, rotVel,
      signedZoomVel, diveVel, ascendVel,
      frustumSoftEdge,
      celK: U.uCel.value,
      hasMatrix: !!cam,
    };
  }

  /**
   * Project any 3D world point (wx, wy, wz) into frustum visibility, elevation-compensated
   * world-space acoustic distance, and continuous 360-degree hybrid HRTF surround coordinates.
   */
  function projectEntity(wx, wy, wz, camFrame, entityRadiusM = 12, extraMarginMul = 1.0, out = _projOut) {
    let ndcX = 0, ndcY = 0, inFront = true;
    if (camFrame.hasMatrix) {
      _v4.set(wx, wy, wz, 1.0).applyMatrix4(_mVP);
      const w = _v4.w;
      if (camFrame.isPersp && w <= 0.05) {
        inFront = false;
        const dx0 = wx - camFrame.camX, dz0 = wz - camFrame.camZ;
        const r0 = dx0 * camFrame.rightX + dz0 * camFrame.rightZ;
        ndcX = r0 >= 0 ? 3.5 : -3.5;
        ndcY = -3.5;
      } else {
        const invW = Math.abs(w) > 1e-5 ? (1.0 / w) : 1.0;
        ndcX = _v4.x * invW;
        ndcY = _v4.y * invW;
      }
    } else {
      const dx = wx - camFrame.camX, dz = wz - camFrame.camZ;
      const rx0 = dx * camFrame.rightX + dz * camFrame.rightZ;
      const fz0 = dx * camFrame.fwdX + dz * camFrame.fwdZ;
      ndcX = rx0 / Math.max(camFrame.vw * 0.5, 10);
      ndcY = fz0 / Math.max(camFrame.vh * 0.5, 10);
    }

    // 1) Raw ground-plane offset from listener focal point (camX, 0, camZ)
    const dxG = wx - camFrame.camX;
    const dzG = wz - camFrame.camZ;
    const rx = dxG * camFrame.rightX + dzG * camFrame.rightZ;
    const fwd = dxG * camFrame.fwdX + dzG * camFrame.fwdZ;
    const rz = -fwd;
    const horizDist = Math.hypot(rx, rz);

    // 2) Exact Elevation-Compensated Camera-Ray offset on plane y = wy
    const yShift = wy / camFrame.backY;
    const rayRefX = camFrame.camX + camFrame.backX * yShift;
    const rayRefZ = camFrame.camZ + camFrame.backZ * yShift;
    const dxR = wx - rayRefX;
    const dzR = wz - rayRefZ;
    const rayRx = dxR * camFrame.rightX + dzR * camFrame.rightZ;
    const rayFwd = dxR * camFrame.fwdX + dzR * camFrame.fwdZ;
    const rayRz = -rayFwd;
    const rayDist = Math.hypot(rayRx, rayRz);

    // 3D virtual-ear acoustic distance combining camera-ray lateral offset & ear altitude delta
    const dyEar = wy - camFrame.earY;
    const dist3D = Math.hypot(rayDist, dyEar);

    // Viewport footprint padding so wide vehicles/trains/jets lead in smoothly before screen center
    const padX = clamp(entityRadiusM / Math.max(camFrame.vw * 0.5, 16), 0.02, 0.45);
    const padY = clamp(entityRadiusM / Math.max(camFrame.vh * 0.5, 16), 0.02, 0.45);
    const outX = Math.max(0, Math.abs(ndcX) - (1.0 + padX));
    const outY = Math.max(0, Math.abs(ndcY) - (1.0 + padY));
    const outsideNdc = inFront ? Math.hypot(outX, outY) : 3.5;

    const softEdge = Math.max(0.10, camFrame.frustumSoftEdge * extraMarginMul);
    const frustumVis = inFront ? (1.0 - smoothstep(0.0, softEdge, outsideNdc)) : 0.0;

    // Focal spotlight weighting (tightens naturally as you zoom into micro detail)
    const ndcRad = Math.hypot(ndcX * 0.82, ndcY);
    const spotStrength = lerp(0.30, 0.70, smoothstep(0.28, 0.84, camFrame.zNorm));
    const focusW = 1.0 - smoothstep(0.16, 1.25, ndcRad) * spotStrength;

    // Hybrid World-Space + Screen-Coherent 3D HRTF Coordinates on canonical 10 m sphere:
    // - True world-space horizontal vector in listener frame: (rayRx, rayRz) where -Z is ahead, +Z is behind
    // - Blended smoothly with screen-coherent projection when inside the viewport so visual left/right
    //   stays dead-accurate in both Ortho & Perspective while off-screen/behind-camera sources orbit smoothly in 360 deg.
    const refSpan = Math.max(24, camFrame.vh * 0.52);
    const worldX = rayRx / refSpan;
    const worldZ = rayRz / refSpan - 0.28; // gentle forward diorama presence bias when centered overhead
    const screenX = clamp(ndcX * 1.15, -1.85, 1.85);
    const screenZ = clamp(-0.42 - ndcY * 1.02, -1.65, 1.15);
    const screenBlend = inFront ? (0.48 * frustumVis) : 0.0;

    const sx = lerp(worldX, screenX, screenBlend);
    const sz = lerp(worldZ, screenZ, screenBlend);
    const elevScale = Math.max(48, camFrame.earY * 1.05);
    const sy = clamp(dyEar / elevScale, -0.62, 0.94);

    const mag = Math.hypot(sx, sy, sz) || 1;
    const R = 10.0;
    out.ndcX = ndcX;
    out.ndcY = ndcY;
    out.inFront = inFront;
    out.outsideNdc = outsideNdc;
    out.frustumVis = frustumVis;
    out.focusW = focusW;
    out.rx = rx;
    out.rz = rz;
    out.horizDist = horizDist;
    out.rayRx = rayRx;
    out.rayRz = rayRz;
    out.rayDist = rayDist;
    out.dist3D = dist3D;
    out.hrtfX = (sx / mag) * R;
    out.hrtfY = (sy / mag) * R;
    out.hrtfZ = (sz / mag) * R;
    return out;
  }

  /**
   * Continuous closest-point projection along a full train consist [tailS .. headS].
   * Eliminates blind spots at micro-zoom and estimates local track curvature for flange squeal.
   */
  function projectConsistClosest(T, camFrame, pitch = 20.5) {
    const pl = T.c.pl;
    const dir = T.dir;
    const nCars = T.nCars || 8;
    const tLen = nCars * pitch;
    const defaultY = T.c.isElev ? 9.5 : 1.8;

    const sHead = clamp(T.h, 0, pl.L);
    const sTail = clamp(T.h - dir * tLen, 0, pl.L);
    const sMin = Math.min(sHead, sTail);
    const sMax = Math.max(sHead, sTail);
    const span = Math.max(1, sMax - sMin);

    const nSamples = clamp(Math.ceil(span / 16) + 1, 5, 13);
    let bestS = sHead;
    let bestRayDist = 1e9;
    let bestVisScore = -1;

    for (let k = 0; k < nSamples; k++) {
      const s = sMin + (span * k) / (nSamples - 1);
      pl.atInto(s, _trTmpA);
      const ty = T.c.yAt ? (T.c.yAt(s) + 1.8) : defaultY;
      const pr = projectEntity(_trTmpA[0], ty, _trTmpA[1], camFrame, 18, 1.15);
      const sc = pr.frustumVis * pr.focusW / (1 + pr.rayDist * 0.008);
      if (sc > bestVisScore || (bestVisScore <= 0 && pr.rayDist < bestRayDist)) {
        bestVisScore = sc;
        bestRayDist = pr.rayDist;
        bestS = s;
      }
    }

    // Sub-4 m refinement around bestS
    const stepRef = Math.min(10, span / Math.max(2, nSamples - 1));
    for (let r = -1; r <= 1; r += 2) {
      const s = clamp(bestS + r * stepRef * 0.5, sMin, sMax);
      pl.atInto(s, _trTmpA);
      const ty = T.c.yAt ? (T.c.yAt(s) + 1.8) : defaultY;
      const pr = projectEntity(_trTmpA[0], ty, _trTmpA[1], camFrame, 18, 1.15);
      const sc = pr.frustumVis * pr.focusW / (1 + pr.rayDist * 0.008);
      if (sc > bestVisScore) {
        bestVisScore = sc;
        bestS = s;
      }
    }

    pl.atInto(bestS, _trTmpA);
    const wy = T.c.yAt ? (T.c.yAt(bestS) + 1.8) : defaultY;
    const pr = projectEntity(_trTmpA[0], wy, _trTmpA[1], camFrame, 20, 1.15, {});
    const dirX = _trTmpA[2] * dir;
    const dirZ = _trTmpA[3] * dir;

    // Track curvature over +/- 14 m window for realistic flange squeal
    const sA = clamp(bestS - 14, 0, pl.L);
    const sB = clamp(bestS + 14, 0, pl.L);
    pl.atInto(sA, _trTmpA);
    pl.atInto(sB, _trTmpB);
    const cross = Math.abs(_trTmpA[2] * _trTmpB[3] - _trTmpA[3] * _trTmpB[2]);
    const curvature = clamp((cross / Math.max(8, sB - sA)) * 28, 0, 1);

    pl.atInto(bestS, _trTmpA);
    return {
      pr,
      wx: _trTmpA[0],
      wy,
      wz: _trTmpA[1],
      dirX,
      dirZ,
      bestS,
      curvature,
      score: bestVisScore,
    };
  }

  /** Delegates to cached Fresnel spatial acoustic occlusion solver when available; clean fallback otherwise. */
  function sampleBuildingOcclusion(wx, wy, wz, camFrame, profile = 'standard') {
    if (_occlusion) {
      return _occlusion.sampleOcclusion(wx, wy, wz, camFrame, profile);
    }
    const WF = ctx.WF;
    if (!WF || !WF.H || !WF.gw || !WF.gh || wy > 95) return 0;
    const { SX0, SZ0, SW, SD } = ctx;
    const gw = WF.gw, gh = WF.gh, H = WF.H;
    let occ = 0;
    const srcH = Math.max(wy, 2.0);
    for (let k = 1; k <= 3; k++) {
      const f = k * 0.25;
      const px = wx + (camFrame.camX - wx) * f;
      const pz = wz + (camFrame.camZ - wz) * f;
      const ix = clamp(Math.floor(((px - SX0) / SW) * gw), 0, gw - 1);
      const iz = clamp(Math.floor(((pz - SZ0) / SD) * gh), 0, gh - 1);
      const bh = H[iz * gw + ix];
      if (bh > srcH + 8) {
        const excess = clamp((bh - (srcH + 8)) / 42, 0, 1);
        if (excess > occ) occ = excess;
      }
    }
    return occ * smoothstep(0.28, 0.70, camFrame.zNorm);
  }

  /** Sample surrounding building canyon height for reverb and Venturi wind. */
  function sampleCanyonHeight(x, z) {
    const WF = ctx.WF;
    if (!WF || !WF.H || !WF.gw || !WF.gh) return 12;
    const { SX0, SZ0, SW, SD } = ctx;
    const ix0 = Math.floor(((x - SX0) / SW) * WF.gw);
    const iz0 = Math.floor(((z - SZ0) / SD) * WF.gh);
    let sum = 0, maxH = 0, cnt = 0;
    for (let dz = -4; dz <= 4; dz += 2) {
      const iz = iz0 + dz; if (iz < 0 || iz >= WF.gh) continue;
      for (let dx = -4; dx <= 4; dx += 2) {
        const ix = ix0 + dx; if (ix < 0 || ix >= WF.gw) continue;
        const h = WF.H[iz * WF.gw + ix];
        sum += h; if (h > maxH) maxH = h; cnt++;
      }
    }
    if (!cnt) return 12;
    return (sum / cnt) * 0.6 + maxH * 0.28;
  }

  /** Direct-to-Reverb send scaled by normalized distance, occlusion, canyon geometry, and space profile. */
  function computeReverbSend(normDist, occlusion, canyonH, isNight, spaceBoost = 0) {
    const canyonK = clamp((canyonH - 12) / 55, 0, 1);
    const base = lerp(0.08, 0.56, clamp(normDist * 0.72 + occlusion * 0.45, 0, 1));
    return clamp(base * (0.72 + canyonK * 0.55) + spaceBoost * 0.22 + (isNight ? 0.10 : 0), 0.06, 0.84);
  }

  return {
    setOcclusionSolver,
    captureCamFrame,
    projectEntity,
    projectConsistClosest,
    sampleBuildingOcclusion,
    sampleCanyonHeight,
    computeReverbSend,
  };
}
