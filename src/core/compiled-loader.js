import { decodeJKST } from './jkst-format.js';
import { decodeJKBK } from './jkbk-format.js';
import { isSyntheticDataMode } from '../config/city-config.js';

async function fetchGunzipArrayBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const isGz = u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
  if (!isGz) return buf;
  return await new Response(
    new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).arrayBuffer();
}

/**
 * Small parallel Worker pool for zero-copy gunzip + binary decode of JKST/JKBK assets.
 * Falls back transparently to main-thread decoding if Workers are unavailable.
 */
export function createTileDecodePool(size = 2) {
  const workers = [];
  const pending = new Map();
  let nextId = 1;
  let rr = 0;
  let disposed = false;

  if (typeof Worker !== 'undefined') {
    const n = Math.max(1, Math.min(4, size));
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(new URL('../workers/tile-decode.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (ev) => {
          const { reqId, ok, data, error } = ev.data || {};
          const entry = pending.get(reqId);
          if (!entry) return;
          pending.delete(reqId);
          if (ok) entry.resolve(data);
          else entry.reject(new Error(error || 'Tile decode worker failed'));
        };
        w.onerror = (err) => {
          for (const [id, entry] of pending) {
            if (entry.worker === w) {
              pending.delete(id);
              entry.reject(err);
            }
          }
        };
        workers.push(w);
      } catch (_) {
        break;
      }
    }
  }

  function decode(url, kind) {
    if (disposed) return Promise.reject(new Error('TileDecodePool disposed'));
    const absUrl = new URL(url, typeof location !== 'undefined' ? location.href : 'http://localhost/').href;
    if (workers.length > 0) {
      const w = workers[rr++ % workers.length];
      const reqId = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(reqId, { resolve, reject, worker: w });
        w.postMessage({ reqId, url: absUrl, kind });
      });
    }
    return fetchGunzipArrayBuffer(absUrl).then(buf => {
      if (kind === 'jkst') return decodeJKST(buf);
      if (kind === 'jkbk') return decodeJKBK(buf).entries;
      return buf;
    });
  }

  function dispose() {
    disposed = true;
    for (const entry of pending.values()) entry.reject(new Error('TileDecodePool disposed'));
    pending.clear();
    for (let i = 0; i < workers.length; i++) {
      try { workers[i].terminate(); } catch (_) {}
    }
    workers.length = 0;
  }

  return { decode, dispose, get workerCount() { return workers.length; } };
}

export async function loadPrebakedAssets(baseUrl = './', pool = null, opts = {}) {
  if (isSyntheticDataMode()) return null;
  const skipHeavyBakes = Boolean(opts?.skipHeavyBakes);
  const base = baseUrl.replace(/\/?$/, '/');
  try {
    const manRes = await fetch(`${base}compiled/manifest.json`);
    if (!manRes.ok) return null;
    const manifest = await manRes.json();
    if (!manifest || (manifest.version !== 1 && manifest.version !== 2)) return null;

    const decodeRaw = (url) => pool ? pool.decode(url, 'raw') : fetchGunzipArrayBuffer(url);
    const decodeJkbk = (url) => pool ? pool.decode(url, 'jkbk') : fetchGunzipArrayBuffer(url).then(b => decodeJKBK(b).entries);

    const hasCityBakes = manifest.version >= 2 && !!manifest.cityBakes;
    const [pbrBuf, windBuf, coreBakes] = await Promise.all([
      decodeRaw(`${base}compiled/pbr-bakes.bin.gz`),
      skipHeavyBakes ? Promise.resolve(null) : decodeRaw(`${base}compiled/wind-8dir.bin.gz`),
      hasCityBakes ? decodeJkbk(`${base}compiled/core-bakes.bin.gz`) : Promise.resolve(null),
    ]);
    const surfHeightPromise = (hasCityBakes && !skipHeavyBakes)
      ? decodeJkbk(`${base}compiled/surf-height.bin.gz`).catch(() => null)
      : Promise.resolve(null);
    const pbrBytes = new Uint8Array(pbrBuf);
    const windBytes = windBuf ? new Uint8Array(windBuf) : null;

    const wallLen = 512 * 512 * 4;
    const tileLen = 256 * 256 * 4;
    const waterLen = 256 * 256 * 4;
    if (pbrBytes.byteLength !== wallLen + tileLen + waterLen) {
      throw new Error(`Invalid pbr-bakes size: ${pbrBytes.byteLength}`);
    }

    return {
      manifest,
      base,
      skippedHeavyBakes: skipHeavyBakes,
      pbr: {
        wall: pbrBytes.subarray(0, wallLen),
        tile: pbrBytes.subarray(wallLen, wallLen + tileLen),
        water: pbrBytes.subarray(wallLen + tileLen, wallLen + tileLen + waterLen),
      },
      wind: windBytes ? {
        bytes: windBytes,
        gw: manifest.wind.gw,
        gh: manifest.wind.gh,
        nd: manifest.wind.nd,
        scale: manifest.wind.scale || 1.75,
      } : null,
      cityBakes: coreBakes || null,
      surfHeightPromise,
    };
  } catch (err) {
    console.warn('[KartaScope compiled-loader] Fallback to runtime bakes:', err?.message || err);
    return null;
  }
}
