import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Sculpted Tectonic Indonesian Rolling Stock & Official Brand Atlas Engine (v2)
 *
 * Zero basic boxes, zero inter-car air gaps:
 *  - Exports exact physical `CAR_DIMS` ({ front, rear }) for every car/loco geometry so
 *    both live `stepTrain` and parked Depo sets space every car at exact coupled clearance.
 *  - Provides dynamic midpoint connector geometries (`gangway` pleated articulated bellows
 *    & `locoCoupler` heavy AAR Type-E knuckle coupler + air hoses) that span exact world-space
 *    car-end anchors even on tight elevated curves.
 *  - Every car features curved multi-station roof-shoulder sections, tapered aerodynamic HVAC
 *    roof shrouds with recessed louver fan bays, 3D window gasket frames & door parting reveals,
 *    fluted stainless corrugation ribs, and multi-part cast-steel bogies (axleboxes, coil springs,
 *    air-spring bolsters, brake discs, yaw dampers, and LRT 750V DC third-rail collector shoes).
 *  - Official vector brand decals & fleet number plates loaded cleanly from
 *    `public/logos/rail-brand-atlas.png` (2048x1024, 4x4 grid).
 */
export function buildIndonesianTrainAssets({ renderer, patch, SLAB_CLIP }) {
  /* =====================================================================
     1. OFFICIAL 2048x1024 RAIL BRAND & FLEET PLAQUE ATLAS (1 Texture, 1 Mat)
     4 cols x 4 rows (each cell 512x256):
       Row 0: (0,0) KAI 2020 Col, (1,0) KAI 2020 Wht, (2,0) KAI Commuter Col, (3,0) KAI Commuter Wht
       Row 1: (0,1) KAI Bandara Col, (1,1) KAI Bandara Wht, (2,1) MRT Jakarta Col, (3,1) LRT Jabodebek Col
       Row 2: (0,2) CC 206 13 55, (1,2) CC 203 95 01, (2,2) ARGO BROMO ANGGREK, (3,2) K1 0 24 01
       Row 3: (0,3) P 0 24 01, (1,3) PANORAMIC, (2,3) COMMUTER LINE, (3,3) KA BANDARA
     ===================================================================== */
  const baseUrl = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL)
    ? import.meta.env.BASE_URL
    : './';
  const railLogoTex = new THREE.TextureLoader().load(`${baseUrl.replace(/\/?$/, '/')}logos/rail-brand-atlas.png`);
  railLogoTex.colorSpace = THREE.SRGBColorSpace;
  railLogoTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  railLogoTex.needsUpdate = true;

  const railLogoMat = patch(new THREE.MeshStandardMaterial({
    map: railLogoTex,
    alphaTest: 0.32,
    roughness: 0.36,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -6,
    clippingPlanes: SLAB_CLIP,
    clipShadows: false,
  }), 'railLogo');

  const uvCell = (g, col, row, padX = 0.015, padY = 0.025) => {
    const uv = g.attributes.uv;
    const u0 = (col + padX) / 4, u1 = (col + 1 - padX) / 4;
    const v0 = 1 - (row + 1 - padY) / 4, v1 = 1 - (row + padY) / 4;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    }
    return g;
  };
  const SLOTS = {
    kaiCol:  [0, 0], kaiWht:  [1, 0], krlCol:  [2, 0], krlWht:  [3, 0],
    arsCol:  [0, 1], arsWht:  [1, 1], mrtCol:  [2, 1], lrtCol:  [3, 1],
    n206:    [0, 2], n203:    [1, 2], argoBd:  [2, 2], k1Plq:   [3, 2],
    pPlq:    [0, 3], panoPlq: [1, 3], krlBd:   [2, 3], arsBd:   [3, 3],
  };
  const mkDecal = (w, h, slotKey) => uvCell(new THREE.PlaneGeometry(w, h), ...SLOTS[slotKey]);

  /* =====================================================================
     2. SHARED PALETTE & TECTONIC GEOMETRY KERNEL
     ===================================================================== */
  const W = 1.42;
  const SS     = [0.75, 0.77, 0.80];
  const SSD    = [0.60, 0.62, 0.66];
  const SS_BR  = [0.80, 0.82, 0.85];
  const RED    = [0.80, 0.08, 0.09];
  const WHT    = [0.94, 0.94, 0.93];
  const DK     = [0.13, 0.135, 0.155];
  const DKG    = [0.20, 0.21, 0.24];
  const RUB    = [0.09, 0.095, 0.11];
  const GLS    = [0.055, 0.075, 0.115];
  const ROOF   = [0.50, 0.51, 0.54];
  const UND    = [0.11, 0.115, 0.13];
  const ACU    = [0.69, 0.71, 0.74];
  const CHRM   = [0.79, 0.81, 0.85];
  const STEEL  = [0.34, 0.36, 0.39];
  const KAI_BLU = [0.10, 0.22, 0.45];
  const KAI_IND = [0.18, 0.16, 0.44];
  const KAI_ORG = [0.93, 0.42, 0.14];
  const KAI_YEL = [0.95, 0.78, 0.12];
  const SSNG_MAG = [0.55, 0.11, 0.33];
  const PANO_GLD = [0.83, 0.66, 0.24];
  const MRT_BLU = [0.05, 0.31, 0.65];
  const MRT_CYN = [0.02, 0.64, 0.90];
  const MRT_GRN = [0.27, 0.73, 0.24];
  const LRT_WHT = [0.93, 0.94, 0.96];
  const LRT_RED = [0.83, 0.11, 0.14];
  const LRT_BLK = [0.09, 0.10, 0.12];
  const ARS_WHT = [0.95, 0.96, 0.97];
  const ARS_NVY = [0.08, 0.19, 0.39];
  const ARS_ORG = [0.93, 0.42, 0.14];
  const CLI_GRY = [0.66, 0.68, 0.72];

  /* Curved roof-shoulder carbody cross-section factory (with tumblehome skirt inset!) */
  const makeSection = (halfW, sideYs, topShoulderY, roofPeakY) => {
    const H = [];
    /* Lower inward-tapered aerodynamic skirt underbelly */
    H.push([halfW - 0.08, sideYs[0] - 0.06]);
    for (const y of sideYs) H.push([halfW, y]);
    const r = 0.33;
    for (const a of [22, 48, 72]) {
      const t = a * Math.PI / 180;
      H.push([halfW - r + r * Math.cos(t), topShoulderY + r * Math.sin(t)]);
    }
    H.push([halfW - r, topShoulderY + r], [halfW * 0.42, roofPeakY - 0.025]);
    return [...H, [0, roofPeakY], ...H.slice().reverse().map(([z, y]) => [-z, y])];
  };

  const SIDE_Y_STD = [0.94, 1.24, 1.32, 1.58, 1.66, 1.78, 1.85, 2.58, 2.64, 2.80, 2.92, 3.00, 3.08];
  const SEC_STD = makeSection(W, SIDE_Y_STD, 3.08, 3.52);
  const SEC_LRT = makeSection(1.33, [0.90, 1.18, 1.56, 1.74, 2.62, 2.84, 2.96, 3.02], 3.02, 3.44);

  const MK = () => {
    const P = [], C = [], Lt = [], Mt = [], c3 = new THREE.Color();
    const tri = (a, b, c, col, li, mt, out) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) [b, c] = [c, b];
      P.push(...a, ...b, ...c);
      c3.setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace);
      for (let k = 0; k < 3; k++) { C.push(c3.r, c3.g, c3.b); Lt.push(li); Mt.push(mt); }
    };
    const quad = (a, b, c, d, col, li, mt, out) => { tri(a, b, c, col, li, mt, out); tri(a, c, d, col, li, mt, out); };
    const geo = (g, col, li = 0, mt = 0) => {
      if (g.index) g = g.toNonIndexed();
      const p = g.attributes.position.array;
      c3.setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace);
      for (let i = 0; i < p.length; i += 3) { P.push(p[i], p[i + 1], p[i + 2]); C.push(c3.r, c3.g, c3.b); Lt.push(li); Mt.push(mt); }
    };
    const box = (w, h, d, x, y, z, col, li = 0, mt = 0, rz = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (rz) g.rotateZ(rz);
      g.translate(x, y, z);
      geo(g, col, li, mt);
    };
    const cyl = (r0, r1, h, segs, x, y, z, col, li = 0, mt = 0, axis = 'y', tilt = 0) => {
      const g = new THREE.CylinderGeometry(r1, r0, h, segs);
      if (axis === 'x') g.rotateZ(Math.PI * 0.5);
      else if (axis === 'z') g.rotateX(Math.PI * 0.5);
      if (tilt) g.rotateZ(tilt);
      g.translate(x, y, z);
      geo(g, col, li, mt);
    };
    const rod = (x0, y0, z0, x1, y1, z1, r, col, mt = 1) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-4) return;
      const g = new THREE.CylinderGeometry(r, r, len, 6);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
      g.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
      geo(g, col, 0, mt);
    };
    const capLoop = (sec, x, sgn, colFn) => {
      for (let k = 0; k < sec.length; k++) {
        const a = sec[k], b = sec[(k + 1) % sec.length];
        const [col, li, mt] = colFn((a[1] + b[1]) * 0.5, (a[0] + b[0]) * 0.5);
        tri([x, 2.1, 0], [x, a[1], a[0]], [x, b[1], b[0]], col, li, mt, [sgn, 0, 0]);
      }
    };
    const build = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.setAttribute('aLight', new THREE.Float32BufferAttribute(Lt, 1));
      g.setAttribute('aMat', new THREE.Float32BufferAttribute(Mt, 1));
      g.computeVertexNormals();
      return g;
    };
    return { tri, quad, geo, box, cyl, rod, capLoop, build };
  };

  /* =====================================================================
     3. TECTONIC ARCHITECTURAL SUB-ASSEMBLIES (ZERO GENERIC BOXES!)
     ===================================================================== */

  /* 3A. Multi-Part Sculpted Bogies: Cast H-Frame, Axleboxes, Coil Springs, Bolster, Brake Discs & Third-Rail Shoes */
  const addBogies = (B, xs, axles = [-1.06, 1.06], wheelR = 0.43, zFrame = 0.96, hasThirdRailShoe = false) => {
    for (const bx of xs) {
      const span = axles.length > 2 ? 3.65 : 2.65;
      /* Central bolster beam + twin air-spring secondary suspension bellows */
      B.box(0.76, 0.24, 2.08, bx, 0.66, 0, UND);
      for (const sd of [-1, 1]) {
        B.cyl(0.24, 0.24, 0.22, 8, bx, 0.68, sd * 0.86, RUB, 0, 0, 'y'); // pneumatic air-spring bellows
        /* Lower & upper arched sideframe rails (cast bogie truss silhouette) */
        B.box(span, 0.16, 0.14, bx, 0.46, sd * zFrame, [0.11, 0.115, 0.135]);
        B.box(span * 0.64, 0.14, 0.15, bx, 0.60, sd * zFrame, [0.13, 0.135, 0.16]);
        /* Vertical hydraulic yaw damper tube + primary damper bracket */
        B.rod(bx - 0.56, 0.54, sd * (zFrame + 0.08), bx + 0.56, 0.62, sd * (zFrame + 0.08), 0.038, STEEL, 1);
        if (hasThirdRailShoe) {
          /* Insulated yellow fiberglass beam + forged steel 750V DC pickup shoe paddle */
          B.box(0.86, 0.10, 0.12, bx, 0.34, sd * (zFrame + 0.14), KAI_YEL, 0, 0);
          B.box(0.32, 0.07, 0.24, bx, 0.28, sd * (zFrame + 0.22), CHRM, 0, 1);
        }
      }
      /* Axles, steel flanged wheels, primary coil springs & journal axleboxes */
      for (const ax of axles) {
        B.cyl(0.085, 0.085, 1.66, 6, bx + ax, wheelR - 0.08, 0, STEEL, 0, 1, 'z'); // solid steel axle shaft
        for (const sd of [-1, 1]) {
          B.cyl(wheelR, wheelR, 0.12, 12, bx + ax, wheelR - 0.08, sd * 0.74, [0.22, 0.22, 0.24], 0, 1, 'z'); // wheel tread
          B.cyl(wheelR * 0.68, wheelR * 0.68, 0.14, 10, bx + ax, wheelR - 0.08, sd * 0.74, [0.34, 0.35, 0.38], 0, 1, 'z'); // ventilated brake disc
          B.box(0.26, 0.24, 0.18, bx + ax, wheelR - 0.06, sd * (zFrame + 0.03), [0.18, 0.19, 0.22], 0, 1); // axlebox bearing cap
          B.cyl(0.08, 0.08, 0.20, 6, bx + ax, wheelR + 0.12, sd * zFrame, [0.28, 0.30, 0.34], 0, 1, 'y'); // primary coil spring
        }
      }
    }
  };

  /* 3B. Sculpted Beveled Aerodynamic Roof HVAC Shroud (Replaces all plain flat B.box AC bricks!) */
  const addRoofHvac = (B, cx, len, w, baseY, h, shroudCol, fanCount = 3) => {
    const hl = len * 0.5, hw = w * 0.5, bevX = Math.min(0.68, len * 0.18), bevZ = Math.min(0.24, w * 0.16);
    const y0 = baseY, y1 = baseY + h;
    const bot = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
    const top = [[-hl + bevX, -hw + bevZ], [hl - bevX, -hw + bevZ], [hl - bevX, hw - bevZ], [-hl + bevX, hw - bevZ]];
    /* Tapered trapezoidal aerodynamic fairing shell */
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      const a = bot[k], b = bot[n], c = top[n], d = top[k];
      const out = [a[0] + b[0] > 0 ? 1 : a[0] + b[0] < 0 ? -1 : 0, 0.35, a[1] + b[1] > 0 ? 1 : a[1] + b[1] < 0 ? -1 : 0];
      B.quad([cx + a[0], y0, a[1]], [cx + b[0], y0, b[1]], [cx + c[0], y1, c[1]], [cx + d[0], y1, d[1]], shroudCol, 0, 1, out);
    }
    B.quad(
      [cx + top[0][0], y1, top[0][1]], [cx + top[1][0], y1, top[1][1]],
      [cx + top[2][0], y1, top[2][1]], [cx + top[3][0], y1, top[3][1]],
      shroudCol, 0, 1, [0, 1, 0]
    );
    /* Dark recessed louver vent bays + circular condenser fan housings on top */
    const innerL = len - bevX * 2.2;
    if (innerL > 1.2) {
      B.box(innerL * 0.92, 0.035, (hw - bevZ) * 1.48, cx, y1 + 0.015, 0, DKG, 0, 1);
      const nF = Math.max(2, Math.min(fanCount, Math.floor(innerL / 1.4)));
      for (let i = 0; i < nF; i++) {
        const fx = cx - innerL * 0.36 + (nF > 1 ? (i / (nF - 1)) * innerL * 0.72 : 0);
        B.cyl(0.36, 0.38, 0.05, 10, fx, y1 + 0.03, 0, DK, 0, 1, 'y');
        B.cyl(0.11, 0.11, 0.065, 6, fx, y1 + 0.035, 0, CHRM, 0, 1, 'y'); // fan hub
      }
    }
    /* Stainless mounting brackets along roof cantrail */
    for (const sd of [-1, 1]) {
      B.box(len * 0.86, 0.04, 0.06, cx, y0 + 0.02, sd * (hw + 0.02), STEEL, 0, 1);
    }
  };

  /* 3C. 3D Window Frame Mouldings, Door Seals, Boarding Steps & Fluted Stainless Ribs */
  const addSideTectonics = (B, halfW, winSpans, doorXs, opts = {}) => {
    const {
      winY0 = 1.78, winY1 = 2.66, frameCol = RUB, sillCol = CHRM,
      fluted = false, roofY = 3.52, carHalfL = 9.8
    } = opts;
    for (const sd of [-1, 1]) {
      const zOut = sd * (halfW + 0.016);
      /* 3D window gasket frames + aluminum lower drip sills + vertical transom mullions */
      for (const [x0, x1] of winSpans) {
        const w = x1 - x0, xm = (x0 + x1) * 0.5, h = winY1 - winY0, ym = (winY0 + winY1) * 0.5;
        B.box(w + 0.06, 0.045, 0.036, xm, winY1 + 0.01, zOut, frameCol); // top header gasket
        B.box(w + 0.08, 0.052, 0.042, xm, winY0 - 0.012, zOut, sillCol, 0, 1); // aluminum drip sill
        B.box(0.042, h + 0.04, 0.036, x0, ym, zOut, frameCol);
        B.box(0.042, h + 0.04, 0.036, x1, ym, zOut, frameCol);
        if (w > 1.35) B.box(0.036, h, 0.032, xm, ym, zOut, frameCol); // center split transom bar
      }
      /* Recessed door parting seams + upper sliding door rain-gutter hoods + metallic under-door steps! */
      for (const dx of doorXs) {
        B.box(0.032, 1.84, 0.032, dx, 1.86, zOut, RUB); // center door parting seal
        B.box(1.30, 0.055, 0.055, dx, 2.83, sd * (halfW + 0.026), CHRM, 0, 1); // rain drip hood above sliding door
        B.box(1.26, 0.075, 0.14, dx, 0.90, sd * (halfW - 0.02), STEEL, 0, 1); // metallic boarding footstep
        B.box(0.04, 0.52, 0.04, dx - 0.66, 1.48, sd * (halfW + 0.028), CHRM, 0, 1); // side grab handrail
      }
      /* Fluted horizontal stainless corrugation ribs (authentic JR205 / SSNG / MRT stainless gleam!) */
      if (fluted) {
        for (const ry of [1.04, 1.14, 1.22, 2.86, 2.95]) {
          B.box(carHalfL * 1.92, 0.024, 0.026, 0, ry, sd * (halfW + 0.012), SS_BR, 0, 1);
        }
      }
    }
    /* High-voltage roof conduit pipe + longitudinal cable trough along roof crown */
    B.box(carHalfL * 1.88, 0.04, 0.09, 0, roofY + 0.02, 0.72, STEEL, 0, 1);
  };

  /* 3D. Detailed Single-Arm Pantograph w/ Ceramic Insulators, Busbar & Carbon Collector Horns */
  const addPantograph = (B, px, roofY = 3.54, topY = 5.30) => {
    for (const z of [-0.46, 0.46]) {
      for (const x of [px - 0.56, px + 0.56]) {
        B.cyl(0.075, 0.065, 0.20, 8, x, roofY + 0.09, z, [0.84, 0.80, 0.74], 0, 0, 'y'); // ribbed ceramic insulator
        B.cyl(0.095, 0.095, 0.03, 8, x, roofY + 0.12, z, [0.90, 0.87, 0.82], 0, 0, 'y');
      }
    }
    B.box(1.48, 0.075, 1.06, px, roofY + 0.20, 0, DK, 0, 1);
    const midY = (roofY + 0.24 + topY) * 0.50;
    for (const z of [-0.30, 0.30]) {
      B.rod(px - 0.46, roofY + 0.24, z, px + 0.86, midY, z * 0.65, 0.034, STEEL, 1);
      B.rod(px + 0.86, midY, z * 0.65, px - 0.08, topY, z * 0.35, 0.028, CHRM, 1);
    }
    /* Spring-loaded twin carbon collector pan + curved end horns */
    B.box(0.14, 0.055, 1.56, px - 0.08, topY + 0.025, 0, [0.26, 0.27, 0.30], 0, 1);
    for (const sd of [-1, 1]) {
      B.rod(px - 0.08, topY + 0.025, sd * 0.78, px - 0.08, topY - 0.14, sd * 0.98, 0.022, KAI_ORG, 0);
    }
  };

  /* 3E. Underfloor Mechanical Equipment Bays (Traction Inverter, Air Compressor, Battery Boxes) */
  const addUnderframeGear = (B, halfLen = 8.4) => {
    B.box(halfLen * 2.0, 0.34, 2.38, 0, 0.78, 0, UND);
    /* Air brake reservoirs (cylindrical steel tanks) + traction inverter cooling fins + battery boxes */
    for (const tx of [-3.4, -2.5]) B.cyl(0.18, 0.18, 1.65, 8, tx, 0.56, 0.35, STEEL, 0, 1, 'z');
    B.box(2.65, 0.44, 1.98, 0.45, 0.52, 0, [0.16, 0.17, 0.19], 0, 1); // IGBT traction inverter box
    for (let fx = -0.65; fx <= 1.55; fx += 0.22) {
      for (const sd of [-1, 1]) B.box(0.05, 0.36, 0.04, fx, 0.52, sd * 1.01, STEEL, 0, 1);
    }
    B.box(1.95, 0.40, 1.88, 3.35, 0.54, 0, [0.14, 0.15, 0.17]); // auxiliary battery cabinet
  };

  const extrudeCar = (B, sec, segs, colFn) => {
    for (const [x0, x1, tag] of segs) {
      for (let k = 0; k < sec.length; k++) {
        const a = sec[k], b = sec[(k + 1) % sec.length];
        const ym = (a[1] + b[1]) * 0.5, zm = (a[0] + b[0]) * 0.5;
        const [col, li, mt] = (a[1] === b[1] && a[1] < 0.96) ? [UND, 0, 0] : colFn(tag, ym, zm);
        B.quad([x0, a[1], a[0]], [x1, a[1], a[0]], [x1, b[1], b[0]], [x0, b[1], b[0]], col, li, mt, [0, ym - 2.2, zm]);
      }
    }
  };

  /* Multi-Station Lofted Aerodynamic Cab Nose (3-station smooth curvature, zero blocky steps!) */
  const addAeroNose = (B, sec, xStart, noseLen, rakeBack, zTipScale, yDropTop, colFn, faceFn) => {
    const stations = [0.0, 0.36, 0.72, 1.0].map(f => sec.map(([z, y]) => {
      const t = Math.max(0, Math.min(1, (y - 0.88) / 2.64));
      const fCurve = Math.pow(f, 1.35);
      const zs = z * (1.0 - (1.0 - zTipScale) * fCurve * (0.68 + 0.32 * t));
      const ys = y + 0.06 * f * (1 - t) - yDropTop * fCurve * (t * t);
      const xs = xStart + noseLen * f - rakeBack * f * Math.pow(t, 1.28);
      return [zs, ys, xs];
    }));
    for (let s = 0; s < stations.length - 1; s++) {
      const A = stations[s], B2 = stations[s + 1];
      for (let k = 0; k < A.length; k++) {
        const a0 = A[k], a1 = A[(k + 1) % A.length];
        const b0 = B2[k], b1 = B2[(k + 1) % B2.length];
        const ym = (a0[1] + a1[1] + b0[1] + b1[1]) * 0.25;
        const zm = (a0[0] + a1[0] + b0[0] + b1[0]) * 0.25;
        const [col, li, mt] = colFn(ym, zm, s);
        B.quad([a0[2], a0[1], a0[0]], [b0[2], b0[1], b0[0]], [b1[2], b1[1], b1[0]], [a1[2], a1[1], a1[0]], col, li, mt, [0.42, ym - 2.1, zm]);
      }
    }
    const tip = stations[stations.length - 1];
    const cx = xStart + noseLen - rakeBack * 0.48;
    for (let k = 0; k < tip.length; k++) {
      const a = tip[k], b = tip[(k + 1) % tip.length];
      const ym = (a[1] + b[1]) * 0.5, zm = (a[0] + b[0]) * 0.5;
      const [col, li, mt] = faceFn(ym, zm);
      B.tri([cx, 2.02, 0], [a[2], a[1], a[0]], [b[2], b[1], b[0]], col, li, mt, [1, 0.28, 0]);
    }
  };

  /* =====================================================================
     4. DYNAMIC ARTICULATED COUPLING BRIDGES (SPANNING EXACT [-0.5..+0.5])
        Scaled along X at runtime to `chordDist + 0.26m` -> ZERO GAP EVER!
     ===================================================================== */

  /* 4A. Passenger Inter-Car Pleated Rubber Articulated Gangway Diaphragm + Scharfenberg Coupler */
  const buildGangwayUnit = () => {
    const B = MK();
    /* 6-pleat corrugated accordion rubber diaphragm arching cleanly at the top */
    const nPleats = 6;
    const pleatSec = (hw, hTop) => [
      [hw, 1.02], [hw, hTop - 0.28], [hw * 0.84, hTop - 0.08], [hw * 0.45, hTop],
      [0, hTop + 0.02], [-hw * 0.45, hTop], [-hw * 0.84, hTop - 0.08], [-hw, hTop - 0.28], [-hw, 1.02]
    ];
    const secOuter = pleatSec(1.04, 3.16);
    const secInner = pleatSec(0.95, 3.07);
    for (let i = 0; i < nPleats * 2; i++) {
      const x0 = -0.5 + i / (nPleats * 2);
      const x1 = -0.5 + (i + 1) / (nPleats * 2);
      const sA = (i % 2 === 0) ? secOuter : secInner;
      const sB = (i % 2 === 0) ? secInner : secOuter;
      const col = (i % 2 === 0) ? [0.12, 0.125, 0.145] : [0.075, 0.08, 0.095];
      for (let k = 0; k < sA.length - 1; k++) {
        const a0 = sA[k], a1 = sA[k + 1], b0 = sB[k], b1 = sB[k + 1];
        B.quad([x0, a0[1], a0[0]], [x1, b0[1], b0[0]], [x1, b1[1], b1[0]], [x0, a1[1], a1[0]], col, 0, 0, [0, (a0[1] + a1[1]) * 0.5 - 2.0, (a0[0] + a1[0]) * 0.5]);
      }
    }
    /* Heavy steel faceplate mounting collars at both ends */
    for (const ex of [-0.46, 0.46]) {
      B.box(0.08, 2.22, 2.14, ex, 2.12, 0, STEEL, 0, 1);
    }
    /* Central underfloor Scharfenberg automatic coupler drawbar + twin electrical/pneumatic jumper cables */
    B.box(1.0, 0.20, 0.28, 0, 0.84, 0, DK, 0, 1);
    B.box(0.32, 0.28, 0.42, 0, 0.84, 0, STEEL, 0, 1); // coupler head housing
    for (const sd of [-1, 1]) {
      B.rod(-0.48, 1.06, sd * 0.52, 0, 0.72, sd * 0.62, 0.032, RUB, 0);
      B.rod(0, 0.72, sd * 0.62, 0.48, 1.06, sd * 0.52, 0.032, RUB, 0);
    }
    return B.build();
  };

  /* 4B. Heavy Locomotive-to-Coach AAR Type-E Knuckle Coupler + Drawbar + Buffers + Pneumatic Brake Hoses */
  const buildLocoCouplerUnit = () => {
    const B = MK();
    /* Heavy forged steel center drawbar beam & knuckle coupler interlock */
    B.box(1.0, 0.24, 0.34, 0, 0.86, 0, [0.16, 0.17, 0.19], 0, 1);
    B.box(0.42, 0.34, 0.48, 0, 0.86, 0, STEEL, 0, 1); // knuckle head interlock
    /* Twin side spring-loaded steel buffer rams + circular faceplate discs */
    for (const sd of [-1, 1]) {
      B.cyl(0.09, 0.09, 1.0, 8, 0, 0.96, sd * 0.78, DK, 0, 1, 'x');
      B.cyl(0.18, 0.18, 0.08, 10, -0.05, 0.96, sd * 0.78, STEEL, 0, 1, 'x');
      B.cyl(0.18, 0.18, 0.08, 10,  0.05, 0.96, sd * 0.78, STEEL, 0, 1, 'x');
      /* Twin draped black rubber MU/air-brake hoses + yellow safety coupling chains */
      B.rod(-0.48, 0.88, sd * 0.36, 0, 0.54, sd * 0.44, 0.036, RUB, 0);
      B.rod(0, 0.54, sd * 0.44, 0.48, 0.88, sd * 0.36, 0.036, RUB, 0);
      B.rod(-0.48, 1.48, sd * 0.66, 0, 1.32, sd * 0.66, 0.022, KAI_YEL, 0);
      B.rod(0, 1.32, sd * 0.66, 0.48, 1.48, sd * 0.66, 0.022, KAI_YEL, 0);
    }
    /* Footplate gangway bridge connecting locomotive rear platform to coach #1 vestibule */
    B.box(0.96, 0.07, 1.12, 0, 1.12, 0, STEEL, 0, 1);
    return B.build();
  };

  /* =====================================================================
     5. LOKOMOTIF KAI CC206 (GE CM20EMP — Sculpted Multi-Facet Twin-Cab!)
     Exact physical extents: rear = -8.82, front = +8.82
     ===================================================================== */
  const buildCC206 = () => {
    const B = MK();
    const SEC_LOCO = makeSection(1.38, [1.04, 1.38, 1.54, 1.76, 2.98, 3.12], 3.12, 3.52);
    const locoCol = (tag, y) => {
      if (y > 3.12) return [ROOF, 0, 0];
      if (y < 1.46) return [KAI_BLU, 0, 0];
      if (y < 1.72) return [KAI_ORG, 0, 0];
      if (tag === 'rad' && y > 2.14 && y < 2.96) return [DKG, 0, 1];
      if (tag === 'door' && y > 1.84 && y < 2.86) return [GLS, 4, 2];
      return [WHT, 0, 0];
    };
    extrudeCar(B, SEC_LOCO, [
      [-6.55, -5.65, 'door'], [-5.65, -2.85, 'body'], [-2.85, 0.45, 'rad'],
      [0.45, 5.65, 'body'], [5.65, 6.55, 'door']
    ], locoCol);
    /* Tapered dynamic-brake radiator blister + slatted side intake louvers + exhaust silencer + 3-chime horns */
    addRoofHvac(B, -1.15, 5.2, 2.02, 3.50, 0.28, DKG, 3);
    for (let lx = -2.75; lx <= 0.35; lx += 0.34) {
      for (const sd of [-1, 1]) B.box(0.10, 0.78, 0.055, lx, 2.54, sd * 1.40, DK, 0, 1);
    }
    /* Engine hood panel access seams & side boarding door steps + cab recessed side windows */
    for (const sd of [-1, 1]) {
      for (const sx of [-4.4, -3.2, 1.2, 2.4, 3.6, 4.8]) B.box(0.03, 1.24, 0.025, sx, 2.38, sd * 1.39, STEEL);
      for (const dx of [-6.10, 6.10]) {
        B.box(0.96, 0.05, 0.04, dx, 2.88, sd * 1.40, RUB); // cab side window top frame
        B.box(0.96, 0.05, 0.04, dx, 1.82, sd * 1.40, CHRM, 0, 1); // sill
        B.box(0.05, 0.88, 0.05, dx - 0.50, 1.98, sd * 1.41, KAI_YEL); // boarding grab rail
        B.box(0.66, 0.08, 0.16, dx, 0.72, sd * 1.36, STEEL, 0, 1); // cab footstep ladder
      }
    }
    /* Sculpted diesel exhaust chimney & dual 3-chime horn clusters */
    B.cyl(0.32, 0.28, 0.38, 10, 2.85, 3.68, 0, DK, 0, 1, 'y');
    B.box(1.18, 0.22, 1.02, 2.85, 3.58, 0, DKG, 0, 1);
    for (const hx of [-4.9, 4.9]) {
      for (const hz of [-0.18, 0, 0.18]) B.cyl(0.04, 0.08, 0.36, 6, hx, 3.64, hz, CHRM, 0, 1, 'x');
    }
    /* Sculpted beveled GE CM20EMP twin-cab noses at BOTH ends (+X lead cab, -X rear cab!) */
    for (const sd of [1, -1]) {
      const fHead = sd > 0;
      /* Smoothly beveled lower nose hood (6.55 -> 8.82 m) tapering width 1.38 -> 1.12 m with KAI stripes baked cleanly onto bevels! */
      const bandQuad = (x0, x1, w0, w1, y0, y1, col) => {
        for (const zs of [-1, 1]) B.quad([x0, y0, zs * w0], [x1, y0, zs * w1], [x1, y1, zs * w1], [x0, y1, zs * w0], col, 0, 0, [0, 0, zs]);
        B.quad([x1, y0, -w1], [x1, y0, w1], [x1, y1, w1], [x1, y1, -w1], col, 0, 0, [sd, 0, 0]);
      };
      bandQuad(sd * 6.55, sd * 8.82, 1.38, 1.12, 1.04, 1.46, KAI_BLU);
      bandQuad(sd * 6.55, sd * 8.82, 1.38, 1.12, 1.46, 1.72, KAI_ORG);
      bandQuad(sd * 6.55, sd * 8.82, 1.38, 1.12, 1.72, 2.26, WHT);
      B.quad([sd * 6.55, 2.26, -1.38], [sd * 8.82, 2.26, -1.12], [sd * 8.82, 2.26, 1.12], [sd * 6.55, 2.26, 1.38], WHT, 0, 0, [0, 1, 0]);
      /* Raked upper cab windshield cheeks & roof brow */
      const xCab0 = sd * 6.55, xCabBot = sd * 8.16, xCabTop = sd * 7.64;
      B.quad([xCab0, 2.26, -1.36], [xCabBot, 2.26, -1.22], [xCabTop, 3.16, -1.14], [xCab0, 3.16, -1.34], WHT, 0, 0, [0, 0, -1]);
      B.quad([xCab0, 2.26,  1.36], [xCabBot, 2.26,  1.22], [xCabTop, 3.16,  1.14], [xCab0, 3.16,  1.34], WHT, 0, 0, [0, 0,  1]);
      B.quad([xCab0, 3.16, -1.34], [xCabTop, 3.16, -1.14], [xCabTop, 3.16,  1.14], [xCab0, 3.16,  1.34], ROOF, 0, 0, [0, 1, 0]);
      /* Recessed raked twin panoramic cab windshields + center mullion + sun visor brow + wiper arms! */
      B.quad([xCabBot, 2.28, -1.12], [xCabBot, 2.28, 1.12], [xCabTop, 3.08, 1.05], [xCabTop, 3.08, -1.05], GLS, 4, 2, [sd, 0.35, 0]);
      B.box(0.09, 0.84, 0.11, sd * 7.92, 2.68, 0, DK, 0, 0, sd * 0.52); // center mullion
      B.box(0.24, 0.08, 2.22, sd * 7.72, 3.16, 0, DKG, 0, 1); // cab brow overhang visor
      for (const wz of [-0.52, 0.52]) B.rod(sd * 8.06, 2.34, wz, sd * 7.82, 2.86, wz + 0.14, 0.018, DK, 0); // wipers
      /* Upper cab brow LED spotlight + sculpted lower nose headlight housings with chrome bezels */
      B.box(0.14, 0.22, 0.54, sd * 7.72, 3.26, 0, DKG, 0, 1);
      B.box(0.10, 0.14, 0.42, sd * 7.78, 3.26, 0, fHead ? [1, 0.96, 0.82] : [0.5, 0.1, 0.1], fHead ? 1 : 0, 2);
      for (const z of [-0.72, 0.72]) {
        B.box(0.12, 0.24, 0.40, sd * 8.80, 1.56, z, CHRM, 0, 1); // chrome bezel housing
        B.box(0.10, 0.16, 0.32, sd * 8.85, 1.56, z, fHead ? [1, 0.97, 0.88] : [0.92, 0.08, 0.06], fHead ? 1 : 2, 2);
      }
      /* Ribbed sloped blue cowcatcher snowplow + anticlimber + bright yellow GE safety handrails */
      B.box(0.46, 0.50, 2.48, sd * 8.76, 0.66, 0, KAI_BLU, 0, 0, sd * 0.26);
      B.box(0.32, 0.16, 2.52, sd * 8.76, 0.98, 0, KAI_YEL, 0, 0); // high-vis anticlimber buffer beam
      if (fHead) B.box(0.44, 0.22, 0.34, sd * 8.98, 0.84, 0, DK, 0, 1); // front coupler head
      for (const z of [-1.14, 1.14]) {
        B.cyl(0.032, 0.032, 1.18, 6, sd * 8.82, 1.60, z, KAI_YEL, 0, 0, 'y');
        B.rod(sd * 8.82, 2.16, z, sd * 7.90, 2.16, z * 1.06, 0.028, KAI_YEL, 0);
      }
    }
    B.box(16.8, 0.46, 2.46, 0, 0.80, 0, UND);
    B.box(4.8, 0.56, 2.18, 0, 0.52, 0, [0.14, 0.15, 0.17]); // main diesel fuel tank
    for (const sd of [-1, 1]) B.cyl(0.19, 0.19, 2.2, 8, 2.6, 0.62, sd * 1.06, STEEL, 0, 1, 'x'); // main air reservoirs
    addBogies(B, [-5.6, 5.6], [-1.32, 0, 1.32], 0.46, 1.00);
    return B.build();
  };

  /* =====================================================================
     6. LOKOMOTIF KAI CC203 (GE U20C — Sculpted Aerodynamic Sloped Nose!)
     Exact physical extents: rear = -7.80, front = +8.45
     ===================================================================== */
  const buildCC203 = () => {
    const B = MK();
    const SEC_HOOD = makeSection(1.06, [1.14, 1.48, 1.72, 2.94, 3.06], 3.06, 3.38);
    const hoodCol = (tag, y) => {
      if (y > 3.06) return [ROOF, 0, 0];
      if (y < 1.48) return [KAI_BLU, 0, 0];
      if (y < 1.72) return [KAI_ORG, 0, 0];
      if (tag === 'rad' && y > 2.08 && y < 2.86) return [DKG, 0, 1];
      return [WHT, 0, 0];
    };
    extrudeCar(B, SEC_HOOD, [
      [-7.80, -4.55, 'rad'], [-4.55, 3.85, 'body']
    ], hoodCol);
    B.capLoop(SEC_HOOD, -7.80, -1, (y) => y < 1.48 ? [KAI_BLU, 0, 0] : y < 1.72 ? [KAI_ORG, 0, 0] : [WHT, 0, 0]);
    /* Full-width walkway deck + socketed bright yellow safety handrail stanchions along narrow GE long-hood */
    B.box(16.4, 0.24, 2.66, 0, 1.04, 0, KAI_BLU, 0, 0);
    for (const sd of [-1, 1]) {
      B.cyl(0.028, 0.028, 11.4, 6, -1.95, 2.04, sd * 1.28, KAI_YEL, 0, 0, 'x');
      B.cyl(0.024, 0.024, 11.4, 6, -1.95, 1.56, sd * 1.28, KAI_YEL, 0, 0, 'x');
      for (let px = -7.4; px <= 3.6; px += 1.8) B.cyl(0.026, 0.026, 0.98, 6, px, 1.56, sd * 1.28, KAI_YEL, 0, 0, 'y');
      for (let lx = -7.3; lx <= -4.7; lx += 0.38) B.box(0.10, 0.76, 0.055, lx, 2.48, sd * 1.08, DK, 0, 1);
      for (let dx = -3.8; dx <= 3.0; dx += 1.15) B.box(0.03, 1.20, 0.03, dx, 2.34, sd * 1.07, STEEL); // engine hood doors
    }
    /* Top radiator fan blisters + exhaust stack + dynamic brake housing */
    addRoofHvac(B, -6.1, 3.0, 1.88, 3.36, 0.20, DKG, 2);
    B.cyl(0.28, 0.24, 0.40, 10, 1.40, 3.54, 0, DK, 0, 1, 'y');
    /* Full-width crew cab (+3.85..+6.20 m) + ICONIC STEEPLY SLOPED CC203 AERODYNAMIC NOSE (+6.20..+8.45 m!) */
    const SEC_CAB = makeSection(1.34, [1.14, 1.48, 1.72, 3.04], 3.04, 3.44);
    extrudeCar(B, SEC_CAB, [[3.85, 6.20, 'cab']], (t, y) => y > 3.04 ? [ROOF, 0, 0] : y < 1.48 ? [KAI_BLU, 0, 0] : y < 1.72 ? [KAI_ORG, 0, 0] : [WHT, 0, 0]);
    B.capLoop(SEC_CAB, 3.85, -1, () => [WHT, 0, 0]);
    for (const sd of [-1, 1]) {
      B.box(1.42, 0.68, 0.05, 5.15, 2.48, sd * 1.35, GLS, 4, 2);
      B.box(1.48, 0.045, 0.06, 5.15, 2.84, sd * 1.36, RUB);
      B.box(1.48, 0.045, 0.06, 5.15, 2.12, sd * 1.36, CHRM, 0, 1);
    }
    addAeroNose(
      B, SEC_CAB, 6.20, 2.25, 1.35, 0.78, 0.56,
      (y) => y > 2.95 ? [ROOF, 0, 0] : y < 1.48 ? [KAI_BLU, 0, 0] : y < 1.72 ? [KAI_ORG, 0, 0] : [WHT, 0, 0],
      (y, z) => (y > 2.14 && y < 2.96 && Math.abs(z) < 0.98) ? [GLS, 4, 2] : y < 1.48 ? [KAI_BLU, 0, 0] : y < 1.72 ? [KAI_ORG, 0, 0] : [WHT, 0, 0]
    );
    B.box(0.12, 0.20, 0.48, 7.12, 3.14, 0, DKG, 0, 1);
    B.box(0.10, 0.15, 0.40, 7.16, 3.14, 0, [1, 0.96, 0.84], 1, 2);
    for (const z of [-0.66, 0.66]) {
      B.box(0.12, 0.22, 0.36, 8.38, 1.56, z, CHRM, 0, 1);
      B.box(0.10, 0.16, 0.30, 8.42, 1.56, z, [1, 0.97, 0.88], 1, 2);
      B.box(0.08, 0.16, 0.26, -7.84, 1.52, z, [0.92, 0.08, 0.06], 2, 2);
    }
    B.box(0.42, 0.48, 2.42, 8.38, 0.66, 0, KAI_BLU, 0, 0, 0.26);
    B.box(0.46, 0.22, 0.34, 8.62, 0.84, 0, DK, 0, 1);
    B.box(15.6, 0.44, 2.38, 0, 0.78, 0, UND);
    B.box(4.2, 0.52, 2.04, -0.4, 0.54, 0, [0.14, 0.15, 0.17]);
    addBogies(B, [-5.2, 5.2], [-1.26, 0, 1.26], 0.45, 0.98);
    return B.build();
  };

  /* =====================================================================
     7. KAI PASSENGER COACHES (SSNG 2024+ / Panoramic / Pembangkit / Mild)
     Exact physical extents: rear = -9.90, front = +9.90
     ===================================================================== */
  const buildKaiCoach = (variant = 'ssng', isTail = false) => {
    const B = MK();
    const isSSNG = variant === 'ssng' || variant === 'panoramic' || variant === 'pembangkit';
    const baseBody = isSSNG ? SS_BR : WHT;
    const baseMat = isSSNG ? 1 : 0;

    const winSpans = [];
    const coachSegs = () => {
      const S = [];
      S.push([-9.90, -8.95, 'end'], [-8.95, -7.95, 'd'], [-7.95, -7.45, 'end']);
      if (variant === 'pembangkit') {
        S.push([-7.45, -4.40, 'louv'], [-4.40, -3.50, 'p'], [-3.50, -0.40, 'louv'], [-0.40, 0.50, 'p'], [0.50, 3.60, 'louv'], [3.60, 4.50, 'p'], [4.50, 7.45, 'louv']);
      } else if (variant === 'panoramic') {
        S.push([-7.45, 7.45, 'pano']);
        for (let i = 0; i < 6; i++) winSpans.push([-7.35 + i * 2.45, -7.35 + i * 2.45 + 2.30]);
      } else {
        for (let i = 0; i < 7; i++) {
          const x0 = -7.45 + i * 2.13;
          S.push([x0, x0 + 0.34, 'p'], [x0 + 0.34, x0 + 1.84, 'w'], [x0 + 1.84, x0 + 2.13, 'p']);
          winSpans.push([x0 + 0.34, x0 + 1.84]);
        }
      }
      S.push([7.45, 7.95, 'end'], [7.95, 8.95, 'd'], [8.95, 9.90, 'end']);
      return S;
    };

    const coachCol = (tag, y, z) => {
      if (variant === 'panoramic' && y > 3.12 && Math.abs(z) < 0.96) return [GLS, 4, 2];
      if (y > 3.08) return [ROOF, 0, 0];
      if (isSSNG) {
        if (y < 1.24) return [SSD, 0, 1];
        if (variant === 'panoramic') {
          if (y < 1.48) return [KAI_IND, 0, 0];
          if (y < 1.62) return [PANO_GLD, 0, 0];
          if (tag === 'pano' && y > 1.66 && y < 2.92) return [GLS, 4, 2];
          if (y > 2.92) return [KAI_IND, 0, 0];
        } else {
          if (y < 1.38) return [KAI_IND, 0, 0];
          if (y < 1.54) return [KAI_ORG, 0, 0];
          if (tag === 'louv' && y > 1.76 && y < 2.74) return [DKG, 0, 1];
          if (tag === 'w' && y > 1.78 && y < 2.68) return [GLS, 4, 2];
          if (tag === 'p' && y > 1.78 && y < 2.68) return [SSNG_MAG, 0, 0];
          if (y > 2.92) return [SSNG_MAG, 0, 0];
        }
        if (tag === 'd' && y < 2.78) return (y > 1.86 && y < 2.58) ? [GLS, 4, 2] : [SSD, 0, 1];
        return [baseBody, 0, baseMat];
      } else {
        if (y < 1.36) return [KAI_BLU, 0, 0];
        if (y < 1.58) return [KAI_ORG, 0, 0];
        if (y > 2.92) return [KAI_BLU, 0, 0];
        if (tag === 'w' && y > 1.78 && y < 2.66) return [GLS, 4, 2];
        if (tag === 'd' && y < 2.78) return (y > 1.86 && y < 2.58) ? [GLS, 4, 2] : [WHT, 0, 0];
        return [WHT, 0, 0];
      }
    };

    extrudeCar(B, SEC_STD, coachSegs(), coachCol);
    B.capLoop(SEC_STD, -9.90, -1, () => [baseBody, 0, baseMat]);
    B.capLoop(SEC_STD,  9.90,  1, () => [baseBody, 0, baseMat]);

    /* 3D window frames, sills, boarding doors, footsteps, and fluted stainless ribs! */
    addSideTectonics(B, W, winSpans, [-8.45, 8.45], {
      winY0: variant === 'panoramic' ? 1.66 : 1.78,
      winY1: variant === 'panoramic' ? 2.92 : 2.68,
      frameCol: variant === 'panoramic' ? PANO_GLD : RUB,
      sillCol: variant === 'panoramic' ? PANO_GLD : CHRM,
      fluted: isSSNG,
      carHalfL: 9.80
    });

    /* Tail red markers + end vestibule diaphragm rim (inter-car span bridged dynamically by G.gangway!) */
    if (isTail) {
      for (const z of [-0.74, 0.74]) {
        B.box(0.08, 0.22, 0.30, 9.93, 1.50, z, CHRM, 0, 1);
        B.box(0.08, 0.16, 0.22, 9.96, 1.50, z, [0.94, 0.08, 0.06], 2, 2);
      }
      B.box(0.32, 0.20, 0.30, 10.08, 0.84, 0, DK, 0, 1); // rear tail knuckle coupler
    }

    /* Sculpted Aerodynamic Roof Shrouds (ZERO flat roof boxes!) */
    if (variant === 'pembangkit') {
      addRoofHvac(B, 0, 14.2, 1.98, 3.50, 0.26, DKG, 4);
      for (const ex of [-4.2, 2.6]) B.cyl(0.28, 0.24, 0.34, 10, ex, 3.84, 0, DK, 0, 1, 'y');
      for (let lx = -7.2; lx <= 7.2; lx += 0.48) {
        for (const sd of [-1, 1]) B.box(0.08, 0.92, 0.045, lx, 2.25, sd * (W + 0.018), DK, 0, 1);
      }
    } else if (variant === 'panoramic') {
      for (let mx = -6.8; mx <= 6.8; mx += 1.7) B.box(0.14, 0.08, 2.04, mx, 3.53, 0, KAI_IND, 0, 0);
      for (const sd of [-1, 1]) B.box(14.8, 0.09, 0.12, 0, 3.50, sd * 0.96, PANO_GLD, 0, 1);
      for (const x of [-8.4, 8.4]) addRoofHvac(B, x, 2.4, 1.70, 3.50, 0.22, ACU, 2);
    } else if (isSSNG) {
      addRoofHvac(B, 0, 14.0, 1.98, 3.50, 0.25, ACU, 4);
    } else {
      for (const x of [-4.6, 4.6]) addRoofHvac(B, x, 3.8, 1.88, 3.50, 0.26, ACU, 2);
    }

    addUnderframeGear(B, 8.6);
    addBogies(B, [-6.8, 6.8]);
    return B.build();
  };

  /* =====================================================================
     8. KRL COMMUTER LINE — 3 REAL JABODETABEK SERIES (JR 205, CLI-125, TM 6000)
     Exact physical extents: rear = -10.00, front = +10.00 (cab nose extends cleanly forward)
     ===================================================================== */
  const krlSegs = cab => {
    const S = [], winSpans = [], add = (a, b, t) => { S.push([a, b, t]); if (t === 'w') winSpans.push([a, b]); };
    const winRun = (a, b) => {
      const w = (b - a - 0.6) / 2;
      add(a, a + 0.2, 'p'); add(a + 0.2, a + 0.2 + w, 'w'); add(a + 0.2 + w, a + 0.4 + w, 'p'); add(a + 0.4 + w, b - 0.2, 'w'); add(b - 0.2, b, 'p');
    };
    const door = c => { add(c - 0.65, c - 0.6, 'g'); add(c - 0.6, c + 0.6, 'd'); add(c + 0.6, c + 0.65, 'g'); };
    if (cab) add(-10, -7.55, 'p'); else { add(-10, -9.65, 'p'); add(-9.65, -8.75, 'w'); add(-8.75, -7.55, 'p'); }
    door(-6.9); winRun(-6.25, -2.95); door(-2.3); winRun(-1.65, 1.65); door(2.3); winRun(2.95, 6.25); door(6.9);
    if (cab) { add(7.55, 8.05, 'p'); add(8.05, 9.05, 'w'); add(9.05, 9.6, 'p'); } else add(7.55, 10, 'p');
    return { S, winSpans };
  };

  const buildKrlCar = (series, cab, tail, panto) => {
    const B = MK();
    const isCLI = series === 'cli125';
    const isTM  = series === 'tm6000';
    const bodyBase = isCLI ? CLI_GRY : SS;
    const doorBase = isCLI ? [0.76, 0.78, 0.80] : SSD;

    const sideCol = (seg, y) => {
      if (y > 3.08) return [ROOF, 0, 0];
      if (seg === 'g' && y < 2.80) return [DK, 0, 0];
      if (isCLI) {
        if (y < 1.24) return [DKG, 0, 0];
        if (y < 1.56) return [RED, 0, 0];
        if (y < 1.68) return [WHT, 0, 0];
        if (y > 2.92 && y < 3.04) return [RED, 0, 0];
        if (seg === 'w' && y > 1.78 && y < 2.64) return [GLS, 4, 2];
        if (seg === 'd' && y < 2.80) return y > 1.85 && y < 2.58 ? [GLS, 4, 2] : [doorBase, 0, 1];
        if (seg === 'p' && y > 1.72 && y < 2.86) return [[0.86, 0.88, 0.90], 0, 1];
        return [bodyBase, 0, 1];
      }
      const b = y < 1.24 ? SS : y < 1.32 ? DK : y < 1.58 ? RED : y < 1.66 ? WHT : (y > 2.92 && y < 3.00) ? RED : null;
      if (b) return [b, 0, b === SS ? 1 : 0];
      if (seg === 'w' && y > 1.78 && y < 2.64) return [GLS, 4, 2];
      if (seg === 'd' && y < 2.80) return y > 1.85 && y < 2.58 ? [GLS, 4, 2] : [doorBase, 0, 1];
      return [bodyBase, 0, 1];
    };

    const { S: segs, winSpans } = krlSegs(cab);
    if (!cab) segs[segs.length - 1][1] = 10.0;
    else if (!isCLI && !isTM) segs[segs.length - 1][1] = 10.0;
    extrudeCar(B, SEC_STD, segs, sideCol);
    B.capLoop(SEC_STD, -10.0, -1, () => [bodyBase, 0, 1]);

    addSideTectonics(B, W, winSpans, [-6.9, -2.3, 2.3, 6.9], {
      winY0: 1.78, winY1: 2.64, fluted: !isCLI, carHalfL: 9.80
    });

    if (!cab) {
      B.capLoop(SEC_STD, 10.0, 1, () => [bodyBase, 0, 1]);
    } else if (isCLI) {
      addAeroNose(
        B, SEC_STD, 9.60, 1.08, 0.62, 0.84, 0.24,
        (y) => y > 3.04 ? [ROOF, 0, 0] : y < 1.26 ? [DKG, 0, 0] : y < 1.56 ? [RED, 0, 0] : y < 1.68 ? [WHT, 0, 0] : [CLI_GRY, 0, 1],
        (y, z) => (y > 1.78 && y < 2.86 && Math.abs(z) < 1.18) ? [GLS, 0, 2] : y < 1.34 ? [DKG, 0, 0] : y < 1.62 ? [RED, 0, 0] : [DKG, 0, 0]
      );
      B.box(0.06, 0.16, 1.18, 10.22, 2.90, 0, [1.0, 0.60, 0.14], 3);
      for (const z of [-0.94, 0.94]) {
        B.box(0.10, 0.20, 0.48, 10.52, 1.50, z, CHRM, 0, 1);
        B.box(0.08, 0.14, 0.42, 10.57, 1.50, z, tail ? [0.94, 0.08, 0.06] : [0.98, 0.99, 1.0], tail ? 2 : 1, 2);
      }
      B.box(0.40, 0.42, 2.54, 10.28, 0.62, 0, DKG, 0, 0, 0.14);
      B.box(0.34, 0.18, 0.32, 10.62, 0.82, 0, DK, 0, 1);
    } else if (isTM) {
      addAeroNose(
        B, SEC_STD, 9.60, 0.72, 0.34, 0.94, 0.14,
        (y) => y > 3.04 ? [ROOF, 0, 0] : y < 1.24 ? [DKG, 0, 0] : y < 1.58 ? [RED, 0, 0] : y < 1.66 ? [WHT, 0, 0] : [SS, 0, 1],
        (y, z) => {
          if (y > 1.84 && y < 2.78 && z > -1.16 && z < 0.32) return [GLS, 0, 2];
          if (y > 1.84 && y < 2.78 && z > 0.50 && z < 1.12) return [GLS, 0, 2];
          if (y < 1.24) return [DKG, 0, 0];
          if (y < 1.58) return [RED, 0, 0];
          if (y < 1.66) return [WHT, 0, 0];
          return [SS, 0, 1];
        }
      );
      B.box(0.06, 0.16, 0.98, 10.08, 2.88, -0.35, [0.95, 0.56, 0.14], 3);
      for (const z of [-1.02, 1.02]) B.box(0.08, 0.16, 0.32, 10.25, 1.48, z, tail ? [0.94, 0.08, 0.06] : [1, 0.97, 0.88], tail ? 2 : 1, 2);
      B.box(0.36, 0.42, 2.58, 10.05, 0.62, 0, RED, 0, 0, 0.12);
      B.box(0.32, 0.18, 0.32, 10.32, 0.82, 0, DK, 0, 1);
    } else {
      const fc = y => y < 1.24 ? [DKG, 0, 0] : y < 1.32 ? [DK, 0, 0] : y < 1.58 ? [RED, 0, 0] : y < 1.66 ? [WHT, 0, 0] : y < 1.78 ? [DKG, 0, 0] : y < 2.80 ? [GLS, 0, 2] : [DKG, 0, 0];
      for (let k = 0; k < SIDE_Y_STD.length - 1; k++) {
        const ya = SIDE_Y_STD[k], yb = SIDE_Y_STD[k + 1], [col, li, mt] = fc((ya + yb) * 0.5);
        B.quad([10, ya, -W], [10, ya, W], [10, yb, W], [10, yb, -W], col, li, mt, [1, 0, 0]);
      }
      const RT = SEC_STD.filter(([, y]) => y >= 3.08);
      for (let k = 0; k < RT.length - 1; k++) B.tri([10, 3.08, 0], [10, RT[k][1], RT[k][0]], [10, RT[k + 1][1], RT[k + 1][0]], ROOF, 0, 0, [1, 0, 0]);
      for (const z of [-0.47, 0.47]) B.box(0.05, 1.00, 0.075, 10.025, 2.28, z, DKG);
      B.box(0.05, 0.15, 1.15, 10.025, 2.88, 0, [0.92, 0.55, 0.14], 3);
      for (const z of [-1.05, 1.05]) B.box(0.05, 0.16, 0.34, 10.025, 1.46, z, tail ? [0.75, 0.75, 0.7] : [1, 0.97, 0.88], tail ? 0 : 1, 2);
      for (const z of [-0.66, 0.66]) B.box(0.05, 0.12, 0.22, 10.025, 1.46, z, tail ? [0.92, 0.08, 0.06] : [0.35, 0.06, 0.05], tail ? 2 : 0, 2);
      B.box(0.32, 0.42, 2.60, 9.92, 0.62, 0, RED, 0, 0, 0.14); B.box(0.32, 0.18, 0.30, 10.16, 0.82, 0, DK, 0, 1);
    }

    addUnderframeGear(B, 8.6);
    addBogies(B, [-7.0, 7.0]);
    if (isCLI) {
      addRoofHvac(B, -0.4, 14.6, 1.98, 3.50, 0.24, CLI_GRY, 4);
    } else {
      addRoofHvac(B, 0, 4.6, 1.92, 3.50, 0.30, ACU, 3);
      for (const vx of [-5.4, 5.4]) addRoofHvac(B, vx, 2.4, 1.56, 3.50, 0.20, ROOF, 2);
    }
    if (panto) addPantograph(B, 5.6, 3.54, 5.30);
    return B.build();
  };

  /* =====================================================================
     9. KA BANDARA SOEKARNO-HATTA (ARS EA203)
     Exact physical extents: rear = -9.90, front = +9.90 (cab nose -> +10.75)
     ===================================================================== */
  const buildArsCar = (cab, tail, panto) => {
    const B = MK();
    const segs = cab
      ? [[-9.90, -8.2, 'p'], [-8.2, -5.6, 'w'], [-5.6, -4.3, 'd'], [-4.3, -2.5, 'w'], [-2.5, -2.1, 'p'], [-2.1, 2.1, 'w'], [2.1, 2.5, 'p'], [2.5, 4.3, 'w'], [4.3, 5.6, 'd'], [5.6, 8.2, 'w'], [8.2, 9.2, 'p']]
      : [[-9.90, -8.2, 'p'], [-8.2, -5.6, 'w'], [-5.6, -4.3, 'd'], [-4.3, 4.3, 'w'], [4.3, 5.6, 'd'], [5.6, 8.2, 'w'], [8.2, 9.90, 'p']];
    const winSpans = segs.filter(s => s[2] === 'w').map(s => [s[0], s[1]]);
    const arsCol = (seg, y) => {
      if (y > 3.08) return [ROOF, 0, 0];
      if (y < 1.38) return [ARS_NVY, 0, 0];
      if (y < 1.62) return [ARS_ORG, 0, 0];
      if (y > 2.94) return [ARS_NVY, 0, 0];
      if (seg === 'w' && y > 1.80 && y < 2.66) return [GLS, 4, 2];
      if (seg === 'd' && y < 2.78) return (y > 1.86 && y < 2.58) ? [GLS, 4, 2] : [ARS_WHT, 0, 1];
      return [ARS_WHT, 0, 1];
    };
    extrudeCar(B, SEC_STD, segs, arsCol);
    B.capLoop(SEC_STD, -9.90, -1, () => [ARS_WHT, 0, 1]);
    addSideTectonics(B, W, winSpans, [-4.95, 4.95], { winY0: 1.80, winY1: 2.66, carHalfL: 9.7 });
    if (!cab) {
      B.capLoop(SEC_STD, 9.90, 1, () => [ARS_WHT, 0, 1]);
    } else {
      addAeroNose(
        B, SEC_STD, 9.20, 1.55, 0.92, 0.78, 0.34,
        (y) => y > 3.00 ? [ROOF, 0, 0] : y < 1.38 ? [ARS_NVY, 0, 0] : y < 1.62 ? [ARS_ORG, 0, 0] : [ARS_WHT, 0, 0],
        (y, z) => (y > 1.90 && y < 2.86 && Math.abs(z) < 1.06) ? [GLS, 0, 2] : y < 1.38 ? [ARS_NVY, 0, 0] : y < 1.62 ? [ARS_ORG, 0, 0] : [ARS_WHT, 0, 0]
      );
      B.box(0.08, 0.16, 1.12, 10.02, 2.92, 0, ARS_ORG, 3);
      for (const z of [-0.88, 0.88]) B.box(0.10, 0.16, 0.38, 10.66, 1.48, z, tail ? [0.95, 0.08, 0.06] : [1.0, 0.98, 0.90], tail ? 2 : 1, 2);
      B.box(0.44, 0.44, 2.48, 10.30, 0.62, 0, ARS_NVY, 0, 0, 0.16);
    }
    addUnderframeGear(B, 8.6);
    addRoofHvac(B, 0, 13.4, 1.92, 3.50, 0.25, ACU, 4);
    addBogies(B, [-6.8, 6.8]);
    if (panto) addPantograph(B, 4.8, 3.54, 5.26);
    return B.build();
  };

  /* =====================================================================
     10. MRT JAKARTA RATANGGA (Nippon Sharyo — Sculpted Chamfered Nose!)
     Exact physical extents: rear = -9.95, front = +9.95 (cab nose -> +10.55)
     ===================================================================== */
  const buildMrtCar = (cab, tail, panto) => {
    const B = MK();
    const { S: segs, winSpans } = krlSegs(cab);
    segs[0][0] = -9.95;
    if (!cab) segs[segs.length - 1][1] = 9.95;
    else segs[segs.length - 1][1] = 9.40;
    const mrtCol = (seg, y) => {
      if (y > 3.08) return [ROOF, 0, 0];
      if (seg === 'g' && y < 2.80) return [DK, 0, 0];
      if (y < 1.42) return [MRT_BLU, 0, 0];
      if (y < 1.56) return [MRT_CYN, 0, 0];
      if (y < 1.62) return [MRT_GRN, 0, 0];
      if (y > 2.94) return [MRT_BLU, 0, 0];
      if (seg === 'w' && y > 1.78 && y < 2.66) return [GLS, 4, 2];
      if (seg === 'd' && y < 2.80) return y > 1.86 && y < 2.58 ? [GLS, 4, 2] : [SSD, 0, 1];
      return [SS, 0, 1];
    };
    extrudeCar(B, SEC_STD, segs, mrtCol);
    B.capLoop(SEC_STD, -9.95, -1, () => [SS, 0, 1]);
    addSideTectonics(B, W, winSpans, [-6.9, -2.3, 2.3, 6.9], { winY0: 1.78, winY1: 2.66, fluted: true, carHalfL: 9.75 });
    if (!cab) {
      B.capLoop(SEC_STD, 9.95, 1, () => [SS, 0, 1]);
    } else {
      addAeroNose(
        B, SEC_STD, 9.40, 1.15, 0.60, 0.84, 0.24,
        (y) => y > 3.02 ? [ROOF, 0, 0] : y < 1.42 ? [MRT_BLU, 0, 0] : y < 1.58 ? [MRT_CYN, 0, 0] : [DKG, 0, 0],
        (y, z) => (y > 1.84 && y < 2.88 && Math.abs(z) < 1.14) ? [GLS, 0, 2] : y < 1.46 ? [MRT_BLU, 0, 0] : [DKG, 0, 0]
      );
      B.box(0.08, 0.16, 1.15, 10.12, 2.96, 0, MRT_CYN, 3);
      for (const z of [-0.90, 0.90]) B.box(0.10, 0.16, 0.42, 10.46, 1.52, z, tail ? [0.94, 0.08, 0.06] : [0.96, 0.98, 1.0], tail ? 2 : 1, 2);
      B.box(0.38, 0.44, 2.52, 10.18, 0.62, 0, MRT_BLU, 0, 0, 0.14);
    }
    addUnderframeGear(B, 8.6);
    addRoofHvac(B, 0, 5.4, 1.90, 3.50, 0.26, ACU, 3);
    addBogies(B, [-6.8, 6.8]);
    if (panto) addPantograph(B, 4.8, 3.54, 5.20);
    return B.build();
  };

  /* =====================================================================
     11. LRT JABODEBEK (PT INKA GoA-3 Driverless — 750V DC Third-Rail!)
     Exact physical extents: rear = -8.92, front = +8.92 (cab nose -> +9.82)
     ===================================================================== */
  const buildLrtCar = (cab, tail) => {
    const B = MK();
    const segs = cab
      ? [[-8.92, -7.2, 'p'], [-7.2, -5.9, 'd'], [-5.9, -2.5, 'w'], [-2.5, -1.2, 'd'], [-1.2, 1.2, 'w'], [1.2, 2.5, 'd'], [2.5, 5.9, 'w'], [5.9, 7.2, 'd'], [7.2, 8.3, 'p']]
      : [[-8.92, -7.2, 'p'], [-7.2, -5.9, 'd'], [-5.9, -2.5, 'w'], [-2.5, -1.2, 'd'], [-1.2, 1.2, 'w'], [1.2, 2.5, 'd'], [2.5, 5.9, 'w'], [5.9, 7.2, 'd'], [7.2, 8.92, 'p']];
    const winSpans = segs.filter(s => s[2] === 'w').map(s => [s[0], s[1]]);
    const lrtCol = (seg, y) => {
      if (y > 3.02) return [ROOF, 0, 0];
      if (y < 1.54) return [LRT_RED, 0, 0];
      if (y > 2.86) return [LRT_RED, 0, 0];
      if (seg === 'w' && y > 1.74 && y < 2.66) return [GLS, 4, 2];
      if (seg === 'd' && y < 2.78) return (y > 1.82 && y < 2.60) ? [GLS, 4, 2] : [LRT_WHT, 0, 1];
      if (seg === 'p' && y > 1.54 && y < 2.86) return [LRT_WHT, 0, 1];
      if (y > 1.74 && y < 2.66) return [LRT_BLK, 0, 0];
      return [LRT_WHT, 0, 1];
    };
    extrudeCar(B, SEC_LRT, segs, lrtCol);
    B.capLoop(SEC_LRT, -8.92, -1, () => [LRT_WHT, 0, 1]);
    addSideTectonics(B, 1.33, winSpans, [-6.55, -1.85, 1.85, 6.55], { winY0: 1.74, winY1: 2.66, roofY: 3.44, carHalfL: 8.70 });
    if (!cab) {
      B.capLoop(SEC_LRT, 8.92, 1, () => [LRT_WHT, 0, 1]);
    } else {
      addAeroNose(
        B, SEC_LRT, 8.30, 1.52, 0.94, 0.76, 0.34,
        (y) => y > 2.94 ? [LRT_RED, 0, 0] : y < 1.54 ? [LRT_RED, 0, 0] : [LRT_BLK, 0, 0],
        (y, z) => (y > 1.82 && y < 2.82 && Math.abs(z) < 1.02) ? [GLS, 0, 2] : y < 1.54 ? [LRT_RED, 0, 0] : [LRT_BLK, 0, 0]
      );
      B.box(0.08, 0.16, 1.08, 9.12, 2.86, 0, [1.0, 0.62, 0.14], 3);
      for (const z of [-0.82, 0.82]) B.box(0.10, 0.14, 0.44, 9.72, 1.46, z, tail ? [0.95, 0.08, 0.06] : [1.0, 0.98, 0.94], tail ? 2 : 1, 2);
      B.box(0.40, 0.42, 2.38, 9.38, 0.60, 0, LRT_RED, 0, 0, 0.18);
    }
    addUnderframeGear(B, 7.6);
    addRoofHvac(B, 0, 12.2, 1.76, 3.42, 0.22, ACU, 4);
    addBogies(B, [-5.8, 5.8], [-0.95, 0.95], 0.41, 0.92, true);
    return B.build();
  };

  /* =====================================================================
     12. OFFICIAL SURFACE-CONFORMING BRAND LOGOS & FLEET NUMBER PLAQUES
     ===================================================================== */
  const buildDecalCC206 = () => {
    const gs = [];
    for (const sd of [1, -1]) {
      /* Official PT KAI 2020 color logo on engine hood flanks */
      const g = mkDecal(2.35, 1.02, 'kaiCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(2.55, 2.38, sd * 1.402);
      gs.push(g);
      /* Authentic CC 206 13 55 locomotive number plate under side cab window */
      const pn = mkDecal(1.22, 0.56, 'n206');
      if (sd < 0) pn.rotateY(Math.PI);
      pn.translate(6.05, 1.40, sd * 1.404);
      gs.push(pn);
    }
    for (const sd of [1, -1]) {
      const g = mkDecal(1.04, 0.46, 'kaiCol');
      g.rotateY(sd > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      g.translate(sd * 8.842, 1.96, 0);
      gs.push(g);
    }
    return mergeGeometries(gs);
  };

  const buildDecalCC203 = () => {
    const gs = [];
    for (const sd of [1, -1]) {
      const g = mkDecal(2.05, 0.92, 'kaiCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(-0.80, 2.32, sd * 1.082);
      gs.push(g);
      const pn = mkDecal(1.14, 0.52, 'n203');
      if (sd < 0) pn.rotateY(Math.PI);
      pn.translate(5.15, 1.62, sd * 1.362);
      gs.push(pn);
    }
    const gn = mkDecal(0.96, 0.44, 'kaiCol');
    gn.rotateY(Math.PI * 0.5);
    gn.rotateZ(0.45);
    gn.translate(8.045, 1.94, 0);
    gs.push(gn);
    return mergeGeometries(gs);
  };

  const buildDecalKaiCoach = (plaqueKey = 'k1Plq') => {
    const gs = [];
    for (const sd of [1, -1]) {
      for (const xp of [-9.38, 9.38]) {
        const g = mkDecal(1.06, 0.48, 'kaiCol');
        if (sd < 0) g.rotateY(Math.PI);
        g.translate(xp, 2.26, sd * (W + 0.018));
        gs.push(g);
      }
      /* Center train destination nameplate ("ARGO BROMO ANGGREK") + coach class number plate ("K1 0 24 01" / "P 0 24 01" / "PANORAMIC") */
      const bd = mkDecal(2.05, 0.48, plaqueKey === 'panoPlq' ? 'panoPlq' : 'argoBd');
      if (sd < 0) bd.rotateY(Math.PI);
      bd.translate(0.0, 1.44, sd * (W + 0.020));
      gs.push(bd);
      const cl = mkDecal(1.16, 0.46, plaqueKey);
      if (sd < 0) cl.rotateY(Math.PI);
      cl.translate(6.85, 1.44, sd * (W + 0.020));
      gs.push(cl);
    }
    return mergeGeometries(gs);
  };

  const buildDecalKrl = (cab, noseX = 10.022, noseSlope = 0) => {
    const gs = [];
    for (const sd of [1, -1]) {
      const g = mkDecal(1.52, 0.62, 'krlCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(cab ? -8.78 : 8.78, 2.24, sd * (W + 0.018));
      gs.push(g);
      if (cab) {
        const bd = mkDecal(1.56, 0.36, 'krlBd');
        if (sd < 0) bd.rotateY(Math.PI);
        bd.translate(-8.78, 1.46, sd * (W + 0.020));
        gs.push(bd);
      }
    }
    if (cab) {
      const gn = mkDecal(0.84, 0.34, 'krlWht');
      gn.rotateY(Math.PI * 0.5);
      if (noseSlope) gn.rotateZ(noseSlope);
      gn.translate(noseX, 1.12, 0);
      gs.push(gn);
    }
    return mergeGeometries(gs);
  };

  const buildDecalArs = (cab) => {
    const gs = [];
    for (const sd of [1, -1]) {
      const g = mkDecal(1.42, 0.64, 'arsCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(cab ? -9.04 : 9.04, 2.26, sd * (W + 0.018));
      gs.push(g);
      const bd = mkDecal(1.58, 0.36, 'arsBd');
      if (sd < 0) bd.rotateY(Math.PI);
      bd.translate(0.0, 1.46, sd * (W + 0.020));
      gs.push(bd);
    }
    if (cab) {
      const gn = mkDecal(0.86, 0.38, 'arsWht');
      gn.rotateY(Math.PI * 0.5);
      gn.rotateZ(0.24);
      gn.translate(10.72, 1.16, 0);
      gs.push(gn);
    }
    return mergeGeometries(gs);
  };

  const buildDecalMrt = (cab) => {
    const gs = [];
    for (const sd of [1, -1]) {
      const g = mkDecal(1.68, 0.72, 'mrtCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(cab ? -8.76 : 8.76, 2.26, sd * (W + 0.018));
      gs.push(g);
    }
    return mergeGeometries(gs);
  };

  const buildDecalLrt = (cab) => {
    const gs = [];
    for (const sd of [1, -1]) {
      /* Authentic official Wikimedia Jabodebek LRT.svg logo on pearl-white fascia */
      const g = mkDecal(1.48, 0.66, 'lrtCol');
      if (sd < 0) g.rotateY(Math.PI);
      g.translate(cab ? -8.06 : 8.06, 2.20, sd * 1.348);
      gs.push(g);
      if (cab) {
        const gf = mkDecal(1.06, 0.48, 'lrtCol');
        if (sd < 0) gf.rotateY(Math.PI);
        gf.translate(7.76, 2.20, sd * 1.348);
        gs.push(gf);
      }
    }
    if (cab) {
      const gn = mkDecal(0.80, 0.36, 'kaiWht');
      gn.rotateY(Math.PI * 0.5);
      gn.rotateZ(0.28);
      gn.translate(9.77, 1.24, 0);
      gs.push(gn);
    }
    return mergeGeometries(gs);
  };

  /* Exact physical coupler-anchor half-lengths (meters from car origin x=0 to car end wall!) */
  const CAR_DIMS = {
    cc206:   { front: 8.82, rear: 8.82 },
    cc203:   { front: 8.45, rear: 7.80 },
    kai:     { front: 9.90, rear: 9.90 },
    krlCab:  { front: 10.20, rear: 10.00 },
    krlMid:  { front: 10.00, rear: 10.00 },
    arsCab:  { front: 10.75, rear: 9.90 },
    arsMid:  { front: 9.90, rear: 9.90 },
    mrtCab:  { front: 10.55, rear: 9.95 },
    mrtMid:  { front: 9.95, rear: 9.95 },
    lrtCab:  { front: 9.82, rear: 8.92 },
    lrtMid:  { front: 8.92, rear: 8.92 },
    locoGap: 0.66,
    gangGap: 0.54,
  };

  const G = {
    /* Dynamic Articulated Coupling Bridge Units (ZERO inter-car gaps!) */
    gangway:     buildGangwayUnit(),
    locoCoupler: buildLocoCouplerUnit(),

    /* KRL Series 1: Ex-JR 205 */
    head: buildKrlCar('jr205', true, false, false),
    tail: buildKrlCar('jr205', true, true, false),
    mid:  buildKrlCar('jr205', false, false, false),
    midP: buildKrlCar('jr205', false, false, true),
    dCab: buildDecalKrl(true, 10.022, 0),
    dMid: buildDecalKrl(false),

    /* KRL Series 2: CLI-125 (CRRC 2025+ Aerodynamic!) */
    cliHead: buildKrlCar('cli125', true, false, false),
    cliTail: buildKrlCar('cli125', true, true, false),
    cliMid:  buildKrlCar('cli125', false, false, false),
    cliMidP: buildKrlCar('cli125', false, false, true),
    cliDCab: buildDecalKrl(true, 10.655, 0.20),

    /* KRL Series 3: Tokyo Metro 6000 (Sloped Asymmetric!) */
    tmHead: buildKrlCar('tm6000', true, false, false),
    tmTail: buildKrlCar('tm6000', true, true, false),
    tmMid:  buildKrlCar('tm6000', false, false, false),
    tmMidP: buildKrlCar('tm6000', false, false, true),
    tmDCab: buildDecalKrl(true, 10.312, 0.14),

    /* KAI Jarak Jauh: CC206 + SSNG (Eksekutif / Pembangkit P / Panoramic!) + CC203 + Mild Steel Argo! */
    kaiLoco:       buildCC206(),
    kaiDCab:       buildDecalCC206(),
    kaiLoco203:    buildCC203(),
    kaiD203:       buildDecalCC203(),
    kaiMid:        buildKaiCoach('mild', false),
    kaiTail:       buildKaiCoach('mild', true),
    kaiSsngMid:    buildKaiCoach('ssng', false),
    kaiSsngTail:   buildKaiCoach('ssng', true),
    kaiPembangkit: buildKaiCoach('pembangkit', false),
    kaiPanoramic:  buildKaiCoach('panoramic', false),
    kaiDMid:       buildDecalKaiCoach('k1Plq'),
    kaiDPemb:      buildDecalKaiCoach('pPlq'),
    kaiDPano:      buildDecalKaiCoach('panoPlq'),

    /* KA Bandara Soekarno-Hatta (ARS EA203 + official KAI Bandara logo!) */
    arsHead: buildArsCar(true, false, false),
    arsTail: buildArsCar(true, true, false),
    arsMid:  buildArsCar(false, false, false),
    arsMidP: buildArsCar(false, false, true),
    arsDCab: buildDecalArs(true),
    arsDMid: buildDecalArs(false),

    /* MRT Jakarta Ratangga (official MRT Jakarta logo!) */
    mrtHead: buildMrtCar(true, false, false),
    mrtTail: buildMrtCar(true, true, false),
    mrtMid:  buildMrtCar(false, false, false),
    mrtMidP: buildMrtCar(false, false, true),
    mrtDCab: buildDecalMrt(true),
    mrtDMid: buildDecalMrt(false),

    /* LRT Jabodebek (PT INKA GoA-3 + official Jabodebek LRT.svg logo!) */
    lrtHead: buildLrtCar(true, false),
    lrtTail: buildLrtCar(true, true),
    lrtMid:  buildLrtCar(false, false),
    lrtDCab: buildDecalLrt(true),
    lrtDMid: buildDecalLrt(false),
  };

  return { G, CAR_DIMS, railLogoMat, railLogoTex };
}
