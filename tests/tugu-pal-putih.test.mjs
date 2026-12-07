import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createResourceRegistry } from '../src/core/resource-registry.js';
import { PLINTH_EMBED_Y } from '../src/world/arch/tectonic-kernel.js';
import {
  DISTRICT_MANIFEST,
  disposeAllDistricts,
  disposeDistrict,
  getDistrictBuildingExclusions,
  loadDistrict,
} from '../src/world/districts/registry.js';
import {
  TUGU_LANDMARK_ID,
  TUGU_OFFSET_X,
  TUGU_OFFSET_Z,
  TUGU_OSM_ISLAND_ID,
  TUGU_TOTAL_HEIGHT_M,
  resolveTuguAnchor,
} from '../src/world/landmarks/tugu-pal-putih.js';

function makeMockCtx(groundY = 1.25, opts = {}) {
  const scene = new THREE.Scene();
  const FT = [];
  const ox = opts.centerX ?? TUGU_OFFSET_X;
  const oz = opts.centerZ ?? TUGU_OFFSET_Z;
  const qd = 0.5;
  const toQ = (v) => Math.round(v / qd);
  return {
    scene,
    state: {},
    FT,
    PICK: [],
    Qd: qd,
    REC: {
      a: opts.withOsmIsland
        ? [{
            id: TUGU_OSM_ISLAND_ID,
            n: 'Tugu Pal Putih Yogyakarta',
            r: [[
              toQ(ox - 7), toQ(oz - 7),
              toQ(ox + 7), toQ(oz - 7),
              toQ(ox + 7), toQ(oz + 7),
              toQ(ox - 7), toQ(oz + 7),
            ]],
          }]
        : [],
      r: [],
      b: [
        // Overlapping OSM footprint right at Tugu roundabout center
        { id: 'w_tugu_overlap', r: [[toQ(ox - 1), toQ(oz - 1), toQ(ox + 1), toQ(oz - 1), toQ(ox + 1), toQ(oz + 1), toQ(ox - 1), toQ(oz + 1)]] },
        // Distant shophouse outside Tugu exclusion radius (35 m away)
        { id: 'w_far_ruko', r: [[toQ(ox + 35), toQ(oz), toQ(ox + 40), toQ(oz), toQ(ox + 40), toQ(oz + 5), toQ(ox + 35), toQ(oz + 5)]] },
      ],
    },
    resources: createResourceRegistry(),
    getGroundY: (x, z) => groundY + (x * 0.001 + z * 0.001),
    addFeat: (kind, rec, c, top) => {
      FT.push({ kind, rec, c, top });
      return FT.length - 1;
    },
    setMeta: (geo, fid) => {
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) arr.set([fid, 0, -1, 0], i * 4);
      geo.setAttribute('aMeta', new THREE.BufferAttribute(arr, 4));
      return geo;
    },
    shadowRegistry: { dirty: false, markDirty() { this.dirty = true; } },
    _feats: FT,
  };
}

test('Tugu Pal Putih registers in Stage 0 manifest with building exclusion at roundabout centroid', () => {
  const entry = DISTRICT_MANIFEST.find(d => d.id === TUGU_LANDMARK_ID);
  assert.ok(entry, 'tugu-pal-putih must be registered in DISTRICT_MANIFEST');
  assert.equal(entry.stage, 0);
  assert.equal(entry.enabled, true);
  assert.equal(typeof entry.loader, 'function');

  const exclusions = getDistrictBuildingExclusions();
  const tuguEx = exclusions.find(e => e.id === TUGU_LANDMARK_ID);
  assert.ok(tuguEx, 'tugu-pal-putih must expose a building exclusion zone');
  assert.equal(tuguEx.x, TUGU_OFFSET_X);
  assert.equal(tuguEx.z, TUGU_OFFSET_Z);
  assert.ok(tuguEx.r >= 10, 'exclusion radius must cover the monument plaza');
});

test('resolveTuguAnchor uses OSM island centroid when loaded and falls back to calibrated offset', () => {
  const fallback = resolveTuguAnchor({ REC: { a: [], r: [] }, Qd: 0.5 });
  assert.equal(fallback.source, 'fallback-offset');
  assert.equal(fallback.x, TUGU_OFFSET_X);
  assert.equal(fallback.z, TUGU_OFFSET_Z);

  const liveCtx = makeMockCtx(0, { withOsmIsland: true, centerX: 8.0, centerZ: 1.0 });
  const live = resolveTuguAnchor(liveCtx);
  assert.equal(live.source, 'osm-island');
  assert.ok(Math.abs(live.x - 8.0) < 0.05);
  assert.ok(Math.abs(live.z - 1.0) < 0.05);
});

test('Tugu Pal Putih grounds to terrain, stays lean, suppresses overlapping OSM buildings, and disposes cleanly', async () => {
  disposeAllDistricts();
  const groundY = 2.35;
  const ctx = makeMockCtx(groundY);

  const handle = await loadDistrict(TUGU_LANDMARK_ID, ctx);
  assert.ok(handle, 'loadDistrict(tugu-pal-putih) must return a valid handle');

  assert.equal(handle.id, TUGU_LANDMARK_ID);
  const expectedGroundY = ctx.getGroundY(TUGU_OFFSET_X, TUGU_OFFSET_Z);
  assert.deepEqual(handle.position, [TUGU_OFFSET_X, expectedGroundY, TUGU_OFFSET_Z]);
  assert.equal(ctx.scene.children.includes(handle.group), true);
  assert.equal(handle.meshes.length, 4, 'should merge into 4 lean material draw calls');
  assert.ok(handle.triangleCount > 200 && handle.triangleCount <= 3000, `triangle budget exceeded: ${handle.triangleCount}`);

  // Verify finite vertex coordinates & exact grounding with PLINTH_EMBED_Y
  const box = new THREE.Box3();
  handle.group.updateMatrixWorld(true);
  for (const m of handle.meshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.array.length; i++) {
      assert.ok(Number.isFinite(pos.array[i]), 'all vertex positions must be finite');
    }
    box.expandByObject(m);
  }
  assert.ok(Math.abs(box.min.y - (expectedGroundY + PLINTH_EMBED_Y)) < 0.02, `expected minY=${expectedGroundY + PLINTH_EMBED_Y}, got ${box.min.y}`);
  assert.ok(box.max.y >= expectedGroundY + TUGU_TOTAL_HEIGHT_M - 0.5 && box.max.y <= expectedGroundY + TUGU_TOTAL_HEIGHT_M + 0.5, `unexpected top height ${box.max.y - expectedGroundY}`);

  // Verify OSM overlap suppression & parcel exclusion
  assert.equal(ctx.REC.b[0]._skipOverlap, true, 'overlapping OSM building at origin must be suppressed');
  assert.equal(ctx.REC.b[1]._skipOverlap, undefined, 'distant OSM building must remain untouched');
  assert.ok(ctx.CUSTOM_STERILE_RECTS?.some(r => r.tag === TUGU_LANDMARK_ID), 'must register parcel exclusion');
  assert.equal(ctx.PICK.length, 4);
  assert.equal(ctx.shadowRegistry.dirty, true);

  // Verify 4-arg addFeat registration for Pick Mode tooltip/focus compatibility
  assert.equal(ctx.FT.length, 1, 'must register 1 feature entry in FT');
  const feat = ctx.FT[0];
  assert.equal(feat.kind, 'm');
  assert.equal(feat.rec.id, TUGU_LANDMARK_ID);
  assert.equal(typeof feat.rec.n, 'string');
  assert.ok(feat.rec.n.length > 0);
  assert.equal(feat.rec.t, 'monument');
  assert.equal(feat.rec.h, TUGU_TOTAL_HEIGHT_M);
  assert.deepEqual(feat.c, [TUGU_OFFSET_X, TUGU_OFFSET_Z]);
  assert.equal(feat.top, expectedGroundY + TUGU_TOTAL_HEIGHT_M);
  assert.equal(typeof feat.note, 'string');

  // Verify ResourceRegistry tracking before dispose
  const before = ctx.resources.getSummary();
  assert.equal(before.totals.geometries, 4);
  assert.equal(before.totals.materials, 4);

  // Dispose via registry and verify zero leaks
  assert.equal(disposeDistrict(TUGU_LANDMARK_ID), true);
  assert.equal(ctx.scene.children.includes(handle.group), false);
  assert.equal(ctx.PICK.length, 0);
  const after = ctx.resources.getSummary();
  assert.equal(after.scopeCount, 0);
  assert.equal(after.totals.geometries, 0);
  assert.equal(after.totals.materials, 0);
});
