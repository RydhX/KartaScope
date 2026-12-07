import * as THREE from 'three';
import {
  PLINTH_EMBED_Y,
  localBox,
  localCyl,
  tubeBetween,
  strutBetween,
  mergeParts,
} from '../arch/tectonic-kernel.js';
import { paintGeoLinear } from '../arch/material-roles.js';

/**
 * Architectural & Streetscape 3D Primitive Library for JakSim Procedural Buildings.
 * Every unit geometry is normalized, non-indexed with exact linear vertex colors (no uv attribute)
 * so it merges cleanly into facade-modules.js / place-streamer.js packed cell buffers.
 *
 * Coordinate convention:
 *   - Origin at base (y = 0), +x along facade wall, +y up, +z outward from wall.
 *   - Ground-mounted plinths/posts extend cleanly to y = PLINTH_EMBED_Y (-0.15 m).
 *   - All local rotations occur BEFORE translation via `localBox`/`localCyl`, and diagonal
 *     braces/tie-rods are built point-to-point via `tubeBetween`/`strutBetween`.
 *   - Ground/rooftop freestanding props (ROOF_UNITS) are centered at (x = 0, z = 0).
 */

const bx = (w, h, d, x = 0, y = 0, z = 0) => localBox(w, h, d, x, y, z);
const cyl = (rt, rb, h, seg = 6, x = 0, y = 0, z = 0) => localCyl(rt, rb, h, seg, x, y, z);
const paint = (g, rgb) => paintGeoLinear(g, rgb);
const white = g => paintGeoLinear(g, [1, 1, 1]);
const mgWhite = parts => paintGeoLinear(mergeParts(parts), [1, 1, 1]);
const mgRaw = parts => mergeParts(parts);

/** Build right-slanted wedge prism (centered X/Z, y in [0..1], high at -z, 0 at +z). */
function makeWedgeGeo() {
  const sh = new THREE.Shape();
  sh.moveTo(-0.5, 0);
  sh.lineTo(0.5, 0);
  sh.lineTo(-0.5, 1);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false });
  g.rotateY(-Math.PI / 2);
  g.translate(0.5, 0, 0);
  g.deleteAttribute('uv');
  return white(g.index ? g.toNonIndexed() : g);
}

/** Build symmetric crisp gable triangular prism (x in [-0.5..0.5], y in [0..1], z in [0..1]). */
function makeGableGeo() {
  const sh = new THREE.Shape();
  sh.moveTo(-0.5, 0);
  sh.lineTo(0.5, 0);
  sh.lineTo(0, 1);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false });
  g.deleteAttribute('uv');
  return white(g.index ? g.toNonIndexed() : g);
}

/** Build a single lightweight parked scooter (Beat/Vario/NMAX silhouette, slim diorama geometry). */
function makeScooterParts(ox, oz, rotY, bodyCol) {
  const parts = [];
  const place = g => {
    if (rotY) g.rotateY(rotY);
    if (ox || oz) g.translate(ox, 0, oz);
    return g;
  };
  const TIRE = [0.11, 0.12, 0.13], SEAT = [0.16, 0.16, 0.18];
  // Front & rear tires (rotate around local origin FIRST, translate SECOND)
  parts.push(
    place(localCyl(0.24, 0.24, 0.11, 5, 0, 0.24, 0.56, 0, 0, Math.PI / 2, TIRE)),
    place(localCyl(0.24, 0.24, 0.11, 5, 0, 0.24, -0.52, 0, 0, Math.PI / 2, TIRE)),
  );
  // Front leg-shield + fairing (local X rake BEFORE translation!)
  parts.push(place(localBox(0.36, 0.64, 0.18, 0, 0.58, 0.42, -0.18, 0, 0, bodyCol)));
  // Rear body deck + seat + handlebar head
  parts.push(place(localBox(0.38, 0.36, 0.86, 0, 0.52, -0.22, 0, 0, 0, bodyCol)));
  parts.push(place(localBox(0.30, 0.14, 0.68, 0, 0.74, -0.26, 0, 0, 0, SEAT)));
  parts.push(place(localBox(0.62, 0.09, 0.14, 0, 0.96, 0.40, 0, 0, 0, SEAT)));
  return parts;
}

export function createExtraArchGeometries() {
  const DARK = [0.16, 0.17, 0.19];
  const METAL = [0.58, 0.61, 0.65];
  const WHITE = [0.94, 0.94, 0.92];
  const WOOD = [0.56, 0.39, 0.23];
  const LEAF = [0.20, 0.46, 0.20];
  const LEAF_HI = [0.28, 0.56, 0.24];
  const EMB = PLINTH_EMBED_Y; // -0.15 m

  /* 1) winShop: Tectonic recessed retail storefront glazing behind deep outer jambs, overhanging lintel drip-cap, sill ledge, mullions & transom */
  const winShop = mgRaw([
    // Recessed glass pane set back inside structural jamb depth (reads clearly even in untextured clay!)
    white((() => { const g = new THREE.PlaneGeometry(0.96, 0.92); g.translate(0, 0.49, 0.032); g.deleteAttribute('uv'); return g.toNonIndexed(); })()),
    // Deep tectonic perimeter frame: overhanging lintel drip-cap, recessed side jambs, kick-plate sill, mullions & transom
    paint(mergeParts([
      bx(1.06, 0.075, 0.18, 0, 0.968, 0.088),     // overhanging top lintel drip-cap
      bx(1.06, 0.070, 0.16, 0, 0.035, 0.080),     // grounded stone/metal sill ledge
      bx(0.060, 0.94, 0.14, -0.485, 0.5, 0.070),  // left structural jamb
      bx(0.060, 0.94, 0.14,  0.485, 0.5, 0.070),  // right structural jamb
      bx(0.038, 0.90, 0.075, -0.165, 0.5, 0.066), // left mullion
      bx(0.038, 0.90, 0.075,  0.165, 0.5, 0.066), // right mullion
      bx(0.94, 0.042, 0.080, 0, 0.74, 0.068),     // horizontal transom rail
    ]), [0.18, 0.20, 0.23]),
  ]);

  /* 2) floodArm: Pair of bent gooseneck fascia floodlight arms (Indomaret / ruko classic, slim!) */
  const floodArm = mgRaw([
    ...[-0.28, 0.28].flatMap(ox => [
      paint(bx(0.03, 0.03, 0.52, ox, 0.06, 0.26), METAL),
      paint(bx(0.16, 0.055, 0.12, ox, 0.045, 0.52), DARK),
      white(bx(0.12, 0.02, 0.08, ox, 0.018, 0.52)),
    ]),
  ]);

  /* 3) banner: Hanging promo banner / vertical roll-up banner (taut frame + vinyl body) */
  const banner = mgRaw([
    white(bx(0.96, 0.92, 0.025, 0, 0.5, 0.02)),
    paint(bx(1.0, 0.04, 0.04, 0, 0.98, 0.02), METAL),
    paint(bx(1.0, 0.035, 0.04, 0, 0.02, 0.02), METAL),
  ]);

  /* 4) lollipop: Freestanding circular pole sign + BUKA 24 JAM sub-plate (grounded plinth -> -0.15 m!) */
  const lollipop = mgRaw([
    paint(cyl(0.05, 0.06, 2.35, 5, 0, 1.175, 0), [0.34, 0.24, 0.19]),
    paint(bx(0.34, 0.08 - EMB, 0.34, 0, (0.08 + EMB) * 0.5, 0), DARK),
    localCyl(0.44, 0.44, 0.11, 8, 0, 2.75, 0, Math.PI / 2, 0, 0, WHITE),
    white(bx(0.84, 0.32, 0.09, 0, 2.10, 0)),
    localCyl(0.20, 0.20, 0.14, 6, 0, 2.75, 0, Math.PI / 2, 0, 0, [1, 1, 1]),
  ]);

  /* 5) cubeSign: Freestanding glowing cube lightbox on thin steel pole (grounded plinth -> -0.15 m!) */
  const cubeSign = mgRaw([
    paint(cyl(0.045, 0.055, 2.20, 7, 0, 1.10, 0), DARK),
    paint(bx(0.30, 0.08 - EMB, 0.30, 0, (0.08 + EMB) * 0.5, 0), DARK),
    white(bx(0.62, 0.62, 0.62, 0, 2.50, 0)),
    paint(bx(0.65, 0.04, 0.65, 0, 2.19, 0), DARK),
  ]);

  /* 6) pylon: Grounded stepped architectural monument totem (stone foot embedded to -0.15 m!) */
  const pylon = mgRaw([
    paint(bx(1.02, 0.09 - EMB, 0.46, 0, (0.09 + EMB) * 0.5, 0), [0.30, 0.31, 0.33]), // lower stone foot (-0.15..0.09)
    paint(bx(0.90, 0.09, 0.38, 0, 0.135, 0), [0.22, 0.23, 0.25]),                     // upper stepped plinth
    paint(bx(0.74, 0.56, 0.22, 0, 0.46, 0), DARK),                                    // recessed lower trunk
    white(bx(0.76, 0.32, 0.24, 0, 0.80, 0)),                                          // recessed backlit brand panel
    paint(bx(0.075, 0.86, 0.29, -0.41, 0.55, 0), METAL),                              // left vertical structural frame rail
    paint(bx(0.075, 0.86, 0.29,  0.41, 0.55, 0), METAL),                              // right vertical structural frame rail
    paint(bx(0.92, 0.055, 0.33, 0, 0.995, 0), METAL),                                 // beveled top coping cap
  ]);

  /* 7) driveThru: Overhead clearance gantry beam + hanging yellow height pipe (footing embedded to -0.15 m!) */
  const driveThru = mgRaw([
    paint(bx(0.28, 1.0, 0.28, -0.48, 0.5, 0), DARK),
    paint(bx(0.38, 0.10 - EMB, 0.38, -0.48, (0.10 + EMB) * 0.5, 0), [0.35, 0.36, 0.38]),
    white(bx(1.06, 0.16, 0.22, 0.04, 0.92, 0)),                     // bold red/brand overhead beam
    paint(bx(0.84, 0.05, 0.06, 0.08, 0.78, 0), [0.96, 0.80, 0.12]), // hanging yellow clearance bar
    paint(bx(0.02, 0.12, 0.02, -0.22, 0.84, 0), METAL),
    paint(bx(0.02, 0.12, 0.02, 0.38, 0.84, 0), METAL),
  ]);

  /* 8) boomGate: Modern apartment security kiosk + red-white parking barrier arm (grounded bases -> -0.15 m!) */
  const boomGate = mgRaw([
    // Guard kiosk + embedded concrete base plinth
    paint(bx(1.24, 0.14 - EMB, 1.24, -1.65, (0.14 + EMB) * 0.5, 0), [0.46, 0.47, 0.48]),
    paint(bx(1.15, 2.25, 1.15, -1.65, 1.125, 0), [0.26, 0.28, 0.31]),
    paint(bx(1.42, 0.12, 1.42, -1.65, 2.30, 0), [0.85, 0.83, 0.78]),
    paint(bx(1.19, 0.95, 1.19, -1.65, 1.55, 0), [0.10, 0.16, 0.22]), // dark wrap glass
    // Barrier housing post embedded to -0.15 m
    paint(bx(0.38, 0.10 - EMB, 0.38, -0.75, (0.10 + EMB) * 0.5, 0), [0.46, 0.47, 0.48]),
    white(bx(0.30, 0.98, 0.30, -0.75, 0.49, 0)),
    // Red-white barrier arm
    paint(bx(0.75, 0.07, 0.05, -0.22, 0.84, 0), [0.88, 0.16, 0.16]),
    paint(bx(0.75, 0.07, 0.05, 0.53, 0.84, 0), WHITE),
    paint(bx(0.75, 0.07, 0.05, 1.28, 0.84, 0), [0.88, 0.16, 0.16]),
    paint(bx(0.65, 0.07, 0.05, 1.98, 0.84, 0), WHITE),
  ]);

  /* 9) cart: UMKM gerobak/veranda food booth + 2 blue Aqua 5-gallon water jugs (local roof pitch BEFORE translate!) */
  const cartRoof = localBox(1.52, 0.06, 0.96, 0, 1.88, 0, 0.14, 0, 0, [1, 1, 1]);
  const cart = mgRaw([
    paint(bx(1.30, 0.88, 0.68, 0, 0.54, 0), [0.58, 0.42, 0.26]),
    paint(bx(1.18, 0.52, 0.56, 0, 1.24, 0), [0.86, 0.90, 0.92]),
    paint(bx(0.06, 0.96, 0.62, -0.60, 1.40, 0), DARK),
    paint(bx(0.06, 0.96, 0.62, 0.60, 1.40, 0), DARK),
    cartRoof,
    localCyl(0.24, 0.24, 0.06, 5, -0.68, 0.26, 0, 0, 0, Math.PI / 2, DARK),
    localCyl(0.24, 0.24, 0.06, 5,  0.68, 0.26, 0, 0, 0, Math.PI / 2, DARK),
    paint(cyl(0.13, 0.14, 0.42, 5, 0.92, 0.21, 0.14), [0.16, 0.54, 0.86]),
    paint(cyl(0.13, 0.14, 0.42, 5, 0.94, 0.21, -0.18), [0.16, 0.54, 0.86]),
  ]);

  /* 10) bin: Indonesian wheeled municipal trash bin (blue/yellow body + contrasting yellow/dark lid) */
  const bin = mgRaw([
    white(bx(0.46, 0.78, 0.44, 0, 0.44, 0)),
    paint(bx(0.50, 0.11, 0.48, 0, 0.87, 0), [0.95, 0.78, 0.12]),
  ]);

  /* 11) motoPark: Cluster of 2 angled parked scooters (Indomaret / Janji Jiwa / Warteg forecourt!) */
  const motoPark = mgRaw([
    ...makeScooterParts(-0.46, 0.04, 0.22, [0.22, 0.24, 0.28]),
    ...makeScooterParts(0.44, -0.04, -0.16, [0.76, 0.22, 0.20]),
  ]);

  /* 12) umbrella: Outdoor cafe/QSR octagonal patio umbrella + small bistro table underneath */
  const umbCap = cyl(0.06, 1.15, 0.36, 6, 0, 2.28, 0);
  const umbrella = mgRaw([
    white(umbCap),
    paint(cyl(0.032, 0.038, 2.25, 5, 0, 1.125, 0), METAL),
    paint(cyl(0.42, 0.42, 0.05, 6, 0, 0.74, 0), WOOD),
  ]);

  /* 13) bistro: Round cafe table + 2 chairs (slim pedestal chairs -> 2.3x fewer tris!) */
  const bistro = mgRaw([
    paint(cyl(0.36, 0.36, 0.05, 6, 0, 0.74, 0), WOOD),
    paint(cyl(0.04, 0.05, 0.72, 5, 0, 0.36, 0), DARK),
    ...[-0.56, 0.56].flatMap(sx => [
      white(bx(0.38, 0.06, 0.38, sx, 0.45, 0)),
      white(bx(0.05, 0.38, 0.38, sx + Math.sign(sx) * 0.17, 0.66, 0)),
      paint(bx(0.32, 0.42, 0.05, sx, 0.21, -0.14), DARK),
      paint(bx(0.32, 0.42, 0.05, sx, 0.21, 0.14), DARK),
    ]),
  ]);

  /* 14) aframe: Real triangular A-frame sidewalk menu board (rotate local BEFORE translate -> clean apex meeting!) */
  const aframe = mgRaw([
    localBox(0.54, 0.96, 0.04, 0, 0.47,  0.106, -0.22, 0, 0, DARK),
    localBox(0.54, 0.96, 0.04, 0, 0.47, -0.106,  0.22, 0, 0, DARK),
    localBox(0.56, 0.04, 0.06, 0, 0.94,  0.000,  0.00, 0, 0, DARK),          // top hinge bar closing apex
    localBox(0.44, 0.64, 0.03, 0, 0.514, 0.121, -0.22, 0, 0, [1, 1, 1]),     // menu poster flush on front board
  ]);

  /* 15) cone: Iconic orange Indonesian parking traffic cone with reflective white stripe */
  const cone = mgRaw([
    paint(bx(0.34, 0.04, 0.34, 0, 0.02, 0), [0.16, 0.16, 0.18]),
    paint(cyl(0.05, 0.15, 0.62, 7, 0, 0.35, 0), [0.95, 0.36, 0.08]),
    paint(cyl(0.085, 0.105, 0.13, 7, 0, 0.44, 0), WHITE),
  ]);

  /* 16) trellis: Open architectural steel pergola / cantilevered shade louvers (Cosmo Terrace / Menteng Park!) */
  const trellisParts = [
    bx(1.0, 1.0, 0.08, 0, 0.5, 0.04),
    bx(1.0, 1.0, 0.08, 0, 0.5, 0.96),
    bx(0.05, 1.0, 1.0, -0.475, 0.5, 0.5),
    bx(0.05, 1.0, 1.0, 0.475, 0.5, 0.5),
  ];
  for (let i = 1; i <= 5; i++) {
    trellisParts.push(bx(0.96, 0.72, 0.035, 0, 0.5, i / 6));
  }
  const trellis = mgWhite(trellisParts);

  /* 17) wedge & gable: Slanted mechanical/glass crowns (Casa Domaine / Green Central) & twin gables (Ruko Modern 2026) */
  const wedge = makeWedgeGeo();
  const gable = makeGableGeo();

  /* 18) palmPot: Square stone planter box + radiating arched tropical palm fronds (exact point-to-point fronds from trunk!) */
  const palmParts = [
    paint(bx(0.92, 0.52, 0.92, 0, 0.26, 0), [0.42, 0.41, 0.39]),
    paint(bx(0.84, 0.08, 0.84, 0, 0.52, 0), [0.22, 0.19, 0.16]), // soil
    paint(cyl(0.07, 0.11, 0.95, 6, 0, 0.95, 0), [0.44, 0.36, 0.26]), // trunk
  ];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const col = k % 2 ? LEAF : LEAF_HI;
    const midR = 0.48, tipR = 0.92;
    const midY = 1.56 + (k % 2) * 0.10;
    const tipY = 1.24 + (k % 2) * 0.08;
    // Two-segment arched frond originating cleanly inside trunk crown (0, 1.38, 0)
    palmParts.push(
      strutBetween([0, 1.38, 0], [sa * midR, midY, ca * midR], 0.24, 0.045, col),
      strutBetween([sa * midR, midY, ca * midR], [sa * tipR, tipY, ca * tipR], 0.18, 0.038, col),
    );
  }
  const palmPot = mgRaw(palmParts);

  /* 19) flagPole: Tall brushed-steel Indonesian Merah-Putih flagpole (Thamrin Residence courtyard!) */
  const flagPole = mgRaw([
    paint(cyl(0.008, 0.014, 1.0, 6, 0, 0.5, 0), [0.76, 0.78, 0.82]),
    paint(bx(0.06, 0.04, 0.06, 0, 0.02, 0), DARK),
    // Merah-Putih flag near top (scaled by pole height ~10m -> ~2.0m x 1.3m flag)
    paint(bx(0.21, 0.065, 0.008, 0.11, 0.935, 0), [0.86, 0.12, 0.14]),
    paint(bx(0.21, 0.065, 0.008, 0.11, 0.870, 0), [0.96, 0.96, 0.94]),
  ]);

  /* 20) parkedCar: Compact Jakarta MPV/city hatchback (slim crisp diorama geometry, 2.3x fewer tris!) */
  const GLASS_C = [0.10, 0.15, 0.20];
  const TIRE_C = [0.11, 0.12, 0.13];
  const LAMP_F = [0.96, 0.94, 0.84], LAMP_R = [0.82, 0.12, 0.12];
  const parkedCar = mgRaw([
    white(bx(1.68, 0.54, 3.92, 0, 0.56, 0)),
    white(bx(1.46, 0.50, 2.08, 0, 1.08, -0.18)),
    paint(bx(1.52, 0.36, 2.12, 0, 1.04, -0.18), GLASS_C),
    paint(bx(1.70, 0.18, 3.96, 0, 0.34, 0), DARK),
    paint(bx(1.48, 0.14, 0.05, 0, 0.62, 1.96), LAMP_F),
    paint(bx(1.48, 0.14, 0.05, 0, 0.66, -1.96), LAMP_R),
    ...[-0.80, 0.80].flatMap(wx => [-1.22, 1.24].map(wz =>
      localCyl(0.28, 0.28, 0.18, 5, wx, 0.28, wz, 0, 0, Math.PI / 2, TIRE_C)
    )),
  ]);

  /* 21) motoSingle: Single parked Beat/Vario scooter (tight kampung lanes & individual bay slots!) */
  const motoSingle = mgRaw(makeScooterParts(0, 0, 0, [0.95, 0.95, 0.95]));

  /* 22) atmBooth: Climate-controlled glass ATM vestibule (grounded base plinth -> -0.15 m!) */
  const atmBooth = mgRaw([
    paint(bx(2.15, 0.12 - EMB, 1.50, 0, (0.12 + EMB) * 0.5, 0.75), [0.58, 0.58, 0.56]),
    paint(bx(2.10, 2.38, 0.12, 0, 1.31, 0.06), [0.84, 0.86, 0.88]),
    paint(bx(1.96, 1.96, 1.32, 0, 1.12, 0.76), [0.22, 0.34, 0.44]),
    paint(bx(1.42, 1.42, 0.46, 0, 0.84, 0.42), [0.24, 0.26, 0.30]),
    paint(bx(1.16, 0.32, 0.05, 0, 1.24, 0.66), [0.65, 0.92, 1.00]),
    white(bx(2.22, 0.46, 1.58, 0, 2.66, 0.76)),
  ]);

  /* 23) pharmCross: Projecting 3D illuminated green pharmacy cross (Apotek K-24 / Kimia Farma!) */
  const pharmCross = mgRaw([
    paint(bx(0.08, 0.40, 0.36, 0, 0.50, 0.14), METAL),
    paint(bx(0.14, 0.86, 0.86, 0, 0.50, 0.72), WHITE),
    white(bx(0.18, 0.66, 0.24, 0, 0.50, 0.72)),
    white(bx(0.18, 0.24, 0.66, 0, 0.50, 0.72)),
  ]);

  /* 24) aquaLpgStack: Stacked 19L blue Aqua water gallons + green 3kg LPG melon cylinders (slim 5-seg!) */
  const AQUA_B = [0.16, 0.56, 0.88], LPG_G = [0.22, 0.68, 0.28];
  const aquaLpgStack = mgRaw([
    paint(bx(1.18, 0.05, 0.54, 0, 0.03, 0), DARK),
    paint(bx(1.18, 0.04, 0.54, 0, 0.54, 0), DARK),
    paint(bx(0.05, 1.04, 0.52, -0.56, 0.52, 0), DARK),
    paint(bx(0.05, 1.04, 0.52, 0.56, 0.52, 0), DARK),
    ...[-0.36, 0, 0.36].map(gx => paint(cyl(0.13, 0.14, 0.36, 5, gx, 0.23, 0), LPG_G)),
    ...[-0.36, 0, 0.36].map(ax => paint(cyl(0.13, 0.14, 0.44, 5, ax, 0.78, 0), AQUA_B)),
  ]);

  /* 25) crateRack: Stacked delivery crates + retail promotional stand */
  const crateRack = mgRaw([
    white(bx(0.56, 0.62, 0.42, -0.31, 0.31, 0)),
    paint(bx(0.56, 0.32, 0.42, 0.32, 0.16, -0.02), [0.14, 0.42, 0.74]),
    paint(bx(0.54, 0.30, 0.40, 0.30, 0.47, 0), [0.88, 0.68, 0.16]),
  ]);

  /* 26) tireRack: Bengkel Motor / Ban display tire stack + oil drum + red air compressor (slim 5-seg!) */
  const tireRack = mgRaw([
    paint(bx(1.26, 0.06, 0.48, 0, 0.03, 0), DARK),
    paint(bx(1.24, 0.06, 0.06, 0, 0.42, 0), DARK),
    ...[-0.38, -0.12, 0.14, 0.38].map(tx =>
      localCyl(0.28, 0.28, 0.16, 5, tx, 0.68, 0, 0, 0, Math.PI / 2, TIRE_C)
    ),
    white(cyl(0.24, 0.24, 0.84, 6, 0.96, 0.42, 0)),
    localCyl(0.16, 0.16, 0.52, 5, -0.98, 0.28, 0, 0, 0, Math.PI / 2, [0.84, 0.18, 0.16]),
  ]);

  /* 27) laundryRack: Commercial stacked washer-dryer silhouette + colorful laundry baskets */
  const laundryRack = mgRaw([
    paint(bx(1.32, 1.48, 0.62, 0, 0.74, 0.31), [0.92, 0.94, 0.96]),
    localCyl(0.22, 0.22, 0.06, 6, -0.34, 0.48, 0.64, Math.PI / 2, 0, 0, [0.22, 0.32, 0.42]),
    localCyl(0.22, 0.22, 0.06, 6,  0.34, 0.48, 0.64, Math.PI / 2, 0, 0, [0.22, 0.32, 0.42]),
    localCyl(0.22, 0.22, 0.06, 6, -0.34, 1.12, 0.64, Math.PI / 2, 0, 0, [0.22, 0.32, 0.42]),
    localCyl(0.22, 0.22, 0.06, 6,  0.34, 1.12, 0.64, Math.PI / 2, 0, 0, [0.22, 0.32, 0.42]),
    white(bx(0.46, 0.34, 0.38, -0.40, 0.17, 0.95)),
    paint(bx(0.44, 0.32, 0.36, 0.22, 0.16, 0.98), [0.92, 0.42, 0.56]),
  ]);

  /* 28) plnMeter: Wall-mounted Indonesian PLN kWh meter cabinet + black conduit riser */
  const plnMeter = mgRaw([
    paint(bx(0.32, 0.46, 0.16, 0, 0.23, 0.08), [0.78, 0.80, 0.82]),
    paint(bx(0.05, 1.45, 0.05, 0.08, 1.05, 0.04), DARK),
  ]);

  /* 29) wheelStop: Precast yellow-and-black striped concrete parking wheel stop */
  const wheelStop = mgRaw([
    paint(bx(1.72, 0.14, 0.18, 0, 0.07, 0), [0.20, 0.21, 0.23]),
    paint(bx(0.95, 0.15, 0.19, 0.00, 0.075, 0), [0.95, 0.78, 0.12]),
  ]);

  /* 30) bollard: Cylindrical stainless/safety sidewalk bollard (embedded cleanly to -0.15 m!) */
  const bollard = mgRaw([
    white(cyl(0.08, 0.085, 0.82 - EMB, 5, 0, (0.82 + EMB) * 0.5, 0)),
    paint(cyl(0.088, 0.088, 0.11, 5, 0, 0.68, 0), [0.96, 0.80, 0.14]),
  ]);

  /* 31) gateSlider: Unit-scalable horizontal-slat sliding residential carport gate */
  const gateParts = [
    bx(1.0, 0.08, 0.08, 0, 0.04, 0),
    bx(1.0, 0.08, 0.08, 0, 0.96, 0),
    bx(0.06, 1.0, 0.08, -0.47, 0.5, 0),
    bx(0.06, 1.0, 0.08, 0.47, 0.5, 0),
    bx(0.92, 0.10, 0.045, 0, 0.28, 0),
    bx(0.92, 0.10, 0.045, 0, 0.50, 0),
    bx(0.92, 0.10, 0.045, 0, 0.72, 0),
  ];
  const gateSlider = mgWhite(gateParts);

  /* 32) guardBooth: Indonesian Pos Satpam / Parking Gate Booth (grounded safety plinth -> -0.15 m!) */
  const guardBooth = mgRaw([
    paint(bx(1.68, 0.20 - EMB, 1.58, 0, (0.20 + EMB) * 0.5, 0), [0.22, 0.23, 0.25]),
    paint(bx(1.66, 0.08, 1.56, 0, 0.22, 0), [0.95, 0.78, 0.12]),
    white(bx(1.54, 1.02, 1.44, 0, 0.77, 0)),
    paint(bx(1.58, 0.88, 1.48, 0, 1.68, 0), [0.10, 0.16, 0.24]),
    paint(bx(1.92, 0.14, 1.88, 0, 2.22, 0.08), [0.24, 0.27, 0.32]),
    white(bx(1.96, 0.08, 1.92, 0, 2.32, 0.08)),
  ]);

  /* 33) spandekCanopy: Galvanized pipe truss + sloped spandek roof + exact point-to-point rafters & knee-braces (wall at z=0) */
  const spandekSheet = localBox(1.02, 0.050, 1.06, 0, -0.02, 0.50, 0.14, 0, 0, [1, 1, 1]);
  const spandekCanopy = mgRaw([
    spandekSheet,
    paint(bx(1.02, 0.10, 0.08, 0, 0.00, 0.01), METAL),          // wall anchor ledger embedded at z=0
    paint(bx(1.02, 0.08, 0.06, 0, -0.11, 0.98), METAL),         // front eaves gutter beam
    // Sloped rafters flush beneath sloped spandek sheet (zero detachment or roof skewering!)
    strutBetween([-0.46, 0.01, 0.02], [-0.46, -0.12, 0.98], 0.045, 0.060, METAL),
    strutBetween([ 0.00, 0.01, 0.02], [ 0.00, -0.12, 0.98], 0.040, 0.055, METAL),
    strutBetween([ 0.46, 0.01, 0.02], [ 0.46, -0.12, 0.98], 0.045, 0.060, METAL),
    // Wall gusset baseplates + exact point-to-point diagonal knee-braces anchored from wall up to rafters
    paint(bx(0.08, 0.12, 0.05, -0.46, -0.52, 0.01), METAL),
    paint(bx(0.08, 0.12, 0.05,  0.46, -0.52, 0.01), METAL),
    strutBetween([-0.46, -0.52, 0.02], [-0.46, -0.09, 0.68], 0.042, 0.042, METAL),
    strutBetween([ 0.46, -0.52, 0.02], [ 0.46, -0.09, 0.68], 0.042, 0.042, METAL),
  ]);

  /* 34) fuelPumpIsland: Raised SPBU island curb (embedded to -0.15 m!) + twin double-sided dispensers + U-bollards */
  const fuelPumpIsland = mgRaw([
    paint(bx(1.45, 0.20 - EMB, 4.40, 0, (0.20 + EMB) * 0.5, 0), [0.56, 0.58, 0.60]),
    paint(bx(1.49, 0.08, 4.44, 0, 0.16, 0), [0.95, 0.78, 0.12]),
    ...[-1.05, 1.05].flatMap(oz => [
      paint(bx(0.76, 1.65, 0.52, 0, 1.02, oz), WHITE),
      white(bx(0.80, 0.42, 0.56, 0, 1.98, oz)),
      paint(bx(0.56, 0.36, 0.55, 0, 1.42, oz), [0.10, 0.12, 0.16]),
    ]),
    ...[-1.98, 1.98].map(oz => paint(cyl(0.07, 0.07, 0.92, 5, 0, 0.56, oz), [0.88, 0.16, 0.14])),
  ]);

  /* 35) priceTotem: Tall SPBU LED price monolith totem (base embedded to -0.15 m!) */
  const priceTotem = mgRaw([
    paint(bx(1.60, 0.35 - EMB, 0.58, 0, (0.35 + EMB) * 0.5, 0), [0.34, 0.35, 0.37]),
    paint(bx(1.38, 4.45, 0.34, 0, 2.58, 0), [0.18, 0.19, 0.22]),
    white(bx(1.44, 1.55, 0.38, 0, 5.58, 0)),
    ...[1.4, 2.2, 3.0, 3.8].map(py => paint(bx(1.16, 0.38, 0.38, 0, py, 0), [0.96, 0.80, 0.12])),
  ]);

  /* 36) busShelterBay: Terminal Grogol corrugated AKAP passenger shelter (local roof pitch + grounded slab/posts to -0.15 m!) */
  const shRoof = localBox(8.6, 0.14, 3.4, 0, 3.08, 0, 0.10, 0, 0, [0.46, 0.50, 0.54]);
  const busShelterBay = mgRaw([
    paint(bx(8.4, 0.18 - EMB, 3.2, 0, (0.18 + EMB) * 0.5, 0), [0.58, 0.58, 0.56]),
    shRoof,
    ...[-3.8, -1.2, 1.4, 3.8].map(ox => paint(cyl(0.08, 0.09, 3.14 - EMB, 5, ox, (3.14 + EMB) * 0.5, -1.15), [0.22, 0.44, 0.32])),
    ...[-3.8, 3.8].map(ox => paint(cyl(0.08, 0.09, 2.91 - EMB, 5, ox, (2.91 + EMB) * 0.5, 1.15), [0.22, 0.44, 0.32])),
    // Corrugated red ticket booth on left end
    white(bx(2.4, 2.55, 1.95, -2.65, 1.44, -0.25)),
    paint(bx(1.45, 0.95, 0.08, -2.65, 1.58, 0.74), [0.12, 0.16, 0.22]),
    // Green tubular steel passenger bench on right side
    paint(bx(4.4, 0.08, 0.52, 1.35, 0.52, -0.65), [0.16, 0.48, 0.32]),
    paint(bx(4.4, 0.42, 0.07, 1.35, 0.78, -0.92), [0.16, 0.48, 0.32]),
  ]);

  /* 37) overheadCablePole: Concrete Jakarta PLN/Telkom pole (embedded to -0.15 m!) + crossarm + junction box + cable coil */
  const overheadCablePole = mgRaw([
    paint(cyl(0.11, 0.17, 9.2 - EMB, 6, 0, (9.2 + EMB) * 0.5, 0), [0.62, 0.61, 0.58]),
    paint(bx(1.65, 0.10, 0.10, 0, 8.75, 0), METAL),
    paint(bx(1.35, 0.09, 0.09, 0, 7.85, 0), METAL),
    // Coiled black fiber-optic cable bundle + weathered cream PLN junction box
    localCyl(0.32, 0.32, 0.18, 8, 0.18, 6.95, 0.22, Math.PI / 2, 0, 0, [0.12, 0.13, 0.14]),
    paint(bx(0.42, 0.58, 0.32, 0, 3.35, 0.24), [0.84, 0.80, 0.70]),
  ]);

  /* 38) archM3d: Sculpted 3D Golden Arches `M` extrusion (McDonald's corner, fascia & pylon crown! x in [-0.5..0.5], y in [0..1]) */
  const GOLD_M = [1.00, 0.80, 0.08];
  const archParts = [];
  for (const side of [-1, 1]) {
    const segs = 10;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; // 0 = outer foot, 1 = center junction
      const x = side * (0.44 * (1 - t) + 0.03 * t);
      const y = 0.04 + 0.90 * Math.sin(t * Math.PI * 0.86) + (t > 0.7 ? (1 - t) * 0.15 : 0);
      pts.push([x, Math.min(0.96, y)]);
    }
    for (let i = 0; i < segs; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const dx = x1 - x0, dy = y1 - y0, segL = Math.hypot(dx, dy) + 0.045;
      archParts.push(localBox(segL, 0.115, 0.20, (x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.10, 0, 0, Math.atan2(dy, dx), GOLD_M));
    }
  }
  archParts.push(paint(bx(0.08, 0.12, 0.12, -0.34, 0.38, 0.0), DARK));
  archParts.push(paint(bx(0.08, 0.12, 0.12,  0.34, 0.38, 0.0), DARK));
  const archM3d = mgRaw(archParts);

  /* 39) sirenDisc: Illuminated 3D Emerald Starbucks Siren Medallion (facing +z, base y=0, dia=1.0) */
  const SBX_GRN = [0.00, 0.44, 0.29];
  const sirenDisc = mgRaw([
    localCyl(0.50, 0.50, 0.16, 12, 0, 0.50, 0.08, Math.PI / 2, 0, 0, DARK),
    localCyl(0.45, 0.45, 0.18, 12, 0, 0.50, 0.09, Math.PI / 2, 0, 0, SBX_GRN),
    localCyl(0.28, 0.28, 0.20, 10, 0, 0.50, 0.095, Math.PI / 2, 0, 0, WHITE),
    localCyl(0.18, 0.18, 0.21, 8, 0, 0.48, 0.10, Math.PI / 2, 0, 0, SBX_GRN),
    paint(bx(0.14, 0.14, 0.215, 0, 0.66, 0.10), WHITE),
  ]);

  /* 40) miniSideProps: Alfamart/Indomaret side-terrace 4-seat stainless waiting bench + portable red-black backup genset */
  const CHROME = [0.76, 0.79, 0.83];
  const GEN_RED = [0.78, 0.12, 0.14];
  const miniSideProps = mgRaw([
    paint(bx(1.85, 0.06, 0.44, -0.45, 0.44, 0.28), CHROME),
    paint(bx(1.85, 0.42, 0.05, -0.45, 0.68, 0.08), CHROME),
    paint(bx(1.70, 0.06, 0.06, -0.45, 0.36, 0.26), DARK),
    ...[-1.25, -0.45, 0.35].map(lx => paint(bx(0.06, 0.42, 0.40, lx, 0.21, 0.28), DARK)),
    paint(bx(0.68, 0.52, 0.50, 0.92, 0.36, 0.32), GEN_RED),
    paint(bx(0.72, 0.04, 0.54, 0.92, 0.64, 0.32), DARK),
    paint(bx(0.72, 0.04, 0.54, 0.92, 0.10, 0.32), DARK),
    paint(bx(0.05, 0.56, 0.05, 0.58, 0.36, 0.08), DARK),
    paint(bx(0.05, 0.56, 0.05, 1.26, 0.36, 0.08), DARK),
    paint(bx(0.05, 0.56, 0.05, 0.58, 0.36, 0.56), DARK),
    paint(bx(0.05, 0.56, 0.05, 1.26, 0.36, 0.56), DARK),
    localCyl(0.11, 0.11, 0.07, 6, 0.66, 0.11, 0.58, Math.PI / 2, 0, 0, DARK),
    localCyl(0.11, 0.11, 0.07, 6, 1.18, 0.11, 0.58, Math.PI / 2, 0, 0, DARK),
  ]);

  /* 41) alfaPylonRig: Authentic Alfamart Red L-Pole Pylon (grounded plinth -> -0.15 m + exact point-to-point diagonal gusset!) */
  const ALFA_RED = [0.82, 0.12, 0.14];
  const ALFA_YEL = [0.96, 0.78, 0.10];
  const alfaPylonRig = mgRaw([
    // Concrete footing plinth embedded cleanly to -0.15 m + main crimson steel pole on right flank (+0.86)
    paint(bx(0.48, 0.24 - EMB, 0.48, 0.86, (0.24 + EMB) * 0.5, 0), [0.42, 0.43, 0.45]),
    paint(cyl(0.075, 0.09, 4.65, 7, 0.86, 2.38, 0), ALFA_RED),
    // Lower yellow painted stripe on pole base + upper cantilevered horizontal arm & exact point-to-point gusset brace!
    paint(cyl(0.088, 0.094, 0.85, 7, 0.86, 0.65, 0), ALFA_YEL),
    paint(bx(1.66, 0.10, 0.10, 0.04, 3.16, 0), ALFA_RED),
    strutBetween([0.84, 2.66, 0], [0.36, 3.16, 0], 0.075, 0.075, ALFA_RED),
    // Red-framed lightbox cabinet (front & back BrandSign faces mount at z = +/-0.145, center y = 3.98, 1.56 x 1.32m)
    paint(bx(1.68, 1.44, 0.24, 0.0, 3.98, 0), ALFA_RED),
    // Clamped lower `PROMO HEMAT` standing metal frame
    paint(bx(0.78, 1.32, 0.08, 0.42, 1.02, 0), DARK),
    paint(bx(0.70, 0.24, 0.10, 0.42, 1.54, 0), [0.16, 0.48, 0.22]),
    paint(bx(0.70, 0.94, 0.10, 0.42, 0.94, 0), [0.96, 0.90, 0.44]),
    paint(bx(0.62, 0.22, 0.11, 0.42, 1.24, 0), ALFA_RED),
  ]);

  /* 42) indoPylonRig: Authentic Indomaret Silver T-Pole Pylon (grounded plinth -> -0.15 m!) + cradle + lightbox + mid-pole ATM blade */
  const GALV = [0.74, 0.77, 0.80];
  const indoPylonRig = mgRaw([
    paint(bx(0.46, 0.22 - EMB, 0.46, 0, (0.22 + EMB) * 0.5, 0), [0.44, 0.45, 0.46]),
    paint(cyl(0.075, 0.09, 3.25, 7, 0, 1.66, 0), GALV),
    paint(bx(1.96, 0.08, 0.08, 0, 3.20, 0), GALV),
    paint(bx(0.08, 1.02, 0.08, 0.98, 3.68, 0), GALV),
    paint(bx(1.94, 0.98, 0.22, 0, 3.74, 0), WHITE),
    paint(bx(0.56, 0.48, 0.10, -0.34, 2.38, 0), WHITE),
    paint(bx(0.48, 0.14, 0.11, -0.34, 2.48, 0), [0.08, 0.34, 0.72]),
  ]);

  /* 43) rearService: Back-of-house steel service door + exhaust vent hood + dual AC condenser cages + utility pipe */
  const rearService = mgRaw([
    paint(bx(1.06, 2.15, 0.10, -0.85, 1.075, 0.05), [0.36, 0.39, 0.43]),
    paint(bx(1.24, 0.14, 0.48, -0.85, 2.22, 0.24), DARK),
    paint(bx(0.68, 0.56, 0.36, 0.55, 2.48, 0.18), METAL),
    paint(bx(0.32, 1.35, 0.26, 0.55, 3.25, 0.13), GALV),
    paint(bx(0.82, 0.54, 0.32, 0.65, 1.10, 0.16), WHITE),
    paint(bx(0.82, 0.54, 0.32, 0.65, 1.78, 0.16), WHITE),
    paint(bx(0.36, 0.36, 0.34, 0.48, 1.10, 0.17), DARK),
    paint(bx(0.36, 0.36, 0.34, 0.48, 1.78, 0.17), DARK),
  ]);

  /* 44) cantileverVisor: Tectonic cantilevered entrance visor canopy with exact point-to-point stainless tension tie-rods! */
  const cantileverVisor = mgRaw([
    paint(bx(1.02, 0.18, 0.10, 0, 0.09, 0.01), DARK),                                    // wall ledger embedded -0.04 into wall
    white(bx(1.00, 0.14, 1.02, 0, 0.09, 0.49)),                                          // perimeter cantilevered fascia slab
    paint(bx(0.92, 0.05, 0.88, 0, 0.025, 0.50), DARK),                                   // recessed underside soffit
    paint(bx(0.06, 0.10, 0.10, -0.36, 0.62, 0.02), DARK),                                // left wall tension anchor gusset
    paint(bx(0.06, 0.10, 0.10,  0.36, 0.62, 0.02), DARK),                                // right wall tension anchor gusset
    // Exact point-to-point tension tie-rods sloping DOWNWARD from wall anchor (y=0.62, z=0.05) to outer slab tip (y=0.15, z=0.90)!
    tubeBetween([-0.36, 0.62, 0.05], [-0.36, 0.15, 0.90], 0.020, 6, METAL),
    tubeBetween([ 0.36, 0.62, 0.05], [ 0.36, 0.15, 0.90], 0.020, 6, METAL),
  ]);

  /* 45) carportCanopy: Grounded Jakarta hollow-steel carport (local roof pitch + plinth boots embedded to -0.15 m!) */
  const cpRoof = localBox(1.02, 0.032, 1.04, 0, 0.965, 0.50, 0.05, 0, 0, [1, 1, 1]);
  const carportCanopy = mgRaw([
    paint(bx(1.02, 0.075, 0.08, 0, 0.96, 0.01), DARK),                                   // wall-embedded steel ledger
    paint(bx(1.04, 0.085, 0.06, 0, 0.91, 0.99), DARK),                                   // front hollow-steel rain fascia
    paint(bx(0.04, 0.055, 0.98, -0.46, 0.94, 0.50), DARK),                               // left rafter
    paint(bx(0.04, 0.055, 0.98,  0.00, 0.94, 0.50), DARK),                               // center rafter
    paint(bx(0.04, 0.055, 0.98,  0.46, 0.94, 0.50), DARK),                               // right rafter
    cpRoof,                                                                              // tinted polycarbonate / spandek sheet
    paint(bx(0.045, 0.92, 0.045, -0.45, 0.46, 0.95), DARK),                              // left grounded hollow-steel column
    paint(bx(0.045, 0.92, 0.045,  0.45, 0.46, 0.95), DARK),                              // right grounded hollow-steel column
    paint(bx(0.095, 0.14 - EMB, 0.095, -0.45, (0.14 + EMB) * 0.5, 0.95), [0.36, 0.37, 0.39]), // left concrete plinth boot
    paint(bx(0.095, 0.14 - EMB, 0.095,  0.45, (0.14 + EMB) * 0.5, 0.95), [0.36, 0.37, 0.39]), // right concrete plinth boot
  ]);

  /* 46) patioDeck: Raised cafe outdoor timber deck (kerb embedded to -0.15 m!) + integrated stone planter boxes & shrubs */
  const patioDeck = mgRaw([
    paint(bx(1.00, 0.14 - EMB, 1.00, 0, (0.14 + EMB) * 0.5, 0.50), [0.22, 0.23, 0.25]),  // grounded steel edge kerb
    paint(bx(0.96, 0.05, 0.96, 0, 0.165, 0.50), WOOD),                                   // warm teak deck planks
    paint(bx(0.24, 0.36, 0.22, -0.36, 0.36, 0.86), [0.80, 0.78, 0.73]),
    paint(bx(0.24, 0.36, 0.22,  0.36, 0.36, 0.86), [0.80, 0.78, 0.73]),
    paint(bx(0.21, 0.28, 0.18, -0.36, 0.64, 0.86), LEAF),
    paint(bx(0.21, 0.28, 0.18,  0.36, 0.64, 0.86), LEAF_HI),
    paint(bx(0.025, 1.18, 0.025, -0.47, 0.76, 0.94), DARK),
    paint(bx(0.025, 1.18, 0.025,  0.47, 0.76, 0.94), DARK),
    white(bx(0.96, 0.025, 0.025,  0.00, 1.32, 0.94)),
  ]);

  /* 47) gonjongCap: Authentic Minangkabau curved horn-gable architectural roof ornament (`Atap Gonjong` for RM Padang!) */
  const gjSh = new THREE.Shape();
  gjSh.moveTo(-0.52, 0);
  gjSh.lineTo(0.52, 0);
  gjSh.quadraticCurveTo(0.32, 0.28, 0.44, 0.96);
  gjSh.quadraticCurveTo(0.16, 0.42, 0.0, 0.58);
  gjSh.quadraticCurveTo(-0.16, 0.42, -0.44, 0.96);
  gjSh.quadraticCurveTo(-0.32, 0.28, -0.52, 0);
  gjSh.closePath();
  const gjGeo = new THREE.ExtrudeGeometry(gjSh, { depth: 0.72, bevelEnabled: false, curveSegments: 5 });
  gjGeo.translate(0, 0, -0.58);
  gjGeo.deleteAttribute('uv');
  const gonjongCap = mgRaw([
    white(gjGeo.index ? gjGeo.toNonIndexed() : gjGeo),
    paint(bx(1.06, 0.09, 0.78, 0, 0.045, -0.22), [0.88, 0.70, 0.16]),
  ]);

  /* 48) floodStep: Authentic Jakarta kampung concrete stepped flood threshold (embedded cleanly to -0.15 m!) */
  const floodStep = mgRaw([
    paint(bx(1.00, 0.18 - EMB, 0.65, 0, (0.18 + EMB) * 0.5, 0.325), [0.64, 0.63, 0.60]),
    paint(bx(0.88, 0.18, 0.38, 0, 0.27, 0.19), [0.72, 0.71, 0.68]),
    paint(bx(0.08, 0.42 - EMB, 0.68, -0.48, (0.42 + EMB) * 0.5, 0.34), [0.56, 0.55, 0.53]),
    paint(bx(0.08, 0.42 - EMB, 0.68,  0.48, (0.42 + EMB) * 0.5, 0.34), [0.56, 0.55, 0.53]),
  ]);

  /* 49) villaGatePost: Monumental Menteng/Kebayoran estate stone gate pier (granite plinth embedded to -0.15 m!) */
  const villaGatePost = mgRaw([
    paint(bx(0.68, 0.24 - EMB, 0.68, 0, (0.24 + EMB) * 0.5, 0), [0.30, 0.31, 0.33]), // dark granite plinth base
    white(bx(0.56, 1.98, 0.56, 0, 1.23, 0)),                                         // travertine/stone shaft
    paint(bx(0.68, 0.14, 0.68, 0, 2.28, 0), [0.34, 0.35, 0.38]),                     // overhanging beveled cap
    paint(bx(0.24, 0.28, 0.24, 0, 2.49, 0), DARK),                                   // lantern cage
    paint(bx(0.16, 0.18, 0.16, 0, 2.48, 0), [1.00, 0.86, 0.56]),                     // warm glowing estate lamp
    paint(bx(0.32, 0.18, 0.05, 0, 1.52, 0.30), [0.78, 0.62, 0.28]),                  // brass house-number plaque
  ]);

  /* 50) kampungLoteng: Makeshift 2F kampung cantilevered timber/zinc loft extension (local roof pitch + exact knee struts!) */
  const kRoof = localBox(1.08, 0.05, 1.15, 0, 0.99, 0.52, 0.14, 0, 0, [0.54, 0.50, 0.47]);
  const kampungLoteng = mgRaw([
    white(bx(0.96, 0.94, 0.92, 0, 0.48, 0.42)),                                      // main cantilevered loft embedded -0.04 into wall
    kRoof,                                                                           // weathered corrugated zinc roof skirt
    paint(bx(0.56, 0.34, 0.06, 0, 0.56, 0.89), [0.14, 0.15, 0.17]),                  // dark louvered air vent / window
    paint(bx(0.60, 0.05, 0.10, 0, 0.74, 0.90), WOOD),                                // timber lintel
    strutBetween([-0.42, -0.42, 0.00], [-0.42, 0.02, 0.78], 0.032, 0.032, DARK),     // left structural diagonal strut
    strutBetween([ 0.42, -0.42, 0.00], [ 0.42, 0.02, 0.78], 0.032, 0.032, DARK),     // right structural diagonal strut
  ]);

  return {
    winShop, floodArm, banner, lollipop, cubeSign, pylon, driveThru, boomGate,
    cart, bin, motoPark, umbrella, bistro, aframe, cone, trellis, wedge, gable,
    palmPot, flagPole,
    parkedCar, motoSingle, atmBooth, pharmCross, aquaLpgStack, crateRack,
    tireRack, laundryRack, plnMeter, wheelStop, bollard, gateSlider,
    guardBooth, spandekCanopy, fuelPumpIsland, priceTotem, busShelterBay, overheadCablePole,
    archM3d, sirenDisc, miniSideProps, alfaPylonRig, indoPylonRig, rearService, cantileverVisor,
    carportCanopy, patioDeck, gonjongCap, floodStep, villaGatePost, kampungLoteng,
  };
}

export const EXTRA_LODC = (GPU) => ({
  winShop:      [0.68, 420, false, 1],
  floodArm:     [1.05, 420, false, 1],
  banner:       [0.85, 420, false, 1],
  lollipop:     [0.72, 420, false, 1],
  cubeSign:     [0.75, 420, false, 1],
  pylon:        [0.58, 420, GPU.tier >= 2, 0],
  driveThru:    [0.60, 420, GPU.tier >= 2, 0],
  boomGate:     [0.78, 420, false, 1],
  cart:         [0.88, 420, false, 1],
  bin:          [1.25, 420, false, 1],
  motoPark:     [0.95, 420, false, 1],
  umbrella:     [0.78, 420, false, 1],
  bistro:       [1.10, 420, false, 1],
  aframe:       [1.20, 420, false, 1],
  cone:         [1.35, 420, false, 1],
  trellis:      [0.45, 840, GPU.tier >= 1, 0],
  wedge:        [0,    840, true, 0],
  gable:        [0,    420, true, 0],
  palmPot:      [0.85, 420, false, 1],
  flagPole:     [0.48, 840, false, 0],
  parkedCar:    [0.72, 420, false, 1],
  motoSingle:   [1.00, 420, false, 1],
  atmBooth:     [0.66, 420, false, 1],
  pharmCross:   [0.76, 420, false, 1],
  aquaLpgStack: [1.15, 420, false, 1],
  crateRack:    [1.18, 420, false, 1],
  tireRack:     [1.05, 420, false, 1],
  laundryRack:  [1.05, 420, false, 1],
  plnMeter:     [1.35, 420, false, 1],
  wheelStop:    [1.18, 420, false, 1],
  bollard:      [1.15, 420, false, 1],
  gateSlider:   [0.82, 420, false, 1],
  guardBooth:   [0.72, 420, false, 1],
  spandekCanopy:[0.78, 420, false, 1],
  fuelPumpIsland:[0.62, 420, false, 1],
  priceTotem:   [0.52, 420, GPU.tier >= 2, 0],
  busShelterBay:[0.58, 420, false, 1],
  overheadCablePole:[0.68, 420, false, 1],
  archM3d:      [0.52, 420, false, 1],
  sirenDisc:    [0.58, 420, false, 1],
  miniSideProps:[1.02, 420, false, 1],
  alfaPylonRig: [0.55, 420, GPU.tier >= 2, 0],
  indoPylonRig: [0.55, 420, GPU.tier >= 2, 0],
  rearService:  [0.95, 420, false, 1],
  cantileverVisor:[0.62, 420, false, 1],
  carportCanopy:[0.72, 420, false, 1],
  patioDeck:    [0.82, 420, false, 1],
  gonjongCap:   [0.45, 420, GPU.tier >= 2, 0],
  floodStep:    [1.10, 420, false, 1],
  villaGatePost:[0.76, 420, false, 1],
  kampungLoteng:[0.82, 420, false, 1],
});

export const EXTRA_ROOF_UNITS = [
  'lollipop', 'cubeSign', 'pylon', 'driveThru', 'boomGate', 'cart', 'bin',
  'motoPark', 'umbrella', 'bistro', 'aframe', 'cone', 'wedge', 'palmPot', 'flagPole',
  'parkedCar', 'motoSingle', 'aquaLpgStack', 'crateRack', 'tireRack', 'wheelStop', 'bollard',
  'guardBooth', 'fuelPumpIsland', 'priceTotem', 'busShelterBay', 'overheadCablePole',
  'alfaPylonRig', 'indoPylonRig', 'villaGatePost',
];

export const EXTRA_MAT_KIND = {
  winShop:      'shopWin',
  floodArm:     'metal',
  banner:       'prop',
  lollipop:     'prop',
  cubeSign:     'prop',
  pylon:        'prop',
  driveThru:    'metal',
  boomGate:     'prop',
  cart:         'prop',
  bin:          'prop',
  motoPark:     'metal',
  umbrella:     'prop',
  bistro:       'prop',
  aframe:       'prop',
  cone:         'prop',
  trellis:      'metal',
  wedge:        'conc',
  gable:        'conc',
  palmPot:      'prop',
  flagPole:     'metal',
  parkedCar:    'metal',
  motoSingle:   'metal',
  atmBooth:     'shopWin',
  pharmCross:   'prop',
  aquaLpgStack: 'prop',
  crateRack:    'prop',
  tireRack:     'prop',
  laundryRack:  'metal',
  plnMeter:     'metal',
  wheelStop:    'conc',
  bollard:      'metal',
  gateSlider:   'metal',
  guardBooth:   'prop',
  spandekCanopy:'metal',
  fuelPumpIsland:'prop',
  priceTotem:   'prop',
  busShelterBay:'prop',
  overheadCablePole:'conc',
  archM3d:      'prop',
  sirenDisc:    'prop',
  miniSideProps:'metal',
  alfaPylonRig: 'prop',
  indoPylonRig: 'prop',
  rearService:  'metal',
  cantileverVisor:'metal',
  carportCanopy:'metal',
  patioDeck:    'prop',
  gonjongCap:   'conc',
  floodStep:    'conc',
  villaGatePost:'conc',
  kampungLoteng:'conc',
};
