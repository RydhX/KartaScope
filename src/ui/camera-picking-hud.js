import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { animate, press } from 'motion';
import { CITY_CONFIG } from '../config/city-config.js';
import { QUALITY_ORDER } from '../core/capabilities.js';
import { initInfoModal } from './info-modal.js';
import { initQualityGuard } from './quality-guard.js';

export function initCameraPickingHud(ctx) {
  const {
    $, AREA_LBL, CFG, CITY_SCHED, ENV, FT, GREEN, MODS, PEDS, PICK, RAILPL, REDUCED, REV_Z, ROADCLS, ROADS, SD, SW, SX0, SX1, SZ0, SZ1, TREES, U, WATERP, animeWorld, aoCam, areaR, canvas, ensureWorldB, getWibHour, gtao, gtaoMatO, gtaoMatP, orient, ortho, pathOf, persp, pts2, renderPass, scene, setWxMode, toLL, toXZ
  } = ctx;
const st0 = toXZ(...CFG.start);
let initX = st0[0], initZ = st0[1], initZoom = CFG.zoom.start, initYaw = Math.PI / 4, initProj = 0;
{
  const sp = new URLSearchParams(location.search);
  const camQ = sp.get('cam'), llQ = sp.get('ll');
  if (camQ) {
    const parts = camQ.split(',').map(Number);
    if (Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      initX = Math.max(SX0, Math.min(SX1, parts[0]));
      initZ = Math.max(SZ0, Math.min(SZ1, parts[1]));
      if (Number.isFinite(parts[2]) && parts[2] > 0) initZoom = Math.max(CFG.zoom.min, Math.min(CFG.zoom.max, parts[2]));
      if (Number.isFinite(parts[3])) initYaw = parts[3];
      if (parts[4] === 1) initProj = 1;
    }
  } else if (llQ) {
    const parts = llQ.split(',').map(Number);
    if (Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const xz = toXZ(parts[0], parts[1]);
      initX = Math.max(SX0, Math.min(SX1, xz[0]));
      initZ = Math.max(SZ0, Math.min(SZ1, xz[1]));
      if (Number.isFinite(parts[2]) && parts[2] > 0) initZoom = Math.max(CFG.zoom.min, Math.min(CFG.zoom.max, parts[2]));
      if (Number.isFinite(parts[3])) initYaw = parts[3];
      if (parts[4] === 1) initProj = 1;
    }
  }
}
const CAM = { cur: { x: initX, z: initZ, zoom: initZoom, yaw: initYaw, proj: initProj }, goal: { x: initX, z: initZ, zoom: initZoom, yaw: initYaw, proj: initProj }, vel: { x: 0, z: 0, lz: 0, yaw: 0, proj: 0 }, projLin: initProj };
const SLAB_DIAG = Math.hypot(SW, SD);
const D = Math.max(6000, Math.ceil(SLAB_DIAG * 0.85)), PITCH = CFG.pitch, viewH = z => CFG.frustumH / z;
const _tgtV = new THREE.Vector3(), _offV = new THREE.Vector3();
const offDir = yaw => _offV.set(Math.cos(PITCH) * Math.sin(yaw), Math.sin(PITCH), Math.cos(PITCH) * Math.cos(yaw));
ctx.state.AO_ON = true;
/* uji geometri QA: Clay Render (G / ?gray) & GPU CAD Wireframe (W / ?wire). Pakai scene.overrideMaterial (100% aman untuk CPU-dropped GPU geometry & otomatis mencakup cell PlaceStreamer baru!). */
const GRAY = { on: false, m: new THREE.MeshStandardMaterial({ color: 0xbcbab4, roughness: 0.86, metalness: 0 }) };
const WIRE = { on: false };
let _qaSkySaved = null;
let _clayWireMat = null;
let _qaToastEl = null, _qaToastTmr = 0;
function _syncQaHud(flashNormal = false) {
  if (typeof document === 'undefined' || !document.body) return;
  if (!_qaToastEl) {
    const el = document.createElement('div');
    el.id = 'qaModeToast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:6;pointer-events:none;display:none;padding:5px 11px;border-radius:7px;background:rgba(255,255,255,.95);border:1px solid rgba(15,23,42,.10);color:#0F172A;font:500 11px/1.2 var(--mono,monospace);letter-spacing:.05em;text-transform:uppercase;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 8px 28px rgba(15,23,42,.08);';
    document.body.appendChild(el);
    _qaToastEl = el;
  }
  if (_qaToastTmr) { clearTimeout(_qaToastTmr); _qaToastTmr = 0; }
  if (GRAY.on || WIRE.on) {
    const label = GRAY.on && WIRE.on ? 'QA · CLAY + WIREFRAME (G / W)' : GRAY.on ? 'QA · CLAY (G)' : 'QA · WIREFRAME (W)';
    _qaToastEl.textContent = label;
    _qaToastEl.style.borderColor = 'rgba(2,132,199,.45)';
    _qaToastEl.style.color = '#0284C7';
    _qaToastEl.style.display = 'block';
  } else if (flashNormal) {
    _qaToastEl.textContent = 'QA · NORMAL';
    _qaToastEl.style.borderColor = 'rgba(15,23,42,.10)';
    _qaToastEl.style.color = '#0F172A';
    _qaToastEl.style.display = 'block';
    _qaToastTmr = setTimeout(() => { if (_qaToastEl && !GRAY.on && !WIRE.on) _qaToastEl.style.display = 'none'; _qaToastTmr = 0; }, 1100);
  } else {
    _qaToastEl.style.display = 'none';
  }
}
function _buildCadWireMat(clayStyle = false) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vWPos;
      varying vec3 vVPos;
      void main() {
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        wp = modelMatrix * wp;
        vWPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vVPos = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: clayStyle ? `
      varying vec3 vWPos;
      varying vec3 vVPos;
      void main() {
        vec3 nFace = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        float nCrease = length(fwidth(nFace));
        float zJump = fwidth(length(vVPos)) / max(1.0, length(vVPos) * 0.008);
        float edge = clamp(smoothstep(0.05, 0.22, nCrease) * 1.15 + smoothstep(0.30, 0.90, zJump) * 0.85, 0.0, 1.0);
        float lit = 0.44 + 0.48 * max(dot(nFace, normalize(vec3(0.55, 0.78, 0.30))), 0.0);
        vec3 clay = vec3(0.74, 0.73, 0.70) * lit;
        vec3 ink = vec3(0.04, 0.06, 0.09);
        gl_FragColor = vec4(mix(clay, ink, edge), 1.0);
      }
    ` : `
      varying vec3 vWPos;
      varying vec3 vVPos;
      void main() {
        vec3 nFace = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
        float nCrease = length(fwidth(nFace));
        float zJump = fwidth(length(vVPos)) / max(1.0, length(vVPos) * 0.008);
        vec3 gCoord = abs(fract(vWPos * 0.25 - 0.5) - 0.5) / max(fwidth(vWPos * 0.25), vec3(0.0005));
        float gridL = 1.0 - min(min(gCoord.x, gCoord.z), gCoord.y);
        float microGrid = smoothstep(0.0, 0.45, gridL) * 0.22;
        float edge = clamp(smoothstep(0.05, 0.24, nCrease) * 1.15 + smoothstep(0.32, 0.95, zJump) * 0.85 + microGrid, 0.0, 1.0);
        float lit = 0.52 + 0.34 * max(dot(nFace, normalize(vec3(0.55, 0.78, 0.30))), 0.0);
        vec3 paper = vec3(0.64, 0.68, 0.72) * lit;
        vec3 ink = vec3(0.02, 0.05, 0.11);
        gl_FragColor = vec4(mix(paper, ink, edge), 1.0);
      }
    `,
  });
}
function _applyQaOverride() {
  const active = GRAY.on || WIRE.on;
  if (active && !_qaSkySaved) {
    const hideList = new Set([ctx.skyDome, ctx.cloudMesh, ctx.cloudVeilMesh].filter(Boolean));
    // Also hide additive / non-depthWrite helper cones (streetlight glow cones, beacons, particles)
    // so Clay & GPU CAD Wireframe stay 100% pure architectural form with zero giant solid cones!
    scene.traverse(o => {
      if (!o.isMesh || !o.visible || !o.material) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m) return;
      if (m.blending === THREE.AdditiveBlending || (m.transparent && m.depthWrite === false && !m.alphaTest)) {
        hideList.add(o);
      }
    });
    _qaSkySaved = [...hideList].map(o => [o, o.visible]);
    for (const [o] of _qaSkySaved) o.visible = false;
  } else if (!active && _qaSkySaved) {
    for (const [o, vis] of _qaSkySaved) o.visible = vis;
    _qaSkySaved = null;
  }
  if (GRAY.on && WIRE.on) {
    if (!_clayWireMat) _clayWireMat = _buildCadWireMat(true);
    scene.overrideMaterial = _clayWireMat;
  } else if (WIRE.on) {
    if (!_wireMat) _wireMat = _buildCadWireMat(false);
    scene.overrideMaterial = _wireMat;
  } else if (GRAY.on) {
    scene.overrideMaterial = GRAY.m;
  } else {
    scene.overrideMaterial = null;
  }
}
function toggleGray(v = !GRAY.on) {
  GRAY.on = !!v;
  _applyQaOverride();
  _syncQaHud(true);
  return GRAY.on;
}
function toggleWireframe(v = !WIRE.on) {
  WIRE.on = !!v;
  _applyQaOverride();
  _syncQaHud(true);
  return WIRE.on;
}
window.__toggleWireframe = toggleWireframe;
window.__toggleClay = toggleGray;
function applyCamera() {
  const c = CAM.cur, vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight), asp = vpW / vpH, H = CFG.frustumH, tgt = _tgtV.set(c.x, 0, c.z), off = offDir(c.yaw);
  /* DYNAMIC SLAB-BOUNDED ORTHO DEPTH TIGHTENING + REVERSE-Z:
     Proyeksikan 8 sudut slab (+ envelope Orrery & bayangan kolong saat overview zoom < 1.0) -> ~2.5x presisi Z ekstra tanpa memotong Matahari/Bulan! */
  const camX = tgt.x + off.x * D, camY = tgt.y + off.y * D, camZ = tgt.z + off.z * D;
  const padXY = c.zoom < 1.0 ? SW * 0.26 : 0;
  const minY = c.zoom < 1.0 ? -120 : -90, maxY = c.zoom < 1.0 ? 820 : 520;
  let slabMinD = 1e9, slabMaxD = -1e9;
  for (let ix = 0; ix < 2; ix++) {
    const px = ix ? (SX1 + padXY) : (SX0 - padXY);
    for (let iz = 0; iz < 2; iz++) {
      const pz = iz ? (SZ1 + padXY) : (SZ0 - padXY);
      for (let iy = 0; iy < 2; iy++) {
        const py = iy ? maxY : minY;
        const dAlong = (camX - px) * off.x + (camY - py) * off.y + (camZ - pz) * off.z;
        if (dAlong < slabMinD) slabMinD = dAlong;
        if (dAlong > slabMaxD) slabMaxD = dAlong;
      }
    }
  }
  const oHalfMax = Math.max(3400, Math.ceil(SLAB_DIAG * 0.56));
  const oHalf = THREE.MathUtils.clamp(viewH(c.zoom) * 1.18 + 460, 820, oHalfMax);
  ortho.near = Math.max(150, Math.max(D - oHalf, slabMinD - 180));
  ortho.far = Math.min(D + oHalf, slabMaxD + 260);
  if (ortho.far < ortho.near + 900) { ortho.near = Math.max(150, D - 1100); ortho.far = D + 1100; }
  ortho.left = -H * asp / 2; ortho.right = H * asp / 2; ortho.top = H / 2; ortho.bottom = -H / 2; ortho.zoom = c.zoom;
  ortho.position.set(camX, camY, camZ); ortho.lookAt(tgt);
  ortho._reversedDepth = REV_Z;
  ortho.updateProjectionMatrix();
  aoCam.copy(ortho); aoCam._reversedDepth = REV_Z; aoCam.layers.set(0);
  if (c.proj > 1e-4) {
    /* interpolasi tan(fov/2) linear dari 0,5° (hampir identik ortografik, distorsi < 0,4%) ke 36°: transisi dolly-zoom mulus tanpa lompatan skala */
    const tanH = THREE.MathUtils.lerp(0.00436335, 0.3249197, c.proj);
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanH));
    const dist = (viewH(c.zoom) / 2) / tanH;
    persp.fov = fov; persp.aspect = asp;
    /* Tightened Perspective frustum paired with WebGL2 DEPTH_COMPONENT32F Reverse-Z (no hard far cap so dolly-zoom never inverts near > far!) */
    const pFarPad = Math.max(4600, Math.ceil(SLAB_DIAG * 0.65));
    persp.near = Math.max(4.5, Math.max(dist * 0.16, dist - 3200));
    persp.far = Math.max(persp.near + 2400, dist + pFarPad);
    persp.position.copy(tgt).addScaledVector(off, dist); persp.lookAt(tgt);
    persp._reversedDepth = REV_Z;
    persp.updateProjectionMatrix();
    ctx.state.cam = persp;
  } else ctx.state.cam = ortho;
  renderPass.camera = ctx.state.cam;
  if (gtao) {
    gtao.camera = ctx.state.cam;
    gtao.gtaoMaterial = ctx.state.cam.isPerspectiveCamera ? gtaoMatP : gtaoMatO;
    /* [ZOOM-ADAPTIVE GTAO] Radius proporsional 2.6m..12.5m -> mengikat dasar gedung & koridor jalan dengan kedalaman 3D di semua skala! */
    const aoR = THREE.MathUtils.clamp(viewH(c.zoom) * 0.028, 2.6, 12.5);
    if (gtaoMatO?.uniforms?.radius) {
      gtaoMatO.uniforms.radius.value = aoR; gtaoMatP.uniforms.radius.value = aoR;
      if (gtaoMatO.uniforms.thickness) { gtaoMatO.uniforms.thickness.value = aoR * 0.92; gtaoMatP.uniforms.thickness.value = aoR * 0.92; }
    }
    /* blendIntensity & enabled dikendalikan satu sumber di stepFX() -> nol konflik dua angka antar-frame! */
  }
  U.uCamBack.value.copy(off);
}
const clampT = () => { const g = CAM.goal; g.x = Math.max(SX0, Math.min(SX1, g.x)); g.z = Math.max(SZ0, Math.min(SZ1, g.z)); g.zoom = Math.max(CFG.zoom.min, Math.min(CFG.zoom.max, g.zoom)); };
function panBy(dx, dy) { const g = CAM.goal, vpH = Math.max(1, innerHeight), wpp = viewH(CAM.cur.zoom) / vpH, y = CAM.cur.yaw, sp = Math.sin(PITCH); g.x += -Math.cos(y) * dx * wpp - Math.sin(y) * dy * wpp / sp; g.z += Math.sin(y) * dx * wpp - Math.cos(y) * dy * wpp / sp; clampT(); }
function zoomAt(k, sx, sy) { const g = CAM.goal, vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight), wpp = viewH(g.zoom) / vpH, y = g.yaw, sp = Math.sin(PITCH), cx = sx - vpW / 2, cy = sy - vpH / 2;
  /* Clamp titik jangkar kursor ke dalam batas slab dunia [SX0..SX1, SZ0..SZ1]: saat zoom in/out dengan kursor di luar slab,
     kamera tidak lagi membanting liar ke pojok dunia atau melayang menjauh dari diorama! */
  const rawX = g.x + Math.cos(y) * cx * wpp + Math.sin(y) * cy * wpp / sp;
  const rawZ = g.z - Math.sin(y) * cx * wpp + Math.cos(y) * cy * wpp / sp;
  const ox = Math.max(SX0, Math.min(SX1, rawX)) - g.x;
  const oz = Math.max(SZ0, Math.min(SZ1, rawZ)) - g.z;
  const nz = Math.max(CFG.zoom.min, Math.min(CFG.zoom.max, g.zoom * k)), kk = nz / g.zoom;
  g.x += ox * (1 - 1 / kk); g.z += oz * (1 - 1 / kk);
  if (nz < g.zoom && nz < 0.65) { const pull = (1 - nz / 0.65) * 0.18; g.x *= (1 - pull); g.z *= (1 - pull); }
  if (Math.abs(kk - 1) > 1e-4) ctx.audio?.notifyZoom?.(Math.log2(kk) * 2.8);
  g.zoom = nz; clampT(); }
const MOUSE = { x: -1, y: -1, dirty: false, in: false, gx: 0, gz: 0, push: 0 };
const ptrs = new Map(); ctx.state.dragMoved = 0; let pinch0 = 0, pinchAng0 = 0, lastPinchMid = null;
const clearFocusLock = () => { focus.lockF = -1; focus.lockWorld = null; focus.lockY = null; focus.lockTimer = 0; };
canvas.addEventListener('pointerdown', e => {
  MOUSE.x = e.clientX; MOUSE.y = e.clientY; MOUSE.in = true; MOUSE.dirty = true; MOUSE.type = e.pointerType;
  canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); ctx.state.dragMoved = 0;
  if (ptrs.size === 1) ctx.onCloudPointerDown?.(e.clientX, e.clientY);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); pinchAng0 = Math.atan2(b[1] - a[1], b[0] - a[0]); lastPinchMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
});
canvas.addEventListener('pointermove', e => {
  MOUSE.x = e.clientX; MOUSE.y = e.clientY; MOUSE.dirty = true; MOUSE.in = true; MOUSE.type = e.pointerType;
  /* Jika user sengaja menggeser kursor cukup jauh setelah klik fokus tilt-shift, lepas kunci klik supaya live hover kembali mengalir mulus */
  if (ptrs.size === 0 && (focus.lockF >= 0 || focus.lockWorld || focus.lockY !== null) && ctx.state.pinnedF < 0) {
    if (Math.hypot(e.clientX - focus.lockMouseX, e.clientY - focus.lockMouseY) > 26) clearFocusLock();
  }
  if (!ptrs.has(e.pointerId)) return; const p = ptrs.get(e.pointerId), dx = e.clientX - p[0], dy = e.clientY - p[1]; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 1) { ctx.state.dragMoved += Math.abs(dx) + Math.abs(dy); if (ctx.state.dragMoved > 4) { if (ctx.state.pinnedF < 0) clearFocusLock(); canvas.classList.add('drag'); panBy(dx, dy); } }
  else if (ptrs.size === 2) { if (ctx.state.pinnedF < 0) clearFocusLock(); const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pinch0) zoomAt(d / pinch0, mid[0], mid[1]);
    if (lastPinchMid) {
      panBy(mid[0] - lastPinchMid[0], mid[1] - lastPinchMid[1]);
      let dAng = ang - pinchAng0;
      if (dAng > Math.PI) dAng -= Math.PI * 2;
      if (dAng < -Math.PI) dAng += Math.PI * 2;
      if (Math.abs(dAng) > 0.002 && Math.abs(dAng) < 0.6) CAM.goal.yaw -= dAng;
    }
    pinch0 = d; pinchAng0 = ang; lastPinchMid = mid; ctx.state.dragMoved = 99; } });
const endPtr = e => { ptrs.delete(e.pointerId); canvas.classList.remove('drag'); if (ptrs.size < 2) { pinch0 = 0; pinchAng0 = 0; lastPinchMid = null; } if (e.type === 'pointerup' && ctx.state.dragMoved <= 4 && ptrs.size === 0) onClick(e.clientX, e.clientY); };
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('pointerleave', () => { MOUSE.in = false; MOUSE.dirty = true; });
canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX, e.clientY); }, { passive: false });
const rotate = d => { CAM.goal.yaw += d * Math.PI / 2; };
const _isTxtIn = t => !!(t && ((t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type)) || t.tagName === 'TEXTAREA' || t.isContentEditable));
addEventListener('keydown', e => { if (_isTxtIn(e.target)) return; const k = e.key.toLowerCase(), onRange = e.target && e.target.tagName === 'INPUT' && e.target.type === 'range';
  if (k === 'q') rotate(-1); else if (k === 'e') rotate(1); else if (k === '+' || k === '=') zoomAt(1.3, Math.max(1, innerWidth) / 2, Math.max(1, innerHeight) / 2); else if (k === '-') zoomAt(1 / 1.3, Math.max(1, innerWidth) / 2, Math.max(1, innerHeight) / 2);
  else if (!onRange && k === 'arrowleft') panBy(60, 0); else if (!onRange && k === 'arrowright') panBy(-60, 0); else if (!onRange && k === 'arrowup') panBy(0, 60); else if (!onRange && k === 'arrowdown') panBy(0, -60);
  else if (k === 'p') setProj(CAM.goal.proj ? 0 : 1); else if (!e.ctrlKey && !e.metaKey && !e.altKey && k === 'w') { if (e.shiftKey) toggleWind(); else toggleWireframe(); } else if (k === 'a') ctx.state.AO_ON = !ctx.state.AO_ON; else if (!e.ctrlKey && !e.metaKey && !e.altKey && k === 'g') toggleGray(); else if (k === 'escape') unpin(); });

/* ================================================================
   HOVER (semua fitur OSM), FOKUS TILT-SHIFT, TOOLTIP KACA, LABEL
   ================================================================ */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _projV = new THREE.Vector3(), _hudG = new THREE.Vector3();
ctx.state.hoverF = -1; ctx.state.rawHoverF = -1; ctx.state.pinnedF = -1;
const focus = { cur: 0.5, goal: 0.5, cx: 0.5, gx: 0.5, lockF: -1, lockWorld: null, lockY: null, lockMouseX: 0, lockMouseY: 0, lockTimer: 0, clickPulse: 0 };
function groundAt(sx, sy, out = new THREE.Vector3()) {
  const vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  ndc.set(sx / vpW * 2 - 1, -(sy / vpH) * 2 + 1);
  ray.setFromCamera(ndc, ctx.state.cam);
  if (ctx.terrain && ctx.terrain.mode === 'dem') {
    const o = ray.ray.origin, d = ray.ray.direction;
    return ctx.terrain.raycastHeight(o.x, o.y, o.z, d.x, d.y, d.z, out);
  }
  return ray.ray.intersectPlane(groundPlane, out) ? out : null;
}
/* Indeks spasial AABB ringan atas PICK (di-cache saat pick pertama & otomatis dibangun ulang jika PICK berubah):
   raycast HANYA 2–8 mesh yang kotak batas 3D-nya berpotongan sinar, bukan 1.436 mesh (2,14 jt segitiga)! */
let _pickIndex = null, _pickLen = -1;
const _pickBoxHit = new THREE.Vector3(), _pickCands = [], _pickHits = [];
const _cmpPickCand = (a, b) => a.d - b.d;
const _cmpPickHit = (a, b) => a.distance - b.distance;
function rebuildPickIndex() {
  _pickLen = PICK.length;
  const list = [];
  for (let i = 0; i < PICK.length; i++) {
    const m = PICK[i];
    if (!m || !m.geometry || !m.geometry.attributes?.aMeta) continue;
    const g = m.geometry;
    if (!g.boundingBox) {
      if (!g.attributes.position?.array) continue;
      g.computeBoundingBox();
    }
    if (!g.boundingBox || g.boundingBox.isEmpty()) continue;
    m.updateMatrixWorld();
    const box = g.boundingBox.clone().applyMatrix4(m.matrixWorld);
    if (!Number.isFinite(box.min.x) || !Number.isFinite(box.max.x) || !Number.isFinite(box.min.z) || !Number.isFinite(box.max.z)) continue;
    list.push({ m, box, d: 0 });
  }
  _pickIndex = list;
}
function pickAll(sx, sy) {
  const vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  ndc.set(sx / vpW * 2 - 1, -(sy / vpH) * 2 + 1);
  ray.setFromCamera(ndc, ctx.state.cam);
  if (!_pickIndex || _pickLen !== PICK.length) rebuildPickIndex();
  _pickCands.length = 0;
  _pickHits.length = 0;
  const r = ray.ray, ro = r.origin;
  for (let i = 0; i < _pickIndex.length; i++) {
    const entry = _pickIndex[i];
    if (r.intersectBox(entry.box, _pickBoxHit)) {
      entry.d = ro.distanceToSquared(_pickBoxHit);
      _pickCands.push(entry);
    }
  }
  if (!_pickCands.length) return [];
  if (_pickCands.length > 1) _pickCands.sort(_cmpPickCand);
  for (let i = 0; i < _pickCands.length; i++) {
    const m = _pickCands[i].m;
    const g = m.geometry;
    const attrs = g?.attributes;
    if (!attrs?.position?.array || !attrs?.aMeta?.array || (g.index && !g.index.array)) continue;
    /* Guard Three.js r180 checkGeometryIntersection against CPU-dropped normal/uv/uv1 arrays (null[idx] crash!) */
    const dropN = attrs.normal && !attrs.normal.array ? attrs.normal : null;
    const dropU = attrs.uv && !attrs.uv.array ? attrs.uv : null;
    const dropU1 = attrs.uv1 && !attrs.uv1.array ? attrs.uv1 : null;
    if (dropN) attrs.normal = undefined;
    if (dropU) attrs.uv = undefined;
    if (dropU1) attrs.uv1 = undefined;
    try {
      ray.intersectObject(m, false, _pickHits);
    } finally {
      if (dropN) attrs.normal = dropN;
      if (dropU) attrs.uv = dropU;
      if (dropU1) attrs.uv1 = dropU1;
    }
  }
  if (_pickHits.length > 1) _pickHits.sort(_cmpPickHit);
  const out = [];
  for (let i = 0; i < _pickHits.length; i++) {
    const hit = _pickHits[i], a = hit.object.geometry.attributes.aMeta;
    if (!a || !a.array || !hit.face) continue;
    const id = Math.round(a.getX(hit.face.a));
    if (id >= 0 && !out.some(o => o.id === id)) out.push({ id, d: hit.distance });
    if (out.length > 5) break;
  }
  _pickCands.length = 0;
  _pickHits.length = 0;
  return out;
}
const pickAt = (sx, sy) => (pickAll(sx, sy)[0] || { id: -1 }).id;
// hover stabil: permukaan yang bertumpuk (taman di atas rumput, ribbon di simpang) tidak boleh saling rebut tiap piksel
const PRI = { b: 3, m: 3, hi: 2, l: 2, w: 1, r: 1, a: 0 };
const safeGet = (k, fb = null) => { try { return localStorage.getItem(k); } catch (_) { return fb; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
let HOVER_ON = safeGet('dio.hover') === '1'; /* default nonaktif */
let candF = -2; ctx.state.candN = 0;
const isPickActive = () => HOVER_ON || Boolean(ctx.analysisManager?.activeLensId);
function resolveHover() {
  /* Hentikan raycasting CPU 30 Hz sepenuhnya saat Mode Pilih gedung & Lensa Analisis sama-sama nonaktif! */
  if (!isPickActive()) {
    if (ctx.state.rawHoverF >= 0) ctx.state.rawHoverF = -1;
    ctx.state.candN = 0;
    return false;
  }
  const hs = MOUSE.in ? pickAll(MOUSE.x, MOUSE.y) : []; let want = -1;
  if (hs.length) { const d0 = hs[0].d, near = hs.filter(h => h.d < d0 + 3);
    if (ctx.state.rawHoverF >= 0 && near.some(h => h.id === ctx.state.rawHoverF)) want = ctx.state.rawHoverF;
    else want = near.reduce((b, h) => (PRI[FT[h.id].kind] ?? 0) > (PRI[FT[b.id].kind] ?? 0) ? h : b, near[0]).id; }
  if (want === ctx.state.rawHoverF) { ctx.state.candN = 0; return false; }
  if (want === candF) ctx.state.candN++; else { candF = want; ctx.state.candN = 1; }
  if (ctx.state.candN >= (want < 0 ? 3 : 2)) { ctx.state.rawHoverF = want; setHover(want); ctx.state.candN = 0; return false; }
  return true; }
const project = (x, y, z) => { const vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight); const v = _projV.set(x, y, z).project(ctx.state.cam); return [(v.x + 1) / 2 * vpW, (1 - v.y) / 2 * vpH, v.z]; };
const IC = d => `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TICON = { /* ikon per tipologi (dulu satu ikon gedung untuk semua) */
  masjid: IC('<path d="M3 16h12M4.5 16v-5a4.5 4.5 0 0 1 9 0v5M9 3.2v1.6M8 4h2M15.5 7v9M15.5 7l-.6-1.4h1.2z"/>'), gereja: IC('<path d="M9 1.8v3.4M7.6 3.2h2.8M5 16V8.5L9 5.5l4 3V16M3 16h12M8 16v-3a1 1 0 0 1 2 0v3"/>'),
  hotel: IC('<path d="M3 16V4h12v12M2 16h14M6 7h1M11 7h1M6 10h1M11 10h1M7.5 16v-3h3v3"/>'), mall: IC('<path d="M2.5 7h13l-1 9h-11zM6 7a3 3 0 0 1 6 0"/>'),
  kantor: IC('<path d="M5 16V2h8v14M3 16h12M7.2 5h3.6M7.2 8h3.6M7.2 11h3.6"/>'), ruko: IC('<path d="M2 16V6h14v10M1.5 16h15M2 6l1.4-3h11.2L16 6M5 16v-4h3v4M10.5 9.5h3v2.5h-3z"/>'),
  rumah: IC('<path d="M2.5 8.5 9 3l6.5 5.5M4.5 7v9h9V7M7.5 16v-4h3v4"/>'), kampung: IC('<path d="M1.5 9 5.5 5.5 9.5 9M2.5 8.3V16h6V8.3M8.5 10l4-3.5 4 3.5M9.5 9.2V16h6V9.2"/>'),
  stasiun: IC('<path d="M5 2.5h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM3 8h12M6 13.5 4 16M12 13.5l2 2.5M6 10.8h.01M12 10.8h.01"/>'),
  sipil: IC('<path d="M2 6.5 9 2.5l7 4M3 6.5h12M4 8.5v5.5M7 8.5v5.5M11 8.5v5.5M14 8.5v5.5M2.5 16h13M3 14h12"/>'), sekolah: IC('<path d="M1.5 7 9 3.5 16.5 7 9 10.5zM4.5 8.5v4c1.2 1.4 2.7 2 4.5 2s3.3-.6 4.5-2v-4"/>'),
  rs: IC('<path d="M3 16V4h12v12M2 16h14M9 6.5v4M7 8.5h4"/>') };
const typIcon = (r) => { const n = r.n || '', t = r.t || ''; if (/mosque|masjid/i.test(t + ' ' + n) || r.dome) return TICON.masjid; if (/church|cathedral|gereja|katedral/i.test(t + ' ' + n)) return TICON.gereja;
  if (/train_station|stasiun/i.test(t + ' ' + n)) return TICON.stasiun; if (/hospital|clinic|rumah sakit/i.test(t + ' ' + n)) return TICON.rs; if (/school|university|college|sekolah|universitas/i.test(t + ' ' + n)) return TICON.sekolah;
  if (r.lm || /museum|istana|government|kementerian|gedung kesenian|kantor pos/i.test(t + ' ' + n)) return TICON.sipil; if (/hotel/i.test(t + ' ' + n) || r.typ === 'hotel') return TICON.hotel;
  if (/mall|plaza|grand indonesia|sarinah|pasar|retail/i.test(t + ' ' + n) || r.typ === 'komersial') return TICON.mall; const ty = r.typ;
  return ty === 'kantor' || ty === 'apartemen' ? TICON.kantor : ty === 'ruko' ? TICON.ruko : ty === 'kampung' ? TICON.kampung : ty === 'rumah' ? TICON.rumah : ty === 'institusi' ? TICON.sipil : TICON.kantor; };
const ICON = {
  b: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 16V3h7v13M11 7h3v9M2 16h14M6.5 6h2M6.5 9h2M6.5 12h2"/></svg>',
  m: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 16h12M4 16V10a5 5 0 0 1 10 0v6M9 2v3M15 6v10"/></svg>',
  a: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="7" r="4.5"/><path d="M9 11.5V16M5 16h8"/></svg>',
  r: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 2 3 16M12 2l3 14M9 3v2M9 8v2M9 13v2"/></svg>',
  l: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 2v14M12 2v14M4 5h10M4 9h10M4 13h10"/></svg>',
  w: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 7c2-2 3-2 5 0s3 2 5 0 3-2 4 0M2 12c2-2 3-2 5 0s3 2 5 0 3-2 4 0"/></svg>',
  hi: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="9" r="6.5"/><circle cx="9" cy="9" r="3"/></svg>',
  t: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 2v14M3 6l6 4 6-4"/></svg>',
};
const BTYPE = { government_office: 'Kantor pemerintahan', school: 'Sekolah', commercial: 'Komersial', house: 'Rumah', roof: 'Atap / kanopi', mosque: 'Masjid', office: 'Perkantoran', bank: 'Bank', apartments: 'Apartemen', power_substation: 'Gardu listrik', hospital: 'Rumah sakit', embassy: 'Kedutaan', residential: 'Hunian', transportation: 'Transportasi', hotel: 'Hotel', church: 'Gereja', kindergarten: 'TK', retail: 'Ritel', parking: 'Gedung parkir', government: 'Pemerintahan', clinic: 'Klinik', train_station: 'Stasiun', cathedral: 'Katedral' };
const HS = ['tag height OSM', 'building:levels OSM × 3,5 m', 'estimasi dari luas footprint + tipe', 'sumber publik / model'];
const _svgParser = new DOMParser();
function makeSvgNode(svgStr, size) {
  const src = svgStr.includes('xmlns=') ? svgStr : svgStr.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const doc = _svgParser.parseFromString(src, 'image/svg+xml');
  const node = document.importNode(doc.documentElement, true);
  if (size) { node.setAttribute('width', String(size)); node.setAttribute('height', String(size)); }
  return node;
}
function renderTipDOM(container, fi) {
  const F = FT[fi], r = F.rec, rows = []; let ico = ICON[F.kind] || ICON.b, cls = '', name = r.n, note = F.note || '';
  if (F.kind === 'b') { cls = BTYPE[r.t] || (r.t ? r.t.replace(/_/g, ' ') : ({ kampung: 'Rumah kampung', rumah: 'Rumah', ruko: 'Ruko', kantor: 'Perkantoran', apartemen: 'Apartemen', hotel: 'Hotel', komersial: 'Komersial', institusi: 'Institusi', stasiun: 'Stasiun' }[r.typ] || 'Bangunan')); ico = typIcon(r);
    rows.push(['Tinggi', F.hTxt || (r.hs === 0 ? r.h + ' m' : '±' + Math.round(r.h) + ' m')], ['Sumber tinggi', F.hSrc || HS[r.hs]]);
    if (r.lv) rows.push(['Lantai (OSM)', r.lv]); if (r.mh) rows.push(['Mulai dari', r.mh + ' m']); if (r.c) rows.push(['Warna (OSM)', r.c]); if (r.m) rows.push(['Material', r.m]);
    if (r.rf === 1) note += (note ? ' ' : '') + 'Atap perisai: interpretasi untuk bangunan rendah tanpa tag roof:shape.';
    if (r.dome && !r.dome[3]) note += (note ? ' ' : '') + 'Kubah: interpretasi.';
  }
  else if (F.kind === 'r') { cls = (ROADCLS[r.c] || [0, 0, r.c])[2]; rows.push(['Kelas OSM', r.c], ['Lebar', r.w + ' m'], ['Lajur', r.ln], ['Satu arah', r.o ? 'ya' : 'tidak']); if (r.y) rows.push(['Layang', '±' + r.y + ' m (bridge=yes)']); }
  else if (F.kind === 'a') { cls = AREA_LBL[r.t] || 'Area'; let A = 0; r.r.forEach((q, i) => A += (i ? -1 : 1) * Math.abs(areaR(pts2(q)))); rows.push(['Luas', (A / 1e4).toFixed(2) + ' ha']); }
  else if (F.kind === 'l') { cls = 'Rel kereta'; rows.push(['Elevasi', r.y ? 'viaduk ±9 m (bridge=yes, layer 2)' : 'di permukaan']); }
  else if (F.kind === 'w') { cls = { river: 'Sungai', canal: 'Kanal', drain: 'Saluran', fountain: 'Air mancur' }[r.t] || 'Air'; if (r.w) rows.push(['Lebar', r.w + ' m']); }
  else if (F.kind === 'hi') { cls = 'Plaza · kolam'; ico = ICON.hi; }
  else if (F.kind === 'm') { cls = { monument: 'Monumen', memorial: 'Memorial' }[r.t] || 'Monumen'; ico = ICON.t; }

  container.textContent = '';
  const hd = document.createElement('div'); hd.className = 'hd';
  const icoEl = document.createElement('div'); icoEl.className = 'ico'; icoEl.appendChild(makeSvgNode(ico, 22));
  const titleWrap = document.createElement('div');
  const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = name || (cls + ' tanpa nama');
  const cl = document.createElement('div'); cl.className = 'cl'; cl.textContent = cls;
  titleWrap.append(nm, cl);
  hd.append(icoEl, titleWrap);
  container.appendChild(hd);

  const dl = document.createElement('dl');
  for (const [k, v] of rows) {
    const dt = document.createElement('dt'); dt.textContent = String(k ?? '');
    const dd = document.createElement('dd'); dd.textContent = String(v ?? '');
    dl.append(dt, dd);
  }
  container.appendChild(dl);
  if (note) {
    const noteEl = document.createElement('div'); noteEl.className = 'note'; noteEl.textContent = note;
    container.appendChild(noteEl);
  }
  if (F.kind === 'b' && ctx.analysisManager?.activeLensId) {
    const sdss = ctx.analysisManager.inspectBuilding(fi);
    if (sdss) {
      const unit = ctx.analysisManager.activePayload?.meta?.unit || 'm';
      const box = document.createElement('div');
      box.className = 'sdss-card';
      const sdl = document.createElement('dl');
      sdl.className = 'sdss-dl';
      const addSdssRow = (lbl, val) => {
        const dt = document.createElement('dt');
        dt.textContent = lbl;
        const dd = document.createElement('dd');
        if (typeof val === 'string') dd.textContent = val;
        else dd.appendChild(val);
        sdl.append(dt, dd);
      };
      addSdssRow('Genangan', `${sdss.depthM.toFixed(2)} ${unit}`);
      addSdssRow('HAND', `${sdss.handM.toFixed(2)} ${unit}`);
      const clsWrap = document.createElement('span');
      clsWrap.className = 'sdss-cls';
      const dot = document.createElement('i');
      dot.className = 'sdss-dot';
      dot.style.backgroundColor = sdss.colorHex;
      const clsTxt = document.createElement('span');
      clsTxt.textContent = sdss.riskClass;
      clsWrap.append(dot, clsTxt);
      addSdssRow('Risiko', clsWrap);
      const actWrap = document.createElement('div');
      actWrap.className = 'sdss-act';
      const actLbl = document.createElement('span');
      actLbl.className = 'sdss-act-lbl';
      actLbl.textContent = 'Mitigasi';
      const actVal = document.createElement('div');
      actVal.className = 'sdss-act-val';
      actVal.textContent = sdss.sdssAction;
      actWrap.append(actLbl, actVal);
      box.append(sdl, actWrap);
      container.appendChild(box);
    }
  }
}
const tip = $('#tip'), tipwrap = $('#tipwrap'); ctx.state.tipF = -1; ctx.state.tipPos = [0, 0]; ctx.state.tipH = 180;
const springUI = REDUCED ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 34 };
let tipOn = false;
function showTip(fi) { if (fi === ctx.state.tipF) return; ctx.state.tipF = fi;
  if (fi < 0) { tipOn = false; animate(tip, { opacity: 0, scale: 0.97, y: 4 }, REDUCED ? { duration: 0 } : { duration: 0.16 }); return; }
  renderTipDOM(tip, fi); tip.classList.toggle('pinned', fi === ctx.state.pinnedF);
  ctx.state.tipH = tip.offsetHeight || 180;
  if (tipOn) animate(tip, { opacity: [0.7, 1] }, { duration: REDUCED ? 0 : 0.12 }); // ganti isi tanpa pop ulang
  else animate(tip, { opacity: [0, 1], scale: [0.95, 1], y: [6, 0] }, springUI);
  tipOn = true; }
let hovT = 0, hov2 = 0;
ctx.state.hovChanges = 0;
document.addEventListener('dragstart', e => e.preventDefault()); document.addEventListener('selectstart', e => { if (!e.target.closest || !e.target.closest('input,textarea')) e.preventDefault(); });
function setHover(fi) { if (!isPickActive()) fi = -1; if (fi === ctx.state.hoverF) return; ctx.state.hovChanges++; if (ctx.state.hoverF >= 0) { U.uHoverId2.value = ctx.state.hoverF; hov2 = U.uHoverAmt.value; } ctx.state.hoverF = fi; hovT = 0; canvas.classList.toggle('pick', fi >= 0); if (ctx.state.pinnedF < 0) showTip(fi); }
/* ---------- hover = garis tepi vektor (LineSegments2), bukan tint permukaan ----------
   Kenapa: tint di shader ikut ke-modulasi shadow map + GTAO + tilt-shift, jadi warnanya "berdenyut" tiap bayangan pohon/awan lewat.
   Outline terpisah: lebar konstan dalam piksel, tidak menerima bayangan, tidak masuk GBuffer AO.
   Dua pass: depan (depth-tested, tepi digeser 0,3 m keluar footprint supaya tidak z-fight) + tersembunyi (tanpa depth, 22%). */
const OUTLINE_COL = new THREE.Color('#c9f23b');
function miterOut(ring, d) { const n = ring.length, o = [];
  for (let i = 0; i < n; i++) { const a = ring[(i - 1 + n) % n], b = ring[i], c = ring[(i + 1) % n];
    let e1x = b[0] - a[0], e1z = b[1] - a[1], e2x = c[0] - b[0], e2z = c[1] - b[1]; const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1; e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
    let nx = e1z + e2z, nz = -(e1x + e2x); const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl; const k = Math.min(3, 1 / Math.max(0.3, nx * e1z - nz * e1x)); // CCW → normal kanan = luar
    o.push([b[0] + nx * d * k, b[1] + nz * d * k]); } return o; }
function offsetLine(pts, d) { return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; return [p[0] - tz / l * d, p[1] + tx / l * d]; }); }
const ROAD_BY_ID = new Map();
for (let i = 0; i < ROADS.length; i++) ROAD_BY_ID.set(ROADS[i].id, ROADS[i]);
function outlineSegs(fi) {
  const F = FT[fi], r = F.rec, S = []; if (!F) return S;
  const seg = (a, b) => S.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  const loop = (ring, y) => { for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; seg([a[0], y, a[1]], [b[0], y, b[1]]); } };
  const poly = (pts, yf) => { for (let i = 1; i < pts.length; i++) seg([pts[i - 1][0], yf(i - 1), pts[i - 1][1]], [pts[i][0], yf(i), pts[i][1]]); };
  if (F.kind === 'b') {
    const rings = r.r ? orient(r.r.map(pts2)) : null; if (!rings) return S;
    const y0 = (r.mh || 0) + 0.12, y1 = r.h + 0.18, out = miterOut(rings[0], 0.3);
    if (r.mon) { loop(out, y0); seg([F.c[0], 0, F.c[1]], [F.c[0], r.h + 2, F.c[1]]); return S; }
    loop(out, y0); loop(out, y1 + (r.rf === 0 && r.h > 6 ? 0.9 : 0)); // parapet ikut
    // tepi vertikal hanya di sudut nyata (belokan > 28°), maksimal 28 supaya footprint melengkung tidak jadi "sisir"
    const n = out.length; let cnt = 0;
    for (let i = 0; i < n && cnt < 28; i++) { const a = rings[0][(i - 1 + n) % n], b = rings[0][i], c = rings[0][(i + 1) % n];
      const t = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
      if (t > 0.49) { seg([out[i][0], y0, out[i][1]], [out[i][0], y1 + (r.rf === 0 && r.h > 6 ? 0.9 : 0), out[i][1]]); cnt++; } }
  } else if (F.kind === 'a' || F.kind === 'hi') { (r.r ? orient(r.r.map(pts2)) : []).forEach((q, i) => loop(i ? q : miterOut(q, 0.4), F.kind === 'hi' ? 0.6 : 0.35)); }
  else if (F.kind === 'r') {
    const rd = ROAD_BY_ID.get(fi);
    const pts = rd ? rd.pl.p : pts2(r.p), hw = ((rd ? rd.r.w : r.w) || 6) / 2 + 0.35;
    const yf = rd ? (i => (rd.yfn ? rd.yfn(rd.pl.c[i]) : rd.y0) + 0.22) : (() => ((ROADCLS[r.c] || [0.25])[0]) + 0.22);
    const A = offsetLine(pts, hw), B = offsetLine(pts, -hw); poly(A, yf); poly(B, yf); const e = pts.length - 1;
    seg([A[0][0], yf(0), A[0][1]], [B[0][0], yf(0), B[0][1]]); seg([A[e][0], yf(e), A[e][1]], [B[e][0], yf(e), B[e][1]]); }
  else if (F.kind === 'l') { const pts = pts2(r.p), y = (r.y || 0) + 0.6; poly(offsetLine(pts, 2.2), () => y); poly(offsetLine(pts, -2.2), () => y); }
  else if (F.kind === 'w') { if (F.ring) loop(miterOut(F.ring, 0.3), 0.6); else if (r.p) { const pts = pts2(r.p), d = (r.w || 3) / 2 + 0.4; poly(offsetLine(pts, d), () => 0.35); poly(offsetLine(pts, -d), () => 0.35); } }
  else if (F.kind === 'm') { const ring = Array.from({ length: 20 }, (_, i) => [F.c[0] + Math.cos(i / 20 * 6.283) * 4, F.c[1] + Math.sin(i / 20 * 6.283) * 4]); loop(ring, 0.3); loop(ring, F.top - 6); }
  return S;
}
const OL = (() => {
  const mk = (depth, op, order) => { const m = new LineMaterial({ color: OUTLINE_COL, linewidth: depth ? 2.4 : 1.4, transparent: true, opacity: 0, depthTest: depth, depthWrite: false, worldUnits: false });
    m.fog = false; m.toneMapped = false; m.resolution.set(Math.max(1, innerWidth), Math.max(1, innerHeight));
    if (REV_Z) {
      /* Fix Three.js r180 LineMaterial.trimSegment() nearEstimate under Reverse-Z: b/(a+1) = near instead of b/a = far! */
      m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('float nearEstimate = - 0.5 * b / a;', 'float nearEstimate = -0.5 * b / (a + 1.0);'); };
    }
    /* Seed valid dummy segment so empty LineSegmentsGeometry never triggers NaN boundingSphere! */
    const g = new LineSegmentsGeometry().setPositions([0, -999, 0, 0, -999, 0.01]);
    const l = new LineSegments2(g, m); l.frustumCulled = false; l.layers.set(1); l.renderOrder = order; l.visible = false; l.userData.op = op; scene.add(l); return l; };
  return [{ front: mk(true, 1, 20), back: mk(false, 0.22, 19), fi: -1, a: 0 }, { front: mk(true, 1, 20), back: mk(false, 0.22, 19), fi: -1, a: 0 }];
})();
let olCur = 0;
function setOutline(fi) {
  if (OL[olCur].fi === fi) return;
  const prev = OL[olCur]; olCur ^= 1; const nx = OL[olCur]; // yang lama memudar, yang baru muncul: crossfade tanpa kedip
  nx.fi = fi; nx.a = 0;
  if (fi >= 0) { const S = outlineSegs(fi); if (S.length) { for (const l of [nx.front, nx.back]) { l.geometry.dispose(); l.geometry = new LineSegmentsGeometry().setPositions(S); } } else nx.fi = -1; }
  prev.fi = -1;
}
function stepOutline(dt) { const sp = REDUCED ? 99 : 9;
  for (let i = 0; i < 2; i++) { const o = OL[i], goal = i === olCur && o.fi >= 0 ? 1 : 0; o.a += (goal - o.a) * Math.min(1, dt * sp); if (o.a < 0.004 && goal === 0) o.a = 0;
    const e = o.a * o.a * (3 - 2 * o.a), night = U.uNight.value;
    for (const l of [o.front, o.back]) { l.visible = e > 0; l.material.opacity = e * l.userData.op * (l === o.back ? 1 : 0.92 + 0.08 * night); } } }
function focusOn(fi) { const F = FT[fi]; CAM.goal.x = F.c[0]; CAM.goal.z = F.c[1]; if (CAM.goal.zoom < 1.8) CAM.goal.zoom = 2.2; clampT(); }
function onClick(sx, sy) {
  /* 1) Klik interaktif pada awan (part/carve burst & picu kilat lokal di awan badai) — terpisah bersih dari klik gedung! */
  if (ctx.onCloudClick?.(sx, sy)) return;
  /* 2) Interactive Tilt-Shift Click-to-Focus: SELALU aktif (bahkan saat Mode Pilih gedung nonaktif!) -> rack-focus 3D langsung ke gedung/titik yang diklik! */
  const vpH = Math.max(1, innerHeight);
  const hs = pickAll(sx, sy);
  const fi = hs.length ? hs.reduce((b, h) => (PRI[FT[h.id].kind] ?? 0) > (PRI[FT[b.id].kind] ?? 0) && h.d < hs[0].d + 3 ? h : b, hs[0]).id : -1;
  ctx.audio?.playFeatureClick?.(fi >= 0 ? FT[fi] : null, sx);
  const fk = fi >= 0 ? FT[fi].kind : '';
  const targetLockF = (fi >= 0 && (fk === 'b' || fk === 'm' || fk === 'hi' || fk === 'l')) ? fi : -1;
  /* Tap kedua pada target/titik terkunci (saat !HOVER_ON) melepas kunci fokus agar mobile tidak pernah terjebak lock permanen */
  const hadLock = focus.lockF >= 0 || !!focus.lockWorld || focus.lockY !== null;
  if (!isPickActive() && hadLock && ((targetLockF >= 0 && targetLockF === focus.lockF) || Math.hypot(sx - focus.lockMouseX, sy - focus.lockMouseY) < 28)) {
    clearFocusLock();
    unpin(true);
    return;
  }
  focus.lockF = targetLockF;
  focus.lockWorld = focus.lockF < 0 ? groundAt(sx, sy) : null;
  focus.lockY = THREE.MathUtils.clamp(1 - sy / vpH, 0.08, 0.92);
  focus.lockMouseX = sx;
  focus.lockMouseY = sy;
  focus.lockTimer = MOUSE.type === 'touch' ? 4.5 : 0;
  focus.clickPulse = 1.0;
  if (focus.lockF >= 0) {
    const F = FT[focus.lockF], [, syF] = project(F.c[0], F.top * 0.45, F.c[1]);
    focus.goal = Number.isFinite(syF) ? THREE.MathUtils.clamp(1 - syF / vpH, 0.08, 0.92) : focus.lockY;
  } else {
    focus.goal = focus.lockY;
  }
  /* 3) Mode Pilih gedung (tooltip + outline + kamera fokus): aktif jika HOVER_ON atau Lensa Analisis aktif */
  if (!isPickActive()) { unpin(true); return; }
  if (fi < 0) { unpin(true); return; }
  ctx.state.pinnedF = fi; ctx.state.tipF = -2; showTip(fi); focusOn(fi);
}
/* dock lipat: animasi CSS (grid-rows 1fr→0fr + fade), status disimpan. Tombol Mode Pilih: jika nonaktif, hover & klik gedung sama-sama diblokir */
{ const dock = $('#dock'), tg = $('#dockTog'), hb = $('#hovb'); const setDock = c => { dock.classList.toggle('collapsed', c); tg.setAttribute('aria-expanded', !c); tg.setAttribute('aria-label', c ? 'Buka panel' : 'Lipat panel'); safeSet('ks.ctl', c ? '0' : '1'); };
  setDock(safeGet('ks.ctl') !== '1'); tg.addEventListener('click', () => setDock(!dock.classList.contains('collapsed')));
  /* panel Kontrol menutup saat klik di luar dock / tekan Esc (fokus kembali ke tombol) */
  document.addEventListener('pointerdown', e => { if (!dock.classList.contains('collapsed') && !dock.contains(e.target)) setDock(true); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !dock.classList.contains('collapsed') && document.getElementById('infoModal')?.hidden !== false) { setDock(true); if (dock.contains(document.activeElement)) tg.focus(); } });
  const setHov = on => { HOVER_ON = on; hb.setAttribute('aria-pressed', on); safeSet('dio.hover', on ? '1' : '0'); if (!on) { setHover(-1); unpin(); setOutline(-1); } }; setHov(HOVER_ON); hb.addEventListener('click', () => setHov(!HOVER_ON));
  addEventListener('keydown', e => { if (_isTxtIn(e.target)) return; if (e.key === 'm' || e.key === 'M') setDock(!dock.classList.contains('collapsed')); if (e.key === 'h' || e.key === 'H') setHov(!HOVER_ON); }); }
function unpin(keepTiltLock = false) {
  if (!keepTiltLock) clearFocusLock();
  if (ctx.state.pinnedF < 0) return;
  ctx.state.pinnedF = -1; ctx.state.tipF = -2; showTip(ctx.state.hoverF);
}

/* ---------- LABEL KAWASAN: flat map text saat zoom out saja (NOL tooltip/chip kotak saat zoom in!) ----------
   Zoom jauh (viewH ≳ 1,0 km, z < 0.95): nama KAWASAN MAKRO, teks peta rata tanpa wadah/kotak.
   Zoom dekat (z >= 0.95): bersih tanpa tooltip regional mengambang, orientasi dipegang breadcrumb #here di header.
   Rentang zoom 0.18 – 36, viewH = frustumH / zoom (900 m @ zoom 1). */
const MACRO_AREAS = CITY_CONFIG.macroAreas;
const AREA_LABELS = CITY_CONFIG.areaLabels;
/* Ambang fade-out label teks kawasan makro saat mulai zoom in */
const LBL_TIER = { macroOut0: 0.62, macroOut1: 0.95 };
const MACRO_BY_KEY = new Map();
const MACROS = MACRO_AREAS.map(([key, name, lon, lat, prio], i) => {
  const [cx, cz] = toXZ(lon, lat);
  const el = document.createElement('div'); el.className = 'macro';
  el.textContent = name;
  el.addEventListener('click', () => { ctx.audio?.playUiTick?.('seg'); CAM.goal.x = cx; CAM.goal.z = cz; CAM.goal.zoom = Math.max(CAM.goal.zoom, 1.25); });
  $('#labels').appendChild(el);
  const M = { key, name, cx, cz, el, y: 0, prio, i, w: 0, h: 0, shown: false, ox: 0, oy: 0 };
  MACRO_BY_KEY.set(key, M);
  return M;
});
/* Data koordinat sub-kawasan HANYA dipakai untuk breadcrumb header #hereT (NOL elemen chip/tooltip regional di peta!) */
const LABELS = AREA_LABELS.map(([t, d, lon, lat, h, macro, prio], i) => {
  const [cx, cz] = toXZ(lon, lat);
  return { t, d, macro, cx, cz, y: h, prio, i };
});
/* breadcrumb header: "Menteng › Taman Suropati". Jika judul chip sudah memuat nama makro, pakai subjudul agar tidak dobel */
const hereEl = $('#hereT');
let _hereTxt = '';
function crumbOf(L) { const M = MACRO_BY_KEY.get(L.macro); if (!M) return L.t; const second = L.t.toLowerCase().includes(M.name.toLowerCase()) ? L.d : L.t; return `${M.name} › ${second}`; }
function updateHere() {
  if (!hereEl) return;
  const c = CAM.cur; let best = null, bd = Infinity;
  for (const L of LABELS) { const d = (L.cx - c.x) ** 2 + (L.cz - c.z) ** 2; if (d < bd) { bd = d; best = L; } }
  let txt;
  if (best && bd < 1100 * 1100) txt = crumbOf(best);
  else { let bm = null, bmd = Infinity; for (const M of MACROS) { const d = (M.cx - c.x) ** 2 + (M.cz - c.z) ** 2; if (d < bmd) { bmd = d; bm = M; } } txt = bm ? bm.name : CITY_CONFIG.cityName; }
  if (txt === _hereTxt) return;
  _hereTxt = txt; hereEl.textContent = txt;
  if (!REDUCED) animate(hereEl, { opacity: [0.35, 1], y: [3, 0] }, { duration: 0.28 });
}
let LABELS_ON = true, _lblKey = '', _hudKey = '', _miniKey = '';
const _lblAccepted = [];
const _cmpLbl = (a, b) => (b.prio - a.prio) || ((b.shown ? 1 : 0) - (a.shown ? 1 : 0)) || (a.i - b.i);
/* Tata letak satu tier: proyeksi -> buang yang di luar layar/HUD -> greedy collision (prioritas, lalu yang sudah tampil menang = histeresis anti-kedip) */
function layoutTier(list, vis, vpW, vpH, isMacro) {
  _lblAccepted.length = 0;
  const cands = [];
  for (const L of list) {
    if (vis <= 0.01) { if (L.el.style.display !== 'none') L.el.style.display = 'none'; L.shown = false; continue; }
    const [x, y, d] = project(L.cx, L.y + (isMacro ? 0 : 8), L.cz);
    const inHud = (x < 330 && y < 140) || (x < 435 && y > vpH - 270) || (x > vpW - 190 && y > vpH - 220) || (Boolean(ctx.analysisManager?.activeLensId) && x > vpW - 335 && y < 370);
    const onScreen = d < 1 && (REV_Z ? d > 0 : d > -1) && !inHud && x > 12 && x < vpW - (isMacro ? 12 : 120) && y > 60 && y < vpH - 20;
    if (!onScreen) { if (L.el.style.display !== 'none') L.el.style.display = 'none'; L.shown = false; continue; }
    if (L.el.style.display === 'none') L.el.style.display = 'flex';
    if (!L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }
    /* makro: jangkar di tengah teks; chip: pin di kiri bawah (offset lama) */
    const px = isMacro ? x - L.w / 2 : x + L.ox, py = isMacro ? y - L.h / 2 : y + L.oy;
    L._x = px; L._y = py; L._sx = x; L._sy = y; cands.push(L);
  }
  cands.sort(_cmpLbl);
  const pad = isMacro ? 14 : 6;
  for (const L of cands) {
    let hit = false;
    for (const A of _lblAccepted) { if (L._x < A._x + A.w + pad && L._x + L.w + pad > A._x && L._y < A._y + A.h + pad && L._y + L.h + pad > A._y) { hit = true; break; } }
    L.shown = !hit;
    if (!hit) _lblAccepted.push(L);
    /* makro dipusatkan via CSS (-50%) supaya tetap center walau letter-spacing beranimasi */
    L.el.style.transform = isMacro ? `translate(${L._sx.toFixed(1)}px,${L._sy.toFixed(1)}px) translate(-50%,-50%)` : `translate(${L._x.toFixed(1)}px,${L._y.toFixed(1)}px)`;
    L.el.style.opacity = hit ? '0' : vis.toFixed(2);
    L.el.style.pointerEvents = hit || vis < 0.4 ? 'none' : 'auto';
  }
}
function updateLabels() {
  const c = CAM.cur, vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  const key = `${LABELS_ON ? 1 : 0}|${c.x.toFixed(1)}|${c.z.toFixed(1)}|${c.zoom.toFixed(3)}|${c.yaw.toFixed(3)}|${c.proj.toFixed(3)}|${vpW}x${vpH}`;
  if (key === _lblKey) return;
  _lblKey = key;
  updateHere();
  const z = c.zoom, T = LBL_TIER, ss = THREE.MathUtils.smoothstep;
  const vMacro = LABELS_ON ? 1 - ss(z, T.macroOut0, T.macroOut1) : 0;
  /* makro "mengunci fokus" saat muncul: letter-spacing merapat dari 0.5em ke 0.3em seiring fade-in */
  const ls = (0.3 + 0.2 * (1 - vMacro)).toFixed(3) + 'em';
  for (const M of MACROS) if (M.el.style.letterSpacing !== ls) M.el.style.letterSpacing = ls;
  layoutTier(MACROS, vMacro, vpW, vpH, true);
}
addEventListener('resize', () => { for (const M of MACROS) M.w = 0; _lblKey = ''; });

/* ---------- minimap ---------- */
/* Tinggi minimap disamakan presisi dengan tinggi menu dock kiri (expanded) agar sejajar rapi di dasar layar */
const mm = $('#mm');
{
  const miniEl = $('#mini');
  const targetOuterH = 194; /* minimap tidak lagi mengikuti tinggi dock (dock kini bilah horizontal) */
  const lblH = miniEl?.querySelector('.lbl')?.getBoundingClientRect().height || 17;
  const chromeH = Math.round(lblH + 14); /* padding 6px*2 + border 1px*2 + label */
  const cssMaxH = Math.max(120, Math.min(170, Math.round(targetOuterH - chromeH)));
  const cssMaxW = 132;
  const cssScale = Math.min(cssMaxW / SW, cssMaxH / SD);
  const cssW = Math.max(88, Math.round(SW * cssScale));
  const cssH = Math.max(88, Math.round(SD * cssScale));
  mm.style.width = cssW + 'px';
  mm.style.height = cssH + 'px';
  mm.width = Math.round(cssW * 2);
  mm.height = Math.round(cssH * 2);
}
const mx = mm.getContext('2d'), MMW = mm.width, MMH = mm.height;
const mmS = Math.min(MMW / SW, MMH / SD), mmOX = (MMW - SW * mmS) / 2, mmOY = (MMH - SD * mmS) / 2, mmP = (x, z) => [mmOX + (x - SX0) * mmS, mmOY + (z - SZ0) * mmS];
const mmBase = document.createElement('canvas'); mmBase.width = MMW; mmBase.height = MMH;
/* kotak navigasi: peta ringkas asli (UI/UX tetap bersih dan konsisten di kedua dunia) */
{ const c = mmBase.getContext('2d'), [a, b] = mmP(SX0, SZ0); c.fillStyle = '#F8FAFC'; c.fillRect(a, b, SW * mmS, SD * mmS);
  c.fillStyle = 'rgba(134,175,110,.45)'; for (const g of GREEN) c.fill(pathOf(g, mmP), 'evenodd'); c.fillStyle = 'rgba(2,132,199,.35)'; for (const g of WATERP) c.fill(pathOf(g, mmP));
  c.lineCap = 'round'; for (const { pl, r } of ROADS) { const cls = (ROADCLS[r.c] || [0, 0])[1]; if (cls < 4 && r.c !== 'busway') continue; c.beginPath(); pl.p.forEach((q, i) => { const [x, y] = mmP(q[0], q[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.strokeStyle = r.c === 'busway' ? 'rgba(220,120,90,.8)' : 'rgba(100,116,139,.55)'; c.lineWidth = cls >= 5 ? 1.4 : 0.8; c.stroke(); }
  for (const { pl } of RAILPL) { c.beginPath(); pl.p.forEach((q, i) => { const [x, yy] = mmP(q[0], q[1]); i ? c.lineTo(x, yy) : c.moveTo(x, yy); }); c.strokeStyle = 'rgba(15,23,42,.55)'; c.lineWidth = 1; c.stroke(); } }
function drawMini() {
  const c = CAM.cur, vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  const mKey = `${c.x.toFixed(1)}|${c.z.toFixed(1)}|${c.zoom.toFixed(3)}|${c.yaw.toFixed(3)}|${c.proj.toFixed(3)}|${vpW}x${vpH}`;
  if (mKey === _miniKey) return;
  _miniKey = mKey;
  mx.clearRect(0, 0, MMW, MMH); mx.drawImage(mmBase, 0, 0);
  const cs = [[0, 0], [vpW, 0], [vpW, vpH], [0, vpH]].map(([a, b]) => groundAt(a, b)).filter(Boolean);
  if (cs.length === 4) { mx.beginPath(); cs.forEach((p, i) => { const [x, y] = mmP(p.x, p.z); i ? mx.lineTo(x, y) : mx.moveTo(x, y); }); mx.closePath(); mx.fillStyle = 'rgba(15,23,42,.07)'; mx.fill(); mx.strokeStyle = '#0F172A'; mx.lineWidth = 2; mx.stroke(); } }
mm.addEventListener('click', e => { ctx.audio?.playUiTick?.('btn'); const r = mm.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * MMW, y = (e.clientY - r.top) / r.height * MMH; CAM.goal.x = (x - mmOX) / mmS + SX0; CAM.goal.z = (y - mmOY) / mmS + SZ0; clampT(); });

/* ---------- kompas, skala, koordinat ---------- */
const needle = $('#needle'), sbar = $('#sbar'), sval = $('#sval'), llEl = $('#ll'), elEl = $('#elev');
function updateHUD() {
  const c = CAM.cur, vpW = Math.max(1, innerWidth), vpH = Math.max(1, innerHeight);
  const hKey = `${c.x.toFixed(1)}|${c.z.toFixed(1)}|${c.zoom.toFixed(3)}|${c.yaw.toFixed(3)}|${c.proj.toFixed(3)}|${MOUSE.in ? Math.round(MOUSE.x) + ',' + Math.round(MOUSE.y) : 'out'}|${vpW}x${vpH}`;
  if (hKey === _hudKey) return;
  _hudKey = hKey;
  const [ax, ay] = project(c.x, 0, c.z), [bx, by] = project(c.x, 0, c.z - 100);
  needle.setAttribute('transform', `rotate(${(Math.atan2(bx - ax, -(by - ay)) * 180 / Math.PI).toFixed(1)} 22 22)`);
  const pOp = 1 - c.proj;
  if (pOp > 0.15) { const ppm = vpH / viewH(c.zoom), nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find(v => v * ppm > 36) || 2000; sbar.style.width = (nice * ppm).toFixed(1) + 'px'; sval.textContent = nice >= 1000 ? nice / 1000 + ' km' : nice + ' m'; sbar.style.opacity = Math.max(0.2, pOp).toFixed(2); }
  else { sval.textContent = 'n/a'; sbar.style.opacity = 0.2; }
  if (MOUSE.in) { const g = groundAt(MOUSE.x, MOUSE.y, _hudG); if (g) { if (U.uPush.value.z < 0.02) { MOUSE.gx = g.x; MOUSE.gz = g.z; } const [lo, la] = toLL(g.x, g.z); if (elEl) elEl.textContent = Math.round(CITY_CONFIG.baseElevationM + g.y) + ' m'; llEl.textContent = `${la.toFixed(5)}°, ${lo.toFixed(5)}°`; } }
}
$('#compass').addEventListener('click', () => { ctx.audio?.playUiTick?.('rot'); CAM.goal.yaw = Math.round((CAM.goal.yaw - Math.PI / 4) / (Math.PI * 2)) * Math.PI * 2 + Math.PI / 4; });

/* ---------- dok kontrol (Motion untuk semua gerak UI) ---------- */
function segInit(id, onPick) {
  const el = $(id), pill = el.querySelector('.pill'), bs = [...el.querySelectorAll('button')];
  const place = (b, inst) => { const r = b.getBoundingClientRect(), pr = el.getBoundingClientRect(); animate(pill, { x: r.left - pr.left - 3, width: r.width }, inst || REDUCED ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 36 }); };
  bs.forEach(b => b.addEventListener('click', () => { ctx.audio?.playUiTick?.('seg'); bs.forEach(o => o.setAttribute('aria-pressed', o === b)); place(b); onPick(+b.dataset.v); }));
  requestAnimationFrame(() => place(bs.find(b => b.getAttribute('aria-pressed') === 'true'), true));
  addEventListener('resize', () => place(bs.find(b => b.getAttribute('aria-pressed') === 'true'), true));
  return v => { const b = bs.find(x => +x.dataset.v === v); bs.forEach(o => o.setAttribute('aria-pressed', o === b)); place(b); };
}
segInit('#wx', v => setWxMode(v));
function setDayMode(v) {
  v = +v; CITY_SCHED.dayMode = v;
  /* Otomatis geser jam ke momen ikonik jika user mengklik Jumat / CFD dari jam lain, agar langsung terlihat hidup! */
  if (v === 1 && (ENV.hour < 10.7 || ENV.hour > 13.6)) { ENV.realtime = false; $('#live')?.setAttribute('aria-pressed', 'false'); ENV.hour = 11.85; timeEl.value = ENV.hour; }
  else if (v === 2 && (ENV.hour < 5.8 || ENV.hour > 10.2)) { ENV.realtime = false; $('#live')?.setAttribute('aria-pressed', 'false'); ENV.hour = 7.45; timeEl.value = ENV.hour; }
  CITY_SCHED.update(ENV.hour);
}
if ($('#daym')) segInit('#daym', v => setDayMode(v));
{
  const qualEl = $('#qual');
  if (qualEl) {
    const initIdx = Math.max(0, QUALITY_ORDER.indexOf(CFG.quality || 'balanced'));
    qualEl.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === initIdx)));
    const setQualSeg = segInit('#qual', v => {
      const name = QUALITY_ORDER[v] || 'balanced';
      ctx.setQualityPreset?.(name, { persist: true });
    });
    ctx.syncQualityUI = (presetName) => {
      const idx = QUALITY_ORDER.indexOf(presetName);
      if (idx >= 0) setQualSeg(idx);
    };
  }
}
function setProj(v) {
  v = v ? 1 : 0; CAM.goal.proj = v;
  const b = $('#pjb'); if (b) b.setAttribute('aria-pressed', String(!!v));
  const l = $('#pjLbl'); if (l) l.textContent = v ? 'Persp' : 'Ortho';
}
$('#pjb').addEventListener('click', () => { const nv = CAM.goal.proj ? 0 : 1; ctx.audio?.playUiTick?.('proj', nv); setProj(nv); });
const timeEl = $('#time'), clockEl = $('#clock'), phaseEl = $('#phase'), phaseIconEl = $('#phaseIcon'), phaseTxtEl = $('#phaseTxt'); ctx.state.PLAY = false;
const fmt = h => { h = ((h % 24) + 24) % 24; const H = Math.floor(h), M = Math.floor((h - H) * 60); return String(H).padStart(2, '0') + ':' + String(M).padStart(2, '0'); };
const phaseOf = h => {
  if (h < 4.5) return 'Dini hari';
  if (h < 6.5) return 'Subuh';
  if (h < 10.5) return 'Pagi';
  if (h < 14.5) return 'Siang';
  if (h < 17.6) return 'Sore';
  if (h < 19.0) return 'Senja';
  return 'Malam';
};
const phaseCondOf = h => {
  const wd = CITY_SCHED.dayMode !== 2;
  if (CITY_SCHED.dayMode === 2 && h >= 6.0 && h < 10.0) return { key: 'cfd', title: 'Car Free Day (CFD)' };
  if (wd && h >= 7.0 && h < 9.25) return { key: 'rush', title: 'Jam Sibuk Pagi' };
  if (CITY_SCHED.dayMode === 1 && h >= 11.2 && h < 13.4) return { key: 'jumat', title: 'Sholat Jumat' };
  if (wd && h >= 17.0 && h < 19.5) return { key: 'rush', title: 'Jam Sibuk Pulang Kerja' };
  return null;
};
const PHASE_COND_SVG = {
  rush: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 10.6v-2l1.6-3.1A1.2 1.2 0 0 1 4.9 4.8h6.2a1.2 1.2 0 0 1 1.1.7l1.6 3.1v2"/><path d="M2.2 10.6h11.6M4.2 10.6v1.8M11.8 10.6v1.8"/><circle cx="4.8" cy="8.4" r=".7" fill="currentColor" stroke="none"/><circle cx="11.2" cy="8.4" r=".7" fill="currentColor" stroke="none"/></svg>',
  cfd: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="4" cy="11.2" r="2.3"/><circle cx="12" cy="11.2" r="2.3"/><path d="M4 11.2 7 6.6h3.2l1.8 4.6M7 6.6l1.3 4.6M6 5h2.2"/></svg>',
  jumat: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11.8 10.5A4.9 4.9 0 0 1 6.1 3.1a5.3 5.3 0 1 0 5.7 7.4Z"/></svg>',
};
let _lastPhKey = '';
const updatePhaseUI = h => {
  const ph = phaseOf(h);
  const cond = phaseCondOf(h);
  const key = ph + '|' + (cond ? cond.key + ':' + cond.title : '');
  if (key === _lastPhKey) return;
  _lastPhKey = key;
  if (phaseTxtEl) phaseTxtEl.textContent = ph;
  else if (phaseEl) phaseEl.textContent = ph;
  if (phaseIconEl) {
    if (cond) {
      phaseIconEl.hidden = false;
      phaseIconEl.dataset.cond = cond.key;
      phaseIconEl.innerHTML = PHASE_COND_SVG[cond.key] || '';
      phaseEl?.setAttribute('title', `${ph} · ${cond.title}`);
    } else {
      phaseIconEl.hidden = true;
      delete phaseIconEl.dataset.cond;
      phaseIconEl.innerHTML = '';
      phaseEl?.removeAttribute('title');
    }
  }
};
timeEl.addEventListener('input', () => { ENV.realtime = false; $('#live')?.setAttribute('aria-pressed', 'false'); ENV.hour = +timeEl.value; CITY_SCHED.scrubBurst = 2.5; CITY_SCHED.update(ENV.hour); ctx.audio?.playUiTick?.('time', ENV.hour); });
$('#play').addEventListener('click', e => { ctx.audio?.playUiTick?.('btn'); ctx.state.PLAY = !ctx.state.PLAY; if (ctx.state.PLAY) { ENV.realtime = false; $('#live')?.setAttribute('aria-pressed', 'false'); } e.currentTarget.setAttribute('aria-pressed', ctx.state.PLAY); });
$('#live')?.addEventListener('click', e => { ctx.audio?.playUiTick?.('btn'); const on = !ENV.realtime; ENV.realtime = on; if (on) { ctx.state.PLAY = false; $('#play')?.setAttribute('aria-pressed', 'false'); ENV.hour = getWibHour(); timeEl.value = ENV.hour; } e.currentTarget.setAttribute('aria-pressed', on); });
$('#rl').addEventListener('click', () => { ctx.audio?.playUiTick?.('rot'); rotate(-1); }); $('#rr').addEventListener('click', () => { ctx.audio?.playUiTick?.('rot'); rotate(1); });
$('#zin').addEventListener('click', () => { ctx.audio?.playUiTick?.('zoom', 1); zoomAt(1.45, Math.max(1, innerWidth) / 2, Math.max(1, innerHeight) / 2); }); $('#zout').addEventListener('click', () => { ctx.audio?.playUiTick?.('zoom', -1); zoomAt(1 / 1.45, Math.max(1, innerWidth) / 2, Math.max(1, innerHeight) / 2); });
ctx.state.SRC_GOAL = 0;
$('#srcbtn').addEventListener('click', e => { ctx.audio?.playUiTick?.('btn'); ctx.state.SRC_GOAL = ctx.state.SRC_GOAL ? 0 : 1; e.currentTarget.setAttribute('aria-pressed', !!ctx.state.SRC_GOAL); const lg = $('#legend');
  if (ctx.state.SRC_GOAL) { lg.style.display = 'flex'; animate(lg, { opacity: [0, 1], y: [-4, 0] }, springUI); } else lg.style.display = 'none'; });
$('#lbls').addEventListener('click', e => { ctx.audio?.playUiTick?.('btn'); LABELS_ON = !LABELS_ON; e.currentTarget.setAttribute('aria-pressed', LABELS_ON); });
const toggleWind = () => { ctx.audio?.playUiTick?.('btn'); if (!ctx.WIND) return; ctx.WIND.on = !ctx.WIND.on; safeSet('dio.wind', ctx.WIND.on ? '1' : '0'); $('#windb').setAttribute('aria-pressed', ctx.WIND.on); }; $('#windb').setAttribute('aria-pressed', String(safeGet('dio.wind') !== '0')); $('#windb').addEventListener('click', toggleWind);
$('#audiob')?.addEventListener('click', () => ctx.audio?.toggle?.());
addEventListener('keydown', e => { if (_isTxtIn(e.target)) return; if (e.key === 's' || e.key === 'S') ctx.audio?.toggle?.(); });
const CEL = { on: false, cur: 0, wipe: 0, dir: 1, t15: 0, loading: false };
let _celSeq = 0;
function syncCelUI(on) {
  const b = $('#celb'); if (b) b.setAttribute('aria-pressed', String(on));
  const l = $('#celLbl'); if (l) l.textContent = CEL.loading ? 'Memuat…' : (on ? 'Ilustrasi' : 'Realism');
}
async function setCel(on, inst = false) {
  on = !!on;
  if (on && ctx.analysisManager?.activeLensId) {
    ctx.analysisManager.deactivate();
  }
  const seq = ++_celSeq;
  if (on === CEL.on && !inst && !CEL.loading) return;
  if (on && !ctx.worldB) {
    CEL.loading = true;
    syncCelUI(true);
    try {
      await ensureWorldB();
    } catch (err) {
      console.error('[World B load failed]', err);
      if (seq !== _celSeq) return;
      CEL.loading = false;
      CEL.on = false;
      syncCelUI(false);
      return;
    }
    if (seq !== _celSeq) return;
    CEL.loading = false;
  } else if (!on) {
    CEL.loading = false;
  }
  CEL.on = on;
  safeSet('dio.cel', on ? '1' : '0');
  syncCelUI(on);
  if (inst || REDUCED || !ctx.worldB) {
    CEL.cur = on && ctx.worldB ? 1 : 0;
    CEL.wipe = 0;
    U.uCel.value = CEL.cur;
    if (ctx.worldB) animeWorld.swapTreeAtlas(on);
  } else {
    CEL.dir = on ? 1 : -1;
    CEL.wipe = 0.002;
  }
}
const _initCel = /[?&]cel=1\b/.test(location.search) || safeGet('dio.cel') === '1';
syncCelUI(_initCel);
if (_initCel) setCel(true, true);
const toggleCel = () => { const nx = !(CEL.loading ? true : CEL.on); ctx.audio?.playUiTick?.('cel', nx); setCel(nx); };
$('#celb').addEventListener('click', toggleCel);
addEventListener('keydown', e => { if (_isTxtIn(e.target)) return; if (e.key === 'c' || e.key === 'C') toggleCel(); });
document.querySelectorAll('button').forEach(b => press(b, el => { if (!REDUCED) animate(el, { scale: 0.93 }, { type: 'spring', stiffness: 700, damping: 30 }); return () => { if (!REDUCED) animate(el, { scale: 1 }, { type: 'spring', stiffness: 500, damping: 22 }); }; }));
if ($('#st')) $('#st').textContent = TREES.length.toLocaleString('id-ID'); if ($('#sp')) $('#sp').textContent = PEDS.length.toLocaleString('id-ID');
const presetsEl = $('#presets');
if (presetsEl) {
  for (const p of CITY_CONFIG.cameraPresets) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.type = 'button';
    btn.textContent = p.short;
    btn.title = p.label;
    btn.setAttribute('aria-label', `Kamera: ${p.label}`);
    btn.addEventListener('click', () => {
      ctx.audio?.playUiTick?.('seg');
      const [px, pz] = toXZ(p.lon, p.lat);
      CAM.goal.x = px;
      CAM.goal.z = pz;
      CAM.goal.zoom = p.zoom;
      CAM.goal.yaw = p.yaw;
      setProj(p.proj);
      clampT();
      for (const b of presetsEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === btn));
    });
    presetsEl.appendChild(btn);
  }
}

/* ---------- Phase 4: Analytical Lens HUD & SDSS Floating Panel ---------- */
{
  const lensSegEl = $('#lensSeg');
  const lensPanelEl = $('#lensPanel');
  const lensTitleEl = $('#lensTitle');
  const lensAffEl = $('#lensAffected');
  const lensCritEl = $('#lensCritical');
  const lensThreshEl = $('#lensThresh');
  const lensThreshValEl = $('#lensThreshVal');
  const lensRampEl = $('#lensRamp');
  const lensLegendEl = $('#lensLegend');
  const lensFocusBtn = $('#lensFocusBtn');
  const lensCloseBtn = $('#lensClose');

  const flyToCameraPreset = (presetId) => {
    const p = CITY_CONFIG.cameraPresets.find(x => x.id === presetId);
    if (!p) return;
    const [px, pz] = toXZ(p.lon, p.lat);
    CAM.goal.x = px;
    CAM.goal.z = pz;
    CAM.goal.zoom = p.zoom;
    CAM.goal.yaw = p.yaw;
    setProj(p.proj);
    clampT();
    if (presetsEl) {
      for (const b of presetsEl.querySelectorAll('button')) {
        b.setAttribute('aria-pressed', String(b.textContent === p.short));
      }
    }
  };

  let setLensSegUI = null;
  let _renderedLegendLensId = '';
  let _panelWasVisible = false;

  if (lensSegEl) {
    setLensSegUI = segInit('#lensSeg', v => {
      if (!ctx.analysisManager) return;
      if (v === 0) {
        ctx.analysisManager.deactivate();
      } else if (v === 1) {
        if (ctx.state.SRC_GOAL) {
          ctx.state.SRC_GOAL = 0;
          $('#srcbtn')?.setAttribute('aria-pressed', 'false');
          const lg = $('#legend');
          if (lg) lg.style.display = 'none';
        }
        const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
        ctx.analysisManager.activate('kali-code-flood', `${base}data/analysis/kali-code-flood.json`).catch(err => {
          console.error('[AnalysisManager activate failed]', err);
          setLensSegUI?.(0);
        });
      }
    });
  }

  lensCloseBtn?.addEventListener('click', () => {
    ctx.audio?.playUiTick?.('btn');
    ctx.analysisManager?.deactivate();
  });

  lensThreshEl?.addEventListener('input', () => {
    ctx.analysisManager?.setThreshold(+lensThreshEl.value);
  });

  lensFocusBtn?.addEventListener('click', () => {
    ctx.audio?.playUiTick?.('seg');
    flyToCameraPreset('kali-code');
  });

  ctx.onAnalysisStateChange = (st) => {
    const isActive = Boolean(st?.activeLensId);
    setLensSegUI?.(isActive ? 1 : 0);

    if (lensPanelEl) {
      if (isActive) {
        lensPanelEl.hidden = false;
        if (!_panelWasVisible && !REDUCED) {
          animate(lensPanelEl, { opacity: [0, 1], y: [-6, 0] }, springUI);
        }
        _panelWasVisible = true;
      } else {
        lensPanelEl.hidden = true;
        _panelWasVisible = false;
      }
    }

    if (isActive && st.meta) {
      const unit = st.meta.unit || 'm';
      if (lensTitleEl) lensTitleEl.textContent = 'Genangan Kali Code (Q50)';
      if (lensAffEl) lensAffEl.textContent = (st.summary?.affectedCount ?? 0).toLocaleString('id-ID');
      if (lensCritEl) lensCritEl.textContent = (st.summary?.criticalCount ?? 0).toLocaleString('id-ID');
      if (lensThreshEl) {
        if (Number.isFinite(st.meta.maxThreshold)) lensThreshEl.max = String(st.meta.maxThreshold);
        lensThreshEl.value = String(st.summary?.threshold ?? 0);
      }
      if (lensThreshValEl) {
        lensThreshValEl.textContent = `≥ ${(st.summary?.threshold ?? 0).toFixed(1)} ${unit}`;
      }
      if (_renderedLegendLensId !== st.activeLensId) {
        _renderedLegendLensId = st.activeLensId;
        const pal = st.palette || [];
        const lbls = st.labels || [];
        if (lensRampEl && pal.length >= 2) {
          lensRampEl.style.background = `linear-gradient(90deg, ${pal.join(', ')})`;
        }
        if (lensLegendEl) {
          lensLegendEl.textContent = '';
          for (let i = 0; i < pal.length; i++) {
            const item = document.createElement('span');
            item.className = 'lp-sw';
            const sw = document.createElement('i');
            sw.style.backgroundColor = pal[i];
            const tx = document.createElement('span');
            tx.textContent = lbls[i] || `Kelas ${i}`;
            item.append(sw, tx);
            lensLegendEl.appendChild(item);
          }
        }
      }
    }

    _lblKey = '';
    if (!isActive && !HOVER_ON) {
      setHover(-1);
      unpin();
      setOutline(-1);
    } else if (ctx.state.tipF >= 0) {
      const curTipF = ctx.state.tipF;
      ctx.state.tipF = -2;
      showTip(curTipF);
    }
  };
}
window.__kartascopeJump = window.__jaksimJump = (x, z, zoom, yaw, proj = 0, hour = null) => {
  CAM.goal.x = CAM.cur.x = x;
  CAM.goal.z = CAM.cur.z = z;
  if (Number.isFinite(zoom)) CAM.goal.zoom = CAM.cur.zoom = zoom;
  if (Number.isFinite(yaw)) CAM.goal.yaw = CAM.cur.yaw = yaw;
  setProj(proj ? 1 : 0);
  CAM.cur.proj = CAM.projLin = CAM.goal.proj;
  CAM.vel.proj = 0;
  if (hour !== null && Number.isFinite(hour)) {
    ENV.realtime = false;
    ENV.hour = hour;
    timeEl.value = hour;
    CITY_SCHED.update(ENV.hour);
  }
  clampT();
  applyCamera();
  return { x: CAM.cur.x, z: CAM.cur.z, zoom: CAM.cur.zoom, yaw: CAM.cur.yaw, hour: ENV.hour };
};
let _wireMat = null;
window.__kartascopeRenderMode = window.__jaksimRenderMode = (mode = 'normal') => {
  if (mode === 'clay') {
    GRAY.on = true; WIRE.on = false;
  } else if (mode === 'wireframe') {
    GRAY.on = false; WIRE.on = true;
  } else if (mode === 'clay_wire') {
    GRAY.on = true; WIRE.on = true;
  } else {
    GRAY.on = false; WIRE.on = false;
  }
  _applyQaOverride();
  _syncQaHud(false);
  return mode;
};
const _applyHashCam = () => {
  const raw = (location.hash || '').replace(/^#/, '');
  if (!raw) return;
  const hp = new URLSearchParams(raw);
  const camH = hp.get('cam');
  const tH = hp.get('t');
  const modeH = hp.get('mode');
  if (modeH) window.__jaksimRenderMode(modeH);
  const hourVal = tH !== null && Number.isFinite(+tH) ? +tH : null;
  if (camH) {
    const p = camH.split(',').map(Number);
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      window.__jaksimJump(p[0], p[1], Number.isFinite(p[2]) ? p[2] : CAM.cur.zoom, Number.isFinite(p[3]) ? p[3] : CAM.cur.yaw, p[4] === 1 ? 1 : 0, hourVal);
    }
  } else if (hourVal !== null) {
    window.__jaksimJump(CAM.cur.x, CAM.cur.z, CAM.cur.zoom, CAM.cur.yaw, CAM.cur.proj > 0.5 ? 1 : 0, hourVal);
  }
};
addEventListener('hashchange', _applyHashCam);
_applyHashCam();

  initInfoModal(ctx);
  initQualityGuard(ctx);

  Object.assign(ctx, {
    CAM, CEL, D, MOUSE, OL, PITCH, _tgtV, applyCamera, clockEl, drawMini, fmt, focus, groundAt, groundPlane, ndc, phaseEl, phaseOf, project, ptrs, ray, rebuildPickIndex, resolveHover, setCel, setOutline, setProj, showTip, stepOutline, timeEl, tip, tipwrap, toggleCel, toggleGray, toggleWireframe, unpin, updateHUD, updateLabels, updatePhaseUI, viewH
  });
}
