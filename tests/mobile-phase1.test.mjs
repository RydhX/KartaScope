import test from 'node:test';
import assert from 'node:assert/strict';
import { detectMobileAndConstrained, QUALITY_PRESETS, classifyGpuPreset } from '../src/core/capabilities.js';
import { createMobileCorridorFilter } from '../src/world/buildings/mobile-corridor.js';
import { CITY_CONFIG, toXZ } from '../src/config/city-config.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 Safari/537.36';

test('mobile detection: iPhone is mobile+constrained, capped at 1400 m', () => {
  const e = detectMobileAndConstrained({ ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5, deviceMemory: 0 });
  assert.equal(e.isMobile, true);
  assert.equal(e.isConstrainedDevice, true);
  assert.equal(e.skipHeavyBakes, true);
  assert.equal(e.mobileCorridorCapM, 1400);
});

test('mobile detection: iPadOS desktop-UA is mobile', () => {
  const e = detectMobileAndConstrained({ ua: WIN, platform: 'MacIntel', maxTouchPoints: 5, deviceMemory: 8 });
  assert.equal(e.isIOS, true);
  assert.equal(e.isMobile, true);
});

test('desktop is not mobile; low-memory desktop is constrained but uncapped', () => {
  const d = detectMobileAndConstrained({ ua: WIN, platform: 'Win32', maxTouchPoints: 0, deviceMemory: 16 });
  assert.equal(d.isMobile, false);
  assert.equal(d.isConstrainedDevice, false);
  assert.equal(d.mobileCorridorCapM, 0);
  const l = detectMobileAndConstrained({ ua: WIN, platform: 'Win32', maxTouchPoints: 0, deviceMemory: 4 });
  assert.equal(l.isConstrainedDevice, true);
  assert.equal(l.isMobile, false);
  assert.equal(l.skipHeavySubsystems, false);
  assert.equal(l.mobileCorridorCapM, 0);
});

test('Lite preset: forward direct render, no shadows/GTAO/vol/clouds/TAA/bloom/bokeh, baked AO + ACES', () => {
  const p = QUALITY_PRESETS.lite;
  assert.equal(p.directRender, true);
  assert.equal(p.perceivedUltraForward, true);
  assert.deepEqual([p.shadow, p.cityShadow, p.dynShadow], [0, 0, 0]);
  assert.equal(p.shadows, false);
  for (const k of ['ao', 'vol', 'clouds', 'taa', 'bloom', 'bokeh', 'sscs']) assert.equal(p[k], false, k);
  assert.equal(p.gtaoSamples, 0);
  assert.equal(p.bakedAO, true);
  assert.equal(p.toneMapping, 'aces');
  assert.notEqual(QUALITY_PRESETS.balanced.directRender, true);
});

test('iOS/Android devices classify as lite', () => {
  assert.equal(classifyGpuPreset('Apple GPU', { isIOS: true }), 'lite');
  assert.equal(classifyGpuPreset('Adreno', { isAndroid: true }), 'lite');
});

test('mobile corridor filter keeps showcase anchors and culls outer suburbs', () => {
  const keep = createMobileCorridorFilter({ radiusM: 1400 });
  const tugu = toXZ(CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  assert.equal(keep(tugu[0], tugu[1]), true);
  for (const id of ['malioboro', 'kraton', 'kali-code', 'ugm']) {
    const p = CITY_CONFIG.cameraPresets.find(x => x.id === id);
    const xz = toXZ(p.lon, p.lat);
    assert.equal(keep(xz[0], xz[1]), true, id);
  }
  assert.equal(keep(9000, 9000), false);
  assert.equal(keep(-9000, 6000), false);
  // deterministic
  assert.equal(keep(1234, -987), createMobileCorridorFilter({ radiusM: 1400 })(1234, -987));
});