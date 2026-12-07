import { dominantWallAngle, fromParcelEdge, fitBrandSign } from '../arch/tectonic-kernel.js';
import { MAT_ROLE } from '../arch/material-roles.js';
import { ParcelOccupancyLedger } from '../arch/parcel-ledger.js';
import {
  makeProceduralSink,
  buildRecessedStorefrontBay,
  buildAnchoredCanopy,
  buildMountedLightboxSign,
  buildPlinthAndCurbRamp,
  buildWallBracketedAC,
} from '../arch/component-builders.js';
import { emitCommercialParcel, emitRearServiceElevation } from './parcel-composer.js';

/**
 * Dedicated Real-World Jakarta Brand & Commercial Architecture Kits (Layer 2 + 3 + 4 + 5).
 * Built on shared piecewise tectonic component builders (`src/world/arch/component-builders.js`)
 * and coordinated through `pf.frame` + `pf.ledger` so canopies, recessed storefronts, curbs,
 * pylons, ATM shelters, guardhouses, parking gates, and bins share real load paths with zero overlap.
 *
 * Handles standalone corner lots, wide commercial frontages, inline ruko conversions,
 * and compact roadside outlets for:
 *  - Bank Branches: BCA, Bank Mandiri, BRI, BNI (75+ real OSM buildings!)
 *  - Healthcare: Apotek K-24, Kimia Farma, Klinik Pratama (44+ real OSM buildings!)
 *  - Standalone/Corner Minimarkets: Indomaret, Indomaret Point, Alfamart, Alfamidi (8-part distinct anatomy!)
 *  - Automotive Workshops & Showrooms: AHASS Honda Service, Bengkel Ban/Oli, Plaza Toyota
 *  - Procedural SPBU Fuel Canopy & Shell Select Store
 */

const COOL_WIN = [0.86, 0.94, 1.00];
const CLINIC_WIN = [0.94, 0.98, 1.00];
const BANK_WIN = [0.68, 0.82, 0.96];
const DARK = [0.20, 0.22, 0.25];
const WHITE = [0.94, 0.94, 0.92];
const METAL_S = [0.74, 0.77, 0.81];

function ensureEf(pf) {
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

function emitFlushCanopySign(bld, anchor, maxW, maxHOrFrac, brandId, sink = null, ef = null, lbOpts = null) {
  if (!anchor || !Number.isFinite(brandId)) return;
  const maxH = maxHOrFrac <= 1.0 ? anchor.fasciaH * maxHOrFrac : maxHOrFrac;
  if (sink && ef) {
    const sf = buildMountedLightboxSign(sink, ef, anchor, { maxW, maxH, ...(lbOpts || {}) });
    if (sf) bld.addBrandSign(sf.x, sf.y, sf.z, sf.ang, sf.sw, sf.sh, brandId);
    return;
  }
  const { sw, sh } = fitBrandSign(Math.min(anchor.width * 0.78, maxW), Math.min(anchor.fasciaH * 0.86, maxH), 2.0);
  bld.addBrandSign(anchor.worldX, anchor.worldY, anchor.worldZ, anchor.rotY, sw, sh, brandId);
}

/**
 * Emit a dedicated Bank Branch (BCA / Mandiri / BRI / BNI) facade + grounded Pos Satpam +
 * Bilik ATM + perimeter bollards + Parking Entry Gate on wide bank lots!
 */
export function emitBankBranch({ frame, at, P, ang, l, mh, y1, fl, H, brand, hs, bld }) {
  const hSpan = Math.max(3.8, y1 - mh);
  const GF = Math.min(4.6, Math.max(3.6, hSpan * (hSpan > 6.5 ? 0.45 : 0.92)));
  const mid = l * 0.5;
  const maxCan = Math.min(2.15, Math.max(1.05, frame.frontClearM - 0.65));
  const ef = ensureEf(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);

  // Full corporate ACP ground & upper cladding (BCA navy/white, Mandiri deep blue/gold, BRI cobalt/orange, BNI teal/orange)
  at('box', mid, 0.03, mh, l - 0.04, hSpan, 0.16, brand.c2);
  // Signature vertical architectural corporate fin framing one side + rising above roof
  const finSide = hs(701) < 0.5 ? -1 : 1;
  const finW = Math.min(2.4, l * 0.20);
  at('box', mid + finSide * (l * 0.5 - finW * 0.55), 0.06, mh, finW, hSpan + 0.95, 0.44, brand.c1);
  // Bold horizontal corporate ribbon band
  at('box', mid, 0.16, mh + GF - 0.08, l + 0.10, 0.24, 0.34, brand.c3);

  const glassW = Math.max(2.8, l - finW - 0.85);
  const glassMid = mid - finSide * (finW * 0.45);
  const stepD = Math.min(1.25, Math.max(0.75, frame.frontClearM - 0.70));

  // Raised granite veranda threshold + accessible entry ramp
  buildPlinthAndCurbRamp(sink, ef, {
    uCenter: ef.uOf(glassMid),
    width: glassW,
    plinthDepth: stepD,
    plinthH: 0.18,
    rampU: ef.uOf(glassMid - finSide * (glassW * 0.32)),
    rampW: 1.35,
    tileCol: [0.78, 0.79, 0.81],
  });
  ledger.reserveForce(glassMid - 1.25, glassMid + 1.25, 0.0, Math.min(2.2, frame.frontClearM - 0.4), 'door_corridor');

  // Recessed floor-to-ceiling tinted security glass entrance bay (`>= 0.45 m` recess!)
  buildRecessedStorefrontBay(sink, ef, {
    uCenter: ef.uOf(glassMid),
    width: glassW,
    yBot: 0.18,
    height: GF - 0.38,
    bayPitch: 1.55,
    pierW: 0.36,
    pierDepth: 0.52,
    frameCol: [0.18, 0.20, 0.24],
    pierCol: brand.c2,
    glassCol: BANK_WIN,
    hasSlidingDoor: true,
  });

  // Load-bearing tension-rod entrance canopy with corporate fascia + flush brand sign
  const canAnchor = buildAnchoredCanopy(sink, ef, {
    uCenter: ef.uOf(glassMid),
    width: Math.min(glassW * 0.94, 6.8),
    ySoffit: GF - 0.20,
    fasciaH: 1.12,
    depth: maxCan,
    support: 'tension_rods',
    fasciaCol: brand.c1,
    stripeCol1: brand.c3,
    soffitCol: METAL_S,
    steelCol: [0.22, 0.25, 0.30],
  });
  emitFlushCanopySign(bld, canAnchor, 3.2, 0.76, brand.id, sink, ef, { frameCol: [0.95, 0.96, 0.97], trimCol: brand.c3 });

  // Upper floor ribbon windows (if multi-story branch)
  const nF = Math.max(0, Math.floor((y1 - (mh + GF + 1.25)) / fl));
  for (let f = 0; f < nF; f++) {
    const yb = mh + GF + 1.35 + f * fl;
    at('win', glassMid, 0.24, yb + 0.35, glassW * 0.88, Math.min(fl * 0.58, 1.85), 1, DARK);
  }

  // Layer 4 + 5 + 6 Parcel: Concrete forecourt + grounded Pos Satpam + Bilik ATM + bollards + Parking Gate on wide lots!
  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: brand.c1,
    accentCol: brand.c3,
    surfaceTile: 1, // brushed concrete/granite bank forecourt
    doorU: glassMid,
    wantPylon: true,
    wantAtm: true,
    wantBollards: true,
    wantGuardBooth: frame.frontClearM >= 4.0 && l >= 8.2,
    wantParkingGate: frame.frontClearM >= 4.8 && l >= 11.5,
    wantCones: true,
    maxDepth: 9.5,
  }, bld);
  emitRearServiceElevation(frame, bld);
}

/**
 * Emit dedicated Apotek K-24 / Kimia Farma / Klinik Pratama architecture +
 * accessible curb ramp + bollards + Pos Satpam / Parking Gate on larger clinics!
 */
export function emitPharmacyOrClinic({ frame, at, P, ang, l, mh, y1, fl, brand, hs, bld }) {
  const hSpan = Math.max(3.6, y1 - mh);
  const GF = Math.min(4.2, Math.max(3.3, hSpan * (hSpan > 6.2 ? 0.46 : 0.90)));
  const mid = l * 0.5;
  const maxCan = Math.min(1.85, Math.max(1.00, frame.frontClearM - 0.62));
  const ef = ensureEf(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);

  // Crisp clinical white shell
  at('box', mid, 0.03, mh, l - 0.04, hSpan, 0.14, WHITE);

  // Accessible raised ceramic threshold + smooth wheelchair ramp
  const stepD = Math.min(1.15, Math.max(0.72, frame.frontClearM - 0.68));
  buildPlinthAndCurbRamp(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.96,
    plinthDepth: stepD,
    plinthH: 0.16,
    rampU: ef.uOf(l * 0.78),
    rampW: 1.55,
    tileCol: [0.88, 0.89, 0.88],
  });
  ledger.reserveForce(mid - 1.20, mid + 1.20, 0.0, Math.min(2.1, frame.frontClearM - 0.4), 'door_corridor');

  // Recessed multi-bay clinical storefront (`>= 0.45 m` depth!)
  buildRecessedStorefrontBay(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.92,
    yBot: 0.16,
    height: GF - 0.36,
    bayPitch: 1.45,
    pierW: 0.32,
    pierDepth: 0.48,
    frameCol: [0.78, 0.80, 0.82],
    pierCol: WHITE,
    glassCol: CLINIC_WIN,
    hasSlidingDoor: true,
  });

  // Hygienic anchored tension-rod canopy with brand accent frieze + flush brand sign
  const canAnchor = buildAnchoredCanopy(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l + 0.08,
    ySoffit: GF - 0.20,
    fasciaH: 1.02,
    depth: maxCan,
    support: 'tension_rods',
    fasciaCol: WHITE,
    stripeCol1: brand.c1,
    stripeCol2: brand.c3,
    soffitCol: WHITE,
    steelCol: [0.70, 0.74, 0.78],
  });
  emitFlushCanopySign(bld, canAnchor, 3.0, 0.76, brand.id, sink, ef, { frameCol: [0.96, 0.97, 0.97], trimCol: brand.c1 });

  // Iconic projecting 3D glowing pharmacy cross sign mounted perpendicular to flank pier!
  const crossU = l > 5.0 ? l - 0.42 : 0.42;
  at('pharmCross', crossU, 0.18, mh + GF - 0.15, 1, 1, 1, brand.c1);

  const nF = Math.max(0, Math.floor((y1 - (mh + GF + 1.1)) / fl));
  for (let f = 0; f < nF; f++) {
    const yb = mh + GF + 1.2 + f * fl;
    at('win', mid, 0.22, yb + 0.45, l * 0.74, fl * 0.52, 1, DARK);
    if (hs(730 + f) < 0.65) {
      buildWallBracketedAC(sink, ef, { u: ef.uOf(mid + l * 0.34), y: yb - mh + 0.35, o: 0.08 });
    }
  }

  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: brand.c1,
    accentCol: brand.c3,
    surfaceTile: 0, // conblock pharmacy forecourt
    doorU: mid,
    wantPylon: true,
    wantAtm: false,
    wantBollards: true,
    wantGuardBooth: frame.frontClearM >= 4.2 && l >= 9.5,
    wantParkingGate: frame.frontClearM >= 5.0 && l >= 12.5,
    wantCones: true,
    maxDepth: 7.8,
  }, bld);
  emitRearServiceElevation(frame, bld);
}

/**
 * Emit a Standalone / Corner-Lot Minimarket (Alfamart / Alfamidi vs Indomaret / Indomaret Point)
 * with FULL 8-PART COMMERCIAL ANATOMY that passes Strip-Down Brand Color Test #2 in pure grey clay:
 *   - ALFAMART / ALFAMIDI:
 *       Stepped cantilevered fascia on diagonal corner knee-brackets (NO front columns!),
 *       recessed 4-bay aluminum storefront (`>= 0.45 m`), raised ceramic veranda plinth + step +
 *       trolley ramp + 3D black-white kanstin curbs w/ depressed curb cut + yellow moto stall dividers,
 *       cantilever roadside L-pole pylon (`cantilever_pole`), wall-bracketed AC, flanking yellow bin!
 *   - INDOMARET / INDOMARET POINT:
 *       Deep colonnaded porch canopy (`~1.95 m`) supported on grounded steel columns w/ concrete plinths,
 *       recessed 3-bay dark-framed storefront, deeper arcade plinth + ramp + 3D curbs,
 *       symmetrical twin-monolith roadside totem (`twin_monolith`), standalone glass ATM shelter (`l >= 8.5`),
 *       covered/striped moto bay, wall-bracketed AC, gooseneck floodlights, flanking blue bin!
 */
export function emitStandaloneMinimarket({ frame, at, P, ang, l, mh, y1, fl, brand, hs, bld }) {
  const hSpan = Math.max(3.8, y1 - mh);
  const GF = Math.min(4.3, Math.max(3.4, hSpan * (hSpan > 6.5 ? 0.48 : 0.90)));
  const mid = l * 0.5;
  const maxCan = Math.min(2.15, Math.max(1.15, frame.frontClearM - 0.62));
  const isAlfa = brand.kit === 'alfamart';
  const isPoint = brand.kit === 'indomaret_pt';
  const CERAMIC_1 = [0.91, 0.91, 0.89];
  const ef = ensureEf(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);

  const apronD = Math.min(9.2, Math.max(0, frame.frontClearM - 0.38));
  const pylonOnRight = hs(301) < 0.55;
  const cutW = Math.min(l * 0.44, apronD >= 4.8 ? 4.6 : 3.2);
  const cutCenter = pylonOnRight ? Math.max(cutW * 0.5 + 0.3, l * 0.34) : Math.min(l - cutW * 0.5 - 0.3, l * 0.66);
  const [fCut0, fCut1] = uRangeToFrame(ef, cutCenter - cutW * 0.5, cutCenter + cutW * 0.5);

  // Reserve pedestrian door corridor FIRST so bins, ATM booths, carts, and motos NEVER block the entrance!
  ledger.reserveForce(mid - 1.25, mid + 1.25, 0.0, Math.min(2.25, Math.max(1.4, apronD - 0.35)), 'door_corridor');

  if (isAlfa) {
    /* ========================================================================
       ALFAMART / ALFAMIDI — 8-PART CANTILEVERED ANATOMY
       ======================================================================== */
    const stepD = Math.min(1.22, Math.max(0.72, frame.frontClearM - 0.65));
    const has3dCurb = apronD >= stepD + 1.55;
    const motoCount = apronD >= 3.55 && l >= 6.5 ? Math.min(4, Math.max(2, Math.floor((l - 3.0) / 0.98))) : 0;
    const motoBayO = motoCount > 0 ? Math.min(apronD - 1.35, stepD + 1.25) : null;
    const motoStartEdge = pylonOnRight ? 0.85 : Math.max(0.85, l - 0.85 - motoCount * 0.92);
    const [mU0, mU1] = uRangeToFrame(ef, motoStartEdge, motoStartEdge + motoCount * 0.92);

    // Part 1 & 6 & 7 & 8: Raised ceramic veranda plinth + step + trolley ramp + 3D black-white kanstin curbs + yellow moto stall dividers!
    buildPlinthAndCurbRamp(sink, ef, {
      uCenter: ef.uOf(mid),
      width: l,
      plinthDepth: stepD,
      plinthH: 0.24,
      rampU: ef.uOf(l * 0.80),
      rampW: 1.48,
      curbO: has3dCurb ? apronD - 0.50 : null,
      curbCutU0: fCut0,
      curbCutU1: fCut1,
      motoBayO,
      motoCount,
      motoStartU: mU0,
      tileCol: CERAMIC_1,
      lineCol: [0.95, 0.78, 0.14],
    });
    if (motoBayO !== null) {
      ledger.tryReserve(motoStartEdge, motoStartEdge + motoCount * 0.92, motoBayO - 0.95, motoBayO + 0.95, 'moto_stripes', 0.05);
    }

    // Part 3: Recessed 4-bay aluminum storefront (`>= 0.45 m` depth behind concrete piers!)
    const sfW = Math.max(3.2, l * 0.94);
    buildRecessedStorefrontBay(sink, ef, {
      uCenter: ef.uOf(mid),
      width: sfW,
      yBot: 0.24,
      height: GF - 0.48,
      bayPitch: Math.max(1.10, (sfW - 0.68) / 4),
      pierW: 0.34,
      pierDepth: 0.50,
      frameCol: [0.76, 0.79, 0.82],
      pierCol: [0.94, 0.94, 0.92],
      glassCol: COOL_WIN,
      hasSlidingDoor: true,
    });

    // Part 2 & 4: Stepped cantilevered red-yellow-white fascia on diagonal corner knee-brackets (NO front columns!)
    const canAnchor = buildAnchoredCanopy(sink, ef, {
      uCenter: ef.uOf(mid),
      width: l + 0.22,
      ySoffit: GF - 0.22,
      fasciaH: 1.24,
      depth: Math.min(1.40, maxCan),
      support: 'corner_brackets',
      fasciaCol: brand.c1,
      stripeCol1: brand.c2,
      stripeCol2: WHITE,
      soffitCol: [0.95, 0.95, 0.94],
      steelCol: [0.24, 0.26, 0.29],
    });
    // Proud white-framed red-bordered Alfamart center lightbox bolted cleanly below upper drip lip (exact 2.00:1!)
    emitFlushCanopySign(bld, canAnchor, 2.35, 0.78, brand.id, sink, ef, { frameCol: [0.97, 0.97, 0.95], trimCol: brand.c1 });

    // Wall-bracketed outdoor AC unit anchored cleanly on side wall (or upper front flank pier)
    if (frame.side?.frame && frame.side.clearM >= 1.2) {
      buildWallBracketedAC(sink, frame.side.frame, { u: 0, y: GF - 0.55, o: 0.04 });
    } else {
      buildWallBracketedAC(sink, ef, { u: ef.uOf(l - 0.85), y: GF + 1.28, o: 0.06 });
    }

    // Flanking yellow municipal bin beside concrete pier (NEVER blocking center door!)
    const binU = 0.68;
    const binO = stepD + 0.36;
    if (apronD >= binO + 0.45 && ledger.tryReserve(binU - 0.35, binU + 0.35, binO - 0.35, binO + 0.35, 'pier_bin', 0.08)) {
      const [bx, bz] = P(binU, binO);
      bld.addPrim('bin', bx, mh, bz, ang, 0.95, 0.95, 0.95, [0.95, 0.76, 0.10]);
    }
  } else {
    /* ========================================================================
       INDOMARET / INDOMARET POINT — DISTINCT COLONNADED PORCH ANATOMY (GREY CLAY!)
       ======================================================================== */
    const porchD = Math.min(1.98, Math.max(1.42, maxCan));
    const has3dCurb = apronD >= porchD + 1.45;

    // Deeper veranda plinth beneath grounded arcade columns + entry step + ramp + 3D kanstin curbs
    buildPlinthAndCurbRamp(sink, ef, {
      uCenter: ef.uOf(mid),
      width: l,
      plinthDepth: Math.min(porchD, Math.max(1.15, frame.frontClearM - 0.65)),
      plinthH: 0.20,
      rampU: ef.uOf(l * 0.22),
      rampW: 1.45,
      curbO: has3dCurb ? apronD - 0.50 : null,
      curbCutU0: fCut0,
      curbCutU1: fCut1,
      tileCol: [0.82, 0.81, 0.78],
    });

    // Recessed 3-bay dark-framed aluminum storefront (`>= 0.45 m` depth!)
    const sfW = Math.max(3.2, l * 0.94);
    buildRecessedStorefrontBay(sink, ef, {
      uCenter: ef.uOf(mid),
      width: sfW,
      yBot: 0.20,
      height: GF - 0.44,
      bayPitch: Math.max(1.55, (sfW - 0.72) / 3),
      pierW: 0.36,
      pierDepth: 0.52,
      frameCol: [0.20, 0.22, 0.26],
      pierCol: isPoint ? WHITE : [0.88, 0.89, 0.90],
      glassCol: COOL_WIN,
      hasSlidingDoor: true,
    });

    // Deep colonnaded porch canopy supported on grounded steel columns + concrete plinth pedestals!
    const canAnchor = buildAnchoredCanopy(sink, ef, {
      uCenter: ef.uOf(mid),
      width: l + 0.16,
      ySoffit: GF - 0.20,
      fasciaH: 1.08,
      depth: porchD,
      support: 'columns',
      fasciaCol: brand.c3,  // red top fascia
      stripeCol1: brand.c1, // cobalt blue mid stripe
      stripeCol2: brand.c2, // yellow lower stripe
      soffitCol: WHITE,
      steelCol: isPoint ? WHITE : METAL_S,
      plinthCol: [0.44, 0.46, 0.49],
    });
    // Crisp proud Indomaret center lightbox bolted below fascia drip lip (exact 2.00:1!)
    emitFlushCanopySign(bld, canAnchor, 2.20, 0.78, brand.id, sink, ef, { frameCol: [0.97, 0.97, 0.95], trimCol: brand.c1 });
    // Iconic gooseneck floodlights mounted atop Indomaret fascia
    at('floodArm', mid, porchD - 0.08, mh + GF + 0.94, Math.min(l * 0.76, 5.6), 1, 1, WHITE);

    // Wall-bracketed outdoor AC unit(s)
    if (frame.side?.frame && frame.side.clearM >= 1.2) {
      buildWallBracketedAC(sink, frame.side.frame, { u: 0, y: GF - 0.55, o: 0.04 });
    } else {
      buildWallBracketedAC(sink, ef, { u: ef.uOf(l * 0.16), y: GF + 1.18, o: 0.06 });
      if (isPoint) buildWallBracketedAC(sink, ef, { u: ef.uOf(l * 0.84), y: GF + 1.18, o: 0.06 });
    }

    // Flanking blue-yellow municipal bin beside right pier (NEVER blocking center door!)
    const binU = l - 0.72;
    const binO = porchD + 0.32;
    if (apronD >= binO + 0.45 && ledger.tryReserve(binU - 0.35, binU + 0.35, binO - 0.35, binO + 0.35, 'pier_bin', 0.08)) {
      const [bx, bz] = P(binU, binO);
      bld.addPrim('bin', bx, mh, bz, ang, 0.96, 0.96, 0.96, [0.12, 0.40, 0.78]);
    }
  }

  // FULL 360° L-WRAP CORNER ARCHITECTURE on secondary street edge (`standalone_corner`)
  let placedSideProps = false;
  if (frame.isCorner && frame.sec && frame.sec.l >= 4.0) {
    const s = frame.sec;
    const sEf = s.frame || fromParcelEdge({ a: s.a, b: s.b || s.P(s.l, 0), tx: s.t[0], tz: s.t[1], nx: s.n[0], nz: s.n[1], l: s.l }, mh);
    const sMid = s.l * 0.5;
    const sClear = Math.max(1.4, s.clearM || 2.2);
    const sDepth = isAlfa ? Math.min(1.25, sClear - 0.50) : Math.min(1.75, Math.max(1.20, sClear - 0.50));

    buildPlinthAndCurbRamp(sink, sEf, {
      uCenter: sEf.uOf(sMid),
      width: s.l * 0.96,
      plinthDepth: Math.min(1.10, sDepth),
      plinthH: isAlfa ? 0.24 : 0.20,
      tileCol: CERAMIC_1,
    });
    buildRecessedStorefrontBay(sink, sEf, {
      uCenter: sEf.uOf(sMid),
      width: Math.min(s.l * 0.84, 5.8),
      yBot: isAlfa ? 0.24 : 0.20,
      height: GF - 0.48,
      bayPitch: isAlfa ? 1.35 : 1.65,
      pierDepth: 0.48,
      frameCol: isAlfa ? [0.76, 0.79, 0.82] : [0.20, 0.22, 0.26],
      pierCol: [0.93, 0.93, 0.91],
      glassCol: COOL_WIN,
      hasSlidingDoor: false,
    });
    const sCan = buildAnchoredCanopy(sink, sEf, {
      uCenter: sEf.uOf(sMid),
      width: s.l + 0.16,
      ySoffit: GF - 0.22,
      fasciaH: isAlfa ? 1.24 : 1.06,
      depth: sDepth,
      support: isAlfa ? 'corner_brackets' : 'columns',
      fasciaCol: isAlfa ? brand.c1 : brand.c3,
      stripeCol1: isAlfa ? brand.c2 : brand.c1,
      stripeCol2: isAlfa ? WHITE : brand.c2,
      soffitCol: WHITE,
      steelCol: isAlfa ? [0.24, 0.26, 0.29] : METAL_S,
    });
    emitFlushCanopySign(bld, sCan, 2.0, 0.76, brand.id, sink, sEf, { frameCol: [0.97, 0.97, 0.95], trimCol: brand.c1 });

    if (s.l >= 5.2 && sClear >= 1.45) {
      const [mpX, mpZ] = s.P(s.l * 0.72, 0.22);
      bld.addPrim('miniSideProps', mpX, mh + (isAlfa ? 0.24 : 0.20), mpZ, s.ang, 0.94, 0.94, 0.94, [1, 1, 1]);
      placedSideProps = true;
    }
  }
  if (!placedSideProps && frame.side && frame.side.l >= 4.5 && frame.side.clearM >= 1.4) {
    const s = frame.side;
    const [stX, stZ] = s.P(s.l * 0.5, 0.02);
    bld.addPrim('box', stX, mh, stZ, s.ang, s.l * 0.85, 0.20, 0.72, CERAMIC_1);
    const [mpX, mpZ] = s.P(s.l * 0.45, 0.12);
    bld.addPrim('miniSideProps', mpX, mh + 0.20, mpZ, s.ang, 0.92, 0.92, 0.92, [1, 1, 1]);
  }

  // Rear Service Elevation
  emitRearServiceElevation(frame, bld, { binCol: isAlfa ? [0.95, 0.76, 0.10] : [0.12, 0.40, 0.78] });

  // Upper floor (if 2F renovated house/shophouse conversion)
  const nF = Math.max(0, Math.floor((y1 - (mh + GF + 1.15)) / fl));
  for (let f = 0; f < nF; f++) {
    const yb = mh + GF + 1.2 + f * fl;
    at('win', mid, 0.22, yb + 0.45, l * 0.72, fl * 0.50, 1, DARK);
    buildWallBracketedAC(sink, ef, { u: ef.uOf(mid + l * 0.32), y: yb - mh + 0.35, o: 0.08 });
  }

  // Full Layer 4 + 5 + 6 Minimarket Forecourt coordinated via `pf.ledger`:
  //   - Alfamart gets `cantilever_pole` pylon + 3D curb cut + moto stalls + operational flank
  //   - Indomaret gets `twin_monolith` totem + standalone `buildAtmShelter` (`l >= 8.5`) + covered `buildMotoShelterBay`!
  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: brand.c1,
    accentCol: brand.c2,
    surfaceTile: 0,
    doorU: mid,
    wantPylon: true,
    wantAtm: (!isAlfa && l >= 8.5 && frame.frontClearM >= 2.8) || (isAlfa && l >= 11.5 && frame.frontClearM >= 3.4),
    wantMotoShelter: !isAlfa && l >= 9.0 && frame.frontClearM >= 4.3,
    wantBollards: false,
    wantAquaLpg: true,
    wantCrates: true,
    wantCones: true,
    skipRoadsideCurb: apronD >= (isAlfa ? 2.8 : 3.2),
    maxDepth: 9.2,
  }, bld);

  // Indomaret Point outdoor bistro OR Indomaret UMKM gerobak checked strictly against `pf.ledger`!
  if (!isAlfa && frame.frontClearM >= 3.2 && l >= 6.5) {
    const exU = pylonOnRight ? Math.max(1.35, l * 0.18) : Math.min(l - 1.35, l * 0.82);
    const exO = Math.min(2.35, frame.frontClearM - 1.15);
    if (ledger.tryReserve(exU - 0.85, exU + 0.85, exO - 0.75, exO + 0.75, 'umkm_bistro', 0.12)) {
      const [ex, ez] = P(exU, exO);
      if (isPoint) bld.addPrim('bistro', ex, mh, ez, ang, 0.96, 0.96, 0.96, [0.22, 0.24, 0.26]);
      else if (hs(745) < 0.65) bld.addPrim('cart', ex, mh, ez, ang, 0.92, 0.92, 0.92, [0.92, 0.38, 0.12]);
    }
  }
}

/**
 * Emit dedicated Standalone / Wide Bengkel Motor (AHASS) & Bengkel Ban with open service bays,
 * grounded columned workshop canopy, tire rack + compressor, and oil-stained concrete apron!
 */
export function emitStandaloneBengkel({ frame, at, P, ang, l, mh, y1, brand, hs, bld }) {
  const hSpan = Math.max(3.6, y1 - mh);
  const GF = Math.min(4.2, hSpan);
  const mid = l * 0.5;
  const canD = Math.min(2.35, Math.max(1.35, frame.frontClearM - 0.7));
  const ef = ensureEf(frame);
  const ledger = ensureLedger(frame);
  const sink = makeProceduralSink(bld);

  // Open multi-bay dark workshop interior + half-raised corrugated rolling doors!
  at('box', mid, 0.03, mh, l - 0.16, GF * 0.62, 0.08, [0.10, 0.11, 0.13]);
  at('roll', mid, 0.06, mh + GF * 0.56, l - 0.12, GF * 0.38, 1, [0.38, 0.44, 0.50]);

  // Grounded deep steel workshop canopy on structural columns + flush brand fascia
  const canAnchor = buildAnchoredCanopy(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l + 0.12,
    ySoffit: GF - 0.16,
    fasciaH: 1.04,
    depth: canD,
    support: 'columns',
    fasciaCol: brand.c1,
    stripeCol1: brand.c2,
    soffitCol: [0.54, 0.58, 0.62],
    steelCol: [0.24, 0.26, 0.30],
  });
  emitFlushCanopySign(bld, canAnchor, 3.0, 0.78, brand.id, sink, ef, { frameCol: [0.18, 0.20, 0.23], trimCol: brand.c2 });

  // Full concrete oil-weathered forecourt + tire/oil/compressor rack + queued scooters + branded pylon!
  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: brand.c1,
    accentCol: brand.c2,
    surfaceTile: 1, // concrete + oil weathering
    doorU: mid,
    wantPylon: frame.frontClearM >= 3.4,
    wantBollards: false,
    wantJerseyDividers: frame.frontClearM >= 4.0 && l >= 9.0,
    wantTires: true,
    wantCones: true,
    maxDepth: 7.8,
  }, bld);
  emitRearServiceElevation(frame, bld);
  if (frame.frontClearM >= 2.2) {
    const aU = Math.min(l - 0.75, mid + l * 0.34);
    const aO = Math.min(1.55, frame.frontClearM - 0.7);
    if (ledger.tryReserve(aU - 0.45, aU + 0.45, aO - 0.45, aO + 0.45, 'aframe', 0.08)) {
      const [ax, az] = P(aU, aO);
      bld.addPrim('aframe', ax, mh, az, ang + 0.18, 1, 1, 1, brand.c2);
    }
  }
}

/**
 * Emit Procedural SPBU Fuel Canopy accents (for OSM fuel canopies outside bespoke spbu-pertamina-sim.js).
 * Derives true canopy orientation angle via `dominantWallAngle(ring)` so pump islands ALWAYS align
 * cleanly with diagonal canopies and traffic lanes (ZERO hardcoded `ang = 0`!).
 */
export function emitSpbuCanopyExtras({ B, bld }) {
  const n = B.r.n || '';
  if (!/spbu|pertamina|shell|bp\b|vivo/i.test(n)) return false;
  const isShell = /shell/i.test(n);
  const ring = B.ring;
  if (!ring || ring.length < 4) return false;
  const c1 = isShell ? [0.96, 0.80, 0.10] : [0.84, 0.14, 0.16];
  const c2 = isShell ? [0.86, 0.14, 0.14] : [0.08, 0.38, 0.74];
  const mh = B.mh || 4.0;
  const yTop = B.r.h || (mh + 0.9);
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 3.0) continue;
    const ang = Math.atan2(dz / l, -dx / l);
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    bld.addPrim('box', mx, mh, mz, ang, l + 0.18, (yTop - mh) * 0.65, 0.24, c1);
    bld.addPrim('box', mx, mh + (yTop - mh) * 0.65, mz, ang, l + 0.20, (yTop - mh) * 0.35, 0.26, c2);
  }

  // Derive true canopy wall orientation & major-axis span via `dominantWallAngle(ring)`
  const cx = B.c[0], cz = B.c[1];
  const domAng = dominantWallAngle(ring);
  const ca = Math.cos(domAng), sa = Math.sin(domAng);
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (let k = 0; k < ring.length; k++) {
    const rx = ring[k][0] - cx, rz = ring[k][1] - cz;
    const pu = rx * ca + rz * sa;
    const pv = -rx * sa + rz * ca;
    if (pu < u0) u0 = pu; if (pu > u1) u1 = pu;
    if (pv < v0) v0 = pv; if (pv > v1) v1 = pv;
  }
  const spanU = u1 - u0, spanV = v1 - v0;
  const axisAng = spanU >= spanV ? domAng : (domAng + Math.PI * 0.5);
  const ax = Math.cos(axisAng), az = Math.sin(axisAng);
  // In `place-streamer.js`, local +X maps to (cos(primAng), -sin(primAng)) and local +Z (island length 4.4m) to (sin(primAng), cos(primAng))
  const primAng = Math.atan2(-az, ax);
  const halfMajor = Math.max(spanU, spanV) * 0.5;
  const sep = Math.min(3.4, Math.max(2.1, halfMajor * 0.38));
  for (const offset of [-sep, sep]) {
    bld.addPrim('fuelPumpIsland', cx + ax * offset, 0, cz + az * offset, primAng, 1, 1, 1, c1);
  }
  return true;
}

/**
 * Emit Automotive Dealership & Service Center (Plaza Toyota Kyai Tapa No. 263: Sales, Service, Parts).
 * Double-height recessed showroom glass bay + grounded column portico + Parking Entry Gate + Pos Satpam!
 */
export function emitAutomotiveShowroom({ frame, at, P, ang, l, mh, y1, brand, hs, bld }) {
  const hSpan = Math.max(5.5, y1 - mh);
  const mid = l * 0.5;
  const maxCan = Math.min(2.6, Math.max(1.35, frame.frontClearM - 0.75));
  const SILVER = [0.80, 0.82, 0.85];
  const RED_T = brand?.c1 || [0.82, 0.08, 0.12];
  const ef = ensureEf(frame);
  const sink = makeProceduralSink(bld);

  // Double-height metallic silver/charcoal showroom shell + recessed showroom glass bay
  at('box', mid, 0.03, mh, l - 0.04, hSpan, 0.20, SILVER);
  buildRecessedStorefrontBay(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.90,
    yBot: 0.14,
    height: Math.min(5.2, hSpan - 2.0),
    bayPitch: 2.1,
    pierW: 0.42,
    pierDepth: 0.56,
    frameCol: [0.20, 0.22, 0.26],
    pierCol: SILVER,
    glassCol: [0.76, 0.86, 0.96],
    hasSlidingDoor: true,
  });

  // Signature crisp silver-white parapet crown + Toyota crimson fascia stripe
  at('box', mid, 0.06, y1 - 1.55, l + 0.24, 1.65, 0.56, WHITE);
  at('box', mid, 0.12, y1 - 1.85, l + 0.30, 0.34, 0.62, RED_T);

  // Grounded cylindrical portico columns + cantilevered entrance canopy
  const canY = Math.min(4.4, hSpan - 2.3);
  const canAnchor = buildAnchoredCanopy(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.80,
    ySoffit: canY,
    fasciaH: 0.62,
    depth: maxCan,
    support: 'columns',
    fasciaCol: WHITE,
    stripeCol1: RED_T,
    soffitCol: SILVER,
    steelCol: WHITE,
    plinthCol: [0.34, 0.36, 0.40],
  });
  // Corporate showroom fascia signbox mounted strictly proud on upper parapet crown (exact 2.00:1)
  const { sw, sh } = fitBrandSign(Math.min(l * 0.44, 3.6), 1.45, 2.0);
  const signY = y1 - 0.72;
  at('box', mid, 0.58, signY - (sh + 0.14) * 0.5, sw + 0.16, sh + 0.14, 0.18, WHITE);
  const [sx, sz] = P(mid, 0.76 + 0.015);
  bld.addBrandSign(sx, signY, sz, ang, sw, sh, brand.id);
  const canTopWorld = mh + (canAnchor ? canAnchor.yTop : 0);
  if (canAnchor && l >= 12 && (signY - (canTopWorld + 0.8) >= 1.2)) {
    emitFlushCanopySign(bld, canAnchor, 2.6, 0.76, brand.id, sink, ef, { frameCol: WHITE, trimCol: RED_T });
  }

  // Full brushed-concrete automotive forecourt + Parking Entry Gate + Pos Satpam + Jersey dividers + branded pylon!
  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: RED_T,
    accentCol: WHITE,
    surfaceTile: 1,
    doorU: mid,
    wantPylon: true,
    wantAtm: false,
    wantBollards: true,
    wantGuardBooth: true,
    wantParkingGate: frame.frontClearM >= 4.8 && l >= 11.0,
    wantJerseyDividers: true,
    wantCones: true,
    maxDepth: 9.8,
  }, bld);
  emitRearServiceElevation(frame, bld);
}

/**
 * Emit Shell Select / deli2go standalone convenience store pavilion behind SPBU Shell (`w1319706059`).
 * Includes anchored RVI column canopy, recessed storefront, Bilik ATM, kanstin/Jersey island dividers,
 * and properly passes `brand` into `emitCommercialParcel`!
 */
export function emitShellSelectStore({ frame, at, P, ang, l, mh, y1, brand, hs, bld }) {
  const hSpan = Math.max(3.6, Math.min(5.2, y1 - mh));
  const mid = l * 0.5;
  const maxCan = Math.min(1.90, Math.max(1.05, frame.frontClearM - 0.55));
  const SH_YEL = [0.98, 0.80, 0.08];
  const SH_RED = [0.86, 0.11, 0.13];
  const ef = ensureEf(frame);
  const sink = makeProceduralSink(bld);

  at('box', mid, 0.03, mh, l - 0.04, hSpan, 0.14, WHITE);

  // Raised ceramic forecourt threshold + accessible entry ramp
  buildPlinthAndCurbRamp(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.96,
    plinthDepth: Math.min(1.15, Math.max(0.70, frame.frontClearM - 0.60)),
    plinthH: 0.18,
    rampU: ef.uOf(l * 0.80),
    rampW: 1.35,
    tileCol: [0.86, 0.86, 0.84],
  });

  // Recessed Shell Select aluminum storefront bay (`>= 0.45 m` depth!)
  buildRecessedStorefrontBay(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l * 0.90,
    yBot: 0.18,
    height: hSpan - 1.28,
    bayPitch: 1.45,
    pierW: 0.34,
    pierDepth: 0.48,
    frameCol: [0.22, 0.24, 0.28],
    pierCol: WHITE,
    glassCol: COOL_WIN,
    hasSlidingDoor: true,
  });

  // Iconic Shell RVI yellow fascia with crisp red lower stripe on anchored column canopy + flush sign!
  const canAnchor = buildAnchoredCanopy(sink, ef, {
    uCenter: ef.uOf(mid),
    width: l + 0.20,
    ySoffit: hSpan - 1.05,
    fasciaH: 1.08,
    depth: maxCan,
    support: 'columns',
    fasciaCol: SH_YEL,
    stripeCol1: SH_RED,
    soffitCol: WHITE,
    steelCol: [0.88, 0.88, 0.86],
    plinthCol: [0.44, 0.45, 0.47],
  });
  emitFlushCanopySign(bld, canAnchor, 2.8, 0.78, brand?.id, sink, ef, { frameCol: [0.18, 0.20, 0.23], trimCol: SH_YEL });

  // Wall-bracketed condenser AC on rear/side
  buildWallBracketedAC(sink, ef, { u: ef.uOf(l - 0.75), y: hSpan - 0.55, o: 0.06 });

  emitCommercialParcel(frame, {
    hs,
    brand,
    brandCol: SH_YEL,
    accentCol: SH_RED,
    surfaceTile: 1,
    doorU: mid,
    wantPylon: false, // SPBU canopy already carries main price totem
    wantAtm: l >= 6.5 && frame.frontClearM >= 2.6,
    wantBollards: true,
    wantJerseyDividers: true,
    wantCones: false,
    maxDepth: 5.8,
  }, bld);
  emitRearServiceElevation(frame, bld);
}
