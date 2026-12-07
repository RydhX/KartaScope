import { decodeJKST } from '../core/jkst-format.js';
import { decodeJKBK } from '../core/jkbk-format.js';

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

self.onmessage = async (ev) => {
  const { reqId, url, kind } = ev.data || {};
  try {
    const rawBuf = await fetchGunzipArrayBuffer(url);
    if (kind === 'jkst') {
      const decoded = decodeJKST(rawBuf);
      const { transfer, ...payload } = decoded;
      self.postMessage({ reqId, ok: true, kind, data: payload }, transfer);
    } else if (kind === 'jkbk') {
      const decoded = decodeJKBK(rawBuf);
      const { transfer, entries } = decoded;
      self.postMessage({ reqId, ok: true, kind, data: entries }, transfer);
    } else {
      self.postMessage({ reqId, ok: true, kind: 'raw', data: rawBuf }, [rawBuf]);
    }
  } catch (err) {
    self.postMessage({ reqId, ok: false, error: err?.message || String(err) });
  }
};
