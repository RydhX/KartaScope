import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Extended Jakarta 3D Vehicle & Diverse Motorcycle-Rider Library
 * Built with shared material grammar (aLight 0..5, aPaint 0..3, aMatId 0..5)
 * Orientation contract: +X = forward nose, +Y = up (tire bottom at y = 0), +Z = right side (-Z = LHT curb side)
 *
 * aLight:
 *   0 = surface
 *   1 = headlight
 *   2 = taillight / brake light
 *   3 = amber LED matrix / beacon / taxi crown
 *   4 = flashing BLUE emergency strobe (Polisi / Ambulance / Damkar)
 *   5 = flashing RED emergency strobe (opposite phase to aLight = 4)
 *
 * aPaint:
 *   0 = fixed vertex color
 *   1 = primary instanceColor (body or rider jacket)
 *   2 = secondary deterministic palette derived in shader from instanceColor (bike body, pillion outfit, tarp)
 *   3 = tertiary deterministic helmet/accent palette derived in shader from instanceColor
 */
export function buildExtraVehicleGeometries(H) {
  const {
    TJW, TJB, TJS, DK, CHRM, TRIM, BUMP, HEAD, TAIL, AMB,
    prep, taperZ, sculptBody, addWheelFlares, box, ext, cyl, cap, ball, wheelSet, vehGeo, boxWheels
  } = H;

  const SKIN = [0.64, 0.45, 0.32];
  const JEAN = [0.14, 0.17, 0.24];
  const SHOE = [0.09, 0.09, 0.10];
  const ALUM = [0.80, 0.82, 0.85];
  const STR_BLU = [0.12, 0.56, 1.0];
  const STR_RED = [1.0, 0.10, 0.10];

  /* Shared helper: build realistic anatomical motorcycle rider (with optional pillion passenger or forward sport tuck!) */
  const addRider = (P, opts = {}) => {
    const {
      x = -0.14, ySeat = 0.80, lean = -0.18,
      jacketPt = 1, jacketCol = [1, 1, 1],
      helmetPt = 3, helmetCol = [1, 1, 1],
      isSport = false, hasBackpack = false, isPillion = false,
      gripX = 0.36, gripY = 1.02, gripZ = 0.28,
      footX = 0.14, footY = 0.34, footZ = 0.21
    } = opts;

    const torsoH = isSport ? 0.38 : 0.42;
    const torsoY = ySeat + (isSport ? 0.32 : 0.37);
    const torsoX = x + (isSport ? 0.10 : isPillion ? 0.02 : -0.02);
    const headX = torsoX + Math.sin(-lean) * 0.26 + (isSport ? 0.08 : 0.02);
    const headY = torsoY + (isSport ? 0.30 : 0.39);

    /* Hips & seated thighs + lower legs + shoes */
    P.push(box(0.24, 0.14, 0.32, x, ySeat + 0.06, 0, JEAN, 0, 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      const kneeX = isSport ? x + 0.24 : isPillion ? x + 0.20 : x + 0.28;
      const kneeY = isSport ? ySeat - 0.08 : ySeat - 0.05;
      const hipZ = sd * 0.13, kneeZ = sd * (isPillion ? 0.19 : 0.17);
      /* Thigh */
      const tdx = kneeX - x, tdy = kneeY - (ySeat + 0.04);
      P.push(cap(0.068, Math.max(0.14, Math.hypot(tdx, tdy) - 0.10), (x + kneeX) * 0.5, (ySeat + 0.04 + kneeY) * 0.5, (hipZ + kneeZ) * 0.5, JEAN, 0, 0, Math.atan2(tdy, tdx) - Math.PI * 0.5, 0, 4));
      /* Shin */
      const sdx = footX - kneeX, sdy = footY - kneeY;
      P.push(cap(0.054, Math.max(0.16, Math.hypot(sdx, sdy) - 0.08), (kneeX + footX) * 0.5, (kneeY + footY) * 0.5, (kneeZ + sd * footZ) * 0.5, JEAN, 0, 0, Math.atan2(sdy, sdx) - Math.PI * 0.5, 0, 4));
      /* Shoe */
      P.push(box(0.18, 0.08, 0.095, footX + 0.04, footY - 0.02, sd * footZ, SHOE, 0, 0, 0, 0, 4));
    }

    /* Sculpted torso / jacket */
    P.push(cap(0.155, torsoH * 0.58, torsoX, torsoY, 0, jacketCol, 0, jacketPt, lean, 0, 4));
    P.push(box(0.22, 0.14, 0.38, torsoX + 0.02, torsoY + 0.14, 0, jacketCol, 0, jacketPt, lean, 0, 4)); // shoulders

    /* Arms reaching handlebars (driver) or holding driver's waist/grab rail (pillion) */
    for (const sd of [-1, 1]) {
      const shX = torsoX + 0.02, shY = torsoY + 0.14, shZ = sd * 0.19;
      const hx = isPillion ? x + 0.24 : gripX;
      const hy = isPillion ? ySeat + 0.22 : gripY;
      const hz = isPillion ? sd * 0.17 : sd * gripZ;
      const adx = hx - shX, ady = hy - shY;
      P.push(cap(0.048, Math.max(0.18, Math.hypot(adx, ady) - 0.08), (shX + hx) * 0.5, (shY + hy) * 0.5, (shZ + hz) * 0.5, jacketCol, 0, jacketPt, Math.atan2(ady, adx) - Math.PI * 0.5, 0, 4));
      /* Gloved/skin hand */
      P.push(ball(0.042, hx, hy, hz, isSport ? TRIM : SKIN, 0, 0, 1, 1, 1, 4));
    }

    /* Neck & sculpted motorcycle helmet with glossy dark visor */
    P.push(cyl(0.052, 0.058, 0.09, 6, headX - 0.01, headY - 0.13, 0, SKIN, 0, 0, 'y', 0, 4));
    P.push(ball(0.152, headX, headY, 0, helmetCol, 0, helmetPt, isSport ? 1.16 : 1.06, 1.02, 0.96, 0));
    /* Glossy tinted helmet visor facing forward (+X) */
    P.push(box(0.09, 0.10, 0.22, headX + 0.125, headY + 0.005, 0, DK, 0, 0, isSport ? -0.18 : -0.05, 0, 1));
    if (isSport) {
      /* Aero helmet spoiler fin */
      P.push(box(0.10, 0.05, 0.16, headX - 0.13, headY + 0.04, 0, TRIM, 0, 0, 0.25, 0, 4));
    }

    /* Optional commuter backpack */
    if (hasBackpack) {
      P.push(box(0.16, 0.32, 0.27, torsoX - 0.19, torsoY + 0.02, 0, [0.13, 0.14, 0.17], 0, 0, lean, 0, 4));
    }
  };

  /* Shared helper: build clean scooter base frame (for matic, ojol, pillion, cargo) */
  const addScooterBase = (P, bikePt = 2, bikeCol = [1, 1, 1], longRear = false) => {
    const rLen = longRear ? -0.96 : -0.82;
    /* Rear & front 14-inch scooter tires + alloy hubs */
    for (const x of [0.64, -0.60]) {
      P.push(cyl(0.28, 0.28, 0.125, 10, x, 0.28, 0, [0.05, 0.052, 0.056], 0, 0, 'x', Math.PI * 0.5, 2));
      P.push(cyl(0.16, 0.16, 0.135, 8, x, 0.28, 0, CHRM, 0, 0, 'x', Math.PI * 0.5, 3));
    }
    /* Front telescopic fork & front mudguard */
    for (const sd of [-1, 1]) {
      P.push(cyl(0.024, 0.024, 0.58, 6, 0.54, 0.56, sd * 0.095, CHRM, 0, 0, 'z', 0.34, 3));
    }
    P.push(box(0.32, 0.08, 0.16, 0.64, 0.56, 0, bikeCol, 0, bikePt, 0.18));
    /* Step-through floorboard + sculpted front legshield apron */
    P.push(box(0.68, 0.10, 0.40, 0.06, 0.34, 0, TRIM, 0, 0, 0, 0, 4));
    P.push(ext([
      [0.36, 0.34], [0.66, 0.38], [0.76, 0.72], [0.64, 1.00], [0.46, 1.00], [0.34, 0.62]
    ], 0.42, 0.03, bikeCol, 0, bikePt, 0, -1, { noseTaper: 0.24, tailTaper: 0.08, crownY: 0.015, swell: 0.06 }));
    /* Handlebar cowl, grips, stem mirrors & bright LED headlamp */
    P.push(box(0.22, 0.16, 0.36, 0.52, 1.04, 0, bikeCol, 0, bikePt));
    P.push(cyl(0.022, 0.022, 0.64, 6, 0.44, 1.04, 0, TRIM, 0, 0, 'x', Math.PI * 0.5, 4));
    for (const sd of [-1, 1]) {
      P.push(cyl(0.012, 0.012, 0.16, 5, 0.48, 1.14, sd * 0.22, TRIM, 0, 0, 'y', 0, 4));
      P.push(box(0.06, 0.08, 0.11, 0.47, 1.22, sd * 0.26, TRIM, 0, 0, 0, 0, 4));
    }
    P.push(box(0.07, 0.14, 0.22, 0.77, 0.84, 0, HEAD, 1, 0, -0.18));
    /* Sculpted rear side fairings, plush black saddle, exhaust muffler & taillight */
    P.push(ext([
      [rLen, 0.58], [-0.14, 0.46], [-0.08, 0.72], [rLen + 0.06, 0.80]
    ], 0.38, 0.025, bikeCol, 0, bikePt));
    P.push(box(longRear ? 0.86 : 0.74, 0.13, 0.34, longRear ? -0.34 : -0.28, 0.78, 0, [0.09, 0.095, 0.11], 0, 0, 0.04, 0, 4));
    P.push(cyl(0.055, 0.048, 0.52, 7, -0.48, 0.36, 0.17, TRIM, 0, 0, 'z', Math.PI * 0.5 + 0.16, 4));
    P.push(box(0.07, 0.12, 0.22, rLen - 0.02, 0.72, 0, TAIL, 2));
    P.push(box(0.04, 0.16, 0.18, rLen - 0.01, 0.52, 0, [0.08, 0.08, 0.09], 0, 0, 0.22, 0, 4)); // plate + fender
  };

  /* =====================================================================
     A. NEW CARS: WULING AIR EV (evMicro) & POLISI PATWAL (patwal)
     ===================================================================== */
  const buildEvMicro = () => {
    const P = [];
    /* Compact tall-boy 3.0m Jakarta EV (Wuling Air EV / Binguo) */
    P.push(box(2.74, 0.11, 1.48, 0, 0.27, 0, TRIM));
    P.push(ext([
      [-1.44, 0.30], [1.44, 0.30], [1.52, 0.48], [1.50, 0.92],
      [1.24, 1.06], [-1.34, 1.06], [-1.50, 0.88], [-1.50, 0.44]
    ], 1.42, 0.06, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.14, tailTaper: 0.12, crownY: 0.04, swell: 0.04, wheelXs: [0.98, -0.98], wheelR: 0.26 }));
    /* Floating black panoramic roof greenhouse */
    P.push(taperZ(ext([
      [-1.36, 1.00], [1.22, 1.00], [0.84, 1.56], [-1.24, 1.56], [-1.40, 1.24]
    ], 1.36, 0.04, DK, 0, 0, 0, 1, { noseTaper: 0.12, tailTaper: 0.10, crownY: 0.03, swell: 0.015, rockerTuck: 0 }), 1.00, 1.58, 0.88));
    P.push(taperZ(ext([
      [-1.26, 1.54], [0.84, 1.54], [0.74, 1.62], [-1.18, 1.62]
    ], 1.22, 0.03, [0.09, 0.10, 0.12], 0, 0, 0, 0, { noseTaper: 0.09, tailTaper: 0.08, crownY: 0.035, swell: 0, rockerTuck: 0 }), 1.50, 1.64, 0.96));
    addWheelFlares(P, [0.98, -0.98], 0.28, 0.27, 0.74);
    /* Signature full-width front LED DRL bar + lower headlights + rear LED bar */
    P.push(box(0.06, 0.065, 1.36, 1.53, 0.95, 0, HEAD, 1));
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.14, 0.24, 1.54, 0.64, sd * 0.48, HEAD, 1));
      P.push(box(0.12, 0.09, 0.12, 0.86, 1.06, sd * 0.78, [0.09, 0.10, 0.12])); // mirrors
    }
    P.push(box(0.06, 0.075, 1.32, -1.52, 0.96, 0, TAIL, 2));
    P.push(box(0.07, 0.12, 0.24, -1.52, 0.62, 0.48, TAIL, 2));
    P.push(box(0.07, 0.12, 0.24, -1.52, 0.62, -0.48, TAIL, 2));
    wheelSet(P, [0.98, -0.98], 0.68, 0.26, 0.18, 0.73, [0.88, 0.90, 0.92]);
    return mergeGeometries(P);
  };

  const buildPatwal = () => {
    const P = [];
    const POL_WHT = [0.95, 0.96, 0.97];
    const POL_BLU = [0.05, 0.18, 0.46];
    const POL_YEL = [0.94, 0.78, 0.10];
    /* Patrol SUV / Sedan-Crossover body (white + Polri navy-blue & reflective yellow stripes!) */
    P.push(box(4.26, 0.14, 1.82, 0, 0.34, 0, TRIM));
    P.push(ext([
      [-2.20, 0.36], [2.16, 0.36], [2.26, 0.56], [2.22, 0.92],
      [1.92, 1.08], [1.14, 1.14], [-1.96, 1.16], [-2.22, 1.00], [-2.26, 0.54]
    ], 1.72, 0.07, POL_WHT, 0, 0, 0, -1, { noseTaper: 0.15, tailTaper: 0.12, crownY: 0.05, swell: 0.045, wheelXs: [1.40, -1.38], wheelR: 0.36 }));
    addWheelFlares(P, [1.40, -1.38], 0.38, 0.37, 0.91);
    /* Tinted greenhouse & white roof w/ sculpted pillars + VHF radio whip antenna */
    P.push(taperZ(ext([
      [-2.04, 1.08], [1.12, 1.08], [0.46, 1.68], [-1.84, 1.70], [-2.06, 1.44]
    ], 1.62, 0.04, DK, 0, 0, 0, 1, { noseTaper: 0.12, tailTaper: 0.10, crownY: 0.035, swell: 0.02, rockerTuck: 0 }), 1.08, 1.72, 0.86));
    P.push(taperZ(ext([
      [-1.84, 1.66], [0.46, 1.64], [0.34, 1.75], [-1.76, 1.76]
    ], 1.40, 0.03, POL_WHT, 0, 0, 0, 0, { noseTaper: 0.10, tailTaper: 0.08, crownY: 0.04, swell: 0, rockerTuck: 0 }), 1.62, 1.78, 0.96));
    for (const sd of [-1, 1]) {
      P.push(box(0.11, 0.62, 0.055, 0.80, 1.39, sd * 0.75, POL_WHT, 0, 0, 0.72, sd * -0.15)); // A-pillar
      P.push(box(0.14, 0.54, 0.055, -1.92, 1.40, sd * 0.74, POL_WHT, 0, 0, -0.32, sd * -0.15)); // D-pillar
    }
    P.push(cyl(0.012, 0.018, 0.78, 6, -1.56, 2.12, 0.36, TRIM, 0, 0, 'y', 0, 4)); // police VHF whip antenna
    /* Tubular steel A-frame police push-bumper bullbar + grille strobes */
    for (const sd of [-1, 1]) {
      P.push(box(0.16, 0.50, 0.07, 2.34, 0.68, sd * 0.42, TRIM));
      P.push(cyl(0.032, 0.032, 0.94, 8, 2.36, 0.86, 0, TRIM, 0, 0, 'x', Math.PI * 0.5, 4));
    }
    P.push(cyl(0.032, 0.032, 0.94, 8, 2.38, 0.62, 0, TRIM, 0, 0, 'x', Math.PI * 0.5, 4));
    P.push(box(0.08, 0.10, 0.22, 2.38, 0.84, 0.24, STR_BLU, 4));
    P.push(box(0.08, 0.10, 0.22, 2.38, 0.84, -0.24, STR_RED, 5));
    /* ROOF EMERGENCY WIG-WAG LIGHTBAR mounted on twin stanchion feet */
    for (const sd of [-1, 1]) P.push(box(0.14, 0.09, 0.08, -0.18, 1.79, sd * 0.52, TRIM));
    P.push(box(0.24, 0.05, 1.18, -0.18, 1.84, 0, TRIM));
    P.push(box(0.22, 0.13, 0.44, -0.18, 1.92, -0.32, STR_BLU, 4));
    P.push(box(0.22, 0.13, 0.22, -0.18, 1.92, 0, [0.95, 0.96, 0.98], 0, 0, 0, 0, 1));
    P.push(box(0.22, 0.13, 0.44, -0.18, 1.92, 0.32, STR_RED, 5));
    /* Headlights, taillights & mirrors */
    for (const sd of [-1, 1]) {
      P.push(box(0.11, 0.16, 0.36, 2.26, 0.88, sd * 0.62, HEAD, 1));
      P.push(box(0.10, 0.18, 0.42, -2.26, 0.96, sd * 0.62, TAIL, 2));
      P.push(box(0.15, 0.10, 0.14, 0.88, 1.16, sd * 0.96, POL_WHT));
    }
    wheelSet(P, [1.40, -1.38], 0.84, 0.36, 0.24, 0.88, CHRM);
    return mergeGeometries(P);
  };

  /* =====================================================================
     B. NEW VANS: AMBULANS DKI/RS (ambulance) & HIACE COMMUTER (vanCommuter)
     ===================================================================== */
  const buildAmbulance = () => {
    const P = [];
    const AMB_WHT = [0.97, 0.97, 0.97];
    const AMB_RED = [0.86, 0.08, 0.10];
    const AMB_GRN = [0.06, 0.56, 0.28];
    /* High-roof 5.15m HiAce/APV Ambulance shell */
    P.push(box(4.86, 0.16, 1.86, 0, 0.34, 0, BUMP));
    P.push(ext([
      [-2.52, 0.38], [2.36, 0.38], [2.52, 0.56], [2.46, 1.24],
      [2.02, 2.02], [1.74, 2.22], [-2.36, 2.22], [-2.52, 2.04]
    ], 1.82, 0.06, AMB_WHT, 0, 0, 0, -1, { noseTaper: 0.12, tailTaper: 0.07, crownY: 0.045, swell: 0.03, wheelXs: [1.56, -1.48], wheelR: 0.35 }));
    addWheelFlares(P, [1.56, -1.48], 0.37, 0.36, 0.92);
    /* Crisp bold medical red + green stripes along flanks & rear + red cross emblem (proud of sculpted swell!) */
    P.push(box(4.82, 0.22, 2.02, -0.06, 1.02, 0, AMB_RED, 0, 0));
    P.push(box(4.80, 0.07, 2.025, -0.06, 0.86, 0, AMB_GRN, 0, 0));
    for (const sd of [-1, 1]) {
      /* Red Cross medical emblem on side panel */
      P.push(box(0.46, 0.14, 0.04, -0.55, 1.56, sd * 1.015, AMB_RED, 0, 0));
      P.push(box(0.14, 0.46, 0.04, -0.55, 1.56, sd * 1.015, AMB_RED, 0, 0));
      /* Rear step bumper + tall side mirrors + headlamps + vertical tail clusters */
      P.push(box(0.14, 0.24, 0.10, 2.10, 1.48, sd * 1.08, TRIM));
      P.push(box(0.12, 0.20, 0.34, 2.54, 0.82, sd * 0.66, HEAD, 1));
      P.push(box(0.10, 0.44, 0.22, -2.54, 0.96, sd * 0.78, TAIL, 2));
    }
    P.push(box(0.28, 0.08, 1.66, -2.62, 0.40, 0, ALUM, 0, 0, 0, 0, 5)); // rear stretcher step
    /* Windshield + cab door windows + frosted rear windows */
    P.push(ext([[2.32, 1.24], [2.46, 1.24], [2.04, 1.98], [1.90, 1.98]], 1.72, 0.0, DK, 0, 0, 0, 1));
    P.push(box(1.12, 0.66, 2.02, 1.58, 1.58, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(1.50, 0.56, 2.02, -1.45, 1.58, 0, [0.76, 0.82, 0.86], 0, 0, 0, 0, 1)); // frosted patient glass
    /* Front & Rear Flashing Emergency Lightbars (aLight = 4 BLUE / 5 RED!) */
    P.push(box(0.28, 0.07, 1.28, 1.52, 2.27, 0, TRIM));
    P.push(box(0.24, 0.16, 0.48, 1.52, 2.38, -0.34, STR_RED, 5));
    P.push(box(0.24, 0.16, 0.48, 1.52, 2.38, 0.34, STR_BLU, 4));
    P.push(box(0.20, 0.12, 0.36, -2.28, 2.32, -0.52, STR_RED, 5));
    P.push(box(0.20, 0.12, 0.36, -2.28, 2.32, 0.52, STR_BLU, 4));
    wheelSet(P, [1.56, -1.48], 0.84, 0.35, 0.24, 0.89, CHRM);
    return mergeGeometries(P);
  };

  const buildVanCommuter = () => {
    const P = [];
    /* Toyota HiAce / Elf Commuter Shuttle Van (5.25m, painted via instanceColor!) */
    P.push(box(4.94, 0.15, 1.84, 0, 0.34, 0, BUMP));
    P.push(ext([
      [-2.56, 0.38], [2.42, 0.38], [2.60, 0.58], [2.56, 1.18],
      [2.06, 1.98], [1.76, 2.18], [-2.40, 2.18], [-2.58, 1.98]
    ], 1.80, 0.06, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.12, tailTaper: 0.07, crownY: 0.045, swell: 0.03, wheelXs: [1.60, -1.52], wheelR: 0.35 }));
    addWheelFlares(P, [1.60, -1.52], 0.37, 0.36, 0.91);
    /* Flush wraparound dark panoramic passenger window belt (proud of sculpted swell!) */
    P.push(ext([[2.42, 1.20], [2.56, 1.20], [2.08, 1.94], [1.94, 1.94]], 1.72, 0.0, DK, 0, 0, 0, 1));
    P.push(box(4.32, 0.68, 2.02, -0.22, 1.56, 0, DK, 0, 0, 0, 0, 1));
    /* Roof AC condenser pod + chrome front grille */
    P.push(box(1.85, 0.18, 1.10, -0.35, 2.28, 0, [0.88, 0.90, 0.92], 0, 0, 0, 0, 4));
    P.push(box(0.10, 0.34, 1.16, 2.60, 0.78, 0, CHRM, 0, 0, 0, 0, 3));
    for (const sd of [-1, 1]) {
      P.push(box(0.14, 0.22, 0.10, 2.18, 1.44, sd * 1.05, TRIM));
      P.push(box(0.12, 0.18, 0.34, 2.61, 0.84, sd * 0.66, HEAD, 1));
      P.push(box(0.10, 0.42, 0.22, -2.58, 0.94, sd * 0.76, TAIL, 2));
    }
    wheelSet(P, [1.60, -1.52], 0.84, 0.35, 0.24, 0.88, CHRM);
    return mergeGeometries(P);
  };

  /* =====================================================================
     C. NEW TRUCKS (7.8m wheelbase matching VT.truck)
        Shared COE Heavy Truck Cab Builder -> zero redundant copy-paste!
     ===================================================================== */
  const addTruckCab = (P, cabCol, cabPt = 1, xOff = 0, tall = false) => {
    const hTop = tall ? 2.86 : 2.64;
    /* Heavy steel ladder chassis frame rails */
    P.push(box(7.35, 0.26, 0.98, -0.35 + xOff, 0.84, 0, [0.10, 0.105, 0.12], 0, 0, 0, 0, 4));
    /* Heavy steel front bumper */
    P.push(box(0.28, 0.38, 2.28, 3.84 + xOff, 0.68, 0, BUMP));
    /* Sculpted COE cab-over-engine tilt cab (rounded corners + crowned roof!) */
    P.push(ext([
      [1.76 + xOff, 0.90], [3.76 + xOff, 0.90], [3.88 + xOff, 1.12], [3.84 + xOff, 1.66],
      [3.66 + xOff, hTop - 0.12], [3.46 + xOff, hTop], [1.84 + xOff, hTop], [1.74 + xOff, hTop - 0.12]
    ], 2.14, 0.075, cabCol, 0, cabPt, 0, -1, { noseTaper: 0.09, tailTaper: 0, crownY: 0.04, swell: 0.015 }));
    /* Wraparound panoramic windshield + side door glass (proud of cab bevel+swell!) + twin wipers + sun visor */
    P.push(ext([
      [3.68 + xOff, 1.68], [3.85 + xOff, 1.68], [3.68 + xOff, hTop - 0.18], [3.54 + xOff, hTop - 0.18]
    ], 2.02, 0.0, DK, 0, 0, 0, 1));
    P.push(box(1.16, 0.68, 2.36, 2.74 + xOff, hTop - 0.56, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(0.24, 0.11, 2.14, 3.74 + xOff, hTop - 0.10, 0, TRIM, 0, 0, -0.26));
    /* Multi-slat grille + chrome emblem bar + vertical cab grab rails + rear mudguards */
    P.push(box(0.10, 0.48, 1.56, 3.87 + xOff, 1.28, 0, TRIM));
    for (const gy of [1.16, 1.28, 1.40]) P.push(box(0.12, 0.045, 1.46, 3.89 + xOff, gy, 0, CHRM, 0, 0, 0, 0, 3));
    for (const sd of [-1, 1]) {
      P.push(box(0.14, 0.44, 0.09, 3.52 + xOff, 2.04, sd * 1.24, TRIM));
      P.push(cyl(0.018, 0.018, 0.34, 6, 3.52 + xOff, 2.26, sd * 1.15, CHRM, 0, 0, 'x', sd * 0.42, 3)); // mirror arm
      P.push(box(0.52, 0.07, 0.22, 2.78 + xOff, 0.58, sd * 1.08, CHRM, 0, 0, 0, 0, 3)); // cab boarding step
      P.push(box(2.42, 0.08, 0.58, -2.14 + xOff, 1.04, sd * 0.96, TRIM)); // rear tandem mudguard fender
      P.push(box(0.12, 0.20, 0.36, 3.90 + xOff, 0.72, sd * 0.80, HEAD, 1));
      P.push(box(0.08, 0.20, 0.40, -4.06 + xOff, 0.86, sd * 0.86, TAIL, 2));
      P.push(cyl(0.22, 0.22, 0.90, 10, 0.72 + xOff, 0.72, sd * 0.78, [0.22, 0.24, 0.28], 0, 0, 'z', Math.PI * 0.5, 4));
    }
    wheelSet(P, [2.85 + xOff], 1.00, 0.46, 0.28, null, CHRM, false);
    wheelSet(P, [-1.55 + xOff, -2.72 + xOff], 1.00, 0.46, 0.25, null, CHRM, true);
  };

  /* 1. TRUK BAK KAYU + TERPAL (truckBak) */
  const buildTruckBak = () => {
    const P = [];
    const WOOD = [0.46, 0.30, 0.15];
    const WSTR = [0.24, 0.16, 0.09];
    addTruckCab(P, [1, 1, 1], 1);
    /* Wooden plank flatbed + raised timber side walls + steel corner posts */
    P.push(box(5.60, 0.18, 2.34, -1.24, 1.04, 0, WSTR, 0, 0, 0, 0, 4));
    P.push(box(5.58, 0.96, 2.32, -1.24, 1.58, 0, WOOD, 0, 0, 0, 0, 4));
    for (const sx of [-3.98, -2.62, -1.24, 0.14, 1.50]) {
      P.push(box(0.12, 1.02, 2.36, sx, 1.58, 0, TRIM)); // structural side ribs
    }
    /* Arched tarpaulin canopy over cargo (uses aPaint = 2 for varied blue/orange/green tarp!) */
    P.push(ext([
      [-1.14, 0.0], [1.14, 0.0], [1.14, 0.86], [0.88, 1.24], [0.36, 1.42],
      [-0.36, 1.42], [-0.88, 1.24], [-1.14, 0.86]
    ], 5.42, 0.03, [1, 1, 1], 0, 2, 0, 4));
    /* Wait: ext extrudes along Z! Rotate the arched tarp so it runs along X! */
    const tarp = P.pop();
    tarp.rotateY(Math.PI * 0.5);
    tarp.translate(-1.24, 2.02, 0);
    P.push(tarp);
    /* Clean side tie-down straps hugging lower tarpaulin skirt (never poking above curved crown!) */
    for (const lx of [-3.30, -1.95, -0.60, 0.75]) {
      P.push(box(0.07, 0.84, 2.31, lx, 2.45, 0, TRIM));
    }
    return mergeGeometries(P);
  };

  /* 2. TRUK MOLEN BETON / CONCRETE MIXER (truckMixer) */
  const buildTruckMixer = () => {
    const P = [];
    const DRUM_W = [0.94, 0.95, 0.96];
    addTruckCab(P, [1, 1, 1], 1, 0, true);
    /* Front & rear heavy steel mixer cradle pedestals */
    P.push(box(0.54, 1.35, 1.72, 1.05, 1.62, 0, TRIM));
    P.push(box(0.62, 1.68, 1.88, -3.26, 1.78, 0, TRIM));
    /* Sculpted inclined pear-shaped concrete mixer drum via 16-seg LatheGeometry + hydraulic planetary gearbox + spiral ribs! */
    const V2 = (r, y) => new THREE.Vector2(r, y);
    const drumPts = [
      V2(0.02, -2.50), V2(0.58, -2.42), V2(1.06, -1.55), V2(1.18, -0.45),
      V2(1.14, 0.65), V2(0.86, 1.65), V2(0.56, 2.40), V2(0.46, 2.52)
    ];
    const drumG = new THREE.LatheGeometry(drumPts, 16);
    drumG.rotateZ(Math.PI * 0.5 - 0.26);
    drumG.translate(-1.08, 2.34, 0);
    P.push(prep(drumG, DRUM_W, 0, 0, 0));
    /* Planetary hydraulic drum drive gearbox on front pedestal */
    P.push(cyl(0.36, 0.42, 0.56, 10, 1.12, 1.88, 0, [0.18, 0.20, 0.24], 0, 0, 'z', Math.PI * 0.5 - 0.26, 4));
    /* Painted fleet identity band + twin machined roller track rings + rear steel access ladder */
    const bandG = new THREE.CylinderGeometry(1.195, 1.205, 0.88, 16);
    bandG.rotateZ(Math.PI * 0.5 - 0.26);
    bandG.translate(-0.78, 2.26, 0);
    P.push(prep(bandG, [1, 1, 1], 0, 1, 0));
    for (const [rx, ry, rr] of [[-2.14, 2.64, 1.12], [0.22, 2.00, 1.14]]) {
      const ringG = new THREE.CylinderGeometry(rr, rr, 0.14, 16);
      ringG.rotateZ(Math.PI * 0.5 - 0.26);
      ringG.translate(rx, ry, 0);
      P.push(prep(ringG, CHRM, 0, 0, 3));
    }
    /* Side wash-water tank + rear charging hopper + folding discharge chute + rear operator ladder */
    P.push(cyl(0.28, 0.28, 0.96, 12, 1.02, 2.48, 0, [0.76, 0.78, 0.82], 0, 0, 'x', Math.PI * 0.5, 5));
    P.push(box(0.68, 0.64, 0.94, -3.56, 3.06, 0, TRIM));
    P.push(box(1.15, 0.22, 0.42, -3.88, 1.72, 0, ALUM, 0, 0, 0.42, 0, 5));
    for (const lz of [0.56, 0.84]) P.push(cyl(0.022, 0.022, 2.15, 6, -3.68, 2.02, lz, CHRM, 0, 0, 'y', 0, 3));
    return mergeGeometries(P);
  };

  /* 3. TRUK TANGKI BBM PERTAMINA / AIR (truckTank) */
  const buildTruckTank = () => {
    const P = [];
    const PERT_RED = [0.84, 0.08, 0.10];
    const PERT_WHT = [0.96, 0.96, 0.97];
    const PERT_BLU = [0.06, 0.34, 0.74];
    addTruckCab(P, PERT_RED, 0, 0, true);
    /* Smooth 16-sided elliptical pressurized fuel tank + welded reinforcing hoop rings + dished end domes + rear access ladder */
    const tankBody = new THREE.CylinderGeometry(1.06, 1.06, 5.15, 16);
    tankBody.rotateZ(Math.PI * 0.5);
    tankBody.scale(1, 0.86, 1.08);
    tankBody.translate(-1.26, 2.08, 0);
    P.push(prep(tankBody, PERT_WHT, 0, 0, 0));
    const redBand = new THREE.CylinderGeometry(1.072, 1.072, 1.65, 16);
    redBand.rotateZ(Math.PI * 0.5);
    redBand.scale(1, 0.86, 1.08);
    redBand.translate(-2.98, 2.08, 0);
    P.push(prep(redBand, PERT_RED, 0, 0, 0));
    const bluBand = new THREE.CylinderGeometry(1.076, 1.076, 0.42, 16);
    bluBand.rotateZ(Math.PI * 0.5);
    bluBand.scale(1, 0.86, 1.08);
    bluBand.translate(-1.96, 2.08, 0);
    P.push(prep(bluBand, PERT_BLU, 0, 0, 0));
    /* Welded structural tank cradle saddles + circumferential reinforcing hoop bands */
    for (const hx of [-3.4, -1.8, -0.2, 1.0]) {
      const hoop = new THREE.CylinderGeometry(1.084, 1.084, 0.08, 16);
      hoop.rotateZ(Math.PI * 0.5); hoop.scale(1, 0.86, 1.08); hoop.translate(hx, 2.08, 0);
      P.push(prep(hoop, ALUM, 0, 0, 5));
      P.push(box(0.18, 0.42, 1.56, hx, 1.08, 0, TRIM));
    }
    for (const ex of [-3.84, 1.32]) {
      P.push(ball(1.02, ex, 2.08, 0, ex < 0 ? PERT_RED : PERT_WHT, 0, 0, 0.36, 0.86, 1.08, 0));
    }
    /* Top safety walkway catwalk + 3 circular manhole domes + side bottom-loading manifold cabinet + rear ladder */
    P.push(box(4.85, 0.08, 0.76, -1.26, 3.04, 0, ALUM, 0, 0, 0, 0, 5));
    for (const mx of [-2.85, -1.26, 0.32]) {
      P.push(cyl(0.24, 0.24, 0.18, 12, mx, 3.12, 0, TRIM, 0, 0, 'y', 0, 4));
      P.push(cyl(0.18, 0.18, 0.06, 10, mx, 3.22, 0, CHRM, 0, 0, 'y', 0, 3));
    }
    for (const sd of [-1, 1]) {
      P.push(box(4.80, 0.055, 0.05, -1.26, 3.22, sd * 0.42, CHRM, 0, 0, 0, 0, 3));
      for (const px of [-3.5, -1.26, 0.98]) P.push(cyl(0.02, 0.02, 0.20, 6, px, 3.12, sd * 0.42, CHRM, 0, 0, 'y', 0, 3));
      P.push(cyl(0.11, 0.11, 4.45, 10, -1.24, 1.24, sd * 1.08, ALUM, 0, 0, 'z', Math.PI * 0.5, 5));
    }
    P.push(box(1.18, 0.56, 0.38, -0.45, 1.18, -0.96, [0.16, 0.18, 0.22])); // bottom-loading valve box
    for (const lz of [-0.22, 0.22]) P.push(cyl(0.022, 0.022, 2.18, 6, -4.20, 2.00, lz, CHRM, 0, 0, 'y', 0, 3)); // rear ladder
    P.push(box(0.22, 0.24, 2.18, -4.08, 0.64, 0, PERT_RED));
    return mergeGeometries(P);
  };

  /* 4. DUMP TRUCK PROYEK PASIR/TANAH (truckDump) */
  const buildTruckDump = () => {
    const P = [];
    const GRAVEL = [0.34, 0.30, 0.25];
    addTruckCab(P, [1, 1, 1], 1, 0, true);
    /* Sloped angular steel dump hopper bed + overhanging cab shield */
    P.push(ext([
      [-3.94, 1.04], [1.46, 1.04], [1.46, 2.52], [2.42, 2.94],
      [2.42, 3.08], [1.34, 2.74], [-3.82, 2.66], [-4.06, 1.48]
    ], 2.24, 0.04, [1, 1, 1], 0, 2, 0, 4));
    /* Heavy structural steel vertical stiffening ribs on sides */
    for (const rx of [-3.35, -2.15, -0.95, 0.25, 1.32]) {
      P.push(box(0.14, 1.54, 2.36, rx, 1.84, 0, [0.22, 0.23, 0.25], 0, 0, 0, 0, 4));
    }
    /* Mounded dark sand/gravel/earth load heaped inside dump bed */
    P.push(ext([
      [-3.55, 2.56], [1.18, 2.56], [0.40, 3.16], [-1.30, 3.28], [-2.90, 3.04]
    ], 1.96, 0.06, GRAVEL, 0, 0, 0, 4));
    return mergeGeometries(P);
  };

  /* 5. TRUK SAMPAH PEMPROV DKI ORANYE (truckSampah) */
  const buildTruckSampah = () => {
    const P = [];
    const DKI_ORG = [0.95, 0.40, 0.12];
    const DKI_WHT = [0.95, 0.95, 0.94];
    addTruckCab(P, DKI_ORG, 0, 0, false);
    /* Ribbed municipal compactor body in unmistakable Pemprov DKI Orange + white stripe */
    P.push(box(4.25, 1.98, 2.30, -0.58, 2.02, 0, DKI_ORG, 0, 0, 0, 0, 0));
    P.push(box(4.28, 0.34, 2.34, -0.58, 2.06, 0, DKI_WHT, 0, 0, 0, 0, 0));
    for (const rx of [-2.40, -1.20, 0.0, 1.20]) {
      P.push(box(0.12, 1.92, 2.36, rx, 2.02, 0, [0.78, 0.32, 0.09], 0, 0, 0, 0, 4));
    }
    /* Signature angled rear hydraulic compactor hopper tailgate + twin external lift cylinders + worker grab handles & steps */
    P.push(ext([
      [-3.98, 1.02], [-2.70, 1.02], [-2.70, 3.02], [-3.44, 2.98], [-4.06, 1.92]
    ], 2.24, 0.04, DKI_ORG, 0, 0, 0, 0));
    for (const sd of [-1, 1]) {
      P.push(cyl(0.065, 0.065, 1.38, 8, -2.74, 2.38, sd * 1.20, CHRM, 0, 0, 'z', 0.52, 3)); // hydraulic tailgate lift ram
      P.push(cyl(0.025, 0.025, 0.92, 6, -4.06, 1.56, sd * 1.04, CHRM, 0, 0, 'y', 0, 3)); // worker rear grab rail
    }
    P.push(box(0.28, 0.08, 2.10, -4.10, 0.58, 0, ALUM, 0, 0, 0, 0, 5));
    /* Glowing amber municipal warning beacon on cab roof */
    P.push(box(0.24, 0.16, 0.62, 2.86, 2.74, 0, AMB, 3));
    return mergeGeometries(P);
  };

  /* 6. MOBIL PEMADAM KEBAKARAN DAMKAR GULKARMAT DKI JAKARTA 112 (truckFire — SCULPTED NON-BRICK!) */
  const buildTruckFire = () => {
    const P = [];
    const FIRE_RED = [0.80, 0.07, 0.09];
    const FIRE_WHT = [0.97, 0.97, 0.97];
    const BRASS = [0.85, 0.68, 0.22];
    /* Heavy ladder chassis + front bumper w/ recessed fog lights & tow hooks */
    P.push(box(7.50, 0.26, 1.04, -0.30, 0.84, 0, TRIM));
    P.push(box(0.36, 0.42, 2.34, 3.86, 0.70, 0, FIRE_WHT));
    /* 1) SEPARATE SCULPTED DOUBLE-CREW CAB (rounded nose & crowned roof, distinct cab-to-body separation!) */
    P.push(ext([
      [0.86, 0.90], [3.76, 0.90], [3.88, 1.14], [3.84, 1.72],
      [3.66, 2.80], [3.44, 2.92], [0.92, 2.92], [0.84, 2.78]
    ], 2.22, 0.07, FIRE_RED, 0, 0, 0, -1, { noseTaper: 0.09, tailTaper: 0, crownY: 0.04, swell: 0.015 }));
    P.push(ext([[3.68, 1.72], [3.85, 1.72], [3.68, 2.72], [3.54, 2.72]], 2.08, 0.0, DK, 0, 0, 0, 1));
    P.push(box(2.26, 0.68, 2.42, 2.26, 2.24, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(0.14, 0.74, 2.44, 2.22, 2.24, 0, FIRE_RED)); // crisp B-pillar separating front & crew doors!
    /* 2) CENTRAL PUMP CONTROL CONSOLE BAY (visible architectural gap between cab and hose apparatus!) */
    P.push(box(0.58, 1.76, 2.12, 0.50, 1.82, 0, [0.16, 0.18, 0.21], 0, 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(0.46, 0.94, 0.06, 0.50, 1.76, sd * 1.08, ALUM, 0, 0, 0, 0, 5)); // stainless pump control panel
      for (const py of [1.44, 1.66]) P.push(cyl(0.08, 0.08, 0.14, 8, 0.50, py, sd * 1.14, BRASS, 0, 0, 'x', Math.PI * 0.5, 3)); // brass hose discharge couplings!
    }
    /* 3) SCULPTED REAR APPARATUS BODY w/ Recessed 3D Brushed-Aluminum Roller Shutter Bays & Structural Framing! */
    P.push(ext([
      [-4.04, 0.94], [0.22, 0.94], [0.22, 2.94], [-3.88, 2.94], [-4.06, 2.78]
    ], 2.26, 0.05, FIRE_RED, 0, 0, 0, -1, { noseTaper: 0, tailTaper: 0.04, crownY: 0.03, swell: 0.015 }));
    for (const lx of [-3.22, -1.86, -0.50]) {
      /* Recessed roller shutter pockets + horizontal aluminum slat ribs + lower pull bar */
      P.push(box(1.06, 1.24, 2.37, lx, 1.76, 0, ALUM, 0, 0, 0, 0, 5));
      for (let sy = 1.28; sy <= 2.26; sy += 0.16) P.push(box(1.02, 0.025, 2.39, lx, sy, 0, [0.58, 0.60, 0.64], 0, 0, 0, 0, 5));
      P.push(box(0.84, 0.045, 2.40, lx, 1.22, 0, CHRM, 0, 0, 0, 0, 3));
    }
    /* 4) ARTICULATED ROOFTOP WATER-CANNON MONITOR TURRET + GANTRY EXTENSION LADDER! */
    P.push(cyl(0.18, 0.24, 0.34, 10, -0.45, 3.14, 0, FIRE_RED, 0, 0, 'y', 0, 0)); // turret riser
    P.push(cyl(0.11, 0.11, 0.56, 10, -0.22, 3.36, 0, BRASS, 0, 0, 'z', Math.PI * 0.5 - 0.32, 3)); // swivel water cannon nozzle!
    for (const gx of [-3.40, -1.20, 0.05]) P.push(box(0.12, 0.22, 0.96, gx, 3.04, 0.32, TRIM)); // ladder gantry cradles
    for (const lz of [-0.04, 0.68]) P.push(box(5.10, 0.12, 0.07, -1.60, 3.16, lz, ALUM, 0, 0, 0, 0, 5));
    for (let rx = -3.95; rx <= 0.75; rx += 0.52) P.push(box(0.05, 0.05, 0.72, rx, 3.16, 0.32, CHRM, 0, 0, 0, 0, 3));
    /* Flashing BLUE + RED roof emergency lightbar on brackets + front grille strobes! */
    P.push(box(0.28, 0.07, 1.56, 3.18, 3.00, 0, TRIM));
    P.push(box(0.24, 0.18, 0.56, 3.18, 3.12, -0.44, STR_RED, 5));
    P.push(box(0.24, 0.18, 0.56, 3.18, 3.12, 0.44, STR_BLU, 4));
    P.push(box(0.10, 0.14, 0.28, 3.92, 1.38, -0.42, STR_RED, 5));
    P.push(box(0.10, 0.14, 0.28, 3.92, 1.38, 0.42, STR_BLU, 4));
    for (const sd of [-1, 1]) {
      P.push(box(0.14, 0.44, 0.09, 3.52, 2.10, sd * 1.28, TRIM));
      P.push(box(0.12, 0.22, 0.38, 3.92, 0.74, sd * 0.84, HEAD, 1));
      P.push(box(0.10, 0.24, 0.40, -4.08, 0.92, sd * 0.88, TAIL, 2));
    }
    wheelSet(P, [2.78], 1.02, 0.47, 0.28, null, CHRM, false);
    wheelSet(P, [-1.52, -2.72], 1.02, 0.47, 0.26, null, CHRM, true);
    return mergeGeometries(P);
  };

  /* =====================================================================
     D. NEW 11.6m BUSES (Physics Class `coach`: front 5.8, rear 5.8)
        1) Bus Tingkat Wisata Jakarta Explorer (Double-Decker 4.15m!)
        2) Bus Pariwisata / AKAP Jetbus SHD (Double-Glass Super High Decker!)
        3) Single-Deck TransJakarta Metrotrans / Bus Listrik / Damri!
     ===================================================================== */
  const buildBusDouble = () => {
    const P = [];
    /* Iconic 4.15m-tall Jakarta Explorer Double-Decker Sightseeing Bus (BW1/BW2/BW4)! */
    P.push(box(11.30, 0.24, 2.40, 0, 0.42, 0, BUMP));
    /* Lower deck sculpted aerodynamic double-decker hull */
    P.push(ext([
      [-5.68, 0.44], [5.58, 0.44], [5.72, 0.72], [5.68, 2.28], [-5.68, 2.28]
    ], 2.42, 0.06, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.06, tailTaper: 0.04, crownY: 0.02, swell: 0.015 }));
    /* Upper deck: white panoramic forward cabin + open-air rear terrace viewing deck! */
    P.push(ext([
      [-5.68, 2.22], [5.66, 2.22], [5.52, 3.96], [5.24, 4.12],
      [-0.50, 4.12], [-0.56, 3.16], [-5.68, 3.16]
    ], 2.40, 0.06, TJW, 0, 0, 0, -1, { noseTaper: 0.06, tailTaper: 0.04, crownY: 0.05, swell: 0.015 }));
    /* Beveled aerodynamic roof AC pod on forward covered deck */
    P.push(ext([[0.35, 4.14], [3.85, 4.14], [3.50, 4.38], [0.70, 4.38]], 1.66, 0.04, [0.84, 0.86, 0.88], 0, 0, 0, 4));
    /* Upper deck open-top rear viewing railing + colorful tour passenger seats visible! */
    for (const sd of [-1, 1]) {
      P.push(box(5.10, 0.07, 0.07, -3.12, 3.44, sd * 1.18, CHRM, 0, 0, 0, 0, 3));
      P.push(box(5.05, 0.42, 0.06, -3.12, 3.18, sd * 1.18, DK, 0, 0, 0, 0, 1)); // tinted wind guard
    }
    for (let sx = -5.1; sx <= -1.2; sx += 0.92) {
      for (const sd of [-1, 1]) {
        /* Contoured 2-part open-top sightseeing bench (base cushion + angled reclined backrest + chrome grab bar) */
        P.push(box(0.42, 0.14, 0.74, sx + 0.08, 2.74, sd * 0.66, [0.16, 0.18, 0.22], 0, 0, 0, 0, 4));
        P.push(box(0.12, 0.56, 0.72, sx - 0.12, 3.06, sd * 0.66, [1, 1, 1], 0, 1, 0.18, 0, 4));
        P.push(cyl(0.018, 0.018, 0.72, 6, sx - 0.17, 3.35, sd * 0.66, CHRM, 0, 0, 'x', Math.PI * 0.5, 3));
      }
    }
    /* Crisp wraparound lower & upper panoramic glass bands (proud of sculpted swell!) */
    P.push(box(10.65, 0.86, 2.60, 0.08, 1.62, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(5.96, 1.02, 2.58, 2.58, 3.24, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(0.10, 1.08, 2.26, 5.66, 1.56, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(0.10, 1.12, 2.22, 5.56, 3.26, 0, DK, 0, 0, 0.08, 0, 1));
    P.push(box(0.08, 0.24, 1.58, 5.68, 2.38, 0, AMB, 3));
    for (const sd of [-1, 1]) {
      P.push(box(0.12, 0.20, 0.42, 5.74, 0.78, sd * 0.86, HEAD, 1));
      P.push(box(0.10, 0.34, 0.32, -5.74, 1.04, sd * 0.92, TAIL, 2));
      P.push(box(0.24, 0.34, 0.10, 5.84, 2.08, sd * 1.24, TRIM)); // stalk mirrors
    }
    wheelSet(P, [3.65], 1.08, 0.48, 0.28, 1.14, CHRM, false);
    wheelSet(P, [-2.55, -3.80], 1.08, 0.48, 0.26, 1.14, CHRM, true);
    return mergeGeometries(P);
  };

  const buildBusCoach = () => {
    const P = [];
    /* Indonesian Karoseri Jetbus SHD (Super High Decker 3.76m) Pariwisata / AKAP! */
    P.push(box(11.30, 0.22, 2.40, 0, 0.44, 0, BUMP));
    P.push(ext([
      [-5.66, 0.48], [5.52, 0.48], [5.72, 0.82], [5.64, 2.38],
      [5.38, 3.54], [5.08, 3.66], [-5.46, 3.66], [-5.68, 3.44]
    ], 2.40, 0.08, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.07, tailTaper: 0.04, crownY: 0.05, swell: 0.02 }));
    /* White upper crown + signature Jetbus SHD double-glass windshield & chrome "selendang" side boomerang! */
    P.push(box(10.82, 1.14, 2.62, -0.06, 2.74, 0, DK, 0, 0, 0, 0, 1));
    P.push(ext([[5.36, 1.44], [5.66, 1.44], [5.40, 3.48], [5.16, 3.48]], 2.24, 0.0, DK, 0, 0, 0, 1));
    /* Iconic Jetbus horizontal front windshield brow ("bando") splitting upper & lower glass */
    P.push(box(0.14, 0.16, 2.36, 5.56, 2.66, 0, [1, 1, 1], 0, 1));
    P.push(box(0.10, 0.22, 1.44, 5.54, 2.86, 0, AMB, 3)); // glowing front LED PO board
    /* Chrome "selendang" side trim & lower luggage compartment door seams */
    for (const sd of [-1, 1]) {
      P.push(box(2.20, 0.14, 0.06, 3.95, 2.56, sd * 1.315, CHRM, 0, 0, -0.34, 0, 3));
      P.push(box(5.40, 0.05, 0.05, 0.20, 1.54, sd * 1.315, CHRM, 0, 0, 0, 0, 3));
      P.push(box(0.14, 0.22, 0.46, 5.74, 0.86, sd * 0.86, HEAD, 1));
      P.push(box(0.10, 0.36, 0.38, -5.74, 1.18, sd * 0.88, TAIL, 2));
      P.push(box(0.26, 0.34, 0.10, 5.84, 2.20, sd * 1.24, TRIM));
    }
    /* Streamlined beveled SHD rooftop AC condenser pod */
    P.push(ext([[-2.2, 3.68], [2.4, 3.68], [1.95, 3.98], [-1.75, 3.98]], 1.66, 0.04, TJW, 0, 0, 0, 4));
    wheelSet(P, [3.62], 1.08, 0.49, 0.28, 1.14, CHRM, false);
    wheelSet(P, [-2.70, -3.92], 1.08, 0.49, 0.26, 1.14, CHRM, true);
    return mergeGeometries(P);
  };

  const buildBusSingle = () => {
    const P = [];
    /* 11.6m Modern Low-Floor Single-Deck City Bus (Metrotrans / Bus Listrik BYD / Damri Bandara) */
    P.push(box(11.35, 0.18, 2.40, 0, 0.36, 0, BUMP));
    P.push(ext([
      [-5.68, 0.38], [5.58, 0.38], [5.74, 0.72], [5.66, 2.86],
      [5.44, 3.16], [-5.50, 3.16], [-5.70, 2.94]
    ], 2.40, 0.06, TJW, 0, 0, 0, -1, { noseTaper: 0.07, tailTaper: 0.04, crownY: 0.05, swell: 0.02 }));
    /* Painted lower livery skirt (Metrotrans orange/blue, Bus Listrik EV teal/blue, Damri navy) */
    P.push(box(11.38, 0.72, 2.58, -0.02, 0.92, 0, [1, 1, 1], 0, 1));
    /* Sleek wraparound dark panoramic glass + front raked windshield + LED route matrix */
    P.push(box(10.88, 1.14, 2.59, -0.02, 2.26, 0, DK, 0, 0, 0, 0, 1));
    P.push(box(0.10, 1.38, 2.26, 5.68, 2.12, 0, DK, 0, 0, 0.08, 0, 1));
    P.push(box(0.08, 0.26, 1.72, 5.68, 2.94, 0, AMB, 3));
    /* Electric Bus / Metrotrans streamlined beveled rooftop battery & HVAC shroud */
    P.push(ext([[-3.85, 3.18], [3.55, 3.18], [3.15, 3.46], [-3.45, 3.46]], 1.86, 0.04, [0.90, 0.92, 0.94], 0, 0, 0, 4));
    P.push(box(6.90, 0.07, 1.94, -0.15, 3.24, 0, [1, 1, 1], 0, 1));
    for (const sd of [-1, 1]) {
      P.push(box(0.12, 0.20, 0.42, 5.76, 0.78, sd * 0.86, HEAD, 1));
      P.push(box(0.10, 0.34, 0.34, -5.74, 1.06, sd * 0.90, TAIL, 2));
      P.push(box(0.24, 0.32, 0.10, 5.84, 1.98, sd * 1.24, TRIM));
    }
    wheelSet(P, [3.60, -3.15], 1.08, 0.48, 0.28, 1.14, CHRM, false);
    return mergeGeometries(P);
  };

  /* =====================================================================
     E. 5 NEW MOTORCYCLE + DIVERSE JAKARTA RIDER SUBTYPES
     ===================================================================== */

  /* 1. OJOL DELIVERY (motoOjol): Green/Orange Jacket + Matching Brand Helmet + Rear Insulated Delivery Box! */
  const buildMotoOjol = () => {
    const P = [];
    addScooterBase(P, 2, [1, 1, 1], true);
    /* Handlebar smartphone GPS mount */
    P.push(box(0.04, 0.14, 0.08, 0.48, 1.15, -0.08, TRIM, 0, 0, -0.25));
    /* Rider in matching brand jacket + brand helmet (both aPaint = 1 -> Gojek/Grab green or ShopeeFood orange!) */
    addRider(P, { x: -0.06, ySeat: 0.80, lean: -0.14, jacketPt: 1, helmetPt: 1, hasBackpack: false });
    /* Large insulated food/express thermal delivery box mounted on rear rack */
    P.push(box(0.46, 0.46, 0.48, -0.64, 1.08, 0, [1, 1, 1], 0, 1, 0, 0, 4));
    P.push(box(0.48, 0.08, 0.50, -0.64, 1.32, 0, TRIM, 0, 0, 0, 0, 4)); // insulated lid rim
    P.push(box(0.49, 0.06, 0.51, -0.64, 1.08, 0, [0.95, 0.96, 0.96], 0, 0, 0, 0, 4)); // reflective band
    return mergeGeometries(P);
  };

  /* 2. MOTOR BONCENGAN 2 ORANG (motoPillion): Driver + Pillion Passenger w/ Contrasting Outfits! */
  const buildMotoPillion = () => {
    const P = [];
    addScooterBase(P, 0, [0.16, 0.17, 0.20], true);
    /* Driver slightly forward (jacket = aPaint 1, helmet = aPaint 3) */
    addRider(P, { x: 0.02, ySeat: 0.80, lean: -0.14, jacketPt: 1, helmetPt: 3, footX: 0.24, footY: 0.34 });
    /* Pillion passenger sitting behind! (outfit = aPaint 2 contrasting color, helmet = fixed clean light/dark or aPaint 3) */
    addRider(P, {
      x: -0.44, ySeat: 0.84, lean: -0.06,
      jacketPt: 2, helmetPt: 0, helmetCol: [0.88, 0.88, 0.90],
      isPillion: true, footX: -0.24, footY: 0.36, footZ: 0.24
    });
    return mergeGeometries(P);
  };

  /* 3. MAXI SCOOTER (motoMaxi: Yamaha NMAX / Honda PCX / ADV) */
  const buildMotoMaxi = () => {
    const P = [];
    /* Fat maxi-scooter wheels */
    for (const x of [0.72, -0.66]) {
      P.push(cyl(0.30, 0.30, 0.16, 10, x, 0.30, 0, [0.05, 0.052, 0.056], 0, 0, 'x', Math.PI * 0.5, 2));
      P.push(cyl(0.17, 0.17, 0.17, 8, x, 0.30, 0, CHRM, 0, 0, 'x', Math.PI * 0.5, 3));
    }
    /* Wide bulbous touring front cowl + center tunnel + sculpted maxi side panels (aPaint = 2) */
    P.push(ext([
      [0.36, 0.36], [0.84, 0.44], [0.94, 0.78], [0.76, 1.12], [0.50, 1.12], [0.34, 0.64]
    ], 0.54, 0.04, [1, 1, 1], 0, 2));
    /* Tall tinted clear maxi touring windscreen! */
    P.push(box(0.06, 0.42, 0.42, 0.68, 1.28, 0, DK, 0, 0, 0.36, 0, 1));
    /* Center frame tunnel + stepped two-tier touring saddle + wide rear body */
    P.push(box(0.84, 0.28, 0.44, 0.02, 0.48, 0, TRIM, 0, 0, 0, 0, 4));
    P.push(ext([
      [-0.94, 0.58], [-0.14, 0.46], [-0.08, 0.78], [-0.88, 0.88]
    ], 0.48, 0.035, [1, 1, 1], 0, 2));
    P.push(box(0.86, 0.16, 0.40, -0.32, 0.84, 0, [0.08, 0.085, 0.10], 0, 0, 0.06, 0, 4));
    P.push(cyl(0.07, 0.058, 0.58, 7, -0.48, 0.40, 0.24, TRIM, 0, 0, 'z', Math.PI * 0.5 + 0.18, 4));
    P.push(box(0.08, 0.14, 0.32, 0.94, 0.86, 0, HEAD, 1));
    P.push(box(0.08, 0.14, 0.30, -0.96, 0.76, 0, TAIL, 2));
    /* Upright touring commuter rider */
    addRider(P, { x: -0.14, ySeat: 0.84, lean: -0.08, jacketPt: 1, helmetPt: 3, gripX: 0.42, gripY: 1.08, gripZ: 0.32, footX: 0.24, footY: 0.36, hasBackpack: true });
    return mergeGeometries(P);
  };

  /* 4. MOTOR SPORT / NAKED / MOGE (motoSport: CBR / Ninja / R15 + Tucked Sport Rider!) */
  const buildMotoSport = () => {
    const P = [];
    /* Larger 17-inch sport wheels + fat rear tire */
    P.push(cyl(0.32, 0.32, 0.14, 10, 0.72, 0.32, 0, [0.05, 0.052, 0.056], 0, 0, 'x', Math.PI * 0.5, 2));
    P.push(cyl(0.20, 0.20, 0.15, 8, 0.72, 0.32, 0, [0.76, 0.78, 0.82], 0, 0, 'x', Math.PI * 0.5, 3));
    P.push(cyl(0.32, 0.32, 0.18, 10, -0.68, 0.32, 0, [0.05, 0.052, 0.056], 0, 0, 'x', Math.PI * 0.5, 2));
    P.push(cyl(0.20, 0.20, 0.19, 8, -0.68, 0.32, 0, [0.76, 0.78, 0.82], 0, 0, 'x', Math.PI * 0.5, 3));
    /* Inverted gold forks + exposed engine block + trellis frame */
    for (const sd of [-1, 1]) {
      P.push(cyl(0.028, 0.024, 0.64, 6, 0.60, 0.60, sd * 0.10, [0.82, 0.68, 0.22], 0, 0, 'z', 0.36, 3));
    }
    P.push(box(0.56, 0.40, 0.34, 0.04, 0.48, 0, [0.14, 0.15, 0.17], 0, 0, 0, 0, 4)); // engine
    /* Aggressive sculpted fuel tank hump + full side fairing + pointed sport nose (aPaint = 2) */
    P.push(ext([
      [0.24, 0.44], [0.84, 0.56], [0.96, 0.86], [0.68, 1.06], [0.34, 1.02], [-0.14, 0.86], [-0.18, 0.56]
    ], 0.44, 0.03, [1, 1, 1], 0, 2));
    /* Low tinted bubble windscreen */
    P.push(box(0.22, 0.16, 0.32, 0.76, 1.08, 0, DK, 0, 0, 0.62, 0, 1));
    /* Sharp upswept split sport tail cowl + angled race exhaust muffler */
    P.push(ext([
      [-0.98, 0.98], [-0.42, 0.76], [-0.14, 0.78], [-0.88, 1.06]
    ], 0.30, 0.025, [1, 1, 1], 0, 2));
    P.push(cyl(0.06, 0.045, 0.56, 7, -0.52, 0.48, 0.20, CHRM, 0, 0, 'z', Math.PI * 0.5 + 0.36, 3));
    P.push(box(0.08, 0.11, 0.28, 0.96, 0.84, 0, HEAD, 1));
    P.push(box(0.07, 0.09, 0.20, -0.98, 0.98, 0, TAIL, 2));
    /* Forward-leaning tucked sport rider + full-face aero helmet */
    addRider(P, {
      x: -0.22, ySeat: 0.82, lean: -0.58,
      jacketPt: 1, helmetPt: 3, isSport: true,
      gripX: 0.44, gripY: 0.92, gripZ: 0.28, footX: -0.26, footY: 0.42, footZ: 0.22
    });
    return mergeGeometries(P);
  };

  /* 5. MOTOR KURIR PAKET / GALON AQUA & LPG (motoCargo) */
  const buildMotoCargo = () => {
    const P = [];
    const AQUA_BLU = [0.16, 0.56, 0.88];
    const AQUA_CAP = [0.06, 0.28, 0.64];
    const PARCEL = [0.68, 0.52, 0.34];
    const SACK = [0.18, 0.24, 0.30];
    addScooterBase(P, 2, [1, 1, 1], true);
    /* Commuter/courier rider leaning slightly forward */
    addRider(P, { x: -0.02, ySeat: 0.80, lean: -0.14, jacketPt: 1, helmetPt: 3 });
    /* Wide iconic Indonesian "keranjang obrok" dual side cargo pannier bags + steel frame */
    P.push(box(0.62, 0.10, 0.86, -0.58, 0.84, 0, SACK, 0, 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(0.62, 0.44, 0.26, -0.58, 0.72, sd * 0.34, SACK, 0, 0, 0, 0, 4));
      /* Bright blue 19L Aqua water gallons protruding unmistakably from each side basket! */
      P.push(cyl(0.135, 0.135, 0.38, 8, -0.56, 1.04, sd * 0.34, AQUA_BLU, 0, 0, 'y', 0, 1));
      P.push(cyl(0.055, 0.075, 0.10, 7, -0.56, 1.26, sd * 0.34, AQUA_CAP, 0, 0, 'y', 0, 0));
    }
    /* Stacked brown cardboard courier parcel strapped in center */
    P.push(box(0.46, 0.36, 0.40, -0.58, 1.08, 0, PARCEL, 0, 0, 0, 0, 4));
    return mergeGeometries(P);
  };

  /* =====================================================================
     F. CLASSIC JAKARTA PARATRANSIT: BAJAJ ORANYE (bajajOrg) & ANGKOT (angkot)
     ===================================================================== */
  const buildBajajOrg = () => {
    const P = [];
    const ORG = [0.88, 0.30, 0.08];
    const CANVAS = [0.14, 0.13, 0.12];
    const CREAM = [0.88, 0.84, 0.74];
    /* Classic retro rounded orange Jakarta 3-wheel Bajaj */
    P.push(ext([
      [-1.08, 0.28], [0.82, 0.28], [1.14, 0.44], [1.16, 0.96],
      [0.72, 1.02], [-1.06, 0.96], [-1.14, 0.56]
    ], 1.24, 0.06, ORG, 0, 0));
    /* Classic chrome front bumper + protruding rounded front fender */
    P.push(box(0.12, 0.08, 1.18, 1.22, 0.46, 0, CHRM, 0, 0, 0, 0, 3));
    P.push(cyl(0.24, 0.24, 0.22, 8, 0.94, 0.38, 0, ORG, 0, 0, 'x', Math.PI * 0.5));
    /* Slanted split windshield frame */
    P.push(box(0.08, 0.58, 1.08, 0.86, 1.32, 0, DK, 0, 0, 0.14, 0, 1));
    P.push(box(0.10, 0.62, 0.08, 0.84, 1.32, 0, ORG, 0, 0, 0.14));
    /* Domed dark canvas soft-top roof + cream side curtain roll */
    P.push(ext([
      [-1.12, 1.66], [0.78, 1.66], [0.64, 1.84], [-1.02, 1.84]
    ], 1.32, 0.04, CANVAS, 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(0.08, 0.78, 0.08, -1.04, 1.30, sd * 0.60, ORG));
      P.push(box(0.08, 0.76, 0.08, 0.54, 1.30, sd * 0.58, ORG));
      P.push(box(1.52, 0.10, 0.08, -0.26, 1.64, sd * 0.64, CREAM, 0, 0, 0, 0, 4));
      P.push(box(0.06, 0.12, 0.22, -1.16, 0.74, sd * 0.44, TAIL, 2));
    }
    /* Visible driver silhouette inside open Bajaj cab! */
    P.push(cap(0.13, 0.28, 0.24, 1.12, 0, [0.22, 0.34, 0.52], 0, 0, 0, 0, 4));
    P.push(ball(0.11, 0.26, 1.44, 0, SKIN, 0, 0, 1, 1.08, 0.96, 4));
    P.push(box(0.08, 0.16, 0.20, 1.20, 0.86, 0, HEAD, 1)); // iconic round single center headlamp!
    /* 1 front wheel + 2 rear wheels */
    P.push(cyl(0.22, 0.22, 0.13, 8, 0.94, 0.22, 0, [0.05, 0.05, 0.06], 0, 0, 'x', Math.PI * 0.5, 2));
    wheelSet(P, [-0.74], 0.58, 0.22, 0.13, null, CHRM);
    return mergeGeometries(P);
  };

  const buildAngkot = () => {
    const P = [];
    const ANG_YEL = [0.96, 0.80, 0.12];
    const ROOF_W = [0.94, 0.95, 0.94];
    /* Classic Jakarta Suzuki Carry / Gran Max Angkot (body = instanceColor turquoise/maroon/red!) */
    P.push(box(3.86, 0.14, 1.56, 0, 0.30, 0, BUMP));
    P.push(ext([
      [-1.96, 0.34], [1.86, 0.34], [2.00, 0.54], [1.96, 1.12],
      [1.68, 1.78], [1.46, 1.88], [-1.84, 1.88], [-1.98, 1.72]
    ], 1.54, 0.05, [1, 1, 1], 0, 1, 0, -1, { noseTaper: 0.12, tailTaper: 0.07, crownY: 0.035, swell: 0.025, wheelXs: [1.26, -1.24], wheelR: 0.28 }));
    addWheelFlares(P, [1.26, -1.24], 0.30, 0.29, 0.78);
    /* Crisp white roof crown + bold yellow Angkot route stripe along waist */
    P.push(box(3.38, 0.10, 1.52, -0.18, 1.88, 0, ROOF_W, 0, 0));
    P.push(box(3.98, 0.16, 1.66, -0.02, 0.96, 0, ANG_YEL, 0, 0));
    /* Iconic front roof route signboard ("M01 / C01 / D01") */
    P.push(box(0.20, 0.16, 0.78, 1.46, 1.98, 0, ANG_YEL, 3));
    /* Windshield & passenger side glass */
    P.push(ext([[1.82, 1.14], [1.96, 1.14], [1.68, 1.76], [1.56, 1.76]], 1.44, 0.0, DK, 0, 0, 0, 1));
    P.push(box(3.26, 0.54, 1.66, -0.26, 1.44, 0, DK, 0, 0, 0, 0, 1));
    /* Unmistakable dark open sliding passenger doorway on LHT curb side (-Z)! */
    P.push(box(0.86, 1.14, 0.08, -0.22, 1.10, -0.80, [0.05, 0.055, 0.07], 0, 0, 0, 0, 4));
    for (const sd of [-1, 1]) {
      P.push(box(0.10, 0.16, 0.28, 2.02, 0.78, sd * 0.54, HEAD, 1));
      P.push(box(0.08, 0.26, 0.24, -2.00, 0.84, sd * 0.60, TAIL, 2));
      P.push(box(0.12, 0.18, 0.08, 1.72, 1.34, sd * 0.88, TRIM));
    }
    wheelSet(P, [1.26, -1.24], 0.70, 0.28, 0.18, 0.74, CHRM);
    return mergeGeometries(P);
  };

  /* Lean Lo-LOD box versions (zoom < 1.25) so distant GPU cost stays razor-thin! */
  return {
    evMicro: buildEvMicro(),
    _evMicroBox: vehGeo([[2.96, 0.74, 1.48, 0, 0.66, 0, [1, 1, 1], 0, 1], [2.40, 0.56, 1.38, -0.10, 1.30, 0, DK, 0, 0, 1], [2.04, 0.08, 1.26, -0.18, 1.60, 0, TRIM], [0.08, 0.10, 1.32, 1.50, 0.90, 0, HEAD, 1], [0.08, 0.10, 1.28, -1.50, 0.92, 0, TAIL, 2], ...boxWheels([0.98, -0.98], 0.68, 0.26, 0.18)]),

    patwal: buildPatwal(),
    _patwalBox: vehGeo([[4.44, 0.76, 1.82, 0, 0.74, 0, [0.95, 0.96, 0.97], 0], [4.46, 0.24, 1.85, 0, 0.76, 0, [0.05, 0.18, 0.46], 0], [2.66, 0.60, 1.64, -0.26, 1.40, 0, DK, 0, 0, 1], [0.24, 0.14, 0.44, -0.18, 1.86, -0.30, STR_BLU, 4], [0.24, 0.14, 0.44, -0.18, 1.86, 0.30, STR_RED, 5], [0.09, 0.16, 0.36, 2.24, 0.86, 0.60, HEAD, 1], [0.09, 0.16, 0.36, 2.24, 0.86, -0.60, HEAD, 1], [0.09, 0.18, 0.40, -2.24, 0.94, 0.60, TAIL, 2], [0.09, 0.18, 0.40, -2.24, 0.94, -0.60, TAIL, 2], ...boxWheels([1.40, -1.38], 0.84, 0.35, 0.24)]),

    ambulance: buildAmbulance(),
    _ambulanceBox: vehGeo([[5.04, 1.82, 1.88, 0, 1.30, 0, [0.97, 0.97, 0.97], 0], [5.06, 0.22, 1.92, 0, 1.02, 0, [0.86, 0.08, 0.10], 0], [0.10, 0.66, 1.68, 2.50, 1.62, 0, DK, 0, 0, 1], [0.24, 0.16, 0.48, 1.52, 2.34, -0.34, STR_RED, 5], [0.24, 0.16, 0.48, 1.52, 2.34, 0.34, STR_BLU, 4], [0.08, 0.18, 0.34, 2.54, 0.82, 0.66, HEAD, 1], [0.08, 0.18, 0.34, 2.54, 0.82, -0.66, HEAD, 1], [0.08, 0.36, 0.22, -2.54, 0.96, 0.76, TAIL, 2], [0.08, 0.36, 0.22, -2.54, 0.96, -0.76, TAIL, 2], ...boxWheels([1.56, -1.48], 0.84, 0.35, 0.24)]),

    vanCommuter: buildVanCommuter(),
    _vanCommuterBox: vehGeo([[5.12, 1.78, 1.84, 0, 1.28, 0, [1, 1, 1], 0, 1], [4.24, 0.64, 1.88, -0.22, 1.56, 0, DK, 0, 0, 1], [0.10, 0.64, 1.66, 2.56, 1.58, 0, DK, 0, 0, 1], [0.08, 0.18, 0.34, 2.60, 0.84, 0.66, HEAD, 1], [0.08, 0.18, 0.34, 2.60, 0.84, -0.66, HEAD, 1], [0.08, 0.36, 0.22, -2.58, 0.94, 0.76, TAIL, 2], [0.08, 0.36, 0.22, -2.58, 0.94, -0.76, TAIL, 2], ...boxWheels([1.60, -1.52], 0.84, 0.35, 0.24)]),

    truckBak: buildTruckBak(),
    _truckBakBox: vehGeo([[2.08, 1.82, 2.22, 2.82, 1.72, 0, [1, 1, 1], 0, 1], [5.58, 1.02, 2.34, -1.24, 1.58, 0, [0.46, 0.30, 0.15], 0, 0, 4], [5.42, 1.24, 2.24, -1.24, 2.66, 0, [1, 1, 1], 0, 2, 4], [0.10, 0.68, 1.96, 3.84, 2.02, 0, DK, 0, 0, 1], [0.08, 0.20, 0.36, 3.90, 0.74, 0.80, HEAD, 1], [0.08, 0.20, 0.36, 3.90, 0.74, -0.80, HEAD, 1], [0.08, 0.22, 0.40, -4.06, 0.86, 0.84, TAIL, 2], [0.08, 0.22, 0.40, -4.06, 0.86, -0.84, TAIL, 2], ...boxWheels([2.85, -1.55, -2.72], 1.02, 0.46, 0.28)]),

    truckMixer: buildTruckMixer(),
    _truckMixerBox: vehGeo([[2.08, 1.94, 2.22, 2.82, 1.80, 0, [1, 1, 1], 0, 1], [4.60, 1.90, 2.06, -1.08, 2.28, 0, [0.94, 0.95, 0.96], 0], [1.10, 1.96, 2.10, -0.80, 2.28, 0, [1, 1, 1], 0, 1], [0.10, 0.72, 1.96, 3.84, 2.12, 0, DK, 0, 0, 1], [0.08, 0.20, 0.36, 3.90, 0.74, 0.80, HEAD, 1], [0.08, 0.20, 0.36, 3.90, 0.74, -0.80, HEAD, 1], [0.08, 0.22, 0.40, -4.06, 0.86, 0.84, TAIL, 2], [0.08, 0.22, 0.40, -4.06, 0.86, -0.84, TAIL, 2], ...boxWheels([2.85, -1.55, -2.72], 1.02, 0.46, 0.28)]),

    truckTank: buildTruckTank(),
    _truckTankBox: vehGeo([[2.08, 1.94, 2.22, 2.82, 1.80, 0, [0.84, 0.08, 0.10], 0], [3.50, 1.76, 2.20, -0.42, 2.08, 0, [0.96, 0.96, 0.97], 0], [1.70, 1.78, 2.22, -3.02, 2.08, 0, [0.84, 0.08, 0.10], 0], [0.10, 0.72, 1.96, 3.84, 2.12, 0, DK, 0, 0, 1], [0.08, 0.20, 0.36, 3.90, 0.74, 0.80, HEAD, 1], [0.08, 0.20, 0.36, 3.90, 0.74, -0.80, HEAD, 1], [0.08, 0.22, 0.40, -4.06, 0.86, 0.84, TAIL, 2], [0.08, 0.22, 0.40, -4.06, 0.86, -0.84, TAIL, 2], ...boxWheels([2.85, -1.55, -2.72], 1.02, 0.46, 0.28)]),

    truckDump: buildTruckDump(),
    _truckDumpBox: vehGeo([[2.08, 1.94, 2.22, 2.82, 1.80, 0, [1, 1, 1], 0, 1], [5.40, 1.62, 2.28, -1.24, 1.88, 0, [1, 1, 1], 0, 2, 4], [4.30, 0.48, 1.92, -1.24, 2.88, 0, [0.34, 0.30, 0.25], 0, 0, 4], [0.10, 0.72, 1.96, 3.84, 2.12, 0, DK, 0, 0, 1], [0.08, 0.20, 0.36, 3.90, 0.74, 0.80, HEAD, 1], [0.08, 0.20, 0.36, 3.90, 0.74, -0.80, HEAD, 1], [0.08, 0.22, 0.40, -4.06, 0.86, 0.84, TAIL, 2], [0.08, 0.22, 0.40, -4.06, 0.86, -0.84, TAIL, 2], ...boxWheels([2.85, -1.55, -2.72], 1.02, 0.46, 0.28)]),

    truckSampah: buildTruckSampah(),
    _truckSampahBox: vehGeo([[2.08, 1.82, 2.22, 2.82, 1.72, 0, [0.95, 0.40, 0.12], 0], [5.52, 1.98, 2.30, -1.20, 2.02, 0, [0.95, 0.40, 0.12], 0], [4.20, 0.34, 2.34, -0.58, 2.06, 0, [0.95, 0.95, 0.94], 0], [0.24, 0.16, 0.62, 2.86, 2.74, 0, AMB, 3], [0.10, 0.68, 1.96, 3.84, 2.02, 0, DK, 0, 0, 1], [0.08, 0.20, 0.36, 3.90, 0.74, 0.80, HEAD, 1], [0.08, 0.20, 0.36, 3.90, 0.74, -0.80, HEAD, 1], [0.08, 0.22, 0.40, -4.06, 0.86, 0.84, TAIL, 2], [0.08, 0.22, 0.40, -4.06, 0.86, -0.84, TAIL, 2], ...boxWheels([2.85, -1.55, -2.72], 1.02, 0.46, 0.28)]),

    truckFire: buildTruckFire(),
    _truckFireBox: vehGeo([[7.60, 2.02, 2.34, -0.10, 1.92, 0, [0.80, 0.07, 0.09], 0], [7.64, 0.16, 2.38, -0.10, 1.24, 0, [0.97, 0.97, 0.97], 0], [4.20, 1.18, 2.37, -1.72, 1.96, 0, ALUM, 0, 0, 5], [5.20, 0.16, 0.80, -1.20, 3.08, 0, ALUM, 0, 0, 5], [0.24, 0.18, 0.56, 3.18, 3.10, -0.44, STR_RED, 5], [0.24, 0.18, 0.56, 3.18, 3.10, 0.44, STR_BLU, 4], [0.10, 0.72, 2.04, 3.82, 2.22, 0, DK, 0, 0, 1], [0.10, 0.22, 0.38, 3.90, 0.74, 0.84, HEAD, 1], [0.10, 0.22, 0.38, 3.90, 0.74, -0.84, HEAD, 1], [0.10, 0.24, 0.40, -4.08, 0.92, 0.88, TAIL, 2], [0.10, 0.24, 0.40, -4.08, 0.92, -0.88, TAIL, 2], ...boxWheels([2.78, -1.52, -2.72], 1.02, 0.47, 0.28)]),

    busDouble: buildBusDouble(),
    _busDoubleBox: vehGeo([[11.36, 1.84, 2.46, 0, 1.36, 0, [1, 1, 1], 0, 1], [6.20, 1.84, 2.44, 2.58, 3.16, 0, TJW, 0], [5.10, 0.96, 2.42, -3.12, 2.74, 0, TJW, 0], [10.60, 0.84, 2.52, 0.08, 1.62, 0, DK, 0, 0, 1], [5.90, 1.00, 2.50, 2.58, 3.24, 0, DK, 0, 0, 1], [0.08, 0.24, 1.56, 5.68, 2.38, 0, AMB, 3], [0.10, 0.20, 0.42, 5.74, 0.78, 0.86, HEAD, 1], [0.10, 0.20, 0.42, 5.74, 0.78, -0.86, HEAD, 1], [0.10, 0.34, 0.32, -5.74, 1.04, 0.92, TAIL, 2], [0.10, 0.34, 0.32, -5.74, 1.04, -0.92, TAIL, 2], ...boxWheels([3.65, -2.55, -3.80], 1.08, 0.48, 0.28)]),

    busCoach: buildBusCoach(),
    _busCoachBox: vehGeo([[11.34, 3.18, 2.44, 0, 2.06, 0, [1, 1, 1], 0, 1], [10.80, 1.12, 2.50, -0.06, 2.74, 0, DK, 0, 0, 1], [4.50, 0.26, 1.64, 0.15, 3.78, 0, TJW, 0, 0, 4], [0.10, 0.22, 1.44, 5.58, 2.86, 0, AMB, 3], [0.10, 0.22, 0.44, 5.72, 0.86, 0.86, HEAD, 1], [0.10, 0.22, 0.44, 5.72, 0.86, -0.86, HEAD, 1], [0.10, 0.36, 0.38, -5.72, 1.18, 0.88, TAIL, 2], [0.10, 0.36, 0.38, -5.72, 1.18, -0.88, TAIL, 2], ...boxWheels([3.62, -2.70, -3.92], 1.08, 0.49, 0.28)]),

    busSingle: buildBusSingle(),
    _busSingleBox: vehGeo([[11.36, 2.76, 2.44, 0, 1.78, 0, TJW, 0], [11.38, 0.72, 2.48, -0.02, 0.92, 0, [1, 1, 1], 0, 1], [10.86, 1.12, 2.50, -0.02, 2.26, 0, DK, 0, 0, 1], [7.20, 0.26, 1.88, -0.15, 3.28, 0, [0.90, 0.92, 0.94], 0, 0, 4], [0.08, 0.26, 1.70, 5.68, 2.94, 0, AMB, 3], [0.10, 0.20, 0.42, 5.74, 0.78, 0.86, HEAD, 1], [0.10, 0.20, 0.42, 5.74, 0.78, -0.86, HEAD, 1], [0.10, 0.34, 0.34, -5.74, 1.06, 0.90, TAIL, 2], [0.10, 0.34, 0.34, -5.74, 1.06, -0.90, TAIL, 2], ...boxWheels([3.60, -3.15], 1.08, 0.48, 0.28)]),

    motoOjol: buildMotoOjol(),
    _motoOjolBox: vehGeo([[1.68, 0.44, 0.36, 0, 0.62, 0, [1, 1, 1], 0, 2], ...[0.62, -0.60].map(x => [0.56, 0.56, 0.13, x, 0.28, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.40, 0.58, 0.40, -0.06, 1.20, 0, [1, 1, 1], 0, 1], [0.27, 0.27, 0.27, -0.02, 1.66, 0, [1, 1, 1], 0, 1], [0.46, 0.46, 0.48, -0.64, 1.08, 0, [1, 1, 1], 0, 1], [0.06, 0.12, 0.16, 0.82, 0.80, 0, HEAD, 1], [0.06, 0.10, 0.18, -0.92, 0.72, 0, TAIL, 2]]),

    motoPillion: buildMotoPillion(),
    _motoPillionBox: vehGeo([[1.72, 0.44, 0.36, 0, 0.62, 0, [0.16, 0.17, 0.20], 0], ...[0.62, -0.60].map(x => [0.56, 0.56, 0.13, x, 0.28, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.38, 0.58, 0.40, 0.02, 1.20, 0, [1, 1, 1], 0, 1], [0.26, 0.26, 0.26, 0.04, 1.66, 0, [1, 1, 1], 0, 3], [0.38, 0.58, 0.40, -0.44, 1.22, 0, [1, 1, 1], 0, 2], [0.26, 0.26, 0.26, -0.42, 1.68, 0, [0.88, 0.88, 0.90], 0], [0.06, 0.12, 0.16, 0.82, 0.80, 0, HEAD, 1], [0.06, 0.10, 0.18, -0.92, 0.72, 0, TAIL, 2]]),

    motoMaxi: buildMotoMaxi(),
    _motoMaxiBox: vehGeo([[1.86, 0.54, 0.48, 0, 0.66, 0, [1, 1, 1], 0, 2], [0.12, 0.40, 0.40, 0.68, 1.24, 0, DK, 0, 0, 1], ...[0.72, -0.66].map(x => [0.60, 0.60, 0.16, x, 0.30, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.42, 0.60, 0.42, -0.14, 1.24, 0, [1, 1, 1], 0, 1], [0.28, 0.28, 0.28, -0.10, 1.70, 0, [1, 1, 1], 0, 3], [0.07, 0.14, 0.28, 0.94, 0.86, 0, HEAD, 1], [0.07, 0.14, 0.28, -0.96, 0.76, 0, TAIL, 2]]),

    motoSport: buildMotoSport(),
    _motoSportBox: vehGeo([[1.88, 0.52, 0.42, 0, 0.68, 0, [1, 1, 1], 0, 2], ...[0.72, -0.68].map(x => [0.64, 0.64, 0.16, x, 0.32, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.56, 0.44, 0.40, -0.10, 1.18, 0, [1, 1, 1], 0, 1], [0.28, 0.26, 0.26, 0.16, 1.48, 0, [1, 1, 1], 0, 3], [0.08, 0.11, 0.26, 0.96, 0.84, 0, HEAD, 1], [0.07, 0.09, 0.20, -0.98, 0.98, 0, TAIL, 2]]),

    motoCargo: buildMotoCargo(),
    _motoCargoBox: vehGeo([[1.72, 0.44, 0.36, 0, 0.62, 0, [1, 1, 1], 0, 2], ...[0.62, -0.60].map(x => [0.56, 0.56, 0.13, x, 0.28, 0, [0.05, 0.05, 0.06], 0, 0, 2]), [0.40, 0.58, 0.40, -0.02, 1.20, 0, [1, 1, 1], 0, 1], [0.26, 0.26, 0.26, 0.02, 1.66, 0, [1, 1, 1], 0, 3], [0.64, 0.56, 0.92, -0.58, 0.92, 0, [0.16, 0.56, 0.88], 0], [0.06, 0.12, 0.16, 0.82, 0.80, 0, HEAD, 1], [0.06, 0.10, 0.18, -0.92, 0.72, 0, TAIL, 2]]),

    bajajOrg: buildBajajOrg(),
    _bajajOrgBox: vehGeo([[2.0, 0.85, 1.26, -0.12, 0.82, 0, [0.88, 0.30, 0.08], 0], [1.76, 0.14, 1.32, -0.18, 1.76, 0, [0.14, 0.13, 0.12], 0, 0, 4], [0.10, 0.56, 1.12, 0.84, 1.32, 0, DK, 0, 0, 1], [0.08, 0.16, 0.20, 1.20, 0.86, 0, HEAD, 1], [0.06, 0.12, 0.22, -1.16, 0.74, 0.44, TAIL, 2], [0.06, 0.12, 0.22, -1.16, 0.74, -0.44, TAIL, 2], [0.44, 0.44, 0.13, 0.94, 0.22, 0, [0.05, 0.05, 0.06], 0, 0, 2], ...boxWheels([-0.74], 0.58, 0.22, 0.13)]),

    angkot: buildAngkot(),
    _angkotBox: vehGeo([[3.96, 1.54, 1.58, 0, 1.12, 0, [1, 1, 1], 0, 1], [3.98, 0.16, 1.62, 0, 0.96, 0, [0.96, 0.80, 0.12], 0], [3.26, 0.52, 1.62, -0.26, 1.44, 0, DK, 0, 0, 1], [0.10, 0.56, 1.44, 1.94, 1.42, 0, DK, 0, 0, 1], [0.20, 0.16, 0.76, 1.46, 1.96, 0, [0.96, 0.80, 0.12], 3], [0.08, 0.16, 0.28, 2.00, 0.78, 0.54, HEAD, 1], [0.08, 0.16, 0.28, 2.00, 0.78, -0.54, HEAD, 1], [0.08, 0.26, 0.24, -2.00, 0.84, 0.60, TAIL, 2], [0.08, 0.26, 0.24, -2.00, 0.84, -0.60, TAIL, 2], ...boxWheels([1.26, -1.24], 0.70, 0.28, 0.18)]),
  };
}
