import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY_CONFIG, toXZ, toLL } from '../src/config/city-config.js';
import { createTerrainEngine, TERRAIN_CONSTANTS } from '../src/world/terrain-engine.js';

test('Yogyakarta city-config projection round-trips accurately around Tugu Pal Putih origin', () => {
  const [ox, oz] = toXZ(CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  assert.ok(Math.abs(ox) < 1e-6 && Math.abs(oz) < 1e-6, 'Origin (Tugu Pal Putih) must map to (0, 0)');
  const [lon, lat] = toLL(ox, oz);
  assert.ok(Math.abs(lon - CITY_CONFIG.origin.lon) < 1e-7);
  assert.ok(Math.abs(lat - CITY_CONFIG.origin.lat) < 1e-7);
  assert.equal(CITY_CONFIG.slab.length, 4);
  assert.ok(CITY_CONFIG.slab[0] < 0 && CITY_CONFIG.slab[2] > 0);
  assert.ok(CITY_CONFIG.slab[1] < 0 && CITY_CONFIG.slab[3] > 0);
});

test('Synthetic Yogyakarta DEM exhibits authentic Merapi->South Coast N->S gradient & Kali Code valley', () => {
  const ter = createTerrainEngine({ slab: CITY_CONFIG.slab, mode: 'dem', demScale: 1.0 });
  const [ugmX, ugmZ] = toXZ(110.3775, -7.7714);
  const [tuguX, tuguZ] = toXZ(110.3670, -7.7829);
  const [kratonX, kratonZ] = toXZ(110.3649, -7.8053);

  const hUgm = ter.getDemASL(ugmX, ugmZ);
  const hTugu = ter.getDemASL(tuguX, tuguZ);
  const hKraton = ter.getDemASL(kratonX, kratonZ);

  assert.ok(hUgm > hTugu + 5.0, `UGM (${hUgm.toFixed(1)}m) must sit higher than Tugu (${hTugu.toFixed(1)}m)`);
  assert.ok(hTugu >= 108.0 && hTugu <= 118.0, `Expected Tugu 108..118m ASL, got ${hTugu}`);
  assert.ok(hTugu > hKraton + 10.0, `Tugu (${hTugu.toFixed(1)}m) must sit higher than Kraton (${hKraton.toFixed(1)}m)`);
  assert.ok(ter.getDemSlope(tuguX, tuguZ) > 0, 'DEM slope must be non-zero on Yogyakarta volcanic apron');

  // Kali Code valley depression centered around x ~ 320 at z = 0
  const hValley = ter.getDemASL(320, 0);
  const hBank = ter.getDemASL(-500, 0);
  assert.ok(hValley < hBank - 3.0, `Kali Code valley (${hValley.toFixed(1)}m) must dip below surrounding bank (${hBank.toFixed(1)}m)`);
});

test('Synthetic terrainTex RGBA8 buffer supports DEM sampling and carved hydro channels', () => {
  const w = 16, h = 16;
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      data[k] = Math.round(((h - 1 - j) / (h - 1)) * 255); // R: N->S slope
      data[k + 1] = 40;                                   // G: slope
      data[k + 2] = (i === 7 || i === 8) ? 255 : 0;     // B: carved channel along center
      data[k + 3] = 128;                                  // A: moisture
    }
  }
  const ter = createTerrainEngine({
    slab: CITY_CONFIG.slab,
    terrainTex: { w, h, data },
    mode: 'diorama',
  });
  const cx = (CITY_CONFIG.slab[0] + CITY_CONFIG.slab[2]) * 0.5;
  const cz = (CITY_CONFIG.slab[1] + CITY_CONFIG.slab[3]) * 0.5;
  assert.ok(ter.getHydroCarve(cx, cz) < -1.0, 'Center channel must be carved below grade');
  assert.equal(ter.getHydroCarve(CITY_CONFIG.slab[0] + 10, cz), 0, 'Dry bank must have 0 hydro carve');
});

test('Hydro-recession hierarchy: open rivers/lakes/ponds sit strictly BELOW street grade, above riverbed, inside turap bounds', () => {
  const ter = createTerrainEngine({ slab: CITY_CONFIG.slab, mode: 'diorama' });
  const c = TERRAIN_CONSTANTS;
  const streetY = 0.20;

  assert.ok(c.RIVER_BED_Y < c.RIVER_WATER_Y - 0.5, 'Riverbed must sit at least 0.5m below river water surface');
  assert.ok(ter.getWaterY(0, 0, true) < streetY - 1.1, 'River ribbon must sit > 1.1m below street level');
  assert.ok(ter.getWaterY(0, 0, false) < streetY - 1.1, 'River polygon must sit > 1.1m below street level');
  assert.ok(ter.getWaterY(1, 0, false) < 0, 'Lake must sit below city grade');
  assert.ok(ter.getWaterY(2, 0, false) < 0, 'Park pond must sit below city grade');
  assert.ok(ter.getWaterY(3, 0, false) > 0, 'Architectural fountain must remain elevated above plaza');

  assert.ok(c.TURAP_BASE_Y < c.RIVER_WATER_Y - 0.4, 'Concrete turap retaining wall must extend below waterline into bed');
  assert.ok(c.TURAP_TOP_Y > streetY, 'Turap coping lip must rise cleanly above street grade');

  const flatTer = createTerrainEngine({ slab: CITY_CONFIG.slab, mode: 'flat' });
  assert.ok(flatTer.getWaterY(0, 0, true) > 0);
});

test('Building footprints & flat plaza boxes suppress park relief mounds (zero floating or buried buildings)', () => {
  const w = 16, h = 16;
  const envData = new Uint8Array(w * h * 4);
  envData.fill(255);
  const bGrid = new Map();
  bGrid.set('0,0', [[0, 0, 20, 20]]);
  const ter = createTerrainEngine({
    slab: CITY_CONFIG.slab,
    envSdf: { w, h, data: envData },
    bGrid,
    flatBoxes: [[-100, -100, 100, 100]],
    mode: 'diorama',
  });

  assert.equal(ter.getParkRelief(10, 10), 0);
  assert.equal(ter.getParkRelief(-50, -50), 0);
});

test('Heightfield raycastHeight converges within < 0.03m on sloped Yogyakarta DEM terrain', () => {
  const ter = createTerrainEngine({ slab: CITY_CONFIG.slab, mode: 'dem', demScale: 0.35 });
  const hit = ter.raycastHeight(400, 400, 600, -0.25, -0.92, 0.25);
  assert.ok(Array.isArray(hit) && hit.length === 3);
  const expectedY = ter.getGroundY(hit[0], hit[2]);
  assert.ok(Math.abs(hit[1] - expectedY) < 0.03, `Raycast Y=${hit[1]} diverged from terrain Y=${expectedY}`);
});
