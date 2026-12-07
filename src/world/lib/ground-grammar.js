import * as THREE from 'three';

/* ============================================================================
   JAKSIM ARCHITECTURAL LAND-USE GROUND GRAMMAR & BIODIVERSE PLANTING ENGINE
   ============================================================================
   Eliminates generic single-plane landmark parcels, blank setbacks, unfinished
   forecourts, and monotone vegetation. Every parcel surface is articulated from
   spatial function, land-use zoning, drainage logic, and building contact:

   A) Multi-Material Surface Articulation (zero single-plane slabs):
      - Expansion-jointed brushed concrete slabs & weathered concrete repairs
      - Interlocking paving blocks (conblock) & commercial granite promenades
      - Service/forecourt asphalt with painted bays, zebra stripes & wheel stops
      - Alternating Jakarta black-white / yellow-black / granite raised curbs
      - Cast-iron storm drain grates (got) & utility inspection manholes
      - Organic soil-mulch planter beds, crushed drainage gravel & multi-tone turf

   B) Spatial Zone Composition:
      - composeCommercialForecourt() : entrance threshold, approach, drop-off,
        curb cuts, painted bays, bollards, signage totems & framed planters
      - composeRoadsideVerge()       : articulated boulevard sidewalk, gutter
        grates, segmented curbs, soil/gravel planting strip, biodiverse trees,
        flowering Bougainvillea/Ixora shrubs & banner pylons
      - composeServiceAndLoadingZone(): weathered concrete yard, repair seams,
        trench drains, gravel perimeter, safety bollards, utility pads & bins
      - composeResidentialFrontage() : perimeter fence/wall, sidewalk, driveway
        apron, planted verge & utility box
      - composeVacantSetbackParcel() : layered soil/grass/gravel ground cover,
        boundary posts, informal stepping access & natural biodiverse scrub

   C) Biodiverse Tropical Planting:
      - Mixes 7 distinct Jakarta wind-physical tree species via EXTRA_TREES
        (Palem Raja sp=3, Ketapang Kencana sp=11, Trembesi sp=6, Angsana sp=1,
        Mahoni sp=7, Glodokan Tiang sp=2, Flamboyan/accent sp=4) + multi-tone
        wind-swaying shrubs & vivid red/coral/magenta flowering accents via
        window.__EXTRA_SHRUBS, with strict geometric clearance guards!
   ============================================================================ */

export function createGroundGrammar(ctx) {
  const { frame } = ctx.LK;
  const {
    LMK, archSolidPBR, box, cyl, patch, rep, woodLM,
  } = ctx;
  const lbGlow = ctx.lbGlow || ctx.lampLM;
  const matAndesite = ctx.matAndesite || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x484c52, roughness: 0.78, metalness: 0.06 }),
    'ggAndesit', { scale: 0.42, wetK: 0.28, floodK: 0.65 }
  );
  const matWhiteClean = ctx.matWhiteClean || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0xe0ded6, roughness: 0.56, metalness: 0.04 }),
    'ggWhtCln', { scale: 0.36, wetK: 0.22 }
  );
  const spbuRed = ctx.spbuRed || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.36, metalness: 0.14 }),
    'ggRedAcc', { scale: 0.48, wetK: 0.18 }
  );
  const spbuYel = ctx.spbuYel || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0xf4c425, roughness: 0.36, metalness: 0.14 }),
    'ggYelAcc', { scale: 0.48, wetK: 0.18 }
  );
  const matLeafD = ctx.matLeafD || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x2a5a21, roughness: 0.82, metalness: 0.02 }),
    'ggLeafD', { scale: 0.65, wetK: 0.20, floodK: 0.40 }
  );
  const matLeafL = ctx.matLeafL || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x457d2b, roughness: 0.80, metalness: 0.02 }),
    'ggLeafL', { scale: 0.65, wetK: 0.20, floodK: 0.45 }
  );
  const matCoolGrey = ctx.matCoolGrey || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x8b929a, roughness: 0.56, metalness: 0.06 }),
    'ggCoolGry', { scale: 0.38, wetK: 0.22 }
  );
  const matDarkCharc = ctx.matDarkCharc || archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x383a3e, roughness: 0.60, metalness: 0.08 }),
    'ggDrkChar', { scale: 0.38, wetK: 0.24 }
  );

  /* === 1) PROCEDURAL PBR GROUND SURFACE MATERIAL GRAMMAR === */
  const matConcreteSlab = patch(
    new THREE.MeshStandardMaterial({ color: 0xbcb8ae, roughness: 0.80, metalness: 0.03 }),
    'ggConcSlab',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          vec2 uvC = vWPos.xz / 2.8;
          vec2 idC = floor(uvC), frC = fract(uvC);
          float seam = 1.0 - smoothstep(0.0, 0.038, min(min(frC.x, 1.0 - frC.x), min(frC.y, 1.0 - frC.y)));
          float tone = 0.91 + 0.14 * hash12(idC) + 0.06 * fbm(vWPos.xz * 0.28);
          float patchW = smoothstep(0.68, 0.86, fbm(vWPos.xz * 0.14 + 4.3));
          diffuseColor.rgb *= tone * (1.0 - 0.22 * seam) * mix(1.0, 0.86, patchW) * (1.0 - 0.22 * wetAt(vWPos.xz));
        }`);
    }
  );

  const matPavingBlock = patch(
    new THREE.MeshStandardMaterial({ color: 0xa89f92, roughness: 0.82, metalness: 0.03 }),
    'ggPaveBlk',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          float rowP = floor(vWPos.z / 0.34);
          vec2 bp = vec2(vWPos.x / 0.56 + 0.5 * mod(rowP, 2.0), vWPos.z / 0.34);
          vec2 idP = floor(bp), frP = fract(bp);
          float seam = 1.0 - smoothstep(0.0, 0.065, min(min(frP.x, 1.0 - frP.x), min(frP.y, 1.0 - frP.y)));
          float vBlk = 0.86 + 0.22 * hash12(idP);
          diffuseColor.rgb *= vBlk * (1.0 - 0.20 * seam) * (1.0 - 0.24 * wetAt(vWPos.xz));
        }`);
    }
  );

  const matPedGranite = patch(
    new THREE.MeshStandardMaterial({ color: 0xd4cec2, roughness: 0.62, metalness: 0.06 }),
    'ggPedGran',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          vec2 uvG = vWPos.xz / 1.5;
          vec2 idG = floor(uvG), frG = fract(uvG);
          float seam = 1.0 - smoothstep(0.0, 0.035, min(min(frG.x, 1.0 - frG.x), min(frG.y, 1.0 - frG.y)));
          float chk = mod(idG.x + idG.y, 2.0);
          float tone = 0.93 + 0.09 * hash12(idG) + 0.035 * chk;
          diffuseColor.rgb *= tone * (1.0 - 0.16 * seam) * (1.0 - 0.20 * wetAt(vWPos.xz));
        }`);
    }
  );

  const matDriveAsphalt = patch(
    new THREE.MeshStandardMaterial({ color: 0x3f434a, roughness: 0.86, metalness: 0.03 }),
    'ggDrvAsph',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          float agg = 0.90 + 0.18 * vnoise(vWPos.xz * 4.2);
          float wear = 1.0 - 0.14 * smoothstep(0.58, 0.82, fbm(vWPos.xz * 0.22 + 2.7));
          diffuseColor.rgb *= agg * wear * (1.0 - 0.28 * wetAt(vWPos.xz));
        }`);
    }
  );

  const matWeatheredPatch = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x6f6e6a, roughness: 0.88, metalness: 0.02 }),
    'ggWeathPt', { scale: 0.55, wetK: 0.28 }
  );
  const matSoilMulch = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x4c3a2a, roughness: 0.94, metalness: 0.01 }),
    'ggSoilMlc', { scale: 0.72, wetK: 0.30 }
  );
  const matGravelBed = patch(
    new THREE.MeshStandardMaterial({ color: 0x8b867d, roughness: 0.92, metalness: 0.02 }),
    'ggGravelB',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          float peb = 0.82 + 0.32 * hash12(floor(vWPos.xz * 5.5));
          diffuseColor.rgb *= peb * (1.0 - 0.20 * wetAt(vWPos.xz));
        }`);
    }
  );
  const matLawnTurf = patch(
    new THREE.MeshStandardMaterial({ color: 0x427c34, roughness: 0.88, metalness: 0.01 }),
    'ggLawnTrf',
    sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        {
          float clump = fbm(vWPos.xz * 0.26 + 1.9);
          float tuft = 0.90 + 0.20 * vnoise(vWPos.xz * 2.4);
          vec3 dry = vec3(0.58, 0.54, 0.28);
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.26 * clump), dry, smoothstep(0.68, 0.86, clump) * 0.25) * tuft;
        }`);
    }
  );
  const matDrainGrate = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.52, metalness: 0.58 }),
    'ggDrainGr', { scale: 0.80, wetK: 0.16 }
  );
  const matGraniteCurb = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x6c6d70, roughness: 0.68, metalness: 0.06 }),
    'ggGranCrb', { scale: 0.45, wetK: 0.22 }
  );
  const matCurbDark = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.74, metalness: 0.05 }),
    'ggCurbDrk', { scale: 0.40, wetK: 0.20 }
  );
  const matSteelBollard = archSolidPBR(
    new THREE.MeshStandardMaterial({ color: 0xc8cfd6, roughness: 0.28, metalness: 0.72 }),
    'ggStlBoll', { scale: 0.25, wetK: 0.12 }
  );

  /* === 2) DETERMINISTIC HASH & CLEARANCE HELPERS === */
  const h01 = (a, b) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  /* Segmented Jakarta curb (alternating black-white / yellow-black / granite) + slotted cast-iron drain grates! */
  const emitCurbAndDrains = (fr, u0, u1, vEdge, yBase = 0.04, opts = {}) => {
    const style = opts.style || 'bw'; // 'bw' | 'yw' | 'granite'
    const segL = opts.segL || 1.65;
    const hCurb = opts.hCurb || 0.16;
    const wCurb = opts.wCurb || 0.24;
    const drainOut = opts.drainOut ?? 0.34; // signed v-offset toward driveway/road
    const cuts = opts.cuts || []; // array of [uCut0, uCut1]
    const fid = opts.fid ?? -1;

    const inCut = (u) => cuts.some(([ca, cb]) => u >= ca && u <= cb);
    let idx = 0;
    for (let u = u0; u < u1 - 0.25; u += segL) {
      const ua = u, ub = Math.min(u1, u + segL);
      const um = (ua + ub) * 0.5;
      if (inCut(um)) {
        /* Dropped driveway ramp lip across curb cut */
        LMK.put(matGraniteCurb, box(fr, um, vEdge, yBase, ub - ua - 0.04, 0.045, wCurb * 1.15), fid);
        idx++;
        continue;
      }
      const lightMat = style === 'yw' ? spbuYel : (style === 'granite' ? matGraniteCurb : matWhiteClean);
      const darkMat = style === 'granite' ? matAndesite : matCurbDark;
      LMK.put((idx++ & 1) ? lightMat : darkMat, box(fr, um, vEdge, yBase, ub - ua - 0.03, hCurb, wCurb), fid);
    }

    /* Cast-iron storm-drain grates (`got`) & concrete gutter apron along curb line */
    if (opts.withDrains !== false) {
      const drainSpacing = opts.drainSpacing || 8.5;
      for (let u = u0 + 3.0; u < u1 - 2.0; u += drainSpacing) {
        if (inCut(u)) continue;
        LMK.put(matGraniteCurb, box(fr, u, vEdge + drainOut, yBase, 1.24, 0.035, 0.62), fid);
        LMK.put(matDrainGrate,  box(fr, u, vEdge + drainOut, yBase + 0.035, 1.02, 0.025, 0.44), fid);
        /* Slotted drain bars */
        for (let s = -2; s <= 2; s++) {
          LMK.put(matCurbDark, box(fr, u + s * 0.18, vEdge + drainOut, yBase + 0.058, 0.05, 0.012, 0.36), fid);
        }
      }
    }
  };

  /* Framed planter island with granite coping, dark soil-mulch bed, and optional wind-swaying shrubs/flowers */
  const emitFramedPlanter = (fr, uC, vC, yBase, len, wid, opts = {}) => {
    const fid = opts.fid ?? -1;
    const wallH = opts.wallH ?? 0.36;
    const borderW = opts.borderW ?? 0.28;
    const wallMat = opts.wallMat || matGraniteCurb;
    const fillMat = opts.fill === 'lawn' ? matLawnTurf : matSoilMulch;

    LMK.put(wallMat, box(fr, uC, vC, yBase, len, wallH, wid), fid);
    LMK.put(fillMat, box(fr, uC, vC, yBase + wallH - 0.04, Math.max(0.4, len - borderW * 2), 0.10, Math.max(0.4, wid - borderW * 2)), fid);
    /* Crisp coping rim along front & back */
    LMK.put(matPedGranite, box(fr, uC, vC - wid * 0.5 + borderW * 0.5, yBase + wallH, len + 0.06, 0.05, borderW + 0.06), fid);
    LMK.put(matPedGranite, box(fr, uC, vC + wid * 0.5 - borderW * 0.5, yBase + wallH, len + 0.06, 0.05, borderW + 0.06), fid);

    if (opts.shrubs !== false) {
      window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];
      const step = opts.shrubStep || 1.65;
      const nS = Math.max(1, Math.floor((len - 0.8) / step));
      for (let i = 0; i < nS; i++) {
        const u = uC - (len - 1.0) * 0.5 + ((i + 0.5) / nS) * Math.max(0.2, len - 1.0);
        const dv = (h01(u, vC + i) - 0.5) * Math.max(0.1, wid - 1.1);
        const [sx, sz] = fr.P(u, vC + dv);
        const h = h01(sx, sz);
        const sc = (opts.shrubScale || 1.0) * (0.78 + h * 0.42);
        const isFlower = opts.flowers && (i % 3 === 1);
        const col = isFlower
          ? (opts.flowerColor || (h < 0.5 ? [0.76, 0.16, 0.24] : [0.84, 0.34, 0.18]))
          : (h < 0.33 ? [0.18, 0.48, 0.16] : h < 0.66 ? [0.28, 0.58, 0.19] : [0.14, 0.38, 0.15]);
        window.__EXTRA_SHRUBS.push([
          sx, yBase + wallH + 0.02, sz, h * 6.28,
          sc * 1.18, sc * (isFlower ? 0.82 : 0.96), sc * 1.15,
          col[0], col[1], col[2],
        ]);
      }
    }
  };

  /* Stainless protective bollard with reflective collar band */
  const emitBollard = (wx, wz, yBase = 0.06, fid = -1, highVis = false) => {
    LMK.put(highVis ? spbuYel : matSteelBollard, cyl(wx, wz, yBase, 0.88, 0.095, 0.105, 8), fid);
    LMK.put(highVis ? matCurbDark : lbGlow,      cyl(wx, wz, yBase + 0.66, 0.11, 0.100, 0.100, 8), fid);
    LMK.put(matDarkCharc,                        cyl(wx, wz, yBase, 0.06, 0.145, 0.150, 8), fid);
  };

  /* === 3) SPATIAL ZONE COMPOSERS === */

  /**
   * A) COMMERCIAL FORECOURT ZONE (Mall / Hotel / Tower Arrival Court)
   *    Strict strata: threshold concrete/granite -> pedestrian paving -> bollards ->
   *    segmented curbs + drain grates -> drop-off asphalt + crosswalk + parking bays ->
   *    framed landscape strips + directional totem!
   *    Frame `fr`: u along building frontage [-len/2..+len/2], +v outward toward road [0..depth].
   */
  const composeCommercialForecourt = (fr, spec = {}) => {
    const len = spec.len || 40;
    const depth = spec.depth || 16;
    const y0 = spec.y0 ?? 0.02;
    const fid = spec.fid ?? -1;
    const pedD = Math.min(depth * 0.45, spec.pedDepth ?? 5.5);
    const driveD = Math.max(0, depth - pedD);
    const entryU = spec.entryU ?? 0;
    const entryW = spec.entryW ?? 8.5;

    /* 1) Facade entrance threshold (pedestrian granite promenade + expansion transition strip) */
    LMK.put(matPedGranite, box(fr, 0, pedD * 0.5, y0, len, 0.12, pedD), fid);
    /* Accent framing bands + brushed concrete repair/expansion seam along building base */
    LMK.put(matConcreteSlab, box(fr, 0, 0.9, y0 + 0.08, len, 0.06, 1.8), fid);
    LMK.put(matPavingBlock,  box(fr, entryU, pedD * 0.5, y0 + 0.09, entryW + 2.4, 0.05, pedD - 0.5), fid);

    /* 2) Segmented curbs & cast-iron storm-drain grates along pedestrian/driveway edge */
    const cuts = spec.curbCuts || [[entryU - entryW * 0.42, entryU + entryW * 0.42]];
    emitCurbAndDrains(fr, -len * 0.48, len * 0.48, pedD, y0 + 0.04, {
      style: spec.curbStyle || 'bw',
      cuts,
      drainOut: 0.42,
      fid,
    });

    /* 3) Stainless security bollards flanking pedestrian threshold */
    if (spec.bollards !== false) {
      const stepB = spec.bollardStep || 2.1;
      for (let u = -len * 0.44; u <= len * 0.44; u += stepB) {
        if (Math.abs(u - entryU) < entryW * 0.46) continue;
        const [bx, bz] = fr.P(u, pedD - 0.55);
        emitBollard(bx, bz, y0 + 0.12, fid, false);
      }
    }

    /* 4) Drop-off / arrival asphalt driveway + zebra crossing + optional parking bays */
    if (driveD >= 4.2) {
      LMK.put(matDriveAsphalt, box(fr, 0, pedD + driveD * 0.5, y0, len, 0.055, driveD), fid);
      /* Concrete transition repair apron at outer road merge */
      LMK.put(matWeatheredPatch, box(fr, 0, depth - 0.55, y0 + 0.032, len * 0.96, 0.035, 1.1), fid);
      /* Pedestrian zebra crosswalk aligned straight to entrance */
      for (let s = -2; s <= 2; s++) {
        LMK.put(matWhiteClean, box(fr, entryU + s * 0.95, pedD + Math.min(3.0, driveD * 0.45), y0 + 0.058, 0.46, 0.016, Math.min(3.6, driveD * 0.58)), fid);
      }
      /* Optional painted visitor parking bays on flanking wing */
      if (spec.parkingBays && len >= 26 && driveD >= 7.0) {
        const bayV = pedD + driveD - 2.6;
        for (let u = -len * 0.42; u <= len * 0.42; u += 3.2) {
          if (Math.abs(u - entryU) < entryW * 0.85) continue;
          LMK.put(matWhiteClean, box(fr, u, bayV, y0 + 0.058, 0.12, 0.015, 4.4), fid);
          LMK.put(matGraniteCurb, box(fr, u + 1.55, bayV + 1.8, y0 + 0.055, 1.8, 0.12, 0.20), fid);
        }
      }
    }

    /* 5) Framed granite planter strips flanking entrance with flowers & shrubs */
    if (spec.planters !== false && pedD >= 3.2 && len >= 18) {
      const pLen = Math.min(12.0, (len - entryW - 5.0) * 0.42);
      if (pLen >= 3.2) {
        const uOff = entryW * 0.5 + 2.0 + pLen * 0.5;
        emitFramedPlanter(fr, entryU - uOff, pedD - 1.55, y0 + 0.10, pLen, 1.65, { flowers: true, fid });
        emitFramedPlanter(fr, entryU + uOff, pedD - 1.55, y0 + 0.10, pLen, 1.65, { flowers: true, fid });
      }
    }

    /* 6) Optional architectural monolith wayfinding totem at flank */
    if (spec.totem) {
      const tU = spec.totemU ?? (len * 0.42);
      const tV = Math.min(depth - 1.2, pedD - 1.1);
      LMK.put(matAndesite,  box(fr, tU, tV, y0 + 0.10, 1.35, 0.55, 0.52), fid);
      LMK.put(matDarkCharc, box(fr, tU, tV, y0 + 0.65, 1.12, 3.65, 0.32), fid);
      LMK.put(lbGlow,       box(fr, tU, tV + 0.17, y0 + 3.45, 0.86, 0.36, 0.05), fid);
    }
  };

  /**
   * B) ARTICULATED ROADSIDE VERGE & BOULEVARD SETBACK (e.g. Jl. S. Parman, Podomoro Ave, Tj. Duren)
   *    Follows a smooth 3D spline `ptsXZ`, laying:
   *    - Interlocking pedestrian sidewalk paving + tactile concrete border
   *    - Yellow-black / black-white segmented road curb + cast-iron gutter grates
   *    - Framed soil-mulch & crushed-gravel landscape planting strip
   *    - Biodiverse multi-species trees (strictly clear of buildings & asphalt!)
   *    - Multi-layered emerald shrubs + red/coral Bougainvillea & Ixora blooms
   *    - Optional highway guardrail & vertical boulevard banner flag poles
   */
  const composeRoadsideVerge = (ptsXZ, spec = {}) => {
    if (!ptsXZ || ptsXZ.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(ptsXZ.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const totalLen = curve.getLength();
    const segs = Math.max(4, Math.ceil(totalLen / (spec.segStep || 7.0)));
    const sideW = spec.sidewalkW ?? 3.2;
    const plantW = spec.plantW ?? 2.8;
    const y0 = spec.y0 ?? 0.04;
    const fid = spec.fid ?? -1;
    const flip = spec.flip ? -1 : 1; // +1 = planting on +v side, sidewalk on -v side
    const isBlocked = spec.isBlocked || null;

    ctx.state.EXTRA_TREES = ctx.state.EXTRA_TREES || [];
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];

    const treeSpecies = spec.species || [11, 3, 6, 1, 7, 2, 11, 4];

    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs, tm = (t0 + t1) * 0.5;
      const p0 = curve.getPoint(t0), p1 = curve.getPoint(t1), pm = curve.getPoint(tm);
      const segL = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      if (segL < 0.5) continue;
      const ang = Math.atan2(p1.z - p0.z, p1.x - p0.x);
      const fSeg = frame(pm.x, pm.z, ang);

      /* 1) Pedestrian sidewalk (paving block + concrete transition seam) */
      if (sideW > 0.5) {
        const vSide = -flip * (sideW * 0.5);
        LMK.put(i % 4 === 2 ? matConcreteSlab : matPavingBlock, box(fSeg, 0, vSide, y0, segL + 0.22, 0.12, sideW), fid);
        /* Segmented curb & storm drain along outer road edge */
        const curbV = -flip * (sideW + 0.14);
        LMK.put((i & 1) ? (spec.curbStyle === 'yw' ? spbuYel : matWhiteClean) : matCurbDark,
          box(fSeg, 0, curbV, y0, segL + 0.06, 0.16, 0.26), fid);
        if (i % 2 === 0) {
          LMK.put(matDrainGrate, box(fSeg, 0, curbV - flip * 0.34, y0 + 0.01, 1.05, 0.04, 0.44), fid);
        }
      }

      /* 2) Planted soil-mulch & crushed-gravel border strip */
      if (plantW > 0.5) {
        const vPl = flip * (plantW * 0.5);
        LMK.put(matGraniteCurb, box(fSeg, 0, vPl, y0, segL + 0.16, 0.22, plantW + 0.22), fid);
        LMK.put(matSoilMulch,   box(fSeg, 0, vPl, y0 + 0.18, segL + 0.06, 0.08, Math.max(0.4, plantW - 0.36)), fid);
        /* Crushed drainage gravel shoulder along inner setback edge */
        LMK.put(matGravelBed,   box(fSeg, 0, flip * (plantW + 0.55), y0, segL + 0.16, 0.07, 0.95), fid);

        /* Wind-swaying multi-layered shrubs & red/coral Bougainvillea/Ixora blooms */
        const nSh = Math.max(2, Math.round(segL / 2.2));
        for (let s = 0; s < nSh; s++) {
          const du = -segL * 0.42 + ((s + 0.5) / nSh) * segL * 0.84;
          const dv = vPl + (h01(i, s) - 0.5) * Math.max(0.2, plantW - 0.9);
          const [sx, sz] = fSeg.P(du, dv);
          if (isBlocked && isBlocked(sx, sz)) continue;
          const h = h01(sx, sz);
          const sc = 0.88 + h * 0.48;
          const isBloom = spec.flowers !== false && ((i + s) % 3 === 0);
          const col = isBloom
            ? (h < 0.55 ? [0.78, 0.16, 0.22] : [0.88, 0.36, 0.16]) // Bougainvillea / Ixora merah-koral!
            : (h < 0.35 ? [0.16, 0.44, 0.15] : h < 0.70 ? [0.26, 0.56, 0.18] : [0.20, 0.50, 0.16]);
          window.__EXTRA_SHRUBS.push([
            sx, y0 + 0.24, sz, h * 6.28,
            sc * 1.25, sc * (isBloom ? 0.88 : 1.05), sc * 1.20,
            col[0], col[1], col[2],
          ]);
        }

        /* Biodiverse canopy trees spaced along planting strip */
        const treeEvery = spec.treeEvery ?? 2;
        if (spec.trees !== false && i % treeEvery === 0) {
          const [tx, tz] = fSeg.P(0, vPl);
          if (!isBlocked || !isBlocked(tx, tz)) {
            const sp = treeSpecies[(i / treeEvery | 0) % treeSpecies.length];
            const sc = (spec.treeScale || 0.96) * (0.86 + h01(tx, tz) * 0.28);
            ctx.state.EXTRA_TREES.push([tx, tz, sp, sc, 0.55, 2]);
          }
        }
      }

      /* 3) Optional highway guardrail + boulevard vertical banner flag poles */
      if (spec.guardrail && sideW > 0.5) {
        const gV = -flip * (sideW + 0.12);
        LMK.put(matCoolGrey, box(fSeg, 0, gV, y0 + 0.58, segL + 0.08, 0.26, 0.10), fid);
        LMK.put(matDarkCharc, box(fSeg, 0, gV, y0 + 0.12, 0.12, 0.62, 0.12), fid);
      }
      if (spec.banners && i % (spec.bannerEvery || 3) === 1) {
        const bV = flip * (plantW * 0.35);
        const [bx, bz] = fSeg.P(0, bV);
        LMK.put(matAndesite,   box(fSeg, 0, bV, y0 + 0.16, 0.62, 0.95, 0.42), fid);
        LMK.put(matSteelBollard, cyl(bx, bz, y0 + 0.95, 4.6, 0.08, 0.06, 6), fid);
        const bMat = (i % 6 === 1) ? (spec.bannerMatA || matWhiteClean) : (spec.bannerMatB || spbuRed);
        LMK.put(bMat,          box(fSeg, 0, bV + flip * 0.36, y0 + 2.35, 0.12, 2.55, 0.72), fid);
        LMK.put(lbGlow,        box(fSeg, 0, bV, y0 + 5.55, 0.26, 0.16, 0.26), fid);
      }
    }
  };

  /**
   * C) SERVICE / LOADING / UTILITY BACK-OF-HOUSE ZONE
   *    Weathered concrete apron, concrete repair slabs, recessed trench drains,
   *    gravel setback perimeter, safety yellow-black bollards, utility transformer
   *    pad, waste enclosures, and perimeter boundary posts.
   */
  const composeServiceAndLoadingZone = (fr, spec = {}) => {
    const len = spec.len || 28;
    const wid = spec.wid || 12;
    const y0 = spec.y0 ?? 0.02;
    const fid = spec.fid ?? -1;

    /* 1) Heavy-duty brushed concrete service apron + weathered repair transitions */
    LMK.put(matConcreteSlab, box(fr, 0, 0, y0, len, 0.08, wid), fid);
    LMK.put(matWeatheredPatch, box(fr, -len * 0.18, wid * 0.12, y0 + 0.065, len * 0.28, 0.025, wid * 0.42), fid);
    LMK.put(matWeatheredPatch, box(fr,  len * 0.24, -wid * 0.16, y0 + 0.065, len * 0.22, 0.025, wid * 0.34), fid);

    /* 2) Crushed gravel drainage setback strip along perimeter edge */
    LMK.put(matGravelBed, box(fr, 0, wid * 0.5 + 1.1, y0, len + 1.2, 0.06, 2.2), fid);
    LMK.put(matGraniteCurb, box(fr, 0, wid * 0.5 + 0.08, y0 + 0.04, len, 0.14, 0.20), fid);

    /* 3) Slotted cast-iron trench drain running down service lane */
    const nGr = Math.max(3, Math.floor(len / 4.2));
    for (let i = 0; i < nGr; i++) {
      const u = -len * 0.42 + (i / Math.max(1, nGr - 1)) * len * 0.84;
      LMK.put(matDrainGrate, box(fr, u, -wid * 0.34, y0 + 0.075, 2.8, 0.022, 0.42), fid);
    }

    /* 4) Yellow-black safety loading bay striping & high-vis safety bollards */
    LMK.put(spbuYel, box(fr, 0, -wid * 0.46, y0 + 0.082, len * 0.88, 0.015, 0.16), fid);
    for (let u = -len * 0.38; u <= len * 0.38; u += 4.6) {
      const [bx, bz] = fr.P(u, -wid * 0.42);
      emitBollard(bx, bz, y0 + 0.08, fid, true);
    }

    /* 5) Utility transformer / chiller pad + fenced waste enclosure at service end */
    if (spec.utilities !== false && len >= 14) {
      const uU = len * 0.34, vU = wid * 0.20;
      LMK.put(matAndesite,  box(fr, uU, vU, y0 + 0.08, 4.4, 0.22, 3.2), fid);
      LMK.put(matCoolGrey,  box(fr, uU - 0.9, vU, y0 + 0.30, 1.8, 1.95, 1.8), fid); // trafo PLN / genset cabinet
      LMK.put(matDarkCharc, box(fr, uU + 1.1, vU, y0 + 0.30, 1.6, 1.45, 1.5), fid); // switchgear
      /* Commercial waste dumpster bay */
      const uW = -len * 0.34;
      LMK.put(matGraniteCurb, box(fr, uW, vU, y0 + 0.08, 3.8, 1.25, 0.18), fid);
      LMK.put(matDarkCharc,   box(fr, uW - 0.8, vU - 0.9, y0 + 0.08, 1.1, 1.15, 0.95), fid);
      LMK.put(matLeafD,       box(fr, uW + 0.8, vU - 0.9, y0 + 0.08, 1.1, 1.15, 0.95), fid);
    }
  };

  /**
   * D) RESIDENTIAL / APARTMENT FRONTAGE SETBACK ZONE
   *    Low granite perimeter wall, pedestrian concrete threshold, driveway transition,
   *    planted verge with multi-species shade trees & shrubs, outdoor utility box.
   */
  const composeResidentialFrontage = (fr, spec = {}) => {
    const len = spec.len || 32;
    const depth = spec.depth || 9.0;
    const y0 = spec.y0 ?? 0.02;
    const fid = spec.fid ?? -1;
    const gateU = spec.gateU ?? 0;
    const gateW = spec.gateW ?? 6.4;

    /* 1) Front yard turf + brushed concrete driveway & pedestrian walk */
    LMK.put(matLawnTurf,     box(fr, 0, depth * 0.34, y0, len, 0.08, depth * 0.64), fid);
    LMK.put(matPavingBlock,  box(fr, gateU, depth * 0.5, y0 + 0.06, gateW, 0.07, depth), fid);
    LMK.put(matConcreteSlab, box(fr, 0, depth - 1.2, y0 + 0.05, len, 0.09, 2.4), fid);
    emitCurbAndDrains(fr, -len * 0.48, len * 0.48, depth, y0 + 0.04, {
      style: 'granite',
      cuts: [[gateU - gateW * 0.46, gateU + gateW * 0.46]],
      drainOut: 0.32,
      fid,
    });

    /* 2) Low granite-and-iron perimeter fence with flanking gate piers */
    const wallV = depth - 2.55;
    for (const [ua, ub] of [[-len * 0.48, gateU - gateW * 0.52], [gateU + gateW * 0.52, len * 0.48]]) {
      const segL = ub - ua;
      if (segL < 1.0) continue;
      const um = (ua + ub) * 0.5;
      LMK.put(matGraniteCurb, box(fr, um, wallV, y0 + 0.08, segL, 0.72, 0.24), fid);
      LMK.put(matDarkCharc,   box(fr, um, wallV, y0 + 0.80, segL, 0.85, 0.08), fid);
      /* Soil mulch + shrubs behind perimeter wall */
      emitFramedPlanter(fr, um, wallV - 1.05, y0 + 0.06, Math.max(1.0, segL - 0.6), 1.45, {
        wallH: 0.24, flowers: true, fid,
      });
    }
    for (const sd of [-1, 1]) {
      LMK.put(matPedGranite, box(fr, gateU + sd * (gateW * 0.52), wallV, y0 + 0.08, 0.68, 2.05, 0.68), fid);
      LMK.put(lbGlow,        box(fr, gateU + sd * (gateW * 0.52), wallV, y0 + 2.13, 0.48, 0.22, 0.48), fid);
    }
    /* Outdoor utility box / PLN meter pillar */
    LMK.put(matCoolGrey, box(fr, -len * 0.42, wallV + 0.42, y0 + 0.08, 0.72, 1.32, 0.46), fid);
  };

  /**
   * E) VACANT / INTERSTITIAL SETBACK PARCEL ZONE
   *    Turns bare empty lots, medians, and between-building pockets into believable
   *    Jakarta urban edge space: organic soil + patchy grass + crushed gravel access +
   *    boundary curb/posts + concrete stepping path + natural biodiverse trees & scrub!
   */
  const composeVacantSetbackParcel = (fr, spec = {}) => {
    const len = spec.len || 24;
    const wid = spec.wid || 14;
    const y0 = spec.y0 ?? 0.02;
    const fid = spec.fid ?? -1;
    const isBlocked = spec.isBlocked || null;

    /* 1) Layered natural ground cover (soil base + multi-patch turf + gravel border!) */
    LMK.put(matSoilMulch, box(fr, 0, 0, y0, len, 0.06, wid), fid);
    LMK.put(matLawnTurf,  box(fr, -len * 0.10, wid * 0.06, y0 + 0.05, len * 0.72, 0.05, wid * 0.74), fid);
    LMK.put(matGravelBed, box(fr,  len * 0.28, -wid * 0.22, y0 + 0.055, len * 0.36, 0.05, wid * 0.42), fid);
    /* Informal concrete stepping stones / access track across parcel edge */
    const nSteps = Math.max(4, Math.floor(len / 3.2));
    for (let i = 0; i < nSteps; i++) {
      const u = -len * 0.42 + (i / Math.max(1, nSteps - 1)) * len * 0.84;
      LMK.put(matConcreteSlab, box(fr, u, -wid * 0.34, y0 + 0.075, 1.45, 0.04, 1.15), fid);
    }

    /* 2) Perimeter precast concrete boundary curb & intermittent boundary posts */
    LMK.put(matGraniteCurb, box(fr, 0, -wid * 0.48, y0 + 0.04, len, 0.22, 0.22), fid);
    LMK.put(matGraniteCurb, box(fr, 0,  wid * 0.48, y0 + 0.04, len, 0.22, 0.22), fid);
    for (let u = -len * 0.46; u <= len * 0.46; u += 4.8) {
      LMK.put(matConcreteSlab, box(fr, u, -wid * 0.48, y0 + 0.22, 0.22, 0.92, 0.22), fid);
      LMK.put(matConcreteSlab, box(fr, u,  wid * 0.48, y0 + 0.22, 0.22, 0.92, 0.22), fid);
    }

    /* 3) Biodiverse natural trees & layered tropical scrub inside parcel */
    ctx.state.EXTRA_TREES = ctx.state.EXTRA_TREES || [];
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];
    const spList = spec.species || [6, 11, 1, 7, 3, 2];
    const nTrees = spec.treeCount ?? Math.max(2, Math.floor((len * wid) / 95));
    for (let i = 0; i < nTrees; i++) {
      const h1 = h01(fr.cx + i * 7.3, fr.cz - i * 4.1);
      const h2 = h01(fr.cz + i * 5.9, fr.cx + i * 9.7);
      const [tx, tz] = fr.P((h1 - 0.5) * len * 0.72, (h2 - 0.5) * wid * 0.62);
      if (isBlocked && isBlocked(tx, tz)) continue;
      ctx.state.EXTRA_TREES.push([tx, tz, spList[i % spList.length], 0.84 + h1 * 0.36, 0.65, 2]);
      /* Understory shrubs clustered naturally at trunk base */
      for (let s = 0; s < 2; s++) {
        const angS = h2 * 6.28 + s * 2.6;
        const sx = tx + Math.cos(angS) * 1.45, sz = tz + Math.sin(angS) * 1.45;
        if (isBlocked && isBlocked(sx, sz)) continue;
        window.__EXTRA_SHRUBS.push([
          sx, y0 + 0.08, sz, angS,
          1.25 + h1 * 0.45, 0.85 + h2 * 0.35, 1.20 + h1 * 0.45,
          0.18 + h1 * 0.12, 0.44 + h2 * 0.14, 0.15 + h1 * 0.05,
        ]);
      }
    }
  };

  /**
   * F) BIODIVERSE MULTI-SPECIES GROVE / ROOFTOP GARDEN HELPER
   *    Replaces repetitive identical trees & primitive icosahedron blob trees with
   *    rich Jakarta botanical diversity (canopy shade + tall palms + columnar + flowering understory).
   */
  const plantBiodiverseGrove = (coords, opts = {}) => {
    ctx.state.EXTRA_TREES = ctx.state.EXTRA_TREES || [];
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];
    const species = opts.species || [11, 3, 6, 1, 7, 2, 4, 13];
    const yShrub = opts.yShrub ?? 0.08;
    const isBlocked = opts.isBlocked || null;

    for (let i = 0; i < coords.length; i++) {
      const item = coords[i];
      const px = item[0], pz = item[1];
      if (isBlocked && isBlocked(px, pz)) continue;
      const sp = item[2] !== undefined ? item[2] : species[i % species.length];
      const h = h01(px, pz);
      const sc = (item[3] !== undefined ? item[3] : (opts.scale || 0.98)) * (0.88 + h * 0.24);
      ctx.state.EXTRA_TREES.push([px, pz, sp, sc, opts.rPad ?? 0.65, 2]);

      if (opts.understory !== false) {
        const nU = opts.understoryCount ?? 2;
        for (let k = 0; k < nU; k++) {
          const ang = h * 6.28 + k * 2.4;
          const sx = px + Math.cos(ang) * (1.25 + k * 0.55);
          const sz = pz + Math.sin(ang) * (1.25 + k * 0.55);
          if (isBlocked && isBlocked(sx, sz)) continue;
          const isFl = opts.flowers && ((i + k) % 3 === 0);
          const col = isFl
            ? (k === 0 ? [0.80, 0.18, 0.28] : [0.90, 0.44, 0.18])
            : (k === 0 ? [0.17, 0.46, 0.16] : [0.28, 0.56, 0.18]);
          window.__EXTRA_SHRUBS.push([
            sx, yShrub, sz, ang,
            1.15 + h * 0.42, 0.78 + h * 0.34, 1.15 + h * 0.42,
            col[0], col[1], col[2],
          ]);
        }
      }
    }
  };

  /* Elevated rooftop slender tropical palm (sculpted multi-frond architecture, ZERO crude icosahedron blobs!) */
  const emitRooftopPalm = (px, pz, yDeck, h = 5.4, fid = -1) => {
    LMK.put(matGraniteCurb, cyl(px, pz, yDeck, 0.42, 0.78, 0.88, 10), fid);
    LMK.put(matSoilMulch,   cyl(px, pz, yDeck + 0.38, 0.08, 0.68, 0.68, 10), fid);
    LMK.put(matCoolGrey,    cyl(px, pz, yDeck + 0.42, h, 0.19, 0.12, 8), fid);
    LMK.put(matLeafD,       cyl(px, pz, yDeck + h - 0.55, 0.85, 0.15, 0.14, 8), fid);
    const nFronds = 7;
    for (let f = 0; f < nFronds; f++) {
      const a = (f / nFronds) * Math.PI * 2 + (px * 0.17);
      const g1 = new THREE.BoxGeometry(0.46, 0.07, 1.65);
      g1.translate(0, 0, 0.82); g1.rotateX(-0.28); g1.rotateY(a); g1.translate(px, yDeck + h + 0.25, pz);
      LMK.put((f & 1) ? matLeafL : matLeafD, g1, fid);
      const g2 = new THREE.BoxGeometry(0.34, 0.06, 1.45);
      g2.translate(0, 0, 0.72); g2.rotateX(0.42);
      g2.translate(0, 0.44, 1.56); g2.rotateY(a); g2.translate(px, yDeck + h + 0.25, pz);
      LMK.put((f & 1) ? matLeafD : matLeafL, g2, fid);
    }
    /* Lush wind-swaying shrubs tucked right into the rooftop planter rim */
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];
    window.__EXTRA_SHRUBS.push([px + 0.55, yDeck + 0.44, pz - 0.40, px * 0.4, 0.88, 0.66, 0.88, 0.20, 0.52, 0.18]);
  };

  /* === 4) OPERATIONAL MALL SITE-KIT & ACCESS INFRASTRUCTURE BUILDERS === */

  /**
   * G) MALL ENTRY / EXIT / SECURITY CHECKPOINT GATE COMPLEX
   *    Grounded traffic islands, manless e-money ticket dispensers (RHD Indonesia),
   *    ANPR camera posts, barrier arms resting on opposite-side fork stands,
   *    dedicated fenced motorcycle lane, height-restriction gantry, and glass guardhouse.
   *    Frame `fr`: +u along vehicle flow, v across lanes.
   */
  const emitMallEntryGateComplex = (fr, spec = {}) => {
    const mode = spec.mode || 'entry'; // 'entry' | 'exit' | 'checkpoint'
    const carLanes = spec.carLanes ?? 2;
    const motoLane = spec.motoLane !== false;
    const canopyLen = spec.canopyLen ?? 14.0;
    const clearH = Math.min(4.75, spec.clearH ?? 4.35);
    const fasciaH = spec.fasciaH ?? 0.78;
    const withCanopy = spec.withCanopy !== false;
    const withHeightGantry = spec.withHeightGantry !== false;
    const accentMat = spec.accentMat || ctx.spbuBlu || matSteelBollard;
    const glassMat = ctx.matAplGlass || ctx.w1SkyGlass || matDarkCharc;
    const skyGlassMat = ctx.w1SkyGlass || glassMat;
    const fid = spec.fid ?? -1;

    const laneW = 3.25;
    const motoW = 1.85;
    const islW = 1.35;
    const edgeIslW = 1.05;
    const y0 = spec.y0 ?? 0.02;

    /* Compute transverse lane centers & island centers from total width */
    const slots = []; // { type: 'island'|'car'|'moto', v, w }
    let vCur = 0;
    slots.push({ type: 'island', v: 0, w: edgeIslW, isMain: false });
    vCur += edgeIslW * 0.5;
    for (let i = 0; i < carLanes; i++) {
      vCur += laneW * 0.5;
      slots.push({ type: 'car', v: vCur, w: laneW, idx: i });
      vCur += laneW * 0.5;
      const isLastCar = (i === carLanes - 1);
      const nextIslW = (isLastCar && !motoLane) ? edgeIslW : islW;
      vCur += nextIslW * 0.5;
      slots.push({ type: 'island', v: vCur, w: nextIslW, isMain: i === 0 });
      vCur += nextIslW * 0.5;
    }
    if (motoLane) {
      vCur += motoW * 0.5;
      slots.push({ type: 'moto', v: vCur, w: motoW });
      vCur += motoW * 0.5 + edgeIslW * 0.5;
      slots.push({ type: 'island', v: vCur, w: edgeIslW, isMain: false });
      vCur += edgeIslW * 0.5;
    }
    const totalW = vCur + edgeIslW * 0.5;
    const vShift = -totalW * 0.5 + edgeIslW * 0.5;
    for (const s of slots) s.v += vShift;

    const canopyWid = spec.canopyWid ?? (totalW + 0.6);
    const islLen = Math.max(5.8, Math.min(canopyLen - 1.2, 10.5));
    const islands = slots.filter(s => s.type === 'island');
    const carSlots = slots.filter(s => s.type === 'car');
    const motoSlot = slots.find(s => s.type === 'moto');

    /* 1) Grounded concrete traffic islands + yellow-black curbs + nose bollards */
    for (const isl of islands) {
      LMK.put(matConcreteSlab, box(fr, 0, isl.v, y0, islLen, 0.22, isl.w), fid);
      /* Segmented yellow-black curb trim along island edges */
      const nSeg = Math.max(3, Math.floor(islLen / 1.4));
      const sL = islLen / nSeg;
      for (let k = 0; k < nSeg; k++) {
        const u = -islLen * 0.5 + (k + 0.5) * sL;
        const cMat = (k & 1) ? spbuYel : matCurbDark;
        LMK.put(cMat, box(fr, u, isl.v - isl.w * 0.5 + 0.06, y0 + 0.02, sL - 0.04, 0.22, 0.12), fid);
        LMK.put(cMat, box(fr, u, isl.v + isl.w * 0.5 - 0.06, y0 + 0.02, sL - 0.04, 0.22, 0.12), fid);
      }
      for (const uEnd of [-islLen * 0.5 + 0.35, islLen * 0.5 - 0.35]) {
        const [bx, bz] = fr.P(uEnd, isl.v);
        emitBollard(bx, bz, y0 + 0.22, fid, true);
      }
    }

    /* 2) Structural portal canopy anchored strictly on islands */
    if (withCanopy) {
      const colIslands = islands.length >= 3 ? [islands[0], islands[islands.length - 1], ...islands.slice(1, -1).filter((_, i) => i % 2 === 0)] : islands;
      const colUs = canopyLen >= 16 ? [-canopyLen * 0.34, canopyLen * 0.34] : [0];
      for (const isl of colIslands) {
        for (const cu of colUs) {
          const [px, pz] = fr.P(cu, isl.v);
          LMK.put(matAndesite, box(fr, cu, isl.v, -0.20, 0.64, 0.75, 0.64), fid);
          LMK.put(matDarkCharc, cyl(px, pz, 0.55, clearH - 0.55, 0.21, 0.21, 10), fid);
        }
      }
      /* Soffit, structural deck, white fascia, accent stripe & LED soffit strips */
      LMK.put(matDarkCharc,  box(fr, 0, 0, clearH, canopyLen - 0.16, 0.18, canopyWid - 0.16), fid);
      LMK.put(matWhiteClean, box(fr, 0, 0, clearH + 0.14, canopyLen, fasciaH - 0.14, canopyWid), fid);
      LMK.put(accentMat,     box(fr, 0, 0, clearH + 0.24, canopyLen + 0.08, 0.24, canopyWid + 0.08), fid);
      LMK.put(matCoolGrey,   box(fr, 0, 0, clearH + fasciaH, canopyLen + 0.16, 0.12, canopyWid + 0.16), fid);
      for (const s of [...carSlots, ...(motoSlot ? [motoSlot] : [])]) {
        LMK.put(lbGlow, box(fr, 0, s.v, clearH - 0.04, canopyLen * 0.72, 0.06, 0.22), fid);
      }
    }

    /* 3) Central Glass Guardhouse / Pos Penjagaan seated on main island */
    const mainIsl = islands.find(s => s.isMain) || islands[0];
    if (mainIsl) {
      const ghL = 2.6, ghW = Math.max(1.05, Math.min(1.38, mainIsl.w + 0.08));
      LMK.put(matAndesite,   box(fr, -0.4, mainIsl.v, y0 + 0.22, ghL + 0.12, 0.34, ghW + 0.10), fid);
      LMK.put(skyGlassMat,   box(fr, -0.4, mainIsl.v, y0 + 0.56, ghL - 0.12, 1.85, ghW - 0.10), fid);
      LMK.put(matDarkCharc,  box(fr, -0.4, mainIsl.v, y0 + 0.56, ghL, 0.85, ghW), fid);
      for (const du of [-ghL * 0.48, ghL * 0.48]) {
        for (const dv of [-ghW * 0.46, ghW * 0.46]) {
          LMK.put(matDarkCharc, box(fr, -0.4 + du, mainIsl.v + dv, y0 + 0.56, 0.10, 1.92, 0.10), fid);
        }
      }
      LMK.put(matWhiteClean, box(fr, -0.4, mainIsl.v, y0 + 2.42, ghL + 0.55, 0.20, ghW + 0.45), fid);
      LMK.put(lbGlow,        box(fr, -0.4, mainIsl.v, y0 + 2.34, ghL * 0.65, 0.08, ghW * 0.65), fid);
      /* Security traffic cones flanking upstream island nose */
      for (const dv of [-0.32, 0.32]) {
        const [cxC, czC] = fr.P(-islLen * 0.5 - 0.45, mainIsl.v + dv);
        LMK.put(spbuRed,       cyl(cxC, czC, y0 + 0.02, 0.62, 0.08, 0.22, 6), fid);
        LMK.put(matWhiteClean, cyl(cxC, czC, y0 + 0.34, 0.14, 0.14, 0.17, 6), fid);
      }
    }

    /* 4) Per-Car-Lane: Manless Ticket/E-Money Dispenser (driver side), ANPR Post, Boom Arm + Rest Fork, Speed Bump */
    for (const lane of carSlots) {
      const leftIsl = islands.find(isl => isl.v < lane.v && Math.abs(isl.v - lane.v) < (lane.w + isl.w) * 0.65) || islands[0];
      const rightIsl = islands.find(isl => isl.v > lane.v && Math.abs(isl.v - lane.v) < (lane.w + isl.w) * 0.65) || islands[islands.length - 1];
      const uGate = 1.65;
      const uDisp = 0.55;
      /* Speed bump & white stop line */
      LMK.put(spbuYel,       box(fr, uGate - 0.85, lane.v, y0 + 0.01, 0.34, 0.08, lane.w - 0.35), fid);
      LMK.put(matWhiteClean, box(fr, uDisp - 1.35, lane.v, y0 + 0.015, 0.22, 0.015, lane.w - 0.4), fid);

      if (mode !== 'checkpoint') {
        /* Driver-side (left island edge for RHD Indonesia) manless ticket/tap-card pedestal */
        const dispV = leftIsl.v + leftIsl.w * 0.28;
        LMK.put(matDarkCharc, box(fr, uDisp, dispV, y0 + 0.22, 0.42, 1.36, 0.42), fid);
        LMK.put(accentMat,    box(fr, uDisp, dispV + 0.12, y0 + 1.12, 0.36, 0.38, 0.22), fid);
        LMK.put(lbGlow,       box(fr, uDisp - 0.14, dispV + 0.22, y0 + 1.12, 0.14, 0.24, 0.06), fid);
        LMK.put(matSteelBollard, box(fr, uDisp, dispV, y0 + 1.58, 0.52, 0.08, 0.54), fid);
        /* Upstream ANPR license-plate camera post */
        const [camX, camZ] = fr.P(uDisp - 2.1, dispV);
        LMK.put(matDarkCharc, cyl(camX, camZ, y0 + 0.22, 1.75, 0.06, 0.06, 6), fid);
        LMK.put(matWhiteClean, box(fr, uDisp - 2.0, dispV, y0 + 1.95, 0.28, 0.16, 0.18), fid);
      }

      /* Yellow barrier motor cabinet + red-white boom arm resting on opposite-side fork stand */
      const cabV = leftIsl.v + leftIsl.w * 0.32;
      const forkV = rightIsl.v - rightIsl.w * 0.32;
      const armSpan = Math.max(2.2, forkV - cabV);
      LMK.put(spbuYel,       box(fr, uGate, cabV, y0 + 0.22, 0.42, 1.06, 0.38), fid);
      LMK.put(matDarkCharc,  box(fr, uGate, forkV, y0 + 0.22, 0.14, 0.92, 0.14), fid);
      LMK.put(spbuYel,       box(fr, uGate, forkV, y0 + 1.12, 0.24, 0.10, 0.22), fid);
      LMK.put(matWhiteClean, box(fr, uGate, (cabV + forkV) * 0.5, y0 + 1.10, 0.10, 0.10, armSpan), fid);
      const nStripe = Math.max(3, Math.floor(armSpan / 0.72));
      for (let s = 0; s < nStripe; s += 2) {
        const sv = cabV + ((s + 0.5) / nStripe) * armSpan;
        LMK.put(spbuRed, box(fr, uGate, sv, y0 + 1.09, 0.12, 0.12, 0.34), fid);
      }
    }

    /* 5) Dedicated Motorcycle Lane (fenced chicane + narrow dispenser + short boom arm) */
    if (motoSlot) {
      const mLeft = islands[islands.length - 2];
      const mRight = islands[islands.length - 1];
      const uM = 1.55;
      for (const railV of [motoSlot.v - motoSlot.w * 0.46, motoSlot.v + motoSlot.w * 0.46]) {
        LMK.put(matSteelBollard, box(fr, 0, railV, y0 + 0.92, islLen * 0.85, 0.08, 0.08), fid);
        for (let pu = -islLen * 0.38; pu <= islLen * 0.38; pu += 1.65) {
          const [rx, rz] = fr.P(pu, railV);
          LMK.put(matDarkCharc, cyl(rx, rz, y0 + 0.04, 0.92, 0.05, 0.05, 6), fid);
        }
      }
      const mCabV = mLeft.v + mLeft.w * 0.32;
      const mForkV = mRight.v - mRight.w * 0.32;
      const mSpan = Math.max(1.2, mForkV - mCabV);
      LMK.put(ctx.spbuBlu || accentMat, box(fr, 0.45, mCabV, y0 + 0.22, 0.36, 1.18, 0.36), fid);
      LMK.put(lbGlow,                   box(fr, 0.45, mCabV + 0.18, y0 + 1.08, 0.22, 0.22, 0.06), fid);
      LMK.put(spbuYel,       box(fr, uM, mCabV, y0 + 0.22, 0.34, 0.96, 0.32), fid);
      LMK.put(matDarkCharc,  box(fr, uM, mForkV, y0 + 0.22, 0.12, 0.86, 0.12), fid);
      LMK.put(matWhiteClean, box(fr, uM, (mCabV + mForkV) * 0.5, y0 + 1.02, 0.09, 0.09, mSpan), fid);
      LMK.put(spbuRed,       box(fr, uM, (mCabV + mForkV) * 0.5, y0 + 1.01, 0.11, 0.11, mSpan * 0.45), fid);
      LMK.put(spbuYel,       box(fr, uM - 0.65, motoSlot.v, y0 + 0.01, 0.28, 0.07, motoSlot.w - 0.3), fid);
    }

    /* 6) Upstream Height-Restriction Gantry (portal columns outside outer lanes + MAX 2.2M bar) */
    if (withHeightGantry && mode !== 'exit') {
      const uG = -canopyLen * 0.5 - 3.6;
      const vOuter = totalW * 0.5 + 0.25;
      const gH = Math.min(clearH - 0.55, 3.85);
      for (const sd of [-1, 1]) {
        const [gx, gz] = fr.P(uG, sd * vOuter);
        LMK.put(matAndesite,  box(fr, uG, sd * vOuter, -0.15, 0.52, 0.45, 0.52), fid);
        LMK.put(matDarkCharc, cyl(gx, gz, 0.30, gH - 0.30, 0.14, 0.14, 8), fid);
      }
      LMK.put(spbuYel,      box(fr, uG, 0, gH - 0.25, 0.22, 0.34, vOuter * 2 + 0.3), fid);
      LMK.put(matDarkCharc, box(fr, uG, 0, gH - 0.65, 0.14, 0.24, Math.max(3.2, totalW - 1.6)), fid);
      for (const dv of [-totalW * 0.25, totalW * 0.25]) {
        const [cxH, czH] = fr.P(uG, dv);
        LMK.put(matSteelBollard, cyl(cxH, czH, gH - 0.42, 0.24, 0.03, 0.03, 6), fid);
      }
    }
  };

  /**
   * H) ROAD DIVIDER / CHANNELIZATION STRIP
   *    Follows `ptsXZ` spline/segments:
   *    - 'jersey': trapezoidal concrete MCB Jersey barrier with reflection tabs
   *    - 'water': alternating red/white interlocking plastic water barriers
   *    - 'delineator': orange flexible stick cones with twin white reflective collars
   *    - 'island': raised yellow-black curb channelizing island with bollards & shrubs
   *    - 'guardrail': pedestrian steel sidewalk guardrail
   */
  const emitRoadDividerStrip = (ptsXZ, spec = {}) => {
    if (!ptsXZ || ptsXZ.length < 2) return;
    const kind = spec.kind || 'jersey';
    const y0 = spec.y0 ?? 0.03;
    const fid = spec.fid ?? -1;
    const curve = new THREE.CatmullRomCurve3(ptsXZ.map(([x, z]) => new THREE.Vector3(x, 0, z)));
    const totalLen = curve.getLength();
    const step = spec.step ?? (kind === 'jersey' ? 2.15 : kind === 'water' ? 1.35 : kind === 'delineator' ? 2.25 : 2.6);
    const n = Math.max(2, Math.round(totalLen / step));

    if (kind === 'jersey') {
      /* Build reusable trapezoidal Jersey barrier profile along each 2.0m segment */
      for (let i = 0; i < n; i++) {
        const tm = (i + 0.5) / n;
        const p0 = curve.getPoint(i / n), p1 = curve.getPoint((i + 1) / n), pm = curve.getPoint(tm);
        const segL = Math.max(0.8, Math.hypot(p1.x - p0.x, p1.z - p0.z) - 0.08);
        const fS = frame(pm.x, pm.z, Math.atan2(p1.z - p0.z, p1.x - p0.x));
        LMK.put(matConcreteSlab, box(fS, 0, 0, y0, segL, 0.26, 0.58), fid);
        LMK.put(matConcreteSlab, box(fS, 0, 0, y0 + 0.26, segL, 0.34, 0.38), fid);
        LMK.put(matGraniteCurb,  box(fS, 0, 0, y0 + 0.60, segL, 0.24, 0.22), fid);
        LMK.put((i & 1) ? spbuYel : matWhiteClean, box(fS, 0, 0, y0 + 0.84, 0.24, 0.06, 0.14), fid);
      }
      return;
    }

    if (kind === 'water') {
      for (let i = 0; i < n; i++) {
        const tm = (i + 0.5) / n;
        const p0 = curve.getPoint(i / n), p1 = curve.getPoint((i + 1) / n), pm = curve.getPoint(tm);
        const segL = Math.max(0.6, Math.hypot(p1.x - p0.x, p1.z - p0.z) - 0.06);
        const fS = frame(pm.x, pm.z, Math.atan2(p1.z - p0.z, p1.x - p0.x));
        const mW = (i & 1) ? matWhiteClean : spbuRed;
        LMK.put(mW, box(fS, 0, 0, y0, segL, 0.44, 0.50), fid);
        LMK.put(mW, box(fS, 0, 0, y0 + 0.44, segL * 0.92, 0.36, 0.30), fid);
      }
      return;
    }

    if (kind === 'delineator') {
      for (let i = 0; i <= n; i++) {
        const p = curve.getPoint(i / n);
        LMK.put(matDarkCharc,  cyl(p.x, p.z, y0, 0.06, 0.17, 0.18, 6), fid);
        LMK.put(spbuRed,       cyl(p.x, p.z, y0 + 0.06, 0.72, 0.055, 0.065, 8), fid);
        LMK.put(matWhiteClean, cyl(p.x, p.z, y0 + 0.42, 0.09, 0.062, 0.062, 8), fid);
        LMK.put(matWhiteClean, cyl(p.x, p.z, y0 + 0.60, 0.09, 0.060, 0.060, 8), fid);
      }
      return;
    }

    if (kind === 'guardrail') {
      for (let i = 0; i < n; i++) {
        const p0 = curve.getPoint(i / n), p1 = curve.getPoint((i + 1) / n);
        const segL = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        const fS = frame((p0.x + p1.x) * 0.5, (p0.z + p1.z) * 0.5, Math.atan2(p1.z - p0.z, p1.x - p0.x));
        LMK.put(matDarkCharc,    cyl(p0.x, p0.z, y0, 1.04, 0.045, 0.045, 6), fid);
        LMK.put(matSteelBollard, box(fS, 0, 0, y0 + 0.92, segL + 0.06, 0.07, 0.07), fid);
        LMK.put(matDarkCharc,    box(fS, 0, 0, y0 + 0.52, segL + 0.04, 0.05, 0.05), fid);
      }
      const pEnd = curve.getPoint(1);
      LMK.put(matDarkCharc, cyl(pEnd.x, pEnd.z, y0, 1.04, 0.045, 0.045, 6), fid);
      return;
    }

    /* 'island': raised channelizing curb island with bollards & low shrubs */
    const wid = spec.wid ?? 1.65;
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];
    for (let i = 0; i < n; i++) {
      const p0 = curve.getPoint(i / n), p1 = curve.getPoint((i + 1) / n);
      const segL = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const fS = frame((p0.x + p1.x) * 0.5, (p0.z + p1.z) * 0.5, Math.atan2(p1.z - p0.z, p1.x - p0.x));
      LMK.put((i & 1) ? spbuYel : matCurbDark, box(fS, 0, 0, y0, segL + 0.14, 0.18, wid), fid);
      LMK.put(matPedGranite, box(fS, 0, 0, y0 + 0.16, segL + 0.06, 0.06, Math.max(0.4, wid - 0.32)), fid);
      if (i % 2 === 1 && wid >= 1.3) {
        const h = h01(p0.x, p0.z);
        window.__EXTRA_SHRUBS.push([(p0.x + p1.x) * 0.5, y0 + 0.22, (p0.z + p1.z) * 0.5, h * 6.28, 0.85, 0.62, 0.85, 0.18, 0.48, 0.18]);
      }
    }
    const pA = curve.getPoint(0), pB = curve.getPoint(1);
    emitBollard(pA.x, pA.z, y0 + 0.20, fid, true);
    emitBollard(pB.x, pB.z, y0 + 0.20, fid, true);
  };

  /**
   * I) LOBBY DROP-OFF, VALET & OJOL / SECURITY VESTIBULE KIT
   *    Frame `fr`: origin at sidewalk curb edge facing drop-off lane (+u along curb, +v toward lane, -v toward doors).
   */
  const emitLobbyDropOffKit = (fr, spec = {}) => {
    const y0 = spec.y0 ?? 0.06;
    const fid = spec.fid ?? -1;
    const accentMat = spec.accentMat || ctx.spbuBlu || matSteelBollard;
    const skyGlassMat = ctx.w1SkyGlass || matDarkCharc;

    /* 1) Valet Parking Podium Desk + Architectural Umbrella + Curb Cones */
    const uVal = spec.valetU ?? 4.8;
    LMK.put(matDarkCharc,  box(fr, uVal, -0.65, y0, 1.55, 1.12, 0.72), fid);
    LMK.put(accentMat,     box(fr, uVal, -0.26, y0 + 0.78, 1.48, 0.28, 0.08), fid);
    LMK.put(lbGlow,        box(fr, uVal, -0.24, y0 + 0.46, 1.25, 0.16, 0.06), fid);
    const [ux, uz] = fr.P(uVal - 0.15, -1.05);
    LMK.put(matSteelBollard, cyl(ux, uz, y0, 2.45, 0.05, 0.05, 6), fid);
    LMK.put(matWhiteClean,   box(fr, uVal - 0.15, -1.05, y0 + 2.45, 2.35, 0.18, 2.35), fid);
    for (const duC of [-1.4, 1.4]) {
      const [cxO, czO] = fr.P(uVal + duC, 0.35);
      LMK.put(spbuRed,       cyl(cxO, czO, y0, 0.58, 0.08, 0.20, 6), fid);
      LMK.put(matWhiteClean, cyl(cxO, czO, y0 + 0.30, 0.12, 0.13, 0.16, 6), fid);
    }

    /* 2) Lobby Doorway Security Vestibule (walk-through metal detectors + bag-check desk + stanchions) */
    if (spec.withSecurity !== false) {
      const vSec = spec.secV ?? -2.55;
      for (const duM of [-0.95, 0.95]) {
        LMK.put(matDarkCharc, box(fr, duM - 0.42, vSec, y0, 0.14, 2.18, 0.56), fid);
        LMK.put(matDarkCharc, box(fr, duM + 0.42, vSec, y0, 0.14, 2.18, 0.56), fid);
        LMK.put(matCoolGrey,  box(fr, duM, vSec, y0 + 2.16, 0.98, 0.16, 0.58), fid);
        LMK.put(lbGlow,       box(fr, duM, vSec + 0.28, y0 + 2.18, 0.62, 0.10, 0.06), fid);
      }
      LMK.put(matAndesite, box(fr, 2.15, vSec, y0, 1.35, 0.82, 0.65), fid);
      for (const duS of [-2.3, -1.6, 1.6, 2.3]) {
        const [sx, sz] = fr.P(duS, vSec + 0.95);
        LMK.put(matSteelBollard, cyl(sx, sz, y0, 0.92, 0.04, 0.04, 6), fid);
        LMK.put(matDarkCharc,    cyl(sx, sz, y0, 0.05, 0.16, 0.16, 8), fid);
      }
      LMK.put(matDarkCharc, box(fr, -1.95, vSec + 0.95, y0 + 0.84, 0.72, 0.06, 0.04), fid);
      LMK.put(matDarkCharc, box(fr,  1.95, vSec + 0.95, y0 + 0.84, 0.72, 0.06, 0.04), fid);
    }

    /* 3) Illuminated Mall Wayfinding Monolith + 3-Bin Sorted Waste Station */
    const uTot = spec.totemU ?? -5.2;
    LMK.put(matAndesite,  box(fr, uTot, -1.15, y0, 1.45, 0.24, 0.52), fid);
    LMK.put(matDarkCharc, box(fr, uTot, -1.15, y0 + 0.24, 1.24, 2.55, 0.26), fid);
    LMK.put(lbGlow,       box(fr, uTot, -1.00, y0 + 0.55, 0.96, 1.95, 0.05), fid);
    const uBin = spec.binU ?? -7.4;
    LMK.put(matDarkCharc, box(fr, uBin, -0.95, y0, 1.65, 0.86, 0.48), fid);
    LMK.put(matLeafL,     box(fr, uBin - 0.52, -0.95, y0 + 0.12, 0.46, 0.78, 0.50), fid);
    LMK.put(spbuYel,      box(fr, uBin,        -0.95, y0 + 0.12, 0.46, 0.78, 0.50), fid);
    LMK.put(matCoolGrey,  box(fr, uBin + 0.52, -0.95, y0 + 0.12, 0.46, 0.78, 0.50), fid);

    /* 4) Optional Smoking Shelter */
    if (spec.withSmokingShelter) {
      const uSm = spec.smokeU ?? 9.5;
      LMK.put(matPedGranite, box(fr, uSm, -1.35, y0 - 0.04, 3.8, 0.08, 2.2), fid);
      LMK.put(skyGlassMat,   box(fr, uSm, -2.25, y0 + 0.12, 3.4, 2.15, 0.08), fid);
      LMK.put(matDarkCharc,  box(fr, uSm, -1.35, y0 + 2.35, 3.8, 0.14, 2.1), fid);
      for (const duP of [-1.7, 1.7]) {
        const [px, pz] = fr.P(uSm + duP, -2.15);
        LMK.put(matDarkCharc, cyl(px, pz, y0, 2.35, 0.06, 0.06, 6), fid);
      }
      LMK.put(woodLM, box(fr, uSm, -1.75, y0 + 0.42, 2.4, 0.12, 0.48), fid);
      const [ax, az] = fr.P(uSm + 1.45, -0.65);
      LMK.put(matSteelBollard, cyl(ax, az, y0, 0.95, 0.11, 0.11, 8), fid);
    }

    /* 5) Optional Dedicated Ojol / Ride-Hailing Waiting Shelter */
    if (spec.withOjolShelter) {
      LMK.put(matPedGranite, box(fr, 0, -1.25, y0 - 0.04, 6.2, 0.12, 2.6), fid);
      LMK.put(matDarkCharc,  box(fr, 0, -2.20, y0 + 0.10, 5.6, 2.45, 0.12), fid);
      LMK.put(skyGlassMat,   box(fr, 0, -2.14, y0 + 0.35, 5.0, 1.95, 0.06), fid);
      LMK.put(matWhiteClean, box(fr, 0, -1.20, y0 + 2.55, 6.0, 0.22, 2.3), fid);
      LMK.put(accentMat,     box(fr, 0, -0.02, y0 + 2.66, 5.8, 0.32, 0.14), fid);
      LMK.put(lbGlow,        box(fr, 0, -0.15, y0 + 2.48, 5.0, 0.08, 0.16), fid);
      LMK.put(woodLM,        box(fr, 0, -1.70, y0 + 0.46, 4.4, 0.12, 0.48), fid);
      for (const du of [-2.6, 2.6]) {
        const [px, pz] = fr.P(du, -0.35);
        LMK.put(matDarkCharc, cyl(px, pz, y0, 2.55, 0.08, 0.08, 8), fid);
      }
    }
  };

  /**
   * J) BACK-OF-HOUSE MALL LOADING DOCK & LOGISTICS SERVICE BAY
   *    Elevated concrete dock platform, rubber dock bumpers, tall rolling shutter doors,
   *    wall-anchored steel rain canopy with tie-rods, hydrant, utility enclosure, and parked box trucks.
   */
  const emitLoadingDockBay = (fr, spec = {}) => {
    const nBays = spec.nBays ?? 3;
    const bayW = spec.bayW ?? 5.0;
    const len = nBays * bayW + 4.0;
    const y0 = spec.y0 ?? 0.02;
    const fid = spec.fid ?? -1;
    const dockH = 1.12;
    const dockD = 3.6;

    /* 1) Concrete service apron & elevated loading dock deck with yellow-black edge striping */
    LMK.put(matConcreteSlab, box(fr, 0, dockD * 0.5 + 4.8, y0, len + 4.0, 0.08, 12.5), fid);
    LMK.put(matAndesite,     box(fr, 0, dockD * 0.5, y0, len, dockH, dockD), fid);
    LMK.put(matConcreteSlab, box(fr, 0, dockD * 0.5, y0 + dockH, len + 0.12, 0.12, dockD + 0.12), fid);
    LMK.put(spbuYel,         box(fr, 0, dockD + 0.02, y0 + dockH - 0.18, len, 0.22, 0.08), fid);

    /* 2) Industrial rolling shutter bays + rubber bumpers + wall-anchored steel canopy */
    LMK.put(matDarkCharc, box(fr, 0, -0.15, y0 + dockH, len - 0.6, 4.4, 0.42), fid);
    LMK.put(matCoolGrey,  box(fr, 0, 1.35, y0 + 4.65, len, 0.18, 3.2), fid);
    for (let i = 0; i < nBays; i++) {
      const bu = -((nBays - 1) * 0.5) * bayW + i * bayW;
      LMK.put(matCoolGrey,  box(fr, bu, 0.10, y0 + dockH + 0.10, 3.4, 3.5, 0.14), fid);
      LMK.put(matDarkCharc, box(fr, bu, 0.22, y0 + dockH + 3.55, 3.6, 0.42, 0.34), fid);
      LMK.put(i % 2 === 0 ? matLeafL : spbuRed, box(fr, bu + 1.95, 0.18, y0 + dockH + 3.2, 0.18, 0.28, 0.12), fid);
      /* Paired black rubber dock bumpers */
      for (const duB of [-1.25, 1.25]) {
        LMK.put(matDarkCharc, box(fr, bu + duB, dockD + 0.08, y0 + dockH - 0.32, 0.28, 0.48, 0.22), fid);
      }
      /* Diagonal canopy tension tie-rod anchored to wall (zero floating!) */
      LMK.put(matSteelBollard, box(fr, bu, 1.2, y0 + 5.25, 0.08, 0.08, 2.7), fid);
    }

    /* 3) Red pillar fire hydrant + safety bollards + waste roll-off bin */
    const [hx, hz] = fr.P(-len * 0.5 - 1.2, dockD * 0.6);
    LMK.put(spbuRed, cyl(hx, hz, y0 + 0.08, 0.92, 0.14, 0.16, 8), fid);
    LMK.put(spbuRed, cyl(hx, hz, y0 + 1.00, 0.12, 0.18, 0.12, 8), fid);
    for (const sd of [-1, 1]) {
      const [bx, bz] = fr.P(sd * (len * 0.5 + 0.6), dockD + 0.8);
      emitBollard(bx, bz, y0 + 0.08, fid, true);
    }

    /* 4) Optional parked white logistics box trucks backed flush to dock bumpers */
    const nTrucks = Math.min(nBays, spec.trucks ?? 1);
    for (let t = 0; t < nTrucks; t++) {
      const tu = -((nBays - 1) * 0.5) * bayW + t * bayW;
      const tv = dockD + 4.4;
      /* Cargo box + cab + windshield + 4 wheels */
      LMK.put(matWhiteClean, box(fr, tu, tv - 1.25, y0 + 1.05, 2.35, 2.45, 5.2), fid);
      LMK.put(matWhiteClean, box(fr, tu, tv + 2.35, y0 + 0.58, 2.20, 2.10, 1.85), fid);
      LMK.put(matDarkCharc,  box(fr, tu, tv + 3.28, y0 + 1.48, 2.02, 0.82, 0.10), fid);
      for (const [wu, wv] of [[-1.05, tv - 2.6], [1.05, tv - 2.6], [-1.05, tv + 2.2], [1.05, tv + 2.2]]) {
        LMK.put(matDarkCharc, box(fr, tu + wu, wv, y0 + 0.08, 0.28, 0.82, 0.82), fid);
      }
    }
  };

  /**
   * K) ECOLOGICAL GUILD PLANTING (clustered natural rhythm, 5 shrub archetypes + multi-species canopy)
   *    Guilds: 'toll_spire' | 'mall_tropical' | 'ramp_shade'
   */
  const plantEcologicalGuild = (pts, opts = {}) => {
    if (!pts || pts.length < 2) return;
    const guild = opts.guild || 'toll_spire';
    const yTree = opts.yTree ?? 0.58;
    const yShrub = opts.yShrub ?? (yTree + 0.08);
    const latOff = opts.latOff ?? 0;
    const width = opts.width ?? 2.4;
    const seed0 = opts.seed ?? 17;
    const skipFn = opts.skipFn || null;
    ctx.state.EXTRA_TREES = ctx.state.EXTRA_TREES || [];
    const treesOut = opts.treesOut || ctx.state.EXTRA_TREES;
    window.__EXTRA_SHRUBS = window.__EXTRA_SHRUBS || [];

    const hash = (v) => { const s = Math.sin(v * 127.1 + seed0 * 31.7) * 43758.5453; return s - Math.floor(s); };
    const GUILD_SP = {
      toll_spire:    [2, 2, 2, 11, 4, 8],
      mall_tropical: [3, 11, 4, 5, 13, 3],
      ramp_shade:    [0, 2, 8, 1, 14, 4],
    };
    const GUILD_SHRUB = {
      toll_spire:    ['shrubPucuk', 'shrubGrass', 'shrubBloom', 'shrub'],
      mall_tropical: ['shrubPalm', 'shrubBloom', 'shrubGrass', 'shrubPucuk'],
      ramp_shade:    ['shrub', 'shrubGrass', 'shrubPucuk', 'shrubBloom'],
    };
    const spPool = GUILD_SP[guild] || GUILD_SP.toll_spire;
    const shPool = GUILD_SHRUB[guild] || GUILD_SHRUB.toll_spire;

    /* Resample polyline every 2.8m for organic clustered placement */
    let acc = 0;
    const step = opts.shrubStep ?? 2.6;
    let idx = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const segL = Math.hypot(dx, dz);
      if (segL < 0.4) continue;
      const tx = dx / segL, tz = dz / segL;
      const nx = -tz, nz = tx; // left normal
      const yaw = Math.atan2(tz, tx);
      for (let s = 0; s < segL; s += step) {
        acc += step;
        idx++;
        const h = hash(idx);
        const h2 = hash(idx + 91.3);
        const cx = x0 + tx * s + nx * (latOff + (h - 0.5) * width * 0.35);
        const cz = z0 + tz * s + nz * (latOff + (h - 0.5) * width * 0.35);
        if (skipFn && skipFn(cx, cz)) continue;

        /* Clustered tree rhythm (3-4 trees in a grove, then 8-13m open visual window!) */
        const cycle = (acc % 26);
        const inCluster = cycle < 13.5;
        if (treesOut && inCluster && (idx % 2 === 0 || (guild === 'toll_spire' && h < 0.62))) {
          const sp = spPool[Math.floor(h2 * spPool.length)];
          const sc = sp === 2 ? (0.92 + h * 0.34) : sp === 3 ? (0.95 + h * 0.25) : (0.86 + h * 0.32);
          treesOut.push([cx, cz, sp, sc, 0.0, 2, yTree]);
        }

        /* Understory multi-archetype botanical shrubs */
        const nSh = opts.denseShrubs ? 2 : 1;
        for (let k = 0; k < nSh; k++) {
          const hk = hash(idx * 3.1 + k * 19.7);
          const ox = nx * ((hk - 0.5) * width * 0.68);
          const oz = nz * ((hk - 0.5) * width * 0.68);
          const sx = cx + ox, sz = cz + oz;
          if (skipFn && skipFn(sx, sz)) continue;
          const arch = shPool[(idx + k + (hk > 0.68 ? 1 : 0)) % shPool.length];
          const col = arch === 'shrubBloom'
            ? (hk < 0.5 ? [0.84, 0.22, 0.44] : [0.76, 0.28, 0.62])
            : arch === 'shrubPucuk'
              ? [0.68, 0.34, 0.16]
              : arch === 'shrubGrass'
                ? [0.26, 0.54, 0.18]
                : [0.18, 0.48, 0.18];
          const sc = 0.88 + hk * 0.46;
          window.__EXTRA_SHRUBS.push([
            sx, yShrub, sz, yaw + hk * 3.14,
            sc, sc * (arch === 'shrubPucuk' ? 1.18 : 0.88), sc,
            col[0], col[1], col[2], arch,
          ]);
        }
      }
    }
  };

  /**
   * L) LANDSCAPED HIGHWAY MEDIAN BERM (Tol Dalam Kota / Arterial Berm)
   *    Continuous raised earthwork + lawn turf + batu kali border curbs + optional guardrail
   *    ('wbeam' | 'jersey' | 'doubleRail' | 'none') + ecological guild vegetation.
   */
  const emitHighwayMedianBerm = (pts, opts = {}) => {
    if (!pts || pts.length < 2) return;
    const width = opts.width ?? 2.8;
    const yBase = opts.yBase ?? 0.54;
    const bermH = opts.bermH ?? 0.26;
    const guardrail = opts.guardrail || 'wbeam'; // 'wbeam' | 'jersey' | 'doubleRail' | 'none'
    const railSide = opts.railSide ?? 0; // -1 left, +1 right, 0 both/center
    const skipFn = opts.skipFn || null;
    const fid = opts.fid ?? -1;

    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const segL = Math.hypot(dx, dz);
      if (segL < 0.5) continue;
      const nSub = Math.max(1, Math.ceil(segL / 5.5));
      const ang = Math.atan2(dz, dx);
      for (let s = 0; s < nSub; s++) {
        const t0 = s / nSub, t1 = (s + 1) / nSub;
        const mx = x0 + dx * (t0 + t1) * 0.5;
        const mz = z0 + dz * (t0 + t1) * 0.5;
        if (skipFn && skipFn(mx, mz)) continue;
        const sl = segL / nSub + 0.14;
        const fr = frame(mx, mz, ang);
        /* Stepped earthwork berm + alternating Indonesian kanstin curbs + lush turf crown */
        LMK.put(matAndesite,  box(fr, 0, 0, yBase - 0.04, sl, 0.16, width + 0.30), fid);
        LMK.put(matSoilMulch, box(fr, 0, 0, yBase + 0.08, sl, bermH * 0.55, width - 0.12), fid);
        LMK.put(matLawnTurf,  box(fr, 0, 0, yBase + bermH * 0.55, sl - 0.06, bermH * 0.45, width - 0.34), fid);
        const kanMat = (s & 1) === 0 ? matDarkCharc : matWhiteClean;
        LMK.put(kanMat, box(fr, 0, -(width * 0.5 + 0.14), yBase - 0.02, sl * 0.96, 0.16, 0.14), fid);
        LMK.put(kanMat, box(fr, 0,  (width * 0.5 + 0.14), yBase - 0.02, sl * 0.96, 0.16, 0.14), fid);

        if (guardrail === 'jersey') {
          const vOff = railSide === 0 ? 0 : railSide * (width * 0.5 + 0.24);
          LMK.put(matConcreteSlab, box(fr, 0, vOff, yBase - 0.02, sl, 0.36, 0.44), fid);
          LMK.put(matConcreteSlab, box(fr, 0, vOff, yBase + 0.32, sl, 0.52, 0.24), fid);
          LMK.put(spbuYel,         box(fr, 0, vOff, yBase + 0.84, 0.16, 0.06, 0.14), fid);
        } else if (guardrail === 'wbeam' || guardrail === 'doubleRail') {
          const sides = guardrail === 'doubleRail' ? [0] : (railSide === 0 ? [-1, 1] : [railSide]);
          for (const sd of sides) {
            const vOff = sd * (width * 0.5 + 0.16);
            LMK.put(matCoolGrey, box(fr, 0, vOff, yBase + 0.48, sl, 0.22, 0.06), fid);
            LMK.put(matSteelBollard, box(fr, 0, vOff, yBase - 0.04, 0.10, 0.72, 0.10), fid);
            if ((s & 1) === 0) LMK.put(spbuYel, box(fr, 0, vOff, yBase + 0.60, 0.10, 0.05, 0.08), fid);
          }
        }
      }
    }

    if (opts.guild) {
      plantEcologicalGuild(pts, {
        guild: opts.guild,
        yTree: yBase + bermH * 0.72,
        yShrub: yBase + bermH * 0.78,
        width: Math.max(0.9, width - 0.5),
        skipFn,
        seed: opts.seed ?? 31,
        treesOut: opts.treesOut,
        denseShrubs: true,
      });
    }
  };

  const mats = {
    matConcreteSlab, matPavingBlock, matPedGranite, matDriveAsphalt,
    matWeatheredPatch, matSoilMulch, matGravelBed, matLawnTurf,
    matDrainGrate, matGraniteCurb, matCurbDark, matSteelBollard,
  };

  return {
    ...mats,
    mats,
    emitCurbAndDrains,
    emitFramedPlanter,
    emitBollard,
    composeCommercialForecourt,
    composeRoadsideVerge,
    composeServiceAndLoadingZone,
    composeResidentialFrontage,
    composeVacantSetbackParcel,
    plantBiodiverseGrove,
    emitRooftopPalm,
    emitMallEntryGateComplex,
    emitRoadDividerStrip,
    emitLobbyDropOffKit,
    emitLoadingDockBay,
    plantEcologicalGuild,
    emitHighwayMedianBerm,
  };
}
