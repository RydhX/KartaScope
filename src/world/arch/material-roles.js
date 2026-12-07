/**
 * JakSim Shared Architectural Material Roles, Exact sRGB->Linear Conversion & Brand NightGain Calibration.
 *
 * Consumed by BOTH procedural buildings (`src/world/buildings/*`) and landmarks (`src/world/landmarks/*`)
 * so every surface distinguishes concrete, plaster, teak/wood, brushed metal, painted steel,
 * matte fabric/rubber, ceramic tile, and architectural glass without exploding draw calls.
 */

const SRGB_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function srgbToLinear(c) {
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  return SRGB_LUT[(c * 255 + 0.5) | 0];
}

export function srgbToLinearRGB(rgb) {
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}

/**
 * Packed normalized Uint8 vertex attribute `aMatRole` values (0..7 mapped to 0..255 in steps of 32).
 * Fragment shaders decode `int role = int(floor(vMatRole * 7.0 + 0.5))` to modulate PBR response
 * (roughness, metalness, grain, wet darkening) cleanly inside merged static cell buffers.
 */
export const MAT_ROLE = {
  CONCRETE: 0,      // cast-in-place concrete, columns, kerbs, wheel stops
  PLASTER: 1,       // painted stucco / plaster walls, parapets, fascias
  WOOD: 2,          // teak slats, cafe decks, pergolas, doors, carts
  BRUSHED_METAL: 3, // aluminum mullions, stainless turnstiles, railings
  PAINTED_STEEL: 4, // boom barriers, sign poles, structural brackets, awnings frame
  FABRIC_RUBBER: 5, // cloth awnings, umbrellas, tires, matte plastic bins/cones
  CERAMIC_TILE: 6,  // veranda tile, threshold steps, ruko ceramic plinths
  ARCH_GLASS: 7,    // recessed storefront glazing, booth windows, ATM cubicles
};

export function roleToByte(role) {
  const r = Math.max(0, Math.min(7, role | 0));
  return Math.round((r / 7) * 255);
}

/**
 * Luminance-adaptive nightGain calibration for brand signage (`bMat` and `official-logos.js`).
 * Prevents bright white/yellow sign faces (Indomaret, Apotek K-24, Mixue, BCA, Fore, Kimia Farma)
 * from clipping into nuclear bloom blowout at night while keeping dark signs vivid and legible.
 */
export function computeBrandNightGain(bgRgb) {
  if (!bgRgb || bgRgb.length < 3) return 0.72;
  const r = bgRgb[0] > 1 ? bgRgb[0] / 255 : bgRgb[0];
  const g = bgRgb[1] > 1 ? bgRgb[1] / 255 : bgRgb[1];
  const b = bgRgb[2] > 1 ? bgRgb[2] / 255 : bgRgb[2];
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma > 0.78) return 0.44;
  if (luma > 0.58) return 0.56;
  if (luma > 0.36) return 0.72;
  return 0.88;
}

/**
 * Compute per-brand nightGain from a CSS hex string (`#rrggbb` or `#rgb`).
 */
export function computeBrandNightGainHex(hex) {
  if (typeof hex !== 'string') return 0.72;
  const h = hex.replace('#', '');
  if (h.length === 3) {
    return computeBrandNightGain([
      parseInt(h[0] + h[0], 16) / 255,
      parseInt(h[1] + h[1], 16) / 255,
      parseInt(h[2] + h[2], 16) / 255,
    ]);
  }
  if (h.length >= 6) {
    return computeBrandNightGain([
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255,
    ]);
  }
  return 0.72;
}

/** Linear-safe vertex color painter for BufferGeometry (replaces raw-sRGB `paint()` bug!). */
export function paintGeoLinear(geo, srgb) {
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const lr = srgbToLinear(srgb[0]);
  const lg = srgbToLinear(srgb[1]);
  const lb = srgbToLinear(srgb[2]);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = lr;
    arr[i * 3 + 1] = lg;
    arr[i * 3 + 2] = lb;
  }
  geo.setAttribute('color', new geo.attributes.position.constructor(arr, 3));
  return geo;
}
