import * as THREE from 'three';

/**
 * JakSim Pre-Merge Geometric, Connectivity, Z-Fighting & Overlap Auditor (`src/world/arch/geo-audit.js`).
 *
 * Runs identically in Node (`node --test`) and live browser (`?geoAudit=1` / `window.__runGeoAudit()`).
 * Captures parts BEFORE `LMK.flush()` / `CellGeometryBuilder` merges them and drops CPU vertex arrays,
 * making floating objects, disconnected skybridge ends, coplanar z-fighting, insufficient glass recess,
 * illegal solid overlaps, bad winding, and sterile-zone violations mathematically observable.
 */

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _cr = new THREE.Vector3();

function extractPartMetrics(geo, meta = {}) {
  const pos = geo?.attributes?.position;
  const idx = geo?.index;
  const norm = geo?.attributes?.normal;
  const uv = geo?.attributes?.uv;
  if (!pos || !pos.array || pos.count === 0) {
    return {
      empty: true,
      hasNonFinite: false,
      triCount: 0,
      degenerateCount: 0,
      inwardNormalCount: 0,
      signedVolume: 0,
      tris: [],
      box: new THREE.Box3(),
      uvAspect: null,
    };
  }

  const pArr = pos.array;
  let hasNonFinite = false;
  for (let i = 0; i < pArr.length; i++) {
    if (!Number.isFinite(pArr[i])) { hasNonFinite = true; break; }
  }
  if (!hasNonFinite && norm?.array) {
    const nArr = norm.array;
    for (let i = 0; i < nArr.length; i++) {
      if (!Number.isFinite(nArr[i])) { hasNonFinite = true; break; }
    }
  }

  const box = new THREE.Box3();
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const maxStoredTris = meta.maxTris ?? 4096;
  const stride = triCount > maxStoredTris ? Math.ceil(triCount / maxStoredTris) : 1;
  const tris = [];
  let degenerateCount = 0;
  let inwardNormalCount = 0;
  let signedVolume = 0;

  if (!hasNonFinite) {
    for (let i = 0; i < pos.count; i++) {
      _vA.fromBufferAttribute(pos, i);
      box.expandByPoint(_vA);
    }

    const cx = (box.min.x + box.max.x) * 0.5;
    const cy = (box.min.y + box.max.y) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      _vA.fromBufferAttribute(pos, i0);
      _vB.fromBufferAttribute(pos, i1);
      _vC.fromBufferAttribute(pos, i2);

      _e1.subVectors(_vB, _vA);
      _e2.subVectors(_vC, _vA);
      _cr.crossVectors(_e1, _e2);
      const area2 = _cr.length();
      if (area2 * 0.5 < 1e-8) {
        degenerateCount++;
        continue;
      }

      const nx = _cr.x / area2;
      const ny = _cr.y / area2;
      const nz = _cr.z / area2;

      // Signed tetrahedron volume shifted to bbox center for numerical stability
      const ax = _vA.x - cx, ay = _vA.y - cy, az = _vA.z - cz;
      const bx = _vB.x - cx, by = _vB.y - cy, bz = _vB.z - cz;
      const gx = _vC.x - cx, gy = _vC.y - cy, gz = _vC.z - cz;
      signedVolume += (
        ax * (by * gz - bz * gy) +
        ay * (bz * gx - bx * gz) +
        az * (bx * gy - by * gx)
      ) / 6.0;

      if (norm?.array) {
        const vnx = norm.getX(i0) + norm.getX(i1) + norm.getX(i2);
        const vny = norm.getY(i0) + norm.getY(i1) + norm.getY(i2);
        const vnz = norm.getZ(i0) + norm.getZ(i1) + norm.getZ(i2);
        const vnl = Math.hypot(vnx, vny, vnz);
        if (vnl > 1e-6 && (nx * vnx + ny * vny + nz * vnz) / vnl < -0.5) {
          inwardNormalCount++;
        }
      }

      if (t % stride === 0) {
        const d = nx * _vA.x + ny * _vA.y + nz * _vA.z;
        tris.push({
          a: [_vA.x, _vA.y, _vA.z],
          b: [_vB.x, _vB.y, _vB.z],
          c: [_vC.x, _vC.y, _vC.z],
          n: [nx, ny, nz],
          d,
          area: area2 * 0.5,
        });
      }
    }
  }

  let uvAspect = null;
  if (!hasNonFinite && meta.expectedAspect && uv && pos.count >= 4) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const dims = [size.x, size.y, size.z].sort((a, b) => b - a);
    if (dims[1] > 1e-4) uvAspect = dims[0] / dims[1];
  }

  return {
    empty: triCount === 0,
    hasNonFinite,
    triCount,
    degenerateCount,
    inwardNormalCount,
    signedVolume,
    tris,
    box,
    uvAspect,
  };
}

/**
 * Create a pre-merge geometry audit session.
 * Pass `enabled: false` to make `record()` a near-zero-cost no-op in production.
 */
export function createGeoAuditSession(opts = {}) {
  const session = {
    enabled: opts.enabled ?? true,
    groundAt: opts.groundAt || (() => 0),
    exclusions: opts.exclusions || [],
    parts: [],
    _nextId: 1,

    clear() {
      this.parts.length = 0;
      this._nextId = 1;
    },

    record(geo, meta = {}) {
      if (!this.enabled || !geo) return null;
      const m = extractPartMetrics(geo, meta);
      const id = meta.id || `part_${this._nextId++}`;
      const cx = m.box.isEmpty() ? 0 : (m.box.min.x + m.box.max.x) * 0.5;
      const cz = m.box.isEmpty() ? 0 : (m.box.min.z + m.box.max.z) * 0.5;
      const minY = m.box.isEmpty() ? 0 : m.box.min.y;
      const maxY = m.box.isEmpty() ? 0 : m.box.max.y;
      const groundY = Number.isFinite(meta.groundY) ? meta.groundY : this.groundAt(cx, cz);

      const entry = {
        id,
        fid: meta.fid ?? -1,
        role: meta.role || 'generic',
        matKey: meta.matKey || '',
        tag: meta.tag || '',
        closed: meta.closed ?? false,
        grounded: meta.grounded ?? false,
        expectGrounded: meta.expectGrounded ?? false,
        allowEmbed: meta.allowEmbed ?? false,
        allowCoplanar: meta.allowCoplanar ?? false,
        checkExclusions: meta.checkExclusions ?? false,
        endAnchors: meta.endAnchors || null,
        expectedAspect: meta.expectedAspect ?? null,
        cx, cz, minY, maxY, groundY,
        ...m,
      };
      this.parts.push(entry);
      return entry;
    },
  };
  return session;
}

function boxesOverlapExpanded(a, b, eps) {
  return (
    a.min.x - eps <= b.max.x && a.max.x + eps >= b.min.x &&
    a.min.y - eps <= b.max.y && a.max.y + eps >= b.min.y &&
    a.min.z - eps <= b.max.z && a.max.z + eps >= b.min.z
  );
}

function pointToTriangleDistSq(px, py, pz, t) {
  const ax = t.a[0], ay = t.a[1], az = t.a[2];
  const bx = t.b[0], by = t.b[1], bz = t.b[2];
  const cx = t.c[0], cy = t.c[1], cz = t.c[2];
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return apx * apx + apy * apy + apz * apz;

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return bpx * bpx + bpy * bpy + bpz * bpz;

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const dx = px - (ax + v * abx), dy = py - (ay + v * aby), dz = pz - (az + v * abz);
    return dx * dx + dy * dy + dz * dz;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return cpx * cpx + cpy * cpy + cpz * cpz;

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const dx = px - (ax + w * acx), dy = py - (ay + w * acy), dz = pz - (az + w * acz);
    return dx * dx + dy * dy + dz * dz;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    const dx = px - (bx + w * (cx - bx)), dy = py - (by + w * (cy - by)), dz = pz - (bz + w * (cz - bz));
    return dx * dx + dy * dy + dz * dz;
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const dx = px - (ax + abx * v + acx * w);
  const dy = py - (ay + aby * v + acy * w);
  const dz = pz - (az + abz * v + acz * w);
  return dx * dx + dy * dy + dz * dz;
}

function pointInsideBox(px, py, pz, box, pad = 0) {
  return (
    px >= box.min.x - pad && px <= box.max.x + pad &&
    py >= box.min.y - pad && py <= box.max.y + pad &&
    pz >= box.min.z - pad && pz <= box.max.z + pad
  );
}

/** Ray-triangle parity test (+X ray) to test if point lies strictly inside a closed triangle mesh. */
function pointInClosedPart(px, py, pz, part) {
  if (!pointInsideBox(px, py, pz, part.box, 1e-4)) return false;
  let hits = 0;
  // Slightly jittered ray direction avoids hitting shared triangle edges directly
  const dx = 1.0, dy = 1.37e-5, dz = 2.91e-5;
  for (let i = 0; i < part.tris.length; i++) {
    const t = part.tris[i];
    const ax = t.a[0], ay = t.a[1], az = t.a[2];
    const e1x = t.b[0] - ax, e1y = t.b[1] - ay, e1z = t.b[2] - az;
    const e2x = t.c[0] - ax, e2y = t.c[1] - ay, e2z = t.c[2] - az;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-10) continue;
    const invDet = 1 / det;
    const sx = px - ax, sy = py - ay, sz = pz - az;
    const u = invDet * (sx * hx + sy * hy + sz * hz);
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = invDet * (dx * qx + dy * qy + dz * qz);
    if (v < 0 || u + v > 1) continue;
    const dist = invDet * (e2x * qx + e2y * qy + e2z * qz);
    if (dist > 1e-6) hits++;
  }
  return (hits & 1) === 1;
}

function minPartDistance(a, b, maxCheckDist = Infinity) {
  // Fast lower bound from AABBs
  const dx = Math.max(0, a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
  const dy = Math.max(0, a.box.min.y - b.box.max.y, b.box.min.y - a.box.max.y);
  const dz = Math.max(0, a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
  const boxDist = Math.hypot(dx, dy, dz);
  if (boxDist > maxCheckDist) return boxDist;

  // Check if any vertex of A lies inside closed B or vice versa -> distance 0
  if (boxDist === 0) {
    const checkVertsInside = (src, dst) => {
      for (let i = 0; i < src.tris.length; i++) {
        const v = src.tris[i].a;
        if (pointInClosedPart(v[0], v[1], v[2], dst)) return true;
      }
      return false;
    };
    if ((b.closed || b.signedVolume > 1e-4) && checkVertsInside(a, b)) return 0;
    if ((a.closed || a.signedVolume > 1e-4) && checkVertsInside(b, a)) return 0;
  }

  let bestSq = Infinity;
  const epsSq = maxCheckDist * maxCheckDist;
  const scan = (src, dst) => {
    for (let i = 0; i < src.tris.length; i++) {
      const t = src.tris[i];
      const verts = [
        t.a, t.b, t.c,
        [(t.a[0] + t.b[0] + t.c[0]) / 3, (t.a[1] + t.b[1] + t.c[1]) / 3, (t.a[2] + t.b[2] + t.c[2]) / 3],
      ];
      for (let v = 0; v < verts.length; v++) {
        const pt = verts[v];
        if (!pointInsideBox(pt[0], pt[1], pt[2], dst.box, maxCheckDist)) continue;
        for (let j = 0; j < dst.tris.length; j++) {
          const dSq = pointToTriangleDistSq(pt[0], pt[1], pt[2], dst.tris[j]);
          if (dSq < bestSq) {
            bestSq = dSq;
            if (bestSq <= 1e-6) return;
          }
        }
      }
    }
  };
  scan(a, b);
  if (bestSq > 1e-6) scan(b, a);
  if (bestSq <= epsSq) return Math.sqrt(bestSq);
  return Number.isFinite(bestSq) ? Math.sqrt(bestSq) : boxDist;
}

function pointToPartDistance(pt, part) {
  let bestSq = Infinity;
  for (let i = 0; i < part.tris.length; i++) {
    const dSq = pointToTriangleDistSq(pt[0], pt[1], pt[2], part.tris[i]);
    if (dSq < bestSq) {
      bestSq = dSq;
      if (bestSq <= 1e-6) return 0;
    }
  }
  return Number.isFinite(bestSq) ? Math.sqrt(bestSq) : Infinity;
}

/** 2D polygon intersection area via Sutherland-Hodgman clipping (both CCW/CW normalized). */
function polyArea2D(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

function clipPoly2D(subject, clip) {
  let out = polyArea2D(subject) >= 0 ? subject : subject.slice().reverse();
  const c = polyArea2D(clip) >= 0 ? clip : clip.slice().reverse();
  for (let i = 0; i < c.length && out.length > 0; i++) {
    const cp1 = c[i], cp2 = c[(i + 1) % c.length];
    const ex = cp2[0] - cp1[0], ey = cp2[1] - cp1[1];
    const inside = (p) => ex * (p[1] - cp1[1]) - ey * (p[0] - cp1[0]) >= -1e-9;
    const intersect = (s, e) => {
      const dx = e[0] - s[0], dy = e[1] - s[1];
      const denom = ex * dy - ey * dx;
      if (Math.abs(denom) < 1e-12) return e;
      const t = ((cp1[0] - s[0]) * ey - (cp1[1] - s[1]) * ex) / (-denom);
      return [s[0] + t * dx, s[1] + t * dy];
    };
    const input = out;
    out = [];
    let s = input[input.length - 1];
    for (let j = 0; j < input.length; j++) {
      const e = input[j];
      if (inside(e)) {
        if (!inside(s)) out.push(intersect(s, e));
        out.push(e);
      } else if (inside(s)) {
        out.push(intersect(s, e));
      }
      s = e;
    }
  }
  return out;
}

function projectTri2D(t, n) {
  // Build orthonormal tangent basis (u, v) perpendicular to normal n
  const ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ref[1] * n[2] - ref[2] * n[1];
  let uy = ref[2] * n[0] - ref[0] * n[2];
  let uz = ref[0] * n[1] - ref[1] * n[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = n[1] * uz - n[2] * uy;
  const vy = n[2] * ux - n[0] * uz;
  const vz = n[0] * uy - n[1] * ux;
  const proj = (p) => [p[0] * ux + p[1] * uy + p[2] * uz, p[0] * vx + p[1] * vy + p[2] * vz];
  return [proj(t.a), proj(t.b), proj(t.c)];
}

/** Detector 1: Topology, NaN, Winding, Degenerate Triangles & UV Aspect. */
export function auditGeometryTopology(parts) {
  const defects = [];
  for (const p of parts) {
    const pos = [p.cx, (p.minY + p.maxY) * 0.5, p.cz];
    if (p.hasNonFinite) {
      defects.push({ code: 'NON_FINITE_VERTEX', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, message: `Part ${p.id} contains NaN/Infinity vertices or normals` });
      continue;
    }
    if (p.empty) {
      defects.push({ code: 'EMPTY_GEOMETRY', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, message: `Part ${p.id} has 0 triangles` });
      continue;
    }
    if (p.degenerateCount > 0) {
      defects.push({ code: 'DEGENERATE_TRIANGLE', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, metric: { degenerateCount: p.degenerateCount }, message: `Part ${p.id} has ${p.degenerateCount} zero-area degenerate triangle(s)` });
    }
    if (p.closed && p.signedVolume < -1e-4) {
      defects.push({ code: 'INVERTED_WINDING', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, metric: { signedVolume: +p.signedVolume.toFixed(4) }, message: `Closed part ${p.id} has negative signed volume (${p.signedVolume.toFixed(4)}), indicating inside-out winding` });
    } else if (p.triCount > 0 && p.inwardNormalCount / p.triCount > 0.25) {
      defects.push({ code: 'INVERTED_WINDING', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, metric: { inwardRatio: +(p.inwardNormalCount / p.triCount).toFixed(3) }, message: `Part ${p.id} has ${p.inwardNormalCount}/${p.triCount} vertex normals inverted against face winding` });
    }
    if (p.expectedAspect && p.uvAspect !== null) {
      const err = Math.abs(p.uvAspect - p.expectedAspect) / p.expectedAspect;
      if (err > 0.02) {
        defects.push({ code: 'UV_ASPECT_MISMATCH', severity: 'error', partId: p.id, fid: p.fid, role: p.role, pos, metric: { measured: +p.uvAspect.toFixed(3), expected: p.expectedAspect }, message: `Sign part ${p.id} aspect ${p.uvAspect.toFixed(3)} deviates from expected ${p.expectedAspect}` });
      }
    }
  }
  return defects;
}

/** Detector 2: Connected-Component Anti-Floating Graph + Bridge Dual-End Validation. */
export function auditConnectivity(parts, opts = {}) {
  const groundEps = opts.groundEps ?? 0.05;
  const contactEps = opts.contactEps ?? 0.08;
  const bridgeSnapEps = opts.bridgeSnapEps ?? 0.15;
  const defects = [];
  const valid = parts.filter(p => !p.empty && !p.hasNonFinite);
  const n = valid.length;
  if (n === 0) return defects;

  const adj = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!boxesOverlapExpanded(valid[i].box, valid[j].box, contactEps)) continue;
      const d = minPartDistance(valid[i], valid[j], contactEps);
      if (d <= contactEps) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  const visited = new Uint8Array(n);
  const queue = [];
  for (let i = 0; i < n; i++) {
    const p = valid[i];
    if (p.grounded || p.role === 'ground' || p.minY <= p.groundY + groundEps) {
      visited[i] = 1;
      queue.push(i);
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (const v of adj[u]) {
      if (!visited[v]) {
        visited[v] = 1;
        queue.push(v);
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const p = valid[i];
    if (!visited[i]) {
      let nearest = Infinity;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const d = minPartDistance(p, valid[j], nearest);
        if (d < nearest) nearest = d;
      }
      const gap = Math.min(nearest, Math.max(0, p.minY - p.groundY));
      defects.push({
        code: 'FLOATING_OR_DISCONNECTED',
        severity: 'error',
        partId: p.id,
        fid: p.fid,
        role: p.role,
        pos: [p.cx, p.minY, p.cz],
        box: p.box.clone(),
        metric: { minY: +p.minY.toFixed(3), groundY: +p.groundY.toFixed(3), nearestGapM: +gap.toFixed(3) },
        message: `Part ${p.id} (${p.role}) is floating/disconnected (minY=${p.minY.toFixed(2)}m, nearest gap=${gap.toFixed(2)}m)`,
      });
    }

    if (p.role === 'bridge') {
      if (Array.isArray(p.endAnchors) && p.endAnchors.length === 2) {
        const hitHosts = [];
        for (let ei = 0; ei < 2; ei++) {
          const anchor = p.endAnchors[ei];
          let hostId = null;
          let bestD = Infinity;
          for (let j = 0; j < n; j++) {
            if (j === i || valid[j].role === 'bridge' || valid[j].role === 'ground') continue;
            const d = pointToPartDistance(anchor, valid[j]);
            if (d < bestD) { bestD = d; if (d <= bridgeSnapEps) hostId = valid[j].id; }
          }
          if (!hostId) {
            defects.push({
              code: 'DISCONNECTED_BRIDGE_END',
              severity: 'error',
              partId: p.id,
              fid: p.fid,
              role: p.role,
              pos: anchor.slice(),
              box: p.box.clone(),
              metric: { endIndex: ei, nearestHostDistM: +bestD.toFixed(3) },
              message: `Bridge ${p.id} end #${ei} at [${anchor.map(v => v.toFixed(2)).join(', ')}] is ${bestD.toFixed(2)}m away from any host structure`,
            });
          } else {
            hitHosts.push(hostId);
          }
        }
        if (hitHosts.length === 2 && hitHosts[0] === hitHosts[1]) {
          const span = Math.hypot(
            p.endAnchors[1][0] - p.endAnchors[0][0],
            p.endAnchors[1][1] - p.endAnchors[0][1],
            p.endAnchors[1][2] - p.endAnchors[0][2],
          );
          if (span < 1.0) {
            defects.push({
              code: 'DISCONNECTED_BRIDGE_END',
              severity: 'error',
              partId: p.id,
              fid: p.fid,
              role: p.role,
              pos: [p.cx, p.minY, p.cz],
              box: p.box.clone(),
              metric: { span: +span.toFixed(3) },
              message: `Bridge ${p.id} does not span two separated landing zones (span=${span.toFixed(2)}m)`,
            });
          }
        }
      } else {
        const hostNeighbors = adj[i].filter(j => valid[j].role !== 'bridge' && valid[j].role !== 'ground');
        if (hostNeighbors.length < 2) {
          defects.push({
            code: 'DISCONNECTED_BRIDGE_END',
            severity: 'error',
            partId: p.id,
            fid: p.fid,
            role: p.role,
            pos: [p.cx, p.minY, p.cz],
            box: p.box.clone(),
            metric: { connectedHosts: hostNeighbors.length },
            message: `Bridge ${p.id} touches only ${hostNeighbors.length} non-ground host structure(s) (requires >= 2)`,
          });
        }
      }
    }
  }
  return defects;
}

/** Detector 3: Coplanar Face Z-Fighting & Insufficient Glass Recess (`< 0.45 m` vs `w1PO`). */
export function auditCoplanarZFight(parts, opts = {}) {
  const planeEps = opts.planeEps ?? 0.03;
  const minOverlapArea = opts.minOverlapArea ?? 0.04;
  const glassRecessMin = opts.glassRecessMin ?? 0.44;
  const defects = [];
  const valid = parts.filter(p => !p.empty && !p.hasNonFinite && !p.allowCoplanar);

  for (let i = 0; i < valid.length; i++) {
    const a = valid[i];
    for (let j = i + 1; j < valid.length; j++) {
      const b = valid[j];
      const checkRecess = (a.role === 'glass' && (b.role === 'spandrel' || b.role === 'facade')) ||
        (b.role === 'glass' && (a.role === 'spandrel' || a.role === 'facade'));
      const expand = checkRecess ? glassRecessMin + 0.02 : planeEps;
      if (!boxesOverlapExpanded(a.box, b.box, expand)) continue;

      let flaggedZ = false;
      let flaggedRecess = false;
      for (let ti = 0; ti < a.tris.length && (!flaggedZ || (checkRecess && !flaggedRecess)); ti++) {
        const t1 = a.tris[ti];
        for (let tj = 0; tj < b.tris.length; tj++) {
          const t2 = b.tris[tj];
          // Only same-facing faces z-fight (dot > 0.998); back-to-back flush faces (dot ~ -1) are valid contact!
          const ndot = t1.n[0] * t2.n[0] + t1.n[1] * t2.n[1] + t1.n[2] * t2.n[2];
          if (ndot < 0.998) continue;

          const planeDiff = Math.abs(t1.d - t2.d);
          const isZ = !flaggedZ && planeDiff < planeEps;
          let isBadRecess = false;
          let signedRecess = 0;
          if (checkRecess && !flaggedRecess && Math.abs(t1.n[1]) < 0.3) {
            const glassTri = a.role === 'glass' ? t1 : t2;
            const wallTri = a.role === 'glass' ? t2 : t1;
            if (glassTri.area >= 0.45) {
              signedRecess = wallTri.d - glassTri.d;
              if (signedRecess >= -0.02 && signedRecess < glassRecessMin) isBadRecess = true;
            }
          }
          if (!isZ && !isBadRecess) continue;

          const p1 = projectTri2D(t1, t1.n);
          const p2 = projectTri2D(t2, t1.n);
          const inter = clipPoly2D(p1, p2);
          const interArea = inter.length >= 3 ? Math.abs(polyArea2D(inter)) : 0;
          if (interArea <= minOverlapArea) continue;

          const mid = [
            (t1.a[0] + t1.b[0] + t1.c[0] + t2.a[0] + t2.b[0] + t2.c[0]) / 6,
            (t1.a[1] + t1.b[1] + t1.c[1] + t2.a[1] + t2.b[1] + t2.c[1]) / 6,
            (t1.a[2] + t1.b[2] + t1.c[2] + t2.a[2] + t2.b[2] + t2.c[2]) / 6,
          ];
          if (isZ) {
            flaggedZ = true;
            defects.push({
              code: 'COPLANAR_ZFIGHT',
              severity: 'error',
              partId: a.id,
              otherPartId: b.id,
              fid: a.fid,
              role: a.role,
              pos: mid,
              box: a.box.clone().intersect(b.box.clone().expandByScalar(planeEps)),
              metric: { planeDiffM: +planeDiff.toFixed(4), overlapAreaM2: +interArea.toFixed(3) },
              message: `Coplanar z-fighting between ${a.id} and ${b.id} (delta=${planeDiff.toFixed(3)}m, area=${interArea.toFixed(2)}m^2)`,
            });
          } else if (isBadRecess) {
            flaggedRecess = true;
            defects.push({
              code: 'INSUFFICIENT_GLASS_RECESS',
              severity: 'error',
              partId: a.role === 'glass' ? a.id : b.id,
              otherPartId: a.role === 'glass' ? b.id : a.id,
              fid: a.fid,
              role: 'glass',
              pos: mid,
              box: (a.role === 'glass' ? a.box : b.box).clone(),
              metric: { recessM: +signedRecess.toFixed(3), minRequiredM: 0.45 },
              message: `Glass recess ${signedRecess.toFixed(2)}m < 0.45m behind spandrel/facade (w1PO depth-bias risk)`,
            });
          }
        }
      }
    }
  }
  return defects;
}

/** Detector 4: Illegal Solid-Volume Overlaps (distinguishes legal <=0.30m structural embeds from deep clips). */
export function auditSolidOverlaps(parts, opts = {}) {
  const maxLegalEmbed = opts.maxLegalEmbed ?? 0.35;
  const minOverlapVol = opts.minOverlapVol ?? 0.15;
  const defects = [];
  const valid = parts.filter(p => !p.empty && !p.hasNonFinite && p.role !== 'ground' && !p.allowEmbed);

  for (let i = 0; i < valid.length; i++) {
    const a = valid[i];
    for (let j = i + 1; j < valid.length; j++) {
      const b = valid[j];
      if (!boxesOverlapExpanded(a.box, b.box, 0)) continue;
      const ib = a.box.clone().intersect(b.box);
      const sz = new THREE.Vector3();
      ib.getSize(sz);
      const minAxis = Math.min(sz.x, sz.y, sz.z);
      const vol = sz.x * sz.y * sz.z;
      if (minAxis <= maxLegalEmbed || vol <= minOverlapVol) continue;

      // Narrowphase 3x3x3 interior sampling against both meshes to avoid rotated-AABB false positives
      let insideBoth = 0;
      const aClosed = a.closed || a.signedVolume > 1e-4;
      const bClosed = b.closed || b.signedVolume > 1e-4;
      if (aClosed && bClosed) {
        for (let ix = 0; ix < 3; ix++) {
          const px = ib.min.x + sz.x * (ix + 0.5) / 3;
          for (let iy = 0; iy < 3; iy++) {
            const py = ib.min.y + sz.y * (iy + 0.5) / 3;
            for (let iz = 0; iz < 3; iz++) {
              const pz = ib.min.z + sz.z * (iz + 0.5) / 3;
              if (pointInClosedPart(px, py, pz, a) && pointInClosedPart(px, py, pz, b)) insideBoth++;
            }
          }
        }
        if (insideBoth === 0) continue;
      }

      const center = new THREE.Vector3();
      ib.getCenter(center);
      defects.push({
        code: 'ILLEGAL_OVERLAP',
        severity: 'error',
        partId: a.id,
        otherPartId: b.id,
        fid: a.fid,
        role: a.role,
        pos: [center.x, center.y, center.z],
        box: ib,
        metric: { minAxisM: +minAxis.toFixed(3), estVolumeM3: +vol.toFixed(3), insideSamples: insideBoth },
        message: `Illegal solid overlap between ${a.id} and ${b.id} (minDepth=${minAxis.toFixed(2)}m, vol=${vol.toFixed(2)}m^3)`,
      });
    }
  }
  return defects;
}

/** Detector 5: Ground Contact & Sterile/Exclusion Zone Violations. */
export function auditGroundAndExclusions(parts, exclusions = [], opts = {}) {
  const maxFloat = opts.maxBaseFloat ?? 0.03;
  const maxSink = opts.maxBaseSink ?? 0.60;
  const defects = [];

  for (const p of parts) {
    if (p.empty || p.hasNonFinite) continue;
    if (p.expectGrounded) {
      const dy = p.minY - p.groundY;
      if (dy > maxFloat) {
        defects.push({
          code: 'FLOATING_BASE',
          severity: 'error',
          partId: p.id,
          fid: p.fid,
          role: p.role,
          pos: [p.cx, p.minY, p.cz],
          box: p.box.clone(),
          metric: { gapAboveGroundM: +dy.toFixed(3) },
          message: `Grounded part ${p.id} floats ${dy.toFixed(2)}m above groundY=${p.groundY.toFixed(2)}m`,
        });
      } else if (dy < -maxSink) {
        defects.push({
          code: 'EXCESSIVE_SINK',
          severity: 'error',
          partId: p.id,
          fid: p.fid,
          role: p.role,
          pos: [p.cx, p.minY, p.cz],
          box: p.box.clone(),
          metric: { sinkDepthM: +(-dy).toFixed(3) },
          message: `Grounded part ${p.id} sinks ${(-dy).toFixed(2)}m below groundY=${p.groundY.toFixed(2)}m`,
        });
      }
    }

    if (p.checkExclusions && exclusions.length) {
      for (let i = 0; i < exclusions.length; i++) {
        const ex = exclusions[i];
        const yMin = ex.minY ?? -1.0;
        const yMax = ex.maxY ?? 8.0;
        if (p.maxY <= yMin || p.minY >= yMax) continue;
        if (p.box.max.x > ex.x0 && p.box.min.x < ex.x1 && p.box.max.z > ex.z0 && p.box.min.z < ex.z1) {
          defects.push({
            code: 'EXCLUSION_VIOLATION',
            severity: 'error',
            partId: p.id,
            fid: p.fid,
            role: p.role,
            pos: [p.cx, p.minY, p.cz],
            box: p.box.clone(),
            metric: { exclusionTag: ex.tag || 'sterile' },
            message: `Part ${p.id} intrudes into exclusion zone '${ex.tag || 'sterile'}'`,
          });
          break;
        }
      }
    }
  }
  return defects;
}

/** Run all 5 pre-merge detectors over a session (optionally restricted to an XZ filter box `{ x0, x1, z0, z1 }`). */
export function runGeoAudit(session, opts = {}) {
  let parts = session.parts;
  if (opts.bounds) {
    const { x0, x1, z0, z1 } = opts.bounds;
    parts = parts.filter(p => !p.box.isEmpty() && p.box.max.x >= x0 && p.box.min.x <= x1 && p.box.max.z >= z0 && p.box.min.z <= z1);
  }
  const defects = [
    ...auditGeometryTopology(parts),
    ...auditConnectivity(parts, opts),
    ...auditCoplanarZFight(parts, opts),
    ...auditSolidOverlaps(parts, opts),
    ...auditGroundAndExclusions(parts, opts.exclusions ?? session.exclusions, opts),
  ];
  const byCode = {};
  for (const d of defects) byCode[d.code] = (byCode[d.code] || 0) + 1;
  return {
    ok: defects.length === 0,
    partCount: parts.length,
    defectCount: defects.length,
    byCode,
    defects,
  };
}
