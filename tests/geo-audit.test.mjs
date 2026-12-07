import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createGeoAuditSession,
  runGeoAudit,
  auditGeometryTopology,
  auditConnectivity,
  auditCoplanarZFight,
  auditSolidOverlaps,
  auditGroundAndExclusions,
} from '../src/world/arch/geo-audit.js';

function makeBox(w, h, d, cx, cy, cz) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(cx, cy, cz);
  return g;
}

test('Valid connected multi-wing + dual-anchored skybridge assembly produces 0 defects', () => {
  const session = createGeoAuditSession({
    enabled: true,
    exclusions: [{ x0: 40, x1: 50, z0: -5, z1: 5, tag: 'driveway' }],
  });

  // Two grounded towers (embedded -0.15m) separated by 10m courtyard, linked by a bridge at y=8..9m
  session.record(makeBox(10, 20.15, 10, -10, 9.925, 0), { id: 'wing_west', role: 'building', closed: true, expectGrounded: true });
  session.record(makeBox(10, 20.15, 10, 10, 9.925, 0), { id: 'wing_east', role: 'building', closed: true, expectGrounded: true });
  // Bridge flush-touching x=-5 and x=+5 (zero deep overlap, exact flush contact)
  session.record(makeBox(10.04, 1.0, 4.0, 0, 8.5, 0), {
    id: 'skybridge_L2',
    role: 'bridge',
    closed: true,
    endAnchors: [[-5.0, 8.5, 0], [5.0, 8.5, 0]],
  });
  // Recessed glass (>= 0.50m behind spandrel) & spandrel flush on wing_west front face z=+5
  session.record(makeBox(6.0, 3.0, 0.1, -10, 5.0, 5.55), { id: 'spandrel', role: 'spandrel', closed: true, allowEmbed: true });
  session.record(makeBox(6.0, 3.0, 0.1, -10, 5.0, 5.05), { id: 'glass', role: 'glass', closed: true });
  // Connector pier flanking the glass pane cleanly (zero overlap along X)
  session.record(makeBox(0.4, 3.0, 0.6, -13.2, 5.0, 5.25), { id: 'pier', role: 'facade', closed: true, allowEmbed: true });

  const report = runGeoAudit(session);
  assert.equal(report.ok, true, `Expected 0 defects on valid assembly, got: ${JSON.stringify(report.defects)}`);
});

test('Mutation proof: floating detached element MUST trigger FLOATING_OR_DISCONNECTED', () => {
  const session = createGeoAuditSession({ enabled: true });
  session.record(makeBox(10, 10, 10, 0, 5, 0), { id: 'main_mass', closed: true });
  // Detached floating sign sitting 0.6m away from wall at y=6m
  session.record(makeBox(3, 1, 0.2, 0, 6, 5.7), { id: 'floating_sign', role: 'sign', closed: true });

  const defects = auditConnectivity(session.parts);
  assert.ok(defects.some(d => d.code === 'FLOATING_OR_DISCONNECTED' && d.partId === 'floating_sign'),
    `Expected FLOATING_OR_DISCONNECTED for floating_sign, got ${JSON.stringify(defects)}`);
});

test('Mutation proof: skybridge disconnected at one end MUST trigger DISCONNECTED_BRIDGE_END', () => {
  const session = createGeoAuditSession({ enabled: true });
  session.record(makeBox(10, 20, 10, -10, 10, 0), { id: 'wing_west', closed: true });
  session.record(makeBox(10, 20, 10, 10, 10, 0), { id: 'wing_east', closed: true });
  // Bridge connects to wing_west (-5) but stops 1.2m short of wing_east (+3.8 instead of +5)
  session.record(makeBox(8.8, 1.0, 4.0, -0.6, 8.5, 0), {
    id: 'broken_bridge',
    role: 'bridge',
    closed: true,
    endAnchors: [[-5.0, 8.5, 0], [3.8, 8.5, 0]],
  });

  const defects = auditConnectivity(session.parts);
  assert.ok(defects.some(d => d.code === 'DISCONNECTED_BRIDGE_END' && d.partId === 'broken_bridge'),
    `Expected DISCONNECTED_BRIDGE_END, got ${JSON.stringify(defects)}`);
});

test('Mutation proof: coplanar same-facing overlap MUST trigger COPLANAR_ZFIGHT (while flush stacking does NOT)', () => {
  const sBad = createGeoAuditSession({ enabled: true });
  // Two boxes sharing exact top plane y=5 with overlapping XZ area
  sBad.record(makeBox(6, 5, 6, 0, 2.5, 0), { id: 'slab_a', closed: true });
  sBad.record(makeBox(6, 5, 6, 2, 2.505, 0), { id: 'slab_b', closed: true });
  const zDefects = auditCoplanarZFight(sBad.parts);
  assert.ok(zDefects.some(d => d.code === 'COPLANAR_ZFIGHT'), `Expected COPLANAR_ZFIGHT, got ${JSON.stringify(zDefects)}`);

  // Control: Box B stacked flush on top of Box A (opposite-facing normals at y=5) must NOT trigger z-fight
  const sGood = createGeoAuditSession({ enabled: true });
  sGood.record(makeBox(6, 5, 6, 0, 2.5, 0), { id: 'floor_1', closed: true });
  sGood.record(makeBox(6, 5, 6, 0, 7.5, 0), { id: 'floor_2', closed: true });
  assert.equal(auditCoplanarZFight(sGood.parts).length, 0, 'Flush stacked floors must not false-positive z-fighting');
});

test('Mutation proof: glass recessed < 0.45m behind spandrel MUST trigger INSUFFICIENT_GLASS_RECESS', () => {
  const session = createGeoAuditSession({ enabled: true });
  session.record(makeBox(6, 3, 0.1, 0, 5, 5.20), { id: 'spandrel_outer', role: 'spandrel', closed: true });
  session.record(makeBox(6, 3, 0.1, 0, 5, 5.00), { id: 'glass_shallow', role: 'glass', closed: true }); // only 0.20m behind!
  const defects = auditCoplanarZFight(session.parts);
  assert.ok(defects.some(d => d.code === 'INSUFFICIENT_GLASS_RECESS'), `Expected INSUFFICIENT_GLASS_RECESS, got ${JSON.stringify(defects)}`);
});

test('Mutation proof: deep solid overlap MUST trigger ILLEGAL_OVERLAP (while <= 0.30m embed does NOT)', () => {
  const sBad = createGeoAuditSession({ enabled: true });
  sBad.record(makeBox(6, 6, 6, 0, 3, 0), { id: 'bldg_a', closed: true });
  sBad.record(makeBox(6, 6, 6, 3, 3, 0), { id: 'bldg_b', closed: true }); // 3m deep penetration!
  const overlaps = auditSolidOverlaps(sBad.parts);
  assert.ok(overlaps.some(d => d.code === 'ILLEGAL_OVERLAP'), `Expected ILLEGAL_OVERLAP, got ${JSON.stringify(overlaps)}`);

  // Control: shallow 0.20m structural anchor embed is legal
  const sEmbed = createGeoAuditSession({ enabled: true });
  sEmbed.record(makeBox(6, 6, 6, 0, 3, 0), { id: 'wall', closed: true });
  sEmbed.record(makeBox(2, 0.4, 2, 3.8, 3, 0), { id: 'beam', closed: true }); // overlaps x in [2.8, 3.0] = 0.20m
  assert.equal(auditSolidOverlaps(sEmbed.parts).length, 0);
});

test('Mutation proof: NaN vertex, degenerate triangle, inverted winding, floating base & sterile violation all fail', () => {
  const s = createGeoAuditSession({ enabled: true });

  const gNan = makeBox(1, 1, 1, 0, 0.5, 0);
  gNan.attributes.position.array[0] = Number.NaN;
  s.record(gNan, { id: 'nan_mesh' });

  const gDeg = new THREE.BufferGeometry();
  gDeg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0]), 3));
  s.record(gDeg, { id: 'deg_mesh' });

  // Inside-out closed box (invert triangle winding)
  const gInv = makeBox(2, 2, 2, 10, 1, 0).toNonIndexed();
  const pa = gInv.attributes.position.array;
  for (let i = 0; i < pa.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const tmp = pa[i + 3 + k];
      pa[i + 3 + k] = pa[i + 6 + k];
      pa[i + 6 + k] = tmp;
    }
  }
  s.record(gInv, { id: 'inverted_mesh', closed: true });

  const topo = auditGeometryTopology(s.parts);
  assert.ok(topo.some(d => d.code === 'NON_FINITE_VERTEX' && d.partId === 'nan_mesh'));
  assert.ok(topo.some(d => d.code === 'DEGENERATE_TRIANGLE' && d.partId === 'deg_mesh'));
  assert.ok(topo.some(d => d.code === 'INVERTED_WINDING' && d.partId === 'inverted_mesh'));

  // Floating base & exclusion violation
  const sG = createGeoAuditSession({ enabled: true });
  sG.record(makeBox(2, 2, 2, 0, 1.25, 0), { id: 'floating_col', expectGrounded: true }); // minY = +0.25m
  sG.record(makeBox(2, 2, 2, 5, 1.0, 0), { id: 'bad_bench', checkExclusions: true });
  const gDef = auditGroundAndExclusions(sG.parts, [{ x0: 3, x1: 7, z0: -2, z1: 2, tag: 'entrance_apron' }]);
  assert.ok(gDef.some(d => d.code === 'FLOATING_BASE' && d.partId === 'floating_col'));
  assert.ok(gDef.some(d => d.code === 'EXCLUSION_VIOLATION' && d.partId === 'bad_bench'));
});
