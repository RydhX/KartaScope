/**
 * Pure, fixture-testable static engine-safety & determinism invariant checks.
 * Imported by both `scripts/audit-invariants.mjs` and `tests/audit-self.test.mjs`
 * so every rule is proven by negative/mutation tests to fail when violated.
 */

export function stripJsComments(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

/** Extract brace-matched body of a named function starting at `fnSignature` (e.g. `function tick(`). */
export function extractFunctionBody(src, fnSignature) {
  const clean = stripJsComments(src);
  const idx = clean.indexOf(fnSignature);
  if (idx < 0) return null;
  const open = clean.indexOf('{', idx);
  if (open < 0) return null;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (let i = open; i < clean.length; i++) {
    const ch = clean[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\' && (inSingle || inDouble || inTemplate)) { escaped = true; continue; }
    if (!inDouble && !inTemplate && ch === "'") { inSingle = !inSingle; continue; }
    if (!inSingle && !inTemplate && ch === '"') { inDouble = !inDouble; continue; }
    if (!inSingle && !inDouble && ch === '`') { inTemplate = !inTemplate; continue; }
    if (inSingle || inDouble || inTemplate) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return clean.slice(open, i + 1);
    }
  }
  return clean.slice(open);
}

/** Rule 1: Every file calling `createObjectURL` must also call `revokeObjectURL`. */
export function checkObjectUrlLeaks(fileMap) {
  const findings = [];
  for (const [file, src] of Object.entries(fileMap)) {
    const clean = stripJsComments(src);
    if (/\bcreateObjectURL\s*\(/.test(clean) && !/\brevokeObjectURL\s*\(/.test(clean)) {
      findings.push(`[LEAK] ${file}: calls URL.createObjectURL without URL.revokeObjectURL`);
    }
  }
  return findings;
}

/** Rule 2: Temporary render/scene/camera state mutators must restore state inside `try { ... } finally { ... }`. */
export function checkTryFinallyGuard(source, fnSignature, file) {
  const body = extractFunctionBody(source, fnSignature);
  if (!body) return [];
  if (!/\btry\s*\{[\s\S]*?\bfinally\s*\{/.test(body)) {
    return [`[STATE-GUARD] ${file}: ${fnSignature} mutates state without a try/finally restoration guard`];
  }
  return [];
}

/** Rule 3: Zero `.needsUpdate = true` material/shader stalls inside `frame-loop.js` `tick()`. */
export function checkTickMaterialUpdates(frameLoopSource, file = 'src/loop/frame-loop.js') {
  const body = extractFunctionBody(frameLoopSource, 'function tick(');
  if (!body) return [];
  if (/\.needsUpdate\s*=\s*true\b/.test(body)) {
    return [`[SHADER-STALL] ${file}: tick() sets .needsUpdate = true mid-frame`];
  }
  return [];
}

/** Rule 4: Zero `Math.random()` inside deterministic world generation (`src/world/**`) or offline compilers (`scripts/**`). */
export function checkWorldDeterminism(fileMap) {
  const findings = [];
  for (const [file, src] of Object.entries(fileMap)) {
    const norm = file.replace(/\\/g, '/');
    if (!norm.startsWith('src/world/') && !norm.startsWith('scripts/')) continue;
    if (norm.endsWith('engine-invariants.mjs') || norm.endsWith('audit-invariants.mjs')) continue;
    const clean = stripJsComments(src);
    if (/\bMath\.random\s*\(/.test(clean)) {
      findings.push(`[DETERMINISM] ${file}: non-deterministic Math.random() inside world/compiler code (use ctx.mulberry or ctx.hj)`);
    }
  }
  return findings;
}

/** Rule 5: Zero per-frame THREE math object allocations inside hot loops (`stepTraffic`, `stepPeds`, `tick`). */
export function checkHotLoopAllocations(source, fnSignature, file) {
  const body = extractFunctionBody(source, fnSignature);
  if (!body) return [];
  const match = body.match(/\bnew\s+THREE\.(Vector2|Vector3|Vector4|Matrix3|Matrix4|Quaternion|Color|Box3)\s*\(/);
  if (match) {
    return [`[HOT-LOOP-ALLOC] ${file}: ${fnSignature} allocates '${match[0]}' per frame (hoist scratch object outside loop)`];
  }
  return [];
}

/** Rule 6: Compiled manifest JSON must parse cleanly and include `pbr` & `wind` keys. */
export function checkCompiledManifest(manifestText, file = 'public/compiled/manifest.json') {
  try {
    const m = JSON.parse(manifestText);
    if (!m || typeof m !== 'object' || !m.pbr || !m.wind) {
      return [`[COMPILED-ASSET] ${file} missing expected 'pbr' or 'wind' keys`];
    }
    return [];
  } catch (e) {
    return [`[COMPILED-ASSET] ${file} failed to parse: ${e.message}`];
  }
}

/** Rule 7: Bound unique literal shader `patch(mat, 'key')` variants to prevent WebGL program explosion. */
export function checkPatchKeyBudget(fileMap, maxUniqueKeys = 40) {
  const patchKeys = new Set();
  for (const src of Object.values(fileMap)) {
    const clean = stripJsComments(src);
    for (const m of clean.matchAll(/\bpatch\([^,]+,\s*['"]([^'"]+)['"]/g)) patchKeys.add(m[1]);
  }
  const findings = [];
  if (patchKeys.size > maxUniqueKeys) {
    findings.push(`[SHADER-BUDGET] Unique literal patch() keys (${patchKeys.size}) exceeds budget (${maxUniqueKeys}); share programs via uniforms`);
  }
  return { count: patchKeys.size, keys: patchKeys, findings };
}
