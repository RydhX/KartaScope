const KT_SUBZONE_PROFILES = Object.freeze({});
const SG_SUBZONE_PROFILES = Object.freeze({});
const pickRukoBrand = () => null;
const pickCommercialBrand = () => null;
const emitRukoUnit = () => false;
const emitStandaloneQSR = () => false;
const emitApartmentFacade = () => {};
const emitApartmentEntrance = () => {};
const emitApartmentRooftop = () => {};
import {
  solveParcelFrame, emitCommercialParcel, emitRukoStripParcel, emitHouseParcel, emitBuildingPerimeterDressing, emitRearServiceElevation,
} from './parcel-composer.js';
import {
  emitBankBranch, emitPharmacyOrClinic, emitStandaloneMinimarket, emitStandaloneBengkel,
  emitSpbuCanopyExtras, emitAutomotiveShowroom, emitShellSelectStore,
} from './commercial-kits.js';
import {
  PLINTH_EMBED_Y,
  fitBrandSign,
  fromParcelEdge,
  dominantWallAngle,
  safeRoofBox,
  ringCentroid,
} from '../arch/tectonic-kernel.js';
import {
  ParcelOccupancyLedger,
  registerParcelExclusion,
} from '../arch/parcel-ledger.js';
import {
  makeProceduralSink,
  buildAnchoredCanopy,
  buildMountedLightboxSign,
  buildRecessedTowerBay,
  buildGuardhousePost,
  buildParkingGateAssembly,
  buildPerimeterWallAndDivider,
  buildMotoShelterBay,
} from '../arch/component-builders.js';

/**
 * 2-Tier 6-Layer Jakarta Building & Place Emitter:
 *  - emitBuildingMacro(B, bld, env): Tier A permanent overview silhouettes & tall rooftops (840m super-cells).
 *  - emitBuildingDetail(B, bld, env): Tier B streamed 420m street-level places (Layers 2..6 + anchor-relative parcels).
 */

const WIN = {
  0: [3.2, 0.55, 0.5], 1: [3.0, 0.45, 0.55], 2: [1.6, 0.9, 0.78], 3: [4.2, 0.32, 0.62],
  4: [1, 0, 0], 5: [5.0, 0.45, 0.7], 6: [3.4, 0.34, 0.42], 7: [3.4, 0.34, 0.42],
};

const h1 = x => { x = Math.sin(x * 127.1) * 43758.5453; return x - Math.floor(x); };

const CONC = [0.72, 0.69, 0.64], DARK = [0.22, 0.24, 0.27], WOOD = [0.48, 0.34, 0.22];
const WHITE = [0.78, 0.75, 0.70], ZINC = [0.54, 0.57, 0.60];
const SIGN = [[0.78, 0.12, 0.1], [0.05, 0.32, 0.68], [0.95, 0.78, 0.1], [0.92, 0.92, 0.9], [0.1, 0.5, 0.25], [0.9, 0.42, 0.08]];
const TANK = [[0.9, 0.5, 0.14], [0.2, 0.38, 0.66], [0.88, 0.88, 0.85]];
const PAINT = [[0.92, 0.88, 0.78], [0.93, 0.93, 0.91], [0.72, 0.82, 0.88], [0.74, 0.86, 0.78], [0.92, 0.76, 0.68], [0.74, 0.74, 0.73], [0.94, 0.86, 0.58], [0.66, 0.5, 0.4], [0.86, 0.8, 0.9]];
const ROLLC = [[0.62, 0.64, 0.66], [0.3, 0.45, 0.62], [0.36, 0.55, 0.42], [0.72, 0.7, 0.62], [0.55, 0.3, 0.26]];
const GOODS = [[0.85, 0.3, 0.2], [0.2, 0.45, 0.75], [0.95, 0.8, 0.2], [0.3, 0.65, 0.35], [0.85, 0.85, 0.8], [0.55, 0.4, 0.28]];
const AWNC = [[0.2, 0.42, 0.7], [0.62, 0.64, 0.65], [0.3, 0.6, 0.4], [0.8, 0.3, 0.2], [0.85, 0.85, 0.8]];
const GRC = [[0.2, 0.21, 0.22], [0.9, 0.9, 0.88], [0.25, 0.4, 0.3], [0.45, 0.25, 0.2]];
const DOORC = [[0.45, 0.3, 0.2], [0.3, 0.42, 0.55], [0.55, 0.52, 0.45], [0.3, 0.5, 0.35]];

function resolveConcColor(r, st, hs) {
  const tint = 0.88 + 0.14 * hs(2);
  let bRgb = CONC;
  if (r.c && /^#?[0-9a-f]{6}$/i.test(r.c)) {
    const hex = parseInt(r.c.replace('#', ''), 16);
    const cr = ((hex >> 16) & 255) / 255, cg = ((hex >> 8) & 255) / 255, cb = (hex & 255) / 255;
    bRgb = [CONC[0] * 0.35 + cr * 0.60, CONC[1] * 0.35 + cg * 0.60, CONC[2] * 0.35 + cb * 0.60];
  } else if (st === 1) bRgb = [0.64, 0.42, 0.32];
  else if (st === 2) bRgb = [0.36, 0.44, 0.52];
  else if (st === 5) bRgb = [0.58, 0.61, 0.65];
  return [Math.min(0.76, bRgb[0] * tint), Math.min(0.76, bRgb[1] * tint), Math.min(0.76, bRgb[2] * tint)];
}

/** Adapt any edge/ParcelFrame/longest object cleanly into a right-handed `EdgeFrame`. */
function edgeToFrame(e, yBase = 0) {
  const tx = e.tx ?? e.t?.[0] ?? 1;
  const tz = e.tz ?? e.t?.[1] ?? 0;
  const nx = e.nx ?? e.n?.[0] ?? tz;
  const nz = e.nz ?? e.n?.[1] ?? -tx;
  const l = e.l || 0;
  const mx = e.mx ?? (e.a && e.b ? (e.a[0] + e.b[0]) * 0.5 : (e.a ? e.a[0] + tx * l * 0.5 : 0));
  const mz = e.mz ?? (e.a && e.b ? (e.a[1] + e.b[1]) * 0.5 : (e.a ? e.a[1] + tz * l * 0.5 : 0));
  return fromParcelEdge({ mx, mz, tx, tz, nx, nz, l }, yBase);
}

function uEdgeFromEf(ef, uEf) {
  return ef.edgeLen * 0.5 + ef.signX * uEf;
}

/**
 * Wall-aligned rooftop placement solver using `dominantWallAngle` + `safeRoofBox`
 * (replaces PCA `ARCH.obb(top)` completely so L/T/U/courtyard rooftops NEVER overhang parapets!).
 */
function createRoofPlacer(top, holes, machRing, inRing, hs, minMargin = 1.8) {
  const ang = dominantWallAngle(top);
  const oa = -ang;
  const ca = Math.cos(oa), sa = Math.sin(oa);
  const ux = Math.cos(ang), uz = Math.sin(ang);
  const vx = -Math.sin(ang), vz = Math.cos(ang);
  const [rcx, rcz] = ringCentroid(top);
  const P = (du, dv) => [rcx + ux * du + vx * dv, rcz + uz * du + vz * dv];

  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let i = 0; i < top.length; i++) {
    const rx = top[i][0] - rcx, rz = top[i][1] - rcz;
    const du = rx * ux + rz * uz;
    const dv = rx * vx + rz * vz;
    if (du < u0) u0 = du; if (du > u1) u1 = du;
    if (dv < v0) v0 = dv; if (dv > v1) v1 = dv;
  }
  const uLen = u1 - u0;
  const vLen = v1 - v0;
  const usedR = [];
  const inMach = (x, z) => machRing && inRing(x, z, machRing);

  const fitRect = (x, z, hw, hd, avoidMach = true, margin = minMargin) => {
    const cw = hw + margin, cd = hd + margin;
    const pts = [
      [0, 0],
      [cw, cd], [-cw, cd], [cw, -cd], [-cw, -cd],
      [0, cd], [0, -cd], [cw, 0], [-cw, 0],
    ];
    for (let i = 0; i < pts.length; i++) {
      const lx = pts[i][0], lz = pts[i][1];
      const qx = x + ca * lx + sa * lz;
      const qz = z - sa * lx + ca * lz;
      if (!inRing(qx, qz, top) || holes.some(hl => inRing(qx, qz, hl))) return false;
      if (avoidMach && inMach(qx, qz)) return false;
    }
    const rad = Math.hypot(hw, hd);
    return !usedR.some(([ux0, uz0, ur]) => Math.hypot(ux0 - x, uz0 - z) < ur + rad * 0.80);
  };

  const claimRect = (x, z, hw, hd) => {
    usedR.push([x, z, Math.hypot(hw, hd) + 0.45]);
  };

  const pickSafeBox = (maxW, maxD, minW, minD, avoidMach = true, margin = minMargin) => {
    const box = safeRoofBox(top, { maxW, maxD, minW, minD, margin, holes });
    if (!box) return null;
    if (!fitRect(box.cx, box.cz, box.pw * 0.5, box.pd * 0.5, avoidMach, margin)) return null;
    claimRect(box.cx, box.cz, box.pw * 0.5, box.pd * 0.5);
    return box;
  };

  const pick = (k, hw, hd, avoidMach = true, margin = minMargin) => {
    if (usedR.length === 0) {
      const box = safeRoofBox(top, { maxW: hw * 2 + 0.4, maxD: hd * 2 + 0.4, minW: hw * 2, minD: hd * 2, margin, holes });
      if (box && fitRect(box.cx, box.cz, hw, hd, avoidMach, margin)) {
        claimRect(box.cx, box.cz, hw, hd);
        return [box.cx, box.cz];
      }
    }
    const spanU = Math.max(0.4, uLen - (hw + margin) * 2.0);
    const spanV = Math.max(0.4, vLen - (hd + margin) * 2.0);
    const uMid = (u0 + u1) * 0.5, vMid = (v0 + v1) * 0.5;
    for (let i = 0; i < 12; i++) {
      const du = (hs(k + i * 2) - 0.5) * spanU;
      const dv = (hs(k + i * 2 + 1) - 0.5) * spanV;
      const [x, z] = P(uMid + du, vMid + dv);
      if (fitRect(x, z, hw, hd, avoidMach, margin)) {
        claimRect(x, z, hw, hd);
        return [x, z];
      }
    }
    return null;
  };

  const coreBox = safeRoofBox(top, { maxW: 24, maxD: 20, minW: 2.6, minD: 2.4, margin: minMargin, holes });
  return { ang, oa, ca, sa, uLen, vLen, coreBox, fitRect, claimRect, pick, pickSafeBox };
}

/** Find a strictly in-bounds, collision-free slot in `[0.35 .. l - 0.35]` for `buildParkingGateAssembly`. */
function findFreeParkingGateSlot(ledger, ef, l, gateO, laneWidth, hasMotoLane, preferLeft = true) {
  const candidates = [];
  if (preferLeft) {
    for (let u = 2.6; u <= l - 2.6; u += 0.9) candidates.push(u);
  } else {
    for (let u = l - 2.6; u >= 2.6; u -= 0.9) candidates.push(u);
  }
  const negSpan = hasMotoLane ? 2.05 : 0.72;
  const posSpan = 0.68 + laneWidth + 0.25;
  for (let i = 0; i < candidates.length; i++) {
    const uEdge = candidates[i];
    const uEf = ef.uOf(uEdge);
    const e0 = uEdgeFromEf(ef, uEf - negSpan);
    const e1 = uEdgeFromEf(ef, uEf + posSpan);
    const uMin = Math.min(e0, e1);
    const uMax = Math.max(e0, e1);
    if (uMin < 0.35 || uMax > l - 0.35) continue;
    if (ledger.isFree(uMin, uMax, gateO - 1.85, gateO + 1.85, 0.18)) {
      return { uEdge, uEf, uMin, uMax };
    }
  }
  return null;
}

/**
 * Emit Living Jakarta Compound Entrance Infrastructure on large `kantor`, `hotel`, `institusi`,
 * and `komersial` parcels with `frontClearM >= 5.5` and free ledger space:
 * Pos Satpam, Parking Entry Gate (car+moto ticket dispensers, boom barriers, polisi tidur, gantry),
 * Perimeter Fence Wall / Jersey Road Dividers / Bollards, and Covered Moto Shelter.
 */
function emitOfficeCompoundInfrastructure({ typ, H, l, m, cw, frame, ledger, sink, ef, ctx, hs }) {
  if (!frame || !ledger || !sink || !ef || frame.frontClearM < 5.5 || l < 14) return;
  const apronD = Math.min(11.5, frame.frontClearM - 0.50);
  if (apronD < 4.5) return;

  const isInst = typ === 'institusi';
  const isHotel = typ === 'hotel';
  const isKantor = typ === 'kantor';
  const accentCol = isInst ? [0.16, 0.32, 0.52] : isHotel ? [0.46, 0.34, 0.22] : [0.12, 0.42, 0.78];

  // 1) Parking Entry Gate Assembly (Pos Parkir + Mesin Karcis Mobil/Motor + Palang Parkir + Polisi Tidur + Optional Height Gantry)
  if (l >= 16.5 && !ledger.hasKind('parking_gate')) {
    const laneW = Math.min(3.2, Math.max(2.7, l * 0.12));
    const hasMoto = l >= 20 && !isHotel;
    const gateO = Math.min(apronD - 1.95, Math.max(2.35, apronD * 0.52));
    const slot = findFreeParkingGateSlot(ledger, ef, l, gateO, laneW, hasMoto, true);
    if (slot && ledger.tryReserve(slot.uMin, slot.uMax, gateO - 1.85, gateO + 1.85, 'parking_gate', 0.12)) {
      buildParkingGateAssembly(sink, ef, {
        u: slot.uEf,
        o: gateO,
        laneWidth: laneW,
        hasMotoLane: hasMoto,
        hasBooth: true,
        hasHeightGantry: H >= 24 && (isKantor || isHotel || typ === 'komersial'),
        accentCol,
        minZ: 0.58,
      });
    }
  }

  // 2) Grounded Pos Satpam / Security Guardhouse
  if (!ledger.hasKind('guardhouse')) {
    const guardO = Math.min(apronD - 1.45, Math.max(1.95, apronD * 0.50));
    let guardU = ledger.findFreeSlotU(3.1, guardO - 1.35, guardO + 1.35, 0.45, Math.max(0.45, m - cw * 0.5), 0.7, 0.15);
    if (guardU === null) {
      guardU = ledger.findFreeSlotU(3.1, guardO - 1.35, guardO + 1.35, Math.min(l - 0.45, m + cw * 0.5), l - 0.45, 0.7, 0.15);
    }
    if (guardU !== null && ledger.tryReserve(guardU - 1.55, guardU + 1.55, guardO - 1.35, guardO + 1.35, 'guardhouse', 0.10)) {
      buildGuardhousePost(sink, ef, {
        u: ef.uOf(guardU),
        o: guardO,
        w: 2.15,
        d: 1.95,
        h: 2.65,
        wallCol: isInst ? [0.90, 0.89, 0.85] : [0.86, 0.86, 0.84],
        roofCol: DARK,
        trimCol: accentCol,
        minZ: 0.58,
      });
    }
  }

  // 3) Covered Motorcycle Shelter Bay on wide office / institutional / commercial parcels
  if (l >= 20 && apronD >= 4.6 && !isHotel && !ledger.hasKind('moto_shelter')) {
    const shW = Math.min(5.4, Math.max(4.0, l * 0.18));
    const motoO = Math.min(apronD - 1.45, Math.max(2.45, apronD * 0.52));
    let motoU = ledger.findFreeSlotU(shW + 0.3, motoO - 1.25, motoO + 1.30, Math.min(l - 0.5, m + cw * 0.52), l - 0.5, 0.75, 0.16);
    if (motoU === null) {
      motoU = ledger.findFreeSlotU(shW + 0.3, motoO - 1.25, motoO + 1.30, 0.5, Math.max(0.5, m - cw * 0.52), 0.75, 0.16);
    }
    if (motoU !== null && ledger.tryReserve(motoU - shW * 0.5 - 0.15, motoU + shW * 0.5 + 0.15, motoO - 1.25, motoO + 1.30, 'moto_shelter', 0.10)) {
      buildMotoShelterBay(sink, ef, {
        uCenter: ef.uOf(motoU),
        o: motoO,
        width: shW,
        depth: 2.2,
        h: 2.38,
        minZ: 0.64,
      });
    }
  }

  // 4) Perimeter Fence Wall (institusi) OR Kanstin Jersey Road Dividers / Bollards (kantor/hotel/komersial) along free frontage flanks
  const wallO = apronD - 0.36;
  const wallKind = isInst ? 'fence_wall' : (isHotel ? 'bollard_run' : (hs(681) < 0.55 ? 'jersey_divider' : 'bollard_run'));
  const wings = [
    [0.35, Math.max(0.35, m - Math.max(3.8, cw * 0.44))],
    [Math.min(l - 0.35, m + Math.max(3.8, cw * 0.44)), l - 0.35],
  ];
  for (const [w0, w1] of wings) {
    if (w1 - w0 < 2.0) continue;
    let segStart = null;
    const step = 0.6;
    const flushSeg = (s0, s1) => {
      if (s1 - s0 < 1.6) return;
      const eA = ef.uOf(s0), eB = ef.uOf(s1);
      if (ledger.tryReserve(s0, s1, wallO - 0.28, wallO + 0.28, 'perimeter_wall', 0.05)) {
        buildPerimeterWallAndDivider(sink, ef, {
          u0: Math.min(eA, eB),
          u1: Math.max(eA, eB),
          o: wallO,
          kind: wallKind,
          wallH: isInst ? 1.68 : 1.45,
          pierStep: 3.0,
          wallCol: [0.86, 0.85, 0.81],
          ironCol: DARK,
          minZ: 0.62,
        });
      }
    };
    for (let u = w0; u <= w1; u += step) {
      const free = ledger.isFree(u, Math.min(w1, u + step), wallO - 0.45, wallO + 0.45, 0.12);
      if (free) {
        if (segStart === null) segStart = u;
      } else if (segStart !== null) {
        flushSeg(segStart, u);
        segStart = null;
      }
    }
    if (segStart !== null) flushSeg(segStart, w1);
  }

  // Register structured compound forecourt in street-furniture exclusion rects!
  if (ctx) {
    const [cx, cz] = frame.P(l * 0.5, apronD * 0.5);
    registerParcelExclusion(ctx, cx, cz, l * 0.5, apronD * 0.5, frame.ang, `${typ}_compound`);
  }
}

/**
 * TIER A: Permanent Macro Overview Silhouettes (built once into 840m super-cells at boot in <80ms).
 * Covers tower crowns, helipads, mall skylights, apartment wedge crowns & sky-pools, tall bulkheads,
 * major stasiun/kanopi columns, and >110m aviation masts — ALL strictly wall-aligned via `safeRoofBox`!
 */
export function emitBuildingMacro(B, bld, env) {
  const { areaR, centroid, inRing, MAST } = env;
  const { r, seed, mh, fac, top, typ, A, holes = [], machRing = null, machH = 0 } = B;
  const H = r.h, st = r.st, glass = st === 2;
  const hs = k => h1(seed * 13.7 + k * 3.3);
  const conc = resolveConcColor(r, st, hs);
  const add = (u, x, y, z, ang, sx, sy, sz, col) => bld.addPrim(u, x, y, z, ang, sx, sy, sz, col);

  const inSafeRoof = (x, z, pad = 0.8) => {
    if (!top) return false;
    const pts = pad > 0 ? [[x, z], [x + pad, z], [x - pad, z], [x, z + pad], [x, z - pad]] : [[x, z]];
    return pts.every(([qx, qz]) => inRing(qx, qz, top) && !holes.some(hl => inRing(qx, qz, hl)));
  };

  // 1) Station & large open canopy structural roof fascia/piers (visible from overview!)
  if (typ === 'stasiun' || typ === 'kanopi') {
    for (const [ring, y0, y1] of fac) {
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], b = ring[(k + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
        if (l < 1.8) continue;
        const tx = dx / l, tz = dz / l, nx = tz, nz = -tx, ang = Math.atan2(nx, nz);
        const P = (u, o) => [a[0] + tx * u + nx * o, a[1] + tz * u + nz * o];
        const at = (u0, u, o, y, sx, sy, sz, col) => { const [x, z] = P(u, o); add(u0, x, y, z, ang, sx, sy, sz, col); };
        if (typ === 'stasiun') {
          for (let u = 0.5; u < l; u += 6) at('col', u, 1.4, y0, 0.6, y1 - y0, 0.6, conc);
          at('box', l / 2, -0.4, y1 - 0.1, l + 3, 0.45, 3.6, [0.42, 0.45, 0.48]);
        } else {
          at('box', l / 2, -0.02, y0 - 0.08, l + 0.16, y1 - y0 + 0.18, 0.22, [0.32, 0.35, 0.38]);
          if (l > 2.4 && y0 > 0.8) {
            const nP = Math.max(2, Math.round(l / 7.5) + 1);
            for (let i = 0; i < nP; i++) {
              const u = 0.6 + (l - 1.2) * (nP === 1 ? 0.5 : i / (nP - 1));
              at('col', u, -0.55, PLINTH_EMBED_Y, 0.34, y0 - PLINTH_EMBED_Y + 0.05, 0.34, [0.36, 0.39, 0.42]);
            }
          }
        }
      }
    }
    if (typ === 'kanopi' && A > 180 && mh > 0.8 && top) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of top) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
      for (let gx = x0 + 6; gx <= x1 - 6; gx += 9.5) {
        for (let gz = z0 + 6; gz <= z1 - 6; gz += 9.5) {
          if (inRing(gx, gz, top) && [[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]].every(([ox, oz]) => inRing(gx + ox, gz + oz, top))) {
            add('col', gx, PLINTH_EMBED_Y, gz, 0, 0.34, mh - PLINTH_EMBED_Y + 0.05, 0.34, [0.36, 0.39, 0.42]);
          }
        }
      }
    }
    if (typ === 'kanopi') emitSpbuCanopyExtras({ B, bld });
    return;
  }

  // 2) Flat-roof macro crowns, helipads, mall skylights, apartment sky-pools & MEP penthouses
  //    Strictly wall-aligned via `dominantWallAngle` + `safeRoofBox(top, { margin: 1.8, holes })`!
  //    (Buried parapet coping bar at H - 0.04 removed; parapet rim at H + 0.90 is capped cleanly by shell.)
  if (r.rf === 0 && H >= 11 && top && !r.civRoof && !r.hasPitch && !r.hasMeditCrown) {
    const At = Math.abs(areaR(top));
    const rp = createRoofPlacer(top, holes, machRing, inRing, hs, 1.8);
    const { ang, oa, ca, sa, uLen, vLen, coreBox, fitRect, claimRect, pick, pickSafeBox } = rp;

    // Helipad on CBD towers >= 75m (strict >= 1.8m parapet setback!)
    let placedHeli = false;
    if (H >= 75 && At >= 340 && /kantor|hotel|apartemen/.test(typ) && hs(15) < 0.55) {
      const hBox = pickSafeBox(11.6, 11.6, 11.4, 11.4, true, 1.8);
      if (hBox) {
        add('heli', hBox.cx, H + 0.04, hBox.cz, -hBox.ang, 11.4, 1, 11.4, [1, 1, 1]);
        placedHeli = true;
      }
    }

    // Office / hotel sculptural mechanical penthouses & twin skyline fins
    if ((typ === 'kantor' || typ === 'hotel') && H >= 40 && At >= 180) {
      const maxCW = Math.min(uLen * 0.46, 18.0), maxCD = Math.min(vLen * 0.46, 14.0);
      const pBox = pickSafeBox(maxCW, maxCD, 3.8, 3.2, true, 1.8);
      if (pBox) {
        const cw = pBox.pw, cd = pBox.pd, ch = 2.8 + hs(162) * 2.4;
        const pOa = -pBox.ang, pCa = Math.cos(pOa), pSa = Math.sin(pOa);
        const crCol = glass ? [0.24, 0.28, 0.34] : [0.74, 0.72, 0.67];
        const trCol = hs(164) < 0.5 ? [0.78, 0.72, 0.60] : [0.58, 0.64, 0.70];
        add('rbox', pBox.cx, H, pBox.cz, pOa, cw, ch, cd, crCol);
        add('rbox', pBox.cx, H + ch * 0.55, pBox.cz, pOa, cw + 0.35, ch * 0.28, cd + 0.35, DARK);
        add('rbox', pBox.cx, H + ch, pBox.cz, pOa, cw + 0.6, 0.36, cd + 0.6, trCol);
        if (H >= 64) {
          const finH = ch + 2.2 + hs(166) * 2.4;
          for (const sd of [-1, 1]) {
            const fx = pBox.cx + pCa * (sd * (cw * 0.48)), fz = pBox.cz - pSa * (sd * (cw * 0.48));
            add('rbox', fx, H, fz, pOa, 0.52, finH, cd * 0.86, trCol);
          }
        }
      }
      if (typ === 'hotel' && At >= 320) {
        const pw = Math.min(10.5, uLen * 0.32), pd = Math.min(5.8, vLen * 0.26);
        const pp = pick(168, (pw + 1.4) * 0.5, (pd + 1.4) * 0.5, true, 1.8);
        if (pp) {
          add('rbox', pp[0], H, pp[1], oa, pw + 1.4, 0.24, pd + 1.4, [0.68, 0.56, 0.42]);
          add('rbox', pp[0], H + 0.24, pp[1], oa, pw, 0.14, pd, [0.14, 0.56, 0.74]);
        }
      }
    } else if (typ === 'komersial' && H >= 12 && At >= 420) {
      const sBox = pickSafeBox(Math.min(uLen * 0.42, 16.0), Math.min(vLen * 0.28, 8.5), 4.2, 3.0, true, 1.8);
      if (sBox) {
        const sw = Math.max(3.2, sBox.pw - 0.8), sd2 = Math.max(2.2, sBox.pd - 0.8);
        const sOa = -sBox.ang;
        add('rbox', sBox.cx, H, sBox.cz, sOa, sw + 0.8, 0.55, sd2 + 0.8, WHITE);
        add('rbox', sBox.cx, H + 0.55, sBox.cz, sOa, sw, 0.95, sd2, [0.22, 0.42, 0.58]);
        add('rbox', sBox.cx, H + 1.50, sBox.cz, sOa, sw + 0.3, 0.18, sd2 + 0.3, [0.76, 0.78, 0.82]);
      }
    }

    if (typ === 'apartemen') {
      emitApartmentRooftop({ r, H, At, top, holes, coreBox, ang, oa, ca, sa, uLen, vLen, placedHeli, pick, fitRect, claimRect, add, hs, DARK });
    }

    // Major rooftop HVAC chillers on mid/high-rise buildings >= 18m (strict >= 1.8m margin!)
    if (H >= 18 && typ !== 'kampung' && typ !== 'rumah') {
      const nM = Math.min(3, 1 + Math.floor(At / 480));
      for (let i = 0; i < nM; i++) {
        const w = 2.1 + hs(30 + i) * 2.2, d = 1.6 + hs(31 + i) * 1.6, h = 1.2 + hs(32 + i) * 1.2;
        const p = pick(20 + i * 13, w * 0.5 + 0.1, d * 0.5 + 0.1, true, 1.8);
        if (!p) continue;
        add('rbox', p[0], H, p[1], oa, w, h, d, [0.70, 0.72, 0.74]);
        add('rbox', p[0], H + h * 0.55, p[1], oa, w + 0.06, h * 0.32, d * 0.86, [0.42, 0.45, 0.49]);
      }
    }
  }

  // 3) >110m tower aviation masts & red blinking beacons (anchored at interior safeRoofBox center!)
  if (H > 110 && r.rf === 0 && top && !r.hasMeditCrown) {
    const mBox = safeRoofBox(top, { maxW: 3.0, maxD: 3.0, minW: 1.6, minD: 1.6, margin: 1.8, holes });
    const ctM = mBox ? [mBox.cx, mBox.cz] : centroid(top);
    if (machRing && inRing(ctM[0], ctM[1], machRing)) MAST.push([ctM[0], H + machH, ctM[1], 10 + (seed % 4) * 3.5]);
    else if (inSafeRoof(ctM[0], ctM[1], 0.8)) MAST.push([ctM[0], H, ctM[1], 10 + (seed % 4) * 3.5]);
  }
}

/**
 * TIER B: Full 6-Layer Street-Level Place Reconstruction (executed lazily per active 210m cell!).
 * Reconstructs Layers 2..6 (tectonic facades, 3D tower bays for H > 14m, brand identity kits,
 * ledger-coordinated parcels, living entrance infrastructure, and wall-aligned rooftop details).
 */
export function emitBuildingDetail(B, bld, env) {
  const { ctx, areaR, inRing, parcelStore, roadNear } = env;
  const { r, seed, mh, fac, top, typ, A, holes = [], machRing = null } = B;
  if (typ === 'stasiun' || typ === 'kanopi') return; // handled in Tier A macro pass

  const st = r.st, [cw, wy, wz] = WIN[st] ?? WIN[Math.floor(st)] ?? WIN[0];
  const fl = r.fl || 3.5, H = r.h, hs = k => h1(seed * 13.7 + k * 3.3);
  const glass = st === 2;
  const frameC = typ === 'kantor' || typ === 'hotel' || glass ? DARK : hs(1) < 0.55 ? WHITE : WOOD;
  const conc = resolveConcColor(r, st, hs);
  const signC = SIGN[Math.floor(hs(3) * SIGN.length)];
  const ww = cw * wy, wh = fl * wz;
  const sink = makeProceduralSink(bld);

  const add = (u, x, y, z, ang, sx, sy, sz, col) => bld.addPrim(u, x, y, z, ang, sx, sy, sz, col);
  const BRAND_SIGNS = {
    push(arr) { bld.addBrandSign(arr[0], arr[1], arr[2], arr[3], arr[4], arr[5], arr[6]); },
    get length() { return bld.brandSigns.length / 7; },
  };
  const inSafeRoof = (x, z, pad = 0.8) => {
    if (!top) return false;
    const pts = pad > 0 ? [[x, z], [x + pad, z], [x - pad, z], [x, z + pad], [x, z - pad]] : [[x, z]];
    return pts.every(([qx, qz]) => inRing(qx, qz, top) && !holes.some(hl => inRing(qx, qz, hl)));
  };

  // O(1) Precompiled ParcelFrame + shared 2D ParcelOccupancyLedger (coordinated with Wave 1C kits!)
  const frame = solveParcelFrame(B, parcelStore, roadNear, ctx);
  const ledger = frame
    ? (frame.ledger || (frame.ledger = new ParcelOccupancyLedger(frame.l, frame.frontClearM)))
    : null;
  const frontEdgeIdx = frame ? frame.edgeIdx : -1;
  const secEdgeIdx = frame && frame.isCorner ? frame.sec.edgeIdx : -1;
  const rClrFront = frame ? frame.frontClearM : 3.5;

  let longest = null;
  let handledCommercialBrand = false;
  let emittedCommercialCanopy = false;
  let emittedRukoParcel = false;
  let emittedHouseParcel = false;
  let towerBayCount = 0;

  for (const [ring, y0, y1] of fac) {
    let per = (seed * 37) % 11;
    const lowB = y1 <= 8;
    const start = (y1 > 9 ? (y1 > 18 ? 4.6 : 3.0) : (lowB ? 0.65 : 1.0)) + (st === 7 ? 0.4 : 0);
    const ground = Math.abs(y0 - mh) < 0.01;
    const isBaseRing = ring === B.ring;

    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 1.6) { per += l; continue; }
      const tx = dx / l, tz = dz / l, nx = tz, nz = -tx, ang = Math.atan2(nx, nz);
      const P = (u, o) => [a[0] + tx * u + nx * o, a[1] + tz * u + nz * o];
      const at = (unit, u, o, y, sx, sy, sz, col) => { const [x, z] = P(u, o); add(unit, x, y, z, ang, sx, sy, sz, col); };
      const edgeObj = { a, b, tx, tz, nx, nz, l };

      const isCanonFront = isBaseRing && k === frontEdgeIdx;
      const isCornerSec = isBaseRing && k === secEdgeIdx;
      const edgeClr = isCanonFront ? rClrFront : (isCornerSec && frame?.sec ? frame.sec.clearM : 1.8);
      const front = typ === 'rumah'
        ? (ground && isCanonFront)
        : (ground && (isCanonFront || (isCornerSec && (typ === 'ruko' || typ === 'komersial'))));

      if (ground && (!longest || (isCanonFront && !longest.isCanon) || (isCanonFront === longest.isCanon && l > longest.l))) {
        longest = { a, b, tx, tz, nx, nz, t: [tx, tz], n: [nx, nz], l, ang, P, at, front, isCanon: isCanonFront };
      }

      const cells = [];
      if (wy > 0) {
        for (let col = Math.ceil(per / cw - 0.5); (col + 0.5) * cw < per + l; col++) {
          const u = (col + 0.5) * cw - per;
          if (u > 0.75 && u < l - 0.75) cells.push([u, col]);
        }
      }
      const rows = [];
      if (wy > 0) {
        for (let j = Math.max(0, Math.floor(y0 / fl)); (j + 0.5) * fl < y1; j++) {
          const yc = (j + 0.5) * fl;
          if (yc - wh / 2 >= Math.max(y0, mh + start) && yc + wh / 2 <= y1 - (lowB ? 0.35 : 0.9)) rows.push([yc, j]);
        }
      }
      /* Low-rise 3D window frames (H <= 14m); towers > 14m receive dedicated structural `buildRecessedTowerBay` below! */
      const frames = (skip) => {
        if (H > 14) return;
        for (const [u, ci] of cells) for (const [yc, j] of rows) {
          if (!skip || !skip(ci, j)) at('frame', u, -0.02, yc - wh / 2 - 0.12, ww + 0.24, wh + 0.24, 0.14, frameC);
        }
      };
      const bounds = step => {
        const o = [];
        for (let i = 0; i < cells.length; i += step) o.push(cells[i][0] - cw / 2);
        if (cells.length) o.push(cells[cells.length - 1][0] + cw / 2);
        return o.filter(u => u > 0.3 && u < l - 0.3);
      };
      const floorsY = () => {
        const o = [];
        for (let j = Math.ceil((y0 + 0.1) / fl); j * fl < y1 - 0.6; j++) if (j * fl > mh + 3) o.push(j * fl);
        return o;
      };

      /* Mid/High-Rise 3D Clay Articulation (H > 14m): emit real recessed structural piers, spandrels & mullions
         on primary 1-2 street-facing facades of kantor, hotel, apartemen & komersial towers so Clay Render (`g`)
         exposes authentic architectural depth (disciplined vertex budget: max 2 facades/building, minZ: 0.42)! */
      let hasTowerBay = false;
      const isTowerBayTyp = typ === 'kantor' || typ === 'hotel' || typ === 'apartemen' || typ === 'komersial';
      if (H > 14 && isTowerBayTyp && towerBayCount < 2 && l >= 8.0 && (y1 - y0) >= 6.0) {
        const facesPrimary = isCanonFront || isCornerSec
          || (!isBaseRing && frame && (nx * frame.n[0] + nz * frame.n[1] > 0.35))
          || (!frame && l >= 12.0);
        const yBay0 = ground ? Math.max(y0 + 4.4, mh + 4.4) : y0 + 0.35;
        const yBay1 = y1 - 0.95;
        if (facesPrimary && yBay1 - yBay0 >= 3.8) {
          const efTower = edgeToFrame(edgeObj, 0);
          const uA = efTower.uOf(0.55), uB = efTower.uOf(l - 0.55);
          const baySpec = typ === 'kantor'
            ? {
                bayW: glass ? 3.8 : 4.2, pierW: glass ? 0.30 : 0.46, pierDepth: glass ? 0.46 : 0.60,
                spandrelH: glass ? 0.56 : 0.80,
                pierCol: glass ? [0.68, 0.72, 0.77] : conc,
                spandrelCol: glass ? DARK : conc,
                mullionCol: DARK,
              }
            : typ === 'hotel'
              ? {
                  bayW: 3.8, pierW: 0.38, pierDepth: 0.54, spandrelH: 0.70,
                  pierCol: hs(14) < 0.5 ? [0.76, 0.70, 0.60] : conc,
                  spandrelCol: conc,
                  mullionCol: DARK,
                }
              : typ === 'apartemen'
                ? {
                    bayW: 4.2, pierW: 0.40, pierDepth: 0.54, spandrelH: 0.62,
                    pierCol: WHITE,
                    spandrelCol: conc,
                    mullionCol: DARK,
                  }
                : {
                    bayW: 4.4, pierW: 0.44, pierDepth: 0.56, spandrelH: 0.84,
                    pierCol: conc,
                    spandrelCol: hs(17) < 0.5 ? [0.74, 0.68, 0.56] : [0.30, 0.34, 0.40],
                    mullionCol: DARK,
                  };
          buildRecessedTowerBay(sink, efTower, {
            u0: Math.min(uA, uB),
            u1: Math.max(uA, uB),
            y0: yBay0,
            y1: yBay1,
            floorH: Math.max(3.4, fl),
            ...baySpec,
            minZ: 0.42,
          });
          hasTowerBay = true;
          towerBayCount++;
        }
      }

      switch (typ) {
        case 'ruko': {
          const regProf = r.region === 'kyai_tapa'
            ? KT_SUBZONE_PROFILES[r.subzone]
            : r.region === 'sudirman_gatsu'
              ? SG_SUBZONE_PROFILES[r.subzone]
              : null;
          const regionMeta = {
            region: r.region || null,
            subzone: r.subzone || null,
            ktKit: r.ktKit || null,
            sgKit: r.sgKit || null,
            brandHint: r.brandHint || '',
            ktSide: r.ktSide || null,
            district: r.district || 'general_urban',
          };
          if (ground && front && l > 3.2 && y1 - y0 > 3.6) {
            if (isCanonFront && !emittedRukoParcel && frame) {
              const rukoParcelOpts = regProf ? { ...regProf.parcel, district: r.district } : { district: r.district };
              emitRukoStripParcel(frame, hs, bld, rukoParcelOpts);
              emittedRukoParcel = true;
            }
            const nU = Math.max(1, Math.round(l / (4.3 + hs(90) * 1.2))), uw = l / nU;
            const GF = r.grp ? r.grp.gf : Math.min(4.2, Math.max(3.4, fl + 0.4));
            const roof = Math.abs(y1 - H) < 0.01;
            const nF = Math.max(0, Math.floor((y1 - (mh + GF) - 0.3) / fl)), deep = A / l;
            for (let i = 0; i <= nU; i++) at('box', i * uw, -0.04, mh, 0.36, y1 - mh + (roof ? 0.5 : 0), 0.34, conc);
            for (let i = 0; i < nU; i++) {
              const um = (i + 0.5) * uw, q = kk => hs(100 + i * 17 + kk), w = uw - 0.38;
              const paint = PAINT[r.grp ? r.grp.pal[Math.floor(q(0) * 3)] : Math.floor(q(0) * PAINT.length)].map(v => v * (0.94 + 0.08 * q(60)));
              const bayMeta = regionMeta ? { ...regionMeta, brandHint: i === 0 && isCanonFront ? regionMeta.brandHint : '' } : null;
              const brand = pickRukoBrand(i === 0 && isCanonFront ? r.n : '', q(88), r.zone, bayMeta);
              const maxCan = Math.max(0.85, Math.min(r.region === 'kyai_tapa' ? 2.85 : 1.85, edgeClr - 0.50));
              emitRukoUnit({
                at, add, P, ang, um, w, uw, mh, GF, fl, y1, nF, roof, deep,
                rClrR: edgeClr, maxCan, brand, q, paint, conc, frameC, DARK, WHITE, WOOD,
                SIGN, ROLLC, GOODS, AWNC, GRC, TANK, inSafeRoof, BRAND_SIGNS, regionMeta: bayMeta, frame, bld,
              });
            }
            if (isCanonFront && ledger) {
              ledger.reserveForce(0, l, 0, Math.min(1.85, Math.max(0.85, edgeClr - 0.50)), 'canopy');
            }
            break;
          }
          // Short/compact ruko fallback: anchored bracketed canopy with integral sign fascia (ZERO floating sign at o=1.48!)
          if (ground && front && l > 2.5 && (!isCanonFront || !ledger || !ledger.hasKind('canopy'))) {
            const canD = Math.min(1.65, Math.max(0.80, edgeClr - 0.50));
            const efR = edgeToFrame(edgeObj, mh);
            buildAnchoredCanopy(sink, efR, {
              uCenter: efR.uOf(l * 0.5),
              width: Math.max(1.8, l - 0.08),
              ySoffit: 3.18,
              fasciaH: 0.72,
              depth: canD,
              support: 'corner_brackets',
              fasciaCol: signC,
              soffitCol: conc,
              steelCol: DARK,
              minZ: 0.55,
            });
            if (isCanonFront && ledger) ledger.reserveForce(0, l, 0, canD, 'canopy');
          }
          for (const [u, ci] of cells) for (const [yc, j] of rows) {
            const q = hs(ci * 7 + j);
            if (q < 0.28) at('awn', u, -0.02, yc + wh / 2 + 0.2, cw * 0.9, 1, 0.8, signC);
            else if (q > 0.82) at('ac', u + cw * 0.3, -0.02, yc - wh / 2 - 0.1, 1, 1, 1, WHITE);
          }
          for (const y of floorsY()) at('corn', l / 2, -0.02, y - 0.15, l + 0.12, 0.7, 0.7, WHITE);
          at('box', l / 2, -0.04, y1 - 0.45, l + 0.2, 0.25, 0.36, WHITE);
          break;
        }
        case 'rumah': {
          const resTier = r.resTier || ((r.zone === 'villa' || A >= 195) ? 'elite_villa' : 'middle_class');
          const isVilla = resTier === 'elite_villa';
          const arch = r.indoArch || (isVilla ? (hs(14) < 0.5 ? 'kontemp' : 'neoklasik') : (H >= 5.2 ? 'tropis_mod' : 'tropis'));
          const STONE_D = [0.32, 0.33, 0.35], CONC_D = [0.42, 0.43, 0.44], TEAK = [0.44, 0.28, 0.16], CEDAR = [0.64, 0.46, 0.28], PINE = [0.72, 0.57, 0.38];
          const COL_GRN = [0.20, 0.35, 0.25], MIN_GRY = [0.29, 0.31, 0.35], SLATE_L = [0.68, 0.70, 0.72], TRAV = [0.85, 0.80, 0.71], SAND = [0.78, 0.71, 0.60];
          const ROST_T = [0.68, 0.36, 0.24], BRONZE = [0.30, 0.24, 0.19], NAVY_D = [0.16, 0.24, 0.36], LEAF = [0.22, 0.44, 0.21], OAT = [0.82, 0.78, 0.70];
          const isDarkFrame = /tropis_mod|japandi|warm_min|industrial|scandi|kontemp|biofilik|trop_ind/.test(arch);
          const fCol = isDarkFrame ? (arch === 'warm_min' ? BRONZE : DARK) : arch === 'american' ? DARK : arch === 'neoklasik' ? (hs(15) < 0.55 ? WHITE : COL_GRN) : TEAK;
          const dCol = arch === 'japandi' || arch === 'biofilik' ? CEDAR : arch === 'scandi' ? PINE : arch === 'american' ? NAVY_D : arch === 'industrial' ? DARK : arch === 'neoklasik' ? (hs(16) < 0.5 ? TEAK : COL_GRN) : TEAK;
          const plintCol = (arch === 'kontemp' || arch === 'warm_min' || isVilla) ? TRAV : (arch === 'industrial' || arch === 'trop_ind') ? CONC_D : arch === 'japandi' ? OAT : arch === 'scandi' ? SLATE_L : STONE_D;
          const plintH = (isVilla || arch === 'kontemp' || arch === 'neoklasik' || arch === 'american') ? 0.68 : 0.48;
          if (front || !frame?.touchRow) {
            at('box', l / 2, -0.04, mh, l + 0.14, plintH, 0.18, plintCol);
            if (Math.abs(y1 - H) < 0.01) {
              const cornCol = (arch === 'industrial' || arch === 'trop_ind' || arch === 'scandi') ? DARK
                : (arch === 'tropis_mod' || arch === 'japandi') ? MIN_GRY
                : (arch === 'kontemp' || arch === 'biofilik') ? TEAK
                : arch === 'warm_min' ? SAND : WHITE;
              at('corn', l / 2, -0.02, y1 - 0.16, l + 0.2, isVilla ? 0.92 : 0.78, isVilla ? 0.92 : 0.78, cornCol);
            }
          }
          if (ground && front && l >= 4.0) {
            const rClr = edgeClr;
            const maxD = Math.max(0.95, Math.min(isVilla ? 4.1 : 3.4, rClr - 0.75));
            const hasCar = l >= (isVilla ? 8.2 : 7.0) && maxD >= 1.65;
            const houseW = hasCar ? l * (isVilla ? 0.60 : 0.62) : l, carW = hasCar ? l - houseW : 0;
            const hm = houseW * 0.5;
            let pdUsed = 1.6;
            if (arch === 'kontemp') {
              const pw = Math.min(houseW * 0.88, 10.5), pd = Math.min(maxD, 2.75), py = mh + Math.min(3.8, H - 0.5);
              pdUsed = pd;
              at('box', hm, -0.04, mh, pw + 0.5, 0.42, pd + 0.39, TRAV);
              at('box', hm, -0.04, py, pw + 0.8, 0.34, pd + 0.69, MIN_GRY);
              at('box', hm, -0.02, py - 0.11, pw + 0.4, 0.09, pd + 0.41, TEAK);
              // Grounded flanking piers + outer structural support columns under deep cantilevered porch slab!
              for (const sd of [-1, 1]) {
                at('box', hm + sd * (pw * 0.46), -0.04, mh, 1.12, Math.min(H - 0.4, py - mh + 3.2), 0.74, TRAV);
                at('box', hm + sd * (pw * 0.46), pd + 0.14, mh + 0.40, 0.30, Math.max(0.5, py - mh - 0.40), 0.30, MIN_GRY);
              }
              at('box', hm, -0.02, mh + 0.42, 1.75, 2.65, 0.18, TEAK);
              at('win', hm, -0.01, mh + 0.42, Math.min(pw * 0.66, 5.4), Math.min(H - 1.2, 5.2), 1, DARK);
              if (rClr > pd + 1.2) for (const sd of [-1, 1]) at('pot', hm + sd * (pw * 0.48), pd + 0.35, mh, 1.35, 1.45, 1.35, [1, 1, 1]);
            } else if (arch === 'neoklasik') {
              const pw = Math.min(houseW * 0.82, 9.4), pd = Math.min(maxD, Math.min(2.8, Math.max(1.85, l * 0.2)));
              pdUsed = pd;
              const py = mh + Math.min(3.45, H - 0.5);
              at('box', hm, -0.04, mh, pw + 0.4, 0.38, pd + 0.34, [0.84, 0.82, 0.78]);
              at('box', hm, -0.04, py, pw + 0.65, 0.28, pd + 0.49, WHITE);
              at('corn', hm, pd + 0.35, py + 0.20, pw + 0.7, 0.72, 0.72, WHITE);
              const nCol = pw > 6 ? 4 : 2;
              for (let ci = 0; ci < nCol; ci++) {
                const cx0 = hm - pw / 2 + 0.35 + (pw - 0.7) * (ci / (nCol - 1));
                at('col', cx0, pd - 0.15, mh + 0.36, 0.34, py - mh - 0.34, 0.34, WHITE);
              }
              for (const sd of [-1, 1]) at('box', hm + sd * (pw * 0.33), pd - 0.18, mh + 0.36, pw * 0.28, 0.74, 0.16, WHITE);
              at('box', hm, -0.02, mh + 0.38, 1.55, 2.30, 0.13, dCol);
              if (houseW >= 5.2) for (const sd of [-1, 1]) {
                const wx = hm + sd * Math.min(2.4, houseW * 0.29);
                at('win', wx, -0.01, mh + 0.95, 1.18, 1.65, 1, fCol);
                at('box', wx, -0.04, mh + 2.66, 1.44, 0.12, 0.52, WHITE);
              }
              if (rClr > pd + 1.1) for (const sd of [-1, 1]) at('pot', hm + sd * (pw * 0.48), pd + 0.3, mh, 1.15, 1.25, 1.15, [1, 1, 1]);
            } else if (arch === 'american') {
              const pw = Math.min(houseW * 0.86, 8.6), pd = Math.min(maxD, 2.35), py = mh + Math.min(3.25, H - 0.5);
              pdUsed = pd;
              at('box', hm, -0.04, mh, pw + 0.3, 0.36, pd + 0.24, WHITE);
              at('box', hm, -0.04, py, pw + 0.5, 0.24, pd + 0.42, WHITE);
              at('box', hm, pd + 0.18, py + 0.24, pw * 0.44, 0.42, 0.20, WHITE);
              const nCol = pw > 5.8 ? 4 : 2;
              for (let ci = 0; ci < nCol; ci++) {
                const cx0 = hm - pw / 2 + 0.32 + (pw - 0.64) * (ci / (nCol - 1));
                at('box', cx0, pd - 0.22, mh + 0.36, 0.26, py - mh - 0.34, 0.26, WHITE);
              }
              at('box', hm, -0.02, mh + 0.36, 1.32, 2.28, 0.13, NAVY_D);
              if (houseW >= 5.0) for (const sd of [-1, 1]) {
                const wx = hm + sd * Math.min(2.2, houseW * 0.29);
                at('win', wx, -0.01, mh + 0.92, 1.08, 1.55, 1, DARK);
                for (const sh of [-1, 1]) at('box', wx + sh * 0.68, -0.02, mh + 0.92, 0.26, 1.55, 0.10, MIN_GRY);
              }
            } else if (arch === 'japandi') {
              const py = mh + Math.min(3.15, H - 0.5), pd = Math.min(maxD, 1.95);
              pdUsed = pd;
              at('box', hm, -0.04, mh, houseW * 0.88, 0.24, pd * 0.85 + 0.04, OAT);
              at('box', hm, -0.04, py, houseW * 0.94, 0.20, pd + 0.04, MIN_GRY);
              at('box', hm, -0.02, py - 0.08, houseW * 0.88, 0.07, pd * 0.88 + 0.06, CEDAR);
              at('box', hm - houseW * 0.16, -0.02, mh + 0.24, 1.24, 2.26, 0.12, CEDAR);
              at('win', hm + houseW * 0.16, -0.01, mh + 0.36, Math.min(2.15, houseW * 0.36), 2.22, 1, DARK);
              // Grounded cedar screen on left + matching right structural corner column supporting canopy!
              const nSl = Math.min(6, Math.max(3, Math.floor(houseW * 0.55)));
              for (let ks = 0; ks < nSl; ks++) at('box', hm - houseW * 0.42 + ks * 0.20, pd * 0.72, mh + 0.24, 0.08, py - mh - 0.22, 0.16, CEDAR);
              at('box', hm + houseW * 0.43, pd * 0.76, mh + 0.22, 0.16, py - mh - 0.20, 0.16, MIN_GRY);
              if (rClr > 1.6) {
                at('box', hm + houseW * 0.28, pd * 0.72, mh, Math.min(1.8, houseW * 0.32), 0.36, 0.46, OAT);
                at('box', hm + houseW * 0.28, pd * 0.76, mh + 0.34, Math.min(1.66, houseW * 0.29), 0.22, 0.36, LEAF);
              }
            } else if (arch === 'warm_min') {
              const py = mh + Math.min(3.25, H - 0.5), pd = Math.min(maxD, 2.05);
              pdUsed = pd;
              at('box', hm, -0.04, mh, houseW * 0.86, 0.28, pd * 0.9 + 0.04, TRAV);
              at('box', hm + houseW * 0.04, -0.04, py, houseW * 0.96, 0.32, pd + 0.19, SAND);
              at('box', hm - houseW * 0.36, -0.04, mh + 0.28, 0.88, py - mh - 0.26, 0.59, TRAV);
              // Grounded right-flank structural bronze/travertine column supporting overhanging canopy!
              at('box', hm + houseW * 0.46, pd - 0.16, mh + 0.26, 0.24, py - mh - 0.24, 0.24, BRONZE);
              at('box', hm - houseW * 0.04, -0.02, mh + 0.28, 1.32, 2.38, 0.13, BRONZE);
              at('win', hm + houseW * 0.24, -0.01, mh + 0.42, Math.min(1.9, houseW * 0.32), 2.24, 1, BRONZE);
            } else if (arch === 'industrial') {
              const py = mh + Math.min(3.3, H - 0.5), pd = Math.min(maxD, 1.95);
              pdUsed = pd;
              at('box', hm, -0.04, py, houseW * 0.96, 0.22, pd + 0.04, DARK);
              for (const sd of [-1, 1]) {
                at('box', hm + sd * (houseW * 0.44), pd - 0.24, mh + PLINTH_EMBED_Y, 0.30, 0.26 - PLINTH_EMBED_Y, 0.30, CONC_D);
                at('box', hm + sd * (houseW * 0.44), pd - 0.24, mh + 0.24, 0.22, py - mh - 0.22, 0.22, DARK);
              }
              at('box', hm - houseW * 0.18, -0.02, mh + 0.12, 1.18, 2.32, 0.13, DARK);
              const gw = Math.min(2.35, houseW * 0.42);
              at('win', hm + houseW * 0.18, -0.01, mh + 0.45, gw, 2.25, 1, DARK);
              at('grille', hm + houseW * 0.18, 0.10, mh + 0.45, gw, 2.25, 1, DARK);
            } else if (arch === 'scandi') {
              const py = mh + Math.min(3.1, H - 0.5), pd = Math.min(maxD, 1.65);
              pdUsed = pd;
              at('box', hm, -0.04, mh, houseW * 0.84, 0.22, pd * 0.85 + 0.04, SLATE_L);
              // Tension-rod anchored Scandinavian steel entry visor (ZERO unsupported cantilever!)
              const efS = edgeToFrame(edgeObj, mh);
              buildAnchoredCanopy(sink, efS, {
                uCenter: efS.uOf(hm - houseW * 0.14),
                width: Math.max(1.6, houseW * 0.54),
                ySoffit: py - mh,
                fasciaH: 0.20,
                depth: pd,
                support: 'tension_rods',
                fasciaCol: DARK,
                soffitCol: PINE,
                steelCol: DARK,
                minZ: 0.65,
              });
              at('box', hm - houseW * 0.20, -0.02, mh + 0.22, 1.14, 2.26, 0.12, PINE);
              at('win', hm + houseW * 0.18, -0.01, mh + 0.34, Math.min(2.25, houseW * 0.42), Math.min(2.55, py - mh - 0.45), 1, DARK);
            } else if (arch === 'biofilik') {
              const py = mh + Math.min(3.25, H - 0.5), pd = Math.min(maxD, 2.15);
              pdUsed = pd;
              at('box', hm, -0.04, py, houseW * 0.94, 0.24, pd + 0.04, CONC_D);
              at('box', hm, -0.02, py - 0.06, houseW * 0.88, 0.08, pd * 0.9 + 0.04, CEDAR);
              for (const sd of [-1, 1]) at('box', hm + sd * (houseW * 0.42), pd - 0.22, mh, 0.22, py - mh + 0.02, 0.22, CEDAR);
              at('box', hm - houseW * 0.12, -0.02, mh + 0.16, 1.24, 2.28, 0.12, CEDAR);
              at('win', hm + houseW * 0.20, -0.01, mh + 0.42, Math.min(1.95, houseW * 0.36), 2.18, 1, DARK);
              at('box', hm + houseW * 0.18, pd - 0.38, mh, houseW * 0.52, 0.46, 0.52, TRAV);
              at('box', hm + houseW * 0.18, pd - 0.32, mh + 0.44, houseW * 0.48, 0.34, 0.42, LEAF);
            } else if (arch === 'tropis_mod' || arch === 'trop_ind') {
              const py = mh + Math.min(3.3, H - 0.5), pd = Math.min(maxD, 2.05);
              pdUsed = pd;
              at('box', hm, -0.04, py, houseW * 0.94, 0.28, pd + 0.04, arch === 'trop_ind' ? DARK : MIN_GRY);
              at('box', hm, -0.02, py - 0.06, houseW * 0.86, 0.08, pd * 0.86 + 0.04, TEAK);
              at('box', hm - houseW * 0.38, -0.04, mh, 0.95, Math.min(H - 0.4, py - mh + 2.6), 0.55, STONE_D);
              // Grounded right-flank dark steel support column balancing the left stone pier!
              at('box', hm + houseW * 0.43, pd - 0.18, mh, 0.22, py - mh + 0.02, 0.22, DARK);
              at('box', hm - houseW * 0.06, -0.02, mh + 0.1, 1.22, 2.30, 0.13, TEAK);
              at('win', hm + houseW * 0.22, -0.01, mh + 0.55, Math.min(1.95, houseW * 0.34), 2.15, 1, DARK);
            } else {
              const pw = Math.min(houseW * 0.82, 6.4), pd = Math.min(maxD, 2.05), py = mh + Math.min(3.05, H - 0.5);
              pdUsed = pd;
              at('box', hm, -0.04, mh, pw + 0.3, 0.24, pd + 0.24, [0.8, 0.78, 0.74]);
              at('box', hm, -0.04, py, pw + 0.45, 0.22, pd + 0.39, WHITE);
              for (const sd of [-1, 1]) {
                // Aligned column shaft centered directly over stone pedestal base!
                at('box', hm + sd * (pw / 2 - 0.22), pd - 0.34, mh + 0.24, 0.36, 1.15, 0.36, STONE_D);
                at('col', hm + sd * (pw / 2 - 0.22), pd - 0.16, mh + 1.35, 0.24, Math.max(0.5, py - mh - 1.33), 0.24, WHITE);
              }
              at('box', hm - pw * 0.16, -0.02, mh + 0.24, 1.12, 2.15, 0.12, dCol);
              at('win', hm + pw * 0.2, -0.01, mh + 0.9, Math.min(1.45, pw * 0.34), 1.35, 1, fCol);
              at('grille', hm + pw * 0.2, 0.10, mh + 0.9, Math.min(1.48, pw * 0.35), 1.35, 1, DARK);
            }
            let cdUsed = 0;
            if (hasCar) {
              const cm = houseW + carW * 0.5;
              const cd = Math.min(maxD, Math.min(isVilla ? 3.85 : 3.25, Math.max(2.15, carW * 0.72)));
              const cy = mh + Math.min(isVilla ? 3.45 : 3.00, H - 0.4);
              cdUsed = cd;
              if (isVilla) {
                const beamC = (arch === 'neoklasik' || arch === 'american') ? WHITE : MIN_GRY;
                at('box', cm, -0.04, cy, carW - 0.08, 0.32, cd + 0.04, beamC);
                at('box', cm, -0.02, cy - 0.08, carW - 0.24, 0.08, Math.max(1.2, cd - 0.12), TEAK);
                for (const sd of [-1, 1]) {
                  at('box', cm + sd * (carW * 0.44), cd - 0.28, mh + PLINTH_EMBED_Y, 0.46, 0.44 - PLINTH_EMBED_Y, 0.46, STONE_D);
                  at('box', cm + sd * (carW * 0.44), cd - 0.26, mh + 0.42, 0.34, cy - mh - 0.40, 0.34, (arch === 'neoklasik' || arch === 'american') ? WHITE : TRAV);
                }
              } else {
                const carRoofC = (arch === 'industrial' || arch === 'trop_ind' || arch === 'scandi') ? [0.36, 0.39, 0.44]
                  : (arch === 'japandi' || arch === 'biofilik') ? [0.68, 0.54, 0.38]
                  : arch === 'warm_min' ? [0.76, 0.70, 0.60] : [0.34, 0.40, 0.46];
                at('carportCanopy', cm, 0, mh, carW - 0.16, cy - mh, cd, carRoofC);
              }
            }
            // Perimeter front boundary wall + piers
            if (rClr < 24 && rClr > Math.max(pdUsed, cdUsed) + 2.0 && l >= 5.8) {
              const fgO = Math.min(rClr - 1.0, Math.max(pdUsed, cdUsed) + 1.85);
              const wWall = hasCar ? houseW - 0.35 : l * 0.62, wMid = wWall * 0.5;
              const wallCol = (arch === 'kontemp' || arch === 'warm_min' || isVilla) ? TRAV : (arch === 'industrial' || arch === 'trop_ind') ? CONC_D : arch === 'japandi' ? OAT : WHITE;
              const gateGrilleC = (arch === 'japandi' || arch === 'biofilik') ? CEDAR : (arch === 'american' || arch === 'neoklasik') ? WHITE : DARK;
              if (isVilla) {
                const wallH = 1.92;
                at('box', wMid, fgO, mh + PLINTH_EMBED_Y, wWall, 0.38 - PLINTH_EMBED_Y, 0.28, STONE_D);
                at('box', wMid, fgO, mh + 0.38, wWall, wallH - 0.38, 0.22, wallCol);
                at('box', wMid, fgO, mh + wallH, wWall + 0.10, 0.11, 0.30, STONE_D);
                at('grille', wMid, fgO + 0.10, mh + wallH + 0.10, wWall - 0.24, 0.30, 1, DARK);
                for (const gx of [0.34, wWall + 0.16, l - 0.34]) {
                  at('villaGatePost', gx, fgO, mh, 1.0, 1.0, 1.0, (arch === 'neoklasik' || arch === 'american') ? WHITE : TRAV);
                }
              } else {
                const wallH = arch === 'kontemp' ? 1.18 : 0.92;
                at('box', wMid, fgO, mh + PLINTH_EMBED_Y, wWall, wallH - PLINTH_EMBED_Y, 0.18, wallCol);
                at('box', wMid, fgO, mh + wallH, wWall + 0.08, 0.09, 0.24, STONE_D);
                at('grille', wMid, fgO + 0.09, mh + wallH + 0.08, wWall - 0.2, 0.56, 1, gateGrilleC);
                for (const gx of [0.22, wWall + 0.12, l - 0.22]) {
                  const pierC = (arch === 'neoklasik' || arch === 'american') ? WHITE : (arch === 'kontemp' || arch === 'warm_min') ? TRAV : STONE_D;
                  at('box', gx, fgO - 0.05, mh + PLINTH_EMBED_Y, 0.42, wallH + 0.72 - PLINTH_EMBED_Y, 0.42, pierC);
                  at('box', gx, fgO - 0.09, mh + wallH + 0.72, 0.5, 0.1, 0.5, STONE_D);
                }
              }
            }
            if (isCanonFront && !emittedHouseParcel && frame) {
              emitHouseParcel(frame, { isKampung: false, resTier, arch, hasCar, houseW, carW, pdUsed, cdUsed, hs, DARK, WHITE }, bld);
              emittedHouseParcel = true;
            }
            // 2nd Floor iconic residential articulation (embedded `-0.04 m` + cheek frame returns!)
            if (H >= 5.4) {
              const y2 = mh + fl, h2 = Math.min(fl - 0.42, H - y2 - 0.32);
              if (h2 > 1.25) {
                const bw = l * 0.84, bm = l * 0.5;
                if (arch === 'kontemp') {
                  at('box', bm, -0.04, y2 + h2 - 0.04, bw + 0.4, 0.32, 1.39, MIN_GRY);
                  for (const sd of [-1, 1]) at('box', bm + sd * (bw * 0.5 + 0.08), -0.04, y2, 0.24, h2 + 0.24, 1.35, MIN_GRY);
                  at('balc', bm - bw * 0.12, -0.04, y2, bw * 0.64, 1.0, 1.18, DARK);
                  at('win', bm - bw * 0.12, -0.01, y2 + 0.25, bw * 0.58, h2 - 0.42, 1, DARK);
                  for (let ks = 0; ks < 5; ks++) at('box', bm + bw * 0.22 + ks * 0.28, -0.04, y2 + 0.18, 0.11, h2 - 0.24, 0.36, TEAK);
                } else if (arch === 'trop_ind') {
                  at('balc', bm - bw * 0.15, -0.04, y2, bw * 0.56, 1.0, 0.95, DARK);
                  at('win', bm - bw * 0.15, -0.01, y2 + 0.30, bw * 0.48, h2 - 0.48, 1, DARK);
                  const rx = bm + bw * 0.28, rw = Math.max(1.25, bw * 0.30);
                  at('box', rx, -0.04, y2 + 0.15, rw, h2 - 0.24, 0.34, hs(18) < 0.58 ? ROST_T : TRAV);
                  at('grille', rx, 0.30, y2 + 0.15, rw * 0.96, h2 - 0.26, 1, STONE_D);
                } else if (arch === 'biofilik') {
                  at('balc', bm, -0.04, y2, bw * 0.80, 0.95, 1.02, DARK);
                  at('box', bm, 0.78, y2 + 0.14, bw * 0.76, 0.44, 0.36, TRAV);
                  at('box', bm, 0.82, y2 + 0.56, bw * 0.72, 0.34, 0.30, LEAF);
                  at('win', bm - bw * 0.08, -0.01, y2 + 0.28, bw * 0.52, h2 - 0.48, 1, DARK);
                } else if (arch === 'tropis_mod' || arch === 'japandi' || arch === 'warm_min') {
                  const trC = arch === 'warm_min' ? SAND : arch === 'japandi' ? OAT : MIN_GRY;
                  at('box', bm, -0.04, y2 + h2 - 0.08, bw, 0.26, 1.08, trC);
                  for (const sd of [-1, 1]) at('box', bm + sd * (bw * 0.5 - 0.10), -0.04, y2, 0.20, h2 + 0.16, 1.04, trC);
                  at('balc', bm - bw * 0.08, -0.04, y2, bw * 0.62, 0.96, 0.92, arch === 'warm_min' ? BRONZE : DARK);
                  at('win', bm - bw * 0.08, -0.01, y2 + 0.30, bw * 0.54, h2 - 0.50, 1, DARK);
                  for (let ks = 0; ks < 4; ks++) at('box', bm + bw * 0.24 + ks * 0.22, -0.04, y2 + 0.20, 0.09, h2 - 0.28, 0.28, arch === 'japandi' ? CEDAR : TEAK);
                } else {
                  at('balc', hm, -0.04, y2, Math.min(4.8, houseW * 0.68), 1, 0.9, arch === 'industrial' ? DARK : WHITE);
                  at('win', hm, -0.01, y2 + 0.35, Math.min(2.2, houseW * 0.38), h2 - 0.65, 1, fCol);
                }
                at('ac', l - 0.9, -0.02, y2 + 0.35, 1, 1, 1, WHITE);
              }
            }
          } else {
            const sideCol = /tropis_mod|industrial|trop_ind|scandi/.test(arch) ? MIN_GRY : arch === 'warm_min' ? SAND : WHITE;
            for (const [u, ci] of cells) for (const [yc, j] of rows) {
              if ((ci + j) % 2 === 0) at('box', u, -0.04, yc + wh / 2 + 0.14, ww + 0.35, 0.1, 0.40, sideCol);
            }
            if (rows.length && hs(19) < 0.45) at('ac', l * 0.25, -0.02, rows[0][0] - wh / 2 - 0.12, 1, 1, 1, WHITE);
          }
          break;
        }
        case 'kampung': {
          const DAMP = [0.38, 0.39, 0.40], RUST_Z = [0.54, 0.48, 0.44], TARP_B = [0.10, 0.36, 0.74], TARP_O = [0.88, 0.44, 0.12];
          if (!ground || (!isCanonFront && !isCornerSec)) break;
          at('box', l / 2, -0.04, mh, l + 0.08, 0.46, 0.14, DAMP);
          if (Math.abs(y1 - H) < 0.01) at('corn', l / 2, -0.02, y1 - 0.14, l + 0.14, 0.48, 0.48, r.slum ? RUST_Z : WHITE);
          if (isCanonFront && l > 2.4) {
            if (!emittedHouseParcel && frame) {
              emitHouseParcel(frame, { isKampung: true, resTier: 'kampung_gang', hs, DARK, WHITE }, bld);
              emittedHouseParcel = true;
            }
            const rClrK = edgeClr;
            const nD = Math.max(1, Math.round(l / 4.4)), dw = l / nD;
            const isKtKos = r.region === 'kyai_tapa' && (r.ktResidential === 'tawakal_kos' || r.subzone === 'KT-2' || r.subzone === 'KT-3');
            const warungChance = (isKtKos && frame?.isCorner) ? 0.38 : (r.slum ? 0.34 : 0.24);
            const isWarung = hs(204) < warungChance && rClrK > 1.35;
            const kAwnC = isWarung ? (hs(205) < 0.5 ? TARP_B : hs(205) < 0.82 ? TARP_O : AWNC[2])
              : (hs(205) < 0.52 ? ZINC : hs(205) < 0.72 ? RUST_Z : hs(205) < 0.88 ? TARP_B : AWNC[Math.floor(hs(206) * AWNC.length)]);
            const kPostC = hs(207) < 0.55 ? DARK : ZINC;
            const hasTeras = isWarung || hs(208) < 0.84, td = Math.min(Math.max(0.85, rClrK - 0.35), isWarung ? 1.85 : (1.25 + hs(209) * 0.55));
            if (hasTeras && td >= 0.85) {
              if (!isWarung && hs(210) < 0.52) {
                at('spandekCanopy', l / 2, 0.0, mh + 2.48, l * 0.96, 1.0, td, kAwnC);
              } else {
                at('awn', l / 2, -0.02, mh + 2.48, l * 0.96, 1, td, kAwnC);
              }
              // Grounded steel pipe posts embedded `-0.15 m` into ground and meeting canopy underside at `mh + 2.42`!
              for (let i = 0; i <= nD; i++) {
                at('col', Math.max(0.16, Math.min(l - 0.16, i * dw)), td * 0.88, mh + PLINTH_EMBED_Y, 0.09, 2.42 - PLINTH_EMBED_Y, 0.09, kPostC);
              }
            }
            if (isWarung) {
              const wm = l * 0.5, ww0 = Math.min(l * 0.86, 4.2);
              // Fascia banner mounted cleanly across the front steel pipe posts
              at('box', wm, td * 0.88, mh + 1.98, ww0, 0.44, 0.06, SIGN[Math.floor(hs(211) * SIGN.length)]);
              // Wooden warung counter table + top slab (o = 0.42..1.10, top y = mh + 0.99)
              at('box', wm, 0.42, mh, ww0 * 0.76, 0.92, 0.56, WOOD);
              at('box', wm, 0.40, mh + 0.92, ww0 * 0.78, 0.07, 0.64, WHITE);
              // Display shelf + warung goods seated FLUSH on top of the counter at y = mh + 0.99 (ZERO floating goods!)
              at('box', wm, 0.44, mh + 0.99, ww0 * 0.70, 0.05, 0.46, [0.56, 0.40, 0.24]);
              for (let g0 = 0; g0 < 3; g0++) {
                at('box', wm + (g0 - 1) * (ww0 * 0.22), 0.52, mh + 1.04, 0.34, 0.38, 0.22, GOODS[(g0 + Math.floor(seed)) % GOODS.length]);
              }
              if (td > 1.25) at('box', wm, td * 0.92, mh, Math.min(2.1, ww0 * 0.65), 0.42, 0.34, [0.46, 0.31, 0.19]);
              if (rClrK > 1.55 && l >= 3.4) {
                const [wx0, wz0] = P(Math.min(l - 0.48, wm + ww0 * 0.44), Math.min(0.75, rClrK - 0.65));
                add(hs(212) < 0.60 ? 'aquaLpgStack' : 'crateRack', wx0, mh, wz0, ang, 0.88, 0.88, 0.88, [0.18, 0.46, 0.78]);
              }
            }
            for (let i = 0; i < nD; i++) {
              const q = kk => hs(200 + i * 13 + kk), u0 = i * dw, dx0 = u0 + dw * 0.28, wx = u0 + dw * 0.7;
              if (!isWarung || i > 0) {
                if (rClrK > 1.05 && q(1) < 0.78) {
                  at('floodStep', dx0, 0.0, mh, Math.min(1.16, dw * 0.42), 0.78, 0.78, [1, 1, 1]);
                }
                at('box', dx0, -0.02, mh + 0.20, 0.86, 1.96, 0.10, DOORC[Math.floor(q(2) * DOORC.length)]);
                at('box', dx0, -0.02, mh + 2.18, 1.02, 0.16, 0.13, WHITE);
                if (dw > 2.4) {
                  at('win', wx, -0.01, mh + 0.98, Math.min(1.2, dw * 0.3), 1.0, 1, WOOD);
                  at('grille', wx, 0.08, mh + 0.98, Math.min(1.24, dw * 0.31), 1.0, 1, DARK);
                }
              }
              if (q(10) < 0.44 && rClrK > 1.1) at('pot', u0 + dw * 0.88, 0.4, mh, 0.95, 0.95, 0.95, [1, 1, 1]);
              if (q(16) < 0.22) at('ac', wx, -0.02, mh + 2.16, 1, 1, 1, WHITE);
            }
            if (H >= 5.0) {
              const y2 = mh + 3.0;
              if (l >= 3.2 && rClrK > 1.25 && hs(213) < 0.54) {
                const loftCol = hs(216) < 0.45 ? [0.68, 0.65, 0.58] : hs(216) < 0.75 ? [0.58, 0.68, 0.62] : [0.66, 0.58, 0.50];
                at('kampungLoteng', l * 0.5, 0.0, y2, Math.min(l * 0.74, 4.0), Math.min(2.25, H - y2 - 0.15), 0.92, loftCol);
                if (hs(214) < 0.52) at('cloth', l * 0.5, 0.88, y2 - 0.08, Math.min(l * 0.62, 2.4), 1, 1, [1, 1, 1]);
              } else {
                at('balc', l * 0.5, -0.04, y2, Math.min(l * 0.82, 4.6), 0.9, 0.68, RUST_Z);
                if (hs(214) < (isKtKos ? 0.64 : 0.48)) at('cloth', l * 0.5, 0.55, y2 + 0.12, Math.min(l * 0.7, 2.8), 1, 1, [1, 1, 1]);
              }
              if (hs(215) < (isKtKos ? 0.58 : 0.32)) at('ac', l * 0.82, -0.02, y2 + 0.3, 1, 1, 1, WHITE);
            }
            break;
          }
          if (isCornerSec && l > 3.2) {
            const nS = Math.min(2, Math.max(1, Math.floor(l / 4.8)));
            for (let i = 0; i < nS; i++) {
              const ux = (i + 0.5) * (l / nS);
              at('win', ux, -0.01, mh + 1.0, Math.min(1.08, l * 0.26), 0.95, 1, WOOD);
            }
          }
          break;
        }
        case 'apartemen': {
          const isPodiumTier = (fac.length >= 2 && y1 < H - 5.5 && (y1 - mh) <= 22) || (mh < 0.5 && H >= 9 && H <= 23 && A >= 480);
          emitApartmentFacade({
            r, H, fl, y0, y1, mh, l, ground, front: isCanonFront, isPodiumTier,
            cells, rows, cw, wh, bounds, floorsY, frames,
            at, P, ang, hs, conc, DARK, WHITE, rClrR: edgeClr, BRAND_SIGNS,
            bld, edge: edgeObj, hasTowerBay,
          });
          break;
        }
        case 'hotel': {
          const hTrim = hs(14) < 0.5 ? [0.76, 0.70, 0.60] : conc;
          if (!hasTowerBay) {
            for (const u of bounds(1)) at('box', u, -0.04, y0 + 0.5, 0.24, Math.max(0.5, y1 - y0 - 2.12), 0.98, hTrim);
          }
          if (H >= 24 && l >= 12) {
            for (const cu of [0.35, l - 0.35]) at('box', cu, -0.04, y0, 0.62, Math.max(1.0, y1 - y0), 0.84, hTrim);
            if (ground && y1 > mh + 10) at('box', l / 2, -0.04, mh + 8.8, l + 0.45, 0.55, 0.99, DARK);
          }
          for (const [u, ci] of cells) for (const [yc, j] of rows) {
            if (r.n === 'Hotel Indonesia Kempinski' ? nz > 0.55 && yc > 10 : hs(ci * 2.3 + j * 0.7) < 0.34) {
              at('balc', u, -0.04, yc - wh / 2 - 0.3, cw * (r.n === 'Hotel Indonesia Kempinski' ? 1.02 : 0.86), 1, r.n === 'Hotel Indonesia Kempinski' ? 1.65 : 1.05, r.n === 'Hotel Indonesia Kempinski' ? [0.9, 0.85, 0.72] : WHITE);
            }
          }
          at('box', l / 2, -0.04, y1 - 1.6, l + 0.55, 1.65, 0.76, hTrim);
          break;
        }
        case 'kantor': {
          const officeIdiom = hs(12);
          const sgOfficeStyle = r.region === 'sudirman_gatsu' ? SG_SUBZONE_PROFILES[r.subzone]?.officeStyle : null;
          const isMinistryFins = sgOfficeStyle === 'ministry_fins';
          const isSudCurtain = sgOfficeStyle === 'sudirman_curtain';
          const metalTrim = isMinistryFins ? [0.84, 0.82, 0.78]
            : isSudCurtain ? (officeIdiom < 0.5 ? [0.72, 0.76, 0.82] : [0.76, 0.72, 0.64])
            : (officeIdiom < 0.34 ? [0.68, 0.71, 0.76] : officeIdiom < 0.68 ? [0.74, 0.68, 0.58] : DARK);
          if (glass && !isMinistryFins) {
            const colH = Math.max(0.5, y1 - y0 - 0.78);
            if (!hasTowerBay) {
              for (const u of bounds(2)) at('box', u, -0.04, y0, isSudCurtain ? 0.20 : 0.16, colH, isSudCurtain ? 0.60 : 0.52, officeIdiom < 0.55 ? DARK : metalTrim);
              for (const y of floorsY()) {
                if (y > y1 - 0.95) continue;
                const big = Math.round(y / fl) % 4 === 0;
                at('box', l / 2, -0.04, y - (big ? 0.25 : 0.08), l + 0.12, big ? 0.52 : 0.16, big ? 0.66 : 0.36, big ? metalTrim : DARK);
              }
            }
            if (H >= 36 && l >= 12) {
              for (const cu of [0.28, l - 0.28]) at('box', cu, -0.04, y0, 0.46, colH + 0.78, 0.90, metalTrim);
              // Seat tall tower crown cleanly atop the +0.90m parapet rim!
              if (H >= 65 && y1 > H - 4) at('box', l / 2, -0.04, y1 + 0.84, l + 0.5, 0.42, 0.68, metalTrim);
            }
          } else {
            const tropic = isMinistryFins || (H >= 14 && officeIdiom < 0.72), colH = Math.max(0.5, y1 - y0 - 0.78);
            const finCol = isMinistryFins ? [0.87, 0.85, 0.81] : conc;
            if (!hasTowerBay) {
              for (const u of bounds(2)) at('box', u, -0.04, y0, isMinistryFins ? 0.54 : (tropic ? 0.46 : 0.52), colH, isMinistryFins ? 0.96 : (tropic ? 0.86 : 0.62), finCol);
              for (const [yc] of rows) if (yc + wh / 2 < y1 - 0.85) at('box', l / 2, -0.04, yc + wh / 2, l + 0.18, Math.max(0.30, fl - wh), isMinistryFins ? 0.76 : (tropic ? 0.70 : 0.44), finCol);
            }
            if (H >= 36 && l >= 12) for (const cu of [0.30, l - 0.30]) at('box', cu, -0.04, y0, 0.60, colH + 0.78, 0.96, metalTrim);
          }
          at('box', l / 2, -0.04, y1 - 0.75, l + 0.40, 0.78, (glass && !isMinistryFins) ? 0.76 : 0.92, (glass && !isMinistryFins) ? metalTrim : conc);
          break;
        }
        case 'komersial': {
          const regProfC = r.region === 'kyai_tapa'
            ? KT_SUBZONE_PROFILES[r.subzone]
            : r.region === 'sudirman_gatsu'
              ? SG_SUBZONE_PROFILES[r.subzone]
              : null;
          const regionMetaC = {
            region: r.region || null,
            subzone: r.subzone || null,
            ktKit: r.ktKit || null,
            sgKit: r.sgKit || null,
            brandHint: r.brandHint || '',
            ktSide: r.ktSide || null,
            district: r.district || 'general_urban',
          };
          if (ground && mh < 0.5 && isCanonFront && !handledCommercialBrand && frame) {
            const brand = pickCommercialBrand(r.n, hs(188), l, H, A, mh, r.t, regionMetaC);
            if (brand) {
              if (brand.kit === 'automotive_showroom' || r.ktKit === 'automotive_showroom') {
                emitAutomotiveShowroom({ frame, at, P, ang, l, mh, y1, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              if (brand.kit === 'shell_select_store' || r.ktKit === 'shell_select_store') {
                emitShellSelectStore({ frame, at, P, ang, l, mh, y1, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              if (brand.kit === 'bank_branch') {
                emitBankBranch({ frame, at, P, ang, l, mh, y1, fl, H, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              if (brand.kit === 'apotek_k24') {
                emitPharmacyOrClinic({ frame, at, P, ang, l, mh, y1, fl, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              if (brand.kit === 'indomaret_std' || brand.kit === 'indomaret_pt' || brand.kit === 'alfamart') {
                emitStandaloneMinimarket({ frame, at, P, ang, l, mh, y1, fl, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              if (brand.kit === 'bengkel') {
                emitStandaloneBengkel({ frame, at, P, ang, l, mh, y1, brand, hs, bld });
                handledCommercialBrand = true;
                break;
              }
              const isQsrOrCafe = brand.kit === 'mcdonalds' || brand.kit === 'kfc' || brand.kit === 'starbucks'
                || brand.kit === 'kopi_kenangan' || brand.kit === 'fore_coffee' || brand.kit === 'kopi_nako'
                || brand.kit === 'anomali_coffee' || brand.kit === 'tanamera_coffee' || brand.kit === 'heritage_cafe'
                || brand.kit === 'artisan_bakery' || brand.kit === 'hokben' || brand.kit === 'burger_king'
                || brand.kit === 'mie_gacoan' || brand.kit === 'bakmi_gm' || brand.kit === 'padang_gonjong'
                || brand.kit === 'solaria_cafe' || brand.kit === 'richeese';
              if (isQsrOrCafe) {
                if (emitStandaloneQSR({ at, add, P, ang, l, mh, y0, y1, H, brand, rClrR: edgeClr, DARK, WHITE, BRAND_SIGNS, frame, bld, district: r.district })) {
                  const isCafeKit = brand.kit === 'starbucks' || brand.kit === 'kopi_nako' || brand.kit === 'anomali_coffee'
                    || brand.kit === 'tanamera_coffee' || brand.kit === 'heritage_cafe' || brand.kit === 'artisan_bakery'
                    || brand.kit === 'fore_coffee' || brand.kit === 'kopi_kenangan';
                  const isGacoan = brand.kit === 'mie_gacoan';
                  // Ledger-coordinated parcel call prevents double-spawning pylons, patios, bollards or moto bays!
                  emitCommercialParcel(frame, {
                    hs, brand, brandCol: brand.c1, accentCol: brand.c2,
                    surfaceTile: isCafeKit ? 0 : isGacoan ? 1 : 2,
                    doorU: l * 0.5,
                    wantPylon: !ledger || !ledger.hasKind('pylon'),
                    wantBollards: !isGacoan && (!ledger || !ledger.hasKind('bollards')),
                    wantCones: !isCafeKit,
                    wantCafePatio: isCafeKit && (!ledger || !ledger.hasKind('patio')),
                    wantDenseMoto: isGacoan && (!ledger || !ledger.hasKind('moto_bay')),
                    curbStyle: regProfC?.parcel?.curbStyle || 'bw',
                    maxDepth: 9.8,
                  }, bld);
                  emitRearServiceElevation(frame, bld);
                  handledCommercialBrand = true;
                  break;
                }
              }
            }
          }
          // Non-chain / larger commercial mall or showroom facade: mount 2.00:1 lightbox FLUSH onto anchored canopy fascia or wall (ZERO floating, ZERO stretching!)
          const cBr = (ground && mh < 0.5 && isCanonFront && !handledCommercialBrand && l >= 4.5 && H <= 18) ? pickRukoBrand(r.n, hs(88) * 1.2, r.zone, regionMetaC) : null;
          if (cBr) {
            if (edgeClr >= 1.35 && (!ledger || !ledger.hasKind('canopy'))) {
              const canD = Math.min(2.6, Math.max(1.05, edgeClr - 0.65));
              const canFasciaH = 1.18;
              const canW = Math.min(l - 0.24, Math.max(3.6, l * 0.62));
              const efC = edgeToFrame(edgeObj, mh);
              const host = buildAnchoredCanopy(sink, efC, {
                uCenter: efC.uOf(l * 0.5),
                width: canW,
                ySoffit: Math.min(3.85, Math.max(3.15, H - canFasciaH - 0.45)),
                fasciaH: canFasciaH,
                depth: canD,
                support: l > 10 ? 'tension_rods' : 'corner_brackets',
                fasciaCol: cBr.c1,
                soffitCol: DARK,
                steelCol: DARK,
                minZ: 0.48,
              });
              const sf = buildMountedLightboxSign(sink, efC, host, {
                maxW: Math.min(l * 0.56, 3.0),
                maxH: host.clearSignH,
                frameCol: [0.95, 0.95, 0.93],
                trimCol: cBr.c1,
              });
              if (sf) BRAND_SIGNS.push([sf.x, sf.y, sf.z, sf.ang, sf.sw, sf.sh, cBr.id]);
              emittedCommercialCanopy = true;
              if (ledger) ledger.reserveForce(l * 0.5 - canW * 0.5, l * 0.5 + canW * 0.5, 0, canD + 0.2, 'canopy');
            } else {
              // Tight setback: aspect-locked 2.00:1 wall-mounted sign cabinet embedded `-0.04 m` into wall face (zero air gap!)
              const { sw, sh } = fitBrandSign(Math.min(l * 0.62, 3.2), 1.25, 2.0);
              const cyC = mh + Math.min(3.8, H - 1.5);
              at('box', l * 0.5, -0.04, cyC, sw + 0.16, sh + 0.12, 0.26, cBr.c1);
              const [bx, bz] = P(l * 0.5, 0.235);
              BRAND_SIGNS.push([bx, cyC + (sh + 0.12) * 0.5, bz, ang, sw, sh, cBr.id]);
            }
          }
          if (ground && mh < 0.5 && isCanonFront && !handledCommercialBrand && frame && frame.frontClearM >= 2.2) {
            emitCommercialParcel(frame, {
              hs, brand: cBr, brandCol: cBr ? cBr.c1 : signC, accentCol: WHITE, surfaceTile: regProfC?.parcel?.surfaceTile ?? (H >= 12 ? 1 : 0),
              doorU: l * 0.5,
              wantPylon: H < 18 && frame.frontClearM >= 3.6 && (!ledger || !ledger.hasKind('pylon')),
              wantBollards: !ledger || !ledger.hasKind('bollards'),
              wantGuardBooth: !!(regProfC?.parcel?.wantGuardBooth && H >= 12 && l >= 12 && frame.frontClearM < 5.5 && (!ledger || !ledger.hasKind('guardhouse'))),
              curbStyle: regProfC?.parcel?.curbStyle || 'bw', maxDepth: 9.0,
            }, bld);
          }
          const colH = Math.max(0.5, y1 - y0 - 1.22);
          const comTrim = hs(17) < 0.5 ? [0.74, 0.68, 0.56] : [0.30, 0.34, 0.40];
          if (!hasTowerBay) {
            for (const y of floorsY()) if (y <= y1 - 1.35) at('box', l / 2, -0.04, y - 0.35, l + 0.42, 0.20, 1.26, conc);
            for (const u of bounds(2)) at('box', u, -0.04, y0, 0.44, colH, 0.60, conc);
          }
          if (H >= 12 && l >= 14) {
            at('box', l / 2, -0.04, y1 - 0.45, l + 0.55, 0.55, 0.88, comTrim);
            if (isCanonFront) {
              for (let ul = 2.0; ul < l - 1.8; ul += 4.2) {
                at('box', ul, -0.04, Math.min(y1 - 1.4, mh + 5.2), 0.14, Math.max(1.2, y1 - Math.min(y1 - 1.4, mh + 5.2) - 0.6), 0.60, comTrim);
              }
            }
          }
          at('box', l / 2, -0.04, y1 - 1.2, l + 0.35, 1.22, 0.68, conc);
          break;
        }
        case 'institusi': {
          frames();
          for (const [u] of cells) for (const [yc] of rows) at('box', u, -0.04, yc + wh / 2 + 0.16, ww + 0.6, 0.12, 0.52, conc);
          at('box', l / 2, -0.04, y1 - 0.35, l + 0.6, 0.35, 0.79, WHITE);
          break;
        }
      }
      per += l;
    }
  }

  // Ground-level canonical entrance canopies, porte-cocheres & living compound security/parking infrastructure
  // (Executed BEFORE emitBuildingPerimeterDressing so priority structures reserve `frame.ledger` slots first!)
  if (longest && mh < 0.5) {
    const { l, at, P, ang } = longest, m = l / 2;
    const efFront = edgeToFrame(frame || longest, mh);
    const activeLedger = ledger || new ParcelOccupancyLedger(l, rClrFront);

    if (typ === 'hotel' && l > 14) {
      const hW = Math.min(16, l * 0.5), hD = Math.min(6.4, Math.max(2.6, rClrFront - 1.0));
      activeLedger.reserveForce(m - hW * 0.52, m + hW * 0.52, 0, hD + 0.5, 'canopy');
      activeLedger.reserveForce(m - Math.max(3.2, hW * 0.35), m + Math.max(3.2, hW * 0.35), 0, Math.max(hD + 0.8, rClrFront - 0.5), 'entry_corridor');
      buildAnchoredCanopy(sink, efFront, {
        uCenter: efFront.uOf(m),
        width: hW,
        ySoffit: 4.42,
        fasciaH: 0.54,
        depth: hD,
        support: 'columns',
        fasciaCol: conc,
        soffitCol: [0.46, 0.34, 0.22],
        steelCol: WHITE,
        plinthCol: [0.34, 0.35, 0.38],
        minZ: 0.45,
      });
      if (frame && frame.frontClearM >= 5.5) {
        emitOfficeCompoundInfrastructure({ typ, H, l, m, cw: hW, frame, ledger: activeLedger, sink, ef: efFront, ctx, hs });
      }
    } else if (typ === 'apartemen' && l > 9) {
      emitApartmentEntrance({ r, H, mh, longest, hs, roadNear, add, DARK, WHITE, frame, bld, ctx });
    } else if (typ === 'kantor' && l > 10) {
      const kW = Math.min(14, l * 0.5), cD = Math.min(4.2, Math.max(1.8, rClrFront - 1.0));
      activeLedger.reserveForce(m - kW * 0.52, m + kW * 0.52, 0, cD + 0.5, 'canopy');
      activeLedger.reserveForce(m - Math.max(3.0, kW * 0.34), m + Math.max(3.0, kW * 0.34), 0, Math.max(cD + 0.8, rClrFront - 0.5), 'entry_corridor');
      buildAnchoredCanopy(sink, efFront, {
        uCenter: efFront.uOf(m),
        width: kW,
        ySoffit: 4.18,
        fasciaH: 0.46,
        depth: cD,
        support: 'columns',
        fasciaCol: glass ? DARK : conc,
        soffitCol: DARK,
        steelCol: DARK,
        plinthCol: [0.32, 0.34, 0.37],
        minZ: 0.45,
      });
      if (rClrFront > 3.2) {
        const potO = Math.min(2.6, rClrFront - 1.0);
        for (const s of [-1, 1]) {
          const potU = m + s * Math.min(6.8, l * 0.24);
          if (potU > 0.8 && potU < l - 0.8 && activeLedger.tryReserve(potU - 0.5, potU + 0.5, potO - 0.5, potO + 0.5, 'planter', 0.08)) {
            const [px, pz] = P(potU, potO);
            add('palmPot', px, mh, pz, ang, 0.9, 1.0, 0.9, [1, 1, 1]);
          }
        }
        if (frame && frame.frontClearM >= 5.5 && l >= 14) {
          emitOfficeCompoundInfrastructure({ typ, H, l, m, cw: kW, frame, ledger: activeLedger, sink, ef: efFront, ctx, hs });
        } else if (rClrFront > 4.6 && l > 16 && !activeLedger.hasKind('parking_gate')) {
          const gU = m - Math.min(7.5, l * 0.28);
          const gO = Math.min(3.4, rClrFront - 1.2);
          if (gU > 1.8 && activeLedger.tryReserve(gU - 1.9, gU + 2.2, gO - 0.8, gO + 0.8, 'parking_gate', 0.10)) {
            const [gx, gz] = P(gU, gO);
            add('boomGate', gx, mh, gz, ang, 0.9, 0.9, 0.9, [0.92, 0.62, 0.12]);
          }
        }
      }
    } else if (typ === 'komersial' && l > 10 && !handledCommercialBrand) {
      const comW = Math.min(12, l * 0.5);
      const comD = Math.min(3.0, Math.max(1.4, rClrFront - 0.8));
      if (!emittedCommercialCanopy && !activeLedger.hasKind('canopy')) {
        activeLedger.reserveForce(m - comW * 0.52, m + comW * 0.52, 0, comD + 0.4, 'canopy');
        buildAnchoredCanopy(sink, efFront, {
          uCenter: efFront.uOf(m),
          width: comW,
          ySoffit: 3.95,
          fasciaH: 0.48,
          depth: comD,
          support: 'tension_rods',
          fasciaCol: conc,
          soffitCol: DARK,
          steelCol: DARK,
          minZ: 0.50,
        });
      }
      if (H > 18) at('box', m, -0.04, Math.min(H - 3.5, mh + 7), Math.min(l * 0.55, 18), 2.6, 0.42, signC);
      if (frame && frame.frontClearM >= 5.5 && l >= 16) {
        activeLedger.reserveForce(m - Math.max(3.0, comW * 0.34), m + Math.max(3.0, comW * 0.34), 0, Math.max(comD + 0.8, rClrFront - 0.5), 'entry_corridor');
        emitOfficeCompoundInfrastructure({ typ, H, l, m, cw: comW, frame, ledger: activeLedger, sink, ef: efFront, ctx, hs });
      }
    } else if (typ === 'institusi' && l > 12) {
      const pW = Math.min(18, l * 0.68);
      const cD = Math.min(3.2, Math.max(1.4, rClrFront - 0.8));
      const pH = Math.min(Math.max(3.4, fl), H - 0.6);
      activeLedger.reserveForce(m - pW * 0.52, m + pW * 0.52, 0, cD + 0.5, 'canopy');
      activeLedger.reserveForce(m - Math.max(3.2, pW * 0.30), m + Math.max(3.2, pW * 0.30), 0, Math.max(cD + 0.8, rClrFront - 0.5), 'entry_corridor');
      buildAnchoredCanopy(sink, efFront, {
        uCenter: efFront.uOf(m),
        width: pW,
        ySoffit: pH,
        fasciaH: 0.44,
        depth: cD,
        support: 'columns',
        fasciaCol: WHITE,
        soffitCol: WHITE,
        steelCol: WHITE,
        plinthCol: [0.36, 0.37, 0.39],
        minZ: 0.48,
      });
      if (frame && frame.frontClearM >= 5.5 && l >= 14) {
        emitOfficeCompoundInfrastructure({ typ, H, l, m, cw: pW, frame, ledger: activeLedger, sink, ef: efFront, ctx, hs });
      }
    }
  }

  // Ground-level 360-degree complimentary perimeter dressing (side terraces, planters, benches, bins, utility flanks)
  if (frame && mh < 0.5) {
    emitBuildingPerimeterDressing(B, frame, hs, bld);
  }

  // Street-level rooftop details (water tanks, kampung drying laundry, residential rooftop pergolas)
  // Wall-aligned via `dominantWallAngle` + `safeRoofBox` (ZERO PCA OBB overhang!)
  if (r.rf === 0 && H > 4.5 && top && !r.civRoof && !r.hasPitch && !r.hasMeditCrown) {
    const At = Math.abs(areaR(top));
    const detailMargin = H >= 11 ? 1.8 : 0.95;
    const rp = createRoofPlacer(top, holes, machRing, inRing, hs, detailMargin);
    const { oa, ca, sa, uLen, vLen, pick } = rp;

    if (typ === 'rumah' && At >= 42) {
      if (r.indoArch === 'biofilik') {
        for (let g = 0; g < 3; g++) {
          const gp = pick(130 + g * 3, 1.0, 0.6, true, detailMargin);
          if (gp) {
            add('rbox', gp[0], H, gp[1], oa, 2.0, 0.30, 1.2, [0.80, 0.76, 0.68]);
            add('rbox', gp[0], H + 0.28, gp[1], oa, 1.8, 0.28, 1.0, [0.24, 0.48, 0.22]);
          }
        }
      } else if ((r.indoArch === 'kontemp' || r.indoArch === 'warm_min' || r.indoArch === 'tropis_mod') && hs(135) < 0.55) {
        const pw = Math.min(4.6, Math.max(2.6, uLen * 0.36)), pd = Math.min(3.4, Math.max(2.2, vLen * 0.34));
        const pp = pick(136, pw * 0.5 + 0.2, pd * 0.5 + 0.2, true, At >= 110 ? 1.8 : detailMargin);
        if (pp) {
          add('rbox', pp[0], H, pp[1], oa, pw + 0.4, 0.16, pd + 0.4, [0.56, 0.40, 0.24]);
          add('rbox', pp[0], H + 2.35, pp[1], oa, pw + 0.2, 0.12, pd + 0.2, [0.46, 0.30, 0.18]);
          for (const [lu, lv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const lx = lu * (pw / 2 - 0.12), lz = lv * (pd / 2 - 0.12);
            add('col', pp[0] + ca * lx + sa * lz, H + 0.16, pp[1] - sa * lx + ca * lz, 0, 0.12, 2.20, 0.12, DARK);
          }
        }
      }
    }

    // Iconic Indonesian orange/blue rooftop toren water tanks!
    const nT = typ === 'ruko' || typ === 'kampung' || typ === 'rumah' || typ === 'apartemen' ? 1 + (hs(40) < 0.28 ? 1 : 0) : 0;
    for (let i = 0; i < nT; i++) {
      const rr = 0.55 + hs(51 + i) * 0.32;
      const p = pick(50 + i * 7, rr + 0.15, rr + 0.15, true, detailMargin);
      if (!p) continue;
      add('rbox', p[0], H, p[1], oa, rr * 2.1, 0.85, rr * 2.1, [0.42, 0.43, 0.45]);
      add('tank', p[0], H + 0.85, p[1], oa, rr * 1.9, 1.15 + hs(52) * 0.45, rr * 1.9, TANK[Math.floor(hs(53 + i) * 3)]);
    }

    if (/ruko|kampung/.test(typ) && At > 50) {
      if (hs(90) < 0.32) {
        const w = 2.6 + hs(91) * 2.4, dd = 2.2 + hs(92) * 1.5;
        const p = pick(93, w * 0.5 + 0.1, dd * 0.5 + 0.1, true, At >= 110 ? 1.8 : detailMargin);
        if (p) {
          const hy = 2.25 + hs(94) * 0.35, rc = hs(95) < 0.72 ? ZINC : AWNC[Math.floor(hs(96) * AWNC.length)];
          add('rbox', p[0], H + hy, p[1], oa, w + 0.2, 0.12, dd + 0.2, rc);
          for (const [lu, lv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const lx = lu * (w / 2 - 0.16), lz = lv * (dd / 2 - 0.16);
            add('col', p[0] + ca * lx + sa * lz, H, p[1] - sa * lx + ca * lz, 0, 0.1, hy, 0.1, ZINC);
          }
        }
      }
      if (H < 14 && hs(97) < 0.28) {
        const p = pick(98, 1.3, 0.5, true, detailMargin);
        if (p) add('cloth', p[0], H, p[1], oa + (hs(99) < 0.5 ? 0 : Math.PI / 2), 2.4 + hs(100) * 1.4, 1, 1, [1, 1, 1]);
      }
      if (hs(101) < 0.22) {
        const p = pick(103, 0.55, 0.55, true, detailMargin);
        if (p) add('pot', p[0], H, p[1], hs(104) * 6.28, 1.15, 1.2, 1.15, [1, 1, 1]);
      }
    }
    if (typ === 'kampung' && hs(61) < 0.16) {
      const p = pick(80, 0.7, 0.7, true, detailMargin);
      if (p) {
        add('stand', p[0], H, p[1], oa, 1.1, 1.75, 1.1, [0.4, 0.42, 0.44]);
        add('tank', p[0], H + 1.75, p[1], oa, 0.95, 1.2, 0.95, TANK[Math.floor(hs(82) * 3)]);
      }
    }
  }
}
