import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_ORDER,
  QUALITY_PRESETS,
  normalizeQualityPreset,
  classifyGpuPreset,
  applyPresetToConfig,
} from '../src/core/capabilities.js';

test('QUALITY_PRESETS defines lite, balanced, and ultra with expected DPR caps & pass gates', () => {
  assert.deepEqual(QUALITY_ORDER, ['lite', 'balanced', 'ultra']);

  assert.equal(QUALITY_PRESETS.lite.dprMax, 1.0);
  assert.equal(QUALITY_PRESETS.lite.directRender, true);
  assert.equal(QUALITY_PRESETS.lite.shadows, false);
  assert.equal(QUALITY_PRESETS.lite.ao, false);
  assert.equal(QUALITY_PRESETS.lite.sscs, false);
  assert.equal(QUALITY_PRESETS.lite.bloom, false);
  assert.equal(QUALITY_PRESETS.lite.vol, false);
  assert.equal(QUALITY_PRESETS.lite.clouds, false);
  assert.equal(QUALITY_PRESETS.lite.taa, false);
  assert.equal(QUALITY_PRESETS.lite.bokeh, false);
  assert.equal(QUALITY_PRESETS.lite.shadow, 0);
  assert.equal(QUALITY_PRESETS.lite.cityShadow, 0);
  assert.equal(QUALITY_PRESETS.lite.dynShadow, 0);

  assert.equal(QUALITY_PRESETS.balanced.dprMax, 1.25);
  assert.equal(QUALITY_PRESETS.balanced.directRender, false);
  assert.equal(QUALITY_PRESETS.balanced.shadows, true);
  assert.equal(QUALITY_PRESETS.balanced.ao, true);
  assert.equal(QUALITY_PRESETS.balanced.bloom, true);
  assert.equal(QUALITY_PRESETS.balanced.vol, true);
  assert.equal(QUALITY_PRESETS.balanced.clouds, true);
  assert.equal(QUALITY_PRESETS.balanced.taa, true);
  assert.equal(QUALITY_PRESETS.balanced.bokehFast, true);
  assert.equal(QUALITY_PRESETS.balanced.shadow, 1536);

  assert.equal(QUALITY_PRESETS.ultra.dprMax, 1.5);
  assert.equal(QUALITY_PRESETS.ultra.directRender, false);
  assert.equal(QUALITY_PRESETS.ultra.shadows, true);
  assert.equal(QUALITY_PRESETS.ultra.shadow, 3072);
  assert.equal(QUALITY_PRESETS.ultra.bokehFast, false);
});

test('classifyGpuPreset routes integrated Intel UHD/Iris & AMD Radeon iGPUs to lite, mid/unknown to balanced, and high dGPUs to ultra', () => {
  assert.equal(classifyGpuPreset('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0)'), 'lite');
  assert.equal(classifyGpuPreset('ANGLE (Intel, Intel(R) HD Graphics 520 Direct3D11)'), 'lite');
  assert.equal(classifyGpuPreset('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)'), 'lite');
  assert.equal(classifyGpuPreset('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11)'), 'lite');
  assert.equal(classifyGpuPreset('ANGLE (AMD, AMD Radeon Vega 8 Graphics)'), 'lite');
  assert.equal(classifyGpuPreset('Google SwiftShader'), 'lite');

  assert.equal(classifyGpuPreset('ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti Direct3D11)'), 'balanced');
  assert.equal(classifyGpuPreset('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)'), 'balanced');
  assert.equal(classifyGpuPreset('ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics)'), 'balanced');
  assert.equal(classifyGpuPreset('Apple M1', { isAppleSilicon: true }), 'balanced');
  assert.equal(classifyGpuPreset('Unknown WebGL2 GPU'), 'balanced');

  assert.equal(classifyGpuPreset('ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11)'), 'ultra');
  assert.equal(classifyGpuPreset('ANGLE (AMD, AMD Radeon RX 7900 XTX)'), 'ultra');
  assert.equal(classifyGpuPreset('Apple M3 Max', { isAppleSilicon: true, isAppleProMax: true }), 'ultra');
});

test('applyPresetToConfig clamps DPR accurately and normalizes aliases', () => {
  assert.equal(normalizeQualityPreset('bal'), 'balanced');
  assert.equal(normalizeQualityPreset('LITE'), 'lite');
  assert.equal(normalizeQualityPreset('high'), 'ultra');
  assert.equal(normalizeQualityPreset('invalid'), null);

  const cfg = {};
  applyPresetToConfig(cfg, 'lite', 2.0);
  assert.equal(cfg.quality, 'lite');
  assert.equal(cfg.qualityTier, 0);
  assert.equal(cfg.dprMax, 1.0);
  assert.equal(cfg.dpr, 1.0);
  assert.equal(cfg.ao, false);

  applyPresetToConfig(cfg, 'balanced', 2.0);
  assert.equal(cfg.quality, 'balanced');
  assert.equal(cfg.qualityTier, 1);
  assert.equal(cfg.dprMax, 1.25);
  assert.equal(cfg.dpr, 1.25);
  assert.equal(cfg.ao, true);

  applyPresetToConfig(cfg, 'ultra', 1.25);
  assert.equal(cfg.quality, 'ultra');
  assert.equal(cfg.qualityTier, 2);
  assert.equal(cfg.dprMax, 1.5);
  assert.equal(cfg.dpr, 1.25);
});
