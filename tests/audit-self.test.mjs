import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCompiledManifest,
  checkHotLoopAllocations,
  checkObjectUrlLeaks,
  checkPatchKeyBudget,
  checkTickMaterialUpdates,
  checkTryFinallyGuard,
  checkWorldDeterminism,
} from '../scripts/lib/engine-invariants.mjs';

test('Mutation proof: checkObjectUrlLeaks catches unmatched createObjectURL and passes matched revokeObjectURL', () => {
  const bad = checkObjectUrlLeaks({ 'src/bad.js': 'const u = URL.createObjectURL(blob); img.src = u;' });
  assert.equal(bad.length, 1);
  const good = checkObjectUrlLeaks({ 'src/good.js': 'const u = URL.createObjectURL(blob); URL.revokeObjectURL(u);' });
  assert.equal(good.length, 0);
});

test('Mutation proof: checkTryFinallyGuard fails when render state mutator omits finally', () => {
  const badSrc = 'function renderCityShadow() { scene.overrideMaterial = m; renderer.render(scene, cam); scene.overrideMaterial = null; }';
  assert.equal(checkTryFinallyGuard(badSrc, 'function renderCityShadow(', 'src/x.js').length, 1);
  const goodSrc = 'function renderCityShadow() { try { scene.overrideMaterial = m; } finally { scene.overrideMaterial = null; } }';
  assert.equal(checkTryFinallyGuard(goodSrc, 'function renderCityShadow(', 'src/x.js').length, 0);
});

test('Mutation proof: checkTickMaterialUpdates catches mid-frame needsUpdate=true inside tick()', () => {
  const bad = checkTickMaterialUpdates('function tick(now) { if (flag) mat.needsUpdate = true; }');
  assert.equal(bad.length, 1);
  const good = checkTickMaterialUpdates('function tick(now) { uTime.value = now; }\nfunction init() { mat.needsUpdate = true; }');
  assert.equal(good.length, 0);
});

test('Mutation proof: checkHotLoopAllocations catches per-frame THREE.Vector3/Matrix4 allocation inside hot loop', () => {
  const bad = checkHotLoopAllocations('function stepTraffic(dt) { const tmp = new THREE.Vector3(); return tmp; }', 'function stepTraffic(', 'src/sim/traffic.js');
  assert.equal(bad.length, 1);
  const good = checkHotLoopAllocations('const _tmp = new THREE.Vector3(); function stepTraffic(dt) { _tmp.set(0, dt, 0); }', 'function stepTraffic(', 'src/sim/traffic.js');
  assert.equal(good.length, 0);
});

test('Mutation proof: checkCompiledManifest rejects malformed JSON or missing pbr/wind keys', () => {
  assert.equal(checkCompiledManifest('{ broken json').length, 1);
  assert.equal(checkCompiledManifest(JSON.stringify({ pbr: {} })).length, 1);
  assert.equal(checkCompiledManifest(JSON.stringify({ pbr: {}, wind: {} })).length, 0);
});

test('Mutation proof: checkPatchKeyBudget fails when unique shader program variants exceed cap', () => {
  const exploded = {
    'src/a.js': "patch(m1, 'k1'); patch(m2, 'k2'); patch(m3, 'k3');",
  };
  assert.equal(checkPatchKeyBudget(exploded, 2).findings.length, 1);
  assert.equal(checkPatchKeyBudget(exploded, 3).findings.length, 0);
  // Ensure determinism checker ignores non-world audio files
  assert.equal(checkWorldDeterminism({ 'src/audio/foley.js': 'Math.random()' }).length, 0);
});
