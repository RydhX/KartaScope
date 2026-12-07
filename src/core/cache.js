/**
 * Persistent client binary cache for deterministic city maps (uSurfTex, uHeightTex, baked city textures, wind PDE).
 * Uses OPFS (Origin Private File System) with automatic IndexedDB fallback and gzip compression.
 * Repeat visits skip multi-second CPU rasterization & canvas baking completely.
 */

const DB_NAME = 'jaksim-bake-cache';
const DB_STORE = 'blobs';
const CACHE_SCHEMA = 'v3';
const KEY_PREFIX = `jaksim-${CACHE_SCHEMA}-`;
const HEADER_SIZE = 16;

function sanitizePart(val, fallback = '0') {
  const s = String(val ?? fallback).replace(/[^a-zA-Z0-9_-]/g, '');
  return s || fallback;
}

function makeKey(metaTs, tag, tier) {
  const ts = sanitizePart(metaTs, '0');
  const tPart = tier !== undefined && tier !== null ? `-t${sanitizePart(tier, '0')}` : '';
  return `${KEY_PREFIX}${ts}${tPart}-${sanitizePart(tag, 'blob')}`;
}

let _dbPromise = null;
let _pruneScheduled = false;

async function gzipBytes(u8) {
  if (typeof CompressionStream === 'undefined') return { gz: false, view: u8 };
  const cs = new CompressionStream('gzip');
  // Start draining readable BEFORE writing so large buffers never deadlock on stream backpressure
  const readPromise = new Response(cs.readable).arrayBuffer();
  const w = cs.writable.getWriter();
  const writePromise = (async () => {
    try {
      await w.write(u8);
      await w.close();
    } catch (err) {
      await w.abort(err).catch(() => {});
      throw err;
    }
  })();
  const [ab] = await Promise.all([readPromise, writePromise]);
  return { gz: true, view: new Uint8Array(ab) };
}

async function gunzipBytes(u8, gz) {
  if (!gz) return u8;
  if (typeof DecompressionStream === 'undefined') throw new Error('no-decompression-stream');
  const ds = new DecompressionStream('gzip');
  // Drain readable concurrently with write to avoid backpressure stall
  const readPromise = new Response(ds.readable).arrayBuffer();
  const w = ds.writable.getWriter();
  const writePromise = (async () => {
    try {
      await w.write(u8);
      await w.close();
    } catch (err) {
      await w.abort(err).catch(() => {});
      throw err;
    }
  })();
  const [out] = await Promise.all([readPromise, writePromise]);
  return new Uint8Array(out);
}

function openIDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no-idb'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DB_STORE)) req.result.createObjectStore(DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { _dbPromise = null; reject(req.error); };
  });
  return _dbPromise;
}

async function readOPFS(key) {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(key);
    const file = await fh.getFile();
    const buf = await file.arrayBuffer();
    return buf && buf.byteLength >= HEADER_SIZE ? buf : null;
  } catch (_) {
    return null;
  }
}

async function writeOPFS(key, ab) {
  if (!navigator.storage?.getDirectory) return false;
  let root = null;
  let created = false;
  try {
    root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(key, { create: true });
    created = true;
    if (typeof fh.createWritable !== 'function') {
      await root.removeEntry(key).catch(() => {});
      return false;
    }
    const writable = await fh.createWritable();
    await writable.write(ab);
    await writable.close();
    return true;
  } catch (_) {
    if (root && created) await root.removeEntry(key).catch(() => {});
    return false;
  }
}

async function readIDB(key) {
  try {
    const db = await openIDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

async function writeIDB(key, val) {
  try {
    const db = await openIDB();
    await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) {
    // Non-fatal in private browsing / quota restricted contexts
  }
}

/**
 * Remove stale cache keys from older schema versions (e.g. v1/v2) or older dataset timestamps.
 * Runs asynchronously in the background so boot is never delayed.
 */
export async function pruneStaleCache(activeMetaTs) {
  const activePrefix = activeMetaTs ? `${KEY_PREFIX}${sanitizePart(activeMetaTs, '0')}-` : null;
  const isStale = (key) => {
    if (typeof key !== 'string' || !key.startsWith('jaksim-')) return false;
    if (!key.startsWith(KEY_PREFIX)) return true;
    return activePrefix !== null && !key.startsWith(activePrefix);
  };

  if (navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      if (typeof root.keys === 'function') {
        const stale = [];
        for await (const name of root.keys()) {
          if (isStale(name)) stale.push(name);
        }
        for (const name of stale) {
          await root.removeEntry(name).catch(() => {});
        }
      }
    } catch (_) {
      // OPFS enumeration unsupported or denied
    }
  }

  try {
    const db = await openIDB();
    await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      const store = tx.objectStore(DB_STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = req.result || [];
        for (let i = 0; i < keys.length; i++) {
          if (isStale(keys[i])) store.delete(keys[i]);
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) {
    // Non-fatal in private browsing / quota restricted contexts
  }
}

function scheduleIdle(fn, delayMs = 1200, timeoutMs = 4000) {
  const run = () => {
    try {
      const res = fn();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch (_) {
      // Best-effort idle task
    }
  };
  const defer = () => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: timeoutMs });
    } else {
      run();
    }
  };
  setTimeout(defer, delayMs);
}

function schedulePrune(activeMetaTs) {
  if (_pruneScheduled) return;
  _pruneScheduled = true;
  scheduleIdle(() => pruneStaleCache(activeMetaTs), 1500, 5000);
}

/**
 * Pack a manifest + binary payload with an 8-byte aligned header so zero-copy TypedArray views
 * (Uint16Array / Float32Array / Float64Array) never hit alignment faults:
 * [0..3]  magic 'JKB3'
 * [4..7]  flags (byte 4 bit0 = gzip, bytes 5..7 reserved 0)
 * [8..11] metaLen u32 LE
 * [12..15] payloadOffset u32 LE = (16 + metaLen + 7) & ~7
 * [16..16+metaLen) UTF-8 JSON meta
 * [16+metaLen..payloadOffset) zero padding (0..7B)
 * [payloadOffset..end) payload bytes (8-byte aligned!)
 */
function encodeEnvelope(meta, payloadView, gz) {
  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const payloadOffset = (HEADER_SIZE + metaBytes.length + 7) & ~7;
  const out = new Uint8Array(payloadOffset + payloadView.byteLength);
  out[0] = 0x4a; out[1] = 0x4b; out[2] = 0x42; out[3] = 0x33; // 'JKB3'
  out[4] = gz ? 1 : 0;
  const dv = new DataView(out.buffer);
  dv.setUint32(8, metaBytes.length, true);
  dv.setUint32(12, payloadOffset, true);
  out.set(metaBytes, HEADER_SIZE);
  out.set(payloadView, payloadOffset);
  return out.buffer;
}

function decodeEnvelope(ab) {
  if (!ab || ab.byteLength < HEADER_SIZE) return null;
  const u8 = new Uint8Array(ab);
  if (u8[0] !== 0x4a || u8[1] !== 0x4b || u8[2] !== 0x42 || u8[3] !== 0x33) return null;
  const gz = (u8[4] & 1) !== 0;
  const dv = new DataView(ab);
  const metaLen = dv.getUint32(8, true);
  const payloadOffset = dv.getUint32(12, true);
  if (payloadOffset < HEADER_SIZE || payloadOffset > ab.byteLength) return null;
  if (HEADER_SIZE + metaLen > payloadOffset || (payloadOffset & 7) !== 0) return null;
  const meta = JSON.parse(new TextDecoder().decode(u8.subarray(HEADER_SIZE, HEADER_SIZE + metaLen)));
  // Zero-copy 8-byte-aligned payload view into the loaded ArrayBuffer
  const payload = new Uint8Array(ab, payloadOffset);
  return { meta, payload, gz };
}

export async function loadCachedBinary(metaTs, tag, tier) {
  schedulePrune(metaTs);
  const key = makeKey(metaTs, tag, tier);
  try {
    const raw = (await readOPFS(key)) || (await readIDB(key));
    if (!raw) return null;
    const env = decodeEnvelope(raw);
    if (!env) return null;
    const bytes = await gunzipBytes(env.payload, env.gz);
    return { meta: env.meta, bytes };
  } catch (_) {
    return null;
  }
}

export async function saveCachedBinary(metaTs, tag, meta, u8, tier) {
  schedulePrune(metaTs);
  const key = makeKey(metaTs, tag, tier);
  try {
    const { gz, view } = await gzipBytes(u8);
    const env = encodeEnvelope(meta, view, gz);
    const ok = await writeOPFS(key, env);
    if (!ok) await writeIDB(key, env);
  } catch (_) {
    // Cache persistence is best-effort
  }
}

/**
 * Defer non-critical cache compression & OPFS/IndexedDB writes behind requestIdleCallback
 * (with setTimeout(..., 1200) fallback) so persistence never competes with WebGL shader
 * compilation or the first rendered frames. Accepts either a Uint8Array or a lazy builder.
 */
export function saveCachedBinaryDeferred(metaTs, tag, meta, bytesOrFactory, tier, opts) {
  const delayMs = opts?.delayMs ?? 1200;
  const timeoutMs = opts?.timeoutMs ?? 4000;
  scheduleIdle(async () => {
    const u8 = typeof bytesOrFactory === 'function' ? bytesOrFactory() : bytesOrFactory;
    if (!u8 || !u8.byteLength) return;
    await saveCachedBinary(metaTs, tag, meta, u8, tier);
  }, delayMs, timeoutMs);
}
