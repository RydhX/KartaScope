import test from 'node:test';
import assert from 'node:assert/strict';
import { createResourceRegistry } from '../src/core/resource-registry.js';

function makeDisposable(extra = {}) {
  return { disposed: 0, dispose() { this.disposed++; }, ...extra };
}

test('ResourceRegistry disposes all scope-owned resources, runs LIFO cleanups, terminates workers, and protects markShared textures', () => {
  const reg = createResourceRegistry();
  const sharedTex = makeDisposable({ isTexture: true });
  reg.markShared(sharedTex);
  assert.equal(reg.isSharedTexture(sharedTex), true);

  const privateTex = makeDisposable({ isTexture: true });
  const geo = makeDisposable();
  const mat = makeDisposable({ map: sharedTex, normalMap: privateTex });
  const rt = makeDisposable();
  const worker = { terminated: 0, terminate() { this.terminated++; } };
  const removed = [];
  const target = {
    added: [],
    addEventListener(type, fn, opts) { this.added.push([type, fn, opts]); },
    removeEventListener(type, fn, opts) { removed.push([type, fn, opts]); },
  };
  const cleanupOrder = [];

  const scope = reg.createScope('world-b');
  scope.trackGeometry(geo);
  scope.trackMaterial(mat, true);
  scope.trackRenderTarget(rt);
  scope.trackWorker(worker);
  const handler = () => {};
  scope.trackListener(target, 'resize', handler, { passive: true });
  scope.trackCleanup(() => cleanupOrder.push('first'));
  scope.trackCleanup(() => cleanupOrder.push('second'));

  assert.equal(reg.getSummary().scopeCount, 1);
  assert.equal(scope.stats().textures, 1, 'Shared texture must not be counted as scope-owned texture');

  scope.dispose();
  assert.equal(scope.disposed, true);
  assert.equal(geo.disposed, 1);
  assert.equal(mat.disposed, 1);
  assert.equal(privateTex.disposed, 1);
  assert.equal(sharedTex.disposed, 0, 'markShared texture MUST NOT be disposed by child scope!');
  assert.equal(rt.disposed, 1);
  assert.equal(worker.terminated, 1);
  assert.equal(removed.length, 1);
  assert.deepEqual(cleanupOrder, ['second', 'first'], 'Cleanups must run in LIFO order');
  assert.equal(reg.getSummary().scopeCount, 0);

  // Idempotency proof: second dispose must not double-dispose any resource
  scope.dispose();
  assert.equal(geo.disposed, 1);
  assert.equal(privateTex.disposed, 1);
  assert.equal(worker.terminated, 1);
});

test('Recreating an existing scope name automatically disposes previous scope (prevents zombie leak on hot re-init)', () => {
  const reg = createResourceRegistry();
  const geo1 = makeDisposable();
  const geo2 = makeDisposable();

  const s1 = reg.createScope('district_cp');
  s1.trackGeometry(geo1);
  const s2 = reg.createScope('district_cp');
  s2.trackGeometry(geo2);

  assert.equal(s1.disposed, true, 'Old scope must be disposed on recreate');
  assert.equal(geo1.disposed, 1, 'Old scope geometry must be freed');
  assert.equal(geo2.disposed, 0);

  reg.disposeAll();
  assert.equal(geo2.disposed, 1);
});
