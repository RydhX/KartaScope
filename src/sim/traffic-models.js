import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildExtraVehicleGeometries } from './traffic-models-extra.js';

/**
 * Redesigned Jakarta 3D Vehicle Library (Sculpted Close-Up Hi-LOD + Lean Box Lo-LOD)
 *
 * Orientation contract:
 *  +X = forward nose, +Y = up (tire bottom sits at y = 0.0), +Z = right side
 * Shader attributes:
 *  aLight: 0 = surface, 1 = headlight, 2 = brake/taillight, 3 = LED matrix / taxi crown / amber clearance
 *  aPaint: 0 = fixed vertex color (glass, tires, metal, livery, cab), 1 = multiplied by instanceColor
 *  aMatId: 0 = metallic clearcoat paint, 1 = deep tinted glass, 2 = matte rubber tire, 3 = chrome/alloy, 4 = matte ABS trim/bumper, 5 = brushed corrugated aluminum
 */
export function buildVehicleGeometries({ colorize, fillAttr }) {
  /* Shared Jakarta Material Swatches */
  const TJW = [0.95, 0.955, 0.95];
  const TJB = [0.06, 0.25, 0.64];
  const TJS = [0.14, 0.54, 0.86];
  const DK = [0.065, 0.095, 0.135];
  const CHRM = [0.78, 0.80, 0.84];
  const TRIM = [0.10, 0.105, 0.12];
  const BUMP = [0.145, 0.155, 0.175];
  const HEAD = [1.0, 0.96, 0.88];
  const TAIL = [0.90, 0.07, 0.05];
  const AMB = [1.0, 0.62, 0.14];

  const inferMatId = (col, mid) => {
    if (mid >= 0) return mid;
    if (col === DK) return 1;
    if (col === CHRM) return 3;
    if (col === TRIM || col === BUMP) return 4;
    return 0;
  };

  const prep = (raw, col, li = 0, pt = 0, mid = -1) => {
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();
    colorize(g, () => col);
    fillAttr(g, 'aLight', 1, [li]);
    fillAttr(g, 'aPaint', 1, [pt]);
    fillAttr(g, 'aMatId', 1, [inferMatId(col, mid)]);
    return g;
  };

  /* Automotive tumblehome taper: narrows cabin/greenhouse width smoothly toward roofline */
  const taperZ = (g, y0, y1, topScale = 0.84) => {
    const p = g.attributes.position, span = Math.max(0.05, y1 - y0);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y > y0) {
        const t = Math.min(1, (y - y0) / span);
        const s = 1 - (1 - topScale) * (t * t * (3 - 2 * t));
        p.setZ(i, p.getZ(i) * s);
      }
    }
    g.computeVertexNormals();
    return g;
  };

  const box = (w, h, d, x, y, z, col, li = 0, pt = 0, rz = 0, rx = 0, mid = -1) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    return prep(g, col, li, pt, mid);
  };

  /* Subdivide long straight segments of a 2D side silhouette so 3D plan-view & wheel-arch sculpting bends smoothly! */
  const subdividePts = (pts, maxSeg = 0.28) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      out.push(a);
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d > maxSeg) {
        const n = Math.min(10, Math.ceil(d / maxSeg));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
      }
    }
    return out;
  };

  /* 3D Automotive Hull Sculptor: plan-view nose/tail corner rounding, hood/roof centerline crowning,
     beltline tumblehome swell, rocker sill tuck-in, and 3D flared wheel-arch shoulders! */
  const sculptBody = (g, opts = {}) => {
    const {
      noseTaper = 0.14, tailTaper = 0.11, endFrac = 0.22,
      crownY = 0.045, swell = 0.04, rockerTuck = 0.05,
      wheelXs = null, wheelR = 0.34, flare = 0.042
    } = opts;
    const p = g.attributes.position;
    let xMin = 1e9, xMax = -1e9, yMin = 1e9, yMax = -1e9, zMax = 0.01;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = Math.abs(p.getZ(i));
      if (x < xMin) xMin = x; if (x > xMax) xMax = x;
      if (y < yMin) yMin = y; if (y > yMax) yMax = y;
      if (z > zMax) zMax = z;
    }
    const xLen = Math.max(0.2, xMax - xMin), yLen = Math.max(0.1, yMax - yMin);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const u = (x - xMin) / xLen;       // 0 at rear -> 1 at front nose
      const v = (y - yMin) / yLen;       // 0 at sill -> 1 at belt/roof
      const z01 = Math.min(1, Math.abs(z) / zMax);
      let zScale = 1.0;
      /* Smooth plan-view corner rounding at front nose & rear bumper */
      if (u > 1 - endFrac && noseTaper > 0) {
        const k = (u - (1 - endFrac)) / endFrac;
        zScale -= noseTaper * k * k;
      } else if (u < endFrac && tailTaper > 0) {
        const k = (endFrac - u) / endFrac;
        zScale -= tailTaper * k * k;
      }
      /* Organic beltline swell & lower rocker sill tuck-in */
      zScale += swell * Math.sin(v * Math.PI) - rockerTuck * (1 - v) * (1 - v);
      /* Sculpted 3D fender flare shoulders arching smoothly above wheel wells */
      if (wheelXs && z01 > 0.65) {
        for (let wi = 0; wi < wheelXs.length; wi++) {
          const dx = x - wheelXs[wi], dy = y - (wheelR + 0.06);
          const dist = Math.hypot(dx, dy);
          if (dist < wheelR * 1.48 && y > wheelR * 0.45) {
            const wK = Math.cos(Math.min(1, dist / (wheelR * 1.48)) * Math.PI * 0.5);
            zScale += flare * wK * wK;
          }
        }
      }
      /* Subtle convex sheet-metal hood & roof crown arch along centerline z=0 */
      const yLift = crownY * v * (1 - z01 * z01);
      p.setXYZ(i, x, y + yLift, z * zScale);
    }
    g.computeVertexNormals();
    return g;
  };

  /* Arched dark ABS fender-flare brows hugging upper wheel openings (SUV, Crossover, Patwal, EV, Van) */
  const addWheelFlares = (parts, xs, yC, r, zSurf, col = TRIM) => {
    for (const x of xs) {
      for (const sd of [-1, 1]) {
        const g = new THREE.TorusGeometry(r + 0.055, 0.038, 6, 10, Math.PI * 1.04);
        g.rotateZ(-0.02);
        g.translate(x, yC, sd * zSurf);
        parts.push(prep(g, col, 0, 0, 4));
      }
    }
  };

  const ext = (pts, depth, bev, col, li = 0, pt = 0, zOff = 0, mid = -1, sculpt = null) => {
    const cleanPts = sculpt ? subdividePts(pts, 0.34) : pts;
    const sh = new THREE.Shape(cleanPts.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(sh, {
      depth,
      bevelEnabled: bev > 0,
      bevelThickness: bev,
      bevelSize: bev,
      bevelSegments: bev > 0 ? 3 : 0,
      curveSegments: 5
    });
    g.translate(0, 0, -depth * 0.5 + zOff);
    if (sculpt) sculptBody(g, sculpt);
    else g.computeVertexNormals();
    return prep(g, col, li, pt, mid);
  };

  const cyl = (rTop, rBot, h, seg, x, y, z, col, li = 0, pt = 0, rotAxis = 'x', rotAng = Math.PI * 0.5, mid = -1) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, Math.min(seg, 14));
    if (rotAxis === 'x' && rotAng) g.rotateX(rotAng);
    else if (rotAxis === 'z' && rotAng) g.rotateZ(rotAng);
    g.translate(x, y, z);
    return prep(g, col, li, pt, mid);
  };

  const cap = (r, l, x, y, z, col, li = 0, pt = 0, rz = 0, rx = 0, mid = -1) => {
    const g = new THREE.CapsuleGeometry(r, l, 2, 8);
    if (rz) g.rotateZ(rz);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    return prep(g, col, li, pt, mid);
  };

  const ball = (r, x, y, z, col, li = 0, pt = 0, sx = 1, sy = 1, sz = 1, mid = -1) => {
    const g = new THREE.SphereGeometry(r, 10, 7);
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    g.translate(x, y, z);
    return prep(g, col, li, pt, mid);
  };

  /* Wheel with recessed wheel-well liner (ABS=4), round 12-seg rubber tire (2), 5-spoke concave alloy rim (3) & dark hub (4) */
  const wheelSet = (parts, xs, zOff, r = 0.32, w = 0.22, archZ = null, rimCol = [0.78, 0.80, 0.84], dual = false) => {
    for (const x of xs) {
      for (const sd of [-1, 1]) {
        if (archZ !== null) {
          parts.push(cyl(r + 0.088, r + 0.088, 0.055, 12, x, r + 0.02, sd * archZ, [0.045, 0.048, 0.055], 0, 0, 'x', Math.PI * 0.5, 4));
        }
        parts.push(cyl(r, r, w, 12, x, r, sd * zOff, [0.045, 0.048, 0.054], 0, 0, 'x', Math.PI * 0.5, 2));
        if (dual) {
          parts.push(cyl(r, r, w * 0.92, 12, x, r, sd * (zOff - w * 1.06), [0.045, 0.048, 0.054], 0, 0, 'x', Math.PI * 0.5, 2));
        }
        /* Dark concave brake barrel + outer machined alloy rim ring + 5 star spokes + center hub */
        const zRim = sd * (zOff + w * 0.5 + 0.006);
        parts.push(cyl(r * 0.64, r * 0.64, 0.022, 12, x, r, zRim, [0.16, 0.17, 0.20], 0, 0, 'x', Math.PI * 0.5, 4));
        const ringG = new THREE.TorusGeometry(r * 0.59, r * 0.07, 6, 12);
        ringG.translate(x, r, sd * (zOff + w * 0.5 + 0.012));
        parts.push(prep(ringG, rimCol, 0, 0, 3));
        for (let sp = 0; sp < 5; sp++) {
          const a = (sp / 5) * Math.PI * 2;
          parts.push(box(r * 0.56, r * 0.11, 0.024, x + Math.cos(a) * r * 0.27, r + Math.sin(a) * r * 0.27, sd * (zOff + w * 0.5 + 0.015), rimCol, 0, 0, a, 0, 3));
        }
        parts.push(cyl(r * 0.19, r * 0.19, 0.032, 8, x, r, sd * (zOff + w * 0.5 + 0.018), [0.22, 0.24, 0.27], 0, 0, 'x', Math.PI * 0.5, 4));
      }
    }
  };

  /* Fast box-LOD builder (used when zoom < 1.25) */
  const vehGeo = (parts) => mergeGeometries(parts.map(([w, h, d, x, y, z, col, li = 0, pt = 0, mid = -1]) => box(w, h, d, x, y, z, col, li, pt, 0, 0, mid)));
  const boxWheels = (xs, zw, r = 0.33, wd = 0.22) => xs.flatMap(x => [
    [r * 2, r * 2, wd, x, r, zw, [0.05, 0.05, 0.06], 0, 0, 2],
    [r * 2, r * 2, wd, x, r, -zw, [0.05, 0.05, 0.06], 0, 0, 2]
  ]);

  /* =====================================================================
     1. CAR — Sculpted Modern Jakarta MPV / Crossover (Avanza / Innova Zenix / HR-V)
     ===================================================================== */
  const buildCar = () => {
    const P = [];
    /* Lower matte skid/rocker sill + main sculpted body */
    P.push(box(3.96, 0.13, 1.72, -0.02, 0.31, 0, TRIM));
    P.push(ext([
      [-2.10, 0.34], [2.04, 0.34], [2.16, 0.50], [2.14, 0.80],
      [1.86, 0.96], [1.14, 1.05], [-1.88, 1.09], [-2.12, 0.94], [-2.16, 0.52]
    ], 1.62, 0.075, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.16, tailTaper: 0.12, crownY: 0.055, swell: 0.05, wheelXs: [1.34, -1.32], wheelR: 0.32 }));
    /* Recessed dark greenhouse cabin with tumblehome taper + sculpted crowned roof */
    P.push(taperZ(ext([
      [-1.96, 1.01], [1.12, 1.01], [0.46, 1.54], [-1.68, 1.58], [-1.96, 1.38]
    ], 1.52, 0.04, DK, 0, 0, 0, 1, { noseTaper: 0.12, tailTaper: 0.10, crownY: 0.04, swell: 0.02, rockerTuck: 0 }), 1.01, 1.60, 0.84));
    P.push(taperZ(ext([
      [-1.70, 1.55], [0.46, 1.52], [0.34, 1.63], [-1.62, 1.66]
    ], 1.32, 0.035, [1, 1, 1], 0, 1, 0, 0, { noseTaper: 0.10, tailTaper: 0.08, crownY: 0.045, swell: 0, rockerTuck: 0 }), 1.50, 1.68, 0.95));
    addWheelFlares(P, [1.34, -1.32], 0.34, 0.33, 0.89);
    /* Painted A / C / D pillars & thin B pillar for true automotive window framing */
    for (const sd of [-1, 1]) {
      P.push(box(0.11, 0.62, 0.055, 0.82, 1.29, sd * 0.71, [1, 1, 1], 0, 1, 0.76, sd * -0.18)); // A-pillar
      P.push(box(0.08, 0.52, 0.04, -0.14, 1.31, sd * 0.71, TRIM, 0, 0, 0, sd * -0.18));         // B-pillar
      P.push(box(0.11, 0.52, 0.055, -1.06, 1.31, sd * 0.71, TRIM, 0, 0, 0, sd * -0.18));        // C-pillar
      P.push(box(0.16, 0.48, 0.055, -1.80, 1.31, sd * 0.70, [1, 1, 1], 0, 1, -0.45, sd * -0.18)); // D-pillar
      /* Roof rails, wing mirrors & beltline chrome trim */
      P.push(box(1.72, 0.045, 0.045, -0.66, 1.67, sd * 0.54, CHRM));
      P.push(box(0.15, 0.095, 0.14, 0.90, 1.07, sd * 0.90, [1, 1, 1], 0, 1));
      P.push(box(0.08, 0.04, 0.10, 0.92, 1.02, sd * 0.82, TRIM));
      P.push(box(0.18, 0.04, 0.035, 0.28, 0.92, sd * 0.89, CHRM));
      P.push(box(0.18, 0.04, 0.035, -0.68, 0.93, sd * 0.89, CHRM));
    }
    /* Shark-fin antenna */
    P.push(box(0.18, 0.09, 0.045, -1.32, 1.69, 0, TRIM, 0, 0, -0.25));
    /* Front grille, chrome trim bar, lower air dam, skid plate, headlamps & fog lamps */
    P.push(box(0.06, 0.24, 1.06, 2.21, 0.62, 0, TRIM));
    P.push(box(0.07, 0.045, 1.12, 2.22, 0.74, 0, CHRM));
    P.push(box(0.08, 0.11, 0.88, 2.20, 0.39, 0, BUMP));
    P.push(box(0.05, 0.12, 0.44, 2.22, 0.46, 0, [0.95, 0.95, 0.95])); // plate
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.13, 0.38, 2.18, 0.76, sd * 0.60, HEAD, 1));
      P.push(box(0.06, 0.08, 0.16, 2.18, 0.46, sd * 0.64, [0.95, 0.95, 0.90], 1));
      P.push(box(0.08, 0.17, 0.44, -2.21, 0.88, sd * 0.60, TAIL, 2));
    }
    /* Rear lightbar bridge, bumper diffuser & rear plate */
    P.push(box(0.05, 0.055, 0.88, -2.22, 0.89, 0, [0.55, 0.06, 0.05], 2));
    P.push(box(0.10, 0.16, 1.56, -2.18, 0.41, 0, BUMP));
    P.push(box(0.05, 0.12, 0.42, -2.22, 0.66, 0, [0.94, 0.94, 0.94]));
    wheelSet(P, [1.34, -1.32], 0.80, 0.32, 0.22, 0.89);
    return mergeGeometries(P);
  };

  /* =====================================================================
     1B. HATCH — Compact Jakarta Hatchback (Honda Brio / Toyota Agya / Jazz)
     ===================================================================== */
  const buildHatch = () => {
    const P = [];
    P.push(box(3.48, 0.11, 1.62, -0.02, 0.28, 0, TRIM));
    P.push(ext([
      [-1.78, 0.31], [1.74, 0.31], [1.86, 0.46], [1.84, 0.74],
      [1.56, 0.88], [0.96, 0.97], [-1.58, 1.02], [-1.80, 0.86], [-1.84, 0.48]
    ], 1.54, 0.068, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.17, tailTaper: 0.14, crownY: 0.05, swell: 0.05, wheelXs: [1.14, -1.16], wheelR: 0.29 }));
    P.push(taperZ(ext([
      [-1.66, 0.95], [0.94, 0.95], [0.34, 1.44], [-1.24, 1.46], [-1.66, 1.24]
    ], 1.44, 0.038, DK, 0, 0, 0, 1, { noseTaper: 0.13, tailTaper: 0.12, crownY: 0.035, swell: 0.02, rockerTuck: 0 }), 0.95, 1.48, 0.83));
    P.push(taperZ(ext([
      [-1.30, 1.44], [0.36, 1.42], [0.24, 1.51], [-1.24, 1.53]
    ], 1.24, 0.03, [1, 1, 1], 0, 1, 0, 0, { noseTaper: 0.10, tailTaper: 0.08, crownY: 0.04, swell: 0, rockerTuck: 0 }), 1.40, 1.54, 0.94));
    addWheelFlares(P, [1.14, -1.16], 0.31, 0.30, 0.84);
    P.push(box(0.24, 0.055, 1.22, -1.34, 1.50, 0, [1, 1, 1], 0, 1, 0.12)); // rear hatch spoiler lip
    for (const sd of [-1, 1]) {
      P.push(box(0.10, 0.56, 0.05, 0.65, 1.21, sd * 0.67, [1, 1, 1], 0, 1, 0.78, sd * -0.18));
      P.push(box(0.07, 0.48, 0.04, -0.22, 1.22, sd * 0.67, TRIM, 0, 0, 0, sd * -0.18));
      P.push(box(0.14, 0.48, 0.05, -1.36, 1.21, sd * 0.66, [1, 1, 1], 0, 1, -0.58, sd * -0.18));
      P.push(box(0.13, 0.085, 0.13, 0.72, 1.00, sd * 0.84, [1, 1, 1], 0, 1));
      P.push(box(0.07, 0.12, 0.34, 1.88, 0.72, sd * 0.55, HEAD, 1));
      P.push(box(0.07, 0.18, 0.36, -1.87, 0.84, sd * 0.56, TAIL, 2));
    }
    P.push(box(0.06, 0.22, 0.94, 1.90, 0.56, 0, TRIM));
    P.push(box(0.07, 0.04, 0.98, 1.91, 0.66, 0, CHRM));
    P.push(box(0.09, 0.14, 1.44, -1.86, 0.38, 0, BUMP));
    wheelSet(P, [1.14, -1.16], 0.76, 0.29, 0.20, 0.84);
    return mergeGeometries(P);
  };

  /* =====================================================================
     1C. SUV — Tall Jakarta Ladder-Frame SUV (Toyota Fortuner / Pajero Sport)
     ===================================================================== */
  const buildSuv = () => {
    const P = [];
    P.push(box(4.24, 0.16, 1.84, -0.02, 0.38, 0, TRIM)); // elevated rocker & side step
    for (const sd of [-1, 1]) P.push(box(2.12, 0.06, 0.16, -0.02, 0.36, sd * 0.96, CHRM)); // running board
    P.push(ext([
      [-2.24, 0.42], [2.18, 0.42], [2.32, 0.60], [2.30, 0.98],
      [2.00, 1.14], [1.16, 1.20], [-2.02, 1.24], [-2.26, 1.08], [-2.30, 0.62]
    ], 1.76, 0.08, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.14, tailTaper: 0.11, crownY: 0.055, swell: 0.045, wheelXs: [1.44, -1.42], wheelR: 0.38, flare: 0.055 }));
    P.push(taperZ(ext([
      [-2.08, 1.16], [1.14, 1.16], [0.54, 1.76], [-1.84, 1.80], [-2.08, 1.56]
    ], 1.62, 0.042, DK, 0, 0, 0, 1, { noseTaper: 0.12, tailTaper: 0.10, crownY: 0.04, swell: 0.02, rockerTuck: 0 }), 1.16, 1.80, 0.86));
    P.push(taperZ(ext([
      [-1.88, 1.78], [0.54, 1.75], [0.42, 1.87], [-1.80, 1.90]
    ], 1.44, 0.038, [1, 1, 1], 0, 1, 0, 0, { noseTaper: 0.10, tailTaper: 0.08, crownY: 0.045, swell: 0, rockerTuck: 0 }), 1.74, 1.90, 0.96));
    addWheelFlares(P, [1.44, -1.42], 0.40, 0.39, 0.96);
    for (const sd of [-1, 1]) {
      P.push(box(0.12, 0.68, 0.06, 0.86, 1.48, sd * 0.77, [1, 1, 1], 0, 1, 0.70, sd * -0.15));
      P.push(box(0.09, 0.60, 0.045, -0.12, 1.50, sd * 0.77, TRIM, 0, 0, 0, sd * -0.15));
      P.push(box(0.12, 0.60, 0.055, -1.08, 1.50, sd * 0.77, TRIM, 0, 0, 0, sd * -0.15));
      P.push(box(0.18, 0.56, 0.06, -1.94, 1.50, sd * 0.76, [1, 1, 1], 0, 1, -0.35, sd * -0.15));
      P.push(box(2.04, 0.055, 0.055, -0.68, 1.92, sd * 0.60, CHRM)); // roof rails
      P.push(box(0.16, 0.11, 0.15, 0.94, 1.24, sd * 0.98, [1, 1, 1], 0, 1));
      P.push(box(0.20, 0.045, 0.04, 0.28, 1.06, sd * 0.96, CHRM));
      P.push(box(0.20, 0.045, 0.04, -0.74, 1.06, sd * 0.96, CHRM));
      P.push(box(0.09, 0.15, 0.42, 2.34, 0.92, sd * 0.64, HEAD, 1));
      P.push(box(0.09, 0.20, 0.48, -2.35, 1.02, sd * 0.64, TAIL, 2));
    }
    P.push(box(0.08, 0.34, 1.18, 2.36, 0.78, 0, TRIM));
    P.push(box(0.09, 0.06, 1.22, 2.37, 0.90, 0, CHRM));
    P.push(box(0.12, 0.15, 1.10, 2.35, 0.48, 0, CHRM)); // silver front skid plate
    P.push(box(0.12, 0.20, 1.72, -2.32, 0.50, 0, BUMP));
    P.push(box(0.20, 0.10, 0.05, -1.44, 1.94, 0, TRIM, 0, 0, -0.22));
    wheelSet(P, [1.44, -1.42], 0.87, 0.38, 0.26, 0.96);
    return mergeGeometries(P);
  };

  /* =====================================================================
     1D. PICKUP — Jakarta Utility Pickup (Hilux / Mitsubishi L300 / Gran Max Bak)
     ===================================================================== */
  const buildPickup = () => {
    const P = [];
    P.push(box(4.42, 0.16, 1.66, -0.04, 0.38, 0, TRIM));
    /* Forward sculpted double/single cab */
    P.push(ext([
      [0.02, 0.42], [2.16, 0.42], [2.28, 0.58], [2.26, 0.96],
      [1.92, 1.12], [1.22, 1.18], [0.02, 1.18]
    ], 1.68, 0.065, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.14, tailTaper: 0, crownY: 0.04, swell: 0.035, wheelXs: [1.46], wheelR: 0.35 }));
    addWheelFlares(P, [1.46, -1.36], 0.37, 0.36, 0.92);
    P.push(taperZ(ext([
      [0.08, 1.14], [1.20, 1.14], [0.76, 1.72], [0.08, 1.74]
    ], 1.56, 0.038, DK, 0, 0, 0, 1), 1.14, 1.74, 0.86));
    P.push(taperZ(ext([
      [0.06, 1.72], [0.76, 1.70], [0.68, 1.80], [0.06, 1.82]
    ], 1.40, 0.032, [1, 1, 1], 0, 1, 0, 0), 1.68, 1.82, 0.95));
    /* Open steel cargo bed (floor, side walls, tailgate) + strapped tarped cargo bundle */
    P.push(box(2.26, 0.14, 1.74, -1.16, 0.62, 0, TRIM));
    for (const sd of [-1, 1]) {
      P.push(box(2.26, 0.54, 0.10, -1.16, 0.92, sd * 0.84, [1, 1, 1], 0, 1));
      P.push(box(2.28, 0.05, 0.12, -1.16, 1.20, sd * 0.84, TRIM)); // bed rail cap
      P.push(box(0.14, 0.10, 0.14, 1.04, 1.22, sd * 0.92, TRIM));
      P.push(box(0.08, 0.15, 0.38, 2.30, 0.88, sd * 0.60, HEAD, 1));
      P.push(box(0.08, 0.22, 0.24, -2.31, 0.86, sd * 0.76, TAIL, 2));
    }
    P.push(box(0.10, 0.54, 1.76, -2.26, 0.92, 0, [1, 1, 1], 0, 1)); // rear tailgate
    P.push(box(0.12, 0.18, 1.76, -2.28, 0.48, 0, BUMP));
    P.push(box(0.08, 0.30, 1.12, 2.32, 0.76, 0, TRIM));
    P.push(box(0.09, 0.05, 1.14, 2.33, 0.88, 0, CHRM));
    /* Strapped blue/olive tarpaulin cargo load inside open bed */
    P.push(ext([[-2.04, 0.68], [-0.22, 0.68], [-0.34, 1.32], [-1.92, 1.26]], 1.44, 0.06, [0.22, 0.34, 0.48], 0, 0, 0, 4));
    /* Steel headache rack / rollbar behind cab */
    for (const sd of [-1, 1]) P.push(cyl(0.032, 0.032, 0.62, 6, -0.02, 1.48, sd * 0.72, TRIM, 0, 0, 'x', 0, 4));
    P.push(cyl(0.032, 0.032, 1.46, 6, -0.02, 1.78, 0, TRIM, 0, 0, 'x', Math.PI * 0.5, 4));
    wheelSet(P, [1.46, -1.36], 0.84, 0.35, 0.24, 0.92);
    return mergeGeometries(P);
  };

  /* =====================================================================
     2. TAXI — Executive Jakarta Sedan (Bluebird / Green SM EV / Silverbird)
     ===================================================================== */
  const buildTaxi = () => {
    const P = [];
    P.push(box(4.06, 0.12, 1.70, -0.02, 0.29, 0, TRIM));
    P.push(ext([
      [-2.22, 0.32], [2.14, 0.32], [2.26, 0.48], [2.23, 0.76],
      [1.82, 0.90], [1.14, 0.98], [-1.52, 1.00], [-2.18, 0.92], [-2.26, 0.78], [-2.28, 0.46]
    ], 1.64, 0.065, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.17, tailTaper: 0.14, crownY: 0.055, swell: 0.05, wheelXs: [1.40, -1.36], wheelR: 0.31 }));
    /* Sleek 3-box sedan cabin with curved tumblehome & crowned roof */
    P.push(taperZ(ext([
      [-1.42, 0.96], [1.08, 0.96], [0.42, 1.46], [-0.96, 1.48]
    ], 1.50, 0.04, DK, 0, 0, 0, 1, { noseTaper: 0.14, tailTaper: 0.12, crownY: 0.035, swell: 0.02, rockerTuck: 0 }), 0.96, 1.50, 0.83));
    P.push(taperZ(ext([
      [-0.98, 1.46], [0.44, 1.45], [0.34, 1.54], [-0.90, 1.55]
    ], 1.28, 0.03, [1, 1, 1], 0, 1, 0, 0, { noseTaper: 0.10, tailTaper: 0.10, crownY: 0.04, swell: 0, rockerTuck: 0 }), 1.44, 1.56, 0.95));
    addWheelFlares(P, [1.40, -1.36], 0.33, 0.32, 0.88);
    for (const sd of [-1, 1]) {
      P.push(box(0.10, 0.56, 0.05, 0.76, 1.23, sd * 0.70, [1, 1, 1], 0, 1, 0.78, sd * -0.18));
      P.push(box(0.07, 0.46, 0.035, -0.18, 1.24, sd * 0.70, TRIM, 0, 0, 0, sd * -0.18));
      P.push(box(0.12, 0.52, 0.05, -1.16, 1.23, sd * 0.70, [1, 1, 1], 0, 1, -0.68, sd * -0.18));
      P.push(box(0.14, 0.085, 0.13, 0.88, 1.02, sd * 0.89, [1, 1, 1], 0, 1));
      /* Subtle lower door chrome strip */
      P.push(box(2.1, 0.04, 0.03, -0.04, 0.56, sd * 0.89, CHRM));
    }
    /* Illuminated Jakarta Taxi Roof Crown (plinth + sculpted glowing sign) */
    P.push(box(0.38, 0.055, 0.64, -0.18, 1.58, 0, TRIM));
    P.push(ext([
      [-0.32, 1.60], [-0.04, 1.60], [-0.10, 1.78], [-0.26, 1.78]
    ], 0.56, 0.025, [1.0, 0.94, 0.72], 3, 0, 0));
    /* Front grille, chrome trim, headlamps & rear taillights */
    P.push(box(0.06, 0.20, 1.04, 2.30, 0.58, 0, TRIM));
    P.push(box(0.07, 0.04, 1.08, 2.31, 0.69, 0, CHRM));
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.12, 0.36, 2.27, 0.71, sd * 0.59, HEAD, 1));
      P.push(box(0.08, 0.15, 0.42, -2.31, 0.82, sd * 0.58, TAIL, 2));
    }
    P.push(box(0.08, 0.14, 1.54, -2.29, 0.40, 0, BUMP));
    wheelSet(P, [1.40, -1.36], 0.79, 0.31, 0.21, 0.88);
    return mergeGeometries(P);
  };

  /* =====================================================================
     3. BOXVAN — Jakarta Gran Max / L300 Aluminium Cargo Van
     ===================================================================== */
  const buildBoxvan = () => {
    const P = [];
    /* Steel ladder chassis & rear bumper */
    P.push(box(4.62, 0.18, 1.62, -0.05, 0.54, 0, [0.14, 0.15, 0.17]));
    /* Sculpted white semi-forward cab */
    P.push(ext([
      [0.88, 0.50], [2.26, 0.50], [2.42, 0.68], [2.40, 1.18],
      [2.16, 1.88], [1.96, 2.02], [0.92, 2.04]
    ], 1.68, 0.055, [0.94, 0.945, 0.94], 0, 0, 0, -1, { noseTaper: 0.10, tailTaper: 0, crownY: 0.035, swell: 0.025 }));
    /* Aerodynamic cab roof wind fairing bridging to cargo box */
    P.push(ext([
      [0.88, 2.04], [1.92, 2.02], [1.08, 2.54], [0.88, 2.56]
    ], 1.66, 0.03, [0.90, 0.91, 0.92]));
    /* Windshield & side door windows */
    P.push(box(0.10, 0.68, 1.56, 2.31, 1.56, 0, DK, 0, 0, 0.26));
    for (const sd of [-1, 1]) {
      P.push(box(0.84, 0.60, 0.05, 1.52, 1.58, sd * 0.935, DK));
      /* Wing mirrors on tubular brackets */
      P.push(box(0.12, 0.24, 0.07, 2.28, 1.50, sd * 1.02, TRIM));
      P.push(box(0.24, 0.035, 0.16, 2.22, 1.56, sd * 0.94, TRIM));
    }
    /* Front grille & heavy black bumper */
    P.push(box(0.08, 0.28, 1.38, 2.45, 1.00, 0, TRIM));
    P.push(box(0.18, 0.28, 1.84, 2.42, 0.62, 0, BUMP));
    /* Tall corrugated aluminium cargo box (tinted by instanceColor, aMatId=5 brushed aluminum!) */
    P.push(box(3.32, 2.02, 1.94, -0.82, 1.66, 0, [1, 1, 1], 0, 1, 0, 0, 5));
    /* Corner extrusion rails + 6 vertical corrugation ribs per side */
    P.push(box(3.36, 0.08, 1.98, -0.82, 2.66, 0, CHRM));
    P.push(box(3.36, 0.09, 1.98, -0.82, 0.66, 0, CHRM));
    for (let i = 0; i < 6; i++) {
      const rx = -2.20 + i * 0.55;
      for (const sd of [-1, 1]) {
        P.push(box(0.06, 1.92, 0.04, rx, 1.66, sd * 0.985, [0.84, 0.86, 0.88], 0, 1, 0, 0, 5));
      }
    }
    /* Rear double-door vertical seam + rubber dock bumpers */
    P.push(box(0.04, 1.96, 0.05, -2.49, 1.66, 0, TRIM));
    P.push(box(0.12, 0.22, 1.92, -2.48, 0.56, 0, BUMP));
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.16, 0.34, 2.46, 0.88, sd * 0.66, HEAD, 1));
      P.push(box(0.08, 0.20, 0.38, -2.50, 0.78, sd * 0.72, TAIL, 2));
      P.push(box(0.06, 0.10, 0.14, -2.50, 2.58, sd * 0.84, TAIL, 2)); // upper marker lights
    }
    wheelSet(P, [1.62, -1.36], 0.82, 0.34, 0.24, null, [0.64, 0.66, 0.69]);
    return mergeGeometries(P);
  };

  /* =====================================================================
     4. TRUCK — Jakarta Hino Dutro / Mitsubishi Fuso Canter Cargo Truck
     ===================================================================== */
  const buildTruck = () => {
    const P = [];
    const CAB = [0.95, 0.72, 0.12]; // Iconic yellow/amber Indonesian Colt Diesel / Hino cab
    /* Heavy steel ladder frame + underrun side guards */
    P.push(box(7.55, 0.30, 1.96, -0.25, 0.78, 0, [0.11, 0.12, 0.14]));
    for (const sd of [-1, 1]) {
      P.push(box(2.55, 0.12, 0.07, 0.32, 0.56, sd * 1.12, [0.68, 0.70, 0.72]));
      P.push(box(2.55, 0.12, 0.07, 0.32, 0.76, sd * 1.12, [0.68, 0.70, 0.72]));
    }
    /* Cylindrical aluminium fuel tank (right) + battery/exhaust box (left) */
    P.push(cyl(0.24, 0.24, 1.18, 10, 0.72, 0.64, 0.94, [0.66, 0.69, 0.73], 0, 0, 'z', Math.PI * 0.5));
    P.push(box(0.75, 0.38, 0.42, 0.88, 0.66, -0.94, [0.18, 0.19, 0.21]));
    P.push(cyl(0.065, 0.065, 1.95, 7, 1.72, 1.75, -1.04, CHRM, 0, 0, 'x', 0)); // vertical exhaust stack
    /* Sculpted tilt cab with angled aerodynamic nose */
    P.push(ext([
      [1.82, 0.74], [3.84, 0.74], [3.96, 0.96], [3.94, 1.56],
      [3.74, 2.58], [3.50, 2.74], [1.88, 2.76]
    ], 2.18, 0.065, CAB, 0, 0, 0, -1, { noseTaper: 0.08, tailTaper: 0, crownY: 0.035, swell: 0.02 }));
    /* Roof sun visor & aerodynamic deflector */
    P.push(box(0.42, 0.12, 2.26, 3.80, 2.68, 0, [0.14, 0.15, 0.17], 0, 0, -0.18));
    P.push(ext([
      [1.86, 2.76], [3.22, 2.74], [2.04, 3.38], [1.86, 3.40]
    ], 2.10, 0.04, CAB));
    /* Wide panoramic windshield + side cab door windows */
    P.push(box(0.10, 0.90, 2.04, 3.86, 2.10, 0, DK, 0, 0, 0.14));
    for (const sd of [-1, 1]) {
      P.push(box(1.12, 0.78, 0.06, 2.86, 2.10, sd * 1.19, DK));
      /* Large twin truck mirrors on steel stalks */
      P.push(box(0.14, 0.46, 0.08, 3.92, 2.04, sd * 1.32, TRIM));
      P.push(box(0.32, 0.04, 0.22, 3.80, 2.26, sd * 1.22, TRIM));
      P.push(box(0.32, 0.04, 0.22, 3.80, 1.82, sd * 1.22, TRIM));
      /* Cab boarding step */
      P.push(box(0.48, 0.08, 0.22, 2.95, 0.56, sd * 1.16, CHRM));
    }
    /* Front grille slats, heavy bumper & 3 amber cab roof clearance lights */
    P.push(box(0.10, 0.46, 1.88, 3.97, 1.30, 0, TRIM));
    P.push(box(0.12, 0.06, 1.76, 3.99, 1.42, 0, CHRM));
    P.push(box(0.26, 0.36, 2.38, 3.94, 0.74, 0, [0.22, 0.23, 0.26]));
    for (const cz of [-0.55, 0, 0.55]) P.push(box(0.08, 0.09, 0.14, 3.66, 2.78, cz, AMB, 3));
    /* 5.8 m Corrugated Container / Wingbox Cargo (tinted by instanceColor, aMatId=5 brushed aluminum!) */
    P.push(box(5.78, 2.58, 2.44, -1.20, 2.22, 0, [1, 1, 1], 0, 1, 0, 0, 5));
    P.push(box(5.84, 0.10, 2.48, -1.20, 3.50, 0, CHRM));
    P.push(box(5.84, 0.11, 2.48, -1.20, 0.94, 0, CHRM));
    for (let i = 0; i < 8; i++) {
      const rx = -3.72 + i * 0.72;
      for (const sd of [-1, 1]) {
        P.push(box(0.08, 2.46, 0.05, rx, 2.22, sd * 1.23, [0.82, 0.84, 0.86], 0, 1, 0, 0, 5));
      }
    }
    /* Rear cargo doors, reflective red-white safety bar & tail lamps */
    P.push(box(0.05, 2.50, 0.06, -4.10, 2.22, 0, TRIM));
    P.push(box(0.14, 0.18, 2.28, -4.08, 0.64, 0, [0.85, 0.20, 0.14]));
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.22, 0.44, 4.02, 0.90, sd * 0.84, HEAD, 1));
      P.push(box(0.08, 0.24, 0.48, -4.11, 0.96, sd * 0.88, TAIL, 2));
      P.push(box(0.06, 0.12, 0.16, -4.11, 3.40, sd * 1.06, TAIL, 2));
    }
    /* Single front steer axle + tandem DUAL-tire rear axles */
    wheelSet(P, [2.85], 1.04, 0.46, 0.30, null, [0.68, 0.70, 0.74], false);
    wheelSet(P, [-1.52, -2.74], 1.08, 0.46, 0.28, null, [0.64, 0.66, 0.70], true);
    return mergeGeometries(P);
  };

  /* =====================================================================
     5. BUS, BUSR & BUSJOINT — Sculpted Articulated TransJakarta BRT 18 m
        Modeled directly from verified Scania K320IA / Zhongtong / BYD /
        Laksana Cityline 2 photos: curved boomerang A-pillars, raked glass,
        3D exposed panoramic windows + mullions, recessed full-height BRT
        sliding doors, 3D flared wheel arches, full-length aerodynamic roof
        HVAC/EV cowling, elephant-ear mirrors, and dynamic 7-pleat accordion!
     ===================================================================== */
  const buildBusFront = () => {
    const P = [];
    /* Sculpted white aerodynamic upper/lower main hull (tailTaper=0 mates flush into busJoint!) */
    P.push(ext([
      [-4.64, 0.56], [4.54, 0.56], [4.76, 0.82], [4.76, 1.38],
      [4.56, 2.94], [4.32, 3.20], [-4.60, 3.22], [-4.66, 3.04]
    ], 2.38, 0.065, TJW, 0, 0, 0, -1, { noseTaper: 0.075, tailTaper: 0.0, crownY: 0.05, swell: 0.015, rockerTuck: 0.02, wheelXs: [3.05, -2.75], wheelR: 0.50 }));
    addWheelFlares(P, [3.05, -2.75], 0.53, 0.52, 1.28);
    /* Lower livery rocker trim + signature curved boomerang front A-pillar frames + smile bumper (aPaint=1) */
    P.push(box(9.26, 0.16, 2.56, -0.06, 0.62, 0, [1, 1, 1], 0, 1));
    P.push(box(0.14, 0.34, 2.38, 4.78, 0.72, 0, [1, 1, 1], 0, 1)); // lower front smile bumper
    for (const sd of [-1, 1]) {
      /* Signature Laksana Cityline / Scania curved boomerang A-pillar sweeping into bumper (proud of 0.065 bevel!) */
      P.push(box(0.22, 1.72, 0.13, 4.69, 2.18, sd * 1.15, [1, 1, 1], 0, 1, 0.13));
      P.push(box(0.24, 0.62, 0.24, 4.76, 1.06, sd * 1.11, [1, 1, 1], 0, 1, -0.06));
    }
    /* Matte charcoal recessed front smile fascia panel (proud of 4.825 beveled nose -> hosts white official TransJakarta logo!) */
    P.push(box(0.10, 0.44, 1.88, 4.81, 1.16, 0, [0.13, 0.14, 0.17], 0, 0, 0, 0, 4));
    P.push(box(0.06, 0.04, 1.56, 4.86, 0.96, 0, CHRM, 0, 0, 0, 0, 3));
    /* Raked panoramic glossy front windshield (aMatId=1, proudly flush OUTSIDE 0.065 hull bevel!) + twin articulated wipers */
    P.push(ext([[4.65, 1.40], [4.84, 1.40], [4.64, 2.96], [4.47, 2.96]], 2.18, 0.0, DK, 0, 0, 0, 1));
    P.push(box(0.08, 0.38, 2.16, 4.68, 2.86, 0, [0.05, 0.06, 0.08], 0, 0, 0.13)); // recessed LED brow housing
    for (const sd of [-1, 1]) {
      P.push(box(0.03, 0.03, 0.78, 4.84, 1.56, sd * 0.42, TRIM, 0, 0, sd * 0.18)); // pantograph wipers
    }
    /* EXPOSED 3D glossy panoramic side windows (aMatId=1, Y=1.76..2.94 -> NEVER buried by lower waist wrap!) */
    P.push(box(8.88, 1.18, 2.57, -0.10, 2.35, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(8.92, 0.06, 2.58, -0.10, 1.75, 0, TRIM)); // lower window beltline rail
    P.push(box(8.92, 0.06, 2.58, -0.10, 2.95, 0, TRIM)); // upper window cant rail
    for (const mx of [-4.25, -2.72, -1.42, -0.08, 1.24, 2.56, 3.12]) {
      for (const sd of [-1, 1]) P.push(box(0.08, 1.20, 0.03, mx, 2.35, sd * 1.292, [0.11, 0.12, 0.15]));
    }
    /* EXPOSED 3D recessed High-Floor BRT Sliding Doors (dx=+3.68 front entry, dx=-3.48 wide BRT twin door)
       leaving an UNBROKEN 5.56m center waist bay [-2.62..+2.94] for HUGE official TransJakarta + JakLingko logo! */
    for (const [dx, dw] of [[3.68, 1.06], [-3.48, 1.44]]) {
      for (const sd of [-1, 1]) {
        P.push(box(dw, 2.18, 0.04, dx, 1.83, sd * 1.292, [0.08, 0.10, 0.14], 0, 0, 0, 0, 1)); // full-height glass door
        P.push(box(0.05, 2.18, 0.05, dx, 1.83, sd * 1.296, TRIM)); // center rubber door seal
        P.push(box(dw + 0.08, 0.06, 0.06, dx, 2.95, sd * 1.296, [0.22, 0.24, 0.28])); // upper sliding track
        P.push(box(dw, 0.08, 0.07, dx, 0.70, sd * 1.300, [0.95, 0.78, 0.12])); // yellow BRT boarding step
      }
    }
    /* Side lower engine/battery maintenance louver grilles */
    for (const lx of [-1.85, -0.75, 0.65, 1.75]) {
      for (const sd of [-1, 1]) P.push(box(0.56, 0.26, 0.02, lx, 0.80, sd * 1.282, [0.24, 0.26, 0.30], 0, 0, 0, 0, 4));
    }
    /* Full-length sculpted aerodynamic roof HVAC & EV battery cowling (smooth beveled crown + colored rails!) */
    P.push(ext([[-4.35, 3.22], [3.65, 3.22], [3.20, 3.54], [-4.05, 3.54]], 2.02, 0.05, [0.94, 0.95, 0.96], 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(7.80, 0.14, 0.10, -0.35, 3.32, sd * 1.06, [1, 1, 1], 0, 1)); // colored roof fairing accent rail
    }
    P.push(box(1.90, 0.04, 1.36, -2.75, 3.595, 0, [0.22, 0.25, 0.29], 0, 0, 0, 0, 4)); // rear HVAC condenser louver
    for (const fx of [-3.22, -2.28]) P.push(cyl(0.42, 0.42, 0.03, 12, fx, 3.605, 0, [0.14, 0.16, 0.19], 0, 0, 'y', 0, 4)); // twin AC fans
    P.push(box(0.76, 0.07, 0.66, 2.86, 3.58, 0, [0.96, 0.97, 0.98])); // forward roof emergency escape hatch
    P.push(box(0.30, 0.14, 0.07, 3.85, 3.30, 0, TRIM)); // GPS/telemetry shark-fin
    /* Tall sculpted forward-swept "elephant-ear" mirrors (body-colored stalks + wide housings) & triple-pod LED headlamps */
    for (const sd of [-1, 1]) {
      P.push(box(0.56, 0.08, 0.12, 4.78, 2.66, sd * 1.30, [1, 1, 1], 0, 1, -0.18)); // upper swept arm
      P.push(box(0.16, 0.56, 0.14, 5.04, 2.38, sd * 1.42, TRIM)); // tall bus mirror pod
      P.push(box(0.10, 0.14, 0.44, 4.79, 0.92, sd * 0.92, HEAD, 1, 0, -0.12)); // sculpted triple LED headlamp
      P.push(box(0.08, 0.07, 0.24, 4.80, 0.76, sd * 0.98, HEAD, 1)); // lower DRL/fog strip
      P.push(box(0.06, 0.08, 0.16, 4.46, 3.16, sd * 1.06, AMB, 3)); // amber corner roof clearance marker
    }
    /* Rear articulation frame collar (mates seamlessly into dynamic busJoint bellows!) */
    P.push(box(0.14, 2.66, 2.50, -4.64, 1.90, 0, [0.14, 0.15, 0.18], 0, 0, 0, 0, 4));
    wheelSet(P, [3.05, -2.75], 1.12, 0.50, 0.32, 1.28, CHRM);
    return mergeGeometries(P);
  };

  const buildBusRear = () => {
    const P = [];
    /* Matching sculpted rear articulated carriage (noseTaper=0 mates flush into busJoint!) */
    P.push(ext([
      [-4.50, 0.56], [4.48, 0.56], [4.52, 0.80], [4.50, 3.22],
      [-4.30, 3.22], [-4.52, 3.00], [-4.54, 0.80]
    ], 2.38, 0.065, TJW, 0, 0, 0, -1, { noseTaper: 0.0, tailTaper: 0.05, crownY: 0.05, swell: 0.015, rockerTuck: 0.02, wheelXs: [-2.45], wheelR: 0.50 }));
    addWheelFlares(P, [-2.45], 0.53, 0.52, 1.28);
    /* Lower colored rocker trim + front articulation frame collar */
    P.push(box(8.98, 0.16, 2.56, 0.0, 0.62, 0, [1, 1, 1], 0, 1));
    P.push(box(0.14, 2.66, 2.50, 4.50, 1.90, 0, [0.14, 0.15, 0.18], 0, 0, 0, 0, 4));
    /* EXPOSED 3D glossy panoramic side windows (aMatId=1) + structural mullions */
    P.push(box(8.48, 1.18, 2.57, 0.08, 2.35, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(8.52, 0.06, 2.58, 0.08, 1.75, 0, TRIM));
    P.push(box(8.52, 0.06, 2.58, 0.08, 2.95, 0, TRIM));
    for (const mx of [-3.55, -2.15, -0.75, 0.65, 2.05]) {
      for (const sd of [-1, 1]) P.push(box(0.08, 1.20, 0.03, mx, 2.35, sd * 1.292, [0.11, 0.12, 0.15]));
    }
    /* EXPOSED 3D recessed Rear BRT Twin Sliding Door (dx=+3.28) leaving UNBROKEN 6.42m rear waist [-4.17..+2.25]! */
    for (const sd of [-1, 1]) {
      P.push(box(1.44, 2.18, 0.04, 3.28, 1.83, sd * 1.292, [0.08, 0.10, 0.14], 0, 0, 0, 0, 1));
      P.push(box(0.05, 2.18, 0.05, 3.28, 1.83, sd * 1.296, TRIM));
      P.push(box(1.52, 0.06, 0.06, 3.28, 2.95, sd * 1.296, [0.22, 0.24, 0.28]));
      P.push(box(1.44, 0.08, 0.07, 3.28, 0.70, sd * 1.300, [0.95, 0.78, 0.12]));
    }
    /* Rear engine cooling side louvers (right rear corner, verified from BYD/Scania photos!) */
    for (let ly = 0.88; ly <= 1.54; ly += 0.13) {
      P.push(box(0.72, 0.045, 0.04, -3.96, ly, 1.285, [0.14, 0.16, 0.20], 0, 0, 0, 0, 4));
      P.push(box(0.72, 0.045, 0.04, -3.96, ly, -1.285, [0.14, 0.16, 0.20], 0, 0, 0, 0, 4));
    }
    /* Full-length aerodynamic rear roof cowling + twin HVAC fans + emergency escape hatch */
    P.push(ext([[-3.95, 3.22], [4.05, 3.22], [3.65, 3.54], [-3.55, 3.54]], 2.00, 0.05, [0.94, 0.95, 0.96], 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(7.40, 0.14, 0.10, 0.05, 3.32, sd * 1.05, [1, 1, 1], 0, 1));
    }
    P.push(box(1.80, 0.04, 1.34, -2.35, 3.595, 0, [0.22, 0.25, 0.29], 0, 0, 0, 0, 4));
    for (const fx of [-2.78, -1.92]) P.push(cyl(0.40, 0.40, 0.03, 12, fx, 3.605, 0, [0.14, 0.16, 0.19], 0, 0, 'y', 0, 4));
    P.push(box(0.74, 0.07, 0.64, 3.05, 3.58, 0, [0.96, 0.97, 0.98]));
    /* Sculpted rear end: upper LED recess + engine deck + triple-pod taillights on black housings + rear bumper */
    P.push(box(0.08, 0.44, 2.04, -4.58, 2.84, 0, [0.06, 0.07, 0.09]));
    P.push(box(0.10, 0.34, 2.40, -4.59, 0.76, 0, [1, 1, 1], 0, 1)); // colored rear bumper
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.48, 0.28, -4.60, 1.16, sd * 1.05, [0.09, 0.10, 0.12])); // black taillight housing
      P.push(box(0.10, 0.38, 0.20, -4.62, 1.18, sd * 1.05, TAIL, 2)); // glowing LED tail cluster
      P.push(box(0.08, 0.12, 0.18, -4.61, 3.08, sd * 1.06, TAIL, 2)); // upper brake marker
    }
    wheelSet(P, [-2.45], 1.10, 0.50, 0.30, 1.28, CHRM, true);
    return mergeGeometries(P);
  };

  /* Dynamic unit-length (X in [-0.5..+0.5]) 7-pleat crowned accordion articulation bellows (busJoint) */
  const buildBusJoint = () => {
    const P = [];
    /* Inner continuous crowned dark EPDM bellows core (flush full height Y=0.58..3.26, Z=±1.21!) */
    P.push(ext([
      [-0.50, 0.58], [0.50, 0.58], [0.50, 3.24], [-0.50, 3.24]
    ], 2.34, 0.03, [0.11, 0.12, 0.14], 0, 0, 0, 4, { noseTaper: 0, tailTaper: 0, crownY: 0.05, swell: 0, rockerTuck: 0 }));
    /* 7 crisp sculpted accordion fold ribs wrapping sides & crowned roof */
    const nPleats = 7;
    for (let i = 0; i < nPleats; i++) {
      const px = -0.44 + (i / (nPleats - 1)) * 0.88;
      P.push(ext([
        [px - 0.036, 0.57], [px + 0.036, 0.57], [px + 0.036, 3.27], [px - 0.036, 3.27]
      ], 2.42, 0.025, [0.21, 0.23, 0.26], 0, 0, 0, 4, { noseTaper: 0, tailTaper: 0, crownY: 0.055, swell: 0, rockerTuck: 0 }));
    }
    /* Circular lower chassis turntable floor drum */
    P.push(cyl(1.10, 1.10, 0.14, 12, 0, 0.58, 0, [0.16, 0.17, 0.20], 0, 0, 'y', 0, 4));
    return mergeGeometries(P);
  };

  /* =====================================================================
     6. MOTO — Jakarta Automatic Scooter (Beat/Vario/NMAX) + Helmeted Rider/Ojol
     ===================================================================== */
  const buildMoto = () => {
    const P = [];
    /* Sculpted scooter fairing + step-through floorboard + rear body (aPaint=2 independent bike paint!) */
    P.push(ext([
      [-0.86, 0.40], [0.74, 0.36], [0.88, 0.62], [0.76, 1.04], [0.60, 1.06],
      [0.46, 0.50], [0.14, 0.46], [0.06, 0.78], [-0.72, 0.88], [-0.94, 0.74]
    ], 0.32, 0.04, [1, 1, 1], 0, 2));
    /* Contoured black tandem seat & rear grab rail */
    P.push(box(0.76, 0.13, 0.34, -0.34, 0.88, 0, [0.07, 0.07, 0.08], 0, 0, 0.08));
    P.push(box(0.22, 0.05, 0.36, -0.82, 0.90, 0, CHRM));
    /* Front mudguard, twin front fork tubes & rear fender + plate */
    P.push(box(0.32, 0.07, 0.17, 0.64, 0.55, 0, [1, 1, 1], 0, 2, -0.30));
    for (const sd of [-1, 1]) P.push(cyl(0.028, 0.028, 0.58, 6, 0.66, 0.56, sd * 0.09, CHRM, 0, 0, 'z', 0.24));
    P.push(box(0.06, 0.24, 0.18, -0.92, 0.56, 0, TRIM, 0, 0, -0.35));
    /* Right-side chrome/black muffler exhaust */
    P.push(cyl(0.065, 0.052, 0.58, 8, -0.46, 0.38, 0.22, [0.18, 0.19, 0.22], 0, 0, 'z', Math.PI * 0.5 - 0.18));
    P.push(cyl(0.055, 0.055, 0.08, 8, -0.74, 0.43, 0.22, CHRM, 0, 0, 'z', Math.PI * 0.5 - 0.18));
    /* Handlebar, instrument cowl, twin wing mirrors */
    P.push(box(0.14, 0.12, 0.28, 0.64, 1.07, 0, TRIM));
    P.push(cyl(0.024, 0.024, 0.68, 6, 0.60, 1.08, 0, [0.10, 0.10, 0.11], 0, 0, 'x', Math.PI * 0.5));
    for (const sd of [-1, 1]) {
      P.push(cyl(0.012, 0.012, 0.18, 5, 0.62, 1.18, sd * 0.26, TRIM, 0, 0, 'x', sd * 0.25));
      P.push(box(0.04, 0.07, 0.12, 0.62, 1.27, sd * 0.30, TRIM));
    }
    /* Front & rear tires (rubber=2) + silver alloy rims (chrome=3) */
    for (const wx of [0.64, -0.62]) {
      P.push(cyl(0.26, 0.26, 0.12, 12, wx, 0.26, 0, [0.045, 0.048, 0.052], 0, 0, 'x', Math.PI * 0.5, 2));
      P.push(cyl(0.15, 0.15, 0.135, 10, wx, 0.26, 0, CHRM, 0, 0, 'x', Math.PI * 0.5, 3));
    }
    /* Sculpted Seated Rider (Jacket = instanceColor aPaint=1, Helmet = independent aPaint=3!) */
    P.push(cap(0.16, 0.34, -0.22, 1.24, 0, [1, 1, 1], 0, 1, -0.22)); // torso jacket
    P.push(box(0.16, 0.26, 0.26, -0.40, 1.26, 0, [0.12, 0.13, 0.16], 0, 0, -0.22)); // commuter backpack
    P.push(ball(0.145, -0.10, 1.68, 0, [1, 1, 1], 0, 3, 1.06, 1.0, 0.96)); // independent helmet shell
    P.push(box(0.08, 0.10, 0.22, 0.02, 1.66, 0, DK)); // dark helmet visor
    for (const sd of [-1, 1]) {
      P.push(cap(0.068, 0.28, -0.04, 0.84, sd * 0.17, [0.11, 0.12, 0.16], 0, 0, 1.30)); // thigh
      P.push(cap(0.055, 0.28, 0.18, 0.62, sd * 0.18, [0.11, 0.12, 0.16], 0, 0, -0.22)); // shin
      P.push(box(0.16, 0.07, 0.09, 0.26, 0.44, sd * 0.18, [0.08, 0.08, 0.09]));         // shoe
      P.push(cap(0.052, 0.22, 0.02, 1.28, sd * 0.21, [1, 1, 1], 0, 1, 0.82));           // upper arm
      P.push(cap(0.042, 0.26, 0.34, 1.15, sd * 0.26, [1, 1, 1], 0, 1, 1.32));           // forearm to grip
    }
    /* Bright LED headlamp & red tail lamp */
    P.push(box(0.07, 0.13, 0.20, 0.85, 0.86, 0, HEAD, 1));
    P.push(box(0.07, 0.11, 0.18, -0.94, 0.76, 0, TAIL, 2));
    return mergeGeometries(P);
  };

  /* =====================================================================
     7. BAJAJ — Iconic Blue Jakarta BBG Bajaj RE
     ===================================================================== */
  const buildBajaj = () => {
    const P = [];
    const BB = [0.09, 0.36, 0.76];
    /* Rounded blue lower tub + nose mudguard */
    P.push(ext([
      [-1.24, 0.28], [1.08, 0.28], [1.36, 0.52], [1.32, 0.98],
      [1.12, 1.08], [0.88, 0.88], [-1.26, 0.98]
    ], 1.16, 0.075, BB));
    /* Iconic yellow-white BBG side accent stripe */
    P.push(box(2.38, 0.09, 1.33, -0.02, 0.68, 0, [0.96, 0.82, 0.18]));
    /* Wrap-around front windshield & dark canvas canopy roof */
    P.push(ext([
      [0.94, 0.98], [1.14, 1.06], [0.96, 1.66], [0.76, 1.74], [0.72, 1.02]
    ], 1.08, 0.035, DK));
    P.push(ext([
      [-1.28, 1.70], [0.96, 1.70], [0.84, 1.88], [-1.22, 1.90]
    ], 1.34, 0.055, [0.08, 0.10, 0.14]));
    /* Interior bench seat + driver silhouette + side safety bars */
    P.push(box(0.46, 0.38, 1.02, -0.82, 0.98, 0, [0.22, 0.16, 0.12]));
    P.push(cap(0.13, 0.28, 0.36, 1.18, 0, [0.24, 0.28, 0.34], 0, 0, -0.1));
    P.push(ball(0.11, 0.38, 1.48, 0, [0.58, 0.42, 0.30]));
    for (const [x, z] of [[-1.18, 0.61], [-1.18, -0.61], [0.64, 0.61], [0.64, -0.61]]) {
      P.push(box(0.065, 0.84, 0.065, x, 1.34, z, BB));
    }
    /* 3 wheels with silver rims + front round headlamp & rear twin lamps */
    P.push(cyl(0.22, 0.22, 0.14, 10, 1.08, 0.22, 0, [0.05, 0.05, 0.06], 0, 0, 'x', Math.PI * 0.5, 2));
    P.push(cyl(0.11, 0.11, 0.16, 8, 1.08, 0.22, 0, CHRM, 0, 0, 'x', Math.PI * 0.5, 3));
    wheelSet(P, [-0.80], 0.61, 0.22, 0.14, null, CHRM);
    P.push(cyl(0.11, 0.11, 0.08, 10, 1.38, 0.82, 0, HEAD, 1, 0, 'z', Math.PI * 0.5));
    for (const sd of [-1, 1]) P.push(box(0.06, 0.12, 0.24, -1.32, 0.80, sd * 0.44, TAIL, 2));
    return mergeGeometries(P);
  };

  /* =====================================================================
     8. MIKRO — JakLingko Mikrotrans Angkot AC (White + Blue/Green Livery)
     ===================================================================== */
  const buildMikro = () => {
    const P = [];
    P.push(ext([
      [-2.24, 0.36], [2.14, 0.36], [2.28, 0.56], [2.25, 1.02],
      [1.82, 1.24], [1.40, 1.98], [-2.14, 2.02], [-2.28, 1.86], [-2.30, 0.60]
    ], 1.62, 0.06, TJW, 0, 0, 0, -1, { noseTaper: 0.12, tailTaper: 0.08, crownY: 0.04, swell: 0.03, wheelXs: [1.42, -1.42], wheelR: 0.32 }));
    addWheelFlares(P, [1.42, -1.42], 0.34, 0.33, 0.87);
    P.push(ext([[-2.04, 1.24], [1.56, 1.24], [1.30, 1.82], [-2.04, 1.84]], 1.82, 0.0, DK));
    P.push(ext([[-2.28, 0.62], [2.26, 0.62], [2.24, 0.82], [-2.29, 0.82]], 1.82, 0.0, TJB));
    P.push(ext([[-2.29, 0.84], [2.22, 0.84], [2.20, 0.92], [-2.29, 0.92]], 1.83, 0.0, [0.10, 0.62, 0.32]));
    /* Roof AC condenser pod + illuminated JakLingko amber route box */
    P.push(box(1.66, 0.22, 0.96, -0.22, 2.13, 0, [0.86, 0.88, 0.90]));
    P.push(box(0.08, 0.18, 0.88, 0.64, 2.12, 0, AMB, 3));
    for (const sd of [-1, 1]) {
      P.push(box(0.14, 0.14, 0.10, 1.72, 1.32, sd * 0.94, TRIM)); // mirrors
      P.push(box(0.08, 0.16, 0.32, 2.28, 0.90, sd * 0.62, HEAD, 1));
      P.push(box(0.08, 0.18, 0.32, -2.31, 0.96, sd * 0.65, TAIL, 2));
    }
    P.push(box(0.08, 0.22, 1.16, 2.29, 0.72, 0, TRIM));
    wheelSet(P, [1.42, -1.42], 0.78, 0.32, 0.22, 0.87);
    return mergeGeometries(P);
  };

  /* =====================================================================
     9. MPV_LUX — Executive Jakarta VIP MPV (Toyota Alphard / Vellfire)
     ===================================================================== */
  const buildMpvLux = () => {
    const P = [];
    /* Deep rocker skirt & sculpted high-beltline boxy luxury slab body */
    P.push(box(4.56, 0.14, 1.84, 0, 0.31, 0, TRIM));
    P.push(ext([
      [-2.38, 0.34], [2.26, 0.34], [2.42, 0.50], [2.42, 0.96],
      [2.12, 1.14], [1.46, 1.20], [-2.22, 1.22], [-2.42, 1.06], [-2.42, 0.50]
    ], 1.72, 0.08, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.13, tailTaper: 0.09, crownY: 0.045, swell: 0.04, wheelXs: [1.50, -1.48], wheelR: 0.34 }));
    /* Tall sculpted executive greenhouse with subtle tumblehome & signature B-pillar kink */
    P.push(taperZ(ext([
      [-2.18, 1.18], [1.48, 1.18], [1.06, 1.84], [-2.08, 1.86], [-2.30, 1.66]
    ], 1.64, 0.055, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.10, tailTaper: 0.08, crownY: 0.04, swell: 0.015, rockerTuck: 0 }), 1.22, 1.86, 0.88));
    addWheelFlares(P, [1.50, -1.48], 0.36, 0.35, 0.91);
    /* Deep wrap-around privacy glass + blacked-out D-pillar floating roof */
    P.push(taperZ(ext([
      [-2.04, 1.24], [1.38, 1.24], [1.02, 1.76], [-2.02, 1.78]
    ], 1.70, 0.0, DK, 0, 0, 0, 1), 1.24, 1.78, 0.89));
    P.push(box(0.14, 0.50, 1.72, 0.42, 1.48, 0, [1, 1, 1], 0, 1, -0.14)); // signature angled B-pillar
    P.push(box(0.08, 0.05, 1.73, 0.10, 1.22, 0, CHRM)); // chrome beltline accent
    P.push(box(3.75, 0.045, 1.74, -0.32, 1.21, 0, CHRM));
    /* Massive signature Alphard chrome shield front grille & lower lip */
    P.push(box(0.10, 0.62, 1.18, 2.43, 0.74, 0, CHRM, 0, 0, 0, 0, 3));
    for (let gy = 0.50; gy <= 0.96; gy += 0.11) {
      P.push(box(0.12, 0.032, 1.10, 2.45, gy, 0, [0.16, 0.17, 0.20]));
    }
    P.push(box(0.14, 0.10, 1.78, 2.40, 0.34, 0, CHRM));
    /* Rear roof spoiler & full-width chrome rear garnish + wrap-around LED tailbar */
    P.push(box(0.28, 0.07, 1.46, -2.26, 1.83, 0, [1, 1, 1], 0, 1, 0.12));
    P.push(box(0.06, 0.08, 1.56, -2.44, 1.16, 0, CHRM));
    P.push(box(0.07, 0.10, 1.52, -2.44, 1.04, 0, TAIL, 2));
    /* Twin-beam slim LED headlights + side mirrors + 18" executive wheels */
    for (const sd of [-1, 1]) {
      P.push(box(0.12, 0.14, 0.36, 2.42, 0.98, sd * 0.68, HEAD, 1));
      P.push(box(0.12, 0.20, 0.32, -2.43, 1.04, sd * 0.72, TAIL, 2));
      P.push(box(0.16, 0.10, 0.14, 1.06, 1.22, sd * 0.96, [1, 1, 1], 0, 1));
      P.push(box(0.24, 0.035, 0.04, -0.35, 1.06, sd * 0.90, CHRM)); // chrome sliding door handle
    }
    wheelSet(P, [1.50, -1.48], 0.84, 0.34, 0.24, 0.90, CHRM);
    return mergeGeometries(P);
  };

  /* =====================================================================
     10. SEDAN — Modern Jakarta Executive Sedan / EV Fastback (Camry / Civic / Ioniq)
     ===================================================================== */
  const buildSedan = () => {
    const P = [];
    P.push(box(4.28, 0.10, 1.74, 0, 0.26, 0, TRIM));
    /* Low athletic three-box wedge body */
    P.push(ext([
      [-2.30, 0.29], [2.24, 0.29], [2.36, 0.44], [2.32, 0.74],
      [1.92, 0.88], [1.02, 0.96], [-1.72, 0.99], [-2.26, 0.92], [-2.36, 0.56]
    ], 1.68, 0.075, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.19, tailTaper: 0.15, crownY: 0.055, swell: 0.055, wheelXs: [1.44, -1.42], wheelR: 0.31 }));
    /* Sleek low-slung fastback cabin */
    P.push(taperZ(ext([
      [-1.56, 0.94], [0.98, 0.94], [0.34, 1.41], [-0.94, 1.42]
    ], 1.50, 0.055, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.15, tailTaper: 0.13, crownY: 0.04, swell: 0.02, rockerTuck: 0 }), 0.96, 1.42, 0.82));
    addWheelFlares(P, [1.44, -1.42], 0.33, 0.32, 0.88);
    P.push(taperZ(ext([
      [-1.44, 0.98], [0.88, 0.98], [0.30, 1.35], [-0.88, 1.36]
    ], 1.56, 0.0, DK, 0, 0, 0, 1), 0.98, 1.36, 0.83));
    /* Black aero front splitter, sporty dark mesh grille & chrome trim */
    P.push(box(0.10, 0.24, 1.24, 2.34, 0.56, 0, TRIM));
    P.push(box(0.08, 0.05, 1.48, 2.35, 0.74, 0, CHRM));
    /* Rear sporty diffuser + full-width sleek LED taillight strip */
    P.push(box(0.16, 0.16, 1.52, -2.32, 0.36, 0, TRIM));
    P.push(box(0.06, 0.07, 1.54, -2.35, 0.84, 0, TAIL, 2));
    /* Shark-fin antenna + sharp LED headlamps + wing mirrors */
    P.push(box(0.18, 0.07, 0.04, -0.78, 1.45, 0, [1, 1, 1], 0, 1, -0.25));
    for (const sd of [-1, 1]) {
      P.push(box(0.10, 0.11, 0.38, 2.33, 0.74, sd * 0.62, HEAD, 1));
      P.push(box(0.10, 0.12, 0.36, -2.35, 0.84, sd * 0.64, TAIL, 2));
      P.push(box(0.14, 0.08, 0.13, 0.68, 1.02, sd * 0.91, [1, 1, 1], 0, 1));
    }
    wheelSet(P, [1.44, -1.42], 0.81, 0.31, 0.23, 0.87, CHRM);
    return mergeGeometries(P);
  };

  /* =====================================================================
     11. SEMI_CAB — Heavy Jakarta 6x4 Tractor Head (Hino 500 / Fuso Fighter)
     Origin x=0 at rear of cab / fifth-wheel front, nose at +2.92, rear frame at -2.75
     ===================================================================== */
  const buildSemiCab = () => {
    const P = [];
    const CHAS = [0.11, 0.12, 0.14];
    /* Heavy steel twin chassis frame rails & front steel bumper */
    P.push(box(5.45, 0.26, 0.92, 0.05, 0.92, 0, CHAS, 0, 0, 0, 0, 4));
    P.push(box(0.32, 0.44, 2.42, 2.74, 0.70, 0, [0.16, 0.17, 0.19], 0, 0, 0, 0, 4));
    /* Sculpted COE cab-over-engine tall tilt cab (painted per fleet instanceColor!) */
    P.push(ext([
      [0.48, 0.98], [2.76, 0.98], [2.88, 1.24], [2.84, 1.98],
      [2.64, 2.94], [2.42, 3.06], [0.56, 3.06], [0.46, 2.94]
    ], 2.26, 0.08, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.08, tailTaper: 0, crownY: 0.035, swell: 0.02 }));
    /* Aerodynamic tall roof wind deflector spoiler (bridges cab to 4.04 m high-cube container!) */
    P.push(ext([
      [0.62, 3.06], [2.42, 3.06], [1.26, 3.84], [0.60, 3.86]
    ], 2.18, 0.05, [1, 1, 1], 0, 1));
    /* Wrap-around dark panoramic windshield + side cab door windows */
    P.push(ext([
      [2.66, 2.02], [2.85, 2.02], [2.66, 2.86], [2.50, 2.86]
    ], 2.14, 0.0, DK, 0, 0, 0, 1));
    P.push(box(1.38, 0.74, 2.42, 1.66, 2.42, 0, DK, 0, 0, 0, 0, 1));
    /* Dark sun visor above windshield + 3 glowing amber roof clearance markers */
    P.push(box(0.28, 0.14, 2.26, 2.76, 2.94, 0, TRIM, 0, 0, -0.28));
    for (const mz of [-0.62, 0, 0.62]) {
      P.push(box(0.08, 0.08, 0.16, 2.66, 3.08, mz, AMB, 3));
    }
    /* Iconic Hino/Fuso wide horizontal grille + chrome badge bar */
    P.push(box(0.10, 0.72, 1.72, 2.88, 1.48, 0, TRIM));
    for (const gy of [1.26, 1.46, 1.66]) {
      P.push(box(0.12, 0.07, 1.62, 2.90, gy, 0, CHRM, 0, 0, 0, 0, 3));
    }
    /* Heavy vertical chrome wing mirrors, exhaust stack, air intake snorkel */
    for (const sd of [-1, 1]) {
      P.push(box(0.14, 0.52, 0.10, 2.52, 2.28, sd * 1.34, TRIM));
      P.push(cyl(0.02, 0.02, 0.36, 6, 2.52, 2.54, sd * 1.24, CHRM, 0, 0, 'x', sd * 0.45, 3));
      P.push(box(0.12, 0.22, 0.42, 2.90, 0.74, sd * 0.86, HEAD, 1)); // bumper headlights
      /* Aluminum cylindrical diesel tank slung on chassis side */
      P.push(cyl(0.26, 0.26, 1.15, 10, -0.05, 0.76, sd * 0.88, [0.72, 0.75, 0.79], 0, 0, 'z', Math.PI * 0.5, 5));
      /* Rear wheel arch mudguards + red rear mudflap */
      P.push(box(2.38, 0.09, 0.62, -1.62, 1.10, sd * 0.96, TRIM));
      P.push(box(0.08, 0.20, 0.34, -2.72, 0.84, sd * 0.84, TAIL, 2));
    }
    /* Chrome vertical exhaust stack & air intake behind cab */
    P.push(cyl(0.08, 0.08, 2.30, 8, 0.34, 2.25, -0.96, CHRM, 0, 0, 'y', 0, 3));
    P.push(box(0.24, 1.85, 0.26, 0.32, 2.15, 0.88, TRIM));
    /* Fifth-wheel trailer turntable coupling plate */
    P.push(cyl(0.46, 0.48, 0.14, 12, -1.58, 1.18, 0, [0.16, 0.17, 0.19], 0, 0, 'y', 0, 4));
    /* Heavy front steer axle + tandem dual rear drive axles (6x4) */
    wheelSet(P, [1.82], 1.06, 0.50, 0.32, null, CHRM, false);
    wheelSet(P, [-1.02, -2.18], 1.06, 0.50, 0.28, null, CHRM, true);
    return mergeGeometries(P);
  };

  /* =====================================================================
     12. SEMI_TRAILER — 40ft High-Cube ISO Container on Tri-Axle Skeletal Chassis
     Centered at x=0 (length 12.20 m: -6.10..+6.10, total height 4.06 m)
     Livery decals overlaid cleanly by container-livery.js!
     ===================================================================== */
  const buildSemiTrailer = () => {
    const P = [];
    const CHAS = [0.11, 0.12, 0.14];
    /* Skeletal steel gooseneck chassis beams + twist-lock bolsters */
    P.push(box(12.06, 0.24, 1.12, 0, 1.04, 0, CHAS, 0, 0, 0, 0, 4));
    for (const bx of [-5.96, -2.95, 0, 3.05, 5.96]) {
      P.push(box(0.24, 0.22, 2.40, bx, 1.06, 0, CHAS, 0, 0, 0, 0, 4));
    }
    /* Retracted landing gear legs + side underrun bars + rear DOT bumper */
    for (const sd of [-1, 1]) {
      P.push(box(0.16, 0.62, 0.16, 3.35, 0.62, sd * 0.78, CHAS));
      P.push(box(4.65, 0.12, 0.06, 0.20, 0.68, sd * 1.12, [0.76, 0.78, 0.80], 0, 0, 0, 0, 5));
      P.push(box(3.38, 0.09, 0.60, -4.18, 1.10, sd * 0.96, TRIM));
      /* Glowing amber side marker strips along chassis */
      for (const mx of [-1.2, 1.8, 4.5]) {
        P.push(box(0.22, 0.08, 0.06, mx, 1.02, sd * 1.16, AMB, 3));
      }
      /* Rear twin brake/taillights */
      P.push(box(0.08, 0.20, 0.44, -6.12, 0.94, sd * 0.86, TAIL, 2));
    }
    P.push(box(0.14, 0.16, 2.34, -6.08, 0.56, 0, [0.85, 0.22, 0.20])); // rear underrun bumper bar
    /* 40ft High-Cube ISO Steel Container Box (painted by instanceColor = shipping line base color!) */
    P.push(box(12.16, 2.86, 2.44, 0, 2.61, 0, [1, 1, 1], 0, 1, 0, 0, 5));
    /* 8 Heavy ISO Corner Castings + vertical end frame posts for unmistakable silhouette */
    for (const cx of [-6.02, 6.02]) {
      for (const cz of [-1.18, 1.18]) {
        P.push(box(0.22, 2.90, 0.16, cx, 2.61, cz, [0.86, 0.88, 0.90], 0, 1, 0, 0, 5));
      }
    }
    /* Subtle 3D corrugated steel vertical ribs (every 1.2 m along flanks so sun catches relief!) */
    for (let rx = -5.2; rx <= 5.2; rx += 1.3) {
      P.push(box(0.18, 2.68, 2.465, rx, 2.61, 0, [0.94, 0.95, 0.96], 0, 1, 0, 0, 5));
    }
    /* Tri-axle heavy dual wheels on rear bogie */
    wheelSet(P, [-3.06, -4.18, -5.30], 1.06, 0.49, 0.28, null, CHRM, true);
    return mergeGeometries(P);
  };

  /* Lean Lo-LOD box versions (zoom < 2.2) — skirt painted per fleet livery! */
  const TJ_FRONT_LO = [
    [9.4, 2.35, 2.5, 0, 1.95, 0, TJW, 0], [9.44, 0.62, 2.54, 0, 1.0, 0, [1, 1, 1], 0, 1],
    [8.9, 1.05, 2.55, -0.1, 2.35, 0, DK, 0], [0.07, 0.26, 1.7, 4.74, 2.98, 0, AMB, 3],
    [0.08, 0.2, 0.4, 4.71, 0.95, 0.85, HEAD, 1], [0.08, 0.2, 0.4, 4.71, 0.95, -0.85, HEAD, 1],
    [0.7, 2.25, 2.3, -5.0, 1.85, 0, [0.16, 0.16, 0.18], 0], ...boxWheels([3.0, -2.8], 1.13, 0.5, 0.3)
  ];
  const TJ_REAR_LO = [
    [9.0, 2.35, 2.5, 0, 1.95, 0, TJW, 0], [9.04, 0.62, 2.54, 0, 1.0, 0, [1, 1, 1], 0, 1],
    [8.4, 1.05, 2.55, 0.1, 2.35, 0, DK, 0], [0.08, 0.28, 0.5, -4.51, 1.1, 0.9, TAIL, 2],
    [0.08, 0.28, 0.5, -4.51, 1.1, -0.9, TAIL, 2], ...boxWheels([-2.6], 1.13, 0.5, 0.3)
  ];

  return {
    car: buildCar(),
    _carBox: vehGeo([[4.3, 0.62, 1.8, 0, 0.72, 0, [1, 1, 1], 0, 1], [2.3, 0.58, 1.62, -0.25, 1.31, 0, DK, 0, 0, 1], [2.1, 0.06, 1.5, -0.25, 1.62, 0, [1, 1, 1], 0, 1], [0.08, 0.18, 0.35, 2.16, 0.82, 0.55, HEAD, 1], [0.08, 0.18, 0.35, 2.16, 0.82, -0.55, HEAD, 1], [0.08, 0.16, 0.4, -2.16, 0.86, 0.55, TAIL, 2], [0.08, 0.16, 0.4, -2.16, 0.86, -0.55, TAIL, 2], ...boxWheels([1.35, -1.35], 0.78)]),
    hatch: buildHatch(),
    _hatchBox: vehGeo([[3.72, 0.56, 1.68, 0, 0.66, 0, [1, 1, 1], 0, 1], [2.05, 0.50, 1.48, -0.32, 1.18, 0, DK, 0, 0, 1], [1.75, 0.06, 1.38, -0.34, 1.45, 0, [1, 1, 1], 0, 1], [0.08, 0.14, 0.32, 1.88, 0.72, 0.52, HEAD, 1], [0.08, 0.14, 0.32, 1.88, 0.72, -0.52, HEAD, 1], [0.08, 0.16, 0.34, -1.88, 0.80, 0.52, TAIL, 2], [0.08, 0.16, 0.34, -1.88, 0.80, -0.52, TAIL, 2], ...boxWheels([1.14, -1.16], 0.74, 0.29, 0.20)]),
    suv: buildSuv(),
    _suvBox: vehGeo([[4.60, 0.74, 1.90, 0, 0.84, 0, [1, 1, 1], 0, 1], [2.85, 0.64, 1.72, -0.32, 1.50, 0, DK, 0, 0, 1], [2.55, 0.08, 1.56, -0.36, 1.84, 0, [1, 1, 1], 0, 1], [0.09, 0.18, 0.38, 2.32, 0.92, 0.62, HEAD, 1], [0.09, 0.18, 0.38, 2.32, 0.92, -0.62, HEAD, 1], [0.09, 0.20, 0.44, -2.32, 1.00, 0.62, TAIL, 2], [0.09, 0.20, 0.44, -2.32, 1.00, -0.62, TAIL, 2], ...boxWheels([1.44, -1.42], 0.86, 0.38, 0.26)]),
    pickup: buildPickup(),
    _pickupBox: vehGeo([[2.20, 0.72, 1.78, 1.12, 0.82, 0, [1, 1, 1], 0, 1], [1.10, 0.60, 1.60, 0.64, 1.44, 0, DK, 0, 0, 1], [0.85, 0.08, 1.48, 0.44, 1.76, 0, [1, 1, 1], 0, 1], [2.25, 0.56, 1.78, -1.16, 0.88, 0, [1, 1, 1], 0, 1], [1.75, 0.56, 1.42, -1.14, 1.02, 0, [0.22, 0.34, 0.48], 0, 0, 4], [0.08, 0.16, 0.36, 2.26, 0.88, 0.58, HEAD, 1], [0.08, 0.16, 0.36, 2.26, 0.88, -0.58, HEAD, 1], [0.08, 0.20, 0.28, -2.30, 0.86, 0.72, TAIL, 2], [0.08, 0.20, 0.28, -2.30, 0.86, -0.72, TAIL, 2], ...boxWheels([1.46, -1.36], 0.84, 0.35, 0.24)]),
    mpvLux: buildMpvLux(),
    _mpvLuxBox: vehGeo([[4.82, 0.86, 1.86, 0, 0.82, 0, [1, 1, 1], 0, 1], [3.48, 0.62, 1.72, -0.34, 1.54, 0, DK, 0, 0, 1], [3.35, 0.08, 1.62, -0.40, 1.88, 0, [1, 1, 1], 0, 1], [0.10, 0.58, 1.15, 2.43, 0.74, 0, CHRM, 0, 0, 3], [0.10, 0.14, 0.36, 2.42, 0.98, 0.66, HEAD, 1], [0.10, 0.14, 0.36, 2.42, 0.98, -0.66, HEAD, 1], [0.08, 0.14, 1.54, -2.42, 1.04, 0, TAIL, 2], ...boxWheels([1.50, -1.48], 0.84, 0.34, 0.24)]),
    sedan: buildSedan(),
    _sedanBox: vehGeo([[4.64, 0.58, 1.80, 0, 0.64, 0, [1, 1, 1], 0, 1], [2.36, 0.44, 1.54, -0.26, 1.16, 0, DK, 0, 0, 1], [1.75, 0.06, 1.40, -0.30, 1.40, 0, [1, 1, 1], 0, 1], [0.09, 0.12, 0.38, 2.34, 0.74, 0.62, HEAD, 1], [0.09, 0.12, 0.38, 2.34, 0.74, -0.62, HEAD, 1], [0.08, 0.10, 1.54, -2.34, 0.84, 0, TAIL, 2], ...boxWheels([1.44, -1.42], 0.81, 0.31, 0.22)]),
    taxi: buildTaxi(),
    _taxiBox: vehGeo([[4.4, 0.58, 1.72, 0, 0.68, 0, [1, 1, 1], 0, 1], [2.1, 0.52, 1.52, -0.2, 1.24, 0, DK, 0, 0, 1], [1.7, 0.07, 1.46, -0.2, 1.52, 0, [1, 1, 1], 0, 1], [0.30, 0.18, 0.54, -0.15, 1.63, 0, [1, 0.92, 0.68], 3], [0.08, 0.16, 0.32, 2.22, 0.74, 0.55, HEAD, 1], [0.08, 0.16, 0.32, 2.22, 0.74, -0.55, HEAD, 1], [0.08, 0.16, 0.34, -2.22, 0.78, 0.55, TAIL, 2], [0.08, 0.16, 0.34, -2.22, 0.78, -0.55, TAIL, 2], ...boxWheels([1.35, -1.35], 0.76)]),
    boxvan: buildBoxvan(),
    _boxvanBox: vehGeo([[1.45, 1.45, 1.76, 1.62, 1.18, 0, [0.94, 0.94, 0.93], 0], [3.25, 1.96, 1.92, -0.78, 1.58, 0, [1, 1, 1], 0, 1, 5], [0.08, 0.62, 1.54, 2.35, 1.44, 0, DK, 0, 0, 1], [0.08, 0.18, 0.32, 2.36, 0.78, 0.62, HEAD, 1], [0.08, 0.18, 0.32, 2.36, 0.78, -0.62, HEAD, 1], [0.08, 0.2, 0.36, -2.42, 0.82, 0.7, TAIL, 2], [0.08, 0.2, 0.36, -2.42, 0.82, -0.7, TAIL, 2], ...boxWheels([1.6, -1.35], 0.82, 0.34)]),
    truck: buildTruck(),
    _truckBox: vehGeo([[2.05, 2.0, 2.26, 2.82, 1.66, 0, [0.95, 0.72, 0.12], 0], [5.75, 2.52, 2.42, -1.18, 2.14, 0, [1, 1, 1], 0, 1, 5], [0.1, 0.82, 2.0, 3.86, 2.02, 0, DK, 0, 0, 1], [0.08, 0.22, 0.4, 3.9, 0.86, 0.82, HEAD, 1], [0.08, 0.22, 0.4, 3.9, 0.86, -0.82, HEAD, 1], [0.08, 0.24, 0.44, -4.08, 0.96, 0.86, TAIL, 2], [0.08, 0.24, 0.44, -4.08, 0.96, -0.86, TAIL, 2], ...boxWheels([2.85, -1.6, -2.75], 1.05, 0.45, 0.3)]),
    semiCab: buildSemiCab(),
    _semiCabBox: vehGeo([[2.36, 2.10, 2.36, 1.68, 2.04, 0, [1, 1, 1], 0, 1], [1.45, 0.62, 2.16, 1.30, 3.38, 0, [1, 1, 1], 0, 1], [5.40, 0.28, 0.98, 0.05, 0.92, 0, TRIM, 0, 0, 4], [0.10, 0.82, 2.14, 2.84, 2.42, 0, DK, 0, 0, 1], [0.10, 0.22, 0.42, 2.90, 0.74, 0.86, HEAD, 1], [0.10, 0.22, 0.42, 2.90, 0.74, -0.86, HEAD, 1], ...boxWheels([1.82, -1.02, -2.18], 1.06, 0.50, 0.32)]),
    semiTrailer: buildSemiTrailer(),
    _semiTrailerBox: vehGeo([[12.06, 0.28, 1.16, 0, 1.02, 0, TRIM, 0, 0, 4], [12.16, 2.86, 2.44, 0, 2.61, 0, [1, 1, 1], 0, 1, 5], [0.08, 0.20, 0.44, -6.12, 0.94, 0.86, TAIL, 2], [0.08, 0.20, 0.44, -6.12, 0.94, -0.86, TAIL, 2], ...boxWheels([-3.06, -4.18, -5.30], 1.06, 0.49, 0.32)]),
    bus: buildBusFront(),
    _busBox: vehGeo(TJ_FRONT_LO),
    busR: buildBusRear(),
    _busRBox: vehGeo(TJ_REAR_LO),
    busJoint: buildBusJoint(),
    moto: buildMoto(),
    _motoBox: vehGeo([[1.6, 0.42, 0.32, 0, 0.62, 0, [0.12, 0.12, 0.13], 0, 0, 4], ...[0.62, -0.62].map(x => [0.56, 0.56, 0.12, x, 0.28, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.42, 0.62, 0.42, -0.15, 1.22, 0, [1, 1, 1], 0, 1], [0.5, 0.18, 0.4, 0.05, 0.86, 0, [0.16, 0.17, 0.2], 0, 0, 4], [0.27, 0.27, 0.27, -0.08, 1.72, 0, [1, 1, 1], 0, 1], [0.06, 0.12, 0.14, 0.82, 0.78, 0, HEAD, 1], [0.06, 0.1, 0.16, -0.82, 0.72, 0, TAIL, 2]]),
    bajaj: buildBajaj(),
    _bajajBox: vehGeo([[2.0, 0.85, 1.3, -0.15, 0.85, 0, [0.1, 0.34, 0.72], 0], [1.7, 0.08, 1.36, -0.25, 1.78, 0, [0.08, 0.1, 0.14], 0, 0, 4], [0.1, 0.55, 1.2, 0.8, 1.5, 0, DK, 0, 0, 1], [0.08, 0.9, 0.08, -1.05, 1.32, 0.64, [0.1, 0.34, 0.72], 0], [0.08, 0.9, 0.08, -1.05, 1.32, -0.64, [0.1, 0.34, 0.72], 0], [0.08, 0.9, 0.08, 0.6, 1.32, 0.62, [0.1, 0.34, 0.72], 0], [0.08, 0.9, 0.08, 0.6, 1.32, -0.62, [0.1, 0.34, 0.72], 0], [0.7, 0.45, 0.5, 1.05, 0.62, 0, [0.1, 0.34, 0.72], 0], [0.06, 0.12, 0.2, 1.41, 0.85, 0, HEAD, 1], [0.06, 0.1, 0.25, -1.16, 0.8, 0.45, TAIL, 2], [0.06, 0.1, 0.25, -1.16, 0.8, -0.45, TAIL, 2], [0.4, 0.4, 0.12, 1.15, 0.2, 0, [0.06, 0.06, 0.07], 0, 0, 2], ...boxWheels([-0.75], 0.62, 0.2, 0.12)]),
    mikro: buildMikro(),
    _mikroBox: vehGeo([[4.5, 1.25, 1.72, 0, 1.15, 0, TJW, 0], [4.52, 0.22, 1.74, 0, 0.72, 0, TJB, 0], [4.52, 0.07, 1.74, 0, 0.88, 0, [0.10, 0.62, 0.32], 0], [3.6, 0.55, 1.75, -0.3, 1.45, 0, DK, 0, 0, 1], [0.06, 0.6, 1.5, 2.26, 1.45, 0, DK, 0, 0, 1], [1.6, 0.2, 0.9, -0.2, 1.88, 0, [0.84, 0.86, 0.88], 0, 0, 4], [0.06, 0.16, 0.85, 0.62, 1.88, 0, AMB, 3], [0.08, 0.16, 0.3, 2.26, 0.9, 0.62, HEAD, 1], [0.08, 0.16, 0.3, 2.26, 0.9, -0.62, HEAD, 1], [0.08, 0.16, 0.3, -2.26, 0.95, 0.65, TAIL, 2], [0.08, 0.16, 0.3, -2.26, 0.95, -0.65, TAIL, 2], ...boxWheels([1.4, -1.4], 0.74, 0.32)]),
    ...buildExtraVehicleGeometries({
      TJW, TJB, TJS, DK, CHRM, TRIM, BUMP, HEAD, TAIL, AMB,
      prep, taperZ, sculptBody, addWheelFlares, box, ext, cyl, cap, ball, wheelSet, vehGeo, boxWheels
    }),
  };
}
