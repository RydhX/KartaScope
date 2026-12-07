/**
 * KartaScope Unified Architectural Diorama Terrain & Carved Hydrology Engine (`src/world/terrain-engine.js`).
 *
 * Single source of truth shared across offline compilers (`scripts/world-compiler/city-bakes.mjs`),
 * runtime ground/roads/trees/boats/picking (`src/world/ground.js`, `roads.js`, `camera-picking-hud.js`),
 * and automated datum/hydrology tests (`tests/terrain-hydro.test.mjs`).
 *
 * Modes (`?terrain=diorama|dem|flat`, default `diorama`, or `dem` in Phase 1 synthetic mode):
 *   - `diorama`: Elevated architectural diorama realism. Bare-earth DEM drives regional soil/slope
 *     biome physics and contoured park/embankment relief, while all open rivers, canals, and ponds
 *     are physically carved BELOW street grade with 3D concrete turap retaining walls.
 *   - `dem`: Full macro bare-earth elevation relative to origin datum + carved hydrology.
 *   - `flat`: Legacy flat `y = 0` baseline for A/B comparison.
 */

import { CITY_CONFIG, sampleSyntheticYogyaASL } from '../config/city-config.js';

export const TERRAIN_CONSTANTS = Object.freeze({
  RIVER_BED_Y: -1.75,
  RIVER_WATER_Y: -1.07,
  RIVER_DISK_Y: -1.088,
  RIVER_POLY_WATER_Y: -1.04,
  LAKE_BED_Y: -1.35,
  LAKE_WATER_Y: -0.82,
  POND_BED_Y: -1.02,
  POND_WATER_Y: -0.58,
  FOUNTAIN_WATER_Y: 0.18,
  TURAP_BASE_Y: -1.65,
  TURAP_TOP_Y: 0.44,
  RIVER_BOAT_Y: -1.055,
  RIVER_WAKE_Y: -1.025,
  TRASH_BOOM_Y: -1.03,
  RIVER_CARVE_MAX_M: 1.75,
});

const s01 = (e0, e1, v) => {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Bilinear sampler on a packed Uint8 RGBA buffer (returns 0..1). */
function sampleRgbaChan(data, w, h, u, v, ch) {
  const cu = Math.max(0, Math.min(w - 1, u));
  const cv = Math.max(0, Math.min(h - 1, v));
  const i0 = Math.floor(cu), j0 = Math.floor(cv);
  const fx = cu - i0, fz = cv - j0;
  const i1 = Math.min(w - 1, i0 + 1), j1 = Math.min(h - 1, j0 + 1);
  const k00 = (j0 * w + i0) * 4 + ch;
  const k10 = (j0 * w + i1) * 4 + ch;
  const k01 = (j1 * w + i0) * 4 + ch;
  const k11 = (j1 * w + i1) * 4 + ch;
  const a = data[k00] * (1 - fx) + data[k10] * fx;
  const b = data[k01] * (1 - fx) + data[k11] * fx;
  return (a * (1 - fz) + b * fz) / 255;
}

/**
 * Create a unified terrain & hydrology evaluator.
 * @param {object} opts
 * @param {[number,number,number,number]} opts.slab [SX0, SZ0, SX1, SZ1]
 * @param {{ w: number, h: number, minASL: number, maxASL: number, monasASL: number, elevDm: number[] } | null} [opts.demJson]
 * @param {{ w: number, h: number, data: Uint8Array } | null} [opts.terrainTex] Baked RGBA8 (`R=demNorm, G=slope, B=carveNorm, A=valleyMask`)
 * @param {{ w: number, h: number, data: Uint8Array } | null} [opts.envSdf] Baked RGBA8 (`R=distRoad, G=signedGreen, B=distWater, A=urbanBiome`)
 * @param {Map<string, Array<[number,number,number,number]>> | null} [opts.bGrid] Spatial hash of building footprint boxes (`cell=32m`)
 * @param {Array<[number,number,number,number]>} [opts.flatBoxes]
 * @param {'diorama'|'dem'|'flat'} [opts.mode='diorama']
 * @param {number} [opts.demScale=0.35] Scale factor applied in `dem` mode
 */
export function createTerrainEngine(opts = {}) {
  const slab = opts.slab || CITY_CONFIG.slab;
  const [SX0, SZ0, SX1, SZ1] = slab;
  const SW = SX1 - SX0;
  const SD = SZ1 - SZ0;
  const mode = opts.mode || 'diorama';
  const demScale = Number.isFinite(opts.demScale) ? opts.demScale : 0.35;
  const demJson = opts.demJson || null;
  const terrainTex = opts.terrainTex || null;
  const envSdf = opts.envSdf || null;
  const bGrid = opts.bGrid || null;
  const bCell = opts.bCell || 32;
  const flatBoxes = opts.flatBoxes || [];

  const minASL = demJson?.minASL ?? CITY_CONFIG.terrain.minASL;
  const maxASL = demJson?.maxASL ?? CITY_CONFIG.terrain.maxASL;
  const originASL = demJson?.originASL ?? demJson?.monasASL ?? CITY_CONFIG.terrain.originASL;
  const spanASL = Math.max(1.0, maxASL - minASL);

  function inFlatBox(x, z) {
    for (let i = 0; i < flatBoxes.length; i++) {
      const b = flatBoxes[i];
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return true;
    }
    return false;
  }

  function nearBuilding(x, z) {
    if (!bGrid) return false;
    const near = bGrid.get(Math.floor(x / bCell) + ',' + Math.floor(z / bCell));
    if (!near) return false;
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return true;
    }
    return false;
  }

  /** Real-world Copernicus bare-earth elevation in meters above sea level (ASL). */
  function getDemASL(x, z) {
    if (terrainTex?.data && terrainTex.w > 0 && terrainTex.h > 0) {
      const u = ((x - SX0) / SW) * (terrainTex.w - 1);
      const v = ((z - SZ0) / SD) * (terrainTex.h - 1);
      const norm = sampleRgbaChan(terrainTex.data, terrainTex.w, terrainTex.h, u, v, 0);
      return minASL + norm * spanASL;
    }
    if (demJson?.elevDm && demJson.w > 1 && demJson.h > 1) {
      const gw = demJson.w, gh = demJson.h, arr = demJson.elevDm;
      const u = Math.max(0, Math.min(gw - 1, ((x - SX0) / SW) * (gw - 1)));
      const v = Math.max(0, Math.min(gh - 1, ((z - SZ0) / SD) * (gh - 1)));
      const i0 = Math.floor(u), j0 = Math.floor(v), fx = u - i0, fz = v - j0;
      const i1 = Math.min(gw - 1, i0 + 1), j1 = Math.min(gh - 1, j0 + 1);
      const a = arr[j0 * gw + i0] * (1 - fx) + arr[j0 * gw + i1] * fx;
      const b = arr[j1 * gw + i0] * (1 - fx) + arr[j1 * gw + i1] * fx;
      return (a * (1 - fz) + b * fz) * 0.1;
    }
    // Smooth analytical fallback matching Yogyakarta Merapi-to-South-Coast apron slope + Kali Code valley hint
    return sampleSyntheticYogyaASL(x, z, slab);
  }

  /** Topographic slope magnitude `|grad(DEM)|` in m/m. */
  function getDemSlope(x, z) {
    if (terrainTex?.data && terrainTex.w > 0 && terrainTex.h > 0) {
      const u = ((x - SX0) / SW) * (terrainTex.w - 1);
      const v = ((z - SZ0) / SD) * (terrainTex.h - 1);
      return sampleRgbaChan(terrainTex.data, terrainTex.w, terrainTex.h, u, v, 1) * 0.12;
    }
    const h = 40;
    const gx = (getDemASL(x + h, z) - getDemASL(x - h, z)) / (2 * h);
    const gz = (getDemASL(x, z + h) - getDemASL(x, z - h)) / (2 * h);
    return Math.hypot(gx, gz);
  }

  /** Carved hydro-channel depression in meters (`[-RIVER_CARVE_MAX_M .. 0]`). */
  function getHydroCarve(x, z) {
    if (mode === 'flat') return 0;
    if (terrainTex?.data && terrainTex.w > 0 && terrainTex.h > 0) {
      const u = ((x - SX0) / SW) * (terrainTex.w - 1);
      const v = ((z - SZ0) / SD) * (terrainTex.h - 1);
      const cNorm = sampleRgbaChan(terrainTex.data, terrainTex.w, terrainTex.h, u, v, 2);
      if (cNorm <= 0.002) return 0;
      return -cNorm * TERRAIN_CONSTANTS.RIVER_CARVE_MAX_M;
    }
    return 0;
  }

  /** Local park / embankment contoured relief grounded in real DEM local variation (zero inside buildings/roads). */
  function getParkRelief(x, z) {
    if (mode === 'flat' || !envSdf?.data) return 0;
    if (inFlatBox(x, z) || nearBuilding(x, z)) return 0;
    const u = ((x - SX0) / SW) * (envSdf.w - 1);
    const v = ((z - SZ0) / SD) * (envSdf.h - 1);
    if (u < 0 || u > envSdf.w - 1 || v < 0 || v > envSdf.h - 1) return 0;

    const dRoad = sampleRgbaChan(envSdf.data, envSdf.w, envSdf.h, u, v, 0) * 32.0;
    if (dRoad <= 6.0) return 0;
    const sGreen = (sampleRgbaChan(envSdf.data, envSdf.w, envSdf.h, u, v, 1) - 0.5) * 48.0;
    if (sGreen >= -4.5) return 0;
    const dWater = sampleRgbaChan(envSdf.data, envSdf.w, envSdf.h, u, v, 2) * 32.0;
    if (dWater <= 5.0) return 0;

    const env = s01(-4.5, -18.0, sGreen) * s01(6.0, 14.0, dRoad) * s01(5.0, 11.0, dWater);
    if (env <= 0.001) return 0;

    // Derive relief amplitude & bias from actual Copernicus DEM elevation & regional slope (elevated parks roll more than flat coastal parks)
    const asl = getDemASL(x, z);
    const regionalLift = s01(4.0, 26.0, asl);
    // High-pass real DEM local convexity + subtle architectural landform undulation
    const avgDem = 0.25 * (getDemASL(x + 180, z) + getDemASL(x - 180, z) + getDemASL(x, z + 180) + getDemASL(x, z - 180));
    const localDemDelta = Math.max(-0.6, Math.min(0.9, (asl - avgDem) * 0.45));
    const mound = 0.22 + 0.42 * regionalLift + Math.max(0, localDemDelta) * 0.55 +
      0.34 * (0.5 + 0.5 * Math.sin(x * 0.037 + z * 0.025) * Math.cos(x * 0.021 - z * 0.043));
    return env * mound;
  }

  /** Authoritative ground surface elevation at `(x, z)` in Three.js world meters. */
  function getGroundY(x, z) {
    if (mode === 'flat') return 0;
    const carve = getHydroCarve(x, z);
    // Keep carved river channels strictly recessed even near roads so water flows cleanly under bridges!
    if (carve < -0.02) {
      if (mode === 'dem') {
        return (getDemASL(x, z) - originASL) * demScale + carve;
      }
      return carve;
    }
    const macro = mode === 'dem' ? (getDemASL(x, z) - originASL) * demScale : 0;
    return macro + getParkRelief(x, z);
  }

  /** Authoritative water elevation by biome type (`0=river/canal, 1=waduk/lake, 2=park pond, 3=architectural fountain`). */
  function getWaterY(wType = 0, layer = 0, isRibbon = false) {
    if (mode === 'flat') {
      if (isRibbon) return 0.158 + layer * 0.0028;
      return 0.176 + layer * 0.0045;
    }
    if (wType === 3) return TERRAIN_CONSTANTS.FOUNTAIN_WATER_Y + layer * 0.004;
    if (wType === 2) return TERRAIN_CONSTANTS.POND_WATER_Y + layer * 0.004;
    if (wType === 1) return TERRAIN_CONSTANTS.LAKE_WATER_Y + layer * 0.0045;
    if (isRibbon) return TERRAIN_CONSTANTS.RIVER_WATER_Y + layer * 0.003;
    return TERRAIN_CONSTANTS.RIVER_POLY_WATER_Y + layer * 0.0045;
  }

  function getNormal(x, z, eps = 2.0) {
    const hx0 = getGroundY(x - eps, z), hx1 = getGroundY(x + eps, z);
    const hz0 = getGroundY(x, z - eps), hz1 = getGroundY(x, z + eps);
    const nx = (hx0 - hx1) / (2 * eps);
    const ny = 1.0;
    const nz = (hz0 - hz1) / (2 * eps);
    const nl = Math.hypot(nx, ny, nz) || 1;
    return [nx / nl, ny / nl, nz / nl];
  }

  /**
   * Intersect a world-space ray with the terrain heightfield (falls back to `y = 0` plane if flat).
   * Used by `camera-picking-hud.js` so panning/zooming stays pixel-accurate over carved canals & DEM slopes.
   */
  function raycastHeight(ox, oy, oz, dx, dy, dz, out = null) {
    if (Math.abs(dy) < 1e-6) return null;
    const tPlane = -oy / dy;
    if (tPlane <= 0) return null;
    let tx = ox + dx * tPlane;
    let tz = oz + dz * tPlane;
    if (mode === 'flat') {
      return out ? (out.set(tx, 0, tz), out) : [tx, 0, tz];
    }
    // 4-step fixed-point refinement around planar hit (exact convergence on gentle slopes & carved canals)
    let t = tPlane;
    for (let k = 0; k < 4; k++) {
      tx = ox + dx * t;
      tz = oz + dz * t;
      const gy = getGroundY(tx, tz);
      const yRay = oy + dy * t;
      const err = yRay - gy;
      if (Math.abs(err) < 0.02) break;
      t -= err / dy;
    }
    tx = ox + dx * t;
    tz = oz + dz * t;
    const ty = getGroundY(tx, tz);
    return out ? (out.set(tx, ty, tz), out) : [tx, ty, tz];
  }

  return {
    mode,
    slab,
    minASL,
    maxASL,
    originASL,
    monasASL: originASL,
    constants: TERRAIN_CONSTANTS,
    getDemASL,
    getDemSlope,
    getHydroCarve,
    getParkRelief,
    getGroundY,
    getWaterY,
    getNormal,
    raycastHeight,
  };
}
