import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createExtraArchGeometries, EXTRA_LODC, EXTRA_ROOF_UNITS, EXTRA_MAT_KIND,
} from './arch-primitives.js';
const BRAND_COLS = 1;
const BRAND_ROWS = 1;
function buildFallbackBrandAtlas() {
  const tex = new THREE.DataTexture(new Uint8Array([220, 220, 215, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
import { loadParcelAssets } from './parcel-loader.js';
import { createSiteSurfaceMaterial } from './site-surface-mat.js';
import {
  preparePrimitiveTemplates, CellGeometryBuilder, PlaceStreamer,
} from './place-streamer.js';
import {
  emitBuildingMacro, emitBuildingDetail,
} from './place-emitter.js';
import { localBox, tubeBetween } from '../arch/tectonic-kernel.js';

export function initFacadeModules(ctx) {
  const {
    GPU, Qd, REC, T3, areaR, centroid, colorize, inRing, patch, renderer, rep, scene,
  } = ctx;
  const MODS = [], BEACON = { m: null };

  // Start loading precompiled parcel metadata & site trim sheet immediately in parallel with boot!
  const parcelAssetsPromise = loadParcelAssets(import.meta.env?.BASE_URL || './');
  ctx.PARCEL_ASSETS_PROMISE = parcelAssetsPromise;
  parcelAssetsPromise.then(pa => { if (pa?.store && !ctx.PARCEL_STORE) ctx.PARCEL_STORE = pa.store; }).catch(() => {});

  /* Guard tambahan pada sanitizeGeometry agar atribut aInfo & aFloor bebas NaN tanpa mengubah src/core/math.js */
  if (typeof ctx.sanitizeGeometry === 'function' && !ctx.sanitizeGeometry._aInfoGuarded) {
    const _origSanitize = ctx.sanitizeGeometry;
    const _wrappedSanitize = g => {
      const out = _origSanitize(g);
      if (g && g.attributes) {
        const aInfo = g.attributes.aInfo;
        if (aInfo && aInfo.array) {
          let fixed = false;
          const arr = aInfo.array;
          for (let i = 0; i < arr.length; i++) { if (!Number.isFinite(arr[i])) { arr[i] = 0; fixed = true; } }
          if (fixed) aInfo.needsUpdate = true;
        }
        const aFloor = g.attributes.aFloor;
        if (aFloor && aFloor.array) {
          let fixed = false;
          const arr = aFloor.array;
          for (let i = 0; i < arr.length; i++) { if (!Number.isFinite(arr[i]) || arr[i] <= 0) { arr[i] = 3.5; fixed = true; } }
          if (fixed) aFloor.needsUpdate = true;
        }
      }
      return out;
    };
    _wrappedSanitize._aInfoGuarded = true;
    ctx.sanitizeGeometry = _wrappedSanitize;
  }

  let _fallbackRG = null;
  function makeFallbackRoadNear() {
    if (!_fallbackRG) {
      _fallbackRG = new Map();
      const RC = 16;
      for (const rd of REC.r) {
        if (!rd.p || rd.p.length < 4 || rd.y || rd.underpass) continue;
        const w = (rd.w || 4) * 0.5;
        for (let i = 0; i + 3 < rd.p.length; i += 2) {
          const ax = rd.p[i] * Qd, az = rd.p[i + 1] * Qd, bx2 = rd.p[i + 2] * Qd, bz = rd.p[i + 3] * Qd;
          const sg = [ax, az, bx2, bz, w];
          for (let x = Math.floor((Math.min(ax, bx2) - w) / RC); x <= Math.floor((Math.max(ax, bx2) + w) / RC); x++) {
            for (let z = Math.floor((Math.min(az, bz) - w) / RC); z <= Math.floor((Math.max(az, bz) + w) / RC); z++) {
              const k = x + ',' + z;
              let arr = _fallbackRG.get(k);
              if (!arr) { arr = []; _fallbackRG.set(k, arr); }
              arr.push(sg);
            }
          }
        }
      }
    }
    const RC = 16;
    return (x, z, m) => {
      let best = 1e9;
      for (let gx = Math.floor((x - m) / RC); gx <= Math.floor((x + m) / RC); gx++) {
        for (let gz = Math.floor((z - m) / RC); gz <= Math.floor((z + m) / RC); gz++) {
          const arr = _fallbackRG.get(gx + ',' + gz);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const [ax, az, bx2, bz, w] = arr[i];
            const dx = bx2 - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
            const tt = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
            const d = Math.hypot(x - ax - dx * tt, z - az - dz * tt) - w;
            if (d < best) best = d;
          }
        }
      }
      return best;
    };
  }

  async function buildModules(LIST = ctx.MODB) {
    const t0 = performance.now();
    const tick0 = ctx.tick0 || (() => Promise.resolve());
    const parcelAssets = await parcelAssetsPromise;
    const parcelStore = parcelAssets?.store || null;
    ctx.PARCEL_STORE = parcelStore;

    // Keep lightweight lazy road spatial lookup for synthetic infill buildings (`syn_*`) absent from parcels.bin.gz
    let _roadNearFn = null;
    const roadNear = (x, z, m = 20) => {
      if (!_roadNearFn) _roadNearFn = makeFallbackRoadNear();
      return _roadNearFn(x, z, m);
    };

    /* ---- Unit geometries (normalized non-indexed vertex-colored templates, baked once into flat Float32Arrays!) ---- */
    const bx = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z); g.deleteAttribute('uv'); return g.toNonIndexed(); };
    const white = g => colorize(g, () => [1, 1, 1]), mg = parts => white(mergeGeometries(parts));
    const UG = {
      box: white(bx(1, 1, 1, 0, 0.5, 0.5)),
      rbox: white(bx(1, 1, 1, 0, 0.5, 0)),
      heli: mergeGeometries([
        colorize((() => { const g = new THREE.CylinderGeometry(0.5, 0.5, 0.16, 18).translate(0, 0.08, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), () => [0.22, 0.24, 0.26]),
        colorize((() => { const g = new THREE.TorusGeometry(0.41, 0.025, 5, 20).rotateX(Math.PI / 2).translate(0, 0.17, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), () => [0.95, 0.78, 0.14]),
        ...[-0.14, 0.14].map(x => colorize(bx(0.065, 0.03, 0.36, x, 0.175, 0), () => [0.95, 0.95, 0.92])),
        colorize(bx(0.215, 0.03, 0.065, 0, 0.175, 0), () => [0.95, 0.95, 0.92]),
      ]),
      frame: mg([bx(1.08, 0.09, 1.4, 0, 0.0, 0.7), bx(1.02, 0.08, 0.85, 0, 0.96, 0.42)]),
      /* Tectonic cantilevered balcony: structural floor slab + drip lip + recessed low kick-wall + side returns + open stanchion handrail! */
      balc: mergeGeometries([
        white(mergeGeometries([
          bx(1.02, 0.16, 1.22, 0, 0.08, 0.61),         // structural cantilevered floor slab
          bx(1.04, 0.05, 0.14, 0, 0.02, 1.15),         // underside rain drip edge
          bx(1.00, 0.44, 0.07, 0, 0.38, 1.16),         // solid lower kick-parapet
          bx(0.06, 0.88, 1.16, -0.49, 0.60, 0.60),     // left structural cheek return
          bx(0.06, 0.88, 1.16,  0.49, 0.60, 0.60),     // right structural cheek return
        ])),
        colorize(mergeGeometries([
          bx(1.00, 0.055, 0.06, 0, 1.02, 1.16),        // top metal handrail bar
          bx(1.00, 0.035, 0.04, 0, 0.80, 1.16),        // intermediate rail bar
          bx(0.035, 0.44, 0.04, -0.25, 0.82, 1.16),    // left stanchion
          bx(0.035, 0.44, 0.04,  0.00, 0.82, 1.16),    // mid stanchion
          bx(0.035, 0.44, 0.04,  0.25, 0.82, 1.16),    // right stanchion
        ]), () => [0.22, 0.24, 0.27]),
      ]),
      /* Tectonic AC outdoor condenser: twin L-shaped steel wall brackets + compressor housing + dark recessed fan grille + copper pipe stub! */
      ac: mergeGeometries([
        white(bx(0.80, 0.56, 0.30, 0, 0.32, 0.22)),
        colorize(mergeGeometries([
          bx(0.05, 0.44, 0.04, -0.32, 0.10, 0.02),     // left wall-anchor vertical leg
          bx(0.05, 0.44, 0.04,  0.32, 0.10, 0.02),     // right wall-anchor vertical leg
          bx(0.05, 0.05, 0.38, -0.32, 0.02, 0.19),     // left horizontal L-bracket arm
          bx(0.05, 0.05, 0.38,  0.32, 0.02, 0.19),     // right horizontal L-bracket arm
          bx(0.42, 0.42, 0.04, -0.14, 0.32, 0.37),     // recessed dark fan intake grille
          bx(0.06, 0.14, 0.10,  0.42, 0.20, 0.06),     // insulated refrigerant pipe elbow into wall
        ]), () => [0.20, 0.22, 0.25]),
      ]),
      /* Tectonic anchored awning: wall mounting ledger + sloped canopy + underside front bar + twin wall-hinge diagonal struts & side rafters strictly beneath fabric */
      awn: (() => {
        const theta = 0.30;
        const slope = localBox(1.0, 0.055, 1.02, 0, -0.51 * Math.sin(theta), 0.02 + 0.51 * Math.cos(theta), theta).toNonIndexed();
        const valance = localBox(1.0, 0.22, 0.04, 0, -0.41, 0.975).toNonIndexed();
        const fabric = white(mergeGeometries([slope, valance]));
        const frameParts = [
          localBox(1.02, 0.11, 0.06, 0, 0.01, 0.03),       // wall ledger beam embedded at wall face
          localBox(0.98, 0.032, 0.032, 0, -0.335, 0.945),  // outer underside awning bar
          localBox(0.06, 0.10, 0.04, -0.465, -0.56, 0.02), // left wall hinge plate
          localBox(0.06, 0.10, 0.04,  0.465, -0.56, 0.02), // right wall hinge plate
          tubeBetween([-0.465, -0.56, 0.02], [-0.465, -0.335, 0.945], 0.018, 6), // left diagonal support arm underneath fabric
          tubeBetween([ 0.465, -0.56, 0.02], [ 0.465, -0.335, 0.945], 0.018, 6), // right diagonal support arm underneath fabric
          tubeBetween([-0.465, -0.048, 0.03], [-0.465, -0.335, 0.945], 0.015, 6), // left underside rafter rail
          tubeBetween([ 0.465, -0.048, 0.03], [ 0.465, -0.335, 0.945], 0.015, 6), // right underside rafter rail
        ].map(g => g.toNonIndexed());
        const steel = colorize(mergeGeometries(frameParts), () => [0.24, 0.26, 0.30]);
        return mergeGeometries([fabric, steel]);
      })(),
      col: mg([(() => { const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 5).translate(0, 0.5, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })()]),
      roll: mg([bx(1, 1, 0.05, 0, 0.5, 0.025), bx(1.04, 0.12, 0.24, 0, 1.0, 0.12)]),
      /* Tectonic recessed window opening: projecting drip sill + top lintel + full left/right jamb returns + central mullion + recessed dark glass! */
      win: mergeGeometries([
        colorize((() => { const g = new THREE.PlaneGeometry(0.92, 0.92).translate(0, 0.5, 0.032); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), () => [0.02, 0.04, 0.08]),
        white(mergeGeometries([
          bx(1.06, 0.075, 0.14, 0, 0.965, 0.070),   // top lintel header
          bx(1.10, 0.075, 0.18, 0, 0.015, 0.090),   // projecting drip sill
          bx(0.065, 0.96, 0.13, -0.49, 0.50, 0.065),// left recessed jamb return
          bx(0.065, 0.96, 0.13,  0.49, 0.50, 0.065),// right recessed jamb return
          bx(0.040, 0.92, 0.06,  0.00, 0.50, 0.055),// central vertical sash mullion
        ])),
      ]),
      grille: mg([bx(1, 0.04, 0.03, 0, 0.96, 0.015), bx(0.035, 1, 0.03, 0, 0.5, 0.015)]),
      corn: (() => {
        const sh = new THREE.Shape();
        sh.moveTo(0, 0); sh.lineTo(0.06, 0); sh.bezierCurveTo(0.2, 0.02, 0.12, 0.16, 0.26, 0.2); sh.lineTo(0.3, 0.2); sh.lineTo(0.3, 0.27); sh.lineTo(0, 0.27); sh.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 1 }).rotateY(-Math.PI / 2).translate(0.5, 0, 0);
        g.deleteAttribute('uv'); return white(g.toNonIndexed());
      })(),
      blade: mg([bx(0.1, 1, 0.85, 0, 0.5, 0.55), bx(0.04, 0.05, 0.2, 0, 0.9, 0.1), bx(0.04, 0.05, 0.2, 0, 0.1, 0.1)]),
      dish: mg([new THREE.LatheGeometry([0, 0.16, 0.32, 0.45].map(r => new THREE.Vector2(r, r * r * 0.9)), 8).rotateX(-1.0).translate(0, 1.1, 0.25).toNonIndexed(), bx(0.04, 1.0, 0.04, 0, 0.5, 0), bx(0.03, 0.03, 0.45, 0, 1.0, 0.25), bx(0.3, 0.04, 0.3, 0, 0.02, 0)].map(g => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); g.computeVertexNormals(); return g; })),
      stand: mg([...[[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]].map(([x, z]) => bx(0.06, 1, 0.06, x, 0.5, z)), bx(0.9, 0.04, 0.9, 0, 0.98, 0), ...[0.35, 0.7].flatMap(y => [bx(0.9, 0.03, 0.03, 0, y, -0.42), bx(0.9, 0.03, 0.03, 0, y, 0.42), bx(0.03, 0.03, 0.9, -0.42, y, 0), bx(0.03, 0.03, 0.9, 0.42, y, 0)])]),
      pot: mergeGeometries([
        colorize((() => { const g = new THREE.CylinderGeometry(0.17, 0.12, 0.3, 6).translate(0, 0.15, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), () => [0.62, 0.32, 0.2]),
        colorize((() => { const g = new THREE.IcosahedronGeometry(0.26, 0).scale(1, 1.3, 1).translate(0, 0.55, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), () => [0.22, 0.48, 0.2]),
      ]),
      cloth: mergeGeometries([
        white(mergeGeometries([bx(0.05, 1.9, 0.05, -0.5, 0.95, 0), bx(0.05, 1.9, 0.05, 0.5, 0.95, 0), bx(1, 0.015, 0.015, 0, 1.82, 0)])),
        ...[[0.85, 0.2, 0.2], [0.2, 0.4, 0.8], [0.95, 0.9, 0.85], [0.95, 0.75, 0.2], [0.3, 0.65, 0.4], [0.8, 0.45, 0.7]].map((c, k) => colorize(bx(0.11, 0.42 + (k % 3) * 0.12, 0.012, -0.38 + k * 0.15, 1.8 - (0.42 + (k % 3) * 0.12) / 2, 0), () => c)),
      ]),
      tank: mg([(() => { const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 7).translate(0, 0.5, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })(), (() => { const g = new THREE.SphereGeometry(0.5, 7, 3, 0, 6.283, 0, 1.0).scale(1, 0.35, 1).translate(0, 0.86, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); })()]),
      ...createExtraArchGeometries(),
    };

    const LODC = {
      rbox:    [0.52, 420, false, 1],
      heli:    [0,    840, false, 0],
      tank:    [0.55, 420, false, 1],
      col:     [0.55, 420, false, 1],
      box:     [0.54, 420, false, 1],
      corn:    [0.82, 420, false, 1],
      balc:    [0.72, 420, false, 1],
      awn:     [0.85, 420, false, 1],
      blade:   [0.88, 420, false, 1],
      win:     [0.82, 420, false, 1],
      roll:    [0.82, 420, false, 1],
      stand:   [0.95, 420, false, 1],
      dish:    [1.20, 420, false, 1],
      ac:      [0.95, 420, false, 1],
      frame:   [0.95, 420, false, 1],
      cloth:   [1.05, 420, false, 1],
      pot:     [1.05, 420, false, 1],
      grille:  [1.05, 420, false, 1],
      ...EXTRA_LODC(GPU),
    };
    const ROOF_UNITS = new Set(['rbox', 'heli', 'col', 'tank', 'stand', 'dish', 'pot', 'cloth', ...EXTRA_ROOF_UNITS]);
    const MAT_KIND_OF = {
      box: 'conc', rbox: 'conc', heli: 'prop', col: 'conc', balc: 'conc', corn: 'conc', frame: 'conc',
      ac: 'metal', awn: 'metal', roll: 'metal', grille: 'metal', blade: 'metal', dish: 'metal', stand: 'metal', tank: 'metal',
      win: 'win', pot: 'prop', cloth: 'prop',
      ...EXTRA_MAT_KIND,
    };

    const PRE = preparePrimitiveTemplates(UG, LODC, ROOF_UNITS, MAT_KIND_OF, GPU);
    for (const u in UG) UG[u].dispose();

    /* Shared Nyquist fade + aMatRole forwarding supporting BOTH InstancedMesh AND merged BufferGeometry (world anchor aOrigin)! */
    const modFadeV = sh => {
      sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec2 aModFade;\nattribute float aMatRole;\n#ifndef USE_INSTANCING\nattribute vec3 aOrigin;\n#endif\nvarying vec3 vModWN;\nvarying float vMatRole;');
      if (sh.vertexShader.includes('#include <beginnormal_vertex>')) {
        sh.vertexShader = rep(sh.vertexShader, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec3 _mn0 = objectNormal;
          #ifdef USE_INSTANCING
          _mn0 = mat3(instanceMatrix) * _mn0;
          #endif
          _mn0 = mat3(modelMatrix) * _mn0;
          vModWN = dot(_mn0, _mn0) > 1e-8 ? normalize(_mn0) : vec3(0.0, 1.0, 0.0);`);
      }
      sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
        vMatRole = aMatRole;
        float _modF = 1.0;
        bool _modCulled = false;
        #ifdef USE_INSTANCING
        float _modMinZ = aModFade.x;
        #else
        float _modMinZ = aModFade.x * 2.55;
        vec3 _modOrigW = aOrigin * 0.25;
        #endif
        if (_modMinZ > 0.05) {
          float _mf = smoothstep(_modMinZ * 0.82, _modMinZ * 1.45, uPpm);
          #ifdef USE_INSTANCING
          vec2 _iXZ = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
          _mf *= smoothstep(uCullR * 1.04, uCullR * 0.78, length(_iXZ - uCamXZ));
          #else
          vec2 _iXZ = (modelMatrix * vec4(_modOrigW, 1.0)).xz;
          _mf *= smoothstep(uCullR * 1.04, uCullR * 0.76, length(_iXZ - uCamXZ));
          #endif
          _modF = _mf;
          _modCulled = (_mf < 0.03);
          if (_mf < 0.999) {
            #ifdef USE_INSTANCING
            if (aModFade.y > 0.5) {
              transformed *= _mf;
            } else {
              float _zAnchor = min(transformed.z, 0.02);
              transformed.z = mix(_zAnchor, transformed.z, _mf);
              float _xyf = smoothstep(0.0, 0.45, _mf);
              transformed.x *= _xyf;
              transformed.y = mix(0.5, transformed.y, _xyf);
            }
            #else
            transformed = mix(_modOrigW, transformed, _mf);
            #endif
          }
        }`);
      sh.vertexShader = rep(sh.vertexShader, '#include <logdepthbuf_vertex>', `if (_modCulled) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
        #include <logdepthbuf_vertex>`);
    };

    const modBiasV = (sh, m) => {
      sh.vertexShader = rep(sh.vertexShader, '#include <fog_vertex>', `if (!_modCulled) { vec4 _mvB = mvPosition;
        _mvB.xyz += (isPerspectiveMatrix(projectionMatrix) ? normalize(-_mvB.xyz) : vec3(0.0, 0.0, 1.0)) * ${m.toFixed(3)};
        vec4 _cB = projectionMatrix * _mvB; gl_Position.z = _cB.z / _cB.w * gl_Position.w; }
        #include <fog_vertex>`);
    };

    /* Shared 8-role aMatRole PBR shader patch for merged static cell buckets (`matConc`, `matMetal`, `matProp`).
       Roles: 0=CONCRETE, 1=PLASTER, 2=WOOD, 3=BRUSHED_METAL, 4=PAINTED_STEEL, 5=FABRIC_RUBBER, 6=CERAMIC_TILE, 7=ARCH_GLASS.
       Uses dominant-axis wall projection (fixes 45-degree UV collapse) and opt-out `hasArchPBR = true` (zero double far-roughness!). */
    const patchArchRoleMat = (sh, biasM) => {
      modFadeV(sh);
      modBiasV(sh, biasM);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vModWN;\nvarying float vMatRole;');
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        vec3 _wnR = dot(vModWN, vModWN) > 1e-8 ? normalize(vModWN) : vec3(0.0, 1.0, 0.0);
        float _isHoriz = smoothstep(0.65, 0.88, abs(_wnR.y));
        float _wallU = abs(_wnR.x) > abs(_wnR.z) ? vWPos.z : vWPos.x;
        vec2 wuvM = mix(vec2(_wallU, vWPos.y), vWPos.xz, _isHoriz);
        float _wFw = max(fwidth(wuvM.x), fwidth(wuvM.y));
        float closeM = smoothstep(1.6, 6.5, uZoom);
        float detM = smoothstep(0.55, 1.55, uPpm);
        float _wetM = wetAt(vWPos.xz);
        vec4 mp1 = texture2D(uWallPBR, wuvM * 0.24);
        vec4 mp2 = texture2D(uWallPBR, wuvM * 1.35);
        float mBev = archBevelMask(_wnR, uZoom);
        int _role = int(floor(clamp(vMatRole, 0.0, 1.0) * 7.0 + 0.5));
        float _rBump = 0.0;
        float _rBumpK = 0.0;
        float _rRough = 0.84;
        float _rMetal = 0.02;
        float _rGlassSpec = 0.0;
        if (_role == 0) {
          /* 0 = CONCRETE: rough micro-grain, contact AO, tropical grime, wet darkening */
          float mAO = mix(0.76, 1.0, 1.0 - exp(-max(vWPos.y, 0.0) / 4.2)) * mix(1.0, mp1.b * 0.65 + mp2.b * 0.35, (0.38 + 0.48 * closeM) * detM);
          float mGrime = smoothstep(0.50, 0.88, fbm(wuvM * 0.14)) * 0.18 * detM;
          float mR = mix(mp1.a, mp2.a, 0.45 * closeM);
          diffuseColor.rgb *= 0.94 * mAO * (1.0 - mGrime) * (1.0 - 0.24 * _wetM) * (1.0 + 0.06 * mBev * (1.0 - uCel));
          _rBump = mp1.r * 0.50 + mp2.g * (0.25 + 0.45 * closeM);
          _rBumpK = 0.040;
          _rRough = mix(mix(0.78, 0.94, mR), 0.30, _wetM * 0.68);
          _rMetal = 0.02;
        } else if (_role == 1) {
          /* 1 = PLASTER: smooth painted stucco, soft trowel relief, gentler grime */
          float pAO = mix(0.84, 1.0, 1.0 - exp(-max(vWPos.y, 0.0) / 4.2)) * mix(1.0, 0.92 + 0.08 * mp2.b, detM);
          float pGrime = smoothstep(0.56, 0.90, fbm(wuvM * 0.16)) * 0.11 * detM;
          diffuseColor.rgb *= 0.97 * pAO * (1.0 - pGrime) * (1.0 - 0.18 * _wetM) * (1.0 + 0.04 * mBev * (1.0 - uCel));
          _rBump = mp2.g * (0.22 + 0.30 * closeM);
          _rBumpK = 0.020;
          _rRough = mix(mix(0.58, 0.74, mp2.a), 0.28, _wetM * 0.60);
          _rMetal = 0.02;
        } else if (_role == 2) {
          /* 2 = WOOD: warm anisotropic teak/cedar grain modulation + satin roughness */
          vec2 wGrainUv = mix(vec2(_wallU * 0.55, vWPos.y * 4.8), vec2(vWPos.x * 0.55, vWPos.z * 4.8), _isHoriz);
          float wFiber = fbm(wGrainUv) * 0.65 + vnoise(wGrainUv * vec2(1.8, 3.6)) * 0.35;
          float wRing = 0.5 + 0.5 * sin(wGrainUv.y * 2.4 + wFiber * 5.2);
          float wMod = mix(0.84, 1.08, wFiber * 0.60 + wRing * 0.40);
          diffuseColor.rgb *= mix(1.0, wMod, (0.55 + 0.45 * closeM) * detM) * vec3(1.02, 0.99, 0.95) * (1.0 - 0.22 * _wetM);
          _rBump = wFiber * 0.55 + wRing * 0.35;
          _rBumpK = 0.032;
          _rRough = mix(mix(0.46, 0.64, wFiber), 0.22, _wetM * 0.68);
          _rMetal = 0.02;
        } else if (_role == 3) {
          /* 3 = BRUSHED_METAL: high metalness & crisp directional brushed specular */
          float bStreak = vnoise(vec2(wuvM.x * 2.2, wuvM.y * 14.0));
          diffuseColor.rgb *= mix(1.0, 0.93 + 0.12 * bStreak, detM) * (1.0 - 0.10 * _wetM);
          _rBump = bStreak * 0.38;
          _rBumpK = 0.018;
          _rRough = mix(mix(0.20, 0.34, bStreak), 0.14, _wetM * 0.55);
          _rMetal = 0.82;
        } else if (_role == 4) {
          /* 4 = PAINTED_STEEL: semi-gloss automotive/industrial finish + subtle weathering */
          float sWeath = smoothstep(0.58, 0.88, fbm(vWPos.xz * 0.35 + vWPos.y * 0.2)) * detM;
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.64, 0.52), sWeath * 0.20) * mix(1.0, 0.94 + 0.08 * mp1.b, detM) * (1.0 - 0.14 * _wetM);
          _rBump = mp1.g * (0.20 + 0.32 * closeM);
          _rBumpK = 0.024;
          _rRough = mix(mix(0.30, 0.44, mp1.a) + sWeath * 0.18, 0.18, _wetM * 0.65);
          _rMetal = 0.48;
        } else if (_role == 5) {
          /* 5 = FABRIC_RUBBER: matte high roughness, soft weave grain, zero plastic glare */
          float fWeave = vnoise(wuvM * 16.0) * 0.60 + vnoise(wuvM * 4.5) * 0.40;
          diffuseColor.rgb *= mix(1.0, 0.92 + 0.12 * fWeave, detM) * (1.0 - 0.24 * _wetM);
          _rBump = fWeave * 0.32;
          _rBumpK = 0.018;
          _rRough = mix(mix(0.86, 0.96, fWeave), 0.62, _wetM * 0.50);
          _rMetal = 0.0;
        } else if (_role == 6) {
          /* 6 = CERAMIC_TILE: crisp Nyquist-AA tile joint grid + glossy wet sheen */
          vec2 tGrid = wuvM / 0.32;
          vec2 tFr = fract(tGrid);
          float tFw = max(_wFw / 0.32, 1e-4);
          float tEdge = min(min(tFr.x, 1.0 - tFr.x), min(tFr.y, 1.0 - tFr.y));
          float tGrout = (1.0 - smoothstep(0.025, 0.065 + tFw, tEdge)) * (1.0 - smoothstep(0.14, 0.38, tFw)) * detM;
          float tVar = mix(1.0, 0.95 + 0.10 * hash12(floor(tGrid)), detM);
          diffuseColor.rgb = mix(diffuseColor.rgb * tVar, diffuseColor.rgb * 0.56, tGrout) * (1.0 - 0.14 * _wetM);
          _rBump = (1.0 - tGrout) * 0.65 + mp2.g * 0.12;
          _rBumpK = 0.030;
          _rRough = mix(mix(mix(0.26, 0.38, mp2.a), 0.84, tGrout), 0.10, _wetM * 0.80 * (1.0 - tGrout * 0.5));
          _rMetal = 0.04;
        } else {
          /* 7 = ARCH_GLASS: deep reflective architectural glass tint + rain wetness reflection */
          diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.42, 0.52, 0.64), vec3(0.028, 0.048, 0.076), 0.45) * (1.0 - 0.08 * _wetM);
          _rBump = 0.0;
          _rBumpK = 0.0;
          _rRough = mix(0.08, 0.04, _wetM * 0.68);
          _rMetal = 0.12;
          _rGlassSpec = 1.0 + _wetM * 0.25;
        }`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float bkM = _rBumpK * (0.35 + 0.65 * closeM) * smoothstep(0.65, 1.65, uZoom) * (1.0 - smoothstep(0.04, 0.22, _wFw));
          vec2 dBM = clamp(vec2(dFdx(_rBump), dFdy(_rBump)), vec2(-0.16), vec2(0.16));
          if (bkM > 0.0005) normal = bumpN(-vViewPosition, normal, dBM * bkM * 14.0, faceDirection); }`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float _farR = 1.0 - smoothstep(0.45, 1.45, uPpm);
        float _farFloor = _role == 5 ? 0.88 : (_role == 3 || _role == 4 ? 0.54 : (_role == 7 ? 0.38 : 0.82));
        roughnessFactor = mix(_rRough, max(_rRough, _farFloor), _farR * 0.72);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = _rMetal;`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( RE_IndirectSpecular )
        if (_rGlassSpec > 0.01) {
          float _ndvR = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
          float _frR = 0.10 + 0.90 * pow(1.0 - _ndvR, 3.0);
          float _zR = smoothstep(0.45, 1.15, uZoom);
          radiance *= clamp(1.0 + _rGlassSpec * (0.28 + 0.82 * _frR) * (0.30 + 0.70 * _zR) * skyOccAt(vWPos.xz), 1.0, 1.82);
        }
        #endif`);
    };

    const mkArchMat = (opts, key, fn) => {
      const m = new THREE.MeshStandardMaterial(opts);
      m.userData.hasArchPBR = true; // Opt out of _uniArch (prevents wet darkening on glowing interiors, formwork on props & double far-roughness boost!)
      return patch(m, key, fn);
    };

    /* Strict tightened monotonic depth hierarchy (deltas <= 1.2 cm from conc so recessed metal/signs NEVER bleed through thin concrete piers!):
       BRAND (-5.4/0.030m) > prop (-4.8/0.029m) > metal (-4.2/0.026m) > win/shopWin (-3.6/0.022m) > conc (-3.0/0.018m) > siteSurf (-2.0/0.010m) > REAL_BLDG (+4) */
    const matConc = mkArchMat({ vertexColors: true, roughness: 0.84, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -3.0 }, 'archC', sh => {
      patchArchRoleMat(sh, 0.018);
    });

    const matMetal = mkArchMat({ vertexColors: true, roughness: 0.38, metalness: 0.46, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4.2 }, 'archM', sh => {
      patchArchRoleMat(sh, 0.026);
    });

    const matWin = mkArchMat({ vertexColors: true, roughness: 0.55, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -3.6 }, 'archW', sh => {
      modFadeV(sh);
      modBiasV(sh, 0.022);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vModWN;\nvarying float vMatRole;');
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        vec3 _wnW = dot(vModWN, vModWN) > 1e-8 ? normalize(vModWN) : vec3(0.0, 1.0, 0.0);
        float _wallUW = abs(_wnW.x) > abs(_wnW.z) ? vWPos.z : vWPos.x;
        vec2 wId = floor(vec2(_wallUW * 0.55, vWPos.y * 0.35));
        float _winLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float isG = 1.0 - smoothstep(0.026, 0.034, diffuseColor.r * 0.65 + _winLuma * 0.35);
        float _wetW = wetAt(vWPos.xz);
        vec3 _frameTint = isG > 0.5 ? vec3(0.16, 0.18, 0.21) : diffuseColor.rgb;
        vec3 _glassBase = mix(vec3(0.028, 0.046, 0.072), vec3(0.020, 0.036, 0.058), _wetW * 0.55);
        float _wPbrB = texture2D(uWallPBR, vec2(_wallUW, vWPos.y) * 0.8).b;
        vec3 _frameCol = diffuseColor.rgb * (0.92 + 0.12 * _wPbrB) * (1.0 - 0.18 * _wetW);
        diffuseColor.rgb = mix(_frameCol, _glassBase, isG);
        float _mFw = max(length(dFdx(vWPos)), length(dFdy(vWPos)));
        float _mAA = smoothstep(0.025, 0.14, _mFw);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(_glassBase, _frameTint * 0.90, 0.22), _mAA);
        isG = mix(isG, 0.78, _mAA);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float _farW = 1.0 - smoothstep(0.60, 1.55, uPpm);
        float _glassR = mix(mix(0.08, 0.035, _wetW * 0.72), 0.42, _farW);
        float _frameR = mix(0.56, 0.28, _wetW * 0.65);
        roughnessFactor = mix(_frameR, _glassR, isG);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(0.06, 0.10, isG);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( RE_IndirectSpecular )
        { float _ndvW = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
          float _frW = 0.10 + 0.90 * pow(1.0 - _ndvW, 3.0);
          float _zW = smoothstep(0.45, 1.15, uZoom);
          float _wetReflW = 1.0 + _wetW * 0.32;
          radiance *= clamp(1.0 + isG * (0.30 + 0.85 * _frW) * _wetReflW * (0.28 + 0.72 * _zW) * skyOccAt(vWPos.xz), 1.0, 1.85); }
        #endif`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float _hhW = uHour < 12.0 ? uHour + 24.0 : uHour;
          float _wR1 = hash12(wId * 3.17 + 1.3), _wR2 = hash12(wId * 7.1 + 2.9);
          float _wOn = 17.68 + _wR2 * 1.15, _wOff = 22.25 + _wR1 * 3.1;
          float _wEve = smoothstep(_wOn, _wOn + 0.08, _hhW) * (1.0 - smoothstep(_wOff, _wOff + 0.10, _hhW));
          float _wSub = step(0.68, _wR1) * smoothstep(28.35 + _wR2 * 0.5, 28.45 + _wR2 * 0.5, _hhW) * (1.0 - smoothstep(29.55, 29.85, _hhW));
          float _wDusk = max(uNight, smoothstep(17.55, 18.10, _hhW) * (1.0 - smoothstep(29.65, 30.05, _hhW)));
          float wLit = mix(step(0.38, _wR1) * max(_wEve, _wSub * 0.8), 0.48 * max(_wEve, _wSub * 0.5), _mAA) * _wDusk;
          vec3 wGlow = mix(mix(vec3(1.0, 0.72, 0.40), vec3(0.84, 0.93, 1.0), step(0.74, _wR2)), vec3(0.96, 0.78, 0.50), _mAA * 0.7);
          totalEmissiveRadiance += min(isG * mix(vec3(0.014, 0.018, 0.024), wGlow * 1.18, clamp(wLit, 0.0, 1.0)), vec3(1.12)); }`);
    });

    const matShopWin = mkArchMat({ vertexColors: true, roughness: 0.16, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -3.6 }, 'archSW', sh => {
      modFadeV(sh);
      modBiasV(sh, 0.022);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying vec3 vModWN;\nvarying float vMatRole;');
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        vec3 _wnSW = dot(vModWN, vModWN) > 1e-8 ? normalize(vModWN) : vec3(0.0, 1.0, 0.0);
        float _wallUSW = abs(_wnSW.x) > abs(_wnSW.z) ? vWPos.z : vWPos.x;
        float _wetSW = wetAt(vWPos.xz);
        float swMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float isPane = smoothstep(0.28, 0.42, swMax);
        vec3 paneCol = diffuseColor.rgb;
        float fy = fract(vWPos.y * 0.28);
        float shelfBand = 0.78 + 0.22 * smoothstep(0.15, 0.65, sin(vWPos.y * 5.2 + _wallUSW * 0.8));
        float decalMask = (1.0 - smoothstep(0.24, 0.34, fy)) * smoothstep(0.55, 0.80, swMax);
        vec3 interiorDay = paneCol * mix(0.36, 0.62, shelfBand);
        interiorDay = mix(interiorDay, paneCol * vec3(0.95, 0.86, 0.68) * 0.72, decalMask * 0.35);
        vec3 frameWet = diffuseColor.rgb * (1.0 - 0.16 * _wetSW);
        diffuseColor.rgb = mix(frameWet, interiorDay, isPane);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float _farSW = 1.0 - smoothstep(0.60, 1.55, uPpm);
        float _swGlassR = mix(mix(0.08, 0.035, _wetSW * 0.70), 0.36, _farSW);
        float _swFrameR = mix(0.54, 0.28, _wetSW * 0.60);
        roughnessFactor = mix(_swFrameR, _swGlassR, isPane);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( RE_IndirectSpecular )
        { float _ndvSW = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
          float _frSW = 0.12 + 0.88 * pow(1.0 - _ndvSW, 3.0);
          float _wetReflSW = 1.0 + _wetSW * 0.28;
          radiance *= clamp(1.0 + isPane * (0.28 + 0.82 * _frSW) * _wetReflSW * skyOccAt(vWPos.xz), 1.0, 1.82); }
        #endif`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float _hhS = uHour < 12.0 ? uHour + 24.0 : uHour;
          float _sH = hash12(floor(vWPos.xz / 8.5) * 2.7 + 4.1);
          float _sOn = 17.12 + _sH * 0.48;
          float _sOff = mix(21.65 + _sH * 1.25, 29.85, step(0.82, _sH));
          float _sGate = smoothstep(_sOn, _sOn + 0.07, _hhS) * (1.0 - smoothstep(_sOff, _sOff + 0.10, _hhS)) * max(uNight, smoothstep(17.08, 17.85, _hhS) * (1.0 - smoothstep(29.70, 30.10, _hhS)));
          float _swLuma = dot(paneCol, vec3(0.2126, 0.7152, 0.0722));
          float _swPeak = mix(1.06, 0.76, smoothstep(0.38, 0.82, _swLuma));
          totalEmissiveRadiance += min(isPane * paneCol * mix(0.04, _swPeak, _sGate) * shelfBand, vec3(1.08)); }`);
    });

    const matProp = mkArchMat({ vertexColors: true, roughness: 0.84, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4.8 }, 'archP', sh => {
      patchArchRoleMat(sh, 0.029);
    });

    const matSiteSurf = createSiteSurfaceMaterial(ctx, parcelAssets?.siteTrim || null);

    const bTex = buildFallbackBrandAtlas(renderer);
    ctx.resources?.markShared?.(bTex);
    const uStep = (1 / BRAND_COLS).toFixed(8), vStep = (1 / BRAND_ROWS).toFixed(8);
    const bMat = mkArchMat({ map: bTex, roughness: 0.30, metalness: 0.06, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -5.4 }, 'jktBrandSign', sh => {
      sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec2 aBrandCell;');
      sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
        float _bf = smoothstep(0.58, 1.08, uPpm);
        #ifdef USE_INSTANCING
        vec2 _bXZ = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
        _bf *= smoothstep(uCullR * 1.04, uCullR * 0.76, length(_bXZ - uCamXZ));
        #endif
        bool _modCulled = (_bf < 0.03);
        if (_modCulled) transformed = vec3(0.0);
        else transformed.xy *= _bf;`);
      sh.vertexShader = rep(sh.vertexShader, '#include <logdepthbuf_vertex>', `if (_modCulled) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
        #include <logdepthbuf_vertex>`);
      modBiasV(sh, 0.030);
      sh.vertexShader = rep(sh.vertexShader, '#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_MAP
        // Exact safe-interior UV crop matching 512x256 cell gutter (padX=16px -> [17..495]/512, padY=8px -> [9..247]/256):
        // zero border chopping AND zero mipmap bleed from neighboring atlas slots!
        vMapUv = vec2((0.0332 + vMapUv.x * 0.9336 + aBrandCell.x) * ${uStep}, (0.0352 + vMapUv.y * 0.9297 + aBrandCell.y) * ${vStep});
        #endif`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float _farBr = 1.0 - smoothstep(0.55, 1.45, uPpm);
        roughnessFactor = mix(mix(0.30, 0.14, wetAt(vWPos.xz) * 0.55), 0.52, _farBr * 0.65);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float luma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float nGain = mix(0.88, 0.44, smoothstep(0.32, 0.78, luma));
          totalEmissiveRadiance += min(diffuseColor.rgb * mix(0.12, nGain, smoothstep(0.06, 0.72, uNight)), vec3(0.96)); }`);
    });

    const mats = { conc: matConc, metal: matMetal, win: matWin, shopWin: matShopWin, prop: matProp, siteSurf: matSiteSurf };
    const brandCfg = { mat: bMat, cols: BRAND_COLS, rows: BRAND_ROWS };

    /* ========================================================================
       TIER A: PERMANENT MACRO OVERVIEW SILHOUETTES (840m super-cells, <80ms!)
       ======================================================================== */
    const MAST = [];
    const macroCells = new Map();
    const macroEnv = { ctx, areaR, centroid, inRing, MAST };
    const MACRO_CELL = 840;
    let macroCount = 0;

    let _mt0 = performance.now();
    for (let i = 0; i < LIST.length; i++) {
      if ((i & 4095) === 0 && performance.now() - _mt0 > 20) { await tick0(); _mt0 = performance.now(); }
      const B = LIST[i];
      const H = B.r.h;
      const isMacroCand = B.typ === 'stasiun' || B.typ === 'kanopi' || B.major || H >= 11;
      if (!isMacroCand) continue;
      const gx = Math.floor(B.c[0] / MACRO_CELL), gz = Math.floor(B.c[1] / MACRO_CELL);
      const k = gx + ',' + gz;
      let cell = macroCells.get(k);
      if (!cell) {
        cell = { gx, gz, builder: new CellGeometryBuilder(PRE) };
        macroCells.set(k, cell);
      }
      emitBuildingMacro(B, cell.builder, macroEnv);
      macroCount++;
    }

    const macroScope = ctx.resources?.createScope?.('placeMacro') || null;
    let macroMeshes = 0;
    for (const [k, cell] of macroCells) {
      const baked = cell.builder.bakeToGroup(mats, brandCfg, macroScope, {
        castShadow: true,
        receiveShadow: true,
        layer: 0,
        isMacro: true,
        cellName: `macro_${k}`,
      });
      const cx = (cell.gx + 0.5) * MACRO_CELL, cz = (cell.gz + 0.5) * MACRO_CELL;
      for (let ci = baked.group.children.length - 1; ci >= 0; ci--) {
        const m = baked.group.children[ci];
        baked.group.remove(m);
        m.userData = { minZ: 0, c: [cx, cz], cell: MACRO_CELL, unit: 'macro', cast: m.castShadow, bldgMod: LIST === ctx.MODB, castZ: 0, closeCast: false };
        scene.add(m);
        MODS.push(m);
        macroMeshes++;
      }
    }

    /* Aviation masts > 110m + red blinking beacons */
    if (MAST.length) {
      const M = new THREE.Matrix4();
      const mg2 = mergeGeometries([colorize(new THREE.CylinderGeometry(0.25, 0.45, 1, 6).translate(0, 0.5, 0).toNonIndexed(), () => [0.75, 0.76, 0.78])]);
      const mm = new THREE.InstancedMesh(mg2, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6 }), 'mast'), MAST.length);
      const bl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }), MAST.length);
      MAST.forEach(([x, y, z, h], i) => {
        mm.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)));
        bl.setMatrixAt(i, M.makeTranslation(x, y + h + 0.3, z));
      });
      mm.castShadow = mm.receiveShadow = true; mm.computeBoundingSphere(); bl.computeBoundingSphere();
      scene.add(mm, bl);
      BEACON.m = bl;
    }

    /* ========================================================================
       TIER B: LAZY 210m LRU STREAMING 6-LAYER PLACE ENGINE (0ms far boot!)
       ======================================================================== */
    const detailEnv = { ctx, areaR, centroid, inRing, parcelStore, roadNear };
    const streamer = new PlaceStreamer(ctx, {
      cellSize: 210,
      maxCells: T3(10, 14, 18),
      pre: PRE,
      mats,
      brandCfg,
      emitBuildingDetail: (B, bld) => emitBuildingDetail(B, bld, detailEnv),
    });
    streamer.indexBuildings(LIST);
    ctx.placeStreamer = streamer;
    window.__placeStreamer = streamer;

    MODS.counts = {
      macroBuildings: macroCount,
      macroMeshes,
      streamIndexedBuildings: LIST.length,
      streamCellsTotal: streamer.cells.size,
      parcelStoreLoaded: !!parcelStore,
      buildMs: Math.round(performance.now() - t0),
    };
  }

/* pecah InstancedMesh statis se-kota menjadi per petak, supaya frustum culling bekerja. Mengembalikan daftar mesh pengganti */
function chunkInstanced(im, cell = 840) { const g = new Map(), m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); p.setFromMatrixPosition(m); const k = Math.floor(p.x / cell) + ',' + Math.floor(p.z / cell); if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
  const out = []; for (const ids of g.values()) { const n = new THREE.InstancedMesh(im.geometry, im.material, ids.length);
    ids.forEach((i, j) => { im.getMatrixAt(i, m); n.setMatrixAt(j, m); if (im.instanceColor) { im.getColorAt(i, c); n.setColorAt(j, c); } });
    n.castShadow = im.castShadow; n.receiveShadow = im.receiveShadow; n.layers.mask = im.layers.mask; n.customDepthMaterial = im.customDepthMaterial; n.computeBoundingSphere(); scene.add(n); out.push(n); }
  scene.remove(im); return out; }
/* Zero-GC growable TypedArray geometry builder (replaces 7 boxed JS arrays -> cuts peak osmBuildings heap by >1.5 GB!) */
const _gbV1 = new THREE.Vector3(), _gbV2 = new THREE.Vector3(), _gbN = new THREE.Vector3();
class GB {
  constructor(initCap = 1024) {
    this._cap = initCap;
    this._cnt = 0;
    this.p = new Float32Array(initCap * 3);
    this.n = new Float32Array(initCap * 3);
    this.uv = new Float32Array(initCap * 2);
    this.t = new Float32Array(initCap * 3);
    this.i = new Float32Array(initCap * 4);
    this.f = new Float32Array(initCap);
    this.m = new Float32Array(initCap * 4);
    this.meta = [0, 0, -1, 0];
  }
  _grow(need) {
    let nc = this._cap * 2;
    while (nc < need) nc *= 2;
    const cp = (old, stride) => { const a = new Float32Array(nc * stride); a.set(old); return a; };
    this.p = cp(this.p, 3);
    this.n = cp(this.n, 3);
    this.uv = cp(this.uv, 2);
    this.t = cp(this.t, 3);
    this.i = cp(this.i, 4);
    this.f = cp(this.f, 1);
    this.m = cp(this.m, 4);
    this._cap = nc;
  }
  v(x, y, z, n, u, w, t, info, fl) {
    const idx = this._cnt++;
    if (idx >= this._cap) this._grow(idx + 1);
    const k3 = idx * 3, k2 = idx * 2, k4 = idx * 4, m = this.meta;
    this.p[k3] = x; this.p[k3 + 1] = y; this.p[k3 + 2] = z;
    this.n[k3] = n[0]; this.n[k3 + 1] = n[1]; this.n[k3 + 2] = n[2];
    this.uv[k2] = u; this.uv[k2 + 1] = w;
    this.t[k3] = t[0]; this.t[k3 + 1] = t[1]; this.t[k3 + 2] = t[2];
    this.i[k4] = info[0]; this.i[k4 + 1] = info[1]; this.i[k4 + 2] = info[2]; this.i[k4 + 3] = info[3];
    this.f[idx] = fl;
    this.m[k4] = m[0]; this.m[k4 + 1] = m[1]; this.m[k4 + 2] = m[2]; this.m[k4 + 3] = m[3];
  }
  walls(ring, y0, y1, info, fl) {
    let per = (info[0] * 37) % 11;
    const nv = ring.length * 6;
    if (this._cnt + nv > this._cap) this._grow(this._cnt + nv);
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.05) continue;
      const tx = dx / l, tz = dz / l, n = [tz, 0, -tx], t = [tx, 0, tz];
      const ax = a[0], az = a[1], bx = b[0], bz = b[1], p1 = per + l;
      this.v(ax, y0, az, n, per, y0, t, info, fl);
      this.v(ax, y1, az, n, per, y1, t, info, fl);
      this.v(bx, y1, bz, n, p1, y1, t, info, fl);
      this.v(ax, y0, az, n, per, y0, t, info, fl);
      this.v(bx, y1, bz, n, p1, y1, t, info, fl);
      this.v(bx, y0, bz, n, p1, y0, t, info, fl);
      per = p1;
    }
  }
  /* dinding parapet miring mulus mengikuti profil jalan jembatan (anti kotak anak tangga!) */
  slopedWall(a, b, ya0, ya1, yb0, yb1, w, info, fl) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.05) return;
    const tx = dx / l, tz = dz / l, nx = tz, nz = -tx, hw = w * 0.5, t = [tx, 0, tz];
    const ax1 = a[0] + nx * hw, az1 = a[1] + nz * hw, bx1 = b[0] + nx * hw, bz1 = b[1] + nz * hw;
    const ax2 = a[0] - nx * hw, az2 = a[1] - nz * hw, bx2 = b[0] - nx * hw, bz2 = b[1] - nz * hw;
    const quad4 = (p0, p1, p2, p3, n) => { for (const q of [p0, p1, p2, p0, p2, p3]) this.v(q[0], q[1], q[2], n, q[3], q[4], t, info, fl); };
    quad4([ax1, ya0, az1, 0, ya0], [ax1, ya1, az1, 0, ya1], [bx1, yb1, bz1, l, yb1], [bx1, yb0, bz1, l, yb0], [nx, 0, nz]);
    quad4([bx2, yb0, bz2, 0, yb0], [bx2, yb1, bz2, 0, yb1], [ax2, ya1, az2, l, ya1], [ax2, ya0, az2, l, ya0], [-nx, 0, -nz]);
    quad4([ax1, ya1, az1, 0, 0], [ax2, ya1, az2, 0, w], [bx2, yb1, bz2, l, w], [bx1, yb1, bz1, l, 0], [0, 1, 0]);
  }
  cap(rings, y, info, fl) {
    /* Fast path untuk atap 3 & 4 sudut konveks (~75% dari 96rb gedung Jakarta): nol alokasi Vector2 & nol ShapeUtils.triangulateShape! */
    const nU = [0, 1, 0], tU = [1, 0, 0];
    if (rings.length === 1) {
      const r0 = rings[0], n0 = r0.length;
      const emitTri = (pA, pB, pD) => {
        const flip = (pB[1] - pA[1]) * (pD[0] - pA[0]) - (pB[0] - pA[0]) * (pD[1] - pA[1]) < 0;
        this.v(pA[0], y, pA[1], nU, pA[0], pA[1], tU, info, fl);
        if (flip) {
          this.v(pD[0], y, pD[1], nU, pD[0], pD[1], tU, info, fl);
          this.v(pB[0], y, pB[1], nU, pB[0], pB[1], tU, info, fl);
        } else {
          this.v(pB[0], y, pB[1], nU, pB[0], pB[1], tU, info, fl);
          this.v(pD[0], y, pD[1], nU, pD[0], pD[1], tU, info, fl);
        }
      };
      if (n0 === 3) { emitTri(r0[0], r0[1], r0[2]); return; }
      if (n0 === 4) {
        const a = r0[0], b = r0[1], c = r0[2], d = r0[3];
        const s0 = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        const s1 = (c[0] - b[0]) * (d[1] - c[1]) - (c[1] - b[1]) * (d[0] - c[0]);
        const s2 = (d[0] - c[0]) * (a[1] - d[1]) - (d[1] - c[1]) * (a[0] - d[0]);
        const s3 = (a[0] - d[0]) * (b[1] - a[1]) - (a[1] - d[1]) * (b[0] - a[0]);
        if ((s0 >= 0 && s1 >= 0 && s2 >= 0 && s3 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0 && s3 <= 0)) {
          emitTri(a, b, c); emitTri(a, c, d); return;
        }
      }
    }
    const c = rings[0].map(p => new THREE.Vector2(p[0], p[1])), holes = rings.slice(1).map(r => r.map(p => new THREE.Vector2(p[0], p[1])));
    const all = c.concat(...holes), tris = THREE.ShapeUtils.triangulateShape(c, holes);
    for (let [a, b, d] of tris) { const A = all[a], Bp = all[b], D = all[d];
      if ((Bp.y - A.y) * (D.x - A.x) - (Bp.x - A.x) * (D.y - A.y) < 0) [b, d] = [d, b];
      for (const k of [a, b, d]) { const P = all[k]; this.v(P.x, y, P.y, nU, P.x, P.y, tU, info, fl); } }
  }
  capDown(rings, y, info, fl) {
    const c = rings[0].map(p => new THREE.Vector2(p[0], p[1])), holes = rings.slice(1).map(r => r.map(p => new THREE.Vector2(p[0], p[1])));
    const all = c.concat(...holes), tris = THREE.ShapeUtils.triangulateShape(c, holes);
    const nD = [0, -1, 0], tU = [1, 0, 0];
    for (let [a, b, d] of tris) { const A = all[a], Bp = all[b], D = all[d];
      if ((Bp.y - A.y) * (D.x - A.x) - (Bp.x - A.x) * (D.y - A.y) < 0) [b, d] = [d, b];
      for (const k of [a, d, b]) { const P = all[k]; this.v(P.x, y, P.y, nD, P.x, P.y, tU, info, fl); } }
  }
  tri(P, info, fl) {
    _gbV1.subVectors(P[1], P[0]); _gbV2.subVectors(P[2], P[0]); _gbN.crossVectors(_gbV1, _gbV2);
    if (_gbN.lengthSq() < 1e-10) return;
    _gbN.normalize();
    let p0 = P[0], p1 = P[1], p2 = P[2];
    if (_gbN.y < 0) { p1 = P[2]; p2 = P[1]; _gbN.negate(); }
    const nArr = [_gbN.x, _gbN.y, _gbN.z], tU = [1, 0, 0];
    this.v(p0.x, p0.y, p0.z, nArr, p0.x, p0.z, tU, info, fl);
    this.v(p1.x, p1.y, p1.z, nArr, p1.x, p1.z, tU, info, fl);
    this.v(p2.x, p2.y, p2.z, nArr, p2.x, p2.z, tU, info, fl);
  }
  prism(rings, y0, y1, style, seed, fl) { const info = [seed, style, 0, y1]; rings.forEach(r => this.walls(r, y0, y1, info, fl)); this.cap(rings, y1, [seed, style, 1, y1], fl); }
  pyramid(ring, y, rh, seed, style, fl) { const [cx, cz] = centroid(ring), ap = new THREE.Vector3(cx, y + rh, cz), info = [seed, style, 2, y + rh];
    for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length]; this.tri([new THREE.Vector3(a[0], y, a[1]), new THREE.Vector3(b[0], y, b[1]), ap], info, fl); } }
  insetRoof(ring, y, rise, ov, seed, style, fl) { const off = (rg, d) => { const n = rg.length; return rg.map((p, i) => { const a = rg[(i - 1 + n) % n], b = rg[(i + 1) % n], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
      const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1], n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2]; let m = [n1[0] + n2[0], n1[1] + n2[1]]; const ml = Math.hypot(...m) || 1; m = [m[0] / ml, m[1] / ml];
      const k = d / Math.max(0.45, m[0] * n1[0] + m[1] * n1[1]); return [p[0] - m[0] * k, p[1] - m[1] * k]; }); };
    const A = Math.abs(areaR(ring)); let inner = null, d = Math.min(4.5, Math.sqrt(A) * 0.3);
    for (let t = 0; t < 5 && !inner; t++, d *= 0.72) { const q = off(ring, d); if (!q.every(p => inRing(p[0], p[1], ring))) continue; let okD = true;
      for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length], c = q[i], e = q[(i + 1) % ring.length]; if ((b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]) <= 0) { okD = false; break; } }
      if (okD && Math.abs(areaR(q)) > 0.6) inner = q; }
    if (!inner) return false; d /= 0.72;
    const outer = off(ring, -ov), yr = y + rise, ye = y - rise * ov / Math.max(0.5, d), info = [seed, style, 2, yr], V = (p, h) => new THREE.Vector3(p[0], h, p[1]);
    for (let k = 0; k < ring.length; k++) { const k2 = (k + 1) % ring.length, A0 = V(outer[k], ye), B0 = V(outer[k2], ye), A1 = V(inner[k], yr), B1 = V(inner[k2], yr);
      this.tri([A0, B0, B1], info, fl); this.tri([A0, B1, A1], info, fl); }
    this.cap([inner], yr, info, fl); return true; }
  build(dropNonPickCpu = true) {
    const n = this._cnt;
    const g = new THREE.BufferGeometry();
    const trim = (arr, stride) => (n === this._cap ? arr : (n >= this._cap * 0.72 ? arr.subarray(0, n * stride) : arr.slice(0, n * stride)));
    const pA = new THREE.BufferAttribute(trim(this.p, 3), 3);
    const nA = new THREE.BufferAttribute(trim(this.n, 3), 3);
    const uA = new THREE.BufferAttribute(trim(this.uv, 2), 2);
    const tA = new THREE.BufferAttribute(trim(this.t, 3), 3);
    const iA = new THREE.BufferAttribute(trim(this.i, 4), 4);
    const fA = new THREE.BufferAttribute(trim(this.f, 1), 1);
    const mA = new THREE.BufferAttribute(trim(this.m, 4), 4);
    if (dropNonPickCpu) {
      const drop = function () { this.array = null; };
      nA.onUpload(drop); uA.onUpload(drop); tA.onUpload(drop); iA.onUpload(drop); fA.onUpload(drop);
    }
    g.setAttribute('position', pA); g.setAttribute('normal', nA);
    g.setAttribute('aUvW', uA); g.setAttribute('aTan', tA);
    g.setAttribute('aInfo', iA); g.setAttribute('aFloor', fA);
    g.setAttribute('aMeta', mA);
    // Release builder scratch buffers immediately
    this.p = this.n = this.uv = this.t = this.i = this.f = this.m = null;
    ctx.sanitizeGeometry(g); g.computeBoundingSphere(); return g;
  }
}

  Object.assign(ctx, {
    BEACON, GB, MODS, buildModules, chunkInstanced
  });
}
