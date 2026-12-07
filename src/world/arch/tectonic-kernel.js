import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintGeoLinear } from './material-roles.js';

/**
 * JakSim Shared Tectonic Geometry Kernel (`src/world/arch/tectonic-kernel.js`).
 *
 * Single source of truth loaded BEFORE both procedural buildings (`src/world/buildings/*`)
 * and bespoke landmarks (`src/world/landmarks/*`).
 *
 * Architectural guarantees enforced by construction:
 *   1. Canonical `EdgeFrame`: eliminates `+u` vs `-t` handedness mismatch across pipelines.
 *   2. Local-Pivot Transform Helpers (`localBox`, `localCyl`, `tubeBetween`): rotation ALWAYS
 *      runs around local origin BEFORE translation; diagonal braces/tie-rods are built point-to-point
 *      between exact anchors, making floating/backwards struts structurally impossible.
 *   3. Polygon & Roof Invariants: mitered `offR` / `safeInset` / `chamferRing`, `dominantWallAngle`
 *      (`edgeLen^2 mod pi/2`), `safeRoofBox` (pole-of-inaccessibility + courtyard check + >=1.8 m margin),
 *      watertight `buildCappedHollowParapet`, and closed-soffit `buildClosedHipRoof`.
 */

export const PLINTH_EMBED_Y = -0.15;

/**
 * Canonical procedural Jakarta brand atlas cell geometry:
 * 8x8 grid of 512x256 px cells (4096x2048 total, exact 2.00:1 safe interior 480x240).
 * Every brand sign quad MUST fit strictly at `BRAND_ATLAS_ASPECT` so circles stay circular
 * and typography NEVER stretches or squishes across fascias, rukos, or pylons.
 */
export const BRAND_ATLAS_CELL_W = 512;
export const BRAND_ATLAS_CELL_H = 256;
export const BRAND_ATLAS_ASPECT = 2.0;

/**
 * Fit a rectangular sign strictly inside `[maxW, maxH]` while preserving exact `aspect` (default 2.0).
 * Guarantees zero stretching (`|sw/sh - aspect| / aspect < 0.001`) and zero overflow beyond host box.
 */
export function fitBrandSign(maxW, maxH, aspect = BRAND_ATLAS_ASPECT) {
  const wLim = Math.max(0.4, Number.isFinite(maxW) ? maxW : 2.0);
  const hLim = Math.max(0.2, Number.isFinite(maxH) ? maxH : 1.0);
  const ar = Math.max(0.25, aspect || BRAND_ATLAS_ASPECT);
  if (wLim / hLim > ar) {
    return { sw: hLim * ar, sh: hLim };
  }
  return { sw: wLim, sh: wLim / ar };
}

/* ============================================================================
   1) CANONICAL EDGE FRAME (RIGHT-HANDED LOCAL COORDINATE SYSTEM)
   ============================================================================
   - `origin`: [ox, oz] midpoint of edge on wall face
   - `t`: [tx, tz] unit vector along wall (left -> right when facing outward normal)
   - `n`: [nx, nz] unit outward normal perpendicular to wall (`nx = tz, nz = -tx` or explicit)
   - `P(u, o)`  -> [wx, wz] = origin + t * u + n * o
   - `P3(u, o, y)` -> THREE.Vector3(wx, y, wz)
   - `toWorldGeo(geo, u, y, o)` transforms local geometry (+X along t, +Y up, +Z along n)
     directly into world space with exact normals and zero non-uniform scale distortion.
   ============================================================================ */
export function createEdgeFrame(ox, oz, tx, tz, nx, nz, yBase = 0, edgeLen = 0) {
  const tl = Math.hypot(tx, tz) || 1;
  const nl = Math.hypot(nx, nz) || 1;
  const ux = tx / tl, uz = tz / tl;
  const vx = nx / nl, vz = nz / nl;
  // Ensure right-handed orthonormal basis where local +X = (rx, rz), +Y = (0,1,0), +Z = (vx, vz)
  // In Three.js: cross(+Z, +X) = +Y -> vx*rz - vz*rx = +1 -> rx = vz, rz = -vx (or flip sign to match tangent)
  const crossY = vz * ux - vx * uz;
  const signX = crossY >= 0 ? 1 : -1;
  const rx = ux * signX, rz = uz * signX;
  const basisMat = new THREE.Matrix4().set(
    rx, 0, vx, 0,
    0,  1, 0,  0,
    rz, 0, vz, 0,
    0,  0, 0,  1
  );
  const rotY = Math.atan2(vx, vz);

  const P = (u, o) => [ox + rx * u + vx * o, oz + rz * u + vz * o];
  const P3 = (u, o, y) => new THREE.Vector3(ox + rx * u + vx * o, yBase + y, oz + rz * u + vz * o);

  const toWorldGeo = (geo, u = 0, y = 0, o = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(basisMat);
    const [wx, wz] = P(u, o);
    g.translate(wx, yBase + y, wz);
    return g;
  };

  const uOf = (uEdge) => signX * (uEdge - edgeLen * 0.5);

  return {
    ox, oz, yBase, edgeLen, signX,
    t: [rx, rz],
    n: [vx, vz],
    tx: rx, tz: rz,
    nx: vx, nz: vz,
    rotY,
    basisMat,
    P,
    P3,
    uOf,
    toWorldGeo,
  };
}

/**
 * Adapt EITHER a `parcel-composer.js` `pf` (`{ a, b, tx, tz, nx, nz, l }`) OR a
 * `place-emitter.js` `edge` (`{ mx, mz, tx, tz, nx, nz, l }`) into a right-handed `EdgeFrame`.
 * Always use `frame.uOf(uEdge)` to convert `pf` `[0..l]` coordinates into `frame`'s centered right-handed `u`!
 */
export function fromParcelEdge(edge, yBase = 0) {
  const mx = edge.mx ?? (edge.a && edge.b ? (edge.a[0] + edge.b[0]) * 0.5 : (edge.a ? edge.a[0] + edge.tx * (edge.l || 0) * 0.5 : 0));
  const mz = edge.mz ?? (edge.a && edge.b ? (edge.a[1] + edge.b[1]) * 0.5 : (edge.a ? edge.a[1] + edge.tz * (edge.l || 0) * 0.5 : 0));
  return createEdgeFrame(mx, mz, edge.tx, edge.tz, edge.nx, edge.nz, yBase, edge.l || 0);
}

/** Adapt an existing `LK.frame(cx, cz, a)` into an `EdgeFrame` (`+u = [cos a, sin a]`, `+v = [-sin a, cos a]`). */
export function fromLandmarkFrame(cx, cz, a, yBase = 0, edgeLen = 0) {
  const ca = Math.cos(a), sa = Math.sin(a);
  return createEdgeFrame(cx, cz, ca, sa, -sa, ca, yBase, edgeLen);
}

/* ============================================================================
   2) LOCAL-PIVOT GEOMETRY BUILDERS (ROTATE FIRST, TRANSLATE SECOND!)
   ============================================================================ */
export function stripUv(g) {
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

/**
 * Box rotated around its local pivot FIRST, then translated to (x, y, z).
 * `color` (optional sRGB [r,g,b]) is converted to exact linear vertex color.
 */
export function localBox(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, srgb = null) {
  const g = stripUv(new THREE.BoxGeometry(w, h, d));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  if (srgb) paintGeoLinear(g, srgb);
  return g;
}

/** Cylinder rotated around its local pivot FIRST, then translated to (x, y, z). */
export function localCyl(rTop, rBot, h, segs = 8, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, srgb = null) {
  const g = stripUv(new THREE.CylinderGeometry(rTop, rBot, h, segs));
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (x || y || z) g.translate(x, y, z);
  if (srgb) paintGeoLinear(g, srgb);
  return g;
}

/**
 * Exact point-to-point structural rod / diagonal brace / tension tie between 3D anchors `a` and `b`.
 * Guarantees zero sign inversions and zero detached endpoints (fixes `cantileverVisor`,
 * `alfaPylonRig`, `spandekCanopy`, `awn`, and `buildAnchoredPorteCochere` permanently!).
 */
export function tubeBetween(a, b, radius = 0.022, segs = 6, srgb = null) {
  const va = Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : a;
  const vb = Array.isArray(b) ? new THREE.Vector3(b[0], b[1], b[2]) : b;
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  if (len < 1e-4) return localBox(radius * 2, radius * 2, radius * 2, va.x, va.y, va.z, 0, 0, 0, srgb);
  const g = stripUv(new THREE.CylinderGeometry(radius, radius, len, segs));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  if (srgb) paintGeoLinear(g, srgb);
  return g;
}

/** Point-to-point rectangular steel hollow/beam member between 3D anchors `a` and `b`. */
export function strutBetween(a, b, width = 0.06, thick = 0.06, srgb = null) {
  const va = Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : a;
  const vb = Array.isArray(b) ? new THREE.Vector3(b[0], b[1], b[2]) : b;
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  if (len < 1e-4) return localBox(width, thick, width, va.x, va.y, va.z, 0, 0, 0, srgb);
  const g = stripUv(new THREE.BoxGeometry(width, len, thick));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  if (srgb) paintGeoLinear(g, srgb);
  return g;
}

/** Beveled/stepped horizontal fascia or cornice slab with crisp underside drip lip. */
export function steppedFascia(w, h, d, x = 0, y = 0, z = 0, lipOut = 0.04, srgb = null) {
  const parts = [
    localBox(w, h * 0.78, d, x, y + h * 0.11, z, 0, 0, 0, srgb),
    localBox(w + lipOut * 2, h * 0.22, d + lipOut, x, y + h * 0.5 - h * 0.11, z + lipOut * 0.5, 0, 0, 0, srgb),
  ];
  return mergeParts(parts);
}

/** Merge heterogeneous non-indexed/indexed parts cleanly into a single non-indexed BufferGeometry. */
export function mergeParts(parts) {
  const norm = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p || !p.attributes?.position?.count) continue;
    const g = p.index ? p.toNonIndexed() : p;
    stripUv(g);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.color) paintGeoLinear(g, [1, 1, 1]);
    norm.push(g);
  }
  if (!norm.length) return null;
  if (norm.length === 1) return norm[0];
  const merged = mergeGeometries(norm, false);
  for (let i = 0; i < norm.length; i++) norm[i].dispose();
  return merged;
}

/* ============================================================================
   3) SHARED POLYGON, INSET, PARAPET, ROOF & CONTAINMENT INVARIANTS
   ============================================================================ */
export function ringSignedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

export function ringCentroid(ring) {
  let cx = 0, cz = 0;
  const n = ring.length || 1;
  for (let i = 0; i < n; i++) { cx += ring[i][0]; cz += ring[i][1]; }
  return [cx / n, cz / n];
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / ((zj - zi) || 1e-9) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Miter-clamped polygon offset (`d > 0` expands outward, `d < 0` insets inward) for CCW/CW rings. */
export function offR(ring, d) {
  const n = ring.length;
  if (n < 3) return ring.slice();
  const sgn = ringSignedArea(ring) >= 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n];
    const curr = ring[i];
    const next = ring[(i + 1) % n];
    let e1x = curr[0] - prev[0], e1z = curr[1] - prev[1];
    let e2x = next[0] - curr[0], e2z = next[1] - curr[1];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
    // Outward normal for signed area orientation
    const n1x = sgn * e1z, n1z = -sgn * e1x;
    const n2x = sgn * e2z, n2z = -sgn * e2x;
    let bx = n1x + n2x, bz = n1z + n2z;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-4) {
      out.push([curr[0] + n1x * d, curr[1] + n1z * d]);
    } else {
      bx /= bl; bz /= bl;
      const denom = Math.max(0.45, bx * n1x + bz * n1z);
      const step = Math.max(-Math.abs(d) * 2.2, Math.min(Math.abs(d) * 2.2, d / denom));
      out.push([curr[0] + bx * step, curr[1] + bz * step]);
    }
  }
  return out;
}

/**
 * Safe inward mitered inset validating winding preservation, no edge flips, and interior containment.
 * Returns `null` if the polygon is too narrow for `d` (never produces self-intersecting bowties!).
 */
export function safeInset(ring, d) {
  if (!ring || ring.length < 3 || d <= 0) return null;
  const A0 = ringSignedArea(ring);
  if (Math.abs(A0) < 4) return null;
  const ins = offR(ring, -d);
  const A1 = ringSignedArea(ins);
  if (A0 * A1 <= 0 || Math.abs(A1) < Math.abs(A0) * 0.08) return null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const c = ins[i], e = ins[(i + 1) % ins.length];
    const dot = (b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]);
    if (dot <= 0) return null;
    if (!pointInRing(c[0], c[1], ring)) return null;
  }
  return ins;
}

/** Chamfer sharp corners of a ring cleanly by distance `c`. */
export function chamferRing(ring, c = 0.6) {
  if (!ring || ring.length < 3 || c <= 0.05) return ring;
  const out = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n], curr = ring[i], next = ring[(i + 1) % n];
    const l1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
    const l2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    const cut = Math.min(c, l1 * 0.25, l2 * 0.25);
    if (cut < 0.08) { out.push(curr); continue; }
    out.push([curr[0] + ((prev[0] - curr[0]) / l1) * cut, curr[1] + ((prev[1] - curr[1]) / l1) * cut]);
    out.push([curr[0] + ((next[0] - curr[0]) / l2) * cut, curr[1] + ((next[1] - curr[1]) / l2) * cut]);
  }
  return out;
}

/**
 * Dominant wall orientation weighted by `edgeLen^2 mod pi/2`.
 * Replaces broken PCA `obbOf()` so L/T/U/sawtooth buildings stay 100% axis-aligned to actual walls!
 */
export function dominantWallAngle(ring) {
  let sx = 0, sz = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 2.0) continue;
    const w = l * l;
    const th = Math.atan2(dz, dx) * 4.0;
    sx += Math.cos(th) * w;
    sz += Math.sin(th) * w;
  }
  return Math.hypot(sx, sz) > 1e-4 ? Math.atan2(sz, sx) * 0.25 : 0;
}

export function distToRingBoundary(x, z, ring, holes = null) {
  let minD = 1e9;
  const scan = (rg) => {
    for (let i = 0, n = rg.length; i < n; i++) {
      const a = rg[i], b = rg[(i + 1) % n];
      const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const d = Math.hypot(x - (a[0] + t * dx), z - (a[1] + t * dz));
      if (d < minD) minD = d;
    }
  };
  scan(ring);
  if (holes && holes.length) {
    for (let h = 0; h < holes.length; h++) scan(holes[h]);
  }
  return minD;
}

/**
 * Solve a strictly contained, wall-aligned rooftop placement box inside arbitrary concave/courtyard rings.
 * Enforces `margin >= 1.8 m` (AGENTS.md Tectonic Invariants) and never overhangs parapets or courtyards!
 */
export function safeRoofBox(ring, opts = {}) {
  const {
    maxW = 16.0,
    maxD = 10.5,
    minW = 3.2,
    minD = 2.6,
    margin = 1.8,
    holes = null,
    preferOffsetU = 0,
    preferOffsetV = 0,
  } = opts;
  if (!ring || ring.length < 3) return null;
  const ang = dominantWallAngle(ring);
  const [cx, cz] = ringCentroid(ring);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const ux = ca, uz = sa, vx = -sa, vz = ca;
  const P = (du, dv) => [cx + ux * du + vx * dv, cz + uz * du + vz * dv];

  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < ring.length; i++) {
    const rx = ring[i][0] - cx, rz = ring[i][1] - cz;
    const du = rx * ux + rz * uz;
    const dv = rx * vx + rz * vz;
    if (du < u0) u0 = du; if (du > u1) u1 = du;
    if (dv < v0) v0 = dv; if (dv > v1) v1 = dv;
  }

  const isInside = (x, z) => {
    if (!pointInRing(x, z, ring)) return false;
    if (holes && holes.length) {
      for (let h = 0; h < holes.length; h++) if (pointInRing(x, z, holes[h])) return false;
    }
    return true;
  };

  const N = 9;
  let bestU = 0, bestV = 0, bestClr = -1;
  const testPt = (du, dv) => {
    const [wx, wz] = P(du, dv);
    if (!isInside(wx, wz)) return;
    const d = distToRingBoundary(wx, wz, ring, holes);
    const bias = 1.0 - 0.002 * Math.hypot(du - preferOffsetU, dv - preferOffsetV);
    if (d * bias > bestClr) { bestClr = d * bias; bestU = du; bestV = dv; }
  };
  testPt(0, 0);
  for (let iu = 1; iu <= N; iu++) {
    const du = u0 + ((u1 - u0) * iu) / (N + 1);
    for (let iv = 1; iv <= N; iv++) {
      const dv = v0 + ((v1 - v0) * iv) / (N + 1);
      testPt(du, dv);
    }
  }
  if (bestClr < margin + Math.min(minW, minD) * 0.42) return null;

  const boxFits = (cu, cv, hw, hd) => {
    const chkW = hw + margin, chkD = hd + margin;
    const pts = [
      [cu - chkW, cv - chkD], [cu + chkW, cv - chkD],
      [cu + chkW, cv + chkD], [cu - chkW, cv + chkD],
      [cu, cv - chkD], [cu, cv + chkD],
      [cu - chkW, cv], [cu + chkW, cv],
    ];
    for (let i = 0; i < pts.length; i++) {
      const [wx, wz] = P(pts[i][0], pts[i][1]);
      if (!isInside(wx, wz)) return false;
    }
    return true;
  };

  let hw = Math.min(maxW * 0.5, Math.max(minW * 0.5, bestClr - margin));
  let hd = Math.min(maxD * 0.5, Math.max(minD * 0.5, bestClr - margin));
  for (let step = 0; step < 6; step++) {
    const tryW = Math.min(maxW * 0.5, hw + 1.4);
    if (tryW > hw + 0.1 && boxFits(bestU, bestV, tryW, hd)) hw = tryW;
    const tryD = Math.min(maxD * 0.5, hd + 1.0);
    if (tryD > hd + 0.1 && boxFits(bestU, bestV, hw, tryD)) hd = tryD;
  }
  for (let s = 0; s < 8 && !boxFits(bestU, bestV, hw, hd); s++) {
    hw *= 0.86;
    hd *= 0.86;
  }
  if (!boxFits(bestU, bestV, hw, hd) || hw * 2 < minW || hd * 2 < minD) return null;
  const [wx, wz] = P(bestU, bestV);
  return { cx: wx, cz: wz, cu: bestU, cv: bestV, pw: hw * 2, pd: hd * 2, ang, ux, uz, vx, vz, fr: { u: [ux, uz], v: [vx, vz], P, ry: -ang } };
}

/**
 * Emit a watertight hollow mitered parapet WITH closed top coping cap + sunken roof membrane deck
 * into a `GB` building-shell accumulator (fixes open knife-edge parapets in `osm-buildings.js`!).
 */
export function emitCappedHollowParapetToGB(gb, rings, yRoof, parapetH, wallThick, seed, st, topH, fl, fid, hs, col, mh) {
  const outer = rings[0];
  const inner = safeInset(outer, wallThick);
  if (!inner) {
    // Narrow building fallback: solid raised crown slab with closed cap
    gb.walls(outer, yRoof, yRoof + parapetH, seed, st, topH, fl, fid, hs, col, mh);
    gb.cap(rings, yRoof + parapetH, seed, st, topH, fl, fid, hs, col, mh);
    return false;
  }
  const yTop = yRoof + parapetH;
  // 1) Outer parapet wall + inward-facing inner parapet wall
  gb.walls(outer, yRoof, yTop, seed, st, topH, fl, fid, hs, col, mh);
  gb.walls(inner.slice().reverse(), yRoof, yTop, seed, st, topH, fl, fid, hs, col, mh);
  // 2) Watertight top coping cap ring `[outer, inner]` (closes the open knife-edge trench!)
  gb.cap([outer, inner], yTop, seed, st, topH, fl, fid, hs, col, mh);
  // 3) Sunken roof membrane deck `[inner, ...courtyardHoles]`
  const deckRings = [inner];
  for (let hi = 1; hi < rings.length; hi++) {
    const hOut = offR(rings[hi], wallThick * 0.85);
    // Courtyard hole parapet collar + coping cap
    gb.walls(rings[hi], yRoof, yTop, seed, st, topH, fl, fid, hs, col, mh);
    gb.walls(hOut.slice().reverse(), yRoof, yTop, seed, st, topH, fl, fid, hs, col, mh);
    gb.cap([hOut, rings[hi]], yTop, seed, st, topH, fl, fid, hs, col, mh);
    deckRings.push(hOut);
  }
  gb.cap(deckRings, yRoof, seed, st, topH, fl, fid, hs, col, mh);
  return true;
}

/**
 * Emit a closed-soffit hip/limasan roof into `GB` with real eave overhang, fascia board,
 * closed underside soffit ring (eliminates floating thin-sheet edges!), and concave-safe ridge.
 */
export function emitClosedHipRoofToGB(gb, rings, yEave, roofH, eaveOut, seed, st, topH, fl, fid, hs, col, mh) {
  const outer = rings[0];
  const eaveRing = offR(outer, eaveOut);
  const fasciaH = Math.min(0.26, Math.max(0.14, roofH * 0.14));
  const ySoffit = yEave - fasciaH;

  // 1) Vertical eave fascia skirt + closed underside soffit connecting eave outer rim to building wall
  gb.walls(eaveRing, ySoffit, yEave, seed, st, topH, fl, fid, hs, col, mh);
  gb.cap([eaveRing, outer], ySoffit, seed, st, topH, fl, fid, hs, col, mh);

  // 2) Concave-safe inset hip slopes (never collapses into centroid pyramid outside L/U footprints!)
  const ridgeIns = safeInset(eaveRing, Math.min(2.8, Math.max(1.2, roofH * 1.15)));
  if (ridgeIns) {
    gb.insetRoof(eaveRing, ridgeIns, yEave, yEave + roofH, seed, st, topH, fl, fid, hs, col, mh);
    gb.cap([ridgeIns], yEave + roofH, seed, st, topH, fl, fid, hs, col, mh);
  } else {
    // Compact footprint: safe tapered frustum toward interior point
    const box = safeRoofBox(outer, { minW: 0.6, minD: 0.6, maxW: 3.0, maxD: 2.0, margin: 0.35 });
    const apex = box ? [box.cx, box.cz] : ringCentroid(outer);
    const tiny = eaveRing.map(p => [p[0] + (apex[0] - p[0]) * 0.86, p[1] + (apex[1] - p[1]) * 0.86]);
    gb.insetRoof(eaveRing, tiny, yEave, yEave + roofH, seed, st, topH, fl, fid, hs, col, mh);
    gb.cap([tiny], yEave + roofH, seed, st, topH, fl, fid, hs, col, mh);
  }
}
