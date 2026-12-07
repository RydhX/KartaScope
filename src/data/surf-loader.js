import * as THREE from 'three';
import { loadCachedBinary, saveCachedBinaryDeferred } from '../core/cache.js';
import { buildSurfAndHeight } from '../workers/surf-core.js';

function resolveSurfCell(ctx) {
  const { CFG, SD, SW, renderer } = ctx;
  const maxTex = Math.min(4096, renderer?.capabilities?.maxTextureSize || 4096);
  return Math.max(CFG.surfCell || 2, Math.ceil(Math.max(SW, SD) / (maxTex - 16)));
}

function packSurfPayload(ctx, G2) {
  const { MODB, RAILPL, REC, ROADS, SD, SPEC, SW, SX0, SZ0, TREES, hj, orient, pts2 } = ctx;

  // 1. MODB buildings
  let totalBPts = 0;
  for (let i = 0; i < MODB.length; i++) totalBPts += MODB[i].ring.length;
  const bPts = new Float32Array(totalBPts * 2);
  const bOff = new Uint32Array(MODB.length);
  const bLen = new Uint16Array(MODB.length);
  const bTyp = new Uint8Array(MODB.length);
  const bIsVilla = new Uint8Array(MODB.length);
  const bCX = new Float32Array(MODB.length);
  const bCZ = new Float32Array(MODB.length);
  const bH = new Float32Array(MODB.length);
  let p = 0;
  const inModb = new Set();
  for (let i = 0; i < MODB.length; i++) {
    const B = MODB[i], ring = B.ring;
    if (B.r) inModb.add(B.r);
    bOff[i] = p; bLen[i] = ring.length;
    for (let k = 0; k < ring.length; k++) { bPts[p++] = ring[k][0]; bPts[p++] = ring[k][1]; }
    const typ = B.typ || '';
    bTyp[i] = typ === 'kampung' ? 1 : typ === 'rumah' ? 2 : typ === 'ruko' ? 3 : /kantor|hotel|komersial|apartemen/.test(typ) ? 4 : 0;
    bIsVilla[i] = (B.r.zone === 'villa' || /neoklasik|kontemp|biofilik|american/.test(B.r.indoArch || '')) ? 1 : 0;
    bCX[i] = B.c[0]; bCZ[i] = B.c[1];
    bH[i] = (typeof B.top === 'number' ? B.top : (B.r.h || 7));
  }

  // 2. REC.b landmarks/bespoke/building:part parents NOT already rasterized via MODB
  const lmRings = [];
  const lmHs = [];
  let totalLmPts = 0;
  for (let i = 0; i < REC.b.length; i++) {
    const r = REC.b[i];
    if (inModb.has(r) || r._skipOverlap || r.mon) continue;
    const rh = r.h || 0;
    if (rh < 4) continue;
    const ring = orient(r.r.map(pts2))[0];
    if (!ring || ring.length < 3) continue;
    lmRings.push(ring); lmHs.push(rh); totalLmPts += ring.length;
  }
  const lmPts = new Float32Array(totalLmPts * 2);
  const lmOff = new Uint32Array(lmRings.length);
  const lmLen = new Uint16Array(lmRings.length);
  const lmH = new Float32Array(lmRings.length);
  p = 0;
  for (let i = 0; i < lmRings.length; i++) {
    const rg = lmRings[i];
    lmOff[i] = p; lmLen[i] = rg.length; lmH[i] = lmHs[i];
    for (let k = 0; k < rg.length; k++) { lmPts[p++] = rg[k][0]; lmPts[p++] = rg[k][1]; }
  }

  // 3. Elevated rail & roads
  const lines = [];
  let totalLPts = 0;
  for (const rl of RAILPL) if (rl.y > 1.5) { lines.push([rl.pl.p, 3.2, rl.y + 1.0]); totalLPts += rl.pl.p.length; }
  for (const rd of ROADS) if (rd.r.y > 1.5) { lines.push([rd.pl.p, (rd.r.w || 8) * 0.5, rd.r.y + 0.5]); totalLPts += rd.pl.p.length; }
  const linePts = new Float32Array(totalLPts * 2);
  const lineOff = new Uint32Array(lines.length);
  const lineLen = new Uint16Array(lines.length);
  const lineHW = new Float32Array(lines.length);
  const lineH = new Float32Array(lines.length);
  p = 0;
  for (let i = 0; i < lines.length; i++) {
    const [pts, hw, h] = lines[i];
    lineOff[i] = p; lineLen[i] = pts.length; lineHW[i] = hw; lineH[i] = h;
    for (let k = 0; k < pts.length; k++) { linePts[p++] = pts[k][0]; linePts[p++] = pts[k][1]; }
  }

  // 4. Trees
  const tCount = TREES.length;
  const tXY = new Float32Array(tCount * 2);
  const tRad = new Float32Array(tCount);
  const tH = new Float32Array(tCount);
  for (let i = 0; i < tCount; i++) {
    const [tx, tz, sp, src, shr] = TREES[i], S0 = SPEC[sp] || SPEC[0];
    const sc = (src === 0 ? 1.05 : 0.95) * (0.75 + 0.5 * hj(tx, tz)) * (shr || 1);
    tXY[i * 2] = tx; tXY[i * 2 + 1] = tz;
    tH[i] = (S0.H || 10) * sc * (0.88 + 0.25 * hj(tz, tx));
    tRad[i] = Math.max(2.5, (S0.R || 4) * sc);
  }

  return {
    SX0, SZ0, SW, SD, G2,
    bPts, bOff, bLen, bTyp, bIsVilla, bCX, bCZ, bH, bCount: MODB.length,
    lmPts, lmOff, lmLen, lmH, lmCount: lmRings.length,
    monas: ctx.state.MONAS ? ctx.state.MONAS.c : null,
    linePts, lineOff, lineLen, lineHW, lineH, lineCount: lines.length,
    tXY, tRad, tH, tCount,
  };
}

async function runSurfWorker(ctx, g2) {
  const payload = packSurfPayload(ctx, g2);
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('../workers/surf.worker.js', import.meta.url), { type: 'module' });
      const transfer = [
        payload.bPts.buffer, payload.bOff.buffer, payload.bLen.buffer, payload.bTyp.buffer,
        payload.bIsVilla.buffer, payload.bCX.buffer, payload.bCZ.buffer, payload.bH.buffer,
        payload.lmPts.buffer, payload.lmOff.buffer, payload.lmLen.buffer, payload.lmH.buffer,
        payload.linePts.buffer, payload.lineOff.buffer, payload.lineLen.buffer, payload.lineHW.buffer, payload.lineH.buffer,
        payload.tXY.buffer, payload.tRad.buffer, payload.tH.buffer,
      ];
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          worker.terminate();
          reject(new Error('surf-worker timeout'));
        }, 15000);
        worker.onmessage = (ev) => {
          clearTimeout(timer);
          worker.terminate();
          if (ev.data?.ok) resolve(ev.data);
          else reject(new Error(ev.data?.error || 'surf-worker failed'));
        };
        worker.onerror = (err) => {
          clearTimeout(timer);
          worker.terminate();
          reject(err);
        };
        worker.onmessageerror = (err) => {
          clearTimeout(timer);
          worker.terminate();
          reject(err);
        };
        worker.postMessage(payload, transfer);
      });
    } catch (_) {
      // Main-thread fallback repacks cleanly without duplicating buffers in the happy path
    }
  }
  return buildSurfAndHeight(packSurfPayload(ctx, g2));
}

function saveSurfCache(metaTs, cacheTag, res, tier) {
  const meta = {
    NX: res.NX,
    NZ: res.NZ,
    HX: res.HX,
    HZ: res.HZ,
    surfBytes: res.data.byteLength,
  };
  const surfData = res.data;
  const heightData = res.hData;
  saveCachedBinaryDeferred(metaTs, cacheTag, meta, () => {
    const combined = new Uint8Array(surfData.byteLength + heightData.byteLength);
    combined.set(surfData, 0);
    combined.set(new Uint8Array(heightData.buffer, heightData.byteOffset, heightData.byteLength), surfData.byteLength);
    return combined;
  }, tier);
}

function applySurfTextures(ctx, res, g2, sourceTag) {
  const { U, renderer } = ctx;
  const tex = new THREE.DataTexture(res.data, res.NX, res.NZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 4);
  tex.needsUpdate = true;
  const oldSurf = U.uSurfTex.value;
  U.uSurfTex.value = tex;
  ctx.resources?.markShared?.(tex);
  if (oldSurf && oldSurf._isSurfPlaceholder) oldSurf.dispose();
  window.__surf = { NX: res.NX, NZ: res.NZ, G2: g2, source: sourceTag, cached: sourceTag !== 'worker' };

  const hTex = new THREE.DataTexture(res.hData, res.HX, res.HZ, THREE.RGBAFormat, THREE.HalfFloatType);
  hTex.magFilter = THREE.LinearFilter;
  hTex.minFilter = THREE.LinearFilter;
  hTex.wrapS = hTex.wrapT = THREE.ClampToEdgeWrapping;
  hTex.generateMipmaps = false;
  hTex.needsUpdate = true;
  const oldH = U.uHeightTex.value;
  U.uHeightTex.value = hTex;
  ctx.resources?.markShared?.(hTex);
  if (oldH && oldH._isSurfPlaceholder) oldH.dispose();
}

export async function initSurfaceMaps(ctx) {
  const { CFG, GPU, META, U } = ctx;
  const g2 = resolveSurfCell(ctx);
  const tier = GPU?.tier;
  const cacheTag = `surf-height-g${g2}`;
  const forceProc = /[?&]procedural=1/.test(location.search);

  // Constrained / Mobile OOM Guard: keep 1x1 neutral fallback DataTextures (~0 MB VRAM vs ~55 MB raw RGBA8+RGBA16F)
  if (!forceProc && (CFG?.skipHeavyBakes || CFG?.isConstrainedDevice || GPU?.skipHeavyBakes)) {
    if (!U.uSurfTex.value) {
      const pSurf = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
      pSurf._isSurfPlaceholder = true;
      pSurf.minFilter = THREE.LinearFilter;
      pSurf.magFilter = THREE.LinearFilter;
      pSurf.wrapS = pSurf.wrapT = THREE.ClampToEdgeWrapping;
      pSurf.needsUpdate = true;
      ctx.resources?.markShared?.(pSurf);
      U.uSurfTex.value = pSurf;
    }
    if (!U.uHeightTex.value) {
      const pH = new THREE.DataTexture(new Uint16Array([0, 0, 15360, 0]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
      pH._isSurfPlaceholder = true;
      pH.minFilter = THREE.LinearFilter;
      pH.magFilter = THREE.LinearFilter;
      pH.wrapS = pH.wrapT = THREE.ClampToEdgeWrapping;
      pH.generateMipmaps = false;
      pH.needsUpdate = true;
      ctx.resources?.markShared?.(pH);
      U.uHeightTex.value = pH;
    }
    window.__surf = { NX: 1, NZ: 1, G2: g2, source: 'constrained-placeholder', cached: false };
    return;
  }

  // Fast Path 1: Pre-compiled offline surf-height.bin.gz decoded in parallel Web Worker (0 ms critical path!)
  if (!forceProc && ctx.PREBAKED?.surfHeightPromise) {
    // Seed 1x1 neutral placeholders so Frame 1 never blocks on network/gunzip if still in flight
    if (!U.uSurfTex.value) {
      const pSurf = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
      pSurf._isSurfPlaceholder = true; pSurf.needsUpdate = true;
      U.uSurfTex.value = pSurf;
    }
    if (!U.uHeightTex.value) {
      const pH = new THREE.DataTexture(new Uint16Array([0, 0, 15360, 0]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
      pH._isSurfPlaceholder = true; pH.needsUpdate = true;
      U.uHeightTex.value = pH;
    }
    const attachPrebaked = async () => {
      const maps = await ctx.PREBAKED.surfHeightPromise;
      if (maps?.surf?.data && maps?.height?.data) {
        applySurfTextures(ctx, {
          NX: maps.surf.w,
          NZ: maps.surf.h,
          HX: maps.height.w,
          HZ: maps.height.h,
          data: maps.surf.data,
          hData: maps.height.data,
        }, maps.surf.extra?.g2 || g2, 'prebaked');
        return true;
      }
      return false;
    };
    // Give already-decoded worker payload up to 40ms to attach synchronously before Frame 1; otherwise resolve non-blocking!
    const fastHit = await Promise.race([attachPrebaked(), new Promise(r => setTimeout(() => r('pending'), 40))]);
    if (fastHit === true) return;
    if (fastHit === 'pending') {
      attachPrebaked().then(ok => {
        if (!ok) {
          runSurfWorker(ctx, g2).then(res => applySurfTextures(ctx, res, g2, 'worker')).catch(() => {});
        }
      }).catch(() => {});
      return;
    }
  }

  let res = null;
  const cached = await loadCachedBinary(META?.ts, cacheTag, tier);
  if (cached && cached.meta?.NX && cached.meta?.HX) {
    const { NX, NZ, HX, HZ, surfBytes } = cached.meta;
    if (cached.bytes.byteLength === surfBytes + HX * HZ * 8) {
      const data = cached.bytes.subarray(0, surfBytes);
      const hByteOffset = cached.bytes.byteOffset + surfBytes;
      const hData = (hByteOffset & 1) === 0
        ? new Uint16Array(cached.bytes.buffer, hByteOffset, HX * HZ * 4)
        : (() => {
            const hRaw = cached.bytes.slice(surfBytes);
            return new Uint16Array(hRaw.buffer, hRaw.byteOffset, hRaw.byteLength >> 1);
          })();
      res = { NX, NZ, HX, HZ, data, hData, fromCache: true };
    }
  }

  if (!res) {
    res = await runSurfWorker(ctx, g2);
    // Defer packing, gzip compression & OPFS/IDB write to browser idle time after shader compile & first frames
    saveSurfCache(META?.ts, cacheTag, res, tier);
  }

  applySurfTextures(ctx, res, g2, res.fromCache ? 'idb-cache' : 'worker');
}
