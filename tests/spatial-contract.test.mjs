import test from 'node:test';
import assert from 'node:assert/strict';
import { validateComplexContract } from '../src/world/arch/spatial-contract.js';

function makeValidMallSpec() {
  const outer = [[0, 0], [80, 0], [80, 60], [0, 60]];
  const courtyard = [[24, 16], [56, 16], [56, 44], [24, 44]];
  return {
    levels: [
      { id: 'L0_ground', elevation: 0.0, slabThickness: 0.4, outerRing: outer, voids: [courtyard] },
      { id: 'L1_gallery', elevation: 5.0, slabThickness: 0.45, outerRing: outer, voids: [courtyard] },
      { id: 'L2_terrace', elevation: 9.8, slabThickness: 0.45, outerRing: outer, voids: [courtyard] },
    ],
    openAirVoids: [
      { id: 'tribeca_inner_park', ring: courtyard, minY: 0.0, maxY: 40.0 },
    ],
    bridges: [
      {
        id: 'skybridge_L2',
        startLevelId: 'L2_terrace',
        endLevelId: 'L2_terrace',
        startPoint: [24.0, 9.8, 30.0],
        endPoint: [56.0, 9.8, 30.0],
        width: 4.2,
        deckThickness: 0.45,
      },
    ],
    verticalCirculation: [
      { id: 'esc_L0_L1', kind: 'escalator', fromLevelId: 'L0_ground', toLevelId: 'L1_gallery', horizontalRun: 9.0 },
      { id: 'stair_L1_L2', kind: 'stair', fromLevelId: 'L1_gallery', toLevelId: 'L2_terrace', horizontalRun: 6.0 },
      { id: 'lift_core', kind: 'elevator', fromLevelId: 'L0_ground', toLevelId: 'L2_terrace' },
    ],
    attachments: [
      { id: 'main_canopy', kind: 'canopy', hostId: 'L0_ground', supportType: 'tension_rods' },
      { id: 'apex_sign', kind: 'signage', hostId: 'L2_terrace', supportType: 'fascia_mount' },
    ],
  };
}

test('Valid multi-level mall + open courtyard + skybridge + vertical circulation passes contract', () => {
  const res = validateComplexContract(makeValidMallSpec());
  assert.equal(res.ok, true, `Expected valid mall spec, got errors: ${JSON.stringify(res.errors)}`);
});

test('Mutation proof: capping an open-air courtyard with a solid roof slab MUST fail', () => {
  const spec = makeValidMallSpec();
  // Remove courtyard hole from upper terrace -> illegally caps open-air park!
  spec.levels[2].voids = [];
  const res = validateComplexContract(spec);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.code === 'CAPPED_OPEN_AIR_VOID'));
});

test('Mutation proof: misaligned bridge elevation or landing floating in void MUST fail', () => {
  const sElev = makeValidMallSpec();
  sElev.bridges[0].endPoint[1] = 10.6; // 0.8m vertical disconnect!
  const rElev = validateComplexContract(sElev);
  assert.equal(rElev.ok, false);
  assert.ok(rElev.errors.some(e => e.code === 'BRIDGE_ELEVATION_MISMATCH'));

  const sVoid = makeValidMallSpec();
  sVoid.bridges[0].endPoint = [40.0, 9.8, 30.0]; // terminates in middle of open courtyard void!
  const rVoid = validateComplexContract(sVoid);
  assert.equal(rVoid.ok, false);
  assert.ok(rVoid.errors.some(e => e.code === 'BRIDGE_LANDING_OFF_SLAB'));
});

test('Mutation proof: impossible escalator slope, insufficient floor clearance & unsupported attachment MUST fail', () => {
  const spec = makeValidMallSpec();
  spec.levels[1].elevation = 2.0; // only 1.55m clearance from L0!
  spec.verticalCirculation[0].horizontalRun = 1.0; // > 60 deg escalator!
  spec.attachments[0].supportType = 'floating_magic';
  const res = validateComplexContract(spec);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some(e => e.code === 'INSUFFICIENT_FLOOR_CLEARANCE'));
  assert.ok(res.errors.some(e => e.code === 'EXCESSIVE_CIRC_SLOPE'));
  assert.ok(res.errors.some(e => e.code === 'UNSUPPORTED_ATTACHMENT'));
});
