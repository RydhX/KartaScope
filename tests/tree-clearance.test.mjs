import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_CR,
  WALL_CLEARANCE_M,
  MIN_TRUNK_WALL_CLEARANCE_M,
  computeTreeInstanceScale,
  effectiveCrownRadius,
  signedDistToPolygonWithHoles,
  resolveTreeBuildingClearance,
} from '../src/world/vegetation/tree-clearance.js';

test('tree-clearance: rejects any tree trunk inside solid building footprint or < 1.30 m from wall', () => {
  for (const sd of [-6.0, -0.1, 0.0, 0.45, 1.29]) {
    const res = resolveTreeBuildingClearance({
      sp: 6, // beringin
      src: 0,
      shr: 1.0,
      hAge: 0.7,
      signedDist: sd,
    });
    assert.equal(res.action, 'drop', `expected drop for signedDist=${sd}`);
  }
});

test('tree-clearance: downshifts wide beringin/trembesi on urban sidewalks so 3D crown never penetrates wall', () => {
  for (const sp of [6, 1, 10, 14, 0]) {
    for (const sd of [1.45, 1.85, 2.40, 3.20, 4.10, 5.50]) {
      const hAge = 0.82;
      const res = resolveTreeBuildingClearance({
        sp,
        src: 0,
        shr: 0.96,
        hAge,
        signedDist: sd,
        seed: sd * 13 + sp,
      });
      assert.notEqual(res.action, 'drop', `expected urban fit at sd=${sd} for sp=${sp}`);
      const gpuScale = computeTreeInstanceScale(0, hAge, res.shr, false);
      const actualEffR = effectiveCrownRadius(res.sp, gpuScale);
      assert.ok(
        actualEffR + WALL_CLEARANCE_M <= sd + 1e-5,
        `crown radius ${actualEffR.toFixed(3)} + ${WALL_CLEARANCE_M} exceeded signedDist ${sd} (sp=${sp}->${res.sp})`
      );
      if (sd < 3.0) {
        assert.ok(
          ![1, 6, 10, 14].includes(res.sp),
          `jungle giant sp=${res.sp} must not remain on narrow ${sd}m urban sidewalk`
        );
      }
    }
  }
});

test('tree-clearance: preserves full park giants in wide open parks without unnecessary shrinking', () => {
  const hAge = 0.65;
  const res = resolveTreeBuildingClearance({
    sp: 6, // beringin CR=8.0
    src: 0,
    shr: 1.0,
    hAge,
    signedDist: 16.0,
  });
  assert.equal(res.action, 'keep');
  assert.equal(res.sp, 6);
  assert.equal(res.shr, 1.0);
});

test('tree-clearance: signedDistToPolygonWithHoles treats open-air courtyards as exterior space bounded by inner walls', () => {
  const outer = [[0, 0], [40, 0], [40, 40], [0, 40]];
  const courtyardHole = [[10, 10], [30, 10], [30, 30], [10, 30]];

  // Inside solid roof slab between outer and hole -> negative signedDist
  const inSolid = signedDistToPolygonWithHoles(5, 20, outer, [courtyardHole]);
  assert.ok(inSolid.sd < 0, `expected negative sd inside solid wing, got ${inSolid.sd}`);
  assert.ok(Math.abs(inSolid.sd - (-5)) < 1e-6);

  // Center of open-air courtyard (20, 20) -> positive +10m clear of inner courtyard walls!
  const inCourt = signedDistToPolygonWithHoles(20, 20, outer, [courtyardHole]);
  assert.ok(Math.abs(inCourt.sd - 10) < 1e-6, `expected +10m courtyard clearance, got ${inCourt.sd}`);

  // Near west inner courtyard wall (12, 20) -> +2m clear, outward normal points +X into courtyard
  const nearInnerWall = signedDistToPolygonWithHoles(12, 20, outer, [courtyardHole]);
  assert.ok(Math.abs(nearInnerWall.sd - 2) < 1e-6);
  assert.ok(nearInnerWall.en[0] > 0.99, `expected normal pointing into courtyard (+X), got ${nearInnerWall.en}`);
});

test('tree-clearance: solver is 100% deterministic across repeated calls', () => {
  const a = resolveTreeBuildingClearance({ sp: 6, src: 0, shr: 1.05, hAge: 0.44, signedDist: 2.75, seed: 42 });
  const b = resolveTreeBuildingClearance({ sp: 6, src: 0, shr: 1.05, hAge: 0.44, signedDist: 2.75, seed: 42 });
  assert.deepEqual(a, b);
  assert.ok(SPEC_CR.length === 16);
  assert.ok(MIN_TRUNK_WALL_CLEARANCE_M >= 1.25);
});
