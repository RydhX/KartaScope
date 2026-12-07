import { buildSurfAndHeight } from './surf-core.js';

self.onmessage = (ev) => {
  const t0 = performance.now();
  try {
    const res = buildSurfAndHeight(ev.data);
    const ms = Math.round(performance.now() - t0);
    self.postMessage(
      { ok: true, NX: res.NX, NZ: res.NZ, G2: res.G2, HX: res.HX, HZ: res.HZ, data: res.data, hData: res.hData, ms },
      [res.data.buffer, res.hData.buffer]
    );
  } catch (err) {
    self.postMessage({ ok: false, error: err?.message || String(err) });
  }
};
