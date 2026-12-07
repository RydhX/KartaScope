import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initMath } from '../src/core/math.js';
import { createEdgeFrame } from '../src/world/arch/tectonic-kernel.js';
import {
  buildRecessedStorefrontBay,
  buildAnchoredCanopy,
  buildParkingGateAssembly,
} from '../src/world/arch/component-builders.js';
import { checkWorldDeterminism } from '../scripts/lib/engine-invariants.mjs';

function walkJs(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walkJs(p, out);
    else if (name.endsWith('.js') || name.endsWith('.mjs')) out.push(p);
  }
  return out;
}

test('Deterministic PRNG mulberry & spatial hash hj produce byte-identical streams', () => {
  const c1 = {}, c2 = {};
  initMath(c1);
  initMath(c2);
  for (let i = 0; i < 64; i++) {
    assert.equal(c1.R(), c2.R());
  }
  assert.equal(c1.hj(-4051.5, -660.2), c2.hj(-4051.5, -660.2));
});

test('Component builders emit byte-identical Float32Array geometry across repeated builds', () => {
  const buildOnce = () => {
    const frame = createEdgeFrame(-4050, -660, 0.8, 0.6, -0.6, 0.8, 0, 14);
    const arrays = [];
    const sink = {
      emit(_bucket, geo) {
        if (!geo) return;
        arrays.push(new Float32Array(geo.attributes.position.array));
        geo.dispose();
      },
    };
    buildRecessedStorefrontBay(sink, frame, { uCenter: 0, width: 6.4, yBot: 0.16, height: 2.85 });
    buildAnchoredCanopy(sink, frame, { uCenter: 0, width: 5.0, depth: 1.8, yMount: 3.1 });
    buildParkingGateAssembly(sink, frame, { uCenter: 0, oBase: 4.0, hasPortal: true });
    return arrays;
  };

  const runA = buildOnce();
  const runB = buildOnce();
  assert.equal(runA.length, runB.length);
  for (let i = 0; i < runA.length; i++) {
    assert.deepEqual(runA[i], runB[i], `Vertex buffer #${i} diverged between identical builds`);
  }
});

test('src/world/** and scripts/** contain zero Math.random() calls (plus mutation proof)', () => {
  const map = {};
  for (const f of [...walkJs('src/world'), ...walkJs('scripts')]) {
    map[f] = fs.readFileSync(f, 'utf8');
  }
  const findings = checkWorldDeterminism(map);
  assert.deepEqual(findings, [], `Non-deterministic Math.random found:\n${findings.join('\n')}`);

  // Negative/mutation proof: injecting Math.random() inside src/world/ MUST trigger finding
  const bad = checkWorldDeterminism({ 'src/world/landmarks/mock.js': 'const x = Math.random() * 10;' });
  assert.equal(bad.length, 1, 'Scanner must reject Math.random() in src/world/');
  // Commented Math.random() must not false-positive
  const commented = checkWorldDeterminism({ 'src/world/landmarks/mock.js': '// Never call Math.random() here' });
  assert.equal(commented.length, 0);
});
