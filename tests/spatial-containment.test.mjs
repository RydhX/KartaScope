import test from 'node:test';
import assert from 'node:assert/strict';
import {
  safeInset,
  safeRoofBox,
  dominantWallAngle,
  distToRingBoundary,
  pointInRing,
  ringSignedArea,
} from '../src/world/arch/tectonic-kernel.js';
import {
  ParcelOccupancyLedger,
  registerParcelExclusion,
} from '../src/world/arch/parcel-ledger.js';

// Concave L-shaped building footprint (aligned to 0 / 90 deg walls)
const L_RING = [
  [0, 0], [36, 0], [36, 14], [14, 14], [14, 34], [0, 34],
];

// Rectangular building with a central open-air courtyard hole
const COURTYARD_OUTER = [[0, 0], [44, 0], [44, 36], [0, 36]];
const COURTYARD_HOLE = [[12, 10], [32, 10], [32, 26], [12, 26]];

test('safeInset preserves winding and containment, and returns null on narrow bowtie-prone footprints', () => {
  const valid = safeInset(COURTYARD_OUTER, 2.0);
  assert.ok(valid && valid.length === 4);
  assert.ok(ringSignedArea(valid) * ringSignedArea(COURTYARD_OUTER) > 0, 'Winding must be preserved');
  for (const [x, z] of valid) {
    assert.equal(pointInRing(x, z, COURTYARD_OUTER), true, 'Every inset vertex must lie inside outer ring');
  }

  // Negative/edge proof: narrow 2.5m strip inset by 1.5m would self-intersect -> MUST return null
  const narrowStrip = [[0, 0], [20, 0], [20, 2.5], [0, 2.5]];
  assert.equal(safeInset(narrowStrip, 1.5), null, 'Over-inset narrow strip must return null rather than bowtie');
});

test('dominantWallAngle stays orthogonal on concave L-shaped buildings (vs PCA diagonal drift)', () => {
  const ang = dominantWallAngle(L_RING);
  const mod90 = Math.abs(((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
  const errDeg = Math.min(mod90, Math.PI / 2 - mod90) * (180 / Math.PI);
  assert.ok(errDeg < 1.0, `Expected wall-aligned angle within 1 deg, got ${errDeg.toFixed(2)} deg`);

  // Rotated L-ring by 30 degrees must track 30 deg mod 90
  const rad = Math.PI / 6;
  const c = Math.cos(rad), s = Math.sin(rad);
  const rotL = L_RING.map(([x, z]) => [x * c - z * s, x * s + z * c]);
  const rAng = dominantWallAngle(rotL);
  const diff = Math.abs((((rAng - rad) % (Math.PI / 2)) + Math.PI * 1.5) % (Math.PI / 2) - Math.PI / 4);
  const rErrDeg = Math.abs(diff - Math.PI / 4) * (180 / Math.PI);
  assert.ok(rErrDeg < 1.5, `Expected rotated L-ring angle ~30 deg, error=${rErrDeg.toFixed(2)} deg`);
});

test('safeRoofBox enforces >= 1.8m margin inside concave L-ring and never overhangs courtyard holes', () => {
  for (const [label, ring, holes] of [
    ['L-ring', L_RING, null],
    ['Courtyard building', COURTYARD_OUTER, [COURTYARD_HOLE]],
  ]) {
    const box = safeRoofBox(ring, { margin: 1.8, holes, minW: 3.0, minD: 2.5 });
    assert.ok(box, `${label}: expected valid roof box`);

    const hw = box.pw * 0.5;
    const hd = box.pd * 0.5;
    const corners = [
      [box.cu - hw, box.cv - hd],
      [box.cu + hw, box.cv - hd],
      [box.cu + hw, box.cv + hd],
      [box.cu - hw, box.cv + hd],
    ];
    for (const [u, v] of corners) {
      const [wx, wz] = box.fr.P(u, v);
      assert.equal(pointInRing(wx, wz, ring), true, `${label}: roof box corner escaped outer footprint`);
      if (holes) {
        for (const h of holes) {
          assert.equal(pointInRing(wx, wz, h), false, `${label}: roof box corner overhung courtyard hole!`);
        }
      }
      const clearance = distToRingBoundary(wx, wz, ring, holes);
      assert.ok(clearance >= 1.75, `${label}: corner clearance ${clearance.toFixed(2)}m violated >= 1.8m margin`);
    }
  }

  // Negative proof: tiny 4m x 4m roof cannot satisfy 1.8m margin + 3.2m minW -> MUST return null
  const tiny = [[0, 0], [4, 0], [4, 4], [0, 4]];
  assert.equal(safeRoofBox(tiny, { margin: 1.8 }), null, 'Tiny footprint must return null instead of overhanging');
});

test('ParcelOccupancyLedger prevents overlapping forecourt reservations & registerParcelExclusion deduplicates', () => {
  const ledger = new ParcelOccupancyLedger(20, 8);
  assert.equal(ledger.tryReserve(-2, 2, 0.5, 3.0, 'canopy'), true);
  // Negative proof: overlapping reservation must fail
  assert.equal(ledger.tryReserve(0, 4, 1.0, 3.5, 'pylon'), false, 'Overlapping pylon must be rejected');
  // Non-overlapping slot succeeds
  const slotU = ledger.findFreeSlotU(1.5, 0.5, 3.0, -9, 9);
  assert.ok(slotU !== null && Math.abs(slotU) > 2.5, 'Free slot must lie outside reserved canopy zone');
  assert.equal(ledger.tryReserve(slotU - 0.75, slotU + 0.75, 0.5, 3.0, 'pylon'), true);

  const ctx = {};
  registerParcelExclusion(ctx, 100, -200, 6, 4, 0, 'mall_gate');
  registerParcelExclusion(ctx, 101, -200.5, 6, 4, 0, 'mall_gate_dup'); // within 2.8m -> deduped
  assert.equal(ctx.CUSTOM_STERILE_RECTS.length, 1);
  assert.equal(ctx.CUSTOM_STERILE_RECTS[0].x0, 94);
  assert.equal(ctx.CUSTOM_STERILE_RECTS[0].x1, 106);
});
