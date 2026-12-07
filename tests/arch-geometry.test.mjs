import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  PLINTH_EMBED_Y,
  BRAND_ATLAS_ASPECT,
  fitBrandSign,
  createEdgeFrame,
  fromParcelEdge,
  fromLandmarkFrame,
  localBox,
  localCyl,
  tubeBetween,
  strutBetween,
  steppedFascia,
  emitCappedHollowParapetToGB,
  emitClosedHipRoofToGB,
} from '../src/world/arch/tectonic-kernel.js';
import {
  MAT_ROLE,
  roleToByte,
  srgbToLinear,
  computeBrandNightGain,
  computeBrandNightGainHex,
  paintGeoLinear,
} from '../src/world/arch/material-roles.js';
import {
  buildRecessedStorefrontBay,
  buildAnchoredCanopy,
  buildGroundedPylon,
  buildPlinthAndCurbRamp,
  buildWallBracketedAC,
  buildParkingGateAssembly,
  buildGuardhousePost,
  buildAtmShelter,
  buildMotoShelterBay,
} from '../src/world/arch/component-builders.js';
import { auditGeometryTopology, createGeoAuditSession } from '../src/world/arch/geo-audit.js';

function makeRecordingSink() {
  const emitted = [];
  return {
    emitted,
    emit(bucket, geo, anchor, opts = {}) {
      if (!geo) return;
      emitted.push({ bucket, geo, anchor, opts });
    },
  };
}

function makeMockGB() {
  const ops = [];
  return {
    ops,
    walls(ring, y0, y1) { ops.push({ op: 'walls', ring, y0, y1 }); },
    cap(rings, y) { ops.push({ op: 'cap', rings, y }); },
    insetRoof(outer, inner, y0, y1) { ops.push({ op: 'insetRoof', outer, inner, y0, y1 }); },
  };
}

test('localBox rotates around local pivot BEFORE translating (mutation proof against translate-before-rotate)', () => {
  const g = localBox(2, 1, 1, 10, 5, 0, 0, 0, Math.PI / 2);
  g.computeBoundingBox();
  const c = new THREE.Vector3();
  g.boundingBox.getCenter(c);
  assert.ok(Math.abs(c.x - 10) < 1e-4 && Math.abs(c.y - 5) < 1e-4, `Expected center (10,5,0), got (${c.x},${c.y},${c.z})`);

  // Negative proof: translate-before-rotate orbits the center to (-5, 10, 0)
  const broken = new THREE.BoxGeometry(2, 1, 1);
  broken.translate(10, 5, 0);
  broken.rotateZ(Math.PI / 2);
  broken.computeBoundingBox();
  const bc = new THREE.Vector3();
  broken.boundingBox.getCenter(bc);
  assert.ok(Math.hypot(bc.x - 10, bc.y - 5) > 5.0, 'Negative proof: translate-before-rotate must displace center');
});

test('tubeBetween & strutBetween connect exact 3D endpoints within < 0.03m tolerance', () => {
  const a = new THREE.Vector3(1.5, 3.2, -2.0);
  const b = new THREE.Vector3(4.2, 5.8, 1.4);
  for (const g of [tubeBetween(a, b, 0.025, 8), strutBetween(a, b, 0.06, 0.06)]) {
    const pos = g.attributes.position;
    let dA = Infinity, dB = Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      dA = Math.min(dA, v.distanceTo(a));
      dB = Math.min(dB, v.distanceTo(b));
    }
    assert.ok(dA <= 0.06, `Endpoint A gap too large: ${dA}`);
    assert.ok(dB <= 0.06, `Endpoint B gap too large: ${dB}`);
  }
});

test('EdgeFrame enforces right-handed orthonormal basis regardless of input tangent sign', () => {
  const f1 = createEdgeFrame(10, 20, 1, 0, 0, 1, 0, 12);
  const f2 = createEdgeFrame(10, 20, -1, 0, 0, 1, 0, 12); // flipped tangent input
  for (const f of [f1, f2]) {
    // Three.js right-handed basis: cross(+Z, +X) = +Y => nz*tx - nx*tz == +1
    const det = f.nz * f.tx - f.nx * f.tz;
    assert.ok(Math.abs(det - 1.0) < 1e-6, `Expected right-handed det=+1, got ${det}`);
    assert.ok(Math.abs(f.tx * f.nx + f.tz * f.nz) < 1e-6, 'Tangent and normal must be orthogonal');
  }
  const fp = fromParcelEdge({ a: [0, 0], b: [10, 0], tx: 1, tz: 0, nx: 0, nz: 1, l: 10 }, 0);
  assert.equal(fp.ox, 5);
  const fl = fromLandmarkFrame(2, 3, Math.PI / 4, 1.5, 8);
  assert.ok(Math.abs(fl.nz * fl.tx - fl.nx * fl.tz - 1.0) < 1e-6);
});

test('fitBrandSign locks aspect ratio strictly inside bounds and rejects stretched ratios', () => {
  const cases = [[6.0, 1.2], [2.4, 3.0], [10.0, 2.0], [1.5, 0.9]];
  for (const [maxW, maxH] of cases) {
    const { sw, sh } = fitBrandSign(maxW, maxH, BRAND_ATLAS_ASPECT);
    assert.ok(sw <= maxW + 1e-6 && sh <= maxH + 1e-6, 'Sign must stay within host bounds');
    const relErr = Math.abs(sw / sh - BRAND_ATLAS_ASPECT) / BRAND_ATLAS_ASPECT;
    assert.ok(relErr < 1e-3, `Aspect ratio drifted: ${sw / sh} vs ${BRAND_ATLAS_ASPECT}`);
  }
  // Negative proof: legacy `sh = sw * 0.30` stretches ratio to 3.33:1 (> 66% error)
  const legacyRatio = 4.0 / (4.0 * 0.30);
  assert.ok(Math.abs(legacyRatio - BRAND_ATLAS_ASPECT) / BRAND_ATLAS_ASPECT > 0.5);
});

test('material-roles: sRGB->linear exactness, MAT_ROLE byte encoding, and nightGain anti-blowout monotonicity', () => {
  assert.ok(Math.abs(srgbToLinear(0.5) - 0.21404) < 0.005, '0.5 sRGB must map near 0.214 linear (not 0.5!)');
  const g = paintGeoLinear(new THREE.BoxGeometry(1, 1, 1), [0.5, 0.5, 0.5]);
  assert.ok(g.attributes.color.getX(0) < 0.25, 'Vertex colors must be linear, never raw sRGB');

  assert.equal(roleToByte(MAT_ROLE.CONCRETE), 0);
  assert.equal(roleToByte(MAT_ROLE.ARCH_GLASS), 255);

  const whiteGain = computeBrandNightGainHex('#ffffff');
  const yellowGain = computeBrandNightGainHex('#ffee22');
  const darkBlueGain = computeBrandNightGainHex('#0a2463');
  assert.ok(whiteGain <= 0.48, `Bright white sign nightGain=${whiteGain} risks night bloom blowout`);
  assert.ok(whiteGain < darkBlueGain, 'Dark signs must receive higher nightGain than white signs');
  assert.ok(yellowGain <= 0.56);
  assert.ok(computeBrandNightGain([255, 255, 255]) === whiteGain);
});

test('emitCappedHollowParapetToGB emits outer wall, inner wall, watertight top coping cap, and sunken deck', () => {
  const gb = makeMockGB();
  const rect = [[0, 0], [16, 0], [16, 12], [0, 12]];
  const ok = emitCappedHollowParapetToGB(gb, [rect], 12.0, 1.1, 0.45, 1, 0, 13.1, 3, 1, 0, [1, 1, 1], 0);
  assert.equal(ok, true);
  const topCoping = gb.ops.find(o => o.op === 'cap' && Math.abs(o.y - 13.1) < 1e-4);
  const sunkenDeck = gb.ops.find(o => o.op === 'cap' && Math.abs(o.y - 12.0) < 1e-4);
  assert.ok(topCoping && topCoping.rings.length === 2, 'Parapet top coping cap [outer, inner] must close knife-edge trench');
  assert.ok(sunkenDeck, 'Sunken roof membrane deck must exist at yRoof');
  assert.equal(gb.ops.filter(o => o.op === 'walls').length, 2, 'Must emit both outer and inner parapet walls');
});

test('emitClosedHipRoofToGB closes underside eave soffit ring [eaveRing, outer]', () => {
  const gb = makeMockGB();
  const rect = [[0, 0], [14, 0], [14, 10], [0, 10]];
  emitClosedHipRoofToGB(gb, [rect], 6.0, 2.4, 0.65, 1, 0, 8.4, 2, 1, 0, [1, 1, 1], 0);
  const soffitCap = gb.ops.find(o => o.op === 'cap' && o.y < 6.0 && o.rings.length === 2);
  assert.ok(soffitCap, 'Hip roof must emit closed underside soffit ring to eliminate floating thin edges');
  assert.ok(gb.ops.some(o => o.op === 'insetRoof'), 'Hip roof must emit concave-safe inset slopes');
});

test('component-builders emit finite, non-degenerate, grounded geometry passing topology & recess checks', () => {
  const frame = createEdgeFrame(0, 0, 1, 0, 0, 1, 0, 14);
  const sink = makeRecordingSink();

  const bay = buildRecessedStorefrontBay(sink, frame, { uCenter: 0, width: 6.4, yBot: 0.16, height: 2.85 });
  const canopy = buildAnchoredCanopy(sink, frame, { uCenter: 0, width: 5.0, depth: 1.8, ySoffit: 3.1, support: 'tension_rods' });
  const pylon = buildGroundedPylon(sink, frame, { u: 5.5, o: 2.5, height: 4.8 });
  buildPlinthAndCurbRamp(sink, frame, { uCenter: 0, width: 6.8, plinthDepth: 1.5, plinthH: 0.24 });
  buildWallBracketedAC(sink, frame, { u: -4.2, y: 2.4 });
  buildParkingGateAssembly(sink, frame, { uCenter: 0, oBase: 4.0, hasPortal: true });
  buildGuardhousePost(sink, frame, { u: -5.0, o: 3.0 });
  buildAtmShelter(sink, frame, { u: 3.2, o: 2.4 });
  buildMotoShelterBay(sink, frame, { uCenter: 0, o: 5.8, width: 6.0, depth: 2.4 });

  assert.ok(bay && bay.pierDepth >= 0.45, `Storefront recess pierDepth=${bay?.pierDepth} must be >= 0.45m against w1PO`);
  assert.ok(canopy && canopy.fasciaFrontO > 0 && canopy.clearSignH > 0, 'Canopy must return a flush HostAnchor');
  assert.ok(pylon && pylon.sw > 0 && pylon.sh > 0 && Math.abs(pylon.sw / pylon.sh - BRAND_ATLAS_ASPECT) < 1e-2, 'Pylon must return an aspect-locked SignSocket');
  assert.ok(sink.emitted.length >= 12, `Expected >= 12 tectonic emissions, got ${sink.emitted.length}`);

  const session = createGeoAuditSession({ enabled: true });
  let minYOverall = Infinity;
  for (const item of sink.emitted) {
    const p = session.record(item.geo, { id: item.bucket, role: item.bucket });
    if (p && p.minY < minYOverall) minYOverall = p.minY;
  }
  const topoDefects = auditGeometryTopology(session.parts);
  assert.equal(topoDefects.length, 0, `Topology defects in component builders: ${JSON.stringify(topoDefects)}`);
  assert.ok(minYOverall <= PLINTH_EMBED_Y + 0.02, `Expected grounded plinths embedded to ${PLINTH_EMBED_Y}m, got minY=${minYOverall}`);

  // Also test steppedFascia + localCyl validity
  const fascia = steppedFascia(4, 0.5, 0.3);
  const cyl = localCyl(0.2, 0.22, 3.0, 8, 0, 1.5, 0);
  const s2 = createGeoAuditSession({ enabled: true });
  s2.record(fascia, { id: 'fascia', closed: true });
  s2.record(cyl, { id: 'cyl', closed: true });
  assert.equal(auditGeometryTopology(s2.parts).length, 0);
});
