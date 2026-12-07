import fs from 'node:fs';
import path from 'node:path';
import {
  checkCompiledManifest,
  checkHotLoopAllocations,
  checkObjectUrlLeaks,
  checkPatchKeyBudget,
  checkTickMaterialUpdates,
  checkTryFinallyGuard,
  checkWorldDeterminism,
} from './lib/engine-invariants.mjs';

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.js') || name.endsWith('.mjs')) out.push(p.replace(/\\/g, '/'));
  }
  return out;
}

const files = walk('src');
const scriptFiles = walk('scripts');
const fileMap = {};
for (const f of [...files, ...scriptFiles]) fileMap[f] = fs.readFileSync(f, 'utf8');
const findings = [];
const warnings = [];

// 1. Check URL.createObjectURL has matching URL.revokeObjectURL
findings.push(...checkObjectUrlLeaks(fileMap));

// 2. Check temporary render/scene/camera state mutations without try/finally
findings.push(...checkTryFinallyGuard(fileMap['src/loop/shadows-wind-aq.js'], 'function renderCityShadow(', 'src/loop/shadows-wind-aq.js'));
findings.push(...checkTryFinallyGuard(fileMap['src/loop/shadows-wind-aq.js'], 'function renderDynShadow(', 'src/loop/shadows-wind-aq.js'));
{
  const pip = fileMap['src/post/pipeline.js'];
  const clIdx = pip.indexOf('class CloudOverlayPass');
  if (clIdx >= 0) {
    findings.push(...checkTryFinallyGuard(pip.slice(clIdx), 'render(renderer, writeBuffer, readBuffer)', 'src/post/pipeline.js:CloudOverlayPass'));
  }
}

// 3. Check mid-frame material.needsUpdate = true inside frame-loop.js tick() & hot-loop THREE allocations
findings.push(...checkTickMaterialUpdates(fileMap['src/loop/frame-loop.js']));
findings.push(...checkHotLoopAllocations(fileMap['src/loop/frame-loop.js'], 'function tick(', 'src/loop/frame-loop.js'));
findings.push(...checkHotLoopAllocations(fileMap['src/sim/traffic.js'], 'function stepTraffic(', 'src/sim/traffic.js'));
findings.push(...checkHotLoopAllocations(fileMap['src/sim/trains-peds-life.js'], 'function stepPeds(', 'src/sim/trains-peds-life.js'));
findings.push(...checkWorldDeterminism(fileMap));

// 4. Check unique patch keys budget
{
  const patchAudit = checkPatchKeyBudget(fileMap, 40);
  findings.push(...patchAudit.findings);
  let logoCalls = 0;
  for (const f of files) {
    logoCalls += (fileMap[f].match(/\bmkOfficialLogoMat\(/g) || []).length;
  }
  warnings.push(`[INFO] Unique literal patch() keys: ${patchAudit.count}, mkOfficialLogoMat() calls: ${logoCalls}`);
}

// 5. Check surf-loader / osm-loader transfer lists
{
  const sl = fs.readFileSync('src/data/surf-loader.js', 'utf8');
  if (sl.includes('postMessage(') && !sl.includes('transfer')) {
    warnings.push(`[CLONE] src/data/surf-loader.js: worker payload cloned without transfer list`);
  }
}

// 6. Check compiled world artifacts when compiled data exists (skip in Phase 1 synthetic mode)
{
  if (fs.existsSync('public/compiled/manifest.json')) {
    const reqCompiled = [
      'public/compiled/manifest.json',
      'public/compiled/pbr-bakes.bin.gz',
      'public/compiled/wind-8dir.bin.gz',
    ];
    for (const p of reqCompiled) {
      if (!fs.existsSync(p) || fs.statSync(p).size <= 0) {
        findings.push(`[COMPILED-ASSET] Missing or empty compiled world artifact: ${p}`);
      }
    }
    findings.push(...checkCompiledManifest(fs.readFileSync('public/compiled/manifest.json', 'utf8')));
  } else {
    warnings.push(`[INFO] Compiled world bakes absent (Phase 1 synthetic mode)`);
  }
}

// 7. Check AQ governor, cloudSteps clamp, and shadow DepthTexture regressions
{
  const aq = fs.readFileSync('src/loop/shadows-wind-aq.js', 'utf8');
  if (/Math\.max\(\s*(?:48|56)\s*,/.test(aq)) {
    findings.push(`[AQ-REGRESSION] src/loop/shadows-wind-aq.js: upward cloudSteps clamp Math.max(48/56) detected`);
  }
  if (aq.includes('now - AQ.t0 < 8000') || /if\s*\(\s*rdt\s*>\s*250\s*\)\s*return\b/.test(aq)) {
    findings.push(`[AQ-REGRESSION] src/loop/shadows-wind-aq.js: blind 8000ms settle or rdt > 250 hitch-drop detected`);
  }
  const shRegion = aq.slice(0, Math.min(aq.length, 6000));
  if (/CITYSH[\s\S]{0,600}DepthTexture|DYN[\s\S]{0,600}DepthTexture/.test(shRegion)) {
    findings.push(`[SHADOW-REGRESSION] src/loop/shadows-wind-aq.js: DepthTexture attached to CITYSH/DYN (Metal 4x regression)`);
  }
}

// 8. Check hierarchical spatial edge bucketing in stepTraffic
{
  const tr = fs.readFileSync('src/sim/traffic.js', 'utf8');
  const stIdx = tr.indexOf('function stepTraffic');
  if (stIdx >= 0) {
    const stBody = tr.slice(stIdx, stIdx + 12000);
    if (!stBody.includes('EDGE_TILES') && !stBody.includes('OCC_EDGES')) {
      findings.push(`[TRAFFIC-REGRESSION] src/sim/traffic.js: stepTraffic does not use EDGE_TILES or OCC_EDGES`);
    }
  }
}

// 9. Check World B incremental streaming, abort guards, and disposal shadow rescan
{
  for (const wf of ['src/world-b/world-b-arch.js', 'src/world-b/cel-world-geo.js']) {
    const ws = fs.readFileSync(wf, 'utf8');
    if (!ws.includes('pumpBuild') || !ws.includes('buildGen')) {
      findings.push(`[WORLDB-STREAM] ${wf}: missing pumpBuild or buildGen abort guard`);
    }
  }
  const wbi = fs.readFileSync('src/world-b/index.js', 'utf8');
  if (!/worldBArch\.ensureBuilt\([^)]+cam|worldBArch\.ensureBuilt\([^)]+CAM/.test(wbi)) {
    findings.push(`[WORLDB-STREAM] src/world-b/index.js: worldBArch.ensureBuilt does not pass camera coordinates`);
  }
  const pip = fs.readFileSync('src/post/pipeline.js', 'utf8');
  const dIdx = pip.indexOf('function disposeWorldB');
  if (dIdx >= 0) {
    const dBody = pip.slice(dIdx, dIdx + 400);
    if (!dBody.includes('_rescanShadows') || !dBody.includes('_staticVisDirty')) {
      findings.push(`[WORLDB-DISPOSE] src/post/pipeline.js: disposeWorldB does not reset _rescanShadows and _staticVisDirty`);
    }
  }
}

// 10. Phase 0: Loop fault resilience, wall-clock World B eviction, live reveal gate, truthful RT inventory & ResourceRegistry
{
  const fl = fs.readFileSync('src/loop/frame-loop.js', 'utf8');
  const tickIdx = fl.indexOf('function tick(');
  const tickHead = tickIdx >= 0 ? fl.slice(tickIdx, tickIdx + 1200) : '';
  if (!tickHead.includes('finally') || !tickHead.includes('scheduleNext()')) {
    findings.push(`[LOOP-SAFETY] src/loop/frame-loop.js: tick() must call scheduleNext() inside a try/finally guard`);
  }
  if (/const\s+med\s*=\s*16\.7\b/.test(fl)) {
    findings.push(`[DEAD-GATE] src/loop/frame-loop.js: reveal gate still hardcodes const med = 16.7`);
  }
  if (fl.includes('_wbIdleS += dt')) {
    findings.push(`[EVICTION-CLOCK] src/loop/frame-loop.js: World B eviction uses clamped sim dt instead of wall-clock performance.now()`);
  }
  const aq = fs.readFileSync('src/loop/shadows-wind-aq.js', 'utf8');
  const invIdx = aq.indexOf('function getResourceInventory');
  const invBody = invIdx >= 0 ? aq.slice(invIdx, invIdx + 2200) : '';
  if (!invBody.includes('volPass?.rtM') || !invBody.includes('bloom?.mips') || !invBody.includes('BOKEH_PASS?.rtA') || !invBody.includes('BOKEH_PASS?.rt')) {
    findings.push(`[TELEMETRY-RT] src/loop/shadows-wind-aq.js: getResourceInventory missing real RT fields (rtM/mips/rtA/rt)`);
  }
  if (!fs.existsSync('src/core/resource-registry.js')) {
    findings.push(`[OWNERSHIP] Missing src/core/resource-registry.js`);
  }
}

// 11. Phase 2: Prebaked city bakes, zero main-thread Gauss-Seidel wind solver, and TileStreamManager wired
{
  const twb = fs.readFileSync('src/world/vegetation/trees-wind-bakes.js', 'utf8');
  if (twb.includes('const solveDir =') || twb.includes('requestIdleCallback')) {
    findings.push(`[WIND-STALL] src/world/vegetation/trees-wind-bakes.js: synchronous main-thread solveDir/requestIdleCallback fallback still present`);
  }
  if (!fs.existsSync('src/world/tile-stream-manager.js')) {
    findings.push(`[STREAMING] Missing src/world/tile-stream-manager.js`);
  }
}

// 12. Phase 3: Street furniture static collapse, landmark solid merger, and zero _rkNoPiston shader cloning
{
  const sf = fs.readFileSync('src/world/streetscape/street-furniture.js', 'utf8');
  if (!sf.includes('aStrAnchor') || !sf.includes('attachCpuDropOnUpload')) {
    findings.push(`[PHASE3-STREET] src/world/streetscape/street-furniture.js missing static tile merger (aStrAnchor / attachCpuDropOnUpload)`);
  }
  const tk = fs.readFileSync('src/world/lib/toolkit.js', 'utf8');
  if (!tk.includes('archSolidMerged') || !tk.includes('_hasRkHook')) {
    findings.push(`[PHASE3-LMK] src/world/lib/toolkit.js missing archSolidMerged collapse or uRkEnable program sharing`);
  }
}

// 13. Phase 4: O(k) spatial traffic & ped bucketing, zero-traverse CITYSH layer 6, shadowRegistry, staggered fixed-step scheduler
{
  const tr = fs.readFileSync('src/sim/traffic.js', 'utf8');
  const stIdx = tr.indexOf('function stepTraffic(');
  const stEnd = tr.indexOf('window.__tollTrafficAudit', stIdx);
  const stBody = stIdx >= 0 ? tr.slice(stIdx, stEnd > stIdx ? stEnd : stIdx + 20000) : '';
  if (!tr.includes('EDGE_TILES') || /for\s*\(\s*let\s+\w+\s*=\s*0;\s*\w+\s*<\s*VEH\.length/.test(stBody)) {
    findings.push(`[PHASE4-TRAFFIC] src/sim/traffic.js must bucket edges spatially (EDGE_TILES) with zero full-VEH scan in stepTraffic`);
  }
  const tp = fs.readFileSync('src/sim/trains-peds-life.js', 'utf8');
  const spIdx = tp.indexOf('function stepPeds(');
  const spEnd = tp.indexOf('const bikeGeo =', spIdx);
  const spBody = spIdx >= 0 ? tp.slice(spIdx, spEnd > spIdx ? spEnd : spIdx + 18000) : '';
  if (!tp.includes('PED_TILES') || /for\s*\(\s*let\s+\w+\s*=\s*0;\s*\w+\s*<\s*PEDS\.length/.test(spBody)) {
    findings.push(`[PHASE4-PEDS] src/sim/trains-peds-life.js must bucket pedestrians spatially (PED_TILES) with zero full-PEDS scan in stepPeds`);
  }
  const aq = fs.readFileSync('src/loop/shadows-wind-aq.js', 'utf8');
  const csIdx = aq.indexOf('function renderCityShadow(');
  const csEnd = aq.indexOf('const DYN =', csIdx);
  const csBody = csIdx >= 0 ? aq.slice(csIdx, csEnd > csIdx ? csEnd : csIdx + 5000) : '';
  if (!aq.includes('CITYSH.cam.layers.set(6)') || /scene\.traverseVisible\s*\(/.test(csBody) || !aq.includes('shadowRegistry')) {
    findings.push(`[PHASE4-SHADOW] src/loop/shadows-wind-aq.js must use layer-6 zero-traverse renderCityShadow + shadowRegistry`);
  }
  const fl = fs.readFileSync('src/loop/frame-loop.js', 'utf8');
  if (!fl.includes('_sim.bgSlot')) {
    findings.push(`[PHASE4-SCHED] src/loop/frame-loop.js missing staggered fixed-step simulation scheduler`);
  }
}

// 14. Phase 5: Lean VolumetricPass (zero rt2/hF0/hF1), zero-copy SceneRenderPass bypass, and Dual CPU/GPU AQ
{
  const pip = fs.readFileSync('src/post/pipeline.js', 'utf8');
  if (pip.includes('this.rt2 =') || pip.includes('this.hF =')) {
    findings.push(`[PHASE5-VOL] src/post/pipeline.js still allocates redundant VolumetricPass rt2 or hF history RTs`);
  }
  if (!pip.includes('hasSwapBeforeCloud') || !pip.includes('_origSwapBuffers')) {
    findings.push(`[PHASE5-COPY] src/post/pipeline.js missing zero-copy SceneRenderPass bypass`);
  }
  const aq = fs.readFileSync('src/loop/shadows-wind-aq.js', 'utf8');
  if (!aq.includes('applyCpuQ') || !aq.includes('AQ.cpuLvl')) {
    findings.push(`[PHASE5-AQ] src/loop/shadows-wind-aq.js missing independent Dual CPU/GPU AQ governor`);
  }
}

// 15. Phase 6: Raycast CPU-drop safety, airborne reveal-wave exemption, and Stage-0 district hook
{
  const pk = fs.readFileSync('src/ui/camera-picking-hud.js', 'utf8');
  if (!pk.includes('dropN') || !pk.includes('attrs.normal = undefined')) {
    findings.push(`[PICK-NULL-GUARD] src/ui/camera-picking-hud.js missing dropped-attribute raycast guard`);
  }
  const rn = fs.readFileSync('src/engine/renderer.js', 'utf8');
  if (!rn.includes("key === 'jet'") || !rn.includes('_noRise')) {
    findings.push(`[AIR-REVEAL] src/engine/renderer.js missing airborne _noRise exemption for jet/heli/bird2`);
  }
  const mn = fs.readFileSync('src/main.js', 'utf8');
  const clIdx = mn.indexOf("step('coreLandmarks'");
  const clSlice = clIdx >= 0 ? mn.slice(clIdx, clIdx + 700) : '';
  if (!clSlice.includes('loadStage0Districts') || !clSlice.includes('ctx.LMK.flush()')) {
    findings.push(`[BOOT-DISTRICTS] src/main.js must invoke loadStage0Districts + ctx.LMK.flush() inside Stage 0 coreLandmarks`);
  }
}

// 16. Diurnal Wind Physics & Zero-Orphan Vegetation Invariants
{
  const rn = fs.readFileSync('src/engine/renderer.js', 'utf8');
  const sw = fs.readFileSync('src/atmosphere/sky-weather.js', 'utf8');
  const tw = fs.readFileSync('src/world/vegetation/trees-wind-bakes.js', 'utf8');
  const sf = fs.readFileSync('src/world/streetscape/street-furniture.js', 'utf8');
  const wb = fs.readFileSync('src/world-b/cel-world-geo.js', 'utf8');
  if (!rn.includes('uWindAdv') || !rn.includes('uWindPh') || !rn.includes('uWindMeta') || !sw.includes('function stepWindClock')) {
    findings.push(`[WIND-CLOCK] Missing integrated diurnal wind clock uniforms (uWindAdv/uWindPh/uWindMeta) or stepWindClock`);
  }
  const deadWindRe = /\b(uVeer|uLeafScale|uWindTex|uWindArrOn|ATLAS_AVG|atlasAvg|leafB|dLB)\b|WF\.cur\b/;
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    const m = s.match(deadWindRe);
    if (m) findings.push(`[WIND-DEAD-CODE] ${f}: orphaned wind/tree symbol '${m[0]}' still present`);
  }
  if (/uTime\s*\*\s*\([^)]*(?:\bgu\b|\bgs\b|\bwm\b|rBoost)/.test(tw + rn)) {
    findings.push(`[WIND-SECULAR] Secular time-multiplied gust frequency uTime * f(gust) detected in tree/wind shader`);
  }
  if (!sf.includes('shrubWindV') || !sf.includes("'shrubD', shrubWindV")) {
    findings.push(`[WIND-SHRUB] src/world/streetscape/street-furniture.js must bind shared shrubWindV to both shrubMat and shrubDepthMat`);
  }
  if (!wb.includes('uWindAdv') || !wb.includes('uWindPh')) {
    findings.push(`[WIND-WORLDB] src/world-b/cel-world-geo.js must couple World B trees to integrated diurnal wind (uWindAdv/uWindPh)`);
  }
}

// 17. Shared Tectonic Kernel, Anti-Floating, 8-Role PBR & Living Parcel Infrastructure Invariants
{
  const tkKernel = 'src/world/arch/tectonic-kernel.js';
  const cbPath = 'src/world/arch/component-builders.js';
  const plPath = 'src/world/arch/parcel-ledger.js';
  const mrPath = 'src/world/arch/material-roles.js';
  for (const req of [tkKernel, cbPath, plPath, mrPath]) {
    if (!fs.existsSync(req)) findings.push(`[ARCH-KERNEL] Missing shared tectonic kernel module: ${req}`);
  }
  if (fs.existsSync(tkKernel) && fs.existsSync(cbPath)) {
    const ap = fs.readFileSync('src/world/buildings/arch-primitives.js', 'utf8');
    const pe = fs.readFileSync('src/world/buildings/place-emitter.js', 'utf8');
    const tg = fs.readFileSync('src/world/lib/tectonic-grammar.js', 'utf8');
    const ob = fs.readFileSync('src/world/buildings/osm-buildings.js', 'utf8');
    const ps = fs.readFileSync('src/world/buildings/place-streamer.js', 'utf8');
    const fm = fs.readFileSync('src/world/buildings/facade-modules.js', 'utf8');
    const pc2 = fs.readFileSync('src/world/buildings/parcel-composer.js', 'utf8');
    const sf2 = fs.readFileSync('src/world/streetscape/street-furniture.js', 'utf8');
    const rn2 = fs.readFileSync('src/engine/renderer.js', 'utf8');
    const hud = fs.readFileSync('src/ui/camera-picking-hud.js', 'utf8');

    if (/bx\([^)]+\)\.rotate[XYZ]/.test(ap)) {
      findings.push(`[ARCH-ROTATE] src/world/buildings/arch-primitives.js contains translate-before-rotate bx(...).rotateX/Y/Z`);
    }
    if (!ap.includes('paintGeoLinear') || !ap.includes('PLINTH_EMBED_Y')) {
      findings.push(`[ARCH-PRIM] src/world/buildings/arch-primitives.js must use paintGeoLinear (exact sRGB->linear) and PLINTH_EMBED_Y (-0.15 m)`);
    }
    const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    if (stripComments(pe).includes('ARCH.obb') || stripComments(tg).includes('obbOf(')) {
      findings.push(`[ARCH-NO-PCA-ROOF] place-emitter.js and tectonic-grammar.js must use dominantWallAngle + safeRoofBox (zero PCA obb rooftops)`);
    }
    if (!ob.includes('PLINTH_EMBED_Y') || !ob.includes('emitCappedHollowParapetToGB') || !ob.includes('emitClosedHipRoofToGB') || ob.includes('CELL_B = 640')) {
      findings.push(`[ARCH-SHELL] osm-buildings.js must embed plinths (-0.15m), emit capped hollow parapets & closed-soffit hip roofs, and decode CH=420 chunks`);
    }
    if (!ps.includes('addGeometry(') || !ps.includes('aMatRole')) {
      findings.push(`[ARCH-STREAMER] place-streamer.js must support unscaled addGeometry() and packed aMatRole attribute`);
    }
    if (!fm.includes('aMatRole') || !rn2.includes("key !== 'archP'") || !hud.includes('__toggleWireframe')) {
      findings.push(`[ARCH-SHADER-QA] Missing aMatRole PBR shader decoding, archP formwork exclusion, or Wireframe QA hotkey (__toggleWireframe)`);
    }
    if (!pc2.includes('buildParkingGateAssembly') || !pc2.includes('registerParcelExclusion') || !sf2.includes('inCustomSterile')) {
      findings.push(`[ARCH-LIVING-PARCEL] parcel-composer.js must wire living sub-buildings/gates + registerParcelExclusion honored by street-furniture.js`);
    }
    if (fs.existsSync('public/data/yogya.json.gz') && !fs.existsSync('public/compiled/parcels.bin.gz')) {
      findings.push(`[ARCH-PARCELS] Missing compiled public/compiled/parcels.bin.gz`);
    }
    const tkSrc = fs.readFileSync(tkKernel, 'utf8');
    const cbSrc = fs.readFileSync(cbPath, 'utf8');
    const ckSrc = fs.readFileSync('src/world/buildings/commercial-kits.js', 'utf8');
    if (!tkSrc.includes('fitBrandSign') || !ps.includes('fitBrandSign(') || !cbSrc.includes('export function buildMountedLightboxSign')) {
      findings.push(`[ARCH-LOGO-PRECISION] Missing fitBrandSign aspect lock in tectonic-kernel.js/place-streamer.js or buildMountedLightboxSign in component-builders.js`);
    }
    if (/\bsw\s*\*\s*0\.30\b/.test(ckSrc)) {
      findings.push(`[ARCH-LOGO-STRETCH] Stale stretched sign ratio (sw * 0.30) detected in commercial-kits.js`);
    }
  }
}

console.log('=== KartaScope Performance & Lifecycle Invariant Audit ===');
for (const w of warnings) console.log(w);
for (const f of findings) console.log(f);
console.log(`Summary: ${findings.length} violation(s), ${warnings.length} note(s).`);
if (findings.length > 0 && process.argv.includes('--strict')) process.exit(1);
