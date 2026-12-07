import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toXZ } from '../src/config/city-config.js';
import { createResourceRegistry } from '../src/core/resource-registry.js';
import { PLINTH_EMBED_Y } from '../src/world/arch/tectonic-kernel.js';
import {
  DISTRICT_MANIFEST,
  disposeAllDistricts,
  disposeDistrict,
  getDistrictBuildingExclusions,
  loadDistrict,
  loadStage0Districts,
} from '../src/world/districts/registry.js';
import {
  BALAIRUNG_LAT,
  BALAIRUNG_LON,
  BALAIRUNG_OSM_ID,
  BALAIRUNG_SUPPRESS_RADIUS_M,
  BUNDARAN_LAT,
  BUNDARAN_LON,
  BUNDARAN_OSM_ISLAND_ID,
  BUNDARAN_SUPPRESS_RADIUS_M,
  PANCASILA_PLAZA_OSM_ID,
  UGM_BALAIRUNG_HEIGHT_M,
  UGM_LANDMARK_ID,
  resolveUgmAnchors,
} from '../src/world/landmarks/ugm-campus.js';

function makeMockCtx(baseGroundY = 5.2, opts = {}) {
  const scene = new THREE.Scene();
  const FT = [];
  const qd = 0.5;
  const toQ = (v) => Math.round(v / qd);
  const [bx, bz] = toXZ(BALAIRUNG_LON, BALAIRUNG_LAT);
  const [rx, rz] = toXZ(BUNDARAN_LON, BUNDARAN_LAT);
  const rect = (cx, cz, half) => [[
    toQ(cx - half), toQ(cz - half),
    toQ(cx + half), toQ(cz - half),
    toQ(cx + half), toQ(cz + half),
    toQ(cx - half), toQ(cz + half),
  ]];

  return {
    scene,
    state: {},
    FT,
    PICK: [],
    Qd: qd,
    REC: {
      a: opts.withOsm
        ? [
            { id: PANCASILA_PLAZA_OSM_ID, n: '', r: rect(1176, -1322.5, 11) },
            { id: BUNDARAN_OSM_ISLAND_ID, n: '', r: rect(1000.5, -763, 9.5) },
          ]
        : [],
      r: [],
      b: [
        // Overlapping OSM footprint right at Balairung/GSP center
        { id: BALAIRUNG_OSM_ID, n: 'Grha Sabha Pramana UGM', r: rect(bx, bz, 32) },
        // Overlapping OSM footprint at Bundaran UGM center
        { id: 'w_bundaran_overlap', r: rect(rx, rz, 4) },
        // Distant campus building outside all UGM exclusion radii (120 m east of Balairung)
        { id: 'w_feb_far', r: rect(bx + 120, bz, 15) },
      ],
    },
    resources: createResourceRegistry(),
    // Gentle Merapi-to-South-Coast slope (~8 m per km) to verify per-anchor terrain grounding
    getGroundY: (x, z) => baseGroundY - z * 0.008 + x * 0.0005,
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

test('UGM Campus registers in Stage 0 manifest with building exclusions for Balairung and Bundaran', () => {
  const entry = DISTRICT_MANIFEST.find(d => d.id === UGM_LANDMARK_ID);
  assert.ok(entry, 'ugm-campus must be registered in DISTRICT_MANIFEST');
  assert.equal(entry.stage, 0);
  assert.equal(entry.enabled, true);
  assert.equal(typeof entry.loader, 'function');

  const exclusions = getDistrictBuildingExclusions().filter(e => e.id === UGM_LANDMARK_ID);
  assert.ok(exclusions.length >= 2, 'ugm-campus must expose exclusions for Balairung and Bundaran');

  const [bx, bz] = toXZ(BALAIRUNG_LON, BALAIRUNG_LAT);
  const [rx, rz] = toXZ(BUNDARAN_LON, BUNDARAN_LAT);
  assert.ok(exclusions.some(e => Math.hypot(e.x - bx, e.z - bz) < 1 && e.r >= BALAIRUNG_SUPPRESS_RADIUS_M - 1));
  assert.ok(exclusions.some(e => Math.hypot(e.x - rx, e.z - rz) < 1 && e.r >= BUNDARAN_SUPPRESS_RADIUS_M - 1));
});

test('resolveUgmAnchors uses OSM centroids when loaded and falls back to city-config toXZ', () => {
  const fallback = resolveUgmAnchors({ REC: { a: [], b: [], r: [] }, Qd: 0.5 });
  const [bx, bz] = toXZ(BALAIRUNG_LON, BALAIRUNG_LAT);
  const [rx, rz] = toXZ(BUNDARAN_LON, BUNDARAN_LAT);

  assert.equal(fallback.balairung.source, 'fallback-config');
  assert.ok(Math.abs(fallback.balairung.x - bx) < 1e-6);
  assert.ok(Math.abs(fallback.balairung.z - bz) < 1e-6);
  assert.equal(fallback.bundaran.source, 'fallback-config');
  assert.ok(Math.abs(fallback.bundaran.x - rx) < 1e-6);
  assert.ok(Math.abs(fallback.bundaran.z - rz) < 1e-6);

  const liveCtx = makeMockCtx(5.0, { withOsm: true });
  const live = resolveUgmAnchors(liveCtx);
  assert.equal(live.balairung.source, 'osm-building');
  assert.equal(live.pancasilaPlaza.source, 'osm-plaza');
  assert.equal(live.bundaran.source, 'osm-roundabout');
  assert.ok(Math.abs(live.bundaran.x - 1000.5) < 0.05);
  assert.ok(Math.abs(live.bundaran.z - (-763)) < 0.05);
});

test('UGM Campus grounds per-anchor on sloped terrain, stays lean, suppresses OSM overlaps, and disposes cleanly', async () => {
  disposeAllDistricts();
  const ctx = makeMockCtx(4.0, { withOsm: true });

  const handle = await loadDistrict(UGM_LANDMARK_ID, ctx);
  assert.ok(handle, 'loadDistrict(ugm-campus) must return a valid handle');
  assert.equal(handle.id, UGM_LANDMARK_ID);
  assert.equal(ctx.scene.children.includes(handle.group), true);
  assert.equal(handle.meshes.length, 5, 'should merge into 5 lean material draw calls');
  assert.ok(handle.triangleCount > 300 && handle.triangleCount <= 4500, `triangle budget exceeded: ${handle.triangleCount}`);

  // Verify finite vertex coordinates & exact grounding on sloped terrain
  const box = new THREE.Box3();
  handle.group.updateMatrixWorld(true);
  for (const m of handle.meshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.array.length; i++) {
      assert.ok(Number.isFinite(pos.array[i]), 'all vertex positions must be finite');
    }
    box.expandByObject(m);
  }
  const minGroundY = Math.min(
    handle.anchors.balairung.groundY,
    handle.anchors.pancasilaPlaza.groundY,
    handle.anchors.bundaran.groundY,
  );
  assert.ok(
    Math.abs(box.min.y - (minGroundY + PLINTH_EMBED_Y)) < 0.05,
    `expected lowest embedded plinth near ${minGroundY + PLINTH_EMBED_Y}, got ${box.min.y}`,
  );
  assert.ok(
    Math.abs(box.max.y - (handle.anchors.balairung.groundY + UGM_BALAIRUNG_HEIGHT_M)) < 0.35,
    `unexpected Balairung top height ${box.max.y - handle.anchors.balairung.groundY}`,
  );

  // Verify OSM overlap suppression & parcel exclusions
  assert.equal(ctx.REC.b[0]._skipOverlap, true, 'Balairung OSM footprint must be suppressed');
  assert.equal(ctx.REC.b[1]._skipOverlap, true, 'Bundaran OSM footprint must be suppressed');
  assert.equal(ctx.REC.b[2]._skipOverlap, undefined, 'distant campus building must remain untouched');
  assert.ok(ctx.CUSTOM_STERILE_RECTS?.some(r => r.tag === `${UGM_LANDMARK_ID}:balairung`));
  assert.ok(ctx.CUSTOM_STERILE_RECTS?.some(r => r.tag === `${UGM_LANDMARK_ID}:bundaran`));
  assert.equal(ctx.PICK.length, 5);
  assert.equal(ctx.shadowRegistry.dirty, true);

  // Verify 4-arg addFeat registration for Pick Mode tooltip/focus compatibility
  assert.equal(ctx.FT.length, 1, 'must register 1 feature entry in FT');
  const feat = ctx.FT[0];
  assert.equal(feat.kind, 'b');
  assert.equal(feat.rec.id, UGM_LANDMARK_ID);
  assert.equal(typeof feat.rec.n, 'string');
  assert.ok(feat.rec.n.includes('Universitas Gadjah Mada'));
  assert.equal(feat.rec.t, 'university');
  assert.equal(feat.rec.h, UGM_BALAIRUNG_HEIGHT_M);
  assert.deepEqual(feat.c, [handle.anchors.balairung.x, handle.anchors.balairung.z]);
  assert.equal(feat.top, handle.anchors.balairung.groundY + UGM_BALAIRUNG_HEIGHT_M);
  assert.equal(typeof feat.note, 'string');

  // Verify ResourceRegistry tracking before dispose
  const before = ctx.resources.getSummary();
  assert.equal(before.totals.geometries, 5);
  assert.equal(before.totals.materials, 5);

  // Dispose via registry and verify zero leaks
  assert.equal(disposeDistrict(UGM_LANDMARK_ID), true);
  assert.equal(ctx.scene.children.includes(handle.group), false);
  assert.equal(ctx.PICK.length, 0);
  const after = ctx.resources.getSummary();
  assert.equal(after.scopeCount, 0);
  assert.equal(after.totals.geometries, 0);
  assert.equal(after.totals.materials, 0);
});

test('loadStage0Districts loads both Tugu Pal Putih and UGM Campus and disposeAllDistricts cleans both', async () => {
  disposeAllDistricts();
  const ctx = makeMockCtx(2.0, { withOsm: true });

  const loaded = await loadStage0Districts(ctx);
  const ids = loaded.map(h => h?.id);
  assert.ok(ids.includes('tugu-pal-putih'));
  assert.ok(ids.includes(UGM_LANDMARK_ID));

  disposeAllDistricts();
  const after = ctx.resources.getSummary();
  assert.equal(after.scopeCount, 0);
  assert.equal(after.totals.geometries, 0);
  assert.equal(after.totals.materials, 0);
  assert.equal(ctx.PICK.length, 0);
});
