import * as THREE from 'three';
import {
  offR as kernelOffR,
  safeInset as kernelSafeInset,
  dominantWallAngle as kernelDominantWallAngle,
  safeRoofBox as kernelSafeRoofBox,
  tubeBetween,
} from '../arch/tectonic-kernel.js';

/**
 * Shared Tectonic Architectural Shape Grammar for JakSim (`ctx.TEC`).
 *
 * Replaces arbitrary box/cylinder stacking with true constructed architecture:
 *  - Chamfered polygon massing (`chamferRing`) & lofted/profiled curved shells (`extrudeLoftedShell`)
 *  - Positive/negative recessed wall opening systems (`recessedBayWall`): recessed glazing inside real
 *    structural piers, continuous floor spandrel beams, protruding sun-breaker ledges & corner shear walls
 *  - Grounded structural porte-cochères (`groundedPorteCochere`): stone plinth deck -> pedestal -> column
 *    shaft -> capital -> transfer beam -> cantilevered fascia + recessed soffit + steel tie-rods
 *  - True roof-wall-parapet-drainage junctions (`roofAssembly`): continuous hollow parapets with overhanging
 *    coping caps + recessed waterproof decks + louvered MEP penthouses, OR pitched hipped terracotta roofs
 *    with overhanging eaves, fascia, corbels, ridge/hip beams & dormers
 *  - Integrated architectural fascia signage frames & grounded entrance monument pylons
 *
 * Every assembly is derived from its host polygon/edge coordinate frame with zero floating gaps,
 * zero coplanar Z-fighting, and strong sculptural readability even in untextured clay render.
 */
export function createTectonicGrammar(ctx) {
  const { LK, LMK, areaR, centroid, inRing } = ctx;
  const { frame, box, cyl, ext, tris, quad, edges } = LK;

  /** Compute signed polygon winding & outward-pointing normalized edge records with clean local frames. */
  const polyEdges = (ring, minL = 1.0) => {
    const out = [];
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      if (l < minL) continue;
      const tx = dx / l, tz = dz / l;
      let nx = tz, nz = -tx;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      if (inRing(mx + nx * 0.35, mz + nz * 0.35, ring)) { nx = -nx; nz = -nz; }
      const fr = frame(a[0], a[1], Math.atan2(dz, dx));
      const outS = (fr.v[0] * nx + fr.v[1] * nz) >= 0 ? 1 : -1;
      out.push({ i, a, b, l, mx, mz, tx, tz, nx, nz, fr, outS });
    }
    return out;
  };

  /** Offset a polygon outward (+d) or inward (-d) with miter clamping (delegated to shared `tectonic-kernel.js`). */
  const offsetRing = (ring, d) => {
    if (!ring || ring.length < 3 || Math.abs(d) < 1e-4) return ring ? ring.map(p => [p[0], p[1]]) : [];
    return kernelOffR(ring, d);
  };

  /** Concave-safe mitered inward inset (delegated to shared `tectonic-kernel.js`). */
  const safeInset = (ring, d) => kernelSafeInset(ring, d);

  /** Bevel/chamfer sharp corners of a polygon ring by distance `bevel` (m), preserving edge continuity. */
  const chamferRing = (ring, bevel = 0.85) => {
    if (bevel <= 0.05 || ring.length < 3) return ring;
    const n = ring.length, out = [];
    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n], cur = ring[i], next = ring[(i + 1) % n];
      const dx1 = cur[0] - prev[0], dz1 = cur[1] - prev[1], l1 = Math.hypot(dx1, dz1);
      const dx2 = next[0] - cur[0], dz2 = next[1] - cur[1], l2 = Math.hypot(dx2, dz2);
      if (l1 < bevel * 2.6 || l2 < bevel * 2.6) { out.push(cur); continue; }
      const dot = (dx1 * dx2 + dz1 * dz2) / (l1 * l2);
      if (dot > 0.86) { out.push(cur); continue; } // nearly collinear — keep smooth curve intact
      const b = Math.min(bevel, l1 * 0.22, l2 * 0.22);
      out.push([cur[0] - (dx1 / l1) * b, cur[1] - (dz1 / l1) * b]);
      out.push([cur[0] + (dx2 / l2) * b, cur[1] + (dz2 / l2) * b]);
    }
    return out;
  };

  /**
   * Custom BufferGeometry lofted shell along a polygon ring from y0 -> y1.
   * Supports height-varying radial scale, outward wall bulge (e.g. billowing sail facade on Mina Bahari IV!),
   * and lateral wave oscillation along perimeter with clean hard vertical creases and smooth horizontal curvature.
   */
  const extrudeLoftedShell = (ring, y0, y1, opts = {}) => {
    const {
      steps = 8,
      scaleFn = null,     // (t) => radial scale around centroid
      offsetFn = null,    // (t, edgeDirX, edgeDirZ, idx, n) => outward normal offset in meters
      capTop = true,
      capBot = false,
    } = opts;
    const [cx, cz] = centroid(ring);
    const n = ring.length;
    const rings3D = [];
    const baseNormals = [];
    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n], cur = ring[i], next = ring[(i + 1) % n];
      const l1 = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) || 1;
      const l2 = Math.hypot(next[0] - cur[0], next[1] - cur[1]) || 1;
      let n1x = (cur[1] - prev[1]) / l1, n1z = -(cur[0] - prev[0]) / l1;
      let n2x = (next[1] - cur[1]) / l2, n2z = -(next[0] - cur[0]) / l2;
      if (inRing((prev[0] + cur[0]) * 0.5 + n1x * 0.3, (prev[1] + cur[1]) * 0.5 + n1z * 0.3, ring)) { n1x = -n1x; n1z = -n1z; }
      if (inRing((cur[0] + next[0]) * 0.5 + n2x * 0.3, (cur[1] + next[1]) * 0.5 + n2z * 0.3, ring)) { n2x = -n2x; n2z = -n2z; }
      let nx = n1x + n2x, nz = n1z + n2z;
      const nl = Math.hypot(nx, nz) || 1;
      baseNormals.push([nx / nl, nz / nl]);
    }
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const y = y0 + (y1 - y0) * t;
      const sc = scaleFn ? scaleFn(t) : 1.0;
      const row = [];
      for (let i = 0; i < n; i++) {
        const [nx, nz] = baseNormals[i];
        const off = offsetFn ? offsetFn(t, nx, nz, i, n, ring[i][0] - cx, ring[i][1] - cz) : 0;
        const px = cx + (ring[i][0] - cx) * sc + nx * off;
        const pz = cz + (ring[i][1] - cz) * sc + nz * off;
        row.push([px, y, pz]);
      }
      rings3D.push(row);
    }
    const pts = [];
    for (let s = 0; s < steps; s++) {
      const r0 = rings3D[s], r1 = rings3D[s + 1];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = r0[i], b = r0[j], c = r1[j], d = r1[i];
        // Check outward winding against vertex normal
        const ex = b[0] - a[0], ez = b[2] - a[2];
        const fx = -ez, fz = ex; // candidate outward normal
        const [bnx, bnz] = baseNormals[i];
        if (fx * bnx + fz * bnz >= 0) {
          pts.push(a, b, c, a, c, d);
        } else {
          pts.push(a, c, b, a, d, c);
        }
      }
    }
    if (capTop) {
      const top2D = rings3D[steps].map(p => [p[0], p[2]]);
      const shape = new THREE.Shape(top2D.map(([x, z]) => new THREE.Vector2(x, -z)));
      const gCap = new THREE.ShapeGeometry(shape).rotateX(-Math.PI * 0.5).translate(0, y1, 0);
      const posA = gCap.attributes.position, idx = gCap.index;
      if (idx) {
        for (let k = 0; k < idx.count; k += 3) {
          const i0 = idx.getX(k), i1 = idx.getX(k + 1), i2 = idx.getX(k + 2);
          pts.push(
            [posA.getX(i0), y1, posA.getZ(i0)],
            [posA.getX(i1), y1, posA.getZ(i1)],
            [posA.getX(i2), y1, posA.getZ(i2)],
          );
        }
      }
    }
    if (capBot) {
      const bot2D = rings3D[0].map(p => [p[0], p[2]]);
      const shape = new THREE.Shape(bot2D.map(([x, z]) => new THREE.Vector2(x, -z)));
      const gCap = new THREE.ShapeGeometry(shape).rotateX(-Math.PI * 0.5).translate(0, y0, 0);
      const posA = gCap.attributes.position, idx = gCap.index;
      if (idx) {
        for (let k = 0; k < idx.count; k += 3) {
          const i0 = idx.getX(k), i1 = idx.getX(k + 1), i2 = idx.getX(k + 2);
          pts.push(
            [posA.getX(i0), y0, posA.getZ(i0)],
            [posA.getX(i2), y0, posA.getZ(i2)],
            [posA.getX(i1), y0, posA.getZ(i1)],
          );
        }
      }
    }
    return tris(pts);
  };

  /**
   * True Tectonic Recessed-Opening Facade Wall System (`recessedBayWall`).
   * Builds a deep architectural grid around a recessed glazed core:
   *  1) Inner glazed core recessed physically by `recess` (0.45..0.95 m) behind the outer structural plane
   *  2) Continuous structural spandrel slabs & protruding horizontal sun-breakers (`browD`) per floor
   *  3) Ground-to-roof structural vertical piers/pilasters on module `bayW` + solid corner shear piers
   *  4) Optional recessed gallery railings / loggia balconies for residential & hospital wings
   */
  const recessedBayWall = (ring, y0, y1, fid, opts = {}) => {
    const {
      matFrame,
      matGlass,
      matAccent = null,
      matPlinth = null,
      matRail = null,
      floorH = 3.6,
      bayW = 4.2,
      recess = 0.62,
      spandrelH = 1.08,
      pierW = 0.58,
      browD = 0.36,       // horizontal sun-shading drip ledge projection past structural plane
      cornerPierW = 1.45, // solid structural corner shear wall width
      plinthH = 0,
      galleryRailH = 0,   // > 0 emits continuous recessed balcony/corridor parapet railing!
      minEdgeL = 3.2,
      holes = null,
    } = opts;

    const validHoles = (holes && holes.length) ? holes.filter(h => h && h.length >= 3) : null;
    const withHoles = (outer) => (validHoles ? [outer, ...validHoles] : [outer]);

    const yBody0 = y0 + plinthH;
    if (plinthH > 0.1 && matPlinth) {
      LMK.put(matPlinth, ext(withHoles(offsetRing(ring, 0.18)), y0, yBody0), fid);
      // Ground water-table drip bevel transition between plinth & upper facade
      LMK.put(matFrame, ext(withHoles(offsetRing(ring, 0.24)), yBody0 - 0.18, yBody0 + 0.08), fid);
    }

    // 1) Physically recessed glazed core (creates genuine shadow pockets under every spandrel & pier!)
    const coreRing = offsetRing(ring, -recess);
    const coreHoles = validHoles ? validHoles.map(h => offsetRing(h, recess * 0.65)) : null;
    LMK.put(matGlass, ext(coreHoles ? [coreRing, ...coreHoles] : [coreRing], yBody0, y1), fid);

    // 2) Continuous floor slab spandrel beams spanning outer structural plane & sealing into core
    const outerRing = offsetRing(ring, 0.04);
    const browRing = browD > 0.05 ? offsetRing(ring, 0.04 + browD) : null;
    for (let y = yBody0; y < y1 - 0.6; y += floorH) {
      const sh = Math.min(spandrelH, y1 - y);
      LMK.put(matFrame, ext(withHoles(outerRing), y, y + sh), fid);
      if (browRing && y > yBody0 + 0.5) {
        LMK.put(matAccent || matFrame, ext(withHoles(browRing), y + sh - 0.18, y + sh + 0.06), fid);
      }
      // Window sill drip-lip slightly above spandrel top
      if (matAccent && y + sh + 0.12 < y1) {
        LMK.put(matAccent, ext(withHoles(offsetRing(ring, 0.12)), y + sh, y + sh + 0.10), fid);
      }
    }

    // 3) Structural vertical piers, corner shear cores, mullions & optional gallery railings per outer edge
    const eList = polyEdges(ring, minEdgeL);
    const bodyH = Math.max(0.5, y1 - yBody0);
    const pierD = recess + 0.28;
    for (const e of eList) {
      const nOff = e.outS * (0.04 - pierD * 0.5 + 0.16);
      // Solid tectonic corner shear piers anchoring both ends of each facade elevation
      if (cornerPierW > 0.2 && e.l >= cornerPierW * 3.0) {
        LMK.put(matFrame, box(e.fr, cornerPierW * 0.5, nOff, yBody0, cornerPierW, bodyH, pierD), fid);
        LMK.put(matFrame, box(e.fr, e.l - cornerPierW * 0.5, nOff, yBody0, cornerPierW, bodyH, pierD), fid);
      }
      const usableL = Math.max(0, e.l - cornerPierW * 2.0);
      const nBays = Math.max(1, Math.round(usableL / bayW));
      const actualBay = usableL / nBays;
      for (let k = 1; k < nBays; k++) {
        const u = cornerPierW + k * actualBay;
        LMK.put(matFrame, box(e.fr, u, nOff, yBody0, pierW, bodyH, pierD), fid);
      }
      // Recessed gallery railing / balustrade sitting cleanly atop slab edge between piers
      if (galleryRailH > 0.2 && matRail) {
        const railOff = e.outS * (0.02);
        for (let y = yBody0 + spandrelH; y < y1 - floorH * 0.5; y += floorH) {
          LMK.put(matRail, box(e.fr, e.l * 0.5, railOff, y, e.l - cornerPierW * 1.6, galleryRailH, 0.12), fid);
        }
      }
    }
  };

  /**
   * Compute the dominant orthogonal structural wall orientation of `ring` (in radians, mod PI/2),
   * delegated to shared `tectonic-kernel.js`.
   */
  const dominantWallAngle = (ring) => kernelDominantWallAngle(ring);

  /**
   * Solve a 100% wall-aligned, strictly-contained rooftop box inside arbitrary L/T/U/courtyard rings,
   * delegated to shared `tectonic-kernel.js` while preserving full `LK.frame` methods on `fr`.
   */
  const safeRoofBox = (ring, opts = {}) => {
    const sb = kernelSafeRoofBox(ring, { minW: 4.6, minD: 3.4, margin: 2.0, ...opts });
    if (!sb) return null;
    const [cx, cz] = centroid(ring);
    return { ...sb, fr: frame(cx, cz, sb.ang) };
  };

  /**
   * International-Style / Indonesian Modernist Horizontal Ribbon-Window Facade (`ribbonStripWall`).
   * Matches real 1970s-80s Jakarta civic towers (Kemenlu RI Tower Utama 1975, Kemenag RI 1985):
   * broad bright white precast spandrel bands + deeply recessed continuous dark strip glazing +
   * fine dark vertical mullions + solid blank shear end-walls on narrow wing tips.
   */
  const ribbonStripWall = (ring, y0, y1, fid, opts = {}) => {
    const {
      matSpandrel,
      matGlass,
      matMullion = null,
      matPlinth = null,
      matReveal = null,
      floorH = 3.35,
      spandrelH = 1.62,
      recess = 0.72,
      mullionBay = 2.6,
      plinthH = 3.2,
      endWallMaxL = 14.5, // narrow wing end-walls become solid structural shear cores!
      cornerShearW = 1.85,
      minEdgeL = 3.0,
    } = opts;

    const yBody0 = y0 + plinthH;
    if (plinthH > 0.1 && matPlinth) {
      LMK.put(matPlinth, ext([offsetRing(ring, 0.12)], y0 - 0.25, yBody0), fid);
      // Recessed ground-floor shadow reveal + drip ledge
      LMK.put(matSpandrel, ext([offsetRing(ring, 0.20)], yBody0 - 0.24, yBody0 + 0.08), fid);
    }

    // 1) Deeply recessed continuous dark strip-glazing core
    const coreRing = offsetRing(ring, -recess);
    LMK.put(matGlass, ext([coreRing], yBody0, y1), fid);

    // 2) Crisp broad horizontal white precast concrete spandrel bands with subtle shadow reveals
    const outerRing = offsetRing(ring, 0.04);
    const sillRing = offsetRing(ring, 0.14);
    for (let y = yBody0; y < y1 - 0.4; y += floorH) {
      const sh = Math.min(spandrelH, y1 - y);
      LMK.put(matSpandrel, ext([outerRing], y, y + sh), fid);
      if (matReveal && y + sh + 0.10 < y1) {
        LMK.put(matReveal, ext([sillRing], y + sh - 0.08, y + sh + 0.06), fid);
      }
    }
    // Top continuous header frieze connecting cleanly into roof parapet
    LMK.put(matSpandrel, ext([outerRing], Math.max(yBody0, y1 - 0.85), y1), fid);

    // 3) Solid structural shear end-walls on narrow gable tips + fine dark recessed mullions on ribbon faces
    const eList = polyEdges(ring, minEdgeL);
    const bodyH = Math.max(0.5, y1 - yBody0);
    const shearD = recess + 0.26;
    for (const e of eList) {
      const nOff = e.outS * (0.04 - shearD * 0.5 + 0.12);
      if (e.l <= endWallMaxL) {
        // Blank crisp white concrete shear end-wall (exact Perentjana Djaja / Kemenlu & Kemenag look!)
        LMK.put(matSpandrel, box(e.fr, e.l * 0.5, nOff, yBody0, e.l + 0.12, bodyH, shearD), fid);
        continue;
      }
      // Corner solid shear framing cheeks flanking each ribbon elevation
      if (cornerShearW > 0.2 && e.l > cornerShearW * 3.2) {
        LMK.put(matSpandrel, box(e.fr, cornerShearW * 0.5, nOff, yBody0, cornerShearW, bodyH, shearD), fid);
        LMK.put(matSpandrel, box(e.fr, e.l - cornerShearW * 0.5, nOff, yBody0, cornerShearW, bodyH, shearD), fid);
      }
      // Fine dark recessed vertical mullions sitting INSIDE the glass recess (never breaking the white ribbon!)
      if (matMullion) {
        const usableL = Math.max(0, e.l - cornerShearW * 2.0);
        const nBays = Math.max(2, Math.round(usableL / mullionBay));
        const step = usableL / nBays;
        const mOff = -e.outS * (recess * 0.72);
        for (let k = 1; k < nBays; k++) {
          const u = cornerShearW + k * step;
          LMK.put(matMullion, box(e.fr, u, mOff, yBody0, 0.11, bodyH, 0.16), fid);
        }
      }
    }
  };

  /**
   * Sculptural Stepped Tropical Resort Balcony Facade (`steppedBalconyWall`).
   * Models Hotel Borobudur Garden Wing Apartments (Jasa Ferrie Partners):
   * crisp white tiled walls, projecting chamfered/beveled cantilevered white planter balconies,
   * deep recessed bronze glazing, lush tropical balcony planter foliage, and top-floor terracotta canopies!
   */
  const steppedBalconyWall = (ring, y0, y1, fid, opts = {}) => {
    const {
      matWall,
      matGlass,
      matAccent = null,
      matPlinth = null,
      matFoliage = null,
      matCanopyTile = null,
      matWood = null,
      floorH = 3.25,
      recess = 0.78,
      balcProj = 0.92,
      plinthH = 0.65,
      minBalcEdgeL = 4.2,
    } = opts;

    const yBody0 = y0 + plinthH;
    if (plinthH > 0.08 && matPlinth) {
      LMK.put(matPlinth, ext([offsetRing(ring, 0.14)], y0 - 0.25, yBody0), fid);
    }

    // 1) Deeply recessed bronze sliding-door glazing core
    const coreRing = offsetRing(ring, -recess);
    LMK.put(matGlass, ext([coreRing], yBody0, y1), fid);

    // 2) Continuous floor slab dividers + solid corner wall returns
    const outerRing = offsetRing(ring, 0.04);
    for (let y = yBody0; y < y1 - 0.5; y += floorH) {
      LMK.put(matWall, ext([outerRing], y, Math.min(y + 0.58, y1)), fid);
    }
    LMK.put(matWall, ext([outerRing], Math.max(yBody0, y1 - 0.72), y1), fid);

    // 3) Per-edge stepped cantilevered chamfered white balconies + solid side privacy wings + top terracotta eaves
    const eList = polyEdges(ring, 2.0);
    const bodyH = Math.max(0.5, y1 - yBody0);
    const sideD = recess + 0.24;
    for (const e of eList) {
      const nWall = e.outS * (0.04 - sideD * 0.5 + 0.12);
      if (e.l < minBalcEdgeL) {
        // Solid crisp white tiled side/step wall between sawtooth balcony bays
        LMK.put(matWall, box(e.fr, e.l * 0.5, nWall, yBody0, e.l + 0.12, bodyH, sideD), fid);
        continue;
      }
      // Flanking solid white party-wall cheeks on each wide balcony elevation
      const cheekW = Math.min(1.05, e.l * 0.14);
      LMK.put(matWall, box(e.fr, cheekW * 0.5, nWall, yBody0, cheekW, bodyH, sideD), fid);
      LMK.put(matWall, box(e.fr, e.l - cheekW * 0.5, nWall, yBody0, cheekW, bodyH, sideD), fid);

      const balcW = Math.max(2.4, e.l - cheekW * 1.9);
      const midU = e.l * 0.5;
      const sn = e.outS;

      for (let y = yBody0 + floorH; y < y1 - 0.4; y += floorH) {
        // Horizontal floor slab extending outward to balcony edge
        LMK.put(matWall, box(e.fr, midU, sn * (balcProj * 0.5), y, balcW, 0.26, balcProj + 0.16), fid);
        // Sculptural chamfered/beveled cantilevered white parapet apron (lower recessed bevel + bold protruding upper lip!)
        LMK.put(matWall, box(e.fr, midU, sn * (balcProj * 0.82), y + 0.24, balcW, 0.34, 0.34), fid);
        LMK.put(matWall, box(e.fr, midU, sn * (balcProj + 0.06), y + 0.52, balcW + 0.14, 0.58, 0.24), fid);
        // Side return walls anchoring cantilevered balcony cleanly back into host cheeks
        LMK.put(matWall, box(e.fr, midU - balcW * 0.5 + 0.10, sn * (balcProj * 0.52), y + 0.24, 0.22, 0.86, balcProj + 0.10), fid);
        LMK.put(matWall, box(e.fr, midU + balcW * 0.5 - 0.10, sn * (balcProj * 0.52), y + 0.24, 0.22, 0.86, balcProj + 0.10), fid);
        // Lush tropical planter greenery tucked neatly behind balcony parapet lip!
        if (matFoliage) {
          LMK.put(matFoliage, box(e.fr, midU, sn * (balcProj - 0.12), y + 0.96, balcW * 0.86, 0.34, 0.30), fid);
        }
      }

      // Top-floor pitched terracotta eave canopy sheltering upper penthouse balconies (verbatim from garden_wing.jpg!)
      if (matCanopyTile) {
        const yCan = y1 - 0.18;
        const ovD = balcProj + 0.36;
        const pA = e.fr.P3(midU - balcW * 0.52, 0.0, yCan + 0.72);
        const pB = e.fr.P3(midU + balcW * 0.52, 0.0, yCan + 0.72);
        const pC = e.fr.P3(midU + balcW * 0.52, sn * ovD, yCan);
        const pD = e.fr.P3(midU - balcW * 0.52, sn * ovD, yCan);
        LMK.put(matCanopyTile, tris(sn > 0 ? [pA, pB, pC, pA, pC, pD] : [pA, pC, pB, pA, pD, pC]), fid);
        if (matWood || matAccent) {
          LMK.put(matWood || matAccent, box(e.fr, midU, sn * (ovD * 0.5), yCan - 0.06, balcW * 1.02, 0.12, ovD), fid);
        }
      }
    }
  };

  /**
   * True Roof-Wall-Parapet-Coping-Drainage Assembly (`roofAssembly`).
   * Uses dominant-wall-aligned `safeRoofBox` so penthouses & helipads are 100% parallel to actual
   * facade walls and NEVER overhang concave L/T/U/courtyard edges!
   */
  const roofAssembly = (ring, yRoof, fid, opts = {}) => {
    const {
      kind = 'flat_parapet', // 'flat_parapet' | 'hip_eaves'
      matParapet,
      matCoping = null,
      matDeck,
      matMech = null,
      matLouver = null,
      matRoofTile = null,
      matWood = null,
      matAccent = null,
      parapetH = 1.25,
      parapetT = 0.52,
      eaveOverhang = 1.15,
      ridgeRise = 4.6,
      withPenthouse = true,
      penthouseH = 2.35,
      withHelipad = false,
      matHeli = null,
      withAntennas = false,
      holes = null,
    } = opts;

    const eList = polyEdges(ring, 1.2);
    if (kind === 'hip_eaves' && matRoofTile) {
      // True overhanging colonial / tropical institutional hipped roof aligned to `dominantWallAngle` (never PCA `obbOf`!)
      const [rcx, rcz] = centroid(ring);
      const wAng = dominantWallAngle(ring);
      let o = frame(rcx, rcz, wAng);
      let uv = ring.map(([x, z]) => [(x - o.cx) * o.u[0] + (z - o.cz) * o.u[1], (x - o.cx) * o.v[0] + (z - o.cz) * o.v[1]]);
      let u0 = Math.min(...uv.map(p => p[0])), u1 = Math.max(...uv.map(p => p[0]));
      let v0 = Math.min(...uv.map(p => p[1])), v1 = Math.max(...uv.map(p => p[1]));
      if ((v1 - v0) > (u1 - u0)) {
        o = frame(rcx, rcz, wAng + Math.PI * 0.5);
        uv = ring.map(([x, z]) => [(x - o.cx) * o.u[0] + (z - o.cz) * o.u[1], (x - o.cx) * o.v[0] + (z - o.cz) * o.v[1]]);
        u0 = Math.min(...uv.map(p => p[0])); u1 = Math.max(...uv.map(p => p[0]));
        v0 = Math.min(...uv.map(p => p[1])); v1 = Math.max(...uv.map(p => p[1]));
      }
      const uA = u0 - eaveOverhang, uB = u1 + eaveOverhang, vA = v0 - eaveOverhang, vB = v1 + eaveOverhang;
      const L = uB - uA, W = vB - vA, vc = (vA + vB) * 0.5;
      const rise = Math.min(ridgeRise, W * 0.36);
      const inset = Math.min(W * 0.48, L * 0.44);
      const yt = yRoof + rise;
      // Continuous ceiling fascia + closed overhanging underside soffit sealing wall top to roof skirt (zero floating roof gap!)
      LMK.put(matParapet, ext([offsetRing(ring, 0.25)], yRoof - 0.45, yRoof + 0.08), fid);
      LMK.put(matCoping || matParapet, box(o, (uA + uB) * 0.5, vc, yRoof - 0.36, L, 0.14, W), fid);
      const a = o.P3(uA, vA, yRoof), b = o.P3(uB, vA, yRoof), c = o.P3(uB, vB, yRoof), d = o.P3(uA, vB, yRoof);
      const e = o.P3(uA + inset, vc, yt), f = o.P3(uB - inset, vc, yt);
      LMK.put(matRoofTile, tris([a, b, f, a, f, e, c, d, e, c, e, f, b, c, f, d, a, e]), fid);
      // Continuous overhanging fascia drip board around all 4 eaves
      for (const [p1, p2] of [[a, b], [b, c], [c, d], [d, a]]) {
        LMK.put(matCoping || matParapet, tris([
          p1, p2, [p2[0], yRoof - 0.36, p2[2]],
          p1, [p2[0], yRoof - 0.36, p2[2]], [p1[0], yRoof - 0.36, p1[2]],
        ]), fid);
      }
      // Terracotta ridge cap & hip rafter ribs via exact point-to-point `tubeBetween`
      const putRidge = (p1, p2, r0) => LMK.put(matCoping || matParapet, tubeBetween(p1, p2, r0, 6), fid);
      putRidge(e, f, 0.22);
      putRidge(a, e, 0.14); putRidge(d, e, 0.14); putRidge(b, f, 0.14); putRidge(c, f, 0.14);
      // Eave corbel brackets supporting the overhang along long faces
      if (matWood) {
        const nCor = Math.max(4, Math.min(18, Math.floor(L / 3.4)));
        for (let k = 1; k < nCor; k++) {
          const du = uA + L * (k / nCor);
          for (const dv of [vA + eaveOverhang * 0.55, vB - eaveOverhang * 0.55]) {
            LMK.put(matWood, box(o, du, dv, yRoof - 0.65, 0.22, 0.42, 0.65), fid);
          }
        }
      }
      return;
    }

    // Standard flat tectonic roof: recessed waterproof deck + hollow continuous parapet + overhanging coping!
    const validHoles = (holes && holes.length) ? holes.filter(h => h && h.length >= 3) : null;
    const deckRing = offsetRing(ring, -parapetT * 0.72);
    const deckRings = validHoles ? [deckRing, ...validHoles] : [deckRing];
    LMK.put(matDeck, ext(deckRings, yRoof - 0.55, yRoof - 0.08), fid);
    for (const e of eList) {
      const pOff = -e.outS * (parapetT * 0.35);
      // Solid parapet wall integrated seamlessly with wall top
      LMK.put(matParapet, box(e.fr, e.l * 0.5, pOff, yRoof - 0.55, e.l + parapetT, parapetH + 0.55, parapetT), fid);
      // Overhanging beveled coping cap casting crisp horizontal shadow reveal
      LMK.put(matCoping || matParapet, box(e.fr, e.l * 0.5, pOff, yRoof + parapetH, e.l + parapetT + 0.24, 0.24, parapetT + 0.26), fid);
      if (matAccent) {
        LMK.put(matAccent, box(e.fr, e.l * 0.5, e.outS * 0.18, yRoof + parapetH - 0.24, e.l + 0.12, 0.16, 0.18), fid);
      }
    }
    // Inner courtyard parapet walls & coping sealing every courtyard hole cleanly!
    if (validHoles) {
      for (const h of validHoles) {
        for (const he of polyEdges(h, 1.2)) {
          const hpOff = he.outS * (parapetT * 0.35);
          LMK.put(matParapet, box(he.fr, he.l * 0.5, hpOff, yRoof - 0.55, he.l + parapetT, parapetH + 0.45, parapetT), fid);
          LMK.put(matCoping || matParapet, box(he.fr, he.l * 0.5, hpOff, yRoof + parapetH - 0.08, he.l + parapetT + 0.18, 0.20, parapetT + 0.20), fid);
        }
      }
    }

    if (withPenthouse && matMech) {
      const sb = safeRoofBox(ring, { maxW: 16.5, maxD: 10.5, minW: 4.8, minD: 3.6, margin: 2.1, holes: validHoles });
      if (sb) {
        const { fr: sFr, cu, cv, pw, pd } = sb;
        const ph = penthouseH;
        // Clean architectural flush rooftop mechanical enclosure aligned 100% to building walls (zero overhanging dark mushroom slab!)
        LMK.put(matParapet, box(sFr, cu, cv, yRoof - 0.12, pw, ph, pd), fid);
        LMK.put(matLouver || matMech, box(sFr, cu, cv, yRoof + 0.42, pw + 0.14, Math.max(0.8, ph - 0.85), pd - 0.24), fid);
        LMK.put(matLouver || matMech, box(sFr, cu, cv, yRoof + 0.42, pw - 0.24, Math.max(0.8, ph - 0.85), pd + 0.14), fid);
        LMK.put(matCoping || matParapet, box(sFr, cu, cv, yRoof + ph - 0.04, pw + 0.22, 0.20, pd + 0.22), fid);
        LMK.put(matDeck, box(sFr, cu, cv, yRoof + ph + 0.12, pw - 0.36, 0.10, pd - 0.36), fid);
        // Subtle twin rooftop chiller units tucked cleanly inside the screened deck when room permits
        if (!withHelipad && pw >= 7.2 && pd >= 4.4) {
          for (const du of [-pw * 0.22, pw * 0.22]) {
            LMK.put(matLouver || matMech, box(sFr, cu + du, cv, yRoof + ph + 0.18, Math.min(2.6, pw * 0.32), 0.52, Math.min(2.4, pd * 0.52)), fid);
          }
        }

        if (withAntennas) {
          for (const du of [-pw * 0.34, pw * 0.34]) {
            const [ax, az] = sFr.P(cu + du, cv);
            LMK.put(matLouver || matMech, cyl(ax, az, yRoof + ph + 0.15, 6.2, 0.09, 0.04, 6), fid);
            LMK.put(matLouver || matMech, cyl(ax, az, yRoof + ph + 4.4, 0.12, 0.55, 0.55, 8), fid);
          }
        }

        if (withHelipad && matHeli && Math.min(pw, pd) >= 9.2) {
          const [hx, hz] = sFr.P(cu, cv);
          const hr = Math.min(pw, pd) * 0.43;
          LMK.put(matMech, cyl(hx, hz, yRoof + ph + 0.22, 0.42, hr + 0.55, hr + 0.72, 20), fid);
          LMK.put(matHeli, new THREE.TorusGeometry(hr * 0.78, 0.24, 6, 20).rotateX(Math.PI * 0.5).translate(hx, yRoof + ph + 0.68, hz), fid);
          LMK.put(matHeli, box(sFr, cu - 1.5, cv, yRoof + ph + 0.66, 0.68, 0.14, hr * 0.74), fid);
          LMK.put(matHeli, box(sFr, cu + 1.5, cv, yRoof + ph + 0.66, 0.68, 0.14, hr * 0.74), fid);
          LMK.put(matHeli, box(sFr, cu, cv, yRoof + ph + 0.66, 3.4, 0.14, 0.68), fid);
        }
      }
    }
  };

  /**
   * True Tectonic Grounded Porte-Cochère (`groundedPorteCochere`).
   * Every element has clear load-path continuity:
   *   Granite Arrival Deck (0..0.28m) -> Column Plinths -> Structural Columns -> Capitals ->
   *   Primary Cross-Beams anchored into host wall -> Cantilevered Fascia Frame -> Recessed Warm Soffit ->
   *   Optional Steel Tension Tie-Rods anchored back into upper host facade.
   */
  const groundedPorteCochere = (edge, fid, opts = {}) => {
    if (!edge) return null;
    const {
      matDeck,
      matColumn,
      matFascia,
      matSoffit = null,
      matGlow = null,
      matGlass = null,
      width = Math.min(20, edge.l * 0.55),
      depth = 5.4,
      clearH = 5.6,
      uCenter = edge.l * 0.5,
      nCols = 4,
      withTieRods = false,
      matSteel = null,
    } = opts;
    const w = Math.min(width, edge.l - 1.2);
    if (w < 4.5) return null;
    const sn = edge.outS;
    const yDeck = 0.24, beamH = 0.42, fasciaH = 0.74;
    // 1) Grounded granite arrival plinth deck + curb apron extending cleanly from wall (0 .. depth + 1.2)
    LMK.put(matDeck, box(edge.fr, uCenter, sn * ((depth + 1.2) * 0.5), 0.0, w + 3.6, yDeck, depth + 1.2), fid);
    // 2) Structural columns with base plinths & capitals at outer bay line (depth - 0.85)
    const colV = sn * (depth - 0.85);
    const colN = Math.max(2, nCols);
    for (let i = 0; i < colN; i++) {
      const f = colN === 1 ? 0 : (i / (colN - 1)) - 0.5;
      const u = uCenter + f * (w - 1.8);
      const [px, pz] = edge.fr.P(u, colV);
      // Base stone plinth
      LMK.put(matDeck, box(edge.fr, u, colV, yDeck, 0.92, 0.58, 0.92), fid);
      // Column shaft
      LMK.put(matColumn, cyl(px, pz, yDeck + 0.58, clearH - yDeck - 0.92, 0.30, 0.34, 10), fid);
      // Column capital transfer plate
      LMK.put(matFascia, box(edge.fr, u, colV, clearH - 0.34, 0.86, 0.34, 0.86), fid);
      // Primary structural beam tying each column straight back into the host building wall!
      LMK.put(matFascia, box(edge.fr, u, sn * (depth * 0.5 - 0.2), clearH, 0.44, beamH, depth + 0.2), fid);
      // Optional architectural diagonal steel tension tie-rods anchoring outer fascia back to upper wall
      if (withTieRods && matSteel && (i === 0 || i === colN - 1)) {
        const [wx, wz] = edge.fr.P(u, 0);
        const [ox, oz] = edge.fr.P(u, sn * (depth - 0.35));
        LMK.put(matSteel, tubeBetween([wx, clearH + fasciaH + 3.2, wz], [ox, clearH + fasciaH - 0.1, oz], 0.065, 6), fid);
      }
    }
    // 3) Outer primary lintel beam + stepped fascia cornice + recessed soffit + glass skylight deck
    LMK.put(matFascia, box(edge.fr, uCenter, sn * (depth * 0.5), clearH + beamH * 0.35, w + 0.5, fasciaH, depth + 0.4), fid);
    if (matSoffit) {
      LMK.put(matSoffit, box(edge.fr, uCenter, sn * (depth * 0.5), clearH + 0.04, w - 0.8, 0.14, depth - 0.8), fid);
    }
    if (matGlow) {
      LMK.put(matGlow, box(edge.fr, uCenter, sn * (depth * 0.5), clearH - 0.02, w - 1.6, 0.10, depth - 1.6), fid);
    }
    if (matGlass) {
      LMK.put(matGlass, box(edge.fr, uCenter, sn * (depth * 0.5), clearH + beamH * 0.35 + fasciaH, w - 1.0, 0.14, depth - 1.0), fid);
    }
    // Return exact front-top fascia anchor point so signage/canopy lettering integrates with ZERO floating!
    const [fx, fz] = edge.fr.P(uCenter, sn * (depth + 0.20));
    return {
      frontX: fx, frontZ: fz,
      topY: clearH + beamH * 0.35 + fasciaH,
      midY: clearH + beamH * 0.35 + fasciaH * 0.5,
      nx: edge.nx, nz: edge.nz, width: w,
    };
  };

  /**
   * Grounded Architectural Entrance Monument Pylon (`monumentPylon`) — zero floating sign boxes!
   * Stepped stone base plinth -> dark architectural monolith -> beveled crown cap -> recessed nameplate reveal.
   */
  const monumentPylon = (x, z, nx, nz, fid, opts = {}) => {
    const {
      matBase, matBody, matTrim, matAccent = null,
      w = 3.8, h = 2.6, d = 0.65,
    } = opts;
    const ang = Math.atan2(-nx, nz);
    const fr = frame(x, z, ang);
    LMK.put(matBase, box(fr, 0, 0, 0.0, w + 0.65, 0.36, d + 0.45), fid);
    LMK.put(matBody, box(fr, 0, 0, 0.36, w, h - 0.54, d), fid);
    LMK.put(matTrim, box(fr, 0, 0, h - 0.18, w + 0.24, 0.20, d + 0.18), fid);
    for (const su of [-w * 0.5 - 0.08, w * 0.5 + 0.08]) {
      LMK.put(matTrim, box(fr, su, 0, 0.36, 0.16, h - 0.42, d + 0.12), fid);
    }
    if (matAccent) {
      LMK.put(matAccent, box(fr, 0, d * 0.5 + 0.03, h - 0.52, w - 0.28, 0.18, 0.08), fid);
    }
    const [fx, fz] = fr.P(0, d * 0.5 + 0.02);
    return { faceX: fx, faceZ: fz, midY: 0.36 + (h - 0.54) * 0.5, nx, nz, fr };
  };

  /**
   * Courtyard-Safe Perimeter Pitched Roof (`perimeterHipRoof`, atap limasan keliling).
   * Respects L-, U-, H-, and courtyard footprints without bridging over empty inner courts!
   */
  const perimeterHipRoof = (ring, yRoof, fid, opts = {}) => {
    const {
      matRoofTile,
      matFascia,
      matDeck = null,
      matRidge = null,
      eaveOut = 0.85,
      ridgeInset = 3.2,
      rise = 3.0,
    } = opts;
    if (!matRoofTile || ring.length < 3) return;
    const baseArea = Math.abs(areaR(ring));
    const eaveR = offsetRing(ring, eaveOut);
    // Clamp ridgeInset safely via `safeInset` so thin wings never invert or self-intersect
    let ins = ridgeInset;
    let ridgeR = safeInset(ring, ins);
    while (ins > 0.7 && (!ridgeR || Math.abs(areaR(ridgeR)) < baseArea * 0.14)) {
      ins *= 0.65;
      ridgeR = safeInset(ring, ins);
    }
    if (!ridgeR) ridgeR = offsetRing(ring, -ins);
    // 1) Overhanging eave fascia & closed soffit collar sealing wall top cleanly (zero floating gap!)
    if (matFascia) {
      LMK.put(matFascia, ext([eaveR], yRoof - 0.34, yRoof + 0.04), fid);
    }
    // 2) Sloped terracotta roof planes following every perimeter edge
    const slopePts = [];
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a0 = [eaveR[i][0], yRoof, eaveR[i][1]];
      const b0 = [eaveR[j][0], yRoof, eaveR[j][1]];
      const b1 = [ridgeR[j][0], yRoof + rise, ridgeR[j][1]];
      const a1 = [ridgeR[i][0], yRoof + rise, ridgeR[i][1]];
      // Ensure upward-outward normal via 2D cross of (b0-a0) x (a1-a0)
      const ux = b0[0] - a0[0], uz = b0[2] - a0[2];
      const vx = a1[0] - a0[0], vz = a1[2] - a0[2];
      // Three.js cross (u x v).y = uz*vx - ux*vz; we want Y > 0
      if (uz * vx - ux * vz >= 0) {
        slopePts.push(a0, b0, b1, a0, b1, a1);
      } else {
        slopePts.push(a0, b1, b0, a0, a1, b1);
      }
    }
    LMK.put(matRoofTile, tris(slopePts), fid);
    // 3) Top trough cap & continuous ridge coping beam along ridgeR — OR stepped 2nd-tier tropical clerestory monitor on wide roofs!
    const ridgeArea = Math.abs(areaR(ridgeR));
    if (ridgeArea > 260 && opts.tiered !== false) {
      // Wide institutional/hospital roof: raise a recessed louvered clerestory lantern + 2nd-tier terracotta pitched roof!
      const monBase = offsetRing(ridgeR, -0.55);
      const monEave = offsetRing(ridgeR, 0.35);
      let monIns = Math.min(ins * 0.9, 5.2);
      let monTop = offsetRing(monBase, -monIns);
      while (monIns > 0.7 && Math.abs(areaR(monTop)) < ridgeArea * 0.12) {
        monIns *= 0.65;
        monTop = offsetRing(monBase, -monIns);
      }
      const yMon0 = yRoof + rise - 0.15;
      const yMon1 = yMon0 + 1.35;
      const yMonPeak = yMon1 + Math.max(1.8, rise * 0.58);
      // Recessed shaded clerestory louver wall between lower & upper terracotta roofs
      if (matDeck) LMK.put(matDeck, ext([monBase], yMon0, yMon1), fid);
      if (matFascia) LMK.put(matFascia, ext([monEave], yMon1 - 0.18, yMon1 + 0.06), fid);
      const monSlopes = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a0 = [monEave[i][0], yMon1, monEave[i][1]];
        const b0 = [monEave[j][0], yMon1, monEave[j][1]];
        const b1 = [monTop[j][0], yMonPeak, monTop[j][1]];
        const a1 = [monTop[i][0], yMonPeak, monTop[i][1]];
        const ux = b0[0] - a0[0], uz = b0[2] - a0[2];
        const vx = a1[0] - a0[0], vz = a1[2] - a0[2];
        if (uz * vx - ux * vz >= 0) monSlopes.push(a0, b0, b1, a0, b1, a1);
        else                        monSlopes.push(a0, b1, b0, a0, a1, b1);
      }
      LMK.put(matRoofTile, tris(monSlopes), fid);
      LMK.put(matRoofTile, ext([monTop], yMonPeak - 0.22, yMonPeak - 0.02), fid);
      if (matRidge) {
        for (const e of polyEdges(monTop, 0.8)) {
          LMK.put(matRidge, box(e.fr, e.l * 0.5, 0, yMonPeak - 0.04, e.l + 0.24, 0.24, 0.30), fid);
        }
      }
    } else {
      if (matDeck) {
        LMK.put(matDeck, ext([ridgeR], yRoof + rise - 0.24, yRoof + rise - 0.02), fid);
      }
      if (matRidge) {
        for (const e of polyEdges(ridgeR, 0.8)) {
          LMK.put(matRidge, box(e.fr, e.l * 0.5, 0, yRoof + rise - 0.04, e.l + 0.26, 0.24, 0.32), fid);
        }
      }
    }
  };

  /** Pick the best polygon edge facing direction (dx, dz) with minimum length `minL`. */
  const pickEdge = (ring, dx, dz, minL = 6.0) => {
    const dl = Math.hypot(dx, dz) || 1;
    const ux = dx / dl, uz = dz / dl;
    let best = null, bs = -1e9;
    for (const e of polyEdges(ring, minL)) {
      const sc = (e.nx * ux + e.nz * uz) + Math.min(0.28, e.l / 120);
      if (sc > bs) { bs = sc; best = e; }
    }
    return best;
  };

  return {
    polyEdges,
    offsetRing,
    offR: offsetRing,
    safeInset,
    chamferRing,
    dominantWallAngle,
    safeRoofBox,
    extrudeLoftedShell,
    recessedBayWall,
    ribbonStripWall,
    steppedBalconyWall,
    roofAssembly,
    perimeterHipRoof,
    groundedPorteCochere,
    monumentPylon,
    pickEdge,
  };
}

/* ============================================================================
   UNIFIED STANDALONE TECTONIC ARCHITECTURAL SHAPE GRAMMAR EXPORTS
   Preserves Menara BCA 4-volume builders AND adds Thamrin City / Cosmo Park /
   Ascott / Thamrin Residences / Thamrin Executive tectonic assembly builders.
   ============================================================================ */

function _pushQuad(pos, a, b, c, d) {
  pos.push(
    a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
    a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
  );
}

function _makeGeoFromPos(pos) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function buildSlopedCurvedDrum(LMK, fr, spec, mats, fid = -1) {
  const {
    rx = 15.0, rz = 11.5, y0 = 216.0, segs = 28,
    yTopFn = (th) => y0 + 14.0 + 4.5 * Math.cos(th),
    mullStepY = 3.4, copingH = 0.92, copingOut = 0.28, roofInset = 0.35,
    arcStart = 0, arcSpan = Math.PI * 2, uOff = 0, vOff = 0, includeInteriorDeck = true,
  } = spec;

  const isClosed = Math.abs(arcSpan - Math.PI * 2) < 1e-3;
  const ringPts = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const th = arcStart + t * arcSpan;
    const lu = uOff + Math.cos(th) * rx;
    const lv = vOff + Math.sin(th) * rz;
    const [wx, wz] = fr.P(lu, lv);
    const nlu = Math.cos(th) / rx, nlv = Math.sin(th) / rz;
    const nl = Math.hypot(nlu, nlv) || 1;
    const ox = (fr.u[0] * nlu + fr.v[0] * nlv) / nl;
    const oz = (fr.u[1] * nlu + fr.v[1] * nlv) / nl;
    const yt = Math.max(y0 + 1.5, yTopFn(th, lu, lv));
    ringPts.push({ th, lu, lv, wx, wz, ox, oz, yt });
  }

  const glassPos = [], roofPos = [], copPos = [];
  const cMid = fr.P(uOff, vOff);
  let yCenterAvg = 0;
  for (let i = 0; i < segs; i++) yCenterAvg += ringPts[i].yt;
  yCenterAvg /= segs;
  const cRoofY = yCenterAvg + (spec.domeLift ?? 0.85);

  for (let i = 0; i < segs; i++) {
    const p0 = ringPts[i], p1 = ringPts[i + 1];
    const A = [p0.wx, y0, p0.wz], B = [p1.wx, y0, p1.wz], C = [p1.wx, p1.yt, p1.wz], D = [p0.wx, p0.yt, p0.wz];
    const abx = B[0] - A[0], abz = B[2] - A[2];
    const flip = (-abz * p0.ox + abx * p0.oz) < 0;
    if (!flip) _pushQuad(glassPos, A, B, C, D);
    else       _pushQuad(glassPos, B, A, D, C);

    const r0x = p0.wx - p0.ox * roofInset, r0z = p0.wz - p0.oz * roofInset;
    const r1x = p1.wx - p1.ox * roofInset, r1z = p1.wz - p1.oz * roofInset;
    const R0 = [r0x, p0.yt - 0.16, r0z], R1 = [r1x, p1.yt - 0.16, r1z], RC = [cMid[0], cRoofY - 0.12, cMid[1]];
    const nyUp = (R1[2] - RC[2]) * (R0[0] - RC[0]) - (R1[0] - RC[0]) * (R0[2] - RC[2]);
    if (nyUp >= 0) roofPos.push(...RC, ...R1, ...R0);
    else           roofPos.push(...RC, ...R0, ...R1);

    const o0x = p0.wx + p0.ox * copingOut, o0z = p0.wz + p0.oz * copingOut;
    const o1x = p1.wx + p1.ox * copingOut, o1z = p1.wz + p1.oz * copingOut;
    const i0x = p0.wx - p0.ox * (roofInset + 0.12), i0z = p0.wz - p0.oz * (roofInset + 0.12);
    const i1x = p1.wx - p1.ox * (roofInset + 0.12), i1z = p1.wz - p1.oz * (roofInset + 0.12);
    const yb0 = p0.yt - copingH, yt0 = p0.yt + 0.18;
    const yb1 = p1.yt - copingH, yt1 = p1.yt + 0.18;
    if (!flip) {
      _pushQuad(copPos, [o0x, yb0, o0z], [o1x, yb1, o1z], [o1x, yt1, o1z], [o0x, yt0, o0z]);
      _pushQuad(copPos, [o0x, yt0, o0z], [o1x, yt1, o1z], [i1x, yt1, i1z], [i0x, yt0, i0z]);
      _pushQuad(copPos, [i1x, yb1, i1z], [i0x, yb0, i0z], [i0x, yt0, i0z], [i1x, yt1, i1z]);
    } else {
      _pushQuad(copPos, [o1x, yb1, o1z], [o0x, yb0, o0z], [o0x, yt0, o0z], [o1x, yt1, o1z]);
      _pushQuad(copPos, [o1x, yt1, o1z], [o0x, yt0, o0z], [i0x, yt0, i0z], [i1x, yt1, i1z]);
      _pushQuad(copPos, [i0x, yb0, i0z], [i1x, yb1, i1z], [i1x, yt1, i1z], [i0x, yt0, i0z]);
    }
  }

  LMK.put(mats.glass, _makeGeoFromPos(glassPos), fid);
  LMK.put(mats.roof || mats.metal, _makeGeoFromPos(roofPos), fid);
  LMK.put(mats.metal, _makeGeoFromPos(copPos), fid);

  /* Articulated Structural Skylight Purlins, Glass Oculus & Radial Roof Ribs riding flush on sloped elliptical crown! */
  if (spec.articulateRoof !== false) {
    const ribPos = [];
    const skyGlassPos = [];
    const nRad = Math.min(12, Math.max(6, Math.round(segs / 3)));
    const radStep = Math.max(1, Math.floor(segs / nRad));
    const hubFrac = 0.28, skyFrac = 0.72;
    for (let i = 0; i < segs; i++) {
      const p0 = ringPts[i], p1 = ringPts[i + 1];
      const lerpP = (p, f, yLift = 0) => [
        cMid[0] + (p.wx - p.ox * roofInset - cMid[0]) * f,
        (cRoofY - 0.12) + ((p.yt - 0.16) - (cRoofY - 0.12)) * f + yLift,
        cMid[1] + (p.wz - p.oz * roofInset - cMid[1]) * f,
      ];
      const S0a = lerpP(p0, hubFrac, 0.26), S1a = lerpP(p1, hubFrac, 0.26);
      const S0b = lerpP(p0, skyFrac, 0.22), S1b = lerpP(p1, skyFrac, 0.22);
      const flip = (-(S1b[2] - S0b[2]) * p0.ox + (S1b[0] - S0b[0]) * p0.oz) < 0;
      if (!flip) _pushQuad(skyGlassPos, S0b, S1b, S1a, S0a);
      else       _pushQuad(skyGlassPos, S1b, S0b, S0a, S1a);
      for (const [fA, fB, hL] of [[skyFrac, skyFrac + 0.055, 0.42], [hubFrac - 0.04, hubFrac + 0.03, 0.48]]) {
        const A0 = lerpP(p0, fA, hL), A1 = lerpP(p1, fA, hL);
        const B0 = lerpP(p0, fB, hL), B1 = lerpP(p1, fB, hL);
        if (!flip) _pushQuad(ribPos, B0, B1, A1, A0);
        else       _pushQuad(ribPos, B1, B0, A0, A1);
      }
      if (i % radStep === 0) {
        const tx = -p0.oz, tz = p0.ox, hw = 0.24;
        const RIn = lerpP(p0, hubFrac, 0.44), ROut = lerpP(p0, 0.99, 0.36);
        const q0 = [RIn[0] - tx * hw, RIn[1], RIn[2] - tz * hw];
        const q1 = [RIn[0] + tx * hw, RIn[1], RIn[2] + tz * hw];
        const q2 = [ROut[0] + tx * hw, ROut[1], ROut[2] + tz * hw];
        const q3 = [ROut[0] - tx * hw, ROut[1], ROut[2] - tz * hw];
        _pushQuad(ribPos, q0, q1, q2, q3);
        _pushQuad(ribPos, q3, q2, q1, q0);
      }
    }
    if (skyGlassPos.length) LMK.put(mats.glass, _makeGeoFromPos(skyGlassPos), fid);
    if (ribPos.length)      LMK.put(mats.metal, _makeGeoFromPos(ribPos), fid);
  }

  const mullEvery = Math.max(1, spec.mullStride ?? 1);
  for (let i = 0; i < (isClosed ? segs : segs + 1); i += mullEvery) {
    const p = ringPts[i];
    const mh = p.yt - y0;
    if (mh < 1.2) continue;
    const mG = new THREE.BoxGeometry(0.24, mh, 0.36);
    mG.rotateY(Math.atan2(p.ox, p.oz));
    mG.translate(p.wx + p.ox * 0.08, y0 + mh * 0.5, p.wz + p.oz * 0.08);
    LMK.put(mats.metal, mG, fid);
  }

  let maxTop = y0;
  for (const p of ringPts) if (p.yt > maxTop) maxTop = p.yt;
  const hPos = [];
  for (let y = y0 + mullStepY; y < maxTop - 1.1; y += mullStepY) {
    for (let i = 0; i < segs; i++) {
      const p0 = ringPts[i], p1 = ringPts[i + 1];
      if (y > Math.min(p0.yt, p1.yt) - 0.85) continue;
      const o0x = p0.wx + p0.ox * 0.22, o0z = p0.wz + p0.oz * 0.22;
      const o1x = p1.wx + p1.ox * 0.22, o1z = p1.wz + p1.oz * 0.22;
      const flip = (-(o1z - o0z) * p0.ox + (o1x - o0x) * p0.oz) < 0;
      if (!flip) _pushQuad(hPos, [o0x, y - 0.12, o0z], [o1x, y - 0.12, o1z], [o1x, y + 0.12, o1z], [o0x, y + 0.12, o0z]);
      else       _pushQuad(hPos, [o1x, y - 0.12, o1z], [o0x, y - 0.12, o0z], [o0x, y + 0.12, o0z], [o1x, y + 0.12, o1z]);
    }
  }
  if (hPos.length) LMK.put(mats.metal, _makeGeoFromPos(hPos), fid);

  if (mats.glow) {
    const gPos = [];
    for (let i = 0; i < segs; i++) {
      const p0 = ringPts[i], p1 = ringPts[i + 1];
      const o0x = p0.wx + p0.ox * (copingOut + 0.03), o0z = p0.wz + p0.oz * (copingOut + 0.03);
      const o1x = p1.wx + p1.ox * (copingOut + 0.03), o1z = p1.wz + p1.oz * (copingOut + 0.03);
      const flip = (-(o1z - o0z) * p0.ox + (o1x - o0x) * p0.oz) < 0;
      if (!flip) _pushQuad(gPos, [o0x, p0.yt - copingH - 0.16, o0z], [o1x, p1.yt - copingH - 0.16, o1z], [o1x, p1.yt - copingH + 0.04, o1z], [o0x, p0.yt - copingH + 0.04, o0z]);
      else       _pushQuad(gPos, [o1x, p1.yt - copingH - 0.16, o1z], [o0x, p0.yt - copingH - 0.16, o0z], [o0x, p0.yt - copingH + 0.04, o0z], [o1x, p1.yt - copingH + 0.04, o1z]);
    }
    if (gPos.length) LMK.put(mats.glow, _makeGeoFromPos(gPos), fid);
  }

  if (includeInteriorDeck) {
    const collarPos = [];
    for (let i = 0; i < segs; i++) {
      const p0 = ringPts[i], p1 = ringPts[i + 1];
      const o0x = p0.wx + p0.ox * 0.34, o0z = p0.wz + p0.oz * 0.34;
      const o1x = p1.wx + p1.ox * 0.34, o1z = p1.wz + p1.oz * 0.34;
      const flip = (-(o1z - o0z) * p0.ox + (o1x - o0x) * p0.oz) < 0;
      if (!flip) _pushQuad(collarPos, [o0x, y0 - 0.35, o0z], [o1x, y0 - 0.35, o1z], [o1x, y0 + 0.55, o1z], [o0x, y0 + 0.55, o0z]);
      else       _pushQuad(collarPos, [o1x, y0 - 0.35, o1z], [o0x, y0 - 0.35, o0z], [o0x, y0 + 0.55, o0z], [o1x, y0 + 0.55, o1z]);
    }
    LMK.put(mats.metal, _makeGeoFromPos(collarPos), fid);
  }
  return { ringPts, cRoofY, maxTop };
}

export function buildBowedFinFacade(LMK, fr, spec, mats, fid = -1) {
  const {
    u0 = -20, u1 = 20, vBase = 0, bowAmp = 2.6, outSign = -1,
    y0 = 24, y1 = 217, segs = 14, finPitch = 1.55, finDepth = 0.56, finWidth = 0.19,
    spandrelStep = 3.9, slots = [],
  } = spec;

  const span = u1 - u0;
  const evalCurve = (t) => {
    const lu = u0 + t * span;
    const arch = Math.sin(t * Math.PI);
    const lv = vBase + outSign * bowAmp * arch;
    const dvdt = outSign * bowAmp * Math.PI * Math.cos(t * Math.PI);
    const len = Math.hypot(span, dvdt) || 1;
    let nu = -(dvdt / len), nv = span / len;
    if (nv * outSign < 0) { nu = -nu; nv = -nv; }
    const [wx, wz] = fr.P(lu, lv);
    const ox = fr.u[0] * nu + fr.v[0] * nv;
    const oz = fr.u[1] * nu + fr.v[1] * nv;
    return { t, lu, lv, wx, wz, ox, oz };
  };

  const sortedSlots = [...slots].sort((a, b) => a[0] - b[0]);
  const solidBands = [];
  let curY = y0;
  for (const [sa, sb] of sortedSlots) {
    if (sa > curY + 0.5) solidBands.push([curY, sa]);
    curY = Math.max(curY, sb);
  }
  if (y1 > curY + 0.5) solidBands.push([curY, y1]);

  const samples = [];
  for (let i = 0; i <= segs; i++) samples.push(evalCurve(i / segs));

  const glassPos = [];
  for (const [ba, bb] of solidBands) {
    for (let i = 0; i < segs; i++) {
      const p0 = samples[i], p1 = samples[i + 1];
      const A = [p0.wx, ba, p0.wz], B = [p1.wx, ba, p1.wz], C = [p1.wx, bb, p1.wz], D = [p0.wx, bb, p0.wz];
      const flip = (-(B[2] - A[2]) * p0.ox + (B[0] - A[0]) * p0.oz) < 0;
      if (!flip) _pushQuad(glassPos, A, B, C, D);
      else       _pushQuad(glassPos, B, A, D, C);
    }
  }
  LMK.put(mats.glass, _makeGeoFromPos(glassPos), fid);

  const darkPos = [], trimPos = [], recessD = 2.15;
  for (const [sa, sb, nCols = 5] of sortedSlots) {
    const sh = sb - sa;
    for (let i = 0; i < segs; i++) {
      const p0 = samples[i], p1 = samples[i + 1];
      const b0x = p0.wx - p0.ox * recessD, b0z = p0.wz - p0.oz * recessD;
      const b1x = p1.wx - p1.ox * recessD, b1z = p1.wz - p1.oz * recessD;
      const f0x = p0.wx + p0.ox * 0.14, f0z = p0.wz + p0.oz * 0.14;
      const f1x = p1.wx + p1.ox * 0.14, f1z = p1.wz + p1.oz * 0.14;
      const flip = (-(b1z - b0z) * p0.ox + (b1x - b0x) * p0.oz) < 0;
      if (!flip) _pushQuad(darkPos, [b0x, sa, b0z], [b1x, sa, b1z], [b1x, sb, b1z], [b0x, sb, b0z]);
      else       _pushQuad(darkPos, [b1x, sa, b1z], [b0x, sa, b0z], [b0x, sb, b0z], [b1x, sb, b1z]);
      _pushQuad(trimPos, [b0x, sa + 0.04, b0z], [b1x, sa + 0.04, b1z], [f1x, sa + 0.04, f1z], [f0x, sa + 0.04, f0z]);
      _pushQuad(trimPos, [f0x, sb - 0.04, f0z], [f1x, sb - 0.04, f1z], [b1x, sb - 0.04, b1z], [b0x, sb - 0.04, b0z]);
      if (!flip) {
        _pushQuad(trimPos, [f0x, sa - 0.36, f0z], [f1x, sa - 0.36, f1z], [f1x, sa + 0.14, f1z], [f0x, sa + 0.14, f0z]);
        _pushQuad(trimPos, [f0x, sb - 0.14, f0z], [f1x, sb - 0.14, f1z], [f1x, sb + 0.38, f1z], [f0x, sb + 0.38, f0z]);
      } else {
        _pushQuad(trimPos, [f1x, sa - 0.36, f1z], [f0x, sa - 0.36, f0z], [f0x, sa + 0.14, f0z], [f1x, sa + 0.14, f1z]);
        _pushQuad(trimPos, [f1x, sb - 0.14, f1z], [f0x, sb - 0.14, f0z], [f0x, sb + 0.38, f0z], [f1x, sb + 0.38, f1z]);
      }
    }
    for (let k = 0; k < nCols; k++) {
      const pc = evalCurve(0.10 + (k / Math.max(1, nCols - 1)) * 0.80);
      const colG = new THREE.BoxGeometry(0.95, sh + 0.16, 1.15);
      colG.rotateY(Math.atan2(pc.ox, pc.oz));
      colG.translate(pc.wx - pc.ox * (recessD * 0.42), sa + sh * 0.5, pc.wz - pc.oz * (recessD * 0.42));
      LMK.put(mats.column || mats.metal, colG, fid);
    }
  }
  if (darkPos.length) LMK.put(mats.dark, _makeGeoFromPos(darkPos), fid);
  if (trimPos.length) LMK.put(mats.metal, _makeGeoFromPos(trimPos), fid);

  const nFins = Math.max(8, Math.round(span / finPitch));
  for (let i = 0; i <= nFins; i++) {
    const pf = evalCurve(i / nFins);
    const yaw = Math.atan2(pf.ox, pf.oz);
    const isEndJamb = (i === 0 || i === nFins);
    const fw = isEndJamb ? finWidth * 2.4 : finWidth;
    const fd = isEndJamb ? finDepth * 1.35 : finDepth;
    for (const [ba, bb] of solidBands) {
      const bh = bb - ba;
      const gF = new THREE.BoxGeometry(fw, bh, fd);
      gF.rotateY(yaw);
      gF.translate(pf.wx + pf.ox * (fd * 0.42), ba + bh * 0.5, pf.wz + pf.oz * (fd * 0.42));
      LMK.put(mats.metal, gF, fid);
    }
  }

  const spPos = [];
  for (const [ba, bb] of solidBands) {
    for (let y = Math.ceil(ba / spandrelStep) * spandrelStep; y < bb - 0.8; y += spandrelStep) {
      for (let i = 0; i < segs; i++) {
        const p0 = samples[i], p1 = samples[i + 1];
        const o0x = p0.wx + p0.ox * 0.16, o0z = p0.wz + p0.oz * 0.16;
        const o1x = p1.wx + p1.ox * 0.16, o1z = p1.wz + p1.oz * 0.16;
        const flip = (-(o1z - o0z) * p0.ox + (o1x - o0x) * p0.oz) < 0;
        if (!flip) _pushQuad(spPos, [o0x, y - 0.14, o0z], [o1x, y - 0.14, o1z], [o1x, y + 0.14, o1z], [o0x, y + 0.14, o0z]);
        else       _pushQuad(spPos, [o1x, y - 0.14, o1z], [o0x, y - 0.14, o0z], [o0x, y + 0.14, o0z], [o1x, y + 0.14, o1z]);
      }
    }
  }
  for (let i = 0; i < segs; i++) {
    const p0 = samples[i], p1 = samples[i + 1];
    const o0x = p0.wx + p0.ox * (finDepth + 0.12), o0z = p0.wz + p0.oz * (finDepth + 0.12);
    const o1x = p1.wx + p1.ox * (finDepth + 0.12), o1z = p1.wz + p1.oz * (finDepth + 0.12);
    const i0x = p0.wx - p0.ox * 0.85, i0z = p0.wz - p0.oz * 0.85;
    const i1x = p1.wx - p1.ox * 0.85, i1z = p1.wz - p1.oz * 0.85;
    const flip = (-(o1z - o0z) * p0.ox + (o1x - o0x) * p0.oz) < 0;
    if (!flip) {
      _pushQuad(spPos, [o0x, y1 - 0.45, o0z], [o1x, y1 - 0.45, o1z], [o1x, y1 + 0.65, o1z], [o0x, y1 + 0.65, o0z]);
      _pushQuad(spPos, [o0x, y1 + 0.65, o0z], [o1x, y1 + 0.65, o1z], [i1x, y1 + 0.65, i1z], [i0x, y1 + 0.65, i0z]);
    } else {
      _pushQuad(spPos, [o1x, y1 - 0.45, o1z], [o0x, y1 - 0.45, o0z], [o0x, y1 + 0.65, o0z], [o1x, y1 + 0.65, o1z]);
      _pushQuad(spPos, [o1x, y1 + 0.65, o1z], [o0x, y1 + 0.65, o0z], [i0x, y1 + 0.65, i0z], [i1x, y1 + 0.65, i1z]);
    }
  }
  if (spPos.length) LMK.put(mats.metal, _makeGeoFromPos(spPos), fid);
  return { evalCurve, samples };
}

export function buildAnchoredPorteCochere(LMK, box, cyl, fr, spec, mats, fid = -1) {
  const { u0 = 0, vWall = 0, outSign = 1, spanW = 18.0, projD = 6.2, yBeam = 6.4, yBase = 0.0, nCols = 3, withTieRods = true } = spec;
  const vMid = vWall + outSign * (projD * 0.5);
  const vOuter = vWall + outSign * (projD - 0.55);

  LMK.put(mats.dark,  box(fr, u0, vWall, yBeam - 0.15, spanW + 0.6, 0.92, 0.55), fid);
  LMK.put(mats.metal, box(fr, u0, vMid, yBeam, spanW, 0.62, projD), fid);
  LMK.put(mats.glass, box(fr, u0, vMid, yBeam + 0.48, spanW - 1.4, 0.18, projD - 1.2), fid);
  LMK.put(mats.dark,  box(fr, u0, vMid, yBeam - 0.10, spanW - 0.9, 0.12, projD - 0.8), fid);
  if (mats.glow) LMK.put(mats.glow, box(fr, u0, vMid, yBeam - 0.14, spanW - 1.8, 0.08, projD - 1.8), fid);

  for (let k = 0; k < nCols; k++) {
    const cu = u0 - spanW * 0.42 + (nCols === 1 ? spanW * 0.42 : (k / (nCols - 1)) * spanW * 0.84);
    const [cx, cz] = fr.P(cu, vOuter);
    LMK.put(mats.dark,  cyl(cx, cz, yBase, 0.55, 0.52, 0.46, 10), fid);
    LMK.put(mats.metal, cyl(cx, cz, yBase + 0.52, yBeam - yBase - 0.52, 0.32, 0.28, 12), fid);
    LMK.put(mats.dark,  cyl(cx, cz, yBeam - 0.28, 0.30, 0.44, 0.36, 10), fid);
  }

  if (withTieRods) {
    const tieRise = Math.min(3.4, projD * 0.52);
    const yWallAnchor = yBeam + 0.63 + tieRise;
    const yCanopyAnchor = yBeam + 0.55;
    for (const frac of [-0.38, 0.0, 0.38]) {
      const tu = u0 + spanW * frac;
      const [wx, wz] = fr.P(tu, vWall + outSign * 0.12);
      const [ox, oz] = fr.P(tu, vOuter);
      // Exact point-to-point tension tie-rod from upper wall gusset to outer canopy beam (eliminates inverted rotateX slope!)
      LMK.put(mats.metal, tubeBetween([wx, yWallAnchor, wz], [ox, yCanopyAnchor, oz], 0.055, 6), fid);
      LMK.put(mats.dark, box(fr, tu, vWall + outSign * 0.16, yBeam + 0.40 + tieRise, 0.38, 0.46, 0.36), fid);
      LMK.put(mats.dark, box(fr, tu, vOuter, yBeam + 0.48, 0.28, 0.24, 0.30), fid);
    }
  }
}

export function buildSteppedArchitecturalMast(LMK, box, cyl, fr, spec, mats, fid = -1) {
  const { u = 0, v = 0, yBase = 225.0, mainH = 22.5, railSep = 1.75 } = spec;
  LMK.put(mats.dark,  box(fr, u, v, yBase - 1.4, railSep + 2.6, 3.6, 2.8), fid);
  LMK.put(mats.metal, box(fr, u, v, yBase + 2.1, railSep + 1.8, 0.72, 2.1), fid);
  const [p1x, p1z] = fr.P(u - railSep * 0.5, v);
  const [p2x, p2z] = fr.P(u + railSep * 0.5, v);
  LMK.put(mats.metal, cyl(p1x, p1z, yBase + 2.2, mainH,        0.64, 0.22, 10), fid);
  LMK.put(mats.metal, cyl(p2x, p2z, yBase + 2.2, mainH * 0.74, 0.46, 0.18, 8), fid);
  const rungs = Math.max(5, Math.floor((mainH * 0.70) / 2.2));
  for (let k = 1; k <= rungs; k++) {
    LMK.put(mats.metal, box(fr, u, v, yBase + 2.4 + k * 2.15, railSep + 0.35, 0.24, 0.32), fid);
  }
  LMK.put(mats.dark, box(fr, u, v, yBase + mainH * 0.48, railSep + 1.4, 0.58, 1.35), fid);
  if (mats.beacon) LMK.put(mats.beacon, new THREE.SphereGeometry(0.38, 8, 6).translate(p1x, yBase + 2.2 + mainH + 0.24, p1z), fid);
}

export function buildCorporateMonolithTotem(LMK, box, fr, spec, mats, fid = -1) {
  const { u = 0, v = 0, yBase = 0.0, w = 1.65, h = 4.6, d = 0.46 } = spec;
  LMK.put(mats.plinth, box(fr, u, v, yBase, w + 0.65, 0.38, d + 0.55), fid);
  LMK.put(mats.dark,   box(fr, u, v, yBase + 0.38, w + 0.10, 0.22, d + 0.06), fid);
  LMK.put(mats.brand,  box(fr, u, v, yBase + 0.60, w, h - 0.60, d), fid);
  for (const sg of [-1, 1]) LMK.put(mats.metal, box(fr, u + sg * (w * 0.5 + 0.04), v, yBase + 0.38, 0.10, h - 0.34, d + 0.08), fid);
  LMK.put(mats.metal, box(fr, u, v, yBase + h, w + 0.18, 0.12, d + 0.10), fid);
}

function _signedAreaXZ(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}
function _pushTriUp(arr, a, b, c) {
  const e1x = b[0] - a[0], e1z = b[2] - a[2], e2x = c[0] - a[0], e2z = c[2] - a[2];
  if (e1z * e2x - e1x * e2z < 0) arr.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
  else                           arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}
function _pushQuadUp(arr, a, b, c, d) { _pushTriUp(arr, a, b, c); _pushTriUp(arr, a, c, d); }

export function putMiteredBasePlinth(LMK, LK, mats, ring, y0, hPlinth, fid, opts = {}) {
  const { ext, offR } = LK;
  const sink = opts.sink ?? 0.28;
  const outBot = opts.outBot ?? 0.34;
  const outTop = opts.outTop ?? 0.14;
  const capH = Math.min(0.28, hPlinth * 0.22);
  const baseMat = mats.plinth || mats.stone || mats.wall;
  const capMat = mats.coping || mats.trim || baseMat;
  LMK.put(baseMat, ext([offR(ring, outBot)], y0 - sink, y0 + hPlinth - capH), fid);
  LMK.put(capMat,  ext([offR(ring, outTop)], y0 + hPlinth - capH, y0 + hPlinth + 0.04), fid);
}

export function putMiteredParapetCrown(LMK, LK, mats, ring, yRoof, hParapet, fid, opts = {}) {
  const { ext, hollowParapet, safeInset } = LK;
  const wallT = opts.wallThick ?? 0.62;
  const outerOff = opts.outerOff ?? 0.0;
  const corniceOut = opts.corniceOut ?? 0.28;
  const copingOut = opts.copingOut ?? 0.14;
  const copingH = opts.copingH ?? 0.24;
  const wallMat = mats.parapet || mats.wall;
  const capMat = mats.coping || mats.trim || wallMat;
  const roofMat = mats.roof || mats.membrane || mats.dark;

  const rMem = safeInset(ring, Math.max(0.25, wallT * 0.72));
  if (roofMat) LMK.put(roofMat, ext([rMem], yRoof - 0.55, yRoof - 0.06), fid);
  if (corniceOut > 0.04) {
    LMK.put(capMat, hollowParapet(ring, yRoof - 0.52, yRoof + 0.06, outerOff + corniceOut, wallT + corniceOut), fid);
  }
  LMK.put(wallMat, hollowParapet(ring, yRoof - 0.18, yRoof + hParapet, outerOff, wallT), fid);
  LMK.put(capMat,  hollowParapet(ring, yRoof + hParapet, yRoof + hParapet + copingH, outerOff + copingOut, wallT + copingOut * 2.0), fid);
}

export function putRecessedFacadeRing(LMK, LK, mats, ring, cx, cz, y0, y1, fid, opts = {}) {
  const { box, edges, ext, offR, safeInset } = LK;
  const floorH = opts.floorH ?? 3.4;
  const bayW = opts.bayW ?? 4.4;
  const recess = opts.recess ?? 0.65;
  const spandrelH = opts.spandrelH ?? 1.05;
  const pierW = opts.pierW ?? 0.76;
  const cornerPierW = opts.cornerPierW ?? 1.42;
  const minEdge = opts.minEdge ?? 5.5;
  const openingMode = opts.openingMode ?? 'loggia';
  const eyebrowEvery = opts.eyebrowEvery ?? 0;
  const eyebrowOut = opts.eyebrowOut ?? 0.36;

  const wallMat = mats.wall, glassMat = mats.glass, slabMat = mats.slab || wallMat;
  const trimMat = mats.trim || slabMat, railMat = mats.rail || mats.dark || trimMat, frameMat = mats.winFrame || trimMat;

  const rGlass = safeInset(ring, recess);
  LMK.put(glassMat, ext([rGlass], y0, y1), fid);

  const rEyebrow = eyebrowEvery > 0 ? offR(ring, eyebrowOut) : null;
  const rGlassRev = [...rGlass].reverse();
  let flIdx = 0;
  for (let y = y0; y < y1 - 0.4; y += floorH) {
    const sh = Math.min(spandrelH, y1 - y);
    if (sh > 0.15) LMK.put(slabMat, ext([ring, rGlassRev], y, y + sh), fid);
    if (eyebrowEvery > 0 && flIdx > 0 && (flIdx % eyebrowEvery === 0) && rEyebrow) {
      LMK.put(trimMat, ext([rEyebrow, rGlassRev], y - 0.10, y + 0.24), fid);
    }
    flIdx++;
  }
  LMK.put(slabMat, ext([ring, rGlassRev], y1 - Math.min(1.15, spandrelH + 0.2), y1), fid);

  const outS = _signedAreaXZ(ring) < 0 ? -1 : 1;
  const vPierC = outS * (recess * 0.50 - 0.05);
  const pierDepth = recess + 0.22;
  const vBalc = outS * (recess * 0.26);
  const vWinFrame = outS * (recess * 0.78);
  const spanH = y1 - y0;

  for (const e of edges(ring, minEdge)) {
    const nBays = Math.max(1, Math.round(e.l / bayW));
    const stepU = e.l / nBays;
    for (let k = 0; k <= nBays; k++) {
      const u = k * stepU;
      const isCorner = (k === 0 || k === nBays);
      const isAccent = !isCorner && opts.accentEvery && (k % opts.accentEvery === 0);
      const pw = isCorner ? cornerPierW : (isAccent ? pierW * 1.45 : pierW);
      const pd = isAccent ? pierDepth + 0.42 : pierDepth;
      const vc = isAccent ? vPierC - outS * 0.20 : vPierC;
      LMK.put((isAccent && mats.accent) ? mats.accent : wallMat, box(e.fr, u, vc, y0, pw, spanH, pd), fid);
    }
    if (openingMode === 'loggia') {
      for (let y = y0; y < y1 - floorH * 0.75; y += floorH) {
        const yRail = y + spandrelH;
        LMK.put(railMat, box(e.fr, e.l * 0.5, vBalc, yRail + 0.88, Math.max(0.4, e.l - 0.4), 0.10, 0.10), fid);
        LMK.put(railMat, box(e.fr, e.l * 0.5, vBalc, yRail + 0.46, Math.max(0.4, e.l - 0.4), 0.06, 0.07), fid);
      }
      for (let k = 0; k < nBays; k++) {
        LMK.put(railMat, box(e.fr, (k + 0.5) * stepU, vBalc, y0, 0.09, spanH, 0.09), fid);
      }
    } else if (openingMode === 'framed') {
      for (let k = 0; k < nBays; k++) {
        const u0 = k * stepU + pierW * 0.48, u1 = (k + 1) * stepU - pierW * 0.48;
        if (u1 - u0 > 0.6) {
          LMK.put(frameMat, box(e.fr, u0 + 0.10, vWinFrame, y0, 0.18, spanH, 0.34), fid);
          LMK.put(frameMat, box(e.fr, u1 - 0.10, vWinFrame, y0, 0.18, spanH, 0.34), fid);
        }
      }
      for (let y = y0; y < y1 - floorH * 0.75; y += floorH) {
        LMK.put(frameMat, box(e.fr, e.l * 0.5, vWinFrame - outS * 0.08, y + spandrelH - 0.04, Math.max(0.4, e.l - 0.5), 0.22, 0.40), fid);
        LMK.put(frameMat, box(e.fr, e.l * 0.5, vWinFrame, y + floorH - 0.20, Math.max(0.4, e.l - 0.5), 0.20, 0.32), fid);
      }
    } else if (openingMode === 'ribbon') {
      for (let k = 0; k < nBays; k++) LMK.put(trimMat, box(e.fr, (k + 0.5) * stepU, vWinFrame, y0, 0.16, spanH, 0.26), fid);
    }
  }
  void cx; void cz;
}

export function putTectonicColumn(LMK, LK, mats, x, z, y0, y1, radius, fid, opts = {}) {
  const { box, cyl, frame } = LK;
  const h = y1 - y0;
  if (h <= 0.4) return;
  const seg = opts.square ? 4 : (opts.seg ?? 10);
  const rotY = opts.rotY ?? 0;
  const plinthH = Math.min(0.65, h * 0.14), capH = Math.min(0.42, h * 0.10);
  const f = frame(x, z, rotY);
  const plinthMat = mats.plinth || mats.base || mats.wall, shaftMat = mats.shaft || mats.wall, capMat = mats.capital || mats.trim || shaftMat;
  const pw = radius * 2.75;
  LMK.put(plinthMat, box(f, 0, 0, y0 - 0.22, pw, plinthH + 0.22, pw), fid);
  LMK.put(capMat,    box(f, 0, 0, y0 + plinthH, pw * 0.88, 0.12, pw * 0.88), fid);
  const yShaft0 = y0 + plinthH + 0.10, yShaft1 = y1 - capH;
  if (opts.square) LMK.put(shaftMat, box(f, 0, 0, yShaft0, radius * 2.0, Math.max(0.2, yShaft1 - yShaft0), radius * 2.0), fid);
  else             LMK.put(shaftMat, cyl(x, z, yShaft0, Math.max(0.2, yShaft1 - yShaft0), radius, radius * 0.94, seg), fid);
  LMK.put(capMat, box(f, 0, 0, yShaft1, pw * 0.92, capH + 0.12, pw * 0.92), fid);
}

export function putTectonicCanopy(LMK, LK, mats, fr, uC, vHost, yMount, width, proj, fid, opts = {}) {
  const { box } = LK;
  const dir = opts.dir ?? 1, fasciaH = opts.fasciaH ?? 0.68, support = opts.support ?? 'columns', yGround = opts.yGround ?? 0;
  const fasciaMat = mats.fascia || mats.wall, soffitMat = mats.soffit || mats.led || mats.trim, steelMat = mats.steel || mats.dark || fasciaMat;
  const vMid = vHost + dir * (proj * 0.5), vOuter = vHost + dir * (proj - 0.45);
  LMK.put(steelMat,  box(fr, uC, vHost - dir * 0.14, yMount - 0.18, width + 0.6, fasciaH + 0.36, 0.48), fid);
  LMK.put(fasciaMat, box(fr, uC, vMid, yMount + 0.16, width, fasciaH - 0.16, proj), fid);
  LMK.put(steelMat,  box(fr, uC, vMid, yMount + fasciaH, width + 0.24, 0.10, proj + 0.20), fid);
  LMK.put(soffitMat, box(fr, uC, vMid, yMount + 0.04, width - 0.9, 0.12, Math.max(0.6, proj - 0.9)), fid);
  if (support === 'columns') {
    const nCol = Math.max(2, Math.min(6, Math.round(width / 7.0) + 1));
    for (let i = 0; i < nCol; i++) {
      const du = -width * 0.44 + (nCol > 1 ? (i / (nCol - 1)) * (width * 0.88) : 0);
      const [cx, cz] = fr.P(uC + du, vOuter);
      putTectonicColumn(LMK, LK, { plinth: steelMat, shaft: fasciaMat, capital: steelMat }, cx, cz, yGround, yMount + 0.16, 0.28, fid);
    }
  } else if (support === 'rods') {
    const nRods = Math.max(2, Math.min(6, Math.round(width / 5.5) + 1));
    const anchorH = Math.min(3.8, proj * 0.58);
    for (let i = 0; i < nRods; i++) {
      const du = -width * 0.42 + (nRods > 1 ? (i / (nRods - 1)) * (width * 0.84) : 0);
      const [xA, zA] = fr.P(uC + du, vHost - dir * 0.08), [xB, zB] = fr.P(uC + du, vOuter);
      LMK.put(steelMat, box(fr, uC + du, vHost - dir * 0.08, yMount + anchorH - 0.18, 0.34, 0.42, 0.30), fid);
      LMK.put(steelMat, tubeBetween([xA, yMount + anchorH, zA], [xB, yMount + fasciaH, zB], 0.065, 6), fid);
    }
  }
}

export function putProfiledHipRoof(LMK, LK, mats, fr, u0, u1, v0, v1, yWallTop, ridgeH, fid, opts = {}) {
  const { box } = LK;
  const eaveOut = opts.eaveOut ?? opts.overhang ?? 0.50;
  const roofMat = mats.roof, soffitMat = mats.soffit || mats.fascia || mats.wall || roofMat, ridgeMat = mats.ridge || roofMat;
  const eu0 = u0 - eaveOut, eu1 = u1 + eaveOut, ev0 = v0 - eaveOut, ev1 = v1 + eaveOut;
  const du = eu1 - eu0, dv = ev1 - ev0, inset = Math.min(du, dv) * 0.30, yEave = yWallTop - 0.08, yTop = yEave + ridgeH;
  LMK.put(soffitMat, box(fr, (eu0 + eu1) * 0.5, (ev0 + ev1) * 0.5, yEave - 0.16, du, 0.18, dv), fid);
  const toW = (u, v, y) => { const [wx, wz] = fr.P(u, v); return [wx, y, wz]; };
  const a0 = toW(eu0, ev0, yEave), a1 = toW(eu1, ev0, yEave), b1 = toW(eu1, ev1, yEave), b0 = toW(eu0, ev1, yEave);
  const rv = [];
  if (du >= dv) {
    const r0 = toW(eu0 + inset, (ev0 + ev1) * 0.5, yTop), r1 = toW(eu1 - inset, (ev0 + ev1) * 0.5, yTop);
    _pushQuadUp(rv, a0, a1, r1, r0); _pushQuadUp(rv, r0, r1, b1, b0); _pushTriUp(rv, a0, r0, b0); _pushTriUp(rv, a1, b1, r1);
    LMK.put(ridgeMat, box(fr, (eu0 + eu1) * 0.5, (ev0 + ev1) * 0.5, yTop - 0.04, Math.max(0.4, du - inset * 2.0), 0.16, 0.24), fid);
  } else {
    const r0 = toW((eu0 + eu1) * 0.5, ev0 + inset, yTop), r1 = toW((eu0 + eu1) * 0.5, ev1 - inset, yTop);
    _pushQuadUp(rv, a0, r0, r1, b0); _pushQuadUp(rv, r0, a1, b1, r1); _pushTriUp(rv, a0, a1, r0); _pushTriUp(rv, b0, r1, b1);
    LMK.put(ridgeMat, box(fr, (eu0 + eu1) * 0.5, (ev0 + ev1) * 0.5, yTop - 0.04, 0.24, 0.16, Math.max(0.4, dv - inset * 2.0)), fid);
  }
  LMK.put(roofMat, _makeGeoFromPos(rv), fid);
}

export function putTectonicCosmoTownhouse(LMK, LK, mats, fr, u, v, y0, faceSign, fid, opts = {}) {
  const { box } = LK;
  const hW = opts.w ?? 8.2, hD = opts.d ?? 8.6;
  const bodyMat = opts.bodyMat || mats.white, creamMat = mats.cream || bodyMat, glassMat = mats.glass;
  const darkMat = mats.dark, aluMat = mats.alu, roofMat = mats.roof, granMat = mats.granite, lawnMat = mats.lawn, leafMat = mats.leaf;
  const vBody = v - faceSign * 0.55, bodyD = hD - 1.5;

  LMK.put(granMat, box(fr, u, v, y0 + 0.04, hW + 0.24, 0.16, hD + 1.8), fid);
  LMK.put(bodyMat, box(fr, u - 2.45, v + faceSign * 4.35, y0 + 0.18, 3.1, 0.28, 2.0), fid);
  LMK.put(lawnMat, box(fr, u - 2.45, v + faceSign * 4.35, y0 + 0.36, 2.75, 0.14, 1.65), fid);
  LMK.put(leafMat, box(fr, u - 2.45, v + faceSign * 4.35, y0 + 0.46, 2.2, 0.72, 1.25), fid);

  LMK.put(glassMat, box(fr, u, vBody, y0 + 0.20, hW - 1.25, 5.95, bodyD - 0.78), fid);
  LMK.put(bodyMat,  box(fr, u - (hW * 0.5 - 0.52), vBody, y0 + 0.20, 1.02, 6.20, bodyD), fid);
  LMK.put(bodyMat,  box(fr, u + (hW * 0.5 - 0.52), vBody, y0 + 0.20, 1.02, 6.20, bodyD), fid);
  LMK.put(bodyMat,  box(fr, u, vBody - faceSign * (bodyD * 0.5 - 0.44), y0 + 0.20, hW - 0.2, 6.20, 0.88), fid);
  LMK.put(creamMat, box(fr, u, vBody, y0 + 3.05, hW - 0.12, 0.48, bodyD + 0.14), fid);
  LMK.put(bodyMat,  box(fr, u, vBody, y0 + 5.95, hW - 0.10, 0.52, bodyD + 0.18), fid);
  LMK.put(bodyMat,  box(fr, u - 0.85, vBody + faceSign * (bodyD * 0.5 - 0.22), y0 + 0.20, 0.56, 6.20, 0.52), fid);

  const vBalc = vBody + faceSign * (bodyD * 0.5 - 0.08);
  LMK.put(darkMat, box(fr, u + 0.95, vBalc, y0 + 4.35, hW * 0.50, 0.08, 0.09), fid);
  LMK.put(darkMat, box(fr, u + 0.95, vBalc, y0 + 3.92, hW * 0.50, 0.05, 0.06), fid);
  for (const sx of [-1.7, 0.0, 1.7]) LMK.put(darkMat, box(fr, u + 0.95 + sx, vBalc, y0 + 3.50, 0.06, 0.90, 0.07), fid);

  const vWallFront = vBody + faceSign * (bodyD * 0.5);
  const cpProj = 3.40, cpW = 5.30, cpU = u + 1.05, vCpMid = vWallFront + faceSign * (cpProj * 0.5), vCpOut = vWallFront + faceSign * (cpProj - 0.18);
  LMK.put(darkMat, box(fr, cpU, vWallFront - faceSign * 0.12, y0 + 2.86, cpW + 0.2, 0.24, 0.30), fid);
  LMK.put(darkMat, box(fr, cpU, vCpOut, y0 + 2.74, cpW + 0.16, 0.18, 0.18), fid);
  for (const du of [-cpW * 0.48, 0, cpW * 0.48]) LMK.put(darkMat, box(fr, cpU + du, vCpMid, y0 + 2.82, 0.12, 0.14, cpProj), fid);
  LMK.put(opts.altRoof ? aluMat : darkMat, box(fr, cpU, vCpMid, y0 + 2.94, cpW + 0.22, 0.09, cpProj + 0.16), fid);
  for (const du of [-cpW * 0.46, cpW * 0.46]) {
    LMK.put(darkMat, box(fr, cpU + du, vCpOut, y0 + 0.18, 0.30, 0.12, 0.30), fid);
    LMK.put(darkMat, box(fr, cpU + du, vCpOut, y0 + 0.24, 0.13, 2.58, 0.13), fid);
  }

  const yRoof = y0 + 6.45, vFrontTerr = vBody + faceSign * 1.95;
  LMK.put(granMat, box(fr, u, vFrontTerr, yRoof - 0.05, hW - 0.5, 0.12, 2.7), fid);
  LMK.put(bodyMat, box(fr, u, vBody + faceSign * (bodyD * 0.5 - 0.14), yRoof, hW - 0.10, 0.72, 0.28), fid);
  LMK.put(bodyMat, box(fr, u - (hW * 0.5 - 0.16), vFrontTerr, yRoof, 0.26, 0.68, 2.85), fid);
  LMK.put(bodyMat, box(fr, u + (hW * 0.5 - 0.16), vFrontTerr, yRoof, 0.26, 0.68, 2.85), fid);
  LMK.put(aluMat,  box(fr, u - 2.35, vFrontTerr, yRoof + 0.06, 0.92, 0.58, 0.72), fid);

  const vHip0 = faceSign > 0 ? (vBody - bodyD * 0.5) : (vBody - 0.35);
  const vHip1 = faceSign > 0 ? (vBody + 0.35)        : (vBody + bodyD * 0.5);
  putProfiledHipRoof(LMK, LK, { roof: roofMat, soffit: bodyMat, ridge: darkMat }, fr,
    u - hW * 0.48, u + hW * 0.48, vHip0, vHip1, yRoof + 0.16, 2.05, fid, { eaveOut: 0.42 });
}

export function putTectonicGazebo(LMK, LK, mats, x, z, y0, radius, fid, opts = {}) {
  const { cyl } = LK;
  const nCols = opts.cols ?? 6, colH = opts.colH ?? 2.85, roofH = opts.roofH ?? 1.75;
  const baseMat = mats.base || mats.granite, colMat = mats.col || mats.wood, roofMat = mats.roof, trimMat = mats.trim || colMat;
  LMK.put(baseMat, cyl(x, z, y0 - 0.12, 0.26, radius + 0.42, radius + 0.32, 12), fid);
  LMK.put(baseMat, cyl(x, z, y0 + 0.14, 0.22, radius + 0.12, radius + 0.08, 12), fid);
  const rCol = radius * 0.82;
  for (let k = 0; k < nCols; k++) {
    const a = (k / nCols) * Math.PI * 2;
    const cx = x + Math.cos(a) * rCol, cz = z + Math.sin(a) * rCol;
    LMK.put(baseMat, cyl(cx, cz, y0 + 0.32, 0.32, 0.22, 0.20, 6), fid);
    LMK.put(colMat,  cyl(cx, cz, y0 + 0.62, colH - 0.30, 0.13, 0.12, 6), fid);
  }
  LMK.put(trimMat, new THREE.TorusGeometry(rCol, 0.14, 6, 16).rotateX(Math.PI * 0.5).translate(x, y0 + 0.32 + colH, z), fid);
  LMK.put(trimMat, cyl(x, z, y0 + 0.24 + colH, 0.14, radius + 0.52, radius + 0.52, 12), fid);
  LMK.put(roofMat, new THREE.ConeGeometry(radius + 0.62, roofH, 12).translate(x, y0 + 0.36 + colH + roofH * 0.5, z), fid);
  LMK.put(trimMat, cyl(x, z, y0 + 0.36 + colH + roofH - 0.08, 0.42, 0.12, 0.04, 6), fid);
}

/* Helper: Rounded rectangle Shape/Path centered horizontally around x=0, y=[y0..y1] */
function _mkRoundedRectPath(PathCtor, x0, x1, y0, y1, r) {
  const hw = (x1 - x0) * 0.5, hh = (y1 - y0) * 0.5;
  const cr = Math.max(0.05, Math.min(r, hw * 0.92, hh * 0.92));
  const p = new PathCtor();
  p.moveTo(x0 + cr, y0);
  p.lineTo(x1 - cr, y0);
  p.absarc(x1 - cr, y0 + cr, cr, -Math.PI * 0.5, 0, false);
  p.lineTo(x1, y1 - cr);
  p.absarc(x1 - cr, y1 - cr, cr, 0, Math.PI * 0.5, false);
  p.lineTo(x0 + cr, y1);
  p.absarc(x0 + cr, y1 - cr, cr, Math.PI * 0.5, Math.PI, false);
  p.lineTo(x0, y0 + cr);
  p.absarc(x0 + cr, y0 + cr, cr, Math.PI, Math.PI * 1.5, false);
  p.closePath();
  return p;
}

/**
 * 1) Sculpted Rounded Metallic Ribbon Frame with Real Negative-Space Cutout
 *    Used on Central Park 2's iconic rounded-corner atrium & louver wing.
 */
export function buildRoundedRibbonFrame(LMK, fr, spec, mats, fid = -1) {
  const {
    width = 29.0, height = 34.4, depth = 2.2, y0 = 0.0, vOff = 0.0,
    rOuter = 4.2, border = 1.45, cutout = null, louverStep = 1.15,
  } = spec;
  const hw = width * 0.5;
  const sh = _mkRoundedRectPath(THREE.Shape, -hw, hw, 0, height, rOuter);
  const ihw = Math.max(1.0, hw - border);
  const hHole = _mkRoundedRectPath(THREE.Path, -ihw, ihw, border, height - border, Math.max(0.4, rOuter - border * 0.72));
  sh.holes.push(hHole);

  const gRib = new THREE.ExtrudeGeometry(sh, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
    curveSegments: 10,
  });
  gRib.translate(0, 0, -depth * 0.5);
  gRib.rotateY(fr.ry);
  const [wx, wz] = fr.P(0, vOff);
  gRib.translate(wx, y0, wz);
  LMK.put(mats.frame, gRib, fid);

  /* Recessed backing wall + horizontal louvers + carved rounded negative-space lower atrium cutout */
  const cutY0 = cutout ? cutout.yBot : 2.2;
  const cutY1 = cutout ? cutout.yTop : 16.8;
  const cutW = cutout ? Math.max(4.0, width - (cutout.marginL ?? 1.8) - (cutout.marginR ?? 1.8)) : (width - border * 2.2);
  const cutU = cutout ? ((cutout.marginL ?? 1.8) - (cutout.marginR ?? 1.8)) * 0.5 : 0;
  const rCut = cutout ? (cutout.rCut ?? 3.2) : 2.4;

  /* Upper horizontal-louvered recessed drum (above atrium cutout) */
  const upH = Math.max(1.0, height - border - cutY1);
  if (mats.recess) {
    const gBk = new THREE.BoxGeometry(width - border * 1.4, upH + 0.6, depth * 0.55);
    gBk.rotateY(fr.ry);
    const [bx, bz] = fr.P(0, vOff - depth * 0.35);
    gBk.translate(bx, y0 + cutY1 + upH * 0.5, bz);
    LMK.put(mats.recess, gBk, fid);
  }
  if (mats.louver) {
    for (let y = cutY1 + 0.85; y <= height - border - 0.5; y += louverStep) {
      const gLv = new THREE.BoxGeometry(width - border * 1.6, 0.24, depth * 0.38);
      gLv.rotateY(fr.ry);
      const [lx, lz] = fr.P(0, vOff + depth * 0.08);
      gLv.translate(lx, y0 + y, lz);
      LMK.put(mats.louver, gLv, fid);
    }
  }

  /* Lower rounded-corner negative-space atrium cutout + recessed reveal & glazing */
  if (cutout) {
    const shRev = _mkRoundedRectPath(THREE.Shape, cutU - cutW * 0.5 - 0.55, cutU + cutW * 0.5 + 0.55, cutY0 - 0.45, cutY1 + 0.45, rCut + 0.45);
    shRev.holes.push(_mkRoundedRectPath(THREE.Path, cutU - cutW * 0.5, cutU + cutW * 0.5, cutY0, cutY1, rCut));
    const gRev = new THREE.ExtrudeGeometry(shRev, { depth: depth + 0.35, bevelEnabled: false, curveSegments: 8 });
    gRev.translate(0, 0, -(depth + 0.35) * 0.5);
    gRev.rotateY(fr.ry);
    const [rx, rz] = fr.P(0, vOff - 0.12);
    gRev.translate(rx, y0, rz);
    LMK.put(mats.reveal || mats.frame, gRev, fid);

    const shGl = _mkRoundedRectPath(THREE.Shape, cutU - cutW * 0.5 + 0.12, cutU + cutW * 0.5 - 0.12, cutY0 + 0.12, cutY1 - 0.12, Math.max(0.4, rCut - 0.12));
    const gGl = new THREE.ExtrudeGeometry(shGl, { depth: 0.45, bevelEnabled: false, curveSegments: 8 });
    gGl.translate(0, 0, -0.22);
    gGl.rotateY(fr.ry);
    const [gx, gz] = fr.P(0, vOff - depth * 0.42);
    gGl.translate(gx, y0, gz);
    LMK.put(mats.glass, gGl, fid);

    for (let y = cutY0 + 2.4; y <= cutY1 - 1.4; y += 2.45) {
      const gMu = new THREE.BoxGeometry(cutW - 0.8, 0.20, 0.32);
      gMu.rotateY(fr.ry);
      const [mx, mz] = fr.P(cutU, vOff - depth * 0.18);
      gMu.translate(mx, y0 + y, mz);
      LMK.put(mats.reveal || mats.frame, gMu, fid);
    }
  }
}

/**
 * 2) Curvilinear Organic Kidney / Petal Glass Skylight Pavilion
 *    Genuine negative-space collared aperture + lofted glazed dome + arched steel ribs.
 */
export function buildOrganicSkylightPod(LMK, fr, spec, mats, fid = -1) {
  const {
    len = 18.0, wid = 11.5, y0 = 34.4, drumH = 2.3, archRise = 1.75, lobeSkew = 0.25, nRibs = 7,
  } = spec;
  const N = 28;
  const ptAt = (i, sc = 1.0) => {
    const a = (i / N) * Math.PI * 2;
    const pinch = 1.0 - lobeSkew * Math.sin(a) + 0.10 * Math.cos(2 * a);
    const lx = Math.cos(a) * (len * 0.5) * pinch * sc;
    const lz = Math.sin(a) * (wid * 0.5) * (1.0 - 0.12 * Math.sin(a)) * sc;
    return [lx, lz];
  };
  const outerPts = Array.from({ length: N }, (_, i) => ptAt(i, 1.0));
  const innerPts = Array.from({ length: N }, (_, i) => ptAt(i, 0.76));

  /* 1) Sculpted overhanging white roof collar with true inner negative-space opening */
  const shCollar = new THREE.Shape(outerPts.map(([x, z]) => new THREE.Vector2(x, -z)));
  shCollar.holes.push(new THREE.Path(innerPts.map(([x, z]) => new THREE.Vector2(x, -z))));
  const gCol = new THREE.ExtrudeGeometry(shCollar, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 1, curveSegments: 1 });
  gCol.rotateX(-Math.PI * 0.5);
  gCol.rotateY(fr.ry);
  gCol.translate(fr.cx, y0 + drumH, fr.cz);
  LMK.put(mats.collar, gCol, fid);

  /* 2) Perimeter glazed drum + vertical mullions */
  const dPos = [];
  for (let i = 0; i < N; i++) {
    const [x0, z0] = ptAt(i, 0.90), [x1, z1] = ptAt((i + 1) % N, 0.90);
    const w0 = fr.P(x0, z0), w1 = fr.P(x1, z1);
    const a0 = [w0[0], y0, w0[1]], a1 = [w1[0], y0, w1[1]];
    const b1 = [w1[0], y0 + drumH + 0.12, w1[1]], b0 = [w0[0], y0 + drumH + 0.12, w0[1]];
    _pushQuad(dPos, a0, a1, b1, b0);
    if (i % 2 === 0) {
      const gMu = new THREE.BoxGeometry(0.24, drumH + 0.15, 0.28);
      gMu.rotateY(fr.ry);
      gMu.translate(w0[0], y0 + drumH * 0.5, w0[1]);
      LMK.put(mats.rib || mats.collar, gMu, fid);
    }
  }
  LMK.put(mats.glass, _makeGeoFromPos(dPos), fid);

  /* 3) Lofted glazed skylight dome + warm interior glow ring */
  const glPos = [];
  const cTop = [fr.cx, y0 + drumH + archRise, fr.cz];
  for (let i = 0; i < N; i++) {
    const [ix0, iz0] = innerPts[i], [ix1, iz1] = innerPts[(i + 1) % N];
    const [mx0, mz0] = ptAt(i, 0.42), [mx1, mz1] = ptAt((i + 1) % N, 0.42);
    const p0 = fr.P(ix0, iz0), p1 = fr.P(ix1, iz1), q0 = fr.P(mx0, mz0), q1 = fr.P(mx1, mz1);
    const yRim = y0 + drumH + 0.18, yMid = y0 + drumH + archRise * 0.72;
    _pushQuadUp(glPos, [p0[0], yRim, p0[1]], [p1[0], yRim, p1[1]], [q1[0], yMid, q1[1]], [q0[0], yMid, q0[1]]);
    _pushTriUp(glPos, [q0[0], yMid, q0[1]], [q1[0], yMid, q1[1]], cTop);
  }
  LMK.put(mats.glass, _makeGeoFromPos(glPos), fid);
  if (mats.glow) {
    const shGlow = new THREE.Shape(innerPts.map(([x, z]) => new THREE.Vector2(x * 0.92, -z * 0.92)));
    const gGlw = new THREE.ExtrudeGeometry(shGlow, { depth: 0.12, bevelEnabled: false, curveSegments: 1 });
    gGlw.rotateX(-Math.PI * 0.5);
    gGlw.rotateY(fr.ry);
    gGlw.translate(fr.cx, y0 + 0.35, fr.cz);
    LMK.put(mats.glow, gGlw, fid);
  }

  /* 4) Arched steel skylight ribs spanning cleanly rim-to-rim */
  for (let r = 0; r < nRibs; r++) {
    const uFrac = ((r + 0.5) / nRibs - 0.5) * 1.45;
    const xU = uFrac * (len * 0.46);
    const spanZ = Math.max(2.0, wid * 0.76 * Math.sqrt(Math.max(0.15, 1.0 - uFrac * uFrac)));
    const rSegs = 6;
    for (let s = 0; s < rSegs; s++) {
      const t0 = s / rSegs - 0.5, t1 = (s + 1) / rSegs - 0.5;
      const z0 = t0 * spanZ, z1 = t1 * spanZ;
      const yA = y0 + drumH + 0.20 + archRise * (1.0 - 4.0 * t0 * t0) * 0.92;
      const yB = y0 + drumH + 0.20 + archRise * (1.0 - 4.0 * t1 * t1) * 0.92;
      const pA = fr.P(xU, z0), pB = fr.P(xU, z1);
      const segL = Math.hypot(pB[0] - pA[0], pB[1] - pA[1], yB - yA);
      const gR = new THREE.BoxGeometry(0.26, 0.26, segL + 0.12);
      gR.rotateX(-Math.atan2(yB - yA, Math.hypot(pB[0] - pA[0], pB[1] - pA[1])));
      gR.rotateY(fr.ry);
      gR.translate((pA[0] + pB[0]) * 0.5, (yA + yB) * 0.5 + 0.06, (pA[1] + pB[1]) * 0.5);
      LMK.put(mats.rib || mats.collar, gR, fid);
    }
  }
}

/**
 * 3) European-Mediterranean Colonnaded Belvedere Cupola Turret
 *    Grounded plinth + colonnaded warm-glow gallery drum + flared terracotta hipped roof + upper lantern finial.
 */
export function buildBelvedereCupolaTurret(LMK, box, cyl, cx, cz, yRoof, spec, mats, fid = -1) {
  const { radius = 7.6, drumH = 5.0, roofRise = 5.6, lanternH = 2.5, sides = 12 } = spec;

  /* 1) Grounded classical plinth & stepped dentil base (-0.5 m anchored into tower roof) */
  LMK.put(mats.ivory, cyl(cx, cz, yRoof - 0.50, 1.55, radius * 1.05, radius * 1.02, sides), fid);
  LMK.put(mats.ivory, cyl(cx, cz, yRoof + 1.05, 0.45, radius * 1.12, radius * 1.06, sides), fid);

  /* 2) Recessed warm-amber gallery drum + classical perimeter colonnade columns & arch headers */
  const yDrum = yRoof + 1.50;
  LMK.put(mats.galleryGlow, cyl(cx, cz, yDrum, drumH, radius * 0.80, radius * 0.80, sides), fid);
  for (let k = 0; k < sides; k++) {
    const a = (k / sides) * Math.PI * 2 + Math.PI / sides;
    const px = cx + Math.cos(a) * (radius * 0.94), pz = cz + Math.sin(a) * (radius * 0.94);
    LMK.put(mats.ivory, cyl(px, pz, yDrum, drumH, 0.42, 0.36, 6), fid);
    LMK.put(mats.ivory, cyl(px, pz, yDrum + drumH - 0.45, 0.45, 0.54, 0.46, 6), fid);
  }
  /* Upper frieze cornice & deep eave overhang */
  const yEave = yDrum + drumH;
  LMK.put(mats.ivory, cyl(cx, cz, yEave, 0.65, radius * 1.04, radius * 1.15, sides), fid);

  /* 3) Two-stage flared terracotta pyramidal/polygonal roof + cream hip ribs */
  const rPos = [];
  const yMid = yEave + 0.65 + roofRise * 0.52;
  const yPeak = yEave + 0.65 + roofRise;
  for (let k = 0; k < sides; k++) {
    const a0 = (k / sides) * Math.PI * 2 + Math.PI / sides;
    const a1 = ((k + 1) / sides) * Math.PI * 2 + Math.PI / sides;
    const p0 = [cx + Math.cos(a0) * (radius * 1.18), yEave + 0.65, cz + Math.sin(a0) * (radius * 1.18)];
    const p1 = [cx + Math.cos(a1) * (radius * 1.18), yEave + 0.65, cz + Math.sin(a1) * (radius * 1.18)];
    const m0 = [cx + Math.cos(a0) * (radius * 0.68), yMid,         cz + Math.sin(a0) * (radius * 0.68)];
    const m1 = [cx + Math.cos(a1) * (radius * 0.68), yMid,         cz + Math.sin(a1) * (radius * 0.68)];
    const t0 = [cx + Math.cos(a0) * (radius * 0.30), yPeak,        cz + Math.sin(a0) * (radius * 0.30)];
    const t1 = [cx + Math.cos(a1) * (radius * 0.30), yPeak,        cz + Math.sin(a1) * (radius * 0.30)];
    _pushQuadUp(rPos, p0, p1, m1, m0);
    _pushQuadUp(rPos, m0, m1, t1, t0);
    /* Raised cream hip rib along every corner meridian */
    if (k % 2 === 0) {
      const mx = (p0[0] + t0[0]) * 0.5, my = (p0[1] + t0[1]) * 0.5, mz = (p0[2] + t0[2]) * 0.5;
      const ribLen = Math.hypot(t0[0] - p0[0], t0[1] - p0[1], t0[2] - p0[2]);
      const gRib = new THREE.BoxGeometry(0.30, 0.24, ribLen);
      gRib.rotateX(-Math.atan2(t0[1] - p0[1], Math.hypot(t0[0] - p0[0], t0[2] - p0[2])));
      gRib.rotateY(Math.atan2(p0[0] - cx, p0[2] - cz));
      gRib.translate(mx, my + 0.08, mz);
      LMK.put(mats.ridge || mats.ivory, gRib, fid);
    }
  }
  LMK.put(mats.tile, _makeGeoFromPos(rPos), fid);

  /* 4) Upper cupola lantern + terracotta bell cap + bronze finial spire */
  LMK.put(mats.ivory,       cyl(cx, cz, yPeak - 0.15, 0.55, radius * 0.34, radius * 0.36, 8), fid);
  LMK.put(mats.galleryGlow, cyl(cx, cz, yPeak + 0.40, lanternH * 0.55, radius * 0.24, radius * 0.24, 8), fid);
  LMK.put(mats.tile,        cyl(cx, cz, yPeak + 0.40 + lanternH * 0.55, lanternH * 0.55, radius * 0.34, 0.25, 8), fid);
  LMK.put(mats.bronze,      cyl(cx, cz, yPeak + 0.40 + lanternH * 1.05, 1.35, 0.16, 0.04, 6), fid);
}

/**
 * 4) Articulated Facade Bays & Recessed Loggia Channels for Multi-Wing Towers
 *    Signed-area outward-normal guaranteed on concave L/U-shaped OSM polygons!
 */
export function buildArticulatedFacadeBays(LMK, LK, ring, cx, cz, y0, y1, spec, mats, fid = -1) {
  const { frame, box, ext, safeInset } = LK;
  const {
    baySpan = 9.5, pierW = 2.6, floorH = 3.5, beltEvery = 0,
    eaveY = y0, withEave = false, withPodium = true,
  } = spec;

  /* Exact polygon winding check (signed area in XZ): guarantees 100% outward edge normals even on concave L-wings */
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    area2 += p[0] * q[1] - q[0] * p[1];
  }
  const cw = area2 > 0;

  const inCore = safeInset(ring, 0.85) || safeInset(ring, 0.45) || ring;
  if (withPodium) {
    LMK.put(mats.plinth, ext([ring], -0.5, 2.0), fid);
    LMK.put(mats.glass,  ext([inCore], 1.8, y0 - 0.6), fid);
    LMK.put(mats.wall,   ext([ring], y0 - 0.8, y0 + 0.4), fid);
    if (withEave && mats.eave) {
      LMK.put(mats.eave, ext([safeInset(ring, -0.75) || ring], eaveY - 0.15, eaveY + 0.45), fid);
    }
  }

  /* Recessed tower glazing core + horizontal projecting floor slabs */
  LMK.put(mats.glass, ext([inCore], y0 + 0.2, y1 - 0.6), fid);
  for (let y = y0 + floorH, fl = 1; y < y1 - 0.8; y += floorH, fl++) {
    const isBelt = beltEvery > 0 && (fl % beltEvery === 0);
    LMK.put(isBelt && mats.accent ? mats.accent : mats.wall, ext([ring], y, y + (isBelt ? 0.82 : 0.62)), fid);
  }
  LMK.put(mats.wall, ext([ring], y1 - 1.2, y1 + 0.55), fid);

  /* Walk every face >= 7.5 m and carve alternating protruding wing piers + recessed shadow loggias + balcony guardrails */
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 7.5) continue;
    const tx = dx / len, tz = dz / len;
    const nx = cw ? tz : -tz, nz = cw ? -tx : tx;
    const fE = frame(a[0], a[1], Math.atan2(tz, tx));
    const sOut = (fE.v[0] * nx + fE.v[1] * nz) >= 0 ? 1 : -1;

    const nBays = Math.max(2, Math.round(len / baySpan));
    const bw = len / nBays;
    const hTower = y1 - y0;

    for (let k = 0; k <= nBays; k++) {
      const u = k * bw;
      const isCorner = (k === 0 || k === nBays);
      const pw = isCorner ? pierW * 1.12 : pierW;
      /* Protruding masonry wing pier (+0.52 m proud of wall) + podium ground column */
      if (withPodium) {
        LMK.put(mats.plinth, box(fE, u, sOut * 0.24, -0.4, pw * 0.92, 2.5, 0.95), fid);
        LMK.put(mats.wall,   box(fE, u, sOut * 0.22,  2.1, pw * 0.82, y0 - 2.1, 0.88), fid);
      }
      LMK.put(mats.wall, box(fE, u, sOut * 0.28, y0, pw, hTower + 0.45, 0.96), fid);

      /* Recessed loggia channel between piers: architectural mullion jambs + balcony guardrails every 2nd floor */
      if (k < nBays) {
        const um = u + bw * 0.5;
        const logW = Math.max(1.2, bw - pw);
        if (mats.recess) {
          LMK.put(mats.recess, box(fE, um, -sOut * 0.34, y0 + 0.4, logW * 0.86, hTower - 1.2, 0.45), fid);
        }
        LMK.put(mats.dark, box(fE, um, sOut * 0.04, y0 + 0.4, 0.22, hTower - 1.0, 0.36), fid);
        for (let y = y0 + floorH; y < y1 - 1.8; y += floorH * 2) {
          LMK.put(mats.dark, box(fE, um, sOut * 0.30, y + 0.72, logW * 0.92, 0.85, 0.14), fid);
        }
      }
    }
  }
}

/* ============================================================================
   7-TIER SUPERBLOCK COMPLEX TECTONIC KITS (REUSABLE ACROSS ALL NOTABLE COMPLEXES)
   ============================================================================
   Zero raw primitive stacking, zero flat cyan box pools, zero dark rooftop boxes:
   1) createArchPoolWaterMat()     : Shared animated pool/fountain water PBR shader
   2) buildSpaceframeSkylight()    : Ribbed steel-and-glass dome/octagonal/barrel/pitched skylights
   3) buildLouveredMepYard()       : 4-sided acoustic louvered chiller yard + cooling tower fans + ducts
   4) buildBmuAndRoofSafety()      : Inset twin-rail BMU track + crane + bulkhead + aviation beacons
   5) buildRecessedOrganicPool()   : Catmull-Rom organic basin + travertine coping + mosaic bed + bridge
   6) buildResortPoolDeckFurniture(): Sculpted sun loungers, ribbed parasols & slatted timber pergolas
   7) buildFencedTennisCourt()     : Regulation acrylic court + 3.6m wire-mesh fence + floodlights
   8) buildBalineseResortPavilion(): Overhanging 2-tier mitered terracotta hip-roof resort pavilion
   9) buildOpenPergolaCrown()      : Cantilevered open architectural trellis/pergola tower crown
   ============================================================================ */

/**
 * 1) Shared Animated Resort Pool & Architectural Fountain Water PBR Material (`archPoolW_shared`).
 *    Multi-directional animated ripples, underwater mosaic caustics, sky Fresnel specular, and soft night uplight.
 */
export function createArchPoolWaterMat(ctx, opts = {}) {
  const { patch, rep, hoverable } = ctx;
  const col = opts.color ?? 0x168fb4;
  const key = 'archPoolW_shared';
  const m = new THREE.MeshStandardMaterial({
    color: col,
    roughness: 0.06,
    metalness: 0.12,
    transparent: true,
    opacity: opts.opacity ?? 0.90,
  });
  m.userData.uni = {
    uPoolTint: { value: new THREE.Vector3(...(opts.nightGlow || [0.16, 0.74, 0.92])) },
  };
  return patch(m, key, sh => {
    hoverable(sh);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nuniform vec3 uPoolTint;');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
      {
        vec2 wp = vWPos.xz;
        float t = uTime * 1.15;
        float w1 = sin(wp.x * 2.1 + wp.y * 1.4 + t * 1.6) * 0.5 + 0.5;
        float w2 = cos(wp.x * 1.5 - wp.y * 2.4 - t * 1.3) * 0.5 + 0.5;
        float caust = pow(clamp(w1 * w2 * 1.85, 0.0, 1.0), 2.2);
        vec2 tileF = abs(fract(wp * 0.85) - 0.5);
        float tileG = 1.0 - smoothstep(0.42, 0.48, max(tileF.x, tileF.y));
        float depthTone = 0.82 + 0.24 * fbm(wp * 0.18 + vec2(t * 0.04, -t * 0.03));
        diffuseColor.rgb = diffuseColor.rgb * depthTone * (0.94 + 0.08 * tileG) + srgb(vec3(0.18, 0.62, 0.72)) * caust * 0.28;
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec2 wp = vWPos.xz;
        float t = uTime * 1.35;
        float rx = cos(wp.x * 3.1 + wp.y * 1.9 + t * 1.7) * 0.065 + sin(wp.x * 5.2 - wp.y * 3.7 - t * 2.1) * 0.032;
        float rz = sin(wp.x * 2.3 - wp.y * 3.4 - t * 1.5) * 0.065 + cos(wp.x * 4.1 + wp.y * 5.0 + t * 1.9) * 0.032;
        normal = normalize(normal + vec3(rx, 0.0, rz) * smoothstep(0.35, 1.4, uZoom));
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float shim = 0.78 + 0.22 * sin(vWPos.x * 2.2 + vWPos.z * 1.7 + uTime * 1.4);
        totalEmissiveRadiance += uPoolTint * uNight * (0.85 * shim);
      }`);
  });
}

/**
 * 2) Structural Spaceframe Glass Skylight (`barrel` | `pitched` | `dome` | `octagonal`).
 *    Always anchored via waterproof concrete curb (-0.15 m embed), anodized ring beam, steel ribs & cross purlins.
 */
export function buildSpaceframeSkylight(LMK, LK, spec, mats, fid = -1) {
  const { frame, box, cyl, tris } = LK;
  const {
    kind = 'barrel',
    cx = 0, cz = 0, yRoof = 0, ang = 0,
    len = 24, span = 9.5, rise = 2.8, curbH = 0.85,
    nRibs = 7, radius = 12,
  } = spec;
  const matCurb  = mats.curb  || mats.wall;
  const matFrame = mats.frame || mats.metal;
  const matGlass = mats.glass;
  const matGlow  = mats.glow  || null;

  if (kind === 'dome' || kind === 'octagonal') {
    const segs = kind === 'octagonal' ? 8 : 16;
    const r = radius;
    const yCurb0 = yRoof - 0.15;
    const yRing = yRoof + curbH;
    // Octagonal or circular waterproof concrete curb + overhanging metal ring cornice
    LMK.put(matCurb,  cyl(cx, cz, yCurb0, curbH + 0.15, r + 0.65, r + 0.55, segs), fid);
    LMK.put(matFrame, cyl(cx, cz, yRing - 0.08, 0.28, r + 0.75, r + 0.75, segs), fid);
    // Faceted structural glass dome shell + meridian steel ribs + concentric purlin rings
    const rings = 4;
    const glassPts = [];
    const ringR = (k) => r * Math.cos((k / rings) * Math.PI * 0.46);
    const ringY = (k) => yRing + 0.16 + rise * Math.sin((k / rings) * Math.PI * 0.46);
    for (let k = 0; k < rings; k++) {
      const r0 = ringR(k), y0 = ringY(k);
      const r1 = ringR(k + 1), y1 = ringY(k + 1);
      // Concentric horizontal purlin ring
      if (k > 0) {
        for (let s = 0; s < segs; s++) {
          const a0 = ang + (s / segs) * Math.PI * 2;
          const a1 = ang + ((s + 1) / segs) * Math.PI * 2;
          LMK.put(matFrame, tubeBetween(
            [cx + Math.cos(a0) * r0, y0 + 0.05, cz + Math.sin(a0) * r0],
            [cx + Math.cos(a1) * r0, y0 + 0.05, cz + Math.sin(a1) * r0],
            0.09, 5
          ), fid);
        }
      }
      for (let s = 0; s < segs; s++) {
        const a0 = ang + (s / segs) * Math.PI * 2;
        const a1 = ang + ((s + 1) / segs) * Math.PI * 2;
        const p0 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0];
        const p1 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
        const q1 = [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1];
        const q0 = [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1];
        glassPts.push(p0, p1, q1, p0, q1, q0);
        // Meridian structural steel rib
        LMK.put(matFrame, tubeBetween(
          [p0[0], p0[1] + 0.06, p0[2]],
          [q0[0], q0[1] + 0.06, q0[2]],
          0.12, 6
        ), fid);
      }
    }
    // Cap apex lantern oculus + steel compression ring
    const rTop = ringR(rings), yTop = ringY(rings);
    for (let s = 0; s < segs; s++) {
      const a0 = ang + (s / segs) * Math.PI * 2;
      const a1 = ang + ((s + 1) / segs) * Math.PI * 2;
      glassPts.push([cx + Math.cos(a0) * rTop, yTop, cz + Math.sin(a0) * rTop], [cx + Math.cos(a1) * rTop, yTop, cz + Math.sin(a1) * rTop], [cx, yTop + 0.25, cz]);
    }
    LMK.put(matGlass, tris(glassPts), fid);
    LMK.put(matFrame, cyl(cx, cz, yTop - 0.05, 0.36, rTop + 0.22, rTop + 0.14, segs), fid);
    if (matGlow) {
      LMK.put(matGlow, cyl(cx, cz, yRing + 0.08, 0.22, r + 0.56, r + 0.56, segs), fid);
    }
    return;
  }

  const fr = frame(cx, cz, ang);
  const hw = span * 0.5, hl = len * 0.5;
  const yCurb0 = yRoof - 0.15;
  const ySpring = yRoof + curbH;
  // Perimeter waterproof concrete curb walls (embedded -0.15 m into roof slab)
  LMK.put(matCurb, box(fr, 0, -hw - 0.25, yCurb0, len + 1.0, curbH + 0.15, 0.55), fid);
  LMK.put(matCurb, box(fr, 0,  hw + 0.25, yCurb0, len + 1.0, curbH + 0.15, 0.55), fid);
  LMK.put(matCurb, box(fr, -hl - 0.25, 0, yCurb0, 0.55, curbH + 0.15, span + 1.0), fid);
  LMK.put(matCurb, box(fr,  hl + 0.25, 0, yCurb0, 0.55, curbH + 0.15, span + 1.0), fid);
  // Anodized sill flashing ring beam
  LMK.put(matFrame, box(fr, 0, -hw - 0.25, ySpring - 0.04, len + 1.2, 0.20, 0.68), fid);
  LMK.put(matFrame, box(fr, 0,  hw + 0.25, ySpring - 0.04, len + 1.2, 0.20, 0.68), fid);
  LMK.put(matFrame, box(fr, -hl - 0.25, 0, ySpring - 0.04, 0.68, 0.20, span + 1.2), fid);
  LMK.put(matFrame, box(fr,  hl + 0.25, 0, ySpring - 0.04, 0.68, 0.20, span + 1.2), fid);

  const profSegs = kind === 'pitched' ? 2 : 8;
  const profileAt = (k) => {
    const f = k / profSegs; // 0..1 across -hw..+hw
    const v = -hw + f * span;
    const y = kind === 'pitched'
      ? ySpring + 0.12 + (1 - Math.abs(f * 2 - 1)) * rise
      : ySpring + 0.12 + Math.sin(f * Math.PI) * rise;
    return [v, y];
  };
  // Glazed vault/pitched roof panels + end gables
  const gPts = [];
  for (let k = 0; k < profSegs; k++) {
    const [v0, y0] = profileAt(k), [v1, y1] = profileAt(k + 1);
    const a0 = fr.P3(-hl, v0, y0), a1 = fr.P3(hl, v0, y0);
    const b1 = fr.P3(hl, v1, y1), b0 = fr.P3(-hl, v1, y1);
    gPts.push(a0, a1, b1, a0, b1, b0);
    // Longitudinal steel purlin along every facet junction
    if (k > 0) {
      LMK.put(matFrame, tubeBetween(fr.P3(-hl, v0, y0 + 0.06), fr.P3(hl, v0, y0 + 0.06), 0.10, 5), fid);
    }
  }
  // End gable glazing + vertical end mullions
  for (const su of [-1, 1]) {
    const uEnd = su * hl;
    const baseMid = fr.P3(uEnd, 0, ySpring + 0.10);
    for (let k = 0; k < profSegs; k++) {
      const [v0, y0] = profileAt(k), [v1, y1] = profileAt(k + 1);
      const p0 = fr.P3(uEnd, v0, y0), p1 = fr.P3(uEnd, v1, y1);
      if (su > 0) gPts.push(baseMid, p0, p1);
      else        gPts.push(baseMid, p1, p0);
    }
  }
  LMK.put(matGlass, tris(gPts), fid);

  // Transverse arched/pitched steel spaceframe ribs
  const ribs = Math.max(3, nRibs);
  for (let i = 0; i < ribs; i++) {
    const u = -hl + (i / (ribs - 1)) * len;
    for (let k = 0; k < profSegs; k++) {
      const [v0, y0] = profileAt(k), [v1, y1] = profileAt(k + 1);
      LMK.put(matFrame, tubeBetween(fr.P3(u, v0, y0 + 0.07), fr.P3(u, v1, y1 + 0.07), 0.13, 6), fid);
    }
  }
  // Ridge beam spine
  const [, yApex] = profileAt(Math.floor(profSegs / 2));
  LMK.put(matFrame, box(fr, 0, 0, yApex + 0.02, len + 0.35, 0.24, 0.26), fid);
  if (matGlow) {
    LMK.put(matGlow, box(fr, 0, 0, ySpring + 0.12, len - 0.6, 0.14, span * 0.35), fid);
  }
}

/**
 * 3) Functional Louvered MEP & Cooling-Tower Yard (replaces plain dark rooftop boxes).
 *    Concrete equipment pad -> corner stanchions -> horizontal acoustic louver blades -> cooling tower fan cells + ducts.
 */
export function buildLouveredMepYard(LMK, LK, fr, spec, mats, fid = -1) {
  const { box, cyl } = LK;
  const {
    u = 0, v = 0, yRoof = 0,
    w = 16, d = 11, h = 3.8,
    nFans = 3, withDucts = true,
  } = spec;
  const matPad    = mats.pad    || mats.wall;
  const matScreen = mats.screen || mats.metal;
  const matDark   = mats.dark;
  const matPipe   = mats.pipe   || mats.metal;

  // Embedded concrete equipment pad
  LMK.put(matPad, box(fr, u, v, yRoof - 0.12, w + 0.6, 0.32, d + 0.6), fid);
  const y0 = yRoof + 0.20;
  // Recessed dark interior equipment core (inset 0.65 m so louvers read with deep shadow!)
  LMK.put(matDark, box(fr, u, v, y0, w - 1.3, h - 0.55, d - 1.3), fid);

  // Structural corner & intermediate steel screen stanchions
  const hw = w * 0.5, hd = d * 0.5;
  const nU = Math.max(2, Math.round(w / 4.2));
  const nV = Math.max(2, Math.round(d / 4.2));
  for (let i = 0; i <= nU; i++) {
    const du = u - hw + (i / nU) * w;
    for (const sv of [-1, 1]) LMK.put(matScreen, box(fr, du, v + sv * hd, y0, 0.24, h, 0.24), fid);
  }
  for (let j = 1; j < nV; j++) {
    const dv = v - hd + (j / nV) * d;
    for (const su of [-1, 1]) LMK.put(matScreen, box(fr, u + su * hw, dv, y0, 0.24, h, 0.24), fid);
  }

  // Horizontal acoustic louver blades around all 4 sides + top coping rail
  const nBlades = Math.max(4, Math.floor((h - 0.35) / 0.48));
  for (let b = 0; b < nBlades; b++) {
    const by = y0 + 0.30 + b * ((h - 0.45) / nBlades);
    for (const sv of [-1, 1]) LMK.put(matScreen, box(fr, u, v + sv * (hd + 0.04), by, w + 0.12, 0.16, 0.22), fid);
    for (const su of [-1, 1]) LMK.put(matScreen, box(fr, u + su * (hw + 0.04), v, by, 0.22, 0.16, d + 0.12), fid);
  }
  for (const sv of [-1, 1]) LMK.put(matScreen, box(fr, u, v + sv * hd, y0 + h - 0.12, w + 0.36, 0.26, 0.38), fid);
  for (const su of [-1, 1]) LMK.put(matScreen, box(fr, u + su * hw, v, y0 + h - 0.12, 0.38, 0.26, d + 0.36), fid);

  // Cooling tower fan cells inside the louvered screen (clearly visible from aerial/top-down camera!)
  const fanCount = Math.max(1, Math.min(5, nFans));
  const cellSpan = (w - 2.6) / fanCount;
  const fanR = Math.min(1.65, Math.min(cellSpan * 0.38, (d - 2.6) * 0.36));
  for (let k = 0; k < fanCount; k++) {
    const fu = u - (w - 2.6) * 0.5 + (k + 0.5) * cellSpan;
    const [fx, fz] = fr.P(fu, v - d * 0.08);
    // White/galvanized fan shroud cylinder
    LMK.put(matPipe, cyl(fx, fz, y0 + h - 0.72, 0.88, fanR * 1.06, fanR * 0.94, 14), fid);
    // Dark recessed fan plenum + center hub + 4 fan blades
    LMK.put(matDark, cyl(fx, fz, y0 + h - 0.12, 0.16, fanR * 0.86, fanR * 0.86, 14), fid);
    LMK.put(matPipe, cyl(fx, fz, y0 + h - 0.02, 0.22, fanR * 0.22, fanR * 0.18, 8), fid);
    LMK.put(matPipe, box(fr, fu, v - d * 0.08, y0 + h + 0.02, fanR * 1.62, 0.07, 0.22), fid);
    LMK.put(matPipe, box(fr, fu, v - d * 0.08, y0 + h + 0.02, 0.22, 0.07, fanR * 1.62), fid);
  }

  // Rooftop chilled-water header pipes & galvanized AHU supply ducts
  if (withDucts && d >= 5.5) {
    LMK.put(matPipe, box(fr, u, v + d * 0.26, y0 + h - 0.95, w - 2.4, 0.65, 0.95), fid);
    LMK.put(matPipe, box(fr, u - w * 0.22, v + d * 0.10, y0 + h - 0.85, 0.85, 0.55, d * 0.32), fid);
    LMK.put(matPipe, box(fr, u + w * 0.22, v + d * 0.10, y0 + h - 0.85, 0.85, 0.55, d * 0.32), fid);
  }
}

/**
 * 4) BMU (Building Maintenance Unit) Track, Gondola Jib, Service Bulkhead & Aviation Warning Beacons.
 */
export function buildBmuAndRoofSafety(LMK, LK, ring, yRoof, spec, mats, fid = -1) {
  const { frame, box, cyl, safeInset } = LK;
  const {
    inset = 1.8, withCrane = true, withBeacons = true, beaconH = 3.2,
  } = spec;
  const matSteel = mats.steel || mats.metal;
  const matDark  = mats.dark;
  const matBeacon = mats.beacon || null;

  const rOuter = safeInset(ring, inset);
  const rInner = safeInset(ring, inset + 0.72);
  if (rOuter && rOuter.length >= 3) {
    for (const rTrack of [rOuter, rInner].filter(Boolean)) {
      for (let i = 0; i < rTrack.length; i++) {
        const a = rTrack[i], b = rTrack[(i + 1) % rTrack.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < 1.2) continue;
        const fE = frame(a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0]));
        LMK.put(matSteel, box(fE, l * 0.5, 0, yRoof + 0.04, l + 0.12, 0.14, 0.12), fid);
      }
    }
    // Optional parked BMU gondola jib crane anchored directly onto the longest track edge
    if (withCrane) {
      let bestI = 0, bestL = 0;
      for (let i = 0; i < rOuter.length; i++) {
        const a = rOuter[i], b = rOuter[(i + 1) % rOuter.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > bestL) { bestL = l; bestI = i; }
      }
      if (bestL > 5.0) {
        const a = rOuter[bestI], b = rOuter[(bestI + 1) % rOuter.length];
        const fB = frame((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, Math.atan2(b[1] - a[1], b[0] - a[0]));
        LMK.put(matDark,  box(fB, 0, -0.35, yRoof + 0.14, 2.2, 1.35, 1.55), fid);
        LMK.put(matSteel, cyl(...fB.P(0, -0.35), yRoof + 1.45, 1.6, 0.32, 0.26, 8), fid);
        LMK.put(matSteel, tubeBetween(fB.P3(0, -0.35, yRoof + 2.85), fB.P3(4.2, -0.35, yRoof + 4.25), 0.13, 6), fid);
        LMK.put(matDark,  box(fB, -1.35, -0.35, yRoof + 1.55, 0.85, 0.72, 1.2), fid); // counterweight
      }
    }
  }
  // Red aviation obstruction beacons at outermost roof vertices
  if (withBeacons && ring.length >= 3) {
    const step = Math.max(1, Math.floor(ring.length / 4));
    for (let i = 0; i < ring.length; i += step) {
      const p = ring[i];
      LMK.put(matSteel, cyl(p[0], p[1], yRoof - 0.05, beaconH, 0.055, 0.085, 6), fid);
      if (matBeacon) {
        LMK.put(matBeacon, new THREE.SphereGeometry(0.18, 8, 6).translate(p[0], yRoof + beaconH + 0.10, p[1]), fid);
      }
    }
  }
}

/**
 * 5) Sculpted Recessed Organic Lagoon Pool (zero overlapping flat discs!).
 *    Catmull-Rom smooth contour -> beveled travertine coping ring -> recessed mosaic basin -> animated pool water -> optional palm island & curved footbridge.
 */
export function buildRecessedOrganicPool(LMK, LK, ctrlPts, yDeck, spec, mats, fid = -1) {
  const { frame, box, cyl, ext, hollowParapet, offR, safeInset } = LK;
  const {
    samples = 44, copingW = 0.88, copingH = 0.26, basinDepth = 0.95,
    island = null, bridge = null,
  } = spec;
  if (!ctrlPts || ctrlPts.length < 4) return null;

  const v3 = ctrlPts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(v3, true, 'centripetal', 0.5);
  const poolRing = [];
  for (let i = 0; i < samples; i++) {
    const pt = curve.getPoint(i / samples);
    poolRing.push([pt.x, pt.z]);
  }
  // Ensure consistent outward orientation (CCW in XZ)
  let area2 = 0;
  for (let i = 0; i < poolRing.length; i++) {
    const a = poolRing[i], b = poolRing[(i + 1) % poolRing.length];
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  if (area2 < 0) poolRing.reverse();

  const outerCoping = offR(poolRing, copingW) || poolRing;
  const shallowStep = safeInset(poolRing, 1.35);

  // 1) Raised stone basin wall + beveled travertine coping lip (grounded -0.15 m into deck!)
  LMK.put(mats.coping, hollowParapet(outerCoping, yDeck - 0.15, yDeck + copingH, 0.0, copingW + 0.12), fid);
  LMK.put(mats.copingLight || mats.coping, hollowParapet(offR(poolRing, copingW + 0.10) || outerCoping, yDeck + copingH - 0.02, yDeck + copingH + 0.09, 0.0, copingW + 0.22), fid);

  // 2) Recessed submerged mosaic basin floor + shallow lounging step shelf
  const yFloor = yDeck - basinDepth;
  const yWater = yDeck + copingH - 0.14;
  LMK.put(mats.basin, ext([poolRing], yFloor, yFloor + 0.22), fid);
  if (shallowStep && shallowStep.length >= 6) {
    LMK.put(mats.basinLight || mats.basin, hollowParapet(poolRing, yFloor + 0.20, yWater - 0.36, 0.0, 1.25), fid);
  }
  // 3) Animated translucent pool water surface (recessed cleanly 14 cm below coping top!)
  LMK.put(mats.water, ext([poolRing], yWater - 0.08, yWater), fid);

  // 4) Optional in-pool landscaped tropical palm island
  if (island) {
    const { cx, cz, r = 3.2 } = island;
    LMK.put(mats.coping, cyl(cx, cz, yFloor, (yDeck + 0.42) - yFloor, r + 0.42, r + 0.32, 16), fid);
    LMK.put(mats.soil || mats.coping, cyl(cx, cz, yDeck + 0.28, 0.24, r - 0.12, r - 0.12, 16), fid);
  }

  // 5) Optional arched timber pedestrian bridge spanning the lagoon neck
  if (bridge) {
    const { x0, z0, x1, z1, width = 2.6, archRise = 0.72 } = bridge;
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const fBr = frame((x0 + x1) * 0.5, (z0 + z1) * 0.5, Math.atan2(dz, dx));
    const nSeg = 7;
    for (let s = 0; s < nSeg; s++) {
      const f0 = s / nSeg, f1 = (s + 1) / nSeg, fm = (f0 + f1) * 0.5;
      const u = -len * 0.5 + fm * len;
      const archY = yDeck + copingH + 0.08 + Math.sin(fm * Math.PI) * archRise;
      LMK.put(mats.wood, box(fBr, u, 0, archY, len / nSeg + 0.12, 0.18, width), fid);
      // Handrail stanchions + timber top rail along both bridge edges
      for (const sv of [-1, 1]) {
        const vR = sv * (width * 0.46);
        LMK.put(mats.dark || mats.wood, box(fBr, u, vR, archY + 0.16, 0.10, 0.92, 0.10), fid);
        if (s < nSeg - 1) {
          const fm2 = (s + 1.5) / nSeg;
          const u2 = -len * 0.5 + fm2 * len;
          const archY2 = yDeck + copingH + 0.08 + Math.sin(fm2 * Math.PI) * archRise;
          LMK.put(mats.wood, tubeBetween(fBr.P3(u, vR, archY + 1.06), fBr.P3(u2, vR, archY2 + 1.06), 0.055, 5), fid);
        }
      }
    }
    // Bridge abutment footings seated cleanly onto pool deck
    for (const su of [-1, 1]) {
      LMK.put(mats.coping, box(fBr, su * (len * 0.5 + 0.25), 0, yDeck - 0.10, 0.95, copingH + 0.24, width + 0.4), fid);
    }
  }
  return poolRing;
}

/**
 * 6) Sculpted Resort Poolside Furnishing (sun loungers, ribbed parasols, slatted timber pergolas).
 */
export function buildResortPoolDeckFurniture(LMK, LK, fr, spec, mats, fid = -1) {
  const { box, cyl, tris } = LK;
  const { kind = 'loungerPair', u = 0, v = 0, yDeck = 0, w = 5.4, d = 4.2, h = 2.95 } = spec;
  if (kind === 'loungerPair') {
    for (const du of [-0.95, 0.95]) {
      // Teak frame + 4 legs + white cushioned bed + angled reclined backrest
      LMK.put(mats.wood, box(fr, u + du, v, yDeck + 0.26, 0.82, 0.10, 2.05), fid);
      for (const lx of [-0.34, 0.34]) for (const lz of [-0.82, 0.82]) {
        LMK.put(mats.wood, box(fr, u + du + lx, v + lz, yDeck, 0.08, 0.28, 0.08), fid);
      }
      LMK.put(mats.cushion, box(fr, u + du, v + 0.20, yDeck + 0.36, 0.76, 0.11, 1.38), fid);
      // Angled reclined cushion backrest (custom tilted wedge)
      const pA = fr.P3(u + du - 0.37, v - 0.48, yDeck + 0.42);
      const pB = fr.P3(u + du + 0.37, v - 0.48, yDeck + 0.42);
      const pC = fr.P3(u + du + 0.37, v - 1.02, yDeck + 0.84);
      const pD = fr.P3(u + du - 0.37, v - 1.02, yDeck + 0.84);
      LMK.put(mats.cushion, tris([pA, pB, pC, pA, pC, pD]), fid);
    }
    // Side table + weighted parasol base + ribbed octagonal fabric parasol
    LMK.put(mats.wood, box(fr, u, v - 0.15, yDeck, 0.46, 0.42, 0.46), fid);
    const [px, pz] = fr.P(u, v - 0.72);
    LMK.put(mats.stone || mats.dark, cyl(px, pz, yDeck, 0.14, 0.36, 0.32, 8), fid);
    LMK.put(mats.wood, cyl(px, pz, yDeck + 0.12, 2.45, 0.045, 0.055, 6), fid);
    // Ribbed fabric parasol canopy (fluted 8-panel shallow skirt + vented top cap, NOT a steep raw cone)
    const rP = 1.65, yE = yDeck + 2.22, yP = yDeck + 2.66;
    const uPts = [];
    for (let s = 0; s < 8; s++) {
      const a0 = (s / 8) * Math.PI * 2, a1 = ((s + 1) / 8) * Math.PI * 2;
      const e0 = [px + Math.cos(a0) * rP, yE, pz + Math.sin(a0) * rP];
      const e1 = [px + Math.cos(a1) * rP, yE, pz + Math.sin(a1) * rP];
      const top = [px, yP, pz];
      uPts.push(e0, e1, top);
      LMK.put(mats.wood, tubeBetween([px, yDeck + 2.48, pz], e0, 0.025, 4), fid);
    }
    LMK.put(mats.canopy || mats.cushion, tris(uPts), fid);
    LMK.put(mats.canopy || mats.cushion, cyl(px, pz, yP - 0.04, 0.12, 0.42, 0.08, 8), fid);
    return;
  }
  if (kind === 'pergola') {
    // Raised teak deck pad + 4 timber posts on stone pedestals + header beams + parallel slatted shade rafters
    LMK.put(mats.wood, box(fr, u, v, yDeck - 0.06, w + 0.4, 0.24, d + 0.4), fid);
    const hw = w * 0.45, hd = d * 0.45;
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      LMK.put(mats.stone || mats.dark, box(fr, u + su * hw, v + sv * hd, yDeck + 0.16, 0.36, 0.30, 0.36), fid);
      LMK.put(mats.wood, box(fr, u + su * hw, v + sv * hd, yDeck + 0.44, 0.20, h - 0.44, 0.20), fid);
    }
    for (const sv of [-1, 1]) LMK.put(mats.wood, box(fr, u, v + sv * hd, yDeck + h - 0.18, w + 0.55, 0.24, 0.18), fid);
    for (const su of [-1, 1]) LMK.put(mats.wood, box(fr, u + su * hw, v, yDeck + h - 0.06, 0.18, 0.22, d + 0.55), fid);
    const nSlats = Math.max(6, Math.round(w / 0.48));
    for (let i = 0; i <= nSlats; i++) {
      const du = u - w * 0.48 + (i / nSlats) * (w * 0.96);
      LMK.put(mats.wood, box(fr, du, v, yDeck + h + 0.08, 0.10, 0.16, d + 0.35), fid);
    }
  }
}

/**
 * 7) Regulation Fenced Acrylic Tennis Court (emerald apron, cobalt court, crisp lines, wire-mesh fence, 4 floodlight poles, benches).
 */
export function buildFencedTennisCourt(LMK, LK, fr, yDeck, spec, mats, fid = -1) {
  const { box, cyl } = LK;
  const { u = 0, v = 0, apronW = 17.5, apronL = 33.5, fenceH = 3.55, withLights = true } = spec;
  const cW = 10.97, cL = 23.77; // ITF doubles regulation!
  const y0 = yDeck;
  // Acrylic outer apron & inner court surface (embedded cleanly onto deck)
  LMK.put(mats.apron, box(fr, u, v, y0 - 0.04, apronW, 0.16, apronL), fid);
  LMK.put(mats.court, box(fr, u, v, y0 + 0.10, cW, 0.06, cL), fid);
  const yL = y0 + 0.155;
  // Regulation white lines: baselines, doubles sidelines, singles sidelines, service lines & center service line
  for (const sv of [-1, 1]) LMK.put(mats.line, box(fr, u, v + sv * (cL * 0.5), yL, cW + 0.14, 0.03, 0.14), fid);
  for (const su of [-1, 1]) LMK.put(mats.line, box(fr, u + su * (cW * 0.5), v, yL, 0.14, 0.03, cL), fid);
  for (const su of [-1, 1]) LMK.put(mats.line, box(fr, u + su * 4.11, v, yL, 0.12, 0.03, cL), fid);
  for (const sv of [-1, 1]) LMK.put(mats.line, box(fr, u, v + sv * 6.40, yL, 8.23, 0.03, 0.12), fid);
  LMK.put(mats.line, box(fr, u, v, yL, 0.12, 0.03, 12.80), fid);

  // Center net posts, translucent mesh net & crisp white headline tape
  for (const su of [-1, 1]) LMK.put(mats.post, cyl(...fr.P(u + su * (cW * 0.5 + 0.90), v), y0 + 0.10, 1.12, 0.065, 0.065, 8), fid);
  LMK.put(mats.mesh || mats.post, box(fr, u, v, y0 + 0.16, cW + 1.7, 0.88, 0.06), fid);
  LMK.put(mats.line, box(fr, u, v, y0 + 1.02, cW + 1.8, 0.11, 0.09), fid);

  // Perimeter 3.55 m steel fence posts, horizontal rails & translucent chain-link fence panels
  const hw = apronW * 0.5 - 0.15, hl = apronL * 0.5 - 0.15;
  const nLong = 7, nShort = 4;
  for (let i = 0; i <= nLong; i++) {
    const dv = v - hl + (i / nLong) * (hl * 2);
    for (const su of [-1, 1]) LMK.put(mats.post, box(fr, u + su * hw, dv, y0 + 0.08, 0.12, fenceH, 0.12), fid);
  }
  for (let j = 1; j < nShort; j++) {
    const du = u - hw + (j / nShort) * (hw * 2);
    for (const sv of [-1, 1]) LMK.put(mats.post, box(fr, du, v + sv * hl, y0 + 0.08, 0.12, fenceH, 0.12), fid);
  }
  for (const ry of [y0 + 0.18, y0 + fenceH * 0.52, y0 + fenceH + 0.02]) {
    for (const su of [-1, 1]) LMK.put(mats.post, box(fr, u + su * hw, v, ry, 0.08, 0.08, hl * 2 + 0.12), fid);
    for (const sv of [-1, 1]) LMK.put(mats.post, box(fr, u, v + sv * hl, ry, hw * 2 + 0.12, 0.08, 0.08), fid);
  }
  if (mats.mesh) {
    for (const su of [-1, 1]) LMK.put(mats.mesh, box(fr, u + su * hw, v, y0 + 0.20, 0.04, fenceH - 0.22, hl * 2 - 0.1), fid);
    for (const sv of [-1, 1]) LMK.put(mats.mesh, box(fr, u, v + sv * hl, y0 + 0.20, hw * 2 - 0.1, fenceH - 0.22, 0.04), fid);
  }
  // 4 corner twin-head floodlight poles + player bench
  if (withLights) {
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      const lx = u + su * (hw + 0.18), lv = v + sv * (hl * 0.62);
      const [wx, wz] = fr.P(lx, lv);
      LMK.put(mats.post, cyl(wx, wz, y0 + 0.08, 7.6, 0.10, 0.14, 8), fid);
      LMK.put(mats.post, box(fr, lx - su * 0.35, lv, y0 + 7.55, 0.95, 0.12, 0.90), fid);
      if (mats.light) {
        LMK.put(mats.light, box(fr, lx - su * 0.65, lv - 0.28, y0 + 7.42, 0.42, 0.22, 0.32), fid);
        LMK.put(mats.light, box(fr, lx - su * 0.65, lv + 0.28, y0 + 7.42, 0.42, 0.22, 0.32), fid);
      }
    }
  }
  // Player resting bench alongside net
  LMK.put(mats.wood || mats.post, box(fr, u + hw - 1.15, v + 2.8, y0 + 0.48, 0.65, 0.10, 2.8), fid);
  LMK.put(mats.post, box(fr, u + hw - 1.15, v + 1.8, y0 + 0.10, 0.55, 0.40, 0.12), fid);
  LMK.put(mats.post, box(fr, u + hw - 1.15, v + 3.8, y0 + 0.10, 0.55, 0.40, 0.12), fid);
}

/**
 * 8) Balinese / Tropical Resort Pavilion (stone plinth, timber columns, warm glazed lounge, 2-tier overhanging mitered terracotta hip roof).
 */
export function buildBalineseResortPavilion(LMK, LK, fr, yDeck, spec, mats, fid = -1) {
  const { box } = LK;
  const { u = 0, v = 0, w = 12.0, d = 9.5, wallH = 3.8, roofH = 2.85, eaveOver = 1.35 } = spec;
  // Grounded stone plinth (-0.15 m embed)
  LMK.put(mats.plinth, box(fr, u, v, yDeck - 0.15, w + 1.1, 0.52, d + 1.1), fid);
  const y0 = yDeck + 0.36;
  // Recessed warm glazed / louvered clubhouse core
  LMK.put(mats.glass, box(fr, u, v, y0, w - 1.4, wallH - 0.2, d - 1.4), fid);
  // Perimeter stone-based timber columns & upper ring beams
  const hw = w * 0.5 - 0.25, hd = d * 0.5 - 0.25;
  const nU = Math.max(2, Math.round(w / 3.4));
  const nV = Math.max(2, Math.round(d / 3.4));
  for (let i = 0; i <= nU; i++) {
    const du = u - hw + (i / nU) * (hw * 2);
    for (const sv of [-1, 1]) {
      LMK.put(mats.plinth, box(fr, du, v + sv * hd, y0, 0.44, 0.48, 0.44), fid);
      LMK.put(mats.wood,   box(fr, du, v + sv * hd, y0 + 0.46, 0.26, wallH - 0.46, 0.26), fid);
    }
  }
  for (let j = 1; j < nV; j++) {
    const dv = v - hd + (j / nV) * (hd * 2);
    for (const su of [-1, 1]) {
      LMK.put(mats.plinth, box(fr, u + su * hw, dv, y0, 0.44, 0.48, 0.44), fid);
      LMK.put(mats.wood,   box(fr, u + su * hw, dv, y0 + 0.46, 0.26, wallH - 0.46, 0.26), fid);
    }
  }
  // Eave timber ring beam & warm soffit ceiling
  LMK.put(mats.wood, box(fr, u, v, y0 + wallH - 0.24, w + eaveOver * 1.4, 0.28, d + eaveOver * 1.4), fid);
  // Two-tier overhanging mitered terracotta hipped roof (lower sweeping hip + upper clerestory tier!)
  putProfiledHipRoof(LMK, LK, {
    roof: mats.tile, fascia: mats.wood, ridge: mats.ridge || mats.wood,
  }, fr, u - w * 0.5, u + w * 0.5, v - d * 0.5, v + d * 0.5, y0 + wallH, roofH * 0.65, fid, {
    overhang: eaveOver, fasciaH: 0.24,
  });
  // Clerestory lantern neck + upper crown hip roof
  const yMid = y0 + wallH + roofH * 0.52;
  LMK.put(mats.wood, box(fr, u, v, yMid - 0.12, w * 0.48, 0.72, d * 0.48), fid);
  putProfiledHipRoof(LMK, LK, {
    roof: mats.tile, fascia: mats.wood, ridge: mats.ridge || mats.wood,
  }, fr, u - w * 0.26, u + w * 0.26, v - d * 0.26, v + d * 0.26, yMid + 0.52, roofH * 0.52, fid, {
    overhang: 0.65, fasciaH: 0.18,
  });
}

/**
 * 9) Cantilevered Open Architectural Pergola / Trellis Tower Crown (e.g. Keraton at The Plaza).
 *    Perimeter columns rising from roof deck -> overhanging structural ring beam -> parallel primary beams & louver trellis fins.
 */
export function buildOpenPergolaCrown(LMK, LK, fr, spec, mats, fid = -1) {
  const { box } = LK;
  const {
    u = 0, v = 0, yDeck = 0,
    w = 34, d = 24, colH = 5.4, overhang = 2.6,
    bays = 2, louverStep = 1.65,
  } = spec;
  const matFrame = mats.frame;
  const matFin   = mats.fin || mats.frame;
  const matGlow  = mats.glow || null;

  const yTop = yDeck + colH;
  const hw = w * 0.5, hd = d * 0.5;
  // Perimeter structural corner & intermediate columns anchored (-0.20 m into roof slab)
  const nU = Math.max(2, Math.round(w / 7.5));
  const nV = Math.max(2, Math.round(d / 7.5));
  for (let i = 0; i <= nU; i++) {
    const du = u - hw + (i / nU) * w;
    for (const sv of [-1, 1]) LMK.put(matFrame, box(fr, du, v + sv * hd, yDeck - 0.20, 0.85, colH + 0.25, 0.85), fid);
  }
  for (let j = 1; j < nV; j++) {
    const dv = v - hd + (j / nV) * d;
    for (const su of [-1, 1]) LMK.put(matFrame, box(fr, u + su * hw, dv, yDeck - 0.20, 0.85, colH + 0.25, 0.85), fid);
  }

  // Wide cantilevered open rectangular ring frame (overhangs beyond column line!)
  const ow = w + overhang * 2, od = d + overhang * 2;
  const beamW = 1.65, beamH = 1.15;
  for (const sv of [-1, 1]) LMK.put(matFrame, box(fr, u, v + sv * (od * 0.5 - beamW * 0.5), yTop, ow, beamH, beamW), fid);
  for (const su of [-1, 1]) LMK.put(matFrame, box(fr, u + su * (ow * 0.5 - beamW * 0.5), v, yTop, beamW, beamH, od - beamW * 2), fid);
  // Central spine divider beam(s) creating crisp twin/multi-bay trellis layout visible from overhead satellite!
  for (let b = 1; b < bays; b++) {
    const dv = v - (od * 0.5 - beamW) + (b / bays) * (od - beamW * 2);
    LMK.put(matFrame, box(fr, u, dv, yTop + 0.05, ow - beamW * 2, beamH * 0.92, 1.15), fid);
  }
  // Parallel shading louver fins across the open trellis bays
  const innerL = od - beamW * 2;
  const nFins = Math.max(5, Math.floor((ow - beamW * 2) / louverStep));
  for (let k = 1; k < nFins; k++) {
    const du = u - (ow * 0.5 - beamW) + (k / nFins) * (ow - beamW * 2);
    LMK.put(matFin, box(fr, du, v, yTop + 0.18, 0.34, beamH * 0.68, innerL), fid);
  }
  // Warm underside architectural crown lighting cove
  if (matGlow) {
    for (const sv of [-1, 1]) LMK.put(matGlow, box(fr, u, v + sv * (od * 0.5 - 0.45), yTop - 0.06, ow - 0.8, 0.16, 0.26), fid);
    for (const su of [-1, 1]) LMK.put(matGlow, box(fr, u + su * (ow * 0.5 - 0.45), v, yTop - 0.06, 0.26, 0.16, od - 0.8), fid);
  }
}


