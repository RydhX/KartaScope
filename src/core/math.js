import * as THREE from 'three';

export function initMath(ctx) {
  function mulberry(a) {
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const R = mulberry(20261128), rr = (a, b) => a + (b - a) * R();
  const pick = (arr, w) => {
    let s = 0, t = R() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < arr.length; i++) { s += w[i]; if (t <= s) return arr[i]; }
    return arr[arr.length - 1];
  };
  const hj = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
  const areaR = r => {
    let a = 0;
    for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a / 2;
  };
  const centroid = r => {
    let x = 0, z = 0;
    for (let i = 0; i < r.length; i++) { x += r[i][0]; z += r[i][1]; }
    return [x / r.length, z / r.length];
  };
  function inRing(x, z, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  }
  const orient = (rings) => rings.map((r, i) => {
    const a = areaR(r);
    return (i === 0 && a < 0) || (i > 0 && a > 0) ? r.slice().reverse() : r;
  });

  // Sanitize any NaN/Inf positions in a BufferGeometry before computeBoundingSphere()
  function sanitizeGeometry(g) {
    const pos = g?.attributes?.position;
    if (!pos) return g;
    const arr = pos.array;
    let fixed = false;
    for (let i = 0; i < arr.length; i++) {
      if (!Number.isFinite(arr[i])) { arr[i] = 0; fixed = true; }
    }
    if (fixed) pos.needsUpdate = true;
    const norm = g.attributes.normal;
    if (norm) {
      const na = norm.array;
      let nf = false;
      for (let i = 0; i < na.length; i += 3) {
        if (!Number.isFinite(na[i]) || !Number.isFinite(na[i + 1]) || !Number.isFinite(na[i + 2])) {
          na[i] = 0; na[i + 1] = 1; na[i + 2] = 0; nf = true;
        }
      }
      if (nf) norm.needsUpdate = true;
    }
    return g;
  }

  class PL {
    constructor(pts, closed = false) {
      this.p = pts.slice();
      if (closed) this.p.push(pts[0]);
      this.closed = closed;
      this.c = [0];
      for (let i = 1; i < this.p.length; i++) {
        this.c.push(this.c[i - 1] + Math.hypot(this.p[i][0] - this.p[i - 1][0], this.p[i][1] - this.p[i - 1][1]));
      }
      this.L = this.c[this.c.length - 1];
    }
    atInto(s, out) {
      const L = this.L;
      if (this.closed) s = (L > 0 && Number.isFinite(s)) ? ((s % L) + L) % L : 0;
      else s = !(s > 0) ? 0 : (s > L ? L : s);
      let lo = 0, hi = this.c.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (this.c[m] <= s) lo = m; else hi = m;
      }
      const a = this.p[lo], b = this.p[hi], l = this.c[hi] - this.c[lo] || 1, t = (s - this.c[lo]) / l;
      out[0] = a[0] + (b[0] - a[0]) * t;
      out[1] = a[1] + (b[1] - a[1]) * t;
      out[2] = (b[0] - a[0]) / l;
      out[3] = (b[1] - a[1]) / l;
      return out;
    }
    at(s) {
      return this.atInto(s, [0, 0, 0, 0]);
    }
    normals() {
      const n = this.p.length, out = [];
      for (let i = 0; i < n; i++) {
        const a = this.p[Math.max(0, i - 1)], b = this.p[i], c = this.p[Math.min(n - 1, i + 1)];
        let t1 = [b[0] - a[0], b[1] - a[1]], t2 = [c[0] - b[0], c[1] - b[1]];
        const l1 = Math.hypot(t1[0], t1[1]) || 1, l2 = Math.hypot(t2[0], t2[1]) || 1;
        t1 = [t1[0] / l1, t1[1] / l1]; t2 = [t2[0] / l2, t2[1] / l2];
        if (i === 0) t1 = t2; if (i === n - 1) t2 = t1;
        let tx = t1[0] + t2[0], tz = t1[1] + t2[1];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const nx = tz, nz = -tx, dot = nx * t1[1] - nz * t1[0];
        const m = 1 / Math.max(0.68, Math.abs(dot));
        out.push([nx * m, nz * m]);
      }
      return out;
    }
    offset(d) {
      const N = this.normals();
      return new PL(this.p.slice(0, this.closed ? -1 : undefined).map((p, i) => [p[0] + N[i][0] * d, p[1] + N[i][1] * d]), this.closed);
    }
    reversed() {
      return new PL(this.p.slice().reverse());
    }
  }

  function colorize(g, fn) {
    if (g.attributes.uv) g.deleteAttribute('uv');
    const p = g.attributes.position, c = new Float32Array(p.count * 3), cc = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const col = fn(p.getX(i), p.getY(i), p.getZ(i), i);
      cc.setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace);
      c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  }

  const FT = [];
  const addFeat = (kind, rec, c, top) => { FT.push({ kind, rec, c, top }); return FT.length - 1; };

  Object.assign(ctx, {
    FT, PL, R, addFeat, areaR, centroid, colorize, hj, inRing, mulberry, orient, pick, rr, sanitizeGeometry,
  });
}
