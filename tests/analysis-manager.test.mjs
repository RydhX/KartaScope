import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AnalysisManager,
  LENS_LUT_WIDTH,
  LENS_LUT_HEIGHT,
  LENS_LUT_CAPACITY,
  fidToLutCoords,
  parseHexRgb,
} from '../src/analysis/AnalysisManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function makeFixturePayload(id = 'kali-code-flood') {
  return {
    meta: {
      id,
      title: 'Eksposur Genangan Koridor Kali Code (Skenario Q50)',
      unit: 'm',
      defaultThreshold: 0.3,
      maxThreshold: 2.5,
    },
    palette: ['#e2e8f0', '#7dd3fc', '#38bdf8', '#0284c7', '#1e3a8a'],
    labels: ['Aman', 'Genangan Dangkal', 'Waspada', 'Risiko Tinggi', 'Kritis Bantaran'],
    actions: [
      'Monitoring drainase mikro',
      'Normalisasi saluran sekunder & sumur resapan',
      'Pemasangan flood-barrier & peninggian peil lantai',
      'Prioritas talud penguat tebing & pompa mobile',
      'Relokasi sempadan 15m / jalur evakuasi vertikal wajib',
    ],
    buildings: {
      w100: { v: 0.18, h: 2.75, c: 0, a: 0 }, // below default 0.3m threshold
      w200: { v: 0.45, h: 2.10, c: 1, a: 1 }, // row 0, col 511 -> fid 511
      w300: { v: 1.05, h: 1.40, c: 2, a: 2 }, // row 1, col 0   -> fid 512
      w400: { v: 1.72, h: 0.95, c: 3, a: 4 }, // single-story vertical evac priority -> fid 2051
      w500: { v: 2.48, h: 0.32, c: 4, a: 4 }, // critical riparian -> fid 131071 (y = 255 row end in 512x512)
    },
  };
}

function makeHarness(extraOpts = {}) {
  const bidMap = new Map([
    ['w100', 0],
    ['w200', 511],
    ['w300', 512],
    ['w400', 2051], // y = 4, x = 3
    ['w500', 131071], // y = 255, x = 511
    ['wDry', 4096], // unaffected building
  ]);
  const lutData = new Uint8Array(LENS_LUT_WIDTH * LENS_LUT_HEIGHT * 4);
  const lutTexture = { needsUpdate: false };
  const uLensMix = { value: 0 };
  const payload = makeFixturePayload();
  let fetchCount = 0;

  const fetchFn = async (_url, { signal } = {}) => {
    fetchCount++;
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    };
  };

  const manager = new AnalysisManager({
    bidMap,
    lutData,
    lutTexture,
    uLensMix,
    fetchFn,
    ...extraOpts,
  });

  return { manager, bidMap, lutData, lutTexture, uLensMix, getFetchCount: () => fetchCount };
}

test('Phase 4 LUT layout: exact fid -> (x, y) byte offset and RGBA8 writes on 512x512 DataTexture', async () => {
  assert.equal(LENS_LUT_WIDTH, 512);
  assert.equal(LENS_LUT_HEIGHT, 512);
  assert.equal(LENS_LUT_CAPACITY, 262144);

  assert.deepEqual(fidToLutCoords(0), { x: 0, y: 0, byteOffset: 0 });
  assert.deepEqual(fidToLutCoords(511), { x: 511, y: 0, byteOffset: 511 * 4 });
  assert.deepEqual(fidToLutCoords(512), { x: 0, y: 1, byteOffset: 512 * 4 });
  assert.deepEqual(fidToLutCoords(2051), { x: 3, y: 4, byteOffset: (4 * 512 + 3) * 4 });
  assert.deepEqual(fidToLutCoords(131071), { x: 511, y: 255, byteOffset: 131071 * 4 });
  assert.deepEqual(fidToLutCoords(262143), { x: 511, y: 511, byteOffset: 262143 * 4 });

  const { manager, lutData, lutTexture, uLensMix } = makeHarness();
  await manager.activate('kali-code-flood');

  assert.equal(uLensMix.value, 1);
  assert.equal(lutTexture.needsUpdate, true);

  // fid 0 (w100, v=0.18 < 0.30 default threshold) must remain masked out (RGBA = 0,0,0,0)
  assert.deepEqual([...lutData.slice(0, 4)], [0, 0, 0, 0]);

  // fid 511 (w200, c=1 '#7dd3fc' -> [125, 211, 252, 255])
  const off511 = fidToLutCoords(511).byteOffset;
  assert.deepEqual([...lutData.slice(off511, off511 + 4)], [...parseHexRgb('#7dd3fc'), 255]);

  // fid 512 (w300, c=2 '#38bdf8' -> [56, 189, 248, 255])
  const off512 = fidToLutCoords(512).byteOffset;
  assert.deepEqual([...lutData.slice(off512, off512 + 4)], [...parseHexRgb('#38bdf8'), 255]);

  // fid 2051 (w400, c=3 '#0284c7' -> [2, 132, 199, 255])
  const off2051 = fidToLutCoords(2051).byteOffset;
  assert.deepEqual([...lutData.slice(off2051, off2051 + 4)], [...parseHexRgb('#0284c7'), 255]);

  // fid 131071 (w500, c=4 '#1e3a8a' -> [30, 58, 138, 255])
  const offLast = fidToLutCoords(131071).byteOffset;
  assert.deepEqual([...lutData.slice(offLast, offLast + 4)], [...parseHexRgb('#1e3a8a'), 255]);

  // Dry building fid 4096 must have alpha = 0
  const offDry = fidToLutCoords(4096).byteOffset;
  assert.deepEqual([...lutData.slice(offDry, offDry + 4)], [0, 0, 0, 0]);
});

test('Phase 4 lazy-load, memory cache hit, and AbortController cancellation on rapid switch', async () => {
  const signals = [];
  const resolvers = new Map();
  let networkCalls = 0;

  const controlledFetch = (url, { signal }) => {
    networkCalls++;
    signals.push({ url, signal });
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const err = new Error('Fetch aborted');
        err.name = 'AbortError';
        reject(err);
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      resolvers.set(url, (data) => {
        signal?.removeEventListener('abort', onAbort);
        resolve({ ok: true, status: 200, json: async () => data });
      });
    });
  };

  const { manager, uLensMix } = makeHarness({ fetchFn: controlledFetch });

  // Rapid switch: start lens-a, immediately switch to lens-b before lens-a resolves
  const pA = manager.activate('lens-a', '/data/analysis/lens-a.json');
  const pB = manager.activate('lens-b', '/data/analysis/lens-b.json');

  assert.equal(signals.length, 2);
  assert.equal(signals[0].signal.aborted, true, 'First in-flight request must be aborted on rapid switch');
  assert.equal(signals[1].signal.aborted, false, 'Second request must stay active');

  const resA = await pA;
  assert.equal(resA, null, 'Aborted activation must resolve cleanly to null');

  resolvers.get('/data/analysis/lens-b.json')(makeFixturePayload('lens-b'));
  const resB = await pB;
  assert.equal(resB.activeLensId, 'lens-b');
  assert.equal(manager.activeLensId, 'lens-b');
  assert.equal(uLensMix.value, 1);
  assert.equal(networkCalls, 2);

  // Deactivate and re-activate lens-b -> must hit memory cache with ZERO new fetch calls
  manager.deactivate();
  assert.equal(uLensMix.value, 0);
  await manager.activate('lens-b', '/data/analysis/lens-b.json');
  assert.equal(networkCalls, 2, 'Cached lens activation must not trigger another fetch');
  assert.equal(manager.activeLensId, 'lens-b');
  assert.equal(uLensMix.value, 1);
});

test('Phase 4 threshold filtering (setThreshold) and computeSummary() accuracy', async () => {
  const { manager, lutData, lutTexture } = makeHarness();
  await manager.activate('kali-code-flood');

  // Default threshold = 0.30 m -> w200(0.45), w300(1.05), w400(1.72), w500(2.48) active (4 affected, 1 critical)
  assert.deepEqual(manager.computeSummary(), {
    affectedCount: 4,
    criticalCount: 1,
    maxDepth: 2.48,
    threshold: 0.3,
  });

  // Lower threshold to 0.0 m -> includes w100(0.18, c=0 '#e2e8f0') -> 5 affected, 1 critical
  lutTexture.needsUpdate = false;
  const sum0 = manager.setThreshold(0.0);
  assert.equal(lutTexture.needsUpdate, true);
  assert.deepEqual(sum0, {
    affectedCount: 5,
    criticalCount: 1,
    maxDepth: 2.48,
    threshold: 0,
  });
  assert.deepEqual([...lutData.slice(0, 4)], [...parseHexRgb('#e2e8f0'), 255]);

  // Raise threshold to 1.5 m -> only w400(1.72) & w500(2.48) remain (2 affected, 1 critical)
  lutTexture.needsUpdate = false;
  const sum15 = manager.setThreshold(1.5);
  assert.equal(lutTexture.needsUpdate, true);
  assert.deepEqual(sum15, {
    affectedCount: 2,
    criticalCount: 1,
    maxDepth: 2.48,
    threshold: 1.5,
  });
  assert.equal(lutData[fidToLutCoords(511).byteOffset + 3], 0);
  assert.equal(lutData[fidToLutCoords(512).byteOffset + 3], 0);
  assert.equal(lutData[fidToLutCoords(2051).byteOffset + 3], 255);
  assert.equal(lutData[fidToLutCoords(131071).byteOffset + 3], 255);

  // Clamp above maxThreshold (2.5 m) -> 0 affected, 0 critical
  const sumMax = manager.setThreshold(9.9);
  assert.deepEqual(sumMax, {
    affectedCount: 0,
    criticalCount: 0,
    maxDepth: 0,
    threshold: 2.5,
  });
});

test('Phase 4 inspectBuilding(fid) SDSS lookup and null for unaffected / below-threshold buildings', async () => {
  const { manager } = makeHarness();
  await manager.activate('kali-code-flood');

  // Affected building w400 (fid 2051)
  assert.deepEqual(manager.inspectBuilding(2051), {
    osmId: 'w400',
    depthM: 1.72,
    handM: 0.95,
    riskClass: 'Risiko Tinggi',
    sdssAction: 'Relokasi sempadan 15m / jalur evakuasi vertikal wajib',
    colorHex: '#0284c7',
  });

  // Critical riparian building w500 (fid 131071)
  assert.deepEqual(manager.inspectBuilding(131071), {
    osmId: 'w500',
    depthM: 2.48,
    handM: 0.32,
    riskClass: 'Kritis Bantaran',
    sdssAction: 'Relokasi sempadan 15m / jalur evakuasi vertikal wajib',
    colorHex: '#1e3a8a',
  });

  // Unmapped / dry building returns null
  assert.equal(manager.inspectBuilding(4096), null);
  assert.equal(manager.inspectBuilding(-1), null);
  assert.equal(manager.inspectBuilding(999999), null);

  // Building w100 (fid 0, v=0.18) is below 0.30 threshold -> null until threshold lowered
  assert.equal(manager.inspectBuilding(0), null);
  manager.setThreshold(0.1);
  assert.equal(manager.inspectBuilding(0)?.osmId, 'w100');
  assert.equal(manager.inspectBuilding(0)?.riskClass, 'Aman');
});

test('Phase 4 deactivate() zeroes full LUT buffer, marks needsUpdate, and resets uLensMix = 0', async () => {
  const { manager, lutData, lutTexture, uLensMix } = makeHarness();
  await manager.activate('kali-code-flood');
  assert.equal(uLensMix.value, 1);

  lutTexture.needsUpdate = false;
  manager.deactivate();

  assert.equal(manager.activeLensId, null);
  assert.equal(uLensMix.value, 0);
  assert.equal(lutTexture.needsUpdate, true);
  assert.equal(manager.inspectBuilding(2051), null);

  let nonZeroBytes = 0;
  for (let i = 0; i < lutData.length; i++) {
    if (lutData[i] !== 0) nonZeroBytes++;
  }
  assert.equal(nonZeroBytes, 0, 'LUT buffer must be 100% zeroed on deactivate()');
});

test('Phase 4 World B / Cel mode fallback callback invoked before lens activation', async () => {
  let celMode = true;
  let fallbackCalls = 0;
  const { manager, uLensMix } = makeHarness({
    ensureRealismMode: async () => {
      fallbackCalls++;
      celMode = false;
    },
  });

  await manager.activate('kali-code-flood');
  assert.equal(fallbackCalls, 1);
  assert.equal(celMode, false);
  assert.equal(uLensMix.value, 1);
});

test('Phase 4 Pilot #1 artifact: public/data/analysis/kali-code-flood.json schema & <150 KB budget', () => {
  const jsonPath = path.join(ROOT_DIR, 'public/data/analysis/kali-code-flood.json');
  assert.equal(fs.existsSync(jsonPath), true, 'kali-code-flood.json must exist');

  const stat = fs.statSync(jsonPath);
  assert.ok(stat.size > 10_000 && stat.size < 150 * 1024, `Expected size < 150 KB, got ${stat.size} bytes`);

  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(data.meta.id, 'kali-code-flood');
  assert.equal(data.meta.unit, 'm');
  assert.equal(data.meta.defaultThreshold, 0.3);
  assert.equal(data.meta.maxThreshold, 2.5);
  assert.deepEqual(data.palette, ['#e2e8f0', '#7dd3fc', '#38bdf8', '#0284c7', '#1e3a8a']);
  assert.equal(data.labels.length, 5);
  assert.equal(data.actions.length, 5);

  const ids = Object.keys(data.buildings);
  assert.ok(ids.length >= 1000 && ids.length <= 5000, `Expected realistic Kali Code building count, got ${ids.length}`);
  const sample = data.buildings[ids[0]];
  assert.equal(typeof sample.v, 'number');
  assert.equal(typeof sample.h, 'number');
  assert.ok(Number.isInteger(sample.c) && sample.c >= 0 && sample.c <= 4);
  assert.ok(Number.isInteger(sample.a) && sample.a >= 0 && sample.a <= 4);
});
