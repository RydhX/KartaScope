import { createEdgeFrame, fromParcelEdge } from '../arch/tectonic-kernel.js';
import { ParcelOccupancyLedger, registerParcelExclusion } from '../arch/parcel-ledger.js';
import {
  makeProceduralSink,
  buildGroundedPylon,
  buildParkingGateAssembly,
  buildGuardhousePost,
  buildPerimeterWallAndDivider,
  buildAtmShelter,
  buildMotoShelterBay,
} from '../arch/component-builders.js';

/**
 * Layer 4, 5 & 6 Anchor-Relative Jakarta Parcel Composition Engine.
 *
 * Solves a deterministic local `ParcelFrame` around every building's canonical road-facing edge:
 *   - u along building frontage [0 .. l], n outward toward road asphalt [0 .. apronD]
 *   - Attaches shared `pf.frame` (right-handed `EdgeFrame`) and `pf.ledger` (`ParcelOccupancyLedger`)
 *   - Strictly obeys collision invariants:
 *       1) apronD <= frontClearM - 0.35 (NEVER overlaps road asphalt or neighboring buildings!)
 *       2) doorCorridor = [doorU - 1.15, doorU + 1.15] x [0, apronD] (100% obstacle-free!)
 *   - Classifies commercial/ruko parcels into 6 realistic Jakarta branch variants:
 *       'standalone_corner' | 'wide_frontage' | 'inline_ruko' | 'compact_roadside' |
 *       'renovated_older'   | 'constrained_parcel'
 */

const CAR_FLEET = [
  [0.92, 0.92, 0.90], // Pearl white (Avanza/Brio/Innova #1 Jakarta!)
  [0.74, 0.76, 0.78], // Metallic silver
  [0.16, 0.17, 0.19], // Mica black
  [0.36, 0.38, 0.42], // Dark grey metallic
  [0.64, 0.14, 0.16], // Maroon/red
  [0.18, 0.28, 0.44], // Deep navy
];

const MOTO_COLS = [
  [0.16, 0.17, 0.19], // Matte black Beat/Vario
  [0.82, 0.16, 0.16], // Red Honda
  [0.90, 0.90, 0.88], // Pearl white
  [0.16, 0.32, 0.56], // Deep blue
  [0.34, 0.36, 0.39], // Gunmetal
];

const WHITE_LINE = [0.92, 0.92, 0.89];
const YELLOW_CURB = [0.92, 0.74, 0.12];
const DARK_CURB = [0.16, 0.17, 0.19];

const _tmpParcel = {
  frontEdge: 255, secondEdge: 255, frontClearM: 0, sideClearL: 0, sideClearR: 0,
  roadClass: 0, flags: 0, isCorner: false, touchRow: false, nearArterial: false,
  hasForecourt: false, isStandalone: false, age: 0.45, frontEdgeLen: 0, secondClearM: 0,
};

function ensureEdgeFrame(pf) {
  if (pf.frame) return pf.frame;
  pf.frame = fromParcelEdge({
    a: pf.a, b: pf.b, tx: pf.t[0], tz: pf.t[1], nx: pf.n[0], nz: pf.n[1], l: pf.l,
  }, pf.mh || 0);
  return pf.frame;
}

function ensureLedger(pf) {
  if (!pf.ledger) pf.ledger = new ParcelOccupancyLedger(pf.l || 0, pf.frontClearM || 8);
  return pf.ledger;
}

function uRangeToFrame(ef, u0, u1) {
  const f0 = ef.uOf(u0), f1 = ef.uOf(u1);
  return f0 <= f1 ? [f0, f1] : [f1, f0];
}

function makePerpPylonFrame(pf, uEdge, oDepth) {
  const [px, pz] = pf.P(uEdge, oDepth);
  // Orient sign faces perpendicular to curb so traffic from BOTH street directions reads the lightbox.
  // In createEdgeFrame, local +X aligns along +pf.n (curbside), so cantilever_pole plants near the curb
  // and cantilevers its lightbox INWARD over the parcel forecourt (never overhanging traffic!).
  return createEdgeFrame(px, pz, -pf.n[0], -pf.n[1], pf.t[0], pf.t[1], pf.mh || 0, 2.0);
}

/**
 * Resolve canonical road-facing edge & parcel geometry from precompiled ParcelStore (O(1))
 * or graceful fallback if building is synthetic infill.
 */
export function solveParcelFrame(B, parcelStore, roadNearFallback, ctx = null) {
  const ring = B.ring;
  if (!ring || ring.length < 3) return null;
  const nPts = ring.length;

  const rec = parcelStore ? parcelStore.readInto(B.r.id, _tmpParcel) : null;
  let fk = rec && rec.frontEdge < nPts ? rec.frontEdge : -1;
  let frontClearM = rec ? rec.frontClearM : 0;
  let secondEdge = rec && rec.secondEdge < nPts ? rec.secondEdge : -1;
  let secondClearM = rec ? rec.secondClearM : 0;
  let sideClearL = rec ? rec.sideClearL : 2.0;
  let sideClearR = rec ? rec.sideClearR : 2.0;
  let roadClass = rec ? rec.roadClass : 1;
  let isCorner = rec ? rec.isCorner : false;
  let touchRow = rec ? rec.touchRow : false;
  let isStandalone = rec ? rec.isStandalone : false;
  let age = rec ? rec.age : ((B.seed * 7.31) % 1);

  if (fk < 0) {
    // Fallback for synthetic infill or non-indexed building: pick edge closest to road (or longest)
    let bestScore = 1e9, bestLong = 0, bestLongL = 0;
    for (let k = 0; k < nPts; k++) {
      const a = ring[k], b = ring[(k + 1) % nPts];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      if (l > bestLongL) { bestLongL = l; bestLong = k; }
      if (l < 2.2 || !roadNearFallback) continue;
      const nx = dz / l, nz = -dx / l;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      const dMid = roadNearFallback(mx, mz, 20);
      const dOut = roadNearFallback(mx + nx * 3.0, mz + nz * 3.0, 20);
      if (dOut < dMid - 0.6 && dMid < 20) {
        const sc = dMid - Math.min(4, l * 0.15);
        if (sc < bestScore) { bestScore = sc; fk = k; frontClearM = Math.max(0, dMid); roadClass = 2; }
      }
    }
    if (fk < 0) { fk = bestLong; frontClearM = 4.5; roadClass = 1; }
  }

  // Regional Arterial Orientation Guard (Jl. Kyai Tapa North/South frontage invariant):
  // Ensures North-side Dr. Susilo / Rawa Bahagia / Roxy ruko ALWAYS face South (+Z) toward Jl. Kyai Tapa
  // instead of flipping backward toward the Z=-1985 slab clip edge, and synthetic South lots face North (-Z)!
  if (B.r.region === 'kyai_tapa' && (B.r.ktSide === 'N' || B.r.id?.startsWith('syn_kt_'))) {
    const aCur = ring[fk], bCur = ring[(fk + 1) % nPts];
    const lCur = Math.hypot(bCur[0] - aCur[0], bCur[1] - aCur[1]) || 1;
    const nzCur = -(bCur[0] - aCur[0]) / lCur;
    const wantSouth = B.r.ktSide === 'N';
    const wrongWay = wantSouth ? (nzCur < 0.35) : (nzCur > -0.35);
    if (wrongWay) {
      let bestK = -1, bestL = 0;
      for (let k = 0; k < nPts; k++) {
        const a0 = ring[k], b0 = ring[(k + 1) % nPts];
        const l0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
        if (l0 < 2.2) continue;
        const nz0 = -(b0[0] - a0[0]) / l0;
        if ((wantSouth ? nz0 > 0.35 : nz0 < -0.35) && l0 > bestL) {
          bestL = l0;
          bestK = k;
        }
      }
      if (bestK >= 0) {
        fk = bestK;
        frontClearM = B.r.id === 'syn_kt_plaza_toyota' ? 8.2 : Math.max(3.6, Math.min(6.4, frontClearM || 4.8));
        roadClass = 3;
      }
    }
  }

  const a = ring[fk], b = ring[(fk + 1) % nPts];
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
  if (l < 1.5) return null;
  const tx = dx / l, tz = dz / l;
  const nx = tz, nz = -tx;
  const ang = Math.atan2(nx, nz);

  const P = (u, o) => [a[0] + tx * u + nx * o, a[1] + tz * u + nz * o];

  // Classify parcel into one of 6 realistic Jakarta urban site variants
  let siteVariant = 'inline_ruko';
  if (frontClearM < 1.75) siteVariant = 'constrained_parcel';
  else if (isCorner && isStandalone && frontClearM >= 2.8) siteVariant = 'standalone_corner';
  else if (l >= 9.5 && frontClearM >= 4.2 && !touchRow) siteVariant = 'wide_frontage';
  else if (touchRow && age < 0.28) siteVariant = 'renovated_older';
  else if (touchRow) siteVariant = 'inline_ruko';
  else if (frontClearM >= 1.75 && frontClearM < 4.2) siteVariant = 'compact_roadside';
  else siteVariant = 'wide_frontage';

  const mh = B.mh || 0;

  // Secondary corner edge geometry (if true corner lot)
  let sec = null;
  if (isCorner && secondEdge >= 0 && secondEdge < nPts && secondEdge !== fk) {
    const sa = ring[secondEdge], sb = ring[(secondEdge + 1) % nPts];
    const sdx = sb[0] - sa[0], sdz = sb[1] - sa[1], sl = Math.hypot(sdx, sdz);
    if (sl >= 3.2) {
      const stx = sdx / sl, stz = sdz / sl, snx = stz, snz = -stx;
      sec = {
        edgeIdx: secondEdge, a: sa, b: sb, l: sl, t: [stx, stz], n: [snx, snz],
        ang: Math.atan2(snx, snz), clearM: secondClearM,
        P: (u, o) => [sa[0] + stx * u + snx * o, sa[1] + stz * u + snz * o],
        frame: fromParcelEdge({ a: sa, b: sb, tx: stx, tz: stz, nx: snx, nz: snz, l: sl }, mh),
        ledger: new ParcelOccupancyLedger(sl, secondClearM),
      };
    }
  }

  // Rear service edge (opposite canonical front) + best open side flank (for 360° 4-side detailing!)
  let rear = null, side = null;
  let bestRearL = 0, bestSideScore = 0;
  for (let k = 0; k < nPts; k++) {
    if (k === fk || (sec && k === sec.edgeIdx)) continue;
    const ra = ring[k], rb = ring[(k + 1) % nPts];
    const rdx = rb[0] - ra[0], rdz = rb[1] - ra[1], rl = Math.hypot(rdx, rdz);
    if (rl < 3.2) continue;
    const rtx = rdx / rl, rtz = rdz / rl, rnx = rtz, rnz = -rtx;
    const dotN = rnx * nx + rnz * nz;
    if (dotN < -0.55 && rl > bestRearL) {
      bestRearL = rl;
      rear = {
        edgeIdx: k, a: ra, b: rb, l: rl, t: [rtx, rtz], n: [rnx, rnz],
        ang: Math.atan2(rnx, rnz), clearM: isStandalone ? 2.4 : (touchRow ? 0.6 : 1.6),
        P: (u, o) => [ra[0] + rtx * u + rnx * o, ra[1] + rtz * u + rnz * o],
        frame: fromParcelEdge({ a: ra, b: rb, tx: rtx, tz: rtz, nx: rnx, nz: rnz, l: rl }, mh),
      };
    } else if (Math.abs(dotN) < 0.45) {
      const isRight = k === (fk + 1) % nPts;
      const isLeft = k === (fk - 1 + nPts) % nPts;
      const cM = isRight ? sideClearR : isLeft ? sideClearL : (isStandalone ? 2.0 : 0);
      if (cM >= 1.35 && rl * cM > bestSideScore) {
        bestSideScore = rl * cM;
        side = {
          edgeIdx: k, a: ra, b: rb, l: rl, t: [rtx, rtz], n: [rnx, rnz],
          ang: Math.atan2(rnx, rnz), clearM: cM,
          P: (u, o) => [ra[0] + rtx * u + rnx * o, ra[1] + rtz * u + rnz * o],
          frame: fromParcelEdge({ a: ra, b: rb, tx: rtx, tz: rtz, nx: rnx, nz: rnz, l: rl }, mh),
        };
      }
    }
  }

  return {
    edgeIdx: fk, a, b, l, t: [tx, tz], n: [nx, nz], ang, P,
    frontClearM, sideClearL, sideClearR, roadClass,
    isCorner: !!sec, sec, side, rear, touchRow, isStandalone, age, siteVariant,
    mh,
    frame: fromParcelEdge({ a, b, tx, tz, nx, nz, l }, mh),
    ledger: new ParcelOccupancyLedger(l, frontClearM),
    ctx: ctx || B?.ctx || null,
  };
}

/**
 * Emit Back-of-House Rear Service Elevation (steel service door, exhaust hood, stacked AC condensers,
 * waste bin, and concrete utility strip) so standalone commercial buildings have ZERO blank rear walls!
 */
export function emitRearServiceElevation(frame, bld, opts = {}) {
  if (!frame || frame.mh > 0.5 || !frame.rear) return;
  if (frame.touchRow && !frame.isStandalone) return;
  const r = frame.rear;
  if (r.l < 3.6 || r.clearM < 1.2) return;
  const mid = r.l * 0.5;
  const [sx, sz] = r.P(mid, 0.04);
  bld.addPrim('rearService', sx, frame.mh, sz, r.ang, 1, 1, 1, [1, 1, 1]);
  if (r.l >= 6.4) {
    const [bx, bz] = r.P(r.l * 0.20, Math.min(0.85, r.clearM - 0.45));
    bld.addPrim('bin', bx, frame.mh, bz, r.ang, 0.96, 0.96, 0.96, opts.binCol || [0.22, 0.24, 0.28]);
  }
}

/** Helper: emit a local-space horizontal surface quad anchored to ParcelFrame P(u, o). */
export function emitLocalQuad(frame, bld, u0, u1, o0, o1, yOff, col, tileIdx = 0, mode = 0, tileScale = 4.0, vStart = 0, vFixed = null) {
  if (u1 <= u0 + 0.03 || o1 <= o0 + 0.03) return;
  const p0 = frame.P(u0, o0);
  const p1 = frame.P(u1, o0);
  const p2 = frame.P(u1, o1);
  const p3 = frame.P(u0, o1);
  const uW = (u1 - u0) / tileScale;
  const vD = vFixed !== null ? vFixed : (o1 - o0) / tileScale;
  bld.addSiteQuad(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], frame.mh + yOff, uW, vD, col, tileIdx, mode, vStart);
}

/** Emit roadside Jakarta concrete gutter & cast-iron drain grate strip (`got`) + alternating black/white or yellow/black curb blocks. */
export function emitRoadsideDrainAndCurb(frame, bld, uStart, uEnd, apronD, curbCutU0, curbCutU1, curbStyle = 'bw') {
  if (apronD < 1.35 || uEnd - uStart < 2.2) return;
  const grateO0 = Math.max(0.4, apronD - 0.52);
  const grateO1 = apronD;
  // Cast-iron slotted drain grate along road boundary (tile 3, v in [0.78..0.98])
  emitLocalQuad(frame, bld, uStart, uEnd, grateO0, grateO1, 0.028, [0.82, 0.82, 0.80], 3, 0.3, 2.2, 0.78, 0.20);

  // Alternating Jakarta curb blocks outside vehicle curb cut (bw = black/white arterial, yw = yellow/black no-parking / Roxy!)
  const lightCol = curbStyle === 'yw' ? YELLOW_CURB : WHITE_LINE;
  const segW = 1.5;
  let idx = 0;
  for (let u = uStart; u < uEnd - 0.35; u += segW) {
    const u1 = Math.min(uEnd, u + segW);
    const um = (u + u1) * 0.5;
    if (curbCutU0 !== null && um > curbCutU0 && um < curbCutU1) { idx++; continue; }
    const col = (idx++ & 1) ? lightCol : DARK_CURB;
    emitLocalQuad(frame, bld, u, u1, grateO0 - 0.18, grateO0, 0.036, col, 0, 1, 1);
  }
}

/**
 * Layer 4 + 5 + 6 Commercial / Minimarket / Apotek / Bank / QSR / Bengkel Parcel Composer.
 * Produces cohesive forecourt aprons, curb cuts, living parking entry gates (Pos Parkir + Mesin Karcis
 * Mobil/Motor + Palang Parkir + Polisi Tidur), Pos Satpam guardhouses, concrete Jersey dividers,
 * Bilik ATM, covered moto shelters, painted car & angled moto bays, grounded street-edge pylons with
 * flush SignSockets, entrance bollards, and operational utility pockets coordinated via `pf.ledger`!
 */
export function emitCommercialParcel(frame, opts, bld) {
  if (!frame || frame.mh > 0.5) return;
  const {
    hs,
    brand = null,
    brandCol = [0.06, 0.34, 0.72],
    accentCol = [0.95, 0.78, 0.10],
    surfaceTile = 0, // 0=conblock, 1=concrete(bengkel/bank), 2=asphalt(QSR)
    doorU = frame.l * 0.5,
    wantPylon = true,
    wantAtm = false,
    wantBollards = true,
    wantAquaLpg = false,
    wantCrates = false,
    wantTires = false,
    wantCones = true,
    wantGuardBooth = false,
    wantParkingGate = false,
    wantMotoShelter = false,
    wantJerseyDividers = false,
    wantCafePatio = false,
    wantDenseMoto = false,
    skipRoadsideCurb = false,
    curbStyle = 'bw',
    maxDepth = 9.5,
    ctx: optsCtx = null,
  } = opts;

  const l = frame.l;
  const apronD = Math.min(maxDepth, Math.max(0, frame.frontClearM - 0.38));
  if (apronD < 1.25 || l < 3.2) return;

  const ef = ensureEdgeFrame(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);
  const ctx = optsCtx || frame.ctx || bld?.ctx || null;

  // Register entire commercial forecourt into `ctx.CUSTOM_STERILE_RECTS` so generic street furniture never clips inside!
  if (ctx) {
    const [fcx, fcz] = frame.P(l * 0.5, apronD * 0.5);
    registerParcelExclusion(ctx, fcx, fcz, l * 0.5 + 0.35, apronD * 0.5 + 0.35, frame.ang, 'commercial_apron');
  }

  const ySurf = 0.024;
  const surfTint = surfaceTile === 1 && wantTires ? [0.84, 0.82, 0.79] : [0.96, 0.96, 0.95];

  // 1) Layer 4 & 6 Paved Forecourt Apron (conblock / brushed concrete / asphalt)
  emitLocalQuad(frame, bld, 0.04, l - 0.04, 0.02, apronD, ySurf, surfTint, surfaceTile, 0, surfaceTile === 2 ? 5.0 : 3.8);
  if (apronD >= 4.2 && l >= 9.5) {
    const vergeTile = surfaceTile === 2 ? 4 : 5;
    const vergeCol = vergeTile === 4 ? [0.95, 0.96, 0.94] : [0.92, 0.90, 0.88];
    emitLocalQuad(frame, bld, 0.06, 0.91, 0.10, apronD - 0.65, ySurf + 0.004, vergeCol, vergeTile, 0, 2.4);
    emitLocalQuad(frame, bld, l - 0.91, l - 0.06, 0.10, apronD - 0.65, ySurf + 0.004, vergeCol, vergeTile, 0, 2.4);
  }

  // Reserve pedestrian approach corridor straight out from storefront entrance (strict 2.4m Door-Corridor Invariant!)
  const pedHalfW = Math.min(1.22, l * 0.24);
  emitLocalQuad(frame, bld, doorU - pedHalfW, doorU + pedHalfW, 0.04, Math.min(1.65, apronD - 0.4), 0.032, [0.76, 0.75, 0.72], 1, 0, 2.4);
  if (!ledger.hasKind('door_corridor')) {
    ledger.reserveForce(doorU - pedHalfW, doorU + pedHalfW, 0.0, Math.min(2.15, apronD - 0.35), 'door_corridor');
  }

  const inDoor = (u, hw) => Math.abs(u - doorU) < (pedHalfW + hw);
  const pylonOnRight = hs(301) < 0.55;
  const bKit = brand?.kit || '';

  // Solve curb cut + optional living Parking Entry Gate (Pos Parkir + Mesin Karcis Mobil/Motor + Palang Parkir + Polisi Tidur)
  const cutW = Math.min(l * 0.44, apronD >= 4.8 ? 4.6 : 3.2);
  let cutCenter = pylonOnRight ? Math.max(cutW * 0.5 + 0.3, l * 0.34) : Math.min(l - cutW * 0.5 - 0.3, l * 0.66);

  const isMinimarket = bKit === 'alfamart' || bKit === 'indomaret_std' || bKit === 'indomaret_pt';
  const isWideCommercialGate = wantParkingGate || (apronD >= 4.8 && l >= 11.5 && !wantCafePatio && !isMinimarket);
  let placedGateOrGuard = false;

  if (isWideCommercialGate && apronD >= 4.6 && l >= 10.2 && !ledger.hasKind('parking_gate')) {
    const laneWidth = Math.min(3.3, Math.max(2.75, cutW * 0.72));
    const hasMotoLane = l >= 13.5 && apronD >= 5.1;
    const hasHeightGantry = l >= 14.0 && apronD >= 5.5 && (surfaceTile === 2 || wantGuardBooth || wantParkingGate);
    const leftExt = hasMotoLane ? 2.15 : 1.05;
    const rightExt = 0.70 + laneWidth;
    const minUFr = -l * 0.5 + 0.40 + leftExt;
    const maxUFr = l * 0.5 - 0.40 - rightExt;
    if (maxUFr >= minUFr) {
      let gateUFr = ef.uOf(cutCenter) - (0.575 + laneWidth * 0.5);
      gateUFr = Math.max(minUFr, Math.min(maxUFr, gateUFr));
      const gateO = Math.max(2.35, Math.min(apronD - 1.98, apronD - 2.08));
      const gEdgeA = l * 0.5 + ef.signX * (gateUFr - leftExt);
      const gEdgeB = l * 0.5 + ef.signX * (gateUFr + rightExt);
      const gU0 = Math.min(gEdgeA, gEdgeB), gU1 = Math.max(gEdgeA, gEdgeB);
      if (ledger.tryReserve(gU0, gU1, gateO - 1.95, gateO + 1.85, 'parking_gate', 0.12)) {
        buildParkingGateAssembly(sink, ef, {
          u: gateUFr,
          o: gateO,
          laneWidth,
          hasMotoLane,
          hasBooth: true,
          hasHeightGantry,
          accentCol: brandCol,
        });
        // Snap vehicular curb cut directly onto the parking gate car lane!
        const laneMidFr = gateUFr + 0.575 + laneWidth * 0.5;
        cutCenter = Math.max(cutW * 0.5 + 0.25, Math.min(l - cutW * 0.5 - 0.25, l * 0.5 + ef.signX * laneMidFr));
        placedGateOrGuard = true;
        if (ctx) {
          const [gx, gz] = frame.P((gU0 + gU1) * 0.5, gateO);
          registerParcelExclusion(ctx, gx, gz, (gU1 - gU0) * 0.5 + 0.5, 2.25, frame.ang, 'parking_gate');
        }
      }
    }
  }

  // Fallback grounded Pos Satpam guardhouse on bank/clinic/showroom/commercial lots without full gate assembly
  if (!placedGateOrGuard && wantGuardBooth && apronD >= 4.0 && l >= 8.2 && !ledger.hasKind('guardhouse')) {
    const gbU = pylonOnRight ? Math.max(1.45, cutCenter - cutW * 0.5 - 1.25) : Math.min(l - 1.45, cutCenter + cutW * 0.5 + 1.25);
    const gbO = Math.max(1.95, apronD - 1.65);
    if (gbU > 1.25 && gbU < l - 1.25 && ledger.tryReserve(gbU - 1.35, gbU + 1.35, gbO - 1.25, gbO + 1.25, 'guardhouse', 0.15)) {
      buildGuardhousePost(sink, ef, { u: ef.uOf(gbU), o: gbO, trimCol: brandCol });
      placedGateOrGuard = true;
      if (ctx) {
        const [gx, gz] = frame.P(gbU, gbO);
        registerParcelExclusion(ctx, gx, gz, 1.8, 1.8, frame.ang, 'guardhouse');
      }
    }
  }

  // Reserve vehicular curb cut corridor + emit roadside drain grate and curb markings
  const cutU0 = cutCenter - cutW * 0.5;
  const cutU1 = cutCenter + cutW * 0.5;
  ledger.reserveForce(cutU0, cutU1, Math.max(1.9, apronD - 1.75), apronD, 'curb_cut');
  const drainO = (frame.roadClass >= 2 && frame.roadClass <= 5 && frame.frontClearM > 3.6)
    ? Math.min(apronD, Math.max(1.4, frame.frontClearM - 2.15))
    : apronD;
  if (!skipRoadsideCurb) {
    emitRoadsideDrainAndCurb(frame, bld, 0.04, l - 0.04, drainO, cutU0, cutU1, curbStyle);
  } else if (drainO >= 1.35) {
    // Emit slotted cast-iron drain grate cleanly along outer road edge when caller built 3D kanstin curbs
    emitLocalQuad(frame, bld, 0.04, l - 0.04, Math.max(0.4, drainO - 0.42), drainO, 0.028, [0.82, 0.82, 0.80], 3, 0.3, 2.2, 0.78, 0.20);
  }

  // 1c) Roadside Concrete Jersey Dividers or Steel Bollard Runs flanking driveway outside curb cut!
  const useJersey = wantJerseyDividers || placedGateOrGuard || surfaceTile === 2 || (apronD >= 4.8 && l >= 9.0);
  if ((useJersey || wantBollards) && apronD >= 2.8 && l >= 6.4) {
    const divO = apronD - 0.68;
    const divKind = useJersey ? 'jersey_divider' : 'bollard_run';
    const flankSpans = [
      [0.40, cutU0 - 0.38],
      [cutU1 + 0.38, l - 0.40],
    ];
    for (const [s0, s1] of flankSpans) {
      if (s1 - s0 < 1.85) continue;
      // Leave room for roadside pylon corner on the pylon side
      const a0 = (!pylonOnRight && wantPylon) ? Math.max(s0, 2.15) : s0;
      const a1 = (pylonOnRight && wantPylon) ? Math.min(s1, l - 2.15) : s1;
      if (a1 - a0 < 1.65) continue;
      if (ledger.tryReserve(a0, a1, divO - 0.36, divO + 0.36, 'divider', 0.10)) {
        const [fu0, fu1] = uRangeToFrame(ef, a0, a1);
        buildPerimeterWallAndDivider(sink, ef, { u0: fu0, u1: fu1, o: divO, kind: divKind });
      }
    }
  }

  // 2) Entrance protective bollards flanking pedestrian corridor (banks, apotek, modern minimarkets)
  if (wantBollards && apronD >= 2.4 && l >= 5.2) {
    const bolO = Math.min(1.75, apronD - 0.85);
    for (const sd of [-1, 1]) {
      const bu = doorU + sd * (pedHalfW + 0.28);
      if (bu > 0.45 && bu < l - 0.45 && ledger.tryReserve(bu - 0.22, bu + 0.22, bolO - 0.22, bolO + 0.22, 'bollard', 0.08)) {
        const [bx, bz] = frame.P(bu, bolO);
        bld.addPrim('bollard', bx, frame.mh, bz, frame.ang, 1, 1, 1, [0.76, 0.78, 0.82]);
      }
    }
  }

  // 3) Dedicated Standalone Glass ATM Enclosure (`Bilik ATM` via `buildAtmShelter` on grounded -0.15m plinth!)
  // Frame opposite the roadside pylon by default so ATM cubicle and brand pylon balance the frontage cleanly!
  if (wantAtm && apronD >= 2.35 && l >= 6.8 && !ledger.hasKind('atm_shelter')) {
    const prefAtmU = pylonOnRight ? Math.max(1.25, l * 0.16) : Math.min(l - 1.25, l * 0.84);
    const atmO = 1.02;
    let atmU = null;
    if (prefAtmU > 0.95 && prefAtmU < l - 0.95 && ledger.isFree(prefAtmU - 0.95, prefAtmU + 0.95, 0.15, atmO + 0.95, 0.15)) {
      atmU = prefAtmU;
    } else {
      atmU = ledger.findFreeSlotU(1.90, 0.15, atmO + 0.95, 0.45, l - 0.45, 0.65, 0.16);
    }
    if (atmU !== null && ledger.tryReserve(atmU - 0.95, atmU + 0.95, 0.15, atmO + 0.95, 'atm_shelter', 0.12)) {
      buildAtmShelter(sink, ef, { u: ef.uOf(atmU), o: atmO, bankCol: brandCol });
    }
  }

  // 4) Grounded Branded 3D Street Pylon at road boundary corner (exact flush SignSockets — ZERO air gap!)
  if (wantPylon && apronD >= 2.35 && l >= 4.4 && !ledger.hasKind('pylon')) {
    const prefPyU = pylonOnRight ? l - 0.98 : 0.98;
    const altPyU = pylonOnRight ? 0.98 : l - 0.98;
    const pyO = Math.max(1.55, apronD - 1.05);
    const tryPyU = [prefPyU, altPyU];
    let pyU = null;
    for (const cand of tryPyU) {
      if (cand > 0.55 && cand < l - 0.55 && ledger.isFree(cand - 0.78, cand + 0.78, pyO - 0.78, pyO + 0.78, 0.08)) {
        pyU = cand;
        break;
      }
    }
    if (pyU === null) {
      pyU = ledger.findFreeSlotU(1.56, pyO - 0.78, pyO + 0.78, 0.55, l - 0.55, 0.55, 0.08);
    }
    if (pyU !== null && ledger.tryReserve(pyU - 0.78, pyU + 0.78, pyO - 0.78, pyO + 0.78, 'pylon', 0.08)) {
      const pyFrame = makePerpPylonFrame(frame, pyU, pyO);
      const [px, pz] = frame.P(pyU, pyO);
      const emitFlushSigns = (sock, bid) => {
        if (!sock || !Number.isFinite(bid)) return;
        bld.addBrandSign(sock.front.x, sock.front.y, sock.front.z, sock.front.ang, sock.sw, sock.sh, bid);
        bld.addBrandSign(sock.back.x, sock.back.y, sock.back.z, sock.back.ang, sock.sw, sock.sh, bid);
      };

      if (bKit === 'alfamart') {
        // Alfamart: grounded cantilevered red-yellow pole + diagonal gusset brace (`cantilever_pole`) + flush 2.00:1 lightbox (id: 41)!
        const sock = buildGroundedPylon(sink, pyFrame, {
          u: 0, o: 0, height: 4.75, style: 'cantilever_pole',
          poleCol: [0.85, 0.12, 0.14], accentCol: [0.96, 0.80, 0.10], cabinetCol: [0.86, 0.14, 0.14],
          boxW: 1.80, boxH: 1.04, boxD: 0.24,
        });
        emitFlushSigns(sock, 41);
      } else if (bKit === 'indomaret_std' || bKit === 'indomaret_pt') {
        // Indomaret: solid symmetrical twin-rail monolith totem (`twin_monolith`) — exact 2.00:1 lightbox bezel!
        const sock = buildGroundedPylon(sink, pyFrame, {
          u: 0, o: 0, height: 4.65, style: 'twin_monolith',
          poleCol: [0.06, 0.34, 0.72], accentCol: [0.95, 0.78, 0.10], cabinetCol: [0.96, 0.96, 0.94],
          boxW: 1.84, boxH: 1.02, boxD: 0.24,
        });
        emitFlushSigns(sock, 42);
      } else if (bKit === 'mcdonalds') {
        // McDonald's: tall crimson/gold twin-monolith totem + flush 2.00:1 McCafé/24 JAM lightbox (id: 43) + grounded 3D Golden Arches crown!
        const pyH = apronD >= 4.8 ? 5.6 : 4.6;
        const sock = buildGroundedPylon(sink, pyFrame, {
          u: 0, o: 0, height: pyH, style: 'twin_monolith',
          poleCol: [0.78, 0.08, 0.14], accentCol: [0.98, 0.78, 0.12], cabinetCol: [0.16, 0.20, 0.18],
          boxW: 1.72, boxH: 0.98, boxD: 0.26,
        });
        emitFlushSigns(sock, 43);
        bld.addPrim('archM3d', px, sock.topY - 0.04, pz, pyFrame.rotY, 1.56, 1.38, 0.95, [1, 1, 1]);
      } else if (bKit === 'starbucks') {
        // Starbucks: emerald twin-monolith totem + flush 2.00:1 signage (id: 40) + grounded 3D glowing Siren disc crown!
        const pyH = apronD >= 4.8 ? 4.9 : 4.1;
        const sock = buildGroundedPylon(sink, pyFrame, {
          u: 0, o: 0, height: pyH, style: 'twin_monolith',
          poleCol: [0.00, 0.38, 0.25], accentCol: [0.54, 0.36, 0.20], cabinetCol: [0.14, 0.17, 0.16],
          boxW: 1.66, boxH: 0.94, boxD: 0.24,
        });
        emitFlushSigns(sock, 40);
        bld.addPrim('sirenDisc', px, sock.topY - 0.04, pz, pyFrame.rotY, 1.18, 1.18, 0.92, [1, 1, 1]);
      } else {
        // Branded corporate totem with real double-sided flush 2.00:1 SignSocket faces (KFC, HokBen, BK, Banks, Apotek, Toyota, AHASS, cafes!)
        const isMonolith = surfaceTile >= 1 || bKit === 'bank_branch' || bKit === 'kfc' || bKit === 'hokben' || bKit === 'burger_king' || bKit === 'automotive_showroom';
        const pyH = apronD >= 5.0 ? 4.8 : 3.9;
        const sock = buildGroundedPylon(sink, pyFrame, {
          u: 0, o: 0, height: pyH, style: isMonolith ? 'twin_monolith' : 'slender_totem',
          poleCol: brandCol, accentCol, cabinetCol: [0.96, 0.96, 0.94],
          boxW: isMonolith ? 1.64 : 1.50, boxH: isMonolith ? 0.94 : 0.86, boxD: 0.24,
        });
        if (brand && Number.isFinite(brand.id)) emitFlushSigns(sock, brand.id);
      }
    }
  }

  // 5) Covered Motorcycle Parking Shelter (`Kanopi Parkir Motor`) on deep / wide / Indomaret / Mie Gacoan lots!
  const doMotoShelter = wantMotoShelter
    || (wantDenseMoto && apronD >= 4.2 && l >= 8.5)
    || ((bKit === 'indomaret_std' || bKit === 'indomaret_pt') && apronD >= 4.2 && l >= 9.0)
    || (apronD >= 4.8 && l >= 12.0 && !wantCafePatio);

  let placedMotoShelter = false;
  if (doMotoShelter && !ledger.hasKind('moto_shelter')) {
    const shD = 2.10;
    const tryWidths = [Math.min(4.8, Math.max(3.6, l * 0.30)), 3.4];
    const tryOs = [
      Math.min(apronD - 1.55, Math.max(2.35, apronD * 0.52)),
      Math.max(2.15, Math.min(apronD - 1.45, 3.25)),
    ];
    outerShelter: for (const shW of tryWidths) {
      for (const shO of tryOs) {
        if (shO - shD * 0.52 < 0.35 || shO + shD * 0.52 > apronD - 0.35) continue;
        const slotU = ledger.findFreeSlotU(shW, shO - shD * 0.52, shO + shD * 0.52, 0.45, l - 0.45, 0.55, 0.16);
        if (slotU !== null && ledger.tryReserve(slotU - shW * 0.5, slotU + shW * 0.5, shO - shD * 0.52, shO + shD * 0.52, 'moto_shelter', 0.12)) {
          buildMotoShelterBay(sink, ef, {
            uCenter: ef.uOf(slotU),
            o: shO,
            width: shW,
            depth: shD,
            steelCol: [0.22, 0.24, 0.28],
            roofCol: bKit === 'indomaret_std' || bKit === 'indomaret_pt' ? [0.16, 0.40, 0.72] : [0.54, 0.58, 0.62],
          });
          // Park scooters neatly under the covered shelter roof!
          const nClusters = shW >= 4.2 ? 2 : 1;
          for (let mc = 0; mc < nClusters; mc++) {
            const mu = nClusters === 2 ? slotU + (mc === 0 ? -1.05 : 1.05) : slotU;
            const [mx, mz] = frame.P(mu, shO + 0.10);
            bld.addPrim('motoPark', mx, frame.mh, mz, frame.ang + 0.14 + (hs(375 + mc) - 0.5) * 0.16, 0.94, 0.94, 0.94, [1, 1, 1]);
          }
          placedMotoShelter = true;
          break outerShelter;
        }
      }
    }
  }

  // 6) Car Parking Bays (ONLY when apronD >= 5.0m and wide enough, checked strictly against `pf.ledger`!)
  let carZoneEndU = 0;
  if (apronD >= 5.0 && l >= 7.8) {
    const bayW = 2.45;
    const bayO0 = Math.min(apronD - 4.75, 1.85);
    const bayO1 = bayO0 + 4.25;
    const maxBays = Math.min(4, Math.floor((l - 1.2) / bayW));
    const ignoreCut = new Set(['curb_cut']);
    let placedCars = 0;
    for (let bi = 0; bi < maxBays; bi++) {
      const bu = 0.65 + (bi + 0.5) * bayW;
      if (bu + bayW * 0.5 > l - 0.45) break;
      if (apronD < 6.4 && inDoor(bu, bayW * 0.44)) continue;
      if (!ledger.tryReserve(bu - bayW * 0.5, bu + bayW * 0.5, bayO0, bayO1, 'car_bay', 0.12, ignoreCut)) continue;
      // Crisp white painted parking stall divider lines
      emitLocalQuad(frame, bld, bu - bayW * 0.5, bu - bayW * 0.5 + 0.09, bayO0, bayO1, 0.034, WHITE_LINE, 0, 1, 1);
      emitLocalQuad(frame, bld, bu + bayW * 0.5 - 0.09, bu + bayW * 0.5, bayO0, bayO1, 0.034, WHITE_LINE, 0, 1, 1);
      // Precast concrete yellow-black wheel stop near building edge of stall
      const [wsx, wsz] = frame.P(bu, bayO0 + 0.42);
      bld.addPrim('wheelStop', wsx, frame.mh, wsz, frame.ang, 1, 1, 1, [1, 1, 1]);
      // Populate 40..62% of stalls with realistic Jakarta compact cars/MPVs!
      const ch = hs(320 + bi * 13);
      if (ch < 0.62) {
        const [cx, cz] = frame.P(bu, (bayO0 + bayO1) * 0.5 + 0.12);
        const carCol = CAR_FLEET[Math.floor(hs(340 + bi * 7) * CAR_FLEET.length)];
        const yawFlip = hs(355 + bi) < 0.58 ? 0 : Math.PI;
        bld.addPrim('parkedCar', cx, frame.mh, cz, frame.ang + yawFlip + (hs(360 + bi) - 0.5) * 0.07, 0.94, 0.94, 0.94, carCol);
        placedCars++;
      }
      carZoneEndU = bu + bayW * 0.5;
    }
    if (placedCars > 0 && cutCenter > 1.2 && cutCenter < l - 1.2) {
      emitLocalQuad(frame, bld, cutCenter - 0.12, cutCenter + 0.12, apronD - 1.35, apronD - 0.55, 0.035, WHITE_LINE, 0, 1, 1);
    }
  }

  // 7) Dedicated Angled Motorcycle Parking Cluster (when no covered shelter placed, or extra ojol slots for Mie Gacoan!)
  if (apronD >= 2.25 && (!placedMotoShelter || wantDenseMoto)) {
    const motoO = apronD >= 5.2 ? Math.min(1.55, apronD - 3.6) : Math.min(apronD - 0.95, 2.05);
    const motoFlankU = pylonOnRight ? Math.min(l - 1.65, Math.max(1.25, carZoneEndU + 0.8)) : Math.max(1.45, l * 0.22);
    const tryUs = wantDenseMoto ? [l * 0.20, l * 0.42, l * 0.76, l * 0.86] : [motoFlankU, l * 0.24, l * 0.76];
    const maxMoto = wantDenseMoto ? 2 : 1;
    let motoPlaced = 0;
    for (let ti = 0; ti < tryUs.length && motoPlaced < maxMoto; ti++) {
      const mu = tryUs[ti];
      if (mu < 1.05 || mu > l - 1.05 || inDoor(mu, 0.85)) continue;
      if (!ledger.tryReserve(mu - 1.05, mu + 1.05, motoO - 0.82, motoO + 0.82, 'moto_bay', 0.12)) continue;
      emitLocalQuad(frame, bld, mu - 1.05, mu + 1.05, motoO - 0.72, motoO - 0.65, 0.034, WHITE_LINE, 0, 1, 1);
      const [mx, mz] = frame.P(mu, motoO);
      bld.addPrim('motoPark', mx, frame.mh, mz, frame.ang + 0.28 + (hs(372 + ti) - 0.5) * 0.22, 0.96, 0.96, 0.96, [1, 1, 1]);
      motoPlaced++;
    }
  }

  // 7b) Specialty Cafe / Bakery Outdoor Courtyard Accent (strictly verified against `pf.ledger`!)
  if (wantCafePatio && apronD >= 2.75 && l >= 6.4) {
    const patioO = Math.min(2.15, apronD - 0.85);
    for (const sd of [-1, 1]) {
      const pu = doorU + sd * (pedHalfW + 1.15);
      if (pu > 0.85 && pu < l - 0.85 && ledger.tryReserve(pu - 0.75, pu + 0.75, patioO - 0.75, patioO + 0.75, 'patio_prop', 0.12)) {
        const [px, pz] = frame.P(pu, patioO);
        bld.addPrim(sd < 0 ? 'palmPot' : 'bistro', px, frame.mh, pz, frame.ang, 0.92, 0.95, 0.92, sd < 0 ? [1, 1, 1] : [0.24, 0.22, 0.20]);
      }
    }
  }

  // 8) Layer 5 Operational Service & Utility Flank (Aqua/LPG stack, crates, tire rack, traffic cone, PLN meter)
  const svcU = pylonOnRight ? 0.68 : l - 0.68;
  if (svcU > 0.35 && svcU < l - 0.35 && !inDoor(svcU, 0.55)) {
    const [pmX, pmZ] = frame.P(svcU, 0.04);
    bld.addPrim('plnMeter', pmX, frame.mh + 1.38, pmZ, frame.ang, 1, 1, 1, [1, 1, 1]);
    const propU = svcU + (pylonOnRight ? 0.50 : -0.50);
    if (wantTires && apronD >= 1.8 && ledger.tryReserve(propU - 0.70, propU + 0.70, 0.45, 1.55, 'service_prop', 0.10)) {
      const [tx, tz] = frame.P(propU, Math.min(1.15, apronD - 0.7));
      bld.addPrim('tireRack', tx, frame.mh, tz, frame.ang, 0.95, 0.95, 0.95, brandCol);
    } else if (wantAquaLpg && apronD >= 1.6 && ledger.tryReserve(propU - 0.62, propU + 0.62, 0.30, 1.25, 'service_prop', 0.10)) {
      const [ax, az] = frame.P(propU, Math.min(0.75, apronD - 0.65));
      bld.addPrim('aquaLpgStack', ax, frame.mh, az, frame.ang, 0.92, 0.92, 0.92, [1, 1, 1]);
    } else if (wantCrates && apronD >= 1.6 && ledger.tryReserve(propU - 0.60, propU + 0.60, 0.30, 1.25, 'service_prop', 0.10)) {
      const [cx, cz] = frame.P(propU, Math.min(0.75, apronD - 0.65));
      bld.addPrim('crateRack', cx, frame.mh, cz, frame.ang, 0.95, 0.95, 0.95, accentCol);
    }
  }
  if (wantCones && apronD >= 2.2 && cutCenter > 0.8 && cutCenter < l - 0.8) {
    const cnU = Math.min(l - 0.45, cutCenter + cutW * 0.45);
    const cnO = Math.max(1.2, apronD - 0.72);
    if (ledger.tryReserve(cnU - 0.25, cnU + 0.25, cnO - 0.25, cnO + 0.25, 'cone', 0.06)) {
      const [cnx, cnz] = frame.P(cnU, cnO);
      bld.addPrim('cone', cnx, frame.mh, cnz, frame.ang, 1, 1, 1, [1, 1, 1]);
    }
  }
}

/**
 * Layer 4 + 6 Continuous Ruko Strip Apron (shared conblock/concrete paving + 3D curb cuts +
 * deep-strip shared Parking Entry Gate / Pos Satpam + Jersey curb dividers + covered moto bay).
 */
export function emitRukoStripParcel(frame, hs, bld, regOpts = null) {
  if (!frame || frame.mh > 0.5) return;
  const apronD = Math.min(7.2, Math.max(0, frame.frontClearM - 0.36));
  if (apronD < 1.05 || frame.l < 3.0) return;

  const ef = ensureEdgeFrame(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);
  const ctx = regOpts?.ctx || frame.ctx || bld?.ctx || null;

  if (ctx && apronD >= 2.2) {
    const [fcx, fcz] = frame.P(frame.l * 0.5, apronD * 0.5);
    registerParcelExclusion(ctx, fcx, fcz, frame.l * 0.5 + 0.3, apronD * 0.5 + 0.3, frame.ang, 'ruko_strip');
  }

  const dist = regOpts?.district || '';
  const isUpscaleDist = dist === 'menteng_elite' || dist === 'kebayoran_senopati' || dist === 'kebayoran_elite' || dist === 'patra_kuningan';
  const isWholesaleDist = dist === 'tanah_abang_kampung' || dist === 'pasar_baru_senen';
  const surfTile = regOpts?.surfaceTile ?? (isWholesaleDist ? 1 : 0);
  const curbStyle = regOpts?.curbStyle ?? (isWholesaleDist ? 'yw' : 'bw');
  const wear = regOpts?.weathering ?? (isUpscaleDist ? 0.16 : isWholesaleDist ? 0.58 : 0.34);
  const pMoto = regOpts?.pMoto ?? (isWholesaleDist ? 0.72 : isUpscaleDist ? 0.24 : 0.42);
  const tint = [0.97 - wear * 0.14, 0.96 - wear * 0.14, 0.94 - wear * 0.15];

  // Shared paving apron across entire ruko row frontage
  emitLocalQuad(frame, bld, 0.02, frame.l - 0.02, 0.02, apronD, 0.022, tint, surfTile, 0, 3.6);

  // Determine vehicular curb cut span (aligned to gate if deep ruko complex!)
  let cutU0 = frame.l * 0.25;
  let cutU1 = frame.l * 0.75;
  const isDeepStrip = apronD >= 4.5 && frame.l >= 12.0;

  // Shared Ruko Complex Parking Entry Gate (`hasMotoLane: true`) OR Pos Satpam + Jersey Dividers + Covered Moto Shelter!
  let placedClusterGate = false;
  if (isDeepStrip && apronD >= 4.7 && frame.l >= 12.5 && !ledger.hasKind('parking_gate')) {
    const laneWidth = 3.1;
    const hasMotoLane = frame.l >= 14.5;
    const leftExt = hasMotoLane ? 2.15 : 1.05;
    const rightExt = 0.70 + laneWidth;
    const minUFr = -frame.l * 0.5 + 0.45 + leftExt;
    const maxUFr = frame.l * 0.5 - 0.45 - rightExt;
    if (maxUFr >= minUFr) {
      // Position shared entry gate cleanly near one flank so the remaining frontage hosts car bays + moto shelter
      const gateSide = hs(402) < 0.5 ? -1 : 1;
      const gateUFr = gateSide < 0 ? minUFr + 0.35 : maxUFr - 0.35;
      const gateO = Math.max(2.35, Math.min(apronD - 1.98, apronD - 2.05));
      const gEdgeA = frame.l * 0.5 + ef.signX * (gateUFr - leftExt);
      const gEdgeB = frame.l * 0.5 + ef.signX * (gateUFr + rightExt);
      const gU0 = Math.min(gEdgeA, gEdgeB), gU1 = Math.max(gEdgeA, gEdgeB);
      if (ledger.tryReserve(gU0, gU1, gateO - 1.95, gateO + 1.85, 'parking_gate', 0.12)) {
        buildParkingGateAssembly(sink, ef, {
          u: gateUFr,
          o: gateO,
          laneWidth,
          hasMotoLane,
          hasBooth: true,
          hasHeightGantry: false,
          accentCol: [0.12, 0.42, 0.78],
        });
        const laneMidFr = gateUFr + 0.575 + laneWidth * 0.5;
        const cutMid = frame.l * 0.5 + ef.signX * laneMidFr;
        cutU0 = Math.max(0.4, cutMid - 2.4);
        cutU1 = Math.min(frame.l - 0.4, cutMid + 2.4);
        placedClusterGate = true;
        if (ctx) {
          const [gx, gz] = frame.P((gU0 + gU1) * 0.5, gateO);
          registerParcelExclusion(ctx, gx, gz, (gU1 - gU0) * 0.5 + 0.5, 2.2, frame.ang, 'ruko_parking_gate');
        }
      }
    }
  } else if (isDeepStrip && !ledger.hasKind('guardhouse')) {
    const gbU = hs(403) < 0.5 ? 1.65 : frame.l - 1.65;
    const gbO = Math.max(2.0, apronD - 1.65);
    if (ledger.tryReserve(gbU - 1.35, gbU + 1.35, gbO - 1.25, gbO + 1.25, 'guardhouse', 0.15)) {
      buildGuardhousePost(sink, ef, { u: ef.uOf(gbU), o: gbO, trimCol: [0.16, 0.34, 0.58] });
      cutU0 = gbU < frame.l * 0.5 ? gbU + 1.6 : 1.4;
      cutU1 = Math.min(frame.l - 1.4, cutU0 + 4.4);
      if (ctx) {
        const [gx, gz] = frame.P(gbU, gbO);
        registerParcelExclusion(ctx, gx, gz, 1.8, 1.8, frame.ang, 'ruko_guardhouse');
      }
    }
  }

  // Drain grate + 3D depressed vehicular curb cuts / Jersey curb dividers on deep ruko strips
  if (apronD >= 1.65) {
    emitRoadsideDrainAndCurb(frame, bld, 0.02, frame.l - 0.02, apronD, cutU0, cutU1, curbStyle);
    if (apronD >= 3.2 && frame.l >= 7.5) {
      const divO = apronD - 0.62;
      const divKind = isDeepStrip ? 'jersey_divider' : 'bollard_run';
      for (const [s0, s1] of [[0.35, cutU0 - 0.30], [cutU1 + 0.30, frame.l - 0.35]]) {
        if (s1 - s0 < 1.8) continue;
        if (ledger.tryReserve(s0, s1, divO - 0.34, divO + 0.34, 'divider', 0.08)) {
          const [fu0, fu1] = uRangeToFrame(ef, s0, s1);
          buildPerimeterWallAndDivider(sink, ef, { u0: fu0, u1: fu1, o: divO, kind: divKind });
        }
      }
    }
  }

  // PLN electric meter box mounted on left party wall column
  const [pmX, pmZ] = frame.P(0.28, 0.06);
  bld.addPrim('plnMeter', pmX, frame.mh + 1.42, pmZ, frame.ang, 1, 1, 1, [1, 1, 1]);

  // Shared covered motorcycle parking shelter on deep ruko strips (`apronD >= 4.5 && l >= 12`)
  let placedRukoMotoShelter = false;
  if (isDeepStrip && !ledger.hasKind('moto_shelter')) {
    const shW = Math.min(4.8, Math.max(3.6, frame.l * 0.28));
    const shO = Math.min(apronD - 1.55, 2.65);
    const slotU = ledger.findFreeSlotU(shW, shO - 1.15, shO + 1.15, 0.55, frame.l - 0.55, 0.70, 0.22);
    if (slotU !== null && ledger.tryReserve(slotU - shW * 0.5, slotU + shW * 0.5, shO - 1.15, shO + 1.15, 'moto_shelter', 0.14)) {
      buildMotoShelterBay(sink, ef, { uCenter: ef.uOf(slotU), o: shO, width: shW, depth: 2.15 });
      const [mx, mz] = frame.P(slotU, shO + 0.10);
      bld.addPrim('motoPark', mx, frame.mh, mz, frame.ang + 0.16, 0.94, 0.94, 0.94, [1, 1, 1]);
      placedRukoMotoShelter = true;
    }
  }

  // Boulevard ruko complex (apronD >= 5.1m): add painted car bays + parked MPVs cleanly in free ledger slots
  if (apronD >= 5.1 && frame.l >= 6.0) {
    const bayW = 2.6;
    const nB = Math.min(4, Math.floor((frame.l - 0.6) / bayW));
    const o0 = apronD - 4.45, o1 = apronD - 0.65;
    for (let bi = 0; bi < nB; bi++) {
      const bu = 0.45 + (bi + 0.5) * bayW;
      if (!ledger.tryReserve(bu - bayW * 0.5, bu + bayW * 0.5, o0, o1, 'car_bay', 0.12)) continue;
      emitLocalQuad(frame, bld, bu - bayW * 0.5, bu - bayW * 0.5 + 0.08, o0, o1, 0.032, WHITE_LINE, 0, 1, 1);
      if (hs(410 + bi * 11) < 0.56) {
        const [cx, cz] = frame.P(bu, (o0 + o1) * 0.5);
        const carCol = CAR_FLEET[Math.floor(hs(425 + bi * 9) * CAR_FLEET.length)];
        bld.addPrim('parkedCar', cx, frame.mh, cz, frame.ang + (hs(433 + bi) < 0.5 ? 0 : Math.PI), 0.92, 0.92, 0.92, carCol);
      }
    }
  } else if (!placedRukoMotoShelter && apronD >= 2.35 && frame.l >= 5.0 && pMoto && hs(445) < pMoto) {
    // High-density angled scooter bays along student/arterial Kyai Tapa ruko aprons
    const nM = Math.min(3, Math.max(1, Math.floor(frame.l / 5.2)));
    for (let mi = 0; mi < nM; mi++) {
      const mu = 1.6 + (frame.l - 3.2) * (nM === 1 ? 0.5 : mi / (nM - 1));
      const mO = Math.min(apronD - 0.85, 2.2);
      if (!ledger.tryReserve(mu - 1.0, mu + 1.0, mO - 0.8, mO + 0.8, 'moto_bay', 0.10)) continue;
      const [mx, mz] = frame.P(mu, mO);
      bld.addPrim('motoPark', mx, frame.mh, mz, frame.ang + 0.24 + (hs(450 + mi) - 0.5) * 0.22, 0.94, 0.94, 0.94, [1, 1, 1]);
    }
  }
}

/**
 * Layer 4 + 5 + 6 House Parcel Composer (Perumahan/Rumah Tinggal vs Kampung Gang).
 */
export function emitHouseParcel(frame, opts, bld) {
  if (!frame || frame.mh > 0.5) return;
  const { isKampung, resTier = isKampung ? 'kampung_gang' : 'middle_class', arch, hasCar, houseW, carW, pdUsed, cdUsed, hs, DARK, WHITE } = opts;
  const l = frame.l;
  const apronD = Math.min(resTier === 'elite_villa' ? 9.6 : 8.2, Math.max(0, frame.frontClearM - 0.36));
  if (apronD < 0.55 || l < 2.4) return;

  if (isKampung || resTier === 'kampung_gang') {
    // TIER 1 — KAMPUNG PADAT / GANG SEMPIT:
    // Tight weathered raw-concrete gang apron + open U-ditch drain grate + PLN meter + parallel scooters + blue bin (ZERO carports!)
    const kd = Math.min(1.65, apronD);
    emitLocalQuad(frame, bld, 0.04, l - 0.04, 0.02, kd, 0.022, [0.84, 0.83, 0.80], 1, 0, 3.0);
    if (kd >= 0.85) {
      emitLocalQuad(frame, bld, 0.04, l - 0.04, kd - 0.34, kd, 0.028, [0.76, 0.76, 0.74], 3, 0.3, 2.0, 0.78, 0.20);
    }
    if (hs(501) < 0.72) {
      const [px, pz] = frame.P(0.28, 0.04);
      bld.addPrim('plnMeter', px, frame.mh + 1.35, pz, frame.ang, 0.92, 0.92, 0.92, [1, 1, 1]);
    }
    if (apronD >= 1.30 && hs(504) < 0.52 && l >= 3.0) {
      const [mx, mz] = frame.P(l * 0.74, Math.min(0.88, apronD - 0.42));
      const mCol = MOTO_COLS[Math.floor(hs(506) * MOTO_COLS.length)];
      bld.addPrim('motoSingle', mx, frame.mh, mz, frame.ang + Math.PI * 0.5 + (hs(507) - 0.5) * 0.25, 0.95, 0.95, 0.95, mCol);
    }
    if (apronD >= 1.45 && hs(510) < 0.28) {
      const [bx, bz] = frame.P(l * 0.16, Math.min(0.74, apronD - 0.52));
      bld.addPrim(hs(511) < 0.55 ? 'bin' : 'aquaLpgStack', bx, frame.mh, bz, frame.ang, 0.86, 0.86, 0.86, [0.16, 0.46, 0.76]);
    }
    return;
  }

  if (resTier === 'elite_villa') {
    // TIER 3 — RUMAH MEWAH ELIT / VILA MENTENG, KEBAYORAN BARU & PATRA KUNINGAN:
    // Stamped dark granite/basalt estate driveway + tall automated timber/iron gate + dual-car estate parking
    // + manicured emerald front lawn + stepped granite walkway + reflecting water pond + royal palms + security booth!
    const yardD = Math.min(8.6, apronD);
    const carStartU = hasCar ? houseW : l;
    const gateO = Math.min(yardD - 0.75, Math.max(pdUsed, cdUsed) + 1.85);
    const LUX_CARS = [[0.14, 0.15, 0.17], [0.93, 0.93, 0.91], [0.74, 0.76, 0.79], [0.18, 0.24, 0.34]];

    if (hasCar && carW >= 2.6) {
      // Stamped dark basalt/granite estate driveway paving (tile 3, v in [0..0.72])
      emitLocalQuad(frame, bld, carStartU, l - 0.06, 0.02, yardD, 0.026, [0.92, 0.92, 0.90], 3, 0.3, 3.6, 0.0, 0.72);
      // Tall 1.88m automated estate compound gate matching the 1.92m solid boundary wall!
      if (yardD > cdUsed + 1.45) {
        const gateCol = (arch === 'neoklasik' || arch === 'american') ? [0.18, 0.19, 0.21] : [0.46, 0.30, 0.18];
        const [gx, gz] = frame.P(carStartU + carW * 0.5, gateO);
        bld.addPrim('gateSlider', gx, frame.mh, gz, frame.ang, carW - 0.42, 1.88, 1.0, gateCol);
      }
      // Dual luxury sedan/SUV estate parking inside wide driveways!
      if (cdUsed >= 2.15 && hs(520) < 0.62) {
        const nCars = (carW >= 5.2 && hs(521) < 0.68) ? 2 : 1;
        for (let ci = 0; ci < nCars; ci++) {
          const cu = nCars === 2 ? carStartU + carW * (ci === 0 ? 0.28 : 0.72) : carStartU + carW * 0.5;
          const [cx, cz] = frame.P(cu, Math.min(cdUsed * 0.68, gateO - 1.25));
          const carCol = LUX_CARS[Math.floor(hs(522 + ci * 7) * LUX_CARS.length)];
          bld.addPrim('parkedCar', cx, frame.mh, cz, frame.ang + (hs(523 + ci) < 0.5 ? 0 : Math.PI), 0.96, 0.96, 0.96, carCol);
        }
      }
    }

    // Manicured emerald estate front garden + stepped granite walkway + reflecting water strip + royal palms!
    const houseSpan = hasCar ? houseW : l;
    if (yardD >= 1.8 && houseSpan >= 4.0) {
      const gardenO0 = Math.max(0.25, pdUsed + 0.18);
      const gardenO1 = Math.min(gateO - 0.16, yardD - 0.60);
      if (gardenO1 > gardenO0 + 0.70) {
        emitLocalQuad(frame, bld, 0.14, houseSpan - 0.14, gardenO0, gardenO1, 0.023, [0.96, 0.96, 0.94], 4, 0, 2.6);
        emitLocalQuad(frame, bld, 0.14, houseSpan - 0.14, gardenO0, Math.min(gardenO1, gardenO0 + 0.45), 0.025, [0.94, 0.92, 0.90], 5, 0, 2.2);
        const walkU = houseSpan * 0.5;
        emitLocalQuad(frame, bld, walkU - 0.85, walkU + 0.85, gardenO0 - 0.05, yardD, 0.029, [0.88, 0.86, 0.82], 3, 0.3, 2.8, 0.0, 0.72);
        // Formal reflecting koi water basin in deep Menteng/Kebayoran setbacks!
        const hasPond = gardenO1 - gardenO0 >= 1.7 && houseSpan >= 6.8 && hs(526) < 0.52;
        if (hasPond) {
          const pw0 = Math.max(0.55, walkU - 2.65), pw1 = walkU - 1.10;
          if (pw1 > pw0 + 0.85) {
            emitLocalQuad(frame, bld, pw0 - 0.14, pw1 + 0.14, gardenO0 + 0.25, gardenO1 - 0.25, 0.028, [0.84, 0.81, 0.74], 0, 1, 1);
            emitLocalQuad(frame, bld, pw0, pw1, gardenO0 + 0.39, gardenO1 - 0.39, 0.032, [0.14, 0.36, 0.46], 0, 1, 1);
          }
        }
        // Flanking royal palms inside estate front garden (offset cleanly outside reflecting basin!)
        for (const sd of [-1, 1]) {
          const pu = hasPond && sd < 0
            ? Math.max(0.65, walkU - 3.35)
            : Math.max(0.95, Math.min(houseSpan - 0.95, walkU + sd * Math.min(3.2, houseSpan * 0.36)));
          const po = hasPond && sd < 0 ? gardenO0 + 0.36 : (gardenO0 + gardenO1) * 0.5;
          const [px, pz] = frame.P(pu, po);
          bld.addPrim('palmPot', px, frame.mh, pz, frame.ang + sd * 0.4, 1.08, 1.24, 1.08, [1, 1, 1]);
        }
      } else {
        emitLocalQuad(frame, bld, 0.08, houseSpan - 0.08, 0.02, yardD, 0.024, [0.90, 0.89, 0.86], 3, 0.3, 3.6, 0.0, 0.72);
      }
    }

    // Dedicated private estate security post (`pos satpam`) tucked inside gate flank on wide luxury mansions!
    if (l >= 12.2 && yardD >= 4.4 && hasCar && gateO >= 2.6 && hs(528) < 0.64) {
      const [gx, gz] = frame.P(Math.max(1.15, carStartU - 1.15), Math.max(1.4, gateO - 1.05));
      bld.addPrim('guardBooth', gx, frame.mh, gz, frame.ang, 0.92, 0.92, 0.92, [0.88, 0.84, 0.76]);
    }
    emitRoadsideDrainAndCurb(frame, bld, 0.04, l - 0.04, yardD, hasCar ? carStartU : null, hasCar ? l - 0.1 : null);
    return;
  }

  // TIER 2 — PERUMAHAN MIDDLE-CLASS & KLASTER URBAN (Benhil, Setiabudi, Tomang, Kemanggisan, Cideng):
  const yardD = Math.min(6.8, apronD);
  const carStartU = hasCar ? houseW : l;
  const gateO = Math.min(yardD - 0.65, Math.max(pdUsed, cdUsed) + 1.85);

  // 1) Carport concrete paving + driveway slab bridging the roadside `got` drain!
  if (hasCar && carW >= 2.4) {
    emitLocalQuad(frame, bld, carStartU, l - 0.06, 0.02, yardD, 0.025, [0.94, 0.93, 0.91], 1, 0, 3.2);
    // Sliding horizontal-slat carport gate aligned strictly to carport width!
    if (yardD > cdUsed + 1.55) {
      const gateCol = (arch === 'japandi' || arch === 'biofilik') ? [0.58, 0.40, 0.24]
        : (arch === 'american' || arch === 'neoklasik') ? WHITE : DARK;
      const [gx, gz] = frame.P(carStartU + carW * 0.5, gateO);
      bld.addPrim('gateSlider', gx, frame.mh, gz, frame.ang, carW - 0.36, 1.46, 1.0, gateCol);
    }
    // 50% chance of family MPV/sedan parked cleanly inside carport + optional scooter alongside!
    if (cdUsed >= 2.15 && hs(520) < 0.50) {
      const [cx, cz] = frame.P(carStartU + carW * 0.5, Math.min(cdUsed * 0.68, gateO - 1.15));
      const carCol = CAR_FLEET[Math.floor(hs(522) * CAR_FLEET.length)];
      bld.addPrim('parkedCar', cx, frame.mh, cz, frame.ang + (hs(523) < 0.55 ? 0 : Math.PI), 0.88, 0.88, 0.88, carCol);
    } else if (cdUsed >= 1.85 && hs(524) < 0.42) {
      const [mx, mz] = frame.P(carStartU + carW * 0.45, Math.min(cdUsed * 0.58, gateO - 0.95));
      bld.addPrim('motoSingle', mx, frame.mh, mz, frame.ang + (hs(525) - 0.5) * 0.3, 0.96, 0.96, 0.96, MOTO_COLS[Math.floor(hs(526) * MOTO_COLS.length)]);
    }
  }

  // 2) House-wing front yard (`taman depan`): conblock walkway + lush lawn turf strip + potted greenery!
  const houseSpan = hasCar ? houseW : l;
  if (yardD >= 1.5 && houseSpan >= 3.2) {
    const gardenO0 = Math.max(0.2, pdUsed + 0.15);
    const gardenO1 = Math.min(gateO - 0.15, yardD - 0.55);
    if (gardenO1 > gardenO0 + 0.55) {
      emitLocalQuad(frame, bld, 0.12, houseSpan - 0.12, gardenO0, gardenO1, 0.023, [0.96, 0.96, 0.94], 4, 0, 2.4);
      const walkU = houseSpan * 0.5;
      emitLocalQuad(frame, bld, walkU - 0.65, walkU + 0.65, gardenO0 - 0.05, yardD, 0.028, [0.94, 0.93, 0.90], 7, 0, 2.0);
      if (gardenO1 - gardenO0 >= 1.0 && hs(529) < 0.55) {
        const [px, pz] = frame.P(Math.max(0.75, walkU - 1.35), (gardenO0 + gardenO1) * 0.5);
        bld.addPrim('pot', px, frame.mh, pz, frame.ang, 1.15, 1.25, 1.15, [1, 1, 1]);
      }
    } else {
      emitLocalQuad(frame, bld, 0.06, houseSpan - 0.06, 0.02, yardD, 0.023, [0.92, 0.91, 0.88], 0, 0, 3.2);
    }
  }

  // 3) Roadside drainage grate (`got`) + PLN meter + front-pier residential trash bin
  emitRoadsideDrainAndCurb(frame, bld, 0.04, l - 0.04, yardD, hasCar ? carStartU : null, hasCar ? l - 0.1 : null);
  const [pmX, pmZ] = frame.P(0.25, 0.05);
  bld.addPrim('plnMeter', pmX, frame.mh + 1.42, pmZ, frame.ang, 1, 1, 1, [1, 1, 1]);
  if (yardD >= 2.2 && hs(530) < 0.48) {
    const [bx, bz] = frame.P(0.55, Math.min(yardD - 0.72, gateO + 0.35));
    bld.addPrim('bin', bx, frame.mh, bz, frame.ang, 0.92, 0.92, 0.92, hs(531) < 0.5 ? [0.16, 0.48, 0.26] : [0.20, 0.22, 0.25]);
  }
}

/**
 * Layer 4 + 5 + 6 Apartment & Rusunami Ground-Level Parcel Composer.
 */
export function emitApartmentParcel(frame, opts, bld) {
  if (!frame || frame.mh > 0.5) return;
  const { fam, hs, l, canD } = opts;
  const apronD = Math.min(11.5, Math.max(0, frame.frontClearM - 0.42));
  if (apronD < 2.2 || l < 8.5) return;

  const isRusun = fam === 'rusunami' || fam === 'urban_mid';
  const m = l * 0.5;

  if (isRusun) {
    // Rusunami / Co-living: wide interlocking conblock apron + dense resident motorcycle court + waste bins!
    emitLocalQuad(frame, bld, 0.1, l - 0.1, 0.04, apronD, 0.024, [0.92, 0.91, 0.89], 0, 0, 4.0);
    emitRoadsideDrainAndCurb(frame, bld, 0.1, l - 0.1, apronD, m - 2.6, m + 2.6);
    const motoO = Math.min(apronD - 1.1, 2.8);
    const nRows = Math.min(5, Math.max(2, Math.floor((l - 4.0) / 3.0)));
    for (let i = 0; i < nRows; i++) {
      const mu = 1.6 + (l - 3.2) * (i / Math.max(1, nRows - 1));
      if (Math.abs(mu - m) < 2.2) continue;
      emitLocalQuad(frame, bld, mu - 1.05, mu + 1.05, motoO - 0.72, motoO - 0.65, 0.032, WHITE_LINE, 0, 1, 1);
      const [mx, mz] = frame.P(mu, motoO);
      bld.addPrim('motoPark', mx, frame.mh, mz, frame.ang + 0.15 + (hs(600 + i) - 0.5) * 0.18, 1, 1, 1, [1, 1, 1]);
    }
    const [bx, bz] = frame.P(l - 1.1, Math.min(1.2, apronD - 0.8));
    bld.addPrim('bin', bx, frame.mh, bz, frame.ang, 1.05, 1.05, 1.05, [0.12, 0.42, 0.78]);
    return;
  }

  // Condo / Mixed-Use Tower: Stamped basalt granite drop-off drive + crosswalk stripes + bollards + ojol pocket!
  emitLocalQuad(frame, bld, 0.1, l - 0.1, 0.04, apronD, 0.025, [0.95, 0.95, 0.94], 3, 0.3, 4.2, 0.0, 0.72);
  emitRoadsideDrainAndCurb(frame, bld, 0.1, l - 0.1, apronD, m - 3.8, m + 3.8);

  // Subtle drop-off zebra crossing stripes centered on lobby porte-cochere
  if (apronD >= 3.4) {
    const zO = Math.min(apronD - 0.9, Math.max(1.8, canD * 0.75));
    for (let s = -2; s <= 2; s++) {
      emitLocalQuad(frame, bld, m + s * 0.75 - 0.22, m + s * 0.75 + 0.22, zO - 0.55, zO + 0.55, 0.034, WHITE_LINE, 0, 1, 1);
    }
    // Stainless bollards protecting lobby drop-off sidewalk edge
    for (const sd of [-1, 1]) {
      for (let bk = 0; bk < 3; bk++) {
        const bu = m + sd * (2.6 + bk * 1.45);
        if (bu > 1.2 && bu < l - 1.2) {
          const [bx, bz] = frame.P(bu, Math.min(1.35, apronD - 1.2));
          bld.addPrim('bollard', bx, frame.mh, bz, frame.ang, 1, 1, 1, [0.80, 0.82, 0.86]);
        }
      }
    }
  }

  // Dedicated ojol / courier pickup scooter pocket near outer edge (outside main porte-cochere!)
  if (apronD >= 4.2 && l >= 16) {
    const ojU = l - 2.4;
    const [ox, oz] = frame.P(ojU, Math.min(apronD - 1.2, 3.4));
    bld.addPrim('motoPark', ox, frame.mh, oz, frame.ang - 0.32, 0.96, 0.96, 0.96, [1, 1, 1]);
    // 1 waiting black/silver sedan under drop-off canopy!
    if (hs(625) < 0.58) {
      const [cx, cz] = frame.P(m + 2.4, Math.min(canD * 0.65, apronD - 1.6));
      bld.addPrim('parkedCar', cx, frame.mh, cz, frame.ang + Math.PI * 0.5, 0.96, 0.96, 0.96, CAR_FLEET[hs(626) < 0.5 ? 2 : 0]);
    }
  }
}

/**
 * 360-Degree Complimentary Building Perimeter & Side/Terrace Dressing:
 * Eliminates bare concrete voids beside/behind standalone and corner procedural buildings
 * by adding foundation planters, tropical palm pots, side benches/bistro sets, trash bins,
 * protective bollards, and back-of-house operational utility props strictly inside safe clearance.
 */
export function emitBuildingPerimeterDressing(B, frame, hs, bld) {
  if (!frame || frame.mh > 0.5 || !B.ring || B.ring.length < 3) return;
  const typ = B.typ;
  if (typ === 'stasiun' || typ === 'kanopi' || typ === 'landmark') return;
  const isStandalone = frame.isStandalone || (!frame.touchRow && B.A >= 95);
  const ring = B.ring;
  const nPts = ring.length;

  // Front formal plaza / drop-off apron for standalone offices, hotels, and institutions so ZERO raw soil voids sit under entrances!
  if ((typ === 'kantor' || typ === 'hotel' || typ === 'institusi') && frame.frontClearM >= 2.6 && frame.l >= 8.5) {
    const fApron = Math.min(9.5, frame.frontClearM - 0.40);
    const midF = frame.l * 0.5;
    emitLocalQuad(frame, bld, 0.12, frame.l - 0.12, 0.04, fApron, 0.024, [0.94, 0.93, 0.91], typ === 'institusi' ? 0 : 3, typ === 'institusi' ? 0 : 0.3, 4.0, 0.0, typ === 'institusi' ? null : 0.72);
    emitRoadsideDrainAndCurb(frame, bld, 0.12, frame.l - 0.12, fApron, midF - 3.6, midF + 3.6, 'bw');
    if (fApron >= 3.2 && frame.l >= 12) {
      for (const sd of [-1, 1]) {
        const bu = midF + sd * Math.min(4.2, frame.l * 0.28);
        const [bx, bz] = frame.P(bu, Math.min(1.6, fApron - 1.1));
        bld.addPrim('bollard', bx, frame.mh, bz, frame.ang, 1, 1, 1, [0.78, 0.80, 0.84]);
      }
    }
  }

  // Walk non-front perimeter edges to dress side terraces, corner flanks, and open yards
  let dressedEdges = 0;
  for (let k = 0; k < nPts && dressedEdges < 3; k++) {
    if (k === frame.edgeIdx) continue;
    const a = ring[k], b = ring[(k + 1) % nPts];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 4.2) continue;
    const tx = dx / l, tz = dz / l, nx = tz, nz = -tx;
    const ang = Math.atan2(nx, nz);
    const P = (u, o) => [a[0] + tx * u + nx * o, a[1] + tz * u + nz * o];

    const isCornerSec = frame.isCorner && frame.sec && frame.sec.edgeIdx === k;
    // Check side clearance for adjacent edges (only dress edges that actually have breathing room!)
    const isRightSide = k === (frame.edgeIdx + 1) % nPts;
    const isLeftSide = k === (frame.edgeIdx - 1 + nPts) % nPts;
    const clearM = isCornerSec
      ? Math.max(1.8, frame.sec.clearM || 2.6)
      : isRightSide ? frame.sideClearR
      : isLeftSide ? frame.sideClearL
      : (isStandalone ? 2.4 : 0);

    if (clearM < 1.35) continue;
    dressedEdges++;

    const isPublicTyp = typ === 'komersial' || typ === 'kantor' || typ === 'hotel' || typ === 'apartemen' || typ === 'institusi';
    const isRuko = typ === 'ruko';
    const edgeD = Math.min(2.4, clearM - 0.45);
    if (edgeD < 0.75) continue;

    // 1) Typology-aware multi-material side terrace / garden / drainage strip
    const emitSideStrip = (o0, o1, yO, col, tIdx, tSc = 3.2) => {
      if (o1 <= o0 + 0.05) return;
      const q0 = P(0.15, o0), q1 = P(l - 0.15, o0), q2 = P(l - 0.15, o1), q3 = P(0.15, o1);
      bld.addSiteQuad(q0[0], q0[1], q1[0], q1[1], q2[0], q2[1], q3[0], q3[1], frame.mh + yO, (l - 0.3) / tSc, (o1 - o0) / tSc, col, tIdx, 0, 0);
    };
    if (typ === 'rumah') {
      const grvD = Math.min(0.55, edgeD * 0.45);
      emitSideStrip(0.04, grvD, 0.020, [0.92, 0.91, 0.89], 6, 2.4);
      emitSideStrip(grvD, edgeD, 0.021, [0.96, 0.96, 0.94], 4, 2.6);
    } else if (isPublicTyp) {
      const soilD = Math.min(0.65, edgeD * 0.45);
      emitSideStrip(0.04, soilD, 0.021, [0.92, 0.90, 0.88], 5, 2.4);
      emitSideStrip(soilD, edgeD, 0.020, [0.92, 0.91, 0.89], 0, 3.5);
    } else {
      const grvD = Math.min(0.50, edgeD * 0.40);
      emitSideStrip(0.04, edgeD - grvD, 0.020, [0.90, 0.90, 0.88], 1, 3.5);
      emitSideStrip(edgeD - grvD, edgeD, 0.019, [0.90, 0.89, 0.87], 6, 2.4);
    }

    // 2) Foundation tropical greenery: potted palms + clustered shrubs along side/back perimeter!
    const stepP = isPublicTyp ? 5.6 : 4.8;
    const nPots = Math.min(5, Math.max(1, Math.floor((l - 1.6) / stepP)));
    for (let i = 0; i < nPots; i++) {
      const pu = 1.1 + (l - 2.2) * (nPots === 1 ? 0.5 : i / (nPots - 1));
      const [px, pz] = P(pu, Math.min(0.82, edgeD * 0.52));
      const hP = hs(680 + k * 19 + i * 7);
      if (isPublicTyp && hP < 0.65) {
        bld.addPrim('palmPot', px, frame.mh, pz, ang + hP * 3.1, 0.82 + hP * 0.25, 0.86 + hP * 0.28, 0.82 + hP * 0.25, [1, 1, 1]);
      } else {
        bld.addPrim('pot', px, frame.mh, pz, ang + hP * 6.28, 1.15 + hP * 0.35, 1.18 + hP * 0.32, 1.15 + hP * 0.35, [1, 1, 1]);
      }
    }

    // 3) Complimentary public seating / bistro / bollards / bins on wide public/corner flanks
    if ((isPublicTyp || isRuko) && edgeD >= 1.45 && l >= 6.5) {
      if (isCornerSec || hs(710 + k) < 0.62) {
        const [bx, bz] = P(l * 0.5, Math.min(1.25, edgeD - 0.45));
        if (isPublicTyp && hs(715 + k) < 0.55) {
          bld.addPrim('bistro', bx, frame.mh, bz, ang, 0.96, 0.96, 0.96, [0.24, 0.26, 0.28]);
        } else if (edgeD >= 1.7) {
          bld.addPrim('motoSingle', bx, frame.mh, bz, ang + Math.PI * 0.5, 0.96, 0.96, 0.96, MOTO_COLS[Math.floor(hs(718 + k) * MOTO_COLS.length)]);
        }
      }
      // Corner waste bin + protective bollard
      const [bnX, bnZ] = P(Math.min(l - 0.85, l * 0.84), Math.min(0.85, edgeD - 0.40));
      bld.addPrim('bin', bnX, frame.mh, bnZ, ang, 0.92, 0.92, 0.92, isPublicTyp ? [0.16, 0.44, 0.28] : [0.14, 0.40, 0.74]);
      if (isCornerSec && edgeD >= 1.6) {
        for (const frac of [0.22, 0.78]) {
          const [blX, blZ] = P(l * frac, edgeD - 0.22);
          bld.addPrim('bollard', blX, frame.mh, blZ, ang, 1, 1, 1, [0.76, 0.78, 0.82]);
        }
      }
    } else if (!isPublicTyp && edgeD >= 1.1 && hs(725 + k) < 0.55) {
      // Residential/service flank operational props (crates / PLN meter / scooter)
      const [ux, uz] = P(l * 0.28, Math.min(0.70, edgeD - 0.35));
      bld.addPrim(hs(728 + k) < 0.5 ? 'crateRack' : 'bin', ux, frame.mh, uz, ang, 0.88, 0.88, 0.88, [0.22, 0.46, 0.72]);
    }
  }
}
