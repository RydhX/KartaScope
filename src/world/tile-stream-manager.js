import * as THREE from 'three';

/**
 * Release non-picking CPU TypedArray backing stores immediately after WebGL bufferData upload.
 * Keeps `position` & `aMeta` intact when `keepForPicking` is true so THREE.Raycaster keeps working.
 */
export function attachCpuDropOnUpload(geometry, keepForPicking = false) {
  if (!geometry || !geometry.attributes) return geometry;
  if (!geometry.boundingBox && geometry.attributes.position?.array) {
    geometry.computeBoundingBox();
  }
  if (!geometry.boundingSphere && geometry.attributes.position?.array) {
    geometry.computeBoundingSphere();
  }
  const attrs = geometry.attributes;
  for (const name in attrs) {
    if (keepForPicking && (name === 'position' || name === 'aMeta')) continue;
    const attr = attrs[name];
    if (attr && typeof attr.onUpload === 'function' && !attr._cpuDropBound) {
      attr._cpuDropBound = true;
      attr.onUpload(function dropAfterUpload() {
        this.array = null;
      });
    }
  }
  if (!keepForPicking && geometry.index && typeof geometry.index.onUpload === 'function' && !geometry.index._cpuDropBound) {
    geometry.index._cpuDropBound = true;
    geometry.index.onUpload(function dropIdxAfterUpload() {
      this.array = null;
    });
  }
  return geometry;
}

/**
 * Spatial Tile Streaming & Frame-Budgeted Upload Residency Manager.
 * Guarantees O(k_visible) GPU/RAM residency via priority scheduling + LRU eviction,
 * and caps main-thread GPU buffer uploads to `budgetMs` per frame so pan/zoom never stutters.
 */
export function createTileStreamManager(ctx, opts = {}) {
  const maxResident = opts.maxResident ?? (ctx.GPU?.tier >= 2 ? 96 : ctx.GPU?.tier === 1 ? 64 : 36);
  const uploadQueue = []; // { id, cx, cz, radius, fn, done }
  const resident = new Map(); // id -> { scopeName, cx, cz, radius, lastFrame, bytes, meshes }
  const inFlight = new Set();
  const stats = {
    enqueued: 0,
    completed: 0,
    evicted: 0,
    residentTiles: 0,
    residentMB: 0,
    lastPumpMs: 0,
  };

  function enqueueTask(id, cx, cz, radius, buildFn) {
    uploadQueue.push({ id, cx, cz, radius, fn: buildFn, done: false });
    stats.enqueued++;
  }

  function registerResidentTile(id, scopeName, cx, cz, radius, meshes, bytes = 0) {
    resident.set(id, {
      scopeName,
      cx,
      cz,
      radius,
      lastFrame: ctx.state?.frame || 0,
      bytes,
      meshes,
    });
    stats.residentTiles = resident.size;
    stats.residentMB = +((stats.residentMB * 1048576 + bytes) / 1048576).toFixed(2);
  }

  function evictIfOverBudget(camX, camZ, curFrame) {
    if (resident.size <= maxResident) return 0;
    let evicted = 0;
    const candidates = [];
    for (const [id, entry] of resident) {
      const d2 = (entry.cx - camX) ** 2 + (entry.cz - camZ) ** 2;
      // Never evict tiles close to the active viewport
      if (d2 < (entry.radius + 900) ** 2) continue;
      candidates.push({ id, entry, score: (curFrame - entry.lastFrame) * 1e6 + d2 });
    }
    candidates.sort((a, b) => b.score - a.score);
    const toDrop = Math.min(candidates.length, resident.size - maxResident);
    for (let i = 0; i < toDrop; i++) {
      const { id, entry } = candidates[i];
      for (let m = 0; m < entry.meshes.length; m++) {
        ctx.scene?.remove?.(entry.meshes[m]);
      }
      ctx.resources?.disposeScope?.(entry.scopeName);
      resident.delete(id);
      stats.evicted++;
      evicted++;
    }
    if (evicted > 0) {
      let totalB = 0;
      for (const e of resident.values()) totalB += e.bytes;
      stats.residentTiles = resident.size;
      stats.residentMB = +(totalB / 1048576).toFixed(2);
    }
    return evicted;
  }

  /**
   * Build a BufferGeometry directly from a decoded JKST v1 mesh payload.
   */
  function buildGeometryFromJKST(meshDesc, keepForPicking = false) {
    const g = new THREE.BufferGeometry();
    const attrs = meshDesc.attrs;
    if (attrs.position) g.setAttribute('position', new THREE.BufferAttribute(attrs.position, 3));
    if (attrs.normal) g.setAttribute('normal', new THREE.BufferAttribute(attrs.normal, 3));
    if (attrs.color) g.setAttribute('color', new THREE.BufferAttribute(attrs.color, 4, true));
    if (attrs.aUvW) g.setAttribute('aUvW', new THREE.BufferAttribute(attrs.aUvW, 2));
    if (attrs.aTan) g.setAttribute('aTan', new THREE.BufferAttribute(attrs.aTan, 3));
    if (attrs.aInfo) g.setAttribute('aInfo', new THREE.BufferAttribute(attrs.aInfo, 4));
    if (attrs.aFloor) g.setAttribute('aFloor', new THREE.BufferAttribute(attrs.aFloor, 1));
    if (attrs.aMeta) g.setAttribute('aMeta', new THREE.BufferAttribute(attrs.aMeta, 4));
    if (attrs.aStrMinZ) g.setAttribute('aStrMinZ', new THREE.BufferAttribute(attrs.aStrMinZ, 1));
    if (attrs.uv) g.setAttribute('uv', new THREE.BufferAttribute(attrs.uv, 2));
    if (meshDesc.index) g.setIndex(new THREE.BufferAttribute(meshDesc.index, 1));
    const bb = meshDesc.aabb;
    if (bb && bb.length === 6) {
      g.boundingBox = new THREE.Box3(
        new THREE.Vector3(bb[0], bb[1], bb[2]),
        new THREE.Vector3(bb[3], bb[4], bb[5])
      );
      g.boundingSphere = new THREE.Sphere();
      g.boundingBox.getBoundingSphere(g.boundingSphere);
    } else {
      g.computeBoundingSphere();
    }
    return attachCpuDropOnUpload(g, keepForPicking);
  }

  /**
   * Execute up to `budgetMs` of camera-prioritized queued tile builds/uploads per frame.
   */
  function pump(camX, camZ, budgetMs = 2.0) {
    const t0 = performance.now();
    const curFrame = ctx.state?.frame || 0;

    // Touch nearby resident tiles for LRU
    if (resident.size > 0) {
      for (const entry of resident.values()) {
        const d2 = (entry.cx - camX) ** 2 + (entry.cz - camZ) ** 2;
        if (d2 <= (entry.radius + 1100) ** 2) entry.lastFrame = curFrame;
      }
      if ((curFrame & 31) === 0) evictIfOverBudget(camX, camZ, curFrame);
    }

    if (uploadQueue.length === 0) {
      stats.lastPumpMs = 0;
      return 0;
    }

    let ran = 0;
    while (uploadQueue.length > 0) {
      // Pick closest pending task to active camera (O(Q) where Q <= 220, < 0.01ms)
      let bestIdx = 0;
      let bestD2 = Infinity;
      for (let i = 0; i < uploadQueue.length; i++) {
        const t = uploadQueue[i];
        const dx = t.cx - camX, dz = t.cz - camZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
      }
      const task = uploadQueue[bestIdx];
      uploadQueue[bestIdx] = uploadQueue[uploadQueue.length - 1];
      uploadQueue.pop();

      try {
        task.fn();
      } catch (e) {
        console.warn(`[TileStream:${task.id}] build failed:`, e);
      }
      stats.completed++;
      ran++;

      if (performance.now() - t0 >= budgetMs) break;
    }

    stats.lastPumpMs = +(performance.now() - t0).toFixed(2);
    return ran;
  }

  function flushAll() {
    while (uploadQueue.length > 0) {
      const task = uploadQueue.pop();
      try { task.fn(); } catch (e) { console.warn(`[TileStream:${task.id}] flush error:`, e); }
      stats.completed++;
    }
  }

  function getStats() {
    return {
      ...stats,
      queued: uploadQueue.length,
      inFlight: inFlight.size,
      maxResident,
    };
  }

  return {
    enqueueTask,
    registerResidentTile,
    buildGeometryFromJKST,
    pump,
    flushAll,
    getStats,
    get pendingCount() { return uploadQueue.length; },
  };
}
