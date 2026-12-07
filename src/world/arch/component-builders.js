import {
  PLINTH_EMBED_Y,
  BRAND_ATLAS_ASPECT,
  fitBrandSign,
  localBox,
  localCyl,
  tubeBetween,
  strutBetween,
  steppedFascia,
  mergeParts,
} from './tectonic-kernel.js';
import { MAT_ROLE } from './material-roles.js';

/**
 * JakSim Shared Piecewise Tectonic Component & Living Parcel Sub-Building Builders.
 *
 * Backend-agnostic: every builder emits unscaled parametric `BufferGeometry` through a thin
 * `GeometrySink` adapter (`emit(bucket, geo, anchor, opts)`), so BOTH procedural 210m cells
 * (`CellGeometryBuilder.addGeometry`) AND bespoke landmarks (`LMK.put`) share ONE construction
 * vocabulary with zero stretched mullions, zero floating brackets, and real load paths!
 *
 * Includes BOTH building anatomy components AND living urban parcel infrastructure:
 *   1. `buildRecessedStorefrontBay`  : unstretched multi-bay aluminum storefront (`>= 0.45 m` depth)
 *   2. `buildAnchoredCanopy`         : load-bearing canopy (`columns | tension_rods | corner_brackets | pilaster_return`) returning flush `HostAnchor`
 *   3. `buildGroundedPylon`          : `-0.15 m` plinth + steel pole + diagonal brace + lightbox returning exact `SignSocket`
 *   4. `buildPlinthAndCurbRamp`      : raised veranda plinth (`-0.15 m`), entry step + ramp, 3D kerbs & moto stall dividers
 *   5. `buildRecessedTowerBay`       : 3D pier + spandrel + recessed glazing bay for `H > 14 m` towers (passes Clay Strip-Down!)
 *   6. `buildWallBracketedAC`        : AC outdoor unit seated on real steel L-brackets anchored to wall face
 *   7. `buildParkingGateAssembly`    : Jakarta entry/exit parking gate (Pos Parkir, Mesin Karcis Mobil/Motor, Palang Parkir, median island, polisi tidur, optional portal tinggi)
 *   8. `buildGuardhousePost`         : Pos Satpam sub-building (`-0.15 m` plinth, wrap-around glass, overhanging roof, fascia, flanking bollards)
 *   9. `buildPerimeterWallAndDivider`: Grounded perimeter wall w/ piers & coping OR Jakarta kanstin/jersey road dividers & bollards
 *  10. `buildAtmShelter`             : Standalone glass ATM cubicle sub-building on `-0.15 m` plinth w/ glowing interior console
 *  11. `buildMotoShelterBay`         : Covered steel spandek motorcycle shelter on grounded plinths + painted stall lines + wheel stops
 */

/** Wrap `CellGeometryBuilder` into the shared `GeometrySink` contract. */
export function makeProceduralSink(builder, minZDefault = 0.62) {
  return {
    emit(bucket, geo, anchor, opts = {}) {
      if (!geo) return;
      const minZ = opts.minZ ?? minZDefault;
      const rgb = opts.rgb || [1, 1, 1];
      const matRole = opts.matRole ?? (bucket === 'metal' ? MAT_ROLE.PAINTED_STEEL : bucket === 'win' || bucket === 'shopWin' ? MAT_ROLE.ARCH_GLASS : MAT_ROLE.CONCRETE);
      const isRoof = opts.isRoof ? 1 : 0;
      builder.addGeometry(bucket, geo, anchor[0], anchor[1], anchor[2], minZ, rgb, matRole, isRoof);
    },
  };
}

/* ============================================================================
   1) UNSTRETCHED RECESSED MULTI-BAY STOREFRONT (Anatomy #3)
   ============================================================================ */
export function buildRecessedStorefrontBay(sink, frame, spec = {}) {
  const {
    uCenter = 0,
    width = 6.4,
    yBot = 0.16,
    height = 2.85,
    bayPitch = 1.45,
    pierW = 0.34,
    pierDepth = 0.50,     // >= 0.45 m physical recess so glazing sits deep behind piers!
    mullionW = 0.055,
    transomH = 0.06,
    frameCol = [0.22, 0.24, 0.27],
    pierCol = [0.88, 0.86, 0.82],
    glassCol = [0.85, 0.90, 0.96],
    interiorCol = [0.82, 0.78, 0.72],
    hasSlidingDoor = true,
    minZ = 0.58,
  } = spec;

  const anchor = [frame.P(uCenter, 0.2)[0], frame.yBase + yBot + height * 0.5, frame.P(uCenter, 0.2)[1]];
  const innerW = Math.max(1.2, width - pierW * 2);
  const nBays = Math.max(2, Math.min(8, Math.round(innerW / bayPitch)));
  const bayW = innerW / nBays;
  const glassO = 0.04; // recessed deep behind outer pier face `pierDepth`!

  // A) Flanking structural piers + concrete sill curb (protruding `pierDepth` past glazing -> true recess!)
  const pierParts = [
    localBox(pierW, height + 0.16, pierDepth + 0.06, uCenter - width * 0.5 + pierW * 0.5, yBot + height * 0.5 - 0.08, pierDepth * 0.5 - 0.03, 0, 0, 0, pierCol),
    localBox(pierW, height + 0.16, pierDepth + 0.06, uCenter + width * 0.5 - pierW * 0.5, yBot + height * 0.5 - 0.08, pierDepth * 0.5 - 0.03, 0, 0, 0, pierCol),
    // Recessed concrete kneewall/sill + top lintel reveal
    localBox(innerW + 0.04, 0.18, pierDepth * 0.72, uCenter, yBot + 0.09, pierDepth * 0.32, 0, 0, 0, pierCol),
    localBox(width, 0.20, pierDepth + 0.06, uCenter, yBot + height + 0.10, pierDepth * 0.5 - 0.03, 0, 0, 0, pierCol),
  ];
  sink.emit('conc', frame.toWorldGeo(mergeParts(pierParts)), anchor, { minZ, matRole: MAT_ROLE.PLASTER });

  // B) Fixed-section aluminum mullions, transom bar, and sliding door stile (NEVER stretched!)
  const frameParts = [
    // Perimeter frame jambs, head & sill channel
    localBox(innerW, transomH, 0.10, uCenter, yBot + height - transomH * 0.5, glassO + 0.03, 0, 0, 0, frameCol),
    localBox(innerW, transomH, 0.10, uCenter, yBot + 0.18 + transomH * 0.5, glassO + 0.03, 0, 0, 0, frameCol),
    // Horizontal transom at door-head height (y = 2.15 m)
    localBox(innerW, transomH, 0.09, uCenter, yBot + Math.min(height - 0.35, 2.18), glassO + 0.03, 0, 0, 0, frameCol),
  ];
  for (let i = 0; i <= nBays; i++) {
    const ux = uCenter - innerW * 0.5 + i * bayW;
    frameParts.push(localBox(mullionW, height - 0.18, 0.10, ux, yBot + 0.18 + (height - 0.18) * 0.5, glassO + 0.03, 0, 0, 0, frameCol));
  }
  if (hasSlidingDoor) {
    // Twin vertical aluminum door pull handles on center bay
    const doorU = uCenter;
    frameParts.push(
      localCyl(0.016, 0.016, 0.62, 6, doorU - 0.08, yBot + 1.15, glassO + 0.10, 0, 0, 0, [0.85, 0.87, 0.90]),
      localCyl(0.016, 0.016, 0.62, 6, doorU + 0.08, yBot + 1.15, glassO + 0.10, 0, 0, 0, [0.85, 0.87, 0.90]),
    );
  }
  sink.emit('metal', frame.toWorldGeo(mergeParts(frameParts)), anchor, { minZ, matRole: MAT_ROLE.BRUSHED_METAL });

  // C) Recessed glazing plane + shallow interior retail shelving silhouette strip behind glass
  const glassGeo = localBox(innerW - 0.06, height - 0.24, 0.03, uCenter, yBot + 0.18 + (height - 0.24) * 0.5, glassO, 0, 0, 0, glassCol);
  sink.emit('shopWin', frame.toWorldGeo(glassGeo), anchor, { minZ, matRole: MAT_ROLE.ARCH_GLASS });

  // Subtle interior merchandise shelf rack silhouette visible inside recessed bay
  if (interiorCol) {
    const shelfGeo = localBox(innerW * 0.72, 0.14, 0.18, uCenter, yBot + 1.25, glassO - 0.08, 0, 0, 0, interiorCol);
    sink.emit('prop', frame.toWorldGeo(shelfGeo), anchor, { minZ: minZ + 0.25, matRole: MAT_ROLE.PLASTER });
  }

  return {
    uCenter, width, innerW, yBot, yTop: yBot + height + 0.20, pierDepth,
  };
}

/* ============================================================================
   2) LOAD-BEARING ANCHORED CANOPY & STEPPED BRAND FASCIA (Anatomy #2 & #4)
   ============================================================================ */
export function buildAnchoredCanopy(sink, frame, spec = {}) {
  const {
    uCenter = 0,
    width = 6.8,
    ySoffit = 3.18,
    fasciaH = 0.82,
    depth = 1.45,
    support = 'corner_brackets', // 'columns' | 'tension_rods' | 'corner_brackets' | 'pilaster_return'
    fasciaCol = [0.86, 0.14, 0.14],
    stripeCol1 = null,
    stripeCol2 = null,
    soffitCol = [0.90, 0.90, 0.88],
    steelCol = [0.22, 0.24, 0.27],
    plinthCol = [0.68, 0.67, 0.65],
    minZ = 0.45,
  } = spec;

  const anchor = [frame.P(uCenter, depth * 0.5)[0], frame.yBase + ySoffit + fasciaH * 0.5, frame.P(uCenter, depth * 0.5)[1]];
  const slabThick = 0.18;
  const wallEmbed = 0.06;

  // A) Stepped Fascia + Recessed Soffit Ceiling + Drip Coping
  const bodyParts = [
    // Structural roof/soffit deck embedded `-0.06 m` into host wall (zero air gap!)
    localBox(width, slabThick, depth + wallEmbed, uCenter, ySoffit + slabThick * 0.5, (depth - wallEmbed) * 0.5, 0, 0, 0, soffitCol),
    // Outer fascia parapet band wrapping front & side returns
    steppedFascia(width + 0.08, fasciaH, 0.16, uCenter, ySoffit + fasciaH * 0.5, depth - 0.04, 0.045, fasciaCol),
    // Left & right side fascia returns back to host wall
    localBox(0.14, fasciaH, depth + wallEmbed, uCenter - width * 0.5 + 0.03, ySoffit + fasciaH * 0.5, (depth - wallEmbed) * 0.5, 0, 0, 0, fasciaCol),
    localBox(0.14, fasciaH, depth + wallEmbed, uCenter + width * 0.5 - 0.03, ySoffit + fasciaH * 0.5, (depth - wallEmbed) * 0.5, 0, 0, 0, fasciaCol),
  ];
  // Optional architectural brand frieze accent stripes flush on fascia front
  if (stripeCol1) {
    bodyParts.push(localBox(width + 0.10, fasciaH * 0.22, 0.035, uCenter, ySoffit + fasciaH * 0.24, depth + 0.045, 0, 0, 0, stripeCol1));
  }
  if (stripeCol2) {
    bodyParts.push(localBox(width + 0.10, fasciaH * 0.14, 0.035, uCenter, ySoffit + fasciaH * 0.10, depth + 0.048, 0, 0, 0, stripeCol2));
  }
  sink.emit('conc', frame.toWorldGeo(mergeParts(bodyParts)), anchor, { minZ, matRole: MAT_ROLE.PLASTER });

  // B) Mandatory Structural Support Load Path (NEVER floating!)
  const supSteel = [];
  const supConc = [];
  const nSpan = width > 7.5 ? 3 : 2;

  if (support === 'columns') {
    for (let i = 0; i < nSpan; i++) {
      const u = nSpan === 2
        ? uCenter + (i === 0 ? -1 : 1) * (width * 0.5 - 0.26)
        : uCenter + (i - 1) * (width * 0.5 - 0.26);
      const colO = depth - 0.20;
      const plinthH = 0.52;
      // Grounded concrete pedestal embedded to `-0.15 m`!
      supConc.push(localBox(0.32, plinthH - PLINTH_EMBED_Y, 0.32, u, (plinthH + PLINTH_EMBED_Y) * 0.5, colO, 0, 0, 0, plinthCol));
      // Steel column shaft + top capital + wall transfer beam
      const shaftH = Math.max(0.4, ySoffit - plinthH);
      supSteel.push(
        localCyl(0.085, 0.095, shaftH, 8, u, plinthH + shaftH * 0.5, colO, 0, 0, 0, steelCol),
        localBox(0.24, 0.08, 0.24, u, ySoffit - 0.04, colO, 0, 0, 0, steelCol),
        localBox(0.14, 0.14, depth + wallEmbed, u, ySoffit - 0.07, (depth - wallEmbed) * 0.5, 0, 0, 0, steelCol),
      );
    }
  } else if (support === 'tension_rods') {
    // Wall ledger plate + exact point-to-point `tubeBetween` tension tie-rods (ZERO sign inversions!)
    supSteel.push(localBox(width * 0.94, 0.14, 0.08, uCenter, ySoffit + 0.06, 0.02, 0, 0, 0, steelCol));
    const tieRise = Math.min(1.15, depth * 0.65);
    for (let i = 0; i < nSpan; i++) {
      const u = nSpan === 2
        ? uCenter + (i === 0 ? -1 : 1) * (width * 0.5 - 0.42)
        : uCenter + (i - 1) * (width * 0.5 - 0.42);
      const wallA = [u, ySoffit + fasciaH + tieRise, 0.04];
      const beamA = [u, ySoffit + fasciaH - 0.06, depth - 0.18];
      supSteel.push(
        localBox(0.14, 0.18, 0.08, wallA[0], wallA[1], 0.02, 0, 0, 0, steelCol), // wall anchor plate
        tubeBetween(wallA, beamA, 0.024, 6, steelCol),
      );
    }
  } else if (support === 'pilaster_return') {
    // Deep architectural side wing walls returning to ground plinth (`-0.15 m`)
    for (const sd of [-1, 1]) {
      const u = uCenter + sd * (width * 0.5 - 0.16);
      supConc.push(localBox(0.32, ySoffit - PLINTH_EMBED_Y, depth * 0.68, u, (ySoffit + PLINTH_EMBED_Y) * 0.5, depth * 0.34 - 0.04, 0, 0, 0, plinthCol));
    }
  } else {
    // 'corner_brackets' (Alfamart anatomy #4): wall ledger + gusseted diagonal knee-braces anchored into side piers!
    supSteel.push(localBox(width * 0.96, 0.12, 0.08, uCenter, ySoffit - 0.02, 0.02, 0, 0, 0, steelCol));
    const brDrop = Math.min(0.88, depth * 0.62);
    for (let i = 0; i < nSpan; i++) {
      const u = nSpan === 2
        ? uCenter + (i === 0 ? -1 : 1) * (width * 0.5 - 0.24)
        : uCenter + (i - 1) * (width * 0.5 - 0.24);
      const wallPt = [u, ySoffit - brDrop, 0.05];
      const tipPt = [u, ySoffit - 0.04, depth - 0.18];
      supSteel.push(
        localBox(0.14, 0.22, 0.08, u, ySoffit - brDrop, 0.02, 0, 0, 0, steelCol), // wall baseplate
        strutBetween(wallPt, tipPt, 0.065, 0.065, steelCol),
        strutBetween([u, ySoffit - 0.04, 0.04], tipPt, 0.07, 0.07, steelCol),     // top beam chord
      );
    }
  }

  if (supSteel.length) sink.emit('metal', frame.toWorldGeo(mergeParts(supSteel)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
  if (supConc.length) sink.emit('conc', frame.toWorldGeo(mergeParts(supConc)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });

  // Return exact HostAnchor strictly PROUD of the outermost steppedFascia upper drip lip!
  // `steppedFascia(..., z = depth - 0.04, lipOut = 0.045)` extends to `depth + 0.085` at top 22%,
  // and accent stripes extend to `depth + 0.066`. Placing fasciaFrontO at `depth + 0.105` guarantees
  // ZERO clipping with the drip lip or stripes while staying bolted cleanly to the fascia!
  const fasciaLipO = depth + 0.085;
  const fasciaFrontO = depth + 0.105;
  const yCenterClear = ySoffit + fasciaH * 0.44; // centered cleanly below the top 22% overhanging drip lip!
  const [fx, fz] = frame.P(uCenter, fasciaFrontO);
  return {
    uCenter,
    width,
    depth,
    fasciaLipO,
    fasciaFrontO,
    ySoffit,
    yMid: yCenterClear,
    yTop: ySoffit + fasciaH,
    fasciaH,
    clearSignH: fasciaH * 0.76,
    worldX: fx,
    worldY: frame.yBase + yCenterClear,
    worldZ: fz,
    rotY: frame.rotY,
  };
}

/**
 * Mount a physical 3D beveled lightbox sign cabinet bolted onto a canopy `HostAnchor` (or wall),
 * returning an exact aspect-locked (`2.00:1`) flush `SignFace` sitting `0.015 m` proud of the cabinet!
 * Eliminates fascia lip clipping, stripe Z-fighting, and stretched brand typography permanently.
 */
export function buildMountedLightboxSign(sink, frame, anchor, spec = {}) {
  if (!sink || !frame || !anchor) return null;
  const {
    maxW = Math.min(anchor.width * 0.68, 3.2),
    maxH = anchor.clearSignH ?? (anchor.fasciaH * 0.76),
    aspect = BRAND_ATLAS_ASPECT,
    frameCol = [0.96, 0.96, 0.94],
    trimCol = null,
    cabinetDepth = 0.10,
    minZ = 0.45,
  } = spec;

  const { sw, sh } = fitBrandSign(Math.min(anchor.width * 0.78, maxW), Math.min(anchor.fasciaH * 0.88, maxH), aspect);
  const padW = 0.14, padH = 0.10;
  const cabBackO = (anchor.depth ?? (anchor.fasciaFrontO - 0.105)) + 0.02;
  const cabFrontO = Math.max(anchor.fasciaFrontO + 0.02, cabBackO + cabinetDepth);
  const cabD = cabFrontO - cabBackO;
  const cabMidO = (cabBackO + cabFrontO) * 0.5;
  const uC = anchor.uCenter ?? 0;
  const yC = anchor.yMid;

  const parts = [
    localBox(sw + padW, sh + padH, cabD, uC, yC, cabMidO, 0, 0, 0, frameCol),
  ];
  if (trimCol) {
    // Crisp recessed border trim around lightbox perimeter
    parts.push(localBox(sw + padW + 0.05, sh + padH + 0.05, cabD * 0.55, uC, yC, cabBackO + cabD * 0.28, 0, 0, 0, trimCol));
  }
  const [ax, az] = frame.P(uC, cabFrontO);
  sink.emit('metal', frame.toWorldGeo(mergeParts(parts)), [ax, frame.yBase + yC, az], { minZ, matRole: MAT_ROLE.PAINTED_STEEL });

  const signO = cabFrontO + 0.015;
  const [sx, sz] = frame.P(uC, signO);
  return {
    x: sx,
    y: frame.yBase + yC,
    z: sz,
    ang: frame.rotY,
    sw,
    sh,
  };
}

/* ============================================================================
   3) GROUNDED BRAND PYLON / TOTEM SIGNAGE WITH EXACT SOCKETS (Anatomy #5)
   ============================================================================ */
export function buildGroundedPylon(sink, frame, spec = {}) {
  const {
    u = 0,
    o = 2.6,
    height = 4.6,
    style = 'cantilever_pole', // 'cantilever_pole' (Alfamart) | 'twin_monolith' (Indomaret/QSR) | 'slender_totem'
    poleCol = [0.82, 0.15, 0.15],
    accentCol = [0.95, 0.78, 0.12],
    cabinetCol = [0.96, 0.96, 0.94],
    plinthCol = [0.58, 0.58, 0.56],
    boxW = 1.65,
    boxH = 1.18,
    boxD = 0.24,
    minZ = 0.52,
  } = spec;

  const [wx, wz] = frame.P(u, o);
  const anchor = [wx, frame.yBase + height * 0.5, wz];
  const plinthH = 0.42;
  const concParts = [];
  const steelParts = [];
  let boxCenterU = u;
  let boxCenterY = height - boxH * 0.5 - 0.08;

  if (style === 'cantilever_pole') {
    // Authentic Alfamart roadside red-yellow pole planted into concrete plinth + diagonal steel gusset!
    const poleU = u + boxW * 0.42;
    concParts.push(
      localBox(0.56, plinthH - PLINTH_EMBED_Y, 0.56, poleU, (plinthH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, plinthCol),
    );
    const poleH = height - plinthH;
    steelParts.push(
      localCyl(0.085, 0.105, poleH * 0.55, 8, poleU, plinthH + poleH * 0.275, o, 0, 0, 0, accentCol),
      localCyl(0.082, 0.085, poleH * 0.45, 8, poleU, plinthH + poleH * 0.775, o, 0, 0, 0, poleCol),
      // Horizontal arm + exact point-to-point diagonal knee-brace (replaces teleporting `alfaPylonRig`!)
      strutBetween([poleU, boxCenterY - boxH * 0.5 - 0.06, o], [u - boxW * 0.44, boxCenterY - boxH * 0.5 - 0.06, o], 0.075, 0.075, poleCol),
      strutBetween([poleU - 0.04, boxCenterY - boxH * 0.5 - 0.72, o], [u + boxW * 0.05, boxCenterY - boxH * 0.5 - 0.06, o], 0.065, 0.065, poleCol),
      // Lightbox cabinet + bottom yellow service-icon trim strip
      localBox(boxW, boxH, boxD, boxCenterU, boxCenterY, o, 0, 0, 0, cabinetCol),
      localBox(boxW + 0.04, 0.14, boxD + 0.04, boxCenterU, boxCenterY - boxH * 0.5 + 0.07, o, 0, 0, 0, accentCol),
    );
  } else if (style === 'twin_monolith') {
    // Indomaret / QSR grounded monolith totem on stepped `-0.15 m` pedestal
    concParts.push(
      localBox(boxW * 0.88, plinthH - PLINTH_EMBED_Y, boxD + 0.24, u, (plinthH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, plinthCol),
    );
    const shaftH = height - plinthH;
    steelParts.push(
      localBox(boxW * 0.74, shaftH, boxD, u, plinthH + shaftH * 0.5, o, 0, 0, 0, poleCol),
      // Twin side trim rails
      localBox(0.09, shaftH, boxD + 0.06, u - boxW * 0.37, plinthH + shaftH * 0.5, o, 0, 0, 0, accentCol),
      localBox(0.09, shaftH, boxD + 0.06, u + boxW * 0.37, plinthH + shaftH * 0.5, o, 0, 0, 0, accentCol),
      // Upper backlit sign cabinet
      localBox(boxW, boxH, boxD + 0.05, u, boxCenterY, o, 0, 0, 0, cabinetCol),
    );
  } else {
    concParts.push(localBox(0.54, plinthH - PLINTH_EMBED_Y, 0.54, u, (plinthH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, plinthCol));
    steelParts.push(
      localCyl(0.075, 0.095, height - plinthH - boxH * 0.5, 8, u, plinthH + (height - plinthH - boxH * 0.5) * 0.5, o, 0, 0, 0, poleCol),
      localBox(boxW, boxH, boxD, u, boxCenterY, o, 0, 0, 0, cabinetCol),
    );
  }

  sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
  sink.emit('metal', frame.toWorldGeo(mergeParts(steelParts)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });

  // Return exact aspect-locked (`2.00:1`) flush front & back SignSockets (`0.015 m` proud of cabinet face!)
  // Automatically fits strictly inside the lightbox face with even metallic bezel margins (ZERO stretching!)
  const { sw, sh } = fitBrandSign(boxW * 0.90, boxH * 0.84, BRAND_ATLAS_ASPECT);
  const halfD = (style === 'twin_monolith' ? boxD + 0.05 : boxD) * 0.5 + 0.015;
  const [fX, fZ] = frame.P(boxCenterU, o + halfD);
  const [bX, bZ] = frame.P(boxCenterU, o - halfD);
  return {
    front: { x: fX, y: frame.yBase + boxCenterY, z: fZ, ang: frame.rotY },
    back:  { x: bX, y: frame.yBase + boxCenterY, z: bZ, ang: frame.rotY + Math.PI },
    sw,
    sh,
    topY: frame.yBase + height,
  };
}

/* ============================================================================
   4) THRESHOLD PLINTH, RAMP, 3D CURB CUT & MOTO STALL DIVIDERS (Anatomy #6, #7, #8)
   ============================================================================ */
export function buildPlinthAndCurbRamp(sink, frame, spec = {}) {
  const {
    uCenter = 0,
    width = 6.8,
    plinthDepth = 1.45,
    plinthH = 0.18,
    rampU = null,
    rampW = 1.5,
    curbO = null,         // if set, emits real 3D chamfered kerb blocks with depressed vehicular curb cut!
    curbCutU0 = -1.6,
    curbCutU1 = 1.6,
    motoBayO = null,      // if set, emits painted stall lines + concrete wheel stops!
    motoCount = 4,
    motoStartU = -2.2,
    tileCol = [0.78, 0.76, 0.72],
    curbDark = [0.22, 0.23, 0.25],
    curbLight = [0.90, 0.90, 0.88],
    lineCol = [0.92, 0.76, 0.18],
    minZ = 0.62,
  } = spec;

  const anchor = [frame.P(uCenter, plinthDepth * 0.5)[0], frame.yBase + 0.1, frame.P(uCenter, plinthDepth * 0.5)[1]];
  const tileParts = [];
  const concParts = [];

  // A) Raised Veranda Plinth embedded `-0.15 m` into ground + step riser
  tileParts.push(
    localBox(width + 0.24, plinthH - PLINTH_EMBED_Y, plinthDepth + 0.12, uCenter, (plinthH + PLINTH_EMBED_Y) * 0.5, plinthDepth * 0.5 - 0.06, 0, 0, 0, tileCol),
    localBox(width * 0.55, plinthH * 0.52, 0.34, uCenter, plinthH * 0.26, plinthDepth + 0.18, 0, 0, 0, curbLight),
  );
  // Accessible sloped wheelchair/trolley ramp beside threshold
  const rU = rampU ?? (uCenter + width * 0.34);
  tileParts.push(
    localBox(rampW, 0.09, 0.72, rU, plinthH * 0.42, plinthDepth + 0.32, 0.22, 0, 0, tileCol),
  );
  sink.emit('conc', frame.toWorldGeo(mergeParts(tileParts)), anchor, { minZ, matRole: MAT_ROLE.CERAMIC_TILE });

  // B) 3D Alternating Black-White Jakarta Kanstin Curbs with Depressed Vehicular Curb Cut
  if (curbO !== null && curbO > plinthDepth + 0.6) {
    const segLen = 0.75;
    const uMin = uCenter - width * 0.55;
    const uMax = uCenter + width * 0.55;
    let idx = 0;
    for (let u = uMin; u < uMax; u += segLen, idx++) {
      const su = Math.min(segLen, uMax - u);
      const cu = u + su * 0.5;
      const inCut = cu > curbCutU0 && cu < curbCutU1;
      const kh = inCut ? 0.045 : 0.17;
      const cCol = inCut ? [0.68, 0.68, 0.66] : (idx & 1 ? curbDark : curbLight);
      concParts.push(localBox(su - 0.02, kh - PLINTH_EMBED_Y, 0.22, cu, (kh + PLINTH_EMBED_Y) * 0.5, curbO, 0, 0, 0, cCol));
    }
  }

  // C) Motorcycle Parking Bays: Concrete Wheel Stops + Individual Painted Stall Divider Stripes
  if (motoBayO !== null && motoCount > 0) {
    const bayW = 0.92;
    const bayD = 1.85;
    for (let i = 0; i <= motoCount; i++) {
      const u = motoStartU + i * bayW;
      concParts.push(localBox(0.08, 0.022, bayD, u, 0.032, motoBayO, 0, 0, 0, lineCol));
      if (i < motoCount) {
        // Concrete wheel stopper at back of each moto stall
        concParts.push(localBox(bayW * 0.70, 0.09, 0.14, u + bayW * 0.5, 0.045, motoBayO - bayD * 0.42, 0, 0, 0, curbDark));
      }
    }
  }

  if (concParts.length) sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
}

/* ============================================================================
   5) LIGHTWEIGHT 3D RECESSED TOWER BAY FOR H > 14m (Clay Strip-Down Test #1!)
   ============================================================================ */
export function buildRecessedTowerBay(sink, frame, spec = {}) {
  const {
    u0 = -6, u1 = 6,
    y0 = 4.2, y1 = 28,
    floorH = 3.5,
    bayW = 3.6,
    pierW = 0.42,
    pierDepth = 0.52,
    spandrelH = 0.78,
    pierCol = [0.84, 0.83, 0.80],
    spandrelCol = [0.76, 0.78, 0.80],
    mullionCol = [0.24, 0.26, 0.30],
    minZ = 0.42,
  } = spec;

  const spanW = u1 - u0;
  const spanH = y1 - y0;
  if (spanW < 3.0 || spanH < 3.0) return;
  const uMid = (u0 + u1) * 0.5;
  const anchor = [frame.P(uMid, 0.2)[0], frame.yBase + (y0 + y1) * 0.5, frame.P(uMid, 0.2)[1]];

  const concParts = [];
  const metalParts = [];
  const nBays = Math.max(2, Math.min(10, Math.round(spanW / bayW)));
  const stepU = spanW / nBays;
  const wallEmbed = 0.06;

  // Vertical structural piers embedded `-0.06 m` into host shell -> ZERO floating wall air gap!
  for (let i = 0; i <= nBays; i++) {
    const u = u0 + i * stepU;
    concParts.push(localBox(pierW, spanH, pierDepth + wallEmbed, u, y0 + spanH * 0.5, (pierDepth - wallEmbed) * 0.5, 0, 0, 0, pierCol));
  }
  // Horizontal floor spandrel ledges + slim intermediate mullions
  const nFloors = Math.max(1, Math.min(16, Math.round(spanH / floorH)));
  const stepY = spanH / nFloors;
  for (let f = 0; f <= nFloors; f++) {
    const y = y0 + f * stepY;
    concParts.push(localBox(spanW + pierW, spandrelH, pierDepth * 0.82 + wallEmbed, uMid, y, (pierDepth * 0.82 - wallEmbed) * 0.5, 0, 0, 0, spandrelCol));
  }
  for (let i = 0; i < nBays; i++) {
    const u = u0 + (i + 0.5) * stepU;
    metalParts.push(localBox(0.08, spanH, 0.16, u, y0 + spanH * 0.5, 0.05, 0, 0, 0, mullionCol));
  }

  sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
  if (metalParts.length) sink.emit('metal', frame.toWorldGeo(mergeParts(metalParts)), anchor, { minZ: minZ + 0.15, matRole: MAT_ROLE.BRUSHED_METAL });
}

/* ============================================================================
   6) WALL-BRACKETED AC OUTDOOR UNIT (Zero Floating AC Boxes!)
   ============================================================================ */
export function buildWallBracketedAC(sink, frame, spec = {}) {
  const { u = 0, y = 2.6, o = 0, minZ = 0.85 } = spec;
  const anchor = [frame.P(u, o + 0.2)[0], frame.yBase + y, frame.P(u, o + 0.2)[1]];
  const body = mergeParts([
    localBox(0.82, 0.56, 0.32, u, y + 0.28, o + 0.20, 0, 0, 0, [0.84, 0.84, 0.82]),
    localCyl(0.20, 0.20, 0.04, 10, u - 0.12, y + 0.28, o + 0.37, Math.PI * 0.5, 0, 0, [0.18, 0.19, 0.21]),
  ]);
  const brackets = mergeParts([
    // Twin L-brackets anchored into wall + diagonal knee struts
    localBox(0.045, 0.36, 0.04, u - 0.28, y - 0.12, o + 0.02, 0, 0, 0, [0.32, 0.34, 0.36]),
    localBox(0.045, 0.36, 0.04, u + 0.28, y - 0.12, o + 0.02, 0, 0, 0, [0.32, 0.34, 0.36]),
    localBox(0.045, 0.04, 0.38, u - 0.28, y - 0.02, o + 0.19, 0, 0, 0, [0.32, 0.34, 0.36]),
    localBox(0.045, 0.04, 0.38, u + 0.28, y - 0.02, o + 0.19, 0, 0, 0, [0.32, 0.34, 0.36]),
    strutBetween([u - 0.28, y - 0.28, o + 0.03], [u - 0.28, y - 0.02, o + 0.34], 0.032, 0.032, [0.32, 0.34, 0.36]),
    strutBetween([u + 0.28, y - 0.28, o + 0.03], [u + 0.28, y - 0.02, o + 0.34], 0.032, 0.032, [0.32, 0.34, 0.36]),
  ]);
  sink.emit('prop', frame.toWorldGeo(body), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
  sink.emit('metal', frame.toWorldGeo(brackets), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
}

/* ============================================================================
   7) JAKARTA PARKING ENTRY / EXIT GATE ASSEMBLY (Pos Parkir + Mesin Karcis Mobil/Motor + Palang Parkir + Polisi Tidur)
   ============================================================================ */
export function buildParkingGateAssembly(sink, frame, spec = {}) {
  const {
    u = 0,
    o = 3.2,
    laneWidth = 3.2,
    hasMotoLane = true,
    hasBooth = true,
    hasHeightGantry = false,
    accentCol = [0.12, 0.42, 0.78], // Secure Parking / Jakarta operator blue
    warnYel = [0.94, 0.74, 0.10],
    warnRed = [0.84, 0.16, 0.14],
    minZ = 0.60,
  } = spec;

  const [wx, wz] = frame.P(u, o);
  const anchor = [wx, frame.yBase + 1.2, wz];
  const concParts = [];
  const steelParts = [];
  const glassParts = [];
  const propParts = [];

  // A) Concrete Median Curb Island embedded `-0.15 m` (separates ticket booth / barrier from driveway tires!)
  const islW = 1.15;
  const islL = 3.6;
  const islH = 0.18;
  concParts.push(
    localBox(islW, islH - PLINTH_EMBED_Y, islL, u, (islH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, [0.70, 0.70, 0.68]),
    // Yellow-black warning edge strips on island ends
    localBox(islW + 0.04, 0.16, 0.28, u, 0.08, o + islL * 0.5 - 0.14, 0, 0, 0, warnYel),
    localBox(islW + 0.04, 0.16, 0.28, u, 0.08, o - islL * 0.5 + 0.14, 0, 0, 0, [0.18, 0.19, 0.20]),
    // Yellow-black speed bump ('polisi tidur') across vehicle entry lane
    localBox(laneWidth * 0.90, 0.08, 0.36, u + islW * 0.5 + laneWidth * 0.5, 0.04, o + 1.25, 0, 0, 0, warnYel),
    localBox(laneWidth * 0.32, 0.085, 0.37, u + islW * 0.5 + laneWidth * 0.35, 0.042, o + 1.25, 0, 0, 0, [0.16, 0.17, 0.18]),
    localBox(laneWidth * 0.32, 0.085, 0.37, u + islW * 0.5 + laneWidth * 0.75, 0.042, o + 1.25, 0, 0, 0, [0.16, 0.17, 0.18]),
  );

  // B) Car Ticket / Tap-Card Dispenser Pedestal ('Mesin Karcis Mobil') on island
  const dispO = o + 0.95;
  steelParts.push(
    localBox(0.36, 1.28, 0.34, u + 0.22, islH + 0.64, dispO, 0, 0, 0, accentCol),
    localBox(0.42, 0.08, 0.42, u + 0.22, islH + 1.32, dispO, 0, 0, 0, [0.22, 0.24, 0.28]), // rain hood over card tap
  );
  // Glowing green/cyan tap-card reader & ticket button face
  propParts.push(
    localBox(0.04, 0.32, 0.24, u + 0.41, islH + 0.92, dispO, 0, 0, 0, [0.18, 0.86, 0.45]),
  );

  // C) Car Boom Barrier ('Palang Parkir Otomatis') housing + striped red-white barrier arm
  const armBaseU = u + 0.26;
  const armO = o - 0.15;
  const armLen = Math.min(3.4, laneWidth - 0.35);
  steelParts.push(
    localBox(0.34, 1.05, 0.34, armBaseU, islH + 0.525, armO, 0, 0, 0, warnYel),
    localBox(0.38, 0.08, 0.38, armBaseU, islH + 1.06, armO, 0, 0, 0, [0.20, 0.21, 0.23]),
  );
  // Alternating red/white barrier arm segments across car lane + outer rubber rest fork
  const nSegs = 6;
  const segW = armLen / nSegs;
  for (let s = 0; s < nSegs; s++) {
    steelParts.push(localBox(segW, 0.085, 0.045, armBaseU + 0.18 + (s + 0.5) * segW, islH + 0.88, armO, 0, 0, 0, (s & 1) ? [0.95, 0.95, 0.94] : warnRed));
  }
  // Protective corner bollards protecting ticket machine & barrier cabinet
  for (const bo of [o + 1.55, o - 1.55]) {
    steelParts.push(localCyl(0.065, 0.075, 0.82, 8, u + 0.38, islH + 0.41, bo, 0, 0, 0, warnYel));
  }

  // D) Dedicated Narrower Motorcycle Lane Ticket Dispenser + Mini Boom Barrier (left side of island)
  if (hasMotoLane) {
    const mArmLen = 1.45;
    steelParts.push(
      localBox(0.28, 1.08, 0.28, u - 0.28, islH + 0.54, dispO - 0.15, 0, 0, 0, accentCol),
      localBox(0.28, 0.92, 0.28, u - 0.28, islH + 0.46, armO - 0.35, 0, 0, 0, warnYel),
      localBox(mArmLen, 0.07, 0.04, u - 0.42 - mArmLen * 0.5, islH + 0.78, armO - 0.35, 0, 0, 0, warnRed),
      localBox(mArmLen * 0.45, 0.072, 0.042, u - 0.42 - mArmLen * 0.5, islH + 0.78, armO - 0.35, 0, 0, 0, [0.95, 0.95, 0.94]),
    );
    // Steel motorcycle lane separator rail
    steelParts.push(
      localCyl(0.04, 0.04, 0.85, 6, u - 0.45 - mArmLen, 0.42, o + 0.9, 0, 0, 0, warnYel),
      localCyl(0.04, 0.04, 0.85, 6, u - 0.45 - mArmLen, 0.42, o - 0.9, 0, 0, 0, warnYel),
      strutBetween([u - 0.45 - mArmLen, 0.72, o - 0.9], [u - 0.45 - mArmLen, 0.72, o + 0.9], 0.045, 0.045, warnYel),
    );
  }

  // E) Manned Ticket / Cashier Booth ('Pos Parkir') seated on island rear
  if (hasBooth) {
    const bO = o - 0.92;
    const bW = 1.05, bD = 1.25, bH = 2.32;
    concParts.push(localBox(bW, 0.92, bD, u, islH + 0.46, bO, 0, 0, 0, [0.88, 0.89, 0.90]));
    steelParts.push(
      // Corner mullions + overhanging canopy roof with brand fascia
      localBox(0.07, bH, 0.07, u - bW * 0.46, islH + bH * 0.5, bO - bD * 0.46, 0, 0, 0, accentCol),
      localBox(0.07, bH, 0.07, u + bW * 0.46, islH + bH * 0.5, bO - bD * 0.46, 0, 0, 0, accentCol),
      localBox(0.07, bH, 0.07, u - bW * 0.46, islH + bH * 0.5, bO + bD * 0.46, 0, 0, 0, accentCol),
      localBox(0.07, bH, 0.07, u + bW * 0.46, islH + bH * 0.5, bO + bD * 0.46, 0, 0, 0, accentCol),
      steppedFascia(bW + 0.72, 0.28, bD + 0.78, u, islH + bH + 0.14, bO, 0.04, accentCol),
    );
    glassParts.push(localBox(bW - 0.10, 1.18, bD - 0.10, u, islH + 1.52, bO, 0, 0, 0, [0.75, 0.86, 0.94]));
  }

  // F) Optional Height-Clearance Portal Arch ('Portal Batas Tinggi 2.2m') over car driveway
  if (hasHeightGantry) {
    const gH = 2.65;
    const uL = u + islW * 0.5 - 0.12;
    const uR = u + islW * 0.5 + laneWidth + 0.12;
    const gO = o + 1.55;
    concParts.push(
      localBox(0.36, 0.45 - PLINTH_EMBED_Y, 0.36, uR, (0.45 + PLINTH_EMBED_Y) * 0.5, gO, 0, 0, 0, [0.58, 0.58, 0.56]),
    );
    steelParts.push(
      localCyl(0.075, 0.085, gH, 8, uL, gH * 0.5, gO, 0, 0, 0, warnYel),
      localCyl(0.075, 0.085, gH, 8, uR, gH * 0.5, gO, 0, 0, 0, warnYel),
      localBox(uR - uL + 0.20, 0.24, 0.14, (uL + uR) * 0.5, gH, gO, 0, 0, 0, warnYel),
      localBox((uR - uL) * 0.45, 0.25, 0.15, (uL + uR) * 0.5, gH, gO, 0, 0, 0, [0.16, 0.17, 0.19]),
    );
  }

  sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
  sink.emit('metal', frame.toWorldGeo(mergeParts(steelParts)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
  if (glassParts.length) sink.emit('shopWin', frame.toWorldGeo(mergeParts(glassParts)), anchor, { minZ, matRole: MAT_ROLE.ARCH_GLASS });
  if (propParts.length) sink.emit('prop', frame.toWorldGeo(mergeParts(propParts)), anchor, { minZ: minZ + 0.15, matRole: MAT_ROLE.PAINTED_STEEL });
}

/* ============================================================================
   8) POS SATPAM / SECURITY GUARDHOUSE SUB-BUILDING (Grounded Plinth + Wrap Glass + Overhang Roof)
   ============================================================================ */
export function buildGuardhousePost(sink, frame, spec = {}) {
  const {
    u = 0,
    o = 2.4,
    w = 2.15,
    d = 1.95,
    h = 2.65,
    wallCol = [0.88, 0.87, 0.83],
    roofCol = [0.24, 0.26, 0.30],
    trimCol = [0.16, 0.34, 0.58],
    minZ = 0.58,
  } = spec;

  const [wx, wz] = frame.P(u, o);
  const anchor = [wx, frame.yBase + h * 0.5, wz];
  const plH = 0.22;

  const concParts = [
    // Grounded concrete foundation plinth embedded `-0.15 m` + entry step
    localBox(w + 0.36, plH - PLINTH_EMBED_Y, d + 0.36, u, (plH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, [0.62, 0.61, 0.59]),
    // Lower masonry dado wall (`0.98 m` high) + rear solid wall
    localBox(w, 0.98, d, u, plH + 0.49, o, 0, 0, 0, wallCol),
    localBox(w, h - 0.98, 0.22, u, plH + 0.98 + (h - 0.98) * 0.5, o - d * 0.5 + 0.11, 0, 0, 0, wallCol),
    // Corner concrete structural mullions
    localBox(0.18, h, 0.18, u - w * 0.5 + 0.09, plH + h * 0.5, o + d * 0.5 - 0.09, 0, 0, 0, wallCol),
    localBox(0.18, h, 0.18, u + w * 0.5 - 0.09, plH + h * 0.5, o + d * 0.5 - 0.09, 0, 0, 0, wallCol),
  ];

  const steelParts = [
    // Overhanging pitched-fascia canopy roof + accent security band
    steppedFascia(w + 0.92, 0.32, d + 0.92, u, plH + h + 0.14, o, 0.05, roofCol),
    localBox(w + 0.94, 0.09, d + 0.94, u, plH + h + 0.04, o, 0, 0, 0, trimCol),
    // Aluminum window sill & head rails around 3-sided security glass
    localBox(w - 0.12, 0.06, d - 0.12, u, plH + 1.01, o + 0.04, 0, 0, 0, [0.22, 0.24, 0.27]),
    localBox(w - 0.12, 0.06, d - 0.12, u, plH + h - 0.12, o + 0.04, 0, 0, 0, [0.22, 0.24, 0.27]),
    // Flanking yellow-black steel safety bollards guarding driveway corners
    localCyl(0.065, 0.075, 0.78 - PLINTH_EMBED_Y, 8, u - w * 0.5 - 0.42, (0.78 + PLINTH_EMBED_Y) * 0.5, o + d * 0.5 + 0.25, 0, 0, 0, [0.92, 0.72, 0.10]),
    localCyl(0.065, 0.075, 0.78 - PLINTH_EMBED_Y, 8, u + w * 0.5 + 0.42, (0.78 + PLINTH_EMBED_Y) * 0.5, o + d * 0.5 + 0.25, 0, 0, 0, [0.92, 0.72, 0.10]),
  ];

  const glassGeo = localBox(w - 0.22, h - 1.18, d - 0.22, u, plH + 1.02 + (h - 1.18) * 0.5, o + 0.04, 0, 0, 0, [0.76, 0.86, 0.94]);

  sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.PLASTER });
  sink.emit('metal', frame.toWorldGeo(mergeParts(steelParts)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
  sink.emit('shopWin', frame.toWorldGeo(glassGeo), anchor, { minZ, matRole: MAT_ROLE.ARCH_GLASS });
}

/* ============================================================================
   9) PERIMETER WALL / FENCE / JERSEY ROAD DIVIDER & BOLLARD RUN
   ============================================================================ */
export function buildPerimeterWallAndDivider(sink, frame, spec = {}) {
  const {
    u0 = -4, u1 = 4,
    o = 3.2,
    kind = 'fence_wall', // 'fence_wall' | 'jersey_divider' | 'bollard_run'
    wallH = 1.45,
    pierStep = 2.8,
    wallCol = [0.82, 0.80, 0.76],
    ironCol = [0.18, 0.20, 0.23],
    minZ = 0.65,
  } = spec;

  const span = u1 - u0;
  if (span < 0.8) return;
  const uMid = (u0 + u1) * 0.5;
  const anchor = [frame.P(uMid, o)[0], frame.yBase + 0.6, frame.P(uMid, o)[1]];
  const concParts = [];
  const steelParts = [];

  if (kind === 'jersey_divider') {
    // Authentic concrete Jersey road / driveway divider blocks with yellow-black reflector caps
    const blkW = 1.45;
    const n = Math.max(1, Math.floor(span / blkW));
    const step = span / n;
    for (let i = 0; i < n; i++) {
      const cu = u0 + (i + 0.5) * step;
      concParts.push(
        localBox(step - 0.06, 0.34 - PLINTH_EMBED_Y, 0.48, cu, (0.34 + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, [0.68, 0.68, 0.66]),
        localBox(step - 0.08, 0.42, 0.22, cu, 0.52, o, 0, 0, 0, (i & 1) ? [0.92, 0.74, 0.12] : [0.22, 0.23, 0.25]),
      );
    }
  } else if (kind === 'bollard_run') {
    const n = Math.max(2, Math.round(span / 1.35) + 1);
    const step = span / (n - 1);
    for (let i = 0; i < n; i++) {
      const cu = u0 + i * step;
      steelParts.push(
        localCyl(0.065, 0.075, 0.78 - PLINTH_EMBED_Y, 8, cu, (0.78 + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, ironCol),
        localCyl(0.070, 0.070, 0.10, 8, cu, 0.66, o, 0, 0, 0, [0.94, 0.78, 0.14]), // reflective collar
      );
    }
  } else {
    // Perimeter boundary wall with concrete base plinth (`-0.15 m`), structural piers, coping cap & iron grille!
    const baseH = wallH * 0.48;
    concParts.push(
      localBox(span, baseH - PLINTH_EMBED_Y, 0.22, uMid, (baseH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, wallCol),
      localBox(span + 0.06, 0.07, 0.28, uMid, baseH + 0.035, o, 0, 0, 0, [0.62, 0.61, 0.59]),
    );
    const nPiers = Math.max(2, Math.round(span / pierStep) + 1);
    const step = span / (nPiers - 1);
    for (let i = 0; i < nPiers; i++) {
      const pu = u0 + i * step;
      concParts.push(
        localBox(0.32, wallH - PLINTH_EMBED_Y, 0.32, pu, (wallH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, wallCol),
        localBox(0.38, 0.07, 0.38, pu, wallH + 0.035, o, 0, 0, 0, [0.58, 0.57, 0.55]),
      );
    }
    // Upper wrought-iron security rail & pickets
    const grilleH = wallH - baseH - 0.12;
    if (grilleH > 0.25) {
      steelParts.push(
        localBox(span, 0.04, 0.04, uMid, baseH + 0.14, o, 0, 0, 0, ironCol),
        localBox(span, 0.04, 0.04, uMid, wallH - 0.08, o, 0, 0, 0, ironCol),
      );
      const nBars = Math.min(28, Math.max(4, Math.round(span / 0.24)));
      for (let b = 1; b < nBars; b++) {
        steelParts.push(localBox(0.022, grilleH, 0.022, u0 + (span * b) / nBars, baseH + 0.14 + grilleH * 0.5, o, 0, 0, 0, ironCol));
      }
    }
  }

  if (concParts.length) sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
  if (steelParts.length) sink.emit('metal', frame.toWorldGeo(mergeParts(steelParts)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
}

/* ============================================================================
   10) STANDALONE GLASS ATM ENCLOSURE SUB-BUILDING (Bilik ATM)
   ============================================================================ */
export function buildAtmShelter(sink, frame, spec = {}) {
  const { u = 0, o = 1.6, bankCol = [0.06, 0.36, 0.74], minZ = 0.70 } = spec;
  const [wx, wz] = frame.P(u, o);
  const anchor = [wx, frame.yBase + 1.3, wz];
  const w = 1.55, d = 1.45, h = 2.55, plH = 0.16;

  const conc = mergeParts([
    localBox(w + 0.20, plH - PLINTH_EMBED_Y, d + 0.20, u, (plH + PLINTH_EMBED_Y) * 0.5, o, 0, 0, 0, [0.64, 0.64, 0.62]),
    localBox(w, h, 0.18, u, plH + h * 0.5, o - d * 0.5 + 0.09, 0, 0, 0, [0.88, 0.89, 0.91]),
  ]);
  const metal = mergeParts([
    steppedFascia(w + 0.24, 0.42, d + 0.28, u, plH + h + 0.18, o + 0.04, 0.04, bankCol),
    localBox(0.07, h, 0.07, u - w * 0.46, plH + h * 0.5, o + d * 0.46, 0, 0, 0, [0.76, 0.78, 0.80]),
    localBox(0.07, h, 0.07, u + w * 0.46, plH + h * 0.5, o + d * 0.46, 0, 0, 0, [0.76, 0.78, 0.80]),
    // Interior ATM machine kiosk body
    localBox(0.68, 1.52, 0.62, u, plH + 0.76, o - 0.16, 0, 0, 0, bankCol),
  ]);
  const glass = localBox(w - 0.16, h - 0.16, d - 0.22, u, plH + h * 0.5, o + 0.06, 0, 0, 0, [0.78, 0.88, 0.96]);

  sink.emit('conc', frame.toWorldGeo(conc), anchor, { minZ, matRole: MAT_ROLE.CERAMIC_TILE });
  sink.emit('metal', frame.toWorldGeo(metal), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
  sink.emit('shopWin', frame.toWorldGeo(glass), anchor, { minZ, matRole: MAT_ROLE.ARCH_GLASS });
}

/* ============================================================================
   11) COVERED MOTORCYCLE PARKING SHELTER SUB-STRUCTURE (Kanopi Parkir Motor)
   ============================================================================ */
export function buildMotoShelterBay(sink, frame, spec = {}) {
  const {
    uCenter = 0,
    o = 3.2,
    width = 4.6,
    depth = 2.2,
    h = 2.38,
    steelCol = [0.22, 0.24, 0.28],
    roofCol = [0.58, 0.62, 0.66],
    lineCol = [0.92, 0.76, 0.18],
    minZ = 0.65,
  } = spec;

  const [wx, wz] = frame.P(uCenter, o);
  const anchor = [wx, frame.yBase + h * 0.5, wz];
  const concParts = [];
  const steelParts = [];

  // Grounded concrete pedestals (`-0.15 m`) + rear steel columns + forward cantilevered rafters + sloped spandek roof
  const nCols = width > 5.0 ? 3 : 2;
  const colO = o - depth * 0.36;
  for (let i = 0; i < nCols; i++) {
    const cu = nCols === 2
      ? uCenter + (i === 0 ? -1 : 1) * (width * 0.42)
      : uCenter + (i - 1) * (width * 0.42);
    concParts.push(localBox(0.30, 0.36 - PLINTH_EMBED_Y, 0.30, cu, (0.36 + PLINTH_EMBED_Y) * 0.5, colO, 0, 0, 0, [0.60, 0.60, 0.58]));
    steelParts.push(
      localCyl(0.06, 0.07, h - 0.36, 8, cu, 0.36 + (h - 0.36) * 0.5, colO, 0, 0, 0, steelCol),
      // Forward rafter + exact diagonal knee-brace (ZERO floating roof!)
      strutBetween([cu, h - 0.04, colO - 0.18], [cu, h + 0.18, o + depth * 0.48], 0.06, 0.08, steelCol),
      strutBetween([cu, h - 0.68, colO + 0.04], [cu, h + 0.08, o + depth * 0.14], 0.05, 0.05, steelCol),
    );
  }
  // Purlin + sloped corrugated roof sheet
  steelParts.push(
    localBox(width, 0.07, 0.07, uCenter, h - 0.02, colO, 0, 0, 0, steelCol),
    localBox(width + 0.24, 0.07, depth + 0.24, uCenter, h + 0.09, o + 0.06, -0.10, 0, 0, roofCol),
  );

  // Stall divider lines + wheel stops beneath shelter
  const nStalls = Math.max(3, Math.floor(width / 0.92));
  const sw = width / nStalls;
  for (let i = 0; i <= nStalls; i++) {
    const su = uCenter - width * 0.5 + i * sw;
    concParts.push(localBox(0.07, 0.022, depth * 0.84, su, 0.032, o, 0, 0, 0, lineCol));
    if (i < nStalls) {
      concParts.push(localBox(sw * 0.68, 0.08, 0.12, su + sw * 0.5, 0.04, colO + 0.22, 0, 0, 0, [0.24, 0.25, 0.27]));
    }
  }

  sink.emit('conc', frame.toWorldGeo(mergeParts(concParts)), anchor, { minZ, matRole: MAT_ROLE.CONCRETE });
  sink.emit('metal', frame.toWorldGeo(mergeParts(steelParts)), anchor, { minZ, matRole: MAT_ROLE.PAINTED_STEEL });
}
