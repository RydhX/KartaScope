import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldWarnUltra, initQualityGuard, ULTRA_IGPU_HINT } from '../src/ui/quality-guard.js';

test('Ultra iGPU guard: only the lite tier is warned', () => {
  assert.equal(shouldWarnUltra({ defaultQuality: 'lite' }), true);
  assert.equal(shouldWarnUltra({ defaultQuality: 'balanced' }), false);
  assert.equal(shouldWarnUltra({ defaultQuality: 'ultra' }), false);
  assert.equal(shouldWarnUltra(null), false);
});

function fakeCtx(defaultQuality) {
  const ultra = { title: 'asli', dataset: {}, addEventListener() {} };
  const other = { addEventListener() {} };
  const qual = { querySelectorAll: () => [other, ultra] };
  const $ = s => (s === '#qual button[data-q="ultra"]' ? ultra : s === '#qual' ? qual : null);
  return { ctx: { $, GPU: { defaultQuality } }, ultra };
}

test('Ultra iGPU guard: sets the native tooltip and keeps the button clickable on lite', () => {
  const { ctx, ultra } = fakeCtx('lite');
  assert.ok(initQualityGuard(ctx));
  assert.equal(ultra.title, ULTRA_IGPU_HINT);
  assert.equal(ultra.dataset.warn, '1');
});

test('Ultra iGPU guard: leaves Ultra untouched on discrete tiers', () => {
  const { ctx, ultra } = fakeCtx('balanced');
  assert.equal(initQualityGuard(ctx), null);
  assert.equal(ultra.title, 'asli');
});
